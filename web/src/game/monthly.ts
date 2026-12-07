// game/monthly.ts — 月末 18ff5 / 年末 16126 (MAIN.EXE 0fea 段 178a8..18ff5、16126), 依 docs/RE_NOTES.md 第 29.2–29.3 节
// 港口与海上共用; 与舰队 AI (fleetai.ts) 共用 18299 战力、33921 去港 与运行期变量 [c2ea]
import type { GameContext } from "../core/context.ts";
import { faUmin, faUmax, faLdiv, faLmul, type FleetAI, type FleetAITable } from "./fleetai.ts";
import { FleetFlag, GameConst, ShipSlotFlag, TreatyFlag } from "../model/flags.ts";
import type { CountryView, PortView, ShipSlotView, WorldModel } from "../model/schema_views.ts";
import { getCashCap } from "../core/prefs.ts";
import { getUI } from "../ui/dos/legacy_presenter.ts";
import {
  fleetByAddr,
  fleetShipSlot,
  getCountryExtra,
  getCountryMonthlyExtra,
  getPartySalaryUnit,
  setFleetOfficer,
  setHeroMoney,
  writePersonNamePart,
  pickCrewSpeaker,
} from "../model/world_helpers.ts";

const moS16 = (v: number): number => (v << 16) >> 16;
const moWarned = new Set<string>();
const moTodo = (n: string): void => {
  if (!moWarned.has(n)) {
    moWarned.add(n);
    console.warn("尚未移植: " + n);
  }
};

export class Monthly {
  ai: FleetAI;

  constructor(ai: FleetAI) {
    this.ai = ai;
  }

  get c(): GameContext { return this.ai.c; }
  get m(): WorldModel { return this.ai.m; }
  get T(): FleetAITable { return this.ai.T; }
  rnd(n: number): number { return this.ai.rnd(n); }
  present(slot: ShipSlotView): boolean { return this.ai.present(slot); }

  // 18ff5 月末
  async monthEnd(): Promise<void> {
    if (this.c.palette!.ending) return;                                           // [03ea] ≠ 0
    this.season();                                                                // 178a8
    this.interest();                                                              // 17929
    this.economy();                                                               // 179e8
    this.power(); this.enemies(); this.policy(); this.targets();                  // 18add: 17a80, 17fbc (17c19 / 17d82 / 17edb)
    this.diplomacy();                                                             //        181ed
    this.reinforce(0x182df); this.reinforce(0x183d3); this.reinforce(0x184c8); this.launch(); this.aid();   // 18ac8
    this.persons(); this.rivals(); this.upgrade(); await this.salary();           // 18fe4: 18aee, 18c58, 18cfb, 18e7f
    this.m.globals.day = 0;                                                       // 下个月从 1 号开始
  }

  // 16126 年末
  yearEnd(): void {
    const m = this.m;
    const rt = this.c.rt!;
    m.globals.month = 0;                                                          // [0caa] (存盘的年) 不更新
    rt.year = (rt.year + 1) & 0xff;
    if (rt.year > 0x34 && !this.c.prefs?.unlock1552) this.c.palette!.ending = 0x10; // 1552 年 → 游戏结束
    this.ai.sea.seaYear();                                                        // 71ad
    for (let p = 0; p < 120; p++) {
      const pv = m.person(p);
      pv.age = pv.age + 1;
    }
    for (let g = 0; g < 30; g++) {
      const bm = m.barmaid(g);
      bm.age = bm.age + 1;
    }
  }

  // 178a8 3 月底 / 9 月底换季: 重读风向表 (夏 / 冬), 随身物 0x23..0x28 消失
  season(): void {
    const md = this.m;
    const m = this.c.rt!.month;
    if (m % 6 !== 2) return;
    this.c.windOffset = m === 2 ? 0 : 0x1c2;
    for (let i = 0; i < GameConst.INV_SLOTS; i++) {
      const v = md.inventory(i);
      if (v >= 0x23 && v <= 0x28) md.setInventory(i, GameConst.EMPTY_SLOT);
    }
  }

  // 17929 银行利息 (存款 3%、借款 10%)
  interest(): void {
    const g = this.m.globals;
    const q0 = moS16(g.bankQuotient);
    const bal = (Math.imul(100, q0) + g.bankRem) | 0;
    let nb = (bal + faLdiv(faLmul(bal, q0 >= 0 ? 3 : 10), 100)) | 0;
    if (nb > 1000000) nb = 1000000;
    else if (nb < -1000000) nb = -1000000;
    const q = nb >= 0 ? faLdiv(nb, 100) : faLdiv(nb - 99, 100);
    g.bankQuotient = q & 0xffff;
    g.bankRem = ((q & 0xff) * 0x9c + (nb & 0xff)) & 0xff;
  }

  // 179e8 本月投资 → 商业 / 工业值, 物价指数向 50 回归
  economy(): void {
    const m = this.m;
    for (let p = 0; p < 100; p++) {
      const eco = m.portEconomy(p);
      eco.commerce = faUmin(1000, eco.commerce + Math.trunc(eco.commerceInvest / 300));
      eco.industry = faUmin(1000, eco.industry + Math.trunc(eco.industryInvest / 300));
      eco.industryInvest = 0;
      eco.commerceInvest = 0;
      for (let i = 0; i < 10; i++) {
        const r = this.rnd(5) + 1;
        const v = eco.getPrices(i);
        eco.setPrices(i, v > 50 ? v - r : v + r);
      }
    }
  }

  // 17a80 国力 N +0
  power(): void {
    const m = this.m;
    const A = new Uint16Array(64);
    const B = new Uint16Array(64);
    const D = this.T.powerDiv;
    for (let p = 0; p < 100; p++) {
      const port = m.port(p);
      const eco = m.portEconomy(p);
      const k = (((port.region & 7) << 3) + eco.regionGroup) & 63;
      A[k] += eco.industry;
      B[k] += Math.imul(port.region & 8 ? 2 : 1, eco.commerce);
    }
    let total = 0;
    for (let n = 0; n < 6; n++) {
      const a = (k: number): number => A[n * 8 + k];
      const b = (k: number): number => Math.trunc(B[n * 8 + k] / D[k]);
      let v = b(0);
      for (let k = 4; k < 8; k++) {
        if (a(k) >= 300) v += b(k);
        else break;
      }
      for (let k = 1; k < 3; k++) if (a(k) >= 300) v += b(k);
      if ((a(2) >= 300 || a(4) >= 300) && a(3) >= 300) v += b(3);
      m.country(n).power = v & 0xffff;
      total += moS16(v);
    }
    m.country(6).power = faLdiv(total, 6) & 0xffff;
  }

  // 17c19 敌对国 N +2 (7 = 主角)
  enemies(): void {
    const m = this.m;
    const hd = m.heroInfo();
    for (let i = 0; i < 6; i++) {
      const ci = m.country(i);
      const ce = getCountryExtra(ci);
      const cm = getCountryMonthlyExtra(ci);
      let best = 7;
      let min = 0xffff;
      for (let j = 0; j < 7; j++) {
        if (j === i) continue;
        const v = faLdiv(faLmul(ci.getRelations(j), moS16(m.country(j).power)), 100) & 0xffff;
        if (v < min) {
          min = v;
          best = j;
        }
      }
      const cx = Math.abs(moS16(200 - hd.getCountryStanding(i)));
      const r = (this.rnd(180 - cm.aggressiveness) + 100) & 0xffff;
      ce.rival = r < cx ? 7 : best;
    }
    const c6 = m.country(6);
    const ce6 = getCountryExtra(c6);
    let best = 0;
    let max = 0;
    for (let d = 0; d < 6; d++) {
      const v = Math.imul((100 - c6.getRelations(d)) & 0xffff, m.country(d).power) & 0xffff;
      if (v > max) {
        max = v;
        best = d;
      }
    }
    const cx = Math.abs(moS16(200 - hd.getCountryStanding(6)));
    ce6.rival = this.rnd(50) + 100 < cx ? 7 : best;
  }

  // 17d82 方针 N +3
  policy(): void {
    const m = this.m;
    const heroFace = m.heroPerson().face;
    for (let i = 0; i < 6; i++) {
      const ci = m.country(i);
      const ce = getCountryExtra(ci);
      const cm = getCountryMonthlyExtra(ci);
      let t = ce.rival;
      if (t >= 7) t = heroFace & 0x0f;
      const pt = moS16(m.country(t).power);
      const pi = moS16(ci.power);
      if (this.rnd(pt >= pi ? 120 : 90) < cm.aggressiveness) cm.policy = pt > pi ? 4 : 5;
      else cm.policy = this.rnd(3);
    }
    const c6 = m.country(6);
    getCountryMonthlyExtra(c6).policy = getCountryExtra(c6).rival === 7 ? 7 : 8;
  }

  // 17edb 目标港 N +4
  targets(): void {
    const m = this.m;
    const heroNat = (): number => m.heroPerson().face;
    const nat = (port: PortView): number => port.region & 7;
    const cap = (n: number): number => m.country(n).capitalPort;
    type TargetPred = (i: number, p: number, port: PortView, ci: CountryView) => boolean;
    const fns: TargetPred[] = [
      (_i, _p, port) => nat(port) === 6,                                             // 17e06 无所属
      (i, p, port, ci) => nat(port) === i && ci.capitalPort !== p,                   // 17e20 本国的非首都
      (_i, p) => p >= 0x4b && p <= 0x5c,                                             // 17e46
      (_i, p, port) => !((port.region ^ heroNat()) & 7) && cap(nat(port)) !== p,     // 17e5b 主角国籍的非首都
      (_i, p, port, ci) => {
        const r = getCountryExtra(ci).rival;
        const t = r === 7 ? heroNat() & 0x0f : r;
        return nat(port) === t && cap(nat(port)) !== p;
      },                                                                             // 17e94
    ];
    const FN = [fns[0], fns[1], fns[2], fns[3], fns[4], fns[4], fns[0]];
    const NEXT = [1, 2, 2, 0, 0, 0, 1];
    for (let i = 0; i < 6; i++) {
      const ci = m.country(i);
      const ce = getCountryExtra(ci);
      const cm = getCountryMonthlyExtra(ci);
      let pick: number = GameConst.EMPTY_SLOT;
      let found = 0;
      let act = cm.policy;
      let guard = 0;
      while (pick === GameConst.EMPTY_SLOT) {
        if (act > 6 || ++guard > 10000) {
          moTodo("17edb 找不到目標港 (原版無限迴圈)");
          break;
        }
        for (let p = 0; pick === GameConst.EMPTY_SLOT && p < 100; p++) {
          if (FN[act](i, p, m.port(p), ci)) {
            found = 1;
            if (this.rnd(5) === 0) pick = p;
          }
        }
        if (!found) act = NEXT[act];
      }
      ce.keyPort = pick;
    }
  }

  // 181ed 外交 (6 × 6)
  diplomacy(): void {
    const m = this.m;
    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < 6; j++) {
        if (i === j) {
          m.country(i).setTreaties(j, 0);
          continue;
        }
        this.relState(i, j);
        this.relAct(i, j);
      }
    }
  }

  // 17fc9 i 对 j 的关系
  relState(i: number, j: number): void {
    const m = this.m;
    const ci = m.country(i);
    const cj = m.country(j);
    const pi = moS16(ci.power);
    const pj = moS16(cj.power);
    const cls = Math.trunc(pi / 2) > pj ? 0 : Math.trunc(pj / 2) > pi ? 1 : pj < pi ? 2 : 3;
    const f = ci.getTreaties(j);
    const fc = f & TreatyFlag.ALLY ? 0 : f & TreatyFlag.BLOCKADE ? 1 : 2;
    const rel = ci.getRelations(j);
    let v = this.T.diplo[3 * (4 * Math.trunc((rel + 9) / 40) + cls) + fc] ?? 0;
    switch (v) {
      case 7: v = this.rnd(100) < rel ? 3 : 0; break;
      case 8: v = this.rnd(100) <= rel ? 0 : 2; break;
      case 9: v = this.rnd(20) + 30 <= rel ? 0 : 2; break;
      case 10: v = this.rnd(10) + 30 > rel ? 2 : 0; break;
    }
    ci.setTreaties(j, (f & 0xf0) | v);
  }

  // 18162 关系 1 → 友好度上升 (双方相同); 4 → 依国力比 夺港 180d0
  relAct(i: number, j: number): void {
    const m = this.m;
    const ci = m.country(i);
    const cj = m.country(j);
    const f = ci.getTreaties(j);
    if (f === 1) {
      const v = (cj.getRelations(i) + this.rnd(5) + 3) & 0xff;
      cj.setRelations(i, v);
      ci.setRelations(j, v);
    } else if (f === 4) {
      const pj = moS16(cj.power);
      const lim = pj ? faUmin(faLdiv(faLmul(10, moS16(ci.power)), pj), 50) : 50;
      if (this.rnd(50) < lim) this.capture(i, j);
    }
  }

  // 180d0 由港 99 往下第一个 j 国、非 j 首都的港归 i
  capture(i: number, j: number): void {
    const m = this.m;
    const capJ = m.country(j).capitalPort;
    for (let p = 99; p >= 0; p--) {
      const port = m.port(p);
      if ((port.region & 7) !== j || capJ === p) continue;
      port.region = (port.region & 0xf8) | i;
      m.portEconomy(p).setInfluence(i, this.rnd(10) + 80);
      getCountryMonthlyExtra(m.country(i)).setCapturedPort(i, p);
      return;
    }
  }

  // 18238 船位 slot 依范本船初始化 (k: +8 的耐久等级)
  initSlot(k: number, slot: ShipSlotView): void {
    const m = this.m;
    const ship = m.ship(slot.ship);
    const stype = m.shipType(ship.type);
    slot.maxDurability = stype.durability;
    slot.durability = stype.durability;
    slot.turn = stype.turn;
    slot.propulsion = stype.propulsion;
    slot.guns = ship.maxGuns;
    const r = this.rnd(3);
    slot.flags = ((r - 3 * k + 4) & 0xff) | ShipSlotFlag.ACTIVE;
    slot.crew = ship.maxCrew;
  }

  // 182df / 183d3 / 184c8 各国舰队补船
  reinforce(which: 0x182df | 0x183d3 | 0x184c8): void {
    const m = this.m;
    const cfg: Record<0x182df | 0x183d3 | 0x184c8, [number, number, number, number[], number, number]> = {
      0x182df: [50, 1, 5, this.T.fleetA, 0x28, 0],
      0x183d3: [75, 5, 7, this.T.fleetB, 0x30, 1],
      0x184c8: [75, 7, 10, this.T.fleetC, 0x28, 1],
    };
    const [div, k0, k1, tab, add, kk] = cfg[which];
    for (let n = 0; n < 7; n++) {
      const pw = moS16(m.country(n).power);
      let cnt = (Math.trunc(pw / div) + 5) | 0;
      let tier = Math.trunc(pw / 500);
      if (tier >= 3) tier = 2;
      const ship = (): number => ((tab[n * 3 + tier] ?? 0) >> (this.rnd(3) * 4)) & 0x0f;
      let k = k0;
      let flIdx = (10 * n + k0) & 0xff;
      if (which === 0x184c8) {                                                   // 循环 (数量 − 1) 次, 每支补满空位
        while ((cnt = (cnt - 1) & 0xffff) !== 0 && k < k1) {
          const fl = m.fleet(flIdx);
          for (let j = 0; j < GameConst.FLEET_SHIPS; j++) {
            const sv = fleetShipSlot(fl, j);
            if (!this.present(sv)) {
              sv.ship = ship() + add;
              this.initSlot(kk, sv);
            }
            if (fl.flags & FleetFlag.AT_SEA) break;
          }
          this.ai.strength(fl);
          flIdx++;
          k++;
        }
        continue;
      }
      while (cnt !== 0 && k < k1) {                                              // 182df / 183d3: 总共补 数量 艘
        const fl = m.fleet(flIdx);
        for (let j = 0; cnt !== 0 && j < GameConst.FLEET_SHIPS; j++) {
          const sv = fleetShipSlot(fl, j);
          if (!this.present(sv)) {
            sv.ship = ship() + add;
            this.initSlot(kk, sv);
            cnt = (cnt - 1) | 0;
          }
          if (fl.flags & FleetFlag.AT_SEA) break;
        }
        this.ai.strength(fl);
        flIdx++;
        k++;
      }
    }
  }

  // 1897e 船够多 (≥ random(2) + 4) 的港内舰队派提督出港
  launch(): void {
    const m = this.m;
    for (let k = 0; k < 70; k++) {
      const fl = m.fleet(k);
      if (k % 10 === 0 || (fl.flags & FleetFlag.AT_SEA)) continue;
      let c = 0;
      for (let j = 0; j < GameConst.FLEET_SHIPS; j++) if (this.present(fleetShipSlot(fl, j))) c++;
      if (this.rnd(2) + 4 <= c) this.assign(k);
    }
  }

  // 18824 选提督 (或产生新人物) → 18772 出港
  assign(k: number): void {
    const m = this.m;
    const nat = Math.trunc(k / 10);
    const free = (): number => {
      for (let q = 6; q < 120; q++) if (!(m.person(q).face & 0x20)) return q;
      return GameConst.EMPTY_SLOT;
    };
    let p: number = GameConst.EMPTY_SLOT;
    if (k < 60) {
      if (this.rnd(2) === 0) {
        for (let q = 6; q < 120; q++) {
          const pv = m.person(q);
          const f = pv.face;
          if ((f & 0x0f) === nat && !(f & 0x10) && (f & 0x20) && pv.fleet === GameConst.EMPTY_SLOT) {
            p = q;
            break;
          }
        }
      } else {
        const q = free();
        if (q !== GameConst.EMPTY_SLOT) {
          this.newPerson(q, nat, this.rnd(2));
          p = q;
        }
      }
    } else if (this.rnd(2) === 0) {
      for (let q = 6; q < 120; q++) {
        const pv = m.person(q);
        if (pv.fleet === GameConst.EMPTY_SLOT && (pv.flags & 3) >= 2 && (pv.face & 0x20)) {
          p = q;
          break;
        }
      }
    } else {
      const q = free();
      if (q !== GameConst.EMPTY_SLOT) {
        this.newPerson(q, this.rnd(6), 2);
        p = q;
      }
    }
    if (p === GameConst.EMPTY_SLOT) return;
    const pv = m.person(p);
    pv.fleet = k;
    pv.stayPort = GameConst.EMPTY_SLOT;
    pv.role = 1;
    this.launchFleet(nat, k, p);
  }

  // 18772 舰队 k 由首都出港 (任务 0)
  launchFleet(n: number, k: number, p: number): void {
    const m = this.m;
    const ci = m.country(n);
    const capital = ci.capitalPort;
    const port = m.port(capital);
    const fl = m.fleet(k);
    this.ai.v.c2ea = k;
    fl.x = port.x;
    fl.y = port.y;
    this.ai.goPort(0, capital, fl);
    fl.funds = this.rnd(3) + Math.trunc(moS16(ci.power) / 10) + 1;
    fl.cargoGood = GameConst.EMPTY_SLOT;
    fl.cargoAmt = 0;
    for (let i = 0; i < 4; i++) setFleetOfficer(fl, i, GameConst.EMPTY_SLOT);
    fl.homePort = capital;
    fl.stayDays = this.rnd(10) + 5;
    fl.flags = 0x31;
    fl.admiral = p;
    this.ai.strength(fl);
  }

  // 185a7 新人物 (NAME.TBL 6 国 × 16 笔 × 26 bytes: 名 13 + 姓 13)
  newPerson(p: number, nat: number, kind: number): void {
    const m = this.m;
    const pv = m.person(p);
    const NT = (this.c.nameTbl ??= Uint8Array.from((this.c.portAssets!.fleet.names.match(/../g) ?? []).map(h => parseInt(h, 16))));
    const eq = (a: Uint8Array, b: Uint8Array): boolean => {
      for (let i = 0; ; i++) {
        const x = a[i] ?? 0;
        const y = b[i] ?? 0;
        if (x !== y) return false;
        if (!x) return true;
      }
    };
    for (;;) {
      const o1 = (this.rnd(16) + nat * 16) * 26;
      writePersonNamePart(pv, false, NT, o1);
      const o2 = (this.rnd(16) + nat * 16) * 26 + 13;
      writePersonNamePart(pv, true, NT, o2);
      let dup = false;
      for (let q = 0; q < 120 && !dup; q++) {
        if (q === p) continue;
        const rv = m.person(q);
        if (eq(rv.familyNameBytes, pv.familyNameBytes) && eq(rv.givenNameBytes, pv.givenNameBytes)) dup = true;
      }
      if (!dup) break;
    }
    pv.age = this.rnd(16) + 20;
    for (let i = 0; i < 8; i++) pv.setStats(i, this.rnd(0x23) + 0x3c);
    {
      const lo = this.rnd(5) + 8;
      const v = this.rnd(4) + pv.navLevel + 2;
      pv.navLevel = faUmin(faUmax(v, lo), 100);
    }
    {
      const lo = this.rnd(5) + 8;
      const v = this.rnd(4) + pv.battleLevel + 2;
      pv.battleLevel = faUmin(faUmax(v, lo), 100);
    }
    pv.battleExp = 0;
    pv.navExp = 0;
    pv.flags = (this.rnd(16) << 4) + kind;
    pv.skills = this.rnd(16);
    pv.face = nat | 0x20;
    pv.portrait = this.rnd(0x3fff) | 0xc000;
  }

  // 189f6 主角对各国声望 → 援助 (N +5..+8)
  aid(): void {
    const m = this.m;
    const hd = m.heroInfo();
    for (let n = 0; n < 6; n++) {
      const ci = m.country(n);
      const cm = getCountryMonthlyExtra(ci);
      const s = hd.getCountryStanding(n);
      if (s >= 0x82) {
        const pw = faLmul(hd.rank, moS16(ci.power));
        ci.aidMoneyK = faUmin((ci.aidMoneyK + faLdiv(pw, 3000)) & 0xff, 100);
        cm.aidExtra = faUmin((cm.aidExtra + faLdiv(pw, 1000)) & 0xff, 100);
        const t = faLdiv(pw, 4000);
        ci.aidShipType = faUmin(t, 7);
        ci.aidShipCount = ci.aidShipCount + faUmin(t, 10);
      } else if (s < 0x46) {
        ci.aidMoneyK = 0;
        cm.aidExtra = 0;
        ci.aidShipType = GameConst.EMPTY_SLOT;
        ci.aidShipCount = 0;
      }
    }
  }

  // 18aee 人物 6..119: 流浪、空记录产生新人物
  persons(): void {
    const m = this.m;
    for (let p = 6; p < 120; p++) {
      const pv = m.person(p);
      const f = pv.face;
      if (f & 0x20) {
        if (!(f & 0x40) && pv.fleet === GameConst.EMPTY_SLOT && pv.stayPort !== GameConst.EMPTY_SLOT && this.rnd(3) === 0) {
          const v = this.rnd(5) + pv.stayPort - 2;
          pv.stayPort = v < 0 ? 0 : v > 0x60 ? 0x60 : v;
        }
      } else if (this.rnd(3) === 0) {
        const kind = this.rnd(3);
        const nat = this.rnd(6);
        this.newPerson(p, nat, kind);
        pv.stayPort = this.rnd(0x2a);
        pv.fleet = GameConst.EMPTY_SLOT;
      }
    }
  }

  // 18c58 对手 (主角 0..5 与人物 60) 追上主角的等级 (循环变量到 6 时改成 60, 但记录指针已指到第 6 号人物, 原版如此)
  rivals(): void {
    const m = this.m;
    const hr = m.heroPerson();
    const hero = m.globals.hero;
    for (let i = 0; i < 7; i++) {
      const rec = m.person(i);
      const di = i === 6 ? 0x3c : i;
      if (di === hero) continue;
      if (hr.navLevel > rec.navLevel) {
        const r = this.rnd(2);
        const d = (hr.navLevel - rec.navLevel + r + 1) & 0xffff;
        rec.navLevel = rec.navLevel + d;
        this.grow(di, d, 0);
      }
      if (hr.battleLevel > rec.battleLevel) {
        const r = this.rnd(2);
        const d = (Math.trunc((hr.battleLevel - rec.battleLevel) / 2) + r + 1) & 0xffff;
        rec.battleLevel = rec.battleLevel + d;
        this.grow(di, d, 1);
      }
    }
  }

  // 18b97 能力成长 d 次 (do-while)
  grow(p: number, d: number, kind: number): void {
    const pv = this.m.person(p);
    const up = (idx: number, n: number): void => pv.setStats(idx, faUmin(this.rnd(n) + pv.getStats(idx), 100));
    let n = d & 0xffff;
    do {
      up(0, 3);
      if (kind) {
        up(4, 5);
        up(5, 5);
      } else {
        up(1, 5);
        up(2, 5);
        up(3, 5);
      }
      n = (n - 1) & 0xffff;
    } while (n);
  }

  // 18cfb 对手与提督换船
  upgrade(): void {
    const m = this.m;
    const hf = fleetByAddr(m, this.ai.heroFleet);
    const hero = m.globals.hero;
    this.ai.strength(hf);
    const tier = Math.trunc(m.heroInfo().rank / 5);
    for (let p = 0; p < 120; p++) {
      const pv = m.person(p);
      const fk = pv.fleet;
      if (p === hero) continue;
      if (p >= 6) {
        if (!(pv.flags & 4) || !(pv.face & 0x20) || pv.role !== 1) continue;
        if (fk < 60 && fk % 10 < 5) continue;
      }
      if (fk >= 70) continue;
      const fl = m.fleet(fk);
      this.ai.strength(fl);
      if (fl.strength >= hf.strength && this.rnd(3) === 0) continue;
      const c = p < 6 ? [0, 1, 2, 0, 0, 3][p] : fk % 10 >= 7 ? 2 : 1;
      let min: number = GameConst.EMPTY_SLOT;
      let di: number = GameConst.EMPTY_SLOT;
      for (let j = 0; j < GameConst.FLEET_SHIPS; j++) {
        const sv = fleetShipSlot(fl, j);
        if (!this.present(sv)) {
          di = j;
          break;
        }
        if (sv.ship < min) {
          min = sv.ship;
          di = j;
        }
      }
      if (di === GameConst.EMPTY_SLOT) return;                                   // 原版直接结束整个函数
      const sv = fleetShipSlot(fl, di);
      sv.ship = (((this.T.upgrade[c] ?? 0) >> ((tier * 4) & 31)) & 0x0f) + 0x31;
      this.initSlot(1, sv);
      this.ai.strength(fl);
    }
  }

  // 18e7f 薪水与忠诚
  async salary(): Promise<void> {
    const m = this.m;
    const sys = this.c.sys!;
    const message = this.c.message!;
    const menu = this.c.menu!;
    const win = this.c.win!;
    const con = this.c.con!;
    let total = 0;
    for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
      if (m.partyCrew(i) !== GameConst.EMPTY_SLOT) total += getPartySalaryUnit(m, i);
    }
    total = faLmul(total, 10);
    const gold = m.globals.money;
    let msg: number;
    if (total !== 0 && total > gold) {
      for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
        const n = m.partyCrew(i);
        if (n !== GameConst.EMPTY_SLOT) {
          const pv = m.person(n);
          pv.face = pv.face | 0x80;
        }
      }
      msg = 0x23c;
    } else {
      setHeroMoney(m, (gold - total) | 0, getCashCap(this.c));
      msg = 0x23e;
    }
    const h1c = m.heroPerson().getStats(0);
    for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
      const n = m.partyCrew(i);
      if (n === GameConst.EMPTY_SLOT) continue;
      const pv = m.person(n);
      let mx = 0;
      for (let j = 0; j < 8; j++) if (pv.getStats(j) > mx) mx = pv.getStats(j);
      if (pv.loyalty === 100) continue;
      const v = (pv.loyalty + getPartySalaryUnit(m, i) * 2 - mx + h1c) & 0xffff;   // 负数时 4d87 的无号 max 变成大数 → min 成 100
      pv.loyalty = faUmin(faUmax(0, v), 100);
    }
    if (!(m.globals.weather & 0x0f) && total !== 0 && m.globals.port === GameConst.EMPTY_SLOT) {
      const b = this.ai.sea.b;
      const speakerIdx = pickCrewSpeaker(m, [4, 3, 5, 2, 6]);
      await getUI(this.c).stage.notifySeaSalary({
        speakerIdx,
        paid: msg === 0x23e,
        amount: total,
        msgId: msg,
        classicFallback: async () => {
          sys.mouseHide();
          b.crewSpeaks([4, 3, 5, 2, 6]);                                    // seg0:9076
          message(msg, total);
          await menu.waitPrompt();                                          // 0fea:490b
          await win.close();                                                // 796d
          con.right = 0x50;                                                 // [8a22]
          sys.mouseShow();
        },
      });
    }
  }
}
