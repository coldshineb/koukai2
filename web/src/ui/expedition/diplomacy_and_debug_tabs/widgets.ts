// ui/expedition/diplomacy_and_debug_tabs/widgets.ts — 外交 / 调试页共用的状态、表单构件与交易记录格式化
import { GameConst, ShipSlotFlag } from "../../../model/flags.ts";
import { COUNTRY_NAMES, getPortName } from "../shared.ts";

export type DiplomacySubTab = "countries" | "barmaids" | "nobles";
export type DebugSubTab = "time_explore" | "npc_fleets" | "readonly_debug";

export const tabState = {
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

export const NOBLE_KIND_LABELS: Record<number, string> = {
  0: "收藏家",
  1: "制图",
  2: "测量校",
  3: "炮术校",
  255: "国王",
};

export function makeCheckbox(label: string, checked: boolean, onChange: (val: boolean) => void): HTMLLabelElement {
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

export const FLEET_MISSION_NAMES: Record<number, string> = {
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

export function makeSelectField(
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

export function makeSectionCard(title: string): { card: HTMLElement; body: HTMLElement } {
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

export function makeBtn(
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

export function makeBadge(text: string, variant: BadgeVariant = ""): HTMLSpanElement {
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

export function makeSummaryBox(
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

export function makeKvRow(label: string, val: string, valVariant: "" | "is-gold" | "is-warn" | "is-danger" = ""): HTMLElement {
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

export function countActiveShips(fl: any): number {
  let count = 0;
  for (let k = 0; k < GameConst.FLEET_SHIPS; k++) {
    if ((fl.shipSlot(k).flags & ShipSlotFlag.ACTIVE) !== 0) count++;
  }
  return count;
}

export function formatTradeLogDate(dateWord: number): string {
  const d = Math.trunc(dateWord / 31);
  const mon = Math.trunc(d / 12);
  return `${mon + 1501}年${(d % 12) + 1}月${(dateWord % 31) + 1}日`;
}

export function describeTradeLog(ctx: any, m: any, e: any, goodsNames: string[]): string {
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
