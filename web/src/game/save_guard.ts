import type { GameContext } from "../ports/context.ts";
import { DailyFlag, GameConst } from "../model/flags.ts";
import { needsCommandShip } from "../model/world_helpers.ts";
import { DAY_TICKS } from "./calendar.ts";
import { isCombatInProgress } from "./combat_lifecycle.ts";

// 对话可暂时关闭，也可能嵌套。直到剧情进度或靠港结算提交后才允许截取世界。
const pending = new WeakMap<GameContext, number>();

export function canCaptureSave(c: GameContext): boolean {
  const rt = c.rt;
  return !!rt && !!c.state && rt.month < GameConst.TIME_ABORT && rt.day < GameConst.TIME_ABORT
    && rt.time < DAY_TICKS && !c.palette?.ending && !pending.has(c) && !isCombatInProgress(c)
    && !(c.state.model.globals.dailyFlags & DailyFlag.SLEPT_AT_INN)
    && !needsCommandShip(c.state.model);
}

export async function withSaveBlocked<T>(c: GameContext, run: () => Promise<T>): Promise<T> {
  pending.set(c, (pending.get(c) ?? 0) + 1);
  try {
    return await run();
  } finally {
    const left = pending.get(c)! - 1;
    if (left) pending.set(c, left);
    else pending.delete(c);
  }
}
