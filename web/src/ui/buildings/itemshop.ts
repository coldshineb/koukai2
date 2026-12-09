// ui/buildings/itemshop.ts — 道具店一体化工作台
import { GameConst, ItemFlag } from "../../model/flags.ts";
import { getCashCap } from "../../core/prefs.ts";
import { calcItemBuyPrice, calcItemHaggleSellPrice, calcItemSellBasePrice } from "../../domain/economy.ts";
import { captureConsoleText, decodeCleanCstr, toSimp } from "../text_util.ts";
import { createDomModal, createScrollMemory, getBuildingArtUrl, mountBuildingBanner, syncTabButtons } from "../modal_base.ts";
import { UI_STR } from "../strings.ts";
import type { ItemShop } from "../../scenes/itemshop.ts";
import { capMsg, fmtMoneyPill } from "./shared.ts";

export async function runDomItemShopWorkbench(shop: ItemShop): Promise<void> {
  const b = shop.b, m = shop.m, c = shop.c;
  const { codec, art, sys, message, printf } = c;
  const t = c.rt!.time;
  const isNightGreet = c.prefs?.fixItemShopNight ? (t >= 6 && t < 9) : (t >= 12 && t < 18);
  const initGreet = capMsg(c, isNightGreet ? 0x2fc : 0xeb);
  const tabLabels = [...UI_STR.itemShopTabs];
  const portName = decodeCleanCstr(codec, m.port(b.port).nameBytes);

  return new Promise(resolve => {
    let settled = false;
    let tab = 0; // 0 = 买进, 1 = 卖出
    let selIdx = 0;
    let notice = initGreet;
    let haggleState: { it: number; price: number } | null = null;

    const done = () => {
      if (settled) return;
      settled = true;
      h.close();
      b.after();
      resolve();
    };

    const h = createDomModal({
      title: `${portName} · 道具店`,
      size: "wide",
      cancelable: true,
      closeLabel: "关闭",
      onCancel: done,
    });

    const moneyPill = document.createElement("span");
    moneyPill.className = "uw2-pill";
    h.headerRight.prepend(moneyPill);

    const toolbar = mountBuildingBanner(h.modal, h.body, getBuildingArtUrl(c, 9, b.p));

    const footer = document.createElement("div");
    footer.className = "uw2-modal-footer";
    const toastEl = document.createElement("span");
    toastEl.style.cssText = "font-size:13px;font-weight:600;color:#247544;";
    footer.appendChild(toastEl);
    h.modal.appendChild(footer);

    const getList = () => {
      if (tab === 0) {
        const n = shop.shopList();
        return Array.from({ length: n }, (_, i) => c.persons![i] & 0xff);
      }
      const n = shop.invList();
      return Array.from({ length: n }, (_, i) => c.persons![i] & 0xff);
    };

    const isOwnedNonTool = (it: number) => {
      const item = m.item(it);
      if ((item.kindFlags & ItemFlag.KIND_MASK) >= 3) return false; // ItemKind.NAVI_TOOL
      for (let i = 0; i < GameConst.INV_SLOTS; i++) if (m.inventory(i) === it) return true;
      return false;
    };

    const scrollMem = createScrollMemory(h.body);
    const selByTab = [0, 0];

    const render = () => scrollMem.run(`tab:${tab}`, () => {
      moneyPill.textContent = fmtMoneyPill(shop.money);
      toastEl.textContent = notice;

      syncTabButtons(
        toolbar,
        tabLabels.map((lbl: string, idx: number) => ({
          key: idx,
          label: lbl || (idx === 0 ? "买进" : "卖出"),
          active: tab === idx,
          onClick: () => {
            selByTab[tab] = selIdx;
            tab = idx;
            selIdx = selByTab[idx] ?? 0;
            haggleState = null;
            render();
          },
        })),
      );

      h.body.innerHTML = "";

      const listIds = getList();
      if (selIdx >= listIds.length) selIdx = Math.max(0, listIds.length - 1);

      const split = document.createElement("div");
      split.className = "uw2-split";

      const left = document.createElement("div");
      left.className = "uw2-pane";
      const leftTitle = document.createElement("div");
      leftTitle.className = "uw2-pane-title";
      leftTitle.textContent = tab === 0 ? "本店商品" : "随身物品";
      left.appendChild(leftTitle);

      const listWrap = document.createElement("div");
      listWrap.className = "uw2-list-col";

      if (!listIds.length) {
        const empty = document.createElement("div");
        empty.className = "uw2-empty";
        empty.textContent = tab === 1 ? capMsg(c, 0xf3) : "暂无商品";
        listWrap.appendChild(empty);
      } else {
        listIds.forEach((it, idx) => {
          const item = m.item(it);
          const name = decodeCleanCstr(codec, item.nameBytes);
          const price = tab === 0
            ? calcItemBuyPrice(item.priceDiv100)
            : calcItemSellBasePrice(item.priceDiv100);
          const equipped = !!(item.kindFlags & ItemFlag.EQUIPPED);
          const owned = tab === 0 && isOwnedNonTool(it);

          const row = document.createElement("button");
          row.className = `uw2-row-card ${idx === selIdx ? "selected" : ""}`;

          const leftWrap = document.createElement("span");
          leftWrap.className = "uw2-row-card-main";
          const nameSpan = document.createElement("span");
          nameSpan.className = "uw2-item-name";
          nameSpan.textContent = name;
          leftWrap.appendChild(nameSpan);
          if (equipped) {
            const ep = document.createElement("span");
            ep.className = "uw2-pill ok";
            ep.textContent = "已装备";
            leftWrap.appendChild(ep);
          } else if (owned) {
            const op = document.createElement("span");
            op.className = "uw2-pill";
            op.textContent = "已持有";
            leftWrap.appendChild(op);
          }

          const rightTxt = document.createElement("span");
          const unSellable = tab === 1 && item.power === 0;
          rightTxt.className = unSellable ? "uw2-item-price err" : "uw2-item-price";
          rightTxt.textContent = unSellable ? "不可出售" : `${price.toLocaleString()} 金币`;

          row.append(leftWrap, rightTxt);
          row.addEventListener("click", () => { selIdx = idx; haggleState = null; render(); });
          listWrap.appendChild(row);
        });
      }
      left.appendChild(listWrap);

      const right = document.createElement("div");
      right.className = "uw2-pane";
      const rightTitle = document.createElement("div");
      rightTitle.className = "uw2-pane-title";
      rightTitle.textContent = "物品详情";
      right.appendChild(rightTitle);

      const detail = document.createElement("div");
      detail.className = "uw2-action-box";

      if (listIds.length) {
        const it = listIds[selIdx];
        const item = m.item(it);
        const name = decodeCleanCstr(codec, item.nameBytes);
        const imgUrl = art?.itemUrl?.(item.icon) ?? null;
        const itemType = item.kindFlags & ItemFlag.KIND_MASK;
        const itemVal = item.power;
        const equipped = !!(item.kindFlags & ItemFlag.EQUIPPED);
        const owned = tab === 0 && isOwnedNonTool(it);
        const typeName = b.BG?.itemTypes?.[itemType] ? decodeCleanCstr(codec, b.BG.itemTypes[itemType]) : "";
        const lvItems = c.menuItems!(0x22);
        let powerBadge = "";
        if (itemType <= 3) {
          const gIdx = itemVal >= 0x23 ? 4 : Math.max(0, Math.min(4, Math.trunc((itemVal - 5) / 6)));
          powerBadge = `攻击力 · ${decodeCleanCstr(codec, lvItems[gIdx] ?? Uint8Array.of(0))}`;
        } else if (itemType === 6) {
          const gIdx = itemVal > 0x28 ? 4 : Math.max(0, Math.min(4, Math.trunc((itemVal - 10) / 10)));
          powerBadge = `防御力 · ${decodeCleanCstr(codec, lvItems[gIdx] ?? Uint8Array.of(0))}`;
        }

        const rawDesc = c.portAssets?.itemMes?.[it];
        const fallbackInfoLines = typeof b.itemInfoLines === "function"
          ? b.itemInfoLines(it, 0)
          : captureConsoleText(c, () => b.itemInfo(it, 0)).split("\n").map(s => toSimp(s.trim())).filter(Boolean);
        const descTxt = rawDesc ? toSimp(String(rawDesc).replace(/\s+/g, " ").trim()) : fallbackInfoLines.join("\n");

        const head = document.createElement("div");
        head.style.cssText = "display:flex;align-items:flex-start;gap:14px;";
        if (imgUrl) {
          const img = document.createElement("img");
          img.src = imgUrl;
          img.style.cssText = "width:80px;height:80px;object-fit:contain;border-radius:8px;border:1px solid var(--uw2-gold);background:#141c2b;flex-shrink:0;";
          head.appendChild(img);
        }
        const titleBox = document.createElement("div");
        titleBox.style.cssText = "flex:1;min-width:0;display:flex;flex-direction:column;gap:6px;";
        const titleEl = document.createElement("div");
        titleEl.className = "uw2-detail-title";
        titleEl.textContent = name;
        const tags = document.createElement("div");
        tags.className = "uw2-meta-tags";
        if (typeName) {
          const tp = document.createElement("span");
          tp.className = "uw2-pill";
          tp.textContent = typeName;
          tags.appendChild(tp);
        }
        if (equipped) {
          const ep = document.createElement("span");
          ep.className = "uw2-pill ok";
          ep.textContent = "已装备";
          tags.appendChild(ep);
        } else if (owned) {
          const op = document.createElement("span");
          op.className = "uw2-pill";
          op.textContent = "已持有";
          tags.appendChild(op);
        }
        if (powerBadge) {
          const pp = document.createElement("span");
          pp.className = "uw2-pill is-gold";
          pp.textContent = powerBadge;
          tags.appendChild(pp);
        }
        if (tab === 1 && item.power === 0) {
          const np = document.createElement("span");
          np.className = "uw2-pill err";
          np.textContent = "不可出售";
          tags.appendChild(np);
        }
        titleBox.append(titleEl, tags);
        if (descTxt) {
          const descEl = document.createElement("div");
          descEl.style.cssText = "font-size:13.5px;line-height:1.65;color:var(--uw2-ink);white-space:pre-line;";
          descEl.textContent = descTxt;
          titleBox.appendChild(descEl);
        }
        head.appendChild(titleBox);
        detail.appendChild(head);

        const priceList = document.createElement("div");
        priceList.className = "uw2-kv-list";
        const addPriceRow = (lbl: string, val: string, valCls = "") => {
          const row = document.createElement("div");
          row.className = "uw2-kv-row";
          const lEl = document.createElement("span");
          lEl.className = "uw2-kv-label";
          lEl.textContent = lbl;
          const vEl = document.createElement("span");
          vEl.className = valCls ? `uw2-kv-val ${valCls}` : "uw2-kv-val";
          vEl.textContent = val;
          row.append(lEl, vEl);
          priceList.appendChild(row);
        };

        if (tab === 0) {
          const price = calcItemBuyPrice(item.priceDiv100);
          const full = shop.invList() >= GameConst.INV_SLOTS;
          addPriceRow("买价", `${price.toLocaleString()} 金币`, "is-gold");
          detail.appendChild(priceList);

          const ask = toSimp(captureConsoleText(c, () => { message!(0xf0, item.nameBytes); printf!(shop.F.ld, price); message!(0xf1); }).trim());
          const pAsk = document.createElement("div");
          pAsk.className = "uw2-speech-box";
          pAsk.textContent = ask;
          detail.appendChild(pAsk);

          const buyBtn = document.createElement("button");
          buyBtn.className = "uw2-btn uw2-btn-primary";
          buyBtn.style.alignSelf = "flex-start";
          buyBtn.textContent = `购买 (${price.toLocaleString()} 金币)`;
          buyBtn.addEventListener("click", () => {
            if (shop.money === 0) { notice = capMsg(c, 0xec); render(); return; }
            if (full) { notice = capMsg(c, 0xed); render(); return; }
            if (owned) { notice = capMsg(c, 0x14c); render(); return; }
            if (price > shop.money) { notice = capMsg(c, 0xef); render(); return; }
            shop.money = (shop.money - price) | 0;
            for (let i = 0; i < GameConst.INV_SLOTS; i++) {
              if (m.inventory(i) === GameConst.EMPTY_SLOT) { m.setInventory(i, it); break; }
            }
            b.p.panels();
            notice = capMsg(c, 0xf2);
            render();
          });
          detail.appendChild(buyBtn);
        } else {
          const basePrice = calcItemSellBasePrice(item.priceDiv100);
          const activePrice = haggleState && haggleState.it === it ? haggleState.price : basePrice;
          const room = Math.max(0, getCashCap(c) - shop.money);
          const saleBlock = (space: number) => activePrice <= 0 ? "本店不收购此道具。"
            : activePrice <= space ? "" : space <= 0 ? "持有现金已达上限，暂时无法卖出。"
            : `钱包还能收取 ${space.toLocaleString()} 金币，不足以收取全部卖价。`;
          const block = saleBlock(room);
          if (item.power === 0) {
            addPriceRow("交易状态", "不可出售", "is-danger");
          } else {
            addPriceRow("基础卖价", `${basePrice.toLocaleString()} 金币`);
            if (haggleState && haggleState.it === it) {
              addPriceRow("议价后", `${activePrice.toLocaleString()} 金币`, "is-gold");
            }
            if (!equipped && block) addPriceRow("暂不可卖", block, "is-danger");
          }
          detail.appendChild(priceList);

          const ask = haggleState && haggleState.it === it
            ? toSimp(captureConsoleText(c, () => { message!(0xf6); printf!(shop.F.ld3, activePrice); message!(0xf7); }).trim())
            : toSimp(captureConsoleText(c, () => { message!(0xf5, item.nameBytes); printf!(shop.F.ld2, activePrice); message!(0xf7); }).trim());
          const pAsk = document.createElement("div");
          pAsk.className = "uw2-speech-box";
          pAsk.textContent = ask;
          detail.appendChild(pAsk);

          const btnRow = document.createElement("div");
          btnRow.style.cssText = "display:flex;gap:10px;flex-wrap:wrap;";

          const sellBtn = document.createElement("button");
          sellBtn.className = "uw2-btn uw2-btn-primary";
          sellBtn.textContent = `卖出 (${activePrice.toLocaleString()} 金币)`;
          sellBtn.disabled = !equipped && item.power !== 0 && !!block;
          sellBtn.addEventListener("click", () => {
            if (equipped) { notice = capMsg(c, 0x14d); render(); return; }
            if (item.power === 0) { notice = capMsg(c, 0x3a1); render(); return; }
            const blocked = saleBlock(Math.max(0, getCashCap(c) - shop.money));
            if (blocked) { notice = blocked; render(); return; }
            let index = 0;
            while (index < GameConst.INV_SLOTS && m.inventory(index) !== it) index++;
            if (index === GameConst.INV_SLOTS) { render(); return; }
            m.setInventory(index, GameConst.EMPTY_SLOT);
            shop.money += activePrice;
            haggleState = null;
            b.p.panels();
            notice = `${decodeCleanCstr(codec, item.nameBytes)}  +${activePrice.toLocaleString()} 金币`;
            render();
          });
          btnRow.appendChild(sellBtn);

          if (!equipped && item.power !== 0 && !(haggleState && haggleState.it === it)) {
            const hagBtn = document.createElement("button");
            hagBtn.className = "uw2-btn";
            hagBtn.textContent = "议价";
            hagBtn.addEventListener("click", () => {
              const hero = m.heroPerson();
              if (sys.rng.random(100) <= hero.getStats(7)) {
                const boosted = calcItemHaggleSellPrice(basePrice, hero.getStats(6));
                haggleState = { it, price: boosted };
              } else {
                notice = capMsg(c, 0xf8);
              }
              render();
            });
            btnRow.appendChild(hagBtn);
          }
          detail.appendChild(btnRow);
        }
      }
      right.appendChild(detail);
      split.append(left, right);
      h.body.appendChild(split);
    });

    render();
  });
}
