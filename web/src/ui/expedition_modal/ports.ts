// ui/expedition_modal/ports.ts — 港口页与世界地图标记
import { WorldConst, heroFleet } from "../../model/world_helpers.ts";
import { state, type PortFilter, decText, formatLatLon, COUNTRY_NAMES, syncGameVisuals } from "./shared.ts";
import { makeChipRow, renderContents } from "./window.ts";
import { PortRegion } from "../../model/flags.ts";

export function renderPortsTab(root: HTMLElement, ctx: any): void {
  const m = ctx.state.model;
  const g = m.globals;
  const scene = ctx.clock?.portScene;

  const ctrl = document.createElement("div");
  ctrl.className = "uw2-exp-ctrl";
  const search = document.createElement("input");
  search.type = "text";
  search.className = "uw2-input";
  search.dataset.uw2Field = "portSearch";
  search.placeholder = "搜索港名或编号（如 里斯本 / 0 / 长崎 / 100）";
  search.value = state.portSearch;

  const chips = makeChipRow<PortFilter>(
    [
      ["all", "全部 (130)"],
      ["normal", "普通港 (0–99)"],
      ["supply", "补给港 (100–129)"],
      ["found", "已发现"],
      ["unfound", "未发现"],
    ],
    state.portFilter,
    v => { state.portFilter = v; renderContents(); },
  );
  ctrl.append(search, chips);

  const list = document.createElement("div");
  list.className = "uw2-list-col uw2-exp-list";
  const renderPortList = () => {
    list.innerHTML = "";
    const q = state.portSearch.trim().toLowerCase();
    const rows: Array<{
      id: number; name: string; supply: boolean; found: boolean; nation: number;
      x: number; y: number; latlon: string;
    }> = [];
    for (let i = 0; i < WorldConst.TOTAL_PORTS; i++) {
      const pv = m.port(i);
      const name = decText(ctx, pv.name);
      const supply = i >= WorldConst.NORMAL_PORTS;
      const found = (pv.region & (PortRegion.DISCOVERED | PortRegion.HIDDEN)) !== 0;
      const nation = pv.region & PortRegion.OWNER_MASK;
      if (state.portFilter === "normal" && supply) continue;
      if (state.portFilter === "supply" && !supply) continue;
      if (state.portFilter === "found" && !found) continue;
      if (state.portFilter === "unfound" && found) continue;
      if (q && !name.toLowerCase().includes(q) && !String(i).includes(q)) continue;
      const wx = pv.x, wy = pv.y;
      rows.push({
        id: i, name, supply, found, nation,
        x: wx, y: wy, latlon: formatLatLon(wx, wy).full,
      });
    }

    for (const r of rows) {
      const card = document.createElement("div");
      card.className = `uw2-exp-row ${g.port === r.id ? "current" : ""}`;
      const info = document.createElement("div");
      info.className = "uw2-exp-row-main";
      const natLabel = r.supply ? "补给港" : (COUNTRY_NAMES[r.nation] ?? "无所属");
      info.innerHTML = `<div class="uw2-exp-row-title">#${r.id} ${r.name} <span class="uw2-badge">${natLabel}</span> ${r.found ? '<span class="uw2-badge ok">已发现</span>' : '<span class="uw2-badge muted">未发现</span>'}</div>`
        + `<div class="uw2-slot-sub">${r.latlon} · 座标 (${r.x}, ${r.y})</div>`;

      const acts = document.createElement("div");
      acts.className = "uw2-group";
      const btnIn = document.createElement("button");
      btnIn.type = "button";
      btnIn.className = "uw2-btn uw2-btn-primary";
      btnIn.textContent = "传送进港";
      btnIn.disabled = !scene;
      btnIn.addEventListener("click", () => {
        if (!scene) return;
        const ok = scene.teleportToPort(r.id);
        syncGameVisuals(ctx, ok ? `已传送进入 ${r.name}` : "无法进入该港，已保留原位置");
        renderContents();
      });

      const btnSea = document.createElement("button");
      btnSea.type = "button";
      btnSea.className = "uw2-btn";
      btnSea.textContent = "港外海域";
      btnSea.disabled = !scene;
      btnSea.addEventListener("click", () => {
        if (!scene) return;
        const pos = scene.teleportToSeaNear(r.x, r.y);
        syncGameVisuals(ctx, pos ? `已传送至 ${r.name} 附近海域` : "附近没有可通行的水域，已保留原位置");
        renderContents();
      });

      acts.append(btnIn, btnSea);
      card.append(info, acts);
      list.appendChild(card);
    }
    if (!rows.length) {
      const empty = document.createElement("div");
      empty.className = "uw2-tut-empty";
      empty.textContent = "没有符合条件的港口";
      list.appendChild(empty);
    }
  };
  let portIme = false;
  search.addEventListener("compositionstart", () => { portIme = true; });
  search.addEventListener("compositionend", () => { portIme = false; state.portSearch = search.value; renderPortList(); });
  search.addEventListener("input", () => { state.portSearch = search.value; if (!portIme) renderPortList(); });
  renderPortList();

  root.append(ctrl, list);
}

export function drawWorldPins(
  canvas: HTMLCanvasElement,
  ctx: any,
  pins: Array<{ x: number; y: number; key: number; color: string }>,
  selectedKey: number | null,
): void {
  const c2d = canvas.getContext?.("2d");
  if (!c2d) return;
  const W = canvas.width, H = canvas.height;

  const mapEntry = ctx.art?.graphEntry?.("GRAPH.DAT", 0x19);
  const mapUrl = mapEntry ? `${ctx.art.baseUrl}/${mapEntry.path}` : null;
  const img = mapUrl ? ctx.art.getImage(mapUrl) : null;
  const paintOverlay = () => {
    const m = ctx.state.model;
    const fl = heroFleet(m);
    const toPx = (wx: number, wy: number): [number, number] => {
      const gx = (((((wx + 720) % 2160) + 2160) % 2160) / 2160) * W;
      const gy = (Math.max(0, Math.min(1080, wy)) / 1080) * H;
      return [gx, gy];
    };
    for (const pin of pins) {
      const [px, py] = toPx(pin.x, pin.y);
      c2d.fillStyle = pin.color;
      c2d.beginPath();
      c2d.arc(px, py, selectedKey === pin.key ? 4.2 : 2.6, 0, Math.PI * 2);
      c2d.fill();
      if (selectedKey === pin.key) {
        c2d.strokeStyle = "#ffffff";
        c2d.lineWidth = 1.5;
        c2d.beginPath();
        c2d.arc(px, py, 7, 0, Math.PI * 2);
        c2d.stroke();
      }
    }
    const [hx, hy] = toPx(fl.x, fl.y);
    c2d.fillStyle = "#ff4d4d";
    c2d.strokeStyle = "#ffffff";
    c2d.lineWidth = 1.5;
    c2d.beginPath();
    c2d.arc(hx, hy, 4, 0, Math.PI * 2);
    c2d.fill();
    c2d.stroke();
  };

  const drawFrame = (bgImg: HTMLImageElement | null) => {
    c2d.fillStyle = "#0a1c36";
    c2d.fillRect(0, 0, W, H);
    if (bgImg && bgImg.complete && (bgImg.naturalWidth || bgImg.width) > 0) {
      const nw = bgImg.naturalWidth || bgImg.width;
      const nh = bgImg.naturalHeight || bgImg.height;
      const sx = (50 / 640) * nw;
      const sy = (50 / 400) * nh;
      const sw = (540 / 640) * nw;
      const sh = (270 / 400) * nh;
      c2d.imageSmoothingEnabled = true;
      c2d.drawImage(bgImg, sx, sy, sw, sh, 0, 0, W, H);
      c2d.fillStyle = "rgba(8, 22, 42, 0.25)";
      c2d.fillRect(0, 0, W, H);
    }
    paintOverlay();
  };

  if (img && img.complete && (img.naturalWidth || img.width) > 0) {
    drawFrame(img);
  } else {
    drawFrame(null);
    if (mapUrl) {
      void ctx.art?.loadImage?.(mapUrl).then((loaded: HTMLImageElement) => {
        if (canvas.isConnected) drawFrame(loaded || ctx.art.getImage(mapUrl));
      }).catch(() => {});
    }
  }
}
