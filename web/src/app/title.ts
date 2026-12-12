// app/title.ts — 开机流程与标题菜单 (main)
// 与原版的差异: 依需求移除说明书密码确认；标题菜单没有「结束游戏」。
import type { GameContext } from "../ports/context.ts";
import { namedWorldFromSave, type SaveSlot } from "../save/format.ts";
import { SaveStore } from "../save/store.ts";
import { NewGame } from "../game/newgame.ts";
import { loadPortAssets } from "../scenes/port/util.ts";
import { GameConst, OptionFlag, Weather } from "../model/flags.ts";
import { completePendingStoryCrew } from "../model/story/crew.ts";
import { restoreOttoReconnaissance } from "../model/story/business.ts";
import type { ExtraTradeLogRecord } from "../model/world_helpers.ts";
import type { NamedWorldState } from "../model/named_state.ts";
import { activateCampaign } from "../game/campaign_switch.ts";
import { getUI, type IGameUI } from "../ports/protocol.ts";

export const SONG_TITLE = 3;

export class Title {
  ctx: GameContext;

  constructor(ctx: GameContext) {
    this.ctx = ctx;
  }

  get c(): GameContext { return this.ctx; }
  get ui(): IGameUI { return getUI(this.ctx); }

  // 前半: 初始化 (此时画面全黑, 淡入淡出不可见但仍占用时间)
  async init(): Promise<void> {
    const { scr, state } = this.c;
    const g = state!.model.globals;
    g.options = 0xff;                     // 环境设置全开
    scr!.clear();
    await this.ui.stage.initTitlePalette();
    // 鼠标初始位置在右下角 (0x27F, 0x18F)
    Object.assign(this.c.sys!.mouse, { x: 639, y: 399 });
  }

  // restart: 功能「结束游戏」后回到标题，以 DATA1 #15 重新加载初始状态
  async run(restart = false): Promise<number> {
    this.ui.stage.enterTitle();
    this.c.scr!.dirty = true;
    if (!restart) await this.init();
    await this.ui.stage.fadeTitleIn();
    this.c.bgm!.playSong(SONG_TITLE);
    if (restart) {
      this.clearSessionState();
      if (this.c.campaign === "gaiden") await activateCampaign(this.c, "uw2");
      else this.c.state.restoreCurrentState(this.c.initWorld);
    }
    this.c.saveStore ??= await SaveStore.open(this.c._uw2InitWorld.globals.hero);
    this.ui.stage.preloadTitleAssets(() => loadPortAssets(this.c));
    return await this.titleMenu();
  }

  // 标题菜单循环, 处理函数表
  async titleMenu(): Promise<number> {
    const handlers: Array<() => Promise<number>> = [
      () => this.cont(),
      () => this.newVoyage(),
      () => this.presets(),
      () => this.settings(),
    ];
    for (;;) {
      if (this.c._pendingLoadSlot !== undefined) {
        const pick = this.c._pendingLoadSlot;
        this.c._pendingLoadSlot = undefined;
        if (await this.loadSlot(pick)) {
          this.ui.stage.clearStage();
          return 1;
        }
      }
      const sel = await this.ui.workbenches.runTitleMenu();
      if (this.c._pendingLoadSlot !== undefined) {
        const pick = this.c._pendingLoadSlot;
        this.c._pendingLoadSlot = undefined;
        if (await this.loadSlot(pick)) {
          this.ui.stage.clearStage();
          return 1;
        }
        continue;
      }
      if (sel === 0xff) continue;
      const r = await handlers[sel]();
      if (r) {
        this.ui.stage.clearStage();
        return r;
      }
    }
  }

  async cont(): Promise<number> { return this.loadMenu(); }

  async newVoyage(): Promise<number> {
    return new NewGame(this.c, this.c.mapNodePositions ?? []).run();
  }

  async presets(): Promise<number> {
    const slot = await this.ui.workbenches.runPresetScenarios?.(this.c);
    if (!slot) return 0;
    return (await this.applySaveSlot(slot)) ? 1 : 0;
  }

  async settings(): Promise<number> {
    await this.ui.workbenches.runSettings?.(this.c);
    return 0;
  }

  async loadSlot(pick: number | "auto"): Promise<boolean> {
    let f: SaveStore;
    let snapshot: NamedWorldState | null;
    try {
      f = (this.c.saveStore ??= await SaveStore.open(this.c._uw2InitWorld.globals.hero));
      snapshot = f.loadNamed(pick);
    } catch (error) {
      console.error("读取存档失败", error);
      this.c.shell?.showToast?.("读取存档失败：" + (error instanceof Error ? error.message : String(error)));
      return false;
    }
    if (!snapshot) return false;
    await this.applySnapshot(snapshot, pick === "auto" ? f.loadAutoExtraTradeLogs() : f.loadSlotExtraTradeLogs(pick));
    return true;
  }

  async applySaveSlot(slot: SaveSlot): Promise<boolean> {
    try {
      const snapshot = namedWorldFromSave(slot.state);
      await this.applySnapshot(snapshot, slot.state.extraTradeLogs ?? []);
      return true;
    } catch (error) {
      console.error("载入预制剧本失败", error);
      this.c.shell?.showToast?.("载入预制剧本失败：" + (error instanceof Error ? error.message : String(error)));
      return false;
    }
  }

  private async applySnapshot(snapshot: NamedWorldState, extraTradeLogs?: ExtraTradeLogRecord[]): Promise<void> {
    const stage = this.c.ui?.stage;
    if (stage?.hasActiveTitleScreen?.()) await stage.fadeTitleScreenToBlack?.();
    if (this.c.campaign !== snapshot.campaign) {
      await activateCampaign(this.c, snapshot.campaign, { skipStateReset: true, heroId: snapshot.globals.hero });
    }
    this.c.state.restoreCurrentState(snapshot);
    this.finishLoad(extraTradeLogs);
    await this.afterLoad();
  }

  async loadMenu(): Promise<number> {
    if (this.c.shell?.saveModal) {
      const pick = await this.c.shell.saveModal.open("load");
      if (pick === null) return 0;
      return (await this.loadSlot(pick)) ? 1 : 0;
    }
    return 0;
  }

  // 同一窗口的读档和重新开局会复用 GameContext，临时状态不能跟随下一份世界。
  private clearSessionState(): void {
    this.c.aiVars = undefined;
    this.c.landRT = undefined;
    this.c.innWakeSlot = undefined;
    this.c.duelHealthBalance = undefined;
    this.c.events = null;
    this.c.seaScene?.resetDelegateRouteState(undefined);
  }

  private finishLoad(extraTradeLogs?: ExtraTradeLogRecord[]): void {
    this.clearSessionState();
    const st = this.c.state!, g = st.model.globals;
    if (Array.isArray(extraTradeLogs)) st.extraTradeLogs = extraTradeLogs;
    completePendingStoryCrew(st.model);
    let o = g.options;
    if (!(o & (OptionFlag.SCENARIO | OptionFlag.ENDING_READY))) {
      g.heroChap = GameConst.EMPTY_SLOT;
      g.heroSec = 0;
    } else if (o & OptionFlag.ENDING_READY) {
      o |= OptionFlag.SCENARIO;
    }
    // ENDING_READY stays off after the Duke ending, even in all subsequent saves.
    // A normal load must never throw away the common commission in those bytes.
    g.options = o;
    restoreOttoReconnaissance(st.model);
    // 日期拷贝到运行期变量
    this.c.rt = { year: g.year, month: g.month, day: g.day, time: g.time };
    // 风向表的季节
    this.c.windSeason = g.month >= 3 && g.month < 9 ? "summerWind" : "winterWind";
  }

  // 效果音放键; 暴风雨中再放暴风雨音效
  async afterLoad(): Promise<void> {
    const g = this.c.state!.model.globals;
    const sfx = this.c.sfx;
    sfx?.off();
    if ((g.weather & Weather.KIND_MASK) === 1) {
      sfx?.voice(0x0c5a);
      sfx?.note(0x30);
    }
  }
}
