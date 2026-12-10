import { neon } from "@neondatabase/serverless";
import { drizzle as drizzleNeon } from "drizzle-orm/neon-http";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

/**
 * Neon HTTP driver：无状态、serverless 友好（默认，Vercel Postgres 即 Neon 托管）。
 * DATABASE_DRIVER=pg 时走 node-postgres 连接池——任意 Postgres（本地/自托管）可用，
 * 兑现「数据随时带走」：DATABASE_URL 指向普通 PG 即可运行。
 * DATABASE_URL 未配置时抛错，由调用方决定降级行为。
 */
let _db: ReturnType<typeof drizzleNeon<typeof schema>> | null = null;

export function getDb() {
  if (!_db) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    if (process.env.DATABASE_DRIVER === "pg") {
      // 两驱动运行时结果结构一致；静态类型以 neon-http 形状为准
      const pool = new Pool({ connectionString: url });
      _db = drizzlePg(pool, { schema }) as unknown as typeof _db;
    } else {
      _db = drizzleNeon(neon(url), { schema });
    }
  }
  return _db as NonNullable<typeof _db>;
}
