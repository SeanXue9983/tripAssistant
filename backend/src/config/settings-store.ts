import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { MaskedSecret, PublicSettings, SettingsPatch } from '@trip/contract';
import type { Settings } from './settings.js';

/** 设置页填过的值，按 .env 的分组存放；文件里什么都没覆盖时是空对象。 */
type Overrides = { llm: Record<string, string>; amap: Record<string, string> };

const emptyOverrides = (): Overrides => ({ llm: {}, amap: {} });

const hasValues = (values: Record<string, string>) => Object.keys(values).length > 0;

/** 密钥只露出头尾几位，中间打码。 */
export function maskSecret(value: string): string {
  if (!value) return '';
  return value.length <= 8 ? '********' : `${value.slice(0, 4)}****${value.slice(-4)}`;
}

/** 读出保存的覆盖值；文件不存在或者内容不对，都当作没有覆盖。 */
function readOverrides(file: string): Overrides {
  if (!existsSync(file)) return emptyOverrides();
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    const overrides = emptyOverrides();
    for (const group of ['llm', 'amap'] as const) {
      const values = parsed[group];
      if (values === null || typeof values !== 'object' || Array.isArray(values)) continue;
      for (const [field, value] of Object.entries(values)) {
        if (typeof value === 'string' && value.trim()) overrides[group][field] = value.trim();
      }
    }
    return overrides;
  } catch {
    return emptyOverrides();
  }
}

/**
 * 运行时用的配置：.env 打底，设置页填过的值覆盖在上面的。
 * 密钥永远不会原样交出去，给设置页看的只有掩码和来源。
 */
export class SettingsStore {
  private overrides: Overrides;

  constructor(
    /** .env（和环境变量）给出的基础配置。 */
    private readonly base: Settings,
    /** 覆盖值保存的位置。里面有密钥，所以它所在的 data/ 目录不进版本库。 */
    private readonly file: string,
  ) {
    this.overrides = readOverrides(file);
  }

  /** 当前生效的配置。 */
  get(): Settings {
    return {
      ...this.base,
      llm: { ...this.base.llm, ...this.overrides.llm },
      amap: { ...this.base.amap, ...this.overrides.amap },
    };
  }

  /** 给设置页看的样子。 */
  view(): PublicSettings {
    const { llm, amap } = this.get();
    return {
      llm: {
        baseUrl: llm.baseUrl,
        model: llm.model,
        timeoutMs: llm.timeoutMs,
        apiKey: this.describe(this.overrides.llm.apiKey, this.base.llm.apiKey),
      },
      amap: {
        webKey: this.describe(this.overrides.amap.webKey, this.base.amap.webKey),
        webSecret: this.describe(this.overrides.amap.webSecret, this.base.amap.webSecret),
        jsKey: this.describe(this.overrides.amap.jsKey, this.base.amap.jsKey),
        securityCode: this.describe(this.overrides.amap.securityCode, this.base.amap.securityCode),
      },
    };
  }

  /**
   * 保存设置页填的内容。密钥字段原样传回掩码表示不修改，传空字符串表示清掉设置页的值、回到 .env 的配置。
   */
  update(patch: SettingsPatch): PublicSettings {
    const llm = patch.llm ?? {};
    const amap = patch.amap ?? {};
    this.set('llm', 'baseUrl', llm.baseUrl, (value) => value.replace(/\/+$/, ''));
    this.set('llm', 'model', llm.model);
    this.set('llm', 'apiKey', llm.apiKey);
    this.set('amap', 'webKey', amap.webKey);
    this.set('amap', 'webSecret', amap.webSecret);
    this.set('amap', 'jsKey', amap.jsKey);
    this.set('amap', 'securityCode', amap.securityCode);
    this.save();
    return this.view();
  }

  /** 忘掉设置页填的值，回到 .env 的配置。 */
  reset(): PublicSettings {
    this.overrides = emptyOverrides();
    rmSync(this.file, { force: true });
    return this.view();
  }

  /** 如果现在保存这份内容，生效的配置会是什么样。给设置页在保存之前测试连接、拉模型列表用，不落盘。 */
  preview(patch: SettingsPatch): Settings {
    const current = this.get();
    const llm = patch.llm ?? {};
    const amap = patch.amap ?? {};
    const stripSlashes = (value: string) => value.replace(/\/+$/, '');
    return {
      ...current,
      llm: {
        ...current.llm,
        baseUrl: this.prospective('llm', 'baseUrl', llm.baseUrl, stripSlashes),
        model: this.prospective('llm', 'model', llm.model),
        apiKey: this.prospective('llm', 'apiKey', llm.apiKey),
      },
      amap: {
        ...current.amap,
        webKey: this.prospective('amap', 'webKey', amap.webKey),
        webSecret: this.prospective('amap', 'webSecret', amap.webSecret),
        jsKey: this.prospective('amap', 'jsKey', amap.jsKey),
        securityCode: this.prospective('amap', 'securityCode', amap.securityCode),
      },
    };
  }

  /** 保存后某个字段会生效的值：没传就是不变，掩码表示不修改，空白表示清掉设置页的值、回到 .env。 */
  private prospective(group: keyof Overrides, field: string, value: string | undefined, tidy: (value: string) => string = (text) => text): string {
    if (value === undefined) return this.effective(group, field);
    const trimmed = tidy(value.trim());
    if (!trimmed) return this.fromBase(group, field);
    const current = this.effective(group, field);
    return trimmed === maskSecret(current) ? current : trimmed;
  }

  /** .env 给出的某个字段，按字符串读出来。 */
  private fromBase(group: keyof Overrides, field: string): string {
    const section: Record<string, unknown> = group === 'llm' ? { ...this.base.llm } : { ...this.base.amap };
    return String(section[field] ?? '');
  }

  private describe(saved: string | undefined, fromEnv: string): MaskedSecret {
    if (saved) return { masked: maskSecret(saved), source: 'override' };
    const env = fromEnv.trim();
    if (env) return { masked: maskSecret(env), source: 'env' };
    return { masked: '', source: 'none' };
  }

  private set(group: keyof Overrides, field: string, value: string | undefined, tidy: (value: string) => string = (text) => text): void {
    if (value === undefined) return;
    const trimmed = tidy(value.trim());
    const values = this.overrides[group];
    if (!trimmed) {
      delete values[field];
    } else if (trimmed !== maskSecret(this.effective(group, field))) {
      values[field] = trimmed;
    }
  }

  /** 当前生效的某个字段，按字符串读出来，只用来和设置页传回的掩码比较。 */
  private effective(group: keyof Overrides, field: string): string {
    const settings = this.get();
    const section: Record<string, unknown> = group === 'llm' ? { ...settings.llm } : { ...settings.amap };
    return String(section[field] ?? '');
  }

  private save(): void {
    if (!hasValues(this.overrides.llm) && !hasValues(this.overrides.amap)) {
      rmSync(this.file, { force: true });
      return;
    }
    mkdirSync(dirname(this.file), { recursive: true });
    // 先写临时文件再改名，免得写到一半被打断留下残缺的文件
    const temp = `${this.file}.tmp`;
    writeFileSync(temp, JSON.stringify(this.overrides, null, 2), 'utf8');
    renameSync(temp, this.file);
  }
}
