// ui/modern/presenter.ts — 现代 16:9 DOM/CSS + HD-2D 渲染管线的 IGameUI 实现
import type {
  IGameUI,
  IGameUIPrimitives,
  IGameUIStage,
  IGameUIWorkbenches,
  StageSnapshot,
  TalkPortraitInput,
  TalkPortraitSpec,
  WideDialogState,
} from "../dos/protocol.ts";
import { GameConst, SeaFlag2 } from "../../model/flags.ts";
import { loadGaidenAssets } from "../../model/campaign.ts";
import { personRawBytes, WorldConst } from "../../model/world_helpers.ts";
import type { NameInputData } from "../dos/nameinput.ts";
import type { NumPadContext } from "../dos/numpad.ts";
import type { CellSelectContext } from "../dos/cellsel.ts";
import type { GameContext } from "../../core/context.ts";
import type { BattleViewportRect } from "../../core/sys.ts";
import type { PortScene } from "../../scenes/port.ts";
import type { SeaScene } from "../../scenes/sea.ts";
import type { NavalBattle } from "../../scenes/battle.ts";
import type { Duel } from "../../scenes/duel.ts";
import { Screen, VIEW_H, VIEW_W, type WideRenderFn } from "../../core/screen.ts";
import { captureConsoleText, createEscStripper, decodeCleanCstr, stripEscBytes, toSimp } from "../text_util.ts";
import {
  type DomControlRow,
  bindNumericDraftPair,
  getBuildingArtUrl,
  getPersonPortraitSrc,
  runDomControls,
  runDomInfoLines,
  runDomLogBook,
  runDomLordInfo,
  runDomStoryCard,
  showWideNotice,
  splitLordHeader,
  waitDomContinue,
} from "../modal_base.ts";
import { getBuildingLabel, resolvePersonSpeakerName } from "../speaker_names.ts";
import { renderWideBuilding } from "../../renderer/building.ts";
import { releaseWorldRendererCaches, renderWidePort, renderWideSea } from "../../renderer/world.ts";
import { getSharedHd2dRenderer } from "../../renderer/hd2d_gl.ts";
import { hideDomWorldHud, syncDomWorldHud } from "../world_hud.ts";
import {
  type NewGameHeroOption,
  fadeOutDomTitleScreen,
  hasActiveDomTitleScreen,
  runDomNewGameSelect,
  runDomTitleMenu,
  setDomTitleEntryLocked,
  setDomTitleWarmupStatus,
} from "../title_screen.ts";
import {
  BATTLE_VIEWPORT,
  hideDomBattleHud,
  renderWideBattle,
  runDomBattleCaptureModal,
  runDomBattleInfoModal,
  runDomBattleShipOrders,
  runDomBattleSignal,
  runDomBattleTurnPanel,
  syncDomBattleHud,
} from "../battle_hud.ts";
import {
  hideDomDuelHud,
  renderWideDuel,
  runDomDuelMove,
  selectGaidenDuelFighter,
  syncDomDuelHud,
} from "../duel_hud.ts";
import { runDomLandHub } from "../land_modal.ts";
import { runDomLandRepairModal, runDomLandWaterModal, runDomTreasureChartModal } from "../sea_modal.ts";
import { runDomFleetHub, runDomPersonInfo, runDomShipInfo } from "../fleet_modal.ts";
import { runDomInfoHub, runDomLordModal } from "../info_modal.ts";
import { runDomOrderHub } from "../order_modal.ts";
import { runDomMapModal, runDomWorldChartModal } from "../map_modal.ts";
import { runDomBelongings, runDomFormation } from "../belongings_modal.ts";
import { openDomUpdateModal } from "../update_modal.ts";
import { UI_STR } from "../strings.ts";
import { showGaidenBadEndingCard } from "../../game/gaiden_ending.ts";
import { playGaidenAlgiersVoyage, playGaidenOpenVideo, runGaidenHeroIntro } from "./gaiden_intro_player.ts";
import { playHdGaidenEnding } from "./hd_ending_player.ts";
import { runModernSettings } from "./settings_controller.ts";
import { runWideLandingRectPicker } from "./world_overlays.ts";
import { runDomBankWorkbench } from "../buildings/bank.ts";
import { runDomOfficeWorkbench } from "../buildings/office.ts";
import { runDomGamble } from "../buildings/gamble.ts";
import { runDomChurchWorkbench, runDomFortuneWorkbench, runDomInnWorkbench } from "../buildings/church_inn_fortune.ts";
import { runDomItemShopWorkbench } from "../buildings/itemshop.ts";
import { runDomGaidenSpecialHouse, runDomHouseWorkbench } from "../buildings/house.ts";
import { runDomMarketWorkbench } from "../buildings/market.ts";
import { runDomPalaceWorkbench } from "../buildings/palace.ts";
import { runDomLeftoversModal, runDomShipyardWorkbench } from "../buildings/shipyard.ts";
import { runDomWharfWorkbench } from "../buildings/wharf.ts";
import { runDomTavernWorkbench } from "../buildings/tavern.ts";
import {
  type ModernListSelectContext,
  type ModernNameInputContext,
  ModernCellSelect,
  ModernListSelect,
  ModernMenuSystem,
  ModernNameInput,
  ModernNumPad,
} from "./controls.ts";

const UW2_START_PORTS = [0, 1, 20, 17, 8, 33];
const GAIDEN_START_PORTS = [8, 4];

interface BuildingTalkContext {
  kind: number;
  name: string;
  artUrl: string | null;
}

interface ActiveWideTalk {
  origPutc: (ch: number) => void;
  raw: number[];
  portraitId: number | null;
  portraitComposed: { type: number; parts: number } | null;
  portraitUrl: string | null;
  portraitKind: string | undefined;
  speaker: string | null;
  prefix: string;
  sync: () => void;
  marker: { wideTalk: true; onClose: () => void };
}

function createModernWorkbenches(ui: ModernGameUI): IGameUIWorkbenches {
  const c = () => ui.c;
  return {
    runBank: (bank, _classicFallback) => runDomBankWorkbench(bank),
    runOffice: (office, _classicFallback) => runDomOfficeWorkbench(office),
    runGamble: (gamble, _classicFallback) => runDomGamble(gamble),
    runInn: (b, _classicFallback) => runDomInnWorkbench(b),
    runChurch: (b, base, _classicFallback) => runDomChurchWorkbench(b, base),
    runFortune: (b, _classicFallback) => runDomFortuneWorkbench(b),
    runItemShop: (shop, _classicFallback) => runDomItemShopWorkbench(shop),
    runHouse: (house, _classicFallback) => runDomHouseWorkbench(house),
    runGaidenSpecialHouse: (house, kind, _classicFallback) => runDomGaidenSpecialHouse(house, kind),
    runMarket: (market, _classicFallback) => runDomMarketWorkbench(market),
    runPalace: (palace, _classicFallback) => runDomPalaceWorkbench(palace),
    runShipyard: (b, _classicFallback) => runDomShipyardWorkbench(b),
    runLeftovers: (b, goods, amt, _classicFallback) => runDomLeftoversModal(b, goods, amt),
    runWharf: (b, _classicFallback) => runDomWharfWorkbench(b),
    runTavern: async (b, drink, girlA, runGamble, _classicFallback) => {
      if (b.noEvent()) {
        if (girlA) {
          b.talkGirl(0x61, b.m.barmaid(0).addr);
          b.talkMessage2(0x11, b.m.heroPerson().givenNameBytes, drink);
          await b.wait();
          await b.closeTalk();
        }
        if (b.girl) await b.girlHello();
      }
      await runDomTavernWorkbench(b, drink, runGamble);
    },
    runBarGirl: (_target, classicFallback) => classicFallback(),
    runInfoHub: (cmd, _classicFallback, initialTab = 0) => runDomInfoHub(cmd, initialTab),
    runFleetHub: (cmd, _classicFallback, initialTab = 0) => runDomFleetHub(cmd, initialTab),
    runModernLordModal: (cmd, _classicFallback) => runDomLordModal(cmd),
    runMapModal: async (cmd, opts) => {
      if (c().codec) {
        await runDomMapModal(cmd, opts);
      }
    },
    runOrderHub: async (cmd, items, _classicFallback) => {
      const menu = c().menu!;
      for (;;) {
        menu.disabled |= cmd.orderDisabledMask();
        menu.count = items.length;
        await menu.waitRelease();
        const action = await runDomOrderHub(cmd, items, menu.disabled);
        menu.disabled = 0;
        menu.lineH = 0x10;
        c().con!.bg = 0x0f;
        await menu.waitRelease();
        if (action === null || !(await cmd.orderSeaAction(action))) return;
      }
    },
    runLandHub: async (land, hasDiscovery, _classicFallback) => {
      const discovery = Boolean(hasDiscovery());
      if (discovery) land.initDiscovery();
      else land.rt.bc18 = 0;
      land.m.globals.seaFlags2 &= ~SeaFlag2.LANDED_MASK;
      await runDomLandHub(land, discovery);
      if (!land.explorationInterrupted()) await c().palette!.fadeToTarget();
    },
    runLandRepair: async (land, slot, slotView, _classicFallback) => {
      await land.repairWide(slot, slotView, runDomLandRepairModal);
    },
    runLandWater: async (land, _classicFallback) => {
      const adds = await runDomLandWaterModal(land.waterOptions());
      if (adds) land.applyWater(adds);
    },
    runBattleInfo: async (buildTarget, _classicFallback) => {
      const target = buildTarget();
      if (target?.battle) {
        await runDomBattleInfoModal(target.battle, target.tabSpec, target.data);
      }
    },
    runBattleTurnMenu: async (battle, items, disabledMask, _classicFallback) => {
      const menu = c().menu!;
      await menu.waitRelease();
      const labels = items.map((bytes: Uint8Array) => decodeCleanCstr(c().codec, bytes));
      const res = await runDomBattleTurnPanel(battle, labels, disabledMask);
      menu.disabled = 0;
      menu.lineH = 0x10;
      c().con!.bg = 0x0f;
      await menu.waitRelease();
      return res;
    },
    runBattleSignal: async (battle, cur, _classicFallback) => {
      await runDomBattleSignal(battle, cur);
    },
    runBattleShipOrders: async (battle, shipIdx, _classicFallback) => {
      await runDomBattleShipOrders(battle, shipIdx);
    },
    runBattleCaptureSelect: (battle, opts, _classicFallback) => runDomBattleCaptureModal(battle, opts),
    runWorldChart: async ({ title, scene }, _classicFallback) => {
      await runDomWorldChartModal(c(), title, scene);
    },
    runPortMap: async (_cmd, _buildTitle, classicFallback) => {
      await classicFallback();
    },
    runTreasureChart: async (buildSpec, _classicFallback) => {
      const s = buildSpec();
      await runDomTreasureChartModal({ ...s, art: c().art, c: c() });
    },
    runLordInfo: async (buildSpec, _classicFallback) => {
      const spec = buildSpec();
      const [moneyHeader, contribHeader] = splitLordHeader(spec.headerRaw);
      await runDomLordInfo({
        ...spec,
        title: spec.title || moneyHeader,
        moneyHeader,
        contribHeader,
      });
    },
    runLogBook: async (buildSpec, _classicFallback) => {
      const spec = buildSpec();
      await runDomLogBook(spec.title, spec.entries);
    },
    runBelongings: async (cmd, _classicFallback) => {
      await runDomBelongings(cmd);
    },
    runFormation: async (cmd, title, _classicFallback) => {
      const n = cmd.b.fleetShips();
      if (!n) return;
      if (n === 1) {
        await showWideNotice(c(), cmd.cap(() => c().message!(0xd9)));
        return;
      }
      await runDomFormation(cmd, title);
    },
    runPersonInfo: async (data, classicFallback, confirmLabels) => {
      const ok = confirmLabels ? Boolean(c().codec && data) : Boolean(data);
      if (ok) {
        const d = data as {
          personBytes: Uint8Array;
          headerLines: string[];
          stats: { label: string; val: number }[];
          detailLines: string[];
          meta?: Parameters<typeof runDomPersonInfo>[6];
        };
        return await runDomPersonInfo(
          c().art,
          d.personBytes,
          d.headerLines,
          d.stats,
          d.detailLines,
          confirmLabels,
          d.meta,
        );
      }
      return await classicFallback();
    },
    runShipInfo: async (data, classicFallback) => {
      if (data) {
        const d = data as {
          typeId: number;
          leftLines: string[];
          bars: { label: string; cur: number; max: number }[];
          meta?: Parameters<typeof runDomShipInfo>[4];
        };
        await runDomShipInfo(c().art, d.typeId, d.leftLines, d.bars, d.meta);
        return;
      }
      await classicFallback();
    },
    runSettings: async (ctx, _classicFallback) => {
      await runModernSettings(ctx);
    },
    runTitleMenu: async (_items, _classicFallback) => {
      if (c().scr) {
        c().scr.wideRenderer = null;
        c().scr.dirty = true;
      }
      return await runDomTitleMenu([...UI_STR.titleMenu], true, {
        prefs: c().prefs,
        onOpenUpdate: () => openDomUpdateModal(c()),
      });
    },
    runNewGame: async (opts, classicFallback) => {
      if (!(c().scr?.hdCtx && c().art && c().codec)) {
        return await classicFallback();
      }
      const { gaidenHeroes, heroes } = await opts.prepareData();
      const gaidenOpts = gaidenHeroes
        ? {
            heroes: gaidenHeroes as NewGameHeroOption[],
            onPlayVideo: () => playGaidenOpenVideo(c()),
          }
        : undefined;
      hideDomWorldHud();
      if (c().scr) {
        c().scr.wideRenderer = null;
        c().scr.dirty = true;
      }
      const res = await runDomNewGameSelect(
        heroes as NewGameHeroOption[],
        [...UI_STR.heroStats],
        opts.di < 1,
        gaidenOpts,
        (campaign, heroId) => {
          const portId = campaign === "gaiden"
            ? (GAIDEN_START_PORTS[heroId] ?? 8)
            : (UW2_START_PORTS[heroId] ?? 0);
          c().ui?.stage?.warmupPortByTarget?.({ portId, campaign });
        },
      );
      if (!res) return -1;
      return await opts.applySelection(res);
    },
    runGaidenOpenVideo: () => playGaidenOpenVideo(c()),
    runGaidenHeroIntro: (heroId: number) => runGaidenHeroIntro(c(), heroId),
    runGaidenAlgiersVoyage: () => playGaidenAlgiersVoyage(c()),
    runGaidenBadEnding: async (badKey, heroId, runEnding) => {
      if (await showGaidenBadEndingCard(c(), badKey, heroId)) return true;
      await runEnding();
      return true;
    },
    runGaidenVictoryEnding: (code: number, heroId: number) => playHdGaidenEnding(c(), code, heroId),
  };
}

type ModernStageSnapshot = {
  wideRenderer?: WideRenderFn | null;
  battleHudActive?: boolean;
  duelHudActive?: boolean;
  battleViewport?: BattleViewportRect | null;
};

export class ModernGameUI implements IGameUI {
  readonly root: HTMLElement;
  readonly c: GameContext;
  readonly stage: IGameUIStage;
  readonly primitives: IGameUIPrimitives;
  readonly workbenches: IGameUIWorkbenches;

  private currentText = "";
  private _wideTalk: ActiveWideTalk | null = null;
  private _buildingCtx: BuildingTalkContext = { kind: -1, name: "", artUrl: null };
  private _titleWarmupScheduled = false;
  private _titleWarmupActive = false;
  private _initialWarmupDone = false;
  private _warmupGen = 0;

  private unlockTitleEntry(): void {
    this._initialWarmupDone = true;
    setDomTitleEntryLocked(false);
  }

  constructor(root: HTMLElement, ctx: GameContext) {
    this.root = root;
    this.c = ctx;

    this.stage = {
      runClassicOnly: () => {},
      runClassicAsync: async () => {},
      syncBattleAfterSubscene: (redraw: () => void) => {
        if (this.c.scr?._battleHudActive) redraw();
      },
      enterClassicFramebuffer: () => {
        const scr = this.c.scr;
        if (!scr) return;
        scr.wideRenderer = null;
        scr.wideDialog = null;
        if (scr.wideOverlays) scr.wideOverlays.length = 0;
        scr._battleHudActive = false;
        scr._duelHudActive = false;
        scr._battleMsg = null;
        if (this.c.sys) this.c.sys._battleViewport = null;
        scr.dirty = true;
      },
      enterTitle: () => {
        if (!this._titleWarmupActive) this._titleWarmupScheduled = false;
        this.c.shell?.syncInGame?.(false);
        const scr = this.c.scr;
        if (!scr) return;
        scr.wideRenderer = null;
        scr.wideDialog = null;
        if (this.c.codec) scr.clear(0);
        scr.dirty = true;
      },
      enterPort: (portScene: PortScene) => {
        const scr = this.c.scr;
        if (!scr) return;
        scr.wideRenderer = (ctx2d: CanvasRenderingContext2D, s: Screen) => renderWidePort(ctx2d, s, portScene);
        scr.dirty = true;
      },
      enterBuilding: (portScene: PortScene, kind: number, picId: number) => {
        const scr = this.c.scr;
        if (!scr) return;
        scr.wideRenderer = (ctx2d: CanvasRenderingContext2D, s: Screen) =>
          renderWideBuilding(ctx2d, s, portScene, kind, picId);
        scr.dirty = true;
      },
      enterSea: (seaScene: SeaScene) => {
        this._warmupGen++;
        const scr = this.c.scr;
        if (!scr) return;
        scr.wideRenderer = (ctx2d: CanvasRenderingContext2D, s: Screen) => renderWideSea(ctx2d, s, seaScene);
        scr.dirty = true;
      },
      enterBattle: (battleScene: NavalBattle) => {
        const scr = this.c.scr;
        if (!scr) return;
        scr._battleHudActive = true;
        scr.wideRenderer = (ctx2d: CanvasRenderingContext2D, s: Screen) => renderWideBattle(ctx2d, s, battleScene);
        scr.dirty = true;
      },
      leaveBattle: () => {
        if (this.c.scr) this.c.scr._battleHudActive = false;
        hideDomBattleHud();
      },
      enterDuel: (duelScene: Duel) => {
        const scr = this.c.scr;
        if (!scr) return;
        scr._duelHudActive = true;
        scr.wideRenderer = (ctx2d: CanvasRenderingContext2D, s: Screen) => renderWideDuel(ctx2d, s, duelScene);
        scr.dirty = true;
      },
      leaveDuel: (fallbackScene?: PortScene | SeaScene) => {
        if (this.c.scr) this.c.scr._duelHudActive = false;
        hideDomDuelHud();
        if (this.c.scr) {
          this.c.scr.wideRenderer = fallbackScene
            ? "SJ" in fallbackScene
              ? (ctx2d: CanvasRenderingContext2D, s: Screen) => renderWideSea(ctx2d, s, fallbackScene)
              : (ctx2d: CanvasRenderingContext2D, s: Screen) => renderWidePort(ctx2d, s, fallbackScene)
            : null;
          this.c.scr.dirty = true;
        }
      },
      pushStage: (): StageSnapshot => {
        const scr = this.c.scr;
        return {
          wideRenderer: scr?.wideRenderer ?? null,
          battleHudActive: Boolean(scr?._battleHudActive),
          duelHudActive: Boolean(scr?._duelHudActive),
          battleViewport: this.c.sys?._battleViewport ?? null,
        };
      },
      popStage: (snap: StageSnapshot) => {
        const scr = this.c.scr;
        const s = snap as ModernStageSnapshot | null;
        if (!scr || !s) return;
        scr.wideRenderer = s.wideRenderer ?? null;
        scr._battleHudActive = Boolean(s.battleHudActive);
        scr._duelHudActive = Boolean(s.duelHudActive);
        if (this.c.sys) this.c.sys._battleViewport = s.battleViewport ?? null;
        scr.dirty = true;
      },
      syncWorldHud: (scene: PortScene) => {
        const portVal = scene?.m?.globals?.port ?? this.c?.state?.model?.globals?.port;
        syncDomWorldHud(scene, portVal === GameConst.EMPTY_SLOT);
      },
      syncBattleHud: (battleScene: NavalBattle) => {
        syncDomBattleHud(battleScene);
      },
      syncDuelHud: (duelScene: Duel) => {
        syncDomDuelHud(duelScene);
      },
      hideAllHuds: () => {
        hideDomWorldHud();
        hideDomBattleHud();
        hideDomDuelHud();
      },
      drawBuildingAfter: () => {},
      applyClassicPalette: async () => {},
      restoreClassicTimePalette: async () => {},
      clearOverlays: () => {
        if (this.c.scr?.wideOverlays) this.c.scr.wideOverlays.length = 0;
      },
      hideDuelHud: () => {
        hideDomDuelHud();
      },
      enterPortInterior: async (portScene: PortScene, classicFallback?: () => Promise<void> | void) => {
        const scr = this.c.scr;
        if (!scr) {
          await classicFallback?.();
          return;
        }
        scr.wideRenderer = (ctx2d: CanvasRenderingContext2D, s: Screen) => renderWidePort(ctx2d, s, portScene);
        scr.dirty = true;
      },
      restoreOrEnterSea: (prevStage: StageSnapshot, seaScene: PortScene | SeaScene | null | undefined) => {
        const prev = prevStage as ModernStageSnapshot | null;
        if (prev?.wideRenderer) {
          this.stage.popStage(prevStage);
        } else if (seaScene) {
          if ("SJ" in seaScene) this.stage.enterSea(seaScene);
          else this.stage.enterPort(seaScene);
        } else if (this.c.scr) {
          this.c.scr.wideRenderer = null;
          this.c.scr.dirty = true;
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
        return { effKey, di: b >= 1 && b <= 4 ? b : 0, cursorIdx: 0, shouldWakeIdle: () => Boolean(sys.heldDirKey?.()) };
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
      appendClassicNavItems: () => false,
      initTitlePalette: async classicFade => {
        if (this.c.codec && this.c.palette) {
          this.c.palette.cur.set(this.c.palette.target);
          this.c.palette.writeDAC();
        } else {
          await classicFade();
        }
      },
      fadeTitleIn: async classicFade => {
        if (this.c.codec && this.c.palette) {
          this.c.palette.cur.set(this.c.palette.target);
          this.c.palette.writeDAC();
        } else {
          await classicFade();
        }
      },
      preloadTitleAssets: loadPortAssets => {
        if (!this.c.art) {
          this.unlockTitleEntry();
          return;
        }
        if (this._titleWarmupActive) {
          if (!this._initialWarmupDone) setDomTitleEntryLocked(true);
          return;
        }
        if (this._titleWarmupScheduled && this._initialWarmupDone && getSharedHd2dRenderer()?.isPipelineWarmed?.()) {
          this.unlockTitleEntry();
          return;
        }
        if (!this._initialWarmupDone) {
          setDomTitleEntryLocked(true);
          setTimeout(() => {
            if (!this._initialWarmupDone) this.unlockTitleEntry();
          }, 8000);
        }
        for (let i = 0; i < 6; i++) {
          const u = this.c.art.portraitUrl?.(i);
          if (u) this.c.art.loadImage?.(u).catch(() => {});
        }
        let portAssetsReady = Boolean(this.c.portAssets);
        let glWarmupDone = false;
        let defaultWarmupStarted = false;
        const canReportTitle = () =>
          !this.c.halted && !this.c.scr?.wideRenderer && this._warmupGen === 0;

        const maybeStartDefaultPortWarmup = () => {
          if (defaultWarmupStarted || !glWarmupDone || !portAssetsReady) return;
          defaultWarmupStarted = true;
          if (!canReportTitle()) {
            this._titleWarmupActive = false;
            this.unlockTitleEntry();
            return;
          }
          void this.runPortTextureWarmup(this.resolveDefaultTitleTarget(), {
            progressStart: 0.3,
            progressEnd: 0.92,
            finalizePipeline: true,
            silentIfReady: true,
          }).finally(() => {
            this._titleWarmupActive = false;
            this.unlockTitleEntry();
          });
        };

        if (!this.c.portAssets && !this.c.portAssetsPromise) {
          this.c.portAssetsPromise = loadPortAssets()
            .then(pa => {
              this.c.portAssets = pa;
              portAssetsReady = true;
              maybeStartDefaultPortWarmup();
              return pa;
            })
            .catch(() => {
              portAssetsReady = true;
              maybeStartDefaultPortWarmup();
              return null;
            });
        } else if (this.c.portAssetsPromise && !portAssetsReady) {
          void this.c.portAssetsPromise.then(() => {
            portAssetsReady = true;
            maybeStartDefaultPortWarmup();
          });
        }

        if (this._titleWarmupScheduled) return;
        this._titleWarmupScheduled = true;
        this._titleWarmupActive = true;
        if (!portAssetsReady && canReportTitle()) {
          setDomTitleWarmupStatus({ active: true, progress: 0.06, label: "正在准备航海基础数据..." });
        }

        setTimeout(() => {
          if (this.c.halted || this.c.scr?.wideRenderer) {
            this._titleWarmupActive = false;
            this.unlockTitleEntry();
            return;
          }
          const gl = getSharedHd2dRenderer();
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
              label: `正在编译 HD-2D 着色器 (${cp0.done}/${cp0.total})`,
            });
          }
          let tries = 0;
          const stepWarmup = () => {
            if (this.c.halted || this.c.scr?.wideRenderer || !gl.isReady()) {
              this._titleWarmupActive = false;
              this.unlockTitleEntry();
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
                label: `正在编译 HD-2D 着色器 (${cp.done}/${cp.total})`,
              });
            }
            setTimeout(stepWarmup, 120);
          };
          setTimeout(stepWarmup, 120);
        }, 60);
      },
      warmupPortByTarget: target => {
        void this.runPortTextureWarmup(target, {
          progressStart: 0.05,
          progressEnd: 0.94,
          finalizePipeline: true,
          silentIfReady: true,
        });
      },
      preloadPortAssets: async (portScene: PortScene, opts?: { background?: boolean }) => {
        this._warmupGen++;
        const background = Boolean(opts?.background);
        if (!this.c.art) return;
        const art = this.c.art;
        const stIdx = portScene?.hdLayout?.style;
        const gl = getSharedHd2dRenderer();
        gl?.releaseSeaTextures?.();
        art.retainPortHdStyle?.(typeof stIdx === "number" ? stIdx : null);
        const entries: Array<{ key: string; url: string | null | undefined }> = [
          { key: "chAlb", url: art.sheetUrl?.("chars") },
          { key: "chNrm", url: art.hdSheetNormalUrl?.("chars") },
          { key: "ground_alb", url: art.hdGroundAtlasUrl?.() },
          { key: "ground_nrm", url: art.hdGroundNormalUrl?.() },
          { key: "door_arrow_alb", url: art.hdDoorArrowsUrl?.() },
          { key: "door_arrow_nrm", url: art.hdDoorArrowsNormalUrl?.() },
          ...(background
            ? []
            : [
                { key: "port_props_alb", url: art.hdPortPropsUrl?.() },
                { key: "port_props_nrm", url: art.hdPortPropsNormalUrl?.() },
                { key: "port_ships_alb", url: art.sheetUrl?.("sea_ships") },
                { key: "port_ships_nrm", url: art.hdSheetNormalUrl?.("sea_ships") },
              ]),
          ...(typeof stIdx === "number"
            ? [
                { key: "bld_alb", url: art.hdBuildingUrl?.(stIdx) },
                { key: "bld_nrm", url: art.hdBuildingNormalUrl?.(stIdx) },
                { key: "bld_mat", url: art.hdBuildingMatUrl?.(stIdx) },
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
                if (this.c?.scr) this.c.scr.dirty = true;
              })
              .catch(() => {});
          } else {
            await Promise.race([
              runPreload().catch(() => {}),
              new Promise<void>(r => setTimeout(r, 2500)),
            ]);
          }
        }
        if (!background && portScene?.door) {
          const seen = new Set<string>();
          const bannerUrls: string[] = [];
          for (let k = 0; k < 12; k++) {
            const dx = portScene.door[k * 2];
            const dy = portScene.door[k * 2 + 1];
            if (!(dx < 0x5f && dy < 0x5f && (dx || dy))) continue;
            const u = getBuildingArtUrl(this.c, k, portScene);
            if (u && !seen.has(u)) {
              seen.add(u);
              bannerUrls.push(u);
            }
          }
          if (bannerUrls.length > 0) {
            setTimeout(() => {
              if (!this.c.halted && portScene?.port !== GameConst.EMPTY_SLOT) {
                void art.preloadUrls(bannerUrls).catch(() => {});
              }
            }, 500);
          }
        }
      },
      releasePortStageCaches: () => {
        getSharedHd2dRenderer()?.releasePortTextures?.();
        releaseWorldRendererCaches();
        this.c.art?.retainPortHdStyle?.(null);
      },
      preloadBattleAssets: async () => {
        if (!this.c.art) return;
        const art = this.c.art;
        const hdUrls = [
          ...["battle_ships", "naval_battle", "battle_fx_lg", "battle_fx_sm", "battle_ball", "board_fx"].map(s =>
            art.sheetUrl?.(s),
          ),
          art.hdBattleTerrainPropsUrl?.(),
        ];
        const urls = hdUrls.filter(Boolean) as string[];
        await Promise.race([
          art.preloadUrls(urls).catch(() => {}),
          new Promise<void>(r => setTimeout(r, 2000)),
        ]);
      },
      preloadDuelAssets: async ({ bgMode, hero, oppPortrait, isGaiden }) => {
        if (!this.c.art) return;
        const art = this.c.art;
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
        const deckMode: "sea" | "port" | "cliff" = bgMode === "port" || bgMode === "cliff" ? bgMode : "sea";
        const deckUrl =
          art.duelDeckUrl?.(deckMode) ?? (dm?.decks?.[deckMode] ? `${art.baseUrl}/${dm.decks[deckMode].path}` : null);
        const fHero = selectGaidenDuelFighter(0, hero, 0, isGaiden);
        const fOpp = selectGaidenDuelFighter(1, hero, oppPortrait, isGaiden);
        const fighterUrl = (key: string) =>
          art.duelFighter?.(key)?.url ?? (dm?.fighters?.[key] ? `${art.baseUrl}/${dm.fighters[key].path}` : null);
        const urls = [
          bgUrl,
          deckUrl,
          ...(bgMode === "sea" && dm?.rails?.left ? [`${art.baseUrl}/${dm.rails.left.path}`] : []),
          ...(bgMode === "sea" && dm?.rails?.right ? [`${art.baseUrl}/${dm.rails.right.path}`] : []),
          fighterUrl(fHero),
          fighterUrl(fOpp),
        ].filter(Boolean) as string[];
        if (urls.length) await art.preloadUrls(urls).catch(() => {});
      },
      prepareBattleStage: () => {
        if (this.c.scr) {
          this.c.scr._battleHudActive = true;
        }
      },
      activateBattleStage: (battleScene: NavalBattle) => {
        const { scr, sys, con, codec } = this.c;
        if (!scr) return;
        scr.wideRenderer = (ctx2d: CanvasRenderingContext2D, s: Screen) => renderWideBattle(ctx2d, s, battleScene);
        scr._battleMsg = () => battleScene._wideMsg || "";
        if (sys) sys._battleViewport = BATTLE_VIEWPORT;
        battleScene._msgRaw = [];
        battleScene._wideMsg = "";
        if (!battleScene._origBattlePutc && codec && con) {
          const orig = con.putc.bind(con);
          const strip = createEscStripper((b: number) => {
            battleScene._msgRaw.push(b);
            battleScene._wideMsg = codec
              .decode(Uint8Array.from(battleScene._msgRaw))
              .replace(/\{[0-9A-F]{2}\}/g, "")
              .trim();
            scr.dirty = true;
          });
          battleScene._origBattlePutc = con.putc;
          con.putc = (ch: number) => {
            if (
              con.left === 0x36 &&
              con.right === 0x4b &&
              con.x >= 0x35 &&
              con.y >= 0x148 &&
              !this.primitives.hasActiveTalk()
            ) {
              strip(ch);
            }
            return orig(ch);
          };
        }
        scr.dirty = true;
      },
      deactivateBattleStage: () => {
        if (this.c.scr) this.c.scr._battleHudActive = false;
        if (this.c.sys) this.c.sys._battleViewport = null;
        hideDomBattleHud();
      },
      releaseAllStageCaches: () => {
        this._titleWarmupScheduled = false;
        this._titleWarmupActive = false;
        getSharedHd2dRenderer()?.releaseAllTextures?.();
        releaseWorldRendererCaches();
        this.c.art?.retainPortHdStyle?.(null);
      },
      hasActiveTitleScreen: () => Boolean(this.c.codec) && hasActiveDomTitleScreen(),
      fadeOutTitleScreen: async () => {
        if (typeof document !== "undefined") delete document.body.dataset.uw2TitleActive;
        this.c.scr?.present?.();
        await fadeOutDomTitleScreen();
      },
      toggleSeaAnchor: async ({ stopped, stopText, moveText, apply }) => {
        apply();
        this.c.shell?.showToast?.(stopped ? moveText : stopText);
      },
      notifySeaSalary: async ({ speakerIdx, paid, amount, msgId, classicFallback }) => {
        if (!(this.c.shell?.showNotice && this.c.codec)) {
          await classicFallback();
          return;
        }
        const m = this.c.state.model;
        const pid = speakerIdx >= 0 && speakerIdx < WorldConst.TOTAL_PERSONS ? speakerIdx : m.globals.hero;
        const text = captureConsoleText(this.c, () => this.c.message!(msgId, amount)).trim()
          || (paid ? `船长，支付了${amount}枚金币作为大家的工资。` : "船长，支付不起大家的工资了。");
        const speaker = resolvePersonSpeakerName(this.c, pid) ?? undefined;
        let portraitUrl: string | null = null;
        const p = m.person(pid);
        if (p) {
          const face = p.portrait & 0xffff;
          if ((face & 0xc000) === 0 && face < 256) {
            portraitUrl = this.c.art?.portraitUrl?.(face) ?? null;
          }
        }
        this.c.shell.showNotice({
          tone: paid ? "info" : "danger",
          title: paid ? "月度发薪" : "军饷告急",
          speaker,
          badge: paid ? `-${amount.toLocaleString()} 金币` : "余额不足",
          message: text,
          portraitUrl,
          portraitLoad: !portraitUrl && p && this.c.art
            ? () => getPersonPortraitSrc(this.c.art, personRawBytes(p))
            : undefined,
          durationMs: paid ? 4600 : 6800,
        });
      },
      autoPickSingleLanding: (validIndices: number[]) => {
        return validIndices.length === 1 ? validIndices[0] : null;
      },
    };

    this.primitives = {
      pushBuildingContext: (kind: number, scene: PortScene, name: string) => {
        const prev = this._buildingCtx;
        const label = name || getBuildingLabel(kind, scene) || "";
        const artUrl = getBuildingArtUrl(this.c, kind, scene);
        this._buildingCtx = { kind, name: label, artUrl };
        return () => {
          this._buildingCtx = prev;
        };
      },
      getBuildingArtUrl: (kind: number, scene: PortScene) => {
        return getBuildingArtUrl(this.c, kind, scene);
      },
      beginTalk: (portraitOrThunk: TalkPortraitInput = null, prefix = "") => {
        const { con, scr, codec, win } = this.c;
        if (!scr || !codec) return false;
        const portrait = typeof portraitOrThunk === "function" ? portraitOrThunk() : portraitOrThunk;
        if (this._wideTalk) this.primitives.endTalk();
        const spec = portrait && typeof portrait === "object" ? portrait : null;
        const portraitId = typeof portrait === "number" ? portrait : (spec?.portraitId ?? null);
        const portraitComposed = spec?.portraitComposed ?? null;
        const hasPersonPortrait = portraitId !== null || portraitComposed !== null;
        let portraitUrl = spec?.portraitUrl ?? null;
        let portraitKind = spec?.portraitKind;
        let speaker = spec?.speaker ?? null;
        if (!hasPersonPortrait && !portraitUrl && this._buildingCtx.kind >= 0) {
          portraitUrl = this._buildingCtx.artUrl ?? null;
          if (portraitUrl) portraitKind = "building";
          if (!speaker && this._buildingCtx.name) speaker = this._buildingCtx.name;
        }
        const origPutc = con!.putc;
        const raw: number[] = [];
        const sync = () => {
          const body = toSimp(codec.decode(Uint8Array.from(raw)).replace(/\{[0-9A-F]{2}\}/g, "").trim());
          const text = prefix ? (body ? `${prefix}\n${body}` : prefix) : body;
          scr.wideDialog = { text, portraitId, portraitComposed, portraitUrl, portraitKind, speaker, waiting: false };
          scr.dirty = true;
        };
        const marker = { wideTalk: true as const, onClose: () => { this.primitives.endTalk(); } };
        win?.stack?.push(marker);
        con!.putc = createEscStripper(b => { raw.push(b); sync(); });
        this._wideTalk = { origPutc, raw, portraitId, portraitComposed, portraitUrl, portraitKind, speaker, prefix, sync, marker };
        sync();
        return true;
      },
      endTalk: () => {
        if (!this._wideTalk) return false;
        const wt = this._wideTalk;
        this._wideTalk = null;
        this.c.con!.putc = wt.origPutc;
        const stack = this.c.win?.stack;
        if (stack && wt.marker) {
          const idx = stack.lastIndexOf(wt.marker);
          if (idx >= 0) stack.splice(idx, 1);
        }
        if (this.c.scr) {
          this.c.scr.wideDialog = null;
          this.c.scr.dirty = true;
        }
        return true;
      },
      clearTalk: () => {
        if (!this._wideTalk) return false;
        this._wideTalk.raw.length = 0;
        this._wideTalk.sync();
        return true;
      },
      hasActiveTalk: () => Boolean(this._wideTalk),
      getActiveTalkState: () => this._wideTalk,
      setDialog: (dialog: WideDialogState | null) => {
        if (!this.c.scr) return;
        this.c.scr.wideDialog = dialog;
        this.c.scr.dirty = true;
      },
      getDialogText: () => this.c.scr?.wideDialog?.text || "",
      attachDialogEventArt: (graphFile: string, picId: number) => {
        const scr = this.c.scr;
        if (scr && this.c.codec && scr.wideDialog) {
          scr.wideDialog.eventArtUrl = this.c.art?.graphUrl?.(graphFile, picId) ?? null;
          scr.dirty = true;
        }
      },
      promptDialog: async (opts, classicFallback) => {
        if (this.c.codec) {
          this.primitives.setDialog({
            text: opts.buildText(),
            portraitId: opts.portraitId ?? null,
            portraitUrl: opts.portraitUrl ?? null,
            portraitKind: opts.portraitKind,
            speaker: opts.speaker ?? null,
            waiting: false,
          });
          opts.beforeWait?.();
          await this.c.menu!.waitPrompt();
          this.primitives.setDialog(null);
          return;
        }
        await classicFallback();
      },
      confirmDialog: async (buildText, classicFallback) => {
        if (this.c.codec) {
          this.primitives.setDialog({ text: buildText(), portraitId: null, waiting: false });
          const yes = await this.c.menu!.yesNo();
          this.primitives.setDialog(null);
          return Boolean(yes);
        }
        return Boolean(await classicFallback());
      },
      promptNumber: async (buildText, min, max) => {
        this.primitives.setDialog({ text: buildText(), portraitId: null, waiting: false });
        const v = ((await this.c.numpad!.input(min, max)) ?? 0) & 0xffff;
        this.primitives.setDialog(null);
        return v;
      },
      openSpeakerBanner: (spec, classicFallback) => {
        if (this.c.codec) {
          this.primitives.preloadPortrait(spec.portraitId);
          this.primitives.setDialog({ text: "", portraitId: spec.portraitId, speaker: spec.speaker, waiting: false });
          return true;
        }
        classicFallback();
        return false;
      },
      saySpeakerBanner: (spec, classicFallback) => {
        if (this.c.codec) {
          this.primitives.setDialog({ text: spec.buildText(), portraitId: spec.portraitId, speaker: spec.speaker, waiting: false });
          return true;
        }
        classicFallback();
        return false;
      },
      promptCellTarget: (promptText) => {
        this.primitives.setCellPrompt(promptText);
      },
      expandCellProbes: (c: number) => [c, c - 1, c - 0x18, c - 0x19, c + 1, c + 0x18],
      closeTalkOrFallback: async () => {
        this.primitives.endTalk();
      },
      suspendTalkDuring: async (fn, reopen) => {
        const keep = this.primitives.saveTalkRaw();
        this.primitives.endTalk();
        try {
          return await fn();
        } finally {
          reopen();
          this.primitives.restoreTalkRaw(keep);
        }
      },
      reopenTalk: fn => {
        fn();
      },
      switchTalkSpeaker: modernSwitch => {
        modernSwitch();
      },
      notice: async (textOrThunk: string | (() => string), opts?: TalkPortraitSpec) => {
        const text = typeof textOrThunk === "function" ? textOrThunk() : textOrThunk;
        const noticeOpts = opts
          ? {
              portraitId: opts.portraitId,
              portraitUrl: opts.portraitUrl,
              portraitKind:
                opts.portraitKind === "person" || opts.portraitKind === "building" ? opts.portraitKind : undefined,
              speaker: opts.speaker,
            }
          : null;
        await showWideNotice(this.c, text, noticeOpts);
        return true;
      },
      selectSeaWorldTarget: async (initWX: number, initWY: number, promptText = "") => {
        const scr = this.c.scr;
        if (!(scr?._wideSeaCam && this.c.cellSel?.selectWideSeaWorld)) {
          return { handled: false, target: null };
        }
        if (promptText) this.c.cellSel.widePrompt = promptText;
        return { handled: true, target: await this.c.cellSel.selectWideSeaWorld(initWX, initWY) };
      },
      pickLandingRect: async (seaScene: SeaScene, promptText: string) => {
        return await runWideLandingRectPicker(this.c, seaScene, promptText);
      },
      showControls: async (title: string, buildControls: () => unknown[]) => {
        if (!this.c.codec) return false;
        await runDomControls(title, buildControls() as DomControlRow[]);
        return true;
      },
      setCellPrompt: (promptText: string) => {
        if (this.c.cellSel) {
          this.c.cellSel.widePrompt = promptText;
        }
      },
      createNameInput: (data: unknown) => new ModernNameInput(this.c as ModernNameInputContext, data as NameInputData),
      preloadPortrait: (faceId: number) => {
        if (this.c.art?.portraitUrl) {
          void this.c.art.loadImage(this.c.art.portraitUrl(faceId)).catch(() => {});
        }
      },
      saveTalkRaw: () => (this._wideTalk ? this._wideTalk.raw.slice() : null),
      restoreTalkRaw: (raw: number[] | null) => {
        if (raw && this._wideTalk) {
          this._wideTalk.raw.push(...raw);
          this._wideTalk.sync();
        }
      },
      showInfoLines: async buildSpec => {
        if (!this.c.codec) return null;
        const spec = buildSpec();
        return await runDomInfoLines(spec.title, spec.lines, spec.buttons, spec.imageUrl ?? null);
      },
      showStoryCard: async buildSpec => {
        if (!this.c.codec) return false;
        const spec = buildSpec();
        await runDomStoryCard(this.c.art, spec.picId, spec.text, spec.title, spec.buttonLabel);
        return true;
      },
      resolveEventArtUrl: (graphFile: string, picId: number) => {
        return this.c.codec ? (this.c.art?.graphUrl?.(graphFile, picId) ?? null) : null;
      },
      setDialogEventArtUrl: (url: string | null) => {
        if (url && this.c.scr?.wideDialog) {
          this.c.scr.wideDialog.eventArtUrl = url;
          this.c.scr.dirty = true;
        }
      },
      pickDuelMove: async (round: number, isAttack: boolean, buildLabels: () => string[]) => {
        if (!this.c.codec) return null;
        return (await runDomDuelMove(round, isAttack, buildLabels())) & 0xff;
      },
    };

    this.workbenches = createModernWorkbenches(this);
  }

  private resolveDefaultTitleTarget(): { portId: number; campaign: "uw2" | "gaiden" } {
    const bundle = this.c.saveFile?.store?.bundle;
    const slot = bundle?.autoSave ?? bundle?.slots?.find(Boolean) ?? null;
    if (slot) {
      const portId = typeof slot.summary?.portId === "number" ? slot.summary.portId : 0;
      const campaign = (slot.summary?.campaign ?? slot.state?.campaign) === "gaiden" ? "gaiden" : "uw2";
      return { portId, campaign };
    }
    return { portId: 0, campaign: "uw2" };
  }

  private async runPortTextureWarmup(
    target: { portId: number; campaign?: "uw2" | "gaiden" },
    opts?: { progressStart?: number; progressEnd?: number; finalizePipeline?: boolean; silentIfReady?: boolean },
  ): Promise<boolean> {
    if (this.c.halted || this.c.scr?.wideRenderer || !this.c.art) {
      return false;
    }
    const gen = ++this._warmupGen;
    const art = this.c.art;
    const campaign = target.campaign === "gaiden" ? "gaiden" : "uw2";
    const portId = target.portId;
    if (campaign === "gaiden") {
      void loadGaidenAssets(this.c).catch(() => null);
    }

    const pa = this.c.portAssets ?? (await this.c.portAssetsPromise);
    if (!pa || gen !== this._warmupGen || this.c.halted || this.c.scr?.wideRenderer) return false;
    const gl = getSharedHd2dRenderer();
    if (!gl?.isReady?.()) return false;

    const entries: Array<{ key: string; url: string | null | undefined }> = [];
    if (portId === GameConst.EMPTY_SLOT) {
      entries.push(
        { key: "sea_alb", url: art.sheetUrl?.("seachip") },
        { key: "sea_nrm", url: art.hdSheetNormalUrl?.("seachip") },
        { key: "sea_mat", url: art.hdSheetMatUrl?.("seachip") },
        { key: "sea_chAlb", url: art.sheetUrl?.("sea_ships") },
        { key: "sea_chNrm", url: art.hdSheetNormalUrl?.("sea_ships") },
      );
    } else {
      const p = Math.max(0, portId);
      const m = p < 100 ? p : 100;
      const hdRec = pa.hdPorts?.ports?.[m];
      const stIdx = hdRec && pa.hdPorts?.styles?.[hdRec.s] ? hdRec.s : undefined;
      const skipChars = campaign === "gaiden" && !art.hasOverlay;
      entries.push(
        ...(!skipChars
          ? [
              { key: "chAlb", url: art.sheetUrl?.("chars") },
              { key: "chNrm", url: art.hdSheetNormalUrl?.("chars") },
            ]
          : []),
        { key: "ground_alb", url: art.hdGroundAtlasUrl?.() },
        { key: "ground_nrm", url: art.hdGroundNormalUrl?.() },
        { key: "door_arrow_alb", url: art.hdDoorArrowsUrl?.() },
        { key: "door_arrow_nrm", url: art.hdDoorArrowsNormalUrl?.() },
        { key: "port_props_alb", url: art.hdPortPropsUrl?.() },
        { key: "port_props_nrm", url: art.hdPortPropsNormalUrl?.() },
        { key: "port_ships_alb", url: art.sheetUrl?.("sea_ships") },
        { key: "port_ships_nrm", url: art.hdSheetNormalUrl?.("sea_ships") },
        ...(typeof stIdx === "number"
          ? [
              { key: "bld_alb", url: art.hdBuildingUrl?.(stIdx) },
              { key: "bld_nrm", url: art.hdBuildingNormalUrl?.(stIdx) },
              { key: "bld_mat", url: art.hdBuildingMatUrl?.(stIdx) },
            ]
          : []),
      );
    }

    const missing = entries.filter(
      (e): e is { key: string; url: string } => Boolean(e.url && !gl.hasImageTex(e.key, e.url)),
    );
    const needPipeline = Boolean(opts?.finalizePipeline && !gl.isPipelineWarmed());
    if (missing.length === 0 && !needPipeline) {
      if (!opts?.silentIfReady) {
        setDomTitleWarmupStatus({ active: true, done: true, progress: 1, label: "着色器与材质已就绪" });
      }
      return true;
    }

    const nextFrame = () =>
      new Promise<void>(r => {
        if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => r());
        else setTimeout(r, 0);
      });

    const pStart = opts?.progressStart ?? 0.05;
    const pEnd = opts?.progressEnd ?? 0.94;
    const targetLabel = portId === GameConst.EMPTY_SLOT ? "海域高清材质" : "港口高清材质";

    if (missing.length > 0 && typeof art.loadGlBitmap === "function") {
      const total = missing.length;
      let uploaded = 0;
      setDomTitleWarmupStatus({
        active: true,
        progress: pStart,
        label: `正在预热${targetLabel} (0/${total})`,
      });

      // 限并发 4 解码，并通过帧队列串行上传，避免主标题掉帧
      let uploadChain = Promise.resolve();
      let cursor = 0;
      const worker = async () => {
        while (cursor < missing.length) {
          if (gen !== this._warmupGen || this.c.halted || this.c.scr?.wideRenderer) return;
          const item = missing[cursor++];
          const bm = await art.loadGlBitmap(item.url);
          if (!bm) continue;
          uploadChain = uploadChain.then(async () => {
            if (gen !== this._warmupGen || this.c.halted || this.c.scr?.wideRenderer || !gl.isReady()) {
              return;
            }
            await nextFrame();
            if (gen !== this._warmupGen || this.c.halted || this.c.scr?.wideRenderer || !gl.isReady()) {
              return;
            }
            if (gl.warmUpImageTex(item.key, bm, true, item.url)) {
              art.evictGlBitmap?.(item.url, bm);
            }
            uploaded++;
            const frac = uploaded / total;
            setDomTitleWarmupStatus({
              active: true,
              progress: pStart + (pEnd - pStart) * frac,
              label: `正在预热${targetLabel} (${uploaded}/${total})`,
            });
          });
        }
      };
      const workerCount = Math.min(4, missing.length);
      await Promise.all(Array.from({ length: workerCount }, () => worker()));
      await uploadChain;
    }

    if (gen !== this._warmupGen || this.c.halted || this.c.scr?.wideRenderer || !gl.isReady()) {
      return false;
    }

    if (needPipeline) {
      setDomTitleWarmupStatus({
        active: true,
        progress: Math.max(pEnd, 0.94),
        label: "正在预热渲染管线...",
      });
      await nextFrame();
      if (gen !== this._warmupGen || this.c.halted || this.c.scr?.wideRenderer || !gl.isReady()) {
        return false;
      }
      gl.warmUpPipeline(VIEW_W, VIEW_H);
    } else {
      gl.flush();
    }

    if (gen === this._warmupGen && !this.c.halted && !this.c.scr?.wideRenderer) {
      setDomTitleWarmupStatus({
        active: true,
        done: true,
        progress: 1,
        label: opts?.finalizePipeline ? "着色器与材质已就绪" : `${targetLabel}已就绪`,
      });
    }
    return true;
  }

  installControls(): void {
    this.c.menu = new ModernMenuSystem({
      sys: this.c.sys,
      scr: this.c.scr,
      con: this.c.con!,
      win: this.c.win!,
      gfx: this.c.gfx!,
      graph: this.c.graph!,
      codec: this.c.codec,
    });
    this.c.numpad = new ModernNumPad(this.c as NumPadContext);
    this.c.listSel = new ModernListSelect(this.c as ModernListSelectContext);
    this.c.cellSel = new ModernCellSelect(this.c as CellSelectContext);
  }

  private decodeBytes(bytes: Uint8Array): string {
    if (!this.c?.codec) return "";
    return toSimp(this.c.codec.decode(stripEscBytes(bytes)).replace(/\{[0-9A-F]{2}\}/g, "").trim());
  }

  showMessage(msgId: number, ...args: unknown[]): void {
    this.currentText = args.length ? `[#${msgId}] ${args.map(String).join(" ")}` : `[#${msgId}]`;
  }

  showDialogText(text: string): Promise<void> {
    this.currentText = text;
    return this.waitPrompt();
  }

  async waitPrompt(): Promise<void> {
    const box = document.createElement("div");
    box.className = "uw2-card uw2-dialog";
    box.innerHTML = `<div class="uw2-dialog-text"></div>`;
    (box.querySelector(".uw2-dialog-text") as HTMLElement).textContent = this.currentText;

    const next = document.createElement("div");
    next.className = "uw2-dialog-next";
    next.textContent = "▼";
    box.appendChild(next);
    this.root.appendChild(box);
    try {
      await waitDomContinue();
    } finally {
      box.remove();
    }
  }

  confirmYesNo(promptText?: string): Promise<boolean> {
    return new Promise(resolve => {
      document.body.dataset.uw2Modal = "open";
      const box = document.createElement("div");
      box.className = "uw2-card uw2-dialog";
      if (promptText || this.currentText) {
        const t = document.createElement("div");
        t.className = "uw2-dialog-text";
        t.textContent = promptText ?? this.currentText;
        box.appendChild(t);
      }

      const actions = document.createElement("div");
      actions.className = "uw2-dialog-actions";
      const btnNo = document.createElement("button");
      btnNo.className = "uw2-btn";
      btnNo.style.color = "var(--uw2-ink)";
      btnNo.textContent = "否 (Esc)";
      const btnYes = document.createElement("button");
      btnYes.className = "uw2-btn uw2-btn-primary";
      btnYes.textContent = "是 (Enter)";
      actions.append(btnNo, btnYes);
      box.appendChild(actions);

      const finish = (val: boolean) => {
        window.removeEventListener("keydown", onKey);
        box.remove();
        delete document.body.dataset.uw2Modal;
        resolve(val);
      };
      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Enter" || e.key === "y" || e.key === "Y") { e.preventDefault(); finish(true); }
        else if (e.key === "Escape" || e.key === "n" || e.key === "N") { e.preventDefault(); finish(false); }
      };
      btnYes.addEventListener("click", () => finish(true));
      btnNo.addEventListener("click", () => finish(false));
      window.addEventListener("keydown", onKey);
      this.root.appendChild(box);
      btnYes.focus();
    });
  }

  selectMenu(_x: number, _y: number, items: Uint8Array[], cancelable: number): Promise<number> {
    const labels = items.map(it => this.decodeBytes(it));
    return this.selectMenuLabels(labels, !!cancelable);
  }

  selectMenuLabels(labels: string[], cancelable = true): Promise<number> {
    return new Promise(resolve => {
      document.body.dataset.uw2Modal = "open";
      const list = document.createElement("div");
      list.className = "uw2-card uw2-menu-list";
      let focusIdx = 0;

      const btns = labels.map((lbl, idx) => {
        const b = document.createElement("button");
        b.className = "uw2-menu-item" + (idx === 0 ? " focused" : "");
        b.textContent = lbl;
        b.addEventListener("mouseenter", () => setFocus(idx));
        b.addEventListener("click", () => finish(idx));
        list.appendChild(b);
        return b;
      });

      const setFocus = (i: number) => {
        btns[focusIdx]?.classList.remove("focused");
        focusIdx = (i + btns.length) % btns.length;
        btns[focusIdx]?.classList.add("focused");
        btns[focusIdx]?.scrollIntoView({ block: "nearest" });
      };

      const finish = (val: number) => {
        window.removeEventListener("keydown", onKey);
        list.remove();
        delete document.body.dataset.uw2Modal;
        resolve(val);
      };

      const onKey = (e: KeyboardEvent) => {
        if (e.key === "ArrowDown" || e.code === "KeyS" || e.key === "s" || e.key === "S") { e.preventDefault(); setFocus(focusIdx + 1); }
        else if (e.key === "ArrowUp" || e.code === "KeyW" || e.key === "w" || e.key === "W") { e.preventDefault(); setFocus(focusIdx - 1); }
        else if (e.key === "Enter") { e.preventDefault(); finish(focusIdx); }
        else if (e.key === "Escape" && cancelable) { e.preventDefault(); finish(0xff); }
      };

      window.addEventListener("keydown", onKey);
      this.root.appendChild(list);
    });
  }

  async selectList(kind: number, count: number): Promise<number> {
    return this.c?.listSel ? this.c.listSel.select(kind, count) : -1;
  }

  inputNumber(min: number, max: number): Promise<number> {
    return new Promise(resolve => {
      document.body.dataset.uw2Modal = "open";
      const box = document.createElement("div");
      box.className = "uw2-card uw2-numpad";

      const num = document.createElement("input");
      num.type = "number";
      num.min = String(min);
      num.max = String(max);
      num.value = String(min);

      const range = document.createElement("input");
      range.type = "range";
      range.min = String(min);
      range.max = String(max);
      range.value = String(min);
      range.className = "uw2-slider";
      range.style.width = "100%";

      const sync = bindNumericDraftPair({
        input: num,
        slider: range,
        min,
        max,
        fallback: min,
        onChange: () => {},
      });

      const quick = document.createElement("div");
      quick.className = "uw2-group";
      for (const [label, val] of [["最小", min], ["一半", Math.trunc((min + max) / 2)], ["最大", max]] as const) {
        const b = document.createElement("button");
        b.className = "uw2-btn";
        b.style.color = "var(--uw2-ink)";
        b.style.borderColor = "rgba(61,40,23,0.28)";
        b.textContent = label;
        b.addEventListener("click", () => sync(val));
        quick.appendChild(b);
      }

      const actions = document.createElement("div");
      actions.className = "uw2-dialog-actions";
      const cancelBtn = document.createElement("button");
      cancelBtn.className = "uw2-btn";
      cancelBtn.style.color = "var(--uw2-ink)";
      cancelBtn.textContent = "取消";
      const okBtn = document.createElement("button");
      okBtn.className = "uw2-btn uw2-btn-primary";
      okBtn.textContent = "确认";
      actions.append(cancelBtn, okBtn);

      box.append(num, range, quick, actions);

      const finish = (v: number) => {
        window.removeEventListener("keydown", onKey);
        box.remove();
        delete document.body.dataset.uw2Modal;
        resolve(v < 0 ? 0 : v);
      };
      const cancelVal = min > 0 ? min : 0;
      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Enter") { e.preventDefault(); finish(Math.max(min, Math.min(max, Math.trunc(Number(num.value)) || 0))); }
        else if (e.key === "Escape") { e.preventDefault(); finish(cancelVal); }
      };
      cancelBtn.addEventListener("click", () => finish(cancelVal));
      okBtn.addEventListener("click", () => finish(Math.max(min, Math.min(max, Math.trunc(Number(num.value)) || 0))));
      window.addEventListener("keydown", onKey);
      this.root.appendChild(box);
      num.focus();
      num.select();
    });
  }

  inputName(opts: { title: string; defaultValue?: string; maxBytes: number; encode: (s: string) => Uint8Array }): Promise<{ status: 1 | 2 | 3; bytes?: Uint8Array }> {
    return new Promise(resolve => {
      document.body.dataset.uw2Modal = "open";
      const box = document.createElement("div");
      box.className = "uw2-card uw2-numpad";

      const title = document.createElement("div");
      title.style.fontWeight = "700";
      title.style.fontSize = "15px";
      title.textContent = opts.title;

      const inp = document.createElement("input");
      inp.type = "text";
      inp.className = "uw2-input uw2-input-block";
      inp.maxLength = 16;
      inp.value = opts.defaultValue ?? "";
      inp.placeholder = "支持直接输入简体/繁体中文或英文 (UTF-8)";

      const statusEl = document.createElement("div");
      statusEl.style.fontSize = "12px";
      statusEl.style.color = "var(--uw2-ink-muted)";

      const tryEncode = (val: string): { ok: boolean; bytes?: Uint8Array; err?: string } => {
        const trimmed = val.trim();
        if (!trimmed) return { ok: true, bytes: new Uint8Array(0) };
        try {
          const b = opts.encode(trimmed);
          if (b.length > opts.maxBytes) return { ok: false, err: `超过长度上限 (${b.length}/${opts.maxBytes} 字节)` };
          return { ok: true, bytes: b };
        } catch (e: unknown) {
          return { ok: false, err: e instanceof Error ? e.message : "输入格式无效" };
        }
      };

      const updateStatus = () => {
        const len = inp.value.trim().length;
        const r = tryEncode(inp.value);
        if (r.ok) {
          statusEl.style.color = "var(--uw2-ink-muted)";
          statusEl.textContent = `${len} / 16 字 · UTF-8`;
        } else {
          statusEl.style.color = "var(--uw2-danger)";
          statusEl.textContent = r.err ?? "输入无效";
        }
      };
      inp.addEventListener("input", updateStatus);

      const actions = document.createElement("div");
      actions.className = "uw2-dialog-actions";
      const cancelBtn = document.createElement("button");
      cancelBtn.className = "uw2-btn";
      cancelBtn.style.color = "var(--uw2-ink)";
      cancelBtn.textContent = "取消 (Esc)";
      const okBtn = document.createElement("button");
      okBtn.className = "uw2-btn uw2-btn-primary";
      okBtn.textContent = "确认 (Enter)";
      actions.append(cancelBtn, okBtn);

      box.append(title, inp, statusEl, actions);

      const finish = (res: { status: 1 | 2 | 3; bytes?: Uint8Array }) => {
        window.removeEventListener("keydown", onKey);
        box.remove();
        delete document.body.dataset.uw2Modal;
        resolve(res);
      };
      const submit = () => {
        const r = tryEncode(inp.value);
        if (!r.ok) { updateStatus(); return; }
        if (!r.bytes || r.bytes.length === 0) finish({ status: 3 });
        else finish({ status: 1, bytes: r.bytes });
      };
      const onKey = (e: KeyboardEvent) => {
        if (e.isComposing) return;
        if (e.key === "Enter") { e.preventDefault(); submit(); }
        else if (e.key === "Escape") { e.preventDefault(); finish({ status: 2 }); }
      };
      cancelBtn.addEventListener("click", () => finish({ status: 2 }));
      okBtn.addEventListener("click", submit);
      window.addEventListener("keydown", onKey);
      this.root.appendChild(box);
      updateStatus();
      inp.focus();
      inp.select();
    });
  }

  async fadeBlack(): Promise<void> { await this.c?.palette?.fadeBlack?.(); }
  async fadeToTarget(): Promise<void> { await this.c?.palette?.fadeToTarget?.(); }
  playMusic(song: number): void { this.c?.bgm?.playSong?.(song); }
  refreshPanels(): void {}
}
