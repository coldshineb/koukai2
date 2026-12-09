// ui/fleet_modal.ts — 舰队经营面板与人物情报卡
import { GameConst, ShipSlotFlag } from "../model/flags.ts";
import { heroOrDockSlot, heroShipSlot, personRawBytes } from "../model/world_helpers.ts";
import { domS16 } from "../domain/economy.ts";
import { FleetStaging } from "../game/fleet_staging.ts";
import { decodeCleanCstr, toSimp } from "./text_util.ts";
import { createDomModal, createScrollMemory, getPersonPortraitSrc, runDomYesNo, syncTabButtons } from "./modal_base.ts";
import { findEditableTarget } from "./edit_context_menu.ts";
import { createSegGroup, mountDomFormation } from "./belongings_modal.ts";
import {
  renderPersonDetailsCard,
  renderPersonHeader,
  renderPersonIdentityHead,
  renderPersonStatGrid,
  renderShipDetailsCard,
  type PersonInfoMeta,
  type ShipInfoMeta,
} from "./info_cards.ts";
import { UI_STR } from "./strings.ts";

function makeEl<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) {
  const el = document.createElement(tag);
  el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function makeBtn(text: string, click: () => void, className = "uw2-btn") {
  const btn = makeEl("button", className, text);
  btn.type = "button";
  btn.addEventListener("click", click);
  return btn;
}

/** 粮食与水配给编辑面板（内嵌于 F2「经营」） */
function mountDomRations(cmd: any, root: HTMLElement, headExtra?: HTMLElement): () => void {
  const summaryText = makeEl("span", "uw2-fleet-ration-summary-text");
  const daysPill = makeEl("span", "uw2-pill");
  if (headExtra) {
    headExtra.append(summaryText, daysPill);
  } else {
    const summaryBox = makeEl("div", "uw2-fleet-ration-summary");
    summaryBox.append(summaryText, daysPill);
    root.append(summaryBox);
  }

  type SupplyKey = "water" | "food";
  const specs: Array<{ key: SupplyKey; label: string; set: (v: number) => void }> = [
    { key: "water", label: cmd.dec(cmd.S?.water) || "水", set: v => cmd.setWaterRation(v) },
    { key: "food", label: cmd.dec(cmd.S?.food) || "粮食", set: v => cmd.setFoodRation(v) },
  ];

  const cardSyncs: Array<(s: ReturnType<typeof cmd.orderSummary>) => void> = [];
  const stepDeltas = [-10, -5, -1, 1, 5, 10] as const;
  const presets = [50, 80, 100] as const;

  const cards = specs.map(spec => {
    const card = makeEl("div", "uw2-order-ration-card uw2-fleet-ration-item");
    const top = makeEl("div", "uw2-fleet-ration-top");
    const titleWrap = makeEl("div", "uw2-fleet-ration-title");
    const titleEl = makeEl("span", "uw2-slot-title", spec.label);
    const subEl = makeEl("span", "uw2-slot-sub");
    titleWrap.append(titleEl, subEl);

    const slider = document.createElement("input");
    slider.type = "range";
    slider.min = "0";
    slider.max = "100";
    slider.step = "1";
    slider.className = "uw2-slider uw2-fleet-ration-slider";
    slider.setAttribute("aria-label", spec.label);

    const pctEl = makeEl("span", "uw2-fleet-ration-pct");
    top.append(titleWrap, slider, pctEl);

    const ctrl = makeEl("div", "uw2-fleet-ration-ctrl");
    const stepSeg = createSegGroup(stepDeltas.map(d => ({
      label: d > 0 ? `+${d}` : String(d),
      onClick: () => {
        const s = cmd.orderSummary();
        const cur = spec.key === "water" ? s.waterPct : s.foodPct;
        spec.set(cur + d);
        syncAll();
      },
    })));
    const presetSeg = createSegGroup(presets.map(p => ({
      label: `${p}%`,
      onClick: () => {
        spec.set(p);
        syncAll();
      },
    })), "uw2-fleet-ration-presets");

    ctrl.append(stepSeg.root, presetSeg.root);
    slider.addEventListener("input", () => {
      spec.set(Number(slider.value));
      syncAll();
    });

    cardSyncs.push(s => {
      const pct = spec.key === "water" ? s.waterPct : s.foodPct;
      const days = spec.key === "water" ? s.waterDays : s.foodDays;
      subEl.textContent = `约 ${days} 天`;
      pctEl.textContent = `${pct}%`;
      slider.value = String(pct);
      stepDeltas.forEach((d, idx) => {
        stepSeg.buttons[idx].disabled = d < 0 ? pct <= 0 : pct >= 100;
      });
      presets.forEach((p, idx) => {
        presetSeg.buttons[idx].classList.toggle("active", pct === p);
      });
    });

    card.append(top, ctrl);
    return card;
  });

  const syncAll = () => {
    const s = cmd.orderSummary();
    summaryText.textContent = `水 ${Math.trunc(s.waterRaw / 10)} 桶 · 粮食 ${Math.trunc(s.foodRaw / 10)} 桶 · 水手 ${s.totalCrew} 人`;
    const minDays = Math.min(s.waterDays, s.foodDays);
    daysPill.textContent = `航程约 ${minDays} 天`;
    daysPill.className = `uw2-pill ${minDays >= 20 ? "ok" : minDays <= 5 ? "err" : ""}`;
    for (const fn of cardSyncs) fn(s);
  };

  syncAll();
  const grid = makeEl("div", "uw2-fleet-ration-grid");
  grid.append(...cards);
  root.append(grid);
  return syncAll;
}

interface FleetCargoEditorOptions {
  b: any;
  m: any;
  lg: number[];
  la: number[];
  shipSlot: number;
  container: HTMLElement;
  onAutoFillDone?: (moved: number, remainingCount: number) => boolean | void;
  beforeTransfer: (slot: number) => void;
  afterTransfer: () => void;
  onMutate?: () => void;
}

/** F2「舰船整备」专用紧凑单行积载编辑器（遵循原版 0fea:fe57 规则，不套娃无嵌套滚动） */
function mountFleetCargoEditor(opts: FleetCargoEditorOptions): { listEl: HTMLElement; syncInPlace: () => void } {
  const { b, m, lg, la, shipSlot, container } = opts;
  const codec = b.c.codec;
  const dec = (bts: Uint8Array) => toSimp(decodeCleanCstr(codec, bts));
  const supNames = ["水", "粮食", "资材", "炮弹"];
  const goodsNames: Uint8Array[] = b.LO?.goods ?? [];

  const itemName = (code: number): string =>
    (code & 0x80) ? (supNames[code & 0x7f] || "补给") : (goodsNames[code] ? dec(goodsNames[code]) : `货物#${code}`);

  const getLefts = () => {
    const out: { idx: number; code: number; name: string; amt: number }[] = [];
    for (let i = 0; i < lg.length; i++) {
      if (lg[i] === 0xff || la[i] <= 0) continue;
      out.push({ idx: i, code: lg[i], name: itemName(lg[i]), amt: la[i] });
    }
    return out;
  };

  const poolAmt = (code: number): number => {
    let sum = 0;
    for (let i = 0; i < lg.length; i++) if (lg[i] === code && la[i] > 0) sum += la[i];
    return sum;
  };

  const findPoolWriteSlot = (code: number): number => {
    for (let i = 0; i < lg.length; i++) if (lg[i] === code) return i;
    for (let i = 0; i < lg.length; i++) if (lg[i] === 0xff || la[i] <= 0) return i;
    return -1;
  };

  const getShips = () => {
    const out: { slot: number; max: number; free: number }[] = [];
    for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
      const S = heroShipSlot(m, i);
      if ((S.flags & ShipSlotFlag.STATE_MASK) !== ShipSlotFlag.ACTIVE) continue;
      const ship = m.ship(S.ship);
      const max = domS16(ship.maxCargo), used = domS16(b.cargoUsed(i));
      out.push({ slot: i, max, free: Math.max(0, max - used) });
    }
    return out;
  };

  const getShipItemQty = (slot: number, code: number): number => {
    const M = m.crewSlot(slot);
    if (code === 0x80) return Math.trunc(domS16(M.water) / 10);
    if (code === 0x81) return Math.trunc(domS16(M.food) / 10);
    if (code === 0x82) return domS16(M.material);
    if (code === 0x83) return domS16(M.ammo);
    for (let k = 0; k < GameConst.CARGO_SLOTS; k++) {
      if (M.getCargoGoods(k) === code) return domS16(M.getCargoAmts(k));
    }
    return 0;
  };

  const setShipItemQty = (slot: number, code: number, targetRaw: number): boolean => {
    const S = heroOrDockSlot(m, slot), ship = m.ship(S.ship), M = m.crewSlot(slot);
    const cur = getShipItemQty(slot, code);
    const free = Math.max(0, domS16(ship.maxCargo) - domS16(b.cargoUsed(slot)));
    const inPool = poolAmt(code);
    const canUnload = findPoolWriteSlot(code) >= 0;

    let cargoKindsUsed = 0, existingCargoSlot = -1, emptyCargoSlot = -1;
    if (!(code & 0x80)) {
      for (let k = 0; k < GameConst.CARGO_SLOTS; k++) {
        const cg = M.getCargoGoods(k);
        if (cg === code) existingCargoSlot = k;
        if (cg !== GameConst.EMPTY_SLOT) cargoKindsUsed++;
        else if (emptyCargoSlot < 0) emptyCargoSlot = k;
      }
    }

    const minVal = canUnload ? 0 : cur;
    const blockedNewKind = !(code & 0x80) && existingCargoSlot < 0 && (emptyCargoSlot < 0 || cargoKindsUsed >= GameConst.CARGO_SLOTS);
    const maxVal = blockedNewKind ? cur : Math.min(cur + free, cur + inPool);
    const target = Math.max(minVal, Math.min(maxVal, Math.trunc(targetRaw) || 0));
    const delta = target - cur;
    if (delta === 0) return false;
    opts.beforeTransfer(slot);

    if (delta > 0) {
      let rem = delta;
      for (let i = 0; i < lg.length && rem > 0; i++) {
        if (lg[i] !== code || la[i] <= 0) continue;
        const take = Math.min(rem, la[i]);
        la[i] -= take;
        rem -= take;
        if (la[i] <= 0) { la[i] = 0; lg[i] = 0xff; }
      }
      if (rem === delta) return false;
    } else {
      const back = -delta;
      const ws = findPoolWriteSlot(code);
      if (ws < 0) return false;
      lg[ws] = code;
      la[ws] = (la[ws] || 0) + back;
    }

    if (code === 0x80) M.water += delta * 10;
    else if (code === 0x81) M.food += delta * 10;
    else if (code === 0x82) M.material = Math.max(0, domS16(M.material) + delta);
    else if (code === 0x83) M.ammo = Math.max(0, domS16(M.ammo) + delta);
    else if (existingCargoSlot >= 0) {
      if (target <= 0) {
        M.setCargoGoods(existingCargoSlot, GameConst.EMPTY_SLOT);
        M.setCargoAmts(existingCargoSlot, 0);
      } else {
        M.setCargoAmts(existingCargoSlot, target);
      }
    } else if (emptyCargoSlot >= 0 && target > 0) {
      M.setCargoGoods(emptyCargoSlot, code);
      M.setCargoAmts(emptyCargoSlot, target);
    }

    M.loadTotal = b.loadTotal(slot);
    opts.afterTransfer();
    b.p?.seaPanel?.();
    b.p?.panels?.();
    return true;
  };

  const autoFillAll = (): number => {
    let movedTotal = 0;
    for (const item of getLefts()) {
      for (const sh of getShips()) {
        const rem = poolAmt(item.code);
        if (rem <= 0) break;
        const cur = getShipItemQty(sh.slot, item.code);
        const free = Math.max(0, sh.max - domS16(b.cargoUsed(sh.slot)));
        const next = cur + Math.min(rem, free);
        if (next > cur && setShipItemQty(sh.slot, item.code, next)) movedTotal += next - cur;
      }
    }
    return movedTotal;
  };

  const codes: number[] = [0x80, 0x81, 0x82, 0x83];
  const curM = m.crewSlot(shipSlot);
  for (let k = 0; k < GameConst.CARGO_SLOTS; k++) {
    const g = curM.getCargoGoods(k);
    if (g !== GameConst.EMPTY_SLOT && domS16(curM.getCargoAmts(k)) > 0 && !codes.includes(g)) codes.push(g);
  }
  for (const it of getLefts()) {
    if (!codes.includes(it.code)) codes.push(it.code);
  }

  const headBar = makeEl("div", "uw2-fleet-cargo-header");
  const titleGroup = makeEl("div", "uw2-fleet-cargo-title-grp");
  titleGroup.append(makeEl("div", "uw2-pane-title", "积载分配"));
  const capPill = makeEl("span", "uw2-pill");
  titleGroup.append(capPill);

  const stagingBar = makeEl("div", "uw2-fleet-staging-bar");
  const autoBtn = makeBtn("一键装回舰队", () => {
    const moved = autoFillAll();
    if (moved > 0) b.c.shell?.showToast?.(`已自动装入 ${moved} 单位物资到舰队`);
    const rem = getLefts().length;
    if (opts.onAutoFillDone?.(moved, rem)) return;
    syncInPlace();
  }, "uw2-btn uw2-btn-sm uw2-btn-primary");
  headBar.append(titleGroup, stagingBar, autoBtn);

  const listEl = makeEl("div", "uw2-fleet-cargo-list");
  listEl.setAttribute("data-uw2-scroll", "1");

  interface RowSync {
    code: number;
    maxEl: HTMLElement;
    poolTagEl: HTMLElement;
    slider: HTMLInputElement;
    numInp: HTMLInputElement;
    dec10: HTMLButtonElement;
    dec1: HTMLButtonElement;
    inc1: HTMLButtonElement;
    inc10: HTMLButtonElement;
    maxBtn: HTMLButtonElement;
  }
  const rowSyncs: RowSync[] = [];

  const syncInPlace = () => {
    const lefts = getLefts();
    const liveShips = getShips();
    const anyFree = liveShips.some(s => s.free > 0);
    autoBtn.disabled = !lefts.length || !anyFree;

    stagingBar.replaceChildren();
    stagingBar.append(makeEl("span", "uw2-fleet-staging-lbl", "暂存:"));
    if (!lefts.length) {
      stagingBar.append(makeEl("span", "uw2-pill ok", "空"));
    } else {
      for (const it of lefts) {
        stagingBar.append(makeEl("span", "uw2-pill is-gold", `${it.name} ×${it.amt}`));
      }
    }

    const S = heroOrDockSlot(m, shipSlot);
    const shipObj = m.ship(S.ship);
    const M = m.crewSlot(shipSlot);
    const shipMax = domS16(shipObj.maxCargo);
    const shipUsed = domS16(b.cargoUsed(shipSlot));
    const shipFree = Math.max(0, shipMax - shipUsed);
    capPill.textContent = `空余 ${shipFree} · ${shipUsed}/${shipMax}`;
    capPill.className = `uw2-pill ${shipFree === 0 ? "err" : ""}`;

    let cargoKinds = 0;
    for (let k = 0; k < GameConst.CARGO_SLOTS; k++) {
      if (M.getCargoGoods(k) !== GameConst.EMPTY_SLOT && domS16(M.getCargoAmts(k)) > 0) cargoKinds++;
    }

    for (const rs of rowSyncs) {
      const cur = getShipItemQty(shipSlot, rs.code);
      const inPool = poolAmt(rs.code);
      const canUnload = findPoolWriteSlot(rs.code) >= 0;
      const isNewCargoBlocked = !(rs.code & 0x80) && cur === 0 && cargoKinds >= GameConst.CARGO_SLOTS;
      const minVal = canUnload ? 0 : cur;
      const maxVal = isNewCargoBlocked ? cur : Math.min(cur + shipFree, cur + inPool);

      rs.slider.min = String(minVal);
      rs.slider.max = String(maxVal);
      rs.slider.value = String(cur);
      rs.slider.disabled = minVal >= maxVal;

      rs.numInp.min = String(minVal);
      rs.numInp.max = String(maxVal);
      if (document.activeElement !== rs.numInp) rs.numInp.value = String(cur);
      rs.numInp.disabled = minVal >= maxVal;

      rs.maxEl.textContent = isNewCargoBlocked ? "限满5/5" : `/ ${maxVal}`;
      rs.maxEl.title = isNewCargoBlocked ? "货舱种类已满(5/5)" : `可装入上限 ${maxVal}`;
      rs.poolTagEl.textContent = inPool > 0 ? `+${inPool}` : "";
      rs.poolTagEl.style.display = inPool > 0 ? "inline-block" : "none";

      rs.dec10.disabled = cur <= minVal;
      rs.dec1.disabled = cur <= minVal;
      rs.inc1.disabled = cur >= maxVal;
      rs.inc10.disabled = cur >= maxVal;
      rs.maxBtn.disabled = cur >= maxVal;
    }

    opts.onMutate?.();
  };

  for (const code of codes) {
    const row = makeEl("div", "uw2-fleet-cargo-row");

    const nameCol = makeEl("div", "uw2-fleet-cargo-name-col");
    const nameEl = makeEl("span", "uw2-fleet-cargo-name", itemName(code));
    const kindTag = makeEl("span", "uw2-fleet-cargo-tag", (code & 0x80) ? "补给" : "货物");
    const poolTagEl = makeEl("span", "uw2-fleet-cargo-pool");
    nameCol.append(nameEl, kindTag, poolTagEl);

    const slider = document.createElement("input");
    slider.type = "range";
    slider.className = "uw2-slider uw2-fleet-cargo-slider";
    slider.setAttribute("aria-label", itemName(code));

    const ctrl = makeEl("div", "uw2-fleet-cargo-ctrl");
    const numInp = document.createElement("input");
    numInp.type = "number";
    numInp.className = "uw2-input uw2-fleet-cargo-num";
    numInp.setAttribute("aria-label", `${itemName(code)}数量`);
    const maxEl = makeEl("span", "uw2-fleet-cargo-max");

    const applyTarget = (v: number) => {
      setShipItemQty(shipSlot, code, v);
      syncInPlace();
    };
    const leftSeg = createSegGroup([
      { label: "-10", onClick: () => applyTarget(getShipItemQty(shipSlot, code) - 10) },
      { label: "-1", onClick: () => applyTarget(getShipItemQty(shipSlot, code) - 1) },
    ]);
    const rightSeg = createSegGroup([
      { label: "+1", onClick: () => applyTarget(getShipItemQty(shipSlot, code) + 1) },
      { label: "+10", onClick: () => applyTarget(getShipItemQty(shipSlot, code) + 10) },
      { label: "MAX", onClick: () => applyTarget(Number(slider.max)) },
    ]);
    const [dec10, dec1] = leftSeg.buttons;
    const [inc1, inc10, maxBtn] = rightSeg.buttons;

    slider.addEventListener("input", () => applyTarget(Number(slider.value)));
    numInp.addEventListener("change", () => {
      applyTarget(Number(numInp.value));
      numInp.value = String(getShipItemQty(shipSlot, code));
    });

    const numGroup = makeEl("div", "uw2-fleet-cargo-num-grp");
    numGroup.append(numInp, maxEl);
    ctrl.append(leftSeg.root, numGroup, rightSeg.root);
    row.append(nameCol, slider, ctrl);
    listEl.append(row);
    rowSyncs.push({ code, maxEl, poolTagEl, slider, numInp, dec10, dec1, inc1, inc10, maxBtn });
  }

  container.append(headBar, listEl);
  syncInPlace();
  return { listEl, syncInPlace };
}

// ============================================================================
// 3. 舰队经营面板（舰船整备：船长/水手比例/积载分配；舰队统筹：队形/粮食分配/人事变更）
// ============================================================================
export const FLEET_HUB_TAB = {
  SHIPS: 0,
  FLEET: 1,
} as const;

export function runDomFleetHub(cmd: any, initialTab = 0): Promise<void> {
  const c = cmd.c, m = cmd.st.model, b = cmd.b, { codec, art } = c;
  const dec = (bts: Uint8Array) => decodeCleanCstr(codec, bts);
  const m1b = c.menuItems(0x1b).slice(0, 6).map(dec);
  const tabLabels = [...UI_STR.fleetHubTabs];
  const statLabels = c.menuItems(0x29).slice(0, 7).map(dec);
  const roleLabels = [...UI_STR.crewPosts];

  return new Promise(resolve => {
    const hasShips = () => b.fleetShips() > 0;
    const isTabDisabled = (idx: number) => idx !== FLEET_HUB_TAB.FLEET && !hasShips();
    let activeTab = typeof initialTab === "number" && initialTab >= 0 && initialTab < tabLabels.length
      ? initialTab
      : (hasShips() ? FLEET_HUB_TAB.SHIPS : FLEET_HUB_TAB.FLEET);
    let selShipIdx = 0;
    let pool = 0;
    let poolMorale = 0;
    let toastMsg = "";
    const tempLg = new Array<number>(9).fill(0xff);
    const tempLa = new Array<number>(9).fill(0);
    let closing = false;
    const hasTempLeft = () => tempLg.some((g, i) => g !== 0xff && tempLa[i] > 0);
    const staging = new FleetStaging(cmd.st, kind => b.LO?.gunWeight?.[kind] ?? 0);
    const afterTransfer = () => staging.settle(pool > 0, hasTempLeft());

    const tryClose = async () => {
      if (closing) return;
      if (b.fleetShips() > 0) {
        let heroCap = false;
        for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
          if ((heroOrDockSlot(m, i).flags & ShipSlotFlag.STATE_MASK) === ShipSlotFlag.ACTIVE && m.crewSlot(i).captain === m.globals.hero) { heroCap = true; break; }
        }
        if (!heroCap) { toastMsg = cmd.cap(() => c.message(0xe2)); render(); return; }
      }
      if (pool > 0) {
        closing = true;
        const dismiss = await runDomYesNo(
          `尚有 ${pool} 名待命水手未分配至舰船，离开后将被解雇。\n确定解雇剩余水手并关闭吗？`,
          "解雇并关闭",
          "返回分配",
        );
        closing = false;
        if (!dismiss) { activeTab = FLEET_HUB_TAB.SHIPS; render(); return; }
      }
      if (hasTempLeft()) {
        closing = true;
        const discard = await runDomYesNo(
          "积载暂存区尚有未装回船只的物资，未装入部分将被放弃。\n确定放弃剩余物资并关闭吗？",
          "放弃剩余",
          "返回分配",
        );
        closing = false;
        if (!discard) { activeTab = FLEET_HUB_TAB.SHIPS; render(); return; }
        c.shell?.showToast?.("已放弃暂存区剩余物资");
      }
      // 两个确认都结束才提交；在第二步返回不应悄悄解雇水手。
      if (pool) c.shell?.showToast?.(`已解雇 ${pool} 名待命水手`);
      staging.settle(false, false);
      h.close();
      resolve();
    };

    const h = createDomModal({
      title: "经营",
      size: "wide",
      cancelable: false,
    });
    h.modal.classList.add("uw2-fleet-modal");
    h.body.classList.add("uw2-fleet-body");

    const poolPill = document.createElement("span");
    poolPill.className = "uw2-pill";
    const closeBtn = document.createElement("button");
    closeBtn.className = "uw2-btn";
    closeBtn.textContent = "关闭";
    closeBtn.addEventListener("click", tryClose);
    h.headerRight.append(poolPill, closeBtn);

    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); tryClose(); }
    };
    window.addEventListener("keydown", onEsc);
    h.backdrop.addEventListener("contextmenu", e => {
      if (findEditableTarget(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      tryClose();
    });
    const origClose = h.close;
    h.close = () => { window.removeEventListener("keydown", onEsc); origClose(); };

    const toolbar = document.createElement("div");
    toolbar.className = "uw2-modal-toolbar";
    h.modal.insertBefore(toolbar, h.body);

    const footer = document.createElement("div");
    footer.className = "uw2-modal-footer uw2-fleet-footer";
    const toastEl = makeEl("span", "uw2-fleet-toast");
    footer.appendChild(toastEl);
    h.modal.appendChild(footer);

    const scanPosts = () => {
      const posts = [GameConst.EMPTY_SLOT, GameConst.EMPTY_SLOT, GameConst.EMPTY_SLOT];
      for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
        const n = m.partyCrew(i);
        if (n === GameConst.EMPTY_SLOT) continue;
        const r = m.person(n).role;
        if (r >= 3 && r <= 5) posts[r - 3] = n;
      }
      return posts;
    };

    const getShips = () => {
      const n = b.fleetShips(), out = [];
      for (let i = 0; i < n; i++) {
        const slot = c.persons[i] & 0xff, slotView = heroOrDockSlot(m, slot), cs = m.crewSlot(slot);
        const capId = cs.captain;
        if (capId & 0x80) continue;
        const ship = m.ship(slotView.ship);
        out.push({
          slot, name: dec(ship.nameBytes), typeId: ship.type, capId,
          capName: dec(m.person(capId).givenNameBytes),
          crew: slotView.crew, maxCrew: ship.maxCrew,
          dur: slotView.durability, maxDur: slotView.maxDurability,
          turn: slotView.turn, prop: slotView.propulsion,
          used: domS16(b.cargoUsed(slot)), maxCargo: domS16(ship.maxCargo),
          speed: (b.shipSpeed(slot) + 1) >> 1,
          navR: cs.navRatio, lookR: cs.lookRatio,
        });
      }
      return out;
    };

    const adjustSailors = (slot: number, delta: number) => {
      const cs = m.crewSlot(slot), slotView = heroOrDockSlot(m, slot);
      const ship = m.ship(slotView.ship);
      const cur = slotView.crew, maxCrew = ship.maxCrew, mor = cs.morale;
      const next = Math.max(0, Math.min(cur + delta, Math.min(cur + pool, maxCrew)));
      if (next === cur) return;
      staging.track(slot, "crew");
      slotView.crew = next;
      // 士气跟随水手：只混合接收方，部分调出不改变留下水手的士气。
      if (next < cur) {
        const count = cur - next;
        poolMorale = Math.trunc((poolMorale * pool + mor * count) / (pool + count));
        pool += count;
        if (!next) cs.morale = 0;
      } else {
        const count = next - cur;
        cs.morale = Math.trunc((mor * cur + poolMorale * count) / next);
        pool -= count;
        if (!pool) poolMorale = 0;
      }
      cs.loadTotal = b.loadTotal(slot);
      afterTransfer();
      render();
    };

    const stepRatio = (slot: number, r: number, times = 1) => {
      const cs = m.crewSlot(slot);
      for (let k = 0; k < times; k++) {
        const a = cs.navRatio, b9 = cs.lookRatio, rest = (100 - a - b9) & 0xff;
        if (r <= 1) { const t = [b9, a, rest]; cmd.ratioStep(r, t); cs.navRatio = t[1]; cs.lookRatio = t[0]; }
        else if (r <= 3) { const t = [a, rest, b9]; cmd.ratioStep(r, t); cs.navRatio = t[0]; cs.lookRatio = t[2]; }
        else { const t = [rest, b9, a]; cmd.ratioStep(r, t); cs.navRatio = t[2]; cs.lookRatio = t[1]; }
      }
      render();
    };

    const scrollMem = createScrollMemory(h.body);
    let resetCargoScroll = false;

    const render = (keepScroll = true) => {
      if (isTabDisabled(activeTab)) activeTab = FLEET_HUB_TAB.FLEET;
      h.modal.classList.toggle("is-macro", activeTab === FLEET_HUB_TAB.FLEET);
      poolPill.style.display = pool > 0 ? "inline-flex" : "none";
      poolPill.textContent = `${dec(cmd.S.slRest)}: ${pool}`;
      toastEl.textContent = toastMsg;

      syncTabButtons(
        toolbar,
        tabLabels.map((lb: string, i: number) => ({
          key: i,
          label: lb,
          active: i === activeTab,
          disabled: isTabDisabled(i),
          onClick: () => { activeTab = i; render(); },
        })),
      );

      const ships = getShips();
      if (selShipIdx >= ships.length) selShipIdx = Math.max(0, ships.length - 1);
      const curShip = ships[selShipIdx];
      const resetCargo = resetCargoScroll;
      resetCargoScroll = false;

      scrollMem.run(`tab:${activeTab}`, () => {
        h.body.innerHTML = "";

        // ---- Tab 1: 舰队统筹（上：左队形变更 + 右人事变更横向名片；下：通栏双卡粮食分配） ----
        if (activeTab === FLEET_HUB_TAB.FLEET) {
          const macro = makeEl("div", "uw2-fleet-macro-grid");
          const topRow = makeEl("div", "uw2-fleet-macro-top");

          const formCard = makeEl("div", "uw2-action-box uw2-fleet-section-box uw2-formation-card");
          const formHead = makeEl("div", "uw2-info-head-row");
          formHead.append(
            makeEl("div", "uw2-pane-title", UI_STR.formationTitle || "队形变更"),
            makeEl("span", "uw2-pill", ships.length ? `${ships.length} 艘` : "0 艘"),
          );
          formCard.append(formHead);
          if (!hasShips()) {
            formCard.append(makeEl("div", "uw2-empty", "当前暂无在役舰船，无法调整队形。"));
          } else if (staging.pinsSlots) {
            formCard.append(makeEl("div", "uw2-empty", "请先完成当前舰船调配，再调整队形。"));
          } else {
            const formHost = makeEl("div", "uw2-formation-host");
            const formActions = makeEl("div", "uw2-dialog-actions uw2-formation-actions");
            formCard.append(formHost, formActions);
            mountDomFormation(cmd, formHost, formActions);
          }

          const postsCard = makeEl("div", "uw2-action-box uw2-fleet-section-box uw2-fleet-posts-card");
          const postsHead = makeEl("div", "uw2-info-head-row");
          postsHead.append(
            makeEl("div", "uw2-pane-title", "人事变更"),
            makeEl("span", "uw2-pill", `在籍 ${b.crewCount()} 人`),
          );
          postsCard.append(postsHead);

          const posts = scanPosts();
          const postsGrid = makeEl("div", "uw2-fleet-posts-grid");
          for (let k = 0; k < 3; k++) {
            const pid = posts[k];
            const card = document.createElement("button");
            card.type = "button";
            card.className = "uw2-pers-card uw2-fleet-post-card";
            const img = document.createElement("img");
            img.className = "uw2-portrait-img uw2-fleet-post-ava";
            const metaBox = makeEl("div", "uw2-fleet-post-meta");
            const roleEl = makeEl("div", "uw2-pers-tag", roleLabels[k]);
            const nameEl = makeEl("div", "uw2-fleet-post-name");
            if (pid !== GameConst.EMPTY_SLOT) {
              const p = m.person(pid);
              nameEl.textContent = dec(p.givenNameBytes);
              void getPersonPortraitSrc(art, personRawBytes(p), { isGaiden: m.isGaiden, personId: pid }).then(src => { if (src) img.src = src; });
            } else {
              nameEl.textContent = "----";
            }
            metaBox.append(roleEl, nameEl);
            const chev = makeEl("span", "uw2-fleet-post-chev", "更换 ›");
            card.append(img, metaBox, chev);
            card.addEventListener("click", async () => {
              if (!b.crewCount()) { toastMsg = cmd.cap(() => c.message(0xe5)); render(); return; }
              toastMsg = "";
              cmd.posts = scanPosts();
              await cmd.setPost(k);
              render();
            });
            postsGrid.append(card);
          }
          postsCard.append(postsGrid);

          topRow.append(formCard, postsCard);

          const rationCard = makeEl("div", "uw2-action-box uw2-fleet-section-box uw2-fleet-ration-box");
          const rationHead = makeEl("div", "uw2-info-head-row");
          rationHead.append(makeEl("div", "uw2-pane-title", "粮食分配"));
          if (!hasShips()) {
            rationCard.append(rationHead, makeEl("div", "uw2-empty", "当前暂无在役舰船，无法设置配给。"));
          } else {
            const rationMeta = makeEl("div", "uw2-fleet-ration-meta");
            rationHead.append(rationMeta);
            rationCard.append(rationHead);
            mountDomRations(cmd, rationCard, rationMeta);
          }

          macro.append(topRow, rationCard);
          h.body.appendChild(macro);
          return;
        }

        // ---- Tab 0: 舰船整备（左：船只列表 + 全舰队总览；右：船况与水手并排 + 紧凑积载分配） ----
        const split = makeEl("div", "uw2-split narrow-left uw2-fleet-ships-split");

        const leftPane = makeEl("div", "uw2-pane uw2-fleet-left-pane");
        const leftHead = makeEl("div", "uw2-pane-title-split");
        leftHead.append(makeEl("div", "uw2-pane-title", `舰队船只 (${ships.length})`));
        leftPane.append(leftHead);

        const left = makeEl("div", "uw2-list-col uw2-fleet-ship-list");
        const leftCardMeta: { slot: number; maxCargo: number; cargoEl: HTMLElement }[] = [];
        ships.forEach((s, i) => {
          const row = document.createElement("button");
          row.type = "button";
          row.className = `uw2-row-card uw2-fleet-ship-row ${i === selShipIdx ? "selected" : ""}`;

          const metaLeft = makeEl("div", "uw2-row-card-text");
          const titleLine = makeEl("div", "uw2-row-card-main");
          titleLine.append(makeEl("span", "uw2-slot-title", s.name));
          if (i === 0) titleLine.append(makeEl("span", "uw2-pill is-gold", "旗舰"));
          metaLeft.append(titleLine, makeEl("div", "uw2-slot-sub", s.capName));

          const metaRight = makeEl("div", "uw2-row-card-meta");
          const crewEl = makeEl("div", "uw2-fleet-row-cap", `水手 ${s.crew}/${s.maxCrew} · ${s.speed} 节`);
          const free = Math.max(0, s.maxCargo - s.used);
          const cargoEl = makeEl("div", "uw2-slot-sub", `空余 ${free} (${s.used}/${s.maxCargo})`);
          metaRight.append(crewEl, cargoEl);

          row.append(metaLeft, metaRight);
          row.addEventListener("click", () => {
            if (selShipIdx === i) return;
            selShipIdx = i;
            resetCargoScroll = true;
            render();
          });
          left.append(row);
          leftCardMeta.push({ slot: s.slot, maxCargo: s.maxCargo, cargoEl });
        });

        // 左下角固定全舰队整备总览卡片
        const sumCard = makeEl("div", "uw2-action-box uw2-fleet-left-summary");
        const sumHead = makeEl("div", "uw2-info-head-row");
        sumHead.append(makeEl("div", "uw2-pane-title", "舰队整备总览"));
        if (pool > 0) sumHead.append(makeEl("span", "uw2-pill is-gold", `${dec(cmd.S.slRest)} ${pool}`));
        sumCard.append(sumHead);

        const totalCrew = ships.reduce((acc, s) => acc + s.crew, 0);
        const totalMaxCrew = ships.reduce((acc, s) => acc + s.maxCrew, 0);
        const minSpeed = ships.length ? Math.min(...ships.map(s => s.speed)) : 0;

        const leftKpiGrid = makeEl("div", "uw2-fleet-left-kpi-grid");
        const mkKpi = (label: string, val = "", valCls = "uw2-fleet-left-kpi-val") => {
          const box = makeEl("div", "uw2-fleet-left-kpi");
          const lEl = makeEl("span", "uw2-fleet-left-kpi-lbl", label);
          const vEl = makeEl("span", valCls, val);
          box.append(lEl, vEl);
          leftKpiGrid.append(box);
          return vEl;
        };
        mkKpi("水手总计", `${totalCrew} / ${totalMaxCrew}`);
        const totalFreeValEl = mkKpi("总空余舱");
        mkKpi("舰队航速", `${minSpeed} 节`);
        const stagingValEl = mkKpi("跨船暂存");

        const syncLeftSummary = () => {
          let totFree = 0, totMax = 0;
          for (const s of ships) {
            const used = domS16(b.cargoUsed(s.slot));
            totMax += s.maxCargo;
            totFree += Math.max(0, s.maxCargo - used);
          }
          totalFreeValEl.textContent = `${totFree} / ${totMax}`;
          let stagingKinds = 0, stagingUnits = 0;
          for (let i = 0; i < tempLg.length; i++) {
            if (tempLg[i] !== 0xff && tempLa[i] > 0) {
              stagingKinds++;
              stagingUnits += tempLa[i];
            }
          }
          if (stagingKinds > 0) {
            stagingValEl.textContent = `${stagingKinds} 种 · ${stagingUnits}`;
            stagingValEl.className = "uw2-fleet-left-kpi-val is-gold";
          } else {
            stagingValEl.textContent = "空";
            stagingValEl.className = "uw2-fleet-left-kpi-val is-ok";
          }
        };
        syncLeftSummary();

        sumCard.append(leftKpiGrid);
        leftPane.append(left, sumCard);

        const right = makeEl("div", "uw2-pane uw2-fleet-right-pane");
        if (curShip) {
          // 1. 顶部一体化船况与水手配置卡（彻底不套娃、两列紧凑排版）
          const heroCard = makeEl("div", "uw2-action-box uw2-fleet-hero-card");
          const head = makeEl("div", "uw2-fleet-ship-head");
          const shipUrl = art?.shipUrl?.(curShip.typeId);
          if (shipUrl) {
            const img = document.createElement("img");
            img.src = shipUrl;
            img.className = "uw2-fleet-ship-art";
            head.append(img);
          }
          const meta = makeEl("div", "uw2-fleet-ship-meta");
          const shipTitleRow = makeEl("div", "uw2-row-card-main");
          shipTitleRow.append(makeEl("span", "uw2-fleet-ship-name", curShip.name));
          if (selShipIdx === 0) shipTitleRow.append(makeEl("span", "uw2-pill is-gold", "旗舰"));
          meta.append(shipTitleRow, makeEl("div", "uw2-slot-sub", `船长 · ${curShip.capName} · 航速 ${curShip.speed} 节`));

          const btns = makeEl("div", "uw2-fleet-ship-actions");
          const capBtn = makeBtn(m1b[0] || "变更船长", async () => {
            toastMsg = "";
            const s = await b.listSel().select(0x89, b.captainPool(), `选派「${curShip.name}」船长`);
            if (s !== -1) { cmd.setCaptain(curShip.slot, c.persons[s]); render(); }
          }, "uw2-btn uw2-btn-sm");
          const scrapBtn = makeBtn(m1b[4] || "报废", async () => {
            if (staging.pinsSlots || staging.holds(curShip.slot)) return;
            toastMsg = "";
            await cmd.scrapShip(curShip.slot);
            for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
              const slotView = heroOrDockSlot(m, i);
              if ((slotView.flags & ShipSlotFlag.STATE_MASK) === ShipSlotFlag.ACTIVE && m.crewSlot(i).captain === GameConst.EMPTY_SLOT) slotView.flags = 0;
            }
            render();
          }, "uw2-btn uw2-btn-sm uw2-btn-danger");
          const syncScrap = () => {
            const pending = staging.pinsSlots || staging.holds(curShip.slot);
            scrapBtn.disabled = pending || ships.length <= 1 || curShip.capId === m.globals.hero;
            scrapBtn.title = pending ? "请先完成水手和积载分配，再报废此船。" : "";
          };
          syncScrap();
          btns.append(capBtn, scrapBtn);
          head.append(meta, btns);

          const prepCols = makeEl("div", "uw2-fleet-prep-cols");

          // 左列：船体与载况 4 项单行细条（移除与右侧重复的水手行）
          const statsCol = makeEl("div", "uw2-fleet-stats-col");
          statsCol.append(makeEl("div", "uw2-kv-label", "船体与载况"));
          const statList = makeEl("div", "uw2-fleet-stat-list");
          let cargoValEl: HTMLElement | null = null;
          let cargoFillEl: HTMLElement | null = null;
          const statSpecs: Array<{ label: string; val: number; max: number; isCargo?: boolean }> = [
            { label: statLabels[0] || "耐久", val: curShip.dur, max: curShip.maxDur || 100 },
            { label: statLabels[1] || "转向", val: curShip.turn, max: 100 },
            { label: statLabels[2] || "推进", val: curShip.prop, max: 100 },
            { label: statLabels[5] || "积载", val: curShip.used, max: curShip.maxCargo || 1, isCargo: true },
          ];
          for (const st of statSpecs) {
            const sRow = makeEl("div", "uw2-fleet-stat-row");
            sRow.append(makeEl("span", "uw2-fleet-stat-lbl", st.label));
            const track = makeEl("div", "uw2-bar-track");
            const fill = makeEl("div", "uw2-bar-fill");
            fill.style.width = `${Math.min(100, Math.round((st.val / (st.max || 1)) * 100))}%`;
            track.append(fill);
            const valEl = makeEl("span", "uw2-fleet-stat-val", `${st.val}/${st.max}`);
            sRow.append(track, valEl);
            statList.append(sRow);
            if (st.isCargo) {
              cargoValEl = valEl;
              cargoFillEl = fill;
            }
          }
          statsCol.append(statList);

          // 右列：水手人数连体分段条 + 3 行无框比例配置
          const crewCol = makeEl("div", "uw2-fleet-crew-col");
          const crewTop = makeEl("div", "uw2-fleet-crew-top");
          const crewTitleGroup = makeEl("div", "uw2-row-card-main");
          crewTitleGroup.append(makeEl("div", "uw2-kv-label", `${m1b[2] || "水手分配"} (${curShip.crew}/${curShip.maxCrew})`));
          if (pool > 0) crewTitleGroup.append(makeEl("span", "uw2-pill is-gold", `${dec(cmd.S.slRest)} ${pool}`));
          const { root: crewSeg } = createSegGroup([
            { label: "-10", disabled: curShip.crew <= 0, onClick: () => adjustSailors(curShip.slot, -10) },
            { label: "-1", disabled: curShip.crew <= 0, onClick: () => adjustSailors(curShip.slot, -1) },
            { label: "+1", disabled: pool <= 0 || curShip.crew >= curShip.maxCrew, onClick: () => adjustSailors(curShip.slot, 1) },
            { label: "+10", disabled: pool <= 0 || curShip.crew >= curShip.maxCrew, onClick: () => adjustSailors(curShip.slot, 10) },
          ]);
          crewTop.append(crewTitleGroup, crewSeg);

          const ratioList = makeEl("div", "uw2-fleet-ratio-list");
          const drvPeople = Math.trunc((curShip.lookR * curShip.crew) / 100);
          const watchPeople = Math.trunc((curShip.navR * curShip.crew) / 100);
          const deckPct = Math.max(0, 100 - curShip.navR - curShip.lookR);
          const deckPeople = Math.max(0, curShip.crew - drvPeople - watchPeople);
          for (const [lb, pct, people, da, ia] of [
            [dec(cmd.S.rDrive), curShip.lookR, drvPeople, 0, 1],
            [dec(cmd.S.rWatch), curShip.navR, watchPeople, 2, 3],
            [dec(cmd.S.rDeck), deckPct, deckPeople, 4, 5],
          ] as [string, number, number, number, number][]) {
            const rRow = makeEl("div", "uw2-fleet-ratio-row");
            const lbl = makeEl("span", "uw2-fleet-ratio-lbl", lb);
            const meter = makeEl("div", "uw2-fleet-ratio-meter");
            const val = makeEl("span", "uw2-fleet-ratio-val", `${people}人 (${pct}%)`);
            const mTrack = makeEl("div", "uw2-bar-track");
            const mFill = makeEl("div", "uw2-bar-fill");
            mFill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
            mTrack.append(mFill);
            meter.append(val, mTrack);

            const { root: ctrl } = createSegGroup([
              { label: "-5", disabled: pct <= 0, onClick: () => stepRatio(curShip.slot, da, 5) },
              { label: "-", disabled: pct <= 0, onClick: () => stepRatio(curShip.slot, da, 1) },
              { label: "+", disabled: pct >= 100, onClick: () => stepRatio(curShip.slot, ia, 1) },
              { label: "+5", disabled: pct >= 100, onClick: () => stepRatio(curShip.slot, ia, 5) },
            ], "uw2-fleet-ratio-btns");
            rRow.append(lbl, meter, ctrl);
            ratioList.append(rRow);
          }
          crewCol.append(crewTop, ratioList);

          prepCols.append(statsCol, crewCol);
          heroCard.append(head, prepCols);

          // 2. 积载分配卡（唯一可能发生内部列表滚动的独立区域）
          const cargoCard = makeEl("div", "uw2-action-box uw2-fleet-cargo-card");
          mountFleetCargoEditor({
            b,
            m,
            lg: tempLg,
            la: tempLa,
            shipSlot: curShip.slot,
            container: cargoCard,
            beforeTransfer: slot => staging.track(slot, "cargo"),
            afterTransfer,
            onAutoFillDone: () => {
              render();
              return true;
            },
            onMutate: () => {
              syncScrap();
              for (const lc of leftCardMeta) {
                const used = domS16(b.cargoUsed(lc.slot));
                const free = Math.max(0, lc.maxCargo - used);
                lc.cargoEl.textContent = `空余 ${free} (${used}/${lc.maxCargo})`;
              }
              syncLeftSummary();
              const curMax = curShip.maxCargo || 1;
              const curUsed = domS16(b.cargoUsed(curShip.slot));
              if (cargoValEl) cargoValEl.textContent = `${curUsed}/${curShip.maxCargo}`;
              if (cargoFillEl) cargoFillEl.style.width = `${Math.min(100, Math.round((curUsed / curMax) * 100))}%`;
            },
          });

          right.append(heroCard, cargoCard);
        }

        split.append(leftPane, right);
        h.body.appendChild(split);
      }, { keep: keepScroll, resetSelectors: resetCargo ? ["[data-uw2-scroll]"] : undefined });
    };

    render(false);
  });
}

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
  personBytes: Uint8Array,
  headerLines: string[],
  stats: { label: string; val: number }[],
  detailLines: string[],
  confirmLabels?: [string, string],
  meta?: PersonInfoMeta,
): Promise<boolean> {
  const portraitSrc = await getPersonPortraitSrc(art, personBytes);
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

// ============================================================================
// 5. 现代舰船情报弹窗
// ============================================================================
export function runDomShipInfo(
  art: any,
  typeId: number,
  leftLines: string[],
  bars: { label: string; cur: number; max: number }[],
  meta?: ShipInfoMeta,
): Promise<void> {
  return new Promise(resolve => {
    const h = createDomModal({
      title: meta?.shipTitle || leftLines[1] || leftLines[0] || "",
      size: "wide",
      cancelable: true,
      closeLabel: "关闭",
      onCancel: () => resolve(),
    });
    const split = document.createElement("div");
    split.className = "uw2-split";

    const left = document.createElement("div");
    left.className = "uw2-action-box";
    const shipUrl = art?.shipUrl?.(typeId);
    if (shipUrl) {
      const img = document.createElement("img");
      img.src = shipUrl;
      img.style.cssText = "width:100%;aspect-ratio:4/3;max-height:150px;object-fit:cover;border-radius:8px;background:#0e1b30;border:1px solid var(--uw2-gold);";
      left.appendChild(img);
    }
    renderShipDetailsCard(left, meta, leftLines);

    const right = document.createElement("div");
    right.className = "uw2-action-box";
    for (const b of bars) {
      const pct = b.max > 0 ? Math.min(100, Math.round((b.cur / b.max) * 100)) : 0;
      const row = document.createElement("div");
      row.innerHTML = `<div style="display:flex;justify-content:space-between;font-size:13px;font-weight:700;margin-bottom:3px;"><span>${b.label}</span><span>${b.cur} / ${b.max}</span></div><div class="uw2-bar-track"><div class="uw2-bar-fill" style="width:${pct}%"></div></div>`;
      right.appendChild(row);
    }

    split.append(left, right);
    h.body.append(split);
  });
}

