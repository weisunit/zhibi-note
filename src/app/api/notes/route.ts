import { noteRefs } from "@/lib/note-links";
import { storyKind } from "@/lib/story";
import { NextResponse } from "next/server";
import { and, asc, eq, gt, isNotNull, isNull, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { notes } from "@/lib/db/schema";
import { hasValidSession } from "@/lib/auth";
import { countWords, excerptOf } from "@/lib/excerpt";
import { UUID_RE, folderRefExists } from "@/lib/validation";

/**
 * 笔记列表（元数据 + 200 字摘要），按不可变 UUID 分页，客户端汇总排序；?trash=1 查回收站。
 * 不返回全文 —— 编辑器/导出按需取 GET /api/notes/[id]，首屏载荷降 90%+。
 */
export async function GET(request: Request) {
  if (!hasValidSession(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const params = new URL(request.url).searchParams;
  const inTrash = params.get("trash") === "1";
  const after = params.get("after");
  if (after !== null && !UUID_RE.test(after)) {
    return NextResponse.json({ error: "invalid cursor" }, { status: 400 });
  }
  const pageSize = 500;

  const rows = await getDb()
    .select({
      id: notes.id,
      folderId: notes.folderId,
      title: notes.title,
      wordCount: notes.wordCount,
      // 仅对可能含有链接的正文做语法分析。客户端只接收目标，不接收原文。
      linkSource: sql<string | null>`case when strpos(${notes.contentMd}, '#note-') > 0
        or strpos(${notes.contentMd}, '[[') > 0 or strpos(${notes.contentMd}, ${"[\\["}) > 0
        then ${notes.contentMd} end`,
      excerptRaw: sql<string>`left(${notes.contentMd}, 200)`,
      isPublic: notes.isPublic,
      slug: notes.slug,
      shareExpiresAt: notes.shareExpiresAt,
      createdAt: notes.createdAt,
      updatedAt: notes.updatedAt,
      deletedAt: notes.deletedAt,
    })
    .from(notes)
    .where(and(
      inTrash ? isNotNull(notes.deletedAt) : isNull(notes.deletedAt),
      after ? gt(notes.id, after) : undefined,
    ))
    .orderBy(asc(notes.id))
    .limit(pageSize + 1);

  return NextResponse.json({
    nextCursor: rows.length > pageSize ? rows[pageSize - 1].id : null,
    notes: rows.slice(0, pageSize).map(({ excerptRaw, linkSource, ...rest }) => ({
      refs: linkSource ? noteRefs(linkSource) : undefined,
      storyKind: storyKind(excerptRaw ?? ""),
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
    id?: string;
    title?: string;
    contentMd?: string;
    folderId?: string;
  } | null;

  if (body?.id !== undefined && !UUID_RE.test(body.id)) {
    return NextResponse.json({ error: "invalid id" }, { status: 400 });
  }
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
      id: body?.id,
      title: body?.title ?? "",
      contentMd: body?.contentMd ?? "",
      wordCount: countWords(body?.contentMd ?? ""),
      ...(body?.folderId ? { folderId: body.folderId } : {}),
    })
    .onConflictDoNothing({ target: notes.id })
    .returning();
  if (!created && body?.id) {
    const [current] = await getDb().select().from(notes).where(and(eq(notes.id, body.id), isNull(notes.deletedAt)));
    if (!current) return NextResponse.json({}, { status: 404 });
    return NextResponse.json({ current }, { status: 409 });
  }

  return NextResponse.json({ note: created }, { status: 201 });
}
