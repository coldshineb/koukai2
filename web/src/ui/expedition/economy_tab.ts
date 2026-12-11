// ui/expedition/economy_tab.ts — 航海统筹面板「港口经济」标签页
import { GameConst, PortRegion } from "../../model/flags.ts";
import { getPortEcoExtra, WorldConst } from "../../model/world_helpers.ts";
import {
  COUNTRY_NAMES,
  GOOD_CATEGORY_NAMES,
  decText,
  getGoodsNames,
  getLiquorNames,
  getPortName,
  getPriceRegionNames,
  getRegionGroupNames,
  getShipTypeName,
  makeNumEditor,
  syncGameVisuals,
} from "./shared.ts";

let selectedPortId = 0;
let hasPicked = false;
let search = "";
let showRegionPrices = false;

function getAvgPricePct(eco: any): number {
  let sum = 0;
  for (let k = 0; k < 10; k++) sum += eco.getPrices(k);
  return Math.round(sum / 10 + 50);
}

function getItemLabel(ctx: any, m: any, itemId: number): string {
  if (itemId === GameConst.EMPTY_SLOT) return "255 - 空";
  const name = decText(ctx, m.item(itemId).name) || `道具 #${itemId}`;
  return `#${itemId} ${name}`;
}

function makeInlineSelect<T extends number | null>(
  label: string,
  value: T,
  options: Array<{ value: T; text: string }>,
  onChange: (val: T) => void,
): HTMLElement {
  const str = (v: number | null): string => (v === null ? "" : String(v));
  const row = document.createElement("div");
  row.className = "uw2-exp-inline";
  const lbl = document.createElement("span");
  lbl.style.cssText = "font-size:12.5px;font-weight:600;white-space:nowrap;";
  lbl.textContent = label;
  const sel = document.createElement("select");
  sel.className = "uw2-input uw2-exp-sel-inline";
  let hasValue = false;
  for (const opt of options) {
    const o = document.createElement("option");
    o.value = str(opt.value);
    o.textContent = opt.text;
    if (opt.value === value) {
      o.selected = true;
      hasValue = true;
    }
    sel.appendChild(o);
  }
  if (!hasValue) {
    const o = document.createElement("option");
    o.value = str(value);
    o.textContent = `#${value}`;
    o.selected = true;
    sel.appendChild(o);
  }
  sel.addEventListener("change", () => onChange((sel.value === "" ? null : Number(sel.value)) as T));
  row.append(lbl, sel);
  return row;
}

export function renderEconomyTab(root: HTMLElement, ctx: any, refresh: () => void): void {
  const m = ctx?.state?.model;
  if (!m) {
    const empty = document.createElement("div");
    empty.className = "uw2-tut-empty";
    empty.textContent = "世界模型尚未初始化";
    root.appendChild(empty);
    return;
  }

  const curPort = m.globals.port;
  if (!hasPicked && curPort >= 0 && curPort < WorldConst.NORMAL_PORTS) {
    selectedPortId = curPort;
  }
  if (selectedPortId < 0 || selectedPortId >= WorldConst.NORMAL_PORTS) {
    selectedPortId = 0;
  }

  const goodsNames = getGoodsNames(ctx);
  const liquorNames = getLiquorNames(ctx);
  const priceRegionNames = getPriceRegionNames(ctx);
  const regionGroupNames = getRegionGroupNames(ctx);

  // ---------------- 顶部控制栏：常规港口搜索 ----------------
  const ctrl = document.createElement("div");
  ctrl.className = "uw2-exp-ctrl";
  const searchInp = document.createElement("input");
  searchInp.type = "text";
  searchInp.className = "uw2-input";
  searchInp.dataset.uw2Field = "ecoSearch";
  searchInp.placeholder = "搜索港口名或编号 (0..99)...";
  searchInp.value = search;
  ctrl.appendChild(searchInp);

  const split = document.createElement("div");
  split.className = "uw2-split narrow-left";

  // ---------------- 左侧：港口列表 (0..99) ----------------
  const listEl = document.createElement("div");
  listEl.className = "uw2-list-col uw2-exp-list";

  const renderPortList = () => {
    listEl.innerHTML = "";
    const kw = search.trim().toLowerCase();
    let count = 0;
    for (let pid = 0; pid < WorldConst.NORMAL_PORTS; pid++) {
      const name = getPortName(ctx, m, pid);
      if (kw && !name.toLowerCase().includes(kw) && !String(pid).includes(kw)) continue;
      count++;

      const p = m.port(pid);
      const eco = m.portEconomy(pid);
      const nat = p.region & PortRegion.OWNER_MASK;
      const natName = COUNTRY_NAMES[nat] ?? `国家#${nat}`;
      const avgPct = getAvgPricePct(eco);
      const isCurrent = pid === curPort;
      const isSelected = pid === selectedPortId;

      const row = document.createElement("button");
      row.type = "button";
      row.className = `uw2-row-card ${isSelected ? "selected" : ""}`;
      row.addEventListener("click", () => {
        selectedPortId = pid;
        hasPicked = true;
        refresh();
      });

      const textWrap = document.createElement("div");
      textWrap.className = "uw2-row-card-text";

      const main = document.createElement("div");
      main.className = "uw2-row-card-main";
      const nameSpan = document.createElement("span");
      nameSpan.style.fontWeight = "700";
      nameSpan.textContent = `#${pid} ${name}`;
      const natBadge = document.createElement("span");
      natBadge.className = `uw2-badge${nat >= 6 ? " muted" : ""}`;
      natBadge.textContent = natName;
      main.append(nameSpan, natBadge);
      if (isCurrent) {
        const curBadge = document.createElement("span");
        curBadge.className = "uw2-badge ok";
        curBadge.textContent = "当前";
        main.appendChild(curBadge);
      }

      const sub = document.createElement("div");
      sub.className = "uw2-slot-sub";
      sub.textContent = `商 ${eco.commerce} / 工 ${eco.industry} · 物价 ${avgPct}%`;

      textWrap.append(main, sub);
      row.appendChild(textWrap);
      listEl.appendChild(row);
    }

    if (count === 0) {
      const empty = document.createElement("div");
      empty.className = "uw2-tut-empty";
      empty.textContent = "未找到匹配的港口";
      listEl.appendChild(empty);
    }
  };

  searchInp.addEventListener("input", () => {
    search = searchInp.value;
    renderPortList();
  });

  renderPortList();

  // ---------------- 右侧：选中港口经济编辑 ----------------
  const rightPane = document.createElement("div");
  rightPane.className = "uw2-pane";

  const pid = selectedPortId;
  const portName = getPortName(ctx, m, pid);
  const p = m.port(pid);
  const eco = m.portEconomy(pid);
  const ecoExtra = getPortEcoExtra(eco);

  const commit = (msg: string) => {
    syncGameVisuals(ctx, msg);
    refresh();
  };

  const curNat = p.region & PortRegion.OWNER_MASK;
  const curNatName = COUNTRY_NAMES[curNat] ?? `国家#${curNat}`;
  const regionHex = `0x${p.region.toString(16).toUpperCase().padStart(2, "0")}`;
  const avgPricePct = getAvgPricePct(eco);

  // 0. 顶部摘要卡
  const summaryCard = document.createElement("div");
  summaryCard.className = "uw2-action-box uw2-fleet-summary";

  const summaryHead = document.createElement("div");
  summaryHead.className = "uw2-fleet-admiral";
  const summaryTitle = document.createElement("div");
  summaryTitle.className = "uw2-fleet-admiral-name";
  summaryTitle.textContent = `#${pid} ${portName}`;

  const summaryTags = document.createElement("div");
  summaryTags.className = "uw2-meta-tags";
  const ownerBadge = document.createElement("span");
  ownerBadge.className = `uw2-badge${curNat >= 6 ? " muted" : ""}`;
  ownerBadge.textContent = `所属国: ${curNatName}`;
  const regionBadge = document.createElement("span");
  regionBadge.className = "uw2-badge muted";
  regionBadge.textContent = `region ${regionHex}`;
  summaryTags.append(ownerBadge, regionBadge);
  if (pid === curPort) {
    const curBadge = document.createElement("span");
    curBadge.className = "uw2-badge ok";
    curBadge.textContent = "当前港口";
    summaryTags.appendChild(curBadge);
  }
  summaryHead.append(summaryTitle, summaryTags);

  const kpiGrid = document.createElement("div");
  kpiGrid.className = "uw2-fleet-kpi-grid";
  const kpis: Array<[string, string]> = [
    ["商业值 / 投资", `${eco.commerce} / ${eco.commerceInvest}`],
    ["工业值 / 投资", `${eco.industry} / ${eco.industryInvest}`],
    ["平均物价%", `${avgPricePct}%`],
  ];
  for (const [kLabel, kVal] of kpis) {
    const kpi = document.createElement("div");
    kpi.className = "uw2-fleet-kpi";
    const lblEl = document.createElement("span");
    lblEl.className = "uw2-fleet-kpi-label";
    lblEl.textContent = kLabel;
    const valEl = document.createElement("span");
    valEl.className = "uw2-fleet-kpi-val";
    valEl.textContent = kVal;
    kpi.append(lblEl, valEl);
    kpiGrid.appendChild(kpi);
  }
  summaryCard.append(summaryHead, kpiGrid);

  // 1. 基础与归属
  const baseCard = document.createElement("div");
  baseCard.className = "uw2-action-box";

  const baseHead = document.createElement("div");
  baseHead.className = "uw2-pane-title";
  baseHead.textContent = "基础与归属";

  const nationOpts = COUNTRY_NAMES.map((name, idx) => ({ value: idx, text: `${idx}: ${name}` }));
  const nationRow = makeInlineSelect("所属国家", curNat, nationOpts, nat => {
    p.region = (p.region & ~PortRegion.OWNER_MASK) | (nat & PortRegion.OWNER_MASK);
    commit(`已将 ${portName} 归属设为 ${COUNTRY_NAMES[nat] ?? nat}`);
  });

  const flagRow = document.createElement("div");
  flagRow.className = "uw2-chip-row";
  const allyLbl = document.createElement("label");
  allyLbl.className = "uw2-exp-check";
  const allyChk = document.createElement("input");
  allyChk.type = "checkbox";
  allyChk.checked = (p.region & PortRegion.IMPORTANT) !== 0;
  allyChk.addEventListener("change", () => {
    if (allyChk.checked) p.region |= PortRegion.IMPORTANT;
    else p.region &= ~PortRegion.IMPORTANT;
    commit(`已${allyChk.checked ? "开启" : "关闭"} ${portName} 同盟/翻倍收益标志`);
  });
  allyLbl.append(allyChk, document.createTextNode("同盟/双倍收益标志 (region bit3)"));
  flagRow.appendChild(allyLbl);

  const baseFields = document.createElement("div");
  baseFields.className = "uw2-exp-fields";
  baseFields.append(
    nationRow,
    makeNumEditor("商业值", eco.commerce, 0, 1000, v => {
      eco.commerce = v;
      commit(`${portName} 商业值已设为 ${v}`);
    }),
    makeNumEditor("商业投资", eco.commerceInvest, 0, GameConst.MAX_INVEST, v => {
      eco.commerceInvest = v;
      commit(`${portName} 商业投资已设为 ${v}`);
    }),
    makeNumEditor("工业值", eco.industry, 0, 1000, v => {
      eco.industry = v;
      commit(`${portName} 工业值已设为 ${v}`);
    }),
    makeNumEditor("工业投资", eco.industryInvest, 0, GameConst.MAX_INVEST, v => {
      eco.industryInvest = v;
      commit(`${portName} 工业投资已设为 ${v}`);
    }),
    makeNumEditor("造船剩余天数（255 = 没有在造）", ecoExtra.buildDays ?? 255, 0, 255, v => {
      eco.data.buildDays = v === 255 ? null : v;
      commit(`${portName} 造船剩余天数已设为 ${v}`);
    }),
    makeInlineSelect(
      "酒馆招牌酒",
      eco.liquor,
      liquorNames.map((name, idx) => ({ value: idx, text: `${idx}: ${name}` })),
      v => {
        eco.liquor = v;
        commit(`${portName} 酒馆招牌酒已设为 ${liquorNames[v] ?? v}`);
      },
    ),
    makeInlineSelect(
      "所属物价区",
      eco.priceRegion,
      priceRegionNames.map((name, idx) => ({ value: idx, text: `${idx}: ${name}` })),
      v => {
        eco.priceRegion = v;
        commit(`${portName} 所属物价区已设为 ${priceRegionNames[v] ?? v}`);
      },
    ),
    makeInlineSelect(
      "海域群组",
      eco.regionGroup,
      regionGroupNames.map((name, idx) => ({ value: idx, text: `${idx}: ${name}` })),
      v => {
        eco.regionGroup = v;
        commit(`${portName} 海域群组已设为 ${regionGroupNames[v] ?? v}`);
      },
    ),
  );

  baseCard.append(baseHead, flagRow, baseFields);

  // 2. 特产配置
  const specCard = document.createElement("div");
  specCard.className = "uw2-action-box";

  const specHead = document.createElement("div");
  specHead.className = "uw2-pane-title";
  specHead.textContent = "特产配置";

  const specOpts = [
    { value: null, text: "（无特产）" },
    ...goodsNames.map((name, idx) => ({ value: idx, text: `#${idx} ${name}` })),
  ];
  const specGoodRow = makeInlineSelect("特产商品", eco.specialtyGood, specOpts, v => {
    eco.specialtyGood = v;
    const gLabel = v === null ? "无" : (goodsNames[v] ?? `#${v}`);
    commit(`${portName} 特产商品已设为 ${gLabel}`);
  });

  const specFields = document.createElement("div");
  specFields.className = "uw2-exp-fields";
  specFields.append(
    specGoodRow,
    makeNumEditor("特产基准价", eco.specialtyBase, 0, 65535, v => {
      eco.specialtyBase = v;
      commit(`${portName} 特产基准价已设为 ${v}`);
    }),
    makeNumEditor("出现所需商业等级", eco.specialtyLevel, 0, 255, v => {
      eco.specialtyLevel = v;
      commit(`${portName} 特产出现商业等级已设为 ${v}`);
    }),
  );
  specCard.append(specHead, specFields);

  // 3. 6 国支持度 (总和必须为 100)
  const infCard = document.createElement("div");
  infCard.className = "uw2-action-box";

  let infSum = 0;
  for (let i = 0; i < 6; i++) infSum += eco.getInfluence(i);

  const infHeader = document.createElement("div");
  infHeader.className = "uw2-exp-inline";
  const infTitle = document.createElement("div");
  infTitle.className = "uw2-pane-title";
  infTitle.style.margin = "0";
  infTitle.textContent = "6 国支持度 (总和必须为 100)";
  const infBadge = document.createElement("span");
  infBadge.className = `uw2-badge ${infSum === 100 ? "ok" : "warn"}`;
  infBadge.textContent = `当前总和: ${infSum} / 100`;
  infHeader.append(infTitle, infBadge);

  const infFields = document.createElement("div");
  infFields.className = "uw2-exp-fields";
  for (let i = 0; i < 6; i++) {
    infFields.appendChild(
      makeNumEditor(COUNTRY_NAMES[i] ?? `国家#${i}`, eco.getInfluence(i), 0, 100, v => {
        eco.setInfluence(i, v);
        commit(`${portName} ${COUNTRY_NAMES[i]}支持度已设为 ${v}%`);
      }),
    );
  }

  const infBtns = document.createElement("div");
  infBtns.className = "uw2-chip-row";

  const balanceBtn = document.createElement("button");
  balanceBtn.type = "button";
  balanceBtn.className = "uw2-btn uw2-btn-primary";
  balanceBtn.textContent = "自动平衡至 100";
  balanceBtn.addEventListener("click", () => {
    const vals = Array.from({ length: 6 }, (_, i) => Math.max(0, Math.min(100, eco.getInfluence(i))));
    let diff = 100 - vals.reduce((a, b) => a + b, 0);
    if (diff !== 0) {
      const order = [0, 1, 2, 3, 4, 5].sort((a, b) => vals[b] - vals[a]);
      while (diff !== 0) {
        let progressed = false;
        for (const idx of order) {
          if (diff > 0 && vals[idx] < 100) {
            const step = Math.min(diff, 100 - vals[idx]);
            vals[idx] += step;
            diff -= step;
            progressed = true;
          } else if (diff < 0 && vals[idx] > 0) {
            const step = Math.min(-diff, vals[idx]);
            vals[idx] -= step;
            diff += step;
            progressed = true;
          }
          if (diff === 0) break;
        }
        if (!progressed) break;
      }
      for (let i = 0; i < 6; i++) eco.setInfluence(i, vals[i]);
    }
    commit(`${portName} 支持度已自动平衡至 100%`);
  });

  const ownerFullBtn = document.createElement("button");
  ownerFullBtn.type = "button";
  ownerFullBtn.className = "uw2-btn";
  ownerFullBtn.textContent = "全归属国 100%";
  ownerFullBtn.disabled = curNat >= 6;
  ownerFullBtn.addEventListener("click", () => {
    if (curNat >= 6) return;
    for (let i = 0; i < 6; i++) eco.setInfluence(i, i === curNat ? 100 : 0);
    commit(`${portName} 支持度已设为 ${COUNTRY_NAMES[curNat]} 100%`);
  });

  infBtns.append(balanceBtn, ownerFullBtn);
  infCard.append(infHeader, infFields, infBtns);

  // 4. 10 类商品物价指数 (显示 val + 50%)
  const priceCard = document.createElement("div");
  priceCard.className = "uw2-action-box";

  const priceHead = document.createElement("div");
  priceHead.className = "uw2-pane-title";
  priceHead.textContent = "10 类商品物价指数 (原始 0..100，显示为 +50%)";

  const priceFields = document.createElement("div");
  priceFields.className = "uw2-exp-fields";
  for (let k = 0; k < 10; k++) {
    const raw = eco.getPrices(k);
    priceFields.appendChild(
      makeNumEditor(`${GOOD_CATEGORY_NAMES[k]} (${raw + 50}%)`, raw, 0, 100, v => {
        eco.setPrices(k, v);
        commit(`${portName} ${GOOD_CATEGORY_NAMES[k]}物价已设为 ${v + 50}%`);
      }),
    );
  }

  const priceBtns = document.createElement("div");
  priceBtns.className = "uw2-chip-row";
  const presets: Array<[string, number]> = [
    ["全低价 (50%)", 0],
    ["全基准 (100%)", 50],
    ["全高价 (150%)", 100],
  ];
  for (const [label, rawVal] of presets) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "uw2-btn";
    btn.textContent = label;
    btn.addEventListener("click", () => {
      for (let k = 0; k < 10; k++) eco.setPrices(k, rawVal);
      commit(`${portName} 全部物价已设为 ${rawVal + 50}%`);
    });
    priceBtns.appendChild(btn);
  }
  priceCard.append(priceHead, priceFields, priceBtns);

  // 5. 道具店 4 格货架 (含夜市第 4 格)
  const shopCard = document.createElement("div");
  shopCard.className = "uw2-action-box";

  const shopHead = document.createElement("div");
  shopHead.className = "uw2-pane-title";
  shopHead.textContent = "道具店 4 格货架 (含夜市第 4 格)";

  const itemOpts = [
    { value: null, text: "（空）" },
    ...Array.from({ length: WorldConst.TOTAL_ITEMS }, (_, i) => ({
      value: i,
      text: getItemLabel(ctx, m, i),
    })),
  ];

  const shopList = document.createElement("div");
  shopList.className = "uw2-exp-fields";
  const slotLabels = ["常规货架 #1", "常规货架 #2", "常规货架 #3", "夜市货架 #4"];
  for (let s = 0; s < 4; s++) {
    shopList.appendChild(
      makeInlineSelect(slotLabels[s], eco.getShopItems(s), itemOpts, v => {
        eco.setShopItems(s, v);
        commit(`${portName} ${slotLabels[s]} 已设为 ${v === null ? "空" : getItemLabel(ctx, m, v)}`);
      }),
    );
  }
  shopCard.append(shopHead, shopList);

  // 6. 造船厂中古船缓存 & 物价区基准
  const extraCard = document.createElement("div");
  extraCard.className = "uw2-action-box";

  const extraHead = document.createElement("div");
  extraHead.className = "uw2-pane-title";
  extraHead.textContent = "造船厂中古船缓存 (最近 3 港) & 物价区基准";

  const cacheList = document.createElement("div");
  cacheList.className = "uw2-kv-list";
  for (let c = 0; c < 3; c++) {
    const cache = m.usedShipCache(c);
    const cachePort = cache.port;
    const portLabel = cachePort === null ? "空" : `#${cachePort} ${getPortName(ctx, m, cachePort)}`;
    const ships: string[] = [];
    for (let k = 0; k < 5; k++) {
      const st = cache.getShipTypes(k);
      if (st !== null) ships.push(getShipTypeName(ctx, m, st));
    }
    const row = document.createElement("div");
    row.className = "uw2-kv-row";
    const lbl = document.createElement("span");
    lbl.className = "uw2-kv-label";
    lbl.textContent = `缓存 #${c + 1} · ${portLabel}`;
    const val = document.createElement("span");
    val.className = `uw2-kv-val${ships.length ? "" : " uw2-kv-sub"}`;
    val.textContent = ships.length ? ships.join(" / ") : "无中古船";
    row.append(lbl, val);
    cacheList.appendChild(row);
  }

  const regionCtrl = document.createElement("div");
  regionCtrl.className = "uw2-chip-row";
  const toggleRegionBtn = document.createElement("button");
  toggleRegionBtn.type = "button";
  toggleRegionBtn.className = `uw2-btn${showRegionPrices ? " active" : ""}`;
  const curPriceRegName = priceRegionNames[eco.priceRegion] ?? `#${eco.priceRegion}`;
  toggleRegionBtn.textContent = showRegionPrices
    ? `收起物价区 ${curPriceRegName} 基准表`
    : `展开物价区 ${curPriceRegName} 基准表 (9 种可买商品)`;
  toggleRegionBtn.addEventListener("click", () => {
    showRegionPrices = !showRegionPrices;
    refresh();
  });
  regionCtrl.appendChild(toggleRegionBtn);

  extraCard.append(extraHead, cacheList, regionCtrl);

  if (showRegionPrices) {
    const regIdx = Math.max(0, Math.min(12, eco.priceRegion));
    const rp = m.regionPrice(regIdx);
    const rpList = document.createElement("div");
    rpList.className = "uw2-exp-ctrl";

    const buyGoodOpts = [
      { value: null, text: "（无）" },
      ...goodsNames.map((name, idx) => ({ value: idx, text: `#${idx} ${name}` })),
    ];

    for (let k = 0; k < 9; k++) {
      const slotWrap = document.createElement("div");
      slotWrap.className = "uw2-exp-ctrl";
      if (k > 0) {
        slotWrap.style.cssText = "padding-top:8px;border-top:1px solid rgba(154,119,56,0.2);";
      }
      const numRow = document.createElement("div");
      numRow.className = "uw2-exp-fields";
      numRow.append(
        makeNumEditor(`买价基准 #${k + 1}`, rp.getBuyBase(k), 0, 65535, v => {
          rp.setBuyBase(k, v);
          commit(`物价区 #${regIdx} 槽位 #${k + 1} 买价基准已设为 ${v}`);
        }),
        makeNumEditor(`所需商业等级 #${k + 1}`, rp.getBuyLevels(k), 0, 255, v => {
          rp.setBuyLevels(k, v);
          commit(`物价区 #${regIdx} 槽位 #${k + 1} 所需商业等级已设为 ${v}`);
        }),
      );
      slotWrap.append(
        makeInlineSelect(`可买商品 #${k + 1}`, rp.getBuyGoods(k), buyGoodOpts, v => {
          rp.setBuyGoods(k, v);
          commit(`物价区 #${regIdx} 槽位 #${k + 1} 商品已更新`);
        }),
        numRow,
      );
      rpList.appendChild(slotWrap);
    }
    extraCard.appendChild(rpList);
  }

  rightPane.append(summaryCard, baseCard, specCard, infCard, priceCard, shopCard, extraCard);
  split.append(listEl, rightPane);
  root.append(ctrl, split);
}
