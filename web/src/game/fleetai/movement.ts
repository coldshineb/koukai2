// game/fleetai/movement.ts — FleetAI: 移动步进、海上时刻与卡住恢复
// 这组方法由 fleetai.ts 的 mixinMethods 挂到 FleetAI.prototype 上； 方法里的 this 即 FleetAI（ThisType）。
import type { FleetAI } from "../fleetai.ts";
import { FleetFlag, GameConst } from "../../model/flags.ts";
import type { FleetView } from "../../model/schema_views.ts";
import { WorldConst, getSeaEnv } from "../../model/world_helpers.ts";
import { DIR8_ANGLES, wrapDeltaX } from "../sea_physics.ts";
import { faS16, faS8, faImod, faSgn } from "./util.ts";

export const movementMethods = {

  // ================= 海上每个时刻 1afe8 =================
  // 1ae55 走一步 (没有海流): 挡住返回 1
  step(fl: FleetView, dir: number, speed: number): number {
    const sea = this.sea;
    const direction = sea.movementStep(dir);
    if (!direction) return 1;
    const { x: ex, y: ey } = direction;
    const sp = faS8(speed);
    const ax = (ex * sp) & 0xff;
    const ay = (ey * sp) & 0xff;
    const nx = (ax + fl.subX) & 0xff;
    const ny = (ay + fl.subY) & 0xff;
    let di = faImod(fl.x, 0x2d0);
    let y2 = faS16(fl.y);
    let b6 = 0;
    let b7 = 0;
    let out = 0;
    if (nx >= 0x3c) {
      if (faS8(ax) < 0) { di--; b6 = 0x3c; }
      else { di++; b6 = 0xc4; }
    }
    if (ny >= 0x3c) {
      if (faS8(ay) < 0) { y2--; b7 = 0x3c; }
      else { y2++; b7 = 0xc4; }
    }
    const bufOriginX = faS16(sea.bufOriginX);
    const bufOriginY = faS16(sea.bufOriginY);
    if (bufOriginX > di || !(faS16(bufOriginX + 0x48) > di)) {
      di = faS16(di + faSgn(faS8(ax)));
      y2 = faS16(fl.y);
      out = 1;
    }
    if (bufOriginY > y2 || !(faS16(bufOriginY + 0x48) > y2)) {
      di = faImod(fl.x, 0x2d0);
      y2 = faS16(y2 + faSgn(faS8(ay)));
      out = 1;
    }
    const nextWorldX = faImod(di + faS16(Math.imul(sea.item & 0xff, 0x2d0)) + 0x870, 0x870);
    const nextWorldY = faImod(y2 + 0x438, 0x438);
    if (out && sea.navFixEnabled?.() && sea.safeWorldLandAt?.(nextWorldX, nextWorldY)) return 1;
    if (!out && this.land(di & 0xffff, y2 & 0xffff)) {
      if (this.land((fl.x + ex) & 0xffff, (fl.y + ey) & 0xffff)) return 1;
      fl.subX = nx;
      fl.subY = ny;
      if (b6) fl.subX = faS8(ax) > 0 ? 0x3b : 0;
      if (b7) fl.subY = faS8(ay) > 0 ? 0x3b : 0;
      return 0;
    }
    fl.x = faImod(di + faS16(Math.imul(sea.item & 0xff, 0x2d0)) + 0x870, 0x870);
    fl.y = faImod(y2 + 0x438, 0x438);
    fl.subX = nx + b6;
    fl.subY = ny + b7;
    return 0;
  },

  // 1afe8 每支舰队 (先查鼠标右键); 循环以全域 [c2ea] 判断结束 (舰队指针另外递增): 途中开战 → 回到海上 851f → 6aae 把 [c2ea] 设成 0x46 → 这一轮剩下的舰队不处理
  async seaTick(): Promise<void> {
    this.tickGraceCounters();
    const m = this.m;
    const sea = this.sea;
    const sys = this.c.sys!;
    const palette = this.c.palette!;
    const { windDir: wDir, windStr: wStr, curDir: cDir, curStr: cStr } = getSeaEnv(m);
    const navFix = Boolean(sea.navFixEnabled?.());
    let k = 0;
    for (this.v.curFleet = 0; !palette.ending && this.v.curFleet < 70; k++, this.v.curFleet = (this.v.curFleet + 1) & 0xff) {
      if (sys.mouseEvent() === 0x82) sea.seaPaused = true;
      const fl = m.fleet(k);
      if (fl.ref === this.heroFleet || !(fl.flags & FleetFlag.AT_SEA)) continue;
      if (this.c.noFleets) continue;                                          // 测试: 原版 1b048 改成不处理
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
      if (m.globals.port !== GameConst.EMPTY_SLOT || !this.sea.inRegion(fl.x, fl.y)) {
        fl.routeFlags = fl.routeFlags & 0x7fff;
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
      let d = sea.autoSteer(fl) & 0xff;                                       // 2e09:3321 = 313b1 (失败 = FF)
      if (d === 8) {
        fl.flags = fl.flags | FleetFlag.ARRIVED;
        sea.physics?.clearNpc?.(fl.ref);
        continue;
      }
      if (navFix && d === 0xff) {
        fl.routeFlags = (fl.routeFlags & 0x100) | 0x4000;
        sea.route(fl.ref);
        d = sea.autoSteer(fl) & 0xff;
        if (d === 8) {
          fl.flags = fl.flags | FleetFlag.ARRIVED;
          sea.physics?.clearNpc?.(fl.ref);
          continue;
        }
        if (d === 0xff) d = Math.max(0, sea.bfsNextStepDir(fl));
      }
      fl.dir = d;
      const v = sea.fleetSpeed(fl, wDir, wStr, cStr, cDir) & 0xff;          // 1acbf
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
              fl.routeFlags = (fl.routeFlags & 0x100) | 0x4000;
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

  // 6aae 区域改变时: 区域内、出航中、非 bit5 的他舰队 — 在陆地上 → 1a0ca (结果不用); 中途点在区域内且是陆地 → 重新搜索路线
  regionChange(): void {
    const m = this.m;
    for (let k = 0; k < 70; k++) {
      this.v.curFleet = k;
      const fl = m.fleet(k);
      if (!(fl.flags & FleetFlag.AT_SEA) || !this.sea.inRegion(fl.x, fl.y) || (fl.flags & FleetFlag.ARRIVED) || fl.ref === this.heroFleet) continue;
      if (this.land(fl.x, fl.y)) this.nextPoint(fl);
      if (this.inRegionMid(fl) && this.land(fl.midX, fl.midY)) {
        fl.routeFlags = (fl.routeFlags & 0x100) | 0x4000;
      }
    }
    this.v.curFleet = 70;
  },
} satisfies ThisType<FleetAI>;

export type MovementMethods = typeof movementMethods;
