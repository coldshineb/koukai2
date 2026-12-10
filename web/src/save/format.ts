// save/format.ts — 现代 JSON 存盘格式 (uw2-save-v2)
// 特色:
//   - 以具名业务字段 (globals / tables) 保存游戏状态，不含杂乱的 u_xx 十六进位字段
//   - 支持完整存盘摘要 (主角、日期、港口、资金、现实保存时间) 与自动存盘槽
//   - 阶段 3–4 过渡期可选择携带 _compat 以达成与原版字节 100% 无损往返；
//     纯语意 JSON (不含 _compat) 亦可直接套叠于新游戏初值 (baseState) 加载游玩。
import { decodeState, encodeState } from "../data/state_data.ts";
import { GameConst } from "../model/flags.ts";
import type { ExtraTradeLogRecord } from "../model/world_helpers.ts";
import type { CampaignId } from "../model/campaign.ts";

export const SAVE_FORMAT_V2 = "uw2-save-v2" as const;
export const SAVE_VERSION_V2 = 2 as const;
export const SAVE_SLOTS_COUNT = 10;

export interface SaveSlotSummary {
  campaign?: CampaignId;
  heroId: number;
  heroName: string;
  dateStr: string;
  year: number;
  month: number;
  day: number;
  time: number;
  portId: number;
  portName: string;
  money: number;
  flag: number;
  savedAt: string;
}

export interface SaveCompatLayer {
  sourceLength: number;
  gaps: Record<string, string>;
  tail: string;
  /** 每个表中尚未具名化的残留字节 (仅供阶段 3–4 与原版引擎逐字节兼容) */
  unknownFields?: Record<string, Record<number, Record<string, string>>>;
}

export interface SaveStateV2 {
  campaign?: CampaignId;
  globals: Record<string, number>;
  tables: Record<string, Record<string, unknown>[]>;
  extraTradeLogs?: ExtraTradeLogRecord[];
  /** 外传 (campaign === "gaiden") 扩展区 0x8D18..0x9200 十六进制快照 (1256 bytes) */
  gaidenExtHex?: string;
  /** 精简非 schema 差异补丁 (offHex:bytesHex,...)：无 _compat 时保留探索位图/剧情变量/贸易日志等动态字节 */
  statePatch?: string;
  _compat?: SaveCompatLayer;
}

export interface SaveSlotV2 {
  slotIndex: number | "auto";
  summary: SaveSlotSummary;
  /** 原版 15 bytes 头部 (供阶段 3–4 原版 640×400 读档列表显示用) */
  headerHex?: string;
  state: SaveStateV2;
}

export interface SaveBundleV2 {
  format: typeof SAVE_FORMAT_V2;
  version: typeof SAVE_VERSION_V2;
  heroId: number;
  updatedAt: string;
  slots: Array<SaveSlotV2 | null>;
  autoSave?: SaveSlotV2 | null;
}

function bytesToHex(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i++) s += b[i].toString(16).padStart(2, "0");
  return s;
}

function hexToBytes(s: string): Uint8Array {
  const out = new Uint8Array(s.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.substr(i * 2, 2), 16);
  return out;
}

/** 递归分离具名字段与 u_xx / *Tail 原版残留字段 */
function splitRecordUnknowns(
  rec: Record<string, unknown>,
  prefix = "",
  unkOut: Record<string, string> = {},
): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rec)) {
    if ((k.startsWith("u_") || k.endsWith("Tail")) && typeof v === "string") {
      unkOut[prefix + k] = v;
    } else if (Array.isArray(v) && v.length > 0 && typeof v[0] === "object" && v[0] !== null) {
      clean[k] = v.map((item, idx) =>
        splitRecordUnknowns(item as Record<string, unknown>, `${prefix}${k}[${idx}].`, unkOut),
      );
    } else {
      clean[k] = v;
    }
  }
  return clean;
}

/** 递归将 _compat 中的残留字段合并回记录 */
function mergeRecordUnknowns(
  clean: Record<string, unknown>,
  unk: Record<string, string> | undefined,
  prefix = "",
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(clean)) {
    if (Array.isArray(v) && v.length > 0 && typeof v[0] === "object" && v[0] !== null) {
      out[k] = v.map((item, idx) =>
        mergeRecordUnknowns(item as Record<string, unknown>, unk, `${prefix}${k}[${idx}].`),
      );
    } else {
      out[k] = v;
    }
  }
  if (unk) {
    for (const [uk, uv] of Object.entries(unk)) {
      if (uk.startsWith(prefix)) {
        const rest = uk.slice(prefix.length);
        if (!rest.includes(".") && !rest.includes("[")) out[rest] = uv;
      }
    }
  }
  return out;
}

function buildStatePatch(actual: Uint8Array, rebuilt: Uint8Array): string | undefined {
  const n = Math.min(actual.length, rebuilt.length);
  const parts: string[] = [];
  let i = 0;
  while (i < n) {
    if (actual[i] === rebuilt[i]) { i++; continue; }
    const start = i;
    let end = i + 1;
    while (end < n) {
      if (actual[end] !== rebuilt[end]) { end++; continue; }
      // 合并相距 <= 2 字节的连续差异，避免零散小段头开销
      let look = end + 1;
      while (look < n && look <= end + 2 && actual[look] === rebuilt[look]) look++;
      if (look < n && actual[look] !== rebuilt[look]) { end = look + 1; continue; }
      break;
    }
    parts.push(`${start.toString(16)}:${bytesToHex(actual.subarray(start, end))}`);
    i = end;
  }
  return parts.length ? parts.join(",") : undefined;
}

function applyStatePatch(target: Uint8Array, patch: string): void {
  for (const part of patch.split(",")) {
    const colon = part.indexOf(":");
    if (colon <= 0) continue;
    const off = parseInt(part.slice(0, colon), 16);
    const bytes = hexToBytes(part.slice(colon + 1));
    if (!Number.isFinite(off) || off < 0 || off + bytes.length > target.length) continue;
    target.set(bytes, off);
  }
}

/** 将 0x8074 bytes 游戏状态转换为现代 uw2-save-v2 具名状态对象（默认不落盘冗余 _compat） */
export function stateBytesToV2(
  bytes: Uint8Array,
  schema: any,
  codec: any,
  opts: { includeCompat?: boolean; baseStateBytes?: Uint8Array } = {},
): SaveStateV2 {
  const includeCompat = opts.includeCompat ?? false;
  const raw: any = decodeState(bytes, schema, codec);
  const tables: Record<string, Record<string, unknown>[]> = {};
  const unknownFields: Record<string, Record<number, Record<string, string>>> = {};

  for (const [tName, rows] of Object.entries(raw.tables as Record<string, Record<string, unknown>[]>)) {
    const cleanRows: Record<string, unknown>[] = [];
    for (let i = 0; i < rows.length; i++) {
      const unk: Record<string, string> = {};
      cleanRows.push(splitRecordUnknowns(rows[i], "", unk));
      if (includeCompat && Object.keys(unk).length > 0) {
        (unknownFields[tName] ??= {})[i] = unk;
      }
    }
    tables[tName] = cleanRows;
  }

  const out: SaveStateV2 = { globals: { ...raw.globals }, tables };
  if (includeCompat) {
    out._compat = {
      sourceLength: raw.sourceLength,
      gaps: raw.gaps,
      tail: raw.tail,
      ...(Object.keys(unknownFields).length > 0 ? { unknownFields } : {}),
    };
  } else if (opts.baseStateBytes) {
    const rebuilt = v2ToStateBytes(out, schema, codec, opts.baseStateBytes);
    const patch = buildStatePatch(bytes, rebuilt);
    if (patch) out.statePatch = patch;
  }
  return out;
}

/** 将 uw2-save-v2 状态对象还原为 0x8074 bytes (供阶段 3–4 运行期使用) */
export function v2ToStateBytes(
  v2: SaveStateV2,
  schema: any,
  codec: any,
  baseStateBytes?: Uint8Array,
): Uint8Array {
  // 若无 _compat (纯语意 JSON 存盘), 以 baseStateBytes (world.json 初值) 作为底层填充
  let compat = v2._compat;
  if (!compat) {
    if (!baseStateBytes) throw new Error("v2ToStateBytes: pure uw2-save-v2 requires baseStateBytes");
    const baseV2 = stateBytesToV2(baseStateBytes, schema, codec, { includeCompat: true });
    compat = baseV2._compat!;
  }

  const tables: Record<string, Record<string, unknown>[]> = {};
  for (const [tName, rows] of Object.entries(v2.tables)) {
    const tUnk = compat.unknownFields?.[tName];
    tables[tName] = rows.map((row, i) => mergeRecordUnknowns(row, tUnk?.[i]));
  }

  const doc = {
    format: "uw2-state-1" as const,
    sourceLength: compat.sourceLength,
    globals: v2.globals,
    tables,
    gaps: compat.gaps,
    tail: compat.tail,
  };
  const out = encodeState(doc, schema, codec);
  if (v2.statePatch) applyStatePatch(out, v2.statePatch);
  return out;
}

/** 旧 DAT 的 _compat 可能是地图、日志等进度的唯一来源。先无损转换为稀疏补丁，再省略它。 */
export function toPortableSaveState(state: SaveStateV2, schema: any, codec: any, base: Uint8Array): SaveStateV2 {
  if (!state._compat) return state;
  const bytes = v2ToStateBytes(state, schema, codec, base);
  const { _compat, statePatch, ...named } = state;
  const patch = buildStatePatch(bytes, v2ToStateBytes(named, schema, codec, base));
  return patch ? { ...named, statePatch: patch } : named;
}

function saveDate(g: SaveStateV2["globals"]) {
  const year = 1501 + ((g.year ?? 0) & 0xff);
  const month = ((g.month ?? 0) & 0xff) + 1;
  const day = ((g.day ?? 0) & 0xff) + 1;
  const dateStr = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return { year, month, day, dateStr };
}

/** 修正旧版已缓存的摘要日期；不改变游戏状态、原版档头或现实保存时间。 */
export function withSaveDate(slot: SaveSlotV2): SaveSlotV2 {
  const g = slot.state?.globals;
  if (!slot.summary || !g || ![g.year, g.month, g.day].every(Number.isFinite)) return slot;
  const d = saveDate(g), s = slot.summary;
  if (s.year === d.year && s.month === d.month && s.day === d.day && s.dateStr === d.dateStr) return slot;
  return { ...slot, summary: { ...s, ...d } };
}

/** 从具名状态创建可读存盘摘要 */
export function buildSaveSummary(
  state: SaveStateV2,
  header15?: Uint8Array,
  savedAt: string = new Date().toISOString(),
): SaveSlotSummary {
  const g = state.globals;
  const heroId = (g.hero ?? 0) & 0xff;
  const persons = state.tables.persons ?? [];
  const heroRec = persons[heroId] as Record<string, unknown> | undefined;
  const given = typeof heroRec?.givenName === "string" ? heroRec.givenName : "";
  const family = typeof heroRec?.familyName === "string" ? heroRec.familyName : "";
  const heroName = (given && family ? `${given} ${family}` : given || family).trim();

  const { year, month, day, dateStr } = saveDate(g);
  const time = (g.time ?? 0) & 0xff;
  const portId = header15 ? header15[12] : ((g.port ?? GameConst.EMPTY_SLOT) & 0xff);
  const flag = header15 ? header15[13] : 0;

  let portName = "海上";
  if (portId !== GameConst.EMPTY_SLOT) {
    const ports = state.tables.ports ?? [];
    const pRec = ports[portId] as Record<string, unknown> | undefined;
    portName = typeof pRec?.name === "string" && pRec.name ? pRec.name : `Port #${portId}`;
  }

  return {
    ...(state.campaign === "gaiden" ? { campaign: "gaiden" as const } : {}),
    heroId,
    heroName,
    dateStr,
    year,
    month,
    day,
    time,
    portId,
    portName,
    money: (g.money ?? 0) | 0,
    flag,
    savedAt,
  };
}

/** 封装单一存盘槽为 SaveSlotV2 */
export function createSaveSlotV2(
  slotIndex: number | "auto",
  stateBytes: Uint8Array,
  header15: Uint8Array | undefined,
  schema: any,
  codec: any,
  opts: {
    includeCompat?: boolean;
    baseStateBytes?: Uint8Array;
    savedAt?: string;
    extraTradeLogs?: ExtraTradeLogRecord[];
    campaign?: CampaignId;
    extBytes?: Uint8Array | null;
  } = {},
): SaveSlotV2 {
  const state = stateBytesToV2(stateBytes, schema, codec, {
    includeCompat: opts.includeCompat ?? false,
    baseStateBytes: opts.baseStateBytes,
  });
  if (opts.campaign === "gaiden") {
    state.campaign = "gaiden";
    if (opts.extBytes && opts.extBytes.length > 0) {
      state.gaidenExtHex = bytesToHex(opts.extBytes);
    }
  }
  if (opts.extraTradeLogs?.length) {
    state.extraTradeLogs = opts.extraTradeLogs.map(r => ({ ...r }));
  }
  const summary = buildSaveSummary(state, header15, opts.savedAt);
  return {
    slotIndex,
    summary,
    ...(header15 ? { headerHex: bytesToHex(header15.subarray(0, 15)) } : {}),
    state,
  };
}

/** 解码存盘槽中的外传扩展区字节 (非外传存盘返回 null) */
export function decodeGaidenExtHex(state: SaveStateV2 | null | undefined): Uint8Array | null {
  if (!state?.gaidenExtHex) return null;
  return hexToBytes(state.gaidenExtHex);
}

/** 从 SaveSlotV2 重建原版 15 bytes 头部 (供原版 640×400 界面显示) */
export function slotV2ToLegacyHeader(slot: SaveSlotV2 | null): Uint8Array {
  const out = new Uint8Array(15);
  if (!slot) return out;
  if (slot.headerHex && slot.headerHex.length === 30) {
    out.set(hexToBytes(slot.headerHex));
    return out;
  }
  const s = slot.summary;
  const d = s.day, m = s.month, y = s.year;
  const str = `${d < 10 ? " " : ""}${d}/${m < 10 ? " " : ""}${m}/${y}`;
  for (let i = 0; i < 11 && i < str.length; i++) out[i] = str.charCodeAt(i) & 0xff;
  out[12] = s.portId & 0xff;
  out[13] = s.flag & 0xff;
  return out;
}

export function createEmptyBundleV2(heroId = 0): SaveBundleV2 {
  return {
    format: SAVE_FORMAT_V2,
    version: SAVE_VERSION_V2,
    heroId: heroId & 0xff,
    updatedAt: new Date().toISOString(),
    slots: Array.from({ length: SAVE_SLOTS_COUNT }, () => null),
    autoSave: null,
  };
}

export function isSaveBundleV2(obj: unknown): obj is SaveBundleV2 {
  if (!obj || typeof obj !== "object") return false;
  const b = obj as Record<string, unknown>;
  return b.format === SAVE_FORMAT_V2 && b.version === SAVE_VERSION_V2 && Array.isArray(b.slots);
}

/** 验证并标准化外部 JSON 存盘 (支持整包 SaveBundleV2 或单一 SaveSlotV2) */
export function parseSaveJsonV2(text: string): SaveBundleV2 | SaveSlotV2 {
  const parsed = JSON.parse(text);
  if (isSaveBundleV2(parsed)) {
    // 数组下标就是手动槽身份；十槽限制仅适用于原版 DAT。
    const slots = parsed.slots.map(slot => slot ? withSaveDate(slot) : null);
    return { ...parsed, slots, autoSave: parsed.autoSave ? withSaveDate(parsed.autoSave) : null };
  }
  if (parsed && typeof parsed === "object" && parsed.state && parsed.summary) {
    return withSaveDate(parsed as SaveSlotV2);
  }
  throw new Error("不支持的 JSON 存盘格式 (预期 uw2-save-v2)");
}
