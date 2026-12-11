// ui/preset_modal.ts — 预制剧本章节跳档弹窗（遵循 UI_SPEC.md：单行页签工具栏 + 双栏列表详情 + 固定底栏）
import { validateSaveSlot, type SaveSlot } from "../save/format.ts";
import type { GameContext } from "../ports/context.ts";
import { createDomModal } from "./modal_base/modal.ts";
import { syncTabButtons } from "./modal_base/navigation.ts";
import { isDomTitleEntryLocked, subscribeTitleEntryLock } from "./title_screen/menu.ts";

export interface PresetIndexEntry {
  id: string;
  campaign: "uw2" | "gaiden";
  heroId: number;
  heroName: string;
  chapterNo: number;
  chapterLabel: string;
  chapterTitle?: string;
  desc: string;
  file: string;
  dateStr: string;
  year: number;
  month: number;
  day: number;
  portId: number;
  portName: string;
  money: number;
  shipCount: number;
  shipName: string;
  weaponName?: string;
  armorName?: string;
  crewNames?: string[];
  navLevel: number;
  battleLevel: number;
}

interface HeroTabDef {
  key: string;
  label: string;
  campaign: "uw2" | "gaiden";
  heroId: number;
  portraitId: number;
}

const HERO_TABS: readonly HeroTabDef[] = [
  { key: "uw2_0", label: "约翰", campaign: "uw2", heroId: 0, portraitId: 0 },
  { key: "uw2_1", label: "卡特琳娜", campaign: "uw2", heroId: 1, portraitId: 1 },
  { key: "uw2_2", label: "奥托", campaign: "uw2", heroId: 2, portraitId: 2 },
  { key: "uw2_3", label: "恩斯特", campaign: "uw2", heroId: 3, portraitId: 3 },
  { key: "uw2_4", label: "皮耶德", campaign: "uw2", heroId: 4, portraitId: 4 },
  { key: "uw2_5", label: "阿兰", campaign: "uw2", heroId: 5, portraitId: 5 },
  { key: "gaiden_0", label: "外传·米兰达", campaign: "gaiden", heroId: 0, portraitId: 130 },
  { key: "gaiden_1", label: "外传·萨尔瓦多", campaign: "gaiden", heroId: 1, portraitId: 131 },
];

function fmtMoney(money: number): string {
  const safe = Number.isFinite(money) ? Math.max(0, Math.trunc(money)) : 0;
  return `金块 ${Math.trunc(safe / 10000)} · 金币 ${(safe % 10000).toLocaleString("zh-CN")}`;
}

export function openDomPresetModal(ctx: GameContext): Promise<SaveSlot | null> {
  return new Promise(resolve => {
    let settled = false;
    let activeTab = HERO_TABS[0].key;
    let presets: PresetIndexEntry[] = [];
    let selectedId = "";
    let loading = true;
    let busy = false;
    let errorMsg = "";
    let unsubLock: (() => void) | null = null;

    const finish = (slot: SaveSlot | null) => {
      if (settled) return;
      settled = true;
      unsubLock?.();
      unsubLock = null;
      window.removeEventListener("keydown", onKey, true);
      h.close();
      resolve(slot);
    };

    const h = createDomModal({
      title: "预制剧本",
      size: "wide",
      cancelable: true,
      closeLabel: "关闭",
      onCancel: () => finish(null),
    });

    const countPill = document.createElement("span");
    countPill.className = "uw2-pill";
    h.headerRight.prepend(countPill);

    const toolbar = document.createElement("div");
    toolbar.className = "uw2-modal-toolbar";
    h.modal.insertBefore(toolbar, h.body);

    const footer = document.createElement("div");
    footer.className = "uw2-modal-footer";
    footer.style.cssText = "justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;";

    const noteEl = document.createElement("span");
    noteEl.className = "uw2-item-meta";
    noteEl.textContent = "载入节点不会覆盖现有存档槽位";

    const footerActions = document.createElement("div");
    footerActions.style.cssText = "display:flex;align-items:center;gap:8px;";

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "uw2-btn";
    cancelBtn.textContent = "取消";
    cancelBtn.addEventListener("click", () => finish(null));

    const loadBtn = document.createElement("button");
    loadBtn.type = "button";
    loadBtn.className = "uw2-btn uw2-btn-primary";
    loadBtn.textContent = "载入此节点";

    footerActions.append(cancelBtn, loadBtn);
    footer.append(noteEl, footerActions);
    h.modal.appendChild(footer);

    const currentTab = (): HeroTabDef =>
      HERO_TABS.find(t => t.key === activeTab) ?? HERO_TABS[0];

    const filtered = (): PresetIndexEntry[] => {
      const tab = currentTab();
      return presets.filter(p => p.campaign === tab.campaign && p.heroId === tab.heroId);
    };

    const syncButtons = () => {
      const locked = isDomTitleEntryLocked();
      loadBtn.disabled = loading || busy || locked || !selectedId;
      loadBtn.textContent = busy ? "载入中…" : locked ? "资源预热中…" : "载入此节点";
    };

    const doLoad = async () => {
      const item = presets.find(p => p.id === selectedId);
      if (!item || busy || isDomTitleEntryLocked()) return;
      busy = true;
      errorMsg = "";
      syncButtons();
      try {
        const res = await fetch(`./assets/presets/${item.file}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const raw: unknown = await res.json();
        const slot = validateSaveSlot(raw);
        finish(slot);
      } catch (err) {
        busy = false;
        errorMsg = "读取预制节点失败：" + (err instanceof Error ? err.message : String(err));
        noteEl.textContent = errorMsg;
        syncButtons();
      }
    };

    loadBtn.addEventListener("click", () => { void doLoad(); });

    const renderDetail = (box: HTMLElement, item: PresetIndexEntry | undefined, tab: HeroTabDef) => {
      box.innerHTML = "";
      if (!item) {
        const empty = document.createElement("div");
        empty.className = "uw2-empty";
        empty.textContent = "请选择章节节点";
        box.appendChild(empty);
        return;
      }

      const head = document.createElement("div");
      head.style.cssText = "display:flex;align-items:center;gap:12px;";

      const portraitUrl = tab.campaign === "gaiden"
        ? ctx.art?.gaidenPortraitUrl?.(tab.portraitId)
        : ctx.art?.portraitUrl?.(tab.portraitId);
      if (portraitUrl) {
        const img = document.createElement("img");
        img.src = portraitUrl;
        img.alt = item.heroName;
        img.className = "uw2-portrait-img";
        img.style.cssText = "width:56px;height:68px;border-radius:6px;object-fit:cover;flex-shrink:0;";
        head.appendChild(img);
      }

      const headText = document.createElement("div");
      headText.style.cssText = "min-width:0;display:flex;flex-direction:column;gap:4px;";
      const title = document.createElement("div");
      title.className = "uw2-detail-title";
      title.textContent = item.chapterTitle
        ? `${item.chapterLabel} · ${item.chapterTitle}`
        : `${item.heroName} · ${item.chapterLabel}`;
      const sub = document.createElement("div");
      sub.className = "uw2-detail-sub";
      sub.textContent = item.desc;
      headText.append(title, sub);
      head.appendChild(headText);
      box.appendChild(head);

      const kvList = document.createElement("div");
      kvList.className = "uw2-kv-list";
      const rows: Array<[string, string]> = [
        ["篇章", item.campaign === "gaiden" ? "外传 · 1525" : "本篇 · 1521"],
        ["日期", item.dateStr || `${item.year}-${String(item.month).padStart(2, "0")}-${String(item.day).padStart(2, "0")}`],
        ["所在港口", item.portName || "海上"],
        ["旗舰配置", item.shipCount > 0 ? `${item.shipName || "旗舰"}（${item.shipCount} 艘）` : "尚未领船（序章开局）"],
        ["随行同伴", item.crewNames?.length ? item.crewNames.join("、") : "无（序章开局）"],
        ["武器 / 防具", item.weaponName || item.armorName ? `${item.weaponName || "无"} / ${item.armorName || "无"}` : "无（序章开局）"],
        ["资金", fmtMoney(item.money)],
        ["航海 / 战斗等级", `Lv.${item.navLevel} / Lv.${item.battleLevel}`],
      ];
      for (const [k, v] of rows) {
        const row = document.createElement("div");
        row.className = "uw2-kv-row";
        const kl = document.createElement("span");
        kl.className = "uw2-kv-label";
        kl.textContent = k;
        const kv = document.createElement("span");
        kv.className = "uw2-kv-val";
        kv.textContent = v;
        row.append(kl, kv);
        kvList.appendChild(row);
      }
      box.appendChild(kvList);
    };

    const render = () => {
      syncTabButtons(
        toolbar,
        HERO_TABS.map(tab => ({
          key: tab.key,
          label: tab.label,
          active: activeTab === tab.key,
          onClick: () => {
            activeTab = tab.key;
            const nextList = filtered();
            selectedId = nextList[0]?.id ?? "";
            render();
          },
        })),
      );

      const tab = currentTab();
      const list = filtered();
      if (!list.some(p => p.id === selectedId)) selectedId = list[0]?.id ?? "";
      countPill.textContent = loading ? "加载中…" : `${list.length} 个章节`;

      h.body.innerHTML = "";

      if (loading) {
        const empty = document.createElement("div");
        empty.className = "uw2-empty";
        empty.textContent = "正在读取预制剧本列表…";
        h.body.appendChild(empty);
        syncButtons();
        return;
      }

      if (errorMsg && !list.length) {
        const empty = document.createElement("div");
        empty.className = "uw2-empty";
        empty.textContent = errorMsg;
        h.body.appendChild(empty);
        syncButtons();
        return;
      }

      const split = document.createElement("div");
      split.className = "uw2-split";

      const left = document.createElement("div");
      left.className = "uw2-pane";
      const lt = document.createElement("div");
      lt.className = "uw2-pane-title";
      lt.textContent = "章节节点";
      left.appendChild(lt);

      const listCol = document.createElement("div");
      listCol.className = "uw2-list-col";

      const right = document.createElement("div");
      right.className = "uw2-pane";
      const rt = document.createElement("div");
      rt.className = "uw2-pane-title";
      rt.textContent = "节点详情";
      right.appendChild(rt);

      const detailBox = document.createElement("div");
      detailBox.className = "uw2-action-box";
      right.appendChild(detailBox);

      for (const item of list) {
        const row = document.createElement("button");
        row.type = "button";
        row.className = `uw2-row-card${item.id === selectedId ? " selected" : ""}`;
        row.dataset.presetId = item.id;
        const nameEl = document.createElement("span");
        nameEl.className = "uw2-item-name";
        nameEl.textContent = item.chapterTitle
          ? `${item.chapterLabel} · ${item.chapterTitle}`
          : item.chapterLabel;

        const metaEl = document.createElement("span");
        metaEl.className = "uw2-item-meta";
        metaEl.textContent = `${item.dateStr || `${item.year}年`} · ${item.portName}`;

        row.append(nameEl, metaEl);
        row.addEventListener("click", () => {
          selectedId = item.id;
          listCol.querySelectorAll(".uw2-row-card").forEach(el => {
            el.classList.toggle("selected", (el as HTMLElement).dataset.presetId === selectedId);
          });
          renderDetail(detailBox, item, tab);
          syncButtons();
        });
        row.addEventListener("dblclick", () => {
          selectedId = item.id;
          void doLoad();
        });
        listCol.appendChild(row);
      }

      if (!list.length) {
        const empty = document.createElement("div");
        empty.className = "uw2-empty";
        empty.textContent = "暂无该主角的预制章节";
        listCol.appendChild(empty);
      }

      left.appendChild(listCol);
      renderDetail(detailBox, list.find(p => p.id === selectedId), tab);
      split.append(left, right);
      h.body.appendChild(split);
      syncButtons();
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        const list = filtered();
        if (!list.length) return;
        e.preventDefault();
        const curIdx = Math.max(0, list.findIndex(p => p.id === selectedId));
        const nextIdx = e.key === "ArrowUp"
          ? (curIdx + list.length - 1) % list.length
          : (curIdx + 1) % list.length;
        selectedId = list[nextIdx].id;
        render();
        h.body.querySelector(".uw2-row-card.selected")?.scrollIntoView({ block: "nearest" });
      } else if (e.key === "Enter" && !loadBtn.disabled) {
        e.preventDefault();
        void doLoad();
      }
    };
    window.addEventListener("keydown", onKey, true);
    unsubLock = subscribeTitleEntryLock(() => syncButtons());

    render();
    void fetch("./assets/presets/index.json")
      .then(async res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const doc = (await res.json()) as { presets?: PresetIndexEntry[] };
        presets = Array.isArray(doc.presets) ? doc.presets : [];
        loading = false;
        render();
      })
      .catch(err => {
        loading = false;
        errorMsg = "读取预制剧本索引失败：" + (err instanceof Error ? err.message : String(err));
        render();
      });
  });
}
