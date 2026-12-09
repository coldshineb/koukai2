// scenes/land.ts — 上陆探索 (MAIN.EXE 2e09 段: 34d54 上陆、34ccc 发现物、3453b 修理、34734 搜索) — docs/RE_NOTES.md 第 36 节
// 由 SeaScene.landExplore() 创建 (34ec7 选好位置之后, 或 seaFlags2 & LANDED_MASK 时直接调用)。
// 原版运行期变量 (不在存盘内): [b8de] = sea.landFlag (34ec7 设置, 地图格 0x59 时 0)、[b8e0] 补水可行、[bc18] 雇用的向导 → ctx.landRT
import type { GameContext } from "../core/context.ts";
import type { GameState } from "../game/state.ts";
import { DiscoveryFlag, GameConst, MenuId, SeaFlag2, ShipSlotFlag } from "../model/flags.ts";
import type { DiscoveryView, ShipSlotView, ShipTypeView, WorldModel } from "../model/schema_views.ts";
import { heroShipSlot } from "../model/world_helpers.ts";
import { getUI } from "../ui/dos/legacy_presenter.ts";
import { ListSelect } from "../ui/dos/listsel.ts";
import type { PrintfArg } from "../ui/dos/printf.ts";
import type { IGameUI } from "../ui/dos/protocol.ts";
import { decodeCleanCstr, toSimp } from "../ui/text_util.ts";
import type { Buildings } from "./buildings.ts";
import type { SeaScene } from "./sea.ts";

const ldS16 = (v: number): number => (v << 16) >> 16;
const ldUmin = (a: number, b: number): number => ((a & 0xffff) > (b & 0xffff) ? b & 0xffff : a & 0xffff);   // seg0:4d7c (无号)

export interface LandWorkbench {
  report(text: string): void;
  play<T>(fn: () => Promise<T>): Promise<T>;
  confirm(text: string): Promise<boolean>;
  repairAmount(text: string, max: number): Promise<number | null>;
  showWater(): void;
}

export interface LandRT {
  b8e0: number;
  bc18: number;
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
    this.rt = (this.c.landRT ??= { b8e0: 0, bc18: 0 });
    this.visitId = sea.landVisitId;
    this.workbench = null;
  }

  get m(): WorldModel { return this.c.state.model; }
  get ui(): IGameUI { return getUI(this.c); }
  get flag(): number { return this.sea.landFlag; }                              // DOS [b8de] starts at 1 (ordinary coast)
  disc(): DiscoveryView { return this.m.discovery(this.m.globals.discoveryId); }       // seg0:5cce
  present(i: number): boolean { return (heroShipSlot(this.m, i).flags & ShipSlotFlag.STATE_MASK) === ShipSlotFlag.ACTIVE; }

  // 909b + 消息 + 490b + 796d
  async talk(n: number, ...a: PrintfArg[]): Promise<void> {
    this.b.crewSpeaks();
    this.c.message!(n, ...a);
    await this.finishTalk();
  }

  async finishTalk(): Promise<void> {
    const { menu, win } = this.c;
    try {
      const text = this.ui.primitives.getDialogText();
      if (this.workbench && text) this.workbench.report(text);
      else if (this.workbench) await this.workbench.play(() => menu!.waitPrompt());
      else await menu!.waitPrompt();
    } finally {
      await win!.close();
    }
  }

  // 909b + 消息 + 0fea:47fc + 796d
  async ask(n: number, ...a: PrintfArg[]): Promise<boolean> {
    const { menu, win } = this.c;
    this.b.crewSpeaks();
    this.c.message!(n, ...a);
    const text = this.ui.primitives.getDialogText();
    if (this.workbench && text) {
      await win!.close();
      return !this.mustLeave() && await this.workbench.confirm(text) && !this.mustLeave();
    }
    try {
      const r = this.workbench ? await this.workbench.play(() => menu!.yesNo()) : await menu!.yesNo();
      return !!r && (!this.workbench || !this.mustLeave());
    } finally {
      await win!.close();
    }
  }

  // ================= 34d54 上陆 =================
  async run(): Promise<void> {
    const m = this.m;
    const g = m.globals;
    const { menu, message, win, sys } = this.c;
    const has = (): boolean => g.discoveryId !== GameConst.EMPTY_SLOT && !(this.disc().flags & DiscoveryFlag.FOUND);
    const landed = g.seaFlags2 & SeaFlag2.LANDED_MASK;
    if (!landed) {
      this.b.crewSpeaks();
      if (has()) message!(0x1b7);
      message!(0x1b8);
      const ok = await menu!.yesNo();
      await win!.close();
      if (!ok) {
        g.discoveryId = GameConst.EMPTY_SLOT;
        return;
      }
    } else {
      // Native and remake saves encode coast / desert / village as 08 / 10 / 18.
      // Both fresh and reused scenes must use the saved site, not the last visit.
      this.sea.landFlag = landed === 0x10 ? 0 : 1;
    }
    const r = sys.rng.random(100);                                      // 4dc4
    this.rt.b8e0 = ((m.heroPerson().getStats(7) * this.flag) & 0xffff) > r ? 1 : 0;
    await this.ui.workbenches.runLandHub(this, has, async () => {});
  }

  // 340c0 离开: 0x1a1 是 → 0 (离开), 否 → 1
  async leave(): Promise<0 | 1> { return (await this.ask(0x1a1)) ? 0 : 1; }

  stay(discovery: boolean): void {
    const g = this.m.globals;
    g.seaFlags2 = (g.seaFlags2 & ~(0x80 | SeaFlag2.LANDED_MASK)) | (discovery ? 0x38 : this.flag ? 0x28 : 0x30);
  }

  landTitle(): string {
    const raw = this.c.menuItems?.(29)?.[3];
    return (raw && this.c.codec ? decodeCleanCstr(this.c.codec, raw).replace(/\s+/g, "") : "") || "登陆";
  }

  menuLabels(discovery: boolean): string[] {
    const fb = discovery
      ? ["探索", "宴请住民", "粮食掠夺", "出航", "休息"]
      : ["出航", "紧急修理", "探索", "休息"];
    const raw = this.c.menuItems?.(discovery ? MenuId.DISCOVERY_ACT : MenuId.LAND_ACT);
    return fb.map((def, i) => {
      const s = raw?.[i] && this.c.codec ? decodeCleanCstr(this.c.codec, raw[i]).replace(/\s+/g, "") : "";
      return s || def;
    });
  }

  msg(id: number): string {
    return this.c.messageText ? this.c.messageText(id) : "";
  }

  overview() {
    const m = this.m;
    const id = m.globals.discoveryId;
    const d = id === GameConst.EMPTY_SLOT ? null : this.disc();
    const discovered = !!(d && (d.flags & (DiscoveryFlag.KNOWN | DiscoveryFlag.FOUND)));
    const name = discovered && this.c.codec ? decodeCleanCstr(this.c.codec, ListSelect.colonyRec(this.c as never, id)) : "";
    const terrain = (d && !(d.flags & DiscoveryFlag.FOUND)) ? "村落" : this.flag ? "海岸" : "沙漠岸边";
    const displayName = name || terrain;
    const state = {
      name: displayName,
      location: displayName,
      discovered,
      discovery: d ? (discovered ? "已发现" : "尚未发现") : "",
      discoveryDetails: discovered && id !== GameConst.EMPTY_SLOT && this.b?.discoveryDetails ? this.b.discoveryDetails(id) : null,
      guides: ldS16(this.rt.bc18),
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
        if (n === GameConst.EMPTY_SLOT) continue;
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
    const roleLabel = (roles && p.role < roles.length && this.c.codec ? decodeCleanCstr(this.c.codec, roles[p.role]) : "") || "船员";
    return {
      personId: who,
      name: (this.c.codec ? decodeCleanCstr(this.c.codec, p.givenNameBytes) : "") || "副官",
      roleLabel,
    };
  }

  explorationInterrupted(): boolean {
    return this.visitId !== this.sea.landVisitId || Boolean(this.c.palette!.ending) || this.sea.timeAbort() || this.m.globals.port !== GameConst.EMPTY_SLOT;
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

  // ================= 34ccc 发现物 =================
  initDiscovery(): void {
    this.sea.locationBits();                                            // 1fd9:333a
    this.rt.bc18 = 0;
  }

  async discovery(): Promise<void> {
    const g = this.m.globals;
    const { menu } = this.c;
    let si = 1;
    this.initDiscovery();
    const items = this.c.menuItems!(MenuId.DISCOVERY_ACT).slice(0, 5);
    g.seaFlags2 &= ~SeaFlag2.LANDED_MASK;
    while (si) {
      const sel = await menu!.listMenu(0x40, 0xf0, items, 0);
      if (sel === 0) await this.investigate();                          // 34966
      else if (sel === 1) await this.guides();                          // 34aa5
      else if (sel === 2) await this.hunt();                            // 34b74
      else if (sel === 3) si = await this.leave();                      // 340c0
      else if (sel === 4) {
        this.stay(true);
        si = 0;
      }
    }
    await this.c.palette!.fadeToTarget();                                // 99e8
  }

  // 348b4: 有一艘「在」的船船员配置 food ≠ 0
  anyFood(): 0 | 1 {
    const m = this.m;
    for (let i = 0; i < GameConst.FLEET_SHIPS; i++) if (this.present(i) && m.crewSlot(i).food) return 1;
    return 0;
  }

  // 34a5e / 34bd1: (100 − min(主角 +21 / 2 × +25 / 25 + +21 / 2, 100)) >> 1
  attackPct(): number {
    const hero = this.m.heroPerson();
    const a = hero.getStats(5) >> 1;
    const v = ldUmin((Math.trunc(ldS16((a * hero.battleLevel) & 0xffff) / 25) + a) & 0xffff, 100);
    return ((100 - v) & 0xffff) >> 1;
  }

  // 348ff: 各「在」的船 水手 += (水手 × p 的低 16 比特) / −100; show 时在目前的窗口印 0x1ab (损失合计)
  crewLoss(p: number, show: number): void {
    const m = this.m;
    let sum = 0;
    for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
      if (!this.present(i)) continue;
      const S = heroShipSlot(m, i);
      const q = ldS16(Math.imul(p, ldS16(S.crew)) & 0xffff);
      sum = (sum + Math.trunc(q / 100)) & 0xffff;
      S.crew = (S.crew + Math.trunc(q / -100)) & 0xffff;
    }
    if (show) this.c.message!(0x1ab, ldS16(sum));
  }

  // 34966 调查
  async investigate(): Promise<void> {
    const hero = this.m.heroPerson();
    const d = this.disc();
    if (!this.anyFood()) return this.talk(0x1ac);
    if (d.flags & DiscoveryFlag.KNOWN) return this.talk(0x1b0);
    const v = (Math.trunc((7 * hero.getStats(3)) / 20) + Math.trunc((3 * hero.getStats(7)) / 20) + this.rt.bc18) & 0xff;
    if (v <= d.importance) return this.talk(0x1ad);
    if (this.workbench) return this.workbench.play(() => this.revealDiscovery(d));
    await this.revealDiscovery(d);
  }

  async revealDiscovery(d: DiscoveryView): Promise<void> {
    const { message, menu, win, graph } = this.c;
    const type = d.flags & DiscoveryFlag.KIND_MASK;
    const eventArtUrl = !type ? this.ui.primitives.resolveEventArtUrl("GRAPH.DAT", 0x40) : null;
    if (!type) {                                                        // 2103 + 5b5d(GRAPH #0x40, 0xa0, 0x10) + 9768(0c18) / 9804(3c), 不放键
      this.sea.clearCache();
      if (!eventArtUrl) graph!.draw(0x40, 0xa0, 0x10);
      this.c.sfx?.voice(0x0c18);
      this.c.sfx?.note(0x3c);
    }
    this.b.crewSpeaks();
    const cat = this.b.BG.discCats[type];                               // DS:0952[种类]
    if (type === 1 || type === 5) {
      message!(0x1ae, cat);
      this.crewLoss(this.attackPct(), 1);
    } else {
      message!(0x1af, cat);
    }
    if (eventArtUrl) this.ui.primitives.setDialogEventArtUrl(eventArtUrl);
    d.flags |= DiscoveryFlag.KNOWN;
    try {
      if (this.workbench && this.mustLeave()) return;
      this.workbench?.report(this.ui.primitives.getDialogText());
      await menu!.waitPrompt();
    } finally {
      await win!.close();
    }
    if (!this.workbench || !this.mustLeave()) await this.b.discInfo(this.m.globals.discoveryId); // 347a0
  }

  // 34aa5 雇用向导
  async guides(): Promise<void> {
    const m = this.m;
    const sea = this.sea;
    if (!(await this.ask(0x1b1))) return;
    let found = -1;
    for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
      if (this.present(i) && ldS16(m.crewSlot(i).food) >= 20) {
        found = i;
        break;
      }
    }
    if (found >= 0) {
      const cs = m.crewSlot(found);
      cs.food -= 20;
      sea.seaPanel();                                                   // 8067
      this.rt.bc18 = (this.rt.bc18 + 5) & 0xffff;
      await this.talk(0x1b2, ldS16(this.rt.bc18));
    } else {
      await this.talk(0x1b3);
    }
  }

  // 34b74 狩猎
  async hunt(): Promise<void> {
    const hero = this.m.heroPerson();
    const { message, win, sys } = this.c;
    if (!(await this.ask(0x1b4))) return;
    const si = ((sys.rng.random(5) + 2) * 10) & 0xffff;
    this.b.crewSpeaks();
    message!(0x1b5, si);
    if (sys.rng.random(4) === 0) {
      message!(0x1b6);
      this.crewLoss(this.attackPct(), 1);
    }
    if (this.workbench && this.mustLeave()) await win!.close();
    else await this.finishTalk();
    const s6 = hero.getStats(6);
    const s7 = hero.getStats(7);
    hero.setStats(6, s6 - ldUmin(2, (s6 - 50) & 0xffff));               // +22 < 50 时也减 2 (原版)
    hero.setStats(7, s7 - ldUmin(2, s7));
    this.rt.bc18 = 0;
    if (!this.workbench || !this.mustLeave()) await this.giveFood(si);  // 34b42
    this.sea.seaPanel();                                                // 8067
  }

  // 34b42: 未装载货物 [粮食 0x81] × n → 0fea:e788 舰队表 + 0fea:fe57 分配
  async giveFood(n: number): Promise<void> {
    const goods = new Uint8Array(9).fill(0xff);
    const amt = new Uint16Array(9);
    goods[0] = 0x81;
    amt[0] = n & 0xffff;
    this.b.fleetTable();
    if (this.workbench && !this.c.codec) await this.workbench.play(() => this.b.distribute(goods, amt));
    else await this.b.distribute(goods, amt);
  }

  // ================= 3453b 修理 =================
  async repair(): Promise<void> {
    const m = this.m;
    const sea = this.sea;
    for (;;) {
      const r = await this.b.listSel().select(0x8a, this.b.fleetShips());   // 340e5: 0fea:2dea + 清单 0x8a
      if (r < 0) break;
      const slot = this.c.persons![r] & 0xff;
      const S = heroShipSlot(m, slot);
      await this.ui.workbenches.runLandRepair(this, slot, S, async () => {});
    }
    sea.fleetDurability(sea.fleet);                                     // 0fea:83f9
  }

  shipTypeOf(S: ShipSlotView): ShipTypeView {
    const m = this.m;
    return m.shipType(m.ship(S.ship).type);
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
      return { slot, name: decodeCleanCstr(this.c.codec, this.m.ship(S.ship).nameBytes), rows: this.repairRows(S) };
    });
  }

  // 340f5 现代羊皮纸上陆修理弹窗
  async repairWide(
    slot: number,
    S: ShipSlotView,
    pickRow: (shipName: string, rows: LandRepairRow[]) => Promise<number | null | undefined>,
  ): Promise<void> {
    const m = this.m;
    for (;;) {
      const rows = this.repairRows(S);
      if (rows.every(({ cur, max }) => cur >= max)) {
        await this.talk(0x1a2);
        return;
      }
      const shipName = toSimp(decodeCleanCstr(this.c.codec, m.ship(S.ship).nameBytes));
      const sel = await pickRow(shipName, rows);
      if (sel == null || sel < 0) break;
      await this.repairDo(slot, sel);
    }
  }

  // 343a6: 以资材修理 (每 1 单位 +5)
  async repairDo(slot: number, sel: number): Promise<void> {
    const m = this.m;
    const sea = this.sea;
    const k = sel & 0xff;
    let total = 0;
    for (let i = 0; i < GameConst.FLEET_SHIPS; i++) if (this.present(i)) total = (total + m.crewSlot(i).material) & 0xffff;
    if (!total) return this.talk(0x1a3);
    const S = heroShipSlot(m, slot);
    const T = this.shipTypeOf(S);
    const d = [S.maxDurability - S.durability, T.turn - S.turn, T.propulsion - S.propulsion];
    if (!d[k]) return this.talk(0x1a4);
    const max = ldUmin(total, Math.trunc(ldS16(d[k] + 4) / 5));
    const { win } = this.c;
    this.b.crewSpeaks();
    this.c.message!(0x1a5, ldS16(max));
    let amount: number;
    if (this.workbench) {
      const text = this.ui.primitives.getDialogText();
      await win!.close();
      if (this.mustLeave()) return;
      amount = (await this.workbench.repairAmount(text, max)) ?? 0;
      if (!amount || this.mustLeave()) return;
    } else {
      amount = (await this.b.numpad.input(0, ldS16(max))) ?? 0;                // 592a
      await win!.close();
    }
    const n = amount & 0xffff;
    this.takeMaterials(n);                                              // 3434d
    if (!this.workbench) sea.seaPanel();                                // 8067
    const add = Math.imul(5, n) & 0xffff;
    if (k === 0) S.durability = ldUmin(S.maxDurability, S.durability + add);
    else if (k === 1) S.turn = ldUmin(T.turn, S.turn + add);
    else if (k === 2) S.propulsion = ldUmin(T.propulsion, S.propulsion + add);
    if (this.workbench) {
      sea.fleetDurability(sea.fleet);
      sea.seaPanel();
    }
  }

  // 3434d: 依船位顺序从「在」的船扣资材
  takeMaterials(n: number): void {
    const m = this.m;
    let rem = n & 0xffff;
    for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
      if (!this.present(i)) continue;
      const cs = m.crewSlot(i);
      const old = cs.material;
      cs.material = old - ldUmin(old, rem);
      rem = (rem + cs.material - old) & 0xffff;
      if (!rem) break;
    }
  }

  // ================= 34734 搜索 =================
  async search(): Promise<void> {
    const g = this.m.globals;
    if (g.discoveryId !== GameConst.EMPTY_SLOT) {
      const d = this.disc();
      if ((d.flags & 0xf0) === 0xa0) {
        await this.treasure(d);
        d.flags |= 0x10;
        return;
      }   // 346d8
    }
    await this.water();                                                 // 3466c
  }

  // 346d8: 0x1af (道具名); 随身物第一格「值 − 道具 = 0xF6」时放进该道具 (原版的条件)
  async treasure(d: DiscoveryView): Promise<void> {
    const m = this.m;
    const it = d.item;
    await this.talk(0x1af, m.item(it).nameBytes);
    for (let i = 0; i < GameConst.INV_SLOTS; i++) {
      if (((m.inventory(i) - it) & 0xff) === 0xf6) {
        m.setInventory(i, it);
        break;
      }
    }
  }

  // 3466c 补水
  async water(): Promise<void> {
    if (!this.flag && !(await this.ask(0x1a8))) return;
    if (!this.rt.b8e0) return this.talk(0x1a9);
    if (this.workbench) {
      this.workbench.showWater();
      return;
    }
    await this.ui.workbenches.runLandWater(this, async () => {});
  }

  // A whole barrel costs one cargo slot. Stored supply points are read as signed words.
  private waterRoom(maxCargo: number, usedCargo: number, water: number): number {
    return Math.max(0, Math.min(maxCargo - usedCargo, Math.floor((0x7fff - water) / 10)));
  }

  // 现代羊皮纸多船一体化上陆补水工作台（单窗批量调配各船水量、按粮补水/全补满）
  waterOptions() {
    const m = this.m;
    const codec = this.c.codec;
    const art = this.c.art;
    const nShips = this.b.fleetShips();
    const ships = [];
    for (let i = 0; i < nShips; i++) {
      const slot = this.c.persons![i] & 0xff;
      const slotView = heroShipSlot(m, slot);
      const cs = m.crewSlot(slot);
      const ship = m.ship(slotView.ship);
      const usedCargo = this.b.cargoUsed(slot);
      const maxCargo = ldS16(ship.maxCargo);
      const free = this.waterRoom(maxCargo, usedCargo, cs.water);
      ships.push({
        slot,
        name: toSimp(decodeCleanCstr(codec, ship.nameBytes)),
        captain: toSimp(decodeCleanCstr(codec, m.person(cs.captain).givenNameBytes)),
        shipImgUrl: art?.shipUrl?.(ship.type) ?? null,
        crew: Math.max(0, ldS16(slotView.crew)),
        waterRaw: Math.max(0, ldS16(cs.water)),
        foodRaw: Math.max(0, ldS16(cs.food)),
        usedCargo,
        maxCargo,
        free,
      });
    }
    const greetMsg = toSimp(this.b.captureMessage(0x1aa).trim()) || undefined;
    const fullMsg = toSimp(this.b.captureMessage(0x1a6).trim()) || undefined;
    return { ships, greetMsg, fullMsg };
  }

  applyWater(adds: Iterable<[number, number]>): void {
    const m = this.m;
    for (const [slot, add] of adds) {
      if (!Number.isInteger(slot) || slot < 0 || slot >= GameConst.FLEET_SHIPS || !this.present(slot)
        || !Number.isFinite(add) || add < 1) continue;
      const cs = m.crewSlot(slot);
      const ship = m.ship(heroShipSlot(m, slot).ship);
      const room = this.waterRoom(ldS16(ship.maxCargo), this.b.cargoUsed(slot), cs.water);
      cs.water += Math.min(room, Math.trunc(add)) * 10;
    }
    this.sea.seaPanel();                                                // 8067
  }
}
