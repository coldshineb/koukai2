// game/fleetai/control.ts — FleetAI: 舰队状态、任务倒计时与港口进出
// 这组方法由 fleetai.ts 的 mixinMethods 挂到 FleetAI.prototype 上； 方法里的 this 即 FleetAI（ThisType）。
import type { FleetAI } from "../fleetai.ts";
import { GOODS_CATEGORY_ENDS } from "../../data/fleet_tables.ts";
import { FleetFlag, GameConst, ShipSlotFlag } from "../../model/flags.ts";
import type { FleetView, ShipSlotView } from "../../model/schema_views.ts";
import { WorldConst, fleetByRef, fleetShipSlot, isComposedPortrait, shipSlotByRef } from "../../model/world_helpers.ts";
import { faS16, faIdiv, faSpot12 } from "./util.ts";

export const controlMethods = {

  sendFleetHome(fl: FleetView | null | undefined): void {
    if (!fl) return;
    if (fl.homePort < WorldConst.TOTAL_PORTS) return this.goPort(0, fl.homePort, fl);
    return this.idle(fl);
  },

  grantEscapeGrace(flOrAddr: number | FleetView | null | undefined, fleetTicks = 72, globalTicks = 18): void {
    if (!this.fixPirateChaseEnabled) return;
    const v = this.v;
    v.heroAmbushGrace = Math.max(v.heroAmbushGrace || 0, globalTicks);
    if (flOrAddr !== undefined && flOrAddr !== null) {
      const fl = this._fv(flOrAddr);
      const map = (v.fleetCooldowns ??= new Map());
      map.set(fl.ref, Math.max(map.get(fl.ref) || 0, fleetTicks));
    }
  },

  tickGraceCounters(): void {
    const v = this.v;
    if (v.heroAmbushGrace && v.heroAmbushGrace > 0) v.heroAmbushGrace--;
    const map = v.fleetCooldowns;
    if (map && map.size > 0) {
      for (const [addr, left] of map.entries()) {
        if (left <= 1) map.delete(addr);
        else map.set(addr, left - 1);
      }
    }
  },

  hasHeroEncounterCooldown(fl: FleetView): boolean {
    if (!this.fixPirateChaseEnabled || (fl.flags & FleetFlag.SCENARIO)) return false;
    if (this.isHeroDocked()) return true;
    const v = this.v;
    if ((v.heroAmbushGrace || 0) > 0) return true;
    return (v.fleetCooldowns?.get(fl.ref) || 0) > 0;
  },

  onPortDepart(): void {
    if (!this.fixPirateChaseEnabled) return;
    const m = this.m;
    const heroFl = fleetByRef(m, this.heroFleet);
    const hx = faS16(heroFl.x);
    const hy = faS16(heroFl.y);
    this.v.heroAmbushGrace = Math.max(this.v.heroAmbushGrace || 0, 24);
    for (let k = 0; k < 70; k++) {
      const fl = m.fleet(k);
      if (fl.ref === this.heroFleet || !(fl.flags & FleetFlag.AT_SEA)) continue;
      if (fl.flags & FleetFlag.SCENARIO) continue;
      const fx = faS16(fl.x);
      const fy = faS16(fl.y);
      const dx = ((((fx - hx) % 2160) + 3240) % 2160) - 1080;
      const dy = fy - hy;
      const nearHarbor = !(fl.flags & FleetFlag.IN_PORT) && Math.abs(dx) <= 6 && Math.abs(dy) <= 6;
      const targetingHero = fl.target === this.hero && fl.mission >= 4 && fl.mission <= 8;
      if (targetingHero || nearHarbor) {
        this.grantEscapeGrace(fl, 72, 24);
        if (!(fl.flags & FleetFlag.IN_PORT)) this.sendFleetHome(fl);
        else if (targetingHero) this.idle(fl);
      }
    }
  },

  present(S: number | ShipSlotView): boolean {
    const sv = typeof S === "number" ? shipSlotByRef(this.m, S) : S;
    return (sv.flags & ShipSlotFlag.STATE_MASK) === ShipSlotFlag.ACTIVE;
  },

  inRegion(F: number | FleetView): boolean { const fl = this._fv(F); return Boolean(this.sea.inRegion(fl.x, fl.y)); },

  inRegionMid(fl: FleetView): boolean { return Boolean(this.sea.inRegion(fl.midX, fl.midY)); },

  sameXY(a: { x: number; y: number }, b: { x: number; y: number }): number { return a.x === b.x && a.y === b.y ? 1 : 0; },

  sameDest(fl: FleetView): number { return fl.destX === fl.x && fl.destY === fl.y ? 1 : 0; },

  land(x: number, y: number): number { return this.sea.landAt(x, y); },
                             // 2e09:32cc = 3135c
  goodsCat(g: number): number {
    const L = GOODS_CATEGORY_ENDS;
    for (let i = 0; i < 10; i++) if (L[i] > (g & 0xff)) return i;
    return 0;
  },
   // 1fd9:468e = 2441e

  // 0fea:83f9 = 18299 战力: +28 = (Σ 在的船 +2 + 4) / 5; 总和 0 → +29 &= FE
  strength(F: number | FleetView): void {
    const fl = this._fv(F);
    let s = 0;
    for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
      const sv = fleetShipSlot(fl, i);
      if ((sv.flags & ShipSlotFlag.STATE_MASK) === ShipSlotFlag.ACTIVE) s += sv.durability;
    }
    fl.strength = faIdiv(s + 4, 5) & 0xff;
    if (!s) fl.flags = fl.flags & ~FleetFlag.AT_SEA;
  },

  // 1a75a 舰队解散: 提督离开 (具名人物 9/10 概率到港 random(42), 其他记录释放)
  release(fl: FleetView): void {
    fl.flags = fl.flags & ~FleetFlag.AT_SEA;
    const pv = this.m.person(fl.admiral);
    pv.role = 0;
    pv.fleet = GameConst.EMPTY_SLOT;
    if (!isComposedPortrait(pv) && this.rnd(10)) pv.stayPort = this.rnd(0x2a);
    else {
      pv.stayPort = GameConst.EMPTY_SLOT;
      pv.face = pv.face & 0xdf;
    }
    fl.admiral = GameConst.EMPTY_SLOT;
  },

  // 3384e 同组在海上 (非 +29 bit4) 的舰队够多: 商船 (k%10 = 1..4) ≥ 2 支、0 / 5..6 组 (5, 6 号) ≥ 1、7..9 组 ≥ 1
  groupBusy(): number {
    const m = this.m;
    const k = this.v.curFleet & 0xff;
    const sub = k % 10;
    const base = k - sub;
    const cnt = (a: number, b: number): number => {
      let n = 0;
      for (let j = a; j < b; j++) if (!(m.fleet(base + j).flags & FleetFlag.IN_PORT)) n++;
      return n;
    };
    if (sub >= 1 && sub < 5) return cnt(1, 5) >= 2 ? 1 : 0;
    if (sub < 7) return cnt(5, 7) ? 1 : 0;
    return cnt(7, 10) ? 1 : 0;
  },

  idle(fl: FleetView): void { fl.mission = 0; fl.target = fl.homePort; fl.stayDays = 5; },
   // 33962

  // 1fd9:3feb = 23d7b 舰队周围第 i 个位置在区域内且不是陆地 → 该位置
  seaSpot(i: number, fl: FleetView): { x: number; y: number } | null {
    const x = (fl.x + faSpot12[2 * i]) & 0xffff;
    const y = (fl.y + faSpot12[2 * i + 1]) & 0xffff;
    return this.sea.inRegion(x, y) && !this.land(x, y) ? { x, y } : null;
  },

  // 在港且在区域内 → 位置换成附近的海面 (都不行返回 0)
  leavePort(fl: FleetView): number {
    if (!(fl.flags & FleetFlag.IN_PORT) || !this.sea.inRegion(fl.x, fl.y)) return 1;
    for (let i = 0; i < 12; i++) {
      const W = this.seaSpot(i, fl);
      if (W) {
        fl.x = W.x;
        fl.y = W.y;
        return 1;
      }
    }
    return 0;
  },

  // 2e09:5891 = 33921 去港 (a = 任务, FF = 不改)
  goPort(a: number, portId: number, F: number | FleetView): void {
    const fl = this._fv(F);
    const port = this.m.port(portId);
    if (!(a & 0xffff)) {
      fl.destX = port.x;
      fl.destY = port.y;
    }
    if (!(fl.flags & FleetFlag.SCENARIO) && this.groupBusy() && (a & 0xffff)) return this.idle(fl);
    if (!this.leavePort(fl)) return this.idle(fl);
    if ((a & 0xff) !== GameConst.EMPTY_SLOT) fl.mission = a;
    fl.target = portId;
    fl.destX = port.x;
    fl.destY = port.y;
    fl.routeFlags = 0x4000;
    fl.flags = fl.flags & ~(FleetFlag.IN_PORT | FleetFlag.ARRIVED);
  },

  // 2e09:5959 = 339e9 追踪舰队 t
  chaseFleet(a: number, t: number, fl: FleetView): void {
    const targetFl = this.m.fleet(t);
    if (this.fixPirateChaseEnabled && !(fl.flags & FleetFlag.SCENARIO) && targetFl.admiral === this.hero && this.isHeroDocked()) {
      return this.sendFleetHome(fl);
    }
    if (!(fl.flags & FleetFlag.SCENARIO) && this.groupBusy()) return this.idle(fl);
    if (!(targetFl.flags & FleetFlag.AT_SEA)) return this.goPort(0, fl.homePort, fl);
    if (!this.leavePort(fl)) return this.idle(fl);
    if ((a & 0xff) !== GameConst.EMPTY_SLOT) fl.mission = a;
    fl.target = targetFl.admiral;
    fl.destX = targetFl.x;
    fl.destY = targetFl.y;
    fl.routeFlags = 0x4000;
    fl.flags = fl.flags & ~(FleetFlag.IN_PORT | FleetFlag.ARRIVED);
  },

  // 33aaf 剧本 D1: 依任务恢复目的地
  resume(F: number | FleetView): void {
    const m = this.m;
    const fl = this._fv(F);
    const b = fl.mission;
    if (b <= 3 || b === 9) return this.goPort(GameConst.EMPTY_SLOT, fl.target, fl);
    if (b === 4) {
      if (this.heroRank) this.chaseFleet(GameConst.EMPTY_SLOT, m.heroPerson().fleet, fl);
      return;
    }
    this.chaseFleet(GameConst.EMPTY_SLOT, m.person(fl.target).fleet, fl);
  },

  // 对象人物的舰队位置 → 目的地 (+0c = 区域内 ? 0x6000 : 0x4000)
  followTarget(fl: FleetView, clear: boolean): void {
    const m = this.m;
    const gFl = m.fleet(m.person(fl.target).fleet);
    fl.destX = gFl.x;
    fl.destY = gFl.y;
    fl.routeFlags = this.sea.inRegion(fl.x, fl.y) ? 0x6000 : 0x4000;
    if (clear) fl.flags = fl.flags & ~(FleetFlag.IN_PORT | FleetFlag.ARRIVED);
  },

  // ================= 任务 3407f (DS:b8ae) =================
  mission(fl: FleetView): void {
    const b = fl.mission;
    this.v.missionFleet = fl.ref;
    if (b < 3 || b === 9) {
      this.v.missionNation = Math.trunc((this.v.curFleet & 0xff) / 10);
      if (b === 0) this.m0();
      else if (b === 1) this.m1();
      else if (b === 2) this.m2();     // 3..10 = 空函数
    }
  },

  countdown(): number {
    const fl = fleetByRef(this.m, this.v.missionFleet);
    if (fl.stayDays) fl.stayDays = fl.stayDays - 1;
    return fl.stayDays;
  },
} satisfies ThisType<FleetAI>;

export type ControlMethods = typeof controlMethods;
