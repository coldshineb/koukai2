// ui/gaiden_intro_player/stages.ts — 序章实机舞台：港口与海上
import { NAVIGATION_STEPS } from "../../data/sea_rules.ts";
import type { PortAssets } from "../../ports/context.ts";
import { PortScene } from "../../scenes/port.ts";
import { WorldMap } from "../../data/worldmap.ts";
import { renderWidePort } from "../../renderer/world/port.ts";
import { getSharedStageRenderer } from "../../renderer/stage_gl.ts";
import type { StageSprite } from "../../renderer/stage_gl/types.ts";
import { resolveGlTex, evictUploadedGlImages } from "../../renderer/world/tiles.ts";
import { getGraphicsQualityProfile } from "../../platform/graphics_quality.ts";
import { SEA_WORLD_W, SEA_WORLD_H, SEA_BUF_SIZE, SeaTile } from "../../data/sea_map.ts";

export const DIR8_DX = [0, 1, 1, 1, 0, -1, -1, -1] as const;
export const DIR8_DY = [-1, -1, 0, 1, 1, 1, 0, -1] as const;
const SEA_TILE_PX = 32;

export interface CutsceneShip {
  x: number;
  y: number;
  dir: number;
  isHero: boolean;
}

export interface CutscenePortActor {
  row: number;
  wx: number;
  wy: number;
  dir: number;   // 0=上, 1=右, 2=下, 3=左
  phase: number; // 0 | 1
  hidden?: boolean;
}

const readyImg = (im: HTMLImageElement | null | undefined): boolean =>
  Boolean(im && im.complete && (im.naturalWidth || im.width) > 0);

function syncCutsceneCanvas(
  canvas: HTMLCanvasElement,
  g2d: CanvasRenderingContext2D,
): { vw: number; vh: number; pw: number; ph: number } {
  const winW = typeof window !== "undefined" ? (window.innerWidth || 1280) : 1280;
  const winH = typeof window !== "undefined" ? (window.innerHeight || 720) : 720;
  const cssW = Math.max(64, Math.round(canvas.clientWidth || winW));
  const cssH = Math.max(64, Math.round(canvas.clientHeight || winH));
  const maxDpr = getGraphicsQualityProfile().maxCanvasDpr;
  const dpr = typeof window !== "undefined" ? Math.min(maxDpr, Math.max(1, window.devicePixelRatio || 1)) : 1;
  const vh = cssH <= 540
    ? 540
    : cssH <= 760
      ? Math.round(cssH)
      : Math.round(760 + (cssH - 760) * 0.25);
  const vw = Math.max(360, Math.round((cssW * vh) / cssH));
  const pw = Math.max(1, Math.round(cssW * dpr));
  const ph = Math.max(1, Math.round(cssH * dpr));
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
  }
  g2d.setTransform?.(pw / vw, 0, 0, ph / vh, 0, 0);
  return { vw, vh, pw, ph };
}

export class LivePortCutsceneStage {
  readonly canvas: HTMLCanvasElement;
  readonly g2d: CanvasRenderingContext2D;
  readonly ctx: any;
  readonly proxy: any;
  readonly fakeScr: any;
  actors: CutscenePortActor[] = [];
  camX = 46;
  camY = 60;
  private rafId = 0;

  constructor(ctx: any, portId: number, gameTime = 32) {
    this.ctx = ctx;
    this.canvas = document.createElement("canvas");
    this.canvas.width = 1280;
    this.canvas.height = 720;
    this.canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;";
    this.g2d = this.canvas.getContext("2d", { alpha: false })!;

    const basePort = new PortScene(ctx, ctx.portAssets);
    const self = this;
    // 用隔离代理包装 PortScene：读写 vx/vy/hx/hy/port/time 均只作用于过场，不污染 GameState
    this.proxy = Object.create(basePort, {
      port: { get: () => portId },
      time: { get: () => gameTime },
      vx: { get: () => Math.floor(self.camX), set: () => {} },
      vy: { get: () => Math.floor(self.camY), set: () => {} },
      hx: { get: () => self.camX - Math.floor(self.camX), set: () => {} },
      hy: { get: () => self.camY - Math.floor(self.camY), set: () => {} },
      night: { value: () => gameTime < 12 || gameTime >= 60 },
      npc: { value: () => ({ x: 0xff, y: 0xff, d: 0 }) },
    });
    this.proxy.tileCache = new Map();
    this.proxy._hideHeroSprite = true;
    this.proxy._rawCutsceneCamera = true;
    this.proxy._extraCutsceneSprites = [];
    this.proxy.loadEntrances();
    this.proxy.loadPort();

    const mode = gameTime >= 24 && gameTime < 48 ? "day" : gameTime >= 12 && gameTime < 24 ? "dawn" : gameTime >= 48 && gameTime < 60 ? "dusk" : "night";
    const palRawSrc = ctx.palette?.table?.(mode);
    const palRaw = palRawSrc && palRawSrc.length >= 48 ? Uint8Array.from(palRawSrc) : undefined;
    this.fakeScr = {
      canvas: this.canvas,
      viewW: 1280,
      viewH: 720,
      _skipHud: true,
      raw: palRaw,
      lightingMode: mode,
    };
  }

  render(): void {
    const { vw, vh } = syncCutsceneCanvas(this.canvas, this.g2d);
    this.fakeScr.viewW = vw;
    this.fakeScr.viewH = vh;
    this.proxy._extraCutsceneSprites = this.actors
      .filter(a => !a.hidden)
      .map(a => ({
        spriteIdx: a.row * 8 + (a.dir & 3) * 2 + (a.phase & 1),
        wx: a.wx,
        wy: a.wy,
      }));
    renderWidePort(this.g2d, this.fakeScr, this.proxy);
  }

  startLoop(): void {
    if (this.rafId) return;
    const tick = () => {
      this.render();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stopLoop(): void {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }
}

export class LiveSeaCutsceneStage {
  readonly canvas: HTMLCanvasElement;
  readonly g2d: CanvasRenderingContext2D;
  readonly ctx: any;
  readonly wm: WorldMap | null;
  readonly shipDirTab: readonly number[];
  private chunkCache = new Map<number, Uint8Array>();
  private tmpBuf = new Uint8Array(SEA_BUF_SIZE);
  private rafId = 0;
  private curCamX = 200;
  private curCamY = 350;
  private curShips: CutsceneShip[] = [];
  private curMoving = false;
  private startMs = performance.now();

  constructor(ctx: any) {
    this.ctx = ctx;
    this.canvas = document.createElement("canvas");
    this.canvas.width = 1280;
    this.canvas.height = 720;
    this.canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;";
    this.g2d = this.canvas.getContext("2d", { alpha: false })!;

    const pa = ctx.portAssets as PortAssets | undefined;
    this.wm = pa?.worldmap instanceof Uint8Array ? new WorldMap(pa.worldmap) : null;
    this.shipDirTab = NAVIGATION_STEPS.map(step => step.spriteDirection);
  }

  private getGlobalSeaTile(wx: number, wy: number): number {
    if (wy < 0 || wy >= SEA_WORLD_H || !this.wm) return 0;
    const gwx = ((wx % SEA_WORLD_W) + SEA_WORLD_W) % SEA_WORLD_W;
    const wcol = Math.floor(gwx / 24);
    const wrow = Math.floor(wy / 24);
    const key = wrow * 90 + wcol;
    let chunk = this.chunkCache.get(key);
    if (!chunk) {
      const itIdx = Math.floor(wcol / 30);
      const lc = wcol % 30;
      let c = lc - 1, ox = 24;
      if (c < 0) { c = 0; ox = 0; } else if (c > 27) { c = 27; ox = 48; }
      let r = wrow - 1, oy = 24;
      if (r < 0) { r = 0; oy = 0; } else if (r > 42) { r = 42; oy = 48; }
      this.wm.decode(this.ctx.state, itIdx, 30 * r + c, this.tmpBuf);
      chunk = new Uint8Array(24 * 24);
      for (let rr = 0; rr < 24; rr++) {
        const srcOff = 96 * (oy + rr) + ox;
        chunk.set(this.tmpBuf.subarray(srcOff, srcOff + 24), rr * 24);
      }
      if (this.chunkCache.size > 200) {
        const firstKey = this.chunkCache.keys().next().value;
        if (firstKey !== undefined) this.chunkCache.delete(firstKey);
      }
      this.chunkCache.set(key, chunk);
    }
    return chunk[(wy % 24) * 24 + (gwx % 24)];
  }

  setScene(camX: number, camY: number, ships: CutsceneShip[], moving = false): void {
    this.curCamX = camX;
    this.curCamY = camY;
    this.curShips = ships.map(s => ({ ...s }));
    this.curMoving = moving;
  }

  harborApproach(x: number, y: number): { start: CutsceneShip; end: CutsceneShip } | undefined {
    // Use a clear reach of water beside the actual port, rather than placing a
    // real fleet on the save map or reusing the unrelated prologue chase route.
    let best: { distance: number; start: CutsceneShip; end: CutsceneShip } | undefined;
    for (let d = 0; d < 8; d++) {
      const dx = DIR8_DX[d], dy = DIR8_DY[d];
      const at = (n: number): CutsceneShip => ({ x: x + dx * n, y: y + dy * n, dir: (d + 4) & 7, isHero: true });
      const water = (p: CutsceneShip) => p.y >= 0 && p.y < SEA_WORLD_H && this.getGlobalSeaTile(p.x, p.y) < SeaTile.LAND_MIN;
      let near = 1;
      while (near <= 4 && !water(at(near))) near++;
      if (near > 4) continue;
      let far = near;
      while (far < 14 && water(at(far + 1))) far++;
      const distance = far - near;
      if (distance >= 3 && (!best || distance > best.distance)) best = { distance, start: at(far), end: at(near) };
    }
    return best;
  }

  render(camCenterX: number, camCenterY: number, ships: CutsceneShip[], tSec: number, moving = true): void {
    this.curCamX = camCenterX;
    this.curCamY = camCenterY;
    this.curShips = ships;
    this.curMoving = moving;

    const g = this.g2d;
    const { vw, vh, pw, ph } = syncCutsceneCanvas(this.canvas, g);
    const T = SEA_TILE_PX;
    const art = this.ctx.art;
    const viewColsF = vw / T;
    const viewRowsF = vh / T;
    const maxCamWY = Math.max(0, SEA_WORLD_H - viewRowsF);
    const camWX = (((camCenterX - (viewColsF / 2 - 1)) % SEA_WORLD_W) + SEA_WORLD_W) % SEA_WORLD_W;
    const camWY = Math.max(0, Math.min(maxCamWY, camCenterY - (viewRowsF / 2 - 1)));

    const camPxX = Math.round(camWX * T) % (SEA_WORLD_W * T);
    const camPxY = Math.max(0, Math.min(Math.round(maxCamWY * T), Math.round(camWY * T)));
    const baseWX = Math.floor(camPxX / T);
    const baseWY = Math.floor(camPxY / T);
    const offPxX = camPxX - baseWX * T;
    const offPxY = camPxY - baseWY * T;
    const viewCols = Math.ceil((vw + offPxX) / T);
    const viewRows = Math.ceil((vh + offPxY) / T);

    const animPhase = Math.floor(tSec * 4) & 1;
    const shipScale = 1.28;
    const visibleSprites: StageSprite[] = [];
    let heroScreenX = vw * 0.5;
    let heroScreenY = vh * 0.5;
    let heroMoveDir: [number, number] = [0, 0];

    for (const s of ships) {
      let fx = (s.x - baseWX) % SEA_WORLD_W;
      if (fx < -SEA_WORLD_W / 2) fx += SEA_WORLD_W;
      else if (fx > SEA_WORLD_W / 2) fx -= SEA_WORLD_W;
      const fy = s.y - baseWY;
      if (fx < -2 || fx > viewCols + 1 || fy < -2 || fy > viewRows + 1) continue;
      const sx = Math.round(fx * T) - offPxX;
      const sy = Math.round(fy * T) - offPxY;
      const d = this.shipDirTab[s.dir & 7] ?? 0;
      const idx = (s.isHero ? 0 : 16) + d * 2 + animPhase;
      const sw = Math.round(T * 2 * shipScale);
      const sh = Math.round(T * 2 * shipScale);
      const dx = Math.round(sx + T - sw * 0.5);
      const dy = Math.round(sy + T * 2 - sh * 0.96);
      if (s.isHero) {
        heroScreenX = sx + T;
        heroScreenY = sy + T * 1.3;
        if (moving) {
          const ang = ((s.dir & 7) * Math.PI) / 4;
          heroMoveDir = [Math.sin(ang), -Math.cos(ang)];
        }
      }
      visibleSprites.push({ spriteIdx: idx, xPx: dx, yPx: dy, w: sw, h: sh, sortY: sy + T * 2, isHero: s.isHero });
    }

    if (art) {
      const seaMeta = art.sheet?.("seachip");
      const shipsMeta = art.sheet?.("sea_ships");
      const glCandidate = getSharedStageRenderer();
      const glRenderer = glCandidate && glCandidate.isReady() ? glCandidate : null;
      const albS = resolveGlTex(glRenderer, art, "sea_alb", art.sheetUrl?.("seachip"));
      const nrmS = resolveGlTex(glRenderer, art, "sea_nrm", art.sheetNormalUrl?.("seachip"));
      const matS = resolveGlTex(glRenderer, art, "sea_mat", art.sheetMatUrl?.("seachip"));
      const shipsAlbS = resolveGlTex(glRenderer, art, "sea_chAlb", art.sheetUrl?.("sea_ships"));
      const shipsNrmS = resolveGlTex(glRenderer, art, "sea_chNrm", art.sheetNormalUrl?.("sea_ships"));
      if (glRenderer && seaMeta && shipsMeta && albS.ready && nrmS.ready && matS.ready && shipsAlbS.ready && shipsNrmS.ready) {
        const padW = viewCols + 4;
        const padH = viewRows + 4;
        const seaBuf = new Uint8Array(padW * padH);
        for (let r = 0; r < padH; r++) {
          const wy = baseWY - 2 + r;
          if (wy < 0 || wy >= SEA_WORLD_H) continue;
          const rowOff = r * padW;
          for (let c = 0; c < padW; c++) {
            seaBuf[rowOff + c] = this.getGlobalSeaTile(baseWX - 2 + c, wy);
          }
        }
        const q = getGraphicsQualityProfile();
        const glOut = glRenderer.render({
          vw,
          vh,
          rw: Math.max(1, Math.round(pw * q.stageScale)),
          rh: Math.max(1, Math.round(ph * q.stageScale)),
          mapBytes: seaBuf,
          mapW: padW,
          mapH: padH,
          camPxX: offPxX + 2 * T,
          camPxY: offPxY + 2 * T,
          tilePx: T,
          timeSec: tSec,
          gameTime: 32,
          mode: "day",
          fade: 1.0,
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
          worldOriginPx: [camWX * T, camWY * T],
          stormMix: 0.0,
          heroMoveDir,
          imgUrls: {
            alb: albS.url,
            nrm: nrmS.url,
            mat: matS.url,
            chAlb: shipsAlbS.url,
            chNrm: shipsNrmS.url,
          },
        });
        if (glOut && glRenderer.isReady()) {
          evictUploadedGlImages(art, [albS, nrmS, matS, shipsAlbS, shipsNrmS]);
          g.imageSmoothingEnabled = glOut.width !== pw || glOut.height !== ph;
          g.imageSmoothingQuality = "high";
          g.drawImage(glOut, 0, 0, glOut.width, glOut.height, 0, 0, vw, vh);
          return;
        }
      }
    }
    g.fillStyle = "#082850";
    g.fillRect(0, 0, vw, vh);
    const seaMeta = art?.sheet?.("seachip");
    const seaUrl = art?.sheetUrl?.("seachip");
    const seaImg = seaUrl ? art.getImage(seaUrl) : null;
    g.imageSmoothingEnabled = true;
    if (seaMeta && readyImg(seaImg)) {
      const nw = seaImg!.naturalWidth || seaImg!.width;
      const nh = seaImg!.naturalHeight || seaImg!.height;
      const tw = nw / seaMeta.cols;
      const th = nh / seaMeta.rows;
      for (let r = 0; r < viewRows; r++) {
        const wy = baseWY + r;
        if (wy < 0 || wy >= SEA_WORLD_H) continue;
        const dy = r * T - offPxY;
        for (let c = 0; c < viewCols; c++) {
          const tid = this.getGlobalSeaTile(baseWX + c, wy);
          const col = tid % seaMeta.cols;
          const row = Math.floor(tid / seaMeta.cols);
          g.drawImage(seaImg!, col * tw, row * th, tw, th, c * T - offPxX, dy, T, T);
        }
      }
    } else {
      for (let r = 0; r < viewRows; r++) {
        const wy = baseWY + r;
        const dy = r * T - offPxY;
        for (let c = 0; c < viewCols; c++) {
          const tid = this.getGlobalSeaTile(baseWX + c, wy);
          g.fillStyle = tid >= SeaTile.CHART_LAND_MIN ? "#4f7a44" : "#114985";
          g.fillRect(c * T - offPxX, dy, T, T);
        }
      }
    }

    const shipMeta = art?.sheet?.("sea_ships");
    const shipUrl = art?.sheetUrl?.("sea_ships");
    const shipImg = shipUrl ? art.getImage(shipUrl) : null;
    for (const sp of visibleSprites) {
      if (shipMeta && readyImg(shipImg)) {
        const nw = shipImg!.naturalWidth || shipImg!.width;
        const nh = shipImg!.naturalHeight || shipImg!.height;
        const tw = nw / shipMeta.cols;
        const th = nh / shipMeta.rows;
        const col = sp.spriteIdx % shipMeta.cols;
        const row = Math.floor(sp.spriteIdx / shipMeta.cols);
        g.drawImage(shipImg!, col * tw, row * th, tw, th, sp.xPx, sp.yPx, sp.w, sp.h);
      } else {
        g.fillStyle = sp.isHero ? "#f5d77f" : "#d95b5b";
        g.beginPath();
        g.arc(sp.xPx + sp.w / 2, sp.yPx + sp.h / 2, 12, 0, Math.PI * 2);
        g.fill();
      }
    }
  }

  startIdleWaves(): void {
    if (this.rafId) return;
    const tick = (now: number) => {
      this.render(this.curCamX, this.curCamY, this.curShips, (now - this.startMs) * 0.001, this.curMoving);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stopIdleWaves(): void {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }
}
