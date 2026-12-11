import type { Land } from "../scenes/land.ts";
import { personPortrait } from "../model/world_helpers.ts";
import { renderTalkCardHead } from "./buildings/shared.ts";
import { createDomModal, createSegGroup } from "./modal_base/modal.ts";
import { getPersonPortraitSrc } from "./modal_base/stack.ts";
import { syncTabButtons } from "./modal_base/navigation.ts";
import { mountDomLandRepairRows, mountDomLandWater } from "./sea_modal.ts";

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
  if (text) el.textContent = text;
  return el;
}

function button(text: string, click: () => void, className = "uw2-btn") {
  const btn = element("button", className, text);
  btn.type = "button";
  btn.addEventListener("click", click);
  return btn;
}

function kvRow(label: string, val: string) {
  const row = element("div", "uw2-kv-row");
  row.append(element("span", "uw2-kv-label", label), element("span", "uw2-kv-val", val));
  return row;
}

export async function runDomLandHub(land: Land, discovery: boolean): Promise<void> {
  if (land.mustLeave()) return;
  const title = land.landTitle();
  const labels = land.menuLabels(discovery);
  const [departLabel, repairLabel, exploreLabel, restLabel, feastLabel, raidLabel] = discovery
    ? [labels[3], "", labels[0], labels[4], labels[1], labels[2]]
    : [labels[0], labels[1], labels[2], labels[3], "", ""];
  const coastTabs = [exploreLabel, repairLabel];

  const locPill = element("span", "uw2-pill");
  const statusPill = element("span", "uw2-pill");
  const toolbar = element("div", "uw2-modal-toolbar");
  const pane = element("div", "uw2-pane uw2-land-panel");
  const footerToast = element("span", "uw2-land-footer-hint");
  footerToast.setAttribute("role", "status");
  footerToast.setAttribute("aria-live", "polite");
  let restBtn!: HTMLButtonElement;
  let departBtn!: HTMLButtonElement;

  let active = 0;
  let waterReady = false;
  let busy = false;
  let lastReport = "";
  let inlineConfirm: { text: string; finish: (ok: boolean) => void } | null = null;
  let cancelPrompt: (() => void) | undefined;
  let h: ReturnType<typeof createDomModal> | undefined;
  let exitCheck: ReturnType<typeof setInterval> | undefined;

  try {
    await new Promise<void>((resolve, reject) => {
      const hasInlineConsole = () => discovery || (active === 0 && !waterReady);

      const syncFooterToast = () => {
        if (!hasInlineConsole() && lastReport) {
          footerToast.className = "uw2-land-footer-toast";
          footerToast.textContent = lastReport;
        } else {
          footerToast.className = "uw2-land-footer-hint";
          footerToast.textContent = "";
        }
      };

      const syncPaneInteractivity = () => {
        pane.inert = busy && !inlineConfirm;
      };

      const setBusy = (value: boolean) => {
        busy = value;
        syncPaneInteractivity();
        if (!discovery) toolbar.querySelectorAll("button").forEach(btn => { btn.disabled = value; });
        if (restBtn) restBtn.disabled = value;
        if (departBtn) departBtn.disabled = value;
      };

      const syncHeaderPills = (s: ReturnType<Land["overview"]>) => {
        locPill.textContent = s.name;
        if (discovery) {
          statusPill.textContent = s.discovery;
          statusPill.className = `uw2-pill ${s.discovered ? "ok" : ""}`;
        } else {
          statusPill.textContent = `水 ${Math.trunc(s.water / 10)} · 粮 ${Math.trunc(s.food / 10)} · 资材 ${s.material}`;
          statusPill.className = "uw2-pill";
        }
      };

      const buildConsoleSplit = (s: ReturnType<Land["overview"]>) => {
        const split = element("div", "uw2-land-split");
        const left = element("div", "uw2-action-box uw2-land-status-card");

        if (discovery) {
          const disc = s.discoveryDetails;
          if (disc) {
            const dHead = element("div", "uw2-land-disc-head");
            if (disc.imageUrl) {
              const img = document.createElement("img");
              img.className = "uw2-land-disc-img";
              img.src = disc.imageUrl;
              img.alt = disc.title || "";
              dHead.append(img);
            }
            const dMeta = document.createElement("div");
            dMeta.style.cssText = "display:flex;flex-direction:column;gap:3px;min-width:0;";
            dMeta.append(
              element("div", "uw2-detail-title", disc.title),
              element("div", "uw2-detail-sub", `${disc.category} · ${disc.importance}`),
            );
            dHead.append(dMeta);
            left.append(dHead);
            if (disc.description) left.append(element("div", "uw2-land-disc-desc", disc.description));
            left.append(element("div", "uw2-land-divider"));
          } else {
            left.append(element("div", "uw2-pane-title", "现场情报"), kvRow("地点", s.location));
          }
          left.append(
            kvRow("友好度", String(s.guides)),
            kvRow("粮食", String(Math.trunc(s.food / 10))),
            kvRow("水", String(Math.trunc(s.water / 10))),
            kvRow("资材", String(s.material)),
            kvRow("舰队", `${s.ships} 艘 · 水手 ${s.crew}`),
          );
        } else {
          left.append(
            element("div", "uw2-pane-title", "舰队与补给"),
            kvRow("地点", s.location),
            kvRow("粮食", String(Math.trunc(s.food / 10))),
            kvRow("水", String(Math.trunc(s.water / 10))),
            kvRow("资材", String(s.material)),
            kvRow("舰队", `${s.ships} 艘 · 水手 ${s.crew}`),
          );
          const ships = land.waterOptions()?.ships ?? [];
          if (ships.length) {
            const mini = element("div", "uw2-land-ship-mini");
            for (const sh of ships) {
              const row = element("div", "uw2-land-ship-row");
              row.append(
                element("span", "", sh.name),
                element("span", "uw2-slot-sub", `水 ${Math.trunc(sh.waterRaw / 10)} · 余舱 ${sh.free}`),
              );
              mini.append(row);
            }
            left.append(element("div", "uw2-land-divider"), mini);
          }
        }

        const right = element("div", "uw2-action-box uw2-land-console");
        const speaker = land.speakerInfo();
        const portraitSrc = land.c?.art
          ? getPersonPortraitSrc(land.c.art, personPortrait(land.m.person(speaker.personId)))
          : null;
        const { head } = renderTalkCardHead(speaker.name, speaker.roleLabel, portraitSrc);

        const speech = element(
          "div",
          `uw2-speech-box uw2-land-speech${inlineConfirm ? " is-confirm" : ""}`,
          inlineConfirm ? inlineConfirm.text : lastReport,
        );

        const actions = element("div", "uw2-land-actions");
        let confirmYesBtn: HTMLButtonElement | null = null;
        if (inlineConfirm) {
          const cur = inlineConfirm;
          const noBtn = button("否", () => cur.finish(false), "uw2-btn");
          confirmYesBtn = button("是", () => cur.finish(true), "uw2-btn uw2-btn-primary");
          actions.append(noBtn, confirmYesBtn);
        } else if (discovery) {
          actions.append(
            button(exploreLabel, () => run(() => land.investigate()), s.discovered ? "uw2-btn" : "uw2-btn uw2-btn-primary"),
            button(feastLabel, () => run(() => land.guides())),
            button(raidLabel, () => run(() => land.hunt())),
          );
        } else {
          actions.append(button(exploreLabel, () => run(() => land.search()), "uw2-btn uw2-btn-primary"));
        }

        right.append(head, speech, actions);
        split.append(left, right);
        return { split, confirmYesBtn };
      };

      const render = () => {
        const s = land.overview();
        syncHeaderPills(s);
        syncFooterToast();
        syncPaneInteractivity();

        if (!discovery) {
          syncTabButtons(
            toolbar,
            coastTabs.map((label, i) => ({
              key: i,
              label,
              active: i === active,
              disabled: busy,
              onClick: () => {
                if (busy || active === i) return;
                active = i;
                if (h) h.body.scrollTop = 0;
                render();
              },
            })),
          );
        }

        pane.replaceChildren();
        if (hasInlineConsole()) {
          const { split, confirmYesBtn } = buildConsoleSplit(s);
          pane.append(split);
          confirmYesBtn?.focus();
          return;
        }

        if (active === 0) {
          mountDomLandWater(pane, land.waterOptions(), adds => run(() => {
            land.applyWater(adds);
            const total = Array.from(adds.values()).reduce((sum, n) => sum + n, 0);
            report(`+${total} 桶`);
          }));
        } else {
          const material = s.material;
          if (!material) pane.append(element("div", "uw2-speech-box", land.msg(0x1a3) || "没有资材。"));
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

      const report = (text?: string) => {
        lastReport = text ?? "";
        syncFooterToast();
        if (hasInlineConsole() && pane.isConnected) {
          const speechEl = pane.querySelector<HTMLElement>(".uw2-land-speech");
          if (speechEl && !inlineConfirm) {
            speechEl.textContent = lastReport;
          }
        }
      };

      const askStackedConfirm = (text: string): Promise<boolean> =>
        new Promise(answer => {
          let settled = false;
          const finish = (ok: boolean) => {
            if (settled) return;
            settled = true;
            cancelPrompt = undefined;
            dlg.close();
            answer(ok);
          };
          cancelPrompt = () => finish(false);
          const dlg = createDomModal({
            title: "是 / 否",
            size: "sm",
            cancelable: true,
            onCancel: () => finish(false),
          });
          const speaker = land.speakerInfo();
          const portraitSrc = land.c?.art
            ? getPersonPortraitSrc(land.c.art, personPortrait(land.m.person(speaker.personId)))
            : null;
          const { head } = renderTalkCardHead(speaker.name, speaker.roleLabel, portraitSrc);
          const box = element("div", "uw2-speech-box", text);
          const row = element("div", "uw2-dialog-actions");
          const noBtn = button("否", () => finish(false), "uw2-btn");
          const yesBtn = button("是", () => finish(true), "uw2-btn uw2-btn-primary");
          row.append(noBtn, yesBtn);
          dlg.body.append(head, box, row);
          yesBtn.focus();
        });

      const run = async (action: () => unknown) => {
        if (busy) return;
        if (land.mustLeave()) { resolve(); return; }
        setBusy(true);
        lastReport = "";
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
        h = createDomModal({ title, size: discovery ? "md" : "wide", onBack: back });
        h.modal.classList.add("uw2-land-hub");
        if (discovery) h.modal.classList.add("is-village");
        h.headerRight.prepend(locPill, statusPill);
        if (!discovery) h.modal.insertBefore(toolbar, h.body);
        h.body.append(pane);

        const footer = element("div", "uw2-modal-footer");
        const footActions = element("div", "uw2-step-row");
        restBtn = button(restLabel, () => run(() => { land.stay(discovery); return true; }));
        departBtn = button(departLabel, leave, "uw2-btn uw2-btn-primary");
        restBtn.disabled = busy;
        departBtn.disabled = busy;
        footActions.append(restBtn, departBtn);
        footer.append(footerToast, footActions);
        h.modal.append(footer);
      };

      const workbench: LandWorkbench = {
        report,
        confirm: text => {
          if (!hasInlineConsole()) return askStackedConfirm(text);
          return new Promise<boolean>(answer => {
            let settled = false;
            const finish = (ok: boolean) => {
              if (settled) return;
              settled = true;
              cancelPrompt = undefined;
              inlineConfirm = null;
              syncPaneInteractivity();
              render();
              answer(ok);
            };
            cancelPrompt = () => finish(false);
            inlineConfirm = { text, finish };
            render();
          });
        },
        repairAmount: (text, max) =>
          new Promise<number | null>(answer => {
            let settled = false;
            const finish = (val: number | null) => {
              if (settled) return;
              settled = true;
              cancelPrompt = undefined;
              dlg.close();
              answer(val && val > 0 ? val : null);
            };
            cancelPrompt = () => finish(null);
            const dlg = createDomModal({
              title: repairLabel || "紧急修理",
              size: "sm",
              cancelable: true,
              closeLabel: "取消",
              onCancel: () => finish(null),
            });
            const promptEl = element("div", "uw2-speech-box", text || `使用多少资材（0--${max}）？`);
            const form = document.createElement("form");
            form.style.cssText = "display:flex;flex-direction:column;gap:10px;";

            let curVal = max;
            const slider = document.createElement("input");
            slider.type = "range";
            slider.className = "uw2-slider";
            slider.min = "0";
            slider.max = String(max);
            slider.value = String(curVal);

            const numInput = element("input", "uw2-amount-input");
            numInput.type = "number";
            numInput.required = true;
            numInput.min = "0";
            numInput.max = String(max);
            numInput.step = "1";
            numInput.value = String(curVal);
            numInput.setAttribute("aria-label", "使用资材数量");

            const syncVal = (v: number) => {
              curVal = Math.max(0, Math.min(max, Math.trunc(v || 0)));
              slider.value = String(curVal);
              numInput.value = String(curVal);
            };
            slider.addEventListener("input", () => syncVal(Number(slider.value)));
            numInput.addEventListener("input", () => syncVal(Number(numInput.value)));

            const quick = element("div", "uw2-step-row");
            const quickSeg = createSegGroup([
              { label: "清空", onClick: () => syncVal(0) },
              { label: "最大", onClick: () => syncVal(max) },
            ]);
            quick.append(quickSeg.root);

            const row = element("div", "uw2-dialog-actions");
            const cancelBtn = button("取消", () => finish(null), "uw2-btn");
            const submit = element("button", "uw2-btn uw2-btn-primary", "确定");
            submit.type = "submit";
            row.append(cancelBtn, submit);

            form.append(promptEl, slider, numInput, quick, row);
            form.addEventListener("submit", e => {
              e.preventDefault();
              if (numInput.reportValidity()) finish(numInput.valueAsNumber);
            });
            dlg.body.append(form);
            submit.focus();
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
        showWater() { waterReady = true; active = 0; },
      };
      land.workbench = workbench;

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
