import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { loadSettings } from './settings.js';
import { SettingsStore, maskSecret } from './settings-store.js';

const dir = mkdtempSync(join(tmpdir(), 'trip-settings-'));
const file = join(dir, 'runtime-settings.json');

// 每个测试都从“没有保存过覆盖值”开始
beforeEach(() => rmSync(file, { force: true }));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const base = {
  ...loadSettings({}),
  llm: { apiKey: 'env-llm-key-1234', baseUrl: 'http://127.0.0.1:9/v1', model: 'env-model', timeoutMs: 1000 },
  amap: { webKey: 'env-web-key-5678', webSecret: '', jsKey: 'env-js-key-9012', securityCode: '' },
};

const secrets = ['env-llm-key-1234', 'env-web-key-5678', 'env-js-key-9012', 'override-llm-key', 'override-web-key', 'override-secret'];

describe('SettingsStore', () => {
  it('密钥只给掩码，并说明当前值来自哪里', () => {
    const view = new SettingsStore(base, file).view();

    expect(view).toEqual({
      llm: {
        baseUrl: 'http://127.0.0.1:9/v1',
        model: 'env-model',
        timeoutMs: 1000,
        apiKey: { masked: 'env-****1234', source: 'env' },
      },
      amap: {
        webKey: { masked: 'env-****5678', source: 'env' },
        webSecret: { masked: '', source: 'none' },
        jsKey: { masked: 'env-****9012', source: 'env' },
        securityCode: { masked: '', source: 'none' },
      },
    });
  });

  it('设置页原样传回掩码表示不修改密钥，其余字段照常保存', () => {
    const store = new SettingsStore(base, file);

    const view = store.update({ llm: { apiKey: 'env-****1234', model: 'new-model' } });

    expect(view.llm.apiKey).toEqual({ masked: 'env-****1234', source: 'env' });
    expect(view.llm.model).toBe('new-model');
    expect(store.get().llm.apiKey).toBe('env-llm-key-1234');
  });

  it('填了新的密钥后覆盖 .env，并写进文件；重启后仍然生效', () => {
    const view = new SettingsStore(base, file).update({ amap: { webKey: ' override-web-key ' } });

    expect(view.amap.webKey).toEqual({ masked: 'over****-key', source: 'override' });
    expect(existsSync(file)).toBe(true);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ llm: {}, amap: { webKey: 'override-web-key' } });

    const reopened = new SettingsStore(base, file);
    expect(reopened.get().amap.webKey).toBe('override-web-key');
    expect(reopened.view().amap.webKey.source).toBe('override');
  });

  it('传空字符串表示清掉设置页的值，回到 .env', () => {
    const store = new SettingsStore(base, file);
    store.update({ amap: { webKey: 'override-web-key' } });

    const view = store.update({ amap: { webKey: '' } });

    expect(view.amap.webKey).toEqual({ masked: 'env-****5678', source: 'env' });
    expect(store.get().amap.webKey).toBe('env-web-key-5678');
    expect(existsSync(file)).toBe(false);
  });

  it('恢复为 .env 配置后删掉保存的文件', () => {
    const store = new SettingsStore(base, file);
    store.update({ llm: { apiKey: 'override-llm-key', model: 'x' }, amap: { webKey: 'override-web-key' } });

    const view = store.reset();

    expect(view.llm).toEqual({
      baseUrl: 'http://127.0.0.1:9/v1',
      model: 'env-model',
      timeoutMs: 1000,
      apiKey: { masked: 'env-****1234', source: 'env' },
    });
    expect(store.get().amap.webKey).toBe('env-web-key-5678');
    expect(existsSync(file)).toBe(false);
  });

  it('接口地址去掉末尾的斜杠，空白值回到 .env', () => {
    const store = new SettingsStore(base, file);

    expect(store.update({ llm: { baseUrl: 'http://127.0.0.1:3425/v1//' } }).llm.baseUrl).toBe('http://127.0.0.1:3425/v1');
    expect(store.update({ llm: { baseUrl: '   ' } }).llm.baseUrl).toBe('http://127.0.0.1:9/v1');
  });

  it('保存的文件损坏时当作没有覆盖', () => {
    writeFileSync(file, '{ 不是 JSON', 'utf8');

    const store = new SettingsStore(base, file);

    expect(store.get().amap.webKey).toBe('env-web-key-5678');
    expect(store.view().amap.webKey.source).toBe('env');
  });

  it('保存的文件里混进空值或非字符串时忽略它们', () => {
    writeFileSync(file, JSON.stringify({ llm: { model: '  ' }, amap: { webKey: 123, jsKey: 'file-js-key' } }), 'utf8');

    const store = new SettingsStore(base, file);

    expect(store.get()).toMatchObject({ llm: { model: 'env-model' }, amap: { webKey: 'env-web-key-5678', jsKey: 'file-js-key' } });
  });

  it('任何情况下都不会把密钥原样交出去', () => {
    const store = new SettingsStore(base, file);
    store.update({ llm: { apiKey: 'override-llm-key' }, amap: { webKey: 'override-web-key' } });

    const exposed = JSON.stringify([store.view(), store.reset(), store.update({ amap: { webSecret: 'override-secret' } })]);
    for (const secret of secrets) expect(exposed).not.toContain(secret);
  });

  it('preview：算出保存后生效的配置，自己不落盘', () => {
    const store = new SettingsStore(base, file);

    const preview = store.preview({ llm: { apiKey: 'brand-new-llm-key', baseUrl: 'http://127.0.0.1:10/v1/' }, amap: { webKey: ' ' } });

    expect(preview.llm).toMatchObject({ apiKey: 'brand-new-llm-key', baseUrl: 'http://127.0.0.1:10/v1' });
    expect(preview.amap.webKey).toBe('env-web-key-5678');
    expect(existsSync(file)).toBe(false);
    expect(store.get().llm).toEqual(base.llm);
  });

  it('preview：掩码表示不修改，清掉设置页的值之后回到 .env', () => {
    const store = new SettingsStore(base, file);
    store.update({ amap: { webKey: 'override-web-key' }, llm: { apiKey: 'override-llm-key' } });
    const view = store.view();

    const unchanged = store.preview({ amap: { webKey: view.amap.webKey.masked }, llm: { apiKey: view.llm.apiKey.masked } });
    expect(unchanged.amap.webKey).toBe('override-web-key');
    expect(unchanged.llm.apiKey).toBe('override-llm-key');

    const cleared = store.preview({ amap: { webKey: '' } });
    expect(cleared.amap.webKey).toBe('env-web-key-5678');
    expect(cleared.llm.apiKey).toBe('override-llm-key');
  });
});

describe('maskSecret', () => {
  it('只露出头尾四位，太短的全部打码', () => {
    expect(maskSecret('')).toBe('');
    expect(maskSecret('12345678')).toBe('********');
    expect(maskSecret('sk-abcdef123456')).toBe('sk-a****3456');
  });
});
