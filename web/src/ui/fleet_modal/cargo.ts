// ui/fleet_modal/cargo.ts — 口粮、水量与货物编辑器
import { GameConst, ShipSlotFlag } from "../../model/flags.ts";
import { heroOrDockSlot, heroShipSlot } from "../../model/world_helpers.ts";
import { inspectCommodity, setCommodityQuantity } from "../../model/commodity_cargo.ts";
import { domS16 } from "../../domain/economy.ts";
import { cleanText } from "../../text/text_util.ts";
import { createSegGroup } from "../belongings_modal.ts";

export function makeEl<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) {
  const el = document.createElement(tag);
  el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

export function makeBtn(text: string, click: () => void, className = "uw2-btn") {
  const btn = makeEl("button", className, text);
  btn.type = "button";
  btn.addEventListener("click", click);
  return btn;
}

/** 粮食与水配给编辑面板（内嵌于 F2「经营」） */
export function mountDomRations(cmd: any, root: HTMLElement, headExtra?: HTMLElement): () => void {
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
export function mountFleetCargoEditor(opts: FleetCargoEditorOptions): { listEl: HTMLElement; syncInPlace: () => void } {
  const { b, m, lg, la, shipSlot, container } = opts;
  const dec = (bts: string) => cleanText(bts);
  const supNames = ["水", "粮食", "资材", "炮弹"];
  const goodsNames: string[] = b.LO?.goods ?? [];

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
    return inspectCommodity(M, code).quantity;
  };

  const setShipItemQty = (slot: number, code: number, targetRaw: number): boolean => {
    const S = heroOrDockSlot(m, slot), ship = m.ship(S.ship), M = m.crewSlot(slot);
    const cur = getShipItemQty(slot, code);
    const free = Math.max(0, domS16(ship.maxCargo) - domS16(b.cargoUsed(slot)));
    const inPool = poolAmt(code);
    const canUnload = findPoolWriteSlot(code) >= 0;

    const cargo = (code & 0x80) ? null : inspectCommodity(M, code);

    const minVal = canUnload ? 0 : cur;
    const blockedNewKind = cargo && cargo.matches.length === 0 && cargo.empty < 0;
    const maxVal = blockedNewKind ? cur : Math.min(cur + free, cur + inPool);
    const target = Math.max(minVal, Math.min(maxVal, Math.trunc(targetRaw) || 0));
    const delta = target - cur;
    if (delta === 0) return false;
    opts.beforeTransfer(slot);
    if (cargo && !setCommodityQuantity(M, code, target)) return false;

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
