// game/fleetai/movement.ts — FleetAI: 海上时刻与卡住恢复
// 这组方法由 fleetai.ts 的 mixinMethods 挂到 FleetAI.prototype 上； 方法里的 this 即 FleetAI（ThisType）。
import type { FleetAI } from "../fleetai.ts";
import { FleetFlag, GameConst, RouteFlag } from "../../model/flags.ts";
import { MouseCode } from "../../platform/keys.ts";
import { WorldConst, getSeaEnv } from "../../model/world_helpers.ts";
import { DIR8_ANGLES, wrapDeltaX } from "../sea_physics.ts";

export const movementMethods = {

  // 海上每个时刻
  // 每支舰队 (先查鼠标右键); 循环以全域 判断结束 (舰队指针另外递增): 途中开战 → 回到海上 → 把 设成 0x46 → 这一轮剩下的舰队不处理
  async seaTick(): Promise<void> {
    this.tickGraceCounters();
    const m = this.m;
    const sea = this.sea;
    const sys = this.c.sys!;
    const palette = this.c.palette!;
    const { windDir: wDir, windStr: wStr, curDir: cDir, curStr: cStr } = getSeaEnv(m);
    const navFix = Boolean(sea.navFixEnabled?.());
    let k = 0;
    for (this.v.curFleet = 0; !palette.ending && this.v.curFleet < 70; k++, this.v.curFleet = this.v.curFleet + 1) {
      if (sys.mouseEvent() === MouseCode.RIGHT) sea.seaPaused = true;
      const fl = m.fleet(k);
      if (fl.ref === this.heroFleet || !(fl.flags & FleetFlag.AT_SEA)) continue;
      if (this.c.noFleets) continue;                                          // 测试: 原版 改成不处理
      if (fl.flags & FleetFlag.IN_PORT) {
        if (this.c.rt!.time === 0) this.mission(fl);
        if (fl.flags & FleetFlag.IN_PORT) {
          sea.physics?.clearNpc?.(fl.ref);
          continue;
        }
      }
      if (this.land(fl.x, fl.y)) {
        sea.physics?.clearNpc?.(fl.ref);
        continue;
      }
      if (m.globals.port !== null || !this.sea.inRegion(fl.x, fl.y)) {
        fl.routeFlags = fl.routeFlags & ~RouteFlag.TO_MIDPOINT;
        sea.physics?.clearNpc?.(fl.ref);
        continue;
      }
      const t = this.contact(fl);
      if (t !== GameConst.EMPTY_SLOT) {
        await this.fight(t, fl);
        continue;
      }
      if (navFix && (fl.mission <= 2 || fl.mission === 9) && fl.target < WorldConst.TOTAL_PORTS) {
        if (this.sameDest(fl) || sea.isAtTargetDockRing(fl, fl.target)) {
          this.atDest(fl, false);
          sea.physics?.clearNpc?.(fl.ref);
          continue;
        }
      } else if (this.sameDest(fl) && fl.mission !== 4) {
        this.atDest(fl, false);
      }
      let d = sea.autoSteer(fl);                                              // (失败 = FF)
      if (d === 8) {
        fl.flags = fl.flags | FleetFlag.ARRIVED;
        sea.physics?.clearNpc?.(fl.ref);
        continue;
      }
      if (navFix && d === 0xff) {
        fl.routeFlags = (fl.routeFlags & RouteFlag.KEEP) | RouteFlag.NEEDS_ROUTE;
        sea.route(fl.ref);
        d = sea.autoSteer(fl);
        if (d === 8) {
          fl.flags = fl.flags | FleetFlag.ARRIVED;
          sea.physics?.clearNpc?.(fl.ref);
          continue;
        }
        if (d === 0xff) d = Math.max(0, sea.bfsNextStepDir(fl));
      }
      fl.dir = d;
      const v = sea.fleetSpeed(fl, wDir, wStr, cStr, cDir);
      {
        const isLand = (tx: number, ty: number): boolean => sea.isSeaTileLand(tx, ty);
        const body = sea.physics.ensureBody(fl, isLand);
        const targetRad = sea.computeContinuousRouteHeading(fl, body.wx, body.wy) ?? DIR8_ANGLES[d & 7];
        sea.physics.setNpcDrive(fl, targetRad, v, isLand);
        if (navFix && v > 0) {
          const moved = Math.hypot(wrapDeltaX(body.stallAnchorX, body.wx), body.wy - body.stallAnchorY);
          if (moved >= 0.3) {
            body.stallAnchorX = body.wx;
            body.stallAnchorY = body.wy;
            body.stallTicks = 0;
          } else {
            body.stallTicks++;
            if (body.stallTicks >= 10) {
              fl.routeFlags = (fl.routeFlags & RouteFlag.KEEP) | RouteFlag.NEEDS_ROUTE;
              sea.route(fl.ref);
              body.stallAnchorX = body.wx;
              body.stallAnchorY = body.wy;
              body.stallTicks = 0;
            }
          }
        }
      }
    }
  },

  // 区域改变时: 区域内、出航中、非 bit5 的他舰队 — 在陆地上 → 不处理; 中途点在区域内且是陆地 → 重新搜索路线
  regionChange(): void {
    const m = this.m;
    for (let k = 0; k < 70; k++) {
      this.v.curFleet = k;
      const fl = m.fleet(k);
      if (!(fl.flags & FleetFlag.AT_SEA) || !this.sea.inRegion(fl.x, fl.y) || (fl.flags & FleetFlag.ARRIVED) || fl.ref === this.heroFleet) continue;
      if (this.land(fl.x, fl.y)) this.nextPoint(fl);
      if (this.inRegionMid(fl) && this.land(fl.midX, fl.midY)) {
        fl.routeFlags = (fl.routeFlags & RouteFlag.KEEP) | RouteFlag.NEEDS_ROUTE;
      }
    }
    this.v.curFleet = 70;
  },
} satisfies ThisType<FleetAI>;

export type MovementMethods = typeof movementMethods;
