// ui/speaker_names.ts — 统一角色/建筑对话发言者解析与脚本前置名签剥离
// 用于 ModernScenarioHost、底部浮动对话栏 (syncDomDialog)、弹窗提示与外传开场，
// 确保所有对话仅显示一处统一的黄色发言者名签，不再在正文中重复出现原版写死的 〔...〕 / §...§ 前缀。
import { WorldConst } from "../model/world_helpers.ts";
import { decodeCleanCstr, toSimp } from "./text_util.ts";

export const BUILDING_LABELS: readonly string[] = [
  "交易所",
  "酒馆",
  "造船厂",
  "码头",
  "旅馆",
  "王宫",
  "事务所",
  "住宅",
  "银行",
  "道具店",
  "教会",
  "占卜师",
];

/** 根据建筑编号 (0..11) 返回显示名称（殖民地/伊斯兰港教会显示为「清真寺」） */
export function getBuildingLabel(buildingKind: number, portScene?: any): string | null {
  if (!Number.isInteger(buildingKind) || buildingKind < 0 || buildingKind >= BUILDING_LABELS.length) {
    return null;
  }
  if (buildingKind === 10 && portScene?.colonyChurch?.()) return "清真寺";
  return BUILDING_LABELS[buildingKind];
}

const INCOGNITO_ALIASES = new Set([
  "搭船者",
  "英武的骑士",
  "印象坏的男子",
  "凶残的男人",
  "面貌凶恶的男人",
  "相貌凶恶的男人",
  "敌船长",
]);

export function isIncognitoSpeakerAlias(tag: string | null | undefined): boolean {
  return !!tag && INCOGNITO_ALIASES.has(normalizeSpeakerLabel(tag));
}

export function normalizeSpeakerLabel(name: string): string {
  return toSimp(name)
    .replace(/[•・]/g, "·")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * 剥离本篇脚本写死的「〔角色名〕\n...」与外传脚本写死的「§角色名§\n...」前置名签。
 * 返回剥离出的发言者名（若存在）与干净正文（纯名签行如「§交易所老板§\n」返回空正文）。
 */
export function extractLeadingSpeakerTag(raw: string): { speaker: string | null; body: string } {
  const s = (raw ?? "").replace(/^\uFEFF/, "");
  const m = /^\s*(?:〔([^〕\r\n]{1,32})〕|§([^§\r\n]{1,32})§)(?:[ \t\r]*\n|[ \t\u3000]+)?([\s\S]*)$/.exec(s);
  if (!m) return { speaker: null, body: s };
  const tag = normalizeSpeakerLabel(m[1] ?? m[2] ?? "");
  const body = (m[3] ?? "").replace(/^\r?\n/, "");
  return { speaker: tag || null, body };
}

/** 本篇剧本中未收录在可招募人物表中的剧情专用头像名映射 */
const UW2_STORY_FACE_NAMES: Readonly<Record<number, string>> = {
  18: "莱昂·法雷尔公爵",
  19: "法雷尔公爵夫人",
  21: "阿尔伯特皇太子",
  22: "法布利斯·法雷尔",
  23: "马丁内斯侯爵",
  25: "艾泽格司令",
  59: "刺客",
  93: "夏洛克行长",
  94: "塔法利一世",
  95: "麦克白",
  96: "佩罗",
  97: "卡蕾珞娃",
  98: "路琪亚",
  99: "蒂迪亚",
};

/** 外传剧本头像名映射（外传 world_miranda/salvador 复用部分槽位且含 130..156 新头像） */
const GAIDEN_FACE_NAMES: Readonly<Record<number, string>> = {
  0: "约翰·法雷尔",
  1: "卡特琳娜·艾兰茨",
  2: "奥托·斯宾诺拉",
  3: "恩斯特·洛佩斯",
  4: "皮耶德·康迪",
  5: "阿兰·维斯特",
  7: "摩力斯伯爵",
  8: "拉纳·杰姆",
  10: "摩尔迪斯教授",
  15: "梅尔卡特",
  16: "朱亚诺教授",
  17: "沃尔夫博士",
  18: "莱昂·法雷尔公爵",
  26: "埃德蒙多·基尔伯特男爵",
  36: "马休·路易",
  37: "佩特斯总督",
  54: "张·郎姆",
  55: "尼克·斯蒂芬",
  58: "雅各布·威尔维克",
  88: "希尔顿·雷斯",
  89: "艾登·雷斯",
  90: "穆罕默德·夏洛克",
  91: "沃尔格·阿里",
  97: "卡蕾洛娃",
  102: "玛琪露塔·罗西",
  106: "安娜",
  130: "米兰达·贝尔蒂",
  131: "萨尔瓦多·雷斯",
  132: "托尼·罗西",
  133: "霍莱斯·迪斯塔尔蒂",
  134: "里奥诺·阿班吉拉",
  135: "基尔·德·洛加",
  136: "约克·德·席尔瓦",
  137: "吕蓓卡·卡特兰德",
  138: "加斯帕尔·比利",
  139: "潮见风吉",
  140: "刘魁星",
  141: "长谷平藏",
  142: "罗德里格斯·比戈尔",
  143: "冈萨雷斯·比戈尔",
  144: "托莱伯尔·埃斯蒂普拉",
  145: "托哥·格利马尼",
  146: "奥斯瓦尔多·雷明顿",
  147: "格斯·德卡德",
  150: "卡秋帕",
  151: "卡秋帕的哥哥",
  152: "弗里奥·贝尔蒂",
  153: "贝尔蒂夫人",
  154: "艾丝米拉达",
  155: "何塞",
  156: "刘魁星之母",
};

function formatPersonName(codec: any, person: any): string | null {
  if (!codec || !person) return null;
  const given = decodeCleanCstr(codec, person.givenNameBytes);
  const family = decodeCleanCstr(codec, person.familyNameBytes);
  const joined = [given, family].filter(Boolean).join("·");
  return joined ? normalizeSpeakerLabel(joined) : null;
}

/** 根据人物编号 (0..TOTAL_PERSONS-1) 解析发言者姓名 */
export function resolvePersonSpeakerName(ctx: any, personId: number): string | null {
  const m = ctx?.state?.model;
  const codec = ctx?.codec;
  if (!m || !codec || personId < 0 || personId >= WorldConst.TOTAL_PERSONS) return null;
  return formatPersonName(codec, m.person(personId));
}

/** 根据头像 ID（具名 0..255 或拼合 0xC000..0xFFFF）解析发言者姓名 */
export function resolveFaceSpeakerName(ctx: any, faceId: number | null | undefined): string | null {
  if (faceId === null || faceId === undefined) return null;
  const fid = faceId & 0xffff;
  if (fid === 0xff || fid === 0xffff) return null;

  const m = ctx?.state?.model;
  const codec = ctx?.codec;
  const isGaiden = Boolean(m?.isGaiden || ctx?.state?.campaign === "gaiden");

  // 拼合随机头像：仅当与世界中某人物的精确 portrait 字段完全一致时才解析其姓名
  if ((fid & 0xc000) !== 0) {
    if (m && codec) {
      for (let i = 0; i < WorldConst.TOTAL_PERSONS; i++) {
        const p = m.person(i);
        if (p.portrait === fid) {
          const nm = formatPersonName(codec, p);
          if (nm) return nm;
        }
      }
    }
    return null;
  }

  // 当前主角自定义姓名优先
  if (m && codec) {
    const hero = m.heroPerson();
    if (hero && (hero.portrait & 0xc000) === 0 && (hero.portrait & 0xff) === fid) {
      const heroNm = formatPersonName(codec, hero);
      if (heroNm) return heroNm;
    }
  }

  // 外传固定映射优先（避免外传 world_miranda/salvador 的占位槽位或旧本篇映射串名）
  if (isGaiden && GAIDEN_FACE_NAMES[fid]) {
    return GAIDEN_FACE_NAMES[fid];
  }

  // 本篇约翰路线动态适配玩家自定义家族姓氏（$s公爵 / $s公爵夫人）
  if (!isGaiden && m && codec && m.globals.hero === 0 && (fid === 18 || fid === 19)) {
    const fam = decodeCleanCstr(codec, m.heroPerson().familyNameBytes);
    if (fam) {
      return normalizeSpeakerLabel(fid === 18 ? `${fam}公爵` : `${fam}公爵夫人`);
    }
  }

  if (m && codec) {
    for (let i = 0; i < WorldConst.TOTAL_PERSONS; i++) {
      const p = m.person(i);
      if ((p.portrait & 0xc000) === 0 && (p.portrait & 0xff) === fid) {
        const nm = formatPersonName(codec, p);
        if (nm) return nm;
      }
    }
    const nobleCount = isGaiden ? 22 : 20;
    for (let i = 0; i < nobleCount; i++) {
      const nb = m.noble(i);
      if (nb && (nb.portrait & 0xff) === fid) {
        const nm = decodeCleanCstr(codec, nb.nameBytes);
        if (nm) return normalizeSpeakerLabel(nm);
      }
    }
    if (fid >= 97 && fid < 127) {
      const bm = m.barmaid(fid - 97);
      if (bm) {
        const nm = decodeCleanCstr(codec, bm.nameBytes);
        if (nm) return normalizeSpeakerLabel(nm);
      }
    }
  }

  return UW2_STORY_FACE_NAMES[fid] ?? null;
}

/**
 * 统一决定当前对话应显示的唯一黄色发言者名称：
 * - 有具名头像时始终显示角色名（首次脚本写死的前置名签已剥离，除非为刻意隐藏身份的匿名别名如「英武的骑士」「搭船者」）；
 * - 无具名头像（或拼合无名路人）时优先采用从脚本名签剥离的发言者名（如「菲利普主教」「交易所老板」），
 *   再回退到窗口内记忆的发言者或当前建筑名称。
 */
export function resolveUnifiedSpeaker(opts: {
  ctx: any;
  faceId: number | null;
  extractedTag?: string | null;
  stickySpeaker?: string | null;
  fallbackSpeaker?: string | null;
}): string | null {
  const { ctx, faceId, extractedTag = null, stickySpeaker = null, fallbackSpeaker = null } = opts;
  const hasFace = faceId !== null && faceId !== 0xff && faceId !== 0xffff;
  if (hasFace) {
    const canonical = resolveFaceSpeakerName(ctx, faceId);
    if (extractedTag) {
      if (!canonical || isIncognitoSpeakerAlias(extractedTag)) return extractedTag;
      return canonical;
    }
    if (stickySpeaker) {
      if (!canonical || isIncognitoSpeakerAlias(stickySpeaker)) return stickySpeaker;
      return canonical;
    }
    return canonical ?? fallbackSpeaker ?? null;
  }
  return extractedTag ?? stickySpeaker ?? fallbackSpeaker ?? null;
}
