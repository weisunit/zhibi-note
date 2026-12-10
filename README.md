<div align="center">

# 执笔 · Zhibi

**落笔即所得。**

一本随时在线的墨水与纸——为你自己一人而建的 Markdown 笔记本。

*AGPL-3.0 · Next.js 16 · Docker / Vercel 双部署*

</div>

---

![三栏工作台 · 阅读模式](docs/screenshots/workspace-reading.png)

执笔是一个**单用户** Markdown 笔记软件：单密码进门，进门就是一张干净的纸；
写完即存，翻开即读。它不打算做团队协作、不打算做数据库管理，
它只想把「写字」和「读字」这两件事做到足够好。

三大写作模块共用一套极简数据模型：

- 📝 **笔记**——嵌套文件夹、所见即所得编辑、公开分享
- 📖 **小说**——章节自动编号、写作统计、Zen 沉浸写作、分屏对照、txt 进出
- 📝 **日记**——flomo 式时间流、月历与热力图、`#标签`过滤、随手记

<p>
  <img src="docs/screenshots/workspace-edit.png" width="49%" alt="所见即所得编辑器" />
  <img src="docs/screenshots/novel.png" width="49%" alt="小说写作模块" />
</p>
<p>
  <img src="docs/screenshots/memos.png" width="49%" alt="日记 · 时间流与热力图" />
  <img src="docs/screenshots/public-share.png" width="49%" alt="公开分享页" />
</p>

## 为什么是它

- **写，不设防**：类 Notion 的所见即所得编辑器，斜杠命令、拖拽块、Markdown 语法通吃；
  底层只存纯 Markdown，随时可以带走。
- **读，是主角**：阅读模式默认锁定，正文排版逐字打磨过；大纲目录、
  ⌘K 全文跳转、手机/iPad/电脑自适应——你经常拿它看笔记，所以阅读优先。
- **分享，有期限**：一篇笔记一个链接，可选 1~365 天自动失效，过期即逝，不留痕迹。
- **数据，攥在手里**：关系数据在 Postgres（Neon 或任意 PG），图片在对象存储；
  数据库只有两张表、纯 Markdown 文本——你的全部资产随时可导出带走。

## 功能一览

| | |
|---|---|
| ✍️ 编辑 | 所见即所得块编辑器 · Markdown 导入导出（单篇/文件夹 zip/全书合并）· 图片/附件上传 · 自动保存（1.5s 防抖 + 乐观锁）· 草稿兜底（IndexedDB） |
| 📖 阅读 | 阅读锁定 · 大纲目录（TOC）· 全文搜索 + ⌘K 快速跳转 · 响应式三栏 · 图片懒加载 |
| 🗂 整理 | 嵌套文件夹 · 回收站三区视图（书籍块/日记/笔记，30 天可恢复 + 定时清理）· 被困内容一键恢复整本 |
| ✒️ 小说 | 新建向导自动建结构 · 章节自动编号与导航（Alt+↑↓）· 写作统计（今日字数/连续天数/目标进度）· Zen Mode · 分屏对照 · 灵感速记 |
| 🗓 日记 | 随手记即存 · 按天分组时间流 · 月历与热力图 · 标签云过滤 · 就地编辑 |
| 🔗 分享 | 单篇公开链接 · 自定义失效时间 · 过期自动 404 |
| 🌓 外观 | 墨水与纸设计系统 · 深色模式 · 五套主题色 · 黑体/宋体与行高偏好 · PWA 安装到桌面 |
| 🛟 安全 | 单密码认证 · 恒时密码比较 + 登录指数退避 · 无状态 HMAC 会话 · API 二次校验 · CSP 等安全头 · 回收站/备份端点 Bearer 隔离 |

## 快速开始

### 方式一：一键部署（推荐，约 2 分钟）

**第 1 步**：注册 [Neon](https://neon.tech)（免费），建一个 Project，复制连接串（形如 `postgresql://user:pass@ep-xxx.neon.tech/neondb?sslmode=require`）。

**第 2 步**：点下面的按钮，粘贴连接串，再填两个自定的值：

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fweisunit%2Fzhibi-note&project-name=zhibi-note&env=DATABASE_URL,AUTH_SECRET,NOTE_PASSWORD&envDescription=DATABASE_URL%20%E6%98%AF%20Neon%20%E8%BF%9E%E6%8E%A5%E4%B8%B2%EF%BC%9BAUTH_SECRET%20%E7%94%A8%20openssl%20rand%20-hex%2032%20%E7%94%9F%E6%88%90%3BNOTE_PASSWORD%20%E6%98%AF%E4%BD%A0%E7%9A%84%E7%99%BB%E5%BD%95%E5%AF%86%E7%A0%81&envLink=.env.example)

- `AUTH_SECRET`：`openssl rand -hex 32` 生成（会话签名密钥）
- `NOTE_PASSWORD`：自己起一个登录密码（单用户）

**第 3 步**：部署完成，打开 Vercel 给的地址即可——数据库表会**自动创建**，无需任何 SQL。

**第 4 步**：放开分享链接——项目 **Settings → Deployment Protection → Vercel Authentication** 切到 **Disabled**。新项目默认开启这层保护：你本人已登录 Vercel 时无感，但发出去的公开分享链接（/p/xxx）任何人都会被 SSO 拦截；应用自带单密码认证，这层是多余的双保险。关闭后边缘生效需几分钟。

#### 可选增强（不配置也完全能用）

**① 图片/附件上传 —— Vercel Blob**

1. 项目 → **Storage** 标签 → **Create Database** → 选 **Blob**，命名后创建。
2. 创建完成页复制 `BLOB_READ_WRITE_TOKEN`，到 **Settings → Environment Variables** 添加
   （三个环境都勾选）；若 Storage 页面显示 token 已自动注入环境变量，跳过这步。
3. 改完环境变量**必须 Redeploy 才生效**：**Deployments → 最新一条 → 右上 ⋯ → Redeploy**。
4. 未配置时上传按钮提示「Blob 存储未配置」，其余功能一切正常。

**② 回收站 30 天定时清理 —— CRON_SECRET**

1. 本机生成随机凭据：`openssl rand -hex 32`。
2. **Settings → Environment Variables** 添加 `CRON_SECRET`（值为上一步输出），Redeploy。
3. `vercel.json` 已内置每日 UTC 3 点任务，触发 `/api/cron/cleanup` 时 Vercel 会自动带上
   `Authorization: Bearer <CRON_SECRET>`。**不设置该变量时清理不生效**（接口一律 401 拒绝）。

**③ 每日备份到 GitHub 私有仓 —— BACKUP_TOKEN**

应用内置备份导出接口 `/api/backup/export`（Bearer 凭据隔离：`BACKUP_TOKEN` 优先，
缺省回落 `CRON_SECRET`）。用一个私有 GitHub 仓库跑定时 Action，每天自动把全量数据
镜像成 Markdown 目录树提交——`notes/`（笔记/小说/日记）+ `trash/`（回收站）+
`assets/`（图片附件镜像）+ `manifest.json`，每次历史 commit 都是一个完整快照，
已删除内容也会在下一次备份时同步清出。配置约 3 分钟（详见
[docs/backup-example/README.md](docs/backup-example/README.md)）：

1. 应用端设置 `BACKUP_TOKEN`（`openssl rand -hex 32` 生成）→ Redeploy；
2. 新建一个**私有** GitHub 仓库，把 [`docs/backup-example/`](docs/backup-example/) 的
   `backup.mjs` 和 `backup.yml` 分别放进仓库根目录与 `.github/workflows/`；
3. 在该仓库 **Settings → Secrets and variables → Actions** 添加 `APP_URL`（应用地址）
   与 `BACKUP_TOKEN`（与应用端同值），到 Actions 页手动 Run 一次验证。

### 方式二：本地开发

```bash
git clone https://github.com/weisunit/zhibi-note.git
cd zhibi-note
pnpm install
pnpm dev          # http://localhost:3000
```

环境变量（`.env.local`，参考 `.env.example`）：

| 变量 | 用途 |
|---|---|
| `DATABASE_URL` | Postgres 连接串（推荐 [Neon](https://neon.tech)，任意 PG 亦可） |
| `AUTH_SECRET` | 会话令牌签名密钥（`openssl rand -hex 32`） |
| `NOTE_PASSWORD` | 登录密码（单用户） |
| `BLOB_READ_WRITE_TOKEN` | Vercel Blob 存储凭据（图片/附件上传） |
| `CRON_SECRET` | 回收站清理与备份导出的 Bearer 凭据 |
| `BACKUP_TOKEN` | 备份导出专用凭据（可选，优先于 `CRON_SECRET`） |

> 5 分钟起步路线：注册 Neon 建库 → `vercel link` 部署 → 控制台填上面变量 →
> 在 Blob 存储页建 store 取 token。全程无需 SQL，两张表首次请求自动就绪。

## 部署

### Vercel（推荐，零运维）

1. Fork 或导入本仓库到 Vercel，填好环境变量即完成。
2. `vercel.json` 已内置 Cron：每天 UTC 03:00 清理回收站。
3. 备份（可选）：另建一个私有仓库，用 GitHub Actions 每日调用
   `/api/backup/export`（Bearer 认证），把笔记树与图片镜像为每日快照。

### Docker 自托管

```bash
cp 需要的变量到 .env.docker       # 参见 .env.example
docker compose up -d --build      # http://localhost:3000
```

或手动构建：

```bash
docker build -t zhibi:latest .
docker run -d -p 3000:3000 --env-file .env.docker zhibi:latest
```

自托管说明（镜像约 410MB，standalone 输出）：

- 机密只做**运行时注入**，`.env*` 已被 `.dockerignore` 排除，不进镜像。
- `proxy.ts` 登录墙、Cache Components、安全响应头在容器内与 Vercel 行为一致。
- Vercel Cron 在自托管不生效——定时清理改由宿主机 crontab 调用：
  `curl -X POST -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3000/api/cron/cleanup`

## 技术栈

Next.js 16 (App Router · Cache Components · proxy) · React 19 · TypeScript ·
Tailwind CSS 4 + shadcn/ui · BlockNote 编辑器 · Drizzle ORM · Postgres (Neon) ·
Vercel Blob · Docker (standalone)

## 设计速览

```
src/
├── app/
│   ├── api/                # 笔记/文件夹/小说/上传/搜索/分享/备份导出/定时清理
│   ├── p/[slug]/           # 公开阅读页（按 slug + 有效期）
│   └── login/              # 单密码登录
├── components/
│   ├── workspace/          # 三栏工作台：功能栏 · 列表栏 · 编辑区
│   │                       #   notes-provider 全局状态（乐观锁/全文缓存/回收站）
│   │                       #   blocknote-workspace 编辑器（自动保存/Zen/章节导航）
│   │                       #   novel-panel 小说 · memo-panel 日记
│   └── auth/               # 登录表单
├── lib/
│   ├── db/schema.ts        # 两张表：notes + folders（kind 区分 普通文件夹/小说根/日记容器）
│   ├── auth.ts             # HMAC 会话 · 恒时密码比较 · Bearer 校验
│   ├── novel.ts / date.ts  # 章节口径 · 本地日界（唯一实现）
│   └── excerpt.ts / export.ts
└── proxy.ts                # 路由保护（登录墙 + 分享链接校验）
```

几个值得一看的设计决策：

- **列表瘦身**：列表 API 不携带全文（载荷降 90%+），单篇按需 `GET /api/notes/[id]`；
  弱网环境首屏显著变快。
- **乐观锁主链路**：每次保存携带 `expectedUpdatedAt`，服务端校验，409 即回滚；
  旁路 PATCH（移动/分享/速记）同步本地时间戳避免静默丢字。
- **neon-http 无事务** → 单条 CTE 链替代：小说创建（1 根 + 4 子目录 + 模板）、
  回收站软删/清理均为原子 CTE。
- **模块隔离**：小说与日记是普通表上的约定（`folders.kind`），无额外迁移；
  视图/搜索/移动目标按子树排除，互不可见。
- **字数口径**：JS 与 SQL 同一实现（剔空白 + 全角/零宽空格，code point 计数），
  编辑器实时字数与全书统计一致。

## 开发

```bash
pnpm dev            # 开发
pnpm test           # vitest（字数/分章/md 转换/认证）
pnpm build          # 生产构建
bash docker/smoke-test.sh   # Docker 部署冒烟测试（11 项）
```

## License

[AGPL-3.0](LICENSE)。

注意 AGPL 第 13 条：**如果你修改了执笔并以网络服务的形式提供给别人使用，
你必须同样以 AGPL-3.0 开源修改后的源码**。个人自用、内部部署不在此列，
欢迎按需修改——只是别把它变成闭源产品。

---

*墨水与纸，从这里开始。*
