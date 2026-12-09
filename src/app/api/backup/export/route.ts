import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { folders, notes } from "@/lib/db/schema";
import { verifyBearer } from "@/lib/auth";

/**
 * 备份导出：GitHub Actions 每日定时拉取全量数据，
 * 生成 Markdown 目录树与图片镜像推送到私有备份仓库。
 * 认证：Authorization: Bearer $BACKUP_TOKEN（Actions 用），兼容 $CRON_SECRET（Vercel Cron 机制）。
 */
export async function GET(request: Request) {
  const secret = process.env.BACKUP_TOKEN ?? process.env.CRON_SECRET;
  if (!verifyBearer(request, secret)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const db = getDb();
  const allFolders = await db.select().from(folders).orderBy(folders.createdAt);
  const allNotes = await db.select().from(notes).orderBy(notes.createdAt);

  return NextResponse.json({
    exportedAt: new Date().toISOString(),
    folders: allFolders,
    notes: allNotes,
  });
}
