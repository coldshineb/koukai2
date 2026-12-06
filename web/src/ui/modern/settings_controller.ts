// ui/modern/settings_controller.ts — 现代 DOM 环境设置弹窗控制器
import { GameConst, OptionFlag } from "../../model/flags.ts";
import { createDefaultPrefs, EXPERIMENTAL_TOGGLES, RULE_TOGGLES, savePrefs } from "../../core/prefs.ts";
import { formatBuildTimestamp, getBuildBadgeLabel, getBuildInfo } from "../../core/build_info.ts";
import { UI_STR } from "../strings.ts";
import { runDomSettingsModal } from "../hud.ts";
import { openDomUpdateModal } from "../update_modal.ts";
import { clearComposedPortraitCache, syncDomDialog, syncPortraitRenderingClass } from "../modals.ts";
import { getNativePlatform } from "../../save/storage_bridge.ts";

export async function runModernSettings(ctx: any): Promise<void> {
  const g = ctx.state.model.globals;
  const prefs = (ctx.prefs ??= createDefaultPrefs());
  const toggle = async (r: number) => {
    if ((r >> 1) === 0) {
      g.options ^= OptionFlag.ANIMATION;
      return;
    }
    const bgm = ctx.bgm;
    const song = bgm.song ?? 0xff;
    if (song === 0xff || ctx.noSoundDriver) return;
    g.options ^= OptionFlag.BGM;
    if (g.options & OptionFlag.BGM) {
      if ((g.weather & 15) === 1) {
        ctx.sfx?.voice(0x0c5a);
        ctx.sfx?.note(0x30);
      }
      bgm.playSong(song);
    } else {
      ctx.sfx?.off();
      bgm.fadeOut();
      await bgm.stopped?.();
    }
  };
  const togglePack = async () => {
    prefs.bgmPack = prefs.bgmPack === "cd30" ? "ps1" : "cd30";
    savePrefs(prefs);
    await ctx.bgm?.setPack?.(prefs.bgmPack);
  };
  const setSlider = (prop: "seaScroll" | "seaSpeed", max: number, v: number) => {
    g[prop] = Math.max(0, Math.min(max, Math.round(v)));
  };
  const mapPrefToggles = (list: readonly { key: string; label: string; hint: string }[]) =>
    list.map(item => ({
      label: item.label,
      hint: item.hint,
      onText: "开",
      offText: "关",
      get: () => Boolean(prefs[item.key]),
      toggle: () => {
        prefs[item.key] = !prefs[item.key];
        savePrefs(prefs);
      },
    }));
  const SL = UI_STR.settingsLabels;
  await runDomSettingsModal({
    title: UI_STR.settingsTitle,
    toggles: [
      { label: SL[0], onText: "ON", offText: "OFF", get: () => !!(g.options & OptionFlag.ANIMATION), toggle: () => toggle(0) },
      { label: SL[1], onText: "ON", offText: "OFF", get: () => !!(g.options & OptionFlag.BGM), toggle: () => toggle(2) },
      {
        label: "音乐版本",
        onText: "30周年CD",
        offText: "PS1版",
        hint: "未收录曲目自动回退 PS1 版",
        get: () => prefs.bgmPack === "cd30",
        toggle: togglePack,
      },
      {
        label: "港内画质",
        onText: "HD-2D光影",
        offText: "原版像素",
        hint: "WebGL2 实时凹凸光影、水面倒影、太阳斜影、夜景灯火、HDR泛光与移轴景深",
        get: () => Boolean(prefs.hdPortTextures),
        toggle: () => {
          prefs.hdPortTextures = !prefs.hdPortTextures;
          savePrefs(prefs);
          const gCur = ctx.state?.model?.globals;
          const ps = ctx.clock?.portScene;
          if (ps && gCur && gCur.port !== GameConst.EMPTY_SLOT) {
            ps.syncPortTextureMode?.();
          }
        },
      },
      {
        label: "角色头像",
        onText: "高清重绘",
        offText: "原版像素",
        hint: "切换全角色、外传人物及随机海盗/航海士拼合头像为复刻水彩重绘或原版像素",
        get: () => prefs.hdPortraits !== false,
        toggle: () => {
          prefs.hdPortraits = !(prefs.hdPortraits !== false);
          savePrefs(prefs);
          ctx.art?.setHdPortraits?.(prefs.hdPortraits);
          clearComposedPortraitCache();
          syncPortraitRenderingClass(prefs.hdPortraits);
          if (ctx.scr) {
            ctx.scr.dirty = true;
            if (ctx.scr.wideDialog) syncDomDialog(ctx.art, ctx.scr.wideDialog);
          }
        },
      },
      ...(getNativePlatform() === null
        ? [{
            label: "防标签页休眠保活",
            onText: "开启",
            offText: "关闭",
            hint: "通过静音保活音轨、Web Lock 与屏幕防休眠阻止浏览器冻结/休眠标签页，切走标签页时自动保存安全进度并开启防误关提醒",
            get: () => prefs.keepTabAlive !== false,
            toggle: () => {
              prefs.keepTabAlive = !(prefs.keepTabAlive !== false);
              savePrefs(prefs);
              ctx.keepAlive?.setEnabled?.(prefs.keepTabAlive);
            },
          }]
        : []),
    ],
    sliders: [
      { label: SL[3], min: 0, max: 10, get: () => g.seaScroll, set: v => setSlider("seaScroll", 10, v) },
      { label: SL[4], min: 0, max: 10, get: () => g.seaSpeed, set: v => setSlider("seaSpeed", 10, v) },
    ],
    ruleToggles: mapPrefToggles(RULE_TOGGLES),
    experimentalToggles: mapPrefToggles(EXPERIMENTAL_TOGGLES),
    assistToggles: [
      {
        label: "航海统筹面板",
        hint: "开启后可通过顶部栏「航海统筹」或按 F8 打开独立浮窗：快速传送港口、查验未发现村落、编辑角色数值/金币/航海家/船舰信息",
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
          hint: "仅 Nightly 发布版在进入标题画面时于后台静默检查，不阻塞开屏且不自动下载",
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
