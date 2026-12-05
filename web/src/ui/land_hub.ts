import type { Land } from "../scenes/land.js";
import { createDomModal } from "./modals.ts";
import { mountDomLandRepairRows, mountDomLandWater } from "./sea_modals.ts";

export interface LandWorkbench {
  report: (text?: string) => void;
  confirm: (text: string) => Promise<boolean>;
  repairAmount: (text: string | undefined, max: number) => Promise<number | null>;
  play: <T>(scene: () => Promise<T>) => Promise<T>;
  showWater: () => void;
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = "") {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  return el;
}

function button(text: string, click: () => void, className = "uw2-btn") {
  const btn = element("button", className, text);
  btn.type = "button";
  btn.addEventListener("click", click);
  return btn;
}

/** 同一次上陆共用的概览、操作页与结果区。 */
export async function runDomLandHub(land: Land, discovery: boolean): Promise<void> {
  if (land.mustLeave()) return;
  const tabs = ["探索", "补水", "修理"];
  const overview = element("div", "uw2-land-overview");
  overview.setAttribute("aria-live", "polite");
  const toolbar = element("div", "uw2-modal-toolbar");
  const prompt = element("div", "uw2-land-prompt");
  const notice = element("div", "uw2-speech-box uw2-land-notice");
  notice.setAttribute("role", "status");
  notice.hidden = true;
  const pane = element("div", "uw2-pane uw2-land-panel");
  let active = 0;
  let waterReady = false;
  let busy = false;
  let cancelPrompt: (() => void) | undefined;
  let h: ReturnType<typeof createDomModal> | undefined;
  let exitCheck: ReturnType<typeof setInterval> | undefined;

  try {
    await new Promise<void>((resolve, reject) => {
      const report = (text?: string) => {
        notice.textContent = text ?? "";
        notice.hidden = !text;
      };

      const ask = <T,>(text: string, cancel: T, controls: (finish: (value: T) => void) => HTMLElement) =>
        new Promise<T>(answer => {
          const finish = (value: T) => {
            if (!cancelPrompt) return;
            cancelPrompt = undefined;
            prompt.replaceChildren();
            answer(value);
          };
          cancelPrompt = () => finish(cancel);
          const box = element("div", "uw2-action-box");
          box.append(element("div", "uw2-speech-box", text), controls(finish));
          prompt.append(box);
          box.querySelector<HTMLElement>("input, .uw2-btn-primary")?.focus();
        });

      const updateOverview = (s: ReturnType<Land["overview"]>) => {
        const facts = element("div", "uw2-land-facts");
        for (const label of [
          s.discovery, `向导 ${s.guides} 人`, `粮食 ${s.food / 10} 桶`, `淡水 ${s.water / 10} 桶`,
          `木材 ${s.material} 单位`, `水手 ${s.crew} 人`, `船只 ${s.ships} 艘`,
        ]) facts.append(element("span", "uw2-slot-sub", label));
        overview.replaceChildren(element("div", "uw2-pane-title", s.location), facts);
      };

      const render = () => {
        const overviewState = land.overview();
        updateOverview(overviewState);
        tabButtons.forEach((btn, i) => {
          btn.classList.toggle("active", i === active);
          btn.setAttribute("aria-pressed", String(i === active));
        });
        pane.replaceChildren();
        if (active === 0) {
          const actions = element("div", "uw2-step-row");
          if (discovery) {
            actions.append(
              button("调查", () => run(() => land.investigate())),
              button("雇向导（粮食 2 桶）", () => run(() => land.guides())),
              button("狩猎", () => run(() => land.hunt())),
            );
          }
          actions.append(button("搜索", () => run(() => land.search())));
          pane.append(actions);
        } else if (active === 1) {
          if (waterReady) {
            mountDomLandWater(pane, land.waterOptions(), adds => run(() => {
              land.applyWater(adds);
              report(`已补充淡水 ${Array.from(adds.values()).reduce((sum, n) => sum + n, 0)} 桶。`);
            }));
          } else {
            const actions = element("div", "uw2-step-row");
            actions.append(button("搜索水源", () => run(() => land.water())));
            pane.append(actions);
          }
        } else {
          const material = overviewState.material & 0xffff;
          if (!material) pane.append(element("div", "uw2-speech-box", "舰队没有可用的木材。"));
          const ships = element("div", "uw2-land-repair-grid");
          for (const { slot, name, rows } of land.repairShips()) {
            const card = element("div", "uw2-action-box");
            card.append(element("div", "uw2-pane-title", name || `船只 ${slot + 1}`));
            mountDomLandRepairRows(card, rows, index => run(() => land.repairDo(slot, index)), !!material);
            ships.append(card);
          }
          pane.append(ships);
        }
      };

      const setBusy = (value: boolean) => {
        busy = pane.inert = value;
        tabButtons.forEach(btn => { btn.disabled = value; });
        if (h) h.headerRight.inert = value;
      };
      const run = async (action: () => unknown) => {
        if (busy) return;
        if (land.mustLeave()) { resolve(); return; }
        setBusy(true);
        report();
        const previousTab = active;
        const scrollTop = h?.body.scrollTop ?? 0;
        try {
          if (await action() === true || land.mustLeave()) { resolve(); return; }
          render();
          if (h) h.body.scrollTop = previousTab === active ? scrollTop : 0;
        } catch (error) {
          reject(error);
        } finally {
          setBusy(false);
        }
      };

      const leave = () => run(async () => (await land.leave()) === 0);
      const back = () => {
        if (cancelPrompt) cancelPrompt();
        else void leave();
        return true;
      };
      const mount = () => {
        h = createDomModal({ title: "上陆探索", size: "wide", onBack: back });
        h.headerRight.replaceChildren(
          button("留在岸上", () => run(() => { land.stay(discovery); return true; })),
          button("返回海面", leave),
        );
        h.headerRight.inert = busy;
        h.modal.classList.add("uw2-land-hub");
        h.modal.insertBefore(overview, h.body);
        h.modal.insertBefore(toolbar, h.body);
        h.modal.insertBefore(prompt, h.body);
        h.body.append(notice, pane);
      };

      land.workbench = {
        report,
        confirm: text => ask(text, false, finish => {
          const actions = element("div", "uw2-step-row");
          actions.append(button("否", () => finish(false)), button("是", () => finish(true), "uw2-btn uw2-btn-primary"));
          return actions;
        }),
        repairAmount: (text, max) => ask<number | null>(text || `可使用 ${max} 单位木材。`, null, finish => {
          const form = element("form", "uw2-step-row");
          const input = element("input", "uw2-amount-input");
          input.type = "number";
          input.required = true;
          input.min = "0";
          input.max = String(max);
          input.step = "1";
          input.value = "0";
          input.setAttribute("aria-label", "使用木材数量");
          const submit = element("button", "uw2-btn uw2-btn-primary", "确认修理");
          submit.type = "submit";
          form.append(input, button("最大", () => { input.value = String(max); }), button("取消", () => finish(null)), submit);
          form.addEventListener("submit", e => {
            e.preventDefault();
            if (input.reportValidity()) finish(input.valueAsNumber);
          });
          return form;
        }),
        async play(scene) {
          h?.close();
          h = undefined;
          try {
            return await scene();
          } finally {
            if (!land.mustLeave()) mount();
          }
        },
        showWater() { waterReady = true; active = 1; },
      };

      const tabButtons = tabs.map((text, i) => button(text, () => {
        if (busy || active === i) return;
        active = i;
        if (h) h.body.scrollTop = 0;
        render();
        if (i === 1 && !waterReady) void run(() => land.water());
      }, "uw2-btn uw2-tab-btn"));
      toolbar.append(...tabButtons);
      mount();
      render();
      exitCheck = setInterval(() => {
        if ((!busy || cancelPrompt) && land.mustLeave()) {
          if (busy) cancelPrompt?.();
          else resolve();
        }
      }, 100);
    });
  } finally {
    clearInterval(exitCheck);
    land.workbench = null;
    h?.close();
  }
}
