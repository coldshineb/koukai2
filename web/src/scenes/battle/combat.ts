// scenes/battle/combat.ts — NavalBattle: 攻击、炮击、登船与单挑
// 这组方法由 battle.ts 的 mixinMethods 挂到 NavalBattle.prototype 上； 方法里的 this 即 NavalBattle（ThisType）。
import type { NavalBattle } from "../battle.ts";
import { MessageId } from "../../text/message_ids.ts";
import type { PersonView } from "../../model/schema_views.ts";
import { duelInBattle } from "../duel.ts";
import { isFortressCoreProtected } from "../../domain/gaiden_fortress.ts";
import { personByRef, shipSlotByRef } from "../../model/world_helpers.ts";
import { BattleCell, MoveCell } from "../../model/battle_state.ts";
import { SkillFlag } from "../../model/flags.ts";

export const combatMethods = {

  // 攻击
  async attack(): Promise<number> {
    this.mvFill(0);
    this.combat.routeStep = 0;
    const B = this.activeShipId;
    this.combat.routeCells[0] = this.combat.ship(B).cell; this.combat.routeDirections[0] = this.combat.ship(B).direction;
    if (!this.markTargets()) return 0;
    this.msgArea(); this.c.message!(MessageId.BattleSelectEnemy);
    const T = await this.pickTarget();
    if (!T) { this.msgArea(); this.redraw(); return 0; }
    this.msgArea(); this.redraw();
    if (this.mv[this.mvAt(this.combat.ship(T).cell)] & MoveCell.CAN_SHOOT) await this.gunnery(T);
    else if (!(await this.duelOffer(T))) await this.board(T);
    return 1;
  },

  // 选目标
  async pickTarget(): Promise<number> {
    for (;;) {
      const c = await this.pickCell();
      if (c === -1) return 0;
      if (!(this.mv[this.mvAt(c)] & (MoveCell.TARGET | MoveCell.CAN_SHOOT | MoveCell.CAN_BOARD))) continue;
      let E = this.enemySide(this.activeShipId);
      for (let k = 0; k < 2; k++, E += 2) for (let ship = this.combat.fleet(E).flagshipId; ship; ship = this.combat.ship(ship).nextShipId) if (this.alive(ship) && this.combat.ship(ship).cell === c) return ship;
    }
  },

  // 目标是敌方旗舰
  async duelOffer(T: number): Promise<number> {
    if (isFortressCoreProtected(this, T)) return 0;                     // 交给 board 提示炮台仍在，不能用决斗绕过
    const E = this.enemySide(this.activeShipId);
    if (this.combat.fleet(E).flagshipId !== T && this.combat.fleet(E + 2).flagshipId !== T) return 0;
    this.msgArea(); this.c.message!(MessageId.BattleConfirmDuel);
    if (await this.confirm()) {
      this.msgArea();
      const m = this.m, a = this.rnd(m.heroPerson().getStats(7)) + shipSlotByRef(m, this.combat.ship(this.activeShipId).slotRef).crew;
      if (a >= shipSlotByRef(m, this.combat.ship(T).slotRef).crew) { await this.duel(1, T); return 1; }
      this.c.message!(MessageId.BattleBoardingAttack); await this.c.menu!.waitPrompt();
      this.msgArea();
    }
    this.msgArea();
    return 0;
  },

  // 炮击
  async gunnery(T: number): Promise<void> {
    this.damage(T);
    await this.shotAnim(T);
    const S = shipSlotByRef(this.m, this.combat.ship(T).slotRef);
    if (!S.durability) this.sink(T);
    else if (!S.crew) this.unmanned(T);
    else if (this.combat.fleet(this.activeFleetId).fleetRef === this.heroFleet) this.gainExp(this.combat.ship(this.activeShipId).captainRef, 10);
    const B = this.activeShipId;
    this.combat.ship(B).ammo = this.combat.ship(B).ammo - 1;
    this.c.probe?.("e8cc");                                             // 差分测试的快照点 (原版); 游戏中不做任何事
  },

  shipDist(A: number, B: number): number {
    const [x, y] = this.pos(A), [tx, ty] = this.pos(B);
    return this.dist(x, y, tx, ty);
  },

  // 能力 +1c + k
  bestAbil(B: number, k: number): number {
    const m = this.m, P = personByRef(m, this.combat.ship(B).captainRef);
    let v = P.getStats(k);
    if (P.ref === m.heroPerson().ref) for (const role of [3, 5]) {
      const n = this.sea.b.roleMember(role);
      if (n !== null) { const w = m.person(n).getStats(k); if (w > v) v = w; }
    }
    return v;
  },

  // 战斗等级 +25
  bestLevel(B: number): number {
    const m = this.m, P = personByRef(m, this.combat.ship(B).captainRef);
    let v = P.battleLevel;
    if (P.ref === m.heroPerson().ref) for (const role of [3, 5]) {
      const n = this.sea.b.roleMember(role);
      if (n !== null) { const w = m.person(n).battleLevel; if (w > v) v = w; }
    }
    return v;
  },

  // 30 bit2 (炮术)
  gunSkill(B: number): 0 | 1 {
    const m = this.m, P = personByRef(m, this.combat.ship(B).captainRef);
    if (P.skills & SkillFlag.GUNNERY) return 1;
    if (P.ref !== m.heroPerson().ref) return 0;
    for (const role of [3, 5]) { const n = this.sea.b.roleMember(role); if (n !== null && (m.person(n).skills & SkillFlag.GUNNERY)) return 1; }
    return 0;
  },

  // 炮击威力
  power(B: number, d: number): number {
    const m = this.m, S = shipSlotByRef(m, this.combat.ship(B).slotRef), P = personByRef(m, this.combat.ship(B).captainRef);
    const a10 = this.bestAbil(B, 0), lv = this.bestLevel(B);
    const v8 = Math.trunc((this.bestAbil(B, 0) * lv) / 100) + (a10 >> 1);
    const m1 = Math.floor((this.combat.ship(B).morale * S.crew) / 100);
    const guns = Math.min(S.guns >> 1, m1 >>> 1);
    const q = Math.floor(((this.combat.ship(B).hitByDistance[d - 1] ?? 0) * guns) / 10);
    const r = this.gunSkill(B) ? Math.floor((q + 19) / 20) : Math.floor((q + 39) / 40);
    let v = Math.floor(r * v8 / 100);
    v = Math.floor(v * (this.rnd(this.bestAbil(B, 5) >> 1) + 50) / 100);
    v = Math.min(v, this.rnd(P.battleLevel >> 1) + 50);
    return Math.max(v, 1);
  },

  // 损伤
  damage(T: number): void {
    const m = this.m, S = shipSlotByRef(m, this.combat.ship(T).slotRef), cur = this.activeShipId;
    const protectedCore = isFortressCoreProtected(this, T);             // 扣耐久前计数，避免只余一座炮台时保护失效
    const d = this.shipDist(cur, T);
    const dmg = this.power(cur, d);
    let k = 0;
    if (dmg >= 10 || !this.rnd(5)) k = [1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 3, 3, 5, 5, 6, 6, 7][this.rnd(19)];
    if (dmg >= 20) k = [3, 3, 5, 5, 6, 6, 7][this.rnd(7)];
    if (dmg >= 40) k = 7;
    S.durability = S.durability - Math.min(S.durability, dmg);
    S.durability = Math.min(S.durability, S.maxDurability);
    { const v = this.rnd(3) + (dmg >>> 1); S.crew = S.crew - Math.min(S.crew, v); }
    // 外传 0x409980: 外围炮台尚存时, 洋上要塞主体 (type 25) 无法被击沉或全灭水手
    if (protectedCore) {
      if (S.durability < 1) S.durability = 1;
      if (S.crew < 1) S.crew = 1;
    }
    if (k & 1) {
      const t = m.shipType(m.ship(S.ship).typeId).durability >> 2;
      S.maxDurability = Math.max(t, S.maxDurability - 1);
    }
    if (k & 2) { const v = this.rnd(3) + (dmg >>> 1); S.propulsion = S.propulsion - Math.min(S.propulsion, v); }
    if (k & 4) { const v = this.rnd(3) + (dmg >>> 1); S.turn = S.turn - Math.min(S.turn, v); }
  },

  // 炮击动画 (着弹火花 _fx.impact 由宽屏渲染器绘制)
  async shotAnim(T: number): Promise<void> {
    const B = this.activeShipId, [x0, y0] = this.pos(B), [tx, ty] = this.pos(T);
    const sys = this.c.sys;
    if (this.inView(x0, y0) || this.inView(tx, ty)) await this.trajectory(T);
    if (!this.inView(tx, ty)) return;
    this.c.sfx?.voice(0x0bec); this.c.sfx?.note(0x24);
    const both = async (): Promise<void> => {
      const o = this.rnd(2) ? 0 : 2;
      for (let i = 0; i < 4; i++) {
        this._fx.impact = { tx, ty, lgFrame: i, smFrame: i, smOffset: o };
        await sys.waitTicks(8);
        this._fx.impact = null;
      }
    };
    try {
      await both();
      const r = this.combat.ship(B).range;
      if (r >= 4 && this.shipDist(T, B) === r) {
        const o = this.rnd(2) ? 0 : 2;
        for (let i = 0; i < 4; i++) {
          this._fx.impact = { tx, ty, lgFrame: -1, smFrame: i, smOffset: o };
          await sys.waitTicks(8);
          this._fx.impact = null;
        }
      } else {
        for (let i = 0; i < 4; i++) {
          this._fx.impact = { tx, ty, lgFrame: i, smFrame: -1, smOffset: 0 };
          await sys.waitTicks(8);
          this._fx.impact = null;
        }
      }
      await both();
    } finally {
      this._fx.impact = null;
    }
  },

  // 炮弹轨迹 (炮弹与尾迹 _fx.ball 由宽屏渲染器绘制; drawn 只用于保持原版最后一格的停留时间)
  async trajectory(T: number): Promise<void> {
    const B = this.activeShipId, sys = this.c.sys;
    const [cx, cy] = this.pos(B), [tx, ty] = this.pos(T);
    const X0 = cx << 5, Y0 = (cy << 5) + ((cx % 2) >= 1 ? 16 : 0);
    const X1 = tx << 5, Y1 = (ty << 5) + ((tx % 2) >= 1 ? 16 : 0);
    const DX = X0 > X1 ? X0 - X1 : X1 - X0, DY = Y1 >= Y0 ? Y1 - Y0 : Y0 - Y1;
    let drawn = 0, pc = 0, pr = 0;
    const shotTrail: Array<[number, number]> = [];
    this.c.sfx?.voice(0x0bec); this.c.sfx?.note(0x24);
    const body = (x: number, y: number): void => {
      const c = x >> 3, r = y >> 3;
      const vx = x - (this.combat.camera.x << 5) + 12;
      const vy = y - (this.combat.camera.y << 5) + 12;
      const inSrcPx = !(x + 8 < X0) && !(x + 8 >= X0 + 32) && !(y + 8 < Y0) && Y0 + 32 > y + 8;
      if (!inSrcPx) {
        shotTrail.push([vx, vy]);
        if (shotTrail.length > 14) shotTrail.shift();
        this._fx.ball = { vx, vy, x0: X0 - (this.combat.camera.x << 5) + 16, y0: Y0 - (this.combat.camera.y << 5) + 16, x1: X1 - (this.combat.camera.x << 5) + 16, y1: Y1 - (this.combat.camera.y << 5) + 16, trail: shotTrail.slice() };
      }
      if (drawn && this.inView(pc >> 2, pr >> 2) && (pc !== c || pr !== r)) drawn = 0;
      if (drawn || !this.inView(c >> 2, r >> 2) || (pc === c && pr === r)) return;
      drawn = 1;
      pc = c; pr = r;
    };
    try {
      if (DY <= DX) {
        const Bq = Math.floor(57600 / (DX * DX));
        let A = Math.floor(28800 / DX), acc = Y0 * 600;
        const slope = Math.trunc((Y1 >= Y0 ? 600 : -600) * DY / DX);
        const step = X0 > X1 ? -1 : 1;
        let x = X0, y = Y0; pc = x >> 3; pr = y >> 3;
        for (;;) {
          body(x, y);
          if (x === X1) break;
          A -= Bq; acc += slope - A;
          y = Math.floor(acc / 600);
          await sys.waitTicks(1);
          x = x + step;
        }
      } else {
        const Bq = Math.floor(57600 / (DY * DY));
        let A = Math.floor(28800 / DY), acc = 600 * X0;
        const slope = Math.trunc((X0 > X1 ? -600 : 600) * DX / DY);
        const step = Y0 > Y1 ? -1 : 1;
        let x = X0, y = Y0; pc = x >> 3; pr = y >> 3;
        for (;;) {
          body(x, y);
          if (y === Y1) break;
          A -= Bq; acc += slope - A;
          x = Math.floor(acc / 600);
          await sys.waitTicks(1);
          y = y + step;
        }
      }
      if (drawn && this.inView(pc >> 2, pr >> 2)) await sys.waitTicks(1);
    } finally {
      this._fx.ball = null;
    }
  },

  // 战斗经验
  gainExp(pRef: number, n: number): void {
    const P = personByRef(this.m, pRef), c = this.levelUp(P, n);
    for (let i = 0; i < c; i++) {
      P.setStats(4, Math.min(100, this.rnd(3) + P.getStats(4)));
      P.setStats(5, Math.min(100, this.rnd(2) + P.getStats(5)));
    }
  },

  levelUp(P: PersonView, g: number): number {
    let n = 0;
    P.battleExp = P.battleExp + g;
    for (;;) {
      const lv = P.battleLevel, m = Math.min(lv, 18), need = m * m * 30;
      if (need > P.battleExp) break;
      if (lv === 100) { P.battleExp = 0; break; }
      n++; P.battleExp = P.battleExp - need; P.battleLevel = lv + 1;
    }
    if (n) for (let i = 0; i < 4; i++) { const cur = P.getStats(i); P.setStats(i, cur + Math.min(this.rnd(3), 100 - cur)); }
    return n;
  },

  // 击沉
  sink(T: number): void {
    const S = shipSlotByRef(this.m, this.combat.ship(T).slotRef);
    if (this.combat.fleet(this.activeFleetId).fleetRef === this.heroFleet) this.gainExp(this.combat.ship(this.activeShipId).captainRef, 10 * S.maxDurability);
    this.erase(T);
    this.untarget(T);
    S.flags = 0;
  },

  // 无人船
  unmanned(T: number): void {
    const p = this.mapAt(...this.pos(T));
    this._unmanned.add(this.pos(T).join(","));
    this.combat.terrain[p] &= BattleCell.TILE_MASK; this.combat.terrain[p] |= BattleCell.BLOCKED;
    if (this.combat.fleet(this.activeFleetId).fleetRef === this.heroFleet) this.gainExp(this.combat.ship(this.activeShipId).captainRef, 10 * shipSlotByRef(this.m, this.combat.ship(T).slotRef).maxDurability);
    this.untarget(T);
    this.drawShips();
  },

  // 接舷
  async board(T: number): Promise<void> {
    const cur = this.activeShipId, m = this.m;
    // 外传 0x409980: 外围 6 座炮台未全毁前不可接舷洋上要塞核心
    if (isFortressCoreProtected(this, T)) {
      this._wideMsg = "外围炮台尚存，无法对要塞本体接舷！";
      if (this.c.scr) this.c.scr.dirty = true;
      return;
    }
    if (this.combat.fleet(this.activeFleetId).flagshipId === cur && !isFortressCoreProtected(this, cur)) {
      const side = this.enemySide(cur), d2 = side + 2;
      if ((this.combat.fleet(side).fleetRef === this.heroFleet && this.combat.fleet(side).flagshipId === T) || (this.combat.fleet(d2).fleetRef === this.heroFleet && this.combat.fleet(d2).flagshipId === T)) {
        const a = this.rnd(15) + this.abil(cur, 5);
        if (a >= m.heroPerson().getStats(5)) {
          const r = this.rnd(shipSlotByRef(m, this.combat.ship(T).slotRef).crew);
          if (this.abil(cur, 7) >= r) {
            this.combat.duelHealth = 200 - this.combat.duelHealth;
            await this.duel(0, T);
            this.combat.duelHealth = 200 - this.combat.duelHealth;
            this.c.probe?.("e95e");
            return;
          }
        }
      }
    }
    this.melee(T);
    await this.boardAnim(T);
    if (!shipSlotByRef(m, this.combat.ship(T).slotRef).crew) this.unmanned(T);
    else if (this.combat.fleet(this.activeFleetId).fleetRef === this.heroFleet) this.gainExp(this.combat.ship(cur).captainRef, 10);
    this.c.probe?.("e95e");                                             // 差分测试的快照点 (原版)
  },

  // 白刃战
  melee(T: number): void {
    const m = this.m, S = shipSlotByRef(m, this.combat.ship(T).slotRef), cur = this.activeShipId;
    let p = this.meleePower(cur);
    S.crew = S.crew - Math.min(S.crew, p);
    const C = shipSlotByRef(m, this.combat.ship(cur).slotRef);
    p = this.meleePower(T);
    C.crew = C.crew - Math.min(C.crew, p);
    if (!C.crew && isFortressCoreProtected(this, cur)) C.crew = 1;
  },

  // 白刃战威力
  meleePower(B: number): number {
    const S = shipSlotByRef(this.m, this.combat.ship(B).slotRef);
    const crewPower = Math.floor(((this.rnd(10) + S.crew) * this.combat.ship(B).morale) / 100);
    const skill = this.rnd(this.bestAbil(B, 5) >> 1) + 50;
    const a = Math.floor((this.combat.ship(B).power * crewPower) / 100);
    const v = Math.floor((a * skill) / 100);
    return Math.max(Math.min(50, v), 1);
  },

  // 接舷动画 (_fx.board 由宽屏渲染器绘制)
  async boardAnim(T: number): Promise<void> {
    const cur = this.activeShipId, sys = this.c.sys;
    const [cx, cy] = this.pos(cur), [tx, ty] = this.pos(T);
    if (!this.inView(cx, cy) && !this.inView(tx, ty)) return;
    this.c.sfx?.voice(0x0c02); this.c.sfx?.note(0x30);
    const tab = [0, 1, 2, 3, 1, 3, 0, 2];
    try {
      for (let k = 0; k < 3; k++) {
        const [x, y] = k % 2 ? [cx, cy] : [tx, ty];
        if (!this.inView(x, y)) continue;
        for (let i = 0; i < 8; i++) {
          this._fx.board = { x, y, frame: tab[i] };
          await sys.waitTicks(2);
          this._fx.board = null;
        }
      }
    } finally {
      this._fx.board = null;
    }
    this.c.sfx?.off();
    this.drawShip(T); this.drawShip(cur);
  },

  async duel(playerChallenged: number, T: number): Promise<void> {
    const snap = this.ui.stage.pushStage();
    this.ui.stage.deactivateBattleStage();
    try {
      return await duelInBattle(this, playerChallenged, T);
    } finally {
      this.ui.stage.popStage(snap);
      this.ui.stage.syncBattleAfterSubscene(() => this.redraw());
    }
  },
} satisfies ThisType<NavalBattle>;

export type CombatMethods = typeof combatMethods;
