import type { LlmSettings } from '../config/settings.js';

export interface ConnectionReport {
  ok: boolean;
  message: string;
}

/** 模型列表探测的结果：成功时带上可用模型，失败时带一句可以直接给用户看的说明。 */
export type ModelsProbe = { ok: true; models: string[] } | { ok: false; message: string };

const TIMEOUT_MS = 15_000;

/** 请求一次模型列表（不花 token）。连通测试和设置页的模型下拉都用它，提示里不带任何密钥。 */
export async function probeModels(llm: LlmSettings, fetchImpl: typeof fetch = fetch): Promise<ModelsProbe> {
  if (!llm.baseUrl || !llm.apiKey) {
    return { ok: false, message: '接口地址和 API Key 都填了才能连接' };
  }

  let response: Response;
  try {
    response = await fetchImpl(`${llm.baseUrl}/models`, {
      headers: { authorization: `Bearer ${llm.apiKey}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error && error.name === 'TimeoutError' ? '连接超时，请检查接口地址' : '连不上模型接口，请检查接口地址和网络',
    };
  }

  if (response.status === 401 || response.status === 403) {
    return { ok: false, message: `API Key 不对或者没有权限（HTTP ${response.status}）` };
  }
  if (!response.ok) return { ok: false, message: `接口返回了 HTTP ${response.status}，请检查接口地址` };

  const body = (await response.json().catch(() => null)) as { data?: unknown } | null;
  const models = Array.isArray(body?.data)
    ? body.data.map((item) => (item === null || typeof item !== 'object' ? undefined : (item as { id?: unknown }).id)).filter(
        (id): id is string => typeof id === 'string',
      )
    : [];
  return { ok: true, models: [...new Set(models)] };
}

/** 试一下模型接口能不能连通，并确认填的模型在可用列表里。 */
export async function testLlm(llm: LlmSettings, fetchImpl: typeof fetch = fetch): Promise<ConnectionReport> {
  if (!llm.baseUrl || !llm.apiKey || !llm.model) {
    return { ok: false, message: '接口地址、API Key 和模型名都填了才能连接' };
  }
  const probe = await probeModels(llm, fetchImpl);
  if (!probe.ok) return probe;
  if (probe.models.length > 0 && !probe.models.includes(llm.model)) {
    return { ok: false, message: `接口能连通，但可用模型里没有“${llm.model}”` };
  }
  return { ok: true, message: probe.models.length > 0 ? `连接正常，可用模型 ${probe.models.length} 个` : '连接正常' };
}
