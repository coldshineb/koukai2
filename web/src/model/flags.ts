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
  /** 月 / 日 / 时刻写成不小于它的值：中止当前流程（读档、回标题等） */
  TIME_ABORT: 0xf0,
  /** 船员配置的船长栏：停在船坞的船写成 港口编号 | DOCKED_CAPTAIN */
  DOCKED_CAPTAIN: 0x80,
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
  ALL: 0x1f,
} as const;

/** 住宅/贵族标志 (nobles.flags, +0x14) */
export const NobleFlag = {
  REWARD_MASK: 0x03,    // 低 2 位: 酬金等级
  CONTRACTED: 0x10,     // bit4: 已签合约
} as const;

/** 国家条约标志 (countries.treaties[i], +0x12+i) */
export const TreatyFlag = {
  REL_MASK: 0x0f,       // 低 4 位: 外交关系状态
  BLOCKADE: 0x10,       // bit4: 封锁
  ALLY: 0x20,           // bit5: 同盟
} as const;

/** 环境设置与全域标志 */
export const OptionFlag = {
  ANIMATION: 0x01,      // bit0: 窗口与转场动画
  ENDING_READY: 0x02,   // bit1: 爵位 9 结局尚未触发
  BGM: 0x04,            // bit2: 背景音乐开关
  SFX: 0x08,            // bit3: FM 效果音开关
  SCENARIO: 0x40,       // bit6: 主角剧本激活
  FRAME_16: 0x80,       // bit7: 16 色外框（否则 8 色）
} as const;

/** 船位 flags (+0x08) */
export const ShipSlotFlag = {
  CANNON_MASK: 0x0f,    // 低 4 位: 炮种 (本篇 0..7, 外传 0..8)
  STATE_MASK: 0x30,     // bit4-5: 状态
  ACTIVE: 0x10,         // 舰队出航 / 现役船
  BUILDING: 0x20,       // 建造中 / 援助船待交船
} as const;

/** 酒吧女郎调查任务 (barmaids[].quest) */
export const BarmaidQuest = {
  NATION_MASK: 0x0f,    // 低 4 位: 要调查的国家
  KIND_SHIFT: 4,        // 高 4 位: 舰队种类
} as const;

/** 有特殊效果的道具编号 */
export const ItemId = {
  TELESCOPE: 0x18,      // 望远镜
  CAT: 0x19,            // 猫
  RAT_POISON: 0x29,     // 老鼠药
  STORM_CHARM: 0x2a,    // 暴风雨药
  LIME_JUICE: 0x2b,     // 莱姆汁
  TAX_FREE_FIRST: 0x23, // 免税证 0x23..0x28（每半年作废）
  TAX_FREE_LAST: 0x28,
  NAV_TOOL_FIRST: 0x17, // 可主动使用的杂物道具 0x17..0x1c
  NAV_TOOL_LAST: 0x1c,
  TREASURE_MAP_FIRST: 0x50, // 藏宝图 0x50..0x59（外传仅 0x50..0x56）
  TREASURE_MAP_LAST: 0x59,
  GAIDEN_TREASURE_MAP_LAST: 0x56,
  TREASURE_DISCOVERY_BASE: 0x5a, // 发现物关联藏宝图的起始编号
} as const;

export function treasureMapLast(isGaiden: boolean): number {
  return isGaiden ? ItemId.GAIDEN_TREASURE_MAP_LAST : ItemId.TREASURE_MAP_LAST;
}

/** 船只记录 flags (ships[].flags, +0x10) */
export const ShipFlag = {
  MATERIAL_MASK: 0x07,  // 低 3 位: 材质
  LARGE: 0x10,          // bit4: 大型横帆船（航行、画面用）
  STORMPROOF: 0x40,     // bit6: 防暴风（没有时暴风雨伤害 ×5）
} as const;

/** 舰队 flags (+0x29) */
export const FleetFlag = {
  AT_SEA: 0x01,         // bit0: 出航中 / 有船
  IN_PORT: 0x10,        // bit4: 在港内
  ARRIVED: 0x20,        // bit5: 已到达 / 停住
  SCENARIO: 0x40,       // bit6: 剧本控制
} as const;

/** 海上状态高字节 */
export const SeaFlag2 = {
  LANDED_MASK: 0x18,    // bit3-4: 留在岸上（消耗减半、不受暴风雨伤害）
  LANDED_COAST: 0x08,   //   普通海岸
  LANDED_SHORE: 0x10,   //   图块 0x59 的海岸
  LANDED_DISCOVERY: 0x18, // 发现物所在地
  STOPPED: 0x20,        // bit5: 停船中
  AUTO_DESTINATION: 0x40, // bit6: 指定目的地自动航行
  DELEGATED: 0x80,      // bit7: 委任航行
  AUTO_MASK: 0xc0,      // bit6-7: 自动航行中
} as const;

/** 天候与病害 (globals.weather) */
export const Weather = {
  KIND_MASK: 0x0f,      // 低 4 位: 0 晴、1 暴风雨、2 无风、3 浓雾
  RATS: 0x10,           // bit4: 鼠患
  SCURVY: 0x20,         // bit5: 坏血病
  PENDING: 0x40,        // bit6: 天候刚发生，还没报告
  PROTECTED: 0x80,      // bit7: 当天发生，日终前不会结束
} as const;

/** 当前所在海域的风 (globals.portFlags) */
export const SeaWind = {
  STRENGTH_MASK: 0x07,  // 低 3 位: 风力
  DIR_MASK: 0x38,       // bit3-5: 风向
  DIR_SHIFT: 3,
  WEATHER_ZONE: 0x80,   // bit7: 会发生天候的海域
} as const;

/** 每日限制 (globals.dailyFlags) */
export const DailyFlag = {
  HIRED_SAILORS: 0x01,  // bit0: 今天在酒馆雇过水手
  SHIPYARD_ANGRY: 0x02, // bit1: 今天在造船厂杀价惹怒老板
  WEATHER_APPLIED: 0x04, // bit2: 当前时刻的天候已结算，等待玩家行动
  BARMAID_HEARD: 0x40,  // bit6: 今天已听过酒吧女郎的见闻
  SLEPT_AT_INN: 0x80,   // bit7: 在旅馆就寝，跳过本日
} as const;

/** 港口 region (+0x15) */
export const PortRegion = {
  OWNER_MASK: 0x07,     // 低 3 位: 所属国 (6 = 无 / 海盗)
  IMPORTANT: 0x08,      // bit3: 重要港
  DISCOVERED: 0x10,     // bit4: 已发现（海图显示）
  HIDDEN: 0x20,         // bit5: 特殊隐藏
  VISITED: 0x40,        // bit6: 已入港
  COLONY: 0x80,         // bit7: 殖民港（否则为同盟港）
} as const;

/** 人物 face (+0x31): 国籍与状态 */
export const PersonFace = {
  NATION_MASK: 0x0f,    // 低 4 位: 国籍 (6 = 海盗)
  FEMALE: 0x10,         // bit4: 女主角
  ACTIVE: 0x20,         // bit5: 已登场的有效人物
  FIXED_PORT: 0x40,     // bit6: 固定在港不随月流浪
  UNPAID: 0x80,         // bit7: 欠薪
} as const;

/** 人物 flags (+0x2f): 性格与行为倾向 */
export const PersonTrait = {
  TEMPER_MASK: 0x03,    // 低 2 位: 性格（请客同性格时好感 ×3）
  ALT_VOICE: 0x08,      // bit3: 海上事故台词变体
  IN_TAVERN: 0x10,      // bit4: 在酒馆（否则在旅馆）
  STAYS_OUT: 0x20,      // bit5: 舰队 AI 较少回母港
  WARM: 0x40,           // bit6: 请客喝酒时好感加倍
  CAUTIOUS: 0x80,       // bit7: 舰队 AI 较少追击、较少改换目标
} as const;

/** 人物 portrait (+0x1a) */
export const Portrait = {
  ID_MASK: 0x00ff,      // 低 8 位: 头像编号
  COMPOSED: 0xc000,     // bit14-15: 拼合头像（无名人物）
  PARTS_MASK: 0x3fff,   // 拼合头像的部件
} as const;

/** 事务所工作进度 (getWorkState().flags) */
export const WorkFlag = {
  CARGO_DELIVERED: 0x01, // 货已送到
  ON_TIME: 0x02,        // 按期完成
  LATE: 0x04,           // 逾期完成
  DONE_MASK: 0x06,      // 已完成（按期或逾期）
  BATTLE_TARGET: 0x08,  // 打败的正是目标
} as const;

/** 海上用到的随身物 (SeaScene.seaItemFlags) */
export const SeaItemFlag = {
  CAT: 0x40,            // 有猫：不会闹鼠患
  TELESCOPE: 0x80,      // 有望远镜：视野加倍
} as const;

/** 酒吧女郎 flags (+0x12) */
export const BarmaidFlag = {
  IN_SHOP: 0x08,        // bit3: 在店
  LEVEL_MASK: 0x30,     // bit4-5: 好感阶段
  LEVEL_SHIFT: 4,
  SPECIAL: 0x40,        // bit6: 特殊登场
} as const;

/** 舰队路线状态 (fleets[].routeFlags) */
export const RouteFlag = {
  NODE_MASK: 0x0007,    // 低 3 位: 当前路线节点
  NODE_STEP: 0x0010,    // NODES_LEFT 最低位步进
  NODES_LEFT: 0x00f0,   // bit4-7: 还没走的节点
  KEEP: 0x0100,         // 舰队 AI 重新找路时保留的位
  NODE_ADVANCED: 0x0200, // 刚走过一个节点
  TO_DESTINATION: 0x2000, // 舰队 AI: 直接驶向目的地
  NEEDS_ROUTE: 0x4000,  // 舰队 AI: 需要重新找路线
  TO_MIDPOINT: 0x8000,  // 舰队 AI: 驶向中途点
} as const;

/** 主角舰队的路线模式 (getFleetRouteExtra().routeMode) */
export const RouteMode = {
  RESET_LINE: 0x02,     // 重新开始画直线（Bresenham 误差归零）
  FINAL_NODE: 0x08,     // 已到路线图上离目的地最近的节点
  TO_DESTINATION: 0x20, // 直接驶向目的地
  NODES_USED_UP: 0x40,  // 路线节点走完，需要重新找路
  TO_MIDPOINT: 0x80,    // 驶向中途点
} as const;

/** 货舱补给的代码：和商品码放在同一列，最高位为 1 */
export const Supply = {
  FLAG: 0x80,
  INDEX_MASK: 0x7f,
  WATER: 0x80,
  FOOD: 0x81,
  MATERIAL: 0x82,
  AMMO: 0x83,
} as const;

/** 发现物 flags (+0x06) */
export const DiscoveryFlag = {
  KIND_MASK: 0x07,      // 低 3 位: 发现物种类
  REPORTED: 0x10,       // bit4: 已报告
  KNOWN: 0x20,          // bit5: 已知位置/情报
  SEEN_AT_SEA: 0x40,    // bit6: 海上已发现（村落）
  FOUND: 0x80,          // bit7: 已发现
  STATE_MASK: 0xf0,     // 高 4 位: 状态标志
} as const;

/** 道具 kindFlags (+0x13) */
export const ItemFlag = {
  KIND_MASK: 0x0f,      // 低 4 位: 道具种类
  EQUIPPED: 0x10,       // bit4: 已装备
} as const;

/** 道具种类 (ItemFlag.KIND_MASK 提取的值) */
export const ItemKind = {
  SURVEY: 7,            // 测量仪器
  SUNDRY: 8,            // 杂物 / 航海士道具
  CONSUMABLE: 9,        // 消耗品
  GIFT_A: 10,           // 女郎礼物（首饰/衣物等）
  GIFT_B: 11,           // 女郎礼物（珍奇/艺术品等）
  TREASURE_MAP: 12,     // 藏宝图
} as const;

/** 事务所工作种类 (workState.curKind) */
export const WorkKind = {
  COMBAT: 4,            // 讨伐/护卫
  FIND_PERSON: 5,       // 寻人
  ALLY_PORT: 9,         // 结盟港
  RARE_DISCOVERY: 10,   // 珍奇发现物
  TREASURE_MAP: 11,     // 寻宝 / 藏宝图线索
  SURVEY: 12,           // 测量/海图委托
} as const;

/** 游戏结局 / 退出码 (palette.ending) */
export const EndingCode = {
  CATEGORY_MASK: 0xf0,  // 高 4 位分类
  BAD_DETAIL_MASK: 0x0f, // 坏结局低 4 位明细
  RANK9: 0x0f,          // 爵位 9 结局
  BAD_CATEGORY: 0x10,   // 坏结局大类
  BAD_JOURNAL: 0x10,    // 航海日志/超时等结束
  BAD_STORM: 0x18,      // 暴风雨沉没
  BAD_NO_CREW: 0x19,    // 船员不足/坏血病
  BAD_DEFEAT: 0x1a,     // 海战/单挑败北
  QUIT_TO_TITLE: 0x88,  // 结束游戏返回标题
  RETIRE: 0x89,         // 隐退/其他结束
} as const;

/** 固定菜单编号（原版 MENU.DAT 的序号；文案见 text/main_text.ts） */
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
  BARMAID_INFO: 13,     // 工作的情报 / 她的喜好 / 她的芳龄
  BARMAID: 14,          // 航海见闻 / 送她礼物 / 调查结果 / 探听情报
  FUNCTIONS: 20,        // 环境设置 / 保存文件 / 取出存盘 / 结束游戏
  SEA_NAV: 29,          // 委任 / 停船 / 靠港 / 登陆 / 随身物 / 功能
  DISCOVERY_ACT: 35,    // 调查 / 雇向导 / 狩猎 / 离开
  LAND_ACT: 36,         // 修理 / 搜索 / 留在岸上
} as const;

/** 人物所属舰队 (persons[].fleet) 里表示“没有舰队”的两个值。其余是舰队编号 0..69：除以 10 是国家，余数是舰队种类。 */
export const PersonFleet = {
  /** 没有舰队，人停在某个港口 (stayPort) */
  NONE: 0xff,
  /** 还没登场：既不在港口，也不在舰队 */
  ABSENT: 0xfe,
} as const;
