// game/fleetai/combat.ts — FleetAI: 遭遇战、到达与每日处理
// 这组方法由 fleetai.ts 的 mixinMethods 挂到 FleetAI.prototype 上； 方法里的 this 即 FleetAI（ThisType）。
import type { FleetAI } from "../fleetai.ts";
import { FleetFlag, GameConst, ShipSlotFlag, RouteFlag } from "../../model/flags.ts";
import type { FleetView } from "../../model/schema_views.ts";
import { fleetShipSlot } from "../../model/world_helpers.ts";
import { SEA_WORLD_W, SEA_WORLD_H, SEA_BUF_INNER } from "../../data/sea_map.ts";

export const combatMethods = {

  // 交战 (只在时刻 0x12..0x35)
  async fight(target: number, fl: FleetView): Promise<void> {
    const m = this.m;
    const gFl = this.targetFleet(target);
    if (!gFl || gFl.id === fl.id) return this.sendFleetHome(fl);
    const pd = m.person(target);
    let a = Math.trunc(fl.strength / 10);
    const b = Math.trunc(gFl.strength / 10);
    const t = this.c.rt!.time;
    if (t < 18 || t >= 54) return;
    const home = (): void => this.sendFleetHome(fl);
    if (this.sea.inRegion(fl.x, fl.y)) {
      if (target === this.hero) {
        if (this.hasHeroEncounterCooldown(fl)) return;
        if (!(fl.flags & FleetFlag.SCENARIO) && !this.heroRank) return home();
        await this.sea.navalBattle(fl.admiral!, target, null, null);
        if (this.fixPirateChaseEnabled && (fl.flags & FleetFlag.AT_SEA) && !(fl.flags & FleetFlag.SCENARIO)) {
          this.grantEscapeGrace(fl, 72, 18);
          return home();
        }
        if (!(fl.flags & FleetFlag.AT_SEA) || (fl.flags & FleetFlag.SCENARIO) || fl.mission === 7 || this.rnd(3)) return;
        return home();
      }
    } else {
      if (target === this.hero) return;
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
      const q = Math.trunc(gFl.cargoAmt / 5);
      gFl.cargoAmt = gFl.cargoAmt - q;
      fl.cargoAmt = fl.cargoAmt + Math.min(1000 - fl.cargoAmt, q);
      fl.cargoGood = gFl.cargoGood;
      const q2 = Math.trunc(gFl.funds / 5);
      gFl.funds = gFl.funds - q2;
      fl.funds = fl.funds + Math.min(60000 - fl.funds, q2);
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
    // 任务上下文可能属于上一支舰队，战败提督也可能已离队。舰队编号始终保留所属国家。
    const bd = Math.trunc(fl.id / 10);
    const tn = Math.trunc(gFl.id / 10);
    let cbd = null;
    if (bd < 6) {
      cbd = m.country(bd);
      const d = this.rnd(2) + 2;
      const r = cbd.getRelations(tn);
      cbd.setRelations(tn, r - Math.min(r, d));
    }
    if (tn < 6) {
      const ct = m.country(tn);
      if (bd < 6) ct.setRelations(bd, cbd!.getRelations(tn));
      else {
        const d = this.rnd(2) + 2;
        const r = ct.getRelations(bd);
        ct.setRelations(bd, r - Math.min(r, d));
      }
    }
  },

  // 下一个点
  nextPoint(fl: FleetView): { x: number; y: number } {
    const sea = this.sea;
    if ((fl.routeFlags & RouteFlag.NEEDS_ROUTE) && this.sameDest(fl) && !sea.route(fl.ref)) {
      if (!(fl.flags & FleetFlag.SCENARIO)) this.goPort(0, fl.homePort, fl);
      return { x: fl.x, y: fl.y };
    }
    if (fl.routeFlags & RouteFlag.TO_MIDPOINT) return { x: fl.midX, y: fl.midY };
    if (fl.routeFlags & RouteFlag.TO_DESTINATION) return { x: fl.destX, y: fl.destY };
    const n = fl.getRoutePts(fl.routeFlags & RouteFlag.NODE_MASK);
    return sea.nodePosition(n);
  },

  // 到了目的地: 任务 4 → random(10) = 0 时回母港; 5..8/10 → 换成对象位置; 其他 进港
  atDest(fl: FleetView, fromDaily: boolean): void {
    const b = fl.mission;
    if (b === 4) {
      if (fromDaily && !this.rnd(10)) this.goPort(0, fl.homePort, fl);
      return;
    }
    if ((b >= 5 && b <= 8) || b === 10) this.followTarget(fl, true);
    else this.arrive(fl);
  },

  // 一天跳到 T (T 在区域内时停在区域边上的海面入口)
  jump(T: { x: number; y: number }, fl: FleetView): void {
    const sea = this.sea;
    const rg = sea.region;
    const left = ((30 * sea.item) + rg % 30) * 24;
    const top = Math.trunc(rg / 30) * 24;
    const q = (a: number, b: number, c: number): number => Math.trunc((a * b) / c);
    const land = (x: number, y: number): number => this.land(x, y);
    const tx = T.x;
    const ty = T.y;
    let newX: number;
    let y2: number;
    if (sea.inRegion(T.x, T.y)) {
      let curX = fl.x;
      y2 = fl.y;
      if (Math.abs(fl.x - T.x) >= SEA_WORLD_W / 2) curX = tx > curX ? curX + SEA_WORLD_W : curX - SEA_WORLD_W;
      if (left > curX) {
        y2 = y2 + q(ty - y2, left - curX, tx - curX);
        curX = left;
        if (land(curX, y2)) {
          y2 = top;
          while ((top + SEA_BUF_INNER - 1) > y2 && land(curX, y2)) y2 = y2 + 1;
        }
      } else if (!((left + SEA_BUF_INNER) > curX)) {
        y2 = y2 + q(ty - y2, left - curX + SEA_BUF_INNER - 2, tx - curX);
        curX = left + SEA_BUF_INNER - 2;
        if (land(curX, y2)) {
          y2 = top;
          while ((top + SEA_BUF_INNER - 1) > y2 && land(curX, y2)) y2 = y2 + 1;
        }
      }
      if (y2 < top) {
        curX = curX + q(tx - curX, top - y2, ty - y2);
        y2 = top;
        if (!land(curX, y2)) newX = curX;
        else {
          newX = left;
          while ((left + SEA_BUF_INNER - 1) > newX && land(newX, y2)) newX = newX + 1;
        }
      } else if ((top + SEA_BUF_INNER) > y2) {
        newX = curX;
      } else {
        curX = curX + q(tx - curX, top - y2 + SEA_BUF_INNER - 2, ty - y2);
        y2 = top + SEA_BUF_INNER - 2;
        if (!land(curX, y2)) newX = curX;
        else if (sea.navFixEnabled?.()) {
          newX = left;
          while ((left + SEA_BUF_INNER - 1) > newX && land(newX, y2)) newX = newX + 1;
        } else {
          newX = left;
          while ((left + SEA_BUF_INNER - 1) > y2 && land(newX, y2)) newX = newX + 1;   // 原版这里比较的是 y, 不是 si
        }
      }
    } else {
      newX = tx;
      y2 = ty;
    }
    fl.x = (newX + SEA_WORLD_W) % SEA_WORLD_W;
    fl.y = (y2 + SEA_WORLD_H) % SEA_WORLD_H;
    if (this.sameDest(fl)) this.atDest(fl, true);
    if (this.sea.inRegion(fl.x, fl.y)) sea.route(fl.ref);
  },

  // 进港 / 到达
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

  async daily(F: number | FleetView): Promise<void> {
    const m = this.m;
    const fl = this._fv(F);
    if (!(fl.flags & FleetFlag.AT_SEA)) return;
    if (m.globals.port === null && this.sea.inRegion(fl.x, fl.y)) {
      fl.routeFlags = fl.routeFlags | RouteFlag.TO_MIDPOINT;
      return;
    }
    if (fl.ref === this.heroFleet) return;
    this.retarget(fl);
    this.decide(fl);
    const target = this.cellTarget(fl);
    if (target !== GameConst.EMPTY_SLOT) {
      const tFl = m.fleet(m.person(target).fleet);
      if (!this.sea.inRegion(tFl.x, tFl.y)) await this.fight(target, fl);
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
