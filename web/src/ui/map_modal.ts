// ui/map_modal.ts — 世界航海图（支持端口点选委任 + 局部海域缩放漫游）
import { WorldConst, heroFleet, isWorldCellExplored } from "../model/world_helpers.ts";
import { createDomModal, createSegGroup } from "./modal_base.ts";
import { findEditableTarget } from "./edit_context_menu.ts";
import { decodeCleanCstr, UI_FONT } from "./text_util.ts";

export interface ChartPortMarker {
  id: number;
  wx: number;
  wy: number;
  name: string;
  supply: boolean;
}

export interface ChartPortLabelBox<T extends ChartPortMarker = ChartPortMarker> {
  pt: T;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** 为局部海域格子图叠加高清海岸浅滩渐变、浪花纹理、陆地起伏与经纬网格 */
export function paintHdSeaDetailOverlay(
  ctx: CanvasRenderingContext2D,
  tiles: Uint8Array,
  cols: number,
  rows: number,
  tilePx: number,
  baseWX: number,
  baseWY: number,
  gridStep = 24,
): void {
  const hash2d = (wx: number, wy: number): number => {
    let h = Math.imul(wx + 374761393, 668265263) ^ Math.imul(wy + 1274126177, 2246822519);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) & 255;
  };
  const isLandTile = (gx: number, gy: number): boolean => {
    if (gx < 0 || gx >= cols || gy < 0 || gy >= rows) return false;
    const v = tiles[gy * cols + gx];
    return v !== 0xff && v >= 0x34;
  };
  for (let gy = 0; gy < rows; gy++) {
    const wy = baseWY + gy;
    for (let gx = 0; gx < cols; gx++) {
      const t = tiles[gy * cols + gx];
      if (t === 0xff) continue;
      const wx = ((baseWX + gx) % 2160 + 2160) % 2160;
      const px = gx * tilePx;
      const py = gy * tilePx;
      const h = hash2d(wx, wy);
      if (t < 0x34) {
        const dist1 =
          isLandTile(gx - 1, gy) ||
          isLandTile(gx + 1, gy) ||
          isLandTile(gx, gy - 1) ||
          isLandTile(gx, gy + 1);
        const dist2 =
          !dist1 &&
          (isLandTile(gx - 2, gy) ||
            isLandTile(gx + 2, gy) ||
            isLandTile(gx, gy - 2) ||
            isLandTile(gx, gy + 2) ||
            isLandTile(gx - 1, gy - 1) ||
            isLandTile(gx + 1, gy - 1) ||
            isLandTile(gx - 1, gy + 1) ||
            isLandTile(gx + 1, gy + 1));
        if (dist1) {
          ctx.fillStyle = "rgba(98, 196, 238, 0.17)";
          ctx.fillRect(px, py, tilePx, tilePx);
        } else if (dist2) {
          ctx.fillStyle = "rgba(68, 160, 218, 0.08)";
          ctx.fillRect(px, py, tilePx, tilePx);
        } else if (h < 96) {
          ctx.fillStyle = "rgba(6, 22, 52, 0.09)";
          ctx.fillRect(px, py, tilePx, tilePx);
        } else if (h > 195) {
          ctx.fillStyle = "rgba(110, 186, 240, 0.07)";
          ctx.fillRect(px, py, tilePx, tilePx);
        }
        if (((wx + wy * 3) & 3) === 0 && h > 110) {
          ctx.fillStyle = "rgba(182, 228, 255, 0.14)";
          ctx.fillRect(px + 1, py + ((h & 3) + 1), Math.max(2, tilePx - 2), 1);
        }
      } else if (t < 0x74) {
        if (h < 85) {
          ctx.fillStyle = "rgba(14, 38, 20, 0.10)";
          ctx.fillRect(px, py, tilePx, tilePx);
        } else if (h > 175) {
          ctx.fillStyle = "rgba(226, 240, 168, 0.09)";
          ctx.fillRect(px, py, tilePx, tilePx);
        }
        if (
          (h & 7) === 0 &&
          isLandTile(gx - 1, gy) &&
          isLandTile(gx + 1, gy) &&
          isLandTile(gx, gy - 1) &&
          isLandTile(gx, gy + 1)
        ) {
          ctx.fillStyle = "rgba(10, 32, 16, 0.10)";
          ctx.fillRect(px + 1, py + 2, 3, 2);
        }
      }
    }
  }
  if (gridStep > 0) {
    ctx.strokeStyle = "rgba(244, 220, 160, 0.14)";
    ctx.lineWidth = 1;
    const wPx = cols * tilePx;
    const hPx = rows * tilePx;
    for (let g = gridStep; g < cols; g += gridStep) {
      const pos = g * tilePx + 0.5;
      ctx.beginPath();
      ctx.moveTo(pos, 0);
      ctx.lineTo(pos, hPx);
      ctx.stroke();
    }
    for (let g = gridStep; g < rows; g += gridStep) {
      const pos = g * tilePx + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, pos);
      ctx.lineTo(wPx, pos);
      ctx.stroke();
    }
  }
}

/** 在局部海域格子图上绘制已发现港口点位及港名小牌 */
export function drawChartPortLabels<T extends ChartPortMarker>(
  ctx: CanvasRenderingContext2D,
  ports: readonly T[],
  cols: number,
  rows: number,
  tilePx: number,
  baseWX: number,
  baseWY: number,
  selectedPortId = -1,
): ChartPortLabelBox<T>[] {
  const boxes: ChartPortLabelBox<T>[] = [];
  const wPx = cols * tilePx;
  ctx.font = `700 12px ${UI_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const pt of ports) {
    let dx = pt.wx - baseWX;
    if (dx < -1080) dx += 2160;
    else if (dx > 1080) dx -= 2160;
    const dy = pt.wy - baseWY;
    if (dx < 0 || dx >= cols || dy < 0 || dy >= rows) continue;
    const px = dx * tilePx + tilePx / 2;
    const py = dy * tilePx + tilePx / 2;
    ctx.fillStyle = pt.supply ? "#80d4ff" : "#ffe082";
    ctx.beginPath();
    ctx.arc(px, py, 4, 0, Math.PI * 2);
    ctx.fill();
    const tw = ctx.measureText(pt.name).width + 10;
    const lx = Math.min(wPx - tw / 2 - 4, Math.max(tw / 2 + 4, px));
    const ly = Math.max(12, py - 14);
    const isSel = selectedPortId === pt.id;
    ctx.fillStyle = isSel ? "rgba(64, 44, 14, 0.96)" : "rgba(8, 18, 34, 0.88)";
    ctx.fillRect(lx - tw / 2, ly - 9, tw, 18);
    ctx.strokeStyle = isSel ? "#fff0b8" : "rgba(232, 194, 114, 0.9)";
    ctx.lineWidth = isSel ? 2 : 1;
    ctx.strokeRect(lx - tw / 2, ly - 9, tw, 18);
    ctx.fillStyle = "#fff4d6";
    ctx.fillText(pt.name, lx, ly + 1);
    boxes.push({ pt, x0: lx - tw / 2, y0: ly - 9, x1: lx + tw / 2, y1: ly + 9 });
  }
  return boxes;
}

export interface WorldChartOpts {
  canDelegate?: boolean;
  onDelegatePort?: (portId: number) => void;
}

/** 将世界航海图内嵌绘制到任意 DOM 容器中（支持悬停港名 + 点击港口委任 + 点击放大查看 72×72 局部海域图） */
export function mountDomWorldChart(container: HTMLElement, c: any, scene?: any, opts?: WorldChartOpts) {
  const st = c.state, art = c.art;
  const dec = (bts: Uint8Array) => decodeCleanCstr(c.codec, bts);

  const cw = 9, ch = 9; // 90×45 格 = 810×405
  const mapW = 90 * cw, mapH = 45 * ch;
  const wrap = document.createElement("div");
  wrap.className = "uw2-action-box";
  wrap.style.cssText = "align-items:center;gap:10px;";

  const topBar = document.createElement("div");
  topBar.style.cssText = "width:100%;display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:30px;";

  const stage = document.createElement("div");
  stage.style.cssText = `position:relative;width:${mapW}px;max-width:100%;aspect-ratio:${mapW}/${mapH};border-radius:8px;overflow:hidden;border:1px solid var(--uw2-gold);background:#0a1b32;cursor:crosshair;`;

  const cv = document.createElement("canvas");
  cv.width = mapW;
  cv.height = mapH;
  cv.style.cssText = "width:100%;height:100%;display:block;";
  stage.appendChild(cv);

  const tip = document.createElement("div");
  tip.style.cssText = "position:absolute;pointer-events:none;display:none;padding:4px 10px;border-radius:6px;background:rgba(12,24,42,0.94);color:#fff4d6;border:1px solid #d4af5a;font-size:13px;font-weight:700;white-space:nowrap;z-index:2;";
  stage.appendChild(tip);

  const selBar = document.createElement("div");
  selBar.className = "uw2-map-sel-bar";
  selBar.style.display = "none";

  const legend = document.createElement("div");
  legend.style.cssText = "display:flex;gap:18px;font-size:13px;color:var(--uw2-ink-muted);align-items:center;flex-wrap:wrap;justify-content:center;";

  wrap.append(topBar, stage, selBar, legend);
  container.appendChild(wrap);

  const fl = heroFleet(st.model);
  const fx = fl.x, fy = fl.y;
  const toX = (wx: number) => (((wx / 24) + 30) % 90) * cw;
  const toY = (wy: number) => (wy / 24) * ch;

  type PortPoint = { id: number; wx: number; wy: number; x: number; y: number; name: string; supply: boolean };
  const ports: PortPoint[] = [];
  for (let p = 0; p < WorldConst.TOTAL_PORTS; p++) {
    const pv = st.model.port(p);
    if (!(pv.region & WorldConst.PORT_DISCOVERED_BIT)) continue;
    const wx = pv.x, wy = pv.y;
    ports.push({ id: p, wx, wy, x: toX(wx), y: toY(wy), name: dec(pv.nameBytes), supply: p >= WorldConst.NORMAL_PORTS });
  }

  const mapEntry = art?.graphEntry?.("GRAPH.DAT", 0x19);
  const mapUrl = mapEntry ? `${art.baseUrl}/${mapEntry.path}` : null;
  const seaMeta = art?.sheet?.("seachip");
  const stdSeaUrl = seaMeta ? art?.sheetUrl?.("seachip") ?? null : null;
  const hdSeaUrl = seaMeta ? art?.hdSheetUrl?.("seachip") ?? null : null;
  let hdSeaPending = false;
  const wm = scene?.wm ?? null;

  let mode: "world" | "local" = "world";
  let hoverCell: { wcol: number; row: number } | null = null;
  let selectedPort: PortPoint | null = null;
  let localPortBoxes: Array<{ pt: PortPoint; x0: number; y0: number; x1: number; y1: number }> = [];
  let zoomCol = 0;
  let zoomRow = 0;

  const isCellSeen = (wcol: number, row: number) => isWorldCellExplored(st.model, wcol, row);

  const zoomToPort = (pt: PortPoint) => {
    const wcol = Math.floor(pt.wx / 24);
    const row = Math.floor(pt.wy / 24);
    zoomCol = (wcol - 1 + 90) % 90;
    zoomRow = Math.max(0, Math.min(42, row - 1));
    mode = "local";
    tip.style.display = "none";
    renderAll();
  };

  const renderSelBar = () => {
    selBar.innerHTML = "";
    if (!selectedPort) {
      selBar.style.display = "none";
      return;
    }
    const pt = selectedPort;
    selBar.style.display = "flex";
    const title = document.createElement("span");
    title.className = "uw2-pane-title";
    title.textContent = pt.name + (pt.supply ? " · 补给港" : "");

    const actions = document.createElement("div");
    actions.className = "uw2-step-row";
    if (opts?.canDelegate && opts.onDelegatePort) {
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "uw2-btn uw2-btn-primary";
      delBtn.textContent = "委任航行";
      delBtn.addEventListener("click", () => opts.onDelegatePort?.(pt.id));
      actions.append(delBtn);
    }
    if (mode === "world" && wm) {
      const zoomBtn = document.createElement("button");
      zoomBtn.type = "button";
      zoomBtn.className = "uw2-btn";
      zoomBtn.textContent = "放大海域";
      zoomBtn.addEventListener("click", () => zoomToPort(pt));
      actions.append(zoomBtn);
    }
    const clrBtn = document.createElement("button");
    clrBtn.type = "button";
    clrBtn.className = "uw2-btn uw2-btn-icon-sq";
    clrBtn.textContent = "×";
    clrBtn.setAttribute("aria-label", "取消选中");
    clrBtn.addEventListener("click", () => {
      selectedPort = null;
      renderAll();
    });
    actions.append(clrBtn);
    selBar.append(title, actions);
  };

  const renderTopAndLegend = () => {
    topBar.innerHTML = "";
    if (mode === "world") {
      topBar.style.display = "none";
      legend.innerHTML = `<span><b style="color:#ff4d4d;">●</b> 舰队</span><span><b style="color:#d49d2a;">■</b> 港口</span><span><b style="color:#3898d8;">■</b> 补给港</span>`;
    } else {
      topBar.style.display = "flex";
      const backBtn = document.createElement("button");
      backBtn.className = "uw2-btn uw2-btn-primary uw2-btn-sm";
      backBtn.textContent = "← 返回";
      backBtn.addEventListener("click", () => { mode = "world"; tip.style.display = "none"; renderAll(); });

      const nav = document.createElement("div");
      nav.className = "uw2-step-row";
      const pan = (dc: number, dr: number) => {
        zoomCol = (zoomCol + dc + 90) % 90;
        zoomRow = Math.max(0, Math.min(42, zoomRow + dr));
        renderAll();
      };
      const panSeg = createSegGroup([
        { label: "←", onClick: () => pan(-1, 0) },
        { label: "↑", onClick: () => pan(0, -1) },
        { label: "↓", onClick: () => pan(0, 1) },
        { label: "→", onClick: () => pan(1, 0) },
      ]);
      nav.appendChild(panSeg.root);
      topBar.append(backBtn, nav);
      legend.innerHTML = "";
    }
  };

  const drawWorld = () => {
    const ctx = cv.getContext?.("2d");
    if (!ctx) return;
    cv.width = mapW;
    cv.height = mapH;
    stage.style.width = `${mapW}px`;
    stage.style.aspectRatio = `${mapW}/${mapH}`;

    ctx.fillStyle = "#0a1b32";
    ctx.fillRect(0, 0, mapW, mapH);

    const mapImg = mapUrl ? art?.getImage?.(mapUrl) : null;
    if (mapImg) {
      const sx = (50 / 640) * mapImg.naturalWidth;
      const sy = (50 / 400) * mapImg.naturalHeight;
      const sw = (540 / 640) * mapImg.naturalWidth;
      const sh = (270 / 400) * mapImg.naturalHeight;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(mapImg, sx, sy, sw, sh, 0, 0, mapW, mapH);
    }

    for (let row = 0; row < 45; row++) {
      for (let col = 0; col < 90; col++) {
        const wcol = (col - 30 + 90) % 90;
        if (isCellSeen(wcol, row)) continue;
        ctx.fillStyle = "rgba(8, 18, 34, 0.84)";
        ctx.fillRect(col * cw, row * ch, cw, ch);
      }
    }

    ctx.strokeStyle = "rgba(214, 174, 96, 0.14)";
    ctx.lineWidth = 1;
    for (let col = 0; col <= 90; col += 15) {
      ctx.beginPath(); ctx.moveTo(col * cw, 0); ctx.lineTo(col * cw, mapH); ctx.stroke();
    }
    for (let row = 0; row <= 45; row += 9) {
      ctx.beginPath(); ctx.moveTo(0, row * ch); ctx.lineTo(mapW, row * ch); ctx.stroke();
    }

    // 悬停 3×3 放大预览框
    if (hoverCell && wm) {
      const sc = ((hoverCell.wcol + 30) % 90) - 1;
      const sr = Math.max(0, Math.min(42, hoverCell.row - 1));
      ctx.strokeStyle = "rgba(255, 224, 130, 0.9)";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(sc * cw, sr * ch, cw * 3, ch * 3);
    }

    for (const pt of ports) {
      ctx.fillStyle = pt.supply ? "#80d4ff" : "#f2d89b";
      ctx.fillRect(pt.x - 2, pt.y - 2, 4, 4);
      if (selectedPort?.id === pt.id) {
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 7, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    const hx = toX(fx), hy = toY(fy);
    ctx.fillStyle = "#ff4d4d";
    ctx.beginPath();
    ctx.arc(hx, hy, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.8;
    ctx.stroke();
  };

  const drawLocal = () => {
    const ctx = cv.getContext?.("2d");
    if (!ctx || !wm) return;
    localPortBoxes = [];
    const tilePx = 6; // 72×6 = 432×432 清晰真实海域图
    const sz = 72 * tilePx;
    cv.width = sz;
    cv.height = sz;
    stage.style.width = `${sz}px`;
    stage.style.aspectRatio = "1/1";

    ctx.fillStyle = "#08182e";
    ctx.fillRect(0, 0, sz, sz);

    const hdImg = hdSeaUrl ? art?.getImage?.(hdSeaUrl) : null;
    if (hdSeaUrl && !hdImg && !hdSeaPending) {
      hdSeaPending = true;
      void art?.loadImage?.(hdSeaUrl).then(() => {
        hdSeaPending = false;
        if (mode === "local" && container.isConnected) drawLocal();
      }).catch(() => { hdSeaPending = false; });
    }
    const sheetImg = hdImg ?? (stdSeaUrl ? art?.getImage?.(stdSeaUrl) : null);
    const scaleX = sheetImg && seaMeta ? (sheetImg.naturalWidth || seaMeta.w) / seaMeta.w : 1;
    const scaleY = sheetImg && seaMeta ? (sheetImg.naturalHeight || seaMeta.h) / seaMeta.h : 1;
    ctx.imageSmoothingEnabled = Boolean(hdImg);
    if (hdImg) ctx.imageSmoothingQuality = "high";

    const localTiles = new Uint8Array(72 * 72).fill(0xff);
    const decodedItems = new Map<string, Uint8Array>();
    for (let dr = 0; dr < 3; dr++) {
      const rCell = zoomRow + dr;
      if (rCell < 0 || rCell >= 45) continue;
      for (let dc = 0; dc < 3; dc++) {
        const wcol = (zoomCol + dc + 90) % 90;
        if (!isCellSeen(wcol, rCell)) {
          ctx.fillStyle = "#091628";
          ctx.fillRect(dc * 24 * tilePx, dr * 24 * tilePx, 24 * tilePx, 24 * tilePx);
          continue;
        }
        const item = Math.trunc(wcol / 30);
        const colInItem = wcol % 30;
        const c0 = Math.max(0, Math.min(27, colInItem));
        const r0 = Math.max(0, Math.min(42, rCell));
        const key = `${item}_${r0}_${c0}`;
        let buf = decodedItems.get(key);
        if (!buf) {
          buf = new Uint8Array(0x2400);
          wm.decode(st, item, r0 * 30 + c0, buf);
          decodedItems.set(key, buf);
        }
        const offC = (colInItem - c0) * 24;
        const offR = (rCell - r0) * 24;
        for (let y = 0; y < 24; y++) {
          const rowOff = (offR + y) * 96 + offC;
          for (let x = 0; x < 24; x++) {
            const t = buf[rowOff + x];
            if (t < 0 || (seaMeta && t >= seaMeta.count)) continue;
            localTiles[(dr * 24 + y) * 72 + (dc * 24 + x)] = t;
            if (sheetImg && seaMeta) {
              const sx = (t % seaMeta.cols) * seaMeta.tileW * scaleX;
              const sy = Math.floor(t / seaMeta.cols) * seaMeta.tileH * scaleY;
              ctx.drawImage(
                sheetImg,
                sx, sy, seaMeta.tileW * scaleX, seaMeta.tileH * scaleY,
                (dc * 24 + x) * tilePx, (dr * 24 + y) * tilePx, tilePx, tilePx,
              );
            }
          }
        }
      }
    }

    if (hdImg) {
      paintHdSeaDetailOverlay(ctx, localTiles, 72, 72, tilePx, zoomCol * 24, zoomRow * 24, 24);
    }

    const baseWX = zoomCol * 24;
    const baseWY = zoomRow * 24;
    localPortBoxes = drawChartPortLabels(ctx, ports, 72, 72, tilePx, baseWX, baseWY, selectedPort?.id ?? -1);

    let hdx = fx - baseWX;
    if (hdx < -1080) hdx += 2160;
    else if (hdx > 1080) hdx -= 2160;
    const hdy = fy - baseWY;
    if (hdx >= 0 && hdx < 72 && hdy >= 0 && hdy < 72) {
      ctx.fillStyle = "#ff4d4d";
      ctx.beginPath();
      ctx.arc(hdx * tilePx + tilePx, hdy * tilePx + tilePx, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  };

  const renderAll = () => {
    renderTopAndLegend();
    renderSelBar();
    if (mode === "world") drawWorld();
    else drawLocal();
  };

  renderAll();
  if (mapUrl && !art?.getImage?.(mapUrl)) {
    void art?.loadImage?.(mapUrl).then(() => { if (mode === "world" && container.isConnected) drawWorld(); }).catch(() => {});
  }
  if (hdSeaUrl && !art?.getImage?.(hdSeaUrl)) {
    hdSeaPending = true;
    void art?.loadImage?.(hdSeaUrl).then(() => {
      hdSeaPending = false;
      if (mode === "local" && container.isConnected) drawLocal();
    }).catch(() => { hdSeaPending = false; });
  }
  if (stdSeaUrl && !hdSeaUrl && !art?.getImage?.(stdSeaUrl)) {
    void art?.loadImage?.(stdSeaUrl).then(() => { if (mode === "local" && container.isConnected) drawLocal(); }).catch(() => {});
  }

  const findNearestWorldPort = (mx: number, my: number) => {
    let best: PortPoint | null = null;
    let bestD = 12;
    for (const pt of ports) {
      const d = Math.hypot(mx - pt.x, my - pt.y);
      if (d < bestD) { bestD = d; best = pt; }
    }
    return best;
  };

  const findLocalPort = (mx: number, my: number) => {
    for (let i = localPortBoxes.length - 1; i >= 0; i--) {
      const b = localPortBoxes[i];
      if (mx >= b.x0 && mx <= b.x1 && my >= b.y0 && my <= b.y1) return b.pt;
    }
    return null;
  };

  cv.addEventListener("mousemove", e => {
    const r = cv.getBoundingClientRect();
    if (mode === "local") {
      const mx = ((e.clientX - r.left) / (r.width || 1)) * cv.width;
      const my = ((e.clientY - r.top) / (r.height || 1)) * cv.height;
      stage.style.cursor = findLocalPort(mx, my) ? "pointer" : "default";
      return;
    }
    const mx = ((e.clientX - r.left) / (r.width || 1)) * mapW;
    const my = ((e.clientY - r.top) / (r.height || 1)) * mapH;
    const col = Math.max(0, Math.min(89, Math.floor(mx / cw)));
    const row = Math.max(0, Math.min(44, Math.floor(my / ch)));
    const wcol = (col - 30 + 90) % 90;
    hoverCell = { wcol, row };
    drawWorld();

    const best = findNearestWorldPort(mx, my);
    stage.style.cursor = best ? "pointer" : "crosshair";
    if (best) {
      tip.textContent = best.name;
      tip.style.display = "block";
      tip.style.left = `${Math.min(82, Math.max(2, (best.x / mapW) * 100))}%`;
      tip.style.top = `${Math.max(2, (best.y / mapH) * 100 - 9)}%`;
    } else {
      tip.style.display = "none";
    }
  });
  cv.addEventListener("mouseleave", () => {
    if (mode !== "world") return;
    hoverCell = null;
    tip.style.display = "none";
    drawWorld();
  });
  cv.addEventListener("click", e => {
    const r = cv.getBoundingClientRect();
    if (mode === "local") {
      const mx = ((e.clientX - r.left) / (r.width || 1)) * cv.width;
      const my = ((e.clientY - r.top) / (r.height || 1)) * cv.height;
      const hit = findLocalPort(mx, my);
      if (hit) {
        selectedPort = hit;
        renderAll();
      }
      return;
    }
    const mx = ((e.clientX - r.left) / (r.width || 1)) * mapW;
    const my = ((e.clientY - r.top) / (r.height || 1)) * mapH;
    const best = findNearestWorldPort(mx, my);
    if (best) {
      selectedPort = best;
      renderAll();
      return;
    }
    if (!wm) return;
    const col = Math.max(0, Math.min(89, Math.floor(mx / cw)));
    const row = Math.max(0, Math.min(44, Math.floor(my / ch)));
    const wcol = (col - 30 + 90) % 90;
    let anySeen = false;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (isCellSeen(wcol + dc, row + dr)) anySeen = true;
    if (!anySeen) return;
    selectedPort = null;
    zoomCol = (wcol - 1 + 90) % 90;
    zoomRow = Math.max(0, Math.min(42, row - 1));
    mode = "local";
    tip.style.display = "none";
    renderAll();
  });
  const onLocalRightClick = (e: MouseEvent) => {
    if (!container.isConnected) {
      window.removeEventListener("contextmenu", onLocalRightClick, true);
      return;
    }
    if (mode !== "local" || findEditableTarget(e.target)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    mode = "world";
    renderAll();
  };
  window.addEventListener("contextmenu", onLocalRightClick, true);
}

export function runDomWorldChartModal(c: any, title: string, scene?: any): Promise<void> {
  return new Promise(resolve => {
    const h = createDomModal({ title, size: "wide", cancelable: true, closeLabel: "关闭", onCancel: () => resolve() });
    mountDomWorldChart(h.body, c, scene);
  });
}

/** 统一航海图工作台（海上支持点击港口委任航行） */
export function runDomMapModal(cmd: any, opts?: WorldChartOpts): Promise<void> {
  const c = cmd.c, p = cmd.p;
  return new Promise(resolve => {
    const h = createDomModal({ title: "航海图", size: "wide", cancelable: true, closeLabel: "关闭", onCancel: () => resolve() });
    mountDomWorldChart(h.body, c, p, {
      canDelegate: opts?.canDelegate,
      onDelegatePort: pid => {
        h.close();
        opts?.onDelegatePort?.(pid);
        resolve();
      },
    });
  });
}
