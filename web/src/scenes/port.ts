// scenes/port.ts — 港口场景
// 类壳（字段 / 构造 / getter）在这里，方法按主题分在 scenes/port/*.ts，由文件末尾的 mixinMethods 挂回 PortScene.prototype。
import { PORT_TEXT } from "../text/port_text.ts";
import { nameItems } from "../data/name_items.ts";
import type { GameContext, PortAssets } from "../ports/context.ts";
import { ENTRANCES, type PortEntrances } from "../data/bin_json.ts";
import type { GameState } from "../model/state.ts";
import { monthLabels } from "../game/calendar.ts";
import type { WorldModel } from "../model/schema_views.ts";
import { getPortNpc, setPortNpc } from "../model/world_helpers.ts";
import { getUI } from "../ports/protocol.ts";
import type { IGameUI } from "../ports/protocol.ts";
import { Buildings } from "./buildings.ts";
import { Commands } from "./commands.ts";
import { P_VIEW } from "./port/util.ts";
import { mixinMethods } from "../platform/mixin.ts";
import type { PortLayout } from "./port/types.ts";
import { loadingMethods, type LoadingMethods } from "./port/loading.ts";
import { worldMethods, type WorldMethods } from "./port/world.ts";
import { movementMethods, type MovementMethods } from "./port/movement.ts";
import { entryMethods, type EntryMethods } from "./port/entry.ts";
export { loadPortAssets } from "./port/util.ts";
export type { GaidenExtraHouseDef, BuildingRect, ShipPlacement, PropPlacement, PortLayout, PortLayoutRecord, PortLayoutsJson } from "./port/types.ts";

export class PortScene {
  c: GameContext;
  P: PortAssets;
  F: Record<string, string>;
  months: string[];
  nations: string[];
  goods: string[];
  cache: Int16Array;
  entrances: PortEntrances;
  phase: number;
  toggle: number;
  talkCool: number;
  needle: number;
  viewBufOffset: number;
  tileCache: Map<number, unknown>;
  map!: Uint8Array;
  chipSetName?: string;
  layoutBaseMap: Uint8Array | null = null;
  solidMap: Uint8Array | null = null;
  groundMap: Uint8Array | null = null;
  portLayout: PortLayout | null = null;
  buildings?: Buildings;
  commands?: Commands;
  pmTarget?: number;
  pendingCmd?: number | string | { type: string; tab?: number; slotKey?: number | "auto"; itemId?: number };
  _pendingTeleportSea?: boolean | { x: number; y: number };
  _needNpcClean?: boolean;
  _npcFrames?: number[];
  _lastDir?: number;
  _rawCutsceneCamera?: boolean;
  _overrideHeroSpriteRow?: number | null;
  _hideHeroSprite?: boolean;
  _extraCutsceneSprites?: Array<{ wx: number; wy: number; spriteIdx: number }> | null;
  lastTalkCode = 0;

  get ui(): IGameUI { return getUI(this.c); }

  constructor(ctx: GameContext, P: PortAssets) {
    this.c = ctx;
    this.P = P;
    this.F = PORT_TEXT;
    this.months = monthLabels();
    this.nations = [...nameItems(ctx, "countries")];
    this.goods = [...nameItems(ctx, "goods")];
    this.cache = new Int16Array(P_VIEW * P_VIEW).fill(-1);
    this.entrances = Object.fromEntries(ENTRANCES.map(key => [key, [255, 255]])) as PortEntrances;
    this.phase = 0;
    this.toggle = 0;
    this.talkCool = 10;
    this.needle = 0xff;
    this.viewBufOffset = 0;
    this.tileCache = new Map();
  }

  get st(): GameState { return this.c.state; }
  get m(): WorldModel { return this.c.state.model; }
  commandsObj(): Commands { return (this.commands ??= new Commands(this)); }
  /** 所在港口，海上为 null（海上场景继承这个类） */
  get port(): number | null { return this.m.globals.port; }

  // ---- 状态字段 (具名访问) ----
  get vx(): number { return this.m.globals.portViewX; }
  set vx(v: number) { this.m.globals.portViewX = v; }
  get vy(): number { return this.m.globals.portViewY; }
  set vy(v: number) { this.m.globals.portViewY = v; }
  get hx(): number { return this.m.globals.heroWinX; }
  set hx(v: number) { this.m.globals.heroWinX = v; }
  get hy(): number { return this.m.globals.heroWinY; }
  set hy(v: number) { this.m.globals.heroWinY = v; }
  npc(i: number) { return getPortNpc(this.m, i); }
  setNpc(i: number, k: number, v: number): void { setPortNpc(this.m, i, k, v); }
  get time(): number { return this.c.rt!.time; }
}
export interface PortScene extends LoadingMethods, WorldMethods, MovementMethods, EntryMethods {}
mixinMethods(PortScene, loadingMethods, worldMethods, movementMethods, entryMethods);
