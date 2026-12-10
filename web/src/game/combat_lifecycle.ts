import type { GameContext } from "../ports/context.ts";

// Battle turns, duel results, and prize allocation can't be reconstructed from a save.
// Track the operation, not its currently visible HUD (which can disappear during dialogs).
const depths = new WeakMap<GameContext, number>();

export function isCombatInProgress(c: GameContext): boolean {
  return depths.has(c);
}

export async function withCombatSession<T>(c: GameContext, run: () => Promise<T>): Promise<T> {
  depths.set(c, (depths.get(c) ?? 0) + 1);
  try {
    return await run();
  } finally {
    const left = depths.get(c)! - 1;
    if (left === 0) depths.delete(c);
    else depths.set(c, left);
  }
}
