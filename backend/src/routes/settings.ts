import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { compile } from '@earendil-works/pi-schema';
import { SettingsPatch } from '@trip/contract';
import type { AmapSettings } from '../config/settings.js';
import type { SettingsStore } from '../config/settings-store.js';
import { AmapClient, AmapError } from '../services/amap/client.js';
import { AmapService } from '../services/amap/service.js';
import { probeModels, testLlm, type ConnectionReport } from '../services/connection-test.js';
import { HttpError } from './http-error.js';
import { validate } from './validate.js';

const SettingsBody = compile(SettingsPatch);

export interface SettingsRoutesOptions {
  store: SettingsStore;
  /** 测试时替换网络请求。 */
  fetchImpl?: typeof fetch;
}

/**
 * 请求体可以带上设置页里还没保存的内容，先按它来试，通过了再保存。
 * 没带（或者带了空对象）时返回 undefined，按当前保存的配置来；内容不合法时回 400 并返回 null。
 */
function optionalPatch(request: FastifyRequest, reply: FastifyReply): SettingsPatch | undefined | null {
  const body = (request.body ?? {}) as Record<string, unknown>;
  if (Object.keys(body).length === 0) return undefined;
  return validate(SettingsBody, body, reply);
}

/** 用给定的高德配置试一次输入提示，只看能不能连通。 */
async function probeAmap(amapSettings: AmapSettings, fetchImpl: typeof fetch): Promise<ConnectionReport> {
  const client = new AmapClient(() => amapSettings, fetchImpl);
  const service = new AmapService((path, params) => client.get(path, params));
  return service
    .suggest('天安门')
    .then((): ConnectionReport => ({ ok: true, message: '连接正常' }))
    .catch((error: unknown): ConnectionReport => ({
      ok: false,
      message: error instanceof AmapError ? error.message : '连不上高德地图服务，请检查网络',
    }));
}

/**
 * 运行设置：设置页读取、保存、恢复，以及“测试连接”和模型列表。密钥只以掩码的形式出现。
 * 测试连接和模型列表可以先保存再查，也可以把表单里还没保存的内容放在请求体里直接查。
 */
export const settingsRoutes: FastifyPluginAsync<SettingsRoutesOptions> = async (app, { store, fetchImpl = fetch }) => {
  app.get('/api/settings', async () => store.view());

  app.put('/api/settings', async (request, reply) => {
    const patch = validate(SettingsBody, request.body, reply);
    if (!patch) return;
    return store.update(patch);
  });

  app.delete('/api/settings', async () => store.reset());

  app.post('/api/settings/test', async (request, reply) => {
    const overrides = optionalPatch(request, reply);
    if (overrides === null) return;
    const effective = overrides ? store.preview(overrides) : store.get();
    const [llm, amapResult] = await Promise.all([testLlm(effective.llm, fetchImpl), probeAmap(effective.amap, fetchImpl)]);
    return { llm, amap: amapResult };
  });

  // 模型下拉的列表。同样可以带上还没保存的接口地址和 API Key
  app.post('/api/settings/models', async (request, reply) => {
    const overrides = optionalPatch(request, reply);
    if (overrides === null) return;
    const probe = await probeModels(overrides ? store.preview(overrides).llm : store.get().llm, fetchImpl);
    if (!probe.ok) throw new HttpError(400, probe.message);
    return { models: probe.models };
  });
};
