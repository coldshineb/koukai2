// scenes/sea.ts — 海上场景 (MAIN.EXE: 出海 seg0:851f、海上画面 6b30 / 6cfc / 8067、时间主循环的海上部分 1fd9:13c1 / 1afe8 / 2e09:38ec / 2e09:2f3d、
//   每日 195b6、天候 19a99 / 19f48)
// 与港口共用同一个场景对象 (SeaScene 继承 PortScene): 原版的地图窗口 (1fac)、图块缓存 cs:1b2c、地图缓冲 [03f6]、罗盘指针 [8c1d] 都是同一份
// 类壳（字段 / 构造）在这里，方法按主题分在 scenes/sea/*.ts，由文件末尾的 mixinMethods 挂回 SeaScene.prototype。
import type { GameContext, PortAssets, WindClock } from "../ports/context.ts";
import { PortScene } from "./port.ts";
import { Buildings } from "./buildings.ts";
import { WorldMap } from "../data/worldmap.ts";
import { NAVIGATION_STEPS } from "../data/sea_rules.ts";
import { SEA_TEXT } from "../text/sea_text.ts";
import { FleetAI } from "../game/fleetai.ts";
import { SeaPhysicsWorld } from "../game/sea_physics.ts";
import { heroFleet } from "../model/world_helpers.ts";
import { mixinMethods, seaS16 } from "./sea/util.ts";
import type { LandSite, SeaInterpState, SeaStatsSummary } from "./sea/types.ts";
import { voyageMethods, type VoyageMethods } from "./sea/voyage.ts";
import { motionMethods, type MotionMethods } from "./sea/motion.ts";
import { positionMethods, type PositionMethods } from "./sea/position.ts";
import { controlMethods, type ControlMethods } from "./sea/control.ts";
import { routingMethods, type RoutingMethods } from "./sea/routing.ts";
import { pathingMethods, type PathingMethods } from "./sea/pathing.ts";
import { discoveryMethods, type DiscoveryMethods } from "./sea/discovery.ts";
import { weatherMethods, type WeatherMethods } from "./sea/weather.ts";
import { dockingMethods, type DockingMethods } from "./sea/docking.ts";
import { actionsMethods, type ActionsMethods } from "./sea/actions.ts";
export type { LandSite, SeaPointRef, SeaInterpState, SeaStatsSummary, SeaLandInfo } from "./sea/types.ts";

export class SeaScene extends PortScene {
  seaText?: Record<string, string>;
  get SS(): Record<string, string> {
    return this.seaText ??= Object.fromEntries(Object.entries(SEA_TEXT).map(([k, s]) => [k, s]));
  }
  wm: WorldMap;
  seaBuf: Uint8Array;
  region: number;
  item: number;
  bufOriginX: number;
  bufOriginY: number;
  speed: number;
  sight: number;
  /** 右键 / Esc 进入的暂停：海上时间停住，等玩家下指令 */
  seaPaused: boolean;
  seaItemFlags: number;
  _delegatedPortId: number | null | undefined;
  _delegateDirectFallback: boolean;
  _lastDirectCheckKey: number | null;
  _lastPathCost: number;
  _lastPathEntryCell: number;
  _heroAutoCellKey: string | null;
  _heroAutoDir: number;
  _seaInterp?: SeaInterpState;
  _seaSubStepsThisFrame = 0;
  physics: SeaPhysicsWorld = new SeaPhysicsWorld();
  _decodedItem = -1;
  _seaStats?: SeaStatsSummary;
  _pendingTeleportPort?: number;
  _validLandIndices: number[] | null = null;
  readonly directionX: number[];
  readonly directionY: number[];
  fleetAI?: FleetAI;
  clock?: WindClock;
  pathBuf?: Uint16Array;
  landFlag = 1;
  landVisitId = 0;
  landSite?: LandSite;
  fleetTypes?: string[];
  headNames?: string[];

  constructor(ctx: GameContext, P: PortAssets) {
    super(ctx, P);
    this.directionX = NAVIGATION_STEPS.map(step => step.dx);
    this.directionY = NAVIGATION_STEPS.map(step => step.dy);
    this.wm = new WorldMap(P.worldmap as Uint8Array);
    this.seaBuf = new Uint8Array(0x2400);                                  // [03f4]:[03f6]
    this.region = 0xffff; this.item = 0xff; this.bufOriginX = 0; this.bufOriginY = 0;  // DS 初值: [06c8] = FFFF、[06ca] = FF、[bda6] = [bdaa] = 0
    this.speed = 0; this.sight = 0; this.seaPaused = false; this.seaItemFlags = 0;
    this._delegatedPortId = undefined;
    this._delegateDirectFallback = false;
    this._lastDirectCheckKey = null;
    this._lastPathCost = 0;
    this._lastPathEntryCell = 0;
    this._heroAutoCellKey = null;
    this._heroAutoDir = -1;
  }

  get fleet(): number { return heroFleet(this.m).ref; }
  get b(): Buildings { return (this.buildings ??= new Buildings(this)); }
  get ai(): FleetAI { return (this.fleetAI ??= new FleetAI(this)); }     // 舰队 AI (game/fleetai.ts)
  get mapBuf(): Uint8Array { return this.map || this.seaBuf; }
  get worldViewX(): number { return seaS16(this.m.globals.seaViewX); }
  set worldViewX(v: number) { this.m.globals.seaViewX = v; }
  get worldViewY(): number { return seaS16(this.m.globals.seaViewY); }
  set worldViewY(v: number) { this.m.globals.seaViewY = v; }

  get nodes(): readonly import("../data/bin_json.ts").MapNode[] {
    return this.c.mapNodes ?? [];
  }
}
export interface SeaScene extends VoyageMethods, MotionMethods, PositionMethods, ControlMethods, RoutingMethods, PathingMethods, DiscoveryMethods, WeatherMethods, DockingMethods, ActionsMethods {}
mixinMethods(SeaScene, voyageMethods, motionMethods, positionMethods, controlMethods, routingMethods, pathingMethods, discoveryMethods, weatherMethods, dockingMethods, actionsMethods);
