import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

/** 仓库根目录：src/config 往上三层；编译后的 dist/config 深度相同。 */
export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

export interface LlmSettings {
  apiKey: string;
  baseUrl: string;
  model: string;
  timeoutMs: number;
}

export interface AmapSettings {
  webKey: string;
  webSecret: string;
  jsKey: string;
  securityCode: string;
}

export interface Settings {
  host: string;
  port: number;
  corsOrigins: string[];
  dataDir: string;
  logLevel: string;
  llm: LlmSettings;
  amap: AmapSettings;
}

type Env = Record<string, string | undefined>;

const DEFAULT_CORS_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173'];

/** 读取仓库根目录的 .env；文件不存在时当作空配置。 */
function loadEnvFile(envFile: string): Env {
  if (!existsSync(envFile)) return {};
  return parseEnv(readFileSync(envFile, 'utf8'));
}

/** 返回第一个非空取值。 */
function first(env: Env, ...names: string[]): string {
  for (const name of names) {
    const value = env[name]?.trim();
    if (value) return value;
  }
  return '';
}

function toInt(value: string, fallback: number): number {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function splitList(value: string, fallback: string[]): string[] {
  const items = value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  return items.length > 0 ? items : fallback;
}

/**
 * 汇总运行配置。已设置的环境变量优先于 .env 里的同名项。
 * 高德相关的旧变量名（VITE_AMAP_*）来自原项目，继续认，新变量名优先。
 */
export function loadSettings(env: Env = { ...loadEnvFile(resolve(repoRoot, '.env')), ...process.env }): Settings {
  return {
    host: first(env, 'HOST') || '127.0.0.1',
    port: toInt(first(env, 'PORT'), 8000),
    corsOrigins: splitList(first(env, 'CORS_ORIGINS'), DEFAULT_CORS_ORIGINS),
    dataDir: resolve(repoRoot, first(env, 'DATA_DIR') || 'data'),
    logLevel: first(env, 'LOG_LEVEL') || 'info',
    llm: {
      apiKey: first(env, 'LLM_API_KEY', 'OPENAI_API_KEY'),
      baseUrl: (first(env, 'LLM_BASE_URL', 'OPENAI_BASE_URL') || 'https://api.deepseek.com').replace(/\/+$/, ''),
      model: first(env, 'LLM_MODEL_ID', 'OPENAI_MODEL'),
      timeoutMs: toInt(first(env, 'LLM_TIMEOUT'), 120) * 1000,
    },
    amap: {
      webKey: first(env, 'AMAP_WEB_KEY', 'VITE_AMAP_WEB_KEY'),
      webSecret: first(env, 'AMAP_WEB_SECRET'),
      jsKey: first(env, 'AMAP_JS_KEY', 'VITE_AMAP_WEB_JS_KEY'),
      securityCode: first(env, 'AMAP_SECURITY_CODE', 'VITE_AMAP_SECURITY_JS_CODE'),
    },
  };
}
