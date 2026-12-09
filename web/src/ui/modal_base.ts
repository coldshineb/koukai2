// ui/modal_base.ts — 通用弹窗与基础交互组件库
// 统一管理弹窗栈、头像合成与确认/列表/数值输入窗口。
// 严格遵守：100% 原版游戏文本、支持多层嵌套弹窗 (modalDepth)。
import { extractLeadingSpeakerTag } from "./speaker_names.ts";
import { findEditableTarget } from "./edit_context_menu.ts";

let modalDepth = 0;
const modalStack: HTMLElement[] = [];
let modalId = 0;

export function isDialogInputCovered(): boolean {
  return !!document.querySelector(".uw2-modal-backdrop, .uw2-gaiden-video-overlay, .uw2-gaiden-intro-overlay, .uw2-gaiden-ending-overlay");
}
const composedCache = new Map<string, string>();

const SCROLL_SELECTORS = [
  ".uw2-list-col",
  ".uw2-wharf-grid",
  ".uw2-slot-list",
  ".uw2-pane",
  ".uw2-tut-list",
  ".uw2-tut-tips-list",
  ".uw2-tut-reader",
  ".uw2-exp-list",
  ".uw2-float-body",
  ".uw2-modal-body",
  "[data-uw2-scroll]",
] as const;

interface ScrollSnapshot {
  rootTop: number;
  lists: number[][];
}

function captureScrollSnapshot(root: HTMLElement): ScrollSnapshot {
  return {
    rootTop: root.scrollTop,
    lists: SCROLL_SELECTORS.map(sel =>
      Array.from(root.querySelectorAll<HTMLElement>(sel)).map(el => el.scrollTop),
    ),
  };
}

function restoreScrollSnapshot(root: HTMLElement, snap: ScrollSnapshot, resetSelectors?: readonly string[]): void {
  root.scrollTop = snap.rootTop;
  SCROLL_SELECTORS.forEach((sel, si) => {
    const next = root.querySelectorAll<HTMLElement>(sel);
    if (resetSelectors?.includes(sel)) {
      next.forEach(el => { el.scrollTop = 0; });
      return;
    }
    const arr = snap.lists[si] ?? [];
    for (let i = 0; i < Math.min(arr.length, next.length); i++) {
      next[i].scrollTop = arr[i];
    }
  });
}

function resetScrollSnapshot(root: HTMLElement): void {
  root.scrollTop = 0;
  for (const sel of SCROLL_SELECTORS) {
    root.querySelectorAll<HTMLElement>(sel).forEach(el => {
      el.scrollTop = 0;
    });
  }
}

/** 重绘弹窗内容时自动保留所有清单与滚动区的位置，避免点击项目后跳回顶部 */
export function preserveScroll(root: HTMLElement, fn: () => void, keep = true) {
  const saved = keep ? captureScrollSnapshot(root) : null;
  fn();
  const apply = () => {
    if (saved) restoreScrollSnapshot(root, saved);
    else resetScrollSnapshot(root);
  };
  apply();
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(apply);
}

export interface ScrollMemory {
  attach: (nextRoot: HTMLElement) => void;
  save: () => void;
  run: (viewKey: string, fn: () => void, opts?: { keep?: boolean; resetSelectors?: readonly string[] }) => void;
  clear: () => void;
}

/** 分页签独立的滚动位置记忆；支持通过 save()/attach() 在关闭重开工作台弹窗后继续恢复原位置，新页签固定从顶部开始 */
export function createScrollMemory(initialRoot: HTMLElement | null = null): ScrollMemory {
  const map = new Map<string, ScrollSnapshot>();
  let root: HTMLElement | null = initialRoot;
  let activeKey: string | null = null;
  let seq = 0;

  return {
    attach(nextRoot: HTMLElement) {
      root = nextRoot;
      activeKey = null;
      seq++;
    },
    save() {
      if (root && activeKey !== null) map.set(activeKey, captureScrollSnapshot(root));
    },
    run(viewKey: string, fn: () => void, opts?: { keep?: boolean; resetSelectors?: readonly string[] }) {
      if (root && activeKey !== null) map.set(activeKey, captureScrollSnapshot(root));
      activeKey = viewKey;
      const mySeq = ++seq;
      const curRoot = root;
      fn();
      if (!curRoot) return;
      const snap = opts?.keep === false ? null : map.get(viewKey);
      const apply = () => {
        if (mySeq !== seq || root !== curRoot) return;
        if (snap) restoreScrollSnapshot(curRoot, snap, opts?.resetSelectors);
        else resetScrollSnapshot(curRoot);
      };
      apply();
      if (typeof requestAnimationFrame === "function") requestAnimationFrame(apply);
    },
    clear() {
      map.clear();
      activeKey = null;
      seq++;
    },
  };
}

const COMPOSED_CACHE_MAX = 64;

/** 渲染 5 层拼合随机头像 (part_a..e.png)，缓存命中时同步返回 dataURL */
export function getComposedPortraitCached(type: number, parts: number): string | null {
  const s = Math.max(0, Math.min(6, type & 0xffff));
  return composedCache.get(`${s}_${parts & 0xffff}`) ?? null;
}

export async function getComposedPortraitSrc(art: any, type: number, parts: number): Promise<string | null> {
  if (!art) return null;
  const s = Math.max(0, Math.min(6, type & 0xffff));
  const p = parts & 0xffff;
  const key = `${s}_${p}`;
  if (composedCache.has(key)) return composedCache.get(key)!;

  const layers: [string, number, number][] = [
    ["a", p & 7, 0],
    ["b", (p >> 3) & 7, 33],
    ["c", (p >> 8) & 7, 21],
    ["d", (p >> 6) & 3, 29],
    ["e", (p >> 11) & 7, 45],
  ];
  const imgs = await Promise.all(
    layers.map(async ([k]) => {
      const meta = art.kaoPartSheet?.(k);
      if (!meta) return null;
      const url = `${art.baseUrl}/${meta.path}`;
      return art.getImage?.(url) || (await art.loadImage?.(url).catch(() => null));
    }),
  );
  const metaA = art.kaoPartSheet?.("a");
  const imgA = imgs[0];
  const scale = metaA && imgA ? Math.max(1, Math.min(4, Math.round((imgA.naturalWidth || metaA.w) / metaA.w))) : 1;
  const cw = 64 * scale;
  const ch = 80 * scale;
  const cv = document.createElement("canvas");
  cv.width = cw;
  cv.height = ch;
  const ctx = cv.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#141c2b";
  ctx.fillRect(0, 0, cw, ch);
  ctx.imageSmoothingEnabled = scale > 1;
  for (let i = 0; i < layers.length; i++) {
    const [k, idx, yOff] = layers[i];
    const meta = art.kaoPartSheet?.(k);
    const img = imgs[i];
    if (!meta || !img) continue;
    const scaleX = (img.naturalWidth || meta.w) / meta.w;
    const scaleY = (img.naturalHeight || meta.h) / meta.h;
    ctx.drawImage(
      img,
      idx * meta.tileW * scaleX,
      s * meta.tileH * scaleY,
      meta.tileW * scaleX,
      meta.tileH * scaleY,
      0,
      yOff * scale,
      meta.tileW * scale,
      meta.tileH * scale,
    );
  }
  const dataUrl = scale > 1 ? cv.toDataURL("image/jpeg", 0.92) : cv.toDataURL("image/png");
  if (composedCache.size >= COMPOSED_CACHE_MAX) {
    const oldest = composedCache.keys().next().value;
    if (oldest !== undefined) composedCache.delete(oldest);
  }
  composedCache.set(key, dataUrl);
  return dataUrl;
}

export interface PersonPortraitOptions {
  isGaiden?: boolean;
  personId?: number;
}

/** 渲染任意人物头像（同时支持具名头像 kao_NNN.png 与 5 层拼合随机头像 kao_parts_a..e.png） */
export async function getPersonPortraitSrc(
  art: any,
  rec: Uint8Array,
  opts?: PersonPortraitOptions,
): Promise<string | null> {
  if (!art || !rec || rec.length < 0x32) return null;
  const parts = rec[0x1a] | (rec[0x1b] << 8);
  if (!(rec[0x1b] & 0xc0)) {
    const isGaiden = opts?.isGaiden ?? Boolean(art.hasOverlay);
    let faceId = parts & 0xff;
    if (isGaiden && faceId === 0) {
      if (opts?.personId === 0) faceId = 130;
      else if (opts?.personId === 1) faceId = 131;
      else if (rec[0] === 0 && rec[0x0d] === 0) return null;
    }
    return art.portraitUrl?.(faceId) ?? null;
  }
  return getComposedPortraitSrc(art, rec[0x31] & 15, parts);
}

function clearWorldHeldInputs(): void {
  const fn = (globalThis as { __uw2ClearHeldDirs?: () => void }).__uw2ClearHeldDirs;
  fn?.();
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("uw2:modal-open"));
  }
}

function syncHudInputLock(): void {
  const { dataset } = document.body;
  const locked =
    dataset.uw2Modal === "open" ||
    dataset.uw2DialogChoice === "open" ||
    dataset.uw2WidePrompt === "open" ||
    Boolean(dialogEl);
  if (locked) dataset.uw2HudLocked = "1";
  else delete dataset.uw2HudLocked;
}

export function isWorldInputLocked(): boolean {
  const { uw2Modal, uw2DialogChoice, uw2WidePrompt } = document.body.dataset;
  return uw2Modal === "open" || uw2DialogChoice === "open" || uw2WidePrompt === "open";
}

export function isWidePromptInputLocked(): boolean {
  return document.body.dataset.uw2WidePrompt === "open";
}

export function lockWidePromptInput(): (() => void) | undefined {
  const { dataset } = document.body;
  dataset.uw2WidePrompt = "open";
  syncHudInputLock();
  clearWorldHeldInputs();
  return () => {
    delete dataset.uw2WidePrompt;
    syncHudInputLock();
  };
}

function pushModalLock() {
  modalDepth++;
  document.body.dataset.uw2Modal = "open";
  syncHudInputLock();
  clearWorldHeldInputs();
}

function popModalLock() {
  modalDepth = Math.max(0, modalDepth - 1);
  if (modalDepth === 0) {
    if (document.body.dataset.uw2TitleActive === "1" && !document.querySelector(".uw2-title-screen.dimmed")) {
      document.body.dataset.uw2Modal = "open";
    } else {
      delete document.body.dataset.uw2Modal;
    }
  }
  syncHudInputLock();
}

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

const modalNavState = new WeakMap<HTMLElement, { activeListIdx: number }>();

function isDomEl(el: unknown): el is HTMLElement {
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

function getNavigableLists(root: HTMLElement): HTMLElement[] {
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
function handleModalListVerticalKey(root: HTMLElement, e: KeyboardEvent): boolean {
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

function trapModalTab(modal: HTMLElement, e: KeyboardEvent): boolean {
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

export function createDomModal(opts: {
  title: string;
  size?: "sm" | "md" | "wide";
  cancelable?: boolean;
  closeLabel?: string;
  onCancel?: () => void;
  onBack?: () => boolean;
}): DomModalHandle {
  const previousFocus = document.activeElement as HTMLElement | null;
  pushModalLock();
  const zIndex = 100 + modalDepth * 10;

  const backdrop = document.createElement("div");
  backdrop.className = "uw2-modal-backdrop";
  backdrop.style.zIndex = String(zIndex);

  const modal = document.createElement("div");
  modal.className = `uw2-card uw2-modal ${opts.size ? `uw2-modal-${opts.size}` : ""}`;
  modal.tabIndex = -1;
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  modalNavState.set(modal, { activeListIdx: 0 });

  const trackActiveList = (ev: Event) => {
    const tgt = ev.target;
    if (!isDomEl(tgt) || typeof tgt.closest !== "function") return;
    if (tgt.closest(".uw2-tab-btn")) {
      const st = modalNavState.get(modal);
      if (st) st.activeListIdx = 0;
      return;
    }
    const list = tgt.closest<HTMLElement>(".uw2-list-col, .uw2-tut-list, [data-uw2-nav-list]");
    if (!list || !modal.contains(list)) return;
    const lists = getNavigableLists(modal);
    const idx = lists.indexOf(list);
    if (idx >= 0) {
      const st = modalNavState.get(modal);
      if (st) st.activeListIdx = idx;
    }
  };
  modal.addEventListener("pointerdown", trackActiveList, true);
  modal.addEventListener("focusin", trackActiveList, true);

  const header = document.createElement("div");
  header.className = "uw2-modal-header";

  const titleEl = document.createElement("span");
  titleEl.className = "uw2-modal-title";
  titleEl.textContent = opts.title;
  titleEl.id = `uw2-dialog-title-${++modalId}`;
  modal.setAttribute("aria-labelledby", titleEl.id);

  const headerRight = document.createElement("div");
  headerRight.className = "uw2-modal-header-right";

  const cancelable = opts.cancelable !== false;
  let closed = false;
  const doClose = () => {
    if (closed) return;
    closed = true;
    window.removeEventListener("keydown", onKey, true);
    const idx = modalStack.lastIndexOf(backdrop);
    const wasTop = idx >= 0 && idx === modalStack.length - 1;
    if (idx >= 0) modalStack.splice(idx, 1);
    backdrop.remove();
    popModalLock();
    if (wasTop) {
      const parent = modalStack[modalStack.length - 1];
      if (previousFocus?.isConnected && (!parent || parent.contains(previousFocus))) previousFocus.focus?.({ preventScroll: true });
      else parent?.querySelector<HTMLElement>(".uw2-modal")?.focus?.({ preventScroll: true });
    }
  };

  if (cancelable) {
    const closeBtn = document.createElement("button");
    closeBtn.className = "uw2-btn";
    closeBtn.textContent = opts.closeLabel ?? "关闭";
    closeBtn.addEventListener("click", () => {
      if (!opts.onCancel && opts.onBack?.()) return;
      doClose();
      opts.onCancel?.();
    });
    headerRight.appendChild(closeBtn);
    backdrop.addEventListener("click", e => {
      if (e.target === backdrop && !opts.onBack?.()) { doClose(); opts.onCancel?.(); }
    });
  }

  // 吞掉弹窗挂载瞬间由底层方向盘/画布遗留的抬手幽灵 click，防止未在弹窗内按下就误触列表项
  let sawGestureDownInside = false;
  const markGestureDown = () => { sawGestureDownInside = true; };
  backdrop.addEventListener("pointerdown", markGestureDown, true);
  backdrop.addEventListener("mousedown", markGestureDown, true);
  backdrop.addEventListener("touchstart", markGestureDown, true);
  backdrop.addEventListener("click", e => {
    if (!e.isTrusted) return;
    const pe = e as PointerEvent;
    if (pe.pointerType === "" && e.detail === 0) return;
    if (!sawGestureDownInside) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
    }
  }, true);

  // 原版大航海时代 II 右键返回/关闭手感：在最顶层弹窗内任意处右键即等同 Esc 返回
  const openedAt = performance.now();
  let sawRightDown = false;
  backdrop.addEventListener("mousedown", e => {
    if (e.button === 2 && !findEditableTarget(e.target)) sawRightDown = true;
  }, true);
  backdrop.addEventListener("contextmenu", e => {
    if (findEditableTarget(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    // 忽略前序对话右键尾随过来的 contextmenu，避免刚打开的弹窗闪退
    if (!sawRightDown && performance.now() - openedAt < 180) return;
    sawRightDown = false;
    if (cancelable && modalStack[modalStack.length - 1] === backdrop && !opts.onBack?.()) {
      doClose();
      opts.onCancel?.();
    }
  });

  const onKey = (e: KeyboardEvent) => {
    if (e.isComposing) return;
    if (document.querySelector(".uw2-gaiden-video-overlay, .uw2-gaiden-intro-overlay, .uw2-gaiden-ending-overlay")) return;
    if (modalStack[modalStack.length - 1] !== backdrop) return;
    if (trapModalTab(modal, e)) return;
    if (e.key === "Escape" && cancelable) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (opts.onBack?.()) return;
      doClose();
      opts.onCancel?.();
      return;
    }
    if (handleModalTabArrowKey(modal, e)) {
      const st = modalNavState.get(modal);
      if (st) st.activeListIdx = 0;
      return;
    }
    handleModalListVerticalKey(modal, e);
  };
  window.addEventListener("keydown", onKey, true);

  header.append(titleEl, headerRight);
  const body = document.createElement("div");
  body.className = "uw2-modal-body";
  modal.append(header, body);
  backdrop.appendChild(modal);
  modalStack.push(backdrop);
  document.body.appendChild(backdrop);
  modal.focus?.({ preventScroll: true });

  return { backdrop, modal, header, headerRight, titleEl, body, close: doClose };
}

// ---------------- 1. 菜单弹窗 ----------------
export function runDomMenu(
  items: string[],
  disabledMask: number,
  cancelable: boolean,
  title = "",
  promptText = "",
  portrait?: DomDialogPortrait,
): Promise<number> {
  return new Promise(resolve => {
    let settled = false;
    const done = (v: number) => { if (settled) return; settled = true; h.close(); resolve(v); };

    const h = createDomModal({
      title: title || items[0] || "",
      size: "sm",
      cancelable,
      onCancel: () => done(0xff),
    });

    if (promptText) {
      const box = document.createElement("div");
      box.style.cssText = "padding:8px 10px;border-radius:8px;background:rgba(255,252,242,0.72);border:1px solid rgba(154,119,56,0.26);";
      appendModalPrompt(box, promptText, portrait, "uw2-dialog-text");
      h.body.appendChild(box);
    }

    const list = document.createElement("div");
    list.className = "uw2-list-col";
    list.dataset.uw2NavMode = "focus";
    let firstEnabled: HTMLButtonElement | null = null;
    items.forEach((label, i) => {
      const btn = document.createElement("button");
      btn.className = "uw2-row-card";
      btn.disabled = !!(disabledMask & (1 << i));
      btn.textContent = label;
      btn.addEventListener("click", () => done(i));
      if (!btn.disabled && !firstEnabled) firstEnabled = btn;
      list.appendChild(btn);
    });
    h.body.appendChild(list);
    if (firstEnabled) {
      (firstEnabled as HTMLButtonElement).classList.add("focused");
      (firstEnabled as HTMLButtonElement).focus({ preventScroll: true });
    }
  });
}

export interface DomDialogPortrait {
  art?: any;
  portraitId?: number | null;
  portraitComposed?: { type: number; parts: number } | null;
  portraitUrl?: string | null;
  portraitKind?: "person" | "building";
  speaker?: string | null;
}

function appendModalPrompt(container: HTMLElement, promptText: string, portrait?: DomDialogPortrait, textClass = "uw2-dialog-text") {
  const pc = portrait?.portraitComposed ?? null;
  const pid = portrait?.portraitId ?? null;
  const purl = portrait?.portraitUrl ?? null;
  const isBuilding = portrait?.portraitKind === "building";
  const art = portrait?.art;
  const personUrl = pid !== null && pid >= 0 && pid < 256 ? (art?.portraitUrl?.(pid) ?? null) : null;
  const hasPortrait = !!(pc || personUrl || purl);
  const extracted = extractLeadingSpeakerTag(promptText || "");
  const speakerName = (portrait?.speaker ?? extracted.speaker ?? "").trim();
  const bodyText = extracted.speaker ? extracted.body.trim() : (promptText || "");
  if (!bodyText && !speakerName && !hasPortrait) return;

  const row = document.createElement("div");
  row.className = hasPortrait ? "uw2-modal-prompt-row" : "";

  if (pc && art) {
    const img = document.createElement("img");
    img.className = "uw2-portrait-img";
    const cached = getComposedPortraitCached(pc.type, pc.parts);
    if (cached) img.src = cached;
    else void getComposedPortraitSrc(art, pc.type, pc.parts).then(src => { if (src) img.src = src; });
    row.appendChild(img);
  } else if (personUrl) {
    const img = document.createElement("img");
    img.className = "uw2-portrait-img";
    img.src = personUrl;
    row.appendChild(img);
  } else if (purl) {
    const img = document.createElement("img");
    img.className = isBuilding ? "uw2-portrait-img is-building" : "uw2-portrait-img";
    img.src = purl;
    row.appendChild(img);
  }

  if (speakerName || bodyText) {
    const wrap = document.createElement("div");
    wrap.className = "uw2-modal-prompt-body";
    if (speakerName) {
      const sp = document.createElement("div");
      sp.className = "uw2-dialog-speaker";
      sp.textContent = speakerName;
      wrap.appendChild(sp);
    }
    if (bodyText) {
      const p = document.createElement("div");
      p.className = textClass;
      p.textContent = bodyText;
      wrap.appendChild(p);
    }
    row.appendChild(wrap);
  }
  container.appendChild(row);
}

// ---------------- 2. 确认弹窗 ----------------
export function runDomYesNo(
  promptText: string,
  yesLabel: string,
  noLabel: string,
  portrait?: DomDialogPortrait,
  opts?: { title?: string; yesDanger?: boolean },
): Promise<number> {
  return new Promise(resolve => {
    let settled = false;
    const done = (v: number) => { if (settled) return; settled = true; h.close(); resolve(v); };

    const h = createDomModal({
      title: opts?.title ?? `${yesLabel} / ${noLabel}`,
      size: "sm",
      cancelable: true,
      onCancel: () => done(0),
    });

    appendModalPrompt(h.body, promptText, portrait, "uw2-dialog-text");

    const row = document.createElement("div");
    row.className = "uw2-dialog-actions";
    const noBtn = document.createElement("button");
    noBtn.className = "uw2-btn";
    noBtn.textContent = noLabel;
    noBtn.addEventListener("click", () => done(0));

    const yesBtn = document.createElement("button");
    yesBtn.className = opts?.yesDanger ? "uw2-btn uw2-btn-danger" : "uw2-btn uw2-btn-primary";
    yesBtn.textContent = yesLabel;
    yesBtn.addEventListener("click", () => done(1));

    row.append(noBtn, yesBtn);
    h.body.appendChild(row);
    (opts?.yesDanger ? noBtn : yesBtn).focus();
  });
}

// ---------------- 3. 清单弹窗 ----------------
export function runDomList(title: string, rows: string[], promptText = ""): Promise<number> {
  return new Promise(resolve => {
    let settled = false;
    const done = (v: number) => { if (settled) return; settled = true; h.close(); resolve(v); };

    const h = createDomModal({
      title,
      size: "md",
      cancelable: true,
      onCancel: () => done(-1),
    });

    if (promptText) appendModalPrompt(h.body, promptText);
    const list = document.createElement("div");
    list.className = "uw2-list-col";
    list.dataset.uw2NavMode = "focus";
    let firstBtn: HTMLButtonElement | null = null;
    rows.forEach((txt, i) => {
      const btn = document.createElement("button");
      btn.className = "uw2-row-card";
      btn.textContent = txt;
      btn.addEventListener("click", () => done(i));
      if (!firstBtn) firstBtn = btn;
      list.appendChild(btn);
    });
    h.body.appendChild(list);
    if (firstBtn) {
      (firstBtn as HTMLButtonElement).classList.add("focused");
      (firstBtn as HTMLButtonElement).focus({ preventScroll: true });
    }
  });
}

// ---------------- 4. 数字输入弹窗 ----------------
type DomNumPadOptions = { cancelReturnsNull?: boolean };

export interface SegBtnSpec {
  label: string;
  disabled?: boolean;
  active?: boolean;
  onClick: () => void;
}

/** 轻量连体胶囊分段控制条（避免过多独立白框按钮造成的视觉噪音，类名独立于设置页 .uw2-seg-btn） */
export function createSegGroup(items: SegBtnSpec[], extraClass = ""): { root: HTMLElement; buttons: HTMLButtonElement[] } {
  const root = document.createElement("div");
  root.className = extraClass ? `uw2-stepper ${extraClass}` : "uw2-stepper";
  const buttons: HTMLButtonElement[] = [];
  for (const item of items) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = item.active ? "uw2-stepper-btn active" : "uw2-stepper-btn";
    btn.textContent = item.label;
    btn.disabled = Boolean(item.disabled);
    btn.addEventListener("click", item.onClick);
    root.appendChild(btn);
    buttons.push(btn);
  }
  return { root, buttons };
}

export function runDomNumPad(min: number, max: number, promptText?: string, portrait?: DomDialogPortrait): Promise<number>;
export function runDomNumPad(min: number, max: number, promptText?: string, portrait?: DomDialogPortrait, options?: DomNumPadOptions): Promise<number | null>;
export function runDomNumPad(min: number, max: number, promptText = "", portrait?: DomDialogPortrait, { cancelReturnsNull = false }: DomNumPadOptions = {}): Promise<number | null> {
  return new Promise(resolve => {
    let settled = false;
    const clamp = (v: number) => Math.max(min, Math.min(max, Math.trunc(v || 0)));
    let value = clamp(min);
    const done = (v: number | null) => { if (settled) return; settled = true; h.close(); resolve(v); };

    const h = createDomModal({
      title: "请输入数量",
      size: "sm",
      cancelable: true,
      onCancel: () => done(cancelReturnsNull ? null : min),
    });

    appendModalPrompt(h.body, promptText, portrait, "uw2-dialog-text");

    const input = document.createElement("input");
    input.type = "number";
    input.className = "uw2-amount-input";
    input.min = String(min);
    input.max = String(max);
    input.value = String(value);

    const slider = document.createElement("input");
    slider.type = "range";
    slider.className = "uw2-slider";
    slider.min = String(min);
    slider.max = String(max);
    slider.value = String(value);
    slider.style.width = "100%";

    const sync = bindNumericDraftPair({
      input,
      slider,
      min,
      max,
      fallback: min,
      onChange: clamped => {
        value = clamped;
      },
    });

    const span = max - min;
    const stepDefs: [string, () => void][] = [];
    if (span >= 200) stepDefs.push(["-100", () => sync(value - 100)]);
    if (span >= 20) stepDefs.push(["-10", () => sync(value - 10)]);
    stepDefs.push(["-1", () => sync(value - 1)]);
    stepDefs.push(["+1", () => sync(value + 1)]);
    if (span >= 20) stepDefs.push(["+10", () => sync(value + 10)]);
    if (span >= 200) stepDefs.push(["+100", () => sync(value + 100)]);
    stepDefs.push(["最大", () => sync(max)]);

    const steps = document.createElement("div");
    steps.className = "uw2-step-row";
    const { root: stepCapsule } = createSegGroup(stepDefs.map(([label, onClick]) => ({ label, onClick })));
    steps.appendChild(stepCapsule);

    const actions = document.createElement("div");
    actions.className = "uw2-dialog-actions";
    const okBtn = document.createElement("button");
    okBtn.className = "uw2-btn uw2-btn-primary";
    okBtn.textContent = "确定";
    okBtn.addEventListener("click", () => done(value));
    actions.appendChild(okBtn);

    h.body.append(input, slider, steps, actions);
    input.focus();
    input.select();
  });
}

export function runDomStoryCard(
  art: any,
  graphId: number | null,
  text: string,
  title = "",
  buttonLabel = "继续",
): Promise<void> {
  return new Promise(resolve => {
    let settled = false;
    const onKey = (e: KeyboardEvent) => {
      if (modalStack[modalStack.length - 1] !== h.backdrop) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        e.stopImmediatePropagation();
        done();
      }
    };
    const done = () => {
      if (settled) return;
      settled = true;
      window.removeEventListener("keydown", onKey, true);
      h.close();
      resolve();
    };
    const h = createDomModal({
      title: title || "航海日志",
      size: "md",
      cancelable: true,
      closeLabel: "关闭",
      onCancel: () => done(),
    });
    window.addEventListener("keydown", onKey, true);
    h.modal.addEventListener("click", () => done());
    if (graphId !== null && art) {
      const entry = art.graphEntry?.("GRAPH.DAT", graphId);
      if (entry) {
        const img = document.createElement("img");
        img.src = `${art.baseUrl}/${entry.path}`;
        img.style.cssText = "display:block;width:auto;max-width:100%;height:auto;max-height:min(340px,48vh);margin:0 auto;border-radius:8px;border:1px solid var(--uw2-gold);box-shadow:0 4px 16px rgba(10,18,32,0.22);";
        h.body.appendChild(img);
      }
    }
    const body = document.createElement("div");
    body.style.cssText = "font-size:clamp(15.5px,1vw,20px);line-height:1.75;color:var(--uw2-ink);white-space:pre-wrap;padding:6px 4px;";
    body.textContent = text;
    h.body.appendChild(body);

    const actions = document.createElement("div");
    actions.className = "uw2-dialog-actions";
    const btn = document.createElement("button");
    btn.className = "uw2-btn uw2-btn-primary";
    btn.textContent = buttonLabel;
    btn.addEventListener("click", () => done());
    actions.appendChild(btn);
    h.body.appendChild(actions);
    btn.focus();
  });
}

// ---------------- 5. 现代信息卡片弹窗 (积载/发现物/随身物/皇宫港口表，支持可选插图) ----------------
export function runDomInfoLines(
  title: string,
  lines: string[],
  actionLabels?: string[],
  imageUrl?: string | null,
): Promise<number> {
  return new Promise(resolve => {
    let settled = false;
    const done = (v: number) => { if (settled) return; settled = true; h.close(); resolve(v); };

    const h = createDomModal({
      title,
      size: "md",
      cancelable: true,
      onCancel: () => done(-1),
    });

    const box = document.createElement("div");
    box.className = "uw2-action-box";
    if (imageUrl) {
      const wrap = document.createElement("div");
      wrap.style.cssText = "display:flex;gap:14px;align-items:flex-start;";
      const img = document.createElement("img");
      img.src = imageUrl;
      img.style.cssText = "width:clamp(96px,6.5vw,132px);height:clamp(96px,6.5vw,132px);object-fit:contain;border-radius:8px;border:1px solid var(--uw2-gold);background:#141c2b;flex-shrink:0;";
      const col = document.createElement("div");
      col.style.cssText = "flex:1;min-width:0;display:flex;flex-direction:column;gap:4px;";
      for (const line of lines) {
        const div = document.createElement("div");
        div.style.cssText = "font-size:clamp(15px,0.95vw,18px);line-height:1.6;color:var(--uw2-ink);";
        div.textContent = line || "\u00a0";
        col.appendChild(div);
      }
      wrap.append(img, col);
      box.appendChild(wrap);
    } else {
      for (const line of lines) {
        const div = document.createElement("div");
        div.style.cssText = "font-size:clamp(15px,0.95vw,18px);line-height:1.6;color:var(--uw2-ink);";
        div.textContent = line || "\u00a0";
        box.appendChild(div);
      }
    }
    h.body.appendChild(box);

    if (actionLabels?.length) {
      const row = document.createElement("div");
      row.className = "uw2-dialog-actions";
      actionLabels.forEach((lb, i) => {
        const btn = document.createElement("button");
        btn.className = i === 0 ? "uw2-btn uw2-btn-primary" : "uw2-btn";
        btn.textContent = lb;
        btn.addEventListener("click", () => done(i));
        row.appendChild(btn);
      });
      h.body.appendChild(row);
    }
  });
}

/** 原版消息 #0x38e 把「所持金」与「贡献度」放在同一行，拆成左右栏独立标题 */
export function splitLordHeader(raw: string): [string, string] {
  const parts = raw.trim().split(/\s+/).filter(Boolean);
  return [parts[0] || "所持金", parts[1] || "贡献度"];
}

// ---------------- 6. 现代主公情报弹窗 ----------------
export function runDomLordInfo(data: {
  title: string;
  portraitUrl: string | null;
  heroName?: string;
  bars?: number;
  gold?: number;
  moneyHeader?: string;
  moneyLines: string[];
  fameHeader: string;
  fameLines: { label: string; value: number }[];
  contribHeader?: string;
  nations: { label: string; value: number; rawText: string }[];
}): Promise<void> {
  return new Promise(resolve => {
    const h = createDomModal({ title: data.title, size: "wide", cancelable: true, onCancel: () => resolve() });
    const split = document.createElement("div");
    split.className = "uw2-split";

    const left = document.createElement("div");
    left.className = "uw2-pane";

    const topCard = document.createElement("div");
    topCard.className = "uw2-action-box";
    topCard.style.flexDirection = "row";
    topCard.style.alignItems = "center";
    topCard.style.gap = "14px";
    if (data.portraitUrl) {
      const img = document.createElement("img");
      img.className = "uw2-portrait-img";
      img.src = data.portraitUrl;
      topCard.appendChild(img);
    }
    const mCol = document.createElement("div");
    mCol.style.cssText = "flex:1;min-width:0;display:flex;flex-direction:column;gap:6px;font-size:15px;font-weight:600;";
    if (data.heroName || data.moneyHeader) {
      const mh = document.createElement("div");
      mh.className = "uw2-pane-title";
      mh.textContent = data.heroName || data.moneyHeader || "";
      mCol.appendChild(mh);
    }
    if (typeof data.bars === "number" && typeof data.gold === "number") {
      const kv = document.createElement("div");
      kv.className = "uw2-kv-list";
      for (const [lb, v] of [["金块", data.bars.toLocaleString()], ["金币", data.gold.toLocaleString()]] as const) {
        const r = document.createElement("div");
        r.className = "uw2-kv-row";
        r.innerHTML = `<span class="uw2-kv-label">${lb}</span><span class="uw2-kv-val is-gold">${v}</span>`;
        kv.appendChild(r);
      }
      mCol.appendChild(kv);
    } else {
      for (const ml of data.moneyLines) {
        const d = document.createElement("div");
        d.textContent = ml;
        mCol.appendChild(d);
      }
    }
    topCard.appendChild(mCol);
    left.appendChild(topCard);

    const fameBox = document.createElement("div");
    fameBox.className = "uw2-action-box";
    const fh = document.createElement("div");
    fh.className = "uw2-pane-title";
    fh.textContent = data.fameHeader;
    fameBox.appendChild(fh);
    for (const f of data.fameLines) {
      const row = document.createElement("div");
      row.style.cssText = "display:flex;flex-direction:column;gap:4px;";
      const hdr = document.createElement("div");
      hdr.style.cssText = "display:flex;justify-content:space-between;align-items:baseline;font-size:13.5px;";
      const lbl = document.createElement("span");
      lbl.className = "uw2-kv-label";
      lbl.textContent = f.label;
      const val = document.createElement("span");
      val.className = "uw2-kv-val";
      val.textContent = f.value.toLocaleString();
      hdr.append(lbl, val);
      const track = document.createElement("div");
      track.className = "uw2-bar-track";
      const fill = document.createElement("div");
      fill.className = "uw2-bar-fill";
      fill.style.width = `${Math.min(100, (f.value / 50000) * 100)}%`;
      track.appendChild(fill);
      row.append(hdr, track);
      fameBox.appendChild(row);
    }
    left.appendChild(fameBox);

    const right = document.createElement("div");
    right.className = "uw2-pane";
    const natBox = document.createElement("div");
    natBox.className = "uw2-action-box";
    if (data.contribHeader) {
      const ch = document.createElement("div");
      ch.className = "uw2-pane-title";
      ch.textContent = data.contribHeader;
      natBox.appendChild(ch);
    }
    for (const nat of data.nations) {
      const row = document.createElement("div");
      row.style.cssText = "display:flex;flex-direction:column;gap:4px;";
      const hdr = document.createElement("div");
      hdr.style.cssText = "display:flex;justify-content:space-between;font-size:14px;font-weight:700;";
      const nSpan = document.createElement("span");
      nSpan.textContent = nat.label;
      const vSpan = document.createElement("span");
      vSpan.textContent = nat.rawText;
      vSpan.style.color = nat.value >= 100 ? "#247544" : "#b83d3d";
      hdr.append(nSpan, vSpan);
      const track = document.createElement("div");
      track.className = "uw2-bar-track";
      const fill = document.createElement("div");
      fill.className = `uw2-bar-fill ${nat.value >= 100 ? "green" : "red"}`;
      fill.style.width = `${Math.min(100, (nat.value / 200) * 100)}%`;
      track.appendChild(fill);
      row.append(hdr, track);
      natBox.appendChild(row);
    }
    right.appendChild(natBox);

    split.append(left, right);
    h.body.appendChild(split);
  });
}

// ---------------- 7. 现代航海日志弹窗 ----------------
export function runDomLogBook(title: string, entries: { date: string; text: string }[]): Promise<void> {
  return new Promise(resolve => {
    const h = createDomModal({ title, size: "wide", cancelable: true, onCancel: () => resolve() });
    const list = document.createElement("div");
    list.className = "uw2-list-col";
    for (const e of [...entries].reverse()) {
      const card = document.createElement("div");
      card.className = "uw2-slot-card";
      const d = document.createElement("span");
      d.style.cssText = "font-weight:700;color:#8a5d17;white-space:nowrap;font-size:13px;";
      d.textContent = e.date;
      const t = document.createElement("span");
      t.style.cssText = "flex:1;font-size:14px;color:var(--uw2-ink);";
      t.textContent = e.text;
      card.append(d, t);
      list.appendChild(card);
    }
    h.body.appendChild(list);
  });
}

// ---------------- 8. 现代滑条/开关控制弹窗 (环境设置 / 粮食分配 / 水手比例) ----------------
export interface DomControlRow {
  label: string;
  kind: "toggle" | "slider";
  getValueText: () => string;
  getRatio?: () => number;
  onMinus: () => void | Promise<void>;
  onPlus: () => void | Promise<void>;
}

export function runDomControls(title: string, rows: DomControlRow[]): Promise<void> {
  return new Promise(resolve => {
    const h = createDomModal({ title, size: "md", cancelable: true, onCancel: () => resolve() });
    mountDomControls(h.body, rows);
  });
}

function mountDomControls(root: HTMLElement, rows: DomControlRow[]): void {
  const list = document.createElement("div");
  list.className = "uw2-list-col";

  const render = () => {
    const prevTop = list.scrollTop;
    list.innerHTML = "";
    for (const row of rows) {
      const card = document.createElement("div");
      card.className = "uw2-slot-card";

      const lb = document.createElement("span");
      lb.className = "uw2-slot-title";
      lb.textContent = row.label;

      const ctrl = document.createElement("div");
      ctrl.className = "uw2-step-row";

      if (row.kind === "toggle") {
        const btn = document.createElement("button");
        btn.className = "uw2-btn uw2-btn-primary";
        btn.textContent = row.getValueText();
        btn.addEventListener("click", async () => { await row.onPlus(); render(); });
        ctrl.appendChild(btn);
      } else {
        const bm = document.createElement("button");
        bm.className = "uw2-step-btn";
        bm.textContent = "-";
        bm.addEventListener("click", async () => { await row.onMinus(); render(); });

        const val = document.createElement("span");
        val.className = "uw2-sup-val";
        val.style.minWidth = "78px";
        val.textContent = row.getValueText();

        const bp = document.createElement("button");
        bp.className = "uw2-step-btn";
        bp.textContent = "+";
        bp.addEventListener("click", async () => { await row.onPlus(); render(); });

        ctrl.append(bm, val, bp);
      }
      card.append(lb, ctrl);
      list.appendChild(card);
    }
    list.scrollTop = prevTop;
  };
  render();
  root.appendChild(list);
}

// ---------------- 9. 底部羊皮纸对话栏 (同步 wideDialog) ----------------
let dialogEl: HTMLElement | null = null;
let lastDialogKey = "";
let floatingYesNo: { yesLabel: string; noLabel: string; onPick: (v: number) => void } | null = null;

export interface WideDialogState {
  text: string;
  portraitId?: number | null;
  portraitComposed?: { type: number; parts: number } | null;
  portraitUrl?: string | null;
  eventArtUrl?: string | null;
  portraitKind?: "person" | "building";
  speaker?: string | null;
  waiting?: boolean;
}

export function syncDomDialog(
  art: any,
  d: WideDialogState | null,
) {
  const host = document.getElementById("uw2-overlay");
  if (!host) return;
  const pc = d?.portraitComposed ?? null;
  const purl = d?.portraitUrl ?? null;
  if (!d || (!d.text && !d.speaker && d.portraitId === null && !pc && !purl)) {
    if (dialogEl) { dialogEl.remove(); dialogEl = null; lastDialogKey = ""; }
    syncHudInputLock();
    return;
  }
  const pcKey = pc ? `${pc.type}_${pc.parts}` : "";
  const fyn = floatingYesNo;
  const key = `${d.portraitId ?? ""}|${pcKey}|${purl ?? ""}|${d.portraitKind ?? ""}|${d.speaker ?? ""}|${d.eventArtUrl ?? ""}|${d.waiting ? 1 : 0}|${fyn ? `${fyn.yesLabel}/${fyn.noLabel}` : ""}|${d.text}`;
  if (key === lastDialogKey && dialogEl) {
    syncHudInputLock();
    return;
  }
  lastDialogKey = key;

  if (!dialogEl) {
    dialogEl = document.createElement("div");
    dialogEl.className = "uw2-card uw2-dialog-floating";
    host.appendChild(dialogEl);
  }
  syncHudInputLock();
  dialogEl.classList.toggle("has-actions", !!fyn);
  dialogEl.innerHTML = "";
  if (d.eventArtUrl) {
    const img = document.createElement("img");
    img.className = "uw2-dialog-event-art";
    img.src = d.eventArtUrl;
    img.alt = "";
    dialogEl.appendChild(img);
  }
  if (pc) {
    const img = document.createElement("img");
    img.className = "uw2-portrait-img";
    const cached = getComposedPortraitCached(pc.type, pc.parts);
    if (cached) {
      img.src = cached;
    } else {
      const expectKey = key;
      void getComposedPortraitSrc(art, pc.type, pc.parts).then(src => {
        if (src && lastDialogKey === expectKey) img.src = src;
      });
    }
    dialogEl.appendChild(img);
  } else if (d.portraitId != null && d.portraitId >= 0 && d.portraitId < 256) {
    const url = art?.portraitUrl?.(d.portraitId);
    if (url) {
      const img = document.createElement("img");
      img.className = "uw2-portrait-img";
      img.src = url;
      dialogEl.appendChild(img);
    }
  } else if (purl) {
    const img = document.createElement("img");
    img.className = d.portraitKind === "building" ? "uw2-portrait-img is-building" : "uw2-portrait-img";
    img.src = purl;
    dialogEl.appendChild(img);
  }
  const extracted = extractLeadingSpeakerTag(d.text || "");
  const speakerName = (d.speaker ?? extracted.speaker ?? "").trim();
  const bodyText = extracted.speaker ? extracted.body.trim() : (d.text || "");
  const bodyWrap = document.createElement("div");
  bodyWrap.className = "uw2-dialog-floating-body";
  if (speakerName) {
    const sp = document.createElement("div");
    sp.className = "uw2-dialog-speaker";
    sp.textContent = speakerName;
    bodyWrap.appendChild(sp);
  }
  const txt = document.createElement("div");
  txt.className = "uw2-dialog-floating-text";
  txt.textContent = bodyText;
  bodyWrap.appendChild(txt);
  dialogEl.appendChild(bodyWrap);

  if (fyn) {
    const row = document.createElement("div");
    row.className = "uw2-dialog-actions";
    const noBtn = document.createElement("button");
    noBtn.type = "button";
    noBtn.className = "uw2-btn";
    noBtn.textContent = fyn.noLabel;
    noBtn.addEventListener("click", e => { e.stopPropagation(); fyn.onPick(0); });

    const yesBtn = document.createElement("button");
    yesBtn.type = "button";
    yesBtn.className = "uw2-btn uw2-btn-primary";
    yesBtn.textContent = fyn.yesLabel;
    yesBtn.addEventListener("click", e => { e.stopPropagation(); fyn.onPick(1); });

    row.append(noBtn, yesBtn);
    dialogEl.appendChild(row);
    yesBtn.focus();
  } else if (d.waiting) {
    const next = document.createElement("div");
    next.className = "uw2-dialog-next";
    next.textContent = "▼";
    dialogEl.appendChild(next);
  }
}

/** 直接在底部浮动对话栏内挂载统一「是 / 否」按钮（避免对话与屏中弹窗来回跳变） */
export function runDomFloatingYesNo(scr: any, yesLabel = "是", noLabel = "否"): Promise<number> {
  return new Promise(resolve => {
    let settled = false;
    let sawChoiceDownInside = false;
    document.body.dataset.uw2DialogChoice = "open";
    syncHudInputLock();
    clearWorldHeldInputs();
    const markChoiceDown = () => { sawChoiceDownInside = true; };
    const guardChoiceClick = (e: MouseEvent) => {
      if (!e.isTrusted) return;
      const pe = e as PointerEvent;
      if (pe.pointerType === "" && e.detail === 0) return;
      if (!sawChoiceDownInside) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
      }
    };
    dialogEl?.addEventListener("pointerdown", markChoiceDown, true);
    dialogEl?.addEventListener("mousedown", markChoiceDown, true);
    dialogEl?.addEventListener("touchstart", markChoiceDown, true);
    dialogEl?.addEventListener("click", guardChoiceClick, true);
    const cleanup = () => {
      floatingYesNo = null;
      delete document.body.dataset.uw2DialogChoice;
      syncHudInputLock();
      dialogEl?.removeEventListener("pointerdown", markChoiceDown, true);
      dialogEl?.removeEventListener("mousedown", markChoiceDown, true);
      dialogEl?.removeEventListener("touchstart", markChoiceDown, true);
      dialogEl?.removeEventListener("click", guardChoiceClick, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("contextmenu", onContext, true);
      lastDialogKey = "";
      syncDomDialog(scr?.wideArt, scr?.wideDialog ?? null);
    };
    const finish = (v: number) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(v);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || isDialogInputCovered() || isEditableControl(e.target) || isEditableControl(document.activeElement)) return;
      if (e.key === "Escape" || e.key === "n" || e.key === "N") {
        e.preventDefault(); e.stopImmediatePropagation(); finish(0);
      } else if (e.key === "y" || e.key === "Y") {
        e.preventDefault(); e.stopImmediatePropagation(); finish(1);
      } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        const btns = dialogEl?.querySelectorAll<HTMLButtonElement>(".uw2-dialog-actions button");
        if (btns && btns.length === 2) {
          e.preventDefault(); e.stopImmediatePropagation();
          (document.activeElement === btns[0] ? btns[1] : btns[0]).focus();
        }
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault(); e.stopImmediatePropagation();
        const btns = dialogEl?.querySelectorAll<HTMLButtonElement>(".uw2-dialog-actions button");
        const pickNo = !!(btns && btns.length === 2 && document.activeElement === btns[0]);
        finish(pickNo ? 0 : 1);
      }
    };
    const onContext = (e: MouseEvent) => {
      if (isDialogInputCovered() || findEditableTarget(e.target)) return;
      e.preventDefault(); e.stopImmediatePropagation();
      finish(0);
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("contextmenu", onContext, true);
    floatingYesNo = { yesLabel, noLabel, onPick: finish };
    lastDialogKey = "";
    syncDomDialog(scr?.wideArt, scr?.wideDialog ?? null);
  });
}

/** 通用底部对话提示（显示文本并等待玩家按键/点击；若当前已有居中弹窗打开，则直接在顶层弹窗提示避免被遮挡） */
export async function showWideNotice(
  ctx: any,
  text: string,
  portrait: number | { portraitId?: number | null; portraitUrl?: string | null; portraitKind?: "person" | "building"; speaker?: string | null } | null = null,
) {
  const portraitId = typeof portrait === "number" ? portrait : (portrait?.portraitId ?? null);
  const portraitUrl = portrait && typeof portrait === "object" ? (portrait.portraitUrl ?? null) : null;
  const portraitKind = portrait && typeof portrait === "object" ? portrait.portraitKind : undefined;
  const speaker = portrait && typeof portrait === "object" ? (portrait.speaker ?? null) : null;
  if (document.body?.dataset.uw2Modal === "open") {
    const imgUrl =
      (portraitId !== null && portraitId >= 0 && portraitId < 256 ? (ctx.scr?.wideArt?.portraitUrl?.(portraitId) ?? null) : null) ??
      portraitUrl;
    await runDomInfoLines(speaker || "提示", [text], ["确定"], imgUrl);
    return;
  }
  const { scr, menu } = ctx;
  const prev = scr.wideDialog;
  scr.wideDialog = { text, portraitId, portraitUrl, portraitKind, speaker, waiting: false };
  scr.dirty = true;
  try {
    await menu.waitPrompt();
  } finally {
    scr.wideDialog = prev;
    scr.dirty = true;
  }
}

export interface SafeInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

let cachedSafeInsets: SafeInsets = { top: 0, right: 0, bottom: 0, left: 0 };
let rawAndroidSafe: { top: number; right: number; bottom: number; left: number; density: number } | null = null;
let safeSyncInitialized = false;
const safeInsetListeners = new Set<(insets: SafeInsets) => void>();

function readResolvedCssSafeInsets(): SafeInsets {
  if (typeof getComputedStyle !== "function") {
    return { top: 0, right: 0, bottom: 0, left: 0 };
  }
  const cs = getComputedStyle(document.documentElement);
  const px = (v: string) => {
    const n = parseFloat(v);
    return Number.isFinite(n) && n > 0 ? Math.ceil(n) : 0;
  };
  return {
    top: px(cs.scrollPaddingTop),
    right: px(cs.scrollPaddingRight),
    bottom: px(cs.scrollPaddingBottom),
    left: px(cs.scrollPaddingLeft),
  };
}

function recomputeAndEmitSafeInsets(): SafeInsets {
  const rootStyle = document.documentElement.style;
  let aTop = 0, aRight = 0, aBottom = 0, aLeft = 0;
  if (rawAndroidSafe) {
    const dpr = Math.max(0.5, (typeof window !== "undefined" ? window.devicePixelRatio : 0) || rawAndroidSafe.density || 1);
    aTop = Math.ceil(Math.max(0, rawAndroidSafe.top) / dpr);
    aRight = Math.ceil(Math.max(0, rawAndroidSafe.right) / dpr);
    aBottom = Math.ceil(Math.max(0, rawAndroidSafe.bottom) / dpr);
    aLeft = Math.ceil(Math.max(0, rawAndroidSafe.left) / dpr);
    rootStyle.setProperty("--uw2-android-safe-top", `${aTop}px`);
    rootStyle.setProperty("--uw2-android-safe-right", `${aRight}px`);
    rootStyle.setProperty("--uw2-android-safe-bottom", `${aBottom}px`);
    rootStyle.setProperty("--uw2-android-safe-left", `${aLeft}px`);
  }
  const css = readResolvedCssSafeInsets();
  const next: SafeInsets = {
    top: Math.max(aTop, css.top),
    right: Math.max(aRight, css.right),
    bottom: Math.max(aBottom, css.bottom),
    left: Math.max(aLeft, css.left),
  };
  if (
    next.top !== cachedSafeInsets.top ||
    next.right !== cachedSafeInsets.right ||
    next.bottom !== cachedSafeInsets.bottom ||
    next.left !== cachedSafeInsets.left
  ) {
    cachedSafeInsets = next;
    for (const cb of safeInsetListeners) cb(next);
  }
  return cachedSafeInsets;
}

export function syncAndroidSafeInsets(topPx: number, rightPx: number, bottomPx: number, leftPx: number, density = 1): SafeInsets {
  rawAndroidSafe = {
    top: Number(topPx) || 0,
    right: Number(rightPx) || 0,
    bottom: Number(bottomPx) || 0,
    left: Number(leftPx) || 0,
    density: Number(density) || 1,
  };
  return recomputeAndEmitSafeInsets();
}

export function getSafeInsets(): SafeInsets {
  return { ...cachedSafeInsets };
}

export function onSafeInsetsChange(cb: (insets: SafeInsets) => void): () => void {
  safeInsetListeners.add(cb);
  cb({ ...cachedSafeInsets });
  return () => safeInsetListeners.delete(cb);
}

export function initSafeAreaSync(): SafeInsets {
  if (!safeSyncInitialized) {
    safeSyncInitialized = true;
    const g = window as unknown as Record<string, any>;
    g.__uw2SetSafeInsets = (t: number, r: number, b: number, l: number, d: number) => {
      syncAndroidSafeInsets(t, r, b, l, d);
    };
    window.addEventListener("resize", () => { recomputeAndEmitSafeInsets(); });
  }
  const storage = (window as unknown as Record<string, any>).uw2Storage;
  if (storage && typeof storage.getSafeInsets === "function") {
    try {
      const raw = String(storage.getSafeInsets() || "");
      const parts = raw.split(",").map(s => Number(s));
      if (parts.length >= 4 && parts.slice(0, 4).every(Number.isFinite)) {
        syncAndroidSafeInsets(parts[0], parts[1], parts[2], parts[3], parts[4] || 1);
      }
    } catch { /* ignore */ }
  } else {
    recomputeAndEmitSafeInsets();
  }
  return getSafeInsets();
}

