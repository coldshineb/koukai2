// ui/expedition_modal/navigators.ts — 航海士页与舰船辅助计算
import { CANNON_WEIGHTS } from "../../data/port_rules.ts";
import { figureheadItems, nameItems } from "../../data/name_items.ts";
import { GameConst, SkillFlag, PersonFace, PersonFleet, ShipSlotFlag } from "../../model/flags.ts";
import { WorldConst, heroOrDockSlot, personPortrait } from "../../model/world_helpers.ts";
import { calcCargoUsed, calcShipLoadTotal } from "../../domain/fleet.ts";
import { getPersonPortraitSrc } from "../modal_base/stack.ts";
import { state, type NavFilter, decText, ROLE_NAMES, setPersonInParty, syncGameVisuals, COUNTRY_NAMES, makeNumEditor, STAT_LABELS, SKILL_ITEMS } from "./shared.ts";
import { makeChipRow, renderContents } from "./window.ts";

export function renderNavigatorsTab(root: HTMLElement, ctx: any): void {
  const m = ctx.state.model;
  const g = m.globals;

  const partySet = new Set<number>([g.hero]);
  for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
    const pid = m.partyCrew(i);
    if (pid !== null) partySet.add(pid);
  }
  const admiralSet = new Set<number>();
  for (let f = 0; f < WorldConst.TOTAL_FLEETS; f++) {
    const fl = m.fleet(f);
    if (fl.admiral !== null && fl.admiral < WorldConst.TOTAL_PERSONS) admiralSet.add(fl.admiral);
  }

  const ctrl = document.createElement("div");
  ctrl.className = "uw2-exp-ctrl";
  const search = document.createElement("input");
  search.type = "text";
  search.className = "uw2-input";
  search.dataset.uw2Field = "navSearch";
  search.placeholder = "搜索航海家姓名或编号 (0–119)";
  search.value = state.navSearch;

  const chips = makeChipRow<NavFilter>(
    [
      ["party", `我方在队 (${partySet.size})`],
      ["free", "港内在野航海士"],
      ["admirals", "各国提督"],
      ["all", "全部人物 (120)"],
    ],
    state.navFilter,
    v => { state.navFilter = v; renderContents(); },
  );
  ctrl.append(search, chips);

  const split = document.createElement("div");
  split.className = "uw2-split narrow-left";
  const renderNavSplit = () => {
    split.innerHTML = "";
    const q = state.navSearch.trim().toLowerCase();
    const listIds: number[] = [];
    for (let pid = 0; pid < WorldConst.TOTAL_PERSONS; pid++) {
      const pv = m.person(pid);
      const inParty = partySet.has(pid);
      const stay = pv.stayPort;
      if (state.navFilter === "party" && !inParty) continue;
      if (state.navFilter === "free" && (inParty || stay === null || stay >= WorldConst.NORMAL_PORTS ||
        pv.fleet !== PersonFleet.NONE || !(pv.face & PersonFace.ACTIVE) || pv.role !== 0)) continue;
      if (state.navFilter === "admirals" && !admiralSet.has(pid)) continue;
      const gn = decText(ctx, pv.givenName);
      const fn = decText(ctx, pv.familyName);
      const full = fn ? `${gn}·${fn}` : gn;
      if (q && !full.toLowerCase().includes(q) && !String(pid).includes(q)) continue;
      listIds.push(pid);
    }
    if (!listIds.includes(state.selectedPersonId) && listIds.length) {
      state.selectedPersonId = listIds[0];
    }

    const left = document.createElement("div");
    left.className = "uw2-list-col uw2-exp-list";
  for (const pid of listIds) {
    const pv = m.person(pid);
    const gn = decText(ctx, pv.givenName);
    const fn = decText(ctx, pv.familyName);
    const rawName = fn ? `${gn}·${fn}` : gn;
    const emptyLabel = rawName ? "" : m.isGaiden ? (pv.portrait === 0 ? "未启用事件槽" : "未命名事件槽") : "未命名";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `uw2-row-card ${pid === state.selectedPersonId ? "selected" : ""}`;
    const stayStr = partySet.has(pid)
      ? "在队"
      : pv.stayPort !== null && pv.stayPort < WorldConst.NORMAL_PORTS
        ? decText(ctx, m.port(pv.stayPort).name)
        : pv.fleet < WorldConst.TOTAL_FLEETS ? `舰队#${pv.fleet}` : "未在港";
    btn.innerHTML = `<span style="font-weight:700;">#${pid} ${rawName || `(${emptyLabel})`}</span>`
      + `<span class="uw2-slot-sub">${ROLE_NAMES[pv.role] ?? "人物"} · ${stayStr} · 航${pv.navLevel}/战${pv.battleLevel}</span>`;
    btn.addEventListener("click", () => { state.selectedPersonId = pid; renderContents(); });
    left.appendChild(btn);
  }

  const right = document.createElement("div");
  right.className = "uw2-pane";
  const pid = state.selectedPersonId;
  if (listIds.includes(pid)) {
    const pv = m.person(pid);
    const gn = decText(ctx, pv.givenName);
    const fn = decText(ctx, pv.familyName);
    const rawName = fn ? `${gn}·${fn}` : gn;
    const emptyLabel = rawName ? "" : m.isGaiden ? (pv.portrait === 0 ? "未启用事件槽" : "未命名事件槽") : "未命名";
    const inParty = partySet.has(pid);

    const headBox = document.createElement("div");
    headBox.className = "uw2-action-box";
    headBox.style.cssText = "flex-direction:row;align-items:center;gap:12px;";
    const emptyBox = document.createElement("div");
    emptyBox.className = "uw2-portrait-img";
    emptyBox.style.cssText = "width:64px;height:80px;display:flex;align-items:center;justify-content:center;padding:4px;font-size:11px;line-height:1.25;text-align:center;color:var(--uw2-muted,#8da2bd);box-sizing:border-box;";
    emptyBox.textContent = emptyLabel || "暂无头像";
    const img = document.createElement("img");
    img.className = "uw2-portrait-img";
    img.alt = "";
    img.style.cssText = "width:64px;height:80px;display:none;";
    void getPersonPortraitSrc(ctx.art, personPortrait(pv), { isGaiden: m.isGaiden, personId: pid }).then(src => {
      if (!src) return;
      img.src = src;
      img.style.display = "";
      emptyBox.style.display = "none";
    });
    const hInfo = document.createElement("div");
    hInfo.style.cssText = "flex:1;min-width:0;display:flex;flex-direction:column;gap:6px;";
    const title = document.createElement("div");
    title.className = "uw2-pane-title";
    title.textContent = rawName ? `#${pid} ${rawName}` : `#${pid} (${emptyLabel})`;
    const btnRow = document.createElement("div");
    btnRow.className = "uw2-group";
    if (pid !== g.hero) {
      const partyBtn = document.createElement("button");
      partyBtn.type = "button";
      partyBtn.className = `uw2-btn ${inParty ? "" : "uw2-btn-primary"}`;
      partyBtn.textContent = inParty ? "移出我方队伍" : "召入我方队伍";
      partyBtn.addEventListener("click", () => {
        const ok = setPersonInParty(m, pid, !inParty);
        syncGameVisuals(ctx, ok ? `已将 ${gn || `#${pid}`} ${inParty ? "移出" : "召入"}我方队伍`
          : inParty ? "请先为这艘船更换船长" : "队伍人数已满");
        renderContents();
      });
      btnRow.appendChild(partyBtn);
    }
    const maxBtn = document.createElement("button");
    maxBtn.type = "button";
    maxBtn.className = "uw2-btn";
    maxBtn.textContent = "全属性 100 · 全技能";
    maxBtn.addEventListener("click", () => {
      for (let i = 0; i < 8; i++) pv.setStats(i, 100);
      pv.skills |= SkillFlag.ALL;
      pv.loyalty = 100;
      syncGameVisuals(ctx, `已强化航海家 ${gn || `#${pid}`}`);
      renderContents();
    });
    btnRow.appendChild(maxBtn);
    hInfo.append(title, btnRow);
    headBox.append(emptyBox, img, hInfo);

    const metaBox = document.createElement("div");
    metaBox.className = "uw2-action-box";
    const metaFields = document.createElement("div");
    metaFields.className = "uw2-exp-fields";

    // 国籍与职务
    const natField = document.createElement("div");
    natField.className = "uw2-exp-field";
    const natLbl = document.createElement("label"); natLbl.textContent = "国籍";
    const natSel = document.createElement("select"); natSel.className = "uw2-input";
    for (let i = 0; i < 7; i++) {
      const o = document.createElement("option");
      o.value = String(i);
      o.textContent = COUNTRY_NAMES[i];
      if ((pv.face & PersonFace.NATION_MASK) === i) o.selected = true;
      natSel.appendChild(o);
    }
    natSel.addEventListener("change", () => {
      pv.face = (pv.face & ~PersonFace.NATION_MASK) | (Number(natSel.value) & PersonFace.NATION_MASK);
      syncGameVisuals(ctx);
    });
    natField.append(natLbl, natSel);

    const roleField = document.createElement("div");
    roleField.className = "uw2-exp-field";
    const roleLbl = document.createElement("label"); roleLbl.textContent = "职务";
    const roleSel = document.createElement("select"); roleSel.className = "uw2-input";
    ROLE_NAMES.forEach((rn, idx) => {
      const o = document.createElement("option");
      o.value = String(idx);
      o.textContent = rn;
      if (pv.role === idx) o.selected = true;
      roleSel.appendChild(o);
    });
    roleSel.addEventListener("change", () => {
      pv.role = Number(roleSel.value);
      syncGameVisuals(ctx);
    });
    roleField.append(roleLbl, roleSel);

    metaFields.append(
      natField,
      roleField,
      makeNumEditor("年龄", pv.age, 12, 99, v => { pv.age = v; }),
      makeNumEditor("忠诚度", pv.loyalty, 0, 100, v => { pv.loyalty = v; }),
      makeNumEditor("航海等级", pv.navLevel, 1, 100, v => { pv.navLevel = v; }),
      makeNumEditor("战斗等级", pv.battleLevel, 1, 100, v => { pv.battleLevel = v; }),
      makeNumEditor("航海经验", pv.navExp, 0, 65000, v => { pv.navExp = v; }),
      makeNumEditor("战斗经验", pv.battleExp, 0, 65000, v => { pv.battleExp = v; }),
      makeNumEditor("停留港ID (255海上)", pv.stayPort ?? 255, 0, 255, v => { pv.stayPort = v === 255 ? null : v; }),
      makeNumEditor("所属舰队ID", pv.fleet, 0, 255, v => { pv.fleet = v; }),
    );
    metaBox.appendChild(metaFields);

    const statBox = document.createElement("div");
    statBox.className = "uw2-action-box";
    const statFields = document.createElement("div");
    statFields.className = "uw2-exp-fields";
    for (let i = 0; i < 8; i++) {
      statFields.appendChild(makeNumEditor(STAT_LABELS[i], pv.getStats(i), 1, 100, v => { pv.setStats(i, v); syncGameVisuals(ctx); }));
    }
    const skillsRow = document.createElement("div");
    skillsRow.className = "uw2-chip-row";
    for (const [bit, label] of SKILL_ITEMS) {
      const lbl = document.createElement("label");
      lbl.className = "uw2-exp-check";
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = (pv.skills & bit) !== 0;
      cb.addEventListener("change", () => {
        if (cb.checked) pv.skills |= bit;
        else pv.skills &= ~bit;
        syncGameVisuals(ctx);
      });
      lbl.append(cb, document.createTextNode(label));
      skillsRow.appendChild(lbl);
    }
    statBox.append(statFields, skillsRow);
    right.append(headBox, metaBox, statBox);
  }

  split.append(left, right);
  };
  let navIme = false;
  search.addEventListener("compositionstart", () => { navIme = true; });
  search.addEventListener("compositionend", () => { navIme = false; state.navSearch = search.value; renderNavSplit(); });
  search.addEventListener("input", () => { state.navSearch = search.value; if (!navIme) renderNavSplit(); });
  renderNavSplit();
  root.append(ctrl, split);
}

export function getShipHelperNames(ctx: any): {
  cannons: string[];
  figureheads: string[];
  goods: string[];
  gunWeight: number[];
} {
  const cannonsRaw = nameItems(ctx, "cannons");
  const figRaw = figureheadItems(ctx);
  const goodsRaw = nameItems(ctx, "goods");
  const gunWeight = [...CANNON_WEIGHTS];
  const cannons = Array.from({ length: 8 }, (_, i) =>
    (cannonsRaw[i] ? cannonsRaw[i] : "") || (i === 0 ? "无武装" : `火炮 #${i}`),
  );
  const figureheads = Array.from({ length: 11 }, (_, i) =>
    i === 0
      ? "无船首像"
      : (figRaw[i] ? figRaw[i] : "") || `船首像 #${i}`,
  );
  const goods = Array.from({ length: 46 }, (_, i) =>
    (goodsRaw[i] ? goodsRaw[i] : "") || `商品 #${i}`,
  );
  return { cannons, figureheads, goods, gunWeight };
}

export function computeSlotCargoUsed(m: any, slotIdx: number): number {
  const cs = m.crewSlot(slotIdx);
  const goods: number[] = [];
  const amts: number[] = [];
  for (let k = 0; k < GameConst.CARGO_SLOTS; k++) {
    goods.push(cs.getCargoGoods(k));
    amts.push(cs.getCargoAmts(k));
  }
  return calcCargoUsed(cs.water, cs.food, cs.material, cs.ammo, goods, amts);
}

export function recalcShipSlotLoad(m: any, slotIdx: number, gunWeight: number[]): void {
  const slot = heroOrDockSlot(m, slotIdx);
  const cs = m.crewSlot(slotIdx);
  const used = computeSlotCargoUsed(m, slotIdx);
  cs.loadTotal = calcShipLoadTotal(used, gunWeight[slot.flags & ShipSlotFlag.CANNON_MASK] ?? 0, slot.guns, slot.crew);
}
