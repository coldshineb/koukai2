// ui/expedition/diplomacy_and_debug_tabs.ts — 航海统筹面板：国家外交/酒吧女郎/住宅国王 + 天时探索/NPC舰队/高危调试
import {
  GameConst,
  NobleFlag,
  OptionFlag,
  ShipSlotFlag,
  TreatyFlag,
  WorkDS,
} from "../../model/flags.ts";
import {
  WorldConst,
  clearExploreMap,
  clearTradeLogsBuffer,
  collectTradeLogEntries,
  getSeaEnv,
  getWorkState,
  isWorldCellExplored,
  revealEntireWorldMap,
  setDaysAtSea,
  setExploreUnrep,
  setSeaCooldown,
  setWindCurrent,
} from "../../model/world_helpers.ts";
import {
  COUNTRY_NAMES,
  DIR_LABELS,
  PIRATE_RANK_NAMES,
  WEATHER_NAMES,
  decText,
  formatGameClock,
  formatLatLon,
  getGoodsNames,
  getPersonName,
  getPortName,
  getShipTypeName,
  makeChipRow,
  makeNumEditor,
  syncGameVisuals,
} from "./shared.ts";

type DiplomacySubTab = "countries" | "barmaids" | "nobles";
type DebugSubTab = "time_explore" | "npc_fleets" | "readonly_debug";

const tabState = {
  dipSub: "countries" as DiplomacySubTab,
  selectedCountry: 0,
  barmaidSearch: "",
  debugSub: "time_explore" as DebugSubTab,
  fleetOnlyActive: true,
  selectedFleetId: 1,
  logSearch: "",
  logTypeFilter: "all",
  unlockDangerDebug: false,
};

const NOBLE_KIND_LABELS: Record<number, string> = {
  0: "收藏家",
  1: "制图",
  2: "测量校",
  3: "砲术校",
  255: "国王",
};

function makeCheckbox(label: string, checked: boolean, onChange: (val: boolean) => void): HTMLLabelElement {
  const lbl = document.createElement("label");
  lbl.className = "uw2-exp-check";
  const inp = document.createElement("input");
  inp.type = "checkbox";
  inp.checked = checked;
  inp.addEventListener("change", () => onChange(inp.checked));
  const span = document.createElement("span");
  span.textContent = label;
  lbl.append(inp, span);
  return lbl;
}

const FLEET_MISSION_NAMES: Record<number, string> = {
  0: "0: 回母港/待命",
  1: "1: 港口投资",
  2: "2: 采购贸易",
  3: "3: 袭击港口(必战)",
  4: "4: 追击主角(必战)",
  5: "5: 交战/追击敌舰队",
  6: "6: 巡逻/追击目标",
  7: "7: 护航/特殊(免召回)",
  8: "8: 援护本国舰队",
  9: "9: 返航回母港",
  10: "10: 特殊/探索任务",
  11: "11: 敌对拦截(必战)",
};

function makeSelectField(
  label: string,
  options: Array<[number, string]>,
  current: number,
  onCommit: (val: number) => void,
): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "uw2-exp-inline";
  const lbl = document.createElement("span");
  lbl.style.cssText = "font-size:12.5px;font-weight:600;white-space:nowrap;flex-shrink:0;";
  lbl.textContent = label;
  const sel = document.createElement("select");
  sel.className = "uw2-input uw2-exp-sel-inline";
  let hasCurrent = false;
  for (const [val, text] of options) {
    const opt = document.createElement("option");
    opt.value = String(val);
    opt.textContent = text;
    if (val === current) hasCurrent = true;
    sel.appendChild(opt);
  }
  if (!hasCurrent) {
    const opt = document.createElement("option");
    opt.value = String(current);
    opt.textContent = `#${current}`;
    sel.appendChild(opt);
  }
  sel.value = String(current);
  sel.addEventListener("change", () => onCommit(Number(sel.value) || 0));
  wrap.append(lbl, sel);
  return wrap;
}

function makeSectionCard(title: string): { card: HTMLElement; body: HTMLElement } {
  const card = document.createElement("div");
  card.className = "uw2-action-box";
  const head = document.createElement("div");
  head.className = "uw2-pane-title";
  head.textContent = title;
  const body = document.createElement("div");
  body.style.cssText = "display:flex;flex-direction:column;gap:8px;";
  card.append(head, body);
  return { card, body };
}

function makeBtn(
  text: string,
  onClick: () => void,
  variant: boolean | "primary" | "danger" = false,
): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  const extra =
    variant === true || variant === "primary"
      ? " uw2-btn-primary"
      : variant === "danger"
        ? " uw2-btn-danger"
        : "";
  btn.className = `uw2-btn${extra}`;
  btn.textContent = text;
  btn.addEventListener("click", onClick);
  return btn;
}

type BadgeVariant = "" | "ok" | "warn" | "muted" | "dim";

function makeBadge(text: string, variant: BadgeVariant = ""): HTMLSpanElement {
  const badge = document.createElement("span");
  badge.className = variant ? `uw2-badge ${variant}` : "uw2-badge";
  badge.textContent = text;
  return badge;
}

function makeKpiGrid(items: Array<{ label: string; val: string; danger?: boolean }>): HTMLElement {
  const grid = document.createElement("div");
  grid.className = "uw2-fleet-kpi-grid";
  for (const kpi of items) {
    const cell = document.createElement("div");
    cell.className = "uw2-fleet-kpi";
    const lbl = document.createElement("span");
    lbl.className = "uw2-fleet-kpi-label";
    lbl.textContent = kpi.label;
    const val = document.createElement("span");
    val.className = kpi.danger ? "uw2-fleet-kpi-val is-danger" : "uw2-fleet-kpi-val";
    val.textContent = kpi.val;
    cell.append(lbl, val);
    grid.appendChild(cell);
  }
  return grid;
}

function makeSummaryBox(
  title: string,
  badges: HTMLSpanElement[],
  kpis: Array<{ label: string; val: string; danger?: boolean }>,
): HTMLElement {
  const box = document.createElement("div");
  box.className = "uw2-action-box uw2-fleet-summary";

  const admiral = document.createElement("div");
  admiral.className = "uw2-fleet-admiral";
  const nameEl = document.createElement("div");
  nameEl.className = "uw2-fleet-admiral-name";
  nameEl.textContent = title;
  admiral.appendChild(nameEl);

  if (badges.length > 0) {
    const tags = document.createElement("div");
    tags.className = "uw2-meta-tags";
    tags.append(...badges);
    admiral.appendChild(tags);
  }

  box.append(admiral, makeKpiGrid(kpis));
  return box;
}

function makeKvRow(label: string, val: string, valVariant: "" | "is-gold" | "is-warn" | "is-danger" = ""): HTMLElement {
  const row = document.createElement("div");
  row.className = "uw2-kv-row";
  const lblEl = document.createElement("span");
  lblEl.className = "uw2-kv-label";
  lblEl.textContent = label;
  const valEl = document.createElement("span");
  valEl.className = valVariant ? `uw2-kv-val ${valVariant}` : "uw2-kv-val";
  valEl.textContent = val;
  row.append(lblEl, valEl);
  return row;
}

function countActiveShips(fl: any): number {
  let count = 0;
  for (let k = 0; k < GameConst.FLEET_SHIPS; k++) {
    if ((fl.shipSlot(k).flags & ShipSlotFlag.ACTIVE) !== 0) count++;
  }
  return count;
}

function formatTradeLogDate(dateWord: number): string {
  const d = Math.trunc(dateWord / 31);
  const mon = Math.trunc(d / 12);
  return `${mon + 1501}年${(d % 12) + 1}月${(dateWord % 31) + 1}日`;
}

function describeTradeLog(ctx: any, m: any, e: any, goodsNames: string[]): string {
  const t = e.type;
  if (t === 0 || t === 1) {
    const portName = getPortName(ctx, m, e.argU8(2));
    return `${t === 0 ? "商业投资" : "工业投资"} · 港口: ${portName} · 金额: ${e.argU16(0)}`;
  }
  if (t === 2) {
    const v = e.argU16(0);
    const nation = COUNTRY_NAMES[Math.trunc(v / 10)] ?? `势力#${Math.trunc(v / 10)}`;
    return `海战战报 · ${nation} (${v}) · 参数: ${e.argU16(2)}`;
  }
  if (t === 9) {
    return `发现/入港 · ${getPortName(ctx, m, e.argU8(0))}`;
  }
  if (t === 12) {
    const gid = e.argU16(0);
    const gName = goodsNames[gid] ?? `商品#${gid}`;
    return `贸易成交 · ${gName} · 盈亏/额: ${e.argI32HiLo(2)} · 数量: ${e.argU16(6)}`;
  }
  return `日志#${t} · ${e.argU16(0)} / ${e.argU16(2)} / ${e.argU16(4)} / ${e.argU16(6)}`;
}

// ==================== 1. 国家外交 / 酒吧女郎 / 住宅与国王 ====================

export function renderDiplomacyTab(root: HTMLElement, ctx: any, refresh: () => void): void {
  const m = ctx.state.model;

  const subChips = makeChipRow<DiplomacySubTab>(
    [
      ["countries", "国家外交"],
      ["barmaids", "酒吧女郎"],
      ["nobles", "住宅与国王"],
    ],
    tabState.dipSub,
    val => {
      tabState.dipSub = val;
      refresh();
    },
  );
  root.appendChild(subChips);

  if (tabState.dipSub === "countries") {
    renderCountriesSub(root, ctx, m, refresh);
  } else if (tabState.dipSub === "barmaids") {
    renderBarmaidsSub(root, ctx, m, refresh);
  } else {
    renderNoblesSub(root, ctx, m, refresh);
  }
}

function renderCountriesSub(root: HTMLElement, ctx: any, m: any, refresh: () => void): void {
  const srcId = Math.max(0, Math.min(6, tabState.selectedCountry));
  const c = m.country(srcId);

  const nationChips = makeChipRow<string>(
    COUNTRY_NAMES.map((name, i) => [String(i), `${i}: ${name}`]),
    String(srcId),
    val => {
      tabState.selectedCountry = Number(val);
      refresh();
    },
  );
  root.appendChild(nationChips);

  const portOpts: Array<[number, string]> = Array.from({ length: 100 }, (_, i) => [
    i,
    `${i}: ${getPortName(ctx, m, i)}`,
  ]);
  const shipOpts: Array<[number, string]> = Array.from({ length: 25 }, (_, t) => {
    const nm = decText(ctx, m.ship(40 + t).nameBytes) || `船型#${t}`;
    return [t, `${t}: ${nm}`];
  });

  const { card: infoCard, body: infoBody } = makeSectionCard(
    `${COUNTRY_NAMES[srcId]} (#${srcId}) 国家参数`,
  );
  const capitalRow = makeSelectField("首都港口", portOpts, c.capitalPort, v => {
    c.capitalPort = v;
    syncGameVisuals(ctx, "已更新首都港口");
    refresh();
  });
  const aidShipRow = makeSelectField("援助船型", shipOpts, c.aidShipType, v => {
    c.aidShipType = v;
    syncGameVisuals(ctx, "已更新援助船型");
    refresh();
  });

  const fields = document.createElement("div");
  fields.className = "uw2-exp-fields";
  fields.append(
    capitalRow,
    aidShipRow,
    makeNumEditor("国力/收益", c.power, 0, 65535, v => {
      c.power = v;
      syncGameVisuals(ctx, "已更新国力");
      refresh();
    }),
    makeNumEditor("资金援助 (千)", c.aidMoneyK, 0, 255, v => {
      c.aidMoneyK = v;
      syncGameVisuals(ctx, "已更新资金援助");
      refresh();
    }),
    makeNumEditor("援助船数", c.aidShipCount, 0, 255, v => {
      c.aidShipCount = v;
      syncGameVisuals(ctx, "已更新援助船数");
      refresh();
    }),
  );

  const quickRow = document.createElement("div");
  quickRow.className = "uw2-chip-row";
  quickRow.append(
    makeBtn("全势力友好 100", () => {
      for (let k = 0; k < 7; k++) {
        if (k !== srcId) c.setRelations(k, 100);
      }
      syncGameVisuals(ctx, `${COUNTRY_NAMES[srcId]} 对外友好度已全部设为 100`);
      refresh();
    }, true),
    makeBtn("解除所有封锁", () => {
      for (let k = 0; k < 7; k++) {
        c.setTreaties(k, c.getTreaties(k) & ~TreatyFlag.BLOCKADE);
      }
      syncGameVisuals(ctx, `${COUNTRY_NAMES[srcId]} 已解除全部封锁`);
      refresh();
    }),
    makeBtn("与主角国同盟", () => {
      const heroNation = m.heroPerson().face & 0x0f;
      if (heroNation < 0 || heroNation >= 7) return;
      if (heroNation === srcId) {
        ctx?.shell?.showToast?.("当前所选即为主角所属国");
        return;
      }
      c.setTreaties(heroNation, (c.getTreaties(heroNation) | TreatyFlag.ALLY) & ~TreatyFlag.BLOCKADE);
      const hc = m.country(heroNation);
      hc.setTreaties(srcId, (hc.getTreaties(srcId) | TreatyFlag.ALLY) & ~TreatyFlag.BLOCKADE);
      syncGameVisuals(ctx, `${COUNTRY_NAMES[srcId]} 已与 ${COUNTRY_NAMES[heroNation]} 结盟`);
      refresh();
    }),
  );
  infoBody.append(fields, quickRow);
  root.appendChild(infoCard);

  const { card: matCard, body: matBody } = makeSectionCard("外交关系与条约矩阵");
  const list = document.createElement("div");
  list.className = "uw2-list-col";
  for (let k = 0; k < 7; k++) {
    if (k === srcId) continue;
    const row = document.createElement("div");
    row.className = "uw2-slot-card";

    const label = document.createElement("span");
    label.className = "uw2-kv-label";
    label.textContent = `${k}: ${COUNTRY_NAMES[k]}`;

    const ctrls = document.createElement("div");
    ctrls.className = "uw2-exp-inline";
    const relEd = makeNumEditor("友好", c.getRelations(k), 0, 100, v => {
      c.setRelations(k, v);
      syncGameVisuals(ctx, "已更新友好度");
      refresh();
    });
    const treaties = c.getTreaties(k);
    const allyChk = makeCheckbox("同盟", (treaties & TreatyFlag.ALLY) !== 0, on => {
      const cur = c.getTreaties(k);
      c.setTreaties(k, on ? cur | TreatyFlag.ALLY : cur & ~TreatyFlag.ALLY);
      syncGameVisuals(ctx, "已更新同盟状态");
      refresh();
    });
    const blkChk = makeCheckbox("封锁", (treaties & TreatyFlag.BLOCKADE) !== 0, on => {
      const cur = c.getTreaties(k);
      c.setTreaties(k, on ? cur | TreatyFlag.BLOCKADE : cur & ~TreatyFlag.BLOCKADE);
      syncGameVisuals(ctx, "已更新封锁状态");
      refresh();
    });
    ctrls.append(relEd, allyChk, blkChk);
    row.append(label, ctrls);
    list.appendChild(row);
  }
  matBody.appendChild(list);
  root.appendChild(matCard);
}

function renderBarmaidsSub(root: HTMLElement, ctx: any, m: any, refresh: () => void): void {
  const ctrl = document.createElement("div");
  ctrl.className = "uw2-exp-inline";

  const search = document.createElement("input");
  search.type = "text";
  search.className = "uw2-input";
  search.dataset.uw2Field = "barmaidSearch";
  search.placeholder = "搜索女郎姓名、港口或编号 (0..29)";
  search.value = tabState.barmaidSearch;

  const maxBtn = makeBtn("全部女郎好感 100", () => {
    for (let i = 0; i < 30; i++) m.barmaid(i).affection = 100;
    syncGameVisuals(ctx, "全部 30 位酒吧女郎好感度已设为 100");
    refresh();
  }, true);

  ctrl.append(search, maxBtn);
  root.appendChild(ctrl);

  const list = document.createElement("div");
  list.className = "uw2-list-col";
  const renderBarmaidList = () => {
    list.innerHTML = "";
    const q = tabState.barmaidSearch.trim().toLowerCase();

    for (let i = 0; i < 30; i++) {
      const bm = m.barmaid(i);
      const name = decText(ctx, bm.nameBytes) || `女郎 #${i}`;
      const portName = getPortName(ctx, m, bm.port);
      if (q && !name.toLowerCase().includes(q) && !portName.toLowerCase().includes(q) && !String(i).includes(q)) {
        continue;
      }

      const row = document.createElement("div");
      row.className = "uw2-action-box";

      const head = document.createElement("div");
      head.className = "uw2-info-head-row";
      const title = document.createElement("div");
      title.className = "uw2-row-card-main";
      const nameEl = document.createElement("strong");
      nameEl.textContent = `#${i} ${name}`;
      const portBadge = makeBadge(`${portName} (${bm.port})`);
      const questText =
        bm.quest === 255
          ? "无委托"
          : `国家: ${COUNTRY_NAMES[bm.quest & 0x0f] ?? `势力#${bm.quest & 0x0f}`} · 类型: ${bm.quest >> 4} (剩${bm.questDays}天)`;
      const questBadge = makeBadge(questText, bm.quest === 255 ? "muted" : "ok");
      title.append(nameEl, portBadge, questBadge);
      head.appendChild(title);

      const questOpts: Array<[number, string]> = [
        [255, "无委托 (255)"],
        ...COUNTRY_NAMES.map((cn, idx) => [idx, `国家舰队调查: ${cn} (${idx})`] as [number, string]),
      ];

      const questRow = makeSelectField("委托编码 (255=无)", questOpts, bm.quest, v => {
        bm.quest = v;
        syncGameVisuals(ctx, `已更新 ${name} 委托`);
        renderBarmaidList();
      });

      const fields = document.createElement("div");
      fields.className = "uw2-exp-fields";
      fields.style.width = "100%";
      fields.append(
        questRow,
        makeNumEditor("芳龄", bm.age, 0, 99, v => {
          bm.age = v;
          syncGameVisuals(ctx, `已更新 ${name} 芳龄`);
          renderBarmaidList();
        }),
        makeNumEditor("好感", bm.affection, 0, 100, v => {
          bm.affection = v;
          syncGameVisuals(ctx, `已更新 ${name} 好感度`);
          renderBarmaidList();
        }),
        makeNumEditor("剩余天数", bm.questDays, 0, 255, v => {
          bm.questDays = v;
          syncGameVisuals(ctx, `已更新 ${name} 委托天数`);
          renderBarmaidList();
        }),
      );

      const checks = document.createElement("div");
      checks.className = "uw2-chip-row";
      checks.append(
        makeCheckbox("当前在店 (flags bit3)", (bm.flags & 0x08) !== 0, on => {
          bm.flags = on ? bm.flags | 0x08 : bm.flags & ~0x08;
          syncGameVisuals(ctx, `已更新 ${name} 在店状态`);
          renderBarmaidList();
        }),
        makeCheckbox("已登场激活 (flags bit6)", (bm.flags & 0x40) !== 0, on => {
          bm.flags = on ? bm.flags | 0x40 : bm.flags & ~0x40;
          syncGameVisuals(ctx, `已更新 ${name} 登场状态`);
          renderBarmaidList();
        }),
        makeBtn("清除当前委托", () => {
          bm.quest = 255;
          bm.questDays = 255;
          syncGameVisuals(ctx, `已清除 ${name} 当前委托`);
          renderBarmaidList();
        }),
      );

      row.append(head, checks, fields);
      list.appendChild(row);
    }
  };
  let barmaidIme = false;
  search.addEventListener("compositionstart", () => { barmaidIme = true; });
  search.addEventListener("compositionend", () => { barmaidIme = false; tabState.barmaidSearch = search.value; renderBarmaidList(); });
  search.addEventListener("input", () => {
    tabState.barmaidSearch = search.value;
    if (!barmaidIme) renderBarmaidList();
  });
  renderBarmaidList();
  root.appendChild(list);
}

function renderNoblesSub(root: HTMLElement, ctx: any, m: any, refresh: () => void): void {
  const maxIdx = m.isGaiden ? 21 : 19;
  const list = document.createElement("div");
  list.className = "uw2-list-col";

  for (let i = 0; i <= maxIdx; i++) {
    const nb = m.noble(i);
    const name = decText(ctx, nb.nameBytes) || `人物 #${i}`;
    const kindLabel = NOBLE_KIND_LABELS[nb.kind] ?? `类型(${nb.kind})`;
    const portName = getPortName(ctx, m, nb.port);

    const row = document.createElement("div");
    row.className = "uw2-slot-card";
    row.style.flexWrap = "wrap";

    const title = document.createElement("div");
    title.className = "uw2-row-card-main";
    const nameEl = document.createElement("strong");
    nameEl.textContent = `#${i} ${name}`;
    const kindBadge = makeBadge(kindLabel, nb.kind === 255 ? "warn" : "ok");
    const portBadge = makeBadge(portName, "muted");
    title.append(nameEl, kindBadge, portBadge);

    const ctrls = document.createElement("div");
    ctrls.className = "uw2-exp-inline";
    ctrls.style.flexWrap = "wrap";
    ctrls.append(
      makeNumEditor("酬金等级", nb.flags & NobleFlag.REWARD_MASK, 0, 3, v => {
        nb.flags = (nb.flags & ~NobleFlag.REWARD_MASK) | (v & NobleFlag.REWARD_MASK);
        syncGameVisuals(ctx, `已更新 ${name} 酬金等级`);
        refresh();
      }),
      makeCheckbox("已签约 (CONTRACTED)", (nb.flags & NobleFlag.CONTRACTED) !== 0, on => {
        nb.flags = on ? nb.flags | NobleFlag.CONTRACTED : nb.flags & ~NobleFlag.CONTRACTED;
        syncGameVisuals(ctx, `已更新 ${name} 签约状态`);
        refresh();
      }),
    );

    row.append(title, ctrls);
    list.appendChild(row);
  }
  root.appendChild(list);
}

// ==================== 2. 天时与探索 / NPC 舰队 / 高危调试 ====================

export function renderWorldDebugTab(root: HTMLElement, ctx: any, refresh: () => void): void {
  const m = ctx.state.model;

  const subChips = makeChipRow<DebugSubTab>(
    [
      ["time_explore", "天时与探索"],
      ["npc_fleets", "他国舰队"],
      ["readonly_debug", "日志·剧本·模板(只读/调试)"],
    ],
    tabState.debugSub,
    val => {
      tabState.debugSub = val;
      refresh();
    },
  );
  root.appendChild(subChips);

  if (tabState.debugSub === "time_explore") {
    renderTimeExploreSub(root, ctx, m, refresh);
  } else if (tabState.debugSub === "npc_fleets") {
    renderNpcFleetsSub(root, ctx, m, refresh);
  } else {
    renderReadonlyDebugSub(root, ctx, m, refresh);
  }
}

function renderTimeExploreSub(root: HTMLElement, ctx: any, m: any, refresh: () => void): void {
  const g = m.globals;

  const syncRtDateTime = () => {
    if (ctx.rt) {
      ctx.rt.year = g.year;
      ctx.rt.month = g.month;
      ctx.rt.day = g.day;
      ctx.rt.time = g.time;
    }
  };

  // 日期与时刻
  const { card: dateCard, body: dateBody } = makeSectionCard(
    `日期与时刻 (当前 ${1501 + g.year}年 ${g.month + 1}月 ${g.day + 1}日 · ${formatGameClock(g.time)})`,
  );
  const dateFields = document.createElement("div");
  dateFields.className = "uw2-exp-fields";
  dateFields.append(
    makeNumEditor(`年份 (1501+${g.year})`, g.year, 0, 255, v => {
      g.year = v;
      syncRtDateTime();
      syncGameVisuals(ctx, `已设为 ${1501 + v} 年`);
      refresh();
    }),
    makeNumEditor("月份 (1..12)", g.month + 1, 1, 12, v => {
      g.month = v - 1;
      syncRtDateTime();
      syncGameVisuals(ctx, `已设为 ${v} 月`);
      refresh();
    }),
    makeNumEditor("日期 (1..31)", g.day + 1, 1, 31, v => {
      g.day = v - 1;
      syncRtDateTime();
      syncGameVisuals(ctx, `已设为 ${v} 日`);
      refresh();
    }),
    makeNumEditor(`时刻 ${formatGameClock(g.time)} (0..71)`, g.time, 0, 71, v => {
      g.time = v;
      syncRtDateTime();
      syncGameVisuals(ctx, `已设为时刻 ${formatGameClock(v)} (${v})`);
      refresh();
    }),
  );
  dateBody.appendChild(dateFields);
  root.appendChild(dateCard);

  // 海象与冷却
  const seaEnv = getSeaEnv(m);
  const { card: seaCard, body: seaBody } = makeSectionCard("海象与冷却");
  const weatherOpts: Array<[number, string]> = WEATHER_NAMES.map((w, i) => [i, `${i}: ${w}`]);
  const dirOpts: Array<[number, string]> = DIR_LABELS.map((d, i) => [i, `${i}: ${d}`]);
  const weatherRow = makeSelectField("天候", weatherOpts, g.weather, v => {
    g.weather = v;
    syncGameVisuals(ctx, `已切换天候为 ${WEATHER_NAMES[v] ?? v}`);
    refresh();
  });
  const curDirRow = makeSelectField("海流方向", dirOpts, seaEnv.curDir, dir => {
    const cur = getSeaEnv(m);
    setWindCurrent(m, ((dir & 7) << 3) | (cur.curStr & 7));
    syncGameVisuals(ctx, `已更新海流方向为 ${DIR_LABELS[dir] ?? dir}`);
    refresh();
  });
  const seaFields = document.createElement("div");
  seaFields.className = "uw2-exp-fields";
  seaFields.append(
    weatherRow,
    curDirRow,
    makeNumEditor("海流强度 (0..7)", seaEnv.curStr, 0, 7, str => {
      const cur = getSeaEnv(m);
      setWindCurrent(m, ((cur.curDir & 7) << 3) | (str & 7));
      syncGameVisuals(ctx, `已更新海流强度为 ${str}`);
      refresh();
    }),
    makeNumEditor("出航天数", g.daysAtSea, 0, 255, v => {
      setDaysAtSea(m, v);
      syncGameVisuals(ctx, "已更新出航天数");
      refresh();
    }),
    makeNumEditor("暴风雨冷却天数", g.cooldown10a6, 0, 255, v => {
      setSeaCooldown(m, v);
      syncGameVisuals(ctx, "已更新暴风雨冷却天数");
      refresh();
    }),
  );

  const dailyRow = document.createElement("div");
  dailyRow.className = "uw2-chip-row";
  const dailyHex = makeBadge(`每日标志: 0x${g.dailyFlags.toString(16).padStart(2, "0")}`);
  dailyRow.append(
    dailyHex,
    makeCheckbox("bit1: 今日造船厂被拒", (g.dailyFlags & 0x02) !== 0, on => {
      g.dailyFlags = on ? g.dailyFlags | 0x02 : g.dailyFlags & ~0x02;
      syncGameVisuals(ctx, "已更新每日造船厂冷却标志");
      refresh();
    }),
    makeCheckbox("bit6: 今日女郎见闻已探听", (g.dailyFlags & 0x40) !== 0, on => {
      g.dailyFlags = on ? g.dailyFlags | 0x40 : g.dailyFlags & ~0x40;
      syncGameVisuals(ctx, "已更新每日女郎探听标志");
      refresh();
    }),
    makeBtn("重置每日冷却", () => {
      g.dailyFlags = 0;
      syncGameVisuals(ctx, "已重置每日冷却标志");
      refresh();
    }),
  );

  seaBody.append(seaFields, dailyRow);
  root.appendChild(seaCard);

  // OptionFlag 位开关
  const { card: optCard, body: optBody } = makeSectionCard("环境与全局标志位");
  const optRow = document.createElement("div");
  optRow.className = "uw2-chip-row";
  const optList: Array<[number, string]> = [
    [OptionFlag.ANIMATION, "窗口与转场动画 (0x01)"],
    [OptionFlag.ENDING_READY, "结局尚未触发 (0x02)"],
    [OptionFlag.BGM, "背景音乐 BGM (0x04)"],
    [OptionFlag.SFX, "效果音 SFX (0x08)"],
    [OptionFlag.SCENARIO, "主角专属剧本 (0x40)"],
  ];
  for (const [bit, label] of optList) {
    optRow.appendChild(
      makeCheckbox(label, (g.options & bit) !== 0, on => {
        g.options = on ? g.options | bit : g.options & ~bit;
        syncGameVisuals(ctx, "已更新全局标志位");
        refresh();
      }),
    );
  }
  optBody.appendChild(optRow);
  root.appendChild(optCard);

  // 外传专有状态
  if (m.isGaiden) {
    const ext = m.gaidenExt;
    const { card: gCard, body: gBody } = makeSectionCard("外传专有状态 (Gaiden)");
    const pirateRankOpts: Array<[number, string]> = PIRATE_RANK_NAMES.map((n, i) => [i, `${i}: ${n}`]);
    const rankRow = makeSelectField("海盗爵位", pirateRankOpts, ext.pirateRank, v => {
      ext.pirateRank = v;
      syncGameVisuals(ctx, `已更新海盗爵位为 ${PIRATE_RANK_NAMES[v] ?? v}`);
      refresh();
    });
    const gFields = document.createElement("div");
    gFields.className = "uw2-exp-fields";
    gFields.append(
      rankRow,
      makeNumEditor("沃尔夫火药事件标记", ext.wolfGunpowderFlag, 0, 255, v => {
        ext.wolfGunpowderFlag = v;
        syncGameVisuals(ctx, "已更新沃尔夫火药事件标记");
        refresh();
      }),
      makeNumEditor("累计上缴金块", ext.tributeTotal, 0, 0x7fffffff, v => {
        ext.tributeTotal = v;
        syncGameVisuals(ctx, "已更新累计上缴金块");
        refresh();
      }),
    );
    const gChecks = document.createElement("div");
    gChecks.className = "uw2-chip-row";
    gChecks.append(
      makeCheckbox("外传结局待触发标记", ext.endingReadyFlag !== 0, on => {
        ext.endingReadyFlag = on ? 1 : 0;
        syncGameVisuals(ctx, "已更新外传结局待触发标记");
        refresh();
      }),
    );
    gBody.append(gFields, gChecks);
    root.appendChild(gCard);
  }

  // 世界地图探索度
  const exploreTotal = m.st.u16(WorkDS.EXPLORE_TOTAL);
  const exploreUnrep = m.st.u16(WorkDS.EXPLORE_UNREP);
  const explorePct = Math.min(100, (exploreTotal / 4050) * 100).toFixed(1);
  const expSummary = makeSummaryBox(
    "世界地图探索度",
    [
      makeBadge(
        exploreTotal >= 4050 ? "已全开" : "探索中",
        exploreTotal >= 4050 ? "ok" : "muted",
      ),
      makeBadge(`未报告 ${exploreUnrep}`, exploreUnrep > 0 ? "warn" : "dim"),
    ],
    [
      { label: "已探索总格数", val: String(exploreTotal) },
      { label: "未报告格数", val: String(exploreUnrep) },
      { label: "完成度 %", val: `${explorePct}%` },
    ],
  );
  const { card: expCard, body: expBody } = makeSectionCard("探索地图缩略图与操作");

  const canvas = document.createElement("canvas");
  canvas.width = 270;
  canvas.height = 72;
  canvas.style.cssText =
    "width:270px;height:72px;border:1px solid rgba(154,119,56,0.55);border-radius:4px;background:#1e293b;image-rendering:pixelated;";
  const c2d = canvas.getContext("2d");
  if (c2d) {
    c2d.fillStyle = "#1e293b";
    c2d.fillRect(0, 0, 270, 72);
    for (let row = 0; row < 45; row++) {
      const y0 = Math.floor((row * 72) / 45);
      const y1 = Math.max(y0 + 1, Math.floor(((row + 1) * 72) / 45));
      for (let col = 0; col < 90; col++) {
        if (isWorldCellExplored(m, col, row)) {
          c2d.fillStyle = "#e6b85c";
          c2d.fillRect(col * 3, y0, 3, y1 - y0);
        }
      }
    }
  }

  const expCtrls = document.createElement("div");
  expCtrls.className = "uw2-chip-row";
  expCtrls.append(
    makeBtn("一键全开世界地图", () => {
      revealEntireWorldMap(m);
      syncGameVisuals(ctx, "已全开世界探索地图");
      refresh();
    }, "primary"),
    makeBtn("清零未报告格数", () => {
      setExploreUnrep(m, 0);
      syncGameVisuals(ctx, "已清零未报告探索格数");
      refresh();
    }),
    makeBtn("重置探索迷雾", () => {
      clearExploreMap(m);
      syncGameVisuals(ctx, "已重置世界探索迷雾");
      refresh();
    }, "danger"),
    makeNumEditor("未报告格数 (EXPLORE_UNREP)", exploreUnrep, 0, 4000, v => {
      setExploreUnrep(m, v);
      syncGameVisuals(ctx, "已更新未报告探索格数");
      refresh();
    }),
  );

  expBody.append(canvas, expCtrls);
  root.append(expSummary, expCard);
}

function renderNpcFleetsSub(root: HTMLElement, ctx: any, m: any, refresh: () => void): void {
  const activeFleetIds: number[] = [];
  const fleetIds: number[] = [];
  for (let f = 1; f <= 69; f++) {
    const fl = m.fleet(f);
    const activeCount = countActiveShips(fl);
    const isActive = (fl.flags & 0x01) !== 0 || activeCount > 0 || fl.admiral !== GameConst.EMPTY_SLOT;
    if (isActive) activeFleetIds.push(f);
    if (!tabState.fleetOnlyActive || isActive) fleetIds.push(f);
  }

  const ctrl = document.createElement("div");
  ctrl.className = "uw2-exp-ctrl";
  const filterChips = makeChipRow<"active" | "all">(
    [
      ["active", `仅活跃舰队 (${activeFleetIds.length})`],
      ["all", "全部 1..69 (69)"],
    ],
    tabState.fleetOnlyActive ? "active" : "all",
    val => {
      tabState.fleetOnlyActive = val === "active";
      refresh();
    },
  );
  ctrl.appendChild(filterChips);

  if (fleetIds.length > 0 && !fleetIds.includes(tabState.selectedFleetId)) {
    tabState.selectedFleetId = fleetIds[0];
  }

  const split = document.createElement("div");
  split.className = "uw2-split narrow-left";

  const leftList = document.createElement("div");
  leftList.className = "uw2-list-col uw2-exp-list";
  for (const f of fleetIds) {
    const fl = m.fleet(f);
    const activeCount = countActiveShips(fl);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `uw2-row-card ${f === tabState.selectedFleetId ? "selected" : ""}`;
    btn.addEventListener("click", () => {
      tabState.selectedFleetId = f;
      refresh();
    });

    const textWrap = document.createElement("div");
    textWrap.className = "uw2-row-card-text";
    const main = document.createElement("div");
    main.className = "uw2-row-card-main";
    const nameEl = document.createElement("strong");
    nameEl.textContent = `#${f} ${getPersonName(ctx, m, fl.admiral)}`;
    const badge = makeBadge(`${activeCount}船`, activeCount > 0 ? "ok" : "muted");
    main.append(nameEl, badge);

    const sub = document.createElement("div");
    sub.className = "uw2-slot-sub";
    const mLabel = FLEET_MISSION_NAMES[fl.mission] ?? `任务 ${fl.mission}`;
    sub.textContent = `母港:${getPortName(ctx, m, fl.homePort)} · ${mLabel} · ${formatLatLon(fl.x, fl.y).full}`;
    textWrap.append(main, sub);
    btn.appendChild(textWrap);
    leftList.appendChild(btn);
  }
  if (fleetIds.length === 0) {
    const empty = document.createElement("div");
    empty.className = "uw2-empty";
    empty.textContent = "无符合条件的舰队";
    leftList.appendChild(empty);
  }

  const rightPane = document.createElement("div");
  rightPane.className = "uw2-pane";
  const selId = Math.max(1, Math.min(69, tabState.selectedFleetId));
  const fl = m.fleet(selId);
  const goodsNames = getGoodsNames(ctx);
  const activeShips = countActiveShips(fl);

  const cargoLabel = `${fl.cargoGood < 46 ? goodsNames[fl.cargoGood] : "无"} ×${fl.cargoAmt}`;
  const isFleetActive = (fl.flags & 0x01) !== 0;
  const summaryCard = makeSummaryBox(
    `舰队 #${selId} · 提督 ${getPersonName(ctx, m, fl.admiral)}`,
    [
      makeBadge(isFleetActive ? "活跃" : "休眠", isFleetActive ? "ok" : "muted"),
      makeBadge(FLEET_MISSION_NAMES[fl.mission] ?? `任务 ${fl.mission}`),
    ],
    [
      { label: "母港", val: getPortName(ctx, m, fl.homePort) },
      { label: "坐标", val: formatLatLon(fl.x, fl.y).full },
      { label: "现役船数", val: `${activeShips}/10`, danger: activeShips === 0 },
      { label: "载货", val: cargoLabel },
      { label: "舰队资金", val: String(fl.funds) },
      { label: "战力", val: String(fl.strength) },
    ],
  );

  const { card: editCard, body: editBody } = makeSectionCard("舰队参数编辑");
  const portOpts: Array<[number, string]> = [
    ...Array.from({ length: WorldConst.TOTAL_PORTS }, (_, i) => [i, `${i}: ${getPortName(ctx, m, i)}`] as [number, string]),
    [GameConst.EMPTY_SLOT, "海上/无母港 (255)"],
  ];

  const homePortRow = makeSelectField("母港", portOpts, fl.homePort, v => {
    fl.homePort = v;
    syncGameVisuals(ctx, `已更新舰队 #${selId} 母港为 ${getPortName(ctx, m, v)}`);
    refresh();
  });
  const missionRow = makeSelectField(
    "任务 (mission)",
    [
      ...Array.from({ length: 12 }, (_, i) => [i, FLEET_MISSION_NAMES[i] ?? `任务 ${i}`] as [number, string]),
      ...(fl.mission > 11 ? [[fl.mission, `未知任务 (${fl.mission})`] as [number, string]] : []),
    ],
    fl.mission,
    v => {
      fl.mission = v & 0xff;
      syncGameVisuals(ctx, `已更新舰队 #${selId} 任务`);
      refresh();
    },
  );

  const fields = document.createElement("div");
  fields.className = "uw2-exp-fields";
  fields.append(
    homePortRow,
    missionRow,
    makeNumEditor("坐标 X", fl.x, 0, 2160, v => {
      fl.x = v;
      syncGameVisuals(ctx, `已更新舰队 #${selId} X`);
      refresh();
    }),
    makeNumEditor("坐标 Y", fl.y, 0, 1080, v => {
      fl.y = v;
      syncGameVisuals(ctx, `已更新舰队 #${selId} Y`);
      refresh();
    }),
    makeNumEditor("舰队资金", fl.funds, 0, 65535, v => {
      fl.funds = v;
      syncGameVisuals(ctx, `已更新舰队 #${selId} 资金`);
      refresh();
    }),
    makeNumEditor("战力 (strength)", fl.strength, 0, 255, v => {
      fl.strength = v;
      syncGameVisuals(ctx, `已更新舰队 #${selId} 战力`);
      refresh();
    }),
    makeNumEditor("停港天数", fl.stayDays, 0, 255, v => {
      fl.stayDays = v;
      syncGameVisuals(ctx, `已更新舰队 #${selId} 停港天数`);
      refresh();
    }),
  );
  editBody.appendChild(fields);

  const { card: slotsCard, body: slotsBody } = makeSectionCard("10 艘船位只读状态");
  const slotsList = document.createElement("div");
  slotsList.className = "uw2-kv-list";
  for (let k = 0; k < GameConst.FLEET_SHIPS; k++) {
    const sl = fl.shipSlot(k);
    const isAct = (sl.flags & ShipSlotFlag.ACTIVE) !== 0;
    const isBld = (sl.flags & ShipSlotFlag.BUILDING) !== 0;
    const status = isAct ? "现役" : isBld ? "建造/寄存" : "空位";
    const shipLabel = sl.ship < 72 ? decText(ctx, m.ship(sl.ship).nameBytes) || `船#${sl.ship}` : `船#${sl.ship}`;

    const sRow = document.createElement("div");
    sRow.className = "uw2-kv-row";
    const lbl = document.createElement("span");
    lbl.className = "uw2-kv-label";
    const statusBadge = makeBadge(status, isAct ? "ok" : isBld ? "warn" : "dim");
    lbl.append(`#${k} `, statusBadge, ` ${shipLabel}`);

    const val = document.createElement("span");
    val.className = "uw2-kv-val";
    val.textContent = `耐久 ${sl.durability}/${sl.maxDurability} · 水手 ${sl.crew} · 砲 ${sl.guns} · 转/推 ${sl.turn}/${sl.propulsion}`;
    sRow.append(lbl, val);
    slotsList.appendChild(sRow);
  }
  slotsBody.appendChild(slotsList);

  rightPane.append(summaryCard, editCard, slotsCard);

  split.append(leftList, rightPane);
  root.append(ctrl, split);
}

function renderReadonlyDebugSub(root: HTMLElement, ctx: any, m: any, refresh: () => void): void {
  const g = m.globals;
  const goodsNames = getGoodsNames(ctx);

  // 1. 航海日志（只读检索）
  const { card: logCard, body: logBody } = makeSectionCard("航海日志（只读检索）");
  const logCtrl = document.createElement("div");
  logCtrl.className = "uw2-exp-inline";

  const logSearch = document.createElement("input");
  logSearch.type = "text";
  logSearch.className = "uw2-input";
  logSearch.dataset.uw2Field = "logSearch";
  logSearch.placeholder = "按关键字或类型编号过滤...";
  logSearch.value = tabState.logSearch;

  const clearBtn = makeBtn("清空日志缓冲", () => {
    clearTradeLogsBuffer(m);
    if (ctx.state) ctx.state.extraTradeLogs = [];
    (m.st as any).extraTradeLogs = [];
    syncGameVisuals(ctx, "已清空航海日志缓冲");
    refresh();
  }, "danger");
  logCtrl.append(logSearch, clearBtn);

  const entries = collectTradeLogEntries(m);
  const logList = document.createElement("div");
  logList.className = "uw2-list-col";
  logList.style.maxHeight = "220px";
  logList.style.overflowY = "auto";
  const reversed = [...entries].reverse();

  const renderLogList = () => {
    logList.innerHTML = "";
    const q = tabState.logSearch.trim().toLowerCase();
    for (const e of reversed) {
      const dateStr = formatTradeLogDate(e.dateWord);
      const desc = describeTradeLog(ctx, m, e, goodsNames);
      const lineText = `[${dateStr}] ${desc}`;
      if (q && !lineText.toLowerCase().includes(q) && !String(e.type).includes(q)) continue;
      const card = document.createElement("div");
      card.className = "uw2-slot-card";
      const d = document.createElement("span");
      d.style.cssText = "font-weight:700;color:#8a5d17;white-space:nowrap;font-size:13px;";
      d.textContent = dateStr;
      const tx = document.createElement("span");
      tx.style.cssText = "flex:1;font-size:14px;color:var(--uw2-ink);";
      tx.textContent = desc;
      card.append(d, tx);
      logList.appendChild(card);
    }
    if (logList.childElementCount === 0) {
      const empty = document.createElement("div");
      empty.className = "uw2-empty";
      empty.textContent = entries.length === 0 ? "暂无航海日志" : "无匹配日志";
      logList.appendChild(empty);
    }
  };
  let logIme = false;
  logSearch.addEventListener("compositionstart", () => { logIme = true; });
  logSearch.addEventListener("compositionend", () => { logIme = false; tabState.logSearch = logSearch.value; renderLogList(); });
  logSearch.addEventListener("input", () => {
    tabState.logSearch = logSearch.value;
    if (!logIme) renderLogList();
  });
  renderLogList();
  logBody.append(logCtrl, logList);
  root.appendChild(logCard);

  // 2. 剧情与工作状态机
  const ws = getWorkState(m);
  const { card: fsmCard, body: fsmBody } = makeSectionCard("剧情与工作状态机");
  const unlockChk = makeCheckbox("解锁高危调试（允许修改剧本章节）", tabState.unlockDangerDebug, on => {
    tabState.unlockDangerDebug = on;
    refresh();
  });
  fsmBody.appendChild(unlockChk);

  if (tabState.unlockDangerDebug) {
    const warn = document.createElement("div");
    warn.style.cssText =
      "padding:6px 10px;border-radius:6px;background:rgba(185,28,28,0.14);border:1px solid rgba(185,28,28,0.45);color:#991b1b;font-size:12px;font-weight:700;";
    warn.textContent = "高危警告：直接修改剧本章节 (heroChap/heroSec/commonChap/commonSec) 可能导致剧情卡死或事件错乱！";
    const chapFields = document.createElement("div");
    chapFields.className = "uw2-exp-fields";
    chapFields.append(
      makeNumEditor("主角剧本 章 (heroChap)", g.heroChap, 0, 255, v => {
        g.heroChap = v;
        syncGameVisuals(ctx, "已修改主角剧本 章");
        refresh();
      }),
      makeNumEditor("主角剧本 节 (heroSec)", g.heroSec, 0, 255, v => {
        g.heroSec = v;
        syncGameVisuals(ctx, "已修改主角剧本 节");
        refresh();
      }),
      makeNumEditor("共用工作 章 (commonChap)", g.commonChap, 0, 255, v => {
        g.commonChap = v;
        syncGameVisuals(ctx, "已修改共用工作 章");
        refresh();
      }),
      makeNumEditor("共用工作 节 (commonSec)", g.commonSec, 0, 255, v => {
        g.commonSec = v;
        syncGameVisuals(ctx, "已修改共用工作 节");
        refresh();
      }),
    );
    fsmBody.append(warn, chapFields);
  }

  const targetPortName = getPortName(ctx, m, ws.targetPort);
  const targetPersonName = getPersonName(ctx, m, ws.targetPerson);
  const targetItemName =
    ws.targetItem !== GameConst.EMPTY_SLOT && ws.targetItem < 120
      ? decText(ctx, m.item(ws.targetItem).nameBytes) || `物品#${ws.targetItem}`
      : "无";

  const stateKv = document.createElement("div");
  stateKv.className = "uw2-kv-list";
  stateKv.append(
    makeKvRow("主角剧本 (章 / 节)", `${g.heroChap} / ${g.heroSec}`, "is-gold"),
    makeKvRow("共用工作 (章 / 节)", `${g.commonChap} / ${g.commonSec}`),
    makeKvRow("海上状态位", `seaFlags=0x${g.seaFlags.toString(16)} · seaFlags2=0x${g.seaFlags2.toString(16)}`),
    makeKvRow(
      "视口 / 坐标",
      `portView=(${g.portViewX},${g.portViewY}) · heroWin=(${g.heroWinX},${g.heroWinY}) · seaView=(${g.seaViewX},${g.seaViewY})`,
    ),
    makeKvRow("工作状态机", `flags=0x${ws.flags.toString(16)} · curKind=${ws.curKind} · curParam=${ws.curParam}`),
    makeKvRow("目标港口 / 人物", `${targetPortName} (${ws.targetPort}) / ${targetPersonName} (${ws.targetPerson})`),
    makeKvRow("目标物品 / 敕命章", `${targetItemName} (${ws.targetItem}) / ${ws.royalChap}`),
  );
  fsmBody.appendChild(stateKv);
  root.appendChild(fsmCard);

  // 3. 全局船型模板只读速览
  const maxShipType = m.isGaiden ? 31 : 24;
  const { card: tplCard, body: tplBody } = makeSectionCard(`全局船型模板只读速览 (0..${maxShipType})`);
  const tplList = document.createElement("div");
  tplList.className = "uw2-kv-list";
  tplList.style.maxHeight = "240px";
  tplList.style.overflowY = "auto";

  for (let t = 0; t <= maxShipType; t++) {
    const name = getShipTypeName(ctx, m, t);
    const st = m.shipType(t);
    tplList.appendChild(
      makeKvRow(
        `#${t} ${name}`,
        `耐久 ${st.durability} · 转向 ${st.turn} · 推进 ${st.propulsion} · 载重 ${st.capacity} · 最大砲 ${st.maxGuns} · 最小水手 ${st.minCrew} · 工业 ${st.buildLevel} · 造价 ${st.price}`,
      ),
    );
  }
  tplBody.appendChild(tplList);
  root.appendChild(tplCard);
}
