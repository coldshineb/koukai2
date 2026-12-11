// scenes/tavern/talk.ts — TavernMixin: 饮酒叙话、传闻与航海者闲聊
// 这组方法由 tavern.ts 的 mixinMethods 挂到 TavernMixin.prototype 上； 方法里的 this 即 TavernMixin（ThisType）。
import type { TavernMixin } from "../tavern.ts";
import { MenuId } from "../../model/flags.ts";
import { MessageId } from "../../text/message_ids.ts";
import { Gamble } from "../gamble.ts";
import { GameConst } from "../../model/flags.ts";
import { WorldConst, getCountryMonthlyExtra, getWorkState } from "../../model/world_helpers.ts";
import { domS16 } from "../../domain/economy.ts";
import type { TextSink } from "../../ports/context.ts";
import type { Buildings } from "../buildings.ts";

export const talkMethods = {

  // 27592 / 275d2 本港的酒吧女郎 (m.barmaid(i))
  tavernGirlA(this: Buildings): number {
    const m = this.m;
    if (m.heroPerson().face & 0x10) return 0;
    for (let i = 0; i < 0x1e; i++) {
      const bm = m.barmaid(i);
      const f = bm.flags;
      if (bm.port === this.port && (f & 8) && (f & 0x40)) return bm.ref;
    }
    return 0;
  },

  tavernGirl(this: Buildings): number {
    const m = this.m;
    const heroFace = m.heroPerson().face;
    for (let i = 0; i < 0x1e; i++) {
      const bm = m.barmaid(i);
      const f = bm.flags;
      if (bm.port === this.port && (f & 8) && !(f & 0x40)) {
        if ((heroFace & 0x10) && !(f & 1)) return 0;
        return bm.ref;
      }
    }
    return 0;
  },

  async tavern(this: Buildings): Promise<unknown> {
    const m = this.m;
    const hero = m.heroPerson();
    this.tvA = Math.trunc(hero.getStats(6) / 3) & 0xff;
    const girlA = this.tavernGirlA();
    this.girl = this.tavernGirl();
    const drink = this.T.liquors[m.portEconomy(this.port).liquor];
    return this.ui.workbenches.runTavern?.(
      this,
      drink,
      girlA,
      () => (this.gambleG ??= new Gamble(this)).run(),
    );
  },

  // 25d99 传闻 (heat = 饮酒量换算)
  async rumor(this: Buildings, heat: number): Promise<void> {
    const m = this.m;
    const g = m.globals;
    const w = getWorkState(m);
    const eco = m.portEconomy(this.port);
    const { message, sys } = this.c;
    const H = m.heroPerson();
    const D = m.heroInfo();
    const kinds = this.c.menuItems!(MenuId.NAVIGATOR_FAME_TYPES);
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
    if (fame < 1000) message!(MessageId.ThankForDrinks);
    else if (fame < 5000) message!(MessageId.RecognizeFamousNavigator, kinds[di], H.givenName, H.familyName);
    else message!(MessageId.ThankFamousNavigatorForDrinks, H.givenName, H.familyName);
    await this.wait();
    let done = false;
    if (g.commonChap) done = await this.rumorStory();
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
        message!(MessageId.However);
        message!(MessageId.BeingPursued, this.p.nations[found]);
        await this.wait();
      } else if (sys.rng.random((0x514 - 12 * heat) & 0xffff) > eco.commerce) {
        await this.rumorPort();
      } else {
        await this.rumorTrade();
      }
    }
    await this.closeTalk();
  },

  // 25d56 本国的消息
  async rumorNation(this: Buildings): Promise<void> {
    const { message } = this.c;
    this.talkClear();
    message!(MessageId.RoyalSummonsRumorPrefix);
    message!(MessageId.KingManuel + (this.m.heroPerson().face & 15));
    message!(MessageId.SeekingHeroSuffix);
    await this.wait();
  },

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
  },

  // 25a1a 港口 q 的位置与特产
  async portInfo(this: Buildings, q: number): Promise<void> {
    const m = this.m;
    const { message } = this.c;
    const P = m.port(q);
    const E = m.portEconomy(q);
    this.talkClear();
    message!(MessageId.However);
    this.latLong(P.x, P.y);
    message!(MessageId.AskVisitedPort, P.name);
    await this.wait();
    this.talkClear();
    if (E.specialtyGood !== GameConst.EMPTY_SLOT) message!(MessageId.FamousPortProduct, this.p.goods[E.specialtyGood]);
    else message!(MessageId.VisitSuggestion);
    await this.wait();
  },

  // 253b4 座标 → 纬度 (北/南 0x7e/0x7f) 与经度 (东/西 0x80/0x81)
  latLong(this: Buildings, x: number, y: number, t?: Pick<TextSink, "message">): void {
    const message = t ? t.message : this.c.message!;
    const v = domS16(0x280 - domS16(y));
    let di = 0x80;
    let si = (domS16(x) + 0x7bd) % 0x870;
    if (si > 0x438) {
      di = 0x81;
      si = 0x870 - si;
    }
    message(v >= 0 ? 0x7e : 0x7f, Math.trunc(domS16(Math.abs(v) << 3) / 0x39));
    message(di, Math.trunc(si / 6));
  },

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
  },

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
    message!(MessageId.GoodsPriceAdvicePrefix, this.p.goods[g]);
    message!(MessageId.IberiaRegion + best);
    message!(MessageId.SuggestSellingElsewhere);
    await this.wait();
  },

  // 25c01 剧本进行中 ([0d5e]) 的特别传闻
  async rumorStory(this: Buildings): Promise<boolean> {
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
      message!(MessageId.PersonAtPort, M.givenName, M.familyName, P.name);
      await this.wait();
      this.talkClear();
      message!(MessageId.PortLocationPrefix, P.name);
      this.latLong(P.x, P.y);
      message!(MessageId.PortLocationSuffix);
    } else {
      const kinds = this.c.menuItems!(MenuId.TAVERN_FLEET_KINDS);
      const f = M.fleet;
      const r = f % 10;
      this.talkClear();
      message!(MessageId.PersonCommandsFleet, M.givenName, M.familyName, this.p.nations[Math.trunc(f / 10)], kinds[r ? Math.trunc(r / 5) + 1 : 0]);
      await this.wait();
      this.talkClear();
      message!(MessageId.AskBarmaidForLocation);
    }
    await this.wait();
    return true;
  },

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
  },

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
      return this.captureMessage(MessageId.HostileCaptainWarning + sys.rng.random(2));
    }
    const lead = this.captureMessage(MessageId.AskBusiness);
    if (f === GameConst.EMPTY_SLOT) return `${lead}\n${this.captureMessage(MessageId.DrifterIntroduction)}`;
    const kinds = this.c.menuItems!(MenuId.TAVERN_FLEET_KINDS);
    const r = f % 10;
    const kind = kinds[r ? Math.trunc(r / 5) + 1 : 0];
    const nation = this.p.nations[Math.trunc(f / 10)];
    const body = M.role === 1
      ? this.captureMessage(MessageId.IntroduceNavigator, nation, kind, M.givenName)
      : this.captureMessage(MessageId.IntroduceNavigatorWithTitle, nation, kind, this.T.crewRoles[M.role], M.givenName);
    return `${lead}\n${body}`;
  },

  // 工作台人物卡的行动入口: 保持原版 2633b / 264a0 / 26708 的行为与台词
  async chatAction(this: Buildings, who: number, action: string, strict = 1): Promise<number> {
    const m = this.m;
    this.mate = m.person(who).ref;
    this.mateNo = who;
    this.talkPerson(who);
    let r = 1;
    if (action === "treat") r = await this.treat();
    else if (action === "info") r = await this.mateInfo();
    else if (action === "hire") r = await this.mateHire(strict);
    else if (action === "stats") r = await this.mateStats();
    await this.closeTalk();
    return r;
  },

  // [0d5e] 剧本中, 对象是剧本人物时: 返回 null = 没有剧本动作
  async mateStory(this: Buildings, needItem: boolean): Promise<number | null> {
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
  },
} satisfies ThisType<TavernMixin>;

export type TalkMethods = typeof talkMethods;
