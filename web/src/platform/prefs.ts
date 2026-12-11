// platform/prefs.ts — 跨存档的用户偏好（原生配置与 localStorage）
import { readNativePrefsSync, writeNativePrefs } from "./storage_bridge.ts";

export type BgmPackId = "ps1" | "cd30";
export type UiScalePref = "auto" | "1" | "1.25" | "1.5" | "1.75" | "2";
export type GraphicsQualityPref = "low" | "medium" | "high" | "custom";
export type GraphicsResolutionPref = "1" | "1.5" | "2";
export type GraphicsShadowPref = "off" | "low" | "high";
export type GraphicsAtmospherePref = "off" | "low" | "high";
export type GraphicsPostFxPref = "off" | "low" | "high";

export interface UserPrefs {
  bgmPack: BgmPackId;
  uiScale: UiScalePref;
  graphicsQuality: GraphicsQualityPref;
  graphicsResolution: GraphicsResolutionPref;
  graphicsShadow: GraphicsShadowPref;
  graphicsAtmosphere: GraphicsAtmospherePref;
  graphicsPostFx: GraphicsPostFxPref;
  fixPirateChase: boolean;
  fixDelegateRoute: boolean;
  fixSupplyMorale: boolean;
  expeditionConsole: boolean;
  autoCheckUpdate: boolean;
  keepTabAlive: boolean;
  ignoredNightlySha: string;
}

export const PREFS_STORAGE_KEY = "uw2.prefs.v1";
export const DEFAULT_PREFS: Readonly<UserPrefs> = Object.freeze({
  bgmPack: "ps1",
  uiScale: "auto",
  graphicsQuality: "high",
  graphicsResolution: "2",
  graphicsShadow: "high",
  graphicsAtmosphere: "high",
  graphicsPostFx: "high",
  fixPirateChase: true,
  fixDelegateRoute: true,
  fixSupplyMorale: true,
  expeditionConsole: false,
  autoCheckUpdate: true,
  keepTabAlive: true,
  ignoredNightlySha: "",
});

export function createDefaultPrefs(): UserPrefs {
  return { ...DEFAULT_PREFS };
}

export function loadPrefs(): UserPrefs {
  const out = createDefaultPrefs();
  const nativeRaw = readNativePrefsSync();
  const lsRaw = (() => {
    if (typeof localStorage === "undefined") return null;
    try { return localStorage.getItem(PREFS_STORAGE_KEY); } catch { return null; }
  })();
  const raw = nativeRaw ?? lsRaw;
  if (!raw) return out;
  try {
    const parsed = JSON.parse(raw) as Partial<UserPrefs>;
    if (parsed.bgmPack === "ps1" || parsed.bgmPack === "cd30") out.bgmPack = parsed.bgmPack;
    if (
      parsed.uiScale === "auto" ||
      parsed.uiScale === "1" ||
      parsed.uiScale === "1.25" ||
      parsed.uiScale === "1.5" ||
      parsed.uiScale === "1.75" ||
      parsed.uiScale === "2"
    ) {
      out.uiScale = parsed.uiScale;
    }
    if (
      parsed.graphicsQuality === "low" ||
      parsed.graphicsQuality === "medium" ||
      parsed.graphicsQuality === "high" ||
      parsed.graphicsQuality === "custom"
    ) {
      out.graphicsQuality = parsed.graphicsQuality;
      if (parsed.graphicsQuality === "low") {
        out.graphicsResolution = "1";
        out.graphicsShadow = "off";
        out.graphicsAtmosphere = "off";
        out.graphicsPostFx = "off";
      } else if (parsed.graphicsQuality === "medium") {
        out.graphicsResolution = "1.5";
        out.graphicsShadow = "low";
        out.graphicsAtmosphere = "low";
        out.graphicsPostFx = "low";
      }
    }
    if (
      parsed.graphicsResolution === "1" ||
      parsed.graphicsResolution === "1.5" ||
      parsed.graphicsResolution === "2"
    ) {
      out.graphicsResolution = parsed.graphicsResolution;
    }
    if (
      parsed.graphicsShadow === "off" ||
      parsed.graphicsShadow === "low" ||
      parsed.graphicsShadow === "high"
    ) {
      out.graphicsShadow = parsed.graphicsShadow;
    }
    if (
      parsed.graphicsAtmosphere === "off" ||
      parsed.graphicsAtmosphere === "low" ||
      parsed.graphicsAtmosphere === "high"
    ) {
      out.graphicsAtmosphere = parsed.graphicsAtmosphere;
    }
    if (
      parsed.graphicsPostFx === "off" ||
      parsed.graphicsPostFx === "low" ||
      parsed.graphicsPostFx === "high"
    ) {
      out.graphicsPostFx = parsed.graphicsPostFx;
    }
    if (parsed.fixPirateChase !== undefined) out.fixPirateChase = Boolean(parsed.fixPirateChase);
    if (parsed.fixDelegateRoute !== undefined) out.fixDelegateRoute = Boolean(parsed.fixDelegateRoute);
    if (parsed.fixSupplyMorale !== undefined) out.fixSupplyMorale = Boolean(parsed.fixSupplyMorale);
    out.expeditionConsole = Boolean(parsed.expeditionConsole);
    if (parsed.autoCheckUpdate !== undefined) out.autoCheckUpdate = Boolean(parsed.autoCheckUpdate);
    if (parsed.keepTabAlive !== undefined) out.keepTabAlive = Boolean(parsed.keepTabAlive);
    if (typeof parsed.ignoredNightlySha === "string") out.ignoredNightlySha = parsed.ignoredNightlySha;
    if (!nativeRaw && lsRaw) writeNativePrefs(JSON.stringify(out));
  } catch {
    // 忽略损坏的本地存储
  }
  return out;
}

export function savePrefs(prefs: UserPrefs): void {
  const json = JSON.stringify(prefs, Object.keys(DEFAULT_PREFS));
  writeNativePrefs(json);
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, json);
  } catch {
    // 忽略容量限制等写入错误
  }
}

/** 设置里可以开关的规则修正（文字在 ui/settings_controller.ts） */
export type RuleToggleKey = "fixPirateChase" | "fixDelegateRoute" | "fixSupplyMorale";
export const RULE_TOGGLE_KEYS: readonly RuleToggleKey[] = ["fixPirateChase", "fixDelegateRoute", "fixSupplyMorale"];
