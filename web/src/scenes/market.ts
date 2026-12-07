// market.ts — 交易所状态与价格桥接 (现代工作台逻辑见 ui/buildings/market.ts)
import type { GameClockRuntime, GameContext } from "../core/context.ts";
import { domS16, goodsCategory, hasTradeLicense, calcBuyPrice, calcSellPrice } from "../domain/economy.ts";
import type { GameState } from "../game/state.ts";
import { GameConst } from "../model/flags.ts";
import type { PortEconomyView, PortView, RegionPriceView, WorldModel } from "../model/schema_views.ts";
import { appendTradeLog, heroShipSlot } from "../model/world_helpers.ts";
import { getUI } from "../ui/dos/legacy_presenter.ts";
import type { IGameUI } from "../ui/dos/protocol.ts";
import type { PrintfArg } from "../ui/dos/printf.ts";
import type { Buildings } from "./buildings.ts";

const mHex = (s: string): Uint8Array => {
  const b = Uint8Array.from((s.match(/../g) || []).map(h => parseInt(h, 16)));
  const o = new Uint8Array(b.length + 1);
  o.set(b);
  return o;
};
const mS16 = domS16;

// 0fea:e3e5 = 1e285 → 1e1ff 交易记录: 缓冲 [0c8e] 48 笔 × 16 bytes (DS.TRADE_LOGS); 满了就整体前移、写在最后一笔
export function marketTradeLog(st: GameState, rt: GameClockRuntime, kind: number, g: number, price: number, amount: number, a6 = 0): void {
  appendTradeLog(st.model, rt, kind, g, price, amount, a6);
}

export interface MarketTables {
  cats: Uint8Array[];
  catEnd: number[];
  goods: Uint8Array[];
  [key: string]: Uint8Array[] | number[] | Uint8Array;
}

export class Market {
  b: Buildings;
  T: MarketTables;

  constructor(b: Buildings) {
    this.b = b;
    const M = b.p.P.data.market!;
    const D = b.p.P.data as { goods: string[] };
    this.T = {
      cats: M.cats.map(mHex),
      catEnd: M.catEnd,
      goods: D.goods.map(mHex),
      ...Object.fromEntries(Object.entries(M.fmt).map(([k, v]) => [k, mHex(v)])),
    };
  }

  get c(): GameContext { return this.b.c; }
  get ui(): IGameUI { return getUI(this.c); }
  get st(): GameState { return this.b.st; }
  get m(): WorldModel { return this.b.st.model; }
  get eco(): PortEconomyView { return this.m.portEconomy(this.b.port); }
  get reg(): RegionPriceView { return this.m.regionPrice(this.eco.priceRegion); }
  get port(): PortView { return this.m.port(this.b.port); }
  get money(): number { return this.b.money; }
  set money(v: number) { this.b.money = v; }
  wait(): Promise<void> { return this.b.wait(); }
  greet(n: number, ...a: PrintfArg[]): void { this.b.greet(n, ...a); }
  async crewSays(n: number, ...a: PrintfArg[]): Promise<void> {
    this.b.crewSpeaks([4, 3, 5, 2, 6]);
    this.c.message!(n, ...a);
    await this.wait();
    await this.b.closeTalk();
  }   // seg0:9076 + 消息
  goodsName(g: number): Uint8Array { return this.T.goods[g] ?? Uint8Array.of(0); }

  // 2441e 商品分类: 第一个 DS:0784[i] > g 的 i, 没有 = 0
  cat(g: number): number { return goodsCategory(g, this.T.catEnd); }
  sup(g: number): number { return this.eco.getPrices(this.cat(g)); }

  // 24441 通商许可: 港口所属国 n < 6 且随身物 (DS.INVENTORY) 中有 n + 0x23
  license(): number {
    const m = this.m;
    const inv: number[] = [];
    for (let i = 0; i < GameConst.INV_SLOTS; i++) inv.push(m.inventory(i));
    return hasTradeLicense(this.port.region, inv) ? 1 : 0;
  }

  // 2446d 买价 (i = 地区清单第 i 项; 超出或空 = 本港特产), 无许可时 ×12/10
  price(i: number): number {
    const R = this.reg;
    const E = this.eco;
    const isReg = (i & 0xff) < 9 && R.getBuyGoods(i) !== GameConst.EMPTY_SLOT;
    const good = isReg ? R.getBuyGoods(i) : E.specialtyGood;
    const base = isReg ? R.getBuyBase(i) : E.specialtyBase;
    return calcBuyPrice(this.sup(good), base, !!this.license());
  }

  // 24c88 卖价: 特产 = (物价指数 + 50) × 特产基价 / 200, 其他 = (物价指数 + 50) × 地区卖价基准[g] / 100
  sellPrice(g: number): number {
    const E = this.eco;
    const isSpec = E.specialtyGood === g;
    return calcSellPrice(this.sup(g), isSpec ? E.specialtyBase : this.reg.getSellBase(g), isSpec);
  }

  // 25178 地区清单中 g 的买价, 不在清单 = 0
  regionBuy(g: number): number {
    const R = this.reg;
    for (let i = 0; i < 9; i++) if (R.getBuyGoods(i) === g) return this.price(i);
    return 0;
  }

  // 24340 船位 slot: bit0 = 尚有载货空间, bit1 = 有空的货物栏
  room(slot: number): number {
    const m = this.m;
    const b = this.b;
    const cs = m.crewSlot(slot);
    const shipId = heroShipSlot(m, slot).ship;
    const used = b.cargoUsed(slot);
    let r = mS16(m.ship(shipId).maxCargo) > mS16(used) ? 1 : 0;
    for (let j = 0; j < GameConst.CARGO_SLOTS; j++) {
      if (cs.getCargoGoods(j) === GameConst.EMPTY_SLOT) {
        r |= 2;
        break;
      }
    }
    return r;
  }

  // 0fea:e3e5 交易记录 (见 marketTradeLog)
  tradeLog(kind: number, g: number, price: number, amount: number): void {
    appendTradeLog(this.m, this.c.rt!, kind, g, price, amount);
  }

  async run(): Promise<unknown> {
    return this.ui.workbenches.runMarket(this, async () => {});
  }
}
