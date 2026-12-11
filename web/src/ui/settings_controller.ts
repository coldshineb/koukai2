// ui/settings_controller.ts — 环境设置弹窗控制器
import { createDefaultPrefs, DEFAULT_PREFS, RULE_TOGGLE_KEYS, savePrefs } from "../platform/prefs.ts";
import type {
  GraphicsAtmospherePref,
  GraphicsPostFxPref,
  GraphicsQualityPref,
  GraphicsResolutionPref,
  GraphicsShadowPref,
  RuleToggleKey,
  UiScalePref,
} from "../platform/prefs.ts";
import { applyUiScale, UI_SCALE_OPTIONS } from "../platform/ui_scale.ts";
import {
  applyGraphicsPresetToPrefs,
  applyGraphicsQuality,
  detectGraphicsPreset,
  GRAPHICS_ATMOSPHERE_OPTIONS,
  GRAPHICS_POSTFX_OPTIONS,
  GRAPHICS_QUALITY_OPTIONS,
  GRAPHICS_RESOLUTION_OPTIONS,
  GRAPHICS_SHADOW_OPTIONS,
} from "../platform/graphics_quality.ts";
import { formatBuildTimestamp, getBuildBadgeLabel, getBuildInfo } from "../platform/build_info.ts";
import { runDomSettingsModal } from "./settings_modal.ts";
import { openDomUpdateModal } from "./update_modal.ts";
import { getNativePlatform } from "../platform/storage_bridge.ts";

const RULE_TOGGLE_TEXT: Record<RuleToggleKey, { label: string; hint: string }> = {
  fixPirateChase: { label: "优化海盗追踪与脱战机制", hint: "防止海盗堵港，撤离后解除追踪并获免战缓冲" },
  fixDelegateRoute: { label: "优化委任起航与靠港路线", hint: "修正起航绕远，进入目的海域后就近靠港" },
  fixSupplyMorale: { label: "修复借补给士气错算与水手清零", hint: "按本船统率结算士气，消除士气 ≥ 20 下溢清零" },
};

export async function runDomSettings(ctx: any): Promise<void> {
  const prefs = (ctx.prefs ??= createDefaultPrefs());
  const togglePack = async () => {
    prefs.bgmPack = prefs.bgmPack === "cd30" ? "ps1" : "cd30";
    savePrefs(prefs);
    await ctx.bgm?.setPack?.(prefs.bgmPack);
  };
  const ruleToggles = RULE_TOGGLE_KEYS.map(key => ({
    ...RULE_TOGGLE_TEXT[key],
    onText: "开",
    offText: "关",
    get: () => Boolean(prefs[key]),
    toggle: () => {
      prefs[key] = !prefs[key];
      savePrefs(prefs);
    },
  }));
  const syncGraphics = () => {
    savePrefs(prefs);
    applyGraphicsQuality(prefs);
    ctx?.scr?.refreshSize?.();
    if (ctx?.scr) ctx.scr.dirty = true;
  };
  const presetLabel = () => {
    const cur = detectGraphicsPreset(prefs);
    return GRAPHICS_QUALITY_OPTIONS.find(o => o.value === cur)?.label ?? "高";
  };
  await runDomSettingsModal({
    title: "设置",
    toggles: [
      {
        label: "音乐版本",
        onText: "30周年CD",
        offText: "PS1版",
        hint: "未收录曲目回退 PS1",
        get: () => prefs.bgmPack === "cd30",
        toggle: togglePack,
      },
      ...(getNativePlatform() === null
        ? [{
            label: "防标签页休眠保活",
            onText: "开启",
            offText: "关闭",
            hint: "切出时自动存档；开启后在浏览器允许时继续航行，系统冻结期间不补算进度",
            get: () => prefs.keepTabAlive !== false,
            toggle: () => {
              prefs.keepTabAlive = !(prefs.keepTabAlive !== false);
              savePrefs(prefs);
              ctx.keepAlive?.setEnabled?.(prefs.keepTabAlive);
            },
          }]
        : []),
    ],
    choices: [
      {
        label: "界面缩放",
        options: UI_SCALE_OPTIONS,
        get: () => prefs.uiScale ?? "auto",
        set: (v: string) => {
          prefs.uiScale = v as UiScalePref;
          savePrefs(prefs);
          applyUiScale(prefs);
          if (ctx?.scr) ctx.scr.dirty = true;
        },
      },
    ],
    choiceSections: [
      {
        heading: "画面与特效",
        badge: presetLabel,
        choices: [
          {
            label: "画质预设",
            options: GRAPHICS_QUALITY_OPTIONS,
            get: () => detectGraphicsPreset(prefs),
            set: (v: string) => {
              applyGraphicsPresetToPrefs(prefs, v as GraphicsQualityPref);
              syncGraphics();
            },
          },
          {
            label: "渲染清晰度",
            hint: "画布与 WebGL 物理像素上限，2x 最锐利，1x 最省 GPU",
            options: GRAPHICS_RESOLUTION_OPTIONS,
            get: () => prefs.graphicsResolution ?? "2",
            set: (v: string) => {
              prefs.graphicsResolution = v as GraphicsResolutionPref;
              prefs.graphicsQuality = detectGraphicsPreset(prefs);
              syncGraphics();
            },
          },
          {
            label: "阴影与遮蔽",
            hint: "控制建筑与地形太阳投影步进及接触环境光遮蔽",
            options: GRAPHICS_SHADOW_OPTIONS,
            get: () => prefs.graphicsShadow ?? "high",
            set: (v: string) => {
              prefs.graphicsShadow = v as GraphicsShadowPref;
              prefs.graphicsQuality = detectGraphicsPreset(prefs);
              syncGraphics();
            },
          },
          {
            label: "大气与光效",
            hint: "控制窗灯溢光、海面云影、斜向阳光束与浮尘萤火",
            options: GRAPHICS_ATMOSPHERE_OPTIONS,
            get: () => prefs.graphicsAtmosphere ?? "high",
            set: (v: string) => {
              prefs.graphicsAtmosphere = v as GraphicsAtmospherePref;
              prefs.graphicsQuality = detectGraphicsPreset(prefs);
              syncGraphics();
            },
          },
          {
            label: "后期特效",
            hint: "控制 HDR 泛光、移轴微距景深与画面四周暗角",
            options: GRAPHICS_POSTFX_OPTIONS,
            get: () => prefs.graphicsPostFx ?? "high",
            set: (v: string) => {
              prefs.graphicsPostFx = v as GraphicsPostFxPref;
              prefs.graphicsQuality = detectGraphicsPreset(prefs);
              syncGraphics();
            },
          },
        ],
      },
    ],
    ruleToggles,
    onResetRules: () => {
      for (const key of RULE_TOGGLE_KEYS) prefs[key] = DEFAULT_PREFS[key];
      savePrefs(prefs);
    },
    assistToggles: [
      {
        label: "航海统筹面板",
        hint: "顶栏或按 F8 呼出，支持传送与状态编辑",
        onText: "开",
        offText: "关",
        get: () => Boolean(prefs.expeditionConsole),
        toggle: () => {
          prefs.expeditionConsole = !prefs.expeditionConsole;
          savePrefs(prefs);
          ctx.shell?.syncExpeditionTool?.(Boolean(prefs.expeditionConsole));
        },
      },
    ],
    updateInfo: (() => {
      const info = getBuildInfo();
      return {
        buildLabel: `当前版本：${getBuildBadgeLabel(info)}`,
        buildHint: `构建时间：${formatBuildTimestamp(info.builtAt)}（v${info.version}）`,
        autoCheckToggle: {
          label: "启动时自动检查 Nightly 更新",
          onText: "开",
          offText: "关",
          get: () => prefs.autoCheckUpdate !== false,
          toggle: () => {
            prefs.autoCheckUpdate = !(prefs.autoCheckUpdate !== false);
            savePrefs(prefs);
          },
        },
        onOpenUpdate: () => openDomUpdateModal(ctx),
      };
    })(),
  });
}
