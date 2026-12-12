// scenes/sea/routing.ts — SeaScene: 航线节点、自动舰向与区域路径搜索
// 这组方法由 sea.ts 的 mixinMethods 挂到 SeaScene.prototype 上； 方法里的 this 即 SeaScene（ThisType）。
import type { SeaScene } from "../sea.ts";
import { DOCK_OFFSETS, NAVIGATION_STEPS, HEADING_BY_DELTA } from "../../data/sea_rules.ts";
import { sailingWindFactor } from "../../data/fleet_tables.ts";
import type { FleetView } from "../../model/schema_views.ts";
import { getFleetRouteExtra, heroShipSlot, isExploreLocationNodeMarked } from "../../model/world_helpers.ts";
import { warnOnce } from "../../platform/warn_once.ts";
import type { SeaPointRef } from "./types.ts";
import { RouteMode, RouteFlag, ShipSlotFlag, ShipFlag } from "../../model/flags.ts";
import { SEA_WORLD_W, SEA_WORLD_H, SEA_CELL, SEA_PAGE_W, SEA_PAGE_COLS, SEA_BUF_W, SEA_BUF_INNER, SEA_BUF_MAX_COL, SEA_BUF_MAX_ROW, SeaTile } from "../../data/sea_map.ts";

/** nearestNode() 结果里的标志：船正好停在这个节点上 */
const NEAREST_EXACT = 0x8000;

/** 从一个或多个可航行的水格出发，求局部连通水域和步数。 */
function reachableWater(land: Uint8Array, starts: number[], allowNarrow = false) {
  const size = SEA_BUF_INNER, dist = new Int16Array(size * size).fill(-1);
  const q = starts.slice();
  for (const cell of q) dist[cell] = 0;
  for (let head = 0; head < q.length; head++) {
    const cur = q[head], x = cur % size, y = Math.floor(cur / size);
    for (const { dx, dy } of NAVIGATION_STEPS) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;
      const n = ny * size + nx;
      if (dist[n] >= 0 || land[n]) continue;
      if (!allowNarrow && ((nx + 1 < size && land[n + 1]) || (ny + 1 < size && land[n + size])
          || (nx + 1 < size && ny + 1 < size && land[n + size + 1]))) continue;
      dist[n] = dist[cur] + 1;
      q.push(n);
    }
  }
  return { dist, q };
}

export const routingMethods = {

  midPt(f: number | FleetView): SeaPointRef {
    const F = this.asFleet(f);
    return { get x() { return F.midX; }, set x(v) { F.midX = v; }, get y() { return F.midY; }, set y(v) { F.midY = v; } };
  },

  ptLocal(x: number, y: number): SeaPointRef {
    const o = { _x: x, _y: y, get x() { return this._x; }, set x(v) { this._x = v; }, get y() { return this._y; }, set y(v) { this._y = v; } };
    return o;
  },

  nodePosition(id: number): SeaPointRef {
    const node = this.nodes[id];
    return { x: node?.x ?? 0, y: node?.y ?? 0 };
  },

  headingFromDelta(dx: number, dy: number): number {
    return HEADING_BY_DELTA[dy + 1]?.[dx + 1] ?? 8;
  },

  autoSteer(f: number | FleetView): number {
    const F = this.asFleet(f), exR = getFleetRouteExtra(F);
    if (F.x === F.destX && F.y === F.destY) return 8;
    if (!this.route(F)) return 0xff;                                       // 失败
    let tx: number, ty: number;
    if (exR.routeMode & RouteMode.TO_MIDPOINT) { tx = F.midX; ty = F.midY; }
    else if (exR.routeMode & RouteMode.TO_DESTINATION) { tx = F.destX; ty = F.destY; }
    else { const n = F.getRoutePts(F.routeFlags & RouteFlag.NODE_MASK); tx = this.nodePosition(n).x; ty = this.nodePosition(n).y; }
    const fx = F.x, fy = F.y;
    if (this.navFixEnabled()) tx = this.wrapX(fx, tx);
    const fixHero = this.heroFixDelegate(F);
    const cellKey = fixHero ? `${fx},${fy},${tx},${ty},${exR.routeMode & (RouteMode.TO_DESTINATION | RouteMode.TO_MIDPOINT)}` : null;
    if (fixHero && !(exR.routeMode & RouteMode.RESET_LINE) && this._heroAutoCellKey === cellKey && this._heroAutoDir >= 0 && this._heroAutoDir <= 7) {
      return this._heroAutoDir;
    }
    const distX = Math.abs(fx - tx), distY = Math.abs(fy - ty);
    let ex: number, ey: number;
    if (exR.routeMode & RouteMode.RESET_LINE) {
      const span = fixHero && distY >= distX ? distY : distX;
      exR.routeErr = -Math.trunc(span / 2);
      exR.routeMode &= ~RouteMode.RESET_LINE;
    }
    if (distY < distX) {
      ex = Math.sign(tx - fx);
      const e = exR.routeErr + distY; exR.routeErr = e;
      if (e < 0) ey = 0; else { exR.routeErr = e - distX; ey = Math.sign(ty - fy); }
    } else {
      ey = Math.sign(ty - fy);
      const e = exR.routeErr + distX; exR.routeErr = e;
      if (e < 0) ex = 0; else { exR.routeErr = e - distY; ex = Math.sign(tx - fx); }
    }
    const dir = this.headingFromDelta(ex, ey);
    if (fixHero) {
      this._heroAutoCellKey = cellKey;
      this._heroAutoDir = dir;
    }
    return dir;
  },

  route(f: number | FleetView): number {
    const F = this.asFleet(f), exR = getFleetRouteExtra(F);
    const node = F.routeFlags & RouteFlag.NODE_MASK, n = F.getRoutePts(node);
    const nx = this.nodePosition(n).x, ny = this.nodePosition(n).y;
    if (nx === F.x && ny === F.y) this.nextNode(F, node);
    else if (this.navFixEnabled() && !(exR.routeMode & RouteMode.TO_DESTINATION) && (F.routeFlags & RouteFlag.NODES_LEFT)) {
      const multiLeft = ((F.routeFlags & RouteFlag.NODES_LEFT) & ((F.routeFlags & RouteFlag.NODES_LEFT) - RouteFlag.NODE_STEP)) !== 0;
      if ((multiLeft || !(exR.routeMode & RouteMode.FINAL_NODE)) && Math.abs(this.wrapDeltaX(F.x, nx)) <= 2 && Math.abs(ny - F.y) <= 2) {
        if (!this.inRegion(nx, ny) || this.pathField(F, { x: nx, y: ny })) {
          this.nextNode(F, node);
          exR.routeMode &= ~RouteMode.TO_MIDPOINT;
        }
      }
    }
    if (this.inRegion(F.x, F.y)) return this.regionRoute(F);
    exR.routeMode &= ~RouteMode.TO_MIDPOINT;
    if (!(exR.routeMode & RouteMode.NODES_USED_UP)) return 1;
    if (exR.routeMode & RouteMode.FINAL_NODE) { exR.routeMode |= RouteMode.TO_DESTINATION; return 1; }
    return this.routeSearch(F);
  },

  nextNode(F: FleetView, node: number): void {
    const AE = [0x80, 0x40, 0x20, 0x10], exR = getFleetRouteExtra(F);
    let c = F.routeFlags & ~AE[node] & 0xffff;
    c = (c & ~RouteFlag.NODE_MASK) | ((node + 1) & 3) | RouteFlag.NODE_ADVANCED;
    F.routeFlags = c;
    if (!(c & RouteFlag.NODES_LEFT)) exR.routeMode |= RouteMode.NODES_USED_UP;
  },

  inRegion(x: number, y: number): 0 | 1 {
    const dx = x - (this.item * SEA_PAGE_W + this.bufOriginX), dy = y - this.bufOriginY;
    return dx >= 0 && dx < SEA_BUF_INNER && dy >= 0 && dy < SEA_BUF_INNER ? 1 : 0;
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
    if (fix && !(exR.routeMode & RouteMode.TO_DESTINATION) && !this._delegateDirectFallback) {
      const close = Math.abs(this.wrapDeltaX(F.x, F.destX)) <= 22 && Math.abs(F.destY - F.y) <= 22 ? 1 : 0;
      const regKey = ((this.item << 16) | this.region | (close << 24)) >>> 0;
      if (this._lastDirectCheckKey !== regKey) {
        this._lastDirectCheckKey = regKey;
        if (this.tryDirectInRegionDest(F)) exR.routeMode &= ~RouteMode.TO_MIDPOINT;
      }
    }
    if (navFix && (exR.routeMode & RouteMode.TO_MIDPOINT)) {
      const stale = (W.x === 0 && W.y === 0) || this.safeWorldLandAt(W.x, W.y)
        || Math.abs(this.wrapDeltaX(F.x, W.x)) > 74 || Math.abs(W.y - F.y) > 74;
      if (stale) exR.routeMode &= ~RouteMode.TO_MIDPOINT;
    }
    if (!(exR.routeMode & RouteMode.TO_MIDPOINT)) exR.routeMode |= (RouteMode.RESET_LINE | RouteMode.TO_MIDPOINT);
    else {
      const atMid = W.x === F.x && W.y === F.y;
      const nearMid = navFix && (W.x !== F.destX || W.y !== F.destY) && Math.abs(this.wrapDeltaX(F.x, W.x)) <= 1 && Math.abs(W.y - F.y) <= 1;
      if (!atMid && !nearMid) return 1;
      const prevMidX = W.x, prevMidY = W.y;
      if (nearMid && !atMid) exR.routeMode &= ~RouteMode.TO_MIDPOINT;
      const node = F.routeFlags & RouteFlag.NODE_MASK, n = F.getRoutePts(node);
      if ((this.nodePosition(n).x) === F.x && this.nodePosition(n).y === F.y) this.nextNode(F, node);
      if (exR.routeMode & RouteMode.NODES_USED_UP) {
        if (exR.routeMode & RouteMode.FINAL_NODE) exR.routeMode |= RouteMode.TO_DESTINATION;
        else if (!this.routeSearch(F)) return 0;
      }
      if (this.advanceRegionStep(F, W)) {
        if (navFix) {
          exR.routeMode |= RouteMode.TO_MIDPOINT;
          if (W.x !== prevMidX || W.y !== prevMidY) exR.routeMode |= RouteMode.RESET_LINE;
        }
        return 1;
      }
      if (fix && (exR.routeMode & RouteMode.TO_DESTINATION)) {
        this._delegateDirectFallback = true;
        exR.routeMode = (exR.routeMode & ~(RouteMode.FINAL_NODE | RouteMode.TO_DESTINATION | RouteMode.TO_MIDPOINT)) | RouteMode.NODES_USED_UP;
        F.routeFlags &= ~RouteFlag.NODES_LEFT;
        if (this.routeSearch(F) && this.advanceRegionStep(F, W)) { exR.routeMode |= (RouteMode.RESET_LINE | RouteMode.TO_MIDPOINT); return 1; }
      }
      if (navFix && F.ref !== this.fleet && (exR.routeMode & RouteMode.TO_DESTINATION)) {
        exR.routeMode = (exR.routeMode & ~(RouteMode.FINAL_NODE | RouteMode.TO_DESTINATION | RouteMode.TO_MIDPOINT)) | RouteMode.NODES_USED_UP;
        F.routeFlags &= ~RouteFlag.NODES_LEFT;
        if (this.routeSearch(F) && this.advanceRegionStep(F, W)) { exR.routeMode |= (RouteMode.RESET_LINE | RouteMode.TO_MIDPOINT); return 1; }
      }
      if (navFix) exR.routeMode &= ~RouteMode.TO_MIDPOINT;
      return 0;
    }
    if (exR.routeMode & RouteMode.NODES_USED_UP) {
      if (exR.routeMode & RouteMode.FINAL_NODE) exR.routeMode |= RouteMode.TO_DESTINATION;
      else if (!this.routeSearch(F)) return 0;
    }
    if (this.advanceRegionStep(F, W)) {
      if (navFix) exR.routeMode |= (RouteMode.RESET_LINE | RouteMode.TO_MIDPOINT);
      return 1;
    }
    if (fix && (exR.routeMode & RouteMode.TO_DESTINATION)) {
      this._delegateDirectFallback = true;
      exR.routeMode = (exR.routeMode & ~(RouteMode.FINAL_NODE | RouteMode.TO_DESTINATION | RouteMode.TO_MIDPOINT)) | RouteMode.NODES_USED_UP;
      F.routeFlags &= ~RouteFlag.NODES_LEFT;
      if (this.routeSearch(F) && this.advanceRegionStep(F, W)) { exR.routeMode |= (RouteMode.RESET_LINE | RouteMode.TO_MIDPOINT); return 1; }
    }
    if (navFix && F.ref !== this.fleet && (exR.routeMode & RouteMode.TO_DESTINATION)) {
      exR.routeMode = (exR.routeMode & ~(RouteMode.FINAL_NODE | RouteMode.TO_DESTINATION | RouteMode.TO_MIDPOINT)) | RouteMode.NODES_USED_UP;
      F.routeFlags &= ~RouteFlag.NODES_LEFT;
      if (this.routeSearch(F) && this.advanceRegionStep(F, W)) { exR.routeMode |= (RouteMode.RESET_LINE | RouteMode.TO_MIDPOINT); return 1; }
    }
    if (navFix) exR.routeMode &= ~RouteMode.TO_MIDPOINT;
    return 0;
  },

  wayTarget(F: FleetView, W: SeaPointRef): 0 | 1 {
    if (getFleetRouteExtra(F).routeMode & RouteMode.TO_DESTINATION) {
      const b = F.mission;
      if ((b <= 3 || b === 9) && this.inRegion(F.destX, F.destY) && this.landAt(F.destX, F.destY)) {
        // 委托港口是持久目标，当前可达的靠港水格只作为局部航点。
        if (this.heroFixDelegate(F) && this.resolveDelegatedPortId(F) !== null) {
          W.x = F.destX; W.y = F.destY;
          return this.nearSea(F, W);
        }
        this.nearSea(F, W); F.destX = W.x; F.destY = W.y;
      }
      W.x = F.destX; W.y = F.destY;
    } else { const n = F.getRoutePts(F.routeFlags & RouteFlag.NODE_MASK); W.x = this.nodePosition(n).x; W.y = this.nodePosition(n).y; }
    return this.inRegion(W.x, W.y);
  },

  wrapX(fx: number, tx: number): number {
    if (fx < SEA_PAGE_W) { if (tx >= 2 * SEA_PAGE_W) tx -= SEA_WORLD_W; } else if (fx >= 2 * SEA_PAGE_W) { if (tx < SEA_PAGE_W) tx += SEA_WORLD_W; }
    return tx;
  },

  edgeTarget(F: FleetView, W: SeaPointRef): 0 | 1 {
    const fx = F.x, fy = F.y, fm = fx % SEA_PAGE_W;
    const targetX = this.wrapX(fx, W.x);
    if (this.navFixEnabled()) {
      const wy = W.y;
      const tryEdge = (nx: number, ny: number): 0 | 1 => {
        if (ny < 0 || ny >= SEA_WORLD_H) return 0;
        const wx = ((nx % SEA_WORLD_W) + SEA_WORLD_W) % SEA_WORLD_W;
        if (this.safeWorldLandAt(wx, ny)) return 0;
        W.x = wx; W.y = ny; return 1;
      };
      if (fm === 0 && fx > targetX) return tryEdge(fx - 2, fy);
      if (fm >= SEA_PAGE_W - 2 && targetX > fx) return tryEdge(fx + 2, fy);
      if (fy === 0 && wy < fy) return tryEdge(fx, fy - 2);
      if (fy === SEA_WORLD_H - 2 && wy > fy) return tryEdge(fx, fy + 2);
      if (F.ref !== this.fleet) {
        const left = this.item * SEA_PAGE_W + this.bufOriginX, top = this.bufOriginY;
        const relX = fx - left, relY = fy - top;
        if (relX <= 0 && targetX < left && tryEdge(left - 2, fy)) return 1;
        if (relX >= 70 && targetX >= left + 72 && tryEdge(left + 72, fy)) return 1;
        if (relY <= 0 && wy < top && tryEdge(fx, top - 2)) return 1;
        if (relY >= 70 && wy >= top + 72 && tryEdge(fx, top + 72)) return 1;
      }
      return 0;
    }
    if (fm === 0 && fx > targetX) { W.x = fx - 2; return 1; }
    if (fm === SEA_PAGE_W - 2 && targetX > fx) { W.x = fx + 2; return 1; }
    if (fy === 0 && W.y < fy) { W.y = fy - 2; return 1; }
    if (fy === SEA_WORLD_H - 2 && W.y > fy) { W.y = fy + 2; return 1; }
    return 0;
  },

  clipTarget(F: FleetView, W: SeaPointRef): 0 | 1 {
    const left = this.item * SEA_PAGE_W + this.bufOriginX, top = this.bufOriginY;
    const fx = F.x, fy = F.y;
    let x = this.wrapX(fx, W.x), y = W.y;
    const q = (a: number, b: number, c: number): number => Math.trunc((a * b) / c);
    if (left > x) { y = y + q(fy - y, left - x, fx - x); x = left; }
    else if (left + SEA_BUF_INNER <= x) { y = y + q(fy - y, left - x + SEA_BUF_INNER - 2, fx - x); x = left + SEA_BUF_INNER - 2; }
    if (top > y) { x = x + q(fx - x, top - y, fy - y); y = top; }
    else if (top + SEA_BUF_INNER <= y) { x = x + q(fx - x, top - y + SEA_BUF_INNER - 2, fy - y); y = top + SEA_BUF_INNER - 2; }
    W.x = x; W.y = y;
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
      const wx = ((F.destX + D[2 * i]) % SEA_WORLD_W + SEA_WORLD_W) % SEA_WORLD_W;
      const wy = F.destY + D[2 * i + 1];
      if (!this.inRegion(wx, wy) || this.landAt(wx, wy)) continue;
      if (!this.pathField(F, { x: wx, y: wy })) continue;
      const pc = this._lastPathCost ?? 0;
      const d2 = this.wrapDist2(F.x, F.y, wx, wy);
      if (!best || pc < best.pc || (pc === best.pc && d2 < best.d2)) best = { x: wx, y: wy, pc, d2 };
    }
    if (best) { W.x = best.x; W.y = best.y; return 1; }
    // 隔岸的近海可能正是出发港。交给航线节点绕行，不能用码头范围外的水格判定到达。
    if (this.heroFixDelegate(F) && this.resolveDelegatedPortId(F) !== null) return 0;
    for (let r = 3; r <= 6; r++) {
      let bestWide: { x: number; y: number; pc: number; d2: number } | null = null;
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const wx = ((F.destX + dx) % SEA_WORLD_W + SEA_WORLD_W) % SEA_WORLD_W;
          const wy = F.destY + dy;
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
    const left = this.item * SEA_PAGE_W + this.bufOriginX, top = this.bufOriginY;
    const sx = F.x - left, sy = F.y - top;
    const tx = target.x - left, ty = target.y - top;
    const marginOk = (px: number, py: number): boolean => {
      const wx = (this.bufOriginX + px) % SEA_PAGE_W, wy = this.bufOriginY + py;
      const cx = Math.max(0, Math.min(SEA_BUF_MAX_COL, (Math.trunc(wx / SEA_CELL) % SEA_PAGE_COLS) - 1));
      const cy = Math.max(0, Math.min(SEA_BUF_MAX_ROW, Math.trunc(wy / SEA_CELL) - 1));
      const relTx = tx + this.bufOriginX - cx * 24, relTy = ty + this.bufOriginY - cy * 24;
      const minX = cx === 0 ? 0 : 2, maxX = cx === SEA_BUF_MAX_COL ? 72 : 70;
      const minY = cy === 0 ? 0 : 2, maxY = cy === SEA_BUF_MAX_ROW ? 72 : 70;
      return relTx >= minX && relTx < maxX && relTy >= minY && relTy < maxY;
    };
    if (!marginOk(sx, sy)) return false;
    if (sx === tx && sy === ty) return true;
    const directSteps = Math.max(Math.abs(tx - sx), Math.abs(ty - sy));
    const hasNodesLeft = (F.routeFlags & RouteFlag.NODES_LEFT) !== 0;
    const cur = this._lastPathEntryCell ?? (sy * 72 + sx);
    let px = cur % 72, py = Math.floor(cur / 72);
    for (let step = 0; step < 256; step++) {
      if (!marginOk(px, py)) return false;
      if (px === tx && py === ty) return !hasNodesLeft || step <= directSteps + 10;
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
      const left = this.item * SEA_PAGE_W + this.bufOriginX, top = this.bufOriginY;
      const dx = this.wrapDeltaX(left, F.destX), dy = F.destY - top;
      if (dx < 4 || dx >= 68 || dy < 4 || dy >= 68) return false;
      const tmp = this.ptLocal(F.destX, F.destY);
      if (!this.nearSea(F, tmp)) return false;
      target = { x: tmp.x, y: tmp.y };
    }
    if (!this.pathField(F, target)) return false;
    if (!this.pathStaysInsideRegion(F, target)) return false;
    F.routeFlags &= ~RouteFlag.NODES_LEFT;
    exR.routeMode = (exR.routeMode & ~RouteMode.NODES_USED_UP) | (RouteMode.FINAL_NODE | RouteMode.TO_DESTINATION);
    return true;
  },

  nearestNode(px: number, py: number): number {
    const N = this.nodes.length;
    let best = 0xffffffff, bi = 0xffff;
    for (let i = N - 1; i >= 0 && best !== 0; i--) {
      const dx = (this.nodePosition(i).x) - px, dy = this.nodePosition(i).y - py;
      let wdx = dx;
      if (dx > SEA_WORLD_W / 2) wdx = wdx - SEA_WORLD_W; else if (wdx < -SEA_WORLD_W / 2) wdx = wdx + SEA_WORLD_W;
      const d = dy * dy + wdx * wdx;
      if (d < best) { best = d; bi = i; }
    }
    return (best === 0 ? NEAREST_EXACT : 0) | bi;
  },

  // 直线距离最近的航点可能与港口隔着陆地。从码头向外搜，不改动船位的地图缓冲。
  portApproachNode(px: number, py: number, nearest: number): number {
    const size = SEA_BUF_INNER, radius = size / 2;
    const left = px - radius, top = py - radius, land = new Uint8Array(size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      land[y * size + x] = this._worldCellTileLand(left + x, top + y);
    }
    const starts: number[] = [];
    for (const { dx, dy } of DOCK_OFFSETS) {
      const n = (radius + dy) * size + radius + dx;
      if (!land[n] && !land[n + 1] && !land[n + size] && !land[n + size + 1]) starts.push(n);
    }
    const { dist } = reachableWater(land, starts);
    let best = nearest, cost = Infinity;
    for (let i = 0; i < this.nodes.length; i++) {
      const node = this.nodes[i];
      const x = this.wrapDeltaX(left, node.x), y = node.y - top;
      if (x < 0 || x >= size - 1 || y < 0 || y >= size - 1 || dist[y * size + x] < 0) continue;
      if (i === nearest) return i;
      if (dist[y * size + x] < cost && isExploreLocationNodeMarked(this.m, i)) {
        best = i; cost = dist[y * size + x];
      }
    }
    return best;
  },

  hasOpenSeaApproach(F: FleetView): boolean {
    return DOCK_OFFSETS.some(offset => {
      const dx = this.wrapDeltaX(F.x, F.destX + offset.dx), dy = F.destY + offset.dy - F.y;
      const steps = Math.max(Math.abs(dx), Math.abs(dy));
      for (let i = 1; i <= steps; i++) {
        if (this.safeWorldLandAt(F.x + Math.round(dx * i / steps), F.y + Math.round(dy * i / steps))) return false;
      }
      return true;
    });
  },

  routeSearch(F: FleetView): number {
    const N = this.nodes, AE = [0x80, 0x40, 0x20, 0x10], exR = getFleetRouteExtra(F);
    // 寻路失败后保留重算标志，防止操舵继续读上一条路线的航点或中途点。
    const unavailable = () => {
      F.routeFlags &= ~RouteFlag.NODES_LEFT;
      exR.routeMode = (exR.routeMode & ~(RouteMode.TO_MIDPOINT | RouteMode.FINAL_NODE | RouteMode.TO_DESTINATION)) | RouteMode.NODES_USED_UP;
      return 0;
    };
    const fix = this.heroFixDelegate(F);
    const navFix = this.navFixEnabled();
    if ((fix && !this._delegateDirectFallback) || (!fix && navFix && F.ref !== this.fleet)) {
      if (this.inRegion(F.x, F.y) && this.tryDirectInRegionDest(F)) return 1;
    }
    const link = (n: number, k: number): number => N[n]?.links[k] ?? 65535;
    const cost = (n: number, k: number): number => N[n]?.costs[k] ?? 0;
    const s0 = this.nearestNode(F.x, F.y), start = s0 & ~NEAREST_EXACT;
    let goal = this.nearestNode(F.destX, F.destY) & ~NEAREST_EXACT;
    if (!N[start] || !N[goal]) return unavailable();
    if (fix && this.resolveDelegatedPortId(F) !== null) {
      const nearest = this.nodes[goal];
      const d2 = this.wrapDist2(nearest.x, nearest.y, F.destX, F.destY);
      if (d2 < SEA_BUF_INNER ** 2) {
        goal = this.portApproachNode(F.destX, F.destY, goal);
      } else if (!this._delegateDirectFallback && this.hasOpenSeaApproach(F)) {
        // 远洋小岛附近没有航点，沿途均为可航水域时无需绕去大陆沿岸。
        F.routeFlags &= ~RouteFlag.NODES_LEFT;
        exR.routeMode = (exR.routeMode & ~RouteMode.NODES_USED_UP) | RouteMode.FINAL_NODE | RouteMode.TO_DESTINATION;
        return 1;
      }
    }
    if ((s0 & NEAREST_EXACT) && start === goal) { exR.routeMode |= (RouteMode.FINAL_NODE | RouteMode.TO_DESTINATION); return 1; }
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
          if (n1 >= 0 && !(s0 & NEAREST_EXACT)) {
            const sx = this.nodePosition(start).x, sy = this.nodePosition(start).y;
            const nx1 = this.nodePosition(n1).x, ny1 = this.nodePosition(n1).y;
            const dot = this.wrapDeltaX(F.x, sx) * this.wrapDeltaX(F.x, nx1) + (sy - F.y) * (ny1 - F.y);
            if (dot <= 0 && this.wrapDist2(F.x, F.y, nx1, ny1) <= this.wrapDist2(sx, sy, nx1, ny1) * 1.2) entry = n1;
          }
        } else {
          return unavailable();
        }
      }
      if (entry >= 0) {
        const ex = this.nodePosition(entry).x, ey = this.nodePosition(entry).y;
        if (ex === F.x && ey === F.y) {
          if (entry === goal) { exR.routeMode = (exR.routeMode & ~RouteMode.NODES_USED_UP) | (RouteMode.FINAL_NODE | RouteMode.TO_DESTINATION); return 1; }
          if (nextHop[entry] >= 0) entry = nextHop[entry];
        }
        const path: number[] = [];
        let cur = entry;
        while (cur >= 0 && path.length < 4) {
          path.push(cur);
          if (cur === goal) break;
          cur = nextHop[cur];
        }
        let slot = F.routeFlags & RouteFlag.NODE_MASK;
        for (let g = 0; g < 4 && (AE[slot & 3] & F.routeFlags); g++) slot = (slot + 1) & 3;
        for (let i = 0; i < path.length; i++, slot = (slot + 1) & 3) {
          if ((F.routeFlags & RouteFlag.NODES_LEFT) === RouteFlag.NODES_LEFT) break;
          F.routeFlags |= AE[slot & 3];
          F.setRoutePts(slot, path[i]);
          if (path[i] === goal) { exR.routeMode |= RouteMode.FINAL_NODE; break; }
        }
      }
      exR.routeMode &= ~RouteMode.NODES_USED_UP;
      return 1;
    }
    const E: Array<{ flags: number; node: number; cost: number }> = [{ flags: 0, node: goal, cost: 0 }];
    const vis = new Int32Array(N.length).fill(-1);
    vis[goal] = 0;
    const hero = F.ref === this.fleet;
    let head = 0, found = 0;
    while (!found && head < E.length) {
      const h = E[head];
      if (h.node === start) break;
      for (let k = 0, mask = 8; k < 4; k++, mask >>= 1) {
        if (h.flags & mask) continue;
        const nb = link(h.node, k); if (nb >= N.length) continue;
        const c = cost(h.node, k) + h.cost;
        if (hero && nb !== start && !isExploreLocationNodeMarked(this.m, nb)) continue;
        h.flags |= mask;
        let rm = 8; for (let j = 0; j < 64 && link(nb, j) !== h.node; j++) rm = (rm >> 1) & 0xff;
        if (vis[nb] < 0) {
          vis[nb] = E.length; E.push({ flags: rm, node: nb, cost: c });
          if (nb === start) { found = 1; break; }
        } else { const e = E[vis[nb]]; e.flags |= rm; if (e.cost > c) e.cost = c; }
      }
      head++;
    }
    if (vis[start] < 0) return unavailable();
    const path: number[] = [];
    if (!(s0 & NEAREST_EXACT)) path.push(start);
    let cur = start;
    while (cur !== goal && path.length < 4) {
      const e = E[vis[cur]];
      let k = 0;
      for (let mask = 8; k < 4; k++, mask >>= 1) {
        if (!(e.flags & mask)) continue;
        const nb = link(e.node, k), v = vis[nb];
        if (v >= 0 && (cost(e.node, k) + E[v].cost) === e.cost) break;
      }
      if (k === 4) {
        warnOnce("无法还原海上路线的下一航点");
        return unavailable();
      }
      cur = link(e.node, k);
      path.push(cur);
    }
    let slot = F.routeFlags & RouteFlag.NODE_MASK;
    for (let g = 0; g < 4 && (AE[slot & 3] & F.routeFlags); g++) slot = (slot + 1) & 3;
    for (let i = 0; i < path.length; i++, slot = (slot + 1) & 3) {
      if ((F.routeFlags & RouteFlag.NODES_LEFT) === RouteFlag.NODES_LEFT) break;
      F.routeFlags |= AE[slot & 3];
      F.setRoutePts(slot, path[i]);
      if (path[i] === goal) { exR.routeMode |= RouteMode.FINAL_NODE; break; }
    }
    exR.routeMode &= ~RouteMode.NODES_USED_UP;
    return 1;
  },

  windFactor(relativeHeading: number, buildLevel: number): number {
    return sailingWindFactor(relativeHeading, buildLevel);
  },

  shipSpeedAt(h: number, wStr: number, wDir: number): number {
    const m = this.m;
    const k = Math.abs(wDir - h), beat = k >= 3 && k <= 5;
    let best = 200, fore = 0;
    for (let i = 0; i < 10; i++) {
      const S = heroShipSlot(m, i), M = m.crewSlot(i);
      if ((S.flags & ShipSlotFlag.STATE_MASK) !== ShipSlotFlag.ACTIVE) continue;
      const ship = m.ship(S.ship), Ty = m.shipType(ship.typeId);
      const P = m.person(M.captain);
      let ws: number;
      if (!(ship.flags & ShipFlag.LARGE)) { ws = wStr < 3 ? 3 : wStr; fore++; } else ws = wStr;
      let v = Math.trunc((this.windFactor(k, Ty.buildLevel) * S.propulsion * ws) / 150);
      const q = Math.trunc((M.lookRatio * S.crew) / Ty.minCrew);
      v = Math.trunc((Math.min(100, q) * v) / 100);
      const pct = Math.trunc((100 * M.loadTotal) / Ty.capacity);
      const c = Math.min(150, Math.max(0, 180 - pct));
      v = Math.floor((v * c) / 100);
      const a = P.navLevel * v;
      const b7 = Math.min(30, Math.trunc(a / 10) + v);
      let sp = Math.min(40, Math.trunc((P.getStats(1) * b7) / 75));
      if (beat) sp = Math.trunc((S.turn * sp) / 100);
      if (sp < best) best = sp;
    }
    if (best < 2) best = 2;
    return !wStr && !fore ? 0 : best;
  },

  findReachableRegionWaypoint(F: FleetView, W: SeaPointRef): 0 | 1 {
    const left = this.item * SEA_PAGE_W + this.bufOriginX, top = this.bufOriginY;
    const sx = F.x - left, sy = F.y - top;
    if (sx < 0 || sy < 0 || sx >= 72 || sy >= 72) return 0;
    const tgt = this.ptLocal(W.x, W.y);
    this.wayTarget(F, tgt);
    const tx = tgt.x, ty = tgt.y;
    const land = new Uint8Array(72 * 72);
    for (let y = 0; y < 72; y++) for (let x = 0; x < 72; x++) land[y * 72 + x] = this.mapBuf[y * SEA_BUF_W + x] >= SeaTile.LAND_MIN ? 1 : 0;
    const runBfs = (allowNarrow: boolean) => reachableWater(land, [sy * SEA_BUF_INNER + sx], allowNarrow);
    let res = runBfs(false);
    if (res.q.length <= 1) res = runBfs(true);
    if (res.q.length <= 1) return 0;
    const pickBest = (cells: number[]): { x: number; y: number; score: number } | null => {
      let bestScore = Infinity, bestX = -1, bestY = -1;
      for (const idx of cells) {
        const px = idx % 72, py = Math.floor(idx / 72);
        if (px === sx && py === sy) continue;
        const wx = (left + px) % SEA_WORLD_W, wy = top + py;
        const score = Math.hypot(this.wrapDeltaX(wx, tx), ty - wy) + res.dist[idx] * 0.25;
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
    exR.routeMode = (exR.routeMode & ~(RouteMode.FINAL_NODE | RouteMode.TO_DESTINATION | RouteMode.TO_MIDPOINT)) | (RouteMode.RESET_LINE | RouteMode.NODES_USED_UP);
    F.routeFlags &= ~RouteFlag.NODES_LEFT;
    this.routeSearch(F);
  },

  bfsNextStepDir(f: number | FleetView, targetOpt: SeaPointRef | null = null): number {
    const F = this.asFleet(f), T = targetOpt ?? this.midPt(F);
    if (!this.pathField(F, T)) {
      const alt = this.ptLocal(T.x, T.y);
      if (!this.findReachableRegionWaypoint(F, alt) || !this.pathField(F, alt)) return -1;
    }
    const buf = this.pathBuf!, D = NAVIGATION_STEPS;
    const left = this.item * SEA_PAGE_W + this.bufOriginX, top = this.bufOriginY;
    const sx = F.x - left, sy = F.y - top;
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
