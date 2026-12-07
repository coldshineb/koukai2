// market.js — 交易所状态与价格桥接 (现代工作台逻辑见 ui/buildings/market.ts)
import { GameConst } from "../model/flags.ts";
import { appendTradeLog, heroShipSlot } from "../model/world_helpers.ts";
import { domS16, goodsCategory, hasTradeLicense, calcBuyPrice, calcSellPrice } from "../domain/economy.ts";
import { getUI } from "../ui/dos/legacy_presenter.ts";

const mHex = s => { const b = Uint8Array.from((s.match(/../g) || []).map(h => parseInt(h, 16))), o = new Uint8Array(b.length + 1); o.set(b); return o; };
const mS16 = domS16;

// 0fea:e3e5 = 1e285 → 1e1ff 交易记录: 缓冲 [0c8e] 48 笔 × 16 bytes (DS.TRADE_LOGS); 满了就整体前移、写在最后一笔
//   参数 (AX 种类, DX, BX, 堆栈 2 个): +0 日期 ((12×年 + 月) × 31 + 日)  +2 种类 (AX)  +4 DX  +6 BX  +8 / +a 堆栈的两个值
//   交易所买进 = 种类 0x0c (+4 商品, +6 0, +8 价格, +a 数量); 出港 = 1 (+4 补给天数, +6 港口); 发现港口 = 9 (+4 港口)
export function marketTradeLog(st, rt, kind, g, price, amount, a6 = 0) {
  appendTradeLog(st.model, rt, kind, g, price, amount, a6);
}

export class Market {
  constructor(b) {
    this.b = b;
    const M = b.p.P.data.market, D = b.p.P.data;
    this.T = { cats: M.cats.map(mHex), catEnd: M.catEnd, goods: D.goods.map(mHex), ...Object.fromEntries(Object.entries(M.fmt).map(([k, v]) => [k, mHex(v)])) };
  }
  get c() { return this.b.c; }
  get ui() { return getUI(this.c); }
  get st() { return this.b.st; }
  get m() { return this.b.st.model; }
  get eco() { return this.m.portEconomy(this.b.port); }
  get reg() { return this.m.regionPrice(this.eco.priceRegion); }
  get port() { return this.m.port(this.b.port); }
  get money() { return this.b.money; } set money(v) { this.b.money = v; }
  wait() { return this.b.wait(); }
  greet(n, ...a) { this.b.greet(n, ...a); }
  async crewSays(n, ...a) { this.b.crewSpeaks([4, 3, 5, 2, 6]); this.c.message(n, ...a); await this.wait(); await this.b.closeTalk(); }   // seg0:9076 + 消息
  goodsName(g) { return this.T.goods[g] ?? Uint8Array.of(0); }
  // 2441e 商品分类: 第一个 DS:0784[i] > g 的 i, 没有 = 0
  cat(g) { return goodsCategory(g, this.T.catEnd); }
  sup(g) { return this.eco.getPrices(this.cat(g)); }
  // 24441 通商许可: 港口所属国 n < 6 且随身物 (DS.INVENTORY) 中有 n + 0x23
  license() {
    const m = this.m, inv = [];
    for (let i = 0; i < GameConst.INV_SLOTS; i++) inv.push(m.inventory(i));
    return hasTradeLicense(this.port.region, inv) ? 1 : 0;
  }
  // 2446d 买价 (i = 地区清单第 i 项; 超出或空 = 本港特产), 无许可时 ×12/10
  price(i) {
    const R = this.reg, E = this.eco;
    const isReg = (i & 0xff) < 9 && R.getBuyGoods(i) !== GameConst.EMPTY_SLOT;
    const good = isReg ? R.getBuyGoods(i) : E.specialtyGood;
    const base = isReg ? R.getBuyBase(i) : E.specialtyBase;
    return calcBuyPrice(this.sup(good), base, !!this.license());
  }
  // 24c88 卖价: 特产 = (物价指数 + 50) × 特产基价 / 200, 其他 = (物价指数 + 50) × 地区卖价基准[g] / 100
  sellPrice(g) {
    const E = this.eco, isSpec = E.specialtyGood === g;
    return calcSellPrice(this.sup(g), isSpec ? E.specialtyBase : this.reg.getSellBase(g), isSpec);
  }
  // 25178 地区清单中 g 的买价, 不在清单 = 0
  regionBuy(g) { const R = this.reg; for (let i = 0; i < 9; i++) if (R.getBuyGoods(i) === g) return this.price(i); return 0; }
  // 24340 船位 slot: bit0 = 尚有载货空间, bit1 = 有空的货物栏
  room(slot) {
    const m = this.m, b = this.b, cs = m.crewSlot(slot), shipId = heroShipSlot(m, slot).ship, used = b.cargoUsed(slot);
    let r = mS16(m.ship(shipId).maxCargo) > mS16(used) ? 1 : 0;
    for (let j = 0; j < GameConst.CARGO_SLOTS; j++) if (cs.getCargoGoods(j) === GameConst.EMPTY_SLOT) { r |= 2; break; }
    return r;
  }
  // 0fea:e3e5 交易记录 (见 marketTradeLog)
  tradeLog(kind, g, price, amount) { appendTradeLog(this.m, this.c.rt, kind, g, price, amount); }

  async run() {
    return this.ui.workbenches.runMarket(this, async () => {});
  }
}
