import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { AmapClient } from './client.js';

type FetchStub = (...args: never[]) => Promise<Response>;

const asFetch = (stub: FetchStub) => stub as unknown as typeof fetch;

const keyed = { webKey: 'test-web-key', webSecret: '' };
const fast = { minIntervalMs: 1 };

/** 高德样子的成功响应。 */
const ok = (body: Record<string, unknown> = {}) =>
  new Response(JSON.stringify({ status: '1', info: 'OK', infocode: '10000', ...body }), { status: 200 });

/** 高德样子的失败响应：HTTP 仍然是 200，靠 status 字段区分成败。 */
const fail = (infocode: string, info: string) =>
  new Response(JSON.stringify({ status: '0', info, infocode }), { status: 200 });

const md5 = (value: string) => createHash('md5').update(value).digest('hex');

const requestedUrl = (fetchImpl: { mock: { calls: unknown[][] } }, index = 0) =>
  new URL(String(fetchImpl.mock.calls[index]?.[0]));

describe('AmapClient', () => {
  it('请求带上 key，参数原样编码', async () => {
    const fetchImpl = vi.fn(async () => ok({ tips: [] }));
    const client = new AmapClient(() => keyed, asFetch(fetchImpl), fast);

    await client.get('/v3/assistant/inputtips', { keywords: '西湖' });

    const url = requestedUrl(fetchImpl);
    expect(url.origin + url.pathname).toBe('https://restapi.amap.com/v3/assistant/inputtips');
    expect(url.searchParams.get('keywords')).toBe('西湖');
    expect(url.searchParams.get('key')).toBe('test-web-key');
    expect(url.searchParams.get('output')).toBe('JSON');
    expect(url.searchParams.has('sig')).toBe(false);
  });

  it('值为空的参数不发送', async () => {
    const fetchImpl = vi.fn(async () => ok());
    const client = new AmapClient(() => keyed, asFetch(fetchImpl), fast);

    await client.get('/v5/place/text', { keywords: '西湖', region: undefined, types: '' });

    expect([...requestedUrl(fetchImpl).searchParams.keys()]).toEqual(['keywords', 'key', 'output']);
  });

  it('配置了签名私钥时按高德的规则追加 sig', async () => {
    const fetchImpl = vi.fn(async () => ok());
    const client = new AmapClient(() => ({ webKey: 'k', webSecret: 'secret' }), asFetch(fetchImpl), fast);

    await client.get('/v5/place/text', { keywords: '灵隐寺', region: '杭州' });

    const url = requestedUrl(fetchImpl);
    // 参数（含 key）按名称升序拼成 k=v&k=v，直接接上私钥做 MD5，不拼请求路径。key 排在 keywords 前面。
    expect(url.searchParams.get('sig')).toBe(md5('key=k&keywords=灵隐寺&output=JSON&region=杭州secret'));
    // 发出去的地址里，值是 URL 编码过的
    expect(url.search).toContain(`keywords=${encodeURIComponent('灵隐寺')}`);
  });

  it('同时发来的请求排队发出，彼此的间隔不小于设定值', async () => {
    const times: number[] = [];
    const fetchImpl = vi.fn(async () => {
      times.push(Date.now());
      return ok();
    });
    const client = new AmapClient(() => keyed, asFetch(fetchImpl), { minIntervalMs: 30 });

    await Promise.all([client.get('/a'), client.get('/b'), client.get('/c')]);

    expect(times).toHaveLength(3);
    expect(times[1]! - times[0]!).toBeGreaterThanOrEqual(25);
    expect(times[2]! - times[1]!).toBeGreaterThanOrEqual(25);
  });

  it('被限流（10021）时自动重试', async () => {
    const fetchImpl = vi
      .fn<() => Promise<Response>>()
      .mockImplementationOnce(async () => fail('10021', 'CUQPS_HAS_EXCEEDED_THE_LIMIT'))
      .mockImplementationOnce(async () => fail('10021', 'CUQPS_HAS_EXCEEDED_THE_LIMIT'))
      .mockImplementationOnce(async () => ok({ value: 1 }));
    const client = new AmapClient(() => keyed, asFetch(fetchImpl), fast);

    const body = await client.get<{ value: number }>('/x');

    expect(body.value).toBe(1);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('重试用完还在被限流时，给出看得懂的提示', async () => {
    const fetchImpl = vi.fn(async () => fail('10021', 'CUQPS_HAS_EXCEEDED_THE_LIMIT'));
    const client = new AmapClient(() => keyed, asFetch(fetchImpl), fast);

    await expect(client.get('/x')).rejects.toMatchObject({
      kind: 'remote',
      infocode: '10021',
      retryable: true,
      message: '高德接口请求过于频繁，请稍后再试',
    });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('Key 不对这类配置问题不重试', async () => {
    const fetchImpl = vi.fn(async () => fail('10001', 'INVALID_USER_KEY'));
    const client = new AmapClient(() => keyed, asFetch(fetchImpl), fast);

    await expect(client.get('/x')).rejects.toMatchObject({
      kind: 'config',
      infocode: '10001',
      retryable: false,
      message: '高德 Web 服务 Key 不正确或已过期，请到设置里检查',
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('额度用完时提示明天再来', async () => {
    const fetchImpl = vi.fn(async () => fail('10003', 'DAILY_QUERY_OVER_LIMIT'));
    const client = new AmapClient(() => keyed, asFetch(fetchImpl), fast);

    await expect(client.get('/x')).rejects.toMatchObject({ kind: 'quota', message: '高德接口今天的调用额度已用完，请明天再试' });
  });

  it('签名校验失败时提示检查私钥', async () => {
    const fetchImpl = vi.fn(async () => fail('10007', 'INVALID_USER_SIGNATURE'));
    const client = new AmapClient(() => ({ webKey: 'k', webSecret: 'bad' }), asFetch(fetchImpl), fast);

    const error = await client.get('/x').catch((reason: unknown) => reason);
    expect(error).toMatchObject({ kind: 'config', retryable: false });
    expect((error as Error).message).toContain('数字签名');
  });

  it('网络错误会重试，仍然失败时报成连不上', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    const client = new AmapClient(() => keyed, asFetch(fetchImpl), fast);

    await expect(client.get('/x')).rejects.toMatchObject({ kind: 'network', retryable: true });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('高德返回 5xx 时重试一次', async () => {
    const fetchImpl = vi
      .fn<() => Promise<Response>>()
      .mockImplementationOnce(async () => new Response('bad gateway', { status: 502 }))
      .mockImplementationOnce(async () => ok({ value: 1 }));
    const client = new AmapClient(() => keyed, asFetch(fetchImpl), fast);

    await expect(client.get('/x')).resolves.toEqual({ status: '1', info: 'OK', infocode: '10000', value: 1 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('高德返回 4xx 时不重试', async () => {
    const fetchImpl = vi.fn(async () => new Response('not found', { status: 404 }));
    const client = new AmapClient(() => keyed, asFetch(fetchImpl), fast);

    await expect(client.get('/x')).rejects.toMatchObject({ kind: 'remote', retryable: false });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('不认识的高德错误码：带上错误码原文', async () => {
    const fetchImpl = vi.fn(async () => fail('20800', 'INVALID_PARAMS'));
    const client = new AmapClient(() => keyed, asFetch(fetchImpl), fast);

    await expect(client.get('/x')).rejects.toMatchObject({ kind: 'remote', infocode: '20800', message: '高德接口返回错误（20800）：INVALID_PARAMS' });
  });

  it('没有配置 Key 时直接报错，不发请求', async () => {
    const fetchImpl = vi.fn(async () => ok());
    const client = new AmapClient(() => ({ webKey: '', webSecret: '' }), asFetch(fetchImpl), fast);

    await expect(client.get('/x')).rejects.toMatchObject({ kind: 'config' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
