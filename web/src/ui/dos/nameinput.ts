// nameinput.ts — 姓名输入键盘 (MAIN.EXE 2e09 段, 线性 0x2fdbc..0x30b1c)
import type { Screen } from "../../core/screen.ts";
import type { Sys } from "../../core/sys.ts";
import type { WorldModel } from "../../model/schema_views.ts";
import { writeCstrAtAddr } from "../../model/world_helpers.ts";
import type { TextConsole } from "./console.ts";
import type { MenuSystem } from "./menu.ts";
import type { WindowSystem } from "./window.ts";

const kbHex = (s: string): Uint8Array => Uint8Array.from((s.match(/../g) || []).map(h => parseInt(h, 16)));
const kbCstr = (s: string): Uint8Array => { const b = kbHex(s), o = new Uint8Array(b.length + 1); o.set(b); return o; };

function tvalid(T: number): boolean {
  return (T >= 0x30 && T <= 0x39) || (T >= 0x41 && T <= 0x5a) || (T >= 0x61 && T <= 0x7a) || (T >= 0x80 && T <= 0xfd);
}

export function kbValid(code: number): boolean {
  const L = (code >> 8) & 0xff, T = code & 0xff;
  if (L === 0x82) return T >= 0xa0 && T <= 0xf3;
  if (L >= 0x81 && L <= 0xaf) return tvalid(T);
  if (L >= 0xb0 && L <= 0xd8) return tvalid(T);
  return false;
}

export interface NameInputKeyboardData {
  start: number[];
  end: number[];
  gapFrom: number[];
  gapTo: number[];
  eisu: [number, number];
}

export interface NameInputData {
  strings: Record<string, string>;
  labels: string[];
  keyboard: NameInputKeyboardData;
}

export interface NameInputContext {
  win: WindowSystem;
  con: TextConsole;
  scr: Screen;
  sys: Sys;
  menu: MenuSystem;
  state: { model: WorldModel };
  menuItems: (id: number) => Uint8Array[];
}

export class NameInput {
  c: NameInputContext;
  d: NameInputData;
  S: Record<string, Uint8Array>;
  labels: Uint8Array[];
  K: NameInputKeyboardData;
  page = new Uint16Array(60);
  y0 = 0x130;
  col0 = 0;
  rangeStart = 0;
  rangeEnd = 0;
  pageStart = 0;
  gapFrom = 0;
  gapTo = 0;
  filled = 0;
  max2 = 0;
  buf = new Uint8Array(0x20);
  pos = 0;
  oldPos = 0;
  len = 0;

  constructor(ctx: NameInputContext, data: NameInputData) {
    this.c = ctx;
    this.d = data;
    const S = data.strings;
    this.S = {};
    for (const k in S) this.S[k] = kbCstr(S[k]);
    this.S.kbDot = kbHex(S.kbDot);
    this.labels = data.labels.map(kbCstr);
    this.K = data.keyboard;
  }

  prompt(kind: number, n: number): void {
    const { win, con } = this.c;
    this.y0 = 0x130;
    this.col0 = 0x1d - n * 2;
    win.shadowedSaved(this.col0 - 3, 0x100, (n + 3) * 2, 0x50, 0);
    con.setCursor(this.col0, this.y0 - 0x20);
    if (kind <= 3) con.puts(this.labels[kind]);
    for (let i = 0; i < n; i++) { con.setCursor(i * 2 + this.col0, this.y0 + 2); con.puts(this.S.slot); }
  }

  setRects(): void {
    const R = this.c.menu.rects;
    for (let c = 0; c <= 1; c++) for (let r = 0; r <= 4; r++)
      R[c * 5 + r] = { x0: c * 0x28 + 0x10, x1: c * 0x28 + 0x30, y0: r * 0x18 + 0x10, y1: r * 0x18 + 0x20 };
    for (let c = 0; c <= 3; c++) for (let r = 0; r <= 4; r++)
      R[10 + c * 5 + r] = { x0: (c + 3) << 5, x1: (c + 4) << 5, y0: r * 0x18 + 0x10, y1: r * 0x18 + 0x20 };
    for (let r = 0; r <= 4; r++) for (let c = 0; c <= 11; c++)
      R[30 + r * 12 + c] = { x0: (c + 2) << 4, x1: (c + 3) << 4, y0: (r + 9) << 4, y1: (r + 10) << 4 };
    R[90] = { x0: 0x10, x1: 0x20, y0: 0x90, y1: 0xa0 };
    R[91] = { x0: 0xe0, x1: 0xf0, y0: 0xd0, y1: 0xe0 };
  }

  drawKeyboard(): void {
    const { con, scr } = this.c;
    con.puts(this.S.kbColor2);
    const m31 = this.c.menuItems(31);
    for (let r = 0; r <= 2; r++) for (let c = 0; c <= 1; c++) { con.setCursor(c * 5 + 2, r * 0x18 + 0x10); con.puts(m31[c * 3 + r]); }
    scr.fillCols(2, 0x58, 4, 0x10, 7);
    con.setCursor(2, 0x58); con.puts(this.S.kbSpaces);
    scr.glyphMode(2, 0x58, 1, 3, this.S.kbDot, 0x406);
    con.puts(this.S.kbColor0);
    const m32 = this.c.menuItems(32);
    for (let c = 0; c <= 3; c++) for (let r = 0; r <= 4; r++) { con.setCursor((c + 3) * 4, r * 0x18 + 0x10); con.puts(m32[c * 5 + r]); }
    scr.fillCols(2, 0x88, 0x1c, 0x60, 1);
    scr.fillRectPx(0x12, 0xe8, 0xf1, 0xe8, 0);
    scr.fillRectPx(0x14, 0xe9, 0xf1, 0xe9, 0);
    scr.fillRectPx(0xf0, 0x8a, 0xf0, 0xe8, 0);
    scr.fillRectPx(0xf1, 0x8c, 0xf1, 0xe8, 0);
    con.setCursor(2, 0x90); con.puts(this.S.kbPrev);
    con.setCursor(0x1c, 0xd0); con.puts(this.S.kbNext);
  }

  next(v: number): number { return this.gapFrom === v ? this.gapTo : (v + 1) & 0xffff; }
  prevCode(v: number): number { return this.gapTo === v ? this.gapFrom : (v - 1) & 0xffff; }

  skip(v: number, back: boolean): number {
    for (let n = 0; n < 0x3c; n++) { do v = back ? this.prevCode(v) : this.next(v); while (!kbValid(v)); }
    return v;
  }

  setStroke(cur: number): void {
    const K = this.K, i = cur - 10;
    this.rangeStart = K.start[i]; this.gapTo = K.gapTo[i]; this.pageStart = this.rangeStart;
    this.rangeEnd = K.end[i]; this.gapFrom = K.gapFrom[i];
  }

  drawPage(start: number): void {
    const { scr, con, sys, menu } = this.c;
    if (this.page[0] === this.rangeStart && menu.cur < 0x1e) return;
    sys.mouseHide();
    scr.fillCols(4, 0x90, 0x18, 0x50, 1);
    let drew = 0, si = start;
    for (let row = 0; row < 5; row++) {
      let di = 0;
      while (di < 12) {
        if (kbValid(si)) {
          con.drawCharAt((di + 2) * 2, (row + 9) << 4, 0x0107, si);
          this.page[row * 12 + di] = si; drew = 1;
        }
        si = this.next(si);
        if (this.gapFrom === si && this.gapTo !== this.rangeStart) si = this.gapTo;
        if (this.rangeEnd <= si) { this.filled = row * 12 + di; sys.mouseShow(); return; }
        if (drew === 1) { di++; drew = 0; }
      }
      start = si;
    }
    this.filled = 0x3b;
    sys.mouseShow();
  }

  async drawCursor(): Promise<number> {
    const { con, win } = this.c;
    con.puts(this.S.nameBg7);
    const max = Math.trunc((this.max2 - 1) / 2);
    if (max <= this.pos) return 0;
    if (this.oldPos === this.pos) return 0;
    win.save(this.oldPos * 2 + this.col0, this.y0, 2, 0x10);
    con.setCursor(this.oldPos * 2 + this.col0, this.y0 + 2); con.puts(this.S.markOld);
    await win.close();
    win.save(this.pos * 2 + this.col0, this.y0, 2, 0x10);
    con.setCursor(this.pos * 2 + this.col0, this.y0 + 2); con.puts(this.S.markNew);
    await win.close();
    return 1;
  }

  async insert(code: number): Promise<void> {
    this.c.con.drawCharAt(this.pos * 2 + this.col0, this.y0, 0x0700, code);
    this.buf[this.pos * 2] = code >> 8; this.buf[this.pos * 2 + 1] = code & 0xff;
    this.oldPos = this.pos;
    const max = Math.trunc((this.max2 - 1) / 2);
    if (max - 1 > this.pos) this.pos++;
    if (this.pos === this.oldPos && max - this.pos - 1 === 0) this.len = max;
    else if (this.pos > this.len) this.len++;
    await this.drawCursor();
    await this.c.menu.waitRelease();
  }

  async prevPage(): Promise<void> {
    const v = this.skip(this.pageStart, true);
    if (!(this.rangeStart > v)) { this.pageStart = v; this.drawPage(v); await this.c.menu.waitRelease(); }
  }

  async nextPage(): Promise<void> {
    const v = this.skip(this.pageStart, false);
    if (this.rangeEnd > v) { this.pageStart = v; this.drawPage(v); await this.c.menu.waitRelease(); }
  }

  async enter(): Promise<number> {
    const menu = this.c.menu, cur = menu.cur;
    if (cur < 10) {
      switch (cur) {
        case 0: return 2;
        case 1:
          this.rangeStart = this.pageStart = this.K.eisu[0]; this.rangeEnd = this.K.eisu[1];
          this.drawPage(this.rangeStart); break;
        case 2: return 1;
        case 5: if (this.pos > 0) { this.oldPos = this.pos; this.pos--; await this.drawCursor(); } break;
        case 6: {
          const max = Math.trunc((this.max2 - 1) / 2);
          if (this.len > this.pos && max - 1 > this.pos) { this.oldPos = this.pos; this.pos++; await this.drawCursor(); }
          break;
        }
        case 7: await this.insert(0x8130); break;
      }
      await menu.waitRelease();
      return 0;
    }
    if (cur < 0x1e) { this.setStroke(cur); this.drawPage(this.rangeStart); }
    else if (cur < 0x5a) { if (this.filled + 0x1e >= cur) await this.insert(this.page[cur - 0x1e]); }
    else if (cur === 0x5a) await this.prevPage();
    else await this.nextPage();
    return 0;
  }

  move(k: number): boolean {
    const m = this.c.menu; let c = m.cur;
    switch (k) {
      case 0x1b: case 0x30: c = c < 0x1e ? 0x1e : 0x0a; break;
      case 0x1c: case 0x36:
        if (c === 0x59) c = 0x5b; else if (c === 0x5a) c = 0x1e; else if (c === 0x5b) c = 0x5a;
        else if (c >= 0x1e) c = (c - 0x1e) % 12 === 11 ? c - 11 : c + 1;
        else c = c > 0x18 ? c - 0x19 : c + 5;
        break;
      case 0x1d: case 0x34:
        if (c === 0x1e) c = 0x5a; else if (c === 0x5a) c = 0x5b; else if (c === 0x5b) c = 0x59;
        else if (c >= 0x1e) c = (c - 0x1e) % 12 === 0 ? c + 11 : c - 1;
        else c = c >= 5 ? c - 5 : c + 0x19;
        break;
      case 0x1e: case 0x38:
        if (c > 0x59) break;
        if (c >= 0x1e) c = c >= 0x2a ? c - 12 : c + 0x30;
        else c = c % 5 === 0 ? c + 4 : c - 1;
        break;
      case 0x1f: case 0x32:
        if (c > 0x59) break;
        if (c >= 0x1e) c = c > 0x4d ? c - 0x30 : c + 12;
        else c = c % 5 === 4 ? c - 4 : c + 1;
        break;
      default: return false;
    }
    m.cur = c; return true;
  }

  async run(dest: number, max: number): Promise<1 | 2 | 3> {
    const { win, menu, sys } = this.c;
    menu.count = 0x75;
    this.setRects();
    win.shadowedSaved(0, 0, 0x20, 0xf8, 1);
    this.drawKeyboard();
    this.max2 = max * 2 + 1;
    this.buf = new Uint8Array(0x20); this.buf.set(this.S.blank);
    menu.cur = menu.prev = 0x0a;
    this.page[0] = 0xffff;
    this.setStroke(0x0a);
    this.drawPage(this.rangeStart);
    menu.highlight(0);
    this.pos = 0; this.oldPos = 1;
    await this.drawCursor();
    this.len = 0;
    sys.mouseShow();
    for (;;) {
      const k = await menu.getKeyFree();
      menu.prev = menu.cur;
      if (k === 0x0d) {
        const r = await this.enter();
        if (r === 1) {
          while (this.byteAt(this.len * 2 - 2) === 0x81 && this.byteAt(this.len * 2 - 1) === 0x30) this.len--;
          this.buf[this.len * 2] = 0;
          if (this.len) {
            this.buf[this.len * 2] = 0;
            const n = this.buf.indexOf(0);
            writeCstrAtAddr(this.c.state.model, dest, this.buf, n);
            sys.mouseHide(); await win.close(); return 1;
          }
          sys.mouseHide(); await win.close(); return 3;
        }
        if (r === 2) { sys.mouseHide(); await win.close(); return 2; }
      } else if (k === 0x31) { menu.highlight(0); await this.prevPage(); menu.highlight(0); }
      else if (k === 0x33) { menu.highlight(0); await this.nextPage(); menu.highlight(0); }
      else this.move(k);
      if (menu.cur !== menu.prev) menu.moveHighlight();
    }
  }

  byteAt(i: number): number { return i >= 0 ? this.buf[i] : i === -2 ? this.max2 & 0xff : (this.max2 >> 8) & 0xff; }

  async renameHero(personDS: number, n = 6): Promise<number> {
    const { win } = this.c;
    this.prompt(0, n);
    if (await this.run(personDS, n) === 2) { await win.close(); return 0; }
    await win.close();
    this.prompt(1, n);
    if (await this.run(personDS + 13, n) === 2) { await win.close(); return 0; }
    await win.close();
    return 1;
  }
}
