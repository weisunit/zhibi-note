// @vitest-environment jsdom
import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EditSurface, type EditorHandle } from "./edit-surface";
import { CommandBar } from "./command-bar";
import { NotesProvider, useNotes, type NoteFull } from "./notes-provider";
import { useWritingPref } from "@/lib/writing-pref";
import { MarkdownView } from "@/components/markdown-view";

const editor = vi.hoisted(() => ({
  document: [],
  replaceBlocks: vi.fn(),
  tryParseMarkdownToBlocks: vi.fn(async (md: string) => [md]),
  blocksToMarkdownLossy: vi.fn(),
}));
vi.mock("@blocknote/react", () => ({ useCreateBlockNote: () => editor }));
vi.mock("@blocknote/core/locales", () => ({ zh: {} }));
vi.mock("@blocknote/mantine", () => ({ BlockNoteView: () => null }));
vi.mock("@/lib/draft-store", () => ({
  getDraft: async () => null,
  listDrafts: async () => [],
  putDraft: async () => {},
  clearDraft: async () => {},
}));

let root: Root;
let container: HTMLElement;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  root = createRoot(container);
  localStorage.clear();
});
afterEach(() => {
  act(() => root.unmount());
  Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("接收缓存更新不会重新加载编辑器或中断正在排队的标题修改", async () => {
  const ref = createRef<EditorHandle>();
  const note = { id: "a", title: "初稿", updatedAt: "v1", contentMd: "**正文**" } as NoteFull;
  const props = { onSaved: vi.fn(), onStateChange: vi.fn(), onLock: vi.fn(), onTitle: vi.fn() };
  const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ note: { ...note, updatedAt: "v2" } }));
  vi.stubGlobal("fetch", request);
  await act(async () => root.render(<EditSurface note={note} ref={ref} {...props} />));
  act(() => ref.current!.changeTitle("本地标题"));
  await act(async () => root.render(<EditSurface note={{ ...note, updatedAt: "other" }} ref={ref} {...props} />));
  await act(async () => ref.current!.flushSave());
  expect(editor.replaceBlocks).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledTimes(1);
  expect(JSON.parse(request.mock.calls[0][1]?.body as string)).toEqual({
    title: "本地标题", contentMd: "**正文**", expectedUpdatedAt: "v1",
  });
  expect(props.onStateChange).toHaveBeenLastCalledWith("saved");
});

function Preference() {
  const { pref, setPref } = useWritingPref();
  return <button onClick={() => setPref({ font: "serif" })}>{pref.font}/{pref.lineHeight}</button>;
}

it("两个设置面板同步写作偏好，保留行高并应用到页面", async () => {
  localStorage.setItem("vn-writing-pref", JSON.stringify({ lineHeight: "compact" }));
  await act(async () => root.render(<><Preference /><Preference /></>));
  act(() => container.querySelector("button")!.click());
  expect(container.textContent).toBe("serif/compactserif/compact");
  expect(document.documentElement.dataset.writingFont).toBe("serif");
  expect(document.documentElement.dataset.writingLineHeight).toBe("compact");
});

it("阅读图片保留懒加载、原始地址与替代文本", async () => {
  await act(async () => root.render(<MarkdownView content="![封面](https://example.org/cover.jpg)" />));
  const image = container.querySelector("img")!;
  expect(image.alt).toBe("封面");
  expect(image.src).toBe("https://example.org/cover.jpg");
  expect(image.getAttribute("loading")).toBe("lazy");
});

function mockLists() {
  const request = vi.fn<typeof fetch>().mockImplementation(async (url) =>
    Response.json(String(url).includes("folders")
      ? { folders: [] }
      : { notes: [{ id: "a", title: "最近笔记", excerpt: "", updatedAt: "v1" }] }));
  vi.stubGlobal("fetch", request);
  return request;
}

function Reader() {
  const { loadFull, fulls, patchLocal } = useNotes();
  return (
    <button onClick={() => {
      void loadFull("a");
      patchLocal("a", { contentMd: "新版本", updatedAt: "v2" });
    }}>{fulls.a?.contentMd}</button>
  );
}

it("两个面板共享在途请求，迟到的全文响应不会回滚本地缓存", async () => {
  const request = mockLists();
  await act(async () => root.render(<NotesProvider><Reader /><Reader /></NotesProvider>));
  const slow = Promise.withResolvers<Response>();
  request.mockClear().mockReturnValue(slow.promise);
  act(() => container.querySelectorAll("button").forEach(button => button.click()));
  expect(request).toHaveBeenCalledTimes(1);
  await act(async () => slow.resolve(Response.json({ note: { id: "a", contentMd: "旧版本" } })));
  expect(container.textContent).toBe("新版本新版本");
});

it("清空搜索后忽略慢请求，正文命中不受摘要过滤", async () => {
  const request = mockLists();
  // jsdom 不实现滚动与尺寸侦测，cmdk 在打开弹窗时调用它们。
  HTMLElement.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  await act(async () => root.render(<NotesProvider><CommandBar /></NotesProvider>));
  await act(async () => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true }));
  });
  const input = document.querySelector("input")!;
  const type = (text: string) => act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const slow = Promise.withResolvers<Response>();
  request.mockClear().mockReturnValueOnce(slow.promise);
  type("旧关键词");
  await act(async () => { await vi.advanceTimersByTimeAsync(300); });
  expect(request).toHaveBeenCalledTimes(1);
  type("");
  expect(request.mock.calls[0][1]?.signal?.aborted).toBe(true);
  const result = () => Response.json({ results: [{ id: "b", title: "命中条目", excerpt: "短摘要" }] });
  await act(async () => slow.resolve(result()));
  expect(document.body.textContent).toContain("最近笔记");
  expect(document.body.textContent).not.toContain("命中条目");
  request.mockResolvedValueOnce(result());
  type("正文深处");
  await act(async () => { await vi.advanceTimersByTimeAsync(300); });
  expect(document.body.textContent).toContain("命中条目");
});

it("私有阅读页支持别名和日记标签，普通 Markdown 不注入内部链接", async () => {
  const content = "[[茶馆|见面]] #生活 `[[示例]]` [外链](https://example.org/)";
  await act(async () => root.render(<MarkdownView content={content} wiki tags />));
  const links = [...container.querySelectorAll("a")];
  expect(links.map(a => a.textContent)).toEqual(["见面", "#生活", "外链"]);
  expect(decodeURIComponent(links[0].hash)).toBe("#vn-wiki/茶馆");
  expect(decodeURIComponent(links[1].hash)).toBe("#vn-tag/#生活");
  await act(async () => root.render(<MarkdownView content={content} />));
  expect(container.querySelectorAll("a")).toHaveLength(1);
  expect(container.textContent).toContain("[[茶馆|见面]]");
});
