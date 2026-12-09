// ui/modern/settings_controller.ts — 现代 DOM 环境设置弹窗控制器
import { createDefaultPrefs, DEFAULT_PREFS, RULE_TOGGLES, savePrefs } from "../../core/prefs.ts";
import type { UiScalePref } from "../../core/prefs.ts";
import { applyUiScale, UI_SCALE_OPTIONS } from "../../core/ui_scale.ts";
import { formatBuildTimestamp, getBuildBadgeLabel, getBuildInfo } from "../../core/build_info.ts";
import { UI_STR } from "../strings.ts";
import { runDomSettingsModal } from "../settings_modal.ts";
import { openDomUpdateModal } from "../update_modal.ts";
import { getNativePlatform } from "../../save/storage_bridge.ts";

export async function runModernSettings(ctx: any): Promise<void> {
  const prefs = (ctx.prefs ??= createDefaultPrefs());
  const togglePack = async () => {
    prefs.bgmPack = prefs.bgmPack === "cd30" ? "ps1" : "cd30";
    savePrefs(prefs);
    await ctx.bgm?.setPack?.(prefs.bgmPack);
  };
  const mapRuleToggles = (list: typeof RULE_TOGGLES) =>
    list.map(item => ({
      label: item.label,
      hint: item.hint,
      defaultOn: Boolean(DEFAULT_PREFS[item.key]),
      onText: "开",
      offText: "关",
      get: () => Boolean(prefs[item.key]),
      toggle: () => {
        prefs[item.key] = !prefs[item.key];
        savePrefs(prefs);
      },
    }));
  await runDomSettingsModal({
    title: UI_STR.settingsTitle,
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
    ruleToggles: mapRuleToggles(RULE_TOGGLES),
    onResetRules: () => {
      for (const item of RULE_TOGGLES) {
        prefs[item.key] = DEFAULT_PREFS[item.key];
      }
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
