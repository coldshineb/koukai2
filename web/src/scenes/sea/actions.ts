// scenes/sea/actions.ts — SeaScene: 登陆、交涉 / 战斗 / 侦察、随身物与舰队速度
// 这组方法由 sea.ts 的 mixinMethods 挂到 SeaScene.prototype 上； 方法里的 this 即 SeaScene（ThisType）。
import type { SeaScene } from "../sea.ts";
import { MenuId, FleetFlag, PersonFace, ShipSlotFlag, PortRegion, ShipFlag, SeaFlag2, SeaWind } from "../../model/flags.ts";
import { MessageId } from "../../text/message_ids.ts";
import { seaNegotiate } from "../negotiate.ts";
import { NavalBattle } from "../battle.ts";
import { LANDING_OFFSETS } from "../../data/sea_rules.ts";
import { Land } from "../land.ts";
import type { FleetView } from "../../model/schema_views.ts";
import { WorldConst, fleetShipSlot, heroFleet, partyMembers } from "../../model/world_helpers.ts";
import { cleanText } from "../../text/text_util.ts";
import type { LandSite } from "./types.ts";
import type { LandingCell } from "../../ports/protocol.ts";
import { SEA_WORLD_W, SEA_WORLD_H, SEA_CELL, SEA_CELL_ROWS, SEA_PAGE_W, SEA_PAGE_COLS, SEA_BUF_W, SEA_BUF_MAX_COL, SEA_BUF_MAX_ROW, SeaTile, isPlainTile, isSiteTile } from "../../data/sea_map.ts";

export const actionsMethods = {

  // 登陆
  async land(): Promise<void> {
    const g = this.m.globals, F = this.fleet, menu = this.c.menu!, message = this.c.message!;
    if (g.seaFlags2 & SeaFlag2.LANDED_MASK) { await this.landExplore(); return; }
    const rx = this.wx(F) - this.worldViewX, ry = this.wy(F) - this.worldViewY, offsets = LANDING_OFFSETS;
    let cx = (Math.trunc(this.wx(F) / SEA_CELL) % SEA_PAGE_COLS) - 1, cy = (Math.trunc(this.wy(F) / SEA_CELL) % SEA_CELL_ROWS) - 1;
    cx = cx < 0 ? 0 : cx > SEA_BUF_MAX_COL ? SEA_BUF_MAX_COL : cx; cy = cy < 0 ? 0 : cy > SEA_BUF_MAX_ROW ? SEA_BUF_MAX_ROW : cy;
    const offsetX = (this.wx(F) % SEA_PAGE_W) - SEA_CELL * cx, offsetY = this.wy(F) - SEA_CELL * cy;
    const cells: LandingCell[] = [];
    for (let d = 0; d < 8; d++) {
      if (d < 2 ? !(ry > 0) : d < 4 ? !(rx < 22) : d < 6 ? !(ry < 22) : !(rx > 0)) continue;
      const lx = rx + offsets[d].dx, ly = ry + offsets[d].dy;
      const t0 = this.map[(ly - ry + offsetY) * SEA_BUF_W + (lx - rx + offsetX)] ?? 0;
      cells.push({ col: lx, row: ly, valid: isPlainTile(t0) || isSiteTile(t0) });
    }
    if (!cells.length) return;
    const valid = cells.flatMap((c, i) => (c.valid ? [i] : []));
    const sel = valid.length === 1 ? valid[0] : await this.ui.primitives.pickLandingCell(this, cells, "请选择登陆地点");
    if (sel === null) return;
    const { col: x, row: y } = cells[sel];
    g.discoveryId = this.discNear(x, y);
    this.landFlag = 1;
    const t = this.map[(y - ry + offsetY) * SEA_BUF_W + (x - rx + offsetX)] ?? 0;
    const site: LandSite = { x: x + this.worldViewX, y: y + this.worldViewY };
    if (isPlainTile(t)) { if (t === SeaTile.PLAIN_SHORE) this.landFlag = 0; await this.landExplore(site); }
    else if (t < SeaTile.PORT_MIN) { this.b.crewSpeaks(); message(MessageId.CannotLand); await menu.waitPrompt(); this.ui.primitives.endTalk(); }
    else if (t < SeaTile.SITE_MIN) await this.dock();
    else if (t < SeaTile.SITE_END) await this.landExplore(site);
  },

  discNear(x: number, y: number): number | null {
    const m = this.m;
    for (let d = 0; d < WorldConst.TOTAL_DISCOVERIES; d++) for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) {
      const R = m.discovery(d);
      if ((x - R.x + this.worldViewX) === a && (this.worldViewY - R.y + y) === b) return d;
    }
    return null;
  },

  async landExplore(site?: LandSite): Promise<void> {
    if (site) this.landSite = site;
    try {
      await new Land(this).run();
    } finally {
      if (!(this.m.globals.seaFlags2 & SeaFlag2.LANDED_MASK)) this.landSite = undefined;
    }
  },

  // 命令 交涉 / 战斗 / 侦察
  // 距离 r 以内的其他舰队的提督
  nearAdmirals(r: number): number[] {
    const m = this.m, hero = m.globals.hero, L: number[] = [];
    for (let k = 0; k < WorldConst.TOTAL_FLEETS; k++) {
      const F = m.fleet(k);
      if (!(F.flags & FleetFlag.AT_SEA) || (F.flags & FleetFlag.IN_PORT) || F.admiral === null || F.admiral === hero) continue;
      if (this.near(r, F.x, F.y)) L.push(F.admiral);
    }
    return L;
  },

  async smallMsg(m: number): Promise<void> {
    const message = this.c.message!, menu = this.c.menu!;
    this.b.beginWideTalk(null);
    message(m); await menu.waitPrompt(); this.ui.primitives.endTalk();
  },

  async negotiate(): Promise<unknown> { return seaNegotiate(this); },

  async navalBattle(attacker: number, defender: number, attackerAlly: number | null = null, defenderAlly: number | null = null): Promise<void> { return new NavalBattle(this).run(attacker, defender, attackerAlly, defenderAlly); },

  async battle(): Promise<void> {
    const m = this.m, t = this.c.rt!.time;
    if (t < 15 || t >= 60) { await this.smallMsg(MessageId.CannotBattleAtNight); return; }
    for (;;) {
      const tg = await this.battleTarget();
      if (tg === null) return;
      const nat = Math.floor(m.person(tg).fleet / 10), hn = m.heroPerson().face & PersonFace.NATION_MASK;
      if (nat === hn && hn !== 6) {
        const message = this.c.message!, menu = this.c.menu!;
        this.b.beginWideTalk(null);
        message(MessageId.ConfirmAttackCompatriot);
        const ok = await menu.yesNo(); this.ui.primitives.endTalk();
        if (!ok) continue;
      }
      await this.navalBattle(m.globals.hero, tg, null, null);
      return;
    }
  },

  async battleTarget(): Promise<number | null> {
    for (;;) {
      const near = this.nearAdmirals(2);
      if (!near.length) { await this.smallMsg(MessageId.NoFleetToAttack); return null; }
      const pick = await this.b.listSel().select(3, near);
      this.ui.primitives.endTalk();
      if (pick === -1) return null;
      const domData = this.commandsObj().personInfo(near[pick], 0);
      const ok = await this.ui.workbenches.runPersonInfo(
        domData,
        ["取消", "开战"],
      );
      if (ok) return near[pick];
    }
  },

  // ================= 随身物 地图 =================
  async mapItem(it: number): Promise<void> {
    const m = this.m;
    const itObj = m.item(it);
    let x: number;
    let y: number;
    if (m.isGaiden && it === 87) {
      // 外传「鳞之地图」对应萨尔瓦多第 16 章北方卑尔根 (#41) 线索，并非随机发现物
      const bergen = m.port(41);
      x = bergen.x;
      y = bergen.y;
    } else {
      const R = m.discovery(itObj.power);
      x = R.x;
      y = R.y;
    }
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
    const m = this.m, g = m.globals, message = this.c.message!, menu = this.c.menu!, rng = this.c.sys.rng;
    const types = (this.fleetTypes ??= this.c.menuItems!(MenuId.SCOUTED_FLEET_TYPES)), heads = (this.headNames ??= this.c.menuItems!(MenuId.COMPASS_HEADINGS));
    const nations = this.nations;
    for (;;) {
      const target = await this.scoutPick();
      if (target === null) return;
      if (target === "retry") continue;
      const P = m.person(target), F = m.fleet(P.fleet);
      let nat = P.face & PersonFace.NATION_MASK; if (nat === 6) nat = target % 6;
      let ty = P.fleet % 10; ty = ty ? Math.trunc(ty / 5) + 1 : 0;
      const a = g.portFlags, b = g.windCur;
      const spd = this.fleetSpeed(F, (a >> 3) & 7, a & SeaWind.STRENGTH_MASK, b & SeaWind.STRENGTH_MASK, (b >> 3) & 7);
      await this.ui.primitives.showInfoLines(() => {
        const dec = (bts: string): string => cleanText(bts);
        const gName = dec(P.givenName), fName = dec(P.familyName);
        const fullName = fName ? `${gName}·${fName}` : gName;
        const headName = dec(heads[F.dir] ?? "");
        const ships: string[] = [];
        for (let i = 0; i < 10; i++) {
          const Sl = fleetShipSlot(F, i);
          if ((Sl.flags & ShipSlotFlag.STATE_MASK) !== ShipSlotFlag.ACTIVE) continue;
          ships.push(dec(m.ship(Sl.ship).name));
        }
        const lines = [
          `提督：${fullName}`,
          `所属：${dec(nations[nat])} ${dec(types[ty])}`,
          `航速：${Math.trunc(spd / 2)} 节　航向：${headName}`,
          `舰船 (${ships.length})：${ships.join("、")}`,
        ];
        return { title: "侦察报告", lines };
      });
      if (Math.trunc(P.fleet / 10) !== 6 || P.fleet === 60) continue;
      let mx = 0;
      for (const id of partyMembers(m)) mx = Math.max(mx, m.person(id).getStats(2));
      if (rng.random(90) < mx) { this.b.crewSpeaks(); message(MessageId.SuspectedPirateFleet, nations[nat], types[ty]); await menu.waitPrompt(); this.ui.primitives.endTalk(); }
    }
  },

  async scoutPick(): Promise<number | null | "retry"> {
    const m = this.m, g = m.globals, F = heroFleet(m), printf = this.c.printf!, message = this.c.message!, menu = this.c.menu!;
    const pt = await this.ui.primitives.selectSeaWorldTarget(F.x, F.y, "请选择侦察目标");
    if (!pt) return null;
    const WORLD_W = SEA_WORLD_W;
    const wrapX = (v: number): number => ((v % WORLD_W) + WORLD_W) % WORLD_W;
    const probes = [
      [0, 0], [-1, 0], [0, -1], [-1, -1], [1, 0], [0, 1],
    ].map(([dx, dy]) => [wrapX(pt.wx + dx), pt.wy + dy]);
    for (const [tx, ty] of probes) {
      if (ty < 0 || ty >= SEA_WORLD_H) continue;
      for (let portId = 0; portId < WorldConst.TOTAL_PORTS; portId++) {
        const R = m.port(portId);
        if (wrapX(R.x) !== tx || R.y !== ty) continue;
        if (!(R.region & PortRegion.DISCOVERED)) continue;
        this.b.beginWideTalk(null);
        printf(this.SS.scPort, R.name);
        await menu.waitPrompt(); this.ui.primitives.endTalk();
        return "retry";
      }
      const P: number[] = [];
      for (let k = 0; k < WorldConst.TOTAL_FLEETS; k++) {
        const Fl = m.fleet(k);
        if (!(Fl.flags & FleetFlag.AT_SEA) || (Fl.flags & FleetFlag.IN_PORT) || Fl.admiral === null || Fl.admiral === g.hero) continue;
        if (wrapX(Fl.x) === tx && Fl.y === ty) P.push(Fl.admiral);
      }
      if (P.length === 1) return P[0];
      if (P.length > 1) {
        const pick = await this.b.listSel().select(0x8c, P);
        if (pick === -1) return "retry";
        return P[pick];
      }
    }
    this.b.beginWideTalk(null);
    message(MessageId.NoShipsVisible); await menu.waitPrompt(); this.ui.primitives.endTalk(); return "retry";
  },

  fleetSpeed(f: number | FleetView, wDir: number, wStr: number, cB: number, cA: number): number {
    const m = this.m, F = this.asFleet(f), P = m.person(F.admiral!);
    const lv = P.navLevel, sk = P.getStats(1), hd = F.dir;
    let best = 255, fore = 0;
    const k = Math.abs(wDir - hd), k2 = Math.abs(cA - hd), beat = k >= 3 && k <= 5;
    for (let i = 0; i < 10; i++) {
      const S = fleetShipSlot(F, i);
      if ((S.flags & ShipSlotFlag.STATE_MASK) !== ShipSlotFlag.ACTIVE) continue;
      const ship = m.ship(S.ship);
      if (!(ship.flags & ShipFlag.LARGE)) fore++;
      const t = m.shipType(ship.typeId);
      let v = Math.trunc((this.windFactor(k, t.buildLevel) * S.propulsion * wStr) / 150);
      v = Math.min(30, Math.trunc((v * lv) / 10) + v);
      v = Math.min(40, Math.trunc((v * sk) / 75));
      if (beat) v = Math.trunc((S.turn * v) / 100);
      if (v < best) best = v;
    }
    if (best < 2) best = 2;
    if (k2 === 0 || k2 === 1 || k2 >= 7) best = best + Math.min(40 - best, cB);
    else if (k2 >= 3 && k2 <= 5) best = best - Math.min(best - 1, cB);
    return !wStr && !fore ? 0 : best;
  },
} satisfies ThisType<SeaScene>;

export type ActionsMethods = typeof actionsMethods;
