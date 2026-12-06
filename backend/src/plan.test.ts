import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { loadSettings } from './config/settings.js';
import { buildServer } from './server.js';

const configured = {
  ...loadSettings({}),
  logLevel: 'silent',
  llm: { apiKey: 'llm-secret-value', baseUrl: 'http://127.0.0.1:9/v1', model: 'test-model', timeoutMs: 15_000 },
  amap: {
    webKey: 'webkey-secret-value',
    webSecret: '',
    jsKey: 'jskey-secret-value',
    securityCode: 'code-secret-value',
  },
};

const dataDirs: string[] = [];
const newSettings = () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'trip-plan-'));
  dataDirs.push(dataDir);
  return { ...configured, dataDir };
};

afterAll(() => {
  for (const dir of dataDirs) rmSync(dir, { recursive: true, force: true });
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const amapOk = (body: Record<string, unknown>) => json({ status: '1', info: 'OK', infocode: '10000', ...body });

/** 规划用到的几个高德接口的最小返回。个别路径可以用 overrides 覆盖。 */
async function withPlanServer(
  overrides: Record<string, () => Response>,
  run: (app: ReturnType<typeof buildServer>) => Promise<void>,
) {
  const fetchImpl = async (input: string | URL) => {
    const url = new URL(String(input));
    const override = overrides[url.pathname];
    if (override) return override();
    switch (url.pathname) {
      case '/v3/config/district':
        return amapOk({ districts: [{ adcode: '330100', name: '杭州市', level: 'city', center: '120.15507,30.27408' }] });
      case '/v5/place/around':
        return amapOk({
          count: '1',
          pois: [
            {
              name: '西湖集(平湖秋月店)',
              id: 'B0017002C6',
              address: '西湖区孤山路',
              location: '120.146125,30.252175',
              typecode: '050100',
              distance: '444',
              business: { rating: '3.7', cost: '23.00' },
            },
          ],
        });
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
                  date: '2026-12-08',
                  week: '2',
                  dayweather: '小雨',
                  nightweather: '小雨',
                  daytemp: '11',
                  nighttemp: '7',
                  daywind: '北',
                  nightwind: '北',
                  daypower: '1-3',
                  nightpower: '1-3',
                },
              ],
            },
          ],
        });
      default:
        return new Response('not prepared', { status: 404 });
    }
  };

  const app = buildServer(newSettings(), { amapMinIntervalMs: 1, fetchImpl: fetchImpl as typeof fetch });
  try {
    await run(app);
  } finally {
    await app.close();
  }
}

// ---------- 模型网关的假响应 ----------

const chunk = (delta: Record<string, unknown>, finishReason: string | null = null) =>
  JSON.stringify({
    id: 'chatcmpl-1',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'test-model',
    choices: [{ index: 0, delta, finish_reason: finishReason }],
  });

const sseResponse = (lines: string[]) =>
  new Response(lines.map((line) => `data: ${line}`).join('\n\n') + '\n\ndata: [DONE]\n\n', {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  });

const DEMO_ITINERARY = {
  title: '杭州 2 日精选',
  days: [
    { title: '湖边一天', stops: [{ candidate: 1, startTime: '09:00', minutes: 90, note: '早上人少' }] },
    { stops: [{ candidate: 1 }] },
  ],
  advice: '记得带伞',
};

/** 把 pi 对模型网关的调用换成假的：第一轮给一个 submit_itinerary 工具调用，第二轮收尾。 */
function stubChatCompletion(options: { itinerary?: unknown; status?: number; hang?: boolean } = {}): void {
  const fake = async (input: string | URL | Request, init?: RequestInit) => {
    if (!String(input).includes('/chat/completions')) {
      return new Response('not prepared', { status: 404 });
    }
    if (options.hang) {
      return new Response(new ReadableStream({ start() {} }), { status: 200, headers: { 'content-type': 'text/event-stream' } });
    }
    if (options.status) return json({ error: 'boom' }, options.status);
    const body = JSON.parse(String(init?.body ?? '{}'));
    const sawToolResult = (body.messages as Array<{ role: string }>).some((message) => message.role === 'tool');
    if (sawToolResult) {
      return sseResponse([chunk({ role: 'assistant', content: '行程已经提交' }), chunk({}, 'stop')]);
    }
    const itinerary = options.itinerary ?? DEMO_ITINERARY;
    return sseResponse([
      chunk({ role: 'assistant' }),
      chunk({
        tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'submit_itinerary', arguments: JSON.stringify(itinerary) } }],
      }),
      chunk({}, 'tool_calls'),
    ]);
  };
  vi.stubGlobal('fetch', fake);
}

const PLAN_REQUEST = {
  destination: '杭州',
  schedule: { mode: 'fixed', startDate: '2026-12-08', endDate: '2026-12-09' },
  preferences: { styles: ['自然风光'], pace: 'relaxed' },
};

const parseEvents = (body: string) =>
  body
    .split('\n')
    .filter((line) => line.startsWith('data: '))
    .map((line) => JSON.parse(line.slice(6)) as { type: string; stage?: string; message?: string; tripId?: string });

async function waitForStatus(app: ReturnType<typeof buildServer>, taskId: string, statuses: string[]) {
  for (let i = 0; i < 200; i += 1) {
    const snapshot = (await app.inject({ method: 'GET', url: `/api/plan/${taskId}` })).json();
    if (statuses.includes(snapshot.status)) return snapshot;
    await new Promise((done) => setTimeout(done, 50));
  }
  throw new Error('任务没有在预期时间内进入目标状态');
}

describe('/api/plan', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('完整跑一遍：收集 → 生成 → 保存成线路', async () => {
    stubChatCompletion();
    await withPlanServer({}, async (app) => {
      const started = await app.inject({ method: 'POST', url: '/api/plan', payload: PLAN_REQUEST });
      expect(started.statusCode).toBe(201);
      const { taskId } = started.json();

      const snapshot = await waitForStatus(app, taskId, ['done', 'failed']);
      expect(snapshot.status).toBe('done');
      expect(snapshot.tripId).toBeTruthy();

      const trip = (await app.inject({ method: 'GET', url: `/api/trips/${snapshot.tripId}` })).json();
      expect(trip).toMatchObject({ title: '杭州 2 日精选', source: 'ai', status: 'ready' });
      expect(trip.days).toHaveLength(2);
      expect(trip.days[0]).toMatchObject({ title: '湖边一天' });
      expect(trip.days[0].stops[0]).toMatchObject({ name: '西湖集(平湖秋月店)', kind: 'meal', startTime: '09:00', minutes: 90, note: '早上人少' });
      expect(trip.days[0].stops[0].location).toMatchObject({ lng: 120.146125, lat: 30.252175 });
      expect(trip.advice).toBe('记得带伞');
      expect(trip.climateNote).toContain('小雨');
      expect(trip.preferences).toMatchObject({ styles: ['自然风光'] });
    });
  });

  it('SSE 先补发历史事件，终态后关闭连接', async () => {
    stubChatCompletion();
    await withPlanServer({}, async (app) => {
      const { taskId } = (await app.inject({ method: 'POST', url: '/api/plan', payload: PLAN_REQUEST })).json();
      await waitForStatus(app, taskId, ['done', 'failed']);

      const events = await app.inject({ method: 'GET', url: `/api/plan/${taskId}/events` });
      expect(events.statusCode).toBe(200);
      expect(events.headers['content-type']).toContain('text/event-stream');
      const payloads = parseEvents(events.body);
      expect(payloads.some((event) => event.type === 'progress' && event.stage === 'discovering')).toBe(true);
      expect(payloads.at(-1)).toMatchObject({ type: 'done' });
    });
  });

  it('请求体不合法时回 400', async () => {
    await withPlanServer({}, async (app) => {
      const response = await app.inject({ method: 'POST', url: '/api/plan', payload: { schedule: PLAN_REQUEST.schedule } });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ error: { message: '请求参数不正确' } });
    });
  });

  it('任务不存在时回 404', async () => {
    await withPlanServer({}, async (app) => {
      expect((await app.inject({ method: 'GET', url: '/api/plan/missing' })).statusCode).toBe(404);
      expect((await app.inject({ method: 'POST', url: '/api/plan/missing/cancel' })).statusCode).toBe(404);
      expect((await app.inject({ method: 'GET', url: '/api/plan/missing/events' })).statusCode).toBe(404);
    });
  });

  it('模型接口挂了：任务失败并说明原因', async () => {
    stubChatCompletion({ status: 500 });
    await withPlanServer({}, async (app) => {
      const { taskId } = (await app.inject({ method: 'POST', url: '/api/plan', payload: PLAN_REQUEST })).json();
      const snapshot = await waitForStatus(app, taskId, ['failed']);
      expect(snapshot.status).toBe('failed');
      expect(snapshot.error).toBeTruthy();
      expect(snapshot.tripId).toBeUndefined();
    });
  });

  it('模型没提交行程：任务失败', async () => {
    stubChatCompletion({
      itinerary: { title: '没有站点', days: [{ stops: [] }] },
    });
    await withPlanServer({}, async (app) => {
      const { taskId } = (await app.inject({ method: 'POST', url: '/api/plan', payload: PLAN_REQUEST })).json();
      const snapshot = await waitForStatus(app, taskId, ['failed', 'done']);
      // 模型收到“每一天都要至少安排一站”的错误提示后会再试一轮；假模型只会原样重发，最后以失败收场
      expect(snapshot.status).toBe('failed');
    });
  });

  it('目的地解析不出来：任务失败', async () => {
    stubChatCompletion();
    await withPlanServer({ '/v3/config/district': () => amapOk({ districts: [] }) }, async (app) => {
      const { taskId } = (
        await app.inject({
          method: 'POST',
          url: '/api/plan',
          payload: { ...PLAN_REQUEST, destination: '不存在的地方xyz' },
        })
      ).json();
      const snapshot = await waitForStatus(app, taskId, ['failed']);
      expect(snapshot.status).toBe('failed');
    });
  });

  it('取消：任务停住并广播已取消', async () => {
    stubChatCompletion({ hang: true });
    await withPlanServer({}, async (app) => {
      const { taskId } = (await app.inject({ method: 'POST', url: '/api/plan', payload: PLAN_REQUEST })).json();
      await waitForStatus(app, taskId, ['running']);
      const cancelled = await app.inject({ method: 'POST', url: `/api/plan/${taskId}/cancel` });
      expect(cancelled.json()).toMatchObject({ status: 'cancelled' });

      const snapshot = (await app.inject({ method: 'GET', url: `/api/plan/${taskId}` })).json();
      expect(snapshot).toMatchObject({ status: 'cancelled' });

      const events = await app.inject({ method: 'GET', url: `/api/plan/${taskId}/events` });
      const payloads = parseEvents(events.body);
      expect(payloads.some((event) => event.type === 'progress' && event.stage === 'cancelled')).toBe(true);
    });
  });
});
