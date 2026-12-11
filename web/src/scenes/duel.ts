// 单挑独立业务状态；海战与剧情通过明确的入场参数及结果连接。
import type { BattleState } from "../model/battle_state.ts";
import type { GameContext, PortAssets } from "../ports/context.ts";
import type { GameState } from "../model/state.ts";
import { withCombatSession } from "../game/combat_lifecycle.ts";
import { GameConst, ItemFlag } from "../model/flags.ts";
import type { PersonView, WorldModel } from "../model/schema_views.ts";
import { personByRef, shipSlotByRef } from "../model/world_helpers.ts";
import { getUI } from "../ports/protocol.ts";
import type { IGameUI } from "../ports/protocol.ts";
import type { PortScene } from "./port.ts";

const duS16 = (v: number): number => (v << 16) >> 16;
const duUmin = (a: number, b: number): number => ((a & 0xffff) > (b & 0xffff) ? b & 0xffff : a & 0xffff);   // seg0:4d7c
export enum DuelMove { First = 0, Second = 1, Third = 2 }
export enum DuelSide { Player = 0, Computer = 1 }
interface DuelEquipment {
  weapon: number;
  armor: number;
  weaponKind: number;
  weaponPower: number;
  armorPower: number;
}
interface DuelFighter {
  person: PersonView | null;
  equipment: DuelEquipment;
  previousMove: DuelMove;
  move: DuelMove;
}
function equipment(): DuelEquipment {
  return { weapon: GameConst.EMPTY_SLOT, armor: GameConst.EMPTY_SLOT, weaponKind: 0, weaponPower: 0, armorPower: 0 };
}
function fighter(): DuelFighter {
  return { person: null, equipment: equipment(), previousMove: DuelMove.First, move: DuelMove.Second };
}
const DU_ANIM = [
  [{ dx: -1, frame: 6 }, { dx: -1, frame: 1 }, { dx: -1, frame: 7 }, { dx: -1, frame: 8 }, { dx: -1, frame: 0 }, { dx: -1, frame: 1 }],
  [{ dx: -1, frame: 6 }, { dx: -1, frame: 7 }, { dx: -1, frame: 8 }, { dx: -1, frame: 9 }, { dx: -1, frame: 0 }, { dx: -1, frame: 1 }],
  [{ dx: -1, frame: 6 }, { dx: -1, frame: 7 }, { dx: -1, frame: 8 }, { dx: -1, frame: 8 }, { dx: -1, frame: 0 }, { dx: -1, frame: 1 }],
  [{ dx: -1, frame: 1 }, { dx: 0, frame: 6 }, { dx: 0, frame: 7 }, { dx: 0, frame: 7 }, { dx: 0, frame: 8 }, { dx: 0, frame: 1 }],
  [{ dx: -1, frame: 1 }, { dx: 0, frame: 6 }, { dx: 0, frame: 7 }, { dx: 0, frame: 7 }, { dx: 0, frame: 8 }, { dx: 0, frame: 1 }],
  [{ dx: -1, frame: 6 }, { dx: 0, frame: 7 }, { dx: 1, frame: 7 }, { dx: 1, frame: 8 }, { dx: 1, frame: 8 }, { dx: 1, frame: 1 }]
];

export type DuelViewState =
  | { mode: "frame"; L: number; a: number; b: number; dxA: number; dyA: number; dxB: number; dyB: number }
  | { mode: "apart"; di: number; si: number; a: number; b: number; dxA: number; dyA: number; dxB: number; dyB: number };

export type DuelSceneHost = PortScene & {
  cursor?: number;
  drawMap?: () => void;
  interior?: (b: number) => Promise<void>;
};

export interface DuelBattleHost {
  c: GameContext;
  sea: DuelSceneHost;
  combat: BattleState;
  msgArea(): void;
  fadeOutField(): Promise<void>;
  drawPanel(): void;
  redraw(): void;
  fadeIn(): Promise<void>;
}

export interface DuelStoryHost {
  c: GameContext;
  scene?: DuelSceneHost | null;
  buildingKind: number;
  closeAll(): Promise<void>;
}

export class Duel {
  c: GameContext;
  P: PortAssets;
  readonly fighters: [DuelFighter, DuelFighter] = [fighter(), fighter()];
  initiator = DuelSide.Player;
  attackingIndex = 0;
  position = 0;
  playerOffsetX = 0;
  playerOffsetY = 0;
  enemyOffsetX = 0;
  enemyOffsetY = 0;
  curAction: [number, number];
  viewState: DuelViewState | null;
  active = false;
  scene?: DuelSceneHost | null;
  roundNum = 1;
  phase: "enter" | "attack" | "defend" | "clash" | "result" = "enter";
  lastEvent: { seq: number; kind: "hit" | "block" | "ko" | "draw"; targetSide: 0 | 1; dmg: number; at: number } | null = null;
  private _evSeq = 0;

  get ui(): IGameUI { return getUI(this.c); }

  constructor(c: GameContext, P: PortAssets) {
    this.c = c;
    this.P = P;
    this.curAction = [0, 0];
    this.viewState = null;
  }

  get st(): GameState { return this.c.state; }
  get m(): WorldModel { return this.c.state.model; }
  rnd(n: number): number { n &= 65535; return n ? this.c.sys.rng.random(n) & 65535 : 0; }
  get h(): DuelSide { return this.initiator; }
  get side(): number { return (this.attackingIndex + this.initiator) % 2; }
  get player(): DuelFighter { return this.fighters[this.initiator]; }
  get enemy(): DuelFighter { return this.fighters[1 - this.initiator]; }
  get healthBalance(): number { return this.c.duelHealthBalance ?? 100; }
  set healthBalance(v: number) { this.c.duelHealthBalance = v & 255; }

  configure(first: PersonView, second: PersonView, initiator: DuelSide, health: number): void {
    this.fighters[0].person = first;
    this.fighters[1].person = second;
    this.initiator = initiator;
    this.healthBalance = health;
  }

  private chooseMove(fighter: DuelFighter, move: number): void {
    fighter.previousMove = fighter.move;
    fighter.move = (move & 3) as DuelMove;
  }

  wait(n: number): Promise<void> {
    // 原版 DOS seg0:5998 使用 BIOS 18.2 Hz 计时器 (~55ms/tick)，不受 60Hz/倍速影响
    const ms = Math.max(16, Math.round(Math.max(1, n) * 55));
    return new Promise(resolve => {
      const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
      const step = () => {
        const now = typeof performance !== "undefined" ? performance.now() : Date.now();
        if (now - t0 >= ms) { resolve(); return; }
        if (typeof requestAnimationFrame === "function") requestAnimationFrame(step);
        else setTimeout(step, 16);
      };
      if (typeof requestAnimationFrame === "function") requestAnimationFrame(step);
      else setTimeout(step, Math.min(16, ms));
    });
  }

  itemName(n: number): string { return this.m.item(n & 0xff).name; }                             // 5cde

  // ================= 12998 本体 =================
  async body(): Promise<void> {
    this.active = true;
    this.roundNum = 1;
    this.phase = "enter";
    this.lastEvent = null;
    this.ui.primitives.setDialog(null);
    this.ui.stage.clearOverlays();
    this.ui.stage.enterDuel(this);
    this.alloc();                                                       // 111ce
    for (const f of this.fighters) { f.previousMove = DuelMove.First; f.move = DuelMove.Second; }
    await this.screen();                                                // 12612
    let si = 0;
    for (; si < 0x14; si++) {
      this.attackingIndex = si % 2;
      this.roundNum = Math.trunc(si / 2) + 1;
      this.phase = this.side === 0 ? "attack" : "defend";
      this.ui.stage.syncDuelHud(this);
      this.cpuMove();                                                   // 112b2
      await this.playerMove(si);                                        // 11424
      this.phase = "clash";
      this.ui.stage.syncDuelHud(this);
      const d = this.damage();                                          // 1231f
      await this.anim(d);                                               // 12176
      if (await this.result(d)) break;                                  // 12149
    }
    if (si === 0x14) {
      this.phase = "result";
      this.lastEvent = {
        seq: ++this._evSeq,
        kind: "draw",
        targetSide: 1,
        dmg: 0,
        at: typeof performance !== "undefined" ? performance.now() : Date.now(),
      };
      this.ui.stage.syncDuelHud(this);
      this.playerOffsetX = -1; this.enemyOffsetX = 1; this.enemyOffsetY = 0; this.playerOffsetY = 0;
      await this.frame(0, 0); await this.wait(4);
      await this.frame(1, 1); await this.wait(4);
      await this.frame(0, 0); await this.wait(si);
    }
    this.free();                                                        // 0030 × 2、2e09:7030、11236
  }

  // 111ce: [0c88] (窗口保存区) 释放后配置 4 块缓冲; 11236: 释放, 重新配置 [0c88], [0536] = 0 (保存堆栈清空)
  alloc(): void {
    this.c.win!.stack.length = 0;
  }

  free(): void {
    this.active = false;
    this.ui.stage.hideDuelHud();
    this.c.win!.stack.length = 0;
    this.viewState = null;
  }

  duelBgMode(): "port" | "cliff" | "sea" {
    const g = this.m.globals;
    if (g.port !== GameConst.EMPTY_SLOT) return "port";
    if (this.c.state?.campaign === "gaiden") {
      const opp = this.fighters[1].person;
      if (opp && (opp.portrait & 0xff) === 0x87) return "cliff";
    }
    return "sea";
  }

  isAtSea(): boolean { return this.duelBgMode() === "sea"; }

  weaponKind(sideIdx: number): number {
    return (sideIdx === 0 ? this.player : this.enemy).equipment.weaponKind;
  }

  // ================= 12612 画面 (双方姓名 / 体力 / 武器防具由 duel_hud 直接读状态显示) =================
  async screen(): Promise<void> {
    const scr = this.c.scr;
    const g = this.m.globals, diP = this.player.person!;
    const bgMode = this.duelBgMode();
    await this.ui.stage.preloadDuelAssets({
      bgMode,
      hero: g.hero,
      oppPortrait: diP.portrait,
      isGaiden: this.st?.campaign === "gaiden",
    });
    scr.clear();                                                       // 07f7
    this.equip();                                                       // 12490
    await this.enter();                                                 // 11cbd
  }

  equip(): void {
    const m = this.m;
    const player = this.player.equipment = equipment();
    for (let i = 0; i < GameConst.INV_SLOTS; i++) {
      const n = m.inventory(i);
      if (n === GameConst.EMPTY_SLOT) continue;
      const item = m.item(n);
      if (!(item.kindFlags & ItemFlag.EQUIPPED)) continue;
      const kind = item.kindFlags & ItemFlag.KIND_MASK;
      if (kind < 4) { player.weapon = n; player.weaponKind = kind; player.weaponPower = item.power; }
      if (kind === 6) { player.armor = n; player.armorPower = (player.armorPower + item.power) & 65535; }
    }
    const enemy = this.enemy.equipment = equipment(), opp = this.enemy.person!;
    const a = duUmin(opp.battleLevel, 24), b = duUmin(opp.navLevel, 24);
    const weapons = [15, 7, 13, 12, 14, 11], armors = [17, 18, 19, 19];
    const weaponId = weapons[a === 24 ? opp.navLevel % 3 + 3 : a >> 3];
    const wp = m.item(weaponId);
    enemy.weapon = weaponId; enemy.weaponKind = wp.kindFlags & ItemFlag.KIND_MASK; enemy.weaponPower = wp.power;
    enemy.armor = armors[b >> 3]; enemy.armorPower = m.item(enemy.armor).power;
  }

  // ================= 画面的格 (由 PNG 精灵表绘制) =================
  loadAnim(side: number, n: number): void { this.curAction[side] = n; }

  async frame(a: number, b: number): Promise<void> {
    this.viewState = {
      mode: "frame",
      L: this.position,
      a, b,
      dxA: this.playerOffsetX, dyA: this.playerOffsetY,
      dxB: this.enemyOffsetX, dyB: this.enemyOffsetY,
    };
    if (this.c.scr) this.c.scr.dirty = true;
    this.c.probe?.("11a4c");
  }

  frameApart(a: number, b: number, di: number, si: number): void {
    this.viewState = {
      mode: "apart",
      di, si,
      a, b,
      dxA: this.playerOffsetX, dyA: this.playerOffsetY,
      dxB: this.enemyOffsetX, dyB: this.enemyOffsetY,
    };
    if (this.c.scr) this.c.scr.dirty = true;
    this.c.probe?.("11b4d");
  }

  // 114f3 位置 = (主角那方是 9d44 ? 200 − 体力 : 体力) / 20
  pos(): void {
    const v = this.healthBalance;
    this.position = this.h % 2 === 0 ? Math.trunc((0xc8 - v) / 0x14) : Math.floor(v / 0x14);
  }

  // ================= 11cbd 入场 =================
  async enter(): Promise<void> {
    const palette = this.c.palette!;
    this.attackingIndex = 0;
    this.pos();
    this.loadAnim(0, 0); this.loadAnim(1, 0);
    this.playerOffsetX = 1; this.enemyOffsetX = -1; this.enemyOffsetY = 0; this.playerOffsetY = 0;
    let di = 0x11, si = -7;
    await palette.fadeTo(palette.table("battle"));                      // bcfa (淡入战场调色盘; 循环随即停止)
    let cR = 0, cL = 0;                                                 // [bp-6] 右 (主角那方) 走的步数、[bp-8] 左 (对手)
    while (this.position !== si) {
      this.frameApart(cR % 2, cL % 2, di, si);                          // 11b4d
      const L = this.position, ax = L - si, cx = di - L;
      if (ax <= cx) { di--; cR++; }
      if (ax >= cx) { si++; cL++; }
      await this.wait(4);
    }
    this.playerOffsetX = 0; this.enemyOffsetX = 0;
    await this.frame(cR % 2, cL % 2); await this.wait(4);
    this.playerOffsetX = -1; this.enemyOffsetX = 1;
    await this.frame(0, 0); await this.wait(4);
    await this.frame(1, 1); await this.wait(4);
    await this.frame(0, 0); await this.wait(4);
  }

  // ================= 出招 =================
  // 112b2 电脑: 依电脑方自己的武器种类 / 防具值决定门槛; v = random(10): < 下限 → 0, > 上限 → 2, 否则 1
  cpuMove(): void {
    const { weaponKind: kind, armorPower: armor } = this.enemy.equipment;
    let lo: number, hi: number;
    switch (kind) { case 1: lo = 6; hi = 7; break; case 2: lo = 2; hi = 7; break; case 3: lo = 2; hi = 3; break; default: lo = 3; hi = 6; }
    let dlo: number, dhi: number;
    if (duS16(armor) >= 0x3c) { dlo = 6; dhi = 7; } else if (duS16(armor) >= 0x14) { dlo = 2; dhi = 7; } else { dlo = 2; dhi = 3; }
    let r = 1;
    const v = duS16(this.rnd(0x0a));
    if (this.side) { if (v < lo) r = 0; if (v > hi) r = 2; }
    else { if (v < dlo) r = 0; if (v > dhi) r = 2; }
    this.chooseMove(this.enemy, r);
  }

  // 11424 玩家: 主角那方是攻方 → 11394 攻击菜单, 否则 113dc 防守菜单
  async playerMove(si: number): Promise<void> {
    const r = await this.ask(si, this.side === 0);
    this.chooseMove(this.player, r);
  }

  async ask(si: number, isAttack: boolean): Promise<number> {
    const picked = await this.ui.primitives.pickDuelMove(isAttack);
    if (picked != null) return picked & 0xff;
    const title = `第 ${Math.trunc(si / 2) + 1} 回合：${isAttack ? "攻击" : "防御"}`;
    const items = (isAttack ? ["劈刺", "横斩", "力劈"] : ["化解", "力敌", "闪躲"]).map(label => label);
    const printf = this.c.printf!;
    const menu = this.c.menu!;
    printf(title);
    let r: number;
    do r = await menu.listMenuKeep(0x46, 0xf0, items, 0); while (r === 0xff);   // 14411
    return r & 0xff;
  }

  // 1146d 攻击力: +21 × +25 / 50 + +21 / 2
  power(p: PersonView): number {
    const a = p.getStats(5);
    return (Math.trunc(duS16(Math.imul(p.battleLevel, a) & 0xffff) / 50) + (a >> 1)) & 0xffff;
  }

  // 1231f 伤害 (RE_NOTES 30.16 / 30.18)
  damage(): number {
    const k = this.attackingIndex;
    const attacker = this.fighters[k], defender = this.fighters[1 - k];
    const att = attacker.person!, def = defender.person!;
    const aPrev = attacker.previousMove, dPrev = defender.previousMove;
    const aCur = attacker.move, dCur = defender.move;
    const strength = this.power(att), attackPrev = (4 - aPrev) & 0xffff;
    const weapon = attacker.equipment;
    let si = weapon.weaponPower >= 1 ? 50 : 0;
    si = (si + aCur * 0x19) & 0xffff;
    if ((((weapon.weaponKind - aCur) & 0xff) - 1 & 0xff) === 0) si = (si + weapon.weaponPower) & 0xffff;
    const t = (((weapon.weaponPower + strength) & 0xffff) * attackPrev) & 0xffff;
    const attack = Math.floor((Math.imul(t >>> 2, si) & 0xffff) / 100);   // mul si 后 sub dx, dx 再 div: 只用乘积的低 16 比特
    const defendPrev = ((4 - dPrev) << 1) & 0xffff;
    const defendMove = (dCur * 2 + 5) & 0xffff;
    const armor = defender.equipment.armorPower, halfArmor = armor >>> 1;
    const defense = (Math.imul(2 - dCur, 5) + armor + duUmin(def.battleLevel, 0x14)) & 0xffff;
    const cx = this.rnd(att.battleLevel >> 1);
    const q = Math.trunc(duS16(Math.imul(duS16((100 - defense) & 0xffff), duS16(attack)) & 0xffff) / 100) & 0xffff;
    let dmg = (cx + duUmin(q, 0x32)) & 0xffff;
    const roll = this.rnd(100);
    if (((Math.imul(defendMove, defendPrev) - halfArmor) & 0xffff) >= roll) dmg = 0;        // jb: 门槛 < random(100) 才打中
    return dmg;
  }

  // ================= 12176 双方出招的动画 =================
  async anim(dmg: number): Promise<void> {
    let r1: number = this.player.move, r2: number = this.enemy.move, hd: number;
    if (this.side === 0) { r2 += 3; hd = 0; } else { r1 += 3; hd = 1; }
    this.loadAnim(0, r1 + 1); this.loadAnim(1, r2 + 1);                // 117b7
    const n = dmg < 1 ? 6 : 4;
    for (let si = 0; si < n; si++) {
      const a = DU_ANIM[r1][si], b = DU_ANIM[r2][si];
      this.playerOffsetX = a.dx; this.enemyOffsetX = -b.dx;
      this.enemyOffsetY = 0; this.playerOffsetY = 0;
      let fa = a.frame, fb = b.frame;
      if (dmg && si >= 3) { if (hd) { fa = 2; this.playerOffsetY = -8; } else { fb = 2; this.enemyOffsetY = -8; } }
      await this.frame(fa, fb);
      if (si === 3) {
        this.c.sfx?.voice(dmg ? 0x0bd6 : 0x0bc0); this.c.sfx?.note(0x30);   // 122dc: 效果音 9768(DS:0bd6 打中 / 0bc0) + 9804(0x30), 不放键
        const targetSide: 0 | 1 = this.side === 0 ? 0 : 1;
        this.lastEvent = {
          seq: ++this._evSeq,
          kind: dmg > 0 ? "hit" : "block",
          targetSide,
          dmg,
          at: typeof performance !== "undefined" ? performance.now() : Date.now(),
        };
        this.ui.stage.syncDuelHud(this);
        if (this.c.scr) this.c.scr.dirty = true;
      }
      await this.wait(2);
    }
  }

  // 12149
  async result(dmg: number): Promise<0 | 1> {
    if (dmg && (await this.hit(dmg))) return 1;
    this.playerOffsetX = -1; this.enemyOffsetX = 1; this.enemyOffsetY = 0; this.playerOffsetY = 0;
    await this.frame(0, 0);
    return 0;
  }

  // 11fae 扣血 → 分出胜负 → 11e6b; 否则依位置移动 (每格闪伤害数字)
  async hit(dmg: number): Promise<0 | 1> {
    const old = this.position, v = this.healthBalance;
    if (this.attackingIndex === 0) this.healthBalance = duUmin(v + dmg, 0xc8);
    else this.healthBalance = v - duUmin(dmg, v);
    this.pos();
    const L = this.position;
    if (this.healthBalance === 0 || this.healthBalance === 0xc8) { await this.knock(dmg); return 1; }
    const step = old > L ? -1 : 1, p = this.side;
    this.position = old;
    let si = 0;
    while (this.position !== L) {
      const fa = p === 0 ? si % 2 : 2, fb = p === 0 ? 2 : si % 2;
      this.playerOffsetY = p === 0 ? 0 : -((si % 2) << 3); this.enemyOffsetY = p === 0 ? -((si % 2) << 3) : 0;
      await this.frame(fa, fb);
      await this.wait(4);
      si++; this.position = this.position + step;
    }
    this.enemyOffsetY = 0; this.playerOffsetY = 0;
    await this.frame(p >= 1 ? 3 : 0, p < 1 ? 3 : 0);
    for (let i = 0; i < 4; i++) await this.wait(4);                    // 11dcc 伤害数字闪烁 (duel_hud 显示)
    return 0;
  }

  // 11e6b 倒下
  async knock(dmg: number): Promise<void> {
    this.phase = "result";
    this.lastEvent = {
      seq: ++this._evSeq,
      kind: "ko",
      targetSide: this.side === 0 ? 0 : 1,
      dmg,
      at: typeof performance !== "undefined" ? performance.now() : Date.now(),
    };
    this.ui.stage.syncDuelHud(this);
    const di = this.side, step = di < 1 ? -1 : 1;
    let b8 = 0;
    for (let si = 0; si < 7; si++) {
      const fa = di === 0 ? si % 2 : 2, fb = di === 0 ? 2 : si % 2;
      if (di) this.playerOffsetY = this.playerOffsetY + b8;
      if (!di) this.enemyOffsetY = this.enemyOffsetY + b8;
      await this.frame(fa, fb);
      b8 = si >= 3 ? 8 : -8;
      await this.wait(4);
      this.position = this.position + step;
    }
    this.enemyOffsetY = 0; this.playerOffsetY = 0;
    await this.frame(di >= 1 ? 3 : 0, di < 1 ? 3 : 0);
    await this.wait(4);
    for (let i = 0; i < 0x10; i++) {
      if (di === 0) await this.frame(i % 2 + 4, 3); else await this.frame(3, i % 2 + 4);
      await this.wait(4);
    }
  }

  // ================= 12a93 经验 =================
  async exp(ax: number): Promise<void> {
    const m = this.m;
    const textOut = this.c.textOut!;
    const menu = this.c.menu!;
    const opp = this.fighters[ax ? 1 : 0].person!;
    const H = m.heroPerson();
    let n: number;
    if ((ax === 0 && this.healthBalance === 0) || (ax !== 0 && this.healthBalance === 0xc8)) {
      if (!(await this.ui.primitives.showStoryCard(() => ({
        picId: null,
        text: "击败对手。",
      })))) {
        textOut.puts("击败对手。"); await menu.waitPrompt();
      }
      n = (10 * opp.battleLevel) & 0xffff;
    } else n = (3 * opp.battleLevel) & 0xffff;
    const up = this.levelUp(H, n);                                      // 1bb9c(主角 +25, +28)
    if (up || opp.getStats(5) >= H.getStats(5)) {
      H.setStats(5, duUmin(H.getStats(5) + this.rnd(3), 100));
      H.setStats(4, duUmin(H.getStats(4) + this.rnd(3), 100));
    }
  }

  // 1bb9c 经验 (+28) += g; 足够时升级 (+25, 所需 = min(等级, 18)² × 30 (1bb84), 等级 100 时经验归零); 有升级时 +1c..+1f 各 + min(random(3), 100 − 值)
  levelUp(p: PersonView, g: number): number {
    let n = 0;
    p.battleExp = (p.battleExp + g) & 0xffff;
    for (;;) {
      const lv = p.battleLevel, m = duUmin(lv, 0x12) & 0xff, need = duS16(Math.imul(Math.imul(m, m) & 0xffff, 0x1e) & 0xffff);
      if (need > duS16(p.battleExp)) break;
      if (lv === 0x64) { p.battleExp = 0; break; }
      n++; p.battleExp = (p.battleExp - need) & 0xffff; p.battleLevel = lv + 1;
    }
    if (n) for (let i = 0; i < 4; i++) p.setStats(i, p.getStats(i) + duUmin(this.rnd(3), (100 - p.getStats(i)) & 0xffff));
    return n;
  }
}

// ================= 12bba 海战的入口 (0fea:2d1a) =================
// b: NavalBattle; ax = 1 玩家发起 / 0 电脑发起; T = 对方的船 (海战船记录地址)
export function duelInBattle(b: DuelBattleHost, ax: number, T: number): Promise<void> {
  return withCombatSession(b.c, () => resolveBattleDuel(b, ax, T));
}

async function resolveBattleDuel(b: DuelBattleHost, ax: number, T: number): Promise<void> {
  const ui = getUI(b.c);
  const d = new Duel(b.c, b.sea.P);
  d.scene = b.sea;
  if (!ax) {
    if (!(await ui.primitives.showStoryCard(() => ({
      picId: null,
      text: "敌舰队船长要与我们船长决斗。",
    })))) {
      b.msgArea(); b.c.printf!("敌舰队船长要与我们船长决斗。"); await b.c.menu!.waitPrompt();
    }
    const B = b.combat.activeShipId;
    if (b.combat.ship(B).captainRef !== b.combat.duelOpponentRef) b.combat.duelHealth = (0x64) & 255;
    b.combat.duelOpponentRef = (b.combat.ship(B).captainRef) & 65535;
  } else {
    if (b.combat.duelOpponentRef !== b.combat.ship(T).captainRef) b.combat.duelHealth = (0x64) & 255;
    b.combat.duelOpponentRef = (b.combat.ship(T).captainRef) & 65535;
  }
  const prevStage = ui.stage.pushStage();
  await b.fadeOutField();                                               // bd26
  d.configure(personByRef(b.c.state.model, b.combat.ship(b.combat.activeShipId).captainRef), personByRef(b.c.state.model, b.combat.ship(T).captainRef), ax < 1 ? DuelSide.Computer : DuelSide.Player, b.combat.duelHealth);
  await d.body();                                                       // 12998
  await d.exp(ax);                                                      // 12a93
  const v = d.healthBalance;
  b.combat.duelHealth = (v) & 255;
  if (v === 0 || v === 0xc8) {
    if (ax) {
      if (!(b.combat.ship(T).affiliation & 0xc0)) b.combat.endReason = (v < 1 ? 7 : 6) & 255;
      else shipSlotByRef(b.c.state.model, b.combat.ship(T).slotRef).crew = 0;       // 原版 12c52 写真实船位，不是海战工作区
    } else b.combat.endReason = (v < 1 ? 6 : 7) & 255;
  }
  const { palette, scr } = b.c;
  await palette!.fadeBlack();                                            // 99f2
  ui.stage.popStage(prevStage);
  ui.stage.hideDuelHud();
  b.c.art?.evictPrefix?.("/duel/");
  scr.clear();                                                         // be20 (HDAT 重读, 移植版不需要) / 07f7
  b.drawPanel(); b.redraw();                                            // c581 / c608
  await b.fadeIn();                                                     // bcfa
}

// ================= 剧本命令 E8 (32377 → 0fea:2ca9 = 12b49) =================
// sc: StorySession; person: 人物编号 (命令的操作数); duelVar: 外传 3 字节 E8 附带变量值 (初始血量平衡)
export function duelFromStory(sc: DuelStoryHost, person: number, duelVar?: number): Promise<void> {
  return withCombatSession(sc.c, () => resolveStoryDuel(sc, person, duelVar));
}

async function resolveStoryDuel(sc: DuelStoryHost, person: number, duelVar?: number): Promise<void> {
  const c = sc.c, m = c.state.model, g = m.globals, scene = sc.scene ?? undefined, P = scene?.P ?? c.portAssets!;
  const opp = m.person(person & 0xff);
  const isGaiden = c.state?.campaign === "gaiden";
  const ui = getUI(c), prevStage = ui.stage.pushStage();
  await sc.closeAll();                                                  // 31dbb
  const d = new Duel(c, P);
  d.scene = scene;
  await c.palette!.fadeBlack();                                          // 99f2
  const initHp = isGaiden && typeof duelVar === "number" && duelVar > 0 && duelVar < 200 ? duelVar : 0x64;
  d.configure(m.heroPerson(), opp, DuelSide.Player, initHp);
  await d.body();                                                       // 12998
  // 外传剧本通过 sys#6 读取真实体力：0 是败北结局，1 是尚可再战。
  await c.palette!.fadeBlack();                                          // 99f2
  ui.stage.clearStage();
  ui.stage.hideDuelHud();
  c.art?.evictPrefix?.("/duel/");
  if (g.port === GameConst.EMPTY_SLOT) {
    // 海上剧情单挑结束必须恢复海面渲染器，严禁调用 PortScene.interior() 切回港口贴图
    ui.stage.restoreOrEnterSea(prevStage, scene);
    if (c.scr) c.scr.dirty = true;
  } else {
    scene?.loadPort?.();                                                // 88e9
    if (scene?.interior) await scene.interior(sc.buildingKind);                 // 8ebc([b876])
  }
  await c.palette!.fadeToTarget();                                       // 99e8
}
