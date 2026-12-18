import { nanoid } from "nanoid";
import type { NoteFull, NoteMeta, FolderMeta } from "@/components/workspace/notes-provider";
import { clearDraft, getDraft, listDrafts, putDraft, type Draft } from "./draft-store";
import { excerptOf } from "./excerpt";

const KEY = "vn-local-library";
export const LOCAL = "1970-01-01T00:00:00.000Z";
export const SYNC = "vn-sync";
export const OFFLINE_CHANGE = "vn-offline-change";
export type Catalog = { notes: NoteMeta[]; folders: FolderMeta[] };
export function enabled() {
  try { return localStorage.getItem(KEY) === "1"; } catch { return false; }
}

async function store<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(KEY, 1);
    open.onupgradeneeded = () => open.result.createObjectStore("library");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => resolve(open.result);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction("library", mode);
      const req = run(tx.objectStore("library"));
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

export async function setOffline(value: boolean) {
  if (value) await store("readonly", s => s.count());
  localStorage.setItem(KEY, value ? "1" : "0");
  if (!value) await store("readwrite", s => s.clear());
  window.dispatchEvent(new Event(OFFLINE_CHANGE));
}

export async function saveCatalog(catalog: Catalog) {
  if (!enabled()) return;
  const active = new Set(catalog.notes.map(n => n.id));
  await store("readwrite", s => {
    const keys = s.openKeyCursor();
    keys.onsuccess = () => {
      const c = keys.result;
      if (!c) return;
      if (c.key !== "catalog" && !active.has(String(c.key))) s.delete(c.key);
      c.continue();
    };
    return s.put(catalog, "catalog");
  });
}

export async function saveOfflineNote(note: NoteFull) {
  if (enabled()) await store("readwrite", s => s.put(note, note.id));
}

export async function cached<T extends Catalog | NoteFull>(id: string): Promise<T | null> {
  if (!enabled()) return null;
  return await store("readonly", s => s.get(id)) ?? null;
}

export function localNote(draft: Draft): NoteFull {
  const createdAt = new Date(draft.savedAt).toISOString();
  return {
    id: draft.noteId, title: draft.title, contentMd: draft.contentMd, excerpt: excerptOf(draft.contentMd),
    createdAt, updatedAt: draft.expectedUpdatedAt ?? LOCAL, folderId: draft.folderId ?? null,
    isPublic: false, slug: null, shareExpiresAt: null, deletedAt: null,
  };
}

export async function enqueue(note: Pick<NoteFull,"id"|"title"|"contentMd"|"folderId"|"updatedAt">) {
  const draft: Draft = { noteId: note.id, title: note.title, contentMd: note.contentMd,
    token: nanoid(), savedAt: Date.now(), folderId: note.folderId, pending: true, expectedUpdatedAt: note.updatedAt };
  await putDraft(draft);
  return localNote(draft);
}

export function sendDraft(draft: Draft) {
  const create = draft.expectedUpdatedAt === LOCAL;
  return fetch(create ? "/api/notes" : "/api/notes/" + draft.noteId, {
    method: create ? "POST" : "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: draft.title, contentMd: draft.contentMd,
      ...(create ? { id: draft.noteId, folderId: draft.folderId } : { expectedUpdatedAt: draft.expectedUpdatedAt }),
    }),
  });
}

// 活动编辑器负责自己的请求。后台只处理已离开的笔记，冲突留给用户。
export const editing = new Set<string>();
export async function syncPending(saved: (note: NoteFull, created: boolean) => void) {
  const blocked: string[] = [];
  for (const draft of await listDrafts()) {
    if (!draft.pending || !draft.expectedUpdatedAt || editing.has(draft.noteId)) continue;
    if ((await getDraft(draft.noteId))?.token !== draft.token || editing.has(draft.noteId)) continue;
    const res = await sendDraft(draft);
    if (!res.ok && res.status !== 409) {
      blocked.push(draft.noteId);
      continue;
    }
    const data = await res.json();
    const note: NoteFull = res.ok ? data.note : data.current;
    if (!res.ok && (note.title !== draft.title || note.contentMd !== draft.contentMd)) {
      blocked.push(draft.noteId);
      continue;
    }
    await clearDraft(draft);
    saved(note, draft.expectedUpdatedAt === LOCAL);
  }
  return blocked;
}

// 自托管 HTTP 页面可能没有 randomUUID，仍可由 getRandomValues 生成 UUID v4。
export function offlineId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  return Array.from(bytes, (b, i) => ([4, 6, 8, 10].includes(i) ? "-" : "") + b.toString(16).padStart(2, "0")).join("");
}
