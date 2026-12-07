// gamble.js — 赌博状态与洗牌桥接 (现代工作台逻辑见 ui/buildings/gamble.ts)
import { getUI } from "../ui/dos/legacy_presenter.ts";

export class Gamble {
  constructor(b) { this.b = b; }
  get c() { return this.b.c; }
  get ui() { return getUI(this.c); }
  get st() { return this.b.st; }
  get m() { return this.b.m; }
  get money() { return this.b.money; } set money(v) { this.b.money = v; }
  get rng() { return this.c.sys.rng; }
  get gold() { return this.money % 10000; }
  get bars() { return Math.trunc(this.money / 10000); }
  maxBet() { return this.money > 500 ? 500 : this.money; }

  async run() {
    const { message } = this.c;
    if (this.money === 0) { this.b.randomTalk(); message(0x3f2); await this.b.wait(); await this.b.closeTalk(); return; }
    return this.ui.workbenches.runGamble(this, async () => {});
  }
  // 2e0b6 洗牌: 0..51 以 random(52) 交换 0xd0 次, 取前 24 张
  shuffle() {
    const d = Array.from({ length: 0x34 }, (_, i) => i);
    for (let n = 0, si = 0; n < 0xd0; si = ++n % 0x34) { const di = this.rng.random(0x34); if (di !== si) [d[si], d[di]] = [d[di], d[si]]; }
    return d.slice(0, 0x18);
  }
}
