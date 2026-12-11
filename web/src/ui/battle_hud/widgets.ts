// ui/battle_hud/widgets.ts — 战场情报共用的类型与小型 DOM 构件


export type BattleInfoTab = "ships" | "crew" | "fleets" | "otherShips" | "orders";
export type BattleInfoFleet = { ref: number; admiral: number; own: boolean; role: string; ships: number[] };
export type BattleInfoData = {
  crew: number[];
  fleets: BattleInfoFleet[];
  ownShips: number[];
  otherShips: number[];
  disabled: number;
};

export type FactionFilter = "all" | "ally" | "enemy";

export function infoEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  text?: string,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

export function makePill(text: string, variant: "" | "ok" | "err" | "is-gold" = ""): HTMLSpanElement {
  return infoEl("span", variant ? `uw2-pill ${variant}` : "uw2-pill", text);
}

export function makeBadge(text: string, variant: "" | "ok" | "warn" | "muted" | "dim" = ""): HTMLSpanElement {
  return infoEl("span", variant ? `uw2-badge ${variant}` : "uw2-badge", text);
}

export function makeKvRow(label: string, value: string, danger = false): HTMLDivElement {
  const row = infoEl("div", "uw2-kv-row");
  row.append(
    infoEl("span", "uw2-kv-label", label),
    infoEl("span", danger ? "uw2-kv-val is-danger" : "uw2-kv-val", value),
  );
  return row;
}

export function makeBarRow(
  label: string,
  cur: number,
  max: number,
  tone: "auto" | "green" | "red" | "gold" = "auto",
  valueText?: string,
): HTMLDivElement {
  const pct = max > 0 ? Math.max(0, Math.min(100, Math.round((cur * 100) / max))) : 0;
  let fillCls = "uw2-bar-fill";
  if (tone === "red" || (tone === "auto" && pct < 35)) fillCls += " red";
  else if (tone === "green" || (tone === "auto" && pct >= 35)) fillCls += " green";

  const row = document.createElement("div");
  const head = infoEl("div", "uw2-bar-head");
  head.append(infoEl("span", "", label), infoEl("span", "", valueText ?? `${cur} / ${max}`));
  const track = infoEl("div", "uw2-bar-track");
  const fill = infoEl("div", fillCls);
  fill.style.width = `${pct}%`;
  track.appendChild(fill);
  row.append(head, track);
  return row;
}

export function makeSectionHeader(
  title: string,
  count: number,
  pillVariant: "" | "ok" | "err" = "",
): HTMLDivElement {
  const wrap = infoEl("div", "uw2-pane-title-split");
  wrap.append(infoEl("span", "uw2-pane-title", title), makePill(`${count}`, pillVariant));
  return wrap;
}
