// ui/modal_base/navigation.ts — 等待继续、页签与列表键盘导航
import { findEditableTarget } from "../edit_context_menu.ts";
import { pushModalLock, isDialogInputCovered, popModalLock } from "./stack.ts";

/** 统一等待玩家推进对话（舞台或对话卡内任意左/右键，或 Enter / Space / Esc；在点击完成时推进，避免尾随事件穿透到后续弹窗） */
export function waitDomContinue(opts?: { stage?: HTMLElement | null }): Promise<void> {
  return new Promise(resolve => {
    pushModalLock();
    const scope: HTMLElement | Window = opts?.stage ?? document.getElementById("uw2-stage") ?? window;
    let settled = false;
    let leftDown = false;
    let rightDown = false;
    const isBlocked = isDialogInputCovered;
    let touch: { id: number; x: number; y: number; time: number; valid: boolean } | null = null;
    const resetGesture = () => { touch = null; leftDown = false; rightDown = false; };
    const onHidden = () => { if (document.hidden) resetGesture(); };
    const finish = () => {
      if (settled) return;
      settled = true;
      scope.removeEventListener("mousedown", onMouseDown as EventListener, true);
      scope.removeEventListener("click", onClick as EventListener, true);
      scope.removeEventListener("touchstart", onTouchStart as EventListener, true);
      scope.removeEventListener("touchmove", onTouchMove as EventListener, true);
      scope.removeEventListener("touchend", onTouchEnd as EventListener, true);
      scope.removeEventListener("touchcancel", onTouchCancel as EventListener, true);
      window.removeEventListener("blur", resetGesture);
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("mouseup", onMouseUp, true);
      window.removeEventListener("contextmenu", onContextMenu, true);
      window.removeEventListener("keydown", onKey, true);
      popModalLock();
      resolve();
    };
    // Own the entire stage gesture, including the canvas whose input adapter disables synthetic clicks.
    // A press begun elsewhere, a drag (even back to its start), a hold or two fingers is not "continue".
    const consumeTouch = (e: TouchEvent) => { e.preventDefault(); e.stopImmediatePropagation(); };
    const onTouchStart = (e: TouchEvent) => {
      if (touch) { touch.valid = false; consumeTouch(e); return; }
      if (isBlocked() || (e.target as Element | null)?.closest?.("button,a,input,textarea,select,[contenteditable=true]")) return;
      const p = e.changedTouches[0];
      if (!p) return;
      touch = { id: p.identifier, x: p.clientX, y: p.clientY, time: e.timeStamp, valid: e.touches.length === 1 };
      consumeTouch(e);
    };
    const onTouchMove = (e: TouchEvent) => {
      if (!touch) return;
      const p = Array.from(e.touches).find(p => p.identifier === touch!.id);
      if (!p || e.touches.length !== 1 || Math.hypot(p.clientX - touch.x, p.clientY - touch.y) > 12) touch.valid = false;
      consumeTouch(e);
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (!touch) return;
      const p = Array.from(e.changedTouches).find(p => p.identifier === touch!.id);
      const advance = !isBlocked() && touch.valid && e.touches.length === 0 && !!p
        && Math.hypot(p.clientX - touch.x, p.clientY - touch.y) <= 12 && e.timeStamp - touch.time < 460;
      if (!e.touches.length) touch = null;
      consumeTouch(e);
      if (advance) finish();
    };
    const onTouchCancel = (e: TouchEvent) => { if (touch) { resetGesture(); consumeTouch(e); } };
    const onMouseDown = (e: MouseEvent) => {
      if (isBlocked()) return;
      if (e.button === 0) {
        leftDown = true;
        rightDown = false;
        e.preventDefault();
        e.stopPropagation();
      } else if (e.button === 2) {
        if (findEditableTarget(e.target)) return;
        rightDown = true;
        leftDown = false;
        e.preventDefault();
        e.stopPropagation();
      }
    };
    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 0 && leftDown) {
        setTimeout(() => { leftDown = false; }, 0);
      }
    };
    const onClick = (e: MouseEvent) => {
      if (isBlocked() || !leftDown) return;
      leftDown = false;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      finish();
    };
    const onContextMenu = (e: MouseEvent) => {
      if (touch || (e as PointerEvent).pointerType === "touch") { e.preventDefault(); return; }
      if (isBlocked() || findEditableTarget(e.target)) return;
      if (!rightDown && scope instanceof HTMLElement && e.target instanceof Node && !scope.contains(e.target)) return;
      rightDown = false;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      finish();
    };
    const onKey = (e: KeyboardEvent) => {
      if (isBlocked()) return;
      if (e.key === "Enter" || e.key === " " || e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        finish();
      }
    };
    scope.addEventListener("mousedown", onMouseDown as EventListener, true);
    scope.addEventListener("click", onClick as EventListener, true);
    const captureTouch = { capture: true, passive: false };
    scope.addEventListener("touchstart", onTouchStart as EventListener, captureTouch);
    scope.addEventListener("touchmove", onTouchMove as EventListener, captureTouch);
    scope.addEventListener("touchend", onTouchEnd as EventListener, captureTouch);
    scope.addEventListener("touchcancel", onTouchCancel as EventListener, captureTouch);
    window.addEventListener("blur", resetGesture);
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("mouseup", onMouseUp, true);
    window.addEventListener("contextmenu", onContextMenu, true);
    window.addEventListener("keydown", onKey, true);
  });
}

export interface DomModalHandle {
  backdrop: HTMLElement;
  modal: HTMLElement;
  header: HTMLElement;
  headerRight: HTMLElement;
  titleEl: HTMLElement;
  body: HTMLElement;
  close: () => void;
}

/** 取得原版 GRAPH.DAT 建筑内景插图 URL（含殖民地清真寺 #0x14 判定） */
export function getGraphArtUrl(c: any, picId: number): string | null {
  const art = c?.art;
  if (!art?.graphEntry) return null;
  const entry = art.graphEntry("GRAPH.DAT", picId);
  return entry ? `${art.baseUrl}/${entry.path}` : null;
}

export function getBuildingArtUrl(c: any, buildingKind: number, portScene?: any): string | null {
  if (!Number.isInteger(buildingKind) || buildingKind < 0 || buildingKind > 11) return null;
  const isMosque = buildingKind === 10 && Boolean(portScene?.colonyChurch?.());
  const bldArtId = isMosque ? 14 : buildingKind;
  const fromBld = c?.art?.buildingUrl?.(bldArtId);
  if (fromBld) return fromBld;
  const picId = isMosque ? 0x14 : buildingKind + 6;
  return getGraphArtUrl(c, picId);
}

/** 在弹窗顶部挂载「建筑插画 + 页签工具列」一体横幅，返回页签容器 toolbar */
export function mountBuildingBanner(modal: HTMLElement, body: HTMLElement, artUrl: string | null): HTMLElement {
  if (!artUrl) {
    const toolbar = document.createElement("div");
    toolbar.className = "uw2-modal-toolbar";
    modal.insertBefore(toolbar, body);
    return toolbar;
  }
  const banner = document.createElement("div");
  banner.className = "uw2-bld-banner";
  const img = document.createElement("img");
  img.className = "uw2-bld-art";
  img.src = artUrl;
  const main = document.createElement("div");
  main.className = "uw2-bld-banner-main";
  const toolbar = document.createElement("div");
  toolbar.className = "uw2-bld-banner-tabs";
  main.appendChild(toolbar);
  banner.append(img, main);
  modal.insertBefore(banner, body);
  return toolbar;
}

export interface TabButtonSpec {
  key: string | number;
  label: string;
  active: boolean;
  disabled?: boolean;
  className?: string;
  onClick: () => void;
}

const syncedTabsMap = new WeakMap<
  HTMLElement,
  { keys: string[]; buttons: HTMLButtonElement[]; handlers: Array<() => void> }
>();

export function syncTabButtons(
  container: HTMLElement,
  specs: readonly TabButtonSpec[],
  insertBefore: Node | null = null,
): HTMLButtonElement[] {
  const prev = syncedTabsMap.get(container);
  const nextKeys = specs.map(s => `${String(s.key)}\0${s.className ?? "uw2-btn uw2-tab-btn"}`);
  const canReuse =
    !!prev &&
    prev.keys.length === nextKeys.length &&
    prev.keys.every((k, i) => k === nextKeys[i]) &&
    prev.buttons.every(btn => btn.isConnected && btn.parentNode === container);

  if (canReuse && prev) {
    specs.forEach((spec, i) => {
      const btn = prev.buttons[i];
      if (btn.textContent !== spec.label) btn.textContent = spec.label;
      btn.disabled = !!spec.disabled;
      btn.classList.toggle("active", spec.active);
      btn.setAttribute("aria-pressed", String(spec.active));
      prev.handlers[i] = spec.onClick;
    });
    return prev.buttons;
  }

  if (prev) {
    for (const oldBtn of prev.buttons) {
      if (oldBtn.parentNode === container) oldBtn.remove();
    }
  } else if (!insertBefore) {
    container.replaceChildren();
  }

  const handlers = specs.map(s => s.onClick);
  const buttons = specs.map((spec, i) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = spec.className ?? "uw2-btn uw2-tab-btn";
    if (spec.active) btn.classList.add("active");
    btn.disabled = !!spec.disabled;
    btn.textContent = spec.label;
    btn.setAttribute("aria-pressed", String(spec.active));
    btn.addEventListener("click", () => { handlers[i]?.(); });
    container.insertBefore(btn, insertBefore);
    return btn;
  });

  syncedTabsMap.set(container, { keys: nextKeys, buttons, handlers });
  return buttons;
}

export const modalNavState = new WeakMap<HTMLElement, { activeListIdx: number }>();

export function isDomEl(el: unknown): el is HTMLElement {
  return Boolean(el && typeof el === "object" && typeof (el as HTMLElement).tagName === "string");
}

export function isEditableControl(el: EventTarget | null): boolean {
  if (!el || typeof el !== "object") return false;
  const tag = (el as Partial<HTMLElement>).tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || Boolean((el as Partial<HTMLElement>).isContentEditable);
}

/** 绑定数字输入框与滑块的联动逻辑：输入过程中绝不覆写正在编辑的输入框，仅在失焦/提交/滑块与步进操作时夹紧回填 */
export function bindNumericDraftPair(opts: {
  input: HTMLInputElement;
  slider: HTMLInputElement;
  min: number;
  max: number;
  fallback?: number;
  onChange: (clamped: number) => void;
}): (next: number) => void {
  const { input, slider, min, max, fallback = min, onChange } = opts;
  const clampNum = (v: number) => Math.max(min, Math.min(max, Math.trunc(Number.isFinite(v) ? v : fallback)));
  const applyExact = (next: number, writeInput: boolean) => {
    const clamped = clampNum(next);
    if (writeInput) input.value = String(clamped);
    slider.value = String(clamped);
    onChange(clamped);
  };
  input.addEventListener("input", () => {
    const raw = input.value.trim();
    if (!raw) return;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return;
    applyExact(parsed, false);
  });
  const commitInput = () => {
    const raw = input.value.trim();
    const parsed = raw === "" ? fallback : Number(raw);
    applyExact(Number.isFinite(parsed) ? parsed : fallback, true);
  };
  input.addEventListener("change", commitInput);
  input.addEventListener("blur", commitInput);
  slider.addEventListener("input", () => applyExact(Number(slider.value), true));
  return (next: number) => applyExact(next, true);
}

function isListEditable(el: Element | null): boolean {
  if (!isDomEl(el)) return false;
  return isEditableControl(el);
}

function getDomAttr(el: HTMLElement, name: string): string | null {
  if (typeof el.getAttribute === "function") return el.getAttribute(name);
  const raw = (el as any).attributes?.[name];
  return raw !== undefined ? String(raw) : null;
}

function revealElementInView(el: HTMLElement | null): void {
  if (!el || typeof (el as any).scrollIntoView !== "function") return;
  (el as any).scrollIntoView({ block: "nearest", inline: "nearest" });
}

function getNavigableListItems(list: HTMLElement): HTMLButtonElement[] {
  return Array.from(list.children ?? []).filter((ch): ch is HTMLButtonElement => {
    if (!isDomEl(ch) || !ch.classList) return false;
    const isItem = ch.classList.contains("uw2-row-card")
      || ch.classList.contains("uw2-tut-item")
      || (typeof ch.hasAttribute === "function" ? ch.hasAttribute("data-uw2-nav-item") : getDomAttr(ch, "data-uw2-nav-item") !== null);
    return isItem && !(ch as HTMLButtonElement).disabled;
  });
}

export function getNavigableLists(root: HTMLElement): HTMLElement[] {
  if (typeof root.querySelectorAll !== "function") return [];
  const candidates = Array.from(
    root.querySelectorAll<HTMLElement>(".uw2-list-col, .uw2-tut-list, [data-uw2-nav-list]"),
  );
  return candidates.filter(el => {
    if (!el || el.hidden || (typeof el.closest === "function" && el.closest("[hidden]"))) return false;
    if (typeof getComputedStyle === "function" && getComputedStyle(el).display === "none") return false;
    return getNavigableListItems(el).length > 0;
  });
}

function getListNavMode(list: HTMLElement): "select" | "focus" {
  if (list.dataset?.uw2NavMode === "focus") return "focus";
  if (list.dataset?.uw2NavMode === "select") return "select";
  const hasSelected = Array.from(list.children ?? []).some(ch =>
    isDomEl(ch) && ch.classList && (
      ch.classList.contains("selected")
      || ch.classList.contains("active")
      || getDomAttr(ch, "aria-selected") === "true"
    ),
  );
  return hasSelected ? "select" : "focus";
}

function findActiveItemInList(items: HTMLButtonElement[], mode: "select" | "focus"): number {
  if (mode === "select") {
    const selIdx = items.findIndex(el =>
      el.classList.contains("selected")
      || el.classList.contains("active")
      || getDomAttr(el, "aria-selected") === "true",
    );
    if (selIdx >= 0) return selIdx;
  } else {
    const focIdx = items.findIndex(el => el.classList.contains("focused"));
    if (focIdx >= 0) return focIdx;
  }
  const active = document.activeElement;
  if (isDomEl(active) && active.tagName === "BUTTON") {
    const idx = items.indexOf(active as HTMLButtonElement);
    if (idx >= 0) return idx;
  }
  return -1;
}

function syncLiveListAfterStep(
  modal: HTMLElement,
  targetListIdx: number,
  fallbackRowIdx: number,
  mode: "select" | "focus",
  shouldFocus: boolean,
): void {
  const liveLists = getNavigableLists(modal);
  if (!liveLists.length) return;
  const listIdx = Math.max(0, Math.min(targetListIdx, liveLists.length - 1));
  const liveList = liveLists[listIdx];
  const liveItems = getNavigableListItems(liveList);
  if (!liveItems.length) return;
  let activeEl: HTMLButtonElement | undefined;
  if (mode === "select") {
    activeEl = liveItems.find(el =>
      el.classList.contains("selected")
      || el.classList.contains("active")
      || getDomAttr(el, "aria-selected") === "true",
    );
  } else {
    activeEl = liveItems.find(el => el.classList.contains("focused"));
  }
  if (!activeEl) {
    activeEl = liveItems[Math.max(0, Math.min(fallbackRowIdx, liveItems.length - 1))];
  }
  if (!activeEl) return;
  if (shouldFocus && !isListEditable(document.activeElement) && typeof activeEl.focus === "function") {
    activeEl.focus({ preventScroll: true });
  }
  revealElementInView(activeEl);
}

/** 使用上下方向键或 W/S 在当前弹窗的活跃列表间上下选中、维持焦点并确保选中项始终滚入可视区域 */
export function handleModalListVerticalKey(root: HTMLElement, e: KeyboardEvent): boolean {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return false;
  if (root.dataset?.noListNav === "1") return false;
  if (isListEditable(e.target as Element | null) || isListEditable(document.activeElement)) return false;

  const lists = getNavigableLists(root);
  if (!lists.length) return false;

  let st = modalNavState.get(root);
  if (!st) {
    st = { activeListIdx: 0 };
    modalNavState.set(root, st);
  }

  let targetListIdx = Math.max(0, Math.min(st.activeListIdx, lists.length - 1));
  const activeEl = document.activeElement;
  if (isDomEl(activeEl) && typeof activeEl.closest === "function") {
    const focusContainer = activeEl.closest<HTMLElement>(".uw2-list-col, .uw2-tut-list, [data-uw2-nav-list]");
    if (focusContainer) {
      const idx = lists.indexOf(focusContainer);
      if (idx >= 0) {
        targetListIdx = idx;
        st.activeListIdx = idx;
      }
    }
  }

  const list = lists[targetListIdx];
  const items = getNavigableListItems(list);
  if (!items.length) return false;
  const mode = getListNavMode(list);

  if (e.key === "Enter" && mode === "focus") {
    if (isDomEl(activeEl) && activeEl.tagName === "BUTTON" && typeof activeEl.closest === "function"
      && activeEl.closest(".uw2-modal") === root && !items.includes(activeEl as HTMLButtonElement)) {
      return false;
    }
    const curIdx = findActiveItemInList(items, "focus");
    if (curIdx >= 0 && document.activeElement !== items[curIdx]) {
      e.preventDefault();
      e.stopImmediatePropagation?.();
      items[curIdx].click();
      return true;
    }
    return false;
  }

  const delta = (e.key === "ArrowUp" || e.code === "KeyW" || e.key === "w" || e.key === "W") ? -1
    : (e.key === "ArrowDown" || e.code === "KeyS" || e.key === "s" || e.key === "S") ? 1
    : 0;
  if (delta === 0) return false;

  const curIdx = findActiveItemInList(items, mode);
  const nextIdx = curIdx < 0
    ? (delta > 0 ? 0 : items.length - 1)
    : (curIdx + delta + items.length) % items.length;
  const targetBtn = items[nextIdx];
  if (!targetBtn) return false;

  e.preventDefault();
  e.stopImmediatePropagation?.();

  if (mode === "focus") {
    for (const b of items) b.classList.toggle("focused", b === targetBtn);
    if (typeof targetBtn.focus === "function") targetBtn.focus({ preventScroll: true });
    revealElementInView(targetBtn);
    return true;
  }

  st.activeListIdx = targetListIdx;
  targetBtn.click();
  syncLiveListAfterStep(root, targetListIdx, nextIdx, "select", true);
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(() => syncLiveListAfterStep(root, targetListIdx, nextIdx, "select", false));
  }
  return true;
}

/** 使用左右方向键或 A/D 在当前弹窗标签栏间循环切换，跳过输入控件与不可用页签 */
export function handleModalTabArrowKey(root: HTMLElement, e: KeyboardEvent): boolean {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return false;
  const delta = (e.key === "ArrowLeft" || e.code === "KeyA") ? -1
    : (e.key === "ArrowRight" || e.code === "KeyD") ? 1
    : 0;
  if (delta === 0) return false;
  if (root.dataset.noTabArrows === "1") return false;
  const isEditable = (el: Element | null): boolean => isListEditable(el);
  if (isEditable(e.target as Element | null) || isEditable(document.activeElement)) return false;
  const bar = root.querySelector<HTMLElement>(".uw2-bld-banner-tabs, .uw2-modal-toolbar, .uw2-tabs");
  if (!bar) return false;
  const btns = Array.from(bar.querySelectorAll<HTMLButtonElement>(".uw2-tab-btn:not(:disabled)"));
  if (btns.length < 2) return false;
  const cur = btns.findIndex(b => b.classList.contains("active"));
  if (cur < 0) return false;
  const next = (cur + delta + btns.length) % btns.length;
  e.preventDefault();
  e.stopImmediatePropagation();
  btns[next].click();
  return true;
}

export function trapModalTab(modal: HTMLElement, e: KeyboardEvent): boolean {
  if (e.key !== "Tab" || e.altKey || e.ctrlKey || e.metaKey) return false;
  const items = Array.from(modal.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea, [tabindex], [contenteditable=true]"))
    .filter(el => el.tabIndex >= 0 && !el.matches(":disabled") && !el.closest("[inert],[hidden]")
      && el.getClientRects().length > 0 && getComputedStyle(el).visibility === "visible");
  const index = items.indexOf(document.activeElement as HTMLElement);
  const next = index < 0 ? (e.shiftKey ? items.length - 1 : 0) : (index + (e.shiftKey ? -1 : 1) + items.length) % items.length;
  e.preventDefault();
  e.stopImmediatePropagation();
  (items[next] || modal).focus();
  return true;
}
