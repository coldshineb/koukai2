// scenes/sea/voyage.ts — SeaScene: 固定航线委托、每日补给、出海与画面
// 这组方法由 sea.ts 的 mixinMethods 挂到 SeaScene.prototype 上； 方法里的 this 即 SeaScene（ThisType）。
import type { SeaScene } from "../sea.ts";
import { DOCK_OFFSETS } from "../../data/sea_rules.ts";
import type { CrewSlotView, FleetView } from "../../model/schema_views.ts";
import { WorldConst, discoverWorldCellIfUnseen, fleetByRef, getFoodRationPct, getWaterRationPct, heroFleet, heroOrDockSlot, heroShipSlot } from "../../model/world_helpers.ts";
import { seaS16, seaUmin } from "./util.ts";

export const voyageMethods = {

  heroFixDelegate(f: number | FleetView): boolean {
    const F = this.asFleet(f);
    return Boolean(this.c.prefs?.fixDelegateRoute) && F.ref === this.fleet;
  },

  navFixEnabled(): boolean {
    return Boolean(this.c.prefs?.fixDelegateRoute);
  },

  wrapDeltaX(ax: number, bx: number): number {
    let d = seaS16(bx) - seaS16(ax);
    if (d > 0x438) d -= 0x870;
    else if (d < -0x438) d += 0x870;
    return d;
  },

  _wrapFloatDeltaX(ax: number, bx: number): number {
    let d = bx - ax;
    if (d > 0x438) d -= 0x870;
    else if (d < -0x438) d += 0x870;
    return d;
  },

  wrapDist2(ax: number, ay: number, bx: number, by: number): number {
    const dx = this.wrapDeltaX(ax, bx), dy = seaS16(by) - seaS16(ay);
    return dx * dx + dy * dy;
  },

  resetDelegateRouteState(portId: number | null = null): void {
    this._delegatedPortId = portId;
    this._delegateDirectFallback = false;
    this._lastDirectCheckKey = null;
    this._heroAutoCellKey = null;
    this._heroAutoDir = -1;
  },

  resolveDelegatedPortId(F: FleetView): number | null {
    const m = this.m, g = m.globals;
    if (!(g.seaFlags2 & 0xc0)) return null;
    if (this._delegatedPortId !== undefined) return this._delegatedPortId;
    if (!(g.seaFlags2 & 0x80) || F.mission !== 0) return null;
    for (let i = 0; i < WorldConst.TOTAL_PORTS; i++) {
      const P = m.port(i);
      if (P.x === F.destX && P.y === F.destY) return i;
    }
    let found: number | null = null;
    for (let i = 0; i < WorldConst.TOTAL_PORTS; i++) {
      const P = m.port(i);
      if (!(P.region & WorldConst.PORT_DISCOVERED_BIT)) continue;
      if (Math.abs(this.wrapDeltaX(F.destX, P.x)) <= 2 && Math.abs(seaS16(P.y) - seaS16(F.destY)) <= 2) {
        if (found !== null) return null;
        found = i;
      }
    }
    return found;
  },

  isAtTargetDockRing(F: FleetView, pid: number | null): boolean {
    if (pid === null || pid === undefined || pid < 0 || pid >= WorldConst.TOTAL_PORTS) return false;
    const R = this.m.port(pid), T = DOCK_OFFSETS;
    const dx = this.wrapDeltaX(F.x, R.x), dy = seaS16(R.y) - seaS16(F.y);
    if (!T.some(offset => offset.dx === dx && offset.dy === dy)) return false;
    if (!this.map) return true;
    const fRef = F.ref;
    let cx = (Math.trunc(this.wx(fRef) / 24) % 30) - 1, cy = (Math.trunc(this.wy(fRef) / 24) % 45) - 1;
    cx = cx < 0 ? 0 : cx > 0x1b ? 0x1b : cx; cy = cy < 0 ? 0 : cy > 0x2a ? 0x2a : cy;
    const rx = seaS16((this.wx(fRef) % 0x2d0) - 24 * cx), ry = seaS16(this.wy(fRef) - 24 * cy);
    const x = dx + rx, y = dy + ry;
    if (x < 0 || x >= 0x60 || y < 0 || y >= 0x60) return false;
    const t = this.map[y * 0x60 + x];
    return t === 0x74 || t === 0x78;
  },
                  // [c2d4] (162e3, 地址兼容外部调用)
  asFleet(f: number | FleetView): FleetView { return typeof f === "number" ? fleetByRef(this.m, f) : f; },
           // [03f6]: 在港时是港口地图
  present(i: number): boolean { return (heroOrDockSlot(this.m, i).flags & 0x30) === 0x10; },

  loadSum(i: number): number { const S = heroOrDockSlot(this.m, i); return (this.b.cargoUsed(i) + S.guns + S.crew) & 0xffff; },
   // seg0:5d8b
  wx(fRef: number): number { return seaS16(fleetByRef(this.m, fRef).x); },

  wy(fRef: number): number { return seaS16(fleetByRef(this.m, fRef).y); },

  // ================= 出港 (码头 27a07 之后) =================
  dailySupply(isFood: boolean): void {
    const m = this.m;
    const amtOf = (cs: CrewSlotView): number => (isFood ? cs.food : cs.water);
    for (let i = 0; i < 10; i++) {
      if (!this.present(i)) continue;
      let found = 0xff;
      if (amtOf(m.crewSlot(i))) found = i;
      else for (let j = 0; j < 10; j++) if (this.present(j) && amtOf(m.crewSlot(j))) { found = j; break; }
      if (found !== 0xff) this.consume(found, i, isFood); else this.starve(i);
    }
  },

  foodDaily(): void { this.dailySupply(true); },
                          // 191e8
  waterDaily(): void { this.dailySupply(false); },
                        // 192a1

  // 19056 / 19109
  consume(found: number, i: number, isFood: boolean): void {
    const m = this.m;
    const fix = Boolean(this.c.prefs?.fixSupplyMorale);
    const sup = m.crewSlot(found);
    const M = fix ? m.crewSlot(i) : sup;
    const P = m.person(M.captain);
    const rate = isFood ? getFoodRationPct(m) : getWaterRationPct(m);
    const curAmt = isFood ? sup.food : sup.water;
    const div = (m.globals.seaFlags2 & 0x18) ? 200 : 100;
    const amt = seaUmin(Math.floor(((rate * heroShipSlot(m, i).crew) & 0xffff) / div) + 1, curAmt);
    if (isFood) sup.food = curAmt - amt; else sup.water = curAmt - amt;
    const v = seaS16(100 - Math.floor(P.getStats(0) / 5) - rate);
    const d = Math.trunc(v / (v > 0 ? 5 : 10));
    let mo = M.morale - d;
    mo = mo < 0 ? 0 : mo > 100 ? 100 : mo;
    M.morale = mo;
    if (mo < 0x14) this.desert(i);
  },

  // 191ba
  starve(i: number): void {
    const M = this.m.crewSlot(i);
    M.morale = M.morale - seaUmin(16, M.morale);
    if (M.morale < 0x14) this.desert(i);
  },

  // 19016
  desert(i: number): void {
    const m = this.m, M = m.crewSlot(i), S = heroShipSlot(m, i), n = seaS16(S.crew);
    if (this.c.prefs?.fixSupplyMorale && M.morale >= 0x14) return;
    const loss = (Math.trunc(Math.imul(20 - M.morale, n) / 100) + 1) & 0xffff;
    S.crew = S.crew - seaUmin(loss, S.crew);
  },

  // ================= 进入海上 seg0:851f =================
  async enterSea(opts: { immediate?: boolean; fromPort?: boolean } = {}): Promise<void> {
    const palette = this.c.palette!;
    const m = this.m, g = m.globals;
    if (palette.ending) { await palette.fadeBlack(); return; }
    this.seaItemFlags = 0;
    for (let i = 0; i < 0x14; i++) { const v = m.inventory(i); if (v === 0x18) this.seaItemFlags |= 0x80; else if (v === 0x19) this.seaItemFlags |= 0x40; }
    g.port = 0xff;
    const heroFl = heroFleet(m);
    const heroX = seaS16(heroFl.x);
    const heroY = seaS16(heroFl.y);
    const heroItem = Math.trunc(heroX / 0x2d0) & 0xff;
    if (Math.trunc(this.worldViewX / 0x2d0) !== heroItem || Math.abs(heroX - this.worldViewX) > 24) {
      this.worldViewX = Math.max(heroItem * 0x2d0, Math.min(heroItem * 0x2d0 + 0x2b8, heroX - 11));
    }
    if (Math.abs(heroY - this.worldViewY) > 24) {
      this.worldViewY = Math.max(0, Math.min(0x420, heroY - 11));
    }
    this.item = heroItem;
    const immediate = !!opts.immediate;
    if (!immediate) await palette.fadeBlack();
    this.ui.stage.releasePortStageCaches();
    if (this.map && this.map !== this.seaBuf) this.seaBuf.set(this.map.subarray(0, 0x2400));
    this.map = this.seaBuf; this.chipSetName = "seachip"; this.tileCache.clear();
    if (opts.fromPort) {
      this.resetDelegateRouteState(null);
      this.ai?.onPortDepart?.();
    }
    this.c.bgm.playSong(g.hero + 4);
    this.c.scr.clear();
    this.clearCache();
    this.region = 0xffff;
    this.seaView();
    palette.selectTimePalette(this.time, true, g.weather);
    if (immediate) { palette.cur.set(palette.target); palette.writeDAC(); }
    this.ui.stage.enterSea(this);
    this.seaPaused = false;
    this.seaPanel();
    this.needle = 0xff;
    this.resetSeaInterp();
    if ((g.weather & 15) === 1) this.stormSound();
    if (!immediate) await palette.fadeToTarget();
  },

  stormSound(): void { this.c.sfx?.voice(0x0c5a); this.c.sfx?.note(0x30); },

  // ================= 画面 =================


  seaMonth(): void {
    if (this.port !== 0xff) return;
  },

  regionOf(): number {
    const F = this.fleet;
    let cx = (Math.trunc(this.wx(F) / 24) % 30) - 1, cy = (Math.trunc(this.wy(F) / 24) % 45) - 1;
    cx = cx < 0 ? 0 : cx > 0x1b ? 0x1b : cx; cy = cy < 0 ? 0 : cy > 0x2a ? 0x2a : cy;
    this.bufOriginX = 24 * cx; this.bufOriginY = 24 * cy;
    return 30 * cy + cx;
  },

  decodeRegion(si: number): void {
    this._decodedItem = this.item & 0xff;
    this.wm.decode(this.m.st, this.item, si & 0xffff, this.seaBuf);
  },

  explore(): void {
    const m = this.m, F = this.fleet;
    const cx0 = (Math.trunc(this.wx(F) / 24) + 0x59) % 0x5a;
    let ry = Math.trunc(this.wy(F) / 24) - 1;
    for (let k = 0; k < 3; k++, ry++) {
      if (ry < 0 || ry >= 0x2d) continue;
      for (let j = 0, cx = cx0; j < 3; j++, cx = (cx + 1) % 0x5a) discoverWorldCellIfUnseen(m, cx, ry);
    }
  },

  fleetsRegion(): void { if (!this.c.noFleets) this.ai.regionChange(); },

  viewOffset(): void {
    this.viewBufOffset = ((this.worldViewY - this.bufOriginY) * 0x60 + (this.worldViewX % 0x2d0) - this.bufOriginX) & 0xffff;
  },

  seaView(): void {
    const si = this.regionOf();
    if (this.region !== si) { this.region = si; this.decodeRegion(si); this.fleetsRegion(); this.explore(); }
    this.viewOffset();
    this.clearCache();
    this.seaPanel();
  },
} satisfies ThisType<SeaScene>;

export type VoyageMethods = typeof voyageMethods;
