// renderer/screen.ts — Canvas 显示模型：宽屏渲染器 (港口 / 海上 / 海战 / 决斗 / 建筑) 直接画到主画布；
// 没有渲染器时 (场景切换、标题前后) 画黑底。全屏淡入淡出由调色盘亮度 (raw) 叠黑实现。
// layerRect 是原版 640×400 坐标按比例居中后在画布上的区域，鼠标的 640×400 坐标由它换算。
import type { WideDialogState } from "../ports/protocol.ts";
import type { ArtRegistry } from "../data/art_registry.ts";
import { VIEW_W, VIEW_H } from "../platform/view.ts";
import { getGraphicsQualityProfile } from "../platform/graphics_quality.ts";

export const SCREEN_W = 640;
export const SCREEN_H = 400;

/** 界面层注册：画布每帧刷新时，把底部对话栏与各类 HUD 同步到 DOM（渲染层本身不依赖界面层） */
export interface ScreenSurfaceHooks {
  syncDialog(art: ArtRegistry | null, dialog: WideDialogState | null): void;
  hideAllHuds(): void;
}

export interface SafeInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** 640×400 图层画在画布上的区域 */
export interface LayerRect {
  x: number;
  y: number;
  w: number;
  h: number;
  scale: number;
}

/** 把 640×400 图层按原比例居中放进视口（扣除安全边距） */
export function fitLayerRect(vw: number, vh: number, safe: SafeInsets = { top: 0, right: 0, bottom: 0, left: 0 }): LayerRect {
  const areaW = Math.max(240, vw - safe.left - safe.right);
  const areaH = Math.max(180, vh - safe.top - safe.bottom);
  const scale = Math.min(areaW / SCREEN_W, areaH / SCREEN_H);
  const w = Math.round(SCREEN_W * scale), h = Math.round(SCREEN_H * scale);
  return { x: safe.left + Math.round((areaW - w) / 2), y: safe.top + Math.round((areaH - h) / 2), w, h, scale };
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
  worldViewX: number;
  worldViewY: number;
  worldW: number;
  worldH: number;
  viewCols: number;
  viewRows: number;
}

export class Screen {
  /** 目前写入 DAC 的调色盘 (48 bytes, 每色 B,R,G 0..15)：只用来求全屏亮度 (淡入淡出) */
  raw: Uint8Array;
  dirty = true;
  lightingMode = "day";
  wideRenderer: WideRenderFn | null = null;
  wideDialog: WideDialogState | null = null;
  wideArt: ArtRegistry | null = null;
  surfaceHooks: ScreenSurfaceHooks | null = null;
  wideOverlays: WideRenderFn[] = [];
  _skipHud?: boolean;
  _battleMsg?: (() => string) | null;
  viewW = VIEW_W;
  viewH = VIEW_H;
  safeInsets: SafeInsets = { top: 0, right: 0, bottom: 0, left: 0 };
  layerRect: LayerRect = fitLayerRect(VIEW_W, VIEW_H);
  canvas: HTMLCanvasElement | null = null;
  dpr = 1;
  private lastCssW = 0;
  private lastCssH = 0;
  ctx: CanvasRenderingContext2D | null = null;
  _battleHudActive?: boolean;
  _duelHudActive?: boolean;
  _wideSeaCam: WideSeaCam | null = null;

  constructor(canvas: HTMLCanvasElement | null = null) {
    this.raw = new Uint8Array(48);
    if (canvas) {
      this.canvas = canvas;
      const maxDpr = getGraphicsQualityProfile().maxCanvasDpr;
      this.dpr = typeof window !== "undefined" ? Math.min(maxDpr, Math.max(1, window.devicePixelRatio || 1)) : 1;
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

  // raw: 48 bytes, 每色 (B,R,G) 0..15 — 与 MAIN.EXE seg0:159b set_palette 相同
  setPaletteRaw(raw: ArrayLike<number>, start = 0, count = 16): void {
    for (let i = 0; i < count * 3; i++) this.raw[start * 3 + i] = raw[i];
    this.dirty = true;
  }

  /** 要求重画（没有宽屏渲染器时就是黑底） */
  clear(): void {
    this.dirty = true;
  }

  setLightingMode(mode: string): void {
    this.lightingMode = mode;
    this.dirty = true;
  }

  /** 根据舞台容器实际 CSS 宽高自适应调整逻辑视口，保持 1:1 正方形像素与零黑边铺满 */
  resize(cssW: number, cssH: number): void {
    if (!this.canvas || !this.ctx || !(cssW >= 64) || !(cssH >= 64)) return;
    this.lastCssW = cssW;
    this.lastCssH = cssH;
    const maxDpr = getGraphicsQualityProfile().maxCanvasDpr;
    this.dpr = typeof window !== "undefined" ? Math.min(maxDpr, Math.max(1, window.devicePixelRatio || 1)) : 1;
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

  /** 画质或缩放变更后按最近一次容器尺寸重新计算画布物理分辨率 */
  refreshSize(): void {
    if (this.lastCssW >= 64 && this.lastCssH >= 64) {
      this.resize(this.lastCssW, this.lastCssH);
      return;
    }
    const rect = this.canvas?.getBoundingClientRect?.();
    if (rect && rect.width >= 64 && rect.height >= 64) {
      this.resize(rect.width, rect.height);
      return;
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
      if (this.canvas?.style) this.canvas.style.imageRendering = "auto";
      this.wideRenderer(this.ctx, this);
      this.surfaceHooks?.syncDialog(this.wideArt, this.wideDialog);
      for (const fn of this.wideOverlays) fn(this.ctx, this);
      if (maxPal < 15) {
        this.ctx.fillStyle = `rgba(0,0,0,${(1 - maxPal / 15).toFixed(3)})`;
        this.ctx.fillRect(0, 0, vw, vh);
      }
      this.dirty = false;
      return;
    }
    this.surfaceHooks?.syncDialog(null, null);
    this.surfaceHooks?.hideAllHuds();
    if (this.canvas?.style) this.canvas.style.imageRendering = "";

    if (typeof document !== "undefined" && document.body?.dataset?.uw2FromOpening === "1") {
      this.ctx.fillStyle = "#000000";
      this.ctx.fillRect(0, 0, vw, vh);
      this.dirty = false;
      return;
    }

    // 没有宽屏渲染器：原版画面区为黑底，周围为深蓝。
    this.ctx.fillStyle = "#081222";
    this.ctx.fillRect(0, 0, vw, vh);
    this.layerRect = fitLayerRect(vw, vh, this.getSafeViewInsets());
    const { x: dx, y: dy, w: dw, h: dh } = this.layerRect;
    this.ctx.fillStyle = "#000000";
    this.ctx.fillRect(dx, dy, dw, dh);
    if (maxPal < 15) {
      this.ctx.fillStyle = `rgba(0,0,0,${(1 - maxPal / 15).toFixed(3)})`;
      this.ctx.fillRect(dx, dy, dw, dh);
    }
    this.dirty = false;
  }
}
