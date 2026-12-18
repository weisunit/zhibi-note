/**
 * 日期口径唯一实现：本地日界（按使用者时区，不用 UTC）。
 * UTC 日界比北京早 8 小时——凌晨写作会记到「前一天」，分组/连续天数全部错位。
 * stats.ts（今日字数快照）与 memo-panel（日记分组/月历/热力图）共用此实现。
 */
export function localDayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function todayKey(): string {
  return localDayKey(new Date());
}

export function formatRelative(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return "刚刚";
  if (min < 60) return `${min} 分钟前`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} 小时前`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day} 天前`;
  return new Date(iso).toLocaleDateString("zh-CN", {
    month: "short",
    day: "numeric",
  });
}
