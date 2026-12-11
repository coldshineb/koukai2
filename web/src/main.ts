import { NAME_CATALOG } from "./text/name_catalog.ts";
// main.ts — 游戏主入口：初始化核心模块、现代 HUD 与场景调度循环
import { Screen } from "./renderer/screen.ts";
import { Sys } from "./platform/sys.ts";
import { bindInput } from "./app/input.ts";
import { BGM } from "./platform/audio.ts";
import { loadPrefs } from "./platform/prefs.ts";
import { initUiScaleSync } from "./platform/ui_scale.ts";
import { applyGraphicsQuality } from "./platform/graphics_quality.ts";
import { SfxPort } from "./platform/sfx.ts";
import { loadJSON } from "./platform/assets.ts";
import { Palette, paletteTables } from "./app/palette.ts";
import type { GameContext } from "./ports/context.ts";
import type { MapNodesJson } from "./data/bin_json.ts";
import { createTextSystem } from "./ui/text_system.ts";
import { GameState } from "./model/state.ts";
import { expandInitialWorld, type InitialWorldSeed } from "./model/world_seed.ts";
import { SaveStore } from "./save/store.ts";
import { getNativePlatform, getNativeSaveDir, openNativeSaveDir, exportViaNativeDialog } from "./platform/storage_bridge.ts";
import { Title } from "./app/title.ts";
import { initSafeAreaSync, onSafeInsetsChange } from "./ui/modal_base/safe_area.ts";
import { initEditContextMenu } from "./ui/edit_context_menu.ts";
import { GameClock } from "./app/clock.ts";
import { isCombatInProgress } from "./game/combat_lifecycle.ts";
import { playOpening } from "./ui/opening_player.ts";
import { playGaidenEnding } from "./ui/ending_player.ts";
import { playUw2Ending } from "./ui/ending_player/uw2.ts";
import { mainEnding } from "./app/endgame.ts";
import { MainExit } from "./game/main_exit.ts";
import { duelFromStory } from "./scenes/duel.ts";
import { loadPortAssets } from "./scenes/port/util.ts";
import { launchSeaFortressBattle } from "./scenes/battle.ts";
import { activateCampaign } from "./game/campaign_switch.ts";
import { GameRuntime } from "./platform/runtime.ts";
import { Shell } from "./ui/shell.ts";
import { openDomSettings } from "./scenes/commands.ts";
import { requestLoadSlot, requestReturnToTitle } from "./ui/world_hud.ts";
import { hasActiveDomTitleScreen, isDomTitleEntryLocked, wakeDomTitleMenu } from "./ui/title_screen/menu.ts";
import { toggleExpeditionWindow } from "./ui/expedition_modal/window.ts";
import { GameUI } from "./ui/presenter.ts";
import { StoryHost } from "./ui/story_host.ts";
import { ArtRegistry } from "./data/art_registry.ts";
import { getSharedStageRenderer, recoverSharedStageOnForeground } from "./renderer/stage_gl.ts";
import { releaseWorldRendererCaches } from "./renderer/world/stage.ts";
import { maybeRunStartupUpdateCheck } from "./platform/updater.ts";
import { createTabKeepAlive, saveEmergencyAutoSnapshot } from "./app/keep_alive.ts";
import { GameConst } from "./model/flags.ts";

const ASSETS = "./assets";
const canvas = document.getElementById("screen") as HTMLCanvasElement;

const scr = new Screen(canvas);
initSafeAreaSync();
onSafeInsetsChange(insets => {
  scr.safeInsets = insets;
  scr.dirty = true;
});
const sys = new Sys();
const stageEl = document.getElementById("uw2-stage") || canvas;
const syncStageSize = (): void => {
  const r = stageEl.getBoundingClientRect();
  scr.resize(r.width, r.height);
};
syncStageSize();
if (typeof ResizeObserver !== "undefined") new ResizeObserver(syncStageSize).observe(stageEl);
addEventListener("resize", syncStageSize);
bindInput(canvas, sys, scr);

// 加载现代结构化游戏数据；文本统一为 Unicode，不再加载 DOS 字库映射。
const world = expandInitialWorld(await loadJSON<InitialWorldSeed>(`${ASSETS}/data/world.json`, { cache: false }));
const state = GameState.fromCurrentState(world);

const prefs = loadPrefs();
state._prefs = prefs;
applyGraphicsQuality(prefs);
initUiScaleSync(() => state._prefs || prefs);
initEditContextMenu();
syncStageSize();

const bgm = new BGM(ASSETS);
const art = new ArtRegistry(ASSETS);
// 手机 / 平板 / 内存 ≤4GB：只预载头像、插图、建筑内景，并照旧在进港时释放大图；桌面端把对话用到的图一次性载入
art.lowMemory =
  getNativePlatform() === "android" ||
  (typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches) ||
  (typeof navigator !== "undefined" && ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) <= 4);
// Preload embedded Noto Serif SC weights for opening captions & Canvas2D before first paint
if (typeof document !== "undefined" && document.fonts?.load) {
  void document.fonts.load('400 16px "Noto Serif SC"').catch(() => {});
  void document.fonts.load('700 24px "Noto Serif SC"').catch(() => {});
}
const [
  ,
  mapNodesJson,
] = await Promise.all([
  art.load(),
  loadJSON<MapNodesJson>(ASSETS + "/data/mapnodes.json"),
]);
bgm.pack = prefs.bgmPack;

const ctx: GameContext = {
  scr, sys, ASSETS, state, initWorld: world, _uw2InitWorld: world, campaign: "uw2", prefs,
  art,
  names: NAME_CATALOG,
  bgm,
  sfx: new SfxPort(ASSETS + "/../bgm", { gain: +(new URLSearchParams(location.search).get("sfxvol") ?? 1) }),
  options: { get animate() { return true; } },
  portMove: new URLSearchParams(location.search).get("portmove") !== "0",
};
ctx.mapNodePositions = mapNodesJson.nodes.map(({ x, y }) => ({ x, y }));
ctx.mapNodes = mapNodesJson.nodes;
ctx.palette = new Palette(scr, sys, paletteTables());
ctx.palette.writeDAC();
Object.assign(ctx, await createTextSystem(ctx));
// 现代模式 SFX 仅受顶部 GameRuntime 静音与音量控制，忽略存档内 globals.options & 8

addEventListener("pointerdown", () => { ctx.bgm.resume(); ctx.sfx.resume(); });
addEventListener("touchstart", () => { ctx.bgm.resume(); ctx.sfx.resume(); }, { passive: true });
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    ctx.bgm.resume();
    ctx.sfx.resume();
    recoverSharedStageOnForeground();
    scr.dirty = true;
  }
});
addEventListener("focus", () => {
  ctx.bgm.resume();
  ctx.sfx.resume();
  recoverSharedStageOnForeground();
  scr.dirty = true;
});
addEventListener("keydown", () => { ctx.bgm.resume(); ctx.sfx.resume(); });

// 现代存盘访问桥接 (uw2-save-v4 JSON)
async function ensureSaveStore(): Promise<SaveStore> {
  return (ctx.saveStore ??= await SaveStore.open(world.globals.hero));
}

const runtime = new GameRuntime({ sys, bgm: ctx.bgm, sfx: ctx.sfx });
let shell: Shell | null = null;
const canSaveLiveGame = (): boolean => Boolean(
  shell?.isInGame &&
  document.body?.dataset.uw2TitleActive !== "1" &&
  !ctx.palette?.ending &&
  ctx.clock &&
  ctx.rt &&
  ctx.rt.month < GameConst.TIME_ABORT &&
  ctx.rt.day < GameConst.TIME_ABORT &&
  ctx.rt.time < GameConst.TIME_ABORT &&
  !isCombatInProgress(ctx) &&
  !ctx.scr?._battleHudActive &&
  !ctx.scr?._duelHudActive &&
  ctx.state
);

shell = new Shell({
  runtime,
  expeditionEnabled: Boolean(prefs.expeditionConsole),
  onToggleExpedition: () => toggleExpeditionWindow(ctx),
  onOpenSettings: () => openDomSettings(ctx),
  onReturnToTitle: () => requestReturnToTitle(),
  saveBridge: {
    getSlots: async () => (await ensureSaveStore()).bundle.slots,
    getAutoSave: async () => (await ensureSaveStore()).bundle.autoSave ?? null,
    deleteSlot: async (slotIndex) => (await ensureSaveStore()).deleteSlot(slotIndex),
    restoreAutoSave: async (slot) => (await ensureSaveStore()).restoreAuto(slot),
    exportJson: async (slotIndex) => {
      const f = await ensureSaveStore();
      return f.exportJson({ pretty: true, ...(slotIndex !== undefined ? { slotIndex } : {}) });
    },
    inspectImportBuffer: async (buf) => {
      const f = await ensureSaveStore();
      return f.inspectImportBuffer(buf);
    },
    importSlots: async (items, heroId) => (await ensureSaveStore()).importSlotsDurably(items, heroId),
    importBuffer: async (buf, targetSlot) => {
      const f = await ensureSaveStore();
      return f.importBufferDurably(buf, targetSlot);
    },
    canSaveCurrent: () => canSaveLiveGame(),
    saveCurrentToSlot: async (slotIndex) => {
      if (!canSaveLiveGame()) throw new Error("当前界面暂不支持直接保存");
      const f = await ensureSaveStore();
      if (!canSaveLiveGame()) throw new Error("当前界面暂不支持直接保存");
      const snap = ctx.state.captureNamedState();
      Object.assign(snap.globals, ctx.rt!);
      if (snap.globals.port !== null && snap.globals.lastPort !== null) {
        snap.globals.lastPort = 130; // 读档后的港口刷新标记
      }
      f.saveNamed(slotIndex, snap, ctx.state.extraTradeLogs);
    },
    canLoadCurrent: () => {
      if (ctx.palette?.ending) return false;
      if (document.body?.dataset.uw2TitleActive === "1") return hasActiveDomTitleScreen() && !isDomTitleEntryLocked();
      return canSaveLiveGame() && !ctx.scr?.wideDialog && document.querySelectorAll(".uw2-modal-backdrop").length <= 1;
    },
    loadFromSlot: async (slotIndex) => {
      if (ctx.palette?.ending) return false;
      const f = await ensureSaveStore();
      const hasSlot = slotIndex === "auto" ? Boolean(f.bundle.autoSave) : Boolean(f.bundle.slots[slotIndex]);
      if (!hasSlot) {
        shell?.showToast?.("存档槽位为空");
        return false;
      }
      if (document.body?.dataset.uw2TitleActive === "1") {
        if (isDomTitleEntryLocked()) {
          shell?.showToast?.("正在编译着色器与初始化资源，请稍候…");
          return false;
        }
        ctx._pendingLoadSlot = slotIndex;
        if (wakeDomTitleMenu()) return true;
        delete ctx._pendingLoadSlot;
        return false;
      }
      if (!canSaveLiveGame()) {
        shell?.showToast?.("当前界面暂不支持直接读档");
        return false;
      }
      if (ctx.scr?.wideDialog || document.querySelectorAll(".uw2-modal-backdrop").length > 1) {
        shell?.showToast?.("请先关闭当前对话或建筑界面后再读档");
        return false;
      }
      if (runtime.settings.speed === 0) runtime.togglePause();
      const ok = requestLoadSlot(slotIndex);
      if (!ok) shell?.showToast?.("当前界面暂不支持直接读档");
      return ok;
    },
    getSaveLocation: async () => {
      const nativeDir = await getNativeSaveDir();
      if (nativeDir) return nativeDir;
      return "浏览器本地存储 IndexedDB（建议定期导出备份）";
    },
    ...(getNativePlatform() === "electron" ? { openSaveFolder: () => openNativeSaveDir() } : {}),
    exportSaveFile: (filename, text) => exportViaNativeDialog(filename, text),
    onPreviewSlot: (slot) => {
      if (!slot || document.body?.dataset.uw2TitleActive !== "1") return;
      const portId = slot.summary?.portId;
      if (typeof portId !== "number") return;
      const campaign = slot.summary?.campaign ?? slot.state?.campaign ?? "uw2";
      ctx.ui?.stage?.warmupPortByTarget?.({ portId, campaign });
    },
  },
});
ctx.shell = shell;
const lastAutoSnap = { bytes: null, extraLen: -1, extBytes: null, campaign: "" };
ctx.keepAlive = createTabKeepAlive({
  enabled: prefs.keepTabAlive !== false,
  isInGame: () => Boolean(shell.isInGame) && document.body?.dataset.uw2TitleActive !== "1" && !ctx.palette?.ending,
  canAutoSave: () => Boolean(canSaveLiveGame() && ctx.saveStore),
  performAutoSave: () => saveEmergencyAutoSnapshot(ctx, lastAutoSnap),
  onFrameBoundary: () => sys.resetFrameTime(),
  onHiddenFrame: () => { if (sys.timeScale > 0) sys.advanceFrame(performance.now()); },
});
if (typeof document !== "undefined" && (document as Document & { wasDiscarded?: boolean }).wasDiscarded) {
  void ensureSaveStore()
    .then(store => {
      if (store.bundle.autoSave) shell?.showToast("检测到浏览器曾回收标签页，可在「继续航海进度 → 自动」恢复进度");
    })
    .catch(() => {});
}
const gameUI = new GameUI(shell.overlay, ctx);
gameUI.installControls();
ctx.ui = gameUI;
ctx.storyHost = new StoryHost(ctx, shell.overlay, () => ctx.events?.scene, {
  runDuel: (sc, person, duelVar) => duelFromStory(sc, person, duelVar),
  triggerEnding: (scene, code) => mainEnding(scene, code),
});
ctx.openSaveMenu = () => new Title(ctx).loadMenu();

ctx.launchSeaFortressBattle = runner => launchSeaFortressBattle(runner);

const uw2Save = {
  async list() { const f = await ensureSaveStore(); return f.bundle.slots.map(s => s?.summary ?? null); },
  async exportJson(slotIndex?: number | "auto"): Promise<string> {
    const f = await ensureSaveStore();
    return f.exportJson({ pretty: true, ...(slotIndex !== undefined ? { slotIndex } : {}) });
  },
  async downloadJson(slotIndex?: number | "auto"): Promise<void> {
    const text = await uw2Save.exportJson(slotIndex);
    const filename = slotIndex === "auto"
      ? "uw2-auto-save.json"
      : typeof slotIndex === "number"
        ? `uw2-slot-${slotIndex + 1}.json`
        : "uw2-saves-v4.json";
    const nativeRes = await exportViaNativeDialog(filename, text);
    if (nativeRes !== "unsupported") return;
    const blob = new Blob([text], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  },
  async importFile(targetSlot?: number) {
    const f = await ensureSaveStore();
    return new Promise((resolve, reject) => {
      const inp = document.createElement("input");
      inp.type = "file"; inp.accept = ".json,application/json";
      inp.onchange = async () => {
        try {
          const file = inp.files?.[0];
          if (!file) { resolve(null); return; }
          const buf = await file.arrayBuffer();
          resolve(f.importBufferDurably(buf, targetSlot));
        } catch (e) { reject(e); }
      };
      inp.click();
    });
  },
};
(globalThis as unknown as { UW2Save: typeof uw2Save }).UW2Save = uw2Save;

// 原生 60fps 呈现循环 (同帧先唤醒逻辑步进再呈现画面，消除插值锯齿；主标题全屏 DOM 覆盖期间暂停底层像素重绘以节省 GPU/CPU)
sys._frameDriverActive = true;
function presentFrame(): void {
  if (ctx.keepAlive?.canPresentFrame && document.body.dataset.uw2TitleActive !== "1") scr.present();
  requestAnimationFrame(frame);
}
function frame(ts: number): void {
  if (!ctx.keepAlive?.canPresentFrame) {
    requestAnimationFrame(frame);
    return;
  }
  const now = typeof ts === "number" && Number.isFinite(ts) ? ts : performance.now();
  const woke = sys.advanceFrame(now);
  if (!woke) {
    presentFrame();
    return;
  }
  let hops = 0;
  const settleThenPresent = (): void => {
    if (sys._frameWaiters.length > 0 || ++hops >= 256) {
      presentFrame();
    } else {
      Promise.resolve().then(settleThenPresent);
    }
  };
  Promise.resolve().then(settleThenPresent);
}

(async () => {
  const openingParams = new URLSearchParams(location.search);
  const shouldPlayOpening = !openingParams.has("noopening");
  if (shouldPlayOpening) {
    document.body.dataset.uw2FromOpening = "1";
    // 在开场动画启动的同时后台编译着色器与预热默认管线，避免进入主界面后再卡顿等待
    ctx.ui?.stage?.preloadTitleAssets?.(() => loadPortAssets(ctx));
    requestAnimationFrame(frame);
    await playOpening(ctx);
    ctx.art?.evictPrefix?.("/opening/");
  } else {
    requestAnimationFrame(frame);
  }
  // 标题画面出现后，后台把头像、剧情插图、建筑内景等对话用图一次性载入并解码，避免每次出现新角色都现加载而白一下
  void ctx.art?.preloadUiArt?.().catch(() => {});
  void maybeRunStartupUpdateCheck(ctx.prefs);
  for (;;) {
    const r = await new Title(ctx).run();
    if (r !== 1) break;
    try {
      await new GameClock(ctx).run();
      break;
    } catch (e) {
      if (!(e instanceof MainExit)) throw e;
      const params = e.params;
      if ("campaign" in params || ctx.state.campaign === "gaiden") {
        const gp = "campaign" in params ? params : null;
        await playGaidenEnding(ctx, gp?.code ?? e.code, gp?.hero ?? ctx.state.model.globals.hero);
      } else {
        await playUw2Ending(ctx, e.uw2Ending ?? params);
      }
      // 结局播完后回到主菜单：重置状态、调色盘、时钟倍速与 GPU/图集缓存，避免内存驻留与黑屏
      ctx.storyFallbackArtUrl = null;
      ctx.storyFallbackSpeaker = null;
      getSharedStageRenderer()?.releaseAllTextures?.();
      releaseWorldRendererCaches();
      ctx.art?.retainPortStyle?.(null);
      ctx.art?.evictPrefix?.("/opening/");
      ctx.art?.evictPrefix?.("/ending/");
      ctx.bgm?.fadeOut?.();
      ctx.sfx?.off?.();
      ctx.palette!.setTarget(ctx.palette!.table("default"));
      ctx.palette!.ending = 0;
      ctx.palette!.fadeState = 0;
      if (ctx.campaign === "gaiden") {
        await activateCampaign(ctx, "uw2");
      } else {
        ctx.state.restoreCurrentState(ctx.initWorld);
      }
      ctx.duelHealthBalance = undefined;
      runtime.setSpeed(1);
    }
  }
})();
