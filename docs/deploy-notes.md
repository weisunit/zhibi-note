# 新用户部署体验测试记录（2026-12-10）

> 以「全新用户一键部署」为目标重走部署流程，过程中发现的问题与改进项。
> 状态：⬜ 待改进 / ✅ 已修 / ℹ️ 说明性记录

## 发现的问题与改进项

1. ⬜ **一键部署后 vercel.app 域名被 SSO 拦截**：Vercel 新项目默认 Deployment Protection（Standard），部署者本人浏览器已登录 Vercel 时无感，但**公开分享链接（/p/xxx）发给任何人都会被 SSO 拦截**——分享是核心功能，等于分享失效。
   改进方向：README 一键部署引导中加一步「Settings → Deployment Protection → 关闭 Vercel Authentication（本应用自带单密码认证，Vercel 层保护是双保险）」；长期可在部署完成后由应用检测并给出引导横幅。
2. ⬜ **一键部署无法自动创建数据库**：Vercel Deploy Button 不支持联动 Neon 集成建库，新用户必须先去 Neon 建库复制连接串。当前以「3 步引导」缓解（README），理想态是部署时自动创建（需 Neon 集成或 Vercel Marketplace 联动，超出 Deploy Button 能力）。
3. ✅ **空库无表导致新用户全部 API 500**：新增 `src/lib/db/bootstrap.ts`（幂等 DDL）+ `src/instrumentation.ts` 启动钩子——首次访问前自动建表，老用户（已有表）无感。
4. ℹ️ **BLOB_READ_WRITE_TOKEN 未配置时**：上传接口返回友好错误「Blob 存储未配置」✅（既有行为合理）；README 已将 Blob 标注为可选增强。
5. ℹ️ **CRON_SECRET 未配置时**：回收站自动清理不生效（清理接口 401）——README 已标注为可选；Vercel Cron 触发时若项目无 CRON_SECRET，Vercel 不带 Bearer → 接口拒绝，需用户设置该变量后 Cron 才有效。引导中已说明。
6. ⬜ **旧域名边缘路由 404 事故**：域名在项目间迁移时，Vercel 边缘路由表卡住（>1 小时不生效，重建项目亦无效）——本次以「放弃自定义域名、使用 vercel.app 自动域名」绕开。事后：若复现，向 Vercel Support 开票（附 deployment URL 与域名 verified 证据）。
7. ℹ️ **git push 经代理必须 `-c http.version=HTTP/1.1`**：HTTP2 framing 错误是代理链路特征，ship.sh 已固化。
8. ℹ️ **`vercel link --project` 会覆盖项目目录 `.env.local`**：切换项目前必须备份。ship 流程已避免在项目目录内 link 多项目（用 `--project` 参数时仍会覆盖，已记录）。

## 本次清理记录（用户确认「全部删净」）

- Neon：notes / folders 两表 DROP（数据清空）
- Vercel Blob：9 个对象全删（用户全部笔记图片）
- GitHub：备份仓 `weisunit/note-backup` 删除
- 旧 Vercel 项目 `vercel-note`、GitHub 私有仓 `vercel-note` 均已删除
- 含旧密钥的临时文件已清理（/tmp/zhibi-demo/*）
