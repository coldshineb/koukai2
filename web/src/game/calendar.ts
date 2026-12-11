// game/calendar.ts — 每月天数（MAIN.EXE DS:a250，闰年另算）与月份编号标签
export const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

export function monthLabels(): string[] {
  return DAYS_IN_MONTH.map((_, i) => String(i + 1));
}
