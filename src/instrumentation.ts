/**
 * Next.js 启动钩子（server 实例创建时执行一次）：
 * 空库自动建表——新用户一键部署后无需任何手动建表步骤（详见 lib/db/bootstrap）。
 * 仅在 Node.js runtime 执行；DATABASE_URL 未配置时静默跳过（本地纯前端开发）。
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (!process.env.DATABASE_URL) return;
  try {
    const { ensureSchema } = await import("./lib/db/bootstrap");
    await ensureSchema();
  } catch {
    // ensureSchema 内部已记录日志；启动不因建表失败而阻塞
  }
}
