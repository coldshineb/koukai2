// ui/info_modal/lord.ts — 领主窗口与雇佣工资表单
import { MenuId } from "../../model/flags.ts";
import { MessageId } from "../../text/message_ids.ts";
import { GameConst } from "../../model/flags.ts";
import { WorldConst, personPortrait } from "../../model/world_helpers.ts";
import { cleanText } from "../../text/text_util.ts";
import { renderTalkCardHead } from "../buildings/shared.ts";
import { createDomModal, createSegGroup, getPersonPortraitSrc, splitLordHeader } from "../modal_base.ts";
import { getGaidenActiveMissions, getGaidenContracts } from "../../game/gaiden_info.ts";

export const s16 = (v: number) => (v << 16) >> 16;
export const umin = (a: number, b: number) => ((a & 0xffff) > (b & 0xffff) ? b & 0xffff : a & 0xffff);

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) {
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

/** 独立「主公情报」弹窗（由左上角主角卡片 / 快捷键 C 打开） */
export async function runDomLordModal(cmd: any): Promise<void> {
  const c = cmd.c, m = cmd.st.model, p = cmd.p, art = c.art;
  const dec = (bts: string) => cleanText(bts);

  const lab = c.menuItems(MenuId.FAME_TYPES), hd = m.heroInfo();
  const money = m.globals.money;
  const heroP = m.heroPerson();

  return new Promise(resolve => {
    const h = createDomModal({
      title: "主公情报",
      size: "md",
      cancelable: true,
      closeLabel: "关闭",
      onCancel: () => resolve(),
    });
    h.modal.classList.add("uw2-lord-modal");

    if (m.isGaiden) {
      const { mainTask, guildTask } = getGaidenActiveMissions(c, m);
      const contracts = getGaidenContracts(m);
      const gdRow = element("div", "uw2-split");
      gdRow.style.flex = "0 0 auto";
      gdRow.style.marginBottom = "10px";

      const workBox = element("div", "uw2-action-box");
      workBox.append(element("div", "uw2-pane-title", "工作"));
      if (!mainTask && !guildTask) {
        const empty = element("div", "", "无");
        empty.style.cssText = "font-size:14px;color:var(--uw2-ink-muted);";
        workBox.append(empty);
      } else {
        if (mainTask) {
          const mt = element("div", "", mainTask);
          mt.style.cssText = "font-size:14px;font-weight:700;color:#7a4f12;line-height:1.6;";
          workBox.append(mt);
        }
        if (guildTask) {
          const gt = element("div", "", guildTask);
          gt.style.cssText = "font-size:14px;color:var(--uw2-ink);line-height:1.6;";
          workBox.append(gt);
        }
      }

      const contractBox = element("div", "uw2-action-box");
      contractBox.append(element("div", "uw2-pane-title", "合同"));
      for (const [lbl, val] of [["学者", contracts.scholar], ["地图", contracts.mapmaker]] as const) {
        const line = document.createElement("div");
        line.style.cssText = "display:flex;justify-content:space-between;gap:8px;font-size:14px;line-height:1.6;";
        line.innerHTML = `<span style="color:var(--uw2-ink-muted);font-weight:600;">${lbl}：</span><span style="color:var(--uw2-ink);font-weight:600;">${val}</span>`;
        contractBox.append(line);
      }
      gdRow.append(workBox, contractBox);
      h.body.append(gdRow);
    }

    const split = element("div", "uw2-split");
    const left = element("div", "uw2-pane");
    const topCard = element("div", "uw2-action-box");
    topCard.style.cssText = "flex-direction:row;align-items:center;gap:14px;";
    const img = document.createElement("img");
    img.className = "uw2-portrait-img";
    void getPersonPortraitSrc(art, personPortrait(heroP), { isGaiden: m.isGaiden, personId: m.globals.hero }).then(src => { if (src) img.src = src; });
    topCard.append(img);

    const [moneyHdr, contribHdr] = splitLordHeader(c.messageString!(MessageId.HeroInfoGoldAndContribution));
    const heroName = c.messageString!(MessageId.PersonInfoFullName, heroP.givenName, heroP.familyName);
    const bars = Math.trunc(money / 10000);
    const gold = money % 10000;
    const mCol = document.createElement("div");
    mCol.style.cssText = "flex:1;min-width:0;display:flex;flex-direction:column;gap:6px;";
    mCol.append(element("div", "uw2-pane-title", heroName || moneyHdr));
    const moneyKv = element("div", "uw2-kv-list");
    for (const [lb, v] of [["金块", bars.toLocaleString()], ["金币", gold.toLocaleString()]] as const) {
      const row = element("div", "uw2-kv-row");
      row.append(element("span", "uw2-kv-label", lb), element("span", "uw2-kv-val is-gold", v));
      moneyKv.append(row);
    }
    mCol.append(moneyKv);
    topCard.append(mCol);

    const fameBox = element("div", "uw2-action-box");
    fameBox.append(element("div", "uw2-pane-title", c.messageString!(MessageId.HeroInfoFame)));
    const fameVals = [hd.tradeFame, hd.pirateFame, hd.adventureFame];
    for (let i = 0; i < 3; i++) {
      const val = fameVals[i];
      const row = document.createElement("div");
      const hdr = document.createElement("div");
      hdr.style.cssText = "display:flex;justify-content:space-between;align-items:baseline;font-size:13.5px;margin-bottom:4px;";
      hdr.append(element("span", "uw2-kv-label", dec(lab[i])), element("span", "uw2-kv-val", val.toLocaleString()));
      const track = document.createElement("div");
      track.className = "uw2-bar-track";
      const fill = document.createElement("div");
      fill.className = "uw2-bar-fill";
      fill.style.width = `${Math.min(100, (val / GameConst.MAX_FAME) * 100)}%`;
      track.append(fill);
      row.append(hdr, track);
      fameBox.append(row);
    }
    left.append(topCard, fameBox);

    const right = element("div", "uw2-action-box");
    right.append(element("div", "uw2-pane-title", contribHdr));
    for (let i = 0; i < WorldConst.TOTAL_COUNTRIES; i++) {
      const v = hd.getCountryStanding(i), diff = v - 100;
      const diffTxt = diff > 0 ? `+${diff}` : String(diff);
      const row = document.createElement("div");
      const hdr = document.createElement("div");
      hdr.style.cssText = "display:flex;justify-content:space-between;align-items:baseline;font-size:13.5px;margin-bottom:4px;";
      const nLbl = element("span", "uw2-kv-label", dec(p.nations[i]));
      const vEl = element("span", "uw2-kv-val", diffTxt);
      vEl.style.color = v >= 100 ? "#247544" : "#b83d3d";
      hdr.append(nLbl, vEl);
      const track = document.createElement("div");
      track.className = "uw2-bar-track";
      const fill = document.createElement("div");
      fill.className = `uw2-bar-fill ${v >= 100 ? "green" : "red"}`;
      fill.style.width = `${Math.min(100, (v / 200) * 100)}%`;
      track.append(fill);
      row.append(hdr, track);
      right.append(row);
    }
    split.append(left, right);
    h.body.append(split);
  });
}

/** 单个船员酬金设定表单（内嵌于「人物」情报页） */
export function mountMateWageForm(
  cmd: any,
  container: HTMLElement,
  pid: number,
  opts?: { onApplied?: (pid: number) => void; showHead?: boolean },
): () => void {
  const { c, m } = cmd;
  const message = (id: number) => c.messageString!(id);
  const name = () => cmd.dec(m.person(pid).givenName);

  const renderForm = (notice = "", focusInput = false) => {
    const terms = cmd.wageTerms(pid);
    container.replaceChildren();
    if (opts?.showHead !== false) {
      const portraitSrc = c.art ? getPersonPortraitSrc(c.art, personPortrait(m.person(pid)), { isGaiden: m.isGaiden, personId: pid }) : null;
      const { head } = renderTalkCardHead(name(), cmd.crewRoleLabel(pid), portraitSrc);
      container.append(head);
    }

    const loyaltyRow = element("div", "uw2-kv-row");
    const loyaltyVal = element("span", "uw2-kv-val", String(terms.person.loyalty));
    loyaltyRow.append(element("span", "uw2-kv-label", "忠诚"), loyaltyVal);

    const wageRow = element("div", "uw2-kv-row");
    wageRow.append(element("span", "uw2-kv-label", "当前酬金"), element("span", "uw2-kv-val", String(terms.current)));

    const speech = element(
      "div",
      "uw2-speech-box",
      terms.locked ? (notice || message(MessageId.CrewSalaryUnnecessary)) : (notice || cmd.wagePromptText(pid)),
    );
    speech.setAttribute("role", "status");

    container.append(loyaltyRow, wageRow, speech);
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
    slider.setAttribute("aria-label", name());

    const ctrlRow = element("div", "uw2-step-row");
    const input = element("input", "uw2-amount-input");
    input.type = "number";
    input.min = "0";
    input.max = String(terms.max);
    input.step = "10";
    input.required = true;
    input.value = String(Math.min(terms.current, terms.max));
    input.setAttribute("aria-label", name());

    const actions = element("div", "uw2-dialog-actions");
    const resetBtn = button("重置", () => {
      speech.textContent = notice || cmd.wagePromptText(pid);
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
    const quickSeg = createSegGroup([
      { label: "+10", onClick: () => { speech.textContent = notice || cmd.wagePromptText(pid); syncDraft(Number(input.value || terms.current) + 10); } },
      { label: "+50", onClick: () => { speech.textContent = notice || cmd.wagePromptText(pid); syncDraft(Number(input.value || terms.current) + 50); } },
      { label: "+100", onClick: () => { speech.textContent = notice || cmd.wagePromptText(pid); syncDraft(Number(input.value || terms.current) + 100); } },
      { label: "满忠诚", onClick: () => { speech.textContent = notice || cmd.wagePromptText(pid); syncDraft(maxLoyWage); } },
    ]);

    ctrlRow.append(input, quickSeg.root);

    slider.addEventListener("input", () => {
      speech.textContent = notice || cmd.wagePromptText(pid);
      syncDraft(Number(slider.value));
    });
    input.addEventListener("input", () => {
      speech.textContent = notice || cmd.wagePromptText(pid);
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
        speech.textContent = message(MessageId.SalaryTooLow);
        input.focus();
        return;
      }
      const finalVal = Math.min(terms.max, Math.trunc(val));
      cmd.applyWage(terms, finalVal);
      renderForm(message(MessageId.ThankForSalary), true);
      opts?.onApplied?.(pid);
    });

    form.append(slider, ctrlRow, actions);
    container.append(form);
    syncPreview(terms.current);
    if (focusInput) input.focus();
  };

  renderForm();
  return () => renderForm();
}
