import { mountDomFormation } from "./info_modals.ts";
import { createDomModal, mountDomControls } from "./modals.ts";
import { UI_STR } from "./strings.ts";

type SeaAction = 0 | 1 | 2;

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) {
  const el = document.createElement(tag);
  el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

export function runDomOrderHub(cmd: any, items: Uint8Array[], disabled: number): Promise<SeaAction | null> {
  return new Promise(resolve => {
    let activeTab = -1;
    let cancelWageEdit: (() => boolean) | undefined;
    const h = createDomModal({
      title: UI_STR.cmdButtons[2],
      size: "wide",
      onCancel: () => resolve(null),
      onBack: () => activeTab === 5 && (cancelWageEdit?.() ?? false),
    });

    const toolbar = element("div", "uw2-modal-toolbar");
    h.modal.insertBefore(toolbar, h.body);
    const panels: HTMLElement[] = [];
    const selectTab = (index: number) => {
      if (activeTab === index) return;
      if (activeTab !== -1) toolbar.children[activeTab].classList.remove("active");
      activeTab = index;
      toolbar.children[index].classList.add("active");
      if (!panels[index]) {
        const panel = element("div", index === 5 ? "uw2-split narrow-left" : "uw2-pane");
        panels[index] = panel;
        if (index === 3) {
          const actions = element("div", "uw2-step-row");
          panel.append(actions);
          mountDomFormation(cmd, panel, actions);
        } else if (index === 4) {
          mountDomControls(panel, cmd.rationControls());
        } else {
          cancelWageEdit = mountDomWages(cmd, panel);
        }
      }
      h.body.replaceChildren(panels[index]);
      h.body.scrollTop = 0;
    };

    const labels = ["侦察", "交涉", "战斗", "队形变更", "粮食分配", "酬金设置"];
    items.forEach((bytes, index) => {
      const btn = element("button", index < 3 ? "uw2-btn" : "uw2-btn uw2-tab-btn",
        cmd.dec(bytes) || labels[index]);
      btn.disabled = !!(disabled & (1 << index));
      btn.addEventListener("click", () => {
        if (index >= 3) selectTab(index);
        else {
          h.close();
          resolve(index as SeaAction);
        }
      });
      toolbar.append(btn);
    });

    const firstTab = items.findIndex((_, index) => index >= 3 && !(disabled & (1 << index)));
    if (firstTab !== -1) selectTab(firstTab);
    else h.body.append(element("div", "uw2-action-box", "当前没有可用的舰队设置。"));
  });
}

function mountDomWages(cmd: any, root: HTMLElement): () => boolean {
  const { c, b, m } = cmd;
  const crew: number[] = c.persons.slice(0, b.crewCount());
  const list = element("div", "uw2-list-col");
  const detail = element("div", "uw2-action-box");
  const pane = element("div", "uw2-pane");
  pane.append(detail);
  root.append(list, pane);

  let selected = crew[0];
  let editing = false;
  const message = (id: number) => cmd.cap(() => c.message(id));
  const name = (id: number) => cmd.dec(m.person(id).givenNameBytes);
  const rows = crew.map(id => {
    const btn = element("button", "uw2-row-card", name(id));
    btn.addEventListener("click", () => {
      if (id === selected) return;
      selected = id;
      editing = false;
      render();
    });
    list.append(btn);
    return btn;
  });

  const render = (notice = "", focus = false) => {
    rows.forEach((row, index) => row.classList.toggle("selected", crew[index] === selected));
    const terms = cmd.wageTerms(selected);
    detail.replaceChildren(element("div", "uw2-pane-title", name(selected)));
    for (const [label, value] of [["忠诚", terms.person.loyalty], ["当前酬金", terms.current]]) {
      const row = element("div", "uw2-kv-row");
      row.append(element("span", "uw2-kv-label", label), element("span", "uw2-kv-val", String(value)));
      detail.append(row);
    }
    if (notice) detail.append(element("div", "uw2-speech-box", notice));
    if (terms.locked) {
      detail.append(element("div", "uw2-speech-box", message(0xdc)));
      return;
    }
    if (!editing) {
      const actions = element("div", "uw2-step-row");
      const edit = element("button", "uw2-btn uw2-btn-primary", "调整酬金");
      edit.addEventListener("click", () => { editing = true; render(); });
      actions.append(edit);
      detail.append(actions);
      if (focus) edit.focus();
      return;
    }

    const form = element("form", "uw2-action-box");
    const label = element("label", "uw2-kv-label", `新酬金（${terms.current}～${terms.max}）`);
    const input = element("input", "uw2-amount-input");
    input.type = "number";
    input.min = "0";
    input.max = String(terms.max);
    input.step = "1";
    input.required = true;
    input.value = String(Math.min(terms.current, terms.max));
    label.append(input);
    const error = element("div", "uw2-speech-box");
    error.setAttribute("role", "status");
    error.hidden = true;
    const actions = element("div", "uw2-step-row");
    const cancel = element("button", "uw2-btn", "取消");
    cancel.type = "button";
    cancel.addEventListener("click", () => cancelEdit());
    const confirm = element("button", "uw2-btn uw2-btn-primary", "确定");
    actions.append(cancel, confirm);
    form.append(label, error, actions);
    detail.append(form);
    input.focus();
    input.addEventListener("input", () => { error.hidden = true; });
    form.addEventListener("submit", event => {
      event.preventDefault();
      if (input.valueAsNumber < terms.current) {
        error.textContent = message(0xe0);
        error.hidden = false;
        input.focus();
        return;
      }
      cmd.applyWage(terms, input.valueAsNumber);
      editing = false;
      render(message(0xdf), true);
    });
  };

  const cancelEdit = () => {
    if (!editing) return false;
    editing = false;
    render("", true);
    return true;
  };
  render();
  return cancelEdit;
}
