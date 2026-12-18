import type { NoteMeta } from "@/components/workspace/notes-provider";
import { chapterNum } from "./novel";

/** 只发布完整的列表，不能把中途失败的分页当作整本小说。 */
export async function fetchNoteList(
  trash: boolean,
  request: (url: string) => Promise<Response | null>,
): Promise<NoteMeta[] | null> {
  const params = new URLSearchParams(trash ? "trash=1" : "");
  const notes: NoteMeta[] = [];
  for (;;) {
    const res = await request("/api/notes" + (params.size ? "?" + params : ""));
    if (!res?.ok) return null;
    const page = await res.json() as { notes: NoteMeta[]; nextCursor: string | null };
    notes.push(...page.notes);
    if (!page.nextCursor) break;
    if (page.nextCursor <= (params.get("after") ?? "")) return null;
    params.set("after", page.nextCursor);
  }
  return notes.sort((a, b) => {
    if (trash) return (b.deletedAt ?? "").localeCompare(a.deletedAt ?? "");
    return (chapterNum(a.title) ?? Infinity) - (chapterNum(b.title) ?? Infinity)
      || a.title.localeCompare(b.title, "zh-CN")
      || b.updatedAt.localeCompare(a.updatedAt);
  });
}
