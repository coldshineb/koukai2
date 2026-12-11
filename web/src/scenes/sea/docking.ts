// scenes/sea/docking.ts — SeaScene: 靠港、升级、委托与停船
// 这组方法由 sea.ts 的 mixinMethods 挂到 SeaScene.prototype 上； 方法里的 this 即 SeaScene（ThisType）。
import type { SeaScene } from "../sea.ts";
import { MessageId } from "../../text/message_ids.ts";
import { DOCK_OFFSETS, LANDING_OFFSETS, USED_SHIPYARD } from "../../data/sea_rules.ts";
import { DiscoveryFlag, SeaFlag2, SkillFlag } from "../../model/flags.ts";
import type { PersonView } from "../../model/schema_views.ts";
import { colonyEntry } from "../../game/list_rows.ts";
import { WorldConst, appendTradeLog, getPortEcoExtra, heroFleet, isWorldCellExplored, markExploreLocationNode, promoteUsedShipCache, shiftUsedShipCache } from "../../model/world_helpers.ts";
import { cleanText } from "../../text/text_util.ts";
import { nameItems } from "../../data/name_items.ts";
import { seaS16, seaUmin } from "./util.ts";
import type { SeaLandInfo } from "./types.ts";

export const dockingMethods = {

  // ================= 靠港 0fea:c0d9 = 1bf79 =================
  async dock(preferPortId: number | null = null): Promise<void> {
    const m = this.m, g = m.globals, F = this.fleet, T = DOCK_OFFSETS;
    let cx = (Math.trunc(this.wx(F) / 24) % 30) - 1, cy = (Math.trunc(this.wy(F) / 24) % 45) - 1;
    cx = cx < 0 ? 0 : cx > 0x1b ? 0x1b : cx; cy = cy < 0 ? 0 : cy > 0x2a ? 0x2a : cy;
    const rx = seaS16((this.wx(F) % 0x2d0) - 24 * cx), ry = seaS16(this.wy(F) - 24 * cy);
    const passes = preferPortId !== null ? [preferPortId, null] : [null];
    for (const targetId of passes) {
      for (const { dx, dy } of T) {
        const x = dx + rx, y = dy + ry;
        if (x < 0 || x >= 0x60 || y < 0 || y >= 0x60) continue;
        const t = this.map[y * 0x60 + x];
        if (t !== 0x74 && t !== 0x78) continue;
        const pid = this.portIdAt(this.wx(F) + dx, this.wy(F) + dy) & 0xff;
        if (targetId !== null && pid !== targetId) continue;
        g.port = pid;
        if (!(await this.askDock())) { g.port = 0xff; return; }
        g.seaFlags2 |= 0x20;
        this.resetDelegateRouteState(null);
        appendTradeLog(m, this.c.rt!, 0, g.daysAtSea, 0, 0, g.port);
        await this.arrival();
        await this.enter();
        if (targetId !== null) return;
      }
    }
  },

  portIdAt(x: number, y: number): number {
    const m = this.m;
    for (let i = 0; i < 0x82; i++) { const R = m.port(i); if (R.x === (x & 0xffff) && R.y === (y & 0xffff)) return i; }
    return 0xffff;
  },

  async askDock(): Promise<number> {
    const message = this.c.message!, menu = this.c.menu!, win = this.c.win!;
    this.b.crewSpeaks();
    message(MessageId.ConfirmDockAtPort, this.m.currentPort().name);
    const r = await menu.yesNo();
    await win.close();
    return r;
  },

  async arrival(): Promise<void> {
    const m = this.m, g = m.globals, rng = this.c.sys.rng, port = g.port;
    const R0 = m.port(port);
    R0.region |= 0x50;
    g.seaFlags2 |= 0x20;
    g.weather &= 0xc0;
    this.c.sfx?.off();
    const a = seaUmin(g.daysAtSea, 0x46), b2 = seaUmin(g.daysAtSea, 0x64);
    const g2 = Math.imul(b2, b2) & 0xffff, g1 = (Math.imul(a, a) << 1) & 0xffff;
    const H = m.heroPerson();
    if (this.levelUp(H, g1)) await this.levelMsg(H, 0);
    for (let k = 0; k < 0x1e; k++) {
      const n = m.partyCrew(k); if (n === 0xff) continue;
      const P = m.person(n), j = P.role;
      if (j === 2 || j === 3) { if (this.levelUp(P, g1)) await this.levelMsg(P, 1); }
      else if (this.levelUp(P, g2)) await this.levelMsg(P, 2);
    }
    this.locationBits();
    if (port >= 0x64) return;
    let si = 0; while (si < 3 && m.usedShipCache(si).port !== port) si++;
    if (si < 3) { promoteUsedShipCache(m, si); return; }
    shiftUsedShipCache(m);
    const c0 = m.usedShipCache(0);
    c0.port = port;
    for (let i = 0; i < 5; i++) c0.setShipTypes(i, 0xff);
    const E = m.portEconomy(port), yard = USED_SHIPYARD;
    const types = yard.typeIdsByRegion[getPortEcoExtra(E).shipRegion] ?? [];
    let di = 8;
    for (let i = 0; i < 8; i++) { const t = types[i]; if (t == null || ((10 * m.shipType(t).shipClass) & 0xffff) > E.industry) di--; }
    let k = 0;
    if (di) for (let n = 0; n < 3; n++) c0.setShipTypes(k++, types[rng.random(di) & 0xff] ?? 0xff);
    for (let n = 0; n < 2; n++) c0.setShipTypes(k++, yard.typeIdsByCommerce[rng.random(Math.floor(seaUmin(E.commerce, 0x2a8) / 0x28) + 1) & 0xff]);
  },

  levelUp(P: PersonView, g: number): number {
    const rng = this.c.sys.rng;
    let n = 0;
    P.navExp = (P.navExp + g) & 0xffff;
    for (;;) {
      const lv = P.navLevel, need = seaS16(Math.imul(seaUmin(lv, 0x12) * seaUmin(lv, 0x12), 0x1e));
      if (need > seaS16(P.navExp)) break;
      if (lv === 0x64) { P.navExp = 0; break; }
      n++; P.navExp = (P.navExp - need) & 0xffff; P.navLevel = lv + 1;
    }
    if (n) for (let i = 0; i < 4; i++) { const v = P.getStats(i); P.setStats(i, v + seaUmin(rng.random(3), (100 - v) & 0xffff)); }
    return n;
  },

  async levelMsg(P: PersonView, kind: number): Promise<void> {
    const m = this.m, sys = this.c.sys, textOut = this.c.textOut!, printf = this.c.printf!, menu = this.c.menu!, win = this.c.win!, rng = sys.rng;
    const p = this.b.crewSpeaks();
    textOut.puts(p !== 0xff && m.person(p).ref === P.ref ? this.SS.assistant : kind === 0 ? this.SS.captainT : P.givenName);
    textOut.puts(this.SS.levelUp);
    let up = 0;
    for (let i = 0; i < 3; i++) {
      const cur = P.getStats(i), v = seaUmin(rng.random(3), (100 - cur) & 0xffff) & 0xff;
      if (!v) continue;
      printf(this.SS.listSep, nameItems(this.c, "stats")[i] ?? "");
      P.setStats(i, cur + v); up = 1;
    }
    if (up) { textOut.puts(this.SS.rise); }
    this.c.sfx?.voice(0x0c2e); this.c.sfx?.note(0x3c);
    await sys.waitTicks(0x14);
    this.c.sfx?.off();
    await menu.waitPrompt(); await win.close();
  },

  locationBits(): void {
    const m = this.m, N = this.nodes;
    for (let i = 0; i < N.length; i++) {
      const x = Math.floor(N[i].x / 24), y = Math.trunc(N[i].y / 24);
      if (isWorldCellExplored(m, x, y)) markExploreLocationNode(m, i);
    }
  },

  async delegate(): Promise<0 | 1> {
    const m = this.m;
    let ok = 0;
    for (let i = 0; i < 0x1e; i++) {
      const n = m.partyCrew(i); if (n === 0xff) continue;
      if (m.person(n).role === 3) { if (m.person(n).skills & 0x10) ok = 1; break; }
    }
    if (!ok) { await this.crewSay(0x358, 0x357); return 0; }
    const si = await this.b.listSel().select(0x85, this.knownPorts());
    if (si < 0) return 0;
    const pid = this.c.persons![si] & 0xff, R = m.port(pid), F = heroFleet(m);
    this.resetDelegateRouteState(pid);
    F.destX = R.x; F.destY = R.y;
    F.routeFlags = 0x4000; F.mission = 0;
    m.globals.seaFlags2 = (m.globals.seaFlags2 & 0xdf) | 0x80;
    return 1;
  },

  knownPorts(): number {
    const m = this.m, P = this.c.persons!; let n = 0;
    for (let i = 0; i < 0x82; i++) if (m.port(i).region & 0x10) P[n++] = i;
    return n;
  },

  // ================= 现代 HUD 情境探测与一键行动辅助 =================
  nearbyDockPort(): number | null {
    const g = this.m.globals, F = this.fleet, T = DOCK_OFFSETS;
    if (!this.map || (g.seaFlags2 & SeaFlag2.LANDED_MASK)) return null;
    let cx = (Math.trunc(this.wx(F) / 24) % 30) - 1, cy = (Math.trunc(this.wy(F) / 24) % 45) - 1;
    cx = cx < 0 ? 0 : cx > 0x1b ? 0x1b : cx; cy = cy < 0 ? 0 : cy > 0x2a ? 0x2a : cy;
    const rx = seaS16((this.wx(F) % 0x2d0) - 24 * cx), ry = seaS16(this.wy(F) - 24 * cy);
    for (const { dx, dy } of T) {
      const x = dx + rx, y = dy + ry;
      if (x < 0 || x >= 0x60 || y < 0 || y >= 0x60) continue;
      const t = this.map[y * 0x60 + x];
      if (t !== 0x74 && t !== 0x78) continue;
      const pid = this.portIdAt(this.wx(F) + dx, this.wy(F) + dy) & 0xff;
      if (pid < WorldConst.TOTAL_PORTS) return pid;
    }
    return null;
  },

  nearbyLandInfo(): SeaLandInfo {
    const m = this.m, g = m.globals, F = this.fleet;
    if (g.seaFlags2 & SeaFlag2.LANDED_MASK) {
      return { landed: true, count: 1, validIndices: [0], discoveryName: "" };
    }
    if (!this.map) return { landed: false, count: 0, validIndices: [], discoveryName: "" };
    const rx = this.wx(F) - this.worldViewX, ry = this.wy(F) - this.worldViewY;
    const offsets = LANDING_OFFSETS;
    let cx = (Math.trunc(this.wx(F) / 24) % 30) - 1, cy = (Math.trunc(this.wy(F) / 24) % 45) - 1;
    cx = cx < 0 ? 0 : cx > 0x1b ? 0x1b : cx; cy = cy < 0 ? 0 : cy > 0x2a ? 0x2a : cy;
    const bx = seaS16((this.wx(F) % 0x2d0) - 24 * cx), by = seaS16(this.wy(F) - 24 * cy);
    const validIndices: number[] = [];
    let discoveryName = "";
    let idx = 0;
    for (let d = 0; d < 8; d++) {
      if (d < 2 ? !(ry > 0) : d < 4 ? !(rx < 0x16) : d < 6 ? !(ry < 0x16) : !(rx > 0)) continue;
      const x = rx + offsets[d].dx, y = ry + offsets[d].dy;
      const t = this.map[((y - ry + by) * 0x60 + (x - rx + bx)) & 0xffff] ?? 0;
      if (t === 0x41 || t === 0x49 || t === 0x51 || t === 0x59 || (t >= 0x7c && t < 0x80)) {
        validIndices.push(idx);
        if (!discoveryName) {
          const did = this.discNear(x, y);
          if (did !== 0xff) {
            const disc = m.discovery(did);
            if (disc.flags & (DiscoveryFlag.KNOWN | DiscoveryFlag.FOUND)) {
              discoveryName = colonyEntry(this.c, did).name;
            }
          }
        }
      }
      idx++;
    }
    return { landed: false, count: validIndices.length, validIndices, discoveryName };
  },

  canDelegate(): boolean {
    const m = this.m;
    if (m.globals.seaFlags2 & SeaFlag2.LANDED_MASK) return false;
    for (let i = 0; i < 0x1e; i++) {
      const n = m.partyCrew(i); if (n === 0xff) continue;
      if (m.person(n).role === 3) return Boolean(m.person(n).skills & SkillFlag.SURVEY);
    }
    return false;
  },

  delegatedPortName(): string {
    const m = this.m, g = m.globals;
    if (!(g.seaFlags2 & 0x80)) return "";
    const F = heroFleet(m);
    const pid = this.resolveDelegatedPortId(F);
    if (pid !== null) return cleanText(m.port(pid).name);
    for (let i = 0; i < WorldConst.TOTAL_PORTS; i++) {
      const P = m.port(i);
      if (P.x === F.destX && P.y === F.destY) return cleanText(P.name);
    }
    for (let i = 0; i < WorldConst.TOTAL_PORTS; i++) {
      const P = m.port(i);
      if (!(P.region & WorldConst.PORT_DISCOVERED_BIT)) continue;
      if (Math.abs(seaS16(P.x) - seaS16(F.destX)) <= 2 && Math.abs(seaS16(P.y) - seaS16(F.destY)) <= 2) {
        return cleanText(P.name);
      }
    }
    return "";
  },

  delegateToPort(portId: number): 0 | 1 {
    const m = this.m;
    if (!this.canDelegate()) return 0;
    if (portId < 0 || portId >= WorldConst.TOTAL_PORTS) return 0;
    const R = m.port(portId);
    if (!(R.region & WorldConst.PORT_DISCOVERED_BIT)) return 0;
    const F = heroFleet(m);
    this.resetDelegateRouteState(portId & 0xff);
    F.destX = R.x; F.destY = R.y;
    F.routeFlags = 0x4000; F.mission = 0;
    m.globals.seaFlags2 = (m.globals.seaFlags2 & 0xdf) | 0x80;
    return 1;
  },

  cancelDelegate(): void {
    this.m.globals.seaFlags2 &= ~0x80;
    this.resetDelegateRouteState(null);
    this.seaPanel();
  },

  // ================= 停船 / 出航 20ee3 =================
  async stopToggle(): Promise<void> {
    const g = this.m.globals;
    const stopped = Boolean(g.seaFlags2 & 0x20);
    await this.ui.stage.toggleSeaAnchor({
      stopped,
      stopText: cleanText(this.SS.stop) || "停船",
      moveText: cleanText(this.SS.move) || "出航",
      apply: () => {
        if (g.seaFlags2 & 0x20) g.seaFlags2 &= 0xdf;
        else { g.seaFlags2 = (g.seaFlags2 | 0x20) & 0x7f; this.resetDelegateRouteState(null); }
        this.seaPanel();
      },
    });
  },
} satisfies ThisType<SeaScene>;

export type DockingMethods = typeof dockingMethods;
