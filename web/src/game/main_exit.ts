// game/main_exit.ts — 「结束游戏 / 结局」的退出信号：场景永远拋出它，由最外层的主循环接住并播放结局。
// （MAIN.EXE 1764f 的结局分支参数：code 0..5 = 剧本结局，0x0f = 爵位 9；另带结局演出用的结构化数据）

export type MainExitParams =
  | { campaign: "gaiden"; hero: number; code: number | "duelDefeat" }
  | Uw2EndingPresentation;

export interface Uw2EndingPresentation {
  hero: number;
  isRank9: boolean;
  nation: number;
  givenName?: string;
  familyName?: string;
}

export class MainExit extends Error {
  code: number;
  params: MainExitParams;

  constructor(code: number, params: MainExitParams, readonly uw2Ending?: Uw2EndingPresentation) {
    super("main exit " + code);
    Object.defineProperty(this, "name", { value: "MainExit" });
    this.code = code;
    this.params = params;
  }
}
