import { MessageId } from "../text/message_ids.ts";
// scenes/negotiate.ts — 海上 命令 交涉 (工作「找持有地图的人」)
// 交涉没有能力 / 好感判定, 结果完全由对方舰队的任务 (fleet.mission) 决定; 任务 3 / 4 / 11 谈完直接开战。
import { DiscoveryFlag, GameConst, PersonFace, WorkKind } from "../model/flags.ts";
import { getWorkState } from "../model/story/business.ts";
import type { SeaScene } from "./sea.ts";


type NegotiateScene = SeaScene;

// 附近 (距离 ≤ 2) 没有舰队 → 0xe1, 返回 1; 清单 0x8c 取消 → 1; 返回 ≠ 0 → 再来一次; = 0 → 返回 0 (命令菜单结束)
export async function seaNegotiate(sc: NegotiateScene): Promise<0 | 1> {
  for (;;) {
    const near = sc.nearAdmirals(2);
    if (!near.length) {
      await sc.smallMsg(MessageId.NoFleetToNegotiate);
      return 1;
    }
    const pick = await sc.b.listSel().select(0x8c, near);
    if (pick === -1) return 1;
    if (!(await ngTalk(sc, near[pick]))) return 0;
  }
}

async function ngTalk(sc: NegotiateScene, p: number): Promise<0 | 1> {
  const m = sc.st.model;
  const g = m.globals;
  const w = getWorkState(m);
  const { message, menu } = sc.c;
  const b = sc.b;
  const hero = g.hero;
  const nations = sc.nations;
  const nation = (n: number): string => nations[m.person(n).face & PersonFace.NATION_MASK];
  const fleet = m.fleet(m.person(p).fleet);
  let task = fleet.mission;
  const target = fleet.target;
  if (g.commonChap && w.curKind === WorkKind.TREASURE_MAP && (w.targetPerson & 0xff) === p) {   // 工作中、寻宝种类、对象 (只比低字节)
    b.talkPerson(p);
    await ngSellMap(sc);
    await b.closeTalk();
    return 1;
  }
  if (task === GameConst.EMPTY_SLOT) {
    b.talkPerson(p);
    message!(MessageId.IntroduceFleetCommander, nation(p), m.person(p).givenName);                // 「我是%s的%s。」
    await menu!.waitPrompt();
    await b.closeTalk();
    return 1;
  }
  if (task >= 5 && task <= 7 && target === hero) task = 0x0b;
  let peaceful: 0 | 1 = 1;
  b.talkPerson(p);
  switch (task) {
    case 0: message!(MessageId.FleetReturningHome); break;
    case 1: message!(MessageId.FleetGoingToInvest, m.port(target).name); break;
    case 2: message!(MessageId.FleetGoingToTrade, m.port(target).name); break;
    case 3: message!(MessageId.FleetAmbush); peaceful = 0; break;
    case 4: message!(MessageId.FleetHostileChallenge); peaceful = 0; break;
    case 5: case 6: case 7: message!(MessageId.FleetSearchingForPerson, nation(target), m.person(target).givenName); break;
    case 8: message!(MessageId.FleetEscortingMerchants); break;
    case 9: message!(MessageId.FleetPatrollingForPirates); break;
    case 10: message!(MessageId.FleetHasBusiness); break;
    case 11: message!(MessageId.FleetAttackingHero); peaceful = 0; break;
    default: break;
  }
  await menu!.waitPrompt();
  await b.closeTalk();
  if (!peaceful) await sc.navalBattle(p, hero, null, null);
  return peaceful;
}

// 卖地图 (工作 0x0b: TARGET_ITEM = 地图的道具编号)
async function ngSellMap(sc: NegotiateScene): Promise<void> {
  const m = sc.st.model;
  const g = m.globals;
  const { message, menu } = sc.c;
  const b = sc.b;
  const it = getWorkState(m).targetItem;
  const end = async (msg: number): Promise<void> => {
    message!(msg);
    await menu!.waitPrompt();
  };
  for (let i = 0; i < GameConst.INV_SLOTS; i++) {
    if (m.inventory(i) === it - 10) return end(MessageId.MapAlreadyPurchased);
  }
  message!(MessageId.MapSellerIntroduction, m.item(it).name);
  await menu!.waitPrompt();
  b.talkClear();
  message!(MessageId.MapSaleOffer);
  if (!(await menu!.yesNo())) return;
  if (g.money < 1000) {
    b.talkClear();
    return end(MessageId.MapSaleInsufficientFunds);
  }
  b.talkClear();
  message!(MessageId.MapSaleAccepted);
  await menu!.waitPrompt();
  for (let i = 0; i < GameConst.INV_SLOTS; i++) {
    if (m.inventory(i) !== null) continue;
    const v = it - 10;
    m.setInventory(i, v);
    m.discovery(m.item(v).power).flags |= DiscoveryFlag.KNOWN;
    g.money = g.money - 1000;
    sc.panels();
    return;
  }
  b.talkClear();
  return end(MessageId.InventoryFull);
}
