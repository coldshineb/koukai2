import { getHeroProgress, getCommonProgress, getHeroFlag, getCommonFlag } from "../model/story/business.ts";
// game/gaiden_info.ts — 外传 (Gaiden) 主公情报「工作/合同」、航海日志与占卜师声望提示
// 严格对照 KOUKAIGD.EXE 反汇编：
//   0x447b30 合同 (学者/地图)
//   0x447bc0 米兰达当前主线任务 (heroChap 1..11)
//   0x448050 萨尔瓦多当前主线任务 (heroChap 5..15)
//   0x448380 行会/总督委托任务 (commonChap != 0, kind 1..12)
//   0x449df0 航海日志 (米兰达 37 条 / 萨尔瓦多 45 条 / 委托与王命)
//   0x429c60 占卜馆人生运声望门槛提示
import { DiscoveryFlag, GameConst, NobleFlag, ShipSlotFlag } from "../model/flags.ts";

/** 外传主线涉及的关键发现物编号 */
const GaidenDiscovery = {
  SPHINX: 2,
  PHANTOM_FISH: 0x14,
  SHIVA_STATUE: 0x18,
  JADE_SUIT: 0x21,
  NAZCA_LINES: 0x3c,
  PLATYPUS: 0x4d,
  HOLY_GRAIL: 0x57,
} as const;
import { fleetShipSlot, heroFleet } from "../model/world_helpers.ts";
import { colonyEntry } from "./list_rows.ts";
import { cleanText } from "../text/text_util.ts";

/** KOUKAIGD.EXE 0x482d98 合同对象显示名 (0..19) */
export const GAIDEN_CONTRACT_NAMES: readonly string[] = [
  "法雷尔公爵家",
  "摩力斯伯爵家",
  "亚历山大博物馆",
  "摩迪纳公爵家",
  "波尔多博物馆",
  "威尼斯会计事务所",
  "安特卫普天文研究所",
  "巴塞罗那地图工房",
  "帕尔马地图工房",
  "梅尔卡特和洛佩斯地图工房",
  "葡萄牙王宫",
  "西班牙王宫",
  "奥斯曼帝国王宫",
  "英格兰王宫",
  "热那亚总督府",
  "荷兰总督府",
  "",
  "",
  "朱亚诺秘密研究所",
  "沃尔夫火器研究所",
];

/** KOUKAIGD.EXE msg[0x683..0x6a7] 米兰达航海日志 (type=60, 37 条) */
export const GAIDEN_MIRANDA_LOGS: readonly string[] = [
  "与那不勒斯的朱亚诺教授签订了合同。",
  "从朱亚诺教授那里接受了去探索狮身人面像的委托。",
  "从朱亚诺教授那里接受了去探索亚瑟王圣杯的委托。",
  "从朱亚诺教授那里接受了去探索幻鱼的委托。",
  "从朱亚诺教授那里接受了去新大陆探索遗迹的委托。",
  "从朱亚诺教授那里接受了去印度寻找艺术品的委托。",
  "从朱亚诺教授那里接受了去中国探索金缕玉衣的委托。",
  "从朱亚诺教授那里接受了去寻找珍兽的委托。",
  "向朱亚诺教授报告了狮身人面像。",
  "向朱亚诺教授报告了圣杯。",
  "向朱亚诺教授报告了幻鱼。",
  "向朱亚诺教授报告了纳斯卡地画。",
  "向朱亚诺教授报告了湿婆神像。",
  "向朱亚诺教授报告了金缕玉衣。",
  "向朱亚诺教授报告了鸭嘴兽。",
  "被海盗雅各布·威尔维克袭击，但是平安无事。",
  "救了无人岛上的海盗萨尔瓦多和他的伙伴。",
  "把萨尔瓦多他们送到阿尔及尔港。",
  "从恶汉手中救出了阿斯特克少女卡秋帕。",
  "受梅尔卡特的委托去寻找地理学者恩斯特。",
  "发现了失踪的地理学者恩斯特·洛佩斯。",
  "向梅尔卡特报告恩斯特平安的消息。",
  "受朱亚诺教授的委托去购买%d箱%s。",
  "帮助朱亚诺教授做成咖喱饭。",
  "得到皮耶德在马萨瓦港的消息。",
  "在马萨瓦港与皮耶德重逢。",
  "开始与皮耶德竞赛声望。",
  "接受葡萄牙人加斯帕尔帮助救出伙伴的委托。",
  "接受长谷平藏去寻找穿山甲的委托。",
  "作为冒险家的声望超过了皮耶德。",
  "得到了皮耶德已经去新大陆的情报。",
  "在新大陆的酒馆又见到皮耶德。",
  "开始寻找太阳石。",
  "与征服者的首领基尔·德·洛加遭遇。",
  "在哈瓦那的酒馆又见到皮耶德。",
  "请求海盗萨尔瓦多攻击征服者。",
  "海盗萨尔瓦多歼灭了征服者。",
];

/** KOUKAIGD.EXE msg[0x6bf..0x6eb] 萨尔瓦多航海日志 (type=120, 45 条) */
export const GAIDEN_SALVADOR_LOGS: readonly string[] = [
  "被提拔为勇士。",
  "被提拔为猛士。",
  "被提拔为英雄。",
  "作为一个真正的海盗开始活动。",
  "与里奥诺·阿班吉拉会合。",
  "在休达的酒馆打听到海盗雅各布的情报。",
  "得到沃尔格·阿里要从斯德哥尔摩出发的情报。",
  "被召回阿尔及尔。",
  "受命与约克·德·席尔瓦竞争声望。",
  "在声望竞争中战胜约克，受命去讨伐沃尔格·阿里。",
  "在声望竞争中败给约克，受命去攻击奥斯曼舰队。",
  "得到了沃尔格·阿里去北欧的情报。",
  "决定在阿尔金岛附近伏击奥斯曼舰队。",
  "由于超过了期限，没有完成讨伐沃尔格·阿里的任务。",
  "由于超过了期限，没有完成攻击奥斯曼舰队的任务。",
  "报告讨伐沃尔格·阿里的成果。",
  "报告讨伐奥斯曼舰队的成果。",
  "决定攻击女海盗卡特琳娜。",
  "和卡特琳娜交战，可是让她逃走了。",
  "受命攻击穆罕默德·夏洛克。",
  "请求汉堡的沃尔夫博士开发新型炮。",
  "遭遇英国海军军官奥托。",
  "得到了优质火药的情报。",
  "遇见葡萄牙人加斯帕尔。",
  "与长谷平藏战斗后，得到了优质火药。",
  "沃尔夫博士的新型炮完成了。",
  "袭击夏洛克的总部尼科西亚。",
  "与穆罕默德·夏洛克交战，获得胜利。",
  "受命把火药送到汉堡的沃尔夫博士那里。",
  "从朱亚诺教授那里得到「鳞之地图」。",
  "得到了「恶龙之鳞」。",
  "从英国贵族吉尔巴特那里夺到「妖精之泪」。",
  "得到了铠甲地图。",
  "被人偷走了「恶龙之鳞」和「妖精之泪」。",
  "和奥托·斯宾诺拉的舰队遭遇了。",
  "和西班牙、葡萄牙联合舰队遭遇了。",
  "得到传说之铠。",
  "与里奥诺·阿班吉拉决斗，将其击毙。",
  "与里奥诺·阿班吉拉决斗，不分胜负。",
  "与希尔顿决战。",
  "遇见葡萄牙人加斯帕尔。",
  "在里斯本与加斯帕尔重逢。",
  "得到沃尔夫博士被绑架到卡宴的消息。",
  "救出了沃尔夫博士。",
  "得到了约克在新大陆的大河流域的情报。",
];

const GAIDEN_NATION_NAMES = ["葡萄牙", "西班牙", "奥斯曼", "英格兰", "意大利", "荷兰", "海盗"] as const;
const GAIDEN_ROYAL_RECIPIENTS = [
  "葡萄牙王宫",
  "西班牙王宫",
  "奥斯曼帝国王宫",
  "英格兰王宫",
  "热那亚总督府",
  "荷兰总督府",
] as const;

function hasMapContract(m: any): boolean {
  const count = m.isGaiden ? 22 : 20;
  for (let i = 0; i < count; i++) {
    const nb = m.noble(i);
    if ((nb.flags & NobleFlag.CONTRACTED) !== 0 && nb.kind === 1) return true;
  }
  return false;
}

function hasFleetGoodsQty(m: any, goodsId: number, needQty: number): boolean {
  const fl = heroFleet(m);
  let total = 0;
  for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
    const sv = fleetShipSlot(fl, i);
    if ((sv.flags & ShipSlotFlag.STATE_MASK) !== ShipSlotFlag.ACTIVE) continue;
    const cs = m.crewSlot(i);
    for (let k = 0; k < GameConst.CARGO_SLOTS; k++) {
      if (cs.getCargoGoods(k) === goodsId) total += cs.getCargoAmts(k);
    }
  }
  return total >= needQty;
}

function getGoodsName(ctx: any, goodsId: number): string {
  const id = goodsId;
  const gn = ctx?.gaidenAssets?.scriptNames?.goods;
  if (gn?.[id]) return gn[id];
  const p = ctx?.seaScene ?? ctx?.portScene;
  if (p?.goods?.[id]) return cleanText(p.goods[id]);
  return `商品#${id}`;
}

function getPortName(m: any, portId: number): string {
  const id = portId;
  if (id >= 130) return "";
  return cleanText(m.port(id).name);
}

function getPersonFullName(m: any, personId: number): string {
  const id = personId;
  if (id >= 120) return "";
  const pv = m.person(id);
  const g = cleanText(pv.givenName);
  const f = cleanText(pv.familyName);
  return f ? `${g}·${f}` : g;
}

function getItemName(m: any, itemId: number): string {
  const id = itemId;
  if (id >= 100) return `宝物#${id}`;
  return cleanText(m.item(id).name);
}

function getNationName(ctx: any, nationId: number): string {
  const id = nationId;
  if (id < GAIDEN_NATION_NAMES.length) return GAIDEN_NATION_NAMES[id];
  const p = ctx?.seaScene ?? ctx?.portScene;
  if (p?.nations?.[id]) return cleanText(p.nations[id]);
  return "";
}

function decodeDeadlineYmd(serial: number): { year: number; month: number; day: number } {
  const s = Math.max(0, serial | 0);
  const day0 = s % 30;
  const mTot = Math.trunc(s / 30);
  const mon0 = mTot % 12;
  const yr = Math.trunc(mTot / 12) + 1500;
  const monthDays = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const maxDay = monthDays[mon0] ?? 30;
  return { year: yr + 1, month: mon0 + 1, day: Math.min(maxDay, day0 + 1) };
}

/** 0x447bc0: 米兰达当前主线任务描述 */
export function getMirandaCurrentTask(ctx: any, m: any): string | null {
  const chap = m.globals.heroChap;
  const sec = m.globals.heroSec;
  const disc = (id: number) => (m.discovery(id).flags & DiscoveryFlag.KNOWN) !== 0;

  switch (chap) {
    case 1: {
      const mapSigned = hasMapContract(m);
      if (sec === 1 || sec === 2) return "给波尔多港的摩尔迪斯教授送去信件。";
      if (sec === 3) return mapSigned ? "向朱亚诺教授报告已经递送完信件。" : "与地图工房签订合同。";
      if (sec === 4 || sec === 5) return mapSigned ? null : "与地图工房签订合同。";
      return null;
    }
    case 2:
      return disc(GaidenDiscovery.SPHINX) ? "向朱亚诺教授报告狮身人面像。" : "调查埃及的狮身人面像。";
    case 3:
      if (sec !== 2) return null;
      return disc(GaidenDiscovery.HOLY_GRAIL) ? "向朱亚诺教授报告圣杯。" : "去寻找亚瑟王的圣杯。";
    case 4:
      if (sec !== 1) return null;
      if (!disc(GaidenDiscovery.PHANTOM_FISH)) return "去寻找非洲的幻鱼。";
      return getHeroFlag(m, "chapter.miranda.phantomFishReported") ? null : "向朱亚诺教授报告幻鱼。";
    case 5:
      if (sec < 1) return null;
      return disc(GaidenDiscovery.NAZCA_LINES) ? "向朱亚诺教授报告纳斯卡地画。" : "寻找新大陆的遗迹。";
    case 6:
      if (sec === 1) return "去确认地理学者恩斯特·洛佩斯是否安然无恙。";
      if (sec === 2) return "向梅尔卡特报告恩斯特平安无事。";
      return null;
    case 7:
      if (sec < 2) return null;
      return disc(GaidenDiscovery.SHIVA_STATUE) ? "向朱亚诺教授报告湿婆神像。" : "去印度寻找艺术品。";
    case 8: {
      if (sec < 2 || getHeroProgress(m, "miranda.purchaseStage") !== 2) return null;
      const gid = getHeroProgress(m, "miranda.requestedGoods");
      const qty = getHeroProgress(m, "miranda.remainingGoods");
      const gname = getGoodsName(ctx, gid);
      return hasFleetGoodsQty(m, gid, qty) ? `给朱亚诺教授送去${gname}。` : `购入${qty}箱${gname}。`;
    }
    case 10:
      if (sec < 2) return null;
      return disc(GaidenDiscovery.JADE_SUIT) ? "向朱亚诺教授报告金缕玉衣。" : "探索金缕玉衣。";
    case 11:
      if (sec < 2) return null;
      return disc(GaidenDiscovery.PLATYPUS) ? "向朱亚诺教授报告鸭嘴兽。" : "寻找珍兽。";
    default:
      return null;
  }
}

/** 0x448050: 萨尔瓦多当前主线任务描述 */
export function getSalvadorCurrentTask(m: any): string | null {
  const chap = m.globals.heroChap;
  const sec = m.globals.heroSec;

  switch (chap) {
    case 5:
      if (sec === 2) return "返回阿尔及尔的海盗总部。";
      if (sec === 3) {
        if (!getHeroFlag(m, "chapter.salvador.pirateFameMissionReady")) return "获得更多海盗声望（期限2个月）";
        return getHeroProgress(m, "salvador.rivalMissionResolved") === 0 ? "返回阿尔及尔的海盗总部。" : null;
      }
      return null;
    case 6:
      if (sec === 0) {
        if (getHeroProgress(m, "salvador.rivalMissionResolved") !== 0) return null;
        const branch = getHeroProgress(m, "salvador.rivalMissionBranch");
        if (branch === 0) return "消灭沃尔格·阿里舰队。";
        if (branch === 1) return "消灭奥斯曼援军舰队。";
        return null;
      }
      if (sec === 1) return getHeroProgress(m, "salvador.rivalMissionResolved") === 0 ? "消灭沃尔格·阿里舰队。" : null;
      return null;
    case 7:
      if (sec === 0) return getHeroProgress(m, "salvador.rivalMissionResolved") === 0 && getHeroProgress(m, "salvador.rivalMissionBranch") === 1 ? "消灭奥斯曼援军舰队。" : null;
      if (sec === 1) return getHeroProgress(m, "salvador.rivalMissionResolved") === 0 ? "消灭奥斯曼援军舰队。" : null;
      return null;
    case 8:
      return sec === 2 ? "返回阿尔及尔的海盗总部。" : null;
    case 9:
      return sec === 2 ? "消灭卡特琳娜舰队。" : null;
    case 10:
      if (sec === 5) return "去见汉堡的沃尔夫博士。";
      if (sec === 6) return "去休达的酒馆搜集情报。";
      return null;
    case 11:
      if (sec === 0) return getHeroProgress(m, "salvador.gunpowderObtained") === 0 ? "得到优质火药。" : null;
      if (sec === 1) return "得到优质火药。";
      if (sec === 5) return !getHeroFlag(m, "chapter.salvador.gunpowderDeliveredToWolf") ? "带着火药去汉堡。" : null;
      return null;
    case 12:
      if (sec !== 1) return null;
      if (getHeroProgress(m, "salvador.gunpowderMissionResolved") !== 0) return "返回阿尔及尔。";
      return getHeroFlag(m, "chapter.salvador.gunpowderDeliveryOrders") ? "给汉堡的沃尔夫博士送去火药。" : null;
    case 13:
      return "袭击舰队。";
    case 14:
      if (sec === 1) return "返回阿尔及尔的海盗总部。";
      if (sec === 2 || sec === 3) return "潜入尼科西亚。";
      return null;
    case 15:
      return sec === 0 ? "返回阿尔及尔的总部。" : null;
    default:
      return null;
  }
}

/** 0x448380: 行会 / 总督府当前委托工作描述 */
export function getGaidenGuildWork(ctx: any, m: any): string | null {
  if (!m.globals.commonChap) return null;
  const sec = m.globals.commonSec;
  const kind = getCommonProgress(m, "contractKind");
  const srcPort = getCommonProgress(m, "contractOriginPort");
  const dstVal = getCommonProgress(m, "contractDestination");
  const param = getCommonProgress(m, "contractSubject");
  const qty = getCommonProgress(m, "contractQuantity");
  const reward = getCommonProgress(m, "contractReward");
  const { year, month, day } = decodeDeadlineYmd(getCommonProgress(m, "contractDeadline"));
  const dateStr = `${year}年${month}月${day}日`;

  switch (kind) {
    case 1:
      if (sec === 0) return `去${getPortName(m, srcPort)}港接受运输商品的工作。`;
      if (sec === 1 && !getCommonFlag(m, "chapter.cargoDelivered")) {
        return `在${dateStr}之前，将${qty}箱${getGoodsName(ctx, param)}运到${getPortName(m, dstVal)}港。`;
      }
      return `在${getPortName(m, srcPort)}港接受报酬${reward}枚金币。`;
    case 2:
      if (sec === 0) return `去${getPortName(m, srcPort)}港接受购买商品的工作。`;
      return `在${dateStr}之前，将${qty}箱${getGoodsName(ctx, param)}运到${getPortName(m, srcPort)}港。`;
    case 3:
      if (getCommonFlag(m, "chapter.completedOnTime")) return `在${getPortName(m, srcPort)}港接受报酬${reward}枚金币。`;
      if (getCommonFlag(m, "chapter.completedLate")) return `在${getPortName(m, srcPort)}港接受一半报酬${reward >>> 1}枚金币。`;
      return `在${dateStr}之前，将信送到${getPortName(m, dstVal)}港的行会。`;
    case 4:
      if (qty === 0) {
        if (getCommonFlag(m, "chapter.completedLate")) return `在${getPortName(m, srcPort)}港接受一半报酬${reward >>> 1}枚金币。`;
        return `在${getPortName(m, srcPort)}港接受报酬${reward}枚金币。`;
      }
      return `在${dateStr}之前，消灭${qty}名海盗。`;
    case 5:
      if (sec === 0) return `去${getPortName(m, srcPort)}港接受讨债的工作。`;
      if (param === 0xff) {
        return `在${dateStr}之前，从${getPersonFullName(m, dstVal)}那里讨回欠债。`;
      }
      return `在${dateStr}之前，在${getPortName(m, srcPort)}港的银行接受报酬${reward}枚金币。`;
    case 6:
      if (sec !== 2) return null;
      return `购买${qty}箱${getGoodsName(ctx, param)}，送到热那亚总督府。`;
    case 7:
      if (sec !== 2) return null;
      if (getCommonFlag(m, "chapter.completedOnTime")) return "向佩特斯总督报告。";
      return `向${GAIDEN_ROYAL_RECIPIENTS[param] ?? getNationName(ctx, param)}递交亲笔信。`;
    case 8:
      if (sec !== 2) return null;
      if (getCommonFlag(m, "chapter.completedOnTime")) return "向佩特斯总督报告。";
      return `与${getNationName(ctx, param)}缔结条约。`;
    case 9:
      return sec === 2 ? `结成${qty}个同盟港。` : null;
    case 10:
      return sec === 2 ? "向佩特斯总督报告发现物。" : null;
    case 11:
      return sec === 2 ? `找到${getItemName(m, param)}，并向佩特斯总督报告。` : null;
    case 12:
      if (sec !== 2) return null;
      if (getCommonFlag(m, "chapter.completedLate")) return "向佩特斯总督报告梅尔卡特战胜的消息。";
      if (param === 6) return "讨伐海盗，向佩特斯总督报告。";
      return `讨伐${getNationName(ctx, param)}的战舰队，向佩特斯总督报告。`;
    default:
      return null;
  }
}

/** 0x447b90 + 0x448380: 合并返回当前主线任务与行会/总督工作 */
export function getGaidenActiveMissions(ctx: any, m: any): { mainTask: string | null; guildTask: string | null } {
  const mainTask = m.globals.hero === 0 ? getMirandaCurrentTask(ctx, m) : getSalvadorCurrentTask(m);
  const guildTask = getGaidenGuildWork(ctx, m);
  return { mainTask, guildTask };
}

/** 0x447b30: 取得外传「合同」（学者 / 地图工房）签约对象 */
export function getGaidenContracts(m: any): { scholar: string; mapmaker: string } {
  let scholar = "未签订合同";
  let mapmaker = "未签订合同";
  const count = m.isGaiden ? 22 : 20;
  for (let i = 0; i < count; i++) {
    const nb = m.noble(i);
    if ((nb.flags & NobleFlag.CONTRACTED) === 0) continue;
    const label = GAIDEN_CONTRACT_NAMES[i] || cleanText(nb.name);
    if (!label) continue;
    if (nb.kind === 0 || (m.isGaiden && i === 18)) scholar = label;
    else if (nb.kind === 1) mapmaker = label;
  }
  return { scholar, mapmaker };
}

/** 0x429c60: 外传占卜馆「人生运」声望门槛提示 */
export function getGaidenFortuneFameHint(m: any): string | null {
  if (!m.isGaiden) return null;
  const hd = m.heroInfo();
  if (m.globals.hero === 0) {
    return hd.adventureFame < 30000 ? "提高冒险的声望吧。\n那样的话，新的命运之门会向你敞开。" : null;
  }
  if (m.globals.hero === 1) {
    return hd.pirateFame < 45000 ? "提高海盗的声望吧。\n那样的话，新的命运之门会向你敞开。" : null;
  }
  return null;
}

/** 0x449df0: 格式化外传专有航海日志条目 (type 60 / 120 / 13..18 / 31) */
export function formatGaidenLogEntry(ctx: any, m: any, e: any): string | null {
  const t = e.type;
  if (t === 60) {
    const sub = e.argU16(0);
    if (sub === 22) {
      const gid = e.argU16(2);
      const qty = e.argU16(4);
      return `受朱亚诺教授的委托去购买${qty}箱${getGoodsName(ctx, gid)}。`;
    }
    return GAIDEN_MIRANDA_LOGS[sub] ?? `米兰达冒险日志 (#${sub + 1})`;
  }
  if (t === 120) {
    const sub = e.argU16(0);
    return GAIDEN_SALVADOR_LOGS[sub] ?? `萨尔瓦多航海纪事 (#${sub + 1})`;
  }
  if (t === 13) {
    return `接受了把信件送到${getPortName(m, e.argU8(0))}的行会的工作。`;
  }
  if (t === 14) {
    return `接受了在${e.argU16(2)}个月内剿灭${e.argU16(0)}名海盗的工作。`;
  }
  if (t === 15) {
    return `接受了向${getPersonFullName(m, e.argU8(2))}讨债的工作。`;
  }
  if (t === 16) {
    const pId = e.argU16(0);
    const gid = e.argU16(2);
    const qty = e.argU16(4);
    const mon = e.argU16(6);
    if (pId === 0x7f) return `接受了在${mon}个月内购入${qty}箱${getGoodsName(ctx, gid)}的工作。`;
    return `接受了在${mon}个月内把${qty}箱${getGoodsName(ctx, gid)}运到${getPortName(m, pId)}港的工作。`;
  }
  if (t === 17) {
    const res = e.argU16(0);
    const kind = e.argU16(2);
    const workNames = ["", "运输商品", "购买商品", "送信", "剿灭海盗", "讨债"];
    const wName = workNames[kind] || "委托";
    if (res === 19 || res === 0) return `拒绝了${wName}的工作。`;
    if (res === 20 || res === 1) return `顺利完成了${wName}的工作。`;
    if (res === 21 || res === 2) return `虽然过了期限，${wName}的工作还是顺利平安完成了。`;
    if (res === 22 || res === 3) return `过了期限，没有完成${wName}的工作。`;
    if (res === 23 || res === 4) return `虽然完成了${wName}，但是把要回来的钱给花了。`;
    return `${wName}工作记录。`;
  }
  if (t === 18) {
    const sub = e.argU16(0);
    const a1 = e.argU16(2);
    const a2 = e.argU16(4);
    switch (sub) {
      case 0: return "拒绝了王命。";
      case 1: return "顺利地完成了王命。";
      case 2: return `接受了购入${a2}箱${getGoodsName(ctx, a1)}的王命。`;
      case 3: return `接受了给${GAIDEN_ROYAL_RECIPIENTS[a1] ?? getNationName(ctx, a1)}送去亲笔信的王命。`;
      case 4: return `受命作为使者，去与${getNationName(ctx, a1)}缔结条约。`;
      case 5: return `受命去发展${a1}个同盟港。`;
      case 6: return "受命去发现珍奇东西。";
      case 7: return `受命去找${getItemName(m, a1)}。`;
      case 8: return a1 === 6 ? "受命去讨伐海盗。" : `受命去讨伐${getNationName(ctx, a1)}的战舰队。`;
      default: return "王命记录。";
    }
  }
  if (t === 31) {
    const sub = e.argU16(0);
    const a1 = e.argU16(2);
    switch (sub) {
      case 0x20: return `被${getNationName(ctx, a1)}士兵捉住，现金的大半被没收。`;
      case 0x21: return `在${getNationName(ctx, a1)}的王宫被捉住，现金的大半被没收。`;
      case 0x22: return `在${getPortName(m, a1)}港的造船厂建造新船。`;
      case 0x23: return `在${getPortName(m, a1)}港的造船厂，取回新造好的船。`;
      case 0x24: return "与敌舰队交战，获得了胜利。";
      case 0x25: return "和敌舰队交战，未分出胜负。";
      case 0x26: return "与敌舰队遭遇，回避了战斗。";
      case 0x27: {
        const hemi = e.argU16(4);
        const lon = e.argU16(6);
        const lat = e.argU16(8);
        const ns = (hemi & 2) ? "南纬" : "北纬";
        const ew = (hemi & 1) ? "西经" : "东经";
        let discName = `发现物#${a1}`;
        try {
          const name = colonyEntry(ctx ?? {}, a1).name;
          if (name) discName = name;
        } catch { /* fallback */ }
        return `在${ns}${lat}度·${ew}${lon}度的村落发现了${discName}。`;
      }
      default: return null;
    }
  }
  return null;
}
