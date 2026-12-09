/**
 * IndexedDB 本地草稿兜底（仅小说章节启用）：
 * 编辑器输入时写副本；打开章节时若本地草稿比数据库新则提示恢复。
 * 浏览器外（SSR）安全退化为 no-op。
 */

const DB_NAME = "vn-drafts";
const STORE = "drafts";

export type Draft = {
  noteId: string;
  title: string;
  contentMd: string;
  savedAt: number;
};

function db(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains(STORE)) {
        d.createObjectStore(STORE, { keyPath: "noteId" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

export async function putDraft(draft: Draft): Promise<void> {
  const d = await db();
  if (!d) return;
  await new Promise<void>((resolve) => {
    const tx = d.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(draft);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
  d.close();
}

export async function getDraft(noteId: string): Promise<Draft | null> {
  const d = await db();
  if (!d) return null;
  const result = await new Promise<Draft | null>((resolve) => {
    const tx = d.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).get(noteId);
    req.onsuccess = () => resolve((req.result as Draft) ?? null);
    req.onerror = () => resolve(null);
  });
  d.close();
  return result;
}

export async function clearDraft(noteId: string): Promise<void> {
  const d = await db();
  if (!d) return;
  await new Promise<void>((resolve) => {
    const tx = d.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(noteId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
  d.close();
}
