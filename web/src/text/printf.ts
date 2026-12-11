// text/printf.ts — 游戏文本的格式化：%d %u %s %c %ld %-14s %02d 等。宽度按全角 2、半角 1 计。
// %d / %u 按原版的 16 位有符号 / 无符号整数显示，%ld / %lu 按 32 位。
export type PrintfArg = number | string | null | undefined;
const widthOf = (s: string) => Array.from(s).reduce((n, ch) => n + (ch.codePointAt(0)! > 127 ? 2 : 1), 0);

export function formatGameText(format: string, args: readonly PrintfArg[]): string {
  let index = 0;
  return format.replace(/%%|%(-?)(0?)(\d*)(?:\.(\d+))?(l?)([cdsuw])/gi,
    (match, left, zero, width, precision, long, kind) => {
      if (match === "%%") return "%";
      const arg = args[index++];
      const n = Number(arg) || 0;
      let value: string;
      switch (kind.toLowerCase()) {
        case "s": {
          value = typeof arg === "string" ? arg : "";
          if (precision !== undefined) {
            let used = 0;
            value = Array.from(value).filter(ch => (used += widthOf(ch)) <= Number(precision)).join("");
          }
          break;
        }
        case "c": value = String.fromCharCode(n & 255); break;
        case "d": value = String(long ? n | 0 : (n << 16) >> 16); break;
        default: value = String(long ? n >>> 0 : n & 65535); break;
      }
      const padding = Math.max(0, Math.min(65535, Number(width) - widthOf(value)));
      if (left) return value + " ".repeat(padding);
      if (zero && value.startsWith("-")) return "-" + "0".repeat(padding) + value.slice(1);
      return (zero ? "0" : " ").repeat(padding) + value;
    });
}
