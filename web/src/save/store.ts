// save/store.ts — 现代无限槽位 JSON 存盘保存管理 (桌面/安卓原生文件主存盘 + IndexedDB + localStorage 同步 + 导入导出)
import { createEmptyBundleV2, createSaveSlotV2, decodeGaidenExtHex, isSaveBundleV2, parseSaveJsonV2, slotV2ToLegacyHeader, stateBytesToV2, v2ToStateBytes, SAVE_SLOTS_COUNT } from "./format.ts";
import type { SaveBundleV2, SaveSlotV2 } from "./format.ts";
import type { ExtraTradeLogRecord } from "../model/world_helpers.ts";
import type { CampaignId } from "../model/campaign.ts";
import { encodeState } from "../game/data.js";
import { importLegacyGaidenSave, importLegacySave, isLegacyGaidenDat, isLegacyKoukaiDat } from "./legacy_import.ts";
import type { GaidenImportContext } from "./legacy_import.ts";
import { readNativeSavesJson, writeNativeSavesJson } from "./storage_bridge.ts";

export const SAVE_STORAGE_KEY_V2 = "uw2.saves.v2";
export const LEGACY_STORAGE_KEY = "uw2.KOUKAI2.DAT";
const IDB_NAME = "uw2-saves-db";
const IDB_STORE = "bundles";

export interface InspectedImport {
  kind: "json-bundle" | "json-slot" | "legacy-dat" | "legacy-gaiden-dat";
  heroId?: number;
  entries: Array<{ sourceIndex: number; slot: SaveSlotV2 }>;
}

function getBrowserStorage(): Storage | null {
  try {
    return (globalThis as { localStorage?: Storage }).localStorage ?? null;
  } catch {
    return null;
  }
}

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise(resolve => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readIdbBundle(): Promise<SaveBundleV2 | null> {
  const db = await openIdb();
  if (!db) return null;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(SAVE_STORAGE_KEY_V2);
      req.onsuccess = () => {
        const val = req.result;
        resolve(isSaveBundleV2(val) ? val : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeIdbBundle(bundle: SaveBundleV2): Promise<void> {
  const db = await openIdb();
  if (!db) return;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put(bundle, SAVE_STORAGE_KEY_V2);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function decodeLegacyB64(s: string): Uint8Array {
  const bin = atob(s);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < u.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}

function parseBundleSafe(raw: string | null): SaveBundleV2 | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return isSaveBundleV2(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function countFilledSlots(bundle: SaveBundleV2): number {
  let n = bundle.autoSave ? 1 : 0;
  for (const s of bundle.slots) if (s) n++;
  return n;
}

function pickBestBundle(candidates: Array<SaveBundleV2 | null>): SaveBundleV2 | null {
  let best: SaveBundleV2 | null = null;
  for (const cand of candidates) {
    if (!cand) continue;
    if (!best) {
      best = cand;
      continue;
    }
    const bc = countFilledSlots(best);
    const cc = countFilledSlots(cand);
    if (bc === 0 && cc > 0) { best = cand; continue; }
    if (cc === 0 && bc > 0) continue;
    const bt = Date.parse(best.updatedAt || "") || 0;
    const ct = Date.parse(cand.updatedAt || "") || 0;
    if (ct > bt || (ct === bt && cc > bc)) best = cand;
  }
  return best;
}

export class SaveStore {
  bundle: SaveBundleV2;
  readonly schema: any;
  readonly codec: any;
  readonly baseState: Uint8Array;
  readonly assetsUrl: string;
  gaidenImportCtx?: GaidenImportContext;

  constructor(bundle: SaveBundleV2, schema: any, codec: any, baseState: Uint8Array, assetsUrl = "") {
    this.bundle = bundle;
    this.schema = schema;
    this.codec = codec;
    this.baseState = baseState;
    this.assetsUrl = assetsUrl;
  }

  setGaidenImportContext(ctx: GaidenImportContext): void {
    this.gaidenImportCtx = ctx;
  }

  /** 按需加载并缓存外传 KOUKAIGD.DAT 导入所需的人物名表与世界初值模板 */
  async ensureGaidenImportContext(preloaded?: any): Promise<GaidenImportContext | undefined> {
    if (this.gaidenImportCtx) return this.gaidenImportCtx;
    if (preloaded?.personNames && preloaded?.worldMiranda && preloaded?.worldSalvador) {
      this.gaidenImportCtx = {
        personNames: preloaded.personNames,
        worldMiranda: preloaded.worldMiranda,
        worldSalvador: preloaded.worldSalvador,
        baseStateMiranda: preloaded.initStateMiranda ?? encodeState(preloaded.worldMiranda, this.schema, this.codec),
        baseStateSalvador: preloaded.initStateSalvador ?? encodeState(preloaded.worldSalvador, this.schema, this.codec),
      };
      return this.gaidenImportCtx;
    }
    if (typeof fetch === "undefined" || !this.assetsUrl) return undefined;
    try {
      const fetchJson = async (rel: string) => {
        const r = await fetch(`${this.assetsUrl}/${rel}`);
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      };
      const [personNames, worldMiranda, worldSalvador] = await Promise.all([
        fetchJson("gaiden/data/person_names.json"),
        fetchJson("gaiden/data/world_miranda.json"),
        fetchJson("gaiden/data/world_salvador.json"),
      ]);
      this.gaidenImportCtx = {
        personNames,
        worldMiranda,
        worldSalvador,
        baseStateMiranda: encodeState(worldMiranda, this.schema, this.codec),
        baseStateSalvador: encodeState(worldSalvador, this.schema, this.codec),
      };
      return this.gaidenImportCtx;
    } catch (e) {
      console.warn("加载外传导入模板失败，降级为无模板模式:", e);
      return undefined;
    }
  }

  /**
   * 启动打开存盘库:
   * 1. 同时检查原生持久文件 (Electron userData/saves / Android files/saves)、IndexedDB 与 localStorage["uw2.saves.v2"]，自动选取有效且最新的一份并双向同步
   * 2. 若皆无有效 uw2-save-v2 档案，则自动只读迁移旧版 localStorage["uw2.KOUKAI2.DAT"] 或 assets/save/KOUKAI2.DAT
   * 3. 皆无则创建空白 uw2-save-v2 存盘库
   */
  static async open(ASSETS: string, initState: Uint8Array, schema: any, codec: any): Promise<SaveStore> {
    const ls = getBrowserStorage();
    const [nativeRaw, idbBundle] = await Promise.all([
      readNativeSavesJson(),
      readIdbBundle(),
    ]);
    const fileBundle = parseBundleSafe(nativeRaw);
    const lsBundle = (() => {
      if (!ls) return null;
      try {
        return parseBundleSafe(ls.getItem(SAVE_STORAGE_KEY_V2));
      } catch (e) {
        console.warn("读取 uw2.saves.v2 失败，尝试回退:", e);
        return null;
      }
    })();

    const bestBundle = pickBestBundle([fileBundle, idbBundle, lsBundle]);
    if (bestBundle) {
      const store = new SaveStore(bestBundle, schema, codec, initState, ASSETS);
      const needsNative = bestBundle !== fileBundle;
      const needsBrowser =
        !idbBundle ||
        !lsBundle ||
        idbBundle.updatedAt !== bestBundle.updatedAt ||
        lsBundle.updatedAt !== bestBundle.updatedAt;
      if (needsNative || needsBrowser) {
        store.syncAllMirrors({ skipNative: !needsNative });
      }
      return store;
    }

    if (ls) {
      const rawLegacy = ls.getItem(LEGACY_STORAGE_KEY);
      if (rawLegacy) {
        try {
          const bytes = decodeLegacyB64(rawLegacy);
          if (isLegacyKoukaiDat(bytes)) {
            const bundle = importLegacySave(bytes, schema, codec);
            const store = new SaveStore(bundle, schema, codec, initState, ASSETS);
            store.persist();
            return store;
          }
        } catch (e) {
          console.warn("迁移旧版 localStorage KOUKAI2.DAT 失败:", e);
        }
      }
    }

    if (typeof fetch !== "undefined" && ASSETS) {
      try {
        const r = await fetch(ASSETS + "/save/KOUKAI2.DAT");
        if (r.ok) {
          const bytes = new Uint8Array(await r.arrayBuffer());
          if (isLegacyKoukaiDat(bytes)) {
            const bundle = importLegacySave(bytes, schema, codec);
            const store = new SaveStore(bundle, schema, codec, initState, ASSETS);
            store.persist();
            return store;
          }
        }
      } catch {
        /* 无默认档 */
      }
    }

    const empty = createEmptyBundleV2(initState[0x12b5 - 0x0ca4] ?? 0);
    const store = new SaveStore(empty, schema, codec, initState, ASSETS);
    store.persist();
    return store;
  }

  private syncAllMirrors(opts?: { skipNative?: boolean }): void {
    const json = JSON.stringify(this.bundle);
    if (!opts?.skipNative) void writeNativeSavesJson(json);
    void writeIdbBundle(this.bundle);
    const ls = getBrowserStorage();
    if (!ls) return;
    try {
      ls.setItem(SAVE_STORAGE_KEY_V2, json);
    } catch {
      /* 超过 localStorage 5MB 配额时已由原生文件/IndexedDB 完整保存 */
    }
  }

  persist(): void {
    this.bundle.updatedAt = new Date().toISOString();
    this.syncAllMirrors();
  }

  getSlot(i: number): SaveSlotV2 | null {
    return this.bundle.slots[i] ?? null;
  }

  private ensureSlotCapacity(index: number): void {
    while (this.bundle.slots.length <= index) {
      this.bundle.slots.push(null);
    }
  }

  saveSlot(
    i: number,
    stateBytes: Uint8Array,
    header15?: Uint8Array,
    extraTradeLogs?: ExtraTradeLogRecord[],
    meta?: { campaign?: CampaignId; extBytes?: Uint8Array | null },
  ): SaveSlotV2 {
    this.ensureSlotCapacity(i);
    const slot = createSaveSlotV2(i, stateBytes, header15, this.schema, this.codec, {
      includeCompat: false,
      baseStateBytes: this.baseState,
      extraTradeLogs,
      campaign: meta?.campaign,
      extBytes: meta?.extBytes,
    });
    this.bundle.slots[i] = slot;
    this.persist();
    return slot;
  }

  deleteSlot(i: number): void {
    if (i < 0 || i >= this.bundle.slots.length) return;
    this.bundle.slots[i] = null;
    while (this.bundle.slots.length > SAVE_SLOTS_COUNT && this.bundle.slots[this.bundle.slots.length - 1] === null) {
      this.bundle.slots.pop();
    }
    this.persist();
  }

  deleteAuto(): void {
    this.bundle.autoSave = null;
    this.persist();
  }

  restoreAuto(slot: SaveSlotV2): void {
    this.bundle.autoSave = { ...slot, slotIndex: "auto" };
    this.persist();
  }

  saveAuto(
    stateBytes: Uint8Array,
    header15?: Uint8Array,
    extraTradeLogs?: ExtraTradeLogRecord[],
    meta?: { campaign?: CampaignId; extBytes?: Uint8Array | null },
  ): SaveSlotV2 {
    const slot = createSaveSlotV2("auto", stateBytes, header15, this.schema, this.codec, {
      includeCompat: false,
      baseStateBytes: this.baseState,
      extraTradeLogs,
      campaign: meta?.campaign,
      extBytes: meta?.extBytes,
    });
    this.bundle.autoSave = slot;
    this.persist();
    return slot;
  }

  loadSlotBytes(i: number): Uint8Array {
    const slot = this.bundle.slots[i];
    if (!slot) return this.baseState.slice();
    return v2ToStateBytes(slot.state, this.schema, this.codec, this.baseState);
  }

  loadSlotExtraTradeLogs(i: number): ExtraTradeLogRecord[] {
    return (this.bundle.slots[i]?.state.extraTradeLogs ?? []).map(r => ({ ...r }));
  }

  loadSlotCampaign(i: number): CampaignId {
    const s = this.bundle.slots[i];
    return (s?.state.campaign ?? s?.summary.campaign) === "gaiden" ? "gaiden" : "uw2";
  }

  loadSlotExtBytes(i: number): Uint8Array | null {
    return decodeGaidenExtHex(this.bundle.slots[i]?.state);
  }

  loadAutoBytes(): Uint8Array | null {
    if (!this.bundle.autoSave) return null;
    return v2ToStateBytes(this.bundle.autoSave.state, this.schema, this.codec, this.baseState);
  }

  loadAutoExtraTradeLogs(): ExtraTradeLogRecord[] {
    return (this.bundle.autoSave?.state.extraTradeLogs ?? []).map(r => ({ ...r }));
  }

  loadAutoCampaign(): CampaignId {
    const s = this.bundle.autoSave;
    return (s?.state.campaign ?? s?.summary.campaign) === "gaiden" ? "gaiden" : "uw2";
  }

  loadAutoExtBytes(): Uint8Array | null {
    return decodeGaidenExtHex(this.bundle.autoSave?.state);
  }

  /** 产生原版 150-byte 头部表 (供阶段 3 原版读档/存盘画面显示) */
  buildLegacyHeaders(): Uint8Array {
    const out = new Uint8Array(SAVE_SLOTS_COUNT * 15);
    for (let i = 0; i < SAVE_SLOTS_COUNT; i++) {
      out.set(slotV2ToLegacyHeader(this.bundle.slots[i]), i * 15);
    }
    return out;
  }

  /** 导出纯 JSON 字符串 (默认省略 _compat 以取得精简可读存盘) */
  exportJson(opts: { pretty?: boolean; stripCompat?: boolean; slotIndex?: number | "auto" } = {}): string {
    const stripCompat = opts.stripCompat ?? true;
    const strip = (slot: SaveSlotV2 | null): SaveSlotV2 | null => {
      if (!slot) return null;
      if (!stripCompat) return slot;
      const { _compat, ...cleanState } = slot.state;
      return { ...slot, state: cleanState };
    };
    if (opts.slotIndex === "auto") {
      const s = strip(this.bundle.autoSave ?? null);
      if (!s) throw new Error("自动存档为空");
      return JSON.stringify(s, null, opts.pretty ? 2 : 0);
    }
    if (typeof opts.slotIndex === "number") {
      const s = strip(this.getSlot(opts.slotIndex));
      if (!s) throw new Error(`槽位 ${opts.slotIndex + 1} 为空`);
      return JSON.stringify(s, null, opts.pretty ? 2 : 0);
    }
    const bundle: SaveBundleV2 = {
      ...this.bundle,
      slots: this.bundle.slots.map(strip),
      autoSave: strip(this.bundle.autoSave ?? null),
    };
    return JSON.stringify(bundle, null, opts.pretty ? 2 : 0);
  }

  /** 解析外部文档但不立即写入，供现代存盘界面让玩家自由挑选目标槽位 */
  inspectImportBuffer(data: Uint8Array | ArrayBuffer): InspectedImport {
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    if (isLegacyKoukaiDat(bytes)) {
      const imported = importLegacySave(bytes, this.schema, this.codec);
      const entries: Array<{ sourceIndex: number; slot: SaveSlotV2 }> = [];
      imported.slots.forEach((slot, idx) => {
        if (slot) entries.push({ sourceIndex: idx, slot });
      });
      return { kind: "legacy-dat", heroId: imported.heroId, entries };
    }
    if (isLegacyGaidenDat(bytes)) {
      const imported = importLegacyGaidenSave(bytes, this.schema, this.codec, {
        gaidenCtx: this.gaidenImportCtx,
      });
      const entries: Array<{ sourceIndex: number; slot: SaveSlotV2 }> = [];
      imported.slots.forEach((slot, idx) => {
        if (slot) entries.push({ sourceIndex: idx, slot });
      });
      return { kind: "legacy-gaiden-dat", heroId: imported.heroId, entries };
    }

    const text = new TextDecoder("utf-8").decode(bytes);
    const parsed = parseSaveJsonV2(text);
    if (isSaveBundleV2(parsed)) {
      const entries: Array<{ sourceIndex: number; slot: SaveSlotV2 }> = [];
      parsed.slots.forEach((slot, idx) => {
        if (slot) entries.push({ sourceIndex: idx, slot });
      });
      return { kind: "json-bundle", heroId: parsed.heroId, entries };
    }

    const srcIdx = typeof parsed.slotIndex === "number" ? parsed.slotIndex : 0;
    return { kind: "json-slot", entries: [{ sourceIndex: srcIdx, slot: parsed }] };
  }

  /** 将用户选定的存盘项写入指定目标槽位 (不限 1–10 号，可自动扩充至任意后方槽位；自动剥离冗余 _compat) */
  importSlots(items: Array<{ slot: SaveSlotV2; targetIndex: number }>, heroId?: number): number {
    let count = 0;
    for (const { slot, targetIndex } of items) {
      if (targetIndex < 0) continue;
      this.ensureSlotCapacity(targetIndex);
      let normalizedState = slot.state;
      if (normalizedState._compat) {
        const rawBytes = v2ToStateBytes(normalizedState, this.schema, this.codec, this.baseState);
        const clean = stateBytesToV2(rawBytes, this.schema, this.codec, {
          includeCompat: false,
          baseStateBytes: this.baseState,
        });
        if (normalizedState.campaign === "gaiden") clean.campaign = "gaiden";
        if (normalizedState.gaidenExtHex) clean.gaidenExtHex = normalizedState.gaidenExtHex;
        if (normalizedState.extraTradeLogs?.length) clean.extraTradeLogs = normalizedState.extraTradeLogs;
        normalizedState = clean;
      }
      this.bundle.slots[targetIndex] = { ...slot, slotIndex: targetIndex, state: normalizedState };
      count++;
    }
    if (typeof heroId === "number") this.bundle.heroId = heroId;
    if (count > 0) this.persist();
    return count;
  }

  /** 兼容旧版直接导入界面 (支持可选 targetSlot 作为单槽或起始槽位偏移) */
  importBuffer(data: Uint8Array | ArrayBuffer, targetSlot?: number): { kind: "json-bundle" | "json-slot" | "legacy-dat" | "legacy-gaiden-dat"; importedSlots: number } {
    const inspected = this.inspectImportBuffer(data);
    if (inspected.kind === "json-slot") {
      const entry = inspected.entries[0];
      const idx = targetSlot ?? entry.sourceIndex;
      const count = this.importSlots([{ slot: entry.slot, targetIndex: idx }]);
      return { kind: "json-slot", importedSlots: count };
    }
    const items = inspected.entries.map((e, i) => ({
      slot: e.slot,
      targetIndex: typeof targetSlot === "number" ? targetSlot + i : e.sourceIndex,
    }));
    const count = this.importSlots(items, inspected.heroId);
    return { kind: inspected.kind, importedSlots: count };
  }
}
