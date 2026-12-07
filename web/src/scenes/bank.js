// bank.js — 银行状态桥接 (现代工作台逻辑见 ui/buildings/bank.ts)
import { encodeBankBalance } from "../domain/economy.ts";
import { getUI } from "../ui/dos/legacy_presenter.ts";

export class Bank {
  constructor(b) { this.b = b; }
  get c() { return this.b.c; }
  get ui() { return getUI(this.c); }
  get st() { return this.b.st; }
  get m() { return this.b.st.model; }
  get money() { return this.b.money; } set money(v) { this.b.money = v; }
  get bal() { return this.m.globals.bankBalance; }
  store(v, mode = "normal") {
    const g = this.m.globals, enc = encodeBankBalance(v, mode);
    g.bankQuotient = enc.quotient;
    g.bankRem = enc.rem;
  }
  async run() {
    return this.ui.workbenches.runBank(this, async () => {});
  }
}
