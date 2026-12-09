/**
 * Markdown → 纯文本转换（小说 txt 导出用）。
 * 目标：阅读器里格式不乱——标题独立成行、段间空行、去标记留文字。
 */

/** 行内语法清理：粗斜/链接/图片/行内代码 */
function inline(md: string): string {
  return md
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_m, alt: string) => `[图: ${alt}]`)
    .replace(/\[([^\]]*)\]\(([^)]+)\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/_([^_]+)_/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/~~([^~]+)~~/g, "$1");
}

export function mdToTxt(md: string): string {
  const lines = md.split(/\r\n|\n/);
  const out: string[] = [];
  let inFence = false;

  for (const raw of lines) {
    // 代码围栏：去围栏行，内容原样
    if (/^\s*```/.test(raw)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) {
      out.push(raw);
      continue;
    }
    const line = raw.trimEnd();

    // 标题：去 # 独立一行（前后留空行由写入方统一控制，这里前加一空行）
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      out.push("");
      out.push(inline(h[2].trim()));
      out.push("");
      continue;
    }
    // 空行
    if (!line.trim()) {
      out.push("");
      continue;
    }
    // 引用：保留 > 前缀
    const quote = /^\s*>\s?(.*)$/.exec(line);
    if (quote) {
      out.push(`> ${inline(quote[1])}`);
      continue;
    }
    // 普通行：保留列表符号（-/*/数字.），行内去标记
    const li = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (li) {
      out.push(`${li[1]}${li[2]} ${inline(li[3])}`);
      continue;
    }
    out.push(inline(line));
  }

  // 压缩 3+ 连续空行为 1 个空行，并统一首尾
  return out
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
