// scenes/itemshop.ts — 道具店状态桥接 (现代工作台逻辑见 ui/buildings/itemshop.ts)
import type { GameContext } from "../ports/context.ts";
import type { GameState } from "../model/state.ts";
import type { WorldModel } from "../model/schema_views.ts";
import { getUI } from "../ports/protocol.ts";
import type { IGameUI } from "../ports/protocol.ts";
import type { Buildings } from "./buildings.ts";


export class ItemShop {
  b: Buildings;
  constructor(b: Buildings) { this.b = b; }

  get c(): GameContext { return this.b.c; }
  get ui(): IGameUI { return getUI(this.c); }
  get st(): GameState { return this.b.st; }
  get m(): WorldModel { return this.b.st.model; }

  get isNightMarket(): boolean {
    const time = this.c.rt!.time;
    return time >= 6 && time < 9;
  }
  get money(): number { return this.b.money; }
  set money(v: number) { this.b.money = v; }

  async run(): Promise<unknown> {
    return this.ui.workbenches.runItemShop?.(this);
  }

  // 本店商品
  shopItems(): number[] {
    const eco = this.m.portEconomy(this.b.port);
    const n = this.isNightMarket ? 4 : 3;
    const L: number[] = [];
    for (let i = 0; i < n; i++) {
      const v = eco.getShopItems(i);
      if (v !== null) L.push(v);
    }
    return L;
  }
}
