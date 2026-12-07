// window.ts — 原版窗口绘制 (MAIN.EXE seg0:7358 / 74f7 / 773c / 7779)
import type { Screen, ScreenSnapshot } from "../../core/screen.ts";
import type { Sys } from "../../core/sys.ts";
import type { TextConsole } from "./console.ts";

export const FRAME_TL = 0x2c20, FRAME_TR = 0x2c40, FRAME_BL = 0x2c60, FRAME_BR = 0x2c80, FRAME_EDGES = 0x2ca0;
export const WINDOW_FILL = 7;

const SHADOW_A = Uint8Array.of(0xfa, 0xfa, 0xfa, 0xfa, 0xf5, 0xf5, 0xf5, 0xf5);
const SHADOW_B = Uint8Array.of(0xaa, 0xaa, 0xaa, 0xaa, 0x55, 0x55, 0x55, 0x55);
const SHADOW_C = Uint8Array.of(0xaf, 0xaf, 0xaf, 0xaf, 0x5f, 0x5f, 0x5f, 0x5f);

export interface SavedWindowEntry {
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  snap?: ScreenSnapshot;
  frameW?: number;
  frameH?: number;
  hasShadow?: boolean;
  wideTalk?: boolean;
  onClose?: () => void;
}

export interface WindowSystemOptions {
  wait?: (n: number) => void | Promise<void>;
  options?: { readonly animate: boolean };
  sys?: Sys | null;
}

export class WindowSystem {
  scr: Screen;
  con: TextConsole;
  gfx: Uint8Array;
  wait: (n: number) => void | Promise<void>;
  options: { readonly animate: boolean };
  sys: Sys | null;
  stack: SavedWindowEntry[] = [];

  constructor(
    scr: Screen,
    con: TextConsole,
    gfx: Uint8Array,
    { wait = () => {}, options = { animate: true }, sys = null }: WindowSystemOptions = {},
  ) {
    this.scr = scr;
    this.con = con;
    this.gfx = gfx;
    this.wait = wait;
    this.options = options;
    this.sys = sys;
    this.scr.winStackRef = this.stack;
  }

  save(x: number, y: number, w: number, h: number): void {
    this.sys?.mouseHide();
    const snap = this.scr.saveRegion(x * 8, y, w * 8, h);
    this.stack.push({ x, y, w, h, snap });
    this.sys?.mouseShow();
  }

  restoreRows(win: SavedWindowEntry, fromRow: number, toY: number, rows: number): void {
    this.scr.restoreRegion(win.snap!, fromRow, toY, rows);
  }

  async close(): Promise<void> {
    this.sys?.mouseHide();
    const win = this.stack.pop();
    if (!win) { this.sys?.mouseShow(); return; }
    if (win.wideTalk) { win.onClose?.(); this.sys?.mouseShow(); return; }
    const h = win.h!;
    const y = win.y!;
    if (h > 16 && this.options.animate) {
      const n = (Math.abs(h) >> 4) + 1;
      for (let i = 0; i < n; i++) {
        this.restoreRows(win, i * 8, y + i * 8, 8);
        this.restoreRows(win, h - 8 - i * 8, y + h - 8 * (i + 1), 8);
        await this.wait(1);
      }
    } else this.restoreRows(win, 0, y, h);
    this.sys?.mouseShow();
  }

  closeNow(): void {
    this.sys?.mouseHide();
    const win = this.stack.pop();
    if (win) {
      if (win.wideTalk) win.onClose?.();
      else this.restoreRows(win, 0, win.y!, win.h!);
    }
    this.sys?.mouseShow();
  }

  grab(x: number, y: number, w: number, h: number): SavedWindowEntry {
    this.save(x, y, w, h);
    return this.stack.pop()!;
  }

  putBack(win: SavedWindowEntry): void { this.restoreRows(win, 0, win.y!, win.h!); }

  shadowedSaved(x: number, y: number, w: number, h: number, style = 0): void {
    this.save(x, y, w + 1, h + 4);
    const top = this.stack[this.stack.length - 1];
    if (top) { top.frameW = w; top.frameH = h; top.hasShadow = true; }
    this.shadowed(x, y, w, h, style);
  }

  put(col: number, y: number, off: number): void { this.scr.putPlanar(col, y, 1, 8, this.gfx, off); }

  labelBox(x: number, y: number, w: number, h: number): void {
    const c = this.con, s = this.scr;
    c.right = w + x - 3; c.left = x + 2; c.setCursor(x + 2, y + 8);
    this.save(x, y, w, h);
    for (let r = 0; r < h; r += 2) for (let i = 0; i < w; i++) this.andPattern(x + i, y + r, SHADOW_B);
    const X0 = x << 3, X1 = ((x + w) << 3) - 1, Y1 = h + y - 1;
    s.fillRectPx(X0, Y1, X1, Y1, 0);
    s.fillRectPx(X1, y, X1, Y1, 0);
    s.fillRectPx(X0, y, X1, y, 7);
    s.fillRectPx(X0, y, X0, Y1, 7);
  }

  andPattern(col: number, y: number, pat: Uint8Array): void {
    const s = this.scr; if (!s.inBounds(col, y, 1, 2)) return;
    for (let r = 0; r < 2; r++) {
      const o = (y + r) * 640 + col * 8, p = r * 4;
      for (let i = 0; i < 8; i++) {
        const sh = 7 - i;
        const m = ((pat[p] >> sh) & 1) | (((pat[p + 1] >> sh) & 1) << 1) | (((pat[p + 2] >> sh) & 1) << 2) | (((pat[p + 3] >> sh) & 1) << 3);
        s.fb[o + i] &= m;
      }
    }
    s.dirty = true;
  }

  frame(x: number, y: number, w: number, h: number, style = 0, { shadow = false }: { shadow?: boolean } = {}): void {
    this.sys?.mouseHide();
    const s = this.scr;
    if (!s.drawWindowHd?.(x, y, w, h, style, { shadow })) {
      const e = FRAME_EDGES + style * 0x80, g = this.gfx;
      this.put(x, y, FRAME_TL);
      s.tile(x + 1, y, w - 2, 8, g, e);
      this.put(x + w - 1, y, FRAME_TR);
      s.tile(x, y + 8, 1, h - 16, g, e + 0x20);
      s.fillCols(x + 1, y + 8, w - 2, h - 16, WINDOW_FILL);
      s.tile(x + w - 1, y + 8, 1, h - 16, g, e + 0x40);
      this.put(x, y + h - 8, FRAME_BL);
      s.tile(x + 1, y + h - 8, w - 2, 8, g, e + 0x60);
      this.put(x + w - 1, y + h - 8, FRAME_BR);
    }
    const c = this.con;
    c.left = x + 1; c.right = x + w - 2; c.setCursor(x + 1, y + 8);
    c.puts(Uint8Array.of(0x1b, 0x43, 0x30, 0x1b, 0x42, 0x37, 0));
    this.sys?.mouseShow();
  }

  async open(x: number, y: number, w: number, h: number, style = 0): Promise<void> {
    this.save(x, y, w, h);
    this.con.puts(Uint8Array.of(0x1b, 0x43, 0x30, 0x1b, 0x42, 0x37, 0));
    if (!this.options.animate) { this.padded(x, y, w, h, style); return; }
    const s = this.scr;
    if (s.hdCtx) {
      const steps = Math.min(6, Math.max(2, Math.trunc(w / 4)));
      const midX = x + Math.trunc(w / 2);
      for (let i = 1; i <= steps; i++) {
        const curW = i === steps ? w : Math.max(4, Math.round((w * i) / steps));
        const curX = i === steps ? x : Math.max(x, midX - Math.trunc(curW / 2));
        s.drawWindowHd(curX, y, curW, h, style);
        await this.wait(1);
      }
    } else {
      const g = this.gfx, e = FRAME_EDGES + style * 0x80;
      const half = Math.trunc((w - 1) / 2);
      let L = x + half - 1, R = x + w - half;
      for (let i = 0; half > i; i++, L--, R++) {
        this.put(L, y, FRAME_TL);
        s.putPlanar(L + 1, y, 1, 8, g, e);
        this.put(R, y, FRAME_TR);
        s.putPlanar(R - 1, y, 1, 8, g, e);
        s.tile(L, y + 8, 1, h - 16, g, e + 0x20);
        s.tile(R, y + 8, 1, h - 16, g, e + 0x40);
        s.fillCols(L + 1, y + 8, 1, h - 16, WINDOW_FILL);
        s.fillCols(R - 1, y + 8, 1, h - 16, WINDOW_FILL);
        this.put(L, y + h - 8, FRAME_BL);
        s.putPlanar(L + 1, y + h - 8, 1, 8, g, e + 0x60);
        this.put(R, y + h - 8, FRAME_BR);
        s.putPlanar(R - 1, y + h - 8, 1, 8, g, e + 0x60);
        await this.wait(1);
      }
    }
    const c = this.con; c.right = x + w - 3; c.left = x + 2; c.setCursor(x + 2, y + 16);
  }

  padded(x: number, y: number, w: number, h: number, style = 0): void {
    this.frame(x, y, w, h, style);
    const c = this.con; c.right = x + w - 3; c.left = x + 2; c.setCursor(x + 2, y + 16);
  }

  shadowed(x: number, y: number, w: number, h: number, style = 0): void {
    if (this.scr.hdCtx) {
      this.frame(x, y, w, h, style, { shadow: true });
      const c = this.con; c.right = x + w - 3; c.left = x + 2; c.setCursor(x + 2, y + 16);
      return;
    }
    this.frame(x, y, w, h, style);
    const c = this.con; c.right = x + w - 3; c.left = x + 2; c.setCursor(x + 2, y + 16);
    let sy = y;
    for (let i = 0; Math.trunc(h / 2) > i; i++, sy += 2) this.andPattern(x + w, sy + 4, SHADOW_C);
    for (let k = 0; k < 2; k++, sy += 2) {
      this.andPattern(x, sy, SHADOW_A);
      for (let n = w - 1, cx = x; n > 0; n--) this.andPattern(++cx, sy, SHADOW_B);
    }
  }
}
