// ui/settings_controller.ts — 环境设置弹窗控制器
import { createDefaultPrefs, DEFAULT_PREFS, RULE_TOGGLE_KEYS, savePrefs } from "../platform/prefs.ts";
import type { RuleToggleKey, UiScalePref } from "../platform/prefs.ts";
import { applyUiScale, UI_SCALE_OPTIONS } from "../platform/ui_scale.ts";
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
