// core/keep_alive.ts — 浏览器标签页防休眠保活 + 切页/卸载自动安全存档 + 防误关提示
// 多层浏览器保活策略（仅浏览器网页环境启用，Electron / Android 原生壳跳过音频与关闭拦截）：
//   1. 12Hz 次声波极微弱音频流 (AudioContext, gain=0.0006 ≈ -67.5 dBFS > Chromium -72.2 dBFS 静音阈值)
//      独立于游戏 BGM/SFX 开关与音量，人耳不可闻且避免被浏览器 Memory Saver 判定为可休眠/可回收页
//   2. Per-tab Web Lock (navigator.locks.request)，阻止 Chromium Page Freezing 冻结当前标签页定时与循环
//   3. Screen Wake Lock (navigator.wakeLock.request("screen"))，尽量避免挂机航海时系统息屏休眠
//   4. navigator.storage.persist()，申请 IndexedDB 持久化存储避免配额回收
//   5. visibilitychange / freeze / pagehide / beforeunload / 定时自动写入非破坏性 autoSave，并在游戏中启用关闭确认
import { DS } from "../model/schema_views.ts";
import { getNativePlatform } from "../save/storage_bridge.ts";
import { isCombatInProgress } from "../game/combat_lifecycle.ts";

export const KEEP_ALIVE_FREQ_HZ = 12;
export const KEEP_ALIVE_GAIN = 0.0006;

export type KeepAliveSaveReason = "hidden" | "freeze" | "pagehide" | "beforeunload" | "interval";

export interface AutoSaveSnapshotRef {
  bytes: Uint8Array | null;
  extraLen: number;
  extBytes?: Uint8Array | null;
  extHexLen?: number;
  campaign: string;
}

export interface TabKeepAliveOptions {
  enabled?: boolean;
  isBrowser?: boolean;
  autoSaveIntervalMs?: number;
  minAutoSaveGapMs?: number;
  isInGame?: () => boolean;
  canAutoSave?: () => boolean;
  performAutoSave?: (reason: KeepAliveSaveReason) => boolean | void;
  onHiddenFrame?: () => void;
  onFrameBoundary?: () => void;
}

export interface TabKeepAliveStatus {
  enabled: boolean;
  isBrowser: boolean;
  audioRunning: boolean;
  hasWebLock: boolean;
  hasWakeLock: boolean;
}

interface WakeLockSentinelLike {
  released?: boolean;
  release(): Promise<void>;
  addEventListener?(type: string, listener: () => void): void;
  removeEventListener?(type: string, listener: () => void): void;
}

interface NavigatorKeepAliveLike {
  locks?: {
    request(name: string, callback: () => Promise<void>): Promise<unknown>;
  };
  wakeLock?: {
    request(type: "screen"): Promise<WakeLockSentinelLike>;
  };
  storage?: {
    persist?: () => Promise<boolean>;
  };
}

interface WindowKeepAliveLike extends Window {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
}

function bytesEqual(a: Uint8Array | null | undefined, b: Uint8Array | null | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function nullableBytesEqual(a: Uint8Array | null | undefined, b: Uint8Array | null | undefined): boolean {
  const emptyA = !a || a.length === 0;
  const emptyB = !b || b.length === 0;
  if (emptyA && emptyB) return true;
  if (emptyA || emptyB) return false;
  return bytesEqual(a, b);
}

function makeTabLockName(): string {
  try {
    const uuid = globalThis.crypto?.randomUUID?.();
    if (uuid) return `uw2-tab-keepalive-${uuid}`;
  } catch {
    /* ignore */
  }
  const rand = Math.random().toString(36).slice(2, 10);
  return `uw2-tab-keepalive-${Date.now().toString(36)}-${rand}`;
}

function isDocumentHidden(): boolean {
  return typeof document !== "undefined" && Boolean(document.hidden);
}

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === "undefined") return null;
  const w = window as WindowKeepAliveLike;
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

function getNavigatorLike(): NavigatorKeepAliveLike | null {
  if (typeof navigator === "undefined") return null;
  return navigator as unknown as NavigatorKeepAliveLike;
}

/**
 * 复制游戏状态快照并将运行时钟 (`rt`) 写入副本头部，绝不修改内存中的实时 `state.b`。
 */
export function buildAutoSaveSnapshot(
  stateBytes: Uint8Array,
  rt: { year: number; month: number; day: number; time: number },
): Uint8Array {
  const copy = stateBytes.slice();
  const patch = [
    [DS.YEAR - DS.STATE_BASE, rt.year & 0xff],
    [DS.MONTH - DS.STATE_BASE, rt.month & 0xff],
    [DS.DAY - DS.STATE_BASE, rt.day & 0xff],
    [DS.TIME - DS.STATE_BASE, rt.time & 0xff],
  ] as const;
  for (const [offset, val] of patch) {
    if (offset >= 0 && offset < copy.length) copy[offset] = val;
  }
  return copy;
}

/**
 * 在安全节点写入非破坏性自动存档 (`store.saveAuto`)，并对连续一致的状态快照去重跳过。
 */
export function saveEmergencyAutoSnapshot(ctx: any, prevStateRef?: AutoSaveSnapshotRef): boolean {
  if (!ctx?.state || !ctx?.rt || !ctx?.saveFile?.store || isCombatInProgress(ctx)) return false;
  let raw: Uint8Array | null = null;
  try {
    raw = ctx.state.exportSaveBytes?.() ?? null;
  } catch {
    return false;
  }
  if (!raw || raw.length === 0) return false;

  const snap = buildAutoSaveSnapshot(raw, ctx.rt);
  const extraTradeLogs = Array.isArray(ctx.state.extraTradeLogs) ? ctx.state.extraTradeLogs : [];
  const extBytes: Uint8Array | null = ctx.state.exportExtBytes?.() ?? null;
  const campaign = typeof ctx.state.campaign === "string" ? ctx.state.campaign : "uw2";
  const extLen = extBytes ? extBytes.length : 0;

  if (prevStateRef && prevStateRef.bytes !== null) {
    const prevExtSame = prevStateRef.extBytes !== undefined
      ? nullableBytesEqual(prevStateRef.extBytes, extBytes)
      : (prevStateRef.extHexLen ?? -1) === extLen;
    if (
      bytesEqual(prevStateRef.bytes, snap) &&
      prevStateRef.extraLen === extraTradeLogs.length &&
      prevStateRef.campaign === campaign &&
      prevExtSame
    ) {
      return false;
    }
  }

  try {
    ctx.saveFile.store.saveAuto(snap, undefined, extraTradeLogs, {
      campaign,
      extBytes,
    });
  } catch {
    return false;
  }

  if (prevStateRef) {
    prevStateRef.bytes = snap;
    prevStateRef.extraLen = extraTradeLogs.length;
    prevStateRef.extBytes = extBytes ? extBytes.slice() : null;
    prevStateRef.extHexLen = extLen;
    prevStateRef.campaign = campaign;
  }
  return true;
}

export class TabKeepAlive {
  private enabled: boolean;
  private readonly isBrowser: boolean;
  private readonly autoSaveIntervalMs: number;
  private readonly minAutoSaveGapMs: number;
  private readonly isInGameFn: () => boolean;
  private readonly canAutoSaveFn: () => boolean;
  private readonly performAutoSaveFn: (reason: KeepAliveSaveReason) => boolean | void;
  private readonly lockName: string;
  private readonly onHiddenFrame?: () => void;
  private readonly onFrameBoundary?: () => void;
  private hiddenFrameTimer: ReturnType<typeof setInterval> | null = null;
  private pageSuspended = false;

  private disposed = false;
  private hasUserGesture = false;
  private lastAutoSaveAt = 0;
  private persistRequested = false;

  private audioCtx: AudioContext | null = null;
  private oscNode: OscillatorNode | null = null;
  private gainNode: GainNode | null = null;
  private suspendTimer: ReturnType<typeof setTimeout> | null = null;

  private releaseWebLock: (() => void) | null = null;
  private webLockPending = false;
  private wakeLockSentinel: WakeLockSentinelLike | null = null;
  private wakeLockPending = false;
  private intervalTimer: ReturnType<typeof setInterval> | null = null;

  private readonly onGestureBound = () => { this.notifyUserGesture(); };
  private readonly onFocusBound = () => {
    if (!this.enabled || !this.isBrowser || this.disposed) return;
    if (this.hasUserGesture) this.ensureAudio();
    this.ensureWebLock();
    if (!isDocumentHidden()) void this.ensureWakeLock();
  };
  private readonly onVisibilityBound = () => {
    if (this.disposed) return;
    this.syncHiddenFrames();
    if (isDocumentHidden()) {
      this.triggerAutoSave("hidden");
      return;
    }
    if (this.enabled && this.isBrowser) {
      if (this.hasUserGesture) this.ensureAudio();
      this.ensureWebLock();
      void this.ensureWakeLock();
    }
  };
  private suspendPage(reason: "freeze" | "pagehide"): void {
    this.pageSuspended = true;
    this.syncHiddenFrames();
    this.triggerAutoSave(reason);
  }
  private readonly onFreezeBound = () => this.suspendPage("freeze");
  private readonly onPageHideBound = () => this.suspendPage("pagehide");
  private readonly onResumeBound = () => { this.pageSuspended = false; this.syncHiddenFrames(); };
  private readonly onBeforeUnloadBound = (e: BeforeUnloadEvent) => {
    this.triggerAutoSave("beforeunload");
    if (this.isBrowser && this.enabled && this.isInGameFn()) {
      e.preventDefault();
      try { e.returnValue = ""; } catch { /* ignore */ }
    }
  };
  private readonly onAudioStateChangeBound = () => {
    if (this.disposed || !this.enabled || !this.isBrowser || !this.hasUserGesture || !this.audioCtx) return;
    const state = this.audioCtx.state as string;
    if (state === "suspended" || state === "interrupted") {
      try {
        void this.audioCtx.resume?.().catch(() => {});
      } catch {
        /* ignore */
      }
    }
  };
  private readonly onWakeLockReleaseBound = () => {
    this.wakeLockSentinel = null;
  };

  constructor(opts: TabKeepAliveOptions = {}) {
    this.enabled = opts.enabled !== false;
    this.isBrowser = opts.isBrowser ?? (typeof window !== "undefined" && getNativePlatform() === null);
    this.autoSaveIntervalMs = opts.autoSaveIntervalMs ?? 60_000;
    this.minAutoSaveGapMs = opts.minAutoSaveGapMs ?? 2_000;
    this.isInGameFn = opts.isInGame ?? (() => false);
    this.canAutoSaveFn = opts.canAutoSave ?? (() => false);
    this.performAutoSaveFn = opts.performAutoSave ?? (() => false);
    this.lockName = makeTabLockName();
    this.onHiddenFrame = opts.onHiddenFrame;
    this.onFrameBoundary = opts.onFrameBoundary;

    this.attachListeners();
    this.startAutoSaveTimer();
    this.syncHiddenFrames();

    if (this.enabled && this.isBrowser) {
      this.requestPersistentStorage();
      this.ensureWebLock();
      if (!isDocumentHidden()) void this.ensureWakeLock();
    }
  }

  getStatus(): TabKeepAliveStatus {
    return {
      enabled: this.enabled,
      isBrowser: this.isBrowser,
      audioRunning: Boolean(this.audioCtx && (this.audioCtx.state as string) === "running"),
      hasWebLock: Boolean(this.releaseWebLock),
      hasWakeLock: Boolean(this.wakeLockSentinel && !this.wakeLockSentinel.released),
    };
  }

  notifyUserGesture(): void {
    this.hasUserGesture = true;
    if (this.disposed || !this.enabled || !this.isBrowser) return;
    this.ensureAudio();
    this.ensureWebLock();
    if (!isDocumentHidden()) void this.ensureWakeLock();
  }

  setEnabled(enabled: boolean): void {
    const next = Boolean(enabled);
    if (this.enabled === next || this.disposed) return;
    this.enabled = next;
    this.syncHiddenFrames();
    if (next) {
      if (this.isBrowser) {
        this.requestPersistentStorage();
        this.ensureWebLock();
        if (!isDocumentHidden()) void this.ensureWakeLock();
        if (this.hasUserGesture) this.ensureAudio();
      }
    } else {
      this.releaseCurrentWebLock();
      void this.releaseCurrentWakeLock();
      this.pauseAudio();
    }
  }

  triggerAutoSave(reason: KeepAliveSaveReason): boolean {
    if (this.disposed) return false;
    try {
      if (!this.canAutoSaveFn()) return false;
    } catch {
      return false;
    }

    const now = Date.now();
    const minGap = (reason === "freeze" || reason === "pagehide" || reason === "beforeunload")
      ? Math.min(500, this.minAutoSaveGapMs)
      : this.minAutoSaveGapMs;
    if (this.lastAutoSaveAt > 0 && now - this.lastAutoSaveAt < minGap) {
      return false;
    }

    try {
      const ok = this.performAutoSaveFn(reason);
      if (ok !== false) {
        this.lastAutoSaveAt = now;
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.syncHiddenFrames();
    if (this.intervalTimer !== null) {
      clearInterval(this.intervalTimer);
      this.intervalTimer = null;
    }
    if (this.suspendTimer !== null) {
      clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }
    this.detachListeners();
    this.releaseCurrentWebLock();
    void this.releaseCurrentWakeLock();
    this.teardownAudio();
  }

  private attachListeners(): void {
    if (typeof window !== "undefined") {
      window.addEventListener?.("pointerdown", this.onGestureBound, { passive: true });
      window.addEventListener?.("keydown", this.onGestureBound, { passive: true });
      window.addEventListener?.("touchstart", this.onGestureBound, { passive: true });
      window.addEventListener?.("mousedown", this.onGestureBound, { passive: true });
      window.addEventListener?.("focus", this.onFocusBound);
      window.addEventListener?.("pagehide", this.onPageHideBound);
      window.addEventListener?.("pageshow", this.onResumeBound);
      window.addEventListener?.("beforeunload", this.onBeforeUnloadBound);
    }
    if (typeof document !== "undefined") {
      document.addEventListener?.("visibilitychange", this.onVisibilityBound);
      document.addEventListener?.("freeze", this.onFreezeBound);
      document.addEventListener?.("resume", this.onResumeBound);
    }
  }

  private detachListeners(): void {
    if (typeof window !== "undefined") {
      window.removeEventListener?.("pointerdown", this.onGestureBound);
      window.removeEventListener?.("keydown", this.onGestureBound);
      window.removeEventListener?.("touchstart", this.onGestureBound);
      window.removeEventListener?.("mousedown", this.onGestureBound);
      window.removeEventListener?.("focus", this.onFocusBound);
      window.removeEventListener?.("pagehide", this.onPageHideBound);
      window.removeEventListener?.("pageshow", this.onResumeBound);
      window.removeEventListener?.("beforeunload", this.onBeforeUnloadBound);
    }
    if (typeof document !== "undefined") {
      document.removeEventListener?.("visibilitychange", this.onVisibilityBound);
      document.removeEventListener?.("freeze", this.onFreezeBound);
      document.removeEventListener?.("resume", this.onResumeBound);
    }
  }

  /** A browser has exactly one logic source: visible rAF or a hidden, non-rendering heartbeat. */
  get canPresentFrame(): boolean { return !this.pageSuspended && (!this.isBrowser || !isDocumentHidden()); }

  private syncHiddenFrames(): void {
    this.onFrameBoundary?.();
    if (this.hiddenFrameTimer !== null) { clearInterval(this.hiddenFrameTimer); this.hiddenFrameTimer = null; }
    if (this.disposed || !this.enabled || !this.isBrowser || this.pageSuspended || !isDocumentHidden() || !this.onHiddenFrame) return;
    this.hiddenFrameTimer = setInterval(() => {
      if (!this.disposed && this.enabled && !this.pageSuspended && isDocumentHidden() && this.isInGameFn()) this.onHiddenFrame?.();
    }, 50);
  }

  private startAutoSaveTimer(): void {
    if (this.autoSaveIntervalMs <= 0) return;
    this.intervalTimer = setInterval(() => {
      if (this.disposed || this.pageSuspended || (isDocumentHidden() && !(this.isBrowser && this.enabled && this.isInGameFn()))) return;
      this.triggerAutoSave("interval");
    }, this.autoSaveIntervalMs);
  }

  private requestPersistentStorage(): void {
    if (this.persistRequested || !this.isBrowser) return;
    this.persistRequested = true;
    try {
      const nav = getNavigatorLike();
      void nav?.storage?.persist?.()?.catch?.(() => {});
    } catch {
      /* ignore */
    }
  }

  private ensureWebLock(): void {
    if (this.disposed || !this.enabled || !this.isBrowser) return;
    if (this.releaseWebLock || this.webLockPending) return;
    const locks = getNavigatorLike()?.locks;
    const req = locks?.request;
    if (typeof req !== "function" || !locks) return;
    this.webLockPending = true;
    try {
      void req.call(locks, this.lockName, () => new Promise<void>(resolve => {
        this.webLockPending = false;
        if (this.disposed || !this.enabled) {
          resolve();
          return;
        }
        this.releaseWebLock = resolve;
      })).catch(() => {
        this.webLockPending = false;
      });
    } catch {
      this.webLockPending = false;
    }
  }

  private releaseCurrentWebLock(): void {
    this.webLockPending = false;
    const rel = this.releaseWebLock;
    this.releaseWebLock = null;
    if (rel) {
      try { rel(); } catch { /* ignore */ }
    }
  }

  private async ensureWakeLock(): Promise<void> {
    if (this.disposed || !this.enabled || !this.isBrowser || isDocumentHidden()) return;
    if (this.wakeLockSentinel && !this.wakeLockSentinel.released) return;
    if (this.wakeLockPending) return;
    const wakeLock = getNavigatorLike()?.wakeLock;
    const req = wakeLock?.request;
    if (typeof req !== "function" || !wakeLock) return;
    this.wakeLockPending = true;
    try {
      const sentinel = await req.call(wakeLock, "screen");
      this.wakeLockPending = false;
      if (!sentinel) return;
      if (this.disposed || !this.enabled || isDocumentHidden()) {
        await sentinel.release?.().catch(() => {});
        return;
      }
      this.wakeLockSentinel = sentinel;
      sentinel.addEventListener?.("release", this.onWakeLockReleaseBound);
    } catch {
      this.wakeLockPending = false;
    }
  }

  private async releaseCurrentWakeLock(): Promise<void> {
    this.wakeLockPending = false;
    const sentinel = this.wakeLockSentinel;
    this.wakeLockSentinel = null;
    if (!sentinel) return;
    try {
      sentinel.removeEventListener?.("release", this.onWakeLockReleaseBound);
      await sentinel.release?.();
    } catch {
      /* ignore */
    }
  }

  private rampGain(target: number, durationSec = 0.05): void {
    const ac = this.audioCtx;
    const g = this.gainNode;
    if (!ac || !g) return;
    const param = g.gain;
    try {
      if (typeof param.linearRampToValueAtTime === "function" && typeof param.setValueAtTime === "function") {
        const now = ac.currentTime ?? 0;
        param.cancelScheduledValues?.(now);
        param.setValueAtTime(param.value ?? 0, now);
        param.linearRampToValueAtTime(target, now + durationSec);
      } else {
        param.value = target;
      }
    } catch {
      try { param.value = target; } catch { /* ignore */ }
    }
  }

  private ensureAudio(): void {
    if (this.disposed || !this.enabled || !this.isBrowser || !this.hasUserGesture) return;
    if (this.suspendTimer !== null) {
      clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }

    if (!this.audioCtx) {
      const Ctor = getAudioContextCtor();
      if (!Ctor) return;
      let ac: AudioContext;
      try {
        try {
          ac = new Ctor({ latencyHint: "playback" });
        } catch {
          ac = new Ctor();
        }
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = "sine";
        osc.frequency.value = KEEP_ALIVE_FREQ_HZ;
        try {
          gain.gain.value = 0;
        } catch {
          /* ignore */
        }
        osc.connect(gain);
        gain.connect(ac.destination);
        osc.start();
        ac.addEventListener?.("statechange", this.onAudioStateChangeBound);
        this.audioCtx = ac;
        this.oscNode = osc;
        this.gainNode = gain;
      } catch {
        return;
      }
    }

    this.rampGain(KEEP_ALIVE_GAIN, 0.05);
    const state = this.audioCtx.state as string;
    if (state === "suspended" || state === "interrupted") {
      try {
        void this.audioCtx.resume?.().catch(() => {});
      } catch {
        /* ignore */
      }
    }
  }

  private pauseAudio(): void {
    if (!this.audioCtx) return;
    this.rampGain(0, 0.04);
    if (this.suspendTimer !== null) {
      clearTimeout(this.suspendTimer);
    }
    const targetCtx = this.audioCtx;
    this.suspendTimer = setTimeout(() => {
      this.suspendTimer = null;
      if (this.disposed || this.enabled || this.audioCtx !== targetCtx) return;
      try {
        void targetCtx.suspend?.().catch(() => {});
      } catch {
        /* ignore */
      }
    }, 50);
  }

  private teardownAudio(): void {
    const ac = this.audioCtx;
    const osc = this.oscNode;
    const gain = this.gainNode;
    this.audioCtx = null;
    this.oscNode = null;
    this.gainNode = null;
    try { ac?.removeEventListener?.("statechange", this.onAudioStateChangeBound); } catch { /* ignore */ }
    try { osc?.stop?.(); } catch { /* ignore */ }
    try { osc?.disconnect?.(); } catch { /* ignore */ }
    try { gain?.disconnect?.(); } catch { /* ignore */ }
    try { void ac?.close?.().catch(() => {}); } catch { /* ignore */ }
  }
}

export function createTabKeepAlive(opts: TabKeepAliveOptions = {}): TabKeepAlive {
  return new TabKeepAlive(opts);
}
