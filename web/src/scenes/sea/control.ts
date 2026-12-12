// scenes/sea/control.ts — SeaScene: 海上面板、输入、按钮、舰向与目的地
// 这组方法由 sea.ts 的 mixinMethods 挂到 SeaScene.prototype 上； 方法里的 this 即 SeaScene（ThisType）。
import type { SeaScene } from "../sea.ts";
import { Commands } from "../commands.ts";
import { MainExit } from "../../game/main_exit.ts";
import { DIR8_ANGLES } from "../../game/sea_physics.ts";
import { heroFleet, heroShipSlot } from "../../model/world_helpers.ts";
import { SEA_BUTTONS } from "../sea_buttons.ts";
import { Key, MouseCode, KeyDir, isCancelKey, keyDir } from "../../platform/keys.ts";
import { SeaWind, ShipSlotFlag, SeaFlag2, SeaItemFlag, RouteFlag } from "../../model/flags.ts";

export const controlMethods = {

  seaPanel(): void {
    const m = this.m, g = m.globals;
    if (this.port !== null) return;
    const F = heroFleet(m);
    let minSpd = 10000, slowSlot = heroShipSlot(m, 0), slowIdx = 0, minDur = 100, maxLook = 0, crewSum = 0, maxCrewSum = 0, morale = 0;
    const sums = [0, 0, 0, 0];
    const relativeHeading = Math.abs(((g.portFlags & SeaWind.DIR_MASK) >> 3) - F.dir);
    for (let i = 0; i < 10; i++) {
      const S = heroShipSlot(m, i);
      if ((S.flags & ShipSlotFlag.STATE_MASK) !== ShipSlotFlag.ACTIVE) continue;
      const ship = m.ship(S.ship), t = ship.typeId, Ty = m.shipType(t), t5 = Ty.minCrew;
      const crew = S.crew;
      crewSum = crewSum + S.crew; maxCrewSum = maxCrewSum + ship.maxCrew;
      const M = m.crewSlot(i), drv = M.lookRatio;
      const load = this.loadSum(i); M.loadTotal = load;
      const cap = Ty.capacity;
      const P = m.person(M.captain), nav = P.navLevel, sk = P.getStats(1);
      morale += crew * M.morale;
      const w2 = this.windFactor(relativeHeading, Ty.buildLevel) * S.propulsion;
      const q = Math.min(100, Math.trunc((drv * crew) / t5));
      const c = Math.min(150, 180 - Math.min(180, Math.trunc((100 * load) / cap)));
      let u = Math.trunc((q * w2) / 100);
      u = Math.floor((u * c) / 100);
      const v1 = Math.min(30, Math.trunc((u * nav) / 10) + u);
      const spd = Math.min(40, Math.trunc((v1 * sk) / 75));
      if (spd < minSpd) { minSpd = spd; slowSlot = S; slowIdx = i; }
      if (S.durability < minDur) minDur = S.durability;
      const lk = M.navRatio * S.crew; if (lk > maxLook) maxLook = lk;
      sums[0] = sums[0] + M.water;
      sums[1] = sums[1] + M.food;
      sums[2] = sums[2] + M.material;
      sums[3] = sums[3] + M.ammo;
    }
    const sT = m.ship(slowSlot.ship).typeId;
    const sLoad = m.crewSlot(slowIdx).loadTotal, sCap = m.shipType(sT).capacity;
    const loadPct = Math.trunc((sLoad * 100) / sCap);
    const avgMorale = crewSum ? Math.trunc(morale / crewSum) : 0;
    this.sight = (this.seaItemFlags & SeaItemFlag.TELESCOPE ? 2 : 1) * Math.min(12, Math.floor(maxLook / 100));
    this._seaStats = {
      turn: slowSlot.turn,
      prop: slowSlot.propulsion,
      minDur,
      loadPct,
      sight: this.sight,
      sightPct: Math.trunc((100 * this.sight) / 24),
      crewSum,
      maxCrewSum,
      morale: avgMorale,
      water: Math.floor(sums[0] / 10),
      food: Math.floor(sums[1] / 10),
      lumber: sums[2],
      ammo: sums[3],
      daysAtSea: g.daysAtSea,
    };
  },

  commandsObj(): Commands { return (this.commands ??= new Commands(this)); },

  async runSeaCmd(cmd: number | string | { type: string; tab?: number; slotKey?: number | "auto"; itemId?: number }): Promise<void> {
    const sys = this.c.sys, menu = this.c.menu!;
    if (sys.mouse) sys.mouse.lastClick = null;
    const cm = this.commandsObj();
    menu.wideAnchorCmd = typeof cmd === "number" ? cmd : -1;
    try {
      if (typeof cmd === "number") {
        await [() => cm.info(), () => cm.manage(), () => cm.order(), () => cm.nav()][cmd]();
      } else {
        await cm.runAction(cmd);
      }
    } catch (err) {
      if (err instanceof MainExit) throw err;
      console.error("runSeaCmd error:", err);
    } finally {
      if (sys.mouse) sys.mouse.lastClick = null;
      menu.wideAnchorCmd = -1;
    }
    if (this.timeAbort()) return;
    if (!this.c.palette!.ending) {
      if (this.port === null) this.seaPanel();
      else this.panels();
    }
    if (this.seaPaused) await menu.waitRelease();
    this.seaPaused = false;
  },

  // 海上时刻（输入）
  async seaInput(): Promise<void> {
    const sys = this.c.sys, menu = this.c.menu!;
    if (this.pendingCmd !== undefined) {
      const cmd = this.pendingCmd; this.pendingCmd = undefined;
      await this.runSeaCmd(cmd);
      return;
    }
    const steerFromViewPos = (vx: number, vy: number): number => {
      const res = this.steerFromScreenPos(vx, vy);
      if (res === "stop") return Key.NUM5;
      this.steerAngle(res);
      this.seaPaused = false;
      return 0;
    };
    const translateSeaKey = (k: number): number => {
      switch (keyDir(k)) {
        case KeyDir.UP: return Key.NUM8;
        case KeyDir.DOWN: return Key.NUM2;
        case KeyDir.LEFT: return Key.NUM4;
        case KeyDir.RIGHT: return Key.NUM6;
        default: return k;
      }
    };
    const readSeaKey = (): number => {
      if (sys.mouseEvent() === MouseCode.RIGHT) return Key.ESC;
      let rawKey = this.readInput();
      if (!rawKey && !this.seaPaused && !sys.mouse?.lastClick) {
        const held = sys.heldDirKey?.() ?? 0;
        if (held) rawKey = held;
      }
      return this.ui.stage.translateSeaInput({
        key: translateSeaKey(rawKey),
        sys,
        steerFromViewPos,
      });
    };
    let key = readSeaKey();
    if (isCancelKey(key)) this.seaPaused = true;
    if (this.seaPaused) { key = 0; await menu.waitRelease(); }
    for (;;) {
      if (this._pendingTeleportPort !== undefined) return;
      if (this.pendingCmd !== undefined) {
        const cmd = this.pendingCmd; this.pendingCmd = undefined;
        await this.runSeaCmd(cmd);
        if (this.timeAbort()) return;
        if (!this.seaPaused) return;
        continue;
      }
      if (this.seaPaused) key = readSeaKey();
      if (key) { await this.seaButton(key); if (this.timeAbort()) return; }
      if (!this.seaPaused) return;
      await sys.poll();
    }
  },

  async seaButton(key: number): Promise<void> {
    const g = this.m.globals, B = SEA_BUTTONS;
    let button = 13;
    if (key && key !== Key.UNKNOWN) {
      for (let i = 0; i < 13; i++) {
        if (key === B[i].key) { button = i; break; }
      }
    }
    if (button < 13 && !((g.seaFlags2 & SeaFlag2.LANDED_MASK) && button < 9)) {
      let needPanel = button >= 8;
      if (button < 8) {
        const F = heroFleet(this.m);
        needPanel = F.dir !== button || Boolean(g.seaFlags2 & (SeaFlag2.STOPPED | SeaFlag2.DELEGATED));
        this.steer(button);
      } else if (button === 8) await this.chooseDest();
      else {
        const cm = this.commandsObj();
        await [() => cm.info(), () => cm.manage(), () => cm.order(), () => cm.nav()][button - 9]();
        if (this.timeAbort()) return;
      }
      if (needPanel && !this.c.palette!.ending) this.seaPanel();
    }
    if (this.seaPaused) await this.c.menu!.waitRelease();
    this.seaPaused = false;
  },

  steer(d: number): void {
    const m = this.m;
    m.globals.seaFlags2 &= ~(SeaFlag2.STOPPED | SeaFlag2.DELEGATED);
    this.resetDelegateRouteState(null);
    const F = heroFleet(m);
    F.dir = d;
    if (d >= 0 && d < 8) {
      this.physics.setHeroTargetHeading(F, DIR8_ANGLES[d], (tx, ty) => this.isSeaTileLand(tx, ty));
    }
    this.helm(d);
  },

  helm(d: number): void {
    if (this.needle === d) return;
    this.needle = d;
  },


  async chooseDest(): Promise<0 | 1> {
    const m = this.m, g = m.globals, sys = this.c.sys, F = heroFleet(m);
    g.seaFlags2 |= SeaFlag2.STOPPED;
    const deleg = g.seaFlags2 & SeaFlag2.DELEGATED;
    await this.c.menu!.waitRelease();
    const picked = await this.ui.primitives.selectSeaWorldTarget(F.x, F.y, deleg ? "" : "请指定目的地");
    if (sys.mouse) sys.mouse.lastClick = null;
    if (!picked) return 0;
    const x = picked.wx, y = picked.wy;
    F.destX = x; F.destY = y;
    const pickedPid = this.portIdAt(x, y);
    this.resetDelegateRouteState(pickedPid);
    if (pickedPid !== null && !this.heroFixDelegate(F)) {
      const W = this.ptLocal(x, y);
      if (this.nearSea(F, W)) { F.destX = W.x; F.destY = W.y; }
    }
    // 点中港口时也先找航线，强制直驶会在隔岸港口反复撞向海岸。
    if (pickedPid !== null && this.heroFixDelegate(F)) {
      F.mission = 0;
      F.routeFlags = RouteFlag.NEEDS_ROUTE;
    } else F.routeFlags = RouteFlag.NEEDS_ROUTE | RouteFlag.TO_DESTINATION;
    g.seaFlags2 = (g.seaFlags2 & ~SeaFlag2.STOPPED) | SeaFlag2.DELEGATED;
    return 1;
  },

  async fleetsMove(): Promise<void> { await this.ai.seaTick(); },

  async heading(): Promise<number> {
    const m = this.m, g = m.globals, F = heroFleet(m), f = g.seaFlags2;
    if (!(f & SeaFlag2.AUTO_MASK)) return f & SeaFlag2.STOPPED ? 8 : F.dir;
    const fix = this.heroFixDelegate(F);
    const targetPid = fix ? this.resolveDelegatedPortId(F) : null;
    if (targetPid !== null ? this.isAtTargetDockRing(F, targetPid) : F.x === F.destX && F.y === F.destY) {
      await this.dock(targetPid); 
      g.seaFlags2 &= ~SeaFlag2.DELEGATED;
      this.resetDelegateRouteState(null);
      if (g.port !== null) return 0;
      if (!(await this.chooseDest())) return 8;
    }
    let dir = this.autoSteer(F);
    if (dir > 7 && this.navFixEnabled()) {
      this.recoverDelegateRoute(F);
      dir = this.autoSteer(F);
    }
    if (dir > 7) { g.seaFlags2 &= ~SeaFlag2.DELEGATED; this.resetDelegateRouteState(null); return 8; }
    F.dir = dir;
    return F.dir;
  },
} satisfies ThisType<SeaScene>;

export type ControlMethods = typeof controlMethods;
