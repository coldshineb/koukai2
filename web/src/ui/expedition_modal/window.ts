// ui/expedition_modal/window.ts — 窗口开关、拖动、内容分发与筛选条
import { heroFleet } from "../../model/world_helpers.ts";
import { getWebUiScale } from "../../platform/ui_scale.ts";
import { createScrollMemory } from "../modal_base/stack.ts";
import { getSafeInsets } from "../modal_base/safe_area.ts";
import { handleModalTabArrowKey, syncTabButtons } from "../modal_base/navigation.ts";
import { renderItemsTab } from "../expedition/items_tab.ts";
import { renderEconomyTab } from "../expedition/economy_tab.ts";
import { renderDiplomacyTab } from "../expedition/diplomacy_and_debug_tabs/diplomacy.ts";
import { renderWorldDebugTab } from "../expedition/diplomacy_and_debug_tabs/debug_time.ts";
import { state, ensureColonyData, decText, formatLatLon, type TabId } from "./shared.ts";
import { renderPortsTab } from "./ports.ts";
import { renderVillagesTab } from "./villages.ts";
import { renderHeroTab } from "./hero.ts";
import { renderNavigatorsTab } from "./navigators.ts";
import { renderShipsTab } from "./ships.ts";

function isExpeditionWindowOpen(): boolean {
  return Boolean(state.root && state.root.isConnected);
}

export function closeExpeditionWindow(): void {
  if (state.root) {
    state.root.remove();
    state.root = null;
  }
  state.statusEl = null;
  state.minBtn = null;
  state.tabsEl = null;
  state.bodyEl = null;
}

export function refreshExpeditionWindow(): void {
  if (!isExpeditionWindowOpen() || !state.ctx) return;
  renderContents();
}

export function toggleExpeditionWindow(ctx: any): void {
  if (!ctx?.prefs?.expeditionConsole) return;
  if (isExpeditionWindowOpen()) {
    closeExpeditionWindow();
    return;
  }
  openExpeditionWindow(ctx);
}

function openExpeditionWindow(ctx: any): void {
  if (!ctx?.prefs?.expeditionConsole) return;
  state.ctx = ctx;
  ensureColonyData(ctx);
  if (state.root && state.root.isConnected) {
    state.collapsed = false;
    renderContents();
    return;
  }

  const win = document.createElement("div");
  win.className = "uw2-card uw2-float-win";
  win.tabIndex = -1;
  win.addEventListener("pointerdown", e => e.stopPropagation());
  win.addEventListener("mousedown", e => e.stopPropagation());
  win.addEventListener("click", e => e.stopPropagation());
  win.addEventListener("wheel", e => e.stopPropagation(), { passive: true });
  win.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeExpeditionWindow();
    } else if (handleModalTabArrowKey(win, e)) {
      e.stopPropagation();
    } else if (e.key !== "F8") {
      e.stopPropagation();
    }
  });

  if (state.posX === null || state.posY === null) {
    const s = getWebUiScale() || 1;
    const vw = window.innerWidth / s;
    const vh = window.innerHeight / s;
    const safe = getSafeInsets();
    const sTop = safe.top / s;
    const sRight = safe.right / s;
    const sBottom = safe.bottom / s;
    const sLeft = safe.left / s;
    const minX = 12 / s + sLeft;
    const minY = 46 + sTop;
    const w = Math.min(920, vw - 24 / s - sLeft - sRight);
    const h = Math.min(640, vh - minY - 12 / s - sBottom);
    state.posX = Math.max(minX, Math.round(sLeft + (vw - sLeft - sRight - w) / 2));
    state.posY = Math.max(minY, Math.round(minY + Math.max(0, (vh - minY - sBottom - h) / 2)));
  }
  win.style.left = `${state.posX}px`;
  win.style.top = `${state.posY}px`;

  const head = document.createElement("div");
  head.className = "uw2-float-head";
  const titleWrap = document.createElement("div");
  titleWrap.className = "uw2-float-title-wrap";
  const titleEl = document.createElement("span");
  titleEl.className = "uw2-float-title";
  titleEl.textContent = "航海统筹面板";
  const statusEl = document.createElement("span");
  statusEl.className = "uw2-float-status";
  titleWrap.append(titleEl, statusEl);

  const headBtns = document.createElement("div");
  headBtns.className = "uw2-float-head-btns";
  const minBtn = document.createElement("button");
  minBtn.type = "button";
  minBtn.className = "uw2-btn";
  minBtn.addEventListener("click", () => { state.collapsed = !state.collapsed; renderContents(); });
  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "uw2-modal-close";
  closeBtn.textContent = "×";
  closeBtn.addEventListener("click", () => closeExpeditionWindow());
  headBtns.append(minBtn, closeBtn);
  head.append(titleWrap, headBtns);
  attachDrag(head, win);

  const tabs = document.createElement("div");
  tabs.className = "uw2-modal-toolbar";
  const body = document.createElement("div");
  body.className = "uw2-float-body";
  win.append(head, tabs, body);

  document.body.appendChild(win);
  state.root = win;
  state.statusEl = statusEl;
  state.minBtn = minBtn;
  state.tabsEl = tabs;
  state.bodyEl = body;
  state.scrollMem = createScrollMemory(body);
  renderContents();
}

function attachDrag(head: HTMLElement, win: HTMLElement): void {
  let dragging = false;
  let sx = 0, sy = 0, ox = 0, oy = 0;
  head.addEventListener("pointerdown", e => {
    if ((e.target as HTMLElement)?.closest("button")) return;
    dragging = true;
    const s = getWebUiScale() || 1;
    sx = e.clientX;
    sy = e.clientY;
    const rect = win.getBoundingClientRect();
    ox = rect.left / s;
    oy = rect.top / s;
    head.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  head.addEventListener("pointermove", e => {
    if (!dragging) return;
    const s = getWebUiScale() || 1;
    const vw = window.innerWidth / s;
    const vh = window.innerHeight / s;
    const safe = getSafeInsets();
    const nx = Math.max(8 / s + safe.left / s, Math.min(vw - 160 - safe.right / s, ox + (e.clientX - sx) / s));
    const ny = Math.max(42 + safe.top / s, Math.min(vh - 52 - safe.bottom / s, oy + (e.clientY - sy) / s));
    state.posX = nx;
    state.posY = ny;
    win.style.left = `${nx}px`;
    win.style.top = `${ny}px`;
  });
  const stop = () => { dragging = false; };
  head.addEventListener("pointerup", stop);
  head.addEventListener("pointercancel", stop);
}

export function renderContents(): void {
  const win = state.root;
  const ctx = state.ctx;
  const statusEl = state.statusEl;
  const minBtn = state.minBtn;
  const tabsEl = state.tabsEl;
  const bodyEl = state.bodyEl;
  if (!win || !ctx?.state?.model || !statusEl || !minBtn || !tabsEl || !bodyEl) return;
  const m = ctx.state.model;
  const g = m.globals;
  const fl = heroFleet(m);
  const rt = ctx.rt ?? { year: g.year, month: g.month, day: g.day };

  const prevFocus = document.activeElement instanceof HTMLInputElement ? document.activeElement.dataset.uw2Field : undefined;
  win.classList.toggle("collapsed", state.collapsed);

  const portTxt = g.port !== null
    ? `停泊：${decText(ctx, m.port(g.port).name)} (#${g.port})`
    : `航行海域：${formatLatLon(fl.x, fl.y).full}`;
  statusEl.textContent = `${1500 + rt.year + 1}年${rt.month + 1}月${rt.day + 1}日 · ${portTxt}`;
  minBtn.textContent = state.collapsed ? "展开" : "收起";

  tabsEl.style.display = state.collapsed ? "none" : "";
  bodyEl.style.display = state.collapsed ? "none" : "";
  if (state.collapsed) return;

  const tabDefs: Array<[TabId, string]> = [
    ["ports", "港口传送"],
    ["economy", "港口经济"],
    ["villages", "未发现村落"],
    ["hero", "主角与金币"],
    ["items", "随身宝物"],
    ["diplomacy", "外交与人物"],
    ["navigators", "航海家与舰队"],
    ["ships", "船舰与积载"],
    ["world_debug", "探索·天时·调试"],
  ];
  syncTabButtons(
    tabsEl,
    tabDefs.map(([id, label]) => ({
      key: id,
      label,
      active: state.activeTab === id,
      onClick: () => {
        state.activeTab = id;
        renderContents();
        if (!document.activeElement || !win.contains(document.activeElement)) win.focus({ preventScroll: true });
      },
    })),
  );

  const mount = () => {
    bodyEl.replaceChildren();
    if (state.activeTab === "ports") renderPortsTab(bodyEl, ctx);
    else if (state.activeTab === "economy") renderEconomyTab(bodyEl, ctx, renderContents);
    else if (state.activeTab === "villages") renderVillagesTab(bodyEl, ctx);
    else if (state.activeTab === "hero") renderHeroTab(bodyEl, ctx);
    else if (state.activeTab === "items") renderItemsTab(bodyEl, ctx, renderContents);
    else if (state.activeTab === "diplomacy") renderDiplomacyTab(bodyEl, ctx, renderContents);
    else if (state.activeTab === "navigators") renderNavigatorsTab(bodyEl, ctx);
    else if (state.activeTab === "ships") renderShipsTab(bodyEl, ctx);
    else renderWorldDebugTab(bodyEl, ctx, renderContents);
  };

  if (state.scrollMem) state.scrollMem.run(`exp:${state.activeTab}`, mount);
  else mount();

  if (prevFocus) {
    const inp = win.querySelector<HTMLInputElement>(`input[data-uw2-field="${prevFocus}"]`);
    if (inp) {
      inp.focus();
      inp.setSelectionRange(inp.value.length, inp.value.length);
    }
  }
}

export function makeChipRow<T extends string>(
  items: Array<[T, string]>,
  cur: T,
  onPick: (v: T) => void,
): HTMLElement {
  const row = document.createElement("div");
  row.className = "uw2-chip-row";
  for (const [val, label] of items) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `uw2-cargo-chip ${cur === val ? "selected" : ""}`;
    btn.textContent = label;
    btn.addEventListener("click", () => onPick(val));
    row.appendChild(btn);
  }
  return row;
}
