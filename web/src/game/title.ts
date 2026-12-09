// title.ts — 开机流程与标题菜单 (MAIN.EXE main 0FEA:6304, 160f1, 17546, 171a2, 170dc, 1706a, 16f68, 16b3f, 16a03, 17004, 175ca)
// 与原版的差异: 依需求移除说明书密码确认 (main 中的 2e09:7cec)。
import type { GameContext } from "../core/context.ts";
import { SaveFile } from "../save/savefile.ts";
import { NewGame, type NewGameData } from "./newgame.ts";
import { loadPortAssets } from "../scenes/port.ts";
import { GameConst, MenuId, OptionFlag } from "../model/flags.ts";
import { completePendingStoryCrew, recoverMissingGideon } from "../model/story_crew.ts";
import type { ExtraTradeLogRecord } from "../model/world_helpers.ts";
import { activateCampaign } from "../model/campaign.ts";
import { getUI } from "../ui/dos/legacy_presenter.ts";
import type { IGameUI } from "../ui/dos/protocol.ts";
import { captureConsoleText, decodeCleanCstr } from "../ui/text_util.ts";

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
    const { scr, palette, state } = this.c;
    const g = state!.model.globals;
    g.options = 0xff;                     // [0ca4] = FF: 环境设置全开
    scr!.clear(0);                        // 07f7
    await this.ui.stage.initTitlePalette(async () => {
      await palette!.fadeToTarget();      // 98f8 属性寄存器恒等 + 99e8
      await palette!.fadeBlack();         // 16063 之后 99f2
      await palette!.fadeToTarget();      // 17546 开头
    });
    // 1752c: 鼠标初始化 (4e47) + 4f44(0x27F, 0x18F): 把鼠标移到右下角 (驱动座标 y 再加 40 行)
    //   之后是/否框在鼠标位于 (27F,18F) 时改跟随文字光标 (0FEA:146d4), 所以这一步会影响确认框的位置
    this.c.sys!.setMousePos(0x27f, 0x18f);
    this.c.con!.f29 = 1;                  // [8a29] = 1
    this.c.bgm!.optionOff = this.c.sys?.timer?.virtual ? () => !(this.c.state!.model.globals.options & OptionFlag.BGM) : null;   // 9670 仅传统虚拟计时器模式依 [0ca4] bit2 决定播不播
  }

  // 171a2(1); restart = 171a2(0) (1757d: 功能「结束游戏」后回到标题: 不做 1752c, 以 DATA1 #15 重新加载初始状态代替 162fd)
  async run(restart = false): Promise<number> {
    this.ui.stage.enterTitle();
    this.c.scr!.dirty = true;
    this.c.scr!.setAtmosphere?.({ active: false });
    if (!restart) await this.init();
    await this.ui.stage.fadeTitleIn(() => this.c.palette!.fadeToTarget());
    this.c.bgm!.playSong(SONG_TITLE);
    if (restart) {
      if (this.c.campaign === "gaiden") await activateCampaign(this.c, "uw2");
      else this.c.state!.resetFromSnapshot(this.c.initState!);
    } else {
      this.c.palette!.invert = 0;
      this.c.barColors = [2, 1];          // 162fd: [c2d6] = 0, seg0:9376(2, 1) 百分比条颜色 DS:bafa / bafc
    }
    // 171f5: 期间 [03d8] = GRAPH2.DAT (是/否框也取自它; 与 GRAPH.DAT 第 0 张相同)
    this.c.graph!.useFile("GRAPH2.DAT");
    this.c.saveFile ??= await SaveFile.open(this.c.ASSETS, this.c.initState!, this.c.schema, this.c.codec);   // 170dc
    this.ui.stage.preloadTitleAssets(() => loadPortAssets(this.c));
    const r = await this.titleMenu();     // 1706a
    this.c.graph!.useFile("GRAPH.DAT");   // 160bc
    return r;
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
          this.ui.stage.enterClassicFramebuffer();
          return 1;
        }
      }
      const sel = await this.ui.workbenches.runTitleMenu(items, async () => 0xff);
      if (this.c._pendingLoadSlot !== undefined) {
        const pick = this.c._pendingLoadSlot;
        this.c._pendingLoadSlot = undefined;
        if (await this.loadSlot(pick)) {
          this.ui.stage.enterClassicFramebuffer();
          return 1;
        }
        continue;
      }
      if (sel === 0xff) continue;
      const r = await handlers[sel]();
      if (r) {
        this.ui.stage.enterClassicFramebuffer();
        return r;
      }
    }
  }

  async cont(): Promise<number> { return this.loadMenu(); }

  async newVoyage(): Promise<number> {
    return new NewGame(this.c, this.c.newgameData as NewGameData, this.c.mapNodes as Uint8Array).run();
  }

  async settings(): Promise<number> {
    await this.ui.workbenches.runSettings(this.c, async () => {});
    return 0;
  }

  // 17004 结束游戏
  async quit(items: Uint8Array[]): Promise<number> {
    const { win, con, menu, codec } = this.c;
    const yes = await this.ui.primitives.confirmDialog(
      () => `${decodeCleanCstr(codec, items[3])}\n${captureConsoleText(this.c, () => this.c.message!(0x3be))}`,
      async () => {
        await win!.open(0x18, 0x30, 0x20, 0x50, 1);
        con!.setCursor(0x1f, 0x40);
        con!.puts(items[3]);
        con!.setCursor(0x1a, 0x60);
        this.c.message!(0x3be);
        const r = await menu!.yesNo();
        await win!.close();
        return Boolean(r);
      },
    );
    if (!yes) return 0;
    this.ui.stage.enterClassicFramebuffer();
    await this.exitGame();
    return 0x80;
  }

  // 1764f(0x80) → 175ca: KOEI 标志画面, 等按键后淡出并结束程序
  async exitGame(): Promise<void> {
    const { scr, palette, graph, sys, menu } = this.c;
    this.c.bgm!.fadeOut();                                     // 9712(0x14)
    this.c.sfx?.off();                                         // 9888
    await palette!.fadeBlack();
    scr!.clear(0);                                             // 99f2, 07f7
    palette!.ending = 0;                                       // [03ea] = 0
    graph!.useFile("GRAPH.DAT");
    graph!.draw(0x3c, 0xd8, 0x50);                             // 5b5d
    graph!.draw8(0x3e, 0xa0, 0xc8);                            // 5a91
    await palette!.fadeToTarget();
    sys!.flush();
    await menu!.waitRelease();
    await menu!.waitPress();                                   // 131f9
    await palette!.fadeBlack();
    scr!.clear(0);
    sys!.mouseHide();
    this.c.halted = true;                                      // 原版此时回到 DOS
  }

  async loadSlot(pick: number | "auto"): Promise<boolean> {
    const f = (this.c.saveFile ??= await SaveFile.open(this.c.ASSETS, this.c.initState!, this.c.schema, this.c.codec));
    const bytes = pick === "auto" ? f.store?.loadAutoBytes() : f.slot(pick);
    if (!bytes) return false;
    const targetCampaign = f.slotCampaign?.(pick) ?? "uw2";
    if (this.c.campaign !== targetCampaign) {
      await activateCampaign(this.c, targetCampaign, { skipStateReset: true });
    }
    this.applyLoad(bytes, f.slotExtraTradeLogs?.(pick) ?? undefined, f.slotExtBytes?.(pick) ?? undefined);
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

  // 16c02..16c96
  applyLoad(slot: Uint8Array, extraTradeLogs: ExtraTradeLogRecord[] | undefined = undefined, extBytes: Uint8Array | undefined = undefined): void {
    const st = this.c.state!;
    const g = st.model.globals;
    this.c.buf0c8e = st.loadSaveBytes(slot);                      // 读入缓冲 [0c8e] 的 0x300 bytes
    if (extBytes) st.loadExtBytes?.(extBytes);
    if (Array.isArray(extraTradeLogs)) st.extraTradeLogs = extraTradeLogs;
    recoverMissingGideon(st.model);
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
    // 1681a → 1667a: 风向表的季节; seg0:5022 鼠标速度
    this.c.windOffset = g.month >= 3 && g.month < 9 ? 0 : 0x1c2;
    this.c.eventFile = `EVENT${g.hero + 1}.DAT`;                         // 1681a 结尾: [0a89] = '1' + 主角 (剧情插图档)
    {
      const r = (g.mouseSens + 2) * 2;
      this.c.sys!.mickeyRatio = [r, r];
    }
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
    if (this.c.sys?.timer?.virtual && !(g.options & OptionFlag.BGM)) this.c.bgm!.fadeOut();      // 仅传统虚拟计时器模式按存档开关停止
  }
}
