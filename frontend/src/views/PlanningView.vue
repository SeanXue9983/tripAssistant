<script setup lang="ts">
// 规划进度页：左边进度卡（五个步骤、可取消），右边地图上摆候选地点。
// 进度来自后端的 SSE；终态（完成/失败/取消）由服务端关闭连接。
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { AMapMap, AMapMarker, AMapNamespace } from '@/lib/amap-types';
import type { PlanEvent, Place, PlanStage, PlanRequest } from '@trip/contract';
import { api, messageOf } from '@/lib/api';
import { appConfig, loadAppConfig, openSettings } from '@/lib/app-config';
import { scheduleDays, scheduleLabel } from '@/lib/format';
import { clearPlanningTask, loadPlanningTask, planning, savePlanningTask } from '@/lib/planning';
import { showToast } from '@/lib/toast';
import AppIcon from '@/components/AppIcon.vue';
import MapView from '@/components/MapView.vue';

const route = useRoute();
const router = useRouter();

const taskId = computed(() => String(route.params.taskId ?? planning.taskId ?? ''));
const request = ref<PlanRequest | null>(planning.request);
const unconfigured = ref(false);

const snap = reactive({
  status: 'running' as 'running' | 'done' | 'failed' | 'cancelled',
  stage: 'queued' as PlanStage,
  percent: 4,
  message: '正在连接…',
  tripId: null as string | null,
  error: '',
});

const STEP_TITLES = ['确认目的地', '收集景点与美食', '查询天气', '生成行程', '保存线路'];
const STAGE_STEP: Record<PlanStage, number> = {
  queued: 0,
  resolving: 0,
  discovering: 1,
  weather: 2,
  composing: 3,
  saving: 4,
  done: 5,
  failed: 5,
  cancelled: 5,
};
const stageMessages = reactive<Partial<Record<PlanStage, string>>>({});

const currentStep = computed(() => STAGE_STEP[snap.stage] ?? 0);
const steps = computed(() =>
  STEP_TITLES.map((title, index) => {
    const kind = index < currentStep.value ? 'done' : index === currentStep.value && snap.status === 'running' ? 'run' : index === currentStep.value && snap.status !== 'running' ? 'stop' : 'wait';
    return { title, kind, text: stepText(index, kind) };
  }),
);

function stepText(index: number, kind: 'done' | 'run' | 'wait' | 'stop'): string {
  const stageName = (['resolving', 'discovering', 'weather', 'composing', 'saving'] as const)[index];
  if (!stageName) return '';
  const message = stageMessages[stageName];
  if (kind === 'run') return snap.message || '';
  if (kind === 'done') return message ?? '完成';
  if (kind === 'stop') {
    if (snap.status === 'cancelled' && index === currentStep.value) return '已停止，没有生成行程';
    return snap.error || snap.message || '';
  }
  return index === 4 ? '完成后出现在“我的线路”里' : '';
}

const daysPlanned = computed(() => (request.value ? scheduleDays(request.value.schedule) : 0));
const title = computed(() => {
  if (!request.value) return '正在规划行程';
  return `${snap.status === 'cancelled' ? '已取消规划' : `正在规划：${request.value.destination} ${daysPlanned.value} 日`}`;
});
const subtitle = computed(() => {
  if (!request.value) return '';
  const prefs = request.value.preferences;
  const parts: string[] = [scheduleLabel(request.value.schedule)];
  if (prefs?.styles?.length) parts.push(prefs.styles.join('、'));
  if (prefs?.pace) parts.push({ tight: '紧凑', moderate: '适中', relaxed: '宽松' }[prefs.pace]);
  return parts.join(' · ');
});

// 已用时
const elapsed = ref(0);
let elapsedTimer: ReturnType<typeof setInterval> | undefined;
const elapsedLabel = computed(() => {
  const total = Math.floor(elapsed.value);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return minutes > 0 ? `${minutes} 分 ${String(seconds).padStart(2, '0')} 秒` : `${seconds} 秒`;
});

// ---------- SSE ----------
let source: EventSource | undefined;
let errorCount = 0;

function connect(): void {
  if (!taskId.value || snap.status !== 'running') return;
  source?.close();
  const stream = new EventSource(`/api/plan/${encodeURIComponent(taskId.value)}/events`);
  source = stream;
  stream.onmessage = (message) => {
    errorCount = 0;
    try {
      onEvent(JSON.parse(message.data) as PlanEvent);
    } catch {
      // 坏消息忽略
    }
  };
  stream.onerror = () => {
    if (snap.status !== 'running') {
      stream.close();
      return;
    }
    errorCount += 1;
    if (errorCount >= 3) {
      stream.close();
      void checkSnapshotOnce();
    }
  };
}

async function checkSnapshotOnce(): Promise<void> {
  try {
    const snapshot = await api.plan.snapshot(taskId.value);
    applySnapshot(snapshot);
    if (snapshot.status !== 'running') source?.close();
  } catch {
    snap.status = 'failed';
    snap.error = '连接不上规划任务，可能已经过期';
    source?.close();
  }
}

function applySnapshot(snapshot: { status: string; stage?: PlanStage; percent?: number; message?: string; tripId?: string; error?: string }): void {
  snap.status = snapshot.status as typeof snap.status;
  if (snapshot.stage) snap.stage = snapshot.stage;
  snap.percent = snapshot.percent ?? snap.percent;
  snap.message = snapshot.message ?? snap.message;
  snap.tripId = snapshot.tripId ?? null;
  snap.error = snapshot.error ?? '';
  if (snapshot.status === 'done' && snapshot.tripId) finishDone(snapshot.tripId);
}

function onEvent(event: PlanEvent): void {
  if (event.type === 'progress') {
    snap.stage = event.stage;
    snap.percent = event.percent;
    snap.message = event.message;
    stageMessages[event.stage] = event.message;
    if (event.stage === 'cancelled') {
      snap.status = 'cancelled';
      source?.close();
      stopElapsed();
      return;
    }
    if (event.places?.length) addCandidates(event.places);
  } else if (event.type === 'done') {
    snap.status = 'done';
    snap.stage = 'done';
    snap.percent = 100;
    snap.tripId = event.tripId;
    source?.close();
    stopElapsed();
    finishDone(event.tripId);
  } else if (event.type === 'failed') {
    snap.status = 'failed';
    snap.stage = 'failed';
    snap.error = event.message;
    source?.close();
    stopElapsed();
  }
}

let navigated = false;
function finishDone(tripId: string): void {
  clearPlanningTask();
  setTimeout(() => {
    if (!navigated) {
      navigated = true;
      void router.replace(`/trips/${tripId}`);
    }
  }, 500);
}

// ---------- 候选地点 ----------
const view = ref<InstanceType<typeof MapView> | null>(null);
let amap: AMapNamespace | null = null;
let map: AMapMap | null = null;
const markers: AMapMarker[] = [];
const places = ref<Place[]>([]);
const seen = new Set<string>();
const CATEGORY_COLORS: Record<string, string> = {
  sight: '#2fae7a',
  meal: '#f5893d',
  lodging: '#2b6ef2',
  shopping: '#e866a6',
  transport: '#7a64f8',
  other: '#6b7482',
};

function onMapReady(mapInstance: AMapMap, ns: AMapNamespace): void {
  map = mapInstance;
  amap = ns;
  drawCandidates();
}

function addCandidates(list: Place[]): void {
  const fresh: Place[] = [];
  for (const place of list) {
    if (seen.has(place.poiId)) continue;
    seen.add(place.poiId);
    places.value = [...places.value, place];
    fresh.push(place);
  }
  if (fresh.length > 0) drawCandidates();
}

function drawCandidates(): void {
  if (!map || !amap) return;
  for (const marker of markers) map.remove(marker);
  markers.length = 0;
  for (const place of places.value) {
    const marker = new amap.Marker({
      position: [place.location.lng, place.location.lat],
      anchor: 'center',
      zIndex: 30,
      content: `<div class="poi-marker"><span class="dot" style="background:${CATEGORY_COLORS[place.category] ?? CATEGORY_COLORS.other}"></span><span class="name">${place.name}</span></div>`,
    });
    map.add(marker);
    markers.push(marker);
  }
  if (markers.length > 0) view.value?.fit(markers, 14);
}

watch(places, () => drawCandidates(), { deep: true });

// ---------- 操作 ----------
async function cancel(): Promise<void> {
  try {
    const snapshot = await api.plan.cancel(taskId.value);
    applySnapshot({ ...snapshot });
    if (snapshot.status !== 'cancelled') showToast('已经停不下来了：任务刚结束');
    source?.close();
    stopElapsed();
  } catch (reason) {
    showToast(messageOf(reason));
  }
}

async function restart(): Promise<void> {
  if (!request.value) {
    void router.replace('/');
    return;
  }
  try {
    const snapshot = await api.plan.start(request.value);
    savePlanningTask(snapshot.taskId, request.value);
    // 就地重置，重新订阅
    source?.close();
    snap.status = 'running';
    snap.stage = 'queued';
    snap.percent = 4;
    snap.message = '正在准备…';
    snap.tripId = null;
    snap.error = '';
    navigated = false;
    Object.keys(stageMessages).forEach((key) => delete stageMessages[key as PlanStage]);
    startElapsed();
    connect();
  } catch (reason) {
    showToast(messageOf(reason));
  }
}

function startElapsed(): void {
  elapsed.value = 0;
  clearInterval(elapsedTimer);
  elapsedTimer = setInterval(() => {
    elapsed.value += 1;
  }, 1000);
}

function stopElapsed(): void {
  clearInterval(elapsedTimer);
}

// ---------- 生命周期 ----------
onMounted(async () => {
  loadPlanningTask();
  if (!request.value && planning.request) request.value = planning.request;
  await loadAppConfig();
  if (appConfig.health && !appConfig.health.llm.configured) {
    unconfigured.value = true;
    return;
  }
  if (!taskId.value) {
    snap.status = 'failed';
    snap.error = '没有找到规划任务，回首页重新发起';
    return;
  }
  startElapsed();
  connect();
});

onBeforeUnmount(() => {
  source?.close();
  stopElapsed();
});
</script>

<template>
  <div class="app">
    <aside class="sidebar">
      <div class="brand">
        <span class="logo" aria-hidden="true"><AppIcon name="spark" :size="18" /></span>
        <h1><span class="ai">AI</span>行程助手</h1>
        <button class="icon-btn" type="button" title="设置" aria-label="设置" @click="openSettings()">
          <AppIcon name="gear" :size="17" />
        </button>
      </div>

      <!-- 未配置 -->
      <section v-if="unconfigured" class="card">
        <div class="pp-head">
          <div class="pp-ic stop"><AppIcon name="gear" :size="18" /></div>
          <div>
            <h2>还没有配置模型</h2>
            <p>配置好之后，AI 就能按目的地和偏好规划行程</p>
          </div>
        </div>
        <div class="banner warn">
          <span class="b-ic"><AppIcon name="alert" :size="16" /></span>
          <div><b>缺少模型服务配置</b><p>地图数据已就绪，只差模型。填好接口地址和 Key 就能开始规划。</p></div>
        </div>
        <div class="pp-foot">
          <button class="btn-outline" type="button" @click="openSettings()">打开设置</button>
          <button class="btn-outline ghost" type="button" @click="router.replace('/')">手动创建线路</button>
        </div>
      </section>

      <!-- 失败 -->
      <section v-else-if="snap.status === 'failed'" class="card">
        <div class="pp-head">
          <div class="pp-ic fail"><AppIcon name="alert" :size="18" /></div>
          <div>
            <h2>规划没有完成</h2>
            <p>{{ request ? `${request.destination} · ` : '' }}用时 {{ elapsedLabel }}</p>
          </div>
        </div>
        <div class="banner bad">
          <span class="b-ic"><AppIcon name="alert" :size="16" /></span>
          <div><b>模型返回的行程没有生成</b><p>{{ snap.error }}</p></div>
        </div>
        <div class="pp-foot">
          <button class="btn-ai" type="button" @click="restart()"><AppIcon name="spark" :size="14" />重新规划</button>
          <button class="btn-outline" type="button" @click="openSettings()">打开设置</button>
          <button class="link-btn" type="button" @click="router.replace('/')">回到首页</button>
        </div>
      </section>

      <!-- 已取消 -->
      <section v-else-if="snap.status === 'cancelled'" class="card">
        <div class="pp-head">
          <div class="pp-ic stop"><AppIcon name="pause" :size="18" /></div>
          <div>
            <h2>已取消规划</h2>
            <p>{{ request ? `${request.destination} · ` : '' }}用时 {{ elapsedLabel }}</p>
          </div>
        </div>
        <div class="banner info">
          <span class="b-ic"><AppIcon name="info" :size="16" /></span>
          <div><b>已按你的要求停止</b><p>已收集的 {{ places.length }} 个候选地点会保留，重新规划时可以直接使用。</p></div>
        </div>
        <div class="pp-foot">
          <button class="btn-ai" type="button" @click="restart()"><AppIcon name="spark" :size="14" />重新规划</button>
          <button class="btn-outline" type="button" @click="router.replace('/')">手动创建线路</button>
        </div>
      </section>

      <!-- 进行中 / 完成 -->
      <section v-else class="card">
        <div class="pp-head">
          <div class="pp-ic run"><span class="ring"></span><AppIcon name="spark" :size="18" /></div>
          <div>
            <h2>{{ title }}</h2>
            <p>{{ subtitle }}</p>
          </div>
        </div>
        <div class="prog" :class="{ done: snap.status === 'done' }"><i :style="{ width: `${snap.percent}%` }"></i></div>
        <div class="prog-meta">
          <span>{{ snap.status === 'done' ? '完成' : `第 ${Math.min(currentStep + 1, 5)} 步，共 5 步` }}</span>
          <span>已用时 {{ elapsedLabel }}</span>
        </div>
        <div class="steps">
          <div v-for="step in steps" :key="step.title" class="step" :class="step.kind">
            <span class="ic">
              <AppIcon v-if="step.kind === 'done'" name="check" :size="13" />
              <template v-else-if="step.kind === 'run'"><span class="spin" aria-hidden="true"></span></template>
              <template v-else-if="step.kind === 'stop'">–</template>
            </span>
            <div>
              <b>{{ step.title }}</b>
              <p v-if="step.text">{{ step.text }}<template v-if="step.kind === 'run'"><span class="typing"><i></i><i></i><i></i></span></template></p>
            </div>
          </div>
        </div>
        <div class="pp-foot">
          <template v-if="snap.status === 'running'">
            <span class="foot-note">离开页面不会中断规划</span>
            <button class="btn-outline" type="button" @click="cancel()">取消规划</button>
          </template>
          <template v-else>
            <span class="foot-note">行程已保存，正在打开…</span>
          </template>
        </div>
      </section>
    </aside>

    <main class="map-wrap">
      <MapView ref="view" @ready="onMapReady">
        <div class="plan-chip">
          <span v-if="snap.status === 'running'" class="pulse" aria-hidden="true"></span>
          <span>已收集 {{ places.length }} 个候选地点</span>
        </div>
      </MapView>
    </main>
  </div>
</template>

<style scoped>
.app {
  display: flex;
  gap: 14px;
  height: 100vh;
  padding: 14px;
}

.sidebar {
  flex: 0 0 auto;
  width: 44%;
  min-width: 400px;
  max-width: 560px;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: auto;
  padding: 2px 2px 8px;
}

.brand {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 8px 8px 16px;
}

.brand .logo {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  background: linear-gradient(135deg, #4b8dfd, #7a64f8);
  display: grid;
  place-items: center;
  color: #fff;
  box-shadow: 0 6px 14px -6px rgba(80, 100, 240, 0.7);
}

.brand h1 {
  font-size: 19px;
  font-weight: 800;
  letter-spacing: 0.3px;
  margin: 0;
}

.brand h1 .ai {
  color: var(--blue);
}

.brand .icon-btn {
  margin-left: auto;
}

.card {
  background: var(--card);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  padding: 16px;
  box-shadow: var(--shadow-sm);
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.pp-head {
  display: flex;
  align-items: flex-start;
  gap: 12px;
}

.pp-ic {
  width: 38px;
  height: 38px;
  border-radius: 12px;
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  color: var(--blue);
  background: var(--blue-soft);
}

.pp-ic.fail {
  color: #fff;
  background: var(--red);
}

.pp-ic.stop {
  color: var(--ink2);
  background: #eef1f6;
}

.pp-head h2 {
  margin: 0;
  font-size: 16px;
  font-weight: 800;
}

.pp-head p {
  margin: 3px 0 0;
  font-size: 12px;
  color: var(--muted);
}

.pp-ic.run {
  position: relative;
}

.ring {
  position: absolute;
  inset: -4px;
  border-radius: 14px;
  border: 2px solid var(--blue-line);
  border-top-color: var(--blue);
  animation: prog-spin 1.1s linear infinite;
}

@keyframes prog-spin {
  to {
    transform: rotate(360deg);
  }
}

.prog {
  height: 8px;
  border-radius: 6px;
  background: #eef2f8;
  overflow: hidden;
}

.prog i {
  display: block;
  height: 100%;
  border-radius: 6px;
  background: var(--grad);
  transition: width 0.5s ease;
}

.prog.done i {
  background: var(--green);
}

.prog-meta {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: var(--muted);
}

.steps {
  display: flex;
  flex-direction: column;
}

.step {
  display: flex;
  gap: 11px;
  padding: 9px 0;
}

.step .ic {
  width: 22px;
  height: 22px;
  flex: 0 0 auto;
  border-radius: 50%;
  display: grid;
  place-items: center;
  margin-top: 1px;
  font-size: 12px;
  font-weight: 700;
}

.step.done .ic {
  background: var(--green);
  color: #fff;
}

.step.run .ic {
  background: var(--blue-soft);
}

.step.run {
  color: var(--ink);
}

.step.stop .ic {
  background: #eef1f6;
  color: var(--ink2);
}

.step.wait .ic {
  background: #f0f2f6;
}

.step.wait {
  color: var(--muted);
}

.step b {
  font-size: 13px;
  font-weight: 700;
}

.step p {
  margin: 2px 0 0;
  font-size: 12px;
  color: var(--ink2);
  line-height: 1.5;
}

.step.wait p {
  color: var(--muted);
}

.spin {
  width: 13px;
  height: 13px;
  border-radius: 50%;
  border: 2px solid var(--blue-line);
  border-top-color: var(--blue);
  animation: prog-spin 0.9s linear infinite;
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

.pp-foot {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  padding-top: 12px;
  border-top: 1px solid var(--line-soft);
}

.foot-note {
  margin-right: auto;
  font-size: 12px;
  color: var(--muted);
}

.banner {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  border-radius: 12px;
  padding: 12px 14px;
  border: 1px solid transparent;
}

.banner .b-ic {
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  margin-top: 2px;
}

.banner b {
  display: block;
  font-size: 13px;
  font-weight: 700;
}

.banner p {
  margin: 2px 0 0;
  font-size: 12.5px;
  line-height: 1.6;
}

.banner.warn {
  background: var(--amber-soft);
  border-color: #f6e2b0;
  color: var(--amber);
}

.banner.warn p {
  color: #8a6a2a;
}

.banner.bad {
  background: var(--red-soft);
  border-color: #f6d3d3;
  color: #b33136;
}

.banner.bad p {
  color: #a25a5d;
  overflow-wrap: anywhere;
}

.banner.info {
  background: #f4f6fa;
  border-color: var(--line2);
  color: var(--ink);
}

.banner.info p {
  color: var(--ink2);
}

.btn-outline.ghost {
  color: var(--ink2);
  border-color: var(--line2);
}

.link-btn {
  border: 0;
  background: none;
  color: var(--blue-d);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  padding: 8px 2px;
}

/* 地图 */
.map-wrap {
  flex: 1 1 auto;
  position: relative;
  min-width: 0;
  border-radius: var(--radius);
  overflow: hidden;
  border: 1px solid var(--line);
  box-shadow: var(--shadow-sm);
  background: #f2f7fc;
}

.plan-chip {
  position: absolute;
  top: 14px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 3;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  background: rgba(255, 255, 255, 0.97);
  border: 1px solid var(--line);
  border-radius: 999px;
  padding: 7px 14px;
  font-size: 12.5px;
  color: var(--ink);
  box-shadow: var(--shadow-sm);
}

.plan-chip b {
  color: var(--blue-d);
}

.pulse {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--blue);
  animation: pulse 1.4s ease infinite;
}

@keyframes pulse {
  0% {
    box-shadow: 0 0 0 0 rgba(43, 110, 242, 0.4);
  }
  70% {
    box-shadow: 0 0 0 8px rgba(43, 110, 242, 0);
  }
  100% {
    box-shadow: 0 0 0 0 rgba(43, 110, 242, 0);
  }
}

@media (max-width: 900px) {
  .app {
    flex-direction: column;
    height: auto;
    min-height: 100vh;
  }

  .sidebar {
    width: auto;
    max-width: none;
    min-width: 0;
  }

  .map-wrap {
    min-height: 420px;
  }
}
</style>
