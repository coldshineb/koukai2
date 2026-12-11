// scenes/sea/actions.ts — SeaScene: 登陆、交涉 / 战斗 / 侦察、随身物与舰队速度
// 这组方法由 sea.ts 的 mixinMethods 挂到 SeaScene.prototype 上； 方法里的 this 即 SeaScene（ThisType）。
import type { SeaScene } from "../sea.ts";
import { MenuId } from "../../model/flags.ts";
import { MessageId } from "../../text/message_ids.ts";
import { seaNegotiate } from "../negotiate.ts";
import { NavalBattle } from "../battle.ts";
import { LANDING_OFFSETS } from "../../data/sea_rules.ts";
import { HEADING_STEPS } from "../../data/fleet_tables.ts";
import { Land } from "../land.ts";
import { SeaFlag2 } from "../../model/flags.ts";
import type { FleetView } from "../../model/schema_views.ts";
import { fleetShipSlot, heroFleet } from "../../model/world_helpers.ts";
import { cleanText } from "../../text/text_util.ts";
import { seaS16, seaUmin } from "./util.ts";
import type { LandSite } from "./types.ts";

export const actionsMethods = {

  // ================= 登陆 2e09:6e37 = 34ec7 =================
  async land(): Promise<void> {
    const g = this.m.globals, F = this.fleet, menu = this.c.menu!, message = this.c.message!, win = this.c.win!;
    if (g.seaFlags2 & SeaFlag2.LANDED_MASK) { await this.landExplore(); return; }
    const rx = this.wx(F) - this.worldViewX, ry = this.wy(F) - this.worldViewY, offsets = LANDING_OFFSETS, Pn = this.c.persons!;
    let cx = (Math.trunc(this.wx(F) / 24) % 30) - 1, cy = (Math.trunc(this.wy(F) / 24) % 45) - 1;
    cx = cx < 0 ? 0 : cx > 0x1b ? 0x1b : cx; cy = cy < 0 ? 0 : cy > 0x2a ? 0x2a : cy;
    const bx = seaS16((this.wx(F) % 0x2d0) - 24 * cx), by = seaS16(this.wy(F) - 24 * cy);
    let n = 0;
    const validIndices: number[] = [];
    for (let d = 0; d < 8; d++) {
      if (d < 2 ? !(ry > 0) : d < 4 ? !(rx < 0x16) : d < 6 ? !(ry < 0x16) : !(rx > 0)) continue;
      const lx = rx + offsets[d].dx, ly = ry + offsets[d].dy;
      const t0 = this.map[((ly - ry + by) * 0x60 + (lx - rx + bx)) & 0xffff] ?? 0;
      if (t0 === 0x41 || t0 === 0x49 || t0 === 0x51 || t0 === 0x59 || (t0 >= 0x7c && t0 < 0x80)) {
        validIndices.push(n);
      }
      const x = ((lx + 6) << 4) & 0xffff, y = ((ly << 4) + 8) & 0xffff;
      Pn[2 * n] = x; Pn[2 * n + 1] = y;
      Object.assign(menu.rects[n], { x0: seaS16(x), x1: seaS16(x + 0x10), y0: seaS16(y), y1: seaS16(y + 0x10) });
      n++;
    }
    menu.count = n;
    if (!n) return;
    let sel = this.ui.stage.autoPickSingleLanding(validIndices);
    if (sel === null) {
      this._validLandIndices = validIndices;
      try { sel = await this.pickRect(); } finally { this._validLandIndices = null; }
    }
    if (sel === 0xff) return;
    const x = Math.trunc(seaS16(Pn[2 * sel] - 0x60) / 16), y = Math.trunc(seaS16(Pn[2 * sel + 1] - 8) / 16);
    g.discoveryId = this.discNear(x, y);
    this.landFlag = 1;
    const t = this.map[((y - ry + by) * 0x60 + (x - rx + bx)) & 0xffff] ?? 0;
    const site: LandSite = { x: x + this.worldViewX, y: y + this.worldViewY };
    if (t === 0x41 || t === 0x49 || t === 0x51 || t === 0x59) { if (t === 0x59) this.landFlag = 0; await this.landExplore(site); }
    else if (t < 0x74) { this.b.crewSpeaks(); message(MessageId.CannotLand); await menu.waitPrompt(); await win.close(); }
    else if (t < 0x7c) await this.dock();
    else if (t < 0x80) await this.landExplore(site);
  },

  discNear(x: number, y: number): number {
    const m = this.m;
    for (let d = 0; d < 0x64; d++) for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) {
      const R = m.discovery(d);
      if (((x - R.x + this.worldViewX) & 0xffff) === a && ((this.worldViewY - R.y + y) & 0xffff) === b) return d;
    }
    return 0xff;
  },

  async pickRect(): Promise<number> {
    const picked = await this.ui.primitives.pickLandingRect(this, "请选择登陆地点");
    if (picked !== null) return picked;
    const sys = this.c.sys, menu = this.c.menu!, scr = this.c.scr;
    await menu.waitRelease();
    if (sys.mouse) sys.mouse.lastClick = null;
    if (menu.count <= menu.cur) menu.cur = 0;

    const toBox = (i: number) => menu.rects[i];
    const pointer = (mouse: { vx?: number; vy?: number } | null = sys.mouse ?? null): { x: number; y: number } => {
      const rect = scr.layerRect;
      if (rect && mouse?.vx != null && mouse.vy != null) {
        return { x: (mouse.vx - rect.x) / rect.scale, y: (mouse.vy - rect.y) / rect.scale };
      }
      return sys.mousePos();
    };
    const hitIdx = ({ x, y }: { x: number; y: number }): number => {
      for (let i = 0; i < menu.count; i++) {
        const r = toBox(i);
        if (x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1) return i;
      }
      return -1;
    };
    const select = (i: number): void => {
      if (i === menu.cur) return;
      menu.prev = menu.cur;
      menu.cur = i;
    };

    let last = pointer();
    try {
      for (;;) {
        const pos = pointer();
        const hov = hitIdx(pos);
        if (pos.x !== last.x || pos.y !== last.y) {
          last = pos;
          if (hov >= 0) select(hov);
        }
        if (sys.mouse?.lastClick) {
          const hit = hitIdx(pointer(sys.mouse.lastClick));
          sys.mouse.lastClick = null;
          if (hit >= 0) { select(hit); return hit; }
        }
        sys.rng.random(100);
        const k = menu.readEvent();
        if (k === 0x1b || k === 0x30) return 0xff;
        if (k === 0x0d) {
          if (!menu.mouseFlag) return menu.cur;
          if (hov >= 0) { select(hov); return hov; }
        }
        if (k === 0x34 || k === 0x1d || k === 0x1e || k === 0x38) select((menu.cur + menu.count - 1) % menu.count);
        else if (k === 0x36 || k === 0x1c || k === 0x1f || k === 0x32) select((menu.cur + 1) % menu.count);
        await sys.poll();
      }
    } finally {
      if (sys.mouse) sys.mouse.lastClick = null;
      await menu.waitRelease();
    }
  },

  async landExplore(site?: LandSite): Promise<void> {
    if (site) this.landSite = site;
    try {
      await new Land(this).run();
    } finally {
      if (!(this.m.globals.seaFlags2 & SeaFlag2.LANDED_MASK)) this.landSite = undefined;
    }
  },

  // ================= 命令 交涉 20a6d / 战斗 0fea:1181 / 侦察 1feae =================
  nearFleets(r: number): number {
    const m = this.m, hero = m.globals.hero, P = this.c.persons!; let n = 0;
    for (let k = 0; k < 0x46; k++) {
      const F = m.fleet(k);
      if (!(F.flags & 1) || (F.flags & 0x10) || F.admiral === hero) continue;
      if (this.near(r, seaS16(F.x), seaS16(F.y))) P[n++] = F.admiral;
    }
    return n;
  },

  async smallMsg(m: number): Promise<void> {
    const win = this.c.win!, message = this.c.message!, menu = this.c.menu!;
    if (!this.b.beginWideTalk(null)) win.open();
    message(m); await menu.waitPrompt(); await win.close();
  },

  async negotiate(): Promise<unknown> { return seaNegotiate(this); },

  async navalBattle(al: number, dl: number, bl: number, arg: number): Promise<void> { return new NavalBattle(this).run(al, dl, bl, arg); },

  async battle(): Promise<void> {
    const m = this.m, t = this.c.rt!.time;
    if (t < 0x0f || t >= 0x3c) { await this.smallMsg(MessageId.CannotBattleAtNight); return; }
    for (;;) {
      const tg = await this.battleTarget();
      if (tg === 0xff) return;
      const nat = Math.floor(m.person(tg).fleet / 10), hn = m.heroPerson().face & 0x0f;
      if (nat === hn && hn !== 6) {
        const win = this.c.win!, message = this.c.message!, menu = this.c.menu!;
        if (!this.b.beginWideTalk(null)) win.open();
        message(MessageId.ConfirmAttackCompatriot);
        const ok = await menu.yesNo(); await win.close();
        if (!ok) continue;
      }
      await this.navalBattle(m.globals.hero, tg, 0xff, 0xff);
      return;
    }
  },

  async battleTarget(): Promise<number> {
    for (;;) {
      const n = this.nearFleets(2);
      if (!n) { await this.smallMsg(MessageId.NoFleetToAttack); return 0xff; }
      const si = await this.b.listSel().select(3, n);
      await this.c.win!.close();
      if (si === -1) return 0xff;
      const domData = this.commandsObj().personInfo(this.c.persons![si], 0);
      const ok = await this.ui.workbenches.runPersonInfo(
        domData,
        ["取消", "开战"],
      );
      if (ok) return this.c.persons![si];
    }
  },

  // ================= 随身物 地图 =================
  async mapItem(it: number): Promise<void> {
    const m = this.m;
    const itObj = m.item(it), R = m.discovery(itObj.power);
    const x = seaS16(R.x), y = seaS16(R.y);
    await this.ui.workbenches.runTreasureChart(
      () => ({
        title: cleanText(itObj.name) || "藏宝图",
        x,
        y,
        wm: this.wm,
        st: m.st,
      }),
    );
  },

  async scout(): Promise<void> {
    const m = this.m, g = m.globals, win = this.c.win!, printf = this.c.printf!, message = this.c.message!, menu = this.c.menu!, S = this.SS, rng = this.c.sys.rng;
    const types = (this.fleetTypes ??= this.c.menuItems!(MenuId.SCOUTED_FLEET_TYPES)), heads = (this.headNames ??= this.c.menuItems!(MenuId.COMPASS_HEADINGS));
    const nations = this.nations;
    for (;;) {
      const al = await this.scoutPick();
      if (al === 0xff) return;
      if (al === 0x80) continue;
      const P = m.person(al), F = m.fleet(P.fleet);
      let nat = P.face & 0x0f; if (nat === 6) nat = al % 6;
      let ty = P.fleet % 10; ty = ty ? Math.trunc(ty / 5) + 1 : 0;
      const a = g.portFlags, b = g.windCur;
      const spd = this.fleetSpeed(F, (a >> 3) & 7, a & 7, b & 7, (b >> 3) & 7);
      const shown = await this.ui.primitives.showInfoLines(() => {
        const dec = (bts: string): string => cleanText(bts);
        const gName = dec(P.givenName), fName = dec(P.familyName);
        const fullName = fName ? `${gName}·${fName}` : gName;
        const headName = dec(heads[F.dir] ?? "");
        const ships: string[] = [];
        for (let i = 0; i < 10; i++) {
          const Sl = fleetShipSlot(F, i);
          if ((Sl.flags & 0x30) !== 0x10) continue;
          ships.push(dec(m.ship(Sl.ship).name));
        }
        const lines = [
          `提督：${fullName}`,
          `所属：${dec(nations[nat])} ${dec(types[ty])}`,
          `航速：${Math.trunc(seaS16(spd) / 2)} 节　航向：${headName}`,
          `舰船 (${ships.length})：${ships.join("、")}`,
        ];
        return { title: "侦察报告", lines };
      });
      if (shown === null) {
        win.open();
        printf(S.scName, P.givenName, P.familyName);
        printf(S.scNation, nations[nat], types[ty]);
        printf(S.scSpeed, Math.trunc(seaS16(spd) / 2));
        printf(S.scHead, heads[F.dir] ?? "");
        let col = 0;
        for (let i = 0; i < 10; i++) {
          const Sl = fleetShipSlot(F, i);
          if ((Sl.flags & 0x30) !== 0x10) continue;
          printf(S.scShip, m.ship(Sl.ship).name);
          if (col) printf(S.nl);
          col ^= 1;
        }
        await menu.waitPrompt(); await win.close();
      }
      if (Math.trunc(P.fleet / 10) !== 6 || P.fleet === 0x3c) continue;
      const n = this.b.crewCount(); let mx = 0;
      for (let i = 0; i < n; i++) { const v = m.person(this.c.persons![i] & 0xff).getStats(2); if (v > mx) mx = v; }
      if (rng.random(0x5a) < mx) { this.b.crewSpeaks(); message(MessageId.SuspectedPirateFleet, nations[nat], types[ty]); await menu.waitPrompt(); await win.close(); }
    }
  },

  async scoutPick(): Promise<number> {
    const m = this.m, g = m.globals, F = heroFleet(m), win = this.c.win!, printf = this.c.printf!, message = this.c.message!, menu = this.c.menu!;
    const picked = await this.ui.primitives.selectSeaWorldTarget(seaS16(F.x), seaS16(F.y), "请选择侦察目标");
    if (picked.handled) {
      const pt = picked.target;
      if (!pt) return 0xff;
      const WORLD_W = 0x870;
      const wrapX = (v: number): number => ((v % WORLD_W) + WORLD_W) % WORLD_W;
      const probes = [
        [0, 0], [-1, 0], [0, -1], [-1, -1], [1, 0], [0, 1],
      ].map(([dx, dy]) => [wrapX(pt.wx + dx), pt.wy + dy]);
      for (const [tx, ty] of probes) {
        if (ty < 0 || ty >= 0x438) continue;
        for (let di = 0; di < 0x82; di++) {
          const R = m.port(di);
          if (wrapX(R.x) !== tx || R.y !== ty) continue;
          if (!(R.region & 0x10)) continue;
          this.b.beginWideTalk(null);
          printf(this.SS.scPort, R.name);
          await menu.waitPrompt(); await win.close();
          return 0x80;
        }
        const P = this.c.persons!;
        let n = 0;
        for (let k = 0; k < 0x46; k++) {
          const Fl = m.fleet(k);
          if (!(Fl.flags & 1) || (Fl.flags & 0x10) || Fl.admiral === g.hero) continue;
          if (wrapX(Fl.x) === tx && Fl.y === ty) P[n++] = Fl.admiral;
        }
        if (n === 1) return P[0] & 0xff;
        if (n > 1) {
          const si = await this.b.listSel().select(0x8c, n);
          if (si === -1) return 0x80;
          return P[si] & 0xff;
        }
      }
      this.b.beginWideTalk(null);
      message(MessageId.NoShipsVisible); await menu.waitPrompt(); await win.close(); return 0x80;
    }
    const init = seaS16(Math.imul(seaS16(F.y - this.worldViewY), 0x18) + seaS16(F.x - this.worldViewX));
    this.ui.primitives.setCellPrompt("请选择侦察目标");
    const c = await this.cellSel().select(0x60, 8, 0x18, 0x10, 0x10, 0x18, init);
    if (c < 0) return 0xff;
    const cCol = c % 0x18, cRow = Math.trunc(c / 0x18);
    const probes = this.ui.primitives.expandCellProbes(c);
    for (const pc of probes) {
      if (pc < 0 || pc >= 0x18 * 0x18) continue;
      if (Math.abs((pc % 0x18) - cCol) > 1 || Math.abs(Math.trunc(pc / 0x18) - cRow) > 1) continue;
      for (let di = 0; di < 0x82; di++) {
        const R = m.port(di);
        if (((R.x - (pc % 0x18)) & 0xffff) !== g.seaViewX || ((R.y - Math.trunc(pc / 0x18)) & 0xffff) !== g.seaViewY) continue;
        if (!(R.region & 0x10)) continue;
        if (!this.b.beginWideTalk(null)) win.open();
        printf(this.SS.scPort, R.name);
        await menu.waitPrompt(); await win.close();
        return 0x80;
      }
      const n = this.fleetsAt(pc);
      if (n === 1) return this.c.persons![0] & 0xff;
      if (n > 1) {
        const si = await this.b.listSel().select(0x8c, n);
        if (si === -1) return 0x80;
        return this.c.persons![si] & 0xff;
      }
    }
    if (!this.b.beginWideTalk(null)) win.open();
    message(MessageId.NoShipsVisible); await menu.waitPrompt(); await win.close(); return 0x80;
  },

  fleetsAt(c: number): number {
    const m = this.m, g = m.globals, P = this.c.persons!; let n = 0;
    for (let k = 0; k < 0x46; k++) {
      const F = m.fleet(k);
      if (!(F.flags & 1) || (F.flags & 0x10) || F.admiral === g.hero) continue;
      if (((F.x - (c % 0x18)) & 0xffff) === g.seaViewX && ((F.y - Math.trunc(c / 0x18)) & 0xffff) === g.seaViewY) P[n++] = F.admiral;
    }
    return n;
  },

  movementStep(direction: number): { x: number; y: number } | null {
    const step = HEADING_STEPS[direction];
    return step ? { ...step } : null;
  },

  fleetSpeed(f: number | FleetView, wDir: number, wStr: number, cB: number, cA: number): number {
    const m = this.m, F = this.asFleet(f), P = m.person(F.admiral);
    const lv = P.navLevel, sk = P.getStats(1), hd = F.dir;
    let best = 0xff, fore = 0;
    const k = Math.abs(seaS16(wDir - hd)) & 0xff, k2 = Math.abs(seaS16(cA - hd)) & 0xff, beat = k >= 3 && k <= 5;
    for (let i = 0; i < 10; i++) {
      const S = fleetShipSlot(F, i);
      if ((S.flags & 0x30) !== 0x10) continue;
      const ship = m.ship(S.ship);
      if (!(ship.flags & 0x10)) fore = (fore - 1) & 0xff;
      const t = m.shipType(ship.type);
      let v = Math.trunc(seaS16(Math.imul(this.windFactor(k, t.buildLevel) * S.propulsion, wStr)) / 150) & 0xff;
      v = seaUmin(0x1e, (Math.trunc(seaS16(Math.imul(v, lv)) / 10) + v) & 0xffff) & 0xff;
      v = seaUmin(0x28, Math.trunc(seaS16(Math.imul(v, sk)) / 0x4b) & 0xffff) & 0xff;
      if (beat) v = Math.trunc((S.turn * v) / 100) & 0xff;
      if (v < best) best = v;
    }
    if (best < 2) best = 2;
    if (k2 === 0 || k2 === 1 || k2 >= 7) best = (best + seaUmin(0x28 - best, cB)) & 0xff;
    else if (k2 >= 3 && k2 <= 5) best = (best - seaUmin(best - 1, cB)) & 0xff;
    return !wStr && !fore ? 0 : best;
  },
} satisfies ThisType<SeaScene>;

export type ActionsMethods = typeof actionsMethods;
