// save/store.ts — 现代无限槽位 JSON 存盘保存管理 (桌面/安卓原生文件主存盘 + IndexedDB + localStorage 同步 + 导入导出)
import { createEmptyBundle, createNamedSaveSlot, namedWorldFromSave, isSaveBundle, parseSaveJson, validateSaveSlot, SAVE_SLOTS_COUNT } from "./format.ts";
import type { SaveBundle, SaveSlot } from "./format.ts";
import type { NamedWorldState } from "../model/named_state.ts";
import type { ExtraTradeLogRecord } from "../model/world_helpers.ts";
import { getNativeStorage, readNativeSavesJson, writeNativeSavesJson } from "../platform/storage_bridge.ts";

export const SAVE_STORAGE_KEY = "uw2.saves.v4";
const IDB_NAME = "uw2-saves-v4-db";
const IDB_STORE = "bundles";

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
interface IdbSnapshot {
  // 事务比对使用读取时的原始内容。可用的存档库可能已剔除无法读取的槽位。
  raw: string | undefined;
  bundle: SaveBundle | null;
  rejected: SlotKey[];
}

function inspectIdb(value: unknown): IdbSnapshot {
  const raw = JSON.stringify(value);
  const rejected: SlotKey[] = [];
  if (!isSaveBundle(value)) return { raw, bundle: null, rejected };
  const check = (slot: SaveSlot | null, key: SlotKey): SaveSlot | null => {
    if (slot === null) return null;
    try { return validateSaveSlot(slot); }
    catch { rejected.push(key); return null; }
  };
  const bundle = { ...value, slots: value.slots.map(check), autoSave: check(value.autoSave, "auto") };
  // 全部不兼容时让其他镜像接管，不能把损坏的库当作一次新的清空操作。
  return { raw, bundle: rejected.length && !countFilledSlots(bundle) ? null : bundle, rejected };
}

async function readIdbSnapshot(): Promise<IdbSnapshot | null> {
  const db = await openIdb();
  if (!db) return null;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(SAVE_STORAGE_KEY);
      req.onsuccess = () => {
        try { resolve(inspectIdb(req.result)); }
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
async function writeIdbBundle(bundle: SaveBundle, expected: IdbSnapshot | null): Promise<"saved" | "failed" | "changed"> {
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
        if (get.result !== undefined && (!expected.bundle || expected.rejected.length)) {
          store.add(get.result, `${SAVE_STORAGE_KEY}.recovery.${Date.now()}`);
        }
        store.put(bundle, SAVE_STORAGE_KEY);
      };
    } catch { db.close(); resolve("failed"); }
  });
}

function parseBundleSafe(raw: string | null): SaveBundle | null {
  if (!raw) return null;
  try {
    const parsed = parseSaveJson(raw);
    return isSaveBundle(parsed) ? parsed : null;
  } catch {
    return null;
  }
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

function readLocalBundle(): SaveBundle | null {
  try { return parseBundleSafe(getBrowserStorage()?.getItem(SAVE_STORAGE_KEY) ?? null); } catch { return null; }
}

function writeLocalBundle(json: string): boolean {
  try { const ls = getBrowserStorage(); if (!ls) return false; ls.setItem(SAVE_STORAGE_KEY, json); return true; }
  catch { return false; }
}

const at = (b: SaveBundle, k: SlotKey) => (k === "auto" ? b.autoSave : b.slots[k]) ?? null;

function latestBundle(file: SaveBundle | null, idb: IdbSnapshot | null, local: SaveBundle | null, live: SaveBundle | null = null): SaveBundle | null {
  const db = idb?.bundle ?? null;
  if (db && idb?.rejected.length) {
    // 只补校验失败的槽位，保留玩家主动删除的空位。
    const mirror = pickBestBundle([file, local, live]);
    if (mirror) for (const key of idb.rejected) {
      if (key === "auto") db.autoSave = mirror.autoSave;
      else db.slots[key] = at(mirror, key);
    }
  }
  return pickBestBundle([file, db, local, live]);
}

function applySlots(base: SaveBundle, writes: SlotWrite[], heroId?: number): SaveBundle {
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

function checkTargets(bundle: SaveBundle, items: SaveImportItem[]): void {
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
    const ls = getBrowserStorage();
    const [nativeRaw, idb] = await Promise.all([
      readNativeSavesJson(),
      readIdbSnapshot(),
    ]);
    const fileBundle = parseBundleSafe(nativeRaw);
    const lsBundle = (() => {
      if (!ls) return null;
      try {
        return parseBundleSafe(ls.getItem(SAVE_STORAGE_KEY));
      } catch (e) {
        console.warn("读取 uw2.saves.v4 失败，尝试回退:", e);
        return null;
      }
    })();

    const bestBundle = latestBundle(fileBundle, idb, lsBundle);
    if (bestBundle) {
      const store = new SaveStore(bestBundle);
      const needsNative = Boolean(getNativeStorage()?.writeSaves && bestBundle !== fileBundle);
      const needsBrowser =
        !idb?.bundle || idb.rejected.length > 0 ||
        !lsBundle ||
        idb.bundle.updatedAt !== bestBundle.updatedAt ||
        lsBundle.updatedAt !== bestBundle.updatedAt;
      if (needsNative || needsBrowser) {
        await store.commitSlots([]).catch(e => console.warn("存档镜像同步失败:", e));
      }
      return store;
    }

    // 初次启动的空库没有进度，不能比暂时读不到的真实存档更新。
    const empty = createEmptyBundle(hero);
    empty.updatedAt = new Date(0).toISOString();
    writeLocalBundle(JSON.stringify(empty));
    return new SaveStore(empty);
  }

  /** 读取最新持久库，在整包上只改选中的键；手动恢复在后端确认前不修改内存、不报成功。 */
  private commitSlots(writes: SlotWrite[], heroId?: number, expected?: SaveImportItem[]): Promise<void> {
    return withSaveLock(async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        const [native, idb] = await Promise.all([readNativeSavesJson(), readIdbSnapshot()]);
        const file = parseBundleSafe(native);
        const latest = latestBundle(file, idb, readLocalBundle(), this.bundle)!;
        if (expected) {
          checkTargets(this.bundle, expected);
          try { checkTargets(latest, expected); }
          catch (err) {
            this.adopt(latest);
            throw err;
          }
        }
        const candidate = writes.length ? applySlots(latest, writes, heroId) : latest;
        const ack = await writeIdbBundle(candidate, idb);
        if (ack === "changed") continue;
        const json = JSON.stringify(candidate);
        const lsOk = writeLocalBundle(json);
        const nativeOk = candidate === file || await writeNativeSavesJson(json);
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
    const slot = createNamedSaveSlot(index, snapshot, extraTradeLogs);
    const writes = [{ key: index, value: slot }];
    // 页面挂起前保留同步抢救路径。配额不足时本地镜像可能落后于已确认的原生或 IDB 存档。
    if (index === "auto" && (!saveLocks()?.request || (typeof document !== "undefined" && document.visibilityState === "hidden"))) {
      const base = pickBestBundle([this.bundle, readLocalBundle()])!;
      writeLocalBundle(JSON.stringify(applySlots(base, writes)));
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

  async deleteSlot(i: SlotKey): Promise<void> {
    if (i !== "auto" && (i < 0 || i >= this.bundle.slots.length)) return;
    await this.commitSlots([{ key: i, value: null }]);
  }

  deleteAuto(): Promise<void> {
    return this.deleteSlot("auto");
  }

  restoreAuto(slot: SaveSlot): Promise<void> {
    return this.commitSlots([{ key: "auto", value: { ...validateSaveSlot(slot), slotIndex: "auto" } }]);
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
      if (targetIndex !== "auto" && (!Number.isSafeInteger(targetIndex) || targetIndex < 0 || targetIndex >= 0xffffffff)) {
        throw new Error("目标槽位无效");
      }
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
