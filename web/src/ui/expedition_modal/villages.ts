// ui/expedition_modal/villages.ts — 发现物 / 村落页
import { DiscoveryFlag, PortRegion } from "../../model/flags.ts";
import { WorldConst, heroFleet } from "../../model/world_helpers.ts";
import { state, type VillageFilter, decText, formatLatLon, getColonyEntry, DISC_KIND_NAMES, syncGameVisuals } from "./shared.ts";
import { makeChipRow, renderContents } from "./window.ts";
import { drawWorldPins } from "./ports.ts";
import { SEA_WORLD_W } from "../../data/sea_map.ts";

export function renderVillagesTab(root: HTMLElement, ctx: any): void {
  const m = ctx.state.model;
  const fl = heroFleet(m);
  const fx = fl.x, fy = fl.y;
  const scene = ctx.clock?.portScene;

  let unfoundActive = 0, seaFound = 0, knownUnrep = 0, supplyUnfound = 0;
  for (let i = 0; i < WorldConst.MAP_DISCOVERIES; i++) {
    const f = m.discovery(i).flags;
    if (!(f & (DiscoveryFlag.SEEN_AT_SEA | DiscoveryFlag.FOUND))) unfoundActive++;
    else if ((f & DiscoveryFlag.SEEN_AT_SEA) && !(f & DiscoveryFlag.KNOWN) && !(f & DiscoveryFlag.FOUND)) seaFound++;
    if ((f & DiscoveryFlag.KNOWN) && !(f & DiscoveryFlag.FOUND)) knownUnrep++;
  }
  for (let i = WorldConst.NORMAL_PORTS; i < WorldConst.TOTAL_PORTS; i++) {
    if (!(m.port(i).region & (PortRegion.DISCOVERED | PortRegion.HIDDEN))) supplyUnfound++;
  }

  const ctrl = document.createElement("div");
  ctrl.className = "uw2-exp-ctrl";
  const search = document.createElement("input");
  search.type = "text";
  search.className = "uw2-input";
  search.dataset.uw2Field = "villageSearch";
  search.placeholder = "搜索村落、发现物名称、坐标或编号";
  search.value = state.villageSearch;

  const chips = makeChipRow<VillageFilter>(
    [
      ["unfound_active", `本局未发现 (${unfoundActive})`],
      ["sea_found", `已发现待登岸 (${seaFound})`],
      ["known_unrep", `已调查未上报 (${knownUnrep})`],
      ["supply_unfound", `未发现补给港 (${supplyUnfound})`],
      ["all_disc", `全部地点 (${WorldConst.MAP_DISCOVERIES})`],
    ],
    state.villageFilter,
    v => { state.villageFilter = v; state.selectedVillageIdx = null; renderContents(); },
  );
  ctrl.append(search, chips);

  const split = document.createElement("div");
  split.className = "uw2-split";

  const renderVillageSplit = () => {
    split.innerHTML = "";
    const q = state.villageSearch.trim().toLowerCase();
    const entries: Array<{
      key: number; isSupply: boolean; id: number; name: string; cat: string;
      imp: number; flags: number; x: number; y: number; latlon: string; dist: number; desc: string;
      statusText: string; statusCls: string;
    }> = [];

    if (state.villageFilter === "supply_unfound") {
      for (let i = WorldConst.NORMAL_PORTS; i < WorldConst.TOTAL_PORTS; i++) {
        const pv = m.port(i);
        if (pv.region & (PortRegion.DISCOVERED | PortRegion.HIDDEN)) continue;
        const name = decText(ctx, pv.name);
        if (q && !name.toLowerCase().includes(q) && !String(i).includes(q)) continue;
        const wx = pv.x, wy = pv.y;
        const dx = Math.min(Math.abs(wx - fx), SEA_WORLD_W - Math.abs(wx - fx));
        const dist = Math.round(Math.hypot(dx, wy - fy));
        entries.push({
          key: 1000 + i, isSupply: true, id: i, name, cat: "补给港/聚落", imp: 0, flags: pv.region,
          x: wx, y: wy, latlon: formatLatLon(wx, wy).full, dist, desc: `未发现的补给港 #${i}`,
          statusText: "未发现", statusCls: "muted",
        });
      }
    } else {
      for (let i = 0; i < WorldConst.MAP_DISCOVERIES; i++) {
        const d = m.discovery(i);
        const f = d.flags;
        const isSeaFoundOnly = (f & DiscoveryFlag.SEEN_AT_SEA) !== 0 && !(f & DiscoveryFlag.KNOWN) && !(f & DiscoveryFlag.FOUND);
        const isKnownUnrep = (f & DiscoveryFlag.KNOWN) !== 0 && !(f & DiscoveryFlag.FOUND);
        const isUnfoundActive = !(f & (DiscoveryFlag.SEEN_AT_SEA | DiscoveryFlag.FOUND));
        if (state.villageFilter === "unfound_active" && !isUnfoundActive) continue;
        if (state.villageFilter === "sea_found" && !isSeaFoundOnly) continue;
        if (state.villageFilter === "known_unrep" && !isKnownUnrep) continue;

        const { name, desc } = getColonyEntry(ctx, i);
        if (q && !name.toLowerCase().includes(q) && !desc.toLowerCase().includes(q) && !String(i).includes(q)) continue;
        const wx = d.x, wy = d.y;
        const dx = Math.min(Math.abs(wx - fx), SEA_WORLD_W - Math.abs(wx - fx));
        const dist = Math.round(Math.hypot(dx, wy - fy));
        let statusText = "未发现";
        let statusCls = "muted";
        if (f & DiscoveryFlag.FOUND) { statusText = "已结案/未启用"; statusCls = "dim"; }
        else if (f & DiscoveryFlag.KNOWN) { statusText = "已调查"; statusCls = "ok"; }
        else if (f & DiscoveryFlag.SEEN_AT_SEA) { statusText = "已发现村落"; statusCls = "warn"; }

        entries.push({
          key: i, isSupply: false, id: i, name, cat: DISC_KIND_NAMES[f & DiscoveryFlag.KIND_MASK] ?? "未知",
          imp: d.importance, flags: f, x: wx, y: wy, latlon: formatLatLon(wx, wy).full, dist, desc,
          statusText, statusCls,
        });
      }
    }
    entries.sort((a, b) => a.dist - b.dist);

    const left = document.createElement("div");
    left.className = "uw2-list-col uw2-exp-list";
    for (const e of entries) {
      const card = document.createElement("div");
      card.className = `uw2-exp-row ${state.selectedVillageIdx === e.key ? "current" : ""}`;
      card.style.cursor = "pointer";
      card.addEventListener("click", () => { state.selectedVillageIdx = e.key; renderVillageSplit(); });
      const info = document.createElement("div");
      info.className = "uw2-exp-row-main";
      info.innerHTML = `<div class="uw2-exp-row-title">#${e.id} ${e.name} <span class="uw2-badge">${e.cat}</span> <span class="uw2-badge ${e.statusCls}">${e.statusText}</span></div>`
        + `<div class="uw2-slot-sub">${e.latlon} · (${e.x}, ${e.y}) · 距当前 ${e.dist} 格</div>`;

      const acts = document.createElement("div");
      acts.className = "uw2-group";
      const goBtn = document.createElement("button");
      goBtn.type = "button";
      goBtn.className = "uw2-btn uw2-btn-primary";
      goBtn.textContent = "传至附近";
      goBtn.disabled = !scene;
      goBtn.addEventListener("click", ev => {
        ev.stopPropagation();
        if (!scene) return;
        state.selectedVillageIdx = e.key;
        const pos = scene.teleportToSeaNear(e.x, e.y);
        syncGameVisuals(ctx, pos ? `已传送至 ${e.name} 附近海域 (${e.latlon})` : "附近没有可通行的水域，已保留原位置");
        renderContents();
      });
      const toggleBtn = document.createElement("button");
      toggleBtn.type = "button";
      toggleBtn.className = "uw2-btn";
      if (e.isSupply) {
        toggleBtn.textContent = "标记已发现";
        toggleBtn.addEventListener("click", ev => {
          ev.stopPropagation();
          m.port(e.id).region |= (PortRegion.DISCOVERED | PortRegion.VISITED);
          syncGameVisuals(ctx, `已将补给港 ${e.name} 设为已发现`);
          renderContents();
        });
      } else {
        const isFound = (e.flags & (DiscoveryFlag.SEEN_AT_SEA | DiscoveryFlag.FOUND)) !== 0;
        toggleBtn.textContent = isFound ? "重置未发现" : "设为已发现";
        toggleBtn.addEventListener("click", ev => {
          ev.stopPropagation();
          const dv = m.discovery(e.id);
          if (isFound) dv.flags = dv.flags & DiscoveryFlag.KIND_MASK;
          else dv.flags |= DiscoveryFlag.SEEN_AT_SEA | DiscoveryFlag.KNOWN;
          syncGameVisuals(ctx, `已更新 ${e.name} 状态`);
          renderContents();
        });
      }
      acts.append(goBtn, toggleBtn);
      card.append(info, acts);
      left.appendChild(card);
    }
    if (!entries.length) {
      const empty = document.createElement("div");
      empty.className = "uw2-tut-empty";
      empty.textContent = "当前筛选下无未发现村落或地点";
      left.appendChild(empty);
    }

    const right = document.createElement("div");
    right.className = "uw2-pane";
    const mapCard = document.createElement("div");
    mapCard.className = "uw2-action-box";
    const mapCanvas = document.createElement("canvas");
    mapCanvas.width = 360;
    mapCanvas.height = 180;
    mapCanvas.style.cssText = "width:100%;height:auto;border-radius:6px;border:1px solid var(--uw2-gold);display:block;";
    drawWorldPins(
      mapCanvas,
      ctx,
      entries.map(e => ({ x: e.x, y: e.y, key: e.key, color: e.isSupply ? "#48c2ff" : "#ffd24d" })),
      state.selectedVillageIdx,
    );
    const mapNote = document.createElement("div");
    mapNote.className = "uw2-slot-sub";
    mapNote.textContent = "红圈：当前舰队 · 金点：筛选村落/地点 · 白框：当前选中目标";
    mapCard.append(mapCanvas, mapNote);

    const detailCard = document.createElement("div");
    detailCard.className = "uw2-action-box";
    const sel = entries.find(e => e.key === state.selectedVillageIdx) ?? entries[0];
    if (sel) {
      detailCard.innerHTML = `<div class="uw2-pane-title">#${sel.id} ${sel.name}</div>`
        + `<div class="uw2-slot-sub">类型：${sel.cat} · 重要度：${sel.imp} · ${sel.latlon} (${sel.x}, ${sel.y})</div>`
        + `<div style="font-size:13px;line-height:1.6;color:var(--uw2-ink);margin-top:6px;">${sel.desc || "暂无描述说明"}</div>`;
    } else {
      detailCard.textContent = "点击左侧列表条目查看坐标详情";
    }

    right.append(mapCard, detailCard);
    split.append(left, right);
  };
  let villageIme = false;
  search.addEventListener("compositionstart", () => { villageIme = true; });
  search.addEventListener("compositionend", () => { villageIme = false; state.villageSearch = search.value; renderVillageSplit(); });
  search.addEventListener("input", () => { state.villageSearch = search.value; if (!villageIme) renderVillageSplit(); });
  renderVillageSplit();

  root.append(ctrl, split);
}
