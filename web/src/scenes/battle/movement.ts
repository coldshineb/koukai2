// scenes/battle/movement.ts — NavalBattle: 空间寻路、移动范围与船只移动
// 这组方法由 battle.ts 的 mixinMethods 挂到 NavalBattle.prototype 上； 方法里的 this 即 NavalBattle（ThisType）。
import type { NavalBattle } from "../battle.ts";
import { MessageId } from "../../text/message_ids.ts";
import { personByRef, shipSlotByRef } from "../../model/world_helpers.ts";
import { MAX_BATTLE_STEPS, ShipOrder, BattleCell, MoveCell, ROUTE_MARK, DirPick, NO_DIRECTION, BATTLE_WIDTH, BATTLE_VIEW_COLS, BATTLE_VIEW_ROWS, MAX_MOMENTUM, TURN_MOMENTUM } from "../../model/battle_state.ts";
import { HEX_NEIGHBORS } from "../../data/battle_data.ts";

export const movementMethods = {

  // 方向表 (6 × 3 word: dx、偶数栏 dy、奇数栏 dy): 位置 p 往方向 d 的邻格 (栏, 列)
  nb(p: number, d: number): [number, number] {
    p = p; const x = p % BATTLE_WIDTH, y = Math.trunc(p / BATTLE_WIDTH);
    const neighbor = HEX_NEIGHBORS[d];
    return [x + neighbor.dx, y + (x % 2 === 0 ? neighbor.evenColumnDy : neighbor.oddColumnDy)];
  },

  abil(B: number, k: number): number { return personByRef(this.m, this.combat.ship(B).captainRef).getStats(k); },

  // 惯性: s = (转向 × 船长 +1d) / 200 (有号), min(100, s + (船长 +24 × s) / 15)
  inertia(B: number): number {
    const m = this.m, S = shipSlotByRef(m, this.combat.ship(B).slotRef), P = personByRef(m, this.combat.ship(B).captainRef);
    const turnPower = Math.trunc((S.turn * this.abil(B, 1)) / 200);
    return Math.min(MAX_MOMENTUM, Math.floor((P.navLevel * turnPower) / 15) + turnPower);
  },

  // 移动力
  movePts(B: number): number {
    const m = this.m, S = shipSlotByRef(m, this.combat.ship(B).slotRef), P = personByRef(m, this.combat.ship(B).captainRef);
    let power = Math.floor(((S.propulsion * this.combat.wind.strength) << 3) / 150) + 20;
    power = Math.floor((power * this.abil(B, 1)) / 100);
    const a = Math.min(25, Math.floor((P.navLevel * power) / 15) + power);
    return a >= 10 ? a : 10;
  },

  // 一步的消耗 (新方向 nd, 原方向 dir)
  stepCost(B: number, nd: number, dir: number): number {
    const S = shipSlotByRef(this.m, this.combat.ship(B).slotRef), w = this.combat.wind.directionCosts[nd];
    if (nd === dir) return Math.floor((S.propulsion * w) / 100) + 5;
    if (w < 3) return 5;
    return 10 - Math.floor((5 * S.turn) / 100);
  },

  // 可到达范围
  reach(B: number, p: number, dir: number, pts: number, mom: number): void {
    this.mvFill(NO_DIRECTION);
    this.mv[this.mvAt(p)] |= MoveCell.REACHABLE;
    this.reachRec(B, p, dir, pts, mom);
    for (let d = 5; d < 8; d++) {
      const [nx, ny] = this.nb(p, (d + dir) % 6), q = this.mvAt(ny * BATTLE_WIDTH + nx);
      if (this.mv[q] & MoveCell.REACHABLE) this.mv[q] |= MoveCell.MARKED;
    }
  },

  // 递归: 惯性' < 50 时只看正前 (方向 + 6)
  reachRec(B: number, p: number, dir: number, pts: number, mom: number): void {
    const m = Math.min(MAX_MOMENTUM, this.inertia(B) + mom);
    for (let d = 5; d < 8; d++) {
      if (m < TURN_MOMENTUM && d !== 6) continue;
      const nd = (d + dir) % 6, [nx, ny] = this.nb(p, nd), cost = this.stepCost(B, nd, dir), q = ny * BATTLE_WIDTH + nx;
      if (!this.inMap(nx, ny) || (this.combat.terrain[this.mapAt(nx, ny)] & BattleCell.OCCUPIED) || cost > pts) continue;
      this.mv[this.mvAt(q)] |= MoveCell.REACHABLE;
      this.reachRec(B, q, nd, pts - cost, d === 6 ? m : 0);
    }
  },

  // 标记图 (战场战术六角框 / 方向标记)
  mark(x: number, y: number, t: number): void {
    this._marks?.set(`${x},${y}`, t);
  },

  showReach(): number {
    const idx = this.combat.routeStep, p = this.combat.routeCells[idx], cx = p % BATTLE_WIDTH, cy = Math.trunc(p / BATTLE_WIDTH);
    let any = 0;
    for (let y = this.combat.camera.y; this.combat.camera.y + BATTLE_VIEW_ROWS > y; y++) for (let x = this.combat.camera.x; this.combat.camera.x + BATTLE_VIEW_COLS > x; x++) {
      const d = this.dist(cx, cy, x, y), v = this.mv[this.mvAt(y * BATTLE_WIDTH + x)];
      if (!(v & MoveCell.REACHABLE) || !d) continue;
      if (v & MoveCell.MARKED) { this.mark(x, y, 1); any = 1; } else this.mark(x, y, 2);
    }
    for (let i = 1; i <= this.combat.routeStep; i++) {
      const q = this.combat.routeCells[i];
      this.mark(q % BATTLE_WIDTH, Math.trunc(q / BATTLE_WIDTH), this.combat.routeDirections[i] | ROUTE_MARK);
    }
    this.markTargets();
    return any;
  },

  markTargets(): number {
    const idx = this.combat.routeStep, p = this.combat.routeCells[idx], x = p % BATTLE_WIDTH, y = Math.trunc(p / BATTLE_WIDTH), dir = this.combat.routeDirections[idx];
    const cur = this.activeShipId;
    let E = this.enemySide(cur), r = 0;
    for (let k = 0; k < 2; k++, E += 2) for (let ship = this.combat.fleet(E).flagshipId; ship; ship = this.combat.ship(ship).nextShipId) {
      if (!this.alive(ship) || (this.combat.ship(ship).orders & ShipOrder.OUT)) continue;
      const [ex, ey] = this.pos(ship), q = this.mvAt(this.combat.ship(ship).cell);
      if (this.inRange(cur, x, y, ex, ey, dir)) { if (this.inView(ex, ey)) this.mark(ex, ey, 3); this.mv[q] |= (MoveCell.TARGET | MoveCell.CAN_SHOOT); r = 1; }
      if (this.dist(x, y, ex, ey) === 1) { if (this.inView(ex, ey)) this.mark(ex, ey, 4); this.mv[q] |= (MoveCell.TARGET | MoveCell.CAN_BOARD); r = 1; }
    }
    return r;
  },

  // 选一格：在视口的 13 × 12 格里选，返回战场格子编号，取消返回 -1
  async pickCell(): Promise<number> {
    if (this._camOverride) {
      this._camOverride = null;
      this.c.scr.dirty = true;
    }
    const cam = this.combat.camera, p = this.combat.routeCells[this.combat.routeStep];
    const init = (p % BATTLE_WIDTH) + (Math.trunc(p / BATTLE_WIDTH) - cam.y) * BATTLE_VIEW_COLS - cam.x;
    this._pickActive = true;
    let r: number;
    try {
      r = await this.c.cellSel!.selectBattleCell(init, (cam.x & 1) === 1, cur => { this._pickCursor = cur; this.c.scr.dirty = true; });
    } finally {
      this._pickActive = false;
    }
    if (r < 0) return -1;
    return (Math.floor(r / BATTLE_VIEW_COLS) + cam.y) * BATTLE_WIDTH + r % BATTLE_VIEW_COLS + cam.x;
  },

  // 选方向
  async pickDir(): Promise<number> {
    const idx = this.combat.routeStep, p = this.combat.routeCells[idx], dir = this.combat.routeDirections[idx];
    for (;;) {
      const c = await this.pickCell();
      if (c === -1) return DirPick.CANCEL;
      if (this.combat.routeCells[this.combat.routeStep] === c) return DirPick.BACK;
      for (let d = 5; d < 8; d++) {
        const nd = (dir + d) % 6, [nx, ny] = this.nb(p, nd), q = ny * BATTLE_WIDTH + nx;
        if (q === c && (this.mv[this.mvAt(q)] & MoveCell.MARKED)) return nd;
      }
    }
  },

  redraw(): void { this._marks.clear(); this.drawShips(); },

  // 移动
  async cmdMove(): Promise<number> {
    if (!(await this.moveSteps())) { if (!(await this.turnInPlace())) return 0; }
    await this.attack();
    return 1;
  },

  // 逐步移动
  async moveSteps(): Promise<number> {
    const momentum = Array(MAX_BATTLE_STEPS + 1).fill(0) as number[];
    const points = Array(MAX_BATTLE_STEPS + 1).fill(0) as number[];
    const mom = (i: number) => momentum[i];
    const setMom = (i: number, v: number) => { momentum[i] = v; };
    const pts = (i: number) => points[i];
    const setPts = (i: number, v: number) => { points[i] = v; };
    let pickedDirection = 0;
    for (;;) {
      for (let i = 0; i < MAX_BATTLE_STEPS; i++) this.combat.route[i] = NO_DIRECTION;
      this.combat.routeStep = 0;
      let B = this.activeShipId;
      this.combat.routeCells[0] = this.combat.ship(B).cell; this.combat.routeDirections[0] = this.combat.ship(B).direction;
      setMom(0, this.combat.ship(B).momentum);
      setPts(0, this.movePts(B));
      for (;;) {
        let idx = this.combat.routeStep;
        this.reach(this.activeShipId, this.combat.routeCells[idx], this.combat.routeDirections[idx], pts(idx), mom(idx));
        if (!this.showReach()) break;
        this.msgArea(); this.c.message!(MessageId.BattleSelectMovement);
        pickedDirection = await this.pickDir();
        if (pickedDirection === DirPick.CANCEL) { this.msgArea(); this.redraw(); break; }
        this.msgArea(); this.redraw();
        if (pickedDirection === DirPick.BACK) {
          this.combat.route[this.combat.routeStep] = NO_DIRECTION;
          this.combat.routeStep = this.combat.routeStep - Math.min(1, this.combat.routeStep);
          continue;
        }
        idx = this.combat.routeStep;
        const r = pickedDirection, [nx, ny] = this.nb(this.combat.routeCells[idx], r);
        this.combat.routeCells[1 + idx] = ny * BATTLE_WIDTH + nx;
        this.combat.routeDirections[1 + idx] = pickedDirection;
        if (this.combat.routeDirections[idx] !== pickedDirection) setMom(this.combat.routeStep + 1, 0);
        else { const s = this.combat.routeStep; B = this.activeShipId; setMom(s + 1, Math.min(MAX_MOMENTUM, this.inertia(B) + mom(s))); }
        const s = this.combat.routeStep;
        setPts(s + 1, pts(s) - this.stepCost(this.activeShipId, pickedDirection, this.combat.routeDirections[s]));
        this.combat.route[this.combat.routeStep] = pickedDirection;
        const old = this.combat.routeStep; this.combat.routeStep = old + 1;
        if (old >= 9) break;
      }
      if (!this.combat.routeStep) return 0;
      this.showReach();
      this.msgArea(); this.c.message!(MessageId.BattleConfirmMovement);
      const ok = await this.confirm();
      this.msgArea(); this.redraw();
      if (ok) {
        this.combat.destination = this.combat.routeCells[this.combat.routeStep];
        await this.runPath();
        await this.scrollTo();
        return this.combat.routeStep;
      }
    }
  },

  async runPath(): Promise<void> {
    const moved = this.combat.ship(this.activeShipId).cell !== this.combat.destination ? 1 : 0;
    for (let step = 0; step < MAX_BATTLE_STEPS && this.combat.route[step] < 6; step++) {
      const B = this.activeShipId, old = this.combat.ship(B).direction;
      this.combat.ship(B).direction = this.combat.route[step];
      if (old !== this.combat.route[step] && moved) this.combat.ship(B).momentum = 0;
      else this.combat.ship(B).momentum = Math.min(MAX_MOMENTUM, this.inertia(B) + this.combat.ship(B).momentum);
      await this.stepShip(moved);
    }
  },

  async stepShip(moved: number): Promise<void> {
    const B = this.activeShipId, p = this.combat.ship(B).cell, x = p % BATTLE_WIDTH, y = Math.trunc(p / BATTLE_WIDTH);
    const [nx, ny] = moved ? this.nb(p, this.combat.ship(B).direction) : [x, y];
    this.combat.ship(B).cell = BATTLE_WIDTH * ny + nx;
    this.drawShip(this.activeShipId);
    await this.c.sys.waitTicks(8);
    const o = this.mapAt(x, y), a = this.combat.terrain[o] & BattleCell.OCCUPIED;
    this.combat.terrain[o] &= BattleCell.TILE_MASK;
    const n = this.mapAt(nx, ny);
    this.combat.terrain[n] &= BattleCell.TILE_MASK; this.combat.terrain[n] |= a;
  },

  async scrollTo(): Promise<void> {
    this._camOverride = null;
    const ox = this.combat.camera.x, oy = this.combat.camera.y;
    this.viewFor(this.activeShipId);
    const tx = this.combat.camera.x, ty = this.combat.camera.y;
    this.combat.camera.x = ox; this.combat.camera.y = oy;
    while (this.combat.camera.x !== tx || this.combat.camera.y !== ty) {
      if (this.combat.camera.x !== tx) this.combat.camera.x = this.combat.camera.x < tx ? this.combat.camera.x + 1 : this.combat.camera.x - 1;
      if (this.combat.camera.y !== ty) this.combat.camera.y = this.combat.camera.y < ty ? this.combat.camera.y + 1 : this.combat.camera.y - 1;
      await this.c.sys.waitTicks(4);
      this.redraw();
    }
  },

  // 原地转向
  async turnInPlace(): Promise<number> {
    let B = this.activeShipId;
    this.combat.routeStep = 0; this.combat.routeCells[0] = this.combat.ship(B).cell; this.combat.routeDirections[0] = this.combat.ship(B).direction;
    this.mvFill(0);
    const p = this.combat.ship(B).cell, dir = this.combat.ship(B).direction;
    for (let d = 5; d < 8; d += 2) {
      const [nx, ny] = this.nb(p, (dir + d) % 6);
      if (this.inMap(nx, ny)) this.mv[this.mvAt(ny * BATTLE_WIDTH + nx)] |= (MoveCell.REACHABLE | MoveCell.MARKED);
    }
    this.showReach();
    this.msgArea(); this.c.message!(MessageId.BattleChooseDirection);
    const r = await this.pickDir();
    if (r === DirPick.BACK || r === DirPick.CANCEL) { this.msgArea(); this.redraw(); return 0; }
    B = this.activeShipId; this.combat.ship(B).direction = r; this.combat.ship(B).momentum = 0;
    this.msgArea(); this.redraw();
    await this.stepShip(0);
    await this.scrollTo();
    return 1;
  },
} satisfies ThisType<NavalBattle>;

export type MovementMethods = typeof movementMethods;
