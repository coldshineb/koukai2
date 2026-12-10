// ui/edit_context_menu.ts — 所有文本/数字编辑框右键上下文菜单（复制 / 粘贴 / 剪切 / 清空），并阻止触发关闭弹窗
import { getWebUiScale } from "../platform/ui_scale.ts";

export type EditableControl = HTMLInputElement | HTMLTextAreaElement;

const NON_EDITABLE_INPUT_TYPES = new Set([
  "range",
  "checkbox",
  "radio",
  "button",
  "submit",
  "reset",
  "file",
  "color",
  "hidden",
  "image",
]);

let initialized = false;
let activeMenu: HTMLElement | null = null;
let inMemoryClipboard = "";

export function findEditableTarget(target: EventTarget | null): EditableControl | null {
  if (!target || typeof (target as HTMLElement).closest !== "function") {
    const t = target as Partial<EditableControl> | null;
    if (t && (t.tagName === "TEXTAREA" || t.tagName === "INPUT") && !t.disabled && !t.readOnly) {
      if (t.tagName === "INPUT" && NON_EDITABLE_INPUT_TYPES.has(String((t as HTMLInputElement).type || "text").toLowerCase())) {
        return null;
      }
      return t as EditableControl;
    }
    return null;
  }
  const el = (target as Element).closest("input, textarea") as EditableControl | null;
  if (!el || el.disabled || el.readOnly) return null;
  if (el.tagName === "INPUT") {
    const typ = String((el as HTMLInputElement).type || "text").toLowerCase();
    if (NON_EDITABLE_INPUT_TYPES.has(typ)) return null;
  }
  return el;
}

function readSelectionSlice(el: EditableControl): { start: number; end: number; supportsRange: boolean } {
  if (el.tagName === "INPUT" && String((el as HTMLInputElement).type || "text").toLowerCase() === "number") {
    return { start: 0, end: el.value.length, supportsRange: false };
  }
  try {
    const start = el.selectionStart;
    const end = el.selectionEnd;
    if (typeof start === "number" && typeof end === "number") {
      return { start, end, supportsRange: true };
    }
  } catch {
    // 部分输入类型不支持 selectionStart
  }
  return { start: 0, end: el.value.length, supportsRange: false };
}

async function writeClipboard(text: string): Promise<void> {
  inMemoryClipboard = text;
  const nativeApp = (window as any).uw2App;
  if (typeof nativeApp?.writeClipboardText === "function" && nativeApp.writeClipboardText(text)) {
    return;
  }
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }
  } catch {
    // 回退 execCommand
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0;";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand?.("copy");
    ta.remove();
  } catch {
    // 忽略无剪贴板权限环境
  }
}

async function readClipboard(): Promise<string> {
  const nativeApp = (window as any).uw2App;
  if (typeof nativeApp?.readClipboardText === "function") {
    const txt = String(nativeApp.readClipboardText() || "");
    if (txt) {
      inMemoryClipboard = txt;
      return txt;
    }
  }
  try {
    if (navigator.clipboard?.readText) {
      const txt = await navigator.clipboard.readText();
      if (typeof txt === "string") {
        inMemoryClipboard = txt;
        return txt;
      }
    }
  } catch {
    // 无剪贴板权限时回退内存副本
  }
  return inMemoryClipboard;
}

function emitValueEvents(el: EditableControl, withChange: boolean): void {
  el.dispatchEvent(new Event("input", { bubbles: true }));
  if (withChange) el.dispatchEvent(new Event("change", { bubbles: true }));
}

export function closeEditContextMenu(): void {
  if (activeMenu) {
    activeMenu.remove();
    activeMenu = null;
  }
}

export function showEditContextMenu(el: EditableControl, clientX: number, clientY: number): HTMLElement | null {
  if (typeof document === "undefined" || !document.body) return null;
  closeEditContextMenu();

  const sel = readSelectionSlice(el);
  const val = String(el.value ?? "");
  const hasSelection = sel.supportsRange && sel.end > sel.start;
  const hasValue = val.length > 0;
  const isNumInput = el.tagName === "INPUT" && String((el as HTMLInputElement).type || "").toLowerCase() === "number";

  const menu = document.createElement("div");
  menu.className = "uw2-ctx-menu";
  menu.setAttribute("role", "menu");
  menu.addEventListener("mousedown", e => {
    // 阻止抢夺焦点并防止触发外层点击关闭误判
    e.preventDefault();
    e.stopPropagation();
  });
  menu.addEventListener("contextmenu", e => {
    e.preventDefault();
    e.stopPropagation();
  });

  const addItem = (label: string, disabled: boolean, action: () => void | Promise<void>) => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "uw2-ctx-menu-item";
    item.setAttribute("role", "menuitem");
    item.textContent = label;
    item.disabled = disabled;
    item.addEventListener("click", async e => {
      e.preventDefault();
      e.stopPropagation();
      closeEditContextMenu();
      await action();
    });
    menu.appendChild(item);
  };

  addItem("复制", !hasValue, async () => {
    const clip = hasSelection ? val.slice(sel.start, sel.end) : val;
    await writeClipboard(clip);
    el.focus?.();
  });

  addItem("粘贴", false, async () => {
    const raw = await readClipboard();
    if (!raw) {
      el.focus?.();
      return;
    }
    const text = isNumInput ? raw.replace(/[\s,]+/g, "") : raw;
    el.focus?.();
    if (sel.supportsRange && typeof el.setRangeText === "function") {
      el.setRangeText(text, sel.start, sel.end, "end");
    } else if (sel.supportsRange) {
      el.value = val.slice(0, sel.start) + text + val.slice(sel.end);
      const pos = sel.start + text.length;
      try { el.setSelectionRange?.(pos, pos); } catch { /* ignore */ }
    } else {
      el.value = text;
    }
    emitValueEvents(el, true);
  });

  addItem("剪切", !hasValue, async () => {
    const clip = hasSelection ? val.slice(sel.start, sel.end) : val;
    await writeClipboard(clip);
    el.focus?.();
    if (hasSelection && typeof el.setRangeText === "function") {
      el.setRangeText("", sel.start, sel.end, "start");
    } else if (hasSelection) {
      el.value = val.slice(0, sel.start) + val.slice(sel.end);
      try { el.setSelectionRange?.(sel.start, sel.start); } catch { /* ignore */ }
    } else {
      el.value = "";
    }
    emitValueEvents(el, true);
  });

  addItem("清空", !hasValue, () => {
    el.focus?.();
    el.value = "";
    emitValueEvents(el, false);
  });

  document.body.appendChild(menu);
  activeMenu = menu;

  const s = getWebUiScale() || 1;
  const x = Math.max(6, Math.round(clientX / s));
  const y = Math.max(6, Math.round(clientY / s));
  menu.style.left = `${x}px`;
  menu.style.top = `${y}px`;
  const rect = menu.getBoundingClientRect?.();
  if (rect && rect.width > 0 && rect.height > 0 && typeof window !== "undefined") {
    const vw = window.innerWidth / s;
    const vh = window.innerHeight / s;
    const clampedX = Math.max(6, Math.min(vw - rect.width / s - 6, x));
    const clampedY = Math.max(6, Math.min(vh - rect.height / s - 6, y));
    menu.style.left = `${Math.round(clampedX)}px`;
    menu.style.top = `${Math.round(clampedY)}px`;
  }
  return menu;
}

export function initEditContextMenu(): void {
  if (initialized || typeof window === "undefined") return;
  initialized = true;

  window.addEventListener("contextmenu", e => {
    const ed = findEditableTarget(e.target);
    if (!ed) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    showEditContextMenu(ed, e.clientX || 0, e.clientY || 0);
  }, true);

  window.addEventListener("mousedown", e => {
    if (activeMenu && e.target && !activeMenu.contains(e.target as Node)) {
      closeEditContextMenu();
    }
    if (e.button === 2 && findEditableTarget(e.target)) {
      // 阻止外层弹窗/舞台捕获阶段将编辑框内右键 mousedown 记为关闭操作
      e.stopPropagation();
    }
  }, true);

  window.addEventListener("keydown", e => {
    if (activeMenu && e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      closeEditContextMenu();
    }
  }, true);

  window.addEventListener("scroll", closeEditContextMenu, true);
  window.addEventListener("resize", closeEditContextMenu);
  window.addEventListener("blur", closeEditContextMenu);
}
