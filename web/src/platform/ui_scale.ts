// platform/ui_scale.ts — 高分屏 (2K/4K) 自适应与手动界面缩放控制
import type { UiScalePref, UserPrefs } from "./prefs.ts";

export interface UiScaleOption {
  value: UiScalePref;
  label: string;
}

export const UI_SCALE_OPTIONS: readonly UiScaleOption[] = [
  { value: "auto", label: "自动" },
  { value: "1", label: "100%" },
  { value: "1.25", label: "125%" },
  { value: "1.5", label: "150%" },
  { value: "1.75", label: "175%" },
  { value: "2", label: "200%" },
];

const MANUAL_SCALES: Record<Exclude<UiScalePref, "auto">, number> = {
  "1": 1,
  "1.25": 1.25,
  "1.5": 1.5,
  "1.75": 1.75,
  "2": 2,
};

let currentWebUiScale = 1;
let resizeBound = false;

/** 仅对高分辨率桌面视口 (>= 2K/4K) 在自动模式下放大界面，保持 1080p 与移动端原比例。 */
export function computeAutoUiScale(rawWidth: number, rawHeight: number): number {
  if (!(rawWidth >= 2350 && rawHeight >= 1300)) return 1;
  if (typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)")?.matches) return 1;
  const ratio = Math.min(rawWidth / 2048, rawHeight / 1152);
  const stepped = Math.round(ratio * 20) / 20;
  return Math.min(2.2, Math.max(1.15, stepped));
}

export function resolveUiScaleFactor(prefs: Partial<UserPrefs> | null | undefined, rawWidth: number, rawHeight: number): number {
  const pref = prefs?.uiScale;
  if (pref && pref !== "auto" && pref in MANUAL_SCALES) {
    return MANUAL_SCALES[pref as Exclude<UiScalePref, "auto">];
  }
  return computeAutoUiScale(rawWidth, rawHeight);
}

/** 返回 Web 模式下当前生效的 CSS UI 缩放系数（Electron 下由原生整页缩放接管，始终返回 1）。 */
export function getWebUiScale(): number {
  return currentWebUiScale;
}

function syncTopbarDensityClasses(effectiveWidth: number): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (!root?.classList?.toggle) return;
  const w = effectiveWidth > 0 ? effectiveWidth : 0;
  root.classList.toggle("uw2-topbar-compact", w > 0 && w <= 1140);
  root.classList.toggle("uw2-topbar-tight", w > 0 && w <= 960);
  const isCoarse = typeof window !== "undefined" && Boolean(window.matchMedia?.("(pointer: coarse)")?.matches);
  root.classList.toggle("uw2-topbar-wrap", !isCoarse && w > 0 && w <= 760);
}

export function applyUiScale(prefs: Partial<UserPrefs> | null | undefined): number {
  if (typeof window === "undefined" || typeof document === "undefined") return 1;

  const nativeApp = (window as any).uw2App;
  const root = document.documentElement;
  if (typeof nativeApp?.setZoomFactor === "function") {
    const curZoom = Number(nativeApp.getZoomFactor?.() || 1) || 1;
    const rawW = (window.innerWidth || 0) * curZoom;
    const rawH = (window.innerHeight || 0) * curZoom;
    const target = resolveUiScaleFactor(prefs, rawW, rawH);
    currentWebUiScale = 1;
    root?.style?.removeProperty?.("--uw2-web-ui-scale");
    root?.classList?.remove?.("uw2-web-scaled");
    let applied = curZoom;
    if (Math.abs(target - curZoom) > 0.01) {
      applied = Number(nativeApp.setZoomFactor(target) || target) || target;
    }
    syncTopbarDensityClasses(rawW > 0 ? rawW / applied : 0);
    return applied;
  }

  const rawW = window.innerWidth || 0;
  const rawH = window.innerHeight || 0;
  const target = resolveUiScaleFactor(prefs, rawW, rawH);
  currentWebUiScale = target;
  if (Math.abs(target - 1) > 0.01) {
    root?.style?.setProperty?.("--uw2-web-ui-scale", String(target));
    root?.classList?.add?.("uw2-web-scaled");
  } else {
    currentWebUiScale = 1;
    root?.style?.removeProperty?.("--uw2-web-ui-scale");
    root?.classList?.remove?.("uw2-web-scaled");
  }
  syncTopbarDensityClasses(rawW > 0 ? rawW / currentWebUiScale : 0);
  return currentWebUiScale;
}

export function initUiScaleSync(getPrefs: () => Partial<UserPrefs> | null | undefined): void {
  applyUiScale(getPrefs());
  if (resizeBound || typeof window === "undefined") return;
  resizeBound = true;
  let rafId = 0;
  window.addEventListener("resize", () => {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      applyUiScale(getPrefs());
    });
  });
}
