// Current save format. Only complete named snapshots are accepted.
import { WorldConst, type ExtraTradeLogRecord } from "../model/world_helpers.ts";
import type { CampaignId } from "../model/campaign.ts";
import { GameState } from "../model/state.ts";
import type { NamedWorldState } from "../model/named_state.ts";

export const SAVE_FORMAT = "uw2-save-v4" as const;
export const SAVE_VERSION = 4 as const;
export const SAVE_SLOTS_COUNT = 10;

/** 日期和港口刷新标记只写入快照，不能改变正在运行的航程。 */
export function captureManualSave(state: GameState, clock: Pick<NamedWorldState["globals"], "year" | "month" | "day" | "time">): NamedWorldState {
  const snapshot = state.captureNamedState();
  const g = snapshot.globals;
  Object.assign(g, clock);
  if (g.port !== null && g.lastPort !== null) g.lastPort = WorldConst.TOTAL_PORTS;
  return snapshot;
}

export interface SaveSlotSummary {
  campaign: CampaignId;
  heroId: number;
  heroName: string;
  dateStr: string;
  year: number;
  month: number;
  day: number;
  time: number;
  portId: number | null;
  portName: string;
  money: number;
  savedAt: string;
}


export type SaveState = Omit<NamedWorldState, "format"> & {
  modelVersion: 5;
  extraTradeLogs?: ExtraTradeLogRecord[];
};
export interface SaveSlot {
  format: typeof SAVE_FORMAT;
  version: typeof SAVE_VERSION;
  slotIndex: number | "auto";
  summary: SaveSlotSummary;
  state: SaveState;
}
export interface SaveBundle {
  format: typeof SAVE_FORMAT;
  version: typeof SAVE_VERSION;
  heroId: number;
  updatedAt: string;
  slots: Array<SaveSlot | null>;
  autoSave: SaveSlot | null;
}

function saveDate(g: SaveState["globals"]) {
  const year = 1501 + (g.year ?? 0);
  const month = (g.month ?? 0) + 1;
  const day = (g.day ?? 0) + 1;
  const dateStr = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return { year, month, day, dateStr };
}
/** 从具名状态创建可读存盘摘要 */
export function buildSaveSummary(
  state: SaveState,
  savedAt: string = new Date().toISOString(),
): SaveSlotSummary {
  const g = state.globals;
  const heroId = g.hero ?? 0;
  const persons = state.tables.persons ?? [];
  const heroRec = persons[heroId];
  const given = typeof heroRec?.givenName === "string" ? heroRec.givenName : "";
  const family = typeof heroRec?.familyName === "string" ? heroRec.familyName : "";
  const heroName = (given && family ? `${given} ${family}` : given || family).trim();

  const { year, month, day, dateStr } = saveDate(g);
  const time = g.time ?? 0;
  const portId = g.port;

  let portName = "海上";
  if (portId !== null) {
    const ports = state.tables.ports ?? [];
    const pRec = ports[portId];
    portName = typeof pRec?.name === "string" && pRec.name ? pRec.name : `Port #${portId}`;
  }

  return {
    campaign: state.campaign,
    heroId,
    heroName,
    dateStr,
    year,
    month,
    day,
    time,
    portId,
    portName,
    money: g.money ?? 0,
    savedAt,
  };
}

export function namedWorldFromSave(state: SaveState): NamedWorldState {
  if (!state || state.modelVersion !== 5 || Object.keys(state).some(k => !["modelVersion", "campaign", "globals", "party", "tables", "runtime", "extraTradeLogs"].includes(k))) throw new Error("不支持的存档版本，仅支持当前具名存档");
  const { modelVersion: _version, extraTradeLogs: _logs, ...world } = state;
  const snapshot: NamedWorldState = { ...world, format: "uw2-world-5" };
  return GameState.fromCurrentState(snapshot).captureNamedState(false);
}

export function createNamedSaveSlot(
  slotIndex: number | "auto", snapshot: NamedWorldState, extraTradeLogs: ExtraTradeLogRecord[] = [],
): SaveSlot {
  const { format: _format, ...world } = GameState.fromCurrentState(snapshot).captureNamedState(false);
  const state: SaveState = { modelVersion: 5, ...world };
  if (extraTradeLogs.length) state.extraTradeLogs = structuredClone(extraTradeLogs);
  return { format: SAVE_FORMAT, version: SAVE_VERSION, slotIndex, state, summary: buildSaveSummary(state) };
}

export function createEmptyBundle(heroId = 0): SaveBundle {
  return { format: SAVE_FORMAT, version: SAVE_VERSION, heroId, updatedAt: new Date().toISOString(),
    slots: Array.from({ length: SAVE_SLOTS_COUNT }, () => null), autoSave: null };
}

function isSlotHeader(obj: unknown): obj is SaveSlot {
  if (!obj || typeof obj !== "object") return false;
  const s = obj as SaveSlot;
  return s.format === SAVE_FORMAT && s.version === SAVE_VERSION &&
    (s.slotIndex === "auto" || Number.isSafeInteger(s.slotIndex) && s.slotIndex >= 0) &&
    !!s.state && s.state.modelVersion === 5 && !!s.summary;
}
export function validateSaveSlot(obj: unknown): SaveSlot {
  if (!isSlotHeader(obj)) throw new Error("不支持的存档版本，仅支持 uw2-save-v4");
  namedWorldFromSave(obj.state);
  if (typeof obj.summary.savedAt !== "string" || !Number.isFinite(Date.parse(obj.summary.savedAt))) throw new Error("存档时间无效");
  const summary = buildSaveSummary(obj.state, obj.summary.savedAt);
  if (Object.keys(obj.summary).length !== Object.keys(summary).length || Object.entries(summary).some(([k,v]) => obj.summary[k as keyof SaveSlotSummary] !== v)) throw new Error("存档摘要无效");
  const logs = obj.state.extraTradeLogs;
  if (logs !== undefined && (!Array.isArray(logs) || logs.some(r => !r || typeof r !== "object" || Object.values(r).some(v => typeof v !== "number" || !Number.isFinite(v))))) throw new Error("存档航海日志无效");
  return obj;
}
/** 库头与槽位分开校验，读取本地库可以隔离单个不可用的槽位。 */
export function isSaveBundleHeader(obj: unknown): obj is Omit<SaveBundle, "slots" | "autoSave"> & { slots: unknown[]; autoSave: unknown } {
  if (!obj || typeof obj !== "object") return false;
  const b = obj as SaveBundle;
  return b.format === SAVE_FORMAT && b.version === SAVE_VERSION && Array.isArray(b.slots) &&
    Number.isInteger(b.heroId) && typeof b.updatedAt === "string";
}
export function isSaveBundle(obj: unknown): obj is SaveBundle {
  return isSaveBundleHeader(obj) &&
    obj.slots.every((slot, i) => slot === null || isSlotHeader(slot) && slot.slotIndex === i) &&
    (obj.autoSave === null || isSlotHeader(obj.autoSave) && obj.autoSave.slotIndex === "auto");
}
export function parseSaveJson(text: string): SaveBundle | SaveSlot {
  const parsed: unknown = JSON.parse(text);
  if (isSaveBundle(parsed)) {
    parsed.slots.forEach(slot => { if (slot) validateSaveSlot(slot); });
    if (parsed.autoSave) validateSaveSlot(parsed.autoSave);
    return parsed;
  }
  return validateSaveSlot(parsed);
}
