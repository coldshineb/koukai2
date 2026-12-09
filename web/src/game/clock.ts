// clock.ts — 游戏主循环与时间推进 (MAIN.EXE 0FEA 段 1623a..162e1, 1b2ba, 1b1d2, 1a011, 1603c/16003; 1fd9:32c4)
// 时间: 年 [0532]  月 [0533] (0..11)  日 [0534]  时刻 [0535] (0..71, 每格 20 分钟); 存盘内的起点 [0caa..0cad]
// 每个时刻: 1a011 风向/天候 → 1b1d2 (港口: 调色盘 + 港口行动, 返回消耗的时刻) → 舰队 AI (每格处理一支舰队, 1ac19)
// 舰队 AI 1ac19 → game/fleetai.ts、月末 18ff5 / 年末 16126 → game/monthly.ts (docs/RE_NOTES.md 第 29 节)
// 海上部分 (出海 851f、海上时刻 1fd9:13c1 / 1afe8 / 2e09:38ec、海上移动 6cfc / 2e09:2f3d、每日 195b6、天候 19a99 / 19f48、剧本 2e09:55c2) → scenes/sea.js
import type { GameClockRuntime, GameContext } from "../core/context.ts";
import { Palette } from "../core/palette.ts";
import { loadPortAssets } from "../scenes/port.ts";
import { SeaScene } from "../scenes/sea.ts";
import { Scenario, ENV_HERO } from "./scenario.ts";
import { Title } from "./title.ts";
import { Monthly } from "./monthly.ts";
import { mainEnding } from "./endgame.ts";
import { runGaidenEnding } from "./gaiden_ending.ts";
import { GameConst, OptionFlag } from "../model/flags.ts";
import { completePendingStoryCrew } from "../model/story_crew.ts";
import type { FleetView, WorldModel } from "../model/schema_views.ts";
import {
  getDaysAtSea,
  getPortEcoExtra,
  getSeaCooldown,
  setDaysAtSea,
  setPortBuildDays,
  setSeaCooldown,
  setWindCurrent,
} from "../model/world_helpers.ts";
import { getUI } from "../ui/dos/legacy_presenter.ts";
import { captureConsoleText, toSimp } from "../ui/text_util.ts";
import type { GameState } from "./state.ts";

const clockWarned = new Set<string>();
const clockTodo = (name: string): void => {
  if (!clockWarned.has(name)) {
    clockWarned.add(name);
    console.warn("尚未移植: " + name);
  }
};

export class GameClock {
  c: GameContext;
  portScene!: SeaScene & { clock?: GameClock };
  mon: Monthly | null = null;

  constructor(ctx: GameContext) {
    this.c = ctx;
  }

  get st(): GameState { return this.c.state as GameState; }
  get m(): WorldModel { return this.st.model; }
  get rt(): GameClockRuntime { return this.c.rt!; }
  get monthly(): Monthly {
    const ai = this.portScene.ai;
    return this.mon?.ai === ai ? this.mon! : (this.mon = new Monthly(ai));
  }

  // 1b2ba: [c2ea] = k、1ac19(舰队 k) — 测试时 ctx.noFleetAI (原版的 1ac19 改成直接返回) 两边都略过
  async fleetDaily(k: number): Promise<void> {
    if (this.c.noFleetAI) return;
    const ai = this.portScene.ai;
    ai.v.c2ea = k;
    await ai.daily(this.m.fleet(k));
  }

  // 1b39a 中止标志 (月/日/时刻 >= F0)
  abort(): boolean {
    const r = this.rt;
    return r.month >= 0xf0 || r.day >= 0xf0 || r.time >= 0xf0;
  }

  // 16003 闰年: 原版只在 (1500+年) 同时被 4 与 100 整除且 %400==0 时才算闰年 (照搬)
  leap(): number {
    const y = this.rt.year + 0x5dc;
    return y % 4 === 0 && y % 100 === 0 ? (y % 400 === 0 ? 1 : 0) : 0;
  }

  // 1603c
  daysInMonth(): number {
    const d = this.c.portAssets!.data.daysInMonth[this.rt.month];
    return this.rt.month === 1 && this.leap() ? d + 1 : d;
  }

  // 1fd9:32c4 舰队所在海域的风向 ([0400]) 与海流 ([0404]); 各 30×15 格 (每格 = 3×3 个 24 单位)
  windAt(fl: FleetView): [number, number] {
    const s16 = (v: number): number => (v << 16) >> 16;
    const x = s16(fl.x);
    const y = s16(fl.y);
    const k = Math.trunc(Math.trunc(y / 24) / 3) * 30 + Math.trunc(Math.trunc(x / 24) / 3);
    const W = this.c.portAssets!.wind;
    const off = this.c.windOffset ?? 0;
    return [W[(off + k) & 0xffff] ?? 0, W[0x384 + k] ?? 0];
  }

  // 1a011 风向与天候
  async weather(): Promise<void> {
    const m = this.m;
    const g = m.globals;
    const rng = this.c.sys!.rng;
    const fl = m.fleet(m.heroPerson().fleet);
    const [w0, w2] = this.windAt(fl);
    let v: number;
    if (g.weather & 15) {
      v = (g.portFlags & 0x3f) | (w0 & 0xc0);
    } else {
      const sum = rng.random(2) + (w0 & 7);
      const mn = sum > 7 ? 7 : sum;                                                   // seg0:4d7c 无号最小值
      const si = rng.random(3);
      const a = rng.random(5);
      let al = ((a >> 2) * ((si - 1) & 0xff)) & 0xff;                                 // mul cl (8 比特)
      al = (al << 3) & 0xff;
      al = ((al + (w0 & 0xf8)) & 0xff) & 0x38;
      v = (al + mn) & 0xff;
    }
    g.portFlags = v;
    setWindCurrent(m, w2);
    // 19ba1: 只做计算, 不改状态
    if (g.port === GameConst.EMPTY_SLOT) {
      const sea = this.portScene;
      if (g.weather & 15) {
        this.c.palette!.selectTimePalette(this.rt.time, true, g.weather);
        this.c.palette!.fadeState = 1;                                                // 1976e, [a4aa] = 1
      }
      if (g.weather & 15) await sea.weatherOngoing();                                 // 19f48
      if (!(g.weather & 15)) await sea.weatherStart();                                // 19a99
    } else {
      g.weather &= 0xf0;
    }
  }

  // 1b1d2 一个时刻 (港口)
  async slot(): Promise<void> {
    completePendingStoryCrew(this.m);
    const palette = this.c.palette!;
    const g = this.m.globals;
    switch (palette.fadeState) {                                                      // [a4aa]
      case 0:
        if (!(g.weather & 15)) palette.fadeState = palette.timeTransition(this.rt.time);
        break;
      case 1:
        palette.fadeState = (g.port === GameConst.EMPTY_SLOT && !this.c.sys!.timer.virtual)
          ? palette.fadeStepSync(palette.target)
          : await palette.fadeStepTarget();
        break;
      case 2:
        palette.fadeState = 0;
        await palette.fadeToTarget();
        break;
    }
    if (g.port === GameConst.EMPTY_SLOT) {                                            // 1b284 海上
      const sea = this.portScene;
      const sys = this.c.sys!;
      await sea.seaInput();                                                           // 1fd9:13c1 = 21151
      if (this.abort()) return;
      if (sea._pendingTeleportPort !== undefined) {
        const pid = sea._pendingTeleportPort;
        sea._pendingTeleportPort = undefined;
        g.port = pid & 0xff;
        g.lastPort = GameConst.EMPTY_SLOT;
        await sea.enter();
        return;
      }
      if (sys.timer.virtual) {
        sys.timer.set(1);                                                             // 16a8(1)
        await sea.fleetsMove();                                                       // 1afe8
        if (palette.ending) return;
        await sea.heroMove();                                                         // 2e09:38ec = 3197c
        this.rt.time = (this.rt.time + 1) & 0xff;
        while (sys.timer.get()) await sys.poll();                                     // 16b5
        return;
      }
      sea.beginSeaStepSnapshot?.();
      await sea.fleetsMove();                                                         // 1afe8
      if (palette.ending) return;
      await sea.heroMove();                                                           // 2e09:38ec = 3197c
      sea.commitSeaStepSnapshot?.();
      this.rt.time = (this.rt.time + 1) & 0xff;
      return;
    }
    palette.selectTimePalette(this.rt.time, false, g.weather);
    await palette.fadeToTarget();
    this.rt.time = (this.rt.time + await this.portScene.action()) & 0xff;             // 1bb07
    if (this.abort()) return;
    if (this.portScene._pendingTeleportSea) {
      this.portScene._pendingTeleportSea = undefined;
      await this.portScene.enterSea({ fromPort: true });
      return;
    }
    if (g.port !== GameConst.EMPTY_SLOT) this.portScene.redraw();                     // 1b1a3
    if (g.dailyFlags & 0x80) {
      this.rt.time = 0x48;
    } else if (!palette.invert) {
      const name = this.rt.time < 0x48 ? (["night", "dawn", "day", "dusk", "overcast"] as const)[Palette.timeSlot(this.rt.time)] : "night";
      palette.setTarget(palette.T[name]);
    }
    palette.fadeState = 1;
  }

  // 1b2ba 一天
  async day(): Promise<void> {
    const m = this.m;
    const g = m.globals;
    const sys = this.c.sys!;
    const palette = this.c.palette!;
    if (g.port === GameConst.EMPTY_SLOT && !this.c.noEvents) {                        // 2e09:55c2(0xa0, 出港天数) → 2e09:5546
      const sc = (this.c.events ??= new Scenario(this.c));
      sc.scene = this.portScene;
      if (await sc.check(ENV_HERO, 0xa0, getDaysAtSea(m))) {
        sys.mouseHide();
        await sc.run(ENV_HERO);
        sys.mouseShow();
        await palette.fadeToTarget();
      }
    }
    let t = g.time;
    while (!palette.ending) {
      this.rt.time = t;
      if (t >= 0x48) break;
      if (g.time !== 0 || t % 12 === 0) await this.weather();
      await this.slot();
      if (this.abort()) return;
      for (; t < this.rt.time; t++) if (t < 0x46) await this.fleetDaily(t);
      if (!palette.ending && g.port === GameConst.EMPTY_SLOT) {
        await this.portScene.seaTick();
        await this.portScene.discover();                                              // 6cfc / 2e09:2f3d
      }
    }
    if (palette.ending) return;
    await this.dayEnd();                                                              // 19717
    for (t = 0; t < g.time; t++) if (t < 0x46) await this.fleetDaily(t);
  }

  // 19717 一天结束
  async dayEnd(): Promise<void> {
    const m = this.m;
    const g = m.globals;
    g.time = g.dailyFlags & 0x80 ? (this.c.innWakeSlot ?? 0x18) : 0;
    this.c.innWakeSlot = undefined;
    g.weather &= 0x7f;
    g.dailyFlags = 0;
    setDaysAtSea(m, getDaysAtSea(m) + 1);
    await this.portScene.seaDaily();                                                  // 195d2 → 195b6 (只在海上)
    this.portsDaily();                                                                // 19648
    for (let i = 0; i < 30; i++) {                                                    // 196ef 酒吧女郎
      const bm = m.barmaid(i);
      const v = bm.questDays;
      if (v !== GameConst.EMPTY_SLOT && v !== 0) bm.questDays = v - 1;
    }
    const cd = getSeaCooldown(m);
    if (cd) setSeaCooldown(m, cd - 1);
    this.portScene.seaPanel();                                                        // 8067 (在港时不做任何事)
  }

  // 19648 各港每日: 支持度 >= 75 的国家取得该港; 所属国支持度 < 75 时变成无所属 (6);
  //   bit3 (待开发) 的港在商业价值 >= 150 时清除 bit3 并使 10 项物价各增加 min(random(5)+10, 100-值); [港+23] 倒数
  portsDaily(): void {
    const m = this.m;
    const rng = this.c.sys!.rng;
    for (let p = 0; p < 100; p++) {
      const port = m.port(p);
      const eco = m.portEconomy(p);
      for (let i = 0; i < 6; i++) {
        const nat = port.region & 7;
        if (eco.getInfluence(i) >= 75) {
          if (nat !== i) {                                                            // 195d7
            port.region = (port.region & 0xf8) | i;
            if (eco.commerce < 150 && p > 41) port.region |= 8;
          }
        } else if (nat === i) {
          port.region = (port.region & 0xf6) | 6;                                     // 19602
        }
      }
      if ((port.region & 8) && eco.commerce >= 150) {                                 // 1960d
        port.region &= 0xf7;
        for (let k = 0; k < 10; k++) {
          const v = eco.getPrices(k);
          eco.setPrices(k, v + Math.min(rng.random(5) + 10, (100 - v) & 0xffff));
        }
      }
      const c = getPortEcoExtra(eco).buildDays;
      if (c !== GameConst.EMPTY_SLOT) setPortBuildDays(eco, c - Math.min(1, c));
    }
  }

  // 17546 后半 (1721f) + 1623a 主循环
  async run(): Promise<void> {
    this.c.clock = this;
    const sys = this.c.sys!;
    const palette = this.c.palette!;
    const bgm = this.c.bgm!;
    const g = this.m.globals;
    this.c.portAssets ??= (await (this.c.portAssetsPromise ?? loadPortAssets(this.c))) ?? (await loadPortAssets(this.c));
    this.portScene = new SeaScene(this.c, this.c.portAssets);
    (this.portScene as SeaScene & { clock?: GameClock }).clock = this;
    this.c.seaScene = this.portScene;
    const ui = getUI(this.c);
    for (;;) {
      const fromTitle = ui.stage.hasActiveTitleScreen();
      if (g.port !== GameConst.EMPTY_SLOT) await this.portScene.enter({ immediate: fromTitle });   // 1721f: 8c53 进港
      else await this.portScene.enterSea({ immediate: fromTitle });                                //        851f 出海
      if (this.c.sys?.timer?.virtual && !(g.options & OptionFlag.BGM)) bgm.fadeOut();
      sys.mouseShow();
      if (fromTitle) {
        palette.cur.set(palette.target);
        palette.writeDAC();
        // 先在底画布绘制出完整的港口/海域与首帧 HUD，再平滑淡出主标题遮罩
        await ui.stage.fadeOutTitleScreen();
      } else {
        await palette.fadeToTarget();
      }
      await this.mainLoop();
      if (this.c._pendingLoadSlot !== undefined) {
        const pick = this.c._pendingLoadSlot;
        this.c._pendingLoadSlot = undefined;
        sys.mouseHide();
        palette.ending = 0;
        palette.invert = 0;
        palette.fadeState = 0;
        await palette.fadeBlack();
        this.c.events = null;
        this.c.scenarioFallbackArtUrl = null;
        this.c.scenarioFallbackSpeaker = null;
        this.c.nodesRT = null;
        this.c.battleDS = null;
        this.c.duelDSInit = 0;
        this.c.buf0c8e = null;
        this.mon = null;
        ui.primitives.setDialog(null);
        this.c.shell?.clearNotices?.();
        if (await new Title(this.c).loadSlot(pick)) {
          this.portScene = new SeaScene(this.c, this.c.portAssets);
          this.portScene.clock = this;
          this.c.seaScene = this.portScene;
          sys.mouse.visible = 0;
          continue;
        }
        await palette.fadeToTarget();
        continue;
      }
      // 162c8: [03ea] ≠ 0 → 隐藏光标、淡出 (此时 99f2 因 [03ea] ≠ 0 不动作) → 1764f 结束处理 → 1757d 回到标题
      sys.mouseHide();
      await palette.fadeBlack();
      if (!await this.ending(palette.ending)) return;
      // 1757d: 98f8 属性寄存器恒等, [03d6] = 0 (光标显示计数归零) → 171a2(0) 标题 (重新加载初始状态) → 1721f 进港
      sys.mouse.visible = 0;
      const r = await new Title(this.c).run(true);
      if (r !== 1 || this.c.halted) return;
      this.portScene = new SeaScene(this.c, this.c.portAssets);
      this.portScene.clock = this;
      this.c.seaScene = this.portScene;
    }
  }

  // 1764f 结束处理 (RE_NOTES 30.13)
  async ending(code: number): Promise<boolean> {
    const scr = this.c.scr!;
    const con = this.c.con!;
    const palette = this.c.palette!;
    const bgm = this.c.bgm!;
    const graph = this.c.graph!;
    const win = this.c.win!;
    const message = this.c.message!;
    const menu = this.c.menu!;
    const hi = code & 0xf0;
    if (hi === 0) await mainEnding(this.portScene, code);
    if (code !== 0x88 && hi !== 0x10) {
      clockTodo("結束處理 1764f(" + code.toString(16) + ")");
      return false;
    }
    this.c.sfx?.off();                                                  // 9888
    await palette.fadeBlack();
    const ui = getUI(this.c);
    ui.stage.enterClassicFramebuffer();
    ui.stage.hideAllHuds();
    scr.clear(0);
    con.setCursor(0, 0);
    con.puts(Uint8Array.of(0x1b, 0x43, 0x37, 0x1b, 0x42, 0x30, 0));     // DS:a3d0
    const badKey = ({ 0: "journal", 8: "storm", 9: "noCrew", 0x0a: "defeat" } as const)[code & 0x0f] ?? "defeat";
    if (
      hi === 0x10 &&
      this.m.isGaiden &&
      (await ui.workbenches.runGaidenBadEnding(badKey, this.m.globals.hero, () =>
        runGaidenEnding(this.c, badKey, this.m.globals.hero),
      ))
    ) {
      palette.ending = 0;
      scr.clear(0);
      return true;
    }
    let m = 0;
    if (hi === 0x10) {
      bgm.playSong(0x14);
      m = ({ 0: 0x83f8, 8: 0x3f6, 9: 0x3f7, 0x0a: 0x3f5 } as Record<number, number>)[code & 0x0f] ?? 0;
    }
    palette.ending = 0;
    if (m) {
      const hero = this.m.heroPerson();
      const rt = this.rt;
      if (!(await ui.primitives.showStoryCard(
        () => ({
          picId: (m & 0x8000) ? null : 0x3d,
          text: toSimp(captureConsoleText(this.c, () =>
            message(m & 0x7fff, (rt.year & 0xff) + 1, rt.month & 0xff, rt.day & 0xff, hero.givenNameBytes, hero.familyNameBytes, hero.givenNameBytes, hero.familyNameBytes),
          )),
          title: "航海终结",
          buttonLabel: "返回标题",
        }),
        { forceWhenDom: true },
      ))) {
        if (m & 0x8000) {
          await win.open(0x12, 0x50, 0x2c, 0xd8, 1);
        } else {
          graph.draw(0x3d, 0xb8, 0x20);
          await win.open(0x12, 0xd8, 0x2c, 0xa8, 1);
        }
        message(m & 0x7fff, (rt.year & 0xff) + 1, rt.month & 0xff, rt.day & 0xff, hero.givenNameBytes, hero.familyNameBytes, hero.givenNameBytes, hero.familyNameBytes);
        await palette.fadeToTarget();                                     // 99e8
        await menu.waitPrompt();                                          // 147ab
        await palette.fadeBlack();                                        // 99f2
        await win.close();                                                // 796d
      }
    }
    scr.clear(0);
    return true;
  }

  // 1623a 主循环
  async mainLoop(): Promise<void> {
    const palette = this.c.palette!;
    const g = this.m.globals;
    for (;;) {
      // 16173
      if (this.abort()) Object.assign(this.rt, { year: g.year, month: g.month, day: g.day, time: g.time });
      if (palette.ending) break;
      this.portScene.seaYear();                                                       // 71ad
      this.rt.month = g.month;
      while (this.rt.month < 12 && !palette.ending) {
        const days = this.daysInMonth();
        this.portScene.seaMonth();                                                    // 71c6
        this.rt.day = !this.abort() && g.day >= days ? Math.max(0, days - 1) : g.day;
        while (!palette.ending && this.rt.day < days) {
          this.portScene.seaDay();                                                    // 71f0
          await this.day();
          if (palette.ending || this.abort() || this.rt.day + 1 >= days) break;
          this.rt.day++;
        }
        if (!palette.ending && !this.abort()) await this.monthly.monthEnd();          // 18ff5
        if (palette.ending || this.abort()) break;
        this.rt.day = g.day;
        if (this.rt.month + 1 >= 12) break;
        this.rt.month++;
      }
      if (!palette.ending && !this.abort()) {
        this.monthly.yearEnd();                                                       // 16126
        this.rt.month = g.month;
        this.rt.day = g.day;
      }
      if (palette.ending) break;
    }
  }
}
