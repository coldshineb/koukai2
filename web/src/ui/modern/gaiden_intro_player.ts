// ui/modern/gaiden_intro_player.ts — 外传独立开场视频 (open.webm) 与米兰达/萨尔瓦多全屏实机 HD-2D 序章演出
import type { IntroDialogLine } from "../../game/gaiden_intro.ts";
import type { GameContext } from "../../core/context.ts";
import { hideDomWorldHud } from "../world_hud.ts";
import { isWidePromptInputLocked, lockWidePromptInput } from "../modal_base.ts";
import { loadPortAssets, PortScene } from "../../scenes/port.ts";
import { WorldMap } from "../../decoders/worldmap.ts";
import { renderWidePort } from "../../renderer/world.ts";
import { getSharedHd2dRenderer, type Hd2dSprite } from "../../renderer/hd2d_gl.ts";

const DIR8_DX = [0, 1, 1, 1, 0, -1, -1, -1] as const;
const DIR8_DY = [-1, -1, 0, 1, 1, 1, 0, -1] as const;
const SEA_WORLD_W = 0x870; // 2160
const SEA_WORLD_H = 0x438; // 1080
const SEA_TILE_PX = 32;    // 40×22.5 格 = 1280×720 全屏铺满

export async function playGaidenOpenVideo(ctx: any): Promise<void> {
  const host = document.body;
  const src = `${ctx.ASSETS.replace(/\/+$/, "")}/gaiden/video/open.webm`;

  const prevPaused = Boolean(ctx.bgm?.paused);
  ctx.bgm?.stop?.();

  await new Promise<void>(resolve => {
    let settled = false;
    const wrap = document.createElement("div");
    wrap.className = "uw2-gaiden-video-overlay";
    wrap.style.cssText = [
      "position:fixed",
      "inset:0",
      "z-index:21000",
      "background:#050810",
      "display:flex",
      "align-items:center",
      "justify-content:center",
      "flex-direction:column",
    ].join(";");

    const video = document.createElement("video");
    video.src = src;
    video.autoplay = true;
    video.playsInline = true;
    video.controls = false;
    video.style.cssText = "width:100%;height:100%;max-width:1280px;max-height:720px;object-fit:contain;background:#000;";

    const skipBtn = document.createElement("button");
    skipBtn.type = "button";
    skipBtn.className = "uw2-btn uw2-gaiden-skip-btn";
    skipBtn.textContent = "跳过动画 [Esc]";
    skipBtn.style.cssText = [
      "position:fixed",
      "top:18px",
      "right:22px",
      "z-index:21001",
      "padding:8px 18px",
      "background:rgba(16,22,36,0.85)",
      "color:#f3e2b7",
      "border:1px solid rgba(212,175,95,0.7)",
      "border-radius:8px",
      "font-size:14px",
      "cursor:pointer",
    ].join(";");

    const finish = () => {
      if (settled) return;
      settled = true;
      window.removeEventListener("keydown", onKey, true);
      try {
        video.pause();
        video.removeAttribute("src");
        video.load();
      } catch { /* ignore */ }
      wrap.remove();
      resolve();
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === " " || e.key === "Enter") {
        e.preventDefault();
        e.stopImmediatePropagation();
        finish();
      }
    };

    skipBtn.addEventListener("click", finish);
    video.addEventListener("ended", finish);
    video.addEventListener("error", finish);
    window.addEventListener("keydown", onKey, true);

    wrap.append(video, skipBtn);
    host.appendChild(wrap);
    void video.play().catch(() => {
      video.muted = true;
      void video.play().catch(() => {});
    });
  });

  if (!prevPaused) {
    ctx.bgm?.playSong?.(3);
  }
}

interface CutsceneShip {
  x: number;
  y: number;
  dir: number;
  isHero: boolean;
}

interface CutscenePortActor {
  row: number;
  wx: number;
  wy: number;
  dir: number;   // 0=上, 1=右, 2=下, 3=左
  phase: number; // 0 | 1
  hidden?: boolean;
}

const readyImg = (im: HTMLImageElement | null | undefined): boolean =>
  Boolean(im && im.complete && (im.naturalWidth || im.width) > 0);

class LivePortCutsceneStage {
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
    this.canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;";
    this.g2d = this.canvas.getContext("2d")!;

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
    this.proxy.door = new Uint8Array(24);
    this.proxy.bd78 = new Uint8Array(4);
    this.proxy.tileCache = new Map();
    this.proxy._hideHeroSprite = true;
    this.proxy._rawCutsceneCamera = true;
    this.proxy._extraCutsceneSprites = [];
    this.proxy.loadZa();
    this.proxy.loadPort();

    const mode = gameTime >= 24 && gameTime < 48 ? "day" : gameTime >= 12 && gameTime < 24 ? "dawn" : gameTime >= 48 && gameTime < 60 ? "dusk" : "night";
    const palRawSrc = ctx.palette?.table?.(mode);
    const palRaw = palRawSrc && palRawSrc.length >= 48 ? Uint8Array.from(palRawSrc) : undefined;
    this.fakeScr = {
      viewW: 1280,
      viewH: 720,
      _skipHud: true,
      raw: palRaw,
      atmosphere: { active: true, atSea: false, mode },
    };
  }

  render(): void {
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

class LiveSeaCutsceneStage {
  readonly canvas: HTMLCanvasElement;
  readonly g2d: CanvasRenderingContext2D;
  readonly ctx: any;
  readonly wm: WorldMap | null;
  readonly shipDirTab: readonly number[];
  private chunkCache = new Map<number, Uint8Array>();
  private tmpBuf = new Uint8Array(0x2400);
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
    this.canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;";
    this.g2d = this.canvas.getContext("2d")!;

    const pa = ctx.portAssets;
    this.wm = pa?.worldmap && pa?.sea ? new WorldMap(pa.worldmap, pa.sea) : null;
    this.shipDirTab = pa?.sea?.tab?.shipDir ?? [0, 1, 1, 1, 2, 3, 3, 3];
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
      const water = (p: CutsceneShip) => p.y >= 0 && p.y < SEA_WORLD_H && this.getGlobalSeaTile(p.x, p.y) < 0x34;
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
    const vw = this.canvas.width;
    const vh = this.canvas.height;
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
    const visibleSprites: Hd2dSprite[] = [];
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
      const albSheet = art.getImage(art.sheetUrl?.("seachip"));
      const nrmSheet = art.getImage(art.hdSheetNormalUrl?.("seachip"));
      const matSheet = art.getImage(art.hdSheetMatUrl?.("seachip"));
      const shipsAlb = art.getImage(art.sheetUrl?.("sea_ships"));
      const shipsNrm = art.getImage(art.hdSheetNormalUrl?.("sea_ships"));
      if (seaMeta && shipsMeta && readyImg(albSheet) && readyImg(nrmSheet) && readyImg(matSheet) && readyImg(shipsAlb) && readyImg(shipsNrm)) {
        const glRenderer = getSharedHd2dRenderer();
        if (glRenderer && glRenderer.isReady()) {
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
          const glOut = glRenderer.render({
            vw,
            vh,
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
            albSheet: albSheet!,
            nrmSheet: nrmSheet!,
            matSheet: matSheet!,
            charsAlb: shipsAlb!,
            charsNrm: shipsNrm!,
            sheetCols: seaMeta.cols,
            sheetRows: seaMeta.rows,
            charsCols: shipsMeta.cols,
            charsRows: shipsMeta.rows,
            sprites: visibleSprites,
            sceneKind: "sea",
            worldOriginPx: [camWX * T, camWY * T],
            stormMix: 0.0,
            heroMoveDir,
          });
          if (glOut) {
            g.imageSmoothingEnabled = true;
            g.imageSmoothingQuality = "high";
            g.drawImage(glOut, 0, 0, vw, vh, 0, 0, vw, vh);
            return;
          }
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
          g.fillStyle = tid >= 0x29 ? "#4f7a44" : "#114985";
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

/** SNR2 15/0: Miranda's ship carries the cast to Algiers. This stage is presentational only. */
export async function playGaidenAlgiersVoyage(ctx: GameContext): Promise<void> {
  if (typeof document === "undefined" || typeof window === "undefined" || !ctx.state || !ctx.portAssets?.worldmap || !ctx.portAssets.sea) return;
  const stage = new LiveSeaCutsceneStage(ctx);
  if (!stage.g2d) return;

  const harbor = ctx.state.model.port(4);
  const route = stage.harborApproach(harbor.x, harbor.y);
  if (!route) return;
  const { start, end } = route;

  const wrap = document.createElement("div");
  wrap.className = "uw2-gaiden-intro-overlay";
  wrap.style.cssText = "position:fixed;inset:0;z-index:20000;background:#08101e;overflow:hidden;";
  wrap.setAttribute("role", "dialog");
  wrap.setAttribute("aria-modal", "true");
  wrap.setAttribute("aria-label", "航向阿尔及尔");
  const skip = document.createElement("button");
  skip.type = "button";
  skip.className = "uw2-btn";
  skip.textContent = "跳过过场 [Esc]";
  skip.style.cssText = "position:absolute;top:18px;right:22px;z-index:1;";
  wrap.append(stage.canvas, skip);

  const previousFocus = document.activeElement as HTMLElement | null;
  const releaseInput = isWidePromptInputLocked() ? undefined : lockWidePromptInput();
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const duration = reducedMotion ? 700 : 2500;
  const art = ctx.art;
  try {
    // Request the same atlases as the intro player. The canvas stage can use
    // its existing 2D fallback while assets are loading or WebGL is unavailable.
    void art?.preloadUrls([
      art.sheetUrl("seachip"), art.hdSheetNormalUrl("seachip"), art.hdSheetMatUrl("seachip"),
      art.sheetUrl("sea_ships"), art.hdSheetNormalUrl("sea_ships"),
    ]).catch(() => {});
    document.body.appendChild(wrap);
    skip.focus({ preventScroll: true });

    await new Promise<void>(resolve => {
      const t0 = performance.now();
      let raf = 0;
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        cancelAnimationFrame(raf);
        clearTimeout(timeout);
        window.removeEventListener("keydown", onKey, true);
        skip.removeEventListener("click", finish);
        resolve();
      };
      const onKey = (e: KeyboardEvent) => {
        if (e.ctrlKey || e.altKey || e.metaKey) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat && (e.key === "Escape" || e.key === "Enter" || e.key === " ")) finish();
      };
      const timeout = setTimeout(finish, duration + 500);
      window.addEventListener("keydown", onKey, true);
      skip.addEventListener("click", finish);

      const tick = (now: number) => {
        const elapsed = Math.max(0, now - t0);
        const p = reducedMotion ? 1 : Math.min(1, elapsed / duration);
        const ship = { ...end, x: start.x + (end.x - start.x) * p, y: start.y + (end.y - start.y) * p };
        try {
          stage.render(ship.x, ship.y, [ship], reducedMotion ? 0 : elapsed * 0.001, !reducedMotion && p < 1);
          if (!reducedMotion) {
            const g = stage.g2d;
            const fade = Math.min(1, Math.max(0, 1 - elapsed / 180, 1 - (duration - elapsed) / 220));
            g.save();
            g.globalAlpha = fade;
            g.fillStyle = "#08101e";
            g.fillRect(0, 0, stage.canvas.width, stage.canvas.height);
            g.restore();
          }
        } catch {
          // A presentation error must not interrupt the chapter.
          finish();
          return;
        }
        if (elapsed >= duration) finish();
        else raf = requestAnimationFrame(tick);
      };
      tick(t0);
    });
  } finally {
    wrap.remove();
    releaseInput?.();
    if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
  }
}

export async function runGaidenHeroIntro(ctx: any, heroId: number): Promise<void> {
  const introData = ctx.gaidenAssets?.introData;
  if (!introData) return;

  hideDomWorldHud();
  if (!ctx.portAssets) {
    try {
      ctx.portAssets = await loadPortAssets(ctx);
    } catch { /* ignore */ }
  }

  if (ctx.art?.preloadUrls) {
    const styleIdx = heroId === 1 ? 2 : 0;
    const urls: (string | null | undefined)[] = [
      ctx.art.sheetUrl?.("seachip"),
      ctx.art.hdSheetNormalUrl?.("seachip"),
      ctx.art.hdSheetMatUrl?.("seachip"),
      ctx.art.sheetUrl?.("sea_ships"),
      ctx.art.hdSheetNormalUrl?.("sea_ships"),
      ctx.art.sheetUrl?.("chars"),
      ctx.art.hdSheetNormalUrl?.("chars"),
      ctx.art.hdGroundAtlasUrl?.(),
      ctx.art.hdGroundNormalUrl?.(),
      ctx.art.hdDoorArrowsUrl?.(),
      ctx.art.hdDoorArrowsNormalUrl?.(),
      ctx.art.hdBuildingUrl?.(styleIdx),
      ctx.art.hdBuildingNormalUrl?.(styleIdx),
      ctx.art.hdBuildingMatUrl?.(styleIdx),
    ];
    try {
      await ctx.art.preloadUrls(urls);
    } catch { /* ignore */ }
  }

  // 确保热那亚(8)与阿尔及尔(4)在海面上以已发现港口绘制
  try {
    ctx.state.model.port(8).region |= 0x10;
    ctx.state.model.port(4).region |= 0x10;
  } catch { /* ignore */ }

  const host = document.body;
  let skipped = false;
  let cancelWait: (() => void) | null = null;
  let activePortStage: LivePortCutsceneStage | null = null;
  let activeSeaStage: LiveSeaCutsceneStage | null = null;

  const stopActiveStages = () => {
    activePortStage?.stopLoop();
    activePortStage = null;
    activeSeaStage?.stopIdleWaves();
    activeSeaStage = null;
  };

  const root = document.createElement("div");
  root.className = "uw2-gaiden-intro-overlay";
  root.style.cssText = [
    "position:fixed",
    "inset:0",
    "z-index:20000",
    "background:#08101e",
    "display:flex",
    "align-items:center",
    "justify-content:center",
    "overflow:hidden",
  ].join(";");

  const bgLayer = document.createElement("div");
  bgLayer.style.cssText = "position:absolute;inset:0;overflow:hidden;";

  const veilLayer = document.createElement("div");
  veilLayer.style.cssText = [
    "position:absolute",
    "inset:0",
    "z-index:10",
    "pointer-events:none",
    "background:radial-gradient(ellipse at center, rgba(6,12,24,0.06) 45%, rgba(4,8,18,0.48) 100%)",
    "transition:background 300ms ease",
  ].join(";");

  const titleBanner = document.createElement("div");
  titleBanner.style.cssText = [
    "position:relative",
    "z-index:20",
    "text-align:center",
    "color:#f8e8c0",
    "font-size:32px",
    "font-weight:700",
    "line-height:1.65",
    "letter-spacing:4px",
    "padding:26px 46px",
    "border-radius:14px",
    "background:rgba(8,15,28,0.72)",
    "border:1px solid rgba(212,175,95,0.45)",
    "box-shadow:0 18px 50px rgba(0,0,0,0.6)",
    "text-shadow:0 3px 14px rgba(0,0,0,0.9)",
    "white-space:pre-line",
    "display:none",
  ].join(";");

  const dialogCard = document.createElement("div");
  dialogCard.className = "uw2-card uw2-scenario-card";
  dialogCard.style.cssText = [
    "position:absolute",
    "left:50%",
    "bottom:28px",
    "transform:translateX(-50%)",
    "width:min(92vw,clamp(720px,50vw,1280px))",
    "z-index:30",
    "display:none",
  ].join(";");

  const portraitImg = document.createElement("img");
  portraitImg.className = "uw2-portrait-canvas";
  portraitImg.alt = "";
  portraitImg.style.display = "none";

  const dialogBody = document.createElement("div");
  dialogBody.className = "uw2-scenario-body";
  const speakerEl = document.createElement("div");
  speakerEl.className = "uw2-dialog-speaker";
  const textEl = document.createElement("div");
  textEl.className = "uw2-dialog-text";
  const nextEl = document.createElement("div");
  nextEl.className = "uw2-dialog-next";
  nextEl.textContent = "▼";
  dialogBody.append(speakerEl, textEl);
  dialogCard.append(portraitImg, dialogBody, nextEl);

  const skipBtn = document.createElement("button");
  skipBtn.type = "button";
  skipBtn.className = "uw2-btn uw2-gaiden-intro-skip";
  skipBtn.textContent = "跳过序章 [Esc]";
  skipBtn.style.cssText = [
    "position:fixed",
    "top:18px",
    "right:22px",
    "z-index:20001",
    "padding:8px 18px",
    "background:rgba(16,22,36,0.86)",
    "color:#f3e2b7",
    "border:1px solid rgba(212,175,95,0.7)",
    "border-radius:8px",
    "font-size:14px",
    "cursor:pointer",
  ].join(";");

  const triggerSkip = () => {
    skipped = true;
    cancelWait?.();
  };
  skipBtn.addEventListener("click", triggerSkip);

  const onGlobalKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopImmediatePropagation();
      triggerSkip();
    }
  };
  window.addEventListener("keydown", onGlobalKey, true);

  root.append(bgLayer, veilLayer, titleBanner, dialogCard, skipBtn);
  host.appendChild(root);

  const waitAdvance = () => new Promise<void>(resolve => {
    if (skipped) { resolve(); return; }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      cancelWait = null;
      window.removeEventListener("keydown", onKey, true);
      root.removeEventListener("click", onClick);
      root.removeEventListener("contextmenu", onRightClick);
      resolve();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        e.stopImmediatePropagation();
        finish();
      }
    };
    const onClick = (e: MouseEvent) => {
      if (e.target === skipBtn) return;
      finish();
    };
    const onRightClick = (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      finish();
    };
    cancelWait = finish;
    window.addEventListener("keydown", onKey, true);
    root.addEventListener("click", onClick);
    root.addEventListener("contextmenu", onRightClick);
  });

  const waitCardOrClick = (ms: number) => new Promise<void>(resolve => {
    if (skipped) { resolve(); return; }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      cancelWait = null;
      window.removeEventListener("keydown", onKey, true);
      root.removeEventListener("click", onClick);
      root.removeEventListener("contextmenu", onRightClick);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        e.stopImmediatePropagation();
        finish();
      }
    };
    const onClick = (e: MouseEvent) => {
      if (e.target === skipBtn) return;
      finish();
    };
    const onRightClick = (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      finish();
    };
    cancelWait = finish;
    window.addEventListener("keydown", onKey, true);
    root.addEventListener("click", onClick);
    root.addEventListener("contextmenu", onRightClick);
  });

  const showTitleCard = async (lines: string | string[], ms = 2200) => {
    if (skipped) return;
    dialogCard.style.display = "none";
    veilLayer.style.background = "rgba(6,12,24,0.48)";
    titleBanner.textContent = Array.isArray(lines) ? lines.join("\n") : lines;
    titleBanner.style.display = "block";
    await waitCardOrClick(ms);
    titleBanner.style.display = "none";
    veilLayer.style.background = "radial-gradient(ellipse at center, rgba(6,12,24,0.06) 45%, rgba(4,8,18,0.48) 100%)";
  };

  const mountPortStage = (portId: number, camX: number, camY: number, gameTime = 32): LivePortCutsceneStage => {
    stopActiveStages();
    bgLayer.innerHTML = "";
    const stage = new LivePortCutsceneStage(ctx, portId, gameTime);
    stage.camX = camX;
    stage.camY = camY;
    bgLayer.appendChild(stage.canvas);
    stage.render();
    stage.startLoop();
    activePortStage = stage;
    return stage;
  };

  const mountSeaStage = (camX: number, camY: number, ships: CutsceneShip[]): LiveSeaCutsceneStage => {
    stopActiveStages();
    bgLayer.innerHTML = "";
    const stage = new LiveSeaCutsceneStage(ctx);
    bgLayer.appendChild(stage.canvas);
    stage.setScene(camX, camY, ships, false);
    stage.render(camX, camY, ships, 0, false);
    stage.startIdleWaves();
    activeSeaStage = stage;
    return stage;
  };

  const walkPortActors = async (
    stage: LivePortCutsceneStage,
    moves: Array<{ actor: CutscenePortActor; path: Array<[number, number]>; speedTilesPerSec?: number }>,
    followActor?: CutscenePortActor,
    camEndOffset?: readonly [number, number],
  ) => {
    if (skipped) return;
    const tracks = moves.map(m => {
      const pts: Array<[number, number]> = [[m.actor.wx, m.actor.wy], ...m.path];
      let totalDist = 0;
      const segs: Array<{ x0: number; y0: number; x1: number; y1: number; d: number; dir: number }> = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const dx = pts[i + 1][0] - pts[i][0];
        const dy = pts[i + 1][1] - pts[i][1];
        const d = Math.hypot(dx, dy);
        if (d < 1e-4) continue;
        const dir = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 1 : 3) : dy >= 0 ? 2 : 0;
        segs.push({ x0: pts[i][0], y0: pts[i][1], x1: pts[i + 1][0], y1: pts[i + 1][1], d, dir });
        totalDist += d;
      }
      const speed = m.speedTilesPerSec ?? 9.5;
      return { actor: m.actor, segs, totalDist, durMs: Math.max(150, (totalDist / speed) * 1000) };
    });
    const maxDur = Math.max(...tracks.map(t => t.durMs), 150);
    const startCamOffX = followActor ? stage.camX - followActor.wx : 0;
    const startCamOffY = followActor ? stage.camY - followActor.wy : 0;
    const endCamOffX = camEndOffset ? camEndOffset[0] : startCamOffX;
    const endCamOffY = camEndOffset ? camEndOffset[1] : startCamOffY;

    await new Promise<void>(resolve => {
      let rafId = 0;
      const t0 = performance.now();
      const finish = () => {
        if (rafId) cancelAnimationFrame(rafId);
        cancelWait = null;
        for (const tr of tracks) {
          const last = tr.segs[tr.segs.length - 1];
          if (last) {
            tr.actor.wx = last.x1;
            tr.actor.wy = last.y1;
            tr.actor.dir = last.dir;
            tr.actor.phase = 0;
          }
        }
        if (followActor) {
          stage.camX = followActor.wx + endCamOffX;
          stage.camY = followActor.wy + endCamOffY;
        }
        resolve();
      };
      cancelWait = finish;

      const tick = (now: number) => {
        if (skipped) { finish(); return; }
        const elapsed = now - t0;
        for (const tr of tracks) {
          const p = Math.min(1, elapsed / tr.durMs);
          let rem = p * tr.totalDist;
          for (const seg of tr.segs) {
            if (rem <= seg.d || seg === tr.segs[tr.segs.length - 1]) {
              const f = seg.d > 0 ? Math.min(1, rem / seg.d) : 1;
              tr.actor.wx = seg.x0 + (seg.x1 - seg.x0) * f;
              tr.actor.wy = seg.y0 + (seg.y1 - seg.y0) * f;
              tr.actor.dir = seg.dir;
              tr.actor.phase = p < 1 ? (Math.floor(elapsed / 120) & 1) : 0;
              break;
            }
            rem -= seg.d;
          }
        }
        if (followActor) {
          const cp = Math.min(1, elapsed / maxDur);
          const s = cp * cp * (3 - 2 * cp);
          stage.camX = followActor.wx + startCamOffX + (endCamOffX - startCamOffX) * s;
          stage.camY = followActor.wy + startCamOffY + (endCamOffY - startCamOffY) * s;
        }
        if (elapsed >= maxDur) { finish(); return; }
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    });
  };

  const playDialogList = async (list: IntroDialogLine[]) => {
    for (const line of list) {
      if (skipped) return;
      dialogCard.style.display = "flex";
      const spName = (line.speaker || "").trim();
      speakerEl.textContent = spName;
      speakerEl.style.display = spName ? "" : "none";
      textEl.textContent = line.text || "";
      if (line.portrait >= 0 && ctx.art?.portraitUrl) {
        const u = ctx.art.portraitUrl(line.portrait);
        if (u) {
          portraitImg.src = u;
          portraitImg.style.display = "block";
        } else {
          portraitImg.style.display = "none";
        }
      } else {
        portraitImg.style.display = "none";
      }
      await waitAdvance();
    }
    dialogCard.style.display = "none";
  };

  const playSeaLeg = async (
    stage: LiveSeaCutsceneStage,
    ship: CutsceneShip,
    leg: ReadonlyArray<readonly [number, number]>,
    chaseTarget?: { ship: CutsceneShip; startLead: number; endLead: number },
    stepMs = 26,
  ) => {
    if (skipped) return;
    stage.stopIdleWaves();
    const flatDirs: number[] = [];
    for (const [d, cnt] of leg) {
      for (let i = 0; i < cnt; i++) flatDirs.push(d & 7);
    }
    const totalMs = Math.max(500, flatDirs.length * stepMs);
    const xs = new Float32Array(flatDirs.length + 1);
    const ys = new Float32Array(flatDirs.length + 1);
    xs[0] = ship.x;
    ys[0] = ship.y;
    for (let i = 0; i < flatDirs.length; i++) {
      xs[i + 1] = xs[i] + DIR8_DX[flatDirs[i]] / 8;
      ys[i + 1] = ys[i] + DIR8_DY[flatDirs[i]] / 8;
    }

    const updateTargetAhead = (frac: number) => {
      if (!chaseTarget) return;
      const leadSteps = Math.round((chaseTarget.startLead * (1 - frac) + chaseTarget.endLead * frac) * 8);
      const tIdx = Math.min(flatDirs.length, Math.floor(frac * flatDirs.length) + leadSteps);
      const baseX = xs[tIdx];
      const baseY = ys[tIdx];
      const extra = Math.max(0, Math.floor(frac * flatDirs.length) + leadSteps - flatDirs.length) / 8;
      const lastD = flatDirs[Math.max(0, flatDirs.length - 1)] ?? 0;
      chaseTarget.ship.x = baseX + DIR8_DX[lastD] * extra;
      chaseTarget.ship.y = baseY + DIR8_DY[lastD] * extra;
      chaseTarget.ship.dir = flatDirs[Math.min(flatDirs.length - 1, tIdx)] ?? lastD;
    };

    await new Promise<void>(resolve => {
      let rafId = 0;
      const t0 = performance.now();
      const finish = () => {
        if (rafId) cancelAnimationFrame(rafId);
        cancelWait = null;
        ship.x = xs[flatDirs.length];
        ship.y = ys[flatDirs.length];
        if (flatDirs.length) ship.dir = flatDirs[flatDirs.length - 1];
        updateTargetAhead(1);
        const finalShips = chaseTarget ? [ship, chaseTarget.ship] : [ship];
        stage.setScene(ship.x, ship.y, finalShips, false);
        stage.render(ship.x, ship.y, finalShips, (performance.now() - t0) * 0.001, false);
        stage.startIdleWaves();
        resolve();
      };
      cancelWait = finish;

      const tick = (now: number) => {
        if (skipped) { finish(); return; }
        const elapsed = now - t0;
        const frac = Math.min(1, elapsed / totalMs);
        const fIdx = frac * flatDirs.length;
        const lo = Math.min(flatDirs.length, Math.floor(fIdx));
        const hi = Math.min(flatDirs.length, lo + 1);
        const sub = fIdx - lo;
        ship.x = xs[lo] + (xs[hi] - xs[lo]) * sub;
        ship.y = ys[lo] + (ys[hi] - ys[lo]) * sub;
        if (lo < flatDirs.length) ship.dir = flatDirs[lo];

        updateTargetAhead(frac);
        const ships: CutsceneShip[] = chaseTarget ? [ship, chaseTarget.ship] : [ship];
        stage.render(ship.x, ship.y, ships, elapsed * 0.001, true);
        if (frac >= 1) { finish(); return; }
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    });
  };

  try {
    const isHdPort = true;
    if (heroId === 0 && introData.miranda) {
      const md = introData.miranda;
      const act1Lines: IntroDialogLine[] = md.act1Dialog ?? [];

      // 第一幕：1522 热那亚街道（银行 51,52 / 66,42 -> 贝尔蒂家 69,41 / 90,59）
      ctx.bgm?.playGaidenSong?.(1);
      const bankCam = isHdPort ? [51, 53] : [66, 43];
      const genoaStage = mountPortStage(8, bankCam[0], bankCam[1], 32);
      const pietro: CutscenePortActor = isHdPort
        ? { row: 4, wx: 51, wy: 53, dir: 2, phase: 0 }
        : { row: 4, wx: 66, wy: 43, dir: 2, phase: 0 };
      const creditor: CutscenePortActor = isHdPort
        ? { row: 7, wx: 44, wy: 54, dir: 1, phase: 0, hidden: true }
        : { row: 7, wx: 58, wy: 44, dir: 1, phase: 0, hidden: true };
      const miranda: CutscenePortActor = isHdPort
        ? { row: 0, wx: 69, wy: 42, dir: 2, phase: 0 }
        : { row: 0, wx: 90, wy: 60, dir: 2, phase: 0 };
      genoaStage.actors = [pietro, creditor, miranda];

      await showTitleCard([md.act1Title, "", ...(md.act1Prologue ?? [])], 2600);

      if (!skipped && act1Lines.length >= 3) {
        await playDialogList(act1Lines.slice(0, 1));
        creditor.hidden = false;
        await walkPortActors(genoaStage, [
          { actor: creditor, path: [isHdPort ? [49, 54] : [64, 44]], speedTilesPerSec: 11 },
        ]);
        await playDialogList(act1Lines.slice(1, 3));
        await walkPortActors(
          genoaStage,
          isHdPort
            ? [
                { actor: pietro, path: [[51, 54], [69, 54], [69, 43]], speedTilesPerSec: 12 },
                { actor: creditor, path: [[67, 54], [67, 44]], speedTilesPerSec: 11.2 },
              ]
            : [
                { actor: pietro, path: [[80, 43], [80, 60], [90, 61]], speedTilesPerSec: 14 },
                { actor: creditor, path: [[78, 44], [78, 61], [87, 61]], speedTilesPerSec: 13.6 },
              ],
          pietro,
          isHdPort ? [-1, -2] : [-2, -2],
        );
        pietro.dir = 0;
        miranda.dir = 2;
        creditor.dir = 1;
        await playDialogList(act1Lines.slice(3));
      } else if (!skipped) {
        await playDialogList(act1Lines);
      }

      // 第二幕：热那亚海域入港
      if (!skipped) {
        const ship: CutsceneShip = {
          x: md.seaStart?.x ?? 200,
          y: md.seaStart?.y ?? 350,
          dir: md.seaStart?.dir ?? 2,
          isHero: true,
        };
        const seaStage = mountSeaStage(ship.x, ship.y, [ship]);
        await showTitleCard(md.act2Title ?? ["3年后", "热那亚海上"], 1800);
        await playSeaLeg(seaStage, ship, md.leg1 ?? [], undefined, 24);
        if (!skipped) {
          await playDialogList(md.midSeaDialog ?? []);
        }
        await playSeaLeg(seaStage, ship, md.leg2 ?? [], undefined, 24);
      }

      // 第三幕：热那亚码头
      if (!skipped) {
        const act3Lines: IntroDialogLine[] = md.act3Dialog ?? [];
        const dockStage = isHdPort
          ? mountPortStage(8, 46, 63, 34)
          : mountPortStage(8, 36, 68, 34);
        const furio: CutscenePortActor = isHdPort
          ? { row: 5, wx: 45, wy: 64, dir: 1, phase: 0 }
          : { row: 5, wx: 34, wy: 69, dir: 1, phase: 0 };
        const merchant: CutscenePortActor = isHdPort
          ? { row: 7, wx: 48, wy: 64, dir: 3, phase: 0 }
          : { row: 7, wx: 37, wy: 69, dir: 3, phase: 0 };
        const mirandaDock: CutscenePortActor = isHdPort
          ? { row: 0, wx: 46, wy: 65, dir: 0, phase: 0 }
          : { row: 0, wx: 35, wy: 70, dir: 0, phase: 0 };
        dockStage.actors = [furio, merchant, mirandaDock];
        await showTitleCard(md.act3Title ?? "热那亚港", 1200);
        if (act3Lines.length >= 7) {
          await playDialogList(act3Lines.slice(0, 7));
          await walkPortActors(dockStage, [
            {
              actor: mirandaDock,
              path: isHdPort ? [[53, 65], [53, 55]] : [[30, 70], [30, 63]],
              speedTilesPerSec: 12,
            },
          ]);
          mirandaDock.hidden = true;
          await playDialogList(act3Lines.slice(7));
        } else {
          await playDialogList(act3Lines);
        }
      }
    } else if (heroId === 1 && introData.salvador) {
      const sd = introData.salvador;
      // 第一幕：阿尔及尔夜港（总部广场 48,84 / 78,82）
      ctx.bgm?.playGaidenSong?.(13);
      const algiersNight = isHdPort
        ? mountPortStage(4, 48, 84, 4)
        : mountPortStage(4, 78, 80, 4);
      const esmeralda: CutscenePortActor = isHdPort
        ? { row: 6, wx: 47, wy: 83, dir: 2, phase: 0 }
        : { row: 6, wx: 77, wy: 82, dir: 2, phase: 0 };
      const jose: CutscenePortActor = isHdPort
        ? { row: 5, wx: 49, wy: 83, dir: 3, phase: 0 }
        : { row: 5, wx: 79, wy: 82, dir: 3, phase: 0 };
      const aydin: CutscenePortActor = isHdPort
        ? { row: 2, wx: 40, wy: 84, dir: 1, phase: 0, hidden: true }
        : { row: 2, wx: 70, wy: 82, dir: 1, phase: 0, hidden: true };
      const hilton: CutscenePortActor = isHdPort
        ? { row: 7, wx: 39, wy: 84, dir: 1, phase: 0, hidden: true }
        : { row: 7, wx: 69, wy: 82, dir: 1, phase: 0, hidden: true };
      algiersNight.actors = [esmeralda, jose, aydin, hilton];

      const s1Lines: IntroDialogLine[] = sd.act1Dialog ?? [];
      if (s1Lines.length >= 6) {
        await playDialogList(s1Lines.slice(0, 3));
        await walkPortActors(algiersNight, [
          { actor: jose, path: isHdPort ? [[49, 84], [43, 84]] : [[72, 82]], speedTilesPerSec: 8 },
        ]);
        jose.hidden = true;
        await playDialogList(s1Lines.slice(3, 5));
        aydin.hidden = false;
        hilton.hidden = false;
        await walkPortActors(algiersNight, [
          { actor: aydin, path: [isHdPort ? [45, 84] : [75, 82]], speedTilesPerSec: 9 },
          { actor: hilton, path: [isHdPort ? [44, 84] : [74, 82]], speedTilesPerSec: 8 },
        ]);
        await playDialogList(s1Lines.slice(5));
      } else {
        await playDialogList(s1Lines);
      }

      // 第二幕：1525 地中海双船追击
      if (!skipped) {
        ctx.bgm?.playGaidenSong?.(sd.seaBgm ?? 2);
        const playerShip: CutsceneShip = {
          x: sd.playerStart?.x ?? 200,
          y: sd.playerStart?.y ?? 374,
          dir: sd.playerStart?.dir ?? 0,
          isHero: true,
        };
        const targetShip: CutsceneShip = {
          x: playerShip.x,
          y: playerShip.y - 4.5,
          dir: 0,
          isHero: false,
        };
        const seaStage = mountSeaStage(playerShip.x, playerShip.y, [playerShip, targetShip]);
        await showTitleCard(sd.act2Title ?? "1525年  地中海", 1800);
        await playSeaLeg(
          seaStage,
          playerShip,
          sd.chasePath ?? [],
          { ship: targetShip, startLead: 4.5, endLead: 1.1 },
          20,
        );
        if (!skipped) {
          await playDialogList(sd.boardDialog ?? []);
        }
        if (!skipped) {
          await showTitleCard("甲板白刃战 · 萨尔瓦多获胜！", 1200);
          await playDialogList(sd.postDuelDialog ?? []);
          await playDialogList(sd.yorkDialog ?? []);
        }
      }
    }
  } finally {
    stopActiveStages();
    window.removeEventListener("keydown", onGlobalKey, true);
    root.remove();
  }
}
