// ui/battle_hud/orders.ts — 信号条与僚舰指令
import type { NavalBattle } from "../../scenes/battle.ts";
import { cleanText } from "../../text/text_util.ts";
import { shipSlotByRef } from "../../model/world_helpers.ts";
import { ensureBattleRoot, actionCard, msgCard, bindBattleCanvasPick, appendHoverStat } from "./root.ts";
import { infoEl, type BattleInfoTab } from "./widgets.ts";
import { runDomBattleInfoModal } from "./info_modal.ts";
import { ShipOrder, Affiliation } from "../../model/battle_state.ts";

/** 右侧海战 HUD 无遮挡「信号」面板（3 个可点击开关 + 确定） */
export function runDomBattleSignal(battle: NavalBattle, cur: number): Promise<void> {
  const root = ensureBattleRoot();
  if (!root || !actionCard || !msgCard) return Promise.resolve();

  return new Promise(resolve => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("contextmenu", onCtx, true);
      if (actionCard) { actionCard.style.display = "none"; actionCard.innerHTML = ""; }
      if (msgCard) msgCard.style.display = "flex";
      resolve();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "Enter") { e.preventDefault(); e.stopPropagation(); finish(); }
    };
    const onCtx = (e: MouseEvent) => {
      if (document.body?.dataset.uw2Modal === "open") return;
      e.preventDefault(); e.stopPropagation(); finish();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("contextmenu", onCtx, true);

    const render = () => {
      msgCard!.style.display = "none";
      actionCard!.style.display = "flex";
      actionCard!.innerHTML = "";

      const f = battle.combat.ship(cur).orders;
      const head = document.createElement("div");
      head.className = "uw2-battle-action-head";
      head.innerHTML = `<span class="uw2-pane-title">全舰信号</span>`;
      const doneBtn = document.createElement("button");
      doneBtn.className = "uw2-btn uw2-btn-primary uw2-btn-sm";
      doneBtn.textContent = "确定";
      doneBtn.addEventListener("click", finish);
      head.appendChild(doneBtn);

      const grid = document.createElement("div");
      grid.className = "uw2-battle-cmd-row";
      const defs: [string, string, number][] = [
        ["行动", (f & ShipOrder.RETREAT) ? "撤离" : "继续作战", ShipOrder.RETREAT],
        ["阵形", (f & ShipOrder.CONCENTRATE) ? "集结" : "分散", ShipOrder.CONCENTRATE],
        ["态势", (f & ShipOrder.OFFENSIVE) ? "攻势" : "守势", ShipOrder.OFFENSIVE],
      ];
      for (const [label, val, bit] of defs) {
        const btn = document.createElement("button");
        btn.className = "uw2-battle-cmd-btn";
        btn.style.cssText = "display:flex;justify-content:space-between;align-items:center;";
        btn.innerHTML = `<span style="color:var(--uw2-ink-muted);font-weight:600;">${label}</span><strong>${val}</strong>`;
        btn.addEventListener("click", () => {
          battle.combat.ship(cur).orders = battle.combat.ship(cur).orders ^ bit;
          render();
        });
        grid.appendChild(btn);
      }
      actionCard!.append(head, grid);
    };
    render();
  });
}

/** 右侧海战 HUD 无遮挡「作战」单船指令面板（策略 / 战术分段直点，支持直接点选或切船） */
export async function runDomBattleShipOrders(battle: NavalBattle, B: number): Promise<void> {
  const root = ensureBattleRoot();
  if (!root || !actionCard || !msgCard) return;
  const m = battle.m, scr = battle.c?.scr;
  const canvas = scr?.canvas as HTMLCanvasElement | undefined;
  const dec = (bts: string) => cleanText(bts);
  let curB = B;

  const getAliveSubordinates = (): number[] => {
    const flag = battle.combat.fleet(battle.combat.activeFleetId).flagshipId;
    const list: number[] = [];
    for (let s = battle.combat.ship(flag).nextShipId; s; s = battle.combat.ship(s).nextShipId) {
      if (battle.alive(s)) list.push(s);
    }
    return list;
  };

  try {
    for (;;) {
      battle._selectedShip = curB;
      if (scr) scr.dirty = true;

      const shipSlot = shipSlotByRef(m, battle.combat.ship(curB).slotRef);
      const ship = m.ship(shipSlot.ship);
      const shipType = m.shipType(ship.typeId);
      const shipLabel = `${(battle.combat.ship(curB).affiliation & Affiliation.INDEX_MASK) + 1}号 ${dec(ship.name)}`;
      const subs = getAliveSubordinates();

      const action = await new Promise<{ type: "pickTarget" | "done" | "switchShip" | "inspect"; shipPtr?: number }>(resolve => {
        let settled = false;
        let unbindCanvasPick = () => {};
        const done = (v: { type: "pickTarget" | "done" | "switchShip" | "inspect"; shipPtr?: number }) => {
          if (settled) return;
          settled = true;
          window.removeEventListener("keydown", onKey, true);
          window.removeEventListener("contextmenu", onCtx, true);
          unbindCanvasPick();
          if (actionCard) { actionCard.style.display = "none"; actionCard.innerHTML = ""; }
          if (msgCard) msgCard.style.display = "flex";
          resolve(v);
        };
        const onKey = (e: KeyboardEvent) => {
          if (document.body?.dataset.uw2Modal === "open") return;
          if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done({ type: "done" }); }
        };
        const onCtx = (e: MouseEvent) => {
          if (document.body?.dataset.uw2Modal === "open") return;
          e.preventDefault(); e.stopPropagation(); done({ type: "done" });
        };

        window.addEventListener("keydown", onKey, true);
        window.addEventListener("contextmenu", onCtx, true);
        unbindCanvasPick = bindBattleCanvasPick(battle, canvas, {
          getHoverPtr: hit => (hit && hit.ptr !== curB ? hit.ptr : 0),
          onPick: hit => {
            if (hit.kind === "subordinate" && hit.ptr !== curB) {
              done({ type: "switchShip", shipPtr: hit.ptr });
            } else if (hit.kind !== "subordinate") {
              done({ type: "inspect", shipPtr: hit.ptr });
            }
          },
        });

        const renderCard = () => {
          msgCard!.style.display = "none";
          actionCard!.style.display = "flex";
          actionCard!.innerHTML = "";

          const f = battle.combat.ship(curB).orders;
          const head = document.createElement("div");
          head.className = "uw2-battle-action-head";
          const titleEl = document.createElement("span");
          titleEl.className = "uw2-pane-title";
          titleEl.textContent = `作战 · ${shipLabel}`;
          head.appendChild(titleEl);

          const navBtns = document.createElement("div");
          navBtns.className = "uw2-battle-nav-btns";
          if (subs.length > 1) {
            const idx = subs.indexOf(curB);
            const prevBtn = document.createElement("button");
            prevBtn.type = "button";
            prevBtn.className = "uw2-btn uw2-btn-sm";
            prevBtn.textContent = "◀";
            prevBtn.title = "上一艘友船";
            prevBtn.addEventListener("click", () => done({ type: "switchShip", shipPtr: subs[(idx - 1 + subs.length) % subs.length] }));

            const nextBtn = document.createElement("button");
            nextBtn.type = "button";
            nextBtn.className = "uw2-btn uw2-btn-sm";
            nextBtn.textContent = "▶";
            nextBtn.title = "下一艘友船";
            nextBtn.addEventListener("click", () => done({ type: "switchShip", shipPtr: subs[(idx + 1) % subs.length] }));
            navBtns.append(prevBtn, nextBtn);
          }
          const detailBtn = document.createElement("button");
          detailBtn.type = "button";
          detailBtn.className = "uw2-btn uw2-btn-sm";
          detailBtn.textContent = "详情";
          detailBtn.addEventListener("click", () => done({ type: "inspect", shipPtr: curB }));
          const doneBtn = document.createElement("button");
          doneBtn.type = "button";
          doneBtn.className = "uw2-btn uw2-btn-primary uw2-btn-sm";
          doneBtn.textContent = "完成";
          doneBtn.addEventListener("click", () => done({ type: "done" }));
          navBtns.append(detailBtn, doneBtn);
          head.appendChild(navBtns);

          const statusStrip = infoEl("div", "uw2-battle-order-stats");
          const durPct = shipSlot.maxDurability > 0 ? (shipSlot.durability * 100) / shipSlot.maxDurability : 0;
          const crewDanger = shipSlot.crew < shipType.minCrew || (ship.maxCrew > 0 && shipSlot.crew * 100 < ship.maxCrew * 35);
          const ammo = battle.combat.ship(curB).ammo;
          const morale = battle.combat.ship(curB).morale;
          appendHoverStat(statusStrip, "耐久", `${shipSlot.durability}/${shipSlot.maxDurability}`, durPct < 35);
          appendHoverStat(statusStrip, "水手", `${shipSlot.crew}/${ship.maxCrew}`, crewDanger);
          appendHoverStat(statusStrip, "火炮", `${shipSlot.guns}门`);
          appendHoverStat(statusStrip, "弹药", `${ammo}`);
          appendHoverStat(statusStrip, "士气", `${morale}`, morale < 35);

          const rowsWrap = document.createElement("div");
          rowsWrap.className = "uw2-battle-order-rows";

          const makeSegRow = (label: string, leftLabel: string, rightLabel: string, leftActive: boolean, onPick: (isLeft: boolean) => void) => {
            const row = document.createElement("div");
            row.className = "uw2-battle-order-row";
            const lb = document.createElement("span");
            lb.className = "uw2-battle-order-label";
            lb.textContent = label;
            const grp = document.createElement("div");
            grp.className = "uw2-battle-seg-group";
            const b1 = document.createElement("button");
            b1.type = "button";
            b1.className = `uw2-battle-seg-btn${leftActive ? " active" : ""}`;
            b1.textContent = leftLabel;
            b1.addEventListener("click", () => onPick(true));
            const b2 = document.createElement("button");
            b2.type = "button";
            b2.className = `uw2-battle-seg-btn${!leftActive ? " active" : ""}`;
            b2.textContent = rightLabel;
            b2.addEventListener("click", () => onPick(false));
            grp.append(b1, b2);
            row.append(lb, grp);
            return row;
          };

          rowsWrap.appendChild(
            makeSegRow("策略", "攻击", "退避", Boolean(f & ShipOrder.ATTACK), isAttack => {
              const curF = battle.combat.ship(curB).orders;
              battle.combat.ship(curB).orders = isAttack ? (curF | ShipOrder.OFFENSIVE | ShipOrder.ATTACK) : (curF & ~(ShipOrder.OFFENSIVE | ShipOrder.ATTACK));
              if (scr) scr.dirty = true;
              renderCard();
            }),
          );
          rowsWrap.appendChild(
            makeSegRow("战术", "炮击", "肉搏", Boolean(f & ShipOrder.GUNNERY), isGun => {
              const curF = battle.combat.ship(curB).orders;
              battle.combat.ship(curB).orders = isGun ? (curF | ShipOrder.GUNNERY) : (curF & ~ShipOrder.GUNNERY);
              if (scr) scr.dirty = true;
              renderCard();
            }),
          );

          const tgtRow = document.createElement("div");
          tgtRow.className = "uw2-battle-order-row";
          const tgtLb = document.createElement("span");
          tgtLb.className = "uw2-battle-order-label";
          tgtLb.textContent = "目标";
          const tgtCtrls = document.createElement("div");
          tgtCtrls.className = "uw2-battle-seg-group";
          let targetText = "委任";
          const hasTarget = Boolean(f & ShipOrder.HAS_TARGET);
          if (hasTarget) {
            const T = battle.combat.ship(curB).targetId;
            const sideTag = (battle.combat.ship(T).affiliation & Affiliation.REINFORCEMENT_SLOT) ? "敌援" : "敌";
            targetText = `${sideTag}·${dec(battle.shipName(battle.combat.ship(T).affiliation & Affiliation.INDEX_MASK))}`;
          }
          const tgtPill = document.createElement("span");
          tgtPill.className = `uw2-pill${hasTarget ? " err" : ""}`;
          tgtPill.textContent = targetText;
          const pickBtn = document.createElement("button");
          pickBtn.type = "button";
          pickBtn.className = "uw2-battle-seg-btn";
          pickBtn.textContent = hasTarget ? "更换" : "指定";
          pickBtn.addEventListener("click", () => done({ type: "pickTarget" }));
          tgtCtrls.append(tgtPill, pickBtn);
          if (hasTarget) {
            const clearBtn = document.createElement("button");
            clearBtn.type = "button";
            clearBtn.className = "uw2-battle-seg-btn";
            clearBtn.textContent = "清除";
            clearBtn.addEventListener("click", () => {
              battle.combat.ship(curB).orders &= ~ShipOrder.HAS_TARGET;
              battle.combat.ship(curB).targetId = 0;
              if (scr) scr.dirty = true;
              renderCard();
            });
            tgtCtrls.appendChild(clearBtn);
          }
          tgtRow.append(tgtLb, tgtCtrls);
          rowsWrap.appendChild(tgtRow);

          actionCard!.append(head, statusStrip, rowsWrap);
        };
        renderCard();
      });

      if (action.type === "done") break;
      if (action.type === "switchShip" && action.shipPtr) {
        curB = action.shipPtr;
        continue;
      }
      if (action.type === "inspect") {
        const inspectPtr = action.shipPtr || curB;
        const tab: BattleInfoTab = battle.isOwnBattleShip?.(inspectPtr) ? "ships" : "otherShips";
        const target = battle.buildBattleInfoTarget(tab, { shipPtr: inspectPtr });
        if (target?.battle) {
          await runDomBattleInfoModal(target.battle, target.tabSpec, target.data);
        }
        continue;
      }
      if (action.type === "pickTarget") {
        battle.combat.ship(curB).orders |= ShipOrder.HAS_TARGET;
        battle.combat.ship(curB).targetId = await battle.pickTargetFor();
        if (!battle.combat.ship(curB).targetId) battle.combat.ship(curB).orders &= ~ShipOrder.HAS_TARGET;
      }
    }
  } finally {
    battle._selectedShip = 0;
    battle._hoverShip = 0;
    if (canvas) canvas.style.cursor = "";
    if (scr) scr.dirty = true;
  }
}
