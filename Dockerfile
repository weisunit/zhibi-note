# 执笔（Zhibi）自托管 Docker 镜像
# 依据 node_modules/next/dist/docs 的 self-hosting / output 文档：
# - standalone 输出（DOCKER_BUILD=1 条件启用，Vercel 构建不受影响）
# - proxy.ts 与 Cache Components 在 next start / Docker 下零配置支持
# - 机密一律运行时注入（.env* 已被 .dockerignore 排除，不进镜像）
# cron：vercel.json 的定时清理在自托管下不生效，改由宿主机 crontab 定时
# 调用 GET /api/cron/cleanup（带 Authorization: Bearer $CRON_SECRET）。

FROM node:22-bookworm-slim AS base
# packageManager 锁定 pnpm@12.26.0，corepack 自动启用该版本
RUN corepack enable

FROM base AS deps
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

FROM base AS builder
WORKDIR /app
ENV DOCKER_BUILD=1
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN pnpm build
# standalone 不含 public 与 .next/static，按文档手动拷入
RUN cp -r public .next/standalone/ && cp -r .next/static .next/standalone/.next/

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
RUN groupadd --system --gid 1001 nodejs \
  && useradd --system --uid 1001 --gid nodejs nextjs
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
USER nextjs
EXPOSE 3000
CMD ["node", "server.js"]
