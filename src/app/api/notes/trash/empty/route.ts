import { NextResponse } from "next/server";
import { isNotNull } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { folders, notes } from "@/lib/db/schema";
import { hasValidSession } from "@/lib/auth";

/** 清空回收站（彻底删除全部笔记与文件夹） */
export async function POST(request: Request) {
  if (!hasValidSession(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const db = getDb();
  const deletedNotes = await db
    .delete(notes)
    .where(isNotNull(notes.deletedAt))
    .returning({ id: notes.id });
  const deletedFolders = await db
    .delete(folders)
    .where(isNotNull(folders.deletedAt))
    .returning({ id: folders.id });

  return NextResponse.json({
    ok: true,
    count: deletedNotes.length + deletedFolders.length,
  });
}
