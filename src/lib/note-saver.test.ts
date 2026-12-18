import "fake-indexeddb/auto";
import { afterEach, expect, it, vi } from "vitest";
import type { NoteFull } from "@/components/workspace/notes-provider";
import { clearDraft, getDraft, putDraft } from "./draft-store";
import { needsRecovery, NoteSaver } from "./note-saver";

function setup() {
  const base = {
    id: crypto.randomUUID(), title: "标题", contentMd: "原文", updatedAt: "2026-01-01T00:00:00Z",
  } as NoteFull;
  const local = { title: "本地", contentMd: "第一稿" };
  const remote = { ...base, contentMd: "其他设备", updatedAt: "2026-01-02T00:00:00Z" };
  const hooks = {
    read: vi.fn(async () => ({ ...local })),
    state: vi.fn(), saved: vi.fn(), conflict: vi.fn(), count: vi.fn(),
  };
  const queue = new NoteSaver(base, hooks);
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  const body = (i: number) => JSON.parse(request.mock.calls[i][1]!.body as string);
  return { base, local, remote, hooks, queue, request, body };
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("慢请求期间持续输入，自动补存，旧响应不能清掉新草稿", async () => {
  const { queue, request, local, base, hooks, body } = setup();
  const first = Promise.withResolvers<Response>();
  const second = Promise.withResolvers<Response>();
  request.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  queue.change();
  const done = queue.flush();
  await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
  local.contentMd = "第二稿";
  queue.change();
  await queue.flush();
  expect(request).toHaveBeenCalledTimes(1);
  first.resolve(Response.json({ note: { ...base, ...body(0), updatedAt: "v2" } }));
  await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  expect(body(1)).toEqual({ ...local, expectedUpdatedAt: "v2" });
  expect(hooks.state).not.toHaveBeenCalledWith("saved");
  expect(await getDraft(base.id)).toMatchObject(local);
  second.resolve(Response.json({ note: { ...base, ...local, updatedAt: "v3" } }));
  await done;
  expect(await getDraft(base.id)).toBeNull();
  expect(hooks.state).toHaveBeenLastCalledWith("saved");
});

it("序列化未完成就切章，仍保留最新一次输入", async () => {
  const { queue, hooks, local, request, body, base } = setup();
  const slow = Promise.withResolvers<typeof local>();
  hooks.read.mockReturnValueOnce(slow.promise);
  request.mockResolvedValueOnce(Response.json({ note: { ...base, ...local } }));
  queue.change();
  const done = queue.flush();
  local.contentMd = "切章前的最后一字";
  queue.change();
  queue.close();
  slow.resolve({ title: "旧", contentMd: "旧" });
  await done;
  expect(body(0).contentMd).toBe(local.contentMd);
  expect(request).toHaveBeenCalledTimes(1);
});

it.each([true, false])("冲突暂停并保留草稿，显式选择本地=%s", async useLocal => {
  const { base, remote, hooks, queue, request, local, body } = setup();
  request.mockResolvedValueOnce(Response.json({ current: remote }, { status: 409 }))
    .mockResolvedValueOnce(Response.json({ note: { ...remote, ...local } }));
  queue.change();
  await queue.flush();
  await queue.flush();
  expect(request).toHaveBeenCalledTimes(1);
  expect(hooks.conflict).toHaveBeenCalledWith(remote);
  expect(hooks.saved).not.toHaveBeenCalled();
  expect(await getDraft(base.id)).toMatchObject(local);
  await queue.resolveConflict(useLocal);
  if (useLocal) {
    expect(body(1)).toEqual({ ...local, expectedUpdatedAt: remote.updatedAt });
  } else {
    expect(request).toHaveBeenCalledTimes(1);
    expect(hooks.saved).toHaveBeenCalledWith(remote);
  }
  expect(await getDraft(base.id)).toBeNull();
});

it("恢复草稿原样提交标题和 Markdown，断网重试前保留副本", async () => {
  const { base, queue, request, body, hooks } = setup();
  const draft = { noteId: base.id, title: "副本", contentMd: "## **原格式**", savedAt: Date.now() };
  request.mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(Response.json({ note: { ...base, ...draft } }));
  await queue.restore(draft);
  expect(await getDraft(base.id)).toMatchObject({ contentMd: draft.contentMd });
  expect(hooks.state).toHaveBeenLastCalledWith("pending");
  await queue.flush();
  expect(body(1)).toEqual({ title: draft.title, contentMd: draft.contentMd, expectedUpdatedAt: base.updatedAt });
  expect(hooks.read).not.toHaveBeenCalled();
  expect(await getDraft(base.id)).toBeNull();
});

it("同毫秒另一编辑器写入草稿，旧稿丢弃不能删除新稿", async () => {
  const { base, local } = setup();
  const first = { ...local, savedAt: 10, noteId: base.id, token: "1" };
  const next = { ...first, token: "2" };
  await putDraft(first);
  await putDraft(next);
  await clearDraft(first);
  expect(await getDraft(base.id)).toEqual(next);
  expect(needsRecovery(next, base)).toBe(true);
  expect(needsRecovery({ ...next, ...base }, base)).toBe(false);
  await clearDraft(next);
  expect(await getDraft(base.id)).toBeNull();
});

it("仅标题改变也触发防抖保存，分享版本变化可安全重试", async () => {
  const { base, queue, hooks, request, body, local } = setup();
  local.contentMd = base.contentMd;
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  request.mockResolvedValueOnce(Response.json({ current: { ...base, updatedAt: "v2" } }, { status: 409 }))
    .mockResolvedValueOnce(Response.json({ note: { ...base, ...local } }));
  queue.change();
  await vi.advanceTimersByTimeAsync(1499);
  expect(request).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  vi.useRealTimers();
  await vi.waitFor(() => expect(hooks.state).toHaveBeenCalledWith("saved"));
  expect(body(1)).toEqual({ ...local, expectedUpdatedAt: "v2" });
  expect(hooks.conflict).not.toHaveBeenCalled();
});

it("选择本地后云端再次变化，仍需再次确认，不能强制覆盖", async () => {
  const { queue, request, hooks, remote, body, local, base } = setup();
  const newer = { ...remote, contentMd: "又改了", updatedAt: "v3" };
  request.mockResolvedValueOnce(Response.json({ current: remote }, { status: 409 }))
    .mockResolvedValueOnce(Response.json({ current: newer }, { status: 409 }));
  queue.change();
  await queue.flush();
  await queue.resolveConflict(true);
  expect(body(1).expectedUpdatedAt).toBe(remote.updatedAt);
  expect(hooks.conflict).toHaveBeenLastCalledWith(newer);
  expect(hooks.saved).not.toHaveBeenCalled();
  expect(await getDraft(base.id)).toMatchObject(local);
  await queue.resolveConflict(false);
});

it("请求未完成时继续写，然后切章并断网，重开可恢复最后输入", async () => {
  const { queue, request, local, base } = setup();
  const slow = Promise.withResolvers<Response>();
  request.mockReturnValueOnce(slow.promise);
  queue.change();
  const done = queue.flush();
  await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
  local.contentMd = "断网前的最后一次输入";
  queue.change();
  queue.close();
  slow.reject(new Error("offline"));
  await done;
  await vi.waitFor(async () => {
    const draft = await getDraft(base.id);
    expect(draft).toMatchObject(local);
    expect(needsRecovery(draft, base)).toBe(true);
  });
});

it("连续输入十秒仍触发保存", async () => {
  const { queue, request, hooks, base, local, body } = setup();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  request.mockImplementation(async () => Response.json({ note: { ...base, ...local } }));
  for (let i = 0; i < 10; i++) {
    local.contentMd += "字";
    queue.change();
    await vi.advanceTimersByTimeAsync(1000);
  }
  vi.useRealTimers();
  await vi.waitFor(() => expect(hooks.state).toHaveBeenCalledWith("saved"));
  expect(body(0).contentMd).toBe(local.contentMd);
  expect(request).toHaveBeenCalledTimes(1);
});
