// scenes/battle.ts — 海战业务逻辑，状态、地图与路径使用独立对象和场内编号。
// 类壳（字段 / 构造 / getter）在这里，方法按主题分在 scenes/battle/*.ts，由文件末尾的 mixinMethods 挂回 NavalBattle.prototype。
import type { GameContext } from "../ports/context.ts";
import type { WorldModel } from "../model/schema_views.ts";
import { GAIDEN_FORTRESS_BATTLE_UNAVAILABLE, mapFortressBattleResult, prepareSeaFortressEnemyFleet } from "../domain/gaiden_fortress.ts";
import { getUI } from "../ports/protocol.ts";
import type { IGameUI } from "../ports/protocol.ts";
import type { SeaScene } from "./sea.ts";
import { BattleState } from "../model/battle_state.ts";
import { battleCoastByMask } from "../data/battle_data.ts";
import { mixinMethods } from "./battle/util.ts";
import type { BattleFx } from "./battle/types.ts";
import { setupMethods, type SetupMethods } from "./battle/setup.ts";
import { talkMethods, type TalkMethods } from "./battle/talk.ts";
import { cpuMethods, type CpuMethods } from "./battle/cpu.ts";
import { playerMethods, type PlayerMethods } from "./battle/player.ts";
import { movementMethods, type MovementMethods } from "./battle/movement.ts";
import { combatMethods, type CombatMethods } from "./battle/combat.ts";
import { rulesMethods, type RulesMethods } from "./battle/rules.ts";
import { resultMethods, type ResultMethods } from "./battle/result.ts";
export type { BattleFx, BattleInfoTab, BattleInfoFleet, BattleInfoTarget, BattleCaptureShipOpts } from "./battle/types.ts";
export { BattleEndReason } from "./battle/types.ts";

export class NavalBattle {
  sea: SeaScene;
  c: GameContext;
  coast: Map<number, number>;
  readonly combat = new BattleState();
  _marks: Map<string, number>;
  _unmanned: Set<string>;                                           // 无人船所在格 "x,y"：原版把该格标成不可通行 (bit7)，渲染按水格绘制，不画海岸贴图
  _pickActive: boolean;
  _camOverride: { cx: number; cy: number } | null = null;
  _hoverShip = 0;
  _selectedShip = 0;
  _fx: BattleFx;
  _msgRaw = "";
  _wideMsg = "";
  /** 消息区 (c2ee) 打开后为 true：之后的 message / printf 文字同时进宽屏讯息栏；状态栏 / 船号 / 是否确认改写文字区时关闭 */
  msgBarOn = false;

  constructor(sea: SeaScene) {
    this.sea = sea;
    this.c = sea.c;
    this.coast = battleCoastByMask();
    this._marks = new Map();
    this._unmanned = new Set();
    this._pickActive = false;
    this._fx = { ball: null, impact: null, board: null };
  }

  get endReason(): number { return this.combat.endReason; }
  set endReason(reason: number) { this.combat.endReason = reason; }
  get activeShipId(): number { return this.combat.activeShipId; }
  get activeFleetId(): number { return this.combat.activeFleetId; }
  get m(): WorldModel { return this.c.state.model; }
  get ui(): IGameUI { return getUI(this.c); }

  rnd(n: number): number { n &= 0xffff; return n ? this.c.sys.rng.random(n) & 0xffff : 0; }                // seg0:4dc4 (n = 0 时不取随机数)
  get heroFleet(): number { return this.sea.fleet; }                                                       // [c2d4]
  pos(B: number): [number, number] { const p = this.combat.ship(B).cell; return [p % 0x34, Math.trunc(p / 0x34)]; } // 位置 → (栏, 列)
  mapAt(x: number, y: number): number { return y * 52 + x; }

  // ================= a3ce 电脑行动 (RE_NOTES 30.10) =================
  get mv2(): Uint8Array { return this.combat.threat; }
  get mv3(): Uint8Array { return this.combat.attackValue; }

  // ================= ad20 移动 (RE_NOTES 30.6) =================
  get mv(): Uint8Array { return this.combat.movement; }

  // 国名 DS:08de (7 项)
  get nations(): string[] {
    return this.sea.nations;
  }
}
export interface NavalBattle extends SetupMethods, TalkMethods, CpuMethods, PlayerMethods, MovementMethods, CombatMethods, RulesMethods, ResultMethods {}
mixinMethods(NavalBattle, setupMethods, talkMethods, cpuMethods, playerMethods, movementMethods, combatMethods, rulesMethods, resultMethods);

/** 外传 d9(2,2) 专用入口: 编成洋上要塞舰队 (person #60) 并启动最终海战, 返回 0=胜, 1=负, 2=撤退, -1=未能开战 */
export async function launchSeaFortressBattle(runner: { c: GameContext }): Promise<number> {
  const c = runner.c;
  const sea = c.seaScene;
  if (!(sea?.P?.worldmap instanceof Uint8Array)) return GAIDEN_FORTRESS_BATTLE_UNAVAILABLE;
  const m = c.state.model;
  if (c.art?.sheetUrl) {
    const u = c.art.sheetUrl("battle_fortress");
    if (u) await c.art.loadImage(u).catch(() => {});
  }
  const nb = new NavalBattle(sea);
  prepareSeaFortressEnemyFleet(m, 60);
  await nb.run(m.globals.hero, 60, 0xff, 0xff);
  return mapFortressBattleResult(nb.combat.endReason);
}
