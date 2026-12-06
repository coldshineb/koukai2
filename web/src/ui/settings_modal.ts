// ui/settings_modal.ts — 独立现代环境设置弹窗（标题画面与游戏内共用）
import { toSimp } from "./text_util.ts";
import { createDomModal } from "./modal_base.ts";

export interface DomSettingsToggle {
  label: string;
  onText: string;
  offText: string;
  hint?: string;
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

/** 独立现代环境设置界面（开关分段钮 + 可拖拽古铜金滑杆 + 复刻扩展开关，标题画面与游戏内共用） */
export function runDomSettingsModal(opts: {
  title: string;
  toggles: DomSettingsToggle[];
  choices?: DomSettingsChoice[];
  sliders: DomSettingsSlider[];
  ruleToggles?: DomSettingsToggle[];
  assistToggles?: DomSettingsToggle[];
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

    const wrap = document.createElement("div");
    wrap.className = "uw2-settings-wrap";

    const renderToggleSection = (heading: string, items: DomSettingsToggle[], compactLabel = true) => {
      if (!items.length) return;
      const sec = document.createElement("div");
      sec.className = "uw2-settings-section";
      const hd = document.createElement("div");
      hd.className = "uw2-settings-heading";
      hd.textContent = heading;
      sec.appendChild(hd);

      items.forEach(item => {
        const row = document.createElement("div");
        row.className = "uw2-settings-row";

        const labelWrap = document.createElement("div");
        labelWrap.style.cssText = "display:flex;flex-direction:column;gap:2px;flex:1;min-width:0;";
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

        let busy = false;
        const setTarget = async (wantOn: boolean) => {
          if (busy || item.get() === wantOn) return;
          busy = true;
          try { await item.toggle(); } finally { busy = false; sync(); }
        };
        btnOn.addEventListener("click", () => { void setTarget(true); });
        btnOff.addEventListener("click", () => { void setTarget(false); });
        sync();

        seg.append(btnOn, btnOff);
        row.append(labelWrap, seg);
        sec.appendChild(row);
      });
      wrap.appendChild(sec);
    };

    renderToggleSection("显示与音频", opts.toggles, true);

    if (opts.choices?.length) {
      const displaySec = wrap.firstElementChild;
      if (displaySec) {
        opts.choices.forEach(item => {
          const row = document.createElement("div");
          row.className = "uw2-settings-row";

          const labelWrap = document.createElement("div");
          labelWrap.style.cssText = "display:flex;flex-direction:column;gap:2px;flex:1;min-width:0;";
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

          let busy = false;
          for (const opt of item.options) {
            const b = document.createElement("button");
            b.type = "button";
            b.className = "uw2-seg-btn";
            b.textContent = opt.label;
            b.addEventListener("click", async () => {
              if (busy || item.get() === opt.value) return;
              busy = true;
              try { await item.set(opt.value); } finally { busy = false; sync(); }
            });
            btns.push({ value: opt.value, btn: b });
            seg.appendChild(b);
          }
          sync();

          row.append(labelWrap, seg);
          displaySec.appendChild(row);
        });
      }
    }

    if (opts.sliders.length) {
      const sec = document.createElement("div");
      sec.className = "uw2-settings-section";
      const hd = document.createElement("div");
      hd.className = "uw2-settings-heading";
      hd.textContent = "操作与速度";
      sec.appendChild(hd);

      opts.sliders.forEach(item => {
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

        range.addEventListener("input", () => {
          item.set(Number(range.value));
          sync();
        });
        minusBtn.addEventListener("click", () => {
          item.set(Math.max(item.min, item.get() - 1));
          sync();
        });
        plusBtn.addEventListener("click", () => {
          item.set(Math.min(item.max, item.get() + 1));
          sync();
        });
        sync();

        ctrl.append(minusBtn, range, plusBtn, valBadge);
        row.append(lbl, ctrl);
        sec.appendChild(row);
      });
      wrap.appendChild(sec);
    }

    if (opts.ruleToggles?.length) {
      renderToggleSection("复刻扩展选项（独立开关）", opts.ruleToggles, false);
    }

    if (opts.assistToggles?.length) {
      renderToggleSection("辅助与便捷选项（默认关）", opts.assistToggles, false);
    }

    if (opts.updateInfo) {
      const updInfo = opts.updateInfo;
      renderToggleSection("版本与更新", [updInfo.autoCheckToggle], false);
      const lastSec = wrap.lastElementChild;
      if (lastSec) {
        const row = document.createElement("div");
        row.className = "uw2-settings-row";

        const labelWrap = document.createElement("div");
        labelWrap.style.cssText = "display:flex;flex-direction:column;gap:2px;flex:1;min-width:0;";
        const lbl = document.createElement("span");
        lbl.className = "uw2-settings-label";
        lbl.textContent = updInfo.buildLabel;
        const hintEl = document.createElement("span");
        hintEl.className = "uw2-settings-hint";
        hintEl.textContent = updInfo.buildHint;
        labelWrap.append(lbl, hintEl);

        const checkBtn = document.createElement("button");
        checkBtn.type = "button";
        checkBtn.className = "uw2-btn";
        checkBtn.textContent = "检查更新与日志";
        checkBtn.addEventListener("click", () => { void updInfo.onOpenUpdate(); });

        row.append(labelWrap, checkBtn);
        lastSec.appendChild(row);
      }
    }

    h.body.appendChild(wrap);

    const footer = document.createElement("div");
    footer.className = "uw2-modal-footer";
    const okBtn = document.createElement("button");
    okBtn.type = "button";
    okBtn.className = "uw2-btn uw2-btn-primary";
    okBtn.textContent = "完成";
    okBtn.addEventListener("click", done);
    footer.appendChild(okBtn);
    h.modal.appendChild(footer);
  });
}
