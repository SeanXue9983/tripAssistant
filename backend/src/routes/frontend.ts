import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import type { FastifyInstance } from 'fastify';

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

/** 接口和安全代理之外、又没有对应文件的路径，都回这份文件，交给前端路由处理。 */
const FALLBACK = 'index.html';

/**
 * 用编译产物启动时，顺便把前端的页面也发出去，这样一个服务就够了。
 * 要在根实例上调用：404 处理只在注册它的作用域里生效，包在子插件里管不到别的接口。
 * 构建目录里没有 index.html（还没构建）时，所有未知路径都按接口不存在处理。
 */
export function serveFrontend(app: FastifyInstance, distDir: string): void {
  const root = resolve(distDir);
  const built = existsSync(join(root, FALLBACK));
  const hashedDir = join(root, 'assets');

  app.setNotFoundHandler((request, reply) => {
    const pathname = (request.url ?? '/').split('?')[0] ?? '/';
    const notFound = () => reply.code(404).send({ error: { message: '接口不存在' } });
    const isPageRequest =
      (request.method === 'GET' || request.method === 'HEAD') &&
      pathname !== '/api' &&
      !pathname.startsWith('/api/') &&
      !pathname.startsWith('/_AMapService/');
    if (!built || !isPageRequest) {
      notFound();
      return;
    }

    let decoded: string;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      notFound();
      return;
    }
    const file = resolve(root, `.${decoded}`);
    // 不允许借 ../ 或者绝对路径读到构建目录之外
    if (file !== root && !file.startsWith(root + sep)) {
      notFound();
      return;
    }
    const exists = file !== root && existsSync(file) && statSync(file).isFile();
    const target = exists ? file : join(root, FALLBACK);
    // 带哈希的文件名内容变了才会变，可以长期缓存；index.html 每次都要重新取
    const immutable = target.startsWith(hashedDir + sep);
    reply
      .type(CONTENT_TYPES[extname(target).toLowerCase()] ?? 'application/octet-stream')
      .header('cache-control', immutable ? 'public, max-age=31536000, immutable' : 'no-cache');
    if (request.method === 'HEAD') {
      reply.send();
    } else {
      reply.send(createReadStream(target));
    }
  });
}
