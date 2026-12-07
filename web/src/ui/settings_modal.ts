// ui/settings_modal.ts — 独立现代环境设置弹窗（左侧分类导航 + 右侧分区卡片工作台，标题画面与游戏内共用）
import { toSimp } from "./text_util.ts";
import { createDomModal } from "./modal_base.ts";

export interface DomSettingsToggle {
  label: string;
  onText: string;
  offText: string;
  hint?: string;
  defaultOn?: boolean;
  get: () => boolean;
  toggle: () => void | Promise<void>;
}

export interface DomSettingsSlider {
  label: string;
  min: number;
  max: number;
  get: () => number;
  set: (v: number) => void;
}

export interface DomSettingsChoiceOption {
  value: string;
  label: string;
}

export interface DomSettingsChoice {
  label: string;
  hint?: string;
  options: readonly DomSettingsChoiceOption[];
  get: () => string;
  set: (v: string) => void | Promise<void>;
}

type SettingsTabId = "general" | "rules" | "assist" | "about";

interface TabDef {
  id: SettingsTabId;
  label: string;
  iconSvg: string;
  pane: HTMLElement;
  navBtn?: HTMLButtonElement;
  metaEl?: HTMLElement;
  getMeta?: () => string;
}

const TAB_ICONS: Record<SettingsTabId, string> = {
  general: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>`,
  rules: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/></svg>`,
  assist: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polygon points="15.5 8.5 13.5 13.5 8.5 15.5 10.5 10.5 15.5 8.5"/></svg>`,
  about: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/></svg>`,
};

/** 独立现代环境设置界面（分类侧栏 + 分区卡片 + 古铜金分段钮，标题画面与游戏内共用） */
export function runDomSettingsModal(opts: {
  title: string;
  toggles: DomSettingsToggle[];
  choices?: DomSettingsChoice[];
  sliders?: DomSettingsSlider[];
  ruleToggles?: DomSettingsToggle[];
  assistToggles?: DomSettingsToggle[];
  onResetRules?: () => void | Promise<void>;
  updateInfo?: {
    buildLabel: string;
    buildHint: string;
    autoCheckToggle: DomSettingsToggle;
    onOpenUpdate: () => void | Promise<void>;
  };
}): Promise<void> {
  return new Promise(resolve => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      h.close();
      resolve();
    };

    const h = createDomModal({
      title: toSimp(opts.title),
      size: "md",
      cancelable: true,
      closeLabel: "关闭",
      onCancel: done,
    });
    h.modal.classList.add("uw2-settings-modal");

    const shell = document.createElement("div");
    shell.className = "uw2-settings-shell";
    const nav = document.createElement("nav");
    nav.className = "uw2-settings-nav";
    const stage = document.createElement("div");
    stage.className = "uw2-settings-stage";

    const syncFns: Array<() => void> = [];
    const syncAll = () => {
      for (const fn of syncFns) fn();
    };

    const createSection = (heading?: string, badgeSync?: () => string): HTMLElement => {
      const sec = document.createElement("div");
      sec.className = "uw2-settings-section";
      if (heading) {
        const hd = document.createElement("div");
        hd.className = "uw2-settings-heading";
        const hdTitle = document.createElement("span");
        hdTitle.textContent = heading;
        hd.appendChild(hdTitle);
        if (badgeSync) {
          const pill = document.createElement("span");
          pill.className = "uw2-pill";
          const updateBadge = () => {
            pill.textContent = badgeSync();
          };
          updateBadge();
          syncFns.push(updateBadge);
          hd.appendChild(pill);
        }
        sec.appendChild(hd);
      }
      return sec;
    };

    const appendToggleRow = (sec: HTMLElement, item: DomSettingsToggle, compactLabel = true) => {
      const row = document.createElement("div");
      row.className = "uw2-settings-row";

      const labelWrap = document.createElement("div");
      labelWrap.className = "uw2-settings-label-wrap";
      const lbl = document.createElement("span");
      lbl.className = "uw2-settings-label";
      lbl.textContent = compactLabel ? toSimp(item.label).replace(/\s+/g, "") : toSimp(item.label);
      labelWrap.appendChild(lbl);
      if (item.hint) {
        const hintEl = document.createElement("span");
        hintEl.className = "uw2-settings-hint";
        hintEl.textContent = item.hint;
        labelWrap.appendChild(hintEl);
      }

      const seg = document.createElement("div");
      seg.className = "uw2-seg-group";
      const btnOn = document.createElement("button");
      btnOn.type = "button";
      btnOn.className = "uw2-seg-btn";
      btnOn.textContent = toSimp(item.onText).replace(/\s+/g, "") || "开";

      const btnOff = document.createElement("button");
      btnOff.type = "button";
      btnOff.className = "uw2-seg-btn";
      btnOff.textContent = toSimp(item.offText).replace(/\s+/g, "") || "关";

      const sync = () => {
        const on = item.get();
        btnOn.classList.toggle("active", on);
        btnOff.classList.toggle("active", !on);
      };
      syncFns.push(sync);

      let busy = false;
      const setTarget = async (wantOn: boolean) => {
        if (busy || item.get() === wantOn) return;
        busy = true;
        try {
          await item.toggle();
        } finally {
          busy = false;
          syncAll();
        }
      };
      btnOn.addEventListener("click", () => { void setTarget(true); });
      btnOff.addEventListener("click", () => { void setTarget(false); });
      sync();

      seg.append(btnOn, btnOff);
      row.append(labelWrap, seg);
      sec.appendChild(row);
    };

    const appendChoiceRow = (sec: HTMLElement, item: DomSettingsChoice) => {
      const row = document.createElement("div");
      row.className = "uw2-settings-row";

      const labelWrap = document.createElement("div");
      labelWrap.className = "uw2-settings-label-wrap";
      const lbl = document.createElement("span");
      lbl.className = "uw2-settings-label";
      lbl.textContent = toSimp(item.label).replace(/\s+/g, "");
      labelWrap.appendChild(lbl);
      if (item.hint) {
        const hintEl = document.createElement("span");
        hintEl.className = "uw2-settings-hint";
        hintEl.textContent = item.hint;
        labelWrap.appendChild(hintEl);
      }

      const seg = document.createElement("div");
      seg.className = "uw2-seg-group is-multi";
      const btns: Array<{ value: string; btn: HTMLButtonElement }> = [];
      const sync = () => {
        const cur = item.get();
        for (const entry of btns) entry.btn.classList.toggle("active", entry.value === cur);
      };
      syncFns.push(sync);

      let busy = false;
      for (const opt of item.options) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "uw2-seg-btn";
        b.textContent = opt.label;
        b.addEventListener("click", async () => {
          if (busy || item.get() === opt.value) return;
          busy = true;
          try {
            await item.set(opt.value);
          } finally {
            busy = false;
            syncAll();
          }
        });
        btns.push({ value: opt.value, btn: b });
        seg.appendChild(b);
      }
      sync();

      row.append(labelWrap, seg);
      sec.appendChild(row);
    };

    const appendSliderRow = (sec: HTMLElement, item: DomSettingsSlider) => {
      const row = document.createElement("div");
      row.className = "uw2-settings-row";

      const lbl = document.createElement("span");
      lbl.className = "uw2-settings-label";
      lbl.textContent = toSimp(item.label).replace(/\s+/g, "");

      const ctrl = document.createElement("div");
      ctrl.className = "uw2-settings-slider-box";

      const minusBtn = document.createElement("button");
      minusBtn.type = "button";
      minusBtn.className = "uw2-btn uw2-btn-step";
      minusBtn.textContent = "−";

      const range = document.createElement("input");
      range.type = "range";
      range.className = "uw2-slider uw2-settings-slider";
      range.min = String(item.min);
      range.max = String(item.max);
      range.step = "1";

      const plusBtn = document.createElement("button");
      plusBtn.type = "button";
      plusBtn.className = "uw2-btn uw2-btn-step";
      plusBtn.textContent = "+";

      const valBadge = document.createElement("span");
      valBadge.className = "uw2-settings-val";

      const sync = () => {
        const cur = item.get();
        range.value = String(cur);
        valBadge.textContent = `${cur} / ${item.max}`;
        minusBtn.disabled = cur <= item.min;
        plusBtn.disabled = cur >= item.max;
      };
      syncFns.push(sync);

      range.addEventListener("input", () => {
        item.set(Number(range.value));
        syncAll();
      });
      minusBtn.addEventListener("click", () => {
        item.set(Math.max(item.min, item.get() - 1));
        syncAll();
      });
      plusBtn.addEventListener("click", () => {
        item.set(Math.min(item.max, item.get() + 1));
        syncAll();
      });
      sync();

      ctrl.append(minusBtn, range, plusBtn, valBadge);
      row.append(lbl, ctrl);
      sec.appendChild(row);
    };

    const createPaneHeader = (title: string, actionBtn?: HTMLButtonElement): HTMLElement => {
      const head = document.createElement("div");
      head.className = "uw2-settings-pane-head";
      const hTitle = document.createElement("div");
      hTitle.className = "uw2-settings-pane-title";
      hTitle.textContent = title;
      head.appendChild(hTitle);
      if (actionBtn) head.appendChild(actionBtn);
      return head;
    };

    const tabs: TabDef[] = [];

    // 1. 显示与音频
    if (opts.toggles.length || opts.choices?.length || opts.sliders?.length) {
      const pane = document.createElement("section");
      pane.className = "uw2-settings-pane";
      pane.dataset.tab = "general";
      pane.appendChild(createPaneHeader("显示与音频"));

      if (opts.toggles.length || opts.choices?.length) {
        const sec = createSection();
        opts.toggles.forEach(item => appendToggleRow(sec, item, true));
        opts.choices?.forEach(item => appendChoiceRow(sec, item));
        pane.appendChild(sec);
      }
      if (opts.sliders?.length) {
        const sec = createSection("操作与速度");
        opts.sliders.forEach(item => appendSliderRow(sec, item));
        pane.appendChild(sec);
      }

      tabs.push({
        id: "general",
        label: "显示与音频",
        iconSvg: TAB_ICONS.general,
        pane,
        getMeta: () => {
          const scaleOpt = opts.choices?.[0];
          if (scaleOpt) {
            const cur = scaleOpt.get();
            const found = scaleOpt.options.find(o => o.value === cur);
            return found?.label ?? cur;
          }
          return "";
        },
      });
    }

    // 2. 规则与修复
    if (opts.ruleToggles?.length) {
      const rules = opts.ruleToggles;
      const pane = document.createElement("section");
      pane.className = "uw2-settings-pane";
      pane.dataset.tab = "rules";

      let resetBtn: HTMLButtonElement | undefined;
      if (opts.onResetRules) {
        resetBtn = document.createElement("button");
        resetBtn.type = "button";
        resetBtn.className = "uw2-btn uw2-btn-sm";
        resetBtn.textContent = "恢复默认";
        let resetting = false;
        resetBtn.addEventListener("click", async () => {
          if (resetting) return;
          resetting = true;
          try {
            await opts.onResetRules?.();
          } finally {
            resetting = false;
            syncAll();
          }
        });
      }
      pane.appendChild(createPaneHeader("规则与修复", resetBtn));

      const hasCategorizedDefaults = rules.some(r => r.defaultOn !== undefined);
      if (hasCategorizedDefaults) {
        const fixes = rules.filter(r => r.defaultOn);
        const extensions = rules.filter(r => !r.defaultOn);
        if (fixes.length) {
          const secFix = createSection("体验修复", () => `${fixes.filter(r => r.get()).length}/${fixes.length}`);
          fixes.forEach(item => appendToggleRow(secFix, item, false));
          pane.appendChild(secFix);
        }
        if (extensions.length) {
          const secExt = createSection("原版扩展", () => `${extensions.filter(r => r.get()).length}/${extensions.length}`);
          extensions.forEach(item => appendToggleRow(secExt, item, false));
          pane.appendChild(secExt);
        }
      } else {
        const secAll = createSection("规则开关", () => `${rules.filter(r => r.get()).length}/${rules.length}`);
        rules.forEach(item => appendToggleRow(secAll, item, false));
        pane.appendChild(secAll);
      }

      tabs.push({
        id: "rules",
        label: "规则与修复",
        iconSvg: TAB_ICONS.rules,
        pane,
        getMeta: () => `${rules.filter(r => r.get()).length}/${rules.length}`,
      });
    }

    // 3. 辅助工具
    if (opts.assistToggles?.length) {
      const assists = opts.assistToggles;
      const pane = document.createElement("section");
      pane.className = "uw2-settings-pane";
      pane.dataset.tab = "assist";
      pane.appendChild(createPaneHeader("辅助工具"));

      const sec = createSection();
      assists.forEach(item => appendToggleRow(sec, item, false));
      pane.appendChild(sec);

      tabs.push({
        id: "assist",
        label: "辅助工具",
        iconSvg: TAB_ICONS.assist,
        pane,
        getMeta: () => (assists.some(a => a.get()) ? "已开启" : "关闭"),
      });
    }

    // 4. 版本与更新
    if (opts.updateInfo) {
      const updInfo = opts.updateInfo;
      const pane = document.createElement("section");
      pane.className = "uw2-settings-pane";
      pane.dataset.tab = "about";
      pane.appendChild(createPaneHeader("版本与更新"));

      const verCard = document.createElement("div");
      verCard.className = "uw2-settings-version-card";
      const verLeft = document.createElement("div");
      verLeft.className = "uw2-settings-label-wrap";
      const verTitle = document.createElement("span");
      verTitle.className = "uw2-settings-label";
      verTitle.textContent = updInfo.buildLabel;
      const verHint = document.createElement("span");
      verHint.className = "uw2-settings-hint";
      verHint.textContent = updInfo.buildHint;
      verLeft.append(verTitle, verHint);

      const checkBtn = document.createElement("button");
      checkBtn.type = "button";
      checkBtn.className = "uw2-btn uw2-btn-primary";
      checkBtn.textContent = "检查更新与日志";
      checkBtn.addEventListener("click", () => { void updInfo.onOpenUpdate(); });
      verCard.append(verLeft, checkBtn);
      pane.appendChild(verCard);

      const secUpd = createSection();
      appendToggleRow(secUpd, updInfo.autoCheckToggle, false);
      pane.appendChild(secUpd);

      tabs.push({
        id: "about",
        label: "版本与更新",
        iconSvg: TAB_ICONS.about,
        pane,
        getMeta: () => "",
      });
    }

    let activeTabId: SettingsTabId = tabs[0]?.id ?? "general";
    const selectTab = (id: SettingsTabId) => {
      activeTabId = id;
      for (const t of tabs) {
        const active = t.id === activeTabId;
        t.pane.classList.toggle("is-active", active);
        t.pane.hidden = !active;
        t.navBtn?.classList.toggle("is-active", active);
      }
      stage.scrollTop = 0;
    };

    for (const t of tabs) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "uw2-settings-nav-btn";
      btn.dataset.tab = t.id;

      const ico = document.createElement("span");
      ico.className = "uw2-settings-nav-ico";
      ico.innerHTML = t.iconSvg;

      const text = document.createElement("span");
      text.className = "uw2-settings-nav-text";
      text.textContent = t.label;

      const meta = document.createElement("span");
      meta.className = "uw2-settings-nav-meta";

      t.navBtn = btn;
      t.metaEl = meta;
      if (t.getMeta) {
        const updateMeta = () => {
          const val = t.getMeta?.() ?? "";
          meta.textContent = val;
          meta.hidden = !val;
        };
        updateMeta();
        syncFns.push(updateMeta);
      } else {
        meta.hidden = true;
      }

      btn.append(ico, text, meta);
      btn.addEventListener("click", () => selectTab(t.id));
      nav.appendChild(btn);
      stage.appendChild(t.pane);
    }

    if (tabs.length <= 1) {
      shell.classList.add("is-single-tab");
      nav.hidden = true;
    }

    selectTab(activeTabId);
    shell.append(nav, stage);
    h.body.appendChild(shell);
  });
}
