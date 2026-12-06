import type { FastifyPluginAsync } from 'fastify';
import type { SettingsStore } from '../config/settings-store.js';

export interface HealthRoutesOptions {
  store: SettingsStore;
}

/** 健康检查：告诉前端各服务当前是否已配置，只报告有无，不回传任何密钥。 */
export const healthRoutes: FastifyPluginAsync<HealthRoutesOptions> = async (app, { store }) => {
  app.get('/api/health', async () => {
    const { llm, amap } = store.get();
    return {
      status: 'ok',
      service: 'trip-assistant',
      llm: {
        configured: Boolean(llm.apiKey && llm.model),
        model: llm.model || null,
      },
      amap: {
        webKey: Boolean(amap.webKey),
        jsKey: Boolean(amap.jsKey && amap.securityCode),
      },
    };
  });
};
