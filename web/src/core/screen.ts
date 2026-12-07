// screen.ts — 现代 HD 2D Canvas 混合显示模型 (兼容原版 640x400 逻辑座标 + 2x HD RGBA PNG 图层)
import { syncDomDialog, type WideDialogState } from "../ui/modal_base.ts";
import { hideDomWorldHud } from "../ui/world_hud.ts";
import { hideDomBattleHud } from "../ui/battle_hud.ts";
import { hideDomDuelHud } from "../ui/duel_hud.ts";
import { toSimp } from "../ui/t2s.ts";
import type { ArtRegistry } from "./art_registry.ts";

export const SCREEN_W = 640;
export const SCREEN_H = 400;
export const CANVAS_H = 480;
export const Y_OFFSET = 40;
export const HD_SCALE = 2;
export const VIEW_W = 1280;
export const VIEW_H = 720;
export const LEGACY_SCALE = 1.8;   // 640×1.8 = 1152, 400×1.8 = 720 (刚好填满 720 高，无上下黑边)
export const LEGACY_OFF_X = 64;    // (1280 - 1152) / 2 = 64

export interface ScreenAtmosphere {
  active: boolean;
  mode: string;
  weather: number;
  atSea: boolean;
}

export interface ScreenCursorState {
  visible?: boolean | number;
  x: number;
  y: number;
  shape: number;
  gfx: Uint8Array;
  color?: number;
}

export interface ScreenSnapshot {
  x: number;
  y: number;
  w: number;
  h: number;
  x0: number;
  y0: number;
  cw: number;
  ch: number;
  fbData: Uint8Array;
  maskData: Uint8Array;
  hdImg: ImageData | null;
}

export interface SafeInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface LegacyRect {
  x: number;
  y: number;
  w: number;
  h: number;
  scale: number;
}

export type WideRenderFn = (ctx: CanvasRenderingContext2D, scr: Screen) => void;

export interface WideSeaCam {
  camX: number;
  camY: number;
  baseWX: number;
  baseWY: number;
  tile: number;
  viewW: number;
  viewH: number;
  vx1006: number;
  vy1008: number;
  worldW: number;
  worldH: number;
  viewCols: number;
  viewRows: number;
}

export function dac8(v4: number): number {
  const v6 = v4 * 4;
  return (v6 << 2) | (v6 >> 4);
}

// 由 4 个平面字节 (8 像素) 求像素索引
function expand(fb: Uint8Array, o: number, b0: number, b1: number, b2: number, b3: number): void {
  for (let i = 0; i < 8; i++) {
    const s = 7 - i;
    fb[o + i] = ((b0 >> s) & 1) | (((b1 >> s) & 1) << 1) | (((b2 >> s) & 1) << 2) | (((b3 >> s) & 1) << 3);
  }
}

export class Screen {
  fb: Uint8Array;
  hdMask: Uint8Array;
  raw: Uint8Array;
  lut: Uint32Array;
  refLut: Uint32Array;
  dirty = true;
  full: Uint8Array | null = null;
  border = 0;
  _hdCanvas: HTMLCanvasElement | null = null;
  _hdCtx: CanvasRenderingContext2D | null = null;
  fbCanvas: HTMLCanvasElement | null = null;
  fbCtx: CanvasRenderingContext2D | null = null;
  fbImg: ImageData | null = null;
  fbOut: Uint32Array | null = null;
  atmosphere: ScreenAtmosphere = { active: false, mode: "day", weather: 0, atSea: false };
  wideRenderer: WideRenderFn | null = null;
  wideDialog: WideDialogState | null = null;
  wideArt: ArtRegistry | null = null;
  wideOverlays: WideRenderFn[] = [];
  winStackRef: unknown[] | null = null;
  _skipHud?: boolean;
  _battleMsg?: (() => string) | null;
  viewW = VIEW_W;
  viewH = VIEW_H;
  safeInsets: SafeInsets = { top: 0, right: 0, bottom: 0, left: 0 };
  legacyRect: LegacyRect = { x: LEGACY_OFF_X, y: 0, w: Math.round(SCREEN_W * LEGACY_SCALE), h: VIEW_H, scale: LEGACY_SCALE };
  canvas: HTMLCanvasElement | null = null;
  dpr = 1;
  ctx: CanvasRenderingContext2D | null = null;
  img: ImageData | null = null;
  out: Uint32Array | null = null;
  cursor: ScreenCursorState | null = null;
  lastCursor = "";
  matteColor?: string;
  _battleHudActive?: boolean;
  _duelHudActive?: boolean;
  _wideSeaCam: WideSeaCam | null = null;

  constructor(canvas: HTMLCanvasElement | null = null) {
    this.fb = new Uint8Array(SCREEN_W * SCREEN_H);
    this.hdMask = new Uint8Array(SCREEN_W * SCREEN_H);
    this.raw = new Uint8Array(48);
    this.lut = new Uint32Array(16);
    this.refLut = new Uint32Array(16);
    if (canvas) {
      this.canvas = canvas;
      this.dpr = typeof window !== "undefined" ? Math.min(2, Math.max(1, window.devicePixelRatio || 1)) : 1;
      canvas.width = Math.round(VIEW_W * this.dpr);
      canvas.height = Math.round(VIEW_H * this.dpr);
      this.ctx = canvas.getContext("2d", { alpha: false });
      if (this.ctx) {
        this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        this.ctx.imageSmoothingEnabled = true;
        this.ctx.fillStyle = "#070f1c";
        this.ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      }

      // 索引层合成用离屏画布 (640x480, 支持完整片头与透明打洞)
      this.fbCanvas = document.createElement("canvas");
      this.fbCanvas.width = SCREEN_W;
      this.fbCanvas.height = CANVAS_H;
      this.fbCtx = this.fbCanvas.getContext("2d");
      if (this.fbCtx) {
        this.img = this.fbCtx.createImageData(SCREEN_W, CANVAS_H);
        this.out = new Uint32Array(this.img.data.buffer);
      }
    }
  }

  get hdCanvas(): HTMLCanvasElement | null {
    if (!this._hdCanvas && this.canvas) {
      const c = document.createElement("canvas");
      c.width = SCREEN_W * HD_SCALE;
      c.height = SCREEN_H * HD_SCALE;
      this._hdCanvas = c;
      this._hdCtx = c.getContext("2d", { willReadFrequently: true });
      if (this._hdCtx) this._hdCtx.imageSmoothingEnabled = false;
    }
    return this._hdCanvas;
  }

  get hdCtx(): CanvasRenderingContext2D | null {
    if (!this._hdCtx && this.canvas) void this.hdCanvas;
    return this._hdCtx;
  }

  releaseHdCanvas(): void {
    if (this._hdCanvas) {
      this._hdCanvas.width = 0;
      this._hdCanvas.height = 0;
      this._hdCanvas = null;
    }
    this._hdCtx = null;
  }

  clearHdRect(x: number, y: number, w: number, h: number): void {
    const x0 = Math.max(0, x | 0), y0 = Math.max(0, y | 0);
    const x1 = Math.min(SCREEN_W, (x + w) | 0), y1 = Math.min(SCREEN_H, (y + h) | 0);
    if (x0 >= x1 || y0 >= y1) return;
    for (let r = y0; r < y1; r++) this.hdMask.fill(0, r * SCREEN_W + x0, r * SCREEN_W + x1);
  }

  setHdRect(x: number, y: number, w: number, h: number): void {
    const x0 = Math.max(0, x | 0), y0 = Math.max(0, y | 0);
    const x1 = Math.min(SCREEN_W, (x + w) | 0), y1 = Math.min(SCREEN_H, (y + h) | 0);
    if (x0 >= x1 || y0 >= y1) return;
    for (let r = y0; r < y1; r++) this.hdMask.fill(1, r * SCREEN_W + x0, r * SCREEN_W + x1);
  }

  // 将目前 fb 区块烘焙至 hdCanvas (供透明 PNG 叠加于原版窗口/底图上时保持正确背景)
  bakeFbToHd(x: number, y: number, w: number, h: number): void {
    if (!this.hdCtx) return;
    const x0 = Math.max(0, x | 0), y0 = Math.max(0, y | 0);
    const x1 = Math.min(SCREEN_W, (x + w) | 0), y1 = Math.min(SCREEN_H, (y + h) | 0);
    if (x0 >= x1 || y0 >= y1) return;
    let hasZero = false;
    for (let r = y0; r < y1 && !hasZero; r++) {
      const off = r * SCREEN_W;
      for (let c = x0; c < x1; c++) if (!this.hdMask[off + c]) { hasZero = true; break; }
    }
    if (!hasZero) return;
    const bw = x1 - x0, bh = y1 - y0;
    const img = this.hdCtx.getImageData(x0 * HD_SCALE, y0 * HD_SCALE, bw * HD_SCALE, bh * HD_SCALE);
    const d32 = new Uint32Array(img.data.buffer);
    const fb = this.fb, lut = this.refLut, mask = this.hdMask;
    for (let r = 0; r < bh; r++) {
      const sy = (y0 + r) * SCREEN_W + x0;
      for (let c = 0; c < bw; c++) {
        if (mask[sy + c]) continue;
        const col = lut[fb[sy + c] & 15];
        const rx = c * HD_SCALE, ry = r * HD_SCALE, stride = bw * HD_SCALE;
        for (let dy = 0; dy < HD_SCALE; dy++) {
          const row = (ry + dy) * stride + rx;
          for (let dx = 0; dx < HD_SCALE; dx++) d32[row + dx] = col;
        }
        mask[sy + c] = 1;
      }
    }
    this.hdCtx.putImageData(img, x0 * HD_SCALE, y0 * HD_SCALE);
  }

  // 绘制现代 PNG / 图集切片至 HD 2D 图层 (座标与尺寸皆为逻辑 640x400 像素)
  drawImage(
    img: CanvasImageSource | null | undefined,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    dx: number,
    dy: number,
    dw = sw,
    dh = sh,
    { transparent = false, smooth = null }: { transparent?: boolean; smooth?: boolean | null } = {},
  ): void {
    if (!this.hdCtx || !img) return;
    if (transparent) this.bakeFbToHd(dx, dy, dw, dh);
    else this.setHdRect(dx, dy, dw, dh);
    const prevSmooth = this.hdCtx.imageSmoothingEnabled;
    this.hdCtx.imageSmoothingEnabled = smooth !== null ? smooth : (sw > dw || sh > dh);
    this.hdCtx.drawImage(img, sx, sy, sw, sh, dx * HD_SCALE, dy * HD_SCALE, dw * HD_SCALE, dh * HD_SCALE);
    this.hdCtx.imageSmoothingEnabled = prevSmooth;
    this.dirty = true;
  }

  // 依全亮度目标调色盘将索引色 (0..15) 转为 CSS rgb()，避免 fadeBlack() 期间画出的 HD 文字/窗口变成全黑
  colorCss(idx: number): string {
    const c = this.refLut[idx & 15] >>> 0;
    const r = c & 0xff, g = (c >>> 8) & 0xff, b = (c >>> 16) & 0xff;
    return `rgb(${r},${g},${b})`;
  }

  setTargetPaletteRaw(raw: ArrayLike<number> | null | undefined): void {
    if (!raw || raw.length < 48) return;
    let maxV = 0;
    for (let i = 0; i < 48; i++) if (raw[i] > maxV) maxV = raw[i];
    if (maxV < 4) return;
    for (let i = 0; i < 16; i++) {
      const b = dac8(raw[i * 3]), r = dac8(raw[i * 3 + 1]), g = dac8(raw[i * 3 + 2]);
      this.refLut[i] = 0xff000000 | (b << 16) | (g << 8) | r;
    }
  }

  // Phase 6: HD 2D Canvas 矢量文字绘制 (座标与栏宽沿用原版 640x400 格线，100% 原版文本零杜撰)
  drawTextHd(col: number, y: number, wCols: number, hPx: number, ch: string, fgIdx: number, bgIdx: number, mode: number): boolean {
    if (!this.hdCtx || !this.inBounds(col, y, wCols, hPx)) return false;
    if (!bgIdx && (mode === 1 || mode === 2 || mode === 3)) return false;
    const dx = col * 8, dy = y, dw = wCols * 8, dh = hPx;
    const ctx = this.hdCtx;
    if (bgIdx > 0) {
      ctx.fillStyle = this.colorCss(bgIdx);
      ctx.fillRect(dx * HD_SCALE, dy * HD_SCALE, dw * HD_SCALE, dh * HD_SCALE);
      this.setHdRect(dx, dy, dw, dh);
    } else if (mode === 0) {
      ctx.fillStyle = this.colorCss(0);
      ctx.fillRect(dx * HD_SCALE, dy * HD_SCALE, dw * HD_SCALE, dh * HD_SCALE);
      this.setHdRect(dx, dy, dw, dh);
    } else {
      this.bakeFbToHd(dx, dy, dw, dh);
    }
    if (ch && ch !== " ") {
      const isWide = wCols >= 2;
      const fontSize = isWide ? Math.round(13.5 * HD_SCALE) : Math.round(13 * HD_SCALE);
      ctx.font = isWide
        ? `600 ${fontSize}px "Noto Serif SC", serif`
        : `600 ${fontSize}px "Consolas", "Noto Serif SC", monospace`;
      ctx.fillStyle = this.colorCss(fgIdx);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(toSimp(ch), (dx + dw / 2) * HD_SCALE, (dy + dh / 2 + 0.5) * HD_SCALE, dw * HD_SCALE);
    }
    this.dirty = true;
    return true;
  }

  // HD 2D Canvas 现代大航海羊皮纸/古铜金木框窗体绘制
  drawWindowHd(col: number, y: number, wCols: number, hPx: number, style = 0, { shadow = false }: { shadow?: boolean } = {}): boolean {
    if (!this.hdCtx || !this.inBounds(col, y, wCols, hPx)) return false;
    const dx = col * 8, dy = y, dw = wCols * 8, dh = hPx;
    const S = HD_SCALE;
    const ctx = this.hdCtx;

    if (shadow) {
      this.bakeFbToHd(dx, dy, Math.min(SCREEN_W - dx, dw + 8), Math.min(SCREEN_H - dy, dh + 4));
      ctx.fillStyle = "rgba(8, 12, 22, 0.42)";
      ctx.fillRect((dx + 5) * S, (dy + 4) * S, dw * S, dh * S);
    }

    this.setHdRect(dx, dy, dw, dh);
    const x0 = dx * S, y0 = dy * S, W = dw * S, H = dh * S;
    const pad = 7 * S;

    const outerWood = style === 1 ? "#2b3b52" : "#3a2514";
    const brassHi = style === 1 ? "#e6c67c" : "#cfa85b";
    const brassLo = style === 1 ? "#8c6d32" : "#785724";

    ctx.fillStyle = outerWood;
    ctx.fillRect(x0, y0, W, H);

    ctx.fillStyle = this.colorCss(7);
    if (W > pad * 2 && H > pad * 2) {
      ctx.fillRect(x0 + pad, y0 + pad, W - pad * 2, H - pad * 2);
    }

    ctx.strokeStyle = brassHi;
    ctx.lineWidth = S;
    ctx.strokeRect(x0 + 1.5 * S, y0 + 1.5 * S, W - 3 * S, H - 3 * S);

    ctx.strokeStyle = brassLo;
    ctx.lineWidth = S;
    if (W > pad * 2 && H > pad * 2) {
      ctx.strokeRect(x0 + pad - 0.5 * S, y0 + pad - 0.5 * S, W - pad * 2 + S, H - pad * 2 + S);
    }

    const rivet = 2 * S;
    ctx.fillStyle = brassHi;
    ctx.fillRect(x0 + 3 * S, y0 + 3 * S, rivet, rivet);
    ctx.fillRect(x0 + W - 5 * S, y0 + 3 * S, rivet, rivet);
    ctx.fillRect(x0 + 3 * S, y0 + H - 5 * S, rivet, rivet);
    ctx.fillRect(x0 + W - 5 * S, y0 + H - 5 * S, rivet, rivet);

    this.dirty = true;
    return true;
  }

  // 保存与还原矩形区域 (同时保存 fb、hdMask 与 hdCanvas 真彩像素，供 WindowSystem 使用)
  saveRegion(x: number, y: number, w: number, h: number): ScreenSnapshot {
    const x0 = Math.max(0, x | 0), y0 = Math.max(0, y | 0);
    const x1 = Math.min(SCREEN_W, (x + w) | 0), y1 = Math.min(SCREEN_H, (y + h) | 0);
    const cw = Math.max(0, x1 - x0), ch = Math.max(0, y1 - y0);
    const fbData = new Uint8Array(w * h);
    const maskData = new Uint8Array(w * h);
    for (let r = 0; r < h; r++) {
      const yy = y + r; if (yy < 0 || yy >= SCREEN_H) continue;
      fbData.set(this.fb.subarray(yy * SCREEN_W + x, yy * SCREEN_W + x + w), r * w);
      maskData.set(this.hdMask.subarray(yy * SCREEN_W + x, yy * SCREEN_W + x + w), r * w);
    }
    const hdImg = (this.hdCtx && cw > 0 && ch > 0)
      ? this.hdCtx.getImageData(x0 * HD_SCALE, y0 * HD_SCALE, cw * HD_SCALE, ch * HD_SCALE)
      : null;
    return { x, y, w, h, x0, y0, cw, ch, fbData, maskData, hdImg };
  }

  restoreRegion(snap: ScreenSnapshot, fromRow: number, toY: number, rows: number): void {
    const W = snap.w;
    for (let r = 0; r < rows; r++) {
      const yy = toY + r, sr = fromRow + r;
      if (yy < 0 || yy >= SCREEN_H || sr < 0 || sr >= snap.h) continue;
      this.fb.set(snap.fbData.subarray(sr * W, sr * W + W), yy * SCREEN_W + snap.x);
      this.hdMask.set(snap.maskData.subarray(sr * W, sr * W + W), yy * SCREEN_W + snap.x);
    }
    if (this.hdCtx && snap.hdImg && snap.cw > 0) {
      const sr0 = Math.max(0, fromRow - (snap.y0 - snap.y));
      const sr1 = Math.min(snap.ch, sr0 + rows);
      if (sr1 > sr0) {
        const destY = (toY + (sr0 - (fromRow - (snap.y0 - snap.y)))) * HD_SCALE;
        this.hdCtx.putImageData(
          snap.hdImg,
          snap.x0 * HD_SCALE,
          destY - sr0 * HD_SCALE,
          0,
          sr0 * HD_SCALE,
          snap.cw * HD_SCALE,
          (sr1 - sr0) * HD_SCALE,
        );
      }
    }
    this.dirty = true;
  }

  // raw: 48 bytes, 每色 (B,R,G) 0..15 — 与 MAIN.EXE seg0:159b set_palette 相同
  setPaletteRaw(raw: ArrayLike<number>, start = 0, count = 16): void {
    for (let i = 0; i < count * 3; i++) this.raw[start * 3 + i] = raw[i];
    for (let i = 0; i < 16; i++) {
      const b = dac8(this.raw[i * 3]), r = dac8(this.raw[i * 3 + 1]), g = dac8(this.raw[i * 3 + 2]);
      const col = 0xff000000 | (b << 16) | (g << 8) | r;
      this.lut[i] = col;
      if (!this.refLut[7]) this.refLut[i] = col;
    }
    this.dirty = true;
  }

  // 以 6 比特 DAC 值直接设置一个颜色 (片头 OPEN.EXE / 结局 END.EXE 以逐色写 DAC; 同步更新 raw 避免 maxPal 误判为全黑)
  setDac6(i: number, r: number, g: number, b: number): void {
    const idx = i & 15;
    const c = (v: number) => ((v & 63) << 2) | ((v & 63) >> 4);
    this.raw[idx * 3] = (b >> 2) & 15;
    this.raw[idx * 3 + 1] = (r >> 2) & 15;
    this.raw[idx * 3 + 2] = (g >> 2) & 15;
    this.lut[idx] = 0xff000000 | (c(b) << 16) | (c(g) << 8) | c(r);
    this.dirty = true;
  }

  clear(c = 0): void {
    this.fb.fill(c);
    this.hdMask.fill(0);
    if (this._hdCtx) this._hdCtx.clearRect(0, 0, SCREEN_W * HD_SCALE, SCREEN_H * HD_SCALE);
    this.dirty = true;
  }

  inBounds(col: number, y: number, w: number, h: number): boolean {
    return col >= 0 && w > 0 && col + w <= 80 && y >= 0 && h > 0 && y + h <= 400;
  }

  // seg0:02a7 mode 0 — 平面字节交错图块 (每 8 像素 4 bytes) 直接覆写; dbl=每行重复一次
  putPlanar(col: number, y: number, w: number, h: number, src: ArrayLike<number>, off = 0, dbl = false): number {
    if (!this.inBounds(col, y, w, h * (dbl ? 2 : 1))) return -1;
    this.clearHdRect(col * 8, y, w * 8, h * (dbl ? 2 : 1));
    const fb = this.fb; let s = off;
    for (let r = 0; r < h; r++) {
      const rs = s;
      for (let k = 0; k < (dbl ? 2 : 1); k++) {
        s = rs; const yy = y + r * (dbl ? 2 : 1) + k;
        for (let c = 0; c < w; c++, s += 4) expand(fb, yy * SCREEN_W + (col + c) * 8, src[s], src[s + 1], src[s + 2], src[s + 3]);
      }
    }
    this.dirty = true; return 0;
  }

  // seg0:08a6 — 以 8 行图样 (每行 4 个平面字节) 平铺, 纵向相位 = y & 7
  tile(col: number, y: number, w: number, h: number, src: ArrayLike<number>, off: number): void {
    if (!this.inBounds(col, y, w, h)) return;
    this.clearHdRect(col * 8, y, w * 8, h);
    const fb = this.fb;
    for (let r = 0; r < h; r++) {
      const p = off + ((y + r) & 7) * 4, o = (y + r) * SCREEN_W + col * 8;
      for (let c = 0; c < w; c++) expand(fb, o + c * 8, src[p], src[p + 1], src[p + 2], src[p + 3]);
    }
    this.dirty = true;
  }

  // seg0:0906 — 以单色填满 (栏为单位)
  fillCols(col: number, y: number, w: number, h: number, color: number): void {
    if (!this.inBounds(col, y, w, h)) return;
    this.clearHdRect(col * 8, y, w * 8, h);
    for (let r = 0; r < h; r++) this.fb.fill(color & 15, (y + r) * SCREEN_W + col * 8, (y + r) * SCREEN_W + (col + w) * 8);
    this.dirty = true;
  }

  // seg0:0ad1 画一点 (4 个平面依颜色比特 OR/AND, 等于直接写入颜色)
  pset(x: number, y: number, color: number): void {
    if (x < 0 || x >= SCREEN_W || y < 0 || y >= SCREEN_H) return;
    const idx = y * SCREEN_W + x;
    this.fb[idx] = color & 15; this.hdMask[idx] = 0; this.dirty = true;
  }

  // seg0:09aa 以像素座标填满矩形 (含两端点), 单色 (经 7264 调用时已排序)
  fillRectPx(x0: number, y0: number, x1: number, y1: number, color: number): void {
    if (x1 < x0) [x0, x1] = [x1, x0];
    if (y1 < y0) [y0, y1] = [y1, y0];
    const cx0 = Math.max(0, x0), cx1 = Math.min(SCREEN_W - 1, x1);
    const cy0 = Math.max(0, y0), cy1 = Math.min(SCREEN_H - 1, y1);
    for (let y = cy0; y <= cy1; y++) {
      this.fb.fill(color & 15, y * SCREEN_W + cx0, y * SCREEN_W + cx1 + 1);
      this.hdMask.fill(0, y * SCREEN_W + cx0, y * SCREEN_W + cx1 + 1);
    }
    this.dirty = true;
  }

  // 1fd9:1b63 Bresenham 直线 (逐点调用 seg0:0ad1)
  line(xa: number, ya: number, xb: number, yb: number, color: number): void {
    if (xb < xa) { [xa, xb] = [xb, xa]; [ya, yb] = [yb, ya]; }
    const dy = Math.abs(yb - ya), dx = Math.abs(xb - xa);
    const half = (v: number) => -((v - (v < 0 ? -1 : 0)) >> 1);
    if (dx >= dy) {
      let err = half(dx);
      const st = yb - ya < 0 ? -1 : yb === ya ? 0 : 1;
      while (xa <= xb) {
        this.pset(xa, ya, color);
        err += dy; if (err >= 0) { ya += st; err -= dx; }
        xa++;
      }
    } else {
      if (yb < ya) { [xa, xb] = [xb, xa]; [ya, yb] = [yb, ya]; }
      let err = half(dy);
      const st = xb - xa < 0 ? -1 : xb === xa ? 0 : 1;
      while (ya <= yb) {
        this.pset(xa, ya, color);
        err += dx; if (err >= 0) { xa += st; err -= dy; }
        ya++;
      }
    }
  }

  // 1fd9:1f9d 矩形外框 (4 条直线)
  rectOutline(x0: number, y0: number, x1: number, y1: number, color: number): void {
    this.line(x0, y0, x0, y1, color); this.line(x0, y1, x1, y1, color);
    this.line(x1, y0, x1, y1, color); this.line(x0, y0, x1, y0, color);
  }

  // 1fd9:21e90 只写平面 0..planes-1 的像素矩形 (含两端点)
  fillRectPxPlanes(x0: number, y0: number, x1: number, y1: number, color: number, planes: number): void {
    if (x1 < x0) [x0, x1] = [x1, x0];
    if (y1 < y0) [y0, y1] = [y1, y0];
    const keep = ~((1 << planes) - 1) & 15, set = color & ((1 << planes) - 1);
    for (let y = Math.max(0, y0); y <= Math.min(SCREEN_H - 1, y1); y++)
      for (let x = Math.max(0, x0), o = y * SCREEN_W + x; x <= Math.min(SCREEN_W - 1, x1); x++, o++) this.fb[o] = (this.fb[o] & keep) | set;
    this.dirty = true;
  }

  // 1fd9:1fed XOR 矩形外框
  xorRect(x0: number, y0: number, x1: number, y1: number, color: number, clip: [number, number, number, number] | null = null): void {
    const p = (x: number, y: number) => { if (x >= 0 && x < SCREEN_W && y >= 0 && y < SCREEN_H) this.fb[y * SCREEN_W + x] ^= color & 15; };
    const save = this.pset;
    this.pset = p;
    try {
      if (!clip) this.rectOutline(x0, y0, x1, y1, color);
      else {
        const [cx0, cy0, cx1, cy1] = clip;
        const v = (x: number, ya: number, yb: number) => { if (x < cx0 || x > cx1) return; const a = Math.max(Math.min(ya, yb), cy0), b = Math.min(Math.max(ya, yb), cy1); if (a <= b) this.line(x, a, x, b, color); };
        const h = (y: number, xa: number, xb: number) => { if (y < cy0 || y > cy1) return; const a = Math.max(Math.min(xa, xb), cx0), b = Math.min(Math.max(xa, xb), cx1); if (a <= b) this.line(a, y, b, y, color); };
        v(x0, y0, y1); h(y1, x0, x1); v(x1, y0, y1); h(y0, x0, x1);
      }
    } finally { this.pset = save; }
    this.dirty = true;
  }

  // seg0:063e / 0572 — 1bpp 点阵以「模式字」绘制
  glyphMode(col: number, y: number, w: number, h: number, rows: ArrayLike<number>, modeWord: number): number {
    if (!this.inBounds(col, y, w, h)) return -1;
    const dbl = (modeWord & 0x8000) !== 0, m = (modeWord >> 8) & 0x7f, color = modeWord & 15, fb = this.fb, hm = this.hdMask;
    let yy = y;
    for (let r = 0; r < h; r++) {
      for (let k = 0; k < (dbl ? 2 : 1); k++, yy++) {
        if (yy >= 400) continue;
        for (let c = 0; c < w; c++) {
          const bits = rows[r * w + c], o = yy * 640 + (col + c) * 8;
          for (let i = 0; i < 8; i++) {
            const on = (bits >> (7 - i)) & 1, p = o + i;
            switch (m) {
              case 0: fb[p] = on ? color : 0; hm[p] = 0; break;
              case 1: if (on) { fb[p] ^= color; hm[p] = 0; } break;
              case 2: if (!on) { fb[p] &= ~color; hm[p] = 0; } break;
              case 3: if (on) { fb[p] |= color; hm[p] = 0; } break;
              case 4: if (on) { fb[p] = color; hm[p] = 0; } break;
            }
          }
        }
      }
    }
    this.dirty = true; return 0;
  }

  // 文字点阵 (1bpp, 每行 w bytes)
  glyph(col: number, y: number, w: number, h: number, rows: ArrayLike<number>, fg: number, mode: number, bg: number): void {
    if (!this.inBounds(col, y, w, h)) return;
    const fb = this.fb, hm = this.hdMask; fg &= 15;
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
      const bits = rows[r * w + c], o = (y + r) * SCREEN_W + (col + c) * 8;
      for (let i = 0; i < 8; i++) {
        const on = (bits >> (7 - i)) & 1, p = o + i;
        if (bg) { fb[p] = on ? fg : bg & 15; hm[p] = 0; }
        else switch (mode) {
          case 0: fb[p] = on ? fg : 0; hm[p] = 0; break;
          case 1: if (on) { fb[p] ^= fg; hm[p] = 0; } break;
          case 2: if (!on) { fb[p] &= ~fg; hm[p] = 0; } break;
          case 3: if (on) { fb[p] |= fg; hm[p] = 0; } break;
          case 4: if (on) { fb[p] = fg; hm[p] = 0; } break;
        }
      }
    }
    this.dirty = true;
  }

  // 索引图 blit (港口图块等已转成索引像素的资源); key>=0 时该索引透明
  blit(src: { w: number; data: ArrayLike<number> }, sx: number, sy: number, w: number, h: number, dx: number, dy: number, key = -1): void {
    const fb = this.fb, hm = this.hdMask, sw = src.w, sd = src.data;
    for (let y = 0; y < h; y++) {
      const ty = dy + y; if (ty < 0 || ty >= SCREEN_H) continue;
      let si = (sy + y) * sw + sx, di = ty * SCREEN_W + dx;
      for (let x = 0; x < w; x++, si++, di++) {
        const tx = dx + x; if (tx < 0 || tx >= SCREEN_W) continue;
        const v = sd[si]; if (v !== key) { fb[di] = v; hm[di] = 0; }
      }
    }
    this.dirty = true;
  }

  setAtmosphere(patch: Partial<ScreenAtmosphere>): void {
    Object.assign(this.atmosphere, patch);
    this.dirty = true;
  }

  drawAtmosphere(_ctx?: CanvasRenderingContext2D): void {
    // 已改由原版时段调色盘直接渲染地表与精灵材质，不再叠加人工夜幕/打灯滤镜
  }

  /** 根据舞台容器实际 CSS 宽高自适应调整逻辑视口，保持 1:1 正方形像素与零黑边铺满 */
  resize(cssW: number, cssH: number): void {
    if (!this.canvas || !this.ctx || !(cssW >= 64) || !(cssH >= 64)) return;
    this.dpr = typeof window !== "undefined" ? Math.min(2, Math.max(1, window.devicePixelRatio || 1)) : 1;
    const vh = cssH <= 540
      ? 540
      : cssH <= 760
        ? Math.round(cssH)
        : Math.round(760 + (cssH - 760) * 0.25);
    const vw = Math.max(360, Math.round((cssW * vh) / cssH));
    const pw = Math.max(1, Math.round(cssW * this.dpr));
    const ph = Math.max(1, Math.round(cssH * this.dpr));
    if (this.viewW === vw && this.viewH === vh && this.canvas.width === pw && this.canvas.height === ph) return;
    this.viewW = vw;
    this.viewH = vh;
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    this.dirty = true;
  }

  getSafeViewInsets(): SafeInsets {
    const s = this.safeInsets || { top: 0, right: 0, bottom: 0, left: 0 };
    const vw = this.viewW || VIEW_W;
    const vh = this.viewH || VIEW_H;
    const rect = this.canvas?.getBoundingClientRect?.();
    const cssW = Math.max(1, rect?.width || this.canvas?.clientWidth || vw);
    const cssH = Math.max(1, rect?.height || this.canvas?.clientHeight || vh);
    const sx = vw / cssW;
    const sy = vh / cssH;
    const winW = typeof window !== "undefined" ? window.innerWidth : cssW;
    const winH = typeof window !== "undefined" ? window.innerHeight : cssH;
    const covTop = rect ? Math.max(0, rect.top) : 0;
    const covLeft = rect ? Math.max(0, rect.left) : 0;
    const covRight = rect ? Math.max(0, winW - rect.right) : 0;
    const covBottom = rect ? Math.max(0, winH - rect.bottom) : 0;
    return {
      top: Math.max(0, Math.round(Math.max(0, (s.top || 0) - covTop) * sy)),
      right: Math.max(0, Math.round(Math.max(0, (s.right || 0) - covRight) * sx)),
      bottom: Math.max(0, Math.round(Math.max(0, (s.bottom || 0) - covBottom) * sy)),
      left: Math.max(0, Math.round(Math.max(0, (s.left || 0) - covLeft) * sx)),
    };
  }

  present(): void {
    if (!this.ctx || !this.out || !this.img || !this.fbCtx || !this.fbCanvas) return;
    const vw = this.viewW || VIEW_W, vh = this.viewH || VIEW_H;
    if (this.canvas) {
      this.ctx.setTransform(this.canvas.width / vw, 0, 0, this.canvas.height / vh, 0, 0);
    } else if (this.dpr && this.dpr !== 1) {
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }
    const cur = this.cursor, key = cur && cur.visible ? `${cur.x},${cur.y},${cur.shape}` : "";
    const liveFx = !!this.wideRenderer;
    if (!this.dirty && !liveFx && key === this.lastCursor) return;
    this.lastCursor = key;
    const fb = this.fb, hm = this.hdMask, out = this.out, lut = this.lut, base = Y_OFFSET * SCREEN_W;
    if (this.full) {
      if (this.canvas?.style) this.canvas.style.imageRendering = "";
      const f = this.full;
      for (let i = 0; i < f.length; i++) out[i] = lut[f[i] & 15];
      if (key && cur) this.drawCursor(cur);
      this.fbCtx.putImageData(this.img, 0, 0);
      this.ctx.fillStyle = "#000000";
      this.ctx.fillRect(0, 0, vw, vh);
      const safe = this.getSafeViewInsets();
      const areaW = Math.max(240, vw - safe.left - safe.right);
      const areaH = Math.max(180, vh - safe.top - safe.bottom);
      const scale = Math.min(areaW / SCREEN_W, areaH / CANVAS_H);
      const dw = Math.round(SCREEN_W * scale), dh = Math.round(CANVAS_H * scale);
      const dx = safe.left + Math.round((areaW - dw) / 2), dy = safe.top + Math.round((areaH - dh) / 2);
      this.legacyRect = { x: dx, y: dy, w: dw, h: dh, scale };
      this.ctx.imageSmoothingEnabled = false;
      this.ctx.drawImage(this.fbCanvas, 0, 0, SCREEN_W, CANVAS_H, dx, dy, dw, dh);
      this.dirty = false;
      return;
    }

    // 准备索引层 (hdMask===0 的像素)
    out.fill(0, 0, base);
    out.fill(0, base + fb.length);
    for (let i = 0; i < fb.length; i++) out[base + i] = hm[i] ? 0 : lut[fb[i] & 15];
    if (key && cur) this.drawCursor(cur);
    this.fbCtx.putImageData(this.img, 0, 0);

    let maxPal = 0;
    for (let i = 0; i < 48; i++) if (this.raw[i] > maxPal) maxPal = this.raw[i];

    if (this.wideRenderer) {
      if (this._hdCanvas) this.releaseHdCanvas();
      if (this.canvas?.style) this.canvas.style.imageRendering = "auto";
      this.wideRenderer(this.ctx, this);
      syncDomDialog(this.wideArt, this.wideDialog);
      for (const fn of this.wideOverlays) fn(this.ctx, this);
      if (maxPal < 15) {
        this.ctx.fillStyle = `rgba(0,0,0,${(1 - maxPal / 15).toFixed(3)})`;
        this.ctx.fillRect(0, 0, vw, vh);
      }
      this.dirty = false;
      return;
    }
    syncDomDialog(null, null); hideDomWorldHud(); hideDomBattleHud(); hideDomDuelHud();
    if (this.canvas?.style) this.canvas.style.imageRendering = "";

    if (typeof document !== "undefined" && document.body?.dataset?.uw2FromOpening === "1") {
      this.ctx.fillStyle = "#000000";
      this.ctx.fillRect(0, 0, vw, vh);
      this.dirty = false;
      return;
    }

    // 模式 B: 非全屏过渡场景 (标题 / 建筑内景 / 海战 / 一骑打 / 结局) 按 4:3 等比居中显示
    this.ctx.fillStyle = this.matteColor || "#081222";
    this.ctx.fillRect(0, 0, vw, vh);
    const safe = this.getSafeViewInsets();
    const areaW = Math.max(240, vw - safe.left - safe.right);
    const areaH = Math.max(180, vh - safe.top - safe.bottom);
    const scale = Math.min(areaW / SCREEN_W, areaH / SCREEN_H);
    const dw = Math.round(SCREEN_W * scale), dh = Math.round(SCREEN_H * scale);
    const dx = safe.left + Math.round((areaW - dw) / 2), dy = safe.top + Math.round((areaH - dh) / 2);
    this.legacyRect = { x: dx, y: dy, w: dw, h: dh, scale };
    this.ctx.imageSmoothingEnabled = true;
    if (this._hdCanvas) this.ctx.drawImage(this._hdCanvas, 0, 0, SCREEN_W * HD_SCALE, SCREEN_H * HD_SCALE, dx, dy, dw, dh);
    if (maxPal < 15) {
      this.ctx.fillStyle = `rgba(0,0,0,${(1 - maxPal / 15).toFixed(3)})`;
      this.ctx.fillRect(dx, dy, dw, dh);
    }
    this.ctx.imageSmoothingEnabled = false;
    this.ctx.drawImage(this.fbCanvas, 0, Y_OFFSET, SCREEN_W, SCREEN_H, dx, dy, dw, dh);
    this.dirty = false;
  }

  // 原版软件光标 (seg0:31fd): 24 行 x 24 像素
  drawCursor({ x, y, gfx, shape, color = 15 }: ScreenCursorState): void {
    if (!this.out) return;
    const out = this.out, lut = this.lut;
    for (let r = 0; r < 24; r++) {
      const yy = y + r; if (yy < 0 || yy >= CANVAS_H) continue;
      for (let b = 0; b < 3; b++) {
        const img = gfx[shape + r * 3 + b], mask = gfx[shape + 0x48 + r * 3 + b];
        for (let i = 0; i < 8; i++) {
          const xx = x + b * 8 + i; if (xx < 0 || xx >= SCREEN_W) continue;
          const sh = 7 - i, m = (mask >> sh) & 1, im = (img >> sh) & 1;
          const vy = yy - Y_OFFSET, under = vy >= 0 && vy < SCREEN_H ? this.fb[vy * SCREEN_W + xx] : 0;
          const pix = (m ? under : 0) | (im ? color : 0);
          out[yy * SCREEN_W + xx] = lut[pix & 15];
        }
      }
    }
  }
}
