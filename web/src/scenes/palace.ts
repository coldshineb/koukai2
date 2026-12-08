// palace.ts — 王宫状态与事件/造船桥接 (现代工作台逻辑见 ui/buildings/palace.ts)
import type { GameContext } from "../core/context.ts";
import { Scenario, ENV_COMMON, ENV_HERO } from "../game/scenario.ts";
import type { ScenarioEnv } from "../game/scenario_adapter.ts";
import type { GameState } from "../game/state.ts";
import { GameConst, OptionFlag, ShipSlotFlag } from "../model/flags.ts";
import type { NobleView, WorldModel } from "../model/schema_views.ts";
import { collectAvailableCaptains, getWorkState, heroShipSlot, setPortBuildDays, writeShipName } from "../model/world_helpers.ts";
import { captureConsoleText, decodeCleanCstr } from "../ui/text_util.ts";
import { getUI } from "../ui/dos/legacy_presenter.ts";
import type { IGameUI } from "../ui/dos/protocol.ts";
import type { PrintfArg } from "../ui/dos/printf.ts";
import type { Buildings } from "./buildings.ts";

const plHex = (s: string): Uint8Array => {
  const b = Uint8Array.from((s.match(/../g) || []).map(h => parseInt(h, 16)));
  const o = new Uint8Array(b.length + 1);
  o.set(b);
  return o;
};

export class Palace {
  b: Buildings;
  F: Record<string, Uint8Array>;
  div: number[];
  kingRec!: NobleView;
  _kingPrefix = "";
  _kingPortrait: number | null = null;

  constructor(b: Buildings) {
    this.b = b;
    const D = b.p.P.data.bld2 as { fmt: Record<string, string>; regionDiv: number[] };
    this.F = Object.fromEntries(Object.entries(D.fmt).map(([k, v]) => [k, plHex(v)]));
    this.div = D.regionDiv;
  }

  get c(): GameContext { return this.b.c; }
  get ui(): IGameUI { return getUI(this.c); }
  get st(): GameState { return this.b.st; }
  get m(): WorldModel { return this.b.st.model; }
  get money(): number { return this.b.money; }
  set money(v: number) { this.b.money = v; }
  get nation(): number { return this.m.port(this.b.port).region & 7; }
  same(mask = 0x0f): boolean { return ((this.nation ^ this.m.heroPerson().face) & mask) === 0; }   // 港口所属国 = 主角国籍
  heroName(): Uint8Array { return this.m.heroPerson().familyNameBytes; }

  invSlot(target: number): number {
    const m = this.m;
    let slot = -2;
    for (let i = 0; i < GameConst.INV_SLOTS; i++) {
      const v = m.inventory(i);
      if (v === target) return -1;
      if (v === GameConst.EMPTY_SLOT) slot = i;
    }
    return slot;
  }

  async gw(n: number, ...a: PrintfArg[]): Promise<void> {
    this.b.greet(n, ...a);
    await this.b.wait();
  }

  // seg0:7e60 国王窗口
  king(): void {
    const { win, kao, scr, con, printf, codec } = this.c;
    const K = this.kingRec;
    const fid = K.portrait & 0xff;
    this._kingPrefix = codec ? decodeCleanCstr(codec, K.nameBytes) : "";
    this._kingPortrait = fid;
    this.ui.primitives.openSpeakerBanner(
      { portraitId: fid, speaker: this._kingPrefix || null },
      () => {
        win!.frame(0x0c, 0x120, 0x2f, 0x68, 0);
        kao!.drawNamed(scr, K.portrait, 0x0e, 0x12c);
        con!.right = 0x38;
        con!.left = 0x17;
        con!.setCursor(0x17, 0x128);
        printf!(this.F.kingName, K.nameBytes);
      },
    );
  }

  // seg0:7fa8 国王说话
  kingSay(n: number, ...a: PrintfArg[]): void {
    const { sys, con, scr, message } = this.c;
    this.ui.primitives.saySpeakerBanner(
      {
        portraitId: this._kingPortrait ?? null,
        speaker: this._kingPrefix || null,
        buildText: () => captureConsoleText(this.c, () => message!(n, ...a)),
      },
      () => {
        sys.mouseHide();
        con!.right = 0x38;
        con!.left = 0x17;
        con!.setCursor(0x17, 0x140);
        con!.puts(this.F.kingTalk);
        scr.fillCols(0x16, 0x140, 0x24, 0x40, 7);
        message!(n, ...a);
        sys.mouseShow();
      },
    );
  }

  async kingSayWait(n: number, ...a: PrintfArg[]): Promise<void> {
    this.kingSay(n, ...a);
    await this.b.wait();
  }

  async crewSays(n: number): Promise<void> {
    this.b.crewSpeaks([4, 3, 5, 2, 6]);
    this.c.message!(n);
    await this.b.wait();
    await this.b.closeTalk();
  }   // seg0:9076

  // 2e09:5525 (共用) / 2e09:5678 (主角): 有事件就运行并返回结果, 没有返回 1
  async event(env: ScenarioEnv, building: number, beforeRun?: () => void): Promise<unknown> {
    if (this.c.noEvents) return 1;
    const sc = (this.c.events ??= new Scenario(this.c));
    sc.scene = this.b.p;
    if (!(await sc.check(env, this.b.port, building))) return 1;
    beforeRun?.();
    return sc.run(env);
  }

  async run(): Promise<unknown> {
    const m = this.m;
    const hd = m.heroInfo();
    const { sys } = this.c;
    this.kingRec = m.noble((this.nation + 10) & 0xff);
    const standing = hd.getCountryStanding(this.nation);
    if (standing <= 80 && sys.rng.random(100) > standing) {
      await this.gw(0x1bb, this.heroName());
      return this.arrest();
    }
    if (hd.rank === 0 && (m.heroPerson().face & 0x0f) !== 6) {
      if (!this.same() || !(getWorkState(m).flags & 6)) return this.gw(0x54);
    }
    return this.ui.workbenches.runPalace(this, async () => {});
  }

  async arrest(): Promise<void> {
    const b = this.b;
    const m = this.m;
    const g = m.globals;
    const hero = m.heroPerson();
    const { sys, palette } = this.c;
    const bal = g.bankBalance;
    const r = sys.rng.random(150) & 0xff;
    const stat5 = hero.getStats(5);
    const a = (Math.trunc((hero.battleLevel * stat5) / 100) + stat5) & 0xff;
    if (a >= r) {
      b.talkPerson(g.hero);
      this.c.message!(0x1be);
      await b.wait();
      await b.closeTalk();
      await palette!.fadeBlack();
      await sys.waitTenths(0x14);
      await palette!.fadeToTarget();
      b.crewSpeaks();
      this.c.message!(0x1c0);
      await b.wait();
      await b.closeTalk();
      return;
    }
    b.talkPerson(g.hero);
    this.c.message!(0x1bd);
    await b.wait();
    await b.closeTalk();
    await palette!.fadeBlack();
    b.after();
    await sys.waitTenths(0x0f);
    await palette!.fadeToTarget();
    this.king();
    await this.kingSayWait(0x1c1, this.heroName());
    await this.kingSayWait(0x1c2);
    await this.kingSayWait(0x1c3);
    await this.kingSayWait(0x1c4);
    this.money = this.c.prefs?.unlockCashCap
      ? Math.trunc(this.money / 5)
      : (this.money + Math.trunc((this.money << 2) / -5)) | 0;
    const nb = (bal + Math.trunc((bal << 2) / -5)) | 0;
    const q = Math.trunc(nb / 100);
    g.bankQuotient = q & 0xffff;
    g.bankRem = ((q & 0xff) * 0x9c + (nb & 0xff)) & 0xff;
    m.heroInfo().setCountryStanding(this.nation, 100);
    b.p.panels();
  }

  async runAudienceEvents(beforeRun?: () => void): Promise<boolean> {
    const g = this.m.globals;
    const w = getWorkState(this.m);
    if (this.same() && (w.flags & 2)) {
      g.commonChap = w.royalChap;
      g.commonSec = 0;
      await this.event(ENV_COMMON, 5, beforeRun);
    }
    if (!(await this.event(ENV_HERO, 0x15, beforeRun))) return false;
    return Boolean(await this.event(ENV_COMMON, 0x15, beforeRun));
  }

  // 爵位结局属于本篇的本国君主；外国觐见不能消耗旧档待触发的结局，
  // 外传的结局则始终由其剧本决定（不是本篇的 0x0f）。
  hasDukeEnding(): boolean {
    return this.st.campaign === "uw2" && this.same() && this.m.heroInfo().rank === 9
      && Boolean(this.m.globals.options & OptionFlag.ENDING_READY);
  }

  // 0fea:2f43 = 12de3 可当船长的人: 主角 (没有担任舰队船长时) + 船员栏中职务 > 2 的人
  mates(): number {
    const L = collectAvailableCaptains(this.m, Boolean(this.c.prefs?.fixPalaceHeroCaptain));
    this.b.setPersons(L);
    return L.length;
  }

  // 2e09:44bc = 3254c 援助船 (船型 t): 放在第一个空的舰队位, 状态 0x20 (在造船所保管), 船员配置 captain = 本港 | 0x80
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
      if (m.ship(k).type === GameConst.EMPTY_SLOT) {
        n = k;
        break;
      }
    }
    const d = Math.trunc((9 * T.durability) / 10) & 0xff;
    S.maxDurability = d;
    S.durability = d;
    S.turn = T.turn;
    S.propulsion = T.propulsion;
    S.guns = 0;
    S.crew = 0;
    S.ship = n;
    S.flags = ShipSlotFlag.BUILDING;
    if (i >= GameConst.FLEET_SHIPS) {
      console.warn("援助船: 艦隊沒有空位 (原版會寫到 DS:0000)");
    } else {
      const cs = m.crewSlot(i);
      cs.water = 0;
      cs.food = 0;
      cs.material = 0;
      cs.ammo = 0;
      cs.navRatio = 25;
      cs.lookRatio = 50;
      cs.captain = b.port | 0x80;
      cs.loadTotal = 0;
      for (let k = 0; k < GameConst.CARGO_SLOTS; k++) {
        cs.setCargoGoods(k, GameConst.EMPTY_SLOT);
        cs.setCargoAmts(k, 0);
      }
    }
    const R = m.ship(n);
    R.maxGuns = tmpl.maxGuns;
    R.type = t;
    R.flags = tmpl.flags;
    R.maxCrew = tmpl.maxCrew;
    R.maxCargo = (T.capacity - R.maxGuns - R.maxCrew) & 0xffff;
    writeShipName(R, tmpl.nameBytes);
    setPortBuildDays(m.currentPortEconomy(), 0);
    return n;
  }
}
