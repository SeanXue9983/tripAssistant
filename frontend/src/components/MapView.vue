<script setup lang="ts">
// 高德地图容器：加载 JS API、创建地图，再把实例交给外层；分类按钮、缩放这些浮层放在默认插槽里。
import { onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { appConfig, loadAppConfig, openSettings } from '@/lib/app-config';
import { messageOf } from '@/lib/api';
import { loadAMap } from '@/lib/amap';
import type { AMapGeolocation, AMapMap, AMapNamespace } from '@/lib/amap-types';
import AppIcon from './AppIcon.vue';

// 设计稿里的地图是很浅的配色，对应高德的“远山黛”以外的浅色样式 whitesmooth
const LIGHT_STYLE = 'amap://styles/whitesmooth';
const STANDARD_STYLE = 'amap://styles/normal';

const emit = defineEmits<{ ready: [map: AMapMap, amap: AMapNamespace] }>();

const props = withDefaults(
  defineProps<{
    /** 初始视野：[经度, 纬度] 和缩放级别。默认是全国范围。 */
    center?: [number, number];
    zoom?: number;
    /** 地图就绪后自动定位到当前位置；用户拒绝授权或定位失败时保持初始视野。 */
    locateOnLoad?: boolean;
  }>(),
  { center: () => [104.2, 36.2], zoom: 4.6, locateOnLoad: false },
);

const container = ref<HTMLDivElement | null>(null);
const map = shallowRef<AMapMap | null>(null);
const amap = shallowRef<AMapNamespace | null>(null);
const state = ref<'loading' | 'ready' | 'error'>('loading');
const error = ref('');
const unconfigured = ref(false);
const standard = ref(false);

let observer: ResizeObserver | undefined;
let geolocation: AMapGeolocation | undefined;

async function init(): Promise<void> {
  state.value = 'loading';
  error.value = '';
  unconfigured.value = false;
  try {
    await loadAppConfig();
    const config = appConfig.map;
    if (!config?.jsKey) {
      unconfigured.value = true;
      throw new Error('请到设置里填写高德 JS API Key 和安全密钥');
    }
    const ns = await loadAMap(config);
    if (!container.value) return;

    map.value?.destroy();
    const instance = new ns.Map(container.value, {
      viewMode: '2D',
      zoom: props.zoom,
      center: props.center,
      mapStyle: LIGHT_STYLE,
      showIndoorMap: false,
      expandZoomRange: true,
      zooms: [3.5, 20],
      resizeEnable: true,
    });
    instance.addControl(new ns.Scale());
    geolocation = new ns.Geolocation({ enableHighAccuracy: true, timeout: 8000 });

    observer?.disconnect();
    observer = new ResizeObserver(() => instance.resize());
    observer.observe(container.value);

    map.value = instance;
    amap.value = ns;
    state.value = 'ready';
    // 验证用：把地图实例挂到 window 上，测试脚本才能读到中心和缩放
    (window as unknown as Record<string, unknown>).__lastMapView = instance;
    emit('ready', instance, ns);
  } catch (reason) {
    error.value = messageOf(reason);
    state.value = 'error';
  }
}

function zoomBy(delta: number): void {
  const instance = map.value;
  if (instance) instance.setZoom(instance.getZoom() + delta);
}

/** 平滑地移到某个位置。 */
function flyTo(center: [number, number], zoom: number): void {
  map.value?.setZoomAndCenter(zoom, center, false, 600);
}

/** 让一组标记都落在视野里；四周留出浮层占的地方。 */
function fit(overlays: unknown[], maxZoom = 15): void {
  if (overlays.length > 0) map.value?.setFitView(overlays, false, [80, 70, 70, 70], maxZoom);
}

function toggleStyle(): void {
  standard.value = !standard.value;
  map.value?.setMapStyle(standard.value ? STANDARD_STYLE : LIGHT_STYLE);
}

function locate(zoom = 14): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!geolocation || !map.value) {
      reject(new Error('定位功能还没有准备好'));
      return;
    }
    geolocation.getCurrentPosition((statusOrPosition: unknown, result?: unknown) => {
      const point = extractPoint(statusOrPosition, result);
      if (!point) {
        const hint =
          typeof statusOrPosition === 'string' && statusOrPosition !== 'complete'
            ? `定位没有成功（${statusOrPosition}）`
            : '定位没有成功';
        reject(new Error(hint));
        return;
      }
      map.value?.setZoomAndCenter(zoom, point, false, 600);
      resolve();
    });
  });
}

/**
 * 高德 Geolocation 的回调有两种形态：(position)，position.coords 里是经纬度；
 * 或 (status, result)，result.position 是一个 LngLat。都兼容着读。
 */
function extractPoint(statusOrPosition: unknown, result?: unknown): [number, number] | undefined {
  const read = (object: unknown, key: 'lng' | 'lat'): number | undefined => {
    if (object === null || typeof object !== 'object') return undefined;
    const value = (object as Record<string, unknown>)[key];
    if (typeof value === 'number') return value;
    if (typeof value === 'function') {
      const called = (value as () => unknown)();
      return typeof called === 'number' ? called : undefined;
    }
    return undefined;
  };

  const direct = statusOrPosition as { coords?: unknown } | undefined;
  if (direct?.coords && typeof direct.coords === 'object') {
    const lng = read(direct.coords, 'lng');
    const lat = read(direct.coords, 'lat');
    if (lng !== undefined && lat !== undefined) return [lng, lat];
  }

  const candidate = (result ?? statusOrPosition) as { position?: unknown; lnglat?: unknown } | undefined;
  for (const source of [candidate?.position, candidate?.lnglat]) {
    const lng = read(source, 'lng');
    const lat = read(source, 'lat');
    if (lng !== undefined && lat !== undefined) return [lng, lat];
  }
  return undefined;
}

onMounted(init);
onBeforeUnmount(() => {
  observer?.disconnect();
  map.value?.destroy();
});

defineExpose({ map, amap, state, error, retry: init, zoomBy, flyTo, fit, locate, toggleStyle, standard });
</script>

<template>
  <div class="map-view">
    <div ref="container" class="map-view-canvas"></div>

    <div v-if="state === 'loading'" class="map-state" role="status">
      <span class="map-spinner" aria-hidden="true"></span>
      <span>地图加载中…</span>
    </div>

    <div v-else-if="state === 'error'" class="map-state map-state-error" role="alert">
      <AppIcon name="mapBroken" :size="40" class="map-state-icon" />
      <div class="map-state-title">地图加载失败</div>
      <div class="map-state-hint">{{ error }}</div>
      <div class="map-state-actions">
        <button v-if="unconfigured" class="btn btn-primary" type="button" @click="openSettings()">打开设置</button>
        <button v-else class="btn btn-primary" type="button" @click="init()">重新加载</button>
        <button v-if="unconfigured" class="btn" type="button" @click="init()">重新加载</button>
        <button v-else class="btn" type="button" @click="openSettings()">打开设置</button>
      </div>
    </div>

    <slot />
  </div>
</template>

<style scoped>
.map-view {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background: #f2f7fc;
}

.map-view-canvas {
  position: absolute;
  inset: 0;
}

.map-state {
  position: absolute;
  inset: 0;
  z-index: 2;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-size: 13px;
  color: var(--ink2);
  background: #f7fbfe;
  text-align: center;
  padding: 24px;
}

.map-spinner {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 2.5px solid var(--blue-line);
  border-top-color: var(--blue);
  animation: map-spin 0.9s linear infinite;
}

@keyframes map-spin {
  to {
    transform: rotate(360deg);
  }
}

.map-state-error {
  background-image:
    linear-gradient(#e9eef5 1px, transparent 1px),
    linear-gradient(90deg, #e9eef5 1px, transparent 1px);
  background-size: 40px 40px;
  background-color: #f7fbfe;
}

.map-state-icon {
  color: #8d9bb0;
  margin-bottom: 6px;
}

.map-state-title {
  font-size: 15px;
  font-weight: 700;
  color: var(--ink);
}

.map-state-hint {
  font-size: 12.5px;
  color: var(--muted);
  max-width: 420px;
}

.map-state-actions {
  display: flex;
  gap: 8px;
  margin-top: 10px;
}
</style>
