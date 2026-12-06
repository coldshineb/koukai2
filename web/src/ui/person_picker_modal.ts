// ui/person_picker_modal.ts — 轻量人物选择器（人事变更 / 船长变更 / 酬金 / 测量任命共用）
import { GameConst, ShipSlotFlag, SkillFlag } from "../model/flags.ts";
import { heroShipSlot, personRawBytes } from "../model/world_helpers.ts";
import { decodeCleanCstr, toSimp } from "./text_util.ts";
import { createDomModal, createScrollMemory, getPersonPortraitSrc } from "./modal_base.ts";
import { renderPersonStatGrid } from "./info_cards.ts";
import { UI_STR } from "./strings.ts";

type SortKey =
  | "orig"
  | "total"
  | "stat0"
  | "stat1"
  | "stat2"
  | "stat3"
  | "stat4"
  | "stat5"
  | "stat6"
  | "navLv"
  | "batLv";

type SkillFilterKey = "all" | number;

interface PersonEntry {
  index: number;
  pid: number;
  fullName: string;
  shortName: string;
  age: number;
  roleLabel: string;
  shipName: string;
  isHero: boolean;
  isCaptain: boolean;
  isOfficer: boolean;
  loyalty: number;
  navLevel: number;
  battleLevel: number;
  stats: Array<{ label: string; val: number }>;
  totalStats: number;
  skillsMask: number;
  skills: Array<{ label: string; owned: boolean }>;
  shortSkills: string[];
  personBytes: Uint8Array;
}

const bHex = (s: string): Uint8Array => {
  const b = Uint8Array.from((s.match(/../g) || []).map(h => parseInt(h, 16)));
  const o = new Uint8Array(b.length + 1);
  o.set(b);
  return o;
};

function makeEl<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) {
  const el = document.createElement(tag);
  el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function decHexArr(codec: any, arr?: string[]): string[] {
  if (!arr || !codec) return [];
  return arr.map(s => toSimp(decodeCleanCstr(codec, bHex(s))));
}

const SKILL_FILTERS: Array<{ key: SkillFilterKey; label: string }> = [
  { key: "all", label: "全部" },
  { key: SkillFlag.SURVEY, label: "测量" },
  { key: SkillFlag.CARTOGRAPHY, label: "制图" },
  { key: SkillFlag.GUNNERY, label: "炮术" },
  { key: SkillFlag.ACCOUNTING, label: "会计" },
  { key: SkillFlag.NEGOTIATE, label: "交涉" },
];

const SORT_OPTIONS: Array<{ key: SortKey; label: string }> = [
  { key: "orig", label: "默认排序" },
  { key: "total", label: "综合能力" },
  { key: "stat0", label: "统御力" },
  { key: "stat1", label: "航海术" },
  { key: "stat2", label: "知识" },
  { key: "stat3", label: "直觉" },
  { key: "stat4", label: "勇气" },
  { key: "stat5", label: "剑术" },
  { key: "stat6", label: "魅力" },
  { key: "navLv", label: "航海等级" },
  { key: "batLv", label: "战斗等级" },
];

function buildPersonEntries(c: any, count: number): PersonEntry[] {
  const m = c.state?.model;
  const codec = c.codec;
  const tav = c.portAssets?.data?.tavern;
  const cmdPtr = c.portAssets?.commands?.ptr;

  const crewRoles = decHexArr(codec, tav?.crewRoles);
  const statLabels = decHexArr(codec, tav?.stats).slice(0, 7);
  const skillLabels = decHexArr(codec, cmdPtr?.skills);
  const statName = (i: number) => statLabels[i] || UI_STR.heroStats[i] || "";
  const skillName = (i: number, fb: string) => skillLabels[i] || fb;

  const entries: PersonEntry[] = [];
  if (!m) return entries;

  const heroId = m.globals.hero;
  for (let i = 0; i < count; i++) {
    const pid = (c.persons?.[i] ?? 0) & 0xff;
    const pv = m.person(pid);
    const isHero = pid === heroId;
    const given = codec ? toSimp(decodeCleanCstr(codec, pv.givenNameBytes)) : String(pid);
    const family = codec ? toSimp(decodeCleanCstr(codec, pv.familyNameBytes)) : "";
    const fullName = family ? `${given} ${family}`.trim() : given;

    let shipName = "";
    for (let s = 0; s < GameConst.FLEET_SHIPS; s++) {
      const slot = heroShipSlot(m, s);
      if ((slot.flags & ShipSlotFlag.STATE_MASK) !== ShipSlotFlag.ACTIVE) continue;
      if (m.crewSlot(s).captain === pid) {
        shipName = codec ? toSimp(decodeCleanCstr(codec, m.ship(slot.ship).nameBytes)) : `#${s + 1}`;
        break;
      }
    }

    // 职务（非提督/水手）标记
    const role = pv.role & 0xff;
    const roleLabel =
      crewRoles[role] ||
      (role === 1 ? "提督" : role === 2 ? "船长" : role === 3 ? "助手" : role === 4 ? "会计" : role === 5 ? "水手长" : "水手");

    const stats = Array.from({ length: 7 }, (_, idx) => ({
      label: statName(idx),
      val: pv.getStats(idx),
    }));
    const totalStats = stats.reduce((acc, s) => acc + s.val, 0);

    const skillsMask = pv.skills & 0x1f;
    const defaultSk = ["测量", "地图制作", "炮术", "会计", "交涉"];
    const shortSk = ["测量", "制图", "炮术", "会计", "交涉"];
    const skills = defaultSk.map((fb, idx) => ({
      label: skillName(idx, fb),
      owned: Boolean(skillsMask & (0x10 >> idx)),
    }));
    const shortSkills = shortSk.filter((_, idx) => Boolean(skillsMask & (0x10 >> idx)));

    entries.push({
      index: i,
      pid,
      fullName,
      shortName: given || fullName,
      age: pv.age,
      roleLabel,
      shipName,
      isHero,
      isCaptain: role === 2,
      isOfficer: role >= 1 && role <= 5,
      loyalty: pv.loyalty,
      navLevel: pv.navLevel,
      battleLevel: pv.battleLevel,
      stats,
      totalStats,
      skillsMask,
      skills,
      shortSkills,
      personBytes: personRawBytes(pv),
    });
  }
  return entries;
}

function statBadgeForSort(e: PersonEntry, sortKey: SortKey): string {
  switch (sortKey) {
    case "total": return `综合 ${e.totalStats}`;
    case "stat0": return `统御 ${e.stats[0]?.val ?? 0}`;
    case "stat1": return `航海 ${e.stats[1]?.val ?? 0}`;
    case "stat2": return `知识 ${e.stats[2]?.val ?? 0}`;
    case "stat3": return `直觉 ${e.stats[3]?.val ?? 0}`;
    case "stat4": return `勇气 ${e.stats[4]?.val ?? 0}`;
    case "stat5": return `剑术 ${e.stats[5]?.val ?? 0}`;
    case "stat6": return `魅力 ${e.stats[6]?.val ?? 0}`;
    case "navLv": return `航Lv.${e.navLevel}`;
    case "batLv": return `战Lv.${e.battleLevel}`;
    default: return `统${e.stats[0]?.val ?? 0} 航${e.stats[1]?.val ?? 0}`;
  }
}

export function runDomPersonPicker(
  c: any,
  count: number,
  baseTitle = UI_STR.listTitles[9] || "选择船员",
  promptText = "",
): Promise<number> {
  const art = c.art;
  const entries = buildPersonEntries(c, count);
  const isPostAssign = /助手|会计|水手长/.test(promptText);

  let freeOnly = false;
  let skillFilter: SkillFilterKey = "all";
  let sortKey: SortKey = "orig";
  let selectedIndex = entries[0]?.index ?? -1;

  const getFiltered = (): PersonEntry[] => {
    const list = entries.filter(e => {
      if (freeOnly && e.isOfficer) return false;
      if (typeof skillFilter === "number" && !(e.skillsMask & skillFilter)) return false;
      return true;
    });
    if (sortKey === "total") list.sort((a, b) => b.totalStats - a.totalStats || a.index - b.index);
    else if (sortKey === "navLv") list.sort((a, b) => b.navLevel - a.navLevel || b.stats[1].val - a.stats[1].val || a.index - b.index);
    else if (sortKey === "batLv") list.sort((a, b) => b.battleLevel - a.battleLevel || b.stats[5].val - a.stats[5].val || a.index - b.index);
    else if (sortKey.startsWith("stat")) {
      const si = Number(sortKey.slice(4));
      list.sort((a, b) => (b.stats[si]?.val ?? 0) - (a.stats[si]?.val ?? 0) || b.totalStats - a.totalStats || a.index - b.index);
    } else {
      list.sort((a, b) => a.index - b.index);
    }
    return list;
  };

  return new Promise(resolve => {
    let settled = false;
    let onKey: ((e: KeyboardEvent) => void) | null = null;
    let onDocPointerDown: ((e: Event) => void) | null = null;
    const cleanup = () => {
      if (onKey) {
        window.removeEventListener("keydown", onKey, true);
        onKey = null;
      }
      if (onDocPointerDown) {
        window.removeEventListener("pointerdown", onDocPointerDown, true);
        onDocPointerDown = null;
      }
    };
    const done = (v: number) => {
      if (settled) return;
      settled = true;
      cleanup();
      h.close();
      resolve(v);
    };

    const modalTitle = promptText && promptText !== baseTitle ? `${baseTitle} · ${promptText}` : baseTitle;
    const h = createDomModal({
      title: modalTitle,
      size: "wide",
      cancelable: true,
      closeLabel: "关闭",
      onCancel: () => done(-1),
    });
    h.modal.classList.add("uw2-pers-picker-modal");
    h.modal.dataset.noListNav = "1";

    // 单行轻量工具栏：左技能筛选 + 右「仅空闲」/ 排序下拉 / 计数
    const toolbar = makeEl("div", "uw2-pers-toolbar");
    const filterBar = makeEl("div", "uw2-pers-filter-bar");
    const skillBtns = SKILL_FILTERS.map(spec => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `uw2-cargo-chip ${skillFilter === spec.key ? "selected" : ""}`;
      b.textContent = spec.label;
      b.addEventListener("click", () => {
        skillFilter = spec.key;
        syncToolbar();
        renderFiltered(true);
      });
      filterBar.append(b);
      return { key: spec.key, el: b };
    });

    const ctrlRight = makeEl("div", "uw2-pers-ctrl-right");
    const freeBtn = document.createElement("button");
    freeBtn.type = "button";
    freeBtn.className = "uw2-cargo-chip";
    freeBtn.textContent = "仅空闲";
    freeBtn.addEventListener("click", () => {
      freeOnly = !freeOnly;
      syncToolbar();
      renderFiltered(true);
    });

    let sortOpen = false;
    const sortWrap = makeEl("div", "uw2-pers-sort-wrap");
    const sortTrigger = document.createElement("button");
    sortTrigger.type = "button";
    sortTrigger.className = "uw2-cargo-chip uw2-pers-sort-trigger";
    sortTrigger.setAttribute("aria-haspopup", "listbox");
    sortTrigger.setAttribute("aria-expanded", "false");
    sortTrigger.setAttribute("aria-label", "排序方式");
    const sortLbl = makeEl("span", "uw2-pers-sort-lbl", SORT_OPTIONS[0].label);
    const sortCaret = makeEl("span", "uw2-pers-sort-caret");
    sortCaret.innerHTML = `<svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    sortTrigger.append(sortLbl, sortCaret);

    const sortMenu = makeEl("div", "uw2-pers-sort-menu");
    sortMenu.setAttribute("role", "listbox");

    const setSortOpen = (open: boolean) => {
      sortOpen = open;
      sortWrap.classList.toggle("is-open", open);
      sortTrigger.setAttribute("aria-expanded", open ? "true" : "false");
    };
    const closeSortMenu = () => setSortOpen(false);

    const sortOptBtns = SORT_OPTIONS.map(opt => {
      const ob = document.createElement("button");
      ob.type = "button";
      ob.className = `uw2-pers-sort-opt${opt.key === sortKey ? " is-selected" : ""}`;
      ob.setAttribute("role", "option");
      ob.dataset.sortKey = opt.key;
      ob.textContent = opt.label;
      ob.addEventListener("click", () => {
        sortKey = opt.key;
        closeSortMenu();
        syncToolbar();
        renderFiltered(true);
      });
      sortMenu.append(ob);
      return { key: opt.key, label: opt.label, el: ob };
    });

    sortTrigger.addEventListener("click", e => {
      e.stopPropagation();
      setSortOpen(!sortOpen);
    });
    sortWrap.append(sortTrigger, sortMenu);

    onDocPointerDown = (e: Event) => {
      if (!sortOpen) return;
      const target = e.target as Node | null;
      if (target && typeof sortWrap.contains === "function" && sortWrap.contains(target)) return;
      closeSortMenu();
    };
    window.addEventListener("pointerdown", onDocPointerDown, true);

    const countEl = makeEl("span", "uw2-slot-sub uw2-pers-count", `${entries.length}/${entries.length}`);
    ctrlRight.append(freeBtn, sortWrap, countEl);
    toolbar.append(filterBar, ctrlRight);
    h.body.append(toolbar);

    const syncToolbar = () => {
      for (const sb of skillBtns) sb.el.classList.toggle("selected", sb.key === skillFilter);
      freeBtn.classList.toggle("selected", freeOnly);
      const curOpt = SORT_OPTIONS.find(o => o.key === sortKey) ?? SORT_OPTIONS[0];
      sortLbl.textContent = curOpt.label;
      sortTrigger.classList.toggle("selected", sortKey !== "orig");
      for (const ob of sortOptBtns) ob.el.classList.toggle("is-selected", ob.key === sortKey);
    };

    // 双栏主体：左简化人物列表 + 右紧凑头像能力预览
    const split = makeEl("div", "uw2-split narrow-left uw2-pers-picker-split");
    const listCol = makeEl("div", "uw2-list-col uw2-pers-pick-list");
    const rightPane = makeEl("div", "uw2-pane uw2-pers-picker-right");
    const detailWrap = makeEl("div", "uw2-pers-picker-detail");
    rightPane.append(detailWrap);
    split.append(listCol, rightPane);
    h.body.append(split);

    // 底部常驻弹窗脚部：取消 + 确认选择
    const footer = makeEl("div", "uw2-modal-footer uw2-pers-picker-footer");
    const cancelAct = makeEl("button", "uw2-btn", "取消");
    cancelAct.type = "button";
    cancelAct.addEventListener("click", () => done(-1));
    const okAct = makeEl("button", "uw2-btn uw2-btn-primary", "确认选择");
    okAct.type = "button";
    okAct.addEventListener("click", () => {
      if (selectedIndex >= 0) done(selectedIndex);
    });
    footer.append(cancelAct, okAct);
    h.modal.append(footer);

    const scrollMem = createScrollMemory();
    let currentFiltered: PersonEntry[] = [];
    const isBlockedEntry = (e: PersonEntry | null) => Boolean(e && isPostAssign && e.isCaptain);

    const renderDetailOnly = (active: PersonEntry | null) => {
      detailWrap.replaceChildren();
      if (!active) {
        detailWrap.append(makeEl("div", "uw2-empty", "当前筛选条件下没有人物"));
        okAct.disabled = true;
        okAct.textContent = "确认选择";
        return;
      }

      const card = makeEl("div", "uw2-action-box uw2-pers-preview-card");
      const head = makeEl("div", "uw2-pers-pick-head");
      const portraitSrc = art ? getPersonPortraitSrc(art, active.personBytes, { personId: active.pid }) : null;
      if (portraitSrc) {
        const img = makeEl("img", "uw2-portrait-img uw2-pers-pick-preview-ava");
        img.alt = active.fullName;
        void portraitSrc.then(src => {
          if (src) img.src = src;
        });
        head.append(img);
      }

      const meta = makeEl("div", "uw2-pers-pick-meta");
      meta.append(makeEl("div", "uw2-pers-pick-fullname", active.fullName));
      const tags = makeEl("div", "uw2-meta-tags");
      tags.append(makeEl("span", "uw2-pill", `${active.age} 岁`));
      tags.append(makeEl("span", "uw2-pill is-gold", active.roleLabel));
      if (active.shipName) tags.append(makeEl("span", "uw2-pill", active.shipName));
      if (!active.isHero) tags.append(makeEl("span", "uw2-pill", `忠 ${active.loyalty}`));
      tags.append(makeEl("span", "uw2-pill", `航Lv.${active.navLevel} / 战Lv.${active.battleLevel}`));
      meta.append(tags);
      head.append(meta);
      card.append(head);

      const blocked = isBlockedEntry(active);
      if (blocked) {
        card.append(
          makeEl(
            "div",
            "uw2-speech-box uw2-pers-picker-warn",
            `${active.shortName} 目前担任船长（${active.shipName || "在役舰船"}），按规则不可直接改任该职务；请先变更该船船长后再任用。`,
          ),
        );
      }

      const statWrap = makeEl("div", "uw2-pers-stat-compact");
      statWrap.append(renderPersonStatGrid(active.stats));
      card.append(statWrap);

      const skWrap = makeEl("div", "uw2-pers-pick-skills");
      const skPills = makeEl("div", "uw2-skill-pills");
      for (const sk of active.skills) {
        const pill = makeEl("span", `uw2-skill-pill${sk.owned ? " is-owned" : ""}`);
        if (sk.owned) {
          pill.innerHTML = `<svg class="uw2-skill-pill-check" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.2 8.4L6.4 11.6L12.8 4.8" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
        }
        pill.append(makeEl("span", "", sk.label));
        skPills.append(pill);
      }
      skWrap.append(skPills);
      card.append(skWrap);

      detailWrap.append(card);
      if (blocked) {
        okAct.disabled = true;
        okAct.textContent = "不可任用（现任船长）";
      } else {
        okAct.disabled = false;
        okAct.textContent = `确认选择 · ${active.shortName}`;
      }
    };

    const renderFiltered = (scrollSelectedIntoView = false): HTMLButtonElement | null => {
      currentFiltered = getFiltered();
      if (!currentFiltered.some(e => e.index === selectedIndex)) {
        selectedIndex = currentFiltered[0]?.index ?? -1;
      }
      countEl.textContent = `${currentFiltered.length}/${entries.length}`;
      let selectedRowEl: HTMLButtonElement | null = null;

      scrollMem.run("person-picker-list", () => {
        listCol.innerHTML = "";
        if (!currentFiltered.length) {
          const emptyWrap = makeEl("div", "uw2-empty");
          emptyWrap.textContent = entries.length ? "没有符合筛选条件的人物" : "当前没有可选人物";
          if (entries.length && (freeOnly || skillFilter !== "all")) {
            const resetChip = makeEl("button", "uw2-btn uw2-btn-sm", "重置筛选");
            resetChip.type = "button";
            resetChip.addEventListener("click", () => {
              freeOnly = false;
              skillFilter = "all";
              syncToolbar();
              renderFiltered(true);
            });
            emptyWrap.append(resetChip);
          }
          listCol.append(emptyWrap);
          return;
        }

        for (const e of currentFiltered) {
          const isSel = e.index === selectedIndex;
          const locked = isBlockedEntry(e);
          const row = document.createElement("button");
          row.type = "button";
          row.className = `uw2-row-card is-media uw2-pers-pick-row${isSel ? " selected" : ""}${locked ? " is-locked" : ""}`;
          if (isSel) selectedRowEl = row;

          const img = document.createElement("img");
          img.className = "uw2-portrait-img uw2-pers-pick-ava";
          img.alt = "";
          if (art) {
            const srcP = getPersonPortraitSrc(art, e.personBytes, { personId: e.pid });
            if (srcP) void srcP.then(src => { if (src) img.src = src; });
          }

          const mid = makeEl("div", "uw2-row-card-text");
          const topLine = makeEl("div", "uw2-pers-pick-name-row");
          topLine.append(makeEl("span", "uw2-item-name uw2-pers-pick-name", e.fullName));
          const rightCol = makeEl("div", "uw2-pers-pick-metric");
          rightCol.append(makeEl("div", "uw2-pers-pick-stat-hi", statBadgeForSort(e, sortKey)));
          topLine.append(rightCol);

          const subLine = makeEl("div", "uw2-pers-pick-tags");
          const roleText = e.shipName ? `${e.roleLabel}·${e.shipName}` : e.roleLabel;
          subLine.append(makeEl("span", `uw2-pill ${e.isOfficer ? "is-gold" : ""}`, roleText));
          if (e.shortSkills.length) {
            for (const skName of e.shortSkills) subLine.append(makeEl("span", "uw2-pers-pick-sk", skName));
          } else {
            subLine.append(makeEl("span", "uw2-slot-sub", "无特长"));
          }
          mid.append(topLine, subLine);

          row.append(img, mid);
          row.addEventListener("click", () => {
            selectedIndex = e.index;
            for (const ch of listCol.children) ch.classList?.toggle?.("selected", ch === row);
            renderDetailOnly(e);
          });
          row.addEventListener("dblclick", () => {
            if (!isBlockedEntry(e)) done(e.index);
          });
          listCol.append(row);
        }
      });

      const active = currentFiltered.find(e => e.index === selectedIndex) ?? null;
      renderDetailOnly(active);

      if (scrollSelectedIntoView && selectedRowEl && typeof (selectedRowEl as any).scrollIntoView === "function") {
        const elToReveal = selectedRowEl;
        (elToReveal as any).scrollIntoView({ block: "nearest", inline: "nearest" });
        if (typeof requestAnimationFrame === "function") {
          requestAnimationFrame(() => (elToReveal as any).scrollIntoView?.({ block: "nearest", inline: "nearest" }));
        }
      }
      return selectedRowEl as HTMLButtonElement | null;
    };

    onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (sortOpen && e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        closeSortMenu();
        sortTrigger.focus?.({ preventScroll: true });
        return;
      }
      const tgt = e.target as HTMLElement | null;
      const inFormControl = Boolean(
        tgt && (tgt.tagName === "INPUT" || tgt.tagName === "TEXTAREA" || tgt.tagName === "SELECT" || tgt.isContentEditable),
      );
      const isArrow = e.key === "ArrowUp" || e.key === "ArrowDown";
      const isWS = !inFormControl && (e.code === "KeyW" || e.key === "w" || e.key === "W" || e.code === "KeyS" || e.key === "s" || e.key === "S");

      if (isArrow || isWS) {
        if (!currentFiltered.length) return;
        if (sortOpen) closeSortMenu();
        e.preventDefault();
        e.stopPropagation();
        const curPos = currentFiltered.findIndex(x => x.index === selectedIndex);
        const step = e.key === "ArrowDown" || e.code === "KeyS" || e.key === "s" || e.key === "S" ? 1 : -1;
        const nextPos = curPos < 0 ? 0 : (curPos + step + currentFiltered.length) % currentFiltered.length;
        selectedIndex = currentFiltered[nextPos].index;
        const selBtn = renderFiltered(true);
        selBtn?.focus?.({ preventScroll: true });
      } else if (e.key === "Enter") {
        const isActionBtn = tgt && tgt.tagName === "BUTTON" && !tgt.classList?.contains("uw2-pers-pick-row");
        const activeEntry = currentFiltered.find(x => x.index === selectedIndex) ?? null;
        if (!isActionBtn && selectedIndex >= 0 && !isBlockedEntry(activeEntry)) {
          e.preventDefault();
          e.stopPropagation();
          done(selectedIndex);
        }
      }
    };
    window.addEventListener("keydown", onKey, true);

    const firstSel = renderFiltered(true);
    if (typeof window !== "undefined" && window.matchMedia?.("(pointer: fine)")?.matches) {
      firstSel?.focus?.({ preventScroll: true });
    }
  });
}
