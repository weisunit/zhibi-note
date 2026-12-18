import type { NoteMeta, NoteFull } from "@/components/workspace/notes-provider";
import { localDayKey } from "./date";
import { countWords } from "./excerpt";
import { memoTags } from "./note-links";

// 全文逐篇进入缓存时，已解析的日记无需再解析一次。
const cache = new WeakMap<NoteMeta, string[]>();
export function tagsOf(memo: NoteMeta) {
  let tags = cache.get(memo);
  if (!tags) {
    tags = memoTags(memo.contentMd ?? "");
    cache.set(memo, tags);
  }
  return tags;
}

export function yearReview(year: number, memos: NoteMeta[], fulls: Record<string, NoteFull>) {
  const months = Array.from({ length: 12 }, () => ({ count: 0, words: 0 }));
  const days = new Map<string, number>();
  const tags = new Map<string, number>();
  let words = 0, missing = 0, unknownWords = 0;
  const entries = memos.filter(m => !m.deletedAt && new Date(m.createdAt).getFullYear() === year)
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
    .map(m => {
      const date = new Date(m.createdAt);
      const day = localDayKey(date);
      const month = date.getMonth();
      const note = fulls[m.id] ?? m;
      if (note.contentMd == null) missing++;
      if (note.contentMd == null && m.wordCount == null) unknownWords++;
      const size = m.wordCount ?? countWords(note.contentMd ?? "");
      months[month].count++;
      months[month].words += size;
      words += size;
      days.set(day, (days.get(day) ?? 0) + 1);
      const labels = tagsOf(note);
      for (const label of labels) tags.set(label, (tags.get(label) ?? 0) + 1);
      return { id: m.id, day, month, labels, excerpt: m.excerpt || m.title || "无文字摘要" };
    });
  let previous = -Infinity, run = 0, longest = 0, peak = "";
  for (const [day, count] of days) {
    // 本地日历键作为 UTC 零点比较，跨夏令时仍相差一个日历日。
    const serial = Date.parse(day) / 86400000;
    run = serial === previous + 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
    previous = serial;
    if (count > (days.get(peak) ?? 0)) peak = day;
  }
  return { year, entries, months, days, words, missing, unknownWords, longest, peak,
    tags: [...tags].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "zh-CN")) };
}

export function reviewMarkdown(r: ReturnType<typeof yearReview>) {
  const lines = ["# " + r.year + " 年度回顾", "",
    [r.entries.length + " 篇", r.days.size + " 天", (r.unknownWords ? "至少 " : "") + r.words + " 字", "最长连续 " + r.longest + " 天"].join(" · ")];
  if (r.peak) lines.push("", "记录最多的一天为 " + r.peak + "，共 " + r.days.get(r.peak) + " 篇。");
  if (r.missing) lines.push("", "尚有 " + r.missing + " 篇未加载全文，标签统计可能不完整。");
  if (r.tags.length) lines.push("", "## 常用标签", "", r.tags.map(([t, c]) => t + "（" + c + " 篇）").join(" · "));
  r.months.forEach((m, index) => {
    if (!m.count) return;
    lines.push("", "## " + (index + 1) + " 月 · " + m.count + " 篇", "");
    for (const item of r.entries.filter(e => e.month === index))
      lines.push("- " + item.day + "　" + item.excerpt.replace(/[<>&]/g, c => "&#" + c.charCodeAt(0) + ";"));
  });
  return lines.join("\n") + "\n";
}
