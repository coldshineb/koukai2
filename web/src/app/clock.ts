import { DIRECTIONS, type ClimateCell, type CurrentCell, WeatherHazard, WeatherRisk } from "../data/bin_json.ts";
// app/clock.ts — 游戏主循环与时间推进
// 时间: 年 月 (0..11) 日 时刻 (0..71, 每格 20 分钟); 存盘内的起点
// 每个时刻: 风向/天候 → (港口: 调色盘 + 港口行动, 返回消耗的时刻) → 舰队 AI (每格处理一支舰队)
// 舰队 AI → game/fleetai.ts、月末 / 年末 → game/monthly.ts
// 海上部分（出海、海上时刻、海上移动、每日、天候、剧本）在 scenes/sea.ts
import type { GameClockRuntime, GameContext } from "../ports/context.ts";
import { Palette } from "./palette.ts";
import { loadPortAssets } from "../scenes/port/util.ts";
import { SeaScene } from "../scenes/sea.ts";
import { StorySession, ENV_HERO } from "../game/story/session.ts";
import { Title } from "./title.ts";
import { Monthly } from "../game/monthly.ts";
import { DAYS_IN_MONTH, DAY_TICKS } from "../game/calendar.ts";
import { withSaveBlocked } from "../game/save_guard.ts";
import { mainEnding } from "./endgame.ts";
import { runGaidenEnding } from "../game/gaiden_ending.ts";
import { completePendingStoryCrew } from "../model/story/crew.ts";
import type { FleetView, WorldModel } from "../model/schema_views.ts";
import { getPortEcoExtra } from "../model/world_helpers.ts";
import { getUI } from "../ports/protocol.ts";
import type { GameState } from "../model/state.ts";
import { warnOnce } from "../platform/warn_once.ts";
import { EndingCode, Weather, DailyFlag, PortRegion, SeaWind, GameConst } from "../model/flags.ts";

export class GameClock {
  c: GameContext;
  portScene!: SeaScene;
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

  // 测试时 ctx.noFleetAI (原版的 改成直接返回) 两边都略过
  async fleetDaily(k: number): Promise<void> {
    if (this.c.noFleetAI) return;
    const ai = this.portScene.ai;
    ai.v.curFleet = k;
    await ai.daily(this.m.fleet(k));
  }

  // 中止标志 (月/日/时刻 >= F0)
  abort(): boolean {
    const r = this.rt;
    return r.month >= GameConst.TIME_ABORT || r.day >= GameConst.TIME_ABORT || r.time >= GameConst.TIME_ABORT;
  }

  // 闰年: 原版只在 (1500+年) 同时被 4 与 100 整除且 %400==0 时才算闰年 (照搬)
  leap(): number {
    const y = this.rt.year + 1500;
    return y % 4 === 0 && y % 100 === 0 ? (y % 400 === 0 ? 1 : 0) : 0;
  }

  daysInMonth(): number {
    const d = DAYS_IN_MONTH[this.rt.month];
    return this.rt.month === 1 && this.leap() ? d + 1 : d;
  }

  // 舰队所在海域的风向 与海流; 各 30×15 格 (每格 = 3×3 个 24 单位)
  windAt(fl: FleetView): [ClimateCell, CurrentCell] {
    const row = Math.floor(fl.y / 72), col = Math.floor(fl.x / 72);
    const grid = this.c.portAssets?.wind;
    const wind = grid?.[this.c.windSeason ?? "summerWind"];
    const current = grid?.current;
    return [
      { direction: DIRECTIONS[wind?.direction[row]?.[col] ?? "N"], strength: wind?.strength[row]?.[col] ?? 0, risk: wind?.weatherRisk[row]?.[col] ?? WeatherRisk.None },
      { direction: DIRECTIONS[current?.direction[row]?.[col] ?? "N"], strength: current?.strength[row]?.[col] ?? 0, hazard: current?.hazardKind[row]?.[col] ?? WeatherHazard.None },
    ];
  }

  // 风向与天候
  async weather(): Promise<void> {
    const m = this.m;
    const g = m.globals;
    const rng = this.c.sys!.rng;
    const fl = m.fleet(m.heroPerson().fleet);
    const [w0, w2] = this.windAt(fl);
    let v: number;
    if (g.weather & Weather.KIND_MASK) {
      v = (g.portFlags & (SeaWind.STRENGTH_MASK | SeaWind.DIR_MASK)) | (w0.risk << 6);
    } else {
      const sum = rng.random(2) + w0.strength;
      const mn = sum > 7 ? 7 : sum;                                                   // 无号最小值
      const turn = rng.random(3);
      const a = rng.random(5);
      const direction = (w0.direction + (a >> 2) * (turn - 1) + 8) % 8;
      v = direction * 8 + mn;
    }
    g.portFlags = v;
    // 世界状态组合标志仍与剧本字段一致。
    m.globals.windCur = w2.strength | w2.direction << 3 | w2.hazard << 6;
    // 只做计算, 不改状态
    if (g.port === null) {
      const sea = this.portScene;
      if (g.weather & Weather.KIND_MASK) {
        this.c.palette!.selectTimePalette(this.rt.time, true, g.weather);
        this.c.palette!.fadeState = 1;
      }
      if (g.weather & Weather.KIND_MASK) await sea.weatherOngoing();
      if (!(g.weather & Weather.KIND_MASK)) await sea.weatherStart();
    } else {
      g.weather &= ~Weather.KIND_MASK;
    }
  }

  // 一个时刻 (港口)
  async slot(): Promise<void> {
    completePendingStoryCrew(this.m);
    const palette = this.c.palette!;
    const g = this.m.globals;
    switch (palette.fadeState) {
      case 0:
        if (!(g.weather & Weather.KIND_MASK)) palette.fadeState = palette.timeTransition(this.rt.time);
        break;
      case 1:
        palette.fadeState = g.port === null
          ? palette.fadeStepSync(palette.target)
          : await palette.fadeStepTarget();
        break;
      case 2:
        palette.fadeState = 0;
        await palette.fadeToTarget();
        break;
    }
    if (g.port === null) {                                            // 海上
      const sea = this.portScene;
      await sea.seaInput();
      if (this.abort() || palette.ending) return;
      // 手动靠港会在输入阶段切换地图。这一刻仍计时，不能再用港口地图推进海上舰队。
      if (g.port !== null) {
        this.rt.time++;
        return;
      }
      if (sea._pendingTeleportPort !== undefined) {
        const pid = sea._pendingTeleportPort;
        sea._pendingTeleportPort = undefined;
        g.port = pid;
        g.lastPort = null;
        await sea.enter();
        return;
      }
      sea.beginSeaStepSnapshot?.();
      await sea.fleetsMove();
      if (palette.ending) return;
      await sea.heroMove();
      sea.commitSeaStepSnapshot?.();
      this.rt.time = this.rt.time + 1;
      return;
    }
    palette.selectTimePalette(this.rt.time, false, g.weather);
    await palette.fadeToTarget();
    this.rt.time = this.rt.time + await this.portScene.action();
    if (this.abort()) return;
    if (this.portScene._pendingTeleportSea) {
      this.portScene._pendingTeleportSea = undefined;
      await this.portScene.enterSea({ fromPort: true });
      return;
    }
    if (g.port !== null) this.portScene.redraw();
    if (g.dailyFlags & DailyFlag.SLEPT_AT_INN) {
      this.rt.time = DAY_TICKS;
    } else {
      const name = this.rt.time < DAY_TICKS ? (["night", "dawn", "day", "dusk", "overcast"] as const)[Palette.timeSlot(this.rt.time)] : "night";
      palette.setTarget(palette.T[name]);
    }
    palette.fadeState = 1;
  }

  // 一天
  async day(): Promise<void> {
    const m = this.m;
    const g = m.globals;
    const palette = this.c.palette!;
    if (g.port === null && !this.c.noEvents) {
      const sc = (this.c.events ??= new StorySession(this.c));
      sc.scene = this.portScene;
      if (await sc.check(ENV_HERO, 0xa0, m.globals.daysAtSea)) {
        await sc.run(ENV_HERO);
        await palette.fadeToTarget();
      }
    }
    // 旧档可能正处于旅馆淡出。已经就寝时跳过剩余操作，直接结算当天。
    let t = g.dailyFlags & DailyFlag.SLEPT_AT_INN ? DAY_TICKS : g.time;
    while (!palette.ending) {
      this.rt.time = t;
      if (t >= DAY_TICKS) break;
      // 在输入阶段保存时，时刻还没前进，但本轮风向、风暴伤害等已生效。
      if (t % 12 === 0 && !(g.dailyFlags & DailyFlag.WEATHER_APPLIED)) {
        await withSaveBlocked(this.c, () => this.weather());
        if (palette.ending || this.abort()) return;
        g.dailyFlags |= DailyFlag.WEATHER_APPLIED;
      }
      await this.slot();
      if (this.abort()) return;
      if (this.rt.time !== t) g.dailyFlags &= ~DailyFlag.WEATHER_APPLIED;
      for (; t < this.rt.time; t++) if (t < DAY_TICKS - 2) await this.fleetDaily(t);
      if (!palette.ending && g.port === null) {
        await this.portScene.seaTick();
        if (this.abort() || palette.ending) return;
        await this.portScene.discover();
      }
    }
    if (palette.ending) return;
    await this.dayEnd();
    for (t = 0; t < g.time; t++) if (t < DAY_TICKS - 2) await this.fleetDaily(t);
  }

  // 一天结束
  async dayEnd(): Promise<void> {
    const m = this.m;
    const g = m.globals;
    g.time = g.dailyFlags & DailyFlag.SLEPT_AT_INN ? (this.c.innWakeSlot ?? 24) : 0;
    this.c.innWakeSlot = undefined;
    g.weather &= ~Weather.PROTECTED;
    g.dailyFlags = 0;
    if (g.port === null) {
      g.daysAtSea++;
      await this.portScene.seaDaily();
    }
    this.portsDaily();
    for (let i = 0; i < 30; i++) {                                                    // 酒吧女郎
      const bm = m.barmaid(i);
      const v = bm.questDays;
      if (v !== null && v !== 0) bm.questDays = v - 1;
    }
    if (g.stormCooldown) g.stormCooldown--;
    this.portScene.seaPanel();                                                        // (在港时不做任何事)
  }

  // 各港每日: 支持度 >= 75 的国家取得该港; 所属国支持度 < 75 时变成无所属 (6)
  //   bit3 (待开发) 的港在商业价值 >= 150 时清除 bit3 并使 10 项物价各增加 min(random(5)+10, 100-值); [港+23] 倒数
  portsDaily(): void {
    const m = this.m;
    const rng = this.c.sys!.rng;
    for (let p = 0; p < 100; p++) {
      const port = m.port(p);
      const eco = m.portEconomy(p);
      for (let i = 0; i < 6; i++) {
        const nat = port.region & PortRegion.OWNER_MASK;
        if (eco.getInfluence(i) >= 75) {
          if (nat !== i) {
            port.region = (port.region & ~PortRegion.OWNER_MASK) | i;
            if (eco.commerce < 150 && p > 41) port.region |= PortRegion.IMPORTANT;
          }
        } else if (nat === i) {
          port.region = (port.region & ~(PortRegion.OWNER_MASK | PortRegion.IMPORTANT)) | 6;
        }
      }
      if ((port.region & PortRegion.IMPORTANT) && eco.commerce >= 150) {
        port.region &= ~PortRegion.IMPORTANT;
        for (let k = 0; k < 10; k++) {
          const v = eco.getPrices(k);
          eco.setPrices(k, v + Math.min(rng.random(5) + 10, 100 - v));
        }
      }
      const c = getPortEcoExtra(eco).buildDays;
      if (c !== null) eco.data.buildDays = c - Math.min(1, c);
    }
  }

  // 后半 + 主循环
  async run(): Promise<void> {
    this.c.clock = this;
    const palette = this.c.palette!;
    const g = this.m.globals;
    this.c.portAssets ??= (await (this.c.portAssetsPromise ?? loadPortAssets(this.c))) ?? (await loadPortAssets(this.c));
    this.portScene = new SeaScene(this.c, this.c.portAssets);
    this.portScene.clock = this;
    this.c.seaScene = this.portScene;
    const ui = getUI(this.c);
    for (;;) {
      const fromTitle = ui.stage.hasActiveTitleScreen();
      if (g.port !== null) await this.portScene.enter({ immediate: fromTitle });   // 进港
      else await this.portScene.enterSea({ immediate: fromTitle });                                //        出海
      if (fromTitle) {
        palette.cur.set(palette.target);
        palette.writeDAC();
        // 先在底画布绘制出完整的港口/海域与首帧 HUD，再平滑淡出主标题遮罩
        await ui.stage.fadeOutTitleScreen();
      } else {
        await palette.fadeToTarget();
      }
      await this.mainLoop();
      if (this.c.pendingGameLoad) {
        const saved = this.c.pendingGameLoad;
        this.c.pendingGameLoad = undefined;
        palette.ending = 0;
        palette.fadeState = 0;
        await palette.fadeBlack();
        this.c.events = null;
        this.c.storyFallbackArtUrl = null;
        this.c.storyFallbackSpeaker = null;
        this.c.duelHealthBalance = undefined;
        this.mon = null;
        ui.primitives.setDialog(null);
        this.c.shell?.clearNotices?.();
        await new Title(this.c).applySnapshot(saved.snapshot, saved.extraTradeLogs);
        this.portScene = new SeaScene(this.c, this.c.portAssets);
        this.portScene.clock = this;
        this.c.seaScene = this.portScene;
        continue;
      }
      // 隐藏光标、淡出 (此时 因 不动作) → 结束处理 → 回到标题
      await palette.fadeBlack();
      if (!await this.ending(palette.ending)) return;
      // 标题 (重新加载初始状态) → 进港
      const r = await new Title(this.c).run(true);
      if (r !== 1) return;
      this.portScene = new SeaScene(this.c, this.c.portAssets);
      this.portScene.clock = this;
      this.c.seaScene = this.portScene;
    }
  }

  // 结束处理
  async ending(code: number): Promise<boolean> {
    const scr = this.c.scr!;
    const palette = this.c.palette!;
    const bgm = this.c.bgm!;
    const hi = code & EndingCode.CATEGORY_MASK;
    if (hi === 0) await mainEnding(this.portScene, code);
    if (code !== EndingCode.QUIT_TO_TITLE && hi !== EndingCode.BAD_CATEGORY) {
      warnOnce("未知的结束代码 0x" + code.toString(16));
      return false;
    }
    this.c.sfx?.off();
    await palette.fadeBlack();
    const ui = getUI(this.c);
    ui.stage.clearStage();
    ui.stage.hideAllHuds();
    scr.clear();
    const badKey = ({ 0: "journal", 8: "storm", 9: "noCrew", 10: "defeat" } as const)[code & EndingCode.BAD_DETAIL_MASK] ?? "defeat";
    if (
      hi === EndingCode.BAD_CATEGORY &&
      this.m.isGaiden &&
      (await ui.workbenches.runGaidenBadEnding(badKey, this.m.globals.hero, () =>
        runGaidenEnding(this.c, badKey, this.m.globals.hero),
      ))
    ) {
      palette.ending = 0;
      scr.clear();
      return true;
    }
    let m = 0;
    if (hi === EndingCode.BAD_CATEGORY) {
      bgm.playSong(0x14);
      m = ({ 0: 0x83f8, 8: 0x3f6, 9: 0x3f7, 10: 0x3f5 } as Record<number, number>)[code & EndingCode.BAD_DETAIL_MASK] ?? 0;
    }
    palette.ending = 0;
    if (m) {
      const hero = this.m.heroPerson();
      const rt = this.rt;
      // 原版 窗口（有图时先画 GRAPH 0x3d）+ 消息 + 等待 → 现代故事卡
      await ui.primitives.showStoryCard(
        () => ({
          picId: (m & 0x8000) ? null : 0x3d,
          text: this.c.messageString!(m & 0x7fff, rt.year + 1, rt.month, rt.day, hero.givenName, hero.familyName, hero.givenName, hero.familyName),
          title: "航海终结",
          buttonLabel: "返回标题",
        }),
        { forceWhenDom: true },
      );
    }
    scr.clear();
    return true;
  }

  // 主循环
  async mainLoop(): Promise<void> {
    const palette = this.c.palette!;
    const g = this.m.globals;
    for (;;) {
      if (this.abort()) Object.assign(this.rt, { year: g.year, month: g.month, day: g.day, time: g.time });
      if (palette.ending) break;
      this.rt.month = g.month;
      while (this.rt.month < 12 && !palette.ending) {
        const days = this.daysInMonth();
        this.portScene.seaMonth();
        this.rt.day = !this.abort() && g.day >= days ? Math.max(0, days - 1) : g.day;
        while (!palette.ending && this.rt.day < days) {
          await this.day();
          if (palette.ending || this.abort() || this.rt.day + 1 >= days) break;
          this.rt.day++;
        }
        if (!palette.ending && !this.abort()) await this.monthly.monthEnd();
        if (palette.ending || this.abort()) break;
        this.rt.day = g.day;
        if (this.rt.month + 1 >= 12) break;
        this.rt.month++;
      }
      if (!palette.ending && !this.abort()) {
        this.monthly.yearEnd();
        this.rt.month = g.month;
        this.rt.day = g.day;
      }
      if (palette.ending) break;
    }
  }
}
