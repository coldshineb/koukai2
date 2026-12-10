// buildings.ts — 港口建筑共用框架与分派器 (MAIN.EXE 1fd9 段, 处理函数表 DS:a612)
// 各建筑实现已拆分为独立模块:
//   0 交易所 (market.ts) / 1 酒馆 (tavern.ts + gamble.ts) / 2 造船厂 (shipyard.ts) / 3 码头 (wharf.ts)
//   4 旅馆 + 10 教会 + 11 占卜师 (church_inn_fortune.ts) / 5 王宫 (palace.ts) / 6 事务所 (office.ts)
//   7 住宅 (house.ts) / 8 银行 (bank.ts) / 9 道具店 (itemshop.ts)
import { assetCstr } from "../platform/asset_text.ts";
import { crewRoleItems, itemCategoryItems, nameItems } from "../data/name_items.ts";
import type { GameContext, TextSink } from "../ports/context.ts";
import { domS16, domUmin16 } from "../domain/economy.ts";
import { calcCargoUsed, calcShipLoadTotal, calcShipSpeed } from "../domain/fleet.ts";
import type { GameState } from "../model/state.ts";
import { FleetFlag, GameConst, ShipSlotFlag } from "../model/flags.ts";
import type { WorldModel } from "../model/schema_views.ts";
import {
  WorldConst,
  barmaidByAddr,
  canReleaseShipRecord,
  collectAvailableCaptains,
  getWorkState,
  heroFleet,
  heroOrDockSlot,
  heroShipSlot,
  setHeroMoney,
  swapShipAndCrewSlots,
  pickCrewSpeaker,
} from "../model/world_helpers.ts";
import type { ListPicker, NameEditor, NumberInput } from "../ports/controls_api.ts";
import { getUI } from "../ports/protocol.ts";
import type { IGameUI, TalkPortraitInput } from "../ports/protocol.ts";
import type { PrintfArg } from "../text/printf.ts";
import { decodeCleanCstr } from "../text/text_util.ts";
import { getBuildingLabel, resolvePersonSpeakerName } from "../game/speaker_names.ts";
import { Bank } from "./bank.ts";
import { installChurchInnFortune } from "./church_inn_fortune.ts";
import type { Gamble } from "./gamble.ts";
import { House } from "./house.ts";
import { ItemShop } from "./itemshop.ts";
import { Market } from "./market.ts";
import { Office } from "./office.ts";
import { Palace } from "./palace.ts";
import type { PortScene } from "./port.ts";
import type { SeaScene } from "./sea.ts";
import { installShipyard, type ShipyardLeftovers } from "./shipyard.ts";
import { installTavern, type GirlDialogue } from "./tavern.ts";
import { installWharf } from "./wharf.ts";

const bWarned = new Set<string>();
const bTodo = (n: string): void => {
  if (!bWarned.has(n)) {
    bWarned.add(n);
    console.warn("尚未移植: " + n);
  }
};

export interface TavernTables {
  liquors: Uint8Array[];
  liquorPrice: number[];
  titles: Uint8Array[];
  ottomanTitles: Uint8Array[];
  stats: Uint8Array[];
  crewRoles: Uint8Array[];
  fmt: Record<string, Uint8Array>;
}

export interface BargirlTables {
  discCats: Uint8Array[];
  itemTypes: Uint8Array[];
  survey: number[];
  nations: Uint8Array[];
  goods: Uint8Array[];
  [key: string]: Uint8Array[] | number[] | Uint8Array;
}

export type BuildingsSceneHost = PortScene & Partial<SeaScene>;

export interface BuildTables {
  availableShipTypeIds: number[][];
  cannonPrice: number[];
  cannons: Uint8Array[];
}

export interface LeftoverTables {
  goods: Uint8Array[];
  speedRate: number[];
  gunWeight: number[];
  supplies: Uint8Array[];
}

// Mixin 方法声明合并（由 installTavern / installWharf / installShipyard / installChurchInnFortune 注入原型）
export interface Buildings {
  tavernGirlA(): number;
  tavernGirl(): number;
  tavern(): Promise<unknown>;
  rumor(heat: number): Promise<void>;
  rumorNation(): Promise<void>;
  rumorPort(): Promise<void>;
  portInfo(q: number): Promise<void>;
  latLong(x: number, y: number, t?: Pick<TextSink, "message">): void;
  rumorTrade(): Promise<void>;
  rumorGoods(g: number): Promise<void>;
  rumorScenario(): Promise<boolean>;
  tavernPersons(): number;
  chatIntroText(who: number): string;
  chatAction(who: number, action: string, strict?: number): Promise<number>;
  mateScenario(needItem: boolean): Promise<number | null>;
  treat(): Promise<number>;
  mateInfo(): Promise<number>;
  mateStats(): Promise<number>;
  mateHire(strict: number): Promise<number>;
  mateHireCheck(strict: number): Promise<0 | 1>;
  mateFee(worth: number): Promise<number>;
  questItem(): Promise<void>;
  questReward(): Promise<number>;
  girlHello(): Promise<void>;
  girlFace(): number;
  girlOffersVoyageGift(): boolean;
  payGirlAdmission(): boolean;
  girlVoyageChoices(): number[];
  shareGirlVoyage(n: number, dialogue: GirlDialogue, lvl?: number): Promise<void>;
  discoveryDetails(n: number): { title: string; category: string; importance: string; description: string; imageUrl: string | null };
  discInfo(n: number): Promise<void>;
  girlGiftChoices(): number[];
  girlGiftEffect(it: number, lvl?: number): { add: number; msg: number };
  giveGirlGift(it: number, dialogue?: GirlDialogue, lvl?: number): Promise<void>;
  itemInfoLines(it: number, flag?: number): string[];
  itemInfo(it: number, flag: number, t: TextSink): void;
  girlDialogue(): GirlDialogue;
  girlSurveyMinimum(): number;
  surveyFleetKinds(n: number): Uint8Array[];
  surveyAsk(menuOptions?: { keepWideTalkOnCancel?: boolean }): Promise<number | undefined>;
  startGirlSurvey(n: number, k: number): void;
  surveyReport(dialogue?: GirlDialogue): Promise<void>;
  girlWorkAvailable(): boolean;
  girlLikes(dialogue?: GirlDialogue): Promise<void>;
  girlAge(dialogue?: GirlDialogue): Promise<void>;
  girlWork(dialogue?: GirlDialogue, askSurvey?: () => Promise<number | undefined> | void): Promise<number | undefined>;

  wharf(): Promise<unknown>;
  guards(): void;
  crewDemands(): Promise<void>;
  dismissMate(n: number): void;
  dockScan(): void;

  shipyard(): Promise<void>;
  leftovers(left: ShipyardLeftovers): Promise<unknown>;
  distribute(lg: Uint8Array, la: Uint16Array): Promise<unknown>;
  transfer(flag: boolean | number, left: ShipyardLeftovers): void;
  findMate(): 0 | 1;
  sellDone(): void;

  inn(): Promise<unknown>;
  innGreetText(n: number): string;
  innTalkAction(who: number, action: "info" | "hire" | "stats" | string): Promise<number>;
  innSleep(wakeHour?: number): Promise<void>;
  church(): Promise<unknown>;
  fortune(): Promise<unknown>;
  crewCount(): number;
}

export class Buildings {
  p: BuildingsSceneHost;
  c: GameContext;
  get numpad(): NumberInput { return this.c.numpad!; }
  _curBuildingKind = -1;
  _curBuildingName = "";
  T: TavernTables;
  BG: BargirlTables;
  _bt?: BuildTables;
  _lo?: LeftoverTables;

  marketM?: Market;
  palaceM?: Palace;
  officeM?: Office;
  houseM?: House;
  bankM?: Bank;
  itemM?: ItemShop;
  gambleG?: Gamble;

  // Mixin 运行期字段
  mateNo = 0;
  mate = 0;
  worship = 0;
  mosque = 0;
  b2f4 = 0;
  b2f5 = 0xff;
  b2f7 = 0;
  b062 = 0;
  b064 = 0;
  b066 = 0;
  b068 = 0;
  b06a: number[] = [0xff, 0xff, 0xff, 0xff, 0xff];
  tvA = 0;
  girl = 0;
  aef0 = 0;
  b2f6 = 0;

  constructor(scene: BuildingsSceneHost) {
    this.p = scene;
    this.c = scene.c;
    this.c.cargoUsed = (s: number) => this.cargoUsed(s);
    this.c.persons ??= new Array(0x50).fill(0);
    const T = scene.P.data.tavern as { liquorPrice: number[]; fmt: Record<string, string> };
    const encode = (s: string) => assetCstr(this.c, s);
    const h = (items: readonly string[]) => items.map(encode);
    this.T = {
      liquors: h(nameItems(this.c, "liquors")),
      liquorPrice: T.liquorPrice,
      titles: h(nameItems(this.c, "titles")),
      ottomanTitles: h(nameItems(this.c, "ottomanTitles")),
      stats: h(nameItems(this.c, "stats")),
      crewRoles: h(crewRoleItems(this.c)),
      fmt: Object.fromEntries(Object.entries(T.fmt).map(([k, v]) => [k, assetCstr(this.c, v)])),
    };
    {
      const G = scene.P.data.bargirl as { surveyRange: number[]; fmt: Record<string, string> };
      this.BG = {
        discCats: h(nameItems(this.c, "discoveryCategories")),
        itemTypes: h(itemCategoryItems(this.c)),
        survey: G.surveyRange,
        nations: h(nameItems(this.c, "countries")),
        goods: h(nameItems(this.c, "goods")),
        ...Object.fromEntries(Object.entries(G.fmt).map(([k, v]) => [k, assetCstr(this.c, v)])),
      };
    }
  }

  get st(): GameState { return this.c.state; }
  get ui(): IGameUI { return getUI(this.c); }
  get _wideTalk(): unknown { return this.ui.primitives.getActiveTalkState(); }
  get m(): WorldModel { return this.c.state.model; }
  get port(): number { return this.m.globals.port; }
  get money(): number { return this.m.globals.money; }
  set money(v: number) { setHeroMoney(this.m, v); }
  noEvent(): boolean {
    const w = getWorkState(this.m);
    return w.commonEvent === 0 && w.heroEvent === 0;
  }

  captureMessage(n: number, ...args: PrintfArg[]): string {
    return this.c.messageString!(n, ...args);
  }

  // 解析人物头像规格：同时支持具名头像 (0..127)、人物拼合头像 (portrait & 0xc000) 与随机无名头像 (n >= 0x78)
  resolvePersonPortrait(n: number): {
    portraitId: number | null;
    portraitComposed?: { type: number; parts: number } | null;
    speaker: string | null;
  } {
    const { sys } = this.c;
    const m = this.m;
    if (n >= 0x78) {
      return {
        portraitId: null,
        portraitComposed: { type: sys.rng.random(7), parts: sys.rng.random(0x3fff) | 0xc000 },
        speaker: this._curBuildingKind === 1 ? "酒馆客人" : (this._curBuildingName || null),
      };
    }
    const p = m.person(n);
    const parts = p.portrait;
    const speaker = resolvePersonSpeakerName(this.c, n);
    if (parts & 0xc000) {
      return { portraitId: null, portraitComposed: { type: p.face & 15, parts }, speaker };
    }
    return { portraitId: parts & 0xff, portraitComposed: null, speaker };
  }

  // ---------------- 共用 ----------------
  beginWideTalk(portrait: TalkPortraitInput = null, prefix = ""): boolean {
    return this.ui.primitives.beginTalk(portrait, prefix);
  }
  endWideTalk(): boolean {
    return this.ui.primitives.endTalk();
  }

  greet(n: number, ...args: PrintfArg[]): void {                                                    // seg0:8f03
    const { sys, message } = this.c;
    if (this.beginWideTalk(null)) {
      message!(n, ...args);
      return;
    }
    sys.mouseHide();
    message!(n, ...args);
    sys.mouseShow();
  }

  async menu(items: Uint8Array[], { keepWideTalkOnCancel = false } = {}): Promise<number> {              // 1b46e
    this.p.panels();
    const mnu = this.c.menu! as unknown as {
      wideAnchorCmd: number;
      wideMenuTitle: string;
      listMenu(col: number, y: number, items: Uint8Array[], dir?: number): Promise<number>;
    };
    const prev = mnu.wideAnchorCmd;
    const prevTitle = mnu.wideMenuTitle;
    mnu.wideAnchorCmd = -3;
    if (this._curBuildingName) mnu.wideMenuTitle = this._curBuildingName;
    try {
      const r = await this.c.menu!.listMenu(0x3c, 0x68, items, 1);
      if (r === 0xff && !(keepWideTalkOnCancel && this._wideTalk)) {
        this.endWideTalk();
        this.ui.primitives.setDialog(null);
      }
      return r;
    } finally {
      mnu.wideAnchorCmd = prev;
      mnu.wideMenuTitle = prevTitle;
    }
  }

  after(): void {                                                              // 1b580 → 1b496
  }

  async wait(): Promise<void> { await this.c.menu!.waitPrompt(); }                       // 0fea:490b

  // 人物对话窗口 seg0:7dac（现代界面只占一层窗口栈）
  talkWindow(): void {
    this.c.win!.open();
  }

  // seg0:7f06 人物 n 发言 (>= 0x78 为随机无名人物)
  talkPerson(n: number): void {
    const { sys } = this.c;
    if (this.beginWideTalk(() => this.resolvePersonPortrait(n))) return;
    if (n >= 0x78) {
      this.talkWindow();
      sys.rng.random(0x3fff); sys.rng.random(7);                       // 原版画随机头像消耗的两次随机数
      return;
    }
    this.talkWindow();
  }


  // seg0:909b → 9010: 依职位优先序 [3,4,5,2,6] 找舰队中的船员发言
  crewSpeaks(order: number[] = [3, 4, 5, 2, 6]): number {
    const who = pickCrewSpeaker(this.m, order);
    this.talkPerson(who);
    return who;
  }

  // 0fea:30a2 = 12f42: 本港可交谈的人物 → [0538]; 都被排除时 [0538] = FF 并返回原数量
  portPersons(): number {
    const m = this.m;
    const L = this.portPersonsAll();
    const keep = L.filter(n => !(m.person(n).flags & 0x10));
    if (!keep.length) {
      this.setPersons(L);
      this.c.persons![0] = 0xff;
      return L.length;
    }
    this.setPersons(keep);
    return keep.length;
  }

  // 12e5a: 在本港的人物 (主角除外, +31 bit5): 停留港 = 本港, 或在主角舰队, 或所属舰队停泊在本港
  portPersonsAll(): number[] {
    const m = this.m;
    const g = m.globals;
    const P = m.port(this.port);
    const hFleet = m.heroPerson().fleet;
    const L: number[] = [];
    for (let i = 0; i < WorldConst.TOTAL_PERSONS; i++) {
      if (i === g.hero) continue;
      const p = m.person(i);
      if (!(p.face & 0x20)) continue;
      const f = p.fleet;
      if (p.stayPort === this.port || f === hFleet) {
        L.push(i);
        continue;
      }
      if (f >= WorldConst.TOTAL_FLEETS) continue;
      const fl = m.fleet(f);
      if ((fl.flags & FleetFlag.IN_PORT) && fl.x === P.x && fl.y === P.y) L.push(i);
    }
    return L;
  }

  // ---------------- 建筑分派 ----------------
  async enter(k: number): Promise<unknown> {
    this._curBuildingKind = k;
    this._curBuildingName = getBuildingLabel(k, this.p) ?? "";
    const restoreCtx = this.ui.primitives.pushBuildingContext(k, this.p, this._curBuildingName);
    try {
      switch (k) {
        case 0: return await (this.marketM ??= new Market(this)).run();
        case 1: return await this.tavern();
        case 2: return await this.shipyard();
        case 3: return await this.wharf();
        case 4: return await this.inn();
        case 5: return await (this.palaceM ??= new Palace(this)).run();            // palace.ts
        case 6: return await (this.officeM ??= new Office(this)).run();            // office.ts
        case 7: return await (this.houseM ??= new House(this)).run();              // house.ts
        case 8: return await (this.bankM ??= new Bank(this)).run();                // bank.ts (夏洛克银行)
        case 9: return await (this.itemM ??= new ItemShop(this)).run();            // itemshop.ts
        case 10: return await this.church();
        case 11: return await this.fortune();
        default: bTodo(["交易所", "酒館", "造船廠", "碼頭", "旅館", "王宮", "事務所", "住宅", "銀行?", "道具店", "教會", "占卜師"][k] + " (1fd9 段建築 " + k + ")");
      }
    } finally {
      restoreCtx();
      this._curBuildingKind = -1;
      this._curBuildingName = "";
      this.endWideTalk();
      this.ui.primitives.setDialog(null);
    }
  }

  // ================= 1 酒馆 1fd9:78f5 =================
  // [0538] 是固定的字数组: 只覆写前 L.length 项, 后面保留旧值 (原版如此)
  setPersons(L: number[]): void {
    const P = (this.c.persons ??= new Array(0x50).fill(0));
    for (let i = 0; i < L.length; i++) P[i] = L[i];
  }

  // 0fea:2dea = 12c8a: 主角舰队有船的位置 → [0538]
  fleetShips(): number {
    const m = this.m;
    const L: number[] = [];
    for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
      if ((heroShipSlot(m, i).flags & ShipSlotFlag.STATE_MASK) === ShipSlotFlag.ACTIVE) L.push(i);
    }
    this.setPersons(L);
    return L.length;
  }

  payMoney(v: number): 0 | 1 {
    if ((v >>> 0) > (this.money >>> 0)) return 0;
    this.money = (this.money - v) | 0;
    this.p.panels();
    return 1;
  }   // 25515

  // seg0:7eac 酒吧女郎头像 (具名头像 face) 与姓名
  talkGirl(face: number, rec: number): void {
    const { printf, codec } = this.c;
    const nameBytes = rec ? barmaidByAddr(this.m, rec).nameBytes : Uint8Array.of(0);
    if (this.beginWideTalk(() => ({ portraitId: face, speaker: decodeCleanCstr(codec, nameBytes) || null }))) {
      return;
    }
    this.talkWindow();
    printf!(this.T.fmt.girlName, nameBytes);
  }

  // seg0:7ffc 对话窗口下半的消息
  talkMessage2(n: number, ...args: PrintfArg[]): void {
    const { sys } = this.c;
    if (this.ui.primitives.clearTalk()) {
      this.c.message!(n, ...args);
      return;
    }
    sys.mouseHide();
    this.c.message!(n, ...args);
    sys.mouseShow();
  }

  // seg0:7f6e 清除对话窗口文字区 (发言者不变)
  talkClear(): void {
    this.ui.primitives.clearTalk();
  }

  async closeTalk(): Promise<void> {
    if (this.endWideTalk()) return;
    await this.c.win!.close();
  }                           // seg0:796d


  // ---------- 对话窗口 (上方 = 主角/对象, 下方 = 店家/路人) ----------
  // seg0:7ed8 上方窗口 (0x0d, 0x10) 人物 n 发言; n >= 0x78 为随机无名人物 (7df5)
  talkTop(n: number): void {
    const { sys } = this.c;
    if (this.beginWideTalk(() => this.resolvePersonPortrait(n))) return;
    this.talkWindow();
    if (n >= 0x78) { sys.rng.random(0x3fff); sys.rng.random(7); }   // 原版画随机头像消耗的两次随机数
  }

  // seg0:7e15 下方窗口, 随机无名人物
  randomTalk(): void {
    const { sys } = this.c;
    if (this.beginWideTalk(() => ({
      portraitId: null,
      portraitComposed: { type: sys.rng.random(7), parts: sys.rng.random(0x3fff) | 0xc000 },
      speaker: this._curBuildingKind === 1 ? "酒馆客人" : (this._curBuildingName || "路人"),
    }))) return;
    this.talkWindow();
    sys.rng.random(0x3fff); sys.rng.random(7);                         // 原版画随机头像消耗的两次随机数
  }

  // ================= 3 码头 1fd9:8993 =================
  isCapital(): 0 | 1 {
    for (let i = 0; i < WorldConst.TOTAL_COUNTRIES; i++) {
      if (this.m.country(i).capitalPort === this.port) return 1;
    }
    return 0;
  }   // 0fea:b578

  // 0fea:2f43 = 12de3: 主角没有担任任何船的船长时列入主角, 再列入职务 > 2 的船员 → [0538]
  crewList(): number {
    const L = collectAvailableCaptains(this.m);
    this.setPersons(L);
    return L.length;
  }

  // seg0:5d36 船上已用的载货量
  cargoUsed(slot: number): number {
    const M = this.m.crewSlot(slot);
    const goods = [0, 1, 2, 3, 4].map(k => M.getCargoGoods(k));
    const amts = [0, 1, 2, 3, 4].map(k => M.getCargoAmts(k));
    return calcCargoUsed(M.water, M.food, M.material, M.ammo, goods, amts);
  }

  listSel(): ListPicker { return this.c.listSel!; }


  // 203e9 交换船位 a / b (9 bytes 船位 + 0x1e bytes 船员配置)
  swapSlots(a: number, b: number): void { swapShipAndCrewSlots(this.m, a, b); }
  slotState(i: number): number { return heroOrDockSlot(this.m, i).flags & ShipSlotFlag.STATE_MASK; }   // 0x10 有船, 0x20 建造中

  // 20468 整理船位
  compactSlots(): void {
    for (let i = 0; i < 9; i++) {
      if (this.slotState(i) === ShipSlotFlag.ACTIVE) continue;
      for (let j = i + 1; j < GameConst.FLEET_SHIPS; j++) {
        if (this.slotState(j) === ShipSlotFlag.ACTIVE) {
          this.swapSlots(i, j);
          break;
        }
      }
    }
    for (let i = 10; i < 0x27; i++) {
      const f = this.slotState(i);
      if (f === ShipSlotFlag.ACTIVE || f === ShipSlotFlag.BUILDING) continue;
      for (let j = i + 1; j < 0x28; j++) {
        if (this.slotState(j) === ShipSlotFlag.ACTIVE) {
          this.swapSlots(i, j);
          break;
        }
      }
    }
  }


  // 0fea:2e6e = 12d0e: 空的船坞位 (10..39), 再加空的舰队位 (0..9) → [0538]
  freeSlots(): number {
    const L: number[] = [];
    for (let i = 10; i < 40; i++) {
      const f = this.slotState(i);
      if (f !== ShipSlotFlag.ACTIVE && f !== ShipSlotFlag.BUILDING) L.push(i);
    }
    for (let i = 0; i < 10; i++) {
      const f = this.slotState(i);
      if (f !== ShipSlotFlag.ACTIVE && f !== ShipSlotFlag.BUILDING) L.push(i);
    }
    for (let i = 0; i < L.length; i++) this.c.persons![i] = L[i];
    return L.length;
  }

  // 0fea:2eec = 12d8c: 主角 + 船员栏 → [0538]
  captainPool(): number {
    const m = this.m;
    let n = 1;
    this.c.persons![0] = m.globals.hero;
    for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
      const v = m.partyCrew(i);
      if (v !== GameConst.EMPTY_SLOT) this.c.persons![n++] = v;
    }
    return n;
  }

  // 0fea:83f9 舰队 +28 = (Σ 有船船位耐久 + 4) / 5; 为 0 时 +29 bit0 清除
  fleetRecalc(): void {
    const m = this.m;
    const fl = heroFleet(m);
    let sum = 0;
    for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
      if (this.slotState(i) === ShipSlotFlag.ACTIVE) sum += heroShipSlot(m, i).durability;
    }
    fl.strength = Math.trunc((sum + 4) / 5);
    if (!sum) fl.flags &= ~FleetFlag.AT_SEA;
  }

  // 0fea:b5aa = 1b44a 本港物价指数 = Σ 经济 +0e..+17 / 10
  priceIndex(): number {
    const E = this.m.portEconomy(this.port);
    let v = 0;
    for (let i = 0; i < 10; i++) v += E.getPrices(i);
    return Math.trunc(v / 10);
  }

  // 2ac68 船价 = ((船型基价×4/5 + 基价×(船 +10 & 7)/10) × (物价指数+50) / 100) × 10
  shipPrice(slot: number): number {
    const m = this.m;
    const ship = m.ship(heroOrDockSlot(m, slot).ship);
    const T = domS16(m.shipType(ship.type).price);
    const q = Math.trunc(T * 4 / 5);
    const r = Math.trunc(T * (ship.flags & 7) / 10);
    return (Math.trunc(Math.imul(q + r, this.priceIndex() + 50) / 100) * 10) | 0;
  }

  // seg0:5deb 移除船位 slot 的船
  removeShip(slot: number): void {
    const m = this.m;
    const M = m.crewSlot(slot);
    const S = heroOrDockSlot(m, slot);
    if (canReleaseShipRecord(m, slot)) {
      const ship = m.ship(S.ship);
      ship.type = GameConst.EMPTY_SLOT;
      ship.maxGuns = 0;
      ship.flags = 0;
      ship.maxCargo = 0;
      ship.maxCrew = 0;
    }
    S.propulsion = 0xff;
    S.turn = 0xff;
    S.maxDurability = 0xff;
    S.durability = 0xff;
    S.guns = 0xff;
    S.crew = 0;
    S.flags = 0;
    M.ammo = 0;
    M.material = 0;
    M.food = 0;
    M.water = 0;
    for (let k = 0; k < GameConst.CARGO_SLOTS; k++) {
      M.setCargoGoods(k, GameConst.EMPTY_SLOT);
      M.setCargoAmts(k, 0);
    }
    M.loadTotal = 0;
    if (M.captain !== m.globals.hero) m.person(M.captain).role = 6;
    M.captain = GameConst.EMPTY_SLOT;
    M.morale = 0;
    M.figurehead = 0;
    M.navRatio = 0x19;
    M.navRatio = 0x32;                                    // 原版连写两次 navRatio (lookRatio 不变)
  }

  // ---------- 造新船 / 买旧船 / 改造 (RE_NOTES 20.6..20.8) ----------
  get BT(): BuildTables {                                 // port.json build (DS:b268 / b2c0 / 080c / 07cc …)
    if (!this._bt) {
      const d = this.p.P.data.build!;
      this._bt = {
        availableShipTypeIds: d.availableShipTypeIds,
        cannonPrice: d.cannonPrice,
        cannons: nameItems(this.c, "cannons").map(s => assetCstr(this.c, s)),
      };
    }
    return this._bt;
  }

  nameInput(): NameEditor { return (this.c.nameInput ??= this.ui.primitives.createNameInput(this.c.newgameData!.nameInput)); }

  // seg0:5cee 担任职务 role 的船员 (船员栏 DS:2e1b), 没有 = FF
  roleMember(role: number): number {
    const m = this.m;
    for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
      const n = m.partyCrew(i);
      if (n !== GameConst.EMPTY_SLOT && m.person(n).role === role) return n;
    }
    return GameConst.EMPTY_SLOT;
  }


  // ---------- 折抵旧船剩余货物重新分配 (RE_NOTES 20.9) ----------
  get LO(): LeftoverTables {                              // port.json leftover
    if (!this._lo) {
      const d = this.p.P.data.leftover as { speedRate: number[]; gunWeight: number[]; supplies: string[] };
      this._lo = {
        goods: nameItems(this.c, "goods").map(s => assetCstr(this.c, s)),
        speedRate: d.speedRate,
        gunWeight: d.gunWeight,
        supplies: d.supplies.map(s => assetCstr(this.c, s)),
      };
    }
    return this._lo;
  }

  // seg0:5db1 船位 slot 的总载重 = 已用载货 + 砲重 + 水手 (写到船员配置 +0a)
  loadTotal(slot: number): number {
    const S = heroOrDockSlot(this.m, slot);
    return calcShipLoadTotal(this.cargoUsed(slot), this.LO.gunWeight[S.flags & 7], S.guns, S.crew);
  }

  // 1c0a8 船速
  shipSpeed(slot: number): number {
    const m = this.m;
    const S = heroOrDockSlot(m, slot);
    const ship = m.ship(S.ship);
    const t = ship.type;
    const T = m.shipType(t);
    const M = m.crewSlot(slot);
    const P = m.person(M.captain);
    return calcShipSpeed({
      speedRate: this.LO.speedRate[t],
      propulsion: S.propulsion,
      sailRatio: M.lookRatio,
      crew: S.crew,
      minCrew: T.minCrew,
      loadTotal: M.loadTotal,
      capacity: T.capacity,
      captainNavLevel: P.navLevel,
      captainSailing: P.getStats(1),
    });
  }

  // 2c6c6 投资转移各国支持度 (经济 +8..+0d)
  investSupport(amount: number, ind = this.m.portEconomy(this.port).industry): void {      // 交易所 24f92 以商业值 (+0) 为基准
    const m = this.m;
    const E = m.portEconomy(this.port);
    const nat = m.heroPerson().face & 15;
    const q = Math.trunc(amount / ind);
    let v: number;
    if (nat !== 6) {
      v = domUmin16(q, 100 - E.getInfluence(nat)) & 0xff;
      E.setInfluence(nat, E.getInfluence(nat) + v);
    } else {
      v = domUmin16(q, 100) & 0xff;
    }
    let others = 0;
    for (let i = 0; i < 6; i++) if (E.getInfluence(i) && i !== nat) others++;
    let each = 0;
    let rest = 0;
    if (others) {
      each = Math.trunc(v / others) & 0xff;
      rest = (v % others) & 0xff;
    }
    for (let i = 0; i < 6; i++) {
      const x = E.getInfluence(i);
      if (!x || i === nat) continue;
      if (each <= x) E.setInfluence(i, x - each);
      else {
        rest = (rest + each - x) & 0xff;
        E.setInfluence(i, 0);
      }
    }
    let start: number;
    do {
      start = rest;
      for (let i = 0; i < 6 && rest; i++) {
        if (E.getInfluence(i) && i !== nat) {
          E.setInfluence(i, E.getInfluence(i) - 1);
          rest = (rest - 1) & 0xff;
        }
      }
    } while (rest !== start);
  }

  // 2c7ec 支持度 ≥ 75 的国家取得本港; 主角国家新取得时加声望
  investOwner(): void {
    const m = this.m;
    const E = m.portEconomy(this.port);
    const P = m.port(this.port);
    const nat = m.heroPerson().face & 15;
    const D = m.heroInfo();
    const old = P.region & WorldConst.PORT_OWNER_MASK;
    let owner = 6;
    for (let i = 0; i < 6; i++) if (E.getInfluence(i) >= 0x4b) owner = i;
    P.region = (P.region & 0xf8) | owner;
    if (old !== 6 && owner !== old && old !== nat) {
      D.setCountryStanding(old, D.getCountryStanding(old) - domUmin16(5, D.getCountryStanding(old)));
    }
    if (old !== nat && owner === nat) {
      D.tradeFame = (D.tradeFame + domUmin16(GameConst.MAX_FAME - D.tradeFame, E.industry + E.commerce)) & 0xffff;
      D.setCountryStanding(nat, domUmin16(D.getCountryStanding(nat) + 5, 200));
    }
  }
}

installTavern(Buildings.prototype);
installWharf(Buildings.prototype);
installShipyard(Buildings.prototype);
installChurchInnFortune(Buildings.prototype);
