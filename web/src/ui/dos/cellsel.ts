// cellsel.ts — 地图格光标选择 (MAIN.EXE 0fea:5f74 = 线性 15e14 及其子函数 15b71 / 15cb1 / 15d5d / 15d76)
import type { Screen } from "../../core/screen.ts";
import type { Sys } from "../../core/sys.ts";
import type { MenuSystem } from "./menu.ts";
import type { WindowSystem } from "./window.ts";

const csTdiv8 = (v: number): number => (v < 0 ? -((-v) >> 3) : v >> 3);

export interface CellSelectContext {
  sys: Sys;
  scr: Screen;
  win: WindowSystem;
  gfx: Uint8Array;
  menu: MenuSystem;
  clip?: [number, number, number, number];
}

export class CellSelect {
  c: CellSelectContext;
  a239 = 0;
  one = 0;
  x0 = 0;
  y0 = 0;
  x1 = 0;
  y1 = 0;
  cols = 0;
  rows = 0;
  w = 0;
  h = 0;
  widePrompt?: string;
  selectWideSeaWorld?(initWX: number, initWY: number): Promise<{ wx: number; wy: number } | null>;

  constructor(ctx: CellSelectContext) { this.c = ctx; }
  get m(): MenuSystem { return this.c.menu; }

  async select(x0: number, y0: number, cols: number, w: number, h: number, rows: number, init: number): Promise<number> {
    const { sys } = this.c, m = this.m;
    this.one = w < 0 ? 1 : 0;
    const span = this.one ? 1 : 2;
    this.x0 = x0; this.y0 = y0; this.cols = cols; this.rows = rows;
    this.w = Math.abs(w); this.h = h;
    this.x1 = this.w * cols + x0; this.y1 = rows * h + y0;
    this.a239 = 0;
    await m.waitRelease();
    this.c.clip = [x0, y0, this.x1 - 1, this.y1 - 1];
    m.prev = 0xffff; m.cur = init;
    this.draw();
    sys.mouseShow();
    let k: number;
    for (;;) {
      k = await this.getKey();
      if (k === 0x1b || k === 0x30 || k === 0x0d) break;
      m.prev = m.cur;
      const c = m.cur % cols;
      switch (k) {
        case 0x1c: case 0x36: m.cur += cols - span > c ? 1 : span - cols; break;
        case 0x1d: case 0x34: m.cur += c > 0 ? -1 : cols - span; break;
        case 0x1e: case 0x38: m.cur += m.cur >= cols ? -cols : (rows - 2) * cols; break;
        case 0x1f: case 0x32: m.cur += (rows - 2) * cols > m.cur ? cols : (2 - rows) * cols; break;
      }
      if (m.cur !== m.prev) this.move();
      sys.flush();
    }
    sys.mouseHide();
    this.draw();
    this.c.clip = [0, 0, 0x27f, 0x18f];
    return k === 0x1b || k === 0x30 ? -1 : m.cur;
  }

  draw(): void {
    const { sys, scr, win, gfx } = this.c, m = this.m;
    sys.mouseHide();
    const col = m.cur % this.cols, row = Math.trunc(m.cur / this.cols);
    if (this.w < 8) {
      const xa = this.w * col + this.x0, ya = this.h * row + this.y0;
      const xb = (col + 2) * this.w + this.x0 - 1, yb = (row + 2) * this.h + this.y0 - 1;
      scr.xorRect(xa, ya, xb, yb, 7, this.c.clip ?? null);
      scr.xorRect(xa - 0x21c, ya, xb - 0x21c, yb, 7, this.c.clip ?? null);
    } else if ((this.a239 ^= 1)) {
      const x = csTdiv8(col * this.w + this.x0), y = row * this.h + this.y0;
      win.save(x, y, 4, 0x20);
      scr.glyphMode(x, y, 4, 0x20, gfx.subarray(0x3820), 0x407);
    } else win.closeNow();
    sys.mouseShow();
  }

  move(): void { const m = this.m, si = m.cur; m.cur = m.prev; this.draw(); m.cur = si; this.draw(); }

  hitTest(): void {
    const m = this.m, { x, y } = this.c.sys.mousePos();
    let col = Math.trunc((x - this.x0 - this.w) / this.w), row = Math.trunc((y - this.y0 - this.h) / this.h);
    if (!this.one) { if (this.cols - col - 1 === 0) col = this.cols; }
    else if (col === -1) col = this.cols - 1;
    if (col === m.lastX && row === m.lastY) return;
    m.lastY = row; m.lastX = col;
    if (col >= 0 && this.cols > col && row >= 0 && this.rows - 1 > row) { m.cur = this.cols * row + col; m.hit = 1; }
    else m.hit = 0;
  }

  async getKey(): Promise<number> {
    const { sys } = this.c, m = this.m;
    m.lastX = m.lastY = -1;
    for (;;) {
      sys.rng.random(100);
      const k = m.readEvent();
      if (m.mouseFlag && k === 0x0d) {
        for (;;) {
          m.prev = m.cur;
          this.hitTest();
          if (m.cur !== m.prev) this.move();
          if (!sys.mouseAny()) break;
          await sys.poll();
        }
      }
      if (!k || (m.mouseFlag && !m.hit && k === 0x0d)) { await sys.poll(); continue; }
      if (m.mouseFlag) {
        const { x, y } = sys.mousePos();
        if (this.x0 > x || this.x1 <= x || this.y0 > y || this.y1 <= y) return 0x1b;
      }
      return k;
    }
  }
}
