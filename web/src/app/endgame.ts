// app/endgame.ts — MAIN.EXE 1764f (0fea:77af) 的结局分支: code 0..5 = 剧本结局 (剧本命令 F4), 0x0f = 爵位 9 (王宫 2ac50) (RE_NOTES 34.1 / 34.8)
// 流程：对话 0x2ea → 保存通关存档 → 淡黑 → 把结局参数装进 MainExit (game/main_exit.ts) 抛给主循环，由 ui/ending_player.ts 播放结局。
import { MessageId } from "../text/message_ids.ts";
import { Commands, type CommandsSceneHost } from "../scenes/commands.ts";
import { GameConst, OptionFlag } from "../model/flags.ts";
import { getUI } from "../ports/protocol.ts";
import { MainExit, type Uw2EndingPresentation } from "../game/main_exit.ts";

export type EndgameSceneHost = CommandsSceneHost;

// scene: 目前的 PortScene / SeaScene (存盘画面用它的 Commands)
export async function mainEnding(scene: EndgameSceneHost, code: number): Promise<never> {
  const c = scene.c;
  const { scr, palette, win } = c;
  if (!scr || !palette || !win || !c.state) {
    throw new Error("mainEnding: missing required context fields");
  }
  const m = c.state.model;
  const g = m.globals;
  // 1764f 共同开头: 9888 效果音放键, 99f2 淡黑 ([03ea] ≠ 0 时不动作), 07f7 清画面（原版接着 443c(0, 0) + DS:a3d0 设文字颜色，现代界面不需要）
  c.sfx?.off();
  await palette.fadeBlack();
  scr.clear();
  while (win.stack.length) await win.close();                       // 796d 直到 [0536] = 0
  const ui = getUI(c);
  ui.stage.clearStage();
  ui.stage.hideAllHuds();
  scr.clear();                                                     // 07f7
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
  // 原版 74f7 窗口 + 消息 0x2ea + 147ab 等待 → 现代故事卡
  await ui.primitives.showStoryCard(
    () => ({
      picId: null,
      text: c.messageString!(MessageId.SaveAfterEnding),
      title: "伟大航程的终点",
      buttonLabel: "保存通关存档",
    }),
    { forceWhenDom: true },
  );
  if (g.port !== GameConst.EMPTY_SLOT) g.lastPort = 0x82;
  g.options &= ~OptionFlag.ENDING_READY;
  if (code !== 0x0f) {
    g.options &= ~OptionFlag.SCENARIO;
  } else if ((g.options & OptionFlag.SCENARIO) && (g.commonChap === 0 || g.commonChap > 5)) {
    // story0 chapters 1..5 are independent guild jobs. Only retire the royal
    // audience (or an idle selector) once, when creating the coronation save.
    g.commonChap = 0;
    g.commonSec = 0;
  }
  await (scene.commands ??= new Commands(scene)).save(code === 0x0f ? 3 : 2);   // 16ee2 → 16cf0 (取消也照样继续)
  await palette.fadeBlack();                                        // 99f2
  // 175ca(code): 9712(0x14) 音乐淡出, 07f7 清画面, [03ea] = 0, 174b5 / 1743 (调色盘循环停止) / 168a 收尾
  c.bgm?.fadeOut?.();
  scr.clear();
  palette.ending = 0;
  // 本篇结局：code 0..5 = 六位主角的剧本结局，0x0f = 爵位 9
  const hero = m.heroPerson();
  const isRank9 = code === 0x0f;
  const ending: Uw2EndingPresentation = {
    hero: isRank9 ? g.hero : code,
    isRank9,
    nation: hero.face & 7,
    givenName: hero.givenName || undefined,
    familyName: hero.familyName || undefined,
  };
  throw new MainExit(code, ending, ending);
}
