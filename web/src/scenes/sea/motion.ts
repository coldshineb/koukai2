// scenes/sea/motion.ts — SeaScene: 舰队坐标、步进插值、连续物理与转向
// 这组方法由 sea.ts 的 mixinMethods 挂到 SeaScene.prototype 上； 方法里的 this 即 SeaScene（ThisType）。
import type { SeaScene } from "../sea.ts";
import { FleetFlag, GameConst } from "../../model/flags.ts";
import type { FleetView } from "../../model/schema_views.ts";
import { TICK_MS } from "../../platform/sys.ts";
import { HERO_TURN_RATE_RAD, NPC_TURN_RATE_RAD, angleToDir8, interpSpeedForAngle, normalizeAngle, wrapDeltaX } from "../../game/sea_physics.ts";
import { WorldConst, fleetByRef, getFleetRouteExtra, heroFleet } from "../../model/world_helpers.ts";
import { seaS16, seaS8, seaNowMs } from "./util.ts";
import type { SeaInterpState } from "./types.ts";

export const motionMethods = {

  _rawFleetCoord(fl: FleetView): [number, number] {
    const rawSubX = Math.max(-0.99, Math.min(0.99, seaS8(fl.subX) / 60));
    const rawSubY = Math.max(-0.99, Math.min(0.99, seaS8(fl.subY) / 60));
    const bx = ((seaS16(this.wx(fl.ref)) % 0x870) + 0x870) % 0x870;
    const by = Math.max(0, Math.min(0x438 - 1, seaS16(this.wy(fl.ref))));
    const wx = (((bx + rawSubX) % 0x870) + 0x870) % 0x870;
    const wy = Math.max(0, Math.min(0x438 - 1, by + rawSubY));
    return [wx, wy];
  },

  _exactFleetCoord(fl: FleetView): [number, number] {
    const rawSubX = Math.max(-0.99, Math.min(0.99, seaS8(fl.subX) / 60));
    const rawSubY = Math.max(-0.99, Math.min(0.99, seaS8(fl.subY) / 60));
    const bx = ((seaS16(this.wx(fl.ref)) % 0x870) + 0x870) % 0x870;
    const by = Math.max(0, Math.min(0x438 - 1, seaS16(this.wy(fl.ref))));
    let subX = rawSubX;
    let subY = rawSubY;
    const isLand = (gx: number, gy: number): boolean => {
      if (gy < 0 || gy >= 0x438) return true;
      const wx = ((gx % 0x870) + 0x870) % 0x870;
      const item = Math.trunc(wx / 0x2d0);
      const lx = (wx % 0x2d0) - this.bufOriginX;
      const ly = gy - this.bufOriginY;
      if (item === (this.item & 0xff) && lx >= 0 && lx < 0x60 && ly >= 0 && ly < 0x60) {
        return (this.mapBuf[ly * 0x60 + lx] ?? 0) >= 0x34;
      }
      return this._worldCellTileLand(wx, gy) !== 0;
    };
    if (subX > 0 && (isLand(bx + 2, by) || isLand(bx + 2, by + 1))) subX = 0;
    else if (subX < 0 && (isLand(bx - 1, by) || isLand(bx - 1, by + 1))) subX = 0;
    if (subY > 0 && (isLand(bx, by + 2) || isLand(bx + 1, by + 2))) subY = 0;
    else if (subY < 0 && (isLand(bx, by - 1) || isLand(bx + 1, by - 1))) subY = 0;
    if (subX !== 0 && subY !== 0) {
      const diagX = subX > 0 ? bx + 2 : bx - 1;
      const diagY = subY > 0 ? by + 2 : by - 1;
      if (isLand(diagX, diagY)) {
        if (Math.abs(subX) >= Math.abs(subY)) subY = 0;
        else subX = 0;
      }
    }
    const wx = (((bx + subX) % 0x870) + 0x870) % 0x870;
    const wy = Math.max(0, Math.min(0x438 - 1, by + subY));
    return [wx, wy];
  },

  _snapshotFleets(
    targetMap: Map<number, [number, number]>,
    rawMap?: Map<number, [number, number]>,
  ): void {
    targetMap.clear();
    rawMap?.clear();
    const m = this.m;
    const heroFl = fleetByRef(m, this.fleet);
    targetMap.set(this.fleet, this._exactFleetCoord(heroFl));
    rawMap?.set(this.fleet, this._rawFleetCoord(heroFl));
    for (let k = 0; k < WorldConst.TOTAL_FLEETS; k++) {
      const fl = m.fleet(k);
      if (fl.ref === this.fleet) continue;
      if ((fl.flags & FleetFlag.IN_PORT) || !(fl.flags & FleetFlag.AT_SEA)) continue;
      targetMap.set(fl.ref, this._exactFleetCoord(fl));
      rawMap?.set(fl.ref, this._rawFleetCoord(fl));
    }
  },

  _seaClockNow(): number {
    const sys = this.c?.sys;
    return sys?._frameDriverActive && typeof sys.lastFrameMs === "number" ? sys.lastFrameMs : seaNowMs();
  },

  _ensureSeaInterp(): SeaInterpState {
    if (!this._seaInterp) this.resetSeaInterp();
    return this._seaInterp!;
  },

  /** 计算海上单逻辑步基准时长（ms）：现代模式已弃用存档内 seaSpeed，固定采用原版 0 对应基准节奏并统一由 sys.timeScale 控制倍速 */
  calcSeaStepMs(): number {
    const DEFAULT_SEA_STEP_MS = TICK_MS * 2;
    return DEFAULT_SEA_STEP_MS;
  },

  resetSeaInterp(): void {
    this.physics.clear();
    if (this.port === 0xff) {
      this.physics.ensureBody(heroFleet(this.m), (tx, ty) => this.isSeaTileLand(tx, ty));
    }
    const now = this._seaClockNow();
    const stepMs = this.calcSeaStepMs();
    const prev = new Map<number, [number, number]>();
    const curr = new Map<number, [number, number]>();
    const pendingPrev = new Map<number, [number, number]>();
    const rawPrev = new Map<number, [number, number]>();
    const rawCurr = new Map<number, [number, number]>();
    const rawPendingPrev = new Map<number, [number, number]>();
    this._snapshotFleets(prev, rawPrev);
    for (const [addr, pos] of prev) curr.set(addr, [pos[0], pos[1]]);
    for (const [addr, pos] of rawPrev) rawCurr.set(addr, [pos[0], pos[1]]);
    this._seaInterp = {
      accumMs: 0,
      lastWallMs: now,
      stepMs,
      prev,
      curr,
      pendingPrev,
      rawPrev,
      rawCurr,
      rawPendingPrev,
      seq: 0,
      stepStartMs: now,
      steerSnapHero: null,
      rawSteerSnapHero: null,
    };
    this._seaSubStepsThisFrame = 0;
  },

  beginSeaStepSnapshot(): void {
    const st = this._ensureSeaInterp();
    st.stepStartMs = seaNowMs();
    st.pendingPrev ??= new Map();
    st.rawPendingPrev ??= new Map();
    this._snapshotFleets(st.pendingPrev, st.rawPendingPrev);
    if (st.steerSnapHero) {
      st.pendingPrev.set(this.fleet, st.steerSnapHero);
      st.steerSnapHero = null;
    }
    if (st.rawSteerSnapHero) {
      st.rawPendingPrev.set(this.fleet, st.rawSteerSnapHero);
      st.rawSteerSnapHero = null;
    }
  },

  commitSeaStepSnapshot(): void {
    const st = this._ensureSeaInterp();
    const wallNow = seaNowMs();
    const bigPause = wallNow - st.stepStartMs > 160;
    this._snapshotFleets(st.curr, st.rawCurr);
    const reconcilePrev = (
      currMap: Map<number, [number, number]>,
      nextPrev: Map<number, [number, number]>,
    ): void => {
      for (const [addr, curPos] of currMap) {
        const prevPos = nextPrev.get(addr);
        if (bigPause || !prevPos) {
          nextPrev.set(addr, [curPos[0], curPos[1]]);
          continue;
        }
        const dx = this._wrapFloatDeltaX(prevPos[0], curPos[0]);
        const dy = curPos[1] - prevPos[1];
        if (Math.hypot(dx, dy) > 2.5) nextPrev.set(addr, [curPos[0], curPos[1]]);
      }
    };
    const nextPrev = st.pendingPrev ?? st.prev;
    reconcilePrev(st.curr, nextPrev);
    if (st.pendingPrev) {
      st.pendingPrev = st.prev;
      st.prev = nextPrev;
    }
    const nextRawPrev = st.rawPendingPrev ?? st.rawPrev;
    reconcilePrev(st.rawCurr, nextRawPrev);
    if (st.rawPendingPrev) {
      st.rawPendingPrev = st.rawPrev;
      st.rawPrev = nextRawPrev;
    }
    if (bigPause) {
      st.accumMs = 0;
      st.lastWallMs = this._seaClockNow();
    }
    st.stepMs = this.calcSeaStepMs();
    st.seq++;
  },

  getSeaInterpAlpha(tNow = seaNowMs()): number {
    const st = this._seaInterp;
    if (!st) return 1;
    if (this.c?.sys?._frameDriverActive) {
      return Math.max(0, Math.min(1, st.stepMs > 0 ? st.accumMs / st.stepMs : 1));
    }
    const scale = Math.max(0, this.c?.sys?.timeScale ?? 1);
    const dt = Math.max(0, Math.min(50, tNow - st.lastWallMs));
    const liveAccum = st.accumMs + dt * scale;
    return Math.max(0, Math.min(1, st.stepMs > 0 ? liveAccum / st.stepMs : 1));
  },

  isSeaTileLand(tx: number, ty: number): boolean {
    if (ty < 0 || ty >= 0x438) return true;
    const wx = ((tx % 0x870) + 0x870) % 0x870;
    const item = Math.trunc(wx / 0x2d0);
    const lx = (wx % 0x2d0) - this.bufOriginX;
    const ly = ty - this.bufOriginY;
    if (
      this.region !== 0xffff
      && this.map === this.seaBuf
      && this._decodedItem === item
      && item === (this.item & 0xff)
      && lx >= 0 && lx < 0x48 && ly >= 0 && ly < 0x48
    ) {
      return (this.mapBuf[ly * 0x60 + lx] ?? 0) >= 0x34;
    }
    return this._worldCellTileLand(wx, ty) !== 0;
  },

  getContinuousFleetPos(fl: FleetView): [number, number] | null {
    return this.physics.getPos(fl, (tx, ty) => this.isSeaTileLand(tx, ty));
  },

  continuousHeroSpeed(headingRad: number): number {
    const a = this.m.globals.portFlags;
    const wStr = a & 7;
    const wDir = (a & 0x38) >> 3;
    return interpSpeedForAngle(headingRad, d => this.shipSpeedAt(d, wStr, wDir));
  },

  computeContinuousRouteHeading(F: FleetView, wx: number, wy: number): number | null {
    if (!this.route(F)) return null;
    const exR = getFleetRouteExtra(F);
    let tx: number;
    let ty: number;
    if (exR.routeMode & 0x80) {
      tx = F.midX;
      ty = F.midY;
    } else if (exR.routeMode & 0x20) {
      tx = F.destX;
      ty = F.destY;
    } else {
      const n = F.getRoutePts(F.routeFlags & 7);
      tx = this.nodePosition(n).x;
      ty = this.nodePosition(n).y;
    }
    const dx = wrapDeltaX(wx, tx);
    const dy = ty - wy;
    if (Math.hypot(dx, dy) < 0.05) return null;
    return normalizeAngle(Math.atan2(dx, -dy));
  },

  steerAngle(rad: number): void {
    const m = this.m;
    m.globals.seaFlags2 &= 0x5f;
    this.resetDelegateRouteState(null);
    const F = heroFleet(m);
    this.physics.setHeroTargetHeading(F, rad, (tx, ty) => this.isSeaTileLand(tx, ty));
    const qDir = angleToDir8(rad, F.dir);
    F.dir = qDir;
    this.helm(qDir);
  },

  steerFromScreenPos(vx: number, vy: number): "stop" | number {
    const scr = this.c.scr;
    let cx = (scr.viewW || 1280) / 2;
    let cy = (scr.viewH || 720) / 2;
    const cam = scr._wideSeaCam;
    if (cam) {
      const heroFl = heroFleet(this.m);
      const cont = this.getContinuousFleetPos(heroFl);
      const hwx = cont ? cont[0] : this.wx(this.fleet);
      const hwy = cont ? cont[1] : this.wy(this.fleet);
      let dxw = hwx - cam.baseWX;
      if (dxw < -cam.worldW / 2) dxw += cam.worldW;
      else if (dxw > cam.worldW / 2) dxw -= cam.worldW;
      const dyw = hwy - cam.baseWY;
      cx = (dxw - cam.camX) * cam.tile + cam.tile;
      cy = (dyw - cam.camY) * cam.tile + cam.tile;
    }
    const dx = vx - cx;
    const dy = vy - cy;
    if (Math.hypot(dx, dy) < 32) return "stop";
    return normalizeAngle(Math.atan2(dx, -dy));
  },

  syncRegionAfterContinuousMove(): void {
    const F = heroFleet(this.m);
    const fx = seaS16(F.x);
    const fy = seaS16(F.y);
    const nextItem = Math.trunc(fx / 0x2d0) & 0xff;
    if (nextItem !== (this.item & 0xff)) {
      this.item = nextItem;
      this.region = 0xffff;
      this.worldViewX = Math.max(nextItem * 0x2d0, Math.min(nextItem * 0x2d0 + 0x2b8, fx - 11));
      if (Math.abs(fy - this.worldViewY) > 20) {
        this.worldViewY = Math.max(0, Math.min(0x420, fy - 11));
      }
    }
    const nextRegion = this.regionOf();
    if (nextRegion !== this.region) {
      this.region = nextRegion;
      this.decodeRegion(nextRegion);
      this.fleetsRegion();
      this.explore();
    }
    this.viewOffset();
    this.scroll();
  },

  stepContinuousFrame(dtSec: number): void {
    if (!Number.isFinite(dtSec) || dtSec <= 0 || this.port !== 0xff) return;
    // Bound each collision/steering step, not the scaled simulation time itself.
    const steps = Math.max(1, Math.ceil(dtSec * 1000 / TICK_MS - 1e-9));
    const dt = dtSec / steps;
    for (let i = 0; i < steps; i++) this.stepContinuousSlice(dt);
  },

  stepContinuousSlice(dt: number): void {
    const m = this.m;
    const g = m.globals;
    const stepMs = this.calcSeaStepMs();
    const b = g.windCur;
    const curDir = (b & 0x38) >> 3;
    const curStr = b & 7;
    const dirX = this.directionX, dirY = this.directionY;
    const isLand = (tx: number, ty: number): boolean => this.isSeaTileLand(tx, ty);

    const F = heroFleet(m);
    const heroBody = this.physics.ensureBody(F, isLand);
    if (!(g.seaFlags2 & 0x20) && (F.dir & 0xff) !== 8) {
      if (g.seaFlags2 & 0x80) {
        const routeAng = this.computeContinuousRouteHeading(F, heroBody.wx, heroBody.wy);
        if (routeAng !== null) heroBody.targetHeadingRad = routeAng;
      }
      const sp = this.continuousHeroSpeed(heroBody.headingRad);
      this.speed = Math.round(sp) & 0xff;
      this.physics.stepBody(F, dt, sp, curDir, curStr, stepMs, dirX, dirY, isLand, HERO_TURN_RATE_RAD);
      this.syncRegionAfterContinuousMove();
      if (g.seaFlags2 & 0x80) {
        const targetPid = this.heroFixDelegate(F) ? this.resolveDelegatedPortId(F) : null;
        if (
          (targetPid !== null && this.isAtTargetDockRing(F, targetPid))
          || Math.hypot(wrapDeltaX(heroBody.wx, F.destX), heroBody.wy - F.destY) < 0.85
        ) {
          if (this._seaInterp) this._seaInterp.accumMs = Math.max(this._seaInterp.accumMs, this._seaInterp.stepMs);
        }
      }
    }

    for (const [addr, body] of this.physics.bodies) {
      if (addr === this.fleet || !body.npcActive || body.npcSpeed <= 0) continue;
      const fl = fleetByRef(m, addr);
      if ((fl.flags & FleetFlag.IN_PORT) || !(fl.flags & FleetFlag.AT_SEA) || !this.inRegion(fl.x, fl.y)) {
        continue;
      }
      const routeAng = this.computeContinuousRouteHeading(fl, body.wx, body.wy);
      if (routeAng !== null) body.targetHeadingRad = routeAng;
      this.physics.stepBody(fl, dt, body.npcSpeed, curDir, curStr, stepMs, dirX, dirY, isLand, NPC_TURN_RATE_RAD);
    }
  },

  async waitSeaStepPace(): Promise<void> {
    const sys = this.c.sys, menu = this.c.menu!, g = this.m.globals;
    const st = this._ensureSeaInterp();
    const readNow = (): number => this._seaClockNow();
    st.stepMs = this.calcSeaStepMs();
    let now = readNow();
    let dt = Math.max(0, Math.min(80, now - st.lastWallMs));
    st.lastWallMs = now;
    const maxStepsPerFrame = 6;
    let movedThisTickMs = 0;
    const advanceFrame = (wallMs: number): void => {
      // Budget physics and the logical clock together. At low FPS, cap catch-up
      // on admission rather than moving the fleet and then discarding clock ticks.
      const scaledMs = wallMs * Math.max(0, sys.timeScale ?? 1);
      st.accumMs = Math.min(maxStepsPerFrame * st.stepMs, st.accumMs + scaledMs);
      if (Math.abs(st.accumMs - st.stepMs) < 1e-7) st.accumMs = st.stepMs;
      // A fast frame can contain several logical ticks. Do not move ahead of
      // their wind, AI or day boundary; leave surplus time for the next tick.
      const dueThisTickMs = Math.min(st.stepMs, st.accumMs);
      const elapsedMs = Math.max(0, dueThisTickMs - movedThisTickMs);
      movedThisTickMs = dueThisTickMs;
      if (elapsedMs <= 0 || this.seaPaused) return;
      if (sys.mouse?.dragActive && sys.mouse.vx !== undefined && sys.mouse.vy !== undefined) {
        const steerRes = this.steerFromScreenPos(sys.mouse.vx, sys.mouse.vy);
        if (typeof steerRes === "number") {
          this.steerAngle(steerRes);
          sys.mouse.lastClick = null;
        }
      }
      const kv = sys.heldDirVector?.();
      if (kv) {
        this.steerAngle(normalizeAngle(Math.atan2(kv.dx, -kv.dy)));
      }
      this.stepContinuousFrame(elapsedMs / 1000);
    };
    advanceFrame(dt);

    while (st.accumMs < st.stepMs || (this._seaSubStepsThisFrame || 0) >= maxStepsPerFrame) {
      if (this.timeAbort() || g.port !== GameConst.EMPTY_SLOT || this._pendingTeleportPort !== undefined) return;
      const dragOnly = Boolean(sys.mouse?.dragActive) && !this.seaPaused
        && !sys.kbhit?.() && !sys.mouseRight?.() && !sys.mouse?.lastClick;
      const hasInput = this.pendingCmd !== undefined
        || (sys.timeScale !== 0 && ((!dragOnly && menu.source()) || sys.mouse?.lastClick));
      if (hasInput) {
        const F = heroFleet(this.m);
        const prevDir = F.dir;
        const prevStopped = Boolean(g.seaFlags2 & 0x20);
        const tBefore = seaNowMs();
        await this.seaInput();
        const modalDelay = seaNowMs() - tBefore > 60;
        st.stepMs = this.calcSeaStepMs();
        if (this.timeAbort() || g.port !== GameConst.EMPTY_SLOT || this._pendingTeleportPort !== undefined) return;
        const nowStopped = Boolean(g.seaFlags2 & 0x20);
        if (!nowStopped && (prevStopped || F.dir !== prevDir)) {
          const alpha = Math.max(0, Math.min(1, st.stepMs > 0 ? st.accumMs / st.stepMs : 1));
          const captureSteerPos = (
            prevMap: Map<number, [number, number]> | undefined,
            currMap: Map<number, [number, number]> | undefined,
          ): [number, number] | null => {
            const prevPos = prevMap?.get(this.fleet);
            const currPos = currMap?.get(this.fleet);
            if (!prevPos || !currPos) return null;
            const dx = this._wrapFloatDeltaX(prevPos[0], currPos[0]);
            const dy = currPos[1] - prevPos[1];
            if (Math.hypot(dx, dy) > 2.5) return null;
            const wx = (((prevPos[0] + dx * alpha) % 0x870) + 0x870) % 0x870;
            const wy = Math.max(0, Math.min(0x438 - 1, prevPos[1] + dy * alpha));
            return [wx, wy];
          };
          const snapPos = captureSteerPos(st.prev, st.curr);
          if (snapPos) st.steerSnapHero = snapPos;
          const rawSnapPos = captureSteerPos(st.rawPrev, st.rawCurr);
          if (rawSnapPos) st.rawSteerSnapHero = rawSnapPos;
          st.accumMs = 0;
          st.lastWallMs = readNow();
          return;
        }
        if (modalDelay) st.lastWallMs = readNow();
      }
      await sys.poll();
      this._seaSubStepsThisFrame = 0;
      now = readNow();
      dt = Math.max(0, Math.min(80, now - st.lastWallMs));
      st.lastWallMs = now;
      st.stepMs = this.calcSeaStepMs();
      advanceFrame(dt);
    }
    st.accumMs -= st.stepMs;
    this._seaSubStepsThisFrame = (this._seaSubStepsThisFrame || 0) + 1;
  },
} satisfies ThisType<SeaScene>;

export type MotionMethods = typeof motionMethods;
