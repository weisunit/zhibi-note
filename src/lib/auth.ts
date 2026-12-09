import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * 单用户会话：无状态 HMAC 签名令牌（值 = expiry.hmac(expiry)），
 * 免去服务端 session 存储；密码与密钥均来自环境变量。
 */

export const SESSION_COOKIE = "vn_session";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 天

function sign(payload: string): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET is not set");
  return createHmac("sha256", secret).update(payload).digest("hex");
}

/** 签发会话 cookie 值 */
export function createSessionToken(): { value: string; maxAge: number } {
  const payload = String(Date.now() + SESSION_TTL_MS);
  return { value: `${payload}.${sign(payload)}`, maxAge: SESSION_TTL_MS / 1000 };
}

/** 校验会话 cookie 值：签名正确且未过期 */
export function verifySessionToken(value: string | undefined): boolean {
  if (!value) return false;
  const idx = value.lastIndexOf(".");
  if (idx <= 0) return false;
  const payload = value.slice(0, idx);
  const given = Buffer.from(value.slice(idx + 1), "hex");
  const expected = Buffer.from(sign(payload), "hex");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return false;
  }
  const expiry = Number(payload);
  return Number.isFinite(expiry) && expiry > Date.now();
}

/** 恒时比较登录密码：长度不等时不提前 return——用 expected 自身做 dummy
 * 比较（双方长度固定），耗时与输入长度无关，不泄露密码长度时序（P1-7） */
export function verifyPassword(input: unknown): boolean {
  if (typeof input !== "string" || !process.env.NOTE_PASSWORD) return false;
  const given = Buffer.from(input);
  const expected = Buffer.from(process.env.NOTE_PASSWORD);
  const equalLen = given.length === expected.length;
  return timingSafeEqual(equalLen ? given : expected, expected) && equalLen;
}

/** API route 内部二次校验（不依赖 proxy 单层防护） */
export function hasValidSession(request: Request): boolean {
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.match(/(?:^|;\s*)vn_session=([^;]+)/);
  if (!match) return false;
  try {
    return verifySessionToken(decodeURIComponent(match[1]));
  } catch {
    return false;
  }
}

/** 恒时校验机器端点的 Bearer token（backup/cron，P2-4）。
 * 同 verifyPassword 思路：长度不等时用 expected 做 dummy 比较，耗时恒定。 */
export function verifyBearer(
  request: Request,
  secret: string | undefined,
): boolean {
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  const equalLen = given.length === expected.length;
  return timingSafeEqual(equalLen ? given : expected, expected) && equalLen;
}
