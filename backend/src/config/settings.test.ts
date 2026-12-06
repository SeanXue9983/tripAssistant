import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadSettings, repoRoot } from './settings.js';

describe('loadSettings', () => {
  it('没有任何配置时给出可启动的默认值', () => {
    const settings = loadSettings({});
    expect(settings.host).toBe('127.0.0.1');
    expect(settings.port).toBe(8000);
    expect(settings.corsOrigins).toEqual(['http://localhost:5173', 'http://127.0.0.1:5173']);
    expect(settings.dataDir).toBe(resolve(repoRoot, 'data'));
    expect(settings.llm).toEqual({ apiKey: '', baseUrl: 'https://api.deepseek.com', model: '', timeoutMs: 120_000 });
    expect(settings.amap).toEqual({ webKey: '', webSecret: '', jsKey: '', securityCode: '' });
  });

  it('读取模型与高德配置并整理格式', () => {
    const settings = loadSettings({
      LLM_API_KEY: ' k ',
      LLM_BASE_URL: 'http://127.0.0.1:8787/v1/',
      LLM_MODEL_ID: 'm',
      LLM_TIMEOUT: '30',
      AMAP_WEB_KEY: 'w',
      AMAP_JS_KEY: 'j',
      AMAP_SECURITY_CODE: 'c',
      CORS_ORIGINS: 'http://a, http://b,,',
      PORT: 'abc',
    });
    expect(settings.llm).toEqual({ apiKey: 'k', baseUrl: 'http://127.0.0.1:8787/v1', model: 'm', timeoutMs: 30_000 });
    expect(settings.amap).toMatchObject({ webKey: 'w', jsKey: 'j', securityCode: 'c' });
    expect(settings.corsOrigins).toEqual(['http://a', 'http://b']);
    expect(settings.port).toBe(8000);
  });

  it('兼容原项目的变量名，同名时新变量名优先', () => {
    const legacy = loadSettings({
      VITE_AMAP_WEB_KEY: 'w',
      VITE_AMAP_WEB_JS_KEY: 'j',
      VITE_AMAP_SECURITY_JS_CODE: 'c',
    });
    expect(legacy.amap).toMatchObject({ webKey: 'w', jsKey: 'j', securityCode: 'c' });
    expect(loadSettings({ AMAP_WEB_KEY: 'new', VITE_AMAP_WEB_KEY: 'old' }).amap.webKey).toBe('new');
  });
});
