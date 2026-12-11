// ui/fleet_modal.ts — 舰队经营面板与人物情报卡
// 拆分说明：部分函数已移到 ui/fleet_modal/*.ts，这里重新导出原有的对外名字。
import type { PersonPortraitData } from "../model/world_helpers.ts";
import { createDomModal, getPersonPortraitSrc } from "./modal_base.ts";
import { renderPersonDetailsCard, renderPersonHeader, renderPersonIdentityHead, renderPersonStatGrid, renderShipDetailsCard, type PersonInfoMeta, type ShipInfoMeta } from "./info_cards.ts";
export { FLEET_HUB_TAB, runDomFleetHub } from "./fleet_modal/hub.ts";

// ============================================================================
// 4. 人物与舰船结构化情报卡（实现已抽离至 ui/info_cards.ts，此处保留转发导出）
// ============================================================================
export {
  renderPersonDetailsCard,
  renderPersonHeader,
  renderShipDetailsCard,
  type PersonInfoMeta,
  type ShipInfoMeta,
};

export async function runDomPersonInfo(
  art: any,
  personPortraitData: PersonPortraitData,
  headerLines: string[],
  stats: { label: string; val: number }[],
  detailLines: string[],
  confirmLabels?: [string, string],
  meta?: PersonInfoMeta,
): Promise<boolean> {
  const portraitSrc = await getPersonPortraitSrc(art, personPortraitData);
  return new Promise(resolve => {
    let settled = false;
    const finish = (v: boolean) => { if (settled) return; settled = true; h.close(); resolve(v); };
    const h = createDomModal({
      title: meta?.fullName || headerLines[0] || "",
      size: "wide",
      cancelable: true,
      closeLabel: confirmLabels ? undefined : "关闭",
      onCancel: () => finish(false),
    });

    const split = document.createElement("div");
    split.className = "uw2-split uw2-talk-card";

    const leftCard = document.createElement("div");
    leftCard.className = "uw2-action-box";
    leftCard.style.gap = "12px";
    leftCard.append(renderPersonIdentityHead(portraitSrc, meta, headerLines, 18));
    if (confirmLabels) {
      const act = document.createElement("div");
      act.className = "uw2-talk-actions";
      const noBtn = document.createElement("button");
      noBtn.className = "uw2-btn";
      noBtn.textContent = confirmLabels[0];
      noBtn.addEventListener("click", () => finish(false));
      const yesBtn = document.createElement("button");
      yesBtn.className = "uw2-btn uw2-btn-primary";
      yesBtn.textContent = confirmLabels[1];
      yesBtn.addEventListener("click", () => finish(true));
      act.append(noBtn, yesBtn);
      leftCard.append(act);
      yesBtn.focus();
    }

    const dBox = document.createElement("div");
    dBox.className = "uw2-action-box";
    dBox.style.gap = "10px";
    dBox.append(renderPersonStatGrid(stats));
    renderPersonDetailsCard(dBox, meta, detailLines);

    split.append(leftCard, dBox);
    h.body.append(split);
  });
}
