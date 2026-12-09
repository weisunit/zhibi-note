import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq, gt, isNull, or } from "drizzle-orm";
import { PenLine } from "lucide-react";
import { getDb } from "@/lib/db";
import { notes } from "@/lib/db/schema";
import { MarkdownView } from "@/components/markdown-view";

/** 阻塞路由：notFound 需要正确的 404 状态码，不做静态壳 */
export const instant = false;

type Props = { params: Promise<{ slug: string }> };

async function fetchNote(slug: string) {
  const [note] = await getDb()
    .select({
      title: notes.title,
      contentMd: notes.contentMd,
      updatedAt: notes.updatedAt,
    })
    .from(notes)
    .where(
      and(
        eq(notes.slug, slug),
        eq(notes.isPublic, true),
        isNull(notes.deletedAt),
        or(isNull(notes.shareExpiresAt), gt(notes.shareExpiresAt, new Date())),
      ),
    )
    .limit(1);
  return note ?? null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const note = await fetchNote(slug);
  if (!note) return { title: "笔记不存在或未公开" };
  const desc =
    note.contentMd
      .replace(/[#*`>\-\[\]!\n]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 80) || "来自执笔的分享";
  return {
    title: note.title || "未命名笔记",
    description: desc,
  };
}

export default async function PublicNotePage({ params }: Props) {
  const { slug } = await params;
  const note = await fetchNote(slug);
  if (!note) notFound();

  const title = note.title.trim() || "未命名笔记";

  return (
    <main className="min-h-dvh bg-background">
      <article className="mx-auto max-w-3xl px-6 py-14">
        <header className="mb-10 border-b border-border pb-6">
          <h1 className="text-3xl font-semibold tracking-tight text-foreground">
            {title}
          </h1>
          <div className="mt-3 flex items-center justify-between gap-4">
            <p className="text-xs text-muted-foreground">
              发布于{" "}
              {note.updatedAt.toLocaleDateString("zh-CN", {
                year: "numeric",
                month: "long",
                day: "numeric",
              })}
            </p>
            <Link
              href="/"
              className="flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              <PenLine className="size-3.5" />
              执笔
            </Link>
          </div>
        </header>
        <MarkdownView content={note.contentMd} />
      </article>
    </main>
  );
}
