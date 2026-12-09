// state.ts — 游戏状态 (原版 DGROUP 0x0CA4..0x8D18 的镜像, 0x8074 bytes)
// 原版把所有可存盘的游戏状态放在 DS:0CA4 起的连续区域, 存盘就是把这块原样写进 KOUKAI2.DAT。
// 这里以「原版 DS 地址」访问, 方便与逆向笔记逐一对照; 之后会逐步加上具名访问器 (港口/人物/船只...)。
import type { UserPrefs } from "../core/prefs.ts";
import { WorldModel, DS } from "../model/schema_views.ts";
import type { ExtraTradeLogRecord } from "../model/world_helpers.ts";
import type { SchemaJson, SchemaTable } from "./data.ts";

export const STATE_BASE = DS.STATE_BASE;
export const STATE_END = DS.STATE_END;
export const STATE_SIZE = STATE_END - STATE_BASE;   // 0x8074
export const STATE_LOAD_SIZE = 0x8a18 - STATE_BASE;    // 读档时直接覆盖 DS 的部分 (0x7D74); 其后 0x300 bytes 读入缓冲 [0c8e]
export const EXT_STATE_END = DS.EXT_STATE_END;         // 0x9200
export const EXT_TAIL_SIZE = EXT_STATE_END - STATE_END; // 0x4E8 (1256 bytes 外传扩展表与状态)

export class GameState {
  b: Uint8Array;
  extBuf: Uint8Array;
  campaign: "uw2" | "gaiden";
  schema: SchemaJson | null;
  T: Record<string, SchemaTable>;
  _model: WorldModel | null;
  _prefs?: UserPrefs;
  extraTradeLogs: ExtraTradeLogRecord[];
  private readonly saveProjections = new Set<(model: WorldModel) => void>();

  // schema: assets/data/schema.json (可省略; 提供时可用表名/字段名访问)
  constructor(bytes?: Uint8Array | null, schema: SchemaJson | null = null) {
    this.b = new Uint8Array(STATE_SIZE);
    if (bytes) this.b.set(bytes.subarray(0, STATE_SIZE));
    this.extBuf = new Uint8Array(EXT_TAIL_SIZE);
    this.campaign = "uw2";
    this.schema = schema;
    this.T = schema ? Object.fromEntries(schema.tables.map(t => [t.name, t])) : {};
    this._model = null;
    this.extraTradeLogs = [];
  }

  setCampaign(campaign: string): void {
    this.campaign = campaign === "gaiden" ? "gaiden" : "uw2";
  }

  /** 强类型具名状态访问层 (零拷贝代理到底层 Uint8Array) */
  get model(): WorldModel {
    return (this._model ??= new WorldModel(this));
  }

  /** 编辑器可在存档副本上还原尚未结清的字段，不回滚其他已提交的进度。 */
  projectSaveBytes(project: (model: WorldModel) => void): () => void {
    this.saveProjections.add(project);
    return () => { this.saveProjections.delete(project); };
  }

  exportSaveBytes(): Uint8Array {
    if (!this.saveProjections.size) return this.b;
    const copy = new GameState(this.b, this.schema);
    copy.setCampaign(this.campaign);
    copy.extBuf.set(this.extBuf);
    for (const project of this.saveProjections) project(copy.model);
    return copy.b;
  }

  /** 导出外传扩展状态快照 (仅 campaign === "gaiden" 时非空) */
  exportExtBytes(): Uint8Array | null { return this.campaign === "gaiden" ? this.extBuf.slice() : null; }

  /** 从外传扩展快照恢复 */
  loadExtBytes(extBytes: Uint8Array | null | undefined): void {
    this.extBuf.fill(0);
    if (extBytes && extBytes.length) this.extBuf.set(extBytes.subarray(0, EXT_TAIL_SIZE));
  }

  /** 从档槽字节恢复游戏状态，返回附加工作缓冲 [0c8e] */
  loadSaveBytes(slot: Uint8Array): Uint8Array {
    this.saveProjections.clear();
    this.b.set(slot.subarray(0, STATE_LOAD_SIZE));
    const tail = slot.slice(STATE_LOAD_SIZE);
    this.b.set(tail, STATE_LOAD_SIZE);
    this.extraTradeLogs = [];
    return tail;
  }

  /** 重置为初始游戏状态快照 */
  resetFromSnapshot(initState: Uint8Array, extSnapshot: Uint8Array | null = null): void {
    this.saveProjections.clear();
    this.b.set(initState.subarray(0, this.b.length));
    this.extBuf.fill(0);
    if (extSnapshot) this.extBuf.set(extSnapshot.subarray(0, EXT_TAIL_SIZE));
    this.extraTradeLogs = [];
  }

  // ---- 以下保留供 scenario_adapter / schema_views / emulator 回归脚本兼容 ----
  rec(table: string, i: number): number {
    const t = this.T[table];
    if (!t || i < 0 || i >= t.count) throw new Error(`${table}[${i}]`);
    return t.ds + i * t.stride;
  }

  // 以字段名读写数值字段 (u8 / u16, 数组字段用 k)
  field(table: string, i: number, name: string, k = 0): number {
    const f = this.T[table].fields.find(fld => fld.name === name);
    if (!f) throw new Error(`Unknown field ${table}.${name}`);
    const a = this.rec(table, i) + f.off;
    return f.type === "u16" ? this.u16(a + k * 2) : this.u8(a + k);
  }

  setField(table: string, i: number, name: string, v: number, k = 0): void {
    const f = this.T[table].fields.find(fld => fld.name === name);
    if (!f) throw new Error(`Unknown field ${table}.${name}`);
    const a = this.rec(table, i) + f.off;
    if (f.type === "u16") this.set16(a + k * 2, v);
    else this.set8(a + k, v);
  }

  static inRange(ds: number): boolean { return ds >= STATE_BASE && ds < EXT_STATE_END; }

  u8(ds: number): number {
    if (ds >= STATE_END && ds < EXT_STATE_END) return this.extBuf[ds - STATE_END];
    return this.b[ds - STATE_BASE];
  }

  set8(ds: number, v: number): void {
    if (ds >= STATE_END && ds < EXT_STATE_END) {
      this.extBuf[ds - STATE_END] = v & 0xff;
      return;
    }
    this.b[ds - STATE_BASE] = v & 0xff;
  }

  u16(ds: number): number {
    if (ds >= STATE_END && ds < EXT_STATE_END - 1) {
      const o = ds - STATE_END;
      return this.extBuf[o] | (this.extBuf[o + 1] << 8);
    }
    const o = ds - STATE_BASE;
    return this.b[o] | (this.b[o + 1] << 8);
  }

  set16(ds: number, v: number): void {
    if (ds >= STATE_END && ds < EXT_STATE_END - 1) {
      const o = ds - STATE_END;
      this.extBuf[o] = v & 0xff;
      this.extBuf[o + 1] = (v >> 8) & 0xff;
      return;
    }
    const o = ds - STATE_BASE;
    this.b[o] = v & 0xff;
    this.b[o + 1] = (v >> 8) & 0xff;
  }

  bytes(ds: number, n: number): Uint8Array {
    if (ds >= STATE_END && ds < EXT_STATE_END) {
      const o = ds - STATE_END;
      return this.extBuf.subarray(o, o + n);
    }
    const o = ds - STATE_BASE;
    return this.b.subarray(o, o + n);
  }

  cstr(ds: number): Uint8Array {
    if (ds >= STATE_END && ds < EXT_STATE_END) {
      const o = ds - STATE_END;
      let e = o;
      while (e < this.extBuf.length && this.extBuf[e]) e++;
      return this.extBuf.subarray(o, Math.min(e + 1, this.extBuf.length));
    }
    const o = ds - STATE_BASE;
    let e = o;
    while (this.b[e]) e++;
    return this.b.subarray(o, e + 1);
  }   // 含结尾 0

  // ---- 已确认的字段 ----
  get options(): number { return this.u8(0x0ca4); }          // [0ca4] 环境设置比特: 1 动画效果, 4 背景音乐, 8 效果音 ...
  set options(v: number) { this.set8(0x0ca4, v); }
  get year(): number { return this.u8(0x0caa); }              // [0caa..0cad] 年(相对)/月/日/时刻 — 读档后拷贝到 [0532..0535]
  get month(): number { return this.u8(0x0cab); }
  get day(): number { return this.u8(0x0cac); }
  get time(): number { return this.u8(0x0cad); }
  get port(): number { return this.u8(0x0cae); }              // [0cae] 目前港口, 0xFF = 海上
  get weather(): number { return this.u8(0x0cb3); }           // [0cb3] 天候
  get hero(): number { return this.u8(0x12b5); }              // [12b5] 主角编号 (0..5)

  // seg0:5c9a 港口 DS:5F54 + n*16h (+4 = 港名); seg0:5bf8 人物 DS:12B6 + n*32h
  portRecord(n: number): number { return 0x5f54 + n * 0x16; }
  portName(n: number): Uint8Array { return this.cstr(this.portRecord(n) + 4); }
  personRecord(n: number): number { return 0x12b6 + n * 0x32; }
}
