import { GameConst } from "../model/flags.ts";
import { personRawBytes } from "../model/world_helpers.ts";
import { renderTalkCardHead } from "./buildings/shared.ts";
import { mountDomFormation } from "./info_modals.ts";
import { createDomModal, getPersonPortraitSrc, syncTabButtons } from "./modals.ts";
import { UI_STR } from "./strings.ts";

type SeaAction = 0 | 1 | 2;
type OrderChoice = { kind: "sea"; action: SeaAction } | { kind: "tab"; tab: 0 | 1 | 2 };

const FALLBACK_LABELS = ["侦察", "交涉", "战斗", "队形变更", "粮食分配", "酬金设置"] as const;

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) {
  const el = document.createElement(tag);
  el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function button(text: string, click: () => void, className = "uw2-btn") {
  const btn = element("button", className, text);
  btn.type = "button";
  btn.addEventListener("click", click);
  return btn;
}

export async function runDomOrderHub(cmd: any, items: Uint8Array[], disabled: number): Promise<SeaAction | null> {
  const labels = FALLBACK_LABELS.map((fb, i) => (items[i] ? cmd.dec(items[i]) : "") || fb);
  const atSea = (disabled & 7) !== 7;

  if (!atSea) {
    const firstTab = [0, 1, 2].find(i => !(disabled & (1 << (i + 3)))) ?? 0;
    await runFleetOrderWorkbench(cmd, labels, disabled, firstTab, false);
    return null;
  }

  for (;;) {
    const choice = await runSeaOrderMenu(cmd, labels, disabled);
    if (!choice) return null;
    if (choice.kind === "sea") return choice.action;
    await runFleetOrderWorkbench(cmd, labels, disabled, choice.tab, true);
  }
}

function runSeaOrderMenu(cmd: any, labels: string[], disabled: number): Promise<OrderChoice | null> {
  return new Promise(resolve => {
    const s = cmd.orderSummary();
    let settled = false;
    let onKey: ((e: KeyboardEvent) => void) | undefined;
    const cleanup = () => {
      if (onKey) {
        window.removeEventListener("keydown", onKey);
        onKey = undefined;
      }
    };
    const finish = (choice: OrderChoice | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      h.close();
      resolve(choice);
    };

    const h = createDomModal({
      title: UI_STR.cmdButtons[2],
      size: "sm",
      cancelable: true,
      closeLabel: "关闭",
      onCancel: () => {
        cleanup();
        if (!settled) {
          settled = true;
          resolve(null);
        }
      },
    });
    h.modal.classList.add("uw2-order-menu");

    const list = element("div", "uw2-list-col");
    const rowBtns: HTMLButtonElement[] = [];

    for (let i = 0; i < 3; i++) {
      const btn = element("button", "uw2-row-card uw2-order-act");
      btn.type = "button";
      btn.disabled = !!(disabled & (1 << i));
      let right: HTMLElement;
      if (i === 1 && s.nearFleets > 0) {
        right = element("span", "uw2-pill ok", `附近 ${s.nearFleets}`);
      } else if (i === 2 && s.isNight) {
        right = element("span", "uw2-pill", "夜间");
      } else if (i === 2 && s.nearFleets > 0) {
        right = element("span", "uw2-pill ok", `附近 ${s.nearFleets}`);
      } else {
        right = element("span", "uw2-order-chev", "›");
      }
      btn.append(element("span", "", labels[i]), right);
      btn.addEventListener("click", () => finish({ kind: "sea", action: i as SeaAction }));
      list.append(btn);
      rowBtns.push(btn);
    }

    list.append(element("div", "uw2-order-sep"));

    const settingMetas = [
      `${s.shipCount} 艘`,
      `水 ${s.waterPct}% · 粮 ${s.foodPct}%`,
      `${s.crewCount} 人`,
    ];
    for (let i = 0; i < 3; i++) {
      const btn = element("button", "uw2-row-card uw2-order-setting");
      btn.type = "button";
      btn.disabled = !!(disabled & (1 << (i + 3)));
      btn.append(
        element("span", "", labels[i + 3]),
        element("span", "uw2-order-meta", settingMetas[i]),
      );
      btn.addEventListener("click", () => finish({ kind: "tab", tab: i as 0 | 1 | 2 }));
      list.append(btn);
      rowBtns.push(btn);
    }

    onKey = (e: KeyboardEvent) => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Enter") return;
      const pool = rowBtns.filter(b => !b.disabled);
      if (!pool.length) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const cur = pool.indexOf(document.activeElement as HTMLButtonElement);
        const step = e.key === "ArrowDown" ? 1 : -1;
        const next = cur === -1 ? (step > 0 ? 0 : pool.length - 1) : (cur + step + pool.length) % pool.length;
        pool[next].focus();
      } else if (e.key === "Enter") {
        const active = document.activeElement as HTMLButtonElement | null;
        if (active && pool.includes(active)) {
          e.preventDefault();
          active.click();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    h.body.append(list);
    rowBtns.find(b => !b.disabled)?.focus();
  });
}

function runFleetOrderWorkbench(
  cmd: any,
  labels: string[],
  disabled: number,
  initialTab: number,
  fromSeaMenu: boolean,
): Promise<void> {
  return new Promise(resolve => {
    let activeTab = -1;
    const h = createDomModal({
      title: UI_STR.cmdButtons[2],
      size: "wide",
      cancelable: true,
      closeLabel: fromSeaMenu ? "返回" : "关闭",
      onCancel: () => resolve(),
    });
    h.modal.classList.add("uw2-order-workbench");

    const toolbar = element("div", "uw2-modal-toolbar");
    h.modal.insertBefore(toolbar, h.body);

    const panels: HTMLElement[] = [];
    const syncPanels: Array<(() => void) | undefined> = [];

    const syncToolbar = () => {
      syncTabButtons(
        toolbar,
        [0, 1, 2].map(i => ({
          key: i,
          label: labels[i + 3],
          active: i === activeTab,
          disabled: !!(disabled & (1 << (i + 3))),
          onClick: () => selectTab(i),
        })),
      );
    };

    const selectTab = (index: number) => {
      if (disabled & (1 << (index + 3))) return;
      if (activeTab === index) return;
      activeTab = index;
      syncToolbar();
      if (!panels[index]) {
        const panel = element("div", index === 2 ? "uw2-split narrow-left" : "uw2-pane");
        panels[index] = panel;
        if (index === 0) {
          const actions = element("div", "uw2-dialog-actions");
          panel.append(actions);
          mountDomFormation(cmd, panel, actions);
        } else if (index === 1) {
          syncPanels[index] = mountDomRations(cmd, panel);
        } else {
          syncPanels[index] = mountDomWages(cmd, panel);
        }
      } else {
        syncPanels[index]?.();
      }
      h.body.replaceChildren(panels[index]);
      h.body.scrollTop = 0;
    };

    syncToolbar();
    const startTab = !(disabled & (1 << (initialTab + 3)))
      ? initialTab
      : [0, 1, 2].find(i => !(disabled & (1 << (i + 3)))) ?? -1;
    if (startTab !== -1) selectTab(startTab);
  });
}

function mountDomRations(cmd: any, root: HTMLElement): () => void {
  const summaryBox = element("div", "uw2-action-box uw2-order-ration-summary");
  const summaryText = element("span", "");
  const daysPill = element("span", "uw2-pill");
  summaryBox.append(summaryText, daysPill);

  type SupplyKey = "water" | "food";
  const specs: Array<{ key: SupplyKey; label: string; set: (v: number) => void }> = [
    { key: "water", label: cmd.dec(cmd.S?.water) || "水", set: v => cmd.setWaterRation(v) },
    { key: "food", label: cmd.dec(cmd.S?.food) || "粮食", set: v => cmd.setFoodRation(v) },
  ];

  const cardSyncs: Array<(s: ReturnType<typeof cmd.orderSummary>) => void> = [];
  const cards = specs.map(spec => {
    const card = element("div", "uw2-action-box uw2-order-ration-card");
    const head = element("div", "uw2-order-ration-head");
    const titleWrap = element("div", "uw2-step-row");
    const titleEl = element("span", "uw2-pane-title", spec.label);
    const subEl = element("span", "uw2-slot-sub");
    titleWrap.append(titleEl, subEl);
    const pctEl = element("span", "uw2-order-ration-pct");
    head.append(titleWrap, pctEl);

    const slider = document.createElement("input");
    slider.type = "range";
    slider.min = "0";
    slider.max = "100";
    slider.step = "1";
    slider.className = "uw2-slider uw2-order-slider";
    slider.setAttribute("aria-label", spec.label);

    const ctrl = element("div", "uw2-step-row uw2-order-ration-ctrl");
    const stepDeltas = [-10, -5, -1, 1, 5, 10] as const;
    const stepBtns = stepDeltas.map(d => {
      const btn = button(d > 0 ? `+${d}` : String(d), () => {
        const s = cmd.orderSummary();
        const cur = spec.key === "water" ? s.waterPct : s.foodPct;
        spec.set(cur + d);
        syncAll();
      }, "uw2-step-btn");
      return { d, btn };
    });

    const presetWrap = element("div", "uw2-step-row uw2-order-ration-presets");
    const presets = [50, 80, 100] as const;
    const presetBtns = presets.map(p => {
      const btn = button(`${p}%`, () => {
        spec.set(p);
        syncAll();
      }, "uw2-step-btn");
      return { p, btn };
    });
    presetWrap.append(...presetBtns.map(x => x.btn));

    ctrl.append(...stepBtns.map(x => x.btn), presetWrap);
    slider.addEventListener("input", () => {
      spec.set(Number(slider.value));
      syncAll();
    });

    cardSyncs.push(s => {
      const pct = spec.key === "water" ? s.waterPct : s.foodPct;
      const days = spec.key === "water" ? s.waterDays : s.foodDays;
      subEl.textContent = `约 ${days} 天`;
      pctEl.textContent = `${pct}%`;
      slider.value = String(pct);
      for (const { d, btn } of stepBtns) {
        btn.disabled = d < 0 ? pct <= 0 : pct >= 100;
      }
      for (const { p, btn } of presetBtns) {
        btn.classList.toggle("active", pct === p);
      }
    });

    card.append(head, slider, ctrl);
    return card;
  });

  const syncAll = () => {
    const s = cmd.orderSummary();
    summaryText.textContent = `水 ${Math.trunc(s.waterRaw / 10)} 桶 · 粮食 ${Math.trunc(s.foodRaw / 10)} 桶 · 水手 ${s.totalCrew} 人`;
    const minDays = Math.min(s.waterDays, s.foodDays);
    daysPill.textContent = `约 ${minDays} 天`;
    daysPill.className = `uw2-pill ${minDays >= 20 ? "ok" : minDays <= 5 ? "err" : ""}`;
    for (const fn of cardSyncs) fn(s);
  };

  syncAll();
  root.append(summaryBox, ...cards);
  return syncAll;
}

function mountDomWages(cmd: any, root: HTMLElement): () => void {
  const { c, m } = cmd;
  const crew: number[] = [];
  for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
    const id = m.partyCrew(i);
    if (id !== GameConst.EMPTY_SLOT) crew.push(id);
  }
  const list = element("div", "uw2-list-col");
  const detail = element("div", "uw2-action-box uw2-order-wage-detail");
  const pane = element("div", "uw2-pane");
  pane.append(detail);
  root.append(list, pane);

  if (!crew.length) return () => {};

  let selected = crew[0];
  const message = (id: number) => cmd.cap(() => c.message(id));
  const name = (id: number) => cmd.dec(m.person(id).givenNameBytes);

  const subEls = new Map<number, HTMLElement>();
  const rows = crew.map(id => {
    const btn = element("button", "uw2-row-card uw2-order-crew-row");
    btn.type = "button";
    const portraitSrc = c.art ? getPersonPortraitSrc(c.art, personRawBytes(m.person(id))) : null;
    if (portraitSrc) {
      const img = document.createElement("img");
      img.className = "uw2-portrait-img uw2-order-crew-ava";
      img.alt = "";
      if (typeof portraitSrc === "string") img.src = portraitSrc;
      else void portraitSrc.then(src => { if (src) img.src = src; });
      btn.append(img);
    }
    const info = element("div", "uw2-order-crew-info");
    const top = element("div", "uw2-order-crew-top");
    top.append(
      element("span", "uw2-slot-title", name(id)),
      element("span", "uw2-slot-sub uw2-order-crew-role", cmd.crewRoleLabel(id)),
    );
    const sub = element("div", "uw2-slot-sub");
    subEls.set(id, sub);
    info.append(top, sub);
    btn.append(info);
    btn.addEventListener("click", () => {
      if (id === selected) return;
      selected = id;
      renderRight();
    });
    list.append(btn);
    return btn;
  });

  const syncLeftList = () => {
    rows.forEach((row, index) => {
      const id = crew[index];
      row.classList.toggle("selected", id === selected);
      const sub = subEls.get(id);
      if (sub) {
        const t = cmd.wageTerms(id);
        sub.textContent = `忠诚 ${t.person.loyalty} · 酬金 ${t.current}`;
      }
    });
  };

  const renderRight = (notice = "", focusInput = false) => {
    syncLeftList();
    const terms = cmd.wageTerms(selected);
    const portraitSrc = c.art ? getPersonPortraitSrc(c.art, personRawBytes(m.person(selected))) : null;
    const { head } = renderTalkCardHead(name(selected), cmd.crewRoleLabel(selected), portraitSrc);

    const loyaltyRow = element("div", "uw2-kv-row");
    const loyaltyVal = element("span", "uw2-kv-val", String(terms.person.loyalty));
    loyaltyRow.append(element("span", "uw2-kv-label", "忠诚"), loyaltyVal);

    const wageRow = element("div", "uw2-kv-row");
    wageRow.append(element("span", "uw2-kv-label", "当前酬金"), element("span", "uw2-kv-val", String(terms.current)));

    const speech = element(
      "div",
      "uw2-speech-box",
      terms.locked ? (notice || message(0xdc)) : (notice || cmd.wagePromptText(selected)),
    );
    speech.setAttribute("role", "status");

    detail.replaceChildren(head, loyaltyRow, wageRow, speech);

    if (terms.locked) return;

    const form = element("form", "uw2-order-wage-form");
    form.noValidate = true;
    const slider = document.createElement("input");
    slider.type = "range";
    slider.className = "uw2-slider uw2-order-slider";
    slider.min = String(terms.current);
    slider.max = String(terms.max);
    slider.step = "10";
    slider.value = String(Math.min(terms.current, terms.max));
    slider.setAttribute("aria-label", name(selected));

    const ctrlRow = element("div", "uw2-step-row");
    const input = element("input", "uw2-amount-input");
    input.type = "number";
    input.min = "0";
    input.max = String(terms.max);
    input.step = "10";
    input.required = true;
    input.value = String(Math.min(terms.current, terms.max));
    input.setAttribute("aria-label", name(selected));

    const actions = element("div", "uw2-dialog-actions");
    const resetBtn = button("重置", () => {
      speech.textContent = notice || cmd.wagePromptText(selected);
      syncDraft(terms.current);
    });
    const confirmBtn = element("button", "uw2-btn uw2-btn-primary", "确定");
    confirmBtn.type = "submit";
    actions.append(resetBtn, confirmBtn);

    const syncPreview = (rawVal: number) => {
      const val = Number.isFinite(rawVal) ? Math.trunc(rawVal) : terms.current;
      if (val > terms.current) {
        const clamped = Math.min(terms.max, val);
        const nextLoy = Math.min(100, Math.trunc(((clamped - terms.current) & 0xffff) / 5) + terms.person.loyalty);
        loyaltyVal.textContent = `${terms.person.loyalty} → ${nextLoy}`;
      } else {
        loyaltyVal.textContent = String(terms.person.loyalty);
      }
      resetBtn.disabled = val === terms.current;
    };

    const syncDraft = (desired: number) => {
      const clamped = Math.max(terms.current, Math.min(terms.max, Math.trunc(desired) || 0));
      slider.value = String(clamped);
      input.value = String(clamped);
      syncPreview(clamped);
    };

    const maxLoyWage = Math.min(
      terms.max,
      terms.current + Math.ceil((Math.max(0, 100 - terms.person.loyalty) * 5) / 10) * 10,
    );
    const quickBtns = [
      button("+10", () => { speech.textContent = notice || cmd.wagePromptText(selected); syncDraft(Number(input.value || terms.current) + 10); }, "uw2-step-btn"),
      button("+50", () => { speech.textContent = notice || cmd.wagePromptText(selected); syncDraft(Number(input.value || terms.current) + 50); }, "uw2-step-btn"),
      button("+100", () => { speech.textContent = notice || cmd.wagePromptText(selected); syncDraft(Number(input.value || terms.current) + 100); }, "uw2-step-btn"),
      button("满忠诚", () => { speech.textContent = notice || cmd.wagePromptText(selected); syncDraft(maxLoyWage); }, "uw2-step-btn"),
    ];

    ctrlRow.append(input, ...quickBtns);

    slider.addEventListener("input", () => {
      speech.textContent = notice || cmd.wagePromptText(selected);
      syncDraft(Number(slider.value));
    });
    input.addEventListener("input", () => {
      speech.textContent = notice || cmd.wagePromptText(selected);
      const val = input.valueAsNumber;
      if (Number.isFinite(val)) {
        slider.value = String(Math.max(terms.current, Math.min(terms.max, Math.trunc(val))));
      }
      syncPreview(val);
    });
    form.addEventListener("submit", event => {
      event.preventDefault();
      const val = input.valueAsNumber;
      if (!Number.isFinite(val) || val < terms.current) {
        speech.textContent = message(0xe0);
        input.focus();
        return;
      }
      const finalVal = Math.min(terms.max, Math.trunc(val));
      cmd.applyWage(terms, finalVal);
      renderRight(message(0xdf), true);
    });

    form.append(slider, ctrlRow, actions);
    detail.append(form);
    syncPreview(terms.current);
    if (focusInput) input.focus();
  };

  renderRight();
  return () => renderRight();
}
