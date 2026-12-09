/**
 * 写作统计：每日快照（IndexedDB vn-stats）。
 * 当日首次打开记录该日起始总字数，之后「今日字数 = 当前 - 起始」。
 * 浏览器外（SSR）安全退化为 no-op。
 */

import { localDayKey } from "@/lib/date";

const DB_NAME = "vn-stats";
const STORE = "days";

type DayStat = {
  key: string; // `${YYYY-MM-DD}:${novelId}`
  date: string;
  novelId: string;
  startWords: number;
};

/** 本地日界（P1-15：UTC 日界把北京时间 0-8 点的写作记到昨天） */
function today(): string {
  return localDayKey(new Date());
}

function db(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains(STORE)) {
        d.createObjectStore(STORE, { keyPath: "key" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

/** 取当日起始字数；当日无记录则以 currentWords 作为起点 */
export async function todayStartWords(
  novelId: string,
  currentWords: number,
): Promise<number> {
  const d = await db();
  if (!d) return currentWords;
  const key = `${today()}:${novelId}`;
  const existing = await new Promise<DayStat | null>((resolve) => {
    const tx = d.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).get(key);
    req.onsuccess = () => resolve((req.result as DayStat) ?? null);
    req.onerror = () => resolve(null);
  });
  d.close();
  if (existing) return existing.startWords;
  const d2 = await db();
  if (!d2) return currentWords;
  await new Promise<void>((resolve) => {
    const tx = d2.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put({
      key,
      date: today(),
      novelId,
      startWords: currentWords,
    } satisfies DayStat);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
  d2.close();
  return currentWords;
}

/** 今日已写字数 = 当前总字数 - 当日起始字数（负数归零，如导入导致总数回退） */
export async function todayDelta(
  novelId: string,
  currentWords: number,
): Promise<number> {
  const start = await todayStartWords(novelId, currentWords);
  return Math.max(0, currentWords - start);
}
