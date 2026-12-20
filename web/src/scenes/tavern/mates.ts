// scenes/tavern/mates.ts — 酒馆: 水手雇用、解雇与任务物品
// 这组方法由 buildings.ts 的 mixinMethods 挂到 Buildings.prototype 上；方法里的 this 即 Buildings（ThisType）。
import { MessageId } from "../../text/message_ids.ts";
import { DiscoveryFlag, GameConst, ItemId, PersonTrait, PersonFace, treasureMapLast } from "../../model/flags.ts";
import { WorldConst, enlistCrew, personByRef, setPartySalaryUnit } from "../../model/world_helpers.ts";
import { getWorkState, isPendingDebtor, receiveCommission } from "../../model/story/business.ts";
import type { Buildings } from "../buildings.ts";

export const matesMethods = {

  // 请客喝酒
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
    if (!((H.flags ^ M.flags) & PersonTrait.TEMPER_MASK)) {
      message!(MessageId.BattlePirateDemand * this.aef0 + 0x2c);
      mul = 3;
    } else {
      message!(MessageId.BattleRejectPirateDemand * this.aef0 + 0x2d);
      mul = 1;
    }
    // 停在答谢台词时也可能自动存档，酒钱和好感要在同一次操作里结清。
    M.loyalty = Math.min((M.flags & PersonTrait.WARM ? 2 : 1) * 6 * mul + M.loyalty, 100);
    await this.wait();
    let mx = 0;
    let best = 0;
    for (let i = 0; i < 5; i++) {
      if (M.getStats(i) > mx) {
        best = i;
        mx = M.getStats(i);
      }
    }
    if (M.loyalty > 30 && mx > 75) {
      this.talkClear();
      message!(MessageId.FormerOccupation);
      message!(MessageId.ConfidentInSkill, this.T.stats[best]);
      await this.wait();
    }
    return 1;
  },

  // 航海者情报: 附近港口 (本港 + random(8) − random(4)) 停留的人物
  async mateInfo(this: Buildings): Promise<number> {
    const m = this.m;
    const { message, sys } = this.c;
    const sc = await this.mateStory(false);
    if (sc !== null) return sc;
    let q = Math.min(99, sys.rng.random(8) + this.port);
    q = q - Math.min(sys.rng.random(4), q);
    let i = 0;
    let rec = null;
    for (; i < WorldConst.TOTAL_PERSONS; i++) {
      const p = m.person(i);
      if (p.stayPort === q && (p.face & PersonFace.ACTIVE)) {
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
        const cm = this.p.commandsObj?.();
    if (!cm) return 1;
    await this.ui.primitives.suspendTalkDuring(
      async () => {
        const data = cm.personInfo(this.mateNo, 0);
        await this.ui.workbenches.runPersonInfo(data);
      },
      () => this.talkPerson(this.mateNo),
    );
    return 1;
  },

  // 雇用 (strict: 需要好感 > 30)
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
    this.talkPerson(this.mateNo);
    if (!(await this.mateHireCheck(strict))) return 1;
    let mx = 0;
    let best = 0;
    for (let i = 0; i < 7; i++) {
      if (M.getStats(i) > mx) {
        best = i;
        mx = M.getStats(i);
      }
    }
    const worth = M.getStats(best) * (M.navLevel + M.battleLevel);
    let need = H.getStats(best) * (H.navLevel + H.battleLevel);
    need = need + Math.trunc((need * m.heroInfo().rank) / 10);
    if ((sys.rng.random(20) + worth) < need) return this.mateFee(worth);
    this.talkClear();
    message!(MessageId.RecruitmentExperienceTooLow);
    await this.wait();
    return 1;
  },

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
    for (let i = 0; i < GameConst.PARTY_SLOTS; i++) if (m.partyCrew(i) === null) free = true;
    if (!free) return no(0x8c);
    if (strict && M.loyalty <= 30) return no(0x8d);
    return 1;
  },

  // 谈薪水; 返回 0 = 已雇用 (结束菜单)
  async mateFee(this: Buildings, worth: number): Promise<number> {
    const m = this.m;
    const { message, menu, sys } = this.c;
    const M = personByRef(m, this.mate);
    const r = sys.rng.random(3);
    const fee = Math.min(Math.trunc(worth / 400) + r + 1, 20) * 10;
    this.talkClear();
    message!(MessageId.AskRecruitmentSalary, fee);
    if (!(await menu!.yesNo())) {
      this.talkClear();
      message!(MessageId.RecruitmentRegret);
      await this.wait();
      return 1;
    }
    // 成功台词期间可以自动存档，先一次写入归属、好感和薪水。
    for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
      if (m.partyCrew(i) === null) {
        enlistCrew(m, i, this.mateNo);
        M.loyalty = Math.min(M.loyalty + 10, 100);
        setPartySalaryUnit(m, i, Math.trunc(fee / 10));
        this.talkClear();
        message!(MessageId.RecruitmentAccepted);
        await this.wait();
        return 0;
      }
    }
    return 1;
  },

  // 酒馆、海上交涉和事务所共用同一次寻宝交易。
  async questItem(this: Buildings): Promise<void> {
    const m = this.m;
    const { message, menu } = this.c;
    const work = getWorkState(m), item = work.targetItem;
    const map = ItemId.TREASURE_MAP_FIRST + item - ItemId.TREASURE_DISCOVERY_BASE;
    if (map < ItemId.TREASURE_MAP_FIRST || map > treasureMapLast(m.isGaiden)) return;
    const end = async (n: number): Promise<void> => {
      message!(n);
      await this.wait();
    };
    const owned = () => {
      for (let i = 0; i < GameConst.INV_SLOTS; i++) {
        const v = m.inventory(i);
        if (v === map || v === item) return true;
      }
      return false;
    };
    if (owned()) return end(MessageId.MapAlreadyPurchased);
    message!(MessageId.MapSellerIntroduction, m.item(item).name);
    await this.wait();
    this.talkClear();
    message!(MessageId.MapSaleOffer);
    if (!(await menu!.yesNo())) return;
    this.talkClear();
    if (this.money < 1000) return end(MessageId.MapSaleInsufficientFunds);
    for (let i = 0; i < GameConst.INV_SLOTS; i++) {
      if (m.inventory(i) === null) {
        const site = m.discovery(m.item(map).power);
        m.setInventory(i, map);
        site.flags |= DiscoveryFlag.KNOWN;
        this.money -= 1000;
        this.p.panels();
        return end(MessageId.MapSaleAccepted);
      }
    }
    return end(MessageId.InventoryFull);
  },

  // 银行催债。只有正式接单后才能收回本金，交还银行时才结算报酬。
  async questReward(this: Buildings): Promise<number> {
    const m = this.m;
    const w = getWorkState(m);
    const { message, sys } = this.c;
    const who = this.mateNo, M = m.person(who);
    if (!isPendingDebtor(m, who)) return 1;
    const H = m.heroPerson();
    const hero = m.globals.hero;
    this.talkTop(hero);
    message!(MessageId.DebtCollectionIntroduction, M.givenName, M.familyName);
    await this.wait();
    const n = w.rewardScale;
    if (50000 * n > GameConst.MAX_CASH - this.money) {
      this.talkClear();
      this.c.textOut!.puts("这笔欠款将超过现金上限。请先腾出足够的现金额度再来。");
      await this.wait();
      return 1;
    }
    const escaped = sys.rng.random(100) > H.getStats(7) && !sys.rng.random(3);
    if (!escaped) {
      if (!receiveCommission(m, 50000 * n)) return 1;
      w.targetItemWord = 0;
      this.p.panels();
    }
    this.talkPerson(who);
    if (escaped) message!(MessageId.DebtorEscapes);
    else message!(MessageId.DebtPaid, 5 * n);
    await this.wait();
    this.talkTop(hero);
    message!(escaped ? 0x265 : 0x266);
    await this.wait();
    if (escaped) {
      M.stayPort = M.stayPort === null || M.stayPort >= 42 ? sys.rng.random(58) + 42 : sys.rng.random(42);
      return 0;
    }
    return 1;
  },
} satisfies ThisType<Buildings>;

export type MatesMethods = typeof matesMethods;
