# 新用户部署体验测试记录（2026-12-10）

> 以「全新用户一键部署」为目标重走部署流程，过程中发现的问题与改进项。
> 状态：⬜ 待改进 / ✅ 已修 / ℹ️ 说明性记录

## 发现的问题与改进项

1. ⬜ **一键部署后 vercel.app 域名被 SSO 拦截**：Vercel 新项目默认 Deployment Protection（all_except_custom_domains），部署者本人浏览器已登录 Vercel 时无感，但**公开分享链接（/p/xxx）发给任何人都会被 SSO 拦截**——分享是核心功能，等于分享失效。
   改进方向：README 一键部署引导中加一步「Settings → Deployment Protection → 关闭 Vercel Authentication（本应用自带单密码认证，Vercel 层保护是双保险）」；长期可在部署完成后由应用检测并给出引导横幅。
1a. ✅ **实测连环坑（2026-12-10 新用户模拟）**：SSO 拦截 → 请求到不了 Serverless 函数 → **冷启动不发生 → instrumentation 建表不执行 → 空库时首屏 API 全 500**。即使绑了自定义域绕过 SSO，建表也要等首请求（惰性）。处置：① 建表挪到 **build 阶段**（`next build && drizzle-kit push --force`——部署即建表，单一 schema 来源）；② instrumentation 兜底保留；③ 新项目 PATCH ssoProtection=disabled。注意 PATCH 后**边缘生效仍需几分钟**，且保护层刷新不随部署走。
1b. ℹ️ **REST 建项目 + git connect 的默认保护**：`vercel projects add` + `vercel git connect` 组合建的项目默认 SSO=all_except_custom_domains，与网页 Import 行为一致——每次重建项目都要重打 PATCH（本次模拟中因重建项目踩了第二次）。
2. ⬜ **一键部署无法自动创建数据库**：Vercel Deploy Button 不支持联动 Neon 集成建库，新用户必须先去 Neon 建库复制连接串。当前以「3 步引导」缓解（README），理想态是部署时自动创建（需 Neon 集成或 Vercel Marketplace 联动，超出 Deploy Button 能力）。
3. ✅ **空库无表导致新用户全部 API 500**：新增 `src/lib/db/bootstrap.ts`（幂等 DDL）+ `src/instrumentation.ts` 启动钩子——首次访问前自动建表，老用户（已有表）无感。
4. ℹ️ **BLOB_READ_WRITE_TOKEN 未配置时**：上传接口返回友好错误「Blob 存储未配置」✅（既有行为合理）；README 已将 Blob 标注为可选增强。
5. ℹ️ **CRON_SECRET 未配置时**：回收站自动清理不生效（清理接口 401）——README 已标注为可选；Vercel Cron 触发时若项目无 CRON_SECRET，Vercel 不带 Bearer → 接口拒绝，需用户设置该变量后 Cron 才有效。引导中已说明。
6. ⬜ **旧域名边缘路由 404 事故**：域名在项目间迁移时，Vercel 边缘路由表卡住（>1 小时不生效，重建项目亦无效）——本次以「放弃自定义域名、使用 vercel.app 自动域名」绕开。事后：若复现，向 Vercel Support 开票（附 deployment URL 与域名 verified 证据）。
7. ℹ️ **git push 经代理必须 `-c http.version=HTTP/1.1`**：HTTP2 framing 错误是代理链路特征，ship.sh 已固化。
8. ℹ️ **`vercel link --project` 会覆盖项目目录 `.env.local`**：切换项目前必须备份。ship 流程已避免在项目目录内 link 多项目（用 `--project` 参数时仍会覆盖，已记录）。
9. ✅ **定时 GitHub 备份重建为公开示例（2026-12-10）**：旧备份随 `note-backup` 仓一并删除；现重建为仓库内可直接复制的示例 `docs/backup-example/`（`backup.mjs` + `backup.yml` + README），用户自建私有备份仓 + 两个 Actions secret（`APP_URL`/`BACKUP_TOKEN`）即可运行。README 可选增强已展开为详细步骤（Blob / CRON_SECRET / BACKUP_TOKEN），并新增「第 4 步：关闭 Deployment Protection」（对应问题 1a 的改进方向）。
10. ✅ **Docker 一键自托管：应用 + 数据库同栈（2026-12-10）**：compose 重写为 `zhibi` + `postgres:17-alpine` 双服务（健康检查门控、命名卷 `db-data`、`DATABASE_URL` 由 compose 拼接、`DATABASE_DRIVER=pg`），模板 `.env.docker.example` → `cp` 成 `.env` 填 2 个必填值即可 `docker compose up -d --build`。顺带修复 build 脚本回归（build-time `drizzle-kit push` 无 DB 时必炸 → `scripts/db-push.mjs` 条件跳过）+ instrumentation 建表 3 次重试。双机实测：ARM 本机 11/11、AMD 192.168.3.10 11/11（含写入→读回→落库闭环）。
    附属发现：AMD 机器**直连 docker.io 不通**（npm 直连正常）——daemon 已被并行操作配好 http-proxy drop-in（127.0.0.1:10808，daemon 代理只管镜像拉取）；但**构建容器内** corepack 下载 pnpm 走直连，大文件会截断（`short read: unexpected EOF`）——缓解：能出网的机器 `docker buildx build --platform linux/amd64 --load` 交叉构建后 `docker save | ssh <host> docker load` 搬运镜像（README 已记录）。

## 本次清理记录（用户确认「全部删净」）

- Neon：notes / folders 两表 DROP（数据清空）
- Vercel Blob：9 个对象全删（用户全部笔记图片）
- GitHub：备份仓 `weisunit/note-backup` 删除
- 旧 Vercel 项目 `vercel-note`、GitHub 私有仓 `vercel-note` 均已删除
- 含旧密钥的临时文件已清理（/tmp/zhibi-demo/*）
