// 加载高德 JS API。
import AMapLoader from '@amap/amap-jsapi-loader';
import type { MapConfig } from './api';
import type { AMapNamespace } from './amap-types';

declare global {
  interface Window {
    _AMapSecurityConfig?: { serviceHost?: string; securityJsCode?: string };
  }
}

let loading: Promise<AMapNamespace> | null = null;

/**
 * 一个页面里只加载一次。配了安全密钥时，地图的请求都发到同源的 /_AMapService，
 * 由后端补上密钥再转发：安全密钥不出现在浏览器的代码里。
 */
export function loadAMap(config: MapConfig): Promise<AMapNamespace> {
  if (loading) return loading;
  if (config.secured) {
    window._AMapSecurityConfig = { serviceHost: `${window.location.origin}/_AMapService` };
  }
  const attempt = AMapLoader.load({
    key: config.jsKey,
    version: '2.0',
    plugins: ['AMap.Scale', 'AMap.Geolocation'],
  }) as Promise<AMapNamespace>;
  loading = attempt;
  // 加载失败（比如网络断了）后允许再试
  attempt.catch(() => {
    if (loading === attempt) loading = null;
  });
  return attempt;
}
