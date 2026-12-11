// model/story/fields.ts — 剧本能读写的世界字段。
// 剧本用「表名 + 编号 + 字段路径」选中字段，例如 persons[3].stats[2]、fleets[10].ships[0].crew。
//   - 数字字段写的是取值上限（255 / 65535）。写入时回绕到 0..上限，和原版剧本运算的结果一致。
//   - "text" 是文本字段，直接读写字符串，没有长度限制。
//   - "id" 是编号字段：世界数据里用 null 表示“没有”，剧本里对应的值是 STORY_NONE（255）。
//   - list(n, x) 是长度为 n 的数组，元素是 x。
export type StoryLeaf = "text" | "id" | number;
/** 剧本里表示“没有”的编号 */
export const STORY_NONE = 255;
const LIST = Symbol("list");
interface StoryList { readonly [LIST]: true; readonly length: number; readonly of: StoryShape }
type StoryRecord = { readonly [field: string]: StoryShape };
type StoryShape = StoryLeaf | StoryList | StoryRecord;
const list = (length: number, of: StoryShape): StoryList => ({ [LIST]: true, length, of });
const TEXT = "text";
const ID = "id";

const SHIP_SLOT = { crew: 65535, durability: 255, maxDurability: 255, turn: 255, propulsion: 255, guns: 255, ship: 255, flags: 255 };

export const STORY_FIELDS: Readonly<Record<string, StoryRecord>> = {
  countries: { power: 65535, rival: 255, policy: 255, keyPort: 255, aidMoneyK: 255, aidExtra: 255, aidShipType: 255, aidShipCount: 255, aggressiveness: 255, capitalPort: 255,
    relations: list(7, 255), treaties: list(7, 255), capturedPorts: list(7, ID) },
  heroData: { tradeFame: 65535, pirateFame: 65535, adventureFame: 65535, countryStanding: list(7, 255), rank: 255 },
  persons: { givenName: TEXT, familyName: TEXT, portrait: 65535, stats: list(8, 255), navLevel: 255, battleLevel: 255, navExp: 65535, battleExp: 65535,
    age: 255, loyalty: 255, fleet: 255, stayPort: ID, role: 255, flags: 255, skills: 255, face: 255 },
  nobles: { name: TEXT, kind: 255, portrait: 65535, flags: 255, port: 255 },
  barmaids: { name: TEXT, age: 255, port: 255, affection: 255, quest: ID, questDays: ID, flags: 255 },
  fleets: { x: 65535, y: 65535, destX: 65535, destY: 65535, midX: 65535, midY: 65535, routeFlags: 65535, routeErr: 65535, routePts: list(4, 65535),
    subX: 255, subY: 255, dir: 255, mission: 255, target: 255, officers: list(4, ID), cargoGood: ID, cargoAmt: 65535, funds: 65535,
    homePort: 255, stayDays: 255, strength: 255, flags: 255, admiral: ID, ships: list(10, SHIP_SLOT) },
  crewSlots: { water: 65535, food: 65535, material: 65535, ammo: 65535, navRatio: 255, lookRatio: 255, loadTotal: 65535,
    cargoAmts: list(5, 65535), cargoGoods: list(5, ID), captain: 255, morale: 255, figurehead: 255 },
  dockSlots: SHIP_SLOT,
  ships: { name: TEXT, type: 255, flags: 255, maxGuns: 255, maxCrew: 65535, maxCargo: 65535 },
  shipTypes: { shipClass: 255, durability: 255, turn: 255, propulsion: 255, maxCrewDiv10: 255, minCrew: 255, capacity: 65535, maxGuns: 255, buildLevel: 255, price: 65535 },
  ports: { x: 65535, y: 65535, name: TEXT, region: 255 },
  portEconomy: { commerce: 65535, commerceInvest: 65535, industry: 65535, industryInvest: 65535, influence: list(6, 255), prices: list(10, 255),
    specialtyBase: 65535, specialtyGood: ID, specialtyLevel: 255, regionGroup: 255, shopItems: list(4, ID), priceRegion: 255, shipRegion: 255, buildDays: ID, liquor: 255 },
  regionPrices: { sellBase: list(46, 65535), buyBase: list(9, 65535), buyGoods: list(9, ID), buyLevels: list(9, 255) },
  discoveries: { x: 65535, y: 65535, item: 255, importance: 255, flags: 255 },
  items: { name: TEXT, icon: 255, priceDiv100: 65535, power: 255, kindFlags: 255 },
  globals: { bankQuotient: 65535, bankRem: 255, hero: 255 },
  party: { daysAtSea: 255, waterRation: 255, foodRation: 255, crewIds: list(30, ID), salaryUnits: list(30, 255), inventory: list(20, ID) },
  /** 外传人物姓名在名字表里的编号；改动时同步人物的姓名 */
  gaidenNames: { givenNameIdx: 255, familyNameIdx: 255 },
  /** 以下三张表不是世界数据：选中后读取商品名 / 发现物文字 */
  goodsPointer: { name: TEXT },
  goodsText: { name: TEXT },
  colonyText: { name: TEXT, description: TEXT },
};

/** 可以被选中、但不对应任何元素的数组末尾位置（剧本用它作为「没找到空位」的结果） */
const END_POSITIONS: Readonly<Record<string, readonly string[]>> = { party: ["inventory[20]", "crewIds[30]"] };

const PATH = /^[A-Za-z]\w*(\[\d+\])?(\.[A-Za-z]\w*(\[\d+\])?)*$/;
const isList = (s: StoryShape): s is StoryList => typeof s === "object" && LIST in s;

/** 字段路径对应的类型：数字字段返回取值上限，编号字段返回 "id"，文本字段返回 "text"，不存在返回 undefined */
export function storyField(table: string, path: string): StoryLeaf | undefined {
  if (!Object.hasOwn(STORY_FIELDS, table) || !PATH.test(path)) return undefined;
  let shape: StoryShape = STORY_FIELDS[table];
  for (const token of path.match(/\w+/g)!) {
    if (typeof shape !== "object") return undefined;
    if (isList(shape)) {
      if (!/^\d+$/.test(token) || Number(token) >= shape.length) return undefined;
      shape = shape.of;
    } else {
      if (/^\d+$/.test(token) || !Object.hasOwn(shape, token)) return undefined;
      shape = shape[token];
    }
  }
  return typeof shape === "object" ? undefined : shape;
}

export type StoryReference = { readonly kind: "story-reference"; readonly table: string; readonly index: number; readonly field: string };
export type StoryValue = number | StoryReference;
export function isStoryReference(v: unknown): v is StoryReference {
  if (!v || typeof v !== "object") return false;
  const r = v as StoryReference;
  if (r.kind !== "story-reference" || !Number.isInteger(r.index) || r.index < 0 || typeof r.table !== "string" || typeof r.field !== "string") return false;
  return storyField(r.table, r.field) !== undefined || (r.index === 0 && (END_POSITIONS[r.table]?.includes(r.field) ?? false));
}
export function storyReference(table: string, index: number, field: string): StoryReference {
  const ref = { kind: "story-reference" as const, table, index, field };
  if (!isStoryReference(ref)) throw new Error("Invalid story field: " + JSON.stringify(ref));
  return ref;
}
