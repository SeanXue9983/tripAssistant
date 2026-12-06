<script setup lang="ts">
// 线路详情页：展示 + 手动编辑。所有改动先落到本地草稿，自动保存到后端（If-Match 防互踩）。
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { AMapMap, AMapMarker, AMapNamespace, AMapOverlay } from '@/lib/amap-types';
import type { Destination, LngLat, Place, PlaceCategory, RouteLeg, Schedule, Stop, Trip, WeatherForecast } from '@trip/contract';
import { ApiError, api, messageOf } from '@/lib/api';
import { formatDate, addDays, clockLabel, distanceLabel, durationLabel, scheduleDays, scheduleLabel, shortDate, toDate, weekdayLabel, yuan } from '@/lib/format';
import { openSettings } from '@/lib/app-config';
import { showToast } from '@/lib/toast';
import { tripToContent } from '@/lib/trip';
import AppIcon from '@/components/AppIcon.vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import DatePopover from '@/components/DatePopover.vue';
import DestinationField from '@/components/DestinationField.vue';
import MapView from '@/components/MapView.vue';

const route = useRoute();
const router = useRouter();

const trip = ref<Trip | null>(null);
const state = ref<'loading' | 'ready' | 'error'>('loading');
const errorText = ref('');
const midTab = ref<'itin' | 'wb'>('itin');
const activeDay = ref(0);
const weather = ref<WeatherForecast | null>(null);
const weatherState = ref<'loading' | 'ready' | 'out-of-range' | 'error'>('loading');
const arrival = ref<RouteLeg | null>(null);
const arrivalState = ref<'loading' | 'ready' | 'no-origin' | 'error'>('loading');

const DAY_COLORS = ['#2b6ef2', '#8a5cf0', '#0ea5a4', '#e5920f', '#d8437d', '#5b8def', '#7c9a1e'];
const dayColor = (index: number) => DAY_COLORS[index % DAY_COLORS.length];
const KIND_LABELS: Record<string, string> = { sight: '景点', meal: '美食', lodging: '酒店', shopping: '购物', transport: '交通' };
const KIND_OF_CATEGORY: Record<string, Stop['kind']> = { sight: 'sight', meal: 'meal', lodging: 'lodging', shopping: 'shopping', transport: 'transport' };
const labelOfPlace = (place: Place) => KIND_LABELS[KIND_OF_CATEGORY[place.category] ?? ''] ?? '地点';

async function load(): Promise<void> {
  state.value = 'loading';
  errorText.value = '';
  try {
    trip.value = await api.trip(String(route.params.id));
    state.value = 'ready';
    activeDay.value = 0;
    if (map && amap) drawStops();
    void loadWeather();
    void loadArrival();
  } catch (reason) {
    state.value = 'error';
    errorText.value = messageOf(reason);
  }
}

const dayCount = computed(() => (trip.value ? Math.max(scheduleDays(trip.value.schedule), trip.value.days.length) : 0));
const stopCount = computed(() => trip.value?.days.reduce((sum, day) => sum + day.stops.length, 0) ?? 0);

/** 某一天的日期（YYYY-MM-DD）：优先用线路里存的，固定时间就按开始日期推算。 */
function dateOfStop(dayIndex: number): string | null {
  const tripValue = trip.value;
  if (!tripValue) return null;
  const day = tripValue.days[dayIndex];
  if (day?.date) return day.date;
  if (tripValue.schedule.mode === 'fixed') {
    const start = toDate(tripValue.schedule.startDate);
    return formatDate(new Date(start.getFullYear(), start.getMonth(), start.getDate() + dayIndex));
  }
  return null;
}

const dateLineOf = (dayIndex: number): string => {
  const date = dateOfStop(dayIndex);
  return date ? `${shortDate(date)} · ${weekdayLabel(date)}` : '';
};

// ---------- 天气 ----------
const withinForecast = computed(() => {
  const tripValue = trip.value;
  if (!tripValue || tripValue.schedule.mode !== 'fixed') return false;
  const first = weather.value?.days.at(0);
  const last = weather.value?.days.at(-1);
  if (!first || !last) return false;
  const start = toDate(tripValue.schedule.startDate);
  return start >= toDate(first.date) && start <= toDate(last.date);
});

/** 总览上的天气摘要：取出行第一天的预报；灵活时间或超出预报范围时为空。 */
const overviewWeather = computed(() => {
  const schedule = trip.value?.schedule;
  if (!schedule || schedule.mode !== 'fixed') return undefined;
  const start = schedule.startDate;
  return weather.value?.days.find((day) => day.date === start);
});

/** 正在看的某一天。 */
const activeBlock = computed(() => {
  const tripValue = trip.value;
  if (!tripValue || activeDay.value <= 0) return null;
  const day = tripValue.days[activeDay.value - 1];
  if (!day) return null;
  return { day, index: activeDay.value - 1 };
});

async function loadWeather(): Promise<void> {
  const adcode = trip.value?.destination.adcode;
  if (!adcode) {
    weatherState.value = 'error';
    return;
  }
  weatherState.value = 'loading';
  try {
    weather.value = await api.weather(adcode);
    weatherState.value = 'ready';
  } catch {
    weatherState.value = 'error';
  }
}

// ---------- 如何到达 ----------
function cityCode(tripValue: Trip): string | undefined {
  const adcode = tripValue.destination.adcode;
  return adcode ? `${adcode.slice(0, 4)}00` : undefined;
}

async function loadArrival(): Promise<void> {
  const tripValue = trip.value;
  if (!tripValue?.origin) {
    arrivalState.value = 'no-origin';
    return;
  }
  arrivalState.value = 'loading';
  try {
    const { route: leg } = await api.route('drive', tripValue.origin.location, tripValue.destination.location, cityCode(tripValue));
    arrival.value = leg;
    arrivalState.value = 'ready';
  } catch {
    arrivalState.value = 'error';
  }
}

const budgetRows = computed(() => {
  const budget = trip.value?.budget;
  if (!budget) return [];
  const rows = [
    { key: 'tickets', label: '门票', value: budget.tickets, color: '#7aa9f7' },
    { key: 'meals', label: '餐饮', value: budget.meals, color: '#4b8dfd' },
    { key: 'lodging', label: '住宿', value: budget.lodging, color: '#2b6ef2' },
    { key: 'transport', label: '交通', value: budget.transport, color: '#8a5cf0' },
    { key: 'shopping', label: '购物', value: budget.shopping, color: '#e866a6' },
  ];
  const max = Math.max(...rows.map((row) => row.value), 1);
  return rows.filter((row) => row.value > 0).map((row) => ({ ...row, percent: Math.round((row.value / max) * 100) }));
});

// ---------- 自动保存 ----------
const saveState = ref<'idle' | 'saving' | 'saved' | 'error' | 'conflict'>('idle');
const saveError = ref('');
const savedAt = ref('');
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let saving = false;
let pendingAfterSave = false;
/** 对话改行程跑着的时候，页面自己的自动保存先让路。 */
let chatDeferredSave = false;
let chatTurnBusy = false;
let pageEditedDuringChat = false;

/** 改了内容：安排一次自动保存。 */
function touch(): void {
  if (!trip.value) return;
  if (chatTurnBusy) pageEditedDuringChat = true;
  saveState.value = 'idle';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void persist(), 800);
}

async function persist(): Promise<void> {
  const current = trip.value;
  if (!current) return;
  if (saving) {
    pendingAfterSave = true;
    return;
  }
  if (chatTurnBusy) {
    chatDeferredSave = true;
    return;
  }
  saving = true;
  saveState.value = 'saving';
  saveError.value = '';
  try {
    const saved = await api.saveTrip(current.id, tripToContent(current), current.updatedAt);
    // 保存期间可能又有新改动：只带回后端维护的字段，别覆盖用户正在编辑的内容
    trip.value = { ...current, updatedAt: saved.updatedAt, budget: saved.budget, coverUrl: saved.coverUrl };
    saveState.value = 'saved';
    savedAt.value = clockLabel(saved.updatedAt);
  } catch (reason) {
    if (reason instanceof ApiError && reason.status === 409) {
      saveState.value = 'conflict';
    } else {
      saveState.value = 'error';
      saveError.value = messageOf(reason);
    }
  } finally {
    saving = false;
    if (pendingAfterSave) {
      pendingAfterSave = false;
      void persist();
    }
  }
}

const conflictOpen = computed(() => saveState.value === 'conflict');

async function reloadAfterConflict(): Promise<void> {
  saveState.value = 'idle';
  await load();
}

// ---------- 对话改行程 ----------
interface ChatMessage {
  id: number;
  role: 'user' | 'ai';
  text: string;
  undoable?: boolean;
  undone?: boolean;
}
const chatMessages = ref<ChatMessage[]>([]);
const chatInput = ref('');
const chatTyping = ref(false);
const chatScroll = ref<HTMLElement | null>(null);
const undoStack = ref<Array<{ key: number; snapshot: Trip }>>([]);
let chatSeq = 0;

const QUICK_ASKS = ['把行程排得轻松一点', '推荐一家舒适的酒店', '下雨天怎么调整'];

function scrollChat(): void {
  void nextTick(() => {
    const el = chatScroll.value;
    if (el) el.scrollTop = el.scrollHeight;
  });
}

async function sendChat(text?: string): Promise<void> {
  const message = (text ?? chatInput.value).trim();
  if (!message || chatTyping.value || !trip.value) return;
  chatInput.value = '';
  chatMessages.value = [...chatMessages.value, { id: ++chatSeq, role: 'user', text: message }];
  chatTyping.value = true;
  chatTurnBusy = true;
  pageEditedDuringChat = false;
  const snapshot = JSON.parse(JSON.stringify(trip.value)) as Trip;
  const aiId = ++chatSeq;
  scrollChat();
  try {
    const result = await api.chat(trip.value.id, message);
    if (result.changed) {
      undoStack.value = [...undoStack.value.slice(-4), { key: aiId, snapshot }];
      chatMessages.value = [...chatMessages.value, { id: aiId, role: 'ai', text: result.reply, undoable: true }];
      trip.value = result.trip;
      saveState.value = 'saved';
      savedAt.value = clockLabel(result.trip.updatedAt);
      if (pageEditedDuringChat) showToast('对话期间页面上的手动改动被覆盖了');
    } else {
      chatMessages.value = [...chatMessages.value, { id: aiId, role: 'ai', text: result.reply }];
    }
  } catch (reason) {
    chatMessages.value = [...chatMessages.value, { id: aiId, role: 'ai', text: messageOf(reason) }];
    if (reason instanceof ApiError && (reason.status === 409 || reason.status === 404)) {
      await load();
    }
  } finally {
    chatTyping.value = false;
    chatTurnBusy = false;
    if (chatDeferredSave) {
      chatDeferredSave = false;
      void persist();
    }
    scrollChat();
  }
}

function undoChat(message: ChatMessage): void {
  const top = undoStack.value.at(-1);
  if (!top || top.key !== message.id) {
    showToast('只能撤销最近一次对话改动');
    return;
  }
  undoStack.value = undoStack.value.slice(0, -1);
  message.undone = true;
  // 内容回到对话前，但保存时间保留现在的：不然带着旧时间去保存必然冲突
  const current = trip.value;
  const restored = JSON.parse(JSON.stringify(top.snapshot)) as Trip;
  trip.value = current ? { ...restored, updatedAt: current.updatedAt } : restored;
  touch();
  showToast('已撤销这次对话改动');
}

// ---------- 编辑：工具 ----------
/** 对草稿做一处改动并安排自动保存。mutator 直接改副本。 */
function update(mutator: (draft: Trip) => void): void {
  const current = trip.value;
  if (!current) return;
  // reactive 代理没法用 structuredClone，线路内容是纯 JSON，用 JSON 克隆
  const draft = JSON.parse(JSON.stringify(current)) as Trip;
  mutator(draft);
  trip.value = draft;
  touch();
}

function buildDay(draft: Trip, index: number): Trip['days'][number] {
  if (draft.schedule.mode === 'fixed') {
    const start = toDate(draft.schedule.startDate);
    return { date: formatDate(addDays(start, index)), stops: [] };
  }
  return { stops: [] };
}

/** 天数变化后，让 schedule（固定时间的结束日期 / 灵活时间的天数）和日期跟着对齐。 */
function syncSchedule(draft: Trip): void {
  const count = draft.days.length;
  while (draft.days.length < count) draft.days.push(buildDay(draft, draft.days.length));
  if (draft.schedule.mode === 'fixed') {
    const start = toDate(draft.schedule.startDate);
    draft.schedule = { ...draft.schedule, endDate: formatDate(addDays(start, count - 1)) };
    draft.days = draft.days.map((day, index) => ({ ...day, date: formatDate(addDays(start, index)) }));
  } else {
    draft.schedule = { ...draft.schedule, days: count };
  }
}

// ---------- 编辑：站点 ----------
const menuStop = ref<{ day: number; id: string } | null>(null);
const movingStop = ref<{ day: number; id: string } | null>(null);
const editingStop = ref<{ day: number; id: string } | null>(null);
const editForm = ref({ name: '', startTime: '', minutes: '', cost: '', note: '' });
const confirmStop = ref<{ day: number; id: string; name: string } | null>(null);
const confirmDay = ref<number | null>(null);
const optimizingDay = ref<number | null>(null);

function findStop(dayIndex: number, stopId: string): Stop | undefined {
  return trip.value?.days[dayIndex]?.stops.find((stop) => stop.id === stopId);
}

function openEdit(dayIndex: number, stopId: string): void {
  const stop = findStop(dayIndex, stopId);
  if (!stop) return;
  editingStop.value = { day: dayIndex, id: stopId };
  editForm.value = {
    name: stop.name,
    startTime: stop.startTime ?? '',
    minutes: stop.minutes === undefined ? '' : String(stop.minutes),
    cost: stop.cost === undefined ? '' : String(stop.cost),
    note: stop.note ?? '',
  };
}

/** 数字字段：空字符串表示清掉，非数字忽略。 */
function optionalNumber(value: string): number | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

function saveEdit(): void {
  const target = editingStop.value;
  if (!target || !editForm.value.name.trim()) {
    showToast('站点名称不能为空');
    return;
  }
  const startTime = editForm.value.startTime.trim();
  update((draft) => {
    const stop = draft.days[target.day]?.stops.find((item) => item.id === target.id);
    if (!stop) return;
    stop.name = editForm.value.name.trim();
    stop.startTime = startTime || undefined;
    stop.minutes = optionalNumber(editForm.value.minutes);
    stop.cost = optionalNumber(editForm.value.cost);
    stop.note = editForm.value.note.trim() || undefined;
  });
  editingStop.value = null;
  showToast('站点已更新');
}

function removeStop(): void {
  const target = confirmStop.value;
  if (!target) return;
  confirmStop.value = null;
  update((draft) => {
    const day = draft.days[target.day];
    if (day) day.stops = day.stops.filter((stop) => stop.id !== target.id);
  });
  menuStop.value = null;
  showToast('已删除这一站');
}

function moveStopBy(dayIndex: number, stopId: string, delta: number): void {
  update((draft) => {
    const stops = draft.days[dayIndex]?.stops;
    if (!stops) return;
    const index = stops.findIndex((stop) => stop.id === stopId);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= stops.length) return;
    const [item] = stops.splice(index, 1);
    if (!item) return;
    stops.splice(target, 0, item);
  });
  menuStop.value = null;
}

function moveStopToDay(fromDay: number, stopId: string, toDay: number): void {
  const isNewDay = toDay >= dayCount.value;
  movingStop.value = null;
  menuStop.value = null;
  update((draft) => {
    const source = draft.days[fromDay];
    const index = source?.stops.findIndex((stop) => stop.id === stopId) ?? -1;
    if (!source || index < 0) return;
    const [item] = source.stops.splice(index, 1);
    if (!item) return;
    if (toDay >= draft.days.length) draft.days.push({ stops: [] });
    draft.days[toDay]?.stops.push(item);
    syncSchedule(draft);
  });
  showToast(`已移到第 ${toDay + 1} 天${isNewDay ? '（新增）' : ''}`);
}

async function optimizeDay(dayIndex: number): Promise<void> {
  const stops = trip.value?.days[dayIndex]?.stops ?? [];
  const points = stops.filter((stop) => stop.location).map((stop) => stop.location!);
  if (points.length < 3) {
    showToast('站点不少于 3 个再优化顺序');
    return;
  }
  optimizingDay.value = dayIndex;
  try {
    const { order } = await api.optimizeOrder(points);
    update((draft) => {
      const day = draft.days[dayIndex];
      if (!day) return;
      const byLocation = new Map(day.stops.map((stop) => [stop.location ? `${stop.location.lng},${stop.location.lat}` : stop.id, stop]));
      day.stops = order
        .map((index) => points[index])
        .filter((point) => point !== undefined)
        .map((point) => byLocation.get(`${point.lng},${point.lat}`))
        .filter((stop) => stop !== undefined);
    });
    showToast('已按驾车时间重排这一天');
  } catch (reason) {
    showToast(messageOf(reason));
  } finally {
    optimizingDay.value = null;
  }
}

// ---------- 编辑：一天 ----------
function addDay(): void {
  update((draft) => {
    draft.days.push({ stops: [] });
    syncSchedule(draft);
  });
  activeDay.value = dayCount.value;
  showToast(`已加到 ${dayCount.value} 天，记得看看日期`);
}

function removeDay(): void {
  const dayIndex = confirmDay.value;
  confirmDay.value = null;
  if (dayIndex === null) return;
  update((draft) => {
    if (draft.days.length <= 1) return;
    draft.days.splice(dayIndex, 1);
    syncSchedule(draft);
  });
  if ((activeDay.value ?? 0) > dayCount.value) activeDay.value = dayCount.value;
  showToast('已删除这一天');
}

// ---------- 编辑：标题、日期、出发地 ----------
const renameOpen = ref(false);
const dateChip = ref<HTMLButtonElement | null>(null);
const datePopOpen = ref(false);
const originPopOpen = ref(false);
const originAnchor = ref<HTMLButtonElement | null>(null);

function applyRename(title: string): void {
  renameOpen.value = false;
  if (!title || title === trip.value?.title) return;
  update((draft) => {
    draft.title = title;
  });
  showToast('线路已改名');
}

function applySchedule(schedule: Schedule): void {
  datePopOpen.value = false;
  update((draft) => {
    draft.schedule = schedule;
    const count = scheduleDays(schedule);
    while (draft.days.length < count) draft.days.push(buildDay(draft, draft.days.length));
    if (draft.days.length > count) draft.days = draft.days.slice(0, count);
    syncSchedule(draft);
  });
  void loadWeather();
  showToast(`已改为 ${scheduleLabel(schedule)}`);
}

function pickOrigin(picked: Destination): void {
  originPopOpen.value = false;
  update((draft) => {
    draft.origin = {
      name: picked.name,
      poiId: picked.poiId,
      location: picked.center,
      adcode: picked.adcode,
    };
  });
  void loadArrival();
  showToast(`出发地已设为${picked.name}`);
}

// ---------- 编辑：添加站点 ----------
const addPanel = ref<{ day: number } | null>(null);
const addQuery = ref('');
const addCategory = ref<'sight' | 'meal' | 'lodging' | 'shopping' | undefined>(undefined);
const addResults = ref<Place[]>([]);
const addSearching = ref(false);
const addedIds = ref<Set<string>>(new Set());
let addDebounce: ReturnType<typeof setTimeout> | undefined;
let addSearchId = 0;

const ADD_CATEGORIES: Array<{ id: 'sight' | 'meal' | 'lodging' | 'shopping'; label: string }> = [
  { id: 'sight', label: '景点' },
  { id: 'meal', label: '美食' },
  { id: 'lodging', label: '酒店' },
  { id: 'shopping', label: '购物' },
];

function openAddPanel(dayIndex: number): void {
  addPanel.value = { day: dayIndex };
  addQuery.value = '';
  addCategory.value = undefined;
  addResults.value = [];
  addedIds.value = new Set();
}

function searchAdd(): void {
  const keyword = addQuery.value.trim();
  const panel = addPanel.value;
  if (!panel || (!keyword && !addCategory.value)) {
    addResults.value = [];
    addSearching.value = false;
    return;
  }
  const id = addSearchId + 1;
  addSearchId = id;
  addSearching.value = true;
  const tripValue = trip.value;
  const lastStop = [...(tripValue?.days[panel.day]?.stops ?? [])].reverse().find((stop) => stop.location);
  const center = lastStop?.location ?? tripValue?.destination.location;
  api
    .searchPlaces({
      keyword: keyword || undefined,
      category: addCategory.value,
      center,
      radiusMeters: 10000,
      pageSize: 8,
    })
    .then((page) => {
      if (addSearchId !== id) return;
      addResults.value = page.places;
      addSearching.value = false;
    })
    .catch((reason) => {
      if (addSearchId !== id) return;
      addResults.value = [];
      addSearching.value = false;
      showToast(messageOf(reason));
    });
}

function onAddInput(): void {
  clearTimeout(addDebounce);
  addDebounce = setTimeout(searchAdd, 300);
}

function pickAddCategory(id: 'sight' | 'meal' | 'lodging' | 'shopping' | undefined): void {
  addCategory.value = addCategory.value === id ? undefined : id;
  searchAdd();
}

function addStop(place: Place): void {
  const panel = addPanel.value;
  if (!panel || addedIds.value.has(place.poiId)) return;
  addedIds.value = new Set([...addedIds.value, place.poiId]);
  update((draft) => {
    const day = draft.days[panel.day];
    if (!day) return;
    day.stops.push({
      id: crypto.randomUUID().slice(0, 8),
      kind: KIND_OF_CATEGORY[place.category] ?? 'sight',
      name: place.name,
      poiId: place.poiId,
      address: place.address,
      location: place.location,
      cost: place.cost,
    });
  });
}

// ---------- 地图 ----------
const view = ref<InstanceType<typeof MapView> | null>(null);
let amap: AMapNamespace | null = null;
let map: AMapMap | null = null;
const stopMarkers: AMapMarker[] = [];
const routeLines: AMapOverlay[] = [];
const drawingMode = ref<'none' | 'drive'>('none');

function onMapReady(mapInstance: AMapMap, ns: AMapNamespace): void {
  map = mapInstance;
  amap = ns;
  drawStops();
}

function drawStops(): void {
  if (!map || !amap || !trip.value) return;
  for (const marker of stopMarkers) map.remove(marker);
  stopMarkers.length = 0;
  let numbered = 0;
  trip.value.days.forEach((day, dayIndex) => {
    day.stops.forEach((stop) => {
      if (!stop.location) return;
      numbered += 1;
      const marker = new amap!.Marker({
        position: [stop.location.lng, stop.location.lat],
        anchor: 'center',
        zIndex: 40,
        content: `<div class="stop-marker" style="--pin:${dayColor(dayIndex)}"><span class="num">${numbered}</span><span class="name">${stop.name}</span></div>`,
      });
      marker.on('click', () => {
        scrollToStop(dayIndex, stop.id);
      });
      map!.add(marker);
      stopMarkers.push(marker);
    });
  });
  if (stopMarkers.length > 0 && drawingMode.value === 'none') view.value?.fit(stopMarkers, 15);
}

function scrollToStop(dayIndex: number, stopId: string): void {
  midTab.value = 'itin';
  activeDay.value = dayIndex + 1;
  void Promise.resolve().then(() => {
    document.getElementById(`stop-${stopId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
}

async function drawRoutes(): Promise<void> {
  if (!map || !amap || !trip.value) return;
  const tripValue = trip.value;
  clearRoutes();
  drawingMode.value = 'drive';
  const origin = tripValue.origin?.location;
  const points = tripValue.days.flatMap((day) => day.stops.filter((stop) => stop.location).map((stop) => stop.location!));
  const legs: Array<[LngLat, LngLat]> = [];
  const firstPoint = points.at(0);
  if (origin && firstPoint) legs.push([origin, firstPoint]);
  for (let index = 0; index < points.length - 1; index += 1) {
    const from = points[index];
    const to = points[index + 1];
    if (from && to) legs.push([from, to]);
  }
  const color = dayColor(0);
  for (const [from, to] of legs) {
    try {
      const { route: leg } = await api.route('drive', from, to, cityCode(tripValue));
      const line = new amap!.Polyline({
        path: leg.polyline.map((point) => [point.lng, point.lat]),
        strokeColor: color,
        strokeWeight: 4,
        strokeOpacity: 0.9,
        showDir: true,
      });
      map.add(line);
      routeLines.push(line);
    } catch {
      // 个别段算不出来就跳过，不影响其他段
    }
  }
  if (routeLines.length > 0) view.value?.fit([...routeLines, ...stopMarkers], 14);
}

function clearRoutes(): void {
  if (!map) return;
  for (const line of routeLines) map.remove(line);
  routeLines.length = 0;
  drawingMode.value = 'none';
}

// 行程内容变了就重画标记；画好的路线作废
watch(
  trip,
  () => {
    if (state.value !== 'ready') return;
    if (map && amap) {
      clearRoutes();
      drawStops();
    }
  },
  { deep: true },
);

watch(
  () => route.params.id,
  () => {
    if (route.name === 'trip') void load();
  },
);

onMounted(load);
</script>

<template>
  <div class="trip-page">
    <div v-if="state === 'loading'" class="page-loading"><span class="page-spinner" aria-hidden="true"></span>正在读取线路…</div>

    <div v-else-if="state === 'error'" class="page-error">
      <AppIcon name="alert" :size="34" />
      <p class="pe-title">线路读取失败</p>
      <p class="pe-hint">{{ errorText }}</p>
      <div class="pe-actions">
        <button class="btn btn-primary" type="button" @click="load()">重试</button>
        <button class="btn" type="button" @click="router.push('/')">回到首页</button>
      </div>
    </div>

    <template v-else-if="trip">
      <header class="topbar">
        <a class="brand" href="/" title="返回首页">
          <span class="logo" aria-hidden="true"><AppIcon name="route" :size="17" /></span>
        </a>
        <div class="title-wrap">
          <button class="trip-title" type="button" title="点击改名" @click="renameOpen = true">{{ trip.title }}</button>
          <span class="ai-tag">{{ trip.source === 'ai' ? 'AI规划' : '手动创建' }}</span>
          <button ref="dateChip" class="date-chip" type="button" aria-haspopup="dialog" @click="datePopOpen = true">
            <AppIcon name="calendar" :size="13" />{{ scheduleLabel(trip.schedule) }}
          </button>
        </div>
        <div class="top-right">
          <span v-if="saveState === 'saving'" class="save-hint">正在保存…</span>
          <span v-else-if="saveState === 'saved'" class="save-hint">已自动保存 {{ savedAt }}</span>
          <span v-else-if="saveState === 'error'" class="save-hint bad">
            保存失败
            <button class="mini-btn" type="button" @click="persist()">重试</button>
          </span>
          <span v-else-if="saveState === 'conflict'" class="save-hint warn">
            这条线路在别处被改过
            <button class="mini-btn" type="button" @click="reloadAfterConflict()">重新加载</button>
          </span>
          <button class="btn" type="button" @click="openSettings()">设置</button>
          <button class="btn btn-primary" type="button" @click="router.push('/')">完成</button>
        </div>
      </header>

      <div class="body">
        <section class="col chat">
          <div class="chat-head">
            <span class="ai-title"><AppIcon name="spark" :size="16" class="spark" />AI小助手</span>
            <span v-if="chatTyping" class="chat-busy">改行程中，自动保存先暂停</span>
          </div>
          <div ref="chatScroll" class="chat-scroll">
            <div v-if="chatMessages.length === 0 && !chatTyping" class="chat-placeholder">
              <AppIcon name="spark" :size="26" class="cp-icon" />
              <p class="cp-title">对话改行程</p>
              <p class="cp-hint">直接说想怎么改：调时间、换站点、加减天数都可以，改完自动保存。</p>
            </div>
            <template v-for="message in chatMessages" :key="message.id">
              <div v-if="message.role === 'user'" class="msg user">{{ message.text }}</div>
              <div v-else class="msg ai">
                <p>{{ message.text }}</p>
                <div v-if="message.undoable && !message.undone" class="msg-actions">
                  <button type="button" @click="undoChat(message)">撤销这次改动</button>
                </div>
                <div v-else-if="message.undone" class="msg-undone">已撤销</div>
              </div>
            </template>
            <div v-if="chatTyping" class="msg ai chat-typing">正在调整行程<span class="typing"><i></i><i></i><i></i></span></div>
            <div v-if="trip.advice" class="tips-card">
              <div class="tips-title"><AppIcon name="bulb" :size="15" class="spark" />行程建议</div>
              <p class="tips-text">{{ trip.advice }}</p>
            </div>
            <div v-if="trip.climateNote" class="tips-card">
              <div class="tips-title"><AppIcon name="info" :size="15" class="spark" />气候提示</div>
              <p class="tips-text">{{ trip.climateNote }}</p>
            </div>
            <div v-if="trip.preferences?.notes" class="tips-card">
              <div class="tips-title"><AppIcon name="heart" :size="15" class="spark" />我的偏好</div>
              <p class="tips-text">{{ trip.preferences.notes }}</p>
            </div>
          </div>
          <div class="chat-input">
            <div v-if="!chatTyping" class="quick-chips">
              <button v-for="ask in QUICK_ASKS" :key="ask" class="qchip" type="button" @click="sendChat(ask)">{{ ask }}</button>
            </div>
            <div class="input-box">
              <input
                v-model="chatInput"
                type="text"
                :disabled="chatTyping"
                placeholder="想怎么调整行程，直接告诉我"
                aria-label="输入"
                @keydown.enter.prevent="sendChat()"
              />
              <button class="send-btn" type="button" :disabled="chatTyping || !chatInput.trim()" aria-label="发送" @click="sendChat()">
                <AppIcon name="send" :size="16" />
              </button>
            </div>
          </div>
        </section>

        <section class="col mid">
          <div class="mid-head">
            <button class="tm-tab" :class="{ active: midTab === 'itin' }" type="button" @click="midTab = 'itin'">行程详情</button>
            <button class="tm-tab" :class="{ active: midTab === 'wb' }" type="button" @click="midTab = 'wb'">天气与预算</button>
          </div>

          <div v-if="midTab === 'itin'" class="day-tabs">
            <button class="dtab" :class="{ active: activeDay === 0 }" type="button" @click="activeDay = 0">总览</button>
            <button v-for="(day, index) in trip.days" :key="index" class="dtab" :class="{ active: activeDay === index + 1 }" type="button" @click="activeDay = index + 1">
              第 {{ index + 1 }} 天
            </button>
            <button class="dtab-add" type="button" aria-label="新增一天" @click="addDay()"><AppIcon name="plus" :size="14" /></button>
          </div>

          <div class="mid-scroll" id="midScroll">
            <div v-if="midTab === 'itin'">
              <template v-if="activeDay === 0">
                <h2 class="mid-h">总览</h2>
                <div v-for="(day, index) in trip.days" :key="index" class="ov-card" :style="{ '--accent': dayColor(index) }">
                  <h4>第 {{ index + 1 }} 天{{ day.title ? ` · ${day.title}` : '' }}</h4>
                  <p>{{ day.stops.map((stop) => stop.name).join(' → ') || '这一天还没有安排' }}</p>
                </div>
                <div class="ov-stats">
                  <div class="stat">
                    <div class="k">天气</div>
                    <div class="v" :class="{ muted: !overviewWeather }">
                      {{ overviewWeather ? `${overviewWeather.dayWeather} ${overviewWeather.nightTemp ?? ''}~${overviewWeather.dayTemp ?? ''}℃` : '见天气页签' }}
                    </div>
                  </div>
                  <div class="stat">
                    <div class="k">预算</div>
                    <div class="v">{{ yuan(trip.budget.total) }}</div>
                  </div>
                  <div class="stat">
                    <div class="k">站点</div>
                    <div class="v">共 {{ stopCount }} 站</div>
                  </div>
                </div>
              </template>

              <div v-else-if="activeBlock" class="day-block" :style="{ '--pin': dayColor(activeBlock.index) }">
                <div class="db-head">
                  <div>
                    <div class="db-date">{{ dateLineOf(activeBlock.index) || `第 ${activeBlock.index + 1} 天` }}</div>
                    <div class="db-title">{{ activeBlock.day.title || `第 ${activeBlock.index + 1} 天` }}</div>
                  </div>
                  <div class="db-actions">
                    <button class="db-act" type="button" :disabled="optimizingDay === activeBlock.index" @click="optimizeDay(activeBlock.index)">
                      {{ optimizingDay === activeBlock.index ? '正在优化…' : '顺序优化' }}
                    </button>
                    <button v-if="trip.days.length > 1" class="db-act danger" type="button" @click="confirmDay = activeBlock.index">删除这一天</button>
                  </div>
                </div>
                <div v-if="activeBlock.day.summary" class="day-summary">{{ activeBlock.day.summary }}</div>
                <div v-if="activeBlock.day.stops.length === 0" class="day-empty">
                  <p>这一天还没有安排</p>
                  <button class="btn-outline" type="button" @click="openAddPanel(activeBlock.index)">添加站点</button>
                </div>
                <div class="station" v-for="(stop, stopIndex) in activeBlock.day.stops" :key="stop.id" :id="`stop-${stop.id}`">
                  <div class="rail">
                    <span class="num">{{ stopIndex + 1 }}</span>
                    <span v-if="stopIndex < activeBlock.day.stops.length - 1" class="vline"></span>
                  </div>
                  <div class="st-body">
                    <div class="st-card">
                      <div class="st-head">
                        <span v-if="stop.startTime" class="st-time">{{ stop.startTime }}</span>
                        <span class="st-name">{{ stop.name }}</span>
                        <span class="st-cat">{{ KIND_LABELS[stop.kind] }}</span>
                        <button
                          class="st-more"
                          type="button"
                          aria-label="更多操作"
                          :class="{ on: menuStop?.id === stop.id }"
                          @click="menuStop = menuStop?.id === stop.id ? null : { day: activeBlock.index, id: stop.id }; movingStop = null"
                        >
                          <AppIcon name="more" :size="14" />
                        </button>
                      </div>
                      <p v-if="stop.note" class="st-desc">{{ stop.note }}</p>
                      <div class="st-meta">
                        <span v-if="stop.cost !== undefined"><b>{{ yuan(stop.cost) }}</b></span>
                        <span v-if="stop.minutes !== undefined">建议停留 <b>{{ stop.minutes >= 60 && stop.minutes % 60 === 0 ? `${stop.minutes / 60} 小时` : `${stop.minutes} 分钟` }}</b></span>
                        <span v-if="stop.rating"><b>★ {{ stop.rating.toFixed(1) }}</b></span>
                      </div>
                      <p v-if="stop.bookingNote" class="st-booking"><AppIcon name="alert" :size="13" />{{ stop.bookingNote }}</p>

                      <div v-if="menuStop?.id === stop.id" class="st-menu">
                        <button type="button" @click="openEdit(activeBlock.index, stop.id); menuStop = null">编辑</button>
                        <button type="button" :disabled="stopIndex === 0" @click="moveStopBy(activeBlock.index, stop.id, -1)">上移</button>
                        <button type="button" :disabled="stopIndex === activeBlock.day.stops.length - 1" @click="moveStopBy(activeBlock.index, stop.id, 1)">下移</button>
                        <button type="button" @click="movingStop = { day: activeBlock.index, id: stop.id }; menuStop = null">移到某一天</button>
                        <button type="button" class="danger" @click="confirmStop = { day: activeBlock.index, id: stop.id, name: stop.name }; menuStop = null">删除</button>
                      </div>

                      <div v-if="movingStop?.id === stop.id" class="st-menu move-pop">
                        <button v-for="(day, dayIndex) in trip.days" :key="dayIndex" type="button" :disabled="dayIndex === movingStop.day" @click="moveStopToDay(movingStop.day, stop.id, dayIndex)">
                          第 {{ dayIndex + 1 }} 天<template v-if="dayIndex === movingStop.day">（当前）</template>
                        </button>
                        <button type="button" class="new-day" @click="moveStopToDay(movingStop.day, stop.id, trip.days.length)">＋ 新增一天并移入</button>
                      </div>
                    </div>
                  </div>
                </div>

                <button class="add-stop" type="button" @click="openAddPanel(activeBlock.index)"><AppIcon name="plus" :size="13" />添加站点</button>
              </div>

              <div class="arrive">
                <div class="arrive-head">
                  <div class="arrive-title">{{ trip.origin ? `如何从${trip.origin.name}到${trip.destination.name}` : '如何到达' }}</div>
                  <div class="arrive-hint">设置出发地后自动给出</div>
                </div>
                <div v-if="arrivalState === 'loading'" class="wx-note"><span class="mini-spin" aria-hidden="true"></span>正在计算自驾路线…</div>
                <div v-else-if="arrivalState === 'no-origin'" class="arrive-empty">
                  <p>在首页设置出发地后，这里会自动给出自驾用时、里程和过路费。</p>
                  <button ref="originAnchor" class="btn-outline" type="button" @click="originPopOpen = !originPopOpen">设置出发地</button>
                </div>
                <div v-else-if="arrivalState === 'error'" class="wx-note">
                  路线暂时算不出来，稍后再试
                  <button class="btn" type="button" @click="loadArrival()">重试</button>
                </div>
                <template v-else-if="arrival">
                  <div class="arrive-stats">
                    <div class="as-item"><div class="num">{{ durationLabel(arrival.durationSeconds) }}</div><div class="lbl">自驾用时</div></div>
                    <div class="as-item"><div class="num">{{ distanceLabel(arrival.distanceMeters) }}</div><div class="lbl">里程</div></div>
                    <div class="as-item"><div class="num">{{ arrival.tolls !== undefined ? `约 ${yuan(arrival.tolls)}` : '—' }}</div><div class="lbl">过路费</div></div>
                  </div>
                  <div v-if="arrival.tollRoadMeters" class="arrive-note">以高速为主，收费路段约 {{ distanceLabel(arrival.tollRoadMeters) }}。</div>
                </template>
              </div>
            </div>

            <div v-else>
              <div class="wb-section">
                <h2 class="wb-h">天气</h2>
                <div class="weather-title">{{ trip.destination.name }} · 未来 {{ weather?.days.length ?? 4 }} 天预报</div>
                <div v-if="weatherState === 'loading'" class="wx-note"><span class="mini-spin" aria-hidden="true"></span>正在读取天气…</div>
                <div v-else-if="weatherState === 'error'" class="wx-note">
                  天气暂时取不到
                  <button class="btn" type="button" @click="loadWeather()">重试</button>
                </div>
                <template v-else-if="weather">
                  <div v-if="withinForecast && weather.days.length > 0" class="weather-grid">
                    <div v-for="day in weather.days.slice(0, 4)" :key="day.date" class="wx">
                      <div class="wd">{{ weekdayLabel(day.date) }}</div>
                      <div class="wdate">{{ shortDate(day.date) }}</div>
                      <div class="wtxt">{{ day.dayWeather }}</div>
                      <div class="wtemp">{{ day.nightTemp ?? '?' }}<small>~{{ day.dayTemp ?? '?' }}℃</small></div>
                    </div>
                  </div>
                  <div v-else class="wx-note">高德只提供 4 天内的预报，出行日期的天气还没出来。</div>
                  <p class="weather-note">{{ weather.city }} · {{ weather.reportTime }} 更新</p>
                </template>
              </div>

              <div class="wb-section">
                <h2 class="wb-h">预算明细</h2>
                <div class="budget-total">总计<b>{{ yuan(trip.budget.total) }}</b></div>
                <div v-for="row in budgetRows" :key="row.key" class="budget-row">
                  <div class="budget-line"><span class="bl-k">{{ row.label }}</span><span class="bl-v">{{ yuan(row.value) }}</span></div>
                  <div class="bar-track"><div class="bar-fill" :style="{ width: `${row.percent}%`, background: row.color }"></div></div>
                </div>
                <p v-if="budgetRows.length === 0" class="wx-note">还没有填费用。</p>
              </div>
            </div>
          </div>
        </section>

        <section class="col map">
          <MapView ref="view" :center="[trip.destination.location.lng, trip.destination.location.lat]" :zoom="12" @ready="onMapReady">
            <div class="map-second">
              <div class="seg mode">
                <button :class="{ on: drawingMode === 'none' }" type="button" @click="clearRoutes()">只看标记</button>
                <button :class="{ on: drawingMode === 'drive' }" type="button" @click="drawRoutes()">驾车路线</button>
              </div>
            </div>
            <div class="map-attr-legend">
              <span v-for="(day, index) in trip.days" :key="index" class="legend-item">
                <span class="legend-dot" :style="{ background: dayColor(index) }"></span>第 {{ index + 1 }} 天
              </span>
            </div>
          </MapView>
        </section>
      </div>
    </template>
  </div>

  <!-- 编辑站点 -->
  <Teleport to="body">
    <div v-if="editingStop" class="modal-mask" @click.self="editingStop = null">
      <div class="modal-box" role="dialog" aria-modal="true" aria-label="编辑站点" @keydown.esc="editingStop = null">
        <div class="modal-head">
          <div>
            <h2>编辑站点</h2>
            <p>第 {{ editingStop.day + 1 }} 天 · {{ trip?.days[editingStop.day]?.stops.find((s) => s.id === editingStop?.id)?.name }}</p>
          </div>
          <button class="icon-btn" type="button" aria-label="关闭" @click="editingStop = null"><AppIcon name="close" :size="16" /></button>
        </div>
        <div class="modal-body">
          <div class="frow"><label for="stopName">名称</label><input id="stopName" v-model="editForm.name" class="input" type="text" /></div>
          <div class="frow"><label for="stopTime">到达时间</label><input id="stopTime" v-model="editForm.startTime" class="input" type="text" placeholder="如 09:00" /></div>
          <div class="frow"><label for="stopStay">建议停留</label><span class="unit-wrap"><input id="stopStay" v-model="editForm.minutes" class="input" type="text" inputmode="numeric" placeholder="如 90" /><span class="unit">分钟</span></span></div>
          <div class="frow"><label for="stopCost">费用</label><span class="unit-wrap"><input id="stopCost" v-model="editForm.cost" class="input" type="text" inputmode="decimal" placeholder="门票或人均" /><span class="unit">元</span></span></div>
          <div class="frow"><label for="stopNote">备注</label><textarea id="stopNote" v-model="editForm.note" class="input" rows="2" placeholder="一句话提示"></textarea></div>
        </div>
        <div class="modal-foot">
          <button class="btn" type="button" @click="editingStop = null">取消</button>
          <button class="btn btn-primary" type="button" @click="saveEdit()">保存</button>
        </div>
      </div>
    </div>
  </Teleport>

  <!-- 添加站点 -->
  <Teleport to="body">
    <div v-if="addPanel" class="modal-mask" @click.self="addPanel = null">
      <div class="modal-box add-box" role="dialog" aria-modal="true" aria-label="添加站点">
        <div class="modal-head">
          <div>
            <h2>添加站点</h2>
            <p>从高德搜索，加到第 {{ addPanel.day + 1 }} 天的最后</p>
          </div>
          <div class="head-actions">
            <button class="icon-btn" type="button" aria-label="关闭" @click="addPanel = null"><AppIcon name="close" :size="16" /></button>
          </div>
        </div>
        <div class="modal-body">
          <div class="add-search">
            <input v-model="addQuery" class="input" type="text" placeholder="搜索地点，如 断桥残雪" @input="onAddInput()" @keydown.enter.prevent="searchAdd()" />
            <div class="add-tabs">
              <button
                v-for="category in ADD_CATEGORIES"
                :key="category.id"
                type="button"
                class="add-tab"
                :class="{ on: addCategory === category.id }"
                @click="pickAddCategory(category.id)"
              >
                {{ category.label }}
              </button>
            </div>
          </div>
          <div class="add-list">
            <div v-if="addSearching" class="dest-note"><span class="mini-spin" aria-hidden="true"></span>正在搜索…</div>
            <div v-else-if="addResults.length === 0" class="dest-note">{{ addQuery.trim() || addCategory ? '没有找到相关地点，换个写法试试' : '输入关键词，或选一个类别' }}</div>
            <div
              v-for="place in addResults"
              v-else
              :key="place.poiId"
              class="add-row"
              :class="{ added: addedIds.has(place.poiId) }"
            >
              <span class="row-body">
                <span class="row-name">{{ place.name }}</span>
                <span v-if="place.address" class="row-sub">{{ place.address }}</span>
              </span>
              <span class="row-cat">{{ labelOfPlace(place) }}</span>
              <button class="row-add" type="button" :disabled="addedIds.has(place.poiId)" @click="addStop(place)">
                {{ addedIds.has(place.poiId) ? '已添加' : '添加' }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </Teleport>

  <!-- 出发地 -->
  <Teleport to="body">
    <div v-if="originPopOpen" class="pop-scrim" @click="originPopOpen = false"></div>
    <div v-if="originPopOpen" class="popover origin-pop" role="dialog" aria-label="设置出发地">
      <div class="origin-title">设置出发地</div>
      <DestinationField variant="inline" :destination="null" placeholder="城市或地标" @select="pickOrigin" />
      <p class="origin-hint">用于计算“如何到达”的自驾路线。</p>
    </div>
  </Teleport>

  <DatePopover :open="datePopOpen" :anchor="dateChip" :schedule="trip?.schedule ?? null" @apply="applySchedule" @close="datePopOpen = false" />

  <ConfirmDialog :open="Boolean(confirmStop)" title="删除这一站？" body="之后还可以重新添加。" confirm-text="删除" @confirm="removeStop()" @cancel="confirmStop = null" />
  <ConfirmDialog
    :open="confirmDay !== null"
    title="删除这一天？"
    body="这一天的站点会一起删掉，之后可以重新添加。"
    confirm-text="删除"
    @confirm="removeDay()"
    @cancel="confirmDay = null"
  />
  <ConfirmDialog :open="renameOpen" title="编辑线路名称" input-label="线路名称" :input-value="trip?.title" confirm-text="保存" :danger="false" @confirm="applyRename($event)" @cancel="renameOpen = false" />
  <ConfirmDialog
    :open="conflictOpen"
    title="这条线路在别处被改过"
    body="重新加载会用服务器上的版本，本地没保存成功的改动会丢掉。"
    confirm-text="重新加载"
    @confirm="reloadAfterConflict()"
    @cancel="saveState = 'idle'"
  />
</template>

<style scoped>
.trip-page {
  height: 100vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: #eef1f5;
}

.page-loading,
.page-error {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  color: var(--ink2);
  font-size: 13px;
}

.page-spinner {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 2.5px solid var(--blue-line);
  border-top-color: var(--blue);
  animation: page-spin 0.9s linear infinite;
}

@keyframes page-spin {
  to {
    transform: rotate(360deg);
  }
}

.pe-title {
  margin: 4px 0 0;
  font-size: 15px;
  font-weight: 700;
  color: var(--ink);
}

.pe-hint {
  margin: 0;
  color: var(--muted);
}

.pe-actions {
  display: flex;
  gap: 8px;
  margin-top: 10px;
}

.topbar {
  height: 56px;
  flex: 0 0 auto;
  background: #fff;
  border-bottom: 1px solid var(--line);
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0 18px;
  z-index: 10;
}

.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  text-decoration: none;
  color: inherit;
  flex: 0 0 auto;
}

.brand .logo {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  background: linear-gradient(135deg, #4b8dfd, #7a64f8);
  display: grid;
  place-items: center;
  color: #fff;
  box-shadow: 0 5px 12px -6px rgba(80, 100, 240, 0.7);
}

.title-wrap {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.trip-title {
  border: 0;
  background: transparent;
  padding: 4px 6px;
  margin: -4px -6px;
  font-size: 15px;
  font-weight: 700;
  letter-spacing: 0.2px;
  color: var(--ink);
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  border-radius: 8px;
}

.trip-title:hover {
  background: #f4f6fa;
}

.ai-tag {
  flex: 0 0 auto;
  font-size: 11px;
  font-weight: 600;
  color: var(--blue-d);
  background: var(--blue-soft);
  border: 1px solid var(--blue-line);
  border-radius: 6px;
  padding: 2px 7px;
}

.date-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--ink2);
  font-size: 12.5px;
  border: 1px solid var(--line2);
  background: #fff;
  padding: 5px 9px;
  border-radius: 8px;
  flex: 0 0 auto;
  cursor: pointer;
}

.date-chip:hover {
  background: #f6f8fb;
  border-color: var(--blue-line);
  color: var(--ink);
}

.top-right {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 10px;
  flex: 0 0 auto;
}

.save-hint {
  font-size: 12px;
  color: var(--muted);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}

.save-hint.bad {
  color: var(--red-d);
}

.save-hint.warn {
  color: var(--amber);
}

.mini-btn {
  border: 1px solid currentColor;
  background: #fff;
  border-radius: 6px;
  font-size: 11.5px;
  font-weight: 600;
  padding: 2px 8px;
  cursor: pointer;
  color: inherit;
}

.mini-btn:hover {
  background: #f6f8fb;
}

.body {
  flex: 1 1 auto;
  display: flex;
  gap: 8px;
  padding: 8px;
  min-height: 0;
  overflow: hidden;
}

.col {
  background: var(--card);
  border: 1px solid var(--line);
  border-radius: 12px;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
  box-shadow: var(--shadow-sm);
}

.chat {
  flex: 4 1 0;
  min-width: 300px;
}

.mid {
  flex: 6 1 0;
  min-width: 400px;
}

.map {
  flex: 0 1 45%;
  min-width: 360px;
  position: relative;
  padding: 0;
}

.chat-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 13px 15px 10px;
  flex: 0 0 auto;
}

.chat-busy {
  font-size: 11.5px;
  color: var(--amber);
}

.ai-title {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 14px;
  font-weight: 700;
}

.spark {
  color: var(--blue);
}

.chat-scroll {
  flex: 1 1 auto;
  overflow: auto;
  padding: 0 15px 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.msg {
  max-width: 88%;
  font-size: 13px;
  line-height: 1.7;
}

.msg.user {
  align-self: flex-end;
  background: var(--blue);
  color: #fff;
  padding: 9px 13px;
  border-radius: 14px 14px 3px 14px;
  overflow-wrap: anywhere;
}

.msg.ai {
  align-self: flex-start;
  background: #f4f6fa;
  color: #333b47;
  padding: 11px 13px;
  border-radius: 14px 14px 14px 3px;
}

.msg.ai p {
  margin: 0;
  overflow-wrap: anywhere;
}

.msg-actions {
  display: flex;
  gap: 8px;
  margin-top: 9px;
}

.msg-actions button {
  border: 1px solid var(--line2);
  background: #fff;
  border-radius: 8px;
  font-size: 12px;
  color: var(--blue-d);
  font-weight: 600;
  padding: 5px 11px;
  cursor: pointer;
}

.msg-actions button:hover {
  background: var(--blue-soft);
  border-color: var(--blue-line);
}

.msg-undone {
  margin-top: 8px;
  font-size: 11.5px;
  color: var(--muted);
}

.chat-typing {
  color: var(--ink2);
}

.chat-placeholder {
  border: 1px dashed var(--blue-line);
  background: #fbfdff;
  border-radius: 12px;
  padding: 18px 16px;
  text-align: center;
}

.cp-icon {
  color: #8fb0f2;
}

.cp-title {
  margin: 6px 0 0;
  font-size: 13px;
  font-weight: 700;
}

.cp-hint {
  margin: 4px 0 0;
  font-size: 12px;
  color: var(--muted);
  line-height: 1.6;
}

.tips-card {
  border: 1px solid var(--line2);
  border-radius: 12px;
  padding: 12px 14px;
}

.tips-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 700;
}

.tips-text {
  margin: 6px 0 0;
  font-size: 12.5px;
  line-height: 1.7;
  color: #3d4653;
}

.typing {
  display: inline-flex;
  gap: 3px;
  margin-left: 6px;
}

.typing i {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--blue);
  animation: typing 1.2s ease infinite;
}

.typing i:nth-child(2) {
  animation-delay: 0.15s;
}

.typing i:nth-child(3) {
  animation-delay: 0.3s;
}

@keyframes typing {
  0%,
  60%,
  100% {
    opacity: 0.25;
  }
  30% {
    opacity: 1;
  }
}

.chat-input {
  flex: 0 0 auto;
  padding: 8px 12px 12px;
  border-top: 1px solid var(--line);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.quick-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.qchip {
  border: 1px solid var(--line2);
  background: #fff;
  border-radius: 9px;
  padding: 6px 11px;
  font-size: 12px;
  color: var(--ink);
  cursor: pointer;
  transition: 0.14s;
}

.qchip:hover {
  border-color: var(--blue-line);
  background: var(--blue-soft);
}

.input-box {
  display: flex;
  align-items: center;
  gap: 8px;
  background: #f5f7fa;
  border: 1px solid var(--line2);
  border-radius: 10px;
  padding: 6px 6px 6px 12px;
}

.input-box input {
  flex: 1 1 auto;
  border: 0;
  background: transparent;
  outline: none;
  font-size: 12.5px;
  color: var(--ink);
  min-width: 0;
}

.input-box input::placeholder {
  color: var(--muted);
}

.input-box input:disabled {
  color: var(--muted);
}

.send-btn {
  width: 32px;
  height: 32px;
  flex: 0 0 auto;
  border-radius: 8px;
  border: 0;
  background: var(--blue);
  color: #fff;
  display: grid;
  place-items: center;
  cursor: pointer;
}

.send-btn:hover:not(:disabled) {
  background: var(--blue-d);
}

.send-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.mid-head {
  display: flex;
  align-items: center;
  gap: 22px;
  padding: 13px 16px 0;
  flex: 0 0 auto;
}

.tm-tab {
  border: 0;
  background: transparent;
  padding: 6px 0 11px;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink2);
  cursor: pointer;
  position: relative;
}

.tm-tab.active {
  color: var(--ink);
}

.tm-tab.active::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: 2px;
  height: 2.5px;
  border-radius: 2px;
  background: var(--blue);
}

.day-tabs {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 16px 10px;
  flex: 0 0 auto;
  overflow-x: auto;
  border-bottom: 1px solid var(--line);
}

.dtab {
  border: 1px solid var(--line2);
  background: #fff;
  border-radius: 999px;
  padding: 6px 14px;
  font-size: 12.5px;
  color: var(--ink2);
  cursor: pointer;
  white-space: nowrap;
  transition: 0.14s;
  flex: 0 0 auto;
}

.dtab:hover {
  border-color: var(--blue-line);
}

.dtab.active {
  background: #20242e;
  border-color: #20242e;
  color: #fff;
  font-weight: 600;
}

.dtab-add {
  flex: 0 0 auto;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  border: 0;
  background: var(--blue);
  color: #fff;
  cursor: pointer;
  display: grid;
  place-items: center;
  margin-left: auto;
  box-shadow: 0 5px 12px -5px rgba(43, 110, 242, 0.8);
}

.mid-scroll {
  flex: 1 1 auto;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 14px 18px 24px;
}

.mid-h {
  font-size: 17px;
  font-weight: 800;
  margin: 2px 0 12px;
}

.ov-card {
  border: 1px solid var(--line2);
  border-radius: 12px;
  padding: 12px 14px;
  margin-bottom: 10px;
  position: relative;
  background: #fff;
}

.ov-card::before {
  content: '';
  position: absolute;
  left: 0;
  top: 12px;
  bottom: 12px;
  width: 3px;
  border-radius: 0 3px 3px 0;
  background: var(--accent, var(--blue));
}

.ov-card h4 {
  margin: 0 0 6px;
  font-size: 14px;
  font-weight: 700;
  padding-left: 8px;
}

.ov-card p {
  margin: 0;
  padding-left: 8px;
  font-size: 12.5px;
  line-height: 1.7;
  color: #5b6472;
}

.ov-stats {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
  margin: 12px 0 22px;
}

.stat {
  border: 1px solid var(--line2);
  border-radius: 10px;
  padding: 10px 12px;
  background: #fbfcfe;
}

.stat .k {
  font-size: 11.5px;
  color: var(--muted);
}

.stat .v {
  font-size: 14px;
  font-weight: 700;
  margin-top: 3px;
  white-space: nowrap;
  color: var(--blue-d);
}

.stat .v.muted {
  color: var(--ink2);
  font-weight: 600;
}

.day-block {
  margin-bottom: 24px;
}

.db-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 12px;
}

.db-date {
  font-size: 11.5px;
  color: var(--muted);
  margin-bottom: 2px;
}

.db-title {
  font-size: 15px;
  font-weight: 700;
}

.db-actions {
  display: flex;
  gap: 6px;
  flex: 0 0 auto;
}

.db-act {
  border: 1px solid var(--line2);
  background: #fff;
  border-radius: 7px;
  font-size: 11.5px;
  color: var(--ink2);
  padding: 4px 9px;
  cursor: pointer;
  white-space: nowrap;
}

.db-act:hover:not(:disabled) {
  border-color: var(--blue-line);
  color: var(--ink);
}

.db-act.danger:hover:not(:disabled) {
  border-color: #f4caca;
  color: var(--red-d);
}

.day-summary {
  font-size: 12.5px;
  color: var(--ink2);
  margin: -6px 0 12px;
}

.day-empty {
  border: 1px dashed #cdd6e3;
  border-radius: 12px;
  background: #fbfcfe;
  padding: 26px 16px;
  text-align: center;
}

.day-empty p {
  margin: 0 0 10px;
  font-size: 12.5px;
  color: var(--muted);
}

.station {
  display: flex;
  gap: 11px;
}

.rail {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  width: 26px;
}

.rail .num {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  color: #fff;
  font-size: 12px;
  font-weight: 700;
  flex: 0 0 auto;
  background: var(--pin, var(--blue));
  box-shadow: 0 3px 8px -3px rgba(24, 39, 75, 0.35);
}

.rail .vline {
  flex: 1 1 auto;
  width: 2px;
  background: #e4e9f1;
  margin: 3px 0;
  min-height: 14px;
}

.st-body {
  flex: 1 1 auto;
  min-width: 0;
  padding-bottom: 10px;
}

.st-card {
  border: 1px solid var(--line2);
  border-radius: 11px;
  padding: 10px 12px;
  background: #fff;
  transition: 0.14s;
  position: relative;
}

.st-card:hover {
  border-color: var(--blue-line);
  box-shadow: 0 4px 14px -8px rgba(24, 39, 75, 0.2);
}

.st-head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.st-time {
  font-size: 12.5px;
  font-weight: 700;
  color: var(--ink);
  font-variant-numeric: tabular-nums;
}

.st-name {
  font-size: 13.5px;
  font-weight: 700;
  color: var(--ink);
}

.st-cat {
  font-size: 11px;
  font-weight: 600;
  color: var(--blue-d);
  background: var(--blue-soft);
  border-radius: 5px;
  padding: 1px 6px;
}

.st-more {
  margin-left: auto;
  border: 0;
  background: transparent;
  color: #9aa4b2;
  cursor: pointer;
  padding: 2px 5px;
  border-radius: 5px;
  display: grid;
  place-items: center;
}

.st-more:hover,
.st-more.on {
  background: #f4f6fa;
  color: var(--ink2);
}

.st-desc {
  font-size: 12px;
  color: #6b7482;
  margin: 5px 0 0;
  line-height: 1.6;
}

.st-meta {
  display: flex;
  gap: 12px;
  margin-top: 7px;
  font-size: 11.5px;
  color: var(--ink2);
}

.st-meta b {
  font-weight: 700;
  color: var(--ink);
}

.st-booking {
  display: flex;
  align-items: center;
  gap: 5px;
  margin: 7px 0 0;
  font-size: 11.5px;
  color: var(--amber);
}

.st-menu {
  position: absolute;
  right: 10px;
  top: 40px;
  z-index: 20;
  min-width: 128px;
  background: #fff;
  border: 1px solid var(--line2);
  border-radius: 10px;
  box-shadow: 0 12px 30px -12px rgba(24, 39, 75, 0.4);
  padding: 5px;
}

.st-menu button {
  display: block;
  width: 100%;
  text-align: left;
  border: 0;
  background: transparent;
  border-radius: 6px;
  padding: 7px 10px;
  font-size: 12.5px;
  color: var(--ink);
  cursor: pointer;
}

.st-menu button:hover:not(:disabled) {
  background: #f4f6fa;
}

.st-menu button:disabled {
  color: #b3bbc8;
  cursor: not-allowed;
}

.st-menu button.danger {
  color: var(--red-d);
}

.st-menu.move-pop {
  top: 40px;
}

.st-menu .new-day {
  color: var(--blue-d);
  font-weight: 600;
  border-top: 1px solid var(--line-soft);
  border-radius: 0 0 6px 6px;
  margin-top: 2px;
  padding-top: 8px;
}

.add-stop {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  border: 1px dashed #cdd6e3;
  background: #fbfcfe;
  border-radius: 10px;
  color: var(--blue-d);
  font-size: 12.5px;
  font-weight: 600;
  padding: 9px;
  cursor: pointer;
  margin-top: 6px;
}

.add-stop:hover {
  border-color: var(--blue);
  background: var(--blue-soft);
}

.arrive {
  border: 1px solid var(--line2);
  border-radius: 12px;
  padding: 14px 16px;
  margin-top: 6px;
}

.arrive-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 12px;
}

.arrive-title {
  font-size: 15px;
  font-weight: 800;
}

.arrive-hint {
  font-size: 11.5px;
  color: var(--muted);
}

.arrive-stats {
  display: flex;
  align-items: center;
  border: 1px solid var(--line2);
  border-radius: 10px;
  overflow: hidden;
  background: #fbfcfe;
}

.as-item {
  flex: 1;
  text-align: center;
  padding: 13px 8px;
}

.as-item + .as-item {
  border-left: 1px solid var(--line2);
}

.as-item .num {
  font-size: 15px;
  font-weight: 800;
  color: var(--ink);
  white-space: nowrap;
}

.as-item .lbl {
  font-size: 11px;
  color: var(--muted);
  margin-top: 2px;
}

.arrive-note {
  font-size: 11.5px;
  color: var(--muted);
  margin-top: 10px;
}

.arrive-empty {
  border: 1px dashed #cdd6e3;
  border-radius: 10px;
  background: #fbfcfe;
  padding: 14px 16px;
}

.arrive-empty p {
  margin: 0 0 10px;
  font-size: 12.5px;
  color: #5b6472;
}

.wb-section {
  margin-bottom: 26px;
}

.wb-h {
  font-size: 16px;
  font-weight: 800;
  margin: 4px 0 12px;
}

.weather-title {
  font-size: 13px;
  font-weight: 700;
  margin-bottom: 10px;
}

.weather-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: 8px;
}

.wx {
  border: 1px solid var(--line2);
  border-radius: 11px;
  padding: 12px 8px;
  text-align: center;
  background: #fff;
}

.wx .wd {
  font-size: 11.5px;
  color: var(--muted);
}

.wx .wdate {
  font-size: 12.5px;
  font-weight: 700;
  margin-top: 1px;
}

.wx .wtxt {
  font-size: 12px;
  color: var(--ink2);
  margin-top: 8px;
}

.wx .wtemp {
  font-size: 12.5px;
  font-weight: 700;
  margin-top: 3px;
  white-space: nowrap;
}

.wx .wtemp small {
  font-weight: 500;
  color: var(--ink2);
}

.wx-note {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
  color: var(--muted);
  padding: 10px 0;
}

.mini-spin {
  width: 14px;
  height: 14px;
  flex: 0 0 auto;
  border-radius: 50%;
  border: 2px solid var(--blue-line);
  border-top-color: var(--blue);
  animation: page-spin 0.9s linear infinite;
}

.weather-note {
  font-size: 11.5px;
  color: var(--muted);
  margin-top: 10px;
}

.budget-total {
  font-size: 14px;
  font-weight: 700;
  margin-bottom: 14px;
}

.budget-total b {
  font-size: 20px;
  font-weight: 800;
  color: var(--ink);
  margin-left: 4px;
}

.budget-row {
  margin-bottom: 13px;
}

.budget-line {
  display: flex;
  justify-content: space-between;
  font-size: 12.5px;
  margin-bottom: 6px;
}

.budget-line .bl-k {
  color: var(--ink2);
}

.budget-line .bl-v {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.bar-track {
  height: 9px;
  border-radius: 6px;
  background: #eef2f8;
  overflow: hidden;
}

.bar-fill {
  height: 100%;
  border-radius: 6px;
}

.map-second {
  position: absolute;
  left: 12px;
  top: 12px;
  z-index: 5;
  display: flex;
  gap: 8px;
}

.seg {
  display: inline-flex;
  background: rgba(255, 255, 255, 0.97);
  border: 1px solid var(--line2);
  border-radius: 8px;
  padding: 2px;
  box-shadow: var(--shadow-sm);
}

.seg button {
  border: 0;
  background: transparent;
  border-radius: 6px;
  padding: 5px 11px;
  font-size: 12px;
  color: var(--ink2);
  cursor: pointer;
  white-space: nowrap;
}

.seg button.on {
  background: var(--blue);
  color: #fff;
  font-weight: 600;
}

.map-attr-legend {
  position: absolute;
  left: 12px;
  bottom: 12px;
  z-index: 5;
  display: flex;
  gap: 12px;
  background: rgba(255, 255, 255, 0.92);
  border-radius: 8px;
  padding: 5px 10px;
  font-size: 11.5px;
  color: var(--ink2);
}

.legend-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.legend-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  border: 1.5px solid #fff;
  box-shadow: 0 0 0 1px rgba(24, 39, 75, 0.1);
}

/* 弹窗（编辑站点 / 添加站点） */
.modal-mask {
  position: fixed;
  inset: 0;
  z-index: 70;
  background: rgba(17, 22, 32, 0.42);
  display: grid;
  place-items: center;
  padding: 20px;
}

.modal-box {
  width: min(440px, calc(100vw - 28px));
  max-height: 78vh;
  background: #fff;
  border: 1px solid var(--line);
  border-radius: 16px;
  box-shadow: 0 30px 70px -24px rgba(24, 39, 75, 0.5);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  animation: modal-pop 0.18s ease-out;
}

.add-box {
  width: min(480px, calc(100vw - 28px));
}

@keyframes modal-pop {
  from {
    opacity: 0;
    transform: translateY(-8px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

.modal-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
  padding: 17px 20px 14px;
  border-bottom: 1px solid var(--line-soft);
}

.modal-head h2 {
  margin: 0;
  font-size: 17px;
  font-weight: 800;
}

.modal-head p {
  margin: 5px 0 0;
  font-size: 12px;
  color: var(--muted);
}

.head-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.modal-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  padding: 6px 20px 14px;
}

.frow {
  display: grid;
  grid-template-columns: 110px 1fr;
  align-items: center;
  gap: 12px;
  margin-top: 12px;
}

.frow label {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink2);
  line-height: 1.4;
}

.frow textarea.input {
  resize: vertical;
  min-height: 52px;
}

.unit-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.unit-wrap .input {
  flex: 1 1 auto;
}

.unit {
  flex: 0 0 auto;
  font-size: 12px;
  color: var(--muted);
}

.input {
  width: 100%;
  border: 1px solid var(--line);
  border-radius: 9px;
  padding: 8px 11px;
  font-size: 12.5px;
  color: var(--ink);
  background: #fbfcfe;
  outline: none;
  transition: border-color 0.16s, box-shadow 0.16s;
}

.input:focus {
  border-color: var(--blue);
  box-shadow: 0 0 0 3px rgba(43, 110, 242, 0.1);
  background: #fff;
}

.modal-foot {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  padding: 13px 20px;
  border-top: 1px solid var(--line-soft);
  background: #fcfdff;
}

.modal-hint {
  margin-right: auto;
  font-size: 11.5px;
  color: var(--muted);
}

.add-search {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 10px 0 12px;
  flex-wrap: wrap;
}

.add-search .input {
  flex: 1 1 200px;
}

.add-tabs {
  display: flex;
  gap: 6px;
  flex: 0 0 auto;
}

.add-tab {
  border: 1px solid var(--line2);
  background: #fff;
  border-radius: 999px;
  padding: 5px 13px;
  font-size: 12px;
  color: var(--ink2);
  cursor: pointer;
  transition: 0.14s;
}

.add-tab:hover {
  border-color: var(--blue-line);
}

.add-tab.on {
  background: var(--blue);
  border-color: var(--blue);
  color: #fff;
  font-weight: 600;
}

.add-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-bottom: 4px;
}

.add-row {
  display: flex;
  align-items: center;
  gap: 10px;
  border-radius: 10px;
  padding: 9px 10px;
}

.add-row.added {
  color: var(--muted);
}

.row-body {
  min-width: 0;
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.row-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.add-row.added .row-name {
  color: var(--muted);
}

.row-sub {
  font-size: 11.5px;
  color: var(--muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.row-cat {
  flex: 0 0 auto;
  font-size: 11px;
  font-weight: 600;
  color: var(--blue-d);
  background: var(--blue-soft);
  border-radius: 5px;
  padding: 2px 7px;
}

.row-add {
  flex: 0 0 auto;
  border: 1px solid var(--blue);
  background: #fff;
  color: var(--blue-d);
  border-radius: 8px;
  font-size: 12px;
  font-weight: 600;
  padding: 5px 14px;
  cursor: pointer;
}

.row-add:hover:not(:disabled) {
  background: var(--blue-soft);
}

.row-add:disabled {
  border-color: var(--line2);
  color: var(--muted);
  cursor: default;
}

.dest-note {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 4px;
  font-size: 12.5px;
  color: var(--muted);
}

/* 出发地弹层 */
.pop-scrim {
  position: fixed;
  inset: 0;
  z-index: 84;
}

.origin-pop {
  position: fixed;
  z-index: 85;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  width: 320px;
  padding: 14px;
}

.origin-title {
  font-size: 13px;
  font-weight: 700;
  margin-bottom: 10px;
}

.origin-hint {
  margin: 8px 0 0;
  font-size: 11.5px;
  color: var(--muted);
  line-height: 1.6;
}

@media (max-width: 1100px) {
  .chat {
    display: none;
  }
}
</style>
