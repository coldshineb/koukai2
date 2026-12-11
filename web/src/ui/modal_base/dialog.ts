// ui/modal_base/dialog.ts — 底部对话栏同步、浮动是否确认与宽屏通知
import { extractLeadingSpeakerTag } from "../../game/speaker_names.ts";
import { findEditableTarget } from "../edit_context_menu.ts";
import type { WideDialogState } from "../../ports/protocol.ts";
import { syncHudInputLock, getComposedPortraitCached, getComposedPortraitSrc, clearWorldHeldInputs, isDialogInputCovered } from "./stack.ts";
import { isEditableControl } from "./navigation.ts";
import { runDomInfoLines } from "./cards.ts";

// ---------------- 9. 底部羊皮纸对话栏 (同步 wideDialog) ----------------
export let dialogEl: HTMLElement | null = null;
let lastDialogKey = "";
let floatingYesNo: { yesLabel: string; noLabel: string; onPick: (v: number) => void } | null = null;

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
