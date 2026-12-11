// scenes/battle/cpu.ts — NavalBattle: 回合主循环与电脑方 AI
// 这组方法由 battle.ts 的 mixinMethods 挂到 NavalBattle.prototype 上； 方法里的 this 即 NavalBattle（ThisType）。
import type { NavalBattle } from "../battle.ts";
import { shipSlotByRef } from "../../model/world_helpers.ts";
import { BATTLE_CELLS, MAX_BATTLE_STEPS } from "../../model/battle_state.ts";
import { btS16, btUmin, btUmax } from "./util.ts";
import { BattleEndReason } from "./types.ts";

export const cpuMethods = {

  // ================= fe9a 主循环 =================
  async mainLoop(): Promise<void> {
    const rt = this.c.rt!;
    while ((rt.time & 0xff) < 0x3f) {
      for (let k = 0; k < 4; k++) { const E = k + 1; this.combat.fleet(E).currentShipId = (this.combat.fleet(E).flagshipId) & 65535; }
      for (let di = 0; di < 10; di++) {
        for (let k = 0; k < 4; k++) {
          this.combat.activeFleetId = (k + 1) & 65535;
          this.combat.activeShipId = this.combat.fleet(k + 1).currentShipId;
          if (!(await this.turn())) return;
        }
      }
      rt.time = (rt.time + 1) & 0xff;
    }
    this.endReason = BattleEndReason.Nightfall;
  },

  // fdb8 一方行动
  async turn(): Promise<number> {
    let si = 1;
    if (this.c.palette!.ending || this.endReason) return 0;
    const B = this.activeShipId;
    if (!B) return si;
    const S = shipSlotByRef(this.m, this.combat.ship(B).slotRef);
    if (S.durability && S.crew && !(this.combat.ship(B).orders & 0x40)) {
      const E = this.activeFleetId;
      if (this.combat.fleet(E).fleetRef === this.heroFleet && this.combat.fleet(E).flagshipId === B) si = await this.playerTurn();   // b8b1
      else si = await this.cpuTurn();                                                               // a3ce
    }
    this.combat.fleet(this.activeFleetId).currentShipId = (this.combat.ship(this.activeShipId).nextShipId) & 65535;
    this.status();                                                      // c327
    await this.c.sys.waitTicks(8);                                      // 5998(8)
    return si;
  },

  async cpuTurn(): Promise<number> {
    const cur = this.activeShipId;
    if (!this.alive(cur)) return 1;
    if (!this.flagHealthy()) this.combat.ship(cur).orders |= 8;                  // 9aaa
    this.cpuMaps();                                                     // a263
    this.cpuGoal();                                                     // a238
    this.cpuPath();                                                     // e54f
    await this.runPath();                                               // a2d5
    await this.cpuAttack();                                             // a2a7
    return this.endCheck();                                             // a35e
  },

  // 9aaa 本方旗舰健全: 水手 > 船型 +12 × 4 / 10 (有号)、耐久 > 最大耐久 × 4 / 10 (的低字节)、未沉
  flagHealthy(): 0 | 1 {
    const B = this.combat.fleet(this.activeFleetId).flagshipId, S = shipSlotByRef(this.m, this.combat.ship(B).slotRef), R = this.m.ship(S.ship);
    if (Math.trunc(btS16((R.maxCrew << 2) & 0xffff) / 10) >= btS16(S.crew)) return 0;
    if ((Math.trunc(btS16((S.maxDurability << 2) & 0xffff) / 10) & 0xff) >= S.durability) return 0;
    return this.combat.ship(B).orders & 0x40 ? 0 : 1;
  },

  distTo(B: number, x: number, y: number): number {
    const [bx, by] = this.pos(B);
    return this.dist(bx, by, x, y) & 0xff;
  },
   // d5b6

  // a263 + e1c6
  cpuMaps(): void {
    this.mvFill(0x0f); this.mv3.fill(0, 0, BATTLE_CELLS); this.mv2.fill(0, 0, BATTLE_CELLS);
    const cur = this.activeShipId, pts = this.movePts(cur), [x, y] = this.pos(cur), dir = this.combat.ship(cur).direction;
    this.mv[this.mvAt(this.combat.ship(cur).cell)] |= 0x10;
    this.threat();                                                      // dd88
    for (let k = 5; k < 8; k++) this.attackVal(x, y, (dir + k) % 6);   // de1f
    this.cpuReach(this.combat.ship(cur).cell, dir, pts, this.combat.ship(cur).momentum);    // df41
    this.allyBlock();                                                   // e18d
  },

  // dd88 / dd14
  threat(): void {
    let E = this.enemySide(this.activeShipId);
    for (let k = 0; k < 2; k++, E += 2)
      for (let B = this.combat.fleet(E).flagshipId; B; B = this.combat.ship(B).nextShipId) {
        const [x, y] = this.pos(B);
        for (let yy = y - 5; yy <= y + 5; yy++) for (let xx = x - 5; xx <= x + 5; xx++) {
          if (!this.inMap(xx, yy)) continue;
          const i = this.mvAt((0x34 * yy + xx) & 0xffff), d = this.dist(x, y, xx, yy) & 0xff;
          if (!d) continue;
          if (this.inRange(B, x, y, xx, yy, this.combat.ship(B).direction)) this.mv2[i] += (this.combat.ship(B).hitByDistance[(d) - 1] ?? 0);
          if (d === 1) this.mv2[i] += this.combat.ship(B).power;
        }
      }
  },

  // de1f(x, y, dir)
  attackVal(x: number, y: number, dir: number): void {
    const cur = this.activeShipId, f = this.combat.ship(cur).orders;
    if (!(f & 3)) return;
    const g = f & 0x10 ? 2 : 1, b = f & 0x10 ? 1 : 2, i = this.mvAt((0x34 * y + x) & 0xffff);
    let E = this.enemySide(cur);
    for (let k = 0; k < 2; k++, E += 2)
      for (let T = this.combat.fleet(E).flagshipId; T; T = this.combat.ship(T).nextShipId) {
        const [tx, ty] = this.pos(T), d = this.dist(x, y, tx, ty) & 0xff;
        if (this.inRange(cur, x, y, tx, ty, dir)) {
          const v = ((this.combat.ship(T).hitByDistance[(d) - 1] ?? 0) * g) & 0xff;
          if (v >= this.mv3[i]) { this.mv3[i] = v; this.mv[i] = (dir | 0x80) & 0xff; }
        }
        if (d === 1) {
          const v = (this.combat.ship(T).power * b) & 0xff;
          if (v >= this.mv3[i]) { this.mv3[i] = v; this.mv[i] = (dir | 0x80) & 0xff; }
        }
      }
  },

  // df41(p, dir, pts, mom)
  cpuReach(p: number, dir: number, pts: number, mom: number): void {
    const cur = this.activeShipId, m = btUmin(0x64, (this.inertia(cur) + mom) & 0xffff) & 0xff;
    for (let k = 5; k < 8; k++) {
      if (m < 0x32 && k !== 6) continue;                                // d786
      const nd = (k + dir) % 6, [nx, ny] = this.nb(p, nd), cost = this.stepCost(cur, nd, dir);
      if (!this.inMap(nx, ny) || (this.combat.terrain[this.mapAt(nx, ny)] & 0xe0) || cost > pts) continue;
      this.attackVal(nx, ny, nd);                                       // de1f
      this.mv[this.mvAt(p)] |= 0x10;
      this.cpuReach((0x34 * ny + nx) & 0xffff, nd, (pts - cost) & 0xff, k === 6 ? m : 0);
    }
  },

  // e18d / e065
  allyBlock(): void {
    const cur = this.activeShipId;
    let E = 1 + (this.side(cur) & 1);                       // d641
    for (let k = 0; k < 2; k++, E += 2) for (let B = this.combat.fleet(E).flagshipId; B; B = this.combat.ship(B).nextShipId) this.allyCells(B);
  },

  allyCells(B: number): void {
    if (!this.alive(B)) return;
    const cur = this.activeShipId, [x, y] = this.pos(B), [cx, cy] = this.pos(cur);
    let free = 0, n = 0;
    for (let d = 0; d < 6; d++) {
      const [nx, ny] = this.nb((0x34 * y + x) & 0xffff, d), si = (0x34 * ny + nx) & 0xffff;
      if (!this.inMap(nx, ny)) continue;
      if ((this.combat.terrain[this.mapAt(nx, ny)] & 0xe0) && !(nx === cx && ny === cy)) n++;
      else free = si;
      if (this.combat.ship(B).direction === d && (this.mv[this.mvAt(si)] & 0x10)) this.mv[this.mvAt(si)] = 0x0f;
    }
    if (n === 5 && (this.mv[this.mvAt(free)] & 0x10)) this.mv[this.mvAt(free)] = 0x0f;
  },

  // a238 目的地 [9bc4]
  cpuGoal(): void {
    const f = this.combat.ship(this.activeShipId).orders & 0x0f;
    if (f < 2) this.goalSafe();
    else if (f < 4) { const cur = this.activeShipId, T = this.combat.ship(cur).orders & 0x80 ? this.combat.ship(cur).targetId : this.combat.fleet(this.enemySide(cur)).flagshipId; this.approach(...this.pos(T)); }   // a145
    else if (f < 6) this.goalGuard();                                   // a008
    else if (f < 8) this.approach(...this.pos(this.combat.fleet(this.activeFleetId).flagshipId));   // 9fe7
    else this.goalFlee();                                               // 9dc9
  },

  // a17e
  goalSafe(): void {
    const cur = this.activeShipId;
    let bt = 0xff, bd = 0, bx = 0, by = 0;
    for (let y = 0; y < 0x30; y++) for (let x = 0; x < 0x34; x++) {
      const i = y * 52 + x;
      if (!(this.mv[i] & 0x10)) continue;
      const d = this.distTo(cur, x, y), t = this.mv2[i];
      if (t < bt || (t === bt && bd < d)) { bx = x; by = y; bd = d; bt = t; }
    }
    this.combat.destination = ((by * 0x34 + bx) & 0xffff) & 65535;
  },

  // 9eb3(tx, ty)
  approach(tx: number, ty: number): void {
    const cur = this.activeShipId;
    let b9 = 0, b8 = 0, b7 = 0xff, bx = 0, by = 0;
    for (let y = 0; y < 0x30; y++) for (let x = 0; x < 0x34; x++) {
      const i = y * 52 + x;
      if (!(this.mv[i] & 0x10)) continue;
      const d2 = btUmax(this.dist(x, y, tx, ty) & 0xff, this.combat.ship(cur).range) & 0xff, d4 = this.distTo(cur, x, y), v3 = this.mv3[i];
      const a = Math.floor((((((0x0c - btUmin(d2, 0x0a)) & 0xffff) * b8) & 0xffff) * 0x0a & 0xffff) / 0x64) & 0xff;
      const b1 = (Math.trunc((a + 9) / 10) * 10) & 0xff;
      if (d2 < b7 || (d2 === b7 && (b1 < v3 || (b1 === v3 && b9 < d4)))) { bx = x; by = y; b8 = v3; b7 = d2; b9 = d4; }
    }
    this.combat.destination = ((by * 0x34 + bx) & 0xffff) & 65535;
  },

  // a008
  goalGuard(): void {
    const cur = this.activeShipId, [fx, fy] = this.pos(this.combat.fleet(this.activeFleetId).flagshipId);
    let b7 = 0xff, b8 = 0xff, b9 = 0, bx = 0, by = 0;
    for (let y = 0; y < 0x30; y++) for (let x = 0; x < 0x34; x++) {
      const i = y * 52 + x;
      if (!(this.mv[i] & 0x10)) continue;
      const d2 = this.dist(x, y, fx, fy) & 0xff, d4 = this.distTo(cur, x, y), v3 = this.mv2[i];
      const a = Math.floor((((btUmin(d2, 0x0a) * b8) & 0xffff) * 0x0a & 0xffff) / 0x64) & 0xff;
      const b1 = (Math.trunc((a + 9) / 10) * 10) & 0xff;
      if (b7 > d2 || (b7 === d2 && (b1 > v3 || (b1 === v3 && b9 < d4)))) { bx = x; by = y; b8 = v3; b7 = d2; b9 = d4; }
    }
    this.combat.destination = ((by * 0x34 + bx) & 0xffff) & 65535;
  },

  // 9dc9
  goalFlee(): void {
    const cur = this.activeShipId, [x0, y0] = this.pos(cur);
    if (this.edgeSea(x0, y0)) { this.leaveField(cur); return; }
    let be = 0, bex = 0, bey = 0;
    const o = { best: 0xff, x: 0, y: 0 };
    for (let y = 0; y < 0x30; y++) for (let x = 0; x < 0x34; x++) {
      if (!(this.mv[y * 52 + x] & 0x10)) continue;
      const d = this.distTo(cur, x, y);
      if (this.edgeSea(x, y)) { if (be < d) { bex = x; bey = y; be = d; } }
      else this.corner(x, y, o);
    }
    const tx = be ? bex : o.x, ty = be ? bey : o.y;
    this.combat.destination = ((ty * 0x34 + tx) & 0xffff) & 65535;
  },

  // 9b4d
  corner(x: number, y: number, o: { best: number; x: number; y: number }): void {
    const P: Array<[number, number]> = [
      [0, 0], [51, 0], [0, 47], [51, 47], [25, 0], [26, 0], [0, 23], [0, 24], [51, 23], [51, 24], [25, 47], [26, 47],
    ];
    for (const [tx, ty] of P) { const d = this.dist(x, y, tx, ty) & 0xff; if (d < o.best && !(this.combat.terrain[this.mapAt(tx, ty)] & 0x80)) { o.x = x; o.y = y; o.best = d; } }
  },

  // e54f
  cpuPath(): void {
    for (let i = 0; i < 0x0a; i++) { this.combat.route[i] = (0x0f) & 255; this.combat.candidateRoute[i] = (0x0f) & 255; }
    const cur = this.activeShipId, pts = this.movePts(cur);
    this.combat.fewestTurns = (0x0f) & 255;
    if (this.combat.ship(cur).cell === this.combat.destination) this.combat.route[0] = (this.faceDir()) & 255;
    else this.pathRec(this.combat.ship(cur).cell, this.combat.ship(cur).direction, pts, 0, this.combat.ship(cur).momentum);
  },

  // e447
  faceDir(): number {
    const cur = this.activeShipId, v = this.mv[this.mvAt(this.combat.ship(cur).cell)];
    if (v & 0x80) return v & 0x0f;
    const T = this.combat.ship(cur).orders & 0x80 ? this.combat.ship(cur).targetId : this.combat.fleet(this.enemySide(cur)).flagshipId;
    const [tx, ty] = this.pos(T), dir = this.combat.ship(cur).direction, p = this.combat.ship(cur).cell;
    let bd = 0xff, r = 0xff;
    for (let k = 5; k < 8; k++) { const nd = (dir + k) % 6, [nx, ny] = this.nb(p, nd), d = this.dist(nx, ny, tx, ty) & 0xff; if (d < bd) { bd = d; r = nd; } }
    return r;
  },

  // e31f
  pathRec(p: number, dir: number, pts: number, ptr: number, mom: number): void {
    if (p === this.combat.destination) { this.pathEnd(p, dir); return; }
    if (ptr >= MAX_BATTLE_STEPS) return;
    const cur = this.activeShipId, m = btUmin(0x64, (this.inertia(cur) + mom) & 0xffff) & 0xff;
    for (let k = 5; k < 8; k++) {
      if (m < 0x32 && k !== 6) continue;
      const nd = (dir + k) % 6, [nx, ny] = this.nb(p, nd), cost = this.stepCost(cur, nd, dir);
      if (!this.inMap(nx, ny) || (this.combat.terrain[this.mapAt(nx, ny)] & 0xe0) || cost > pts) continue;
      this.combat.candidateRoute[ptr] = (nd) & 255;
      this.pathRec((0x34 * ny + nx) & 0xffff, nd, (pts - cost) & 0xff, ptr + 1, k === 6 ? m : 0);
      this.combat.candidateRoute[ptr] = (0x0f) & 255;
    }
  },

  // e2c9
  pathEnd(p: number, dir: number): void {
    const n = this.turnsIn(), t = this.mv[this.mvAt(p)] & 0x0f;
    if (t === 0x0f) { if (n < this.combat.fewestTurns) { this.copyPath(); this.combat.fewestTurns = (n) & 255; } }
    else if (t === (dir & 0xff)) this.copyPath();
  },

  turnsIn(): number {                                                   // e262
    let prev = this.combat.ship(this.activeShipId).direction, n = 0;
    for (let i = 0; this.combat.candidateRoute[i] < 6; i++) { if (i >= 0x0a) break; if (this.combat.candidateRoute[i] !== prev) n++; prev = this.combat.candidateRoute[i]; }
    return n;
  },

  copyPath(): void { for (let i = 0; i < 0x0a; i++) this.combat.route[i] = (this.combat.candidateRoute[i]) & 255; },
   // e2a4

  // a2a7
  async cpuAttack(): Promise<void> {
    const cur = this.activeShipId;
    if (!this.alive(cur) || !(this.mv[this.mvAt(this.combat.ship(cur).cell)] & 0x80)) return;
    const r = this.pickCpuTarget();
    if (r === 1) await this.gunnery(this.combat.cpuTargetId);
    else if (r === 2) await this.board(this.combat.cpuTargetId);
  },

  // eaad
  pickCpuTarget(): number {
    const cur = this.activeShipId;
    if (this.combat.ship(cur).orders & 0x80) { const r = this.canHit(this.combat.ship(cur).targetId); if (r) { this.combat.cpuTargetId = (this.combat.ship(cur).targetId) & 65535; return r; } }
    let E = this.enemySide(cur);
    for (let k = 0; k < 2; k++, E += 2) for (let T = this.combat.fleet(E).flagshipId; T; T = this.combat.ship(T).nextShipId) { const r = this.canHit(T); if (r) { this.combat.cpuTargetId = (T) & 65535; return r; } }
    return 0;
  },

  // ea34
  canHit(T: number): number {
    if (!this.alive(T)) return 0;
    const cur = this.activeShipId, [x, y] = this.pos(T), [cx, cy] = this.pos(cur);
    const gun = (): number => this.inRange(cur, cx, cy, x, y, this.combat.ship(cur).direction), adj = (): boolean => (this.dist(cx, cy, x, y) & 0xff) === 1;
    if (this.combat.ship(cur).orders & 0x10) return gun() ? 1 : adj() ? 2 : 0;
    return adj() ? 2 : gun() ? 1 : 0;
  },
} satisfies ThisType<NavalBattle>;

export type CpuMethods = typeof cpuMethods;
