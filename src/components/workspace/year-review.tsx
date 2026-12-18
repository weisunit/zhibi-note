"use client";

import { useMemo, useState } from "react";
import { BookOpen, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { downloadBlob } from "@/lib/export";
import { yearReview, reviewMarkdown } from "@/lib/year-review";
import type { NoteMeta, NoteFull } from "./notes-provider";

type Props = { memos: NoteMeta[]; fulls: Record<string, NoteFull>; onDay: (day: string) => void };

export function YearReview(props: Props) {
  const [open, setOpen] = useState(false);
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild><Button variant="outline" size="sm"><BookOpen />年度回顾</Button></DialogTrigger>
    <DialogContent className="max-h-[90dvh] grid-cols-1 overflow-y-auto p-4 sm:max-w-2xl sm:p-6">
      {open && <Review {...props} onDay={day => { setOpen(false); props.onDay(day); }} />}
    </DialogContent>
  </Dialog>;
}

function Review({ memos, fulls, onDay }: Props) {
  const now = new Date().getFullYear();
  const years = [...new Set([now, ...memos.map(m => new Date(m.createdAt).getFullYear())])].sort((a,b) => b-a);
  const [year, setYear] = useState(now);
  const [month, setMonth] = useState<number>();
  const [tag, setTag] = useState<string>();
  const r = useMemo(() => yearReview(year, memos, fulls), [year, memos, fulls]);
  const max = Math.max(1, ...r.months.map(m => m.count));
  const filtered = r.entries.filter(e => (month === undefined || e.month === month) && (!tag || e.labels.includes(tag)));
  return <>
    <DialogHeader>
      <DialogTitle>年度回顾</DialogTitle>
      <DialogDescription>按本地创建日期统计。选择月份或标签，点击摘要回到当天。</DialogDescription>
    </DialogHeader>
    <div className="flex justify-between">
      <select aria-label="回顾年份" className="rounded-md border bg-background px-3" value={year}
        onChange={e => { setYear(Number(e.target.value)); setMonth(undefined); setTag(undefined); }}>
        {years.map(y => <option key={y} value={y}>{y} 年</option>)}
      </select>
      <Button size="sm" variant="outline" disabled={!r.entries.length} onClick={() =>
        downloadBlob(new Blob([reviewMarkdown(r)], { type: "text/markdown;charset=utf-8" }), year + "-年度回顾.md")
      }><Download />导出全年摘要</Button>
    </div>
    {!r.entries.length ? <p className="py-8 text-center text-muted-foreground">这一年还没有日记</p> : <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {Object.entries({ 日记篇数: r.entries.length, 记录天数: r.days.size, 总字数: (r.unknownWords ? "≥" : "") + r.words, 最长连续天数: r.longest })
          .map(([k, v]) => <div key={k} className="rounded-lg bg-muted p-3 text-xs text-muted-foreground">{k}
            <strong className="mt-1 block text-lg text-foreground">{v}</strong></div>)}
      </div>
      <button className="text-left text-sm hover:underline" onClick={() => onDay(r.peak)}>记录最多的一天 · {r.peak}，共 {r.days.get(r.peak)} 篇</button>
      <div className="flex items-end gap-0.5 sm:gap-1">
        {r.months.map((m, i) => <button key={i} disabled={!m.count} aria-pressed={month === i}
          className="min-w-0 flex-1 rounded-md py-1 text-[10px] sm:text-xs hover:bg-muted disabled:opacity-40 aria-pressed:bg-accent"
          title={(i+1) + " 月 · " + m.count + " 篇 · " + (r.unknownWords ? "至少 " : "") + m.words + " 字"}
          onClick={() => setMonth(month === i ? undefined : i)}>
          {m.count || ""}
          <span className="mx-auto my-1 block w-2/3 rounded-sm bg-primary/60" style={{ height: Math.max(2, 72*m.count/max) }} />
          {i + 1}月
        </button>)}
      </div>
      {!!r.missing && <p className="text-xs text-muted-foreground">{r.missing} 篇全文尚未加载，标签统计可能不完整。</p>}
      <div className="flex flex-wrap gap-2">
        {r.tags.slice(0, 16).map(([t, n]) => <button key={t} aria-pressed={tag === t}
          className="max-w-full truncate rounded-full border px-2 py-1 text-xs aria-pressed:bg-primary aria-pressed:text-primary-foreground"
          onClick={() => setTag(tag === t ? undefined : t)}>{t} · {n}</button>)}
      </div>
      <div className="text-sm">{month === undefined ? "全年" : month+1+" 月"} {tag} · {filtered.length} 篇
        {(tag || month !== undefined) && <button className="ml-3 underline" onClick={() => { setTag(undefined); setMonth(undefined); }}>清除筛选</button>}
      </div>
      <div className="max-h-60 divide-y overflow-y-auto">
        {filtered.map(e => <button key={e.id} className="flex w-full gap-3 py-2 text-left text-sm hover:bg-muted" onClick={() => onDay(e.day)}>
          <span className="shrink-0 text-muted-foreground">{e.day.slice(5)}</span><span className="truncate">{e.excerpt}</span>
        </button>)}
      </div>
    </>}
  </>;
}
