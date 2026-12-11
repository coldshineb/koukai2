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
import { fadeDomTitleScreenToBlack, fadeOutDomTitleScreen, hasActiveDomTitleScreen, setDomTitleWarmupStatus } from "../title_screen.ts";
import { loadGaidenAssets } from "../../game/gaiden_assets.ts";
import { BATTLE_VIEWPORT, hideDomBattleHud, renderWideBattle } from "../battle_hud.ts";
import { hideDomDuelHud, renderWideDuel, syncDomDuelHud } from "../duel_hud.ts";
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
        // 绝不锁定主标题入口：允许玩家随时立即点击「继续进度 / 开始新航海 / 预制剧本 / 存档管理」
        ui.unlockTitleEntry();
        if (!ui.c.art) return;
        if (ui._titleWarmupActive || ui._titleWarmupScheduled) return;
        ui._titleWarmupScheduled = true;
        ui._titleWarmupActive = true;

        for (let i = 0; i < 6; i++) {
          const u = ui.c.art.portraitUrl?.(i);
          if (u) ui.c.art.loadImage?.(u).catch(() => {});
        }

        if (!ui.c.portAssets && !ui.c.portAssetsPromise) {
          ui.c.portAssetsPromise = loadPortAssets()
            .then(pa => {
              ui.c.portAssets = pa;
              return pa;
            })
            .catch(() => null);
        }

        const scheduleIdle = (fn: () => void, delayMs = 90) => {
          const ric = (globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
          if (typeof ric === "function") {
            setTimeout(() => ric(fn, { timeout: 160 }), delayMs);
          } else {
            setTimeout(fn, delayMs);
          }
        };

        const startGen = ui._warmupGen;
        const canReportTitle = () => !ui.c.scr?.wideRenderer && ui._warmupGen === startGen;

        // 主标题后台仅做错峰着色器编译与小型共享贴图预热，绝不在标题动画期间上传 4K 建筑图集或同步预热管线
        scheduleIdle(() => {
          if (!canReportTitle()) {
            ui._titleWarmupActive = false;
            return;
          }
          const gl = getSharedStageRenderer();
          if (!gl?.isReady?.()) {
            ui._titleWarmupActive = false;
            return;
          }
          const cp0 = gl.getCompileProgress();
          const neededCompile = cp0.done < cp0.total;
          if (neededCompile) {
            setDomTitleWarmupStatus({
              active: true,
              progress: 0.08,
              label: `正在后台编译着色器 (${cp0.done}/${cp0.total})`,
            });
          }
          let tries = 0;
          const stepCompile = () => {
            if (!canReportTitle() || !gl.isReady()) {
              ui._titleWarmupActive = false;
              return;
            }
            const doneNow = gl.stepBackgroundCompile() || ++tries >= 40;
            const cp = gl.getCompileProgress();
            if (doneNow) {
              if (neededCompile && canReportTitle()) {
                setDomTitleWarmupStatus({
                  active: true,
                  progress: 0.5,
                  label: `正在后台编译着色器 (${cp.total}/${cp.total})`,
                });
              }
              void ui.runSharedTextureWarmup({
                progressStart: neededCompile ? 0.5 : 0.1,
                progressEnd: 1,
                silent: !neededCompile,
              }).finally(() => {
                ui._titleWarmupActive = false;
              });
              return;
            }
            if (canReportTitle()) {
              const frac = cp.total > 0 ? cp.done / cp.total : 1;
              setDomTitleWarmupStatus({
                active: true,
                progress: Math.min(0.48, 0.08 + frac * 0.4),
                label: `正在后台编译着色器 (${cp.done}/${cp.total})`,
              });
            }
            scheduleIdle(stepCompile, 75);
          };
          stepCompile();
        }, 120);
      },
      warmupPortByTarget: target => {
        // 选角切换时不阻塞主线程上传 4K 贴图，仅对未加载的外传数据包做纯网络异步预取
        if (target.campaign === "gaiden") {
          void loadGaidenAssets(ui.c).catch(() => null);
        }
      },
      preloadPortAssets: async (portScene: PortScene, opts?: { background?: boolean }) => {
        ui._warmupGen++;
        const background = Boolean(opts?.background);
        if (!ui.c.art) return;
        const art = ui.c.art;
        const stIdx = portScene?.portLayout?.style;
        const gl = getSharedStageRenderer();
        const glLive = gl?.isReady?.() ? gl : null;
        const showPortProgress = !background && hasActiveDomTitleScreen();

        if (!background && glLive) {
          await ui.ensureGlProgramsReady({
            showProgress: showPortProgress,
            progressStart: 0.05,
            progressEnd: 0.28,
          });
        }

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
          const total = missing.length;
          let loaded = 0;
          if (showPortProgress) {
            setDomTitleWarmupStatus({
              active: true,
              progress: 0.3,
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
                      progress: 0.3 + (loaded / total) * 0.62,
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
                      progress: 0.3 + (loaded / total) * 0.62,
                      label: `正在载入港口高清材质 (${loaded}/${total})`,
                    });
                  }
                }),
              );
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
              new Promise<void>(r => setTimeout(r, 3500)),
            ]);
          }
        }
        if (!background && glLive && glLive.isReady() && !glLive.isPipelineWarmed()) {
          if (showPortProgress) {
            setDomTitleWarmupStatus({
              active: true,
              progress: 0.95,
              label: "正在预热渲染管线...",
            });
            await new Promise<void>(r => requestAnimationFrame(() => r()));
          }
          if (glLive.isReady()) {
            const rw = ui.c.scr?.canvas?.width || VIEW_W;
            const rh = ui.c.scr?.canvas?.height || VIEW_H;
            glLive.warmUpPipeline(rw, rh);
          }
        }
        if (showPortProgress) {
          setDomTitleWarmupStatus({
            active: true,
            done: true,
            progress: 1,
            label: "港口材质载入完成",
          });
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
              if (portScene?.port !== GameConst.EMPTY_SLOT) {
                void art.preloadUrls(bannerUrls).catch(() => {});
              }
            }, 500);
          }
        }
      },
      preloadSeaAssets: async () => {
        ui._warmupGen++;
        if (!ui.c.art) return;
        const art = ui.c.art;
        const gl = getSharedStageRenderer();
        const glLive = gl?.isReady?.() ? gl : null;
        const showProgress = hasActiveDomTitleScreen();

        if (glLive) {
          await ui.ensureGlProgramsReady({
            showProgress,
            progressStart: 0.05,
            progressEnd: 0.3,
          });
        }

        const entries: Array<{ key: string; url: string | null | undefined }> = [
          { key: "sea_alb", url: art.sheetUrl?.("seachip") },
          { key: "sea_nrm", url: art.sheetNormalUrl?.("seachip") },
          { key: "sea_mat", url: art.sheetMatUrl?.("seachip") },
          { key: "sea_chAlb", url: art.sheetUrl?.("sea_ships") },
          { key: "sea_chNrm", url: art.sheetNormalUrl?.("sea_ships") },
        ];
        const missing = entries.filter(
          (e): e is { key: string; url: string } => Boolean(e.url && !gl?.hasImageTex?.(e.key, e.url)),
        );
        if (missing.length > 0) {
          const total = missing.length;
          let loaded = 0;
          if (showProgress) {
            setDomTitleWarmupStatus({
              active: true,
              progress: 0.32,
              label: `正在载入海域高清材质 (0/${total})`,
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
                  if (showProgress) {
                    loaded++;
                    setDomTitleWarmupStatus({
                      active: true,
                      progress: 0.32 + (loaded / total) * 0.6,
                      label: `正在载入海域高清材质 (${loaded}/${total})`,
                    });
                  }
                }),
              );
            } else {
              await Promise.all(
                missing.map(async e => {
                  await art.loadImage?.(e.url);
                  if (showProgress) {
                    loaded++;
                    setDomTitleWarmupStatus({
                      active: true,
                      progress: 0.32 + (loaded / total) * 0.6,
                      label: `正在载入海域高清材质 (${loaded}/${total})`,
                    });
                  }
                }),
              );
            }
          };
          await Promise.race([
            runPreload().catch(() => {}),
            new Promise<void>(r => setTimeout(r, 3500)),
          ]);
        }
        if (glLive && glLive.isReady() && !glLive.isPipelineWarmed()) {
          if (showProgress) {
            setDomTitleWarmupStatus({
              active: true,
              progress: 0.95,
              label: "正在预热渲染管线...",
            });
            await new Promise<void>(r => requestAnimationFrame(() => r()));
          }
          if (glLive.isReady()) {
            const rw = ui.c.scr?.canvas?.width || VIEW_W;
            const rh = ui.c.scr?.canvas?.height || VIEW_H;
            glLive.warmUpPipeline(rw, rh);
          }
        }
        if (showProgress) {
          setDomTitleWarmupStatus({
            active: true,
            done: true,
            progress: 1,
            label: "海域材质载入完成",
          });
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
      fadeTitleScreenToBlack: async () => {
        await fadeDomTitleScreenToBlack();
      },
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
