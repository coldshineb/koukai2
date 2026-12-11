// text/main_text.ts — 本篇固定菜单文案与发现物条目类型。
// 固定菜单文案，键是 MenuId（model/flags.ts）。只保留游戏里实际用到的菜单。
export const MAIN_MENUS: Readonly<Record<number, readonly string[]>> = {
  0x02: ["舰队", "商船队", "战舰队"], // FLEET_KINDS
  0x03: ["航海者情报", "雇  用", "决  斗"], // NAVIGATOR_CHAT
  0x0a: ["商人", "海盗", "冒险家"], // NAVIGATOR_FAME_TYPES
  0x0b: ["舰队", "商船队", "战舰队"], // TAVERN_FLEET_KINDS
  0x0c: ["请客喝酒", "航海者情报", "雇  用", "决  斗"], // TAVERN_CHAT
  0x0d: ["工作的情报", "她的喜好", "她的芳龄"], // BARMAID_INFO
  0x0e: ["航海见闻", "送她礼物", "调查结果", "探听情报"], // BARMAID
  0x14: ["环境设定", "储存档案", "取出存档", "结束游戏"], // FUNCTIONS
  0x18: ["合  约", "发现物报告", "冒险传闻"], // DISCOVERY_PATRON
  0x19: ["合  约", "技能学习", "地理报告", "地图确认"], // CARTOGRAPHY_PATRON
  0x1b: ["船长变更", "人事变更", "水手编组", "水手比例", "舰船销毁", "积载分配"], // FLEET_MANAGEMENT
  0x1c: ["侦  察", "交  涉", "战  斗", "队形变更", "粮食分配", "酬金设定"], // FLEET_ORDERS
  0x1d: ["委  任", "停  船", "靠  港", "登  陆", "随身物", "功  能"], // SEA_NAV
  0x22: ["D", "C", "B", "A", "*"], // ITEM_GRADES
  0x23: ["探  索", "宴请住民", "粮食掠夺", "出  航", "休  息"], // DISCOVERY_ACT
  0x24: ["出  航", "紧急修理", "探  索", "休  息"], // LAND_ACT
  0x27: ["舰队", "商船队", "战舰队"], // SCOUTED_FLEET_TYPES
  0x28: ["北", "东北", "东", "东南", "南", "西南", "西", "西北"], // COMPASS_HEADINGS
  0x29: ["耐久度", "转向力", "推进力", "水手数", "状态", "补给量", "总积载量"], // SHIP_STAT_LABELS
  0x2a: ["交易", "海盗", "冒险"], // FAME_TYPES
  0x2b: ["航海术", "知识", "直觉"], // SURVEY_SKILL_LABELS
  0x2c: ["商船", "警备舰队", "外洋舰队"], // NATIONAL_FLEET_TYPES
  0x2d: ["加勒比海盗", "北非海盗", "私掠船队"], // PIRATE_FLEET_TYPES
  0x2e: ["委  任", "出  航", "靠  港", "登  陆", "随身物", "功  能"], // SEA_NAV_STOPPED
  0x2f: ["舰  船  名", "商  品  名  总重量", "商 品 卖 出", "敌  舰  队", "舰  船  名   可能量", "港", "人  物  名", "舰  船  名   水  手", "物  价", "人  物  名       职  业", "舰  船  名", "舰  船  名   水", "船  长  名", "随身物名", "舰船类型", "材  质", "船首像", "武器名", "发现物名", "舰队编号", "收益地区"], // LIST_TITLES
  0x30: ["东经", "西经", "北纬", "南纬"], // COORDINATE_DIRECTIONS
  0x32: ["移  动", "攻  击", "情  报", "信  号", "作  战", "停  船", "随身物", "撤  离"], // NAVAL_BATTLE_COMMANDS
  0x34: ["舰", "商船", "战舰"], // BATTLE_FLEET_LABELS
  0x35: ["，最后获胜", "，但由于天黑而未分胜负", "，由于种种原因，最后撤退"], // BATTLE_OUTCOMES
  0x36: ["交  战", "撤  离", "投  降"], // BATTLE_PARLEY
  0x39: ["出  航", "补  给", "命  名"], // SUPPLY_PORT
};
export interface MainColony {
  name: string;
  icon: number;
  description: string;
}
