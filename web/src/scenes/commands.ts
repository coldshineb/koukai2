// scenes/commands.ts — 港口画面右侧 4 个指令按钮 (MAIN.EXE 0FEA:1b8c8 → DS:a642 远程函数表) 与其在港内可用的子功能
// 类壳（字段 / 构造 / getter）在这里，方法按主题分在 scenes/commands/*.ts，由文件末尾的 mixinMethods 挂回 Commands.prototype。
import { COMMAND_TEXT } from "../text/port_text.ts";
import { CANNON_WEIGHTS } from "../data/port_rules.ts";
import type { GameClockRuntime, GameContext } from "../ports/context.ts";
import type { GameState } from "../model/state.ts";
import type { WorldModel } from "../model/schema_views.ts";
import { getUI } from "../ports/protocol.ts";
import type { IGameUI } from "../ports/protocol.ts";
import { Buildings } from "./buildings.ts";
import { nameItems } from "../data/name_items.ts";
import { mixinMethods } from "./commands/util.ts";
import type { CommandsSceneHost, CommandsTables } from "./commands/types.ts";
import { windowsMethods, type WindowsMethods } from "./commands/windows.ts";
import { fleetMethods, type FleetMethods } from "./commands/fleet.ts";
import { itemsMethods, type ItemsMethods } from "./commands/items.ts";
import { systemMethods, type SystemMethods } from "./commands/system.ts";
export type { CommandsSceneHost, CommandsTables } from "./commands/types.ts";

export class Commands {
  p: CommandsSceneHost;
  c: GameContext;
  S: Record<string, string>;
  T: CommandsTables;
  posts: number[] = [0xff, 0xff, 0xff];

  constructor(scene: CommandsSceneHost) {
    this.p = scene;
    this.c = scene.c;
    this.S = Object.fromEntries(Object.entries(COMMAND_TEXT).map(([k, s]) => [k, s]));
    const labels = (group: "cannons" | "skills"): string[] => nameItems(this.c, group).map(s => s);
    this.T = { cannonWeight: [...CANNON_WEIGHTS], cannons: labels("cannons"), skills: labels("skills") };
    this.c.persons ??= new Array(0x50).fill(0);
  }

  get st(): GameState { return this.c.state; }
  get m(): WorldModel { return this.c.state.model; }
  get b(): Buildings { return (this.p.buildings ??= new Buildings(this.p)); }
  get rt(): GameClockRuntime { return this.c.rt!; }
  get ui(): IGameUI { return getUI(this.c); }
}
export interface Commands extends WindowsMethods, FleetMethods, ItemsMethods, SystemMethods {}
mixinMethods(Commands, windowsMethods, fleetMethods, itemsMethods, systemMethods);

export async function openDomSettings(ctx: GameContext): Promise<void> {
  await getUI(ctx).workbenches.runSettings?.(ctx);
}
