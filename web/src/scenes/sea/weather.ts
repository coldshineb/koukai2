// scenes/sea/weather.ts — SeaScene: 每日事件与天候
// 这组方法由 sea.ts 的 mixinMethods 挂到 SeaScene.prototype 上； 方法里的 this 即 SeaScene（ThisType）。
import type { SeaScene } from "../sea.ts";
import { MessageId } from "../../text/message_ids.ts";
import { WeatherHazard, WeatherRisk } from "../../data/bin_json.ts";
import type { CrewSlotView, FleetView, PersonView } from "../../model/schema_views.ts";
import { fleetShipSlot, heroFleet, heroShipSlot, setPartySalaryUnit } from "../../model/world_helpers.ts";
import { seaS16, seaUmin, seaUmax } from "./util.ts";

export const weatherMethods = {

  // ================= 每日 195b6 (只在海上) =================
  async seaDaily(): Promise<void> {
    if (this.port !== 0xff) return;
    this.foodDaily(); this.waterDaily();
    await this.rats(); await this.scurvy(); await this.lost();
  },

  async rats(): Promise<void> {
    const m = this.m;
    if (!(m.globals.weather & 0x10)) await this.ratsStart();
    if (m.globals.weather & 0x10) for (let i = 0; i < 10; i++) if (this.present(i)) { const M = m.crewSlot(i); M.food = M.food - seaUmin(10, M.food); }
  },

  async ratsStart(): Promise<void> {
    const m = this.m, g = m.globals, H = m.heroPerson(), rng = this.c.sys.rng, di = H.getStats(7), si = H.navLevel;
    if (g.weather & 0x10 || this.seaItemFlags & 0x40 || g.daysAtSea <= 0x1e) return;
    if (rng.random(Math.trunc(si / 5) + 2)) return;
    if (rng.random(0x69) <= di) return;
    await this.seaNotice(0x39, 0x1d9);
    g.weather |= 0x10;
  },

  async seaNotice(pic: number, msg: number): Promise<void> {
    const message = this.c.message!, menu = this.c.menu!, win = this.c.win!;
    const eventArtUrl = this.ui.primitives.resolveEventArtUrl("GRAPH.DAT", pic);
    this.clearCache();
    this.b.crewSpeaks();
    message(msg);
    if (eventArtUrl) this.ui.primitives.setDialogEventArtUrl(eventArtUrl);
    await menu.waitPrompt();
    await win.close();
  },

  async scurvy(): Promise<void> {
    const m = this.m, g = m.globals, rng = this.c.sys.rng;
    if (!(g.weather & 0x20)) {
      if (g.daysAtSea > 0x3c && rng.random(0x69) > m.heroPerson().getStats(7)) { await this.seaNotice(0x3b, 0x1da); g.weather |= 0x20; }
    }
    if (g.weather & 0x20) for (let i = 0; i < 10; i++) {
      if (!this.present(i)) continue;
      const S = heroShipSlot(m, i), P = m.person(m.crewSlot(i).captain);
      const v = (rng.random(2) + Math.trunc((100 - P.getStats(2)) / 5)) & 0xffff;
      S.crew = S.crew - seaUmin(v, S.crew);
    }
  },

  async lost(): Promise<void> {
    const m = this.m, palette = this.c.palette!, message = this.c.message!, menu = this.c.menu!, win = this.c.win!;
    let n = 0, crew = 0;
    for (let i = 0; i < 10; i++) if (this.present(i)) { crew = (crew + heroShipSlot(m, i).crew) & 0xffff; n++; }
    if (crew && n) return;
    if (palette.ending) return;
    if (!this.b.beginWideTalk(null)) win.open();
    message(n ? 0x1ba : 0x1ba + 0x87); await menu.waitPrompt(); await win.close();
    await palette.fadeBlack();
    palette.ending = 0x19;
  },

  // ================= 天候 (1a011 的海上部分) =================
  async weatherStart(): Promise<void> {
    const m = this.m, g = m.globals, rng = this.c.sys.rng, [w, c] = this.clock!.windAt(heroFleet(m));
    if (!(w.risk & WeatherRisk.Hazard)) return;
    let best = m.heroPerson().getStats(7);
    for (let i = 0; i < 0x1e; i++) {
      const n = m.partyCrew(i); if (n === 0xff) continue;
      const P = m.person(n), job = P.role;
      if ((job === 3 || job === 5) && P.getStats(7) > best) best = P.getStats(7);
    }
    let sum = 0, cnt = 0;
    for (let i = 0; i < 10; i++) if (this.present(i)) { sum += m.crewSlot(i).figurehead; cnt++; }
    if (rng.random(0x9b) <= best + 0x32) return;
    if (rng.random(0x0b) <= Math.floor(sum / cnt)) return;
    if (w.risk & WeatherRisk.Overboard) await this.overboard();
    switch (c.hazard) {
      case WeatherHazard.Storm: if (rng.random(7) + 3 >= (g.portFlags & 7) && !g.stormCooldown) { await this.weatherBegin(0x154, WeatherHazard.Storm); this.stormSound(); } break;
      case WeatherHazard.Calm: if (rng.random(6) >= (g.portFlags & 7)) await this.weatherBegin(0x158, WeatherHazard.Calm); break;
      case WeatherHazard.Fog: if (!rng.random(10) && rng.random(6) >= (g.portFlags & 7)) await this.weatherBegin(0x15c, WeatherHazard.Fog); break;
    }
  },

  async overboard(): Promise<void> {
    const m = this.m, rng = this.c.sys.rng;
    for (let i = 0; i < 10; i++) {
      const M = m.crewSlot(i);
      if (!this.present(i) || M.captain === m.globals.hero) continue;
      const P = m.person(M.captain);
      if (rng.random(100) <= P.getStats(7)) continue;
      if (!(P.portrait & 0xc000)) continue;
      this.dropShip(i, M);
      await this.shipLostMsg(i);
      return;
    }
  },

  dropShip(i: number, M: CrewSlotView): void {
    const m = this.m, c = M.captain;
    for (let k = 0; k < 0x1e; k++) if (m.partyCrew(k) === c) {
      m.setPartyCrew(k, 0xff);
      const P = m.person(c); P.stayPort = 0xff; P.face &= 0xdf;
      break;
    }
    this.removeShip(i);
  },

  removeShip(i: number): void {
    this.b.removeShip(i);
  },

  async shipLostMsg(i: number): Promise<void> {
    if (this.port !== 0xff) return;
    const message = this.c.message!, m = this.m, ship = m.ship(i);
    const p = this.b.crewSpeaks();
    message(p !== 0xff && (m.person(p).flags & 8) ? 0x151 : 0x150, ship.name);
    await this.c.menu!.waitPrompt(); await this.c.win!.close();
  },

  watcher(): number {
    const m = this.m; let a = 0xffff, b = 0xffff;
    let pa: PersonView | null = null, pb: PersonView | null = null;
    for (let i = 0; i < 0x1e; i++) {
      const n = m.partyCrew(i); if (n === 0xff) continue;
      const P = m.person(n), j = P.role;
      if (j === 3) { pa = P; a = n; } else if (j === 5) { pb = P; b = n; }
    }
    if (b === 0xffff && a === 0xffff) return 0xffff;
    if (b === 0xffff) return a;
    if (a !== 0xffff && pb!.getStats(3) < pa!.getStats(3)) return a;
    return b;
  },

  async weatherBegin(msg: number, kind: number): Promise<void> {
    const m = this.m, g = m.globals, message = this.c.message!, menu = this.c.menu!, win = this.c.win!;
    const di = this.watcher();
    g.weather = (g.weather & 0xf0) | kind | 0x40;
    if (di === 0xffff) return;
    const P = m.person(di);
    if ((this.c.sys.rng.random(100) & 0xff) > P.getStats(3)) return;
    if (this.port !== 0xff) return;
    this.b.talkPerson(di);
    if (P.getStats(2) < 0x46) msg += 2;
    message(P.flags & 8 ? msg + 1 : msg);
    await menu.waitPrompt(); await win.close();
  },

  async crewSay(m0: number, m1: number, eventPic: number | null = null): Promise<void> {
    const message = this.c.message!, menu = this.c.menu!, win = this.c.win!, m = this.m;
    const eventArtUrl = eventPic !== null ? this.ui.primitives.resolveEventArtUrl("GRAPH.DAT", eventPic) : null;
    if (eventPic !== null) {
      this.clearCache();
    }
    const p = this.b.crewSpeaks();
    message(p !== 0xff && (m.person(p).flags & 8) ? m1 : m0);
    if (eventArtUrl) this.ui.primitives.setDialogEventArtUrl(eventArtUrl);
    await menu.waitPrompt(); await win.close();
  },

  async weatherOngoing(): Promise<void> {
    const m = this.m, g = m.globals;
    if (g.weather & 0x40) {
      const si = ((g.weather & 15) + 0xaf) * 2;
      await this.crewSay(si, si + 1, (g.weather & 15) === 1 ? 0x3a : null);
      g.weather = (g.weather & 0xbf) | 0x80;
    }
    switch (g.weather & 15) {
      case 1: await this.storm(); break;
      case 2: await this.calm(); break;
      case 3: await this.fog(); break;
    }
    this.c.palette!.selectTimePalette(this.time, true, g.weather);
  },

  async storm(): Promise<void> {
    const m = this.m, g = m.globals, sys = this.c.sys, palette = this.c.palette!, message = this.c.message!, menu = this.c.menu!, win = this.c.win!, rng = sys.rng, F = heroFleet(m);
    if (!(g.seaFlags2 & 0x18)) {
      for (let i = 0; i < 10; i++) {
        const M = m.crewSlot(i), S = heroShipSlot(m, i);
        if ((S.flags & 0x30) !== 0x10) continue;
        const P = m.person(M.captain), ship = m.ship(S.ship);
        const cx = Math.floor(P.navLevel / 5) + 3;
        let si = seaUmin(10, (Math.trunc((100 - P.getStats(1)) / cx) + 1) & 0xffff);
        si = (si + rng.random(2)) & 0xffff;
        if (!(ship.flags & 0x40)) si = (5 * si) & 0xffff;
        S.durability -= seaUmin(S.durability, si);
        const h = Math.trunc(seaS16(si) / 2);
        S.propulsion -= seaUmin(S.propulsion, h);
        S.turn -= seaUmin(S.turn, h);
        const mx = seaUmax(m.shipType(ship.type).durability >> 2, (S.maxDurability - 1) & 0xffff) & 0xff;
        S.maxDurability = mx;
        S.durability = seaUmin(mx, S.durability);
        if (S.durability) continue;
        if (M.captain === g.hero) { await palette.fadeBlack(); palette.ending = 0x18; return; }
        const cap = M.captain, Pc = m.person(cap);
        if (!(Pc.portrait & 0xc000)) {
          let k = 0; while (k < 0x1e && m.partyCrew(k) !== cap) k++;
          if (k < 0x1e) m.setPartyCrew(k, 0xff);
          const p = this.b.crewSpeaks();
          message(p !== 0xff && (m.person(p).flags & 8) ? 0x167 : 0x166, m.ship(S.ship).name);
          message(MessageId.RescueSurvivor, Pc.givenName);
          if (k < 0x1e) m.setPartyCrew(k, cap); else setPartySalaryUnit(m, 0, cap);
          this.removeShip(i);
        } else {
          this.dropShip(i, M);
          const p = this.b.crewSpeaks();
          message(p !== 0xff && (m.person(p).flags & 8) ? 0x167 : 0x166, m.ship(S.ship).name);
        }
        await menu.waitPrompt(); await win.close();
      }
      this.fleetDurability(F);
    }
    g.portFlags |= 7;
    if (!(g.weather & 0x80) && (!rng.random(8) || !(g.portFlags & 0x80))) {
      this.c.sfx?.off();
      g.weather &= 0xf0;
      await this.crewSay(0x168, 0x169); 
    }
    this.seaPanel();
  },

  fleetDurability(f: number | FleetView): void {
    const F = this.asFleet(f); let sum = 0;
    for (let i = 0; i < 10; i++) { const S = fleetShipSlot(F, i); if ((S.flags & 0x30) === 0x10) sum += S.durability; }
    F.strength = Math.trunc((sum + 4) / 5);
    if (!sum) F.flags &= 0xfe;
  },

  async calm(): Promise<void> {
    const g = this.m.globals, rng = this.c.sys.rng, [w] = this.clock!.windAt(heroFleet(this.m));
    if (!(g.weather & 0x80) && !rng.random(0x14) && w.strength) {
      g.weather &= 0xf0;
      await this.crewSay(0x16a, 0x16b); 
    }
    g.portFlags &= 0xf8;
  },

  async fog(): Promise<void> {
    const g = this.m.globals, rng = this.c.sys.rng, message = this.c.message!, menu = this.c.menu!, win = this.c.win!;
    if (g.weather & 0x80) return;
    if (rng.random(0x1e) && (g.portFlags & 0x80)) return;
    g.weather &= 0xf0;
    this.b.crewSpeaks(); message(MessageId.FogCleared); await menu.waitPrompt(); await win.close(); 
  },
} satisfies ThisType<SeaScene>;

export type WeatherMethods = typeof weatherMethods;
