<script setup lang="ts">
// 旅行偏好弹层：同行伙伴、风格、节奏、住宿、时间安排和其他备注，映射到契约里的 Preferences。
import { nextTick, reactive, ref, watch } from 'vue';
import type { Preferences } from '@trip/contract';
import { placePopover } from '@/lib/popover';
import AppIcon from './AppIcon.vue';

/** 契约里这几个字段是 oneOf 推导的联合类型，从 Preferences 上取。 */
type Pace = NonNullable<Preferences['pace']>;
type Lodging = NonNullable<Preferences['lodging']>;
type Timing = NonNullable<Preferences['timing']>;

const props = defineProps<{
  open: boolean;
  anchor: HTMLElement | null;
  preferences: Preferences | null;
}>();

const emit = defineEmits<{ apply: [preferences: Preferences]; close: [] }>();

const pop = ref<HTMLElement | null>(null);
const state = reactive({
  companions: [] as string[],
  styles: [] as string[],
  pace: null as Pace | null,
  lodging: null as Lodging | null,
  timing: null as Timing | null,
  notes: '',
});

const COMPANIONS = ['独自出行', '家庭出行', '情侣出行', '朋友出行', '老人同行'];
const STYLES = ['文化体验', '经典必去', '自然风光', '城市景观', '历史古迹'];
const PACES: Array<{ value: Pace; label: string }> = [
  { value: 'tight', label: '🚄 紧凑' },
  { value: 'moderate', label: '适中' },
  { value: 'relaxed', label: '🌴 宽松' },
];
const LODGINGS: Array<{ value: Lodging; label: string }> = [
  { value: 'comfort', label: '舒适型' },
  { value: 'upscale', label: '高档型' },
  { value: 'luxury', label: '豪华型' },
];
const TIMINGS: Array<{ value: Timing; label: string }> = [
  { value: 'early', label: '偏早出' },
  { value: 'late', label: '偏晚归' },
];

watch(
  () => props.open,
  (open) => {
    if (!open) return;
    const prefs = props.preferences;
    state.companions = [...(prefs?.companions ?? [])];
    state.styles = [...(prefs?.styles ?? [])];
    state.pace = prefs?.pace ?? null;
    state.lodging = prefs?.lodging ?? null;
    state.timing = prefs?.timing ?? null;
    state.notes = prefs?.notes ?? '';
    void nextTick(() => {
      if (pop.value && props.anchor) placePopover(pop.value, props.anchor);
    });
  },
);

function toggle(list: string[], value: string): void {
  const index = list.indexOf(value);
  if (index >= 0) list.splice(index, 1);
  else list.push(value);
}

function clear(): void {
  state.companions = [];
  state.styles = [];
  state.pace = null;
  state.lodging = null;
  state.timing = null;
  state.notes = '';
}

function confirm(): void {
  const preferences: Preferences = {};
  if (state.companions.length > 0) preferences.companions = [...state.companions];
  if (state.styles.length > 0) preferences.styles = [...state.styles];
  if (state.pace) preferences.pace = state.pace;
  if (state.lodging) preferences.lodging = state.lodging;
  if (state.timing) preferences.timing = state.timing;
  if (state.notes.trim()) preferences.notes = state.notes.trim();
  emit('apply', preferences);
  emit('close');
}

const hasSelection = () =>
  state.companions.length > 0 || state.styles.length > 0 || Boolean(state.pace || state.lodging || state.timing) || Boolean(state.notes.trim());
</script>

<template>
  <Teleport to="body">
    <div v-if="props.open" class="pref-scrim" @click="emit('close')"></div>
    <div v-if="props.open" ref="pop" class="popover pref-pop" role="dialog" aria-label="旅行偏好" @keydown.esc="emit('close')">
      <div class="pgroup">
        <div class="ptitle">同行伙伴</div>
        <div class="pchips">
          <button v-for="value in COMPANIONS" :key="value" class="pchip" :class="{ sel: state.companions.includes(value) }" type="button" @click="toggle(state.companions, value)">
            <AppIcon v-if="state.companions.includes(value)" name="check" :size="13" />{{ value }}
          </button>
        </div>
      </div>
      <div class="pgroup">
        <div class="ptitle">风格偏好</div>
        <div class="pchips">
          <button v-for="value in STYLES" :key="value" class="pchip" :class="{ sel: state.styles.includes(value) }" type="button" @click="toggle(state.styles, value)">
            <AppIcon v-if="state.styles.includes(value)" name="check" :size="13" />{{ value }}
          </button>
        </div>
      </div>
      <div class="pgroup">
        <div class="ptitle">行程节奏</div>
        <div class="pchips">
          <button v-for="item in PACES" :key="item.value" class="pchip" :class="{ sel: state.pace === item.value }" type="button" @click="state.pace = state.pace === item.value ? null : item.value">
            {{ item.label }}
          </button>
        </div>
      </div>
      <div class="pgroup">
        <div class="ptitle">住宿偏好</div>
        <div class="pchips">
          <button v-for="item in LODGINGS" :key="item.value" class="pchip" :class="{ sel: state.lodging === item.value }" type="button" @click="state.lodging = state.lodging === item.value ? null : item.value">
            {{ item.label }}
          </button>
        </div>
      </div>
      <div class="pgroup">
        <div class="ptitle">时间安排</div>
        <div class="pchips">
          <button v-for="item in TIMINGS" :key="item.value" class="pchip" :class="{ sel: state.timing === item.value }" type="button" @click="state.timing = state.timing === item.value ? null : item.value">
            {{ item.label }}
          </button>
        </div>
      </div>
      <div class="pgroup pother">
        <div class="ptitle">其他</div>
        <textarea v-model="state.notes" placeholder="在这里输入更多偏好信息"></textarea>
      </div>
      <div class="pref-foot">
        <button class="link-clear" type="button" @click="clear()">清除</button>
        <button class="btn-confirm" type="button" :disabled="!hasSelection()" @click="confirm()">确定</button>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.pref-scrim {
  position: fixed;
  inset: 0;
  z-index: 44;
}

.pref-pop {
  z-index: 50;
  width: 548px;
  max-width: calc(100vw - 24px);
  padding: 16px 18px;
  max-height: calc(100vh - 24px);
  overflow: auto;
}

.pgroup {
  margin-bottom: 15px;
}

.ptitle {
  font-size: 13px;
  font-weight: 700;
  color: var(--ink);
  margin-bottom: 9px;
}

.pchips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.pchip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 1px solid var(--line);
  background: #fff;
  border-radius: 10px;
  padding: 8px 13px;
  font-size: 13px;
  cursor: pointer;
  color: var(--ink);
  transition: 0.14s;
}

.pchip:hover {
  border-color: var(--blue-line);
}

.pchip.sel {
  border-color: var(--blue);
  background: var(--blue-soft);
  color: var(--blue-d);
  font-weight: 600;
}

.pother textarea {
  width: 100%;
  min-height: 62px;
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 10px 12px;
  font-size: 13px;
  resize: vertical;
  color: var(--ink);
  background: #fbfcfe;
  outline: none;
}

.pother textarea:focus {
  border-color: var(--blue);
  box-shadow: 0 0 0 3px rgba(43, 110, 242, 0.1);
}

.pother textarea::placeholder {
  color: var(--muted);
}

.pref-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 6px;
  padding-top: 12px;
  border-top: 1px solid var(--line-soft);
}

.link-clear {
  border: 0;
  background: none;
  color: var(--blue);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  padding: 8px 4px;
}

.link-clear:hover {
  text-decoration: underline;
}
</style>
