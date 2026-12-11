// scenes/battle/cpu.ts — NavalBattle: 回合主循环与电脑方 AI
// 这组方法由 battle.ts 的 mixinMethods 挂到 NavalBattle.prototype 上； 方法里的 this 即 NavalBattle（ThisType）。
import type { NavalBattle } from "../battle.ts";
import { shipSlotByRef } from "../../model/world_helpers.ts";
import { BATTLE_CELLS, MAX_BATTLE_STEPS, ShipOrder, BattleCell, MoveCell, NO_DIRECTION, BATTLE_WIDTH, BATTLE_HEIGHT, BATTLE_NIGHTFALL, MAX_MOMENTUM, TURN_MOMENTUM } from "../../model/battle_state.ts";
import { BattleEndReason } from "./types.ts";

/** 找最好的格子前的初始值：分数、距离都不会超过 255 */
const UNSET = 0xff;

export const cpuMethods = {

  // 主循环
  async mainLoop(): Promise<void> {
    const rt = this.c.rt!;
    while (rt.time < BATTLE_NIGHTFALL) {
      for (let k = 0; k < 4; k++) { const E = k + 1; this.combat.fleet(E).currentShipId = this.combat.fleet(E).flagshipId; }
      for (let round = 0; round < 10; round++) {
        for (let k = 0; k < 4; k++) {
          this.combat.activeFleetId = k + 1;
          this.combat.activeShipId = this.combat.fleet(k + 1).currentShipId;
          if (!(await this.turn())) return;
        }
      }
      rt.time = rt.time + 1;
    }
    this.endReason = BattleEndReason.Nightfall;
  },

  // 一方行动
  async turn(): Promise<number> {
    let keepGoing = 1;
    if (this.c.palette!.ending || this.endReason) return 0;
    const B = this.activeShipId;
    if (!B) return keepGoing;
    const S = shipSlotByRef(this.m, this.combat.ship(B).slotRef);
    if (S.durability && S.crew && !(this.combat.ship(B).orders & ShipOrder.OUT)) {
      const E = this.activeFleetId;
      if (this.combat.fleet(E).fleetRef === this.heroFleet && this.combat.fleet(E).flagshipId === B) keepGoing = await this.playerTurn();
      else keepGoing = await this.cpuTurn();
    }
    this.combat.fleet(this.activeFleetId).currentShipId = this.combat.ship(this.activeShipId).nextShipId;
    this.status();
    await this.c.sys.waitTicks(8);
    return keepGoing;
  },

  async cpuTurn(): Promise<number> {
    const cur = this.activeShipId;
    if (!this.alive(cur)) return 1;
    if (!this.flagHealthy()) this.combat.ship(cur).orders |= ShipOrder.RETREAT;
    this.cpuMaps();
    this.cpuGoal();
    this.cpuPath();
    await this.runPath();
    await this.cpuAttack();
    return this.endCheck();
  },

  // 本方旗舰健全: 水手 > 船型 +12 × 4 / 10 (有号)、耐久 > 最大耐久 × 4 / 10 (取低字节)、未沉
  flagHealthy(): 0 | 1 {
    const B = this.combat.fleet(this.activeFleetId).flagshipId, S = shipSlotByRef(this.m, this.combat.ship(B).slotRef), R = this.m.ship(S.ship);
    if (Math.trunc((R.maxCrew << 2) / 10) >= S.crew) return 0;
    if (Math.trunc((S.maxDurability << 2) / 10) >= S.durability) return 0;
    return this.combat.ship(B).orders & ShipOrder.OUT ? 0 : 1;
  },

  distTo(B: number, x: number, y: number): number {
    const [bx, by] = this.pos(B);
    return this.dist(bx, by, x, y);
  },

  cpuMaps(): void {
    this.mvFill(NO_DIRECTION); this.mv3.fill(0, 0, BATTLE_CELLS); this.mv2.fill(0, 0, BATTLE_CELLS);
    const cur = this.activeShipId, pts = this.movePts(cur), [x, y] = this.pos(cur), dir = this.combat.ship(cur).direction;
    this.mv[this.mvAt(this.combat.ship(cur).cell)] |= MoveCell.REACHABLE;
    this.threat();
    for (let k = 5; k < 8; k++) this.attackVal(x, y, (dir + k) % 6);
    this.cpuReach(this.combat.ship(cur).cell, dir, pts, this.combat.ship(cur).momentum);
    this.allyBlock();
  },

  threat(): void {
    let E = this.enemySide(this.activeShipId);
    for (let k = 0; k < 2; k++, E += 2)
      for (let B = this.combat.fleet(E).flagshipId; B; B = this.combat.ship(B).nextShipId) {
        const [x, y] = this.pos(B);
        for (let yy = y - 5; yy <= y + 5; yy++) for (let xx = x - 5; xx <= x + 5; xx++) {
          if (!this.inMap(xx, yy)) continue;
          const i = this.mvAt(BATTLE_WIDTH * yy + xx), d = this.dist(x, y, xx, yy);
          if (!d) continue;
          if (this.inRange(B, x, y, xx, yy, this.combat.ship(B).direction)) this.mv2[i] += (this.combat.ship(B).hitByDistance[(d) - 1] ?? 0);
          if (d === 1) this.mv2[i] += this.combat.ship(B).power;
        }
      }
  },

  attackVal(x: number, y: number, dir: number): void {
    const cur = this.activeShipId, f = this.combat.ship(cur).orders;
    if (!(f & (ShipOrder.OFFENSIVE | ShipOrder.ATTACK))) return;
    const g = f & ShipOrder.GUNNERY ? 2 : 1, b = f & ShipOrder.GUNNERY ? 1 : 2, i = this.mvAt(BATTLE_WIDTH * y + x);
    let E = this.enemySide(cur);
    for (let k = 0; k < 2; k++, E += 2)
      for (let T = this.combat.fleet(E).flagshipId; T; T = this.combat.ship(T).nextShipId) {
        const [tx, ty] = this.pos(T), d = this.dist(x, y, tx, ty);
        if (this.inRange(cur, x, y, tx, ty, dir)) {
          const v = (this.combat.ship(T).hitByDistance[(d) - 1] ?? 0) * g;
          if (v >= this.mv3[i]) { this.mv3[i] = v; this.mv[i] = dir | MoveCell.MARKED; }
        }
        if (d === 1) {
          const v = this.combat.ship(T).power * b;
          if (v >= this.mv3[i]) { this.mv3[i] = v; this.mv[i] = dir | MoveCell.MARKED; }
        }
      }
  },

  cpuReach(p: number, dir: number, pts: number, mom: number): void {
    const cur = this.activeShipId, m = Math.min(MAX_MOMENTUM, this.inertia(cur) + mom);
    for (let k = 5; k < 8; k++) {
      if (m < TURN_MOMENTUM && k !== 6) continue;
      const nd = (k + dir) % 6, [nx, ny] = this.nb(p, nd), cost = this.stepCost(cur, nd, dir);
      if (!this.inMap(nx, ny) || (this.combat.terrain[this.mapAt(nx, ny)] & BattleCell.OCCUPIED) || cost > pts) continue;
      this.attackVal(nx, ny, nd);
      this.mv[this.mvAt(p)] |= MoveCell.REACHABLE;
      this.cpuReach(BATTLE_WIDTH * ny + nx, nd, pts - cost, k === 6 ? m : 0);
    }
  },

  allyBlock(): void {
    const cur = this.activeShipId;
    let E = 1 + (this.side(cur) & 1);
    for (let k = 0; k < 2; k++, E += 2) for (let B = this.combat.fleet(E).flagshipId; B; B = this.combat.ship(B).nextShipId) this.allyCells(B);
  },

  allyCells(B: number): void {
    if (!this.alive(B)) return;
    const cur = this.activeShipId, [x, y] = this.pos(B), [cx, cy] = this.pos(cur);
    let free = 0, n = 0;
    for (let d = 0; d < 6; d++) {
      const [nx, ny] = this.nb(BATTLE_WIDTH * y + x, d), cell = BATTLE_WIDTH * ny + nx;
      if (!this.inMap(nx, ny)) continue;
      if ((this.combat.terrain[this.mapAt(nx, ny)] & BattleCell.OCCUPIED) && !(nx === cx && ny === cy)) n++;
      else free = cell;
      if (this.combat.ship(B).direction === d && (this.mv[this.mvAt(cell)] & MoveCell.REACHABLE)) this.mv[this.mvAt(cell)] = NO_DIRECTION;
    }
    if (n === 5 && (this.mv[this.mvAt(free)] & MoveCell.REACHABLE)) this.mv[this.mvAt(free)] = NO_DIRECTION;
  },

  // 目的地
  cpuGoal(): void {
    const f = this.combat.ship(this.activeShipId).orders & ShipOrder.MOVE_MASK;
    if (f < 2) this.goalSafe();
    else if (f < 4) { const cur = this.activeShipId, T = this.combat.ship(cur).orders & ShipOrder.HAS_TARGET ? this.combat.ship(cur).targetId : this.combat.fleet(this.enemySide(cur)).flagshipId; this.approach(...this.pos(T)); }
    else if (f < 6) this.goalGuard();
    else if (f < 8) this.approach(...this.pos(this.combat.fleet(this.activeFleetId).flagshipId));
    else this.goalFlee();
  },

  goalSafe(): void {
    const cur = this.activeShipId;
    let bt = UNSET, bd = 0, bestX = 0, bestY = 0;
    for (let y = 0; y < BATTLE_HEIGHT; y++) for (let x = 0; x < BATTLE_WIDTH; x++) {
      const i = y * BATTLE_WIDTH + x;
      if (!(this.mv[i] & MoveCell.REACHABLE)) continue;
      const d = this.distTo(cur, x, y), t = this.mv2[i];
      if (t < bt || (t === bt && bd < d)) { bestX = x; bestY = y; bd = d; bt = t; }
    }
    this.combat.destination = bestY * BATTLE_WIDTH + bestX;
  },

  approach(tx: number, ty: number): void {
    const cur = this.activeShipId;
    let b9 = 0, b8 = 0, b7 = UNSET, bestX = 0, bestY = 0;
    for (let y = 0; y < BATTLE_HEIGHT; y++) for (let x = 0; x < BATTLE_WIDTH; x++) {
      const i = y * BATTLE_WIDTH + x;
      if (!(this.mv[i] & MoveCell.REACHABLE)) continue;
      const d2 = Math.max(this.dist(x, y, tx, ty), this.combat.ship(cur).range), d4 = this.distTo(cur, x, y), v3 = this.mv3[i];
      const a = Math.floor((((12 - Math.min(d2, 10)) * b8) * 10) / 100);
      const b1 = Math.trunc((a + 9) / 10) * 10;
      if (d2 < b7 || (d2 === b7 && (b1 < v3 || (b1 === v3 && b9 < d4)))) { bestX = x; bestY = y; b8 = v3; b7 = d2; b9 = d4; }
    }
    this.combat.destination = bestY * BATTLE_WIDTH + bestX;
  },

  goalGuard(): void {
    const cur = this.activeShipId, [fx, fy] = this.pos(this.combat.fleet(this.activeFleetId).flagshipId);
    let b7 = UNSET, b8 = UNSET, b9 = 0, bestX = 0, bestY = 0;
    for (let y = 0; y < BATTLE_HEIGHT; y++) for (let x = 0; x < BATTLE_WIDTH; x++) {
      const i = y * BATTLE_WIDTH + x;
      if (!(this.mv[i] & MoveCell.REACHABLE)) continue;
      const d2 = this.dist(x, y, fx, fy), d4 = this.distTo(cur, x, y), v3 = this.mv2[i];
      const a = Math.floor(((Math.min(d2, 10) * b8) * 10) / 100);
      const b1 = Math.trunc((a + 9) / 10) * 10;
      if (b7 > d2 || (b7 === d2 && (b1 > v3 || (b1 === v3 && b9 < d4)))) { bestX = x; bestY = y; b8 = v3; b7 = d2; b9 = d4; }
    }
    this.combat.destination = bestY * BATTLE_WIDTH + bestX;
  },

  goalFlee(): void {
    const cur = this.activeShipId, [x0, y0] = this.pos(cur);
    if (this.edgeSea(x0, y0)) { this.leaveField(cur); return; }
    let be = 0, bex = 0, bey = 0;
    const o = { best: UNSET, x: 0, y: 0 };
    for (let y = 0; y < BATTLE_HEIGHT; y++) for (let x = 0; x < BATTLE_WIDTH; x++) {
      if (!(this.mv[y * BATTLE_WIDTH + x] & MoveCell.REACHABLE)) continue;
      const d = this.distTo(cur, x, y);
      if (this.edgeSea(x, y)) { if (be < d) { bex = x; bey = y; be = d; } }
      else this.corner(x, y, o);
    }
    const tx = be ? bex : o.x, ty = be ? bey : o.y;
    this.combat.destination = ty * BATTLE_WIDTH + tx;
  },

  corner(x: number, y: number, o: { best: number; x: number; y: number }): void {
    const P: Array<[number, number]> = [
      [0, 0], [51, 0], [0, 47], [51, 47], [25, 0], [26, 0], [0, 23], [0, 24], [51, 23], [51, 24], [25, 47], [26, 47],
    ];
    for (const [tx, ty] of P) { const d = this.dist(x, y, tx, ty); if (d < o.best && !(this.combat.terrain[this.mapAt(tx, ty)] & BattleCell.BLOCKED)) { o.x = x; o.y = y; o.best = d; } }
  },

  cpuPath(): void {
    for (let i = 0; i < MAX_BATTLE_STEPS; i++) { this.combat.route[i] = NO_DIRECTION; this.combat.candidateRoute[i] = NO_DIRECTION; }
    const cur = this.activeShipId, pts = this.movePts(cur);
    this.combat.fewestTurns = NO_DIRECTION;
    if (this.combat.ship(cur).cell === this.combat.destination) this.combat.route[0] = this.faceDir();
    else this.pathRec(this.combat.ship(cur).cell, this.combat.ship(cur).direction, pts, 0, this.combat.ship(cur).momentum);
  },

  faceDir(): number {
    const cur = this.activeShipId, v = this.mv[this.mvAt(this.combat.ship(cur).cell)];
    if (v & MoveCell.MARKED) return v & MoveCell.DIR_MASK;
    const T = this.combat.ship(cur).orders & ShipOrder.HAS_TARGET ? this.combat.ship(cur).targetId : this.combat.fleet(this.enemySide(cur)).flagshipId;
    const [tx, ty] = this.pos(T), dir = this.combat.ship(cur).direction, p = this.combat.ship(cur).cell;
    let bd = UNSET, r = UNSET;
    for (let k = 5; k < 8; k++) { const nd = (dir + k) % 6, [nx, ny] = this.nb(p, nd), d = this.dist(nx, ny, tx, ty); if (d < bd) { bd = d; r = nd; } }
    return r;
  },

  pathRec(p: number, dir: number, pts: number, ptr: number, mom: number): void {
    if (p === this.combat.destination) { this.pathEnd(p, dir); return; }
    if (ptr >= MAX_BATTLE_STEPS) return;
    const cur = this.activeShipId, m = Math.min(MAX_MOMENTUM, this.inertia(cur) + mom);
    for (let k = 5; k < 8; k++) {
      if (m < TURN_MOMENTUM && k !== 6) continue;
      const nd = (dir + k) % 6, [nx, ny] = this.nb(p, nd), cost = this.stepCost(cur, nd, dir);
      if (!this.inMap(nx, ny) || (this.combat.terrain[this.mapAt(nx, ny)] & BattleCell.OCCUPIED) || cost > pts) continue;
      this.combat.candidateRoute[ptr] = nd;
      this.pathRec(BATTLE_WIDTH * ny + nx, nd, pts - cost, ptr + 1, k === 6 ? m : 0);
      this.combat.candidateRoute[ptr] = NO_DIRECTION;
    }
  },

  pathEnd(p: number, dir: number): void {
    const n = this.turnsIn(), t = this.mv[this.mvAt(p)] & MoveCell.DIR_MASK;
    if (t === NO_DIRECTION) { if (n < this.combat.fewestTurns) { this.copyPath(); this.combat.fewestTurns = n; } }
    else if (t === dir) this.copyPath();
  },

  turnsIn(): number {
    let prev = this.combat.ship(this.activeShipId).direction, n = 0;
    for (let i = 0; this.combat.candidateRoute[i] < 6; i++) { if (i >= MAX_BATTLE_STEPS) break; if (this.combat.candidateRoute[i] !== prev) n++; prev = this.combat.candidateRoute[i]; }
    return n;
  },

  copyPath(): void { for (let i = 0; i < MAX_BATTLE_STEPS; i++) this.combat.route[i] = this.combat.candidateRoute[i]; },

  async cpuAttack(): Promise<void> {
    const cur = this.activeShipId;
    if (!this.alive(cur) || !(this.mv[this.mvAt(this.combat.ship(cur).cell)] & MoveCell.MARKED)) return;
    const r = this.pickCpuTarget();
    if (r === 1) await this.gunnery(this.combat.cpuTargetId);
    else if (r === 2) await this.board(this.combat.cpuTargetId);
  },

  pickCpuTarget(): number {
    const cur = this.activeShipId;
    if (this.combat.ship(cur).orders & ShipOrder.HAS_TARGET) { const r = this.canHit(this.combat.ship(cur).targetId); if (r) { this.combat.cpuTargetId = this.combat.ship(cur).targetId; return r; } }
    let E = this.enemySide(cur);
    for (let k = 0; k < 2; k++, E += 2) for (let T = this.combat.fleet(E).flagshipId; T; T = this.combat.ship(T).nextShipId) { const r = this.canHit(T); if (r) { this.combat.cpuTargetId = T; return r; } }
    return 0;
  },

  canHit(T: number): number {
    if (!this.alive(T)) return 0;
    const cur = this.activeShipId, [x, y] = this.pos(T), [cx, cy] = this.pos(cur);
    const gun = (): number => this.inRange(cur, cx, cy, x, y, this.combat.ship(cur).direction), adj = (): boolean => this.dist(cx, cy, x, y) === 1;
    if (this.combat.ship(cur).orders & ShipOrder.GUNNERY) return gun() ? 1 : adj() ? 2 : 0;
    return adj() ? 2 : gun() ? 1 : 0;
  },
} satisfies ThisType<NavalBattle>;

export type CpuMethods = typeof cpuMethods;
