// app/endgame.ts — 的结局分支: code 0..5 = 剧本结局 (剧本命令 F4), 0x0f = 爵位 9 (王宫)
// 流程：对话 0x2ea → 保存通关存档 → 淡黑 → 把结局参数装进 MainExit (game/main_exit.ts) 抛给主循环，由 ui/ending_player.ts 播放结局。
import { MessageId } from "../text/message_ids.ts";
import { Commands } from "../scenes/commands.ts";
import type { CommandsSceneHost } from "../scenes/commands/types.ts";
import { EndingCode, OptionFlag, PersonFace } from "../model/flags.ts";
import { getUI } from "../ports/protocol.ts";
import { MainExit, type Uw2EndingPresentation } from "../game/main_exit.ts";
import { WorldConst } from "../model/world_helpers.ts";

export type EndgameSceneHost = CommandsSceneHost;

// scene: 目前的 PortScene / SeaScene (存盘画面用它的 Commands)
export async function mainEnding(scene: EndgameSceneHost, code: number): Promise<never> {
  const c = scene.c;
  const { scr, palette } = c;
  if (!scr || !palette || !c.state) {
    throw new Error("mainEnding: missing required context fields");
  }
  const m = c.state.model;
  const g = m.globals;
  // 共同开头: 效果音放键, 淡黑, 清画面（原版接着设文字颜色，现代界面不需要）
  c.sfx?.off();
  await palette.fadeBlack();
  scr.clear();
  const ui = getUI(c);
  ui.primitives.endTalk();                                         // 关掉剩下的对话
  ui.stage.clearStage();
  ui.stage.hideAllHuds();
  scr.clear();
  const isGaiden = c.state?.campaign === "gaiden";
  if (isGaiden) {
    // 原版 koukaigd.exe 0x404343..0x404358: 外传通关结局 (code 1/2) 与战败结局 (code 27) 均不弹「保存通关存档」弹窗，清屏后直接进入结局演出
    c.bgm?.fadeOut?.();
    scr.clear();
    palette.ending = 0;
    throw new MainExit(code, {
      campaign: "gaiden",
      hero: g.hero,
      code: code === 27 ? "duelDefeat" : code,
    });
  }
  // 原版 窗口 + 消息 0x2ea + 等待 → 现代故事卡
  await ui.primitives.showStoryCard(
    () => ({
      picId: null,
      text: c.messageString!(MessageId.SaveAfterEnding),
      title: "伟大航程的终点",
      buttonLabel: "保存通关存档",
    }),
    { forceWhenDom: true },
  );
  if (g.port !== null) g.lastPort = WorldConst.TOTAL_PORTS;
  g.options &= ~OptionFlag.ENDING_READY;
  if (code !== EndingCode.RANK9) {
    g.options &= ~OptionFlag.SCENARIO;
  } else if ((g.options & OptionFlag.SCENARIO) && (g.commonChap === 0 || g.commonChap > 5)) {
    // story0 chapters 1..5 are independent guild jobs. Only retire the royal
    // audience (or an idle selector) once, when creating the coronation save.
    g.commonChap = 0;
    g.commonSec = 0;
  }
  await (scene.commands ??= new Commands(scene)).save(code === EndingCode.RANK9 ? 3 : 2);   // (取消也照样继续)
  await palette.fadeBlack();
  // 音乐淡出, 清画面, 调色盘循环停止, 收尾
  c.bgm?.fadeOut?.();
  scr.clear();
  palette.ending = 0;
  // 本篇结局：code 0..5 = 六位主角的剧本结局，0x0f = 爵位 9
  const hero = m.heroPerson();
  const isRank9 = code === EndingCode.RANK9;
  const ending: Uw2EndingPresentation = {
    hero: isRank9 ? g.hero : code,
    isRank9,
    nation: hero.face & PersonFace.NATION_MASK,
    givenName: hero.givenName || undefined,
    familyName: hero.familyName || undefined,
  };
  throw new MainExit(code, ending, ending);
}
