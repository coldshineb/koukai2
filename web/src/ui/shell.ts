// ui/shell.ts — DOM/CSS 壳层 (倍速 / 暂停 / 独立音量 / 存盘管理 / 全屏幕)
import type { GameRuntime, GameSpeed } from "../platform/runtime.ts";
import { SaveModal, type SaveModalBridge } from "./save_modal.ts";
import { openTutorialModal } from "./tutorial_modal.ts";
import { closeExpeditionWindow } from "./expedition_modal/window.ts";
import { getNativePlatform } from "../platform/storage_bridge.ts";
import { initSafeAreaSync } from "./modal_base/safe_area.ts";
import { isWorldInputLocked } from "./modal_base/stack.ts";
import { Key } from "../platform/keys.ts";

export interface HudNoticeOptions {
  tone?: "info" | "warn" | "danger";
  title?: string;
  speaker?: string;
  badge?: string;
  message: string;
  portraitUrl?: string | null;
  portraitLoad?: () => Promise<string | null>;
  durationMs?: number;
}

export interface ShellDeps {
  runtime: GameRuntime;
  saveBridge: Omit<SaveModalBridge, "onToast">;
  expeditionEnabled?: boolean;
  onToggleExpedition?: () => void;
  onOpenSettings?: () => void | Promise<void>;
  onReturnToTitle?: () => void;
}

export class Shell {
  readonly runtime: GameRuntime;
  readonly saveModal: SaveModal;
  readonly overlay: HTMLElement;
  private pauseBadge: HTMLElement;
  private expeditionBtn: HTMLButtonElement | null = null;
  private titleBtn: HTMLButtonElement | null = null;
  private expeditionEnabled = false;
  private inGame = false;
  private settingsBusy = false;
  private onToggleExpedition: (() => void) | null = null;
  private onOpenSettings: (() => void | Promise<void>) | null = null;
  private onReturnToTitle: (() => void) | null = null;
  private toastTimer: number | null = null;
  private toastEl: HTMLElement | null = null;
  private noticeStackEl: HTMLElement | null = null;

  constructor(deps: ShellDeps) {
    this.runtime = deps.runtime;
    this.expeditionEnabled = Boolean(deps.expeditionEnabled);
    this.onToggleExpedition = deps.onToggleExpedition ?? null;
    this.onOpenSettings = deps.onOpenSettings ?? null;
    this.onReturnToTitle = deps.onReturnToTitle ?? null;
    this.overlay = document.getElementById("uw2-overlay") as HTMLElement;
    this.saveModal = new SaveModal({
      ...deps.saveBridge,
      onToast: msg => this.showToast(msg),
    });

    this.pauseBadge = document.createElement("div");
    this.pauseBadge.className = "uw2-pause-badge";
    this.pauseBadge.textContent = "已暂停";
    this.pauseBadge.style.display = "none";
    document.getElementById("uw2-stage")?.appendChild(this.pauseBadge);

    const plat = getNativePlatform();
    if (plat) document.documentElement.classList.add(`uw2-platform-${plat}`);
    initSafeAreaSync();

    this.mountTopbar();
    this.mountTouchAssist(plat === "android");
    this.bindHotkeys();
  }

  private mountTopbar(): void {
    const bar = document.getElementById("uw2-topbar");
    if (!bar) return;

    const brand = document.createElement("div");
    brand.className = "uw2-brand";
    brand.textContent = "大航海时代 II";

    const controls = document.createElement("div");
    controls.className = "uw2-controls";

    // 倍速控制组
    const speedGroup = document.createElement("div");
    speedGroup.className = "uw2-group";
    const speedButtons = new Map<GameSpeed, HTMLButtonElement>();
    const speedSpecs: Array<[GameSpeed, string]> = [[0, "暂停"], [1, "1×"], [2, "2×"], [4, "4×"]];
    for (const [sp, label] of speedSpecs) {
      const btn = document.createElement("button");
      btn.className = "uw2-btn";
      btn.textContent = label;
      btn.addEventListener("click", () => this.runtime.setSpeed(sp));
      speedButtons.set(sp, btn);
      speedGroup.appendChild(btn);
    }

    // BGM 独立音量
    const bgmWrap = document.createElement("div");
    bgmWrap.className = "uw2-slider-wrap";
    const bgmMute = document.createElement("button");
    bgmMute.className = "uw2-btn";
    bgmMute.textContent = "音乐";
    bgmMute.addEventListener("click", () => this.runtime.toggleBgmMute());
    const bgmSlider = document.createElement("input");
    bgmSlider.type = "range"; bgmSlider.min = "0"; bgmSlider.max = "100"; bgmSlider.className = "uw2-slider";
    bgmSlider.addEventListener("input", () => this.runtime.setBgmVolume(Number(bgmSlider.value) / 100));
    bgmWrap.append(bgmMute, bgmSlider);

    // SFX 独立音量
    const sfxWrap = document.createElement("div");
    sfxWrap.className = "uw2-slider-wrap";
    const sfxMute = document.createElement("button");
    sfxMute.className = "uw2-btn";
    sfxMute.textContent = "音效";
    sfxMute.addEventListener("click", () => this.runtime.toggleSfxMute());
    const sfxSlider = document.createElement("input");
    sfxSlider.type = "range"; sfxSlider.min = "0"; sfxSlider.max = "100"; sfxSlider.className = "uw2-slider";
    sfxSlider.addEventListener("input", () => this.runtime.setSfxVolume(Number(sfxSlider.value) / 100));
    sfxWrap.append(sfxMute, sfxSlider);

    // 存盘管理与全屏幕
    const utilGroup = document.createElement("div");
    utilGroup.className = "uw2-group";

    const tutBtn = document.createElement("button");
    tutBtn.className = "uw2-btn";
    tutBtn.textContent = "航海教程";
    tutBtn.addEventListener("click", async () => {
      const releasePause = this.runtime.pushAutoPause();
      try {
        await openTutorialModal();
      } finally {
        releasePause();
      }
    });

    const expBtn = document.createElement("button");
    expBtn.className = "uw2-btn uw2-btn-exp";
    expBtn.textContent = "航海统筹";
    expBtn.title = "打开独立航海统筹浮窗 (F8)";
    expBtn.style.display = this.expeditionEnabled ? "inline-flex" : "none";
    expBtn.addEventListener("click", () => this.onToggleExpedition?.());
    this.expeditionBtn = expBtn;

    const saveBtn = document.createElement("button");
    saveBtn.className = "uw2-btn uw2-btn-primary";
    saveBtn.textContent = "存档管理";
    saveBtn.addEventListener("click", async () => {
      const releasePause = this.runtime.pushAutoPause();
      try {
        await this.saveModal.open();
      } finally {
        releasePause();
      }
    });

    const settingsBtn = document.createElement("button");
    settingsBtn.className = "uw2-btn uw2-btn-icon";
    settingsBtn.title = "设置";
    settingsBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg><span>设置</span>`;
    settingsBtn.addEventListener("click", async () => {
      if (this.settingsBusy || !this.onOpenSettings) return;
      this.settingsBusy = true;
      const releasePause = this.runtime.pushAutoPause();
      try {
        await this.onOpenSettings();
      } finally {
        releasePause();
        this.settingsBusy = false;
      }
    });

    const titleBtn = document.createElement("button");
    titleBtn.className = "uw2-btn";
    titleBtn.textContent = "返回标题";
    titleBtn.style.display = this.inGame ? "inline-flex" : "none";
    titleBtn.addEventListener("click", () => this.onReturnToTitle?.());
    this.titleBtn = titleBtn;

    const fsBtn = document.createElement("button");
    fsBtn.id = "uw2-fs-btn";
    fsBtn.className = "uw2-btn";
    fsBtn.textContent = "全屏";
    fsBtn.addEventListener("click", () => {
      if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
      else document.exitFullscreen?.().catch(() => {});
    });

    utilGroup.append(expBtn, tutBtn, saveBtn, settingsBtn, titleBtn, fsBtn);
    controls.append(speedGroup, bgmWrap, sfxWrap, utilGroup);
    bar.replaceChildren(brand, controls);

    this.runtime.subscribe(s => {
      for (const [sp, btn] of speedButtons) btn.classList.toggle("active", s.speed === sp);
      this.pauseBadge.style.display = s.speed === 0 ? "block" : "none";
      bgmMute.classList.toggle("active", !s.bgmMuted);
      bgmSlider.value = String(Math.round((s.bgmMuted ? 0 : s.bgmVolume) * 100));
      sfxMute.classList.toggle("active", !s.sfxMuted);
      sfxSlider.value = String(Math.round((s.sfxMuted ? 0 : s.sfxVolume) * 100));
    });
  }

  syncExpeditionTool(enabled: boolean): void {
    this.expeditionEnabled = enabled;
    if (this.expeditionBtn) {
      this.expeditionBtn.style.display = enabled ? "inline-flex" : "none";
    }
    if (!enabled) closeExpeditionWindow();
  }

  get isInGame(): boolean {
    return this.inGame;
  }

  syncInGame(inGame: boolean): void {
    if (this.inGame === inGame) return;
    this.inGame = inGame;
    if (!inGame) this.clearNotices();
    if (this.titleBtn) {
      this.titleBtn.style.display = inGame ? "inline-flex" : "none";
    }
  }

  private mountTouchAssist(forceTouch: boolean): void {
    const isCoarse = typeof window !== "undefined"
      && (window.matchMedia?.("(pointer: coarse)")?.matches || (navigator.maxTouchPoints ?? 0) > 0);
    if (!forceTouch && !isCoarse) return;
    const stage = document.getElementById("uw2-stage");
    if (!stage) return;

    const hud = document.createElement("div");
    hud.className = "uw2-touch-hud";

    const dpad = document.createElement("div");
    dpad.className = "uw2-touch-dpad";
    dpad.hidden = true;
    const dirSpecs: Array<[string, number, string]> = [
      ["up", Key.UP, "▲"],
      ["left", Key.LEFT, "◀"],
      ["right", Key.RIGHT, "▶"],
      ["down", Key.DOWN, "▼"],
    ];
    const dirBtns: HTMLButtonElement[] = [];
    const clearDpadButtons = () => {
      for (const b of dirBtns) b.classList.remove("active");
      const clearFn = (globalThis as { __uw2ClearHeldDirs?: () => void }).__uw2ClearHeldDirs;
      clearFn?.();
    };

    for (const [cls, keyCode, sym] of dirSpecs) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `uw2-dpad-btn uw2-dpad-${cls}`;
      btn.textContent = sym;
      const setHeld = (down: boolean, e: Event) => {
        e.preventDefault();
        e.stopPropagation();
        const activeDown = down && !isWorldInputLocked();
        const fn = (globalThis as { __uw2SetTouchDir?: (code: number, d: boolean) => void }).__uw2SetTouchDir;
        fn?.(keyCode, activeDown);
        btn.classList.toggle("active", activeDown);
      };
      btn.addEventListener("pointerdown", e => {
        setHeld(true, e);
        if (!isWorldInputLocked()) {
          try { btn.setPointerCapture?.(e.pointerId); } catch { /* ignore */ }
        }
      });
      btn.addEventListener("pointerup", e => setHeld(false, e));
      btn.addEventListener("pointercancel", e => setHeld(false, e));
      btn.addEventListener("lostpointercapture", e => { if (btn.classList.contains("active")) setHeld(false, e); });
      btn.addEventListener("pointerleave", e => { if (btn.classList.contains("active")) setHeld(false, e); });
      btn.addEventListener("touchstart", e => { e.stopPropagation(); }, { passive: false });
      btn.addEventListener("touchend", e => { e.preventDefault(); e.stopPropagation(); }, { passive: false });
      btn.addEventListener("click", e => { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); });
      dirBtns.push(btn);
      dpad.appendChild(btn);
    }

    window.addEventListener("uw2:modal-open", clearDpadButtons);
    window.addEventListener("blur", clearDpadButtons);

    const actions = document.createElement("div");
    actions.className = "uw2-touch-actions";
    const padToggle = document.createElement("button");
    padToggle.type = "button";
    padToggle.className = "uw2-touch-pill";
    padToggle.textContent = "方向盘";
    padToggle.addEventListener("pointerdown", e => e.stopPropagation());
    padToggle.addEventListener("touchstart", e => e.stopPropagation(), { passive: true });
    padToggle.addEventListener("click", e => {
      e.stopPropagation();
      dpad.hidden = !dpad.hidden;
      padToggle.classList.toggle("active", !dpad.hidden);
      if (dpad.hidden) clearDpadButtons();
    });

    const rightBtn = document.createElement("button");
    rightBtn.type = "button";
    rightBtn.className = "uw2-touch-pill";
    rightBtn.textContent = "右键 / 返回";
    rightBtn.addEventListener("pointerdown", e => e.stopPropagation());
    rightBtn.addEventListener("touchstart", e => e.stopPropagation(), { passive: true });
    rightBtn.addEventListener("click", e => {
      e.stopPropagation();
      const fn = (globalThis as { __uw2TriggerRightClick?: () => void }).__uw2TriggerRightClick;
      fn?.();
    });

    actions.append(padToggle, rightBtn);
    hud.append(dpad, actions);
    stage.appendChild(hud);
  }

  private bindHotkeys(): void {
    window.addEventListener("keydown", e => {
      const blocked = isWorldInputLocked();
      if (e.key === "F8" && this.expeditionEnabled && !blocked) {
        e.preventDefault();
        e.stopImmediatePropagation();
        this.onToggleExpedition?.();
        return;
      }
      if (blocked) return;
      if (!e.altKey) return;
      if (e.code === "KeyP") { e.preventDefault(); this.runtime.togglePause(); }
      else if (e.code === "Digit1") { e.preventDefault(); this.runtime.setSpeed(1); }
      else if (e.code === "Digit2") { e.preventDefault(); this.runtime.setSpeed(2); }
      else if (e.code === "Digit4") { e.preventDefault(); this.runtime.setSpeed(4); }
    }, true);
  }

  showToast(msg: string, ms = 2400): void {
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    if (!this.toastEl) {
      this.toastEl = document.createElement("div");
      this.toastEl.className = "uw2-toast";
      document.body.appendChild(this.toastEl);
    }
    this.toastEl.textContent = msg;
    this.toastTimer = window.setTimeout(() => {
      this.toastEl?.remove();
      this.toastEl = null;
      this.toastTimer = null;
    }, ms);
  }

  clearNotices(): void {
    this.noticeStackEl?.replaceChildren?.();
  }

  showNotice(opts: HudNoticeOptions): () => void {
    const tone = opts.tone ?? "info";
    const dur = opts.durationMs ?? (tone === "danger" ? 6800 : tone === "warn" ? 5600 : 4800);
    const parent = document.getElementById("uw2-stage") ?? document.body;
    if (!this.noticeStackEl || this.noticeStackEl.parentNode !== parent) {
      this.noticeStackEl?.remove?.();
      const stack = document.createElement("div");
      stack.className = "uw2-notice-stack";
      stack.setAttribute("aria-live", "polite");
      parent.appendChild(stack);
      this.noticeStackEl = stack;
    }

    const card = document.createElement("div");
    card.className = `uw2-notice-card${tone === "danger" ? " is-danger" : tone === "warn" ? " is-warn" : ""}`;
    const stopEv = (e: Event) => e.stopPropagation();
    card.addEventListener("pointerdown", stopEv);
    card.addEventListener("mousedown", stopEv);
    card.addEventListener("click", stopEv);

    if (opts.portraitUrl || opts.portraitLoad) {
      const avatar = document.createElement("img");
      avatar.className = "uw2-notice-avatar";
      avatar.alt = opts.speaker ?? opts.title ?? "";
      if (opts.portraitUrl) {
        avatar.src = opts.portraitUrl;
      } else {
        avatar.style.display = "none";
        void opts.portraitLoad?.().then(src => {
          if (src && card.isConnected !== false) {
            avatar.src = src;
            avatar.style.display = "";
          }
        }).catch(() => {});
      }
      card.appendChild(avatar);
    }

    const body = document.createElement("div");
    body.className = "uw2-notice-body";

    const head = document.createElement("div");
    head.className = "uw2-notice-head";

    const titleWrap = document.createElement("div");
    titleWrap.className = "uw2-notice-title-wrap";
    const headingParts = [opts.speaker, opts.title].filter(Boolean);
    const titleEl = document.createElement("span");
    titleEl.className = "uw2-notice-title";
    titleEl.textContent = headingParts.join(" · ") || "航海通知";
    titleWrap.appendChild(titleEl);

    if (opts.badge) {
      const badgeEl = document.createElement("span");
      badgeEl.className = "uw2-notice-badge";
      badgeEl.textContent = opts.badge;
      titleWrap.appendChild(badgeEl);
    }

    let timerId: ReturnType<typeof setTimeout> | null = null;
    let dismissed = false;
    const setTimerFn = typeof window?.setTimeout === "function" ? window.setTimeout.bind(window) : setTimeout;
    const clearTimerFn = typeof window?.clearTimeout === "function" ? window.clearTimeout.bind(window) : clearTimeout;

    const dismiss = () => {
      if (dismissed) return;
      dismissed = true;
      if (timerId !== null) clearTimerFn(timerId);
      timerId = null;
      card.remove();
    };

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "uw2-notice-close";
    closeBtn.textContent = "×";
    closeBtn.title = "关闭通知";
    closeBtn.setAttribute("aria-label", "关闭通知");
    closeBtn.addEventListener("pointerdown", stopEv);
    closeBtn.addEventListener("mousedown", stopEv);
    closeBtn.addEventListener("click", e => {
      e.stopPropagation();
      dismiss();
    });

    head.append(titleWrap, closeBtn);

    const msgEl = document.createElement("div");
    msgEl.className = "uw2-notice-msg";
    msgEl.textContent = opts.message;

    body.append(head, msgEl);
    card.appendChild(body);

    const stack = this.noticeStackEl;
    stack.appendChild(card);
    while (stack.children.length > 4) {
      stack.firstElementChild?.remove();
    }

    const scheduleDismiss = () => {
      if (dur <= 0 || dismissed) return;
      if (timerId !== null) clearTimerFn(timerId);
      timerId = setTimerFn(dismiss, dur);
    };
    card.addEventListener("mouseenter", () => {
      if (timerId !== null) { clearTimerFn(timerId); timerId = null; }
    });
    card.addEventListener("mouseleave", scheduleDismiss);
    scheduleDismiss();
    return dismiss;
  }
}
