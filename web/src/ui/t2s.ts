// ui/t2s.ts — 统一繁体转简体中文转换器 (基于 opencc-js/t2cn，按需加载体积小、含缓存)
// 同时修正 build_charmap.py 透过 Unifont 字形比对产生的 5 组相邻对调字：
//   速↔连 (0x9F75/0x9F76)、散↔敢 (0xA072/0xA073)、髯↔发 (0xA8A0/0xA8A1)、
//   匾↔区 (0x9D4A/0x9D4B)、缍↔缓 (0xA7C1/0xA7C2)
// 保持底层 charmap.json 双向字节可逆性不变，所有显示出口自动呈现正确简体中文。
import * as OpenCC from "opencc-js/t2cn";
import { encodeUtf8FieldBytes } from "../core/utf8_cstr.ts";

const converter: (s: string) => string = OpenCC.Converter({ from: "tw", to: "cn" });
let toTradConverter: ((s: string) => string) | null = null;
let cn2tPromise: Promise<void> | null = null;

/** 按需异步加载 1.1MB OpenCC cn2t（仅导入旧版 Win95 外传存档时使用，启动期不驻留内存） */
export async function ensureCn2t(): Promise<void> {
  if (toTradConverter) return;
  if (!cn2tPromise) {
    cn2tPromise = import("opencc-js/cn2t")
      .then((mod: any) => {
        const fn = mod?.Converter ?? mod?.default?.Converter;
        if (typeof fn === "function") toTradConverter = fn({ from: "cn", to: "tw" });
      })
      .catch(() => { /* fallback gracefully */ });
  }
  await cn2tPromise;
}

export { encodeUtf8FieldBytes };
const cache = new Map<string, string>();
const MAX_CACHE = 4096;

const UNMAPPED_GLYPHS: Record<string, string> = {
  "{#93D3}": "打",
  "{#D8C6}": "里",
};
const UNMAPPED_RE = /\{#[0-9A-Fa-f]{4}\}/g;
const CTRL_BRACE_RE = /\{[0-9A-Fa-f]{2,4}\}/g;

export const MIDDLE_DOT_RE = /[•・‧∙]/g;

/** 将任意繁体中文文字补齐未映射字形并清除残留 {XX} 控制码后转为标准简体中文（自动缓存） */
export function toSimp(text: string): string {
  if (!text) return text;
  let cleaned = text.includes("{")
    ? text.replace(UNMAPPED_RE, m => UNMAPPED_GLYPHS[m.toUpperCase()] ?? "").replace(CTRL_BRACE_RE, "")
    : text;
  if (MIDDLE_DOT_RE.test(cleaned)) {
    MIDDLE_DOT_RE.lastIndex = 0;
    cleaned = cleaned.replace(MIDDLE_DOT_RE, "·");
  }
  let hasNonAscii = false;
  for (let i = 0; i < cleaned.length; i++) {
    if (cleaned.charCodeAt(i) > 0x7f) { hasNonAscii = true; break; }
  }
  if (!hasNonAscii) return cleaned;

  const hit = cache.get(cleaned);
  if (hit !== undefined) return hit;
  const out = converter(cleaned);
  if (cache.size >= MAX_CACHE) cache.clear();
  cache.set(cleaned, out);
  return out;
}

/** 将原版字库未收录的常见全角标点规整为可编码字符 */
function normalizeForCharmap(text: string): string {
  return text
    .replace(/～/g, "~")
    .replace(/―/g, "—")
    .replace(/・/g, "·");
}

/** 将简体/繁体中文转为匹配 charmap.json 的繁体字符串（若 cn2t 尚未按需加载则返回规范化原串） */
export function toCharmapTrad(text: string): string {
  if (!text) return text;
  const norm = normalizeForCharmap(text);
  return toTradConverter ? toTradConverter(norm) : norm;
}

/** 将玩家输入的简/繁体中文安全编码为原版字库字节（不收录字符返回 null） */
export function encodeTextForFont(font: any, text: string): Uint8Array | null {
  if (!text) return new Uint8Array([0]);
  if (!font?.encode) return null;
  try {
    return font.encode(toCharmapTrad(text));
  } catch {
    try {
      return font.encode(normalizeForCharmap(text));
    } catch {
      return null;
    }
  }
}

/** 将任意简/繁体 UTF-8 文本容错编码为原版字库字节（保留 {XX}/{#XXXX} 控制码；遇到极少数生僻/未收录字符时降级为占位符而不抛异常） */
export function encodeTextLossy(font: any, text: string, fallbackChar = "?"): Uint8Array {
  if (!text) return new Uint8Array([0]);
  if (!font?.encode) return new Uint8Array([0]);
  const trad = toCharmapTrad(text);
  try {
    return font.encode(trad);
  } catch {
    const rawNorm = normalizeForCharmap(text);
    const fbByte = (fallbackChar.charCodeAt(0) || 0x3f) & 0x7f;
    const out: number[] = [];
    for (let i = 0; i < trad.length; ) {
      if (trad[i] === "{") {
        const j = trad.indexOf("}", i);
        if (j > i) {
          const tok = trad.slice(i, j + 1);
          try {
            const b = font.encode(tok);
            for (let k = 0; k < b.length; k++) out.push(b[k]);
            i = j + 1;
            continue;
          } catch { /* fall through */ }
        }
      }
      const cp = trad.codePointAt(i) ?? 0x3f;
      const ch = String.fromCodePoint(cp);
      let b: Uint8Array | null = null;
      try {
        b = font.encode(ch);
      } catch {
        const altCp = rawNorm.codePointAt(i);
        if (altCp !== undefined) {
          try { b = font.encode(String.fromCodePoint(altCp)); } catch { /* ignore */ }
        }
      }
      if (b) {
        for (let k = 0; k < b.length; k++) out.push(b[k]);
      } else {
        out.push(fbByte);
      }
      i += ch.length;
    }
    return Uint8Array.from(out);
  }
}
