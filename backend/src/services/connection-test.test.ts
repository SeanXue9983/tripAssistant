import { describe, expect, it, vi } from 'vitest';
import { probeModels, testLlm } from './connection-test.js';

type FetchStub = (...args: never[]) => Promise<Response>;

const asFetch = (stub: FetchStub) => stub as unknown as typeof fetch;

const llm = { apiKey: 'secret-key', baseUrl: 'http://127.0.0.1:8787/v1', model: 'm1', timeoutMs: 1000 };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe('testLlm', () => {
  it('能连通，并且模型在可用列表里', async () => {
    const fetch = asFetch(async () => json({ data: [{ id: 'm1' }, { id: 'm2' }] }));

    expect(await testLlm(llm, fetch)).toEqual({ ok: true, message: '连接正常，可用模型 2 个' });
  });

  it('请求的是模型列表，并带上 API Key', async () => {
    const fetch = vi.fn(async (input: string, init?: RequestInit) => {
      expect(input).toBe('http://127.0.0.1:8787/v1/models');
      expect(init?.headers).toEqual({ authorization: 'Bearer secret-key' });
      return json({ data: [{ id: 'm1' }] });
    });

    expect((await testLlm(llm, asFetch(fetch))).ok).toBe(true);
  });

  it('模型列表接口不返回列表时也算连通', async () => {
    const fetch = asFetch(async () => json({ object: 'list' }));

    expect(await testLlm(llm, fetch)).toEqual({ ok: true, message: '连接正常' });
  });

  it('模型不在可用列表里', async () => {
    const fetch = asFetch(async () => json({ data: [{ id: 'other' }] }));

    expect(await testLlm(llm, fetch)).toEqual({ ok: false, message: '接口能连通，但可用模型里没有“m1”' });
  });

  it('API Key 不对', async () => {
    const fetch = asFetch(async () => json({ error: { message: 'invalid api key' } }, 401));

    expect(await testLlm(llm, fetch)).toEqual({ ok: false, message: 'API Key 不对或者没有权限（HTTP 401）' });
  });

  it('接口地址不对', async () => {
    const fetch = asFetch(async () => json(null, 404));

    expect(await testLlm(llm, fetch)).toEqual({ ok: false, message: '接口返回了 HTTP 404，请检查接口地址' });
  });

  it('连不上时不把原始报错往外带', async () => {
    const fetch = asFetch(async () => {
      throw new TypeError(`fetch failed: secret-key`);
    });

    const report = await testLlm(llm, fetch);

    expect(report).toEqual({ ok: false, message: '连不上模型接口，请检查接口地址和网络' });
  });

  it('超时', async () => {
    const fetch = asFetch(async () => {
      throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    });

    expect(await testLlm(llm, fetch)).toEqual({ ok: false, message: '连接超时，请检查接口地址' });
  });

  it('没有填全时不发请求', async () => {
    const fetch = vi.fn(async () => json({}));

    const report = await testLlm({ ...llm, model: '' }, asFetch(fetch));

    expect(report).toEqual({ ok: false, message: '接口地址、API Key 和模型名都填了才能连接' });
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('probeModels', () => {
  it('返回可用的模型，重复的只留一个', async () => {
    const fetch = asFetch(async () => json({ data: [{ id: 'm2' }, { id: 'm1' }, { id: 'm2' }, { bogus: 1 }] }));

    expect(await probeModels(llm, fetch)).toEqual({ ok: true, models: ['m2', 'm1'] });
  });

  it('没填接口地址或 API Key 时不发请求', async () => {
    const fetch = vi.fn(async () => json({}));

    expect(await probeModels({ ...llm, apiKey: '' }, asFetch(fetch))).toEqual({ ok: false, message: '接口地址和 API Key 都填了才能连接' });
    expect(fetch).not.toHaveBeenCalled();
  });
});
