// renderer/world/sea.ts — 海上宽屏渲染与舰队平滑插值
import { NAVIGATION_STEPS } from "../../data/sea_rules.ts";
import { FleetFlag, GameConst, SeaFlag2, Weather, PortRegion, DiscoveryFlag, ShipFlag } from "../../model/flags.ts";
import { WorldConst, fleetByRef, fleetShipSlot, getSeaEnv } from "../../model/world_helpers.ts";
import { VIEW_W, VIEW_H } from "../../platform/view.ts";
import { getGraphicsQualityProfile } from "../../platform/graphics_quality.ts";
import type { Screen } from "../screen.ts";
import type { FleetView, WorldModel } from "../../model/schema_views.ts";
import type { SeaScene } from "../../scenes/sea.ts";
import { getSharedStageRenderer } from "../stage_gl.ts";
import type { StageSprite } from "../stage_gl/types.ts";
import { seaChunkWmRefBox, seaChunkCache, seaChunkTmpBox, seaVisBiasSceneBox, seaVisClampBias, seaChunkDiscSigBox, seaBufKeyBox, seaBufCacheBox, lastSeaReadyBox, seaWaitStartMsBox, drawFloatingHud, getWideStageCtx, wideStageCanvasBox } from "./stage.ts";
import { wrapMod, clamp, wrapSignedDelta, nowMs, TILE, resolveGlTex, portModeFromTime, calcFadeFactor, evictUploadedGlImages, drawSheetTileDirect, applyAtmosphereTint } from "./tiles.ts";
import { SEA_WORLD_W, SEA_WORLD_H, SEA_BUF_SIZE, SeaTile, SEA_CELL, SEA_CELL_COLS, SEA_PAGE_COLS, SEA_BUF_W, SEA_BUF_MAX_COL, SEA_BUF_MAX_ROW } from "../../data/sea_map.ts";

const curDriftBox = { x: 0, y: 0, vx: 0, vy: 0, lastMs: 0 };

function evalSmoothOceanCurrent(m: WorldModel, tNow: number, paused: boolean): { cur: [number, number]; drift: [number, number] } {
  const { curDir, curStr } = getSeaEnv(m);
  const mag = curStr > 0 && curDir < 8 ? Math.min(1, curStr / 5) : 0;
  const ang = ((curDir & 7) * Math.PI) / 4;
  const tvx = Math.sin(ang) * mag;
  const tvy = -Math.cos(ang) * mag;
  const dt = curDriftBox.lastMs > 0 ? Math.min(0.1, Math.max(0, (tNow - curDriftBox.lastMs) * 0.001)) : 0;
  curDriftBox.lastMs = tNow;
  if (!paused && dt > 0) {
    const a = Math.min(1, dt * 1.6);
    curDriftBox.vx += (tvx - curDriftBox.vx) * a;
    curDriftBox.vy += (tvy - curDriftBox.vy) * a;
    curDriftBox.x = (curDriftBox.x + curDriftBox.vx * dt * 42) % 69120;
    curDriftBox.y = (curDriftBox.y + curDriftBox.vy * dt * 42) % 69120;
  }
  return { cur: [curDriftBox.vx, curDriftBox.vy], drift: [curDriftBox.x, curDriftBox.y] };
}

function calcSeaDiscoverySig(m: WorldModel): number {
  let sig = 0;
  for (let p = 0; p < WorldConst.TOTAL_PORTS; p++) {
    if (m.port(p).region & PortRegion.DISCOVERED) sig++;
  }
  for (let d = 0; d < WorldConst.TOTAL_DISCOVERIES; d++) {
    if (m.discovery(d).flags & DiscoveryFlag.SEEN_AT_SEA) sig += 256;
  }
  return sig;
}

function getGlobalSeaTile(seaScene: SeaScene, wx: number, wy: number): number {
  if (wy < 0 || wy >= SEA_WORLD_H) return 0;
  const gwx = ((wx % SEA_WORLD_W) + SEA_WORLD_W) % SEA_WORLD_W;
  const wcol = Math.floor(gwx / SEA_CELL);
  const wrow = Math.floor(wy / SEA_CELL);
  const wm = seaScene.wm;
  if (!wm?.decode) return 0;
  if (seaChunkWmRefBox.v !== wm) {
    seaChunkCache.clear();
    seaChunkWmRefBox.v = wm;
  }
  const key = wrow * SEA_CELL_COLS + wcol;
  let chunk = seaChunkCache.get(key);
  if (!chunk) {
    seaChunkTmpBox.v ??= new Uint8Array(SEA_BUF_SIZE);
    const itIdx = Math.floor(wcol / SEA_PAGE_COLS);
    const lc = wcol % SEA_PAGE_COLS;
    let c = lc - 1, ox = SEA_CELL;
    if (c < 0) { c = 0; ox = 0; } else if (c > SEA_BUF_MAX_COL) { c = SEA_BUF_MAX_COL; ox = 2 * SEA_CELL; }
    let r = wrow - 1, oy = SEA_CELL;
    if (r < 0) { r = 0; oy = 0; } else if (r > SEA_BUF_MAX_ROW) { r = SEA_BUF_MAX_ROW; oy = 2 * SEA_CELL; }
    wm.decode(seaScene.st, itIdx, SEA_PAGE_COLS * r + c, seaChunkTmpBox.v);
    chunk = new Uint8Array(SEA_CELL * SEA_CELL);
    for (let rr = 0; rr < SEA_CELL; rr++) {
      const srcOff = SEA_BUF_W * (oy + rr) + ox;
      chunk.set(seaChunkTmpBox.v.subarray(srcOff, srcOff + SEA_CELL), rr * SEA_CELL);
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
    return getGlobalSeaTile(seaScene, wx, wy) >= SeaTile.LAND_MIN;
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
  const subX = clamp(fl.subX / 60, -0.99, 0.99);
  const subY = clamp(fl.subY / 60, -0.99, 0.99);
  const bx = Math.trunc(seaScene.wx(fl.ref));
  const by = Math.trunc(seaScene.wy(fl.ref));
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
  const rawPrev = interp?.rawPrev?.get(fl.ref) as [number, number] | undefined;
  const rawCurr = interp?.rawCurr?.get(fl.ref) as [number, number] | undefined;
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
  const prev = interp?.prev?.get(fl.ref) as [number, number] | undefined;
  const curr = interp?.curr?.get(fl.ref) as [number, number] | undefined;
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
  if (seaVisBiasSceneBox.v !== seaScene) {
    seaVisClampBias.clear();
    seaVisBiasSceneBox.v = seaScene;
  }
  const { pos: rawPos, steppedOk, stepDist } = evalSeaFleetRawInterp(seaScene, fl, alpha);
  const [tgtX, tgtY] = clampVisualSeaFootprint(seaScene, rawPos[0], rawPos[1]);
  const prevBias = seaVisClampBias.get(fl.ref);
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
  seaVisClampBias.set(fl.ref, {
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
  if (discSig !== seaChunkDiscSigBox.v) {
    seaChunkCache.clear();
    seaChunkDiscSigBox.v = discSig;
    seaBufKeyBox.v = "";
  }

  const WORLD_W = SEA_WORLD_W;
  const F = seaScene.fleet;
  const heroFl = fleetByRef(m, F);

  const sys = seaScene.c?.sys;
  const tNow = sys?._frameDriverActive && typeof sys.lastFrameMs === "number" ? sys.lastFrameMs : nowMs();
  const paused = (seaScene.c?.sys?.timeScale ?? 1) === 0;
  const heroStopped = paused || !!(m.globals.seaFlags2 & SeaFlag2.STOPPED) || heroFl.dir === 8;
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
    worldViewX: seaScene.worldViewX,
    worldViewY: seaScene.worldViewY,
    worldW: WORLD_W,
    worldH: SEA_WORLD_H,
    viewCols,
    viewRows,
  };

  const w = m.globals.weather & Weather.KIND_MASK;
  const Tdir = NAVIGATION_STEPS;
  const heroId = m.globals.hero;

  const visibleSprites: StageSprite[] = [];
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
    let spriteOffset: number;
    if (isHero) {
      let i = 0;
      while (i < GameConst.FLEET_SHIPS && m.crewSlot(i).captain !== heroId) i++;
      const shipId = fleetShipSlot(fl, i).ship;
      spriteOffset = (m.ship(shipId).flags & ShipFlag.LARGE) << 8;
      heroScreenX = sx + TILE;
      heroScreenY = sy + TILE * 1.3;
    } else {
      const shipId = fleetShipSlot(fl, 0).ship;
      spriteOffset = ((m.ship(shipId).flags & ShipFlag.LARGE) << 8) + 0x2000;
    }
    const d = Tdir[fl.dir & 7].spriteDirection + 16;
    const sailPhase = Math.floor(tNow / 240);
    const animBit = isHero
      ? (heroStopped ? 0 : (sailPhase & 1))
      : (paused ? 0 : ((sailPhase + k) & 1));
    spriteOffset = isHero
      ? spriteOffset + ((d * 2 + animBit) << 9)
      : spriteOffset + (d << 10) + (animBit << 9);
    const idx = (spriteOffset - 0x4000) >> 9;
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
      if (seaScene.landAt(seaScene.wx(fl.ref), seaScene.wy(fl.ref))) continue;
      pushFleetSprite(fl, k, fl.ref === F);
    }
  } else {
    pushFleetSprite(heroFl, 0, true);
  }

  // 优先走 WebGL2 全球实时洋面波光/大陆架浅水/山脉浮雕光影管线
  const glCandidate = getSharedStageRenderer();
  const glLive = glCandidate && glCandidate.isReady() ? glCandidate : null;
  if (glCandidate) {
    const seaMeta = art.sheet?.("seachip");
    const shipsMeta = art.sheet?.("sea_ships");
    const albS = resolveGlTex(glLive, art, "sea_alb", art.sheetUrl?.("seachip"));
    const nrmS = resolveGlTex(glLive, art, "sea_nrm", art.sheetNormalUrl?.("seachip"));
    const matS = resolveGlTex(glLive, art, "sea_mat", art.sheetMatUrl?.("seachip"));
    const shipsAlbS = resolveGlTex(glLive, art, "sea_chAlb", art.sheetUrl?.("sea_ships"));
    const shipsNrmS = resolveGlTex(glLive, art, "sea_chNrm", art.sheetNormalUrl?.("sea_ships"));
    if (glLive && seaMeta && shipsMeta && albS.ready && nrmS.ready && matS.ready && shipsAlbS.ready && shipsNrmS.ready) {
      const padW = viewCols + 4;
      const padH = viewRows + 4;
      const nextSeaBufKey = `${baseWX},${baseWY},${padW},${padH},${discSig}`;
      if (!seaBufCacheBox.v || seaBufCacheBox.v.length !== padW * padH) {
        seaBufCacheBox.v = new Uint8Array(padW * padH);
        seaBufKeyBox.v = "";
      }
      const seaBuf = seaBufCacheBox.v;
      if (seaBufKeyBox.v !== nextSeaBufKey) {
        seaBuf.fill(0);
        for (let r = 0; r < padH; r++) {
          const wy = baseWY - 2 + r;
          if (wy < 0 || wy >= SEA_WORLD_H) continue;
          const rowOff = r * padW;
          for (let c = 0; c < padW; c++) {
            seaBuf[rowOff + c] = getGlobalSeaTile(seaScene, baseWX - 2 + c, wy);
          }
        }
        seaBufKeyBox.v = nextSeaBufKey;
      }
      const seaTime = typeof seaScene.time === "number" ? seaScene.time : (m.globals.time ?? 30);
      const weatherMode = scr?.lightingMode || (w === 1 ? "night" : w === 3 ? "overcast" : portModeFromTime(seaTime));
      const { mode, fade } = calcFadeFactor(scr, weatherMode);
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
      const { cur: oceanCurrent, drift: oceanDrift } = evalSmoothOceanCurrent(m, tNow, paused);
      const q = getGraphicsQualityProfile();
      const baseRw = scr?.canvas?.width || vw;
      const baseRh = scr?.canvas?.height || vh;
      const glOut = glLive.render({
        vw,
        vh,
        rw: Math.max(1, Math.round(baseRw * q.stageScale)),
        rh: Math.max(1, Math.round(baseRh * q.stageScale)),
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
        oceanCurrent,
        oceanDrift,
        imgUrls: {
          alb: albS.url,
          nrm: nrmS.url,
          mat: matS.url,
          chAlb: shipsAlbS.url,
          chNrm: shipsNrmS.url,
        },
      });
      if (glOut && glLive.isReady()) {
        lastSeaReadyBox.v = true;
        seaWaitStartMsBox.v = 0;
        evictUploadedGlImages(art, [albS, nrmS, matS, shipsAlbS, shipsNrmS]);
        ctx.imageSmoothingEnabled = glOut.width !== baseRw || glOut.height !== baseRh;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(glOut, 0, 0, glOut.width, glOut.height, 0, 0, vw, vh);
        drawFloatingHud(seaScene, true);
        return;
      }
    }
    if (!seaWaitStartMsBox.v) seaWaitStartMsBox.v = tNow;
    if (tNow - seaWaitStartMsBox.v < 1500) {
      if (!lastSeaReadyBox.v) {
        ctx.fillStyle = "#082040";
        ctx.fillRect(0, 0, vw, vh);
      }
      drawFloatingHud(seaScene, true);
      return;
    }
  } else {
    lastSeaReadyBox.v = false;
    seaWaitStartMsBox.v = 0;
  }

  const wctx = getWideStageCtx(ctx, vw, vh);
  wctx.fillStyle = "#082040";
  wctx.fillRect(0, 0, vw, vh);
  wctx.imageSmoothingEnabled = true;
  wctx.imageSmoothingQuality = "high";

  for (let r = 0; r < viewRows; r++) {
    const wy = baseWY + r;
    if (wy < 0 || wy >= SEA_WORLD_H) continue;
    const dy = r * TILE - offPxYInt;
    for (let c = 0; c < viewCols; c++) {
      const t = getGlobalSeaTile(seaScene, baseWX + c, wy);
      drawSheetTileDirect(wctx, art, "seachip", t, c * TILE - offPxXInt, dy, TILE, TILE, scr, true);
    }
  }

  for (const sp of visibleSprites) {
    drawSheetTileDirect(wctx, art, "sea_ships", sp.spriteIdx, Math.round(sp.xPx), Math.round(sp.yPx), sp.w, sp.h, scr, false);
  }
  applyAtmosphereTint(wctx, scr, vw, vh);

  if (wideStageCanvasBox.v && wctx !== ctx) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(wideStageCanvasBox.v, 0, 0, vw, vh, 0, 0, vw, vh);
  }

  drawFloatingHud(seaScene, true);
}
