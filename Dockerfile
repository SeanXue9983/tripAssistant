# AI 行程助手：一个容器同时提供接口和页面。
# 配置仍然走环境变量（和 .env 里的变量名一致），运行数据放在挂载的 /app/data。
FROM node:24-alpine AS build
WORKDIR /app

# 先拷依赖清单装依赖，代码改动不会重装
COPY package.json package-lock.json .npmrc ./
COPY packages/contract/package.json packages/contract/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci --no-audit --no-fund

COPY . .
# 契约包 → 后端 → 前端，产物分别在 packages/contract/dist、backend/dist、frontend/dist
RUN npm run build

FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app

COPY --from=build /app/package.json /app/package-lock.json /app/.npmrc ./
# 依赖都提升在根 node_modules 里（@trip/* 是指向 packages/ 的链接），带上 packages 即可
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages ./packages
COPY --from=build /app/backend/package.json ./backend/package.json
COPY --from=build /app/backend/dist ./backend/dist
COPY --from=build /app/frontend/dist ./frontend/dist

# 运行数据（线路、设置页保存的配置）都在这里，记得挂载
ENV DATA_DIR=/app/data
VOLUME /app/data

USER node
EXPOSE 8000
CMD ["node", "backend/dist/server.js"]
