# AI 行程助手

基于高德地图与大模型的旅行行程工具：手动编排线路，或让 AI 按目的地、时间和偏好生成行程，之后还可以直接对话修改。面向单目的地行程。

- 前端：Vue 3 + Vite
- 后端：Node.js + Fastify
- 规划 Agent：[pi](https://github.com/earendil-works/pi)，以库的形式在进程内运行

## 功能一览

- **首页**：出发地/目的地（高德补全）、日期（固定区间或灵活天数）、旅行偏好、地图上按类别搜周边（景点/酒店/美食/购物/机场/火车站），“我的线路”列表（骨架屏/读取失败/空态都有）。
- **AI 规划**：后端先从高德收集候选地点和天气，模型只负责挑选和编排，生成后自动跳到线路页；规划过程中能看到五个步骤的进度、已用时和地图上陆续出现的候选点，可以取消，离开页面也不会中断。
- **线路详情**：行程时间线、天气与预算、“如何到达”（自驾用时/里程/过路费）、地图上按天着色的站点标记和驾车路线；支持手动编辑（增删站点、上下移、移到某一天、改时间和费用、加减天、顺序优化）和**对话改行程**，全部改动自动保存。
- **个人信息**：常住地和默认旅行偏好；定位失败时主页地图显示常住地，规划时没另填偏好就用默认值。
- **设置**：模型（任何 OpenAI 兼容接口）和高德的 Key 都可以在页面里改，不用动 `.env`；带连接测试和模型列表刷新。

## 启动

需要 Node.js 22.19 或更高版本。

```bash
cp .env.example .env    # 填入模型与高德的 Key
npm install
npm run check:config    # 可选：确认模型与高德配置可用
npm run dev             # 前端 http://localhost:5173，后端 http://127.0.0.1:8000
```

也可以用 Docker 跑一个同时提供接口和页面的服务（配置走环境变量，线路数据放在挂载的 `/app/data`）：

```bash
docker build -t trip-assistant .
docker run -p 8000:8000 --env-file .env -v trip-data:/app/data trip-assistant
```

## 常用命令

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | 同时启动前端与后端的开发服务器 |
| `npm run build` | 依次编译契约包、后端、前端 |
| `npm start` | 用编译产物启动后端；构建过前端的话，页面也由它一并提供（http://127.0.0.1:8000） |
| `npm run typecheck` | 全部工作区的类型检查 |
| `npm test` | 单元测试 |
| `npm run check:config` | 只读探测 `.env` 里的模型与高德配置 |

## 目录

```
├── packages/contract   前后端共用的数据契约（JSON Schema 与推导出的类型）
├── backend             后端：接口、地图与天气、线路存储、AI 规划与对话
├── frontend            前端
├── docs/ui             界面设计稿（OpenDesign 的产出，实现的依据）
├── docs/ui-drafts      早期的手写静态稿，仅作参考
├── scripts             开发辅助脚本
└── example             参考项目，仅本地查阅，不参与构建
```

## 配置

配置写在仓库根目录的 `.env` 里，这个文件不会进入版本库。完整的变量列表见 `.env.example`。

| 变量 | 作用 |
| --- | --- |
| `LLM_API_KEY` `LLM_BASE_URL` `LLM_MODEL_ID` | 模型服务，任何 OpenAI 兼容接口都可以 |
| `AMAP_WEB_KEY` | 高德 Web 服务 Key，后端做地点搜索和天气查询 |
| `AMAP_WEB_SECRET` | 数字签名私钥（2021-12 之后申请的 Key 必填） |
| `AMAP_JS_KEY` `AMAP_SECURITY_CODE` | 高德 JS API Key 与安全密钥，前端显示地图 |

高德的几个变量沿用了原项目的名字也认（`VITE_AMAP_WEB_KEY` 等），原来的 `.env` 可以直接拷过来用。

模型和高德的配置也可以在前端的设置页里改，不用动 `.env`。设置页保存的值放在 `data/runtime-settings.json`，优先级高于 `.env`，点“恢复为 .env 配置”会删掉这个文件。用户信息（常住地和默认偏好）放在 `data/profile.json`。这些文件里有密钥或个人信息，所以 `data/` 目录不进版本库。

## 接口

后端的接口都以 `/api` 开头，返回 JSON；出错时返回 `{ "error": { "message": "…" } }`。

| 接口 | 作用 |
| --- | --- |
| `GET /api/health` | 各服务是否已配置 |
| `GET /api/places/suggest?keyword=&city=` | 目的地输入框的补全 |
| `GET /api/places/resolve?keyword=&poiId=&district=` | 把输入的目的地解析成带坐标和行政区划代码的对象 |
| `GET /api/places/search?keyword=&category=&region=&center=&radius=&page=&pageSize=` | 搜索地点；给了 `center` 用周边搜索，否则用关键词搜索 |
| `GET /api/places/:poiId` | 地点详情 |
| `GET /api/weather?adcode=` | 未来几天的天气预报 |
| `GET /api/directions?mode=&origin=&destination=&city=&polyline=` | 步行、驾车、公交路线；驾车路线带过路费、收费路段长度和红绿灯个数，加 `polyline=false` 只要摘要 |
| `POST /api/directions/order` | 把一组点按驾车时间排成顺路的一条（第一个点固定为起点），给“顺序优化”用 |
| `POST /api/plan` | 发起一次 AI 规划，返回任务编号 |
| `GET /api/plan/:id` | 查一个规划任务的当前状态 |
| `GET /api/plan/:id/events` | 规划进度的 SSE 事件流（会先补发历史事件，任务结束由服务端关闭） |
| `POST /api/plan/:id/cancel` | 取消一个规划任务 |
| `GET /api/trips` `POST /api/trips` | 线路列表（摘要）、新建线路 |
| `GET /api/trips/:id` `PUT /api/trips/:id` `DELETE /api/trips/:id` | 读取、整条保存、删除一条线路；保存时可以在请求头 `If-Match` 里带上上次拿到的 `updatedAt`，别处改过会回 409 |
| `POST /api/trips/:id/chat` | 对话改行程：一轮对话跑完，返回回复和改动后的完整线路 |
| `GET /api/profile` `PUT /api/profile` | 用户信息（常住地 + 默认旅行偏好） |
| `GET /api/settings` `PUT /api/settings` `DELETE /api/settings` | 读取、保存、恢复设置；密钥只以掩码的形式返回 |
| `POST /api/settings/test` | 测试模型和高德能否连通；可以把设置页里还没保存的内容放在请求体里，先按它来试 |
| `POST /api/settings/models` | 模型下拉的列表；请求体的用法同上 |
| `GET /api/map/config` | 前端加载地图用的 JS API Key |
| `GET /_AMapService/*` | 高德地图的安全代理：浏览器把地图的请求发到这里，由后端补上安全密钥再转发给高德 |

线路的内容用契约里的 `TripContent` 提交，编号、预算、封面和保存时间由后端维护。线路详情页支持手动编辑：站点可以增删、上下移、移到某一天、改时间和费用，天可以加删，标题、日期、出发地可改；改动会自动保存（`If-Match` 防互踩，别处改过回 409 并提示重新加载）。“顺序优化”按驾车时间重排当天站点。线路、用户信息和设置页保存的配置都放在数据目录（默认 `data/`）下，这个目录不进版本库。

所有高德请求都由后端代发，并按高德的限流要求排队：Web 服务 Key 和数字签名私钥只在后端使用；地图的安全密钥也留在后端，JS API 的请求经 `/_AMapService` 转发时才带上它。前端能拿到的只有本来就会出现在浏览器地址里的 JS API Key。

“如何到达”只做自驾：高德的跨城公交查不全火车班次，也没有航班，而驾车路线的距离、用时、过路费都齐全。

## AI 规划

混合编排：代码负责数据，模型只做规划。

1. 后端先从高德收集数据：确认目的地（和出发地），围绕目的地搜一圈景点、美食、酒店当候选，再查天气预报；
2. 然后交给 [pi](https://github.com/earendil-works/pi) 的 Agent（进程内运行，连任何 OpenAI 兼容网关）：模型从候选里挑地点、排顺序、给时间和提示，通过 `submit_itinerary` 工具提交结果——站点坐标来自真实的高德数据，模型不会编造地点；候选不够时模型可以调 `search_place` 补搜；
3. 提交的内容经过校验后落库成一条 `source: ai` 的线路。

前端在 `/plan/:taskId` 订阅 SSE 进度（五个步骤、已用时、地图上的候选点），可以取消；模型偶发空回复会自动重试一次；离开页面不会中断规划，任务在后端继续跑完并保存。

## 对话改行程

线路详情页左侧的“AI小助手”可以直接对话改行程。每个线路在后端有一个多轮会话（pi Agent），模型通过 `get_itinerary` 看当前行程，通过一组工具动手改：搜索并添加站点、删除/移动/修改站点、加减天、改主题和线路名称——改动落在线路存储里，页面上自动同步，可以撤销最近一次对话改动。对话跑着的几秒钟里，页面自己的自动保存会先让路。

## 个人信息

首页品牌栏的人形按钮打开“个人信息”：填常住地（带高德补全）和默认的旅行偏好，保存在本机。主页打开时地图先尝试定位当前位置，定位失败就显示常住地；AI 规划时没有另填偏好，就用这里的默认值。

## 界面设计稿

设计稿以 OpenDesign 的产出为准，放在 `docs/ui` 根目录和 `assets/` 下，可以直接用浏览器打开，不参与构建。

| 文件 | 内容 |
| --- | --- |
| `index.html` | 首页：规划表单、我的线路、地图，设置弹窗与个人信息弹窗 |
| `itinerary.html` | 线路详情页：AI 小助手、行程详情、地图三栏；含编辑站点、移到某一天、添加站点等编辑界面 |
| `planning.html` | 规划进度：进行中、失败、已取消、未配置，用地址栏的 `#running` 等切换 |
| `states.html` | 状态一览：空、加载中、出错、确认框等各种状态 |

设计上的修改统一通过 OpenDesign 做：改完核对，再把它的产出拷到这里。OpenDesign 里这个项目关联了 `docs/ui`，但关联目录对它只是只读的参考，它不会自己写回来，所以这个目录里只放它的产出。

早期手写的静态稿挪到了 `docs/ui-drafts/`，留作参考，不再作为实现依据。
