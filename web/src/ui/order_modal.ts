import { FLEET_HUB_TAB, runDomFleetHub } from "./fleet_modal/hub.ts";
import { INFO_HUB_TAB, runDomInfoHub } from "./info_modal.ts";
import { createDomModal } from "./modal_base/modal.ts";
import { UI_STR } from "./strings.ts";

type SeaAction = 0 | 1 | 2;
type OrderChoice = { kind: "sea"; action: SeaAction } | { kind: "tab"; tab: 0 | 1 | 2 };

const FALLBACK_LABELS = ["侦察", "交涉", "战斗", "队形变更", "粮食分配", "酬金设置"] as const;

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) {
  const el = document.createElement(tag);
  el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

export async function runDomOrderHub(cmd: any, items: string[], disabled: number): Promise<SeaAction | null> {
  const labels = FALLBACK_LABELS.map((fb, i) => (items[i] ? cmd.dec(items[i]) : "") || fb);
  const atSea = (disabled & 7) !== 7;

  if (!atSea) {
    // 港内 F3 直接跳转到统一的 F2「经营」舰队统筹标签页（含队形变更）
    await runDomFleetHub(cmd, FLEET_HUB_TAB.FLEET);
    return null;
  }

  for (;;) {
    const choice = await runSeaOrderMenu(cmd, labels, disabled);
    if (!choice) return null;
    if (choice.kind === "sea") return choice.action;
    if (choice.tab === 0 || choice.tab === 1) await runDomFleetHub(cmd, FLEET_HUB_TAB.FLEET);
    else await runDomInfoHub(cmd, INFO_HUB_TAB.PERSON);
  }
}

function runSeaOrderMenu(cmd: any, labels: string[], disabled: number): Promise<OrderChoice | null> {
  return new Promise(resolve => {
    const s = cmd.orderSummary();
    let settled = false;
    let onKey: ((e: KeyboardEvent) => void) | undefined;
    const cleanup = () => {
      if (onKey) {
        window.removeEventListener("keydown", onKey);
        onKey = undefined;
      }
    };
    const finish = (choice: OrderChoice | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      h.close();
      resolve(choice);
    };

    const h = createDomModal({
      title: UI_STR.cmdButtons[2],
      size: "sm",
      cancelable: true,
      closeLabel: "关闭",
      onCancel: () => {
        cleanup();
        if (!settled) {
          settled = true;
          resolve(null);
        }
      },
    });
    h.modal.classList.add("uw2-order-menu");
    h.modal.dataset.noListNav = "1";

    const list = element("div", "uw2-list-col");
    const rowBtns: HTMLButtonElement[] = [];

    for (let i = 0; i < 3; i++) {
      const btn = element("button", "uw2-row-card uw2-order-act");
      btn.type = "button";
      btn.disabled = !!(disabled & (1 << i));
      let right: HTMLElement;
      if (i === 1 && s.nearFleets > 0) {
        right = element("span", "uw2-pill ok", `附近 ${s.nearFleets}`);
      } else if (i === 2 && s.isNight) {
        right = element("span", "uw2-pill", "夜间");
      } else if (i === 2 && s.nearFleets > 0) {
        right = element("span", "uw2-pill ok", `附近 ${s.nearFleets}`);
      } else {
        right = element("span", "uw2-order-chev", "›");
      }
      btn.append(element("span", "", labels[i]), right);
      btn.addEventListener("click", () => finish({ kind: "sea", action: i as SeaAction }));
      list.append(btn);
      rowBtns.push(btn);
    }

    list.append(element("div", "uw2-order-sep"));

    const settingMetas = [
      `${s.shipCount} 艘`,
      `水 ${s.waterPct}% · 粮 ${s.foodPct}%`,
      `${s.crewCount} 人`,
    ];
    for (let i = 0; i < 3; i++) {
      const btn = element("button", "uw2-row-card uw2-order-setting");
      btn.type = "button";
      btn.disabled = !!(disabled & (1 << (i + 3)));
      btn.append(
        element("span", "", labels[i + 3]),
        element("span", "uw2-order-meta", settingMetas[i]),
      );
      btn.addEventListener("click", () => finish({ kind: "tab", tab: i as 0 | 1 | 2 }));
      list.append(btn);
      rowBtns.push(btn);
    }

    onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const isUp = e.key === "ArrowUp" || e.code === "KeyW" || e.key === "w" || e.key === "W";
      const isDown = e.key === "ArrowDown" || e.code === "KeyS" || e.key === "s" || e.key === "S";
      if (!isUp && !isDown && e.key !== "Enter") return;
      const pool = rowBtns.filter(b => !b.disabled);
      if (!pool.length) return;
      if (isUp || isDown) {
        e.preventDefault();
        e.stopPropagation();
        const cur = pool.indexOf(document.activeElement as HTMLButtonElement);
        const step = isDown ? 1 : -1;
        const next = cur === -1 ? (step > 0 ? 0 : pool.length - 1) : (cur + step + pool.length) % pool.length;
        for (const b of rowBtns) b.classList.toggle("focused", b === pool[next]);
        pool[next].focus({ preventScroll: true });
        pool[next].scrollIntoView?.({ block: "nearest" });
      } else if (e.key === "Enter") {
        const active = document.activeElement as HTMLButtonElement | null;
        if (active && pool.includes(active)) {
          e.preventDefault();
          active.click();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    h.body.append(list);
    rowBtns.find(b => !b.disabled)?.focus();
  });
}
