import type { GameState } from "../model/state.ts";
import { GameConst, ShipSlotFlag } from "../model/flags.ts";
import { heroShipSlot } from "../model/world_helpers.ts";
import type { CrewSlotView, WorldModel } from "../model/schema_views.ts";
import { calcCargoUsed, calcShipLoadTotal } from "../domain/fleet.ts";

function readCargo(cs: CrewSlotView) {
  const kinds = [], amounts = [];
  for (let k = 0; k < GameConst.CARGO_SLOTS; k++) {
    kinds.push(cs.getCargoGoods(k)); amounts.push(cs.getCargoAmts(k));
  }
  return { water: cs.water, food: cs.food, material: cs.material, ammo: cs.ammo, kinds, amounts };
}

/** Saves cannot reopen staging pools. Only the pending group is reverted on a copy;
 * crew and cargo settle separately. Cargo shares hold capacity and five commodity slots. */
export class FleetStaging {
  private crew = new Map<number, { count: number; morale: number }>();
  private cargo = new Map<number, ReturnType<typeof readCargo>>();
  private detach: (() => void) | null = null;
  constructor(private state: GameState, private gunWeight: (kind: number) => number) {}

  // Track hull identity across formation swaps. Broken old saves can share a hull ID;
  // keep those distinct by slot and do not reorder/remove hulls during that transfer.
  private key(m: WorldModel, slot: number): number {
    const id = heroShipSlot(m, slot).ship;
    for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
      const other = heroShipSlot(m, i);
      if (i !== slot && (other.flags & ShipSlotFlag.STATE_MASK) === ShipSlotFlag.ACTIVE && other.ship === id) return ~slot;
    }
    return id;
  }
  get pinsSlots(): boolean { return [...this.crew.keys(), ...this.cargo.keys()].some(key => key < 0); }
  holds(slot: number): boolean {
    const id = this.key(this.state.model, slot);
    return this.crew.has(id) || this.cargo.has(id);
  }
  track(slot: number, kind: "crew" | "cargo"): void {
    const m = this.state.model, s = heroShipSlot(m, slot), cs = m.crewSlot(slot), id = this.key(m, slot);
    this.detach ??= this.state.projectSaveState(copy => this.project(copy));
    if (kind === "crew" && !this.crew.has(id)) this.crew.set(id, { count: s.crew, morale: cs.morale });
    if (kind === "cargo" && !this.cargo.has(id)) this.cargo.set(id, readCargo(cs));
  }
  settle(crewPending: boolean, cargoPending: boolean): void {
    if (!crewPending) this.crew.clear();
    if (!cargoPending) this.cargo.clear();
    if (!this.crew.size && !this.cargo.size) { this.detach?.(); this.detach = null; }
  }
  private project(copy: WorldModel): void {
    for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
      const s = heroShipSlot(copy, i), cs = copy.crewSlot(i);
      if ((s.flags & ShipSlotFlag.STATE_MASK) !== ShipSlotFlag.ACTIVE) continue;
      const id = this.key(copy, i), crew = this.crew.get(id), cargo = this.cargo.get(id);
      if (!crew && !cargo) continue;
      if (crew) { s.crew = crew.count; cs.morale = crew.morale; }
      if (cargo) {
        cs.water = cargo.water; cs.food = cargo.food; cs.material = cargo.material; cs.ammo = cargo.ammo;
        for (let k = 0; k < GameConst.CARGO_SLOTS; k++) {
          cs.setCargoGoods(k, cargo.kinds[k]); cs.setCargoAmts(k, cargo.amounts[k]);
        }
      }
      const hold = cargo ?? readCargo(cs);
      const used = calcCargoUsed(hold.water, hold.food, hold.material, hold.ammo, hold.kinds, hold.amounts);
      cs.loadTotal = calcShipLoadTotal(used, this.gunWeight(s.flags & ShipSlotFlag.CANNON_MASK), s.guns, s.crew);
    }
  }
}
