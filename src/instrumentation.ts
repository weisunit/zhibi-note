/**
 * Next.js 启动钩子（server 实例创建时执行一次）：
 * 空库自动建表——新用户一键部署后无需任何手动建表步骤（详见 lib/db/bootstrap）。
 * 仅在 Node.js runtime 执行；DATABASE_URL 未配置时静默跳过（本地纯前端开发）。
 * 自托管（Docker）下 DB 可能比应用晚就绪：失败重试 3 次（间隔 1.5s），仍失败不阻塞启动。
 */
const BOOTSTRAP_RETRIES = 3;
const BOOTSTRAP_RETRY_DELAY_MS = 1500;

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (!process.env.DATABASE_URL) return;
  const { ensureSchema } = await import("./lib/db/bootstrap");
  for (let attempt = 1; attempt <= BOOTSTRAP_RETRIES; attempt++) {
    try {
      await ensureSchema();
      return;
    } catch {
      // ensureSchema 内部已记录日志；最后一次失败也不阻塞启动
      if (attempt < BOOTSTRAP_RETRIES) {
        await new Promise((r) => setTimeout(r, BOOTSTRAP_RETRY_DELAY_MS));
      }
    }
  }
}
