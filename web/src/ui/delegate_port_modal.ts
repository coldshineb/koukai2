// ui/delegate_port_modal.ts — 海上「委任航行」结构化港口选择器（搜索 / 海域筛选 / 距离排序 / 航向缩略图）
import { GameConst } from "../model/flags.ts";
import { domS16 } from "../domain/economy.ts";
import { WorldConst, heroFleet, isWorldCellExplored } from "../model/world_helpers.ts";
import { createDomModal, createScrollMemory } from "./modal_base.ts";
import { UI_STR } from "./strings.ts";
import { decodeCleanCstr, toSimp } from "./text_util.ts";

type SortKey = "dist" | "region" | "name" | "orig";

interface DelegatePortEntry {
  index: number;
  portId: number;
  name: string;
  supply: boolean;
  nationLabel: string;
  ally: boolean;
  regionNum: number;
  regionLabel: string;
  commerce: number;
  industry: number;
  avgPrice: number;
  specialtyName: string;
  wx: number;
  wy: number;
  latLon: string;
  dist: number;
  bearingArrow: string;
  bearingLabel: string;
  isCurrentTarget: boolean;
  searchBlob: string;
}

const COUNTRY_NAMES = ["葡萄牙", "西班牙", "奥斯曼", "英国", "意大利", "荷兰", "无所属"] as const;
const BEARING_ARROWS = ["↑", "↗", "→", "↘", "↓", "↙", "←", "↖"] as const;
const BEARING_LABELS = ["正北", "东北", "正东", "东南", "正南", "西南", "正西", "西北"] as const;

const toS16 = (v: number) => (v << 16) >> 16;

function makeEl<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) {
  const el = document.createElement(tag);
  el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function formatLatLon(x: number, y: number): string {
  const sx = ((Math.round(x) % 0x870) + 0x870) % 0x870;
  const sy = Math.round(y);
  let si = (sx + 0x7bd) % 0x870;
  let ew = "东经";
  if (si > 0x438) {
    ew = "西经";
    si = 0x870 - si;
  }
  const lonDeg = Math.round(si / 6);
  const dLat = 0x280 - sy;
  const ns = dLat >= 0 ? "北纬" : "南纬";
  const latDeg = Math.round((Math.abs(dLat) * 8) / 0x39);
  return `${ns}${latDeg}° ${ew}${lonDeg}°`;
}

function hexToBytes(hex: string): Uint8Array {
  const m = hex.match(/../g);
  if (!m) return Uint8Array.of(0);
  const out = new Uint8Array(m.length + 1);
  for (let i = 0; i < m.length; i++) out[i] = parseInt(m[i], 16);
  return out;
}

function readCleanMsg(c: any, id: number): string {
  if (!c) return "";
  if (typeof c.messageText === "function") {
    try {
      return toSimp(String(c.messageText(id) || "")).trim();
    } catch {
      return "";
    }
  }
  return "";
}

function buildPortEntries(c: any, count: number): { entries: DelegatePortEntry[]; fx: number; fy: number } {
  const m = c.state?.model;
  const fl = heroFleet(m);
  const g = m.globals;
  const fx = toS16(fl.x);
  const fy = toS16(fl.y);
  const destX = toS16(fl.destX);
  const destY = toS16(fl.destY);
  const isDelegating = Boolean(g.seaFlags2 & 0x80);
  const goodsHex: string[] = Array.isArray(c.portAssets?.data?.goods) ? c.portAssets.data.goods : [];
  const goodsNameCache = new Map<number, string>();
  const getGoodName = (gid: number): string => {
    if (goodsNameCache.has(gid)) return goodsNameCache.get(gid)!;
    const raw = goodsHex[gid];
    const txt = raw && c.codec ? toSimp(decodeCleanCstr(c.codec, hexToBytes(raw))) : "";
    goodsNameCache.set(gid, txt);
    return txt;
  };

  const entries: DelegatePortEntry[] = [];
  for (let i = 0; i < count; i++) {
    const portId = c.persons[i] & 0xff;
    const pv = m.port(portId);
    const name = toSimp(decodeCleanCstr(c.codec, pv.nameBytes)) || `#${portId}`;
    const supply = portId >= WorldConst.NORMAL_PORTS;
    const nationId = pv.region & 7;
    const nationLabel = supply ? "补给港" : (COUNTRY_NAMES[nationId] ?? "无所属");
    const ally = !supply && Boolean(pv.region & 8);
    const eco = !supply ? m.portEconomy(portId) : null;
    const regionNum = eco ? eco.priceRegion : 999;
    const regionLabel = supply
      ? "补给港"
      : (readCleanMsg(c, 0x181 + eco!.priceRegion) || readCleanMsg(c, 0x1d1 + eco!.regionGroup) || "普通港");

    const commerce = eco ? domS16(eco.commerce) : 0;
    const industry = eco ? domS16(eco.industry) : 0;
    let avgPrice = 100;
    if (eco) {
      let sum = 0;
      for (let k = 0; k < 10; k++) sum += eco.getPrices(k);
      avgPrice = Math.trunc(sum / 10) + 50;
    }

    let specialtyName = "";
    if (eco && eco.specialtyGood !== GameConst.EMPTY_SLOT && eco.specialtyLevel * 10 <= commerce) {
      specialtyName = getGoodName(eco.specialtyGood);
    }

    const wx = toS16(pv.x);
    const wy = toS16(pv.y);
    const dx = ((((wx - fx) % 2160) + 3240) % 2160) - 1080;
    const dy = wy - fy;
    const dist = Math.hypot(dx, dy);
    const angleDeg = ((Math.atan2(dy, dx) * 180) / Math.PI + 90 + 360) % 360;
    const oct = Math.floor(((angleDeg + 22.5) % 360) / 45) % 8;
    const latLon = formatLatLon(wx, wy);

    const isCurrentTarget = isDelegating && Math.abs(wx - destX) <= 2 && Math.abs(wy - destY) <= 2;
    const searchBlob = `${portId} ${name} ${regionLabel} ${nationLabel} ${specialtyName} ${latLon}`.toLowerCase();

    entries.push({
      index: i,
      portId,
      name,
      supply,
      nationLabel,
      ally,
      regionNum,
      regionLabel,
      commerce,
      industry,
      avgPrice,
      specialtyName,
      wx,
      wy,
      latLon,
      dist,
      bearingArrow: BEARING_ARROWS[oct],
      bearingLabel: BEARING_LABELS[oct],
      isCurrentTarget,
      searchBlob,
    });
  }

  return { entries, fx, fy };
}

export function runDomDelegatePortPicker(
  c: any,
  count: number,
  baseTitle = UI_STR.listTitles[5] || "选择港口",
  promptText = "",
): Promise<number> {
  const m = c.state?.model;
  const art = c.art;
  const { entries, fx, fy } = buildPortEntries(c, count);

  const normalCount = entries.filter(e => !e.supply).length;
  const supplyCount = entries.length - normalCount;

  // 按显示海域名称去重（原版南北美两个 priceRegion 同译为「亚美利加」）
  const regionGroups = new Map<string, { label: string; order: number }>();
  for (const e of entries) {
    if (e.supply) continue;
    const prev = regionGroups.get(e.regionLabel);
    if (!prev || e.regionNum < prev.order) {
      regionGroups.set(e.regionLabel, { label: e.regionLabel, order: e.regionNum });
    }
  }
  const regionChips = Array.from(regionGroups.values())
    .sort((a, b) => a.order - b.order)
    .map(info => ({ key: `rl:${info.label}`, label: info.label }));

  let query = "";
  let filterKey = "all";
  let sortKey: SortKey = "dist";
  let selectedIndex = -1;

  const getFiltered = (): DelegatePortEntry[] => {
    const q = query.trim().toLowerCase();
    const list = entries.filter(e => {
      if (filterKey === "normal" && e.supply) return false;
      if (filterKey === "supply" && !e.supply) return false;
      if (filterKey.startsWith("rl:") && e.regionLabel !== filterKey.slice(3)) return false;
      if (q && !e.searchBlob.includes(q)) return false;
      return true;
    });
    if (sortKey === "dist") {
      list.sort((a, b) => a.dist - b.dist || a.index - b.index);
    } else if (sortKey === "region") {
      list.sort((a, b) => a.regionNum - b.regionNum || a.dist - b.dist || a.index - b.index);
    } else if (sortKey === "name") {
      list.sort((a, b) => a.name.localeCompare(b.name, "zh-Hans-CN") || a.index - b.index);
    } else {
      list.sort((a, b) => a.index - b.index);
    }
    return list;
  };

  // 默认优先定位到当前委任目标或距离最近的港口
  const initialList = getFiltered();
  const curTarget = initialList.find(e => e.isCurrentTarget);
  selectedIndex = curTarget ? curTarget.index : (initialList[0]?.index ?? -1);

  return new Promise(resolve => {
    let settled = false;
    let onKey: ((e: KeyboardEvent) => void) | null = null;
    const cleanup = () => {
      if (onKey) {
        window.removeEventListener("keydown", onKey, true);
        onKey = null;
      }
    };
    const done = (v: number) => {
      if (settled) return;
      settled = true;
      cleanup();
      h.close();
      resolve(v);
    };

    const h = createDomModal({
      title: baseTitle ? `委任航行 · ${baseTitle}` : "委任航行",
      size: "wide",
      cancelable: true,
      closeLabel: "关闭",
      onCancel: () => done(-1),
    });
    h.modal.classList.add("uw2-delegate-modal");
    h.modal.dataset.noListNav = "1";

    if (promptText) {
      h.body.append(makeEl("div", "uw2-speech-box", promptText));
    }

    // 顶部搜索、排序与海域筛选条
    const ctrlBox = makeEl("div", "uw2-delegate-ctrl");
    const topRow = makeEl("div", "uw2-delegate-top-row");
    const searchWrap = makeEl("div", "uw2-delegate-search-wrap");
    const searchInp = makeEl("input", "uw2-input uw2-delegate-search");
    searchInp.type = "text";
    searchInp.placeholder = "搜索港名 / 海域 / 国家 / 特产";
    searchInp.setAttribute("aria-label", "搜索港口");
    const clearSearchBtn = document.createElement("button");
    clearSearchBtn.type = "button";
    clearSearchBtn.className = "uw2-btn uw2-btn-sm uw2-btn-icon-sq";
    clearSearchBtn.textContent = "×";
    clearSearchBtn.setAttribute("aria-label", "清空搜索");
    const resetCriteria = (resetFilter: boolean) => {
      query = "";
      searchInp.value = "";
      clearSearchBtn.style.display = "none";
      if (resetFilter) {
        filterKey = "all";
        syncFilterChips();
      }
    };
    clearSearchBtn.addEventListener("click", () => {
      resetCriteria(false);
      renderFiltered();
      searchInp.focus();
    });
    clearSearchBtn.style.display = "none";
    searchWrap.append(searchInp, clearSearchBtn);

    const sortWrap = makeEl("div", "uw2-delegate-sort");
    const sortSpecs: Array<{ key: SortKey; label: string }> = [
      { key: "dist", label: "距离" },
      { key: "region", label: "海域" },
      { key: "name", label: "名称" },
      { key: "orig", label: "默认" },
    ];
    const sortBtns = sortSpecs.map(spec => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `uw2-tab-btn ${sortKey === spec.key ? "active" : ""}`;
      b.textContent = spec.label;
      b.addEventListener("click", () => {
        sortKey = spec.key;
        syncSortButtons();
        renderFiltered();
      });
      sortWrap.append(b);
      return { key: spec.key, el: b };
    });
    const syncSortButtons = () => {
      for (const sb of sortBtns) sb.el.classList.toggle("active", sb.key === sortKey);
    };

    topRow.append(searchWrap, sortWrap);

    const chipRow = makeEl("div", "uw2-chip-row uw2-delegate-filters");
    const typeSpecs: Array<{ key: string; label: string }> = [{ key: "all", label: "全部" }];
    if (normalCount > 0 && supplyCount > 0) typeSpecs.push({ key: "normal", label: "商港" });
    if (supplyCount > 0) typeSpecs.push({ key: "supply", label: "补给港" });

    const filterBtns: Array<{ key: string; el: HTMLButtonElement }> = [];
    const appendFilterChip = (spec: { key: string; label: string }) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `uw2-cargo-chip ${filterKey === spec.key ? "selected" : ""}`;
      b.textContent = spec.label;
      b.addEventListener("click", () => {
        filterKey = spec.key;
        syncFilterChips();
        renderFiltered();
      });
      chipRow.append(b);
      filterBtns.push({ key: spec.key, el: b });
    };
    for (const spec of typeSpecs) appendFilterChip(spec);
    if (regionChips.length > 0) {
      chipRow.append(makeEl("span", "uw2-delegate-filter-sep"));
      for (const spec of regionChips) appendFilterChip(spec);
    }
    const syncFilterChips = () => {
      for (const fb of filterBtns) fb.el.classList.toggle("selected", fb.key === filterKey);
    };

    ctrlBox.append(topRow, chipRow);
    h.body.append(ctrlBox);

    // 主体双栏：左紧凑港口列表 + 右海图航线与摘要确认
    const split = makeEl("div", "uw2-split uw2-delegate-split");

    const leftPane = makeEl("div", "uw2-pane");
    const leftTitleRow = makeEl("div", "uw2-pane-title uw2-pane-title-split uw2-delegate-list-head");
    const leftLabel = makeEl("span", "", "可选港口");
    const leftCount = makeEl("span", "", `${entries.length} / ${entries.length}`);
    leftTitleRow.append(leftLabel, leftCount);
    const listCol = makeEl("div", "uw2-list-col uw2-delegate-list");
    leftPane.append(leftTitleRow, listCol);

    const rightPane = makeEl("div", "uw2-pane uw2-delegate-detail-pane");

    const mapStage = makeEl("div", "uw2-delegate-map-stage");
    const mapW = 540, mapH = 270;
    const cv = document.createElement("canvas");
    cv.className = "uw2-delegate-map-canvas";
    cv.width = mapW;
    cv.height = mapH;
    const mapTip = makeEl("div", "uw2-delegate-map-tip");
    mapStage.append(cv, mapTip);

    const detailCard = makeEl("div", "uw2-action-box uw2-delegate-info-card");
    const detailBody = makeEl("div", "uw2-delegate-info-body");
    const actionsRow = makeEl("div", "uw2-dialog-actions uw2-delegate-actions");
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "uw2-btn";
    cancelBtn.textContent = "取消";
    cancelBtn.addEventListener("click", () => done(-1));
    const goBtn = document.createElement("button");
    goBtn.type = "button";
    goBtn.className = "uw2-btn uw2-btn-primary";
    goBtn.textContent = "委任起航";
    goBtn.addEventListener("click", () => {
      if (selectedIndex >= 0) done(selectedIndex);
    });
    actionsRow.append(cancelBtn, goBtn);
    detailCard.append(detailBody, actionsRow);

    rightPane.append(mapStage, detailCard);
    split.append(leftPane, rightPane);
    h.body.append(split);

    const toMapPx = (wx: number, wy: number): [number, number] => {
      const mx = ((((wx / 24 + 30) % 90) + 90) % 90) / 90 * mapW;
      const my = Math.max(0, Math.min(1, wy / 24 / 45)) * mapH;
      return [mx, my];
    };

    const mapEntry = art?.graphEntry?.("GRAPH.DAT", 0x19);
    const mapUrl = mapEntry ? `${art.baseUrl}/${mapEntry.path}` : null;

    const traceWrappedRoute = (ctx2d: CanvasRenderingContext2D, hx: number, hy: number, tx: number, ty: number) => {
      const directDx = tx - hx;
      ctx2d.beginPath();
      if (Math.abs(directDx) <= mapW / 2) {
        ctx2d.moveTo(hx, hy);
        ctx2d.lineTo(tx, ty);
      } else {
        const wrappedDx = directDx > 0 ? directDx - mapW : directDx + mapW;
        const exitX = wrappedDx < 0 ? 0 : mapW;
        const tEdge = Math.abs(exitX - hx) / Math.max(1, Math.abs(wrappedDx));
        const edgeY = hy + (ty - hy) * tEdge;
        ctx2d.moveTo(hx, hy);
        ctx2d.lineTo(exitX, edgeY);
        ctx2d.moveTo(exitX === 0 ? mapW : 0, edgeY);
        ctx2d.lineTo(tx, ty);
      }
    };

    const drawCourseMap = (visibleList: DelegatePortEntry[], activeEntry: DelegatePortEntry | null) => {
      const ctx2d = typeof cv.getContext === "function" ? cv.getContext("2d") : null;
      if (!ctx2d) return;

      const paint = () => {
        ctx2d.fillStyle = "#0a1b32";
        ctx2d.fillRect(0, 0, mapW, mapH);

        const img = mapUrl ? art?.getImage?.(mapUrl) : null;
        if (img && img.complete && (img.naturalWidth || img.width) > 0) {
          const sx = (50 / 640) * img.naturalWidth;
          const sy = (50 / 400) * img.naturalHeight;
          const sw = (540 / 640) * img.naturalWidth;
          const sh = (270 / 400) * img.naturalHeight;
          ctx2d.imageSmoothingEnabled = true;
          ctx2d.drawImage(img, sx, sy, sw, sh, 0, 0, mapW, mapH);
        }

        if (m) {
          const cellW = mapW / 90;
          const cellH = mapH / 45;
          ctx2d.fillStyle = "rgba(8, 18, 34, 0.78)";
          for (let row = 0; row < 45; row++) {
            for (let col = 0; col < 90; col++) {
              const wcol = (col - 30 + 90) % 90;
              if (!isWorldCellExplored(m, wcol, row)) {
                ctx2d.fillRect(col * cellW, row * cellH, cellW + 0.5, cellH + 0.5);
              }
            }
          }
        }

        const visibleSet = new Set(visibleList.map(e => e.index));
        for (const e of entries) {
          const [px, py] = toMapPx(e.wx, e.wy);
          const inFilter = visibleSet.has(e.index);
          const sz = inFilter ? 4.5 : 2.5;
          if (inFilter) {
            ctx2d.fillStyle = "rgba(12, 24, 42, 0.72)";
            ctx2d.fillRect(px - sz / 2 - 0.8, py - sz / 2 - 0.8, sz + 1.6, sz + 1.6);
          }
          ctx2d.fillStyle = e.supply
            ? (inFilter ? "#38bdf8" : "rgba(14, 116, 144, 0.40)")
            : (inFilter ? "#f59e0b" : "rgba(138, 74, 8, 0.36)");
          ctx2d.fillRect(px - sz / 2, py - sz / 2, sz, sz);
        }

        const [hx, hy] = toMapPx(fx, fy);
        if (activeEntry) {
          const [tx, ty] = toMapPx(activeEntry.wx, activeEntry.wy);
          ctx2d.save();
          ctx2d.setLineDash([5, 4]);
          traceWrappedRoute(ctx2d, hx, hy, tx, ty);
          ctx2d.strokeStyle = "rgba(12, 24, 42, 0.78)";
          ctx2d.lineWidth = 3.4;
          ctx2d.stroke();
          ctx2d.strokeStyle = "#ffe484";
          ctx2d.lineWidth = 1.6;
          ctx2d.stroke();
          ctx2d.restore();

          ctx2d.strokeStyle = "#0f1f36";
          ctx2d.lineWidth = 3.2;
          ctx2d.beginPath();
          ctx2d.arc(tx, ty, 7.5, 0, Math.PI * 2);
          ctx2d.stroke();
          ctx2d.strokeStyle = "#ffffff";
          ctx2d.lineWidth = 1.5;
          ctx2d.beginPath();
          ctx2d.arc(tx, ty, 7.5, 0, Math.PI * 2);
          ctx2d.stroke();
          ctx2d.fillStyle = "#ffb703";
          ctx2d.beginPath();
          ctx2d.arc(tx, ty, 4, 0, Math.PI * 2);
          ctx2d.fill();
        }

        ctx2d.fillStyle = "#e03131";
        ctx2d.beginPath();
        ctx2d.arc(hx, hy, 5, 0, Math.PI * 2);
        ctx2d.fill();
        ctx2d.strokeStyle = "#0f1f36";
        ctx2d.lineWidth = 2.6;
        ctx2d.stroke();
        ctx2d.strokeStyle = "#ffffff";
        ctx2d.lineWidth = 1.4;
        ctx2d.stroke();
      };

      const img = mapUrl ? art?.getImage?.(mapUrl) : null;
      if (img && (!img.complete || !(img.naturalWidth || img.width))) {
        void art?.loadImage?.(mapUrl)?.then(() => paint()).catch(() => {});
      }
      paint();
    };

    const findNearestPortOnMap = (mx: number, my: number): DelegatePortEntry | null => {
      let best: DelegatePortEntry | null = null;
      let bestDist = 14;
      for (const e of entries) {
        const [px, py] = toMapPx(e.wx, e.wy);
        const d = Math.hypot(px - mx, py - my);
        if (d < bestDist) {
          bestDist = d;
          best = e;
        }
      }
      return best;
    };

    cv.addEventListener("mousemove", e => {
      const r = cv.getBoundingClientRect();
      const mx = ((e.clientX - r.left) / (r.width || 1)) * mapW;
      const my = ((e.clientY - r.top) / (r.height || 1)) * mapH;
      const hit = findNearestPortOnMap(mx, my);
      cv.style.cursor = hit ? "pointer" : "default";
      if (hit) {
        mapTip.textContent = `${hit.name} · ${hit.bearingArrow}${Math.round(hit.dist)}`;
        mapTip.style.display = "block";
        mapTip.style.left = `${Math.min(72, Math.max(2, (mx / mapW) * 100))}%`;
        mapTip.style.top = `${Math.max(4, (my / mapH) * 100 - 12)}%`;
      } else {
        mapTip.style.display = "none";
      }
    });
    cv.addEventListener("mouseleave", () => {
      mapTip.style.display = "none";
    });
    cv.addEventListener("click", e => {
      const r = cv.getBoundingClientRect();
      const mx = ((e.clientX - r.left) / (r.width || 1)) * mapW;
      const my = ((e.clientY - r.top) / (r.height || 1)) * mapH;
      const hit = findNearestPortOnMap(mx, my);
      if (!hit) return;
      selectedIndex = hit.index;
      // 若点击地图上的港点被当前筛选条件隐藏，则切回「全部」确保列表同步定位
      const visibleNow = getFiltered();
      if (!visibleNow.some(v => v.index === hit.index)) {
        resetCriteria(true);
      }
      renderFiltered(true);
    });

    const scrollMem = createScrollMemory(listCol);
    let currentFiltered: DelegatePortEntry[] = [];

    const renderDetailOnly = (activeEntry: DelegatePortEntry | null) => {
      detailBody.innerHTML = "";
      if (!activeEntry) {
        detailBody.append(makeEl("div", "uw2-empty", "请选择目标港口"));
        goBtn.disabled = true;
        goBtn.textContent = "委任起航";
        drawCourseMap(currentFiltered, null);
        return;
      }

      const head = makeEl("div", "uw2-delegate-info-head");
      const titleWrap = makeEl("div", "uw2-delegate-info-title-wrap");
      titleWrap.append(
        makeEl("span", "uw2-delegate-info-name", activeEntry.name),
        makeEl(
          "span",
          "uw2-delegate-info-sub",
          activeEntry.supply ? "补给港" : `${activeEntry.regionLabel} · ${activeEntry.nationLabel}`,
        ),
      );
      if (activeEntry.ally) titleWrap.append(makeEl("span", "uw2-delegate-tag is-gold", "同盟"));
      if (activeEntry.isCurrentTarget) titleWrap.append(makeEl("span", "uw2-delegate-tag", "当前目标"));
      head.append(
        titleWrap,
        makeEl(
          "span",
          "uw2-delegate-info-route",
          `${activeEntry.bearingArrow} ${activeEntry.bearingLabel} · ${Math.round(activeEntry.dist)} 格`,
        ),
      );

      const kvGrid = makeEl("div", "uw2-delegate-kv-grid");
      const pairs: Array<{ label: string; val: string; gold?: boolean }> = [
        { label: "经纬", val: activeEntry.latLon },
      ];
      if (activeEntry.supply) {
        pairs.push({ label: "补给", val: "淡水 · 修理" });
      } else {
        pairs.push(
          { label: "商 / 工", val: `${activeEntry.commerce} / ${activeEntry.industry}` },
          { label: "物价", val: `${activeEntry.avgPrice}%` },
        );
        if (activeEntry.specialtyName) {
          pairs.push({ label: "特产", val: activeEntry.specialtyName, gold: true });
        }
      }
      for (const item of pairs) {
        const row = makeEl("div", "uw2-kv-row");
        row.append(
          makeEl("span", "uw2-kv-label", item.label),
          makeEl("span", `uw2-kv-val${item.gold ? " is-gold" : ""}`, item.val),
        );
        kvGrid.append(row);
      }

      detailBody.append(head, kvGrid);
      goBtn.disabled = false;
      goBtn.textContent = `委任前往 · ${activeEntry.name}`;
      drawCourseMap(currentFiltered, activeEntry);
    };

    const renderFiltered = (scrollSelectedIntoView = false) => {
      currentFiltered = getFiltered();
      if (!currentFiltered.some(e => e.index === selectedIndex)) {
        selectedIndex = currentFiltered[0]?.index ?? -1;
      }
      leftCount.textContent = `${currentFiltered.length} / ${entries.length}`;

      let selectedRowEl: HTMLButtonElement | null = null;

      scrollMem.run("delegate-list", () => {
        listCol.innerHTML = "";
        if (!currentFiltered.length) {
          const emptyWrap = makeEl("div", "uw2-empty uw2-delegate-empty");
          emptyWrap.append(makeEl("div", "", entries.length ? "没有符合条件的港口" : "尚未发现任何港口"));
          if (entries.length && (query.trim() || filterKey !== "all")) {
            const resetFilterBtn = document.createElement("button");
            resetFilterBtn.type = "button";
            resetFilterBtn.className = "uw2-btn uw2-btn-sm";
            resetFilterBtn.textContent = "重置筛选";
            resetFilterBtn.addEventListener("click", () => {
              resetCriteria(true);
              renderFiltered();
            });
            emptyWrap.append(resetFilterBtn);
          }
          listCol.append(emptyWrap);
          return;
        }

        for (const e of currentFiltered) {
          const isSel = e.index === selectedIndex;
          const row = document.createElement("button");
          row.type = "button";
          row.className = `uw2-row-card uw2-delegate-row ${isSel ? "selected" : ""}`;
          if (isSel) selectedRowEl = row;

          const main = makeEl("div", "uw2-delegate-row-main");
          main.append(makeEl("span", "uw2-delegate-row-name", e.name));
          const metaText = e.supply ? "补给港" : `${e.regionLabel} · ${e.nationLabel}`;
          main.append(makeEl("span", `uw2-delegate-row-meta${e.supply ? " is-supply" : ""}`, metaText));
          if (e.isCurrentTarget) {
            main.append(makeEl("span", "uw2-delegate-tag", "目标"));
          }

          const distBox = makeEl("div", "uw2-delegate-row-dist");
          distBox.append(
            makeEl("span", "uw2-delegate-row-dir", `${e.bearingArrow} ${e.bearingLabel}`),
            makeEl("span", "uw2-delegate-row-num", String(Math.round(e.dist))),
          );

          row.append(main, distBox);
          row.addEventListener("click", () => {
            selectedIndex = e.index;
            for (const ch of listCol.children) ch.classList?.toggle?.("selected", ch === row);
            renderDetailOnly(e);
          });
          row.addEventListener("dblclick", () => done(e.index));
          listCol.append(row);
        }
      });

      const activeEntry = currentFiltered.find(e => e.index === selectedIndex) ?? null;
      renderDetailOnly(activeEntry);

      if (scrollSelectedIntoView && selectedRowEl && typeof (selectedRowEl as any).scrollIntoView === "function") {
        const elToReveal = selectedRowEl;
        (elToReveal as any).scrollIntoView({ block: "nearest", inline: "nearest" });
        if (typeof requestAnimationFrame === "function") {
          requestAnimationFrame(() => (elToReveal as any).scrollIntoView?.({ block: "nearest", inline: "nearest" }));
        }
      }
    };

    searchInp.addEventListener("input", () => {
      query = searchInp.value;
      clearSearchBtn.style.display = query.length > 0 ? "inline-flex" : "none";
      renderFiltered();
    });

    onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
      const tgt = e.target as HTMLElement | null;
      const inTextInput = tgt && (tgt.tagName === "INPUT" || tgt.tagName === "TEXTAREA" || tgt.tagName === "SELECT" || tgt.isContentEditable);
      const isUp = e.key === "ArrowUp" || (!inTextInput && (e.code === "KeyW" || e.key === "w" || e.key === "W"));
      const isDown = e.key === "ArrowDown" || (!inTextInput && (e.code === "KeyS" || e.key === "s" || e.key === "S"));
      if (isUp || isDown) {
        if (!currentFiltered.length) return;
        e.preventDefault();
        e.stopPropagation();
        const curPos = currentFiltered.findIndex(x => x.index === selectedIndex);
        const step = isDown ? 1 : -1;
        const nextPos = curPos < 0 ? 0 : (curPos + step + currentFiltered.length) % currentFiltered.length;
        selectedIndex = currentFiltered[nextPos].index;
        renderFiltered(true);
        if (!inTextInput) {
          listCol.querySelectorAll<HTMLButtonElement>(".uw2-delegate-row")[nextPos]?.focus({ preventScroll: true });
        }
      } else if (e.key === "Enter") {
        const isSafeConfirmFocus = !tgt || tgt === searchInp || tgt.classList?.contains("uw2-delegate-row") || (typeof tgt.closest === "function" ? !tgt.closest("button") : true);
        if (isSafeConfirmFocus && selectedIndex >= 0) {
          e.preventDefault();
          e.stopPropagation();
          done(selectedIndex);
        }
      }
    };
    window.addEventListener("keydown", onKey, true);

    renderFiltered(true);
    if (typeof window !== "undefined" && window.matchMedia?.("(pointer: fine)")?.matches) {
      searchInp.focus();
    }
  });
}
