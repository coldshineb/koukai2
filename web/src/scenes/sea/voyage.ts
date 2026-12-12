// scenes/sea/voyage.ts — SeaScene: 固定航线委托、每日补给、出海与画面
// 这组方法由 sea.ts 的 mixinMethods 挂到 SeaScene.prototype 上； 方法里的 this 即 SeaScene（ThisType）。
import type { SeaScene } from "../sea.ts";
import { DOCK_OFFSETS } from "../../data/sea_rules.ts";
import type { FleetView } from "../../model/schema_views.ts";
import { dailySupplyCost } from "../../domain/fleet.ts";
import { withSaveBlocked } from "../../game/save_guard.ts";
import { WorldConst, appendTradeLog, discoverWorldCellIfUnseen, fleetByRef, heroFleet, heroOrDockSlot, heroShipSlot } from "../../model/world_helpers.ts";
import { FleetFlag, SeaFlag2, ShipSlotFlag, SeaItemFlag, Weather, ItemId, PortRegion, GameConst } from "../../model/flags.ts";
import { SEA_WORLD_W, SEA_WORLD_H, SEA_CELL, SEA_CELL_COLS, SEA_CELL_ROWS, SEA_PAGE_W, SEA_PAGE_COLS, SEA_BUF_W, SEA_BUF_MAX_COL, SEA_BUF_MAX_ROW, isDockTile } from "../../data/sea_map.ts";

export const voyageMethods = {

  heroFixDelegate(f: number | FleetView): boolean {
    const F = this.asFleet(f);
    return Boolean(this.c.prefs?.fixDelegateRoute) && F.ref === this.fleet;
  },

  navFixEnabled(): boolean {
    return Boolean(this.c.prefs?.fixDelegateRoute);
  },

  wrapDeltaX(ax: number, bx: number): number {
    let d = bx - ax;
    if (d > SEA_WORLD_W / 2) d -= SEA_WORLD_W;
    else if (d < -SEA_WORLD_W / 2) d += SEA_WORLD_W;
    return d;
  },

  _wrapFloatDeltaX(ax: number, bx: number): number {
    let d = bx - ax;
    if (d > SEA_WORLD_W / 2) d -= SEA_WORLD_W;
    else if (d < -SEA_WORLD_W / 2) d += SEA_WORLD_W;
    return d;
  },

  wrapDist2(ax: number, ay: number, bx: number, by: number): number {
    const dx = this.wrapDeltaX(ax, bx), dy = by - ay;
    return dx * dx + dy * dy;
  },

  resetDelegateRouteState(portId: number | null | undefined): void {
    this._delegatedPortId = portId;
    this._delegateDirectFallback = false;
    this._lastDirectCheckKey = null;
    this._heroAutoCellKey = null;
    this._heroAutoDir = -1;
  },

  stopNavigation(): void {
    const g = this.m.globals;
    g.seaFlags2 = (g.seaFlags2 & ~SeaFlag2.AUTO_MASK) | SeaFlag2.STOPPED;
    this.resetDelegateRouteState(null);
  },

  resolveDelegatedPortId(F: FleetView): number | null {
    const m = this.m, g = m.globals;
    if (!(g.seaFlags2 & SeaFlag2.AUTO_MASK)) return null;
    if (this._delegatedPortId !== undefined) return this._delegatedPortId;
    if (!(g.seaFlags2 & SeaFlag2.DELEGATED) || F.mission !== 0) return null;
    for (let i = 0; i < WorldConst.TOTAL_PORTS; i++) {
      const P = m.port(i);
      if (P.x === F.destX && P.y === F.destY) return i;
    }
    let found: number | null = null;
    for (let i = 0; i < WorldConst.TOTAL_PORTS; i++) {
      const P = m.port(i);
      if (!(P.region & PortRegion.DISCOVERED)) continue;
      if (Math.abs(this.wrapDeltaX(F.destX, P.x)) <= 2 && Math.abs(P.y - F.destY) <= 2) {
        if (found !== null) return null;
        found = i;
      }
    }
    return found;
  },

  isAtTargetDockRing(F: FleetView, pid: number | null): boolean {
    if (pid === null || pid === undefined || pid < 0 || pid >= WorldConst.TOTAL_PORTS) return false;
    const R = this.m.port(pid), T = DOCK_OFFSETS;
    const dx = this.wrapDeltaX(F.x, R.x), dy = R.y - F.y;
    if (!T.some(offset => offset.dx === dx && offset.dy === dy)) return false;
    if (!this.map) return true;
    const fRef = F.ref;
    let cx = (Math.trunc(this.wx(fRef) / SEA_CELL) % SEA_PAGE_COLS) - 1, cy = (Math.trunc(this.wy(fRef) / SEA_CELL) % SEA_CELL_ROWS) - 1;
    cx = cx < 0 ? 0 : cx > SEA_BUF_MAX_COL ? SEA_BUF_MAX_COL : cx; cy = cy < 0 ? 0 : cy > SEA_BUF_MAX_ROW ? SEA_BUF_MAX_ROW : cy;
    const rx = (this.wx(fRef) % SEA_PAGE_W) - SEA_CELL * cx, ry = this.wy(fRef) - SEA_CELL * cy;
    const x = dx + rx, y = dy + ry;
    if (x < 0 || x >= SEA_BUF_W || y < 0 || y >= SEA_BUF_W) return false;
    const t = this.map[y * SEA_BUF_W + x];
    return isDockTile(t);
  },
  asFleet(f: number | FleetView): FleetView { return typeof f === "number" ? fleetByRef(this.m, f) : f; },
  present(i: number): boolean { return (heroOrDockSlot(this.m, i).flags & ShipSlotFlag.STATE_MASK) === ShipSlotFlag.ACTIVE; },

  wx(fRef: number): number { return fleetByRef(this.m, fRef).x; },

  wy(fRef: number): number { return fleetByRef(this.m, fRef).y; },

  // 出港 (码头 之后)
  dailySupply(isFood: boolean): void {
    const m = this.m;
    const key = isFood ? "food" : "water";
    const rate = isFood ? m.party.foodRation : m.party.waterRation;
    const landed = !!(m.globals.seaFlags2 & SeaFlag2.LANDED_MASK);
    const ships = this.b.fleetSlots();
    for (const i of ships) {
      const need = dailySupplyCost(heroShipSlot(m, i).crew, rate, landed);
      const own = m.crewSlot(i);
      let missing = Math.max(0, need - own[key]);
      own[key] -= need - missing;
      // 本船余量不足时按舰队顺序补足，士气和逃亡只结算一次。
      for (const j of ships) {
        if (!missing) break;
        if (j === i) continue;
        const other = m.crewSlot(j);
        const take = Math.min(missing, other[key]);
        other[key] -= take;
        missing -= take;
      }
      if (missing === need) this.starve(i);
      else this.applyRationMorale(i, rate);
    }
  },

  foodDaily(): void { this.dailySupply(true); },
  waterDaily(): void { this.dailySupply(false); },

  applyRationMorale(i: number, rate: number): void {
    const m = this.m;
    const M = m.crewSlot(i);
    const P = m.person(M.captain);
    const v = 100 - Math.floor(P.getStats(0) / 5) - rate;
    const d = Math.trunc(v / (v > 0 ? 5 : 10));
    let mo = M.morale - d;
    mo = mo < 0 ? 0 : mo > 100 ? 100 : mo;
    M.morale = mo;
    if (mo < 20) this.desert(i);
  },

  starve(i: number): void {
    const M = this.m.crewSlot(i);
    M.morale = M.morale - Math.min(16, M.morale);
    if (M.morale < 20) this.desert(i);
  },

  desert(i: number): void {
    const m = this.m, M = m.crewSlot(i), S = heroShipSlot(m, i), n = S.crew;
    if (M.morale >= 20) return;
    const loss = Math.trunc(((20 - M.morale) * n) / 100) + 1;
    S.crew = S.crew - Math.min(loss, S.crew);
  },

  // 仅在码头确认出航时结算。读档、海战返回和海图传送只进入海上场景。
  async departFromPort(days: number): Promise<boolean> {
    const m = this.m, g = m.globals, pid = g.port;
    if (pid === null) return false;
    return withSaveBlocked(this.c, async () => {
      const fl = heroFleet(m), port = m.port(pid);
      const dx = this.wrapDeltaX(fl.x, port.x), dy = port.y - fl.y;
      // 正常靠港保留原泊位。预设可能在港口陆格上，旧档也可能还在上一港。
      if (!DOCK_OFFSETS.some(off => off.dx === dx && off.dy === dy) || this.safeWorldLandAt(fl.x, fl.y)) {
        const berth = this.findPortSeaCoord(port.x, port.y);
        if (!berth) return false;
        [fl.x, fl.y] = berth;
        fl.subX = fl.subY = 0;
      }
      appendTradeLog(m, this.c.rt!, 1, days, 0, 0, pid);
      g.daysAtSea = 0;
      fl.dir = 8;
      fl.flags = (fl.flags & ~FleetFlag.IN_PORT) | FleetFlag.AT_SEA;
      g.seaFlags2 &= ~(SeaFlag2.STOPPED | SeaFlag2.AUTO_MASK);
      this.foodDaily();
      this.waterDaily();
      await this.enterSea({ fromPort: true });
      g.lastPort = null;
      return true;
    });
  },

  // 进入海上
  async enterSea(opts: { immediate?: boolean; fromPort?: boolean } = {}): Promise<void> {
    const palette = this.c.palette!;
    const m = this.m, g = m.globals;
    if (palette.ending) { await palette.fadeBlack(); return; }
    this.seaItemFlags = 0;
    for (let i = 0; i < GameConst.INV_SLOTS; i++) { const v = m.inventory(i); if (v === ItemId.TELESCOPE) this.seaItemFlags |= SeaItemFlag.TELESCOPE; else if (v === ItemId.CAT) this.seaItemFlags |= SeaItemFlag.CAT; }
    g.port = null;
    const heroFl = heroFleet(m);
    // 预设、旧存档和港内换船都可能留下旧战力，首次海上 AI 判定前按现有船位重算。
    this.b.fleetRecalc();
    const heroX = heroFl.x;
    const heroY = heroFl.y;
    const heroItem = Math.trunc(heroX / SEA_PAGE_W);
    if (Math.trunc(this.worldViewX / SEA_PAGE_W) !== heroItem || Math.abs(heroX - this.worldViewX) > 24) {
      this.worldViewX = Math.max(heroItem * SEA_PAGE_W, Math.min(heroItem * SEA_PAGE_W + SEA_PAGE_W - SEA_CELL, heroX - 11));
    }
    if (Math.abs(heroY - this.worldViewY) > 24) {
      this.worldViewY = Math.max(0, Math.min(SEA_WORLD_H - SEA_CELL, heroY - 11));
    }
    this.item = heroItem;
    const immediate = !!opts.immediate;
    if (!immediate) await palette.fadeBlack();
    this.ui.stage.releasePortStageCaches();
    if (immediate) await this.ui.stage.preloadSeaAssets?.();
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
    this.needle = null;
    this.resetSeaInterp();
    if ((g.weather & Weather.KIND_MASK) === 1) this.stormSound();
    if (!immediate) await palette.fadeToTarget();
  },

  stormSound(): void { this.c.sfx?.voice(0x0c5a); this.c.sfx?.note(0x30); },

  // ================= 画面 =================

  seaMonth(): void {
    if (this.port !== null) return;
  },

  regionOf(): number {
    const F = this.fleet;
    let cx = (Math.trunc(this.wx(F) / SEA_CELL) % SEA_PAGE_COLS) - 1, cy = (Math.trunc(this.wy(F) / SEA_CELL) % SEA_CELL_ROWS) - 1;
    cx = cx < 0 ? 0 : cx > SEA_BUF_MAX_COL ? SEA_BUF_MAX_COL : cx; cy = cy < 0 ? 0 : cy > SEA_BUF_MAX_ROW ? SEA_BUF_MAX_ROW : cy;
    this.bufOriginX = SEA_CELL * cx; this.bufOriginY = SEA_CELL * cy;
    return 30 * cy + cx;
  },

  decodeRegion(region: number): void {
    this._decodedItem = this.item;
    this.wm.decode(this.m.st, this.item, region, this.seaBuf);
  },

  explore(): void {
    const m = this.m, F = this.fleet;
    const cx0 = (Math.trunc(this.wx(F) / SEA_CELL) + (SEA_CELL_COLS - 1)) % SEA_CELL_COLS;
    let ry = Math.trunc(this.wy(F) / 24) - 1;
    for (let k = 0; k < 3; k++, ry++) {
      if (ry < 0 || ry >= SEA_CELL_ROWS) continue;
      for (let j = 0, cx = cx0; j < 3; j++, cx = (cx + 1) % SEA_CELL_COLS) discoverWorldCellIfUnseen(m, cx, ry);
    }
  },

  fleetsRegion(): void { if (!this.c.noFleets) this.ai.regionChange(); },

  viewOffset(): void {
    this.viewBufOffset = (this.worldViewY - this.bufOriginY) * SEA_BUF_W + (this.worldViewX % SEA_PAGE_W) - this.bufOriginX;
  },

  seaView(): void {
    const region = this.regionOf();
    if (this.region !== region) { this.region = region; this.decodeRegion(region); this.fleetsRegion(); this.explore(); }
    this.viewOffset();
    this.clearCache();
    this.seaPanel();
  },
} satisfies ThisType<SeaScene>;

export type VoyageMethods = typeof voyageMethods;
