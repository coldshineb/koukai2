// game/fleetai/combat.ts — FleetAI: 遭遇战、到达与每日处理
// 这组方法由 fleetai.ts 的 mixinMethods 挂到 FleetAI.prototype 上； 方法里的 this 即 FleetAI（ThisType）。
import type { FleetAI } from "../fleetai.ts";
import { FleetFlag, GameConst, ShipSlotFlag } from "../../model/flags.ts";
import type { FleetView } from "../../model/schema_views.ts";
import { fleetShipSlot } from "../../model/world_helpers.ts";
import { faS16, faUmin, faIdiv, faImod, faTodo } from "./util.ts";

export const combatMethods = {

  // 1a7a8 交战 (只在时刻 0x12..0x35)
  async fight(di: number, fl: FleetView): Promise<void> {
    const m = this.m;
    const pd = m.person(di);
    const gFl = m.fleet(pd.fleet);
    let a = Math.trunc(fl.strength / 10);
    const b = Math.trunc(gFl.strength / 10);
    const t = this.c.rt!.time;
    if (t < 0x12 || t >= 0x36) return;
    const home = (): void => this.sendFleetHome(fl);
    if (this.sea.inRegion(fl.x, fl.y)) {
      if (di === this.hero) {
        if (this.hasHeroEncounterCooldown(fl)) return;
        if (!(fl.flags & FleetFlag.SCENARIO) && !this.heroRank) return home();
        if (this.sea.navalBattle) await this.sea.navalBattle(fl.admiral, di, GameConst.EMPTY_SLOT, GameConst.EMPTY_SLOT);
        else faTodo("海战 (10f7e)");
        if (this.fixPirateChaseEnabled && (fl.flags & FleetFlag.AT_SEA) && !(fl.flags & FleetFlag.SCENARIO)) {
          this.grantEscapeGrace(fl, 72, 18);
          return home();
        }
        if (!(fl.flags & FleetFlag.AT_SEA) || (fl.flags & FleetFlag.SCENARIO) || fl.mission === 7 || this.rnd(3)) return;
        return home();
      }
    } else {
      if (di === this.hero) return;
      if (this.rnd(150) < pd.getStats(1)) {
        if (fl.mission !== 7) home();
        return;
      }
    }
    if (fl.mission !== 7) home();
    if ((gFl.flags & FleetFlag.SCENARIO) || !(gFl.flags & FleetFlag.AT_SEA) || (gFl.flags & FleetFlag.IN_PORT)) return;
    for (let j = 9; j >= 0; j--) {                                              // 攻方扣对象的水手 (由第 10 个船位往前)
      const sv = fleetShipSlot(gFl, j);
      if ((sv.flags & ShipSlotFlag.STATE_MASK) !== ShipSlotFlag.ACTIVE) continue;
      const s = sv.durability;
      if (s > a) {
        sv.durability = s - a;
        break;
      }
      a -= s;
      sv.flags = sv.flags & ~ShipSlotFlag.ACTIVE;
      const q = faIdiv(gFl.cargoAmt, 5);
      gFl.cargoAmt = gFl.cargoAmt - q;
      fl.cargoAmt = fl.cargoAmt + faUmin(1000 - fl.cargoAmt, q);
      fl.cargoGood = gFl.cargoGood;
      const q2 = Math.trunc(gFl.funds / 5);
      gFl.funds = gFl.funds - q2;
      fl.funds = fl.funds + faUmin(60000 - fl.funds, q2);
    }
    this.strength(gFl);
    if (!(gFl.flags & FleetFlag.AT_SEA)) {
      this.release(gFl);
      home();
    }
    let c = b;
    for (let j = 9; j >= 0; j--) {                                              // 对象扣攻方
      const sv = fleetShipSlot(fl, j);
      if ((sv.flags & ShipSlotFlag.STATE_MASK) !== ShipSlotFlag.ACTIVE) continue;
      const s = sv.durability;
      if (s > c) {
        sv.durability = s - c;
        break;
      }
      c -= s;
      sv.flags = sv.flags & ~ShipSlotFlag.ACTIVE;
    }
    this.strength(fl);
    if (!(fl.flags & FleetFlag.AT_SEA)) this.release(fl);
    const bd = this.v.missionNation & 0xff;
    const tn = Math.trunc(pd.fleet / 10);                                        // 对象国籍 (提督已离开时 +2c = FF)
    let cbd = null;
    if (bd < 6) {
      cbd = m.country(bd);
      const d = this.rnd(2) + 2;
      const r = cbd.getRelations(tn);
      cbd.setRelations(tn, r - faUmin(r, d));
    }
    if (tn < 6) {
      const ct = m.country(tn);
      if (bd < 6) ct.setRelations(bd, cbd!.getRelations(tn));
      else {
        const d = this.rnd(2) + 2;
        const r = ct.getRelations(bd);
        ct.setRelations(bd, r - faUmin(r, d));
      }
    }
  },

  // 0fea:a22a = 1a0ca 下一个点
  nextPoint(fl: FleetView): { x: number; y: number } {
    const sea = this.sea;
    if ((fl.routeFlags & 0x4000) && this.sameDest(fl) && !sea.route(fl.ref)) {
      if (!(fl.flags & FleetFlag.SCENARIO)) this.goPort(0, fl.homePort, fl);
      return { x: fl.x, y: fl.y };
    }
    if (fl.routeFlags & 0x8000) return { x: fl.midX, y: fl.midY };
    if (fl.routeFlags & 0x2000) return { x: fl.destX, y: fl.destY };
    const n = fl.getRoutePts(fl.routeFlags & 7);
    return sea.nodePosition(n);
  },

  // 到了目的地: 任务 4 → random(10) = 0 时回母港; 5..8/10 → 换成对象位置; 其他 1a16d 进港
  atDest(fl: FleetView, fromDaily: boolean): void {
    const b = fl.mission;
    if (b === 4) {
      if (fromDaily && !this.rnd(10)) this.goPort(0, fl.homePort, fl);
      return;
    }
    if ((b >= 5 && b <= 8) || b === 10) this.followTarget(fl, true);
    else this.arrive(fl);
  },

  // 1a1e0 一天跳到 T (T 在区域内时停在区域边上的海面入口)
  jump(T: { x: number; y: number }, fl: FleetView): void {
    const sea = this.sea;
    const rg = sea.region & 0xffff;
    const left = faS16(Math.imul(((30 * (sea.item & 0xff)) & 0xffff) + rg % 30, 24));
    const top = faS16(Math.imul(Math.trunc(rg / 30), 24));
    const q = (a: number, b: number, c: number): number => Math.trunc(faS16(Math.imul(faS16(a), faS16(b))) / faS16(c));     // imul 后 cwd: 只取乘积的低 16 比特
    const land = (x: number, y: number): number => this.land(x & 0xffff, y & 0xffff);
    const tx = faS16(T.x);
    const ty = faS16(T.y);
    let si: number;
    let y2: number;
    if (sea.inRegion(T.x, T.y)) {
      let di = faS16(fl.x);
      y2 = faS16(fl.y);
      if (Math.abs(faS16(fl.x - T.x)) >= 0x438) di = faS16(tx > di ? di + 0x870 : di - 0x870);
      if (left > di) {
        y2 = faS16(y2 + q(ty - y2, left - di, tx - di));
        di = left;
        if (land(di, y2)) {
          y2 = top;
          while (faS16(top + 0x47) > y2 && land(di, y2)) y2 = faS16(y2 + 1);
        }
      } else if (!(faS16(left + 0x48) > di)) {
        y2 = faS16(y2 + q(ty - y2, left - di + 0x46, tx - di));
        di = faS16(left + 0x46);
        if (land(di, y2)) {
          y2 = top;
          while (faS16(top + 0x47) > y2 && land(di, y2)) y2 = faS16(y2 + 1);
        }
      }
      if (y2 < top) {
        di = faS16(di + q(tx - di, top - y2, ty - y2));
        y2 = top;
        if (!land(di, y2)) si = di;
        else {
          si = left;
          while (faS16(left + 0x47) > si && land(si, y2)) si = faS16(si + 1);
        }
      } else if (faS16(top + 0x48) > y2) {
        si = di;
      } else {
        di = faS16(di + q(tx - di, top - y2 + 0x46, ty - y2));
        y2 = faS16(top + 0x46);
        if (!land(di, y2)) si = di;
        else if (sea.navFixEnabled?.()) {
          si = left;
          while (faS16(left + 0x47) > si && land(si, y2)) si = faS16(si + 1);
        } else {
          si = left;
          while (faS16(left + 0x47) > y2 && land(si, y2)) si = faS16(si + 1);   // 原版这里比较的是 y, 不是 si
        }
      }
    } else {
      si = tx;
      y2 = ty;
    }
    fl.x = faImod(si + 0x870, 0x870);
    fl.y = faImod(y2 + 0x438, 0x438);
    if (this.sameDest(fl)) this.atDest(fl, true);
    if (this.sea.inRegion(fl.x, fl.y)) sea.route(fl.ref);
  },

  // 1a16d 进港 / 到达
  arrive(fl: FleetView): void {
    const m = this.m;
    const b = fl.mission;
    fl.flags = fl.flags | FleetFlag.IN_PORT | FleetFlag.ARRIVED;
    let pt: { x: number; y: number } | null = null;
    if (b <= 2 || b === 9) pt = m.port(fl.target);
    else if (b === 3) fl.flags = fl.flags & ~FleetFlag.IN_PORT;
    else if ((b >= 5 && b <= 8) || b === 10) pt = m.fleet(m.person(fl.target).fleet);
    if (pt) {
      fl.x = pt.x;
      fl.y = pt.y;
    }
    fl.stayDays = this.rnd(8) + 8;
    this.mission(fl);
  },

  // 1ac19 (调用前 [c2ea] = k)
  async daily(F: number | FleetView): Promise<void> {
    const m = this.m;
    const fl = this._fv(F);
    if (!(fl.flags & FleetFlag.AT_SEA)) return;
    if (m.globals.port === GameConst.EMPTY_SLOT && this.sea.inRegion(fl.x, fl.y)) {
      fl.routeFlags = fl.routeFlags | 0x8000;
      return;
    }
    if (fl.ref === this.heroFleet) return;
    this.retarget(fl);
    this.decide(fl);
    const di = this.cellTarget(fl);
    if (di !== GameConst.EMPTY_SLOT) {
      const tFl = m.fleet(m.person(di).fleet);
      if (!this.sea.inRegion(tFl.x, tFl.y)) await this.fight(di, fl);
      return;
    }
    if (fl.flags & FleetFlag.IN_PORT) {
      this.mission(fl);
      if (fl.flags & FleetFlag.IN_PORT) return;
    }
    if (this.sea.route(fl.ref)) this.jump(this.nextPoint(fl), fl);
  },
} satisfies ThisType<FleetAI>;

export type CombatMethods = typeof combatMethods;
