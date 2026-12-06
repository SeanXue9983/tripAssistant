import { fileURLToPath, URL } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

// 开发时接口走代理，前端代码里统一用相对路径 /api，和打包后的部署方式一致。
// /_AMapService 是高德地图的安全代理，同样交给后端，这样地图请求和页面同源。
const backend = {
  target: 'http://127.0.0.1:8000',
  changeOrigin: true,
};

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': backend,
      '/_AMapService': backend,
    },
  },
});
