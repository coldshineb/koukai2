// scenes/shipyard.ts — 造船厂状态与折抵/余货桥接 (现代工作台逻辑见 ui/buildings/shipyard.ts)
import { GameConst, ShipSlotFlag, DailyFlag } from "../model/flags.ts";
import { addCashClamped, heroOrDockSlot } from "../model/world_helpers.ts";
import { withSaveBlocked } from "../game/save_guard.ts";
import type { Buildings } from "./buildings.ts";

export interface ShipyardLeftovers {
  goods: (number | null)[];
  amt: Uint16Array | number[];
}

/** 由 buildings.ts 的 mixinMethods 挂到 Buildings.prototype 上 */
export class ShipyardMethods {
  async shipyard(this: Buildings): Promise<void> {
    const m = this.m;
    const g = m.globals;
    if (g.dailyFlags & DailyFlag.SHIPYARD_ANGRY) {
      this.greet(0xf9);
      await this.wait();
      return;
    }
    await this.ui.workbenches.runShipyard?.(this);
    this.fleetRecalc();
  }

  async leftovers(this: Buildings, left: ShipyardLeftovers): Promise<unknown> {
    return this.distribute(left.goods, left.amt);
  }

  async distribute(this: Buildings, lg: (number | null)[], la: Uint16Array | number[]): Promise<unknown> {
    // 尚未装船的物资只存在于分配窗口，在玩家确认装船或放弃前不能截取存档。
    return withSaveBlocked(this.c, async () => this.ui.workbenches.runLeftovers?.(this, lg, la));
  }

  // 折抵船 (tradeSlot) 的炮、水手、补给与货物
  transfer(this: Buildings, flag: boolean | number, left: ShipyardLeftovers): void {
    const m = this.m;
    const src = this.tradeSlot;
    const dst = this.tradeSlot;
    const Md = m.crewSlot(dst);
    const Ms = m.crewSlot(src);
    const Sd = heroOrDockSlot(m, dst);
    const Ss = heroOrDockSlot(m, src);
    const shipD = m.ship(Sd.ship);
    left.goods.fill(null);
    const cannonType = Ss.flags & ShipSlotFlag.CANNON_MASK; // in-place trades share the same slot
    Sd.guns = Math.min(Ss.guns, shipD.maxGuns);
    Sd.flags = (Sd.flags & ~ShipSlotFlag.CANNON_MASK) | (Sd.guns ? cannonType : 0);
    Sd.crew = Math.min(Ss.crew, shipD.maxCrew);
    if (flag && this.cargoUsed(src) <= shipD.maxCargo) {
      Md.water = Ms.water;
      Md.food = Ms.food;
      Md.material = Ms.material;
      Md.ammo = Ms.ammo;
      for (let k = 0; k < GameConst.CARGO_SLOTS; k++) {
        Md.setCargoGoods(k, Ms.getCargoGoods(k));
        Md.setCargoAmts(k, Ms.getCargoAmts(k));
      }
      return;
    }
    left.goods.fill(null);
    let c = 0;
    const add = (g: number, a: number): void => {
      left.goods[c] = g;
      left.amt[c] = a;
      c++;
    };
    const w = Math.trunc(Ms.water / 10);
    if (w) add(0x80, w);
    const f = Math.trunc(Ms.food / 10);
    if (f) add(0x81, f);
    if (Ms.material) add(0x82, Ms.material);
    if (Ms.ammo) add(0x83, Ms.ammo);
    for (let k = 0; k < GameConst.CARGO_SLOTS; k++) {
      const g = Ms.getCargoGoods(k);
      if (g !== null) add(g, Ms.getCargoAmts(k));
    }
  }

  // 船员栏优先选闲置人员（职务 > 5），其次选助手/会计/水手长（职务 ≥ 3） → deliveryCaptain
  findMate(this: Buildings): 0 | 1 {
    const m = this.m;
    let fallback = -1;
    for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
      const n = m.partyCrew(i);
      if (n === null) continue;
      const role = m.person(n).role;
      if (role > 5) {
        this.deliveryCaptain = n;
        return 1;
      }
      if (role >= 3 && fallback < 0) fallback = n;
    }
    if (fallback >= 0) {
      this.deliveryCaptain = fallback;
      return 1;
    }
    return 0;
  }

  sellDone(this: Buildings): void {
    const m = this.m;
    const M = m.crewSlot(this.tradeSlot);
    if (this.captainSwapSlot !== null) {
      const M2 = m.crewSlot(this.captainSwapSlot);
      M.captain = M2.captain;
      M2.captain = m.globals.hero;
    }
    m.person(M.captain).role = 6;
    this.money = addCashClamped(this.money, Math.trunc(this.shipPrice(this.tradeSlot) / 2));
    this.removeShip(this.tradeSlot);
    this.p.panels();
  }
}
