import { describe, expect, it } from "vitest";
import { mdToTxt } from "./md-to-txt";

describe("mdToTxt 转换口径", () => {
  it("标题独立成行并去 #", () => {
    const out = mdToTxt("## 香农定理\n正文段落");
    expect(out.startsWith("香农定理\n\n正文段落")).toBe(true);
    expect(out).not.toContain("#");
  });

  it("行内标记全部去净、链接留文字、图片留占位", () => {
    const out = mdToTxt(
      "**粗** 和 *斜* 与 [链接文字](https://x.y) 与 ![插图](https://img) 与 `代码`",
    );
    expect(out).toContain("粗 和 斜 与 链接文字 与 [图: 插图] 与 代码");
    expect(out).not.toMatch(/[*`]|\]\(|!\[/);
  });

  it("列表保留符号、引用保留 > 前缀", () => {
    const out = mdToTxt("- 甲\n- 乙\n1. 丙\n> 引用一句");
    expect(out).toContain("- 甲");
    expect(out).toContain("1. 丙");
    expect(out).toContain("> 引用一句");
  });

  it("代码块去围栏但内容保留", () => {
    const out = mdToTxt("```\nconst a = 1;\n```\n正文");
    expect(out).toContain("const a = 1;");
    expect(out).not.toContain("```");
  });

  it("连续空行压缩为一个空行", () => {
    const out = mdToTxt("甲\n\n\n\n\n乙");
    expect(out).toBe("甲\n\n乙");
  });
});
