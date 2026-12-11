import { MessageId } from "../text/message_ids.ts";
// scenes/palace.ts — 王宫状态与事件/造船桥接 (现代工作台逻辑见 ui/buildings/palace.ts)
import type { GameContext } from "../ports/context.ts";
import { StorySession, ENV_COMMON, ENV_HERO } from "../game/story/session.ts";
import type { StoryEnv } from "../game/story/adapter.ts";
import type { GameState } from "../model/state.ts";
import { GameConst, OptionFlag, ShipSlotFlag, Portrait, PersonFace, PortRegion, WorkFlag } from "../model/flags.ts";
import type { NobleView, WorldModel } from "../model/schema_views.ts";
import { getWorkState } from "../model/story/business.ts";
import { heroShipSlot } from "../model/world_helpers.ts";
import { cleanText } from "../text/text_util.ts";
import { getUI, type IGameUI } from "../ports/protocol.ts";
import type { PrintfArg } from "../text/printf.ts";
import type { Buildings } from "./buildings.ts";

/** 各地区商业收入换算系数，按地区编号索引。 */
import { REGION_INCOME_DIVISORS } from "../data/fleet_tables.ts";

export class Palace {
  b: Buildings;
  readonly regionIncomeDivisors = REGION_INCOME_DIVISORS;
  kingRec!: NobleView;
  _kingPrefix = "";
  _kingPortrait: number | null = null;

  constructor(b: Buildings) {
    this.b = b;
  }

  get c(): GameContext { return this.b.c; }
  get ui(): IGameUI { return getUI(this.c); }
  get st(): GameState { return this.b.st; }
  get m(): WorldModel { return this.b.st.model; }
  get money(): number { return this.b.money; }
  set money(v: number) { this.b.money = v; }
  get nation(): number { return this.m.port(this.b.port).region & PortRegion.OWNER_MASK; }
  same(mask = 0x0f): boolean { return ((this.nation ^ this.m.heroPerson().face) & mask) === 0; }   // 港口所属国 = 主角国籍
  heroName(): string { return this.m.heroPerson().familyName; }

  invSlot(target: number): number {
    const m = this.m;
    let slot = -2;
    for (let i = 0; i < GameConst.INV_SLOTS; i++) {
      const v = m.inventory(i);
      if (v === target) return -1;
      if (v === null) slot = i;
    }
    return slot;
  }

  async gw(n: number, ...a: PrintfArg[]): Promise<void> {
    this.b.greet(n, ...a);
    await this.b.wait();
  }

  // 国王窗口
  king(): void {
    const K = this.kingRec;
    const fid = K.portrait & Portrait.ID_MASK;
    this._kingPrefix = cleanText(K.name);
    this._kingPortrait = fid;
    this.ui.primitives.openSpeakerBanner(
      { portraitId: fid, speaker: this._kingPrefix || null },
    );
  }

  // 国王说话
  kingSay(n: number, ...a: PrintfArg[]): void {
    this.ui.primitives.saySpeakerBanner(
      {
        portraitId: this._kingPortrait ?? null,
        speaker: this._kingPrefix || null,
        buildText: () => this.c.messageString!(n, ...a),
      },
    );
  }

  async kingSayWait(n: number, ...a: PrintfArg[]): Promise<void> {
    this.kingSay(n, ...a);
    await this.b.wait();
  }

  // 共用剧本 / 主角剧本: 有事件就运行并返回结果, 没有返回 1
  async event(env: StoryEnv, building: number, beforeRun?: () => void): Promise<unknown> {
    if (this.c.noEvents) return 1;
    const sc = (this.c.events ??= new StorySession(this.c));
    sc.scene = this.b.p;
    if (!(await sc.check(env, this.b.port, building))) return 1;
    beforeRun?.();
    return sc.run(env);
  }

  async run(): Promise<unknown> {
    const m = this.m;
    const hd = m.heroInfo();
    const { sys } = this.c;
    this.kingRec = m.noble(this.nation + 10);
    const standing = hd.getCountryStanding(this.nation);
    if (standing <= 80 && sys.rng.random(100) > standing) {
      await this.gw(0x1bb, this.heroName());
      return this.arrest();
    }
    if (hd.rank === 0 && (m.heroPerson().face & PersonFace.NATION_MASK) !== 6) {
      if (!this.same() || !(getWorkState(m).flags & WorkFlag.DONE_MASK)) return this.gw(0x54);
    }
    return this.ui.workbenches.runPalace?.(this);
  }

  async arrest(): Promise<void> {
    const b = this.b;
    const m = this.m;
    const g = m.globals;
    const hero = m.heroPerson();
    const { sys, palette } = this.c;
    const bal = g.bankBalance;
    const r = sys.rng.random(150);
    const stat5 = hero.getStats(5);
    const a = Math.trunc((hero.battleLevel * stat5) / 100) + stat5;
    if (a >= r) {
      b.talkPerson(g.hero);
      this.c.message!(MessageId.CaptureRefusal);
      await b.wait();
      await b.closeTalk();
      await palette!.fadeBlack();
      await sys.waitTenths(20);
      await palette!.fadeToTarget();
      b.crewSpeaks();
      this.c.message!(MessageId.CaptureEscape);
      await b.wait();
      await b.closeTalk();
      return;
    }
    b.talkPerson(g.hero);
    this.c.message!(MessageId.CaptureDespair);
    await b.wait();
    await b.closeTalk();
    await palette!.fadeBlack();
    b.after();
    await sys.waitTenths(15);
    await palette!.fadeToTarget();
    this.king();
    await this.kingSayWait(0x1c1, this.heroName());
    await this.kingSayWait(0x1c2);
    await this.kingSayWait(0x1c3);
    await this.kingSayWait(0x1c4);
    this.money = Math.trunc(this.money / 5);
    const nb = bal + Math.trunc((bal * 4) / -5);
    const q = Math.trunc(nb / 100);
    g.bankQuotient = q;
    g.bankRem = nb - 100 * q;
    m.heroInfo().setCountryStanding(this.nation, 100);
    b.p.panels();
  }

  async runAudienceEvents(beforeRun?: () => void): Promise<boolean> {
    const g = this.m.globals;
    const w = getWorkState(this.m);
    if (this.same() && (w.flags & WorkFlag.ON_TIME)) {
      g.commonChap = w.royalChap;
      g.commonSec = 0;
      await this.event(ENV_COMMON, 5, beforeRun);
    }
    if (!(await this.event(ENV_HERO, 0x15, beforeRun))) return false;
    return Boolean(await this.event(ENV_COMMON, 0x15, beforeRun));
  }

  // 爵位结局属于本篇的本国君主；外国觐见不能消耗待触发的结局，
  // 外传的结局则始终由其剧本决定（不是本篇的 0x0f）。
  hasDukeEnding(): boolean {
    return this.st.campaign === "uw2" && this.same() && this.m.heroInfo().rank === 9
      && Boolean(this.m.globals.options & OptionFlag.ENDING_READY);
  }

  // 援助船 (船型 t): 放在第一个空的舰队位, 状态 0x20 (在造船所保管), 船员配置 captain = 本港 | 0x80
  makeShip(t: number): number {
    const m = this.m;
    const b = this.b;
    const T = m.shipType(t);
    const tmpl = m.ship(t + 40);
    let i = 0;
    for (; i < GameConst.FLEET_SHIPS; i++) {
      const f = b.slotState(i);
      if (f !== ShipSlotFlag.ACTIVE && f !== ShipSlotFlag.BUILDING) break;
    }
    const S = heroShipSlot(m, i);
    let n = 0;
    for (let k = 0; k < 40; k++) {
      if (m.ship(k).type === null) {
        n = k;
        break;
      }
    }
    const d = Math.trunc((9 * T.durability) / 10);
    S.maxDurability = d;
    S.durability = d;
    S.turn = T.turn;
    S.propulsion = T.propulsion;
    S.guns = 0;
    S.crew = 0;
    S.ship = n;
    S.flags = ShipSlotFlag.BUILDING;
    if (i >= GameConst.FLEET_SHIPS) {
      console.warn("援助船: 舰队没有空位 (原版会写到 DS:0000)");
    } else {
      const cs = m.crewSlot(i);
      cs.water = 0;
      cs.food = 0;
      cs.material = 0;
      cs.ammo = 0;
      cs.navRatio = 25;
      cs.lookRatio = 50;
      cs.captain = b.port | GameConst.DOCKED_CAPTAIN;
      cs.loadTotal = 0;
      for (let k = 0; k < GameConst.CARGO_SLOTS; k++) {
        cs.setCargoGoods(k, null);
        cs.setCargoAmts(k, 0);
      }
    }
    const R = m.ship(n);
    R.maxGuns = tmpl.maxGuns;
    R.type = t;
    R.flags = tmpl.flags;
    R.maxCrew = tmpl.maxCrew;
    R.maxCargo = T.capacity - R.maxGuns - R.maxCrew;
    (R).name = tmpl.name;
    m.currentPortEconomy().data.buildDays = 0;
    return n;
  }
}
