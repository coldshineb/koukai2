// listsel.ts — 清单选择组件 (MAIN.EXE 0fea:5bd0 = 线性 15a70 及其子函数)
import type { Font } from "../../core/font.ts";
import type { Screen } from "../../core/screen.ts";
import type { Sys } from "../../core/sys.ts";
import { GameConst, ItemFlag } from "../../model/flags.ts";
import type { WorldModel } from "../../model/schema_views.ts";
import { fleetShipSlot, getListParam, heroFleet, heroOrDockSlot, setListParam } from "../../model/world_helpers.ts";
import type { TextConsole } from "./console.ts";
import type { MenuSystem } from "./menu.ts";
import type { PrintfArg } from "./printf.ts";
import type { WindowSystem } from "./window.ts";

const lsUmin = (a: number, b: number): number => ((a & 0xffff) > (b & 0xffff) ? b & 0xffff : a & 0xffff);
const lsDiv = (a: number, b: number): number => Math.trunc(a / b);
const lsS16 = (v: number): number => (v << 16) >> 16;
const lsHex = (s: string): Uint8Array => {
  const b = Uint8Array.from((s.match(/../g) || []).map(h => parseInt(h, 16))), o = new Uint8Array(b.length + 1);
  o.set(b);
  return o;
};
const lsStrlen = (s: ArrayLike<number>): number => { let n = 0; while (n < s.length && s[n]) n++; return n; };

const FMT_TITLE = lsHex("1b43301b42372573");
const B_ESCB7 = lsHex("1b4237");
const SPACE = lsHex("20");
const FMT_SHIPROW = lsHex("2534642f253464");
const FMT_PERSONROW = lsHex("257381352573");
const FMT_SHIPROW0 = lsHex("2573a3bf");
const CREW_CAPTAIN = lsHex("1b4336");
const CREW_NORMAL = lsHex("1b4330");
const MARK_EQUIP = lsHex("2a");
const MARK_NONE = lsHex("20");

export interface ColonyObjectEntry {
  name?: string;
  nameTrad?: string;
  icon?: number;
  desc?: string;
  descTrad?: string;
}

export interface ListSelectContext {
  sys: Sys;
  win: WindowSystem;
  scr: Screen;
  con: TextConsole;
  gfx: Uint8Array;
  font: Font;
  menu: MenuSystem;
  state: { model: WorldModel };
  persons: number[];
  menuItems: (id: number) => Uint8Array[];
  printf: (fmt: Uint8Array | string, ...args: PrintfArg[]) => void;
  message: (id: number, ...args: PrintfArg[]) => void;
  cargoUsed: (slot: number) => number;
  _colony?: Uint8Array[];
  portAssets: {
    data: {
      market: { cats: string[]; fmt: { listCap: string } };
      build: Record<string, string[]>;
      tavern: { crewRoles: string[] };
      goods: string[];
    };
    sea: { str: Record<string, string> };
    colony?: Array<string | ColonyObjectEntry>;
  };
}

export class ListSelect {
  c: ListSelectContext;
  k = 0;
  total = 0;
  titles: Uint8Array[] | null = null;
  track = 0;
  thumb = 0;
  range = 0;
  sbx = 0;
  sby = 0;
  pos = 0;
  cats?: Uint8Array[];
  tables?: Record<string, Uint8Array[]>;
  roles?: Uint8Array[];
  capFmt?: Uint8Array;
  seaStr?: Record<string, Uint8Array>;
  goods?: Uint8Array[];

  constructor(ctx: ListSelectContext) { this.c = ctx; }
  get model(): WorldModel { return this.c.state.model; }
  get m(): MenuSystem { return this.c.menu; }

  get col(): number { return getListParam(this.model, this.k, 0); }
  set col(v: number) { setListParam(this.model, this.k, 0, v); }
  get y(): number { return getListParam(this.model, this.k, 1); }
  set y(v: number) { setListParam(this.model, this.k, 1, v); }
  get w(): number { return getListParam(this.model, this.k, 2); }
  get vis(): number { return getListParam(this.model, this.k, 3); }
  get start(): number { return getListParam(this.model, this.k, 4); }
  set start(v: number) { setListParam(this.model, this.k, 4, v); }

  async select(al: number, count: number, _promptText?: string): Promise<number> {
    const { sys, win } = this.c, m = this.m;
    this.total = count; m.cur = 0;
    this.k = al & 0x3f;
    sys.mouseHide(); this.drawFrame(); sys.mouseShow();
    const x0 = (this.col + 1) << 3;
    let y = this.y + 0x20;
    m.count = lsUmin(this.vis, count);
    if (this.start + m.count > count) this.start = count - m.count;
    for (let i = 0; i < m.count; i++) { m.rects[i] = { x0, x1: x0 + (this.w << 3), y0: y, y1: y + 0x10 }; y += 0x10; }
    let r = await this.loop();
    if (al & 0x80) { sys.mouseHide(); await win.close(); sys.mouseShow(); }
    if ((al & 0x40) && r !== -1) r = this.c.persons[r];
    return r;
  }

  drawFrame(): void {
    const { win, scr, con, gfx } = this.c;
    const X = this.col, Y = this.y, H = (this.vis << 4) + 0x28;
    let W2 = this.w + 4;
    win.save(X, Y, W2, H);
    con.left = X + 1; con.right = W2 + X;
    W2 -= 2;
    this.track = H - 0x3a;
    this.thumb = this.vis >= this.total ? this.track : (lsDiv(this.vis * this.track, this.total) || 1);
    this.range = Math.max(0, this.total - this.vis);
    this.sbx = (W2 + X) << 3;
    this.sby = Y + 0x29;
    scr.fillCols(X, Y, W2 + 2, H, 7);
    const L = con.left, put = (cx: number, cy: number, off: number) => win.put(cx, cy, off);
    put(X, Y, 0x39a0);
    for (let i = 0; i < W2; i++) put(L + i, Y, 0x39c0);
    put(W2 + X + 1, Y, 0x39e0);
    for (let si = 0; si < H - 0x10; si += 8) put(X, Y + si + 8, 0x3a00);
    put(W2 + X + 1, Y + 8, 0x3a20);
    put(X, Y + 0x10, 0x3a40);
    for (let i = 0; i < W2; i++) put(L + i, Y + 0x10, 0x3a60);
    put(W2 + X + 1, Y + 0x10, 0x3a80);
    put(X, Y + 0x18, 0x3aa0);
    for (let i = 0; i < W2 - 2; i++) put(L + i, Y + 0x18, 0x3ac0);
    put(W2 + X - 1, Y + 0x18, 0x3ae0);
    for (let si = 0; si < H - 0x28; si += 8) put(W2 + X - 1, Y + si + 0x20, 0x3b00);
    put(X, H + Y - 8, 0x3b20);
    for (let i = 0; i < W2 - 2; i++) put(L + i, H + Y - 8, 0x3a60);
    put(W2 + X - 1, H + Y - 8, 0x3b40);
    for (let t = 0; t < H - 0x38; t += 8) { put(W2 + X, Y + t + 0x28, 0x3b60); put(W2 + X + 1, Y + t + 0x28, 0x3b80); }
    scr.putPlanar(W2 + X, Y + 0x18, 2, 16, gfx, 0x3ba0);
    scr.putPlanar(W2 + X, H + Y - 0x10, 2, 16, gfx, 0x3c20);
    const title = (this.titles ??= this.c.menuItems(0x2f))[this.k];
    con.setCursor((((W2 - lsStrlen(title) + 2) & 0xffff) >>> 1) + X, Y + 4);
    this.c.printf(FMT_TITLE, title);
  }

  scrollbar(): void {
    const { sys, scr } = this.c, x0 = this.sbx + 5, x1 = this.sbx + 0x0a, T = this.sby;
    sys.mouseHide();
    this.pos = this.range > 0 ? lsDiv(this.start * (this.track - this.thumb), this.range) : 0;
    if (this.pos) scr.fillRectPxPlanes(x0, T, x1, T + this.pos - 1, 0, 3);
    scr.fillRectPxPlanes(x0, T + this.pos, x1, T + this.pos + this.thumb - 1, 7, 3);
    if (this.pos + this.thumb < this.track) scr.fillRectPxPlanes(x0, T + this.pos + this.thumb, x1, T + this.track - 1, 0, 3);
    sys.mouseShow();
  }

  rows(): void {
    const { sys, con } = this.c, m = this.m;
    m.highlight(m.bracket);
    sys.mouseHide();
    let y = this.y + 0x20, n = this.vis, i = this.start;
    while (n-- !== 0) {
      if (this.total <= i) break;
      con.setCursor(this.col + 1, y);
      let pad = this.w - this.format(this.c.persons[i]);
      while (pad-- > 0) con.putc(0x20);
      y += 0x10; i++;
    }
    sys.mouseShow();
    m.highlight(0);
  }

  format(v: number): number {
    switch (this.k) {
      case 0: return this.fmtShipName(v);
      case 1: return this.fmtGoodsTotal(v);
      case 6: return this.fmtPerson(v);
      case 3: case 12: return this.fmtPerson(v);
      case 2: { const s = this.model.ship(heroOrDockSlot(this.model, v).ship).nameBytes; this.c.con.puts(s); return lsStrlen(s); }
      case 5: { const s = this.model.port(v & 0xff).nameBytes; this.c.con.puts(s); return lsStrlen(s); }
      case 4: return this.fmtCapacity(v);
      case 7: return this.fmtShip(v);
      case 9: return this.fmtCrew(v);
      case 8: { const s = (this.cats ??= this.c.portAssets.data.market.cats.map(lsHex))[v & 0xffff]; this.c.con.puts(s); return lsStrlen(s); }
      case 10: return this.fmtRepair(v);
      case 11: return this.fmtWater(v);
      case 13: return this.fmtItem(v);
      case 14: { const s = this.model.ship(v).nameBytes; this.c.con.puts(s); return lsStrlen(s); }
      case 15: return this.fmtTable("materials", v);
      case 16: return this.fmtTable("figureheads", v);
      case 17: return this.fmtTable("cannons", v);
      case 18: return this.fmtDisc(v);
      case 20: this.c.message(0x1d1 + (v & 0xffff)); return 10;
      default: console.warn("尚未移植: 清單列格式 " + this.k); return 0;
    }
  }

  fmtTable(name: string, v: number): number {
    const T = (this.tables ??= {})[name] ??= this.c.portAssets.data.build[name].map(lsHex);
    const s = T[v & 0xffff];
    if (!s) { console.warn("清單列格式: " + name + "[" + v + "] 超出已提取的指標表"); return 0; }
    this.c.con.puts(s);
    return lsStrlen(s);
  }

  fmtCrew(n: number): number {
    const md = this.model, con = this.c.con, pv = md.person(n & 0xff);
    let slot: number = GameConst.EMPTY_SLOT;
    for (let i = 0; i < GameConst.FLEET_SHIPS; i++) if (md.crewSlot(i).captain === (n & 0xff)) slot = i;
    con.puts(slot !== GameConst.EMPTY_SLOT ? CREW_CAPTAIN : CREW_NORMAL);
    const name = pv.givenNameBytes; con.puts(name);
    let si = lsStrlen(name);
    for (; si < 0x0f; si++) con.puts(SPACE);
    const s = slot !== GameConst.EMPTY_SLOT
      ? md.ship(heroOrDockSlot(md, slot).ship).nameBytes
      : (this.roles ??= this.c.portAssets.data.tavern.crewRoles.map(lsHex))[pv.role];
    con.puts(s); si += lsStrlen(s);
    con.puts(CREW_NORMAL);
    return si;
  }

  fmtCapacity(slot: number): number {
    const md = this.model, ship = md.ship(heroOrDockSlot(md, slot).ship);
    this.c.printf(this.capFmt ??= lsHex(this.c.portAssets.data.market.fmt.listCap), ship.nameBytes, lsS16(ship.maxCargo - this.c.cargoUsed(slot)));
    return 0x15;
  }

  fmtRepair(slot: number): number {
    const md = this.model, sv = heroOrDockSlot(md, slot), ship = md.ship(sv.ship), stype = md.shipType(ship.type);
    const s = (this.seaStr ??= Object.fromEntries(Object.entries(this.c.portAssets.sea.str).map(([k, h]) => [k, lsHex(h)])));
    if (sv.durability < sv.maxDurability || stype.turn > sv.turn || stype.propulsion > sv.propulsion) this.c.con.puts(s.lsMark);
    this.c.printf(s.lsShip, ship.nameBytes);
    this.c.con.puts(s.lsColor0);
    return lsStrlen(ship.nameBytes) + 2;
  }

  fmtWater(slot: number): number {
    const md = this.model, con = this.c.con, cs = md.crewSlot(slot & 0xff);
    const sv = fleetShipSlot(heroFleet(md), lsS16(slot)), ship = md.ship(sv.ship);
    const s = (this.seaStr ??= Object.fromEntries(Object.entries(this.c.portAssets.sea.str).map(([k, h]) => [k, lsHex(h)])));
    con.puts(ship.nameBytes);
    for (let n = lsStrlen(ship.nameBytes); n < 0x11; n++) con.puts(s.lsPad);
    const free = lsS16(-(this.c.cargoUsed(slot) - ship.maxCargo)), w = lsDiv(lsS16(cs.water), 10);
    this.c.printf(s.lsWater, w, lsS16(w + free));
    return 0x1a;
  }

  fmtItem(n: number): number {
    const item = this.model.item(n & 0xff), name = item.nameBytes;
    this.c.con.puts(item.kindFlags & ItemFlag.EQUIPPED ? MARK_EQUIP : MARK_NONE); this.c.con.puts(name);
    return lsStrlen(name) + 1;
  }

  fmtDisc(n: number): number {
    const r = ListSelect.colonyRec(this.c, n & 0xffff);
    this.c.con.puts(r);
    return lsStrlen(r);
  }

  static colonyRec(c: { font: Font; _colony?: Uint8Array[]; portAssets?: { colony?: Array<string | ColonyObjectEntry> } }, n: number): Uint8Array {
    const cache = (c._colony ??= []);
    if (cache[n]) return cache[n];
    const entry = c.portAssets?.colony?.[n];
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

  fmtGoodsTotal(g: number): number {
    const name = (this.goods ??= this.c.portAssets.data.goods.map(lsHex))[g & 0xffff], con = this.c.con;
    con.puts(name);
    for (let n = lsStrlen(name); n < 0x0b; n++) con.puts(SPACE);
    this.c.printf(lsHex("253664"), this.c.persons[0x32 + (g & 0xffff)]);
    return 0x11;
  }

  fmtShipName(slot: number): number {
    const md = this.model, name = md.ship(heroOrDockSlot(md, slot).ship).nameBytes;
    this.c.printf(FMT_SHIPROW0, name);
    return lsStrlen(name) + 2;
  }

  fmtPerson(n: number): number {
    const pv = this.model.person(n & 0xff);
    this.c.printf(FMT_PERSONROW, pv.givenNameBytes, pv.familyNameBytes);
    return lsStrlen(pv.familyNameBytes) + lsStrlen(pv.givenNameBytes) + 2;
  }

  fmtShip(slot: number): number {
    const md = this.model, { con, printf } = this.c;
    const sv = heroOrDockSlot(md, slot), ship = md.ship(sv.ship);
    const name = ship.nameBytes;
    con.puts(name);
    for (let n = lsStrlen(name); n < 0x11; n++) con.puts(SPACE);
    printf(FMT_SHIPROW, lsS16(sv.crew), lsS16(ship.maxCrew));
    return 0x1a;
  }

  xorBox(col: number, y: number): void {
    const { sys, scr } = this.c;
    sys.mouseHide();
    scr.xorRect(col << 3, y, ((col + this.w) << 3) + 0x1f, (this.vis << 4) + y + 0x27, 0x0f);
    sys.mouseShow();
  }

  async titleDrag(k: number): Promise<number> {
    const { sys, win } = this.c, m = this.m;
    if (!m.mouseFlag || k !== 0x0d) return k;
    let { x, y } = sys.mousePos();
    if (!(((this.col + 2) << 3) <= x && this.sbx + 0x10 > x && this.y <= y && this.y + 0x10 > y)) return k;
    let si = this.col, di = this.y;
    const dx = si - lsDiv(x, 8), dy = this.y - y;
    m.highlight(m.bracket);
    this.xorBox(si, di);
    while (m.readEvent() === 0x0d) {
      ({ x, y } = sys.mousePos());
      x = lsDiv(x, 8) + dx; y += dy;
      if (x < 0) x = 0; else if (this.w + x + 4 > 0x50) x = 0x4c - this.w;
      if (y < 0) y = 0; else if ((this.vis << 4) + y + 0x28 > 0x190) y = 0x168 - (this.vis << 4);
      if (x !== si || y !== di) { this.xorBox(si, di); di = y; si = x; this.xorBox(si, di); }
      await sys.poll();
    }
    this.xorBox(si, di);
    const ddx = si - this.col, ddy = di - this.y;
    if (ddx || ddy) {
      this.col += ddx; this.y += ddy;
      sys.mouseHide(); await win.close(); this.drawFrame(); sys.mouseShow();
      for (let i = 0; i < m.count; i++) { const r = m.rects[i]; r.x0 += ddx << 3; r.x1 += ddx << 3; r.y0 += ddy; r.y1 += ddy; }
    }
    m.highlight(0);
    this.scrollbar();
    this.rows();
    return 0;
  }

  async scroll(k: number): Promise<number> {
    const { sys } = this.c, m = this.m;
    if (m.mouseFlag && k === 0x0d) {
      let { x, y } = sys.mousePos();
      if (this.col << 3 > x || this.sbx + 0x10 <= x) return 0x1b;
      if (this.y > y || (this.vis << 4) + this.y + 0x28 <= y) return 0x1b;
      const inCol = this.sbx <= x && this.sbx + 0x10 > x;
      const inSlot = this.sbx + 5 <= x && this.sbx + 0x0b > x;
      const T = this.sby;
      if (this.range >= 1 && inSlot && T + this.pos <= y && T + this.pos + this.thumb > y) {
        const off = T - y + this.pos;
        while (m.readEvent() === 0x0d) {
          ({ x, y } = sys.mousePos());
          y += off;
          if (y < T) y = T;
          if (T - this.thumb + this.track < y) y = T - this.thumb + this.track;
          const ns = lsDiv((y - T) * this.range, this.track - this.thumb);
          if (ns !== this.start) { this.pos = y - T; this.start = ns; this.scrollbar(); this.rows(); }
          await sys.poll();
        }
        return 0;
      }
      if (inCol) {
        if (this.y + 0x18 <= y && T - 1 > y) k = 0x38;
        else if (T + this.track + 1 <= y) k = 0x32;
      }
      if (inSlot) {
        if (T <= y && T + this.pos > y) k = 0x34;
        else if (T + this.pos + this.thumb <= y && T + this.track > y) k = 0x36;
      }
      if (k === 0x0d) return 0x0d;
    }
    let d: number;
    switch (k) {
      case 0x38: case 0x1e: d = -1; break;
      case 0x32: case 0x1f: d = 1; break;
      case 0x34: case 0x1d: d = -this.vis; break;
      case 0x36: case 0x1c: d = this.vis; break;
      default: d = 0;
    }
    let ns = this.start + d;
    if (ns < 0) ns = 0; else if (ns > this.range) ns = this.range;
    if (this.start !== ns) { this.start = ns; this.scrollbar(); this.rows(); }
    if (k !== 0x0d && k !== 0x1b) k = 0;
    return k;
  }

  async getKey(): Promise<number> {
    const { sys } = this.c, m = this.m;
    m.lastX = m.lastY = -1;
    for (;;) {
      sys.rng.random(100);
      let k = m.readEvent();
      if (m.mouseFlag) { k = await this.titleDrag(k & 0xff); k = await this.scroll(k & 0xff); }
      if (m.mouseFlag && k === 0x0d) {
        do {
          m.prev = m.cur;
          m.hitTest();
          if (m.cur !== m.prev) m.moveHighlight();
          if (!sys.mouseAny()) break;
          await sys.poll();
        } while (true);
      }
      if (k && !(m.mouseFlag && !m.hit && k === 0x0d)) return k;
      await sys.poll();
    }
  }

  async loop(): Promise<number> {
    const { sys, con } = this.c, m = this.m;
    this.scrollbar();
    con.bg = 7;
    m.highlight(0);
    this.rows();
    sys.mouseShow();
    let k: number;
    for (;;) {
      k = await this.getKey();
      let di = 0;
      m.prev = m.cur;
      switch (k) {
        case 0x36: case 0x1c: if (this.start !== this.range) di = 1; else k = 0x32; break;
        case 0x1d: case 0x34: if (this.start !== 0) di = 1; else k = 0x38; break;
        case 0x30: k = 0x1b; break;
      }
      switch (k) {
        case 0x38: case 0x1e: if (m.cur === 0) di = 1; else m.cur--; break;
        case 0x1f: case 0x32: if (m.count - m.cur - 1 === 0) di = 1; else m.cur++; break;
      }
      if (m.cur !== m.prev) m.moveHighlight();
      if (di && !m.mouseFlag) { k = await this.titleDrag(k); k = await this.scroll(k); }
      sys.flush();
      if (k === 0x1b) break;
      if (k === 0x0d && (m.hit || !m.mouseFlag)) break;
    }
    m.highlight(m.bracket);
    sys.mouseHide();
    if (k === 0x1b) return -1;
    con.puts(B_ESCB7);
    return this.start + m.cur;
  }
}
