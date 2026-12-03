// ui/t2s.ts — 统一繁体转简体中文转换器 (基于 opencc-js/t2cn，按需加载体积小、含缓存)
// 同时修正 build_charmap.py 透过 Unifont 字形比对产生的 5 组相邻对调字：
//   速↔连 (0x9F75/0x9F76)、散↔敢 (0xA072/0xA073)、髯↔发 (0xA8A0/0xA8A1)、
//   匾↔区 (0x9D4A/0x9D4B)、缍↔缓 (0xA7C1/0xA7C2)
// 保持底层 charmap.json 双向字节可逆性不变，所有显示出口自动呈现正确简体中文。
import * as OpenCC from "opencc-js/t2cn";
import * as OpenCC_CN2T from "opencc-js/cn2t";

const converter: (s: string) => string = OpenCC.Converter({ from: "tw", to: "cn" });
const toTradConverter: (s: string) => string = OpenCC_CN2T.Converter({ from: "cn", to: "tw" });
const cache = new Map<string, string>();
const MAX_CACHE = 4096;

const CHARMAP_SWAP: Record<string, string> = {
  "速": "連", "連": "速",
  "散": "敢", "敢": "散",
  "髯": "髮", "髮": "髯",
  "匾": "區", "區": "匾",
  "綞": "緩", "緩": "綞",
  "薨": "薦",
};
const SWAP_RE = /[速連散敢髯髮匾區綞緩薨]/g;
const UNMAPPED_GLYPHS: Record<string, string> = {
  "{#93D3}": "打",
  "{#D8C6}": "里",
};
const UNMAPPED_RE = /\{#[0-9A-Fa-f]{4}\}/g;
const CTRL_BRACE_RE = /\{[0-9A-Fa-f]{2,4}\}/g;

/** 将任意繁体中文文字修正 charmap 对调字、补齐未映射字形并清除残留 {XX} 控制码后转为标准简体中文（自动缓存） */
export function toSimp(text: string): string {
  if (!text) return text;
  const cleaned = text.includes("{")
    ? text.replace(UNMAPPED_RE, m => UNMAPPED_GLYPHS[m.toUpperCase()] ?? "").replace(CTRL_BRACE_RE, "")
    : text;
  let hasNonAscii = false;
  for (let i = 0; i < cleaned.length; i++) {
    if (cleaned.charCodeAt(i) > 0x7f) { hasNonAscii = true; break; }
  }
  if (!hasNonAscii) return cleaned;

  const hit = cache.get(cleaned);
  if (hit !== undefined) return hit;
  const fixed = cleaned.replace(SWAP_RE, ch => CHARMAP_SWAP[ch] ?? ch).replace(/金弊/g, "金幣");
  const out = converter(fixed);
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

/** 将简体/繁体中文转为匹配 charmap.json（含 5 组字形对调修正）的繁体字符串 */
export function toCharmapTrad(text: string): string {
  if (!text) return text;
  return toTradConverter(normalizeForCharmap(text)).replace(/[速連散敢髯髮匾區綞緩]/g, ch => CHARMAP_SWAP[ch] ?? ch);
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
