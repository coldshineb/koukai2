// model/flags.ts — 原版游戏状态的比特标志与具名枚举常数

/** 游戏规则常用常数 */
export const GameConst = {
  MAX_CASH: 2_000_000_000,
  MAX_FAME: 50_000,
  MAX_INVEST: 50_000,
  INV_SLOTS: 20,
  PARTY_SLOTS: 30,
  FLEET_SHIPS: 10,
  CARGO_SLOTS: 5,
  EMPTY_SLOT: 0xff,
  VENICE_PORT_ID: 13,
  TRADE_LOG_COUNT: 48,
} as const;

/** 人物能力属性编号。 */
export enum PersonStat {
  Leadership = 0,
  Navigation = 1,
  Knowledge = 2,
  Intuition = 3,
  Courage = 4,
  Swordsmanship = 5,
  Charm = 6,
}

/** 技能名称列表中的业务编号，与技能位标志分开。 */
export enum SkillId {
  Survey = 0,
  Cartography = 1,
  Gunnery = 2,
  Accounting = 3,
  Negotiation = 4,
}

/** 人物技能标志 */
export const SkillFlag = {
  NEGOTIATE: 0x01,      // 交涉
  ACCOUNTING: 0x02,     // 会计
  GUNNERY: 0x04,        // 炮术
  CARTOGRAPHY: 0x08,    // 地图制作
  SURVEY: 0x10,         // 测量
} as const;

/** 住宅/贵族标志 (nobles.flags, +0x14) */
export const NobleFlag = {
  REWARD_MASK: 0x03,    // 低 2 位: 酬金等级
  CONTRACTED: 0x10,     // bit4: 已签合约
} as const;

/** 国家条约标志 (countries.treaties[i], +0x12+i) */
export const TreatyFlag = {
  BLOCKADE: 0x10,       // bit4: 封锁
  ALLY: 0x20,           // bit5: 同盟
} as const;

/** DS:0x0ca4 环境设置与全域标志 */
export const OptionFlag = {
  ANIMATION: 0x01,      // bit0: 窗口与转场动画
  ENDING_READY: 0x02,   // bit1: 爵位 9 结局尚未触发
  BGM: 0x04,            // bit2: 背景音乐开关
  SFX: 0x08,            // bit3: FM 效果音开关
  SCENARIO: 0x40,       // bit6: 主角剧本激活
} as const;

/** 船位 flags (+0x08) */
export const ShipSlotFlag = {
  CANNON_MASK: 0x07,    // 低 3 位: 炮种
  STATE_MASK: 0x30,     // bit4-5: 状态
  ACTIVE: 0x10,         // 舰队出航 / 现役船
  BUILDING: 0x20,       // 建造中 / 援助船待交船
} as const;

/** 舰队 flags (+0x29) */
export const FleetFlag = {
  AT_SEA: 0x01,         // bit0: 出航中 / 有船
  IN_PORT: 0x10,        // bit4: 在港内
  ARRIVED: 0x20,        // bit5: 已到达 / 停住
  SCENARIO: 0x40,       // bit6: 剧本控制
} as const;

/** 海上状态高字节 DS:0x1005 */
export const SeaFlag2 = {
  LANDED_MASK: 0x18,    // bit3-4: 留在岸上
  STOPPED: 0x20,        // bit5: 停船中
} as const;

/** 发现物 flags (+0x06) */
export const DiscoveryFlag = {
  KIND_MASK: 0x07,      // 低 3 位: 发现物种类
  KNOWN: 0x20,          // bit5: 已知位置/情报
  FOUND: 0x80,          // bit7: 已发现
} as const;

/** 道具 kindFlags (+0x13) */
export const ItemFlag = {
  KIND_MASK: 0x0f,      // 低 4 位: 道具种类
  EQUIPPED: 0x10,       // bit4: 已装备
} as const;

/** 常用 MENU.DAT 编号 */
export const MenuId = {
  FLEET_KINDS: 2,
  NAVIGATOR_CHAT: 3,
  NAVIGATOR_FAME_TYPES: 10,
  TAVERN_FLEET_KINDS: 11,
  TAVERN_CHAT: 12,
  DISCOVERY_PATRON: 24,
  CARTOGRAPHY_PATRON: 25,
  FLEET_MANAGEMENT: 27,
  FLEET_ORDERS: 28,
  ITEM_GRADES: 34,
  SCOUTED_FLEET_TYPES: 39,
  COMPASS_HEADINGS: 40,
  SHIP_STAT_LABELS: 41,
  FAME_TYPES: 42,
  SURVEY_SKILL_LABELS: 43,
  NATIONAL_FLEET_TYPES: 44,
  PIRATE_FLEET_TYPES: 45,
  SEA_NAV_STOPPED: 46,
  LIST_TITLES: 47,
  COORDINATE_DIRECTIONS: 48,
  NAVAL_BATTLE_COMMANDS: 50,
  BATTLE_FLEET_LABELS: 52,
  BATTLE_OUTCOMES: 53,
  BATTLE_PARLEY: 54,
  SUPPLY_PORT: 57,
  PORT_BUILDINGS: 58,
  BANK: 0,              // 存款 / 提款 / 贷款 / 还款
  INN: 4,               // 海港支持度 / 就寝 / 与航海者闲聊
  ITEM_SHOP: 5,         // 买进 / 卖出
  MARKET: 6,            // 买进 / 卖出 / 投资 / 物价
  DOCK: 8,              // 保管 / 配备 / 交换
  BARMAID_INFO: 13,     // 工作的情报 / 她的喜好 / 她的芳龄
  BARMAID: 14,          // 航海见闻 / 送她礼物 / 调查结果 / 探听情报
  PALACE: 16,           // 晋见国王 / 入籍 / 资金援助 / 船舶援助 / (密会)
  FUNCTIONS: 20,        // 环境设置 / 保存文件 / 取出存盘 / 结束游戏
  SHIPYARD: 22,         // 造新船 / 买旧船 / 修理 / 卖船 / 改造 / 工业投资
  SEA_NAV: 29,          // 委任 / 停船 / 靠港 / 登陆 / 随身物 / 功能
  DISCOVERY_ACT: 35,    // 调查 / 雇向导 / 狩猎 / 离开
  LAND_ACT: 36,         // 修理 / 搜索 / 留在岸上
  PALACE_AUDIENCE: 55,  // 势力状况 / 私掠许可证 / 免税证
  TITLE: 56,            // 继续航海进度 / 开始新航海 / 环境设置 / 结束游戏
} as const;
