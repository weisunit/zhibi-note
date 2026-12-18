import type { FolderMeta, NoteFull } from "@/components/workspace/notes-provider";

export type Snapshot = {
  exportedAt: string;
  folders: FolderMeta[];
  notes: NoteFull[];
  versions?: { noteId: string; title: string; contentMd: string; savedAt: string }[];
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}
function date(value: unknown) {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

export function validateSnapshot(value: unknown): Snapshot {
  const data = value as Snapshot;
  check(data && date(data.exportedAt) && Array.isArray(data.folders) && Array.isArray(data.notes)
    && (data.versions === undefined || Array.isArray(data.versions)), "无法识别备份格式");
  const folders = new Map<string, FolderMeta>();
  const notes = new Set<string>();
  for (const f of data.folders) {
    check(f && uuid.test(f.id) && !folders.has(f.id) && typeof f.name === "string"
      && ["memo", "novel", "folder"].includes(f.kind) && Number.isInteger(f.sortOrder)
      && date(f.createdAt) && (f.deletedAt == null || date(f.deletedAt)), "文件夹无效或重复");
    folders.set(f.id, f);
  }
  for (const f of folders.values()) {
    const seen = new Set([f.id]);
    let id = f.parentId;
    while (id != null) {
      const parent = folders.get(id);
      check(parent && !seen.has(id), "目录存在循环或缺失父级");
      check(f.deletedAt || !parent.deletedAt, "活动文件夹位于回收站内");
      seen.add(id);
      id = parent.parentId;
    }
  }
  for (const n of data.notes) {
    check(n && uuid.test(n.id) && !notes.has(n.id) && typeof n.title === "string"
      && typeof n.contentMd === "string" && date(n.createdAt) && date(n.updatedAt)
      && (n.deletedAt == null || date(n.deletedAt)), "笔记无效或重复");
    check(n.folderId == null || (folders.has(n.folderId) && (n.deletedAt || !folders.get(n.folderId)?.deletedAt)), "笔记目录无效");
    notes.add(n.id);
  }
  for (const v of data.versions ?? []) {
    check(v && notes.has(v.noteId) && typeof v.title === "string"
      && typeof v.contentMd === "string" && date(v.savedAt), "历史版本无效");
  }
  return data;
}

export const BLOB_URL = /https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\/[^\s"'<>()\[\]]+/gi;

export function attachmentUrls(data: Snapshot) {
  const urls = new Set<string>();
  for (const item of [...data.notes, ...data.versions ?? []]) {
    for (const [url] of item.contentMd.matchAll(BLOB_URL)) urls.add(url);
  }
  return [...urls];
}
