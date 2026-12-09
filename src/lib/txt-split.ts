/**
 * txt 导入支持（小说场景）：
 * - 编码自适应：UTF-8 优先，出现乱码占位符则回退 GBK/GB18030
 * - 自动分章：识别「第X章/回/节/卷」标题行；识别不出则整篇一篇
 */

/** UTF-8 解码失败（含替换符）则回退 GBK */
export function decodeTxt(buf: ArrayBuffer): string {
  const utf8 = new TextDecoder("utf-8").decode(buf);
  const bad = (utf8.match(/\uFFFD/g) ?? []).length;
  if (bad === 0 || bad / utf8.length < 0.01) return utf8;
  try {
    return new TextDecoder("gb18030").decode(buf);
  } catch {
    return utf8;
  }
}

export type SplitChapter = { title: string; content: string };

const CHAPTER_RE =
  /^[ \t]*(第[0-9０-９一二三四五六七八九十百千零〇两]+[章回节卷][^\n]{0,60})[ \t]*$/;

/** 按章节标题行切分；无命中时返回文件名为题的整篇 */
export function splitChapters(text: string, fallbackTitle: string): SplitChapter[] {
  const lines = text.split(/\r\n|\n/);
  const marks: { line: number; title: string }[] = [];
  let inFence = false;
  lines.forEach((line, i) => {
    // 代码围栏内的假章节标题不算（与 mdToTxt 同一约定）
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      return;
    }
    if (inFence) return;
    const m = CHAPTER_RE.exec(line);
    if (m) marks.push({ line: i, title: m[1].trim() });
  });

  if (marks.length === 0) {
    return [
      {
        title: fallbackTitle.replace(/\.txt$/i, "").slice(0, 80) || "导入章节",
        content: text,
      },
    ];
  }

  const chapters: SplitChapter[] = [];
  // 首个标题行之前的内容（书名/前言）单独成篇
  if (marks[0].line > 0) {
    const head = lines.slice(0, marks[0].line).join("\n").trim();
    if (head) {
      chapters.push({
        title: `${fallbackTitle.replace(/\.txt$/i, "").slice(0, 60) || "前言"}·前言`,
        content: head,
      });
    }
  }
  // 各章节内容自标题行起，到下一标题行前
  for (let i = 0; i < marks.length; i++) {
    const start = marks[i].line;
    const end = i + 1 < marks.length ? marks[i + 1].line : lines.length;
    const body = lines.slice(start, end).join("\n").trim();
    if (body) chapters.push({ title: marks[i].title, content: body });
  }
  return chapters;
}
