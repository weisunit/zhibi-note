import { createHmac } from "node:crypto";
import { describe, expect, it, beforeAll } from "vitest";
import {
  createSessionToken,
  verifySessionToken,
  verifyPassword,
  hasValidSession,
} from "./auth";

beforeAll(() => {
  process.env.AUTH_SECRET = "test-secret";
  process.env.NOTE_PASSWORD = "correct-horse";
});

describe("session token", () => {
  it("签发的令牌可通过校验", () => {
    const { value } = createSessionToken();
    expect(verifySessionToken(value)).toBe(true);
  });

  it("篡改载荷后校验失败", () => {
    const { value } = createSessionToken();
    const [payload, sig] = value.split(".");
    const tampered = `${Number(payload) + 1}.${sig}`;
    expect(verifySessionToken(tampered)).toBe(false);
  });

  it("换签名密钥后旧令牌失效", () => {
    const { value } = createSessionToken();
    process.env.AUTH_SECRET = "another-secret";
    expect(verifySessionToken(value)).toBe(false);
  });

  it("过期令牌校验失败", () => {
    // 手工构造已过期的载荷与正确签名
    const expiredPayload = String(Date.now() - 1000);
    const sig = createHmac("sha256", "test-secret")
      .update(expiredPayload)
      .digest("hex");
    expect(verifySessionToken(`${expiredPayload}.${sig}`)).toBe(false);
  });

  it("非法输入返回 false 而不是抛错", () => {
    expect(verifySessionToken(undefined)).toBe(false);
    expect(verifySessionToken("")).toBe(false);
    expect(verifySessionToken("garbage")).toBe(false);
    expect(verifySessionToken("a.b.c.d")).toBe(false);
  });
});

describe("verifyPassword", () => {
  it("正确密码通过、错误密码拒绝", () => {
    expect(verifyPassword("correct-horse")).toBe(true);
    expect(verifyPassword("wrong")).toBe(false);
    expect(verifyPassword(undefined)).toBe(false);
    expect(verifyPassword(123)).toBe(false);
  });

  it("长度不等的输入也被恒时路径处理（不抛错、恒拒绝）", () => {
    // P1-7：长度不等走 expected 做 dummy 比较，行为仍是拒绝
    expect(verifyPassword("a")).toBe(false);
    expect(verifyPassword("correct-horse-but-longer")).toBe(false);
    expect(verifyPassword("")).toBe(false);
  });
});

describe("hasValidSession", () => {
  it("从 cookie 头解析并校验会话", () => {
    const { value } = createSessionToken();
    const req = new Request("http://x/api/notes", {
      headers: { cookie: `other=1; vn_session=${value}` },
    });
    expect(hasValidSession(req)).toBe(true);

    const bad = new Request("http://x/api/notes", {
      headers: { cookie: `vn_session=forged.value` },
    });
    expect(hasValidSession(bad)).toBe(false);

    const none = new Request("http://x/api/notes");
    expect(hasValidSession(none)).toBe(false);
  });
});
