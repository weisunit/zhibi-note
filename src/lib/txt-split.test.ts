import { describe, expect, it } from "vitest";
import { decodeTxt, splitChapters } from "./txt-split";

describe("decodeTxt 编码自适应", () => {
  it("UTF-8 中文正常解码", () => {
    const buf = new TextEncoder().encode("第一章 测试\n内容");
    expect(decodeTxt(buf.buffer as ArrayBuffer)).toContain("第一章");
  });

  it("GBK 编码回退解码不乱码", () => {
    // GBK 编码的"第一章"
    const gbk = new Uint8Array([0xb5, 0xda, 0xd2, 0xbb, 0xd5, 0xc2]);
    const out = decodeTxt(gbk.buffer as ArrayBuffer);
    expect(out).toContain("第一章");
  });
});

describe("splitChapters 自动分章", () => {
  it("按第N章标题切分，含中文数字与阿拉伯数字", () => {
    const txt = [
      "我的小说",
      "",
      "第一章 起点",
      "天刚亮。",
      "",
      "第2章 转折",
      "风起了。",
      "",
      "第三节 尾声",
      "天黑了。",
    ].join("\n");
    const out = splitChapters(txt, "我的小说.txt");
    expect(out.map((c) => c.title)).toEqual([
      "我的小说·前言",
      "第一章 起点",
      "第2章 转折",
      "第三节 尾声",
    ]);
    expect(out[0].content).toContain("我的小说");
    expect(out[1].content).toContain("天刚亮");
    expect(out[3].content).toContain("天黑了");
  });

  it("无章节标记时整篇导入", () => {
    const out = splitChapters("只是一段没有标题的文字", "随笔.txt");
    expect(out).toHaveLength(1);
    expect(out[0].title).toBe("随笔");
    expect(out[0].content).toContain("没有标题的文字");
  });

  it("代码块内的假章节标题不触发分章", () => {
    const txt = ["第一章 真章", "正文", "```", "第99章 这是代码", "```"].join("\n");
    const out = splitChapters(txt, "书.txt");
    expect(out).toHaveLength(1);
    expect(out[0].title).toBe("第一章 真章");
  });
});
