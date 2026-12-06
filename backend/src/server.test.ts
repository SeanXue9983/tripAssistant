import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { loadSettings } from './config/settings.js';
import { buildServer } from './server.js';

const secrets = [
  'llm-secret-value',
  'webkey-secret-value',
  'sig-secret-value',
  'jskey-secret-value',
  'code-secret-value',
  'override-web-key',
];

const configured = {
  ...loadSettings({}),
  logLevel: 'silent',
  llm: { apiKey: 'llm-secret-value', baseUrl: 'http://127.0.0.1:9/v1', model: 'test-model', timeoutMs: 1000 },
  amap: {
    webKey: 'webkey-secret-value',
    webSecret: 'sig-secret-value',
    jsKey: 'jskey-secret-value',
    securityCode: 'code-secret-value',
  },
};

/** 每个服务用各自的数据目录，免得一个测试保存的设置被另一个测试读到。 */
const dataDirs: string[] = [];
const newSettings = () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'trip-server-'));
  dataDirs.push(dataDir);
  return { ...configured, dataDir };
};
const serverOptions = { amapMinIntervalMs: 1, frontendDistDir: join(tmpdir(), 'trip-frontend-not-built') };

type Call = { url: URL; init?: RequestInit };

afterAll(() => {
  for (const dir of dataDirs) rmSync(dir, { recursive: true, force: true });
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const amapOk = (body: Record<string, unknown>) => json({ status: '1', info: 'OK', infocode: '10000', ...body });
const amapFail = (infocode: string, info: string) => json({ status: '0', info, infocode });

type Overrides = Record<string, (call: Call) => Response>;

/**
 * 起一个服务，把网络请求换成假的：模型接口固定返回一个模型列表，高德接口按路径给一份真实的返回样例。
 * 个别接口可以用 overrides 替换成失败的情况。
 */
async function withServer(
  overrides: Overrides,
  run: (context: { app: ReturnType<typeof buildServer>; urls: URL[]; calls: Call[]; dataDir: string }) => Promise<void>,
) {
  const urls: URL[] = [];
  const calls: Call[] = [];
  const fetchImpl = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const call = { url, init };
    urls.push(url);
    calls.push(call);
    const override = overrides[url.pathname];
    if (override) return override(call);
    if (url.hostname === '127.0.0.1') return json({ data: [{ id: 'test-model' }] });
    switch (url.pathname) {
      case '/v3/config/district':
        return amapOk({
          districts: [{ adcode: '330100', name: '杭州市', level: 'city', center: '120.15507,30.27408' }],
        });
      case '/v3/assistant/inputtips':
        return amapOk({
          tips: [
            { id: 'B023B13L9M', name: '杭州西湖风景名胜区', district: '浙江省杭州市西湖区', adcode: '330106', location: '120.121358,30.222692' },
            { id: [], name: '杭州市', district: '浙江省杭州市', adcode: '330102', location: [] },
          ],
        });
      case '/v5/place/around':
        return amapOk({
          count: '1',
          pois: [
            {
              name: '西湖集(平湖秋月店)',
              id: 'B1',
              location: '120.146125,30.252175',
              typecode: '050100',
              distance: '444',
              business: { rating: '3.7', cost: '23.00' },
              photos: [{ title: '', url: 'http://store.is.autonavi.com/showpic/abc' }],
            },
          ],
        });
      case '/v5/place/detail':
        return amapOk({ pois: [{ name: '灵隐寺', id: 'B023B02842', location: '120.101406,30.240826', adcode: '330106' }] });
      case '/v3/weather/weatherInfo':
        return amapOk({
          forecasts: [
            {
              city: '杭州市',
              adcode: '330100',
              province: '浙江',
              reporttime: '2026-12-06 17:35:35',
              casts: [
                {
                  date: '2026-12-06',
                  week: '7',
                  dayweather: '小雨',
                  nightweather: '中雨',
                  daytemp: '27',
                  nighttemp: '18',
                  daywind: '西南',
                  nightwind: '西南',
                  daypower: '1-3',
                  nightpower: '1-3',
                },
              ],
            },
          ],
        });
      case '/v3/direction/walking':
        return amapOk({
          route: { paths: [{ distance: '4951', duration: '3961', steps: [{ polyline: '120.146293,30.252027;120.146254,30.251992' }] }] },
        });
      case '/v3/direction/driving':
        return amapOk({
          route: {
            paths: [{ distance: '150806', duration: '7079', tolls: '69', toll_distance: '134296', traffic_lights: '14', steps: [{ polyline: '120.619585,31.299379;120.21,30.29' }] }],
          },
        });
      case '/v3/direction/transit/integrated':
        return amapOk({
          route: {
            transits: [
              {
                duration: '3674',
                cost: '3.0',
                walking_distance: '2571',
                segments: [
                  { walking: [], bus: { buslines: [{ name: '197路(文三支路--南环路公交总站)', distance: '3451', polyline: '120.127,30.252;120.133,30.228' }] } },
                ],
              },
            ],
          },
        });
      default:
        return new Response('not prepared', { status: 404 });
    }
  };

  const { dataDir } = newSettings();
  const app = buildServer({ ...configured, dataDir }, { ...serverOptions, fetchImpl: fetchImpl as typeof fetch });
  try {
    await run({ app, urls, calls, dataDir });
  } finally {
    await app.close();
  }
}

describe('GET /api/health', () => {
  it('报告各服务是否已配置', async () => {
    await withServer({}, async ({ app }) => {
      const response = await app.inject({ method: 'GET', url: '/api/health' });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({
        status: 'ok',
        llm: { configured: true, model: 'test-model' },
        amap: { webKey: true, jsKey: true },
      });
    });
  });

  it('不回传任何密钥', async () => {
    await withServer({}, async ({ app }) => {
      const response = await app.inject({ method: 'GET', url: '/api/health' });
      for (const secret of secrets) expect(response.body).not.toContain(secret);
    });
  });

  it('未配置时如实报告未就绪', async () => {
    const bare = loadSettings({});
    const missing = buildServer({ ...newSettings(), llm: bare.llm, amap: bare.amap }, serverOptions);
    const response = await missing.inject({ method: 'GET', url: '/api/health' });
    expect(response.json()).toMatchObject({ llm: { configured: false, model: null }, amap: { webKey: false, jsKey: false } });
    await missing.close();
  });
});

describe('/api/settings', () => {
  it('密钥只以掩码出现，并说明来自 .env', async () => {
    await withServer({}, async ({ app }) => {
      const response = await app.inject({ method: 'GET', url: '/api/settings' });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({
        llm: { baseUrl: 'http://127.0.0.1:9/v1', model: 'test-model', apiKey: { masked: 'llm-****alue', source: 'env' } },
        amap: {
          webKey: { masked: 'webk****alue', source: 'env' },
          webSecret: { masked: 'sig-****alue', source: 'env' },
          jsKey: { masked: 'jske****alue', source: 'env' },
          securityCode: { masked: 'code****alue', source: 'env' },
        },
      });
    });
  });

  it('原样传回掩码不会改动密钥，其他字段照常保存并立刻生效', async () => {
    await withServer({}, async ({ app }) => {
      const response = await app.inject({
        method: 'PUT',
        url: '/api/settings',
        payload: { llm: { apiKey: 'llm-****alue', model: 'new-model' } },
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({ llm: { model: 'new-model', apiKey: { masked: 'llm-****alue', source: 'env' } } });
      const health = await app.inject({ method: 'GET', url: '/api/health' });
      expect(health.json()).toMatchObject({ llm: { configured: true, model: 'new-model' } });
    });
  });

  it('填了新的密钥后覆盖 .env：之后的高德请求用新 Key，并写进 data 目录', async () => {
    await withServer({}, async ({ app, urls, dataDir }) => {
      const saved = await app.inject({ method: 'PUT', url: '/api/settings', payload: { amap: { webKey: 'override-web-key' } } });
      expect(saved.json()).toMatchObject({ amap: { webKey: { masked: 'over****-key', source: 'override' } } });
      expect(existsSync(join(dataDir, 'runtime-settings.json'))).toBe(true);

      await app.inject({ method: 'GET', url: '/api/places/suggest?keyword=hangzhou' });
      expect(urls.at(-1)?.searchParams.get('key')).toBe('override-web-key');
    });
  });

  it('恢复为 .env 配置后删掉保存的文件', async () => {
    await withServer({}, async ({ app, dataDir }) => {
      await app.inject({ method: 'PUT', url: '/api/settings', payload: { amap: { webKey: 'override-web-key' } } });
      expect(existsSync(join(dataDir, 'runtime-settings.json'))).toBe(true);

      const reset = await app.inject({ method: 'DELETE', url: '/api/settings' });

      expect(reset.json()).toMatchObject({ amap: { webKey: { masked: 'webk****alue', source: 'env' } } });
      expect(existsSync(join(dataDir, 'runtime-settings.json'))).toBe(false);
    });
  });

  it('请求体不合法时回 400', async () => {
    await withServer({}, async ({ app }) => {
      const response = await app.inject({ method: 'PUT', url: '/api/settings', payload: { llm: { timeoutMs: 'x' } } });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ error: { message: '请求参数不正确' } });
    });
  });

  it('测试连接：两边都通', async () => {
    await withServer({}, async ({ app, urls }) => {
      const response = await app.inject({ method: 'POST', url: '/api/settings/test' });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({
        llm: { ok: true, message: '连接正常，可用模型 1 个' },
        amap: { ok: true, message: '连接正常' },
      });
      expect(urls.some((url) => url.pathname === '/v3/assistant/inputtips')).toBe(true);
    });
  });

  it('测试连接：分别说明哪里不通', async () => {
    await withServer(
      { '/v1/models': () => json({ error: 'bad key' }, 401), '/v3/assistant/inputtips': () => amapFail('10001', 'INVALID_USER_KEY') },
      async ({ app }) => {
        const response = await app.inject({ method: 'POST', url: '/api/settings/test' });

        expect(response.json()).toEqual({
          llm: { ok: false, message: 'API Key 不对或者没有权限（HTTP 401）' },
          amap: { ok: false, message: '高德 Web 服务 Key 不正确或已过期，请到设置里检查' },
        });
      },
    );
  });

  it('不带请求体但带着 JSON 的 content-type 时，按空对象处理', async () => {
    await withServer({}, async ({ app }) => {
      const response = await app.inject({
        method: 'POST',
        url: '/api/settings/test',
        headers: { 'content-type': 'application/json' },
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({ llm: { ok: true }, amap: { ok: true } });
    });
  });

  it('请求体不是合法的 JSON 时回 400', async () => {
    await withServer({}, async ({ app }) => {
      const response = await app.inject({
        method: 'PUT',
        url: '/api/settings',
        headers: { 'content-type': 'application/json' },
        payload: '{"llm": ',
      });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({ error: { message: '请求体不是合法的 JSON' } });
    });
  });

  it('所有设置接口的响应里都没有密钥原文', async () => {
    await withServer({}, async ({ app }) => {
      const responses = [
        await app.inject({ method: 'PUT', url: '/api/settings', payload: { amap: { webKey: 'override-web-key' } } }),
        await app.inject({ method: 'POST', url: '/api/settings/test' }),
        await app.inject({ method: 'GET', url: '/api/settings' }),
        await app.inject({ method: 'DELETE', url: '/api/settings' }),
      ];

      responses.forEach((response, index) => {
        expect(response.statusCode, `第 ${index + 1} 个请求`).toBe(200);
        for (const secret of secrets) expect(response.body, `第 ${index + 1} 个响应`).not.toContain(secret);
      });
    });
  });
});

describe('设置页的模型列表与按未保存内容测试连接', () => {
  it('模型列表：按当前保存的配置去取', async () => {
    await withServer({}, async ({ app }) => {
      const response = await app.inject({ method: 'POST', url: '/api/settings/models', headers: { 'content-type': 'application/json' } });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ models: ['test-model'] });
    });
  });

  it('模型列表：带上还没保存的接口地址和 API Key 时按它们来取，并且不保存', async () => {
    await withServer({}, async ({ app, calls }) => {
      const response = await app.inject({
        method: 'POST',
        url: '/api/settings/models',
        payload: { llm: { baseUrl: 'http://127.0.0.1:9/other', apiKey: 'brand-new-key' } },
      });

      expect(response.json()).toEqual({ models: ['test-model'] });
      expect(calls.at(-1)?.url.href).toBe('http://127.0.0.1:9/other/models');
      expect(calls.at(-1)?.init?.headers).toEqual({ authorization: 'Bearer brand-new-key' });

      const saved = await app.inject({ method: 'GET', url: '/api/settings' });
      expect(saved.json()).toMatchObject({ llm: { baseUrl: 'http://127.0.0.1:9/v1', apiKey: { masked: 'llm-****alue' } } });
    });
  });

  it('模型列表：原样传回掩码时用已保存的密钥', async () => {
    await withServer(
      {
        '/v1/models': (call) =>
          (call.init?.headers as Record<string, string> | undefined)?.authorization === 'Bearer llm-secret-value'
            ? json({ data: [{ id: 'test-model' }] })
            : json({ error: 'bad key' }, 401),
      },
      async ({ app }) => {
        const response = await app.inject({ method: 'POST', url: '/api/settings/models', payload: { llm: { apiKey: 'llm-****alue' } } });

        expect(response.statusCode).toBe(200);
      },
    );
  });

  it('模型列表：取不到时回 400 并说明原因', async () => {
    await withServer({ '/v1/models': () => json({ error: 'bad key' }, 401) }, async ({ app }) => {
      const response = await app.inject({ method: 'POST', url: '/api/settings/models' });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({ error: { message: 'API Key 不对或者没有权限（HTTP 401）' } });
    });
  });

  it('测试连接：带上还没保存的内容时按它来测，并且不保存', async () => {
    await withServer({ '/v3/assistant/inputtips': () => amapFail('10001', 'INVALID_USER_KEY') }, async ({ app, calls }) => {
      const response = await app.inject({
        method: 'POST',
        url: '/api/settings/test',
        payload: { llm: { model: 'other-model' }, amap: { webKey: 'bad-web-key' } },
      });

      expect(response.json()).toEqual({
        llm: { ok: false, message: '接口能连通，但可用模型里没有“other-model”' },
        amap: { ok: false, message: '高德 Web 服务 Key 不正确或已过期，请到设置里检查' },
      });
      const amapCall = calls.find((call) => call.url.pathname === '/v3/assistant/inputtips');
      expect(amapCall?.url.searchParams.get('key')).toBe('bad-web-key');

      const saved = await app.inject({ method: 'GET', url: '/api/settings' });
      expect(saved.json()).toMatchObject({ llm: { model: 'test-model' }, amap: { webKey: { masked: 'webk****alue', source: 'env' } } });
    });
  });

  it('请求体不合法时回 400', async () => {
    await withServer({}, async ({ app }) => {
      const response = await app.inject({ method: 'POST', url: '/api/settings/models', payload: { llm: { baseUrl: 1 } } });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ error: { message: '请求参数不正确' } });
    });
  });
});

describe('/api/map/config 与 /_AMapService', () => {
  it('地图配置只给前端 JS API Key，不给安全密钥', async () => {
    await withServer({}, async ({ app }) => {
      const response = await app.inject({ method: 'GET', url: '/api/map/config' });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ jsKey: 'jskey-secret-value', secured: true });
    });
  });

  it('安全代理：补上安全密钥后转发给高德，把内容和缓存头原样传回', async () => {
    await withServer(
      {
        '/v4/map/styles': () =>
          new Response('style-bytes', {
            status: 200,
            headers: { 'content-type': 'application/octet-stream', 'cache-control': 'max-age=86400' },
          }),
      },
      async ({ app, urls }) => {
        const response = await app.inject({ method: 'GET', url: '/_AMapService/v4/map/styles?z=12&x=1' });

        expect(response.statusCode).toBe(200);
        expect(response.body).toBe('style-bytes');
        expect(response.headers['content-type']).toContain('application/octet-stream');
        expect(response.headers['cache-control']).toBe('max-age=86400');
        expect(response.body).not.toContain('code-secret-value');

        const target = urls.at(-1)!;
        expect(target.origin).toBe('https://webapi.amap.com');
        expect(target.pathname).toBe('/v4/map/styles');
        expect(target.searchParams.get('x')).toBe('1');
        expect(target.searchParams.get('jscode')).toBe('code-secret-value');
      },
    );
  });

  it('高德那边出错时把状态码和内容带回来', async () => {
    await withServer({ '/v3/vectormap': () => new Response('no tile', { status: 404 }) }, async ({ app }) => {
      const response = await app.inject({ method: 'GET', url: '/_AMapService/v3/vectormap?z=1&x=1&y=1' });

      expect(response.statusCode).toBe(404);
      expect(response.body).toBe('no tile');
    });
  });

  it('连不上高德时回 502', async () => {
    await withServer(
      {
        '/v4/map/styles': () => {
          throw new TypeError('fetch failed');
        },
      },
      async ({ app }) => {
        const response = await app.inject({ method: 'GET', url: '/_AMapService/v4/map/styles?z=1' });

        expect(response.statusCode).toBe(502);
        expect(response.json()).toEqual({ error: { message: '连不上高德地图服务，请检查网络' } });
      },
    );
  });

  it('没有配置 JS API Key 或安全密钥时回 503，提示去设置里填', async () => {
    const bare = loadSettings({});
    const missing = buildServer({ ...newSettings(), amap: bare.amap }, serverOptions);
    const response = await missing.inject({ method: 'GET', url: '/_AMapService/v4/map/styles?z=1' });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ error: { message: '没有配置高德 JS API Key 或安全密钥，请到设置里填写' } });
    expect((await missing.inject({ method: 'GET', url: '/api/map/config' })).json()).toEqual({ jsKey: '', secured: false });
    await missing.close();
  });
});

describe('/api/places', () => {
  it('缺少关键词回 400，并指出是哪个参数', async () => {
    await withServer({}, async ({ app }) => {
      const response = await app.inject({ method: 'GET', url: '/api/places/suggest' });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ error: { message: '请求参数不正确', details: [expect.stringContaining('keyword')] } });
    });
  });

  it('输入提示', async () => {
    await withServer({}, async ({ app, urls }) => {
      const response = await app.inject({ method: 'GET', url: '/api/places/suggest?keyword=hangzhou&city=hangzhou' });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({
        suggestions: [
          { name: '杭州西湖风景名胜区', kind: 'place', poiId: 'B023B13L9M', location: { lng: 120.121358, lat: 30.222692 } },
          { name: '杭州市', kind: 'city' },
        ],
      });
      // Key 只出现在后端发给高德的请求里；配置了签名私钥时请求带 sig
      const sent = urls.at(-1);
      expect(sent?.searchParams.get('key')).toBe('webkey-secret-value');
      expect(sent?.searchParams.has('sig')).toBe(true);
      expect(sent?.searchParams.get('city_limit')).toBe('true');
      expect(response.body).not.toContain('webkey-secret-value');
    });
  });

  it('带中心点的搜索走高德的周边搜索', async () => {
    await withServer({}, async ({ app, urls }) => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/places/search?keyword=tea&category=meal&center=120.15,30.25&radius=1000',
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({
        total: 1,
        hasMore: false,
        places: [{ poiId: 'B1', category: 'meal', distanceMeters: 444, cost: 23, photoUrls: ['http://store.is.autonavi.com/showpic/abc'] }],
      });
      const sent = urls.at(-1);
      expect(sent?.pathname).toBe('/v5/place/around');
      expect(sent?.searchParams.get('location')).toBe('120.150000,30.250000');
      expect(sent?.searchParams.get('radius')).toBe('1000');
      expect(sent?.searchParams.get('types')).toBe('050000');
    });
  });

  it('参数不对时回 400，也不会去请求高德', async () => {
    await withServer({}, async ({ app, urls }) => {
      const requests = [
        '/api/places/search?category=meal',
        '/api/places/search?center=abc',
        '/api/places/search?keyword=tea&center=130.0,60.0',
        '/api/places/search?keyword=tea&pageSize=0',
        '/api/places/search?category=hotel',
        '/api/places/has%20space',
      ];
      for (const url of requests) {
        const response = await app.inject({ method: 'GET', url });
        expect(response.statusCode, url).toBe(400);
      }
      expect(urls).toHaveLength(0);
    });
  });

  it('地点详情', async () => {
    await withServer({}, async ({ app, urls }) => {
      const response = await app.inject({ method: 'GET', url: '/api/places/B023B02842' });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({ poiId: 'B023B02842', name: '灵隐寺', adcode: '330106' });
      expect(urls.at(-1)?.searchParams.get('id')).toBe('B023B02842');
    });
  });
});

describe('/api/weather 与 /api/directions', () => {
  it('天气预报', async () => {
    await withServer({}, async ({ app, urls }) => {
      const response = await app.inject({ method: 'GET', url: '/api/weather?adcode=330100' });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({
        city: '杭州市',
        reportTime: '2026-12-06 17:35:35',
        days: [{ date: '2026-12-06', week: 7, dayWeather: '小雨', dayTemp: 27, nightTemp: 18 }],
      });
      expect(urls.at(-1)?.searchParams.get('city')).toBe('330100');
    });
  });

  it('行政区划代码不是 6 位数字时回 400', async () => {
    await withServer({}, async ({ app }) => {
      const response = await app.inject({ method: 'GET', url: '/api/weather?adcode=12' });
      expect(response.statusCode).toBe(400);
    });
  });

  it('顺序优化：按高德给的驾车时间挑最近的下一站', async () => {
    // 起点 A 固定，B、C、D 谁近先谁；每轮都让批里最后一个 origin 最快
    await withServer(
      {
        '/v3/distance': (call) => {
          const origins = (call.url.searchParams.get('origins') ?? '').split('|');
          return amapOk({
            results: origins.map((origin, index) => ({
              origin_id: String(index + 1),
              dest_id: '1',
              distance: '1000',
              duration: String((origins.length - index) * 100),
            })),
          });
        },
      },
      async ({ app, urls }) => {
        const points = [
          { lng: 120.15507, lat: 30.27408 },
          { lng: 120.146293, lat: 30.252027 },
          { lng: 120.096475, lat: 30.240654 },
          { lng: 120.155739, lat: 30.325542 },
        ];
        const response = await app.inject({ method: 'POST', url: '/api/directions/order', payload: { points } });

        expect(response.statusCode).toBe(200);
        expect(response.json()).toEqual({ order: [0, 3, 2, 1] });
        const call = urls.find((url) => url.pathname === '/v3/distance')!;
        expect(call.searchParams.get('type')).toBe('1');
        expect(call.searchParams.get('origins')?.split('|')).toHaveLength(3);
        expect(call.searchParams.get('destination')).toBe('120.155070,30.274080');
      },
    );
  });

  it('顺序优化：点太少直接返回原顺序，点太多回 400', async () => {
    await withServer({}, async ({ app, urls }) => {
      const one = await app.inject({ method: 'POST', url: '/api/directions/order', payload: { points: [{ lng: 120, lat: 30 }] } });
      expect(one.json()).toEqual({ order: [0] });

      const many = await app.inject({
        method: 'POST',
        url: '/api/directions/order',
        payload: { points: Array.from({ length: 26 }, (_, index) => ({ lng: 120 + index / 100, lat: 30 })) },
      });
      expect(many.statusCode).toBe(400);
      expect(many.json()).toMatchObject({ error: { message: '一次最多排 25 个点' } });
      expect(urls.some((url) => url.pathname === '/v3/distance')).toBe(false);
    });
  });

  it('顺序优化：请求体不合法时回 400', async () => {
    await withServer({}, async ({ app }) => {
      const response = await app.inject({ method: 'POST', url: '/api/directions/order', payload: { points: 'nope' } });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ error: { message: '请求参数不正确' } });
    });
  });

  it('步行路线', async () => {
    await withServer({}, async ({ app, urls }) => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/directions?mode=walk&origin=120.146293,30.252027&destination=120.13,30.23',
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({
        route: {
          mode: 'walk',
          distanceMeters: 4951,
          durationSeconds: 3961,
          polyline: [{ lng: 120.146293, lat: 30.252027 }, { lng: 120.146254, lat: 30.251992 }],
        },
      });
      expect(urls.at(-1)?.searchParams.get('destination')).toBe('120.130000,30.230000');
    });
  });

  it('驾车路线带过路费，只要摘要时不带轨迹', async () => {
    await withServer({}, async ({ app }) => {
      const full = await app.inject({
        method: 'GET',
        url: '/api/directions?mode=drive&origin=120.619585,31.299379&destination=120.212605,30.290846',
      });
      expect(full.statusCode).toBe(200);
      expect(full.json()).toMatchObject({
        route: { mode: 'drive', distanceMeters: 150806, durationSeconds: 7079, tolls: 69, tollRoadMeters: 134296, trafficLights: 14 },
      });
      expect(full.json().route.polyline.length).toBeGreaterThan(1);

      const summary = await app.inject({
        method: 'GET',
        url: '/api/directions?mode=drive&origin=120.619585,31.299379&destination=120.212605,30.290846&polyline=false',
      });
      expect(summary.statusCode).toBe(200);
      expect(summary.json().route).toMatchObject({ tolls: 69, tollRoadMeters: 134296, trafficLights: 14, polyline: [] });
    });
  });

  it('公交路线要带上城市', async () => {
    await withServer({}, async ({ app, urls }) => {
      const missing = await app.inject({
        method: 'GET',
        url: '/api/directions?mode=transit&origin=120.15,30.25&destination=120.13,30.23',
      });
      expect(missing.statusCode).toBe(400);
      expect(missing.json()).toMatchObject({ error: { message: '查公交路线需要指定所在城市' } });
      expect(urls).toHaveLength(0);

      const response = await app.inject({
        method: 'GET',
        url: '/api/directions?mode=transit&origin=120.15,30.25&destination=120.13,30.23&city=330100',
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({ route: { mode: 'transit', lines: ['197路'], cost: 3, walkingDistanceMeters: 2571 } });
      expect(urls.at(-1)?.searchParams.get('city')).toBe('330100');
    });
  });

  it('出行方式写错时回 400', async () => {
    await withServer({}, async ({ app }) => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/directions?mode=fly&origin=120.15,30.25&destination=120.13,30.23',
      });
      expect(response.statusCode).toBe(400);
    });
  });
});

describe('高德接口出错时', () => {
  it('Key 不对这类配置问题回 503，给出提示，不带密钥', async () => {
    await withServer({ '/v3/assistant/inputtips': () => amapFail('10001', 'INVALID_USER_KEY') }, async ({ app }) => {
      const response = await app.inject({ method: 'GET', url: '/api/places/suggest?keyword=hangzhou' });

      expect(response.statusCode).toBe(503);
      expect(response.json()).toEqual({ error: { message: '高德 Web 服务 Key 不正确或已过期，请到设置里检查', infocode: '10001' } });
      expect(response.body).not.toContain('webkey-secret-value');
    });
  });

  it('没有配置高德 Key 时回 503，提示去设置里填', async () => {
    const bare = loadSettings({});
    const missing = buildServer({ ...newSettings(), amap: bare.amap }, serverOptions);
    const response = await missing.inject({ method: 'GET', url: '/api/weather?adcode=330100' });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({ error: { message: '还没有配置高德 Web 服务 Key，请到设置里填写' } });
    await missing.close();
  });

  it('查不到回 404', async () => {
    await withServer({ '/v3/weather/weatherInfo': () => amapOk({ forecasts: [] }) }, async ({ app }) => {
      const response = await app.inject({ method: 'GET', url: '/api/weather?adcode=999999' });

      expect(response.statusCode).toBe(404);
      expect(response.json()).toEqual({ error: { message: '没有查到这个地区的天气' } });
    });
  });

  it('高德没有正常响应时回 502', async () => {
    await withServer({ '/v5/place/detail': () => new Response('bad gateway', { status: 502 }) }, async ({ app, urls }) => {
      const response = await app.inject({ method: 'GET', url: '/api/places/B023B02842' });

      // 5xx 会重试两次，仍然不行才报给前端
      expect(response.statusCode).toBe(502);
      expect(response.json()).toMatchObject({ error: { message: '高德接口没有正常响应（HTTP 502）' } });
      expect(urls).toHaveLength(3);
    });
  });
});

describe('/api/trips', () => {
  const content = () => ({
    title: '杭州 2 日：西湖环线与灵隐祈福',
    destination: { name: '杭州西湖风景名胜区', location: { lng: 120.121358, lat: 30.222692 }, adcode: '330100' },
    origin: { name: '苏州市', location: { lng: 120.619585, lat: 31.299379 }, adcode: '320500' },
    schedule: { mode: 'fixed', startDate: '2026-12-08', endDate: '2026-12-09' },
    preferences: { pace: 'moderate' },
    days: [
      {
        date: '2026-12-08',
        title: '西湖环线',
        stops: [
          { id: 's1', kind: 'sight', name: '断桥残雪', location: { lng: 120.151347, lat: 30.258151 }, startTime: '09:00', minutes: 45, photoUrl: 'http://example.test/bridge.jpg' },
          { id: 's2', kind: 'meal', name: '平湖秋月茶楼', startTime: '11:30', minutes: 60, cost: 80 },
        ],
      },
      {
        date: '2026-12-09',
        stops: [
          { id: 's3', kind: 'sight', name: '灵隐寺', startTime: '09:30', minutes: 120, cost: 45 },
          { id: 's4', kind: 'lodging', name: '西子湖四季酒店', cost: 400 },
        ],
      },
    ],
  });

  it('新建后能查到，预算和封面由后端补上', async () => {
    await withServer({}, async ({ app, dataDir }) => {
      const created = await app.inject({ method: 'POST', url: '/api/trips', payload: content() });

      expect(created.statusCode).toBe(201);
      const trip = created.json();
      expect(trip).toMatchObject({
        title: '杭州 2 日：西湖环线与灵隐祈福',
        status: 'draft',
        source: 'manual',
        coverUrl: 'http://example.test/bridge.jpg',
        budget: { tickets: 45, meals: 80, lodging: 400, transport: 0, shopping: 0, total: 525 },
      });
      expect(existsSync(join(dataDir, 'trips', `${trip.id}.json`))).toBe(true);

      const shown = await app.inject({ method: 'GET', url: `/api/trips/${trip.id}` });
      expect(shown.statusCode).toBe(200);
      expect(shown.json()).toEqual(trip);

      const listed = await app.inject({ method: 'GET', url: '/api/trips' });
      expect(listed.json()).toEqual({
        trips: [expect.objectContaining({ id: trip.id, destination: '杭州西湖风景名胜区', dayCount: 2, stopCount: 4, budgetTotal: 525, updatedAt: trip.updatedAt })],
      });
    });
  });

  it('内容不合法时不保存', async () => {
    await withServer({}, async ({ app }) => {
      const empty = await app.inject({ method: 'POST', url: '/api/trips', payload: { ...content(), title: '' } });
      expect(empty.statusCode).toBe(400);

      // 预算由后端算，提交上来的不收
      const managed = await app.inject({ method: 'POST', url: '/api/trips', payload: { ...content(), budget: {} } });
      expect(managed.statusCode).toBe(400);

      expect((await app.inject({ method: 'GET', url: '/api/trips' })).json()).toEqual({ trips: [] });
    });
  });

  it('保存是整条覆盖；带着旧的保存时间来保存会报冲突', async () => {
    await withServer({}, async ({ app }) => {
      const trip = (await app.inject({ method: 'POST', url: '/api/trips', payload: content() })).json();

      const saved = await app.inject({ method: 'PUT', url: `/api/trips/${trip.id}`, payload: { ...content(), title: '改过名字' } });
      expect(saved.statusCode).toBe(200);
      expect(saved.json()).toMatchObject({ id: trip.id, title: '改过名字', createdAt: trip.createdAt });
      expect(Date.parse(saved.json().updatedAt)).toBeGreaterThan(Date.parse(trip.updatedAt));

      const stale = await app.inject({
        method: 'PUT',
        url: `/api/trips/${trip.id}`,
        headers: { 'if-match': trip.updatedAt },
        payload: { ...content(), title: '拿着旧版本的修改' },
      });
      expect(stale.statusCode).toBe(409);
      expect(stale.json()).toEqual({ error: { message: '这条线路在别处被改过，请重新打开后再修改' } });

      const fresh = await app.inject({
        method: 'PUT',
        url: `/api/trips/${trip.id}`,
        headers: { 'if-match': saved.json().updatedAt },
        payload: { ...content(), title: '拿着新版本的修改' },
      });
      expect(fresh.statusCode).toBe(200);

      expect((await app.inject({ method: 'GET', url: `/api/trips/${trip.id}` })).json().title).toBe('拿着新版本的修改');
    });
  });

  it('删除后查不到，再删一次回 404', async () => {
    await withServer({}, async ({ app }) => {
      const trip = (await app.inject({ method: 'POST', url: '/api/trips', payload: content() })).json();

      expect((await app.inject({ method: 'DELETE', url: `/api/trips/${trip.id}` })).statusCode).toBe(204);

      const gone = await app.inject({ method: 'GET', url: `/api/trips/${trip.id}` });
      expect(gone.statusCode).toBe(404);
      expect(gone.json()).toEqual({ error: { message: '这条线路不存在，可能已经被删除' } });
      expect((await app.inject({ method: 'DELETE', url: `/api/trips/${trip.id}` })).statusCode).toBe(404);
    });
  });

  it('不存在的线路回 404，编号写得不合法回 400', async () => {
    await withServer({}, async ({ app }) => {
      expect((await app.inject({ method: 'GET', url: '/api/trips/missing' })).statusCode).toBe(404);
      expect((await app.inject({ method: 'PUT', url: '/api/trips/missing', payload: content() })).statusCode).toBe(404);
      expect((await app.inject({ method: 'GET', url: '/api/trips/has%20space' })).statusCode).toBe(400);
    });
  });
});
