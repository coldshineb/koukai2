// main.ts — 游戏主入口：初始化核心模块、现代 HUD 与场景调度循环
import { Screen } from "./core/screen.ts";
import { Font } from "./core/font.ts";
import { Sys } from "./core/sys.ts";
import { bindInput } from "./core/input.ts";
import { BGM } from "./core/audio.ts";
import { loadPrefs } from "./core/prefs.ts";
import { initUiScaleSync } from "./core/ui_scale.ts";
import { SfxPort } from "./core/sfx.ts";
import { loadJSON } from "./core/assets.ts";
import { Palette, paletteTables } from "./core/palette.ts";
import type { GameContext } from "./core/context.ts";
import { decodeMapNodesJson, type MapNodesJson } from "./decoders/bin_json.ts";
import { createUI } from "./ui/dos/index.ts";
import { GameState } from "./game/state.ts";
import { TextCodec, encodeState, type CharmapJson, type SchemaJson } from "./game/data.ts";
import { SaveFile } from "./save/savefile.ts";
import { isLegacyGaidenDat } from "./save/legacy_import.ts";
import {
  getNativePlatform,
  getNativeSaveDir,
  openNativeSaveDir,
  exportViaNativeDialog,
} from "./save/storage_bridge.ts";
import { Title } from "./game/title.ts";
import type { NewGameData } from "./game/newgame.ts";
import { initSafeAreaSync, onSafeInsetsChange } from "./ui/modal_base.ts";
import { initEditContextMenu } from "./ui/edit_context_menu.ts";
import { GameClock } from "./game/clock.ts";
import { isCombatInProgress } from "./game/combat_lifecycle.ts";
import { playHdOpening } from "./ui/modern/hd_opening_player.ts";
import { playHdGaidenEnding, playHdUw2Ending, type Uw2EndingInputParams } from "./ui/modern/hd_ending_player.ts";
import { MainExit, mainEnding } from "./game/endgame.ts";
import { duelFromScenario } from "./scenes/duel.ts";
import { loadPortAssets } from "./scenes/port.ts";
import { launchSeaFortressBattle } from "./scenes/battle.ts";
import { activateCampaign } from "./model/campaign.ts";
import { GameRuntime } from "./core/runtime.ts";
import { ModernShell } from "./ui/shell.ts";
import { openDomSettings } from "./scenes/commands.ts";
import { requestLoadSlot, requestReturnToTitle } from "./ui/world_hud.ts";
import { hasActiveDomTitleScreen, isDomTitleEntryLocked, wakeDomTitleMenu } from "./ui/title_screen.ts";
import { toggleExpeditionWindow } from "./ui/expedition_modal.ts";
import { ModernGameUI } from "./core/presenter.ts";
import { ModernScenarioHost } from "./core/scenario_host.ts";
import { ArtRegistry } from "./core/art_registry.ts";
import { getSharedHd2dRenderer, recoverSharedHd2dOnForeground } from "./renderer/hd2d_gl.ts";
import { releaseWorldRendererCaches } from "./renderer/world.ts";
import { ensureCn2t } from "./ui/t2s.ts";
import { maybeRunStartupUpdateCheck } from "./core/updater.ts";
import { buildAutoSaveSnapshot, createTabKeepAlive, saveEmergencyAutoSnapshot } from "./core/keep_alive.ts";
import { DS } from "./model/schema_views.ts";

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

// 加载结构化游戏数据 (world.json -> GameState); world/charmap 用完即从 assets 缓存释放
const [schema, charmap, world] = await Promise.all([
  loadJSON<SchemaJson>(`${ASSETS}/data/schema.json`, { cache: false }),
  loadJSON<CharmapJson>(`${ASSETS}/data/../font/charmap.json`, { cache: false }),
  loadJSON<Parameters<typeof encodeState>[0]>(`${ASSETS}/data/world.json`, { cache: false }),
]);
const codec = new TextCodec(charmap);
const initState = encodeState(world, schema, codec);
const state = new GameState(initState, schema);

const prefs = loadPrefs();
state._prefs = prefs;
initUiScaleSync(() => state._prefs || prefs);
initEditContextMenu();
syncStageSize();

const bgm = new BGM(ASSETS);
const art = new ArtRegistry(ASSETS);
// Preload embedded Noto Serif SC weights for opening captions & Canvas2D before first paint
if (typeof document !== "undefined" && document.fonts?.load) {
  void document.fonts.load('400 16px "Noto Serif SC"').catch(() => {});
  void document.fonts.load('700 24px "Noto Serif SC"').catch(() => {});
}
const font = new Font().loadCharmap(charmap);
const [
  ,
  ,
  names,
  palettesJson,
  newgameData,
  mapNodesJson,
] = await Promise.all([
  bgm.init(),
  art.load(),
  loadJSON<unknown>(ASSETS + "/data/names.json"),
  loadJSON<{ palettes: Parameters<typeof paletteTables>[0]["palettes"] }>(ASSETS + "/data/palettes.json"),
  loadJSON<NewGameData>(ASSETS + "/data/newgame.json"),
  loadJSON<MapNodesJson>(ASSETS + "/data/mapnodes.json"),
]);
bgm.pack = prefs.bgmPack;

const ctx: GameContext = {
  scr, sys, ASSETS, state, initState, _uw2InitState: initState, campaign: "uw2", schema, codec, prefs,
  art,
  names,
  font,
  bgm,
  sfx: new SfxPort(ASSETS + "/../bgm", { gain: +(new URLSearchParams(location.search).get("sfxvol") ?? 1) }),
  options: { get animate() { return true; } },
  portMove: new URLSearchParams(location.search).get("portmove") !== "0",
};
ctx.palettes = palettesJson.palettes;
ctx.newgameData = newgameData;
ctx.mapNodes = decodeMapNodesJson(mapNodesJson);
ctx.palette = new Palette(scr, sys, paletteTables({ palettes: palettesJson.palettes }));
ctx.palette.writeDAC();
Object.assign(ctx, await createUI(ctx));
// 现代模式 SFX 仅受顶部 GameRuntime 静音与音量控制，忽略存档内 globals.options & 8

addEventListener("pointerdown", () => { ctx.bgm.resume(); ctx.sfx.resume(); });
addEventListener("touchstart", () => { ctx.bgm.resume(); ctx.sfx.resume(); }, { passive: true });
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    ctx.bgm.resume();
    ctx.sfx.resume();
    recoverSharedHd2dOnForeground();
    scr.dirty = true;
  }
});
addEventListener("focus", () => {
  ctx.bgm.resume();
  ctx.sfx.resume();
  recoverSharedHd2dOnForeground();
  scr.dirty = true;
});
addEventListener("keydown", () => { ctx.bgm.resume(); ctx.sfx.resume(); });

// 现代存盘访问桥接 (uw2-save-v2 JSON + 只读导入原版 KOUKAI2.DAT)
async function ensureSaveFile(): Promise<SaveFile> {
  return (ctx.saveFile ??= await SaveFile.open(ASSETS, initState, schema, codec));
}

const runtime = new GameRuntime({ sys, bgm: ctx.bgm, sfx: ctx.sfx });
let shell: ModernShell | null = null;
const canSaveLiveGame = (): boolean => Boolean(
  shell?.isInGame &&
  document.body?.dataset.uw2TitleActive !== "1" &&
  !ctx.halted &&
  !ctx.palette?.ending &&
  ctx.clock &&
  ctx.rt &&
  ctx.rt.month < 0xf0 &&
  ctx.rt.day < 0xf0 &&
  ctx.rt.time < 0xf0 &&
  !isCombatInProgress(ctx) &&
  !ctx.scr?._battleHudActive &&
  !ctx.scr?._duelHudActive &&
  ctx.state
);

shell = new ModernShell({
  runtime,
  expeditionEnabled: Boolean(prefs.expeditionConsole),
  onToggleExpedition: () => toggleExpeditionWindow(ctx),
  onOpenSettings: () => openDomSettings(ctx),
  onReturnToTitle: () => requestReturnToTitle(),
  saveBridge: {
    getSlots: async () => (await ensureSaveFile()).store?.bundle.slots ?? [],
    getAutoSave: async () => (await ensureSaveFile()).store?.bundle.autoSave ?? null,
    deleteSlot: async (slotIndex) => (await ensureSaveFile()).deleteSlot(slotIndex),
    restoreAutoSave: async (slot) => (await ensureSaveFile()).restoreAuto(slot),
    exportJson: async (slotIndex, stripCompat = true) => {
      const f = await ensureSaveFile();
      return f.exportJson({ pretty: true, stripCompat, ...(slotIndex !== undefined ? { slotIndex } : {}) });
    },
    inspectImportBuffer: async (buf) => {
      const f = await ensureSaveFile();
      if (isLegacyGaidenDat(buf)) await Promise.all([f.ensureGaidenImportContext(ctx.gaidenAssets), ensureCn2t()]);
      return f.inspectImportBuffer(buf);
    },
    importSlots: async (items, heroId) => (await ensureSaveFile()).importSlotsDurably(items, heroId),
    importBuffer: async (buf, targetSlot) => {
      const f = await ensureSaveFile();
      if (isLegacyGaidenDat(buf)) await Promise.all([f.ensureGaidenImportContext(ctx.gaidenAssets), ensureCn2t()]);
      return f.importBufferDurably(buf, targetSlot);
    },
    canSaveCurrent: () => canSaveLiveGame(),
    saveCurrentToSlot: async (slotIndex) => {
      if (!canSaveLiveGame()) throw new Error("当前界面暂不支持直接保存");
      const f = await ensureSaveFile();
      if (!canSaveLiveGame()) throw new Error("当前界面暂不支持直接保存");
      const snap = buildAutoSaveSnapshot(ctx.state.exportSaveBytes(), ctx.rt!);
      if (snap[DS.PORT - DS.STATE_BASE] !== 0xff && snap[DS.LAST_PORT - DS.STATE_BASE] !== 0xff) {
        snap[DS.LAST_PORT - DS.STATE_BASE] = 0x82;
      }
      f.writeSlot(slotIndex, undefined, snap, ctx.state.extraTradeLogs, {
        campaign: ctx.state.campaign,
        extBytes: ctx.state.exportExtBytes?.(),
      });
    },
    canLoadCurrent: () => {
      if (ctx.halted || ctx.palette?.ending) return false;
      if (document.body?.dataset.uw2TitleActive === "1") return hasActiveDomTitleScreen() && !isDomTitleEntryLocked();
      return canSaveLiveGame() && !ctx.scr?.wideDialog && document.querySelectorAll(".uw2-modal-backdrop").length <= 1;
    },
    loadFromSlot: async (slotIndex) => {
      if (ctx.halted || ctx.palette?.ending) return false;
      const f = await ensureSaveFile();
      const hasSlot = slotIndex === "auto" ? Boolean(f.store?.bundle.autoSave) : Boolean(f.store?.bundle.slots[slotIndex]);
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
ctx.runtime = runtime;
ctx.shell = shell;
const lastAutoSnap = { bytes: null, extraLen: -1, extBytes: null, campaign: "" };
ctx.keepAlive = createTabKeepAlive({
  enabled: prefs.keepTabAlive !== false,
  isInGame: () => Boolean(shell.isInGame) && document.body?.dataset.uw2TitleActive !== "1" && !ctx.halted && !ctx.palette?.ending,
  canAutoSave: () => Boolean(canSaveLiveGame() && ctx.saveFile?.store),
  performAutoSave: () => saveEmergencyAutoSnapshot(ctx, lastAutoSnap),
  onFrameBoundary: () => sys.resetFrameTime(),
  onHiddenFrame: () => { if (!ctx.halted && sys.timeScale > 0) sys.advanceFrame(performance.now()); },
});
if (typeof document !== "undefined" && (document as Document & { wasDiscarded?: boolean }).wasDiscarded) {
  void ensureSaveFile()
    .then(f => {
      if (f.store?.bundle.autoSave) shell?.showToast("检测到浏览器曾回收标签页，可在「继续航海进度 → 自动」恢复进度");
    })
    .catch(() => {});
}
const modernUI = new ModernGameUI(shell.overlay, ctx);
modernUI.installControls();
ctx.ui = modernUI;
ctx.modernUI = modernUI;
ctx.scenarioHost = new ModernScenarioHost(ctx, shell.overlay, () => ctx.events?.scene, {
  runDuel: (sc, person, duelVar) => duelFromScenario(sc, person, duelVar),
  triggerEnding: (scene, code) => mainEnding(scene, code),
});
ctx.launchSeaFortressBattle = runner => launchSeaFortressBattle(runner);

const uw2Save = {
  async list() { const f = await ensureSaveFile(); return f.store?.bundle.slots.map(s => s?.summary ?? null) ?? []; },
  async exportJson(slotIndex?: number | "auto", stripCompat = true): Promise<string> {
    const f = await ensureSaveFile();
    return f.exportJson({ pretty: true, stripCompat, ...(slotIndex !== undefined ? { slotIndex } : {}) });
  },
  async downloadJson(slotIndex?: number | "auto", stripCompat = true): Promise<void> {
    const text = await uw2Save.exportJson(slotIndex, stripCompat);
    const filename = slotIndex === "auto"
      ? "uw2-auto-save.json"
      : typeof slotIndex === "number"
        ? `uw2-slot-${slotIndex + 1}.json`
        : "uw2-saves-v2.json";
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
    const f = await ensureSaveFile();
    return new Promise((resolve, reject) => {
      const inp = document.createElement("input");
      inp.type = "file"; inp.accept = ".json,.dat,.DAT";
      inp.onchange = async () => {
        try {
          const file = inp.files?.[0];
          if (!file) { resolve(null); return; }
          const buf = await file.arrayBuffer();
          if (isLegacyGaidenDat(buf)) await Promise.all([f.ensureGaidenImportContext(ctx.gaidenAssets), ensureCn2t()]);
          resolve(f.importBufferDurably(buf, targetSlot));
        } catch (e) { reject(e); }
      };
      inp.click();
    });
  },
};
(globalThis as unknown as { UW2Save: typeof uw2Save }).UW2Save = uw2Save;

// 原生 60fps 呈现循环 (同帧先唤醒逻辑步进再呈现画面，消除插值锯齿；主标题全屏 DOM 覆盖期间暂停底层像素重绘以节省 GPU/CPU)
scr.cursor = null;
sys._frameDriverActive = true;
function presentFrame(): void {
  if (ctx.keepAlive?.canPresentFrame && document.body.dataset.uw2TitleActive !== "1") scr.present();
  if (!ctx.halted) requestAnimationFrame(frame);
}
function frame(ts: number): void {
  if (!ctx.keepAlive?.canPresentFrame) {
    if (!ctx.halted) requestAnimationFrame(frame);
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
  const playOpening = !openingParams.has("noopening");
  if (playOpening) {
    if (ctx.codec) document.body.dataset.uw2FromOpening = "1";
    // 在开场动画启动的同时后台编译 HD-2D 着色器与预热默认管线，避免进入主界面后再卡顿等待
    ctx.ui?.stage?.preloadTitleAssets?.(() => loadPortAssets(ctx));
    requestAnimationFrame(frame);
    await playHdOpening(ctx);
    ctx.art?.evictPrefix?.("/opening/");
    if (ctx.halted) return;
  } else {
    requestAnimationFrame(frame);
  }
  if (!ctx.codec) await ctx.bgm.stopped();
  void maybeRunStartupUpdateCheck(ctx.prefs);
  while (!ctx.halted) {
    const r = await new Title(ctx).run();
    if (ctx.halted || r !== 1) break;
    try {
      await new GameClock(ctx).run();
      break;
    } catch (e) {
      if (!(e instanceof MainExit)) throw e;
      ctx.bgm.optionOff = null;
      if ("campaign" in e.params && e.params.campaign === "gaiden" || ctx.state.campaign === "gaiden") {
        const gp = "campaign" in e.params && e.params.campaign === "gaiden" ? e.params : null;
        await playHdGaidenEnding(ctx, gp?.code ?? e.code, gp?.hero ?? ctx.state.model.globals.hero);
      } else {
        await playHdUw2Ending(ctx, e.params as Uw2EndingInputParams);
      }
      // 结局播完后回到主菜单：重置状态、调色盘、时钟倍速与 GPU/图集缓存，避免内存驻留与黑屏
      ctx.scenarioFallbackArtUrl = null;
      ctx.scenarioFallbackSpeaker = null;
      getSharedHd2dRenderer()?.releaseAllTextures?.();
      releaseWorldRendererCaches();
      ctx.art?.retainPortHdStyle?.(null);
      ctx.art?.evictPrefix?.("/opening/");
      ctx.art?.evictPrefix?.("/ending/");
      ctx.bgm?.fadeOut?.();
      ctx.sfx?.off?.();
      ctx.palette!.setTarget(ctx.palette!.table("default"));
      ctx.palette!.ending = 0;
      ctx.palette!.invert = 0;
      ctx.palette!.fadeState = 0;
      if (ctx.campaign === "gaiden") {
        await activateCampaign(ctx, "uw2");
      } else {
        ctx.state.resetFromSnapshot(ctx.initState);
      }
      ctx.nodesRT = null;
      ctx.battleDS = null;
      ctx.duelDSInit = 0;
      ctx.buf0c8e = null;
      ctx.sys.mouse.visible = 0;
      runtime.setSpeed(1);
    }
  }
})();
