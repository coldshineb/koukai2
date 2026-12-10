// save/store.ts — 现代无限槽位 JSON 存盘保存管理 (桌面/安卓原生文件主存盘 + IndexedDB + localStorage 同步 + 导入导出)
import { createEmptyBundleV2, createSaveSlotV2, decodeGaidenExtHex, isSaveBundleV2, parseSaveJsonV2, slotV2ToLegacyHeader, toPortableSaveState, v2ToStateBytes, withSaveDate, SAVE_SLOTS_COUNT } from "./format.ts";
import type { SaveBundleV2, SaveSlotV2 } from "./format.ts";
import type { ExtraTradeLogRecord } from "../model/world_helpers.ts";
import type { CampaignId } from "../model/campaign.ts";
import { encodeState } from "../data/state_data.ts";
import { importLegacyGaidenSave, importLegacySave, isLegacyGaidenDat, isLegacyKoukaiDat } from "./legacy_import.ts";
import type { GaidenImportContext } from "./legacy_import.ts";
import { getNativeStorage, readNativeSavesJson, writeNativeSavesJson } from "../platform/storage_bridge.ts";

export const SAVE_STORAGE_KEY_V2 = "uw2.saves.v2";
export const LEGACY_STORAGE_KEY = "uw2.KOUKAI2.DAT";
const IDB_NAME = "uw2-saves-db";
const IDB_STORE = "bundles";

export interface InspectedImport {
  kind: "json-bundle" | "json-slot" | "legacy-dat" | "legacy-gaiden-dat";
  heroId?: number;
  entries: Array<{ sourceIndex: SaveSlotV2["slotIndex"]; slot: SaveSlotV2 }>;
}

export interface SaveImportItem {
  slot: SaveSlotV2;
  targetIndex: SaveSlotV2["slotIndex"];
  /** 指定时仅替换玩家刚确认的那份快照；null 表示只写空位。 */
  expected?: SaveSlotV2 | null;
}

/** 不指定手动起点时按原槽恢复（包括自动档），不压缩空位，也不删除其他进度。 */
export function planSaveImport(entries: InspectedImport["entries"], manualStart?: number): SaveImportItem[] {
  return entries.map(({ sourceIndex, slot }, i) => ({
    slot,
    targetIndex: manualStart === undefined ? sourceIndex : manualStart + i,
  }));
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
      req.onblocked = () => resolve(null);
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
      tx.onabort = () => resolve(null);
      db.close();
    } catch {
      db.close();
      resolve(null);
    }
  });
}

// 可选的 expected 是刚读出的 IDB 快照；在同一 readwrite 事务中比较并写入。
async function writeIdbBundle(bundle: SaveBundleV2, expected?: SaveBundleV2 | null): Promise<"saved" | "failed" | "changed"> {
  const db = await openIdb();
  if (!db) return "failed";
  return new Promise(resolve => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite"), store = tx.objectStore(IDB_STORE);
      let changed = false;
      tx.oncomplete = () => { db.close(); resolve("saved"); };
      tx.onabort = tx.onerror = () => { db.close(); resolve(changed ? "changed" : "failed"); };
      if (expected === undefined) { store.put(bundle, SAVE_STORAGE_KEY_V2); return; }
      const get = store.get(SAVE_STORAGE_KEY_V2);
      get.onsuccess = () => {
        const current = isSaveBundleV2(get.result) ? get.result : null;
        if (JSON.stringify(current) !== JSON.stringify(expected)) { changed = true; tx.abort(); }
        else store.put(bundle, SAVE_STORAGE_KEY_V2);
      };
    } catch { db.close(); resolve("failed"); }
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

type SlotKey = SaveSlotV2["slotIndex"];
type SlotWrite = { key: SlotKey; value: SaveSlotV2 | null };

function readLocalBundle(): SaveBundleV2 | null {
  try { return parseBundleSafe(getBrowserStorage()?.getItem(SAVE_STORAGE_KEY_V2) ?? null); } catch { return null; }
}

function writeLocalBundle(json: string): boolean {
  try { const ls = getBrowserStorage(); if (!ls) return false; ls.setItem(SAVE_STORAGE_KEY_V2, json); return true; }
  catch { return false; }
}

const at = (b: SaveBundleV2, k: SlotKey) => (k === "auto" ? b.autoSave : b.slots[k]) ?? null;
function applySlots(base: SaveBundleV2, writes: SlotWrite[], heroId?: number): SaveBundleV2 {
  const next = { ...base, slots: base.slots.slice(), heroId: heroId ?? base.heroId };
  for (const { key, value } of writes) {
    if (key === "auto") next.autoSave = value;
    else {
      while (next.slots.length <= key) next.slots.push(null);
      next.slots[key] = value;
    }
  }
  while (next.slots.length > SAVE_SLOTS_COUNT && !next.slots[next.slots.length - 1]) next.slots.pop();
  next.updatedAt = new Date(Math.max(Date.now(), (Date.parse(base.updatedAt) || 0) + 1)).toISOString();
  return next;
}

function checkTargets(bundle: SaveBundleV2, items: SaveImportItem[]): void {
  for (const { targetIndex, expected } of items) {
    if (expected === undefined) continue;
    const current = at(bundle, targetIndex);
    if (current !== expected && (!current || !expected || JSON.stringify(withSaveDate(current)) !== JSON.stringify(withSaveDate(expected)))) {
      throw new Error("目标槽位已有其他进度，请重新确认");
    }
  }
}

const saveLocks = () => typeof window !== "undefined" && typeof navigator !== "undefined" ? navigator.locks : undefined;
let localWriteQueue: Promise<unknown> = Promise.resolve();
async function withSaveLock(action: () => Promise<void>): Promise<void> {
  const locks = saveLocks();
  const local = () => {
    const p = localWriteQueue.then(action);
    localWriteQueue = p.catch(() => {});
    return p;
  };
  if (!locks?.request) return local();
  let started = false;
  await locks.request(SAVE_STORAGE_KEY_V2, () => { started = true; return action(); })
    .catch(err => started ? Promise.reject(err) : local());
}

export class SaveStore {
  bundle: SaveBundleV2;
  readonly schema: any;
  readonly codec: any;
  readonly baseState: Uint8Array;
  readonly assetsUrl: string;
  gaidenImportCtx?: GaidenImportContext;
  private fastWrites: Promise<unknown> = Promise.resolve();
  private mutation = 0;

  constructor(bundle: SaveBundleV2, schema: any, codec: any, baseState: Uint8Array, assetsUrl = "") {
    this.bundle = bundle;
    bundle.slots.forEach((slot, i) => { if (slot) bundle.slots[i] = withSaveDate(slot); });
    if (bundle.autoSave) bundle.autoSave = withSaveDate(bundle.autoSave);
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
      const needsNative = Boolean(getNativeStorage()?.writeSaves && bestBundle !== fileBundle);
      const needsBrowser =
        !idbBundle ||
        !lsBundle ||
        idbBundle.updatedAt !== bestBundle.updatedAt ||
        lsBundle.updatedAt !== bestBundle.updatedAt;
      if (needsNative || needsBrowser) {
        if (saveLocks()?.request) void store.commitSlots([]).catch(e => console.warn("存档镜像同步失败:", e));
        else store.syncAllMirrors({ skipNative: !needsNative });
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
    const copy = { ...this.bundle, slots: this.bundle.slots.slice() };
    this.fastWrites = Promise.all([opts?.skipNative ? false : writeNativeSavesJson(json), writeIdbBundle(copy)]);
    writeLocalBundle(json);
  }

  persist(keys?: SlotKey[], heroId?: number): void {
    this.mutation++;
    this.bundle.updatedAt = new Date().toISOString();
    if (!keys) {
      if (saveLocks()?.request) void this.commitSlots([]).catch(e => console.warn("存档镜像同步失败:", e));
      else this.syncAllMirrors();
      return;
    }
    const writes = keys.map(key => ({ key, value: at(this.bundle, key) }));
    if (saveLocks()?.request) {
      // 标签即将被挂起时仍保留原来的同步抢救路径；只改 auto，不从旧窗口覆盖手动档。
      if (typeof document !== "undefined" && document.visibilityState === "hidden" && keys.length === 1 && keys[0] === "auto") {
        writeLocalBundle(JSON.stringify(applySlots(readLocalBundle() ?? this.bundle, writes)));
      }
      void this.commitSlots(writes, heroId).catch(e => console.warn("存档镜像写入失败:", e));
    } else {
      // 老 WebView/同步原生桥：保留紧急保存的同步镜像，同时合并其他标签页的未选槽。
      this.bundle = applySlots(readLocalBundle() ?? this.bundle, writes, heroId);
      this.syncAllMirrors();
    }
  }

  /** 读取最新持久库，在整包上只改选中的键；手动恢复在后端确认前不修改内存、不报成功。 */
  private commitSlots(writes: SlotWrite[], heroId?: number, expected?: SaveImportItem[]): Promise<void> {
    const version = this.mutation;
    return withSaveLock(async () => {
      await this.fastWrites;
      for (let attempt = 0; attempt < 3; attempt++) {
        const [native, idb] = await Promise.all([readNativeSavesJson(), readIdbBundle()]);
        const candidates = [idb, parseBundleSafe(native), readLocalBundle()].filter((b): b is SaveBundleV2 => b !== null);
        candidates.sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0));
        const latest = candidates[0] ?? this.bundle;
        if (expected) {
          checkTargets(this.bundle, expected);
          try { checkTargets(latest, expected); }
          catch (err) {
            if (version === this.mutation) this.adopt(latest);
            throw err;
          }
        }
        const candidate = writes.length ? applySlots(latest, writes, heroId) : latest;
        const ack = await writeIdbBundle(candidate, idb);
        if (ack === "changed") continue;
        const json = JSON.stringify(candidate);
        const lsOk = writeLocalBundle(json), nativeOk = await writeNativeSavesJson(json);
        if (ack !== "saved" && !lsOk && !nativeOk) throw new Error("没有可写的存储，进度未保存；请检查可用空间和存储权限后重试");
        if (version === this.mutation) this.adopt(candidate);
        else if (expected) {
          // 等待磁盘时同一游戏可能产生新的自动存档；它排在本次恢复之后。
          const newer = writes.filter(({ key }) => at(this.bundle, key) === expected.find(it => it.targetIndex === key)?.expected);
          this.bundle = applySlots(this.bundle, newer, heroId);
        }
        return;
      }
      throw new Error("存档在其他窗口持续更新，请重新确认");
    });
  }

  private adopt(b: SaveBundleV2): void {
    this.bundle = { ...b, slots: b.slots.map(s => s ? withSaveDate(s) : null), autoSave: b.autoSave ? withSaveDate(b.autoSave) : null };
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
    this.persist([i]);
    return slot;
  }

  deleteSlot(i: number): void {
    if (i < 0 || i >= this.bundle.slots.length) return;
    this.bundle.slots[i] = null;
    while (this.bundle.slots.length > SAVE_SLOTS_COUNT && this.bundle.slots[this.bundle.slots.length - 1] === null) {
      this.bundle.slots.pop();
    }
    this.persist([i]);
  }

  deleteAuto(): void {
    this.bundle.autoSave = null;
    this.persist(["auto"]);
  }

  restoreAuto(slot: SaveSlotV2): void {
    this.bundle.autoSave = { ...slot, slotIndex: "auto" };
    this.persist(["auto"]);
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
    this.persist(["auto"]);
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
      const state = toPortableSaveState(slot.state, this.schema, this.codec, this.baseState);
      return state === slot.state ? slot : { ...slot, state };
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
      const entries: InspectedImport["entries"] = [];
      parsed.slots.forEach((slot, idx) => {
        if (slot) entries.push({ sourceIndex: idx, slot });
      });
      if (parsed.autoSave) entries.push({ sourceIndex: "auto", slot: parsed.autoSave });
      return { kind: "json-bundle", heroId: parsed.heroId, entries };
    }

    const srcIdx = parsed.slotIndex === "auto" || typeof parsed.slotIndex === "number" ? parsed.slotIndex : 0;
    return { kind: "json-slot", entries: [{ sourceIndex: srcIdx, slot: parsed }] };
  }

  /** 先校验整批及生成无损补丁，再一次性写入手动和自动档。 */
  private prepareImport(items: SaveImportItem[]): SaveSlotV2[] {
    const seen = new Set<SaveSlotV2["slotIndex"]>();
    return items.map(({ slot, targetIndex }) => {
      if (targetIndex !== "auto" && (!Number.isSafeInteger(targetIndex) || targetIndex < 0 || targetIndex >= 0xffffffff)) {
        throw new Error("目标槽位无效");
      }
      if (seen.has(targetIndex)) throw new Error("不能重复写入同一目标槽位");
      seen.add(targetIndex);
      return { ...withSaveDate(slot), slotIndex: targetIndex, state: toPortableSaveState(slot.state, this.schema, this.codec, this.baseState) };
    });
  }

  importSlots(items: SaveImportItem[], heroId?: number): number {
    if (!items.length) return 0;
    checkTargets(this.bundle, items);
    const prepared = this.prepareImport(items);
    for (const slot of prepared) {
      if (slot.slotIndex === "auto") this.bundle.autoSave = slot;
      else {
        this.ensureSlotCapacity(slot.slotIndex);
        this.bundle.slots[slot.slotIndex] = slot;
      }
    }
    if (typeof heroId === "number") this.bundle.heroId = heroId;
    this.persist(prepared.map(slot => slot.slotIndex), heroId);
    return prepared.length;
  }

  async importSlotsDurably(items: SaveImportItem[], heroId?: number): Promise<number> {
    if (!items.length) return 0;
    const writes = this.prepareImport(items).map(value => ({ key: value.slotIndex, value }));
    await this.commitSlots(writes, heroId, items);
    return writes.length;
  }

  async importBufferDurably(data: Uint8Array | ArrayBuffer, targetSlot?: number) {
    const { entries, kind, heroId } = this.inspectImportBuffer(data);
    const items = planSaveImport(entries, targetSlot).map(it => ({ ...it, expected: null }));
    return { kind, importedSlots: await this.importSlotsDurably(items, heroId) };
  }

  /** 兼容旧版直接导入界面 (支持可选 targetSlot 作为单槽或起始槽位偏移) */
  importBuffer(data: Uint8Array | ArrayBuffer, targetSlot?: number): { kind: "json-bundle" | "json-slot" | "legacy-dat" | "legacy-gaiden-dat"; importedSlots: number } {
    const inspected = this.inspectImportBuffer(data);
    const items = planSaveImport(inspected.entries, targetSlot);
    // 直接导入整包没有覆盖确认界面；有冲突时不写入任何一项。
    if (inspected.kind === "json-bundle") for (const item of items) item.expected = null;
    const count = this.importSlots(items, inspected.heroId);
    return { kind: inspected.kind, importedSlots: count };
  }
}
