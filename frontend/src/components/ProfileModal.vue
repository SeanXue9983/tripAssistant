<script setup lang="ts">
// 个人信息：常住地（带高德补全）和默认旅行偏好。保存在本机的数据目录里。
import { computed, reactive, ref, watch } from 'vue';
import type { Destination, PlaceCategory, Preferences, UserProfile } from '@trip/contract';
import { api, messageOf } from '@/lib/api';
import { applyProfile, userProfile } from '@/lib/profile';
import { showToast } from '@/lib/toast';
import AppIcon from './AppIcon.vue';
import DestinationField from './DestinationField.vue';

const props = defineProps<{ open: boolean }>();

const emit = defineEmits<{ close: [] }>();

const open = computed(() => props.open);

const homePlace = ref<Destination | null>(null);
const state = reactive({
  companions: [] as string[],
  styles: [] as string[],
  pace: null as NonNullable<Preferences['pace']> | null,
  lodging: null as NonNullable<Preferences['lodging']> | null,
  timing: null as NonNullable<Preferences['timing']> | null,
  notes: '',
});

const COMPANIONS = [
  { value: '独自出行', label: '👤 独自出行' },
  { value: '家庭出行', label: '👨‍👩‍👧 家庭出行' },
  { value: '情侣出行', label: '💑 情侣出行' },
  { value: '朋友出行', label: '👥 朋友出行' },
  { value: '老人同行', label: '👴 老人同行' },
];
const STYLES = [
  { value: '文化体验', label: '🎭 文化体验' },
  { value: '经典必去', label: '⭐ 经典必去' },
  { value: '自然风光', label: '🌿 自然风光' },
  { value: '城市景观', label: '🏙️ 城市景观' },
  { value: '历史古迹', label: '🏛️ 历史古迹' },
];
const PACES: Array<{ value: NonNullable<Preferences['pace']>; label: string }> = [
  { value: 'tight', label: '🚄 紧凑' },
  { value: 'moderate', label: '适中' },
  { value: 'relaxed', label: '🌴 宽松' },
];
const LODGINGS: Array<{ value: NonNullable<Preferences['lodging']>; label: string }> = [
  { value: 'comfort', label: '舒适型' },
  { value: 'upscale', label: '高档型' },
  { value: 'luxury', label: '豪华型' },
];
const TIMINGS: Array<{ value: NonNullable<Preferences['timing']>; label: string }> = [
  { value: 'early', label: '偏早出' },
  { value: 'late', label: '偏晚归' },
];

watch(open, (value) => {
  if (!value) return;
  const place = userProfile.homePlace;
  homePlace.value = place ? { kind: 'place' as const, name: place.name, poiId: place.poiId, center: place.location, adcode: place.adcode ?? '' } : null;
  const prefs = userProfile.preferences;
  state.companions = [...(prefs?.companions ?? [])];
  state.styles = [...(prefs?.styles ?? [])];
  state.pace = prefs?.pace ?? null;
  state.lodging = prefs?.lodging ?? null;
  state.timing = prefs?.timing ?? null;
  state.notes = prefs?.notes ?? '';
});

function toggle(list: string[], value: string): void {
  const index = list.indexOf(value);
  if (index >= 0) list.splice(index, 1);
  else list.push(value);
}

function clearAll(): void {
  homePlace.value = null;
  state.companions = [];
  state.styles = [];
  state.pace = null;
  state.lodging = null;
  state.timing = null;
  state.notes = '';
}

function close(): void {
  emit('close');
}

async function save(): Promise<void> {
  const profile: UserProfile = {};
  if (homePlace.value) {
    // 契约里的 PlaceRef：字段是 location，不带多余的 kind
    profile.homePlace = {
      name: homePlace.value.name,
      poiId: homePlace.value.poiId,
      location: homePlace.value.center,
      adcode: homePlace.value.adcode,
    };
  }
  const preferences: Preferences = {};
  if (state.companions.length > 0) preferences.companions = [...state.companions];
  if (state.styles.length > 0) preferences.styles = [...state.styles];
  if (state.pace) preferences.pace = state.pace;
  if (state.lodging) preferences.lodging = state.lodging;
  if (state.timing) preferences.timing = state.timing;
  if (state.notes.trim()) preferences.notes = state.notes.trim();
  if (Object.keys(preferences).length > 0) profile.preferences = preferences;

  try {
    const saved = await api.profile.save(profile);
    applyProfile(saved);
    showToast('个人信息已保存');
    close();
  } catch (reason) {
    showToast(messageOf(reason));
  }
}

function onPickHome(picked: Destination): void {
  homePlace.value = picked;
}

const hasAny = () => Boolean(homePlace.value) || state.companions.length > 0 || state.styles.length > 0 || Boolean(state.pace || state.lodging || state.timing) || Boolean(state.notes.trim());
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="settings-mask" @click.self="close()"></div>
    <div v-if="open" class="modal" role="dialog" aria-modal="true" aria-label="个人信息" @keydown.esc="close()">
      <div class="modal-head">
        <div>
          <h2>个人信息</h2>
          <p>保存在本机，用于地图定位的兜底和规划时的默认偏好。</p>
        </div>
        <button class="icon-btn" type="button" title="关闭" aria-label="关闭" @click="close()">
          <AppIcon name="close" :size="16" />
        </button>
      </div>

      <div class="modal-body">
        <div class="fs">
          <div class="fh">
            <span class="ic"><AppIcon name="pin" :size="16" /></span>
            常住地
          </div>
          <div class="fh-note">定位失败时，主页地图会显示常住地。</div>
          <DestinationField variant="inline" :destination="homePlace" placeholder="城市 / 地标，如 杭州" @select="onPickHome" />
          <div v-if="homePlace" class="home-picked">
            <span>已选 <b>{{ homePlace.name }}</b></span>
            <button class="link-btn" type="button" @click="homePlace = null">清除</button>
          </div>
        </div>

        <div class="fs">
          <div class="fh">
            <span class="ic"><AppIcon name="heart" :size="16" /></span>
            旅行偏好
          </div>
          <div class="fh-note">AI 规划时没有另填偏好，就用这里的默认值。</div>
          <div class="pgroup"><div class="ptitle">同行伙伴</div><div class="pchips">
            <button v-for="item in COMPANIONS" :key="item.value" class="pchip" :class="{ sel: state.companions.includes(item.value) }" type="button" @click="toggle(state.companions, item.value)">{{ item.label }}</button>
          </div></div>
          <div class="pgroup"><div class="ptitle">风格偏好</div><div class="pchips">
            <button v-for="item in STYLES" :key="item.value" class="pchip" :class="{ sel: state.styles.includes(item.value) }" type="button" @click="toggle(state.styles, item.value)">{{ item.label }}</button>
          </div></div>
          <div class="pgroup"><div class="ptitle">行程节奏</div><div class="pchips">
            <button v-for="item in PACES" :key="item.value" class="pchip" :class="{ sel: state.pace === item.value }" type="button" @click="state.pace = state.pace === item.value ? null : item.value">{{ item.label }}</button>
          </div></div>
          <div class="pgroup"><div class="ptitle">住宿偏好</div><div class="pchips">
            <button v-for="item in LODGINGS" :key="item.value" class="pchip" :class="{ sel: state.lodging === item.value }" type="button" @click="state.lodging = state.lodging === item.value ? null : item.value">{{ item.label }}</button>
          </div></div>
          <div class="pgroup"><div class="ptitle">时间安排</div><div class="pchips">
            <button v-for="item in TIMINGS" :key="item.value" class="pchip" :class="{ sel: state.timing === item.value }" type="button" @click="state.timing = state.timing === item.value ? null : item.value">{{ item.label }}</button>
          </div></div>
          <div class="pgroup"><div class="ptitle">其他</div>
            <textarea v-model="state.notes" class="notes" placeholder="想让我们默认记住的偏好"></textarea>
          </div>
        </div>
      </div>

      <div class="modal-foot">
        <button class="link-btn" type="button" @click="clearAll()">清除全部</button>
        <button class="btn-confirm" type="button" :disabled="!hasAny()" @click="save()">保存</button>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.settings-mask {
  position: fixed;
  inset: 0;
  z-index: 60;
  background: rgba(17, 22, 32, 0.42);
}

.modal {
  position: fixed;
  z-index: 70;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  width: min(560px, calc(100vw - 28px));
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

@keyframes modal-pop {
  from {
    opacity: 0;
    transform: translate(-50%, -50%) translateY(-8px);
  }
  to {
    opacity: 1;
    transform: translate(-50%, -50%);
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
  font-size: 18px;
  font-weight: 800;
}

.modal-head p {
  margin: 6px 0 0;
  font-size: 12px;
  color: var(--muted);
}

.modal-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  padding: 2px 20px 12px;
}

.fs {
  padding: 14px 0;
  border-bottom: 1px solid var(--line-soft);
}

.fs:last-of-type {
  border-bottom: 0;
}

.fh {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  font-weight: 700;
}

.fh .ic {
  display: grid;
  place-items: center;
  color: var(--blue);
}

.fh-note {
  margin: 4px 0 10px;
  font-size: 11.5px;
  color: var(--muted);
}

.home-picked {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 8px;
  font-size: 12px;
  color: var(--ink2);
}

.home-picked b {
  color: var(--blue-d);
}

.pgroup {
  margin-bottom: 12px;
}

.ptitle {
  font-size: 12.5px;
  font-weight: 700;
  color: var(--ink);
  margin-bottom: 8px;
}

.pchips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.pchip {
  border: 1px solid var(--line);
  background: #fff;
  border-radius: 10px;
  padding: 7px 12px;
  font-size: 12.5px;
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

.notes {
  width: 100%;
  min-height: 56px;
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 9px 12px;
  font-size: 12.5px;
  resize: vertical;
  color: var(--ink);
  background: #fbfcfe;
  outline: none;
  font-family: inherit;
}

.notes:focus {
  border-color: var(--blue);
  box-shadow: 0 0 0 3px rgba(43, 110, 242, 0.1);
}

.modal-foot {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 13px 20px;
  border-top: 1px solid var(--line-soft);
  background: #fcfdff;
}

.link-btn {
  margin-right: auto;
}

.btn-confirm {
  border: 0;
  border-radius: 10px;
  padding: 9px 24px;
  font-size: 13px;
  font-weight: 600;
  background: var(--blue);
  color: #fff;
  cursor: pointer;
}

.btn-confirm:hover:not(:disabled) {
  background: var(--blue-d);
}

.btn-confirm:disabled {
  background: #eef1f5;
  color: #b3bbc8;
}
</style>
