// game/scenario_adapter.ts — 剧本 VM 的内存地址桥接层
import { legacyGaidenPersonName, nameItems } from "../data/name_items.ts";
// 把 SNR 剧本对原版 DS 地址的读写 (rd8/wr8/rd16/wr16 与 31f0b 记录表索引) 独立封装,
// 让阶段 3–5 切换至纯 JSON 状态对象时, 只需替换此适配器而无需改动剧本指令解释器。
import { DS } from "../model/schema_views.ts";
import { mainColonyBytes } from "../text/main_text.ts";
import { WorkDS } from "../model/flags.ts";
import { heroOrDockSlot } from "../model/world_helpers.ts";

export interface ScenarioEnv {
  readonly name: string;
  readonly ch: number;
  readonly flags: number;
  readonly vars: number;
  readonly event: number;
  readonly portMax: number;
  readonly addTime: boolean;
}

export const ENV_COMMON: ScenarioEnv = { name: "SNR0", ch: DS.COMMON_CHAP, flags: 0x0d60, vars: WorkDS.KINDS, event: 0x0de6, portMax: 0x82, addTime: false };
export const ENV_HERO: ScenarioEnv = { name: "SNRn", ch: DS.HERO_CHAP, flags: 0x0cd6, vars: 0x0cde, event: 0x0d5c, portMax: 0x64, addTime: true };

export const SC_STRBUF = 0x041e;
export const SC_STRLEN = 0x100;
export const SC_COLONY = 0xbb64;
export const SC_GOODS_BUF = 0xbc20;
export const SC_GOODS_LEN = 0x20;

// 31f0b 记录种类 → [基底, 每笔大小] (7 = 舰队船位, 18 = COLONY.DAT 记录, 另行处理)
export const SC_KINDS: ReadonlyArray<readonly [number, number] | null> = [
  [DS.TBL_COUNTRY, 0x20], [DS.TBL_HERO_DATA, 0x0e], [DS.MONEY, 0], [DS.TBL_PERSON, 0x32],
  [DS.TBL_NOBLE, 0x16], [DS.TBL_BARMAID, 0x13], [DS.DAYS_AT_SEA, 0], null,
  [DS.TBL_FLEET, 0x85], [DS.TBL_CREW_SLOT, 0x1e], [DS.TBL_SHIP, 0x16], [DS.TBL_SHIP_TYPE, 0x0c],
  [DS.TBL_PORT, 0x16], [DS.TBL_PORT_ECONOMY, 0x25], [DS.TBL_REGION_PRICE, 0x80], [DS.TBL_USED_SHIP_CACHE, 8],
  [DS.TBL_DISCOVERY, 7], [DS.TBL_ITEM, 0x14], null, [0xbd06, 2],
];

export class ScenarioMemoryAdapter {
  readonly c: any;
  readonly extra = new Uint8Array(0x10000);
  readonly str = new Uint8Array(SC_STRLEN);
  readonly onTodo: (msg: string) => void;
  /** 外传 UTF-8 字符串指针侧表 (供 $rNN 展开无损显示简体商品名/殖民地名) */
  readonly utf8Ptrs = new Map<number, string>();

  constructor(ctx: any, onTodo: (msg: string) => void) {
    this.c = ctx;
    this.onTodo = onTodo;
  }
  get st() { return this.c.state; }
  get isGaiden(): boolean { return this.st?.campaign === "gaiden"; }

  clearEvent(env: ScenarioEnv): void {
    this.st.set16(env.event, 0);
    if (this.isGaiden) {
      const a = (env === ENV_HERO ? DS.EXT_HERO_VARS : DS.EXT_COMMON_VARS) + 63 * 4;
      this.wr32(a, 0);
    }
  }
  getChapter(env: ScenarioEnv): { chap: number; sec: number } {
    return { chap: this.st.u8(env.ch), sec: this.st.u8(env.ch + 1) };
  }
  setChapter(env: ScenarioEnv, chap: number, sec: number): void {
    this.st.set8(env.ch, chap);
    this.st.set8(env.ch + 1, sec);
  }

  private stateEnd(): number {
    return this.isGaiden ? DS.EXT_STATE_END : DS.STATE_END;
  }

  private syncGaidenPersonName(a: number, nameIdx: number): void {
    const names = this.c.gaidenAssets?.personNames;
    if (!names) return;
    const off = a - DS.EXT_PERSON_NAMES;
    const personIdx = off >> 1;
    const isFamily = (off & 1) === 1;
    if (personIdx < 0 || personIdx >= 120) return;
    const strTrad = legacyGaidenPersonName(names, nameIdx, isFamily ? "family" : "given");
    const personAddr = this.st.model.person(personIdx).addr + (isFamily ? 0x0d : 0x00);
    if (this.c.font?.encode) {
      try {
        const enc = this.c.font.encode(strTrad);
        for (let k = 0; k < 13; k++) {
          const b = k < 12 && k < enc.length ? enc[k] : 0;
          this.st.set8(personAddr + k, b);
        }
      } catch {
        // 忽略个别字库缺字
      }
    }
  }

  rd8(a: number): number {
    a &= 0xffff;
    if (a >= DS.STATE_BASE && a < this.stateEnd()) return this.st.u8(a);
    if (a >= SC_STRBUF && a < SC_STRBUF + SC_STRLEN) return this.str[a - SC_STRBUF];
    if (a >= 0x0532 && a < 0x0536) {
      const r = this.c.rt;
      return [r.year, r.month, r.day, r.time][a - 0x0532] & 0xff;
    }
    if (a >= 0x0538 && a < 0x0538 + 0x100) {
      const p = this.c.persons || [], i = (a - 0x0538) >> 1;
      return ((p[i] ?? 0) >> ((a & 1) * 8)) & 0xff;
    }
    if (a >= SC_COLONY && a < SC_COLONY + 0xb1) return this.extra[a];
    if (a >= SC_GOODS_BUF && a < SC_GOODS_BUF + SC_GOODS_LEN) return this.extra[a];
    if (!this.isGaiden && a >= 0xbd06 && a < 0xbd06 + 128) {
      const off = a - 0xbd06;
      if ((off & 1) === 0) this.goodsNameRead(off >> 1);
      return (SC_GOODS_BUF >> ((off & 1) * 8)) & 0xff;
    }
    this.onTodo("劇本讀取 DS:" + a.toString(16));
    return this.extra[a];
  }

  wr8(a: number, v: number): void {
    a &= 0xffff; v &= 0xff;
    if (a >= DS.STATE_BASE && a < this.stateEnd()) {
      this.st.set8(a, v);
      if (this.isGaiden && a >= DS.EXT_PERSON_NAMES && a < DS.EXT_PERSON_NAMES + 240) {
        this.syncGaidenPersonName(a, v);
      }
      return;
    }
    if (a >= SC_STRBUF && a < SC_STRBUF + SC_STRLEN) { this.str[a - SC_STRBUF] = v; return; }
    if (a >= 0x0532 && a < 0x0536) {
      this.c.rt[["year", "month", "day", "time"][a - 0x0532]] = v;
      return;
    }
    if (a >= SC_GOODS_BUF && a < SC_GOODS_BUF + SC_GOODS_LEN) { this.extra[a] = v; return; }
    this.onTodo("劇本寫入 DS:" + a.toString(16));
    this.extra[a] = v;
  }

  rd16(a: number): number { return this.rd8(a) | (this.rd8(a + 1) << 8); }
  wr16(a: number, v: number): void { this.wr8(a, v); this.wr8(a + 1, v >> 8); }

  rd32(a: number): number {
    return (this.rd8(a) | (this.rd8(a + 1) << 8) | (this.rd8(a + 2) << 16) | (this.rd8(a + 3) << 24)) | 0;
  }
  wr32(a: number, v: number): void {
    this.wr8(a, v & 0xff);
    this.wr8(a + 1, (v >> 8) & 0xff);
    this.wr8(a + 2, (v >> 16) & 0xff);
    this.wr8(a + 3, (v >> 24) & 0xff);
  }

  colonyRead(i: number): void {
    const c = this.c, col = c.portAssets?.colony;
    if (!col || i >= col.length) return;
    const raw = col[i];
    if (raw && typeof raw === "object" && "description" in raw) {
      this.extra.set(mainColonyBytes(c.font, raw), SC_COLONY);
      return;
    }
    if (raw && typeof raw === "object") {
      // 外传 COLONY 对象: { name, icon, desc, nameTrad, descTrad }
      const nameTrad = raw.nameTrad ?? raw.name ?? "";
      const descTrad = raw.descTrad ?? raw.desc ?? "";
      this.utf8Ptrs.set(SC_COLONY, raw.name ?? nameTrad);
      for (let k = 0; k < 0xb1; k++) this.extra[SC_COLONY + k] = 0;
      if (c.font?.encode) {
        const nb = c.font.encode(nameTrad);
        for (let k = 0; k < Math.min(14, nb.length); k++) this.extra[SC_COLONY + k] = nb[k];
        const db = c.font.encode(descTrad);
        for (let k = 0; k < Math.min(0xb1 - 16, db.length); k++) this.extra[SC_COLONY + 16 + k] = db[k];
      }
      this.extra[SC_COLONY + 15] = (raw.icon ?? 0) & 0xff;
      return;
    }
    const r = (c._colony ??= [])[i] ??= c.font.encode(raw);
    for (let k = 0; k < 0xb1; k++) this.extra[SC_COLONY + k] = r[k] ?? 0;
  }

  goodsNameRead(i: number): void {
    const gaidenName = this.c.gaidenAssets?.goodsNames?.entries[i];
    const uwName = this.isGaiden ? "" : nameItems(this.c, "goods")[i] ?? "";
    const utf8 = this.isGaiden ? gaidenName?.name ?? "" : uwName;
    const trad = this.isGaiden ? gaidenName?.legacyName ?? utf8 : uwName;
    this.utf8Ptrs.set(SC_GOODS_BUF, utf8);
    for (let k = 0; k < SC_GOODS_LEN; k++) this.extra[SC_GOODS_BUF + k] = 0;
    if (this.c.font?.encode && trad) {
      try {
        const enc = this.c.font.encode(trad);
        for (let k = 0; k < Math.min(SC_GOODS_LEN - 1, enc.length); k++) {
          this.extra[SC_GOODS_BUF + k] = enc[k];
        }
      } catch {
        // 忽略个别字库缺字
      }
    }
  }

  recordAddr(kind: number, i: number, field: number): number {
    if (kind === 2 && field === 100) {
      return this.st.model.heroPerson().addr & 0xffff;
    }
    if (kind === 3 && field === 100) {
      return (DS.EXT_PERSON_NAMES + i * 2) & 0xffff;
    }
    if (kind === 3 && field === 101) {
      return (DS.EXT_PERSON_NAMES + i * 2 + 1) & 0xffff;
    }
    if (this.isGaiden) {
      if (kind === 4 && i >= 20) return (DS.EXT_NOBLE_BASE + (i - 20) * 0x16 + field) & 0xffff;
      if (kind === 10 && i >= 65) return (DS.EXT_SHIP_BASE + (i - 65) * 0x16 + field) & 0xffff;
      if (kind === 11 && i >= 25) return (DS.EXT_SHIP_TYPE_BASE + (i - 25) * 0x0c + field) & 0xffff;
      if (kind === 19) {
        this.goodsNameRead(i);
        return (SC_GOODS_BUF + field) & 0xffff;
      }
    }
    let base = 0;
    if (kind === 7) {
      base = heroOrDockSlot(this.st.model, i).addr;
    } else if (kind === 18) {
      this.colonyRead(i);
      base = SC_COLONY;
    } else if (kind < 20) {
      const ent = SC_KINDS[kind];
      if (ent) base = ent[0] + ent[1] * i;
    }
    return (base + field) & 0xffff;
  }
}
