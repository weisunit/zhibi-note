/** 本地未同步的编辑副本。旧版草稿没有 token，仍可读取。 */
const DB_NAME = "vn-drafts";
const STORE = "drafts";

export type Draft = {
  noteId: string;
  title: string;
  contentMd: string;
  savedAt: number;
  token?: string;
  expectedUpdatedAt?: string;
  folderId?: string | null;
  pending?: boolean;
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
  if (!d) throw new Error("无法写入本地草稿");
  await new Promise<void>((resolve, reject) => {
    const tx = d.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(draft);
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
  d.close();
  if (typeof window !== "undefined") window.dispatchEvent(new Event("vn-drafts-change"));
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

export async function clearDraft(draft: Draft): Promise<void> {
  const d = await db();
  if (!d) return;
  await new Promise<void>((resolve) => {
    const tx = d.transaction(STORE, "readwrite");
    // 在同一事务内比对，旧请求不能清掉另一个编辑器刚写的草稿。
    const store = tx.objectStore(STORE);
    const req = store.get(draft.noteId);
    req.onsuccess = () => {
      const current = req.result as Draft | undefined;
      if (current && current.token === draft.token && current.savedAt === draft.savedAt) {
        store.delete(draft.noteId);
      }
    };
    tx.oncomplete = () => resolve();
    tx.onabort = () => resolve();
  });
  d.close();
  if (typeof window !== "undefined") window.dispatchEvent(new Event("vn-drafts-change"));
}

export async function listDrafts(): Promise<Draft[]> {
  const d = await db();
  if (!d) return [];
  try {
    return await new Promise<Draft[]>((resolve, reject) => {
      const req = d.transaction(STORE).objectStore(STORE).getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally { d.close(); }
}

/** 在途响应只更新同一份草稿的排队状态，不能覆盖其他标签页的新输入。 */
export async function markPending(draft: Draft) {
  const d = await db();
  if (!d) throw new Error("本地存储不可用");
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = d.transaction(STORE, "readwrite");
      const s = tx.objectStore(STORE);
      const req = s.get(draft.noteId);
      req.onsuccess = () => {
        if (req.result?.token === draft.token) s.put({ ...draft, pending: true });
        else tx.abort();
      };
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    if (typeof window !== "undefined") window.dispatchEvent(new Event("vn-drafts-change"));
  } finally { d.close(); }
}
