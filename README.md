<div align="center">

# 执笔 · Zhibi

**落笔即所得。**

一本随时在线的墨水与纸——为你自己一人而建的 Markdown 笔记本。

*AGPL-3.0 · Next.js 16 · Vercel / Docker 双部署*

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
- **数据，攥在手里**：Postgres 保存目录、Markdown 正文与历史版本。图片在对象存储，支持下载 ZIP 备份。

## 功能一览

| 模块 | 能力 |
|---|---|
| ✍️ 编辑 | 所见即所得块编辑器 · Markdown 导入导出（单篇/文件夹 zip/全书合并）· 图片/附件上传 · 自动保存（1.5s 防抖 + 乐观锁）· 草稿兜底（IndexedDB） |
| 📖 阅读 | 阅读锁定 · 大纲目录（TOC）· 全文搜索 + ⌘K 快速跳转 · 响应式三栏 · 图片懒加载 |
| 🗂 整理 | 嵌套文件夹 · 回收站三区视图（书籍块/日记/笔记，30 天可恢复 + 定时清理）· 被困内容一键恢复整本 |
| ✒️ 小说 | 新建向导自动建结构 · 章节自动编号与导航（Alt+↑↓）· 写作统计（今日字数/连续天数/目标进度）· Zen Mode · 分屏对照 · 灵感速记 |
| 🗓 日记 | 随手记即存 · 按天分组时间流 · 月历与热力图 · 标签云过滤 · 就地编辑 |
| 🔗 分享 | 单篇公开链接 · 自定义失效时间 · 过期自动 404 |
| 🌓 外观 | 墨水与纸设计系统 · 深色模式 · 五套主题色 · 黑体/宋体与行高偏好 · PWA 安装到桌面 |
| 🛟 安全 | 单密码认证 · 恒时密码比较 + 登录指数退避 · 无状态 HMAC 会话 · API 二次校验 · CSP 等安全头 · 定时清理及机器导出端点 Bearer 隔离 |

## 快速开始

三条路任选其一：Vercel 一键（零运维）、Docker 一键（数据全在本机）、本地开发（改代码）。
三条路的建表都是全自动的，不需要任何 SQL。

### 方式一：Vercel 一键部署（推荐，约 2 分钟）

**第 1 步**：注册 [Neon](https://neon.tech)（免费），建一个 Project，复制连接串（形如 `postgresql://user:pass@ep-xxx.neon.tech/neondb?sslmode=require`）。

**第 2 步**：点下面的按钮，粘贴连接串，再填两个自定的值：

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fweisunit%2Fzhibi-note&project-name=zhibi-note&env=DATABASE_URL,AUTH_SECRET,NOTE_PASSWORD&envDescription=DATABASE_URL%20%E6%98%AF%20Neon%20%E8%BF%9E%E6%8E%A5%E4%B8%B2%EF%BC%9BAUTH_SECRET%20%E7%94%A8%20openssl%20rand%20-hex%2032%20%E7%94%9F%E6%88%90%3BNOTE_PASSWORD%20%E6%98%AF%E4%BD%A0%E7%9A%84%E7%99%BB%E5%BD%95%E5%AF%86%E7%A0%81&envLink=.env.example)

- `AUTH_SECRET`：`openssl rand -hex 32` 生成（会话签名密钥）
- `NOTE_PASSWORD`：自己起一个登录密码（单用户）

**第 3 步**：部署完成，打开 Vercel 给的地址即可。

**第 4 步**：放开分享链接——项目 **Settings → Deployment Protection → Vercel Authentication** 切到 **Disabled**。新项目默认开启这层保护：你本人已登录 Vercel 时无感，但发出去的公开分享链接（/p/xxx）任何人都会被 SSO 拦截；应用自带单密码认证，这层是多余的双保险。关闭后边缘生效需几分钟。

### 方式二：Docker 一键自托管（应用 + 数据库，一条命令）

```bash
cp .env.docker.example .env       # 填两个必填值：NOTE_PASSWORD / AUTH_SECRET
docker compose up -d --build      # 首次构建几分钟 → http://localhost:3000
```

应用与 Postgres 17 同栈编排：数据库自动接线，建表全自动，数据存在命名卷 `db-data`，
升级（`git pull && docker compose up -d --build`）不丢。其他环境变量见
[可选增强](#可选增强不配置也完全能用)，填进 `.env` 重启即可。

自托管说明（镜像约 410MB，standalone 输出）：

- 机密只做**运行时注入**：`.env` 已被 `.dockerignore` 与 `.gitignore` 排除，不进镜像、不进仓库。
- `proxy.ts` 登录墙、Cache Components、安全响应头在容器内与 Vercel 行为一致。
- 想连外部 Postgres/Neon：compose 里把 `DATABASE_URL` 指向外部地址并删掉 `db` 服务。
- 数据备份/迁移：`docker compose exec db pg_dump -U zhibi zhibi > backup.sql`（用户/库名按 `.env`）。
- 国内网络：Docker Hub 直连被堵时，先给 Docker daemon 配镜像加速或代理；也可在能出网的机器上
  `docker buildx build --platform <目标架构> -t zhibi:amd64 --load .` 交叉构建，
  再 `docker save | ssh <host> docker load` 把镜像搬过去（宿主机零配置改动）。

### 方式三：本地开发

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

> 本地开发需要连一个 Postgres：注册 Neon 建库、把连接串填进 `DATABASE_URL` 即可，
> 表首次请求自动创建。

## 可选增强（不配置也完全能用）

以下三项按需开启；Vercel 与 Docker 部署的差别只在环境变量填到哪里
（Vercel 填 **Settings → Environment Variables** 后 Redeploy，Docker 填 `.env` 后重启）。

**① 图片/附件上传 —— Vercel Blob**

存储由 Vercel Blob 托管（免费额度），拿到 token 就能用：

1. 项目 → **Storage** 标签 → **Create Database** → 选 **Blob**，命名后创建。
2. 创建完成页复制 `BLOB_READ_WRITE_TOKEN`，填到环境变量（Vercel 三环境都勾选 /
   Docker 写进 `.env`）；若 Storage 页面显示 token 已自动注入 Vercel 环境变量，跳过这步。
3. 未配置时上传按钮提示「Blob 存储未配置」，其余功能一切正常。

**② 回收站 30 天定时清理 —— CRON_SECRET**

1. 本机生成随机凭据：`openssl rand -hex 32`，填进 `CRON_SECRET`（填法同上）。
2. **Vercel**：`vercel.json` 已内置每日 UTC 3 点任务，触发 `/api/cron/cleanup` 时
   会自动带上 `Authorization: Bearer <CRON_SECRET>`。
   **Docker**：Vercel Cron 不生效，改宿主机 crontab 每日调
   `curl -X POST -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3000/api/cron/cleanup`。
3. **不设置该变量时清理不生效**（接口一律 401 拒绝匿名触发）。

**③ 每日备份到 GitHub 私有仓 —— BACKUP_TOKEN**

应用内置备份导出接口 `/api/backup/export`（Bearer 凭据隔离：`BACKUP_TOKEN` 优先，
缺省回落 `CRON_SECRET`）。用一个私有 GitHub 仓库跑定时 Action，每天自动把全量数据
镜像成 Markdown 目录树提交——`notes/`（笔记/小说/日记）+ `trash/`（回收站）+
`assets/`（图片附件镜像）+ `manifest.json`，每次历史 commit 都是一个完整快照，
已删除内容也会在下一次备份时同步清出。配置约 3 分钟（详见
[docs/backup-example/README.md](docs/backup-example/README.md)）：

1. 应用端设置 `BACKUP_TOKEN`（`openssl rand -hex 32` 生成）并使其生效；
2. 新建一个**私有** GitHub 仓库，把 [`docs/backup-example/`](docs/backup-example/) 的
   `backup.mjs` 和 `backup.yml` 分别放进仓库根目录与 `.github/workflows/`；
3. 在该仓库 **Settings → Secrets and variables → Actions** 添加 `APP_URL`（应用地址，
   需能被 GitHub Actions 访问）与 `BACKUP_TOKEN`（与应用端同值），到 Actions 页手动
   Run 一次验证。

## 双向链接、小说设定与年度回顾

- **笔记**　在编辑工具栏点「插入笔记链接」搜索目标。链接按 ID 定位，目标改名后仍可跳转，显示文字保留插入时的名称。阅读时点链接前往目标，在文末「引用此文」返回来源。恢复备份时，正文和历史中的这类链接会重新指向恢复的副本。
- **手写链接**　输入 `[[标题]]` 或 `[[标题|别名]]`。同名时优先匹配同目录、再匹配同一本小说，仍有歧义时点击选择。只有唯一匹配才计入反向引用。标题改动可能让手写链接失效，缺失时可新建同名笔记。代码示例和普通链接中的文字不计入引用。
- **小说**　展开书名，选择「人物卡」或「世界观」。按书管理角色、地点、势力、历史、规则等，在「人物关系」或「关联条目」里选择本书条目。表单生成的 Markdown 存在「设定」目录，原有模板保留。手动编辑时保留首行和二级字段标题，字段内可用三级标题。自定义结构请继续在原文里编辑。
- **日记**　在搜索框旁打开「年度回顾」，按创建时刻在当前设备的本地日期统计。字数沿用非空白字符口径，标签按篇去重。选择月份和标签可以组合筛选，点击摘要回到当天。导出的 Markdown 包含全年统计和日记摘要，请妥善保管。部分全文未加载时会提示标签统计不完整。

## 历史、离线与恢复

### 找回修改前的内容

在阅读模式点击工具栏的时钟图标，日记在卡片右上角。选择版本预览原始 Markdown，确认后替换标题与正文。分享和位置保持不变，恢复前的内容也会进入历史。
每篇保留最近 50 次已成功写入的内容变更。移动、分享和无变化的提交不会占用版本。升级后首次修改才开始记录，永久删除会同时删除历史。

### 在私人设备上离线使用

1. 联网登录，在「设置 → 离线与备份」开启离线阅读与编辑。使用 HTTPS 或 localhost 的生产构建，等待编辑器资源加载后，打开需要离线使用的笔记。
2. 离线时可以编辑已缓存正文，在已有目录新建笔记和章节，或在已初始化的日记容器中记录日记。附件上传、历史查询、目录管理和云端搜索需要联网。
3. 应用打开或重新打开后会同步待传内容。冲突时保留本机稿，核对云端后选择版本，也可以从设置里将待传稿另存为新笔记。登录失效时先重新登录。

离线副本保存在当前域名的浏览器 IndexedDB 中，未另行加密。关闭开关清除阅读缓存，保留未同步草稿。待同步期间请勿清除站点数据。离线缓存和手动 ZIP 的生成记录均只属于本机。

### 备份与恢复

- 在「设置 → 离线与备份」先确认已保存并完成同步，再下载 ZIP。默认包含文件夹、笔记、回收站、历史版本和可下载的 Vercel Blob 附件。可取消历史以减小文件。ZIP 含私人数据，请妥善保存。
- 导入可信 ZIP 或备份导出 JSON，先核对时间和数量，再确认。恢复以私有副本追加，重新分配 ID，保留小说结构并合并日记，回收站重新保留 30 天。重复导入会产生副本。
- 默认沿用附件链接。勾选重新上传时，已打包附件会上传至当前公开 Blob，正文和历史同步替换链接。数据库内容一次写入，附件上传独立完成，失败时可能留下已上传文件。
- 单次恢复的 JSON 解压后最多 64 MiB，附件另计。数据库驱动和托管平台可能有更低的请求或响应大小限制。大型自托管实例建议另做 PostgreSQL 备份。
- 原有 GitHub 镜像 ZIP 也能导入，历史由仓库提交保存。机器导出使用 Bearer 凭据，应用内备份与恢复使用登录会话，均不需要在浏览器填入备份令牌。

## 技术架构

Next.js 16 (App Router · Cache Components · proxy) · React 19 · TypeScript ·
Tailwind CSS 4 + shadcn/ui · BlockNote 编辑器 · Drizzle ORM · Postgres ·
Vercel Blob · Docker (standalone)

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
│   ├── db/schema.ts        # notes、folders、note_versions
│   ├── auth.ts             # HMAC 会话 · 恒时密码比较 · Bearer 校验
│   ├── novel.ts / date.ts  # 章节口径 · 本地日界（唯一实现）
│   └── excerpt.ts / export.ts
└── proxy.ts                # 路由保护（登录墙 + 分享链接校验）
```

几个值得一看的设计决策：

- **列表瘦身**：列表 API 不携带全文（载荷降 90%+），单篇按需 `GET /api/notes/[id]`；
  弱网环境首屏显著变快。
- **乐观锁主链路**：每次保存携带 `expectedUpdatedAt`，数据库原子校验并归档旧版本。
  收到正文冲突时保留本地稿，等待用户核对处理。
- **neon-http 无事务** → 单条 CTE 链替代：小说创建（1 根 + 4 子目录 + 模板）、
  回收站软删/清理均为原子 CTE。
- **模块隔离**：小说与日记是普通表上的约定（`folders.kind`），无额外迁移；
  视图/搜索/移动目标按子树排除，互不可见。
- **字数口径**：JS 与 SQL 同一实现（剔空白 + 全角/零宽空格，code point 计数），
  编辑器实时字数与全书统计一致。

## 开发

```bash
pnpm dev            # 开发
pnpm check          # ESLint（零警告）、TypeScript 和全部测试
pnpm test           # 单独运行 Vitest，数据库测试使用内存中的 PGlite
pnpm build:check    # 仅验证 Next.js 生产构建，跳过数据库同步
pnpm build          # 生产构建（含条件性 schema push）
bash docker/smoke-test.sh   # Docker 部署冒烟测试（11 项）
```

## License

[AGPL-3.0](LICENSE)。

注意 AGPL 第 13 条：**如果你修改了执笔并以网络服务的形式提供给别人使用，
你必须同样以 AGPL-3.0 开源修改后的源码**。个人自用、内部部署不在此列，
欢迎按需修改——只是别把它变成闭源产品。

---

*墨水与纸，从这里开始。*
