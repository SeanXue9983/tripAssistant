# AGENTS.md

AI 行程助手的工作区约定。改动这个仓库之前先读这一页。

## 项目是什么

基于高德地图与大模型的旅行行程工具：手动编排线路，或让 AI 按目的地、时间和偏好生成行程，之后还可以对话式修改。npm workspaces 单仓三包：

- `packages/contract` — 前后端共用的数据契约。所有跨端类型都由 JSON Schema（pi-schema 的 builder）定义，TypeScript 类型从 Schema 推导，禁止两边各写一份。
- `backend` — Fastify 服务：高德数据（搜索/路线/天气）、线路存储、运行设置、AI 规划（pi Agent 进程内运行）、对话改行程。`src/server.ts` 是组装入口。
- `frontend` — Vue 3 + Vite。页面在 `src/views/`（HomeView 首页、PlanningView 规划进度、TripDetailView 线路详情），共用逻辑在 `src/lib/`，组件在 `src/components/`。

其他目录：`docs/ui/` 是 OpenDesign 产出的界面设计稿（实现的依据）；`docs/ui-drafts/` 是早期手写稿，仅参考；`example/` 是参考项目，只读，绝不修改或拷贝其代码。

## 常用命令

```bash
npm run dev          # 同时起前端(5173)和后端(8000)，前端 /api 与 /_AMapService 代理到后端
npm run build        # 依次构建 contract → backend → frontend
npm test             # 全部工作区的测试（vitest）
npm run typecheck    # 全部工作区的类型检查
npm start            # 编译产物启动后端，同时发放接口和前端页面
npm run check:config # 只读探测 .env 里的模型与高德配置
```

注意：`backend` 的 `pretest` 和 `predev` 会先构建 contract，改了契约后测试前不用手动构建。

## 必须遵守的约定

**密钥与隐私（最高优先级）**

- 所有密钥只放在仓库根目录的 `.env`（已 gitignore）；运行时设置页保存的覆盖值在 `data/runtime-settings.json`。永远不要把密钥写进代码、文档、测试或任何会提交的文件；输出/日志里只允许掩码形式（如 `llm-****alue`）。
- 高德的 Web 服务 Key、数字签名私钥、安全密钥只在后端使用；安全密钥经 `/_AMapService` 代理注入，绝不发给前端。前端能拿到的只有本来就会出现在浏览器地址里的 JS API Key（`/api/map/config`）。
- 测试断言里有"响应不含密钥原文"的用例，改动序列化路径时留意它们。

**架构边界**

- 跨端数据结构一律先改 `packages/contract`（builder + 类型），后端前端引用它；契约是封闭对象（pi-schema 的 obj），多余字段或显式 `null` 会被 400 拒绝——可缺省字段要么不传，要么传 `undefined`（不要传 `null`）。
- 高德请求全部由后端代发（`AmapClient` 串行排队 ≥400ms，处理限流 10021），前端不直接调高德 Web 服务。
- AI 部分（`backend/src/services/planning/`）用 pi：规划走 `PlanTask` 状态机 + SSE（`/api/plan/:id/events`），对话改行程走 `ChatSession`（`/api/trips/:id/chat`）。模型只能通过工具改数据（`submit_itinerary`、行程工具组），坐标等事实数据来自高德，模型不编造地点。

**设计与实现的关系**

- 界面改动先在 OpenDesign 的项目里做，核对后把产出拷进 `docs/ui/`（那个目录是它的产出区，不要手写）；`docs/ui-drafts/` 仅参考。实现的视觉取值（配色、圆角、间距）以 `docs/ui` 为准，全局变量在 `frontend/src/style.css`。

**测试与验证**

- 新接口/新服务配 vitest 用例；后端用 `withServer` 风格的假 fetch（按 pathname 路由），真实网络只在 `.cache/` 的一次性冒烟脚本里做，不进测试。
- 改完跑 `npm run typecheck` 和 `npm test`（当前 193 个用例：contract 13 + backend 180）。
- 页面级验证用 ego-browser（见 `~/.zcode/skills/ego-browser/SKILL.md`）：每个验证目标一个 taskSpace，注入定位用 CDP `Emulation.setGeolocationOverride`。

## 环境怪癖（Windows / Git Bash）

- 含 `$`、反引号或中文长文本的命令会被 shell 破坏：多行文本一律用 `Write` 写脚本文件再 `node file.mjs`，不要 heredoc/内联。
- 文件被移动或重命名后要先 `Read` 再 `Edit`；`Write` 覆盖已存在文件同样要先 `Read`。
- 前台 `sleep` ≥25 秒会被拒：等待用 `run_in_background` 的 until 循环，或等后台任务完成通知。
- `tsconfig` 用了 TS6：`paths` 不要配 `baseUrl`（已弃用）；NodeNext ESM 的相对导入要带 `.js`。

## 其他

- `data/`、`.cache/`、`.env*` 都不进版本库；`.cache/` 里的脚本是一次性探针/冒烟，不是产品代码。
- 提交与推送只在用户明确要求时做。
