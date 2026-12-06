// 整个应用共用的配置：各服务是否就绪、运行设置、地图配置，以及设置弹窗的开合。
import { reactive } from 'vue';
import type { PublicSettings } from '@trip/contract';
import { api, type Health, type MapConfig, messageOf } from './api';

export const appConfig = reactive({
  loaded: false,
  error: '',
  health: null as Health | null,
  settings: null as PublicSettings | null,
  map: null as MapConfig | null,
  settingsOpen: false,
});

let pending: Promise<void> | null = null;

/** 读取健康状态、运行设置和地图配置。读过的不再重复读；正在读时共用同一次请求。 */
export async function loadAppConfig(): Promise<void> {
  if (appConfig.loaded) return;
  if (pending) return pending;

  pending = (async () => {
    const [health, settings, map] = await Promise.all([api.health(), api.settings(), api.mapConfig()]);
    appConfig.health = health;
    appConfig.settings = settings;
    appConfig.map = map;
    appConfig.loaded = true;
  })();
  try {
    await pending;
    appConfig.error = '';
  } catch (error) {
    appConfig.error = messageOf(error);
  } finally {
    pending = null;
  }
}

/** 设置保存之后重新读一遍。 */
export async function reloadAppConfig(): Promise<void> {
  appConfig.loaded = false;
  await loadAppConfig();
}

export const openSettings = (): void => {
  appConfig.settingsOpen = true;
};
