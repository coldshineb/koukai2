// 港口、酒馆、交易所及命令文案，直接维护简体中文。
export const PORT_TEXT = {
  colony: "殖民地",
  ally: "同盟港",
} as const;

export const TAVERN_TEXT = {
  girlName: "〔%s〕\n",
} as const;

export const BARMAID_TEXT = {
  s: "%s",
  cat: " (%s) ",
  imp: "重要度%s",
  itemHdr: "%s (%s) ",
  equip: "  装备",
  atk: "攻击力 %s",
  def: "防御力 %s",
} as const;

export const MARKET_TEXT = {
  none: " ----",
} as const;

export const COMMAND_TEXT = {
  noEquip: "这东西不能装备。",
  unequip: "除去装备。",
  equipped: "装备好了。",
  kDefense: "防御",
  kWeapon: "武器",
  kShield: "盾",
  kArmor: "甲",
  kThing: "这东西",
  cantUse: "在这儿用不了。",
  hour: "%d时",
  minute: "%d0分",
  farSight: "可以看得很远。",
  meow: "喵呜。",
  ratGone: "老鼠不见了。",
  noTrouble: "看来不会有什么意外了。",
  stormNight: "暴风雨停了。已经深夜了。",
  stormDay: "暴风雨停了。已经天亮了。",
  noTrouble2: "看来不会有什么意外了。",
  scurvyCured: "坏血病治好了。",
  good: "太好了。",
  quitAsk: "可以结束吗？",
  slRest: "剩余水手",
  rDrive: "驾驶",
  rWatch: "瞭望",
  rDeck: "甲板",
  piTitle: "%s\n",
  logDate: "%4d/%2d/%2d ",
} as const;
