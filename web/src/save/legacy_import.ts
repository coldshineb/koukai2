// save/legacy_import.ts — 原版 KOUKAI2.DAT 与外传 KOUKAIGD.DAT 只读解析与导入器
// 只读：
//   - 二代 DOS 原版 KOUKAI2.DAT (328,991 bytes = 0x97 + 10 × 0x8074) → uw2-save-v2 JSON
//   - 外传 Win95 原版 KOUKAIGD.DAT (312,411 bytes = 0x97 + 10 × 0x79FA) → uw2-save-v2 JSON (campaign: "gaiden")
// 之后所有的写入与导出全部采用现代 JSON 格式，不再写回二进位 DAT。
import { createEmptyBundleV2, createSaveSlotV2, SAVE_SLOTS_COUNT } from "./format.ts";
import type { SaveBundleV2 } from "./format.ts";
import { DS, OFF } from "../model/schema_views.ts";
import { mapGaidenFleetOffset } from "../model/gaiden_layout.ts";
import { WorkDS } from "../model/flags.ts";
import { EXT_TAIL_SIZE } from "../game/state.ts";
import { encodeUtf8FieldBytes } from "../core/utf8_cstr.ts";
import { toCharmapTrad } from "../ui/t2s.ts";

export const LEGACY_HEADER_OFF = 1;
export const LEGACY_HEADER_SIZE = 15;
export const LEGACY_SLOT_OFF = 0x97;
export const LEGACY_SLOT_SIZE = 0x8074;
export const LEGACY_FILE_SIZE = LEGACY_SLOT_OFF + SAVE_SLOTS_COUNT * LEGACY_SLOT_SIZE;

/** 《大航海时代外传》Win95 KOUKAIGD.DAT 槽位与文件长度 (0x97 + 10 × 0x79FA = 312,411 bytes) */
export const GAIDEN_LEGACY_SLOT_SIZE = 0x79fa;
export const GAIDEN_LEGACY_FILE_SIZE = LEGACY_SLOT_OFF + SAVE_SLOTS_COUNT * GAIDEN_LEGACY_SLOT_SIZE;

export interface LegacySlotHeaderInfo {
  slotIndex: number;
  occupied: boolean;
  rawDate: string;
  portId: number;
  flag: number;
}

export interface GaidenImportContext {
  personNames?: { given: string[]; family: string[] };
  worldMiranda?: any;
  worldSalvador?: any;
  baseStateMiranda?: Uint8Array;
  baseStateSalvador?: Uint8Array;
}

/** 检查缓冲区是否为合法的二代原版 KOUKAI2.DAT 大小 */
export function isLegacyKoukaiDat(data: Uint8Array | ArrayBuffer): boolean {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  return bytes.length === LEGACY_FILE_SIZE;
}

/** 检查缓冲区是否为合法的外传原版 KOUKAIGD.DAT 大小 */
export function isLegacyGaidenDat(data: Uint8Array | ArrayBuffer): boolean {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  return bytes.length === GAIDEN_LEGACY_FILE_SIZE;
}

/** 仅解析原版 10 格头部摘要 (不解码整份状态，适合快速预览; 兼容 KOUKAI2.DAT 与 KOUKAIGD.DAT) */
export function parseLegacyHeaders(data: Uint8Array | ArrayBuffer): LegacySlotHeaderInfo[] {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (bytes.length < LEGACY_SLOT_OFF) throw new Error(`原版存档文件过短 (${bytes.length} bytes)`);
  const out: LegacySlotHeaderInfo[] = [];
  for (let i = 0; i < SAVE_SLOTS_COUNT; i++) {
    const off = LEGACY_HEADER_OFF + i * LEGACY_HEADER_SIZE;
    const h = bytes.subarray(off, off + LEGACY_HEADER_SIZE);
    const occupied = h[0] !== 0;
    let rawDate = "";
    if (occupied) {
      let end = 0;
      while (end < 12 && h[end] !== 0) end++;
      for (let k = 0; k < end; k++) rawDate += String.fromCharCode(h[k]);
    }
    out.push({ slotIndex: i, occupied, rawDate, portId: h[12], flag: h[13] });
  }
  return out;
}

/**
 * 只读导入二代原版 KOUKAI2.DAT → 现代 SaveBundleV2
 * - 每个已占用槽位都会转成具名 uw2-save-v2 存盘并附带摘要
 * - 空白槽位维持 null
 */
export function importLegacySave(
  data: Uint8Array | ArrayBuffer,
  schema: any,
  codec: any,
  opts: { includeCompat?: boolean; savedAt?: string } = {},
): SaveBundleV2 {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (!isLegacyKoukaiDat(bytes)) {
    throw new Error(`无效的 KOUKAI2.DAT 大小: ${bytes.length} (预期 ${LEGACY_FILE_SIZE})`);
  }
  const bundle = createEmptyBundleV2(bytes[0]);
  const savedAt = opts.savedAt ?? new Date().toISOString();
  bundle.updatedAt = savedAt;

  for (let i = 0; i < SAVE_SLOTS_COUNT; i++) {
    const hOff = LEGACY_HEADER_OFF + i * LEGACY_HEADER_SIZE;
    const header15 = bytes.subarray(hOff, hOff + LEGACY_HEADER_SIZE);
    if (header15[0] === 0) continue;
    const sOff = LEGACY_SLOT_OFF + i * LEGACY_SLOT_SIZE;
    const stateBytes = bytes.subarray(sOff, sOff + LEGACY_SLOT_SIZE);
    bundle.slots[i] = createSaveSlotV2(i, stateBytes, header15, schema, codec, {
      includeCompat: opts.includeCompat ?? true,
      savedAt,
    });
  }
  return bundle;
}

// =========================================================================
// 外传 Win95 KOUKAIGD.DAT (0x79FA bytes/slot) → 复刻版 State + GaidenExt
// 严格对照 KOUKAIGD.EXE 0x4148C0 (0x76FA bytes) + 0x414EBF (0x300 tradeLogs)
// =========================================================================

let gbkDecoder: TextDecoder | null = null;
function decodeGbkCstr(buf: Uint8Array, off: number, maxLen: number): string {
  let end = off;
  const lim = Math.min(buf.length, off + maxLen);
  while (end < lim && buf[end] !== 0) end++;
  if (end <= off) return "";
  try {
    gbkDecoder ??= new TextDecoder("gbk", { fatal: false });
    return gbkDecoder.decode(buf.subarray(off, end));
  } catch {
    return new TextDecoder("utf-8", { fatal: false }).decode(buf.subarray(off, end));
  }
}

const RARE_TRAD_FALLBACK: Record<string, string> = {
  "裡": "里", "裏": "里", "羣": "群", "衆": "眾", "啓": "啟", "峯": "峰",
  "綫": "線", "爲": "為", "眞": "真", "牀": "床", "麪": "麵", "着": "著",
  "臺": "台", "祕": "秘", "傑": "杰", "週": "周", "甦": "蘇", "遊": "游",
  "僱": "雇", "汙": "污", "採": "采", "兇": "凶", "恆": "恒", "纔": "才",
  "託": "托", "傢": "家", "夥": "伙", "迴": "回", "喫": "吃", "剋": "克",
  "炮": "砲", "珮": "佩", "琍": "莉", "婭": "亞", "佈": "布", "註": "注",
  "誌": "志", "蹟": "跡", "昇": "升", "祇": "只", "牠": "它", "妳": "你",
  "於": "于", "麵": "面", "閑": "閒", "鏽": "銹", "鑑": "鑑", "鑒": "鑑",
};

function normalizeFullwidth(s: string): string {
  let out = "";
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    if (cp >= 0xff01 && cp <= 0xff5e) out += String.fromCharCode(cp - 0xfee0);
    else if (ch === "·" || ch === "・") out += "•";
    else if (ch === "－" || ch === "—" || ch === "～") out += "-";
    else if (ch === "\u3000") out += " ";
    else out += ch;
  }
  return out;
}

/** 将 UTF-8/GBK 解码后的中文优先编码为原版 charmap，若有字库外字符则改用直接 UTF-8 帧保存 */
function writeSafeCharmapCstr(
  dst: Uint8Array,
  off: number,
  maxLen: number,
  text: string,
  codec: any,
  alreadyTrad = false,
): void {
  dst.fill(0, off, off + maxLen);
  if (!text || maxLen <= 1) return;
  const src = alreadyTrad ? text : toCharmapTrad(normalizeFullwidth(text));
  const u2c: Map<string, number> | undefined = codec?.u2c;
  let pos = 0;
  const limit = maxLen - 1;
  let unmapped = false;
  for (const ch of src) {
    const cp = ch.codePointAt(0)!;
    if (cp < 0x80) {
      if (pos + 1 > limit) break;
      dst[off + pos++] = cp;
      continue;
    }
    let code = u2c?.get(ch);
    if (code === undefined) {
      const fb = RARE_TRAD_FALLBACK[ch];
      if (fb) code = u2c?.get(fb);
    }
    if (code === undefined) {
      unmapped = true;
      break;
    }
    if (pos + 2 > limit) break;
    dst[off + pos++] = (code >> 8) & 0xff;
    dst[off + pos++] = code & 0xff;
  }
  if (unmapped) {
    dst.fill(0, off, off + maxLen);
    const utf8 = encodeUtf8FieldBytes(text, limit);
    dst.set(utf8.subarray(0, limit), off);
  }
}

function u16LE(b: Uint8Array, off: number): number {
  return b[off] | (b[off + 1] << 8);
}

function u32LE(b: Uint8Array, off: number): number {
  return (b[off] | (b[off + 1] << 8) | (b[off + 2] << 16) | (b[off + 3] << 24)) >>> 0;
}

/** 将外传 Win95 内存虚拟地址 (0x477000..0x4C1000) 重映射为复刻版 DS 地址，普通数值原样保留 */
function remapGaidenWin95Var(val: number, heroId: number): number {
  if (val < 0x477000 || val >= 0x4c1000) return val;
  // persons[120] @ 0x477C48 (stride 27B -> UW2 DS.TBL_PERSON stride 50B)
  if (val >= 0x477c48 && val < 0x477c48 + 120 * 27) {
    const d = val - 0x477c48;
    const idx = Math.trunc(d / 27);
    const f = d % 27;
    const base = DS.TBL_PERSON + idx * 50;
    if (f === 0) return base;
    if (f === 1) return base + 13;
    if (f <= 25) return base + f + 24;
    return base + 49;
  }
  // heroData[2] @ 0x4777A8 (stride 14B)
  if (val >= 0x4777a8 && val < 0x4777a8 + 2 * 14) {
    return DS.TBL_HERO_DATA + (val - 0x4777a8);
  }
  // nobles[22] @ 0x4777C8 (stride 26B -> 22B)
  if (val >= 0x4777c8 && val < 0x4777c8 + 22 * 26) {
    const d = val - 0x4777c8;
    const idx = Math.trunc(d / 26);
    const f = d % 26;
    const base = idx < 20 ? DS.TBL_NOBLE + idx * 22 : DS.EXT_NOBLE_BASE + (idx - 20) * 22;
    if (f < 21) return base + Math.min(f, 16);
    if (f === 21) return base + 0x11;
    if (f === 22) return base + 0x15;
    if (f === 23 || f === 24) return base + 0x12 + (f - 23);
    return base + 0x14;
  }
  // barmaids[30] @ 0x477A08 (stride 19B)
  if (val >= 0x477a08 && val < 0x477a08 + 30 * 19) {
    return DS.TBL_BARMAID + (val - 0x477a08);
  }
  // party/inventory block @ 0x47B830 (113B)
  if (val >= 0x47b830 && val < 0x47b830 + 113) {
    const f = val - 0x47b830;
    if (f < 33) return DS.DAYS_AT_SEA + f;
    if (f < 93) return 0x2e39 + ((f - 33) >> 1);
    return DS.INVENTORY + (f - 93);
  }
  // fleets[70] @ 0x47B8A8 (stride 133B)
  if (val >= 0x47b8a8 && val < 0x47b8a8 + 70 * 133) {
    const d = val - 0x47b8a8;
    const field = d % 133;
    return DS.TBL_FLEET + d - field + mapGaidenFleetOffset(field);
  }
  // countries[7] @ 0x47DD08 (stride 31B -> 32B)
  if (val >= 0x47dd08 && val < 0x47dd08 + 7 * 31) {
    const d = val - 0x47dd08;
    const idx = Math.trunc(d / 31);
    const f = d % 31;
    return DS.TBL_COUNTRY + idx * 32 + (f >= 6 ? f + 1 : f);
  }
  // ports[130] @ 0x47F478 (stride 22B)
  if (val >= 0x47f478 && val < 0x47f478 + 130 * 22) {
    return DS.TBL_PORT + (val - 0x47f478);
  }
  // portEconomy[100] @ 0x47FFA8 (stride 38B -> 37B)
  if (val >= 0x47ffa8 && val < 0x47ffa8 + 100 * 38) {
    const d = val - 0x47ffa8;
    const idx = Math.trunc(d / 38);
    const f = d % 38;
    return DS.TBL_PORT_ECONOMY + idx * 37 + Math.min(f, 36);
  }
  // t78f4[13] @ 0x480E80 (stride 128B)
  if (val >= 0x480e80 && val < 0x480e80 + 13 * 128) {
    return DS.TBL_REGION_PRICE + (val - 0x480e80);
  }
  // t7f74[3] @ 0x481500 (stride 8B)
  if (val >= 0x481500 && val < 0x481500 + 24) {
    return DS.TBL_USED_SHIP_CACHE + (val - 0x481500);
  }
  // discoveries[100] @ 0x481518 (stride 7B)
  if (val >= 0x481518 && val < 0x481518 + 100 * 7) {
    return DS.TBL_DISCOVERY + (val - 0x481518);
  }
  // items[100] @ 0x4817D8 (stride 22B -> 20B)
  if (val >= 0x4817d8 && val < 0x4817d8 + 100 * 22) {
    const d = val - 0x4817d8;
    const idx = Math.trunc(d / 22);
    const f = d % 22;
    const base = DS.TBL_ITEM + idx * 20;
    if (f < 17) return base + Math.min(f, 14);
    if (f === 17 || f === 18) return base + OFF.ITEM.PRICE_DIV100 + (f - 17);
    if (f === 19) return base + OFF.ITEM.ICON;
    if (f === 20) return base + OFF.ITEM.POWER;
    return base + OFF.ITEM.KIND_FLAGS;
  }
  // t52d4[40] @ 0x482070 (stride 30B)
  if (val >= 0x482070 && val < 0x482070 + 40 * 30) {
    return DS.TBL_CREW_SLOT + (val - 0x482070);
  }
  // ships[72] @ 0x482520 (stride 22B)
  if (val >= 0x482520 && val < 0x482520 + 72 * 22) {
    const d = val - 0x482520;
    const idx = Math.trunc(d / 22);
    const f = d % 22;
    return (idx < 65 ? DS.TBL_SHIP + idx * 22 : DS.EXT_SHIP_BASE + (idx - 65) * 22) + f;
  }
  // shipTypes[32] @ 0x482B50 (stride 12B)
  if (val >= 0x482b50 && val < 0x482b50 + 32 * 12) {
    const d = val - 0x482b50;
    const idx = Math.trunc(d / 12);
    const f = d % 12;
    return (idx < 25 ? DS.TBL_SHIP_TYPE + idx * 12 : DS.EXT_SHIP_TYPE_BASE + (idx - 25) * 12) + f;
  }
  // hero name + money + bank @ 0x4C0220
  if (val >= 0x4c0220 && val < 0x4c023a) {
    return DS.TBL_PERSON + heroId * 50 + (val - 0x4c0220);
  }
  if (val === 0x4c023a) return DS.MONEY;
  if (val === 0x4c023e) return DS.BANK_QUOTIENT;
  if (val === 0x4c0240) return DS.BANK_REM;
  return val;
}

/** 将单个 KOUKAIGD.DAT 槽位 (0x79FA bytes) 转换为复刻版 0x8074 状态缓冲 + 0x4E8 外传扩展缓冲 */
export function convertGaidenSlotBytes(
  slot: Uint8Array,
  codec: any,
  ctx?: GaidenImportContext,
): { stateBytes: Uint8Array; extBytes: Uint8Array; heroId: number } {
  if (slot.length < GAIDEN_LEGACY_SLOT_SIZE) {
    throw new Error(`KOUKAIGD.DAT 槽位过短: ${slot.length} (预期 ${GAIDEN_LEGACY_SLOT_SIZE})`);
  }

  const heroId = slot[0x04de] & 1;
  const tplBase = heroId === 1 ? (ctx?.baseStateSalvador ?? ctx?.baseStateMiranda) : (ctx?.baseStateMiranda ?? ctx?.baseStateSalvador);
  const tplWorld = heroId === 1 ? (ctx?.worldSalvador ?? ctx?.worldMiranda) : (ctx?.worldMiranda ?? ctx?.worldSalvador);
  const state = tplBase ? tplBase.slice(0, LEGACY_SLOT_SIZE) : new Uint8Array(LEGACY_SLOT_SIZE);
  const ext = new Uint8Array(EXT_TAIL_SIZE);

  const B = DS.STATE_BASE;
  const E = DS.STATE_END;
  const set8 = (ds: number, v: number) => {
    if (ds >= E) ext[ds - E] = v & 0xff;
    else state[ds - B] = v & 0xff;
  };
  const set16 = (ds: number, v: number) => {
    set8(ds, v & 0xff);
    set8(ds + 1, (v >> 8) & 0xff);
  };
  const set32 = (ds: number, v: number) => {
    set16(ds, v & 0xffff);
    set16(ds + 2, (v >>> 16) & 0xffff);
  };
  const copyTo = (ds: number, src: Uint8Array) => {
    if (ds >= E) ext.set(src, ds - E);
    else state.set(src, ds - B);
  };
  const writeCstrAt = (ds: number, maxLen: number, text: string, alreadyTrad = false) => {
    if (ds >= E) writeSafeCharmapCstr(ext, ds - E, maxLen, text, codec, alreadyTrad);
    else writeSafeCharmapCstr(state, ds - B, maxLen, text, codec, alreadyTrad);
  };

  // 1. 基本全局标量 (0x0000..0x001F)
  set8(DS.OPTIONS, slot[0x0000]);
  set8(DS.SEA_SPEED, slot[0x0001]);
  set8(DS.MOUSE_SENS, slot[0x0002] <= 4 ? slot[0x0002] : 2);
  set8(DS.SEA_SCROLL, slot[0x0003]);
  set8(DS.YEAR, slot[0x0004]);
  set8(DS.MONTH, slot[0x0005]);
  set8(DS.DAY, slot[0x0006]);
  set8(DS.TIME, slot[0x0007]);
  set8(DS.PORT, slot[0x0008]);
  set8(DS.LAST_PORT, slot[0x0009]);
  set8(DS.DAILY_FLAGS, slot[0x000a]);
  set8(DS.PORT_FLAGS, slot[0x000b]);
  set8(DS.WIND_CUR, slot[0x000c]);
  set8(DS.WEATHER, slot[0x000d]);
  set16(DS.PORT_VIEW_X, u32LE(slot, 0x0010) & 0xffff);
  set16(DS.PORT_VIEW_Y, u32LE(slot, 0x0014) & 0xffff);
  set16(DS.HERO_WIN_X, u32LE(slot, 0x0018) & 0xffff);
  set16(DS.HERO_WIN_Y, u32LE(slot, 0x001c) & 0xffff);

  // 2. 港内行人 8 × 3B (0x0020..0x0037)
  copyTo(DS.NPCS, slot.subarray(0x0020, 0x0038));

  // 3. 主角剧本 / 共用剧本 章、节、标志与 64 × 32-bit 变量 (0x0038..0x024B)
  set8(DS.HERO_CHAP, slot[0x0038]);
  set8(DS.HERO_SEC, slot[0x0039]);
  copyTo(0x0cd6, slot.subarray(0x003a, 0x0042));
  const heroVars = new Uint32Array(64);
  for (let i = 0; i < 64; i++) {
    const mapped = remapGaidenWin95Var(u32LE(slot, 0x0042 + i * 4), heroId);
    heroVars[i] = mapped >>> 0;
    set32(DS.EXT_HERO_VARS + i * 4, mapped);
    set16(0x0cde + i * 2, mapped & 0xffff);
  }

  set8(DS.COMMON_CHAP, slot[0x0142]);
  set8(DS.COMMON_SEC, slot[0x0143]);
  copyTo(0x0d60, slot.subarray(0x0144, 0x014c));
  for (let i = 0; i < 64; i++) {
    const mapped = remapGaidenWin95Var(u32LE(slot, 0x014c + i * 4), heroId);
    set32(DS.EXT_COMMON_VARS + i * 4, mapped);
    set16(0x0d68 + i * 2, mapped & 0xffff);
  }

  // 4. 世界探索点阵、海上视野、制图进度、探索地点位图、主角编号 (0x024C..0x04DE)
  copyTo(WorkDS.EXPLORE_MAP, slot.subarray(0x024c, 0x0468));
  set8(DS.SEA_FLAGS, slot[0x0468]);
  set8(DS.SEA_FLAGS2, slot[0x0469]);
  set16(DS.SEA_VIEW_X, u16LE(slot, 0x046a));
  set16(DS.SEA_VIEW_Y, u16LE(slot, 0x046c));
  set16(WorkDS.EXPLORE_TOTAL, u16LE(slot, 0x047a));
  set16(WorkDS.EXPLORE_UNREP, u16LE(slot, 0x047c));
  copyTo(DS.EXPLORE_LOC, slot.subarray(0x047e, 0x04de));
  set8(DS.HERO, heroId);

  // 5. 国家表 (7 × 31B @ 0x0697 → 7 × 32B @ DS.TBL_COUNTRY, +6 插 0x00)
  for (let i = 0; i < 7; i++) {
    const src = 0x0697 + i * 31;
    const dst = DS.TBL_COUNTRY + i * 32;
    copyTo(dst, slot.subarray(src, src + 6));
    set8(dst + 6, 0);
    copyTo(dst + 7, slot.subarray(src + 6, src + 31));
  }

  // 6. 吧女表 (30 × 19B @ 0x0770 → DS.TBL_BARMAID[0..29])
  const tplBarmaids: any[] | undefined = tplWorld?.tables?.barmaids;
  for (let i = 0; i < 30; i++) {
    const src = 0x0770 + i * 19;
    const dst = DS.TBL_BARMAID + i * 19;
    const tplName = typeof tplBarmaids?.[i]?.name === "string" ? tplBarmaids[i].name : "";
    if (tplName) writeCstrAt(dst, 13, tplName, true);
    else writeCstrAt(dst, 13, decodeGbkCstr(slot, src, 13), false);
    copyTo(dst + 13, slot.subarray(src + 13, src + 19));
  }

  // 7. 贵族表 (22 × 26B @ 0x09AA → 0..19 @ DS.TBL_NOBLE, 20..21 @ DS.EXT_NOBLE_BASE)
  const tplNoblesStd: any[] | undefined = tplWorld?.tables?.nobles;
  const tplNoblesExt: any[] | undefined = tplWorld?.extTables?.nobles;
  for (let i = 0; i < 22; i++) {
    const src = 0x09aa + i * 26;
    const dst = i < 20 ? DS.TBL_NOBLE + i * 22 : DS.EXT_NOBLE_BASE + (i - 20) * 22;
    const tplName = i < 20 ? tplNoblesStd?.[i]?.name : tplNoblesExt?.[i - 20]?.name;
    if (typeof tplName === "string" && tplName) writeCstrAt(dst, 17, tplName, true);
    else writeCstrAt(dst, 17, decodeGbkCstr(slot, src, 21), false);
    const normKind = i <= 4 ? 0 : i <= 9 ? 1 : i === 18 ? 2 : i === 19 ? 3 : 0xff;
    set8(dst + 0x11, normKind);
    set16(dst + 0x12, u16LE(slot, src + 23));
    set8(dst + 0x14, slot[src + 25]);
    set8(dst + 0x15, slot[src + 22]);
  }

  // 8. 人物表 (120 × 27B @ 0x0BE6 → DS.TBL_PERSON 120 × 50B + EXT_PERSON_NAMES 120 × 2B)
  //    以及主角姓名、现金与银行存款 (34B @ 0x188E)
  const heroGivenGbk = decodeGbkCstr(slot, 0x188e, 13);
  const heroFamilyGbk = decodeGbkCstr(slot, 0x188e + 13, 13);
  set32(DS.MONEY, u32LE(slot, 0x188e + 26));
  set16(DS.BANK_QUOTIENT, u16LE(slot, 0x188e + 30));
  set8(DS.BANK_REM, slot[0x188e + 32]);

  const givenList = ctx?.personNames?.given;
  const familyList = ctx?.personNames?.family;
  for (let i = 0; i < 120; i++) {
    const src = 0x0be6 + i * 27;
    const dst = DS.TBL_PERSON + i * 50;
    const gi = slot[src];
    const fi = slot[src + 1];
    set8(DS.EXT_PERSON_NAMES + i * 2, gi);
    set8(DS.EXT_PERSON_NAMES + i * 2 + 1, fi);

    if (i === heroId && (heroGivenGbk || heroFamilyGbk)) {
      writeCstrAt(dst + OFF.PERSON.GIVEN_NAME, 13, heroGivenGbk, false);
      writeCstrAt(dst + OFF.PERSON.FAMILY_NAME, 13, heroFamilyGbk, false);
    } else {
      const gName = givenList && gi < givenList.length ? givenList[gi] : "";
      const fName = familyList && fi < familyList.length ? familyList[fi] : "";
      writeCstrAt(dst + OFF.PERSON.GIVEN_NAME, 13, gName, true);
      writeCstrAt(dst + OFF.PERSON.FAMILY_NAME, 13, fName, true);
    }
    // portrait(2) + stats(8) + navLv(1) + batLv(1) + navExp(2) + batExp(2) + age..face(8) = 24B
    copyTo(dst + OFF.PERSON.PORTRAIT, slot.subarray(src + 2, src + 26));
    if ((i === 0 || i === 1) && u16LE(state, dst + OFF.PERSON.PORTRAIT - B) === 0) {
      set16(dst + OFF.PERSON.PORTRAIT, 130 + i);
    }
  }

  // 9. 主角声望/贡献/爵位表 (2 × 14B @ 0x18B0 → DS.TBL_HERO_DATA[0..1])
  copyTo(DS.TBL_HERO_DATA, slot.subarray(0x18b0, 0x18cc));
  state.fill(0, DS.TBL_HERO_DATA - B + 28, DS.TBL_HERO_DATA - B + 6 * 14);

  // 10. 舰队表 (70 × 133B @ 0x18CC → DS.TBL_FLEET)
  // KOUKAIGD.DAT 舰队记录 +0x22..+0x26 为 [homePort(u8), cargoAmt(u16), funds(u16)]，
  // 而本篇引擎 DS.TBL_FLEET 为 [cargoAmt(u16), funds(u16), homePort(u8)]，需重排这 5 字节。
  copyTo(DS.TBL_FLEET, slot.subarray(0x18cc, 0x3d2a));
  for (let i = 0; i < 70; i++) {
    const src = 0x18cc + i * 133;
    const dst = DS.TBL_FLEET + i * 133;
    const homePort = slot[src + 0x22];
    const cargoAmt = u16LE(slot, src + 0x23);
    const funds = u16LE(slot, src + 0x25);
    set16(dst + 0x22, cargoAmt);
    set16(dst + 0x24, funds);
    set8(dst + 0x26, homePort);
  }

  // 11. 出航天数 / 配给 / 同伴 30 格 / 薪水 30×u16 / 随身物 20 格 (113B @ 0x3D2A)
  set8(DS.DAYS_AT_SEA, slot[0x3d2a + 0]);
  set8(0x2e19, slot[0x3d2a + 1]);
  set8(0x2e1a, slot[0x3d2a + 2]);
  copyTo(DS.PARTY_CREW, slot.subarray(0x3d2a + 3, 0x3d2a + 33));
  for (let i = 0; i < 30; i++) {
    const payGold = u16LE(slot, 0x3d2a + 33 + i * 2);
    set8(0x2e39 + i, Math.max(0, Math.min(255, Math.round(payGold / 10))));
  }
  copyTo(DS.INVENTORY, slot.subarray(0x3d2a + 93, 0x3d2a + 113));

  // 12. 船型表 (32 × 12B @ 0x3D9B → 0..24 @ DS.TBL_SHIP_TYPE, 25..31 @ DS.EXT_SHIP_TYPE_BASE)
  copyTo(DS.TBL_SHIP_TYPE, slot.subarray(0x3d9b, 0x3d9b + 25 * 12));
  copyTo(DS.EXT_SHIP_TYPE_BASE, slot.subarray(0x3d9b + 25 * 12, 0x3f1b));

  // 13. 船只表 (72 × 22B @ 0x3F1B → 0..64 @ DS.TBL_SHIP, 65..71 @ DS.EXT_SHIP_BASE; 保留玩家自定义船名)
  const tplShipsStd: any[] | undefined = tplWorld?.tables?.ships;
  const tplShipsExt: any[] | undefined = tplWorld?.extTables?.ships;
  for (let i = 0; i < 72; i++) {
    const src = 0x3f1b + i * 22;
    const dst = i < 65 ? DS.TBL_SHIP + i * 22 : DS.EXT_SHIP_BASE + (i - 65) * 22;
    const rawName = decodeGbkCstr(slot, src, 15);
    if (rawName) {
      writeCstrAt(dst, 15, rawName, false);
    } else {
      const tplName = i < 65 ? tplShipsStd?.[i]?.name : tplShipsExt?.[i - 65]?.name;
      writeCstrAt(dst, 15, typeof tplName === "string" ? tplName : "", true);
    }
    copyTo(dst + 15, slot.subarray(src + 15, src + 22));
  }

  // 14. 船坞寄存船位 (30 × 9B @ 0x454B) & 船只补给/货物表 t52d4 (40 × 30B @ 0x4659)
  copyTo(DS.TBL_DOCK_SLOT, slot.subarray(0x454b, 0x4659));
  copyTo(DS.TBL_CREW_SLOT, slot.subarray(0x4659, 0x4b09));

  // 15. 道具表 (100 × 22B @ 0x4B09 → 100 × 20B @ DS.TBL_ITEM)
  const tplItems: any[] | undefined = tplWorld?.tables?.items;
  for (let i = 0; i < 100; i++) {
    const src = 0x4b09 + i * 22;
    const dst = DS.TBL_ITEM + i * 20;
    const tplName = tplItems?.[i]?.name;
    if (typeof tplName === "string" && tplName) writeCstrAt(dst, 15, tplName, true);
    else writeCstrAt(dst, 15, decodeGbkCstr(slot, src, 17), false);
    set8(dst + OFF.ITEM.ICON, slot[src + 19]);
    set16(dst + OFF.ITEM.PRICE_DIV100, u16LE(slot, src + 17));
    set8(dst + OFF.ITEM.POWER, slot[src + 20]);
    set8(dst + OFF.ITEM.KIND_FLAGS, slot[src + 21]);
  }

  // 16. 发现物表 (100 × 7B @ 0x53A1)、中古船缓存 (3 × 8B @ 0x565D)、区域基准物价 (13 × 128B @ 0x5675)
  copyTo(DS.TBL_DISCOVERY, slot.subarray(0x53a1, 0x565d));
  copyTo(DS.TBL_USED_SHIP_CACHE, slot.subarray(0x565d, 0x5675));
  copyTo(DS.TBL_REGION_PRICE, slot.subarray(0x5675, 0x5cf5));

  // 17. 港口经济表 (100 × 38B @ 0x5CF5 → 100 × 37B @ DS.TBL_PORT_ECONOMY)
  for (let i = 0; i < 100; i++) {
    const src = 0x5cf5 + i * 38;
    copyTo(DS.TBL_PORT_ECONOMY + i * 37, slot.subarray(src, src + 37));
  }

  // 18. 港口表 (130 × 22B @ 0x6BCD → 130 × 22B @ DS.TBL_PORT)
  const tplPorts: any[] | undefined = tplWorld?.tables?.ports;
  for (let i = 0; i < 130; i++) {
    const src = 0x6bcd + i * 22;
    const dst = DS.TBL_PORT + i * 22;
    copyTo(dst, slot.subarray(src, src + 4)); // x, y
    const tplName = tplPorts?.[i]?.name;
    if (typeof tplName === "string" && tplName) writeCstrAt(dst + 4, 17, tplName, true);
    else writeCstrAt(dst + 4, 17, decodeGbkCstr(slot, src + 4, 17), false);
    set8(dst + 21, slot[src + 21]); // region + discovered/owner bits
  }

  // 19. 发现物 ID (1B @ 0x76F9) & 航海日志/交易记录 (48 × 16B = 768B @ 0x76FA)
  set8(DS.DISCOVERY_ID, slot[0x76f9]);
  copyTo(DS.TRADE_LOGS, slot.subarray(0x76fa, 0x79fa));

  // 20. 外传专有状态区 (DS.EXT_GAIDEN_STATE)
  const salvadorTribute = heroId === 1 ? (heroVars[40] >>> 0) : 0;
  const salvadorRank = heroId === 1 ? Math.min(3, slot[0x18b0 + 14 + 13]) : 0;
  set32(DS.EXT_GAIDEN_STATE + 0, salvadorTribute);
  set8(DS.EXT_GAIDEN_STATE + 4, salvadorRank);
  set8(DS.EXT_GAIDEN_STATE + 5, 0);
  set8(DS.EXT_GAIDEN_STATE + 6, (slot[0x0000] & 0x02) ? 1 : 0);
  for (let i = 0; i < 10; i++) {
    set8(DS.EXT_GAIDEN_STATE + 8 + i, 0xff);
    set16(DS.EXT_GAIDEN_STATE + 18 + i * 2, 20);
  }

  return { stateBytes: state, extBytes: ext, heroId };
}

/**
 * 只读导入外传 Win95 原版 KOUKAIGD.DAT → 现代 SaveBundleV2 (campaign: "gaiden")
 */
export function importLegacyGaidenSave(
  data: Uint8Array | ArrayBuffer,
  schema: any,
  codec: any,
  opts: { includeCompat?: boolean; savedAt?: string; gaidenCtx?: GaidenImportContext } = {},
): SaveBundleV2 {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (!isLegacyGaidenDat(bytes)) {
    throw new Error(`无效的 KOUKAIGD.DAT 大小: ${bytes.length} (预期 ${GAIDEN_LEGACY_FILE_SIZE})`);
  }
  const bundle = createEmptyBundleV2(bytes[0]);
  const savedAt = opts.savedAt ?? new Date().toISOString();
  bundle.updatedAt = savedAt;

  for (let i = 0; i < SAVE_SLOTS_COUNT; i++) {
    const hOff = LEGACY_HEADER_OFF + i * LEGACY_HEADER_SIZE;
    const header15 = bytes.subarray(hOff, hOff + LEGACY_HEADER_SIZE);
    if (header15[0] === 0) continue;
    const sOff = LEGACY_SLOT_OFF + i * GAIDEN_LEGACY_SLOT_SIZE;
    const rawSlot = bytes.subarray(sOff, sOff + GAIDEN_LEGACY_SLOT_SIZE);
    const { stateBytes, extBytes } = convertGaidenSlotBytes(rawSlot, codec, opts.gaidenCtx);
    bundle.slots[i] = createSaveSlotV2(i, stateBytes, header15, schema, codec, {
      includeCompat: opts.includeCompat ?? true,
      savedAt,
      campaign: "gaiden",
      extBytes,
    });
  }
  return bundle;
}
