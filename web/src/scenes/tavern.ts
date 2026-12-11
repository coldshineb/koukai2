// scenes/tavern.ts — 酒馆 (饮酒叙话 / 航海者闲聊 / 酒吧女郎 / 雇用水手 / 解雇水手 / 赌博分派)
// 方法按主题分在 scenes/tavern/*.ts，由 mixinMethods 挂到 TavernMixin.prototype，再由 installTavern 装到 Buildings 上。
import type { Buildings } from "./buildings.ts";
import { mixinMethods } from "./tavern/util.ts";
import { talkMethods, type TalkMethods } from "./tavern/talk.ts";
import { matesMethods, type MatesMethods } from "./tavern/mates.ts";
import { girlsMethods, type GirlsMethods } from "./tavern/girls.ts";
export type { GirlDialogue } from "./tavern/types.ts";

export class TavernMixin {
}
export interface TavernMixin extends TalkMethods, MatesMethods, GirlsMethods {}
mixinMethods(TavernMixin, talkMethods, matesMethods, girlsMethods);

export function installTavern(proto: Buildings): void {
  const { constructor: _ctor, ...desc } = Object.getOwnPropertyDescriptors(TavernMixin.prototype);
  Object.defineProperties(proto, desc);
}
