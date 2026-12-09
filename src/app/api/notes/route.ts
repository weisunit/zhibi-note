import { NextResponse } from "next/server";
import { asc, desc, isNotNull, isNull, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { notes } from "@/lib/db/schema";
import { hasValidSession } from "@/lib/auth";
import { countWords, excerptOf } from "@/lib/excerpt";
import { UUID_RE, folderRefExists } from "@/lib/validation";

/**
 * 笔记列表（元数据 + 200 字摘要），按更新时间倒序；?trash=1 查回收站。
 * 不返回全文 —— 编辑器/导出按需取 GET /api/notes/[id]，首屏载荷降 90%+。
 */
export async function GET(request: Request) {
  if (!hasValidSession(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const inTrash =
    new URL(request.url).searchParams.get("trash") === "1";

  const rows = await getDb()
    .select({
      id: notes.id,
      folderId: notes.folderId,
      title: notes.title,
      excerptRaw: sql<string>`left(${notes.contentMd}, 200)`,
      isPublic: notes.isPublic,
      slug: notes.slug,
      shareExpiresAt: notes.shareExpiresAt,
      createdAt: notes.createdAt,
      updatedAt: notes.updatedAt,
      deletedAt: notes.deletedAt,
    })
    .from(notes)
    .where(inTrash ? isNotNull(notes.deletedAt) : isNull(notes.deletedAt))
    // 活跃列表排序：章节序优先（第N章按数值——第2章/第10章不再字典序错乱，
    // 口径与 lib/novel.ts chapterNum 的 ^第\d+章 一致，P1-14），其余按标题升序；
    // 回收站按删除时间倒序
    .orderBy(
      ...(inTrash
        ? [desc(notes.deletedAt)]
        : [
            sql`CASE WHEN ${notes.title} ~ '^第[0-9]+章' THEN CAST(substring(${notes.title} from '第([0-9]+)章') AS numeric) END ASC NULLS LAST`,
            asc(notes.title),
            desc(notes.updatedAt),
          ]),
    )
    .limit(500);

  return NextResponse.json({
    notes: rows.map(({ excerptRaw, ...rest }) => ({
      ...rest,
      excerpt: excerptOf(excerptRaw ?? ""),
    })),
  });
}

/** 新建笔记 */
export async function POST(request: Request) {
  if (!hasValidSession(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const body = (await request.json().catch(() => null)) as {
    title?: string;
    contentMd?: string;
    folderId?: string;
  } | null;

  if (body?.folderId) {
    if (!UUID_RE.test(body.folderId))
      return NextResponse.json({ error: "invalid folderId" }, { status: 400 });
    // 存在性校验：不存在的 UUID 落库 FK 违规 500（P1-9）
    if (!(await folderRefExists(body.folderId)))
      return NextResponse.json({ error: "folder not found" }, { status: 400 });
  }
  // 长度上限：与导入接口同口径（标题 200 字 / 正文 2MB，P2-6）
  if (body?.title && body.title.length > 200) {
    return NextResponse.json({ error: "标题不能超过 200 字" }, { status: 400 });
  }
  if (body?.contentMd && body.contentMd.length > 2 * 1024 * 1024) {
    return NextResponse.json({ error: "正文超过 2MB 上限" }, { status: 400 });
  }

  const [created] = await getDb()
    .insert(notes)
    .values({
      title: body?.title ?? "",
      contentMd: body?.contentMd ?? "",
      wordCount: countWords(body?.contentMd ?? ""),
      ...(body?.folderId ? { folderId: body.folderId } : {}),
    })
    .returning();

  return NextResponse.json({ note: created }, { status: 201 });
}
