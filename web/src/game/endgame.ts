// endgame.ts — MAIN.EXE 1764f (0fea:77af) 的结局分支: code 0..5 = 剧本结局 (剧本命令 F4), 0x0f = 爵位 9 (王宫 2ac50) (RE_NOTES 34.1 / 34.8)
// 原版: 对话窗口 0x2ea → 保存进度 (16ee2 → 16cf0) → 淡黑 → 175ca 收尾 → INT 65h 把 主角名字符串、国籍 ×2、核对值 交给 KOUKAI2.COM → 结束码 1
//   → KOUKAI2.COM 运行 END.EXE (game/ending.ts)。MainExit 保留原版参数，并另带高清结局使用的结构化数据。
import { isPureUtf8FrameBytes } from "../core/utf8_cstr.ts";
import { Commands, type CommandsSceneHost } from "../scenes/commands.ts";
import { GameConst, OptionFlag } from "../model/flags.ts";
import { getUI } from "../ui/dos/legacy_presenter.ts";
import { captureConsoleText, decodeCleanCstr, toSimp } from "../ui/text_util.ts";

export type MainExitParams =
  | { campaign: "gaiden"; hero: number; code: number | "duelDefeat" }
  | { v3: number; v4: number; v5: number; name: Uint8Array };

export interface Uw2EndingPresentation {
  hero: number;
  isRank9: boolean;
  nation: number;
  givenName?: string;
  familyName?: string;
}

export class MainExit extends Error {
  mainExit: true;
  code: number;
  params: MainExitParams;

  constructor(code: number, params: MainExitParams, readonly uw2Ending?: Uw2EndingPresentation) {
    super("main exit " + code);
    Object.defineProperty(this, "name", { value: "MainExit" });
    this.mainExit = true;
    this.code = code;
    this.params = params;
  }
}

export type EndgameSceneHost = CommandsSceneHost;

// scene: 目前的 PortScene / SeaScene (存盘画面用它的 Commands)
export async function mainEnding(scene: EndgameSceneHost, code: number): Promise<never> {
  const c = scene.c;
  const { scr, con, palette, win, message, menu } = c;
  if (!scr || !con || !palette || !win || !message || !menu || !c.state) {
    throw new Error("mainEnding: missing required context fields");
  }
  const m = c.state.model;
  const g = m.globals;
  // 1764f 共同开头: 9888 效果音放键, 99f2 淡黑 ([03ea] ≠ 0 时不动作), 07f7 清画面, 443c(0, 0), DS:a3d0 (ESC C7 ESC B0)
  c.sfx?.off();
  await palette.fadeBlack();
  scr.clear(0);
  con.setCursor(0, 0);
  con.puts(Uint8Array.of(0x1b, 0x43, 0x37, 0x1b, 0x42, 0x30, 0));
  while (win.stack.length) await win.close();                       // 796d 直到 [0536] = 0
  const ui = getUI(c);
  ui.stage.enterClassicFramebuffer();
  ui.stage.hideAllHuds();
  scr.clear(0);                                                     // 07f7
  const isGaiden = c.state?.campaign === "gaiden";
  if (isGaiden) {
    // 原版 koukaigd.exe 0x404343..0x404358: 外传通关结局 (code 1/2) 与战败结局 (code 27) 均不弹「保存通关存档」弹窗，清屏后直接进入结局演出
    c.bgm?.fadeOut?.();
    scr.clear(0);
    palette.ending = 0;
    palette.stopCycle?.();
    throw new MainExit(code, {
      campaign: "gaiden",
      hero: g.hero,
      code: code === 27 ? "duelDefeat" : code,
    });
  }
  if (!(await ui.primitives.showStoryCard(
    () => ({
      picId: null,
      text: toSimp(captureConsoleText(c, () => message(0x2ea))),
      title: "伟大航程的终点",
      buttonLabel: "保存通关存档",
    }),
    { forceWhenDom: true },
  ))) {
    await palette.fadeToTarget();                                   // 99e8
    await win.open(0x17, 0x78, 0x22, 0x78, 1);                      // 74f7(0x17, 0x78, 0x22, 0x78, 1)
    message(0x2ea);
    await menu.waitPrompt();                                        // 147ab
    await win.close();                                              // 796d
  }
  if (g.port !== GameConst.EMPTY_SLOT) g.lastPort = 0x82;
  g.options &= ~OptionFlag.ENDING_READY;
  if (code !== 0x0f) {
    g.options &= ~OptionFlag.SCENARIO;
  } else if ((g.options & OptionFlag.SCENARIO) && (g.commonChap === 0 || g.commonChap > 5)) {
    // SNR0 chapters 1..5 are independent guild jobs. Only retire the royal
    // audience (or an idle selector) once, when creating the coronation save.
    g.commonChap = 0;
    g.commonSec = 0;
  }
  await (scene.commands ??= new Commands(scene)).save(code === 0x0f ? 3 : 2);   // 16ee2 → 16cf0 (取消也照样继续)
  await palette.fadeBlack();                                        // 99f2
  // 175ca(code): 9712(0x14) 音乐淡出, 07f7 清画面, [03ea] = 0, 174b5 / 1743 (调色盘循环停止) / 168a 收尾
  c.bgm?.fadeOut?.();
  scr.clear(0);
  palette.ending = 0;
  palette.stopCycle?.();
  // DS:bb14 = 主角名 + DS:a3d7 (" ") + 姓; KOUKAI2.COM (AH=01) 拷贝 0x15 bytes
  const hero = m.heroPerson();
  const z = (bytes: Uint8Array): Uint8Array => {
    const end = bytes.indexOf(0);
    return end < 0 ? bytes : bytes.subarray(0, end);
  };   // 4d1a / 4d31 strcpy / strcat
  const givenBytes = z(hero.givenNameBytes), familyBytes = z(hero.familyNameBytes);
  const s = [...givenBytes, 0x20, ...familyBytes, 0];
  const name = new Uint8Array(0x15);
  name.set(s.slice(0, 0x15));
  const isRank9 = code === 0x0f;
  const cd = isRank9 ? 0x100 | g.hero : code;
  const nation = isRank9 ? hero.face & 0x0f : 0;
  const chk = (((cd << 7) | nation) ^ 0x1565) & 0xffff;
  // 高清版不依赖固定国籍的旧校验表，也不需要将两个名字塞入同一个定长缓冲区。
  const decodeName = (bytes: Uint8Array): string | undefined => (
    isPureUtf8FrameBytes(bytes) ? c.codec?.decode(bytes) : decodeCleanCstr(c.codec, bytes)
  ) || undefined;
  const uw2Ending = isRank9 || (code >= 0 && code < 6) ? {
    hero: isRank9 ? g.hero : code,
    isRank9,
    nation: hero.face & 7,
    givenName: decodeName(givenBytes),
    familyName: decodeName(familyBytes),
  } : undefined;
  throw new MainExit(code, { v3: nation, v4: nation, v5: chk, name }, uw2Ending);  // 保留 INT 65h AH=1 / 3 / 4 / 5
}
