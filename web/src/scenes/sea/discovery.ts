// scenes/sea/discovery.ts — SeaScene: 发现物、海上遇敌与事件
// 这组方法由 sea.ts 的 mixinMethods 挂到 SeaScene.prototype 上； 方法里的 this 即 SeaScene（ThisType）。
import type { SeaScene } from "../sea.ts";
import { MessageId } from "../../text/message_ids.ts";
import { SEA_ENCOUNTERS } from "../../data/bin_json.ts";
import { appendTradeLog, getSeaEncounter, getSeaEncounterIndex, heroFleet, heroShipSlot, setSeaEncounterIndex } from "../../model/world_helpers.ts";
import { seaS16, seaUmin, seaUmax } from "./util.ts";

export const discoveryMethods = {

  // ================= 2e09:2f3d = 30fcd =================
  async discover(): Promise<void> {
    const m = this.m, F = heroFleet(m), rng = this.c.sys.rng;
    if (this.port !== 0xff) return;
    const sight = seaUmax(this.sight, 2);
    for (let i = 0; i < 10; i++) {
      const enc = getSeaEncounter(m, i);
      if (enc.x !== F.x || enc.y !== F.y) continue;
      enc.x = 0; enc.y = 0;
      await this.seaEvent(enc.eventId);
      this.monsterRead(i);
      setSeaEncounterIndex(m, (getSeaEncounterIndex(m) + 1) & 0xff);
      return;
    }
    let skill = m.heroPerson().getStats(3);
    for (let i = 0; i < 0x1e; i++) { const n = m.partyCrew(i); if (n !== 0xff && m.person(n).getStats(3) > skill) skill = m.person(n).getStats(3); }
    for (let di = 0; di < 0x82; di++) {
      const R = m.port(di);
      if (R.region & 0x30) continue;
      const x = seaS16(R.x), y = seaS16(R.y);
      if (!this.near(2, x, y)) {
        if (!this.inSight(sight, x, y)) continue;
        if (rng.random(0xc8) >= skill) return;
      }
      appendTradeLog(m, this.c.rt!, 9, di, 0, 0);
      R.region |= 0x10;
      await this.found(0, di);
      return;
    }
    for (let di = 0; di < 0x64; di++) {
      const R = m.discovery(di);
      if (R.flags & 0xc0) continue;
      const x = seaS16(R.x), y = seaS16(R.y);
      if (!this.near(2, x, y)) {
        if (!this.inSight(sight, x, y)) continue;
        if (rng.random(0xc8) >= skill) return;
      }
      R.flags |= 0x40;
      await this.found(1, 0);
      return;
    }
  },

  near(r: number, x: number, y: number): boolean {
    const F = this.fleet, fx = this.wx(F), fy = this.wy(F);
    return Math.abs(this.wrapDeltaX(fx, x)) <= r && Math.abs(fy - y) <= r;
  },

  inSight(r: number, x: number, y: number): boolean {
    if ((this.m.globals.weather & 15) === 3) return false;
    if (!this.near(r, x, y)) return false;
    return x >= this.worldViewX && x < this.worldViewX + 0x18 && y >= this.worldViewY && y < this.worldViewY + 0x18;
  },

  async found(kind: number, id: number): Promise<void> {
    const textOut = this.c.textOut!, printf = this.c.printf!, message = this.c.message!, win = this.c.win!, menu = this.c.menu!, m = this.m;
    let fame = 0x32;
    this.decodeRegion(this.region);
    if (!this.b.beginWideTalk(null)) win.open();
    textOut.puts(this.SS.captain);
    if (kind === 0) {
      printf(this.SS.foundPort, m.port(id).name);
      fame = id >= 0x64 ? 0x32 : (0x19 * m.portEconomy(id).regionGroup) & 0xffff;
    } else textOut.puts(this.SS.foundVillage);
    if (fame) {
      const H = m.heroInfo();
      H.adventureFame = H.adventureFame + seaUmin(50000 - H.adventureFame, fame);
      message(MessageId.AdventureFameIncreased, fame);
    }
    await menu.waitPrompt(); await win.close();
  },

  monsterRead(i: number): void {
    const m = this.m, encounter = this.P.monster?.[getSeaEncounterIndex(m)];
    if (encounter === undefined) return;
    const enc = getSeaEncounter(m, i);
    Object.assign(enc, encounter === null
      ? { x: 0, y: 0, eventId: 0 }
      : { x: encounter.x, y: encounter.y, eventId: SEA_ENCOUNTERS[encounter.event] });
  },

  async seaEvent(n: number): Promise<void> {
    const sys = this.c.sys, textOut = this.c.textOut!, message = this.c.message!, win = this.c.win!, menu = this.c.menu!, sfx = this.c.sfx;
    if (this.seaEventFn(n & 0xff)) {
      sfx?.voice(0x0c44); sfx?.note(0x30); await sys.waitTicks(0x1e); sfx?.off(); await sys.waitTicks(0x14);
      sfx?.voice(0x0c44); sfx?.note(0x30); await sys.waitTicks(0x1e); sfx?.off();
      if (!this.b.beginWideTalk(null)) win.open();
      textOut.puts(this.SS.seaEvent); await menu.waitPrompt(); await win.close();
      for (let i = 0; i < 2; i++) {
        if (!this.b.beginWideTalk(null)) win.open();
        message((((n & 0xff) + 0xff) * 2 + i) & 0xffff); await menu.waitPrompt(); await win.close();
      }
      this.seaPanel();
      sfx?.off();
    }
  },

  seaEventFn(n: number): 0 | 1 {
    const m = this.m, H = m.globals.hero;
    const other = (): number => { for (let i = 9; i >= 0; i--) if ((heroShipSlot(m, i).flags & 0x30) === 0x10 && m.crewSlot(i).captain !== H) return i; return -1; };
    const has = (i: number): boolean => (heroShipSlot(m, i).flags & 0x30) === 0x10;
    switch (n) {
      case 0:
        for (let i = 0; i < 10; i++) if (has(i)) {
          const S = heroShipSlot(m, i), p = seaS16(Math.imul(0x19, seaS16(S.crew)) & 0xffff);
          S.crew = S.crew + Math.trunc(p / -100);
        }
        return 1;
      case 1: {
        const cnt = this.b.captainPool(), L = this.c.persons!;
        for (let i = 0; i < cnt; i++) { const P = m.person(L[i] & 0xff), cur = P.getStats(4); P.setStats(4, cur - seaUmin(cur, 10)); }
        return 1;
      }
      case 2: {
        const i = other(); if (i < 0) return 0;
        const S = heroShipSlot(m, i), M = m.crewSlot(i);
        S.flags &= 0xef; m.person(M.captain).role = 6; M.captain = 0xff;
        return 1;
      }
      case 3: return 1;
      case 4: {
        const cnt = this.b.fleetShips(), L = this.c.persons!;
        for (let i = 0; i < cnt; i++) { const M = m.crewSlot(L[i] & 0xff); M.morale = M.morale + seaUmin(10, 100 - M.morale); }
        return 1;
      }
      case 5: { const i = other(); if (i < 0) return 0; const S = heroShipSlot(m, i); S.propulsion >>= 1; return 1; }
      case 6:
        for (let i = 0; i < 10; i++) if (has(i)) {
          const M = m.crewSlot(i);
          for (let k = 0; k < 5; k++) { M.setCargoGoods(k, 0xff); M.setCargoAmts(k, 0); }
        }
        return 1;
      case 7:
        for (let i = 0; i < 10; i++) if (has(i)) { const M = m.crewSlot(i); M.morale = M.morale - seaUmin(M.morale, 10); }
        return 1;
      case 8: {
        const i = other(); if (i < 0) return 0;
        const S = heroShipSlot(m, i); S.durability >>= 1; this.fleetDurability(heroFleet(m));
        return 1;
      }
      case 9: { const P = m.heroPerson(), v = P.getStats(7); P.setStats(7, v - seaUmin(v, 0x1e)); return 1; }
    }
    return 0;
  },
} satisfies ThisType<SeaScene>;

export type DiscoveryMethods = typeof discoveryMethods;
