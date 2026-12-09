import { NextResponse } from "next/server";
import { SESSION_COOKIE, createSessionToken, verifyPassword } from "@/lib/auth";

/** 进程内登录失败计数 + 指数退避：失败越多响应越慢（P1-7）。
 * 已知局限：Vercel serverless 实例不共享内存，计数只在同一实例有效；
 * 跨实例限速需外部存储（Upstash/DB），单用户个人应用不值得引入——
 * 此处至少让同一实例上的连续爆破被显著拖慢，配合 HttpOnly cookie 已够用。 */
const loginFailures = new Map<string, { count: number; last: number }>();
const WINDOW_MS = 10 * 60 * 1000; // 10 分钟无失败即清零
const MAX_DELAY_MS = 8000;
const MAX_TRACKED_IPS = 1000; // 防计数 Map 无界增长

function clientIp(request: Request): string {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown"
  );
}

function failDelay(ip: string): number {
  const rec = loginFailures.get(ip);
  if (!rec || Date.now() - rec.last > WINDOW_MS) return 0;
  return Math.min(MAX_DELAY_MS, 2 ** Math.min(rec.count, 5) * 250);
}

function recordFailure(ip: string) {
  const now = Date.now();
  const rec = loginFailures.get(ip);
  if (loginFailures.size > MAX_TRACKED_IPS) loginFailures.clear();
  if (!rec || now - rec.last > WINDOW_MS) {
    loginFailures.set(ip, { count: 1, last: now });
  } else {
    loginFailures.set(ip, { count: rec.count + 1, last: now });
  }
}

/** 登录：校验密码，签发 HttpOnly 会话 cookie */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    password?: string;
  } | null;
  const ip = clientIp(request);

  // 退避延迟放在校验之前：连续失败期间每次请求都被拖慢
  const delay = failDelay(ip);
  if (delay > 0) await new Promise((r) => setTimeout(r, delay));

  if (!verifyPassword(body?.password)) {
    recordFailure(ip);
    return NextResponse.json({ error: "密码不正确" }, { status: 401 });
  }
  loginFailures.delete(ip);

  const { value, maxAge } = createSessionToken();
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, value, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge,
  });
  return res;
}
