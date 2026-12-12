// game/calendar.ts — 每月天数（闰年另算）与月份编号标签
export const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;
/** 每刻 20 分钟，72 表示当天已结束，不能作为下一天的起点存档。 */
export const DAY_TICKS = 72;

export function monthLabels(): string[] {
  return DAYS_IN_MONTH.map((_, i) => String(i + 1));
}
