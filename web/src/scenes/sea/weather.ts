// scenes/sea/weather.ts — SeaScene: 每日事件与天候
// 这组方法由 sea.ts 的 mixinMethods 挂到 SeaScene.prototype 上； 方法里的 this 即 SeaScene（ThisType）。
import type { SeaScene } from "../sea.ts";
import { MessageId } from "../../text/message_ids.ts";
import { WeatherHazard, WeatherRisk } from "../../data/bin_json.ts";
import type { CrewSlotView, FleetView, PersonView } from "../../model/schema_views.ts";
import { fleetShipSlot, heroFleet, heroShipSlot, setPartySalaryUnit } from "../../model/world_helpers.ts";
import { Weather, Portrait, PersonFace, PersonTrait, EndingCode, SeaFlag2, ShipSlotFlag, ShipFlag, SeaWind, FleetFlag, SeaItemFlag, GameConst } from "../../model/flags.ts";

export const weatherMethods = {

  // 每日 (只在海上)
  async seaDaily(): Promise<void> {
    if (this.port !== null) return;
    this.foodDaily(); this.waterDaily();
    await this.rats(); await this.scurvy(); await this.lost();
  },

  async rats(): Promise<void> {
    const m = this.m;
    if (!(m.globals.weather & Weather.RATS)) await this.ratsStart();
    if (m.globals.weather & Weather.RATS) for (let i = 0; i < 10; i++) if (this.present(i)) { const M = m.crewSlot(i); M.food = M.food - Math.min(10, M.food); }
  },

  async ratsStart(): Promise<void> {
    const m = this.m, g = m.globals, H = m.heroPerson(), rng = this.c.sys.rng, luck = H.getStats(7), navLevel = H.navLevel;
    if (g.weather & Weather.RATS || this.seaItemFlags & SeaItemFlag.CAT || g.daysAtSea <= 30) return;
    if (rng.random(Math.trunc(navLevel / 5) + 2)) return;
    if (rng.random(105) <= luck) return;
    await this.seaNotice(0x39, 0x1d9);
    g.weather |= Weather.RATS;
  },

  async seaNotice(pic: number, msg: number): Promise<void> {
    const message = this.c.message!, menu = this.c.menu!;
    const eventArtUrl = this.ui.primitives.resolveEventArtUrl("GRAPH.DAT", pic);
    this.clearCache();
    this.b.crewSpeaks();
    message(msg);
    if (eventArtUrl) this.ui.primitives.setDialogEventArtUrl(eventArtUrl);
    await menu.waitPrompt();
    this.ui.primitives.endTalk();
  },

  async scurvy(): Promise<void> {
    const m = this.m, g = m.globals, rng = this.c.sys.rng;
    if (!(g.weather & Weather.SCURVY)) {
      if (g.daysAtSea > 60 && rng.random(105) > m.heroPerson().getStats(7)) { await this.seaNotice(0x3b, 0x1da); g.weather |= Weather.SCURVY; }
    }
    if (g.weather & Weather.SCURVY) for (let i = 0; i < 10; i++) {
      if (!this.present(i)) continue;
      const S = heroShipSlot(m, i), P = m.person(m.crewSlot(i).captain);
      const v = rng.random(2) + Math.trunc((100 - P.getStats(2)) / 5);
      S.crew = S.crew - Math.min(v, S.crew);
    }
  },

  async lost(): Promise<void> {
    const m = this.m, palette = this.c.palette!, message = this.c.message!, menu = this.c.menu!;
    let n = 0, crew = 0;
    for (let i = 0; i < 10; i++) if (this.present(i)) { crew = crew + heroShipSlot(m, i).crew; n++; }
    if (crew && n) return;
    if (palette.ending) return;
    this.b.beginWideTalk(null);
    message(n ? 0x1ba : 0x1ba + 0x87); await menu.waitPrompt(); this.ui.primitives.endTalk();
    await palette.fadeBlack();
    palette.ending = EndingCode.BAD_NO_CREW;
  },

  // 天候（海上部分）
  async weatherStart(): Promise<void> {
    const m = this.m, g = m.globals, rng = this.c.sys.rng, [w, c] = this.clock!.windAt(heroFleet(m));
    if (!(w.risk & WeatherRisk.Hazard)) return;
    let best = m.heroPerson().getStats(7);
    for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
      const n = m.partyCrew(i); if (n === null) continue;
      const P = m.person(n), job = P.role;
      if ((job === 3 || job === 5) && P.getStats(7) > best) best = P.getStats(7);
    }
    let sum = 0, cnt = 0;
    for (let i = 0; i < 10; i++) if (this.present(i)) { sum += m.crewSlot(i).figurehead; cnt++; }
    if (rng.random(155) <= best + 50) return;
    if (rng.random(11) <= Math.floor(sum / cnt)) return;
    if (w.risk & WeatherRisk.Overboard) await this.overboard();
    switch (c.hazard) {
      case WeatherHazard.Storm: if (rng.random(7) + 3 >= (g.portFlags & SeaWind.STRENGTH_MASK) && !g.stormCooldown) { await this.weatherBegin(0x154, WeatherHazard.Storm); this.stormSound(); } break;
      case WeatherHazard.Calm: if (rng.random(6) >= (g.portFlags & SeaWind.STRENGTH_MASK)) await this.weatherBegin(0x158, WeatherHazard.Calm); break;
      case WeatherHazard.Fog: if (!rng.random(10) && rng.random(6) >= (g.portFlags & SeaWind.STRENGTH_MASK)) await this.weatherBegin(0x15c, WeatherHazard.Fog); break;
    }
  },

  async overboard(): Promise<void> {
    const m = this.m, rng = this.c.sys.rng;
    for (let i = 0; i < 10; i++) {
      const M = m.crewSlot(i);
      if (!this.present(i) || M.captain === m.globals.hero) continue;
      const P = m.person(M.captain);
      if (rng.random(100) <= P.getStats(7)) continue;
      if (!(P.portrait & Portrait.COMPOSED)) continue;
      this.dropShip(i, M);
      await this.shipLostMsg(i);
      return;
    }
  },

  dropShip(i: number, M: CrewSlotView): void {
    const m = this.m, c = M.captain;
    for (let k = 0; k < GameConst.PARTY_SLOTS; k++) if (m.partyCrew(k) === c) {
      m.setPartyCrew(k, null);
      const P = m.person(c); P.stayPort = null; P.face &= ~PersonFace.ACTIVE;
      break;
    }
    this.removeShip(i);
  },

  removeShip(i: number): void {
    this.b.removeShip(i);
  },

  async shipLostMsg(i: number): Promise<void> {
    if (this.port !== null) return;
    const message = this.c.message!, m = this.m, ship = m.ship(i);
    const p = this.b.crewSpeaks();
    message(p !== 0xff && (m.person(p).flags & PersonTrait.ALT_VOICE) ? 0x151 : 0x150, ship.name);
    await this.c.menu!.waitPrompt(); this.ui.primitives.endTalk();
  },

  watcher(): number | null {
    const m = this.m; let a: number | null = null, b: number | null = null;
    let pa: PersonView | null = null, pb: PersonView | null = null;
    for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
      const n = m.partyCrew(i); if (n === null) continue;
      const P = m.person(n), j = P.role;
      if (j === 3) { pa = P; a = n; } else if (j === 5) { pb = P; b = n; }
    }
    if (b === null && a === null) return null;
    if (b === null) return a;
    if (a !== null && pb!.getStats(3) < pa!.getStats(3)) return a;
    return b;
  },

  async weatherBegin(msg: number, kind: number): Promise<void> {
    const m = this.m, g = m.globals, message = this.c.message!, menu = this.c.menu!;
    const watcher = this.watcher();
    g.weather = (g.weather & ~Weather.KIND_MASK) | kind | Weather.PENDING;
    if (watcher === null) return;
    const P = m.person(watcher);
    if (this.c.sys.rng.random(100) > P.getStats(3)) return;
    if (this.port !== null) return;
    this.b.talkPerson(watcher);
    if (P.getStats(2) < 70) msg += 2;
    message(P.flags & PersonTrait.ALT_VOICE ? msg + 1 : msg);
    await menu.waitPrompt(); this.ui.primitives.endTalk();
  },

  async crewSay(m0: number, m1: number, eventPic: number | null = null): Promise<void> {
    const message = this.c.message!, menu = this.c.menu!, m = this.m;
    const eventArtUrl = eventPic !== null ? this.ui.primitives.resolveEventArtUrl("GRAPH.DAT", eventPic) : null;
    if (eventPic !== null) {
      this.clearCache();
    }
    const p = this.b.crewSpeaks();
    message(p !== 0xff && (m.person(p).flags & PersonTrait.ALT_VOICE) ? m1 : m0);
    if (eventArtUrl) this.ui.primitives.setDialogEventArtUrl(eventArtUrl);
    await menu.waitPrompt(); this.ui.primitives.endTalk();
  },

  async weatherOngoing(): Promise<void> {
    const m = this.m, g = m.globals;
    if (g.weather & Weather.PENDING) {
      const msgId = ((g.weather & Weather.KIND_MASK) + 0xaf) * 2;
      await this.crewSay(msgId, msgId + 1, (g.weather & Weather.KIND_MASK) === 1 ? 0x3a : null);
      g.weather = (g.weather & ~Weather.PENDING) | Weather.PROTECTED;
    }
    switch (g.weather & Weather.KIND_MASK) {
      case 1: await this.storm(); break;
      case 2: await this.calm(); break;
      case 3: await this.fog(); break;
    }
    this.c.palette!.selectTimePalette(this.time, true, g.weather);
  },

  async storm(): Promise<void> {
    const m = this.m, g = m.globals, sys = this.c.sys, palette = this.c.palette!, message = this.c.message!, menu = this.c.menu!, rng = sys.rng, F = heroFleet(m);
    if (!(g.seaFlags2 & SeaFlag2.LANDED_MASK)) {
      for (let i = 0; i < 10; i++) {
        const M = m.crewSlot(i), S = heroShipSlot(m, i);
        if ((S.flags & ShipSlotFlag.STATE_MASK) !== ShipSlotFlag.ACTIVE) continue;
        const P = m.person(M.captain), ship = m.ship(S.ship);
        const divisor = Math.floor(P.navLevel / 5) + 3;
        let damage = Math.min(10, Math.trunc((100 - P.getStats(1)) / divisor) + 1);
        damage = damage + rng.random(2);
        if (!(ship.flags & ShipFlag.STORMPROOF)) damage = 5 * damage;
        S.durability -= Math.min(S.durability, damage);
        const h = Math.trunc(damage / 2);
        S.propulsion -= Math.min(S.propulsion, h);
        S.turn -= Math.min(S.turn, h);
        const mx = Math.max(m.shipType(ship.typeId).durability >> 2, S.maxDurability - 1);
        S.maxDurability = mx;
        S.durability = Math.min(mx, S.durability);
        if (S.durability) continue;
        if (M.captain === g.hero) { await palette.fadeBlack(); palette.ending = EndingCode.BAD_STORM; return; }
        const cap = M.captain, Pc = m.person(cap);
        if (!(Pc.portrait & Portrait.COMPOSED)) {
          let k = 0; while (k < GameConst.PARTY_SLOTS && m.partyCrew(k) !== cap) k++;
          if (k < 30) m.setPartyCrew(k, null);
          const p = this.b.crewSpeaks();
          message(p !== 0xff && (m.person(p).flags & PersonTrait.ALT_VOICE) ? 0x167 : 0x166, m.ship(S.ship).name);
          message(MessageId.RescueSurvivor, Pc.givenName);
          if (k < 30) m.setPartyCrew(k, cap); else setPartySalaryUnit(m, 0, cap);
          this.removeShip(i);
        } else {
          this.dropShip(i, M);
          const p = this.b.crewSpeaks();
          message(p !== 0xff && (m.person(p).flags & PersonTrait.ALT_VOICE) ? 0x167 : 0x166, m.ship(S.ship).name);
        }
        await menu.waitPrompt(); this.ui.primitives.endTalk();
      }
      this.fleetDurability(F);
    }
    g.portFlags |= SeaWind.STRENGTH_MASK;
    if (!(g.weather & Weather.PROTECTED) && (!rng.random(8) || !(g.portFlags & SeaWind.WEATHER_ZONE))) {
      this.c.sfx?.off();
      g.weather &= ~Weather.KIND_MASK;
      await this.crewSay(0x168, 0x169); 
    }
    this.seaPanel();
  },

  fleetDurability(f: number | FleetView): void {
    const F = this.asFleet(f); let sum = 0;
    for (let i = 0; i < 10; i++) { const S = fleetShipSlot(F, i); if ((S.flags & ShipSlotFlag.STATE_MASK) === ShipSlotFlag.ACTIVE) sum += S.durability; }
    F.strength = Math.trunc((sum + 4) / 5);
    if (!sum) F.flags &= ~FleetFlag.AT_SEA;
  },

  async calm(): Promise<void> {
    const g = this.m.globals, rng = this.c.sys.rng, [w] = this.clock!.windAt(heroFleet(this.m));
    if (!(g.weather & Weather.PROTECTED) && !rng.random(20) && w.strength) {
      g.weather &= ~Weather.KIND_MASK;
      await this.crewSay(0x16a, 0x16b); 
    }
    g.portFlags &= ~SeaWind.STRENGTH_MASK;
  },

  async fog(): Promise<void> {
    const g = this.m.globals, rng = this.c.sys.rng, message = this.c.message!, menu = this.c.menu!;
    if (g.weather & Weather.PROTECTED) return;
    if (rng.random(30) && (g.portFlags & SeaWind.WEATHER_ZONE)) return;
    g.weather &= ~Weather.KIND_MASK;
    this.b.crewSpeaks(); message(MessageId.FogCleared); await menu.waitPrompt(); this.ui.primitives.endTalk(); 
  },
} satisfies ThisType<SeaScene>;

export type WeatherMethods = typeof weatherMethods;
