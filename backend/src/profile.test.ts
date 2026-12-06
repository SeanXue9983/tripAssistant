import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { Settings } from './config/settings.js';
import { buildServer } from './server.js';

const dataDirs: string[] = [];
afterAll(() => {
  for (const dir of dataDirs) rmSync(dir, { recursive: true, force: true });
});

/** 测试用的一份最小配置：不依赖进程环境变量，数据目录各自独立。 */
function baseSettings(dataDir: string): Settings {
  return {
    host: '127.0.0.1',
    port: 0,
    corsOrigins: [],
    dataDir,
    logLevel: 'silent',
    llm: { apiKey: '', baseUrl: '', model: '', timeoutMs: 1000 },
    amap: { webKey: '', webSecret: '', jsKey: '', securityCode: '' },
  };
}

function makeApp() {
  const dataDir = mkdtempSync(join(tmpdir(), 'trip-profile-'));
  dataDirs.push(dataDir);
  return { app: buildServer(baseSettings(dataDir)), dataDir, config: baseSettings(dataDir) };
}

const HOME = {
  homePlace: { name: '杭州市', location: { lng: 120.155, lat: 30.274 }, adcode: '330100' },
  preferences: { styles: ['自然风光'], pace: 'relaxed' as const },
};

describe('/api/profile', () => {
  it('默认是空的', async () => {
    const { app } = makeApp();
    const response = await app.inject({ method: 'GET', url: '/api/profile' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({});
    await app.close();
  });

  it('保存后能读回，重新构建服务（模拟重启）也还在', async () => {
    const { app, dataDir, config } = makeApp();
    const saved = await app.inject({ method: 'PUT', url: '/api/profile', payload: HOME });
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toMatchObject({ homePlace: { name: '杭州市' }, preferences: { pace: 'relaxed' } });
    await app.close();

    const reopened = buildServer(config);
    const read = await reopened.inject({ method: 'GET', url: '/api/profile' });
    expect(read.json()).toEqual(HOME);
    expect(JSON.parse(readFileSync(join(dataDir, 'profile.json'), 'utf8')).homePlace.name).toBe('杭州市');
    await reopened.close();
  });

  it('内容不合法时回 400', async () => {
    const { app } = makeApp();
    const response = await app.inject({ method: 'PUT', url: '/api/profile', payload: { homePlace: { name: '缺坐标' } } });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { message: '请求参数不正确' } });
    await app.close();
  });

  it('清空后删掉保存的文件', async () => {
    const { app, dataDir } = makeApp();
    await app.inject({ method: 'PUT', url: '/api/profile', payload: HOME });
    expect(readFileSync(join(dataDir, 'profile.json'), 'utf8')).toContain('杭州市');

    const cleared = await app.inject({ method: 'PUT', url: '/api/profile', payload: {} });
    expect(cleared.json()).toEqual({});
    expect(() => readFileSync(join(dataDir, 'profile.json'))).toThrow();
    await app.close();
  });
});
