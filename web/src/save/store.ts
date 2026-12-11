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

async function readIdbBundle(): Promise<SaveBundle | null> {
  const db = await openIdb();
  if (!db) return null;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(SAVE_STORAGE_KEY);
      req.onsuccess = () => {
        const val = req.result;
        resolve(parseBundleSafe(JSON.stringify(val)));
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
async function writeIdbBundle(bundle: SaveBundle, expected?: SaveBundle | null): Promise<"saved" | "failed" | "changed"> {
  const db = await openIdb();
  if (!db) return "failed";
  return new Promise(resolve => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite"), store = tx.objectStore(IDB_STORE);
      let changed = false;
      tx.oncomplete = () => { db.close(); resolve("saved"); };
      tx.onabort = tx.onerror = () => { db.close(); resolve(changed ? "changed" : "failed"); };
      if (expected === undefined) { store.put(bundle, SAVE_STORAGE_KEY); return; }
      const get = store.get(SAVE_STORAGE_KEY);
      get.onsuccess = () => {
        const current = isSaveBundle(get.result) ? get.result : null;
        if (JSON.stringify(current) !== JSON.stringify(expected)) { changed = true; tx.abort(); }
        else store.put(bundle, SAVE_STORAGE_KEY);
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
    if (bc === 0 && cc > 0) { best = cand; continue; }
    if (cc === 0 && bc > 0) continue;
    const bt = Date.parse(best.updatedAt || "") || 0;
    const ct = Date.parse(cand.updatedAt || "") || 0;
    if (ct > bt || (ct === bt && cc > bc)) best = cand;
  }
  return best;
}

type SlotKey = SaveSlot["slotIndex"];
type SlotWrite = { key: SlotKey; value: SaveSlot | null };

function readLocalBundle(): SaveBundle | null {
  try { return parseBundleSafe(getBrowserStorage()?.getItem(SAVE_STORAGE_KEY) ?? null); } catch { return null; }
}

function writeLocalBundle(json: string): boolean {
  try { const ls = getBrowserStorage(); if (!ls) return false; ls.setItem(SAVE_STORAGE_KEY, json); return true; }
  catch { return false; }
}

const at = (b: SaveBundle, k: SlotKey) => (k === "auto" ? b.autoSave : b.slots[k]) ?? null;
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
  private fastWrites: Promise<unknown> = Promise.resolve();
  private mutation = 0;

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
    const [nativeRaw, idbBundle] = await Promise.all([
      readNativeSavesJson(),
      readIdbBundle(),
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

    const bestBundle = pickBestBundle([fileBundle, idbBundle, lsBundle]);
    if (bestBundle) {
      const store = new SaveStore(bestBundle);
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

    const empty = createEmptyBundle(hero);
    const store = new SaveStore(empty);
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
        const candidates = [idb, parseBundleSafe(native), readLocalBundle()].filter((b): b is SaveBundle => b !== null);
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

  private adopt(b: SaveBundle): void {
    this.bundle = { ...b, slots: b.slots.slice() };
  }

  getSlot(i: number): SaveSlot | null {
    return this.bundle.slots[i] ?? null;
  }

  saveNamed(index: number | "auto", snapshot: NamedWorldState, extraTradeLogs: ExtraTradeLogRecord[] = []): SaveSlot {
    const slot = createNamedSaveSlot(index, snapshot, extraTradeLogs);
    if (index === "auto") this.bundle.autoSave = slot;
    else {
      this.ensureSlotCapacity(index);
      this.bundle.slots[index] = slot;
    }
    this.persist([index]);
    return slot;
  }

  loadNamed(index: number | "auto"): NamedWorldState | null {
    const slot = index === "auto" ? this.bundle.autoSave : this.getSlot(index);
    if (!slot) return null;
    validateSaveSlot(slot);
    return namedWorldFromSave(slot.state);
  }

  private ensureSlotCapacity(index: number): void {
    while (this.bundle.slots.length <= index) {
      this.bundle.slots.push(null);
    }
  }

  deleteSlot(i: number | "auto"): void {
    if (i === "auto") { this.deleteAuto(); return; }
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

  restoreAuto(slot: SaveSlot): void {
    this.bundle.autoSave = { ...validateSaveSlot(slot), slotIndex: "auto" };
    this.persist(["auto"]);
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
