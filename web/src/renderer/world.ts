// renderer/world.ts — 16:9 (1280×720) 全屏 Canvas 2D 港口/海面视口渲染器
import { FleetFlag, GameConst, ItemFlag } from "../model/flags.ts";
import { WorldConst, fleetByAddr, fleetShipSlot } from "../model/world_helpers.ts";
import { VIEW_W, VIEW_H } from "../core/screen.js";
import { syncDomWorldHud } from "../ui/hud.ts";
import { getSharedHd2dRenderer, type Hd2dBuilding, type Hd2dSprite } from "./hd2d_gl.ts";

const TILE = 32; // 40×22.5 格 = 1280×720，无黑边铺满整个 16:9 画面
const P_MAP_W = 0x60;

// 4 枚主指令按钮 (右下悬浮)
const CMD_LABELS = ["情报", "经营", "命令", "航海术"] as const;
const CMD_BTN_W = 94;
const CMD_BTN_H = 42;
const CMD_GAP = 10;

export function getCommandButtonRects(scr?: any) {
  const vw = scr?.viewW || VIEW_W;
  const vh = scr?.viewH || VIEW_H;
  const barX = vw - (CMD_BTN_W * 4 + CMD_GAP * 3) - 18;
  const barY = vh - CMD_BTN_H - 18;
  return CMD_LABELS.map((label, i) => ({
    index: i,
    label,
    x: barX + i * (CMD_BTN_W + CMD_GAP),
    y: barY,
    w: CMD_BTN_W,
    h: CMD_BTN_H,
  }));
}

export function hitWideCommandButton(vx: number, vy: number, scr?: any): number {
  for (const r of getCommandButtonRects(scr)) {
    if (vx >= r.x && vx <= r.x + r.w && vy >= r.y && vy <= r.y + r.h) return r.index;
  }
  return -1;
}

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

function getPaletteKey(scr: any): string {
  const raw: Uint8Array | undefined = scr?.raw;
  if (!raw || raw.length < 48) return "";
  let k = "";
  for (let i = 0; i < 48; i++) k += String.fromCharCode(raw[i] + 48);
  return k;
}

function getPaletteRemappedSheet(
  art: any,
  scr: any,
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

function getExtrudedHdSheet(art: any, sheetName: string, meta: any): ExtrudedHdCache | null {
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

function calcHdFadeFactor(scr: any, overrideMode?: string): { mode: string; fade: number } {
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

function applyHdAtmosphereTint(ctx: CanvasRenderingContext2D, scr: any, vw: number, vh: number, overrideMode?: string) {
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
  art: any,
  sheetName: string,
  tileIdx: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  scr?: any,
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

interface ResolvedGlTex {
  ready: boolean;
  img: HTMLImageElement | null;
  url: string | null;
}

function resolveGlTex(
  gl: ReturnType<typeof getSharedHd2dRenderer>,
  art: any,
  key: string,
  url: string | null | undefined,
): ResolvedGlTex {
  if (!url) return { ready: false, img: null, url: null };
  if (gl?.hasImageTex(key, url)) return { ready: true, img: null, url };
  const img = art?.getImage?.(url) ?? null;
  return readyImg(img) ? { ready: true, img, url } : { ready: false, img: null, url };
}

function evictUploadedGlImages(art: any, items: (ResolvedGlTex | null | undefined)[]) {
  if (!art?.evictUrl) return;
  let dropped = false;
  for (const it of items) {
    if (it?.img && it.url && art.evictUrl(it.url)) dropped = true;
  }
  if (dropped) art.trimNativeCache?.();
}

function drawFloatingHud(scene: any, atSea: boolean) {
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

/** 出海或回主菜单时清理港内 2D 离屏画布、调色盘/挤压图集及海图块缓存 */
export function releaseWorldRendererCaches() {
  palSheetCache.clear();
  extrudedHdCache.clear();
  seaChunkCache.clear();
  seaChunkTmp = null;
  seaChunkWmRef = null;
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
  scene: any;
  portId: number;
  lastMs: number;
  hero?: GridTween;
  npcs: (GridTween | undefined)[];
  camX: number;
  camY: number;
}

let portSmooth: PortSmoothState | null = null;

/** 16:9 全屏港口渲染器（60fps 平滑角色/NPC 移动与平滑相机跟随） */
export function renderWidePort(ctx: CanvasRenderingContext2D, scr: any, portScene: any) {
  const art = portScene.c.art;
  const M = portScene.map;
  if (!M || !art) return;
  const sheetName = portScene.chipSetName || "portchip_0";

  const prefs = portScene.c?.prefs;
  const useSmoothMove = Boolean(prefs?.smoothPortMove ?? true);
  const useSmoothCam = Boolean(prefs?.smoothCamera);

  const vw = scr?.viewW || VIEW_W;
  const vh = scr?.viewH || VIEW_H;
  const heroWX = portScene.vx + portScene.hx;
  const heroWY = portScene.vy + portScene.hy;
  const viewCols = vw / TILE;
  const viewRows = vh / TILE;
  const maxCamX = Math.max(0, P_MAP_W - viewCols);
  const maxCamY = Math.max(0, P_MAP_W - viewRows);

  const tNow = nowMs();
  const portId = portScene.port ?? -1;
  const gapReset = !portSmooth || portSmooth.scene !== portScene || portSmooth.portId !== portId || tNow - portSmooth.lastMs > 220;
  const dt = gapReset ? 16 : Math.min(50, Math.max(0, tNow - portSmooth!.lastMs));

  const baseTicks = (portScene.m?.globals?.options & 1) ? 8 : 4;
  const speedScale = Math.max(0.25, portScene.c?.sys?.timeScale || 1);
  const stepDur = Math.max(24, (baseTicks * 16.75) / speedScale);

  const rawCam = Boolean(portScene._rawCutsceneCamera);
  const heroTw = stepGridTween(portSmooth?.hero, heroWX, heroWY, dt, stepDur, gapReset || !useSmoothMove || rawCam);
  const [visHeroX, visHeroY] = useSmoothMove && !rawCam ? evalGridTween(heroTw) : [heroWX, heroWY];
  const targetCamX = clamp(visHeroX - (viewCols / 2 - 1), 0, maxCamX);
  const targetCamY = clamp(visHeroY - (viewRows / 2 - 1), 0, maxCamY);

  let camX = targetCamX;
  let camY = targetCamY;
  if (useSmoothCam && !rawCam && !gapReset && portSmooth && Math.hypot(targetCamX - portSmooth.camX, targetCamY - portSmooth.camY) < 4) {
    const camAlpha = 1 - Math.exp((-12 * Math.max(1, speedScale) * dt) / 1000);
    camX = clamp(portSmooth.camX + (targetCamX - portSmooth.camX) * camAlpha, 0, maxCamX);
    camY = clamp(portSmooth.camY + (targetCamY - portSmooth.camY) * camAlpha, 0, maxCamY);
  }

  portSmooth = {
    scene: portScene,
    portId,
    lastMs: tNow,
    hero: heroTw,
    npcs: gapReset ? Array(8).fill(undefined) : portSmooth!.npcs,
    camX,
    camY,
  };

  // 以整像素对齐相机，消除平滑卷动时的图块 1px 接缝
  const camPxX = clamp(Math.round(camX * TILE), 0, Math.round(maxCamX * TILE));
  const camPxY = clamp(Math.round(camY * TILE), 0, Math.round(maxCamY * TILE));
  const startCol = Math.max(0, Math.floor(camPxX / TILE));
  const endCol = Math.min(P_MAP_W - 1, Math.floor((camPxX + vw - 1) / TILE));
  const startRow = Math.max(0, Math.floor(camPxY / TILE));
  const endRow = Math.min(P_MAP_W - 1, Math.floor((camPxY + vh - 1) / TILE));

  const useHd = prefs?.hdPortTextures !== false;

  // 收集角色清单 (先计算平滑位置以便 HD-2D WebGL2 与 2D 两条路径复用)
  const visibleSprites: Hd2dSprite[] = [];
  if (!portScene.night()) {
    for (let i = 0; i < 8; i++) {
      const n = portScene.npc(i);
      if (n.x === 0xff || n.y === 0xff) {
        portSmooth.npcs[i] = undefined;
        continue;
      }
      const nTw = stepGridTween(portSmooth.npcs[i], n.x, n.y, dt, stepDur * 1.15, gapReset || !useSmoothMove);
      portSmooth.npcs[i] = nTw;
      const [nx, ny] = useSmoothMove ? evalGridTween(nTw) : [n.x, n.y];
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
  const mapBytes: Uint8Array = useHdBuildings ? portScene.hdBaseMap : M;
  const visibleBuildings: Hd2dBuilding[] = [];
  if (useHdBuildings && hdLayout) {
    for (const b of hdLayout.buildings) {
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
    const albS = resolveGlTex(glLive, art, "alb", art.hdSheetUrl?.(sheetName));
    const nrmS = resolveGlTex(glLive, art, "nrm", art.hdSheetNormalUrl?.(sheetName));
    const matS = resolveGlTex(glLive, art, "mat", art.hdSheetMatUrl?.(sheetName));
    const chAlbS = resolveGlTex(glLive, art, "chAlb", art.hdSheetUrl?.("chars"));
    const chNrmS = resolveGlTex(glLive, art, "chNrm", art.hdSheetNormalUrl?.("chars"));
    const glBldReady = !hdLayout || hdLayout.buildings.length === 0 || (bldAlbS.ready && bldNrmS.ready && bldMatS.ready);
    const glGroundReady = !hdLayout || !portScene.hdGroundMap || (groundAlbS.ready && groundNrmS.ready);
    const glArrowReady = !hdLayout || visibleDoorArrows.length === 0 || (arrowAlbS.ready && arrowNrmS.ready);
    const useGlGround = Boolean(useHdBuildings && portScene.hdGroundMap && groundAlbS.ready && groundNrmS.ready);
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
      albS.ready &&
      nrmS.ready &&
      matS.ready &&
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
        albSheet: albS.img,
        nrmSheet: nrmS.img,
        matSheet: matS.img,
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
          alb: albS.url,
          nrm: nrmS.url,
          mat: matS.url,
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
          albS, nrmS, matS, chAlbS, chNrmS, bldAlbS, bldNrmS, bldMatS, groundAlbS, groundNrmS, arrowAlbS, arrowNrmS,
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

  const bldAlb = readyImg(bldAlbS.img) ? bldAlbS.img : null;
  const arrowAlb = readyImg(arrowAlbS.img) ? arrowAlbS.img : null;
  const propsAlb = readyImg(propsAlbS.img) ? propsAlbS.img : null;
  const portShipsAlb = readyImg(portShipsAlbS.img) ? portShipsAlbS.img : null;
  const hdMeta2d = useHd ? (art.baseSheet?.(sheetName) ?? art.sheet?.(sheetName)) : null;
  const hdSheetReady2d = Boolean(useHd && hdMeta2d && getExtrudedHdSheet(art, sheetName, hdMeta2d));
  const useHdBuildings2d = Boolean(useHd && hdLayout && hdSheetReady2d && (hdLayout.buildings.length === 0 || bldAlb));
  const mapBytes2d: Uint8Array = useHdBuildings2d ? portScene.hdBaseMap : M;

  const wctx = getWideStageCtx(ctx, vw, vh);
  wctx.fillStyle = "#081424";
  wctx.fillRect(0, 0, vw, vh);
  wctx.imageSmoothingEnabled = useHd;
  if (useHd) wctx.imageSmoothingQuality = "high";

  let usedHdMap = false;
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
let seaChunkWmRef: any = null;
let seaChunkDiscSig = -1;

function calcSeaDiscoverySig(m: any): number {
  let sig = 0;
  for (let p = 0; p < WorldConst.TOTAL_PORTS; p++) {
    if (m.port(p).region & WorldConst.PORT_DISCOVERED_BIT) sig++;
  }
  for (let d = 0; d < WorldConst.TOTAL_DISCOVERIES; d++) {
    if (m.discovery(d).flags & WorldConst.DISCOVERY_CHART_BIT) sig += 256;
  }
  return sig;
}

function getGlobalSeaTile(seaScene: any, wx: number, wy: number): number {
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

interface SeaSmoothTrack {
  visX: number;
  visY: number;
  velX: number;
  velY: number;
  rawX: number;
  rawY: number;
  avgStepMs: number;
  sinceStepMs: number;
}

interface SeaSmoothState {
  scene: any;
  lastMs: number;
  camWX: number;
  camWY: number;
  fleets: Map<number, SeaSmoothTrack>;
}

let seaSmooth: SeaSmoothState | null = null;

function exactFleetPos(seaScene: any, fl: any): [number, number] {
  const s8 = (v: number) => (v << 24) >> 24;
  const subX = clamp(s8(fl.subX) / 60, -0.99, 0.99);
  const subY = clamp(s8(fl.subY) / 60, -0.99, 0.99);
  const wx = wrapMod(seaScene.wx(fl.addr) + subX, SEA_WORLD_W);
  const wy = clamp(seaScene.wy(fl.addr) + subY, 0, SEA_WORLD_H - 1);
  return [wx, wy];
}

/**
 * 海上航行 60fps 恒速前馈 + 半步平滑跟随：
 * 先依据实测逻辑步长估算平滑航速 vel，在相邻逻辑步之间持续匀速推进 vis，
 * 使画面彻底免疫单帧 vsync / seaTick 节拍抖动带来的「一快一慢」现象；停船或阻塞时自动平滑归位。
 */
function stepSeaSmooth(
  tr: SeaSmoothTrack | undefined,
  rawWX: number,
  rawWY: number,
  dt: number,
  fallbackStepMs: number,
  forceStop: boolean,
  reset: boolean,
): SeaSmoothTrack {
  if (!tr || reset) {
    return {
      visX: rawWX,
      visY: rawWY,
      velX: 0,
      velY: 0,
      rawX: rawWX,
      rawY: rawWY,
      avgStepMs: fallbackStepMs,
      sinceStepMs: fallbackStepMs,
    };
  }
  const jumpX = wrapSignedDelta(rawWX - tr.rawX, SEA_WORLD_W);
  const jumpY = rawWY - tr.rawY;
  if (Math.hypot(jumpX, jumpY) > 2.5) {
    return {
      visX: rawWX,
      visY: rawWY,
      velX: 0,
      velY: 0,
      rawX: rawWX,
      rawY: rawWY,
      avgStepMs: tr.avgStepMs,
      sinceStepMs: tr.avgStepMs,
    };
  }

  tr.sinceStepMs += dt;
  if (Math.abs(jumpX) > 1e-4 || Math.abs(jumpY) > 1e-4) {
    if (tr.sinceStepMs >= 12 && tr.sinceStepMs <= 300) {
      tr.avgStepMs = tr.avgStepMs * 0.75 + tr.sinceStepMs * 0.25;
      const stepVx = jumpX / tr.sinceStepMs;
      const stepVy = jumpY / tr.sinceStepMs;
      const blend = Math.hypot(tr.velX, tr.velY) < 1e-7 ? 1 : 0.32;
      tr.velX = tr.velX * (1 - blend) + stepVx * blend;
      tr.velY = tr.velY * (1 - blend) + stepVy * blend;
    }
    tr.rawX = rawWX;
    tr.rawY = rawWY;
    tr.sinceStepMs = 0;
  }

  const stopThreshold = Math.max(tr.avgStepMs * 1.75, 170);
  if (forceStop || tr.sinceStepMs > stopThreshold) {
    tr.velX = 0;
    tr.velY = 0;
    const settleAlpha = 1 - Math.exp((-22 * dt) / 1000);
    tr.visX = wrapMod(tr.visX + wrapSignedDelta(tr.rawX - tr.visX, SEA_WORLD_W) * settleAlpha, SEA_WORLD_W);
    tr.visY = clamp(tr.visY + (tr.rawY - tr.visY) * settleAlpha, 0, SEA_WORLD_H - 1);
    return tr;
  }

  const lagMs = Math.min(tr.avgStepMs * 0.5, 70);
  const aimX = wrapMod(tr.rawX - tr.velX * lagMs, SEA_WORLD_W);
  const aimY = clamp(tr.rawY - tr.velY * lagMs, 0, SEA_WORLD_H - 1);
  const corr = Math.min(1, (8 * dt) / 1000);
  const errX = wrapSignedDelta(aimX - tr.visX, SEA_WORLD_W);
  const errY = aimY - tr.visY;
  tr.visX = wrapMod(tr.visX + tr.velX * dt + errX * corr, SEA_WORLD_W);
  tr.visY = clamp(tr.visY + tr.velY * dt + errY * corr, 0, SEA_WORLD_H - 1);
  return tr;
}

/** 16:9 全球无缝海面渲染器（结合 subX/subY 与 60fps 恒速船只追踪及平滑相机） */
export function renderWideSea(ctx: CanvasRenderingContext2D, scr: any, seaScene: any) {
  const art = seaScene.c.art;
  if (!art || !seaScene.wm) return;

  // 若新发现港口或发现物则自动失效海域块缓存，确保海面立即显示新发现的港口与遗迹
  const m = seaScene.st.model;
  const discSig = calcSeaDiscoverySig(m);
  if (discSig !== seaChunkDiscSig) {
    seaChunkCache.clear();
    seaChunkDiscSig = discSig;
  }

  const prefs = seaScene.c?.prefs;
  const useSmoothMove = Boolean(prefs?.smoothSeaMove);
  const useSmoothCam = Boolean(prefs?.smoothCamera);
  const WORLD_W = SEA_WORLD_W;
  const F = seaScene.fleet;
  const heroFl = fleetByAddr(m, F);
  const fleetRawPos = (fl: any): [number, number] =>
    useSmoothMove
      ? exactFleetPos(seaScene, fl)
      : [wrapMod(seaScene.wx(fl.addr), WORLD_W), clamp(seaScene.wy(fl.addr), 0, SEA_WORLD_H - 1)];
  const [heroRawWX, heroRawWY] = fleetRawPos(heroFl);

  const tNow = nowMs();
  const gapReset = !seaSmooth || seaSmooth.scene !== seaScene || tNow - seaSmooth.lastMs > 220;
  const dt = gapReset ? 16 : Math.min(50, Math.max(0, tNow - seaSmooth!.lastMs));
  const speedScale = Math.max(0.25, seaScene.c?.sys?.timeScale || 1);
  const defaultSeaStepMs = clamp(((1 + (m.globals.seaSpeed || 0)) * 16.581) / speedScale, 24, 220);
  const camAlpha = 1 - Math.exp((-12 * Math.max(1, speedScale) * dt) / 1000);
  const paused = (seaScene.c?.sys?.timeScale ?? 1) === 0;
  const heroStopped = paused || !!(m.globals.seaFlags2 & 0x20) || (heroFl.dir & 0xff) === 8;

  const fleetsMap = gapReset ? new Map<number, SeaSmoothTrack>() : seaSmooth!.fleets;
  const heroTr = stepSeaSmooth(fleetsMap.get(F), heroRawWX, heroRawWY, dt, defaultSeaStepMs, heroStopped, gapReset || !useSmoothMove);
  fleetsMap.set(F, heroTr);
  const heroSmooth = { wx: heroTr.visX, wy: heroTr.visY };

  const vw = scr?.viewW || VIEW_W;
  const vh = scr?.viewH || VIEW_H;
  const viewColsF = vw / TILE;
  const viewRowsF = vh / TILE;
  const maxCamWY = Math.max(0, SEA_WORLD_H - viewRowsF);
  const targetCamWX = wrapMod(heroSmooth.wx - (viewColsF / 2 - 1), WORLD_W);
  const targetCamWY = clamp(heroSmooth.wy - (viewRowsF / 2 - 1), 0, maxCamWY);

  let camWX = targetCamWX;
  let camWY = targetCamWY;
  if (useSmoothCam && !gapReset && seaSmooth) {
    const cdx = wrapSignedDelta(targetCamWX - seaSmooth.camWX, WORLD_W);
    const cdy = targetCamWY - seaSmooth.camWY;
    if (Math.hypot(cdx, cdy) < 5) {
      camWX = wrapMod(seaSmooth.camWX + cdx * camAlpha, WORLD_W);
      camWY = clamp(seaSmooth.camWY + cdy * camAlpha, 0, maxCamWY);
    }
  }
  seaSmooth = { scene: seaScene, lastMs: tNow, camWX, camWY, fleets: fleetsMap };

  // 整像素对齐相机，消除平滑海面卷动接缝
  const camPxX = wrapMod(Math.round(camWX * TILE), WORLD_W * TILE);
  const camPxY = clamp(Math.round(camWY * TILE), 0, Math.round(maxCamWY * TILE));
  const baseWX = Math.floor(camPxX / TILE);
  const baseWY = Math.floor(camPxY / TILE);
  const offPxX = camPxX - baseWX * TILE;
  const offPxY = camPxY - baseWY * TILE;
  const viewCols = Math.ceil((vw + offPxX) / TILE);
  const viewRows = Math.ceil((vh + offPxY) / TILE);

  scr._wideSeaCam = {
    camX: offPxX / TILE,
    camY: offPxY / TILE,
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

  const useHd = prefs?.hdPortTextures !== false;
  const w = m.globals.weather & 15;
  const Tdir = seaScene.SJ.tab.shipDir;
  const heroId = m.globals.hero;

  const visibleSprites: Hd2dSprite[] = [];
  let heroScreenX = vw * 0.5;
  let heroScreenY = vh * 0.5;

  const pushFleetSprite = (fl: any, k: number, isHero: boolean) => {
    let pos: { wx: number; wy: number };
    if (isHero) {
      pos = heroSmooth;
    } else {
      const [rwx, rwy] = fleetRawPos(fl);
      const tr = stepSeaSmooth(fleetsMap.get(fl.addr), rwx, rwy, dt, defaultSeaStepMs, paused, gapReset || !useSmoothMove);
      fleetsMap.set(fl.addr, tr);
      pos = { wx: tr.visX, wy: tr.visY };
    }
    const fx = wrapSignedDelta(pos.wx - baseWX, WORLD_W);
    const fy = pos.wy - baseWY;
    if (fx < -2 || fx > viewCols + 1 || fy < -2 || fy > viewRows + 1) return;
    const sx = Math.round(fx * TILE) - offPxX;
    const sy = Math.round(fy * TILE) - offPxY;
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
    si = isHero
      ? (si + (((d * 2 + (seaScene.time & 1)) << 9) & 0xffff)) & 0xffff
      : (si + ((d << 10) & 0xffff) + (((k + seaScene.time) & 1) << 9)) & 0xffff;
    const idx = (si - 0x4000) >> 9;
    const shipScale = useHd ? 1.28 : 1.0;
    const sw = Math.round(TILE * 2 * shipScale);
    const sh = Math.round(TILE * 2 * shipScale);
    const dx = Math.round(sx + TILE - sw * 0.5);
    const dy = Math.round(sy + TILE * 2 - sh * 0.96);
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
      const seaBuf = new Uint8Array(padW * padH);
      for (let r = 0; r < padH; r++) {
        const wy = baseWY - 2 + r;
        if (wy < 0 || wy >= SEA_WORLD_H) continue;
        const rowOff = r * padW;
        for (let c = 0; c < padW; c++) {
          seaBuf[rowOff + c] = getGlobalSeaTile(seaScene, baseWX - 2 + c, wy);
        }
      }
      const seaTime = typeof seaScene.time === "number" ? seaScene.time : (m.globals.time ?? 30);
      const weatherMode = scr?.atmosphere?.mode || (w === 1 ? "night" : w === 3 ? "overcast" : portModeFromTime(seaTime));
      const { mode, fade } = calcHdFadeFactor(scr, weatherMode);
      let heroMoveDir: [number, number] = [0, 0];
      if (!heroStopped) {
        const mv = Math.hypot(heroTr.velX, heroTr.velY);
        if (mv > 1e-6) {
          heroMoveDir = [heroTr.velX / mv, heroTr.velY / mv];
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
        camPxX: offPxX + 2 * TILE,
        camPxY: offPxY + 2 * TILE,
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
    const dy = r * TILE - offPxY;
    for (let c = 0; c < viewCols; c++) {
      const t = getGlobalSeaTile(seaScene, baseWX + c, wy);
      drawSheetTileDirect(wctx, art, "seachip", t, c * TILE - offPxX, dy, TILE, TILE, scr, true, useHd);
    }
  }

  for (const sp of visibleSprites) {
    drawSheetTileDirect(wctx, art, "sea_ships", sp.spriteIdx, sp.xPx, sp.yPx, sp.w, sp.h, scr, false, useHd);
  }
  if (useHd) applyHdAtmosphereTint(wctx, scr, vw, vh);

  if (wideStageCanvas && wctx !== ctx) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(wideStageCanvas, 0, 0, vw, vh, 0, 0, vw, vh);
  }

  drawFloatingHud(seaScene, true);
}
