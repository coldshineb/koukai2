// ui/battle_hud/turn.ts — 回合面板、指令菜单与是否确认
import type { NavalBattle } from "../../scenes/battle.ts";
import { ensureBattleRoot, actionCard, msgCard, bindBattleCanvasPick } from "./root.ts";
import { ShipOrder } from "../../model/battle_state.ts";

/** 右侧海战 HUD 主回合指令面板：内联「全舰信号」切换 + 6 项主指令 + 战场直点友船/情报 */
export function runDomBattleTurnPanel(
  battle: NavalBattle,
  labels: string[],
  disabledMask: number,
): Promise<{ cmd: number; shipPtr?: number; inspectShipPtr?: number }> {
  const root = ensureBattleRoot();
  if (!root || !actionCard || !msgCard) return Promise.resolve({ cmd: 0 });
  const scr = battle?.c?.scr;
  const canvas = scr?.canvas as HTMLCanvasElement | undefined;
  const cur = battle.combat.activeShipId;
  const canSignal = labels.length >= 8 && !(disabledMask & (1 << 3));

  return new Promise(resolve => {
    let settled = false;
    const cmdIndices = labels.length >= 8 ? [0, 1, 2, 5, 6, 7] : labels.map((_, i) => i);
    const enabledIndices = cmdIndices.filter(i => !(disabledMask & (1 << i)));
    let selPos = 0;

    let unbindCanvasPick = () => {};
    const done = (res: { cmd: number; shipPtr?: number; inspectShipPtr?: number }) => {
      if (settled) return;
      settled = true;
      window.removeEventListener("keydown", onKey, true);
      unbindCanvasPick();
      if (actionCard) { actionCard.style.display = "none"; actionCard.innerHTML = ""; }
      if (msgCard) msgCard.style.display = "flex";
      resolve(res);
    };

    msgCard!.style.display = "none";
    actionCard!.style.display = "flex";
    actionCard!.innerHTML = "";

    if (canSignal) {
      const sigBar = document.createElement("div");
      sigBar.className = "uw2-battle-signal-bar";
      const sigTitle = document.createElement("span");
      sigTitle.className = "uw2-pane-title";
      sigTitle.textContent = "全舰信号";
      const sigPills = document.createElement("div");
      sigPills.className = "uw2-battle-signal-pills";

      const sigDefs: { bit: number; onText: string; offText: string; onTone: "is-danger" | "is-on" }[] = [
        { bit: ShipOrder.RETREAT, onText: "撤离", offText: "作战", onTone: "is-danger" },
        { bit: ShipOrder.CONCENTRATE, onText: "集结", offText: "分散", onTone: "is-on" },
        { bit: ShipOrder.OFFENSIVE, onText: "攻势", offText: "守势", onTone: "is-danger" },
      ];
      const syncSignalBtns = () => {
        const f = battle.combat.ship(cur).orders;
        sigPills.innerHTML = "";
        for (const def of sigDefs) {
          const isOn = Boolean(f & def.bit);
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = `uw2-battle-sig-btn${isOn ? ` ${def.onTone}` : " is-ok"}`;
          btn.textContent = isOn ? def.onText : def.offText;
          btn.addEventListener("click", () => {
            const nf = battle.combat.ship(cur).orders ^ def.bit;
            battle.combat.ship(cur).orders = nf;
            for (let B = battle.combat.ship(cur).nextShipId; B; B = battle.combat.ship(B).nextShipId) {
              battle.combat.ship(B).orders = (battle.combat.ship(B).orders & ~ShipOrder.MOVE_MASK) | (nf & ShipOrder.SIGNALS) | (nf & ShipOrder.OFFENSIVE ? ShipOrder.ATTACK : 0);
            }
            if (scr) scr.dirty = true;
            syncSignalBtns();
          });
          sigPills.appendChild(btn);
        }
      };
      syncSignalBtns();
      sigBar.append(sigTitle, sigPills);
      actionCard!.appendChild(sigBar);
    }

    const head = document.createElement("div");
    head.className = "uw2-battle-action-head";
    const tEl = document.createElement("span");
    tEl.className = "uw2-pane-title";
    tEl.textContent = "战斗指令";
    head.appendChild(tEl);

    const grid = document.createElement("div");
    grid.className = cmdIndices.length <= 3 ? "uw2-battle-cmd-row" : "uw2-battle-cmd-grid";
    const btns = new Map<number, HTMLButtonElement>();

    cmdIndices.forEach(idx => {
      const dis = !!(disabledMask & (1 << idx));
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "uw2-battle-cmd-btn";
      btn.disabled = dis;
      btn.textContent = (labels[idx] || "");
      btn.addEventListener("mouseenter", () => {
        if (!dis) {
          const p = enabledIndices.indexOf(idx);
          if (p >= 0) { selPos = p; syncSel(); }
        }
      });
      btn.addEventListener("click", () => { if (!dis) done({ cmd: idx }); });
      btns.set(idx, btn);
      grid.appendChild(btn);
    });

    const syncSel = () => {
      const activeIdx = enabledIndices[selPos];
      btns.forEach((b, idx) => b.classList.toggle("selected", idx === activeIdx));
    };
    syncSel();

    const move = (step: number) => {
      if (!enabledIndices.length) return;
      selPos = (selPos + step + enabledIndices.length) % enabledIndices.length;
      syncSel();
    };

    const onKey = (e: KeyboardEvent) => {
      if (document.body?.dataset.uw2Modal === "open") return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === "ArrowUp" || e.key === "ArrowLeft" || e.code === "KeyW" || e.code === "KeyA") { e.preventDefault(); e.stopPropagation(); move(-1); }
      else if (e.key === "ArrowDown" || e.key === "ArrowRight" || e.code === "KeyS" || e.code === "KeyD") { e.preventDefault(); e.stopPropagation(); move(1); }
      else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault(); e.stopPropagation();
        const activeIdx = enabledIndices[selPos];
        if (activeIdx !== undefined) done({ cmd: activeIdx });
      }
    };

    window.addEventListener("keydown", onKey, true);
    unbindCanvasPick = bindBattleCanvasPick(battle, canvas, {
      getHoverPtr: hit => (hit ? hit.ptr : 0),
      onPick: hit => {
        if (hit.kind === "subordinate") done({ cmd: -1, shipPtr: hit.ptr });
        else done({ cmd: -1, inspectShipPtr: hit.ptr });
      },
    });

    actionCard!.append(head, grid);
  });
}

/** 在右侧海战 HUD 底部无遮挡呈现战斗指令菜单（绝不模糊或盖住左侧战场） */
export function runDomBattleMenu(
  labels: string[],
  disabledMask: number,
  cancelable: boolean,
  title = "战斗指令",
): Promise<number> {
  const root = ensureBattleRoot();
  if (!root || !actionCard || !msgCard) return Promise.resolve(cancelable ? 0xff : 0);

  return new Promise(resolve => {
    let settled = false;
    let selected = 0;
    for (let i = 0; i < labels.length; i++) {
      if (!(disabledMask & (1 << i))) { selected = i; break; }
    }

    const done = (idx: number) => {
      if (settled) return;
      settled = true;
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("contextmenu", onCtx, true);
      if (actionCard) { actionCard.style.display = "none"; actionCard.innerHTML = ""; }
      if (msgCard) msgCard.style.display = "flex";
      resolve(idx);
    };

    msgCard!.style.display = "none";
    actionCard!.style.display = "flex";
    actionCard!.innerHTML = "";

    const head = document.createElement("div");
    head.className = "uw2-battle-action-head";
    const tEl = document.createElement("span");
    tEl.className = "uw2-pane-title";
    tEl.textContent = title || "战斗指令";
    head.appendChild(tEl);
    if (cancelable) {
      const backBtn = document.createElement("button");
      backBtn.className = "uw2-btn uw2-btn-sm";
      backBtn.textContent = "返回";
      backBtn.addEventListener("click", () => done(0xff));
      head.appendChild(backBtn);
    }

    const grid = document.createElement("div");
    grid.className = labels.length <= 3 ? "uw2-battle-cmd-row" : "uw2-battle-cmd-grid";
    const btns: HTMLButtonElement[] = [];

    labels.forEach((raw, i) => {
      const dis = !!(disabledMask & (1 << i));
      const btn = document.createElement("button");
      btn.className = "uw2-battle-cmd-btn";
      btn.disabled = dis;
      btn.textContent = raw;
      btn.addEventListener("mouseenter", () => { if (!dis) { selected = i; syncSel(); } });
      btn.addEventListener("click", () => { if (!dis) done(i); });
      btns.push(btn);
      grid.appendChild(btn);
    });

    const syncSel = () => {
      btns.forEach((b, i) => b.classList.toggle("selected", i === selected));
    };
    syncSel();

    const move = (step: number) => {
      for (let k = 1; k <= labels.length; k++) {
        const next = (selected + step * k + labels.length) % labels.length;
        if (!(disabledMask & (1 << next))) { selected = next; syncSel(); break; }
      }
    };

    const onKey = (e: KeyboardEvent) => {
      if (document.body?.dataset.uw2Modal === "open") return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === "ArrowUp" || e.key === "ArrowLeft" || e.code === "KeyW" || e.code === "KeyA") { e.preventDefault(); e.stopPropagation(); move(-1); }
      else if (e.key === "ArrowDown" || e.key === "ArrowRight" || e.code === "KeyS" || e.code === "KeyD") { e.preventDefault(); e.stopPropagation(); move(1); }
      else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault(); e.stopPropagation();
        if (!(disabledMask & (1 << selected))) done(selected);
      } else if (e.key === "Escape" && cancelable) {
        e.preventDefault(); e.stopPropagation();
        done(0xff);
      }
    };
    const onCtx = (e: MouseEvent) => {
      if (document.body?.dataset.uw2Modal === "open") return;
      if (cancelable) { e.preventDefault(); e.stopPropagation(); done(0xff); }
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("contextmenu", onCtx, true);

    actionCard!.append(head, grid);
  });
}

/** 在右侧海战 HUD 底部无遮挡呈现是/否确认（同时显示完整战况提问，绝不盖住战场） */
export function runDomBattleYesNo(promptText: string, yesLabel = "是", noLabel = "否"): Promise<number> {
  const root = ensureBattleRoot();
  if (!root || !actionCard || !msgCard) return Promise.resolve(0);

  return new Promise(resolve => {
    let settled = false;
    const done = (v: number) => {
      if (settled) return;
      settled = true;
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("contextmenu", onCtx, true);
      if (actionCard) { actionCard.style.display = "none"; actionCard.innerHTML = ""; }
      if (msgCard) msgCard.style.display = "flex";
      resolve(v);
    };

    msgCard!.style.display = "none";
    actionCard!.style.display = "flex";
    actionCard!.innerHTML = "";

    const head = document.createElement("div");
    head.className = "uw2-pane-title";
    head.textContent = "确认";

    const msg = document.createElement("div");
    msg.className = "uw2-battle-msg-text";
    msg.textContent = promptText || "确定执行此操作？";

    const row = document.createElement("div");
    row.className = "uw2-dialog-actions";
    row.style.marginTop = "auto";

    const noBtn = document.createElement("button");
    noBtn.className = "uw2-btn";
    noBtn.textContent = noLabel;
    noBtn.addEventListener("click", () => done(0));

    const yesBtn = document.createElement("button");
    yesBtn.className = "uw2-btn uw2-btn-primary";
    yesBtn.textContent = yesLabel;
    yesBtn.addEventListener("click", () => done(1));

    const onKey = (e: KeyboardEvent) => {
      if (document.body?.dataset.uw2Modal === "open") return;
      if (e.key === "Enter" || e.key === "y" || e.key === "Y") { e.preventDefault(); e.stopPropagation(); done(1); }
      else if (e.key === "Escape" || e.key === "n" || e.key === "N") { e.preventDefault(); e.stopPropagation(); done(0); }
    };
    const onCtx = (e: MouseEvent) => {
      if (document.body?.dataset.uw2Modal === "open") return;
      e.preventDefault(); e.stopPropagation(); done(0);
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("contextmenu", onCtx, true);

    row.append(noBtn, yesBtn);
    actionCard!.append(head, msg, row);
  });
}
