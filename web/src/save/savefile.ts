// savefile.ts — 存盘界面 (阶段 3: 浏览器端改以现代 uw2-save-v2 JSON 保存，只读导入原版 KOUKAI2.DAT)
import { STATE_SIZE } from "../model/state.ts";
import type { ExtraTradeLogRecord } from "../model/world_helpers.ts";
import { SaveStore } from "./store.ts";

export const HEADER_OFF = 1, HEADER_SIZE = 15, SLOTS = 10, SLOT_OFF = 0x97, SLOT_SIZE = STATE_SIZE;
export const FILE_SIZE = SLOT_OFF + SLOTS * SLOT_SIZE;
const KEY = "uw2.KOUKAI2.DAT";

function toB64(u8: Uint8Array): string {
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromB64(s: string): Uint8Array {
  const bin = atob(s), u = new Uint8Array(bin.length);
  for (let i = 0; i < u.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}

export class SaveFile {
  b: Uint8Array;
  store: SaveStore | null;

  constructor(bytes: Uint8Array, store: SaveStore | null = null) {
    this.b = bytes;
    this.store = store;
  }

  static async open(ASSETS: string, initState: Uint8Array, schema?: unknown, codec?: unknown): Promise<SaveFile> {
    if (schema && codec) {
      const store = await SaveStore.open(ASSETS, initState, schema as never, codec as never);
      const b = new Uint8Array(FILE_SIZE);
      b[0] = store.bundle.heroId & 0xff;
      b.set(store.buildLegacyHeaders(), HEADER_OFF);
      return new SaveFile(b, store);
    }
    const st = typeof localStorage !== "undefined" ? localStorage.getItem(KEY) : null;
    if (st) return new SaveFile(fromB64(st));
    try {
      const r = await fetch(ASSETS + "/save/KOUKAI2.DAT");
      if (r.ok) {
        const f = new SaveFile(new Uint8Array(await r.arrayBuffer()));
        f.flush();
        return f;
      }
    } catch { /* 无档 */ }
    return SaveFile.create(initState);
  }

  static create(initState: Uint8Array): SaveFile {
    const b = new Uint8Array(FILE_SIZE);
    b[0] = initState[0x12b5 - 0x0ca4];
    for (let i = 0; i < SLOTS; i++) b.set(initState.subarray(0, SLOT_SIZE), SLOT_OFF + i * SLOT_SIZE);
    const f = new SaveFile(b);
    f.flush();
    return f;
  }

  flush(): void {
    if (this.store) { this.store.persist(); return; }
    try { localStorage.setItem(KEY, toB64(this.b)); } catch { /* 配额不足等: 仅保留于内存 */ }
  }

  headers(): Uint8Array {
    if (this.store) return this.store.buildLegacyHeaders();
    return this.b.slice(HEADER_OFF, HEADER_OFF + SLOTS * HEADER_SIZE);
  }

  header(i: number): Uint8Array {
    if (this.store) {
      const all = this.store.buildLegacyHeaders();
      return all.subarray(i * HEADER_SIZE, (i + 1) * HEADER_SIZE);
    }
    return this.b.subarray(HEADER_OFF + i * HEADER_SIZE, HEADER_OFF + (i + 1) * HEADER_SIZE);
  }

  slot(i: number): Uint8Array {
    if (this.store) return this.store.loadSlotBytes(i);
    return this.b.subarray(SLOT_OFF + i * SLOT_SIZE, SLOT_OFF + (i + 1) * SLOT_SIZE);
  }

  slotExtraTradeLogs(i: number | "auto"): ExtraTradeLogRecord[] {
    if (this.store) return i === "auto" ? this.store.loadAutoExtraTradeLogs() : this.store.loadSlotExtraTradeLogs(i);
    return [];
  }

  slotCampaign(i: number | "auto"): "uw2" | "gaiden" {
    if (this.store) return i === "auto" ? this.store.loadAutoCampaign() : this.store.loadSlotCampaign(i);
    return "uw2";
  }

  slotExtBytes(i: number | "auto"): Uint8Array | null {
    if (this.store) return i === "auto" ? this.store.loadAutoExtBytes() : this.store.loadSlotExtBytes(i);
    return null;
  }

  writeSlot(
    i: number,
    header15: Uint8Array | null | undefined,
    state: Uint8Array,
    extraTradeLogs?: Parameters<SaveStore["saveSlot"]>[3],
    meta?: Parameters<SaveStore["saveSlot"]>[4],
  ): void {
    if (this.store) {
      this.store.saveSlot(i, state.subarray(0, SLOT_SIZE), header15 ?? undefined, extraTradeLogs, meta);
      if (i >= 0 && i < SLOTS) {
        if (header15) this.b.set(header15, HEADER_OFF + i * HEADER_SIZE);
        else this.b.set(this.store.buildLegacyHeaders(), HEADER_OFF);
      }
      return;
    }
    if (!header15) return;
    this.b.set(header15, HEADER_OFF + i * HEADER_SIZE);
    this.b.set(state.subarray(0, SLOT_SIZE), SLOT_OFF + i * SLOT_SIZE);
    this.flush();
  }

  deleteSlot(i: number | "auto"): void {
    if (!this.store) return;
    if (i === "auto") {
      this.store.deleteAuto();
      return;
    }
    this.store.deleteSlot(i);
    this.b.set(this.store.buildLegacyHeaders(), HEADER_OFF);
  }

  restoreAuto(slot: Parameters<SaveStore["restoreAuto"]>[0]): void {
    if (!this.store) return;
    this.store.restoreAuto(slot);
  }

  exportJson(opts?: Parameters<SaveStore["exportJson"]>[0]): string {
    if (!this.store) throw new Error("SaveFile 尚未連接 JSON SaveStore");
    return this.store.exportJson(opts);
  }

  async ensureGaidenImportContext(preloaded?: unknown): Promise<unknown> {
    if (!this.store) return undefined;
    return this.store.ensureGaidenImportContext(preloaded as never);
  }

  inspectImportBuffer(data: ArrayBuffer | Uint8Array) {
    if (!this.store) throw new Error("SaveFile 尚未連接 JSON SaveStore");
    return this.store.inspectImportBuffer(data);
  }

  importSlots(items: Parameters<SaveStore["importSlots"]>[0], heroId?: number): number {
    if (!this.store) throw new Error("SaveFile 尚未連接 JSON SaveStore");
    const count = this.store.importSlots(items, heroId);
    this.b[0] = this.store.bundle.heroId & 0xff;
    this.b.set(this.store.buildLegacyHeaders(), HEADER_OFF);
    return count;
  }

  async importSlotsDurably(items: Parameters<SaveStore["importSlots"]>[0], heroId?: number): Promise<number> {
    if (!this.store) throw new Error("SaveFile 尚未连接 JSON SaveStore");
    try { return await this.store.importSlotsDurably(items, heroId); }
    finally {
      this.b[0] = this.store.bundle.heroId & 0xff;
      this.b.set(this.store.buildLegacyHeaders(), HEADER_OFF);
    }
  }

  async importBufferDurably(data: ArrayBuffer | Uint8Array, targetSlot?: number) {
    if (!this.store) throw new Error("SaveFile 尚未连接 JSON SaveStore");
    try { return await this.store.importBufferDurably(data, targetSlot); }
    finally {
      this.b[0] = this.store.bundle.heroId & 0xff;
      this.b.set(this.store.buildLegacyHeaders(), HEADER_OFF);
    }
  }

  importBuffer(data: ArrayBuffer | Uint8Array, targetSlot?: number) {
    if (!this.store) throw new Error("SaveFile 尚未連接 JSON SaveStore");
    const res = this.store.importBuffer(data, targetSlot);
    this.b[0] = this.store.bundle.heroId & 0xff;
    this.b.set(this.store.buildLegacyHeaders(), HEADER_OFF);
    return res;
  }
}
