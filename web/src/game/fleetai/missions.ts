// game/fleetai/missions.ts — FleetAI: 任务派发、重定目标与接触判定
// 这组方法由 fleetai.ts 的 mixinMethods 挂到 FleetAI.prototype 上； 方法里的 this 即 FleetAI（ThisType）。
import type { FleetAI } from "../fleetai.ts";
import { FLEET_MISSIONS_BY_POLICY } from "../../data/fleet_tables.ts";
import { FleetFlag, GameConst } from "../../model/flags.ts";
import type { FleetView } from "../../model/schema_views.ts";
import { fleetByRef, fleetShipSlot, getCountryExtra, getCountryMonthlyExtra, getFleetOfficer, setFleetOfficer } from "../../model/world_helpers.ts";
import { faS16, faUmin, faLdiv, faLmul, faIdiv } from "./util.ts";

export const missionsMethods = {
   // 33c9d

  // 33cb4 任务 0 (母港): 卖货、补水手、补 +1d..+20、资金、下一个任务
  m0(): void {
    if (this.countdown()) return;
    const m = this.m;
    const fl = fleetByRef(m, this.v.missionFleet);
    if (fl.cargoGood !== GameConst.EMPTY_SLOT) {
      const eco = m.portEconomy(fl.target);
      const k = this.goodsCat(fl.cargoGood);
      for (let i = 0; i < 10; i++) {
        const d = this.rnd(3) + (k === i ? 2 : 0);
        const p = eco.getPrices(i);
        eco.setPrices(i, p - faUmin(p, d));
      }
    }
    for (let j = 0; j < GameConst.FLEET_SHIPS; j++) {
      const sv = fleetShipSlot(fl, j);
      sv.durability = sv.maxDurability;
    }
    for (let i = 0; i < 4; i++) {
      if (this.rnd((i + 1) * 2)) break;
      if (getFleetOfficer(fl, i) === GameConst.EMPTY_SLOT) setFleetOfficer(fl, i, this.rnd(20) + 0x32);
    }
    this.strength(fl);
    fl.funds = this.rnd(3) + faIdiv(m.country(this.v.missionNation).power, 10) + 1;
    fl.cargoGood = GameConst.EMPTY_SLOT;
    fl.cargoAmt = 0;
    fl.mission = this.nextMission();
    this.dispatch();
  },

  // 33c2d 在首都时依国家方针取新任务 (DS:b89c), 否则 0
  nextMission(): number {
    const m = this.m;
    const ci = m.country(this.v.missionNation);
    const fl = fleetByRef(m, this.v.missionFleet);
    if (fl.target !== ci.capitalPort) return 0;
    const sub = (this.v.curFleet & 0xff) % 10;
    const group = sub >= 1 && sub < 5 ? 0 : sub < 7 ? 1 : 2;
    return FLEET_MISSIONS_BY_POLICY[getCountryMonthlyExtra(ci).policy]?.[group] ?? 0;
  },

  // 33b0b 依任务设置目的地
  dispatch(): void {
    const m = this.m;
    const ci = m.country(this.v.missionNation);
    const ce = getCountryExtra(ci);
    const cm = getCountryMonthlyExtra(ci);
    const fl = fleetByRef(m, this.v.missionFleet);
    const t = ce.rival === 7 ? m.heroPerson().face & 0x0f : ce.rival;
    const chase = (k: number): void => this.chaseFleet(GameConst.EMPTY_SLOT, k, fl);
    switch (fl.mission) {
      case 0:
      case 9:
        return this.goPort(GameConst.EMPTY_SLOT, fl.homePort, fl);
      case 1:
      case 2:
        return this.goPort(GameConst.EMPTY_SLOT, ce.keyPort, fl);
      case 4:
        return chase(m.heroPerson().fleet);
      case 5:
      case 6:
        switch (cm.policy) {
          case 3:
          case 7:
            return chase(m.heroPerson().fleet);
          case 4:
          case 8:
            return chase(this.heroRank > 2 ? this.rnd(5) + 10 * t : this.rnd(4) + 10 * t + 1);
          case 5:
            return chase(this.rnd(2) + 10 * t + 5);
          case 6:
            return chase(this.rnd(9) + 0x3d);
        }
        return;
      case 8: {
        const r = this.rnd(4);
        return chase(10 * this.v.missionNation + r + 1);
      }
    }
  },

  // 33dbf 任务 1 投资 (不在首都、资金 ≥ 2)
  m1(): void {
    if (this.countdown()) return;
    const m = this.m;
    const bd = this.v.missionNation;
    const ci = m.country(bd);
    const fl = fleetByRef(m, this.v.missionFleet);
    const eco = m.portEconomy(fl.target);
    if (fl.funds >= 2 && fl.target !== ci.capitalPort) {
      const addCom = (): void => {
        const v = (fl.funds >>> 1) * 100 + eco.commerceInvest;
        eco.commerceInvest = v > GameConst.MAX_INVEST ? GameConst.MAX_INVEST : v;
      };
      const addInd = (): void => {
        const v = (fl.funds >>> 1) * 100 + eco.industryInvest;
        eco.industryInvest = v > GameConst.MAX_INVEST ? GameConst.MAX_INVEST : v;
      };
      if (eco.industry > eco.commerce) {
        if (eco.commerceInvest !== GameConst.MAX_INVEST) addCom();
        else if (eco.industryInvest !== GameConst.MAX_INVEST) addInd();
      } else if (eco.industryInvest !== GameConst.MAX_INVEST) addInd();
      else if (eco.commerceInvest !== GameConst.MAX_INVEST) addCom();
      fl.funds = fl.funds - (fl.funds >>> 1);
      let s = 0;
      for (let n = 0; n < 6; n++) if (n !== bd && eco.getInfluence(n)) s += eco.getInfluence(n);
      const own = eco.getInfluence(bd);
      const v = faUmin(Math.trunc(((6 * fl.funds) & 0xffff) / 10), 100 - own);
      eco.setInfluence(bd, own + v);
      let si = faUmin(v, s);
      while (si) {
        for (let n = 0; n < 6 && si; n++) {
          if (n !== bd && eco.getInfluence(n)) {
            eco.setInfluence(n, eco.getInfluence(n) - 1);
            si--;
          }
        }
      }
    }
    fl.mission = 0;
    this.dispatch();
  },

  // 33f48 任务 2 买货 (不在首都)
  m2(): void {
    if (this.countdown()) return;
    const m = this.m;
    const ci = m.country(this.v.missionNation);
    const fl = fleetByRef(m, this.v.missionFleet);
    const eco = m.portEconomy(fl.target);
    if (fl.target !== ci.capitalPort) {
      const g = this.rnd(16) + 10;
      const k = this.goodsCat(g);
      const base = faS16(m.regionPrice(eco.priceRegion).getSellBase(g));
      const price = faLdiv(faLmul(base, eco.getPrices(k) + 50), 100);
      const cap = 100 * fl.funds;
      if (cap >= price) {
        const q = faUmin(faLdiv(cap, price), 1000);
        const p = eco.getPrices(k);
        eco.setPrices(k, p + faUmin(this.rnd(3) + 3, 100 - p));
        fl.funds = fl.funds + faLdiv(faLmul(q, price), -100);
        fl.cargoGood = g;
        fl.cargoAmt = q;
      }
    }
    fl.mission = 0;
    this.dispatch();
  },

  // ================= 每天一支 1ac19 =================
  // 1a6d8 任务 5..8 / 10: 对象的舰队位置 → 目的地 (不在区域内时 3/4 概率不更新); 对象不在 → 回母港
  retarget(fl: FleetView): void {
    const m = this.m;
    const b = fl.mission;
    if (!((b >= 5 && b <= 8) || b === 10)) return;
    if (this.fixPirateChaseEnabled && !(fl.flags & FleetFlag.SCENARIO) && fl.target === this.hero) {
      if (this.isHeroDocked()) return this.sendFleetHome(fl);
      if (!this.sea.inRegion(fl.x, fl.y) && this.rnd(4) === 0) return this.sendFleetHome(fl);
    }
    const cp = m.person(fl.target);
    if ((cp.face & 0x20) && cp.fleet !== GameConst.EMPTY_SLOT) {
      if (!this.sea.inRegion(fl.x, fl.y) && this.rnd(4)) return;
      this.followTarget(fl, false);
    } else {
      this.goPort(0, fl.homePort, fl);
    }
  },

  // 1a4a5 任务判断 (+29 bit6 时不做)
  decide(fl: FleetView): void {
    const m = this.m;
    const k = this.v.curFleet & 0xff;
    const nat = Math.trunc(k / 10);
    const sub = k % 10;
    if (fl.flags & FleetFlag.SCENARIO) return;
    if (k > 60 || sub >= 5) {
      const pa = m.person(fl.admiral);
      const b = fl.mission;
      if (b >= 4 && b <= 6) {                                                     // 1a550
        const gFl = m.fleet(m.person(fl.target).fleet);
        let home = gFl.stayDays !== 0;
        if (this.fixPirateChaseEnabled && fl.target === this.hero) {
          if (this.isHeroDocked()) home = true;
          else if (!home && !this.sea.inRegion(fl.x, fl.y)) home = this.rnd(3) === 0;
        }
        if (!home) {
          const bit = pa.flags & 0x20;
          home = this.rnd(sub <= 6 ? (bit ? 30 : 15) : (bit ? 60 : 30)) === 0;
        }
        if (home) this.goPort(0, fl.homePort, fl);
      } else if (b === 8 || b === 9) {                                            // 1a5cb
        if (this.c.rt!.time % 12 === 0) {
          for (let i = 0; i < 70; i++) {
            const gFl = m.fleet(i);
            if (!(gFl.flags & FleetFlag.AT_SEA) || gFl.ref === fl.ref || gFl.mission < 5 || gFl.mission >= 8) continue;
            if (Math.trunc(m.person(gFl.target).fleet / 10) !== nat) continue;
            if (this.rnd(pa.flags & 0x80 ? 2 : 1)) continue;
            this.chaseFleet(sub > 6 ? 6 : 5, i, fl);
          }
        }
      }
    }
    // 1a502 海盗 (k > 60) 猎捕中、在区域内 → 改追随机一支商船 (或主角舰队)
    if (k > 60 && fl.mission === 4 && this.sea.inRegion(fl.x, fl.y) && this.rnd(m.person(fl.admiral).flags & 0x80 ? 3 : 2) === 0) {
      const L = (this.c.persons ??= []);
      let n = 0;
      for (let i = 0; i < 60; i++) {
        const gFl = m.fleet(i);
        if (gFl.admiral === this.hero && !this.heroRank) continue;
        if (this.fixPirateChaseEnabled && gFl.ref === this.heroFleet) {
          if (this.hasHeroEncounterCooldown(fl) || !this.sea.inRegion(gFl.x, gFl.y)) continue;
        }
        const s = i % 10;
        if (!((s >= 1 && s < 5) || gFl.ref === this.heroFleet)) continue;
        if ((gFl.flags & FleetFlag.AT_SEA) && gFl.ref !== fl.ref) L[n++] = i; // DS:0538 (字)
      }
      if (this.fixPirateChaseEnabled && n === 0) return;
      this.chaseFleet(5, (L[this.rnd(n)] ?? 0) & 0xffff, fl);
    }
  },

  // 1aa79 同一个 24 格内的对象人物 (FF = 没有)
  cellTarget(fl: FleetView): number {
    const m = this.m;
    const cell = (faIdiv(fl.x, 24) + Math.imul(faIdiv(fl.y, 24), 90)) & 0xffff;
    const b = fl.mission;
    if (b < 4 || b > 7) return GameConst.EMPTY_SLOT;
    if (b === 4) {
      for (let i = 0; i < 60; i++) {
        const gFl = m.fleet(i);
        if (!(gFl.flags & FleetFlag.AT_SEA)) continue;
        if (this.fixPirateChaseEnabled && gFl.ref === this.heroFleet && this.hasHeroEncounterCooldown(fl)) continue;
        if (((Math.imul(faIdiv(gFl.y, 24), 90) - cell) & 0xffff) !== (faIdiv(gFl.x, -24) & 0xffff)) continue;
        if (gFl.flags & (FleetFlag.IN_PORT | FleetFlag.SCENARIO)) continue;       // 原版的「k % 10 在 1..4」判断恒真
        if (fl.strength > gFl.strength) {
          fl.mission = 5;
          return gFl.admiral;
        }
      }
      return GameConst.EMPTY_SLOT;
    }
    const gFl = m.fleet(m.person(fl.target).fleet);
    if (this.fixPirateChaseEnabled && gFl.ref === this.heroFleet && this.hasHeroEncounterCooldown(fl)) {
      if (this.isHeroDocked()) this.sendFleetHome(fl);
      return GameConst.EMPTY_SLOT;
    }
    if (!(gFl.flags & FleetFlag.AT_SEA)) {
      this.goPort(0, fl.homePort, fl);
      return GameConst.EMPTY_SLOT;
    }
    if (gFl.flags & (FleetFlag.IN_PORT | FleetFlag.SCENARIO)) return GameConst.EMPTY_SLOT;
    return ((faIdiv(gFl.x, 24) + Math.imul(faIdiv(gFl.y, 24), 90)) & 0xffff) === cell ? fl.target : GameConst.EMPTY_SLOT;
  },

  // 1ab8b 海上同一格的对象 (FF = 没有)
  contact(fl: FleetView): number {
    const m = this.m;
    const b = fl.mission;
    if (b < 4 || b > 7) return GameConst.EMPTY_SLOT;
    if (b === 4) {
      if (this.hasHeroEncounterCooldown(fl)) return GameConst.EMPTY_SLOT;
      const hFl = fleetByRef(m, this.heroFleet);
      if (this.sameXY(hFl, fl)) {
        fl.mission = 5;
        return hFl.admiral;
      }
      return GameConst.EMPTY_SLOT;
    }
    const gFl = m.fleet(m.person(fl.target).fleet);
    if (this.fixPirateChaseEnabled && gFl.ref === this.heroFleet && this.hasHeroEncounterCooldown(fl)) {
      if (this.isHeroDocked()) this.sendFleetHome(fl);
      return GameConst.EMPTY_SLOT;
    }
    if (!(gFl.flags & FleetFlag.AT_SEA)) {
      this.goPort(0, fl.homePort, fl);
      return GameConst.EMPTY_SLOT;
    }
    if (gFl.flags & (FleetFlag.IN_PORT | FleetFlag.SCENARIO)) return GameConst.EMPTY_SLOT;
    return this.sameXY(gFl, fl) ? fl.target : GameConst.EMPTY_SLOT;
  },
} satisfies ThisType<FleetAI>;

export type MissionsMethods = typeof missionsMethods;
