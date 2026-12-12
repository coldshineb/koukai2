import { MessageId } from "../text/message_ids.ts";
// scenes/land.ts — 上陆探索 (上陆、发现物、修理、搜索)
// 由 SeaScene.landExplore() 创建 (选好位置之后, 或 seaFlags2 & LANDED_MASK 时直接调用)。
// 原版运行期变量 (不在存盘内): .landFlag (地图格 0x59 时为 0)、补水可行、雇用的向导 → ctx.landRT
import type { GameContext } from "../ports/context.ts";
import type { GameState } from "../model/state.ts";
import { DiscoveryFlag, GameConst, MenuId, SeaFlag2, ShipSlotFlag, Supply } from "../model/flags.ts";
import type { DiscoveryView, ShipSlotView, ShipTypeView, WorldModel } from "../model/schema_views.ts";
import { heroShipSlot } from "../model/world_helpers.ts";
import { getUI } from "../ports/protocol.ts";
import { colonyEntry } from "../game/list_rows.ts";
import type { PrintfArg } from "../text/printf.ts";
import type { IGameUI } from "../ports/protocol.ts";
import { cleanText } from "../text/text_util.ts";
import type { Buildings } from "./buildings.ts";
import type { SeaScene } from "./sea.ts";

export interface LandWorkbench {
  report(text: string): void;
  play<T>(fn: () => Promise<T>): Promise<T>;
  confirm(text: string): Promise<boolean>;
  repairAmount(text: string, max: number): Promise<number | null>;
  showWater(): void;
}

export interface LandRT {
  waterFound: number;
  guideCount: number;
}

export interface LandRepairRow {
  label: string;
  cur: number;
  max: number;
}

export class Land {
  sea: SeaScene;
  c: GameContext;
  st: GameState;
  b: Buildings;
  S: unknown;
  rt: LandRT;
  private readonly visitId: number;
  workbench: LandWorkbench | null;

  constructor(sea: SeaScene) {
    this.sea = sea;
    this.c = sea.c;
    this.st = sea.st;
    this.b = sea.b;
    this.S = sea.SS;
    this.rt = (this.c.landRT ??= { waterFound: 0, guideCount: 0 });
    this.visitId = sea.landVisitId;
    this.workbench = null;
  }

  get m(): WorldModel { return this.c.state.model; }
  get ui(): IGameUI { return getUI(this.c); }
  get flag(): number { return this.sea.landFlag; }                              // DOS starts at 1 (ordinary coast)
  disc(): DiscoveryView { return this.m.discovery(this.m.globals.discoveryId ?? -1); }
  present(i: number): boolean { return (heroShipSlot(this.m, i).flags & ShipSlotFlag.STATE_MASK) === ShipSlotFlag.ACTIVE; }

  // 消息
  async talk(n: number, ...a: PrintfArg[]): Promise<void> {
    this.b.crewSpeaks();
    this.c.message!(n, ...a);
    await this.finishTalk();
  }

  async finishTalk(): Promise<void> {
    const { menu } = this.c;
    try {
      const text = this.ui.primitives.getDialogText();
      if (this.workbench && text) this.workbench.report(text);
      else if (this.workbench) await this.workbench.play(() => menu!.waitPrompt());
      else await menu!.waitPrompt();
    } finally {
      this.ui.primitives.endTalk();
    }
  }

  // 消息
  async ask(n: number, ...a: PrintfArg[]): Promise<boolean> {
    const { menu } = this.c;
    this.b.crewSpeaks();
    this.c.message!(n, ...a);
    const text = this.ui.primitives.getDialogText();
    if (this.workbench && text) {
      this.ui.primitives.endTalk();
      return !this.mustLeave() && await this.workbench.confirm(text) && !this.mustLeave();
    }
    try {
      const r = this.workbench ? await this.workbench.play(() => menu!.yesNo()) : await menu!.yesNo();
      return !!r && (!this.workbench || !this.mustLeave());
    } finally {
      this.ui.primitives.endTalk();
    }
  }

  // 上陆
  async run(): Promise<void> {
    const m = this.m;
    const g = m.globals;
    const { menu, message, sys } = this.c;
    const has = (): boolean => g.discoveryId !== null && !(this.disc().flags & DiscoveryFlag.FOUND);
    const landed = g.seaFlags2 & SeaFlag2.LANDED_MASK;
    if (!landed) {
      this.b.crewSpeaks();
      if (has()) message!(MessageId.LandFromVillagePrefix);
      message!(MessageId.ConfirmLanding);
      const ok = await menu!.yesNo();
      this.ui.primitives.endTalk();
      if (!ok) {
        g.discoveryId = null;
        return;
      }
    } else {
      // Native and remake saves encode coast / desert / village as 08 / 10 / 18.
      // Both fresh and reused scenes must use the saved site, not the last visit.
      this.sea.landFlag = landed === SeaFlag2.LANDED_SHORE ? 0 : 1;
    }
    const r = sys.rng.random(100);
    this.rt.waterFound = (m.heroPerson().getStats(7) * this.flag) > r ? 1 : 0;
    await this.ui.workbenches.runLandHub?.(this, has);
  }

  // 离开: 0x1a1 是 → 0 (离开), 否 → 1
  async leave(): Promise<0 | 1> { return (await this.ask(0x1a1)) ? 0 : 1; }

  stay(discovery: boolean): void {
    const g = this.m.globals;
    g.seaFlags2 = (g.seaFlags2 & ~(SeaFlag2.AUTO_MASK | SeaFlag2.LANDED_MASK)) | SeaFlag2.STOPPED | (discovery ? SeaFlag2.LANDED_DISCOVERY : this.flag ? SeaFlag2.LANDED_COAST : SeaFlag2.LANDED_SHORE);
  }

  landTitle(): string {
    const raw = this.c.menuItems?.(MenuId.SEA_NAV)?.[3];
    return (raw ? cleanText(raw).replace(/\s+/g, "") : "") || "登陆";
  }

  menuLabels(discovery: boolean): string[] {
    const fb = discovery
      ? ["探索", "宴请住民", "粮食掠夺", "出航", "休息"]
      : ["出航", "紧急修理", "探索", "休息"];
    const raw = this.c.menuItems?.(discovery ? MenuId.DISCOVERY_ACT : MenuId.LAND_ACT);
    return fb.map((def, i) => {
      const s = raw?.[i] ? cleanText(raw[i]).replace(/\s+/g, "") : "";
      return s || def;
    });
  }

  msg(id: number): string {
    return this.c.messageText ? this.c.messageText(id) : "";
  }

  overview() {
    const m = this.m;
    const id = m.globals.discoveryId;
    const d = id === null ? null : this.disc();
    const discovered = !!(d && (d.flags & (DiscoveryFlag.KNOWN | DiscoveryFlag.FOUND)));
    const name = discovered && id !== null ? colonyEntry(this.c, id).name : "";
    const terrain = (d && !(d.flags & DiscoveryFlag.FOUND)) ? "村落" : this.flag ? "海岸" : "沙漠岸边";
    const displayName = name || terrain;
    const state = {
      name: displayName,
      location: displayName,
      discovered,
      discovery: d ? (discovered ? "已发现" : "尚未发现") : "",
      discoveryDetails: discovered && id !== null && this.b?.discoveryDetails ? this.b.discoveryDetails(id) : null,
      guides: this.rt.guideCount,
      food: 0,
      water: 0,
      material: 0,
      crew: 0,
      ships: 0,
    };
    for (const i of this.shipSlots()) {
      const cs = m.crewSlot(i);
      state.ships++;
      state.food += cs.food;
      state.water += cs.water;
      state.material += cs.material;
      state.crew += heroShipSlot(m, i).crew;
    }
    return state;
  }

  speakerInfo(): { personId: number; name: string; roleLabel: string } {
    const m = this.m;
    const order = [3, 4, 5, 2, 6];
    let who: number = GameConst.EMPTY_SLOT;
    for (let k = 0; k < order.length; k++) {
      let found = false;
      for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
        const n = m.partyCrew(i);
        if (n === null) continue;
        who = n;
        if (m.person(n).role === order[k]) {
          found = true;
          break;
        }
      }
      if (found) break;
    }
    if (who === GameConst.EMPTY_SLOT) who = m.globals.hero;
    const p = m.person(who);
    const roles = this.b?.T?.crewRoles;
    const roleLabel = (roles && p.role < roles.length ? cleanText(roles[p.role]) : "") || "船员";
    return {
      personId: who,
      name: cleanText(p.givenName) || "副官",
      roleLabel,
    };
  }

  explorationInterrupted(): boolean {
    return this.visitId !== this.sea.landVisitId || Boolean(this.c.palette!.ending) || this.sea.timeAbort() || this.m.globals.port !== null;
  }

  mustLeave(): boolean {
    if (this.explorationInterrupted()) return true;
    const slots = this.shipSlots();
    return !slots.some(i => this.m.crewSlot(i).food) || !slots.some(i => heroShipSlot(this.m, i).crew);
  }

  shipSlots(): number[] {
    const slots: number[] = [];
    for (let i = 0; i < GameConst.FLEET_SHIPS; i++) if (this.present(i)) slots.push(i);
    return slots;
  }

  // 发现物
  initDiscovery(): void {
    this.sea.locationBits();
    this.rt.guideCount = 0;
  }

  async discovery(): Promise<void> {
    const g = this.m.globals;
    const { menu } = this.c;
    let stay = 1;
    this.initDiscovery();
    const items = this.c.menuItems!(MenuId.DISCOVERY_ACT).slice(0, 5);
    g.seaFlags2 &= ~SeaFlag2.LANDED_MASK;
    while (stay) {
      const sel = await menu!.listMenu(0x40, 0xf0, items, 0);
      if (sel === 0) await this.investigate();
      else if (sel === 1) await this.guides();
      else if (sel === 2) await this.hunt();
      else if (sel === 3) stay = await this.leave();
      else if (sel === 4) {
        this.stay(true);
        stay = 0;
      }
    }
    await this.c.palette!.fadeToTarget();
  }

  // 有一艘「在」的船船员配置 food ≠ 0
  anyFood(): 0 | 1 {
    const m = this.m;
    for (let i = 0; i < GameConst.FLEET_SHIPS; i++) if (this.present(i) && m.crewSlot(i).food) return 1;
    return 0;
  }

  // (100 − min(主角 +21 / 2 × +25 / 25 + +21 / 2, 100)) >> 1
  attackPct(): number {
    const hero = this.m.heroPerson();
    const a = hero.getStats(5) >> 1;
    const v = Math.min(Math.trunc((a * hero.battleLevel) / 25) + a, 100);
    return (100 - v) >> 1;
  }

  // 各「在」的船 水手 += (水手 × p 的低 16 比特) / −100; show 时在目前的窗口印 0x1ab (损失合计)
  crewLoss(p: number, show: number): void {
    const m = this.m;
    let sum = 0;
    for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
      if (!this.present(i)) continue;
      const S = heroShipSlot(m, i);
      const q = p * S.crew;
      sum = sum + Math.trunc(q / 100);
      S.crew = S.crew + Math.trunc(q / -100);
    }
    if (show) this.c.message!(MessageId.CrewCasualties, sum);
  }

  // 调查
  async investigate(): Promise<void> {
    const hero = this.m.heroPerson();
    const d = this.disc();
    if (!this.anyFood()) return this.talk(0x1ac);
    if (d.flags & DiscoveryFlag.KNOWN) return this.talk(0x1b0);
    const v = Math.trunc((7 * hero.getStats(3)) / 20) + Math.trunc((3 * hero.getStats(7)) / 20) + this.rt.guideCount;
    if (v <= d.importance) return this.talk(0x1ad);
    if (this.workbench) return this.workbench.play(() => this.revealDiscovery(d));
    await this.revealDiscovery(d);
  }

  async revealDiscovery(d: DiscoveryView): Promise<void> {
    const { message, menu } = this.c;
    const type = d.flags & DiscoveryFlag.KIND_MASK;
    const eventArtUrl = !type ? this.ui.primitives.resolveEventArtUrl("GRAPH.DAT", 0x40) : null;
    if (!type) {                                                        // 不放键
      this.sea.clearCache();
      this.c.sfx?.voice(0x0c18);
      this.c.sfx?.note(0x3c);
    }
    this.b.crewSpeaks();
    const cat = this.b.BG.discCats[type];                               // [种类]
    if (type === 1 || type === 5) {
      message!(MessageId.AttackedBy, cat);
      this.crewLoss(this.attackPct(), 1);
    } else {
      message!(MessageId.DiscoveryFound, cat);
    }
    if (eventArtUrl) this.ui.primitives.setDialogEventArtUrl(eventArtUrl);
    d.flags |= DiscoveryFlag.KNOWN;
    try {
      if (this.workbench && this.mustLeave()) return;
      this.workbench?.report(this.ui.primitives.getDialogText());
      await menu!.waitPrompt();
    } finally {
      this.ui.primitives.endTalk();
    }
    if (!this.workbench || !this.mustLeave()) await this.b.discInfo(this.m.globals.discoveryId!);
  }

  // 雇用向导
  async guides(): Promise<void> {
    const m = this.m;
    const sea = this.sea;
    if (!(await this.ask(0x1b1))) return;
    let found = -1;
    for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
      if (this.present(i) && m.crewSlot(i).food >= 20) {
        found = i;
        break;
      }
    }
    if (found >= 0) {
      const cs = m.crewSlot(found);
      cs.food -= 20;
      sea.seaPanel();
      this.rt.guideCount = this.rt.guideCount + 5;
      await this.talk(0x1b2, this.rt.guideCount);
    } else {
      await this.talk(0x1b3);
    }
  }

  // 狩猎
  async hunt(): Promise<void> {
    const hero = this.m.heroPerson();
    const { message, sys } = this.c;
    if (!(await this.ask(0x1b4))) return;
    const food = (sys.rng.random(5) + 2) * 10;
    this.b.crewSpeaks();
    message!(MessageId.FoodLooted, food);
    if (sys.rng.random(4) === 0) {
      message!(MessageId.LocalsCounterattack);
      this.crewLoss(this.attackPct(), 1);
    }
    if (this.workbench && this.mustLeave()) this.ui.primitives.endTalk();
    else await this.finishTalk();
    const s6 = hero.getStats(6);
    const s7 = hero.getStats(7);
    hero.setStats(6, s6 - Math.min(2, s6 - 50));               // +22 < 50 时也减 2 (原版)
    hero.setStats(7, s7 - Math.min(2, s7));
    this.rt.guideCount = 0;
    if (!this.workbench || !this.mustLeave()) await this.giveFood(food);
    this.sea.seaPanel();
  }

  // 未装载货物 [粮食 0x81] × n → 舰队表 + 分配
  async giveFood(n: number): Promise<void> {
    const goods: (number | null)[] = Array(9).fill(null);
    const amt = new Uint16Array(9);
    goods[0] = Supply.FOOD;
    amt[0] = n;
    await this.b.distribute(goods, amt);
  }

  shipTypeOf(S: ShipSlotView): ShipTypeView {
    const m = this.m;
    return m.shipType(m.ship(S.ship).typeId);
  }

  repairRows(S: ShipSlotView): LandRepairRow[] {
    const T = this.shipTypeOf(S);
    return [
      { label: "耐久", cur: S.durability, max: S.maxDurability },
      { label: "转向", cur: S.turn, max: T.turn },
      { label: "推进", cur: S.propulsion, max: T.propulsion },
    ];
  }

  repairShips(): Array<{ slot: number; name: string; rows: LandRepairRow[] }> {
    return this.shipSlots().map(slot => {
      const S = heroShipSlot(this.m, slot);
      return { slot, name: cleanText(this.m.ship(S.ship).name), rows: this.repairRows(S) };
    });
  }

  // 以资材修理 (每 1 单位 +5)
  async repairDo(slot: number, sel: number): Promise<void> {
    const m = this.m;
    const sea = this.sea;
    const k = sel;
    let total = 0;
    for (let i = 0; i < GameConst.FLEET_SHIPS; i++) if (this.present(i)) total = total + m.crewSlot(i).material;
    if (!total) return this.talk(0x1a3);
    const S = heroShipSlot(m, slot);
    const T = this.shipTypeOf(S);
    const d = [S.maxDurability - S.durability, T.turn - S.turn, T.propulsion - S.propulsion];
    if (!d[k]) return this.talk(0x1a4);
    const max = Math.min(total, Math.trunc((d[k] + 4) / 5));
        this.b.crewSpeaks();
    this.c.message!(MessageId.AskRepairMaterials, max);
    let amount: number;
    if (this.workbench) {
      const text = this.ui.primitives.getDialogText();
      this.ui.primitives.endTalk();
      if (this.mustLeave()) return;
      amount = (await this.workbench.repairAmount(text, max)) ?? 0;
      if (!amount || this.mustLeave()) return;
    } else {
      amount = (await this.b.numpad.input(0, max)) ?? 0;
      this.ui.primitives.endTalk();
    }
    const n = amount;
    this.takeMaterials(n);
    if (!this.workbench) sea.seaPanel();
    const add = 5 * n;
    if (k === 0) S.durability = Math.min(S.maxDurability, S.durability + add);
    else if (k === 1) S.turn = Math.min(T.turn, S.turn + add);
    else if (k === 2) S.propulsion = Math.min(T.propulsion, S.propulsion + add);
    if (this.workbench) {
      sea.fleetDurability(sea.fleet);
      sea.seaPanel();
    }
  }

  // 依船位顺序从「在」的船扣资材
  takeMaterials(n: number): void {
    const m = this.m;
    let rem = n;
    for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
      if (!this.present(i)) continue;
      const cs = m.crewSlot(i);
      const old = cs.material;
      cs.material = old - Math.min(old, rem);
      rem = rem + cs.material - old;
      if (!rem) break;
    }
  }

  // ================= 34734 搜索 =================
  async search(): Promise<void> {
    const g = this.m.globals;
    if (g.discoveryId !== null) {
      const d = this.disc();
      if ((d.flags & DiscoveryFlag.STATE_MASK) === (DiscoveryFlag.KNOWN | DiscoveryFlag.FOUND)) {
        await this.treasure(d);
        d.flags |= DiscoveryFlag.REPORTED;
        return;
      }
    }
    await this.water();
  }

  // 0x1af (道具名); 随身物第一格「值 − 道具 = 0xF6」时放进该道具 (原版的条件)
  async treasure(d: DiscoveryView): Promise<void> {
    const m = this.m;
    const it = d.item;
    await this.talk(0x1af, m.item(it).name);
    for (let i = 0; i < GameConst.INV_SLOTS; i++) {
      if (m.inventory(i) === it - 10) {
        m.setInventory(i, it);
        break;
      }
    }
  }

  // 补水
  async water(): Promise<void> {
    if (!this.flag && !(await this.ask(0x1a8))) return;
    if (!this.rt.waterFound) return this.talk(0x1a9);
    if (this.workbench) {
      this.workbench.showWater();
      return;
    }
    await this.ui.workbenches.runLandWater?.(this);
  }

  // A whole barrel costs one cargo slot. Stored supply points are read as signed words.
  private waterRoom(maxCargo: number, usedCargo: number, water: number): number {
    return Math.max(0, Math.min(maxCargo - usedCargo, Math.floor((0x7fff - water) / 10)));
  }

  // 现代羊皮纸多船一体化上陆补水工作台（单窗批量调配各船水量、按粮补水/全补满）
  waterOptions() {
    const m = this.m;
    const art = this.c.art;
    const ships = [];
    for (const slot of this.b.fleetSlots()) {
      const slotView = heroShipSlot(m, slot);
      const cs = m.crewSlot(slot);
      const ship = m.ship(slotView.ship);
      const usedCargo = this.b.cargoUsed(slot);
      const maxCargo = ship.maxCargo;
      const free = this.waterRoom(maxCargo, usedCargo, cs.water);
      ships.push({
        slot,
        name: cleanText(ship.name),
        captain: cleanText(m.person(cs.captain).givenName),
        shipImgUrl: art?.shipUrl?.(ship.typeId) ?? null,
        crew: Math.max(0, slotView.crew),
        waterRaw: Math.max(0, cs.water),
        foodRaw: Math.max(0, cs.food),
        usedCargo,
        maxCargo,
        free,
      });
    }
    const greetMsg = this.b.captureMessage(MessageId.FreshwaterDiscovered).trim() || undefined;
    const fullMsg = this.b.captureMessage(MessageId.CargoCapacityReached).trim() || undefined;
    return { ships, greetMsg, fullMsg, waterRation: m.party.waterRation, foodRation: m.party.foodRation };
  }

  applyWater(adds: Iterable<[number, number]>): void {
    const m = this.m;
    for (const [slot, add] of adds) {
      if (!Number.isInteger(slot) || slot < 0 || slot >= GameConst.FLEET_SHIPS || !this.present(slot)
        || !Number.isFinite(add) || add < 1) continue;
      const cs = m.crewSlot(slot);
      const ship = m.ship(heroShipSlot(m, slot).ship);
      const room = this.waterRoom(ship.maxCargo, this.b.cargoUsed(slot), cs.water);
      cs.water += Math.min(room, Math.trunc(add)) * 10;
    }
    this.sea.seaPanel();
  }
}
