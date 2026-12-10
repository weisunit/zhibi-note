// next build 之后的条件建表推送（drizzle-kit push --force 的包装）：
// - Vercel 零配置部署：构建期有 DATABASE_URL → 正常推送（部署即建表）
// - Docker 构建：无 DATABASE_URL → 跳过（运行时 instrumentation 自动建表兜底）
// - 本地 dev 场景（无 DATABASE_URL）：跳过，避免误连/报错
import { spawnSync } from "node:child_process";

if (process.env.DOCKER_BUILD === "1" || !process.env.DATABASE_URL) {
  console.log(
    "[db-push] 跳过 drizzle-kit push（构建期无 DATABASE_URL 或 DOCKER_BUILD）——运行时由 instrumentation 自动建表",
  );
  process.exit(0);
}

const result = spawnSync("pnpm", ["exec", "drizzle-kit", "push", "--force"], {
  stdio: "inherit",
});
process.exit(result.status ?? 1);
