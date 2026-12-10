// data.ts — 游戏状态 JSON <-> 原版字节 (与 tools/gamedata.py 相同规则, 依 assets/data/schema.json)
//   world.json  = 新游戏初值 (DATA1.LZW #15 + DGROUP 尾段), 运行时编码成 0x8074 bytes 的 GameState
//   存盘仍是原版二进位格式; 需要时可用 decodeState() 转成 JSON 查看/修改, encodeState() 写回
import { decodeUtf8Frames, encodeUtf8FieldBytes } from "../text/utf8_cstr.ts";

import { legacyCharacterMaps, type CharmapJson } from "../text/charmap.ts";
export { type CharmapJson } from "../text/charmap.ts";

export interface SchemaField {
  name: string;
  off: number;
  type: "u8" | "u16" | "u32" | "str" | "struct" | "bits" | "msbBits" | "mapRows";
  size: number;
  count?: number;
  columns?: number;
  fields?: SchemaField[];
}

export interface SchemaTable {
  name: string;
  worldName?: string;
  ds: number;
  stride: number;
  count: number;
  fields: SchemaField[];
}

export interface SchemaGlobal {
  name: string;
  ds: number;
  type: "u8" | "u16" | "u32";
}

export interface SchemaGap {
  name: string;
  ds: number;
  size: number;
  fields: SchemaField[];
}

export interface SchemaJson {
  stateBase: number;
  stateEnd: number;
  globals: SchemaGlobal[];
  tables: SchemaTable[];
  gaps?: SchemaGap[];
  tail: { ds: number; size: number; count?: number; stride?: number; fields?: SchemaField[] };
}

export interface DecodedRecord {
  [key: string]: unknown;
}

interface NamedStateTables {
  sourceLength?: number;
  globals: Record<string, number>;
  tables: Record<string, DecodedRecord[]>;
}

export interface LegacyStateJson extends NamedStateTables {
  format: "uw2-state-1";
  gaps: Record<string, string>;
  tail: string;
}

export interface WorldSeedJson extends NamedStateTables {
  format: "uw2-state-2";
  gaps: Record<string, DecodedRecord>;
  journalSlots: DecodedRecord[];
  /** Legacy bytes where the embedded gap and the authoritative globals differed. */
  sourceGapOverrides?: Record<string, number>;
}

export type EncodedStateJson = LegacyStateJson | WorldSeedJson;

export class TextCodec {
  c2u: Map<number, string>;
  u2c: Map<string, number>;

  constructor(charmap: CharmapJson) {
    const { c2u, u2c } = legacyCharacterMaps(charmap);
    this.c2u = c2u;
    this.u2c = u2c;
  }

  decodeLegacy(b: Uint8Array): string {
    let s = "";
    for (let i = 0; i < b.length; ) {
      const c = b[i];
      if (c >= 0x81 && i + 1 < b.length) {
        const cd = (c << 8) | b[i + 1];
        s += this.c2u.get(cd) ?? "{#" + cd.toString(16).toUpperCase().padStart(4, "0") + "}";
        i += 2;
      } else if (c === 0x0a) {
        s += "\n";
        i++;
      } else if (c >= 0x20 && c < 0x7f && c !== 0x7b && c !== 0x7d) {
        s += String.fromCharCode(c);
        i++;
      } else {
        s += "{" + c.toString(16).toUpperCase().padStart(2, "0") + "}";
        i++;
      }
    }
    return s;
  }

  decode(b: Uint8Array | null | undefined): string {
    if (!b || !b.length) return "";
    return decodeUtf8Frames(b, sub => this.decodeLegacy(sub));
  }

  encode(s: string): Uint8Array {
    const out: number[] = [];
    for (let i = 0; i < s.length; ) {
      const cp = s.codePointAt(i) ?? 0;
      const ch = String.fromCodePoint(cp);
      if (ch === "{") {
        const j = s.indexOf("}", i);
        const tok = s.slice(i + 1, j);
        if (tok[0] === "#") {
          const v = parseInt(tok.slice(1), 16);
          out.push(v >> 8, v & 255);
        } else {
          out.push(parseInt(tok, 16));
        }
        i = j + 1;
        continue;
      }
      if (ch === "\n") out.push(0x0a);
      else if (cp < 0x80) out.push(cp);
      else {
        const c = this.u2c.get(ch);
        if (c === undefined) throw new Error("unmapped " + ch);
        out.push(c >> 8, c & 255);
      }
      i += ch.length;
    }
    return Uint8Array.from(out);
  }
}

const hex = (b: Uint8Array): string => Array.from(b, x => x.toString(16).padStart(2, "0")).join("");
const unhex = (s: string): Uint8Array => {
  const o = new Uint8Array(s.length / 2);
  for (let i = 0; i < o.length; i++) o[i] = parseInt(s.substr(i * 2, 2), 16);
  return o;
};
const key = (off: number): string => "u_" + off.toString(16).padStart(2, "0");

function fsize(f: SchemaField): number {
  if (f.type === "str" || f.type === "bits" || f.type === "msbBits") return f.size;
  if (f.type === "struct" || f.type === "mapRows") return f.size * (f.count ?? 1);
  return (f.type === "u32" ? 4 : f.type === "u16" ? 2 : 1) * (f.count ?? 1);
}

function spans(fields: SchemaField[], size: number): Array<[number, SchemaField | null, number]> {
  const out: Array<[number, SchemaField | null, number]> = [];
  let p = 0;
  for (const f of [...fields].sort((a, b) => a.off - b.off)) {
    if (f.off > p) out.push([p, null, f.off - p]);
    const n = fsize(f);
    out.push([f.off, f, n]);
    p = f.off + n;
  }
  if (p < size) out.push([p, null, size - p]);
  return out;
}

function decodeRecord(b: Uint8Array, fields: SchemaField[], size: number, codec: TextCodec): DecodedRecord {
  const rec: DecodedRecord = {};
  for (const [off, f, n] of spans(fields, size)) {
    const raw = b.subarray(off, off + n);
    if (!f) {
      rec[key(off)] = hex(raw);
      continue;
    }
    const c = f.count;
    if (f.type === "str") {
      let k = raw.indexOf(0);
      if (k < 0) k = raw.length;
      rec[f.name] = codec.decode(raw.subarray(0, k));
      if (raw.subarray(k).some(x => x)) rec[f.name + "Tail"] = hex(raw.subarray(k));
    } else if (f.type === "struct") {
      const subFields = f.fields ?? [];
      rec[f.name] = Array.from({ length: c ?? 0 }, (_, i) =>
        decodeRecord(raw.subarray(i * f.size, (i + 1) * f.size), subFields, f.size, codec),
      );
    } else if (f.type === "u8") {
      rec[f.name] = c ? Array.from(raw) : raw[0];
    } else {
      const vv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
      const v = Array.from({ length: c ?? 1 }, (_, i) => f.type === "u32" ? vv.getUint32(4 * i, true) : vv.getUint16(2 * i, true));
      rec[f.name] = c ? v : v[0];
    }
  }
  return rec;
}

function setBits(out: Uint8Array, off: number, size: number, bits: number[], msb: boolean): void {
  for (const i of bits) {
    if (!Number.isInteger(i) || i < 0 || i >= size * 8) throw new Error("bit outside state field");
    out[off + (i >> 3)] |= msb ? 0x80 >> (i & 7) : 1 << (i & 7);
  }
}

function encodeRecord(rec: DecodedRecord, fields: SchemaField[], size: number, codec: TextCodec): Uint8Array {
  const out = new Uint8Array(size);
  for (const [off, f, n] of spans(fields, size)) {
    if (!f) {
      out.set(unhex((rec[key(off)] as string | undefined) ?? ""), off);
      continue;
    }
    const v = rec[f.name];
    const c = f.count;
    if (f.type === "str") {
      const tail = unhex((rec[f.name + "Tail"] as string | undefined) ?? "");
      let e: Uint8Array | null = null;
      if (typeof v === "string" && !v.includes("\u007f")) {
        try {
          const legacy = codec.encode(v);
          if (legacy.length + tail.length <= n) e = legacy;
        } catch {
          /* 含字库外 UTF-8 字符时转自定义 UTF-8 存储 */
        }
      }
      if (e) {
        out.set(e, off);
        out.set(tail, off + e.length);
      } else {
        const utf8 = encodeUtf8FieldBytes(typeof v === "string" ? v : String(v ?? ""), Math.max(0, n - 1));
        out.set(utf8.subarray(0, Math.max(0, n - 1)), off);
      }
    } else if (f.type === "struct") {
      const subFields = f.fields ?? [];
      (v as DecodedRecord[]).forEach((r, i) => out.set(encodeRecord(r, subFields, f.size, codec), off + i * f.size));
    } else if (f.type === "bits" || f.type === "msbBits") {
      setBits(out, off, n, v as number[], f.type === "msbBits");
    } else if (f.type === "mapRows") {
      const rows = v as Array<{ exploredColumns: Array<[number, number]>; unusedLowBits: number }>;
      const columns = f.columns!, lowMask = (1 << (f.size * 8 - columns)) - 1;
      if (rows.length !== c) throw new Error("wrong number of exploration rows");
      rows.forEach(({ exploredColumns, unusedLowBits }, i) => {
        const pos = off + i * f.size;
        for (const [first, last] of exploredColumns) {
          if (!Number.isInteger(first) || !Number.isInteger(last) || first < 0 || first > last || last >= columns)
            throw new Error("column outside exploration map");
          for (let col = first; col <= last; col++) out[pos + (col >> 3)] |= 0x80 >> (col & 7);
        }
        if (!Number.isInteger(unusedLowBits) || unusedLowBits < 0 || unusedLowBits > lowMask)
          throw new Error("value outside exploration row padding");
        out[pos + f.size - 1] |= unusedLowBits;
      });
    } else if (f.type === "u8") {
      if (c) out.set(v as number[], off);
      else out[off] = v as number;
    } else {
      const arr = c ? (v as number[]) : [v as number];
      const view = new DataView(out.buffer);
      arr.forEach((x, i) => {
        if (f.type === "u32") view.setUint32(off + 4 * i, x, true);
        else view.setUint16(off + 2 * i, x, true);
      });
    }
  }
  return out;
}

export function decodeState(b: Uint8Array, schema: SchemaJson, codec: TextCodec): LegacyStateJson {
  const B = schema.stateBase;
  const size = schema.stateEnd - B;
  const full = new Uint8Array(size);
  full.set(b.subarray(0, size));
  const sl = (ds: number, n: number): Uint8Array => full.subarray(ds - B, ds - B + n);
  const out: LegacyStateJson = { format: "uw2-state-1", sourceLength: b.length, globals: {}, tables: {}, gaps: {}, tail: "" };
  for (const g of schema.globals) {
    if (g.type === "u32") {
      const r = sl(g.ds, 4);
      out.globals[g.name] = (r[0] | (r[1] << 8) | (r[2] << 16) | (r[3] << 24)) >>> 0;
    } else if (g.type === "u16") {
      const r = sl(g.ds, 2);
      out.globals[g.name] = r[0] | (r[1] << 8);
    } else {
      out.globals[g.name] = sl(g.ds, 1)[0];
    }
  }
  let p = B;
  for (const t of schema.tables) {
    if (t.ds > p) out.gaps[p.toString(16).padStart(4, "0")] = hex(sl(p, t.ds - p));
    out.tables[t.name] = Array.from({ length: t.count }, (_, i) =>
      decodeRecord(sl(t.ds + i * t.stride, t.stride), t.fields, t.stride, codec),
    );
    p = t.ds + t.count * t.stride;
  }
  if (p < schema.tail.ds) out.gaps[p.toString(16).padStart(4, "0")] = hex(sl(p, schema.tail.ds - p));
  out.tail = hex(sl(schema.tail.ds, schema.tail.size));
  return out;
}

/** Baseline-only layout conversion. Live save payloads keep their legacy gaps/patches. */
export function worldSeedToLegacy(d: WorldSeedJson, schema: SchemaJson, codec: TextCodec): LegacyStateJson {
  const { gaps: layout, tail } = schema;
  if (!layout || !tail.fields || !tail.stride || tail.count !== d.journalSlots.length || tail.count * tail.stride !== tail.size)
    throw new Error("schema does not describe the structured world seed");
  const source = { ...d.globals, ...d.sourceGapOverrides };
  const gaps: Record<string, string> = {};
  for (const { name, ds, size, fields } of layout) {
    const shadow: DecodedRecord = {};
    const fieldLayout = [...fields];
    for (const g of schema.globals) if (g.ds >= ds && g.ds < ds + size) {
      fieldLayout.push({ name: g.name, type: g.type, off: g.ds - ds, size: g.type === "u32" ? 4 : g.type === "u16" ? 2 : 1 });
      shadow[g.name] = source[g.name];
    }
    gaps[ds.toString(16).padStart(4, "0")] = hex(encodeRecord({ ...d.gaps[name], ...shadow }, fieldLayout, size, codec));
  }
  const journal = new Uint8Array(tail.size);
  d.journalSlots.forEach((slot, i) => journal.set(encodeRecord(slot, tail.fields!, tail.stride!, codec), i * tail.stride!));
  const tables = Object.fromEntries(schema.tables.map(t => [t.name, d.tables[t.worldName ?? t.name]]));
  return { format: "uw2-state-1", sourceLength: d.sourceLength, globals: d.globals, tables, gaps, tail: hex(journal) };
}

export function encodeState(doc: EncodedStateJson, schema: SchemaJson, codec: TextCodec): Uint8Array {
  const d = doc.format === "uw2-state-2" ? worldSeedToLegacy(doc, schema, codec) : doc;
  const B = schema.stateBase;
  const buf = new Uint8Array(schema.stateEnd - B);
  const put = (ds: number, bb: Uint8Array): void => buf.set(bb, ds - B);
  for (const [k, v] of Object.entries(d.gaps)) put(parseInt(k, 16), unhex(v));
  for (const t of schema.tables) {
    d.tables[t.name].forEach((r, i) => put(t.ds + i * t.stride, encodeRecord(r, t.fields, t.stride, codec)));
  }
  put(schema.tail.ds, unhex(d.tail));
  for (const g of schema.globals) {
    const v = d.globals[g.name];
    if (g.type === "u32") put(g.ds, Uint8Array.of(v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255));
    else if (g.type === "u16") put(g.ds, Uint8Array.of(v & 255, (v >> 8) & 255));
    else buf[g.ds - B] = v & 255;
  }
  return buf.slice(0, d.sourceLength ?? buf.length);
}

// 表记录的原版 DS 地址 (与 MAIN.EXE 访问函数相同的计算)
export function recordAddr(schema: SchemaJson, table: string, i: number): number {
  const t = schema.tables.find(tbl => tbl.name === table);
  if (!t) throw new Error(`Unknown table: ${table}`);
  return t.ds + i * t.stride;
}
