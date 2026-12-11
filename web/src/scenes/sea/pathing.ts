// scenes/sea/pathing.ts — SeaScene: 主角移动与局部寻路
// 这组方法由 sea.ts 的 mixinMethods 挂到 SeaScene.prototype 上； 方法里的 this 即 SeaScene（ThisType）。
import type { SeaScene } from "../sea.ts";
import { NAVIGATION_STEPS } from "../../data/sea_rules.ts";
import type { FleetView } from "../../model/schema_views.ts";
import { wrapDeltaX } from "../../game/sea_physics.ts";
import { heroFleet } from "../../model/world_helpers.ts";
import { seaS16, seaSgn } from "./util.ts";
import type { SeaPointRef } from "./types.ts";

export const pathingMethods = {

  async heroMove(): Promise<void> {
    const m = this.m, F = heroFleet(m);
    let si = await this.heading();
    if (this.port !== 0xff) return;
    {
      const isLand = (tx: number, ty: number): boolean => this.isSeaTileLand(tx, ty);
      const body = this.physics.ensureBody(F, isLand);
      if (si !== 8) {
        const routeAng = (m.globals.seaFlags2 & 0x80)
          ? this.computeContinuousRouteHeading(F, body.wx, body.wy)
          : null;
        if (routeAng !== null) body.targetHeadingRad = routeAng;
        this.speed = Math.round(this.continuousHeroSpeed(body.headingRad)) & 0xff;
        if (this.navFixEnabled() && (m.globals.seaFlags2 & 0x80)) {
          const moved = Math.hypot(wrapDeltaX(body.stallAnchorX, body.wx), body.wy - body.stallAnchorY);
          if (moved >= 0.25) {
            body.stallAnchorX = body.wx;
            body.stallAnchorY = body.wy;
            body.stallTicks = 0;
          } else if (this.speed > 0 || (m.globals.windCur & 7) > 0) {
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
    const left = (this.item * 0x2d0 + this.bufOriginX) & 0xffff, top = this.bufOriginY & 0xffff;
    const sx = (F.x - left) & 0xff, sy = (F.y - top) & 0xff, tx = (T.x - left) & 0xff, ty = (T.y - top) & 0xff;
    if (sx >= 72 || sy >= 72 || tx >= 72 || ty >= 72) return 0;
    for (let y = 0; y < 72; y++) for (let x = 0; x < 72; x++) buf[y * 72 + x] = this.mapBuf[y * 0x60 + x] >= 0x34 ? 0x801 : 0x800;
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
        const nx = (x + D[k].dx) & 0xff, ny = (y + D[k].dy) & 0xff;
        if (nx >= 72 || ny >= 72) continue;
        if (nx === sx && ny === sy) {
          this._lastPathCost = (d + D[k].cost) & 0xffff;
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
        buf[n] = (d + D[k].cost) & 0xffff;
        let slot = tail, bx = tail - 1;
        for (;;) {
          if (bx < 0) bx = N - 1;
          Q[slot] = Q[bx];
          if (buf[Q[bx]] <= buf[n]) break;
          slot = bx; bx--;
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
    const buf = this.pathBuf!;
    let cx = fx, cy = fy;
    const di = Math.abs(x0 - fx), dy = Math.abs(y0 - fy);
    let err = -Math.trunc((dy >= di ? dy : di) / 2);
    for (let s = 0; s < 144 && (cx !== x0 || cy !== y0); s++) {
      let ex: number, ey: number;
      if (dy < di) {
        ex = seaSgn(x0 - cx);
        err += dy;
        if (err < 0) ey = 0; else { err -= di; ey = seaSgn(y0 - cy); }
      } else {
        ey = seaSgn(y0 - cy);
        err += di;
        if (err < 0) ex = 0; else { err -= dy; ex = seaSgn(x0 - cx); }
      }
      cx += ex; cy += ey;
      if (cx < 0 || cx >= 72 || cy < 0 || cy >= 72) return false;
      if (buf[cy * 72 + cx] >= 0x801) return false;
    }
    return cx === x0 && cy === y0;
  },

  pathStep(f: number | FleetView, T: SeaPointRef, mode: number): 0 | 1 {
    const F = this.asFleet(f), D = NAVIGATION_STEPS, navFix = this.navFixEnabled();
    if (!this.pathField(F, T)) return 0;
    const buf = this.pathBuf!;
    const left = (this.item * 0x2d0 + this.bufOriginX) & 0xffff, top = this.bufOriginY & 0xffff;
    const fx = seaS16(F.x - left), fy = seaS16(F.y - top), tx = seaS16(T.x - left), ty = seaS16(T.y - top);
    const ti = seaS16(ty * 72 + tx); let cur = seaS16(fy * 72 + fx);
    if (cur === ti) {
      if (navFix) return 0;
      T.x = left; T.y = top; return 1;
    }
    const path: number[] = []; let x = fx, y = fy;
    while (cur !== ti && path.length < 0x100) {
      let best = buf[cur & 0x7fff], bd = 0, foundStep = false;
      for (let k = 0; k < 8; k++) {
        const nx = x + D[k].dx, ny = y + D[k].dy;
        if (nx < 0 || nx >= 72 || ny < 0 || ny >= 72) continue;
        const w = buf[(cur + D[k].dy * 72 + D[k].dx) & 0x7fff];
        if (w < best) { best = w; bd = k; foundStep = true; }
      }
      if (navFix && !foundStep) break;
      cur = seaS16(cur + D[bd].dx + 72 * D[bd].dy); path.push(cur); x += D[bd].dx; y += D[bd].dy;
    }
    if (!path.length) return 0;
    let y0 = Math.trunc(path[0] / 72), x0 = path[0] % 72, run = 0, si = 1;
    let d = this.headingFromDelta(x0 - fx, y0 - fy);
    const X = this.directionX, Y = this.directionY, next = (k: number): number => (x0 + X[k]) + (y0 + Y[k]) * 72;
    for (; si < path.length; si++, run++) {
      if (path[si] !== next(d)) break;
      x0 += X[d]; y0 += Y[d];
    }
    const straightX = x0, straightY = y0;
    if (mode && path.length > si) {
      d = (d + 1) & 7;
      let ok = path[si] === next(d);
      if (!ok) { d = (d - 2) & 7; ok = path[si] === next(d); }
      if (!ok) run = 0;
      else for (;;) {
        x0 += X[d]; y0 += Y[d]; si++;
        if (!run || path.length <= si || path[si] !== next(d)) break;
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
    const rx = seaS16(F.x) - this.worldViewX, si = this.worldViewX % 0x2d0;
    if (11 - m > rx) { if (si > 0) this.worldViewX = this.worldViewX - 1; }
    else if (m + 11 < rx) { if (si < 0x2b8) this.worldViewX = this.worldViewX + 1; }
    const ry = seaS16(F.y) - this.worldViewY, dy = this.worldViewY;
    if (11 - m > ry) { if (dy > 0) this.worldViewY = dy - 1; }
    else if (m + 11 < ry) { if (dy < 0x420) this.worldViewY = dy + 1; }
  },
} satisfies ThisType<SeaScene>;

export type PathingMethods = typeof pathingMethods;
