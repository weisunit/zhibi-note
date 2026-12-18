"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { CloudOff, RefreshCw } from "lucide-react";
import { enabled, OFFLINE_CHANGE, saveCatalog, saveOfflineNote, SYNC, syncPending } from "@/lib/offline";
import { listDrafts } from "@/lib/draft-store";
import { useNotes, type NoteFull } from "./notes-provider";

function subscribe(update: () => void) {
  const events = ["online", "offline", "storage", OFFLINE_CHANGE];
  for (const name of events) window.addEventListener(name, update);
  return () => { for (const name of events) window.removeEventListener(name, update); };
}

export function SyncStatus({ listFailed }: { listFailed: boolean }) {
  const { notes, folders, fulls, patchLocal, refresh, loading } = useNotes();
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
  const cache = useSyncExternalStore(subscribe, enabled, () => false);
  const [count, setCount] = useState(0);
  const [problem, setProblem] = useState("");
  const [cacheError, setCacheError] = useState(false);
  const previous = useRef<Record<string, NoteFull>>({});
  useEffect(() => {
    if (!cache || !online || !("serviceWorker" in navigator) || process.env.NODE_ENV !== "production") return;
    // 包括从登录页客户端跳转的情况：缓存真正的工作区页面和按需加载的编辑器。
    void Promise.all([navigator.serviceWorker.ready, import("./blocknote-workspace")])
      .then(([registration]) => {
        const urls = performance.getEntriesByType("resource").map(r => r.name)
          .filter(name => name.startsWith(location.origin + "/_next/static/"));
        registration.active?.postMessage({ type: "warm", urls: ["/", ...urls] });
      }).catch(() => setCacheError(true));
  }, [cache, online]);

  useEffect(() => {
    if (!cache || loading || listFailed) return;
    void saveCatalog({ notes, folders }).catch(() => setCacheError(true));
  }, [cache, loading, listFailed, notes, folders]);

  useEffect(() => {
    if (!cache) {
      previous.current = {};
      return;
    }
    for (const [id, note] of Object.entries(fulls)) {
      if (previous.current[id] !== note) void saveOfflineNote(note).catch(() => setCacheError(true));
    }
    previous.current = fulls;
  }, [cache, fulls]);

  useEffect(() => {
    let stopped = false;
    let busy = false;
    const recount = async () => {
      const pending = (await listDrafts()).filter(d => d.pending);
      if (!stopped) {
        setCount(pending.length);
        if (!pending.length) setProblem("");
      }
    };
    async function sync() {
      if (busy || !navigator.onLine || stopped) return;
      busy = true;
      try {
        let created = false;
        const blocked = await syncPending((note, isNew) => {
          patchLocal(note.id, note);
          if (isNew) created = true;
        });
        if (created && !stopped) await refresh();
        if (!stopped) setProblem(blocked.length ? "有未同步内容，请在设置中核对" : "");
      } catch {
        if (!stopped) setProblem("同步失败");
      } finally {
        busy = false;
        await recount().catch(() => {});
      }
    }
    const reconnect = () => { void sync().then(refresh); };
    const changed = () => { void recount().catch(() => {}); };
    changed();
    if (!loading) void sync();
    const timer = setInterval(sync, 30000);
    window.addEventListener("online", reconnect);
    window.addEventListener(SYNC, sync);
    window.addEventListener("vn-drafts-change", changed);
    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener("online", reconnect);
      window.removeEventListener(SYNC, sync);
      window.removeEventListener("vn-drafts-change", changed);
    };
  }, [patchLocal, refresh, loading]);

  if (online && !count && !(cache && cacheError)) return null;
  return (
    <div role="status" className="fixed bottom-3 right-3 z-40 flex max-w-[90vw] items-center gap-2 rounded-xl border bg-card px-3 py-2 text-xs shadow-md">
      {!online && <><CloudOff className="size-4" />离线</>}
      {cache && cacheError && "本机缓存写入失败"}
      {count > 0 && <span>{problem || "待同步"} · {count} 篇</span>}
      {online && count > 0 && (
        <button title="立即同步" onClick={() => window.dispatchEvent(new Event(SYNC))}><RefreshCw className="size-4" /></button>
      )}
    </div>
  );
}
