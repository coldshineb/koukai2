// ui/save_modal.ts — 现代无限槽位存盘工作台（IndexedDB 本地保存 + JSON 备份导入导出）
import type { SaveSlot } from "../save/format.ts";
import { planSaveImport, type InspectedImport, type SaveImportItem } from "../save/store.ts";
import { createDomModal, runDomList, runDomYesNo } from "./modal_base/modal.ts";
import { createScrollMemory } from "./modal_base/stack.ts";
import { syncTabButtons } from "./modal_base/navigation.ts";
import { isDomTitleEntryLocked, subscribeTitleEntryLock } from "./title_screen/menu.ts";

function fmtSaveHeroName(s: SaveSlot["summary"]): string {
  return s.heroName ? s.heroName.trim().replace(/\s+/g, "·") : `主角 #${s.heroId + 1}`;
}

function fmtSavePortName(s: SaveSlot["summary"]): string {
  return (s.portName || "海上");
}

function slotLabel(key: SaveSlot["slotIndex"]): string {
  return key === "auto" ? "自动存档" : `槽位 ${key + 1}`;
}

function targetList(keys: SaveSlot["slotIndex"][]): string {
  const ranges: string[] = [];
  for (let i = 0; i < keys.length; i++) {
    const start = keys[i];
    if (start === "auto") { ranges.push(slotLabel(start)); continue; }
    let end = start;
    while (i + 1 < keys.length && keys[i + 1] === end + 1) { end++; i++; }
    ranges.push(slotLabel(start) + (end === start ? "" : `～${end + 1}`));
  }
  return ranges.join("、");
}

export interface SaveModalBridge {
  getSlots: () => Promise<Array<SaveSlot | null>>;
  getAutoSave: () => Promise<SaveSlot | null>;
  deleteSlot: (slotIndex: number | "auto", expected: SaveSlot) => Promise<void>;
  restoreAutoSave?: (slot: SaveSlot) => Promise<void>;
  exportJson: (slotIndex?: number | "auto") => Promise<string>;
  inspectImportBuffer: (buf: ArrayBuffer) => Promise<InspectedImport>;
  importSlots: (items: SaveImportItem[], heroId?: number) => Promise<number>;
  importBuffer: (buf: ArrayBuffer, targetSlot?: number) => Promise<{ kind: string; importedSlots: number }>;
  canSaveCurrent?: () => boolean;
  saveCurrentToSlot?: (slotIndex: number) => Promise<void>;
  canLoadCurrent?: () => boolean;
  loadFromSlot?: (slotIndex: number | "auto", selected: SaveSlot) => Promise<boolean>;
  getSaveLocation?: () => Promise<string | null>;
  openSaveFolder?: () => Promise<boolean>;
  exportSaveFile?: (filename: string, text: string) => Promise<"saved" | "canceled" | "unsupported">;
  onPreviewSlot?: (slot: SaveSlot | null) => void;
  onToast: (msg: string) => void;
}

async function exportText(
  bridge: SaveModalBridge,
  filename: string,
  text: string,
): Promise<"saved" | "canceled"> {
  if (bridge.exportSaveFile) {
    const res = await bridge.exportSaveFile(filename, text);
    if (res !== "unsupported") return res;
  }
  const blob = new Blob([text], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
  return "saved";
}

function formatSavedAt(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleString("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

export type SaveModalMode = "manage" | "load" | "save";

interface PendingImportState {
  fileName: string;
  inspected: InspectedImport;
  selected: boolean[];
  targetMode: "original" | "append" | "slot";
  targetStart: number;
}

export class SaveModal {
  private readonly bridge: SaveModalBridge;
  private active = false;

  constructor(bridge: SaveModalBridge) {
    this.bridge = bridge;
  }

  open(mode: "load"): Promise<SaveSlot | null>;
  open(mode?: "save" | "manage"): Promise<number | "auto" | null>;
  open(mode: SaveModalMode = "manage"): Promise<SaveSlot | number | "auto" | null> {
    if (this.active) return Promise.resolve(null);
    this.active = true;

    return new Promise(resolve => {
      let settled = false;
      let selKey: number | "auto" | "new" = "auto";
      let notice = "";
      let pendingImport: PendingImportState | null = null;
      let cachedSlots: Array<SaveSlot | null> = [];
      let cachedAuto: SaveSlot | null = null;
      let lastDeleted: { key: number | "auto"; slot: SaveSlot; label: string } | null = null;
      let busy = false;
      let lastPreviewKey = "";
      let unsubEntryLock: (() => void) | null = null;

      const canSaveInManage = () =>
        mode === "manage" && Boolean(this.bridge.canSaveCurrent?.() && this.bridge.saveCurrentToSlot);
      const canSave = () => mode === "save" || canSaveInManage();

      const finish = (result: number | "auto" | null) => {
        if (settled) return;
        settled = true;
        unsubEntryLock?.();
        unsubEntryLock = null;
        this.active = false;
        h.close();
        // 自动档可能在确认期间刷新。读取与摘要匹配的那份记录，保存时仍返回目标槽号。
        if (mode === "load" && result !== null) {
          resolve(result === "auto" ? cachedAuto : cachedSlots[result] ?? null);
        } else resolve(result);
      };

      const titleText = mode === "load" ? "读取进度" : mode === "save" ? "保存进度" : "存档管理";
      const h = createDomModal({
        title: titleText,
        size: "wide",
        cancelable: true,
        closeLabel: "关闭",
        onCancel: () => finish(null),
      });
      h.modal.dataset.noTabArrows = "1";

      const countPill = document.createElement("span");
      countPill.className = "uw2-pill";
      h.headerRight.prepend(countPill);

      const toolbar = document.createElement("div");
      toolbar.className = "uw2-modal-toolbar";
      h.modal.insertBefore(toolbar, h.body);

      const footer = document.createElement("div");
      footer.className = "uw2-modal-footer";
      footer.style.cssText = "justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;";
      const footerLeft = document.createElement("div");
      footerLeft.style.cssText = "display:flex;align-items:center;gap:10px;flex-wrap:wrap;";
      const toastEl = document.createElement("span");
      toastEl.style.cssText = "font-size:13px;font-weight:600;color:#247544;";
      const undoBtn = document.createElement("button");
      undoBtn.className = "uw2-btn uw2-btn-sm";
      undoBtn.textContent = "撤回删除";
      undoBtn.style.display = "none";
      footerLeft.append(toastEl, undoBtn);
      const locEl = document.createElement("span");
      locEl.style.cssText = "font-size:12px;color:var(--uw2-text-muted,#5d4a36);word-break:break-all;";
      footer.append(footerLeft, locEl);
      h.modal.appendChild(footer);
      void this.bridge.getSaveLocation?.().then(dir => {
        if (!settled && dir) locEl.textContent = `存档位置：${dir}`;
      });

      const nextAppendIndex = () => {
        let lastUsed = -1;
        for (let i = 0; i < cachedSlots.length; i++) {
          if (cachedSlots[i]) lastUsed = i;
        }
        return lastUsed + 1;
      };

      const nextEmptySlotIndex = () => {
        const emptyIdx = cachedSlots.findIndex(s => !s);
        return emptyIdx >= 0 ? emptyIdx : nextAppendIndex();
      };

      const pickImportFile = () => {
        const inp = document.createElement("input");
        inp.type = "file";
        inp.accept = ".json,application/json";
        inp.onchange = async () => {
          const file = inp.files?.[0];
          if (!file) return;
          try {
            const buf = await file.arrayBuffer();
            const inspected = await this.bridge.inspectImportBuffer(buf);
            if (!inspected.entries.length) {
              notice = "未找到有效存档";
              render();
              return;
            }
            pendingImport = {
              fileName: file.name,
              inspected,
              selected: inspected.entries.map(() => true),
              targetMode: "original",
              targetStart: nextAppendIndex(),
            };
            notice = `${file.name}（${inspected.entries.length} 份）`;
            render();
          } catch (e: any) {
            notice = "导入失败：" + (e?.message ?? e);
            render();
          }
        };
        inp.click();
      };

      const reloadData = async (pickDefault = false) => {
        const [slots, auto] = await Promise.all([this.bridge.getSlots(), this.bridge.getAutoSave()]);
        cachedSlots = slots;
        cachedAuto = auto;
        if (pickDefault) {
          if (mode === "load") {
            if (auto) selKey = "auto";
            else {
              const first = slots.findIndex(Boolean);
              selKey = first >= 0 ? first : 0;
            }
          } else if (mode === "save" || canSaveInManage()) {
            const freeIdx = nextEmptySlotIndex();
            selKey = freeIdx < cachedSlots.length ? freeIdx : "new";
          } else {
            const first = slots.findIndex(Boolean);
            selKey = first >= 0 ? first : (auto ? "auto" : 0);
          }
        }
        render();
      };

      undoBtn.addEventListener("click", async () => {
        if (busy || !lastDeleted) return;
        busy = true;
        try {
          const rec = lastDeleted;
          if (rec.key === "auto") {
            if (!this.bridge.restoreAutoSave) {
              notice = "当前环境不支持撤回自动存档";
              render();
              return;
            }
            await this.bridge.restoreAutoSave(rec.slot);
          } else {
            await this.bridge.importSlots([{ slot: rec.slot, targetIndex: rec.key, expected: null }]);
          }
          lastDeleted = null;
          selKey = rec.key;
          notice = `已撤回删除，恢复${rec.label}`;
          this.bridge.onToast(notice);
          await reloadData(false);
        } catch (e: any) {
          notice = "撤回失败：" + (e?.message ?? e);
          await reloadData(false);
        } finally {
          busy = false;
        }
      });

      const handleSaveToSlot = async (idx: number) => {
        if (busy) return;
        busy = true;
        try {
          const existing = cachedSlots[idx];
          if (existing) {
            const ok = await runDomYesNo(
              `确定用当前进度覆盖「槽位 ${idx + 1} · ${existing.summary.heroName || "主角 #" + (existing.summary.heroId + 1)} (${existing.summary.dateStr})」吗？`,
              "确认覆盖",
              "取消",
              undefined,
              { title: "覆盖确认" },
            );
            if (!ok || settled) return;
          }
          if (mode === "save") {
            finish(idx);
            return;
          }
          if (!canSaveInManage()) return;
          await this.bridge.saveCurrentToSlot!(idx);
          if (lastDeleted && lastDeleted.key === idx) lastDeleted = null;
          selKey = idx;
          notice = `已保存到槽位 ${idx + 1}`;
          this.bridge.onToast(notice);
          await reloadData(false);
        } catch (e: any) {
          notice = "保存失败：" + (e?.message ?? e);
          render();
        } finally {
          busy = false;
        }
      };

      const newSaveBtn = document.createElement("button");
      newSaveBtn.className = "uw2-btn uw2-btn-primary";
      newSaveBtn.addEventListener("click", () => { void handleSaveToSlot(nextEmptySlotIndex()); });

      const importBtn = document.createElement("button");
      importBtn.className = "uw2-tab-btn";
      importBtn.textContent = "导入存档";
      importBtn.addEventListener("click", pickImportFile);

      const exportAllBtn = document.createElement("button");
      exportAllBtn.className = "uw2-tab-btn";
      exportAllBtn.textContent = "导出全部";
      exportAllBtn.addEventListener("click", async () => {
        try {
          const text = await this.bridge.exportJson();
          const status = await exportText(this.bridge, "uw2-saves-v4.json", text);
          notice = status === "canceled" ? "已取消导出" : "已导出 uw2-saves-v4.json";
          this.bridge.onToast(notice);
          render();
        } catch (e: any) {
          notice = "导出失败：" + (e?.message ?? e);
          render();
        }
      });

      toolbar.append(newSaveBtn, importBtn, exportAllBtn);
      if (this.bridge.openSaveFolder) {
        const openDirBtn = document.createElement("button");
        openDirBtn.className = "uw2-tab-btn";
        openDirBtn.textContent = "打开存档目录";
        openDirBtn.addEventListener("click", async () => {
          const ok = await this.bridge.openSaveFolder?.();
          if (!ok) {
            notice = "无法直接打开存档目录，请查看底部路径";
            render();
          }
        });
        toolbar.appendChild(openDirBtn);
      }

      const importSplit = document.createElement("div");
      importSplit.className = "uw2-split";
      const importLeft = document.createElement("div");
      importLeft.className = "uw2-pane";
      const importLeftTitle = document.createElement("div");
      importLeftTitle.className = "uw2-pane-title";
      const importLeftList = document.createElement("div");
      importLeftList.className = "uw2-list-col";
      importLeft.append(importLeftTitle, importLeftList);
      const importRight = document.createElement("div");
      importRight.className = "uw2-pane";
      const importRightTitle = document.createElement("div");
      importRightTitle.className = "uw2-pane-title";
      importRightTitle.textContent = "目标槽位";
      const importBox = document.createElement("div");
      importBox.className = "uw2-action-box";
      const importModeRow = document.createElement("div");
      importModeRow.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;";
      const importControlsSlot = document.createElement("div");
      importControlsSlot.style.cssText = "display:flex;flex-direction:column;gap:8px;";
      importBox.append(importModeRow, importControlsSlot);
      importRight.append(importRightTitle, importBox);
      importSplit.append(importLeft, importRight);

      const scrollMem = createScrollMemory(h.body);
      const render = () => scrollMem.run(pendingImport ? `import:${pendingImport.fileName}` : `list:${mode}`, () => {
        const usedCount = cachedSlots.filter(Boolean).length;
        countPill.textContent = `存档 ${usedCount}`;
        toastEl.textContent = notice;
        const canUndo = Boolean(lastDeleted && (lastDeleted.key !== "auto" || this.bridge.restoreAutoSave));
        undoBtn.style.display = canUndo && !pendingImport ? "inline-flex" : "none";
        if (canUndo && lastDeleted) undoBtn.textContent = `撤回删除 (${lastDeleted.label})`;

        const showNewSave = canSave() && !pendingImport;
        newSaveBtn.style.display = showNewSave ? "" : "none";
        if (showNewSave) newSaveBtn.textContent = `+ 新建存档 (槽位 ${nextEmptySlotIndex() + 1})`;
        importBtn.classList.toggle("active", !!pendingImport);
        importBtn.setAttribute("aria-pressed", String(!!pendingImport));
        exportAllBtn.disabled = usedCount === 0 && !cachedAuto;

        // ---- 导入槽位挑选模式 ----
        if (pendingImport) {
          const imp = pendingImport;
          const kindLabel = imp.inspected.kind === "json-bundle" ? "JSON 存档包" : "JSON 存档";

          if (h.body.firstElementChild !== importSplit) h.body.replaceChildren(importSplit);
          importLeftTitle.textContent = kindLabel;
          importLeftList.replaceChildren();
          const chosen = imp.inspected.entries.filter((_, i) => imp.selected[i]);
          const appendIdx = nextAppendIndex();
          const manualStart = imp.targetMode === "original" ? undefined : imp.targetMode === "append" ? appendIdx : imp.targetStart;
          const plan = planSaveImport(chosen, manualStart);
          const targets = new Map(chosen.map((entry, i) => [entry.sourceIndex, plan[i].targetIndex] as const));
          imp.inspected.entries.forEach((entry, idx) => {
            const s = entry.slot.summary;
            const isGd = (s.campaign ?? entry.slot.state.campaign) === "gaiden";
            const badge = isGd
              ? `<span style="display:inline-block;padding:1px 6px;margin:0 6px;border-radius:4px;font-size:11px;font-weight:700;background:#7c3a14;color:#ffe7c2;vertical-align:1px;">外传</span>`
              : `<span style="display:inline-block;padding:1px 6px;margin:0 6px;border-radius:4px;font-size:11px;font-weight:700;background:#1e4a73;color:#d8eeff;vertical-align:1px;">本篇</span>`;
            const row = document.createElement("button");
            row.className = `uw2-row-card ${imp.selected[idx] ? "selected" : ""}`;
            const dest = targets.get(entry.sourceIndex);
            const name = document.createElement("span");
            name.className = "uw2-item-name";
            name.innerHTML = (imp.selected[idx] ? "☑" : "☐") + badge;
            name.append(`${slotLabel(entry.sourceIndex)} · ${fmtSaveHeroName(s)}`);
            const meta = document.createElement("span");
            meta.className = "uw2-item-meta";
            meta.textContent = `${s.dateStr} · ${fmtSavePortName(s)}` + (dest !== undefined && dest !== entry.sourceIndex ? ` → ${slotLabel(dest)}` : "");
            row.append(name, meta);
            row.addEventListener("click", () => {
              imp.selected[idx] = !imp.selected[idx];
              render();
            });
            importLeftList.appendChild(row);
          });

          const chosenCount = plan.length;
          syncTabButtons(importModeRow, [
            {
              key: "original",
              label: "按原槽位恢复",
              active: imp.targetMode === "original",
              className: "uw2-tab-btn",
              onClick: () => { imp.targetMode = "original"; render(); },
            },
            {
              key: "append",
              label: `追加到手动槽（${appendIdx + 1} 起）`,
              active: imp.targetMode === "append",
              className: "uw2-tab-btn",
              onClick: () => {
                imp.targetMode = "append";
                imp.targetStart = appendIdx;
                render();
              },
            },
            {
              key: "slot",
              label: "指定手动槽",
              active: imp.targetMode === "slot",
              className: "uw2-tab-btn",
              onClick: () => {
                imp.targetMode = "slot";
                render();
              },
            },
          ]);

          importControlsSlot.replaceChildren();
          if (imp.targetMode === "slot") {
            const pickRow = document.createElement("div");
            pickRow.className = "uw2-kv-row";
            const lbl = document.createElement("span");
            lbl.className = "uw2-kv-label";
            lbl.textContent = chosenCount > 1 ? "起始槽位" : "目标槽位";
            const pick = document.createElement("button");
            pick.className = "uw2-btn uw2-btn-sm";
            pick.textContent = slotLabel(imp.targetStart);
            pick.addEventListener("click", async () => {
              const n = Math.max(cachedSlots.length + 5, 15, imp.targetStart + 2);
              const labels = Array.from({ length: n }, (_, i) => {
                const s = cachedSlots[i]?.summary;
                return slotLabel(i) + (s ? ` · ${fmtSaveHeroName(s)} (${s.dateStr})` : "（空）");
              });
              const i = await runDomList("选择手动槽位", labels);
              if (i >= 0 && !settled && pendingImport === imp) { imp.targetStart = i; render(); }
            });
            pickRow.append(lbl, pick);
            importControlsSlot.appendChild(pickRow);
          }

          const destinations = targetList(plan.map(it => it.targetIndex));
          const rangeRow = document.createElement("div");
          rangeRow.className = "uw2-kv-row";
          rangeRow.innerHTML =
            `<span class="uw2-kv-label">导入范围</span>` +
            `<span class="uw2-kv-val">${destinations || "—"}</span>`;
          importControlsSlot.appendChild(rangeRow);

          const actRow = document.createElement("div");
          actRow.style.cssText = "display:flex;gap:10px;align-items:center;";
          const okBtn = document.createElement("button");
          okBtn.className = "uw2-btn uw2-btn-primary";
          okBtn.disabled = chosenCount === 0;
          okBtn.textContent = `确认导入 (${chosenCount})`;
          okBtn.addEventListener("click", async () => {
            if (busy || !plan.length) return;
            busy = true;
            try {
              const [slots, auto] = await Promise.all([this.bridge.getSlots(), this.bridge.getAutoSave()]);
              if (settled || pendingImport !== imp) return;
              const items = plan.map(it => ({ ...it, expected: (it.targetIndex === "auto" ? auto : slots[it.targetIndex]) ?? null }));
              const conflicts = items.filter(it => it.expected).map(it => it.targetIndex);
              if (conflicts.length) {
                const ok = await runDomYesNo(
                  `${targetList(conflicts)}已有进度。确认用所选备份覆盖吗？其他槽位不变。`,
                  "确认覆盖", "取消", undefined, { title: "导入覆盖确认", yesDanger: true },
                );
                if (!ok || settled || pendingImport !== imp) return;
              }
              notice = "正在写入存档…";
              toastEl.textContent = notice;
              const count = await this.bridge.importSlots(items, imp.inspected.heroId);
              if (lastDeleted && items.some(it => it.targetIndex === lastDeleted?.key)) lastDeleted = null;
              pendingImport = null;
              selKey = plan[0].targetIndex;
              notice = `已导入 ${count} 份（${destinations}）`;
              this.bridge.onToast(notice);
              await reloadData(false);
            } catch (e: any) {
              notice = "导入失败：" + (e?.message ?? e);
              await reloadData(false);
            } finally {
              busy = false;
            }
          });
          const cancelImpBtn = document.createElement("button");
          cancelImpBtn.className = "uw2-btn";
          cancelImpBtn.textContent = "取消";
          cancelImpBtn.addEventListener("click", () => {
            pendingImport = null;
            notice = "";
            render();
          });
          actRow.append(okBtn, cancelImpBtn);
          importControlsSlot.appendChild(actRow);
          return;
        }

        h.body.innerHTML = "";

        // ---- 常规浏览 / 读取 / 保存模式 ----
        const split = document.createElement("div");
        split.className = "uw2-split";

        const left = document.createElement("div");
        left.className = "uw2-pane";
        const lt = document.createElement("div");
        lt.className = "uw2-pane-title";
        lt.textContent = "存档列表";
        left.appendChild(lt);

        const list = document.createElement("div");
        list.className = "uw2-list-col";

        const addRow = (key: number | "auto" | "new", nameHtml: string, metaText: string, empty = false) => {
          const row = document.createElement("button");
          row.className = `uw2-row-card ${selKey === key ? "selected" : ""}`;
          if (empty) row.style.opacity = "0.72";
          row.innerHTML = `<span class="uw2-item-name">${nameHtml}</span><span class="uw2-item-meta">${metaText}</span>`;
          row.addEventListener("click", () => { selKey = key; render(); });
          row.addEventListener("dblclick", () => {
            if (mode === "load" && !empty && key !== "new") finish(key);
            else if (mode === "save" && key !== "auto") finish(key === "new" ? nextAppendIndex() : key);
          });
          list.appendChild(row);
        };

        const badgeOf = (slot: SaveSlot) => {
          const isGd = (slot.summary.campaign ?? slot.state.campaign) === "gaiden";
          return isGd
            ? `<span style="display:inline-block;padding:1px 6px;margin-right:6px;border-radius:4px;font-size:11px;font-weight:700;background:#7c3a14;color:#ffe7c2;vertical-align:1px;">外传</span>`
            : `<span style="display:inline-block;padding:1px 6px;margin-right:6px;border-radius:4px;font-size:11px;font-weight:700;background:#1e4a73;color:#d8eeff;vertical-align:1px;">本篇</span>`;
        };

        if (cachedAuto && mode !== "save") {
          const s = cachedAuto.summary;
          addRow("auto", `${badgeOf(cachedAuto)}自动 · ${fmtSaveHeroName(s)}`, `${s.dateStr} · ${fmtSavePortName(s)}`);
        }

        const displayCount = Math.max(cachedSlots.length, mode === "save" ? 1 : 0);
        for (let i = 0; i < displayCount; i++) {
          const slot = cachedSlots[i];
          if (!slot && mode === "load") continue;
          if (!slot && mode === "manage" && i >= 10) continue;
          if (!slot) {
            addRow(i, `槽位 ${i + 1}`, "空", true);
          } else {
            const s = slot.summary;
            addRow(i, `${badgeOf(slot)}槽位 ${i + 1} · ${fmtSaveHeroName(s)}`, `${s.dateStr} · ${fmtSavePortName(s)}`);
          }
        }

        if (canSave()) {
          addRow("new", `+ 槽位 ${nextAppendIndex() + 1}`, "新建", false);
        }

        if (list.childElementCount === 0) {
          const emptyBox = document.createElement("div");
          emptyBox.className = "uw2-item-meta";
          emptyBox.style.padding = "12px 4px";
          emptyBox.textContent = "暂无存档";
          list.appendChild(emptyBox);
        }
        left.appendChild(list);

        const right = document.createElement("div");
        right.className = "uw2-pane";
        const rt = document.createElement("div");
        rt.className = "uw2-pane-title";
        rt.textContent = "详情";
        right.appendChild(rt);

        const box = document.createElement("div");
        box.className = "uw2-action-box";

        const curSlot: SaveSlot | null = selKey === "auto"
          ? cachedAuto
          : selKey === "new"
            ? null
            : (cachedSlots[selKey] ?? null);

        if (mode !== "save" && this.bridge.onPreviewSlot) {
          const previewKey = curSlot
            ? `${curSlot.summary.campaign ?? curSlot.state?.campaign ?? "uw2"}:${curSlot.summary.portId}`
            : "";
          if (previewKey !== lastPreviewKey) {
            lastPreviewKey = previewKey;
            this.bridge.onPreviewSlot(curSlot);
          }
        }

        if (selKey === "new") {
          const idx = nextAppendIndex();
          box.innerHTML = `<div class="uw2-detail-title">槽位 ${idx + 1}</div>`;
          const btn = document.createElement("button");
          btn.className = "uw2-btn uw2-btn-primary";
          btn.style.alignSelf = "flex-start";
          btn.textContent = "保存";
          btn.addEventListener("click", () => { void handleSaveToSlot(idx); });
          box.appendChild(btn);
        } else if (!curSlot) {
          const idx = typeof selKey === "number" ? selKey : 0;
          box.innerHTML = `<div class="uw2-detail-title">槽位 ${idx + 1}</div><div class="uw2-detail-sub">空槽位</div>`;
          if (canSave()) {
            const btn = document.createElement("button");
            btn.className = "uw2-btn uw2-btn-primary";
            btn.style.alignSelf = "flex-start";
            btn.textContent = "保存";
            btn.addEventListener("click", () => { void handleSaveToSlot(idx); });
            box.appendChild(btn);
          }
        } else {
          const s = curSlot.summary;
          const label = selKey === "auto" ? "自动存档" : `槽位 ${selKey + 1}`;
          const savedTime = formatSavedAt(s.savedAt);
          const campLabel = (s.campaign ?? curSlot.state.campaign) === "gaiden" ? "外传 · 1525" : "本篇 · 1521";
          box.innerHTML =
            `<div class="uw2-detail-title">${label} · ${fmtSaveHeroName(s)}</div>` +
            `<div class="uw2-kv-row"><span class="uw2-kv-label">篇章</span><span class="uw2-kv-val">${campLabel}</span></div>` +
            `<div class="uw2-kv-row"><span class="uw2-kv-label">日期</span><span class="uw2-kv-val">${s.dateStr}</span></div>` +
            `<div class="uw2-kv-row"><span class="uw2-kv-label">港口</span><span class="uw2-kv-val">${fmtSavePortName(s)}</span></div>` +
            `<div class="uw2-kv-row"><span class="uw2-kv-label">资金</span><span class="uw2-item-price">金块 ${Math.trunc(s.money / 10000)} · 金币 ${(s.money % 10000).toLocaleString("zh-CN")}</span></div>` +
            (savedTime ? `<div class="uw2-kv-row"><span class="uw2-kv-label">保存</span><span class="uw2-kv-val">${savedTime}</span></div>` : "");

          const actRow = document.createElement("div");
          actRow.style.cssText = "display:flex;gap:10px;flex-wrap:wrap;margin-top:6px;";

          if (mode === "load") {
            const warmupLocked = isDomTitleEntryLocked();
            const loadBtn = document.createElement("button");
            loadBtn.className = "uw2-btn uw2-btn-primary";
            loadBtn.textContent = warmupLocked ? "等待着色器预热…" : "读取";
            loadBtn.disabled = warmupLocked;
            if (warmupLocked) loadBtn.title = "正在编译着色器与初始化资源，就绪后即可读取";
            loadBtn.addEventListener("click", () => {
              if (!isDomTitleEntryLocked()) finish(selKey as number | "auto");
            });
            actRow.appendChild(loadBtn);
          } else if (mode === "manage" && this.bridge.loadFromSlot && (typeof selKey === "number" || selKey === "auto")) {
            const key = selKey;
            const itemLabel = key === "auto" ? "自动存档" : `槽位 ${key + 1}`;
            const warmupLocked = isDomTitleEntryLocked();
            const canLoad = !this.bridge.canLoadCurrent || this.bridge.canLoadCurrent();
            const loadBtn = document.createElement("button");
            loadBtn.className = "uw2-btn uw2-btn-primary";
            loadBtn.textContent = !canLoad && warmupLocked ? "等待着色器预热…" : "读取";
            loadBtn.disabled = !canLoad;
            if (!canLoad) {
              loadBtn.title = warmupLocked
                ? "正在编译着色器与初始化资源，就绪后即可读取"
                : "请先返回主界面或结束当前对话/战斗后再读档";
            }
            loadBtn.addEventListener("click", async () => {
              if (busy || !this.bridge.loadFromSlot) return;
              busy = true;
              try {
                if (canSave()) {
                  const ok = await runDomYesNo(
                    `确定读取「${itemLabel} · ${s.heroName || "主角 #" + (s.heroId + 1)} (${s.dateStr})」吗？当前未保存的进度将会丢失。`,
                    "确认读取",
                    "取消",
                    undefined,
                    { title: "读取确认" },
                  );
                  if (!ok || settled) return;
                }
                const ok = await this.bridge.loadFromSlot(key, curSlot);
                if (ok) finish(null);
              } catch (e: any) {
                notice = "读取失败：" + (e?.message ?? e);
                render();
              } finally {
                busy = false;
              }
            });
            actRow.appendChild(loadBtn);
          }

          if (canSave() && typeof selKey === "number") {
            const idx = selKey;
            const saveBtn = document.createElement("button");
            saveBtn.className = mode === "save" ? "uw2-btn uw2-btn-primary" : "uw2-btn";
            saveBtn.textContent = "覆盖";
            saveBtn.addEventListener("click", () => { void handleSaveToSlot(idx); });
            actRow.appendChild(saveBtn);
          }

          if (typeof selKey === "number" || selKey === "auto") {
            const key = selKey;
            const itemLabel = key === "auto" ? "自动存档" : `槽位 ${key + 1}`;
            const expBtn = document.createElement("button");
            expBtn.className = "uw2-btn";
            expBtn.textContent = "导出 JSON";
            expBtn.addEventListener("click", async () => {
              try {
                const text = await this.bridge.exportJson(key);
                const fileName = key === "auto" ? "uw2-auto-save.json" : `uw2-slot-${key + 1}.json`;
                const status = await exportText(this.bridge, fileName, text);
                notice = status === "canceled" ? "已取消导出" : `已导出 ${fileName}`;
                this.bridge.onToast(notice);
                render();
              } catch (e: any) {
                notice = "导出失败：" + (e?.message ?? e);
                render();
              }
            });
            actRow.appendChild(expBtn);

            const delBtn = document.createElement("button");
            delBtn.className = "uw2-btn uw2-btn-danger";
            delBtn.textContent = "删除";
            delBtn.addEventListener("click", async () => {
              if (busy) return;
              busy = true;
              try {
                const ok = await runDomYesNo(
                  `确定删除「${itemLabel} · ${s.heroName || "主角 #" + (s.heroId + 1)} (${s.dateStr})」吗？`,
                  "确认删除",
                  "取消",
                  undefined,
                  { title: "删除确认", yesDanger: true },
                );
                if (!ok || settled) return;
                const backup = JSON.parse(JSON.stringify(curSlot)) as SaveSlot;
                await this.bridge.deleteSlot(key, backup);
                lastDeleted = { key, slot: backup, label: itemLabel };
                notice = `已删除${itemLabel}`;
                this.bridge.onToast(notice);
                await reloadData(true);
              } catch (e: any) {
                notice = "删除失败：" + (e?.message ?? e);
                await reloadData(false);
              } finally {
                busy = false;
              }
            });
            actRow.appendChild(delBtn);
          }

          box.appendChild(actRow);
        }

        right.appendChild(box);
        split.append(left, right);
        h.body.appendChild(split);
      });

      unsubEntryLock = subscribeTitleEntryLock(() => {
        if (!settled) render();
      });
      void reloadData(true);
    });
  }
}
