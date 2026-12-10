// ui/text_util.ts — 控制码清理、文字截取、繁转简与字体常数
// 过滤 console.js 的 ESC 控制串行并做简繁转换。
import { isPureUtf8FrameBytes } from "./utf8_cstr.ts";
import { cprintf, type PrintfArg } from "./printf.ts";
import { MIDDLE_DOT_RE, toSimp } from "./t2s.ts";
export { toSimp };
export const UI_FONT = '"Microsoft YaHei UI", "PingFang SC", "Noto Sans SC", "Segoe UI", sans-serif';
export const MONO_FONT = '"Cascadia Mono", "Consolas", "Microsoft YaHei UI", monospace';

export function stripEscBytes(bytes: Uint8Array): Uint8Array {
  const out: number[] = [];
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    if (b === 0) break;
    if (b === 0x1b) {
      const cmd = bytes[i + 1];
      if (cmd === 0x3d) i += 4; // ESC = y x
      else if (cmd === 0x43 || cmd === 0x42 || cmd === 0x4d || cmd === 0x52 || cmd === 0x46) i += 3; // ESC C/B/M/R/F n
      else if (cmd === 0x57) i += 2; // ESC W
      else i += 2;
      continue;
    }
    if (b >= 0x20 || b === 0x0a) out.push(b);
    i++;
  }
  return Uint8Array.from(out);
}

const cleanDecoded = (codec: any, bytes: number[] | Uint8Array): string => {
  const raw = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
  const s = codec.decode(raw).replace(/\{[0-9A-F]{2}\}/g, "").replace(/\uE2BE/g, "十").trim();
  return isPureUtf8FrameBytes(raw) ? s.replace(MIDDLE_DOT_RE, "·") : toSimp(s);
};

export function decodeCleanCstr(codec: any, bytes: Uint8Array): string {
  if (!codec || !bytes) return "";
  return cleanDecoded(codec, stripEscBytes(bytes));
}

export function createEscStripper(onByte: (b: number) => void) {
  let esc = 0;
  return (ch: number) => {
    ch &= 0xff;
    if (esc === 1) {
      if (ch === 0x3d) { esc = 3; return; } // skip 2 more bytes (y, x)
      if (ch === 0x43 || ch === 0x42 || ch === 0x4d || ch === 0x52 || ch === 0x46) { esc = 2; return; } // skip 1 more byte (n)
      esc = 0; // ESC W or unknown 2-byte
      return;
    }
    if (esc === 3) { esc = 2; return; }
    if (esc === 2) { esc = 0; return; }
    if (ch === 0x1b) { esc = 1; return; }
    if (ch >= 0x20 || ch === 0x0a) onByte(ch);
  };
}

/**
 * 一段由多个原版格式串依次拼成的文本 → 现代界面直接显示的字符串。
 * build 里每次 emit(fmt, args) 等价于原版一次 printf / message，全部输出拼接后再统一解码、去控制码、繁转简。
 */
export function composeCstrText(
  codec: any,
  build: (emit: (fmt: ArrayLike<number>, args?: PrintfArg[]) => void, puts: (bytes: ArrayLike<number>) => void) => void,
): string {
  const raw: number[] = [];
  const put = createEscStripper(b => raw.push(b));
  build(
    (fmt, args = []) => cprintf(fmt, args, put),
    bytes => { for (let i = 0; i < bytes.length && bytes[i]; i++) put(bytes[i]); },
  );
  return codec ? cleanDecoded(codec, raw) : "";
}

/**
 * 原版格式串（MAIN.EXE printf 语法）+ 参数 → 现代界面直接显示的字符串：
 * 展开 %d %s %c %ld %-14s 等，去掉 ESC 颜色/定位控制码，繁转简。
 * 结果与旧版「截取 DOS 文字主控台 putc 输出」逐字一致（text_format_tests 验证；主控台已移除，旧版见 legacy 分支）。
 */
export function formatCstrText(codec: any, fmt: ArrayLike<number>, args: PrintfArg[] = []): string {
  return composeCstrText(codec, emit => emit(fmt, args));
}

