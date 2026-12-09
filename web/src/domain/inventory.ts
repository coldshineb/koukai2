import { GameConst, ItemFlag } from "../model/flags.ts";
import type { WorldModel } from "../model/schema_views.ts";
import { WorldConst } from "../model/world_helpers.ts";

/** Equipment is flagged per item ID, not per inventory slot. Keep it while another copy remains. */
export function discardInventorySlot(m: WorldModel, slot: number): void {
  if (!Number.isInteger(slot) || slot < 0 || slot >= GameConst.INV_SLOTS) return;
  const id = m.inventory(slot);
  if (id === GameConst.EMPTY_SLOT) return;
  m.setInventory(slot, GameConst.EMPTY_SLOT);
  if (id >= WorldConst.TOTAL_ITEMS) return; // A damaged slot must not write outside the item table.
  for (let i = 0; i < GameConst.INV_SLOTS; i++) if (m.inventory(i) === id) return;
  m.item(id).kindFlags &= ~ItemFlag.EQUIPPED;
}