// ui/modal_base/modal.ts — 基础弹窗、菜单、确认、清单与数字输入
import { extractLeadingSpeakerTag } from "../../game/speaker_names.ts";
import { findEditableTarget } from "../edit_context_menu.ts";
import { type DomModalHandle, modalNavState, isDomEl, getNavigableLists, trapModalTab, handleModalTabArrowKey, handleModalListVerticalKey } from "./navigation.ts";
import { pushModalLock, modalDepth, modalIdBox, modalStack, popModalLock, getComposedPortraitCached, getComposedPortraitSrc } from "./stack.ts";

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
  titleEl.id = `uw2-dialog-title-${++modalIdBox.v}`;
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

export function appendModalPrompt(container: HTMLElement, promptText: string, portrait?: DomDialogPortrait, textClass = "uw2-dialog-text") {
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
export type DomNumPadOptions = { cancelReturnsNull?: boolean };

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
