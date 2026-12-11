// renderer/world/tiles.ts — 图块表重映射、挤出图集与单格绘制
import type { Screen } from "../screen.ts";
import { PALETTE_RAW } from "../../data/palette_data.ts";
import type { ArtRegistry, ArtSheetEntry } from "../../data/art_registry.ts";
import { getSharedStageRenderer } from "../stage_gl.ts";
import type { StageImageSource } from "../stage_gl/types.ts";

export const TILE = 32; // 40×22.5 格 = 1280×720，无黑边铺满整个 16:9 画面

// 与原版一致的 4-bit -> 6-bit VGA DAC -> 8-bit RGB 转换
const dac8 = (v4: number) => Math.round(((v4 & 15) * 4 * 255) / 63);

const DAY_PAL_RAW = PALETTE_RAW.day;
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

export const palSheetCache = new Map<string, PalSheetCache>();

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

interface ExtrudedCache {
  srcImg: HTMLImageElement;
  canvas: HTMLCanvasElement;
  tileW: number;
  tileH: number;
  pad: number;
  cols: number;
}

export const extrudedCache = new Map<string, ExtrudedCache>();
const DAY_REF_SUM = DAY_PAL_RGB.slice(8).reduce((acc, [r, g, b]) => acc + r + g + b, 0);

function getExtrudedSheet(art: ArtRegistry, sheetName: string, meta: ArtSheetEntry): ExtrudedCache | null {
  const url = art?.sheetUrl?.(sheetName);
  const img = url ? art.getImage(url) : null;
  if (!img || !img.complete) return null;
  const nw = (img as HTMLImageElement).naturalWidth || img.width;
  const nh = (img as HTMLImageElement).naturalHeight || img.height;
  if (!nw || !nh || !meta?.cols || !meta?.rows) return null;

  const cached = extrudedCache.get(sheetName);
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

  const entry: ExtrudedCache = { srcImg: img, canvas, tileW, tileH, pad, cols: meta.cols };
  extrudedCache.set(sheetName, entry);
  return entry;
}

const MODE_TINTS: Record<string, readonly [number, number, number]> = {
  day: [255, 255, 255],
  dawn: [244, 206, 214],
  dusk: [255, 184, 130],
  night: [110, 138, 198],
  overcast: [194, 208, 224],
};

export function portModeFromTime(time: number): string {
  const t = time;
  if (t >= 24 && t < 48) return "day";
  if (t >= 12 && t < 24) return "dawn";
  if (t >= 48 && t < 60) return "dusk";
  return "night";
}

export function calcFadeFactor(scr: Screen, overrideMode?: string): { mode: string; fade: number } {
  const mode = overrideMode || scr?.lightingMode || "day";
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

export function applyAtmosphereTint(ctx: CanvasRenderingContext2D, scr: Screen, vw: number, vh: number, overrideMode?: string) {
  const { mode, fade } = calcFadeFactor(scr, overrideMode);
  const baseTint = MODE_TINTS[mode] || MODE_TINTS.day;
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

export function drawSheetTileDirect(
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
): boolean {
  const meta = art?.sheet?.(sheetName);
  if (!meta || tileIdx < 0 || tileIdx >= meta.count) return false;
  const col = tileIdx % meta.cols;
  const row = Math.floor(tileIdx / meta.cols);

  const extrudeMeta = meta;
  if (extrudeMeta && tileIdx < extrudeMeta.count) {
    const ex = getExtrudedSheet(art, sheetName, extrudeMeta);
    if (ex) {
      const hCol = tileIdx % extrudeMeta.cols;
      const hRow = Math.floor(tileIdx / extrudeMeta.cols);
      const cellW = ex.tileW + ex.pad * 2;
      const cellH = ex.tileH + ex.pad * 2;
      ctx.drawImage(
        ex.canvas,
        hCol * cellW + ex.pad,
        hRow * cellH + ex.pad,
        ex.tileW,
        ex.tileH,
        dx,
        dy,
        dw,
        dh,
      );
      return true;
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

export const readyImg = (im: HTMLImageElement | null | undefined) => Boolean(im && im.complete && (im.naturalWidth || im.width) > 0);
const readyGlSource = (src: StageImageSource | null | undefined): src is StageImageSource => {
  if (!src) return false;
  if ("naturalWidth" in src) return readyImg(src);
  return src.width > 0 && src.height > 0;
};

interface ResolvedGlTex {
  ready: boolean;
  img: StageImageSource | null;
  url: string | null;
  isBitmap?: boolean;
}

export function resolveGlTex(
  gl: ReturnType<typeof getSharedStageRenderer>,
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

export function evictUploadedGlImages(art: ArtRegistry, items: (ResolvedGlTex | null | undefined)[]) {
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

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const wrapMod = (v: number, mod: number) => ((v % mod) + mod) % mod;
export const wrapSignedDelta = (delta: number, mod: number) => {
  let d = delta % mod;
  if (d < -mod / 2) d += mod;
  else if (d > mod / 2) d -= mod;
  return d;
};
export const nowMs = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
