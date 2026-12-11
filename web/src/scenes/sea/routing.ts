// scenes/sea/routing.ts — SeaScene: 航线节点、自动舰向与区域路径搜索
// 这组方法由 sea.ts 的 mixinMethods 挂到 SeaScene.prototype 上； 方法里的 this 即 SeaScene（ThisType）。
import type { SeaScene } from "../sea.ts";
import { NAVIGATION_STEPS, HEADING_BY_DELTA } from "../../data/sea_rules.ts";
import { sailingWindFactor } from "../../data/fleet_tables.ts";
import type { FleetView } from "../../model/schema_views.ts";
import { getFleetRouteExtra, heroShipSlot, isExploreLocationNodeMarked } from "../../model/world_helpers.ts";
import { seaS16, seaUmin, seaSgn, seaTodo } from "./util.ts";
import type { SeaPointRef } from "./types.ts";

export const routingMethods = {

  midPt(f: number | FleetView): SeaPointRef {
    const F = this.asFleet(f);
    return { get x() { return F.midX; }, set x(v) { F.midX = v; }, get y() { return F.midY; }, set y(v) { F.midY = v; } };
  },

  ptLocal(x: number, y: number): SeaPointRef {
    const o = { _x: x & 0xffff, _y: y & 0xffff, get x() { return this._x; }, set x(v) { this._x = v & 0xffff; }, get y() { return this._y; }, set y(v) { this._y = v & 0xffff; } };
    return o;
  },

  nodePosition(id: number): SeaPointRef {
    const node = this.nodes[id];
    return { x: node?.x ?? 0, y: node?.y ?? 0 };
  },

  headingFromDelta(dx: number, dy: number): number {
    return HEADING_BY_DELTA[dy + 1]?.[dx + 1] ?? 8;
  },

  // 313b1
  autoSteer(f: number | FleetView): number {
    const F = this.asFleet(f), exR = getFleetRouteExtra(F);
    if (F.x === F.destX && F.y === F.destY) return 8;
    if (!this.route(F)) return 0xffff;
    let tx: number, ty: number;
    if (exR.routeMode & 0x80) { tx = F.midX; ty = F.midY; }
    else if (exR.routeMode & 0x20) { tx = F.destX; ty = F.destY; }
    else { const n = F.getRoutePts(F.routeFlags & 7); tx = this.nodePosition(n).x; ty = this.nodePosition(n).y; }
    const fx = F.x, fy = F.y;
    if (this.navFixEnabled()) tx = this.wrapX(fx, tx);
    const fixHero = this.heroFixDelegate(F);
    const cellKey = fixHero ? `${fx},${fy},${tx},${ty},${exR.routeMode & 0xa0}` : null;
    if (fixHero && !(exR.routeMode & 2) && this._heroAutoCellKey === cellKey && this._heroAutoDir >= 0 && this._heroAutoDir <= 7) {
      return this._heroAutoDir;
    }
    const di = Math.abs(seaS16(fx - tx)) & 0xffff, dy = Math.abs(seaS16(fy - ty)) & 0xffff;
    let ex: number, ey: number;
    if (exR.routeMode & 2) {
      const span = fixHero && seaS16(dy) >= seaS16(di) ? seaS16(dy) : seaS16(di);
      exR.routeErr = -Math.trunc(span / 2);
      exR.routeMode &= 0xfd;
    }
    if (seaS16(dy) < seaS16(di)) {
      ex = seaSgn(seaS16(tx - fx));
      const e = seaS16(exR.routeErr + dy); exR.routeErr = e;
      if (e < 0) ey = 0; else { exR.routeErr = e - di; ey = seaSgn(seaS16(ty - fy)); }
    } else {
      ey = seaSgn(seaS16(ty - fy));
      const e = seaS16(exR.routeErr + di); exR.routeErr = e;
      if (e < 0) ex = 0; else { exR.routeErr = e - dy; ex = seaSgn(seaS16(tx - fx)); }
    }
    const dir = this.headingFromDelta(ex, ey);
    if (fixHero) {
      this._heroAutoCellKey = cellKey;
      this._heroAutoDir = dir;
    }
    return dir;
  },

  // 241c2
  route(f: number | FleetView): number {
    const F = this.asFleet(f), exR = getFleetRouteExtra(F);
    const di = F.routeFlags & 7, n = F.getRoutePts(di);
    const nx = this.nodePosition(n).x, ny = this.nodePosition(n).y;
    if (nx === F.x && ny === F.y) this.nextNode(F, di);
    else if (this.navFixEnabled() && !(exR.routeMode & 0x20) && (F.routeFlags & 0xf0)) {
      const multiLeft = ((F.routeFlags & 0xf0) & ((F.routeFlags & 0xf0) - 0x10)) !== 0;
      if ((multiLeft || !(exR.routeMode & 8)) && Math.abs(this.wrapDeltaX(F.x, nx)) <= 2 && Math.abs(seaS16(ny - F.y)) <= 2) {
        if (!this.inRegion(nx, ny) || this.pathField(F, { x: nx, y: ny })) {
          this.nextNode(F, di);
          exR.routeMode &= 0x7f;
        }
      }
    }
    if (this.inRegion(F.x, F.y)) return this.regionRoute(F);
    exR.routeMode &= 0x7f;
    if (!(exR.routeMode & 0x40)) return 1;
    if (exR.routeMode & 8) { exR.routeMode |= 0x20; return 1; }
    return this.routeSearch(F);
  },

  nextNode(F: FleetView, di: number): void {
    const AE = [0x80, 0x40, 0x20, 0x10], exR = getFleetRouteExtra(F);
    let c = F.routeFlags & ~AE[di] & 0xffff;
    c = (c & 0xfff8) | ((di + 1) & 3) | 0x200;
    F.routeFlags = c;
    if (!(c & 0xf0)) exR.routeMode |= 0x40;
  },

  inRegion(x: number, y: number): 0 | 1 {
    const left = (this.item * 0x2d0 + this.bufOriginX) & 0xffff;
    return ((x - left) & 0xffff) < 0x48 && ((y - this.bufOriginY) & 0xffff) < 0x48 ? 1 : 0;
  },

  advanceRegionStep(F: FleetView, W: SeaPointRef): 0 | 1 {
    if (this.wayTarget(F, W) && this.pathStep(F, W, 1)) return 1;
    if (this.edgeTarget(F, W)) return 1;
    if (this.clipTarget(F, W) && this.pathStep(F, W, 1)) return 1;
    if (this.navFixEnabled() && this.findReachableRegionWaypoint(F, W) && this.pathStep(F, W, 1)) return 1;
    return 0;
  },

  regionRoute(F: FleetView): 0 | 1 {
    const exR = getFleetRouteExtra(F), W = this.midPt(F), fix = this.heroFixDelegate(F), navFix = this.navFixEnabled();
    if (fix && !(exR.routeMode & 0x20) && !this._delegateDirectFallback) {
      const close = Math.abs(this.wrapDeltaX(F.x, F.destX)) <= 22 && Math.abs(seaS16(F.destY - F.y)) <= 22 ? 1 : 0;
      const regKey = ((this.item << 16) | (this.region & 0xffff) | (close << 24)) >>> 0;
      if (this._lastDirectCheckKey !== regKey) {
        this._lastDirectCheckKey = regKey;
        if (this.tryDirectInRegionDest(F)) exR.routeMode &= ~0x80;
      }
    }
    if (navFix && (exR.routeMode & 0x80)) {
      const stale = (W.x === 0 && W.y === 0) || this.safeWorldLandAt(W.x, W.y)
        || Math.abs(this.wrapDeltaX(F.x, W.x)) > 74 || Math.abs(seaS16(W.y) - seaS16(F.y)) > 74;
      if (stale) exR.routeMode &= ~0x80;
    }
    if (!(exR.routeMode & 0x80)) exR.routeMode |= 0x82;
    else {
      const atMid = W.x === F.x && W.y === F.y;
      const nearMid = navFix && (W.x !== F.destX || W.y !== F.destY) && Math.abs(this.wrapDeltaX(F.x, W.x)) <= 1 && Math.abs(seaS16(W.y - F.y)) <= 1;
      if (!atMid && !nearMid) return 1;
      const prevMidX = W.x, prevMidY = W.y;
      if (nearMid && !atMid) exR.routeMode &= ~0x80;
      const di = F.routeFlags & 7, n = F.getRoutePts(di);
      if ((this.nodePosition(n).x) === F.x && this.nodePosition(n).y === F.y) this.nextNode(F, di);
      if (exR.routeMode & 0x40) { if (exR.routeMode & 8) exR.routeMode |= 0x20; else this.routeSearch(F); }
      if (this.advanceRegionStep(F, W)) {
        if (navFix) {
          exR.routeMode |= 0x80;
          if (W.x !== prevMidX || W.y !== prevMidY) exR.routeMode |= 2;
        }
        return 1;
      }
      if (fix && (exR.routeMode & 0x20)) {
        this._delegateDirectFallback = true;
        exR.routeMode = (exR.routeMode & ~0xa8) | 0x40;
        F.routeFlags &= ~0xf0;
        if (this.routeSearch(F) && this.advanceRegionStep(F, W)) { exR.routeMode |= 0x82; return 1; }
      }
      if (navFix && F.ref !== this.fleet && (exR.routeMode & 0x20)) {
        exR.routeMode = (exR.routeMode & ~0xa8) | 0x40;
        F.routeFlags &= ~0xf0;
        if (this.routeSearch(F) && this.advanceRegionStep(F, W)) { exR.routeMode |= 0x82; return 1; }
      }
      if (navFix) exR.routeMode &= ~0x80;
      return 0;
    }
    if (exR.routeMode & 0x40) { if (exR.routeMode & 8) exR.routeMode |= 0x20; else this.routeSearch(F); }
    if (this.advanceRegionStep(F, W)) {
      if (navFix) exR.routeMode |= 0x82;
      return 1;
    }
    if (fix && (exR.routeMode & 0x20)) {
      this._delegateDirectFallback = true;
      exR.routeMode = (exR.routeMode & ~0xa8) | 0x40;
      F.routeFlags &= ~0xf0;
      if (this.routeSearch(F) && this.advanceRegionStep(F, W)) { exR.routeMode |= 0x82; return 1; }
    }
    if (navFix && F.ref !== this.fleet && (exR.routeMode & 0x20)) {
      exR.routeMode = (exR.routeMode & ~0xa8) | 0x40;
      F.routeFlags &= ~0xf0;
      if (this.routeSearch(F) && this.advanceRegionStep(F, W)) { exR.routeMode |= 0x82; return 1; }
    }
    if (navFix) exR.routeMode &= ~0x80;
    return 0;
  },

  wayTarget(F: FleetView, W: SeaPointRef): 0 | 1 {
    if (getFleetRouteExtra(F).routeMode & 0x20) {
      const b = F.mission;
      if ((b <= 3 || b === 9) && this.inRegion(F.destX, F.destY) && this.landAt(F.destX, F.destY)) {
        this.nearSea(F, W); F.destX = W.x; F.destY = W.y;
      }
      W.x = F.destX; W.y = F.destY;
    } else { const n = F.getRoutePts(F.routeFlags & 7); W.x = this.nodePosition(n).x; W.y = this.nodePosition(n).y; }
    return this.inRegion(W.x, W.y);
  },

  wrapX(fx: number, si: number): number {
    if (fx < 0x2d0) { if (si >= 0x5a0) si -= 0x870; } else if (fx >= 0x5a0) { if (si < 0x2d0) si += 0x870; }
    return si;
  },

  edgeTarget(F: FleetView, W: SeaPointRef): 0 | 1 {
    const fx = seaS16(F.x), fy = seaS16(F.y), fm = fx % 0x2d0;
    const si = this.wrapX(fx, seaS16(W.x));
    if (this.navFixEnabled()) {
      const wy = seaS16(W.y);
      const tryEdge = (nx: number, ny: number): 0 | 1 => {
        if (ny < 0 || ny >= 0x438) return 0;
        const wx = ((nx % 0x870) + 0x870) % 0x870;
        if (this.safeWorldLandAt(wx, ny)) return 0;
        W.x = wx; W.y = ny; return 1;
      };
      if (fm === 0 && fx > si) return tryEdge(fx - 2, fy);
      if (fm === 0x2ce && si > fx) return tryEdge(fx + 2, fy);
      if (fy === 0 && wy < fy) return tryEdge(fx, fy - 2);
      if (fy === 0x436 && wy > fy) return tryEdge(fx, fy + 2);
      if (F.ref !== this.fleet) {
        const left = seaS16(this.item * 0x2d0 + this.bufOriginX), top = seaS16(this.bufOriginY);
        const relX = seaS16(fx - left), relY = seaS16(fy - top);
        if (relX <= 0 && si < left && tryEdge(left - 2, fy)) return 1;
        if (relX >= 70 && si >= left + 72 && tryEdge(left + 72, fy)) return 1;
        if (relY <= 0 && wy < top && tryEdge(fx, top - 2)) return 1;
        if (relY >= 70 && wy >= top + 72 && tryEdge(fx, top + 72)) return 1;
      }
      return 0;
    }
    if (fm === 0 && fx > si) { W.x = fx - 2; return 1; }
    if (fm === 0x2ce && si > fx) { W.x = fx + 2; return 1; }
    if (fy === 0 && seaS16(W.y) < fy) { W.y = fy - 2; return 1; }
    if (fy === 0x436 && seaS16(W.y) > fy) { W.y = fy + 2; return 1; }
    return 0;
  },

  clipTarget(F: FleetView, W: SeaPointRef): 0 | 1 {
    const left = seaS16(this.item * 0x2d0 + this.bufOriginX), top = seaS16(this.bufOriginY);
    const fx = seaS16(F.x), fy = seaS16(F.y);
    let si = this.wrapX(fx, seaS16(W.x)), di = seaS16(W.y);
    const q = (a: number, b: number, c: number): number => Math.trunc(seaS16(Math.imul(a, b)) / seaS16(c));
    if (left > si) { di = seaS16(di + q(fy - di, left - si, fx - si)); si = left; }
    else if (left + 0x48 <= si) { di = seaS16(di + q(fy - di, left - si + 0x46, fx - si)); si = left + 0x46; }
    if (top > di) { si = seaS16(si + q(fx - si, top - di, fy - di)); di = top; }
    else if (top + 0x48 <= di) { si = seaS16(si + q(fx - si, top - di + 0x46, fy - di)); di = top + 0x46; }
    W.x = si; W.y = di;
    return this.inRegion(W.x, W.y);
  },

  nearSea(f: number | FleetView, W: SeaPointRef): 0 | 1 {
    const F = this.asFleet(f), D = [0, -2, 0, 2, 2, 0, -2, 0, -1, -2, 1, -2, 2, -1, 2, 1, -1, 2, 1, 2, -2, -1, -2, 1];
    const useSmart = this.navFixEnabled() && this.inRegion(F.x, F.y);
    if (!useSmart) {
      for (let i = 0; i < 12; i++) {
        W.x = F.destX + D[2 * i]; W.y = F.destY + D[2 * i + 1];
        if (!this.inRegion(W.x, W.y) || this.landAt(W.x, W.y)) continue;
        if (this.pathField(F, W)) return 1;
      }
      return 0;
    }
    let best: { x: number; y: number; pc: number; d2: number } | null = null;
    for (let i = 0; i < 12; i++) {
      const wx = ((seaS16(F.destX) + D[2 * i]) % 0x870 + 0x870) % 0x870;
      const wy = seaS16(F.destY) + D[2 * i + 1];
      if (!this.inRegion(wx, wy) || this.landAt(wx, wy)) continue;
      if (!this.pathField(F, { x: wx, y: wy })) continue;
      const pc = this._lastPathCost ?? 0;
      const d2 = this.wrapDist2(F.x, F.y, wx, wy);
      if (!best || pc < best.pc || (pc === best.pc && d2 < best.d2)) best = { x: wx, y: wy, pc, d2 };
    }
    if (best) { W.x = best.x; W.y = best.y; return 1; }
    for (let r = 3; r <= 6; r++) {
      let bestWide: { x: number; y: number; pc: number; d2: number } | null = null;
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const wx = ((seaS16(F.destX) + dx) % 0x870 + 0x870) % 0x870;
          const wy = seaS16(F.destY) + dy;
          if (!this.inRegion(wx, wy) || this.landAt(wx, wy)) continue;
          if (!this.pathField(F, { x: wx, y: wy })) continue;
          const pc = this._lastPathCost ?? 0;
          const d2 = this.wrapDist2(F.x, F.y, wx, wy);
          if (!bestWide || pc < bestWide.pc || (pc === bestWide.pc && d2 < bestWide.d2)) {
            bestWide = { x: wx, y: wy, pc, d2 };
          }
        }
      }
      if (bestWide) { W.x = bestWide.x; W.y = bestWide.y; return 1; }
    }
    W.x = F.destX + D[22]; W.y = F.destY + D[23];
    return 0;
  },

  pathStaysInsideRegion(F: FleetView, target: SeaPointRef): boolean {
    const buf = this.pathBuf!, D = NAVIGATION_STEPS;
    const left = (this.item * 0x2d0 + this.bufOriginX) & 0xffff, top = this.bufOriginY & 0xffff;
    const sx = (F.x - left) & 0xff, sy = (F.y - top) & 0xff;
    const tx = (target.x - left) & 0xff, ty = (target.y - top) & 0xff;
    const marginOk = (px: number, py: number): boolean => {
      const wx = (this.bufOriginX + px) % 0x2d0, wy = this.bufOriginY + py;
      const cx = Math.max(0, Math.min(0x1b, (Math.trunc(wx / 24) % 30) - 1));
      const cy = Math.max(0, Math.min(0x2a, Math.trunc(wy / 24) - 1));
      const relTx = tx + this.bufOriginX - cx * 24, relTy = ty + this.bufOriginY - cy * 24;
      const minX = cx === 0 ? 0 : 2, maxX = cx === 0x1b ? 72 : 70;
      const minY = cy === 0 ? 0 : 2, maxY = cy === 0x2a ? 72 : 70;
      return relTx >= minX && relTx < maxX && relTy >= minY && relTy < maxY;
    };
    if (!marginOk(sx, sy)) return false;
    if (sx === tx && sy === ty) return true;
    const cur = this._lastPathEntryCell ?? (sy * 72 + sx);
    let px = cur % 72, py = Math.floor(cur / 72);
    for (let step = 0; step < 256; step++) {
      if (!marginOk(px, py)) return false;
      if (px === tx && py === ty) return true;
      let bestV = buf[py * 72 + px], nx = px, ny = py;
      for (let k = 0; k < 8; k++) {
        const qx = px + D[k].dx, qy = py + D[k].dy;
        if (qx < 0 || qx >= 72 || qy < 0 || qy >= 72) continue;
        const v = buf[qy * 72 + qx];
        if (v < bestV) { bestV = v; nx = qx; ny = qy; }
      }
      if (nx === px && ny === py) break;
      px = nx; py = ny;
    }
    return false;
  },

  tryDirectInRegionDest(F: FleetView): boolean {
    if (!this.inRegion(F.destX, F.destY)) return false;
    const exR = getFleetRouteExtra(F);
    let target: SeaPointRef = { x: F.destX, y: F.destY };
    if ((F.mission <= 3 || F.mission === 9) && this.landAt(F.destX, F.destY)) {
      const tmp = this.ptLocal(F.destX, F.destY);
      if (!this.nearSea(F, tmp)) return false;
      target = { x: tmp.x, y: tmp.y };
    }
    if (!this.pathField(F, target)) return false;
    if (!this.pathStaysInsideRegion(F, target)) return false;
    F.routeFlags &= ~0xf0;
    exR.routeMode = (exR.routeMode & 0xbf) | 0x28;
    return true;
  },

  nearestNode(px: number, py: number): number {
    const N = this.nodes.length;
    let best = 0xffffffff, bi = 0xffff;
    for (let i = N - 1; i >= 0 && best !== 0; i--) {
      const dx = seaS16((this.nodePosition(i).x) - px), dy = seaS16(this.nodePosition(i).y - py);
      let si = dx;
      if (dx > 0x438) si = seaS16(si - 0x870); else if (si < -0x438) si = seaS16(si + 0x870);
      const d = (dy * dy + si * si) >>> 0;
      if (d < best) { best = d; bi = i; }
    }
    return (best === 0 ? 0x8000 : 0) | bi;
  },

  routeSearch(F: FleetView): number {
    const N = this.nodes, AE = [0x80, 0x40, 0x20, 0x10], exR = getFleetRouteExtra(F);
    const fix = this.heroFixDelegate(F);
    const navFix = this.navFixEnabled();
    if ((fix && !this._delegateDirectFallback) || (!fix && navFix && F.ref !== this.fleet)) {
      if (this.inRegion(F.x, F.y) && this.tryDirectInRegionDest(F)) return 1;
    }
    const link = (n: number, k: number): number => N[n]?.links[k] ?? 65535;
    const cost = (n: number, k: number): number => N[n]?.costs[k] ?? 0;
    const s0 = this.nearestNode(F.x, F.y), start = s0 & 0x7fff;
    const goal = this.nearestNode(F.destX, F.destY) & 0x7fff;
    if ((s0 & 0x8000) && start === goal) { exR.routeMode |= 0x28; return 1; }
    if (fix || navFix) {
      const heroOnly = F.ref === this.fleet;
      const count = N.length;
      const bestCost = new Float64Array(count).fill(Infinity), nextHop = new Int32Array(count).fill(-1);
      bestCost[goal] = 0;
      const q = [goal], inQ = new Uint8Array(count); inQ[goal] = 1;
      while (q.length) {
        const u = q.shift()!; inQ[u] = 0;
        const cu = bestCost[u];
        for (let k = 0; k < 4; k++) {
          const nb = link(u, k);
          if (nb === 0xffff || nb >= count) continue;
          if (heroOnly && nb !== start && !isExploreLocationNodeMarked(this.m, nb)) continue;
          let w = cost(u, k);
          for (let j = 0; j < 4; j++) if (link(nb, j) === u) { w = cost(nb, j); break; }
          const nc = cu + w;
          if (nc < bestCost[nb]) {
            bestCost[nb] = nc; nextHop[nb] = u;
            if (!inQ[nb]) { q.push(nb); inQ[nb] = 1; }
          }
        }
      }
      let entry = -1, bestScore = Infinity;
      if (this.inRegion(F.x, F.y)) {
        for (let i = 0; i < count; i++) {
          if (!Number.isFinite(bestCost[i])) continue;
          const nx = this.nodePosition(i).x, ny = this.nodePosition(i).y;
          if (!this.inRegion(nx, ny)) continue;
          if (!this.pathField(F, { x: nx, y: ny })) continue;
          const score = (this._lastPathCost ?? 0) * 2.15 + bestCost[i];
          if (score < bestScore) { bestScore = score; entry = i; }
        }
      }
      if (entry < 0) {
        if (Number.isFinite(bestCost[start])) {
          entry = start;
          const n1 = nextHop[start];
          if (n1 >= 0 && !(s0 & 0x8000)) {
            const sx = this.nodePosition(start).x, sy = this.nodePosition(start).y;
            const nx1 = this.nodePosition(n1).x, ny1 = this.nodePosition(n1).y;
            const dot = this.wrapDeltaX(F.x, sx) * this.wrapDeltaX(F.x, nx1) + (seaS16(sy) - seaS16(F.y)) * (seaS16(ny1) - seaS16(F.y));
            if (dot <= 0 && this.wrapDist2(F.x, F.y, nx1, ny1) <= this.wrapDist2(sx, sy, nx1, ny1) * 1.2) entry = n1;
          }
        } else {
          seaTodo("232a6 路线搜寻失败");
        }
      }
      if (entry >= 0) {
        const ex = this.nodePosition(entry).x, ey = this.nodePosition(entry).y;
        if (ex === F.x && ey === F.y) {
          if (entry === goal) { exR.routeMode = (exR.routeMode & 0xbf) | 0x28; return 1; }
          if (nextHop[entry] >= 0) entry = nextHop[entry];
        }
        const path: number[] = [];
        let cur = entry;
        while (cur >= 0 && path.length < 4) {
          path.push(cur);
          if (cur === goal) break;
          cur = nextHop[cur];
        }
        let slot = F.routeFlags & 7;
        for (let g = 0; g < 4 && (AE[slot & 3] & F.routeFlags); g++) slot = (slot + 1) & 3;
        for (let i = 0; i < path.length; i++, slot = (slot + 1) & 3) {
          if ((F.routeFlags & 0xf0) === 0xf0) break;
          F.routeFlags |= AE[slot & 3];
          F.setRoutePts(slot, path[i]);
          if (path[i] === goal) { exR.routeMode |= 8; break; }
        }
      }
      exR.routeMode &= 0xbf;
      return 1;
    }
    const E: Array<{ flags: number; node: number; cost: number }> = [{ flags: 0, node: goal, cost: 0 }];
    const vis = new Int16Array(0x300).fill(-1);
    vis[goal] = 0;
    const hero = F.ref === this.fleet;
    let head = 0, found = 0;
    while (!found && head < E.length) {
      const h = E[head];
      if (h.node === start) break;
      for (let k = 0, mask = 8; k < 4; k++, mask >>= 1) {
        if (h.flags & mask) continue;
        const nb = link(h.node, k); if (nb === 0xffff) continue;
        const c = (cost(h.node, k) + h.cost) & 0xffff;
        if (hero && !isExploreLocationNodeMarked(this.m, nb)) continue;
        h.flags |= mask;
        let rm = 8; for (let j = 0; j < 64 && link(nb, j) !== h.node; j++) rm = (rm >> 1) & 0xff;
        if (vis[nb] < 0) {
          vis[nb] = E.length; E.push({ flags: rm, node: nb, cost: c });
          if (nb === start) { found = 1; break; }
        } else { const e = E[vis[nb]]; e.flags |= rm; if (seaS16(e.cost) > seaS16(c)) e.cost = c; }
      }
      head++;
    }
    const path: number[] = [];
    if (!(s0 & 0x8000)) path.push(start);
    let cur = start;
    while (cur !== goal && path.length < 4) {
      if (vis[cur] < 0) { seaTodo("232a6 路线搜寻失败 (原版读到堆叠上的残值)"); break; }
      const e = E[vis[cur]];
      let k = 0;
      for (let mask = 8; k < 4; k++, mask >>= 1) {
        if (!(e.flags & mask)) continue;
        const nb = link(e.node, k), v = vis[nb];
        if (v >= 0 && ((cost(e.node, k) + E[v].cost) & 0xffff) === e.cost) break;
      }
      cur = link(e.node, k);
      path.push(cur);
    }
    let slot = F.routeFlags & 7;
    for (let g = 0; g < 4 && (AE[slot & 3] & F.routeFlags); g++) slot = (slot + 1) & 3;
    for (let i = 0; i < path.length; i++, slot = (slot + 1) & 3) {
      if ((F.routeFlags & 0xf0) === 0xf0) break;
      F.routeFlags |= AE[slot & 3];
      F.setRoutePts(slot, path[i]);
      if (path[i] === goal) { exR.routeMode |= 8; break; }
    }
    exR.routeMode &= 0xbf;
    return 1;
  },

  windFactor(relativeHeading: number, buildLevel: number): number {
    return sailingWindFactor(relativeHeading, buildLevel);
  },

  // 314eb
  shipSpeedAt(h: number, wStr: number, wDir: number): number {
    const m = this.m;
    const k = Math.abs(wDir - h) & 0xff, beat = k >= 3 && k <= 5;
    let best = 0xc8, fore = 0;
    for (let i = 0; i < 10; i++) {
      const S = heroShipSlot(m, i), M = m.crewSlot(i);
      if ((S.flags & 0x30) !== 0x10) continue;
      const ship = m.ship(S.ship), Ty = m.shipType(ship.type);
      const P = m.person(M.captain);
      let ws: number;
      if (!(ship.flags & 0x10)) { ws = wStr < 3 ? 3 : wStr; fore = (fore - 1) & 0xff; } else ws = wStr;
      let v = Math.trunc(seaS16(Math.imul((this.windFactor(k, Ty.buildLevel) * S.propulsion) & 0xffff, ws)) / 150) & 0xff;
      const q = Math.trunc(Math.imul(M.lookRatio, seaS16(S.crew)) / Ty.minCrew);
      v = Math.trunc(((seaUmin(100, q & 0xffff) * v) & 0xffff) / 100) & 0xff;
      const pct = Math.trunc(seaS16(Math.imul(100, seaS16(M.loadTotal))) / seaS16(Ty.capacity));
      const c = seaUmin(0x96, (0xb4 - pct) & 0xffff);
      v = Math.floor(((v * c) & 0xffff) / 100) & 0xff;
      const a = seaS16(Math.imul(P.navLevel, v));
      const b7 = seaUmin(30, (Math.trunc(a / 10) + v) & 0xffff) & 0xff;
      let sp = seaUmin(40, Math.trunc(((P.getStats(1) * b7) & 0xffff) / 75) & 0xffff) & 0xff;
      if (beat) sp = Math.trunc((S.turn * sp) / 100) & 0xff;
      if (sp < best) best = sp;
    }
    if (best < 2) best = 2;
    return !wStr && !fore ? 0 : best;
  },

  findReachableRegionWaypoint(F: FleetView, W: SeaPointRef): 0 | 1 {
    const D = NAVIGATION_STEPS;
    const left = (this.item * 0x2d0 + this.bufOriginX) & 0xffff, top = this.bufOriginY & 0xffff;
    const sx = (F.x - left) & 0xff, sy = (F.y - top) & 0xff;
    if (sx >= 72 || sy >= 72) return 0;
    const tgt = this.ptLocal(W.x, W.y);
    this.wayTarget(F, tgt);
    const tx = seaS16(tgt.x), ty = seaS16(tgt.y);
    const land = new Uint8Array(72 * 72);
    for (let y = 0; y < 72; y++) for (let x = 0; x < 72; x++) land[y * 72 + x] = this.mapBuf[y * 0x60 + x] >= 0x34 ? 1 : 0;
    const runBfs = (allowNarrow: boolean): { dist: Int16Array; q: number[] } => {
      const dist = new Int16Array(72 * 72).fill(-1);
      const q = [sy * 72 + sx];
      dist[sy * 72 + sx] = 0;
      let head = 0;
      while (head < q.length) {
        const cur = q[head++], x = cur % 72, y = Math.floor(cur / 72), d = dist[cur];
        for (let k = 0; k < 8; k++) {
          const nx = x + D[k].dx, ny = y + D[k].dy;
          if (nx < 0 || nx >= 72 || ny < 0 || ny >= 72) continue;
          const n = ny * 72 + nx;
          if (dist[n] >= 0 || land[n]) continue;
          if (!allowNarrow && ((nx + 1 < 72 && land[n + 1]) || (ny + 1 < 72 && land[n + 72]) || (nx + 1 < 72 && ny + 1 < 72 && land[n + 73]))) continue;
          dist[n] = d + 1;
          q.push(n);
        }
      }
      return { dist, q };
    };
    let res = runBfs(false);
    if (res.q.length <= 1) res = runBfs(true);
    if (res.q.length <= 1) return 0;
    const pickBest = (cells: number[]): { x: number; y: number; score: number } | null => {
      let bestScore = Infinity, bestX = -1, bestY = -1;
      for (const idx of cells) {
        const px = idx % 72, py = Math.floor(idx / 72);
        if (px === sx && py === sy) continue;
        const wx = (left + px) % 0x870, wy = top + py;
        const score = Math.hypot(this.wrapDeltaX(wx, tx), ty - seaS16(wy)) + res.dist[idx] * 0.25;
        if (score < bestScore) { bestScore = score; bestX = wx; bestY = wy; }
      }
      return bestX >= 0 ? { x: bestX, y: bestY, score: bestScore } : null;
    };
    let best: { x: number; y: number; score: number } | null = null;
    const isBlockedInsideRegion = this.inRegion(tx, ty);
    if (!isBlockedInsideRegion || this.navFixEnabled()) {
      const edges = res.q.filter(idx => {
        const px = idx % 72, py = Math.floor(idx / 72);
        return px === 0 || px >= 70 || py === 0 || py >= 70;
      });
      best = pickBest(edges);
      if (!best && !isBlockedInsideRegion) {
        res = runBfs(true);
        const edges1 = res.q.filter(idx => {
          const px = idx % 72, py = Math.floor(idx / 72);
          return px === 0 || px >= 70 || py === 0 || py >= 70;
        });
        best = pickBest(edges1);
      }
    }
    if (!best) best = pickBest(res.q);
    if (!best) return 0;
    W.x = best.x; W.y = best.y;
    return 1;
  },

  recoverDelegateRoute(F: FleetView): void {
    this._heroAutoCellKey = null;
    this._heroAutoDir = -1;
    const exR = getFleetRouteExtra(F);
    exR.routeMode = (exR.routeMode & ~0xa8) | 0x42;
    F.routeFlags &= ~0xf0;
    this.routeSearch(F);
  },

  bfsNextStepDir(f: number | FleetView, targetOpt: SeaPointRef | null = null): number {
    const F = this.asFleet(f), T = targetOpt ?? this.midPt(F);
    if (!this.pathField(F, T)) {
      const alt = this.ptLocal(T.x, T.y);
      if (!this.findReachableRegionWaypoint(F, alt) || !this.pathField(F, alt)) return -1;
    }
    const buf = this.pathBuf!, D = NAVIGATION_STEPS;
    const left = (this.item * 0x2d0 + this.bufOriginX) & 0xffff, top = this.bufOriginY & 0xffff;
    const sx = seaS16(F.x - left), sy = seaS16(F.y - top);
    if (sx < 0 || sx >= 72 || sy < 0 || sy >= 72) return -1;
    let best = buf[sy * 72 + sx], bd = -1;
    for (let k = 0; k < 8; k++) {
      const nx = sx + D[k].dx, ny = sy + D[k].dy;
      if (nx < 0 || nx >= 72 || ny < 0 || ny >= 72) continue;
      const w = buf[ny * 72 + nx];
      if (w < best) { best = w; bd = k; }
    }
    if (bd < 0) return -1;
    return this.headingFromDelta(D[bd].dx, D[bd].dy);
  },
} satisfies ThisType<SeaScene>;

export type RoutingMethods = typeof routingMethods;
