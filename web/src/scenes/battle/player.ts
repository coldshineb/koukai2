// scenes/battle/player.ts — NavalBattle: 玩家回合、指令菜单与选船 / 选格
// 这组方法由 battle.ts 的 mixinMethods 挂到 NavalBattle.prototype 上； 方法里的 this 即 NavalBattle（ThisType）。
import type { NavalBattle } from "../battle.ts";
import { MenuId } from "../../model/flags.ts";
import { MessageId } from "../../text/message_ids.ts";
import { fleetByRef, shipSlotByRef } from "../../model/world_helpers.ts";
import { BATTLE_CELLS } from "../../model/battle_state.ts";
import { nameItems } from "../../data/name_items.ts";
import type { BattleInfoTab, BattleInfoFleet, BattleInfoTarget } from "./types.ts";

export const playerMethods = {

  // ================= b8b1 玩家指令 =================
  async playerTurn(): Promise<number> {
    const menu = this.c.menu!;
    for (;;) {
      this.combat.routeStep = 0;
      const B = this.activeShipId;
      this.combat.routeCells[0] = (this.combat.ship(B).cell) & 65535; this.combat.routeDirections[0] = (this.combat.ship(B).direction) & 255;
      const items = this.c.menuItems!(MenuId.NAVAL_BATTLE_COMMANDS);
      this.enable();                                                    // b751
      const res = await this.ui.workbenches.runBattleTurnMenu(
        this,
        items,
        menu.disabled,
      );
      if (res?.shipPtr) {
        await this.shipOrders(res.shipPtr);
        continue;
      }
      if (res?.inspectShipPtr) {
        const tab: BattleInfoTab = this.isOwnBattleShip(res.inspectShipPtr) ? "ships" : "otherShips";
        await this.openBattleInfo(tab, { shipPtr: res.inspectShipPtr });
        continue;
      }
      if (res.cmd !== 2 && res.cmd !== 6 && this._camOverride) {
        this._camOverride = null;
        this.c.scr.dirty = true;
      }
      const ax = await this.command(res.cmd);                           // DS:8df4 远程函数表
      if (ax) break;
    }
    return this.endCheck();                                             // a35e
  },

  async command(r: number): Promise<number> {
    switch (r) {
      case 0: return this.cmdMove();                                    // ad20
      case 1: return this.attack();                                     // ad38 = ac7d
      case 2: return this.cmdInfo();                                    // b258
      case 3: return this.cmdSignal();                                  // b30f
      case 4: return this.cmdOrders();                                  // b6db
      case 5: return this.cmdStop();                                    // b6f2
      case 6: await this.sea.commandsObj().belongings(); this.ui.stage.syncBattleAfterSubscene(() => this.redraw()); return 0;
      case 7: return this.cmdRetreat();                                 // b723
    }
    return 0;
  },

  // ================= b258 情报 / b30f 信号 / b6db 作战 (RE_NOTES 30.15) =================
  shipName(k: number): string {
    return nameItems(this.c, "shipSlots")[k & 0x0f] ?? "";
  },
   // DS:091c 船链名

  async cmdInfo(): Promise<number> {
    await this.openBattleInfo("fleets", {});
    return 0;
  },

  buildBattleInfoTarget(tab: BattleInfoTab, entry: { shipPtr?: number } = {}): BattleInfoTarget {
    const persons = this.c.persons!;
    const m = this.m;
    const crew = Array.from({ length: this.sea.b.captainPool() }, (_, i) => persons[i] & 0xff);
    const friendlySide = this.combat.playerAttacks ? 0 : 1;
    const fleets: BattleInfoFleet[] = [];
    for (let k = 0; k < 4; k++) {
      const E = k + 1, ref = this.combat.fleet(E).fleetRef;
      if (!ref) continue;
      const own = ref === this.heroFleet;
      const role = own ? "本方" : (k & 1) === friendlySide ? "盟友" : k >= 2 ? "敌方援军" : "敌方";
      const ships: number[] = [];
      for (let B = this.combat.fleet(E).flagshipId; B; B = this.combat.ship(B).nextShipId) if (this.combat.ship(B).slotRef) ships.push(B);
      fleets.push({ ref, admiral: fleetByRef(m, ref).admiral, own, role, ships });
    }

    const currentSide = this.activeFleetId;
    const ownShips: number[] = [];
    for (let B = this.combat.fleet(currentSide).flagshipId; B; B = this.combat.ship(B).nextShipId) {
      if (!(this.combat.ship(B).orders & 0x40) && shipSlotByRef(m, this.combat.ship(B).slotRef).durability > 0) ownShips.push(B);
    }
    const otherShips = Array.from(this.infoOtherShips()).filter(
      B => !(this.combat.ship(B).orders & 0x40) && shipSlotByRef(m, this.combat.ship(B).slotRef).durability > 0,
    );

    let subCount = 0;
    for (let B = this.combat.ship(this.activeShipId).nextShipId; B; B = this.combat.ship(B).nextShipId) if (this.alive(B)) subCount++;
    const disabled = (otherShips.length ? 0 : 0x20) | (subCount ? 0 : 0x40);
    return { battle: this, tabSpec: { tab, ...entry }, data: { crew, fleets, ownShips, otherShips, disabled } };
  },

  isOwnBattleShip(ptr: number): boolean {
    if (!ptr) return false;
    const currentSide = this.activeFleetId;
    for (let B = this.combat.fleet(currentSide).flagshipId; B; B = this.combat.ship(B).nextShipId) {
      if (B === ptr) return true;
    }
    return false;
  },

  async openBattleInfo(tab: BattleInfoTab, entry: { shipPtr?: number } = {}): Promise<void> {
    const menu = this.c.menu!;
    let builtWide = false;
    await menu.waitRelease();
    await this.ui.workbenches.runBattleInfo?.(
      () => {
        builtWide = true;
        return this.buildBattleInfoTarget(tab, entry);
      },
    );
    if (builtWide) await menu.waitRelease();
  },

  *infoOtherShips(): Generator<number, void, unknown> {
    for (let k = 0; k < 4; k++) {
      const E = k + 1;
      if (this.combat.fleet(E).fleetRef === this.heroFleet) continue;
      for (let B = this.combat.fleet(E).flagshipId; B; B = this.combat.ship(B).nextShipId) yield B;
    }
  },

  // b30f 信号: 目前这艘 (旗舰) +0c bit3 / bit2 / bit0 切换 → 结束时抄给本方之后的每艘
  async cmdSignal(): Promise<number> {
    const cur = this.activeShipId;
    await this.ui.workbenches.runBattleSignal?.(this, cur);
    for (let B = this.combat.ship(cur).nextShipId; B; B = this.combat.ship(B).nextShipId) {
      const f = this.combat.ship(cur).orders;
      this.combat.ship(B).orders = ((this.combat.ship(B).orders & 0xf0) | (f & 0x0d) | ((f & 1) << 1)) & 255;
    }
    this.msgArea();
    return 0;
  },

  // b6db 作战: b44a 选本方的船 → b61f, 直到取消
  async cmdOrders(): Promise<number> {
    for (;;) { const B = await this.pickOwn(); if (!B) return 0; await this.shipOrders(B); }
  },

  // b44a: 缓冲 0 → a541 标记 → 0x305 → bb80 选格 → c2ee / c608
  async pickOwn(): Promise<number> {
    this.mvFill(0);
    if (!this.markOwn()) return 0;                                      // a541
    this.msgArea(); this.c.message!(MessageId.BattleSelectShip);
    const B = await this.pickOwnCell();                                 // bb80
    this.msgArea(); this.redraw();
    return B;
  },

  // a541 目前这艘之后、本方窗口内的活船 → bd3f 1、缓冲 |= 0x80
  markOwn(): number {
    let any = 0;
    for (let B = this.combat.ship(this.activeShipId).nextShipId; B; B = this.combat.ship(B).nextShipId) {
      if (!this.alive(B)) continue;
      const [x, y] = this.pos(B);
      if (!this.inView(x, y)) continue;
      this.mark(x, y, 1); this.mv[this.mvAt(this.combat.ship(B).cell)] |= 0x80; any = 1;
    }
    return any;
  },

  // bb80 标记的格上 d52c 的本方船 (目前这艘之后); 取消 → 0
  async pickOwnCell(): Promise<number> {
    this.cellRects();
    for (;;) {
      const c = await this.pickCell();
      if (c === -1) return 0;
      if (!(this.mv[this.mvAt(c)] & 0x80)) continue;
      for (let B = this.combat.ship(this.activeShipId).nextShipId; B; B = this.combat.ship(B).nextShipId) if (this.alive(B) && this.combat.ship(B).cell === c) return B;
    }
  },

  // b61f 一艘船的命令
  async shipOrders(B: number): Promise<void> {
    await this.ui.workbenches.runBattleShipOrders?.(this, B);
    this.msgArea();
  },

  // b5c4 指定对象: 缓冲 0 → a5c2 → 0x306 → bbcd → c2ee / c608
  async pickTargetFor(): Promise<number> {
    this.mvFill(0);
    if (!this.markEnemyVis()) return 0;                                 // a5c2
    this.msgArea(); this.c.message!(MessageId.BattleSelectTarget);
    const T = await this.pickEnemyCell();                               // bbcd
    this.msgArea(); this.redraw();
    return T;
  },

  // a5c2 对方两方、窗口内的活船 → bd3f 2、缓冲 |= 0x80
  markEnemyVis(): number {
    let any = 0, E = this.enemySide(this.activeShipId);
    for (let k = 0; k < 2; k++, E += 2)
      for (let B = this.combat.fleet(E).flagshipId; B; B = this.combat.ship(B).nextShipId) {
        if (!this.alive(B)) continue;
        const [x, y] = this.pos(B);
        if (!this.inView(x, y)) continue;
        this.mark(x, y, 2); this.mv[this.mvAt(this.combat.ship(B).cell)] |= 0x80; any = 1;
      }
    return any;
  },

  // bbcd 标记的格上任何对方的船 (不看死活); 取消 → 0
  async pickEnemyCell(): Promise<number> {
    this.cellRects();
    for (;;) {
      const c = await this.pickCell();
      if (c === -1) return 0;
      if (!(this.mv[this.mvAt(c)] & 0x80)) continue;
      let E = this.enemySide(this.activeShipId);
      for (let k = 0; k < 2; k++, E += 2) for (let B = this.combat.fleet(E).flagshipId; B; B = this.combat.ship(B).nextShipId) if (this.combat.ship(B).cell === c) return B;
    }
  },

  mvAt(p: number): number { return p >= 0 && p < BATTLE_CELLS ? p : -1; },

  mvFill(v: number): void { this.mv.fill(v); },
} satisfies ThisType<NavalBattle>;

export type PlayerMethods = typeof playerMethods;
