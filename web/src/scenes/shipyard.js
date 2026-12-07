// shipyard.js — 造船厂状态与折抵/余货桥接 (现代工作台逻辑见 ui/buildings/shipyard.ts)
import { GameConst } from "../model/flags.ts";
import { addCashClamped } from "../core/prefs.ts";
import { heroOrDockSlot } from "../model/world_helpers.ts";
import { domS16, domUmin16 } from "../domain/economy.ts";

class ShipyardMixin {
  async shipyard() {
    const m = this.m, g = m.globals;
    await this.ui.stage.applyClassicPalette("ships");
    if (g.dailyFlags & 2) { this.greet(0xf9); await this.wait(); return; }
    await this.ui.workbenches.runShipyard(this, async () => {});
    this.fleetRecalc();
    await this.ui.stage.restoreClassicTimePalette(this.c.rt.time, false, g.weather);
  }
  // 0fea:e788 + 0fea:fe57
  async leftovers(left) {
    return this.ui.workbenches.runLeftovers(this, left.goods, left.amt, async () => {});
  }
  fleetTable() {}
  async distribute(lg, la) {
    return this.ui.workbenches.runLeftovers(this, lg, la, async () => {});
  }
  // 2b326 折抵船 (b2f4) 的砲、水手、补给与货物
  transfer(flag, left) {
    const m = this.m, src = this.b2f4, dst = this.b2f4;
    const Md = m.crewSlot(dst), Ms = m.crewSlot(src), Sd = heroOrDockSlot(m, dst), Ss = heroOrDockSlot(m, src), shipD = m.ship(Sd.ship);
    left.goods.fill(0xff);
    Sd.guns = domUmin16(Ss.guns, shipD.maxGuns);
    Sd.flags &= 0xf8;
    if (Sd.guns) Sd.flags |= Ss.flags & 7;
    Sd.crew = domUmin16(Ss.crew, shipD.maxCrew);
    if (flag && domS16(this.cargoUsed(src)) <= domS16(shipD.maxCargo)) {
      Md.water = Ms.water; Md.food = Ms.food; Md.material = Ms.material; Md.ammo = Ms.ammo;
      for (let k = 0; k < GameConst.CARGO_SLOTS; k++) { Md.setCargoGoods(k, Ms.getCargoGoods(k)); Md.setCargoAmts(k, Ms.getCargoAmts(k)); }
      return;
    }
    left.goods.fill(0xff);
    let c = 0;
    const add = (g, a) => { left.goods[c] = g; left.amt[c] = a & 0xffff; c++; };
    const w = Math.trunc(domS16(Ms.water) / 10); if (w) add(0x80, w);
    const f = Math.trunc(domS16(Ms.food) / 10); if (f) add(0x81, f);
    if (Ms.material) add(0x82, Ms.material);
    if (Ms.ammo) add(0x83, Ms.ammo);
    for (let k = 0; k < GameConst.CARGO_SLOTS; k++) { const g = Ms.getCargoGoods(k); if (g !== GameConst.EMPTY_SLOT) add(g, Ms.getCargoAmts(k)); }
  }
  // 2b2f2 船员栏第一个职务 ≥ 3 的人 → b2f7
  findMate() {
    const m = this.m;
    for (let i = 0; i < GameConst.PARTY_SLOTS; i++) { const n = m.partyCrew(i); if (n !== GameConst.EMPTY_SLOT && m.person(n).role >= 3) { this.b2f7 = n; return 1; } }
    return 0;
  }
  // 2b4f2
  sellDone() {
    const m = this.m, M = m.crewSlot(this.b2f4);
    if (this.b2f5 !== 0xff) { const M2 = m.crewSlot(this.b2f5); M.captain = M2.captain; M2.captain = m.globals.hero; }
    m.person(M.captain).role = 6;
    this.money = addCashClamped(this.money, Math.trunc(this.shipPrice(this.b2f4) / 2), this.c);
    this.removeShip(this.b2f4);
    this.p.panels();
  }
}

export function installShipyard(proto) {
  const desc = Object.getOwnPropertyDescriptors(ShipyardMixin.prototype);
  delete desc.constructor;
  Object.defineProperties(proto, desc);
}
