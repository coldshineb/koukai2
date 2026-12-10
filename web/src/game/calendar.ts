// MAIN.EXE DS:a250 (闰年另算) and DS:8af0 (legacy padded ASCII month labels).
export const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

export function legacyMonthLabels(): Uint8Array[] {
  const ascii = new TextEncoder();
  return DAYS_IN_MONTH.map((_, i) => ascii.encode(String(i + 1).padStart(3, " ") + "\0"));
}
