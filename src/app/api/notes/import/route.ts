import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { notes } from "@/lib/db/schema";
import { hasValidSession } from "@/lib/auth";
import { UUID_RE, folderRefExists } from "@/lib/validation";
import { countWords } from "@/lib/excerpt";

const MAX_SIZE = 2 * 1024 * 1024; // 2MB 文本上限

/** 导入 Markdown 文件为笔记（title 取文件名，可放入指定文件夹） */
export async function POST(request: Request) {
  if (!hasValidSession(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const body = (await request.json().catch(() => null)) as {
    filename?: string;
    content?: string;
    folderId?: string;
  } | null;

  const filename = body?.filename?.trim();
  const content = body?.content ?? "";
  if (!filename) {
    return NextResponse.json({ error: "缺少文件名" }, { status: 400 });
  }
  if (!/\.(md|markdown)$/i.test(filename)) {
    return NextResponse.json(
      { error: "仅支持 .md / .markdown 文件" },
      { status: 400 },
    );
  }
  if (content.length > MAX_SIZE) {
    return NextResponse.json(
      { error: "文件内容超过 2MB 上限" },
      { status: 400 },
    );
  }
  if (body?.folderId) {
    if (!UUID_RE.test(body.folderId))
      return NextResponse.json({ error: "invalid folderId" }, { status: 400 });
    if (!(await folderRefExists(body.folderId)))
      return NextResponse.json({ error: "folder not found" }, { status: 400 });
  }

  // 标题 = 文件名去掉扩展名
  const title = filename.replace(/\.(md|markdown)$/i, "").slice(0, 200);

  const [created] = await getDb()
    .insert(notes)
    .values({
      title,
      contentMd: content,
      wordCount: countWords(content),
      ...(body?.folderId ? { folderId: body.folderId } : {}),
    })
    .returning();

  return NextResponse.json({ note: created }, { status: 201 });
}
