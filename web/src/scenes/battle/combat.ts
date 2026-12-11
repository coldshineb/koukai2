// scenes/battle/combat.ts — NavalBattle: 攻击、炮击、登船与单挑
// 这组方法由 battle.ts 的 mixinMethods 挂到 NavalBattle.prototype 上； 方法里的 this 即 NavalBattle（ThisType）。
import type { NavalBattle } from "../battle.ts";
import { MessageId } from "../../text/message_ids.ts";
import type { PersonView } from "../../model/schema_views.ts";
import { duelInBattle } from "../duel.ts";
import { isFortressCoreProtected } from "../../domain/gaiden_fortress.ts";
import { personByRef, shipSlotByRef } from "../../model/world_helpers.ts";
import { btS16, btUmin, btUmax, btUdiv32, btSdiv32, btMul32 } from "./util.ts";

export const combatMethods = {

  // ac7d 攻击
  async attack(): Promise<number> {
    this.mvFill(0);
    this.combat.routeStep = 0;
    const B = this.activeShipId;
    this.combat.routeCells[0] = (this.combat.ship(B).cell) & 65535; this.combat.routeDirections[0] = (this.combat.ship(B).direction) & 255;
    if (!this.markTargets()) return 0;
    this.msgArea(); this.c.message!(MessageId.BattleSelectEnemy);
    const T = await this.pickTarget();                                  // bb0b
    if (!T) { this.msgArea(); this.redraw(); return 0; }
    this.msgArea(); this.redraw();
    if (this.mv[this.mvAt(this.combat.ship(T).cell)] & 2) await this.gunnery(T); // e8cc
    else if (!(await this.duelOffer(T))) await this.board(T);           // abef / e95e
    return 1;
  },

  // bb0b 选目标
  async pickTarget(): Promise<number> {
    this.cellRects();
    for (;;) {
      const c = await this.pickCell();
      if (c === -1) return 0;
      if (!(this.mv[this.mvAt(c)] & 0x43)) continue;
      let E = this.enemySide(this.activeShipId);
      for (let k = 0; k < 2; k++, E += 2) for (let si = this.combat.fleet(E).flagshipId; si; si = this.combat.ship(si).nextShipId) if (this.alive(si) && this.combat.ship(si).cell === c) return si;
    }
  },

  // abef 目标是敌方旗舰
  async duelOffer(T: number): Promise<number> {
    if (isFortressCoreProtected(this, T)) return 0;                     // 交给 board 提示炮台仍在，不能用决斗绕过
    const E = this.enemySide(this.activeShipId);
    if (this.combat.fleet(E).flagshipId !== T && this.combat.fleet(E + 2).flagshipId !== T) return 0;
    this.msgArea(); this.c.message!(MessageId.BattleConfirmDuel);
    if (await this.confirm()) {
      this.msgArea();
      const m = this.m, a = (this.rnd(m.heroPerson().getStats(7)) + shipSlotByRef(m, this.combat.ship(this.activeShipId).slotRef).crew) & 0xffff;
      if (a >= shipSlotByRef(m, this.combat.ship(T).slotRef).crew) { await this.duel(1, T); return 1; }
      this.c.message!(MessageId.BattleBoardingAttack); await this.c.menu!.waitPrompt();
      this.msgArea();
    }
    this.msgArea();
    return 0;
  },

  // ================= e8cc 炮击 (RE_NOTES 30.8) =================
  async gunnery(T: number): Promise<void> {
    this.damage(T);                                                     // e735
    await this.shotAnim(T);                                             // cdcd
    const S = shipSlotByRef(this.m, this.combat.ship(T).slotRef);
    if (!S.durability) this.sink(T);                                    // e679
    else if (!S.crew) this.unmanned(T);                                 // e6bb
    else if (this.combat.fleet(this.activeFleetId).fleetRef === this.heroFleet) this.gainExp(this.combat.ship(this.activeShipId).captainRef, 0x0a);   // e616
    const B = this.activeShipId;
    this.combat.ship(B).ammo = (this.combat.ship(B).ammo - 1) & 65535;
    this.c.probe?.("e8cc");                                             // 差分测试的快照点 (原版 e91a); 游戏中不做任何事
  },

  shipDist(A: number, B: number): number {
    const [x, y] = this.pos(A), [tx, ty] = this.pos(B);
    return this.dist(x, y, tx, ty) & 0xff;
  },
   // d5e4

  // d427 能力 +1c + k
  bestAbil(B: number, k: number): number {
    const m = this.m, P = personByRef(m, this.combat.ship(B).captainRef);
    let v = P.getStats(k & 0xff);
    if (P.ref === m.heroPerson().ref) for (const role of [3, 5]) {
      const n = this.sea.b.roleMember(role);
      if (n !== 0xff) { const w = m.person(n).getStats(k & 0xff); if (w > v) v = w; }
    }
    return v;
  },

  // d48f 战斗等级 +25
  bestLevel(B: number): number {
    const m = this.m, P = personByRef(m, this.combat.ship(B).captainRef);
    let v = P.battleLevel;
    if (P.ref === m.heroPerson().ref) for (const role of [3, 5]) {
      const n = this.sea.b.roleMember(role);
      if (n !== 0xff) { const w = m.person(n).battleLevel; if (w > v) v = w; }
    }
    return v;
  },

  // d4e4 +30 bit2 (炮术)
  gunSkill(B: number): 0 | 1 {
    const m = this.m, P = personByRef(m, this.combat.ship(B).captainRef);
    if (P.skills & 4) return 1;
    if (P.ref !== m.heroPerson().ref) return 0;
    for (const role of [3, 5]) { const n = this.sea.b.roleMember(role); if (n !== 0xff && (m.person(n).skills & 4)) return 1; }
    return 0;
  },

  // d9de 炮击威力
  power(B: number, d: number): number {
    const m = this.m, S = shipSlotByRef(m, this.combat.ship(B).slotRef), P = personByRef(m, this.combat.ship(B).captainRef);
    const a10 = this.bestAbil(B, 0), lv = this.bestLevel(B);
    const v8 = (Math.trunc(btS16((this.bestAbil(B, 0) * lv) & 0xffff) / 0x64) + (a10 >> 1)) & 0xffff;
    const m1 = btUdiv32((this.combat.ship(B).morale * btS16(S.crew)) >>> 0, 0x64) & 0xffff;
    const guns = btUmin(S.guns >> 1, m1 >>> 1);
    const q = btUdiv32(((this.combat.ship(B).hitByDistance[((d & 0xff)) - 1] ?? 0) * guns) >>> 0, 0x0a);
    const r = this.gunSkill(B) ? btUdiv32((q + 0x13) >>> 0, 0x14) : btUdiv32((q + 0x27) >>> 0, 0x28);
    let v = btUdiv32(btMul32(r, v8), 0x64) & 0xffff;
    v = btUdiv32(btMul32(v, (this.rnd(this.bestAbil(B, 5) >> 1) + 0x32) & 0xffff), 0x64) & 0xffff;
    v = btUmin(v, (this.rnd(P.battleLevel >> 1) + 0x32) & 0xffff);
    return btUmax(v, 1);
  },

  // e735 损伤
  damage(T: number): void {
    const m = this.m, S = shipSlotByRef(m, this.combat.ship(T).slotRef), cur = this.activeShipId;
    const protectedCore = isFortressCoreProtected(this, T);             // 扣耐久前计数，避免只余一座炮台时保护失效
    const d = this.shipDist(cur, T);
    const di = this.power(cur, d);
    let k = 0;
    if (di >= 0x0a || !this.rnd(5)) k = [1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 3, 3, 5, 5, 6, 6, 7][this.rnd(0x13)];
    if (di >= 0x14) k = [3, 3, 5, 5, 6, 6, 7][this.rnd(7)];
    if (di >= 0x28) k = 7;
    S.durability = S.durability - btUmin(S.durability, di);
    S.durability = btUmin(S.durability, S.maxDurability);
    { const v = (this.rnd(3) + (di >>> 1)) & 0xffff; S.crew = S.crew - btUmin(S.crew, v); }
    // 外传 0x409980: 外围炮台尚存时, 洋上要塞主体 (type 25) 无法被击沉或全灭水手
    if (protectedCore) {
      if (S.durability < 1) S.durability = 1;
      if (S.crew < 1) S.crew = 1;
    }
    if (k & 1) {
      const t = m.shipType(m.ship(S.ship).type).durability >> 2;
      S.maxDurability = btUmax(t, (S.maxDurability - 1) & 0xffff);
    }
    if (k & 2) { const v = (this.rnd(3) + (di >>> 1)) & 0xffff; S.propulsion = S.propulsion - btUmin(S.propulsion, v); }
    if (k & 4) { const v = (this.rnd(3) + (di >>> 1)) & 0xffff; S.turn = S.turn - btUmin(S.turn, v); }
  },

  // cdcd 炮击动画 (着弹火花 _fx.impact 由宽屏渲染器绘制)
  async shotAnim(T: number): Promise<void> {
    const B = this.activeShipId, [x0, y0] = this.pos(B), [tx, ty] = this.pos(T);
    const sys = this.c.sys;
    if (this.inView(x0, y0) || this.inView(tx, ty)) await this.trajectory(T);   // c853
    if (!this.inView(tx, ty)) return;
    this.c.sfx?.voice(0x0bec); this.c.sfx?.note(0x24);                // ce57: 9768(DS:0bec) + 9804(0x24)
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

  // c853 炮弹轨迹 (炮弹与尾迹 _fx.ball 由宽屏渲染器绘制; drawn 只用于保持原版最后一格的停留时间)
  async trajectory(T: number): Promise<void> {
    const B = this.activeShipId, sys = this.c.sys;
    const [cx, cy] = this.pos(B), [tx, ty] = this.pos(T);
    const X0 = (cx << 5) & 0xffff, Y0 = ((cy << 5) + ((cx % 2) >= 1 ? 0x10 : 0)) & 0xffff;
    const X1 = (tx << 5) & 0xffff, Y1 = ((ty << 5) + ((tx % 2) >= 1 ? 0x10 : 0)) & 0xffff;
    const DX = X0 > X1 ? X0 - X1 : X1 - X0, DY = Y1 >= Y0 ? Y1 - Y0 : Y0 - Y1;
    let drawn = 0, pc = 0, pr = 0;
    const shotTrail: Array<[number, number]> = [];
    this.c.sfx?.voice(0x0bec); this.c.sfx?.note(0x24);                // c906
    const body = (x: number, y: number): void => {
      const c = x >>> 3, r = y >>> 3;
      const vx = x - (this.combat.camera.x << 5) + 12;
      const vy = y - (this.combat.camera.y << 5) + 12;
      const inSrcPx = !(x + 8 < X0) && !(x + 8 >= X0 + 0x20) && !(y + 8 < Y0) && Y0 + 0x20 > y + 8;
      if (!inSrcPx) {
        shotTrail.push([vx, vy]);
        if (shotTrail.length > 14) shotTrail.shift();
        this._fx.ball = { vx, vy, x0: X0 - (this.combat.camera.x << 5) + 16, y0: Y0 - (this.combat.camera.y << 5) + 16, x1: X1 - (this.combat.camera.x << 5) + 16, y1: Y1 - (this.combat.camera.y << 5) + 16, trail: shotTrail.slice() };
      }
      if (drawn && this.inView(pc >>> 2, pr >>> 2) && (pc !== c || pr !== r)) drawn = 0;
      if (drawn || !this.inView(c >>> 2, r >>> 2) || (pc === c && pr === r)) return;
      drawn = 1;
      pc = c; pr = r;
    };
    try {
      if (DY <= DX) {
        const Bq = btUdiv32(0xe100, (DX * DX) & 0xffff);
        let A = btUdiv32(0x7080, DX), acc = btMul32(Y0, 0x258);
        const slope = btS16(btSdiv32(btMul32(Y1 >= Y0 ? 0x258 : -0x258, DY), DX) & 0xffff);
        const step = X0 > X1 ? -1 : 1;
        let x = X0, y = Y0; pc = x >>> 3; pr = y >>> 3;
        for (;;) {
          body(x, y);
          if (x === X1) break;
          A = (A - Bq) >>> 0; acc = (acc + ((slope - A) | 0)) >>> 0;
          y = btUdiv32(acc, 0x258) & 0xffff;
          await sys.waitTicks(1);
          x = (x + step) & 0xffff;
        }
      } else {
        const Bq = btUdiv32(0xe100, (DY * DY) & 0xffff);
        let A = btUdiv32(0x7080, DY), acc = btMul32(0x258, X0);
        const slope = btS16(btSdiv32(btMul32(X0 > X1 ? -0x258 : 0x258, DX), DY) & 0xffff);
        const step = Y0 > Y1 ? -1 : 1;
        let x = X0, y = Y0; pc = x >>> 3; pr = y >>> 3;
        for (;;) {
          body(x, y);
          if (y === Y1) break;
          A = (A - Bq) >>> 0; acc = (acc + ((slope - A) | 0)) >>> 0;
          x = btUdiv32(acc, 0x258) & 0xffff;
          await sys.waitTicks(1);
          y = (y + step) & 0xffff;
        }
      }
      if (drawn && this.inView(pc >>> 2, pr >>> 2)) await sys.waitTicks(1);
    } finally {
      this._fx.ball = null;
    }
  },

  // e616 战斗经验
  gainExp(pRef: number, n: number): void {
    const P = personByRef(this.m, pRef), c = this.levelUp(P, n);
    for (let i = 0; i < c; i++) {
      P.setStats(4, btUmin(0x64, this.rnd(3) + P.getStats(4)));
      P.setStats(5, btUmin(0x64, this.rnd(2) + P.getStats(5)));
    }
  },

  // 1bb9c
  levelUp(P: PersonView, g: number): number {
    let n = 0;
    P.battleExp = (P.battleExp + g) & 0xffff;
    for (;;) {
      const lv = P.battleLevel, m = Math.min(lv, 0x12), need = btS16((m * m * 0x1e) & 0xffff);
      if (need > btS16(P.battleExp)) break;
      if (lv === 0x64) { P.battleExp = 0; break; }
      n++; P.battleExp = (P.battleExp - need) & 0xffff; P.battleLevel = lv + 1;
    }
    if (n) for (let i = 0; i < 4; i++) { const cur = P.getStats(i); P.setStats(i, cur + btUmin(this.rnd(3), (0x64 - cur) & 0xffff)); }
    return n;
  },

  // e679 击沉
  sink(T: number): void {
    const S = shipSlotByRef(this.m, this.combat.ship(T).slotRef);
    if (this.combat.fleet(this.activeFleetId).fleetRef === this.heroFleet) this.gainExp(this.combat.ship(this.activeShipId).captainRef, (0x0a * S.maxDurability) & 0xffff);
    this.erase(T);                                                      // c6fa
    this.untarget(T);                                                   // e5b1
    S.flags = 0;
  },

  // e6bb 无人船
  unmanned(T: number): void {
    const p = this.mapAt(...this.pos(T));
    this._unmanned.add(this.pos(T).join(","));
    this.combat.terrain[p] &= 0x1f; this.combat.terrain[p] |= 0x80;
    if (this.combat.fleet(this.activeFleetId).fleetRef === this.heroFleet) this.gainExp(this.combat.ship(this.activeShipId).captainRef, (0x0a * shipSlotByRef(this.m, this.combat.ship(T).slotRef).maxDurability) & 0xffff);
    this.untarget(T);
    this.drawShips();
  },

  // ================= e95e 接舷 (RE_NOTES 30.9) =================
  async board(T: number): Promise<void> {
    const cur = this.activeShipId, m = this.m;
    // 外传 0x409980: 外围 6 座炮台未全毁前不可接舷洋上要塞核心
    if (isFortressCoreProtected(this, T)) {
      this._wideMsg = "外围炮台尚存，无法对要塞本体接舷！";
      if (this.c.scr) this.c.scr.dirty = true;
      return;
    }
    if (this.combat.fleet(this.activeFleetId).flagshipId === cur && !isFortressCoreProtected(this, cur)) {
      const di = this.enemySide(cur), d2 = di + 2;
      if ((this.combat.fleet(di).fleetRef === this.heroFleet && this.combat.fleet(di).flagshipId === T) || (this.combat.fleet(d2).fleetRef === this.heroFleet && this.combat.fleet(d2).flagshipId === T)) {
        const a = (this.rnd(0x0f) + this.abil(cur, 5)) & 0xffff;
        if (a >= m.heroPerson().getStats(5)) {
          const r = this.rnd(shipSlotByRef(m, this.combat.ship(T).slotRef).crew);
          if (this.abil(cur, 7) >= r) {
            this.combat.duelHealth = (0xc8 - this.combat.duelHealth) & 255;
            await this.duel(0, T);                                      // 0fea:2d1a(0, T)
            this.combat.duelHealth = (0xc8 - this.combat.duelHealth) & 255;
            this.c.probe?.("e95e");
            return;
          }
        }
      }
    }
    this.melee(T);                                                      // e91f
    await this.boardAnim(T);                                            // d1eb
    if (!shipSlotByRef(m, this.combat.ship(T).slotRef).crew) this.unmanned(T);     // e6bb
    else if (this.combat.fleet(this.activeFleetId).fleetRef === this.heroFleet) this.gainExp(this.combat.ship(cur).captainRef, 0x0a);   // e616
    this.c.probe?.("e95e");                                             // 差分测试的快照点 (原版 ea2e)
  },

  // e91f 白刃战
  melee(T: number): void {
    const m = this.m, S = shipSlotByRef(m, this.combat.ship(T).slotRef), cur = this.activeShipId;
    let p = this.meleePower(cur);
    S.crew = S.crew - btUmin(S.crew, p);
    const C = shipSlotByRef(m, this.combat.ship(cur).slotRef);
    p = this.meleePower(T);
    C.crew = C.crew - btUmin(C.crew, p);
    if (!C.crew && isFortressCoreProtected(this, cur)) C.crew = 1;
  },

  // d95e 白刃战威力
  meleePower(B: number): number {
    const S = shipSlotByRef(this.m, this.combat.ship(B).slotRef);
    const di = btUdiv32((((this.rnd(0x0a) + S.crew) & 0xffff) * this.combat.ship(B).morale) >>> 0, 0x64) & 0xffff;
    const si = (this.rnd(this.bestAbil(B, 5) >> 1) + 0x32) & 0xffff;
    const a = btUdiv32((this.combat.ship(B).power * btS16(di)) >>> 0, 0x64) & 0xffff;
    const v = Math.floor(((a * si) & 0xffff) / 0x64);
    return btUmax(btUmin(0x32, v), 1);
  },

  // d1eb 接舷动画 (_fx.board 由宽屏渲染器绘制)
  async boardAnim(T: number): Promise<void> {
    const cur = this.activeShipId, sys = this.c.sys;
    const [cx, cy] = this.pos(cur), [tx, ty] = this.pos(T);
    if (!this.inView(cx, cy) && !this.inView(tx, ty)) return;
    this.c.sfx?.voice(0x0c02); this.c.sfx?.note(0x30);                // d2ea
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
    this.c.sfx?.off();                                                  // d3d0: 9888
    this.drawShip(T); this.drawShip(cur);                               // c05d
  },

  async duel(ax: number, T: number): Promise<void> {
    const snap = this.ui.stage.pushStage();
    this.ui.stage.deactivateBattleStage();
    try {
      return await duelInBattle(this, ax, T);
    } finally {
      this.ui.stage.popStage(snap);
      this.ui.stage.syncBattleAfterSubscene(() => this.redraw());
    }
  },
} satisfies ThisType<NavalBattle>;

export type CombatMethods = typeof combatMethods;
