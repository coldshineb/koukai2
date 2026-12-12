import { REGION_INCOME_DIVISORS, DIPLOMACY_OUTCOMES, ReinforcementGroup, REINFORCEMENT_RULES, RIVAL_SHIP_UPGRADES } from "../data/fleet_tables.ts";
import { FLEET_NAME_POOLS } from "../data/fleet_names.ts";
// game/monthly.ts — 月末与年末处理
// 港口与海上共用; 与舰队 AI (fleetai.ts) 共用战力计算、去港逻辑与运行期变量
import type { GameContext } from "../ports/context.ts";
import { type FleetAI } from "./fleetai.ts";
import { FleetFlag, GameConst, ShipSlotFlag, TreatyFlag, PersonFleet, PersonFace, PortRegion, Weather, PersonTrait, Portrait, ItemId } from "../model/flags.ts";
import type { CountryView, PortView, ShipSlotView, WorldModel } from "../model/schema_views.ts";
import { getUI } from "../ports/protocol.ts";
import {
  fleetByRef,
  fleetShipSlot,
  getCountryExtra,
  getCountryMonthlyExtra,
  getPartySalaryUnit,
  setFleetOfficer,
  setHeroMoney,
  pickCrewSpeaker,
} from "../model/world_helpers.ts";
import { warnOnce } from "../platform/warn_once.ts";

export class Monthly {
  ai: FleetAI;

  constructor(ai: FleetAI) {
    this.ai = ai;
  }

  get c(): GameContext { return this.ai.c; }
  get m(): WorldModel { return this.ai.m; }
  rnd(n: number): number { return this.ai.rnd(n); }
  present(slot: ShipSlotView): boolean { return this.ai.present(slot); }

  // 月末
  async monthEnd(): Promise<void> {
    if (this.c.palette!.ending) return;
    this.season();
    this.interest();
    this.economy();
    this.power(); this.enemies(); this.policy(); this.targets();
    this.diplomacy();
    this.reinforce(ReinforcementGroup.First); this.reinforce(ReinforcementGroup.Second); this.reinforce(ReinforcementGroup.Third); this.launch(); this.aid();
    this.persons(); this.rivals(); this.upgrade(); await this.salary();
    this.m.globals.day = 0;                                                       // 下个月从 1 号开始
  }

  // 年末
  yearEnd(): void {
    const m = this.m;
    const rt = this.c.rt!;
    m.globals.month = 0;                                                          // (存盘的年) 不更新
    rt.year = rt.year + 1;
    for (let p = 0; p < 120; p++) {
      const pv = m.person(p);
      pv.age = pv.age + 1;
    }
    for (let g = 0; g < 30; g++) {
      const bm = m.barmaid(g);
      bm.age = bm.age + 1;
    }
  }

  // 3 月底 / 9 月底换季: 重读风向表 (夏 / 冬), 随身物 0x23..0x28 消失
  season(): void {
    const md = this.m;
    const m = this.c.rt!.month;
    if (m % 6 !== 2) return;
    this.c.windSeason = m === 2 ? "summerWind" : "winterWind";
    for (let i = 0; i < GameConst.INV_SLOTS; i++) {
      const v = md.inventory(i);
      if (v !== null && v >= ItemId.TAX_FREE_FIRST && v <= ItemId.TAX_FREE_LAST) md.setInventory(i, null);
    }
  }

  // 银行利息 (存款 3%、借款 10%)
  interest(): void {
    const g = this.m.globals;
    const q0 = g.bankQuotient;
    const bal = 100 * q0 + g.bankRem;
    let nb = bal + Math.trunc(bal * (q0 >= 0 ? 3 : 10) / 100);
    if (nb > 1000000) nb = 1000000;
    else if (nb < -1000000) nb = -1000000;
    const q = nb >= 0 ? Math.trunc(nb / 100) : Math.trunc((nb - 99) / 100);
    g.bankQuotient = q;
    g.bankRem = nb - 100 * q;
  }

  // 本月投资 → 商业 / 工业值, 物价指数向 50 回归
  economy(): void {
    const m = this.m;
    for (let p = 0; p < 100; p++) {
      const eco = m.portEconomy(p);
      eco.commerce = Math.min(1000, eco.commerce + Math.trunc(eco.commerceInvest / 300));
      eco.industry = Math.min(1000, eco.industry + Math.trunc(eco.industryInvest / 300));
      eco.industryInvest = 0;
      eco.commerceInvest = 0;
      for (let i = 0; i < 10; i++) {
        const r = this.rnd(5) + 1;
        const v = eco.getPrices(i);
        eco.setPrices(i, v > 50 ? v - r : v + r);
      }
    }
  }

  // 国力 N +0
  power(): void {
    const m = this.m;
    const A: number[] = Array(64).fill(0);
    const B: number[] = Array(64).fill(0);
    const D = REGION_INCOME_DIVISORS;
    for (let p = 0; p < 100; p++) {
      const port = m.port(p);
      const eco = m.portEconomy(p);
      const k = (((port.region & PortRegion.OWNER_MASK) << 3) + eco.regionGroup) & 63;
      A[k] += eco.industry;
      B[k] += (port.region & PortRegion.IMPORTANT ? 2 : 1) * eco.commerce;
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
      m.country(n).power = v;
      total += v;
    }
    m.country(6).power = Math.trunc(total / 6);
  }

  // 敌对国 N +2 (7 = 主角)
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
        const v = Math.trunc(ci.getRelations(j) * m.country(j).power / 100);
        if (v < min) {
          min = v;
          best = j;
        }
      }
      const standingGap = Math.abs(200 - hd.getCountryStanding(i));
      const r = this.rnd(180 - cm.aggressiveness) + 100;
      ce.rival = r < standingGap ? 7 : best;
    }
    const c6 = m.country(6);
    const ce6 = getCountryExtra(c6);
    let best = 0;
    let max = 0;
    for (let d = 0; d < 6; d++) {
      const v = (100 - c6.getRelations(d)) * m.country(d).power;
      if (v > max) {
        max = v;
        best = d;
      }
    }
    const standingGap = Math.abs(200 - hd.getCountryStanding(6));
    ce6.rival = this.rnd(50) + 100 < standingGap ? 7 : best;
  }

  // 方针 N +3
  policy(): void {
    const m = this.m;
    const heroFace = m.heroPerson().face;
    for (let i = 0; i < 6; i++) {
      const ci = m.country(i);
      const ce = getCountryExtra(ci);
      const cm = getCountryMonthlyExtra(ci);
      let t = ce.rival;
      if (t >= 7) t = heroFace & PersonFace.NATION_MASK;
      const pt = m.country(t).power;
      const pi = ci.power;
      if (this.rnd(pt >= pi ? 120 : 90) < cm.aggressiveness) cm.policy = pt > pi ? 4 : 5;
      else cm.policy = this.rnd(3);
    }
    const c6 = m.country(6);
    getCountryMonthlyExtra(c6).policy = getCountryExtra(c6).rival === 7 ? 7 : 8;
  }

  // 目标港 N +4
  targets(): void {
    const m = this.m;
    const heroNat = (): number => m.heroPerson().face;
    const nat = (port: PortView): number => port.region & PortRegion.OWNER_MASK;
    const cap = (n: number): number => m.country(n).capitalPort;
    type TargetPred = (i: number, p: number, port: PortView, ci: CountryView) => boolean;
    const fns: TargetPred[] = [
      (_i, _p, port) => nat(port) === 6,                                             // 无所属
      (i, p, port, ci) => nat(port) === i && ci.capitalPort !== p,                   // 本国的非首都
      (_i, p) => p >= 75 && p <= 92,
      (_i, p, port) => !((port.region ^ heroNat()) & PortRegion.OWNER_MASK) && cap(nat(port)) !== p,     // 主角国籍的非首都
      (_i, p, port, ci) => {
        const r = getCountryExtra(ci).rival;
        const t = r === 7 ? heroNat() & PersonFace.NATION_MASK : r;
        return nat(port) === t && cap(nat(port)) !== p;
      },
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
          warnOnce("国家方针找不到目标港，本月跳过（原版这里会死循环）");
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

  // 外交 (6 × 6)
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

  // i 对 j 的关系
  relState(i: number, j: number): void {
    const m = this.m;
    const ci = m.country(i);
    const cj = m.country(j);
    const pi = ci.power;
    const pj = cj.power;
    const cls = Math.trunc(pi / 2) > pj ? 0 : Math.trunc(pj / 2) > pi ? 1 : pj < pi ? 2 : 3;
    const f = ci.getTreaties(j);
    const fc = f & TreatyFlag.ALLY ? 0 : f & TreatyFlag.BLOCKADE ? 1 : 2;
    const rel = ci.getRelations(j);
    let v: number = DIPLOMACY_OUTCOMES[Math.trunc((rel + 9) / 40)]?.[cls]?.[fc] ?? 0;
    switch (v) {
      case 7: v = this.rnd(100) < rel ? 3 : 0; break;
      case 8: v = this.rnd(100) <= rel ? 0 : 2; break;
      case 9: v = this.rnd(20) + 30 <= rel ? 0 : 2; break;
      case 10: v = this.rnd(10) + 30 > rel ? 2 : 0; break;
    }
    ci.setTreaties(j, (f & ~TreatyFlag.REL_MASK) | v);
  }

  // 关系 1 → 友好度上升 (双方相同); 4 → 依国力比 夺港
  relAct(i: number, j: number): void {
    const m = this.m;
    const ci = m.country(i);
    const cj = m.country(j);
    const f = ci.getTreaties(j);
    if (f === 1) {
      const v = cj.getRelations(i) + this.rnd(5) + 3;
      cj.setRelations(i, v);
      ci.setRelations(j, v);
    } else if (f === 4) {
      const pj = cj.power;
      const lim = pj ? Math.min(Math.trunc(10 * ci.power / pj), 50) : 50;
      if (this.rnd(50) < lim) this.capture(i, j);
    }
  }

  // 由港 99 往下第一个 j 国、非 j 首都的港归 i
  capture(i: number, j: number): void {
    const m = this.m;
    const capJ = m.country(j).capitalPort;
    for (let p = 99; p >= 0; p--) {
      const port = m.port(p);
      if ((port.region & PortRegion.OWNER_MASK) !== j || capJ === p) continue;
      port.region = (port.region & ~PortRegion.OWNER_MASK) | i;
      m.portEconomy(p).setInfluence(i, this.rnd(10) + 80);
      getCountryMonthlyExtra(m.country(i)).setCapturedPort(i, p);
      return;
    }
  }

  // 船位 slot 依范本船初始化 (k: +8 的耐久等级)
  initSlot(k: number, slot: ShipSlotView): void {
    const m = this.m;
    const ship = m.ship(slot.ship);
    const stype = m.shipType(ship.typeId);
    slot.maxDurability = stype.durability;
    slot.durability = stype.durability;
    slot.turn = stype.turn;
    slot.propulsion = stype.propulsion;
    slot.guns = ship.maxGuns;
    const r = this.rnd(3);
    slot.flags = (r - 3 * k + 4) | ShipSlotFlag.ACTIVE;
    slot.crew = ship.maxCrew;
  }

  // 各国舰队补船
  reinforce(which: ReinforcementGroup): void {
    const m = this.m;
    const { powerDivisor: div, firstFleet: k0, endFleet: k1, shipsByCountryAndPower: choices, durabilityTier: kk } = REINFORCEMENT_RULES[which];
    for (let n = 0; n < 7; n++) {
      const pw = m.country(n).power;
      let cnt = Math.trunc(pw / div) + 5;
      let tier = Math.trunc(pw / 500);
      if (tier >= 3) tier = 2;
      const ship = (): number => choices[n]?.[tier]?.[this.rnd(3)] ?? (which === ReinforcementGroup.Second ? 48 : 40);
      let k = k0;
      let flIdx = 10 * n + k0;
      if (which === ReinforcementGroup.Third) {                                                   // 循环 (数量 − 1) 次, 每支补满空位
        while ((cnt = cnt - 1) !== 0 && k < k1) {
          const fl = m.fleet(flIdx);
          for (let j = 0; j < GameConst.FLEET_SHIPS; j++) {
            const sv = fleetShipSlot(fl, j);
            if (!this.present(sv)) {
              sv.ship = ship();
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
      while (cnt !== 0 && k < k1) {                                              // 总共补 数量 艘
        const fl = m.fleet(flIdx);
        for (let j = 0; cnt !== 0 && j < GameConst.FLEET_SHIPS; j++) {
          const sv = fleetShipSlot(fl, j);
          if (!this.present(sv)) {
            sv.ship = ship();
            this.initSlot(kk, sv);
            cnt--;
          }
          if (fl.flags & FleetFlag.AT_SEA) break;
        }
        this.ai.strength(fl);
        flIdx++;
        k++;
      }
    }
  }

  // 船够多 (≥ random(2) + 4) 的港内舰队派提督出港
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

  // 选提督 (或产生新人物) → 出港
  assign(k: number): void {
    const m = this.m;
    const nat = Math.trunc(k / 10);
    const free = (): number => {
      for (let q = 6; q < 120; q++) if (!(m.person(q).face & PersonFace.ACTIVE)) return q;
      return GameConst.EMPTY_SLOT;
    };
    let p: number = GameConst.EMPTY_SLOT;
    if (k < 60) {
      if (this.rnd(2) === 0) {
        for (let q = 6; q < 120; q++) {
          const pv = m.person(q);
          const f = pv.face;
          if ((f & PersonFace.NATION_MASK) === nat && !(f & PersonFace.FEMALE) && (f & PersonFace.ACTIVE) && pv.fleet === PersonFleet.NONE) {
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
        if (pv.fleet === PersonFleet.NONE && (pv.flags & PersonTrait.TEMPER_MASK) >= 2 && (pv.face & PersonFace.ACTIVE)) {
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
    pv.stayPort = null;
    pv.role = 1;
    this.launchFleet(nat, k, p);
  }

  // 舰队 k 由首都出港 (任务 0)
  launchFleet(n: number, k: number, p: number): void {
    const m = this.m;
    const ci = m.country(n);
    const capital = ci.capitalPort;
    const port = m.port(capital);
    const fl = m.fleet(k);
    this.ai.v.curFleet = k;
    fl.x = port.x;
    fl.y = port.y;
    this.ai.goPort(0, capital, fl);
    fl.funds = this.rnd(3) + Math.trunc(ci.power / 10) + 1;
    fl.cargoGood = null;
    fl.cargoAmt = 0;
    for (let i = 0; i < 4; i++) setFleetOfficer(fl, i, null);
    fl.homePort = capital;
    fl.stayDays = this.rnd(10) + 5;
    fl.flags = FleetFlag.AT_SEA | FleetFlag.IN_PORT | FleetFlag.ARRIVED;
    fl.admiral = p;
    this.ai.strength(fl);
  }

  // 新人物 (NAME.TBL 6 国 × 16 笔 × 26 bytes: 名 13 + 姓 13)
  newPerson(p: number, nat: number, kind: number): void {
    const m = this.m;
    const pv = m.person(p);
    const pool = FLEET_NAME_POOLS[nat];
    for (;;) {
      const given = pool.given[this.rnd(pool.given.length)] ?? "";
      const family = pool.family[this.rnd(pool.family.length)] ?? "";
      pv.givenName = given;
      pv.familyName = family;
      let dup = false;
      for (let q = 0; q < 120 && !dup; q++) {
        if (q === p) continue;
        const rv = m.person(q);
        if (rv.familyName === pv.familyName && rv.givenName === pv.givenName) dup = true;
      }
      if (!dup) break;
    }
    pv.age = this.rnd(16) + 20;
    for (let i = 0; i < 8; i++) pv.setStats(i, this.rnd(35) + 60);
    {
      const lo = this.rnd(5) + 8;
      const v = this.rnd(4) + pv.navLevel + 2;
      pv.navLevel = Math.min(Math.max(v, lo), 100);
    }
    {
      const lo = this.rnd(5) + 8;
      const v = this.rnd(4) + pv.battleLevel + 2;
      pv.battleLevel = Math.min(Math.max(v, lo), 100);
    }
    pv.battleExp = 0;
    pv.navExp = 0;
    pv.role = 0;
    pv.flags = (this.rnd(16) << 4) + kind;
    pv.skills = this.rnd(16);
    pv.face = nat | PersonFace.ACTIVE;
    pv.portrait = this.rnd(Portrait.PARTS_MASK) | Portrait.COMPOSED;
  }

  // 主角对各国声望 → 援助 (N +5..+8)
  aid(): void {
    const m = this.m;
    const hd = m.heroInfo();
    for (let n = 0; n < 6; n++) {
      const ci = m.country(n);
      const cm = getCountryMonthlyExtra(ci);
      const s = hd.getCountryStanding(n);
      if (s >= 130) {
        const pw = hd.rank * ci.power;
        ci.aidMoneyK = Math.min(ci.aidMoneyK + Math.trunc(pw / 3000), 100);
        cm.aidExtra = Math.min(cm.aidExtra + Math.trunc(pw / 1000), 100);
        const t = Math.trunc(pw / 4000);
        ci.aidShipType = Math.min(t, 7);
        ci.aidShipCount = ci.aidShipCount + Math.min(t, 10);
      } else if (s < 70) {
        ci.aidMoneyK = 0;
        cm.aidExtra = 0;
        ci.aidShipType = GameConst.EMPTY_SLOT;
        ci.aidShipCount = 0;
      }
    }
  }

  // 人物 6..119: 流浪、空记录产生新人物
  persons(): void {
    const m = this.m;
    for (let p = 6; p < 120; p++) {
      const pv = m.person(p);
      const f = pv.face;
      if (f & PersonFace.ACTIVE) {
        if (!(f & PersonFace.FIXED_PORT) && pv.fleet === PersonFleet.NONE && pv.stayPort !== null && this.rnd(3) === 0) {
          const v = this.rnd(5) + pv.stayPort - 2;
          pv.stayPort = v < 0 ? 0 : v > 96 ? 96 : v;
        }
      } else if (this.rnd(3) === 0) {
        const kind = this.rnd(3);
        const nat = this.rnd(6);
        this.newPerson(p, nat, kind);
        pv.stayPort = this.rnd(42);
        pv.fleet = PersonFleet.NONE;
      }
    }
  }

  // 对手 (主角 0..5 与人物 60) 追上主角的等级 (循环变量到 6 时改成 60, 但记录指针已指到第 6 号人物, 原版如此)
  rivals(): void {
    const m = this.m;
    const hr = m.heroPerson();
    const hero = m.globals.hero;
    for (let i = 0; i < 7; i++) {
      const rec = m.person(i);
      const personId = i === 6 ? 60 : i;
      if (personId === hero) continue;
      if (hr.navLevel > rec.navLevel && rec.navLevel < 100) {
        const r = this.rnd(2);
        const d = Math.min(100 - rec.navLevel, hr.navLevel - rec.navLevel + r + 1);
        rec.navLevel = rec.navLevel + d;
        this.grow(personId, d, 0);
      }
      if (hr.battleLevel > rec.battleLevel && rec.battleLevel < 100) {
        const r = this.rnd(2);
        const d = Math.min(100 - rec.battleLevel, Math.trunc((hr.battleLevel - rec.battleLevel) / 2) + r + 1);
        rec.battleLevel = rec.battleLevel + d;
        this.grow(personId, d, 1);
      }
    }
  }

  // 能力成长 d 次 (do-while)
  grow(p: number, d: number, kind: number): void {
    const pv = this.m.person(p);
    const up = (idx: number, n: number): void => pv.setStats(idx, Math.min(this.rnd(n) + pv.getStats(idx), 100));
    let n = d;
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
      n = n - 1;
    } while (n);
  }

  // 对手与提督换船
  upgrade(): void {
    const m = this.m;
    const hf = fleetByRef(m, this.ai.heroFleet);
    const hero = m.globals.hero;
    this.ai.strength(hf);
    const tier = Math.trunc(m.heroInfo().rank / 5);
    for (let p = 0; p < 120; p++) {
      const pv = m.person(p);
      const fk = pv.fleet;
      if (p === hero || !(pv.face & PersonFace.ACTIVE)) continue;
      if (p >= 6) {
        if (!(pv.flags & 4) || pv.role !== 1) continue;
        if (fk < 60 && fk % 10 < 5) continue;
      }
      if (fk >= 70) continue;
      const fl = m.fleet(fk);
      if (fl.ref === this.ai.heroFleet) continue;
      this.ai.strength(fl);
      if (fl.strength >= hf.strength && this.rnd(3) === 0) continue;
      const c = p < 6 ? [0, 1, 2, 0, 0, 3][p] : fk % 10 >= 7 ? 2 : 1;
      let min: number = GameConst.EMPTY_SLOT;
      let slot: number = GameConst.EMPTY_SLOT;
      for (let j = 0; j < GameConst.FLEET_SHIPS; j++) {
        const sv = fleetShipSlot(fl, j);
        if (!this.present(sv)) {
          slot = j;
          break;
        }
        if (sv.ship < min) {
          min = sv.ship;
          slot = j;
        }
      }
      if (slot === GameConst.EMPTY_SLOT) return;                                   // 原版直接结束整个函数
      const sv = fleetShipSlot(fl, slot);
      sv.ship = RIVAL_SHIP_UPGRADES[c]?.[tier & 7] ?? 49;
      this.initSlot(1, sv);
      this.ai.strength(fl);
    }
  }

  // 薪水与忠诚
  async salary(): Promise<void> {
    const m = this.m;
    let total = 0;
    for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
      if (m.partyCrew(i) !== null) total += getPartySalaryUnit(m, i);
    }
    total = total * 10;
    const gold = m.globals.money;
    let msg: number;
    if (total !== 0 && total > gold) {
      for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
        const n = m.partyCrew(i);
        if (n !== null) {
          const pv = m.person(n);
          pv.face = pv.face | PersonFace.UNPAID;
        }
      }
      msg = 0x23c;
    } else {
      setHeroMoney(m, gold - total);
      msg = 0x23e;
    }
    const h1c = m.heroPerson().getStats(0);
    for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
      const n = m.partyCrew(i);
      if (n === null) continue;
      const pv = m.person(n);
      let mx = 0;
      for (let j = 0; j < 8; j++) if (pv.getStats(j) > mx) mx = pv.getStats(j);
      if (pv.loyalty === 100) continue;
      const v = pv.loyalty + getPartySalaryUnit(m, i) * 2 - mx + h1c;   // 负数时 的无号 max 变成大数 → min 成 100
      pv.loyalty = Math.min(Math.max(0, v), 100);
    }
    if (!(m.globals.weather & Weather.KIND_MASK) && total !== 0 && m.globals.port === null) {
      const speakerIdx = pickCrewSpeaker(m, [4, 3, 5, 2, 6]);
      await getUI(this.c).stage.notifySeaSalary({
        speakerIdx,
        paid: msg === 0x23e,
        amount: total,
        msgId: msg,
      });
    }
  }
}
