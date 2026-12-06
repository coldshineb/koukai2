// game/gaiden_ending.ts — 外传结局 1:1 帧缓冲模拟器 (对照 koukaigd.exe 0x404170..0x4044cc & 0x43da60..0x43e059)
//
// 架构与本篇 game/ending.js (END.EXE 移植) 完全一致：
// - 切入 Screen 模式 B 原生 640×400 索引帧缓冲 (scr.fb)
// - 直接使用原版 DATA1.LZW[14] 提取的 4 平面交错窗框图块 (0x2c20..0x2e20)、16×16 闪烁 ▽ 光标 (0x20b0) 与帆船网点墙纸 (0x3ca0..0x3ea0)
// - 所有事件 CG (event_08..11)、角色头像 (64×80)、沉船图 (g1_61) 无损量化为原版 0x45b9b8 16 色 VGA 索引写入 scr.fb
// - 文字以 1bpp 16×16 点阵直接写入 scr.fb (ASCII 用原版 8×8 ROM 纵向加倍，汉字以 16×16 1-bit 宋体点阵光栅化)
// - 调色盘淡入/淡黑 (0x4045d0 / 0x404600) 逐拍步进 4-bit (B,R,G) VGA DAC；米兰达书信逐像素操作 scr.fb.copyWithin 向上滚屏
// - 窗口保存/还原堆栈 (0x42e670 / 0x433d60) 按原版从上下两端每拍 8 行向中间收合；Bad Ending 窗按原版 0x433840 中轴向左右展开
import { SCREEN_H, SCREEN_W, dac8 } from "../core/screen.js";
import { getUI } from "../ui/dos/legacy_presenter.ts";
import { decodeCleanCstr, toSimp } from "../ui/text_util.ts";

// koukaigd.exe 0x45b9b8 默认 16 色 VGA 调色盘 (48 bytes, 每色 B,R,G 4-bit 0..15)
const DEFAULT_PAL_BRG = Uint8Array.of(
  0, 0, 0,     13, 0, 4,    0, 13, 4,    10, 13, 6,
  6, 0, 10,    15, 0, 10,   6, 15, 10,   13, 15, 14,
  9, 7, 7,     12, 0, 4,    0, 10, 6,    5, 14, 11,
  15, 0, 8,    6, 0, 7,     6, 0, 11,    12, 6, 2,
);
const BLACK_PAL = new Uint8Array(48);

// 预计算 16 色标准 RGB，用于将 8 色原画 PNG 无损还原为 VGA 索引 0..15
const DEFAULT_PAL_RGB: ReadonlyArray<readonly [number, number, number]> = Array.from({ length: 16 }, (_, i) => [
  dac8(DEFAULT_PAL_BRG[i * 3 + 1]),
  dac8(DEFAULT_PAL_BRG[i * 3 + 2]),
  dac8(DEFAULT_PAL_BRG[i * 3]),
]);

// DATA1.LZW[14] 提取块 (ending_data.json uiTilesHex, 544B) 内偏移：
//   0x000: 0x20b0 16×16 1bpp 闪烁 ▽ 提示符 (32B)
//   0x020..0x09f: 0x2c20..0x2c9f 四角 8×8 4 平面交错图块 (各 32B)
//   0x0a0..0x21f: 0x2ca0..0x2e1f 样式 0/1/2 四边平铺图样 (各 0x80B: +00 上 +20 左 +40 右 +60 下)
const TILE_CURSOR = 0x000;
const TILE_TL = 0x020;
const TILE_TR = 0x040;
const TILE_BL = 0x060;
const TILE_BR = 0x080;
const TILE_EDGES = 0x0a0;

// wallpaperHex (512B): DATA1.LZW[14] 0x3ca0..0x3ea0 帆船网点墙纸 (8 栏 × 64 行 1bpp)
const WALLPAPER_HALF_OFF = 0x100;

interface IndexedPic {
  w: number;
  h: number;
  indices: Uint8Array;
}

interface BgSnap {
  col: number;
  y: number;
  w: number;
  h: number;
  data: Uint8Array;
}

interface GlyphBitmap {
  wCols: 1 | 2;
  bits: Uint8Array;
}

function decodeHex(hex: string | undefined, expectedLen: number): Uint8Array {
  const out = new Uint8Array(expectedLen);
  if (!hex) return out;
  const n = Math.min(expectedLen, Math.floor(hex.length / 2));
  for (let i = 0; i < n; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16) & 0xff;
  }
  return out;
}

/** 格式化外传结局文本模板中的 %w (年/月/日) 与 %s (名/姓) */
export function formatGaidenEndingText(
  template: string,
  year: number,
  month: number,
  day: number,
  given: string,
  family: string,
): string {
  const wVals = [year, month, day];
  let wi = 0;
  let si = 0;
  return (template ?? "")
    .replace(/%w/g, () => String(wVals[wi++] ?? 0))
    .replace(/%s/g, () => (si++ % 2 === 0 ? given : family));
}

const DEFAULT_BAD_ENDINGS: Readonly<Record<string, string>> = {
  defeat: "%w年%w月%w日，\n%s·%s战败。旗舰的碎片四处漂流。此后，谁也没再见到过%s·%s。",
  storm: "%w年%w月%w日，\n%s·%s的船遭遇猛烈的暴风雨，船体严重受损，不久即沉没。从此，再也没有人见到过%s·%s。",
  noCrew: "%w年%w月%w日，\n%s·%s的船勉强航行，丧失了所有水手，不能航行了。此后，再也没有人见到过%s·%s和他的船。",
  retire: "%w年%w月%w日，\n%s·%s结束了海上的生活。长期的航海，在他的脸上刻下了深深的皱纹。以后，他平静地度过了余生。",
  journal: "%w年%w月%w日，\n%s·%s的航海日记写完了最后一页。%s·%s奔波传奇的生涯就此结束。",
  duelDefeat: "%w年%w月%w日，\n%s·%s战败了。\n此后，没人知道%s·%s\n和他的伙伴们的去向。",
};

function getGaidenEndingDate(ctx: any): { year: number; month: number; day: number } {
  const rt = ctx?.rt ?? { year: 24, month: 3, day: 7 };
  return {
    year: 1501 + (rt.year & 0xff),
    month: (rt.month & 0xff) + 1,
    day: (rt.day & 0xff) + 1,
  };
}

function resolveGaidenBadEndingKey(code: string, badMap: Record<string, string>): string {
  return badMap[code] || DEFAULT_BAD_ENDINGS[code] ? code : "defeat";
}

function isGaidenBadEndingNoPic(badKey: string): boolean {
  return badKey === "journal" || badKey === "duelDefeat" || badKey === "retire";
}

function formatResolvedGaidenBadEnding(
  code: string,
  badMap: Record<string, string>,
  year: number,
  month: number,
  day: number,
  given: string,
  family: string,
): { isNoPic: boolean; text: string } {
  const badKey = resolveGaidenBadEndingKey(code, badMap);
  const raw = badMap[badKey] ?? DEFAULT_BAD_ENDINGS[badKey] ?? "%w年%w月%w日，\n%s·%s的航程就此画上了句号。";
  return {
    isNoPic: isGaidenBadEndingNoPic(badKey),
    text: formatGaidenEndingText(raw, year, month, day, given, family),
  };
}

function getHeroNamePair(ctx: any, heroId: number): { given: string; family: string } {
  const m = ctx.state?.model;
  if (m && ctx.codec) {
    const p = m.heroPerson();
    const given = toSimp(decodeCleanCstr(ctx.codec, p.givenNameBytes)) || (heroId === 0 ? "米兰达" : "萨尔瓦多");
    const family = toSimp(decodeCleanCstr(ctx.codec, p.familyNameBytes)) || (heroId === 0 ? "贝尔蒂" : "雷斯");
    return { given, family };
  }
  return heroId === 0 ? { given: "米兰达", family: "贝尔蒂" } : { given: "萨尔瓦多", family: "雷斯" };
}

/** 构建外传坏结局现代故事卡规格（与本篇航海终结卡片统一：无重绘时展示 GRAPH.DAT #0x3d 原图） */
export function buildGaidenBadEndingCardSpec(
  ctx: any,
  code: string,
  heroId = ctx?.state?.model?.globals?.hero ?? 0,
): { picId: number | null; text: string; title: string; buttonLabel: string } {
  const badMap = ctx?.gaidenAssets?.endingData?.badEndings ?? {};
  const { given, family } = getHeroNamePair(ctx, heroId);
  const { year, month, day } = getGaidenEndingDate(ctx);
  const { isNoPic, text } = formatResolvedGaidenBadEnding(code, badMap, year, month, day, given, family);
  return {
    picId: isNoPic ? null : 0x3d,
    text,
    title: "航海终结",
    buttonLabel: "返回标题",
  };
}

/** 在现代 UI 下以与本篇一致的 showStoryCard 展示外传坏结局；怀旧模式则返回 false */
export async function showGaidenBadEndingCard(
  ctx: any,
  code: string,
  heroId = ctx?.state?.model?.globals?.hero ?? 0,
): Promise<boolean> {
  if (!ctx?.scr || !ctx?.sys) return false;
  const ui = getUI(ctx);
  ui.stage.enterClassicFramebuffer();
  ui.stage.hideAllHuds();
  ctx.scr.clear?.(0);
  ctx.bgm?.playGaidenSong?.(12);
  const shown = await ui.primitives.showStoryCard(
    () => buildGaidenBadEndingCardSpec(ctx, code, heroId),
    { forceWhenDom: true },
  );
  if (!shown) return false;
  ctx.bgm?.fadeOut?.();
  ctx.scr.clear?.(0);
  return true;
}

function nearestVgaIndex(r: number, g: number, b: number): number {
  let bestIdx = 0;
  let bestDist = 0x7fffffff;
  for (let i = 0; i < 16; i++) {
    const [pr, pg, pb] = DEFAULT_PAL_RGB[i];
    const dr = r - pr;
    const dg = g - pg;
    const db = b - pb;
    const d = dr * dr + dg * dg + db * db;
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
      if (d === 0) break;
    }
  }
  return bestIdx;
}

/** 将原版 8 色 PNG 无损还原为指定尺寸的 VGA 0..15 索引缓冲，以便直接写入 scr.fb 并随 DAC 淡入淡出 */
function imageToIndexed(img: HTMLImageElement | null, targetW?: number, targetH?: number): IndexedPic | null {
  if (!img || typeof document === "undefined") return null;
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (!srcW || !srcH) return null;
  const w = targetW && targetW > 0 ? targetW : srcW;
  const h = targetH && targetH > 0 ? targetH : srcH;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d", { willReadFrequently: true });
  if (!g) return null;
  g.imageSmoothingEnabled = false;
  g.drawImage(img, 0, 0, srcW, srcH, 0, 0, w, h);
  const rgba = g.getImageData(0, 0, w, h).data;
  const indices = new Uint8Array(w * h);
  const cache = new Map<number, number>();
  for (let i = 0, p = 0; i < indices.length; i++, p += 4) {
    const key = (rgba[p] << 16) | (rgba[p + 1] << 8) | rgba[p + 2];
    let idx = cache.get(key);
    if (idx === undefined) {
      idx = nearestVgaIndex(rgba[p], rgba[p + 1], rgba[p + 2]);
      cache.set(key, idx);
    }
    indices[i] = idx;
  }
  return { w, h, indices };
}

async function loadOptImage(art: any, url: string | null | undefined): Promise<HTMLImageElement | null> {
  if (!art || !url) return null;
  try {
    return await art.loadImage(url);
  } catch {
    return null;
  }
}

/** 1bpp 16×16 像素点阵字模光栅器 (写入 scr.fb 用；ASCII 用原版 8×8 ROM 加倍，汉字取 16px 宋体 1-bit 位图) */
class PixelGlyphCache {
  private readonly cache = new Map<string, GlyphBitmap>();
  private readonly rom: Uint8Array | null;
  private canvas: HTMLCanvasElement | null = null;
  private g: CanvasRenderingContext2D | null = null;

  constructor(rom: Uint8Array | null = null) {
    this.rom = rom;
    if (typeof document !== "undefined") {
      this.canvas = document.createElement("canvas");
      this.canvas.width = 16;
      this.canvas.height = 16;
      this.g = this.canvas.getContext("2d", { willReadFrequently: true });
    }
  }

  get(ch: string): GlyphBitmap {
    const hit = this.cache.get(ch);
    if (hit) return hit;

    const code = ch.charCodeAt(0);
    if (code < 0x80) {
      const bits = new Uint8Array(16);
      if (this.rom && code >= 0x20 && code < 0x7f) {
        const base = code * 8;
        for (let r = 0; r < 8; r++) {
          const v = this.rom[base + r] ?? 0;
          bits[r * 2] = v;
          bits[r * 2 + 1] = v;
        }
      } else if (this.g) {
        this.rasterizeInto(ch, 1, bits);
      }
      const entry: GlyphBitmap = { wCols: 1, bits };
      this.cache.set(ch, entry);
      return entry;
    }

    const bits = new Uint8Array(32);
    if (this.g) {
      this.rasterizeInto(ch, 2, bits);
    }
    const entry: GlyphBitmap = { wCols: 2, bits };
    this.cache.set(ch, entry);
    return entry;
  }

  private rasterizeInto(ch: string, wCols: 1 | 2, bits: Uint8Array): void {
    const g = this.g;
    if (!g) return;
    const pxW = wCols * 8;
    g.clearRect(0, 0, 16, 16);
    g.fillStyle = "#ffffff";
    g.font = '16px "SimSun", "NSimSun", "Songti SC", "PMingLiU", "Microsoft YaHei", monospace';
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(ch, pxW * 0.5, 8.5, pxW);

    const data = g.getImageData(0, 0, pxW, 16).data;
    const pack = (threshold: number): number => {
      bits.fill(0);
      let lit = 0;
      for (let y = 0; y < 16; y++) {
        for (let c = 0; c < wCols; c++) {
          let byte = 0;
          for (let b = 0; b < 8; b++) {
            const x = c * 8 + b;
            const alpha = data[(y * pxW + x) * 4 + 3];
            if (alpha >= threshold) {
              byte |= 1 << (7 - b);
              lit++;
            }
          }
          bits[y * wCols + c] = byte;
        }
      }
      return lit;
    };

    const lit = pack(108);
    if (lit === 0 && ch.trim().length > 0) {
      pack(44);
    }
  }
}

function measureCols(text: string): number {
  let n = 0;
  for (const ch of text) n += ch.charCodeAt(0) < 0x80 ? 1 : 2;
  return n;
}

/**
 * 外传结局 1:1 帧缓冲模拟器 (对应 koukaigd.exe 0x404170..0x4044cc & 0x43da60..0x43e059)
 */
export class GaidenEnding {
  readonly ctx: any;
  readonly scr: any;
  readonly sys: any;
  readonly bgm: any;
  readonly data: any;
  readonly uiTiles: Uint8Array;
  readonly wallpaper: Uint8Array;
  readonly glyphs: PixelGlyphCache;

  // 16 色 VGA DAC 状态 (48 bytes, B,R,G 4-bit 0..15)
  readonly curPal = new Uint8Array(48);

  // 窗口背景保存栈 (对照 0x490478 / 0x490ff8)
  readonly bgStack: BgSnap[] = [];

  // 文字光标状态 (对照 0x487560 / 0x487564 / 0x487568 / 0x45b294)
  curCol = 0;
  curY = 0;
  leftCol = 0;
  rightCol = 79;
  lineH = 24;

  // 书信滚屏按住加速键状态 (按住 Enter/Space 或鼠标左/右键 3× 加速，不跳帧)
  private fastKeyHeld = false;
  private onKeyDown: ((e: KeyboardEvent) => void) | null = null;
  private onKeyUp: ((e: KeyboardEvent) => void) | null = null;

  // 预解码 VGA 索引原画资源
  private pics: Record<string, IndexedPic | null> = {};
  private imgEndLogo: HTMLImageElement | null = null;

  constructor(ctx: any, endingData: any) {
    this.ctx = ctx;
    this.scr = ctx.scr;
    this.sys = ctx.sys;
    this.bgm = ctx.bgm;
    this.data = endingData ?? {};
    this.uiTiles = decodeHex(this.data.uiTilesHex, 0x220);
    this.wallpaper = decodeHex(this.data.wallpaperHex, 0x200);
    this.glyphs = new PixelGlyphCache(ctx.font?.rom ?? null);
  }

  // ---- 计时与输入 (与 ending.js 相同，使用 core/sys.js 60.3Hz 计时器与原版输入缓冲) ----
  async poll(): Promise<void> {
    await this.sys.poll();
  }

  async waitTicks(n: number): Promise<void> {
    if (n <= 0) return;
    this.sys.timer.set(n & 0xffff);
    while (this.sys.timer.get()) await this.poll();
  }

  kbhit(): number {
    return this.sys.kbhit() ? 1 : 0;
  }

  flushKeys(): void {
    this.sys.flush();
  }

  mouseAny(): number {
    return this.sys.mouseAny() ? 1 : 0;
  }

  inputState(): number {
    if (this.mouseAny()) return 1;
    if (this.kbhit()) return 2;
    return 0;
  }

  isFastHeld(): boolean {
    if (this.fastKeyHeld || this.mouseAny()) return true;
    if (this.kbhit()) {
      this.flushKeys();
      return true;
    }
    return false;
  }

  async waitNoInput(): Promise<void> {
    while (this.inputState()) {
      this.flushKeys();
      await this.poll();
    }
  }

  /** 0x43b560 / ending.js 2945: 等待 n ticks；按 Enter/Space/Esc/'0' 或鼠标点击立即返回 1 */
  async waitOrKey(n: number): Promise<number> {
    this.sys.timer.set(n & 0xffff);
    for (;;) {
      if (!this.sys.timer.get()) return 0;
      if (this.kbhit()) {
        const k = this.sys.getKey();
        if (k === 0x0d || k === 0x1b || k === 0x30) return 1;
      }
      if (this.mouseAny()) return 1;
      await this.poll();
    }
  }

  // ---- VGA 16 色 DAC 调色盘淡入/淡黑 (koukaigd.exe 0x404540 / 0x4045a0 / 0x4045d0 / 0x404600) ----
  setBlackNow(): void {
    this.curPal.fill(0);
    this.scr.setPaletteRaw(this.curPal);
  }

  setDefaultNow(): void {
    this.curPal.set(DEFAULT_PAL_BRG);
    this.scr.setPaletteRaw(this.curPal);
  }

  palApproach(target: Uint8Array): boolean {
    let changed = false;
    for (let i = 0; i < 48; i++) {
      const t = target[i];
      const c = this.curPal[i];
      if (c !== t) {
        changed = true;
        this.curPal[i] = c > t ? c - 1 : c + 1;
      }
    }
    return changed;
  }

  async palFade(target: Uint8Array, stepTicks = 1): Promise<void> {
    while (this.palApproach(target)) {
      this.scr.setPaletteRaw(this.curPal);
      await this.waitTicks(stepTicks);
    }
    this.curPal.set(target);
    this.scr.setPaletteRaw(this.curPal);
  }

  async fadeIn(stepTicks = 1): Promise<void> {
    await this.palFade(DEFAULT_PAL_BRG, stepTicks);
  }

  async fadeBlack(stepTicks = 1): Promise<void> {
    await this.palFade(BLACK_PAL, stepTicks);
  }

  // ---- 帧缓冲原语 (直接操作 scr.fb 640×400 索引显存) ----
  cls(): void {
    this.scr.clear(0);
  }

  /** 0x4363b0: 以 DATA1.LZW[14] 0x3ca0/0x3da0 帆船网点墙纸铺满 640×400 索引显存 (无侧边栏、无老管家) */
  drawWallpaper(colorIdx = 1): void {
    const s = this.scr;
    const wp = this.wallpaper;
    const wpHalf = wp.subarray(WALLPAPER_HALF_OFF);
    s.clear(0);
    // 顶部 8 行与底部 8 行以 0x3ca0 纯网点行无缝补齐，使全屏 640×400 均为原版帆船墙纸
    for (let col = 0; col < 80; col += 8) {
      s.glyphMode(col, 0, 8, 8, wp, colorIdx);
      s.glyphMode(col, 392, 8, 8, wp, colorIdx);
    }
    for (let r = 0; r < 6; r++) {
      const y = r * 64 + 8;
      for (let k = 0; k < 5; k++) {
        const evenCol = k * 16;
        const oddCol = evenCol + 8;
        s.glyphMode(evenCol, y, 8, 64, wp, colorIdx);
        s.glyphMode(oddCol, y + 32, 8, 32, wp, colorIdx);
        s.glyphMode(oddCol, y, 8, 32, wpHalf, colorIdx);
      }
    }
  }

  /** 将量化后的 VGA 索引原画直接写入 scr.fb */
  blitIndexed(pic: IndexedPic | null, dx: number, dy: number): void {
    if (!pic) return;
    const fb = this.scr.fb as Uint8Array;
    const hm = this.scr.hdMask as Uint8Array;
    const { w, h, indices } = pic;
    for (let y = 0; y < h; y++) {
      const ty = dy + y;
      if (ty < 0 || ty >= SCREEN_H) continue;
      const srcRow = y * w;
      const dstRow = ty * SCREEN_W;
      for (let x = 0; x < w; x++) {
        const tx = dx + x;
        if (tx < 0 || tx >= SCREEN_W) continue;
        fb[dstRow + tx] = indices[srcRow + x] & 15;
        hm[dstRow + tx] = 0;
      }
    }
    this.scr.dirty = true;
  }

  // ---- 原版 DATA1.LZW[14] 窗口系统 (0x42e670 / 0x433630 / 0x433840 / 0x433d60) ----
  grabBg(col: number, y: number, w: number, h: number): BgSnap {
    const pxW = w * 8;
    const data = new Uint8Array(pxW * h);
    const fb = this.scr.fb as Uint8Array;
    for (let r = 0; r < h; r++) {
      const yy = y + r;
      if (yy < 0 || yy >= SCREEN_H) continue;
      const src = yy * SCREEN_W + col * 8;
      data.set(fb.subarray(src, src + pxW), r * pxW);
    }
    return { col, y, w, h, data };
  }

  putBgRows(snap: BgSnap, fromRow: number, rows: number): void {
    const pxW = snap.w * 8;
    const fb = this.scr.fb as Uint8Array;
    const hm = this.scr.hdMask as Uint8Array;
    for (let r = 0; r < rows; r++) {
      const sr = fromRow + r;
      const yy = snap.y + sr;
      if (sr < 0 || sr >= snap.h || yy < 0 || yy >= SCREEN_H) continue;
      const dst = yy * SCREEN_W + snap.col * 8;
      fb.set(snap.data.subarray(sr * pxW, sr * pxW + pxW), dst);
      hm.fill(0, dst, dst + pxW);
    }
    this.scr.dirty = true;
  }

  saveBg(col: number, y: number, w: number, h: number): void {
    this.bgStack.push(this.grabBg(col, y, w, h));
  }

  /** 0x433d60 / ending.js 3ad6: 从上下两端每拍各还原 8 行向中间收合 */
  async restoreBg(): Promise<void> {
    const snap = this.bgStack.pop();
    if (!snap) return;
    if (snap.h <= 16) {
      this.putBgRows(snap, 0, snap.h);
      return;
    }
    const steps = Math.trunc(snap.h / 16) + 1;
    for (let k = 0; k < steps; k++) {
      this.putBgRows(snap, k * 8, 8);
      this.putBgRows(snap, snap.h - 8 - k * 8, 8);
      await this.waitTicks(1);
    }
  }

  async closeAll(): Promise<void> {
    while (this.bgStack.length) {
      await this.restoreBg();
    }
  }

  /** 0x433630: 以 DATA1.LZW[14] 四角 + 样式四边平铺 + 色 7 内底直接画入 scr.fb */
  drawFrame(col: number, y: number, w: number, h: number, style = 0): void {
    const s = this.scr;
    const g = this.uiTiles;
    const e = TILE_EDGES + (style & 3) * 0x80;
    s.putPlanar(col, y, 1, 8, g, TILE_TL);
    s.tile(col + 1, y, w - 2, 8, g, e);
    s.putPlanar(col + w - 1, y, 1, 8, g, TILE_TR);
    s.tile(col, y + 8, 1, h - 16, g, e + 0x20);
    s.fillCols(col + 1, y + 8, w - 2, h - 16, 7);
    s.tile(col + w - 1, y + 8, 1, h - 16, g, e + 0x40);
    s.putPlanar(col, y + h - 8, 1, 8, g, TILE_BL);
    s.tile(col + 1, y + h - 8, w - 2, 8, g, e + 0x60);
    s.putPlanar(col + w - 1, y + h - 8, 1, 8, g, TILE_BR);
  }

  /** 0x433840 / ending.js 3876: 从中央向左右逐栏展开开窗动画 */
  async openWinAnim(col: number, y: number, w: number, h: number, style = 0): Promise<void> {
    this.saveBg(col, y, w, h);
    const s = this.scr;
    const g = this.uiTiles;
    const e = TILE_EDGES + (style & 3) * 0x80;
    const half = Math.trunc((w - 1) / 2);
    let L = col + half - 1;
    let R = col + w - half;
    const innerH = h - 16;
    const yBot = y + h - 8;
    for (let k = 0; k < half; k++, L--, R++) {
      s.putPlanar(L, y, 1, 8, g, TILE_TL);
      s.putPlanar(L + 1, y, 1, 8, g, e);
      s.putPlanar(R, y, 1, 8, g, TILE_TR);
      s.putPlanar(R - 1, y, 1, 8, g, e);
      s.tile(L, y + 8, 1, innerH, g, e + 0x20);
      s.tile(R, y + 8, 1, innerH, g, e + 0x40);
      s.fillCols(L + 1, y + 8, 1, innerH, 7);
      s.fillCols(R - 1, y + 8, 1, innerH, 7);
      s.putPlanar(L, yBot, 1, 8, g, TILE_BL);
      s.putPlanar(L + 1, yBot, 1, 8, g, e + 0x60);
      s.putPlanar(R, yBot, 1, 8, g, TILE_BR);
      s.putPlanar(R - 1, yBot, 1, 8, g, e + 0x60);
      await this.waitTicks(1);
    }
    this.leftCol = col + 2;
    this.rightCol = col + w - 3;
    this.curCol = col + 2;
    this.curY = y + 16;
    this.lineH = 24;
  }

  // ---- 1bpp 点阵文字输出到 scr.fb (0x43e010 / 0x4032a0) ----
  newline(): void {
    this.curCol = this.leftCol;
    if (this.curY + this.lineH <= SCREEN_H - 16) {
      this.curY += this.lineH;
    }
  }

  drawText(text: string, fg = 0, bg = 7, maxY = SCREEN_H - 16): void {
    for (const ch of text) {
      if (ch === "\r") continue;
      if (ch === "\n") {
        this.newline();
        continue;
      }
      const gl = this.glyphs.get(ch);
      if (this.curCol + gl.wCols - 1 > this.rightCol) {
        this.newline();
      }
      if (this.curY + 16 > maxY) break;
      this.scr.glyph(this.curCol, this.curY, gl.wCols, 16, gl.bits, fg, 0, bg);
      this.curCol += gl.wCols;
    }
  }

  /** 0x43e010: 黑底居中白字 (色 7 前景、色 0 背景) */
  drawCenteredLine(y: number, text: string): void {
    const cols = measureCols(text);
    const startCol = Math.max(0, (80 - cols) >> 1);
    this.leftCol = startCol;
    this.rightCol = Math.min(79, startCol + cols);
    this.curCol = startCol;
    this.curY = y;
    this.drawText(text, 7, 0, SCREEN_H);
  }

  /** 0x438a30 / 0x4388b0 / ending.js 0f34: DATA1[14] 0x20b0 红色 ▽ 闪烁等待 (autoTicks=0 表示无限等待) */
  async promptWait(autoTicks = 300, maxPromptY = 0x180): Promise<void> {
    await this.waitNoInput();
    const di = Math.min(0x4e, Math.trunc((this.rightCol - this.leftCol) / 2) + this.leftCol);
    const rawSi = this.curCol === this.leftCol ? this.curY : this.curY + this.lineH;
    const si = Math.min(0x180, Math.min(maxPromptY, rawSi));
    const snap = this.grabBg(di, si, 2, 16);
    let elapsed = 0;
    const BLINK_TICKS = 24; // 4 × 6 ticks ≈ 400ms (0x438b09: push 4; call 0x43b560)
    try {
      for (;;) {
        this.scr.glyphMode(di, si, 2, 16, this.uiTiles.subarray(TILE_CURSOR), 0x402);
        if (await this.waitOrKey(BLINK_TICKS)) break;
        elapsed += BLINK_TICKS;
        this.putBgRows(snap, 0, 16);
        if (autoTicks > 0 && elapsed >= autoTicks) break;
        if (await this.waitOrKey(BLINK_TICKS)) break;
        elapsed += BLINK_TICKS;
        if (autoTicks > 0 && elapsed >= autoTicks) break;
      }
    } finally {
      this.putBgRows(snap, 0, 16);
    }
    await this.waitNoInput();
  }

  // ---- 原版双对话窗助手 (0x434460 / 0x434570 / 0x4345e0 / 0x434940 / 0x434960 / 0x434a00 / 0x434a40) ----
  private setupTalkWindow(col: number, y: number, portrait: IndexedPic | null, text: string): void {
    this.saveBg(col, y, 45, 144);
    this.drawFrame(col, y, 45, 144, 0);
    if (portrait) {
      this.blitIndexed(portrait, (col + 2) * 8, y + 16);
    }
    this.leftCol = col + 11;
    this.rightCol = col + 42;
    this.curCol = col + 11;
    this.curY = y + 16;
    this.lineH = 24;
    this.drawText(text, 0, 7, y + 136);
  }

  private clearTalkText(col: number, y: number): void {
    this.scr.fillCols(col + 11, y + 16, 33, 112, 7);
    this.leftCol = col + 11;
    this.rightCol = col + 42;
    this.curCol = col + 11;
    this.curY = y + 16;
    this.lineH = 24;
  }

  openTopTalk(col: number, portrait: IndexedPic | null, text: string): void {
    this.setupTalkWindow(col, 8, portrait, text);
  }

  openBotTalk(col: number, portrait: IndexedPic | null, text: string): void {
    this.setupTalkWindow(col, 248, portrait, text);
  }

  clearTopTalk(col: number): void {
    this.clearTalkText(col, 8);
  }

  clearBotTalk(col: number): void {
    this.clearTalkText(col, 248);
  }

  updateTopTalk(col: number, text: string): void {
    this.clearTalkText(col, 8);
    this.drawText(text, 0, 7, 144);
  }

  updateBotTalk(col: number, text: string): void {
    this.clearTalkText(col, 248);
    this.drawText(text, 0, 7, 384);
  }

  // ---- 资源预加载与量化 ----
  async preloadAssets(): Promise<void> {
    const art = this.ctx.art;
    const graphUrl = (idx: number) => {
      const e = art?.graphEntry?.("GRAPH.DAT", idx);
      return e ? `${art.baseUrl}/${e.path}` : null;
    };
    const [
      ev8, ev9, ev10, ev11, endLogo, shipwreck,
      p130, p132, p152, p134, p137, p106,
    ] = await Promise.all([
      loadOptImage(art, art?.eventUrl?.(0, 8)),
      loadOptImage(art, art?.eventUrl?.(0, 9)),
      loadOptImage(art, art?.eventUrl?.(0, 10)),
      loadOptImage(art, art?.eventUrl?.(0, 11)),
      loadOptImage(art, art?.backgroundUrl?.("end_logo")),
      loadOptImage(art, graphUrl(0x3d)),
      loadOptImage(art, art?.portraitUrl?.(130, false)),
      loadOptImage(art, art?.portraitUrl?.(132, false)),
      loadOptImage(art, art?.portraitUrl?.(152, false)),
      loadOptImage(art, art?.portraitUrl?.(134, false)),
      loadOptImage(art, art?.portraitUrl?.(137, false)),
      loadOptImage(art, art?.portraitUrl?.(106, false)),
    ]);

    this.pics = {
      ev8: imageToIndexed(ev8, 224, 160),
      ev9: imageToIndexed(ev9, 224, 160),
      ev10: imageToIndexed(ev10, 224, 160),
      ev11: imageToIndexed(ev11, 224, 160),
      shipwreck: imageToIndexed(shipwreck, 272, 176),
      p130: imageToIndexed(p130, 64, 80),
      p132: imageToIndexed(p132, 64, 80),
      p152: imageToIndexed(p152, 64, 80),
      p134: imageToIndexed(p134, 64, 80),
      p137: imageToIndexed(p137, 64, 80),
      p106: imageToIndexed(p106, 64, 80),
    };
    this.imgEndLogo = endLogo;
  }

  // ---- 场景 1: Bad Ending (0x404362..0x4044c4) ----
  async playBadEnding(code: string, year: number, month: number, day: number, given: string, family: string): Promise<void> {
    const badMap = this.data.badEndings ?? {};
    const { isNoPic, text: formatted } = formatResolvedGaidenBadEnding(
      code,
      badMap,
      year,
      month,
      day,
      given,
      family,
    );

    this.bgm?.playGaidenSong?.(12);
    this.setBlackNow();
    this.cls();
    if (!isNoPic && this.pics.shipwreck) {
      // 0x40443a: GRAPH.DAT #0x3d @ (0xb8=184, 0x20=32), 272×176
      this.blitIndexed(this.pics.shipwreck, 184, 32);
    }
    // 0x404423 / 0x40444d: 0x433840 动画开窗 (style=1)
    const winY = isNoPic ? 80 : 216;
    const winH = isNoPic ? 216 : 168;
    // 先淡入呈现底图/黑屏，再执行中轴展开动画与文字显示
    await this.fadeIn();
    await this.openWinAnim(18, winY, 44, winH, 1);
    this.drawText(formatted, 0, 7, winY + winH - 16);
    // 0x4044b0: 无限等待玩家点击/按键
    await this.promptWait(0, winY + winH - 24);
    await this.fadeBlack();
    await this.closeAll();
    this.bgm?.fadeOut?.();
    this.cls();
  }

  // ---- 场景 2: 米兰达通关结局 (0x43da60 + 0x43db50) ----
  async playMirandaEnding(given: string): Promise<void> {
    const miranda = this.data.miranda ?? {};
    const location: string = miranda.location ?? "热那亚的家";
    const intro: Array<{ portrait: number; text: string }> = miranda.introDialog ?? [];
    const letterLines: string[] = miranda.letterLines ?? [];
    const punchline: string = miranda.punchline ?? "我！！";
    const fmt = (s: string) => (s ?? "").replace(/%s/g, given);

    // 2.1 黑屏居中地点卡：「热那亚的家」(0x43da6f: y = 0xb8 = 184)
    this.setBlackNow();
    this.cls();
    this.drawCenteredLine(184, location);
    await this.fadeIn();
    await this.waitOrKey(100); // 0x43da81: 0x64 ticks ≈ 1.67s
    await this.fadeBlack();

    // 2.2 0x436460(7) 热那亚之家：纯原版 DATA1[14] 帆船蓝网点墙纸全屏底图（无侧边栏、无老管家），居中双对话窗 (col=17)
    this.drawWallpaper(1);
    this.bgm?.playGaidenSong?.(11); // 0x43dac2: song 0xb (正常结束)
    await this.fadeIn();

    const COL = 17; // 0x11: (640 - 45*8)/2 ≈ 136px 居中
    const pTony = this.pics.p132;
    const pFurio = this.pics.p152;
    const pMiranda = this.pics.p130;

    // 0x43dad4: 下方托尼 (0x84 = 132)
    this.openBotTalk(COL, pTony, fmt(intro[0]?.text ?? "大叔、大婶，\n我回来了！"));
    await this.promptWait(300, 368);
    this.clearBotTalk(COL);

    // 0x43dafd: 上方弗里奥 (0x98 = 152)
    this.openTopTalk(COL, pFurio, fmt(intro[1]?.text ?? "托尼，好久不见了，\n%s在哪儿？"));
    await this.promptWait(300, 128);
    this.clearTopTalk(COL);

    // 0x43db21: 更新下方托尼台词
    this.updateBotTalk(COL, fmt(intro[2]?.text ?? "这是%s的信，\n她让我带来的。"));
    await this.promptWait(300, 368);
    this.clearBotTalk(COL);

    // 0x43db3b / 0x43db40: 连续两次 0x433d60 8 行收窗
    await this.restoreBg();
    await this.restoreBg();
    await this.fadeBlack();

    // 2.3 0x43db50: 纯黑底 + EVENT #8 @ (208, 20) + 47 行书信直接在 scr.fb 逐像素向上滚动 (y=200..399)
    this.cls();
    this.blitIndexed(this.pics.ev8, 208, 20); // 0xd0=208, 0x14=20
    await this.fadeIn();

    const fb = this.scr.fb as Uint8Array;
    const hm = this.scr.hdMask as Uint8Array;
    for (let edi = 0; edi < letterLines.length; edi++) {
      // 0x43db6a: 第 26 行 (0x1a) 切换插图为 EVENT #9 (224×160 @ 208, 20)
      if (edi === 0x1a) {
        this.blitIndexed(this.pics.ev9, 208, 20);
      }
      const line = letterLines[edi] ?? "";
      if (line.length > 0) {
        this.drawCenteredLine(382, line); // 0x17e = 382
      }
      // 0x43db9a..0x43dbe8: 每行逐像素上移 30px (0x1e)，每像素等 3 拍 (按住键/鼠标 3× 加速)
      for (let step = 0; step < 30; step++) {
        fb.copyWithin(200 * SCREEN_W, 201 * SCREEN_W, 400 * SCREEN_W);
        fb.fill(0, 399 * SCREEN_W, 400 * SCREEN_W);
        hm.fill(0, 200 * SCREEN_W, 400 * SCREEN_W);
        this.scr.dirty = true;
        await this.waitTicks(this.isFastHeld() ? 1 : 3);
      }
    }

    // 2.4 0x43dbfb..0x43dc1d: 米兰达突然跳出喊「我！！」(下方标准对话窗 col=17, 头像 130)
    this.openBotTalk(COL, pMiranda, punchline);
    await this.promptWait(300, 368);
    await this.restoreBg();
    await this.fadeBlack();
  }

  // ---- 场景 3: 萨尔瓦多通关结局 (0x43dc90 + 0x43dcd0 + 0x43dd90) ----
  async playSalvadorEnding(code: number, given: string, family: string): Promise<void> {
    const salvador = this.data.salvador ?? {};
    const location: string = salvador.location ?? "在休达酒馆";
    const dlg: Array<{ portrait: number; text: string }> = salvador.dialog ?? [];
    const fmt = (s: string) => {
      let si = 0;
      return (s ?? "").replace(/%s/g, () => (si++ % 2 === 0 ? given : family));
    };

    const COL = 1; // 0x01: 左侧 45 栏 (x=8..368)，右侧留给 event_10/11 @ (396, 120)
    const pCust = this.pics.p134;
    const pReb = this.pics.p137;
    const pAnna = this.pics.p106;

    // 3.1 0x43dc90: 黑屏居中地点卡「在休达酒馆」+ 曲 0xb
    this.setBlackNow();
    this.cls();
    this.drawCenteredLine(184, location);
    await this.fadeIn();
    await this.waitOrKey(100); // 0x43dcb1: 0x64 ticks
    await this.fadeBlack();
    this.cls();
    this.bgm?.playGaidenSong?.(11);
    this.setDefaultNow();

    // 3.2 0x43dcd0: 若 code === 2 (达成酒馆客人分支)，先播前 5 句
    if (code === 2 && dlg.length >= 5) {
      this.openTopTalk(COL, pCust, fmt(dlg[0].text));
      await this.promptWait(300, 128);
      this.updateTopTalk(COL, fmt(dlg[1].text));
      await this.promptWait(300, 128);
      this.clearTopTalk(COL);

      this.openBotTalk(COL, pReb, fmt(dlg[2].text));
      await this.promptWait(300, 368);
      this.clearBotTalk(COL);

      await this.restoreBg();
      await this.restoreBg();

      this.openTopTalk(COL, pAnna, fmt(dlg[3].text));
      await this.promptWait(300, 128);
      this.clearTopTalk(COL);

      this.openBotTalk(COL, pReb, fmt(dlg[4].text));
      await this.promptWait(300, 368);
      this.clearBotTalk(COL);

      await this.restoreBg();
      await this.restoreBg();
    }

    // 3.3 0x43dd90: 右侧贴出通缉令 CG EVENT #10 @ (0x18c=396, 0x78=120)
    this.blitIndexed(this.pics.ev10, 396, 120);
    await this.waitOrKey(50); // 0x43dda1: 0x32 ticks ≈ 0.83s

    const d = (i: number) => fmt(dlg[i]?.text ?? "");

    // 安娜 (上) & 吕蓓卡 (下) 14 句连播 (index 5..18)
    this.openTopTalk(COL, pAnna, d(5));
    await this.promptWait(300, 128);
    this.clearTopTalk(COL);

    this.openBotTalk(COL, pReb, d(6));
    await this.promptWait(300, 368);
    this.clearBotTalk(COL);

    const midSeq: Array<["top" | "bot", number]> = [
      ["top", 7],
      ["bot", 8],
      ["top", 9],
      ["bot", 10],
      ["top", 11],
      ["top", 12],
      ["bot", 13],
      ["bot", 14],
      ["bot", 15],
      ["bot", 16],
      ["top", 17],
      ["bot", 18],
    ];
    for (const [slot, idx] of midSeq) {
      if (slot === "top") {
        this.updateTopTalk(COL, d(idx));
        await this.promptWait(300, 128);
        this.clearTopTalk(COL);
      } else {
        this.updateBotTalk(COL, d(idx));
        await this.promptWait(300, 368);
        this.clearBotTalk(COL);
      }
    }

    await this.restoreBg();
    await this.restoreBg();

    // 3.4 0x43df78: 切图为通缉令特写 EVENT #11 @ (396, 120) + 最后 2 句 (index 19..20)
    this.blitIndexed(this.pics.ev11, 396, 120);
    await this.waitOrKey(50);

    this.openTopTalk(COL, pAnna, d(19));
    await this.promptWait(300, 128);
    this.clearTopTalk(COL);

    this.openBotTalk(COL, pReb, d(20));
    await this.promptWait(300, 368);
    this.clearBotTalk(COL);

    await this.restoreBg();
    await this.restoreBg();
    await this.fadeBlack();
  }

  // ---- 场景 4: 终幕 256 色 END_LOGO.DAT KOEI 徽章 (0x404170..0x404251) ----
  async playEndLogo(): Promise<void> {
    this.bgm?.fadeOut?.();
    this.setBlackNow();
    this.cls();
    if (!this.imgEndLogo) return;
    // drawImage 会设置 hdMask=1 暴露 hdCanvas，并由 Screen Mode B 依据 raw maxPal 平滑淡入淡出
    this.scr.drawImage(this.imgEndLogo, 0, 0, 640, 400, 0, 0, 640, 400, { smooth: false });
    await this.fadeIn(2);
    await this.waitNoInput();
    await this.waitOrKey(0x320); // 0x404225: push 0x320 (800 ticks ≈ 13.3s 或按键/点击立即继续)
    await this.fadeBlack(2);
    this.cls();
  }

  // ---- 主入口 ----
  async run(code: number | string, heroId: number): Promise<void> {
    // 隐藏所有现代 HUD，切入原生 Screen Mode B (与 game/ending.js:820-825 完全一致)
    const ui = getUI(this.ctx);
    ui.stage.hideAllHuds();
    const prevMatte = this.scr.matteColor;
    const prevTimeScale = this.sys.timeScale;
    ui.stage.enterClassicFramebuffer();
    this.scr.setAtmosphere?.({ active: false });
    this.scr.matteColor = "#000000";
    this.scr.clear(0);
    this.sys.timeScale = 1;
    this.setBlackNow();

    if (typeof window !== "undefined") {
      this.onKeyDown = (e: KeyboardEvent) => {
        if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") {
          this.fastKeyHeld = true;
        }
      };
      this.onKeyUp = (e: KeyboardEvent) => {
        if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") {
          this.fastKeyHeld = false;
        }
      };
      window.addEventListener("keydown", this.onKeyDown, true);
      window.addEventListener("keyup", this.onKeyUp, true);
    }

    const { given, family } = getHeroNamePair(this.ctx, heroId);
    const { year, month, day } = getGaidenEndingDate(this.ctx);
    const isVictory = code === 1 || code === 2;

    try {
      await this.preloadAssets();
      if (!isVictory) {
        await this.playBadEnding(typeof code === "string" ? code : "defeat", year, month, day, given, family);
      } else {
        if (heroId === 0) {
          await this.playMirandaEnding(given);
        } else {
          await this.playSalvadorEnding(Number(code), given, family);
        }
        await this.playEndLogo();
      }
    } finally {
      if (typeof window !== "undefined") {
        if (this.onKeyDown) window.removeEventListener("keydown", this.onKeyDown, true);
        if (this.onKeyUp) window.removeEventListener("keyup", this.onKeyUp, true);
      }
      this.fastKeyHeld = false;
      this.scr.matteColor = prevMatte;
      ui.stage.enterClassicFramebuffer();
      this.scr.clear(0);
      this.sys.timeScale = prevTimeScale || 1;
      this.flushKeys();
    }
  }
}

/** 播放外传结局 (坏结局在现代模式下与本篇统一弹故事卡，怀旧模式及通关结局走 1:1 帧缓冲模拟器) */
export async function runGaidenEnding(
  ctx: any,
  code: number | string,
  heroId = ctx.state?.model?.globals?.hero ?? 0,
): Promise<void> {
  if (!ctx?.scr || !ctx?.sys) return;
  const isVictory = code === 1 || code === 2;
  if (!isVictory && (await showGaidenBadEndingCard(ctx, String(code), heroId))) {
    return;
  }
  const ed = ctx.gaidenAssets?.endingData ?? {};
  const emu = new GaidenEnding(ctx, ed);
  await emu.run(code, heroId);
}
