// scenes/sea/pathing.ts — SeaScene: 主角移动与局部寻路
// 这组方法由 sea.ts 的 mixinMethods 挂到 SeaScene.prototype 上； 方法里的 this 即 SeaScene（ThisType）。
import type { SeaScene } from "../sea.ts";
import { NAVIGATION_STEPS } from "../../data/sea_rules.ts";
import type { FleetView } from "../../model/schema_views.ts";
import { wrapDeltaX } from "../../game/sea_physics.ts";
import { heroFleet } from "../../model/world_helpers.ts";
import type { SeaPointRef } from "./types.ts";
import { SeaFlag2, SeaWind } from "../../model/flags.ts";
import { SEA_WORLD_H, SEA_CELL, SEA_PAGE_W, SEA_BUF_W, SeaTile } from "../../data/sea_map.ts";

export const pathingMethods = {

  async heroMove(): Promise<void> {
    const m = this.m, F = heroFleet(m);
    let dir = await this.heading();
    if (this.port !== null) return;
    {
      const isLand = (tx: number, ty: number): boolean => this.isSeaTileLand(tx, ty);
      const body = this.physics.ensureBody(F, isLand);
      if (dir !== 8) {
        const routeAng = (m.globals.seaFlags2 & SeaFlag2.DELEGATED)
          ? this.computeContinuousRouteHeading(F, body.wx, body.wy)
          : null;
        if (routeAng !== null) body.targetHeadingRad = routeAng;
        this.speed = Math.round(this.continuousHeroSpeed(body.headingRad));
        if (this.navFixEnabled() && (m.globals.seaFlags2 & SeaFlag2.DELEGATED)) {
          const moved = Math.hypot(wrapDeltaX(body.stallAnchorX, body.wx), body.wy - body.stallAnchorY);
          if (moved >= 0.25) {
            body.stallAnchorX = body.wx;
            body.stallAnchorY = body.wy;
            body.stallTicks = 0;
          } else if (this.speed > 0 || (m.globals.windCur & SeaWind.STRENGTH_MASK) > 0) {
            body.stallTicks++;
            if (body.stallTicks >= 8) {
              this.recoverDelegateRoute(F);
              body.stallAnchorX = body.wx;
              body.stallAnchorY = body.wy;
              body.stallTicks = 0;
            }
          }
        } else {
          body.stallTicks = 0;
        }
      }
      this.scroll();
    }
  },

  _runPathFieldPass(F: FleetView, T: SeaPointRef, allowNarrow1x1: boolean): 0 | 1 {
    const D = NAVIGATION_STEPS, N = 72 * 72, Q = new Int32Array(N);
    const buf = (this.pathBuf ??= new Uint16Array(0x8000)); buf.fill(0);
    const left = this.item * SEA_PAGE_W + this.bufOriginX, top = this.bufOriginY;
    const sx = F.x - left, sy = F.y - top, tx = T.x - left, ty = T.y - top;
    if (sx < 0 || sy < 0 || tx < 0 || ty < 0 || sx >= 72 || sy >= 72 || tx >= 72 || ty >= 72) return 0;
    for (let y = 0; y < 72; y++) for (let x = 0; x < 72; x++) buf[y * 72 + x] = this.mapBuf[y * SEA_BUF_W + x] >= SeaTile.LAND_MIN ? 0x801 : 0x800;
    const ti = ty * 72 + tx;
    if (buf[ti] > 0x800) return 0;
    buf[ti] = 0;
    let head = 0, tail = 1; Q[0] = ti;
    if (buf[sy * 72 + sx] === 0) { this._lastPathCost = 0; this._lastPathEntryCell = ti; return 1; }
    buf[sy * 72 + sx] = 0x800;
    const fix = this.navFixEnabled();
    while (head !== tail) {
      const cur = Q[head], x = cur % 72, y = Math.floor(cur / 72), d = buf[cur];
      for (let k = 0; k < 8; k++) {
        const nx = x + D[k].dx, ny = y + D[k].dy;
        if (nx < 0 || ny < 0 || nx >= 72 || ny >= 72) continue;
        if (nx === sx && ny === sy) {
          this._lastPathCost = d + D[k].cost;
          this._lastPathEntryCell = cur;
          return 1;
        }
        const n = ny * 72 + nx;
        if (buf[n] !== 0x800) continue;
        if (!allowNarrow1x1) {
          if (fix) {
            if ((nx + 1 < 72 && buf[n + 1] === 0x801) || (ny + 1 < 72 && buf[n + 72] === 0x801) || (nx + 1 < 72 && ny + 1 < 72 && buf[n + 73] === 0x801)) continue;
          } else {
            if (buf[n + 1] === 0x801 || buf[n + 72] === 0x801 || buf[n + 73] === 0x801) continue;
          }
        }
        buf[n] = d + D[k].cost;
        let slot = tail, prev = tail - 1;
        for (;;) {
          if (prev < 0) prev = N - 1;
          Q[slot] = Q[prev];
          if (buf[Q[prev]] <= buf[n]) break;
          slot = prev; prev--;
        }
        Q[slot] = n;
        if (++tail >= N) tail = 0;
      }
      if (++head >= N) head = 0;
    }
    return 0;
  },

  pathField(f: number | FleetView, T: SeaPointRef): 0 | 1 {
    const F = this.asFleet(f);
    if (this._runPathFieldPass(F, T, false)) return 1;
    return 0;
  },

  lineClearInRegion(fx: number, fy: number, x0: number, y0: number): boolean {
    let cx = fx, cy = fy;
    const distX = Math.abs(x0 - fx), distY = Math.abs(y0 - fy);
    let err = -Math.trunc((distY >= distX ? distY : distX) / 2);
    for (let s = 0; s < 144 && (cx !== x0 || cy !== y0); s++) {
      let ex: number, ey: number;
      if (distY < distX) {
        ex = Math.sign(x0 - cx);
        err += distY;
        if (err < 0) ey = 0; else { err -= distX; ey = Math.sign(y0 - cy); }
      } else {
        ey = Math.sign(y0 - cy);
        err += distX;
        if (err < 0) ex = 0; else { err -= distY; ex = Math.sign(x0 - cx); }
      }
      cx += ex; cy += ey;
      if (cx < 0 || cx >= 72 || cy < 0 || cy >= 72) return false;
      // 折线合并后仍要容下整艘船，不能只检查左上角的一格。
      if (this.landAt(this.item * SEA_PAGE_W + this.bufOriginX + cx, this.bufOriginY + cy)) return false;
    }
    return cx === x0 && cy === y0;
  },

  pathStep(f: number | FleetView, T: SeaPointRef, mode: number): 0 | 1 {
    const F = this.asFleet(f), D = NAVIGATION_STEPS, navFix = this.navFixEnabled();
    if (!this.pathField(F, T)) return 0;
    const buf = this.pathBuf!;
    const left = this.item * SEA_PAGE_W + this.bufOriginX, top = this.bufOriginY;
    const fx = F.x - left, fy = F.y - top, tx = T.x - left, ty = T.y - top;
    const ti = ty * 72 + tx; let cur = fy * 72 + fx;
    if (cur === ti) {
      if (navFix) return 0;
      T.x = left; T.y = top; return 1;
    }
    const path: number[] = []; let x = fx, y = fy;
    while (cur !== ti && path.length < 256) {
      let best = buf[cur & 0x7fff], bd = 0, foundStep = false;
      for (let k = 0; k < 8; k++) {
        const nx = x + D[k].dx, ny = y + D[k].dy;
        if (nx < 0 || nx >= 72 || ny < 0 || ny >= 72) continue;
        const w = buf[(cur + D[k].dy * 72 + D[k].dx) & 0x7fff];
        if (w < best) { best = w; bd = k; foundStep = true; }
      }
      if (navFix && !foundStep) break;
      cur = cur + D[bd].dx + 72 * D[bd].dy; path.push(cur); x += D[bd].dx; y += D[bd].dy;
    }
    if (!path.length) return 0;
    let y0 = Math.trunc(path[0] / 72), x0 = path[0] % 72, run = 0, step = 1;
    let d = this.headingFromDelta(x0 - fx, y0 - fy);
    const X = this.directionX, Y = this.directionY, next = (k: number): number => (x0 + X[k]) + (y0 + Y[k]) * 72;
    for (; step < path.length; step++, run++) {
      if (path[step] !== next(d)) break;
      x0 += X[d]; y0 += Y[d];
    }
    const straightX = x0, straightY = y0;
    if (mode && path.length > step) {
      d = (d + 1) & 7;
      let ok = path[step] === next(d);
      if (!ok) { d = (d - 2) & 7; ok = path[step] === next(d); }
      if (!ok) run = 0;
      else for (;;) {
        x0 += X[d]; y0 += Y[d]; step++;
        if (!run || path.length <= step || path[step] !== next(d)) break;
      }
    }
    if (navFix && !this.lineClearInRegion(fx, fy, x0, y0)) {
      if (this.lineClearInRegion(fx, fy, straightX, straightY)) {
        x0 = straightX; y0 = straightY;
      } else {
        y0 = Math.trunc(path[0] / 72); x0 = path[0] % 72;
      }
    }
    T.x = x0 + left; T.y = y0 + top;
    return 1;
  },

  scroll(): void {
    const gm = this.m, F = heroFleet(gm), m = 0;
    const rx = F.x - this.worldViewX, localX = this.worldViewX % SEA_PAGE_W;
    if (11 - m > rx) { if (localX > 0) this.worldViewX = this.worldViewX - 1; }
    else if (m + 11 < rx) { if (localX < SEA_PAGE_W - SEA_CELL) this.worldViewX = this.worldViewX + 1; }
    const ry = F.y - this.worldViewY, dy = this.worldViewY;
    if (11 - m > ry) { if (dy > 0) this.worldViewY = dy - 1; }
    else if (m + 11 < ry) { if (dy < SEA_WORLD_H - SEA_CELL) this.worldViewY = dy + 1; }
  },
} satisfies ThisType<SeaScene>;

export type PathingMethods = typeof pathingMethods;
