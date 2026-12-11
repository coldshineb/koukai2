// platform/graphics_quality.ts — 画面质量预设与分项渲染管线参数
import type {
  GraphicsAtmospherePref,
  GraphicsPostFxPref,
  GraphicsQualityPref,
  GraphicsResolutionPref,
  GraphicsShadowPref,
  UserPrefs,
} from "./prefs.ts";

export interface GraphicsOption<T extends string> {
  value: T;
  label: string;
}

export const GRAPHICS_QUALITY_OPTIONS: readonly GraphicsOption<GraphicsQualityPref>[] = [
  { value: "low", label: "低" },
  { value: "medium", label: "中" },
  { value: "high", label: "高" },
  { value: "custom", label: "自定义" },
];

export const GRAPHICS_RESOLUTION_OPTIONS: readonly GraphicsOption<GraphicsResolutionPref>[] = [
  { value: "1", label: "1x" },
  { value: "1.5", label: "1.5x" },
  { value: "2", label: "2x" },
];

export const GRAPHICS_SHADOW_OPTIONS: readonly GraphicsOption<GraphicsShadowPref>[] = [
  { value: "off", label: "关" },
  { value: "low", label: "简" },
  { value: "high", label: "高" },
];

export const GRAPHICS_ATMOSPHERE_OPTIONS: readonly GraphicsOption<GraphicsAtmospherePref>[] = [
  { value: "off", label: "关" },
  { value: "low", label: "轻" },
  { value: "high", label: "全开" },
];

export const GRAPHICS_POSTFX_OPTIONS: readonly GraphicsOption<GraphicsPostFxPref>[] = [
  { value: "off", label: "关" },
  { value: "low", label: "轻" },
  { value: "high", label: "全开" },
];

export interface GraphicsDetailPrefs {
  graphicsResolution: GraphicsResolutionPref;
  graphicsShadow: GraphicsShadowPref;
  graphicsAtmosphere: GraphicsAtmospherePref;
  graphicsPostFx: GraphicsPostFxPref;
}

export type GraphicsPresetId = Exclude<GraphicsQualityPref, "custom">;

const PRESET_DETAILS: Record<GraphicsPresetId, Readonly<GraphicsDetailPrefs>> = {
  low: Object.freeze({
    graphicsResolution: "1",
    graphicsShadow: "off",
    graphicsAtmosphere: "off",
    graphicsPostFx: "off",
  }),
  medium: Object.freeze({
    graphicsResolution: "1.5",
    graphicsShadow: "low",
    graphicsAtmosphere: "low",
    graphicsPostFx: "low",
  }),
  high: Object.freeze({
    graphicsResolution: "2",
    graphicsShadow: "high",
    graphicsAtmosphere: "high",
    graphicsPostFx: "high",
  }),
};

export interface GraphicsQualityProfile {
  quality: GraphicsQualityPref;
  resolution: GraphicsResolutionPref;
  shadow: GraphicsShadowPref;
  atmosphere: GraphicsAtmospherePref;
  postFx: GraphicsPostFxPref;
  /** 主画布与过场画布最大 DPR 上限 */
  maxCanvasDpr: number;
  /** WebGL2 渲染目标相对画布物理像素的缩放倍率 */
  stageScale: number;
  /** Pass 2 阴影与接触 AO 档位（0=关，1=8步轻量投影无AO，2=22步完整软影+AO） */
  shadowLevel: 0 | 1 | 2;
  /** Pass 2 大气与光效档位（0=关，1=窗灯溢光+海面云影，2=全开含体积光束与浮尘） */
  atmosphereLevel: 0 | 1 | 2;
  /** Pass 3 HDR Bloom 双向模糊轮数（0=跳过 Pass 3） */
  bloomPasses: number;
  /** Pass 4 HDR Bloom 混合强度 */
  bloomStrength: number;
  /** Pass 4 移轴景深强度倍率（0=关闭 9-tap 景深模糊） */
  dofScale: number;
  /** Pass 4 四周暗角强度（0=关闭暗角） */
  vignetteStrength: number;
}

const RES_DPR: Record<GraphicsResolutionPref, number> = {
  "1": 1,
  "1.5": 1.5,
  "2": 2,
};

const SHADOW_LEVEL: Record<GraphicsShadowPref, 0 | 1 | 2> = {
  off: 0,
  low: 1,
  high: 2,
};

const ATMOSPHERE_LEVEL: Record<GraphicsAtmospherePref, 0 | 1 | 2> = {
  off: 0,
  low: 1,
  high: 2,
};

const POSTFX_PARAMS: Record<GraphicsPostFxPref, { bloomPasses: number; bloomStrength: number; dofScale: number; vignetteStrength: number }> = {
  off: { bloomPasses: 0, bloomStrength: 0, dofScale: 0, vignetteStrength: 0 },
  low: { bloomPasses: 1, bloomStrength: 0.24, dofScale: 0.45, vignetteStrength: 0.22 },
  high: { bloomPasses: 2, bloomStrength: 0.38, dofScale: 1, vignetteStrength: 0.42 },
};

export function normalizeGraphicsQuality(v: unknown): GraphicsQualityPref {
  return v === "low" || v === "medium" || v === "high" || v === "custom" ? v : "high";
}

function normRes(v: unknown, fallback: GraphicsResolutionPref): GraphicsResolutionPref {
  return v === "1" || v === "1.5" || v === "2" ? v : fallback;
}

function normThree<T extends "off" | "low" | "high">(v: unknown, fallback: T): T {
  return v === "off" || v === "low" || v === "high" ? (v as T) : fallback;
}

export function detectGraphicsPreset(details: Partial<GraphicsDetailPrefs>): GraphicsQualityPref {
  const res = normRes(details.graphicsResolution, "2");
  const sh = normThree(details.graphicsShadow, "high");
  const at = normThree(details.graphicsAtmosphere, "high");
  const pf = normThree(details.graphicsPostFx, "high");
  for (const id of ["low", "medium", "high"] as const) {
    const p = PRESET_DETAILS[id];
    if (
      p.graphicsResolution === res &&
      p.graphicsShadow === sh &&
      p.graphicsAtmosphere === at &&
      p.graphicsPostFx === pf
    ) {
      return id;
    }
  }
  return "custom";
}

export function applyGraphicsPresetToPrefs(prefs: Partial<UserPrefs>, preset: GraphicsQualityPref): void {
  const norm = normalizeGraphicsQuality(preset);
  prefs.graphicsQuality = norm;
  if (norm !== "custom") {
    const d = PRESET_DETAILS[norm];
    prefs.graphicsResolution = d.graphicsResolution;
    prefs.graphicsShadow = d.graphicsShadow;
    prefs.graphicsAtmosphere = d.graphicsAtmosphere;
    prefs.graphicsPostFx = d.graphicsPostFx;
  }
}

function buildProfile(prefs?: Partial<UserPrefs> | null): Readonly<GraphicsQualityProfile> {
  const q = normalizeGraphicsQuality(prefs?.graphicsQuality);
  const base = PRESET_DETAILS[q === "custom" ? "high" : q];
  const resolution = normRes(prefs?.graphicsResolution, base.graphicsResolution);
  const shadow = normThree(prefs?.graphicsShadow, base.graphicsShadow);
  const atmosphere = normThree(prefs?.graphicsAtmosphere, base.graphicsAtmosphere);
  const postFx = normThree(prefs?.graphicsPostFx, base.graphicsPostFx);
  const quality = detectGraphicsPreset({
    graphicsResolution: resolution,
    graphicsShadow: shadow,
    graphicsAtmosphere: atmosphere,
    graphicsPostFx: postFx,
  });
  const pf = POSTFX_PARAMS[postFx];
  return Object.freeze({
    quality,
    resolution,
    shadow,
    atmosphere,
    postFx,
    maxCanvasDpr: RES_DPR[resolution],
    stageScale: 1,
    shadowLevel: SHADOW_LEVEL[shadow],
    atmosphereLevel: ATMOSPHERE_LEVEL[atmosphere],
    bloomPasses: pf.bloomPasses,
    bloomStrength: pf.bloomStrength,
    dofScale: pf.dofScale,
    vignetteStrength: pf.vignetteStrength,
  });
}

let currentProfile: Readonly<GraphicsQualityProfile> = buildProfile({ graphicsQuality: "high" });

export function getGraphicsQuality(): GraphicsQualityPref {
  return currentProfile.quality;
}

export function getGraphicsQualityProfile(quality?: GraphicsQualityPref): Readonly<GraphicsQualityProfile> {
  if (!quality) return currentProfile;
  return buildProfile({ graphicsQuality: quality });
}

export function applyGraphicsQuality(prefs: Partial<UserPrefs> | null | undefined): Readonly<GraphicsQualityProfile> {
  currentProfile = buildProfile(prefs);
  return currentProfile;
}
