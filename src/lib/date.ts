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
