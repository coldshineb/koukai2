// ui/sea_modal.ts — 海上与上陆探索专用 DOM 弹窗（从 scenes/land.ts、scenes/sea.ts 抽出）
import { createDomModal, createSegGroup } from "./modal_base/modal.ts";
import { WorldConst, heroFleet } from "../model/world_helpers.ts";
import { cleanText } from "../text/text_util.ts";
import { ChartPortMarker, drawChartPortLabels, paintSeaDetailOverlay } from "./map_modal.ts";
import { SEA_CELL, SEA_CELL_COLS, SEA_CELL_ROWS, SEA_PAGE_COLS, SEA_BUF_W, SEA_BUF_SIZE, SEA_BUF_MAX_COL, SEA_BUF_MAX_ROW } from "../data/sea_map.ts";
import { PortRegion } from "../model/flags.ts";
import { dailySupplyCost } from "../domain/fleet.ts";

export interface LandRepairRow {
  label: string;
  cur: number;
  max: number;
}

export interface LandWaterShip {
  slot: number;
  name: string;
  captain: string;
  shipImgUrl?: string | null;
  crew: number;
  /** 船上当前原版水点数（1 桶 = 10 点） */
  waterRaw: number;
  /** 船上当前原版粮食点数（1 桶 = 10 点） */
  foodRaw: number;
  usedCargo: number;
  maxCargo: number;
  free: number;
}

export interface LandWaterModalOptions {
  ships: readonly LandWaterShip[];
  waterRation?: number;
  foodRation?: number;
  greetMsg?: string;
  fullMsg?: string;
}

// 补水面板估算离岸后的续航，不套用停岸时的半额消耗。
function sailingSupplies(ships: readonly LandWaterShip[], waterRation = 100, foodRation = 100) {
  let totalWater = 0, totalFood = 0, dailyWater = 0, dailyFood = 0;
  for (const s of ships) {
    totalWater += Math.max(0, s.waterRaw);
    totalFood += Math.max(0, s.foodRaw);
    dailyWater += dailySupplyCost(s.crew, waterRation);
    dailyFood += dailySupplyCost(s.crew, foodRation);
  }
  const targetWater = dailyFood ? Math.ceil(totalFood * dailyWater / dailyFood) : 0;
  return { totalWater, totalFood, dailyWater, dailyFood, targetWater };
}

/** 按照配给优先补齐单船缺口，再用有余舱的船补足整支舰队的淡水。 */
export function calcLandWaterMatchFood(ships: readonly LandWaterShip[], waterRation = 100, foodRation = 100): Map<number, number> {
  const out = new Map<number, number>();
  const { totalWater, targetWater } = sailingSupplies(ships, waterRation, foodRation);
  let remRaw = targetWater - totalWater;
  if (remRaw <= 0) return out;

  const addOnShip = (s: LandWaterShip, targetRaw: number) => {
    const prev = out.get(s.slot) || 0;
    const avail = Math.max(0, s.free - prev);
    if (avail <= 0 || targetRaw <= 0) return;
    const want = Math.ceil(targetRaw / 10);
    const take = Math.min(avail, Math.max(0, want));
    if (take <= 0) return;
    out.set(s.slot, prev + take);
    remRaw = Math.max(0, remRaw - take * 10);
  };

  // 第 1 轮：优先补足单船的缺口
  for (const s of ships) {
    if (remRaw <= 0) break;
    const shipGap = Math.ceil(s.foodRaw * dailySupplyCost(s.crew, waterRation) / dailySupplyCost(s.crew, foodRation)) - s.waterRaw;
    if (shipGap > 0) addOnShip(s, Math.min(shipGap, remRaw));
  }
  // 第 2 轮：按舰队顺序补齐剩余整队淡水缺口
  for (const s of ships) {
    if (remRaw <= 0) break;
    addOnShip(s, remRaw);
  }
  return out;
}

/** 多船补水控件。确认时返回各船应补的桶数。 */
export function mountDomLandWater(
  root: HTMLElement,
  opts: LandWaterModalOptions,
  onCommit: (adds: Map<number, number>) => void,
  summaryRoot = root,
): void {
  const { ships, greetMsg = "发现清泉。", fullMsg = "不能再装了。" } = opts;
  const totalFree = ships.reduce((acc, s) => acc + Math.max(0, s.free), 0);
  const { totalWater, totalFood, dailyWater, dailyFood, targetWater } = sailingSupplies(ships, opts.waterRation, opts.foodRation);
  const curWaterDays = dailyWater ? Math.floor(totalWater / dailyWater) : 0;
  const foodDays = dailyFood ? Math.floor(totalFood / dailyFood) : 0;

  const daysPill = document.createElement("span");
  daysPill.className = "uw2-pill";
  summaryRoot.prepend(daysPill);

  const draft = new Map<number, number>();
  const wrap = document.createElement("div");
  wrap.className = "uw2-pane";

  const headBox = document.createElement("div");
  headBox.className = "uw2-action-box";

  const msgEl = document.createElement("div");
  msgEl.className = "uw2-speech-box";
  msgEl.textContent = totalFree > 0 ? greetMsg : `${greetMsg} ${fullMsg}`.trim();
  headBox.appendChild(msgEl);

  const summaryBar = document.createElement("div");
  summaryBar.style.cssText = "display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:space-between;";
  const totalBadge = document.createElement("span");
  totalBadge.style.cssText = "font-size:14px;font-weight:700;color:var(--uw2-ink);";
  const btnBar = document.createElement("div");
  btnBar.style.cssText = "display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-left:auto;";

  const quickSeg = createSegGroup([
    { label: "按粮补水", onClick: () => {} },
    { label: "全补满", disabled: totalFree <= 0, onClick: () => {} },
    { label: "0", onClick: () => {} },
  ]);
  const [matchFoodBtn, fillAllBtn, clearBtn] = quickSeg.buttons;

  const commitBtn = document.createElement("button");
  commitBtn.className = "uw2-btn uw2-btn-primary";
  commitBtn.textContent = "确认补水";

  btnBar.append(quickSeg.root, commitBtn);
  summaryBar.append(totalBadge, btnBar);
  headBox.appendChild(summaryBar);
  wrap.appendChild(headBox);

  const list = document.createElement("div");
  list.className = "uw2-list-col";

  const rowSyncs: (() => void)[] = [];
  const syncAll = () => {
    let totalAdd = 0;
    for (const s of ships) {
      totalAdd += draft.get(s.slot) || 0;
    }
    const nextWaterDays = dailyWater ? Math.floor((totalWater + totalAdd * 10) / dailyWater) : 0;
    const sailDays = Math.min(nextWaterDays, foodDays);

    daysPill.textContent = totalAdd > 0 && nextWaterDays !== curWaterDays
      ? `出海后淡水 ${curWaterDays}→${nextWaterDays} 天 · 粮食 ${foodDays} 天`
      : `出海后淡水 ${nextWaterDays} 天 · 粮食 ${foodDays} 天`;
    daysPill.className = `uw2-pill ${sailDays > 0 && nextWaterDays >= foodDays ? "ok" : nextWaterDays > 0 ? "" : "err"}`;

    totalBadge.textContent = totalFree > 0
      ? `+${totalAdd} 桶（余空舱 ${totalFree - totalAdd}/${totalFree}）`
      : "全舰队货舱已满";

    matchFoodBtn.disabled = totalFree <= 0 || totalWater >= targetWater;
    fillAllBtn.disabled = totalFree <= 0 || totalAdd >= totalFree;
    clearBtn.disabled = totalAdd <= 0;
    commitBtn.disabled = totalAdd <= 0;
    rowSyncs.forEach(fn => fn());
  };

  for (const s of ships) {
    const card = document.createElement("div");
    card.className = "uw2-slot-card";
    card.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;";

    const leftInfo = document.createElement("div");
    leftInfo.style.cssText = "display:flex;align-items:center;gap:10px;min-width:min(240px, 100%);flex:1;";
    if (s.shipImgUrl) {
      const img = document.createElement("img");
      img.src = s.shipImgUrl;
      img.style.cssText = "width:56px;height:42px;object-fit:contain;border-radius:6px;border:1px solid rgba(154,119,56,0.35);background:#1b2a40;flex-shrink:0;";
      leftInfo.appendChild(img);
    }
    const txt = document.createElement("div");
    txt.style.cssText = "display:flex;flex-direction:column;gap:2px;";
    const titleLine = document.createElement("div");
    titleLine.style.cssText = "font-weight:700;font-size:14px;color:var(--uw2-ink);";
    titleLine.textContent = s.captain ? `${s.name}（船长 ${s.captain}）` : s.name;
    const metaLine = document.createElement("div");
    metaLine.style.cssText = "font-size:12px;color:var(--uw2-ink-muted);";
    txt.append(titleLine, metaLine);
    leftInfo.appendChild(txt);

    const ctrl = document.createElement("div");
    ctrl.className = "uw2-step-row uw2-land-water-controls";

    const slider = document.createElement("input");
    slider.type = "range";
    slider.className = "uw2-slider";
    slider.min = "0";
    slider.max = String(Math.max(0, s.free));
    slider.value = "0";
    slider.style.width = "120px";
    slider.disabled = s.free <= 0;

    const deltaBadge = document.createElement("span");
    deltaBadge.style.cssText = "min-width:46px;text-align:right;font-weight:700;font-size:13px;font-variant-numeric:tabular-nums;";

    const setDelta = (desired: number) => {
      const nextVal = Math.max(0, Math.min(s.free, Math.trunc(desired) || 0));
      if (nextVal > 0) draft.set(s.slot, nextVal);
      else draft.delete(s.slot);
      syncAll();
    };

    slider.addEventListener("input", () => setDelta(Number(slider.value)));

    const rowSeg = createSegGroup([
      { label: "-10", onClick: () => setDelta((draft.get(s.slot) || 0) - 10) },
      { label: "-1", onClick: () => setDelta((draft.get(s.slot) || 0) - 1) },
      { label: "+1", onClick: () => setDelta((draft.get(s.slot) || 0) + 1) },
      { label: "+10", onClick: () => setDelta((draft.get(s.slot) || 0) + 10) },
      { label: "满", onClick: () => setDelta(s.free) },
    ]);
    const stepBtns = rowSeg.buttons.slice(0, 4);
    const maxBtn = rowSeg.buttons[4];

    const curWater = s.waterRaw / 10;
    const curFood = Math.trunc(s.foodRaw / 10);

    rowSyncs.push(() => {
      const v = draft.get(s.slot) || 0;
      metaLine.textContent = v > 0
        ? `水 ${curWater} → ${(s.waterRaw + v * 10) / 10} · 粮 ${curFood} · 货舱 ${s.usedCargo} → ${s.usedCargo + v}/${s.maxCargo}（余 ${s.free - v}）`
        : `水 ${curWater} · 粮 ${curFood} · 货舱 ${s.usedCargo}/${s.maxCargo}（余 ${s.free}）`;
      slider.value = String(v);
      deltaBadge.textContent = v > 0 ? `+${v}` : "0";
      deltaBadge.style.color = v > 0 ? "#247544" : "var(--uw2-ink-muted)";
      stepBtns[0].disabled = v <= 0;
      stepBtns[1].disabled = v <= 0;
      stepBtns[2].disabled = v >= s.free;
      stepBtns[3].disabled = v >= s.free;
      maxBtn.disabled = s.free <= 0 || v >= s.free;
    });

    ctrl.append(slider, rowSeg.root, deltaBadge);
    card.append(leftInfo, ctrl);
    list.appendChild(card);
  }

  matchFoodBtn.addEventListener("click", () => {
    draft.clear();
    for (const [slot, add] of calcLandWaterMatchFood(ships, opts.waterRation, opts.foodRation)) {
      if (add > 0) draft.set(slot, add);
    }
    syncAll();
  });

  fillAllBtn.addEventListener("click", () => {
    draft.clear();
    for (const s of ships) {
      if (s.free > 0) draft.set(s.slot, s.free);
    }
    syncAll();
  });

  clearBtn.addEventListener("click", () => {
    draft.clear();
    syncAll();
  });

  commitBtn.addEventListener("click", () => {
    const result = new Map<number, number>();
    for (const [slot, add] of draft) {
      if (add > 0) result.set(slot, add);
    }
    if (result.size === 0) return;
    onCommit(result);
  });

  syncAll();
  wrap.appendChild(list);
  root.appendChild(wrap);
}

export function runDomLandWaterModal(opts: LandWaterModalOptions): Promise<Map<number, number> | null> {
  return new Promise(resolve => {
    const h = createDomModal({
      title: "上陆补水",
      size: "wide",
      closeLabel: opts.ships.some(s => s.free > 0) ? "取消" : "关闭",
      onCancel: () => resolve(null),
    });
    mountDomLandWater(h.body, opts, adds => { h.close(); resolve(adds); }, h.headerRight);
  });
}

/** 绘制船只的三项修理状态。 */
export function mountDomLandRepairRows(
  root: HTMLElement,
  rows: readonly LandRepairRow[],
  onSelect: (index: number) => void,
  canRepair = true,
): void {
  rows.forEach(({ label, cur, max }, idx) => {
    const btn = document.createElement("button");
    btn.className = "uw2-row-card";
    const pct = max > 0 ? Math.min(100, Math.round((cur * 100) / max)) : 100;
    btn.disabled = !canRepair || cur >= max;
    btn.innerHTML =
      `<span style="font-weight:700;min-width:44px;">${label}</span>` +
      `<div class="uw2-bar-track" style="flex:1;"><div class="uw2-bar-fill ${pct < 40 ? "red" : "green"}" style="width:${pct}%"></div></div>` +
      `<span style="font-weight:700;min-width:58px;text-align:right;">${cur}/${max}</span>`;
    btn.addEventListener("click", () => onSelect(idx));
    root.appendChild(btn);
  });
}

export interface TreasureChartOptions {
  title: string;
  x: number;
  y: number;
  art: any;
  wm: any;
  st: any;
  c?: any;
}

const wrapWorldDeltaX = (dx: number): number => ((((dx % 2160) + 3240) % 2160) - 1080);

function drawTreasureCrosshair(ctx: CanvasRenderingContext2D, px: number, py: number): void {
  ctx.save();
  ctx.fillStyle = "rgba(220, 38, 38, 0.22)";
  ctx.beginPath();
  ctx.arc(px, py, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 228, 148, 0.9)";
  ctx.lineWidth = 1.6;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.arc(px, py, 14, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = "#fff4d2";
  ctx.lineWidth = 5;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(px - 9, py - 9);
  ctx.lineTo(px + 9, py + 9);
  ctx.moveTo(px + 9, py - 9);
  ctx.lineTo(px - 9, py + 9);
  ctx.stroke();
  ctx.strokeStyle = "#dc2626";
  ctx.lineWidth = 2.8;
  ctx.stroke();
  ctx.restore();
}

/** 宝藏图 / 发现物局部海域画布弹窗（高清局部海图渲染，不剧透图外位置与未发现港口） */
export async function runDomTreasureChartModal(opts: TreasureChartOptions): Promise<void> {
  const { title, x, y, art, wm, st, c } = opts;
  const normX = ((Math.round(x) % 2160) + 2160) % 2160;
  const normY = Math.round(y);
  let cellX = Math.trunc(normX / SEA_CELL);
  let cellY = Math.trunc(normY / SEA_CELL);
  if (normX % SEA_CELL < SEA_CELL / 2) cellX = (cellX + (SEA_CELL_COLS - 1)) % SEA_CELL_COLS;
  if (normY % SEA_CELL < SEA_CELL / 2 && cellY) cellY--;

  const baseWX = cellX * 24;
  const baseWY = cellY * 24;

  const m = c?.state?.model ?? null;
  const dec = (text: string) => cleanText(text);
  const discoveredInBox: ChartPortMarker[] = [];

  if (m) {
    for (let p = 0; p < WorldConst.TOTAL_PORTS; p++) {
      const pv = m.port(p);
      if (!(pv.region & PortRegion.DISCOVERED)) continue;
      const px = (pv.x % 2160 + 2160) % 2160;
      const py = pv.y;
      const dx = wrapWorldDeltaX(px - baseWX);
      const dy = py - baseWY;
      if (dx < 0 || dx >= 48 || dy < 0 || dy >= 48) continue;
      discoveredInBox.push({
        id: p,
        wx: px,
        wy: py,
        name: dec(pv.name) || `港口 #${p}`,
        supply: p >= WorldConst.NORMAL_PORTS,
      });
    }
  }

  let frx = -1;
  let fry = -1;
  if (m) {
    const fl = heroFleet(m);
    const fleetX = (fl.x % 2160 + 2160) % 2160;
    const fleetY = fl.y;
    frx = wrapWorldDeltaX(fleetX - baseWX);
    fry = fleetY - baseWY;
  }

  const tileBuf = new Uint8Array(SEA_BUF_SIZE);
  const tiles48 = new Uint8Array(48 * 48).fill(0xff);
  if (wm && st) {
    const loadQuad = (qx: number, qy: number, bc: number, br: number) => {
      bc = ((bc % SEA_CELL_COLS) + SEA_CELL_COLS) % SEA_CELL_COLS;
      if (br < 0 || br >= SEA_CELL_ROWS) return;
      const itIdx = 3 * Math.trunc(br / SEA_CELL_ROWS) + Math.trunc(bc / SEA_PAGE_COLS);
      let ox = SEA_CELL;
      let oy = SEA_CELL;
      let r = (br % SEA_CELL_ROWS) - 1;
      let cIdx = (bc % SEA_PAGE_COLS) - 1;
      if (cIdx < 0) { cIdx = 0; ox = 0; } else if (cIdx > SEA_BUF_MAX_COL) { ox = 2 * SEA_CELL; cIdx = SEA_BUF_MAX_COL; }
      if (r < 0) { r = 0; oy = 0; } else if (r > SEA_BUF_MAX_ROW) { oy = 2 * SEA_CELL; r = SEA_BUF_MAX_ROW; }
      wm.decodeChart(st, itIdx, SEA_PAGE_COLS * r + cIdx, tileBuf);
      for (let rr = 0; rr < 24; rr++) {
        for (let cc = 0; cc < 24; cc++) {
          tiles48[(qy + rr) * 48 + (qx + cc)] = tileBuf[SEA_BUF_W * (oy + rr) + ox + cc];
        }
      }
    };
    loadQuad(0, 0, cellX, cellY);
    loadQuad(24, 0, cellX + 1, cellY);
    loadQuad(0, 24, cellX, cellY + 1);
    loadQuad(24, 24, cellX + 1, cellY + 1);
  }

  const sheetMeta = art?.sheet?.("seachip") ?? null;
  const seaUrl = sheetMeta ? art?.sheetUrl?.("seachip") ?? null : null;

  let seaImg: HTMLImageElement | null = seaUrl ? art?.getImage?.(seaUrl) ?? null : null;

  const rx = wrapWorldDeltaX(normX - baseWX);
  const ry = normY - baseWY;
  const targetInBox = rx >= 0 && rx < 48 && ry >= 0 && ry < 48;
  const fleetInBox = frx >= 0 && frx < 48 && fry >= 0 && fry < 48;

  await new Promise<void>(resolve => {
    let closed = false;
    const h = createDomModal({
      title,
      size: "md",
      cancelable: true,
      closeLabel: "关闭",
      onCancel: () => {
        closed = true;
        resolve();
      },
    });
    h.modal.classList.add("uw2-treasure-modal");

    const stage = document.createElement("div");
    stage.className = "uw2-treasure-stage";
    const tilePx = 9;
    const cv = document.createElement("canvas");
    cv.className = "uw2-treasure-canvas";
    cv.width = 48 * tilePx;
    cv.height = 48 * tilePx;
    stage.append(cv);
    h.body.append(stage);

    if (discoveredInBox.length || fleetInBox) {
      const legend = document.createElement("div");
      legend.className = "uw2-treasure-legend";
      legend.innerHTML =
        `<span><b class="is-x">✕</b> 藏宝标记</span>` +
        (discoveredInBox.length ? `<span><b class="is-port">●</b> 图内已知港</span>` : "") +
        (fleetInBox ? `<span><b class="is-fleet">●</b> 我方舰队</span>` : "");
      h.body.append(legend);
    }

    const drawLocalChart = () => {
      const ctx = cv.getContext?.("2d");
      if (!ctx) return;
      const sz = cv.width;
      ctx.fillStyle = "#0a1f3d";
      ctx.fillRect(0, 0, sz, sz);

      const sheet = seaImg;
      if (sheet && sheetMeta) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        const sxScale = (sheet.naturalWidth || sheetMeta.w) / sheetMeta.w;
        const syScale = (sheet.naturalHeight || sheetMeta.h) / sheetMeta.h;
        for (let rr = 0; rr < 48; rr++) {
          for (let cc = 0; cc < 48; cc++) {
            const t = tiles48[rr * 48 + cc];
            if (t === 0xff || t >= sheetMeta.count) continue;
            const col = t % sheetMeta.cols;
            const row = Math.floor(t / sheetMeta.cols);
            ctx.drawImage(
              sheet,
              col * sheetMeta.tileW * sxScale,
              row * sheetMeta.tileH * syScale,
              sheetMeta.tileW * sxScale,
              sheetMeta.tileH * syScale,
              cc * tilePx,
              rr * tilePx,
              tilePx,
              tilePx,
            );
          }
        }
      }

      paintSeaDetailOverlay(ctx, tiles48, 48, 48, tilePx, baseWX, baseWY, 24);
      const vig = ctx.createRadialGradient(sz / 2, sz / 2, sz * 0.34, sz / 2, sz / 2, sz * 0.72);
      vig.addColorStop(0, "rgba(0, 0, 0, 0)");
      vig.addColorStop(1, "rgba(38, 22, 6, 0.24)");
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, sz, sz);

      if (discoveredInBox.length) {
        drawChartPortLabels(ctx, discoveredInBox, 48, 48, tilePx, baseWX, baseWY);
      }

      if (fleetInBox) {
        const fpx = frx * tilePx + tilePx / 2;
        const fpy = fry * tilePx + tilePx / 2;
        if (targetInBox) {
          const tpx = rx * tilePx + tilePx / 2;
          const tpy = ry * tilePx + tilePx / 2;
          ctx.save();
          ctx.strokeStyle = "rgba(255, 224, 130, 0.72)";
          ctx.lineWidth = 1.6;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.moveTo(fpx, fpy);
          ctx.lineTo(tpx, tpy);
          ctx.stroke();
          ctx.restore();
        }
        ctx.fillStyle = "#ff4d4d";
        ctx.beginPath();
        ctx.arc(fpx, fpy, 5.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }

      if (targetInBox) {
        drawTreasureCrosshair(ctx, rx * tilePx + tilePx / 2, ry * tilePx + tilePx / 2);
      }
    };

    drawLocalChart();

    if (seaUrl && !seaImg) {
      void art?.loadImage?.(seaUrl).then((img: HTMLImageElement | null) => {
        seaImg = img;
        if (!closed && img) drawLocalChart();
      }).catch(() => {});
    }
  });
}
