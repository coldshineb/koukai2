// ui/modal_base/safe_area.ts — 安全区（刘海 / 导航栏）读取与同步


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
