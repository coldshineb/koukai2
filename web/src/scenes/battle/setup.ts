// scenes/battle/setup.ts — NavalBattle: 进入战斗、编成、战场地图、布阵与画面
// 这组方法由 battle.ts 的 mixinMethods 挂到 NavalBattle.prototype 上； 方法里的 this 即 NavalBattle（ThisType）。
import type { NavalBattle } from "../battle.ts";
import { StorySession, ENV_COMMON, ENV_HERO } from "../../game/story/session.ts";
import { withCombatSession } from "../../game/combat_lifecycle.ts";
import { SEA_FORTRESS_HEX_OFFSETS, isSeaFortressType } from "../../domain/gaiden_fortress.ts";
import { fleetByRef, fleetShipSlot, getWorkState, heroShipSlot, personByRef, shipSlotByRef } from "../../model/world_helpers.ts";
import { CANNON_GUNNERY } from "../../data/battle_data.ts";
import { BattleEndReason } from "./types.ts";

export const setupMethods = {

  // 海战
  run(attacker: number, defender: number, attackerAlly: number, defenderAlly: number): Promise<void> {
    return withCombatSession(this.c, () => this.runEngagement(attacker, defender, attackerAlly, defenderAlly));
  },

  async runEngagement(attacker: number, defender: number, attackerAlly: number, defenderAlly: number): Promise<void> {
    const m = this.m, ws = getWorkState(m), hero = m.globals.hero;
    const enemy = hero === attacker ? defender : attacker;
    ws.commonBattleTarget = enemy; ws.heroBattleTarget = enemy;
    // HDAT.PUT → (移植版已改由 PNG 图集渲染)
    this.endReason = BattleEndReason.Ongoing;
    const ally = { a: attackerAlly, d: defenderAlly };
    await this.allies(attacker, defender, ally);
    const totalDurability = await this.open(attacker, defender, ally.a, ally.d);
    if (this.endReason === 0) await this.mainLoop();
    const other = hero === attacker ? defender : attacker;
    await this.after(totalDurability, other);
    await this.backToSea();
  },

  // 援军: 主角不是海盗 (+31 & 0f ≠ 6) 时, 附近的舰队中, 不是双方指挥者、+2c % 10 ≥ 5 (护卫舰队) 且与某方同国的加入
  async allies(attacker: number, defender: number, ally: { a: number; d: number }): Promise<void> {
    const wm = this.m, near = this.sea.nearAdmirals(2);
    const nA = Math.floor(wm.person(attacker).fleet / 10), nD = Math.floor(wm.person(defender).fleet / 10);
    if ((wm.heroPerson().face & 0x0f) === 6) return;
    for (const p of near) {
      if (p === defender || p === attacker) continue;
      const R = wm.person(p), f = R.fleet;
      if (f % 10 < 5) continue;
      let m: number;
      if (ally.d === 0xff && Math.floor(f / 10) === nD) { ally.d = p; m = 0x30b; }
      else if (ally.a === 0xff && Math.floor(f / 10) === nA) { ally.a = p; m = 0x30c; }
      else continue;
      this.sea.b.beginWideTalk(null);
      this.c.message!(m, R.givenName, R.familyName);
      await this.c.menu!.waitPrompt();
      this.ui.primitives.endTalk();
    }
  },

  // 开战
  async open(attacker: number, defender: number, attackerAlly: number, defenderAlly: number): Promise<number> {
    const palette = this.c.palette!;
    const bgm = this.c.bgm;
    const scr = this.c.scr;
    const ws = getWorkState(this.m);
    this.ui.primitives.setDialog(null);
    this.ui.stage.clearOverlays();
    await palette.fadeBlack();                                          // （先在原海上画面淡黑，避免未初始化的战场层闪现原版 UI）
    scr.clear();                                                        // 清空上一场景残留的图层像素
    bgm.playSong(0x10);
    const totalDurability = this.setup(attacker, defender, attackerAlly, defenderAlly);
    await this.ui.stage.preloadBattleAssets(this);
    this.ui.stage.prepareBattleStage();
    this.drawPanel();
    this._marks.clear();
    this.ui.stage.activateBattleStage(this);
    await this.fadeIn();
    // 剧本: /、 / — 剧本要求时, 不打
    let commonEvent = 0;
    if (!this.c.noEvents) {
      const sc = (this.c.events ??= new StorySession(this.c));
      sc.scene = this.sea;
      const no = (): number => { this.endReason = BattleEndReason.Cancelled; return 0xffff; };
      if ((await sc.check(ENV_HERO, 0xa1, ws.heroBattleTarget)) && !(await sc.run(ENV_HERO))) return no();
      commonEvent = await sc.check(ENV_COMMON, 0xa1, ws.commonBattleTarget);
      if (commonEvent && !(await sc.run(ENV_COMMON))) return no();
    }
    if (ws.commonEvent === 0 && ws.heroEvent === 0) {
      if (await this.parley(commonEvent)) return 0xffff;
    }
    await this.desert();
    this.drawShips();
    this.combat.duelHealth = 100; this.c.duelHealthBalance = 100; this.combat.duelOpponentRef = 0;
    return totalDurability;
  },

  // 编成
  setup(attacker: number, defender: number, attackerAlly: number, defenderAlly: number): number {
    const hero = this.m.globals.hero;
    this.combat.fleet(1).admiralId = attacker; this.combat.fleet(2).admiralId = defender; this.combat.fleet(3).admiralId = attackerAlly; this.combat.fleet(4).admiralId = defenderAlly;
    this.combat.playerAttacks = hero === attacker || hero === attackerAlly ? 1 : 0;
    const totalDurability = this.sides();
    this.makeMap();
    this.place();
    this.viewOrigin();
    return totalDurability;
  },

  // 4 方的舰队: / = 主角方 / 对方 的战力 (舰队 +28) 总和; 返回 非主角方的 Σ 船位 +3
  sides(): number {
    const m = this.m;
    let total = 0; this.combat.enemyStrength = 0; this.combat.friendlyStrength = 0;
    const A = this.combat.playerAttacks;
    for (let k = 0; k < 4; k++) {
      const E = k + 1;
      if (this.combat.fleet(E).admiralId !== 0xff) {
        const F = m.fleet(m.person(this.combat.fleet(E).admiralId).fleet);
        this.combat.fleet(E).fleetRef = F.ref;
        this.fleetPower(F.ref);
        const mine = (A && !(k & 1)) || (!A && (k & 1));
        const w = mine ? "friendlyStrength" : "enemyStrength";
        this.combat[w] = this.combat[w] + F.strength;
        this.combat.fleet(E).shipCount = this.ships(E, k);
        this.combat.fleet(E).currentShipId = this.combat.fleet(E).flagshipId;
        total = total + this.crewSum(E);
      } else {
        this.combat.fleet(E).fleetRef = 0; this.combat.fleet(E).shipCount = 0; this.combat.fleet(E).flagshipId = 0; this.combat.fleet(E).currentShipId = 0;
      }
    }
    return total;
  },

  // 舰队 +28 = (Σ 在的船 +2 + 4) / 5; 总和 0 → +29 &= FE
  fleetPower(fRef: number): void {
    const F = fleetByRef(this.m, fRef);
    let sum = 0;
    for (let i = 0; i < 10; i++) { const S = fleetShipSlot(F, i); if ((S.flags & 0x30) === 0x10) sum += S.durability; }
    F.strength = Math.trunc((sum + 4) / 5);
    if (!sum) F.flags &= 0xfe;
  },

  // 船链的 Σ 船位 +3 (开头的船 +0d bit7 = 主角方时 0)
  crewSum(E: number): number {
    const m = this.m;
    let total = 0, ship = this.combat.fleet(E).flagshipId;
    if (this.combat.ship(ship).affiliation & 0x80) return 0;
    for (; ship; ship = this.combat.ship(ship).nextShipId) total += shipSlotByRef(m, this.combat.ship(ship).slotRef).maxDurability;
    return total;
  },

  // 一方的船 (+ 0xf0 × k): 舰队的 10 个船位
  ships(E: number, k: number): number {
    const m = this.m, F = fleetByRef(m, this.combat.fleet(E).fleetRef), A = this.combat.playerAttacks, hf = this.heroFleet;
    let ship = 1 + 10 * k, first = 1, cnt = 0;
    const mine = (A && !(k & 1)) || (!A && (k & 1));
    const fl = mine ? (F.ref === hf ? 0x80 : 0xc0) : k >= 2 ? 0x40 : 0;
    for (let i = 0; i < 10; i++, ship++) {
      const S = fleetShipSlot(F, i);
      if ((S.flags & 0x30) === 0x10) {
        const cap = F.ref === hf ? m.crewSlot(i).captain : this.combat.fleet(E).admiralId;
        this.combat.ship(ship).affiliation = (k << 4) | fl | i;
        this.combat.ship(ship).captainRef = m.person(cap).ref; this.combat.ship(ship).slotRef = S.ref; this.combat.ship(ship).cell = 0; this.combat.ship(ship).targetId = 0; this.combat.ship(ship).nextShipId = 0;
        this.combat.ship(ship).direction = 0; this.combat.ship(ship).momentum = 0;
        let mo: number;
        // 同一船位的剩余水手比例，不能将比例误作船位编号。
        if (F.ref === hf) { const crew = m.crewSlot(i); mo = Math.max(0, 100 - crew.navRatio - crew.lookRatio); }
        else mo = m.ship(S.ship).flags & 0x10 ? 0x19 : 0x32;
        this.combat.ship(ship).morale = mo;
        this.shipStats(ship, E, first);
        this.combat.ship(ship).orders = this.shipFlags(ship);
        first = 0; cnt++;
      } else {
        this.combat.ship(ship).affiliation = 0;
        Object.assign(this.combat.ship(ship), { captainRef: 0, slotRef: 0, cell: 0, targetId: 0, nextShipId: 0 });
        this.combat.ship(ship).direction = 0; this.combat.ship(ship).momentum = 0; this.combat.ship(ship).orders = 0; this.combat.ship(ship).ammo = 0;
        Object.assign(this.combat.ship(ship), { hitByDistance: Array(5).fill(0), range: 0, power: 0 });
      }
    }
    this.chain(E, k);
    return cnt;
  },

  // 船位 S 在主角舰队中的序号 (找不到 → 0)
  heroSlotIndex(B: number): number {
    const m = this.m, sRef = this.combat.ship(B).slotRef;
    for (let i = 0; i < 10; i++) if (heroShipSlot(m, i).ref === sRef) return i;
    return 0;
  },

  // 炮数 / 射程 / 命中率 / 战力
  shipStats(ship: number, E: number, first: number): void {
    const m = this.m, slot = shipSlotByRef(m, this.combat.ship(ship).slotRef);
    const T = [0, 0, 0, 0, 0, 0, 0x0a, 0, 0, 0, 0, 0x0a, 9, 0, 0, 0, 0x0a, 9, 8, 0, 0, 0x0a, 9, 8, 7];
    let mul: number;
    if (this.combat.fleet(E).fleetRef === this.heroFleet) {
      this.combat.ship(ship).ammo = m.crewSlot(this.heroSlotIndex(ship)).ammo;
      mul = 3;
    } else {
      const R = m.ship(slot.ship);
      const b1 = Math.floor(m.shipType(R.type).maxGuns / 5);
      const f = personByRef(m, this.combat.ship(ship).captainRef).fleet;
      if ((f % 10 === 0 || f % 10 >= 5) && (R.flags & 0x10)) this.combat.ship(ship).ammo = b1; else this.combat.ship(ship).ammo = 0;
      this.combat.ship(ship).ammo = this.combat.ship(ship).ammo + this.rnd(b1);
      mul = first ? 3 : 2;
    }
    const { range, hitScale } = CANNON_GUNNERY[slot.flags & 7];
    this.combat.ship(ship).range = range;
    const row = Math.max(range - 1, 0);
    for (let i = 0; i < 5; i++) this.combat.ship(ship).hitByDistance[i] = T[5 * row + i] * hitScale;
    const P = personByRef(m, this.combat.ship(ship).captainRef), a = P.battleLevel, b = P.getStats(5);
    this.combat.ship(ship).power = Math.floor(((Math.floor((a * b) / 100) + (b >> 1)) * mul) / 3);
  },

  // 0c: random(50) > 船长 +20 → 2, 否则 3; 有炮且船 +10 bit4 → |0x10; 舰队 % 10 在 1..4 且国籍 ≠ 6 → |8
  shipFlags(ship: number): number {
    const m = this.m, P = personByRef(m, this.combat.ship(ship).captainRef);
    let v = this.rnd(0x32) > P.getStats(4) ? 2 : 3;
    if (this.combat.ship(ship).ammo && (m.ship(shipSlotByRef(m, this.combat.ship(ship).slotRef).ship).flags & 0x10)) v |= 0x10;
    const f = P.fleet;
    if (f % 10 !== 0 && Math.floor(f / 10) !== 6 && f % 10 < 5) v |= 8;
    return v;
  },

  // 船链: 旗舰 (主角舰队 = 主角的船; 其他 = 船位 +3 最大的第一艘) 开头, 其余依船位顺序; +0c = 0x22; +0d 低 4 比特重新编号
  chain(E: number, k: number): void {
    const m = this.m, hero = m.globals.hero, base = 1 + 10 * k, list: number[] = [];
    let flag = 0, best = 0;
    for (let i = 0, ship = base; i < 10; i++, ship++) {
      const S = this.combat.ship(ship).slotRef;
      if (!S) continue;
      const slot = shipSlotByRef(m, S);
      if ((slot.flags & 0x30) !== 0x10) continue;
      list.push(i);
      if (this.combat.fleet(E).fleetRef === this.heroFleet) { if (m.crewSlot(i).captain === hero) flag = i; }
      else if (slot.maxDurability > best) { flag = i; best = slot.maxDurability; }
    }
    if (!list.length) { this.combat.fleet(E).flagshipId = 0; return; }
    if (!list.includes(flag)) flag = list[0];
    const head = base + flag;
    this.combat.fleet(E).flagshipId = head;
    this.combat.ship(head).orders = 2; this.combat.ship(head).orders |= 0x20;
    let ship = head, j = 0;
    while (list.length > j) {
      if (list[j] === flag) j++;
      if (list.length > j) { this.combat.ship(ship).nextShipId = base + list[j]; j++; ship = this.combat.ship(ship).nextShipId; }
      else { this.combat.ship(ship).nextShipId = 0; break; }
    }
    let n = 0;
    for (ship = this.combat.fleet(E).flagshipId; ship; ship = this.combat.ship(ship).nextShipId) { this.combat.ship(ship).affiliation &= 0xf0; this.combat.ship(ship).affiliation |= n; n++; }
  },

  // 战场地图: 方 1 舰队周围 6 × 6 的海图格 (陆地 = 图块 ≥ 0x34) 放大 8 倍, 陆地边缘随机; 海岸; 风
  makeMap(): void {
    const sea = this.sea, F1 = fleetByRef(this.m, this.combat.fleet(2).fleetRef);
    const gridX = (F1.x % 0x2d0) - sea.bufOriginX - 2, gridY = (F1.y % 0x438) - sea.bufOriginY - 2;
    const g = new Uint8Array(36);
    for (let row = 0; row < 6; row++) for (let col = 0; col < 6; col++) g[row * 6 + col] = sea.seaBuf[(gridY + row) * 0x60 + gridX + col] >= 0x34 ? 0x84 : 1;
    for (let dy = 0; dy < 6; dy++) for (let dx = 0; dx < 6; dx++)
      for (let r = dy * 8; r < (dy + 1) * 8; r++) for (let c = dx * 8 + 2; c < dx * 8 + 0x0a; c++) this.combat.terrain[r * 0x34 + c] = g[dy * 6 + dx];
    for (let row = 0; row < 6; row++) for (let col = 0; col < 6; col++) {
      if (g[row * 6 + col] & 0x80) continue;
      const x0 = Math.max(0, col * 8 - 4) + 2, x1 = Math.min(0x30, col * 8 + 0x0c) + 2;
      const y0 = Math.max(0, row * 8 - 4), y1 = Math.min(0x30, row * 8 + 0x0c);
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const cell = g[Math.trunc(y / 8) * 6 + Math.trunc(x / 8)];
        this.combat.terrain[y * 0x34 + x] = (cell & 0x80) && this.rnd(2) ? 0 : 1;
      }
    }
    for (let y = 0; y < 0x30; y++) {
      const r = y * 52;
      this.combat.terrain[r + 1] = this.combat.terrain[r + 2]; this.combat.terrain[r] = this.combat.terrain[r + 2];
      this.combat.terrain[r + 0x32] = this.combat.terrain[r + 0x31]; this.combat.terrain[r + 0x33] = this.combat.terrain[r + 0x31];
    }
    this.coastTiles();
    this.wind();
  },

  // 陆地格依 8 邻格 (bit7 = 左上 … bit0 = 右下, 该邻格不是陆地时置位; 超出地图以边缘代替) 换成海岸图块
  coastTiles(): void {
    for (let y = 0; y < 0x30; y++) for (let x = 0; x < 0x34; x++) {
      if (!(this.combat.terrain[this.mapAt(x, y)] & 0x80)) continue;
      let m = 0, bit = 0x80;
      for (let ny = y - 1; ny <= y + 1; ny++) {
        const yy = Math.min(Math.max(ny, 0), 0x2f);
        for (let nx = x - 1; nx <= x + 1; nx++) {
          const xx = Math.min(Math.max(nx, 0), 0x33);
          if (ny === y && nx === x) continue;
          if (!(this.combat.terrain[yy * 0x34 + xx] & 0x80)) m |= bit;
          bit >>= 1;
        }
      }
      const t = this.coast.get(m);
      if (t !== undefined) this.combat.terrain[this.mapAt(x, y)] = t;
    }
  },

  // 风: (8) + 1, (8) × 5 / 7; [ + (i % 6)] (i = ..) = 与风向的距离换算
  wind(): void {
    this.combat.wind.strength = this.rnd(8) + 1;
    const dir = Math.floor((this.rnd(8) * 5) / 7);
    this.combat.wind.direction = dir;
    for (let d = dir; d < dir + 6; d++) {
      const v = d - dir > 3 ? dir - d + 7 : d - dir + 1;
      this.combat.wind.directionCosts[d % 6] = v;
    }
  },

  // 配置: 各方方向, 以方 1 舰队的位置为准换算成 5 × 5 的格
  place(): void {
    const m = this.m, B1 = fleetByRef(m, this.combat.fleet(2).fleetRef), x0 = B1.x, y0 = B1.y;
    for (let k = 0; k < 4; k++) {
      const E = k + 1;
      if (!this.combat.fleet(E).fleetRef) continue;
      this.sideDir(E);
      const F = fleetByRef(m, this.combat.fleet(E).fleetRef);
      let gx = F.x - x0 + 2; const cy = F.y - y0 + 2;
      if (gx < 0) gx = 0;
      if (gx > 4) gx = 4;
      let gy = cy < 0 ? 0 : cy;                                         // 原版: cy ≥ 0 时 di = cy (再夹到 4), 否则 di = 0
      if (gy > 4) gy = 4;
      this.placeSide(E, gx * 8 + 0x0a, (gy + 1) * 8);
    }
  },

  // 方向 = (舰队 +1a × 5 / 7) % 6
  sideDir(E: number): void {
    const d = Math.trunc((5 * fleetByRef(this.m, this.combat.fleet(E).fleetRef).dir) / 7) % 6;
    for (let ship = this.combat.fleet(E).flagshipId; ship; ship = this.combat.ship(ship).nextShipId) this.combat.ship(ship).direction = d;
  },

  inMap(x: number, y: number): boolean { return x >= 0 && x < 0x34 && y >= 0 && y < 0x30; },
  side(B: number): number { return this.combat.ship(B).affiliation >> 4; },

  // 旗舰放在 (x, y) 附近 (±8 的空海格), 其余的船在旗舰 ±4 内 (找到空海格为止, 同一艘一直重抽); 地图格 |= 0x20 << (方 & 1)
  placeSide(E: number, cx: number, cy: number): void {
    let x = cx, y = cy;
    let ship = this.combat.fleet(E).flagshipId;
    if (!ship) return;
    const flagSlot = shipSlotByRef(this.m, this.combat.ship(ship).slotRef);
    const isFortress = Boolean(this.m.isGaiden && flagSlot && isSeaFortressType(this.m.ship(flagSlot.ship).type));
    if (isFortress) {
      x = Math.max(4, Math.min(0x2f, cx));
      y = Math.max(4, Math.min(0x2b, cy));
      const bit = 0x20 << (this.side(ship) & 1);
      let partIdx = 0;
      for (; ship; ship = this.combat.ship(ship).nextShipId, partIdx++) {
        const [ox, oy] = SEA_FORTRESS_HEX_OFFSETS[partIdx] ?? [0, 0];
        const sx = Math.max(1, Math.min(0x32, x + ox));
        const sy = Math.max(1, Math.min(0x2e, y + oy));
        const q = 0x34 * sy + sx;
        this.combat.terrain[q] &= 0x1f; // 确保要塞占用格为海面
        this.combat.ship(ship).cell = q;
        this.combat.terrain[q] |= bit;
      }
      return;
    }
    while (!this.inMap(x, y) || (this.combat.terrain[this.mapAt(x, y)] & 0xe0)) { x = this.rnd(0x10) + cx - 8; y = this.rnd(0x10) + cy - 8; }
    const p = 0x34 * y + x;
    this.combat.ship(ship).cell = p;
    const bit = 0x20 << (this.side(ship) & 1);
    this.combat.terrain[p] |= bit;
    for (ship = this.combat.ship(ship).nextShipId; ship;) {
      const sx = this.rnd(8) + x - 4, sy = this.rnd(8) + y - 4;
      if (!this.inMap(sx, sy) || (this.combat.terrain[this.mapAt(sx, sy)] & 0xe0)) continue;
      const q = 0x34 * sy + sx;
      this.combat.ship(ship).cell = q; this.combat.terrain[q] |= bit;
      ship = this.combat.ship(ship).nextShipId;
    }
  },

  // 窗口左上: 主角舰队那一方的旗舰 (栏 − 6 (0..0x27), 列 − 6 (0..0x24))
  viewOrigin(): void {
    for (let k = 0; k < 4; k++) {
      const E = k + 1;
      if (this.combat.fleet(E).fleetRef === this.heroFleet) this.viewFor(this.combat.fleet(E).flagshipId);
    }
  },

  // 以船 B 为准的窗口左上: 栏 − 6 (0..0x27)、列 − 6 (0..0x24)
  viewFor(B: number): void {
    this._camOverride = null;
    const [x, y] = this.pos(B);
    this.combat.camera.y = 0; this.combat.camera.x = 0;
    if (x > 6) { this.combat.camera.x = x - 6; if (this.combat.camera.x > 0x27) this.combat.camera.x = 0x27; }
    if (y > 6) { this.combat.camera.y = y - 6; if (this.combat.camera.y > 0x24) this.combat.camera.y = 0x24; }
  },

  // ================= 画面 =================
  // 战场、船、右侧面板与状态栏由宽屏渲染器（ui/battle_hud.ts renderWideBattle）按状态直接绘制；
  // 这里只保留原版绘制例程对讯息栏收字（msgBarOn）与战术标记（_marks）的影响。
  // 右侧面板: 状态 + 消息区
  drawPanel(): void {
    this.status();
    this.msgArea();
  },

  // 消息区: 清空讯息栏, 之后的文字进讯息栏 (原版另写颜色控制码, 讯息栏会滤掉)
  msgArea(): void {
    this._msgRaw = "";
    this._wideMsg = "";
    this.msgBarOn = true;
  },

  // 状态: 原版把主角旗舰的 耐久 / 水手 / 转向 / 推进 / 炮弹、船名、时辰写到右侧状态栏（现由 battle_hud 直接读状态显示）
  // 文字游标离开消息区, 讯息栏停止收字
  status(): void {
    this.msgBarOn = false;
  },

  // (栏, 列) 在窗口内 (13 × 12)
  inView(x: number, y: number): boolean {
    const ox = this.combat.camera.x, oy = this.combat.camera.y;
    return ox <= x && ox + 0x0d > x && oy <= y && oy + 0x0c > y;
  },

  // 所有的船
  drawShips(): void {
    for (let k = 0; k < 4; k++) for (let ship = this.combat.fleet(k + 1).flagshipId; ship; ship = this.combat.ship(ship).nextShipId) this.drawShip(ship);
  },

  // 在窗口内、未沉 (耐久 ≠ 0 且 +0c bit6 = 0)、有水手的船, 原版在船旁写舰队编号
  // 文字游标离开消息区, 讯息栏停止收字。船的图由宽屏渲染器绘制。
  drawShip(B: number): void {
    const [x, y] = this.pos(B);
    if (!this.inView(x, y)) return;
    const S = shipSlotByRef(this.m, this.combat.ship(B).slotRef);
    if (!S.durability || (this.combat.ship(B).orders & 0x40) || !S.crew) return;
    this.msgBarOn = false;
  },
} satisfies ThisType<NavalBattle>;

export type SetupMethods = typeof setupMethods;
