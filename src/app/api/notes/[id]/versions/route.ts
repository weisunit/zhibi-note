import { and, desc, eq, isNull } from "drizzle-orm";
import { hasValidSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { notes, noteVersions as versions } from "@/lib/db/schema";
import { UUID_RE } from "@/lib/validation";

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!hasValidSession(request)) return Response.json({}, { status: 401 });
  const { id } = await ctx.params;
  const version = new URL(request.url).searchParams.get("version");
  if (!UUID_RE.test(id) || (version !== null && !UUID_RE.test(version))) {
    return Response.json({}, { status: 400 });
  }
  const rows = await getDb().select({
    id: versions.id, title: versions.title, savedAt: versions.savedAt,
    ...(version ? { contentMd: versions.contentMd } : {}),
  }).from(versions).innerJoin(notes, eq(notes.id, versions.noteId))
    .where(and(eq(notes.id, id), isNull(notes.deletedAt), version ? eq(versions.id, version) : undefined))
    .orderBy(desc(versions.savedAt)).limit(50);
  return Response.json({ versions: rows }, { headers: { "Cache-Control": "private, no-store" } });
}
