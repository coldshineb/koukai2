// screen.ts — Canvas 显示模型：宽屏渲染器 (港口 / 海上 / 海战 / 决斗 / 建筑) 直接画到主画布；
// 其余画面 (标题、KOEI 标志、剧本插图兜底、场景切换的黑屏) 由 2x RGBA 图层 (原版 640×400 逻辑座标) 按原版比例居中显示。
// 全屏淡入淡出仍由调色盘亮度 (raw) 叠黑实现。原版 640×400 索引色帧缓冲与其绘图例程已移除 (旧版见 legacy 分支)。
import { syncDomDialog, type WideDialogState } from "../ui/modal_base.ts";
import { hideDomWorldHud } from "../ui/world_hud.ts";
import { hideDomBattleHud } from "../ui/battle_hud.ts";
import { hideDomDuelHud } from "../ui/duel_hud.ts";
import type { ArtRegistry } from "../data/art_registry.ts";

export const SCREEN_W = 640;
export const SCREEN_H = 400;
export const CANVAS_H = 480;
export const Y_OFFSET = 40;
export const LAYER_SCALE = 2;
export const VIEW_W = 1280;
export const VIEW_H = 720;
export const LEGACY_SCALE = 1.8;   // 640×1.8 = 1152, 400×1.8 = 720 (刚好填满 720 高，无上下黑边)
export const LEGACY_OFF_X = 64;    // (1280 - 1152) / 2 = 64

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

export class Screen {
  /** 目前写入 DAC 的调色盘 (48 bytes, 每色 B,R,G 0..15)：只用来求全屏亮度 (淡入淡出) */
  raw: Uint8Array;
  dirty = true;
  _layerCanvas: HTMLCanvasElement | null = null;
  _layerCtx: CanvasRenderingContext2D | null = null;
  lightingMode = "day";
  wideRenderer: WideRenderFn | null = null;
  wideDialog: WideDialogState | null = null;
  wideArt: ArtRegistry | null = null;
  wideOverlays: WideRenderFn[] = [];
  _skipHud?: boolean;
  _battleMsg?: (() => string) | null;
  viewW = VIEW_W;
  viewH = VIEW_H;
  safeInsets: SafeInsets = { top: 0, right: 0, bottom: 0, left: 0 };
  legacyRect: LegacyRect = { x: LEGACY_OFF_X, y: 0, w: Math.round(SCREEN_W * LEGACY_SCALE), h: VIEW_H, scale: LEGACY_SCALE };
  canvas: HTMLCanvasElement | null = null;
  dpr = 1;
  ctx: CanvasRenderingContext2D | null = null;
  _battleHudActive?: boolean;
  _duelHudActive?: boolean;
  _wideSeaCam: WideSeaCam | null = null;

  constructor(canvas: HTMLCanvasElement | null = null) {
    this.raw = new Uint8Array(48);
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
    }
  }

  get layerCanvas(): HTMLCanvasElement | null {
    if (!this._layerCanvas && this.canvas) {
      const c = document.createElement("canvas");
      c.width = SCREEN_W * LAYER_SCALE;
      c.height = SCREEN_H * LAYER_SCALE;
      this._layerCanvas = c;
      this._layerCtx = c.getContext("2d");
      if (this._layerCtx) this._layerCtx.imageSmoothingEnabled = false;
    }
    return this._layerCanvas;
  }

  get layerCtx(): CanvasRenderingContext2D | null {
    if (!this._layerCtx && this.canvas) void this.layerCanvas;
    return this._layerCtx;
  }

  releaseLayerCanvas(): void {
    if (this._layerCanvas) {
      this._layerCanvas.width = 0;
      this._layerCanvas.height = 0;
      this._layerCanvas = null;
    }
    this._layerCtx = null;
  }

  // 绘制现代 PNG / 图集切片至图层 (座标与尺寸皆为逻辑 640x400 像素; 透明处露出底下的黑底)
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
    { smooth = null }: { smooth?: boolean | null } = {},
  ): void {
    if (!this.layerCtx || !img) return;
    const prevSmooth = this.layerCtx.imageSmoothingEnabled;
    this.layerCtx.imageSmoothingEnabled = smooth !== null ? smooth : (sw > dw || sh > dh);
    this.layerCtx.drawImage(img, sx, sy, sw, sh, dx * LAYER_SCALE, dy * LAYER_SCALE, dw * LAYER_SCALE, dh * LAYER_SCALE);
    this.layerCtx.imageSmoothingEnabled = prevSmooth;
    this.dirty = true;
  }

  // raw: 48 bytes, 每色 (B,R,G) 0..15 — 与 MAIN.EXE seg0:159b set_palette 相同
  setPaletteRaw(raw: ArrayLike<number>, start = 0, count = 16): void {
    for (let i = 0; i < count * 3; i++) this.raw[start * 3 + i] = raw[i];
    this.dirty = true;
  }

  /** 清掉图层 (非宽屏画面变回黑底) */
  clear(): void {
    if (this._layerCtx) this._layerCtx.clearRect(0, 0, SCREEN_W * LAYER_SCALE, SCREEN_H * LAYER_SCALE);
    this.dirty = true;
  }

  setLightingMode(mode: string): void {
    this.lightingMode = mode;
    this.dirty = true;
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
    if (!this.ctx) return;
    const vw = this.viewW || VIEW_W, vh = this.viewH || VIEW_H;
    if (this.canvas) {
      this.ctx.setTransform(this.canvas.width / vw, 0, 0, this.canvas.height / vh, 0, 0);
    } else if (this.dpr && this.dpr !== 1) {
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }
    if (!this.dirty && !this.wideRenderer) return;

    // 调色盘的最大亮度 (0..15)：淡入淡出时以半透明黑色覆盖画面
    let maxPal = 0;
    for (let i = 0; i < 48; i++) if (this.raw[i] > maxPal) maxPal = this.raw[i];

    if (this.wideRenderer) {
      if (this._layerCanvas) this.releaseLayerCanvas();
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

    // 标题、KOEI 标志、剧本插图等图层画面按原版比例居中（原版画面区为黑底）。
    this.ctx.fillStyle = "#081222";
    this.ctx.fillRect(0, 0, vw, vh);
    const safe = this.getSafeViewInsets();
    const areaW = Math.max(240, vw - safe.left - safe.right);
    const areaH = Math.max(180, vh - safe.top - safe.bottom);
    const scale = Math.min(areaW / SCREEN_W, areaH / SCREEN_H);
    const dw = Math.round(SCREEN_W * scale), dh = Math.round(SCREEN_H * scale);
    const dx = safe.left + Math.round((areaW - dw) / 2), dy = safe.top + Math.round((areaH - dh) / 2);
    this.legacyRect = { x: dx, y: dy, w: dw, h: dh, scale };
    this.ctx.fillStyle = "#000000";
    this.ctx.fillRect(dx, dy, dw, dh);
    this.ctx.imageSmoothingEnabled = true;
    if (this._layerCanvas) this.ctx.drawImage(this._layerCanvas, 0, 0, SCREEN_W * LAYER_SCALE, SCREEN_H * LAYER_SCALE, dx, dy, dw, dh);
    if (maxPal < 15) {
      this.ctx.fillStyle = `rgba(0,0,0,${(1 - maxPal / 15).toFixed(3)})`;
      this.ctx.fillRect(dx, dy, dw, dh);
    }
    this.dirty = false;
  }
}
