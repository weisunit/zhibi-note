import JSZip from "jszip";
import { BLOB_URL, attachmentUrls, validateSnapshot, type Snapshot } from "./backup";

const sanitize = (name: string) => name.replace(/[\\/:*?"<>|\u0000]/g, "_").replace(/\s+/g, " ").trim().slice(0, 80);
const bytes = (s: string) => new TextEncoder().encode(s);
export type OpenBackup = { data: Snapshot; assets: Map<string, JSZip.JSZipObject> };

export async function downloadBackup(history = true) {
  const res = await fetch("/api/backup?gzip=1&history=" + Number(history));
  if (res.status === 413) throw new Error("数据量超出限制，请取消包含历史版本后再试。");
  if (!res.ok) throw new Error("读取备份失败，请检查登录和网络。");
  const data = validateSnapshot(await res.json());
  const archive = new JSZip();
  const files: Record<string, string> = {};
  const urls = attachmentUrls(data);
  for (const [i, url] of urls.entries()) {
    try {
      const file = await fetch(url, { credentials: "omit" });
      if (!file.ok) continue;
      const path = "assets/" + i + "-" + sanitize(url.split("/").pop()!);
      archive.file(path, await file.arrayBuffer());
      files[url] = path;
    } catch { /* 保存原始外链，并报告未打包数量 */ }
  }
  archive.file("snapshot.json", JSON.stringify({ ...data, assets: files }));
  const blob = await archive.generateAsync({ type: "blob", compression: "DEFLATE" });
  const a = document.createElement("a");
  a.download = "执笔-" + data.exportedAt.slice(0, 10) + ".zip";
  a.href = URL.createObjectURL(blob);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  return { data, missing: urls.length - Object.keys(files).length };
}

// 兼容 docs/backup-example 的 GitHub ZIP（顶层可能还有仓库名）。
async function mirror(zip: JSZip, root: string) {
  const manifest = JSON.parse(await zip.file(root + "manifest.json")!.async("string"));
  const folders: Snapshot["folders"] = manifest.folders;
  const byId = new Map(folders.map(f => [f.id, f]));
  const paths = new Map<string, string[]>();
  for (const f of folders) {
    const names = [];
    const seen = new Set<string>();
    let cur = byId.get(f.id);
    while (cur) {
      if (seen.has(cur.id)) throw new Error("目录存在循环");
      seen.add(cur.id);
      names.unshift(sanitize(cur.name));
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
    const path = names.filter(Boolean).join("/");
    paths.set(path, [...paths.get(path) ?? [], f.id]);
  }
  const notes = [];
  for (const meta of [...manifest.notes.active, ...manifest.notes.trashed]) {
    const file = zip.file(root + meta.path);
    if (!file) throw new Error("缺少文件 " + meta.path);
    const raw = await file.async("string");
    const header = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(raw);
    if (!header || !header[1].split(/\r?\n/).includes("id: " + meta.id)) throw new Error("无法核对 " + meta.path);
    const matches = paths.get(meta.folder);
    if (meta.folder && !meta.folderId && matches?.length !== 1) throw new Error("目录重名或缺失，无法准确还原 " + meta.folder);
    notes.push({ ...meta, folderId: meta.folderId ?? matches?.[0] ?? null,
      createdAt: /^created: (.+)$/m.exec(header[1])?.[1],
      updatedAt: /^updated: (.+)$/m.exec(header[1])?.[1],
      contentMd: raw.slice(header[0].length) });
  }
  if (manifest.counts?.notes !== undefined && manifest.counts.notes !== notes.length) throw new Error("备份数量不符");
  return { folders, notes, exportedAt: manifest.exportedAt };
}

export async function openBackup(file: File): Promise<OpenBackup> {
  const buffer = await file.arrayBuffer();
  const assets = new Map<string, JSZip.JSZipObject>();
  if (/\.json$/i.test(file.name)) {
    return { data: validateSnapshot(JSON.parse(new TextDecoder().decode(buffer))), assets };
  }
  const zip = await JSZip.loadAsync(buffer, { checkCRC32: true });
  const path = Object.keys(zip.files).find(p => /^(?:[^/]+\/)?(?:snapshot|manifest)\.json$/.test(p));
  if (!path) throw new Error("未找到 snapshot.json 或 manifest.json");
  const root = path.slice(0, path.lastIndexOf("/") + 1);
  const raw = path.endsWith("snapshot.json")
    ? JSON.parse(await zip.file(path)!.async("string"))
    : await mirror(zip, root);
  const data = validateSnapshot(raw);
  for (const url of attachmentUrls(data)) {
    const name = url.split("/").pop()!;
    const direct = raw.assets?.[url] ?? "assets/" + sanitize(name);
    if (!direct.startsWith("assets/")) continue;
    let entry = zip.file(root + direct);
    if (!entry && crypto.subtle) {
      const hash = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes(url)));
      const prefix = Array.from(hash.slice(0, 4), n => n.toString(16).padStart(2, "0")).join("");
      entry = zip.file(root + "assets/" + prefix + "-" + name);
    }
    if (entry) assets.set(url, entry);
  }
  return { data, assets };
}

const types: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
  pdf: "application/pdf", txt: "text/plain", md: "text/markdown", zip: "application/zip",
  doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

export async function restoreBackup({ data, assets }: OpenBackup, upload: boolean) {
  if (new Blob([JSON.stringify(data)]).size > 64 * 1024 * 1024) {
    throw new Error("备份数据超过单次 64 MB 限制。");
  }
  const urls = new Map<string, string>();
  if (upload) {
    for (const [url, entry] of assets) {
      const form = new FormData();
      const type = types[entry.name.split(".").pop()!.toLowerCase()];
      if (!type) throw new Error("不支持重新上传 " + entry.name);
      form.set("file", new File([await entry.async("arraybuffer")], entry.name, { type }));
      const response = await fetch("/api/upload", { method: "POST", body: form });
      if (!response.ok) throw new Error("附件上传失败，尚未导入笔记。可取消上传并保留原链接。");
      urls.set(url, (await response.json()).url);
    }
  }
  function rewrite(item: { contentMd: string }) {
    if (!urls.size) return item;
    const contentMd = item.contentMd.replace(BLOB_URL, url => urls.get(url) ?? url);
    return { ...item, contentMd };
  }
  const json = JSON.stringify({ ...data, notes: data.notes.map(rewrite), versions: data.versions?.map(rewrite) });
  const raw = new Blob([json]);
  if (raw.size > 64 * 1024 * 1024) throw new Error("备份数据超过单次 64 MB 限制。");
  const body = await new Response(raw.stream().pipeThrough(new CompressionStream("gzip"))).blob();
  const res = await fetch("/api/backup", { method: "POST", headers: { "Content-Type": "application/gzip" }, body });
  if (res.status === 413) throw new Error("备份超过服务器上传限制，请在自托管环境恢复。");
  if (!res.ok) throw new Error("恢复未确认，请刷新核对后再操作。");
  return await res.json() as { notes: number; folders: number; versions: number };
}
