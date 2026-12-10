// font.ts — 原版字码 ↔ Unicode 对照（charmap.json）：原版字节串的编码 / 解码
//   （原版 1.pat / 2.pat 14×14 点阵与 BIOS ROM 8×8 半角字库只供 DOS 文字主控台画字，已随之删除；旧版见 legacy 分支）
import { loadJSON } from "../platform/assets.ts";

import { legacyCharacterMaps, type CharmapJson } from "./charmap.ts";

export class Font {
  cm: null = null;
  u2c = new Map<string, number>();
  c2u = new Map<number, string>();

  loadCharmap(cm: CharmapJson): this {
    this.cm = null;
    const { c2u, u2c } = legacyCharacterMaps(cm);
    this.c2u = c2u;
    this.u2c = u2c;
    return this;
  }

  // 浏览器: 读取字码对照表
  async load(base: string): Promise<this> {
    const cm = await loadJSON<CharmapJson>(base + "/font/charmap.json", { cache: false });
    return this.loadCharmap(cm);
  }

  // 原版字码 -> UTF-8 字符
  decodeCode(code: number): string | null {
    if (code < 0x80) return code >= 0x20 ? String.fromCharCode(code) : "";
    return this.c2u.get(code) ?? null;
  }


  // JSON 字符串 -> 原版字节 (与 tools/extract.py TextCodec.encode 相同规则)
  encode(s: string): Uint8Array {
    const out: number[] = [];
    for (let i = 0; i < s.length; ) {
      const cp = s.codePointAt(i)!, ch = String.fromCodePoint(cp);
      if (ch === "{") {
        const j = s.indexOf("}", i), tok = s.slice(i + 1, j);
        if (tok[0] === "#") { const v = parseInt(tok.slice(1), 16); out.push(v >> 8, v & 0xff); }
        else out.push(parseInt(tok, 16));
        i = j + 1; continue;
      }
      if (ch === "\n") out.push(0x0a);
      else if (cp < 0x80) out.push(cp);
      else { const c = this.u2c.get(ch); if (c === undefined) throw new Error("unmapped " + ch); out.push(c >> 8, c & 0xff); }
      i += ch.length;
    }
    return Uint8Array.from(out);
  }
}
