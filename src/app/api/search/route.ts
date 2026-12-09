import { NextResponse } from "next/server";
import { and, desc, ilike, isNull, or, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { notes } from "@/lib/db/schema";
import { hasValidSession } from "@/lib/auth";
import { excerptOf } from "@/lib/excerpt";

/**
 * ⌘K 全文搜索：服务端 ILIKE（标题 + 正文），返回前 12 条命中。
 * 列表已瘦身不携带全文，全文搜索由本接口承担。
 */
export async function GET(request: Request) {
  if (!hasValidSession(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const q = (new URL(request.url).searchParams.get("q") ?? "")
    .trim()
    .slice(0, 100);
  if (!q) {
    return NextResponse.json({ results: [] });
  }

  // 转义 ILIKE 通配符，避免 %/_ 被当模式
  const pattern = `%${q.replace(/([%_\\])/g, "\\$1")}%`;
  const rows = await getDb()
    .select({
      id: notes.id,
      folderId: notes.folderId,
      title: notes.title,
      excerptRaw: sql<string>`left(${notes.contentMd}, 200)`,
      updatedAt: notes.updatedAt,
    })
    .from(notes)
    .where(
      and(
        isNull(notes.deletedAt),
        or(ilike(notes.title, pattern), ilike(notes.contentMd, pattern)),
      ),
    )
    .orderBy(desc(notes.updatedAt))
    .limit(12);

  return NextResponse.json({
    results: rows.map(({ excerptRaw, ...rest }) => ({
      ...rest,
      title: rest.title.trim() || "无标题",
      excerpt: excerptOf(excerptRaw ?? ""),
    })),
  });
}
