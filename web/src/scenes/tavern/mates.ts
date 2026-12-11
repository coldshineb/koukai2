// scenes/tavern/mates.ts — TavernMixin: 水手雇用、解雇与任务物品
// 这组方法由 tavern.ts 的 mixinMethods 挂到 TavernMixin.prototype 上； 方法里的 this 即 TavernMixin（ThisType）。
import type { TavernMixin } from "../tavern.ts";
import { MessageId } from "../../text/message_ids.ts";
import { DiscoveryFlag, GameConst } from "../../model/flags.ts";
import { WorldConst, getWorkState, personByRef, setPartySalaryUnit } from "../../model/world_helpers.ts";
import { domS16, domUmin16 } from "../../domain/economy.ts";
import type { Buildings } from "../buildings.ts";

export const matesMethods = {

  // 2633b 请客喝酒
  async treat(this: Buildings): Promise<number> {
    const m = this.m;
    const { message } = this.c;
    const k = m.portEconomy(this.port).liquor;
    const price = this.T.liquorPrice[k];
    const M = personByRef(m, this.mate);
    const H = m.heroPerson();
    if (this.money < price) {
      this.talkClear();
      message!(MessageId.InsufficientGold);
      await this.wait();
      return 1;
    }
    this.payMoney(price);
    const sc = await this.mateStory(true);
    if (sc !== null) return sc;
    this.talkClear();
    let mul: number;
    if (!((H.flags ^ M.flags) & 3)) {
      message!(MessageId.BattlePirateDemand * this.aef0 + 0x2c);
      mul = 3;
    } else {
      message!(MessageId.BattleRejectPirateDemand * this.aef0 + 0x2d);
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
      message!(MessageId.FormerOccupation);
      message!(MessageId.ConfidentInSkill, this.T.stats[di]);
      await this.wait();
    }
    return 1;
  },

  // 264a0 航海者情报: 附近港口 (本港 + random(8) − random(4)) 停留的人物
  async mateInfo(this: Buildings): Promise<number> {
    const m = this.m;
    const { message, sys } = this.c;
    const sc = await this.mateStory(false);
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
    if (q === this.port) message!(MessageId.AskLocalInterest, this.T.liquors[m.portEconomy(this.port).liquor]);
    else if (i !== WorldConst.TOTAL_PERSONS) message!(MessageId.AvailableNavigatorAtPort, P.name, rec!.familyName);
    else message!(MessageId.NoNavigatorAtPort, P.name);
    await this.wait();
    return 1;
  },

  async mateStats(this: Buildings): Promise<number> {
    const { win } = this.c;
    const cm = this.p.commandsObj?.();
    if (!cm) return 1;
    await this.ui.primitives.suspendTalkDuring(
      async () => {
        win!.open();
        const data = cm.personInfo(this.mateNo, 0);
        await this.ui.workbenches.runPersonInfo(data);
        await win!.close();
      },
      () => this.talkPerson(this.mateNo),
    );
    return 1;
  },

  // 26708 雇用 (strict: 需要好感 > 30)
  async mateHire(this: Buildings, strict: number): Promise<number> {
    const m = this.m;
    const { message, sys } = this.c;
    const M = personByRef(m, this.mate);
    const H = m.heroPerson();
    const sc = await this.mateStory(false);
    if (sc !== null) return sc;
    this.talkTop(m.globals.hero);
    message!(MessageId.InviteNextVoyage);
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
    message!(MessageId.RecruitmentExperienceTooLow);
    await this.wait();
    return 1;
  },

  // 265bd
  async mateHireCheck(this: Buildings, strict: number): Promise<0 | 1> {
    const m = this.m;
    const { message } = this.c;
    const M = personByRef(m, this.mate);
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
  },

  // 26628 谈薪水; 返回 0 = 已雇用 (结束菜单)
  async mateFee(this: Buildings, worth: number): Promise<number> {
    const m = this.m;
    const { message, menu, sys } = this.c;
    const M = personByRef(m, this.mate);
    const r = sys.rng.random(3);
    const fee = (domUmin16(Math.trunc(worth / 400) + r + 1, 0x14) * 10) & 0xff;
    this.talkClear();
    message!(MessageId.AskRecruitmentSalary, fee);
    if (!(await menu!.yesNo())) {
      this.talkClear();
      message!(MessageId.RecruitmentRegret);
      await this.wait();
      return 1;
    }
    this.talkClear();
    message!(MessageId.RecruitmentAccepted);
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
  },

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
      if (((m.inventory(i) - item) & 0xff) === 0xf6) return end(MessageId.MapAlreadyPurchased);
    }
    message!(MessageId.MapSellerIntroduction, m.item(item).name);
    await this.wait();
    this.talkClear();
    message!(MessageId.MapSaleOffer);
    if (!(await menu!.yesNo())) return;
    if (this.money < 1000) {
      this.talkClear();
      return end(MessageId.MapSaleInsufficientFunds);
    }
    this.talkClear();
    message!(MessageId.MapSaleAccepted);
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
    return end(MessageId.InventoryFull);
  },

  // 26246 剧本: 交付后的报酬 (或被骗)
  async questReward(this: Buildings): Promise<number> {
    const m = this.m;
    const w = getWorkState(m);
    const { message, sys } = this.c;
    const M = personByRef(m, this.mate);
    const H = m.heroPerson();
    const hero = m.globals.hero;
    this.talkTop(hero);
    message!(MessageId.DebtCollectionIntroduction, M.givenName, M.familyName);
    await this.wait();
    const escaped = sys.rng.random(100) > H.getStats(7) && !sys.rng.random(3);
    const n = escaped ? 0 : domS16(w.rewardScale);
    this.ui.primitives.switchTalkSpeaker(() => this.talkPerson(this.mateNo));
    if (escaped) message!(MessageId.DebtorEscapes);
    else message!(MessageId.DebtPaid, domS16(5 * n));
    await this.wait();
    this.ui.primitives.switchTalkSpeaker(() => this.talkTop(hero));
    message!(escaped ? 0x265 : 0x266);
    await this.wait();
    if (escaped) {
      M.stayPort = M.stayPort >= 0x2a ? sys.rng.random(0x3a) + 0x2a : sys.rng.random(0x2a);
      return 0;
    }
    this.money += 50000 * n;
    w.targetItemWord = 0;
    this.p.panels();
    return 1;
  },
} satisfies ThisType<TavernMixin>;

export type MatesMethods = typeof matesMethods;
