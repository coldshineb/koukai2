// ui/battle_hud/capture.ts — 拿获舰船弹窗
import { createDomModal } from "../modal_base/modal.ts";
import { createScrollMemory } from "../modal_base/stack.ts";
import type { NavalBattle } from "../../scenes/battle.ts";
import type { BattleCapturePick } from "../../ports/protocol.ts";
import { cleanText } from "../../text/text_util.ts";
import { ShipSlotFlag } from "../../model/flags.ts";
import { shipSlotByRef } from "../../model/world_helpers.ts";
import type { WorldModel } from "../../model/schema_views.ts";
import { hideBattleHoverCard } from "./root.ts";
import { infoEl, makeSectionHeader, makePill, makeBadge, makeBarRow, makeKvRow } from "./widgets.ts";

/** 战后缴获舰船统一收编工作台：分栏预览参数、改名并勾选批量收编。 */
export function runDomBattleCaptureModal(
  battle: NavalBattle,
  opts: { count: number; left: number; slots: number[]; captains?: number[] },
): Promise<BattleCapturePick[]> {
  hideBattleHoverCard();
  const m: WorldModel = battle.m;
  const { art } = battle.c;
  const cannons = (battle.sea?.commandsObj?.()?.T?.cannons ?? []) as string[];
  const dec = (bts: string) => cleanText(bts);
  const personName = (id: number) => {
    const p = m.person(id);
    return [dec(p.givenName), dec(p.familyName)].filter(Boolean).join("·") || `#${id}`;
  };

  const count = Math.min(opts.count, opts.slots.length);
  const maxPick = Math.max(0, Math.min(opts.left, count));
  const entries = Array.from({ length: count }, (_, origIdx) => {
    const slotRef = opts.slots[origIdx];
    const slot = shipSlotByRef(m, slotRef);
    const ship = m.ship(slot.ship);
    const shipType = m.shipType(ship.typeId);
    const defaultName = dec(ship.name);
    const typeName = dec(m.ship(ship.typeId + 40).name);
    const cannonIdx = slot.flags & ShipSlotFlag.CANNON_MASK;
    const cannonName = cannons[cannonIdx] ? dec(cannons[cannonIdx]) : "无";
    const durRatio = slot.maxDurability > 0 ? slot.durability / slot.maxDurability : 0;
    const score = durRatio * 200 + slot.durability * 2 + slot.guns * 3 + slot.propulsion + slot.turn;
    const capturedCrew = Math.min(Math.trunc(slot.crew / 10), ship.maxCrew);
    return {
      origIdx,
      slotRef,
      slot,
      ship,
      shipType,
      defaultName,
      typeName,
      cannonIdx,
      cannonName,
      capturedCrew,
      durPct: Math.round(durRatio * 100),
      score,
    };
  }).sort((a, b) => b.score - a.score || a.origIdx - b.origIdx);

  if (!entries.length || maxPick <= 0) return Promise.resolve([]);

  const customNames = new Map<number, string>();
  const pickedOrder: number[] = [];
  let focusedOrigIdx = entries[0].origIdx;

  return new Promise(resolve => {
    let settled = false;
    const finish = (res: BattleCapturePick[]) => {
      if (settled) return;
      settled = true;
      h.close();
      resolve(res);
    };

    const h = createDomModal({
      title: "缴获舰船收编",
      size: "wide",
      cancelable: true,
      closeLabel: "放弃收编",
      onCancel: () => finish([]),
    });
    h.modal.classList.add("uw2-info-hub", "uw2-battle-info");
    const scrollMem = createScrollMemory(h.body);

    const confirmBtn = document.createElement("button");
    confirmBtn.type = "button";
    confirmBtn.className = "uw2-btn uw2-btn-primary";
    confirmBtn.addEventListener("click", () => {
      const picks: BattleCapturePick[] = pickedOrder.map(origIdx => {
        const ent = entries.find(e => e.origIdx === origIdx)!;
        const custom = (customNames.get(origIdx) ?? "").trim();
        return { index: origIdx, name: custom && custom !== ent.defaultName ? custom : undefined };
      });
      finish(picks);
    });
    h.headerRight.appendChild(confirmBtn);

    const toolbar = infoEl("div", "uw2-modal-toolbar uw2-battle-info-toolbar");
    const summaryText = infoEl("span", "uw2-muted");
    const quickBtns = infoEl("div", "uw2-battle-nav-btns");
    const autoPickBtn = document.createElement("button");
    autoPickBtn.type = "button";
    autoPickBtn.className = "uw2-btn uw2-btn-sm";
    autoPickBtn.textContent = "择优全选";
    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "uw2-btn uw2-btn-sm";
    clearBtn.textContent = "清空";
    quickBtns.append(autoPickBtn, clearBtn);
    toolbar.append(summaryText, quickBtns);
    h.modal.insertBefore(toolbar, h.body);

    const split = infoEl("div", "uw2-split narrow-left uw2-battle-info-split");
    const leftPane = infoEl("div", "uw2-pane");
    const listCol = infoEl("div", "uw2-list-col");
    leftPane.append(makeSectionHeader("缴获战舰", entries.length), listCol);

    const detailPane = infoEl("div", "uw2-pane uw2-battle-info-detail");
    detailPane.dataset.uw2Scroll = "1";
    split.append(leftPane, detailPane);
    h.body.appendChild(split);

    const captainNames = (opts.captains ?? []).map(personName);
    const rowTitleEls = new Map<number, HTMLElement>();

    const displayShipName = (origIdx: number, fallback: string) => {
      const custom = (customNames.get(origIdx) ?? "").trim();
      return custom || fallback;
    };

    const togglePick = (origIdx: number) => {
      const pos = pickedOrder.indexOf(origIdx);
      if (pos >= 0) pickedOrder.splice(pos, 1);
      else if (pickedOrder.length < maxPick) pickedOrder.push(origIdx);
      focusedOrigIdx = origIdx;
      renderAll();
    };

    autoPickBtn.addEventListener("click", () => {
      pickedOrder.length = 0;
      for (const ent of entries.slice(0, maxPick)) pickedOrder.push(ent.origIdx);
      renderAll();
    });
    clearBtn.addEventListener("click", () => {
      pickedOrder.length = 0;
      renderAll();
    });

    const renderList = () => {
      listCol.replaceChildren();
      rowTitleEls.clear();
      const full = pickedOrder.length >= maxPick;
      for (const ent of entries) {
        const order = pickedOrder.indexOf(ent.origIdx);
        const picked = order >= 0;
        const card = infoEl(
          "div",
          `uw2-row-card${picked ? " selected" : ""}${ent.origIdx === focusedOrigIdx ? " focused" : ""}`,
        );
        card.tabIndex = 0;
        card.addEventListener("click", () => {
          if (focusedOrigIdx === ent.origIdx) return;
          focusedOrigIdx = ent.origIdx;
          renderAll();
        });

        const textWrap = infoEl("div", "uw2-row-card-text");
        const main = infoEl("div", "uw2-row-card-main");
        const titleEl = infoEl("span", "uw2-slot-title", displayShipName(ent.origIdx, ent.defaultName));
        rowTitleEls.set(ent.origIdx, titleEl);
        main.appendChild(titleEl);
        if (picked) main.appendChild(makePill(`#${order + 1}`, "is-gold"));

        const sub = infoEl(
          "div",
          "uw2-slot-sub",
          `耐久 ${ent.slot.durability}/${ent.slot.maxDurability} · 炮 ${ent.slot.guns} · 水手 ${ent.capturedCrew}`,
        );
        textWrap.append(main, sub);

        const metaRight = infoEl("div", "uw2-row-card-meta");
        const pickBtn = document.createElement("button");
        pickBtn.type = "button";
        pickBtn.className = `uw2-battle-sig-btn${picked ? " is-on" : " is-ok"}`;
        pickBtn.textContent = picked ? "已选" : "收编";
        pickBtn.disabled = !picked && full;
        pickBtn.addEventListener("click", e => {
          e.stopPropagation();
          togglePick(ent.origIdx);
        });
        metaRight.appendChild(pickBtn);

        card.append(textWrap, metaRight);
        listCol.appendChild(card);
      }
    };

    const renderDetail = () => {
      const ent = entries.find(e => e.origIdx === focusedOrigIdx) ?? entries[0];
      const order = pickedOrder.indexOf(ent.origIdx);
      const picked = order >= 0;
      const full = pickedOrder.length >= maxPick;
      const captainIdx = picked ? order : Math.min(pickedOrder.length, Math.max(0, maxPick - 1));
      const captainLabel = captainNames[captainIdx] ?? "待分派航海士";

      detailPane.replaceChildren();

      const heroBox = infoEl("div", "uw2-action-box uw2-ship-hero-row");
      const shipUrl = art?.shipUrl?.(ent.ship.typeId);
      if (shipUrl) {
        const img = document.createElement("img");
        img.src = shipUrl;
        img.alt = ent.typeName;
        img.className = "uw2-ship-art-lg";
        heroBox.appendChild(img);
      }
      const headInfo = infoEl("div", "uw2-detail-head");
      const titleRow = infoEl("div", "uw2-row-card-main");
      titleRow.append(
        infoEl("div", "uw2-detail-title", ent.typeName),
        makeBadge(ent.durPct >= 85 ? "完好" : ent.durPct >= 45 ? "轻伤" : "重伤", ent.durPct >= 85 ? "ok" : ent.durPct >= 45 ? "warn" : "dim"),
      );
      const capSub = infoEl(
        "div",
        "uw2-muted",
        picked ? `船长：${captainLabel}` : full ? `名额已满 (${maxPick})` : `备选船长：${captainLabel}`,
      );
      const toggleBtn = document.createElement("button");
      toggleBtn.type = "button";
      toggleBtn.className = picked ? "uw2-btn" : "uw2-btn uw2-btn-primary";
      toggleBtn.textContent = picked ? "取消收编" : full ? "名额已满" : "收编此船";
      toggleBtn.disabled = !picked && full;
      toggleBtn.addEventListener("click", () => togglePick(ent.origIdx));
      headInfo.append(titleRow, capSub, toggleBtn);
      heroBox.appendChild(headInfo);
      detailPane.appendChild(heroBox);

      const nameBox = infoEl("div", "uw2-action-box");
      const nameHead = infoEl("div", "uw2-battle-action-head");
      nameHead.appendChild(infoEl("span", "uw2-pane-title", "舰船命名"));
      const resetNameBtn = document.createElement("button");
      resetNameBtn.type = "button";
      resetNameBtn.className = "uw2-btn uw2-btn-sm";
      resetNameBtn.textContent = "恢复原名";
      nameHead.appendChild(resetNameBtn);

      const nameInput = document.createElement("input");
      nameInput.type = "text";
      nameInput.className = "uw2-input uw2-input-block";
      nameInput.maxLength = 12;
      nameInput.placeholder = ent.defaultName;
      nameInput.value = customNames.get(ent.origIdx) ?? ent.defaultName;

      const syncRowTitle = (raw: string) => {
        const trimmed = raw.trim();
        if (!trimmed || trimmed === ent.defaultName) customNames.delete(ent.origIdx);
        else customNames.set(ent.origIdx, trimmed);
        const titleNode = rowTitleEls.get(ent.origIdx);
        if (titleNode) titleNode.textContent = trimmed || ent.defaultName;
      };
      nameInput.addEventListener("input", () => syncRowTitle(nameInput.value));
      nameInput.addEventListener("blur", () => {
        if (!nameInput.value.trim()) {
          nameInput.value = ent.defaultName;
          syncRowTitle(ent.defaultName);
        }
      });
      resetNameBtn.addEventListener("click", () => {
        nameInput.value = ent.defaultName;
        syncRowTitle(ent.defaultName);
      });
      nameBox.append(nameHead, nameInput);
      detailPane.appendChild(nameBox);

      const barBox = infoEl("div", "uw2-action-box");
      barBox.append(
        makeBarRow("耐久度", ent.slot.durability, ent.slot.maxDurability, "auto"),
        makeBarRow(
          "编入水手",
          ent.capturedCrew,
          ent.ship.maxCrew || 1,
          ent.capturedCrew < ent.shipType.minCrew ? "red" : "green",
          `${ent.capturedCrew} / ${ent.ship.maxCrew}（必要 ${ent.shipType.minCrew}）`,
        ),
      );
      detailPane.appendChild(barBox);

      const statsBox = infoEl("div", "uw2-action-box");
      const statsGrid = infoEl("div", "uw2-battle-info-stats");
      statsGrid.append(
        makeKvRow("配备火炮", ent.cannonIdx ? `${ent.cannonName} · ${ent.slot.guns}/${ent.ship.maxGuns} 门` : "无火炮"),
        makeKvRow("最大载货", `${ent.ship.maxCargo}`),
        makeKvRow("转向", `${ent.slot.turn} / ${ent.shipType.turn}`),
        makeKvRow("推进", `${ent.slot.propulsion} / ${ent.shipType.propulsion}`),
      );
      statsBox.appendChild(statsGrid);
      detailPane.appendChild(statsBox);
    };

    const renderAll = () => {
      summaryText.textContent = `缴获 ${entries.length} · 已选 ${pickedOrder.length}/${maxPick}`;
      confirmBtn.textContent = `确认收编 (${pickedOrder.length})`;
      confirmBtn.disabled = pickedOrder.length === 0;
      autoPickBtn.disabled = pickedOrder.length >= maxPick;
      clearBtn.disabled = pickedOrder.length === 0;
      scrollMem.run("capture", () => {
        renderList();
        renderDetail();
      });
    };

    renderAll();
  });
}
