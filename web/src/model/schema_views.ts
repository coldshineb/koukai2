import { singleLine } from "../text/text_util.ts";
// 游戏模型访问器。会话字段和世界实体均直接使用对象。
import type { SessionState, PartyState, WorldRuntime } from "./session_state.ts";
import { createWorldRecords, type WorldRecords, type CountryState, type HeroDataState, type PersonState, type NobleState, type BarmaidState, type FleetState, type CrewSlotState, type ShipSlotState, type ShipState, type ShipTypeState, type PortState, type PortEconomyState, type RegionPriceState, type UsedShipCacheState, type DiscoveryState, type ItemState } from "../data/world_records.ts";

export interface StateBuffer {
  readonly session: SessionState;
  readonly records: WorldRecords;
  readonly campaign?: "uw2" | "gaiden";
}

export class GlobalsView {
  readonly st: StateBuffer;
  constructor(st: StateBuffer) { this.st = st; }
  /** 环境设置比特 (bit0动画, bit1结局, bit2BGM, bit3效果音, bit6剧本) */
  get options(): number { return this.st.session.globals.options; }
  set options(v: number) { this.st.session.globals.options = v & 255; }
  /** 鼠标灵敏度 0..4 */
  get mouseSens(): number { return this.st.session.globals.mouseSens; }
  set mouseSens(v: number) { this.st.session.globals.mouseSens = v & 255; }
  /** 年 (相对 1500; 0FEA:1681a 拷贝到 [0532]) */
  get year(): number { return this.st.session.globals.year; }
  set year(v: number) { this.st.session.globals.year = v & 255; }
  /** 月 0..11 */
  get month(): number { return this.st.session.globals.month; }
  set month(v: number) { this.st.session.globals.month = v & 255; }
  /** 日 0..30 */
  get day(): number { return this.st.session.globals.day; }
  set day(v: number) { this.st.session.globals.day = v & 255; }
  /** 时刻 0..71 (调色盘时段) */
  get time(): number { return this.st.session.globals.time; }
  set time(v: number) { this.st.session.globals.time = v & 255; }
  /** 目前港口, FF = 海上 */
  get port(): number { return this.st.session.globals.port; }
  set port(v: number) { this.st.session.globals.port = v & 255; }
  /** 上次所在港口 */
  get lastPort(): number { return this.st.session.globals.lastPort; }
  set lastPort(v: number) { this.st.session.globals.lastPort = v & 255; }
  /** 每日重设标志 (bit1造船厂被拒, bit6女郎见闻等) */
  get dailyFlags(): number { return this.st.session.globals.dailyFlags; }
  set dailyFlags(v: number) { this.st.session.globals.dailyFlags = v & 255; }
  /** 港内状态标志 */
  get portFlags(): number { return this.st.session.globals.portFlags; }
  set portFlags(v: number) { this.st.session.globals.portFlags = v & 255; }
  /** 海流 (u8) */
  get windCur(): number { return this.st.session.globals.windCur; }
  set windCur(v: number) { this.st.session.globals.windCur = v & 255; }
  /** 天候 (0..5) */
  get weather(): number { return this.st.session.globals.weather; }
  set weather(v: number) { this.st.session.globals.weather = v & 255; }
  /** 港内地图窗口左上 X */
  get portViewX(): number { return this.st.session.globals.portViewX; }
  set portViewX(v: number) { this.st.session.globals.portViewX = v & 65535; }
  /** 港内地图窗口左上 Y */
  get portViewY(): number { return this.st.session.globals.portViewY; }
  set portViewY(v: number) { this.st.session.globals.portViewY = v & 65535; }
  /** 主角在港内窗口的 X */
  get heroWinX(): number { return this.st.session.globals.heroWinX; }
  set heroWinX(v: number) { this.st.session.globals.heroWinX = v & 65535; }
  /** 主角在港内窗口的 Y */
  get heroWinY(): number { return this.st.session.globals.heroWinY; }
  set heroWinY(v: number) { this.st.session.globals.heroWinY = v & 65535; }
  /** 主角专属剧本当前章 */
  get heroChap(): number { return this.st.session.globals.heroChap; }
  set heroChap(v: number) { this.st.session.globals.heroChap = v & 255; }
  /** 主角专属剧本当前节 */
  get heroSec(): number { return this.st.session.globals.heroSec; }
  set heroSec(v: number) { this.st.session.globals.heroSec = v & 255; }
  /** 共用剧本 (工作) 当前章 */
  get commonChap(): number { return this.st.session.globals.commonChap; }
  set commonChap(v: number) { this.st.session.globals.commonChap = v & 255; }
  /** 共用剧本 (工作) 当前节 */
  get commonSec(): number { return this.st.session.globals.commonSec; }
  set commonSec(v: number) { this.st.session.globals.commonSec = v & 255; }
  /** 海上状态标志低字节 */
  get seaFlags(): number { return this.st.session.globals.seaFlags; }
  set seaFlags(v: number) { this.st.session.globals.seaFlags = v & 255; }
  /** 海上状态标志高字节 (bit3/4上陆, bit5停船) */
  get seaFlags2(): number { return this.st.session.globals.seaFlags2; }
  set seaFlags2(v: number) { this.st.session.globals.seaFlags2 = v & 255; }
  /** 世界地图窗口左上 X */
  get seaViewX(): number { return this.st.session.globals.seaViewX; }
  set seaViewX(v: number) { this.st.session.globals.seaViewX = v & 65535; }
  /** 世界地图窗口左上 Y */
  get seaViewY(): number { return this.st.session.globals.seaViewY; }
  set seaViewY(v: number) { this.st.session.globals.seaViewY = v & 65535; }
  /** 每日倒数计数器 (暴风雨冷却) */
  get stormCooldown(): number { return this.st.session.globals.cooldown10a6; }
  set stormCooldown(v: number) { this.st.session.globals.cooldown10a6 = v & 255; }
  /** 出港天数 (u8) */
  get daysAtSea(): number { return this.st.session.party.daysAtSea; }
  set daysAtSea(v: number) { this.st.session.party.daysAtSea = v & 255; }
  /** 所持现金 (32 比特, 上限 6 亿) */
  get money(): number { return this.st.session.globals.money; }
  set money(v: number) { this.st.session.globals.money = v | 0; }
  /** 银行余额 / 100 (有号 16 比特, 负为借款) */
  get bankQuotient(): number { return this.st.session.globals.bankQuotient; }
  set bankQuotient(v: number) { this.st.session.globals.bankQuotient = v & 65535; }
  /** 银行余额余数 (0..100) */
  get bankRem(): number { return this.st.session.globals.bankRem; }
  set bankRem(v: number) { this.st.session.globals.bankRem = v & 255; }
  /** 主角编号 0..5 */
  get hero(): number { return this.st.session.globals.hero; }
  set hero(v: number) { this.st.session.globals.hero = v & 255; }
  /** 当前选中/发现物编号 (FF=无) */
  get discoveryId(): number { return this.st.session.globals.discoveryId; }
  set discoveryId(v: number) { this.st.session.globals.discoveryId = v & 255; }
  /** 银行余额 = 100 × (有号 bankQuotient) + bankRem (负数表示借款) */
  get bankBalance(): number { const q = (this.bankQuotient << 16) >> 16; return (Math.imul(100, q) + this.bankRem) | 0; }
}

/** countries (DS:0x117a, 7 × 0x20): 6 国 + 海盗 (与名称表 countries 同序) */
const emptyRecords = createWorldRecords();
const emptyRecord = <K extends keyof WorldRecords>(key: K): WorldRecords[K][number] => structuredClone(emptyRecords[key][0]);

export class CountryView {
  readonly st: StateBuffer;
  readonly id: number;
  get ref(): number { return this.id + 1; }
  readonly data: CountryState;
  constructor(st: StateBuffer, id: number) { this.st = st; this.id = id; this.data = st.records.countries[id] ?? emptyRecord("countries"); }
  /** 17a80 国力/收益 */
  get power(): number { return this.data.power; }
  set power(v: number) { this.data.power = v & 65535; }
  /** 2a713 资金援助 (单位: 千枚) */
  get aidMoneyK(): number { return this.data.aidMoneyK; }
  set aidMoneyK(v: number) { this.data.aidMoneyK = v & 255; }
  /** 2a79b 援助船型 */
  get aidShipType(): number { return this.data.aidShipType; }
  set aidShipType(v: number) { this.data.aidShipType = v & 255; }
  /** 2a79b 援助船数 */
  get aidShipCount(): number { return this.data.aidShipCount; }
  set aidShipCount(v: number) { this.data.aidShipCount = v & 255; }
  /** 0FEA:18786 [rec+0Ah] → 港口表 (seg0:5c9a) */
  get capitalPort(): number { return this.data.capitalPort; }
  set capitalPort(v: number) { this.data.capitalPort = v & 255; }
  /** 对各国友好度 (0..100) */
  getRelations(k: number): number { return this.data.relations[k] ?? 0; }
  setRelations(k: number, v: number): void { if (k >= 0 && k < this.data.relations.length) this.data.relations[k] = v & 255; }
  /** 对各国同盟/封锁状态 */
  getTreaties(k: number): number { return this.data.treaties[k] ?? 0; }
  setTreaties(k: number, v: number): void { if (k >= 0 && k < this.data.treaties.length) this.data.treaties[k] = v & 255; }
}

/** heroData (DS:0x125a, 6 × 0x0e): 6 位主角名声、声望与爵位 */
export class HeroDataView {
  readonly st: StateBuffer;
  readonly id: number;
  get ref(): number { return this.id + 1; }
  readonly data: HeroDataState;
  constructor(st: StateBuffer, id: number) { this.st = st; this.id = id; this.data = st.records.heroData[id] ?? emptyRecord("heroData"); }
  /** 商人名声 (palace.js / market.js) */
  get tradeFame(): number { return this.data.tradeFame; }
  set tradeFame(v: number) { this.data.tradeFame = v & 65535; }
  /** 海盗名声 (battle.js) */
  get pirateFame(): number { return this.data.pirateFame; }
  set pirateFame(v: number) { this.data.pirateFame = v & 65535; }
  /** 冒险家名声 (house.js / land.js) */
  get adventureFame(): number { return this.data.adventureFame; }
  set adventureFame(v: number) { this.data.adventureFame = v & 65535; }
  /** 对 7 国声望/功绩 */
  getCountryStanding(k: number): number { return this.data.countryStanding[k] ?? 0; }
  setCountryStanding(k: number, v: number): void { if (k >= 0 && k < this.data.countryStanding.length) this.data.countryStanding[k] = v & 255; }
  /** 爵位 0..9 (palace.js) */
  get rank(): number { return this.data.rank; }
  set rank(v: number) { this.data.rank = v & 255; }
}

/** persons (DS:0x12b6, 120 × 0x32): 人物 (主角、提督、船长、伙伴) */
export class PersonView {
  readonly st: StateBuffer;
  readonly id: number;
  get ref(): number { return this.id + 1; }
  readonly data: PersonState;
  constructor(st: StateBuffer, id: number) { this.st = st; this.id = id; this.data = st.records.persons[id] ?? emptyRecord("persons"); }
  /** 0FEA:185a7 由 NAME.TBL 随机抽名字写入 rec+0 */
  get givenName(): string { return this.data.givenName; }
  set givenName(value: string) { this.data.givenName = singleLine(value); }
  /** 0FEA:185a7 写入 rec+0Dh */
  get familyName(): string { return this.data.familyName; }
  set familyName(value: string) { this.data.familyName = singleLine(value); }
  /** seg0:7d39: bit14-15 ≠ 0 → 拼合头像部件字, 否则为具名头像编号 */
  get portrait(): number { return this.data.portrait; }
  set portrait(v: number) { this.data.portrait = v & 65535; }
  /** 8 项能力值 (航海术/运用术/剑术/魅力/运气/直觉/勇气/统率等) */
  getStats(k: number): number { return this.data.stats[k] ?? 0; }
  setStats(k: number, v: number): void { if (k >= 0 && k < this.data.stats.length) this.data.stats[k] = v & 255; }
  /** 0FEA:1d302 MESSAGE #398「航海水平」印 rec+24h */
  get navLevel(): number { return this.data.navLevel; }
  set navLevel(v: number) { this.data.navLevel = v & 255; }
  /** 0FEA:1d31e MESSAGE #399「战斗水平」印 rec+25h */
  get battleLevel(): number { return this.data.battleLevel; }
  set battleLevel(v: number) { this.data.battleLevel = v & 255; }
  /** 航海经验值 */
  get navExp(): number { return this.data.navExp; }
  set navExp(v: number) { this.data.navExp = v & 65535; }
  /** 战斗经验值 */
  get battleExp(): number { return this.data.battleExp; }
  set battleExp(v: number) { this.data.battleExp = v & 65535; }
  /** 年龄 (0FEA:186b1 生成 20..35) */
  get age(): number { return this.data.age; }
  set age(v: number) { this.data.age = v & 255; }
  /** 忠诚度 (wharf 加薪判定 < 30) */
  get loyalty(): number { return this.data.loyalty; }
  set loyalty(v: number) { this.data.loyalty = v & 255; }
  /** 0FEA:162f1 [rec+2Ch] → 舰队表 (seg0:5c28); FE/FF = 无舰队 */
  get fleet(): number { return this.data.fleet; }
  set fleet(v: number) { this.data.fleet = v & 255; }
  /** 停留港口 (0xFF = 不在特定港) */
  get stayPort(): number { return this.data.stayPort; }
  set stayPort(v: number) { this.data.stayPort = v & 255; }
  /** 职务/薪水等级 (commands.js / buildings.js) */
  get role(): number { return this.data.role; }
  set role(v: number) { this.data.role = v & 255; }
  /** 人物标志 (bit4 隐藏/不可交谈, bit5 性格/AI 等) */
  get flags(): number { return this.data.flags; }
  set flags(v: number) { this.data.flags = v & 255; }
  /** 技能比特 (测量/地图/炮术/交涉/会计) */
  get skills(): number { return this.data.skills; }
  set skills(v: number) { this.data.skills = v & 255; }
  /** 国籍与拼合头像种类 (低4位=国籍/头像种类, bit4/5 状态) */
  get face(): number { return this.data.face; }
  set face(v: number) { this.data.face = v & 255; }
}

/** nobles (DS:0x2a26, 20 × 0x16): 剧情人物与住宅主人 (0..9 住宅收藏家/制图/学校, 10..15 各国国王) */
export class NobleView {
  readonly st: StateBuffer;
  readonly id: number;
  get ref(): number { return this.id + 1; }
  readonly data: NobleState;
  constructor(st: StateBuffer, id: number) { this.st = st; this.id = id; this.data = st.records.nobles[id] ?? emptyRecord("nobles"); }
  /** 记录开头为名称字符串 */
  get name(): string { return this.data.name; }
  set name(value: string) { this.data.name = singleLine(value); }
  /** 住宅种类 0=收藏家 1=制图 2=测量校 3=炮术校 FF=国王 */
  get kind(): number { return this.data.kind; }
  set kind(v: number) { this.data.kind = v & 255; }
  /** KAO 具名头像编号 */
  get portrait(): number { return this.data.portrait; }
  set portrait(v: number) { this.data.portrait = v & 65535; }
  /** 合约标志 (bit4 已签约, 低2位酬金等级) */
  get flags(): number { return this.data.flags; }
  set flags(v: number) { this.data.flags = v & 255; }
  /** 所在港口 */
  get port(): number { return this.data.port; }
  set port(v: number) { this.data.port = v & 255; }
}

/** barmaids (DS:0x2bde, 34 × 0x13): 酒吧女郎 (前 30 人有效; 有 0x12 bytes 尾随数据在 2E64) */
export class BarmaidView {
  readonly st: StateBuffer;
  readonly id: number;
  get ref(): number { return this.id + 1; }
  readonly data: BarmaidState;
  constructor(st: StateBuffer, id: number) { this.st = st; this.id = id; this.data = st.records.barmaids[id] ?? emptyRecord("barmaids"); }
  /** 记录开头为名称字符串 */
  get name(): string { return this.data.name; }
  set name(value: string) { this.data.name = singleLine(value); }
  /** 芳龄 (RE_NOTES 17.8) */
  get age(): number { return this.data.age; }
  set age(v: number) { this.data.age = v & 255; }
  /** 所在港口 */
  get port(): number { return this.data.port; }
  set port(v: number) { this.data.port = v & 255; }
  /** 好感度 (0..100) */
  get affection(): number { return this.data.affection; }
  set affection(v: number) { this.data.affection = v & 255; }
  /** 调查委托 (低4位=国家, 高4位=种类, FF=无) */
  get quest(): number { return this.data.quest; }
  set quest(v: number) { this.data.quest = v & 255; }
  /** 调查剩余天数 */
  get questDays(): number { return this.data.questDays; }
  set questDays(v: number) { this.data.questDays = v & 255; }
  /** 标志 (bit3 在店, bit4-5 性格, bit6 登场) */
  get flags(): number { return this.data.flags; }
  set flags(v: number) { this.data.flags = v & 255; }
}

/** fleets (DS:0x2e76, 70 × 0x85): 70 支舰队 (RE_NOTES 29.4) */
export class FleetView {
  readonly st: StateBuffer;
  readonly id: number;
  get ref(): number { return this.id + 1; }
  readonly data: FleetState;
  constructor(st: StateBuffer, id: number) { this.st = st; this.id = id; this.data = st.records.fleets[id] ?? emptyRecord("fleets"); }
  /** 世界座标 X */
  get x(): number { return this.data.x; }
  set x(v: number) { this.data.x = v & 65535; }
  /** 世界座标 Y */
  get y(): number { return this.data.y; }
  set y(v: number) { this.data.y = v & 65535; }
  /** 目的地 X */
  get destX(): number { return this.data.destX; }
  set destX(v: number) { this.data.destX = v & 65535; }
  /** 目的地 Y */
  get destY(): number { return this.data.destY; }
  set destY(v: number) { this.data.destY = v & 65535; }
  /** 中途点 X */
  get midX(): number { return this.data.midX; }
  set midX(v: number) { this.data.midX = v & 65535; }
  /** 中途点 Y */
  get midY(): number { return this.data.midY; }
  set midY(v: number) { this.data.midY = v & 65535; }
  /** 路线标志 (RE_NOTES 28.4) */
  get routeFlags(): number { return this.data.routeFlags; }
  set routeFlags(v: number) { this.data.routeFlags = v & 65535; }
  /** 自动航行路线地点 (最多 4 点) */
  getRoutePts(k: number): number { return this.data.routePts[k] ?? 0; }
  setRoutePts(k: number, v: number): void { if (k >= 0 && k < this.data.routePts.length) this.data.routePts[k] = v & 65535; }
  /** 格内位置 X */
  get subX(): number { return this.data.subX; }
  set subX(v: number) { this.data.subX = v & 255; }
  /** 格内位置 Y */
  get subY(): number { return this.data.subY; }
  set subY(v: number) { this.data.subY = v & 255; }
  /** 航向 0..7 */
  get dir(): number { return this.data.dir; }
  set dir(v: number) { this.data.dir = v & 255; }
  /** 任务 0..10 */
  get mission(): number { return this.data.mission; }
  set mission(v: number) { this.data.mission = v & 255; }
  /** 任务对象 (港口或人物) */
  get target(): number { return this.data.target; }
  set target(v: number) { this.data.target = v & 255; }
  /** 商船载运商品 */
  get cargoGood(): number { return this.data.cargoGood; }
  set cargoGood(v: number) { this.data.cargoGood = v & 255; }
  /** 商船载运数量 */
  get cargoAmt(): number { return this.data.cargoAmt; }
  set cargoAmt(v: number) { this.data.cargoAmt = v & 65535; }
  /** 舰队资金 */
  get funds(): number { return this.data.funds; }
  set funds(v: number) { this.data.funds = v & 65535; }
  /** 母港 */
  get homePort(): number { return this.data.homePort; }
  set homePort(v: number) { this.data.homePort = v & 255; }
  /** 港口停留天数 */
  get stayDays(): number { return this.data.stayDays; }
  set stayDays(v: number) { this.data.stayDays = v & 255; }
  /** 战力评估 (18299) */
  get strength(): number { return this.data.strength; }
  set strength(v: number) { this.data.strength = v & 255; }
  /** 标志 (bit0 出航中, bit4 在港, bit5 到达/停住, bit6 剧本) */
  get flags(): number { return this.data.flags; }
  set flags(v: number) { this.data.flags = v & 255; }
  /** 提督人物编号 */
  get admiral(): number { return this.data.admiral; }
  set admiral(v: number) { this.data.admiral = v & 255; }
  /** seg0:5c58: 舰队 10 艘船位 */
  shipSlot(k: number): ShipSlotView { return new ShipSlotView(this.st, k >= 0 && k < 10 ? this.id * 10 + k + 1 : 0); }
}

/** t52d4 (DS:0x52d4, 40 × 0x1e): 船员配置 / 补给与载货表 (0..9 主角舰队, 10..39 船坞船) */
export class CrewSlotView {
  readonly st: StateBuffer;
  readonly id: number;
  get ref(): number { return this.id + 1; }
  readonly data: CrewSlotState;
  constructor(st: StateBuffer, id: number) { this.st = st; this.id = id; this.data = st.records.crewSlots[id] ?? emptyRecord("crewSlots"); }
  /** 水 (单位: 1/10 桶) */
  get water(): number { return this.data.water; }
  set water(v: number) { this.data.water = v & 65535; }
  /** 粮食 (单位: 1/10 桶) */
  get food(): number { return this.data.food; }
  set food(v: number) { this.data.food = v & 65535; }
  /** 资材 */
  get material(): number { return this.data.material; }
  set material(v: number) { this.data.material = v & 65535; }
  /** 炮弹 */
  get ammo(): number { return this.data.ammo; }
  set ammo(v: number) { this.data.ammo = v & 65535; }
  /** 瞭望水手比例 (%) (注: 字段 navRatio，默认 25%) */
  get navRatio(): number { return this.data.navRatio; }
  set navRatio(v: number) { this.data.navRatio = v & 255; }
  /** 驾驶(操帆)水手比例 (%) (注: 字段 lookRatio，默认 50%) */
  get lookRatio(): number { return this.data.lookRatio; }
  set lookRatio(v: number) { this.data.lookRatio = v & 255; }
  /** 总载重 (seg0:5db1) */
  get loadTotal(): number { return this.data.loadTotal; }
  set loadTotal(v: number) { this.data.loadTotal = v & 65535; }
  /** 5 格商品数量 (buildings.js cargoUsed) */
  getCargoAmts(k: number): number { return this.data.cargoAmts[k] ?? 0; }
  setCargoAmts(k: number, v: number): void { if (k >= 0 && k < this.data.cargoAmts.length) this.data.cargoAmts[k] = v & 65535; }
  /** 5 格商品编号 (FF=空) */
  getCargoGoods(k: number): number { return this.data.cargoGoods[k] ?? 0; }
  setCargoGoods(k: number, v: number): void { if (k >= 0 && k < this.data.cargoGoods.length) this.data.cargoGoods[k] = v & 255; }
  /** 船长人物编号 (或 港|0x80 表示在该港船坞/造船中) */
  get captain(): number { return this.data.captain; }
  set captain(v: number) { this.data.captain = v & 255; }
  /** 士气 0..100 */
  get morale(): number { return this.data.morale; }
  set morale(v: number) { this.data.morale = v & 255; }
  /** 船首像 0..10 */
  get figurehead(): number { return this.data.figurehead; }
  set figurehead(v: number) { this.data.figurehead = v & 255; }
}

/** dockSlots (DS:0x5784, 30 × 0x09): 船坞船位 10..39 (seg0:5c58: 0x572A + 9×编号), 与 fleets.ships 同格式 */
export class ShipSlotView {
  readonly st: StateBuffer;
  readonly ref: number;
  readonly data: ShipSlotState;
  constructor(st: StateBuffer, ref: number) {
    this.st = st; this.ref = ref;
    const index = ref - 1;
    this.data = (index >= 700 ? st.records.dockSlots[index - 700] :
      index >= 0 ? st.records.fleets[Math.floor(index / 10)]?.ships[index % 10] : undefined) ?? emptyRecord("dockSlots");
  }
  /** 水手数 (seg0:5c58 +0) */
  get crew(): number { return this.data.crew; }
  set crew(v: number) { this.data.crew = v & 65535; }
  /** 目前耐久度 (seg0:5c58 +2) */
  get durability(): number { return this.data.durability; }
  set durability(v: number) { this.data.durability = v & 255; }
  /** 最大耐久度 (seg0:5c58 +3) */
  get maxDurability(): number { return this.data.maxDurability; }
  set maxDurability(v: number) { this.data.maxDurability = v & 255; }
  /** 转向力 (seg0:5c58 +4) */
  get turn(): number { return this.data.turn; }
  set turn(v: number) { this.data.turn = v & 255; }
  /** 推进力 (seg0:5c58 +5) */
  get propulsion(): number { return this.data.propulsion; }
  set propulsion(v: number) { this.data.propulsion = v & 255; }
  /** 武装炮数 (seg0:5c58 +6) */
  get guns(): number { return this.data.guns; }
  set guns(v: number) { this.data.guns = v & 255; }
  /** 0FEA:148c1 [slot+7] → 船只表 (seg0:5c7a) */
  get ship(): number { return this.data.ship; }
  set ship(v: number) { this.data.ship = v & 255; }
  /** 状态与炮种 (bit4-5: 10=有船/20=建造或保管; 低3位=炮种) */
  get flags(): number { return this.data.flags; }
  set flags(v: number) { this.data.flags = v & 255; }
}

/** ships (DS:0x5892, 65 × 0x16): #0..39 个别船只 (类型 FF = 未使用); #40..64 为 25 种船型范本 */
export class ShipView {
  readonly st: StateBuffer;
  readonly id: number;
  get ref(): number { return this.id + 1; }
  readonly data: ShipState;
  constructor(st: StateBuffer, id: number) { this.st = st; this.id = id; this.data = st.records.ships[id] ?? emptyRecord("ships"); }
  /** 船名 (范本为船种名) */
  get name(): string { return this.data.name; }
  set name(value: string) { this.data.name = singleLine(value); }
  /** 0FEA:148d4 [rec+0Fh] → 船种表 (seg0:5c8a); FF = 空栏 */
  get type(): number { return this.data.type; }
  set type(v: number) { this.data.type = v & 255; }
  /** 船只标志 / 材质 (bit4 特殊船型/外观) */
  get flags(): number { return this.data.flags; }
  set flags(v: number) { this.data.flags = v & 255; }
  /** 最大武装数 */
  get maxGuns(): number { return this.data.maxGuns; }
  set maxGuns(v: number) { this.data.maxGuns = v & 255; }
  /** 最大水手数 */
  get maxCrew(): number { return this.data.maxCrew; }
  set maxCrew(v: number) { this.data.maxCrew = v & 65535; }
  /** 最大载货量 */
  get maxCargo(): number { return this.data.maxCargo; }
  set maxCargo(v: number) { this.data.maxCargo = v & 65535; }
}

/** shipTypes (DS:0x5e28, 25 × 0x0c): 25 种船的规格; 船种名见 ships #40..64, 说明见 MESSAGE #168..192 */
export class ShipTypeView {
  readonly st: StateBuffer;
  readonly id: number;
  get ref(): number { return this.id + 1; }
  readonly data: ShipTypeState;
  constructor(st: StateBuffer, id: number) { this.st = st; this.id = id; this.data = st.records.shipTypes[id] ?? emptyRecord("shipTypes"); }
  /** 船种分类 */
  get shipClass(): number { return this.data.shipClass; }
  set shipClass(v: number) { this.data.shipClass = v & 255; }
  /** 基准耐久 (初始耐久 = 9×此值/10) */
  get durability(): number { return this.data.durability; }
  set durability(v: number) { this.data.durability = v & 255; }
  /** 基准转向力 */
  get turn(): number { return this.data.turn; }
  set turn(v: number) { this.data.turn = v & 255; }
  /** 基准推进力 */
  get propulsion(): number { return this.data.propulsion; }
  set propulsion(v: number) { this.data.propulsion = v & 255; }
  /** 最多人员 / 10 */
  get maxCrewDiv10(): number { return this.data.maxCrewDiv10; }
  set maxCrewDiv10(v: number) { this.data.maxCrewDiv10 = v & 255; }
  /** 必要水手数 */
  get minCrew(): number { return this.data.minCrew; }
  set minCrew(v: number) { this.data.minCrew = v & 255; }
  /** 总载重量 */
  get capacity(): number { return this.data.capacity; }
  set capacity(v: number) { this.data.capacity = v & 65535; }
  /** 最大武器数 */
  get maxGuns(): number { return this.data.maxGuns; }
  set maxGuns(v: number) { this.data.maxGuns = v & 255; }
  /** 造船所需工业等级 */
  get buildLevel(): number { return this.data.buildLevel; }
  set buildLevel(v: number) { this.data.buildLevel = v & 255; }
  /** 基准造价 */
  get price(): number { return this.data.price; }
  set price(v: number) { this.data.price = v & 65535; }
}

/** ports (DS:0x5f54, 130 × 0x16): #0..99 港口 (对应 PORTMAP / CHIP_NO 100 张), #100..129 补给港 */
export class PortView {
  readonly st: StateBuffer;
  readonly id: number;
  get ref(): number { return this.id + 1; }
  readonly data: PortState;
  constructor(st: StateBuffer, id: number) { this.st = st; this.id = id; this.data = st.records.ports[id] ?? emptyRecord("ports"); }
  /** 世界座标 X */
  get x(): number { return this.data.x; }
  set x(v: number) { this.data.x = v & 65535; }
  /** 世界座标 Y */
  get y(): number { return this.data.y; }
  set y(v: number) { this.data.y = v & 65535; }
  /** 0FEA:16b07 存盘一览印 rec+4 */
  get name(): string { return this.data.name; }
  set name(value: string) { this.data.name = singleLine(value); }
  /** 所属国与属性 (低3位=属国/头像种类, bit3 同盟/翻倍收益等) */
  get region(): number { return this.data.region; }
  set region(v: number) { this.data.region = v & 255; }
}

/** portEconomy (DS:0x6a80, 100 × 0x25): 100 个港口的经济、物价与商店数据 */
export class PortEconomyView {
  readonly st: StateBuffer;
  readonly id: number;
  get ref(): number { return this.id + 1; }
  readonly data: PortEconomyState;
  constructor(st: StateBuffer, id: number) { this.st = st; this.id = id; this.data = st.records.portEconomy[id] ?? emptyRecord("portEconomy"); }
  /** 商业价值 */
  get commerce(): number { return this.data.commerce; }
  set commerce(v: number) { this.data.commerce = v & 65535; }
  /** 商业投资累计 (上限 50000) */
  get commerceInvest(): number { return this.data.commerceInvest; }
  set commerceInvest(v: number) { this.data.commerceInvest = v & 65535; }
  /** 工业价值 */
  get industry(): number { return this.data.industry; }
  set industry(v: number) { this.data.industry = v & 65535; }
  /** 工业投资累计 */
  get industryInvest(): number { return this.data.industryInvest; }
  set industryInvest(v: number) { this.data.industryInvest = v & 65535; }
  /** 6 国支持度 (合计 100) */
  getInfluence(k: number): number { return this.data.influence[k] ?? 0; }
  setInfluence(k: number, v: number): void { if (k >= 0 && k < this.data.influence.length) this.data.influence[k] = v & 255; }
  /** 10 类商品物价指数 (0..100, 显示为 +50) */
  getPrices(k: number): number { return this.data.prices[k] ?? 0; }
  setPrices(k: number, v: number): void { if (k >= 0 && k < this.data.prices.length) this.data.prices[k] = v & 255; }
  /** 特产基准价 */
  get specialtyBase(): number { return this.data.specialtyBase; }
  set specialtyBase(v: number) { this.data.specialtyBase = v & 65535; }
  /** 特产商品编号 (FF=无) */
  get specialtyGood(): number { return this.data.specialtyGood; }
  set specialtyGood(v: number) { this.data.specialtyGood = v & 255; }
  /** 特产出现所需商业等级 */
  get specialtyLevel(): number { return this.data.specialtyLevel; }
  set specialtyLevel(v: number) { this.data.specialtyLevel = v & 255; }
  /** 地区群组 0..7 (王宫势力状况/BGM) */
  get regionGroup(): number { return this.data.regionGroup; }
  set regionGroup(v: number) { this.data.regionGroup = v & 255; }
  /** 道具店商品 (一般3项+夜市第4项, FF=无) */
  getShopItems(k: number): number { return this.data.shopItems[k] ?? 0; }
  setShopItems(k: number, v: number): void { if (k >= 0 && k < this.data.shopItems.length) this.data.shopItems[k] = v & 255; }
  /** 物价地区编号 0..12 (指向 t78f4) */
  get priceRegion(): number { return this.data.priceRegion; }
  set priceRegion(v: number) { this.data.priceRegion = v & 255; }
  /** 酒馆酒类编号 0..13 */
  get liquor(): number { return this.data.liquor; }
  set liquor(v: number) { this.data.liquor = v & 255; }
}

/** t78f4 (DS:0x78f4, 13 × 0x80): 13 个物价地区的商品基准价表 (market.js) */
export class RegionPriceView {
  readonly st: StateBuffer;
  readonly id: number;
  get ref(): number { return this.id + 1; }
  readonly data: RegionPriceState;
  constructor(st: StateBuffer, id: number) { this.st = st; this.id = id; this.data = st.records.regionPrices[id] ?? emptyRecord("regionPrices"); }
  /** 46 种商品卖价基准 */
  getSellBase(k: number): number { return this.data.sellBase[k] ?? 0; }
  /** 9 种本区可买商品的买价基准 */
  getBuyBase(k: number): number { return this.data.buyBase[k] ?? 0; }
  setBuyBase(k: number, v: number): void { if (k >= 0 && k < this.data.buyBase.length) this.data.buyBase[k] = v & 65535; }
  /** 9 种本区可买商品编号 */
  getBuyGoods(k: number): number { return this.data.buyGoods[k] ?? 0; }
  setBuyGoods(k: number, v: number): void { if (k >= 0 && k < this.data.buyGoods.length) this.data.buyGoods[k] = v & 255; }
  /** 9 种商品所需商业等级 */
  getBuyLevels(k: number): number { return this.data.buyLevels[k] ?? 0; }
  setBuyLevels(k: number, v: number): void { if (k >= 0 && k < this.data.buyLevels.length) this.data.buyLevels[k] = v & 255; }
}

/** t7f74 (DS:0x7f74, 3 × 0x08): 造船厂中古船缓存表 (最近到过的 3 港; RE_NOTES 20.11) */
export class UsedShipCacheView {
  readonly st: StateBuffer;
  readonly id: number;
  get ref(): number { return this.id + 1; }
  readonly data: UsedShipCacheState;
  constructor(st: StateBuffer, id: number) { this.st = st; this.id = id; this.data = st.records.usedShipCache[id] ?? emptyRecord("usedShipCache"); }
  /** 5 格中古船船型 (FF=空) */
  getShipTypes(k: number): number { return this.data.shipTypes[k] ?? 0; }
  setShipTypes(k: number, v: number): void { if (k >= 0 && k < this.data.shipTypes.length) this.data.shipTypes[k] = v & 255; }
  /** 所属港口 */
  get port(): number { return this.data.port; }
  set port(v: number) { this.data.port = v & 255; }
}

/** discoveries (DS:0x7f8c, 100 × 0x07): 100 个发现物, 名称与说明在 COLONY.DAT (100 × 177 bytes) */
export class DiscoveryView {
  readonly st: StateBuffer;
  readonly id: number;
  get ref(): number { return this.id + 1; }
  readonly data: DiscoveryState;
  constructor(st: StateBuffer, id: number) { this.st = st; this.id = id; this.data = st.records.discoveries[id] ?? emptyRecord("discoveries"); }
  /** 世界座标 X */
  get x(): number { return this.data.x; }
  set x(v: number) { this.data.x = v & 65535; }
  /** 世界座标 Y */
  get y(): number { return this.data.y; }
  set y(v: number) { this.data.y = v & 65535; }
  /** 对应宝物道具编号 */
  get item(): number { return this.data.item; }
  set item(v: number) { this.data.item = v & 255; }
  /** 重要度 (0..100) */
  get importance(): number { return this.data.importance; }
  set importance(v: number) { this.data.importance = v & 255; }
  /** 标志 (低3位=种类, bit5=已知, bit7=已发现) */
  get flags(): number { return this.data.flags; }
  set flags(v: number) { this.data.flags = v & 255; }
}

/** items (DS:0x8248, 100 × 0x14): 道具 (说明见 ITEM.MES 100 笔) */
export class ItemView {
  readonly st: StateBuffer;
  readonly id: number;
  get ref(): number { return this.id + 1; }
  readonly data: ItemState;
  constructor(st: StateBuffer, id: number) { this.st = st; this.id = id; this.data = st.records.items[id] ?? emptyRecord("items"); }
  /** 道具名 */
  get name(): string { return this.data.name; }
  set name(value: string) { this.data.name = singleLine(value); }
  /** KAO 道具小图偏移 (本篇 +0x55 / 外传 +0x68) */
  get icon(): number { return this.data.icon; }
  set icon(v: number) { this.data.icon = v & 255; }
  /** 价格 / 100 */
  get priceDiv100(): number { return this.data.priceDiv100; }
  set priceDiv100(v: number) { this.data.priceDiv100 = v & 65535; }
  /** 攻防数值 / 地图对应发现物编号 */
  get power(): number { return this.data.power; }
  set power(v: number) { this.data.power = v & 255; }
  /** 低4位=道具种类, bit4=已装备 */
  get kindFlags(): number { return this.data.kindFlags; }
  set kindFlags(v: number) { this.data.kindFlags = v & 255; }
}

/** 外传 (Gaiden) 扩展状态视图 (虚拟 DS:0x8E32..0x9200) */
export class GaidenExtView {
  readonly st: StateBuffer;
  constructor(st: StateBuffer) { this.st = st; }
  get tributeTotal(): number { return this.st.session.runtime.gaiden.tributeTotal >>> 0; }
  set tributeTotal(v: number) { this.st.session.runtime.gaiden.tributeTotal = v >>> 0; }
  get pirateRank(): number { return this.st.session.runtime.gaiden.pirateRank; }
  set pirateRank(v: number) { this.st.session.runtime.gaiden.pirateRank = v & 255; }
  get wolfGunpowderFlag(): number { return this.st.session.runtime.gaiden.wolfGunpowderFlag; }
  set wolfGunpowderFlag(v: number) { this.st.session.runtime.gaiden.wolfGunpowderFlag = v & 255; }
  get endingReadyFlag(): number { return this.st.session.runtime.gaiden.endingReadyFlag; }
  set endingReadyFlag(v: number) { this.st.session.runtime.gaiden.endingReadyFlag = v & 255; }
}

export class WorldModel {
  readonly st: StateBuffer;
  readonly globals: GlobalsView;
  readonly gaidenExt: GaidenExtView;
  constructor(st: StateBuffer) {
    this.st = st;
    this.globals = new GlobalsView(st);
    this.gaidenExt = new GaidenExtView(st);
  }
  get records(): WorldRecords { return this.st.records; }
  get runtime(): WorldRuntime { return this.st.session.runtime; }
  get party(): PartyState { return this.st.session.party; }
  get isGaiden(): boolean { return this.st.campaign === "gaiden"; }
  country(i: number): CountryView { return new CountryView(this.st, i & 255); }
  heroData(i: number): HeroDataView { return new HeroDataView(this.st, i & 255); }
  person(i: number): PersonView { return new PersonView(this.st, i & 255); }
  noble(i: number): NobleView { return new NobleView(this.st, i & 255); }
  barmaid(i: number): BarmaidView { return new BarmaidView(this.st, i & 255); }
  fleet(i: number): FleetView { return new FleetView(this.st, i & 255); }
  crewSlot(i: number): CrewSlotView { return new CrewSlotView(this.st, i & 255); }
  dockSlot(i: number): ShipSlotView { return new ShipSlotView(this.st, 701 + (i & 255)); }
  ship(i: number): ShipView { return new ShipView(this.st, i & 255); }
  shipType(i: number): ShipTypeView { return new ShipTypeView(this.st, i & 255); }
  port(i: number): PortView { return new PortView(this.st, i & 255); }
  portEconomy(i: number): PortEconomyView { return new PortEconomyView(this.st, i & 255); }
  regionPrice(i: number): RegionPriceView { return new RegionPriceView(this.st, i & 255); }
  usedShipCache(i: number): UsedShipCacheView { return new UsedShipCacheView(this.st, i & 255); }
  discovery(i: number): DiscoveryView { return new DiscoveryView(this.st, i & 255); }
  item(i: number): ItemView { return new ItemView(this.st, i & 255); }
  shipSlotByRef(ref: number): ShipSlotView { return new ShipSlotView(this.st, ref); }
  /** 目前主角的人物记录 */
  heroPerson(): PersonView { return this.person(this.globals.hero); }
  /** 目前主角的名声 / 声望 / 爵位记录 */
  heroInfo(): HeroDataView { return this.heroData(this.globals.hero); }
  /** 目前所在港口 (海上时为 0xFF) */
  currentPort(): PortView { return this.port(this.globals.port); }
  /** 目前所在港口的经济数据 */
  currentPortEconomy(): PortEconomyView { return this.portEconomy(this.globals.port); }
  /** 随身物栏，保持既有槽编号。 */
  inventory(slot: number): number {
    return this.party.inventory[slot] ?? 255;
  }
  setInventory(slot: number, itemId: number): void {
    if (slot >= 0 && slot < this.party.inventory.length) this.party.inventory[slot] = itemId & 255;
  }
  /** 本篇同伴栏与外传追加栏分别保存为具名数组。 */
  partyCrew(slot: number): number {
    if (slot >= 20 && slot < 30 && this.isGaiden) return this.party.gaidenExtraCrewIds[slot - 20];
    return this.party.crewIds[slot] ?? 255;
  }
  setPartyCrew(slot: number, personId: number): void {
    if (slot >= 20 && slot < 30 && this.isGaiden) this.party.gaidenExtraCrewIds[slot - 20] = personId & 255;
    else if (slot >= 0 && slot < this.party.crewIds.length) this.party.crewIds[slot] = personId & 255;
  }
}
