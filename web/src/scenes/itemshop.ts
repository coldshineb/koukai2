// itemshop.ts — 道具店状态桥接 (现代工作台逻辑见 ui/buildings/itemshop.ts)
import type { GameContext } from "../core/context.ts";
import type { GameState } from "../game/state.ts";
import { GameConst } from "../model/flags.ts";
import type { WorldModel } from "../model/schema_views.ts";
import { getUI } from "../ui/dos/legacy_presenter.ts";
import type { IGameUI } from "../ui/dos/protocol.ts";
import type { Buildings } from "./buildings.ts";

const isHex = (s: string): Uint8Array => {
  const b = Uint8Array.from((s.match(/../g) || []).map(h => parseInt(h, 16)));
  const o = new Uint8Array(b.length + 1);
  o.set(b);
  return o;
};

export class ItemShop {
  b: Buildings;
  F: Record<string, Uint8Array>;

  constructor(b: Buildings) {
    this.b = b;
    const fmt = (b.p.P.data.bld2 as { fmt: Record<string, string> }).fmt;
    this.F = Object.fromEntries(Object.entries(fmt).map(([k, v]) => [k, isHex(v)]));
  }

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
    return this.ui.workbenches.runItemShop(this, async () => {});
  }

  // 130f7 本店商品 → [0538]
  shopList(): number {
    const eco = this.m.portEconomy(this.b.port);
    const n = this.isNightMarket ? 4 : 3;
    const L: number[] = [];
    for (let i = 0; i < n; i++) {
      const v = eco.getShopItems(i);
      if (v !== GameConst.EMPTY_SLOT) L.push(v);
    }
    this.b.setPersons(L);
    return L.length;
  }

  // 0fea:32a6 = 13146 随身物 → [0538]
  invList(): number {
    const m = this.m;
    const L: number[] = [];
    for (let i = 0; i < GameConst.INV_SLOTS; i++) {
      const v = m.inventory(i);
      if (v !== GameConst.EMPTY_SLOT) L.push(v);
    }
    this.b.setPersons(L);
    return L.length;
  }
}
