// game/fleetai.ts — 其他舰队 AI (MAIN.EXE: 每天一支 0fea 段 1ac19、海上每个时刻 1afe8、区域改变 seg0:6aae、任务 2e09 段 3407f / 33921 / 339e9)
// 依 docs/RE_NOTES.md 第 29.4–29.8 节。路线 (241c2)、自动航行方向 (313b1)、中途点 (23a97)、舰队速度 (1acbf)、陆地 (3135c)、区域 (2317c) 沿用 scenes/sea.js 已移植的函数。
// 运行期变量 (DS, 不在存盘): [c2ea] 目前处理的舰队、[bdb8] 任务的国家 (只在 3407f 写入)、[bd7c] 任务中的舰队 → ctx.aiVars
// 尚未移植 (主控台警告): 海战本体 10f7e (第 30 节, 经 SeaScene.navalBattle 调用)
// 类壳（字段 / 构造 / getter）在这里，方法按主题分在 game/fleetai/*.ts，由文件末尾的 mixinMethods 挂回 FleetAI.prototype。
import type { GameContext } from "../ports/context.ts";
import { GameConst } from "../model/flags.ts";
import type { FleetView, WorldModel } from "../model/schema_views.ts";
import { fleetByRef } from "../model/world_helpers.ts";
import type { SeaScene } from "../scenes/sea.ts";
import type { GameState } from "../model/state.ts";
import { mixinMethods,  } from "./fleetai/util.ts";
import type { AiVars } from "./fleetai/types.ts";
import { controlMethods, type ControlMethods } from "./fleetai/control.ts";
import { missionsMethods, type MissionsMethods } from "./fleetai/missions.ts";
import { combatMethods, type CombatMethods } from "./fleetai/combat.ts";
import { movementMethods, type MovementMethods } from "./fleetai/movement.ts";
export { faUmin, faUmax, faLdiv, faLmul } from "./fleetai/util.ts";
export type { AiVars } from "./fleetai/types.ts";

export class FleetAI {
  sea: SeaScene;

  constructor(sea: SeaScene) {
    this.sea = sea;
  }

  get c(): GameContext { return this.sea.c; }
  get st(): GameState { return this.sea.st; }
  get m(): WorldModel { return this.sea.st.model; }
  get v(): AiVars { return (this.c.aiVars ??= { curFleet: 0, missionNation: 0, missionFleet: 0 }) as AiVars; }   // DS:c2ea / bdb8 / bd7c
  rnd(n: number): number { n &= 0xffff; return n ? this.c.sys!.rng.random(n) : 0; }        // seg0:4dc4: n = 0 时直接返回 0 (不取随机数)
  _fv(F: number | FleetView): FleetView { return typeof F === "number" ? fleetByRef(this.m, F) : F; }
  get hero(): number { return this.m.globals.hero; }
  get heroFleet(): number { return this.sea.fleet; }                               // [c2d4] (地址, 供 sea / battle 比较)
  get heroRank(): number { return this.m.heroInfo().rank; }
  get fixPirateChaseEnabled(): boolean { return Boolean(this.c.prefs?.fixPirateChase); }
  isHeroDocked(): boolean { return this.m.globals.port !== GameConst.EMPTY_SLOT; }
}
export interface FleetAI extends ControlMethods, MissionsMethods, CombatMethods, MovementMethods {}
mixinMethods(FleetAI, controlMethods, missionsMethods, combatMethods, movementMethods);
