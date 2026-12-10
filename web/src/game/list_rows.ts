// ui/list_rows.ts — 清单各种类（kind）的行文字（MAIN.EXE 0fea:5bd0 清单组件的行格式化子函数）
// 每种行格式写进一个 TextSink：现代清单用 ctx.composeText 直接得到字符串，不经过文字主控台。
// 返回值是原版的列宽（字元数），原版用它在行尾补空格。
import { assetCstr } from "../platform/asset_text.ts";
import type { TextSink } from "../ports/context.ts";
import type { Font } from "../text/font.ts";
import { mainColonyBytes, type MainColony } from "../text/main_text.ts";
import { GameConst, ItemFlag } from "../model/flags.ts";
import { crewRoleItems, figureheadItems, hullMaterialItems, nameItems } from "../data/name_items.ts";
import type { WorldModel } from "../model/schema_views.ts";
import { fleetShipSlot, heroFleet, heroOrDockSlot } from "../model/world_helpers.ts";

const lsDiv = (a: number, b: number): number => Math.trunc(a / b);
const lsS16 = (v: number): number => (v << 16) >> 16;
const lsHex = (s: string): Uint8Array => {
  const b = Uint8Array.from((s.match(/../g) || []).map(h => parseInt(h, 16))), o = new Uint8Array(b.length + 1);
  o.set(b);
  return o;
};
const lsStrlen = (s: ArrayLike<number>): number => { let n = 0; while (n < s.length && s[n]) n++; return n; };

const SPACE = lsHex("20");
const FMT_SHIPROW = lsHex("2534642f253464");
const FMT_PERSONROW = lsHex("257381352573");
const FMT_SHIPROW0 = lsHex("2573a3bf");
const FMT_GOODS_TOTAL = lsHex("253664");
const MARK_EQUIP = lsHex("2a");
const MARK_NONE = lsHex("20");

export type ColonyObjectEntry = MainColony | GaidenColony;
interface GaidenColony {
  name?: string;
  nameTrad?: string;
  icon?: number;
  desc?: string;
  descTrad?: string;
}

export interface ColonyRecordContext {
  font: Font;
  _colony?: Uint8Array[];
  portAssets?: { colony?: Array<string | ColonyObjectEntry> };
}

/** 第 n 个发现物 / 殖民地记录的原版字节（名称在前，到 0 为止） */
export function colonyRecord(c: ColonyRecordContext, n: number): Uint8Array {
  const cache = (c._colony ??= []);
  if (cache[n]) return cache[n];
  const entry = c.portAssets?.colony?.[n];
  if (entry && typeof entry === "object" && "description" in entry) return (cache[n] = mainColonyBytes(c.font, entry));
  if (entry && typeof entry === "object") {
    const buf = new Uint8Array(0xb1);
    const nm = c.font.encode(entry.nameTrad || entry.name || "");
    buf.set(nm.subarray(0, 14), 0);
    buf[15] = (entry.icon ?? 0) & 0xff;
    const ds = c.font.encode(entry.descTrad || entry.desc || "");
    buf.set(ds.subarray(0, 0xb1 - 17), 16);
    cache[n] = buf;
    return buf;
  }
  cache[n] = c.font.encode(entry ?? "");
  return cache[n];
}

export interface ListRowContext extends ColonyRecordContext {
  names?: unknown;
  state: { model: WorldModel };
  persons: ArrayLike<number>;
  cargoUsed: (slot: number) => number;
  composeText?: (build: (t: TextSink) => void) => string;
  portAssets: {
    data: {
      market: { fmt: { listCap: string } };
    };
    sea: { str: Record<string, string> };
    colony?: Array<string | ColonyObjectEntry>;
  };
}

export class ListRowFormatter {
  c: ListRowContext;
  cats?: Uint8Array[];
  tables?: Record<string, Uint8Array[]>;
  roles?: Uint8Array[];
  capFmt?: Uint8Array;
  seaStr?: Record<string, Uint8Array>;
  goods?: Uint8Array[];

  constructor(ctx: ListRowContext) { this.c = ctx; }
  get model(): WorldModel { return this.c.state.model; }

  /** 清单种类 kind 中值 v 的一行现代文字（去掉控制码、繁转简） */
  text(kind: number, v: number): string {
    return this.c.composeText ? this.c.composeText(t => { this.format(kind, v, t); }) : "";
  }

  format(kind: number, v: number, t: TextSink): number {
    switch (kind) {
      case 0: return this.fmtShipName(v, t);
      case 1: return this.fmtGoodsTotal(v, t);
      case 6: return this.fmtPerson(v, t);
      case 3: case 12: return this.fmtPerson(v, t);
      case 2: { const s = this.model.ship(heroOrDockSlot(this.model, v).ship).nameBytes; t.puts(s); return lsStrlen(s); }
      case 5: { const s = this.model.port(v & 0xff).nameBytes; t.puts(s); return lsStrlen(s); }
      case 4: return this.fmtCapacity(v, t);
      case 7: return this.fmtShip(v, t);
      case 9: return this.fmtCrew(v, t);
      case 8: { const s = (this.cats ??= nameItems(this.c, "goodsCategories").map(s => assetCstr(this.c, s)))[v & 0xffff]; t.puts(s); return lsStrlen(s); }
      case 10: return this.fmtRepair(v, t);
      case 11: return this.fmtWater(v, t);
      case 13: return this.fmtItem(v, t);
      case 14: { const s = this.model.ship(v).nameBytes; t.puts(s); return lsStrlen(s); }
      case 15: return this.fmtTable("materials", v, t);
      case 16: return this.fmtTable("figureheads", v, t);
      case 17: return this.fmtTable("cannons", v, t);
      case 18: return this.fmtDisc(v, t);
      case 20: t.message(0x1d1 + (v & 0xffff)); return 10;
      default: console.warn("尚未移植: 清單列格式 " + kind); return 0;
    }
  }

  fmtTable(name: string, v: number, t: TextSink): number {
    const T = (this.tables ??= {})[name] ??= (name === "materials" ? hullMaterialItems(this.c) : name === "figureheads" ? figureheadItems(this.c) : nameItems(this.c, "cannons")).map(s => assetCstr(this.c, s));
    const s = T[v & 0xffff];
    if (!s) { console.warn("清單列格式: " + name + "[" + v + "] 超出已提取的指標表"); return 0; }
    t.puts(s);
    return lsStrlen(s);
  }

  fmtCrew(n: number, t: TextSink): number {
    const md = this.model, pv = md.person(n & 0xff);
    let slot: number = GameConst.EMPTY_SLOT;
    for (let i = 0; i < GameConst.FLEET_SHIPS; i++) if (md.crewSlot(i).captain === (n & 0xff)) slot = i;
    const name = pv.givenNameBytes; t.puts(name);
    let si = lsStrlen(name);
    for (; si < 0x0f; si++) t.puts(SPACE);
    const s = slot !== GameConst.EMPTY_SLOT
      ? md.ship(heroOrDockSlot(md, slot).ship).nameBytes
      : (this.roles ??= crewRoleItems(this.c).map(s => assetCstr(this.c, s)))[pv.role];
    t.puts(s); si += lsStrlen(s);
    return si;
  }

  fmtCapacity(slot: number, t: TextSink): number {
    const md = this.model, ship = md.ship(heroOrDockSlot(md, slot).ship);
    t.printf(this.capFmt ??= assetCstr(this.c, this.c.portAssets.data.market.fmt.listCap), ship.nameBytes, lsS16(ship.maxCargo - this.c.cargoUsed(slot)));
    return 0x15;
  }

  private seaText(): Record<string, Uint8Array> {
    return this.seaStr ??= Object.fromEntries(Object.entries(this.c.portAssets.sea.str).map(([k, s]) => [k, assetCstr(this.c, s)]));
  }

  fmtRepair(slot: number, t: TextSink): number {
    const md = this.model, ship = md.ship(heroOrDockSlot(md, slot).ship);
    const s = this.seaText();
    t.printf(s.lsShip, ship.nameBytes);
    return lsStrlen(ship.nameBytes) + 2;
  }

  fmtWater(slot: number, t: TextSink): number {
    const md = this.model, cs = md.crewSlot(slot & 0xff);
    const sv = fleetShipSlot(heroFleet(md), lsS16(slot)), ship = md.ship(sv.ship);
    const s = this.seaText();
    t.puts(ship.nameBytes);
    for (let n = lsStrlen(ship.nameBytes); n < 0x11; n++) t.puts(s.lsPad);
    const free = lsS16(-(this.c.cargoUsed(slot) - ship.maxCargo)), w = lsDiv(lsS16(cs.water), 10);
    t.printf(s.lsWater, w, lsS16(w + free));
    return 0x1a;
  }

  fmtItem(n: number, t: TextSink): number {
    const item = this.model.item(n & 0xff), name = item.nameBytes;
    t.puts(item.kindFlags & ItemFlag.EQUIPPED ? MARK_EQUIP : MARK_NONE); t.puts(name);
    return lsStrlen(name) + 1;
  }

  fmtDisc(n: number, t: TextSink): number {
    const r = colonyRecord(this.c, n & 0xffff);
    t.puts(r);
    return lsStrlen(r);
  }

  fmtGoodsTotal(g: number, t: TextSink): number {
    const name = (this.goods ??= nameItems(this.c, "goods").map(s => assetCstr(this.c, s)))[g & 0xffff];
    t.puts(name);
    for (let n = lsStrlen(name); n < 0x0b; n++) t.puts(SPACE);
    t.printf(FMT_GOODS_TOTAL, this.c.persons[0x32 + (g & 0xffff)]);
    return 0x11;
  }

  fmtShipName(slot: number, t: TextSink): number {
    const md = this.model, name = md.ship(heroOrDockSlot(md, slot).ship).nameBytes;
    t.printf(FMT_SHIPROW0, name);
    return lsStrlen(name) + 2;
  }

  fmtPerson(n: number, t: TextSink): number {
    const pv = this.model.person(n & 0xff);
    t.printf(FMT_PERSONROW, pv.givenNameBytes, pv.familyNameBytes);
    return lsStrlen(pv.familyNameBytes) + lsStrlen(pv.givenNameBytes) + 2;
  }

  fmtShip(slot: number, t: TextSink): number {
    const md = this.model;
    const sv = heroOrDockSlot(md, slot), ship = md.ship(sv.ship);
    const name = ship.nameBytes;
    t.puts(name);
    for (let n = lsStrlen(name); n < 0x11; n++) t.puts(SPACE);
    t.printf(FMT_SHIPROW, lsS16(sv.crew), lsS16(ship.maxCrew));
    return 0x1a;
  }
}
