import { NextResponse } from "next/server";
import { and, lt, isNotNull } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { folders, notes } from "@/lib/db/schema";
import { verifyBearer } from "@/lib/auth";

const RETAIN_DAYS = 30;

/** 清理逻辑：删除回收站中超过 30 天的内容（GET 与 POST 共用） */
async function runCleanup(): Promise<{ ok: boolean; notes: number; folders: number }> {
  const cutoff = new Date(Date.now() - RETAIN_DAYS * 86400000);
  const db = getDb();

  const deletedNotes = await db
    .delete(notes)
    .where(and(isNotNull(notes.deletedAt), lt(notes.deletedAt, cutoff)))
    .returning({ id: notes.id });
  const deletedFolders = await db
    .delete(folders)
    .where(and(isNotNull(folders.deletedAt), lt(folders.deletedAt, cutoff)))
    .returning({ id: folders.id });

  return {
    ok: true,
    notes: deletedNotes.length,
    folders: deletedFolders.length,
  };
}

/** Vercel Cron 发 GET；保留 POST 兼容手动触发 */
export async function GET(request: Request) {
  if (!verifyBearer(request, process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  return NextResponse.json(await runCleanup());
}

export async function POST(request: Request) {
  if (!verifyBearer(request, process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  return NextResponse.json(await runCleanup());
}
