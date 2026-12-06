// 同时启动前端与后端的开发服务器；任何一个退出，或按下 Ctrl+C 时，另一个也一并结束。
import { spawn, spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const isWindows = process.platform === 'win32';

const targets = [
  { dir: 'backend', label: '后端' },
  { dir: 'frontend', label: '前端' },
];

const children = [];
let closing = false;

/** Windows 下 npm 外面还套着一层 cmd，需要连同整棵进程树一起结束。 */
function stop(child) {
  if (!child.pid) return;
  if (isWindows) {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    child.kill('SIGTERM');
  }
}

function shutdown(code) {
  if (closing) return;
  closing = true;
  for (const child of children) stop(child);
  setTimeout(() => process.exit(code), 300);
}

for (const { dir, label } of targets) {
  const child = spawn(isWindows ? 'npm.cmd' : 'npm', ['run', 'dev'], {
    cwd: resolve(root, dir),
    stdio: 'inherit',
    shell: isWindows,
  });
  children.push(child);
  child.on('exit', (code) => {
    console.log(`\n[dev] ${label}已退出（code=${code ?? 0}）`);
    shutdown(code ?? 0);
  });
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
