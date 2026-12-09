// scenes/sea.ts — 海上场景 (MAIN.EXE: 出海 seg0:851f、海上画面 6b30 / 6cfc / 8067、时间主循环的海上部分 1fd9:13c1 / 1afe8 / 2e09:38ec / 2e09:2f3d、
//   每日 195b6、天候 19a99 / 19f48)
// 与港口共用同一个场景对象 (SeaScene 继承 PortScene): 原版的地图窗口 (1fac)、图块缓存 cs:1b2c、地图缓冲 [03f6]、罗盘指针 [8c1d] 都是同一份
import type { GameContext, PortAssets } from "../core/context.ts";
import { PortScene } from "./port.ts";
import { Buildings } from "./buildings.ts";
import { Commands } from "./commands.ts";
import { seaNegotiate } from "./negotiate.ts";
import { NavalBattle } from "./battle.ts";
import { WorldMap } from "../decoders/worldmap.ts";
import { CellSelect, type CellSelectContext } from "../ui/dos/cellsel.ts";
import { FleetAI } from "../game/fleetai.ts";
import type { GameClock } from "../game/clock.ts";
import { MainExit } from "../game/endgame.ts";
import { Land } from "./land.ts";
import { DiscoveryFlag, FleetFlag, GameConst, SeaFlag2, SkillFlag } from "../model/flags.ts";
import type { CrewSlotView, FleetView, PersonView } from "../model/schema_views.ts";
import { TICK_MS } from "../core/sys.ts";
import {
  DIR8_ANGLES,
  HERO_TURN_RATE_RAD,
  NPC_TURN_RATE_RAD,
  SeaPhysicsWorld,
  angleToDir8,
  interpSpeedForAngle,
  normalizeAngle,
  wrapDeltaX,
} from "../game/sea_physics.ts";
import { ListSelect } from "../ui/dos/listsel.ts";
import {
  WorldConst,
  appendTradeLog,
  discoverWorldCellIfUnseen,
  fleetByAddr,
  fleetShipSlot,
  getFleetRouteExtra,
  getFoodRationPct,
  getPortEcoExtra,
  getSeaEncounter,
  getSeaEncounterIndex,
  getWaterRationPct,
  heroFleet,
  heroOrDockSlot,
  heroShipSlot,
  isExploreLocationNodeMarked,
  isWorldCellExplored,
  markExploreLocationNode,
  promoteUsedShipCache,
  readDsLowOrStateByte,
  setPartySalaryUnit,
  setSeaEncounterIndex,
  shiftUsedShipCache,
} from "../model/world_helpers.ts";
import { decodeCleanCstr, toSimp } from "../ui/text_util.ts";

const seaHex = (s: string): Uint8Array => {
  const b = Uint8Array.from((s.match(/../g) || []).map(h => parseInt(h, 16)));
  const o = new Uint8Array(b.length + 1);
  o.set(b);
  return o;
};
const seaS16 = (v: number): number => (v << 16) >> 16;
const seaS8 = (v: number): number => (v << 24) >> 24;
const seaUmin = (a: number, b: number): number => ((a & 0xffff) > (b & 0xffff) ? b & 0xffff : a & 0xffff);   // seg0:4d7c
const seaUmax = (a: number, b: number): number => ((a & 0xffff) < (b & 0xffff) ? b & 0xffff : a & 0xffff);   // seg0:4d87
const seaSgn = (v: number): number => (v < 0 ? -1 : v > 0 ? 1 : 0);                                          // seg0:4dde
const seaWarned = new Set<string>();
const seaTodo = (n: string): void => {
  if (!seaWarned.has(n)) {
    seaWarned.add(n);
    console.warn("尚未移植: " + n);
  }
};
const seaNowMs = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now());

export interface LandSite {
  x: number;
  y: number;
}

export interface SeaJsonData {
  str: Record<string, string>;
  months: string[];
  nodeCount: number;
  statNames: string[];
  tab: {
    dock12: number[];
    shipDir: number[];
    buttons: number[];
    dir3: number[];
    dirX: number[];
    dirY: number[];
    path8: number[];
    windSpeed: number[];
    usedShips: number[];
    usedShips2: number[];
    landDX: number[];
    landDY: number[];
    chartX: number[];
    [key: string]: number[];
  };
  [key: string]: unknown;
}

export interface SeaPointRef {
  x: number;
  y: number;
}

export interface SeaInterpState {
  accumMs: number;
  lastWallMs: number;
  stepMs: number;
  prev: Map<number, [number, number]>;
  curr: Map<number, [number, number]>;
  pendingPrev: Map<number, [number, number]>;
  rawPrev: Map<number, [number, number]>;
  rawCurr: Map<number, [number, number]>;
  rawPendingPrev: Map<number, [number, number]>;
  seq: number;
  stepStartMs: number;
  steerSnapHero: [number, number] | null;
  rawSteerSnapHero: [number, number] | null;
}

export interface SeaStatsSummary {
  turn: number;
  prop: number;
  minDur: number;
  loadPct: number;
  sight: number;
  sightPct: number;
  crewSum: number;
  maxCrewSum: number;
  morale: number;
  water: number;
  food: number;
  lumber: number;
  ammo: number;
  daysAtSea: number;
}

export interface SeaLandInfo {
  landed: boolean;
  count: number;
  validIndices: number[];
  discoveryName: string;
}

export class SeaScene extends PortScene {
  SJ: SeaJsonData;
  SS: Record<string, Uint8Array>;
  seaMonths: Uint8Array[];
  wm: WorldMap;
  seaBuf: Uint8Array;
  region: number;
  item: number;
  bda6: number;
  bdaa: number;
  speed: number;
  sight: number;
  a9c8: number;
  bda8: number;
  btnX: number;
  btnY: number;
  _delegatedPortId: number | null | undefined;
  _delegateDirectFallback: boolean;
  _lastDirectCheckKey: number | null;
  _lastPathCost: number;
  _lastPathEntryCell: number;
  _heroAutoCellKey: string | null;
  _heroAutoDir: number;
  _heroStuckTicks: number;
  _heroTileTicks: number;
  _heroLastKey: string | null;
  _heroLastTileKey: string | null;
  _seaInterp?: SeaInterpState;
  _seaSubStepsThisFrame = 0;
  physics: SeaPhysicsWorld = new SeaPhysicsWorld();
  _continuousOverride?: boolean;
  _decodedItem = -1;
  _seaStats?: SeaStatsSummary;
  _pendingTeleportPort?: number;
  _validLandIndices: number[] | null = null;
  fleetAI?: FleetAI;
  clock?: GameClock;
  pathBuf?: Uint16Array;
  landFlag = 1;
  landVisitId = 0;
  landSite?: LandSite;
  nationNames?: Uint8Array[];
  fleetTypes?: Uint8Array[];
  headNames?: Uint8Array[];
  dsLow?: Uint8Array;

  constructor(ctx: GameContext, P: PortAssets) {
    super(ctx, P);
    const S = P.sea as unknown as SeaJsonData;                             // assets/data/sea.json (tools/extract_sea.py)
    this.SJ = S;
    this.SS = Object.fromEntries(Object.entries(S.str).map(([k, v]) => [k, seaHex(v)]));
    this.seaMonths = S.months.map(seaHex);                                 // DS:8af0 月份字符串
    this.wm = new WorldMap(P.worldmap as Uint8Array, S as unknown as ConstructorParameters<typeof WorldMap>[1]);
    this.seaBuf = new Uint8Array(0x2400);                                  // [03f4]:[03f6]
    this.region = 0xffff; this.item = 0xff; this.bda6 = 0; this.bdaa = 0;  // DS 初值: [06c8] = FFFF、[06ca] = FF、[bda6] = [bdaa] = 0
    this.speed = 0; this.sight = 0; this.a9c8 = 0; this.bda8 = 0; this.btnX = 0; this.btnY = 0;
    this._delegatedPortId = undefined;
    this._delegateDirectFallback = false;
    this._lastDirectCheckKey = null;
    this._lastPathCost = 0;
    this._lastPathEntryCell = 0;
    this._heroAutoCellKey = null;
    this._heroAutoDir = -1;
    this._heroStuckTicks = 0;
    this._heroTileTicks = 0;
    this._heroLastKey = null;
    this._heroLastTileKey = null;
  }

  heroFixDelegate(f: number | FleetView): boolean {
    const F = this.asFleet(f);
    return Boolean(this.c.prefs?.fixDelegateRoute) && F.addr === this.fleet;
  }

  navFixEnabled(): boolean {
    return Boolean(this.c.prefs?.fixDelegateRoute);
  }

  wrapDeltaX(ax: number, bx: number): number {
    let d = seaS16(bx) - seaS16(ax);
    if (d > 0x438) d -= 0x870;
    else if (d < -0x438) d += 0x870;
    return d;
  }

  _wrapFloatDeltaX(ax: number, bx: number): number {
    let d = bx - ax;
    if (d > 0x438) d -= 0x870;
    else if (d < -0x438) d += 0x870;
    return d;
  }

  wrapDist2(ax: number, ay: number, bx: number, by: number): number {
    const dx = this.wrapDeltaX(ax, bx), dy = seaS16(by) - seaS16(ay);
    return dx * dx + dy * dy;
  }

  resetDelegateRouteState(portId: number | null = null): void {
    this._delegatedPortId = portId;
    this._delegateDirectFallback = false;
    this._lastDirectCheckKey = null;
    this._heroAutoCellKey = null;
    this._heroAutoDir = -1;
    this._heroStuckTicks = 0;
    this._heroTileTicks = 0;
    this._heroLastKey = null;
    this._heroLastTileKey = null;
  }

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
  }

  isAtTargetDockRing(F: FleetView, pid: number | null): boolean {
    if (pid === null || pid === undefined || pid < 0 || pid >= WorldConst.TOTAL_PORTS) return false;
    const R = this.m.port(pid), T = this.SJ.tab.dock12;
    const dx = this.wrapDeltaX(F.x, R.x), dy = seaS16(R.y) - seaS16(F.y);
    let inRing = false;
    for (let k = 0; k < 12; k++) {
      if (T[2 * k] === dx && T[2 * k + 1] === dy) { inRing = true; break; }
    }
    if (!inRing) return false;
    if (!this.map) return true;
    const fAddr = F.addr;
    let cx = (Math.trunc(this.wx(fAddr) / 24) % 30) - 1, cy = (Math.trunc(this.wy(fAddr) / 24) % 45) - 1;
    cx = cx < 0 ? 0 : cx > 0x1b ? 0x1b : cx; cy = cy < 0 ? 0 : cy > 0x2a ? 0x2a : cy;
    const rx = seaS16((this.wx(fAddr) % 0x2d0) - 24 * cx), ry = seaS16(this.wy(fAddr) - 24 * cy);
    const x = dx + rx, y = dy + ry;
    if (x < 0 || x >= 0x60 || y < 0 || y >= 0x60) return false;
    const t = this.map[y * 0x60 + x];
    return t === 0x74 || t === 0x78;
  }

  get fleet(): number { return heroFleet(this.m).addr; }                  // [c2d4] (162e3, 地址兼容外部调用)
  asFleet(f: number | FleetView): FleetView { return typeof f === "number" ? fleetByAddr(this.m, f) : f; }
  get b(): Buildings { return (this.buildings ??= new Buildings(this)); }
  get ai(): FleetAI { return (this.fleetAI ??= new FleetAI(this)); }     // 舰队 AI (game/fleetai.ts)
  get mapBuf(): Uint8Array { return this.map || this.seaBuf; }           // [03f6]: 在港时是港口地图
  present(i: number): boolean { return (heroOrDockSlot(this.m, i).flags & 0x30) === 0x10; }
  loadSum(i: number): number { const S = heroOrDockSlot(this.m, i); return (this.b.cargoUsed(i) + S.guns + S.crew) & 0xffff; }   // seg0:5d8b
  wx(fAddr: number): number { return seaS16(fleetByAddr(this.m, fAddr).x); }
  wy(fAddr: number): number { return seaS16(fleetByAddr(this.m, fAddr).y); }
  get vx1006(): number { return seaS16(this.m.globals.seaViewX); }
  set vx1006(v: number) { this.m.globals.seaViewX = v; }
  get vy1008(): number { return seaS16(this.m.globals.seaViewY); }
  set vy1008(v: number) { this.m.globals.seaViewY = v; }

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
  }

  foodDaily(): void { this.dailySupply(true); }                          // 191e8
  waterDaily(): void { this.dailySupply(false); }                        // 192a1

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
  }

  // 191ba
  starve(i: number): void {
    const M = this.m.crewSlot(i);
    M.morale = M.morale - seaUmin(16, M.morale);
    if (M.morale < 0x14) this.desert(i);
  }

  // 19016
  desert(i: number): void {
    const m = this.m, M = m.crewSlot(i), S = heroShipSlot(m, i), n = seaS16(S.crew);
    if (this.c.prefs?.fixSupplyMorale && M.morale >= 0x14) return;
    const loss = (Math.trunc(Math.imul(20 - M.morale, n) / 100) + 1) & 0xffff;
    S.crew = S.crew - seaUmin(loss, S.crew);
  }

  // ================= 进入海上 seg0:851f =================
  async enterSea(opts: { immediate?: boolean; fromPort?: boolean } = {}): Promise<void> {
    const palette = this.c.palette!, sys = this.c.sys, con = this.c.con!;
    const m = this.m, g = m.globals;
    if (palette.ending) { await palette.fadeBlack(); return; }
    const N = this.nodes;
    for (let i = 0; i < this.SJ.nodeCount; i++) if (isExploreLocationNodeMarked(m, i) && N.length > i * 16 + 1) N[i * 16 + 1] |= 0x80;
    this.bda8 = 0;
    for (let i = 0; i < 0x14; i++) { const v = m.inventory(i); if (v === 0x18) this.bda8 |= 0x80; else if (v === 0x19) this.bda8 |= 0x40; }
    g.port = 0xff;
    const heroFl = heroFleet(m);
    const heroX = seaS16(heroFl.x);
    const heroY = seaS16(heroFl.y);
    const heroItem = Math.trunc(heroX / 0x2d0) & 0xff;
    if (Math.trunc(this.vx1006 / 0x2d0) !== heroItem || Math.abs(heroX - this.vx1006) > 24) {
      this.vx1006 = Math.max(heroItem * 0x2d0, Math.min(heroItem * 0x2d0 + 0x2b8, heroX - 11));
    }
    if (Math.abs(heroY - this.vy1008) > 24) {
      this.vy1008 = Math.max(0, Math.min(0x420, heroY - 11));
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
    sys.mouseHide();
    con.right = 0x50;
    this.c.scr.clear(0);
    this.seaDate();
    this.clearCache();
    this.region = 0xffff;
    this.seaView();
    palette.selectTimePalette(this.time, true, g.weather);
    if (immediate) { palette.cur.set(palette.target); palette.writeDAC(); }
    this.c.scr.setAtmosphere?.({ active: true, atSea: true, weather: g.weather & 15 });
    this.ui.stage.enterSea(this);
    this.a9c8 = 0;
    this.seaPanel();
    this.needle = 0xff;
    this.resetSeaInterp();
    if ((g.weather & 15) === 1) this.stormSound();
    sys.mouseShow();
    if (!immediate) await palette.fadeToTarget();
  }

  stormSound(): void { this.c.sfx?.voice(0x0c5a); this.c.sfx?.note(0x30); }

  // ================= 画面 =================
  seaNum(col: number, v: number): void {
    this.ui.stage.runClassicOnly(() => {
      const con = this.c.con!, printf = this.c.printf!;
      con.right = 0x4f;
      con.setCursor(col, 0x10);
      printf(this.SS.day2, v + 1);
    });
  }

  seaYear(): void { if (this.port === 0xff) this.seaNum(0x43, this.c.rt!.year + 0x5dc); }

  seaMonth(): void {
    if (this.port !== 0xff) return;
    this.ui.stage.runClassicOnly(() => {
      const con = this.c.con!, printf = this.c.printf!, rt = this.c.rt!;
      con.setCursor(0x48, 0x10);
      printf(this.SS.month, this.seaMonths[rt.month]);
    });
  }

  seaDay(): void { if (this.port === 0xff) this.seaNum(0x4c, this.c.rt!.day); }

  seaDate(): void {
    this.ui.stage.runClassicOnly(() => {
      this.seaYear();
      this.seaMonth();
      this.seaDay();
    });
  }

  regionOf(): number {
    const F = this.fleet;
    let cx = (Math.trunc(this.wx(F) / 24) % 30) - 1, cy = (Math.trunc(this.wy(F) / 24) % 45) - 1;
    cx = cx < 0 ? 0 : cx > 0x1b ? 0x1b : cx; cy = cy < 0 ? 0 : cy > 0x2a ? 0x2a : cy;
    this.bda6 = 24 * cx; this.bdaa = 24 * cy;
    return 30 * cy + cx;
  }

  decodeRegion(si: number): void {
    this._decodedItem = this.item & 0xff;
    this.wm.decode(this.m.st, this.item, si & 0xffff, this.seaBuf);
  }

  explore(): void {
    const m = this.m, F = this.fleet;
    const cx0 = (Math.trunc(this.wx(F) / 24) + 0x59) % 0x5a;
    let ry = Math.trunc(this.wy(F) / 24) - 1;
    for (let k = 0; k < 3; k++, ry++) {
      if (ry < 0 || ry >= 0x2d) continue;
      for (let j = 0, cx = cx0; j < 3; j++, cx = (cx + 1) % 0x5a) discoverWorldCellIfUnseen(m, cx, ry);
    }
  }

  fleetsRegion(): void { if (!this.c.noFleets) this.ai.regionChange(); }

  viewOffset(): void {
    this.bdba = ((this.vy1008 - this.bdaa) * 0x60 + (this.vx1006 % 0x2d0) - this.bda6) & 0xffff;
  }

  seaView(): void {
    const si = this.regionOf();
    if (this.region !== si) { this.region = si; this.decodeRegion(si); this.fleetsRegion(); this.explore(); }
    this.viewOffset();
    this.clearCache();
    this.drawMap();
    this.seaPanel();
  }

  sprite(col: number, y: number, off: number): void {
    if (col < 0 || col + 4 > 80 || y < 0 || y + 32 > 400) { seaTodo("精靈超出畫面"); return; }
    const idx = (off - 0x4000) >> 9;
    this.c.art?.drawSheetTile(this.c.scr, "sea_ships", idx, col * 8, y, { transparent: true });
  }

  drawFleet(f: number | FleetView, k: number, heroOnly: boolean): void {
    const m = this.m, F = this.asFleet(f), dx = seaS16(F.x) - this.vx1006, dy = seaS16(F.y) - this.vy1008, T = this.SJ.tab.shipDir;
    let si: number;
    if (F.addr === this.fleet) {
      let i = 0; while (i < 10 && m.crewSlot(i).captain !== m.globals.hero) i++;
      si = (m.ship(heroOrDockSlot(m, i).ship).flags & 0x10) << 8;
    } else si = (((m.ship(fleetShipSlot(F, 0).ship).flags & 0x10) << 8) + 0x2000) & 0xffff;
    const d = T[F.dir & 7] + 0x10;
    si = heroOnly ? (si + (((d * 2 + (this.time & 1)) << 9) & 0xffff)) & 0xffff : (si + ((d << 10) & 0xffff) + (((k + this.time) & 1) << 9)) & 0xffff;
    this.sprite((dx + 6) * 2, dy * 16 + 8, si);
    this.invalidate(24 * dy + dx);
  }

  _rawFleetCoord(fl: FleetView): [number, number] {
    const rawSubX = Math.max(-0.99, Math.min(0.99, seaS8(fl.subX) / 60));
    const rawSubY = Math.max(-0.99, Math.min(0.99, seaS8(fl.subY) / 60));
    const bx = ((seaS16(this.wx(fl.addr)) % 0x870) + 0x870) % 0x870;
    const by = Math.max(0, Math.min(0x438 - 1, seaS16(this.wy(fl.addr))));
    const wx = (((bx + rawSubX) % 0x870) + 0x870) % 0x870;
    const wy = Math.max(0, Math.min(0x438 - 1, by + rawSubY));
    return [wx, wy];
  }

  _exactFleetCoord(fl: FleetView): [number, number] {
    const rawSubX = Math.max(-0.99, Math.min(0.99, seaS8(fl.subX) / 60));
    const rawSubY = Math.max(-0.99, Math.min(0.99, seaS8(fl.subY) / 60));
    const bx = ((seaS16(this.wx(fl.addr)) % 0x870) + 0x870) % 0x870;
    const by = Math.max(0, Math.min(0x438 - 1, seaS16(this.wy(fl.addr))));
    let subX = rawSubX;
    let subY = rawSubY;
    const isLand = (gx: number, gy: number): boolean => {
      if (gy < 0 || gy >= 0x438) return true;
      const wx = ((gx % 0x870) + 0x870) % 0x870;
      const item = Math.trunc(wx / 0x2d0);
      const lx = (wx % 0x2d0) - this.bda6;
      const ly = gy - this.bdaa;
      if (item === (this.item & 0xff) && lx >= 0 && lx < 0x60 && ly >= 0 && ly < 0x60) {
        return (this.mapBuf[ly * 0x60 + lx] ?? 0) >= 0x34;
      }
      return this._worldCellTileLand(wx, gy) !== 0;
    };
    if (subX > 0 && (isLand(bx + 2, by) || isLand(bx + 2, by + 1))) subX = 0;
    else if (subX < 0 && (isLand(bx - 1, by) || isLand(bx - 1, by + 1))) subX = 0;
    if (subY > 0 && (isLand(bx, by + 2) || isLand(bx + 1, by + 2))) subY = 0;
    else if (subY < 0 && (isLand(bx, by - 1) || isLand(bx + 1, by - 1))) subY = 0;
    if (subX !== 0 && subY !== 0) {
      const diagX = subX > 0 ? bx + 2 : bx - 1;
      const diagY = subY > 0 ? by + 2 : by - 1;
      if (isLand(diagX, diagY)) {
        if (Math.abs(subX) >= Math.abs(subY)) subY = 0;
        else subX = 0;
      }
    }
    const wx = (((bx + subX) % 0x870) + 0x870) % 0x870;
    const wy = Math.max(0, Math.min(0x438 - 1, by + subY));
    return [wx, wy];
  }

  _snapshotFleets(
    targetMap: Map<number, [number, number]>,
    rawMap?: Map<number, [number, number]>,
  ): void {
    targetMap.clear();
    rawMap?.clear();
    const m = this.m;
    const heroFl = fleetByAddr(m, this.fleet);
    targetMap.set(this.fleet, this._exactFleetCoord(heroFl));
    rawMap?.set(this.fleet, this._rawFleetCoord(heroFl));
    for (let k = 0; k < WorldConst.TOTAL_FLEETS; k++) {
      const fl = m.fleet(k);
      if (fl.addr === this.fleet) continue;
      if ((fl.flags & FleetFlag.IN_PORT) || !(fl.flags & FleetFlag.AT_SEA)) continue;
      targetMap.set(fl.addr, this._exactFleetCoord(fl));
      rawMap?.set(fl.addr, this._rawFleetCoord(fl));
    }
  }

  _seaClockNow(): number {
    const sys = this.c?.sys;
    return sys?._frameDriverActive && typeof sys.lastFrameMs === "number" ? sys.lastFrameMs : seaNowMs();
  }

  _ensureSeaInterp(): SeaInterpState {
    if (!this._seaInterp) this.resetSeaInterp();
    return this._seaInterp!;
  }

  /** 计算海上单逻辑步基准时长（ms）：现代模式已弃用存档内 seaSpeed，固定采用原版 0 对应基准节奏并统一由 sys.timeScale 控制倍速 */
  calcSeaStepMs(): number {
    const DEFAULT_SEA_STEP_MS = TICK_MS * 2;
    return DEFAULT_SEA_STEP_MS;
  }

  resetSeaInterp(): void {
    this.physics.clear();
    if (this.useContinuousPhysics() && this.port === 0xff) {
      this.physics.ensureBody(heroFleet(this.m), (tx, ty) => this.isSeaTileLand(tx, ty));
    }
    const now = this._seaClockNow();
    const stepMs = this.calcSeaStepMs();
    const prev = new Map<number, [number, number]>();
    const curr = new Map<number, [number, number]>();
    const pendingPrev = new Map<number, [number, number]>();
    const rawPrev = new Map<number, [number, number]>();
    const rawCurr = new Map<number, [number, number]>();
    const rawPendingPrev = new Map<number, [number, number]>();
    this._snapshotFleets(prev, rawPrev);
    for (const [addr, pos] of prev) curr.set(addr, [pos[0], pos[1]]);
    for (const [addr, pos] of rawPrev) rawCurr.set(addr, [pos[0], pos[1]]);
    this._seaInterp = {
      accumMs: 0,
      lastWallMs: now,
      stepMs,
      prev,
      curr,
      pendingPrev,
      rawPrev,
      rawCurr,
      rawPendingPrev,
      seq: 0,
      stepStartMs: now,
      steerSnapHero: null,
      rawSteerSnapHero: null,
    };
    this._seaSubStepsThisFrame = 0;
  }

  beginSeaStepSnapshot(): void {
    const st = this._ensureSeaInterp();
    st.stepStartMs = seaNowMs();
    st.pendingPrev ??= new Map();
    st.rawPendingPrev ??= new Map();
    this._snapshotFleets(st.pendingPrev, st.rawPendingPrev);
    if (st.steerSnapHero) {
      st.pendingPrev.set(this.fleet, st.steerSnapHero);
      st.steerSnapHero = null;
    }
    if (st.rawSteerSnapHero) {
      st.rawPendingPrev.set(this.fleet, st.rawSteerSnapHero);
      st.rawSteerSnapHero = null;
    }
  }

  commitSeaStepSnapshot(): void {
    const st = this._ensureSeaInterp();
    const wallNow = seaNowMs();
    const bigPause = wallNow - st.stepStartMs > 160;
    this._snapshotFleets(st.curr, st.rawCurr);
    const reconcilePrev = (
      currMap: Map<number, [number, number]>,
      nextPrev: Map<number, [number, number]>,
    ): void => {
      for (const [addr, curPos] of currMap) {
        const prevPos = nextPrev.get(addr);
        if (bigPause || !prevPos) {
          nextPrev.set(addr, [curPos[0], curPos[1]]);
          continue;
        }
        const dx = this._wrapFloatDeltaX(prevPos[0], curPos[0]);
        const dy = curPos[1] - prevPos[1];
        if (Math.hypot(dx, dy) > 2.5) nextPrev.set(addr, [curPos[0], curPos[1]]);
      }
    };
    const nextPrev = st.pendingPrev ?? st.prev;
    reconcilePrev(st.curr, nextPrev);
    if (st.pendingPrev) {
      st.pendingPrev = st.prev;
      st.prev = nextPrev;
    }
    const nextRawPrev = st.rawPendingPrev ?? st.rawPrev;
    reconcilePrev(st.rawCurr, nextRawPrev);
    if (st.rawPendingPrev) {
      st.rawPendingPrev = st.rawPrev;
      st.rawPrev = nextRawPrev;
    }
    if (bigPause) {
      st.accumMs = 0;
      st.lastWallMs = this._seaClockNow();
    }
    st.stepMs = this.calcSeaStepMs();
    st.seq++;
  }

  getSeaInterpAlpha(tNow = seaNowMs()): number {
    const st = this._seaInterp;
    if (!st) return 1;
    if (this.c?.sys?._frameDriverActive) {
      return Math.max(0, Math.min(1, st.stepMs > 0 ? st.accumMs / st.stepMs : 1));
    }
    const scale = Math.max(0, this.c?.sys?.timeScale ?? 1);
    const dt = Math.max(0, Math.min(50, tNow - st.lastWallMs));
    const liveAccum = st.accumMs + dt * scale;
    return Math.max(0, Math.min(1, st.stepMs > 0 ? liveAccum / st.stepMs : 1));
  }

  useContinuousPhysics(): boolean {
    if (this._continuousOverride !== undefined) return this._continuousOverride;
    return Boolean(this.c?.sys?.timer && !this.c.sys.timer.virtual);
  }

  isSeaTileLand(tx: number, ty: number): boolean {
    if (ty < 0 || ty >= 0x438) return true;
    const wx = ((tx % 0x870) + 0x870) % 0x870;
    const item = Math.trunc(wx / 0x2d0);
    const lx = (wx % 0x2d0) - this.bda6;
    const ly = ty - this.bdaa;
    if (
      this.region !== 0xffff
      && this.map === this.seaBuf
      && this._decodedItem === item
      && item === (this.item & 0xff)
      && lx >= 0 && lx < 0x48 && ly >= 0 && ly < 0x48
    ) {
      return (this.mapBuf[ly * 0x60 + lx] ?? 0) >= 0x34;
    }
    return this._worldCellTileLand(wx, ty) !== 0;
  }

  getContinuousFleetPos(fl: FleetView): [number, number] | null {
    if (!this.useContinuousPhysics()) return null;
    return this.physics.getPos(fl, (tx, ty) => this.isSeaTileLand(tx, ty));
  }

  continuousHeroSpeed(headingRad: number): number {
    const a = this.m.globals.portFlags;
    const wStr = a & 7;
    const wDir = (a & 0x38) >> 3;
    return interpSpeedForAngle(headingRad, d => this.shipSpeedAt(d, wStr, wDir));
  }

  computeContinuousRouteHeading(F: FleetView, wx: number, wy: number): number | null {
    if (!this.route(F)) return null;
    const exR = getFleetRouteExtra(F);
    let tx: number;
    let ty: number;
    if (exR.routeMode & 0x80) {
      tx = F.midX;
      ty = F.midY;
    } else if (exR.routeMode & 0x20) {
      tx = F.destX;
      ty = F.destY;
    } else {
      const n = F.getRoutePts(F.routeFlags & 7);
      tx = this.nodeW(n, 0) & 0x7fff;
      ty = this.nodeW(n, 2);
    }
    const dx = wrapDeltaX(wx, tx);
    const dy = ty - wy;
    if (Math.hypot(dx, dy) < 0.05) return null;
    return normalizeAngle(Math.atan2(dx, -dy));
  }

  steerAngle(rad: number): void {
    const m = this.m;
    m.globals.seaFlags2 &= 0x5f;
    this.resetDelegateRouteState(null);
    const F = heroFleet(m);
    this.physics.setHeroTargetHeading(F, rad, (tx, ty) => this.isSeaTileLand(tx, ty));
    const qDir = angleToDir8(rad, F.dir);
    F.dir = qDir;
    this.helm(qDir);
  }

  steerFromScreenPos(vx: number, vy: number): "stop" | number {
    const scr = this.c.scr;
    let cx = (scr.viewW || 1280) / 2;
    let cy = (scr.viewH || 720) / 2;
    const cam = scr._wideSeaCam;
    if (cam) {
      const heroFl = heroFleet(this.m);
      const cont = this.getContinuousFleetPos(heroFl);
      const hwx = cont ? cont[0] : this.wx(this.fleet);
      const hwy = cont ? cont[1] : this.wy(this.fleet);
      let dxw = hwx - cam.baseWX;
      if (dxw < -cam.worldW / 2) dxw += cam.worldW;
      else if (dxw > cam.worldW / 2) dxw -= cam.worldW;
      const dyw = hwy - cam.baseWY;
      cx = (dxw - cam.camX) * cam.tile + cam.tile;
      cy = (dyw - cam.camY) * cam.tile + cam.tile;
    }
    const dx = vx - cx;
    const dy = vy - cy;
    if (Math.hypot(dx, dy) < 32) return "stop";
    return normalizeAngle(Math.atan2(dx, -dy));
  }

  syncRegionAfterContinuousMove(): void {
    const F = heroFleet(this.m);
    const fx = seaS16(F.x);
    const fy = seaS16(F.y);
    const nextItem = Math.trunc(fx / 0x2d0) & 0xff;
    if (nextItem !== (this.item & 0xff)) {
      this.item = nextItem;
      this.region = 0xffff;
      this.vx1006 = Math.max(nextItem * 0x2d0, Math.min(nextItem * 0x2d0 + 0x2b8, fx - 11));
      if (Math.abs(fy - this.vy1008) > 20) {
        this.vy1008 = Math.max(0, Math.min(0x420, fy - 11));
      }
    }
    const nextRegion = this.regionOf();
    if (nextRegion !== this.region) {
      this.region = nextRegion;
      this.decodeRegion(nextRegion);
      this.fleetsRegion();
      this.explore();
    }
    this.viewOffset();
    this.scroll();
  }

  stepContinuousFrame(dtSec: number): void {
    if (!Number.isFinite(dtSec) || dtSec <= 0 || this.port !== 0xff) return;
    // Bound each collision/steering step, not the scaled simulation time itself.
    const steps = Math.max(1, Math.ceil(dtSec * 1000 / TICK_MS - 1e-9));
    const dt = dtSec / steps;
    for (let i = 0; i < steps; i++) this.stepContinuousSlice(dt);
  }

  private stepContinuousSlice(dt: number): void {
    const m = this.m;
    const g = m.globals;
    const stepMs = this.calcSeaStepMs();
    const b = g.windCur;
    const curDir = (b & 0x38) >> 3;
    const curStr = b & 7;
    const dirX = this.SJ.tab.dirX;
    const dirY = this.SJ.tab.dirY;
    const isLand = (tx: number, ty: number): boolean => this.isSeaTileLand(tx, ty);

    const F = heroFleet(m);
    const heroBody = this.physics.ensureBody(F, isLand);
    if (!(g.seaFlags2 & 0x20) && (F.dir & 0xff) !== 8) {
      if (g.seaFlags2 & 0x80) {
        const routeAng = this.computeContinuousRouteHeading(F, heroBody.wx, heroBody.wy);
        if (routeAng !== null) heroBody.targetHeadingRad = routeAng;
      }
      const sp = this.continuousHeroSpeed(heroBody.headingRad);
      this.speed = Math.round(sp) & 0xff;
      this.physics.stepBody(F, dt, sp, curDir, curStr, stepMs, dirX, dirY, isLand, HERO_TURN_RATE_RAD);
      this.syncRegionAfterContinuousMove();
      if (g.seaFlags2 & 0x80) {
        const targetPid = this.heroFixDelegate(F) ? this.resolveDelegatedPortId(F) : null;
        if (
          (targetPid !== null && this.isAtTargetDockRing(F, targetPid))
          || Math.hypot(wrapDeltaX(heroBody.wx, F.destX), heroBody.wy - F.destY) < 0.85
        ) {
          if (this._seaInterp) this._seaInterp.accumMs = Math.max(this._seaInterp.accumMs, this._seaInterp.stepMs);
        }
      }
    }

    for (const [addr, body] of this.physics.bodies) {
      if (addr === this.fleet || !body.npcActive || body.npcSpeed <= 0) continue;
      const fl = fleetByAddr(m, addr);
      if ((fl.flags & FleetFlag.IN_PORT) || !(fl.flags & FleetFlag.AT_SEA) || !this.inRegion(fl.x, fl.y)) {
        continue;
      }
      const routeAng = this.computeContinuousRouteHeading(fl, body.wx, body.wy);
      if (routeAng !== null) body.targetHeadingRad = routeAng;
      this.physics.stepBody(fl, dt, body.npcSpeed, curDir, curStr, stepMs, dirX, dirY, isLand, NPC_TURN_RATE_RAD);
    }
  }

  async waitSeaStepPace(): Promise<void> {
    const sys = this.c.sys, menu = this.c.menu!, g = this.m.globals;
    const st = this._ensureSeaInterp();
    const readNow = (): number => this._seaClockNow();
    st.stepMs = this.calcSeaStepMs();
    let now = readNow();
    let dt = Math.max(0, Math.min(80, now - st.lastWallMs));
    st.lastWallMs = now;
    const maxStepsPerFrame = 6;
    let movedThisTickMs = 0;
    const advanceFrame = (wallMs: number): void => {
      // Budget physics and the logical clock together. At low FPS, cap catch-up
      // on admission rather than moving the fleet and then discarding clock ticks.
      const scaledMs = wallMs * Math.max(0, sys.timeScale ?? 1);
      st.accumMs = Math.min(maxStepsPerFrame * st.stepMs, st.accumMs + scaledMs);
      if (Math.abs(st.accumMs - st.stepMs) < 1e-7) st.accumMs = st.stepMs;
      // A fast frame can contain several logical ticks. Do not move ahead of
      // their wind, AI or day boundary; leave surplus time for the next tick.
      const dueThisTickMs = Math.min(st.stepMs, st.accumMs);
      const elapsedMs = Math.max(0, dueThisTickMs - movedThisTickMs);
      movedThisTickMs = dueThisTickMs;
      if (elapsedMs <= 0 || !this.useContinuousPhysics() || (this.a9c8 & 1)) return;
      if (sys.mouse?.dragActive && sys.mouse.vx !== undefined && sys.mouse.vy !== undefined) {
        const steerRes = this.steerFromScreenPos(sys.mouse.vx, sys.mouse.vy);
        if (typeof steerRes === "number") {
          this.steerAngle(steerRes);
          sys.mouse.lastClick = null;
        }
      }
      const kv = sys.heldDirVector?.();
      if (kv) {
        this.steerAngle(normalizeAngle(Math.atan2(kv.dx, -kv.dy)));
      }
      this.stepContinuousFrame(elapsedMs / 1000);
    };
    advanceFrame(dt);

    while (st.accumMs < st.stepMs || (this._seaSubStepsThisFrame || 0) >= maxStepsPerFrame) {
      if (this.timeAbort() || g.port !== GameConst.EMPTY_SLOT || this._pendingTeleportPort !== undefined) return;
      const dragOnly = this.useContinuousPhysics() && Boolean(sys.mouse?.dragActive) && !(this.a9c8 & 1)
        && !sys.kbhit?.() && !sys.mouseRight?.() && !sys.mouse?.lastClick;
      const hasInput = this.pendingCmd !== undefined
        || (sys.timeScale !== 0 && ((!dragOnly && menu.source()) || sys.mouse?.lastClick || (!this.useContinuousPhysics() && sys.heldDirKey?.())));
      if (hasInput) {
        const F = heroFleet(this.m);
        const prevDir = F.dir;
        const prevStopped = Boolean(g.seaFlags2 & 0x20);
        const tBefore = seaNowMs();
        await this.seaInput();
        const modalDelay = seaNowMs() - tBefore > 60;
        st.stepMs = this.calcSeaStepMs();
        if (this.timeAbort() || g.port !== GameConst.EMPTY_SLOT || this._pendingTeleportPort !== undefined) return;
        const nowStopped = Boolean(g.seaFlags2 & 0x20);
        if (!nowStopped && (prevStopped || F.dir !== prevDir)) {
          const alpha = Math.max(0, Math.min(1, st.stepMs > 0 ? st.accumMs / st.stepMs : 1));
          const captureSteerPos = (
            prevMap: Map<number, [number, number]> | undefined,
            currMap: Map<number, [number, number]> | undefined,
          ): [number, number] | null => {
            const prevPos = prevMap?.get(this.fleet);
            const currPos = currMap?.get(this.fleet);
            if (!prevPos || !currPos) return null;
            const dx = this._wrapFloatDeltaX(prevPos[0], currPos[0]);
            const dy = currPos[1] - prevPos[1];
            if (Math.hypot(dx, dy) > 2.5) return null;
            const wx = (((prevPos[0] + dx * alpha) % 0x870) + 0x870) % 0x870;
            const wy = Math.max(0, Math.min(0x438 - 1, prevPos[1] + dy * alpha));
            return [wx, wy];
          };
          const snapPos = captureSteerPos(st.prev, st.curr);
          if (snapPos) st.steerSnapHero = snapPos;
          const rawSnapPos = captureSteerPos(st.rawPrev, st.rawCurr);
          if (rawSnapPos) st.rawSteerSnapHero = rawSnapPos;
          st.accumMs = 0;
          st.lastWallMs = readNow();
          return;
        }
        if (modalDelay) st.lastWallMs = readNow();
      }
      await sys.poll();
      this._seaSubStepsThisFrame = 0;
      now = readNow();
      dt = Math.max(0, Math.min(80, now - st.lastWallMs));
      st.lastWallMs = now;
      st.stepMs = this.calcSeaStepMs();
      advanceFrame(dt);
    }
    st.accumMs -= st.stepMs;
    this._seaSubStepsThisFrame = (this._seaSubStepsThisFrame || 0) + 1;
  }

  // 6cfc
  async seaTick(): Promise<void> {
    const sys = this.c.sys, menu = this.c.menu!, con = this.c.con!, printf = this.c.printf!;
    const m = this.m, g = m.globals;
    const si = this.regionOf();
    if (this.region !== si) { this.region = si; this.decodeRegion(si); this.fleetsRegion(); this.explore(); }
    this.toggle ^= 1;
    this.viewOffset();
    if (sys.timer.virtual) {
      if (g.seaSpeed) {
        sys.timer.set(g.seaSpeed);
        while (sys.timer.get()) {
          if ((menu.source() && sys.timeScale !== 0) || this.pendingCmd !== undefined || this.timeAbort()) break;
          await sys.poll();
        }
      }
    } else {
      await this.waitSeaStepPace();
    }
    sys.mouseHide();
    this.drawMap();
    this.ui.stage.runClassicOnly(() => {
      const w = g.weather & 15;
      if (w === 0 || w === 2) {
        for (let row = 0; row < 0x17; row++) for (let k = 0; k < 0x46; k++) {
          const F = m.fleet(k), dx = seaS16(F.x) - this.vx1006, dy = seaS16(F.y) - this.vy1008;
          if (dx < 0 || dx >= 0x17 || row !== dy) continue;
          if (F.flags & 0x10 || !(F.flags & 1)) continue;
          if (this.landAt(seaS16(F.x), seaS16(F.y))) continue;
          this.drawFleet(F, k, false);
        }
      } else this.drawFleet(heroFleet(m), 0, true);
    });
    this.seaDate();
    this.dials();
    this.ui.stage.runClassicOnly(() => { con.setCursor(0x45, 0xd0); printf(this.SS.speed, (this.speed + 1) >> 1); });
    this.seaCursor();
    sys.mouseShow();
  }

  seaCursor(): void {
    const sys = this.c.sys, p = sys.mousePos(), x = p.x - 0x60, y = p.y - 8;
    let si = 0x2b10;
    if (x >= 0 && x < 0x180 && y >= 0 && y < 0x180) si = (0x2960 + ((x >> 7) - 3 * (y >> 7)) * 0x90) & 0xffff;
    if (this.cursor !== si) { this.cursor = si; sys.setCursorShape(si); }
  }

  dials(): void {
    if (this.port !== 0xff) return;
    const m = this.m, a = m.globals.portFlags, b = m.globals.windCur;
    this.dial(0x40, (a & 0x38) >> 3, a & 7);
    this.dial(0x70, (b & 0x38) >> 3, b & 7);
    this.dial(0xa0, heroFleet(m).dir, 0xffff);
  }

  dial(y: number, dir: number, str: number): void {
    this.ui.stage.runClassicOnly(() => {
      const scr = this.c.scr, con = this.c.con!, printf = this.c.printf!, art = this.c.art;
      const idx = str !== 0 && dir < 8 ? dir : 8;
      art?.drawSheetTile(scr, "dials", idx, 0x47 * 8, y);
      if (seaS16(str) >= 0) { con.setCursor(0x43, y + 0x18); printf(this.SS.dialNum, str); }
    });
  }

  landAt(x: number, y: number): 0 | 1 {
    const o = ((seaS16(y) - this.bdaa) * 0x60 + (seaS16(x) % 0x2d0) - this.bda6) & 0xffff, B = this.mapBuf, g = (i: number): number => B[i & 0xffff] ?? 0;
    return g(o) >= 0x34 || g(o + 1) >= 0x34 || g(o + 0x60) >= 0x34 || g(o + 0x61) >= 0x34 ? 1 : 0;
  }

  _worldCellTileLand(wx: number, wy: number): 0 | 1 {
    if (wy < 0 || wy >= 0x438) return 1;
    const x = ((wx % 0x870) + 0x870) % 0x870;
    const cellX = Math.trunc(x / 24), cellY = Math.trunc(wy / 24);
    const item = Math.trunc(cellX / 30), col = cellX % 30;
    const subC = Math.trunc((x % 24) / 2), subR = Math.trunc((wy % 24) / 2);
    const codes = this.wm?.codes, ct = this.wm?.ct;
    if (!codes || !ct) return 0;
    const v = codes[((item * 1350 + cellY * 30 + col) * 144 + subR * 12 + subC) | 0] ?? 0;
    const quad = ((wy & 1) << 1) | (x & 1);
    if (v < 0x10) return (v & (8 >> quad)) ? 1 : 0;
    if (v === 0x10 || v === 0x11 || v === 0x12) return 1;
    return (ct[v * 4 + quad] ?? 0) >= 0x34 ? 1 : 0;
  }

  safeWorldLandAt(x: number, y: number): 0 | 1 {
    const wx = ((seaS16(x) % 0x870) + 0x870) % 0x870;
    const wy = seaS16(y);
    if (wy < 0 || wy >= 0x438) return 1;
    const item = Math.trunc(wx / 0x2d0);
    const lx = (wx % 0x2d0) - this.bda6;
    const ly = wy - this.bdaa;
    if (item === (this.item & 0xff) && lx >= 0 && lx <= 94 && ly >= 0 && ly <= 94) {
      return this.landAt(wx, wy);
    }
    return (this._worldCellTileLand(wx, wy) || this._worldCellTileLand(wx + 1, wy)
      || this._worldCellTileLand(wx, wy + 1) || this._worldCellTileLand(wx + 1, wy + 1)) ? 1 : 0;
  }

  findNearestSeaCoord(tx: number, ty: number): [number, number] {
    const wx = ((Math.round(tx) % 0x870) + 0x870) % 0x870;
    const wy = Math.max(2, Math.min(1076, Math.round(ty)));
    const item = Math.trunc(wx / 0x2d0) % 3;
    const cx = Math.max(0, Math.min(0x1b, (Math.trunc(wx / 24) % 30) - 1));
    const cy = Math.max(0, Math.min(0x2a, Math.trunc(wy / 24) - 1));
    const tmp = new Uint8Array(0x2400);
    this.wm.decode(this.m.st, item, 30 * cy + cx, tmp);
    const ox0 = cx * 24, oy0 = cy * 24;
    const isSea = (gx: number, gy: number): boolean => {
      const lx = (((gx % 0x870) + 0x870) % 0x870) - item * 0x2d0 - ox0;
      const ly = gy - oy0;
      if (lx < 0 || lx >= 70 || ly < 0 || ly >= 70) return false;
      const o = ly * 0x60 + lx;
      return tmp[o] < 0x34 && tmp[o + 1] < 0x34 && tmp[o + 0x60] < 0x34 && tmp[o + 0x61] < 0x34;
    };
    if (isSea(wx, wy)) return [wx, wy];
    for (let r = 1; r <= 12; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
          const sx = (wx + dx + 0x870) % 0x870, sy = Math.max(2, Math.min(1076, wy + dy));
          if (isSea(sx, sy)) return [sx, sy];
        }
      }
    }
    return [wx, wy];
  }

  findPortSeaCoord(tx: number, ty: number): [number, number] {
    const wx = ((Math.round(tx) % 0x870) + 0x870) % 0x870;
    const wy = Math.max(2, Math.min(1076, Math.round(ty)));
    const item = Math.trunc(wx / 0x2d0) % 3;
    const cx = Math.max(0, Math.min(0x1b, (Math.trunc(wx / 24) % 30) - 1));
    const cy = Math.max(0, Math.min(0x2a, Math.trunc(wy / 24) - 1));
    const tmp = new Uint8Array(0x2400);
    this.wm.decode(this.m.st, item, 30 * cy + cx, tmp);
    const ox0 = cx * 24, oy0 = cy * 24;
    const isSea = (gx: number, gy: number): boolean => {
      const lx = (((gx % 0x870) + 0x870) % 0x870) - item * 0x2d0 - ox0;
      const ly = gy - oy0;
      if (lx < 0 || lx >= 70 || ly < 0 || ly >= 70) return false;
      const o = ly * 0x60 + lx;
      return tmp[o] < 0x34 && tmp[o + 1] < 0x34 && tmp[o + 0x60] < 0x34 && tmp[o + 0x61] < 0x34;
    };
    const nearOffsets = [0, -2, 0, 2, 2, 0, -2, 0, -1, -2, 1, -2, 2, -1, 2, 1, -1, 2, 1, 2, -2, -1, -2, 1];
    for (let i = 0; i < 12; i++) {
      const sx = (wx + nearOffsets[2 * i] + 0x870) % 0x870;
      const sy = Math.max(2, Math.min(1076, wy + nearOffsets[2 * i + 1]));
      if (isSea(sx, sy)) return [sx, sy];
    }
    return this.findNearestSeaCoord(tx, ty);
  }

  private leaveLandForMapTravel(): void {
    this.landVisitId++;
    const g = this.m.globals;
    g.seaFlags2 &= ~SeaFlag2.LANDED_MASK;
    g.discoveryId = GameConst.EMPTY_SLOT;
    this.landSite = undefined;
    this.landFlag = 1;
    if (this.c.landRT) { this.c.landRT.b8e0 = 0; this.c.landRT.bc18 = 0; }
  }

  teleportToPort(portId: number): boolean {
    const pid = portId & 0xff;
    if (pid >= WorldConst.TOTAL_PORTS) return false;
    const m = this.m, g = m.globals, pv = m.port(pid), fl = heroFleet(m);
    const [sx, sy] = this.findPortSeaCoord(pv.x, pv.y);
    if (g.port !== pid) this.leaveLandForMapTravel();
    pv.region |= 0x50;
    fl.x = sx; fl.y = sy; fl.subX = 0; fl.subY = 0; fl.dir = 8; fl.mission = 0; fl.routeFlags = 0;
    this.resetDelegateRouteState(null);
    fl.flags = (fl.flags & ~0x10) | 1;
    g.seaFlags2 = (g.seaFlags2 & ~0x80) | SeaFlag2.STOPPED;
    const base = Math.trunc(sx / 0x2d0) * 0x2d0;
    g.seaViewX = Math.max(base, Math.min(base + 0x2b8, sx - 11));
    g.seaViewY = Math.max(0, Math.min(0x420, sy - 11));
    if (g.port !== GameConst.EMPTY_SLOT) {
      g.port = pid;
      g.lastPort = GameConst.EMPTY_SLOT;
      this.region = 0xffff;
      this.loadZa();
      this.loadPort();
      const hasDock = this.door[6] < 0x60 && this.door[7] < 0x60;
      const ex = hasDock ? this.door[6] : (this.door[0] < 0x60 ? this.door[0] : 24);
      const rawEy = hasDock ? this.door[7] : (this.door[1] < 0x60 ? this.door[1] : 24);
      const ey = this.doorEntryY(rawEy);
      this.vx = Math.max(0, Math.min(0x48, ex - 12));
      this.vy = Math.max(0, Math.min(0x48, ey - 13));
      this.hx = Math.max(0, Math.min(23, ex - this.vx));
      this.hy = Math.max(0, Math.min(23, ey - this.vy + 1));
      if (this.heroBlocked() && this.door[6] < 0x5f && this.door[7] < 0x5f) {
        const dex = this.door[6], dey = this.doorEntryY(this.door[7]);
        this.vy = Math.max(0, Math.min(0x47, dey - 13));
        this.vx = Math.max(0, Math.min(0x47, dex - 12));
        this.hx = Math.max(0, Math.min(23, dex - this.vx));
        this.hy = Math.max(0, Math.min(23, dey - this.vy + 1));
      }
      this.bdba = this.vy * 96 + this.vx;
      this.initNpcs();
      if (!this.night()) {
        this._hdNeedNpcClean = false;
        this.placeHdNpcsCleanly();
      } else {
        this._hdNeedNpcClean = true;
      }
      g.lastPort = pid;
      this.talkCool = 10;
      this.toggle = 0;
      this.needle = 0xff;
      this.c.palette!.selectTimePalette(this.time, false, g.weather);
      void this.ui.stage.preloadPortAssets(this, { background: true });
      this.redraw();
      this.panels();
      this.portBgm();
      this.c.scr.dirty = true;
    } else {
      this._pendingTeleportPort = pid;
      this.a9c8 &= ~1;
    }
    return true;
  }

  teleportToSeaNear(tx: number, ty: number): [number, number] {
    const [sx, sy] = this.findNearestSeaCoord(tx, ty);
    const m = this.m, g = m.globals, fl = heroFleet(m);
    if (g.port !== GameConst.EMPTY_SLOT || fl.x !== sx || fl.y !== sy) {
      this.leaveLandForMapTravel();
      fl.subX = 0; fl.subY = 0;
    }
    this._pendingTeleportPort = undefined;
    fl.x = sx; fl.y = sy; fl.dir = 8; fl.mission = 0; fl.routeFlags = 0;
    fl.flags = (fl.flags & ~FleetFlag.IN_PORT) | FleetFlag.AT_SEA;
    this.resetDelegateRouteState(null);
    g.seaFlags2 = (g.seaFlags2 & ~0x80) | SeaFlag2.STOPPED;
    const base = Math.trunc(sx / 0x2d0) * 0x2d0;
    g.seaViewX = Math.max(base, Math.min(base + 0x2b8, sx - 11));
    g.seaViewY = Math.max(0, Math.min(0x420, sy - 11));
    if (g.port === GameConst.EMPTY_SLOT) {
      this.region = 0xffff;
      this.item = Math.trunc(this.vx1006 / 0x2d0) & 0xff;
      this.seaView();
      this.ui.stage.runClassicOnly(() => this.drawFleet(fl, 0, true));
      this.c.scr.dirty = true;
    } else {
      this._pendingTeleportSea = { x: sx, y: sy };
      g.port = GameConst.EMPTY_SLOT;
      g.lastPort = GameConst.EMPTY_SLOT;
    }
    return [sx, sy];
  }

  // 8067
  seaPanel(): void {
    const m = this.m, g = m.globals, con = this.c.con!, printf = this.c.printf!, sys = this.c.sys;
    if (this.port !== 0xff) return;
    con.right = 0x4f;
    con.puts(this.SS.dateColor);
    const F = heroFleet(m), T = this.SJ.tab.windSpeed;
    let minSpd = 10000, slowSlot = heroShipSlot(m, 0), slowIdx = 0, minDur = 100, maxLook = 0, crewSum = 0, maxCrewSum = 0, morale = 0;
    const sums = [0, 0, 0, 0];
    const row = ((Math.abs(((g.portFlags & 0x38) >> 3) - F.dir) & 0xff) * 8);
    for (let i = 0; i < 10; i++) {
      const S = heroShipSlot(m, i);
      if ((S.flags & 0x30) !== 0x10) continue;
      const ship = m.ship(S.ship), t = ship.type, Ty = m.shipType(t), t5 = Ty.minCrew;
      const crew = seaS16(S.crew);
      crewSum = (crewSum + S.crew) & 0xffff; maxCrewSum = (maxCrewSum + ship.maxCrew) & 0xffff;
      const M = m.crewSlot(i), drv = M.lookRatio;
      const load = this.loadSum(i); M.loadTotal = load;
      const cap = seaS16(Ty.capacity);
      const P = m.person(M.captain), nav = P.navLevel, sk = P.getStats(1);
      morale += crew * M.morale;
      const w2 = seaS16(T[row + t] * S.propulsion);
      const q = seaUmin(100, Math.trunc((drv * crew) / t5) & 0xffff);
      const c = seaUmin(0x96, (0xb4 - seaUmin(0xb4, Math.trunc(seaS16(Math.imul(100, seaS16(load))) / cap))) & 0xffff);
      let u = Math.trunc(seaS16(Math.imul(q, w2)) / 100) & 0xffff;
      u = Math.floor(((u * c) & 0xffff) / 100);
      const v1 = seaUmin(30, (Math.trunc(seaS16(Math.imul(u, nav)) / 10) + u) & 0xffff);
      const spd = seaUmin(40, Math.trunc(seaS16(Math.imul(v1, sk)) / 75) & 0xffff);
      if (spd < minSpd) { minSpd = spd; slowSlot = S; slowIdx = i; }
      if (S.durability < minDur) minDur = S.durability;
      const lk = (M.navRatio * S.crew) & 0xffff; if (lk > maxLook) maxLook = lk;
      sums[0] = (sums[0] + M.water) & 0xffff;
      sums[1] = (sums[1] + M.food) & 0xffff;
      sums[2] = (sums[2] + M.material) & 0xffff;
      sums[3] = (sums[3] + M.ammo) & 0xffff;
    }
    const sT = m.ship(slowSlot.ship).type;
    const sLoad = seaS16(m.crewSlot(slowIdx).loadTotal), sCap = seaS16(m.shipType(sT).capacity);
    const loadPct = Math.trunc((sLoad * 100) / sCap);
    const avgMorale = crewSum ? Math.trunc(morale / crewSum) : 0;
    this.sight = (Math.imul(this.bda8 & 0x80 ? 2 : 1, seaUmin(12, Math.floor(maxLook / 100))) & 0xffff);
    this._seaStats = {
      turn: slowSlot.turn,
      prop: slowSlot.propulsion,
      minDur,
      loadPct,
      sight: this.sight,
      sightPct: Math.trunc((100 * this.sight) / 24),
      crewSum,
      maxCrewSum,
      morale: avgMorale,
      water: Math.floor(sums[0] / 10),
      food: Math.floor(sums[1] / 10),
      lumber: seaS16(sums[2]),
      ammo: seaS16(sums[3]),
      daysAtSea: g.daysAtSea,
    };
    this.c.hud?.updateSea?.(this._seaStats);
    this.ui.stage.runClassicOnly(() => {
      sys.mouseHide();
      const B = (y: number, v: number): void => this.commandsObj().bar(2, y, seaS16(v));
      for (let n = 0; n < 2; n++) {
        B(0x48, slowSlot.turn); B(0x60, slowSlot.propulsion); B(0x78, minDur); B(0x90, loadPct);
        B(0xa8, Math.trunc((100 * this.sight) / 24));
        if (!maxCrewSum) maxCrewSum = 1;
        if (!crewSum) crewSum = 1;
        B(0xc0, Math.trunc((seaS16(crewSum) * 100) / seaS16(maxCrewSum)));
        B(0xd8, Math.trunc(morale / seaS16(crewSum)));
        for (let k = 0; k < 2; k++) { con.setCursor(6, k * 32 + 0x108); printf(this.SS.n5, Math.floor(sums[k] / 10)); }
        for (let k = 2; k < 4; k++) { con.setCursor(6, k * 32 + 0x108); printf(this.SS.n5b, seaS16(sums[k])); }
        con.setCursor(0x45, 0xf0); printf(this.SS.n3, g.daysAtSea);
      }
      sys.mouseShow();
    });
  }

  commandsObj(): Commands { return (this.commands ??= new Commands(this)); }

  async runSeaCmd(cmd: number | string | { type: string; tab?: number; slotKey?: number | "auto"; itemId?: number }): Promise<void> {
    const sys = this.c.sys, con = this.c.con!, menu = this.c.menu!;
    if (sys.mouse) sys.mouse.lastClick = null;
    sys.mouseHide();
    const cm = this.commandsObj();
    menu.wideAnchorCmd = typeof cmd === "number" ? cmd : -1;
    try {
      if (typeof cmd === "number") {
        await [() => cm.info(), () => cm.manage(), () => cm.order(), () => cm.nav()][cmd]();
      } else {
        await cm.runModernAction(cmd);
      }
    } catch (err) {
      if (err instanceof MainExit) throw err;
      console.error("runSeaCmd error:", err);
    } finally {
      if (sys.mouse) sys.mouse.lastClick = null;
      menu.wideAnchorCmd = -1;
      sys.mouseShow();
    }
    if (this.timeAbort()) return;
    con.left = 0; con.right = 0x50;
    if (!this.c.palette!.ending) {
      if (this.port === GameConst.EMPTY_SLOT) this.seaPanel();
      else this.panels();
    }
    if (this.a9c8 & 1) await menu.waitRelease();
    this.a9c8 &= 0xfc;
  }

  // ================= 海上时刻 1fd9:13c1 = 21151 (输入) =================
  async seaInput(): Promise<void> {
    const sys = this.c.sys, menu = this.c.menu!, scr = this.c.scr;
    if (this.pendingCmd !== undefined) {
      const cmd = this.pendingCmd; this.pendingCmd = undefined;
      await this.runSeaCmd(cmd);
      return;
    }
    const steerFromViewPos = (vx: number, vy: number): number => {
      if (this.useContinuousPhysics()) {
        const res = this.steerFromScreenPos(vx, vy);
        this.a9c8 &= 0xfd;
        if (res === "stop") return 0x35;
        this.steerAngle(res);
        this.a9c8 &= 0xfc;
        return 0;
      }
      let cx = (scr.viewW || 1280) / 2, cy = (scr.viewH || 720) / 2;
      const cam = scr._wideSeaCam;
      if (cam) {
        let dxw = this.wx(this.fleet) - cam.baseWX;
        if (dxw < -cam.worldW / 2) dxw += cam.worldW;
        else if (dxw > cam.worldW / 2) dxw -= cam.worldW;
        const dyw = this.wy(this.fleet) - cam.baseWY;
        cx = (dxw - cam.camX) * cam.tile + cam.tile;
        cy = (dyw - cam.camY) * cam.tile + cam.tile;
      }
      const dx = vx - cx, dy = vy - cy;
      if (Math.hypot(dx, dy) < 36) {
        this.a9c8 &= 0xfd;
        return 0x35;
      }
      const deg = ((Math.atan2(dy, dx) * 180) / Math.PI + 90 + 360) % 360;
      const oct = Math.floor(((deg + 22.5) % 360) / 45);
      this.a9c8 &= 0xfd;
      return [0x38, 0x39, 0x36, 0x33, 0x32, 0x31, 0x34, 0x37][oct];
    };
    const translateSeaKey = (k: number): number => {
      if (k === 0x1e || k === 0x77 || k === 0x57) return 0x38;
      if (k === 0x1f || k === 0x73 || k === 0x53) return 0x32;
      if (k === 0x1d || k === 0x61 || k === 0x41) return 0x34;
      if (k === 0x1c || k === 0x64 || k === 0x44) return 0x36;
      return k;
    };
    const readSeaKey = (allowClassicMapClick: boolean): number => {
      if (sys.mouseEvent() === 0x82) return 0x1b;
      let rawKey = this.readInput();
      if (!rawKey && !sys.timer.virtual && !(this.a9c8 & 1) && !sys.mouse?.lastClick) {
        const held = sys.heldDirKey?.() ?? 0;
        if (held) rawKey = held;
      }
      return this.ui.stage.translateSeaInput({
        key: translateSeaKey(rawKey),
        sys,
        steerFromViewPos,
        onClassicMapClick: allowClassicMapClick ? () => {
          this.a9c8 |= 2;
          const p = sys.mousePos(), x = p.x - 0x60, y = p.y - 8;
          if (x >= 0 && x < 0x180 && y >= 0 && y < 0x180) {
            this.a9c8 &= 0xfd;
            return ((x >> 7) + 3 * ((0x180 - y) >> 7) + 0x31) & 0xff;
          }
          return 0xff;
        } : undefined,
      });
    };
    let key = readSeaKey(true);
    if (key === 0x30 || key === 0x1b) this.a9c8 |= 1;
    if (this.a9c8 & 1) { key = 0; this.cursor = 0x2570; sys.setCursorShape(0x2570); await menu.waitRelease(); }
    for (;;) {
      if (this._pendingTeleportPort !== undefined) return;
      if (this.pendingCmd !== undefined) {
        const cmd = this.pendingCmd; this.pendingCmd = undefined;
        await this.runSeaCmd(cmd);
        if (this.timeAbort()) return;
        if (!(this.a9c8 & 1)) return;
        continue;
      }
      if (this.a9c8 & 1) key = readSeaKey(false);
      if (key || (this.a9c8 & 2)) { await this.seaButton(key); if (this.timeAbort()) return; }
      if (!(this.a9c8 & 1)) return;
      await sys.poll();
    }
  }

  // 21008
  async seaButton(key: number): Promise<void> {
    const sys = this.c.sys, con = this.c.con!, g = this.m.globals, B = this.SJ.tab.buttons;
    const p = sys.mousePos(); this.btnX = p.x; this.btnY = p.y;
    let di = 13;
    if (key && key !== 0xff) {
      for (let i = 0; i < 13; i++) {
        if (key === B[i * 9 + 8]) { di = i; break; }
      }
    }
    if (di === 13) {
      this.ui.stage.runClassicOnly(() => {
        di = 0;
        for (; di < 13; di++) {
          const o = di * 9, i16 = (k: number): number => seaS16(B[o + k] | (B[o + k + 1] << 8)), x0 = i16(0), y0 = i16(2), w = i16(4), h = i16(6);
          if (key === B[o + 8]) break;
          if ((this.a9c8 & 3) && x0 <= this.btnX && x0 + w >= this.btnX && y0 <= this.btnY && y0 + h >= this.btnY) break;
        }
      });
    }
    if (di < 13 && !((g.seaFlags2 & 0x18) && di < 9)) {
      let needPanel = di >= 8;
      if (di < 8) {
        const F = heroFleet(this.m);
        needPanel = F.dir !== di || Boolean(g.seaFlags2 & 0xa0);
        this.steer(di);
      } else if (di === 8) await this.chooseDest();
      else {
        sys.mouseHide();
        const cm = this.commandsObj();
        cm.press(di - 9);
        await [() => cm.info(), () => cm.manage(), () => cm.order(), () => cm.nav()][di - 9]();
        cm.release(di - 9);
        sys.mouseShow();
        if (this.timeAbort()) return;
        con.left = 0; con.right = 0x50;
      }
      if (needPanel && !this.c.palette!.ending) this.seaPanel();
    }
    if (this.a9c8 & 1) await this.c.menu!.waitRelease();
    this.a9c8 &= 0xfc;
  }

  steer(d: number): void {
    const m = this.m;
    m.globals.seaFlags2 &= 0x5f;
    this.resetDelegateRouteState(null);
    const F = heroFleet(m);
    F.dir = d;
    if (this.useContinuousPhysics() && d >= 0 && d < 8) {
      this.physics.setHeroTargetHeading(F, DIR8_ANGLES[d], (tx, ty) => this.isSeaTileLand(tx, ty));
    }
    this.helm(d);
  }

  helm(d: number): void {
    if (this.needle === d) return;
    const sys = this.c.sys, g = this.m.globals;
    sys.mouseHide();
    this.helmDraw(0);
    if (!this.c.sys?.timer?.virtual || (g.options & 1)) { this.needle = d; this.helmDraw(9); } else this.needle = 0xff;
    sys.mouseShow();
  }

  helmDraw(base: number): void {
    this.ui.stage.runClassicOnly(() => {
      const n = this.needle; if (n === 0xff) return;
      const col = n > 4 ? 0x3e : n === 0 || n === 4 ? 0x43 : 0x48, y = n < 2 || n === 7 ? 0x110 : n === 2 || n === 6 ? 0x138 : 0x160;
      this.c.art?.drawSheetTile(this.c.scr, "seacompass", n + base, col * 8, y);
    });
  }

  cellSel(): CellSelect { return (this.c.cellSel ??= new CellSelect(this.c as CellSelectContext)); }

  // 2e09:310b = 3119b
  async chooseDest(): Promise<0 | 1> {
    const m = this.m, g = m.globals, sys = this.c.sys, win = this.c.win!, con = this.c.con!, printf = this.c.printf!, F = heroFleet(m);
    g.seaFlags2 |= 0x20;
    sys.mouseHide();
    this.cursor = 0x2840; sys.setCursorShape(0x2840);
    const deleg = g.seaFlags2 & 0x80;
    if (!deleg) {
      this.ui.primitives.promptCellTarget("请指定目的地", () => {
        win.labelBox(0x1b, 0xc8, 0x12, 0x20);
        printf(this.SS.destPrompt);
        con.right = 0x50;
      });
    }
    await this.c.menu!.waitRelease();
    let x: number, y: number;
    const picked = await this.ui.primitives.selectSeaWorldTarget(seaS16(F.x), seaS16(F.y), deleg ? "" : "请指定目的地");
    if (picked.handled) {
      if (sys.mouse) sys.mouse.lastClick = null;
      sys.mouseShow();
      if (!picked.target) return 0;
      x = picked.target.wx; y = picked.target.wy;
    } else {
      const init = (Math.imul(0x18, seaS16(F.y - this.vy1008)) - this.vx1006 + F.x) & 0xffff;
      const si = await this.cellSel().select(0x60, 8, 0x18, 0x10, 0x10, 0x18, seaS16(init));
      if (sys.mouse) sys.mouse.lastClick = null;
      if (!deleg) await this.ui.stage.runClassicAsync(() => win.close());
      sys.mouseShow();
      if (si === -1) return 0;
      x = (si % 0x18) + this.vx1006; y = Math.trunc(si / 0x18) + this.vy1008;
    }
    F.destX = x; F.destY = y;
    const pickedPid = this.portIdAt(x, y);
    this.resetDelegateRouteState(pickedPid !== 0xffff ? (pickedPid & 0xff) : null);
    if (pickedPid !== 0xffff) { const W = this.ptLocal(x, y); this.nearSea(F, W); F.destX = W.x; F.destY = W.y; }
    F.routeFlags = 0x6000;
    g.seaFlags2 = (g.seaFlags2 & 0xdf) | 0x80;
    return 1;
  }

  async fleetsMove(): Promise<void> { await this.ai.seaTick(); }

  // 316b3
  async heading(): Promise<number> {
    const m = this.m, g = m.globals, F = heroFleet(m), f = g.seaFlags2, sys = this.c.sys;
    if (!(f & 0xc0)) return f & 0x20 ? 8 : F.dir;
    const fix = this.heroFixDelegate(F);
    const targetPid = fix ? this.resolveDelegatedPortId(F) : null;
    if ((fix && this.isAtTargetDockRing(F, targetPid)) || (F.x === F.destX && F.y === F.destY)) {
      sys.mouseHide(); await this.dock(targetPid); sys.mouseShow();
      g.seaFlags2 &= 0x7f;
      this.resetDelegateRouteState(null);
      if (g.port !== 0xff) return 0;
      await this.chooseDest();
    }
    let si = this.autoSteer(F);
    if ((si === 0xffff || si > 7) && this.navFixEnabled()) {
      this.recoverDelegateRoute(F);
      si = this.autoSteer(F);
    }
    if (si === 0xffff || si > 7) { g.seaFlags2 &= 0x7f; this.resetDelegateRouteState(null); return 8; }
    F.dir = si;
    return F.dir;
  }

  midPt(f: number | FleetView): SeaPointRef {
    const F = this.asFleet(f);
    return { get x() { return F.midX; }, set x(v) { F.midX = v; }, get y() { return F.midY; }, set y(v) { F.midY = v; } };
  }

  ptLocal(x: number, y: number): SeaPointRef {
    const o = { _x: x & 0xffff, _y: y & 0xffff, get x() { return this._x; }, set x(v) { this._x = v & 0xffff; }, get y() { return this._y; }, set y(v) { this._y = v & 0xffff; } };
    return o;
  }

  get nodes(): Uint8Array {
    return (this.c.nodesRT ??= Uint8Array.from((this.c.mapNodes as Uint8Array | undefined) ?? new Uint8Array(0)));
  }

  nodeW(n: number, off: number): number {
    const N = this.nodes, o = ((n << 4) + off) & 0xffff;
    return ((N[o] ?? 0) | ((N[o + 1] ?? 0) << 8)) & 0xffff;
  }

  // 313b1
  autoSteer(f: number | FleetView): number {
    const F = this.asFleet(f), exR = getFleetRouteExtra(F);
    if (F.x === F.destX && F.y === F.destY) return 8;
    if (!this.route(F)) return 0xffff;
    let tx: number, ty: number;
    if (exR.routeMode & 0x80) { tx = F.midX; ty = F.midY; }
    else if (exR.routeMode & 0x20) { tx = F.destX; ty = F.destY; }
    else { const n = F.getRoutePts(F.routeFlags & 7); tx = this.nodeW(n, 0) & 0x7fff; ty = this.nodeW(n, 2); }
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
    const dir = this.SJ.tab.dir3[3 * ey + ex + 4];
    if (fixHero) {
      this._heroAutoCellKey = cellKey;
      this._heroAutoDir = dir;
    }
    return dir;
  }

  // 241c2
  route(f: number | FleetView): number {
    const F = this.asFleet(f), exR = getFleetRouteExtra(F);
    const di = F.routeFlags & 7, n = F.getRoutePts(di);
    const nx = this.nodeW(n, 0) & 0x7fff, ny = this.nodeW(n, 2);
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
  }

  nextNode(F: FleetView, di: number): void {
    const AE = [0x80, 0x40, 0x20, 0x10], exR = getFleetRouteExtra(F);
    let c = F.routeFlags & ~AE[di] & 0xffff;
    c = (c & 0xfff8) | ((di + 1) & 3) | 0x200;
    F.routeFlags = c;
    if (!(c & 0xf0)) exR.routeMode |= 0x40;
  }

  inRegion(x: number, y: number): 0 | 1 {
    const left = (this.item * 0x2d0 + this.bda6) & 0xffff;
    return ((x - left) & 0xffff) < 0x48 && ((y - this.bdaa) & 0xffff) < 0x48 ? 1 : 0;
  }

  advanceRegionStep(F: FleetView, W: SeaPointRef): 0 | 1 {
    if (this.wayTarget(F, W) && this.pathStep(F, W, 1)) return 1;
    if (this.edgeTarget(F, W)) return 1;
    if (this.clipTarget(F, W) && this.pathStep(F, W, 1)) return 1;
    if (this.navFixEnabled() && this.findReachableRegionWaypoint(F, W) && this.pathStep(F, W, 1)) return 1;
    return 0;
  }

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
      if ((this.nodeW(n, 0) & 0x7fff) === F.x && this.nodeW(n, 2) === F.y) this.nextNode(F, di);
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
      if (navFix && F.addr !== this.fleet && (exR.routeMode & 0x20)) {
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
    if (navFix && F.addr !== this.fleet && (exR.routeMode & 0x20)) {
      exR.routeMode = (exR.routeMode & ~0xa8) | 0x40;
      F.routeFlags &= ~0xf0;
      if (this.routeSearch(F) && this.advanceRegionStep(F, W)) { exR.routeMode |= 0x82; return 1; }
    }
    if (navFix) exR.routeMode &= ~0x80;
    return 0;
  }

  wayTarget(F: FleetView, W: SeaPointRef): 0 | 1 {
    if (getFleetRouteExtra(F).routeMode & 0x20) {
      const b = F.mission;
      if ((b <= 3 || b === 9) && this.inRegion(F.destX, F.destY) && this.landAt(F.destX, F.destY)) {
        this.nearSea(F, W); F.destX = W.x; F.destY = W.y;
      }
      W.x = F.destX; W.y = F.destY;
    } else { const n = F.getRoutePts(F.routeFlags & 7); W.x = this.nodeW(n, 0) & 0x7fff; W.y = this.nodeW(n, 2); }
    return this.inRegion(W.x, W.y);
  }

  wrapX(fx: number, si: number): number {
    if (fx < 0x2d0) { if (si >= 0x5a0) si -= 0x870; } else if (fx >= 0x5a0) { if (si < 0x2d0) si += 0x870; }
    return si;
  }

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
      if (F.addr !== this.fleet) {
        const left = seaS16(this.item * 0x2d0 + this.bda6), top = seaS16(this.bdaa);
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
  }

  clipTarget(F: FleetView, W: SeaPointRef): 0 | 1 {
    const left = seaS16(this.item * 0x2d0 + this.bda6), top = seaS16(this.bdaa);
    const fx = seaS16(F.x), fy = seaS16(F.y);
    let si = this.wrapX(fx, seaS16(W.x)), di = seaS16(W.y);
    const q = (a: number, b: number, c: number): number => Math.trunc(seaS16(Math.imul(a, b)) / seaS16(c));
    if (left > si) { di = seaS16(di + q(fy - di, left - si, fx - si)); si = left; }
    else if (left + 0x48 <= si) { di = seaS16(di + q(fy - di, left - si + 0x46, fx - si)); si = left + 0x46; }
    if (top > di) { si = seaS16(si + q(fx - si, top - di, fy - di)); di = top; }
    else if (top + 0x48 <= di) { si = seaS16(si + q(fx - si, top - di + 0x46, fy - di)); di = top + 0x46; }
    W.x = si; W.y = di;
    return this.inRegion(W.x, W.y);
  }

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
  }

  pathStaysInsideRegion(F: FleetView, target: SeaPointRef): boolean {
    const buf = this.pathBuf!, D = this.SJ.tab.path8;
    const left = (this.item * 0x2d0 + this.bda6) & 0xffff, top = this.bdaa & 0xffff;
    const sx = (F.x - left) & 0xff, sy = (F.y - top) & 0xff;
    const tx = (target.x - left) & 0xff, ty = (target.y - top) & 0xff;
    const marginOk = (px: number, py: number): boolean => {
      const wx = (this.bda6 + px) % 0x2d0, wy = this.bdaa + py;
      const cx = Math.max(0, Math.min(0x1b, (Math.trunc(wx / 24) % 30) - 1));
      const cy = Math.max(0, Math.min(0x2a, Math.trunc(wy / 24) - 1));
      const relTx = tx + this.bda6 - cx * 24, relTy = ty + this.bdaa - cy * 24;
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
        const qx = px + D[k * 3], qy = py + D[k * 3 + 1];
        if (qx < 0 || qx >= 72 || qy < 0 || qy >= 72) continue;
        const v = buf[qy * 72 + qx];
        if (v < bestV) { bestV = v; nx = qx; ny = qy; }
      }
      if (nx === px && ny === py) break;
      px = nx; py = ny;
    }
    return false;
  }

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
  }

  nearestNode(px: number, py: number): number {
    const N = this.SJ.nodeCount;
    let best = 0xffffffff, bi = 0xffff;
    for (let i = N - 1; i >= 0 && best !== 0; i--) {
      const dx = seaS16((this.nodeW(i, 0) & 0x7fff) - px), dy = seaS16(this.nodeW(i, 2) - py);
      let si = dx;
      if (dx > 0x438) si = seaS16(si - 0x870); else if (si < -0x438) si = seaS16(si + 0x870);
      const d = (dy * dy + si * si) >>> 0;
      if (d < best) { best = d; bi = i; }
    }
    return (best === 0 ? 0x8000 : 0) | bi;
  }

  routeSearch(F: FleetView): number {
    const N = this.nodes, AE = [0x80, 0x40, 0x20, 0x10], exR = getFleetRouteExtra(F);
    const fix = this.heroFixDelegate(F);
    const navFix = this.navFixEnabled();
    if ((fix && !this._delegateDirectFallback) || (!fix && navFix && F.addr !== this.fleet)) {
      if (this.inRegion(F.x, F.y) && this.tryDirectInRegionDest(F)) return 1;
    }
    const link = (n: number, k: number): number => this.nodeW(n, 4 + 2 * k);
    const cost = (n: number, k: number): number => N?.[((n << 4) + 0x0c + k) & 0xffff] ?? 0;
    const s0 = this.nearestNode(F.x, F.y), start = s0 & 0x7fff;
    const goal = this.nearestNode(F.destX, F.destY) & 0x7fff;
    if ((s0 & 0x8000) && start === goal) { exR.routeMode |= 0x28; return 1; }
    if (fix || navFix) {
      const heroOnly = F.addr === this.fleet;
      const count = this.SJ.nodeCount;
      const bestCost = new Float64Array(count).fill(Infinity), nextHop = new Int32Array(count).fill(-1);
      bestCost[goal] = 0;
      const q = [goal], inQ = new Uint8Array(count); inQ[goal] = 1;
      while (q.length) {
        const u = q.shift()!; inQ[u] = 0;
        const cu = bestCost[u];
        for (let k = 0; k < 4; k++) {
          const nb = link(u, k);
          if (nb === 0xffff || nb >= count) continue;
          if (heroOnly && nb !== start && !((N?.[((nb << 4) + 1) & 0xffff] ?? 0) & 0x80)) continue;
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
          const nx = this.nodeW(i, 0) & 0x7fff, ny = this.nodeW(i, 2);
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
            const sx = this.nodeW(start, 0) & 0x7fff, sy = this.nodeW(start, 2);
            const nx1 = this.nodeW(n1, 0) & 0x7fff, ny1 = this.nodeW(n1, 2);
            const dot = this.wrapDeltaX(F.x, sx) * this.wrapDeltaX(F.x, nx1) + (seaS16(sy) - seaS16(F.y)) * (seaS16(ny1) - seaS16(F.y));
            if (dot <= 0 && this.wrapDist2(F.x, F.y, nx1, ny1) <= this.wrapDist2(sx, sy, nx1, ny1) * 1.2) entry = n1;
          }
        } else {
          seaTodo("232a6 路線搜尋失敗");
        }
      }
      if (entry >= 0) {
        const ex = this.nodeW(entry, 0) & 0x7fff, ey = this.nodeW(entry, 2);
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
    const hero = F.addr === this.fleet;
    let head = 0, found = 0;
    while (!found && head < E.length) {
      const h = E[head];
      if (h.node === start) break;
      for (let k = 0, mask = 8; k < 4; k++, mask >>= 1) {
        if (h.flags & mask) continue;
        const nb = link(h.node, k); if (nb === 0xffff) continue;
        const c = (cost(h.node, k) + h.cost) & 0xffff;
        if (hero && !((N?.[((nb << 4) + 1) & 0xffff] ?? 0) & 0x80)) continue;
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
      if (vis[cur] < 0) { seaTodo("232a6 路線搜尋失敗 (原版讀到堆疊上的殘值)"); break; }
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
  }

  // 314eb
  shipSpeedAt(h: number, wStr: number, wDir: number): number {
    const m = this.m, T = this.SJ.tab.windSpeed;
    const k = Math.abs(wDir - h) & 0xff, row = k * 8, beat = k >= 3 && k <= 5;
    let best = 0xc8, fore = 0;
    for (let i = 0; i < 10; i++) {
      const S = heroShipSlot(m, i), M = m.crewSlot(i);
      if ((S.flags & 0x30) !== 0x10) continue;
      const ship = m.ship(S.ship), Ty = m.shipType(ship.type);
      const P = m.person(M.captain);
      let ws: number;
      if (!(ship.flags & 0x10)) { ws = wStr < 3 ? 3 : wStr; fore = (fore - 1) & 0xff; } else ws = wStr;
      let v = Math.trunc(seaS16(Math.imul((T[row + Ty.buildLevel] * S.propulsion) & 0xffff, ws)) / 0x96) & 0xff;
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
  }

  // 31728
  stepFleet(h: number, out: { crossed?: number; x?: number; y?: number }): 0 | 1 {
    const m = this.m, F = heroFleet(m), X = this.SJ.tab.dirX, Y = this.SJ.tab.dirY, b = m.globals.windCur;
    const cd = (b & 0x38) >> 3, cs = b & 7;
    out.crossed = 0;
    const ddx = seaS8(Math.imul(X[h], seaS8(this.speed)) + Math.imul(X[cd], cs)), ddy = seaS8(Math.imul(Y[h], seaS8(this.speed)) + Math.imul(Y[cd], cs));
    const fx = seaS8(ddx + F.subX), fy = seaS8(ddy + F.subY);
    let px = seaS16(F.x) % 0x2d0, py = seaS16(F.y), ax = 0, ay = 0;
    if (fx >= 0x3c) { px++; ax = -0x3c; } else if (fx < 0) { px--; ax = 0x3c; }
    if (fy >= 0x3c) { py++; ay = -0x3c; } else if (fy < 0) { py--; ay = 0x3c; }
    else if (!ax) { F.subX = fx; F.subY = fy; out.x = px; out.y = py; return 0; }
    const base = (this.item * 0x2d0) & 0xffff;
    if (px < 0 || px >= 0x2cf) { px += seaSgn(ddx); py = seaS16(F.y); out.crossed = 1; }
    if (py < 0 || py >= 0x437) {
      px = seaS16(F.x) % 0x2d0;
      if (py >= 0 && py < 0x438) { py += seaSgn(ddy); out.crossed = 1; } else py = seaS16(F.y);
    }
    out.x = px; out.y = py;
    if (!out.crossed && this.landAt(px, py)) {
      out.x = seaS16(F.x) % 0x2d0; out.y = seaS16(F.y);
      if (this.landAt(seaS16(F.x) + seaSgn(ddx), seaS16(F.y) + seaSgn(ddy))) return 1;
      F.subX = fx; F.subY = fy;
      if (ax) F.subX = ddx > 0 ? 0x3b : 0;
      if (ay) F.subY = ddy > 0 ? 0x3b : 0;
      return 0;
    }
    F.x = (px + base + 0x870) % 0x870;
    F.y = (py + 0x438) % 0x438;
    F.subX = ax + fx; F.subY = ay + fy;
    return 0;
  }

  findReachableRegionWaypoint(F: FleetView, W: SeaPointRef): 0 | 1 {
    const D = this.SJ.tab.path8;
    const left = (this.item * 0x2d0 + this.bda6) & 0xffff, top = this.bdaa & 0xffff;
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
          const nx = x + D[k * 3], ny = y + D[k * 3 + 1];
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
  }

  recoverDelegateRoute(F: FleetView): void {
    this._heroAutoCellKey = null;
    this._heroAutoDir = -1;
    const exR = getFleetRouteExtra(F);
    exR.routeMode = (exR.routeMode & ~0xa8) | 0x42;
    F.routeFlags &= ~0xf0;
    this.routeSearch(F);
  }

  recoverBlockedStep(F: FleetView, prefDir: number, out: { crossed?: number; x?: number; y?: number }): 0 | 1 {
    this._heroAutoCellKey = null;
    this._heroAutoDir = -1;
    const exR = getFleetRouteExtra(F), W = this.midPt(F);
    exR.routeMode = (exR.routeMode & ~0x80) | 2;
    if (!this.regionRoute(F)) this.recoverDelegateRoute(F);
    let si2 = this.autoSteer(F);
    if (si2 === 0xffff || si2 > 7) si2 = prefDir;
    const tgt = this.ptLocal(W.x, W.y);
    if (!(exR.routeMode & 0x80)) this.wayTarget(F, tgt);
    const bfsDir = this.bfsNextStepDir(F, tgt);
    const order = [si2, bfsDir, prefDir, (si2 + 1) & 7, (si2 - 1) & 7, (si2 + 2) & 7, (si2 - 2) & 7, (si2 + 3) & 7, (si2 - 3) & 7, (si2 + 4) & 7];
    const seen = new Set<number>();
    for (const cand of order) {
      if (cand < 0 || cand > 7 || seen.has(cand)) continue;
      seen.add(cand);
      const px = F.x, py = F.y;
      if (!this.stepFleet(cand, out) && (F.x !== px || F.y !== py || !this.landAt(F.x, F.y))) {
        F.dir = cand;
        return 1;
      }
    }
    return 0;
  }

  bfsNextStepDir(f: number | FleetView, targetOpt: SeaPointRef | null = null): number {
    const F = this.asFleet(f), T = targetOpt ?? this.midPt(F);
    if (!this.pathField(F, T)) {
      const alt = this.ptLocal(T.x, T.y);
      if (!this.findReachableRegionWaypoint(F, alt) || !this.pathField(F, alt)) return -1;
    }
    const buf = this.pathBuf!, D = this.SJ.tab.path8;
    const left = (this.item * 0x2d0 + this.bda6) & 0xffff, top = this.bdaa & 0xffff;
    const sx = seaS16(F.x - left), sy = seaS16(F.y - top);
    if (sx < 0 || sx >= 72 || sy < 0 || sy >= 72) return -1;
    let best = buf[sy * 72 + sx], bd = -1;
    for (let k = 0; k < 8; k++) {
      const nx = sx + D[k * 3], ny = sy + D[k * 3 + 1];
      if (nx < 0 || nx >= 72 || ny < 0 || ny >= 72) continue;
      const w = buf[ny * 72 + nx];
      if (w < best) { best = w; bd = k; }
    }
    if (bd < 0) return -1;
    return this.SJ.tab.dir3[(D[bd * 3 + 1] + 1) * 3 + (D[bd * 3] + 1)];
  }

  async heroMove(): Promise<void> {
    const m = this.m, F = heroFleet(m);
    let si = await this.heading();
    if (this.port !== 0xff) return;
    if (this.useContinuousPhysics()) {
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
      return;
    }
    if (si !== 8) {
      const a = m.globals.portFlags;
      this.speed = this.shipSpeedAt(si, a & 7, (a & 0x38) >> 3) & 0xff;
      const ox = F.x, oy = F.y, oSubX = F.subX, oSubY = F.subY, out: { crossed?: number; x?: number; y?: number } = {};
      if (this.stepFleet(si, out)) {
        this._heroAutoCellKey = null;
        this._heroAutoDir = -1;
        si = (si + 1) & 7;
        if (this.stepFleet(si, out)) {
          si = (si - 2) & 7;
          if (this.stepFleet(si, out)) {
            if (this.navFixEnabled() && (m.globals.seaFlags2 & 0x80)) this.recoverBlockedStep(F, (si + 1) & 7, out);
            else this.blocked();
          }
        }
      }
      if (this.navFixEnabled() && (m.globals.seaFlags2 & 0x80)) {
        const exactKey = `${F.x},${F.y},${F.subX},${F.subY}`;
        if (this._heroLastKey === exactKey) {
          this._heroStuckTicks = (this._heroStuckTicks || 0) + 1;
        } else {
          this._heroLastKey = exactKey;
          this._heroStuckTicks = 0;
        }
        const tileKey = `${F.x},${F.y}`;
        if (this._heroLastTileKey === tileKey) {
          this._heroTileTicks = (this._heroTileTicks || 0) + 1;
        } else {
          this._heroLastTileKey = tileKey;
          this._heroTileTicks = 0;
        }
        if ((this._heroStuckTicks >= 8 || this._heroTileTicks >= 64) && (this.speed > 0 || (m.globals.windCur & 7) > 0)) {
          this.recoverBlockedStep(F, si, out);
          if (F.x !== ox || F.y !== oy || F.subX !== oSubX || F.subY !== oSubY) {
            this._heroStuckTicks = 0;
            this._heroTileTicks = 0;
          }
        }
      } else {
        this._heroStuckTicks = 0;
        this._heroTileTicks = 0;
        this._heroLastKey = null;
        this._heroLastTileKey = null;
      }
      if (out.crossed) {
        this.item = Math.trunc(seaS16(F.x) / 0x2d0) & 0xff;
        const r = this.regionOf(); this.region = r; this.decodeRegion(r);
        if (this.landAt(seaS16(F.x), seaS16(F.y))) {
          F.x = ox; F.y = oy;
          this.item = Math.trunc(seaS16(F.x) / 0x2d0) & 0xff;
        } else {
          if ((out.x ?? 0) < 0 || (out.x ?? 0) >= 0x2cf) this.vx1006 = Math.trunc(seaS16(F.x) / 24) * 24;
          if ((out.y ?? 0) < 0 || (out.y ?? 0) >= 0x437) this.vy1008 = Math.trunc(seaS16(F.y) / 24) * 24;
        }
        this.region = 0xffff;
        F.midX = (seaS16(F.midX) + 0x870) % 0x870;
      }
    }
    this.scroll();
  }

  blocked(): void {
    const F = heroFleet(this.m);
    if (this.navFixEnabled() && (this.m.globals.seaFlags2 & 0x80)) {
      const out: { crossed?: number; x?: number; y?: number } = {};
      this.recoverBlockedStep(F, F.dir, out);
      return;
    }
    this.pathStep(F, this.midPt(F), 0);
  }

  _runPathFieldPass(F: FleetView, T: SeaPointRef, allowNarrow1x1: boolean): 0 | 1 {
    const D = this.SJ.tab.path8, N = 72 * 72, Q = new Int32Array(N);
    const buf = (this.pathBuf ??= new Uint16Array(0x8000)); buf.fill(0);
    const left = (this.item * 0x2d0 + this.bda6) & 0xffff, top = this.bdaa & 0xffff;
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
        const nx = (x + D[k * 3]) & 0xff, ny = (y + D[k * 3 + 1]) & 0xff;
        if (nx >= 72 || ny >= 72) continue;
        if (nx === sx && ny === sy) {
          this._lastPathCost = (d + D[k * 3 + 2]) & 0xffff;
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
        buf[n] = (d + D[k * 3 + 2]) & 0xffff;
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
  }

  pathField(f: number | FleetView, T: SeaPointRef): 0 | 1 {
    const F = this.asFleet(f);
    if (this._runPathFieldPass(F, T, false)) return 1;
    return 0;
  }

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
  }

  pathStep(f: number | FleetView, T: SeaPointRef, mode: number): 0 | 1 {
    const F = this.asFleet(f), D = this.SJ.tab.path8, navFix = this.navFixEnabled();
    if (!this.pathField(F, T)) return 0;
    const buf = this.pathBuf!;
    const left = (this.item * 0x2d0 + this.bda6) & 0xffff, top = this.bdaa & 0xffff;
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
        const nx = x + D[k * 3], ny = y + D[k * 3 + 1];
        if (nx < 0 || nx >= 72 || ny < 0 || ny >= 72) continue;
        const w = buf[(cur + D[k * 3 + 1] * 72 + D[k * 3]) & 0x7fff];
        if (w < best) { best = w; bd = k; foundStep = true; }
      }
      if (navFix && !foundStep) break;
      cur = seaS16(cur + D[bd * 3] + 72 * D[bd * 3 + 1]); path.push(cur); x += D[bd * 3]; y += D[bd * 3 + 1];
    }
    if (!path.length) return 0;
    let y0 = Math.trunc(path[0] / 72), x0 = path[0] % 72, run = 0, si = 1;
    let d = this.SJ.tab.dir3[(y0 - fy) * 3 + (x0 - fx) + 4];
    const X = this.SJ.tab.dirX, Y = this.SJ.tab.dirY, next = (k: number): number => (x0 + X[k]) + (y0 + Y[k]) * 72;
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
  }

  scroll(): void {
    const gm = this.m, F = heroFleet(gm), m = this.c?.sys?.timer?.virtual ? gm.globals.seaScroll : 0;
    const rx = seaS16(F.x) - this.vx1006, si = this.vx1006 % 0x2d0;
    if (11 - m > rx) { if (si > 0) this.vx1006 = this.vx1006 - 1; }
    else if (m + 11 < rx) { if (si < 0x2b8) this.vx1006 = this.vx1006 + 1; }
    const ry = seaS16(F.y) - this.vy1008, dy = this.vy1008;
    if (11 - m > ry) { if (dy > 0) this.vy1008 = dy - 1; }
    else if (m + 11 < ry) { if (dy < 0x420) this.vy1008 = dy + 1; }
  }

  // ================= 2e09:2f3d = 30fcd =================
  async discover(): Promise<void> {
    const m = this.m, F = heroFleet(m), rng = this.c.sys.rng;
    if (this.port !== 0xff) return;
    const sight = seaUmax(this.sight, 2);
    for (let i = 0; i < 10; i++) {
      const enc = getSeaEncounter(m, i);
      if (enc.x !== F.x || enc.y !== F.y) continue;
      enc.x = 0; enc.y = 0;
      await this.seaEvent(enc.eventId);
      this.monsterRead(i);
      setSeaEncounterIndex(m, (getSeaEncounterIndex(m) + 1) & 0xff);
      return;
    }
    let skill = m.heroPerson().getStats(3);
    for (let i = 0; i < 0x1e; i++) { const n = m.partyCrew(i); if (n !== 0xff && m.person(n).getStats(3) > skill) skill = m.person(n).getStats(3); }
    for (let di = 0; di < 0x82; di++) {
      const R = m.port(di);
      if (R.region & 0x30) continue;
      const x = seaS16(R.x), y = seaS16(R.y);
      if (!this.near(2, x, y)) {
        if (!this.inSight(sight, x, y)) continue;
        if (rng.random(0xc8) >= skill) return;
      }
      appendTradeLog(m, this.c.rt!, 9, di, 0, 0);
      R.region |= 0x10;
      await this.found(0, di);
      return;
    }
    for (let di = 0; di < 0x64; di++) {
      const R = m.discovery(di);
      if (R.flags & 0xc0) continue;
      const x = seaS16(R.x), y = seaS16(R.y);
      if (!this.near(2, x, y)) {
        if (!this.inSight(sight, x, y)) continue;
        if (rng.random(0xc8) >= skill) return;
      }
      R.flags |= 0x40;
      await this.found(1, 0);
      return;
    }
  }

  near(r: number, x: number, y: number): boolean {
    const F = this.fleet, fx = this.wx(F), fy = this.wy(F);
    return Math.abs(this.wrapDeltaX(fx, x)) <= r && Math.abs(fy - y) <= r;
  }

  inSight(r: number, x: number, y: number): boolean {
    if ((this.m.globals.weather & 15) === 3) return false;
    if (!this.near(r, x, y)) return false;
    return x >= this.vx1006 && x < this.vx1006 + 0x18 && y >= this.vy1008 && y < this.vy1008 + 0x18;
  }

  async found(kind: number, id: number): Promise<void> {
    const sys = this.c.sys, con = this.c.con!, printf = this.c.printf!, message = this.c.message!, win = this.c.win!, menu = this.c.menu!, m = this.m;
    let fame = 0x32;
    this.decodeRegion(this.region);
    sys.mouseHide();
    this.drawMap();
    const l = con.left, r = con.right;
    if (!this.b.beginWideTalk(null)) win.shadowedSaved(0x10, 0xa0, 0x24, 0x80, 0);
    con.puts(this.SS.captain);
    if (kind === 0) {
      printf(this.SS.foundPort, m.port(id).nameBytes);
      fame = id >= 0x64 ? 0x32 : (0x19 * m.portEconomy(id).regionGroup) & 0xffff;
    } else con.puts(this.SS.foundVillage);
    if (fame) {
      const H = m.heroInfo();
      H.adventureFame = H.adventureFame + seaUmin(50000 - H.adventureFame, fame);
      message(0x1dc, fame);
    }
    await menu.waitPrompt(); await win.close();
    sys.mouseShow();
    con.left = l; con.right = r;
  }

  monsterRead(i: number): void {
    const m = this.m, M = this.P.monster as Uint8Array, enc = getSeaEncounter(m, i);
    let pos = getSeaEncounterIndex(m) * 5;
    if (pos < M.length) enc.x = (enc.x & 0xff00) | M[pos++];
    if (pos < M.length) enc.x = (enc.x & 0x00ff) | (M[pos++] << 8);
    if (pos < M.length) enc.y = (enc.y & 0xff00) | M[pos++];
    if (pos < M.length) enc.y = (enc.y & 0x00ff) | (M[pos++] << 8);
    if (pos < M.length) enc.eventId = M[pos];
  }

  async seaEvent(n: number): Promise<void> {
    const sys = this.c.sys, con = this.c.con!, message = this.c.message!, win = this.c.win!, menu = this.c.menu!, sfx = this.c.sfx;
    sys.mouseHide();
    if (this.seaEventFn(n & 0xff)) {
      const l = con.left, r = con.right;
      sfx?.voice(0x0c44); sfx?.note(0x30); await sys.waitTicks(0x1e); sfx?.off(); await sys.waitTicks(0x14);
      sfx?.voice(0x0c44); sfx?.note(0x30); await sys.waitTicks(0x1e); sfx?.off();
      if (!this.b.beginWideTalk(null)) win.shadowedSaved(0x10, 0xa0, 0x24, 0x80, 0);
      con.puts(this.SS.seaEvent); await menu.waitPrompt(); await win.close();
      for (let i = 0; i < 2; i++) {
        if (!this.b.beginWideTalk(null)) win.shadowedSaved(0x10, 0xa0, 0x24, 0x80, 0);
        message((((n & 0xff) + 0xff) * 2 + i) & 0xffff); await menu.waitPrompt(); await win.close();
      }
      con.left = l; con.right = r;
      this.seaPanel();
      sfx?.off();
    }
    sys.mouseShow();
  }

  seaEventFn(n: number): 0 | 1 {
    const m = this.m, H = m.globals.hero;
    const other = (): number => { for (let i = 9; i >= 0; i--) if ((heroShipSlot(m, i).flags & 0x30) === 0x10 && m.crewSlot(i).captain !== H) return i; return -1; };
    const has = (i: number): boolean => (heroShipSlot(m, i).flags & 0x30) === 0x10;
    switch (n) {
      case 0:
        for (let i = 0; i < 10; i++) if (has(i)) {
          const S = heroShipSlot(m, i), p = seaS16(Math.imul(0x19, seaS16(S.crew)) & 0xffff);
          S.crew = S.crew + Math.trunc(p / -100);
        }
        return 1;
      case 1: {
        const cnt = this.b.captainPool(), L = this.c.persons!;
        for (let i = 0; i < cnt; i++) { const P = m.person(L[i] & 0xff), cur = P.getStats(4); P.setStats(4, cur - seaUmin(cur, 10)); }
        return 1;
      }
      case 2: {
        const i = other(); if (i < 0) return 0;
        const S = heroShipSlot(m, i), M = m.crewSlot(i);
        S.flags &= 0xef; m.person(M.captain).role = 6; M.captain = 0xff;
        return 1;
      }
      case 3: return 1;
      case 4: {
        const cnt = this.b.fleetShips(), L = this.c.persons!;
        for (let i = 0; i < cnt; i++) { const M = m.crewSlot(L[i] & 0xff); M.morale = M.morale + seaUmin(10, 100 - M.morale); }
        return 1;
      }
      case 5: { const i = other(); if (i < 0) return 0; const S = heroShipSlot(m, i); S.propulsion >>= 1; return 1; }
      case 6:
        for (let i = 0; i < 10; i++) if (has(i)) {
          const M = m.crewSlot(i);
          for (let k = 0; k < 5; k++) { M.setCargoGoods(k, 0xff); M.setCargoAmts(k, 0); }
        }
        return 1;
      case 7:
        for (let i = 0; i < 10; i++) if (has(i)) { const M = m.crewSlot(i); M.morale = M.morale - seaUmin(M.morale, 10); }
        return 1;
      case 8: {
        const i = other(); if (i < 0) return 0;
        const S = heroShipSlot(m, i); S.durability >>= 1; this.fleetDurability(heroFleet(m));
        return 1;
      }
      case 9: { const P = m.heroPerson(), v = P.getStats(7); P.setStats(7, v - seaUmin(v, 0x1e)); return 1; }
    }
    return 0;
  }

  // ================= 每日 195b6 (只在海上) =================
  async seaDaily(): Promise<void> {
    if (this.port !== 0xff) return;
    this.foodDaily(); this.waterDaily();
    await this.rats(); await this.scurvy(); await this.lost();
  }

  async rats(): Promise<void> {
    const m = this.m;
    if (!(m.globals.weather & 0x10)) await this.ratsStart();
    if (m.globals.weather & 0x10) for (let i = 0; i < 10; i++) if (this.present(i)) { const M = m.crewSlot(i); M.food = M.food - seaUmin(10, M.food); }
  }

  async ratsStart(): Promise<void> {
    const m = this.m, g = m.globals, H = m.heroPerson(), rng = this.c.sys.rng, di = H.getStats(7), si = H.navLevel;
    if (g.weather & 0x10 || this.bda8 & 0x40 || g.daysAtSea <= 0x1e) return;
    if (rng.random(Math.trunc(si / 5) + 2)) return;
    if (rng.random(0x69) <= di) return;
    await this.seaNotice(0x39, 0x1d9);
    g.weather |= 0x10;
  }

  async seaNotice(pic: number, msg: number): Promise<void> {
    const sys = this.c.sys, graph = this.c.graph!, message = this.c.message!, menu = this.c.menu!, win = this.c.win!;
    const eventArtUrl = this.ui.primitives.resolveEventArtUrl("GRAPH.DAT", pic);
    sys.mouseHide();
    this.clearCache();
    if (!eventArtUrl) graph.draw(pic, 0xa0, 0x10);
    this.b.crewSpeaks();
    message(msg);
    if (eventArtUrl) this.ui.primitives.setDialogEventArtUrl(eventArtUrl);
    await menu.waitPrompt();
    await win.close();
    sys.mouseShow();
  }

  async scurvy(): Promise<void> {
    const m = this.m, g = m.globals, rng = this.c.sys.rng;
    if (!(g.weather & 0x20)) {
      if (g.daysAtSea > 0x3c && rng.random(0x69) > m.heroPerson().getStats(7)) { await this.seaNotice(0x3b, 0x1da); g.weather |= 0x20; }
    }
    if (g.weather & 0x20) for (let i = 0; i < 10; i++) {
      if (!this.present(i)) continue;
      const S = heroShipSlot(m, i), P = m.person(m.crewSlot(i).captain);
      const v = (rng.random(2) + Math.trunc((100 - P.getStats(2)) / 5)) & 0xffff;
      S.crew = S.crew - seaUmin(v, S.crew);
    }
  }

  async lost(): Promise<void> {
    const m = this.m, sys = this.c.sys, palette = this.c.palette!, message = this.c.message!, menu = this.c.menu!, win = this.c.win!;
    let n = 0, crew = 0;
    for (let i = 0; i < 10; i++) if (this.present(i)) { crew = (crew + heroShipSlot(m, i).crew) & 0xffff; n++; }
    if (crew && n) return;
    if (palette.ending) return;
    sys.mouseHide();
    if (!this.b.beginWideTalk(null)) win.shadowedSaved(0x12, 0x80, 0x22, 0x60, 0);
    message(n ? 0x1ba : 0x1ba + 0x87); await menu.waitPrompt(); await win.close();
    sys.mouseHide();
    await palette.fadeBlack();
    palette.ending = 0x19;
  }

  // ================= 天候 (1a011 的海上部分) =================
  async weatherStart(): Promise<void> {
    const m = this.m, g = m.globals, rng = this.c.sys.rng, [w, c] = this.clock!.windAt(heroFleet(m));
    if (!(w & 0x80)) return;
    let best = m.heroPerson().getStats(7);
    for (let i = 0; i < 0x1e; i++) {
      const n = m.partyCrew(i); if (n === 0xff) continue;
      const P = m.person(n), job = P.role;
      if ((job === 3 || job === 5) && P.getStats(7) > best) best = P.getStats(7);
    }
    let sum = 0, cnt = 0;
    for (let i = 0; i < 10; i++) if (this.present(i)) { sum += m.crewSlot(i).figurehead; cnt++; }
    if (rng.random(0x9b) <= best + 0x32) return;
    if (rng.random(0x0b) <= Math.floor(sum / cnt)) return;
    if (w & 0x40) await this.overboard();
    switch (c & 0xc0) {
      case 0x40: if (rng.random(7) + 3 >= (g.portFlags & 7) && !g.cooldown10a6) { await this.weatherBegin(0x154, 1); this.stormSound(); } break;
      case 0x80: if (rng.random(6) >= (g.portFlags & 7)) await this.weatherBegin(0x158, 2); break;
      case 0xc0: if (!rng.random(10) && rng.random(6) >= (g.portFlags & 7)) await this.weatherBegin(0x15c, 3); break;
    }
  }

  async overboard(): Promise<void> {
    const m = this.m, rng = this.c.sys.rng;
    for (let i = 0; i < 10; i++) {
      const M = m.crewSlot(i);
      if (!this.present(i) || M.captain === m.globals.hero) continue;
      const P = m.person(M.captain);
      if (rng.random(100) <= P.getStats(7)) continue;
      if (!(P.portrait & 0xc000)) continue;
      this.dropShip(i, M);
      await this.shipLostMsg(i);
      return;
    }
  }

  dropShip(i: number, M: CrewSlotView): void {
    const m = this.m, c = M.captain;
    for (let k = 0; k < 0x1e; k++) if (m.partyCrew(k) === c) {
      m.setPartyCrew(k, 0xff);
      const P = m.person(c); P.stayPort = 0xff; P.face &= 0xdf;
      break;
    }
    this.removeShip(i);
  }

  removeShip(i: number): void {
    this.b.removeShip(i);
  }

  async shipLostMsg(i: number): Promise<void> {
    if (this.port !== 0xff) return;
    const sys = this.c.sys, message = this.c.message!, con = this.c.con!, m = this.m, ship = m.ship(i);
    sys.mouseHide();
    const p = this.b.crewSpeaks();
    message(p !== 0xff && (m.person(p).flags & 8) ? 0x151 : 0x150, ship.nameBytes);
    await this.c.menu!.waitPrompt(); await this.c.win!.close();
    sys.mouseShow();
    con.right = 0x50;
  }

  watcher(): number {
    const m = this.m; let a = 0xffff, b = 0xffff;
    let pa: PersonView | null = null, pb: PersonView | null = null;
    for (let i = 0; i < 0x1e; i++) {
      const n = m.partyCrew(i); if (n === 0xff) continue;
      const P = m.person(n), j = P.role;
      if (j === 3) { pa = P; a = n; } else if (j === 5) { pb = P; b = n; }
    }
    if (b === 0xffff && a === 0xffff) return 0xffff;
    if (b === 0xffff) return a;
    if (a !== 0xffff && pb!.getStats(3) < pa!.getStats(3)) return a;
    return b;
  }

  async weatherBegin(msg: number, kind: number): Promise<void> {
    const m = this.m, g = m.globals, sys = this.c.sys, message = this.c.message!, menu = this.c.menu!, win = this.c.win!;
    const di = this.watcher();
    g.weather = (g.weather & 0xf0) | kind | 0x40;
    if (di === 0xffff) return;
    const P = m.person(di);
    if ((this.c.sys.rng.random(100) & 0xff) > P.getStats(3)) return;
    if (this.port !== 0xff) return;
    sys.mouseHide();
    this.b.talkPerson(di);
    if (P.getStats(2) < 0x46) msg += 2;
    message(P.flags & 8 ? msg + 1 : msg);
    await menu.waitPrompt(); await win.close();
    sys.mouseShow();
  }

  async crewSay(m0: number, m1: number, eventPic: number | null = null): Promise<void> {
    const message = this.c.message!, menu = this.c.menu!, win = this.c.win!, graph = this.c.graph!, m = this.m;
    const eventArtUrl = eventPic !== null ? this.ui.primitives.resolveEventArtUrl("GRAPH.DAT", eventPic) : null;
    if (eventPic !== null) {
      this.clearCache();
      if (!eventArtUrl) graph.draw(eventPic, 0xa0, 0x10);
    }
    const p = this.b.crewSpeaks();
    message(p !== 0xff && (m.person(p).flags & 8) ? m1 : m0);
    if (eventArtUrl) this.ui.primitives.setDialogEventArtUrl(eventArtUrl);
    await menu.waitPrompt(); await win.close();
  }

  async weatherOngoing(): Promise<void> {
    const m = this.m, g = m.globals, sys = this.c.sys;
    if (g.weather & 0x40) {
      sys.mouseHide();
      const si = ((g.weather & 15) + 0xaf) * 2;
      await this.crewSay(si, si + 1, (g.weather & 15) === 1 ? 0x3a : null);
      this.drawMap();
      sys.mouseShow();
      g.weather = (g.weather & 0xbf) | 0x80;
    }
    switch (g.weather & 15) {
      case 1: await this.storm(); break;
      case 2: await this.calm(); break;
      case 3: await this.fog(); break;
    }
    this.c.palette!.selectTimePalette(this.time, true, g.weather);
  }

  async storm(): Promise<void> {
    const m = this.m, g = m.globals, sys = this.c.sys, palette = this.c.palette!, message = this.c.message!, menu = this.c.menu!, win = this.c.win!, rng = sys.rng, F = heroFleet(m);
    if (!(g.seaFlags2 & 0x18)) {
      for (let i = 0; i < 10; i++) {
        const M = m.crewSlot(i), S = heroShipSlot(m, i);
        if ((S.flags & 0x30) !== 0x10) continue;
        const P = m.person(M.captain), ship = m.ship(S.ship);
        const cx = Math.floor(P.navLevel / 5) + 3;
        let si = seaUmin(10, (Math.trunc((100 - P.getStats(1)) / cx) + 1) & 0xffff);
        si = (si + rng.random(2)) & 0xffff;
        if (!(ship.flags & 0x40)) si = (5 * si) & 0xffff;
        S.durability -= seaUmin(S.durability, si);
        const h = Math.trunc(seaS16(si) / 2);
        S.propulsion -= seaUmin(S.propulsion, h);
        S.turn -= seaUmin(S.turn, h);
        const mx = seaUmax(m.shipType(ship.type).durability >> 2, (S.maxDurability - 1) & 0xffff) & 0xff;
        S.maxDurability = mx;
        S.durability = seaUmin(mx, S.durability);
        if (S.durability) continue;
        if (M.captain === g.hero) { await palette.fadeBlack(); palette.ending = 0x18; return; }
        sys.mouseHide();
        const cap = M.captain, Pc = m.person(cap);
        if (!(Pc.portrait & 0xc000)) {
          let k = 0; while (k < 0x1e && m.partyCrew(k) !== cap) k++;
          if (k < 0x1e) m.setPartyCrew(k, 0xff);
          const p = this.b.crewSpeaks();
          message(p !== 0xff && (m.person(p).flags & 8) ? 0x167 : 0x166, m.ship(S.ship).nameBytes);
          message(0x329, Pc.givenNameBytes);
          if (k < 0x1e) m.setPartyCrew(k, cap); else setPartySalaryUnit(m, 0, cap);
          this.removeShip(i);
        } else {
          this.dropShip(i, M);
          const p = this.b.crewSpeaks();
          message(p !== 0xff && (m.person(p).flags & 8) ? 0x167 : 0x166, m.ship(S.ship).nameBytes);
        }
        await menu.waitPrompt(); await win.close();
        sys.mouseShow();
      }
      this.fleetDurability(F);
    }
    g.portFlags |= 7;
    if (!(g.weather & 0x80) && (!rng.random(8) || !(g.portFlags & 0x80))) {
      this.c.sfx?.off();
      g.weather &= 0xf0;
      sys.mouseHide(); await this.crewSay(0x168, 0x169); sys.mouseShow();
    }
    this.seaPanel();
  }

  fleetDurability(f: number | FleetView): void {
    const F = this.asFleet(f); let sum = 0;
    for (let i = 0; i < 10; i++) { const S = fleetShipSlot(F, i); if ((S.flags & 0x30) === 0x10) sum += S.durability; }
    F.strength = Math.trunc((sum + 4) / 5);
    if (!sum) F.flags &= 0xfe;
  }

  async calm(): Promise<void> {
    const g = this.m.globals, rng = this.c.sys.rng, [w] = this.clock!.windAt(heroFleet(this.m)), sys = this.c.sys;
    if (!(g.weather & 0x80) && !rng.random(0x14) && (w & 7)) {
      g.weather &= 0xf0;
      sys.mouseHide(); await this.crewSay(0x16a, 0x16b); sys.mouseShow();
    }
    g.portFlags &= 0xf8;
  }

  async fog(): Promise<void> {
    const g = this.m.globals, rng = this.c.sys.rng, sys = this.c.sys, message = this.c.message!, menu = this.c.menu!, win = this.c.win!;
    if (g.weather & 0x80) return;
    if (rng.random(0x1e) && (g.portFlags & 0x80)) return;
    g.weather &= 0xf0;
    sys.mouseHide(); this.b.crewSpeaks(); message(0x16c); await menu.waitPrompt(); await win.close(); sys.mouseShow();
  }

  // ================= 靠港 0fea:c0d9 = 1bf79 =================
  async dock(preferPortId: number | null = null): Promise<void> {
    const m = this.m, g = m.globals, F = this.fleet, T = this.SJ.tab.dock12;
    let cx = (Math.trunc(this.wx(F) / 24) % 30) - 1, cy = (Math.trunc(this.wy(F) / 24) % 45) - 1;
    cx = cx < 0 ? 0 : cx > 0x1b ? 0x1b : cx; cy = cy < 0 ? 0 : cy > 0x2a ? 0x2a : cy;
    const rx = seaS16((this.wx(F) % 0x2d0) - 24 * cx), ry = seaS16(this.wy(F) - 24 * cy);
    const passes = preferPortId !== null ? [preferPortId, null] : [null];
    for (const targetId of passes) {
      for (let k = 0; k < 12; k++) {
        const x = T[2 * k] + rx, y = T[2 * k + 1] + ry;
        if (x < 0 || x >= 0x60 || y < 0 || y >= 0x60) continue;
        const t = this.map[y * 0x60 + x];
        if (t !== 0x74 && t !== 0x78) continue;
        const pid = this.portIdAt(this.wx(F) + T[2 * k], this.wy(F) + T[2 * k + 1]) & 0xff;
        if (targetId !== null && pid !== targetId) continue;
        g.port = pid;
        if (!(await this.askDock())) { g.port = 0xff; return; }
        g.seaFlags2 |= 0x20;
        this.resetDelegateRouteState(null);
        appendTradeLog(m, this.c.rt!, 0, g.daysAtSea, 0, 0, g.port);
        await this.arrival();
        await this.enter();
        if (targetId !== null) return;
      }
    }
  }

  portIdAt(x: number, y: number): number {
    const m = this.m;
    for (let i = 0; i < 0x82; i++) { const R = m.port(i); if (R.x === (x & 0xffff) && R.y === (y & 0xffff)) return i; }
    return 0xffff;
  }

  async askDock(): Promise<number> {
    const message = this.c.message!, menu = this.c.menu!, win = this.c.win!;
    this.b.crewSpeaks();
    message(0x16d, this.m.currentPort().nameBytes);
    const r = await menu.yesNo();
    await win.close();
    return r;
  }

  async arrival(): Promise<void> {
    const m = this.m, g = m.globals, rng = this.c.sys.rng, port = g.port;
    const R0 = m.port(port);
    R0.region |= 0x50;
    g.seaFlags2 |= 0x20;
    g.weather &= 0xc0;
    this.c.sfx?.off();
    const a = seaUmin(g.daysAtSea, 0x46), b2 = seaUmin(g.daysAtSea, 0x64);
    const g2 = Math.imul(b2, b2) & 0xffff, g1 = (Math.imul(a, a) << 1) & 0xffff;
    const H = m.heroPerson();
    if (this.levelUp(H, g1)) await this.levelMsg(H, 0);
    for (let k = 0; k < 0x1e; k++) {
      const n = m.partyCrew(k); if (n === 0xff) continue;
      const P = m.person(n), j = P.role;
      if (j === 2 || j === 3) { if (this.levelUp(P, g1)) await this.levelMsg(P, 1); }
      else if (this.levelUp(P, g2)) await this.levelMsg(P, 2);
    }
    this.locationBits();
    if (port >= 0x64) return;
    let si = 0; while (si < 3 && m.usedShipCache(si).port !== port) si++;
    if (si < 3) { promoteUsedShipCache(m, si); return; }
    shiftUsedShipCache(m);
    const c0 = m.usedShipCache(0);
    c0.port = port;
    for (let i = 0; i < 5; i++) c0.setShipTypes(i, 0xff);
    const E = m.portEconomy(port), R = this.SJ.tab.usedShips, row = getPortEcoExtra(E).shipRegion * 8;
    let di = 8;
    for (let i = 0; i < 8; i++) { const t = R[row + i]; if (t === 0xff || ((10 * m.shipType(t).shipClass) & 0xffff) > E.industry) di--; }
    let k = 0;
    if (di) for (let n = 0; n < 3; n++) c0.setShipTypes(k++, R[row + (rng.random(di) & 0xff)]);
    for (let n = 0; n < 2; n++) c0.setShipTypes(k++, this.SJ.tab.usedShips2[rng.random(Math.floor(seaUmin(E.commerce, 0x2a8) / 0x28) + 1) & 0xff]);
  }

  levelUp(P: PersonView, g: number): number {
    const rng = this.c.sys.rng;
    let n = 0;
    P.navExp = (P.navExp + g) & 0xffff;
    for (;;) {
      const lv = P.navLevel, need = seaS16(Math.imul(seaUmin(lv, 0x12) * seaUmin(lv, 0x12), 0x1e));
      if (need > seaS16(P.navExp)) break;
      if (lv === 0x64) { P.navExp = 0; break; }
      n++; P.navExp = (P.navExp - need) & 0xffff; P.navLevel = lv + 1;
    }
    if (n) for (let i = 0; i < 4; i++) { const v = P.getStats(i); P.setStats(i, v + seaUmin(rng.random(3), (100 - v) & 0xffff)); }
    return n;
  }

  async levelMsg(P: PersonView, kind: number): Promise<void> {
    const m = this.m, sys = this.c.sys, con = this.c.con!, printf = this.c.printf!, menu = this.c.menu!, win = this.c.win!, rng = sys.rng;
    const l = con.left, r = con.right;
    sys.mouseHide();
    const p = this.b.crewSpeaks();
    con.puts(p !== 0xff && m.person(p).addr === P.addr ? this.SS.assistant : kind === 0 ? this.SS.captainT : P.givenNameBytes);
    con.puts(this.SS.levelUp);
    let up = 0;
    for (let i = 0; i < 3; i++) {
      const cur = P.getStats(i), v = seaUmin(rng.random(3), (100 - cur) & 0xffff) & 0xff;
      if (!v) continue;
      printf(this.SS.listSep, this.SJ.statNames[i] ? seaHex(this.SJ.statNames[i]) : Uint8Array.of(0));
      P.setStats(i, cur + v); up = 1;
    }
    if (up) { con.setCursor(con.x - 2, con.y); con.puts(this.SS.rise); }
    this.c.sfx?.voice(0x0c2e); this.c.sfx?.note(0x3c);
    await sys.waitTicks(0x14);
    this.c.sfx?.off();
    await menu.waitPrompt(); await win.close();
    sys.mouseShow();
    con.left = l; con.right = r;
  }

  locationBits(): void {
    const m = this.m, N = (this.c.nodesRT ?? this.c.mapNodes) as Uint8Array | undefined;
    if (!N) return;
    for (let i = 0; i < this.SJ.nodeCount; i++) {
      const x = Math.floor(((N[i * 16] | (N[i * 16 + 1] << 8)) & 0x7fff) / 24), y = Math.trunc(seaS16(N[i * 16 + 2] | (N[i * 16 + 3] << 8)) / 24);
      if (isWorldCellExplored(m, x, y)) markExploreLocationNode(m, i);
    }
  }

  async delegate(): Promise<0 | 1> {
    const m = this.m;
    let ok = 0;
    for (let i = 0; i < 0x1e; i++) {
      const n = m.partyCrew(i); if (n === 0xff) continue;
      if (m.person(n).role === 3) { if (m.person(n).skills & 0x10) ok = 1; break; }
    }
    if (!ok) { await this.crewSay(0x358, 0x357); return 0; }
    const si = await this.b.listSel().select(0x85, this.knownPorts());
    if (si < 0) return 0;
    const pid = this.c.persons![si] & 0xff, R = m.port(pid), F = heroFleet(m);
    this.resetDelegateRouteState(pid);
    F.destX = R.x; F.destY = R.y;
    F.routeFlags = 0x4000; F.mission = 0;
    m.globals.seaFlags2 = (m.globals.seaFlags2 & 0xdf) | 0x80;
    return 1;
  }

  knownPorts(): number {
    const m = this.m, P = this.c.persons!; let n = 0;
    for (let i = 0; i < 0x82; i++) if (m.port(i).region & 0x10) P[n++] = i;
    return n;
  }

  // ================= 现代 HUD 情境探测与一键行动辅助 =================
  nearbyDockPort(): number | null {
    const g = this.m.globals, F = this.fleet, T = this.SJ.tab.dock12;
    if (!this.map || (g.seaFlags2 & SeaFlag2.LANDED_MASK)) return null;
    let cx = (Math.trunc(this.wx(F) / 24) % 30) - 1, cy = (Math.trunc(this.wy(F) / 24) % 45) - 1;
    cx = cx < 0 ? 0 : cx > 0x1b ? 0x1b : cx; cy = cy < 0 ? 0 : cy > 0x2a ? 0x2a : cy;
    const rx = seaS16((this.wx(F) % 0x2d0) - 24 * cx), ry = seaS16(this.wy(F) - 24 * cy);
    for (let k = 0; k < 12; k++) {
      const x = T[2 * k] + rx, y = T[2 * k + 1] + ry;
      if (x < 0 || x >= 0x60 || y < 0 || y >= 0x60) continue;
      const t = this.map[y * 0x60 + x];
      if (t !== 0x74 && t !== 0x78) continue;
      const pid = this.portIdAt(this.wx(F) + T[2 * k], this.wy(F) + T[2 * k + 1]) & 0xff;
      if (pid < WorldConst.TOTAL_PORTS) return pid;
    }
    return null;
  }

  nearbyLandInfo(): SeaLandInfo {
    const m = this.m, g = m.globals, F = this.fleet;
    if (g.seaFlags2 & SeaFlag2.LANDED_MASK) {
      return { landed: true, count: 1, validIndices: [0], discoveryName: "" };
    }
    if (!this.map) return { landed: false, count: 0, validIndices: [], discoveryName: "" };
    const rx = this.wx(F) - this.vx1006, ry = this.wy(F) - this.vy1008;
    const DX = this.SJ.tab.landDX, DY = this.SJ.tab.landDY;
    let cx = (Math.trunc(this.wx(F) / 24) % 30) - 1, cy = (Math.trunc(this.wy(F) / 24) % 45) - 1;
    cx = cx < 0 ? 0 : cx > 0x1b ? 0x1b : cx; cy = cy < 0 ? 0 : cy > 0x2a ? 0x2a : cy;
    const bx = seaS16((this.wx(F) % 0x2d0) - 24 * cx), by = seaS16(this.wy(F) - 24 * cy);
    const validIndices: number[] = [];
    let discoveryName = "";
    let idx = 0;
    for (let d = 0; d < 8; d++) {
      if (d < 2 ? !(ry > 0) : d < 4 ? !(rx < 0x16) : d < 6 ? !(ry < 0x16) : !(rx > 0)) continue;
      const x = rx + DX[d], y = ry + DY[d];
      const t = this.map[((y - ry + by) * 0x60 + (x - rx + bx)) & 0xffff] ?? 0;
      if (t === 0x41 || t === 0x49 || t === 0x51 || t === 0x59 || (t >= 0x7c && t < 0x80)) {
        validIndices.push(idx);
        if (!discoveryName && this.c.codec) {
          const did = this.discNear(x, y);
          if (did !== 0xff) {
            const disc = m.discovery(did);
            if (disc.flags & (DiscoveryFlag.KNOWN | DiscoveryFlag.FOUND)) {
              discoveryName = toSimp(decodeCleanCstr(this.c.codec, ListSelect.colonyRec(this.c, did)));
            }
          }
        }
      }
      idx++;
    }
    return { landed: false, count: validIndices.length, validIndices, discoveryName };
  }

  canDelegate(): boolean {
    const m = this.m;
    if (m.globals.seaFlags2 & SeaFlag2.LANDED_MASK) return false;
    for (let i = 0; i < 0x1e; i++) {
      const n = m.partyCrew(i); if (n === 0xff) continue;
      if (m.person(n).role === 3) return Boolean(m.person(n).skills & SkillFlag.SURVEY);
    }
    return false;
  }

  delegatedPortName(): string {
    const m = this.m, g = m.globals;
    if (!(g.seaFlags2 & 0x80) || !this.c.codec) return "";
    const F = heroFleet(m);
    const pid = this.resolveDelegatedPortId(F);
    if (pid !== null) return toSimp(decodeCleanCstr(this.c.codec, m.port(pid).nameBytes));
    for (let i = 0; i < WorldConst.TOTAL_PORTS; i++) {
      const P = m.port(i);
      if (P.x === F.destX && P.y === F.destY) return toSimp(decodeCleanCstr(this.c.codec, P.nameBytes));
    }
    for (let i = 0; i < WorldConst.TOTAL_PORTS; i++) {
      const P = m.port(i);
      if (!(P.region & WorldConst.PORT_DISCOVERED_BIT)) continue;
      if (Math.abs(seaS16(P.x) - seaS16(F.destX)) <= 2 && Math.abs(seaS16(P.y) - seaS16(F.destY)) <= 2) {
        return toSimp(decodeCleanCstr(this.c.codec, P.nameBytes));
      }
    }
    return "";
  }

  delegateToPort(portId: number): 0 | 1 {
    const m = this.m;
    if (!this.canDelegate()) return 0;
    if (portId < 0 || portId >= WorldConst.TOTAL_PORTS) return 0;
    const R = m.port(portId);
    if (!(R.region & WorldConst.PORT_DISCOVERED_BIT)) return 0;
    const F = heroFleet(m);
    this.resetDelegateRouteState(portId & 0xff);
    F.destX = R.x; F.destY = R.y;
    F.routeFlags = 0x4000; F.mission = 0;
    m.globals.seaFlags2 = (m.globals.seaFlags2 & 0xdf) | 0x80;
    return 1;
  }

  cancelDelegate(): void {
    this.m.globals.seaFlags2 &= ~0x80;
    this.resetDelegateRouteState(null);
    this.seaPanel();
  }

  // ================= 停船 / 出航 20ee3 =================
  async stopToggle(): Promise<void> {
    const g = this.m.globals, win = this.c.win!, con = this.c.con!, menu = this.c.menu!, codec = this.c.codec;
    const stopped = Boolean(g.seaFlags2 & 0x20);
    await this.ui.stage.toggleSeaAnchor({
      stopped,
      stopText: codec ? toSimp(decodeCleanCstr(codec, this.SS.stop)) : "停船",
      moveText: codec ? toSimp(decodeCleanCstr(codec, this.SS.move)) : "出航",
      apply: () => {
        if (g.seaFlags2 & 0x20) g.seaFlags2 &= 0xdf;
        else { g.seaFlags2 = (g.seaFlags2 | 0x20) & 0x7f; this.resetDelegateRouteState(null); }
        this.seaPanel();
      },
      classicFallback: async () => {
        if (!this.b.beginWideTalk(null)) win.shadowedSaved(0x10, 0xa0, 0x24, 0x48, 1);
        if (g.seaFlags2 & 0x20) { con.puts(this.SS.move); g.seaFlags2 &= 0xdf; }
        else { con.puts(this.SS.stop); g.seaFlags2 = (g.seaFlags2 | 0x20) & 0x7f; this.resetDelegateRouteState(null); }
        await menu.waitPrompt(); await win.close();
      },
    });
  }

  // ================= 登陆 2e09:6e37 = 34ec7 =================
  async land(): Promise<void> {
    const g = this.m.globals, F = this.fleet, menu = this.c.menu!, message = this.c.message!, win = this.c.win!;
    if (g.seaFlags2 & SeaFlag2.LANDED_MASK) { await this.landExplore(); return; }
    const rx = this.wx(F) - this.vx1006, ry = this.wy(F) - this.vy1008, DX = this.SJ.tab.landDX, DY = this.SJ.tab.landDY, Pn = this.c.persons!;
    let cx = (Math.trunc(this.wx(F) / 24) % 30) - 1, cy = (Math.trunc(this.wy(F) / 24) % 45) - 1;
    cx = cx < 0 ? 0 : cx > 0x1b ? 0x1b : cx; cy = cy < 0 ? 0 : cy > 0x2a ? 0x2a : cy;
    const bx = seaS16((this.wx(F) % 0x2d0) - 24 * cx), by = seaS16(this.wy(F) - 24 * cy);
    let n = 0;
    const validIndices: number[] = [];
    for (let d = 0; d < 8; d++) {
      if (d < 2 ? !(ry > 0) : d < 4 ? !(rx < 0x16) : d < 6 ? !(ry < 0x16) : !(rx > 0)) continue;
      const lx = rx + DX[d], ly = ry + DY[d];
      const t0 = this.map[((ly - ry + by) * 0x60 + (lx - rx + bx)) & 0xffff] ?? 0;
      if (t0 === 0x41 || t0 === 0x49 || t0 === 0x51 || t0 === 0x59 || (t0 >= 0x7c && t0 < 0x80)) {
        validIndices.push(n);
      }
      const x = ((lx + 6) << 4) & 0xffff, y = ((ly << 4) + 8) & 0xffff;
      Pn[2 * n] = x; Pn[2 * n + 1] = y;
      Object.assign(menu.rects[n], { x0: seaS16(x), x1: seaS16(x + 0x10), y0: seaS16(y), y1: seaS16(y + 0x10) });
      n++;
    }
    menu.count = n;
    if (!n) return;
    let sel = this.ui.stage.autoPickSingleLanding(validIndices);
    if (sel === null) {
      this._validLandIndices = validIndices;
      try { sel = await this.pickRect(); } finally { this._validLandIndices = null; }
    }
    if (sel === 0xff) return;
    const x = Math.trunc(seaS16(Pn[2 * sel] - 0x60) / 16), y = Math.trunc(seaS16(Pn[2 * sel + 1] - 8) / 16);
    g.discoveryId = this.discNear(x, y);
    this.landFlag = 1;
    const t = this.map[((y - ry + by) * 0x60 + (x - rx + bx)) & 0xffff] ?? 0;
    const site: LandSite = { x: x + this.vx1006, y: y + this.vy1008 };
    if (t === 0x41 || t === 0x49 || t === 0x51 || t === 0x59) { if (t === 0x59) this.landFlag = 0; await this.landExplore(site); }
    else if (t < 0x74) { this.b.crewSpeaks(); message(0x1b9); await menu.waitPrompt(); await win.close(); }
    else if (t < 0x7c) await this.dock();
    else if (t < 0x80) await this.landExplore(site);
  }

  discNear(x: number, y: number): number {
    const m = this.m;
    for (let d = 0; d < 0x64; d++) for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) {
      const R = m.discovery(d);
      if (((x - R.x + this.vx1006) & 0xffff) === a && ((this.vy1008 - R.y + y) & 0xffff) === b) return d;
    }
    return 0xff;
  }

  async pickRect(): Promise<number> {
    const picked = await this.ui.primitives.pickLandingRect(this, "请选择登陆地点");
    if (picked !== null) return picked;
    const sys = this.c.sys, menu = this.c.menu!, scr = this.c.scr;
    await menu.waitRelease();
    if (sys.mouse) sys.mouse.lastClick = null;
    if (menu.count <= menu.cur) menu.cur = 0;

    const toBox = (i: number) => menu.rects[i];
    const pointer = (mouse: { vx?: number; vy?: number } | null = sys.mouse ?? null): { x: number; y: number } => {
      const rect = scr.legacyRect;
      if (rect && mouse?.vx != null && mouse.vy != null) {
        return { x: (mouse.vx - rect.x) / rect.scale, y: (mouse.vy - rect.y) / rect.scale };
      }
      return sys.mousePos();
    };
    const hitIdx = ({ x, y }: { x: number; y: number }): number => {
      for (let i = 0; i < menu.count; i++) {
        const r = toBox(i);
        if (x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1) return i;
      }
      return -1;
    };
    const select = (i: number): void => {
      if (i === menu.cur) return;
      menu.prev = menu.cur;
      menu.cur = i;
      menu.moveHighlight();
    };

    sys.mouseShow();
    menu.highlight(0);
    let last = pointer();
    try {
      for (;;) {
        const pos = pointer();
        const hov = hitIdx(pos);
        if (pos.x !== last.x || pos.y !== last.y) {
          last = pos;
          if (hov >= 0) select(hov);
        }
        if (sys.mouse?.lastClick) {
          const hit = hitIdx(pointer(sys.mouse.lastClick));
          sys.mouse.lastClick = null;
          if (hit >= 0) { select(hit); return hit; }
        }
        sys.rng.random(100);
        const k = menu.readEvent();
        if (k === 0x1b || k === 0x30) return 0xff;
        if (k === 0x0d) {
          if (!menu.mouseFlag) return menu.cur;
          if (hov >= 0) { select(hov); return hov; }
        }
        if (k === 0x34 || k === 0x1d || k === 0x1e || k === 0x38) select((menu.cur + menu.count - 1) % menu.count);
        else if (k === 0x36 || k === 0x1c || k === 0x1f || k === 0x32) select((menu.cur + 1) % menu.count);
        await sys.poll();
      }
    } finally {
      menu.highlight(menu.bracket);
      if (sys.mouse) sys.mouse.lastClick = null;
      await menu.waitRelease();
      sys.mouseHide();
    }
  }

  async landExplore(site?: LandSite): Promise<void> {
    if (site) this.landSite = site;
    try {
      await new Land(this).run();
    } finally {
      if (!(this.m.globals.seaFlags2 & SeaFlag2.LANDED_MASK)) this.landSite = undefined;
    }
  }

  // ================= 命令 交涉 20a6d / 战斗 0fea:1181 / 侦察 1feae =================
  nearFleets(r: number): number {
    const m = this.m, hero = m.globals.hero, P = this.c.persons!; let n = 0;
    for (let k = 0; k < 0x46; k++) {
      const F = m.fleet(k);
      if (!(F.flags & 1) || (F.flags & 0x10) || F.admiral === hero) continue;
      if (this.near(r, seaS16(F.x), seaS16(F.y))) P[n++] = F.admiral;
    }
    return n;
  }

  async smallMsg(m: number): Promise<void> {
    const win = this.c.win!, message = this.c.message!, menu = this.c.menu!;
    if (!this.b.beginWideTalk(null)) win.shadowedSaved(0x14, 0x80, 0x1e, 0x60, 0);
    message(m); await menu.waitPrompt(); await win.close();
  }

  async negotiate(): Promise<unknown> { return seaNegotiate(this); }
  async navalBattle(al: number, dl: number, bl: number, arg: number): Promise<void> { return new NavalBattle(this).run(al, dl, bl, arg); }

  async battle(): Promise<void> {
    const m = this.m, t = this.c.rt!.time;
    if (t < 0x0f || t >= 0x3c) { await this.smallMsg(0x30d); return; }
    for (;;) {
      const tg = await this.battleTarget();
      if (tg === 0xff) return;
      const nat = Math.floor(m.person(tg).fleet / 10), hn = m.heroPerson().face & 0x0f;
      if (nat === hn && hn !== 6) {
        const win = this.c.win!, message = this.c.message!, menu = this.c.menu!;
        if (!this.b.beginWideTalk(null)) win.shadowedSaved(0x14, 0x80, 0x1e, 0x60, 0);
        message(0x30e);
        const ok = await menu.yesNo(); await win.close();
        if (!ok) continue;
      }
      await this.navalBattle(m.globals.hero, tg, 0xff, 0xff);
      return;
    }
  }

  async battleTarget(): Promise<number> {
    for (;;) {
      const n = this.nearFleets(2);
      if (!n) { await this.smallMsg(0x30a); return 0xff; }
      const si = await this.b.listSel().select(3, n);
      await this.c.win!.close();
      if (si === -1) return 0xff;
      const domData = this.commandsObj().personInfo(this.c.persons![si], 0x0f, 0);
      const ok = await this.ui.workbenches.runPersonInfo(
        domData,
        async () => Boolean(await this.c.menu!.yesNo()),
        ["取消", "开战"],
      );
      if (ok) return this.c.persons![si];
    }
  }

  // ================= 情报 航海图 / 随身物 地图 =================
  chartTiles(): Uint8Array | null { return null; }

  chartQuad(col: number, y: number, bc: number, br: number, _T: Uint8Array | null, mode: number): void {
    const m = this.m, scr = this.c.scr, art = this.c.art;
    bc %= 0x5a;
    if (mode === 0 && !isWorldCellExplored(m, bc, br)) { scr.fillCols(col, y, 0x18, 0xc0, 9); return; }
    const it = (3 * Math.trunc(br / 0x2d) + Math.trunc(bc / 0x1e)) & 0xff;
    if (it !== this.item) this.item = it;
    let ox = 0x18, oy = 0x18, r = (br % 0x2d) - 1, c = (bc % 0x1e) - 1;
    if (c < 0) { c = 0; ox = 0; } else if (c > 0x1b) { ox = 0x30; c = 0x1b; }
    if (r < 0) { r = 0; oy = 0; } else if (r > 0x2a) { oy = 0x30; r = 0x2a; }
    if (mode === 0) this.decodeRegion(0x1e * r + c);
    else this.wm.decodeChart(m.st, this.item, 0x1e * r + c, this.seaBuf);
    for (let rr = 0; rr < 0x18; rr++) for (let cc = 0; cc < 0x18; cc++)
      art?.drawSheetTile(scr, "seachip", this.seaBuf[0x60 * (oy + rr) + ox + cc], (col + cc) * 8, y + rr * 8, { dw: 8, dh: 8, smooth: true });
  }

  xorLine(x0: number, y: number, x1: number, color: number): void {
    const [cx0, cy0, cx1, cy1] = this.c.clip ?? [0, 0, 0x27f, 0x18f], fb = this.c.scr.fb;
    if (y < cy0 || y > cy1) return;
    for (let x = Math.max(x0, cx0); x <= Math.min(x1, cx1); x++) fb[y * 640 + x] ^= color & 15;
    this.c.scr.dirty = true;
  }

  async worldView(): Promise<void> {
    const m = this.m, palette = this.c.palette!, graph = this.c.graph!, scr = this.c.scr, F = heroFleet(m);
    scr.setAtmosphere?.({ active: false });
    this.ui.stage.enterClassicFramebuffer();
    await palette.fadeBlack();
    graph.draw(0x19, 0, 0);
    for (let r = 0; r < 0x2d; r++) {
      let si = 0x5a - 0x1e;
      for (let c = 0; c < 0x5a; c++) {
        if (!isWorldCellExplored(m, si, r)) scr.fillRectPxPlanes(6 * c + 0x32, 6 * r + 0x32, 6 * c + 0x37, 6 * r + 0x37, 0x0d, 4);
        si = (si + 1) % 0x5a;
      }
    }
    const x = Math.trunc((((0x18 * 0x1e + F.x) % 0x870) - 0x0c) / 4) + 0x32;
    let y = Math.trunc((seaS16(F.y) - 0x0c) / 4) + 0x32;
    for (let i = 0; i < 6; i++, y++) this.xorLine(x, y, x + 5, 0x0b);
    await palette.fadeTo(palette.table("chart"));
  }

  async chart(): Promise<void> {
    const m = this.m, g = m.globals, palette = this.c.palette!, sys = this.c.sys, graph = this.c.graph!, scr = this.c.scr, menu = this.c.menu!, F = heroFleet(m);
    const item0 = this.item, needle0 = this.needle, inPort = this.port !== 0xff;
    if (inPort) this.item = 0xff;
    const T = this.chartTiles();
    await this.worldView();
    let init = Math.trunc(F.y / 0x18) * 0x5a + Math.trunc(((0x1e * 0x18 + F.x) % 0x870) / 0x18);
    for (;;) {
      const r = await this.cellSel().select(0x32, 0x32, 0x5a, -6, 6, 0x2d, init);
      if (r === -1) break;
      const col = ((r % 0x5a) - 0x1e + 0x5a) % 0x5a, row = Math.trunc(r / 0x5a);
      let seen = 0;
      for (let yy = row; yy < row + 2; yy++) for (let xx = col; xx < col + 2; xx++) if (yy < 45 && xx < 90 && isWorldCellExplored(m, xx, yy)) seen = 1;
      if (!seen) continue;
      init = r;
      await palette.fadeBlack();
      scr.clear(0);
      if (inPort) { graph.draw8(g.options & 0x80 ? 3 : 5, 0, 0); this.panels(); }
      else { graph.draw8(g.options & 0x80 ? 2 : 4, 0, 0); this.seaDate(); this.seaPanel(); this.dials(); }
      this.chartQuad(0x0c, 8, col, row, T, 0); this.chartQuad(0x24, 8, col + 1, row, T, 0);
      this.chartQuad(0x0c, 0xc8, col, row + 1, T, 0); this.chartQuad(0x24, 0xc8, col + 1, row + 1, T, 0);
      await palette.fadeTo(palette.table("chart"));
      sys.flush(); await menu.waitRelease(); await menu.waitPress();
      await palette.fadeBlack();
      await this.worldView();
      await palette.fadeTo(palette.table("chart"));
    }
    await palette.fadeBlack();
    if (inPort) { this.loadPort(); graph.draw8(g.options & 0x80 ? 3 : 5, 0, 0); this.panels(); this.compass(0xff); this.compass(needle0); }
    else {
      if (this.item !== item0) this.item = item0;
      this.decodeRegion(this.region);
      graph.draw8(g.options & 0x80 ? 2 : 4, 0, 0);
      this.helm(0xff); this.helm(needle0);
    }
    palette.selectTimePalette(this.time, !inPort, g.weather);
    this.clearCache(); this.drawMap();
    await palette.fadeToTarget();
    sys.flush();
  }

  async mapItem(it: number): Promise<void> {
    const m = this.m, g = m.globals, palette = this.c.palette!, sys = this.c.sys, menu = this.c.menu!, codec = this.c.codec, item0 = this.item, inPort = this.port !== 0xff;
    const itObj = m.item(it), R = m.discovery(itObj.power);
    const x = seaS16(R.x), y = seaS16(R.y);
    await this.ui.workbenches.runTreasureChart(
      () => ({
        title: codec ? toSimp(decodeCleanCstr(codec, itObj.nameBytes)) : "藏宝图",
        x,
        y,
        wm: this.wm,
        st: m.st,
      }),
      async () => {
        if (inPort) this.item = 0xff;
        await palette.fadeBlack();
        const T = this.chartTiles() ?? new Uint8Array(0x1000), A = this.SJ.tab.chartX;
        for (let dx = 0; dx < 2; dx++) for (let di = 0; di < 8; di++) for (let si = 0; si < 4; si++) {
          const src = T[0x41 * 32 + di * 4 + si], a = A[dx * 8 + di], b = A[dx * 8 - di + 7], o = (dx * 8 + di) * 4 + si;
          if (si === 1) { T[0x7c * 32 + o] = src | a; T[0x7e * 32 + o] = src | b; }
          else { T[0x7c * 32 + o] = src & ~a & 0xff; T[0x7e * 32 + o] = src & ~b & 0xff; }
        }
        let di = Math.trunc(x / 0x18), si = Math.trunc(y / 0x18);
        if (x % 0x18 < 0x0c) di += 0x59;
        if (y % 0x18 < 0x0c && si) si--;
        this.chartQuad(0x0c, 8, di, si, T, 1); this.chartQuad(0x24, 8, di + 1, si, T, 1);
        this.chartQuad(0x0c, 0xc8, di, si + 1, T, 1); this.chartQuad(0x24, 0xc8, di + 1, si + 1, T, 1);
        await palette.fadeTo(palette.table("chart"));
        sys.flush(); await menu.waitRelease(); await menu.waitPress();
        if (inPort) this.loadPort();
        else { if (this.item !== item0) this.item = item0; this.decodeRegion(this.region); }
        await palette.fadeBlack();
        palette.selectTimePalette(this.time, !inPort, g.weather);
        this.clearCache(); this.drawMap();
        await palette.fadeToTarget();
        sys.flush();
      },
    );
  }

  async scout(): Promise<void> {
    const m = this.m, g = m.globals, win = this.c.win!, con = this.c.con!, printf = this.c.printf!, message = this.c.message!, menu = this.c.menu!, S = this.SS, rng = this.c.sys.rng;
    const types = (this.fleetTypes ??= this.c.menuItems!(0x27)), heads = (this.headNames ??= this.c.menuItems!(0x28));
    const nations = (this.nationNames ??= this.P.data.nations!.map(seaHex));
    for (;;) {
      const al = await this.scoutPick();
      if (al === 0xff) return;
      if (al === 0x80) continue;
      const P = m.person(al), F = m.fleet(P.fleet);
      let nat = P.face & 0x0f; if (nat === 6) nat = al % 6;
      let ty = P.fleet % 10; ty = ty ? Math.trunc(ty / 5) + 1 : 0;
      const a = g.portFlags, b = g.windCur;
      const spd = this.c.prefs?.fixScoutSpeedArgs
        ? this.fleetSpeed(F, (a >> 3) & 7, a & 7, b & 7, (b >> 3) & 7)
        : this.fleetSpeed(F, a & 7, a >> 3, b >> 3, b & 7);
      const shown = await this.ui.primitives.showInfoLines(() => {
        const dec = (bts: Uint8Array): string => toSimp(decodeCleanCstr(this.c.codec, bts));
        const gName = dec(P.givenNameBytes), fName = dec(P.familyNameBytes);
        const fullName = fName ? `${gName}·${fName}` : gName;
        const headName = dec(heads[F.dir] ?? Uint8Array.of(0));
        const ships: string[] = [];
        for (let i = 0; i < 10; i++) {
          const Sl = fleetShipSlot(F, i);
          if ((Sl.flags & 0x30) !== 0x10) continue;
          ships.push(dec(m.ship(Sl.ship).nameBytes));
        }
        const lines = [
          `提督：${fullName}`,
          `所属：${dec(nations[nat])} ${dec(types[ty])}`,
          `航速：${Math.trunc(seaS16(spd) / 2)} 节　航向：${headName}`,
          `舰船 (${ships.length})：${ships.join("、")}`,
        ];
        return { title: "侦察报告", lines };
      });
      if (shown === null) {
        win.shadowedSaved(0x0f, 0x20, 0x21, 0xd8, 1);
        con.left = 0x11; con.right = 0x2e;
        con.setCursor(-1, 0x30);
        printf(S.scName, P.givenNameBytes, P.familyNameBytes);
        printf(S.scNation, nations[nat], types[ty]);
        printf(S.scSpeed, Math.trunc(seaS16(spd) / 2));
        printf(S.scHead, heads[F.dir] ?? Uint8Array.of(0));
        con.setCursor(-1, 0x98);
        con.lineH = 0x10;
        let col = 0;
        for (let i = 0; i < 10; i++) {
          const Sl = fleetShipSlot(F, i);
          if ((Sl.flags & 0x30) !== 0x10) continue;
          con.setCursor(col ? 0x20 : 0x11, -1);
          printf(S.scShip, m.ship(Sl.ship).nameBytes);
          if (col) printf(S.nl);
          col ^= 1;
        }
        await menu.waitPrompt(); await win.close();
        con.lineH = 0x18;
      }
      if (Math.trunc(P.fleet / 10) !== 6 || P.fleet === 0x3c) continue;
      const n = this.b.crewCount(); let mx = 0;
      for (let i = 0; i < n; i++) { const v = m.person(this.c.persons![i] & 0xff).getStats(2); if (v > mx) mx = v; }
      if (rng.random(0x5a) < mx) { this.b.crewSpeaks(); message(0x2fe, nations[nat], types[ty]); await menu.waitPrompt(); await win.close(); }
    }
  }

  async scoutPick(): Promise<number> {
    const m = this.m, g = m.globals, F = heroFleet(m), win = this.c.win!, printf = this.c.printf!, message = this.c.message!, menu = this.c.menu!;
    const picked = await this.ui.primitives.selectSeaWorldTarget(seaS16(F.x), seaS16(F.y), "请选择侦察目标");
    if (picked.handled) {
      const pt = picked.target;
      if (!pt) return 0xff;
      const WORLD_W = 0x870;
      const wrapX = (v: number): number => ((v % WORLD_W) + WORLD_W) % WORLD_W;
      const probes = [
        [0, 0], [-1, 0], [0, -1], [-1, -1], [1, 0], [0, 1],
      ].map(([dx, dy]) => [wrapX(pt.wx + dx), pt.wy + dy]);
      for (const [tx, ty] of probes) {
        if (ty < 0 || ty >= 0x438) continue;
        for (let di = 0; di < 0x82; di++) {
          const R = m.port(di);
          if (wrapX(R.x) !== tx || R.y !== ty) continue;
          if (!(R.region & 0x10)) continue;
          this.b.beginWideTalk(null);
          printf(this.SS.scPort, R.nameBytes);
          await menu.waitPrompt(); await win.close();
          return 0x80;
        }
        const P = this.c.persons!;
        let n = 0;
        for (let k = 0; k < 0x46; k++) {
          const Fl = m.fleet(k);
          if (!(Fl.flags & 1) || (Fl.flags & 0x10) || Fl.admiral === g.hero) continue;
          if (wrapX(Fl.x) === tx && Fl.y === ty) P[n++] = Fl.admiral;
        }
        if (n === 1) return P[0] & 0xff;
        if (n > 1) {
          const si = await this.b.listSel().select(0x8c, n);
          if (si === -1) return 0x80;
          return P[si] & 0xff;
        }
      }
      this.b.beginWideTalk(null);
      message(0xd7); await menu.waitPrompt(); await win.close(); return 0x80;
    }
    const init = seaS16(Math.imul(seaS16(F.y - this.vy1008), 0x18) + seaS16(F.x - this.vx1006));
    this.ui.primitives.setCellPrompt("请选择侦察目标");
    const c = await this.cellSel().select(0x60, 8, 0x18, 0x10, 0x10, 0x18, init);
    if (c < 0) return 0xff;
    const cCol = c % 0x18, cRow = Math.trunc(c / 0x18);
    const probes = this.ui.primitives.expandCellProbes(c);
    for (const pc of probes) {
      if (pc < 0 || pc >= 0x18 * 0x18) continue;
      if (Math.abs((pc % 0x18) - cCol) > 1 || Math.abs(Math.trunc(pc / 0x18) - cRow) > 1) continue;
      for (let di = 0; di < 0x82; di++) {
        const R = m.port(di);
        if (((R.x - (pc % 0x18)) & 0xffff) !== g.seaViewX || ((R.y - Math.trunc(pc / 0x18)) & 0xffff) !== g.seaViewY) continue;
        if (!(R.region & 0x10)) continue;
        if (!this.b.beginWideTalk(null)) win.shadowedSaved(0x14, 0x80, 0x1e, 0x60, 0);
        printf(this.SS.scPort, R.nameBytes);
        await menu.waitPrompt(); await win.close();
        return 0x80;
      }
      const n = this.fleetsAt(pc);
      if (n === 1) return this.c.persons![0] & 0xff;
      if (n > 1) {
        const si = await this.b.listSel().select(0x8c, n);
        if (si === -1) return 0x80;
        return this.c.persons![si] & 0xff;
      }
    }
    if (!this.b.beginWideTalk(null)) win.shadowedSaved(0x14, 0x80, 0x1e, 0x60, 0);
    message(0xd7); await menu.waitPrompt(); await win.close(); return 0x80;
  }

  fleetsAt(c: number): number {
    const m = this.m, g = m.globals, P = this.c.persons!; let n = 0;
    for (let k = 0; k < 0x46; k++) {
      const F = m.fleet(k);
      if (!(F.flags & 1) || (F.flags & 0x10) || F.admiral === g.hero) continue;
      if (((F.x - (c % 0x18)) & 0xffff) === g.seaViewX && ((F.y - Math.trunc(c / 0x18)) & 0xffff) === g.seaViewY) P[n++] = F.admiral;
    }
    return n;
  }

  readDsLow(addr: number): number {
    const D = (this.dsLow ??= Uint8Array.from((this.P.fleet?.dsLow ?? "").match(/../g) ?? [], h => parseInt(h, 16)));
    return readDsLowOrStateByte(this.m, D, addr);
  }

  fleetSpeed(f: number | FleetView, wDir: number, wStr: number, cB: number, cA: number): number {
    const m = this.m, F = this.asFleet(f), P = m.person(F.admiral);
    const lv = P.navLevel, sk = P.getStats(1), hd = F.dir;
    let best = 0xff, fore = 0;
    const k = Math.abs(seaS16(wDir - hd)) & 0xff, k2 = Math.abs(seaS16(cA - hd)) & 0xff, beat = k >= 3 && k <= 5;
    for (let i = 0; i < 10; i++) {
      const S = fleetShipSlot(F, i);
      if ((S.flags & 0x30) !== 0x10) continue;
      const ship = m.ship(S.ship);
      if (!(ship.flags & 0x10)) fore = (fore - 1) & 0xff;
      const t = m.shipType(ship.type);
      let v = Math.trunc(seaS16(Math.imul(this.readDsLow(0x06d8 + ((k * 8) & 0xffff) + t.buildLevel) * S.propulsion, wStr)) / 0x96) & 0xff;
      v = seaUmin(0x1e, (Math.trunc(seaS16(Math.imul(v, lv)) / 10) + v) & 0xffff) & 0xff;
      v = seaUmin(0x28, Math.trunc(seaS16(Math.imul(v, sk)) / 0x4b) & 0xffff) & 0xff;
      if (beat) v = Math.trunc((S.turn * v) / 100) & 0xff;
      if (v < best) best = v;
    }
    if (best < 2) best = 2;
    if (k2 === 0 || k2 === 1 || k2 >= 7) best = (best + seaUmin(0x28 - best, cB)) & 0xff;
    else if (k2 >= 3 && k2 <= 5) best = (best - seaUmin(best - 1, cB)) & 0xff;
    return !wStr && !fore ? 0 : best;
  }
}
