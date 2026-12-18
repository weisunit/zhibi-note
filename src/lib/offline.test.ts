import "fake-indexeddb/auto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cached, enqueue, LOCAL, saveCatalog, saveOfflineNote, setOffline, syncPending } from "./offline";
import { clearDraft, getDraft, listDrafts } from "./draft-store";
import { NoteSaver } from "./note-saver";
import type { NoteFull } from "@/components/workspace/notes-provider";

const note = { id: "a", title: "标题", contentMd: "云端", updatedAt: "v1", folderId: "book" } as NoteFull;
beforeEach(() => {
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  });
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("navigator", { onLine: false });
});
afterEach(async () => {
  for (const draft of await listDrafts()) await clearDraft(draft);
  vi.unstubAllGlobals();
});

it("仅开启后缓存正文，移入回收站或停用时清理，保留本地未同步草稿", async () => {
  await saveOfflineNote(note);
  expect(await cached("a")).toBeNull();
  await setOffline(true);
  await saveOfflineNote(note);
  expect(await cached("a")).toMatchObject(note);
  await saveCatalog({ notes: [], folders: [] });
  expect(await cached("a")).toBeNull();
  await saveOfflineNote(note);
  await enqueue(note);
  await setOffline(false);
  await setOffline(true);
  expect(await cached("a")).toBeNull();
  expect(await cached("catalog")).toBeNull();
  expect((await getDraft("a"))?.pending).toBe(true);
});

it("断网切章，重连后后台用原版本提交，成功才清稿", async () => {
  const api = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", api);
  const local = { ...note, contentMd: "续写" };
  const state = vi.fn();
  const queue = new NoteSaver(note, {
    state, read: async () => local, count: vi.fn(), saved: vi.fn(), conflict: vi.fn(),
  });
  queue.change();
  await queue.flush();
  expect(state).toHaveBeenLastCalledWith("pending");
  expect(await getDraft("a")).toMatchObject({ pending: true, expectedUpdatedAt: "v1" });
  expect(api).not.toHaveBeenCalled();
  queue.close();
  vi.stubGlobal("navigator", { onLine: true });
  api.mockResolvedValueOnce(Response.json({ note: { ...local, updatedAt: "v2" } }));
  const saved = vi.fn();
  await vi.waitFor(async () => {
    await syncPending(saved);
    expect(saved).toHaveBeenCalledOnce();
  });
  expect(JSON.parse(api.mock.calls[0][1]!.body as string).expectedUpdatedAt).toBe("v1");
  expect(await getDraft("a")).toBeNull();
});

it("后台遇到 409 或登录失效保留本地稿，已提交的同文重试可确认成功", async () => {
  await enqueue(note);
  const api = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ current: { ...note, contentMd: "其他设备" } }, { status: 409 }))
    .mockResolvedValueOnce(Response.json({}, { status: 401 }))
    .mockResolvedValueOnce(Response.json({ current: { ...note, updatedAt: "v2" } }, { status: 409 }));
  vi.stubGlobal("fetch", api);
  const saved = vi.fn();
  expect(await syncPending(saved)).toEqual(["a"]);
  expect(await syncPending(saved)).toEqual(["a"]);
  expect(saved).not.toHaveBeenCalled();
  expect(await getDraft("a")).toMatchObject({ contentMd: "云端" });
  expect(await syncPending(saved)).toEqual([]);
  expect(await getDraft("a")).toBeNull();
});

it("离线新建的章节使用固定 ID 和原文件夹重放", async () => {
  await enqueue({ ...note, updatedAt: LOCAL });
  const api = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ note }));
  vi.stubGlobal("fetch", api);
  await syncPending(vi.fn());
  expect(api.mock.calls[0][0]).toBe("/api/notes");
  expect(JSON.parse(api.mock.calls[0][1]!.body as string)).toMatchObject({ id: "a", folderId: "book" });
});
