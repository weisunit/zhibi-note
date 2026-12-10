import { NextResponse, type NextRequest } from "next/server";
import { and, eq, gt, isNull, or } from "drizzle-orm";
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";
import { notes } from "@/lib/db/schema";

/**
 * 路由保护：除公开路径（登录页 / 公开分享页 / 登录接口）外全部要求会话。
 * 注意：这只拦路由入口，API route 内部仍需自行校验（纵深防御）。
 */

// 页面公开路径用前缀；机器调用端点精确匹配（不放行同前缀的其他路径，P2-8），
// route 内部各自以 CRON_SECRET/BACKUP_TOKEN 校验
const PUBLIC_PREFIXES = ["/login", "/p/"];
const PUBLIC_EXACT = ["/api/auth", "/api/backup/export", "/api/cron/cleanup"];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (
    PUBLIC_PREFIXES.some((p) => pathname.startsWith(p)) ||
    PUBLIC_EXACT.includes(pathname)
  ) {
    // 公开分享：无效/未公开的 slug 在此直接 404（notFound 无法改写流式状态码）
    if (pathname.startsWith("/p/")) {
      const slug = pathname.slice(3);
      if (!slug || !/^[23456789abcdefghijkmnpqrstuvwxyz]{12}$/.test(slug)) {
        return new NextResponse(null, { status: 404 });
      }
      return checkSlugExists(slug);
    }
    return NextResponse.next();
  }

  if (verifySessionToken(request.cookies.get(SESSION_COOKIE)?.value)) {
    return NextResponse.next();
  }

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const loginUrl = new URL("/login", request.url);
  loginUrl.searchParams.set("from", pathname);
  return NextResponse.redirect(loginUrl);
}

/** 校验分享 slug 对应的笔记存在且公开。
 * 驱动跟随 DATABASE_DRIVER：默认 Neon（serverless）；=pg 时任意 Postgres
 * （此前硬编码 Neon，自托管 pg 模式下公开分享页会全部 404）。 */
async function checkSlugExists(slug: string): Promise<NextResponse> {
  const url = process.env.DATABASE_URL;
  if (!url) return NextResponse.next();

  if (process.env.DATABASE_DRIVER === "pg") {
    const { Pool } = await import("pg");
    const pool = new Pool({ connectionString: url });
    try {
      const res = await pool.query(
        "SELECT 1 FROM notes WHERE slug = $1 AND is_public = true AND deleted_at IS NULL AND (share_expires_at IS NULL OR share_expires_at > now()) LIMIT 1",
        [slug],
      );
      if (res.rows.length === 0) {
        return NextResponse.json({ error: "not found" }, { status: 404 });
      }
      return NextResponse.next();
    } finally {
      await pool.end();
    }
  }

  const db = drizzle(neon(url), { schema: { notes } });
  const [row] = await db
    .select({ id: notes.id })
    .from(notes)
    .where(
      and(
        eq(notes.slug, slug),
        eq(notes.isPublic, true),
        isNull(notes.deletedAt),
        // 分享有效期：null 永久，或未过期
        or(
          isNull(notes.shareExpiresAt),
          gt(notes.shareExpiresAt, new Date()),
        ),
      ),
    )
    .limit(1);

  if (!row) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  return NextResponse.next();
}

export const config = {
  // 排除静态资源与 PWA 资源（manifest/SW 需未登录上下文可用）
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|manifest\\.webmanifest|sw\\.js|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt)$).*)",
  ],
};
