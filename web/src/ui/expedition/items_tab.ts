// ui/expedition/items_tab.ts — 航海统筹面板「随身宝物」页签
import { GameConst, ItemFlag } from "../../model/flags.ts";
import {
  ITEM_KIND_NAMES,
  decText,
  makeChipRow,
  makeNumEditor,
  syncGameVisuals,
} from "./shared.ts";

type KindFilter = "all" | "weapon" | "armor" | "navi" | "consumable" | "treasure";

let selectedSlot = 0;
let search = "";
let kindFilter: KindFilter = "all";

function matchesKindFilter(kind: number, filter: KindFilter): boolean {
  switch (filter) {
    case "all": return true;
    case "weapon": return kind >= 0 && kind <= 3;
    case "armor": return kind >= 4 && kind <= 6;
    case "navi": return kind === 7 || kind === 8;
    case "consumable": return kind === 9 || kind === 10;
    case "treasure": return kind >= 11 && kind <= 13;
  }
}

function formatItemPowerDesc(kind: number, power: number): string {
  if (kind <= 3) return `攻击力 +${power}`;
  if (kind <= 6) return `防御力 +${power}`;
  if (kind === 12) return `对应发现物 #${power}`;
  if (kind === 10 || kind === 11 || kind === 13) return `价值/魅力参数 ${power}`;
  return `效果参数 ${power}`;
}

function powerFieldLabel(kind: number): string {
  if (kind <= 3) return "攻击力";
  if (kind <= 6) return "防御力";
  if (kind === 12) return "对应发现物编号";
  return "效果/价值参数";
}

export function renderItemsTab(root: HTMLElement, ctx: any, refresh: () => void): void {
  const m = ctx?.state?.model;
  if (!m) return;

  if (selectedSlot < 0 || selectedSlot >= GameConst.INV_SLOTS) selectedSlot = 0;

  const toolbar = document.createElement("div");
  toolbar.className = "uw2-exp-ctrl";
  const btnRow = document.createElement("div");
  btnRow.className = "uw2-chip-row";

  const fillNaviBtn = document.createElement("button");
  fillNaviBtn.type = "button";
  fillNaviBtn.className = "uw2-btn uw2-btn-primary";
  fillNaviBtn.textContent = "补齐实用航海工具";
  fillNaviBtn.addEventListener("click", () => {
    const owned = new Set<number>();
    const emptySlots: number[] = [];
    for (let i = 0; i < GameConst.INV_SLOTS; i++) {
      const id = m.inventory(i);
      if (id === GameConst.EMPTY_SLOT) emptySlots.push(i);
      else owned.add(id);
    }
    let added = 0;
    let slotIdx = 0;
    for (let id = 0; id < 100 && slotIdx < emptySlots.length; id++) {
      if (owned.has(id)) continue;
      const item = m.item(id);
      const kind = item.kindFlags & ItemFlag.KIND_MASK;
      if (kind !== 7 && kind !== 8) continue;
      if (!decText(ctx, item.nameBytes)) continue;
      m.setInventory(emptySlots[slotIdx++], id);
      owned.add(id);
      added++;
    }
    syncGameVisuals(
      ctx,
      added > 0 ? `已补齐 ${added} 件实用航海工具` : "无空位或已拥有全部航海工具",
    );
    refresh();
  });

  const compactBtn = document.createElement("button");
  compactBtn.type = "button";
  compactBtn.className = "uw2-btn";
  compactBtn.textContent = "整理空位";
  compactBtn.addEventListener("click", () => {
    const kept: number[] = [];
    for (let i = 0; i < GameConst.INV_SLOTS; i++) {
      const id = m.inventory(i);
      if (id !== GameConst.EMPTY_SLOT) kept.push(id);
    }
    for (let i = 0; i < GameConst.INV_SLOTS; i++) {
      m.setInventory(i, i < kept.length ? kept[i] : GameConst.EMPTY_SLOT);
    }
    syncGameVisuals(ctx, `已整理随身宝物（共 ${kept.length} 件）`);
    refresh();
  });

  const clearSelectedBtn = document.createElement("button");
  clearSelectedBtn.type = "button";
  clearSelectedBtn.className = "uw2-btn";
  clearSelectedBtn.textContent = "清空选中槽";
  clearSelectedBtn.disabled = m.inventory(selectedSlot) === GameConst.EMPTY_SLOT;
  clearSelectedBtn.addEventListener("click", () => {
    m.setInventory(selectedSlot, GameConst.EMPTY_SLOT);
    syncGameVisuals(ctx, `已清空槽位 #${selectedSlot + 1}`);
    refresh();
  });

  btnRow.append(fillNaviBtn, compactBtn, clearSelectedBtn);
  toolbar.appendChild(btnRow);

  const split = document.createElement("div");
  split.className = "uw2-split narrow-left";

  // Left pane: 20 inventory slots
  const left = document.createElement("div");
  left.className = "uw2-list-col uw2-exp-list";

  for (let i = 0; i < GameConst.INV_SLOTS; i++) {
    const id = m.inventory(i);
    const isEmpty = id === GameConst.EMPTY_SLOT;
    const card = document.createElement("button");
    card.type = "button";
    card.className = `uw2-row-card ${selectedSlot === i ? "selected" : ""}`;
    card.addEventListener("click", () => {
      selectedSlot = i;
      refresh();
    });

    const info = document.createElement("div");
    info.className = "uw2-exp-row-main";
    if (isEmpty) {
      info.innerHTML = `<div class="uw2-exp-row-title">槽位 ${i + 1} · （空位）</div><div class="uw2-slot-sub">可从右侧图鉴放入道具</div>`;
    } else {
      const item = m.item(id);
      const name = decText(ctx, item.nameBytes) || `道具 #${id}`;
      const kind = item.kindFlags & ItemFlag.KIND_MASK;
      const kindName = ITEM_KIND_NAMES[kind] ?? `类型${kind}`;
      const equipped = (item.kindFlags & ItemFlag.EQUIPPED) !== 0;
      const price = item.priceDiv100 * 100;
      info.innerHTML =
        `<div class="uw2-exp-row-title">槽位 ${i + 1} · #${id} ${name} ` +
        `<span class="uw2-badge">${kindName}</span>` +
        (equipped ? ` <span class="uw2-badge ok">已装备</span>` : "") +
        `</div>` +
        `<div class="uw2-slot-sub">${formatItemPowerDesc(kind, item.power)} · 参考价 ${price.toLocaleString()}</div>`;
    }

    card.appendChild(info);
    left.appendChild(card);
  }

  // Right pane: selected slot editor + 0..99 item catalog browser
  const right = document.createElement("div");
  right.className = "uw2-pane";

  // Selected slot editor
  const editorBox = document.createElement("div");
  editorBox.className = "uw2-action-box";
  const curId = m.inventory(selectedSlot);
  const editorTitle = document.createElement("div");
  editorTitle.className = "uw2-pane-title";

  if (curId === GameConst.EMPTY_SLOT) {
    editorTitle.textContent = `当前选中：槽位 ${selectedSlot + 1}（空位）`;
    const hint = document.createElement("div");
    hint.className = "uw2-slot-sub";
    hint.textContent = "请在下方道具图鉴中选择道具，点击「放入选中槽」添加到此处。";
    editorBox.append(editorTitle, hint);
  } else {
    const curItem = m.item(curId);
    const curName = decText(ctx, curItem.nameBytes) || `道具 #${curId}`;
    const curKind = curItem.kindFlags & ItemFlag.KIND_MASK;
    const curKindName = ITEM_KIND_NAMES[curKind] ?? `类型${curKind}`;
    editorTitle.textContent = `当前选中：槽位 ${selectedSlot + 1} · #${curId} ${curName}（${curKindName}）`;

    const equipLbl = document.createElement("label");
    equipLbl.className = "uw2-exp-check";
    const equipCb = document.createElement("input");
    equipCb.type = "checkbox";
    equipCb.checked = (curItem.kindFlags & ItemFlag.EQUIPPED) !== 0;
    equipCb.addEventListener("change", () => {
      if (equipCb.checked) curItem.kindFlags |= ItemFlag.EQUIPPED;
      else curItem.kindFlags &= ~ItemFlag.EQUIPPED;
      syncGameVisuals(ctx, `${curName} 已${equipCb.checked ? "装备" : "卸下"}`);
      refresh();
    });
    equipLbl.append(equipCb, document.createTextNode("当前已装备"));

    const fields = document.createElement("div");
    fields.className = "uw2-exp-fields";
    fields.append(
      makeNumEditor(powerFieldLabel(curKind), curItem.power, 0, 255, v => {
        curItem.power = v;
        syncGameVisuals(ctx, `已更新 ${curName} 参数为 ${v}`);
        refresh();
      }),
      makeNumEditor("参考价 (百金币)", curItem.priceDiv100, 0, 65535, v => {
        curItem.priceDiv100 = v;
        syncGameVisuals(ctx, `已更新 ${curName} 价格为 ${(v * 100).toLocaleString()}`);
        refresh();
      }),
    );

    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "uw2-btn";
    clearBtn.textContent = "清空此槽";
    clearBtn.addEventListener("click", () => {
      m.setInventory(selectedSlot, GameConst.EMPTY_SLOT);
      syncGameVisuals(ctx, `已清空槽位 #${selectedSlot + 1}`);
      refresh();
    });

    editorBox.append(editorTitle, equipLbl, fields, clearBtn);
  }

  // 0..99 Item Catalog browser
  const catalogBox = document.createElement("div");
  catalogBox.className = "uw2-action-box";

  const catCtrl = document.createElement("div");
  catCtrl.className = "uw2-exp-ctrl";
  const searchInp = document.createElement("input");
  searchInp.type = "text";
  searchInp.className = "uw2-input";
  searchInp.dataset.uw2Field = "itemSearch";
  searchInp.placeholder = "搜索道具名或编号 (0–99)";
  searchInp.value = search;

  const chips = makeChipRow<KindFilter>(
    [
      ["all", "全部"],
      ["weapon", "武器(0-3)"],
      ["armor", "防具(4-6)"],
      ["navi", "航海工具(7-8)"],
      ["consumable", "消耗/饰品(9-10)"],
      ["treasure", "宝物/地图/遗物(11-13)"],
    ],
    kindFilter,
    v => {
      kindFilter = v;
      refresh();
    },
  );
  catCtrl.append(searchInp, chips);

  const catList = document.createElement("div");
  catList.className = "uw2-list-col uw2-exp-list";

  const renderCatalogList = () => {
    catList.innerHTML = "";
    const q = search.trim().toLowerCase();
    let matchCount = 0;
    for (let id = 0; id < 100; id++) {
      const item = m.item(id);
      const name = decText(ctx, item.nameBytes);
      const idStr = String(id);
      const idMatch = q !== "" && idStr.includes(q);
      if (!name && !idMatch) continue;

      const kind = item.kindFlags & ItemFlag.KIND_MASK;
      if (!matchesKindFilter(kind, kindFilter)) continue;

      const displayName = name || `道具 #${id}`;
      if (q !== "" && !displayName.toLowerCase().includes(q) && !idMatch) continue;

      matchCount++;
      const row = document.createElement("div");
      row.className = "uw2-exp-row";

      const info = document.createElement("div");
      info.className = "uw2-exp-row-main";
      const kindName = ITEM_KIND_NAMES[kind] ?? `类型${kind}`;
      const price = item.priceDiv100 * 100;
      info.innerHTML =
        `<div class="uw2-exp-row-title">#${id} ${displayName} <span class="uw2-badge">${kindName}</span></div>` +
        `<div class="uw2-slot-sub">${formatItemPowerDesc(kind, item.power)} · 参考价 ${price.toLocaleString()}</div>`;

      const acts = document.createElement("div");
      acts.className = "uw2-group";

      const putSelBtn = document.createElement("button");
      putSelBtn.type = "button";
      putSelBtn.className = "uw2-btn uw2-btn-primary";
      putSelBtn.textContent = "放入选中槽";
      putSelBtn.addEventListener("click", () => {
        m.setInventory(selectedSlot, id);
        syncGameVisuals(ctx, `已将 #${id} ${displayName} 放入槽位 ${selectedSlot + 1}`);
        refresh();
      });

      const putEmptyBtn = document.createElement("button");
      putEmptyBtn.type = "button";
      putEmptyBtn.className = "uw2-btn";
      putEmptyBtn.textContent = "放入空位";
      putEmptyBtn.addEventListener("click", () => {
        let target = -1;
        for (let i = 0; i < GameConst.INV_SLOTS; i++) {
          if (m.inventory(i) === GameConst.EMPTY_SLOT) {
            target = i;
            break;
          }
        }
        if (target < 0) {
          syncGameVisuals(ctx, "随身宝物栏已满（20/20）");
          return;
        }
        m.setInventory(target, id);
        selectedSlot = target;
        syncGameVisuals(ctx, `已将 #${id} ${displayName} 放入槽位 ${target + 1}`);
        refresh();
      });

      acts.append(putSelBtn, putEmptyBtn);
      row.append(info, acts);
      catList.appendChild(row);
    }

    if (matchCount === 0) {
      const empty = document.createElement("div");
      empty.className = "uw2-tut-empty";
      empty.textContent = "没有匹配的道具";
      catList.appendChild(empty);
    }
  };
  let itemIme = false;
  searchInp.addEventListener("compositionstart", () => { itemIme = true; });
  searchInp.addEventListener("compositionend", () => { itemIme = false; search = searchInp.value; renderCatalogList(); });
  searchInp.addEventListener("input", () => { search = searchInp.value; if (!itemIme) renderCatalogList(); });
  renderCatalogList();

  catalogBox.append(catCtrl, catList);
  right.append(editorBox, catalogBox);
  split.append(left, right);
  root.append(toolbar, split);
}
