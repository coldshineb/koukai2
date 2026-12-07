// menu.ts — 原版菜单系统 (MAIN.EXE 0FEA 段, 线性 0x131b2..0x1488f)
import type { Screen, ScreenSnapshot } from "../../core/screen.ts";
import type { Sys } from "../../core/sys.ts";
import type { TextConsole } from "./console.ts";
import type { Graph } from "./graph.ts";
import type { WindowSystem } from "./window.ts";

const HL_SOLID = 0x0000;
const GREY_PATTERN = 0x0280;
const WAIT_ICON = 0x20b0;
const btImodM = (a: number, b: number): number => a - Math.trunc(a / b) * b;
export const CURSOR_MENU = 0x2570, CURSOR_CROSS = 0x2840;

function strlen(s: ArrayLike<number>): number { let n = 0; while (n < s.length && s[n]) n++; return n; }
const umin = (a: number, b: number): number => ((a & 0xffff) > (b & 0xffff) ? b : a);
const tdiv8 = (v: number): number => (v < 0 ? -((-v) >> 3) : v >> 3);

export interface MenuRect {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

export interface MenuLevelPos {
  x: number;
  y: number;
  xmax: number;
  ymax: number;
}

export interface MenuSystemDeps {
  sys: Sys;
  scr: Screen;
  con: TextConsole;
  win: WindowSystem;
  gfx: Uint8Array;
  graph: Graph;
  codec?: unknown;
}

interface HdHighlightSnap {
  x: number;
  y: number;
  w: number;
  h: number;
  snap: ScreenSnapshot;
}

export class MenuSystem {
  sys: Sys;
  scr: Screen;
  con: TextConsole;
  win: WindowSystem;
  gfx: Uint8Array;
  graph: Graph;
  codec: unknown;
  disabled = 0;
  mouseFlag = 0;
  hit = 0;
  cancelable = 0;
  a154 = 0;
  level = 0;
  count = 0;
  prev = 0;
  lineH = 0;
  cur = 0;
  bracket = 0;
  wideMenuTitle = "";
  wideAnchorCmd = -1;
  table: Uint8Array[] = [];
  levels: [null, MenuLevelPos, MenuLevelPos] = [
    null,
    { x: 0x208, y: 0xd8, xmax: 0x210, ymax: 0x190 },
    { x: 0x1e0, y: 0x150, xmax: 0x1f0, ymax: 0x158 },
  ];
  rects: MenuRect[] = Array.from({ length: 120 }, () => ({ x0: 0, x1: 0, y0: 0, y1: 0 }));
  lastX = -1;
  lastY = -1;
  flag8a25 = 0;
  hdHl: HdHighlightSnap | null = null;
  hexX?: number;

  constructor({ sys, scr, con, win, gfx, graph, codec = null }: MenuSystemDeps) {
    this.sys = sys;
    this.scr = scr;
    this.con = con;
    this.win = win;
    this.gfx = gfx;
    this.graph = graph;
    this.codec = codec;
  }

  source(): number { const s = this.sys; return s.mouseAny() ? 1 : s.kbhit() ? 2 : 0; }
  async waitRelease(): Promise<void> { while (this.source()) { this.sys.flush(); await this.sys.poll(); } }
  async waitPress(): Promise<void> { while (!this.source()) { this.sys.flush(); await this.sys.poll(); } }

  readEvent(): number {
    const s = this.source();
    if (s === 1) { this.mouseFlag = 1; const e = this.sys.mouseEvent(); return e === 0x81 ? 0x0d : e === 0x82 ? 0x1b : 0; }
    if (s === 2) { this.mouseFlag = 0; return this.sys.getKey(); }
    return 0;
  }

  async waitConfirm(): Promise<number> {
    await this.waitRelease();
    for (;;) { const k = this.readEvent(); if (k === 0x1b || k === 0x30) return 0; if (k === 0x0d) return 1; await this.sys.poll(); }
  }

  maxWidth(table: Uint8Array[]): number {
    let m = 0;
    for (let i = 0; i < this.count; i++) { const n = strlen(table[i]); if (n > m) m = n; }
    return m;
  }

  drawItems(x: number, y: number, w: number, table: Uint8Array[]): void {
    this.sys.setCursorShape(CURSOR_MENU);
    const R = this.rects, c = this.con, lh = this.lineH;
    R[this.count] = { x0: x << 3, x1: (x << 3) + ((w + 4) << 3), y0: y, y1: this.count * lh + y + 0x20 };
    const di = y + 16;
    for (let i = 0; i < this.count; i++) {
      const s = table[i], cx = ((w - strlen(s)) & 0xffff) >>> 1;
      c.setCursor(cx + c.left, lh * i + di);
      c.puts(s);
      if (this.disabled & (1 << i)) this.greyOut(c.left, lh * i + di, w, 7);
      const x0 = (x + 1) << 3;
      R[i] = { x0, x1: x0 + ((w + 2) << 3), y0: lh * i + di, y1: lh * i + di + 0x10 };
    }
  }

  greyOut(col: number, y: number, n: number, color: number): void {
    if (this.scr.hdCtx) {
      const S = 2, ctx = this.scr.hdCtx;
      this.scr.bakeFbToHd(col * 8, y, n * 8, 16);
      ctx.fillStyle = "rgba(235, 224, 198, 0.62)";
      ctx.fillRect(col * 8 * S, y * S, n * 8 * S, 16 * S);
      this.scr.dirty = true;
      return;
    }
    for (let k = 0; k < n; k++) this.scr.glyph(col + k, y, 1, 16, this.gfx.subarray(GREY_PATTERN), color, 4, 0);
  }

  highlight(ax: number): void {
    const r = this.rects[this.cur];
    this.sys.mouseHide();
    if (ax === 0) {
      if (this.bracket === 0) {
        if (this.scr.hdCtx) {
          const w = r.x1 - r.x0, h = r.y1 - r.y0;
          if (this.hdHl && this.hdHl.x === r.x0 && this.hdHl.y === r.y0 && this.hdHl.w === w && this.hdHl.h === h) {
            this.scr.restoreRegion(this.hdHl.snap, 0, r.y0, h);
            this.hdHl = null;
          } else {
            if (this.hdHl) {
              this.scr.restoreRegion(this.hdHl.snap, 0, this.hdHl.y, this.hdHl.h);
              this.hdHl = null;
            }
            const snap = this.scr.saveRegion(r.x0, r.y0, w, h);
            this.hdHl = { x: r.x0, y: r.y0, w, h, snap };
            const S = 2, ctx = this.scr.hdCtx;
            this.scr.bakeFbToHd(r.x0, r.y0, w, h);
            ctx.fillStyle = "rgba(188, 136, 40, 0.34)";
            ctx.fillRect(r.x0 * S, r.y0 * S, w * S, h * S);
            ctx.strokeStyle = "rgba(128, 84, 16, 0.8)";
            ctx.lineWidth = S;
            ctx.strokeRect(r.x0 * S + 1, r.y0 * S + 1, w * S - 2, h * S - 2);
            this.scr.dirty = true;
          }
        } else {
          const mode = 0x107 | ((this.flag8a25 & 0xf0) << 8);
          this.scr.glyphMode(tdiv8(r.x0), r.y0, tdiv8(r.x1 - r.x0), r.y1 - r.y0, this.gfx.subarray(HL_SOLID), mode);
        }
      } else {
        this.win.save(tdiv8(r.x0) - 1, r.y0 - 6, tdiv8(r.x1 - r.x0 + 1) + 2, r.y1 - r.y0 + 0x11);
        for (let k = 0; k < 4; k++) this.bracketBox(r.x0 - k - 2, r.y0 - k - 2, r.x1 + k + 2, r.y1 + k + 2, 4);
      }
    } else {
      if (this.hdHl) this.hdHl = null;
      this.win.closeNow();
    }
    this.sys.mouseShow();
  }

  bracketBox(x0: number, y0: number, x1: number, y1: number, color: number): void {
    this.scr.rectOutline(x0, y0, x1, y1, color);
  }

  moveHighlight(): void { const si = this.cur; this.cur = this.prev; this.highlight(this.bracket); this.cur = si; this.highlight(0); }

  hitTest(): void {
    const { x, y } = this.sys.mousePos();
    if (x === this.lastX && y === this.lastY) return;
    this.lastX = x; this.lastY = y;
    for (let i = 0; i < this.count; i++) {
      const r = this.rects[i];
      if (r.x0 > x || r.x1 <= x || r.y0 > y || r.y1 <= y) continue;
      this.cur = i; this.hit = 1; return;
    }
    this.hit = 0;
  }

  inRect(r: MenuRect): boolean { return !(r.x0 > this.lastX || r.x1 <= this.lastX || r.y0 > this.lastY || r.y1 <= this.lastY); }

  async outsideClick(only: number): Promise<number> {
    if (only) return 0;
    let bx = this.count;
    if (this.cancelable) { if (!this.inRect(this.rects[bx])) return 0x1b; bx++; }
    if (this.level !== 0 && this.inRect(this.rects[bx])) await this.dragWindow();
    return 0;
  }

  async dragWindow(): Promise<void> {
    const L = this.levels[this.level]!, s = this.sys;
    const si = this.lastX - L.x, di = this.lastY - L.y;
    if (!this.inRect(this.rects[this.count])) return;
    s.mouseHide(); await this.win.close(); s.mouseShow();
    const w = 0x280 - L.xmax, h = 0x190 - L.ymax;
    let px = -1, py = -1;
    const box = () => { s.mouseHide(); this.scr.xorRect(px, py, px + w - 1, py + h - 1, 7); s.mouseShow(); };
    while (s.mouseAny()) {
      const m = s.mousePos();
      const x = (m.x > si ? umin(m.x - si, L.xmax) : 0) & 0xfff8, y = m.y > di ? umin(m.y - di, L.ymax) : 0;
      if (x !== px || y !== py) {
        if (px >= 0) box();
        px = x; py = y; box();
      }
      await s.poll();
    }
    if (px >= 0) box();
    let { x, y } = s.mousePos();
    if (x > si) x -= si;
    if (y > di) y -= di;
    L.x = umin(x, L.xmax); L.y = umin(y, L.ymax);
    s.mouseHide();
    if (this.level === 1) this.drawPopup(); else this.drawYesNo();
    this.highlight(this.bracket);
    s.mouseShow();
  }

  async getKey(): Promise<number> {
    this.lastX = this.lastY = -1;
    for (;;) {
      this.sys.rng.random(100);
      let k = this.readEvent();
      if (this.mouseFlag && k === 0x0d) {
        let si = 0;
        do {
          this.prev = this.cur;
          this.hitTest();
          k = this.hit ? 0x0d : await this.outsideClick(si);
          si = 1;
          if (this.cur !== this.prev) this.moveHighlight();
          if (!this.sys.mouseAny()) break;
          await this.sys.poll();
        } while (true);
      }
      if (k) return k;
      await this.sys.poll();
    }
  }

  async getKeyFree(): Promise<number> {
    this.lastX = this.lastY = -1;
    for (;;) {
      this.sys.rng.random(100);
      const k = this.readEvent();
      if (this.mouseFlag && k === 0x0d) {
        do {
          this.prev = this.cur;
          this.hitTest();
          if (this.cur !== this.prev) this.moveHighlight();
          if (!this.sys.mouseAny()) break;
          await this.sys.poll();
        } while (true);
      }
      if (k && !(this.mouseFlag && !this.hit && k === 0x0d)) return k;
      await this.sys.poll();
    }
  }

  async navigate(C: number, step: number): Promise<number> {
    const k = await this.getKey();
    this.prev = this.cur;
    if (C === 13) return this.navigateGrid(k, C, step);
    const n = this.count;
    switch (k) {
      case 0x1c: case 0x36:
        if ((this.cur + 1) % C !== 0 && this.cur + 1 < n) this.cur += step; else this.cur -= C - 1; break;
      case 0x1d: case 0x34:
        if (this.cur % C !== 0) this.cur -= step;
        else if (this.cur - n + 1 !== 0) this.cur += C - 1; else this.cur -= step; break;
      case 0x1e: case 0x38:
        if (C <= this.cur) this.cur -= C; else this.cur += n - C; break;
      case 0x1f: case 0x32:
        if (C + this.cur < n) this.cur += C; else this.cur += C - n; break;
    }
    if (this.cur < 0 || this.cur >= n) this.cur = 0;
    if ([0x32, 0x34, 0x36, 0x38, 0x1e, 0x1f, 0x1c, 0x1d].includes(k)) this.moveHighlight();
    this.sys.flush();
    return k;
  }

  navigateGrid(k: number, C: number, step: number): number {
    const n = this.count, ev = !((this.hexX ?? 0) & 1), col = (c: number) => btImodM(btImodM(c, 0x0d), 2);
    let c = this.cur;
    switch (k) {
      case 0x1c: case 0x36: if (btImodM(c + 1, C) !== 0 && c + 1 < n) c += step; else c -= C - 1; break;
      case 0x1d: case 0x34: if (btImodM(c, C) !== 0) c -= step; else if (c - n + 1 !== 0) c += C - 1; else c -= step; break;
      case 0x1e: case 0x38: if (C <= c) c -= C; else c += n - C; break;
      case 0x1f: case 0x32: if (C + c < n) c += C; else c += C - n; break;
      case 0x31:
        if (btImodM(c, C) === 0 || (c < 0x9c && c >= 0x8f && btImodM(c, 2) === (ev ? 0 : 1))) c = 0x8f;
        else c += (col(c) !== 0) === ev ? 0x0c : -1;
        break;
      case 0x33:
        if (btImodM(Math.abs(c - 0x0c), C) === 0 || (c < 0x9c && c >= 0x8f && btImodM(c, 2) === (ev ? 0 : 1))) c = 0x9b;
        else c += (col(c) === 0) === ev ? 1 : 0x0e;
        break;
      case 0x37:
        if (btImodM(c, C) === 0 || (c < 0x0d && btImodM(c, 2) === (ev ? 0 : 1))) c = 0;
        else c -= (col(c) === 0) === ev ? 0x0e : 1;
        break;
      case 0x39:
        if (btImodM(Math.abs(c - 0x0c), C) === 0 || (c < 0x0d && btImodM(c, 2) === (ev ? 0 : 1))) c = 0x0c;
        else c += (col(c) === 0) === ev ? -0x0c : 1;
        break;
    }
    this.cur = c;
    if ([0x32, 0x38, 0x1c, 0x1d, 0x34, 0x36, 0x1e, 0x1f, 0x37, 0x31, 0x39, 0x33].includes(k)) this.moveHighlight();
    this.sys.flush();
    return k;
  }

  async select(C: number): Promise<number> {
    this.sys.mouseShow();
    if (this.count <= this.cur) this.cur = 0;
    const step = C === 1 ? 0 : 1;
    this.highlight(0);
    let k: number;
    for (;;) {
      k = await this.navigate(C, step);
      if (k === 0x0d && this.cur >= 0 && this.cur < 16 && (this.disabled & (1 << this.cur))) continue;
      if (k === 0x0d || k === 0x1b || k === 0x30) break;
    }
    this.highlight(this.bracket);
    await this.waitRelease();
    this.sys.mouseHide();
    return (k === 0x1b || k === 0x30) ? 0xff : this.cur;
  }

  async selectLoop(C: number): Promise<number> {
    let r: number;
    do r = await this.select(C); while (!this.cancelable && r === 0xff);
    return r;
  }

  async listMenu(x: number, y: number, table: Uint8Array[], cancelable: number): Promise<number> {
    this.hdHl = null;
    await this.waitRelease();
    this.count = table.length; this.lineH = 0x10; this.cur = 0; this.level = 0; this.cancelable = cancelable;
    const w = this.maxWidth(table);
    this.win.shadowedSaved(x, y, w + 4, (this.count + 1) * 0x18, 0);
    this.con.left = x + 2; this.con.right = w + x + 1; this.lineH = 0x18;
    this.drawItems(x, y, w, table);
    const r = await this.selectLoop(1);
    await this.waitRelease();
    await this.win.close();
    this.disabled = 0; this.lineH = 0x10; this.con.bg = 0x0f;
    return r;
  }

  async listMenuKeep(x: number, y: number, table: Uint8Array[], cancelable: number): Promise<number> {
    this.hdHl = null;
    await this.waitRelease();
    this.count = table.length; this.lineH = 0x10; this.cur = 0; this.level = 0; this.cancelable = cancelable;
    const w = this.maxWidth(table);
    this.win.shadowed(x, y, w + 4, (this.count + 1) * 0x18, 0);
    this.con.left = x + 2; this.con.right = w + x + 1; this.lineH = 0x18;
    this.drawItems(x, y, w, table);
    const r = await this.selectLoop(1);
    await this.waitRelease();
    this.disabled = 0; this.lineH = 0x10; this.con.bg = 0x0f;
    return r;
  }

  async inlineMenu(x: number, y: number, table: Uint8Array[], cancelable: number, lineH: number): Promise<number> {
    await this.waitRelease();
    this.count = table.length; this.lineH = lineH & 0xff; this.cur = 0; this.level = 0; this.cancelable = cancelable;
    const w = this.maxWidth(table);
    this.drawItems(x, y, w, table);
    const r = await this.selectLoop(1);
    await this.waitRelease();
    this.disabled = 0; this.con.bg = 0x0f;
    return r;
  }

  async customMenu(count: number, C: number, flags: number): Promise<number> {
    this.hdHl = null;
    await this.waitRelease();
    this.count = count & 0xff;
    if (!(flags & 2)) this.cur = 0;
    this.level = 0; this.cancelable = flags & 1;
    if (flags & 0x80) this.bracket = 1;
    const r = await this.selectLoop(C & 0xff);
    await this.waitRelease();
    this.disabled = 0; this.bracket = 0;
    return r;
  }

  async popupMenu(table: Uint8Array[], cancelable: number): Promise<number> {
    await this.waitRelease();
    const saveBg = this.con.bg;
    this.count = table.length; this.cur = 0; this.a154 = 1; this.level = 1; this.cancelable = cancelable; this.table = table;
    const w = this.maxWidth(table);
    let { x, y } = this.sys.mousePos();
    if ((w + 4) * 4 < x) x += -(w + 4) * 4;
    if (y > 0x18) y -= 0x18;
    const L = this.levels[1];
    L.xmax = (0x4b - w) << 3; L.ymax = 0x168 - (this.count << 4);
    L.x = umin(x, L.xmax); L.y = umin(y, L.ymax);
    this.drawPopup();
    const r = await this.selectLoop(1);
    await this.waitRelease();
    await this.win.close();
    this.disabled = 0; this.con.bg = saveBg; this.a154 = 0;
    return r;
  }

  drawPopup(): void {
    const L = this.levels[this.level]!, x = L.x, y = L.y, w = this.maxWidth(this.table);
    this.lineH = 0x10;
    const col = tdiv8(x);
    this.win.shadowedSaved(col, y, w + 4, (this.count + 2) << 4, 0);
    this.con.left = col + 2; this.con.right = w + col + 1;
    this.drawItems(col, y, w, this.table);
    this.rects[this.count + 1] = { ...this.rects[this.count] };
  }

  async yesNo(): Promise<number> {
    this.hdHl = null;
    await this.waitRelease();
    this.disabled = 0;
    const saveBg = this.con.bg; this.con.bg = 7;
    this.count = 2; this.level = 2; this.cur = 0; this.cancelable = 0;
    let { x, y } = this.sys.mousePos();
    if (x === 0x27f && y === 0x18f) {
      x = (this.con.right + this.con.left - 10) << 2;
      y = this.con.x === this.con.left ? this.con.y : this.con.y + 0x18;
    } else { if (x > 0x28) x -= 0x28; if (y > 0x20) y -= 0x20; }
    const L = this.levels[2];
    L.x = umin(x, L.xmax); L.y = umin(y, L.ymax);
    this.sys.setCursorShape(CURSOR_MENU);
    this.drawYesNo();
    const r = await this.select(2);
    await this.waitRelease();
    await this.win.close();
    this.con.bg = saveBg;
    return r < 1 ? 1 : 0;
  }

  drawYesNo(): void {
    const L = this.levels[2], x = L.x, y = L.y;
    this.win.save(tdiv8(x), y, 0x12, 0x38);
    for (let i = 0; i < 2; i++) {
      const x0 = (i << 6) + x + 0x10;
      this.rects[i] = { x0, x1: x0 + 0x30, y0: y + 0x16, y1: y + 0x16 + 0x14 };
    }
    this.graph.draw8(0, tdiv8(x) << 3, y);
    this.rects[2] = { x0: x, x1: x + 0x90, y0: y, y1: y + 0x10 };
  }

  async waitPrompt(): Promise<void> {
    await this.waitRelease();
    const c = this.con;
    let col = Math.trunc((c.right - c.left) / 2) + c.left;
    let y = c.x === c.left ? c.y : c.y + 0x18;
    if (col > 0x4e) col = 0x4e; if (y > 0x180) y = 0x180;
    this.sys.mouseHide();
    const saved = this.win.grab(col, y, 2, 16);
    await this.waitRelease();
    for (;;) {
      this.scr.glyph(col, y, 2, 16, this.gfx.subarray(WAIT_ICON), 2, 4, 0);
      if (await this.sys.waitOrKeyTenths(4)) { this.win.putBack(saved); break; }
      this.win.putBack(saved);
      if (await this.sys.waitOrKeyTenths(4)) break;
    }
    await this.waitRelease();
    this.sys.mouseShow();
  }
}
