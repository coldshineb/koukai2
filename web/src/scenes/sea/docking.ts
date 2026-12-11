// scenes/sea/docking.ts — SeaScene: 靠港、升级、委托与停船
// 这组方法由 sea.ts 的 mixinMethods 挂到 SeaScene.prototype 上； 方法里的 this 即 SeaScene（ThisType）。
import type { SeaScene } from "../sea.ts";
import { MessageId } from "../../text/message_ids.ts";
import { DOCK_OFFSETS, LANDING_OFFSETS, USED_SHIPYARD } from "../../data/sea_rules.ts";
import { DiscoveryFlag, SeaFlag2, SkillFlag, PortRegion, Weather, RouteFlag, GameConst } from "../../model/flags.ts";
import type { PersonView } from "../../model/schema_views.ts";
import { colonyEntry } from "../../game/list_rows.ts";
import { WorldConst, appendTradeLog, getPortEcoExtra, heroFleet, isWorldCellExplored, markExploreLocationNode, promoteUsedShipCache, shiftUsedShipCache } from "../../model/world_helpers.ts";
import { cleanText } from "../../text/text_util.ts";
import { nameItems } from "../../data/name_items.ts";
import type { SeaLandInfo } from "./types.ts";
import { SEA_CELL, SEA_CELL_ROWS, SEA_PAGE_W, SEA_PAGE_COLS, SEA_BUF_W, SEA_BUF_MAX_COL, SEA_BUF_MAX_ROW, isPlainTile, isSiteTile, isDockTile } from "../../data/sea_map.ts";

export const dockingMethods = {

  // 靠港
  async dock(preferPortId: number | null = null): Promise<void> {
    const m = this.m, g = m.globals, F = this.fleet, T = DOCK_OFFSETS;
    let cx = (Math.trunc(this.wx(F) / SEA_CELL) % SEA_PAGE_COLS) - 1, cy = (Math.trunc(this.wy(F) / SEA_CELL) % SEA_CELL_ROWS) - 1;
    cx = cx < 0 ? 0 : cx > SEA_BUF_MAX_COL ? SEA_BUF_MAX_COL : cx; cy = cy < 0 ? 0 : cy > SEA_BUF_MAX_ROW ? SEA_BUF_MAX_ROW : cy;
    const rx = (this.wx(F) % SEA_PAGE_W) - SEA_CELL * cx, ry = this.wy(F) - SEA_CELL * cy;
    const passes = preferPortId !== null ? [preferPortId, null] : [null];
    for (const targetId of passes) {
      for (const { dx, dy } of T) {
        const x = dx + rx, y = dy + ry;
        if (x < 0 || x >= SEA_BUF_W || y < 0 || y >= SEA_BUF_W) continue;
        const t = this.map[y * SEA_BUF_W + x];
        if (!isDockTile(t)) continue;
        const pid = this.portIdAt(this.wx(F) + dx, this.wy(F) + dy);
        if (pid === null || (targetId !== null && pid !== targetId)) continue;
        g.port = pid;
        if (!(await this.askDock())) { g.port = null; return; }
        g.seaFlags2 |= SeaFlag2.STOPPED;
        this.resetDelegateRouteState(null);
        appendTradeLog(m, this.c.rt!, 0, g.daysAtSea, 0, 0, g.port);
        await this.arrival();
        await this.enter();
        if (targetId !== null) return;
      }
    }
  },

  portIdAt(x: number, y: number): number | null {
    const m = this.m;
    for (let i = 0; i < WorldConst.TOTAL_PORTS; i++) { const R = m.port(i); if (R.x === x && R.y === y) return i; }
    return null;
  },

  async askDock(): Promise<number> {
    const message = this.c.message!, menu = this.c.menu!;
    this.b.crewSpeaks();
    message(MessageId.ConfirmDockAtPort, this.m.currentPort().name);
    const r = await menu.yesNo();
    this.ui.primitives.endTalk();
    return r;
  },

  async arrival(): Promise<void> {
    const m = this.m, g = m.globals, rng = this.c.sys.rng, port = g.port!;
    const R0 = m.port(port);
    R0.region |= (PortRegion.DISCOVERED | PortRegion.VISITED);
    g.seaFlags2 |= SeaFlag2.STOPPED;
    g.weather &= (Weather.PENDING | Weather.PROTECTED);
    this.c.sfx?.off();
    const a = Math.min(g.daysAtSea, 70), b2 = Math.min(g.daysAtSea, 100);
    const g2 = b2 * b2, g1 = (a * a) << 1;
    const H = m.heroPerson();
    if (this.levelUp(H, g1)) await this.levelMsg(H, 0);
    for (let k = 0; k < GameConst.PARTY_SLOTS; k++) {
      const n = m.partyCrew(k); if (n === null) continue;
      const P = m.person(n), j = P.role;
      if (j === 2 || j === 3) { if (this.levelUp(P, g1)) await this.levelMsg(P, 1); }
      else if (this.levelUp(P, g2)) await this.levelMsg(P, 2);
    }
    this.locationBits();
    if (port >= WorldConst.NORMAL_PORTS) return;
    let cacheIdx = 0; while (cacheIdx < 3 && m.usedShipCache(cacheIdx).port !== port) cacheIdx++;
    if (cacheIdx < 3) { promoteUsedShipCache(m, cacheIdx); return; }
    shiftUsedShipCache(m);
    const c0 = m.usedShipCache(0);
    c0.port = port;
    for (let i = 0; i < 5; i++) c0.setShipTypes(i, null);
    const E = m.portEconomy(port), yard = USED_SHIPYARD;
    const types = yard.typeIdsByRegion[getPortEcoExtra(E).shipRegion] ?? [];
    let typeCount = 8;
    for (let i = 0; i < 8; i++) { const t = types[i]; if (t == null || (10 * m.shipType(t).shipClass) > E.industry) typeCount--; }
    let k = 0;
    if (typeCount) for (let n = 0; n < 3; n++) c0.setShipTypes(k++, types[rng.random(typeCount)] ?? null);
    for (let n = 0; n < 2; n++) c0.setShipTypes(k++, yard.typeIdsByCommerce[rng.random(Math.floor(Math.min(E.commerce, 680) / 40) + 1)]);
  },

  levelUp(P: PersonView, g: number): number {
    const rng = this.c.sys.rng;
    let n = 0;
    P.navExp = P.navExp + g;
    for (;;) {
      const lv = P.navLevel, need = Math.min(lv, 18) * Math.min(lv, 18) * 30;
      if (need > P.navExp) break;
      if (lv === 100) { P.navExp = 0; break; }
      n++; P.navExp = P.navExp - need; P.navLevel = lv + 1;
    }
    if (n) for (let i = 0; i < 4; i++) { const v = P.getStats(i); P.setStats(i, v + Math.min(rng.random(3), 100 - v)); }
    return n;
  },

  async levelMsg(P: PersonView, kind: number): Promise<void> {
    const m = this.m, sys = this.c.sys, textOut = this.c.textOut!, printf = this.c.printf!, menu = this.c.menu!, rng = sys.rng;
    const p = this.b.crewSpeaks();
    textOut.puts(p !== 0xff && m.person(p).ref === P.ref ? this.SS.assistant : kind === 0 ? this.SS.captainT : P.givenName);
    textOut.puts(this.SS.levelUp);
    let up = 0;
    for (let i = 0; i < 3; i++) {
      const cur = P.getStats(i), v = Math.min(rng.random(3), 100 - cur);
      if (!v) continue;
      printf(this.SS.listSep, nameItems(this.c, "stats")[i] ?? "");
      P.setStats(i, cur + v); up = 1;
    }
    if (up) { textOut.puts(this.SS.rise); }
    this.c.sfx?.voice(0x0c2e); this.c.sfx?.note(0x3c);
    await sys.waitTicks(20);
    this.c.sfx?.off();
    await menu.waitPrompt(); this.ui.primitives.endTalk();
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
    for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
      const n = m.partyCrew(i); if (n === null) continue;
      if (m.person(n).role === 3) { if (m.person(n).skills & SkillFlag.SURVEY) ok = 1; break; }
    }
    if (!ok) { await this.crewSay(0x358, 0x357); return 0; }
    const ports = this.knownPorts();
    const pick = await this.b.listSel().select(0x85, ports);
    if (pick < 0) return 0;
    const pid = ports[pick], R = m.port(pid), F = heroFleet(m);
    this.resetDelegateRouteState(pid);
    F.destX = R.x; F.destY = R.y;
    F.routeFlags = RouteFlag.NEEDS_ROUTE; F.mission = 0;
    m.globals.seaFlags2 = (m.globals.seaFlags2 & ~SeaFlag2.STOPPED) | SeaFlag2.DELEGATED;
    return 1;
  },

  // 去过的港口
  knownPorts(): number[] {
    const m = this.m, L: number[] = [];
    for (let i = 0; i < WorldConst.TOTAL_PORTS; i++) if (m.port(i).region & PortRegion.DISCOVERED) L.push(i);
    return L;
  },

  // ================= 现代 HUD 情境探测与一键行动辅助 =================
  nearbyDockPort(): number | null {
    const g = this.m.globals, F = this.fleet, T = DOCK_OFFSETS;
    if (!this.map || (g.seaFlags2 & SeaFlag2.LANDED_MASK)) return null;
    let cx = (Math.trunc(this.wx(F) / SEA_CELL) % SEA_PAGE_COLS) - 1, cy = (Math.trunc(this.wy(F) / SEA_CELL) % SEA_CELL_ROWS) - 1;
    cx = cx < 0 ? 0 : cx > SEA_BUF_MAX_COL ? SEA_BUF_MAX_COL : cx; cy = cy < 0 ? 0 : cy > SEA_BUF_MAX_ROW ? SEA_BUF_MAX_ROW : cy;
    const rx = (this.wx(F) % SEA_PAGE_W) - SEA_CELL * cx, ry = this.wy(F) - SEA_CELL * cy;
    for (const { dx, dy } of T) {
      const x = dx + rx, y = dy + ry;
      if (x < 0 || x >= SEA_BUF_W || y < 0 || y >= SEA_BUF_W) continue;
      const t = this.map[y * SEA_BUF_W + x];
      if (!isDockTile(t)) continue;
      const pid = this.portIdAt(this.wx(F) + dx, this.wy(F) + dy);
      if (pid !== null && pid < WorldConst.TOTAL_PORTS) return pid;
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
    let cx = (Math.trunc(this.wx(F) / SEA_CELL) % SEA_PAGE_COLS) - 1, cy = (Math.trunc(this.wy(F) / SEA_CELL) % SEA_CELL_ROWS) - 1;
    cx = cx < 0 ? 0 : cx > SEA_BUF_MAX_COL ? SEA_BUF_MAX_COL : cx; cy = cy < 0 ? 0 : cy > SEA_BUF_MAX_ROW ? SEA_BUF_MAX_ROW : cy;
    const offsetX = (this.wx(F) % SEA_PAGE_W) - SEA_CELL * cx, offsetY = this.wy(F) - SEA_CELL * cy;
    const validIndices: number[] = [];
    let discoveryName = "";
    let idx = 0;
    for (let d = 0; d < 8; d++) {
      if (d < 2 ? !(ry > 0) : d < 4 ? !(rx < 22) : d < 6 ? !(ry < 22) : !(rx > 0)) continue;
      const x = rx + offsets[d].dx, y = ry + offsets[d].dy;
      const t = this.map[(y - ry + offsetY) * SEA_BUF_W + (x - rx + offsetX)] ?? 0;
      if (isPlainTile(t) || isSiteTile(t)) {
        validIndices.push(idx);
        if (!discoveryName) {
          const did = this.discNear(x, y);
          if (did !== null) {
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
    for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
      const n = m.partyCrew(i); if (n === null) continue;
      if (m.person(n).role === 3) return Boolean(m.person(n).skills & SkillFlag.SURVEY);
    }
    return false;
  },

  delegatedPortName(): string {
    const m = this.m, g = m.globals;
    if (!(g.seaFlags2 & SeaFlag2.DELEGATED)) return "";
    const F = heroFleet(m);
    const pid = this.resolveDelegatedPortId(F);
    if (pid !== null) return cleanText(m.port(pid).name);
    for (let i = 0; i < WorldConst.TOTAL_PORTS; i++) {
      const P = m.port(i);
      if (P.x === F.destX && P.y === F.destY) return cleanText(P.name);
    }
    for (let i = 0; i < WorldConst.TOTAL_PORTS; i++) {
      const P = m.port(i);
      if (!(P.region & PortRegion.DISCOVERED)) continue;
      if (Math.abs(P.x - F.destX) <= 2 && Math.abs(P.y - F.destY) <= 2) {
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
    if (!(R.region & PortRegion.DISCOVERED)) return 0;
    const F = heroFleet(m);
    this.resetDelegateRouteState(portId);
    F.destX = R.x; F.destY = R.y;
    F.routeFlags = RouteFlag.NEEDS_ROUTE; F.mission = 0;
    m.globals.seaFlags2 = (m.globals.seaFlags2 & ~SeaFlag2.STOPPED) | SeaFlag2.DELEGATED;
    return 1;
  },

  cancelDelegate(): void {
    this.m.globals.seaFlags2 &= ~SeaFlag2.DELEGATED;
    this.resetDelegateRouteState(null);
    this.seaPanel();
  },

  // 停船 / 出航
  async stopToggle(): Promise<void> {
    const g = this.m.globals;
    const stopped = Boolean(g.seaFlags2 & SeaFlag2.STOPPED);
    await this.ui.stage.toggleSeaAnchor({
      stopped,
      stopText: cleanText(this.SS.stop) || "停船",
      moveText: cleanText(this.SS.move) || "出航",
      apply: () => {
        if (g.seaFlags2 & SeaFlag2.STOPPED) g.seaFlags2 &= ~SeaFlag2.STOPPED;
        else { g.seaFlags2 = (g.seaFlags2 | SeaFlag2.STOPPED) & ~SeaFlag2.DELEGATED; this.resetDelegateRouteState(null); }
        this.seaPanel();
      },
    });
  },
} satisfies ThisType<SeaScene>;

export type DockingMethods = typeof dockingMethods;
