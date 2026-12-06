import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { serveFrontend } from './frontend.js';

const dir = mkdtempSync(join(tmpdir(), 'trip-frontend-'));
const dist = join(dir, 'dist');

// 先不建构建目录，测完“还没构建”的情况再建
let app = Fastify();
serveFrontend(app, dist);

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('serveFrontend', () => {
  it('还没有构建产物时，未知路径按接口不存在处理', async () => {
    const response = await app.inject({ method: 'GET', url: '/' });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: { message: '接口不存在' } });
    await app.close();
  });

  describe('有构建产物时', () => {
    beforeAll(async () => {
      mkdirSync(join(dist, 'assets'), { recursive: true });
      writeFileSync(join(dist, 'index.html'), '<!doctype html><div id="app"></div>', 'utf8');
      writeFileSync(join(dist, 'assets', 'app-abc123.js'), 'console.log("app")', 'utf8');
      writeFileSync(join(dist, 'favicon.ico'), 'icon-bytes', 'utf8');
      app = Fastify();
      serveFrontend(app, dist);
      app.get('/api/ping', async () => ({ pong: true }));
    });
    afterAll(() => app.close());

    it('首页和前端路由的路径都回 index.html，并且不缓存', async () => {
      for (const url of ['/', '/trips/abc', '/trips/abc?x=1']) {
        const response = await app.inject({ method: 'GET', url });
        expect(response.statusCode, url).toBe(200);
        expect(response.headers['content-type']).toContain('text/html');
        expect(response.headers['cache-control']).toBe('no-cache');
        expect(response.body).toContain('<div id="app"></div>');
      }
    });

    it('带哈希的资源长期缓存，并带正确的类型', async () => {
      const response = await app.inject({ method: 'GET', url: '/assets/app-abc123.js' });
      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toContain('text/javascript');
      expect(response.headers['cache-control']).toBe('public, max-age=31536000, immutable');
      expect(response.body).toBe('console.log("app")');

      const icon = await app.inject({ method: 'GET', url: '/favicon.ico' });
      expect(icon.headers['content-type']).toBe('image/x-icon');
      expect(icon.headers['cache-control']).toBe('no-cache');
    });

    it('接口的未知路径回 JSON 的 404，不回 index.html', async () => {
      for (const url of ['/api/nope', '/api', '/_AMapService/v3/x']) {
        const response = await app.inject({ method: 'GET', url });
        expect(response.statusCode, url).toBe(404);
        expect(response.json()).toEqual({ error: { message: '接口不存在' } });
      }
    });

    it('读不到构建目录之外的文件', async () => {
      // 路径里的 .. 用百分号编码写出来，解码之后才看得出要往上级目录走
      const response = await app.inject({ method: 'GET', url: '/..%2Fpackage.json' });
      expect(response.statusCode).toBe(404);
      expect(response.body).not.toContain('"name"');
    });

    it('HEAD 请求只回头部', async () => {
      const response = await app.inject({ method: 'HEAD', url: '/trips/abc' });
      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toContain('text/html');
      expect(response.body).toBe('');
    });
  });
});
