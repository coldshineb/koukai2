// ui/sea_modal.ts — 海上与上陆探索专用 DOM 弹窗（从 scenes/land.js、scenes/sea.js 抽出）
import { createDomModal } from "./modal_base.ts";
import { WorldConst, heroFleet } from "../model/world_helpers.ts";
import { decodeCleanCstr, toSimp } from "./text_util.ts";
import { ChartPortMarker, drawChartPortLabels, paintHdSeaDetailOverlay } from "./map_modal.ts";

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
  greetMsg?: string;
  fullMsg?: string;
}

/** 计算「按粮补水」各船补水桶数：优先补齐单船水<粮缺口，再补齐整支舰队淡水至不低于粮食天数 */
export function calcLandWaterMatchFood(ships: readonly LandWaterShip[]): Map<number, number> {
  const out = new Map<number, number>();
  let totalWater = 0;
  let totalFood = 0;
  for (const s of ships) {
    totalWater += Math.max(0, s.waterRaw);
    totalFood += Math.max(0, s.foodRaw);
  }
  let remRaw = Math.max(0, totalFood - totalWater);
  if (remRaw <= 0) return out;

  const addOnShip = (s: LandWaterShip, targetRaw: number) => {
    const prev = out.get(s.slot) || 0;
    const avail = Math.max(0, s.free - prev);
    if (avail <= 0 || targetRaw <= 0) return;
    const lostRem = prev === 0 ? (Math.max(0, s.waterRaw) % 10) : 0;
    const want = Math.ceil((targetRaw + lostRem) / 10);
    const take = Math.min(avail, Math.max(0, want));
    if (take <= 0) return;
    const beforeRaw = prev > 0 ? (Math.trunc(s.waterRaw / 10) + prev) * 10 : s.waterRaw;
    const afterRaw = (Math.trunc(s.waterRaw / 10) + prev + take) * 10;
    out.set(s.slot, prev + take);
    remRaw = Math.max(0, remRaw - Math.max(0, afterRaw - beforeRaw));
  };

  // 第 1 轮：优先补足单船水 < 粮的缺口
  for (const s of ships) {
    if (remRaw <= 0) break;
    const shipGap = Math.max(0, s.foodRaw - s.waterRaw);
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
  const totalCrew = ships.reduce((acc, s) => acc + Math.max(0, s.crew), 0);
  const baseWaterRaw = ships.reduce((acc, s) => acc + Math.max(0, s.waterRaw), 0);
  const totalFoodRaw = ships.reduce((acc, s) => acc + Math.max(0, s.foodRaw), 0);
  const curWaterDays = totalCrew > 0 ? Math.trunc(baseWaterRaw / totalCrew) : 0;
  const foodDays = totalCrew > 0 ? Math.trunc(totalFoodRaw / totalCrew) : 0;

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

  const matchFoodBtn = document.createElement("button");
  matchFoodBtn.className = "uw2-step-btn";
  matchFoodBtn.textContent = "按粮补水";

  const fillAllBtn = document.createElement("button");
  fillAllBtn.className = "uw2-step-btn";
  fillAllBtn.textContent = "全补满";
  fillAllBtn.disabled = totalFree <= 0;

  const clearBtn = document.createElement("button");
  clearBtn.className = "uw2-step-btn";
  clearBtn.textContent = "0";

  const commitBtn = document.createElement("button");
  commitBtn.className = "uw2-btn uw2-btn-primary";
  commitBtn.textContent = "确认补水";

  btnBar.append(matchFoodBtn, fillAllBtn, clearBtn, commitBtn);
  summaryBar.append(totalBadge, btnBar);
  headBox.appendChild(summaryBar);
  wrap.appendChild(headBox);

  const list = document.createElement("div");
  list.className = "uw2-list-col";

  const rowSyncs: (() => void)[] = [];
  const syncAll = () => {
    let totalAdd = 0;
    let nextWaterRaw = 0;
    for (const s of ships) {
      const add = draft.get(s.slot) || 0;
      totalAdd += add;
      nextWaterRaw += add > 0 ? (Math.trunc(s.waterRaw / 10) + add) * 10 : Math.max(0, s.waterRaw);
    }
    const nextWaterDays = totalCrew > 0 ? Math.trunc(nextWaterRaw / totalCrew) : 0;
    const sailDays = totalCrew > 0 ? Math.trunc(Math.min(nextWaterRaw, totalFoodRaw) / totalCrew) : 0;

    daysPill.textContent = totalAdd > 0 && nextWaterDays !== curWaterDays
      ? `淡水 ${curWaterDays}→${nextWaterDays} 天 · 粮食 ${foodDays} 天`
      : `淡水 ${nextWaterDays} 天 · 粮食 ${foodDays} 天`;
    daysPill.className = `uw2-pill ${sailDays > 0 && nextWaterDays >= foodDays ? "ok" : nextWaterDays > 0 ? "" : "err"}`;

    totalBadge.textContent = totalFree > 0
      ? `+${totalAdd} 桶（余空舱 ${totalFree - totalAdd}/${totalFree}）`
      : "全舰队货舱已满";

    matchFoodBtn.disabled = totalFree <= 0 || baseWaterRaw >= totalFoodRaw;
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

    const stepBtns: HTMLButtonElement[] = [];
    for (const [lb, delta] of [["-10", -10], ["-1", -1], ["+1", 1], ["+10", 10]] as const) {
      const sb = document.createElement("button");
      sb.className = "uw2-step-btn";
      sb.textContent = lb;
      sb.addEventListener("click", () => setDelta((draft.get(s.slot) || 0) + delta));
      stepBtns.push(sb);
    }
    const maxBtn = document.createElement("button");
    maxBtn.className = "uw2-step-btn";
    maxBtn.textContent = "满";
    maxBtn.addEventListener("click", () => setDelta(s.free));

    const curWater = Math.trunc(s.waterRaw / 10);
    const curFood = Math.trunc(s.foodRaw / 10);

    rowSyncs.push(() => {
      const v = draft.get(s.slot) || 0;
      metaLine.textContent = v > 0
        ? `水 ${curWater} → ${curWater + v} · 粮 ${curFood} · 货舱 ${s.usedCargo} → ${s.usedCargo + v}/${s.maxCargo}（余 ${s.free - v}）`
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

    ctrl.append(slider, ...stepBtns, maxBtn, deltaBadge);
    card.append(leftInfo, ctrl);
    list.appendChild(card);
  }

  matchFoodBtn.addEventListener("click", () => {
    draft.clear();
    for (const [slot, add] of calcLandWaterMatchFood(ships)) {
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

export function runDomLandRepairModal(shipName: string, rows: readonly LandRepairRow[]): Promise<number> {
  return new Promise(resolve => {
    const h = createDomModal({
      title: `修理 · ${shipName}`,
      size: "sm",
      closeLabel: "完成",
      onCancel: () => resolve(-1),
    });
    mountDomLandRepairRows(h.body, rows, index => { h.close(); resolve(index); });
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
  let di = Math.trunc(normX / 0x18);
  let si = Math.trunc(normY / 0x18);
  if (normX % 0x18 < 0x0c) di = (di + 0x59) % 0x5a;
  if (normY % 0x18 < 0x0c && si) si--;

  const baseWX = di * 24;
  const baseWY = si * 24;

  const m = c?.state?.model ?? null;
  const codec = c?.codec;
  const dec = (bts: Uint8Array) => (codec ? toSimp(decodeCleanCstr(codec, bts)) : "");
  const discoveredInBox: ChartPortMarker[] = [];

  if (m) {
    for (let p = 0; p < WorldConst.TOTAL_PORTS; p++) {
      const pv = m.port(p);
      if (!(pv.region & WorldConst.PORT_DISCOVERED_BIT)) continue;
      const px = (((pv.x << 16) >> 16) % 2160 + 2160) % 2160;
      const py = (pv.y << 16) >> 16;
      const dx = wrapWorldDeltaX(px - baseWX);
      const dy = py - baseWY;
      if (dx < 0 || dx >= 48 || dy < 0 || dy >= 48) continue;
      discoveredInBox.push({
        id: p,
        wx: px,
        wy: py,
        name: dec(pv.nameBytes) || `港口 #${p}`,
        supply: p >= WorldConst.NORMAL_PORTS,
      });
    }
  }

  let frx = -1;
  let fry = -1;
  if (m) {
    const fl = heroFleet(m);
    const fleetX = (((fl.x << 16) >> 16) % 2160 + 2160) % 2160;
    const fleetY = (fl.y << 16) >> 16;
    frx = wrapWorldDeltaX(fleetX - baseWX);
    fry = fleetY - baseWY;
  }

  const tileBuf = new Uint8Array(0x60 * 0x60);
  const tiles48 = new Uint8Array(48 * 48).fill(0xff);
  if (wm && st) {
    const loadQuad = (qx: number, qy: number, bc: number, br: number) => {
      bc = ((bc % 0x5a) + 0x5a) % 0x5a;
      if (br < 0 || br >= 0x2d) return;
      const itIdx = (3 * Math.trunc(br / 0x2d) + Math.trunc(bc / 0x1e)) & 0xff;
      let ox = 0x18;
      let oy = 0x18;
      let r = (br % 0x2d) - 1;
      let cIdx = (bc % 0x1e) - 1;
      if (cIdx < 0) { cIdx = 0; ox = 0; } else if (cIdx > 0x1b) { ox = 0x30; cIdx = 0x1b; }
      if (r < 0) { r = 0; oy = 0; } else if (r > 0x2a) { oy = 0x30; r = 0x2a; }
      wm.decodeChart(st, itIdx, 0x1e * r + cIdx, tileBuf);
      for (let rr = 0; rr < 24; rr++) {
        for (let cc = 0; cc < 24; cc++) {
          tiles48[(qy + rr) * 48 + (qx + cc)] = tileBuf[0x60 * (oy + rr) + ox + cc];
        }
      }
    };
    loadQuad(0, 0, di, si);
    loadQuad(24, 0, di + 1, si);
    loadQuad(0, 24, di, si + 1);
    loadQuad(24, 24, di + 1, si + 1);
  }

  const sheetMeta = art?.sheet?.("seachip") ?? null;
  const stdUrl = sheetMeta ? art?.sheetUrl?.("seachip") ?? null : null;
  const hdUrl = sheetMeta ? art?.hdSheetUrl?.("seachip") ?? null : null;

  let stdImg: HTMLImageElement | null = stdUrl ? art?.getImage?.(stdUrl) ?? null : null;
  let hdImg: HTMLImageElement | null = hdUrl ? art?.getImage?.(hdUrl) ?? null : null;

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

      const hdActive = Boolean(hdImg);
      const sheet = hdImg ?? stdImg;
      if (sheet && sheetMeta) {
        ctx.imageSmoothingEnabled = hdActive;
        if (hdActive) ctx.imageSmoothingQuality = "high";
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

      paintHdSeaDetailOverlay(ctx, tiles48, 48, 48, tilePx, baseWX, baseWY, 24);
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

    if (stdUrl && !stdImg) {
      void art?.loadImage?.(stdUrl).then((img: HTMLImageElement | null) => {
        stdImg = img;
        if (!closed && img && !hdImg) drawLocalChart();
      }).catch(() => {});
    }
    if (hdUrl && !hdImg) {
      void art?.loadImage?.(hdUrl).then((img: HTMLImageElement | null) => {
        hdImg = img;
        if (!closed && img) drawLocalChart();
      }).catch(() => {});
    }
  });
}
