import { expect, it } from "vitest";
import type { NoteMeta } from "@/components/workspace/notes-provider";
import { buildLinks, linkMarkdown, memoTags, noteRefs, remapLinks } from "./note-links";
import { formatStory, parseStory, storyKind } from "./story";
import { reviewMarkdown, yearReview } from "./year-review";

function note(title: string, md = "", day = "2024-02-29", folderId = "book") {
  return { id: crypto.randomUUID(), title, contentMd: md, excerpt: md, folderId,
    createdAt: new Date(day + "T00:05:00").toISOString() } as NoteMeta;
}

it("双链提取忽略代码、图片和外链文案，兼容编辑器转义", () => {
  const md = ["[[ 月亮 |别名]] [[月亮]]", "\\[\\[星星\\]\\]", "`[[代码]]`", "~~~", "[[围栏]]", "~~~",
    "![[[图片]]](x)", "[[[网络]]](https://example.com)"].join("\n");
  expect(noteRefs(md)).toEqual([{ title: "月亮" }, { title: "星星" }]);
});

it("同名优先同目录，歧义不计入反链，忽略删除、自引并按来源去重", () => {
  const a = note("A", "[[A]] [[B]] [[b|别名]]");
  const b = note("b"), c = note("B", "", undefined, "other");
  const d = note("D", "[[b]]", undefined, "third");
  const links = buildLinks([a,b,c,d,{ ...d, id: "trash", folderId: "book", deletedAt: "2020" }]);
  expect(links.resolve({ title: "b" }, d)).toEqual([b,c]);
  expect(links.incoming.size).toBe(1);
  expect(links.incoming.get(b.id)).toEqual([a]);
});

it("稳定链接在改名后可解析，仅重写 Markdown 中的真实目标", () => {
  const a = note("人[名]*"), b = note("副本");
  const link = linkMarkdown(a);
  const source = note("源", link);
  a.title = "新名称";
  expect(buildLinks([source,a]).incoming.get(a.id)).toEqual([source]);
  expect(remapLinks(link + " `" + link + "` " + link, new Map([[a.id,b.id]])))
    .toBe(link.replace(a.id,b.id) + " `" + link + "` " + link.replace(a.id,b.id));
});

it.each(["person","world"] as const)("设定 %s 多行字段往返，拒绝覆盖非标准结构", kind => {
  const values = ["其他", "第一段\n\n第二段", "", "", "### 备注", "[[月亮]]", ""];
  const md = formatStory(kind, values);
  expect(storyKind(md)).toBe(kind);
  expect(parseStory(kind, md.replaceAll("\n", "\r\n"))).toEqual(values);
  expect(parseStory(kind, md + "\n## 自定义\n正文")).toBeNull();
  expect(storyKind("# 人物卡")).toBeUndefined();
  expect(() => formatStory(kind, ["## 改写字段"])).toThrow();
});

it("日记标签按篇去重，忽略代码、链接与 URL 片段", () => {
  expect(memoTags("#早安 #早安 #旅行/西安 `#hello` [#标签](#note-123) https://example.org/#a")).toEqual(["#早安", "#旅行/西安"]);
});

it("本地年度跨闰日连续计数，同日多篇、乱序、回收站、跨年均正确", () => {
  const entries = [note("", "🌷", "2024-03-01"), note("", "日 记", "2024-02-28"),
    note("", "#春 #春"), note("", "#春"), note("", "旧", "2023-12-31"),
    { ...note("", "已删除", "2024-03-02"), deletedAt: "2024" }];
  const r = yearReview(2024, entries, {});
  expect(r).toMatchObject({ words: 9, longest: 3, peak: "2024-02-29", tags: [["#春", 2]] });
  expect(r.days.size).toBe(3);
  expect(r.months[1].count).toBe(3);
  expect(reviewMarkdown(r)).toContain("4 篇 · 3 天");
  expect(reviewMarkdown(r)).not.toContain("已删除");
  expect(yearReview(2025, entries, {}).longest).toBe(0);
});

it("离线缺失全文时采用列表字数并标明标签覆盖不足", () => {
  const m = { ...note(""), wordCount: 23, contentMd: undefined };
  const r = yearReview(2024, [m], {});
  expect(r).toMatchObject({ missing: 1, words: 23 });
  expect(reviewMarkdown(r)).toContain("标签统计可能不完整");
});

it("不同小说有同名人物时，章节内的标题链接优先匹配本书", () => {
  const chapter = note("第一章", "[[小白]]", undefined, "chapters");
  const person = note("小白", "", undefined, "settings");
  const other = note("小白", "", undefined, "other");
  const links = buildLinks([chapter, person, other], [
    { id: "book", parentId: null, kind: "novel" },
    { id: "other", parentId: null, kind: "novel" },
    { id: "settings", parentId: "book", kind: "folder" },
    { id: "chapters", parentId: "book", kind: "folder" },
  ]);
  expect(links.incoming.get(person.id)).toEqual([chapter]);
  expect(links.incoming.has(other.id)).toBe(false);
});
