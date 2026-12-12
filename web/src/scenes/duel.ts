// 单挑独立业务状态；海战与剧情通过明确的入场参数及结果连接。
import type { BattleState } from "../model/battle_state.ts";
import type { GameContext, PortAssets } from "../ports/context.ts";
import type { GameState } from "../model/state.ts";
import { withCombatSession } from "../game/combat_lifecycle.ts";
import { GameConst, ItemFlag, Portrait } from "../model/flags.ts";
import { PersonView, type WorldModel } from "../model/schema_views.ts";
import { personByRef, shipSlotByRef } from "../model/world_helpers.ts";
import { getUI } from "../ports/protocol.ts";
import type { IGameUI } from "../ports/protocol.ts";
import type { PortScene } from "./port.ts";
import { Affiliation } from "../model/battle_state.ts";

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

export type DuelViewState =
  | { mode: "frame"; L: number; a: number; b: number; dxA: number; dyA: number; dxB: number; dyB: number };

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
  bgModeOverride?: "port" | "cliff" | "sea";
  equipmentOverride?: {
    player?: { weapon?: number; armor?: number };
    enemy?: { weapon?: number; armor?: number };
  };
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
  rnd(n: number): number { return n > 0 ? this.c.sys.rng.random(n) : 0; }
  get h(): DuelSide { return this.initiator; }
  get side(): number { return (this.attackingIndex + this.initiator) % 2; }
  get player(): DuelFighter { return this.fighters[this.initiator]; }
  get enemy(): DuelFighter { return this.fighters[1 - this.initiator]; }
  get healthBalance(): number { return this.c.duelHealthBalance ?? 100; }
  set healthBalance(v: number) { this.c.duelHealthBalance = v; }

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
    // 原版 DOS 使用 BIOS 18.2 Hz 计时器 (~55ms/tick)，不受 60Hz/倍速影响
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

  itemName(n: number): string { return this.m.item(n).name; }

  // ================= 12998 本体 =================
  async body(): Promise<void> {
    this.active = true;
    this.roundNum = 1;
    this.phase = "enter";
    this.lastEvent = null;
    this.ui.primitives.setDialog(null);
    this.ui.stage.clearOverlays();
    this.ui.stage.enterDuel(this);
    this.alloc();
    for (const f of this.fighters) { f.previousMove = DuelMove.First; f.move = DuelMove.Second; }
    await this.screen();
    let turn = 0;
    for (; turn < 20; turn++) {
      this.attackingIndex = turn % 2;
      this.roundNum = Math.trunc(turn / 2) + 1;
      this.phase = this.side === 0 ? "attack" : "defend";
      this.ui.stage.syncDuelHud(this);
      this.cpuMove();
      await this.playerMove(turn);
      this.phase = "clash";
      this.ui.stage.syncDuelHud(this);
      const d = this.damage();
      await this.anim(d);
      if (await this.result(d)) break;
    }
    if (turn === 20) {
      this.phase = "result";
      this.lastEvent = {
        seq: ++this._evSeq,
        kind: "draw",
        targetSide: 1,
        dmg: 0,
        at: typeof performance !== "undefined" ? performance.now() : Date.now(),
      };
      this.ui.stage.syncDuelHud(this);
      await this.wait(12);
    }
    this.free();
  }

  // (窗口保存区) 释放后配置 4 块缓冲; : 释放, 重新配置, (保存堆栈清空)
  alloc(): void {
  }

  free(): void {
    this.active = false;
    this.ui.stage.hideDuelHud();
    this.viewState = null;
  }

  duelBgMode(): "port" | "cliff" | "sea" {
    if (this.bgModeOverride) return this.bgModeOverride;
    const g = this.m.globals;
    if (g.port !== null) return "port";
    if (this.c.state?.campaign === "gaiden") {
      const opp = this.fighters[1].person;
      if (opp && (opp.portrait & Portrait.ID_MASK) === 0x87) return "cliff";
    }
    return "sea";
  }

  isAtSea(): boolean { return this.duelBgMode() === "sea"; }

  weaponKind(sideIdx: number): number {
    return (sideIdx === 0 ? this.player : this.enemy).equipment.weaponKind;
  }

  // ================= 12612 画面 (双方姓名 / 体力 / 武器防具由 duel_hud 直接读状态显示) =================
  async screen(): Promise<void> {
    this.c.scr.clear();
    this.equip();
    await this.enter();
  }

  equip(): void {
    const m = this.m;
    const applyEquipOverride = (dst: DuelEquipment, spec: { weapon?: number; armor?: number }): void => {
      if (spec.weapon !== undefined && spec.weapon !== GameConst.EMPTY_SLOT) {
        const wp = m.item(spec.weapon);
        dst.weapon = spec.weapon;
        dst.weaponKind = wp.kindFlags & ItemFlag.KIND_MASK;
        dst.weaponPower = wp.power;
      }
      if (spec.armor !== undefined && spec.armor !== GameConst.EMPTY_SLOT) {
        dst.armor = spec.armor;
        dst.armorPower = m.item(spec.armor).power;
      }
    };
    const player = this.player.equipment = equipment();
    if (this.equipmentOverride?.player) {
      applyEquipOverride(player, this.equipmentOverride.player);
    } else {
      for (let i = 0; i < GameConst.INV_SLOTS; i++) {
        const n = m.inventory(i);
        if (n === null) continue;
        const item = m.item(n);
        if (!(item.kindFlags & ItemFlag.EQUIPPED)) continue;
        const kind = item.kindFlags & ItemFlag.KIND_MASK;
        if (kind < 4) { player.weapon = n; player.weaponKind = kind; player.weaponPower = item.power; }
        if (kind === 6) { player.armor = n; player.armorPower = player.armorPower + item.power; }
      }
    }
    const enemy = this.enemy.equipment = equipment(), opp = this.enemy.person!;
    if (this.equipmentOverride?.enemy) {
      applyEquipOverride(enemy, this.equipmentOverride.enemy);
    } else {
      const a = Math.min(opp.battleLevel, 24), b = Math.min(opp.navLevel, 24);
      const weapons = [15, 7, 13, 12, 14, 11], armors = [17, 18, 19, 19];
      const weaponId = weapons[a === 24 ? opp.navLevel % 3 + 3 : a >> 3];
      const wp = m.item(weaponId);
      enemy.weapon = weaponId; enemy.weaponKind = wp.kindFlags & ItemFlag.KIND_MASK; enemy.weaponPower = wp.power;
      enemy.armor = armors[b >> 3]; enemy.armorPower = m.item(enemy.armor).power;
    }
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

  // 位置 = (h 为偶数 ? 200 − 体力差 : 体力差) / 20
  pos(): void {
    const v = this.healthBalance;
    this.position = this.h % 2 === 0 ? Math.trunc((200 - v) / 20) : Math.floor(v / 20);
  }

  // 入场
  async enter(): Promise<void> {
    const palette = this.c.palette!;
    this.attackingIndex = 0;
    this.pos();
    this.loadAnim(0, 0); this.loadAnim(1, 0);
    await palette.fadeTo(palette.table("battle"));                      // (淡入战场调色盘; 循环随即停止)
    await this.frame(0, 0);
    this.ui.stage.syncDuelHud(this);
    await this.wait(4);
  }

  // ================= 出招 =================
  // 电脑: 依电脑方自己的武器种类 / 防具值决定门槛; v = random(10): < 下限 → 0, > 上限 → 2, 否则 1
  cpuMove(): void {
    const { weaponKind: kind, armorPower: armor } = this.enemy.equipment;
    let lo: number, hi: number;
    switch (kind) { case 1: lo = 6; hi = 7; break; case 2: lo = 2; hi = 7; break; case 3: lo = 2; hi = 3; break; default: lo = 3; hi = 6; }
    let dlo: number, dhi: number;
    if (armor >= 60) { dlo = 6; dhi = 7; } else if (armor >= 20) { dlo = 2; dhi = 7; } else { dlo = 2; dhi = 3; }
    let r = 1;
    const v = this.rnd(10);
    if (this.side) { if (v < lo) r = 0; if (v > hi) r = 2; }
    else { if (v < dlo) r = 0; if (v > dhi) r = 2; }
    this.chooseMove(this.enemy, r);
  }

  // 玩家: 主角那方是攻方 → 攻击菜单, 否则 防守菜单
  async playerMove(turn: number): Promise<void> {
    const r = await this.ask(turn, this.side === 0);
    this.chooseMove(this.player, r);
  }

  async ask(turn: number, isAttack: boolean): Promise<number> {
    const picked = await this.ui.primitives.pickDuelMove(isAttack);
    if (picked != null) return picked;
    const title = `第 ${Math.trunc(turn / 2) + 1} 回合：${isAttack ? "攻击" : "防御"}`;
    const items = (isAttack ? ["劈刺", "横斩", "力劈"] : ["化解", "力敌", "闪躲"]).map(label => label);
    const printf = this.c.printf!;
    const menu = this.c.menu!;
    printf(title);
    let r: number;
    do r = await menu.listMenuKeep(0x46, 0xf0, items, 0); while (r === 0xff);
    return r;
  }

  // 攻击力: +21 × +25 / 50 + +21 / 2
  power(p: PersonView): number {
    const a = p.getStats(5);
    return Math.trunc((p.battleLevel * a) / 50) + (a >> 1);
  }

  // 伤害
  damage(): number {
    const k = this.attackingIndex;
    const attacker = this.fighters[k], defender = this.fighters[1 - k];
    const att = attacker.person!, def = defender.person!;
    const aPrev = attacker.previousMove, dPrev = defender.previousMove;
    const aCur = attacker.move, dCur = defender.move;
    const strength = this.power(att), attackPrev = 4 - aPrev;
    const weapon = attacker.equipment;
    let rate = weapon.weaponPower >= 1 ? 50 : 0;
    rate = rate + aCur * 25;
    if ((weapon.weaponKind - aCur) - 1 === 0) rate = rate + weapon.weaponPower;
    const t = (weapon.weaponPower + strength) * attackPrev;
    const attack = Math.floor(((t >> 2) * rate) / 100);
    const defendPrev = (4 - dPrev) << 1;
    const defendMove = dCur * 2 + 5;
    const armor = defender.equipment.armorPower, halfArmor = armor >>> 1;
    const defense = (2 - dCur) * 5 + armor + Math.min(def.battleLevel, 20);
    const bonus = this.rnd(att.battleLevel >> 1);
    const q = Math.trunc(((100 - defense) * attack) / 100);
    let dmg = bonus + Math.min(q, 50);
    const roll = this.rnd(100);
    if ((defendMove * defendPrev - halfArmor) >= roll) dmg = 0;        // jb: 门槛 < random(100) 才打中
    return dmg;
  }

  // ================= 12176 双方出招交锋反馈 =================
  async anim(dmg: number): Promise<void> {
    this.c.sfx?.voice(dmg ? 0x0bd6 : 0x0bc0); this.c.sfx?.note(0x30);   // 效果音: 打中 / 没打中, 不放键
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
    await this.wait(10);
  }

  async result(dmg: number): Promise<0 | 1> {
    if (dmg && (await this.hit(dmg))) return 1;
    return 0;
  }

  // 扣血 → 分出胜负
  async hit(dmg: number): Promise<0 | 1> {
    const v = this.healthBalance;
    if (this.attackingIndex === 0) this.healthBalance = Math.min(v + dmg, 200);
    else this.healthBalance = v - Math.min(dmg, v);
    this.pos();
    if (this.healthBalance === 0 || this.healthBalance === 200) { await this.knock(dmg); return 1; }
    this.ui.stage.syncDuelHud(this);
    await this.wait(8);
    return 0;
  }

  // 倒下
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
    await this.wait(18);
  }

  // 经验
  async exp(playerChallenged: number): Promise<void> {
    const m = this.m;
    const opp = this.fighters[playerChallenged ? 1 : 0].person!;
    const H = m.heroPerson();
    let n: number;
    if ((playerChallenged === 0 && this.healthBalance === 0) || (playerChallenged !== 0 && this.healthBalance === 200)) {
      await this.ui.primitives.showStoryCard(() => ({
        picId: null,
        text: "击败对手。",
      }));
      n = 10 * opp.battleLevel;
    } else n = 3 * opp.battleLevel;
    const up = this.levelUp(H, n);
    if (up || opp.getStats(5) >= H.getStats(5)) {
      H.setStats(5, Math.min(H.getStats(5) + this.rnd(3), 100));
      H.setStats(4, Math.min(H.getStats(4) + this.rnd(3), 100));
    }
  }

  // 经验 (+28) += g; 足够时升级 (+25, 所需 = min(等级, 18)² × 30, 等级 100 时经验归零); 有升级时 +1c..+1f 各 + min(random(3), 100 − 值)
  levelUp(p: PersonView, g: number): number {
    let n = 0;
    p.battleExp = p.battleExp + g;
    for (;;) {
      const lv = p.battleLevel, m = Math.min(lv, 18), need = m * m * 30;
      if (need > p.battleExp) break;
      if (lv >= 100) { p.battleExp = 0; break; }
      n++; p.battleExp = p.battleExp - need; p.battleLevel = lv + 1;
    }
    if (n) for (let i = 0; i < 4; i++) p.setStats(i, p.getStats(i) + Math.min(this.rnd(3), 100 - p.getStats(i)));
    return n;
  }
}

// 海战的入口
// b: NavalBattle; ax = 1 玩家发起 / 0 电脑发起; T = 对方的船 (海战船记录地址)
export function duelInBattle(b: DuelBattleHost, playerChallenged: number, T: number): Promise<void> {
  return withCombatSession(b.c, () => resolveBattleDuel(b, playerChallenged, T));
}

async function resolveBattleDuel(b: DuelBattleHost, playerChallenged: number, T: number): Promise<void> {
  const ui = getUI(b.c);
  const d = new Duel(b.c, b.sea.P);
  d.scene = b.sea;
  if (!playerChallenged) {
    await ui.primitives.showStoryCard(() => ({
      picId: null,
      text: "敌舰队船长要与我们船长决斗。",
    }));
    const B = b.combat.activeShipId;
    if (b.combat.ship(B).captainRef !== b.combat.duelOpponentRef) b.combat.duelHealth = 100;
    b.combat.duelOpponentRef = b.combat.ship(B).captainRef;
  } else {
    if (b.combat.duelOpponentRef !== b.combat.ship(T).captainRef) b.combat.duelHealth = 100;
    b.combat.duelOpponentRef = b.combat.ship(T).captainRef;
  }
  const prevStage = ui.stage.pushStage();
  await b.fadeOutField();
  d.configure(personByRef(b.c.state.model, b.combat.ship(b.combat.activeShipId).captainRef), personByRef(b.c.state.model, b.combat.ship(T).captainRef), playerChallenged < 1 ? DuelSide.Computer : DuelSide.Player, b.combat.duelHealth);
  await d.body();
  await d.exp(playerChallenged);
  const v = d.healthBalance;
  b.combat.duelHealth = v;
  if (v === 0 || v === 200) {
    if (playerChallenged) {
      if (!(b.combat.ship(T).affiliation & (Affiliation.REINFORCEMENT | Affiliation.PLAYER_SIDE))) b.combat.endReason = v < 1 ? 7 : 6;
      else shipSlotByRef(b.c.state.model, b.combat.ship(T).slotRef).crew = 0;       // 原版 写真实船位，不是海战工作区
    } else b.combat.endReason = v < 1 ? 6 : 7;
  }
  const { palette, scr } = b.c;
  await palette!.fadeBlack();
  ui.stage.popStage(prevStage);
  ui.stage.hideDuelHud();
  scr.clear();                                                         // (HDAT 重读, 移植版不需要)
  b.drawPanel(); b.redraw();
  await b.fadeIn();
}

// 剧本命令 E8
// sc: StorySession; person: 人物编号 (命令的操作数); duelVar: 外传 3 字节 E8 附带变量值 (初始血量平衡)
export function duelFromStory(sc: DuelStoryHost, person: number, duelVar?: number): Promise<void> {
  return withCombatSession(sc.c, () => resolveStoryDuel(sc, person, duelVar));
}

async function resolveStoryDuel(sc: DuelStoryHost, person: number, duelVar?: number): Promise<void> {
  const c = sc.c, m = c.state.model, g = m.globals, scene = sc.scene ?? undefined, P = scene?.P ?? c.portAssets!;
  const opp = m.person(person);
  const isGaiden = c.state?.campaign === "gaiden";
  const ui = getUI(c), prevStage = ui.stage.pushStage();
  await sc.closeAll();
  const d = new Duel(c, P);
  d.scene = scene;
  await c.palette!.fadeBlack();
  const initHp = isGaiden && typeof duelVar === "number" && duelVar > 0 && duelVar < 200 ? duelVar : 100;
  d.configure(m.heroPerson(), opp, DuelSide.Player, initHp);
  await d.body();
  // 外传剧本通过 sys#6 读取真实体力：0 是败北结局，1 是尚可再战。
  await c.palette!.fadeBlack();
  ui.stage.clearStage();
  ui.stage.hideDuelHud();
  if (g.port === null) {
    // 海上剧情单挑结束必须恢复海面渲染器，严禁调用 PortScene.interior() 切回港口贴图
    ui.stage.restoreOrEnterSea(prevStage, scene);
    if (c.scr) c.scr.dirty = true;
  } else {
    scene?.loadPort?.();
    if (scene?.interior) await scene.interior(sc.buildingKind);
  }
  await c.palette!.fadeToTarget();
}

export const GAIDEN_INTRO_DUEL_WIN_THRESHOLD = 100;

/** 萨尔瓦多序章甲板单挑：KO 对手或 10 回合结束后体力领先均判胜。 */
export function isGaidenIntroDuelWin(healthBalance: number): boolean {
  return healthBalance > GAIDEN_INTRO_DUEL_WIN_THRESHOLD;
}

/** 构造萨尔瓦多序章商船敌船长临时人物（不写入全局人物表）。 */
export function createGaidenIntroOpponent(m: WorldModel): PersonView {
  const opp = new PersonView(m.st, -1);
  opp.givenName = "敌船长";
  opp.familyName = "";
  opp.portrait = 151;
  opp.face = 0;
  opp.navLevel = 1;
  opp.battleLevel = 2;
  const stats = [50, 50, 50, 50, 50, 55, 50, 50];
  for (let i = 0; i < stats.length; i++) opp.setStats(i, stats[i]);
  return opp;
}

/** 外传萨尔瓦多序章海上甲板白刃战入口，返回结算时的体力平衡值（0..200）。 */
export function duelFromGaidenIntro(c: GameContext): Promise<number> {
  return withCombatSession(c, async () => {
    const m = c.state.model;
    const ui = getUI(c);
    const prevStage = ui.stage.pushStage();
    await c.palette?.fadeBlack?.();
    const d = new Duel(c, c.portAssets!);
    d.bgModeOverride = "sea";
    // 开局萨尔瓦多背包为空，序章临时佩带佩剑(#15)上阵，不修改玩家背包。
    d.equipmentOverride = { player: { weapon: 15, armor: GameConst.EMPTY_SLOT } };
    d.configure(m.heroPerson(), createGaidenIntroOpponent(m), DuelSide.Player, 100);
    await d.body();
    const hp = d.healthBalance;
    await c.palette?.fadeBlack?.();
    ui.stage.popStage(prevStage);
    ui.stage.hideDuelHud();
    c.duelHealthBalance = undefined;
    if (c.scr) c.scr.dirty = true;
    return hp;
  });
}
