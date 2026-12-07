// bank.ts — 银行状态桥接 (现代工作台逻辑见 ui/buildings/bank.ts)
import type { GameContext } from "../core/context.ts";
import { encodeBankBalance, type BankStoreMode } from "../domain/economy.ts";
import type { GameState } from "../game/state.ts";
import type { WorldModel } from "../model/schema_views.ts";
import { getUI } from "../ui/dos/legacy_presenter.ts";
import type { IGameUI } from "../ui/dos/protocol.ts";
import type { Buildings } from "./buildings.ts";

export class Bank {
  b: Buildings;

  constructor(b: Buildings) { this.b = b; }
  get c(): GameContext { return this.b.c; }
  get ui(): IGameUI { return getUI(this.c); }
  get st(): GameState { return this.b.st; }
  get m(): WorldModel { return this.b.st.model; }
  get money(): number { return this.b.money; }
  set money(v: number) { this.b.money = v; }
  get bal(): number { return this.m.globals.bankBalance; }

  store(v: number, mode: BankStoreMode = "normal"): void {
    const g = this.m.globals;
    const enc = encodeBankBalance(v, mode);
    g.bankQuotient = enc.quotient;
    g.bankRem = enc.rem;
  }

  async run(): Promise<unknown> {
    return this.ui.workbenches.runBank(this, async () => {});
  }
}
