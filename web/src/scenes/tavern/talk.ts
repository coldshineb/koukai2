// scenes/tavern/talk.ts — 酒馆: 饮酒叙话、传闻与航海者闲聊
// 这组方法由 buildings.ts 的 mixinMethods 挂到 Buildings.prototype 上；方法里的 this 即 Buildings（ThisType）。
import { MenuId, GameConst, PersonFace, BarmaidFlag, PersonTrait, WorkFlag, WorkKind, PortRegion } from "../../model/flags.ts";
import { MessageId } from "../../text/message_ids.ts";
import { Gamble } from "../gamble.ts";
import { getCountryMonthlyExtra, WorldConst } from "../../model/world_helpers.ts";
import { getWorkState } from "../../model/story/business.ts";
import type { TextSink } from "../../ports/context.ts";
import type { Buildings } from "../buildings.ts";
import { SEA_WORLD_W, GREENWICH_X, EQUATOR_Y } from "../../data/sea_map.ts";

export const talkMethods = {

  // 本港的酒吧女郎 (m.barmaid(i))
  tavernGirlA(this: Buildings): number {
    const m = this.m;
    if (m.heroPerson().face & PersonFace.FEMALE) return 0;
    for (let i = 0; i < WorldConst.TOTAL_BARMAIDS; i++) {
      const bm = m.barmaid(i);
      const f = bm.flags;
      if (bm.port === this.port && (f & BarmaidFlag.IN_SHOP) && (f & BarmaidFlag.SPECIAL)) return bm.ref;
    }
    return 0;
  },

  tavernGirl(this: Buildings): number {
    const m = this.m;
    const heroFace = m.heroPerson().face;
    for (let i = 0; i < WorldConst.TOTAL_BARMAIDS; i++) {
      const bm = m.barmaid(i);
      const f = bm.flags;
      if (bm.port === this.port && (f & BarmaidFlag.IN_SHOP) && !(f & BarmaidFlag.SPECIAL)) {
        if ((heroFace & PersonFace.FEMALE) && !(f & 1)) return 0;
        return bm.ref;
      }
    }
    return 0;
  },

  async tavern(this: Buildings): Promise<unknown> {
    const m = this.m;
    const hero = m.heroPerson();
    this.tvA = Math.trunc(hero.getStats(6) / 3);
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

  // 传闻 (heat = 饮酒量换算)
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
    let fameKind = 0;
    for (let i = 0; i < 3; i++) {
      if (fames[i] > fame) {
        fameKind = i;
        fame = fames[i];
      }
    }
    this.randomTalk();
    if (fame < 1000) message!(MessageId.ThankForDrinks);
    else if (fame < 5000) message!(MessageId.RecognizeFamousNavigator, kinds[fameKind], H.givenName, H.familyName);
    else message!(MessageId.ThankFamousNavigatorForDrinks, H.givenName, H.familyName);
    await this.wait();
    let done = false;
    if (g.commonChap) done = await this.rumorStory();
    else if ((w.flags & (WorkFlag.CARGO_DELIVERED | WorkFlag.ON_TIME)) && !(w.flags & WorkFlag.LATE)) {
      await this.rumorNation();
      w.flags |= WorkFlag.ON_TIME;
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
      } else if (sys.rng.random(1300 - 12 * heat) > eco.commerce) {
        await this.rumorPort();
      } else {
        await this.rumorTrade();
      }
    }
    await this.closeTalk();
  },

  // 本国的消息
  async rumorNation(this: Buildings): Promise<void> {
    const { message } = this.c;
    this.talkClear();
    message!(MessageId.RoyalSummonsRumorPrefix);
    message!(MessageId.KingManuel + (this.m.heroPerson().face & PersonFace.NATION_MASK));
    message!(MessageId.SeekingHeroSuffix);
    await this.wait();
  },

  // 随机邻近港口 (本港 ± random(5), 跳过 +15 bit4 的港) 的情报, 最多试 10 次
  async rumorPort(this: Buildings): Promise<void> {
    const m = this.m;
    const rng = this.c.sys.rng;
    const port = this.port;
    for (let n = 0; n < 10; n++) {
      const a = rng.random(5);
      const b = rng.random(2);
      if (!b && a > port) continue;
      if (b && a + port > 99) continue;
      const q = b ? port + a : port - a;
      if (m.port(q).region & PortRegion.DISCOVERED) continue;
      return this.portInfo(q);
    }
  },

  // 港口 q 的位置与特产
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
    if (E.specialtyGood !== null) message!(MessageId.FamousPortProduct, this.p.goods[E.specialtyGood]);
    else message!(MessageId.VisitSuggestion);
    await this.wait();
  },

  // 座标 → 纬度 (北/南 0x7e/0x7f) 与经度 (东/西 0x80/0x81)
  latLong(this: Buildings, x: number, y: number, t?: Pick<TextSink, "message">): void {
    const message = t ? t.message : this.c.message!;
    const v = EQUATOR_Y - y;
    let lonMsg = 0x80;
    let lonOffset = (x + (SEA_WORLD_W - GREENWICH_X)) % SEA_WORLD_W;
    if (lonOffset > SEA_WORLD_W / 2) {
      lonMsg = 0x81;
      lonOffset = SEA_WORLD_W - lonOffset;
    }
    message(v >= 0 ? 0x7e : 0x7f, Math.trunc((Math.abs(v) << 3) / 0x39));
    message(lonMsg, Math.trunc(lonOffset / 6));
  },

  // 随机舰队 (0x52d4 + 0x1e×random(10)) 的 +16..+1a 商品; 试 50 次都没有就改说港口情报
  async rumorTrade(this: Buildings): Promise<void> {
    const m = this.m;
    const rng = this.c.sys.rng;
    let cs = null;
    let k = 0;
    for (let n = 0; n < 50; n++) {
      cs = m.crewSlot(rng.random(10));
      k = rng.random(5);
      if (cs.getCargoGoods(k) !== null) break;
    }
    const g = cs ? cs.getCargoGoods(k) : null;
    if (g !== null) await this.rumorGoods(g);
    else await this.rumorPort();
  },

  // 商品 g 最贵的地区 (物价表, 8 区)
  async rumorGoods(this: Buildings, g: number): Promise<void> {
    const m = this.m;
    const rng = this.c.sys.rng;
    const { message } = this.c;
    let top = 0;
    let best = 0;
    for (let r = 0; r < 8; r++) {
      const v = m.regionPrice(r).getSellBase(g);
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

  // 剧本进行中 的特别传闻
  async rumorStory(this: Buildings): Promise<boolean> {
    const m = this.m;
    const w = getWorkState(m);
    const { message } = this.c;
    const ev = w.curKind;
    const who = w.targetPerson;
    const item = w.targetItemWord;
    if (ev === WorkKind.TREASURE_MAP && who !== 0xff) {
      for (let i = 0; i < GameConst.INV_SLOTS; i++) {
        const v = m.inventory(i);
        if (v === item - 10 || v === item) return false;
      }
    }
    if (!((ev === WorkKind.TREASURE_MAP && who !== 0xff) || ev === WorkKind.FIND_PERSON)) return false;
    if (who % 3 !== this.port % 3) return false;
    const M = m.person(who);
    if (M.stayPort !== null) {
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

  // 酒馆里的航海者（本港人物中 +2f bit4 的）；total 是本港人物总数
  tavernTalkers(this: Buildings): { talkers: number[]; total: number } {
    const all = this.portPersonsAll();
    return { talkers: all.filter(n => this.m.person(n).flags & PersonTrait.IN_TAVERN), total: all.length };
  },

  // 自我介绍文本 (不弹对话框, 供工作台人物卡显示); 同时设置 treat() 需要的状态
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
    if (f < 70 && f >= 60) {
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

  // 工作台人物卡的行动入口: 保持原版 / 的行为与台词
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

  // 剧本中, 对象是剧本人物时: 返回 null = 没有剧本动作
  async mateStory(this: Buildings, needItem: boolean): Promise<number | null> {
    const m = this.m;
    const w = getWorkState(m);
    const ev = w.curKind;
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
} satisfies ThisType<Buildings>;

export type TalkMethods = typeof talkMethods;
