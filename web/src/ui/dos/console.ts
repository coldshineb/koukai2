// console.ts — 原版文字输出系统 (MAIN.EXE seg0:49bd putc / 4b9c puts / 4965 换行 / 4988 控制码)
import type { Font } from "../../core/font.ts";
import type { Screen } from "../../core/screen.ts";

export interface ConsoleHooks {
  beep?: () => void;
  wait?: (n: number) => void;
}

export class TextConsole {
  scr: Screen;
  font: Font;
  hooks: ConsoleHooks;
  x = 0;
  y = 0;
  lineH = 0x18;
  left = 0;
  right = 0x4f;
  mode = 0;
  fg = 7;
  bg = 0;
  f29 = 0;
  lead = 0;
  esc = 0;
  mono = false;

  constructor(scr: Screen, font: Font, hooks: ConsoleHooks = {}) {
    this.scr = scr;
    this.font = font;
    this.hooks = hooks;
    this.reset();
  }

  reset(): void {
    this.x = 0; this.y = 0; this.lineH = 0x18; this.left = 0; this.right = 0x4f;
    this.mode = 0; this.fg = 7; this.bg = 0; this.f29 = 0; this.lead = 0; this.esc = 0;
    this.mono = false;
  }

  clamp(): void {
    this.x = this.x < 0 ? 0 : Math.min(this.x, 0x4f);
    this.y = this.y < 0 ? 0 : Math.min(this.y, 0x190);
  }

  setCursor(x: number, y: number): void {
    if (x >= 0) this.x = x;
    if (y >= 0) this.y = y;
    this.clamp();
  }

  setColor(c: number): void { if (c <= 7) this.fg = c; }

  newline(): void {
    if (this.x === this.left) return;
    this.x = this.left;
    if (this.y + this.lineH <= 0x190) this.y += this.lineH;
  }

  control(ch: number): void {
    switch (ch) {
      case 0x07: this.hooks.beep?.(); break;
      case 0x08: if (this.x >= 1) this.x--; break;
      case 0x0a: this.newline(); break;
      case 0x0d: this.x = this.left; break;
    }
  }

  drawChar(code: number): void {
    const s = this.scr, cw = this.fg, ch = this.bg || this.mode;
    const isAscii = code < 0x200;
    const isKanji = !isAscii && ((code >= 0x8130 && code <= 0xaf68) || (code >= 0xb030 && code <= 0xd8c3));
    if (!isAscii && !isKanji) return;
    if (s.hdCtx && this.font.decodeCode) {
      const uni = this.font.decodeCode(isAscii ? (code & 0xff) : code);
      if (uni !== null && s.drawTextHd(this.x, this.y, isAscii ? 1 : 2, isAscii ? 16 : 14, uni, cw, this.bg, this.mode)) {
        return;
      }
    }
    if (isAscii) {
      const rows = this.font.asciiRows(code & 0xff);
      if (this.bg) s.glyph(this.x, this.y, 1, 16, rows, cw, 0, ch);
      else s.glyph(this.x, this.y, 1, 16, rows, cw, ch, 0);
    } else {
      const rows = this.font.kanjiRows(code);
      if (this.bg) s.glyph(this.x, this.y, 2, 14, rows, cw, 0, ch);
      else s.glyph(this.x, this.y, 2, 14, rows, cw, ch, 0);
    }
  }

  drawCharAt(col: number, y: number, attr: number, code: number): void {
    const s = this.scr, hi = (attr >> 8) & 0xff, lo = attr & 0xff;
    const isKanji = (code >= 0x8130 && code <= 0xaf68) || (code >= 0xb030 && code <= 0xd8c3);
    const isAscii = !isKanji && code < 0x200;
    if (!isKanji && !isAscii) return;
    const w = isKanji ? 2 : 1, h = isKanji ? 14 : 16;
    if (s.hdCtx && !(attr & 0x8000) && this.font.decodeCode) {
      const uni = this.font.decodeCode(isAscii ? (code & 0xff) : code);
      const bg = this.bg ? hi : 0;
      const mode = this.bg ? 0 : (hi & 0x7f);
      if (uni !== null && s.drawTextHd(col, y, w, h, uni, lo & 15, bg, mode)) return;
    }
    const rows = isKanji ? this.font.kanjiRows(code) : this.font.asciiRows(code & 0xff);
    if (this.bg) s.glyph(col, y, w, h, rows, lo, 0, hi);
    else {
      const t = new Uint8Array(w * h);
      for (let i = 0; i < t.length; i++) t[i] = rows[i];
      s.glyphMode(col, y, w, h, t, attr & 0x7fff);
    }
  }

  putc(c: number): void {
    c &= 0xff;
    if (this.esc) return this.escape(c);
    let code: number;
    if (this.lead) { code = (this.lead << 8) + c; this.lead = 0; }
    else {
      if ((c >= 0x81 && c <= 0xaf) || (c >= 0xb0 && c <= 0xd8)) { this.lead = c; return; }
      if (c === 0x1b) { this.esc = 1; return; }
      if (c < 0x20) { this.control(c); return; }
      code = c;
    }
    const limit = code >= 0x200 ? 0x4e : 0x4f;
    if (limit < this.x) this.newline();
    this.drawChar(code);
    this.x += code >= 0x200 ? 2 : 1;
    if (this.x > this.right) this.newline();
  }

  escape(c: number): void {
    switch (this.esc) {
      case 1:
        switch (c) {
          case 0x3d: this.esc = 2; return;
          case 0x42: this.esc = 7; return;
          case 0x43: this.esc = 4; return;
          case 0x46: this.esc = 8; return;
          case 0x4d: this.esc = 6; return;
          case 0x52: this.esc = 5; return;
          case 0x57: this.hooks.wait?.(1); this.esc = 0; return;
        }
        return;
      case 2: this.y = (c - 0x20) * 8; this.clamp(); this.esc = 3; return;
      case 3: this.x = c - 0x20; this.clamp(); this.esc = 0; return;
      case 4: {
        let n = (c - 0x30) & 0xff;
        if (this.mono) { if (n < 4) n = 0; else if (n < 7) n = 4; }
        this.setColor(n); this.esc = 0; return;
      }
      case 5: this.left = c - 0x20; this.esc = 0; return;
      case 6: this.mode = (c - 0x30) & 0xff; this.esc = 0; return;
      case 7: this.bg = (c - 0x30) & 0xff; this.esc = 0; return;
      case 8: this.f29 = (c - 0x30) & 0xff; this.esc = 0; return;
    }
  }

  puts(bytes: ArrayLike<number>): void {
    for (let i = 0; i < bytes.length && bytes[i]; i++) this.putc(bytes[i]);
  }

  print(str: string): void { this.puts(this.font.encode(str)); }
}
