# 定时备份到 GitHub 私有仓库

> 「数据，攥在手里」的最后一块拼图：数据库里的 Markdown 每天自动镜像成
> 一个纯 Markdown 目录树，提交到你自己的私有 GitHub 仓库——
> **每次历史 commit 都是一个完整的笔记快照**，可随时翻回任意一天，也可随时整体迁走。

## 备份内容

| 目录 | 内容 | 说明 |
|---|---|---|
| `notes/` | 在册笔记（含小说、日记） | 按文件夹嵌套成树，带 YAML front matter |
| `trash/` | 回收站内容 | 与 `notes/` 同构，恢复时参照 manifest |
| `assets/` | 图片/附件镜像 | Blob 是唯一不在 Postgres 里的数据，单独留底 |
| `manifest.json` | 快照清单 | 文件夹元数据（含小说简介等）+ 笔记索引 |

镜像式全量重建：已删除的内容在下一次备份时自动从仓库清出，不会留尸。

## 前置条件

1. 应用端已按 README「第 4 步」**关闭 Deployment Protection**（或绑定了自定义域名）
   ——否则 Vercel 的 SSO 拦截会挡住 GitHub Actions 的备份调用；
2. 应用端已设置环境变量 `BACKUP_TOKEN`（`openssl rand -hex 32` 生成）并 **Redeploy** 生效。

## 配置步骤（约 3 分钟）

1. 在 GitHub 新建一个**私有**仓库（如 `note-backup`，务必勾选 Private）。

2. 把 [`backup.mjs`](backup.mjs) 放到该仓库**根目录**，
   把 [`backup.yml`](backup.yml) 复制到该仓库 `.github/workflows/backup.yml`：

   ```bash
   mkdir -p .github/workflows
   cp /path/to/zhibi-note/docs/backup-example/backup.mjs .
   cp /path/to/zhibi-note/docs/backup-example/backup.yml .github/workflows/backup.yml
   ```

3. 备份仓库 **Settings → Secrets and variables → Actions → New repository secret**，
   添加两个 secret：

   | Name | 值 |
   |---|---|
   | `APP_URL` | 应用地址，如 `https://zhibi.vercel.app` |
   | `BACKUP_TOKEN` | 与应用端 `BACKUP_TOKEN` 同值 |

4. 到备份仓库 **Actions** 页选 `daily backup` → **Run workflow** 手动跑一次验证。
   成功后仓库里应出现 `notes/`、`trash/`、`assets/`、`manifest.json`。

5. 之后每天北京时间约 02:30 自动备份（UTC 18:30，GitHub 定时可能有 0~15 分钟延迟）。
   本地想立刻备份时也可手动 Run workflow，或直接：

   ```bash
   APP_URL=https://your-app BACKUP_TOKEN=xxx node backup.mjs
   ```

## 恢复

- **单篇/部分**：从 `notes/` 取对应 `.md`，用应用的「Markdown 导入」即可（front matter 会被剥掉）。
- **整体迁移**可下载备份仓库指定提交的 ZIP，在「设置 → 离线与备份」预览并导入私有副本。保留原附件链接，或显式选择重新上传镜像附件。镜像的历史来自 Git 提交，单个 ZIP 只恢复所选快照。
- 新版 `backup.mjs` 同时记录 `folderId`。旧镜像依赖目录路径，重名且无法判定归属时停止导入。
- **翻旧账**：仓库的每个历史 commit 都是一次完整备份，`git checkout <commit>` 即回到当天状态。

## 安全边界

- 备份仓库务必**私有**（你的全部笔记在里面）；
- `BACKUP_TOKEN` 只同步到该私有仓库的 Actions secret，不进代码、不进 issue；
- 备份账号建议就用你自己的账号，无需额外 token——推送用的是仓库自带的 `GITHUB_TOKEN`；
- 想换凭据：应用端改 `BACKUP_TOKEN` 环境变量 → Redeploy，再更新备份仓库的同名 secret。
