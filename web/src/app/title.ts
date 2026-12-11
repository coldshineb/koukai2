import { MessageId } from "../text/message_ids.ts";
// app/title.ts — 开机流程与标题菜单 (MAIN.EXE main 0FEA:6304, 160f1, 17546, 171a2, 170dc, 1706a, 16f68, 16b3f, 16a03, 17004, 175ca)
// 与原版的差异: 依需求移除说明书密码确认 (main 中的 2e09:7cec)。
import type { GameContext } from "../ports/context.ts";
import { SaveStore } from "../save/store.ts";
import { NewGame } from "../game/newgame.ts";
import { loadPortAssets } from "../scenes/port.ts";
import { GameConst, MenuId, OptionFlag } from "../model/flags.ts";
import { completePendingStoryCrew } from "../model/story/crew.ts";
import type { ExtraTradeLogRecord } from "../model/world_helpers.ts";
import type { NamedWorldState } from "../model/named_state.ts";
import { activateCampaign } from "../game/campaign_switch.ts";
import { getUI } from "../ports/protocol.ts";
import type { IGameUI } from "../ports/protocol.ts";
import { cleanText } from "../text/text_util.ts";

export const SONG_TITLE = 3;                                                  // 171a2: 9670(3)

export class Title {
  ctx: GameContext;

  constructor(ctx: GameContext) {
    this.ctx = ctx;
  }

  get c(): GameContext { return this.ctx; }
  get ui(): IGameUI { return getUI(this.ctx); }

  // 160f1 + 17546 前半: 初始化 (此时画面全黑, 淡入淡出不可见但仍占用时间)
  async init(): Promise<void> {
    const { scr, state } = this.c;
    const g = state!.model.globals;
    g.options = 0xff;                     // [0ca4] = FF: 环境设置全开
    scr!.clear();                        // 07f7
    await this.ui.stage.initTitlePalette();
    // 1752c: 鼠标初始位置在右下角 (0x27F, 0x18F)
    Object.assign(this.c.sys!.mouse, { x: 0x27f, y: 0x18f });
  }

  // 171a2(1); restart = 171a2(0) (1757d: 功能「结束游戏」后回到标题: 不做 1752c, 以 DATA1 #15 重新加载初始状态代替 162fd)
  async run(restart = false): Promise<number> {
    this.ui.stage.enterTitle();
    this.c.scr!.dirty = true;
    if (!restart) await this.init();
    await this.ui.stage.fadeTitleIn();
    this.c.bgm!.playSong(SONG_TITLE);
    if (restart) {
      if (this.c.campaign === "gaiden") await activateCampaign(this.c, "uw2");
      else this.c.state.restoreCurrentState(this.c.initWorld);
    }
    this.c.saveStore ??= await SaveStore.open(this.c._uw2InitWorld.globals.hero);   // 170dc
    this.ui.stage.preloadTitleAssets(() => loadPortAssets(this.c));
    return await this.titleMenu();        // 1706a
  }

  // 1706a: 标题菜单循环, 处理函数表 DS:a3a2
  async titleMenu(): Promise<number> {
    const items = this.c.menuItems!(MenuId.TITLE);
    const handlers: Array<() => Promise<number>> = [
      () => this.cont(),
      () => this.newVoyage(),
      () => this.settings(),
      () => this.quit(items),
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
      const sel = await this.ui.workbenches.runTitleMenu(items);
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

  async settings(): Promise<number> {
    await this.ui.workbenches.runSettings?.(this.c);
    return 0;
  }

  // 17004 结束游戏
  async quit(items: string[]): Promise<number> {
    const yes = await this.ui.primitives.confirmDialog(
      () => `${cleanText(items[3])}\n${this.c.messageString!(MessageId.GameOver)}`,
    );
    if (!yes) return 0;
    this.ui.stage.clearStage();
    await this.exitGame();
    return 0x80;
  }

  // 1764f(0x80) → 175ca: KOEI 标志画面, 等按键后结束程序
  async exitGame(): Promise<void> {
    const { scr, palette, sys, menu } = this.c;
    this.c.bgm!.fadeOut();                                     // 9712(0x14)
    this.c.sfx?.off();                                         // 9888
    await palette!.fadeBlack();
    scr!.clear();
    palette!.ending = 0;                                       // [03ea] = 0
    const hideLogo = this.ui.stage.showExitLogo();
    sys!.flush();
    await menu!.waitRelease();
    await menu!.waitPress();                                   // 131f9
    hideLogo();
    this.c.halted = true;                                      // 原版此时回到 DOS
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
    if (this.c.campaign !== snapshot.campaign) {
      await activateCampaign(this.c, snapshot.campaign, { skipStateReset: true, heroId: snapshot.globals.hero });
    }
    this.c.state.restoreCurrentState(snapshot);
    this.finishLoad(pick === "auto" ? f.loadAutoExtraTradeLogs() : f.loadSlotExtraTradeLogs(pick));
    await this.afterLoad();
    return true;
  }

  async loadMenu(): Promise<number> {
    if (this.c.shell?.saveModal) {
      const pick = await this.c.shell.saveModal.open("load");
      if (pick === null) return 0;
      return (await this.loadSlot(pick)) ? 1 : 0;
    }
    return 0;
  }

  private finishLoad(extraTradeLogs?: ExtraTradeLogRecord[]): void {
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
    // 1681a: 日期拷贝到运行期变量 [0532..0535]
    this.c.rt = { year: g.year, month: g.month, day: g.day, time: g.time };
    // 1681a → 1667a: 风向表的季节
    this.c.windSeason = g.month >= 3 && g.month < 9 ? "summerWind" : "winterWind";
  }

  // 16c99..16cd9: 9888 效果音放键; 暴风雨中 → 9768(DS:0c5a) + 9804(0x30)
  async afterLoad(): Promise<void> {
    const g = this.c.state!.model.globals;
    const sfx = this.c.sfx;
    sfx?.off();
    if ((g.weather & 15) === 1) {
      sfx?.voice(0x0c5a);
      sfx?.note(0x30);
    }
  }
}
