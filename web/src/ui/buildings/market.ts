import { MessageId } from "../../text/message_ids.ts";
// ui/buildings/market.ts — 交易所一体化工作台
import { GameConst, SkillFlag, PortRegion, PersonFace } from "../../model/flags.ts";
import { heroOrDockSlot } from "../../model/world_helpers.ts";
import { inspectCommodity, setCommodityQuantity } from "../../model/commodity_cargo.ts";
import { calcHaggleBounds, calcBuyPriceShift, calcSellPriceShift, clampPriceIndexUp, clampPriceIndexDown } from "../../domain/economy.ts";
import { cleanText } from "../../text/text_util.ts";
import { createDomModal, createSegGroup } from "../modal_base/modal.ts";
import { createScrollMemory } from "../modal_base/stack.ts";
import { getBuildingArtUrl, mountBuildingBanner, syncTabButtons } from "../modal_base/navigation.ts";
import { renderUnifiedInvestPane } from "./shared.ts";
import type { Market } from "../../scenes/market.ts";
import type { PrintfArg } from "../../text/printf.ts";

const MARKET_TABS = ["买进", "卖出", "投资", "物价"] as const;
// ============================================================================
// 1. 交易所一体化工作台（买进 / 卖出 / 投资 / 物价）
// ============================================================================
export function runDomMarketWorkbench(market: Market): Promise<void> {
  const c = market.c, b = market.b;
  const dec = (bts: string) => cleanText(bts);
  const tabLabels = [...MARKET_TABS];
  const marketTitle = "交易所";
  const portName = dec(market.port.name);

  return new Promise(resolve => {
    let activeTab = 0;
    let selGoodIdx = 0;
    let selShipIdx = 0;
    const cargoSelByShip = new Map<number, number>();
    let selCargoIdx = 0;
    let selPriceCat = 0;
    let qty = 0;
    let investAmt = 1000;
    let investReply = "";
    let haggleOpen = false;
    let haggleOffer = 0;
    let agreedUnit: { code: number; price: number } | null = null;
    const hero = market.m.heroPerson();
    const capMsg = (id: number, ...args: PrintfArg[]) => b.captureMessage(id, ...args).trim();
    let toastMsg = `${capMsg(market.m.heroInfo().tradeFame >= 1000 ? 1 : 0, hero.givenName, hero.familyName)} ${capMsg(market.license() ? 0x2fa : 0x2fb)}`.trim();

    const h = createDomModal({
      title: `${portName} · ${marketTitle}`,
      size: "wide",
      cancelable: true,
      closeLabel: "关闭",
      onCancel: () => resolve(),
    });

    const taxPill = document.createElement("span");
    taxPill.className = "uw2-pill";
    const moneyPill = document.createElement("span");
    moneyPill.className = "uw2-pill";
    h.headerRight.prepend(taxPill, moneyPill);

    const toolbar = mountBuildingBanner(h.modal, h.body, getBuildingArtUrl(c, 0, b.p));

    const footer = document.createElement("div");
    footer.className = "uw2-modal-footer";
    const toastEl = document.createElement("span");
    toastEl.style.cssText = "font-size:13px;font-weight:600;color:#247544;";
    footer.appendChild(toastEl);
    h.modal.appendChild(footer);

    const getBuyGoods = () => {
      const E = market.eco, R = market.reg;
      const list: { v: number; code: number; name: string; price: number; idx: number; isSpec: boolean }[] = [];
      let g = 0;
      for (; g < 9; g++) {
        const code = R.getBuyGoods(g);
        if (code === null) break;
        if (10 * R.getBuyLevels(g) <= E.commerce) {
          list.push({ v: g, code, name: dec(market.goodsName(code)), price: market.price(g), idx: market.sup(code) + 50, isSpec: false });
        }
      }
      if (E.specialtyGood !== null && 10 * E.specialtyLevel <= E.commerce && market.sup(E.specialtyGood) < 90) {
        const code = E.specialtyGood;
        list.push({ v: g, code, name: dec(market.goodsName(code)), price: market.price(g), idx: market.sup(code) + 50, isSpec: true });
      }
      return list;
    };

    type SaleGood = { g: number; name: string; amt: number; sellPrice: number };
    const getShips = () => {
      const fleet = b.fleetSlots(), n = fleet.length;
      const out: { slot: number; name: string; used: number; max: number; free: number; cargoSlots: SaleGood[] }[] = [];
      for (let i = 0; i < n; i++) {
        const slot = fleet[i];
        const shipId = heroOrDockSlot(market.m, slot).ship;
        const ship = market.m.ship(shipId);
        const max = ship.maxCargo;
        const used = b.cargoUsed(slot);
        const cs = market.m.crewSlot(slot);
        const cargoSlots: SaleGood[] = [];
        for (let j = 0; j < GameConst.CARGO_SLOTS; j++) {
          const g = cs.getCargoGoods(j);
          if (g === null || g >= 46 || cargoSlots.some(row => row.g === g)) continue;
          cargoSlots.push({ g, name: dec(market.goodsName(g)), amt: inspectCommodity(cs, g).quantity, sellPrice: market.sellPrice(g) });
        }
        out.push({ slot, name: dec(ship.name), used, max, free: Math.max(0, max - used), cargoSlots });
      }
      return out;
    };

    const computeBuyMax = (good: { price?: number; code?: number } | null | undefined, ship: { free?: number; slot?: number } | null | undefined, unitPrice = good?.price ?? 0) => {
      if (!good || !ship || ship.slot === undefined || good.code === undefined || unitPrice <= 0) return 0;
      const cs = market.m.crewSlot(ship.slot);
      const { matches, empty } = inspectCommodity(cs, good.code);
      if (!matches.length && empty < 0) return 0;
      return Math.max(0, Math.min(ship.free ?? 0, Math.floor((market.money >>> 0) / unitPrice)));
    };

    const mountMarketQtyDock = (opts: {
      parent: HTMLElement;
      label: string;
      maxQty: number;
      initialQty: number;
      actionLabel: string;
      readoutColor?: string;
      disabled?: boolean;
      formatReadout: (n: number) => string;
      onCommit: (n: number) => void;
    }) => {
      let cur = Math.max(0, Math.min(opts.maxQty, Math.trunc(opts.initialQty) || 0));
      qty = cur;

      const dock = document.createElement("div");
      dock.className = "uw2-action-box";
      const dockHead = document.createElement("div");
      dockHead.style.cssText = "display:flex;justify-content:space-between;font-weight:700;font-size:14px;";
      const dockPair = document.createElement("span");
      dockPair.textContent = opts.label;
      const qtyReadout = document.createElement("span");
      if (opts.readoutColor) qtyReadout.style.color = opts.readoutColor;
      dockHead.append(dockPair, qtyReadout);
      dock.appendChild(dockHead);

      const slider = document.createElement("input");
      slider.type = "range";
      slider.className = "uw2-slider";
      slider.min = "0";
      slider.max = String(opts.maxQty);
      slider.value = String(cur);
      slider.disabled = opts.maxQty === 0;

      const actionBtn = document.createElement("button");
      actionBtn.className = "uw2-btn uw2-btn-primary";
      actionBtn.style.marginLeft = "auto";
      actionBtn.textContent = opts.actionLabel;

      const syncQty = (next: number) => {
        cur = Math.max(0, Math.min(opts.maxQty, Math.trunc(next) || 0));
        qty = cur;
        slider.value = String(cur);
        qtyReadout.textContent = opts.formatReadout(cur);
        actionBtn.disabled = cur <= 0 || !!opts.disabled;
      };
      syncQty(cur);

      const stepRow = document.createElement("div");
      stepRow.className = "uw2-step-row";
      const leftSeg = createSegGroup([
        { label: "-10", onClick: () => syncAll(cur - 10) },
        { label: "-1", onClick: () => syncAll(cur - 1) },
      ]);
      const rightSeg = createSegGroup([
        { label: "+1", onClick: () => syncAll(cur + 1) },
        { label: "+10", onClick: () => syncAll(cur + 10) },
        { label: "MAX", onClick: () => syncAll(opts.maxQty) },
      ]);
      function syncAll(next: number) {
        syncQty(next);
        const empty = opts.maxQty <= 0;
        leftSeg.buttons[0].disabled = empty || cur <= 0;
        leftSeg.buttons[1].disabled = empty || cur <= 0;
        rightSeg.buttons[0].disabled = empty || cur >= opts.maxQty;
        rightSeg.buttons[1].disabled = empty || cur >= opts.maxQty;
        rightSeg.buttons[2].disabled = empty || cur >= opts.maxQty;
      }
      slider.addEventListener("input", () => syncAll(Number(slider.value)));
      syncAll(cur);

      actionBtn.addEventListener("click", () => { if (cur > 0 && !opts.disabled) opts.onCommit(cur); });
      stepRow.append(leftSeg.root, rightSeg.root, actionBtn);
      dock.append(slider, stepRow);
      opts.parent.appendChild(dock);
    };

    const scrollMem = createScrollMemory(h.body);

    const render = (keepScroll = true) => {
      const money = market.money;
      const licensed = Boolean(market.license());
      taxPill.className = licensed ? "uw2-pill is-gold" : "uw2-pill";
      taxPill.textContent = licensed ? "已免税" : "购入税 20%";
      moneyPill.textContent = `金块 ${Math.trunc(money / 10000)}  ·  金币 ${money % 10000}`;
      toastEl.textContent = toastMsg;

      const goods = getBuyGoods();
      const ships = getShips();
      if (selGoodIdx >= goods.length) selGoodIdx = Math.max(0, goods.length - 1);
      if (selShipIdx >= ships.length) selShipIdx = Math.max(0, ships.length - 1);

      syncTabButtons(
        toolbar,
        tabLabels.map((lb: string, i: number) => ({
          key: i,
          label: lb,
          active: i === activeTab,
          disabled: (i === 0 || i === 1) && ships.length === 0,
          onClick: () => {
            activeTab = i;
            qty = 0;
            selCargoIdx = cargoSelByShip.get(selShipIdx) ?? 0;
            haggleOpen = false;
            agreedUnit = null;
            render();
          },
        })),
      );

      scrollMem.run(`tab:${activeTab}`, () => {
      h.body.innerHTML = "";

      if (activeTab === 0) {
        const split = document.createElement("div");
        split.className = "uw2-split";

        const left = document.createElement("div");
        left.className = "uw2-pane";
        const lt = document.createElement("div");
        lt.className = "uw2-pane-title uw2-pane-title-split";
        lt.innerHTML = "<span>商品名</span><span>价格 · 行情</span>";
        const glist = document.createElement("div");
        glist.className = "uw2-list-col";
        goods.forEach((g, i) => {
          const row = document.createElement("button");
          row.className = `uw2-row-card ${i === selGoodIdx ? "selected" : ""}`;
          row.innerHTML = `<span class="uw2-item-name" style="${g.isSpec ? "color:#9e5a00;" : ""}">${g.name}</span><span class="uw2-item-price">${g.price} <small class="uw2-item-meta">(${g.idx}%)</small></span>`;
          row.addEventListener("click", () => { selGoodIdx = i; qty = 0; haggleOpen = false; agreedUnit = null; render(); });
          glist.appendChild(row);
        });
        left.append(lt, glist);

        const right = document.createElement("div");
        right.className = "uw2-pane";
        const rt = document.createElement("div");
        rt.className = "uw2-pane-title";
        rt.textContent = "装载舰船";
        const slist = document.createElement("div");
        slist.className = "uw2-list-col";
        ships.forEach((s, i) => {
          const row = document.createElement("button");
          row.className = `uw2-row-card ${i === selShipIdx ? "selected" : ""}`;
          const pct = s.max > 0 ? Math.min(100, Math.round((s.used / s.max) * 100)) : 100;
          row.innerHTML = `<span style="font-weight:700;min-width:110px;">${s.name}</span><div class="uw2-bar-track" style="flex:1;"><div class="uw2-bar-fill ${pct > 85 ? "red" : "green"}" style="width:${pct}%"></div></div><span style="font-size:12px;font-weight:700;min-width:62px;text-align:right;">${s.used}/${s.max}</span>`;
          row.addEventListener("click", () => { selShipIdx = i; qty = 0; render(); });
          slist.appendChild(row);
        });

        const selGood = goods[selGoodIdx];
        const selShip = ships[selShipIdx];
        if (agreedUnit && (!selGood || agreedUnit.code !== selGood.code)) agreedUnit = null;
        const unitPrice = agreedUnit ? agreedUnit.price : (selGood?.price ?? 0);
        const maxQty = computeBuyMax(selGood, selShip, unitPrice);
        if (qty > maxQty) qty = maxQty;
        if (qty === 0 && maxQty > 0) qty = Math.min(10, maxQty);

        right.append(rt, slist);
        if (selGood && selGood.price > 1 && !agreedUnit) {
          const bonus = (((market.port.region & PortRegion.OWNER_MASK) ^ hero.face) & PersonFace.NATION_MASK) === 0 ? market.m.heroInfo().rank : 0;
          const { lo, mid } = calcHaggleBounds(selGood.price, bonus);
          const hRow = document.createElement("div");
          hRow.className = "uw2-step-row";
          hRow.style.cssText = "padding:6px 10px;border-radius:8px;background:rgba(255,253,246,0.75);border:1px solid rgba(154,119,56,0.28);";
          if (!haggleOpen) {
            const askTxt = document.createElement("span");
            askTxt.style.cssText = "font-size:13px;font-weight:700;color:var(--uw2-ink);";
            askTxt.textContent = capMsg(0x96, market.goodsName(selGood.code), selGood.price);
            const hBtn = document.createElement("button");
            hBtn.className = "uw2-btn uw2-btn-sm";
            hBtn.style.marginLeft = "auto";
            hBtn.textContent = "议价";
            hBtn.addEventListener("click", () => {
              haggleOpen = true;
              haggleOffer = Math.max(1, lo);
              render();
            });
            hRow.append(askTxt, hBtn);
          } else {
            if (haggleOffer < 1 || haggleOffer >= selGood.price) haggleOffer = Math.max(1, lo);
            const hSl = document.createElement("input");
            hSl.type = "range";
            hSl.className = "uw2-slider";
            hSl.min = "1";
            hSl.max = String(selGood.price - 1);
            hSl.value = String(haggleOffer);
            hSl.style.flex = "1";
            const hVal = document.createElement("span");
            hVal.style.cssText = "font-size:13px;font-weight:700;min-width:56px;text-align:right;font-variant-numeric:tabular-nums;";
            hVal.textContent = String(haggleOffer);
            hSl.addEventListener("input", () => { haggleOffer = Number(hSl.value); hVal.textContent = String(haggleOffer); });
            const bidBtn = document.createElement("button");
            bidBtn.className = "uw2-btn uw2-btn-sm uw2-btn-primary";
            bidBtn.textContent = "出价";
            bidBtn.addEventListener("click", () => {
              if (haggleOffer >= mid) {
                agreedUnit = { code: selGood.code, price: haggleOffer };
                haggleOpen = false;
                toastMsg = capMsg(0x0a);
                render();
                return;
              }
              const acc = b.roleMember(4);
              const autoCut = (hero.skills & SkillFlag.NEGOTIATE) || (acc !== null && (market.m.person(acc).skills & SkillFlag.ACCOUNTING));
              if (autoCut) {
                agreedUnit = { code: selGood.code, price: lo };
                haggleOpen = false;
                toastMsg = `${capMsg(0x353, lo)} ${capMsg(0x354, lo)}`.trim();
                render();
                return;
              }
              if (!((mid - lo) & 0xfffe)) {
                toastMsg = capMsg(0x0b);
                render();
                return;
              }
              toastMsg = capMsg(0x0c, Math.max(lo, selGood.price - ((mid - lo) >>> 1)));
              render();
            });
            hRow.append(hSl, hVal, bidBtn);
          }
          right.appendChild(hRow);
        }
        mountMarketQtyDock({
          parent: right,
          label: selGood && selShip ? `${selGood.name} → ${selShip.name}` : "",
          maxQty,
          initialQty: qty,
          actionLabel: tabLabels[0],
          disabled: !selGood || !selShip,
          formatReadout: n => `${n} / ${maxQty} (${selGood ? n * unitPrice : 0})`,
          onCommit: committedQty => {
            if (!selGood || !selShip) return;
            const E = market.eco, cs = market.m.crewSlot(selShip.slot);
            const held = inspectCommodity(cs, selGood.code).quantity;
            const free = selShip.max - b.cargoUsed(selShip.slot);
            if (committedQty > free || committedQty * unitPrice > market.money ||
                !setCommodityQuantity(cs, selGood.code, held + committedQty)) { render(); return; }
            market.tradeLog(0x0c, selGood.code, unitPrice, committedQty);
            market.money = market.money - committedQty * unitPrice;
            const cat = market.cat(selGood.code);
            const { catDelta: d, allDelta: t } = calcBuyPriceShift(committedQty * unitPrice, E.commerce);
            E.setPrices(cat, clampPriceIndexUp(E.getPrices(cat), d));
            for (let i = 0; i < 10; i++) E.setPrices(i, clampPriceIndexUp(E.getPrices(i), t));
            cs.loadTotal = b.loadTotal(selShip.slot);
            b.p.panels();
            toastMsg = `${selGood.name} ×${committedQty} → ${selShip.name}`;
            qty = 0;
            agreedUnit = null;
            haggleOpen = false;
            render();
          },
        });
        split.append(left, right);
        h.body.appendChild(split);
      } else if (activeTab === 1) {
        const split = document.createElement("div");
        split.className = "uw2-split narrow-left";
        const left = document.createElement("div");
        left.className = "uw2-pane";
        const lt = document.createElement("div");
        lt.className = "uw2-pane-title";
        lt.textContent = "选择舰船";
        const shipList = document.createElement("div");
        shipList.className = "uw2-list-col";
        ships.forEach((s, i) => {
          const row = document.createElement("button");
          row.className = `uw2-row-card ${i === selShipIdx ? "selected" : ""}`;
          const badgeCls = s.cargoSlots.length ? "uw2-pill is-gold" : "uw2-slot-sub";
          const badgeTxt = s.cargoSlots.length ? `${s.cargoSlots.length} 种` : "空舱";
          row.innerHTML = `<span class="uw2-item-name">${s.name}</span><span class="${badgeCls}">${badgeTxt}</span>`;
          row.addEventListener("click", () => { selShipIdx = i; selCargoIdx = cargoSelByShip.get(i) ?? 0; qty = 0; render(); });
          shipList.appendChild(row);
        });
        left.append(lt, shipList);

        const right = document.createElement("div");
        right.className = "uw2-pane";
        const rt = document.createElement("div");
        rt.className = "uw2-pane-title";
        rt.textContent = "船舱交易品";
        right.appendChild(rt);

        const selShip = ships[selShipIdx];
        const cargos = selShip?.cargoSlots ?? [];
        if (selCargoIdx >= cargos.length) selCargoIdx = Math.max(0, cargos.length - 1);

        if (!cargos.length) {
          const emp = document.createElement("div");
          emp.className = "uw2-empty";
          emp.textContent = "该船货舱暂无可售交易品";
          right.appendChild(emp);
        } else {
          const clist = document.createElement("div");
          clist.className = "uw2-list-col";
          cargos.forEach((cg, i) => {
            const row = document.createElement("button");
            row.className = `uw2-row-card ${i === selCargoIdx ? "selected" : ""}`;
            row.innerHTML = `<span class="uw2-item-name">${cg.name} ×${cg.amt}</span><span class="uw2-item-price ok">${cg.sellPrice}</span>`;
            row.addEventListener("click", () => { selCargoIdx = i; cargoSelByShip.set(selShipIdx, i); qty = cg.amt; render(); });
            clist.appendChild(row);
          });

          const selCargo = cargos[selCargoIdx];
          const room = Math.max(0, GameConst.MAX_CASH - market.money);
          const maxSell = selCargo && selCargo.sellPrice > 0
            ? Math.min(selCargo.amt, Math.floor(room / selCargo.sellPrice)) : 0;
          if (qty > maxSell) qty = maxSell;
          if (qty === 0 && maxSell > 0) qty = maxSell;

          right.appendChild(clist);
          if (selCargo && maxSell < selCargo.amt) {
            const hint = document.createElement("div");
            hint.className = "uw2-speech-box";
            hint.textContent = selCargo.sellPrice <= 0 ? "本港不收购此商品。"
              : room === 0 ? "持有现金已达上限，暂时无法卖出。"
              : `钱包还能收取 ${room.toLocaleString()} 金币，本次最多可卖 ${maxSell} 份。`;
            right.appendChild(hint);
          }
          mountMarketQtyDock({
            parent: right,
            label: selCargo ? selCargo.name : "",
            maxQty: maxSell,
            initialQty: qty,
            actionLabel: tabLabels[1],
            readoutColor: "#247544",
            disabled: !selCargo || !selShip,
            formatReadout: n => `${n} / ${maxSell} (+${selCargo ? n * selCargo.sellPrice : 0})`,
            onCommit: committedQty => {
              if (!selCargo || !selShip) return;
              const E = market.eco, cs = market.m.crewSlot(selShip.slot);
              const proceeds = committedQty * selCargo.sellPrice;
              const held = inspectCommodity(cs, selCargo.g).quantity;
              if (committedQty > held || proceeds <= 0 || proceeds > GameConst.MAX_CASH - market.money ||
                  !setCommodityQuantity(cs, selCargo.g, held - committedQty)) {
                toastMsg = "可售数量已变化，请重新确认。";
                render();
                return;
              }
              market.money += proceeds;
              const cat = market.cat(selCargo.g);
              const { catDelta: d, allDelta: t } = calcSellPriceShift(proceeds, E.commerce);
              E.setPrices(cat, clampPriceIndexDown(E.getPrices(cat), d));
              for (let i = 0; i < 10; i++) E.setPrices(i, clampPriceIndexDown(E.getPrices(i), t));
              cs.loadTotal = b.loadTotal(selShip.slot);
              b.p.panels();
              toastMsg = `${selCargo.name} ×${committedQty}  +${proceeds}`;
              qty = 0;
              render();
            },
          });
        }
        split.append(left, right);
        h.body.appendChild(split);
      } else if (activeTab === 2) {
        toastEl.textContent = "";
        const E = market.eco;
        const maxInvest = market.money >= GameConst.MAX_INVEST ? GameConst.MAX_INVEST : market.money;
        const maxInv = b.isCapital() ? 0 : Math.min(maxInvest, Math.max(0, GameConst.MAX_INVEST - E.commerceInvest));
        if (investAmt > maxInv) investAmt = maxInv;
        const blockMsg = b.isCapital() ? b.captureMessage(MessageId.InvestmentNotAllowed) : E.commerceInvest >= GameConst.MAX_INVEST ? (investReply || b.captureMessage(MessageId.InvestmentAtLimit)) : "";
        renderUnifiedInvestPane({
          container: h.body,
          leftTitle: "港口商业",
          rightTitle: tabLabels[2],
          statLabel: "商业价值",
          statValue: E.commerce,
          investLabel: "本月商业投资",
          curInvest: E.commerceInvest,
          maxInvest: maxInv,
          amount: investAmt,
          blockMsg,
          promptMsg: investReply || b.captureMessage(MessageId.AskInvestment),
          confirmLabel: tabLabels[2],
          onAmountChange: v => { investAmt = v; },
          onConfirm: amt => {
            if (amt <= 0) return;
            E.commerceInvest += amt;
            market.money = market.money - amt;
            b.investSupport(amt, E.commerce);
            b.investOwner();
            b.p.panels();
            investReply = b.captureMessage(amt < 500 ? 0x0e : amt < 10000 ? 0x0f : 0x10);
            investAmt = 0;
            render();
          },
        });
      } else {
        const E = market.eco, T = market.T;
        const split = document.createElement("div");
        split.className = "uw2-split narrow-left";
        const leftPane = document.createElement("div");
        leftPane.className = "uw2-pane";
        const lTitle = document.createElement("div");
        lTitle.className = "uw2-pane-title";
        lTitle.textContent = "商品类别";
        const leftList = document.createElement("div");
        leftList.className = "uw2-list-col";
        for (let ci = 0; ci < 10; ci++) {
          const row = document.createElement("button");
          row.className = `uw2-row-card ${ci === selPriceCat ? "selected" : ""}`;
          row.innerHTML = `<span class="uw2-item-name">${dec(T.cats[ci])}</span><span class="uw2-item-price">${E.getPrices(ci) + 50}%</span>`;
          row.addEventListener("click", () => { selPriceCat = ci; render(); });
          leftList.appendChild(row);
        }
        leftPane.append(lTitle, leftList);

        const rightPane = document.createElement("div");
        rightPane.className = "uw2-pane";
        const rTitle = document.createElement("div");
        rTitle.className = "uw2-pane-title uw2-pane-title-split";
        rTitle.innerHTML = "<span>商品</span><span>买价 / 卖价</span>";
        const rightList = document.createElement("div");
        rightList.className = "uw2-slot-list";
        rightList.style.padding = "0";
        const start = selPriceCat ? T.catEnd[selPriceCat - 1] : 0;
        for (let i = 0; i < T.catEnd[selPriceCat] - start; i++) {
          const g = start + i;
          const rb = market.regionBuy(g);
          const buyStr = rb ? String(rb) : g === E.specialtyGood ? String(market.price(9)) : dec(T.none);
          const card = document.createElement("div");
          card.className = "uw2-slot-card";
          card.innerHTML = `<span class="uw2-item-name">${dec(market.goodsName(g))}</span><span class="uw2-item-price">${buyStr} / ${market.sellPrice(g)}</span>`;
          rightList.appendChild(card);
        }
        rightPane.append(rTitle, rightList);
        split.append(leftPane, rightPane);
        h.body.appendChild(split);
      }
      }, { keep: keepScroll });
    };

    render(false);
  });
}
