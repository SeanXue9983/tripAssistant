import { Readable } from 'node:stream';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import type { FastifyPluginAsync } from 'fastify';
import type { SettingsStore } from '../config/settings-store.js';
import { HttpError } from './http-error.js';

/**
 * 高德 JS API 发到代理上的请求，按路径前缀分流到高德对应的服务器；表里没有的都走 REST 服务。
 * 这是高德官方给的转发规则。
 */
const UPSTREAMS: Array<[prefix: string, origin: string]> = [
  ['v4/map/styles', 'https://webapi.amap.com'],
  ['v3/vectormap', 'https://fmap01.amap.com'],
  ['cloudrecon', 'https://webapi.amap.com'],
];
const REST_ORIGIN = 'https://restapi.amap.com';

const TIMEOUT_MS = 15_000;

/** 把代理上的请求地址换成高德那边的地址，并在查询串末尾带上安全密钥。 */
export function proxyTarget(requestUrl: string, securityCode: string): string {
  const incoming = new URL(requestUrl, 'http://placeholder.invalid');
  // JS API 的一部分请求会把代理前缀重复带一次
  const path = incoming.pathname.replace(/^\/(?:_AMapService\/)+/, '');
  const origin = UPSTREAMS.find(([prefix]) => path.startsWith(prefix))?.[1] ?? REST_ORIGIN;
  const query = incoming.search ? `${incoming.search}&` : '?';
  return `${origin}/${path}${query}jscode=${encodeURIComponent(securityCode)}`;
}

export interface MapRoutesOptions {
  store: SettingsStore;
  /** 测试时替换网络请求。 */
  fetchImpl?: typeof fetch;
}

/**
 * 地图相关：前端加载高德地图要用的配置，以及 JS API 的安全代理。
 * 安全密钥只留在后端：浏览器把 JS API 的请求发到 /_AMapService，由这里补上密钥再转发给高德。
 */
export const mapRoutes: FastifyPluginAsync<MapRoutesOptions> = async (app, { store, fetchImpl = fetch }) => {
  // JS API Key 本来就会出现在浏览器的请求地址里，交给前端不算泄露；安全密钥不在这里给
  app.get('/api/map/config', async () => {
    const { jsKey, securityCode } = store.get().amap;
    return { jsKey, secured: Boolean(securityCode) };
  });

  app.get('/_AMapService/*', async (request, reply) => {
    const { jsKey, securityCode } = store.get().amap;
    if (!jsKey || !securityCode) {
      throw new HttpError(503, '没有配置高德 JS API Key 或安全密钥，请到设置里填写');
    }

    let upstream: Response;
    try {
      upstream = await fetchImpl(proxyTarget(request.url, securityCode), { signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new HttpError(502, '连不上高德地图服务，请检查网络');
    }

    const headers: Record<string, string> = {};
    for (const name of ['content-type', 'cache-control', 'expires']) {
      const value = upstream.headers.get(name);
      if (value) headers[name] = value;
    }
    reply.code(upstream.status).headers(headers);
    // 取回的内容已经解过压，原来的 content-encoding 和 content-length 不能再带，直接把流传回去
    return upstream.body ? Readable.fromWeb(upstream.body as WebReadableStream<Uint8Array>) : undefined;
  });
};
