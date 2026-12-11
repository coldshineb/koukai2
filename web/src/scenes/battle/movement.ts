// scenes/battle/movement.ts — NavalBattle: 空间寻路、移动范围与船只移动
// 这组方法由 battle.ts 的 mixinMethods 挂到 NavalBattle.prototype 上； 方法里的 this 即 NavalBattle（ThisType）。
import type { NavalBattle } from "../battle.ts";
import { MessageId } from "../../text/message_ids.ts";
import { personByRef, shipSlotByRef } from "../../model/world_helpers.ts";
import { MAX_BATTLE_STEPS } from "../../model/battle_state.ts";
import { HEX_NEIGHBORS } from "../../data/battle_data.ts";

export const movementMethods = {

  // 方向表 (6 × 3 word: dx、偶数栏 dy、奇数栏 dy): 位置 p 往方向 d 的邻格 (栏, 列)
  nb(p: number, d: number): [number, number] {
    p = p; const x = p % 0x34, y = Math.trunc(p / 0x34);
    const neighbor = HEX_NEIGHBORS[d];
    return [x + neighbor.dx, y + (x % 2 === 0 ? neighbor.evenColumnDy : neighbor.oddColumnDy)];
  },

  abil(B: number, k: number): number { return personByRef(this.m, this.combat.ship(B).captainRef).getStats(k); },

  // 惯性: s = (转向 × 船长 +1d) / 200 (有号), min(100, s + (船长 +24 × s) / 15)
  inertia(B: number): number {
    const m = this.m, S = shipSlotByRef(m, this.combat.ship(B).slotRef), P = personByRef(m, this.combat.ship(B).captainRef);
    const turnPower = Math.trunc((S.turn * this.abil(B, 1)) / 200);
    return Math.min(0x64, Math.floor((P.navLevel * turnPower) / 15) + turnPower);
  },

  // 移动力
  movePts(B: number): number {
    const m = this.m, S = shipSlotByRef(m, this.combat.ship(B).slotRef), P = personByRef(m, this.combat.ship(B).captainRef);
    let power = Math.floor(((S.propulsion * this.combat.wind.strength) << 3) / 0x96) + 0x14;
    power = Math.floor((power * this.abil(B, 1)) / 0x64);
    const a = Math.min(0x19, Math.floor((P.navLevel * power) / 15) + power);
    return a >= 0x0a ? a : 0x0a;
  },

  // 一步的消耗 (新方向 nd, 原方向 dir)
  stepCost(B: number, nd: number, dir: number): number {
    const S = shipSlotByRef(this.m, this.combat.ship(B).slotRef), w = this.combat.wind.directionCosts[nd];
    if (nd === dir) return Math.floor((S.propulsion * w) / 0x64) + 5;
    if (w < 3) return 5;
    return 0x0a - Math.floor((5 * S.turn) / 0x64);
  },

  // 可到达范围
  reach(B: number, p: number, dir: number, pts: number, mom: number): void {
    this.mvFill(0x0f);
    this.mv[this.mvAt(p)] |= 0x10;
    this.reachRec(B, p, dir, pts, mom);
    for (let d = 5; d < 8; d++) {
      const [nx, ny] = this.nb(p, (d + dir) % 6), q = this.mvAt(ny * 0x34 + nx);
      if (this.mv[q] & 0x10) this.mv[q] |= 0x80;
    }
  },

  // 递归: 惯性' < 50 时只看正前 (方向 + 6)
  reachRec(B: number, p: number, dir: number, pts: number, mom: number): void {
    const m = Math.min(0x64, this.inertia(B) + mom);
    for (let d = 5; d < 8; d++) {
      if (m < 0x32 && d !== 6) continue;
      const nd = (d + dir) % 6, [nx, ny] = this.nb(p, nd), cost = this.stepCost(B, nd, dir), q = ny * 0x34 + nx;
      if (!this.inMap(nx, ny) || (this.combat.terrain[this.mapAt(nx, ny)] & 0xe0) || cost > pts) continue;
      this.mv[this.mvAt(q)] |= 0x10;
      this.reachRec(B, q, nd, pts - cost, d === 6 ? m : 0);
    }
  },

  // 标记图 (战场战术六角框 / 方向标记)
  mark(x: number, y: number, t: number): void {
    this._marks?.set(`${x},${y}`, t);
  },

  showReach(): number {
    const idx = this.combat.routeStep, p = this.combat.routeCells[idx], cx = p % 0x34, cy = Math.trunc(p / 0x34);
    let any = 0;
    for (let y = this.combat.camera.y; this.combat.camera.y + 0x0c > y; y++) for (let x = this.combat.camera.x; this.combat.camera.x + 0x0d > x; x++) {
      const d = this.dist(cx, cy, x, y), v = this.mv[this.mvAt(y * 0x34 + x)];
      if (!(v & 0x10) || !d) continue;
      if (v & 0x80) { this.mark(x, y, 1); any = 1; } else this.mark(x, y, 2);
    }
    for (let i = 1; i <= this.combat.routeStep; i++) {
      const q = this.combat.routeCells[i];
      this.mark(q % 0x34, Math.trunc(q / 0x34), this.combat.routeDirections[i] | 0x80);
    }
    this.markTargets();
    return any;
  },

  markTargets(): number {
    const idx = this.combat.routeStep, p = this.combat.routeCells[idx], x = p % 0x34, y = Math.trunc(p / 0x34), dir = this.combat.routeDirections[idx];
    const cur = this.activeShipId;
    let E = this.enemySide(cur), r = 0;
    for (let k = 0; k < 2; k++, E += 2) for (let ship = this.combat.fleet(E).flagshipId; ship; ship = this.combat.ship(ship).nextShipId) {
      if (!this.alive(ship) || (this.combat.ship(ship).orders & 0x40)) continue;
      const [ex, ey] = this.pos(ship), q = this.mvAt(this.combat.ship(ship).cell);
      if (this.inRange(cur, x, y, ex, ey, dir)) { if (this.inView(ex, ey)) this.mark(ex, ey, 3); this.mv[q] |= 0x42; r = 1; }
      if (this.dist(x, y, ex, ey) === 1) { if (this.inView(ex, ey)) this.mark(ex, ey, 4); this.mv[q] |= 0x41; r = 1; }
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
    const init = (p % 0x34) + (Math.trunc(p / 0x34) - cam.y) * 0x0d - cam.x;
    this._pickActive = true;
    let r: number;
    try {
      r = await this.c.cellSel!.selectBattleCell(init, (cam.x & 1) === 1, cur => { this._pickCursor = cur; this.c.scr.dirty = true; });
    } finally {
      this._pickActive = false;
    }
    if (r < 0) return -1;
    return (Math.floor(r / 0x0d) + cam.y) * 0x34 + r % 0x0d + cam.x;
  },

  // 选方向
  async pickDir(): Promise<number> {
    const idx = this.combat.routeStep, p = this.combat.routeCells[idx], dir = this.combat.routeDirections[idx];
    for (;;) {
      const c = await this.pickCell();
      if (c === -1) return 0xff;
      if (this.combat.routeCells[this.combat.routeStep] === c) return 0x80;
      for (let d = 5; d < 8; d++) {
        const nd = (dir + d) % 6, [nx, ny] = this.nb(p, nd), q = ny * 0x34 + nx;
        if (q === c && (this.mv[this.mvAt(q)] & 0x80)) return nd;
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
      for (let i = 0; i < 0x0a; i++) this.combat.route[i] = 0x0f;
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
        if (pickedDirection === 0xff) { this.msgArea(); this.redraw(); break; }
        this.msgArea(); this.redraw();
        if (pickedDirection === 0x80) {
          this.combat.route[this.combat.routeStep] = 0x0f;
          this.combat.routeStep = this.combat.routeStep - Math.min(1, this.combat.routeStep);
          continue;
        }
        idx = this.combat.routeStep;
        const r = pickedDirection, [nx, ny] = this.nb(this.combat.routeCells[idx], r);
        this.combat.routeCells[1 + idx] = ny * 0x34 + nx;
        this.combat.routeDirections[1 + idx] = pickedDirection;
        if (this.combat.routeDirections[idx] !== pickedDirection) setMom(this.combat.routeStep + 1, 0);
        else { const s = this.combat.routeStep; B = this.activeShipId; setMom(s + 1, Math.min(0x64, this.inertia(B) + mom(s))); }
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
      else this.combat.ship(B).momentum = Math.min(0x64, this.inertia(B) + this.combat.ship(B).momentum);
      await this.stepShip(moved);
    }
  },

  async stepShip(moved: number): Promise<void> {
    const B = this.activeShipId, p = this.combat.ship(B).cell, x = p % 0x34, y = Math.trunc(p / 0x34);
    const [nx, ny] = moved ? this.nb(p, this.combat.ship(B).direction) : [x, y];
    this.combat.ship(B).cell = 0x34 * ny + nx;
    this.drawShip(this.activeShipId);
    await this.c.sys.waitTicks(8);
    const o = this.mapAt(x, y), a = this.combat.terrain[o] & 0xe0;
    this.combat.terrain[o] &= 0x1f;
    const n = this.mapAt(nx, ny);
    this.combat.terrain[n] &= 0x1f; this.combat.terrain[n] |= a;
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
      if (this.inMap(nx, ny)) this.mv[this.mvAt(ny * 0x34 + nx)] |= 0x90;
    }
    this.showReach();
    this.msgArea(); this.c.message!(MessageId.BattleChooseDirection);
    const r = await this.pickDir();
    if (r & 0x80) { this.msgArea(); this.redraw(); return 0; }
    B = this.activeShipId; this.combat.ship(B).direction = r; this.combat.ship(B).momentum = 0;
    this.msgArea(); this.redraw();
    await this.stepShip(0);
    await this.scrollTo();
    return 1;
  },
} satisfies ThisType<NavalBattle>;

export type MovementMethods = typeof movementMethods;
