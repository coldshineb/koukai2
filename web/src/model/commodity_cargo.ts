// Trading and fleet management show one quantity per commodity, even for old split stacks.
import { GameConst } from "./flags.ts";
import type { CrewSlotView } from "./schema_views.ts";

export function inspectCommodity(cargo: CrewSlotView, code: number) {
  const matches: number[] = [];
  let empty = -1, quantity = 0;
  for (let i = 0; i < GameConst.CARGO_SLOTS; i++) {
    const kind = cargo.getCargoGoods(i);
    if (kind === code) {
      matches.push(i);
      quantity += cargo.getCargoAmts(i);
    } else if (kind === GameConst.EMPTY_SLOT && empty < 0) empty = i;
  }
  return { quantity, matches, empty };
}

/** Replace only this commodity's total. Prefer its existing row over an earlier empty one. */
export function setCommodityQuantity(cargo: CrewSlotView, code: number, quantity: number): boolean {
  const { matches, empty } = inspectCommodity(cargo, code);
  if (!Number.isSafeInteger(quantity) || quantity < 0) return false;
  if (!matches.length && quantity > 0 && empty >= 0) matches.push(empty);
  // Preserve unusually large imported stacks rather than overflowing a 16-bit save field.
  if (quantity > matches.length * 0xffff) return false;
  let left = quantity;
  for (const i of matches) {
    const n = Math.min(left, 0xffff);
    cargo.setCargoGoods(i, n ? code : GameConst.EMPTY_SLOT);
    cargo.setCargoAmts(i, n);
    left -= n;
  }
  return true;
}
