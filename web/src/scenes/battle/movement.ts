// scenes/battle/movement.ts — NavalBattle: 空间寻路、移动范围与船只移动
// 这组方法由 battle.ts 的 mixinMethods 挂到 NavalBattle.prototype 上； 方法里的 this 即 NavalBattle（ThisType）。
import type { NavalBattle } from "../battle.ts";
import { MessageId } from "../../text/message_ids.ts";
import { personByRef, shipSlotByRef } from "../../model/world_helpers.ts";
import { MAX_BATTLE_STEPS } from "../../model/battle_state.ts";
import { HEX_NEIGHBORS } from "../../data/battle_data.ts";
import { btS16, btUmin } from "./util.ts";

export const movementMethods = {

  // DS:9c06 方向表 (6 × 3 word: dx、偶数栏 dy、奇数栏 dy): 位置 p 往方向 d 的邻格 (栏, 列)
  nb(p: number, d: number): [number, number] {
    p = btS16(p); const x = p % 0x34, y = Math.trunc(p / 0x34);
    const neighbor = HEX_NEIGHBORS[d];
    return [x + neighbor.dx, y + (x % 2 === 0 ? neighbor.evenColumnDy : neighbor.oddColumnDy)];
  },

  abil(B: number, k: number): number { return personByRef(this.m, this.combat.ship(B).captainRef).getStats(k); },
               // d419: 船长 +1c + k

  // d745 惯性: s = (转向 × 船长 +1d) / 200 (有号), min(100, s + (船长 +24 × s) / 15)
  inertia(B: number): number {
    const m = this.m, S = shipSlotByRef(m, this.combat.ship(B).slotRef), P = personByRef(m, this.combat.ship(B).captainRef);
    const si = Math.trunc(btS16((S.turn * this.abil(B, 1)) & 0xffff) / 200) & 0xffff;
    return btUmin(0x64, (Math.floor(((P.navLevel * si) & 0xffff) / 15) + si) & 0xffff);
  },

  // d792 移动力
  movePts(B: number): number {
    const m = this.m, S = shipSlotByRef(m, this.combat.ship(B).slotRef), P = personByRef(m, this.combat.ship(B).captainRef);
    let si = Math.floor((((S.propulsion * this.combat.wind.strength) << 3) & 0xffff) / 0x96) + 0x14;
    si = Math.floor(((si * this.abil(B, 1)) & 0xffff) / 0x64);
    const a = btUmin(0x19, (Math.floor(((P.navLevel * si) & 0xffff) / 15) + si) & 0xffff);
    return (a >= 0x0a ? a : 0x0a) & 0xff;
  },

  // d6f6 一步的消耗 (新方向 nd, 原方向 dir)
  stepCost(B: number, nd: number, dir: number): number {
    const S = shipSlotByRef(this.m, this.combat.ship(B).slotRef), w = this.combat.wind.directionCosts[nd & 255];
    if ((nd & 0xff) === (dir & 0xff)) return (Math.floor((S.propulsion * w) / 0x64) + 5) & 0xff;
    if (w < 3) return 5;
    return (0x0a - Math.floor((5 * S.turn) / 0x64)) & 0xff;
  },

  // dc3c 可到达范围
  reach(B: number, p: number, dir: number, pts: number, mom: number): void {
    this.mvFill(0x0f);
    this.mv[this.mvAt(p)] |= 0x10;
    this.reachRec(B, p, dir, pts, mom);                                 // db20
    for (let d = 5; d < 8; d++) {
      const [nx, ny] = this.nb(p, (d + dir) % 6), q = this.mvAt((ny * 0x34 + nx) & 0xffff);
      if (this.mv[q] & 0x10) this.mv[q] |= 0x80;
    }
  },

  // db20 递归: 惯性' < 50 时只看正前 (方向 + 6)
  reachRec(B: number, p: number, dir: number, pts: number, mom: number): void {
    const m = btUmin(0x64, (this.inertia(B) + mom) & 0xffff) & 0xff;
    for (let d = 5; d < 8; d++) {
      if (m < 0x32 && d !== 6) continue;                                // d786
      const nd = (d + dir) % 6, [nx, ny] = this.nb(p, nd), cost = this.stepCost(B, nd, dir), q = (ny * 0x34 + nx) & 0xffff;
      if (!this.inMap(nx, ny) || (this.combat.terrain[this.mapAt(nx, ny)] & 0xe0) || cost > pts) continue;
      this.mv[this.mvAt(q)] |= 0x10;
      this.reachRec(B, q, nd, (pts - cost) & 0xff, d === 6 ? m : 0);
    }
  },

  // bd3f 标记图 (战场战术六角框 / 方向标记)
  mark(x: number, y: number, t: number): void {
    this._marks?.set(`${x},${y}`, t);
  },

  // a6f2
  showReach(): number {
    const idx = this.combat.routeStep, p = this.combat.routeCells[idx], cx = p % 0x34, cy = Math.trunc(p / 0x34);
    let any = 0;
    for (let y = this.combat.camera.y; this.combat.camera.y + 0x0c > y; y++) for (let x = this.combat.camera.x; this.combat.camera.x + 0x0d > x; x++) {
      const d = this.dist(cx, cy, x, y) & 0xff, v = this.mv[this.mvAt((y * 0x34 + x) & 0xffff)];
      if (!(v & 0x10) || !d) continue;
      if (v & 0x80) { this.mark(x, y, 1); any = 1; } else this.mark(x, y, 2);
    }
    for (let i = 1; i <= this.combat.routeStep; i++) {
      const q = this.combat.routeCells[i];
      this.mark(q % 0x34, Math.trunc(q / 0x34), this.combat.routeDirections[i] | 0x80);
    }
    this.markTargets();                                                 // a40a
    return any;
  },

  // a40a
  markTargets(): number {
    const idx = this.combat.routeStep, p = this.combat.routeCells[idx], x = p % 0x34, y = Math.trunc(p / 0x34), dir = this.combat.routeDirections[idx];
    const cur = this.activeShipId;
    let E = this.enemySide(cur), r = 0;
    for (let k = 0; k < 2; k++, E += 2) for (let si = this.combat.fleet(E).flagshipId; si; si = this.combat.ship(si).nextShipId) {
      if (!this.alive(si) || (this.combat.ship(si).orders & 0x40)) continue;
      const [ex, ey] = this.pos(si), q = this.mvAt(this.combat.ship(si).cell);
      if (this.inRange(cur, x, y, ex, ey, dir)) { if (this.inView(ex, ey)) this.mark(ex, ey, 3); this.mv[q] |= 0x42; r = 1; }
      if ((this.dist(x, y, ex, ey) & 0xff) === 1) { if (this.inView(ex, ey)) this.mark(ex, ey, 4); this.mv[q] |= 0x41; r = 1; }
    }
    return r;
  },

  // b916 选格用的矩形 (DS:bdcc): 13 × 12 格 + 整个战场
  cellRects(): void {
    const R = this.c.menu!.rects; let di = 0;
    for (let dy = 0; dy < 0x0c; dy++) for (let si = 0; si < 0x0d; si++, di++) {
      const y0 = (((this.combat.camera.x + si) % 2) ? 0x10 : 0) + (dy << 5);
      R[di] = { x0: si << 5, x1: (si << 5) + 0x20, y0, y1: y0 + 0x20 };
    }
    R[di] = { x0: 0, x1: 0x1a0, y0: 0, y1: 0x190 };
  },

  // b99c 选一格
  async pickCell(): Promise<number> {
    if (this._camOverride) {
      this._camOverride = null;
      this.c.scr.dirty = true;
    }
    const menu = this.c.menu!, p = this.combat.routeCells[this.combat.routeStep];
    menu.cur = ((p % 0x34) + (Math.trunc(p / 0x34) - this.combat.camera.y) * 0x0d - this.combat.camera.x) & 0xffff;
    menu.hexX = this.combat.camera.x;                                       // 13e0e 的斜向键读 DS:9bef
    this._pickActive = true;
    let r: number;
    try {
      r = (await menu.customMenu(0x9c, 0x0d, 3)) & 0xff;
    } finally {
      this._pickActive = false;
    }
    if (r === 0xff) return -1;
    return btS16(((Math.floor(r / 0x0d) + this.combat.camera.y) * 0x34 + r % 0x0d + this.combat.camera.x) & 0xffff);
  },

  // ba28 选方向
  async pickDir(): Promise<number> {
    const idx = this.combat.routeStep, p = this.combat.routeCells[idx], dir = this.combat.routeDirections[idx];
    this.cellRects();
    for (;;) {
      const c = await this.pickCell();
      if (c === -1) return 0xff;
      if (this.combat.routeCells[this.combat.routeStep] === c) return 0x80;
      for (let d = 5; d < 8; d++) {
        const nd = (dir + d) % 6, [nx, ny] = this.nb(p, nd), q = btS16((ny * 0x34 + nx) & 0xffff);
        if (q === c && (this.mv[this.mvAt(q)] & 0x80)) return nd;
      }
    }
  },

  redraw(): void { this._marks.clear(); this.drawShips(); },
                // c608 = c5ff + c0ad

  // ad20 移动
  async cmdMove(): Promise<number> {
    if (!(await this.moveSteps())) { if (!(await this.turnInPlace())) return 0; }
    await this.attack();
    return 1;
  },

  // a899 逐步移动
  async moveSteps(): Promise<number> {
    const momentum = Array(MAX_BATTLE_STEPS + 1).fill(0) as number[];
    const points = Array(MAX_BATTLE_STEPS + 1).fill(0) as number[];
    const mom = (i: number) => momentum[i];
    const setMom = (i: number, v: number) => { momentum[i] = v; };
    const pts = (i: number) => points[i];
    const setPts = (i: number, v: number) => { points[i] = v & 255; };
    let pickedDirection = 0;
    for (;;) {
      for (let i = 0; i < 0x0a; i++) this.combat.route[i] = (0x0f) & 255;       // 4c39
      this.combat.routeStep = 0;
      let B = this.activeShipId;
      this.combat.routeCells[0] = (this.combat.ship(B).cell) & 65535; this.combat.routeDirections[0] = (this.combat.ship(B).direction) & 255;
      setMom(0, this.combat.ship(B).momentum);
      setPts(0, this.movePts(B));                                       // d792
      for (;;) {
        let idx = this.combat.routeStep;
        this.reach(this.activeShipId, this.combat.routeCells[idx], this.combat.routeDirections[idx], pts(idx), mom(idx));   // dc3c
        if (!this.showReach()) break;                                   // a6f2
        this.msgArea(); this.c.message!(MessageId.BattleSelectMovement);
        pickedDirection = await this.pickDir();                                 // ba28
        if (pickedDirection === 0xff) { this.msgArea(); this.redraw(); break; }
        this.msgArea(); this.redraw();
        if (pickedDirection === 0x80) {
          this.combat.route[this.combat.routeStep] = (0x0f) & 255;
          this.combat.routeStep = (this.combat.routeStep - btUmin(1, this.combat.routeStep)) & 255;
          continue;
        }
        idx = this.combat.routeStep;
        const r = pickedDirection, [nx, ny] = this.nb(this.combat.routeCells[idx], r);
        this.combat.routeCells[1 + idx] = ((ny * 0x34 + nx) & 0xffff) & 65535;
        this.combat.routeDirections[1 + idx] = (pickedDirection) & 255;
        if (this.combat.routeDirections[idx] !== pickedDirection) setMom(this.combat.routeStep + 1, 0);
        else { const s = this.combat.routeStep; B = this.activeShipId; setMom(s + 1, btUmin(0x64, (this.inertia(B) + mom(s)) & 0xffff) & 0xff); }
        const s = this.combat.routeStep;
        setPts(s + 1, pts(s) - this.stepCost(this.activeShipId, pickedDirection, this.combat.routeDirections[s]));
        this.combat.route[this.combat.routeStep] = (pickedDirection) & 255;
        const old = this.combat.routeStep; this.combat.routeStep = (old + 1) & 255;
        if (old >= 9) break;
      }
      if (!this.combat.routeStep) return 0;
      this.showReach();
      this.msgArea(); this.c.message!(MessageId.BattleConfirmMovement);
      const ok = await this.confirm();                                  // bca4
      this.msgArea(); this.redraw();
      if (ok) {
        this.combat.destination = (this.combat.routeCells[this.combat.routeStep]) & 65535;
        await this.runPath();                                           // a2d5
        await this.scrollTo();                                          // a80a
        return this.combat.routeStep;
      }
    }
  },

  // a2d5
  async runPath(): Promise<void> {
    const di = this.combat.ship(this.activeShipId).cell !== this.combat.destination ? 1 : 0;
    for (let si = 0; si < MAX_BATTLE_STEPS && this.combat.route[si] < 6; si++) {
      const B = this.activeShipId, old = this.combat.ship(B).direction;
      this.combat.ship(B).direction = (this.combat.route[si]) & 255;
      if (old !== this.combat.route[si] && di) this.combat.ship(B).momentum = 0;
      else this.combat.ship(B).momentum = (btUmin(0x64, (this.inertia(B) + this.combat.ship(B).momentum) & 0xffff)) & 255;
      await this.stepShip(di);                                          // c611
    }
  },

  // c611
  async stepShip(moved: number): Promise<void> {
    const B = this.activeShipId, p = this.combat.ship(B).cell, si = p % 0x34, di = Math.trunc(p / 0x34);
    const [nx, ny] = moved ? this.nb(p, this.combat.ship(B).direction) : [si, di];
    this.combat.ship(B).cell = ((0x34 * ny + nx) & 0xffff) & 65535;
    this.drawShip(this.activeShipId);                                    // c05d
    await this.c.sys.waitTicks(8);
    const o = this.mapAt(si, di), a = this.combat.terrain[o] & 0xe0;
    this.combat.terrain[o] &= 0x1f;
    const n = this.mapAt(nx, ny);
    this.combat.terrain[n] &= 0x1f; this.combat.terrain[n] |= a;
  },

  // a80a
  async scrollTo(): Promise<void> {
    this._camOverride = null;
    const ox = this.combat.camera.x, oy = this.combat.camera.y;
    this.viewFor(this.activeShipId);                                     // f7e3
    const tx = this.combat.camera.x, ty = this.combat.camera.y;
    this.combat.camera.x = (ox) & 255; this.combat.camera.y = (oy) & 255;
    while (this.combat.camera.x !== tx || this.combat.camera.y !== ty) {
      if (this.combat.camera.x !== tx) this.combat.camera.x = (this.combat.camera.x < tx ? this.combat.camera.x + 1 : this.combat.camera.x - 1) & 255;
      if (this.combat.camera.y !== ty) this.combat.camera.y = (this.combat.camera.y < ty ? this.combat.camera.y + 1 : this.combat.camera.y - 1) & 255;
      await this.c.sys.waitTicks(4);
      this.redraw();
    }
  },

  // aaac 原地转向
  async turnInPlace(): Promise<number> {
    let B = this.activeShipId;
    this.combat.routeStep = 0; this.combat.routeCells[0] = (this.combat.ship(B).cell) & 65535; this.combat.routeDirections[0] = (this.combat.ship(B).direction) & 255;
    this.mvFill(0);
    const p = this.combat.ship(B).cell, dir = this.combat.ship(B).direction;
    for (let d = 5; d < 8; d += 2) {
      const [nx, ny] = this.nb(p, (dir + d) % 6);
      if (this.inMap(nx, ny)) this.mv[this.mvAt((ny * 0x34 + nx) & 0xffff)] |= 0x90;
    }
    this.showReach();
    this.msgArea(); this.c.message!(MessageId.BattleChooseDirection);
    const r = await this.pickDir();
    if (r & 0x80) { this.msgArea(); this.redraw(); return 0; }
    B = this.activeShipId; this.combat.ship(B).direction = (r) & 255; this.combat.ship(B).momentum = 0;
    this.msgArea(); this.redraw();
    await this.stepShip(0);
    await this.scrollTo();
    return 1;
  },
} satisfies ThisType<NavalBattle>;

export type MovementMethods = typeof movementMethods;
