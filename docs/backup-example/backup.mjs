#!/usr/bin/env node
/**
 * 执笔（Zhibi）每日备份脚本 —— 放在私有备份仓库根目录，由 GitHub Actions 定时运行。
 *
 * 流程：调用应用 /api/backup/export 拉取全量数据 → 镜像式重建目录树。
 * 提交与推送由 workflow（backup.yml）完成，本脚本只负责生成文件。
 *
 * 环境变量（在备份仓库 Actions Secrets 中配置）：
 *   APP_URL       应用地址，如 https://zhibi.vercel.app
 *   BACKUP_TOKEN  与应用端一致的 Bearer 凭据（openssl rand -hex 32 生成）
 *
 * 产物（每次全量重建，历史 commit 即完整快照）：
 *   notes/         在册笔记（含小说、日记），按文件夹路径成树
 *   trash/         回收站内容（deleted_at 非空）
 *   assets/        正文引用的 Blob 图片/附件镜像
 *   manifest.json  快照清单（文件夹元数据 + 笔记索引）
 */

import { mkdir, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";

const APP_URL = (process.env.APP_URL ?? "").replace(/\/+$/, "");
const TOKEN = process.env.BACKUP_TOKEN ?? "";
if (!APP_URL || !TOKEN) {
  console.error("缺少 APP_URL / BACKUP_TOKEN（在备份仓库 Settings → Secrets 配置）");
  process.exit(1);
}

// ── 1. 拉取全量数据 ──────────────────────────────────────────────

const res = await fetch(`${APP_URL}/api/backup/export`, {
  headers: { Authorization: `Bearer ${TOKEN}` },
});
if (!res.ok) {
  console.error(
    `导出接口返回 ${res.status}：检查 APP_URL、BACKUP_TOKEN 是否与应用端`,
    "一致，以及部署保护是否已关闭（SSO 会拦截 Actions 调用）",
  );
  process.exit(1);
}
const data = await res.json();
const folders = data.folders ?? [];
const notes = data.notes ?? [];
console.log(`已拉取：${folders.length} 个文件夹，${notes.length} 条笔记`);

// ── 2. 工具函数 ──────────────────────────────────────────────────

/** 文件/目录名清洗：替换文件系统与 GitHub 都不容忍的字符，限长 */
const sanitize = (name) =>
  (name ?? "").replace(/[\\/:*?"<>|\u0000]/g, "_").replace(/\s+/g, " ").trim().slice(0, 80);

/** 确定性短哈希：重名消解用，保证多次运行产出同名同文件 */
const shortHash = (s) => createHash("sha1").update(s).digest("hex").slice(0, 8);

/** 嵌套文件夹 → 相对路径（带环防护，悬空 folderId 归入根目录） */
const folderById = new Map(folders.map((f) => [f.id, f]));
function folderPath(folderId) {
  const parts = [];
  const seen = new Set();
  let cur = folderId ? folderById.get(folderId) : null;
  while (cur) {
    if (seen.has(cur.id)) break; // 数据异常防环
    seen.add(cur.id);
    const part = sanitize(cur.name);
    if (part) parts.unshift(part);
    cur = cur.parentId ? folderById.get(cur.parentId) : null;
  }
  return parts.join("/");
}

/** YAML front matter（用 JSON 字符串语法，合法 YAML 且天然免转义） */
function frontMatter(note) {
  const lines = [
    "---",
    `title: ${JSON.stringify(note.title ?? "")}`,
    `folder: ${JSON.stringify(folderPath(note.folderId))}`,
    `id: ${note.id}`,
    `created: ${note.createdAt ?? ""}`,
    `updated: ${note.updatedAt ?? ""}`,
  ];
  if (note.isPublic) lines.push("public: true");
  if (note.slug) lines.push(`slug: ${note.slug}`);
  lines.push("---", "");
  return lines.join("\n");
}

/** 同目录防重名：默认 <标题>.md，冲突时追加 <id 前 8 位>，仍冲突再追加序号 */
function noteFileName(note, used) {
  const base = sanitize(note.title) || "untitled";
  const candidates = [
    `${base}.md`,
    `${base}-${String(note.id).slice(0, 8)}.md`,
    ...[2, 3, 4, 5].map((k) => `${base}-${String(note.id).slice(0, 8)}-${k}.md`),
  ];
  const name = candidates.find((c) => !used.has(c)) ?? `${base}-${shortHash(note.id)}.md`;
  used.add(name);
  return name;
}

// ── 3. 镜像式重建目录树 ───────────────────────────────────────────

for (const dir of ["notes", "trash", "assets"]) {
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
}

const usedNames = new Map(); // 目录 → 已用文件名集合

/** 写一篇笔记到指定根目录，返回落盘相对路径 */
async function writeNote(note, root) {
  const dir = path.join(root, folderPath(note.folderId));
  const used = usedNames.get(dir) ?? new Set();
  usedNames.set(dir, used);
  const rel = path.join(dir, noteFileName(note, used));
  await mkdir(dir, { recursive: true });
  await writeFile(rel, frontMatter(note) + (note.contentMd ?? ""), "utf8");
  return rel;
}

const index = { active: [], trashed: [] };
const assetUrls = new Set(); // 全库出现的 Blob URL（含回收站，防漏）

for (const note of notes) {
  const target = note.deletedAt ? "trash" : "notes";
  const rel = await writeNote(note, target);
  index[target === "trash" ? "trashed" : "active"].push({
    id: note.id,
    folderId: note.folderId ?? null,
    title: note.title,
    path: rel,
    folder: folderPath(note.folderId),
    public: note.isPublic ?? false,
    slug: note.slug ?? null,
    deletedAt: note.deletedAt ?? null,
    wordCount: note.wordCount ?? 0,
  });
  for (const m of String(note.contentMd ?? "").matchAll(
    /https:\/\/[^\s"'<>()\[\]]+\.public\.blob\.vercel-storage\.com\/[^\s"'<>()\[\]]+/g,
  )) {
    assetUrls.add(m[0]);
  }
}

// ── 4. 下载 assets 镜像（Blob 是唯一不在 Postgres 里的数据，单独留底） ──

// basename 计数：唯一者直接用原名，重复者加确定性前缀
const baseCount = new Map();
for (const url of assetUrls) {
  const base = url.split("/").pop() ?? "";
  baseCount.set(base, (baseCount.get(base) ?? 0) + 1);
}

let assetsOk = 0;
let assetsFail = 0;
for (const url of assetUrls) {
  const base = url.split("/").pop() ?? "";
  const file = path.join(
    "assets",
    baseCount.get(base) > 1 ? `${shortHash(url)}-${base}` : sanitize(base),
  );
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    await writeFile(file, Buffer.from(await r.arrayBuffer()));
    assetsOk++;
  } catch (err) {
    assetsFail++;
    console.warn(`asset 下载失败（不影响其余备份）：${url} → ${err.message}`);
  }
}

// ── 5. manifest 清单（含文件夹元数据，novel 的 intro 等也在其中） ────

await writeFile(
  "manifest.json",
  JSON.stringify(
    {
      exportedAt: data.exportedAt,
      app: APP_URL,
      counts: {
        folders: folders.length,
        notes: notes.length,
        assets: assetUrls.size,
        assetsFailed: assetsFail,
      },
      folders,
      notes: index,
    },
    null,
    2,
  ),
  "utf8",
);

console.log(
  `备份完成：notes ${index.active.length} · trash ${index.trashed.length} · assets ${assetsOk}/${assetUrls.size}`,
);
if (assetsFail > 0) process.exitCode = 2; // 让 Actions 显式标黄，但不回滚已生成内容
