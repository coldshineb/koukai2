// ui/presenter/stage.ts — 舞台接口：场景切换、HUD、渲染器与预热
import type { IGameUIStage, StageSnapshot } from "../../ports/protocol.ts";
import { GameConst } from "../../model/flags.ts";
import { personPortrait, WorldConst } from "../../model/world_helpers.ts";
import type { PortScene } from "../../scenes/port.ts";
import type { SeaScene } from "../../scenes/sea.ts";
import type { NavalBattle } from "../../scenes/battle.ts";
import type { Duel } from "../../scenes/duel.ts";
import { Screen } from "../../renderer/screen.ts";
import { VIEW_H, VIEW_W } from "../../platform/view.ts";
import { getBuildingArtUrl, getPersonPortraitSrc } from "../modal_base.ts";
import { resolvePersonSpeakerName } from "../../game/speaker_names.ts";
import { releaseWorldRendererCaches, renderWidePort, renderWideSea } from "../../renderer/world.ts";
import { getSharedStageRenderer } from "../../renderer/stage_gl.ts";
import { hideDomWorldHud } from "../world_hud.ts";
import { fadeOutDomTitleScreen, hasActiveDomTitleScreen, setDomTitleEntryLocked, setDomTitleWarmupStatus } from "../title_screen.ts";
import { BATTLE_VIEWPORT, hideDomBattleHud, renderWideBattle } from "../battle_hud.ts";
import { hideDomDuelHud, renderWideDuel, selectGaidenDuelFighter, syncDomDuelHud } from "../duel_hud.ts";
import type { GameUI } from "../presenter.ts";
import type { UiStageSnapshot } from "./shared.ts";
import { cleanText } from "../../text/text_util.ts";

export function createStageApi(ui: GameUI): IGameUIStage {
  return {
      syncBattleAfterSubscene: (redraw: () => void) => {
        if (ui.c.scr?._battleHudActive) redraw();
      },
      clearStage: () => {
        const scr = ui.c.scr;
        if (!scr) return;
        scr.wideRenderer = null;
        scr.wideDialog = null;
        if (scr.wideOverlays) scr.wideOverlays.length = 0;
        scr._battleHudActive = false;
        scr._duelHudActive = false;
        scr._battleMsg = null;
        if (ui.c.sys) ui.c.sys._battleViewport = null;
        scr.dirty = true;
      },
      showExitLogo: () => {
        if (typeof document === "undefined" || !document.body) return () => {};
        const el = document.createElement("div");
        el.className = "uw2-exit-logo";
        el.style.cssText = "position:fixed;inset:0;z-index:90;display:flex;align-items:center;justify-content:center;background:#000;";
        const img = document.createElement("img");
        img.src = `${String(ui.c.ASSETS || "./assets").replace(/\/+$/, "")}/art/opening/s00_koei.svg`;
        img.alt = "KOEI";
        img.style.cssText = "width:min(33vw,416px);height:auto;";
        el.appendChild(img);
        document.body.appendChild(el);
        return () => el.remove();
      },
      enterTitle: () => {
        if (!ui._titleWarmupActive) ui._titleWarmupScheduled = false;
        ui.c.shell?.syncInGame?.(false);
        const scr = ui.c.scr;
        if (!scr) return;
        scr.wideRenderer = null;
        scr.wideDialog = null;
        scr.clear();
        scr.dirty = true;
      },
      enterPort: (portScene: PortScene) => {
        const scr = ui.c.scr;
        if (!scr) return;
        scr.wideRenderer = (ctx2d: CanvasRenderingContext2D, s: Screen) => renderWidePort(ctx2d, s, portScene);
        scr.dirty = true;
      },
      enterSea: (seaScene: SeaScene) => {
        ui._warmupGen++;
        const scr = ui.c.scr;
        if (!scr) return;
        scr.wideRenderer = (ctx2d: CanvasRenderingContext2D, s: Screen) => renderWideSea(ctx2d, s, seaScene);
        scr.dirty = true;
      },
      enterDuel: (duelScene: Duel) => {
        const scr = ui.c.scr;
        if (!scr) return;
        scr._duelHudActive = true;
        scr.wideRenderer = (ctx2d: CanvasRenderingContext2D, s: Screen) => renderWideDuel(ctx2d, s, duelScene);
        scr.dirty = true;
      },
      pushStage: (): StageSnapshot => {
        const scr = ui.c.scr;
        return {
          wideRenderer: scr?.wideRenderer ?? null,
          battleHudActive: Boolean(scr?._battleHudActive),
          duelHudActive: Boolean(scr?._duelHudActive),
          battleViewport: ui.c.sys?._battleViewport ?? null,
        };
      },
      popStage: (snap: StageSnapshot) => {
        const scr = ui.c.scr;
        const s = snap as UiStageSnapshot | null;
        if (!scr || !s) return;
        scr.wideRenderer = s.wideRenderer ?? null;
        scr._battleHudActive = Boolean(s.battleHudActive);
        scr._duelHudActive = Boolean(s.duelHudActive);
        if (ui.c.sys) ui.c.sys._battleViewport = s.battleViewport ?? null;
        scr.dirty = true;
      },
      syncDuelHud: (duelScene: Duel) => {
        syncDomDuelHud(duelScene);
      },
      hideAllHuds: () => {
        hideDomWorldHud();
        hideDomBattleHud();
        hideDomDuelHud();
      },
      clearOverlays: () => {
        if (ui.c.scr?.wideOverlays) ui.c.scr.wideOverlays.length = 0;
      },
      hideDuelHud: () => {
        hideDomDuelHud();
      },
      enterPortInterior: async (portScene: PortScene) => {
        const scr = ui.c.scr;
        if (!scr) return;
        scr.wideRenderer = (ctx2d: CanvasRenderingContext2D, s: Screen) => renderWidePort(ctx2d, s, portScene);
        scr.dirty = true;
      },
      restoreOrEnterSea: (prevStage: StageSnapshot, seaScene: PortScene | SeaScene | null | undefined) => {
        const prev = prevStage as UiStageSnapshot | null;
        if (prev?.wideRenderer) {
          ui.stage.popStage(prevStage);
        } else if (seaScene) {
          if ("wm" in seaScene) ui.stage.enterSea(seaScene);
          else ui.stage.enterPort(seaScene);
        } else if (ui.c.scr) {
          ui.c.scr.wideRenderer = null;
          ui.c.scr.dirty = true;
        }
      },
      resolvePortDirection: async ({ key }) => {
        if (!key || key === 0xff) return 0xff;
        switch (key) {
          case 0x1e: case 0x38: case 0x77: case 0x57: return 1;
          case 0x1c: case 0x36: case 0x64: case 0x44: return 2;
          case 0x1f: case 0x32: case 0x73: case 0x53: return 3;
          case 0x1d: case 0x34: case 0x61: case 0x41: return 4;
          default: return 0xff;
        }
      },
      stepPortWalk: async ({ key, sys, resolveButton }) => {
        const dirKeys = [0x1e, 0x38, 0x77, 0x57, 0x1c, 0x36, 0x64, 0x44, 0x1f, 0x32, 0x73, 0x53, 0x1d, 0x34, 0x61, 0x41];
        const heldKey = sys.heldDirKey?.() ?? 0;
        const effKey = (key && key !== 0xff && !dirKeys.includes(key)) ? key : (heldKey || key);
        const b = await resolveButton(effKey);
        return { effKey, di: b >= 1 && b <= 4 ? b : 0, shouldWakeIdle: () => Boolean(sys.heldDirKey?.()) };
      },
      translateSeaInput: ({ key, sys, steerFromViewPos }) => {
        if (key === 0xff && sys.mouse?.vx !== undefined && sys.mouse?.vy !== undefined) {
          sys.mouse.lastClick = null;
          return steerFromViewPos(sys.mouse.vx, sys.mouse.vy);
        }
        if (!key && sys.mouse?.lastClick) {
          const lc = sys.mouse.lastClick;
          sys.mouse.lastClick = null;
          if (performance.now() - lc.t < 600) return steerFromViewPos(lc.vx, lc.vy);
        }
        return key;
      },
      initTitlePalette: async () => {
        if (!ui.c.palette) return;
        ui.c.palette.cur.set(ui.c.palette.target);
        ui.c.palette.writeDAC();
      },
      fadeTitleIn: async () => {
        if (!ui.c.palette) return;
        ui.c.palette.cur.set(ui.c.palette.target);
        ui.c.palette.writeDAC();
      },
      preloadTitleAssets: loadPortAssets => {
        if (!ui.c.art) {
          ui.unlockTitleEntry();
          return;
        }
        if (ui._titleWarmupActive) {
          if (!ui._initialWarmupDone) setDomTitleEntryLocked(true);
          return;
        }
        if (ui._titleWarmupScheduled && ui._initialWarmupDone && getSharedStageRenderer()?.isPipelineWarmed?.()) {
          ui.unlockTitleEntry();
          return;
        }
        if (!ui._initialWarmupDone) {
          setDomTitleEntryLocked(true);
          setTimeout(() => {
            if (!ui._initialWarmupDone) ui.unlockTitleEntry();
          }, 8000);
        }
        for (let i = 0; i < 6; i++) {
          const u = ui.c.art.portraitUrl?.(i);
          if (u) ui.c.art.loadImage?.(u).catch(() => {});
        }
        let portAssetsReady = Boolean(ui.c.portAssets);
        let glWarmupDone = false;
        let defaultWarmupStarted = false;
        const canReportTitle = () =>
          !ui.c.halted && !ui.c.scr?.wideRenderer && ui._warmupGen === 0;

        const maybeStartDefaultPortWarmup = () => {
          if (defaultWarmupStarted || !glWarmupDone || !portAssetsReady) return;
          defaultWarmupStarted = true;
          if (!canReportTitle()) {
            ui._titleWarmupActive = false;
            ui.unlockTitleEntry();
            return;
          }
          void ui.runPortTextureWarmup(ui.resolveDefaultTitleTarget(), {
            progressStart: 0.3,
            progressEnd: 0.92,
            finalizePipeline: true,
            silentIfReady: true,
          }).finally(() => {
            ui._titleWarmupActive = false;
            ui.unlockTitleEntry();
          });
        };

        if (!ui.c.portAssets && !ui.c.portAssetsPromise) {
          ui.c.portAssetsPromise = loadPortAssets()
            .then(pa => {
              ui.c.portAssets = pa;
              portAssetsReady = true;
              maybeStartDefaultPortWarmup();
              return pa;
            })
            .catch(() => {
              portAssetsReady = true;
              maybeStartDefaultPortWarmup();
              return null;
            });
        } else if (ui.c.portAssetsPromise && !portAssetsReady) {
          void ui.c.portAssetsPromise.then(() => {
            portAssetsReady = true;
            maybeStartDefaultPortWarmup();
          });
        }

        if (ui._titleWarmupScheduled) return;
        ui._titleWarmupScheduled = true;
        ui._titleWarmupActive = true;
        if (!portAssetsReady && canReportTitle()) {
          setDomTitleWarmupStatus({ active: true, progress: 0.06, label: "正在准备航海基础数据..." });
        }

        setTimeout(() => {
          if (ui.c.halted || ui.c.scr?.wideRenderer) {
            ui._titleWarmupActive = false;
            ui.unlockTitleEntry();
            return;
          }
          const gl = getSharedStageRenderer();
          if (!gl?.isReady?.()) {
            glWarmupDone = true;
            maybeStartDefaultPortWarmup();
            return;
          }
          if (canReportTitle()) {
            const cp0 = gl.getCompileProgress();
            setDomTitleWarmupStatus({
              active: true,
              progress: portAssetsReady ? 0.12 : 0.08,
              label: `正在编译着色器 (${cp0.done}/${cp0.total})`,
            });
          }
          let tries = 0;
          const stepWarmup = () => {
            if (ui.c.halted || ui.c.scr?.wideRenderer || !gl.isReady()) {
              ui._titleWarmupActive = false;
              ui.unlockTitleEntry();
              return;
            }
            const cp = gl.getCompileProgress();
            const doneNow = gl.pollWarmup(VIEW_W, VIEW_H) || ++tries >= 30;
            if (doneNow) {
              glWarmupDone = true;
              maybeStartDefaultPortWarmup();
              return;
            }
            if (canReportTitle()) {
              const frac = cp.total > 0 ? cp.done / cp.total : 1;
              const pct = Math.min(0.28, 0.08 + frac * 0.2);
              setDomTitleWarmupStatus({
                active: true,
                progress: pct,
                label: `正在编译着色器 (${cp.done}/${cp.total})`,
              });
            }
            setTimeout(stepWarmup, 120);
          };
          setTimeout(stepWarmup, 120);
        }, 60);
      },
      warmupPortByTarget: target => {
        void ui.runPortTextureWarmup(target, {
          progressStart: 0.05,
          progressEnd: 0.94,
          finalizePipeline: true,
          silentIfReady: true,
        });
      },
      preloadPortAssets: async (portScene: PortScene, opts?: { background?: boolean }) => {
        ui._warmupGen++;
        const background = Boolean(opts?.background);
        if (!ui.c.art) return;
        const art = ui.c.art;
        const stIdx = portScene?.portLayout?.style;
        const gl = getSharedStageRenderer();
        gl?.releaseSeaTextures?.();
        art.retainPortStyle?.(typeof stIdx === "number" ? stIdx : null);
        const entries: Array<{ key: string; url: string | null | undefined }> = [
          { key: "chAlb", url: art.sheetUrl?.("chars") },
          { key: "chNrm", url: art.sheetNormalUrl?.("chars") },
          { key: "ground_alb", url: art.groundAtlasUrl?.() },
          { key: "ground_nrm", url: art.groundNormalUrl?.() },
          { key: "door_arrow_alb", url: art.doorArrowsUrl?.() },
          { key: "door_arrow_nrm", url: art.doorArrowsNormalUrl?.() },
          ...(background
            ? []
            : [
                { key: "port_props_alb", url: art.portPropsUrl?.() },
                { key: "port_props_nrm", url: art.portPropsNormalUrl?.() },
                { key: "port_ships_alb", url: art.sheetUrl?.("sea_ships") },
                { key: "port_ships_nrm", url: art.sheetNormalUrl?.("sea_ships") },
              ]),
          ...(typeof stIdx === "number"
            ? [
                { key: "bld_alb", url: art.buildingAtlasUrl?.(stIdx) },
                { key: "bld_nrm", url: art.buildingAtlasNormalUrl?.(stIdx) },
                { key: "bld_mat", url: art.buildingAtlasMatUrl?.(stIdx) },
              ]
            : []),
        ];
        const missing = entries.filter(
          (e): e is { key: string; url: string } => Boolean(e.url && !gl?.hasImageTex?.(e.key, e.url)),
        );
        if (missing.length > 0) {
          const glLive = gl?.isReady?.() ? gl : null;
          const showPortProgress = !background && hasActiveDomTitleScreen();
          const total = missing.length;
          let loaded = 0;
          if (showPortProgress) {
            setDomTitleWarmupStatus({
              active: true,
              progress: 0.08,
              label: `正在载入港口高清材质 (0/${total})`,
            });
          }
          const runPreload = async () => {
            if (glLive && typeof art.loadGlBitmap === "function") {
              await Promise.all(
                missing.map(async e => {
                  const bm = await art.loadGlBitmap(e.url);
                  if (bm && glLive.isReady() && glLive.warmUpImageTex(e.key, bm, true, e.url)) {
                    art.evictGlBitmap?.(e.url, bm);
                  }
                  if (showPortProgress) {
                    loaded++;
                    setDomTitleWarmupStatus({
                      active: true,
                      progress: loaded / total,
                      label: `正在载入港口高清材质 (${loaded}/${total})`,
                    });
                  }
                }),
              );
            } else {
              await Promise.all(
                missing.map(async e => {
                  await art.loadImage?.(e.url);
                  if (showPortProgress) {
                    loaded++;
                    setDomTitleWarmupStatus({
                      active: true,
                      progress: loaded / total,
                      label: `正在载入港口高清材质 (${loaded}/${total})`,
                    });
                  }
                }),
              );
            }
            if (showPortProgress) {
              setDomTitleWarmupStatus({
                active: true,
                done: true,
                progress: 1,
                label: "港口材质载入完成",
              });
            }
          };
          if (background) {
            void runPreload()
              .then(() => {
                if (ui.c?.scr) ui.c.scr.dirty = true;
              })
              .catch(() => {});
          } else {
            await Promise.race([
              runPreload().catch(() => {}),
              new Promise<void>(r => setTimeout(r, 2500)),
            ]);
          }
        }
        if (!background && portScene?.entrances) {
          const seen = new Set<string>();
          const bannerUrls: string[] = [];
          for (let k = 0; k < 12; k++) {
            const dx = portScene.entrance(k)[0];
            const dy = portScene.entrance(k)[1];
            if (!(dx < 0x5f && dy < 0x5f && (dx || dy))) continue;
            const u = getBuildingArtUrl(ui.c, k, portScene);
            if (u && !seen.has(u)) {
              seen.add(u);
              bannerUrls.push(u);
            }
          }
          if (bannerUrls.length > 0) {
            setTimeout(() => {
              if (!ui.c.halted && portScene?.port !== GameConst.EMPTY_SLOT) {
                void art.preloadUrls(bannerUrls).catch(() => {});
              }
            }, 500);
          }
        }
      },
      releasePortStageCaches: () => {
        getSharedStageRenderer()?.releasePortTextures?.();
        releaseWorldRendererCaches();
        ui.c.art?.retainPortStyle?.(null);
      },
      preloadBattleAssets: async () => {
        if (!ui.c.art) return;
        const art = ui.c.art;
        const textureUrls = [
          ...["battle_ships", "naval_battle", "battle_fx_lg", "battle_fx_sm", "battle_ball", "board_fx"].map(s =>
            art.sheetUrl?.(s),
          ),
          art.battleTerrainPropsUrl?.(),
        ];
        const urls = textureUrls.filter(Boolean) as string[];
        await Promise.race([
          art.preloadUrls(urls).catch(() => {}),
          new Promise<void>(r => setTimeout(r, 2000)),
        ]);
      },
      preloadDuelAssets: async ({ bgMode, hero, oppPortrait, isGaiden }) => {
        if (!ui.c.art) return;
        const art = ui.c.art;
        const dm = art.manifest?.duel;
        const bgEntry = bgMode === "port" ? art.graphEntry?.("GRAPH.DAT", 0x18) : null;
        const bgUrl =
          bgMode === "cliff"
            ? art.backgroundUrl?.("ending_cliff")
            : bgMode === "port"
              ? bgEntry
                ? `${art.baseUrl}/${bgEntry.path}`
                : null
              : art.backgroundUrl?.("duel_bg");
        const fHero = selectGaidenDuelFighter(0, hero, 0, isGaiden);
        const fOpp = selectGaidenDuelFighter(1, hero, oppPortrait, isGaiden);
        const fighterUrl = (key: string) =>
          art.duelFighter?.(key)?.url ?? (dm?.fighters?.[key] ? `${art.baseUrl}/${dm.fighters[key].path}` : null);
        const urls = [
          bgUrl,
          fighterUrl(fHero),
          fighterUrl(fOpp),
        ].filter(Boolean) as string[];
        if (urls.length) await art.preloadUrls(urls).catch(() => {});
      },
      prepareBattleStage: () => {
        if (ui.c.scr) {
          ui.c.scr._battleHudActive = true;
        }
      },
      activateBattleStage: (battleScene: NavalBattle) => {
        const { scr, sys, textOut } = ui.c;
        if (!scr) return;
        scr.wideRenderer = (ctx2d: CanvasRenderingContext2D, s: Screen) => renderWideBattle(ctx2d, s, battleScene);
        scr._battleMsg = () => battleScene._wideMsg || "";
        if (sys) sys._battleViewport = BATTLE_VIEWPORT;
        battleScene._msgRaw = "";
        battleScene._wideMsg = "";
        if (textOut) {
          // 海战讯息栏：消息区打开期间（battleScene.msgBarOn，原版写在 0x36..0x4b、y ≥ 0x148 的文字）同时显示到宽屏讯息条
          textOut.tap = text => {
            if (!battleScene.msgBarOn) return;
            battleScene._msgRaw += text;
            battleScene._wideMsg = cleanText(battleScene._msgRaw);
            scr.dirty = true;
          };
        }
        scr.dirty = true;
      },
      deactivateBattleStage: () => {
        if (ui.c.textOut) ui.c.textOut.tap = null;
        if (ui.c.scr) ui.c.scr._battleHudActive = false;
        if (ui.c.sys) ui.c.sys._battleViewport = null;
        hideDomBattleHud();
      },
      releaseAllStageCaches: () => {
        ui._titleWarmupScheduled = false;
        ui._titleWarmupActive = false;
        getSharedStageRenderer()?.releaseAllTextures?.();
        releaseWorldRendererCaches();
        ui.c.art?.retainPortStyle?.(null);
      },
      hasActiveTitleScreen: () => hasActiveDomTitleScreen(),
      fadeOutTitleScreen: async () => {
        if (typeof document !== "undefined") delete document.body.dataset.uw2TitleActive;
        ui.c.scr?.present?.();
        await fadeOutDomTitleScreen();
      },
      toggleSeaAnchor: async ({ stopped, stopText, moveText, apply }) => {
        apply();
        ui.c.shell?.showToast?.(stopped ? moveText : stopText);
      },
      notifySeaSalary: async ({ speakerIdx, paid, amount, msgId }) => {
        if (!ui.c.shell?.showNotice) return;
        const m = ui.c.state.model;
        const pid = speakerIdx >= 0 && speakerIdx < WorldConst.TOTAL_PERSONS ? speakerIdx : m.globals.hero;
        const text = ui.c.messageString!(msgId, amount).trim()
          || (paid ? `船长，支付了${amount}枚金币作为大家的工资。` : "船长，支付不起大家的工资了。");
        const speaker = resolvePersonSpeakerName(ui.c, pid) ?? undefined;
        let portraitUrl: string | null = null;
        const p = m.person(pid);
        if (p) {
          const face = p.portrait & 0xffff;
          if ((face & 0xc000) === 0 && face < 256) {
            portraitUrl = ui.c.art?.portraitUrl?.(face) ?? null;
          }
        }
        ui.c.shell.showNotice({
          tone: paid ? "info" : "danger",
          title: paid ? "月度发薪" : "军饷告急",
          speaker,
          badge: paid ? `-${amount.toLocaleString()} 金币` : "余额不足",
          message: text,
          portraitUrl,
          portraitLoad: !portraitUrl && p && ui.c.art
            ? () => getPersonPortraitSrc(ui.c.art, personPortrait(p))
            : undefined,
          durationMs: paid ? 4600 : 6800,
        });
      },
      autoPickSingleLanding: (validIndices: number[]) => {
        return validIndices.length === 1 ? validIndices[0] : null;
      },
    };
}
