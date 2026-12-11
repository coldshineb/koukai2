import { MenuId, GameConst, ItemFlag, ItemId, ItemKind } from "../model/flags.ts";
import { MessageId } from "../text/message_ids.ts";
// ui/belongings_modal.ts — 随身物一体化工作台与队形变更面板（从 ui/info_modal.ts 拆分）
import { heroOrDockSlot, inventoryItems } from "../model/world_helpers.ts";
import { createDomModal, createSegGroup } from "./modal_base/modal.ts";
import { preserveScroll } from "./modal_base/stack.ts";

const BELONGINGS_TITLE = "随身物";
const BELONGINGS_ACTIONS = ["佩戴", "使用"] as const;
import { cleanText } from "../text/text_util.ts";

/** 随身物一体化工作台：顶部已装备总览 + 左侧道具清单 + 右侧详情（装备/卸下就地生效，按类别智能显示按钮） */
export async function runDomBelongings(cmd: any): Promise<void> {
  const c = cmd.c, m = cmd.st.model, b = cmd.b, art = c.art;
  const dec = (bts: string) => cleanText(bts);
  const title = BELONGINGS_TITLE;
  const actLabels = [...BELONGINGS_ACTIONS];

  let selIdx = 0;
  let statusNotice = "";

  for (;;) {
    const itemIds = inventoryItems(c.state.model);
    if (selIdx >= itemIds.length) selIdx = Math.max(0, itemIds.length - 1);

    const action = await new Promise<{ type: "close" | "use"; it?: number }>(resolve => {
      let settled = false;
      const done = (v: { type: "close" | "use"; it?: number }) => {
        if (settled) return;
        settled = true;
        h.close();
        resolve(v);
      };

      const h = createDomModal({
        title,
        size: "wide",
        cancelable: true,
        closeLabel: "关闭",
        onCancel: () => done({ type: "close" }),
      });

      const render = () => {
        preserveScroll(h.body, () => {
          h.body.innerHTML = "";

          // 顶部当前已装备槽位总览（武器 / 护甲；全作无 kind=4/5 盾牌或防御武器实物）
          const equippedSlots: Array<{ label: string; itemId: number | null }> = [
            { label: "武器", itemId: null },
            { label: "护甲", itemId: null },
          ];
          for (const it of itemIds) {
            const iv = m.item(it);
            if (!(iv.kindFlags & ItemFlag.EQUIPPED)) continue;
            const k = iv.kindFlags & ItemFlag.KIND_MASK;
            const slotIdx = k <= 3 ? 0 : k === 6 ? 1 : -1;
            if (slotIdx >= 0) equippedSlots[slotIdx].itemId = it;
          }
          const equipStrip = document.createElement("div");
          equipStrip.className = "uw2-belong-equip-strip";
          for (const slot of equippedSlots) {
            const box = document.createElement("div");
            box.className = `uw2-belong-equip-slot${slot.itemId !== null ? " is-filled" : ""}`;
            const lbl = document.createElement("span");
            lbl.className = "uw2-slot-sub";
            lbl.textContent = slot.label;
            const val = document.createElement("span");
            val.className = "uw2-belong-equip-name";
            val.textContent = slot.itemId !== null ? dec(m.item(slot.itemId).name) : "—";
            box.append(lbl, val);
            equipStrip.appendChild(box);
          }
          h.body.appendChild(equipStrip);

          if (!itemIds.length) {
            const emptyBox = document.createElement("div");
            emptyBox.className = "uw2-action-box";
            emptyBox.style.cssText = "align-items:center;justify-content:center;min-height:160px;color:var(--uw2-ink-muted);";
            emptyBox.textContent = "—";
            h.body.appendChild(emptyBox);
            return;
          }

          const split = document.createElement("div");
          split.className = "uw2-split narrow-left";

          const left = document.createElement("div");
          left.className = "uw2-list-col";
          itemIds.forEach((it, i) => {
            const item = m.item(it);
            const eq = !!(item.kindFlags & ItemFlag.EQUIPPED);
            const btn = document.createElement("button");
            btn.className = `uw2-row-card ${i === selIdx ? "selected" : ""}`;
            btn.innerHTML = `<span style="font-weight:700;">${dec(item.name)}</span><span style="color:#8a5d17;font-weight:700;">${eq ? "★" : ""}</span>`;
            btn.addEventListener("click", () => { selIdx = i; statusNotice = ""; render(); });
            left.appendChild(btn);
          });

          const rightPane = document.createElement("div");
          rightPane.className = "uw2-pane";
          const right = document.createElement("div");
          right.className = "uw2-action-box";
          const it = itemIds[selIdx];
          const item = m.item(it);
          const imgUrl = art?.itemUrl?.(item.icon) ?? null;
          const itemType = item.kindFlags & ItemFlag.KIND_MASK;
          const itemVal = item.power;
          const isEquipped = !!(item.kindFlags & ItemFlag.EQUIPPED);
          const typeName = b.BG?.itemTypes?.[itemType] ? dec(b.BG.itemTypes[itemType]) : "";
          const lvItems = c.menuItems(MenuId.ITEM_GRADES);
          let powerBadge = "";
          if (itemType <= 3) {
            const gIdx = itemVal >= 35 ? 4 : Math.max(0, Math.min(4, Math.trunc((itemVal - 5) / 6)));
            powerBadge = `攻击力 · ${dec(lvItems[gIdx] ?? "")}`;
          } else if (itemType === 6) {
            const gIdx = itemVal > 40 ? 4 : Math.max(0, Math.min(4, Math.trunc((itemVal - 10) / 10)));
            powerBadge = `防御力 · ${dec(lvItems[gIdx] ?? "")}`;
          }
          const rawDesc = c.portAssets?.itemMes?.[it];
          const descTxt = rawDesc ? String(rawDesc).replace(/\s+/g, " ").trim() : "";

          const head = document.createElement("div");
          head.style.cssText = "display:flex;gap:16px;align-items:flex-start;";
          if (imgUrl) {
            const img = document.createElement("img");
            img.src = imgUrl;
            img.style.cssText = "width:96px;height:96px;object-fit:contain;border-radius:8px;border:1px solid var(--uw2-gold);background:#141c2b;flex-shrink:0;";
            head.appendChild(img);
          }
          const col = document.createElement("div");
          col.style.cssText = "flex:1;min-width:0;display:flex;flex-direction:column;gap:8px;";
          const titleEl = document.createElement("div");
          titleEl.style.cssText = "font-size:18px;font-weight:700;color:var(--uw2-ink);";
          titleEl.textContent = dec(item.name);
          const tags = document.createElement("div");
          tags.className = "uw2-meta-tags";
          if (typeName) {
            const tp = document.createElement("span");
            tp.className = "uw2-pill";
            tp.textContent = typeName;
            tags.append(tp);
          }
          if (isEquipped) {
            const ep = document.createElement("span");
            ep.className = "uw2-pill ok";
            ep.textContent = "已装备";
            tags.append(ep);
          }
          if (powerBadge) {
            const pp = document.createElement("span");
            pp.className = "uw2-pill is-gold";
            pp.textContent = powerBadge;
            tags.append(pp);
          }
          col.append(titleEl, tags);
          if (descTxt) {
            const descEl = document.createElement("div");
            descEl.style.cssText = "font-size:14px;line-height:1.65;color:var(--uw2-ink);";
            descEl.textContent = descTxt;
            col.append(descEl);
          }
          head.appendChild(col);
          right.appendChild(head);

          if (statusNotice) {
            const speech = document.createElement("div");
            speech.className = "uw2-speech-box";
            speech.setAttribute("role", "status");
            speech.textContent = statusNotice;
            right.appendChild(speech);
          }

          const isEquipable = itemType < ItemKind.SURVEY;
          const isUsable =
            itemType === ItemKind.SURVEY ||
            (itemType === ItemKind.SUNDRY && it >= ItemId.NAV_TOOL_FIRST && it <= ItemId.NAV_TOOL_LAST) ||
            (itemType === ItemKind.CONSUMABLE && (it === ItemId.RAT_POISON || it === ItemId.STORM_CHARM || it === ItemId.LIME_JUICE)) ||
            itemType === ItemKind.TREASURE_MAP;
          const inPort = m.globals.port !== null;
          const surveyInPort = itemType === ItemKind.SURVEY && inPort;

          if (surveyInPort) {
            const warn = document.createElement("div");
            warn.className = "uw2-slot-sub";
            warn.textContent = c.messageString!(MessageId.SurveyRequiresShip);
            right.appendChild(warn);
          }

          if (isEquipable || isUsable) {
            const btnRow = document.createElement("div");
            btnRow.className = "uw2-dialog-actions";
            if (isEquipable) {
              const eqBtn = document.createElement("button");
              eqBtn.type = "button";
              eqBtn.className = isEquipped ? "uw2-btn" : "uw2-btn uw2-btn-primary";
              eqBtn.textContent = isEquipped ? "卸下" : actLabels[0];
              eqBtn.addEventListener("click", () => {
                const res = cmd.toggleEquipDirect(it);
                statusNotice = res?.text || "";
                render();
              });
              btnRow.appendChild(eqBtn);
            }
            if (isUsable) {
              const useBtn = document.createElement("button");
              useBtn.type = "button";
              useBtn.className = "uw2-btn uw2-btn-primary";
              useBtn.disabled = surveyInPort;
              useBtn.textContent = actLabels[1];
              useBtn.addEventListener("click", () => done({ type: "use", it }));
              btnRow.appendChild(useBtn);
            }
            right.appendChild(btnRow);
          }

          rightPane.appendChild(right);
          split.append(left, rightPane);
          h.body.appendChild(split);
        }, true);
      };

      render();
    });

    if (action.type === "close") return;
    if (action.type === "use" && action.it !== undefined) {
      statusNotice = "";
      await cmd.use(action.it);
      if (c.palette?.ending || cmd.abort?.()) return;
    }
  }
}

export function mountDomFormation(cmd: any, root: HTMLElement, actions: HTMLElement, onFinish?: () => void): void {
  const c = cmd.c, m = cmd.st.model, b = cmd.b, art = c.art;
  const dec = (bts: string) => cleanText(bts);
  const readSlots = (): number[] => b.fleetSlots();
  let oldSlots = readSlots();
  let order = [...oldSlots];
  const roster = document.createElement("div");
  roster.className = "uw2-list-col uw2-fm-list";
  root.prepend(roster);

  if (oldSlots.length === 1) {
    const notice = document.createElement("div");
    notice.className = "uw2-speech-box uw2-fm-single-notice";
    notice.textContent = c.messageString!(MessageId.OnlyOneShip);
    root.prepend(notice);
  }

  const isDirty = () => order.some((slot, i) => slot !== oldSlots[i]);
  let resetBtn: HTMLButtonElement | null = null;
  let okBtn: HTMLButtonElement | null = null;

  const finish = (apply: boolean) => {
    onFinish?.();
    if (apply) {
      const oldArr = new Array(GameConst.FLEET_SHIPS).fill(GameConst.EMPTY_SLOT);
      const nwArr = new Array(GameConst.FLEET_SHIPS).fill(GameConst.EMPTY_SLOT);
      for (let i = 0; i < order.length; i++) { oldArr[i] = oldSlots[i]; nwArr[i] = order[i]; }
      cmd.fmApply(oldArr, nwArr);
    }
    if (!onFinish) {
      if (apply) oldSlots = readSlots();
      order = [...oldSlots];
      render();
    }
  };

  if (oldSlots.length > 1) {
    resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "uw2-btn uw2-btn-sm";
    resetBtn.textContent = onFinish ? "取消" : "重置";
    resetBtn.addEventListener("click", () => finish(false));

    okBtn = document.createElement("button");
    okBtn.type = "button";
    okBtn.className = "uw2-btn uw2-btn-sm uw2-btn-primary";
    okBtn.textContent = "确定";
    okBtn.addEventListener("click", () => finish(true));
    actions.append(resetBtn, okBtn);
  }

  const render = () => {
    if (!onFinish && resetBtn && okBtn) {
      const dirty = isDirty();
      resetBtn.disabled = !dirty;
      okBtn.disabled = !dirty;
    }
    preserveScroll(roster, () => {
      roster.replaceChildren();

      order.forEach((slot, idx) => {
        const slotView = heroOrDockSlot(m, slot), cs = m.crewSlot(slot);
        const ship = m.ship(slotView.ship);
        const typeId = ship.type;
        const capId = cs.captain;
        const capName = (capId & GameConst.DOCKED_CAPTAIN) ? "----" : dec(m.person(capId).givenName);
        const dur = slotView.durability, maxDur = slotView.maxDurability;
        const crew = slotView.crew, spd = (b.shipSpeed(slot) + 1) >> 1;

        const card = document.createElement("div");
        card.className = `uw2-slot-card uw2-fm-row${slot !== oldSlots[idx] ? " is-moved" : ""}`;

        const num = document.createElement("span");
        num.className = idx === 0 ? "uw2-fm-rank is-flag" : "uw2-fm-rank";
        num.textContent = String(idx + 1);
        card.appendChild(num);

        const shipUrl = art?.shipUrl?.(typeId);
        if (shipUrl) {
          const img = document.createElement("img");
          img.src = shipUrl;
          img.className = "uw2-fm-ship-art";
          card.appendChild(img);
        }

        const info = document.createElement("div");
        info.className = "uw2-fm-info";

        const headLine = document.createElement("div");
        headLine.className = "uw2-fm-head";
        const name = document.createElement("span");
        name.className = "uw2-slot-title";
        name.textContent = dec(ship.name);
        headLine.appendChild(name);
        if (idx === 0) {
          const flag = document.createElement("span");
          flag.className = "uw2-pill is-gold";
          flag.textContent = "旗舰";
          headLine.appendChild(flag);
        }
        const capSpan = document.createElement("span");
        capSpan.className = "uw2-fm-cap";
        capSpan.textContent = `· ${capName}`;
        headLine.appendChild(capSpan);

        const statsLine = document.createElement("div");
        statsLine.className = "uw2-fm-stats";
        for (const text of [`耐久 ${dur}/${maxDur}`, `水手 ${crew}`, `${spd} 节`]) {
          const tok = document.createElement("span");
          tok.className = "uw2-fm-stat";
          tok.textContent = text;
          statsLine.appendChild(tok);
        }

        info.append(headLine, statsLine);
        card.appendChild(info);

        if (order.length > 1) {
          const { root: ctrl } = createSegGroup([
            {
              label: "置顶",
              disabled: idx === 0,
              onClick: () => {
                const [x] = order.splice(idx, 1);
                order.unshift(x);
                render();
              },
            },
            {
              label: "↑",
              disabled: idx === 0,
              onClick: () => {
                [order[idx - 1], order[idx]] = [order[idx], order[idx - 1]];
                render();
              },
            },
            {
              label: "↓",
              disabled: idx === order.length - 1,
              onClick: () => {
                [order[idx + 1], order[idx]] = [order[idx], order[idx + 1]];
                render();
              },
            },
          ], "uw2-fm-ctrl");
          card.appendChild(ctrl);
        }
        roster.appendChild(card);
      });
    });
  };
  render();
}
