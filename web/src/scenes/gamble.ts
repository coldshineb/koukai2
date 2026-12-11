import { MessageId } from "../text/message_ids.ts";
// scenes/gamble.ts — 赌博状态与洗牌桥接 (现代工作台逻辑见 ui/buildings/gamble.ts)
import type { GameContext } from "../ports/context.ts";
import type { Rng } from "../platform/sys.ts";
import type { GameState } from "../model/state.ts";
import type { WorldModel } from "../model/schema_views.ts";
import { getUI } from "../ports/protocol.ts";
import type { IGameUI } from "../ports/protocol.ts";
import type { Buildings } from "./buildings.ts";

export class Gamble {
  b: Buildings;

  constructor(b: Buildings) { this.b = b; }
  get c(): GameContext { return this.b.c; }
  get ui(): IGameUI { return getUI(this.c); }
  get st(): GameState { return this.b.st; }
  get m(): WorldModel { return this.b.m; }
  get money(): number { return this.b.money; }
  set money(v: number) { this.b.money = v; }
  get rng(): Rng { return this.c.sys.rng; }
  get gold(): number { return this.money % 10000; }
  get bars(): number { return Math.trunc(this.money / 10000); }
  maxBet(): number { return this.money > 500 ? 500 : this.money; }

  async run(): Promise<unknown> {
    const { message } = this.c;
    if (this.money === 0) {
      this.b.randomTalk();
      message!(MessageId.GamblingInsufficientFunds);
      await this.b.wait();
      await this.b.closeTalk();
      return;
    }
    return this.ui.workbenches.runGamble?.(this);
  }

  // 2e0b6 洗牌: 0..51 以 random(52) 交换 0xd0 次, 取前 24 张
  shuffle(): number[] {
    const d = Array.from({ length: 0x34 }, (_, i) => i);
    for (let n = 0, si = 0; n < 0xd0; si = ++n % 0x34) {
      const di = this.rng.random(0x34);
      if (di !== si) [d[si], d[di]] = [d[di], d[si]];
    }
    return d.slice(0, 0x18);
  }
}
