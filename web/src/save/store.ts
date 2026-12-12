// save/store.ts — 现代无限槽位 JSON 存盘保存管理 (桌面/安卓原生文件主存盘 + IndexedDB + localStorage 同步 + 导入导出)
import { createEmptyBundle, createNamedSaveSlot, namedWorldFromSave, isSaveBundle, isSaveBundleHeader, parseSaveJson, validateSaveSlot, SAVE_SLOTS_COUNT } from "./format.ts";
import type { SaveBundle, SaveSlot } from "./format.ts";
import type { NamedWorldState } from "../model/named_state.ts";
import type { ExtraTradeLogRecord } from "../model/world_helpers.ts";
import { getNativeStorage, readNativeSavesJson, writeNativeSavesJson } from "../platform/storage_bridge.ts";

export const SAVE_STORAGE_KEY = "uw2.saves.v4";
const IDB_NAME = "uw2-saves-v4-db";
const IDB_STORE = "bundles";
// 导入单档时，异常编号会让存档列表一次性构造海量空行。只限制跳过的空位，不限制连续新增。
const MAX_NEW_SLOT_GAP = 10_000;

export interface InspectedImport {
  kind: "json-bundle" | "json-slot";
  heroId?: number;
  entries: Array<{ sourceIndex: SaveSlot["slotIndex"]; slot: SaveSlot }>;
}

export interface SaveImportItem {
  slot: SaveSlot;
  targetIndex: SaveSlot["slotIndex"];
  /** 指定时仅替换玩家刚确认的那份快照；null 表示只写空位。 */
  expected?: SaveSlot | null;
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

type SlotKey = SaveSlot["slotIndex"];
export type LoadSource = SlotKey | SaveSlot;
type SlotExpectation = Pick<SaveImportItem, "targetIndex" | "expected">;

export interface LoadedSave {
  snapshot: NamedWorldState;
  extraTradeLogs: ExtraTradeLogRecord[];
}

// 在离开当前场景前一起取出世界和扩展日志，切换期间不再按槽号二次读取。
export function readStoredSave(store: SaveStore, source: LoadSource): LoadedSave | null {
  if (typeof source === "object") {
    const { state } = validateSaveSlot(source);
    return { snapshot: namedWorldFromSave(state), extraTradeLogs: structuredClone(state.extraTradeLogs ?? []) };
  }
  assertSlotKey(source);
  const snapshot = store.loadNamed(source);
  if (!snapshot) return null;
  const extraTradeLogs = source === "auto" ? store.loadAutoExtraTradeLogs() : store.loadSlotExtraTradeLogs(source);
  return { snapshot, extraTradeLogs };
}

function assertSlotKey(key: SlotKey): void {
  if (key !== "auto" && (!Number.isSafeInteger(key) || key < 0 || key >= 0xffffffff)) {
    throw new Error("目标槽位无效");
  }
}

interface StoredSnapshot {
  // 事务比对使用读取时的原始内容。可用的存档库可能已剔除无法读取的槽位。
  raw: string | undefined;
  bundle: SaveBundle | null;
  rejected: Set<SlotKey>;
}

function inspectStored(value: unknown, raw = JSON.stringify(value)): StoredSnapshot {
  const rejected = new Set<SlotKey>();
  if (!isSaveBundleHeader(value)) return { raw, bundle: null, rejected };
  const check = (slot: unknown, key: SlotKey): SaveSlot | null => {
    if (slot === null) return null;
    try {
      const checked = validateSaveSlot(slot);
      if (checked.slotIndex === key) return checked;
    } catch { /* 其他槽位仍可独立读取 */ }
    rejected.add(key);
    return null;
  };
  const bundle = { ...value, slots: Array.from(value.slots, check), autoSave: check(value.autoSave, "auto") };
  // 全部不兼容时让其他镜像接管，不能把损坏的库当作一次新的清空操作。
  return { raw, bundle: rejected.size && !countFilledSlots(bundle) ? null : bundle, rejected };
}

async function readIdbSnapshot(): Promise<StoredSnapshot | null> {
  const db = await openIdb();
  if (!db) return null;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(SAVE_STORAGE_KEY);
      req.onsuccess = () => {
        try { resolve(inspectStored(req.result)); }
        catch { resolve(null); }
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

// 读取失败和确认不存在是两种情况。未读到快照时不能盲写覆盖已有记录。
async function writeIdbBundle(bundle: SaveBundle, expected: StoredSnapshot | null): Promise<"saved" | "failed" | "changed"> {
  if (!expected) return "failed";
  const db = await openIdb();
  if (!db) return "failed";
  return new Promise(resolve => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite"), store = tx.objectStore(IDB_STORE);
      let changed = false;
      tx.oncomplete = () => { db.close(); resolve("saved"); };
      tx.onabort = tx.onerror = () => { db.close(); resolve(changed ? "changed" : "failed"); };
      const get = store.get(SAVE_STORAGE_KEY);
      get.onsuccess = () => {
        if (JSON.stringify(get.result) !== expected.raw) { changed = true; tx.abort(); return; }
        // 保留无法加载的原库，与修复后的主记录同生效、同回滚。
        if (get.result !== undefined && (!expected.bundle || expected.rejected.size)) {
          store.add(get.result, `${SAVE_STORAGE_KEY}.recovery.${Date.now()}`);
        }
        store.put(bundle, SAVE_STORAGE_KEY);
      };
    } catch { db.close(); resolve("failed"); }
  });
}

// 读取失败时返回 null，确认库不存在时返回空快照。只有后者允许首次写入。
function readStoredJson(raw: string | null | undefined): StoredSnapshot | null {
  if (raw === undefined) return null;
  if (!raw) return { raw: undefined, bundle: null, rejected: new Set() };
  try { return inspectStored(JSON.parse(raw), raw); }
  catch { return { raw, bundle: null, rejected: new Set() }; }
}

function countFilledSlots(bundle: SaveBundle): number {
  let n = bundle.autoSave ? 1 : 0;
  for (const s of bundle.slots) if (s) n++;
  return n;
}

function pickBestBundle(candidates: Array<SaveBundle | null>): SaveBundle | null {
  let best: SaveBundle | null = null;
  for (const cand of candidates) {
    if (!cand) continue;
    if (!best) {
      best = cand;
      continue;
    }
    const bc = countFilledSlots(best);
    const cc = countFilledSlots(cand);
    // 删除最后一份存档也会产生有效的新版本，不能用更旧的非空镜像覆盖。
    const bt = Date.parse(best.updatedAt || "") || 0;
    const ct = Date.parse(cand.updatedAt || "") || 0;
    if (ct > bt || (ct === bt && cc > bc)) best = cand;
  }
  return best;
}

type SlotWrite = { key: SlotKey; value: SaveSlot | null };

function readLocalSnapshot(): StoredSnapshot | null {
  try {
    const ls = getBrowserStorage();
    return ls ? readStoredJson(ls.getItem(SAVE_STORAGE_KEY) ?? null) : null;
  } catch { return null; }
}

// 修复本地镜像前先留原件。IDB 事务已备份同一份内容时不重复占用浏览器配额。
function preserveOriginal(source: StoredSnapshot | null, archived?: string): boolean {
  if (!source) return false;
  if (!source.raw || source.raw === archived || (source.bundle && !source.rejected.size)) return true;
  try {
    const ls = getBrowserStorage();
    if (!ls) return false;
    const count = ls.length ?? 0;
    for (let i = 0; i <= count; i++) {
      const key = `${SAVE_STORAGE_KEY}.recovery.${i}`;
      const old = ls.getItem(key);
      if (old === source.raw) return true;
      if (old == null) { ls.setItem(key, source.raw); return true; }
    }
    return false;
  } catch { return false; }
}

function writeLocalBundle(json: string): boolean {
  try { const ls = getBrowserStorage(); if (!ls) return false; ls.setItem(SAVE_STORAGE_KEY, json); return true; }
  catch { return false; }
}

const at = (b: SaveBundle, k: SlotKey) => (k === "auto" ? b.autoSave : b.slots[k]) ?? null;

function latestBundle(file: StoredSnapshot | null, idb: StoredSnapshot | null, local: StoredSnapshot | null, live: SaveBundle | null = null): SaveBundle | null {
  const sources = [file, idb, local];
  const best = pickBestBundle([...sources.map(s => s?.bundle ?? null), live]);
  if (!best) return null;
  // 仅用其他来源中通过校验的对应槽位补缺，保留玩家主动删除的空位。
  const rejected = sources.find(s => s?.bundle === best)?.rejected ?? [];
  for (const key of rejected) {
    const mirror = pickBestBundle([...sources.map(s => s && !s.rejected.has(key) ? s.bundle : null), live]);
    if (!mirror) continue;
    if (key === "auto") best.autoSave = mirror.autoSave;
    else best.slots[key] = at(mirror, key);
  }
  return best;
}

function applySlots(base: SaveBundle, writes: SlotWrite[], heroId?: number): SaveBundle {
  const next = { ...base, slots: base.slots.slice(), heroId: heroId ?? base.heroId };
  for (const { key, value } of writes) {
    if (key === "auto") next.autoSave = value;
    else {
      if (key - next.slots.length > MAX_NEW_SLOT_GAP) throw new Error("目标槽位过远，请改用追加导入");
      while (next.slots.length <= key) next.slots.push(null);
      next.slots[key] = value;
    }
  }
  while (next.slots.length > SAVE_SLOTS_COUNT && !next.slots[next.slots.length - 1]) next.slots.pop();
  next.updatedAt = new Date(Math.max(Date.now(), (Date.parse(base.updatedAt) || 0) + 1)).toISOString();
  return next;
}

function checkTargets(bundle: SaveBundle, items: SlotExpectation[]): void {
  for (const { targetIndex, expected } of items) {
    if (expected === undefined) continue;
    const current = at(bundle, targetIndex);
    if (current !== expected && (!current || !expected || JSON.stringify(current) !== JSON.stringify(expected))) {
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
  await locks.request(SAVE_STORAGE_KEY, () => { started = true; return action(); })
    .catch(err => started ? Promise.reject(err) : local());
}

export class SaveStore {
  bundle: SaveBundle;

  constructor(bundle: SaveBundle) {
    if (!isSaveBundle(bundle)) throw new Error("不支持的存档库版本");
    this.bundle = bundle;
  }

  /**
   * 启动打开存盘库:
   * 检查原生持久文件、IndexedDB 与 localStorage 中的现代 JSON 存档，选取最新有效版本并同步；皆无则创建空白存档库。
   */
  static async open(hero = 0): Promise<SaveStore> {
    const [nativeRaw, idb] = await Promise.all([
      readNativeSavesJson(),
      readIdbSnapshot(),
    ]);
    const file = readStoredJson(nativeRaw), local = readLocalSnapshot();
    const bestBundle = latestBundle(file, idb, local);
    if (bestBundle) {
      const store = new SaveStore(bestBundle);
      const needsSync = (source: StoredSnapshot | null) => !source?.bundle || source.rejected.size > 0 || source.bundle.updatedAt !== bestBundle.updatedAt;
      const needsNative = getNativeStorage()?.writeSaves && needsSync(file);
      const needsBrowser = needsSync(idb) || needsSync(local);
      if (needsNative || needsBrowser) {
        await store.commitSlots([]).catch(e => console.warn("存档镜像同步失败:", e));
      }
      return store;
    }

    // 初次启动的空库没有进度，不能比暂时读不到的真实存档更新。
    const empty = createEmptyBundle(hero);
    empty.updatedAt = new Date(0).toISOString();
    if (local && !local.raw) writeLocalBundle(JSON.stringify(empty));
    return new SaveStore(empty);
  }

  /** 读取最新持久库，在整包上只改选中的键；手动恢复在后端确认前不修改内存、不报成功。 */
  private commitSlots(writes: SlotWrite[], heroId?: number, expected?: SlotExpectation[]): Promise<void> {
    return withSaveLock(async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        const [native, idb] = await Promise.all([readNativeSavesJson(), readIdbSnapshot()]);
        const file = readStoredJson(native), local = readLocalSnapshot();
        const latest = latestBundle(file, idb, local, this.bundle)!;
        if (expected) {
          checkTargets(this.bundle, expected);
          try { checkTargets(latest, expected); }
          catch (err) {
            this.adopt(latest);
            throw err;
          }
        }
        if (writes.length && writes.every(w => w.value === null && !at(latest, w.key))) {
          this.adopt(latest);
          return;
        }
        const candidate = writes.length ? applySlots(latest, writes, heroId) : latest;
        const ack = await writeIdbBundle(candidate, idb);
        if (ack === "changed") continue;
        const json = JSON.stringify(candidate);
        const archived = ack === "saved" && (!idb?.bundle || idb.rejected.size) ? idb?.raw : undefined;
        const lsOk = preserveOriginal(local, archived) && writeLocalBundle(json);
        const nativeOk = (candidate === file?.bundle && !file.rejected.size)
          || (preserveOriginal(file, archived) && await writeNativeSavesJson(json));
        if (ack !== "saved" && !lsOk && !nativeOk) throw new Error("没有可写的存储，进度未保存；请检查可用空间和存储权限后重试");
        this.adopt(candidate);
        return;
      }
      throw new Error("存档在其他窗口持续更新，请重新确认");
    });
  }

  private adopt(b: SaveBundle): void {
    this.bundle = { ...b, slots: b.slots.slice() };
  }

  getSlot(i: number): SaveSlot | null {
    return this.bundle.slots[i] ?? null;
  }

  async saveNamed(index: SlotKey, snapshot: NamedWorldState, extraTradeLogs: ExtraTradeLogRecord[] = []): Promise<SaveSlot> {
    assertSlotKey(index);
    const slot = createNamedSaveSlot(index, snapshot, extraTradeLogs);
    const writes = [{ key: index, value: slot }];
    // 页面挂起前保留同步抢救路径。配额不足时本地镜像可能落后于已确认的原生或 IDB 存档。
    if (index === "auto" && (!saveLocks()?.request || (typeof document !== "undefined" && document.visibilityState === "hidden"))) {
      const local = readLocalSnapshot();
      const base = latestBundle(null, null, local, this.bundle)!;
      if (preserveOriginal(local)) writeLocalBundle(JSON.stringify(applySlots(base, writes)));
    }
    await this.commitSlots(writes);
    return slot;
  }

  loadNamed(index: number | "auto"): NamedWorldState | null {
    const slot = index === "auto" ? this.bundle.autoSave : this.getSlot(index);
    if (!slot) return null;
    validateSaveSlot(slot);
    return namedWorldFromSave(slot.state);
  }

  async deleteSlot(i: SlotKey, expected?: SaveSlot): Promise<void> {
    assertSlotKey(i);
    await this.commitSlots([{ key: i, value: null }], undefined, [{ targetIndex: i, expected }]);
  }

  deleteAuto(): Promise<void> {
    return this.deleteSlot("auto");
  }

  restoreAuto(slot: SaveSlot): Promise<void> {
    return this.commitSlots([{ key: "auto", value: { ...validateSaveSlot(slot), slotIndex: "auto" } }],
      undefined, [{ targetIndex: "auto", expected: null }]);
  }

  loadSlotExtraTradeLogs(i: number): ExtraTradeLogRecord[] {
    return (this.bundle.slots[i]?.state.extraTradeLogs ?? []).map(r => ({ ...r }));
  }

  loadAutoExtraTradeLogs(): ExtraTradeLogRecord[] {
    return (this.bundle.autoSave?.state.extraTradeLogs ?? []).map(r => ({ ...r }));
  }

  /** 导出现代 JSON 存档。 */
  exportJson(opts: { pretty?: boolean; slotIndex?: number | "auto" } = {}): string {
    if (opts.slotIndex === "auto") {
      const slot = this.bundle.autoSave;
      if (!slot) throw new Error("自动存档为空");
      return JSON.stringify(slot, null, opts.pretty ? 2 : 0);
    }
    if (typeof opts.slotIndex === "number") {
      const slot = this.getSlot(opts.slotIndex);
      if (!slot) throw new Error(`槽位 ${opts.slotIndex + 1} 为空`);
      return JSON.stringify(slot, null, opts.pretty ? 2 : 0);
    }
    return JSON.stringify(this.bundle, null, opts.pretty ? 2 : 0);
  }

  /** 解析外部文档但不立即写入，供现代存盘界面让玩家自由挑选目标槽位 */
  inspectImportBuffer(data: Uint8Array | ArrayBuffer): InspectedImport {
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    const text = new TextDecoder("utf-8").decode(bytes);
    const parsed = parseSaveJson(text);
    if (isSaveBundle(parsed)) {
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

  /** 先校验整批，再一次性写入手动和自动档。 */
  private prepareImport(items: SaveImportItem[]): SaveSlot[] {
    const seen = new Set<SaveSlot["slotIndex"]>();
    return items.map(({ slot, targetIndex }) => {
      assertSlotKey(targetIndex);
      if (seen.has(targetIndex)) throw new Error("不能重复写入同一目标槽位");
      seen.add(targetIndex);
      return { ...validateSaveSlot(slot), slotIndex: targetIndex };
    });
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
}
