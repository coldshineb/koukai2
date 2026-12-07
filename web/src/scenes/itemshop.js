// itemshop.js — 道具店状态桥接 (现代工作台逻辑见 ui/buildings/itemshop.ts)
import { GameConst } from "../model/flags.ts";
import { getUI } from "../ui/dos/legacy_presenter.ts";

const isHex = s => { const b = Uint8Array.from((s.match(/../g) || []).map(h => parseInt(h, 16))), o = new Uint8Array(b.length + 1); o.set(b); return o; };

export class ItemShop {
  constructor(b) { this.b = b; this.F = Object.fromEntries(Object.entries(b.p.P.data.bld2.fmt).map(([k, v]) => [k, isHex(v)])); }
  get c() { return this.b.c; }
  get ui() { return getUI(this.c); }
  get st() { return this.b.st; }
  get m() { return this.b.st.model; }
  get money() { return this.b.money; } set money(v) { this.b.money = v; }

  async run() {
    return this.ui.workbenches.runItemShop(this, async () => {});
  }
  // 130f7 本店商品 → [0538]
  shopList() {
    const eco = this.m.portEconomy(this.b.port), t = this.c.rt.time, n = t >= 6 && t < 9 ? 4 : 3, L = [];
    for (let i = 0; i < n; i++) { const v = eco.getShopItems(i); if (v !== GameConst.EMPTY_SLOT) L.push(v); }
    this.b.setPersons(L); return L.length;
  }
  // 0fea:32a6 = 13146 随身物 → [0538]
  invList() {
    const m = this.m, L = [];
    for (let i = 0; i < GameConst.INV_SLOTS; i++) { const v = m.inventory(i); if (v !== GameConst.EMPTY_SLOT) L.push(v); }
    this.b.setPersons(L); return L.length;
  }
}
