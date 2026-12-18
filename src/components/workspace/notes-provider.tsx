"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { cached as offlineRead, enqueue, LOCAL, offlineId, localNote, type Catalog } from "@/lib/offline";
import { listDrafts } from "@/lib/draft-store";
import { SyncStatus } from "./sync-status";
import { buildLinks, noteRefs, type NoteRef } from "@/lib/note-links";
import { storyKind, type StoryKind } from "@/lib/story";
import { countWords } from "@/lib/excerpt";
import { fetchNoteList } from "@/lib/note-list";
import { excerptOf } from "@/lib/excerpt";
import {
  MEMO_KIND,
  collectSubtreeIds,
  novelRootOf,
} from "@/lib/novel";

/** 列表条目：不带全文（contentMd 仅单篇 GET /api/notes/[id] 返回时存在） */
export type NoteMeta = {
  id: string;
  folderId: string | null;
  title: string;
  contentMd?: string;
  excerpt: string;
  refs?: NoteRef[];
  storyKind?: StoryKind;
  wordCount?: number;
  isPublic: boolean;
  slug: string | null;
  shareExpiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
};

/** 携带全文的笔记（编辑器/导出使用） */
export type NoteFull = NoteMeta & { contentMd: string };

export type NovelMeta = {
  intro?: string;
  targetWords?: number;
};

export type FolderMeta = {
  id: string;
  name: string;
  parentId: string | null;
  sortOrder: number;
  /** 'folder' 普通文件夹 | 'novel' 小说项目根 */
  kind: string;
  /** 小说元数据（kind=novel 时） */
  meta?: NovelMeta | null;
  createdAt: string;
  deletedAt: string | null;
  /** 直属活跃笔记的去空白字数与篇数（列表接口聚合，小说全书字数由子树累加） */
  words?: number;
  noteCount?: number;
};

export type WorkspaceView = "notes" | "novels" | "memos" | "trash";

/** 日记容器的 kind 标记（folders.kind） */
export { MEMO_KIND };

type NotesStore = {
  links: ReturnType<typeof buildLinks>;
  view: WorkspaceView;
  setView: (view: WorkspaceView) => void;
  notes: NoteMeta[];
  trash: NoteMeta[];
  trashedFolders: FolderMeta[];
  folders: FolderMeta[];
  selectedId: string | null;
  loading: boolean;
  select: (id: string | null) => void;
  refresh: () => Promise<void>;
  createNote: (folderId?: string | null, title?: string, contentMd?: string, open?: boolean) => Promise<NoteMeta | null>;
  /** 日记容器惰性创建（无则建 kind=memo 容器），返回容器 */
  ensureMemoContainer: () => Promise<FolderMeta | null>;
  /** 新建小说项目（根+四子结构+模板），返回小说根文件夹 */
  createNovel: (
    name: string,
    intro?: string,
    targetWords?: number,
  ) => Promise<FolderMeta | null>;
  deleteNote: (id: string) => Promise<boolean>;
  restoreNote: (
    id: string,
  ) => Promise<{ ok: boolean; blockedRoot?: { id: string; name: string } }>;
  deletePermanent: (id: string) => Promise<void>;
  emptyTrash: () => Promise<void>;
  moveNote: (id: string, folderId: string | null) => Promise<boolean>;
  addFolder: (name: string, parentId?: string | null) => Promise<FolderMeta | null>;
  renameFolder: (id: string, name: string) => Promise<boolean>;
  /** 软删文件夹（连带子孙文件夹与笔记进回收站） */
  removeFolder: (id: string) => Promise<void>;
  /** 恢复文件夹（连带当时一起删除的内容） */
  restoreFolder: (id: string) => Promise<void>;
  /** 彻底删除回收站中的文件夹（连带其下笔记） */
  deleteFolderPermanent: (id: string) => Promise<void>;
  /** 导入 .md 文件为笔记 */
  importFiles: (files: FileList | File[], folderId: string | null) => Promise<number>;
  /** 编辑器保存后同步本地列表（不回请求） */
  patchLocal: (id: string, patch: Partial<NoteMeta>) => void;
  /** 全文缓存：按需拉取/保存更新；阅读渲染取这里的内容，避免"编辑后切阅读显示旧文" */
  fulls: Record<string, NoteFull>;
  loadFull: (id: string) => Promise<NoteFull | null>;
  /** 更新小说信息（名称/简介/预估字数） */
  updateNovelInfo: (
    id: string,
    patch: { name?: string; meta?: NovelMeta },
  ) => Promise<boolean>;
};

const NotesContext = createContext<NotesStore | null>(null);

export { excerptOf };

function summarize(md: string) {
  return { excerpt: excerptOf(md.slice(0, 200)), refs: noteRefs(md), storyKind: storyKind(md), wordCount: countWords(md) };
}

/** 登录跳转后 cookie 应用存在短暂竞态，401 时自动重试一次 */
async function fetchAuthed(input: string, retryDelayMs = 600): Promise<Response | null> {
  let res = await fetch(input);
  if (res.status === 401) {
    await new Promise((r) => setTimeout(r, retryDelayMs));
    res = await fetch(input);
  }
  return res.ok ? res : null;
}

async function fetchFolders(trash: boolean): Promise<FolderMeta[] | null> {
  const res = await fetchAuthed(`/api/folders${trash ? "?trash=1" : ""}`);
  if (!res) return null;
  const data = (await res.json()) as { folders: FolderMeta[] };
  return data.folders;
}

export function NotesProvider({ children }: { children: React.ReactNode }) {
  const [view, setViewState] = useState<WorkspaceView>("notes");

  /** 视图切换持久化：刷新后停留在原模块（笔记/小说/回收站统一逻辑） */
  const setView = useCallback((v: WorkspaceView) => {
    setViewState(v);
    try {
      localStorage.setItem("vn-view", v);
    } catch {}
  }, []);

  const [fulls, setFulls] = useState<Record<string, NoteFull>>({});
  const [notes, setNotes] = useState<NoteMeta[]>([]);
  const [trash, setTrash] = useState<NoteMeta[]>([]);
  const [folders, setFolders] = useState<FolderMeta[]>([]);
  const links = useMemo(() => buildLinks(notes, folders), [notes, folders]);
  const [trashedFolders, setTrashedFolders] = useState<FolderMeta[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [listFailed, setListFailed] = useState(false);
  /** 续写恢复只在首次加载时执行一次 */
  const restoredRef = useRef(false);

  /** 选中即持久化：刷新后恢复「我正在看的页面」（优先于最后编辑记录） */
  const select = useCallback((id: string | null) => {
    setSelectedId(id);
    try {
      if (id) localStorage.setItem("vn-selected", id);
      else localStorage.removeItem("vn-selected");
    } catch {}
  }, []);

  /** 日记容器惰性创建：首次进入日记视图时若无容器则自动建（kind=memo） */
  // 多个调用者共享同一在途请求，
  // 避免两次 POST 创建出两个互相不可见的「日记」容器（P0-5）
  const memoContainerFlight = useRef<Promise<FolderMeta | null> | null>(null);
  const ensureMemoContainer = useCallback(async (): Promise<FolderMeta | null> => {
    const existing = folders.find((f) => f.kind === MEMO_KIND);
    if (existing) return existing;
    if (!memoContainerFlight.current) {
      memoContainerFlight.current = (async () => {
        const res = await fetch("/api/folders", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: "日记", kind: MEMO_KIND }),
        });
        if (!res.ok) return null;
        const { folder } = (await res.json()) as { folder: FolderMeta };
        setFolders((prev) => [...prev, folder]);
        return folder;
      })();
    }
    const flight = memoContainerFlight.current;
    try {
      return await flight;
    } finally {
      if (memoContainerFlight.current === flight) memoContainerFlight.current = null;
    }
  }, [folders]);

  const refresh = useCallback(async () => {
    try {
      const [onlineNotes, trashed, onlineFolders, trashedFoldersRes] =
        await Promise.all([
          fetchNoteList(false, fetchAuthed),
          fetchNoteList(true, fetchAuthed),
          fetchFolders(false),
          fetchFolders(true),
        ]).catch(() => [null, null, null, null] as const);
      // 仅网络中断可使用本机缓存。登录过期等 HTTP 错误不可回退。
      const fallback = !navigator.onLine && !onlineNotes
        ? await offlineRead<Catalog>("catalog").catch(() => null) : null;
      const active = onlineNotes ?? fallback?.notes;
      const activeFolders = onlineFolders ?? fallback?.folders;
      const queued = (await listDrafts().catch(() => [])).filter(d => d.pending);
      if (queued.length) {
        setFulls(prev => {
          const next = { ...prev };
          for (const d of queued) {
            if (d.expectedUpdatedAt === LOCAL || fallback) {
              next[d.noteId] = { ...localNote(d), ...prev[d.noteId], title: d.title, contentMd: d.contentMd };
            }
          }
          return next;
        });
      }
      if (active) {
        const ids = new Set(active.map(n => n.id));
        for (const draft of queued) {
          if (draft.expectedUpdatedAt === LOCAL && !ids.has(draft.noteId)) {
            active.unshift({ ...localNote(draft), ...summarize(draft.contentMd) });
          } else if (fallback) {
            const item = active.find(n => n.id === draft.noteId);
            if (item) Object.assign(item, { title: draft.title, contentMd: draft.contentMd }, summarize(draft.contentMd));
          }
        }
      }
      setListFailed(!fallback && (!active || !trashed || !activeFolders || !trashedFoldersRes));
      if (active) setNotes(active);
      if (trashed) setTrash(trashed);
      if (activeFolders) setFolders(activeFolders);
      if (trashedFoldersRes) setTrashedFolders(trashedFoldersRes);

      // 首次加载恢复现场：仅在实际拿到列表数据时执行——网络抖动导致列表
      // 为空时不清掉现场选择（P2-26），留待下次成功加载再恢复
      if (!restoredRef.current && active) {
        restoredRef.current = true;
        let savedView, viewedId;
        try {
          savedView = localStorage.getItem("vn-view") ?? "notes";
          viewedId = localStorage.getItem("vn-selected");
        } catch {
          return;
        }
        if (savedView === "notes" || savedView === "novels" ||
            savedView === "memos" || savedView === "trash") {
          setViewState(savedView);
        }
        if (viewedId && savedView !== "trash") {
          const meta = active?.find((n) => n.id === viewedId && !n.deletedAt);
          if (!meta) {
            // 指向已不存在的笔记，清掉避免长期错乱
            try {
              localStorage.removeItem("vn-selected");
            } catch {}
          } else {
            const memoRoot = activeFolders?.find?.(
              (f) => f.kind === MEMO_KIND,
            );
            const isNovel = !!novelRootOf(
              { folderId: meta.folderId },
              activeFolders ?? [],
            );
            const inMemo = !!(
              memoRoot &&
              meta.folderId &&
              collectSubtreeIds(activeFolders ?? [], memoRoot.id).has(
                meta.folderId,
              )
            );
            const homeView = isNovel ? "novels" : inMemo ? "memos" : "notes";
            if (savedView === homeView) {
              setSelectedId(meta.id);
            }
          }
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const createNote = useCallback(
    async (folderId?: string | null, title = "", contentMd = "", open = true) => {
      // 重放创建请求沿用同一 ID，即使服务端已提交但响应丢失也不会创建两份。
      const id = offlineId();
      const body = { id, title, contentMd, folderId: folderId ?? null };
      const res = navigator.onLine ? await fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }).catch(() => null) : null;
      if (res && !res.ok) return null;
      const note: NoteFull = res ? (await res.json()).note : await enqueue({ ...body, updatedAt: LOCAL });
      setNotes((prev) => [{ ...note, ...summarize(note.contentMd) }, ...prev]);
      // 新建章节直接进全文缓存（保存后 patchLocal 补建前阅读会空白）
      setFulls((prev) => ({
        ...prev,
        [note.id]: note,
      }));
      if (!open) return note;
      select(note.id);
      // 创建后按归属停留：小说子树→小说视图，日记容器→日记视图，其余→笔记视图
      const memoRoot = folders.find((f) => f.kind === MEMO_KIND);
      const inMemo = !!(
        folderId &&
        memoRoot &&
        collectSubtreeIds(folders, memoRoot.id).has(folderId)
      );
      setView(
        folderId && novelRootOf({ folderId }, folders)
          ? "novels"
          : inMemo
            ? "memos"
            : "notes",
      );
      return note;
    },
    [folders, setView, select],
  );

  /** 新建小说项目：服务端原子建结构，完成后全量刷新（folders+notes 两侧都变） */
  const createNovel = useCallback(
    async (name: string, intro?: string, targetWords?: number) => {
      const res = await fetch("/api/novels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          ...(intro ? { intro } : {}),
          ...(targetWords ? { targetWords } : {}),
        }),
      });
      if (!res.ok) return null;
      const { folder } = (await res.json()) as { folder: FolderMeta };
      await refresh();
      return folder;
    },
    [refresh],
  );

  const deleteNote = useCallback(
    async (id: string) => {
      const res = await fetch(`/api/notes/${id}`, { method: "DELETE" });
      if (!res.ok) return false;
      // updater 外先取（StrictMode 下 updater 可能重放，updater 内 setTrash 会双写）
      const removed = notes.find((n) => n.id === id);
      if (removed) {
        setTrash((t) => [
          { ...removed, deletedAt: new Date().toISOString() },
          ...t,
        ]);
      }
      setNotes((prev) => prev.filter((n) => n.id !== id));
      // 同步剔除全文缓存（P2-2：否则删除后缓存单调增长，永不回收）
      setFulls((prev) => {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
      if (selectedId === id) select(null);
      return true;
    },
    [notes, select, selectedId],
  );

  /** 恢复单条笔记；父级仍在回收站时返回 blockedRoot（409），
   * 由调用方引导用户改为一键恢复整本书/文件夹（P0-6） */
  const restoreNote = useCallback(
    async (
      id: string,
    ): Promise<{ ok: boolean; blockedRoot?: { id: string; name: string } }> => {
      const res = await fetch(`/api/notes/${id}/restore`, { method: "POST" });
      if (res.status === 409) {
        const { rootFolder } = (await res.json()) as {
          rootFolder: { id: string; name: string };
        };
        return { ok: false, blockedRoot: rootFolder };
      }
      if (!res.ok) return { ok: false };
      const { note } = (await res.json()) as { note: NoteMeta };
      const { contentMd, ...meta } = note; // 摘要列表不存全文
      setTrash((prev) => prev.filter((n) => n.id !== id));
      setNotes((prev) =>
        [
          { ...meta, ...summarize(contentMd ?? "") },
          ...prev.filter((n) => n.id !== id),
        ].sort(
          (a, b) =>
            new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
        ),
      );
      // 同步全文缓存（恢复的笔记此前被 deleteNote 剔除过，P2-2）
      setFulls((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      return { ok: true };
    },
    [],
  );

  const deletePermanent = useCallback(async (id: string) => {
    const res = await fetch(`/api/notes/${id}?permanent=1`, {
      method: "DELETE",
    });
    if (!res.ok) return;
    setTrash((prev) => prev.filter((n) => n.id !== id));
  }, []);

  const emptyTrash = useCallback(async () => {
    const res = await fetch("/api/notes/trash/empty", { method: "POST" });
    if (!res.ok) return;
    // 同步剔除回收站条目的全文缓存（P2-2）
    const trashIds = new Set(trash.map((n) => n.id));
    setFulls((prev) => {
      const next = { ...prev };
      for (const k of Object.keys(next)) if (trashIds.has(k)) delete next[k];
      return next;
    });
    // 后端同时物理删除了软删笔记与软删文件夹，两份列表都要清（P1-2）
    setTrash([]);
    setTrashedFolders([]);
  }, [trash]);

  const moveNote = useCallback(async (id: string, folderId: string | null) => {
    const res = await fetch(`/api/notes/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ folderId }),
    });
    if (!res.ok) return false;
    setNotes((prev) =>
      prev.map((n) => (n.id === id ? { ...n, folderId } : n)),
    );
    return true;
  }, []);

  const addFolder = useCallback(
    async (name: string, parentId?: string | null) => {
      const res = await fetch("/api/folders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          parentId ? { name, parentId } : { name },
        ),
      });
      if (!res.ok) return null;
      const { folder } = (await res.json()) as { folder: FolderMeta };
      setFolders((prev) => [...prev, folder]);
      return folder;
    },
    [],
  );

  const renameFolder = useCallback(async (id: string, name: string) => {
    const res = await fetch(`/api/folders/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    if (!res.ok) return false;
    setFolders((prev) =>
      prev.map((f) => (f.id === id ? { ...f, name } : f)),
    );
    return true;
  }, []);

  /** 软删文件夹：连带子孙文件夹与笔记进回收站（本地按子孙 ids 同步） */
  const removeFolder = useCallback(
    async (id: string) => {
      const res = await fetch(`/api/folders/${id}`, { method: "DELETE" });
      if (!res.ok) return;
      const { deletedAt } = (await res.json()) as { deletedAt: string };
      // 本地收集子孙 ids
      const byParent = new Map<string | null, string[]>();
      folders.forEach((f) => {
        const arr = byParent.get(f.parentId) ?? [];
        arr.push(f.id);
        byParent.set(f.parentId, arr);
      });
      const ids = new Set<string>();
      const stack = [id];
      while (stack.length) {
        const cur = stack.pop()!;
        ids.add(cur);
        (byParent.get(cur) ?? []).forEach((c) => stack.push(c));
      }

      const removed = folders.find((f) => f.id === id);
      setFolders((prev) => prev.filter((f) => !ids.has(f.id)));
      if (removed) {
        setTrashedFolders((prev) => [{ ...removed, deletedAt }, ...prev]);
      }
      const ts = new Date(deletedAt).toISOString();
      const affected = notes.filter((n) => n.folderId && ids.has(n.folderId));
      if (affected.length) {
        setTrash((t) => [
          ...affected.map((n) => ({ ...n, deletedAt: ts })),
          ...t,
        ]);
      }
      setNotes((prev) =>
        prev.filter((n) => !(n.folderId && ids.has(n.folderId))),
      );
      // 同步剔除全文缓存（P2-2）
      if (affected.length) {
        setFulls((prev) => {
          const next = { ...prev };
          affected.forEach((n) => delete next[n.id]);
          return next;
        });
      }
      if (selectedId && affected.some((n) => n.id === selectedId)) {
        select(null);
      }
    },
    [folders, notes, selectedId, select],
  );

  /** 恢复文件夹（连带当时一起删除的内容），服务端为准全量同步 */
  const restoreFolder = useCallback(
    async (id: string) => {
      const res = await fetch(`/api/folders/${id}/restore`, { method: "POST" });
      if (!res.ok) return;
      await refresh();
    },
    [refresh],
  );

  /** 彻底删除回收站中的文件夹（连带其下笔记） */
  const deleteFolderPermanent = useCallback(
    async (id: string) => {
      const res = await fetch(`/api/folders/${id}?permanent=1`, {
        method: "DELETE",
      });
      if (!res.ok) return;
      setTrashedFolders((prev) => prev.filter((f) => f.id !== id));
      await refresh();
    },
    [refresh],
  );

  /** 导入 .md 文件为笔记（批量），返回成功数 */
  const importFiles = useCallback(
    async (files: FileList | File[], folderId: string | null) => {
      const mdFiles = [...files].filter((f) => /\.(md|markdown)$/i.test(f.name));
      let ok = 0;
      const created: NoteMeta[] = [];
      for (const file of mdFiles) {
        if (file.size > 2 * 1024 * 1024) continue;
        try {
          const content = await file.text();
          const res = await fetch("/api/notes/import", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              filename: file.name,
              content,
              ...(folderId ? { folderId } : {}),
            }),
          });
          if (!res.ok) continue;
          const { note } = (await res.json()) as { note: NoteMeta };
          const { contentMd, ...meta } = note; // 摘要列表不存全文
          created.push({
            ...meta,
            ...summarize(contentMd ?? ""),
          });
          ok += 1;
        } catch {}
      }
      if (created.length) {
        setNotes((prev) => [...created, ...prev]);
        setFolders((prev) => [...prev]);
      }
      return ok;
    },
    [],
  );

  /** 更新小说信息（名称/元数据），本地与远端同步 */
  const updateNovelInfo = useCallback(
    async (id: string, patch: { name?: string; meta?: NovelMeta }) => {
      const res = await fetch(`/api/folders/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!res.ok) return false;
      const { folder } = (await res.json()) as { folder: FolderMeta };
      setFolders((prev) =>
        prev.map((f) =>
          f.id === id
            ? { ...f, name: folder.name, meta: folder.meta ?? null }
            : f,
        ),
      );
      return true;
    },
    [],
  );

  /** 全文缓存：按需拉取（去重）+ 保存后同步，阅读渲染从此取内容 */
  const fullsRef = useRef(fulls);
  useLayoutEffect(() => {
    fullsRef.current = fulls;
  }, [fulls]);
  const pending = useRef(new Map<string, Promise<NoteFull | null>>());

  const loadFull = useCallback(async (id: string): Promise<NoteFull | null> => {
    const cached = fullsRef.current[id];
    if (cached) return cached;
    const existing = pending.current.get(id);
    if (existing) return existing;
    const request = (async () => {
      const res = navigator.onLine ? await fetch(`/api/notes/${id}`).catch(() => null) : null;
      if (res && !res.ok) return null;
      const note: NoteFull | null = res ? (await res.json()).note : await offlineRead<NoteFull>(id);
      if (!note) return null;
      // 迟到的读取不能回滚在请求期间已写入的正文。
      setFulls((prev) => prev[id] ? prev : { ...prev, [id]: note });
      return fullsRef.current[id] ?? note;
    })().finally(() => pending.current.delete(id));
    pending.current.set(id, request);
    return request;
  }, []);

  const patchLocal = useCallback(
    (id: string, patch: Partial<NoteMeta>) => {
      const { contentMd, ...rest } = patch; // 摘要列表不存全文，只更新摘要
      const summary = contentMd !== undefined ? summarize(contentMd) : null;
      setNotes((prev) =>
        prev.map((n) => {
          if (n.id !== id) return n;
          const next = { ...n, ...rest };
          if (contentMd !== undefined) {
            // 本地条目同步全文（仅内存；API 瘦身不受影响），供就地编辑/导出复用
            next.contentMd = contentMd;
            Object.assign(next, summary);
          }
          return next;
        }),
      );
      // 同步全文缓存（阅读模式渲染源）；不存在则用本 patch 的元数据补建
      if (contentMd !== undefined) {
        setFulls((prev) => ({
          ...prev,
          [id]: {
            ...prev[id],
            ...rest,
            contentMd,
            updatedAt: rest.updatedAt ?? prev[id]?.updatedAt ?? "",
          },
        }));
      }
    },
    [],
  );

  const store = useMemo(
    () => ({
      links,
      view,
      setView,
      notes,
      trash,
      trashedFolders,
      folders,
      selectedId,
      loading,
      select,
      refresh,
      createNote,
      createNovel,
      deleteNote,
      restoreNote,
      deletePermanent,
      emptyTrash,
      moveNote,
      addFolder,
      renameFolder,
      removeFolder,
      restoreFolder,
      deleteFolderPermanent,
      importFiles,
      patchLocal,
      fulls,
      loadFull,
      ensureMemoContainer,
      updateNovelInfo,
    }),
    [
      links,
      view,
      setView,
      select,
      notes,
      trash,
      trashedFolders,
      folders,
      selectedId,
      loading,
      refresh,
      createNote,
      createNovel,
      deleteNote,
      restoreNote,
      deletePermanent,
      emptyTrash,
      moveNote,
      addFolder,
      renameFolder,
      removeFolder,
      restoreFolder,
      deleteFolderPermanent,
      importFiles,
      patchLocal,
      fulls,
      loadFull,
      ensureMemoContainer,
      updateNovelInfo,
    ],
  );

  return (
    <NotesContext.Provider value={store}>
      {children}
      <SyncStatus listFailed={listFailed} />
      {listFailed && (
        <div role="alert" className="fixed bottom-4 left-1/2 z-50 w-max max-w-[90vw] -translate-x-1/2 rounded-lg border bg-card p-3 text-sm shadow-lg">
          列表未完整加载，请刷新后再导出。
          <button className="ml-2 underline" onClick={() => void refresh()}>重试</button>
        </div>
      )}
    </NotesContext.Provider>
  );
}

export function useNotes(): NotesStore {
  const store = useContext(NotesContext);
  if (!store) throw new Error("useNotes must be used within NotesProvider");
  return store;
}
