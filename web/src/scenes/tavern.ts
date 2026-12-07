// tavern.ts — 酒馆 (饮酒叙话 / 航海者闲聊 / 酒吧女郎 / 雇用水手 / 解雇水手 / 赌博分派)
import { ListSelect } from "../ui/dos/listsel.ts";
import type { PrintfArg } from "../ui/dos/printf.ts";
import { Gamble } from "./gamble.ts";
import { DiscoveryFlag, FleetFlag, GameConst, ItemFlag } from "../model/flags.ts";
import {
  WorldConst,
  barmaidByAddr,
  getCountryMonthlyExtra,
  getWorkState,
  personByAddr,
  setPartySalaryUnit,
} from "../model/world_helpers.ts";
import { domS16, domUmin16 } from "../domain/economy.ts";
import { captureConsoleText, decodeCleanCstr } from "../ui/text_util.ts";
import { encodeTextLossy, toSimp } from "../ui/t2s.ts";
import type { Buildings } from "./buildings.ts";

export interface GirlDialogue {
  say(n: number, ...args: PrintfArg[]): void;
  append(n: number, ...args: PrintfArg[]): void;
  position(x: number, y: number): void;
  wait(): Promise<void> | void;
}

class TavernMixin {
  // 27592 / 275d2 本港的酒吧女郎 (m.barmaid(i))
  tavernGirlA(this: Buildings): number {
    const m = this.m;
    if (m.heroPerson().face & 0x10) return 0;
    for (let i = 0; i < 0x1e; i++) {
      const bm = m.barmaid(i);
      const f = bm.flags;
      if (bm.port === this.port && (f & 8) && (f & 0x40)) return bm.addr;
    }
    return 0;
  }

  tavernGirl(this: Buildings): number {
    const m = this.m;
    const heroFace = m.heroPerson().face;
    for (let i = 0; i < 0x1e; i++) {
      const bm = m.barmaid(i);
      const f = bm.flags;
      if (bm.port === this.port && (f & 8) && !(f & 0x40)) {
        if ((heroFace & 0x10) && !(f & 1)) return 0;
        return bm.addr;
      }
    }
    return 0;
  }

  async tavern(this: Buildings): Promise<unknown> {
    const m = this.m;
    const hero = m.heroPerson();
    this.tvA = Math.trunc(hero.getStats(6) / 3) & 0xff;
    const girlA = this.tavernGirlA();
    this.girl = this.tavernGirl();
    const drink = this.T.liquors[m.portEconomy(this.port).liquor];
    return this.ui.workbenches.runTavern(
      this,
      drink,
      girlA,
      () => (this.gambleG ??= new Gamble(this)).run(),
      async () => {},
    );
  }

  // 25d99 传闻 (heat = 饮酒量换算)
  async rumor(this: Buildings, heat: number): Promise<void> {
    const m = this.m;
    const g = m.globals;
    const w = getWorkState(m);
    const eco = m.portEconomy(this.port);
    const { message, sys } = this.c;
    const H = m.heroPerson();
    const D = m.heroInfo();
    const kinds = this.c.menuItems!(10);
    const fames = [D.tradeFame, D.pirateFame, D.adventureFame];
    let fame = 0;
    let di = 0;
    for (let i = 0; i < 3; i++) {
      if (fames[i] > fame) {
        di = i;
        fame = fames[i];
      }
    }
    this.randomTalk();
    if (fame < 1000) message!(0x24);
    else if (fame < 5000) message!(0x84, kinds[di], H.givenNameBytes, H.familyNameBytes);
    else message!(0x85, H.givenNameBytes, H.familyNameBytes);
    await this.wait();
    let done = false;
    if (g.commonChap) done = await this.rumorScenario();
    else if ((w.flags & 3) && !(w.flags & 4)) {
      await this.rumorNation();
      w.flags |= 2;
      done = true;
    }
    if (!done) {
      let found = -1;
      if (sys.rng.random(200) < H.getStats(7)) {
        for (let i = 0; i < 7; i++) {
          if (!sys.rng.random(3)) continue;
          const v = getCountryMonthlyExtra(m.country(i)).policy;
          if (v === 3 || v === 7) {
            found = i;
            break;
          }
        }
      }
      if (found >= 0) {
        this.talkClear();
        message!(0x25);
        message!(0x28, this.p.nations[found]);
        await this.wait();
      } else if (sys.rng.random((0x514 - 12 * heat) & 0xffff) > eco.commerce) {
        await this.rumorPort();
      } else {
        await this.rumorTrade();
      }
    }
    await this.closeTalk();
  }

  // 25d56 本国的消息
  async rumorNation(this: Buildings): Promise<void> {
    const { message } = this.c;
    this.talkClear();
    message!(0x199);
    message!(0x19a + (this.m.heroPerson().face & 15));
    message!(0x1a0);
    await this.wait();
  }

  // 25a99 随机邻近港口 (本港 ± random(5), 跳过 +15 bit4 的港) 的情报, 最多试 10 次
  async rumorPort(this: Buildings): Promise<void> {
    const m = this.m;
    const rng = this.c.sys.rng;
    const port = this.port;
    for (let n = 0; n < 10; n++) {
      const a = rng.random(5);
      const b = rng.random(2);
      if (!b && a > port) continue;
      if (b && a + port > 0x63) continue;
      const q = (b ? port + a : port - a) & 0xff;
      if (m.port(q).region & WorldConst.PORT_DISCOVERED_BIT) continue;
      return this.portInfo(q);
    }
  }

  // 25a1a 港口 q 的位置与特产
  async portInfo(this: Buildings, q: number): Promise<void> {
    const m = this.m;
    const { message } = this.c;
    const P = m.port(q);
    const E = m.portEconomy(q);
    this.talkClear();
    message!(0x25);
    this.latLong(P.x, P.y);
    message!(0x82, P.nameBytes);
    await this.wait();
    this.talkClear();
    if (E.specialtyGood !== GameConst.EMPTY_SLOT) message!(0x83, this.p.goods[E.specialtyGood]);
    else message!(0x2e6);
    await this.wait();
  }

  // 253b4 座标 → 纬度 (北/南 0x7e/0x7f) 与经度 (东/西 0x80/0x81)
  latLong(this: Buildings, x: number, y: number): void {
    const { message } = this.c;
    const v = domS16(0x280 - domS16(y));
    let di = 0x80;
    let si = (domS16(x) + 0x7bd) % 0x870;
    if (si > 0x438) {
      di = 0x81;
      si = 0x870 - si;
    }
    message!(v >= 0 ? 0x7e : 0x7f, Math.trunc(domS16(Math.abs(v) << 3) / 0x39));
    message!(di, Math.trunc(si / 6));
  }

  // 25ba4 随机舰队 (0x52d4 + 0x1e×random(10)) 的 +16..+1a 商品; 试 50 次都没有就改说港口情报
  async rumorTrade(this: Buildings): Promise<void> {
    const m = this.m;
    const rng = this.c.sys.rng;
    let cs = null;
    let k = 0;
    for (let n = 0; n < 0x32; n++) {
      cs = m.crewSlot(rng.random(10));
      k = rng.random(5);
      if (cs.getCargoGoods(k) !== GameConst.EMPTY_SLOT) break;
    }
    if (cs && cs.getCargoGoods(k) !== GameConst.EMPTY_SLOT) await this.rumorGoods(cs.getCargoGoods(k));
    else await this.rumorPort();
  }

  // 25b17 商品 g 最贵的地区 (物价表, 8 区)
  async rumorGoods(this: Buildings, g: number): Promise<void> {
    const m = this.m;
    const rng = this.c.sys.rng;
    const { message } = this.c;
    let top = 0;
    let best = 0;
    for (let r = 0; r < 8; r++) {
      const v = domS16(m.regionPrice(r).getSellBase(g));
      if (v > top && rng.random(8)) {
        top = v;
        best = r;
      }
    }
    this.talkClear();
    message!(0x34e, this.p.goods[g]);
    message!(0x181 + best);
    message!(0x34f);
    await this.wait();
  }

  // 25c01 剧本进行中 ([0d5e]) 的特别传闻
  async rumorScenario(this: Buildings): Promise<boolean> {
    const m = this.m;
    const w = getWorkState(m);
    const { message } = this.c;
    const ev = domS16(w.curKind);
    const who = w.targetPerson;
    const item = w.targetItemWord;
    if (ev === 0x0b && who !== 0xff) {
      for (let i = 0; i < GameConst.INV_SLOTS; i++) {
        const v = m.inventory(i);
        if (((v - item) & 0xff) === 0xf6 || v === (item & 0xff)) return false;
      }
    }
    if (!((ev === 0x0b && who !== 0xff) || ev === 5)) return false;
    if (domS16(who) % 3 !== this.port % 3) return false;
    const M = m.person(who & 0xff);
    if (M.stayPort !== GameConst.EMPTY_SLOT) {
      const P = m.port(M.stayPort);
      this.talkClear();
      message!(0x257, M.givenNameBytes, M.familyNameBytes, P.nameBytes);
      await this.wait();
      this.talkClear();
      message!(0x258, P.nameBytes);
      this.latLong(P.x, P.y);
      message!(0x259);
    } else {
      const kinds = this.c.menuItems!(11);
      const f = M.fleet;
      const r = f % 10;
      this.talkClear();
      message!(0x25a, M.givenNameBytes, M.familyNameBytes, this.p.nations[Math.trunc(f / 10)], kinds[r ? Math.trunc(r / 5) + 1 : 0]);
      await this.wait();
      this.talkClear();
      message!(0x25b);
    }
    await this.wait();
    return true;
  }

  // 0fea:3048 = 12ee8: 本港人物中 +2f bit4 的 (酒馆里的航海者); 都没有时 [0538] = FF 并返回原数量
  tavernPersons(this: Buildings): number {
    const m = this.m;
    const L = this.portPersonsAll();
    const keep = L.filter(n => m.person(n).flags & 0x10);
    if (!keep.length) {
      this.setPersons(L);
      this.c.persons![0] = 0xff;
      return L.length;
    }
    this.setPersons(keep);
    return keep.length;
  }

  // 26000 自我介绍文本 (不弹对话框, 供工作台人物卡显示); 同时设置 treat() 需要的 aef0
  chatIntroText(this: Buildings, who: number): string {
    const m = this.m;
    const { sys } = this.c;
    const M = m.person(who);
    this.aef0 = 0;
    if (m.heroPerson().fleet === M.fleet) {
      const r = sys.rng.random(3);
      return this.captureMessage(r === 0 ? 0x86 : r === 1 ? 0x87 : 0x88);
    }
    const f = M.fleet;
    if (f < 0x46 && f >= 0x3c) {
      this.aef0 = 1;
      return this.captureMessage(0x35b + sys.rng.random(2));
    }
    const lead = this.captureMessage(0x29);
    if (f === GameConst.EMPTY_SLOT) return `${lead}\n${this.captureMessage(0x2b)}`;
    const kinds = this.c.menuItems!(11);
    const r = f % 10;
    const kind = kinds[r ? Math.trunc(r / 5) + 1 : 0];
    const nation = this.p.nations[Math.trunc(f / 10)];
    const body = M.role === 1
      ? this.captureMessage(0x89, nation, kind, M.givenNameBytes)
      : this.captureMessage(0x8a, nation, kind, this.T.crewRoles[M.role], M.givenNameBytes);
    return `${lead}\n${body}`;
  }

  // 工作台人物卡的行动入口: 保持原版 2633b / 264a0 / 26708 的行为与台词
  async chatAction(this: Buildings, who: number, action: string, strict = 1): Promise<number> {
    const m = this.m;
    this.mate = m.person(who).addr;
    this.mateNo = who;
    this.talkPerson(who);
    let r = 1;
    if (action === "treat") r = await this.treat();
    else if (action === "info") r = await this.mateInfo();
    else if (action === "hire") r = await this.mateHire(strict);
    else if (action === "stats") r = await this.mateStats();
    await this.closeTalk();
    return r;
  }

  // [0d5e] 剧本中, 对象是剧本人物时: 返回 null = 没有剧本动作
  async mateScenario(this: Buildings, needItem: boolean): Promise<number | null> {
    const m = this.m;
    const w = getWorkState(m);
    const ev = domS16(w.curKind);
    if (!m.globals.commonChap || (w.targetPerson & 0xff) !== this.mateNo) return null;
    if (ev === 0x0b && (!needItem || w.targetItemWord)) {
      this.talkPerson(this.mateNo);
      await this.questItem();
      await this.closeTalk();
      return 1;
    }
    if (ev === 5 && w.targetItemWord) return this.questReward();
    return null;
  }

  // 2633b 请客喝酒
  async treat(this: Buildings): Promise<number> {
    const m = this.m;
    const { message } = this.c;
    const k = m.portEconomy(this.port).liquor;
    const price = this.T.liquorPrice[k];
    const M = personByAddr(m, this.mate);
    const H = m.heroPerson();
    if (this.money < price) {
      this.talkClear();
      message!(0x4c);
      await this.wait();
      return 1;
    }
    this.payMoney(price);
    const sc = await this.mateScenario(true);
    if (sc !== null) return sc;
    this.talkClear();
    let mul: number;
    if (!((H.flags ^ M.flags) & 3)) {
      message!(0x331 * this.aef0 + 0x2c);
      mul = 3;
    } else {
      message!(0x330 * this.aef0 + 0x2d);
      mul = 1;
    }
    await this.wait();
    M.loyalty = domUmin16(((M.flags & 0x40 ? 2 : 1) * 6 * mul + M.loyalty) & 0xffff, 100);
    let mx = 0;
    let di = 0;
    for (let i = 0; i < 5; i++) {
      if (M.getStats(i) > mx) {
        di = i;
        mx = M.getStats(i);
      }
    }
    if (M.loyalty > 0x1e && mx > 0x4b) {
      this.talkClear();
      message!(0x2e);
      message!(0x8b, this.T.stats[di]);
      await this.wait();
    }
    return 1;
  }

  // 264a0 航海者情报: 附近港口 (本港 + random(8) − random(4)) 停留的人物
  async mateInfo(this: Buildings): Promise<number> {
    const m = this.m;
    const { message, sys } = this.c;
    const sc = await this.mateScenario(false);
    if (sc !== null) return sc;
    let q = domUmin16(0x63, sys.rng.random(8) + this.port);
    q = (q - domUmin16(sys.rng.random(4), q)) & 0xff;
    let i = 0;
    let rec = null;
    for (; i < WorldConst.TOTAL_PERSONS; i++) {
      const p = m.person(i);
      if (p.stayPort === q && (p.face & 0x20)) {
        rec = p;
        break;
      }
    }
    const P = m.port(q);
    this.talkClear();
    if (q === this.port) message!(0x2f, this.T.liquors[m.portEconomy(this.port).liquor]);
    else if (i !== WorldConst.TOTAL_PERSONS) message!(0x23a, P.nameBytes, rec!.familyNameBytes);
    else message!(0x23b, P.nameBytes);
    await this.wait();
    return 1;
  }

  // 新增 (非原版): 查看航海者能力 — 复用「情报 → 人物情报」的 Commands.personInfo
  mateStatsLabel(this: Buildings): Uint8Array { return encodeTextLossy(this.c.font, "查看能力{00}"); }

  async mateStats(this: Buildings): Promise<number> {
    const { win } = this.c;
    const cm = this.p.commandsObj?.();
    if (!cm) return 1;
    await this.ui.primitives.suspendTalkDuring(
      async () => {
        win!.save(0x0f, 0x20, 0x28, 0x160);
        const data = cm.personInfo(this.mateNo, 0x0f, 0);
        await this.ui.workbenches.runPersonInfo(data, () => this.wait());
        await win!.close();
      },
      () => this.talkPerson(this.mateNo),
    );
    return 1;
  }

  // 26708 雇用 (strict: 需要好感 > 30)
  async mateHire(this: Buildings, strict: number): Promise<number> {
    const m = this.m;
    const { message, sys } = this.c;
    const M = personByAddr(m, this.mate);
    const H = m.heroPerson();
    const sc = await this.mateScenario(false);
    if (sc !== null) return sc;
    this.talkTop(m.globals.hero);
    message!(0x30);
    await this.wait();
    await this.closeTalk();
    this.ui.primitives.reopenTalk(() => this.talkPerson(this.mateNo));
    if (!(await this.mateHireCheck(strict))) return 1;
    let mx = 0;
    let di = 0;
    for (let i = 0; i < 7; i++) {
      if (M.getStats(i) > mx) {
        di = i;
        mx = M.getStats(i);
      }
    }
    const worth = domS16(M.getStats(di) * (M.navLevel + M.battleLevel));
    let need = domS16(H.getStats(di) * (H.navLevel + H.battleLevel));
    need = (need + Math.trunc(domS16(need * m.heroInfo().rank) / 10)) & 0xffff;
    if (((sys.rng.random(0x14) + worth) & 0xffff) < need) return this.mateFee(worth);
    this.talkClear();
    message!(0x91);
    await this.wait();
    return 1;
  }

  // 265bd
  async mateHireCheck(this: Buildings, strict: number): Promise<0 | 1> {
    const m = this.m;
    const { message } = this.c;
    const M = personByAddr(m, this.mate);
    const no = async (n: number): Promise<0> => {
      this.talkClear();
      message!(n);
      await this.wait();
      return 0;
    };
    if (M.role) return no(0x31);
    let free = false;
    for (let i = 0; i < GameConst.PARTY_SLOTS; i++) if (m.partyCrew(i) === GameConst.EMPTY_SLOT) free = true;
    if (!free) return no(0x8c);
    if (strict && M.loyalty <= 0x1e) return no(0x8d);
    return 1;
  }

  // 26628 谈薪水; 返回 0 = 已雇用 (结束菜单)
  async mateFee(this: Buildings, worth: number): Promise<number> {
    const m = this.m;
    const { message, menu, sys } = this.c;
    const M = personByAddr(m, this.mate);
    const r = sys.rng.random(3);
    const fee = (domUmin16(Math.trunc(worth / 400) + r + 1, 0x14) * 10) & 0xff;
    this.talkClear();
    message!(0x8e, fee);
    if (!(await menu!.yesNo())) {
      this.talkClear();
      message!(0x8f);
      await this.wait();
      return 1;
    }
    this.talkClear();
    message!(0x90);
    await this.wait();
    M.stayPort = GameConst.EMPTY_SLOT;
    M.fleet = m.heroPerson().fleet;
    M.role = 6;
    M.loyalty = domUmin16(M.loyalty + 10, 100);
    for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
      if (m.partyCrew(i) === GameConst.EMPTY_SLOT) {
        m.setPartyCrew(i, this.mateNo);
        setPartySalaryUnit(m, i, Math.trunc(fee / 10));
        break;
      }
    }
    return 0;
  }

  // 2614f 剧本: 向对象买剧本道具 [0d8c] (1000 金)
  async questItem(this: Buildings): Promise<void> {
    const m = this.m;
    const { message, menu } = this.c;
    const item = getWorkState(m).targetItem;
    const end = async (n: number): Promise<void> => {
      message!(n);
      await this.wait();
    };
    for (let i = 0; i < GameConst.INV_SLOTS; i++) {
      if (((m.inventory(i) - item) & 0xff) === 0xf6) return end(0x36f);
    }
    message!(0x25c, m.item(item).nameBytes);
    await this.wait();
    this.talkClear();
    message!(0x25d);
    if (!(await menu!.yesNo())) return;
    if (this.money < 1000) {
      this.talkClear();
      return end(0x25f);
    }
    this.talkClear();
    message!(0x25e);
    await this.wait();
    for (let i = 0; i < GameConst.INV_SLOTS; i++) {
      if (m.inventory(i) === GameConst.EMPTY_SLOT) {
        const v = (item - 10) & 0xff;
        m.setInventory(i, v);
        m.discovery(m.item(v).power).flags |= DiscoveryFlag.KNOWN;
        this.money = (this.money - 1000) | 0;
        this.p.panels();
        return;
      }
    }
    this.talkClear();
    return end(0x370);
  }

  // 26246 剧本: 交付后的报酬 (或被骗)
  async questReward(this: Buildings): Promise<number> {
    const m = this.m;
    const w = getWorkState(m);
    const { message, sys } = this.c;
    const M = personByAddr(m, this.mate);
    const H = m.heroPerson();
    const hero = m.globals.hero;
    this.talkTop(hero);
    message!(0x260, M.givenNameBytes, M.familyNameBytes);
    await this.wait();
    const escaped = sys.rng.random(100) > H.getStats(7) && !sys.rng.random(3);
    const n = escaped ? 0 : domS16(w.rewardScale);
    this.ui.primitives.switchTalkSpeaker(() => this.talkPerson(this.mateNo), () => this.talkClear());
    if (escaped) message!(0x262);
    else message!(0x261, domS16(5 * n));
    await this.wait();
    this.ui.primitives.switchTalkSpeaker(() => this.talkTop(hero), () => this.talkClearTop());
    message!(escaped ? 0x265 : 0x266);
    await this.wait();
    await this.ui.stage.runClassicAsync(() => this.closeTalk());
    if (escaped) {
      M.stayPort = M.stayPort >= 0x2a ? sys.rng.random(0x3a) + 0x2a : sys.rng.random(0x2a);
      return 0;
    }
    this.money = (this.money + 50000 * n) | 0;
    w.targetItemWord = 0;
    this.p.panels();
    return 1;
  }

  // 2761f 女郎招呼
  async girlHello(this: Buildings): Promise<void> {
    const m = this.m;
    if (!(m.heroPerson().face & 0x10)) return;
    const g = barmaidByAddr(m, this.girl);
    this.talkGirl(this.girlFace(), g.addr);
    this.talkMessage2(g.quest !== GameConst.EMPTY_SLOT && g.questDays === 0 ? 0x133 : 0x134);
    await this.wait();
    await this.closeTalk();
  }

  // ================= 酒馆: 酒吧女郎 1fd9:75a7 (RE_NOTES 17.8) =================
  girlFace(this: Buildings): number { return Math.trunc((this.girl - this.m.barmaid(0).addr) / 0x13) + 0x61; }
  girlOffersVoyageGift(this: Buildings): boolean { return !(this.m.heroPerson().face & 0x10); }
  payGirlAdmission(this: Buildings): boolean {
    if (this.money < 10) return false;
    this.money -= 10;
    return true;
  }

  async barGirl(this: Buildings): Promise<void> {
    const m = this.m;
    const g = barmaidByAddr(m, this.girl);
    const all = this.c.menuItems!(14);
    const items: Uint8Array[] = [];
    const kinds: number[] = [];
    if (this.girlOffersVoyageGift()) {
      items.push(all[0], all[1]);
      kinds.push(0, 1);
    }
    items.push(all[2], all[3]);
    kinds.push(2, 3);
    this.greet(0x92, g.nameBytes);
    await this.wait();
    if (!this.payGirlAdmission()) {
      this.crewSpeaks([4, 3, 5, 2, 6]);
      this.c.message!(0x93);
      await this.wait();
      await this.closeTalk();
      return;
    }
    for (;;) {
      const sel = await this.menu(items);
      if (sel === 0xff) return;
      const k = kinds[sel];
      if (k !== 1) this.talkGirl(this.girlFace(), g.addr);
      await [() => this.girlVoyage(), () => this.girlGift(), () => this.girlSurvey(), () => this.girlInfo()][k]();
      if (k !== 1) await this.closeTalk();
    }
  }

  // 26941 航海见闻
  girlVoyageChoices(this: Buildings): number[] {
    const L: number[] = [];
    for (let i = 0; i < 0x5a; i++) {
      const f = this.m.discovery(i).flags;
      if (!(f & DiscoveryFlag.FOUND) && (f & DiscoveryFlag.KNOWN)) L.push(i);
    }
    return L;
  }

  async girlVoyage(this: Buildings): Promise<void> {
    const g = barmaidByAddr(this.m, this.girl);
    const lvl = (g.flags & 0x30) >> 4;
    const L = this.girlVoyageChoices();
    if (!L.length) {
      this.talkMessage2(0x138);
      await this.wait();
      return;
    }
    this.setPersons(L);
    const r = await this.listSel().select(0x92, L.length);
    if (r === -1) return;
    const n = this.c.persons![r] & 0xff;
    await this.discInfo(n);
    await this.shareGirlVoyage(n, this.girlDialogue(), lvl);
  }

  async shareGirlVoyage(this: Buildings, n: number, dialogue: GirlDialogue, lvl?: number): Promise<void> {
    const m = this.m;
    const gv = m.globals;
    const g = barmaidByAddr(m, this.girl);
    const d = m.discovery(n);
    lvl ??= (g.flags & 0x30) >> 4;
    const MSG = [0x13a, 0x13b, 0x13c, 0x13d, 0x13e, 0x13f, 0x140, 0x13b];
    let v = (Math.trunc(d.importance / 10) + 1) & 0xff;
    dialogue.say(0x139);
    if (lvl >= 2) {
      v = (v << 1) & 0xff;
      dialogue.append(MSG[d.flags & DiscoveryFlag.KIND_MASK]);
      gv.dailyFlags &= 0xbf;
    }
    await dialogue.wait();
    if (!(gv.dailyFlags & 0x40)) {
      g.affection = domUmin16(g.affection + v, 100);
      gv.dailyFlags |= 0x40;
    }
  }

  discoveryDetails(this: Buildings, n: number): {
    title: string;
    category: string;
    importance: string;
    description: string;
    imageUrl: string | null;
  } {
    const { codec, printf, art } = this.c;
    const B = this.BG;
    const d = this.m.discovery(n);
    const rec = ListSelect.colonyRec(this.c as never, n);
    const imp = this.c.menuItems!(0x22);
    return {
      title: decodeCleanCstr(codec, rec),
      category: captureConsoleText(this.c, () => printf!(B.cat as Uint8Array, B.discCats[d.flags & DiscoveryFlag.KIND_MASK])),
      importance: captureConsoleText(this.c, () => printf!(B.imp as Uint8Array, imp[Math.trunc(d.importance / 0x19)] ?? Uint8Array.of(0))),
      description: decodeCleanCstr(codec, rec.subarray(0x10)),
      imageUrl: art?.discoveryUrl?.(rec[0x0f]) ?? null,
    };
  }

  // 2e09:681c (348ac → 347a0) 发现物数据窗口
  async discInfo(this: Buildings, n: number): Promise<void> {
    const m = this.m;
    const { con, printf, kao, scr, win } = this.c;
    const B = this.BG;
    const d = m.discovery(n);
    m.globals.discoveryId = n;                                                     // 348ac: [8246] = 发现物编号
    const handled = await this.ui.primitives.showInfoLines(() => {
      const { title, category, importance, description, imageUrl } = this.discoveryDetails(n);
      const descLines: string[] = [];
      for (let i = 0; i < description.length; i += 24) descLines.push(description.slice(i, i + 24));
      return { title, lines: [category, importance, "", ...descLines], imageUrl };
    });
    if (handled !== null) return;
    const imp = this.c.menuItems!(0x22);
    const rec = ListSelect.colonyRec(this.c as never, n);
    await win!.open(0x0f, 0x20, 0x1c, 0xd0, 0);                              // seg0:74f7
    kao!.drawItem(scr, rec[0x0f], 0x11, 0x30);                               // seg0:7d4c
    con!.puts(B.discHdr as Uint8Array);
    con!.setCursor(0x18, 0x30);
    printf!(B.s as Uint8Array, rec);
    con!.setCursor(0x20, 0x48);
    printf!(B.cat as Uint8Array, B.discCats[d.flags & DiscoveryFlag.KIND_MASK]);
    con!.setCursor(0x18, 0x58);
    printf!(B.imp as Uint8Array, imp[Math.trunc(d.importance / 0x19)] ?? Uint8Array.of(0));
    con!.left = 0x11;
    con!.right = 0x28;
    con!.lineH = 0x10;
    con!.setCursor(0x13, 0x70);
    printf!(B.s as Uint8Array, rec.subarray(0x10));
    await this.wait();
    await this.closeTalk();
    con!.lineH = 0x18;
  }

  // 26a64 送她礼物
  girlGiftChoices(this: Buildings): number[] {
    const m = this.m;
    const L: number[] = [];
    for (let i = 0; i < GameConst.INV_SLOTS; i++) {
      const it = m.inventory(i);
      if (it === GameConst.EMPTY_SLOT) continue;
      const t = m.item(it).kindFlags & ItemFlag.KIND_MASK;
      if (t === 0x0a || t === 0x0b) L.push(it);
    }
    return L;
  }

  async girlGift(this: Buildings): Promise<void> {
    const m = this.m;
    const g = barmaidByAddr(m, this.girl);
    const lvl = (g.flags & 0x30) >> 4;
    const L = this.girlGiftChoices();
    if (!L.length) {
      this.talkGirl(this.girlFace(), g.addr);
      this.talkMessage2(g.flags & 1 ? 0x14a : 0x14b);
      await this.wait();
      await this.closeTalk();
      return;
    }
    this.setPersons(L);
    let it: number;
    for (;;) {
      const r = await this.listSel().select(0x8d, L.length);
      if (r === -1) return;
      it = this.c.persons![r] & 0xff;
      const picked = await this.ui.primitives.showInfoLines(() => {
        const item = m.item(it);
        return {
          title: decodeCleanCstr(this.c.codec, item.nameBytes),
          lines: this.itemInfoLines(it, 0),
          buttons: ["是", "否"],
          imageUrl: this.c.art?.itemUrl?.(item.icon) ?? null,
        };
      });
      if (picked !== null) {
        if (picked === 0) break;
      } else {
        this.table();                                                        // 0fea:b6bc
        this.itemInfo(it, 0);
        if (await this.c.menu!.yesNo()) break;
      }
    }
    this.talkGirl(this.girlFace(), g.addr);
    await this.giveGirlGift(it, this.girlDialogue(), lvl);
    await this.closeTalk();
  }

  girlGiftEffect(this: Buildings, it: number, lvl = (barmaidByAddr(this.m, this.girl).flags & 0x30) >> 4): { add: number; msg: number } {
    const item = this.m.item(it);
    const t = item.kindFlags & ItemFlag.KIND_MASK;
    let add = domUmin16(item.power, 10);
    let msg = 0;
    if (lvl === 0) {
      if (t === 0x0a) msg = 0x142;
    } else if (lvl === 1) {
      if (t === 0x0b) msg = 0x143;
    } else if (lvl === 3) {
      msg = 0x144;
    }
    if (msg) add = (add << 1) & 0xff;
    return { add, msg };
  }

  async giveGirlGift(this: Buildings, it: number, dialogue: GirlDialogue, lvl?: number): Promise<void> {
    const m = this.m;
    const g = barmaidByAddr(m, this.girl);
    dialogue.say(0x141);
    const { add, msg } = this.girlGiftEffect(it, lvl);
    if (msg) {
      dialogue.append(msg);
      if (g.affection >= 0x50) {
        await dialogue.wait();
        dialogue.say(0x145);
      }
    }
    await dialogue.wait();
    g.affection = domUmin16(g.affection + add, 100);
    for (let i = 0; i < GameConst.INV_SLOTS; i++) {
      if (m.inventory(i) === it) {
        m.setInventory(i, GameConst.EMPTY_SLOT);
        break;
      }
    }
  }

  /** 取得道具详情行数组（DOM 与弹窗共用：保留外传原生 UTF-8 说明中的全角标点如「～」） */
  itemInfoLines(this: Buildings, it: number, flag = 0): string[] {
    const item = this.m.item(it);
    const lines = captureConsoleText(this.c, () => this.itemInfo(it, flag)).split("\n").map(s => toSimp(s.trim())).filter(Boolean);
    const rawDesc = String((this.c.portAssets?.itemMes as Record<number, string> | string[] | undefined)?.[it] ?? "").replace(/\{00\}/g, "").trim();
    if (this.m.isGaiden && rawDesc) {
      const t = item.kindFlags & ItemFlag.KIND_MASK;
      const keepCount = t <= 3 || t === 6 ? 2 : 1;
      lines.splice(keepCount, Math.max(0, lines.length - keepCount), ...rawDesc.split("\n").map(s => toSimp(s.trim())).filter(Boolean));
    }
    return lines;
  }

  // 29340 道具数据
  itemInfo(this: Buildings, it: number, flag: number): void {
    const { con, printf, kao, scr, font } = this.c;
    const B = this.BG;
    const item = this.m.item(it);
    const t = item.kindFlags & ItemFlag.KIND_MASK;
    const v = item.power;
    const rawMes = String((this.c.portAssets?.itemMes as Record<number, string> | string[] | undefined)?.[it] ?? "");
    const mesWithZero = rawMes.endsWith("{00}") ? rawMes : `${rawMes}{00}`;
    const desc = encodeTextLossy(font, mesWithZero);
    con!.setCursor(0x10, 0x90);
    printf!(B.itemHdr as Uint8Array, item.nameBytes, B.itemTypes[t]);
    this.ui.stage.runClassicOnly(() => kao?.drawItemIcon?.(scr, item.icon, 0x10, 0xc0));
    if (flag && (item.kindFlags & ItemFlag.EQUIPPED)) con!.puts(B.equip as Uint8Array);
    const lv = this.c.menuItems!(0x22);
    con!.setCursor(0x10, 0xa8);
    if (t <= 3) printf!(B.atk as Uint8Array, lv[Math.max(0, Math.min(4, v >= 0x23 ? 4 : Math.trunc((v - 5) / 6)))]);
    if (t === 6) printf!(B.def as Uint8Array, lv[Math.max(0, Math.min(4, v > 0x28 ? 4 : Math.trunc((v - 10) / 10)))]);
    con!.puts(B.color0 as Uint8Array);
    con!.right = 0x35;
    con!.lineH = 0x10;
    con!.left = 0x1e;
    con!.setCursor(0x1e, 0xb0);
    con!.puts(desc);
    con!.lineH = 0x18;
  }

  girlDialogue(this: Buildings): GirlDialogue {
    return {
      say: (n, ...args) => this.talkMessage2(n, ...args),
      append: (n, ...args) => this.c.message!(n, ...args),
      position: (x, y) => this.latLong(x, y),
      wait: () => this.wait(),
    };
  }

  girlSurveyMinimum(this: Buildings): number {
    const g = barmaidByAddr(this.m, this.girl);
    return this.m.heroPerson().face & 0x10 ? 0 : Math.trunc(0x50 / ((g.flags & 1) + 1)) & 0xff;
  }

  surveyFleetKinds(this: Buildings, n: number): Uint8Array[] { return this.c.menuItems!(n === 6 ? 0x2d : 0x2c); }

  // 26ece 调查结果
  async girlSurvey(this: Buildings): Promise<void> {
    const m = this.m;
    const g = barmaidByAddr(m, this.girl);
    if (g.quest !== GameConst.EMPTY_SLOT) {
      if (g.questDays) {
        this.talkMessage2(0x219);
        await this.wait();
      } else {
        await this.surveyReport();
      }
      return;
    }
    if (this.girlSurveyMinimum() > g.affection) {
      this.talkMessage2(0x215);
      await this.wait();
      return;
    }
    await this.surveyAsk();
  }

  // 26bdc 委托调查
  async surveyAsk(this: Buildings, menuOptions?: { keepWideTalkOnCancel?: boolean }): Promise<number | undefined> {
    const m = this.m;
    const g = barmaidByAddr(m, this.girl);
    this.talkMessage2(0x216);
    const n = await this.menu(this.BG.nations, menuOptions);
    if (n === 0xff) return n;
    g.quest = n;
    this.talkMessage2(0x217);
    const k = await this.menu(this.surveyFleetKinds(n), menuOptions);
    if (k === 0xff) {
      g.quest = GameConst.EMPTY_SLOT;
      return k;
    }
    this.startGirlSurvey(n, k);
    this.talkMessage2(0x218, g.questDays);
    await this.wait();
    return undefined;
  }

  startGirlSurvey(this: Buildings, n: number, k: number): void {
    const m = this.m;
    const g = barmaidByAddr(m, this.girl);
    g.quest = n | (k << 4);
    const r = this.c.sys.rng.random(3);
    const div = ((m.heroPerson().face & 0x10) + 1) * 5;
    g.questDays = (r + Math.trunc(domS16(0x6e - g.affection) / div)) & 0xff;
  }

  // 26cb4 调查报告
  async surveyReport(this: Buildings, { say, append, position, wait }: GirlDialogue = this.girlDialogue()): Promise<void> {
    const m = this.m;
    const g = barmaidByAddr(m, this.girl);
    const v = g.quest;
    const nat = v & 0x0f;
    const k = v >> 4;
    const items = this.surveyFleetKinds(nat);
    say(0x21a);
    await wait();
    if (nat !== 6) {
      say(0x21b, this.BG.nations[nat]);
      append(0x21c, items[k]);
    } else {
      say(0x21c, items[k]);
    }
    await wait();
    const lo = this.BG.survey[k];
    const hi = this.BG.survey[k + 1];
    for (let i = lo; i < hi; i++) {
      const F = m.fleet((nat * 10 + i) & 0xff);
      if (!(F.flags & FleetFlag.AT_SEA)) {
        append(0x22c, i - lo + 1);
        await wait();
        continue;
      }
      const t = F.mission;
      const q = F.target;
      const port = (): Uint8Array => m.port(q).nameBytes;
      const who = (): Uint8Array => m.person(q).familyNameBytes;
      say(0x21d, m.person(F.admiral).familyNameBytes);
      if (t <= 2) append(0x21e, port());
      else if (t === 3) append(0x226, port());
      else if (t === 4) append(0x227);
      else if (t <= 7) append(0x21f, who());
      else if (t === 8) append(0x225, who());
      else if (t === 9) append(0x224, port());
      await wait();
      if (F.cargoGood !== GameConst.EMPTY_SLOT) {
        say(0x220, this.BG.goods[F.cargoGood]);
        await wait();
      }
      say(0x229);
      position(F.x, F.y);
      append(0x22a);
      await wait();
    }
    g.quest = GameConst.EMPTY_SLOT;
    g.questDays = GameConst.EMPTY_SLOT;
  }

  // 272c5 探听情报
  girlWorkAvailable(this: Buildings): boolean { return !!(this.m.globals.commonChap && this.m.globals.commonSec); }

  async girlInfo(this: Buildings): Promise<void> {
    const menu = this.c.menu!;
    const items = this.c.menuItems!(0x0d);
    this.talkMessage2(0x18e);
    for (;;) {
      if (!this.girlWorkAvailable()) menu.disabled = 1;
      const sel = await this.menu(items, { keepWideTalkOnCancel: true });
      if (sel === 0xff) return;
      const result = await [() => this.girlWork(), () => this.girlLikes(), () => this.girlAge()][sel]();
      if (result === 0xff && this.ui.primitives.hasActiveTalk()) this.talkMessage2(0x18e);
    }
  }

  // 27224 她的喜好
  async girlLikes(this: Buildings, { say, wait }: GirlDialogue = this.girlDialogue()): Promise<void> {
    const g = barmaidByAddr(this.m, this.girl);
    const lvl = (g.flags & 0x30) >> 4;
    const inc = (lvl & 0xfe) + 2;
    if (this.c.sys.rng.random(0x32) < g.affection) {
      say(0x195 + lvl);
      g.affection = domUmin16(g.affection + inc, 100);
    } else {
      say(0x193);
    }
    await wait();
  }

  // 27299 她的芳龄
  async girlAge(this: Buildings, { say, wait }: GirlDialogue = this.girlDialogue()): Promise<void> {
    const g = barmaidByAddr(this.m, this.girl);
    if (g.affection > 0x50) say(0x194, g.age);
    else say(0x193);
    await wait();
  }

  // 26f2f 工作的情报 (剧本)
  async girlWork(
    this: Buildings,
    { say, append, position, wait }: GirlDialogue = this.girlDialogue(),
    askSurvey: () => Promise<number | undefined> | void = () => this.surveyAsk({ keepWideTalkOnCancel: true }),
  ): Promise<number | undefined> {
    const m = this.m;
    const gv = m.globals;
    const w = getWorkState(m);
    const g = barmaidByAddr(m, this.girl);
    const { sys } = this.c;
    const t = w.curKind;
    const a = w.targetPerson & 0xff;
    const c8 = w.targetItemWord;
    const end = async (msg: number): Promise<undefined> => {
      say(msg);
      await wait();
      return undefined;
    };
    if (t === 0x0c || t === 4) {
      const res = await askSurvey();
      return typeof res === "number" ? res : undefined;
    }
    if (t === 9) return end(0x24a);
    if (t === 0x0a) return end(0x24b);
    if (t === 0x0b) {
      for (let i = 0; i < GameConst.INV_SLOTS; i++) {
        const it = m.inventory(i);
        if (((it - c8) & 0xff) === 0xf6) {
          say(0x3fa, m.item(it).nameBytes);
          return undefined;
        }
        if (it === (c8 & 0xff)) {
          say(0x3fb, m.item(it).nameBytes);
          if (!(gv.dailyFlags & 0x40)) {
            g.affection = domUmin16(g.affection + 10, 100);
            gv.dailyFlags |= 0x40;
          }
          return undefined;
        }
      }
      return end(w.targetPerson === 0xff ? 0x24c : 0x24d);
    }
    if (t === 5) return end(0x24d);
    const P = m.port(a);
    const E = m.portEconomy(a);
    const where = async (): Promise<undefined> => {
      position(P.x, P.y);
      append(0x252);
      await wait();
      return undefined;
    };
    if (t === 3) {
      say(0x24e);
      return where();
    }
    if (t === 7 || t === 8) {
      if (a === gv.port) return end(0x249);
      say(domS16(c8) >= 4 ? 0x250 : 0x24f, this.BG.nations[c8]);
      append(0x251, P.nameBytes);
      return where();
    }
    const lucky = (): boolean => {
      const r = sys.rng.random(0x96);
      return m.heroPerson().getStats(6) + g.affection > r || !!(m.heroPerson().face & 0x10);
    };
    if (t === 1) {
      if (a === gv.port) return end(0x249);
      if (!lucky()) return end(0x18f);
      say(0x191, P.nameBytes);
      append(0x181 + E.priceRegion);
      append(0x192);
      await wait();
      return undefined;
    }
    if (t === 2 || t === 6) {
      if (!lucky()) return end(0x18f);
      let found = 0xff;
      for (let i = 0; i < 0x28; i++) {
        const e = m.portEconomy(i);
        if (e.specialtyGood === c8 && e.specialtyLevel * 10 <= domS16(e.commerce)) {
          found = i;
          break;
        }
      }
      if (found !== 0xff) {
        say(0x190, this.BG.goods[c8], m.port(found).nameBytes);
        await wait();
        return undefined;
      }
      for (let k = 0x0c; k >= 0; k--) {
        const R = m.regionPrice(k);
        for (let j = 0; j < 9; j++) {
          if (R.getBuyGoods(j) === c8) {
            found = k;
            break;
          }
        }
      }
      if (found === 0xff) return end(0x18f);
      say(0xca, this.BG.goods[c8]);
      append(0x181 + found);
      append(0xcb);
      await wait();
      return undefined;
    }
    await wait();
    return undefined;
  }
}

export function installTavern(proto: Buildings): void {
  const { constructor: _ctor, ...desc } = Object.getOwnPropertyDescriptors(TavernMixin.prototype);
  Object.defineProperties(proto, desc);
}
