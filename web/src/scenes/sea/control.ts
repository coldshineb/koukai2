// scenes/sea/control.ts — SeaScene: 海上面板、输入、按钮、舰向与目的地
// 这组方法由 sea.ts 的 mixinMethods 挂到 SeaScene.prototype 上； 方法里的 this 即 SeaScene（ThisType）。
import type { SeaScene } from "../sea.ts";
import { Commands } from "../commands.ts";
import type { CellPicker } from "../../ports/controls_api.ts";
import { MainExit } from "../../game/main_exit.ts";
import { GameConst } from "../../model/flags.ts";
import { DIR8_ANGLES } from "../../game/sea_physics.ts";
import { heroFleet, heroShipSlot } from "../../model/world_helpers.ts";
import { SEA_BUTTONS } from "../sea_buttons.ts";
import { seaS16, seaUmin } from "./util.ts";

export const controlMethods = {

  // 8067
  seaPanel(): void {
    const m = this.m, g = m.globals;
    if (this.port !== 0xff) return;
    const F = heroFleet(m);
    let minSpd = 10000, slowSlot = heroShipSlot(m, 0), slowIdx = 0, minDur = 100, maxLook = 0, crewSum = 0, maxCrewSum = 0, morale = 0;
    const sums = [0, 0, 0, 0];
    const relativeHeading = Math.abs(((g.portFlags & 0x38) >> 3) - F.dir);
    for (let i = 0; i < 10; i++) {
      const S = heroShipSlot(m, i);
      if ((S.flags & 0x30) !== 0x10) continue;
      const ship = m.ship(S.ship), t = ship.type, Ty = m.shipType(t), t5 = Ty.minCrew;
      const crew = seaS16(S.crew);
      crewSum = (crewSum + S.crew) & 0xffff; maxCrewSum = (maxCrewSum + ship.maxCrew) & 0xffff;
      const M = m.crewSlot(i), drv = M.lookRatio;
      const load = this.loadSum(i); M.loadTotal = load;
      const cap = seaS16(Ty.capacity);
      const P = m.person(M.captain), nav = P.navLevel, sk = P.getStats(1);
      morale += crew * M.morale;
      const w2 = seaS16(this.windFactor(relativeHeading, Ty.buildLevel) * S.propulsion);
      const q = seaUmin(100, Math.trunc((drv * crew) / t5) & 0xffff);
      const c = seaUmin(0x96, (0xb4 - seaUmin(0xb4, Math.trunc(seaS16(Math.imul(100, seaS16(load))) / cap))) & 0xffff);
      let u = Math.trunc(seaS16(Math.imul(q, w2)) / 100) & 0xffff;
      u = Math.floor(((u * c) & 0xffff) / 100);
      const v1 = seaUmin(30, (Math.trunc(seaS16(Math.imul(u, nav)) / 10) + u) & 0xffff);
      const spd = seaUmin(40, Math.trunc(seaS16(Math.imul(v1, sk)) / 75) & 0xffff);
      if (spd < minSpd) { minSpd = spd; slowSlot = S; slowIdx = i; }
      if (S.durability < minDur) minDur = S.durability;
      const lk = (M.navRatio * S.crew) & 0xffff; if (lk > maxLook) maxLook = lk;
      sums[0] = (sums[0] + M.water) & 0xffff;
      sums[1] = (sums[1] + M.food) & 0xffff;
      sums[2] = (sums[2] + M.material) & 0xffff;
      sums[3] = (sums[3] + M.ammo) & 0xffff;
    }
    const sT = m.ship(slowSlot.ship).type;
    const sLoad = seaS16(m.crewSlot(slowIdx).loadTotal), sCap = seaS16(m.shipType(sT).capacity);
    const loadPct = Math.trunc((sLoad * 100) / sCap);
    const avgMorale = crewSum ? Math.trunc(morale / crewSum) : 0;
    this.sight = (Math.imul(this.seaItemFlags & 0x80 ? 2 : 1, seaUmin(12, Math.floor(maxLook / 100))) & 0xffff);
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
      lumber: seaS16(sums[2]),
      ammo: seaS16(sums[3]),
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
      if (this.port === GameConst.EMPTY_SLOT) this.seaPanel();
      else this.panels();
    }
    if (this.seaPaused) await menu.waitRelease();
    this.seaPaused = false;
  },

  // ================= 海上时刻 1fd9:13c1 = 21151 (输入) =================
  async seaInput(): Promise<void> {
    const sys = this.c.sys, menu = this.c.menu!;
    if (this.pendingCmd !== undefined) {
      const cmd = this.pendingCmd; this.pendingCmd = undefined;
      await this.runSeaCmd(cmd);
      return;
    }
    const steerFromViewPos = (vx: number, vy: number): number => {
      const res = this.steerFromScreenPos(vx, vy);
      if (res === "stop") return 0x35;
      this.steerAngle(res);
      this.seaPaused = false;
      return 0;
    };
    const translateSeaKey = (k: number): number => {
      if (k === 0x1e || k === 0x77 || k === 0x57) return 0x38;
      if (k === 0x1f || k === 0x73 || k === 0x53) return 0x32;
      if (k === 0x1d || k === 0x61 || k === 0x41) return 0x34;
      if (k === 0x1c || k === 0x64 || k === 0x44) return 0x36;
      return k;
    };
    const readSeaKey = (): number => {
      if (sys.mouseEvent() === 0x82) return 0x1b;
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
    if (key === 0x30 || key === 0x1b) this.seaPaused = true;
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

  // 21008
  async seaButton(key: number): Promise<void> {
    const g = this.m.globals, B = SEA_BUTTONS;
    let di = 13;
    if (key && key !== 0xff) {
      for (let i = 0; i < 13; i++) {
        if (key === B[i].key) { di = i; break; }
      }
    }
    if (di < 13 && !((g.seaFlags2 & 0x18) && di < 9)) {
      let needPanel = di >= 8;
      if (di < 8) {
        const F = heroFleet(this.m);
        needPanel = F.dir !== di || Boolean(g.seaFlags2 & 0xa0);
        this.steer(di);
      } else if (di === 8) await this.chooseDest();
      else {
        const cm = this.commandsObj();
        await [() => cm.info(), () => cm.manage(), () => cm.order(), () => cm.nav()][di - 9]();
        if (this.timeAbort()) return;
      }
      if (needPanel && !this.c.palette!.ending) this.seaPanel();
    }
    if (this.seaPaused) await this.c.menu!.waitRelease();
    this.seaPaused = false;
  },

  steer(d: number): void {
    const m = this.m;
    m.globals.seaFlags2 &= 0x5f;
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

  cellSel(): CellPicker { return this.c.cellSel!; },

  // 2e09:310b = 3119b
  async chooseDest(): Promise<0 | 1> {
    const m = this.m, g = m.globals, sys = this.c.sys, F = heroFleet(m);
    g.seaFlags2 |= 0x20;
    const deleg = g.seaFlags2 & 0x80;
    if (!deleg) {
      this.ui.primitives.promptCellTarget("请指定目的地");
    }
    await this.c.menu!.waitRelease();
    let x: number, y: number;
    const picked = await this.ui.primitives.selectSeaWorldTarget(seaS16(F.x), seaS16(F.y), deleg ? "" : "请指定目的地");
    if (picked.handled) {
      if (sys.mouse) sys.mouse.lastClick = null;
      if (!picked.target) return 0;
      x = picked.target.wx; y = picked.target.wy;
    } else {
      const init = (Math.imul(0x18, seaS16(F.y - this.worldViewY)) - this.worldViewX + F.x) & 0xffff;
      const si = await this.cellSel().select(0x60, 8, 0x18, 0x10, 0x10, 0x18, seaS16(init));
      if (sys.mouse) sys.mouse.lastClick = null;
      if (si === -1) return 0;
      x = (si % 0x18) + this.worldViewX; y = Math.trunc(si / 0x18) + this.worldViewY;
    }
    F.destX = x; F.destY = y;
    const pickedPid = this.portIdAt(x, y);
    this.resetDelegateRouteState(pickedPid !== 0xffff ? (pickedPid & 0xff) : null);
    if (pickedPid !== 0xffff) { const W = this.ptLocal(x, y); this.nearSea(F, W); F.destX = W.x; F.destY = W.y; }
    F.routeFlags = 0x6000;
    g.seaFlags2 = (g.seaFlags2 & 0xdf) | 0x80;
    return 1;
  },

  async fleetsMove(): Promise<void> { await this.ai.seaTick(); },

  // 316b3
  async heading(): Promise<number> {
    const m = this.m, g = m.globals, F = heroFleet(m), f = g.seaFlags2;
    if (!(f & 0xc0)) return f & 0x20 ? 8 : F.dir;
    const fix = this.heroFixDelegate(F);
    const targetPid = fix ? this.resolveDelegatedPortId(F) : null;
    if ((fix && this.isAtTargetDockRing(F, targetPid)) || (F.x === F.destX && F.y === F.destY)) {
      await this.dock(targetPid); 
      g.seaFlags2 &= 0x7f;
      this.resetDelegateRouteState(null);
      if (g.port !== 0xff) return 0;
      await this.chooseDest();
    }
    let si = this.autoSteer(F);
    if ((si === 0xffff || si > 7) && this.navFixEnabled()) {
      this.recoverDelegateRoute(F);
      si = this.autoSteer(F);
    }
    if (si === 0xffff || si > 7) { g.seaFlags2 &= 0x7f; this.resetDelegateRouteState(null); return 8; }
    F.dir = si;
    return F.dir;
  },
} satisfies ThisType<SeaScene>;

export type ControlMethods = typeof controlMethods;
