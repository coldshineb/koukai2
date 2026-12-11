// scenes/battle/rules.ts — NavalBattle: 停战 / 撤退、场上状态与结束判定
// 这组方法由 battle.ts 的 mixinMethods 挂到 NavalBattle.prototype 上； 方法里的 this 即 NavalBattle（ThisType）。
import type { NavalBattle } from "../battle.ts";
import { MessageId } from "../../text/message_ids.ts";
import { StorySession, ENV_COMMON, ENV_HERO } from "../../game/story/session.ts";
import { FleetFlag, ShipSlotFlag, PersonFace } from "../../model/flags.ts";
import { fleetByRef, heroShipSlot, personByRef, shipSlotByRef, inventoryItems } from "../../model/world_helpers.ts";
import { getWorkState } from "../../model/story/business.ts";
import { BattleEndReason } from "./types.ts";
import { ShipOrder, BattleCell, BATTLE_WIDTH, BATTLE_HEIGHT } from "../../model/battle_state.ts";

export const rulesMethods = {
  // 停船
  async cmdStop(): Promise<number> {
    this.msgArea(); this.c.message!(MessageId.BattleConfirmWait);
    const r = await this.confirm();
    this.msgArea();
    return r ? 1 : 0;
  },

  // 撤离
  async cmdRetreat(): Promise<number> {
    this.msgArea(); this.c.message!(MessageId.BattleConfirmRetreat);
    const r = await this.confirm();
    this.msgArea();
    if (!r) return 0;
    this.leaveField(this.activeShipId);
    return 1;
  },

  // 是否
  async confirm(): Promise<number> {
    const bar = this.msgBarOn;
    this.msgBarOn = false;
    const v = await this.c.menu!.yesNo();
    this.msgBarOn = bar;
    return v;
  },

  leaveField(B: number): void {
    this.erase(B);
    this.untarget(B);
    this.combat.ship(B).orders |= ShipOrder.OUT;
  },

  untarget(B: number): void {
    let E = this.enemySide(B);
    for (let k = 0; k < 2; k++, E += 2)
      for (let ship = this.combat.fleet(E).flagshipId; ship; ship = this.combat.ship(ship).nextShipId)
        if ((this.combat.ship(ship).orders & ShipOrder.HAS_TARGET) && this.combat.ship(ship).targetId === B) { this.combat.ship(ship).targetId = 0; this.combat.ship(ship).orders &= ~ShipOrder.HAS_TARGET; }
  },

  // 擦掉一艘船 (清掉图上的船位标记)
  erase(B: number): void {
    const [x, y] = this.pos(B);
    this.combat.terrain[this.mapAt(x, y)] &= BattleCell.TILE_MASK;
  },

  // 菜单的不可选项
  enable(): void {
    let dis = 0;
    const idx = this.combat.routeStep, p = this.combat.routeCells[idx], x = p % BATTLE_WIDTH, y = Math.trunc(p / BATTLE_WIDTH), dir = this.combat.routeDirections[idx];
    const cur = this.activeShipId;
    let E = this.enemySide(cur), n = 0;
    for (let k = 0; k < 2; k++, E += 2) {
      for (let ship = this.combat.fleet(E).flagshipId; ship; ship = this.combat.ship(ship).nextShipId) {
        if (!this.alive(ship) || (this.combat.ship(ship).orders & ShipOrder.OUT)) continue;
        const [ex, ey] = this.pos(ship);
        if (this.inRange(cur, x, y, ex, ey, dir) || this.dist(x, y, ex, ey) === 1) n++;
      }
    }
    if (!n) dis |= 2;
    let alive = 0, vis = 0;
    for (let ship = this.combat.ship(cur).nextShipId; ship; ship = this.combat.ship(ship).nextShipId) {
      if (!this.alive(ship) || (this.combat.ship(ship).orders & ShipOrder.OUT)) continue;
      const [x, yy] = this.pos(ship);
      if (this.inView(x, yy)) vis++;
      alive++;
    }
    if (!alive) dis |= 8;
    if (!vis) dis |= 0x10;
    if (!inventoryItems(this.m).length) dis |= 0x40;
    if (!this.edgeSea(x, y)) dis |= 0x80;
    this.c.menu!.disabled = dis;
  },

  enemySide(B: number): number { return 2 - (this.side(B) & 1); },

  alive(B: number): boolean {
    const S = shipSlotByRef(this.m, this.combat.ship(B).slotRef);
    return S.crew !== 0 && S.durability !== 0 && !(this.combat.ship(B).orders & ShipOrder.OUT);
  },

  inRange(B: number, x: number, y: number, tx: number, ty: number, dir: number): number {
    return this.combat.ship(B).ammo ? this.arc(x, y, this.combat.ship(B).range, tx, ty, dir) : 0;
  },

  // 射界
  arc(x: number, y: number, range: number, tx: number, ty: number, dir: number): 0 | 1 {
    const ay = (x % 2) + y * 2, by = (tx % 2) + ty * 2;
    const dx = tx > x ? tx - x : x - tx;
    const dy = by > ay ? by - ay : ay - by;
    const d = dy < dx ? dx : (((dy + dx) - ((dy + dx) < 0 ? -1 : 0)) >> 1);
    if (d > range || d === 1) return 0;
    switch (dir % 3) {
      case 0: return dy <= dx ? 1 : 0;
      case 1: if (dy < dx) return 0; if (x >= tx && by <= ay) return 1; if (tx < x || by < ay) return 0; return 1;
      case 2: if (dy < dx) return 0; if (x >= tx && by >= ay) return 1; if (tx < x || by > ay) return 0; return 1;
    }
    return 0;
  },

  // 六角格距离
  dist(x: number, y: number, tx: number, ty: number): number {
    const ay = (x % 2) + y * 2, by = (tx % 2) + ty * 2;
    const dx = tx > x ? tx - x : x - tx;
    const dy = ay >= by ? ay - by : by - ay;
    let a = dy < dx ? dx : dy;
    a += dx;
    return (a - (a < 0 ? -1 : 0)) >> 1;
  },

  edgeSea(x: number, y: number): 0 | 1 {
    if (x && y && x !== BATTLE_WIDTH - 1 && y !== BATTLE_HEIGHT - 1) return 0;
    return this.combat.terrain[this.mapAt(x, y)] & BattleCell.BLOCKED ? 0 : 1;
  },

  // 结束判定
  endCheck(): 0 | 1 {
    if (this.endReason) return 0;
    let E = 1;
    if (this.alive(this.combat.fleet(E).flagshipId)) {
      E = 2;
      if (this.alive(this.combat.fleet(E).flagshipId)) return 1;
      this.endReason = this.combat.fleet(E).fleetRef === this.heroFleet ? BattleEndReason.PlayerDefeated : BattleEndReason.EnemyDefeated;
    } else this.endReason = this.combat.fleet(E).fleetRef === this.heroFleet ? BattleEndReason.PlayerDefeated : BattleEndReason.EnemyDefeated;
    if (this.combat.ship(this.combat.fleet(E).flagshipId).orders & ShipOrder.OUT) this.endReason = this.endReason - 2;
    return 0;
  },

  // 战后处理
  async after(totalDurability: number, other: number): Promise<void> {
    const m = this.m, ws = getWorkState(m), b = this.sea.b;
    let E = 1, k = 0;
    for (; k < 4; k++, E++) if (this.combat.fleet(E).fleetRef === this.heroFleet) break;
    if (k < 4) for (let B = this.combat.fleet(E).flagshipId; B; B = this.combat.ship(B).nextShipId) m.crewSlot(this.heroSlotIndex(B)).ammo = this.combat.ship(B).ammo;
    const r = this.endReason;
    if (r !== 5 && r !== 7) {
      for (let i = 0; i < 10; i++) {
        const M = m.crewSlot(i);
        if (M.captain >= 120) continue;
        if ((heroShipSlot(m, i).flags & ShipSlotFlag.STATE_MASK) !== ShipSlotFlag.ACTIVE) { b.removeShip(i); continue; }
        if (!(r & 1)) this.gainExp(m.person(M.captain).ref, Math.trunc(totalDurability / 5));
      }
    }
    await this.result(other);
    if (this.c.palette!.ending) return;                                 // 主角战败
    await this.repute();
    const f = m.person(other).fleet;
    for (let k = 0; k < 4; k++) {
      const E = k + 1, B = this.combat.fleet(E).flagshipId;
      this.combat.activeShipId = B;
      if (!B) continue;
      const F = fleetByRef(m, this.combat.fleet(E).fleetRef);
      this.sea.ai.strength(F.ref);
      if (F.ref === this.heroFleet) continue;
      const S = shipSlotByRef(m, this.combat.ship(B).slotRef);
      if ((S.flags & ShipSlotFlag.STATE_MASK) === ShipSlotFlag.ACTIVE && (personByRef(m, this.combat.ship(B).captainRef).face & PersonFace.ACTIVE) && S.crew && S.durability && this.endReason !== 6) continue;
      this.dissolve(F.admiral!);
    }
    if (this.c.prefs?.fixPirateChase && f < 70 && (r === 1 || r === 2 || r === 3 || r === 9)) {
      const enemyFl = fleetByRef(m, m.fleet(f).ref);
      if ((enemyFl.flags & FleetFlag.AT_SEA) && !(enemyFl.flags & FleetFlag.SCENARIO)) {
        if (r === 2 || r === 3 || r === 9 || enemyFl.target === m.globals.hero) {
          this.sea.ai.sendFleetHome?.(enemyFl);
        }
        this.sea.ai.grantEscapeGrace?.(enemyFl, r === 1 ? 36 : 72, r === 1 ? 12 : 18);
      }
    }
    if (!this.c.noEvents) {
      const sc = (this.c.events ??= new StorySession(this.c));
      sc.scene = this.sea;
      if (await sc.check(ENV_COMMON, 0xa2, ws.commonBattleTarget)) await sc.run(ENV_COMMON);
      if (await sc.check(ENV_HERO, 0xa2, ws.heroBattleTarget)) await sc.run(ENV_HERO);
    }
    if (ws.commonEvent || ws.heroEvent) return;
    const r2 = this.endReason;
    if (r2 !== 2 && r2 !== 4 && r2 !== 6) return;
    const s1 = r2 !== 2, h = f % 10;
    await this.talkWin(1, m.person(other));                             // 剧本窗口 1 + 对方头像
    this.c.message!(Math.floor(f / 10) === 6 ? (s1 ? 0x33e : 0x342) : h && h < 5 ? (s1 ? 0x340 : 0x344) : (s1 ? 0x33f : 0x343));
    await this.c.menu!.waitPrompt();
    await this.closeAllWin();
  },
} satisfies ThisType<NavalBattle>;

export type RulesMethods = typeof rulesMethods;
