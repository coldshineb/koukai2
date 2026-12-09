// scenes/battle.ts — 海战 (MAIN.EXE 10f7e 以下; docs/RE_NOTES.md 第 30 节)
// 由 SeaScene.navalBattle(al, dl, bl, arg) 调用: new NavalBattle(sea).run(al, dl, bl, arg)
// 原版的海战工作区都在 DS (不在存盘内), 这里以「原版 DS 地址」访问, 方便与反汇编逐条对照、与模拟器的内存逐字节比对:
//   W = DS 镜像 (Uint8Array 0x10000, 只用 8e14 以后; 初值 = MAIN.EXE 的 DS:9bfe..9d2f, 存在 ctx.battleDS, 与原版一样跨场海战保留)
//   DS 0ca4..8d17 (存盘区) 一律读写 GameState
//   8e14  战场地图 0x34 栏 × 0x30 列 (bit7 陆地, bit5/6 船 (偶数 / 奇数方), 低 5 比特 = 图块)
//   97d4..97df  三个战场缓冲的远指针 (0f08a, [0c8a] 的 EMS / 一般内存; 移植版不用, 比对时略过)
//   97e0  4 方 × 8 bytes: +0 旗舰 (船链开头)  +2 目前的船  +4 舰队记录  +6 指挥者  +7 船数
//         方 0 = AL (攻方)、1 = DL (守方)、2 = BL (攻方援军)、3 = 堆栈参数 (守方援军); 地图以方 1 的舰队为中心
//   9800  战场上的船 4 方 × 10 × 0x18: +0 船长 (人物记录)  +2 船位 (舰队 +2b + 9i)  +4 位置 (列 × 0x34 + 栏)  +6/+8 下一艘
//         +0a 方向 (0..5)  +0c 状态 (bit6 沉没, 0x20 旗舰 …)  +0d 标志 (bit7/6 攻守, bit4-5 方, 低 4 比特 = 船链中的序号)
//         +0e 砲数  +10..+14 各距离的命中率  +15 射程  +16 战力  +17 士气
//   9bc0 目前这一方 (97e0 + 8k)  9bc2 目前的船  9bef/9bf0 窗口左上 (栏 / 列)  9bf2..9bf7 风力表  9bf8 风向  9bf9 风力
//   9bfb 结束原因 (0 = 继续; 1 日落, 2/3/9 对话后不打, 4/5 一方全灭, 8 剧本)  9c2a/9c2c  9d3e 主角在攻方  9d40/9d42 双方战力
// 一骑打 12998 以下: scenes/duel.ts (RE_NOTES 30.16..30.18)
import type { GameContext } from "../core/context.ts";
import { Scenario, ENV_COMMON, ENV_HERO } from "../game/scenario.ts";
import { withCombatSession } from "../game/combat_lifecycle.ts";
import { FleetFlag, GameConst, ShipSlotFlag } from "../model/flags.ts";
import type { PersonView, WorldModel } from "../model/schema_views.ts";
import { duelInBattle } from "./duel.ts";
import {
  GAIDEN_FORTRESS_BATTLE_UNAVAILABLE,
  SEA_FORTRESS_HEX_OFFSETS,
  fortressSpriteIndex,
  isFortressCoreProtected,
  isSeaFortressType,
  mapFortressBattleResult,
  prepareSeaFortressEnemyFleet,
} from "../game/gaiden_fortress.ts";
import {
  WorldConst,
  appendTradeLog,
  collectAvailableCaptains,
  findFreeShipRecords,
  findShipRecord,
  fleetByAddr,
  fleetShipSlot,
  getCountryExtra,
  getFleetOfficer,
  getWorkState,
  heroShipSlot,
  personByAddr,
  personRawBytes,
  shipSlotByAddr,
  writeShipName,
} from "../model/world_helpers.ts";
import { getUI } from "../ui/dos/legacy_presenter.ts";
import type { PrintfArg } from "../ui/dos/printf.ts";
import type { IGameUI } from "../ui/dos/protocol.ts";
import { captureConsoleText, toSimp } from "../ui/text_util.ts";
import type { SeaScene } from "./sea.ts";

const btHex = (s: string): Uint8Array => Uint8Array.from((s.match(/../g) || []).map(h => parseInt(h, 16)));
const btS16 = (v: number): number => (v << 16) >> 16;
const btUmin = (a: number, b: number): number => ((a & 0xffff) > (b & 0xffff) ? b & 0xffff : a & 0xffff);   // seg0:4d7c
const btUmax = (a: number, b: number): number => ((a & 0xffff) < (b & 0xffff) ? b & 0xffff : a & 0xffff);   // seg0:4d87
const btUdiv32 = (a: number, b: number): number => Math.floor((a >>> 0) / (b >>> 0)) >>> 0;   // seg0:38ba (32 比特无号除法)
const btSdiv32 = (a: number, b: number): number => Math.trunc((a | 0) / (b | 0)) | 0;        // seg0:3722 (32 比特有号除法)
const btMul32 = (a: number, b: number): number => Math.imul(a | 0, b | 0) >>> 0;            // seg0:37bc (32 比特乘法, 取低 32 比特)

export interface BattleJson {
  coast: Record<string, number>;
  ds: Record<string, string>;
  t07ec: number[];
  t07fc: number[];
  shipNames: string[];
}

export interface BattleHdFx {
  ball: {
    vx: number;
    vy: number;
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    trail: Array<[number, number]>;
  } | null;
  impact: {
    tx: number;
    ty: number;
    lgFrame: number;
    smFrame: number;
    smOffset: number;
  } | null;
  board: {
    x: number;
    y: number;
    frame: number;
  } | null;
}

export type BattleInfoTab = "fleets" | "ships" | "otherShips";

export interface BattleInfoFleet {
  addr: number;
  admiral: number;
  own: boolean;
  role: string;
  ships: number[];
}

export interface BattleInfoTarget {
  battle: NavalBattle;
  tabSpec: { tab: BattleInfoTab; shipPtr?: number };
  data: {
    crew: number[];
    fleets: BattleInfoFleet[];
    ownShips: number[];
    otherShips: number[];
    disabled: number;
  };
}

export interface BattleCaptureShipOpts {
  skipPrompt?: boolean;
  customNameBytes?: Uint8Array;
}

export class NavalBattle {
  sea: SeaScene;
  c: GameContext;
  J: BattleJson;
  hd: Uint8Array;
  coast: Map<number, number>;
  W: Uint8Array;
  _hdMarks: Map<string, number>;
  _hdPickActive: boolean;
  _hdCamOverride: { cx: number; cy: number } | null = null;
  _hdHoverShip = 0;
  _hdSelectedShip = 0;
  _hdFx: BattleHdFx;
  _msgRaw: number[] = [];
  _wideMsg = "";
  _origBattlePutc: ((ch: number) => void) | null = null;

  constructor(sea: SeaScene) {
    this.sea = sea;
    this.c = sea.c;
    const J = sea.P.battle as unknown as BattleJson;                      // assets/data/battle.json (tools/extract_battle.py)
    this.J = J;
    this.hd = (sea.P as { hdat?: Uint8Array }).hdat ?? new Uint8Array(0); // HDAT.PUT = [03ee]:0
    this.coast = new Map(Object.entries(J.coast).map(([k, v]) => [+k, v]));
    let W: Uint8Array;
    if (this.c.battleDS instanceof Uint8Array) {
      W = this.c.battleDS;
    } else {                                                              // DS 工作区: MAIN.EXE 的初值
      W = new Uint8Array(0x10000);
      for (const [a, h] of Object.entries(J.ds)) W.set(btHex(h), parseInt(a, 16));
      this.c.battleDS = W;
    }
    this.W = W;
    this._hdMarks = new Map();
    this._hdPickActive = false;
    this._hdFx = { ball: null, impact: null, board: null };
  }

  get m(): WorldModel { return this.c.state.model; }
  get ui(): IGameUI { return getUI(this.c); }

  // ---- DS 工作区访问 (全部位于 W, 不再桥接 GameState 存盘字节) ----
  u8(a: number): number { return this.W[a & 0xffff]; }
  u16(a: number): number { return this.u8(a) | (this.u8(a + 1) << 8); }
  s16(a: number): number { return btS16(this.u16(a)); }
  set8(a: number, v: number): void { this.W[a & 0xffff] = v & 0xff; }
  set16(a: number, v: number): void { this.set8(a, v & 0xff); this.set8(a + 1, (v >> 8) & 0xff); }
  or8(a: number, v: number): void { this.set8(a, this.u8(a) | v); }
  and8(a: number, v: number): void { this.set8(a, this.u8(a) & v); }
  ds(a: number): Uint8Array { const W = this.W; let e = a; while (W[e]) e++; return W.subarray(a, e + 1); }   // DS 上的 C 字符串 (含结尾 0)
  cstr(a: number): Uint8Array { return this.ds(a); }
  rnd(n: number): number { n &= 0xffff; return n ? this.c.sys.rng.random(n) & 0xffff : 0; }                // seg0:4dc4 (n = 0 时不取随机数)
  get heroFleet(): number { return this.sea.fleet; }                                                       // [c2d4]
  pos(B: number): [number, number] { const p = this.s16(B + 4); return [p % 0x34, Math.trunc(p / 0x34)]; } // 位置 → (栏, 列)
  mapAt(x: number, y: number): number { return (0x8e14 + y * 0x34 + x) & 0xffff; }

  // ================= 10f7e 海战 =================
  run(al: number, dl: number, bl: number, arg: number): Promise<void> {
    return withCombatSession(this.c, () => this.runEngagement(al, dl, bl, arg));
  }

  private async runEngagement(al: number, dl: number, bl: number, arg: number): Promise<void> {
    const m = this.m, ws = getWorkState(m), hero = m.globals.hero;
    const enemy = hero === al ? dl : al;
    ws.commonBattleTarget = enemy; ws.heroBattleTarget = enemy;
    // 0be20: HDAT.PUT → [03ee]:0 (移植版已改由 PNG 图集渲染)
    this.set8(0x9bfb, 0);
    const ally = { a: bl & 0xff, d: arg & 0xff };
    await this.allies(al, dl, ally);                                    // 10e68
    const si = await this.open(al, dl, ally.a, ally.d);                 // fcf9
    if (this.u8(0x9bfb) === 0) await this.mainLoop();                   // fe9a
    const other = hero === al ? dl : al;
    await this.after(si, other);                                        // 10bdf
    await this.backToSea();                                             // bd26 / ff5c / 19ba1 / 851f
  }

  // 10e68 援军: 主角不是海盗 (+31 & 0f ≠ 6) 时, 附近 (12fea(2)) 的舰队中, 不是双方指挥者、+2c % 10 ≥ 5 (护卫舰队) 且与某方同国的加入
  async allies(al: number, dl: number, ally: { a: number; d: number }): Promise<void> {
    const wm = this.m, n = this.sea.nearFleets(2);
    const nA = Math.floor(wm.person(al).fleet / 10), nD = Math.floor(wm.person(dl).fleet / 10);
    if ((wm.heroPerson().face & 0x0f) === 6) return;
    for (let di = 0; di < n; di++) {
      const p = this.c.persons![di];
      if (p === dl || p === al) continue;
      const R = wm.person(p), f = R.fleet;
      if (f % 10 < 5) continue;
      let m: number;
      if (ally.d === 0xff && Math.floor(f / 10) === nD) { ally.d = p; m = 0x30b; }
      else if (ally.a === 0xff && Math.floor(f / 10) === nA) { ally.a = p; m = 0x30c; }
      else continue;
      if (!this.sea.b.beginWideTalk(null)) this.c.win!.shadowedSaved(0x14, 0x80, 0x1e, 0x60, 0);
      this.c.message!(m, R.givenNameBytes, R.familyNameBytes);
      await this.c.menu!.waitPrompt();
      await this.c.win!.close();
    }
  }

  // ================= fcf9 开战 =================
  async open(al: number, dl: number, bl: number, arg: number): Promise<number> {
    const palette = this.c.palette!;
    const bgm = this.c.bgm;
    const sys = this.c.sys;
    const scr = this.c.scr;
    const ws = getWorkState(this.m);
    this.ui.primitives.setDialog(null);
    this.ui.stage.clearOverlays();
    await palette.fadeBlack();                                          // 99f2（先在原海上画面淡黑，避免未初始化的战场层闪现原版 UI）
    scr.clear(0);                                                       // 清空上一场景残留的 fb/hdCanvas 像素，确保经典像素海战无串图
    bgm.playSong(0x10);                                                 // 9670(0x10)
    this.sea.cursor = 0x2570; sys.setCursorShape(0x2570);               // [06d6] = 0x2570, 5050
    const di = this.setup(al, dl, bl, arg);                             // f84d
    await this.ui.stage.preloadBattleAssets(this);
    this.ui.stage.prepareBattleStage();
    this.drawPanel();                                                   // c581
    this.drawField();                                                   // c5ff
    this.ui.stage.activateBattleStage(this);
    await this.fadeIn();                                                // bcfa
    // 剧本: 2e09:55c2(0xa1, [0d56]) / 2e09:5546、2e09:5481(0xa1, [0de0]) / 2e09:53f0 — 剧本要求时 [9bfb] = 8, 不打
    let si = 0;
    if (!this.c.noEvents) {
      const sc = (this.c.events ??= new Scenario(this.c));
      sc.scene = this.sea;
      const no = (): number => { this.set8(0x9bfb, 8); return 0xffff; };
      if ((await sc.check(ENV_HERO, 0xa1, ws.heroBattleTarget & 0xff)) && !(await sc.run(ENV_HERO))) return no();
      si = await sc.check(ENV_COMMON, 0xa1, ws.commonBattleTarget & 0xff);
      if (si && !(await sc.run(ENV_COMMON))) return no();
    }
    if (ws.commonEvent === 0 && ws.heroEvent === 0) {
      if (await this.parley(si)) return 0xffff;                         // fcdb
    }
    await this.desert();                                                // f89e
    this.drawShips();                                                   // c0ad
    this.set8(0x9c2a, 100); this.set16(0x9c2c, 0);
    return di;
  }

  // f84d 编成
  setup(al: number, dl: number, bl: number, arg: number): number {
    const hero = this.m.globals.hero;
    this.set8(0x97e6, al); this.set8(0x97ee, dl); this.set8(0x97f6, bl); this.set8(0x97fe, arg);
    this.set16(0x9d3e, hero === al || hero === bl ? 1 : 0);
    const si = this.sides();                                            // f58a
    this.makeMap();                                                     // f08a
    this.place();                                                       // f754
    this.viewOrigin();                                                  // f82c
    return si;
  }

  // f58a 4 方的舰队: [9d40] / [9d42] = 主角方 / 对方 的战力 (舰队 +28) 总和; 返回 非主角方的 Σ 船位 +3
  sides(): number {
    const m = this.m;
    let di = 0; this.set16(0x9d42, 0); this.set16(0x9d40, 0);
    const A = this.u16(0x9d3e);
    for (let k = 0; k < 4; k++) {
      const E = 0x97e0 + 8 * k;
      if (this.u8(E + 6) !== 0xff) {
        const F = m.fleet(m.person(this.u8(E + 6)).fleet);
        this.set16(E + 4, F.addr);
        this.fleetPower(F.addr);                                        // 0fea:83f9
        const mine = (A && !(k & 1)) || (!A && (k & 1));
        const w = mine ? 0x9d40 : 0x9d42;
        this.set16(w, this.u16(w) + F.strength);
        this.set8(E + 7, this.ships(E, k));                             // f3dd
        this.set16(E + 2, this.u16(E));
        di = (di + this.crewSum(E)) & 0xffff;                           // f568
      } else {
        this.set16(E + 4, 0); this.set8(E + 7, 0); this.set16(E, 0); this.set16(E + 2, 0);
      }
    }
    return di;
  }

  // 0fea:83f9 = 18299: 舰队 +28 = (Σ 在的船 +2 + 4) / 5; 总和 0 → +29 &= FE
  fleetPower(fAddr: number): void {
    const F = fleetByAddr(this.m, fAddr);
    let sum = 0;
    for (let i = 0; i < 10; i++) { const S = fleetShipSlot(F, i); if ((S.flags & 0x30) === 0x10) sum += S.durability; }
    F.strength = Math.trunc((sum + 4) / 5);
    if (!sum) F.flags &= 0xfe;
  }

  // f568 船链的 Σ 船位 +3 (开头的船 +0d bit7 = 主角方时 0)
  crewSum(E: number): number {
    const m = this.m;
    let dx = 0, si = this.u16(E);
    if (this.u8(si + 0x0d) & 0x80) return 0;
    for (; si; si = this.u16(si + 8)) dx += shipSlotByAddr(m, this.u16(si + 2)).maxDurability;
    return dx & 0xffff;
  }

  // f3dd 一方的船 (DS:9800 + 0xf0 × k): 舰队的 10 个船位
  ships(E: number, k: number): number {
    const m = this.m, F = fleetByAddr(m, this.u16(E + 4)), A = this.u16(0x9d3e), hf = this.heroFleet;
    let si = 0x9800 + ((0xf0 * k) & 0xffff), first = 1, cnt = 0;
    const mine = (A && !(k & 1)) || (!A && (k & 1));
    const fl = mine ? (F.addr === hf ? 0x80 : 0xc0) : k >= 2 ? 0x40 : 0;
    for (let i = 0; i < 10; i++, si += 0x18) {
      const S = fleetShipSlot(F, i);
      if ((S.flags & 0x30) === 0x10) {
        const cap = F.addr === hf ? m.crewSlot(i).captain : this.u8(E + 6);
        this.set8(si + 0x0d, ((k << 4) | fl | i) & 0xff);
        this.set16(si, m.person(cap).addr); this.set16(si + 2, S.addr); this.set16(si + 4, 0); this.set16(si + 6, 0); this.set16(si + 8, 0);
        this.set8(si + 0x0a, 0); this.set8(si + 0x0b, 0);
        let mo: number;
        // 主角舰队: 100 − 船员 +8 − 船员 +9; 原版第二次调用 5c38 时 AL 还是 +9 的值, 所以 +8 取的是「船员 (+9 的值)」的 (照搬)
        if (F.addr === hf) { const v9 = m.crewSlot(i).lookRatio; mo = (100 - m.crewSlot(v9).navRatio - v9) & 0xff; }
        else mo = m.ship(S.ship).flags & 0x10 ? 0x19 : 0x32;
        this.set8(si + 0x17, mo);
        this.shipStats(si, E, first);                                    // f259
        this.set8(si + 0x0c, this.shipFlags(si));                        // f0c6
        first = 0; cnt++;
      } else {
        this.set8(si + 0x0d, 0);
        for (const o of [0, 2, 4, 6, 8]) this.set16(si + o, 0);
        this.set8(si + 0x0a, 0); this.set8(si + 0x0b, 0); this.set8(si + 0x0c, 0); this.set16(si + 0x0e, 0);
        for (const o of [0x15, 0x14, 0x13, 0x12, 0x11, 0x10, 0x16]) this.set8(si + o, 0);
      }
    }
    this.chain(E, k);                                                    // f13f
    return cnt & 0xff;
  }

  // eb9e 船位 S 在主角舰队中的序号 (找不到 → 0)
  heroSlotIndex(B: number): number {
    const m = this.m, sAddr = this.u16(B + 2);
    for (let i = 0; i < 10; i++) if (heroShipSlot(m, i).addr === sAddr) return i;
    return 0;
  }

  // f259 砲数 / 射程 / 命中率 / 战力
  shipStats(si: number, E: number, first: number): void {
    const m = this.m, slot = shipSlotByAddr(m, this.u16(si + 2));
    const T = [0, 0, 0, 0, 0, 0, 0x0a, 0, 0, 0, 0, 0x0a, 9, 0, 0, 0, 0x0a, 9, 8, 0, 0, 0x0a, 9, 8, 7];
    let mul: number;
    if (this.u16(E + 4) === this.heroFleet) {
      this.set16(si + 0x0e, m.crewSlot(this.heroSlotIndex(si)).ammo);
      mul = 3;
    } else {
      const R = m.ship(slot.ship);
      const b1 = Math.floor(m.shipType(R.type).maxGuns / 5);
      const f = personByAddr(m, this.u16(si)).fleet;
      if ((f % 10 === 0 || f % 10 >= 5) && (R.flags & 0x10)) this.set16(si + 0x0e, b1); else this.set16(si + 0x0e, 0);
      this.set16(si + 0x0e, (this.u16(si + 0x0e) + (this.rnd(b1) & 0xff)) & 0xffff);
      mul = first ? 3 : 2;
    }
    const g = slot.flags & 7;
    let r = this.J.t07ec[g];
    this.set8(si + 0x15, r);
    if (r) r--;
    for (let i = 0; i < 5; i++) this.set8(si + 0x10 + i, (T[5 * r + i] * this.J.t07fc[g]) & 0xff);
    const P = personByAddr(m, this.u16(si)), a = P.battleLevel, b = P.getStats(5);
    this.set8(si + 0x16, Math.floor(((Math.floor((a * b) / 100) + (b >> 1)) * mul) / 3));
  }

  // f0c6 +0c: random(50) > 船长 +20 → 2, 否则 3; 有砲且船 +10 bit4 → |0x10; 舰队 % 10 在 1..4 且国籍 ≠ 6 → |8
  shipFlags(si: number): number {
    const m = this.m, P = personByAddr(m, this.u16(si));
    let v = this.rnd(0x32) > P.getStats(4) ? 2 : 3;
    if (this.u16(si + 0x0e) && (m.ship(shipSlotByAddr(m, this.u16(si + 2)).ship).flags & 0x10)) v |= 0x10;
    const f = P.fleet;
    if (f % 10 !== 0 && Math.floor(f / 10) !== 6 && f % 10 < 5) v |= 8;
    return v;
  }

  // f13f 船链: 旗舰 (主角舰队 = 主角的船; 其他 = 船位 +3 最大的第一艘) 开头, 其余依船位顺序; +0c = 0x22; +0d 低 4 比特重新编号
  chain(E: number, k: number): void {
    const m = this.m, hero = m.globals.hero, base = 0x9800 + ((0xf0 * k) & 0xffff), list: number[] = [];
    let flag = 0, best = 0;
    for (let i = 0, si = base; i < 10; i++, si += 0x18) {
      const S = this.u16(si + 2);
      if (!S) continue;
      const slot = shipSlotByAddr(m, S);
      if ((slot.flags & 0x30) !== 0x10) continue;
      list.push(i);
      if (this.u16(E + 4) === this.heroFleet) { if (m.crewSlot(i).captain === hero) flag = i; }
      else if (slot.maxDurability > best) { flag = i; best = slot.maxDurability; }
    }
    const head = (base + 0x18 * flag) & 0xffff;
    this.set16(E, head);
    this.set8(head + 0x0c, 2); this.or8(head + 0x0c, 0x20);
    let si = head, j = 0;
    while (list.length > j) {
      if (list[j] === flag) j++;
      if (list.length > j) { this.set16(si + 8, (base + 0x18 * list[j]) & 0xffff); j++; si = this.u16(si + 8); }
      else { this.set16(si + 8, 0); break; }
    }
    let n = 0;
    for (si = this.u16(E); si; si = this.u16(si + 8)) { this.and8(si + 0x0d, 0xf0); this.or8(si + 0x0d, n); n++; }
  }

  // f08a 战场地图: 方 1 舰队周围 6 × 6 的海图格 (陆地 = 图块 ≥ 0x34) 放大 8 倍 → 8e14, 陆地边缘随机; ebce 海岸; f022 风
  makeMap(): void {
    const sea = this.sea, F1 = fleetByAddr(this.m, this.u16(0x97ec));
    const bx = (btS16(F1.x) % 0x2d0) - btS16(sea.bda6) - 2, by = (btS16(F1.y) % 0x438) - btS16(sea.bdaa) - 2;
    const g = new Uint8Array(36);
    for (let di = 0; di < 6; di++) for (let si = 0; si < 6; si++) g[di * 6 + si] = sea.seaBuf[((by + di) * 0x60 + bx + si) & 0xffff] >= 0x34 ? 0x84 : 1;
    for (let dy = 0; dy < 6; dy++) for (let dx = 0; dx < 6; dx++)
      for (let r = dy * 8; r < (dy + 1) * 8; r++) for (let c = dx * 8 + 2; c < dx * 8 + 0x0a; c++) this.set8(0x8e14 + r * 0x34 + c, g[dy * 6 + dx]);
    for (let si = 0; si < 6; si++) for (let bxx = 0; bxx < 6; bxx++) {
      if (g[si * 6 + bxx] & 0x80) continue;
      const x0 = Math.max(0, bxx * 8 - 4) + 2, x1 = Math.min(0x30, bxx * 8 + 0x0c) + 2;
      const y0 = Math.max(0, si * 8 - 4), y1 = Math.min(0x30, si * 8 + 0x0c);
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const cell = g[Math.trunc(y / 8) * 6 + Math.trunc(x / 8)];
        this.set8(0x8e14 + y * 0x34 + x, (cell & 0x80) && this.rnd(2) ? 0 : 1);
      }
    }
    for (let y = 0; y < 0x30; y++) {
      const r = 0x8e14 + y * 0x34;
      this.set8(r + 1, this.u8(r + 2)); this.set8(r, this.u8(r + 2));
      this.set8(r + 0x32, this.u8(r + 0x31)); this.set8(r + 0x33, this.u8(r + 0x31));
    }
    this.coastTiles();                                                  // ebce
    this.wind();                                                        // f022
  }

  // ebce 陆地格依 8 邻格 (bit7 = 左上 … bit0 = 右下, 该邻格不是陆地时置位; 超出地图以边缘代替) 换成海岸图块
  coastTiles(): void {
    for (let si = 0; si < 0x30; si++) for (let bx = 0; bx < 0x34; bx++) {
      if (!(this.u8(this.mapAt(bx, si)) & 0x80)) continue;
      let m = 0, bit = 0x80;
      for (let dy = si - 1; dy <= si + 1; dy++) {
        const yy = Math.min(Math.max(dy, 0), 0x2f);
        for (let dx = bx - 1; dx <= bx + 1; dx++) {
          const xx = Math.min(Math.max(dx, 0), 0x33);
          if (dy === si && dx === bx) continue;
          if (!(this.u8(0x8e14 + yy * 0x34 + xx) & 0x80)) m |= bit;
          bit >>= 1;
        }
      }
      const t = this.coast.get(m);
      if (t !== undefined) this.set8(this.mapAt(bx, si), t);
    }
  }

  // f022 风: [9bf9] = random(8) + 1, [9bf8] = random(8) × 5 / 7; [9bf2 + (i % 6)] (i = [9bf8] .. [9bf8] + 5) = 与风向的距离换算
  wind(): void {
    this.set8(0x9bf9, this.rnd(8) + 1);
    const di = Math.floor((this.rnd(8) * 5) / 7);
    this.set8(0x9bf8, di);
    for (let si = di; si < di + 6; si++) {
      const v = si - di > 3 ? di - si + 7 : si - di + 1;
      this.set8(0x9bf2 + (si % 6), v);
    }
  }

  // f754 配置: 各方方向 (f63b), 以方 1 舰队的位置为准换算成 5 × 5 的格 → f66f
  place(): void {
    const m = this.m, B1 = fleetByAddr(m, this.u16(0x97ec)), x0 = btS16(B1.x), y0 = btS16(B1.y);
    for (let k = 0; k < 4; k++) {
      const E = 0x97e0 + 8 * k;
      if (!this.u16(E + 4)) continue;
      this.sideDir(E);                                                  // f63b
      const F = fleetByAddr(m, this.u16(E + 4));
      let gx = btS16(F.x) - x0 + 2; const cy = btS16(F.y) - y0 + 2;
      if (gx < 0) gx = 0;
      if (gx > 4) gx = 4;
      let gy = cy < 0 ? 0 : cy;                                         // 原版: cy ≥ 0 时 di = cy (再夹到 4), 否则 di = 0
      if (gy > 4) gy = 4;
      this.placeSide(E, gx * 8 + 0x0a, (gy + 1) * 8);                   // f66f
    }
  }

  // f63b 方向 = (舰队 +1a × 5 / 7) % 6
  sideDir(E: number): void {
    const d = Math.trunc(((5 * fleetByAddr(this.m, this.u16(E + 4)).dir) & 0xffff) / 7) % 6;
    for (let si = this.u16(E); si; si = this.u16(si + 8)) this.set8(si + 0x0a, d);
  }

  inMap(x: number, y: number): boolean { return x >= 0 && x < 0x34 && y >= 0 && y < 0x30; }      // d6dd
  side(B: number): number { return this.u8(B + 0x0d) >> 4; }                                     // d626

  // f66f 旗舰放在 (x, y) 附近 (±8 的空海格), 其余的船在旗舰 ±4 内 (找到空海格为止, 同一艘一直重抽); 地图格 |= 0x20 << (方 & 1)
  placeSide(E: number, cx: number, cy: number): void {
    let x = cx, y = cy;
    let di = this.u16(E);
    const flagSlot = di ? shipSlotByAddr(this.m, this.u16(di + 2)) : null;
    const isFortress = Boolean(this.m.isGaiden && flagSlot && isSeaFortressType(this.m.ship(flagSlot.ship).type));
    if (isFortress) {
      x = Math.max(4, Math.min(0x2f, cx));
      y = Math.max(4, Math.min(0x2b, cy));
      const bit = 0x20 << (this.side(di) & 1);
      let partIdx = 0;
      for (; di; di = this.u16(di + 8), partIdx++) {
        const [ox, oy] = SEA_FORTRESS_HEX_OFFSETS[partIdx] ?? [0, 0];
        const sx = Math.max(1, Math.min(0x32, x + ox));
        const sy = Math.max(1, Math.min(0x2e, y + oy));
        const q = (0x34 * sy + sx) & 0xffff;
        this.and8(0x8e14 + q, 0x1f); // 确保要塞占用格为海面
        this.set16(di + 4, q);
        this.or8(0x8e14 + q, bit);
      }
      return;
    }
    while (!this.inMap(x, y) || (this.u8(this.mapAt(x, y)) & 0xe0)) { x = this.rnd(0x10) + cx - 8; y = this.rnd(0x10) + cy - 8; }
    const p = (0x34 * y + x) & 0xffff;
    this.set16(di + 4, p);
    const bit = 0x20 << (this.side(di) & 1);
    this.or8(0x8e14 + p, bit);
    for (di = this.u16(di + 8); di;) {
      const sx = this.rnd(8) + x - 4, sy = this.rnd(8) + y - 4;
      if (!this.inMap(sx, sy) || (this.u8(this.mapAt(sx, sy)) & 0xe0)) continue;
      const q = (0x34 * sy + sx) & 0xffff;
      this.set16(di + 4, q); this.or8(0x8e14 + q, bit);
      di = this.u16(di + 8);
    }
  }

  // f82c 窗口左上: 主角舰队那一方的旗舰 (f7e3: 栏 − 6 (0..0x27), 列 − 6 (0..0x24))
  viewOrigin(): void {
    for (let k = 0; k < 4; k++) {
      const E = 0x97e0 + 8 * k;
      if (this.u16(E + 4) === this.heroFleet) this.viewFor(this.u16(E));
    }
  }

  // f7e3 以船 B 为准的窗口左上: 栏 − 6 (0..0x27)、列 − 6 (0..0x24)
  viewFor(B: number): void {
    this._hdCamOverride = null;
    const [x, y] = this.pos(B);
    this.set8(0x9bf0, 0); this.set8(0x9bef, 0);
    if (x > 6) { this.set8(0x9bef, x - 6); if (this.u8(0x9bef) > 0x27) this.set8(0x9bef, 0x27); }
    if (y > 6) { this.set8(0x9bf0, y - 6); if (this.u8(0x9bf0) > 0x24) this.set8(0x9bf0, 0x24); }
  }

  // ================= 画面 =================
  // c581 右侧面板: GRAPH.DAT #0x1a 于 (0x1a0, 0)、c327、小地图底色、风向盘 ([0c86] + 0x490 + 0x320 × ((15 × 风向 − 风向 / 3) / 10))、c2ee
  drawPanel(): void {
    const graph = this.c.graph!;
    const scr = this.c.scr;
    graph.draw(0x1a, 0x1a0, 0);
    this.status();                                                      // c327
    scr.fillCols(0x35, 8, 0x1a, 0xc0, 5);
    const w = this.u8(0x9bf8), si = (Math.trunc((0x0f * w - Math.floor(w / 3)) / 10) * 0x320) & 0xffff;
    const dialIdx = Math.min(8, Math.max(0, Math.trunc(si / 0x320)));
    this.c.art?.drawSheetTile(scr, "dials", dialIdx, 0x37 * 8, 0xe6);
    this.msgArea();                                                     // c2ee
  }

  // c2ee 消息区: 0906(0x35, 0x148, 0x18, 0x38, 0), 左右边界 0x36 / 0x4b, 光标 (0x36, 0x150), 字符串 9cb8
  msgArea(): void {
    const scr = this.c.scr;
    const con = this.c.con!;
    this._msgRaw = [];
    this._wideMsg = "";
    scr.fillCols(0x35, 0x148, 0x18, 0x38, 0);
    con.right = 0x4b; con.left = 0x36; con.setCursor(0x36, 0x150);
    con.puts(this.ds(0x9cb8));
  }

  // c327 状态: 主角旗舰的 耐久 / 水手 / 转向 / 推进 / 砲弹、船名、时辰
  status(): void {
    const scr = this.c.scr;
    const con = this.c.con!;
    const printf = this.c.printf!;
    const m = this.m;
    con.left = 0x36; con.right = 0x4d;
    con.puts(this.ds(0x9cc0));
    let B = 0;
    let di: ReturnType<typeof shipSlotByAddr> | null = null;
    let R: ReturnType<WorldModel["ship"]> | null = null;
    let T: ReturnType<WorldModel["shipType"]> | null = null;
    for (let k = 0; k < 4; k++) {
      const E = 0x97e0 + 8 * k;
      if (this.u16(E + 4) !== this.heroFleet) continue;
      B = this.u16(E); di = shipSlotByAddr(m, this.u16(B + 2)); R = m.ship(di.ship); T = m.shipType(R.type);
      break;
    }
    scr.fillCols(0x3f, 0xe8, 0x0e, 0x50, 7);
    scr.fillCols(0x3b, 0x118, 1, 0x10, 7);
    scr.fillCols(0x3b, 0xd4, 1, 0x10, 7);
    con.setCursor(0x37, 0xd4); printf(this.ds(0x9cc8));
    con.setCursor(0x37, 0x118); con.puts(this.ds(0x9ccd));
    con.setCursor(0x3f, 0xe8); con.puts(this.ds(0x9cd2));
    con.setCursor(0x3f, 0xf8); con.puts(this.ds(0x9cd9));
    con.setCursor(0x3f, 0x108); con.puts(this.ds(0x9ce0));
    con.setCursor(0x3f, 0x118); con.puts(this.ds(0x9ce7));
    con.setCursor(0x3f, 0x128); con.puts(this.ds(0x9cee));
    con.setCursor(0x3e, 0xd8); printf(this.ds(0x9cf5), R!.nameBytes);
    const t = this.c.rt!.time & 0xff;
    con.setCursor(0x38, 0x128); printf(this.ds(0x9cfa), Math.floor(t / 3));
    con.setCursor(0x3b, 0x128); printf(this.ds(0x9cfe), (t % 3) * 0x14);
    con.setCursor(0x46, 0xe8); printf(this.ds(0x9d03), di!.durability, di!.maxDurability);
    con.setCursor(0x46, 0xf8); printf(this.ds(0x9d0b), di!.crew, R!.maxCrew);
    con.setCursor(0x46, 0x108); printf(this.ds(0x9d13), di!.turn, T!.turn);
    con.setCursor(0x46, 0x118); printf(this.ds(0x9d1b), di!.propulsion, T!.propulsion);
    con.setCursor(0x46, 0x128); printf(this.ds(0x9d23), this.u16(B + 0x0e));
  }

  // be86 (栏, 列) 在窗口内 (13 × 12)
  inView(x: number, y: number): boolean {
    const ox = this.u8(0x9bef), oy = this.u8(0x9bf0);
    return ox <= x && ox + 0x0d > x && oy <= y && oy + 0x0c > y;
  }

  // c5ff = c2cf 窗口内所有图块 (c2a4 → c14e) + c0e6 小地图的陆地
  drawField(): void {
    this._hdMarks?.clear();
    for (let y = 0; y < 0x30; y++) for (let x = 0; x < 0x34; x++) if (this.inView(x, y)) this.tile(x, y);
    this.miniLand();
  }

  // 02a7 模式 1/2/3 (XOR/AND/OR) 的 4 平面交错图 (移植版的画面是索引像素: 4 个平面的运算 = 索引的比特运算)
  putOp(col: number, y: number, w: number, h: number, mode: number, src: Uint8Array, off: number): number {
    const scr = this.c.scr;
    if (mode === 0) return scr.putPlanar(col, y, w, h, src, off);
    if (!scr.inBounds(col, y, w, h)) return -1;
    const fb = scr.fb; let s = off;
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++, s += 4) {
      const o = (y + r) * 640 + (col + c) * 8, p0 = src[s], p1 = src[s + 1], p2 = src[s + 2], p3 = src[s + 3];
      for (let i = 0; i < 8; i++) {
        const b = 7 - i, v = ((p0 >> b) & 1) | (((p1 >> b) & 1) << 1) | (((p2 >> b) & 1) << 2) | (((p3 >> b) & 1) << 3);
        if (mode === 1) fb[o + i] ^= v; else if (mode === 2) fb[o + i] &= v; else fb[o + i] |= v;
      }
    }
    scr.dirty = true;
    return 0;
  }

  // c14e 一格图块 (naval_battle.png): 偶数栏整张 (最下一列再补下一列的上半); 奇数栏下移半格
  tile(x: number, y: number): void {
    const { scr, art } = this.c;
    const cx = x - this.u8(0x9bef), si = y - this.u8(0x9bf0);
    const t = this.u8(this.mapAt(x, y)) & 0x1f;
    const belowT = this.u8(this.mapAt(x, btUmin(y + 1, 0x2f))) & 0x1f;
    const dx = cx * 32;
    if (x & 1) {
      if (si === 0) art?.drawSheetTile(scr, "naval_battle", t, dx, si << 5);
      else art?.drawSheetTile(scr, "naval_battle", t, dx, (si << 5) + 0x10, { syOff: 16, sh: 16 });
      art?.drawSheetTile(scr, "naval_battle", belowT, dx, (si + 1) << 5, { syOff: 0, sh: 16 });
    } else {
      art?.drawSheetTile(scr, "naval_battle", t, dx, si << 5);
      if (si === 0x0b) art?.drawSheetTile(scr, "naval_battle", belowT, dx, 0x180, { syOff: 0, sh: 16 });
    }
  }

  // c0e6 小地图的陆地: 0636 点阵 DS:9bfe + (栏 % 2) × 4, 模式 0x400 (色 0) 于 (0x35 + 栏 / 2, (列 + 2) × 4)
  miniLand(): void {
    for (let y = 0; y < 0x30; y++) for (let x = 0; x < 0x34; x++)
      if (this.u8(this.mapAt(x, y)) & 0x80) this.miniDot(x, y, 0x400);
  }

  miniDot(x: number, y: number, mode: number): void {
    this.c.scr.glyphMode(0x35 + Math.trunc(x / 2), (y + 2) * 4, 1, 4, this.W.subarray(0x9bfe + (x % 2) * 4), mode);
  }   // be49 / c0e6

  // c0ad 所有的船: c05d (战场) + beb7 (小地图)
  drawShips(): void {
    for (let k = 0; k < 4; k++) for (let si = this.u16(0x97e0 + 8 * k); si; si = this.u16(si + 8)) { this.drawShip(si); this.miniShip(si); }
  }

  // c05d: 在窗口内、船位 +2 (耐久) ≠ 0、未沉 (+0c bit6) → bf16 (外传洋上要塞损毁部件仍绘制残骸)
  drawShip(B: number): void {
    const [x, y] = this.pos(B);
    if (!this.inView(x, y)) return;
    const S = shipSlotByAddr(this.m, this.u16(B + 2));
    const shipType = this.m.ship(S.ship).type;
    const destroyed = !S.durability || Boolean(this.u8(B + 0x0c) & 0x40);
    if (destroyed && !(this.m.isGaiden && isSeaFortressType(shipType))) return;
    this.shipSprite(B, x, y);
  }

  // bf16 船的图
  shipSprite(B: number, x: number, y: number): void {
    const scr = this.c.scr;
    const con = this.c.con!;
    const printf = this.c.printf!;
    const art = this.c.art;
    const m = this.m, fl = this.u8(B + 0x0d);
    const S = shipSlotByAddr(m, this.u16(B + 2));
    const cx = x - this.u8(0x9bef), cy = y - this.u8(0x9bf0), dy = x % 2 === 1 ? 0x10 : 0;
    const X = cx << 2, Y = (cy << 5) + dy;
    const shipType = m.ship(S.ship).type;
    if (m.isGaiden && isSeaFortressType(shipType)) {
      const destroyed = !S.durability || Boolean(this.u8(B + 0x0c) & 0x40);
      art?.drawSheetTile(scr, "battle_fortress", fortressSpriteIndex(shipType, destroyed), X * 8, Y, { transparent: true });
      if (destroyed || !S.crew) return;
      con.puts(this.ds(this.u16(0x97e0 + ((fl & 0x30) >> 1)) === B ? 0x9ca6 : 0x9cad));
      con.setCursor((fl & 0x20 ? 3 : 0) + X, Y);
      printf(this.ds(0x9cb4), fl & 0x0f);
      return;
    }
    let di = fl & 0x80 ? 0 : 1;
    if (!(m.ship(S.ship).flags & 0x10)) di += 2;
    const idx = di * 6 + this.u8(B + 0x0a);
    art?.drawSheetTile(scr, "battle_ships", idx, X * 8, Y, { transparent: true });
    if (!S.crew) return;
    con.puts(this.ds(this.u16(0x97e0 + ((fl & 0x30) >> 1)) === B ? 0x9ca6 : 0x9cad));
    con.setCursor((fl & 0x20 ? 3 : 0) + X, Y);
    printf(this.ds(0x9cb4), fl & 0x0f);
  }

  // beb7 小地图的船: 主角方 (bit7) 色 7 (bit6 时 6), 对方 色 2 (bit6 时 3)
  miniShip(B: number): void {
    if (!shipSlotByAddr(this.m, this.u16(B + 2)).durability || (this.u8(B + 0x0c) & 0x40)) return;
    const [x, y] = this.pos(B), fl = this.u8(B + 0x0d);
    const c = fl & 0x80 ? (fl & 0x40 ? 6 : 7) : (fl & 0x40 ? 3 : 2);
    this.miniDot(x, y, 0x400 | c);
  }

  // bcfa 淡入战场调色盘 (DS:9c76), [03ea] = 0 且未反色时开始调色盘循环 16ee(DS:9c6e, 4, 0x10)
  async fadeIn(): Promise<void> {
    const palette = this.c.palette!;
    await palette.fadeTo(palette.table("battle"));
    if (!palette.ending && !palette.invert) {
      const frames = [0, 1, 2, 3].map(i => { const p = this.u16(0x9c6e + 2 * i); return Array.from({ length: 8 }, (_, j) => this.u16(p + 2 * j)); });
      palette.startCycle(frames, 0x10);
    }
  }

  // ================= 开战前的对话 fcdb =================
  // f95d: 剧本窗口 n (2e09:3c76) + 头像 (2e09:3e62 = 31ef2: 目前窗口的头像位置画人物记录 R)
  async talkWin(n: number, R: number | PersonView): Promise<{ op_win_close(): Promise<void> }> {
    const P = typeof R === "number" ? personByAddr(this.m, R) : R;
    if (this.sea.b.beginWideTalk(() => {
      const id = Math.trunc(((P.addr - this.m.person(0).addr) & 0xffff) / WorldConst.PERSON_RECORD_SIZE);
      return this.sea.b.resolvePersonPortrait(id);
    })) {
      return { op_win_close: async () => { this.sea.b.endWideTalk(); } };
    }
    const sc = (this.c.events ??= new Scenario(this.c)) as Scenario & {
      op_win_open?: (arg: { win: number }) => Promise<void>;
      op_win_close?: () => Promise<void>;
      cur?: number;
      W?: (idx: number) => { faceX: number; faceY: number };
    };
    await sc.init();
    await sc.op_win_open?.({ win: n });
    if ((sc.cur ?? -1) >= 0 && sc.W) {
      const w = sc.W(sc.cur!);
      this.c.kao!.drawPerson(this.c.scr, personRawBytes(P), w.faceX, w.faceY);
    }
    return { op_win_close: async () => { await sc.op_win_close?.(); } };
  }

  async closeAllWin(): Promise<void> {
    await this.ui.primitives.closeTalkOrFallback(async () => {
      const sc = (this.c.events ??= new Scenario(this.c));
      await sc.init();
      await sc.closeAll();
    });
  }   // 2e09:3d2b

  async parley(arg: number): Promise<number> {
    return this.u8(0x97e6) === this.m.globals.hero ? this.parleyHero(arg) : this.parleyEnemy();
  }

  // f972 主角开战: 对方是海盗 (舰队 / 10 = 6 或 +31 & 0f = 6) → 0x32b (剧本开战时 0x32a) …; 其他 → 0x32c, 对方 0x32e / 0x330 / 0x32f (是 → [9bfb] = 2, 不打)
  async parleyHero(arg: number): Promise<number> {
    const wm = this.m, message = this.c.message!, menu = this.c.menu!, H = wm.heroPerson();
    let di = 0;
    const si = wm.person(this.u8(0x97ee));
    let f = si.fleet;
    if ((si.face & 0x0f) === 6) f = 0x3c;
    await this.talkWin(2, H);
    let m: number;
    if (Math.floor(f / 10) === 6) {
      message(arg ? 0x32a : 0x32b, si.givenNameBytes, si.familyNameBytes);
      await menu.waitPrompt();
      await this.talkWin(1, si);
      m = 0x32d;
    } else {
      message(0x32c); await menu.waitPrompt();
      await this.talkWin(1, si);
      if (f % 10 !== 0 && f % 10 < 5) {
        if (((this.u16(0x9d42) * 3) & 0xffff) >>> 1 < this.u16(0x9d40)) {
          message(0x32f);
          di = await menu.yesNo();
          if (di) this.set8(0x9bfb, 2);
          await this.closeAllWin();
          return di;
        }
        m = 0x330;
      } else m = 0x32e;
    }
    message(m); await menu.waitPrompt();
    await this.closeAllWin();
    return di;
  }

  // fa5b 对方开战
  async parleyEnemy(): Promise<number> {
    const wm = this.m, message = this.c.message!, menu = this.c.menu!, b = this.sea.b, nations = this.nations, H = wm.heroPerson();
    let di = 0;
    const si = wm.person(this.u8(0x97e6));
    let f = si.fleet;
    if ((si.face & 0x0f) === 6) f = 0x3c;
    await this.talkWin(1, si);
    if (Math.floor(f / 10) === 6) message(0x331);
    else if (wm.fleet(f).mission === 3) message(0x332, H.familyNameBytes, nations[Math.floor(si.fleet / 10)]);
    else message(0x333, nations[H.face & 0x0f]);
    await menu.waitPrompt();
    b.crewSpeaks();                                                     // 909b
    message(((this.u16(0x9d40) * 3) & 0xffff) >>> 1 >= this.u16(0x9d42) ? 0x335 : 0x334);
    menu.wideMenuTitle = "战前抉择";
    const r = await menu.popupMenu(this.c.menuItems!(0x36), 0);         // 2e09:57aa(0x36) + 0fea:46ec (3 项)
    menu.wideMenuTitle = "";
    await b.closeTalk();                                                // 796d
    if (r === 1) {
      b.crewSpeaks();
      const x = this.rnd(0x96);
      if (H.navLevel + H.getStats(7) > x) { message(0x336); this.set8(0x9bfb, 3); di = 1; }
      else message(0x338);
      await menu.waitPrompt(); await b.closeTalk();
    } else if (r === 2) {
      await this.talkWin(1, si);
      let keep: number;
      if (Math.floor(f / 10) !== 6) {
        message(0x339);
        b.money = Math.trunc(b.money * 2 / 3);                          // 解限后两倍可超出有符号 32 位
        keep = 2;
      } else {
        message(0x33a); await menu.waitPrompt();
        await this.talkWin(1, si);
        const m = b.money;
        if (m < 1000) { message(0x33b); b.money = m + 1000; }
        else if (m < 10000) message(0x33c);
        else { message(0x33d); b.money = 5000; }
        keep = 0;
      }
      await menu.waitPrompt();
      for (let i = 0; i < 10; i++) {
        if ((heroShipSlot(wm, i).flags & 0x30) !== 0x10) continue;
        const M = wm.crewSlot(i);
        for (let k = 0; k < 5; k++) {
          const v = Math.trunc((btS16(M.getCargoAmts(k)) * keep) / 3);
          M.setCargoAmts(k, v);
          if (!(v & 0xffff)) M.setCargoGoods(k, 0xff);
        }
      }
      this.set8(0x9bfb, 9); di = 1;
    }
    await this.closeAllWin();
    return di;
  }

  // f89e 双方战力差距大 ([9d40] + 20 ≤ [9d42]) 时, 主角方旗舰之后忠诚 (+2b) < 40 的船长带船离队
  async desert(): Promise<void> {
    if (((this.u16(0x9d40) + 0x14) & 0xffff) > this.u16(0x9d42)) return;
    const m = this.m, message = this.c.message!, menu = this.c.menu!;
    let E = 0x97e0;
    for (let dx = 0; dx < 4; dx++, E += 8) if (this.u16(E + 4) === this.heroFleet) break;
    let prev = this.u16(E);
    for (let si = this.u16(prev + 8); si; si = this.u16(prev + 8)) {
      const P = personByAddr(m, this.u16(si));
      if (P.loyalty >= 0x28) { prev = si; continue; }
      const sc = await this.talkWin(2, P);
      message(0x313 + (P.flags >> 6), P.familyNameBytes);
      await menu.waitPrompt();
      await sc.op_win_close();                                          // 2e09:3cce
      this.leave(this.heroSlotIndex(si));                               // eb9e → eb3f
      this.set16(prev + 8, this.u16(si + 8));
      this.and8(0x8e14 + this.u16(si + 4), 0x1f);
    }
  }

  // eb3f 主角舰队第 i 艘的船长离队
  leave(i: number): void {
    const m = this.m, M = m.crewSlot(i), cap = M.captain, P = m.person(cap);
    for (let k = 0; k < 0x1e; k++) if (m.partyCrew(k) === cap) m.setPartyCrew(k, 0xff);
    this.sea.b.removeShip(i);                                           // seg0:5deb
    P.role = 0; P.fleet = 0xff; P.stayPort = this.rnd(0x36) + 3;
  }

  // ================= fe9a 主循环 =================
  async mainLoop(): Promise<void> {
    const rt = this.c.rt!;
    while ((rt.time & 0xff) < 0x3f) {
      for (let k = 0; k < 4; k++) { const E = 0x97e0 + 8 * k; this.set16(E + 2, this.u16(E)); }
      for (let di = 0; di < 10; di++) {
        for (let k = 0; k < 4; k++) {
          this.set16(0x9bc0, 0x97e0 + 8 * k);
          this.set16(0x9bc2, this.u16(0x97e0 + 8 * k + 2));
          if (!(await this.turn())) return;
        }
      }
      rt.time = (rt.time + 1) & 0xff;
    }
    this.set8(0x9bfb, 1);
  }

  // fdb8 一方行动
  async turn(): Promise<number> {
    let si = 1;
    if (this.c.palette!.ending || this.u8(0x9bfb)) return 0;
    const B = this.u16(0x9bc2);
    if (!B) return si;
    const S = shipSlotByAddr(this.m, this.u16(B + 2));
    if (S.durability && S.crew && !(this.u8(B + 0x0c) & 0x40)) {
      const E = this.u16(0x9bc0);
      if (this.u16(E + 4) === this.heroFleet && this.u16(E) === B) si = await this.playerTurn();   // b8b1
      else si = await this.cpuTurn();                                                               // a3ce
    }
    this.set16(this.u16(0x9bc0) + 2, this.u16(this.u16(0x9bc2) + 8));
    this.status();                                                      // c327
    await this.c.sys.waitTicks(8);                                      // 5998(8)
    return si;
  }

  // ================= a3ce 电脑行动 (RE_NOTES 30.10) =================
  get mv2(): Uint8Array { return (this.c.battleMv2 ??= new Uint8Array(0x10000)); }
  get mv3(): Uint8Array { return (this.c.battleMv3 ??= new Uint8Array(0x10000)); }

  async cpuTurn(): Promise<number> {
    const cur = this.u16(0x9bc2);
    if (!this.alive(cur)) return 1;
    if (!this.flagHealthy()) this.or8(cur + 0x0c, 8);                  // 9aaa
    this.cpuMaps();                                                     // a263
    this.cpuGoal();                                                     // a238
    this.cpuPath();                                                     // e54f
    await this.runPath();                                               // a2d5
    await this.cpuAttack();                                             // a2a7
    return this.endCheck();                                             // a35e
  }

  // 9aaa 本方旗舰健全: 水手 > 船型 +12 × 4 / 10 (有号)、耐久 > 最大耐久 × 4 / 10 (的低字节)、未沉
  flagHealthy(): 0 | 1 {
    const B = this.u16(this.u16(0x9bc0)), S = shipSlotByAddr(this.m, this.u16(B + 2)), R = this.m.ship(S.ship);
    if (Math.trunc(btS16((R.maxCrew << 2) & 0xffff) / 10) >= btS16(S.crew)) return 0;
    if ((Math.trunc(btS16((S.maxDurability << 2) & 0xffff) / 10) & 0xff) >= S.durability) return 0;
    return this.u8(B + 0x0c) & 0x40 ? 0 : 1;
  }

  distTo(B: number, x: number, y: number): number {
    const [bx, by] = this.pos(B);
    return this.dist(bx, by, x, y) & 0xff;
  }   // d5b6

  // a263 + e1c6
  cpuMaps(): void {
    this.mvFill(0x0f); this.mv3.fill(0, 0x2000, 0x2000 + 0x9c0); this.mv2.fill(0, 0x2000, 0x2000 + 0x9c0);
    const cur = this.u16(0x9bc2), pts = this.movePts(cur), [x, y] = this.pos(cur), dir = this.u8(cur + 0x0a);
    this.mv[this.mvAt(this.s16(cur + 4))] |= 0x10;
    this.threat();                                                      // dd88
    for (let k = 5; k < 8; k++) this.attackVal(x, y, (dir + k) % 6);   // de1f
    this.cpuReach(this.u16(cur + 4), dir, pts, this.u8(cur + 0x0b));    // df41
    this.allyBlock();                                                   // e18d
  }

  // dd88 / dd14
  threat(): void {
    let E = this.enemySide(this.u16(0x9bc2));
    for (let k = 0; k < 2; k++, E = (E + 0x10) & 0xffff)
      for (let B = this.u16(E); B; B = this.u16(B + 8)) {
        const [x, y] = this.pos(B);
        for (let yy = y - 5; yy <= y + 5; yy++) for (let xx = x - 5; xx <= x + 5; xx++) {
          if (!this.inMap(xx, yy)) continue;
          const i = this.mvAt((0x34 * yy + xx) & 0xffff), d = this.dist(x, y, xx, yy) & 0xff;
          if (!d) continue;
          if (this.inRange(B, x, y, xx, yy, this.u8(B + 0x0a))) this.mv2[i] += this.u8(B + 0x0f + d);
          if (d === 1) this.mv2[i] += this.u8(B + 0x16);
        }
      }
  }

  // de1f(x, y, dir)
  attackVal(x: number, y: number, dir: number): void {
    const cur = this.u16(0x9bc2), f = this.u8(cur + 0x0c);
    if (!(f & 3)) return;
    const g = f & 0x10 ? 2 : 1, b = f & 0x10 ? 1 : 2, i = this.mvAt((0x34 * y + x) & 0xffff);
    let E = this.enemySide(cur);
    for (let k = 0; k < 2; k++, E = (E + 0x10) & 0xffff)
      for (let T = this.u16(E); T; T = this.u16(T + 8)) {
        const [tx, ty] = this.pos(T), d = this.dist(x, y, tx, ty) & 0xff;
        if (this.inRange(cur, x, y, tx, ty, dir)) {
          const v = (this.u8(T + 0x0f + d) * g) & 0xff;
          if (v >= this.mv3[i]) { this.mv3[i] = v; this.mv[i] = (dir | 0x80) & 0xff; }
        }
        if (d === 1) {
          const v = (this.u8(T + 0x16) * b) & 0xff;
          if (v >= this.mv3[i]) { this.mv3[i] = v; this.mv[i] = (dir | 0x80) & 0xff; }
        }
      }
  }

  // df41(p, dir, pts, mom)
  cpuReach(p: number, dir: number, pts: number, mom: number): void {
    const cur = this.u16(0x9bc2), m = btUmin(0x64, (this.inertia(cur) + mom) & 0xffff) & 0xff;
    for (let k = 5; k < 8; k++) {
      if (m < 0x32 && k !== 6) continue;                                // d786
      const nd = (k + dir) % 6, [nx, ny] = this.nb(p, nd), cost = this.stepCost(cur, nd, dir);
      if (!this.inMap(nx, ny) || (this.u8(this.mapAt(nx, ny)) & 0xe0) || cost > pts) continue;
      this.attackVal(nx, ny, nd);                                       // de1f
      this.mv[this.mvAt(p)] |= 0x10;
      this.cpuReach((0x34 * ny + nx) & 0xffff, nd, (pts - cost) & 0xff, k === 6 ? m : 0);
    }
  }

  // e18d / e065
  allyBlock(): void {
    const cur = this.u16(0x9bc2);
    let E = 0x97e0 + ((this.side(cur) & 1) << 3);                       // d641
    for (let k = 0; k < 2; k++, E = (E + 0x10) & 0xffff) for (let B = this.u16(E); B; B = this.u16(B + 8)) this.allyCells(B);
  }

  allyCells(B: number): void {
    if (!this.alive(B)) return;
    const cur = this.u16(0x9bc2), [x, y] = this.pos(B), [cx, cy] = this.pos(cur);
    let free = 0, n = 0;
    for (let d = 0; d < 6; d++) {
      const [nx, ny] = this.nb((0x34 * y + x) & 0xffff, d), si = (0x34 * ny + nx) & 0xffff;
      if (!this.inMap(nx, ny)) continue;
      if ((this.u8(this.mapAt(nx, ny)) & 0xe0) && !(nx === cx && ny === cy)) n++;
      else free = si;
      if (this.u8(B + 0x0a) === d && (this.mv[this.mvAt(si)] & 0x10)) this.mv[this.mvAt(si)] = 0x0f;
    }
    if (n === 5 && (this.mv[this.mvAt(free)] & 0x10)) this.mv[this.mvAt(free)] = 0x0f;
  }

  // a238 目的地 [9bc4]
  cpuGoal(): void {
    const f = this.u8(this.u16(0x9bc2) + 0x0c) & 0x0f;
    if (f < 2) this.goalSafe();
    else if (f < 4) { const cur = this.u16(0x9bc2), T = this.u8(cur + 0x0c) & 0x80 ? this.u16(cur + 6) : this.u16(this.enemySide(cur)); this.approach(...this.pos(T)); }   // a145
    else if (f < 6) this.goalGuard();                                   // a008
    else if (f < 8) this.approach(...this.pos(this.u16(this.u16(0x9bc0))));   // 9fe7
    else this.goalFlee();                                               // 9dc9
  }

  // a17e
  goalSafe(): void {
    const cur = this.u16(0x9bc2);
    let bt = 0xff, bd = 0, bx = 0, by = 0;
    for (let y = 0; y < 0x30; y++) for (let x = 0; x < 0x34; x++) {
      const i = 0x2000 + y * 0x34 + x;
      if (!(this.mv[i] & 0x10)) continue;
      const d = this.distTo(cur, x, y), t = this.mv2[i];
      if (t < bt || (t === bt && bd < d)) { bx = x; by = y; bd = d; bt = t; }
    }
    this.set16(0x9bc4, (by * 0x34 + bx) & 0xffff);
  }

  // 9eb3(tx, ty)
  approach(tx: number, ty: number): void {
    const cur = this.u16(0x9bc2);
    let b9 = 0, b8 = 0, b7 = 0xff, bx = 0, by = 0;
    for (let y = 0; y < 0x30; y++) for (let x = 0; x < 0x34; x++) {
      const i = 0x2000 + y * 0x34 + x;
      if (!(this.mv[i] & 0x10)) continue;
      const d2 = btUmax(this.dist(x, y, tx, ty) & 0xff, this.u8(cur + 0x15)) & 0xff, d4 = this.distTo(cur, x, y), v3 = this.mv3[i];
      const a = Math.floor((((((0x0c - btUmin(d2, 0x0a)) & 0xffff) * b8) & 0xffff) * 0x0a & 0xffff) / 0x64) & 0xff;
      const b1 = (Math.trunc((a + 9) / 10) * 10) & 0xff;
      if (d2 < b7 || (d2 === b7 && (b1 < v3 || (b1 === v3 && b9 < d4)))) { bx = x; by = y; b8 = v3; b7 = d2; b9 = d4; }
    }
    this.set16(0x9bc4, (by * 0x34 + bx) & 0xffff);
  }

  // a008
  goalGuard(): void {
    const cur = this.u16(0x9bc2), [fx, fy] = this.pos(this.u16(this.u16(0x9bc0)));
    let b7 = 0xff, b8 = 0xff, b9 = 0, bx = 0, by = 0;
    for (let y = 0; y < 0x30; y++) for (let x = 0; x < 0x34; x++) {
      const i = 0x2000 + y * 0x34 + x;
      if (!(this.mv[i] & 0x10)) continue;
      const d2 = this.dist(x, y, fx, fy) & 0xff, d4 = this.distTo(cur, x, y), v3 = this.mv2[i];
      const a = Math.floor((((btUmin(d2, 0x0a) * b8) & 0xffff) * 0x0a & 0xffff) / 0x64) & 0xff;
      const b1 = (Math.trunc((a + 9) / 10) * 10) & 0xff;
      if (b7 > d2 || (b7 === d2 && (b1 > v3 || (b1 === v3 && b9 < d4)))) { bx = x; by = y; b8 = v3; b7 = d2; b9 = d4; }
    }
    this.set16(0x9bc4, (by * 0x34 + bx) & 0xffff);
  }

  // 9dc9
  goalFlee(): void {
    const cur = this.u16(0x9bc2), [x0, y0] = this.pos(cur);
    if (this.edgeSea(x0, y0)) { this.leaveField(cur); return; }
    let be = 0, bex = 0, bey = 0;
    const o = { best: 0xff, x: 0, y: 0 };
    for (let y = 0; y < 0x30; y++) for (let x = 0; x < 0x34; x++) {
      if (!(this.mv[0x2000 + y * 0x34 + x] & 0x10)) continue;
      const d = this.distTo(cur, x, y);
      if (this.edgeSea(x, y)) { if (be < d) { bex = x; bey = y; be = d; } }
      else this.corner(x, y, o);
    }
    const tx = be ? bex : o.x, ty = be ? bey : o.y;
    this.set16(0x9bc4, (ty * 0x34 + tx) & 0xffff);
  }

  // 9b4d
  corner(x: number, y: number, o: { best: number; x: number; y: number }): void {
    const P: Array<[number, number, number]> = [
      [0, 0, 0x8e14], [0x33, 0, 0x9870], [0, 0x2f, 0x8e43], [0x33, 0x2f, 0x989f],
      [0x19, 0, 0x9328], [0x1a, 0, 0x935c], [0, 0x17, 0x8e2b], [0, 0x18, 0x8e2c],
      [0x33, 0x17, 0x9887], [0x33, 0x18, 0x9888], [0x19, 0x2f, 0x9357], [0x1a, 0x2f, 0x938b],
    ];
    for (const [tx, ty, a] of P) { const d = this.dist(x, y, tx, ty) & 0xff; if (d < o.best && !(this.u8(a) & 0x80)) { o.x = x; o.y = y; o.best = d; } }
  }

  // e54f
  cpuPath(): void {
    for (let i = 0; i < 0x0a; i++) { this.set8(0x9bc6 + i, 0x0f); this.set8(0x9d30 + i, 0x0f); }
    const cur = this.u16(0x9bc2), pts = this.movePts(cur);
    this.set8(0x9d3a, 0x0f);
    if (this.u16(cur + 4) === this.u16(0x9bc4)) this.set8(0x9bc6, this.faceDir());
    else this.pathRec(this.u16(cur + 4), this.u8(cur + 0x0a), pts, 0x9d30, this.u8(cur + 0x0b));
  }

  // e447
  faceDir(): number {
    const cur = this.u16(0x9bc2), v = this.mv[this.mvAt(this.s16(cur + 4))];
    if (v & 0x80) return v & 0x0f;
    const T = this.u8(cur + 0x0c) & 0x80 ? this.u16(cur + 6) : this.u16(this.enemySide(cur));
    const [tx, ty] = this.pos(T), dir = this.u8(cur + 0x0a), p = this.s16(cur + 4);
    let bd = 0xff, r = 0xff;
    for (let k = 5; k < 8; k++) { const nd = (dir + k) % 6, [nx, ny] = this.nb(p, nd), d = this.dist(nx, ny, tx, ty) & 0xff; if (d < bd) { bd = d; r = nd; } }
    return r;
  }

  // e31f
  pathRec(p: number, dir: number, pts: number, ptr: number, mom: number): void {
    if ((p & 0xffff) === this.u16(0x9bc4)) { this.pathEnd(p, dir); return; }
    const cur = this.u16(0x9bc2), m = btUmin(0x64, (this.inertia(cur) + mom) & 0xffff) & 0xff;
    for (let k = 5; k < 8; k++) {
      if (m < 0x32 && k !== 6) continue;
      const nd = (dir + k) % 6, [nx, ny] = this.nb(p, nd), cost = this.stepCost(cur, nd, dir);
      if (!this.inMap(nx, ny) || (this.u8(this.mapAt(nx, ny)) & 0xe0) || cost > pts) continue;
      this.set8(ptr, nd);
      this.pathRec((0x34 * ny + nx) & 0xffff, nd, (pts - cost) & 0xff, (ptr + 1) & 0xffff, k === 6 ? m : 0);
      this.set8(ptr, 0x0f);
    }
  }

  // e2c9
  pathEnd(p: number, dir: number): void {
    const n = this.turnsIn(), t = this.mv[this.mvAt(p)] & 0x0f;
    if (t === 0x0f) { if (n < this.u8(0x9d3a)) { this.copyPath(); this.set8(0x9d3a, n); } }
    else if (t === (dir & 0xff)) this.copyPath();
  }

  turnsIn(): number {                                                   // e262
    let prev = this.u8(this.u16(0x9bc2) + 0x0a), n = 0;
    for (let i = 0; this.u8(0x9d30 + i) < 6; i++) { if (i >= 0x0a) break; if (this.u8(0x9d30 + i) !== prev) n++; prev = this.u8(0x9d30 + i); }
    return n;
  }

  copyPath(): void { for (let i = 0; i < 0x0a; i++) this.set8(0x9bc6 + i, this.u8(0x9d30 + i)); }   // e2a4

  // a2a7
  async cpuAttack(): Promise<void> {
    const cur = this.u16(0x9bc2);
    if (!this.alive(cur) || !(this.mv[this.mvAt(this.s16(cur + 4))] & 0x80)) return;
    const r = this.pickCpuTarget();
    if (r === 1) await this.gunnery(this.u16(0x9d3c));
    else if (r === 2) await this.board(this.u16(0x9d3c));
  }

  // eaad
  pickCpuTarget(): number {
    const cur = this.u16(0x9bc2);
    if (this.u8(cur + 0x0c) & 0x80) { const r = this.canHit(this.u16(cur + 6)); if (r) { this.set16(0x9d3c, this.u16(cur + 6)); return r; } }
    let E = this.enemySide(cur);
    for (let k = 0; k < 2; k++, E = (E + 0x10) & 0xffff) for (let T = this.u16(E); T; T = this.u16(T + 8)) { const r = this.canHit(T); if (r) { this.set16(0x9d3c, T); return r; } }
    return 0;
  }

  // ea34
  canHit(T: number): number {
    if (!this.alive(T)) return 0;
    const cur = this.u16(0x9bc2), [x, y] = this.pos(T), [cx, cy] = this.pos(cur);
    const gun = (): number => this.inRange(cur, cx, cy, x, y, this.u8(cur + 0x0a)), adj = (): boolean => (this.dist(cx, cy, x, y) & 0xff) === 1;
    if (this.u8(cur + 0x0c) & 0x10) return gun() ? 1 : adj() ? 2 : 0;
    return adj() ? 2 : gun() ? 1 : 0;
  }

  // ================= b8b1 玩家指令 =================
  async playerTurn(): Promise<number> {
    const menu = this.c.menu!;
    for (;;) {
      this.set8(0x9bee, 0);
      const B = this.u16(0x9bc2);
      this.set16(0x9bd0, this.u16(B + 4)); this.set8(0x9be4, this.u8(B + 0x0a));
      const items = this.c.menuItems!(0x32);
      this.enable();                                                    // b751
      const res = await this.ui.workbenches.runBattleTurnMenu(
        this,
        items,
        menu.disabled,
        async () => {
          menu.wideMenuTitle = "战斗指令";
          const picked = await menu.popupMenu(items, 0);               // 0fea:46ec (8 项, 不可取消)
          menu.wideMenuTitle = "";
          return picked;
        },
      );
      if (res?.shipPtr) {
        await this.shipOrders(res.shipPtr);
        continue;
      }
      if (res?.inspectShipPtr) {
        const tab: BattleInfoTab = this.isOwnBattleShip(res.inspectShipPtr) ? "ships" : "otherShips";
        await this.openBattleInfo(tab, { shipPtr: res.inspectShipPtr });
        continue;
      }
      if (res.cmd !== 2 && res.cmd !== 6 && this._hdCamOverride) {
        this._hdCamOverride = null;
        this.c.scr.dirty = true;
      }
      const ax = await this.command(res.cmd);                           // DS:8df4 远程函数表
      if (ax) break;
    }
    return this.endCheck();                                             // a35e
  }

  async command(r: number): Promise<number> {
    switch (r) {
      case 0: return this.cmdMove();                                    // ad20
      case 1: return this.attack();                                     // ad38 = ac7d
      case 2: return this.cmdInfo();                                    // b258
      case 3: return this.cmdSignal();                                  // b30f
      case 4: return this.cmdOrders();                                  // b6db
      case 5: return this.cmdStop();                                    // b6f2
      case 6: await this.sea.commandsObj().belongings(); this.ui.stage.syncBattleAfterSubscene(() => this.redraw()); return 0;
      case 7: return this.cmdRetreat();                                 // b723
    }
    return 0;
  }

  // ================= b258 情报 / b30f 信号 / b6db 作战 (RE_NOTES 30.15) =================
  shipName(k: number): Uint8Array {
    const v = btHex(this.J.shipNames[k & 0x0f] ?? ""), o = new Uint8Array(v.length + 1);
    o.set(v);
    return o;
  }   // DS:091c 船链名

  async cmdInfo(): Promise<number> {
    await this.openBattleInfo("fleets", {});
    return 0;
  }

  buildBattleInfoTarget(tab: BattleInfoTab, entry: { shipPtr?: number } = {}): BattleInfoTarget {
    const persons = this.c.persons!;
    const m = this.m;
    const crew = Array.from({ length: this.sea.b.captainPool() }, (_, i) => persons[i] & 0xff);
    const friendlySide = this.u16(0x9d3e) ? 0 : 1;
    const fleets: BattleInfoFleet[] = [];
    for (let k = 0; k < 4; k++) {
      const E = 0x97e0 + 8 * k, addr = this.u16(E + 4);
      if (!addr) continue;
      const own = addr === this.heroFleet;
      const role = own ? "本方" : (k & 1) === friendlySide ? "盟友" : k >= 2 ? "敌方援军" : "敌方";
      const ships: number[] = [];
      for (let B = this.u16(E); B; B = this.u16(B + 8)) if (this.u16(B + 2)) ships.push(B);
      fleets.push({ addr, admiral: fleetByAddr(m, addr).admiral, own, role, ships });
    }

    const currentSide = this.u16(0x9bc0);
    const ownShips: number[] = [];
    for (let B = this.u16(currentSide); B; B = this.u16(B + 8)) {
      if (!(this.u8(B + 0x0c) & 0x40) && shipSlotByAddr(m, this.u16(B + 2)).durability > 0) ownShips.push(B);
    }
    const otherShips = Array.from(this.infoOtherShips()).filter(
      B => !(this.u8(B + 0x0c) & 0x40) && shipSlotByAddr(m, this.u16(B + 2)).durability > 0,
    );

    let subCount = 0;
    for (let B = this.u16(this.u16(0x9bc2) + 8); B; B = this.u16(B + 8)) if (this.alive(B)) subCount++;
    const disabled = (otherShips.length ? 0 : 0x20) | (subCount ? 0 : 0x40);
    return { battle: this, tabSpec: { tab, ...entry }, data: { crew, fleets, ownShips, otherShips, disabled } };
  }

  isOwnBattleShip(ptr: number): boolean {
    if (!ptr) return false;
    const currentSide = this.u16(0x9bc0);
    for (let B = this.u16(currentSide); B; B = this.u16(B + 8)) {
      if (B === ptr) return true;
    }
    return false;
  }

  async openBattleInfo(tab: BattleInfoTab, entry: { shipPtr?: number } = {}): Promise<void> {
    const menu = this.c.menu!;
    let builtWide = false;
    await menu.waitRelease();
    await this.ui.workbenches.runBattleInfo(
      () => {
        builtWide = true;
        return this.buildBattleInfoTarget(tab, entry);
      },
      async () => {},
    );
    if (builtWide) await menu.waitRelease();
  }

  *infoOtherShips(): Generator<number, void, unknown> {
    for (let k = 0; k < 4; k++) {
      const E = 0x97e0 + 8 * k;
      if (this.u16(E + 4) === this.heroFleet) continue;
      for (let B = this.u16(E); B; B = this.u16(B + 8)) yield B;
    }
  }

  // b30f 信号: 目前这艘 (旗舰) +0c bit3 / bit2 / bit0 切换 → 结束时抄给本方之后的每艘
  async cmdSignal(): Promise<number> {
    const cur = this.u16(0x9bc2);
    await this.ui.workbenches.runBattleSignal(this, cur, async () => {});
    for (let B = this.u16(cur + 8); B; B = this.u16(B + 8)) {
      const f = this.u8(cur + 0x0c);
      this.set8(B + 0x0c, (this.u8(B + 0x0c) & 0xf0) | (f & 0x0d) | ((f & 1) << 1));
    }
    this.msgArea();
    return 0;
  }

  // b6db 作战: b44a 选本方的船 → b61f, 直到取消
  async cmdOrders(): Promise<number> {
    for (;;) { const B = await this.pickOwn(); if (!B) return 0; await this.shipOrders(B); }
  }

  // b44a: 缓冲 0 → a541 标记 → 0x305 → bb80 选格 → c2ee / c608
  async pickOwn(): Promise<number> {
    this.mvFill(0);
    if (!this.markOwn()) return 0;                                      // a541
    this.msgArea(); this.c.message!(0x305);
    const B = await this.pickOwnCell();                                 // bb80
    this.msgArea(); this.redraw();
    return B;
  }

  // a541 目前这艘之后、本方窗口内的活船 → bd3f 1、缓冲 |= 0x80
  markOwn(): number {
    let any = 0;
    for (let B = this.u16(this.u16(0x9bc2) + 8); B; B = this.u16(B + 8)) {
      if (!this.alive(B)) continue;
      const [x, y] = this.pos(B);
      if (!this.inView(x, y)) continue;
      this.mark(x, y, 1); this.mv[this.mvAt(this.s16(B + 4))] |= 0x80; any = 1;
    }
    return any;
  }

  // bb80 标记的格上 d52c 的本方船 (目前这艘之后); 取消 → 0
  async pickOwnCell(): Promise<number> {
    this.cellRects();
    for (;;) {
      const c = await this.pickCell();
      if (c === -1) return 0;
      if (!(this.mv[this.mvAt(c)] & 0x80)) continue;
      for (let B = this.u16(this.u16(0x9bc2) + 8); B; B = this.u16(B + 8)) if (this.alive(B) && this.s16(B + 4) === c) return B;
    }
  }

  // b61f 一艘船的命令
  async shipOrders(B: number): Promise<void> {
    await this.ui.workbenches.runBattleShipOrders(this, B, async () => {});
    this.msgArea();
  }

  // b5c4 指定对象: 缓冲 0 → a5c2 → 0x306 → bbcd → c2ee / c608
  async pickTargetFor(): Promise<number> {
    this.mvFill(0);
    if (!this.markEnemyVis()) return 0;                                 // a5c2
    this.msgArea(); this.c.message!(0x306);
    const T = await this.pickEnemyCell();                               // bbcd
    this.msgArea(); this.redraw();
    return T;
  }

  // a5c2 对方两方、窗口内的活船 → bd3f 2、缓冲 |= 0x80
  markEnemyVis(): number {
    let any = 0, E = this.enemySide(this.u16(0x9bc2));
    for (let k = 0; k < 2; k++, E += 0x10)
      for (let B = this.u16(E); B; B = this.u16(B + 8)) {
        if (!this.alive(B)) continue;
        const [x, y] = this.pos(B);
        if (!this.inView(x, y)) continue;
        this.mark(x, y, 2); this.mv[this.mvAt(this.s16(B + 4))] |= 0x80; any = 1;
      }
    return any;
  }

  // bbcd 标记的格上任何对方的船 (不看死活); 取消 → 0
  async pickEnemyCell(): Promise<number> {
    this.cellRects();
    for (;;) {
      const c = await this.pickCell();
      if (c === -1) return 0;
      if (!(this.mv[this.mvAt(c)] & 0x80)) continue;
      let E = this.enemySide(this.u16(0x9bc2));
      for (let k = 0; k < 2; k++, E += 0x10) for (let B = this.u16(E); B; B = this.u16(B + 8)) if (this.s16(B + 4) === c) return B;
    }
  }

  // ================= ad20 移动 (RE_NOTES 30.6) =================
  get mv(): Uint8Array { return (this.c.battleMv ??= new Uint8Array(0x10000)); }
  mvAt(p: number): number { return (0x2000 + btS16(p)) & 0xffff; }
  mvFill(v: number): void { this.mv.fill(v & 0xff, 0x2000, 0x2000 + 0x9c0); }       // d3f7(0x9c0, v, [97d4])

  // DS:9c06 方向表 (6 × 3 word: dx、偶数栏 dy、奇数栏 dy): 位置 p 往方向 d 的邻格 (栏, 列)
  nb(p: number, d: number): [number, number] {
    p = btS16(p); const x = p % 0x34, y = Math.trunc(p / 0x34);
    return [x + this.s16(0x9c06 + 6 * d), y + this.s16(0x9c06 + 2 * (3 * d + ((x % 2) === 0 ? 1 : 2)))];
  }

  abil(B: number, k: number): number { return personByAddr(this.m, this.u16(B)).getStats(k); }               // d419: 船长 +1c + k

  // d745 惯性: s = (转向 × 船长 +1d) / 200 (有号), min(100, s + (船长 +24 × s) / 15)
  inertia(B: number): number {
    const m = this.m, S = shipSlotByAddr(m, this.u16(B + 2)), P = personByAddr(m, this.u16(B));
    const si = Math.trunc(btS16((S.turn * this.abil(B, 1)) & 0xffff) / 200) & 0xffff;
    return btUmin(0x64, (Math.floor(((P.navLevel * si) & 0xffff) / 15) + si) & 0xffff);
  }

  // d792 移动力
  movePts(B: number): number {
    const m = this.m, S = shipSlotByAddr(m, this.u16(B + 2)), P = personByAddr(m, this.u16(B));
    let si = Math.floor((((S.propulsion * this.u8(0x9bf9)) << 3) & 0xffff) / 0x96) + 0x14;
    si = Math.floor(((si * this.abil(B, 1)) & 0xffff) / 0x64);
    const a = btUmin(0x19, (Math.floor(((P.navLevel * si) & 0xffff) / 15) + si) & 0xffff);
    return (a >= 0x0a ? a : 0x0a) & 0xff;
  }

  // d6f6 一步的消耗 (新方向 nd, 原方向 dir)
  stepCost(B: number, nd: number, dir: number): number {
    const S = shipSlotByAddr(this.m, this.u16(B + 2)), w = this.u8(0x9bf2 + (nd & 0xff));
    if ((nd & 0xff) === (dir & 0xff)) return (Math.floor((S.propulsion * w) / 0x64) + 5) & 0xff;
    if (w < 3) return 5;
    return (0x0a - Math.floor((5 * S.turn) / 0x64)) & 0xff;
  }

  // dc3c 可到达范围
  reach(B: number, p: number, dir: number, pts: number, mom: number): void {
    this.mvFill(0x0f);
    this.mv[this.mvAt(p)] |= 0x10;
    this.reachRec(B, p, dir, pts, mom);                                 // db20
    for (let d = 5; d < 8; d++) {
      const [nx, ny] = this.nb(p, (d + dir) % 6), q = this.mvAt((ny * 0x34 + nx) & 0xffff);
      if (this.mv[q] & 0x10) this.mv[q] |= 0x80;
    }
  }

  // db20 递归: 惯性' < 50 时只看正前 (方向 + 6)
  reachRec(B: number, p: number, dir: number, pts: number, mom: number): void {
    const m = btUmin(0x64, (this.inertia(B) + mom) & 0xffff) & 0xff;
    for (let d = 5; d < 8; d++) {
      if (m < 0x32 && d !== 6) continue;                                // d786
      const nd = (d + dir) % 6, [nx, ny] = this.nb(p, nd), cost = this.stepCost(B, nd, dir), q = (ny * 0x34 + nx) & 0xffff;
      if (!this.inMap(nx, ny) || (this.u8(this.mapAt(nx, ny)) & 0xe0) || cost > pts) continue;
      this.mv[this.mvAt(q)] |= 0x10;
      this.reachRec(B, q, nd, (pts - cost) & 0xff, d === 6 ? m : 0);
    }
  }

  // bd3f 标记图 (HD 战场战术六角框 / 方向标记)
  mark(x: number, y: number, t: number): void {
    this._hdMarks?.set(`${x},${y}`, t);
  }

  // a6f2
  showReach(): number {
    const idx = this.u8(0x9bee), p = this.s16(0x9bd0 + 2 * idx), cx = p % 0x34, cy = Math.trunc(p / 0x34);
    let any = 0;
    for (let y = this.u8(0x9bf0); this.u8(0x9bf0) + 0x0c > y; y++) for (let x = this.u8(0x9bef); this.u8(0x9bef) + 0x0d > x; x++) {
      const d = this.dist(cx, cy, x, y) & 0xff, v = this.mv[this.mvAt((y * 0x34 + x) & 0xffff)];
      if (!(v & 0x10) || !d) continue;
      if (v & 0x80) { this.mark(x, y, 1); any = 1; } else this.mark(x, y, 2);
    }
    for (let i = 1; i <= this.u8(0x9bee); i++) {
      const q = this.s16(0x9bd0 + 2 * i);
      this.mark(q % 0x34, Math.trunc(q / 0x34), this.u8(0x9be4 + i) | 0x80);
    }
    this.markTargets();                                                 // a40a
    return any;
  }

  // a40a
  markTargets(): number {
    const idx = this.u8(0x9bee), p = this.s16(0x9bd0 + 2 * idx), x = p % 0x34, y = Math.trunc(p / 0x34), dir = this.u8(0x9be4 + idx);
    const cur = this.u16(0x9bc2);
    let E = this.enemySide(cur), r = 0;
    for (let k = 0; k < 2; k++, E += 0x10) for (let si = this.u16(E); si; si = this.u16(si + 8)) {
      if (!this.alive(si) || (this.u8(si + 0x0c) & 0x40)) continue;
      const [ex, ey] = this.pos(si), q = this.mvAt(this.s16(si + 4));
      if (this.inRange(cur, x, y, ex, ey, dir)) { if (this.inView(ex, ey)) this.mark(ex, ey, 3); this.mv[q] |= 0x42; r = 1; }
      if ((this.dist(x, y, ex, ey) & 0xff) === 1) { if (this.inView(ex, ey)) this.mark(ex, ey, 4); this.mv[q] |= 0x41; r = 1; }
    }
    return r;
  }

  // b916 选格用的矩形 (DS:bdcc): 13 × 12 格 + 整个战场
  cellRects(): void {
    const R = this.c.menu!.rects; let di = 0;
    for (let dy = 0; dy < 0x0c; dy++) for (let si = 0; si < 0x0d; si++, di++) {
      const y0 = (((this.u8(0x9bef) + si) % 2) ? 0x10 : 0) + (dy << 5);
      R[di] = { x0: si << 5, x1: (si << 5) + 0x20, y0, y1: y0 + 0x20 };
    }
    R[di] = { x0: 0, x1: 0x1a0, y0: 0, y1: 0x190 };
  }

  // b99c 选一格
  async pickCell(): Promise<number> {
    if (this._hdCamOverride) {
      this._hdCamOverride = null;
      this.c.scr.dirty = true;
    }
    const menu = this.c.menu!, p = this.s16(0x9bd0 + 2 * this.u8(0x9bee));
    menu.cur = ((p % 0x34) + (Math.trunc(p / 0x34) - this.u8(0x9bf0)) * 0x0d - this.u8(0x9bef)) & 0xffff;
    menu.hexX = this.u8(0x9bef);                                       // 13e0e 的斜向键读 DS:9bef
    this._hdPickActive = true;
    let r: number;
    try {
      r = (await menu.customMenu(0x9c, 0x0d, 3)) & 0xff;
    } finally {
      this._hdPickActive = false;
    }
    if (r === 0xff) return -1;
    return btS16(((Math.floor(r / 0x0d) + this.u8(0x9bf0)) * 0x34 + r % 0x0d + this.u8(0x9bef)) & 0xffff);
  }

  // ba28 选方向
  async pickDir(): Promise<number> {
    const idx = this.u8(0x9bee), p = this.s16(0x9bd0 + 2 * idx), dir = this.u8(0x9be4 + idx);
    this.cellRects();
    for (;;) {
      const c = await this.pickCell();
      if (c === -1) return 0xff;
      if (this.s16(0x9bd0 + 2 * this.u8(0x9bee)) === c) return 0x80;
      for (let d = 5; d < 8; d++) {
        const nd = (dir + d) % 6, [nx, ny] = this.nb(p, nd), q = btS16((ny * 0x34 + nx) & 0xffff);
        if (q === c && (this.mv[this.mvAt(q)] & 0x80)) return nd;
      }
    }
  }

  redraw(): void { this.drawField(); this.drawShips(); }                     // c608 = c5ff + c0ad

  // ad20 移动
  async cmdMove(): Promise<number> {
    if (!(await this.moveSteps())) { if (!(await this.turnInPlace())) return 0; }
    await this.attack();
    return 1;
  }

  // a899 逐步移动
  async moveSteps(): Promise<number> {
    const L = new Uint8Array(0x30), F = (k: number): number => 0x30 - k;
    const mom = (i: number): number => L[F(0x22) + 2 * i] | (L[F(0x22) + 2 * i + 1] << 8);
    const setMom = (i: number, v: number): void => { L[F(0x22) + 2 * i] = v & 0xff; L[F(0x22) + 2 * i + 1] = (v >> 8) & 0xff; };
    const pts = (i: number): number => L[F(0x0e) + i];
    const setPts = (i: number, v: number): void => { L[F(0x0e) + i] = v & 0xff; };
    for (;;) {
      for (let i = 0; i < 0x0a; i++) this.set8(0x9bc6 + i, 0x0f);       // 4c39
      this.set8(0x9bee, 0);
      let B = this.u16(0x9bc2);
      this.set16(0x9bd0, this.u16(B + 4)); this.set8(0x9be4, this.u8(B + 0x0a));
      setMom(0, this.u8(B + 0x0b));
      setPts(0, this.movePts(B));                                       // d792
      for (;;) {
        let idx = this.u8(0x9bee);
        this.reach(this.u16(0x9bc2), this.s16(0x9bd0 + 2 * idx), this.u8(0x9be4 + idx), pts(idx), mom(idx));   // dc3c
        if (!this.showReach()) break;                                   // a6f2
        this.msgArea(); this.c.message!(0x2ff);
        L[F(1)] = await this.pickDir();                                 // ba28
        if (L[F(1)] === 0xff) { this.msgArea(); this.redraw(); break; }
        this.msgArea(); this.redraw();
        if (L[F(1)] === 0x80) {
          this.set8(0x9bc6 + this.u8(0x9bee), 0x0f);
          this.set8(0x9bee, this.u8(0x9bee) - btUmin(1, this.u8(0x9bee)));
          continue;
        }
        idx = this.u8(0x9bee);
        const r = L[F(1)], [nx, ny] = this.nb(this.s16(0x9bd0 + 2 * idx), r);
        this.set16(0x9bd2 + 2 * idx, (ny * 0x34 + nx) & 0xffff);         // 步 = 9 时盖到 9be4 / 9be5
        this.set8(0x9be5 + idx, L[F(1)]);                               // 步 = 9 时就是 [9bee]
        if (this.u8(0x9be4 + idx) !== L[F(1)]) setMom(this.u8(0x9bee) + 1, 0);
        else { const s = this.u8(0x9bee); B = this.u16(0x9bc2); setMom(s + 1, btUmin(0x64, (this.inertia(B) + mom(s)) & 0xffff) & 0xff); }
        const s = this.u8(0x9bee);
        setPts(s + 1, pts(s) - this.stepCost(this.u16(0x9bc2), L[F(1)], this.u8(0x9be4 + s)));
        this.set8(0x9bc6 + this.u8(0x9bee), L[F(1)]);
        const old = this.u8(0x9bee); L[F(2)] = old; this.set8(0x9bee, old + 1);
        if (old >= 9) break;
      }
      if (!this.u8(0x9bee)) return 0;
      this.showReach();
      this.msgArea(); this.c.message!(0x300);
      const ok = await this.confirm();                                  // bca4
      this.msgArea(); this.redraw();
      if (ok) {
        this.set16(0x9bc4, this.u16(0x9bd0 + 2 * this.u8(0x9bee)));
        await this.runPath();                                           // a2d5
        await this.scrollTo();                                          // a80a
        return this.u8(0x9bee);
      }
    }
  }

  // a2d5
  async runPath(): Promise<void> {
    const di = this.s16(this.u16(0x9bc2) + 4) !== this.s16(0x9bc4) ? 1 : 0;
    for (let si = 0x9bc6, n = 0; this.u8(si) < 6 && n < 0x0a; si++, n++) {
      const B = this.u16(0x9bc2), old = this.u8(B + 0x0a);
      this.set8(B + 0x0a, this.u8(si));
      if (old !== this.u8(si) && di) this.set8(B + 0x0b, 0);
      else this.set8(B + 0x0b, btUmin(0x64, (this.inertia(B) + this.u8(B + 0x0b)) & 0xffff));
      await this.stepShip(di);                                          // c611
    }
  }

  // c611
  async stepShip(moved: number): Promise<void> {
    const B = this.u16(0x9bc2), p = this.s16(B + 4), si = p % 0x34, di = Math.trunc(p / 0x34);
    const [nx, ny] = moved ? this.nb(p, this.u8(B + 0x0a)) : [si, di];
    this.set16(B + 4, (0x34 * ny + nx) & 0xffff);
    if (this.inView(si, di)) this.tile(si, di);                         // c2a4
    this.miniDot(si, di, 0x405);                                        // be49(色 5)
    this.drawShip(this.u16(0x9bc2));                                    // c05d
    this.miniShip(this.u16(0x9bc2));                                    // beb7
    await this.c.sys.waitTicks(8);
    const o = this.mapAt(si, di), a = this.u8(o) & 0xe0;
    this.and8(o, 0x1f);
    const n = (0x8e14 + ((0x34 * ny) & 0xffff) + nx) & 0xffff;
    this.and8(n, 0x1f); this.or8(n, a);
  }

  // a80a
  async scrollTo(): Promise<void> {
    this._hdCamOverride = null;
    const ox = this.u8(0x9bef), oy = this.u8(0x9bf0);
    this.viewFor(this.u16(0x9bc2));                                     // f7e3
    const tx = this.u8(0x9bef), ty = this.u8(0x9bf0);
    this.set8(0x9bef, ox); this.set8(0x9bf0, oy);
    while (this.u8(0x9bef) !== tx || this.u8(0x9bf0) !== ty) {
      if (this.u8(0x9bef) !== tx) this.set8(0x9bef, this.u8(0x9bef) < tx ? this.u8(0x9bef) + 1 : this.u8(0x9bef) - 1);
      if (this.u8(0x9bf0) !== ty) this.set8(0x9bf0, this.u8(0x9bf0) < ty ? this.u8(0x9bf0) + 1 : this.u8(0x9bf0) - 1);
      await this.c.sys.waitTicks(4);
      this.redraw();
    }
  }

  // aaac 原地转向
  async turnInPlace(): Promise<number> {
    let B = this.u16(0x9bc2);
    this.set8(0x9bee, 0); this.set16(0x9bd0, this.u16(B + 4)); this.set8(0x9be4, this.u8(B + 0x0a));
    this.mvFill(0);
    const p = this.s16(B + 4), dir = this.u8(B + 0x0a);
    for (let d = 5; d < 8; d += 2) {
      const [nx, ny] = this.nb(p, (dir + d) % 6);
      if (this.inMap(nx, ny)) this.mv[this.mvAt((ny * 0x34 + nx) & 0xffff)] |= 0x90;
    }
    this.showReach();
    this.msgArea(); this.c.message!(0x301);
    const r = await this.pickDir();
    if (r & 0x80) { this.msgArea(); this.redraw(); return 0; }
    B = this.u16(0x9bc2); this.set8(B + 0x0a, r); this.set8(B + 0x0b, 0);
    this.msgArea(); this.redraw();
    await this.stepShip(0);
    await this.scrollTo();
    return 1;
  }

  // ac7d 攻击
  async attack(): Promise<number> {
    this.mvFill(0);
    this.set8(0x9bee, 0);
    const B = this.u16(0x9bc2);
    this.set16(0x9bd0, this.u16(B + 4)); this.set8(0x9be4, this.u8(B + 0x0a));
    if (!this.markTargets()) return 0;
    this.msgArea(); this.c.message!(0x304);
    const T = await this.pickTarget();                                  // bb0b
    if (!T) { this.msgArea(); this.redraw(); return 0; }
    this.msgArea(); this.redraw();
    if (this.mv[this.mvAt(this.s16(T + 4))] & 2) await this.gunnery(T); // e8cc
    else if (!(await this.duelOffer(T))) await this.board(T);           // abef / e95e
    return 1;
  }

  // bb0b 选目标
  async pickTarget(): Promise<number> {
    this.cellRects();
    for (;;) {
      const c = await this.pickCell();
      if (c === -1) return 0;
      if (!(this.mv[this.mvAt(c)] & 0x43)) continue;
      let E = this.enemySide(this.u16(0x9bc2));
      for (let k = 0; k < 2; k++, E += 0x10) for (let si = this.u16(E); si; si = this.u16(si + 8)) if (this.alive(si) && this.s16(si + 4) === c) return si;
    }
  }

  // abef 目标是敌方旗舰
  async duelOffer(T: number): Promise<number> {
    if (isFortressCoreProtected(this, T)) return 0;                     // 交给 board 提示炮台仍在，不能用决斗绕过
    const E = this.enemySide(this.u16(0x9bc2));
    if (this.u16(E) !== T && this.u16(E + 0x10) !== T) return 0;
    this.msgArea(); this.c.message!(0x302);
    if (await this.confirm()) {
      this.msgArea();
      const m = this.m, a = (this.rnd(m.heroPerson().getStats(7)) + shipSlotByAddr(m, this.u16(this.u16(0x9bc2) + 2)).crew) & 0xffff;
      if (a >= shipSlotByAddr(m, this.u16(T + 2)).crew) { await this.duel(1, T); return 1; }
      this.c.message!(0x303); await this.c.menu!.waitPrompt();
      this.msgArea();
    }
    this.msgArea();
    return 0;
  }

  // ================= e8cc 砲击 (RE_NOTES 30.8) =================
  async gunnery(T: number): Promise<void> {
    this.damage(T);                                                     // e735
    await this.shotAnim(T);                                             // cdcd
    const S = shipSlotByAddr(this.m, this.u16(T + 2));
    if (!S.durability) this.sink(T);                                    // e679
    else if (!S.crew) this.unmanned(T);                                 // e6bb
    else if (this.u16(this.u16(0x9bc0) + 4) === this.heroFleet) this.gainExp(this.u16(this.u16(0x9bc2)), 0x0a);   // e616
    const B = this.u16(0x9bc2);
    this.set16(B + 0x0e, this.u16(B + 0x0e) - 1);
    this.c.probe?.("e8cc");                                             // 差分测试的快照点 (原版 e91a); 游戏中不做任何事
  }

  shipDist(A: number, B: number): number {
    const [x, y] = this.pos(A), [tx, ty] = this.pos(B);
    return this.dist(x, y, tx, ty) & 0xff;
  }   // d5e4

  // d427 能力 +1c + k
  bestAbil(B: number, k: number): number {
    const m = this.m, P = personByAddr(m, this.u16(B));
    let v = P.getStats(k & 0xff);
    if (P.addr === m.heroPerson().addr) for (const role of [3, 5]) {
      const n = this.sea.b.roleMember(role);
      if (n !== 0xff) { const w = m.person(n).getStats(k & 0xff); if (w > v) v = w; }
    }
    return v;
  }

  // d48f 战斗等级 +25
  bestLevel(B: number): number {
    const m = this.m, P = personByAddr(m, this.u16(B));
    let v = P.battleLevel;
    if (P.addr === m.heroPerson().addr) for (const role of [3, 5]) {
      const n = this.sea.b.roleMember(role);
      if (n !== 0xff) { const w = m.person(n).battleLevel; if (w > v) v = w; }
    }
    return v;
  }

  // d4e4 +30 bit2 (砲术)
  gunSkill(B: number): 0 | 1 {
    const m = this.m, P = personByAddr(m, this.u16(B));
    if (P.skills & 4) return 1;
    if (P.addr !== m.heroPerson().addr) return 0;
    for (const role of [3, 5]) { const n = this.sea.b.roleMember(role); if (n !== 0xff && (m.person(n).skills & 4)) return 1; }
    return 0;
  }

  // d9de 砲击威力
  power(B: number, d: number): number {
    const m = this.m, S = shipSlotByAddr(m, this.u16(B + 2)), P = personByAddr(m, this.u16(B));
    const a10 = this.bestAbil(B, 0), lv = this.bestLevel(B);
    const v8 = (Math.trunc(btS16((this.bestAbil(B, 0) * lv) & 0xffff) / 0x64) + (a10 >> 1)) & 0xffff;
    const m1 = btUdiv32((this.u8(B + 0x17) * btS16(S.crew)) >>> 0, 0x64) & 0xffff;
    const guns = btUmin(S.guns >> 1, m1 >>> 1);
    const q = btUdiv32((this.u8(B + 0x0f + (d & 0xff)) * guns) >>> 0, 0x0a);
    const r = this.gunSkill(B) ? btUdiv32((q + 0x13) >>> 0, 0x14) : btUdiv32((q + 0x27) >>> 0, 0x28);
    let v = btUdiv32(btMul32(r, v8), 0x64) & 0xffff;
    v = btUdiv32(btMul32(v, (this.rnd(this.bestAbil(B, 5) >> 1) + 0x32) & 0xffff), 0x64) & 0xffff;
    v = btUmin(v, (this.rnd(P.battleLevel >> 1) + 0x32) & 0xffff);
    return btUmax(v, 1);
  }

  // e735 损伤
  damage(T: number): void {
    const m = this.m, S = shipSlotByAddr(m, this.u16(T + 2)), cur = this.u16(0x9bc2);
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
  }

  spr(col: number, y: number, w: number, h: number, mask: number, img: number): void {
    this.c.scr.glyphMode(col, y, w, h, this.hd.subarray(mask & 0xffff), 0x20f);
    this.putOp(col, y, w, h, 3, this.hd, img & 0xffff);
  }

  restoreUnder(): void { this.c.win!.closeNow(); }                            // c744

  // cdcd 砲击动画
  async shotAnim(T: number): Promise<void> {
    const B = this.u16(0x9bc2), [x0, y0] = this.pos(B), [tx, ty] = this.pos(T);
    const win = this.c.win!;
    const sys = this.c.sys;
    if (this.inView(x0, y0) || this.inView(tx, ty)) await this.trajectory(T);   // c853
    if (!this.inView(tx, ty)) return;
    this.c.sfx?.voice(0x0bec); this.c.sfx?.note(0x24);                // ce57: 9768(DS:0bec) + 9804(0x24)
    const col = ((tx - this.u8(0x9bef)) << 2) & 0xffff, y = ((((ty - this.u8(0x9bf0)) << 5) + ((tx % 2) >= 1 ? 0x10 : 0))) & 0xffff;
    const both = async (): Promise<void> => {
      const o = this.rnd(2) ? 0 : 2;
      for (let i = 0; i < 4; i++) {
        win.save(col, y, 4, 0x20);                                      // 50c4
        this._hdFx.impact = { tx, ty, lgFrame: i, smFrame: i, smOffset: o };
        this.c.art?.drawSheetTile(this.c.scr, "battle_fx_lg", i, col * 8, y, { transparent: true });
        this.c.art?.drawSheetTile(this.c.scr, "battle_fx_sm", i, (col + o) * 8, y + 0x0c, { transparent: true });
        await sys.waitTicks(8);
        this._hdFx.impact = null;
        this.restoreUnder();                                            // c744
      }
    };
    try {
      await both();
      const r = this.u8(B + 0x15);
      if (r >= 4 && this.shipDist(T, B) === r) {
        const o = this.rnd(2) ? 0 : 2;
        for (let i = 0; i < 4; i++) {
          win.save(col, y, 4, 0x20);
          this._hdFx.impact = { tx, ty, lgFrame: -1, smFrame: i, smOffset: o };
          this.c.art?.drawSheetTile(this.c.scr, "battle_fx_sm", i, (col + o) * 8, y + 0x0c, { transparent: true });
          await sys.waitTicks(8);
          this._hdFx.impact = null;
          this.restoreUnder();
        }
      } else {
        for (let i = 0; i < 4; i++) {
          win.save(col, y, 4, 0x20);
          this._hdFx.impact = { tx, ty, lgFrame: i, smFrame: -1, smOffset: 0 };
          this.c.art?.drawSheetTile(this.c.scr, "battle_fx_lg", i, col * 8, y, { transparent: true });
          await sys.waitTicks(8);
          this._hdFx.impact = null;
          this.restoreUnder();
        }
      }
      await both();
    } finally {
      this._hdFx.impact = null;
    }
  }

  // c853 砲弹轨迹
  async trajectory(T: number): Promise<void> {
    const B = this.u16(0x9bc2), win = this.c.win!, sys = this.c.sys;
    const [cx, cy] = this.pos(B), [tx, ty] = this.pos(T);
    const X0 = (cx << 5) & 0xffff, Y0 = ((cy << 5) + ((cx % 2) >= 1 ? 0x10 : 0)) & 0xffff;
    const X1 = (tx << 5) & 0xffff, Y1 = ((ty << 5) + ((tx % 2) >= 1 ? 0x10 : 0)) & 0xffff;
    const DX = X0 > X1 ? X0 - X1 : X1 - X0, DY = Y1 >= Y0 ? Y1 - Y0 : Y0 - Y1;
    let drawn = 0, pc = 0, pr = 0;
    const hdTrail: Array<[number, number]> = [];
    this.c.sfx?.voice(0x0bec); this.c.sfx?.note(0x24);                // c906
    const body = (x: number, y: number): void => {
      const c = x >>> 3, r = y >>> 3;
      const vx = x - (this.u8(0x9bef) << 5) + 12;
      const vy = y - (this.u8(0x9bf0) << 5) + 12;
      const inSrcPx = !(x + 8 < X0) && !(x + 8 >= X0 + 0x20) && !(y + 8 < Y0) && Y0 + 0x20 > y + 8;
      if (!inSrcPx) {
        hdTrail.push([vx, vy]);
        if (hdTrail.length > 14) hdTrail.shift();
        this._hdFx.ball = { vx, vy, x0: X0 - (this.u8(0x9bef) << 5) + 16, y0: Y0 - (this.u8(0x9bf0) << 5) + 16, x1: X1 - (this.u8(0x9bef) << 5) + 16, y1: Y1 - (this.u8(0x9bf0) << 5) + 16, trail: hdTrail.slice() };
      }
      if (drawn && this.inView(pc >>> 2, pr >>> 2) && (pc !== c || pr !== r)) { this.restoreUnder(); drawn = 0; }
      if (drawn || !this.inView(c >>> 2, r >>> 2) || (pc === c && pr === r)) return;
      const col = (c - (this.u8(0x9bef) << 2) + 1) & 0xffff, yy = (y - (this.u8(0x9bf0) << 5) + 8) & 0xffff;
      win.save(col, yy, 1, 8); drawn = 1;                               // 50c4
      if (!inSrcPx) this.c.art?.drawSheetTile(this.c.scr, "battle_ball", 0, col * 8, yy, { transparent: true });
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
      if (drawn && this.inView(pc >>> 2, pr >>> 2)) { await sys.waitTicks(1); this.restoreUnder(); }
    } finally {
      this._hdFx.ball = null;
    }
  }

  // e616 战斗经验
  gainExp(pAddr: number, n: number): void {
    const P = personByAddr(this.m, pAddr), c = this.levelUp(P, n);
    for (let i = 0; i < c; i++) {
      P.setStats(4, btUmin(0x64, this.rnd(3) + P.getStats(4)));
      P.setStats(5, btUmin(0x64, this.rnd(2) + P.getStats(5)));
    }
  }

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
  }

  // e679 击沉
  sink(T: number): void {
    const S = shipSlotByAddr(this.m, this.u16(T + 2));
    if (this.u16(this.u16(0x9bc0) + 4) === this.heroFleet) this.gainExp(this.u16(this.u16(0x9bc2)), (0x0a * S.maxDurability) & 0xffff);
    this.erase(T);                                                      // c6fa
    this.untarget(T);                                                   // e5b1
    S.flags = 0;
  }

  // e6bb 无人船
  unmanned(T: number): void {
    const p = this.mapAt(...this.pos(T));
    this.and8(p, 0x1f); this.or8(p, 0x80);
    if (this.u16(this.u16(0x9bc0) + 4) === this.heroFleet) this.gainExp(this.u16(this.u16(0x9bc2)), (0x0a * shipSlotByAddr(this.m, this.u16(T + 2)).maxDurability) & 0xffff);
    this.untarget(T);
    this.drawShips();
  }

  // ================= e95e 接舷 (RE_NOTES 30.9) =================
  async board(T: number): Promise<void> {
    const cur = this.u16(0x9bc2), m = this.m;
    // 外传 0x409980: 外围 6 座炮台未全毁前不可接舷洋上要塞核心
    if (isFortressCoreProtected(this, T)) {
      this._wideMsg = "外围炮台尚存，无法对要塞本体接舷！";
      if (this.c.scr) this.c.scr.dirty = true;
      return;
    }
    if (this.u16(this.u16(0x9bc0)) === cur && !isFortressCoreProtected(this, cur)) {
      const di = this.enemySide(cur), d2 = (di + 0x10) & 0xffff;
      if ((this.u16(di + 4) === this.heroFleet && this.u16(di) === T) || (this.u16(d2 + 4) === this.heroFleet && this.u16(d2) === T)) {
        const a = (this.rnd(0x0f) + this.abil(cur, 5)) & 0xffff;
        if (a >= m.heroPerson().getStats(5)) {
          const r = this.rnd(shipSlotByAddr(m, this.u16(T + 2)).crew);
          if (this.abil(cur, 7) >= r) {
            this.set8(0x9c2a, 0xc8 - this.u8(0x9c2a));
            await this.duel(0, T);                                      // 0fea:2d1a(0, T)
            this.set8(0x9c2a, 0xc8 - this.u8(0x9c2a));
            this.c.probe?.("e95e");
            return;
          }
        }
      }
    }
    this.melee(T);                                                      // e91f
    await this.boardAnim(T);                                            // d1eb
    if (!shipSlotByAddr(m, this.u16(T + 2)).crew) this.unmanned(T);     // e6bb
    else if (this.u16(this.u16(0x9bc0) + 4) === this.heroFleet) this.gainExp(this.u16(cur), 0x0a);   // e616
    this.c.probe?.("e95e");                                             // 差分测试的快照点 (原版 ea2e)
  }

  // e91f 白刃战
  melee(T: number): void {
    const m = this.m, S = shipSlotByAddr(m, this.u16(T + 2)), cur = this.u16(0x9bc2);
    let p = this.meleePower(cur);
    S.crew = S.crew - btUmin(S.crew, p);
    const C = shipSlotByAddr(m, this.u16(cur + 2));
    p = this.meleePower(T);
    C.crew = C.crew - btUmin(C.crew, p);
    if (!C.crew && isFortressCoreProtected(this, cur)) C.crew = 1;
  }

  // d95e 白刃战威力
  meleePower(B: number): number {
    const S = shipSlotByAddr(this.m, this.u16(B + 2));
    const di = btUdiv32((((this.rnd(0x0a) + S.crew) & 0xffff) * this.u8(B + 0x17)) >>> 0, 0x64) & 0xffff;
    const si = (this.rnd(this.bestAbil(B, 5) >> 1) + 0x32) & 0xffff;
    const a = btUdiv32((this.u8(B + 0x16) * btS16(di)) >>> 0, 0x64) & 0xffff;
    const v = Math.floor(((a * si) & 0xffff) / 0x64);
    return btUmax(btUmin(0x32, v), 1);
  }

  // d1eb 接舷动画
  async boardAnim(T: number): Promise<void> {
    const cur = this.u16(0x9bc2), win = this.c.win!, sys = this.c.sys, scr = this.c.scr, art = this.c.art;
    const [cx, cy] = this.pos(cur), [tx, ty] = this.pos(T);
    if (!this.inView(cx, cy) && !this.inView(tx, ty)) return;
    this.c.sfx?.voice(0x0c02); this.c.sfx?.note(0x30);                // d2ea
    const tab = [0, 1, 2, 3, 1, 3, 0, 2];
    try {
      for (let k = 0; k < 3; k++) {
        const [x, y] = k % 2 ? [cx, cy] : [tx, ty];
        if (!this.inView(x, y)) continue;
        const col = ((x - this.u8(0x9bef)) << 2) & 0xffff, yy = ((((y - this.u8(0x9bf0)) << 5) + ((x % 2) >= 1 ? 0x10 : 0))) & 0xffff;
        for (let i = 0; i < 8; i++) {
          win.save(col, yy, 4, 0x20);                                     // 50c4
          this._hdFx.board = { x, y, frame: tab[i] };
          art?.drawSheetTile?.(scr, "board_fx", tab[i], col * 8, yy, { transparent: true });
          await sys.waitTicks(2);
          this._hdFx.board = null;
          this.restoreUnder();                                            // c744
        }
      }
    } finally {
      this._hdFx.board = null;
    }
    this.c.sfx?.off();                                                  // d3d0: 9888
    this.drawShip(T); this.drawShip(cur);                               // c05d
  }

  async duel(ax: number, T: number): Promise<void> {
    const snap = this.ui.stage.pushStage();
    this.ui.stage.deactivateBattleStage();
    try {
      return await duelInBattle(this, ax, T);
    } finally {
      this.ui.stage.popStage(snap);
      this.ui.stage.syncBattleAfterSubscene(() => this.redraw());
    }
  }             // 0fea:2d1a = 12bba (scenes/duel.ts)

  // b6f2 停船
  async cmdStop(): Promise<number> {
    this.msgArea(); this.c.message!(0x307);
    const r = await this.confirm();
    this.msgArea();
    return r ? 1 : 0;
  }

  // b723 撤离
  async cmdRetreat(): Promise<number> {
    this.msgArea(); this.c.message!(0x308);
    const r = await this.confirm();
    this.msgArea();
    if (!r) return 0;
    this.leaveField(this.u16(0x9bc2));                                  // e5fc
    return 1;
  }

  // bca4 是否
  async confirm(): Promise<number> {
    const con = this.c.con!, l = con.left, r = con.right, x = con.x, y = con.y;
    con.right = 0x4f; con.left = 0; con.x = 0; con.y = 0xc8;
    const v = await this.c.menu!.yesNo();
    con.left = l; con.right = r; con.x = x; con.y = y;
    return v;
  }

  // e5fc
  leaveField(B: number): void {
    this.erase(B);                                                      // c6fa
    this.untarget(B);                                                   // e5b1
    this.or8(B + 0x0c, 0x40);
  }

  // e5b1
  untarget(B: number): void {
    let E = this.enemySide(B);
    for (let k = 0; k < 2; k++, E += 0x10)
      for (let bx = this.u16(E); bx; bx = this.u16(bx + 8))
        if ((this.u8(bx + 0x0c) & 0x80) && this.u16(bx + 6) === B) { this.set16(bx + 6, 0); this.and8(bx + 0x0c, 0x7f); }
  }

  // c6fa 擦掉一艘船
  erase(B: number): void {
    const [x, y] = this.pos(B);
    if (this.inView(x, y)) this.tile(x, y);                             // c2a4 → c14e
    this.miniDot(x, y, 0x405);                                          // be49(色 5)
    this.and8(this.mapAt(x, y), 0x1f);
  }

  // b751 菜单的不可选项
  enable(): void {
    let dis = 0;
    const idx = this.u8(0x9bee), p = this.s16(0x9bd0 + 2 * idx), di = p % 0x34, y = Math.trunc(p / 0x34), dir = this.u8(0x9be4 + idx);
    const cur = this.u16(0x9bc2);
    let E = this.enemySide(cur), n = 0;
    for (let k = 0; k < 2; k++, E += 0x10) {
      for (let si = this.u16(E); si; si = this.u16(si + 8)) {
        if (!this.alive(si) || (this.u8(si + 0x0c) & 0x40)) continue;
        const [ex, ey] = this.pos(si);
        if (this.inRange(cur, di, y, ex, ey, dir) || this.dist(di, y, ex, ey) === 1) n++;
      }
    }
    if (!n) dis |= 2;
    let alive = 0, vis = 0;
    for (let si = this.u16(cur + 8); si; si = this.u16(si + 8)) {
      if (!this.alive(si) || (this.u8(si + 0x0c) & 0x40)) continue;
      const [x, yy] = this.pos(si);
      if (this.inView(x, yy)) vis++;
      alive++;
    }
    if (!alive) dis |= 8;
    if (!vis) dis |= 0x10;
    if (!this.sea.commandsObj().itemList()) dis |= 0x40;               // 0fea:32a6
    if (!this.edgeSea(di, y)) dis |= 0x80;                              // 9afb
    this.c.menu!.disabled = dis;
  }

  // d62e
  enemySide(B: number): number { return 0x97e8 - ((this.side(B) & 1) << 3); }

  // d52c
  alive(B: number): boolean {
    const S = shipSlotByAddr(this.m, this.u16(B + 2));
    return S.crew !== 0 && S.durability !== 0 && !(this.u8(B + 0x0c) & 0x40);
  }

  // d931
  inRange(B: number, x: number, y: number, tx: number, ty: number, dir: number): number {
    return this.u16(B + 0x0e) ? this.arc(x, y, this.u8(B + 0x15), tx, ty, dir) : 0;
  }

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
  }

  // d54a 六角格距离
  dist(x: number, y: number, tx: number, ty: number): number {
    const ay = (x % 2) + y * 2, by = (tx % 2) + ty * 2;
    const dx = tx > x ? tx - x : x - tx;
    const dy = ay >= by ? ay - by : by - ay;
    let a = dy < dx ? dx : dy;
    a += dx;
    return (a - (a < 0 ? -1 : 0)) >> 1;
  }

  // 9afb
  edgeSea(x: number, y: number): 0 | 1 {
    if (x && y && x !== 0x33 && y !== 0x2f) return 0;
    return this.u8(this.mapAt(x, y)) & 0x80 ? 0 : 1;
  }

  // a35e 结束判定
  endCheck(): 0 | 1 {
    if (this.u8(0x9bfb)) return 0;
    let E = 0x97e0;
    if (this.alive(this.u16(E))) {
      E = 0x97e8;
      if (this.alive(this.u16(E))) return 1;
      this.set8(0x9bfb, this.u16(E + 4) === this.heroFleet ? 5 : 4);
    } else this.set8(0x9bfb, this.u16(E + 4) === this.heroFleet ? 5 : 4);
    if (this.u8(this.u16(E) + 0x0c) & 0x40) this.set8(0x9bfb, this.u8(0x9bfb) - 2);
    return 0;
  }

  // ================= 10bdf 战后处理 =================
  async after(si: number, other: number): Promise<void> {
    const m = this.m, ws = getWorkState(m), b = this.sea.b;
    let E = 0x97e0, k = 0;
    for (; k < 4; k++, E += 8) if (this.u16(E + 4) === this.heroFleet) break;
    if (k < 4) for (let B = this.u16(E); B; B = this.u16(B + 8)) m.crewSlot(this.heroSlotIndex(B)).ammo = this.u16(B + 0x0e);
    const r = this.u8(0x9bfb);
    if (r !== 5 && r !== 7) {
      for (let i = 0; i < 10; i++) {
        const M = m.crewSlot(i);
        if (M.captain >= 0x78) continue;
        if ((heroShipSlot(m, i).flags & 0x30) !== 0x10) { b.removeShip(i); continue; }
        if (!(r & 1)) this.gainExp(m.person(M.captain).addr, Math.trunc(btS16(si) / 5) & 0xffff);
      }
    }
    await this.result(other);                                           // 10679
    if (this.c.palette!.ending) return;                                 // [03ea] ≠ 0: 主角战败
    await this.repute();                                                // 10984
    const f = m.person(other).fleet;
    for (let k = 0; k < 4; k++) {
      const E = 0x97e0 + 8 * k, B = this.u16(E);
      this.set16(0x9bc2, B);
      if (!B) continue;
      const F = fleetByAddr(m, this.u16(E + 4));
      this.sea.ai.strength(F.addr);                                     // 18299
      if (F.addr === this.heroFleet) continue;
      const S = shipSlotByAddr(m, this.u16(B + 2));
      if ((S.flags & 0x30) === 0x10 && (personByAddr(m, this.u16(B)).face & 0x20) && S.crew && S.durability && this.u8(0x9bfb) !== 6) continue;
      this.dissolve(F.admiral);                                         // ff62
    }
    if (this.c.prefs?.fixPirateChase && f < 70 && (r === 1 || r === 2 || r === 3 || r === 9)) {
      const enemyFl = fleetByAddr(m, m.fleet(f).addr);
      if ((enemyFl.flags & FleetFlag.AT_SEA) && !(enemyFl.flags & FleetFlag.SCENARIO)) {
        if (r === 2 || r === 3 || r === 9 || enemyFl.target === m.globals.hero) {
          this.sea.ai.sendFleetHome?.(enemyFl);
        }
        this.sea.ai.grantEscapeGrace?.(enemyFl, r === 1 ? 36 : 72, r === 1 ? 12 : 18);
      }
    }
    if (!this.c.noEvents) {
      const sc = (this.c.events ??= new Scenario(this.c));
      sc.scene = this.sea;
      if (await sc.check(ENV_COMMON, 0xa2, ws.commonBattleTarget & 0xff)) await sc.run(ENV_COMMON);
      if (await sc.check(ENV_HERO, 0xa2, ws.heroBattleTarget & 0xff)) await sc.run(ENV_HERO);
    }
    if (ws.commonEvent || ws.heroEvent) return;
    const r2 = this.u8(0x9bfb);
    if (r2 !== 2 && r2 !== 4 && r2 !== 6) return;
    const s1 = r2 !== 2, h = f % 10;
    await this.talkWin(1, m.person(other));                             // 10642(1): 剧本窗口 1 + 对方头像
    this.c.message!(Math.floor(f / 10) === 6 ? (s1 ? 0x33e : 0x342) : h && h < 5 ? (s1 ? 0x340 : 0x344) : (s1 ? 0x33f : 0x343));
    await this.c.menu!.waitPrompt();                                    // 147ab
    await this.closeAllWin();                                           // 2e09:3d2b
  }

  // 国名 DS:08de (7 项)
  get nations(): Uint8Array[] {
    return (this.sea.nationNames ??= this.sea.P.data.nations!.map(h => {
      const v = btHex(h), o = new Uint8Array(v.length + 1);
      o.set(v);
      return o;
    }));
  }

  async scWin(n: number): Promise<Scenario> {
    const sc = (this.c.events ??= new Scenario(this.c)) as Scenario & {
      op_win_open?: (arg: { win: number }) => Promise<void>;
    };
    await sc.init();
    await sc.op_win_open?.({ win: n });
    return sc;
  }   // 2e09:3c76

  // 10679 结果消息
  async result(other: number): Promise<void> {
    const m = this.m;
    const message = this.c.message!;
    const menu = this.c.menu!;
    const bgm = this.c.bgm;
    const graph = this.c.graph!;
    const win = this.c.win!;
    const rt = this.c.rt!;
    const palette = this.c.palette!;
    const b = this.sea.b, H = m.heroPerson();
    const r = this.u8(0x9bfb);
    if (r === 8) return;
    let si = 3, loot = 0;
    const P = m.person(other), f = P.fleet, F = m.fleet(f);
    const say = async (n: number, ...a: PrintfArg[]): Promise<void> => { message(n, ...a); await menu.waitPrompt(); await b.closeTalk(); };
    const sayCard = async (picId: number | null, title: string, n: number, ...a: PrintfArg[]): Promise<void> => {
      if (await this.ui.primitives.showStoryCard(() => ({
        picId,
        title,
        text: toSimp(captureConsoleText(this.c, () => message(n, ...a))),
      }))) return;
      if (picId !== null) graph.draw(picId, 0x78, 0x20);
      win.shadowedSaved(7, 0xb0, 0x26, 0x90, 0);
      await say(n, ...a);
    };
    const Y = (rt.year & 0xff) + 0x5dd, Mo = (rt.month & 0xff) + 1, D = (rt.day & 0xff) + 1;
    switch (r) {
      case 0: case 2: case 4: case 6: {
        appendTradeLog(m, rt, 2, f, 0, 0, 0);                           // 1e285 交易记录 种类 2 (海战)
        loot = r !== 2 ? 1 : 0;
        if (loot) {
          bgm.playSong(0x15);                                           // 9670(0x15) + 96eb(0): 胜利短曲只播一次
          await sayCard(0x35, "海战胜利", 0x341, H.givenNameBytes, H.familyNameBytes, this.nations[Math.floor(f / 10)], Y, Mo, D);
          bgm.playSong(0x11);
          si = 3;
        } else { await sayCard(0x36, "战斗结束", 0x235); si = 1; }
        if ((H.face & 0x0f) === 6) si *= 3;
        else { const c = this.classify(); if (c === 2) si <<= 1; else if (c === 3) si *= 3; else if (c === 4) si <<= 2; }
        const A = m.heroInfo(), lv = P.battleLevel;
        const v = ((((btUmin(lv, 0x1e) * btUmin(lv, 0x0f)) & 0xffff) * si) + 0xc8) & 0xffff;
        A.pirateFame = btUmin(0xc350, (A.pirateFame + v) & 0xffff);
        break;
      }
      case 1:
        appendTradeLog(m, rt, 2, f, 0, 0, 1); await sayCard(0x37, "日落休战", 0x233);
        break;
      case 3: case 9:
        if (r === 9 && !(F.flags & FleetFlag.SCENARIO) && F.mission !== 7) this.sea.ai.goPort(0, F.homePort, F.addr);   // 2e09:5891 回母港
        appendTradeLog(m, rt, 2, f, 0, 0, 2); await sayCard(0x36, r === 3 ? "撤离战场" : "向敌投降", r === 3 ? 0x234 : 0x236);
        for (let i = 0; i < 10; i++) {
          if ((heroShipSlot(m, i).flags & 0x30) !== 0x10) continue;
          const C = m.person(m.crewSlot(i).captain);
          if (C.addr === H.addr || C.loyalty >= 0x28) continue;
          b.crewSpeaks(); await say(0x317, C.familyNameBytes);          // 909b
          this.leave(i);                                                // eb3f
        }
        break;
      case 5: case 7:
        bgm.playSong(0x14);
        await sayCard(0x38, "海战战败", 0x3f9, Y, Mo, D, H.givenNameBytes, H.familyNameBytes, H.givenNameBytes, H.familyNameBytes);
        await this.fadeOutField();                                      // bd26
        palette.ending = 0x1a;                                          // [03ea] = 0x1a → 1764f (clock.ts ending)
        break;
    }
    if (loot) await this.loot();                                        // 10513
  }

  // fea0 战斗的分类
  classify(): number {
    const m = this.m, hn = m.heroPerson().face & 0x0f, hero = m.globals.hero;
    let r = 0;
    for (let i = 0; i < 0x14; i++) if (((hn - m.inventory(i)) & 0xff) === 0xe3) r = 1;
    const on = Math.floor(m.person(this.u8(0x97e6) === hero ? this.u8(0x97ee) : this.u8(0x97e6)).fleet / 10);
    const NH = m.country(hn), NO = m.country(on);
    if (r) {
      if (NH.getRelations(on) <= 0x28) r = 2;
      if (NO.getTreaties(hn) & 0x10) r = 3;
      if (getCountryExtra(NH).rival === on) r = 4;
      if (NH.getRelations(on) >= 0x3c) r = 5;
      if (NH.getTreaties(on) & 0x20) r = 6;
    }
    return r;
  }

  // 10513 战利品
  async loot(): Promise<void> {
    const m = this.m, message = this.c.message!, menu = this.c.menu!, win = this.c.win!, b = this.sea.b;
    let E = 0;
    if (this.u16(0x97e4) === this.heroFleet) E = 0x97e8;
    if (this.u16(0x97ec) === this.heroFleet) E = 0x97e0;
    if (!E) return;
    let item = 0xff;
    const F = fleetByAddr(m, this.u16(E + 4));
    if (!(this.u8(this.u16(E) + 0x0d) & 0x80)) {
      const L: number[] = []; for (let i = 0; i < 0x14; i++) if (m.inventory(i) !== 0xff) L.push(m.inventory(i));
      b.setPersons(L);                                                  // 13146 → [0538]
      if (L.length < 0x14) item = getFleetOfficer(F, 0);
    }
    const money = (((F.funds + 1) & 0xffff) * 100) >>> 0;
    if (!b.beginWideTalk(null)) win.shadowedSaved(0x14, 0x80, 0x1e, 0x60, 0);
    message(0x230, money);
    if (item !== 0xff) {
      message(0x231, m.item(item).nameBytes);                           // 5cde
      for (let i = 0; i < 0x14; i++) if (m.inventory(i) === 0xff) { m.setInventory(i, item); break; }
    }
    message(0x232);
    b.money = (b.money + money) | 0;
    await menu.waitPrompt(); await b.closeTalk();
    await this.capture(E);                                              // 10138
  }

  // 10138 剩余货物与掳获
  async capture(E: number): Promise<void> {
    const m = this.m, b = this.sea.b;
    const list = new Array<number>(10).fill(0); let n = 0, t = 0;
    for (let B = this.u16(E); B; B = this.u16(B + 8)) {
      if (!shipSlotByAddr(m, this.u16(B + 2)).durability) continue;     // 耐久 0 (击沉)
      t++;                                                            // 撤出或不在视野的船保留自己的货物份额
      if (this.u8(B + 0x0c) & 0x40) continue;
      const [x, y] = this.pos(B);
      if (this.inView(x, y)) list[n++] = B;                             // be86
    }
    if (!n) return;
    let cap = 0; for (let i = 0; i < n; i++) cap = (cap + m.ship(shipSlotByAddr(m, this.u16(list[i] + 2)).ship).maxCargo) & 0xffff;
    const f = m.person(this.u8(E + 6)).fleet, F = fleetByAddr(m, this.u16(E + 4));
    const g16 = (): number => btS16(F.cargoAmt);
    if (F.cargoGood !== 0xff) F.cargoAmt = btSdiv32(Math.imul(g16(), n), t) & 0xffff;   // 3722
    else if (this.rnd(2) && f % 10 && f % 10 < 5) {
      F.cargoAmt = cap;
      if (this.rnd(10)) F.cargoGood = this.rnd(6) + 10;
      else { F.cargoGood = this.rnd(7) + 0x1a; F.cargoAmt = Math.trunc(g16() / 4) & 0xffff; }
      F.cargoAmt = Math.trunc(g16() / 5) & 0xffff;
    } else F.cargoAmt = 0;
    const g = Math.trunc(g16() / n) & 0xffff;
    const types = [0x80, 0x81, 0x82, 0x83, F.cargoGood, 0xff, 0xff, 0xff, 0xff], amt = new Array<number>(9).fill(0);
    for (let i = 0; i < n; i++) {
      const B = list[i], sh = this.u16(B + 0x0e);
      const d = (m.ship(shipSlotByAddr(m, this.u16(B + 2)).ship).maxCargo - sh - g) & 0xffff;
      const pct = (k: number): number => Math.floor(((k * d) & 0xffff) / 100);
      amt[0] = (amt[0] + pct(this.rnd(5) + 0x1e)) & 0xffff;
      amt[1] = (amt[1] + pct(this.rnd(5) + 0x1e)) & 0xffff;
      amt[2] = (amt[2] + pct(this.rnd(2) + 2)) & 0xffff;
      amt[3] = (amt[3] + sh) & 0xffff;
      amt[4] = (amt[4] + g) & 0xffff;
    }
    let has = 0; for (let k = 0; k < 9; k++) { if (!amt[k]) types[k] = 0xff; else has = 1; }
    const captains = this.captureCaptains();
    const left = Math.min(this.emptyFleetBerths().length, findFreeShipRecords(m).length, captains.length, n);
    if (left) {
      const slots = list.slice(0, n).map(B => this.u16(B + 2));
      for (let i = 0; i < n; i++) this.c.persons![i] = shipSlotByAddr(m, slots[i]).ship;
      const picks = await this.ui.workbenches.runBattleCaptureSelect(
        this,
        { count: n, left, slots, captains, buildPrompt: () => b.captureMessage(0x22e, n, left) },
        () => b.listSel().select(0x0e, n, b.captureMessage(0x22e, n, left)),
      );
      const claimed = new Set<number>();
      for (const pick of picks ?? []) {
        if (claimed.size >= left) break;
        const i = pick.index;
        if (!Number.isInteger(i) || i < 0 || i >= n || claimed.has(i) || (this.u8(list[i] + 0x0c) & 0x40)) continue;
        const capt = this.captureCaptains()[0];
        if (capt === undefined) break;
        if (await this.captureShip(slots[i], capt, { skipPrompt: true, customNameBytes: pick.nameBytes })) claimed.add(i);
      }
    }
    await this.closeAllWin();                                           // 2e09:3d2b
    if (has) { b.fleetTable(); await b.distribute(Uint8Array.from(types), Uint16Array.from(amt)); }        // 1e628 / 1fcf7
  }

  private emptyFleetBerths(): number[] {
    const places: number[] = [];
    for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
      if ((heroShipSlot(this.m, i).flags & ShipSlotFlag.STATE_MASK) === 0) places.push(i);
    }
    return places;
  }

  private captureCaptains(): number[] {
    return [...new Set(collectAvailableCaptains(this.m, Boolean(this.c.prefs?.fixPalaceHeroCaptain)))];
  }

  // ffc1 掳获 S；弹窗期间可用资源可能变化，提交时在任何存档写入之前重新核对。
  async captureShip(sAddr: number, capt: number, opts: BattleCaptureShipOpts = {}): Promise<boolean> {
    const m = this.m, b = this.sea.b, S = shipSlotByAddr(m, sAddr), R = m.ship(S.ship);
    const i = this.emptyFleetBerths()[0], n = findShipRecord(m);
    if (i === undefined || n < 0 || !this.captureCaptains().includes(capt) || !S.durability ||
        (S.flags & ShipSlotFlag.STATE_MASK) !== ShipSlotFlag.ACTIVE || R.type === GameConst.EMPTY_SLOT) return false;
    const D = heroShipSlot(m, i), M = m.crewSlot(i);
    const N = m.ship(n);
    D.maxDurability = S.maxDurability; D.durability = S.durability; D.turn = S.turn; D.propulsion = S.propulsion; D.guns = S.guns;
    D.crew = btUmin(Math.trunc(btS16(S.crew) / 10) & 0xffff, R.maxCrew);
    D.ship = n; D.flags = S.flags;
    N.maxGuns = R.maxGuns; N.type = R.type; N.flags = R.flags;
    N.maxCrew = R.maxCrew; N.maxCargo = R.maxCargo;
    writeShipName(N, opts?.customNameBytes?.length ? opts.customNameBytes : R.nameBytes);
    M.water = 0; M.food = 0; M.material = 0; M.ammo = 0;
    M.navRatio = 0x19; M.lookRatio = 0x32; M.captain = capt; M.morale = 0x3c;
    M.loadTotal = 0;
    for (let k = 0; k < 5; k++) { M.setCargoGoods(k, 0xff); M.setCargoAmts(k, 0); }
    m.person(capt).role = 2;
    if (opts.skipPrompt) return true;
    if (!b.beginWideTalk(null)) await this.scWin(0);
    this.c.message!(0x22d);
    const oldName = N.nameBytes.slice();
    const ni = b.nameInput();
    ni.prompt(2, 7);
    if ((await ni.run(N.addr, 7)) !== 1) writeShipName(N, oldName);
    await b.closeTalk();
    return true;
  }

  // 10984 声望
  async repute(): Promise<void> {
    const m = this.m, message = this.c.message!, menu = this.c.menu!, win = this.c.win!, b = this.sea.b;
    if (this.u8(0x9bfb) & 1) return;
    const hero = m.globals.hero, H = m.heroPerson();
    const O = m.person(this.u8(0x97e6) === hero ? this.u8(0x97ee) : this.u8(0x97e6));
    const hn = H.face & 0x0f, on = Math.floor(O.fleet / 10);
    const NH = m.country(hn), NO = m.country(on);
    const x = btUmin(this.rnd(5) + 3, NH.getRelations(on));
    NH.setRelations(on, NH.getRelations(on) - x);
    NO.setRelations(hn, NH.getRelations(on));
    const D = m.heroInfo();
    let s: number, w: number;
    switch (this.classify()) {
      case 2: s = 2; w = 0x0a; break;
      case 3: s = 3; w = 6; break;
      case 4: s = 4; w = 3; break;
      case 5: s = -1; w = 0x5a; break;
      case 6: s = -1; w = 0x3c; break;
      default: s = 1; w = 0x1e;
    }
    if (on !== 6) {
      const v = Math.floor((((this.rnd(5) + 0x0a) * w) & 0xffff) / 0x1e);
      D.setCountryStanding(on, D.getCountryStanding(on) - btUmin(v, D.getCountryStanding(on)));
    }
    if (hn === 6) return;
    if (on !== hn) {
      if (s >= 0) D.setCountryStanding(hn, btUmin(0xc8, ((((this.rnd(5) + 5) * s) & 0xffff) + D.getCountryStanding(hn)) & 0xffff));
      else { const v = ((this.rnd(5) + 5) * -s) & 0xffff; D.setCountryStanding(hn, D.getCountryStanding(hn) - btUmin(v, D.getCountryStanding(hn))); }
      return;
    }
    D.setCountryStanding(hn, D.getCountryStanding(hn) - btUmin(this.rnd(5) + 0x0a, D.getCountryStanding(hn)));
    if (D.getCountryStanding(hn) <= 0x28) {
      if (!b.beginWideTalk(null)) win.shadowedSaved(0x14, 0x80, 0x1e, 0x60, 0);
      message(0x238); await menu.waitPrompt(); await b.closeTalk();
      D.rank = 0; H.face = (H.face & 0xf0) | 6;
    } else if (D.rank && D.getCountryStanding(hn) <= 0x46) {
      if (!b.beginWideTalk(null)) win.shadowedSaved(0x14, 0x80, 0x1e, 0x60, 0);
      message(0x239); await menu.waitPrompt(); await b.closeTalk();
      D.rank = 0;
    } else return;
    m.globals.commonSec = 0; m.globals.commonChap = 0; getWorkState(m).flags &= 0xf8;
  }

  // ff62 解散指挥者 p 的舰队
  dissolve(p: number): void {
    const m = this.m, P = m.person(p), F = m.fleet(P.fleet);
    F.strength = 0; F.flags &= 0xfe; F.admiral = 0xff;
    P.role = 0; P.fleet = 0xff; P.stayPort = this.rnd(0x2a);
    if (P.portrait & 0xc000) P.face &= 0xdf;
    for (let i = 0; i < 10; i++) fleetShipSlot(F, i).flags = 0;
  }

  // bd26
  async fadeOutField(): Promise<void> {
    const palette = this.c.palette!;
    if (!palette.ending && !palette.invert) palette.stopCycle();
    await palette.fadeBlack();
  }

  // ff5c / 19ba1 / 851f 回到海上画面
  async backToSea(): Promise<void> {
    this.sea.b.endWideTalk();
    if (this._origBattlePutc) {
      this.c.con!.putc = this._origBattlePutc;
      this._origBattlePutc = null;
    }
    this.ui.stage.deactivateBattleStage();
    (this.c.scr as { _battleMsg?: string | null })._battleMsg = null;
    this.c.art?.retainPortHdStyle?.(null);
    await this.fadeOutField();                                          // bd26
    if (this.c.palette!.ending) return;
    await this.sea.enterSea();
  }
}

/** 外传 d9(2,2) 专用入口: 编成洋上要塞舰队 (person #60) 并启动最终海战, 返回 0=胜, 1=负, 2=撤退, -1=未能开战 */
export async function launchSeaFortressBattle(runner: { c: GameContext }): Promise<number> {
  const c = runner.c;
  const sea = c.seaScene;
  const battle = sea?.P?.battle;
  if (!sea || !battle?.coast || !battle.ds) return GAIDEN_FORTRESS_BATTLE_UNAVAILABLE;
  const m = c.state.model;
  if (c.art?.sheetUrl) {
    const u = c.art.sheetUrl("battle_fortress");
    if (u) await c.art.loadImage(u).catch(() => {});
  }
  const nb = new NavalBattle(sea);
  prepareSeaFortressEnemyFleet(m, 60);
  await nb.run(m.globals.hero, 60, 0xff, 0xff);
  return mapFortressBattleResult(nb.u8(0x9bfb));
}
