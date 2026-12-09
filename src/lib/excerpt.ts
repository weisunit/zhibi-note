/** Markdown 摘要：去语法符号、压空白、截断（客户端与服务端共用） */
export function excerptOf(md: string): string {
  return md
    .replace(/[#*`>\-\[\]!\n]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

/** 空白剔除集：显式含全角空格 \u3000 与零宽空格 \u200b，
 * 与 SQL 端 '[[:space:]\u3000\u200b]' 对齐（\s 依赖 locale 的部分不再漂移，P1-16） */
const WORD_STRIP = /[\s\u3000\u200b]/g;

/**
 * 字数统计口径：剔除空白后的字符数，按 code point 计数（emoji 算 1 个字，
 * 对齐 PG length() 的字符语义）。展示级工程近似，与 SQL 聚合保持同口径。
 */
export function countWords(md: string): number {
  return [...md.replace(WORD_STRIP, "")].length;
}
