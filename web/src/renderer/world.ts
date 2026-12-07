// renderer/world.ts — 16:9 (1280×720) 全屏 Canvas 2D 港口/海面视口渲染器
import { FleetFlag, GameConst, ItemFlag } from "../model/flags.ts";
import { WorldConst, fleetByAddr, fleetShipSlot } from "../model/world_helpers.ts";
import { VIEW_W, VIEW_H, type Screen } from "../core/screen.ts";
import type { ArtRegistry, ArtSheetEntry } from "../core/art_registry.ts";
import type { WorldMap } from "../decoders/worldmap.ts";
import type { FleetView, WorldModel } from "../model/schema_views.ts";
import type { PortScene } from "../scenes/port.ts";
import type { SeaScene } from "../scenes/sea.ts";
import { syncDomWorldHud } from "../ui/world_hud.ts";
import { getSharedHd2dRenderer, type Hd2dBuilding, type Hd2dImageSource, type Hd2dSprite } from "./hd2d_gl.ts";

const TILE = 32; // 40×22.5 格 = 1280×720，无黑边铺满整个 16:9 画面
const P_MAP_W = 0x60;

// 与 core/screen.js 与 tools/extract_art.py 完全一致的 4-bit -> 6-bit VGA DAC -> 8-bit RGB 转换
const dac8 = (v4: number) => Math.round(((v4 & 15) * 4 * 255) / 63);

// 原版日间 16 色调色盘 (PALETTE_ADDR.day = 0xA50C, 原始 B,R,G 4-bit 顺序)
const DAY_PAL_RAW = [
  0, 0, 0,   13, 0, 4,   0, 13, 4,   10, 13, 6,
  6, 0, 10,  15, 0, 10,  6, 15, 10,  13, 15, 14,
  9, 7, 7,   12, 0, 4,   0, 10, 6,   5, 14, 11,
  15, 0, 8,  6, 0, 7,    6, 0, 11,   13, 15, 14,
];
const DAY_PAL_RGB: [number, number, number][] = Array.from({ length: 16 }, (_, i) => [
  dac8(DAY_PAL_RAW[i * 3 + 1]),
  dac8(DAY_PAL_RAW[i * 3 + 2]),
  dac8(DAY_PAL_RAW[i * 3]),
]);

// 地图图块优先映射至原版世界时段色号 8..15 (与 0 黑)，确保清晨/白天/黄昏/夜晚/阴天完全还原原版材质
const MAP_SEARCH_ORDER = [0, 8, 9, 10, 11, 12, 13, 14, 15, 1, 2, 3, 4, 5, 6, 7];
const SPRITE_SEARCH_ORDER = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];

interface PalSheetCache {
  srcImg: HTMLImageElement;
  w: number;
  h: number;
  indices: Uint8Array; // 0..15 或 255(透明)
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  imgData: ImageData;
  lastPalKey: string;
}

const palSheetCache = new Map<string, PalSheetCache>();

function getPaletteKey(scr: Screen): string {
  const raw: Uint8Array | undefined = scr?.raw;
  if (!raw || raw.length < 48) return "";
  let k = "";
  for (let i = 0; i < 48; i++) k += String.fromCharCode(raw[i] + 48);
  return k;
}

function getPaletteRemappedSheet(
  art: ArtRegistry,
  scr: Screen,
  sheetName: string,
  preferMapSlots: boolean,
): HTMLCanvasElement | HTMLImageElement | null {
  const img = art?.getImage?.(art.sheetUrl(sheetName));
  if (!img) return null;
  const raw: Uint8Array | undefined = scr?.raw;
  if (!raw || raw.length < 48 || typeof document === "undefined") return img;

  let entry = palSheetCache.get(sheetName);
  if (!entry || entry.srcImg !== img) {
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) return img;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return img;
    ctx.drawImage(img, 0, 0);
    const srcData = ctx.getImageData(0, 0, w, h).data;
    const indices = new Uint8Array(w * h);
    const order = preferMapSlots ? MAP_SEARCH_ORDER : SPRITE_SEARCH_ORDER;
    for (let p = 0, q = 0; p < indices.length; p++, q += 4) {
      if (srcData[q + 3] < 128) {
        indices[p] = 255;
        continue;
      }
      const r = srcData[q], g = srcData[q + 1], b = srcData[q + 2];
      let best = 0, bestD = 1e9;
      for (let oi = 0; oi < 16; oi++) {
        const idx = order[oi];
        const [pr, pg, pb] = DAY_PAL_RGB[idx];
        const dr = r - pr, dg = g - pg, db = b - pb;
        const d = dr * dr + dg * dg + db * db;
        if (d === 0) { best = idx; break; }
        if (d < bestD) { bestD = d; best = idx; }
      }
      indices[p] = best;
    }
    entry = {
      srcImg: img,
      w,
      h,
      indices,
      canvas,
      ctx,
      imgData: ctx.createImageData(w, h),
      lastPalKey: "",
    };
    palSheetCache.set(sheetName, entry);
  }

  const palKey = getPaletteKey(scr);
  if (entry.lastPalKey !== palKey) {
    const dst = entry.imgData.data;
    const idxArr = entry.indices;
    const rTab = new Uint8Array(16), gTab = new Uint8Array(16), bTab = new Uint8Array(16);
    for (let i = 0; i < 16; i++) {
      bTab[i] = dac8(raw[i * 3]);
      rTab[i] = dac8(raw[i * 3 + 1]);
      gTab[i] = dac8(raw[i * 3 + 2]);
    }
    for (let p = 0, q = 0; p < idxArr.length; p++, q += 4) {
      const ci = idxArr[p];
      if (ci === 255) {
        dst[q + 3] = 0;
      } else {
        dst[q] = rTab[ci];
        dst[q + 1] = gTab[ci];
        dst[q + 2] = bTab[ci];
        dst[q + 3] = 255;
      }
    }
    entry.ctx.putImageData(entry.imgData, 0, 0);
    entry.lastPalKey = palKey;
  }
  return entry.canvas;
}

interface ExtrudedHdCache {
  srcImg: HTMLImageElement;
  canvas: HTMLCanvasElement;
  tileW: number;
  tileH: number;
  pad: number;
  cols: number;
}

const extrudedHdCache = new Map<string, ExtrudedHdCache>();
const DAY_REF_SUM = DAY_PAL_RGB.slice(8).reduce((acc, [r, g, b]) => acc + r + g + b, 0);

function getExtrudedHdSheet(art: ArtRegistry, sheetName: string, meta: ArtSheetEntry): ExtrudedHdCache | null {
  const url = art?.hdSheetUrl?.(sheetName);
  const img = url ? art.getImage(url) : null;
  if (!img || !img.complete) return null;
  const nw = (img as HTMLImageElement).naturalWidth || img.width;
  const nh = (img as HTMLImageElement).naturalHeight || img.height;
  if (!nw || !nh || !meta?.cols || !meta?.rows) return null;

  const cached = extrudedHdCache.get(sheetName);
  if (cached && cached.srcImg === img) return cached;
  if (typeof document === "undefined") return null;

  const tileW = Math.floor(nw / meta.cols);
  const tileH = Math.floor(nh / meta.rows);
  const pad = 2;
  const cellW = tileW + pad * 2;
  const cellH = tileH + pad * 2;
  const canvas = document.createElement("canvas");
  canvas.width = meta.cols * cellW;
  canvas.height = meta.rows * cellH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = false;

  for (let row = 0; row < meta.rows; row++) {
    for (let col = 0; col < meta.cols; col++) {
      const sx = col * tileW;
      const sy = row * tileH;
      const dx = col * cellW;
      const dy = row * cellH;
      // 中心主体
      ctx.drawImage(img, sx, sy, tileW, tileH, dx + pad, dy + pad, tileW, tileH);
      // 四边 2px 外扩延拓（防止 double-bilinear / HiDPI 采样到相邻图块产生接缝线）
      ctx.drawImage(img, sx, sy, tileW, 1, dx + pad, dy, tileW, pad);
      ctx.drawImage(img, sx, sy + tileH - 1, tileW, 1, dx + pad, dy + pad + tileH, tileW, pad);
      ctx.drawImage(img, sx, sy, 1, tileH, dx, dy + pad, pad, tileH);
      ctx.drawImage(img, sx + tileW - 1, sy, 1, tileH, dx + pad + tileW, dy + pad, pad, tileH);
      // 四角
      ctx.drawImage(img, sx, sy, 1, 1, dx, dy, pad, pad);
      ctx.drawImage(img, sx + tileW - 1, sy, 1, 1, dx + pad + tileW, dy, pad, pad);
      ctx.drawImage(img, sx, sy + tileH - 1, 1, 1, dx, dy + pad + tileH, pad, pad);
      ctx.drawImage(img, sx + tileW - 1, sy + tileH - 1, 1, 1, dx + pad + tileW, dy + pad + tileH, pad, pad);
    }
  }

  const entry: ExtrudedHdCache = { srcImg: img, canvas, tileW, tileH, pad, cols: meta.cols };
  extrudedHdCache.set(sheetName, entry);
  return entry;
}

const HD_MODE_TINTS: Record<string, readonly [number, number, number]> = {
  day: [255, 255, 255],
  dawn: [244, 206, 214],
  dusk: [255, 184, 130],
  night: [110, 138, 198],
  overcast: [194, 208, 224],
};

function portModeFromTime(time: number): string {
  const t = time & 0xff;
  if (t >= 24 && t < 48) return "day";
  if (t >= 12 && t < 24) return "dawn";
  if (t >= 48 && t < 60) return "dusk";
  return "night";
}

function calcHdFadeFactor(scr: Screen, overrideMode?: string): { mode: string; fade: number } {
  const mode: string = overrideMode || scr?.atmosphere?.mode || "day";
  const raw: Uint8Array | undefined = scr?.raw;
  let fade = 1;
  if (raw && raw.length >= 48 && DAY_REF_SUM > 0) {
    let curSum = 0;
    for (let i = 8; i < 16; i++) {
      curSum += dac8(raw[i * 3]) + dac8(raw[i * 3 + 1]) + dac8(raw[i * 3 + 2]);
    }
    const modeBias = mode === "night" ? 0.506 : mode === "dusk" ? 0.923 : mode === "dawn" ? 0.884 : mode === "overcast" ? 0.766 : 1;
    fade = clamp(curSum / Math.max(1, DAY_REF_SUM * modeBias), 0, 1);
  }
  return { mode, fade };
}

function applyHdAtmosphereTint(ctx: CanvasRenderingContext2D, scr: Screen, vw: number, vh: number, overrideMode?: string) {
  const { mode, fade } = calcHdFadeFactor(scr, overrideMode);
  const baseTint = HD_MODE_TINTS[mode] || HD_MODE_TINTS.day;
  const r = Math.round(baseTint[0] * fade);
  const g = Math.round(baseTint[1] * fade);
  const b = Math.round(baseTint[2] * fade);
  if (r >= 254 && g >= 254 && b >= 254) return;
  ctx.save();
  ctx.globalCompositeOperation = "multiply";
  ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
  ctx.fillRect(0, 0, vw, vh);
  ctx.restore();
}

function drawSheetTileDirect(
  ctx: CanvasRenderingContext2D,
  art: ArtRegistry,
  sheetName: string,
  tileIdx: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  scr?: Screen,
  preferMapSlots = true,
  useHd = false,
): boolean {
  const meta = art?.sheet?.(sheetName);
  if (!meta || tileIdx < 0 || tileIdx >= meta.count) return false;
  const col = tileIdx % meta.cols;
  const row = Math.floor(tileIdx / meta.cols);

  if (useHd) {
    const hdMeta = art?.baseSheet?.(sheetName) ?? meta;
    if (hdMeta && tileIdx < hdMeta.count) {
      const hd = getExtrudedHdSheet(art, sheetName, hdMeta);
      if (hd) {
        const hCol = tileIdx % hdMeta.cols;
        const hRow = Math.floor(tileIdx / hdMeta.cols);
        const cellW = hd.tileW + hd.pad * 2;
        const cellH = hd.tileH + hd.pad * 2;
        ctx.drawImage(
          hd.canvas,
          hCol * cellW + hd.pad,
          hRow * cellH + hd.pad,
          hd.tileW,
          hd.tileH,
          dx,
          dy,
          dw,
          dh,
        );
        return true;
      }
    }
  }

  const img = scr
    ? getPaletteRemappedSheet(art, scr, sheetName, preferMapSlots)
    : art.getImage(art.sheetUrl(sheetName));
  if (!img) return false;
  const nw = (img as HTMLImageElement).naturalWidth || img.width || meta.w;
  const nh = (img as HTMLImageElement).naturalHeight || img.height || meta.h;
  const scaleX = nw / meta.w;
  const scaleY = nh / meta.h;
  ctx.drawImage(
    img,
    col * meta.tileW * scaleX,
    row * meta.tileH * scaleY,
    meta.tileW * scaleX,
    meta.tileH * scaleY,
    dx,
    dy,
    dw,
    dh,
  );
  return false;
}

const readyImg = (im: HTMLImageElement | null | undefined) => Boolean(im && im.complete && (im.naturalWidth || im.width) > 0);
const readyGlSource = (src: Hd2dImageSource | null | undefined): src is Hd2dImageSource => {
  if (!src) return false;
  if ("naturalWidth" in src) return readyImg(src);
  return src.width > 0 && src.height > 0;
};

interface ResolvedGlTex {
  ready: boolean;
  img: Hd2dImageSource | null;
  url: string | null;
  isBitmap?: boolean;
}

function resolveGlTex(
  gl: ReturnType<typeof getSharedHd2dRenderer>,
  art: ArtRegistry,
  key: string,
  url: string | null | undefined,
): ResolvedGlTex {
  if (!url) return { ready: false, img: null, url: null };
  if (gl?.hasImageTex(key, url)) return { ready: true, img: null, url };
  if (gl && typeof createImageBitmap === "function" && typeof art?.getGlBitmap === "function") {
    const bm = art.getGlBitmap(url) as ImageBitmap | null;
    return readyGlSource(bm) ? { ready: true, img: bm, url, isBitmap: true } : { ready: false, img: null, url };
  }
  const img = art?.getImage?.(url) ?? null;
  return readyImg(img) ? { ready: true, img, url, isBitmap: false } : { ready: false, img: null, url };
}

function evictUploadedGlImages(art: ArtRegistry, items: (ResolvedGlTex | null | undefined)[]) {
  let droppedImg = false;
  for (const it of items) {
    if (!it?.img || !it.url) continue;
    if (it.isBitmap) {
      art?.evictGlBitmap?.(it.url);
    } else if (art?.evictUrl?.(it.url)) {
      droppedImg = true;
    }
  }
  if (droppedImg) art?.trimNativeCache?.();
}

function drawFloatingHud(scene: PortScene, atSea: boolean) {
  syncDomWorldHud(scene, atSea);
}

let wideStageCanvas: HTMLCanvasElement | null = null;
let wideStageCtx: CanvasRenderingContext2D | null = null;
let lastHdPortId = -1;
let lastHdPortW = 0;
let lastHdPortH = 0;
let hdPortWaitStartMs = 0;
let lastHdSeaReady = false;
let hdSeaWaitStartMs = 0;

interface SeaVisClampBias {
  cx: number;
  cy: number;
  visX: number;
  visY: number;
  lastMs: number;
  lastRawX: number;
  lastRawY: number;
}
const seaVisClampBias = new Map<number, SeaVisClampBias>();
let seaVisBiasScene: SeaScene | null = null;

/** 出海或回主菜单时清理港内 2D 离屏画布、调色盘/挤压图集及海图块缓存 */
export function releaseWorldRendererCaches() {
  palSheetCache.clear();
  extrudedHdCache.clear();
  seaChunkCache.clear();
  seaChunkTmp = null;
  seaChunkWmRef = null;
  seaChunkDiscSig = -1;
  seaBufCache = null;
  seaBufKey = "";
  seaVisClampBias.clear();
  seaVisBiasScene = null;
  lastHdPortId = -1;
  lastHdPortW = 0;
  lastHdPortH = 0;
  hdPortWaitStartMs = 0;
  lastHdSeaReady = false;
  hdSeaWaitStartMs = 0;
  if (wideStageCanvas) {
    wideStageCanvas.width = 0;
    wideStageCanvas.height = 0;
    wideStageCanvas = null;
  }
  wideStageCtx = null;
}

/** 取得与屏幕 DPR 无关的 1:1 整数像素离屏舞台画布，杜绝 HiDPI 缩放下拼接图块产生 1px 黑线 */
function getWideStageCtx(fallback: CanvasRenderingContext2D, vw: number, vh: number): CanvasRenderingContext2D {
  if (typeof document === "undefined") return fallback;
  if (!wideStageCanvas) {
    wideStageCanvas = document.createElement("canvas");
    wideStageCtx = wideStageCanvas.getContext("2d", { alpha: false });
  }
  if (wideStageCanvas.width !== vw || wideStageCanvas.height !== vh) {
    wideStageCanvas.width = vw;
    wideStageCanvas.height = vh;
  }
  return wideStageCtx || fallback;
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const wrapMod = (v: number, mod: number) => ((v % mod) + mod) % mod;
const wrapSignedDelta = (delta: number, mod: number) => {
  let d = delta % mod;
  if (d < -mod / 2) d += mod;
  else if (d > mod / 2) d -= mod;
  return d;
};
const nowMs = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

interface GridTween {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  prevX: number;
  prevY: number;
  elapsed: number;
  dur: number;
}

/** 更新基于离散网格的 60fps 线性平滑补间（单格/邻格连续匀速滑行，跨格传送或长暂停时瞬切） */
function stepGridTween(
  tw: GridTween | undefined,
  logicX: number,
  logicY: number,
  dt: number,
  dur: number,
  reset: boolean,
): GridTween {
  if (!tw || reset || Math.max(Math.abs(logicX - tw.prevX), Math.abs(logicY - tw.prevY)) > 1) {
    return { fromX: logicX, fromY: logicY, toX: logicX, toY: logicY, prevX: logicX, prevY: logicY, elapsed: dur, dur };
  }
  const prevDone = tw.elapsed >= tw.dur;
  tw.elapsed = Math.min(tw.dur, tw.elapsed + dt);
  const t = tw.dur > 0 ? clamp(tw.elapsed / tw.dur, 0, 1) : 1;
  const curX = tw.fromX + (tw.toX - tw.fromX) * t;
  const curY = tw.fromY + (tw.toY - tw.fromY) * t;
  if (logicX !== tw.prevX || logicY !== tw.prevY) {
    return { fromX: curX, fromY: curY, toX: logicX, toY: logicY, prevX: logicX, prevY: logicY, elapsed: prevDone ? dt : 0, dur };
  }
  return tw;
}

function evalGridTween(tw: GridTween): [number, number] {
  const t = tw.dur > 0 ? clamp(tw.elapsed / tw.dur, 0, 1) : 1;
  return [tw.fromX + (tw.toX - tw.fromX) * t, tw.fromY + (tw.toY - tw.fromY) * t];
}

interface PortSmoothState {
  scene: PortScene;
  portId: number;
  lastMs: number;
  hero?: GridTween;
  npcs: (GridTween | undefined)[];
}

let portSmooth: PortSmoothState | null = null;

/** 16:9 全屏港口渲染器（60fps 平滑角色/NPC 移动与锁定居中镜头） */
export function renderWidePort(ctx: CanvasRenderingContext2D, scr: Screen, portScene: PortScene) {
  const art = portScene.c.art;
  const M = portScene.map;
  if (!M || !art) return;
  const sheetName = portScene.chipSetName || "portchip_0";

  const vw = scr?.viewW || VIEW_W;
  const vh = scr?.viewH || VIEW_H;
  const heroWX = portScene.vx + portScene.hx;
  const heroWY = portScene.vy + portScene.hy;
  const viewCols = vw / TILE;
  const viewRows = vh / TILE;
  const maxCamX = Math.max(0, P_MAP_W - viewCols);
  const maxCamY = Math.max(0, P_MAP_W - viewRows);

  const sys = portScene.c?.sys;
  const tNow = sys?._frameDriverActive && typeof sys.lastFrameMs === "number" ? sys.lastFrameMs : nowMs();
  const portId = portScene.port ?? -1;
  const gapReset = !portSmooth || portSmooth.scene !== portScene || portSmooth.portId !== portId || tNow - portSmooth.lastMs > 220;
  const dt = gapReset ? 16 : Math.min(50, Math.max(0, tNow - portSmooth!.lastMs));

  const baseTicks = (portScene.m?.globals?.options & 1) ? 8 : 4;
  const speedScale = Math.max(0.25, portScene.c?.sys?.timeScale || 1);
  const portWalkTicks = portScene.c?.sys?.timer?.virtual ? baseTicks : Math.max(1, Math.round(baseTicks / 1.5));
  const stepDur = Math.max(18, (portWalkTicks * 16.75) / speedScale);

  const rawCam = Boolean(portScene._rawCutsceneCamera);
  const heroTw = stepGridTween(portSmooth?.hero, heroWX, heroWY, dt, stepDur, gapReset || rawCam);
  const [visHeroX, visHeroY] = !rawCam ? evalGridTween(heroTw) : [heroWX, heroWY];
  const camX = clamp(visHeroX - (viewCols / 2 - 1), 0, maxCamX);
  const camY = clamp(visHeroY - (viewRows / 2 - 1), 0, maxCamY);

  portSmooth = {
    scene: portScene,
    portId,
    lastMs: tNow,
    hero: heroTw,
    npcs: gapReset ? Array(8).fill(undefined) : portSmooth!.npcs,
  };

  // 以整像素对齐相机，消除平滑卷动时的图块 1px 接缝
  const camPxX = clamp(Math.round(camX * TILE), 0, Math.round(maxCamX * TILE));
  const camPxY = clamp(Math.round(camY * TILE), 0, Math.round(maxCamY * TILE));
  const startCol = Math.max(0, Math.floor(camPxX / TILE));
  const endCol = Math.min(P_MAP_W - 1, Math.floor((camPxX + vw - 1) / TILE));
  const startRow = Math.max(0, Math.floor(camPxY / TILE));
  const endRow = Math.min(P_MAP_W - 1, Math.floor((camPxY + vh - 1) / TILE));

  const useHd = true;

  // 收集角色清单 (先计算平滑位置以便 HD-2D WebGL2 与 2D 两条路径复用)
  const visibleSprites: Hd2dSprite[] = [];
  if (!portScene.night()) {
    for (let i = 0; i < 8; i++) {
      const n = portScene.npc(i);
      if (n.x === 0xff || n.y === 0xff) {
        portSmooth.npcs[i] = undefined;
        continue;
      }
      const nTw = stepGridTween(portSmooth.npcs[i], n.x, n.y, dt, stepDur * 1.15, gapReset);
      portSmooth.npcs[i] = nTw;
      const [nx, ny] = evalGridTween(nTw);
      const sx = Math.round(nx * TILE) - camPxX;
      const sy = Math.round(ny * TILE) - camPxY;
      if (sx < -64 || sx > vw || sy < -64 || sy > vh) continue;
      const anim = i >= 4 ? (portScene._npcFrames?.[i - 4] ?? ((portScene.toggle ^ i) & 1)) : (((n.x + n.y) & 1) === 0 ? 1 : 0);
      const localIdx = i >= 4 ? (n.d + 12) * 2 + anim : ((i & 1) * 4 + n.d + 4) * 2 + anim;
      const globalIdx = 48 + Math.max(0, Math.min(23, localIdx - 8));
      visibleSprites.push({ spriteIdx: globalIdx, xPx: sx, yPx: sy, w: TILE * 2, h: TILE * 2, sortY: sy + TILE * 2, isHero: false });
    }
  } else {
    portSmooth.npcs.fill(undefined);
  }

  const hDir = portScene._lastDir ?? 2;
  const hPhase = portScene.phase ? 1 : 0;
  const isMirandaDisguised = Boolean(
    portScene.m.isGaiden &&
    portScene.m.globals.hero === 0 &&
    (portScene.m.item(99).kindFlags & ItemFlag.EQUIPPED) !== 0,
  );
  const heroSpriteRow =
    typeof portScene._overrideHeroSpriteRow === "number"
      ? portScene._overrideHeroSpriteRow
      : isMirandaDisguised
        ? 3
        : portScene.m.globals.hero;
  const heroSpriteIdx = heroSpriteRow * 8 + hDir * 2 + hPhase;
  const hxPx = Math.round(visHeroX * TILE) - camPxX;
  const hyPx = Math.round(visHeroY * TILE) - camPxY;
  if (!portScene._hideHeroSprite) {
    visibleSprites.push({ spriteIdx: heroSpriteIdx, xPx: hxPx, yPx: hyPx, w: TILE * 2, h: TILE * 2, sortY: hyPx + TILE * 2, isHero: true });
  }
  if (Array.isArray(portScene._extraCutsceneSprites)) {
    for (const ex of portScene._extraCutsceneSprites) {
      const exPx = Math.round(ex.wx * TILE) - camPxX;
      const eyPx = Math.round(ex.wy * TILE) - camPxY;
      if (exPx < -64 || exPx > vw || eyPx < -64 || eyPx > vh) continue;
      visibleSprites.push({ spriteIdx: ex.spriteIdx, xPx: exPx, yPx: eyPx, w: TILE * 2, h: TILE * 2, sortY: eyPx + TILE * 2, isHero: false });
    }
  }

  const portMode = typeof portScene.time === "number" ? portModeFromTime(portScene.time) : undefined;

  const glCandidate = useHd ? getSharedHd2dRenderer() : null;
  const glLive = glCandidate && glCandidate.isReady() ? glCandidate : null;
  const hdLayout = useHd && portScene.hdBaseMap && portScene.hdLayout ? portScene.hdLayout : null;
  const bldAlbS = resolveGlTex(glLive, art, "bld_alb", hdLayout ? art.hdBuildingUrl?.(hdLayout.style) : null);
  const bldNrmS = resolveGlTex(glLive, art, "bld_nrm", hdLayout ? art.hdBuildingNormalUrl?.(hdLayout.style) : null);
  const bldMatS = resolveGlTex(glLive, art, "bld_mat", hdLayout ? art.hdBuildingMatUrl?.(hdLayout.style) : null);
  const groundAlbS = resolveGlTex(glLive, art, "ground_alb", hdLayout ? art.hdGroundAtlasUrl?.() : null);
  const groundNrmS = resolveGlTex(glLive, art, "ground_nrm", hdLayout ? art.hdGroundNormalUrl?.() : null);
  const arrowAlbS = resolveGlTex(glLive, art, "door_arrow_alb", art.hdDoorArrowsUrl?.());
  const arrowNrmS = resolveGlTex(glLive, art, "door_arrow_nrm", art.hdDoorArrowsNormalUrl?.());
  const propsAlbS = resolveGlTex(glLive, art, "port_props_alb", hdLayout ? art.hdPortPropsUrl?.() : null);
  const propsNrmS = resolveGlTex(glLive, art, "port_props_nrm", hdLayout ? art.hdPortPropsNormalUrl?.() : null);
  const portShipsAlbS = resolveGlTex(glLive, art, "port_ships_alb", hdLayout ? art.hdSheetUrl?.("sea_ships") : null);
  const portShipsNrmS = resolveGlTex(glLive, art, "port_ships_nrm", hdLayout ? art.hdSheetNormalUrl?.("sea_ships") : null);
  const useHdBuildings = Boolean(hdLayout && (hdLayout.buildings.length === 0 || bldAlbS.ready));
  const mapBytes: Uint8Array = useHdBuildings && portScene.hdBaseMap ? portScene.hdBaseMap : M;
  const visibleBuildings: Hd2dBuilding[] = [];
  if (useHdBuildings && hdLayout) {
    for (const b of hdLayout.buildings) {
      if (!b.uvRect) continue;
      const bx = b.x * TILE - camPxX;
      const by = b.y * TILE - camPxY;
      const bw = b.w * TILE;
      const bh = b.h * TILE;
      if (bx + bw <= 0 || bx >= vw || by + bh <= 0 || by >= vh) continue;
      visibleBuildings.push({
        xPx: bx,
        yPx: by,
        w: bw,
        h: bh,
        sortY: by + bh,
        uvRect: b.uvRect,
      });
    }
  }

  // 港湾固定停泊帆船（配置写死在 hd_ports.json，位置恒定不随进港随机变化）
  const visiblePortShips: Hd2dBuilding[] = [];
  if (useHdBuildings && hdLayout && Array.isArray(hdLayout.ships) && hdLayout.ships.length > 0 && portShipsAlbS.ready) {
    const shipsMeta = art.baseSheet?.("sea_ships") ?? art.sheet?.("sea_ships");
    const scols = shipsMeta?.cols || 8;
    const srows = shipsMeta?.rows || 4;
    const spPadU = 0.5 / Math.max(1, scols * 128);
    const spPadV = 0.5 / Math.max(1, srows * 128);
    for (const sh of hdLayout.ships) {
      const sw = Math.round(sh.size * TILE);
      const shPx = sw;
      const sx = Math.round(sh.x * TILE - sw * 0.5 - camPxX);
      const sy = Math.round(sh.y * TILE - shPx * 0.90 - camPxY);
      if (sx + sw <= 0 || sx >= vw || sy + shPx <= 0 || sy >= vh) continue;
      const col = sh.spriteIdx % scols;
      const row = Math.floor(sh.spriteIdx / scols);
      visiblePortShips.push({
        xPx: sx,
        yPx: sy,
        w: sw,
        h: shPx,
        sortY: Math.round(sh.y * TILE - camPxY),
        uvRect: [col / scols + spPadU, row / srows + spPadV, (col + 1) / scols - spPadU, (row + 1) / srows - spPadV],
      });
    }
  }

  // 草地固定装饰：低矮野草/花丛（贴地绘于人物脚下）与立面树木/灌木（按树干底 sortY 交错遮挡，100% 不阻挡行走）
  const visibleGroundProps: Hd2dBuilding[] = [];
  const visibleUprightProps: Hd2dBuilding[] = [];
  if (useHdBuildings && hdLayout && Array.isArray(hdLayout.props) && hdLayout.props.length > 0 && propsAlbS.ready) {
    for (const pr of hdLayout.props) {
      const pw = Math.round(pr.size * TILE);
      const ph = pw;
      const px = Math.round(pr.x * TILE - pw * 0.5 - camPxX);
      const py = Math.round(pr.y * TILE - ph * 0.95 - camPxY);
      if (px + pw <= 0 || px >= vw || py + ph <= 0 || py >= vh) continue;
      const item: Hd2dBuilding = {
        xPx: px,
        yPx: py,
        w: pw,
        h: ph,
        sortY: Math.round(pr.y * TILE - camPxY),
        uvRect: pr.uvRect,
      };
      if (pr.ground) visibleGroundProps.push(item);
      else visibleUprightProps.push(item);
    }
  }

  const visibleDoorArrows: Hd2dBuilding[] = [];
  const doorBytes: Uint8Array | undefined = portScene.door;
  if (useHdBuildings && doorBytes && arrowAlbS.ready) {
    const arrowStyle = (hdLayout?.style ?? 0) % 7;
    const u0 = arrowStyle / 7 + 0.002;
    const u1 = (arrowStyle + 1) / 7 - 0.002;
    const aSz = Math.round(TILE * 0.86);
    for (let k = 0; k < 12; k++) {
      const dxTile = doorBytes[k * 2];
      const dyTile = doorBytes[k * 2 + 1];
      if ((dxTile === 0 && dyTile === 0) || dxTile >= 0x5f || dyTile >= 0x5f) continue;
      const bob = Math.sin(tNow * 0.0045 + k * 0.7) * 3.0;
      const ax = Math.round((dxTile + 1.0) * TILE - aSz * 0.5 - camPxX);
      const ay = Math.round((dyTile + 1.04) * TILE + bob - camPxY);
      const bldBottom = (dyTile + 1.0) * TILE - camPxY;
      if (ax + aSz <= 0 || ax >= vw || ay + aSz <= 0 || ay >= vh) continue;
      visibleDoorArrows.push({ xPx: ax, yPx: ay, w: aSz, h: aSz, sortY: bldBottom + 2, uvRect: [u0, 0.004, u1, 0.996] });
    }
  }

  // 优先走 WebGL2 HD-2D 实时光影/法线/阴影/波光水面/移轴景深管线
  if (useHd && glCandidate) {
    const sheetMeta = art.baseSheet?.(sheetName) ?? art.sheet?.(sheetName);
    const charsMeta = art.baseSheet?.("chars") ?? art.sheet?.("chars");
    const glBldReady = !hdLayout || hdLayout.buildings.length === 0 || (bldAlbS.ready && bldNrmS.ready && bldMatS.ready);
    const glGroundReady = !hdLayout || !portScene.hdGroundMap || (groundAlbS.ready && groundNrmS.ready);
    const glArrowReady = !hdLayout || visibleDoorArrows.length === 0 || (arrowAlbS.ready && arrowNrmS.ready);
    const useGlGround = Boolean(useHdBuildings && portScene.hdGroundMap && groundAlbS.ready && groundNrmS.ready);
    const needSheetTex = !useGlGround;
    const albS = needSheetTex ? resolveGlTex(glLive, art, "alb", art.hdSheetUrl?.(sheetName)) : null;
    const nrmS = needSheetTex ? resolveGlTex(glLive, art, "nrm", art.hdSheetNormalUrl?.(sheetName)) : null;
    const matS = needSheetTex ? resolveGlTex(glLive, art, "mat", art.hdSheetMatUrl?.(sheetName)) : null;
    const sheetTexReady = !needSheetTex || Boolean(albS?.ready && nrmS?.ready && matS?.ready);
    const chAlbS = resolveGlTex(glLive, art, "chAlb", art.hdSheetUrl?.("chars"));
    const chNrmS = resolveGlTex(glLive, art, "chNrm", art.hdSheetNormalUrl?.("chars"));
    const useGlArrows = Boolean(useHdBuildings && visibleDoorArrows.length > 0 && arrowAlbS.ready && arrowNrmS.ready);
    const useGlPortShips = Boolean(useHdBuildings && visiblePortShips.length > 0 && portShipsAlbS.ready && portShipsNrmS.ready);
    const useGlPortProps = Boolean(
      useHdBuildings &&
      (visibleGroundProps.length > 0 || visibleUprightProps.length > 0) &&
      propsAlbS.ready &&
      propsNrmS.ready,
    );
    if (
      glLive &&
      sheetMeta &&
      charsMeta &&
      glBldReady &&
      glGroundReady &&
      glArrowReady &&
      sheetTexReady &&
      chAlbS.ready &&
      chNrmS.ready
    ) {
      const { mode, fade } = calcHdFadeFactor(scr, portMode);
      const glOut = glLive.render({
        vw,
        vh,
        mapBytes,
        mapW: P_MAP_W,
        mapH: P_MAP_W,
        camPxX,
        camPxY,
        tilePx: TILE,
        timeSec: tNow * 0.001,
        gameTime: portScene.time ?? portScene.m?.globals?.time ?? 30,
        mode,
        fade,
        heroScreenX: hxPx + TILE,
        heroScreenY: hyPx + TILE * 1.4,
        albSheet: albS?.img ?? null,
        nrmSheet: nrmS?.img ?? null,
        matSheet: matS?.img ?? null,
        charsAlb: chAlbS.img,
        charsNrm: chNrmS.img,
        sheetCols: sheetMeta.cols,
        sheetRows: sheetMeta.rows,
        charsCols: charsMeta.cols,
        charsRows: charsMeta.rows,
        sprites: visibleSprites,
        bldAlb: useHdBuildings && bldAlbS.ready ? bldAlbS.img : null,
        bldNrm: useHdBuildings && bldNrmS.ready ? bldNrmS.img : null,
        bldMat: useHdBuildings && bldMatS.ready ? bldMatS.img : null,
        buildings: useHdBuildings && glBldReady ? visibleBuildings : undefined,
        doorArrows: useGlArrows ? visibleDoorArrows : undefined,
        doorArrowAlb: useGlArrows ? arrowAlbS.img : null,
        doorArrowNrm: useGlArrows ? arrowNrmS.img : null,
        portShips: useGlPortShips ? visiblePortShips : undefined,
        portShipsAlb: useGlPortShips ? portShipsAlbS.img : null,
        portShipsNrm: useGlPortShips ? portShipsNrmS.img : null,
        groundProps: useGlPortProps ? visibleGroundProps : undefined,
        uprightProps: useGlPortProps ? visibleUprightProps : undefined,
        portPropsAlb: useGlPortProps ? propsAlbS.img : null,
        portPropsNrm: useGlPortProps ? propsNrmS.img : null,
        groundBytes: useGlGround ? portScene.hdGroundMap : null,
        groundAtlas: useGlGround ? groundAlbS.img : null,
        groundNrm: useGlGround ? groundNrmS.img : null,
        imgUrls: {
          ...(albS ? { alb: albS.url } : {}),
          ...(nrmS ? { nrm: nrmS.url } : {}),
          ...(matS ? { mat: matS.url } : {}),
          chAlb: chAlbS.url,
          chNrm: chNrmS.url,
          bld_alb: useHdBuildings && glBldReady ? bldAlbS.url : null,
          bld_nrm: useHdBuildings && glBldReady ? bldNrmS.url : null,
          bld_mat: useHdBuildings && glBldReady ? bldMatS.url : null,
          ground_alb: useGlGround ? groundAlbS.url : null,
          ground_nrm: useGlGround ? groundNrmS.url : null,
          door_arrow_alb: useGlArrows ? arrowAlbS.url : null,
          door_arrow_nrm: useGlArrows ? arrowNrmS.url : null,
          port_ships_alb: useGlPortShips ? portShipsAlbS.url : null,
          port_ships_nrm: useGlPortShips ? portShipsNrmS.url : null,
          port_props_alb: useGlPortProps ? propsAlbS.url : null,
          port_props_nrm: useGlPortProps ? propsNrmS.url : null,
        },
        portStyle: hdLayout?.style ?? 0,
      });
      if (glOut && glLive.isReady()) {
        lastHdPortId = portId;
        lastHdPortW = vw;
        lastHdPortH = vh;
        hdPortWaitStartMs = 0;
        evictUploadedGlImages(art, [
          ...(albS ? [albS] : []),
          ...(nrmS ? [nrmS] : []),
          ...(matS ? [matS] : []),
          chAlbS, chNrmS, bldAlbS, bldNrmS, bldMatS, groundAlbS, groundNrmS, arrowAlbS, arrowNrmS,
          ...(useGlPortShips ? [portShipsAlbS, portShipsNrmS] : []),
          ...(useGlPortProps ? [propsAlbS, propsNrmS] : []),
        ]);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(glOut, 0, 0, vw, vh, 0, 0, vw, vh);
        if (!scr?._skipHud) drawFloatingHud(portScene, false);
        return;
      }
    }

    // 切后台恢复 WebGL2 上下文或重传高清贴图期间，保持上一帧干净画面而不回落到旧版 2D 图块，彻底杜绝新旧材质重叠闪烁
    if (!hdPortWaitStartMs) hdPortWaitStartMs = tNow;
    if (tNow - hdPortWaitStartMs < 1500) {
      if (lastHdPortId !== portId || lastHdPortW !== vw || lastHdPortH !== vh) {
        ctx.fillStyle = "#081424";
        ctx.fillRect(0, 0, vw, vh);
      }
      if (!scr?._skipHud) drawFloatingHud(portScene, false);
      return;
    }
  } else {
    lastHdPortId = -1;
    hdPortWaitStartMs = 0;
  }

  const bldAlb = !bldAlbS.isBitmap && readyImg(bldAlbS.img as HTMLImageElement | null) ? (bldAlbS.img as HTMLImageElement) : null;
  const groundAlb = !groundAlbS.isBitmap && readyImg(groundAlbS.img as HTMLImageElement | null) ? (groundAlbS.img as HTMLImageElement) : null;
  const arrowAlb = !arrowAlbS.isBitmap && readyImg(arrowAlbS.img as HTMLImageElement | null) ? (arrowAlbS.img as HTMLImageElement) : null;
  const propsAlb = !propsAlbS.isBitmap && readyImg(propsAlbS.img as HTMLImageElement | null) ? (propsAlbS.img as HTMLImageElement) : null;
  const portShipsAlb = !portShipsAlbS.isBitmap && readyImg(portShipsAlbS.img as HTMLImageElement | null) ? (portShipsAlbS.img as HTMLImageElement) : null;
  const useHdBuildings2d = Boolean(useHd && hdLayout && portScene.hdGroundMap && (hdLayout.buildings.length === 0 || bldAlb));
  const mapBytes2d: Uint8Array = useHdBuildings2d && portScene.hdBaseMap ? portScene.hdBaseMap : M;

  const wctx = getWideStageCtx(ctx, vw, vh);
  wctx.fillStyle = "#081424";
  wctx.fillRect(0, 0, vw, vh);
  wctx.imageSmoothingEnabled = useHd;
  if (useHd) wctx.imageSmoothingQuality = "high";

  let usedHdMap = false;
  if (useHdBuildings2d && portScene.hdGroundMap) {
    const gMap: Uint8Array = portScene.hdGroundMap;
    const gStyle = hdLayout?.style ?? 0;
    const gw = groundAlb ? (groundAlb.naturalWidth || groundAlb.width) : 0;
    const gh = groundAlb ? (groundAlb.naturalHeight || groundAlb.height) : 0;
    for (let my = startRow; my <= endRow; my++) {
      const rowOff = my * P_MAP_W;
      const dy = my * TILE - camPxY;
      for (let mx = startCol; mx <= endCol; mx++) {
        const g = gMap[rowOff + mx];
        const dx = mx * TILE - camPxX;
        if (g === 0) {
          wctx.fillStyle = "#104490";
          wctx.fillRect(dx, dy, TILE, TILE);
        } else if (groundAlb && gw > 0 && gh > 0) {
          const qx = g === 3 ? 0 : g === 2 ? gw >> 1 : (gStyle < 2 ? 0 : gw >> 1);
          const qy = g === 1 ? 0 : gh >> 1;
          wctx.drawImage(groundAlb, qx, qy, gw >> 1, gh >> 1, dx, dy, TILE, TILE);
        } else {
          wctx.fillStyle = g === 3 ? "#8c8274" : g === 2 ? "#bea06e" : "#2f6b3a";
          wctx.fillRect(dx, dy, TILE, TILE);
        }
      }
    }
    usedHdMap = true;
  } else {
    for (let my = startRow; my <= endRow; my++) {
      const rowOff = my * P_MAP_W;
      const dy = my * TILE - camPxY;
      for (let mx = startCol; mx <= endCol; mx++) {
        const t = mapBytes2d[rowOff + mx];
        if (drawSheetTileDirect(wctx, art, sheetName, t, mx * TILE - camPxX, dy, TILE, TILE, scr, true, useHd)) {
          usedHdMap = true;
        }
      }
    }
  }

  const drawAtlasSprite2d = (img: HTMLImageElement, b: Hd2dBuilding) => {
    const [u0, v0, u1, v1] = b.uvRect;
    const sw = img.naturalWidth || img.width;
    const sh = img.naturalHeight || img.height;
    wctx.drawImage(
      img,
      Math.round(u0 * sw),
      Math.round(v0 * sh),
      Math.round((u1 - u0) * sw),
      Math.round((v1 - v0) * sh),
      b.xPx,
      b.yPx,
      b.w,
      b.h,
    );
  };

  if (useHdBuildings2d && visibleGroundProps.length > 0 && propsAlb) {
    for (const g of visibleGroundProps) drawAtlasSprite2d(propsAlb, g);
  }

  if (useHdBuildings2d && visibleDoorArrows.length > 0 && arrowAlb) {
    for (const a of visibleDoorArrows) drawAtlasSprite2d(arrowAlb, a);
  }

  type DrawItem =
    | { kind: "bld"; sortY: number; b: Hd2dBuilding }
    | { kind: "prop"; sortY: number; b: Hd2dBuilding }
    | { kind: "ship"; sortY: number; b: Hd2dBuilding }
    | { kind: "sp"; sortY: number; sp: Hd2dSprite };
  const drawItems: DrawItem[] = [];
  if (useHdBuildings2d && bldAlb) {
    for (const b of visibleBuildings) drawItems.push({ kind: "bld", sortY: b.sortY, b });
  }
  if (useHdBuildings2d && propsAlb) {
    for (const pr of visibleUprightProps) drawItems.push({ kind: "prop", sortY: pr.sortY, b: pr });
  }
  if (useHdBuildings2d && portShipsAlb) {
    for (const sh of visiblePortShips) drawItems.push({ kind: "ship", sortY: sh.sortY, b: sh });
  }
  for (const sp of visibleSprites) drawItems.push({ kind: "sp", sortY: sp.sortY, sp });
  drawItems.sort((a, b) => a.sortY - b.sortY);

  for (const it of drawItems) {
    if (it.kind === "bld" && bldAlb) {
      drawAtlasSprite2d(bldAlb, it.b);
    } else if (it.kind === "prop" && propsAlb) {
      drawAtlasSprite2d(propsAlb, it.b);
    } else if (it.kind === "ship" && portShipsAlb) {
      drawAtlasSprite2d(portShipsAlb, it.b);
    } else if (it.kind === "sp") {
      const sp = it.sp;
      drawSheetTileDirect(wctx, art, "chars", sp.spriteIdx, sp.xPx, sp.yPx, sp.w, sp.h, scr, false, useHd);
    }
  }

  if (usedHdMap) {
    applyHdAtmosphereTint(wctx, scr, vw, vh, portMode);
  }

  if (wideStageCanvas && wctx !== ctx) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(wideStageCanvas, 0, 0, vw, vh, 0, 0, vw, vh);
  }

  // 悬浮现代 HUD（所有日夜时段色调直接由原版 16 色调色盘呈现，无人工打灯覆层）
  if (!scr?._skipHud) drawFloatingHud(portScene, false);
}

// 全球 24×24 海域图块无缝缓存（90×45 格 = 2160×1080 全球经度环绕，彻底消除跨 72×72 / 720 格边界的相机卡顿与跳变）
const SEA_WORLD_W = 0x870; // 2160
const SEA_WORLD_H = 0x438; // 1080
const seaChunkCache = new Map<number, Uint8Array>();
let seaChunkTmp: Uint8Array | null = null;
let seaChunkWmRef: WorldMap | null = null;
let seaChunkDiscSig = -1;
let seaBufCache: Uint8Array | null = null;
let seaBufKey = "";

function calcSeaDiscoverySig(m: WorldModel): number {
  let sig = 0;
  for (let p = 0; p < WorldConst.TOTAL_PORTS; p++) {
    if (m.port(p).region & WorldConst.PORT_DISCOVERED_BIT) sig++;
  }
  for (let d = 0; d < WorldConst.TOTAL_DISCOVERIES; d++) {
    if (m.discovery(d).flags & WorldConst.DISCOVERY_CHART_BIT) sig += 256;
  }
  return sig;
}

function getGlobalSeaTile(seaScene: SeaScene, wx: number, wy: number): number {
  if (wy < 0 || wy >= SEA_WORLD_H) return 0;
  const gwx = ((wx % SEA_WORLD_W) + SEA_WORLD_W) % SEA_WORLD_W;
  const wcol = Math.floor(gwx / 24);
  const wrow = Math.floor(wy / 24);
  const wm = seaScene.wm;
  if (!wm?.decode) return 0;
  if (seaChunkWmRef !== wm) {
    seaChunkCache.clear();
    seaChunkWmRef = wm;
  }
  const key = wrow * 90 + wcol;
  let chunk = seaChunkCache.get(key);
  if (!chunk) {
    seaChunkTmp ??= new Uint8Array(0x2400);
    const itIdx = Math.floor(wcol / 30);
    const lc = wcol % 30;
    let c = lc - 1, ox = 24;
    if (c < 0) { c = 0; ox = 0; } else if (c > 27) { c = 27; ox = 48; }
    let r = wrow - 1, oy = 24;
    if (r < 0) { r = 0; oy = 0; } else if (r > 42) { r = 42; oy = 48; }
    wm.decode(seaScene.st, itIdx, 30 * r + c, seaChunkTmp);
    chunk = new Uint8Array(24 * 24);
    for (let rr = 0; rr < 24; rr++) {
      const srcOff = P_MAP_W * (oy + rr) + ox;
      chunk.set(seaChunkTmp.subarray(srcOff, srcOff + 24), rr * 24);
    }
    if (seaChunkCache.size > 400) {
      const firstKey = seaChunkCache.keys().next().value;
      if (firstKey !== undefined) seaChunkCache.delete(firstKey);
    }
    seaChunkCache.set(key, chunk);
  }
  return chunk[(wy % 24) * 24 + (gwx % 24)];
}

function isGlobalSeaTileLand(seaScene: SeaScene, wx: number, wy: number): boolean {
  if (wy < 0 || wy >= SEA_WORLD_H) return true;
  if (typeof seaScene?.wm?.decode === "function") {
    return getGlobalSeaTile(seaScene, wx, wy) >= 0x34;
  }
  return false;
}

function isFootprint2x2Water(seaScene: SeaScene, bx: number, by: number): boolean {
  return !isGlobalSeaTileLand(seaScene, bx, by)
    && !isGlobalSeaTileLand(seaScene, bx + 1, by)
    && !isGlobalSeaTileLand(seaScene, bx, by + 1)
    && !isGlobalSeaTileLand(seaScene, bx + 1, by + 1);
}

function clampVisualSeaFootprint(
  seaScene: SeaScene,
  wx: number,
  wy: number,
  preferClampAxis: "x" | "y" | null = null,
): [number, number] {
  if (!seaScene?.wm?.decode) return [wrapMod(wx, SEA_WORLD_W), clamp(wy, 0, SEA_WORLD_H - 1)];
  const nwx = wrapMod(wx, SEA_WORLD_W);
  const nwy = clamp(wy, 0, SEA_WORLD_H - 1);
  const bx = Math.floor(nwx);
  const by = Math.floor(nwy);
  const fx = nwx - bx;
  const fy = nwy - by;
  const clampInCell = (
    cx: number,
    cy: number,
    cfx: number,
    cfy: number,
    pref: "x" | "y" | null,
  ): [number, number] => {
    let xOff = cfx;
    let yOff = cfy;
    if (xOff > 0 && (isGlobalSeaTileLand(seaScene, cx + 2, cy) || isGlobalSeaTileLand(seaScene, cx + 2, cy + 1))) {
      xOff = 0;
    }
    if (yOff > 0 && (isGlobalSeaTileLand(seaScene, cx, cy + 2) || isGlobalSeaTileLand(seaScene, cx + 1, cy + 2))) {
      yOff = 0;
    }
    if (xOff > 0 && yOff > 0 && isGlobalSeaTileLand(seaScene, cx + 2, cy + 2)) {
      if (pref === "y") yOff = 0;
      else if (pref === "x") xOff = 0;
      else if (xOff >= yOff) yOff = 0;
      else xOff = 0;
    }
    return [wrapMod(cx + xOff, SEA_WORLD_W), clamp(cy + yOff, 0, SEA_WORLD_H - 1)];
  };
  if (isFootprint2x2Water(seaScene, bx, by)) {
    return clampInCell(bx, by, fx, fy, preferClampAxis);
  }
  const neighbors: [number, number][] = [
    [wrapMod(bx - 1, SEA_WORLD_W), by],
    [wrapMod(bx + 1, SEA_WORLD_W), by],
    [bx, by - 1],
    [bx, by + 1],
  ];
  let bestPos: [number, number] | null = null;
  let bestDist = Infinity;
  for (const [nx, ny] of neighbors) {
    if (ny < 0 || ny >= SEA_WORLD_H - 1 || !isFootprint2x2Water(seaScene, nx, ny)) continue;
    const cfx = clamp(wrapSignedDelta(nwx - nx, SEA_WORLD_W), 0, 0.999);
    const cfy = clamp(nwy - ny, 0, 0.999);
    const [px, py] = clampInCell(nx, ny, cfx, cfy, null);
    const dist = Math.hypot(wrapSignedDelta(px - nwx, SEA_WORLD_W), py - nwy);
    if (dist < bestDist) {
      bestDist = dist;
      bestPos = [px, py];
    }
  }
  return bestPos ?? clampInCell(bx, by, fx, fy, preferClampAxis);
}

function exactFleetPos(seaScene: SeaScene, fl: FleetView): [number, number] {
  const s8 = (v: number) => (v << 24) >> 24;
  const subX = clamp(s8(fl.subX) / 60, -0.99, 0.99);
  const subY = clamp(s8(fl.subY) / 60, -0.99, 0.99);
  const bx = Math.trunc(seaScene.wx(fl.addr));
  const by = Math.trunc(seaScene.wy(fl.addr));
  let cx = subX;
  let cy = subY;
  if (cx > 0 && (isGlobalSeaTileLand(seaScene, bx + 2, by) || isGlobalSeaTileLand(seaScene, bx + 2, by + 1))) cx = 0;
  else if (cx < 0 && (isGlobalSeaTileLand(seaScene, bx - 1, by) || isGlobalSeaTileLand(seaScene, bx - 1, by + 1))) cx = 0;
  if (cy > 0 && (isGlobalSeaTileLand(seaScene, bx, by + 2) || isGlobalSeaTileLand(seaScene, bx + 1, by + 2))) cy = 0;
  else if (cy < 0 && (isGlobalSeaTileLand(seaScene, bx, by - 1) || isGlobalSeaTileLand(seaScene, bx + 1, by - 1))) cy = 0;
  if (cx !== 0 && cy !== 0) {
    const diagX = cx > 0 ? bx + 2 : bx - 1;
    const diagY = cy > 0 ? by + 2 : by - 1;
    if (isGlobalSeaTileLand(seaScene, diagX, diagY)) {
      if (Math.abs(cx) >= Math.abs(cy)) cy = 0;
      else cx = 0;
    }
  }
  const wx = wrapMod(bx + cx, SEA_WORLD_W);
  const wy = clamp(by + cy, 0, SEA_WORLD_H - 1);
  return clampVisualSeaFootprint(seaScene, wx, wy);
}

function evalSeaFleetRawInterp(
  seaScene: SeaScene,
  fl: FleetView,
  alpha: number,
): { pos: [number, number]; steppedOk: boolean; stepDist: number } {
  const interp = seaScene._seaInterp;
  const rawPrev = interp?.rawPrev?.get(fl.addr) as [number, number] | undefined;
  const rawCurr = interp?.rawCurr?.get(fl.addr) as [number, number] | undefined;
  if (rawPrev && rawCurr) {
    const dx = wrapSignedDelta(rawCurr[0] - rawPrev[0], SEA_WORLD_W);
    const dy = rawCurr[1] - rawPrev[1];
    const dist = Math.hypot(dx, dy);
    if (dist <= 2.5) {
      return {
        pos: [wrapMod(rawPrev[0] + dx * alpha, SEA_WORLD_W), clamp(rawPrev[1] + dy * alpha, 0, SEA_WORLD_H - 1)],
        steppedOk: true,
        stepDist: dist,
      };
    }
    return { pos: [rawCurr[0], rawCurr[1]], steppedOk: false, stepDist: 0 };
  }
  const prev = interp?.prev?.get(fl.addr) as [number, number] | undefined;
  const curr = interp?.curr?.get(fl.addr) as [number, number] | undefined;
  if (prev && curr) {
    const dx = wrapSignedDelta(curr[0] - prev[0], SEA_WORLD_W);
    const dy = curr[1] - prev[1];
    const dist = Math.hypot(dx, dy);
    if (dist <= 2.5) {
      return {
        pos: [wrapMod(prev[0] + dx * alpha, SEA_WORLD_W), clamp(prev[1] + dy * alpha, 0, SEA_WORLD_H - 1)],
        steppedOk: true,
        stepDist: dist,
      };
    }
    return { pos: [curr[0], curr[1]], steppedOk: false, stepDist: 0 };
  }
  return { pos: exactFleetPos(seaScene, fl), steppedOk: false, stepDist: 0 };
}

/** 依据原始亚格插值轨迹并叠加单向平滑海岸避让偏移，消除绕离陆地边角时的视觉回弹卡顿 */
export function evalSmoothSeaFleetPos(
  seaScene: SeaScene,
  fl: FleetView,
  alpha: number,
  tNow: number,
  speedScale = 1,
): [number, number] {
  const contPos = typeof seaScene.getContinuousFleetPos === "function"
    ? seaScene.getContinuousFleetPos(fl)
    : null;
  if (contPos) return contPos;
  if (seaVisBiasScene !== seaScene) {
    seaVisClampBias.clear();
    seaVisBiasScene = seaScene;
  }
  const { pos: rawPos, steppedOk, stepDist } = evalSeaFleetRawInterp(seaScene, fl, alpha);
  const [tgtX, tgtY] = clampVisualSeaFootprint(seaScene, rawPos[0], rawPos[1]);
  const prevBias = seaVisClampBias.get(fl.addr);
  const jumpDist = prevBias
    ? Math.hypot(wrapSignedDelta(rawPos[0] - prevBias.lastRawX, SEA_WORLD_W), rawPos[1] - prevBias.lastRawY)
    : 0;
  let candDx = 0;
  let candDy = 0;
  let hadPrev = false;
  if (steppedOk && prevBias && tNow >= prevBias.lastMs && jumpDist <= 2.5) {
    hadPrev = true;
    const dtSec = Math.max(0, Math.min(0.05, (tNow - prevBias.lastMs) / 1000));
    const dtEff = dtSec * Math.max(0.5, speedScale);
    const stepMs = Math.max(50, seaScene._seaInterp?.stepMs || 200);
    const rawSpeed = stepDist / (stepMs / 1000);
    const maxBiasVel = rawSpeed > 1e-4 ? Math.max(0.05, rawSpeed * 0.65) : 0.2;
    const shrinkBias = (val: number): number => {
      const absVal = Math.abs(val);
      if (absVal < 1e-3) return 0;
      const expStep = absVal * (1 - Math.exp(-5.0 * dtEff));
      const step = Math.min(expStep, maxBiasVel * dtEff);
      return absVal <= step + 1e-3 ? 0 : val - Math.sign(val) * step;
    };
    const baseCx = shrinkBias(prevBias.cx);
    const baseCy = shrinkBias(prevBias.cy);
    const prevVisDx = wrapSignedDelta(prevBias.visX - rawPos[0], SEA_WORLD_W);
    const prevVisDy = prevBias.visY - rawPos[1];
    candDx = baseCx < 0 ? Math.max(baseCx, Math.min(0, prevVisDx)) : baseCx > 0 ? Math.min(baseCx, Math.max(0, prevVisDx)) : 0;
    candDy = baseCy < 0 ? Math.max(baseCy, Math.min(0, prevVisDy)) : baseCy > 0 ? Math.min(baseCy, Math.max(0, prevVisDy)) : 0;
  }
  const candX = wrapMod(rawPos[0] + candDx, SEA_WORLD_W);
  const candY = clamp(rawPos[1] + candDy, 0, SEA_WORLD_H - 1);
  // 仅在同一格对角陆角处沿用上帧受限轴，避免跨入海峡等狭道后仍被旧轴向锁死在入口外
  let preferAxis: "x" | "y" | null = null;
  if (hadPrev && prevBias && Math.floor(candX) === Math.floor(rawPos[0]) && Math.floor(candY) === Math.floor(rawPos[1])) {
    if (prevBias.cy !== 0 && prevBias.cx === 0) preferAxis = "y";
    else if (prevBias.cx !== 0 && prevBias.cy === 0) preferAxis = "x";
  }
  let [safeX, safeY] = clampVisualSeaFootprint(seaScene, candX, candY, preferAxis);
  // 海岸偏移只可能发生在单格亚格范围 (<=1.0)；若跨入海峡等窄通道被对岸挡住导致滞后 >1.05 格或双轴停滞，切回合法通道轴
  if (hadPrev && prevBias) {
    const lagX = Math.abs(wrapSignedDelta(safeX - tgtX, SEA_WORLD_W));
    const lagY = Math.abs(safeY - tgtY);
    const wantMoveX = Math.abs(wrapSignedDelta(tgtX - prevBias.visX, SEA_WORLD_W)) > 0.02;
    const wantMoveY = Math.abs(tgtY - prevBias.visY) > 0.02;
    const stallX = Math.abs(wrapSignedDelta(safeX - prevBias.visX, SEA_WORLD_W)) < 1e-4;
    const stallY = Math.abs(safeY - prevBias.visY) < 1e-4;
    if (lagX > 1.25 || lagY > 1.25 || (wantMoveX && stallX && (!wantMoveY || stallY))) {
      [safeX, safeY] = clampVisualSeaFootprint(seaScene, candX, tgtY);
      if (Math.abs(wrapSignedDelta(safeX - tgtX, SEA_WORLD_W)) > 1.25) {
        [safeX, safeY] = clampVisualSeaFootprint(seaScene, tgtX, candY);
      }
      if (
        Math.abs(wrapSignedDelta(safeX - tgtX, SEA_WORLD_W)) > 1.25 ||
        Math.abs(safeY - tgtY) > 1.25
      ) {
        safeX = tgtX;
        safeY = tgtY;
      }
    }
  }
  const effCx = wrapSignedDelta(safeX - rawPos[0], SEA_WORLD_W);
  const effCy = safeY - rawPos[1];
  seaVisClampBias.set(fl.addr, {
    cx: Math.abs(effCx) < 1e-3 ? 0 : effCx,
    cy: Math.abs(effCy) < 1e-3 ? 0 : effCy,
    visX: safeX,
    visY: safeY,
    lastMs: tNow,
    lastRawX: rawPos[0],
    lastRawY: rawPos[1],
  });
  return [safeX, safeY];
}

/** 16:9 全球无缝海面渲染器（结合固定步长前后快照插值与 WebGL2 亚像素浮点镜头） */
export function renderWideSea(ctx: CanvasRenderingContext2D, scr: Screen, seaScene: SeaScene) {
  const art = seaScene.c.art;
  if (!art || !seaScene.wm) return;

  // 若新发现港口或发现物则自动失效海域块缓存，确保海面立即显示新发现的港口与遗迹
  const m = seaScene.st.model;
  const discSig = calcSeaDiscoverySig(m);
  if (discSig !== seaChunkDiscSig) {
    seaChunkCache.clear();
    seaChunkDiscSig = discSig;
    seaBufKey = "";
  }

  const WORLD_W = SEA_WORLD_W;
  const F = seaScene.fleet;
  const heroFl = fleetByAddr(m, F);

  const sys = seaScene.c?.sys;
  const tNow = sys?._frameDriverActive && typeof sys.lastFrameMs === "number" ? sys.lastFrameMs : nowMs();
  const paused = (seaScene.c?.sys?.timeScale ?? 1) === 0;
  const heroStopped = paused || !!(m.globals.seaFlags2 & 0x20) || (heroFl.dir & 0xff) === 8;
  const stepAlpha = typeof seaScene.getSeaInterpAlpha === "function" ? seaScene.getSeaInterpAlpha(tNow) : 1;

  const speedScale = Math.max(0, sys?.timeScale ?? 1);
  const [heroVisWX, heroVisWY] = evalSmoothSeaFleetPos(seaScene, heroFl, stepAlpha, tNow, speedScale);
  const heroSmooth = { wx: heroVisWX, wy: heroVisWY };

  const vw = scr?.viewW || VIEW_W;
  const vh = scr?.viewH || VIEW_H;
  const viewColsF = vw / TILE;
  const viewRowsF = vh / TILE;
  const maxCamWY = Math.max(0, SEA_WORLD_H - viewRowsF);
  const camWX = wrapMod(heroSmooth.wx - (viewColsF / 2 - 1), WORLD_W);
  const camWY = clamp(heroSmooth.wy - (viewRowsF / 2 - 1), 0, maxCamWY);

  // WebGL2 路径采用亚像素浮点镜头彻底消除 1px 阶梯抖动；2D Canvas 降级路径保留整像素对齐
  const baseWX = wrapMod(Math.floor(camWX), WORLD_W);
  const baseWY = clamp(Math.floor(camWY), 0, Math.max(0, SEA_WORLD_H - 1));
  const offPxXF = wrapMod(camWX - baseWX, WORLD_W) * TILE;
  const offPxYF = (camWY - baseWY) * TILE;
  const offPxXInt = Math.round(offPxXF);
  const offPxYInt = Math.round(offPxYF);
  const viewCols = Math.ceil((vw + offPxXF) / TILE) + 1;
  const viewRows = Math.ceil((vh + offPxYF) / TILE) + 1;

  scr._wideSeaCam = {
    camX: offPxXF / TILE,
    camY: offPxYF / TILE,
    baseWX,
    baseWY,
    tile: TILE,
    viewW: vw,
    viewH: vh,
    vx1006: seaScene.vx1006,
    vy1008: seaScene.vy1008,
    worldW: WORLD_W,
    worldH: SEA_WORLD_H,
    viewCols,
    viewRows,
  };

  const useHd = true;
  const w = m.globals.weather & 15;
  const Tdir = seaScene.SJ.tab.shipDir;
  const heroId = m.globals.hero;

  const visibleSprites: Hd2dSprite[] = [];
  let heroScreenX = vw * 0.5;
  let heroScreenY = vh * 0.5;

  const pushFleetSprite = (fl: FleetView, k: number, isHero: boolean) => {
    let pos: { wx: number; wy: number };
    if (isHero) {
      pos = heroSmooth;
    } else {
      const [wx, wy] = evalSmoothSeaFleetPos(seaScene, fl, stepAlpha, tNow, speedScale);
      pos = { wx, wy };
    }
    const fx = wrapSignedDelta(pos.wx - baseWX, WORLD_W);
    const fy = pos.wy - baseWY;
    if (fx < -2 || fx > viewCols + 1 || fy < -2 || fy > viewRows + 1) return;
    const sx = fx * TILE - offPxXF;
    const sy = fy * TILE - offPxYF;
    if (sx < -64 || sx > vw || sy < -64 || sy > vh) return;
    let si: number;
    if (isHero) {
      let i = 0;
      while (i < GameConst.FLEET_SHIPS && m.crewSlot(i).captain !== heroId) i++;
      const shipId = fleetShipSlot(fl, i).ship;
      si = (m.ship(shipId).flags & WorldConst.SHIP_LARGE_BIT) << 8;
      heroScreenX = sx + TILE;
      heroScreenY = sy + TILE * 1.3;
    } else {
      const shipId = fleetShipSlot(fl, 0).ship;
      si = (((m.ship(shipId).flags & WorldConst.SHIP_LARGE_BIT) << 8) + 0x2000) & 0xffff;
    }
    const d = Tdir[fl.dir & 7] + 16;
    const sailPhase = Math.floor(tNow / 240);
    const animBit = isHero
      ? (heroStopped ? 0 : (sailPhase & 1))
      : (paused ? 0 : ((sailPhase + k) & 1));
    si = isHero
      ? (si + (((d * 2 + animBit) << 9) & 0xffff)) & 0xffff
      : (si + ((d << 10) & 0xffff) + (animBit << 9)) & 0xffff;
    const idx = (si - 0x4000) >> 9;
    const sw = Math.round(TILE * 2);
    const sh = Math.round(TILE * 2);
    const dx = sx;
    const dy = sy;
    visibleSprites.push({ spriteIdx: idx, xPx: dx, yPx: dy, w: sw, h: sh, sortY: sy + TILE * 2, isHero });
  };

  if (w === 0 || w === 2) {
    for (let k = 0; k < WorldConst.TOTAL_FLEETS; k++) {
      const fl = m.fleet(k);
      if (fl.flags & FleetFlag.IN_PORT || !(fl.flags & FleetFlag.AT_SEA)) continue;
      if (seaScene.landAt(seaScene.wx(fl.addr), seaScene.wy(fl.addr))) continue;
      pushFleetSprite(fl, k, fl.addr === F);
    }
  } else {
    pushFleetSprite(heroFl, 0, true);
  }

  // 优先走 WebGL2 HD-2D 全球实时洋面波光/大陆架浅水/山脉浮雕光影管线
  const glCandidate = useHd ? getSharedHd2dRenderer() : null;
  const glLive = glCandidate && glCandidate.isReady() ? glCandidate : null;
  if (useHd && glCandidate) {
    const seaMeta = art.sheet?.("seachip");
    const shipsMeta = art.sheet?.("sea_ships");
    const albS = resolveGlTex(glLive, art, "sea_alb", art.hdSheetUrl?.("seachip"));
    const nrmS = resolveGlTex(glLive, art, "sea_nrm", art.hdSheetNormalUrl?.("seachip"));
    const matS = resolveGlTex(glLive, art, "sea_mat", art.hdSheetMatUrl?.("seachip"));
    const shipsAlbS = resolveGlTex(glLive, art, "sea_chAlb", art.hdSheetUrl?.("sea_ships"));
    const shipsNrmS = resolveGlTex(glLive, art, "sea_chNrm", art.hdSheetNormalUrl?.("sea_ships"));
    if (glLive && seaMeta && shipsMeta && albS.ready && nrmS.ready && matS.ready && shipsAlbS.ready && shipsNrmS.ready) {
      const padW = viewCols + 4;
      const padH = viewRows + 4;
      const nextSeaBufKey = `${baseWX},${baseWY},${padW},${padH},${discSig}`;
      if (!seaBufCache || seaBufCache.length !== padW * padH) {
        seaBufCache = new Uint8Array(padW * padH);
        seaBufKey = "";
      }
      const seaBuf = seaBufCache;
      if (seaBufKey !== nextSeaBufKey) {
        seaBuf.fill(0);
        for (let r = 0; r < padH; r++) {
          const wy = baseWY - 2 + r;
          if (wy < 0 || wy >= SEA_WORLD_H) continue;
          const rowOff = r * padW;
          for (let c = 0; c < padW; c++) {
            seaBuf[rowOff + c] = getGlobalSeaTile(seaScene, baseWX - 2 + c, wy);
          }
        }
        seaBufKey = nextSeaBufKey;
      }
      const seaTime = typeof seaScene.time === "number" ? seaScene.time : (m.globals.time ?? 30);
      const weatherMode = scr?.atmosphere?.mode || (w === 1 ? "night" : w === 3 ? "overcast" : portModeFromTime(seaTime));
      const { mode, fade } = calcHdFadeFactor(scr, weatherMode);
      let heroMoveDir: [number, number] = [0, 0];
      if (!heroStopped) {
        const interp = seaScene._seaInterp;
        const hp = (interp?.rawPrev?.get(F) ?? interp?.prev?.get(F)) as [number, number] | undefined;
        const hc = (interp?.rawCurr?.get(F) ?? interp?.curr?.get(F)) as [number, number] | undefined;
        const stepDx = hp && hc ? wrapSignedDelta(hc[0] - hp[0], WORLD_W) : 0;
        const stepDy = hp && hc ? hc[1] - hp[1] : 0;
        const mv = Math.hypot(stepDx, stepDy);
        if (mv > 1e-6) {
          heroMoveDir = [stepDx / mv, stepDy / mv];
        } else {
          // 原版 dir (0=北,1=东北,2=东,3=东南,4=南,5=西南,6=西,7=西北)
          const ang = ((heroFl.dir & 7) * Math.PI) / 4;
          heroMoveDir = [Math.sin(ang), -Math.cos(ang)];
        }
      }
      const glOut = glLive.render({
        vw,
        vh,
        mapBytes: seaBuf,
        mapW: padW,
        mapH: padH,
        camPxX: offPxXF + 2 * TILE,
        camPxY: offPxYF + 2 * TILE,
        tilePx: TILE,
        timeSec: tNow * 0.001,
        gameTime: seaTime,
        mode,
        fade,
        heroScreenX,
        heroScreenY,
        albSheet: albS.img,
        nrmSheet: nrmS.img,
        matSheet: matS.img,
        charsAlb: shipsAlbS.img,
        charsNrm: shipsNrmS.img,
        sheetCols: seaMeta.cols,
        sheetRows: seaMeta.rows,
        charsCols: shipsMeta.cols,
        charsRows: shipsMeta.rows,
        sprites: visibleSprites,
        sceneKind: "sea",
        worldOriginPx: [camWX * TILE, camWY * TILE],
        stormMix: w === 1 ? 1.0 : w === 2 ? 0.35 : 0.0,
        heroMoveDir,
        imgUrls: {
          alb: albS.url,
          nrm: nrmS.url,
          mat: matS.url,
          chAlb: shipsAlbS.url,
          chNrm: shipsNrmS.url,
        },
      });
      if (glOut && glLive.isReady()) {
        lastHdSeaReady = true;
        hdSeaWaitStartMs = 0;
        evictUploadedGlImages(art, [albS, nrmS, matS, shipsAlbS, shipsNrmS]);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(glOut, 0, 0, vw, vh, 0, 0, vw, vh);
        drawFloatingHud(seaScene, true);
        return;
      }
    }
    if (!hdSeaWaitStartMs) hdSeaWaitStartMs = tNow;
    if (tNow - hdSeaWaitStartMs < 1500) {
      if (!lastHdSeaReady) {
        ctx.fillStyle = "#082040";
        ctx.fillRect(0, 0, vw, vh);
      }
      drawFloatingHud(seaScene, true);
      return;
    }
  } else {
    lastHdSeaReady = false;
    hdSeaWaitStartMs = 0;
  }

  const wctx = getWideStageCtx(ctx, vw, vh);
  wctx.fillStyle = "#082040";
  wctx.fillRect(0, 0, vw, vh);
  wctx.imageSmoothingEnabled = useHd;
  if (useHd) wctx.imageSmoothingQuality = "high";

  for (let r = 0; r < viewRows; r++) {
    const wy = baseWY + r;
    if (wy < 0 || wy >= SEA_WORLD_H) continue;
    const dy = r * TILE - offPxYInt;
    for (let c = 0; c < viewCols; c++) {
      const t = getGlobalSeaTile(seaScene, baseWX + c, wy);
      drawSheetTileDirect(wctx, art, "seachip", t, c * TILE - offPxXInt, dy, TILE, TILE, scr, true, useHd);
    }
  }

  for (const sp of visibleSprites) {
    drawSheetTileDirect(wctx, art, "sea_ships", sp.spriteIdx, Math.round(sp.xPx), Math.round(sp.yPx), sp.w, sp.h, scr, false, useHd);
  }
  if (useHd) applyHdAtmosphereTint(wctx, scr, vw, vh);

  if (wideStageCanvas && wctx !== ctx) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(wideStageCanvas, 0, 0, vw, vh, 0, 0, vw, vh);
  }

  drawFloatingHud(seaScene, true);
}
