import { describe, expect, it } from "vitest";
import { countWords, excerptOf } from "./excerpt";
import { nextChapterTitle } from "./novel";

describe("countWords 字数口径（去空白）", () => {
  it("剔除空白与换行", () => {
    expect(countWords("甲 乙 丙\n\n丁\t戊")).toBe(5);
  });
  it("空串为 0", () => {
    expect(countWords("")).toBe(0);
  });
});

describe("excerptOf 摘要", () => {
  it("去 Markdown 符号并截断 80 字", () => {
    const out = excerptOf("# 标题\n\n正文**加粗**内容".repeat(10));
    expect(out.length).toBeLessThanOrEqual(80);
    expect(out).not.toContain("#");
  });
});

describe("nextChapterTitle 自动编号", () => {
  const bodyId = "body-1";
  const notes = [
    { folderId: bodyId, title: "第001章 · 起点" },
    { folderId: bodyId, title: "第003章 · 高潮" },
    { folderId: "other", title: "第099章 · 无关" },
  ];
  it("取正文内最大编号 +1", () => {
    expect(nextChapterTitle(notes as never, bodyId)).toBe("第004章 · ");
  });
  it("正文为空从 001 开始", () => {
    expect(nextChapterTitle([] as never, bodyId)).toBe("第001章 · ");
  });
});
