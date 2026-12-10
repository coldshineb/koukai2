// input.ts — 把浏览器键盘/鼠标事件送进原版输入模型 (core/sys.ts)
import { keyToBios } from "../platform/keymap.ts";
import { SCREEN_W, CANVAS_H, Y_OFFSET, VIEW_W, VIEW_H, LEGACY_SCALE, LEGACY_OFF_X, type Screen } from "./screen.ts";
import type { Sys } from "../platform/sys.ts";
import { isWidePromptInputLocked, isWorldInputLocked } from "../ui/modal_base.ts";

// 浏览器保留键 (刷新 / 强制刷新 / 开发者工具): 不送进游戏、不 preventDefault。
// 原版只看单独的 F5 (numpad.js 0x3f = 填入最大值) 等; DOS 下 Ctrl+F5 是另一个扫描码 (0x62), 原版本来就不当作 F5, 所以放行不影响原版操作。
function browserReserved(e: KeyboardEvent): boolean {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && (e.code === "F5" || e.code === "KeyR")) return true;                 // Ctrl+F5 / Ctrl+R / Ctrl+Shift+R
  if (e.code === "F12") return true;
  if (mod && e.shiftKey && (e.code === "KeyI" || e.code === "KeyJ" || e.code === "KeyC")) return true;
  return false;
}

const MOVE_CODE_TO_KEY: Record<string, number> = {
  ArrowUp: 0x1e, Numpad8: 0x1e, KeyW: 0x1e,
  ArrowRight: 0x1c, Numpad6: 0x1c, KeyD: 0x1c,
  ArrowDown: 0x1f, Numpad2: 0x1f, KeyS: 0x1f,
  ArrowLeft: 0x1d, Numpad4: 0x1d, KeyA: 0x1d,
};

export function bindInput(canvas: HTMLCanvasElement, sys: Sys, scr: Screen | null = null): void {
  const uiBusy = () => document.body?.dataset.uw2Modal === "open" || document.body?.dataset.uw2DialogChoice === "open";
  const promptCommandKeys = new Set<string>();
  addEventListener("keydown", (e: KeyboardEvent) => {
    if (!/^F[1-4]$/.test(e.key)) return;
    // 对白推进后仍须吞掉这次按键的自动重复，直到玩家重新按下。
    if (!e.repeat) promptCommandKeys.delete(e.key);
    if (isWidePromptInputLocked()) promptCommandKeys.add(e.key);
    if (!promptCommandKeys.has(e.key)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
  addEventListener("keydown", (e: KeyboardEvent) => {
    if (e.isComposing) return;
    if (uiBusy()) { sys.clearHeldDirs?.(); return; }
    const tgt = e.target as HTMLElement | null;
    const tag = tgt?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tgt?.isContentEditable) return;
    if (browserReserved(e)) return;
    if (!e.ctrlKey && !e.altKey && !e.metaKey && /^F[1-4]$/.test(e.key)) return;
    const k = keyToBios(e); if (!k) return;
    const dirKey = !e.ctrlKey && !e.altKey && !e.metaKey ? MOVE_CODE_TO_KEY[e.code] : 0;
    if (dirKey && !e.repeat && !isWorldInputLocked()) sys.setDirHeld?.(e.code, dirKey, true);
    e.preventDefault();
    sys.pushKey(k[0], k[1]);
  });
  addEventListener("keyup", (e: KeyboardEvent) => {
    promptCommandKeys.delete(e.key);
    if (e.code in MOVE_CODE_TO_KEY) sys.setDirHeld?.(e.code, 0, false);
  });

  const updatePosFromClient = (clientX: number, clientY: number) => {
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const vw = scr?.viewW || VIEW_W, vh = scr?.viewH || VIEW_H;
    const vx = Math.max(0, Math.min(vw - 1, Math.floor(((clientX - r.left) * vw) / r.width)));
    const vy = Math.max(0, Math.min(vh - 1, Math.floor(((clientY - r.top) * vh) / r.height)));
    sys.mouse.vx = vx;
    sys.mouse.vy = vy;
    const bv = sys._battleViewport;
    if (bv) {
      const bx = bv.coreX ?? bv.x;
      const by = bv.coreY ?? bv.y;
      const bw = bv.coreW ?? bv.w;
      const bh = bv.coreH ?? bv.h;
      if (vx < bv.x || vx >= bv.x + bv.w || vy < bv.y || vy >= bv.y + bv.h || vx < bx || vx >= bx + bw || vy < by || vy >= by + bh) {
        sys.mouse.x = SCREEN_W - 1;
        sys.mouse.y = CANVAS_H - 1;
      } else {
        sys.mouse.x = Math.max(0, Math.min(SCREEN_W - 1, Math.floor(((vx - bx) * bv.srcW) / bw)));
        sys.mouse.y = Math.max(0, Math.min(CANVAS_H - 1, Math.floor(((vy - by) * bv.srcH) / bh) + Y_OFFSET));
      }
    } else {
      const lr = scr?.legacyRect;
      const lx = lr ? lr.x : LEGACY_OFF_X, ly = lr ? lr.y : 0, ls = lr ? lr.scale : LEGACY_SCALE;
      sys.mouse.x = Math.max(0, Math.min(SCREEN_W - 1, Math.floor((vx - lx) / ls)));
      sys.mouse.y = Math.max(0, Math.min(CANVAS_H - 1, Math.floor((vy - ly) / ls) + Y_OFFSET));
    }
  };
  const pos = (e: MouseEvent) => updatePosFromClient(e.clientX, e.clientY);

  let rightPulseTimer: ReturnType<typeof setTimeout> | 0 = 0;
  const triggerRightClick = () => {
    if (uiBusy()) {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
      return;
    }
    sys.mouse.buttons = (sys.mouse.buttons & ~1) | 2;
    if (rightPulseTimer) clearTimeout(rightPulseTimer);
    rightPulseTimer = setTimeout(() => {
      sys.mouse.buttons &= ~2;
      rightPulseTimer = 0;
    }, 110);
  };

  // INT 33h 移动量 (mickey): 每 8 像素 = sys.mickeyRatio (seg0:5022 依「鼠标速度」设置, 默认水平 8 / 垂直 16)
  canvas.addEventListener("mousemove", (e: MouseEvent) => {
    const r = canvas.getBoundingClientRect(), k = r.width ? SCREEN_W / r.width : 1, m = sys.mouse;
    m.mdx = ((m.mdx ?? 0) | 0) + Math.round(e.movementX * k * (sys.mickeyRatio?.[0] ?? 8) / 8);
    m.mdy = ((m.mdy ?? 0) | 0) + Math.round(e.movementY * k * (sys.mickeyRatio?.[1] ?? 16) / 8);
    pos(e);
    if (isWorldInputLocked()) m.dragActive = false;
  });
  canvas.addEventListener("mousedown", (e: MouseEvent) => {
    pos(e);
    sys.mouse.buttons |= e.button === 2 ? 2 : e.button === 0 ? 1 : 0;
    if (e.button === 0 && !isWorldInputLocked()) {
      sys.mouse.dragActive = true;
      sys.mouse.lastClick = { vx: sys.mouse.vx ?? 0, vy: sys.mouse.vy ?? 0, t: performance.now() };
    }
    e.preventDefault();
  });
  addEventListener("mouseup", (e: MouseEvent) => {
    sys.mouse.buttons &= ~(e.button === 2 ? 2 : e.button === 0 ? 1 : 0);
    if (e.button === 0) sys.mouse.dragActive = false;
  });

  // 触屏适配：单指点击/拖动等价左键与航行拖拽；长按 (460ms) 或双指轻触触发右键返回
  let activeTouchId: number | null = null;
  let touchStartX = 0;
  let touchStartY = 0;
  let lastTouchX = 0;
  let lastTouchY = 0;
  let touchMoved = false;
  let longPressTriggered = false;
  let longPressTimer: ReturnType<typeof setTimeout> | 0 = 0;
  const cancelLongPress = () => {
    if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = 0; }
  };
  const endActiveTouch = (shouldRecordClick: boolean) => {
    cancelLongPress();
    sys.mouse.buttons &= ~1;
    sys.mouse.dragActive = false;
    if (shouldRecordClick && !longPressTriggered && !touchMoved && !isWorldInputLocked()) {
      sys.mouse.lastClick = { vx: sys.mouse.vx ?? 0, vy: sys.mouse.vy ?? 0, t: performance.now() };
    }
    activeTouchId = null;
  };
  // A release can go to a different tab/app. Never keep a DOS button, steering click or delayed
  // long press across a focus loss; doing so can also leave MenuSystem.waitRelease pending.
  const resetTransientInput = () => {
    endActiveTouch(false);
    if (rightPulseTimer) { clearTimeout(rightPulseTimer); rightPulseTimer = 0; }
    sys.clearHeldDirs?.();
    promptCommandKeys.clear();
    sys.mouse.buttons = 0;
    sys.mouse.lastClick = null;
    sys.mouse.mdx = sys.mouse.mdy = 0;
    sys.keybuf?.splice(0);
  };
  addEventListener("blur", resetTransientInput);
  addEventListener("pagehide", resetTransientInput);
  document.addEventListener("visibilitychange", () => { if (document.hidden) resetTransientInput(); });
  document.addEventListener("freeze", resetTransientInput);
  canvas.addEventListener("touchstart", (e: TouchEvent) => {
    if (sys._touchSelectMode) {
      const t = e.touches[0] || e.changedTouches[0];
      if (t) updatePosFromClient(t.clientX, t.clientY);
      e.preventDefault();
      return;
    }
    if (e.touches.length >= 2) {
      cancelLongPress();
      longPressTriggered = true;
      sys.mouse.buttons &= ~1;
      sys.mouse.dragActive = false;
      triggerRightClick();
      e.preventDefault();
      return;
    }
    const t = e.changedTouches[0];
    if (!t) return;
    activeTouchId = t.identifier;
    touchStartX = lastTouchX = t.clientX;
    touchStartY = lastTouchY = t.clientY;
    touchMoved = false;
    longPressTriggered = false;
    updatePosFromClient(t.clientX, t.clientY);
    if (!uiBusy()) {
      sys.mouse.buttons |= 1;
      if (!isWorldInputLocked()) sys.mouse.dragActive = true;
    }
    cancelLongPress();
    longPressTimer = setTimeout(() => {
      longPressTimer = 0;
      if (activeTouchId !== null && !touchMoved) {
        longPressTriggered = true;
        triggerRightClick();
      }
    }, 460);
    e.preventDefault();
  }, { passive: false });
  canvas.addEventListener("touchmove", (e: TouchEvent) => {
    if (sys._touchSelectMode) {
      const t = e.touches[0];
      if (t) updatePosFromClient(t.clientX, t.clientY);
      e.preventDefault();
      return;
    }
    if (activeTouchId === null) return;
    const t = Array.from(e.touches).find(it => it.identifier === activeTouchId);
    if (!t) return;
    const r = canvas.getBoundingClientRect(), k = r.width ? SCREEN_W / r.width : 1, m = sys.mouse;
    const dx = t.clientX - lastTouchX;
    const dy = t.clientY - lastTouchY;
    lastTouchX = t.clientX;
    lastTouchY = t.clientY;
    m.mdx = ((m.mdx ?? 0) | 0) + Math.round(dx * k * (sys.mickeyRatio?.[0] ?? 8) / 8);
    m.mdy = ((m.mdy ?? 0) | 0) + Math.round(dy * k * (sys.mickeyRatio?.[1] ?? 16) / 8);
    if (!touchMoved && Math.hypot(t.clientX - touchStartX, t.clientY - touchStartY) > 12) {
      touchMoved = true;
      cancelLongPress();
    }
    updatePosFromClient(t.clientX, t.clientY);
    if (isWorldInputLocked()) m.dragActive = false;
    e.preventDefault();
  }, { passive: false });
  canvas.addEventListener("touchend", (e: TouchEvent) => {
    if (sys._touchSelectMode) {
      const t = e.changedTouches[0];
      if (t) updatePosFromClient(t.clientX, t.clientY);
      cancelLongPress();
      activeTouchId = null;
      sys.mouse.buttons &= ~1;
      e.preventDefault();
      return;
    }
    const released = Array.from(e.changedTouches).some(it => it.identifier === activeTouchId);
    if (released || e.touches.length === 0) {
      endActiveTouch(released);
    }
    e.preventDefault();
  }, { passive: false });
  canvas.addEventListener("touchcancel", resetTransientInput);

  const gInput = globalThis as unknown as Record<string, unknown>;
  gInput.__uw2TriggerRightClick = triggerRightClick;
  gInput.__uw2SetTouchDir = (keyCode: number, down: boolean) => {
    if (down && isWorldInputLocked()) {
      sys.clearHeldDirs?.();
      return;
    }
    sys.setDirHeld?.(`touch_${keyCode}`, keyCode, Boolean(down));
  };
  gInput.__uw2ClearHeldDirs = () => {
    sys.clearHeldDirs?.();
  };
  gInput.__uw2HandleBack = () => {
    if (document.querySelector(".uw2-gaiden-video-overlay, .uw2-gaiden-intro-overlay, .uw2-gaiden-ending-overlay")) {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
      return true;
    }
    if (uiBusy()) {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
      return true;
    }
    if (document.body?.dataset.uw2TitleActive === "1") return false;
    sys.pushKey(0x01, 0x1b);
    triggerRightClick();
    return true;
  };

  window.addEventListener("contextmenu", e => e.preventDefault());
  window.addEventListener("dragstart", e => e.preventDefault());
  canvas.style.touchAction = "none";
  canvas.style.cursor = "default";        // 阶段 4: 使用浏览器原生高精度指针
}
