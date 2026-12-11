// scenes/battle/rules.ts — NavalBattle: 停战 / 撤退、场上状态与结束判定
// 这组方法由 battle.ts 的 mixinMethods 挂到 NavalBattle.prototype 上； 方法里的 this 即 NavalBattle（ThisType）。
import type { NavalBattle } from "../battle.ts";
import { MessageId } from "../../text/message_ids.ts";
import { StorySession, ENV_COMMON, ENV_HERO } from "../../game/story/session.ts";
import { FleetFlag } from "../../model/flags.ts";
import { fleetByRef, getWorkState, heroShipSlot, personByRef, shipSlotByRef } from "../../model/world_helpers.ts";
import { btS16 } from "./util.ts";
import { BattleEndReason } from "./types.ts";

export const rulesMethods = {
             // 0fea:2d1a = 12bba (scenes/duel.ts)

  // b6f2 停船
  async cmdStop(): Promise<number> {
    this.msgArea(); this.c.message!(MessageId.BattleConfirmWait);
    const r = await this.confirm();
    this.msgArea();
    return r ? 1 : 0;
  },

  // b723 撤离
  async cmdRetreat(): Promise<number> {
    this.msgArea(); this.c.message!(MessageId.BattleConfirmRetreat);
    const r = await this.confirm();
    this.msgArea();
    if (!r) return 0;
    this.leaveField(this.activeShipId);                                  // e5fc
    return 1;
  },

  // bca4 是否
  async confirm(): Promise<number> {
    const bar = this.msgBarOn;
    this.msgBarOn = false;
    const v = await this.c.menu!.yesNo();
    this.msgBarOn = bar;
    return v;
  },

  // e5fc
  leaveField(B: number): void {
    this.erase(B);                                                      // c6fa
    this.untarget(B);                                                   // e5b1
    this.combat.ship(B).orders |= 0x40;
  },

  // e5b1
  untarget(B: number): void {
    let E = this.enemySide(B);
    for (let k = 0; k < 2; k++, E += 2)
      for (let bx = this.combat.fleet(E).flagshipId; bx; bx = this.combat.ship(bx).nextShipId)
        if ((this.combat.ship(bx).orders & 0x80) && this.combat.ship(bx).targetId === B) { this.combat.ship(bx).targetId = 0; this.combat.ship(bx).orders &= 0x7f; }
  },

  // c6fa 擦掉一艘船 (清掉图上的船位标记)
  erase(B: number): void {
    const [x, y] = this.pos(B);
    this.combat.terrain[this.mapAt(x, y)] &= 0x1f;
  },

  // b751 菜单的不可选项
  enable(): void {
    let dis = 0;
    const idx = this.combat.routeStep, p = this.combat.routeCells[idx], di = p % 0x34, y = Math.trunc(p / 0x34), dir = this.combat.routeDirections[idx];
    const cur = this.activeShipId;
    let E = this.enemySide(cur), n = 0;
    for (let k = 0; k < 2; k++, E += 2) {
      for (let si = this.combat.fleet(E).flagshipId; si; si = this.combat.ship(si).nextShipId) {
        if (!this.alive(si) || (this.combat.ship(si).orders & 0x40)) continue;
        const [ex, ey] = this.pos(si);
        if (this.inRange(cur, di, y, ex, ey, dir) || this.dist(di, y, ex, ey) === 1) n++;
      }
    }
    if (!n) dis |= 2;
    let alive = 0, vis = 0;
    for (let si = this.combat.ship(cur).nextShipId; si; si = this.combat.ship(si).nextShipId) {
      if (!this.alive(si) || (this.combat.ship(si).orders & 0x40)) continue;
      const [x, yy] = this.pos(si);
      if (this.inView(x, yy)) vis++;
      alive++;
    }
    if (!alive) dis |= 8;
    if (!vis) dis |= 0x10;
    if (!this.sea.commandsObj().itemList()) dis |= 0x40;               // 0fea:32a6
    if (!this.edgeSea(di, y)) dis |= 0x80;                              // 9afb
    this.c.menu!.disabled = dis;
  },

  // d62e
  enemySide(B: number): number { return 2 - (this.side(B) & 1); },

  // d52c
  alive(B: number): boolean {
    const S = shipSlotByRef(this.m, this.combat.ship(B).slotRef);
    return S.crew !== 0 && S.durability !== 0 && !(this.combat.ship(B).orders & 0x40);
  },

  // d931
  inRange(B: number, x: number, y: number, tx: number, ty: number, dir: number): number {
    return this.combat.ship(B).ammo ? this.arc(x, y, this.combat.ship(B).range, tx, ty, dir) : 0;
  },

  // d808 射界
  arc(x: number, y: number, range: number, tx: number, ty: number, dir: number): 0 | 1 {
    const ay = (x % 2) + y * 2, by = (tx % 2) + ty * 2;
    const dx = tx > x ? tx - x : x - tx;
    const dy = by > ay ? by - ay : ay - by;
    const d = dy < dx ? dx : (((dy + dx) - ((dy + dx) < 0 ? -1 : 0)) >> 1);
    if (d > btS16(range) || d === 1) return 0;
    switch (dir % 3) {
      case 0: return dy <= dx ? 1 : 0;
      case 1: if (dy < dx) return 0; if (x >= tx && by <= ay) return 1; if (tx < x || by < ay) return 0; return 1;
      case 2: if (dy < dx) return 0; if (x >= tx && by >= ay) return 1; if (tx < x || by > ay) return 0; return 1;
    }
    return 0;
  },

  // d54a 六角格距离
  dist(x: number, y: number, tx: number, ty: number): number {
    const ay = (x % 2) + y * 2, by = (tx % 2) + ty * 2;
    const dx = tx > x ? tx - x : x - tx;
    const dy = ay >= by ? ay - by : by - ay;
    let a = dy < dx ? dx : dy;
    a += dx;
    return (a - (a < 0 ? -1 : 0)) >> 1;
  },

  // 9afb
  edgeSea(x: number, y: number): 0 | 1 {
    if (x && y && x !== 0x33 && y !== 0x2f) return 0;
    return this.combat.terrain[this.mapAt(x, y)] & 0x80 ? 0 : 1;
  },

  // a35e 结束判定
  endCheck(): 0 | 1 {
    if (this.endReason) return 0;
    let E = 1;
    if (this.alive(this.combat.fleet(E).flagshipId)) {
      E = 2;
      if (this.alive(this.combat.fleet(E).flagshipId)) return 1;
      this.endReason = this.combat.fleet(E).fleetRef === this.heroFleet ? BattleEndReason.PlayerDefeated : BattleEndReason.EnemyDefeated;
    } else this.endReason = this.combat.fleet(E).fleetRef === this.heroFleet ? BattleEndReason.PlayerDefeated : BattleEndReason.EnemyDefeated;
    if (this.combat.ship(this.combat.fleet(E).flagshipId).orders & 0x40) this.endReason = this.endReason - 2;
    return 0;
  },

  // ================= 10bdf 战后处理 =================
  async after(si: number, other: number): Promise<void> {
    const m = this.m, ws = getWorkState(m), b = this.sea.b;
    let E = 1, k = 0;
    for (; k < 4; k++, E++) if (this.combat.fleet(E).fleetRef === this.heroFleet) break;
    if (k < 4) for (let B = this.combat.fleet(E).flagshipId; B; B = this.combat.ship(B).nextShipId) m.crewSlot(this.heroSlotIndex(B)).ammo = this.combat.ship(B).ammo;
    const r = this.endReason;
    if (r !== 5 && r !== 7) {
      for (let i = 0; i < 10; i++) {
        const M = m.crewSlot(i);
        if (M.captain >= 0x78) continue;
        if ((heroShipSlot(m, i).flags & 0x30) !== 0x10) { b.removeShip(i); continue; }
        if (!(r & 1)) this.gainExp(m.person(M.captain).ref, Math.trunc(btS16(si) / 5) & 0xffff);
      }
    }
    await this.result(other);                                           // 10679
    if (this.c.palette!.ending) return;                                 // [03ea] ≠ 0: 主角战败
    await this.repute();                                                // 10984
    const f = m.person(other).fleet;
    for (let k = 0; k < 4; k++) {
      const E = k + 1, B = this.combat.fleet(E).flagshipId;
      this.combat.activeShipId = (B) & 65535;
      if (!B) continue;
      const F = fleetByRef(m, this.combat.fleet(E).fleetRef);
      this.sea.ai.strength(F.ref);                                     // 18299
      if (F.ref === this.heroFleet) continue;
      const S = shipSlotByRef(m, this.combat.ship(B).slotRef);
      if ((S.flags & 0x30) === 0x10 && (personByRef(m, this.combat.ship(B).captainRef).face & 0x20) && S.crew && S.durability && this.endReason !== 6) continue;
      this.dissolve(F.admiral);                                         // ff62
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
      if (await sc.check(ENV_COMMON, 0xa2, ws.commonBattleTarget & 0xff)) await sc.run(ENV_COMMON);
      if (await sc.check(ENV_HERO, 0xa2, ws.heroBattleTarget & 0xff)) await sc.run(ENV_HERO);
    }
    if (ws.commonEvent || ws.heroEvent) return;
    const r2 = this.endReason;
    if (r2 !== 2 && r2 !== 4 && r2 !== 6) return;
    const s1 = r2 !== 2, h = f % 10;
    await this.talkWin(1, m.person(other));                             // 10642(1): 剧本窗口 1 + 对方头像
    this.c.message!(Math.floor(f / 10) === 6 ? (s1 ? 0x33e : 0x342) : h && h < 5 ? (s1 ? 0x340 : 0x344) : (s1 ? 0x33f : 0x343));
    await this.c.menu!.waitPrompt();                                    // 147ab
    await this.closeAllWin();                                           // 2e09:3d2b
  },
} satisfies ThisType<NavalBattle>;

export type RulesMethods = typeof rulesMethods;
