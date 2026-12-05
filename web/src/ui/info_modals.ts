// ui/info_modals.ts — 随身物一体化工作台与队形变更面板（从 ui/info_hub.ts 拆分）
import { GameConst, ItemFlag } from "../model/flags.ts";
import { heroOrDockSlot } from "../model/world_helpers.ts";
import { createDomModal, preserveScroll } from "./modals.ts";
import { UI_STR } from "./strings.ts";
import { decodeCleanCstr, toSimp } from "./text_util.ts";

/** 随身物一体化工作台：左侧道具清单 + 右侧高清道具插图、属性、原版说明与佩戴/使用按钮 */
export async function runDomBelongings(cmd: any): Promise<void> {
  const c = cmd.c, m = cmd.st.model, b = cmd.b, art = c.art;
  const dec = (bts: Uint8Array) => decodeCleanCstr(c.codec, bts);
  const title = UI_STR.belongingsTitle;
  const actLabels = [...UI_STR.belongingsActions];

  let selIdx = 0;

  for (;;) {
    const n = cmd.itemList();
    if (!n) return;
    const itemIds: number[] = [];
    for (let i = 0; i < n; i++) itemIds.push(c.persons[i] & 0xff);
    if (selIdx >= itemIds.length) selIdx = Math.max(0, itemIds.length - 1);

    const action = await new Promise<{ type: "close" | "equip" | "use"; it?: number }>(resolve => {
      let settled = false;
      const done = (v: { type: "close" | "equip" | "use"; it?: number }) => {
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
          const split = document.createElement("div");
          split.className = "uw2-split narrow-left";

          const left = document.createElement("div");
          left.className = "uw2-list-col";
          itemIds.forEach((it, i) => {
            const item = m.item(it);
            const eq = !!(item.kindFlags & ItemFlag.EQUIPPED);
            const btn = document.createElement("button");
            btn.className = `uw2-row-card ${i === selIdx ? "selected" : ""}`;
            btn.innerHTML = `<span style="font-weight:700;">${dec(item.nameBytes)}</span><span style="color:#8a5d17;font-weight:700;">${eq ? "★" : ""}</span>`;
            btn.addEventListener("click", () => { selIdx = i; render(); });
            left.appendChild(btn);
          });

          const rightPane = document.createElement("div");
          rightPane.className = "uw2-pane";
          const right = document.createElement("div");
          right.className = "uw2-action-box";
          const it = itemIds[selIdx];
          const item = m.item(it);
          const imgUrl = art?.discoveryUrl?.(item.icon + 0x55);
          const itemType = item.kindFlags & ItemFlag.KIND_MASK;
          const itemVal = item.power;
          const isEquipped = !!(item.kindFlags & ItemFlag.EQUIPPED);
          const typeName = b.BG?.itemTypes?.[itemType] ? dec(b.BG.itemTypes[itemType]) : "";
          const lvItems = c.menuItems(0x22);
          const lines: string[] = [
            `${dec(item.nameBytes)}${typeName ? `（${typeName}）` : ""}${isEquipped ? "  [已装备]" : ""}`,
          ];
          if (itemType <= 3) {
            const gIdx = itemVal >= 0x23 ? 4 : Math.max(0, Math.min(4, Math.trunc((itemVal - 5) / 6)));
            lines.push(`攻击力：${dec(lvItems[gIdx] ?? Uint8Array.of(0))}`);
          } else if (itemType === 6) {
            const gIdx = itemVal > 0x28 ? 4 : Math.max(0, Math.min(4, Math.trunc((itemVal - 10) / 10)));
            lines.push(`防御力：${dec(lvItems[gIdx] ?? Uint8Array.of(0))}`);
          }
          const rawDesc = c.portAssets?.itemMes?.[it];
          if (rawDesc) lines.push(toSimp(String(rawDesc).replace(/\s+/g, " ").trim()));

          const head = document.createElement("div");
          head.style.cssText = "display:flex;gap:16px;align-items:flex-start;";
          if (imgUrl) {
            const img = document.createElement("img");
            img.src = imgUrl;
            img.style.cssText = "width:96px;height:96px;object-fit:contain;border-radius:8px;border:1px solid var(--uw2-gold);background:#141c2b;image-rendering:pixelated;flex-shrink:0;";
            head.appendChild(img);
          }
          const col = document.createElement("div");
          col.style.cssText = "flex:1;display:flex;flex-direction:column;gap:6px;";
          lines.forEach((l, idx) => {
            const d = document.createElement("div");
            d.style.cssText = idx === 0 ? "font-size:18px;font-weight:700;color:var(--uw2-ink);" : "font-size:14px;line-height:1.65;color:var(--uw2-ink);";
            d.textContent = l;
            col.appendChild(d);
          });
          head.appendChild(col);

          const btnRow = document.createElement("div");
          btnRow.className = "uw2-dialog-actions";
          const eqBtn = document.createElement("button");
          eqBtn.className = "uw2-btn uw2-btn-primary";
          eqBtn.style.padding = "8px 22px";
          eqBtn.textContent = actLabels[0];
          eqBtn.addEventListener("click", () => done({ type: "equip", it }));

          const useBtn = document.createElement("button");
          useBtn.className = "uw2-step-btn";
          useBtn.style.padding = "8px 22px";
          useBtn.textContent = actLabels[1];
          useBtn.addEventListener("click", () => done({ type: "use", it }));

          btnRow.append(eqBtn, useBtn);
          right.append(head, btnRow);

          rightPane.appendChild(right);
          split.append(left, rightPane);
          h.body.appendChild(split);
        }, true);
      };

      render();
    });

    if (action.type === "close") return;
    if (action.type === "equip" && action.it !== undefined) await cmd.equip(action.it);
    else if (action.type === "use" && action.it !== undefined) await cmd.use(action.it);
  }
}

/** 现代队形变更面板：上移 / 下移 / 置顶实时调整舰队顺序，一键确定写回原版槽位 */
export function runDomFormation(cmd: any, title: string): Promise<void> {
  if (cmd.b.fleetShips() <= 1) return Promise.resolve();
  return new Promise(resolve => {
    const h = createDomModal({
      title: title || "队形变更",
      size: "md",
      cancelable: true,
      closeLabel: "关闭",
      onCancel: () => resolve(),
    });

    const footer = document.createElement("div");
    footer.className = "uw2-modal-footer";
    h.modal.appendChild(footer);
    mountDomFormation(cmd, h.body, footer, () => { h.close(); resolve(); });
  });
}

export function mountDomFormation(cmd: any, root: HTMLElement, actions: HTMLElement, onFinish?: () => void): void {
  const c = cmd.c, m = cmd.st.model, b = cmd.b, art = c.art;
  const dec = (bts: Uint8Array) => decodeCleanCstr(c.codec, bts);
  const readSlots = (): number[] => c.persons.slice(0, b.fleetShips());
  let oldSlots = readSlots();
  let order = [...oldSlots];
  const roster = document.createElement("div");
  roster.className = "uw2-list-col";
  root.prepend(roster);

  if (oldSlots.length === 1) {
    const notice = document.createElement("div");
    notice.className = "uw2-speech-box";
    notice.textContent = cmd.cap(() => c.message(0xd9));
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
    resetBtn.className = "uw2-btn";
    resetBtn.textContent = onFinish ? "取消" : "重置";
    resetBtn.addEventListener("click", () => finish(false));

    okBtn = document.createElement("button");
    okBtn.className = "uw2-btn uw2-btn-primary";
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
        const capName = (capId & 0x80) ? "----" : dec(m.person(capId).givenNameBytes);
        const dur = slotView.durability, maxDur = slotView.maxDurability;
        const crew = slotView.crew, spd = (b.shipSpeed(slot) + 1) >> 1;

        const card = document.createElement("div");
        card.className = `uw2-slot-card${slot !== oldSlots[idx] ? " is-moved" : ""}`;
        card.style.gap = "12px";

        const num = document.createElement("span");
        num.style.cssText = "width:26px;font-size:16px;font-weight:700;color:#8a5d17;text-align:center;";
        num.textContent = String(idx + 1);
        card.appendChild(num);

        const shipUrl = art?.shipUrl?.(typeId);
        if (shipUrl) {
          const img = document.createElement("img");
          img.src = shipUrl;
          img.style.cssText = "width:64px;height:42px;object-fit:contain;border-radius:4px;background:#0e1b30;border:1px solid var(--uw2-gold);padding:2px;flex-shrink:0;";
          card.appendChild(img);
        }

        const info = document.createElement("div");
        info.style.cssText = "flex:1;min-width:0;";
        const name = document.createElement("div");
        name.className = "uw2-slot-title";
        name.textContent = dec(ship.nameBytes);
        const stats = document.createElement("div");
        stats.className = "uw2-slot-sub";
        stats.textContent = `${capName} · 耐久 ${dur}/${maxDur} · 水手 ${crew} · ${spd}kt`;
        info.append(name, stats);
        card.appendChild(info);

        const ctrl = document.createElement("div");
        ctrl.className = "uw2-step-row";

        const mkBtn = (lb: string, dis: boolean, fn: () => void) => {
          const btn = document.createElement("button");
          btn.className = "uw2-step-btn";
          btn.disabled = dis;
          btn.textContent = lb;
          btn.addEventListener("click", fn);
          return btn;
        };

        ctrl.append(
          mkBtn("置顶", idx === 0, () => {
            const [x] = order.splice(idx, 1);
            order.unshift(x);
            render();
          }),
          mkBtn("↑", idx === 0, () => {
            [order[idx - 1], order[idx]] = [order[idx], order[idx - 1]];
            render();
          }),
          mkBtn("↓", idx === order.length - 1, () => {
            [order[idx + 1], order[idx]] = [order[idx], order[idx + 1]];
            render();
          }),
        );
        if (order.length > 1) card.appendChild(ctrl);
        roster.appendChild(card);
      });
    });
  };
  render();
}
