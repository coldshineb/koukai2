// shipyard.ts — 造船厂状态与折抵/余货桥接 (现代工作台逻辑见 ui/buildings/shipyard.ts)
import { GameConst, ShipSlotFlag } from "../model/flags.ts";
import { addCashClamped } from "../core/prefs.ts";
import { heroOrDockSlot } from "../model/world_helpers.ts";
import { domS16, domUmin16 } from "../domain/economy.ts";
import type { Buildings } from "./buildings.ts";

export interface ShipyardLeftovers {
  goods: Uint8Array | number[];
  amt: Uint16Array | number[];
}

class ShipyardMixin {
  async shipyard(this: Buildings): Promise<void> {
    const m = this.m;
    const g = m.globals;
    await this.ui.stage.applyClassicPalette("ships");
    if (g.dailyFlags & 2) {
      this.greet(0xf9);
      await this.wait();
      return;
    }
    await this.ui.workbenches.runShipyard(this, async () => {});
    this.fleetRecalc();
    await this.ui.stage.restoreClassicTimePalette(this.c.rt!.time, false, g.weather);
  }

  // 0fea:e788 + 0fea:fe57
  async leftovers(this: Buildings, left: ShipyardLeftovers): Promise<unknown> {
    return this.ui.workbenches.runLeftovers(this, left.goods, left.amt, async () => {});
  }

  fleetTable(this: Buildings): void {}

  async distribute(this: Buildings, lg: Uint8Array, la: Uint16Array): Promise<unknown> {
    return this.ui.workbenches.runLeftovers(this, lg, la, async () => {});
  }

  // 2b326 折抵船 (b2f4) 的砲、水手、补给与货物
  transfer(this: Buildings, flag: boolean | number, left: ShipyardLeftovers): void {
    const m = this.m;
    const src = this.b2f4;
    const dst = this.b2f4;
    const Md = m.crewSlot(dst);
    const Ms = m.crewSlot(src);
    const Sd = heroOrDockSlot(m, dst);
    const Ss = heroOrDockSlot(m, src);
    const shipD = m.ship(Sd.ship);
    left.goods.fill(0xff);
    const cannonType = Ss.flags & ShipSlotFlag.CANNON_MASK; // in-place trades share the same slot
    Sd.guns = domUmin16(Ss.guns, shipD.maxGuns);
    Sd.flags = (Sd.flags & ~ShipSlotFlag.CANNON_MASK) | (Sd.guns ? cannonType : 0);
    Sd.crew = domUmin16(Ss.crew, shipD.maxCrew);
    if (flag && domS16(this.cargoUsed(src)) <= domS16(shipD.maxCargo)) {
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
    left.goods.fill(0xff);
    let c = 0;
    const add = (g: number, a: number): void => {
      left.goods[c] = g;
      left.amt[c] = a & 0xffff;
      c++;
    };
    const w = Math.trunc(domS16(Ms.water) / 10);
    if (w) add(0x80, w);
    const f = Math.trunc(domS16(Ms.food) / 10);
    if (f) add(0x81, f);
    if (Ms.material) add(0x82, Ms.material);
    if (Ms.ammo) add(0x83, Ms.ammo);
    for (let k = 0; k < GameConst.CARGO_SLOTS; k++) {
      const g = Ms.getCargoGoods(k);
      if (g !== GameConst.EMPTY_SLOT) add(g, Ms.getCargoAmts(k));
    }
  }

  // 2b2f2 船员栏第一个职务 ≥ 3 的人 → b2f7
  findMate(this: Buildings): 0 | 1 {
    const m = this.m;
    for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
      const n = m.partyCrew(i);
      if (n !== GameConst.EMPTY_SLOT && m.person(n).role >= 3) {
        this.b2f7 = n;
        return 1;
      }
    }
    return 0;
  }

  // 2b4f2
  sellDone(this: Buildings): void {
    const m = this.m;
    const M = m.crewSlot(this.b2f4);
    if (this.b2f5 !== 0xff) {
      const M2 = m.crewSlot(this.b2f5);
      M.captain = M2.captain;
      M2.captain = m.globals.hero;
    }
    m.person(M.captain).role = 6;
    this.money = addCashClamped(this.money, Math.trunc(this.shipPrice(this.b2f4) / 2), this.c);
    this.removeShip(this.b2f4);
    this.p.panels();
  }
}

export function installShipyard(proto: Buildings): void {
  const { constructor: _ctor, ...desc } = Object.getOwnPropertyDescriptors(ShipyardMixin.prototype);
  Object.defineProperties(proto, desc);
}
