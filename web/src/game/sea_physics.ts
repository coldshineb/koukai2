// game/sea_physics.ts — 海上连续无极航行物理引擎（单一真值浮点坐标 + 圆形连续滑动碰撞 + 合法 2x2 整数格投影）
import type { FleetView } from "../model/schema_views.ts";
import { SEA_WORLD_W, SEA_WORLD_H } from "../data/sea_map.ts";

export const SHIP_COLLISION_RADIUS = 0.96;
const DIAGONAL_COLLISION_RADIUS = 0.68;
export const HERO_TURN_RATE_RAD = 10.5;
export const NPC_TURN_RATE_RAD = 8.0;

/** 8 方向（顺时针：0=北, 1=东北, 2=东, ... 7=西北）对应的弧度角（北=0, 东=PI/2） */
export const DIR8_ANGLES: readonly number[] = [
  0,
  Math.PI / 4,
  Math.PI / 2,
  (3 * Math.PI) / 4,
  Math.PI,
  (5 * Math.PI) / 4,
  (3 * Math.PI) / 2,
  (7 * Math.PI) / 4,
];

export type SeaTileLandFn = (tx: number, ty: number) => boolean;

export interface SeaContBody {
  wx: number;
  wy: number;
  headingRad: number;
  targetHeadingRad: number;
  vx: number;
  vy: number;
  lastAnchorX: number;
  lastAnchorY: number;
  lastAnchorSubX: number;
  lastAnchorSubY: number;
  npcSpeed: number;
  npcActive: boolean;
  stallAnchorX: number;
  stallAnchorY: number;
  stallTicks: number;
}

export function wrapWorldX(x: number): number {
  return ((x % SEA_WORLD_W) + SEA_WORLD_W) % SEA_WORLD_W;
}

export function wrapDeltaX(fromX: number, toX: number): number {
  let d = wrapWorldX(toX) - wrapWorldX(fromX);
  if (d > SEA_WORLD_W / 2) d -= SEA_WORLD_W;
  else if (d < -SEA_WORLD_W / 2) d += SEA_WORLD_W;
  return d;
}

export function normalizeAngle(rad: number): number {
  const twoPi = Math.PI * 2;
  return ((rad % twoPi) + twoPi) % twoPi;
}

export function shortestAngleDelta(fromRad: number, toRad: number): number {
  let d = normalizeAngle(toRad) - normalizeAngle(fromRad);
  if (d > Math.PI) d -= Math.PI * 2;
  else if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function slewAngle(curRad: number, targetRad: number, maxStepRad: number): number {
  const delta = shortestAngleDelta(curRad, targetRad);
  if (Math.abs(delta) <= maxStepRad) return normalizeAngle(targetRad);
  return normalizeAngle(curRad + Math.sign(delta) * maxStepRad);
}

/** 将任意连续航向角量化为 0..7 八方向，带 ±6° 滞后避免临界角抖动 */
export function angleToDir8(rad: number, prevDir?: number): number {
  const norm = normalizeAngle(rad);
  if (prevDir !== undefined && prevDir >= 0 && prevDir <= 7) {
    const prevCenter = DIR8_ANGLES[prevDir];
    const diff = Math.abs(shortestAngleDelta(prevCenter, norm));
    if (diff <= Math.PI / 8 + 0.105) return prevDir;
  }
  return Math.floor(normalizeAngle(norm + Math.PI / 8) / (Math.PI / 4)) & 7;
}

/** 根据连续航向角在相邻两个 8 方向航速之间线性插值 */
export function interpSpeedForAngle(headingRad: number, speedAtDir8: (d: number) => number): number {
  const oct = normalizeAngle(headingRad) / (Math.PI / 4);
  const d0 = Math.floor(oct) & 7;
  const d1 = (d0 + 1) & 7;
  const t = oct - Math.floor(oct);
  return speedAtDir8(d0) * (1 - t) + speedAtDir8(d1) * t;
}

/** 计算连续物理速度向量 (tiles/sec)：保持与原版 shipSpeedAt + 洋流矢量同等的每日航程节奏 */
export function computeContinuousVelocity(
  headingRad: number,
  shipSpeed: number,
  curDir: number,
  curStr: number,
  stepMs: number,
  dirX: ArrayLike<number>,
  dirY: ArrayLike<number>,
): [number, number] {
  const stepSec = Math.max(0.05, stepMs / 1000);
  const shipStepX = Math.sin(headingRad) * (shipSpeed / 60);
  const shipStepY = -Math.cos(headingRad) * (shipSpeed / 60);
  let curStepX = 0;
  let curStepY = 0;
  if (curStr > 0) {
    const cx = dirX[curDir & 7] ?? 0;
    const cy = dirY[curDir & 7] ?? 0;
    const len = Math.hypot(cx, cy) || 1;
    curStepX = (cx / len) * (curStr / 60);
    curStepY = (cy / len) * (curStr / 60);
  }
  return [(shipStepX + curStepX) / stepSec, (shipStepY + curStepY) / stepSec];
}

function tileIsLandWrapped(tx: number, ty: number, isTileLand: SeaTileLandFn): boolean {
  if (ty < 0 || ty >= SEA_WORLD_H) return true;
  return isTileLand(wrapWorldX(tx), ty);
}

/** 检测以 (cx, cy) 为圆心、radius 为半径的船体圆是否完全位于合法水域 */
export function isCircleWaterClear(
  cx: number,
  cy: number,
  radius: number,
  isTileLand: SeaTileLandFn,
): boolean {
  if (cy - radius < 0 || cy + radius > SEA_WORLD_H) return false;
  const minTx = Math.floor(cx - radius - 0.05);
  const maxTx = Math.floor(cx + radius + 0.05);
  const minTy = Math.floor(cy - radius - 0.05);
  const maxTy = Math.floor(cy + radius + 0.05);
  const r2Limit = radius * radius - 1e-9;
  for (let ty = minTy; ty <= maxTy; ty++) {
    for (let tx = minTx; tx <= maxTx; tx++) {
      if (!tileIsLandWrapped(tx, ty, isTileLand)) continue;
      const qx = Math.max(tx, Math.min(tx + 1, cx));
      const qy = Math.max(ty, Math.min(ty + 1, cy));
      const dx = cx - qx;
      const dy = cy - qy;
      if (dx * dx + dy * dy < r2Limit) return false;
    }
  }
  return true;
}

/** 将与陆地瓦片重叠的船体圆推出到严格合法水域 */
export function pushCircleOutOfLand(
  cx0: number,
  cy0: number,
  radius: number,
  isTileLand: SeaTileLandFn,
  iterations = 4,
): { cx: number; cy: number; hit: boolean } {
  let cx = cx0;
  let cy = Math.max(radius, Math.min(SEA_WORLD_H - radius, cy0));
  let hit = false;
  for (let it = 0; it < iterations; it++) {
    let moved = false;
    const minTx = Math.floor(cx - radius - 0.05);
    const maxTx = Math.floor(cx + radius + 0.05);
    const minTy = Math.floor(cy - radius - 0.05);
    const maxTy = Math.floor(cy + radius + 0.05);
    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        if (!tileIsLandWrapped(tx, ty, isTileLand)) continue;
        const qx = Math.max(tx, Math.min(tx + 1, cx));
        const qy = Math.max(ty, Math.min(ty + 1, cy));
        const dx = cx - qx;
        const dy = cy - qy;
        const d2 = dx * dx + dy * dy;
        if (d2 >= radius * radius) continue;
        hit = true;
        moved = true;
        if (d2 < 1e-12) {
          const leftPen = cx - tx;
          const rightPen = tx + 1 - cx;
          const topPen = cy - ty;
          const botPen = ty + 1 - cy;
          const minPen = Math.min(leftPen, rightPen, topPen, botPen);
          if (minPen === leftPen) cx = tx - radius - 1e-4;
          else if (minPen === rightPen) cx = tx + 1 + radius + 1e-4;
          else if (minPen === topPen) cy = ty - radius - 1e-4;
          else cy = ty + 1 + radius + 1e-4;
        } else {
          const d = Math.sqrt(d2);
          const push = radius + 1e-4 - d;
          cx += (dx / d) * push;
          cy += (dy / d) * push;
        }
        cy = Math.max(radius, Math.min(SEA_WORLD_H - radius, cy));
      }
    }
    if (!moved) break;
  }
  return { cx, cy, hit };
}

/** 只有一对斜向的 2×2 泊位可通行时，窄口宽度仅为 √2。进出窄口和读档使用同一判定。 */
export function shipCollisionRadiusAt(wx: number, wy: number, isTileLand: SeaTileLandFn): number {
  const x = Math.floor(wx), y = Math.floor(wy);
  const nw = isFootprint2x2WaterAt(x, y, isTileLand);
  if (isFootprint2x2WaterAt(x + 1, y, isTileLand) !== nw
      && isFootprint2x2WaterAt(x, y + 1, isTileLand) !== nw
      && isFootprint2x2WaterAt(x + 1, y + 1, isTileLand) === nw) {
    // 边缘处保留正常半径，往中心每前进一格最多缩小一格，避免贴边时跨格或读档产生跳动。
    const inset = Math.min(wx - x, x + 1 - wx, wy - y, y + 1 - wy);
    return Math.max(DIAGONAL_COLLISION_RADIUS, SHIP_COLLISION_RADIUS - inset);
  }
  return SHIP_COLLISION_RADIUS;
}

function pushMovingShip(cx: number, cy: number, radius: number, land: SeaTileLandFn, slide: boolean) {
  const pushed = pushCircleOutOfLand(cx, cy, radius, land);
  if (!pushed.hit || !slide || radius !== SHIP_COLLISION_RADIUS) return pushed;
  const narrow = shipCollisionRadiusAt(cx - 1, cy - 1, land);
  return narrow < radius ? pushCircleOutOfLand(cx, cy, narrow, land) : pushed;
}

/** 连续圆体贴岸滑动碰撞求解：支持自动滑过阶梯海岸与窄海峡拐角 */
export function resolveCircleSeaMove(
  wx0: number,
  wy0: number,
  dx: number,
  dy: number,
  isTileLand: SeaTileLandFn,
  opts?: { radius?: number; desireX?: number; desireY?: number; enableCornerSlide?: boolean },
): { wx: number; wy: number; hitCoast: boolean } {
  const R = opts?.radius ?? SHIP_COLLISION_RADIUS;
  const slide = opts?.enableCornerSlide !== false;
  const totalDist = Math.hypot(dx, dy);
  const steps = Math.max(1, Math.ceil(totalDist / 0.18));
  let cx = wx0 + 1.0;
  let cy = wy0 + 1.0;
  let hitCoast = false;

  const rawDesireX = opts?.desireX ?? dx;
  const rawDesireY = opts?.desireY ?? dy;
  const desireLen = Math.hypot(rawDesireX, rawDesireY);
  const ux = desireLen > 1e-6 ? rawDesireX / desireLen : 0;
  const uy = desireLen > 1e-6 ? rawDesireY / desireLen : 0;

  const stepDx = dx / steps;
  const stepDy = dy / steps;
  const stepDist = Math.hypot(stepDx, stepDy);

  for (let s = 0; s < steps; s++) {
    const startCx = cx;
    const startCy = cy;
    cx += stepDx;
    cy += stepDy;
    const pushed = pushMovingShip(cx, cy, R, isTileLand, slide);
    cx = pushed.cx;
    cy = pushed.cy;
    if (pushed.hit) {
      hitCoast = true;
      if (slide && stepDist > 1e-5 && desireLen > 1e-6) {
        const fwdProgress = (cx - startCx) * ux + (cy - startCy) * uy;
        if (fwdProgress < 0.35 * stepDist) {
          const t1x = -uy;
          const t1y = ux;
          const t2x = uy;
          const t2y = -ux;
          let slideDir = 0;
          for (const [fwdDist, probeDist] of [[0.55, 0.7], [0.55, 1.25], [0.25, 1.05]] as const) {
            const open1 = isCircleWaterClear(
              cx + ux * fwdDist + t1x * probeDist,
              cy + uy * fwdDist + t1y * probeDist,
              R * 0.92,
              isTileLand,
            );
            const open2 = isCircleWaterClear(
              cx + ux * fwdDist + t2x * probeDist,
              cy + uy * fwdDist + t2y * probeDist,
              R * 0.92,
              isTileLand,
            );
            if (open1 !== open2) {
              slideDir = open1 ? 1 : -1;
              break;
            }
          }
          if (slideDir !== 0) {
            const sx = slideDir > 0 ? t1x : t2x;
            const sy = slideDir > 0 ? t1y : t2y;
            cx += sx * 0.85 * stepDist;
            cy += sy * 0.85 * stepDist;
            const pushed2 = pushMovingShip(cx, cy, R, isTileLand, slide);
            cx = pushed2.cx;
            cy = pushed2.cy;
          }
        }
      }
    }
  }

  return {
    wx: wrapWorldX(cx - 1.0),
    wy: Math.max(0, Math.min(SEA_WORLD_H - 2, cy - 1.0)),
    hitCoast,
  };
}

export function isFootprint2x2WaterAt(ix: number, iy: number, isTileLand: SeaTileLandFn): boolean {
  if (iy < 0 || iy >= SEA_WORLD_H - 1) return false;
  return (
    !tileIsLandWrapped(ix, iy, isTileLand)
    && !tileIsLandWrapped(ix + 1, iy, isTileLand)
    && !tileIsLandWrapped(ix, iy + 1, isTileLand)
    && !tileIsLandWrapped(ix + 1, iy + 1, isTileLand)
  );
}

/** Project to DOS 1/60-tile coordinates, keeping the integer 2x2 footprint in water. */
export function projectToLegal2x2(
  wx: number,
  wy: number,
  isTileLand: SeaTileLandFn,
): { x: number; y: number; subX: number; subY: number } {
  const nwx = wrapWorldX(wx);
  const nwy = Math.max(0, Math.min(SEA_WORLD_H - 2, wy));
  const tickX = Math.round(nwx * 60);
  const tickY = Math.round(nwy * 60);
  const cellX = wrapWorldX(Math.floor(tickX / 60));
  const cellY = Math.floor(tickY / 60);
  // Prefer the conventional unsigned 0..59 residuals understood by DOS saves.
  if (isFootprint2x2WaterAt(cellX, cellY, isTileLand)) {
    return { x: cellX, y: cellY, subX: tickX % 60, subY: tickY % 60 };
  }
  const fx = Math.floor(nwx);
  const fy = Math.floor(nwy);

  let bestX = -1;
  let bestY = -1;
  let bestDist = Infinity;

  const tryRing = (r: number) => {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (r > 1 && Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const cx = wrapWorldX(fx + dx);
        const cy = fy + dy;
        if (!isFootprint2x2WaterAt(cx, cy, isTileLand)) continue;
        const d = Math.hypot(wrapDeltaX(cx, nwx), nwy - cy);
        if (d < bestDist) {
          bestDist = d;
          bestX = cx;
          bestY = cy;
        }
      }
    }
  };

  tryRing(1);
  if (bestX < 0) tryRing(2);

  if (bestX < 0) {
    bestX = wrapWorldX(Math.round(nwx));
    bestY = Math.max(0, Math.min(SEA_WORLD_H - 2, Math.round(nwy)));
  }

  // Against a coast the nearest legal anchor can be ahead of the circle.
  // Its residual is a signed byte (as in the renderer), not zero.
  const subX = Math.max(-59, Math.min(59, Math.round(wrapDeltaX(bestX, nwx) * 60)));
  const subY = Math.max(-59, Math.min(59, Math.round((nwy - bestY) * 60)));
  return { x: bestX, y: bestY, subX, subY };
}

export class SeaPhysicsWorld {
  bodies = new Map<number, SeaContBody>();

  clear(): void {
    this.bodies.clear();
  }

  clearNpc(addr: number): void {
    this.bodies.delete(addr);
  }

  isExternallyModified(body: SeaContBody, fl: FleetView): boolean {
    return (
      fl.x !== body.lastAnchorX
      || fl.y !== body.lastAnchorY
      || fl.subX !== body.lastAnchorSubX
      || fl.subY !== body.lastAnchorSubY
    );
  }

  ensureBody(fl: FleetView, isTileLand: SeaTileLandFn): SeaContBody {
    const existing = this.bodies.get(fl.ref);
    if (existing && !this.isExternallyModified(existing, fl)) {
      return existing;
    }
    const savedOffset = (b: number) => Math.max(-59, Math.min(59, (b << 24) >> 24)) / 60;
    const baseWx = wrapWorldX(fl.x + savedOffset(fl.subX));
    const baseWy = Math.max(0, Math.min(SEA_WORLD_H - 2, fl.y + savedOffset(fl.subY)));
    const pushed = pushMovingShip(baseWx + 1, baseWy + 1, SHIP_COLLISION_RADIUS, isTileLand, true);
    const wx = wrapWorldX(pushed.cx - 1.0);
    const wy = Math.max(0, Math.min(SEA_WORLD_H - 2, pushed.cy - 1.0));
    const initAngle = DIR8_ANGLES[fl.dir & 7] ?? 0;
    const body: SeaContBody = {
      wx,
      wy,
      headingRad: initAngle,
      targetHeadingRad: initAngle,
      vx: 0,
      vy: 0,
      lastAnchorX: fl.x,
      lastAnchorY: fl.y,
      lastAnchorSubX: fl.subX,
      lastAnchorSubY: fl.subY,
      npcSpeed: 0,
      npcActive: false,
      stallAnchorX: wx,
      stallAnchorY: wy,
      stallTicks: 0,
    };
    this.bodies.set(fl.ref, body);
    return body;
  }

  getPos(fl: FleetView, isTileLand?: SeaTileLandFn): [number, number] | null {
    const existing = this.bodies.get(fl.ref);
    if (existing && !this.isExternallyModified(existing, fl)) {
      return [existing.wx, existing.wy];
    }
    if (isTileLand) {
      const synced = this.ensureBody(fl, isTileLand);
      return [synced.wx, synced.wy];
    }
    return null;
  }

  setHeroTargetHeading(fl: FleetView, rad: number, isTileLand: SeaTileLandFn, snap = false): SeaContBody {
    const body = this.ensureBody(fl, isTileLand);
    const norm = normalizeAngle(rad);
    body.targetHeadingRad = norm;
    if (snap) body.headingRad = norm;
    return body;
  }

  setNpcDrive(fl: FleetView, targetHeadingRad: number, speed: number, isTileLand: SeaTileLandFn): SeaContBody {
    const body = this.ensureBody(fl, isTileLand);
    body.targetHeadingRad = normalizeAngle(targetHeadingRad);
    body.npcSpeed = Math.max(0, speed);
    body.npcActive = true;
    return body;
  }

  stepBody(
    fl: FleetView,
    dtSec: number,
    shipSpeed: number,
    curDir: number,
    curStr: number,
    stepMs: number,
    dirX: ArrayLike<number>,
    dirY: ArrayLike<number>,
    isTileLand: SeaTileLandFn,
    turnRate: number,
  ): { movedDist: number; hitCoast: boolean } {
    const body = this.ensureBody(fl, isTileLand);
    const prevWx = body.wx;
    const prevWy = body.wy;

    body.headingRad = slewAngle(body.headingRad, body.targetHeadingRad, turnRate * dtSec);
    const [vx, vy] = computeContinuousVelocity(body.headingRad, shipSpeed, curDir, curStr, stepMs, dirX, dirY);
    body.vx = vx;
    body.vy = vy;

    const moved = resolveCircleSeaMove(body.wx, body.wy, vx * dtSec, vy * dtSec, isTileLand, {
      radius: SHIP_COLLISION_RADIUS,
      desireX: Math.sin(body.headingRad),
      desireY: -Math.cos(body.headingRad),
      enableCornerSlide: true,
    });
    body.wx = moved.wx;
    body.wy = moved.wy;

    const movedDist = Math.hypot(wrapDeltaX(prevWx, body.wx), body.wy - prevWy);
    const proj = projectToLegal2x2(body.wx, body.wy, isTileLand);
    fl.x = proj.x;
    fl.y = proj.y;
    fl.subX = proj.subX;
    fl.subY = proj.subY;
    fl.dir = angleToDir8(body.headingRad, fl.dir);

    body.lastAnchorX = fl.x;
    body.lastAnchorY = fl.y;
    body.lastAnchorSubX = fl.subX;
    body.lastAnchorSubY = fl.subY;

    return { movedDist, hitCoast: moved.hitCoast };
  }
}
