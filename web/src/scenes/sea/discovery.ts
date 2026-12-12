// scenes/sea/discovery.ts — SeaScene: 发现物、海上遇敌与事件
// 这组方法由 sea.ts 的 mixinMethods 挂到 SeaScene.prototype 上； 方法里的 this 即 SeaScene（ThisType）。
import type { SeaScene } from "../sea.ts";
import { MessageId } from "../../text/message_ids.ts";
import { SEA_ENCOUNTERS } from "../../data/bin_json.ts";
import { withSaveBlocked } from "../../game/save_guard.ts";
import { appendTradeLog, heroFleet, heroShipSlot, WorldConst } from "../../model/world_helpers.ts";
import { PortRegion, DiscoveryFlag, ShipSlotFlag, Weather, GameConst } from "../../model/flags.ts";

export const discoveryMethods = {

  async discover(): Promise<void> {
    const m = this.m, F = heroFleet(m), rng = this.c.sys.rng;
    if (this.port !== null) return;
    const sight = Math.max(this.sight, 2);
    for (let i = 0; i < 10; i++) {
      const enc = m.runtime.seaEncounters[i];
      if (enc.x !== F.x || enc.y !== F.y) continue;
      await withSaveBlocked(this.c, async () => {
        enc.x = 0; enc.y = 0;
        await this.seaEvent(enc.eventId);
        this.monsterRead(i);
        m.runtime.seaEncounterIndex++;
      });
      return;
    }
    let skill = m.heroPerson().getStats(3);
    for (let i = 0; i < GameConst.PARTY_SLOTS; i++) { const n = m.partyCrew(i); if (n !== null && m.person(n).getStats(3) > skill) skill = m.person(n).getStats(3); }
    for (let portId = 0; portId < WorldConst.TOTAL_PORTS; portId++) {
      const R = m.port(portId);
      if (R.region & (PortRegion.DISCOVERED | PortRegion.HIDDEN)) continue;
      const x = R.x, y = R.y;
      if (!this.near(2, x, y)) {
        if (!this.inSight(sight, x, y)) continue;
        if (rng.random(200) >= skill) return;
      }
      appendTradeLog(m, this.c.rt!, 9, portId, 0, 0);
      R.region |= PortRegion.DISCOVERED;
      await this.found(0, portId);
      return;
    }
    for (let discId = 0; discId < WorldConst.TOTAL_DISCOVERIES; discId++) {
      const R = m.discovery(discId);
      if (R.flags & (DiscoveryFlag.SEEN_AT_SEA | DiscoveryFlag.FOUND)) continue;
      const x = R.x, y = R.y;
      if (!this.near(2, x, y)) {
        if (!this.inSight(sight, x, y)) continue;
        if (rng.random(200) >= skill) return;
      }
      R.flags |= DiscoveryFlag.SEEN_AT_SEA;
      await this.found(1, 0);
      return;
    }
  },

  near(r: number, x: number, y: number): boolean {
    const F = this.fleet, fx = this.wx(F), fy = this.wy(F);
    return Math.abs(this.wrapDeltaX(fx, x)) <= r && Math.abs(fy - y) <= r;
  },

  inSight(r: number, x: number, y: number): boolean {
    if ((this.m.globals.weather & Weather.KIND_MASK) === 3) return false;
    if (!this.near(r, x, y)) return false;
    return x >= this.worldViewX && x < this.worldViewX + 24 && y >= this.worldViewY && y < this.worldViewY + 24;
  },

  async found(kind: number, id: number): Promise<void> {
    const textOut = this.c.textOut!, printf = this.c.printf!, message = this.c.message!, menu = this.c.menu!, m = this.m;
    let fame = 50;
    this.decodeRegion(this.region);
    this.b.beginWideTalk(null);
    textOut.puts(this.SS.captain);
    if (kind === 0) {
      printf(this.SS.foundPort, m.port(id).name);
      fame = id >= WorldConst.NORMAL_PORTS ? 50 : 25 * m.portEconomy(id).regionGroup;
    } else textOut.puts(this.SS.foundVillage);
    if (fame) {
      const H = m.heroInfo();
      H.adventureFame = H.adventureFame + Math.min(50000 - H.adventureFame, fame);
      message(MessageId.AdventureFameIncreased, fame);
    }
    await menu.waitPrompt(); this.ui.primitives.endTalk();
  },

  monsterRead(i: number): void {
    const m = this.m, encounter = this.P.monster?.[m.runtime.seaEncounterIndex];
    if (encounter === undefined) return;
    const enc = m.runtime.seaEncounters[i];
    Object.assign(enc, encounter === null
      ? { x: 0, y: 0, eventId: 0 }
      : { x: encounter.x, y: encounter.y, eventId: SEA_ENCOUNTERS[encounter.event] });
  },

  async seaEvent(n: number): Promise<void> {
    const sys = this.c.sys, textOut = this.c.textOut!, message = this.c.message!, menu = this.c.menu!, sfx = this.c.sfx;
    if (this.seaEventFn(n)) {
      sfx?.voice(0x0c44); sfx?.note(0x30); await sys.waitTicks(30); sfx?.off(); await sys.waitTicks(20);
      sfx?.voice(0x0c44); sfx?.note(0x30); await sys.waitTicks(30); sfx?.off();
      this.b.beginWideTalk(null);
      textOut.puts(this.SS.seaEvent); await menu.waitPrompt(); this.ui.primitives.endTalk();
      for (let i = 0; i < 2; i++) {
        this.b.beginWideTalk(null);
        message((n + 255) * 2 + i); await menu.waitPrompt(); this.ui.primitives.endTalk();
      }
      this.seaPanel();
      sfx?.off();
    }
  },

  seaEventFn(n: number): 0 | 1 {
    const m = this.m, H = m.globals.hero;
    const other = (): number => { for (let i = 9; i >= 0; i--) if ((heroShipSlot(m, i).flags & ShipSlotFlag.STATE_MASK) === ShipSlotFlag.ACTIVE && m.crewSlot(i).captain !== H) return i; return -1; };
    const has = (i: number): boolean => (heroShipSlot(m, i).flags & ShipSlotFlag.STATE_MASK) === ShipSlotFlag.ACTIVE;
    switch (n) {
      case 0:
        for (let i = 0; i < 10; i++) if (has(i)) {
          const S = heroShipSlot(m, i), p = 25 * S.crew;
          S.crew = S.crew + Math.trunc(p / -100);
        }
        return 1;
      case 1: {
        for (const id of this.b.heroAndCrew()) { const P = m.person(id), cur = P.getStats(4); P.setStats(4, cur - Math.min(cur, 10)); }
        return 1;
      }
      case 2: {
        const i = other(); if (i < 0) return 0;
        this.removeShip(i);
        this.b.fleetRecalc();
        return 1;
      }
      case 3: return 1;
      case 4: {
        for (const slot of this.b.fleetSlots()) { const M = m.crewSlot(slot); M.morale = M.morale + Math.min(10, 100 - M.morale); }
        return 1;
      }
      case 5: { const i = other(); if (i < 0) return 0; const S = heroShipSlot(m, i); S.propulsion >>= 1; return 1; }
      case 6:
        for (let i = 0; i < 10; i++) if (has(i)) {
          const M = m.crewSlot(i);
          for (let k = 0; k < 5; k++) { M.setCargoGoods(k, null); M.setCargoAmts(k, 0); }
        }
        return 1;
      case 7:
        for (let i = 0; i < 10; i++) if (has(i)) { const M = m.crewSlot(i); M.morale = M.morale - Math.min(M.morale, 10); }
        return 1;
      case 8: {
        const i = other(); if (i < 0) return 0;
        const S = heroShipSlot(m, i); S.durability >>= 1; this.fleetDurability(heroFleet(m));
        return 1;
      }
      case 9: { const P = m.heroPerson(), v = P.getStats(7); P.setStats(7, v - Math.min(v, 30)); return 1; }
    }
    return 0;
  },
} satisfies ThisType<SeaScene>;

export type DiscoveryMethods = typeof discoveryMethods;
