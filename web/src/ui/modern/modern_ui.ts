// ui/modern/modern_ui.ts — 现代 16:9 DOM/CSS + HD-2D 渲染管线的 IGameUI 实现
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
import { personRawBytes, WorldConst } from "../../model/world_helpers.ts";
import { captureConsoleText, createEscStripper, stripEscBytes, toSimp } from "../text_util.ts";
import {
  getBuildingArtUrl,
  getPersonPortraitSrc,
  hasDom,
  runDomControls,
  runDomInfoLines,
  runDomLogBook,
  runDomLordInfo,
  runDomStoryCard,
  showWideNotice,
  splitLordHeader,
  waitDomContinue,
} from "../modals.ts";
import { getBuildingLabel, resolvePersonSpeakerName } from "../speaker_names.ts";
import { renderWideBuilding } from "../../renderer/building.ts";
import { renderWideTitle } from "../../renderer/title.ts";
import { hitWideCommandButton, releaseWorldRendererCaches, renderWidePort, renderWideSea } from "../../renderer/world.ts";
import { getSharedHd2dRenderer } from "../../renderer/hd2d_gl.ts";
import {
  fadeOutDomTitleScreen,
  hasActiveDomTitleScreen,
  hideDomWorldHud,
  runDomNewGameSelect,
  runDomTitleMenu,
  syncDomWorldHud,
} from "../hud.ts";
import {
  BATTLE_VIEWPORT,
  hideDomBattleHud,
  renderWideBattle,
  runDomBattleInfoModal,
  runDomBattleShipModal,
  runDomBattleShipOrders,
  runDomBattleSignal,
  syncDomBattleHud,
} from "../battle_hud.ts";
import {
  hideDomDuelHud,
  renderWideDuel,
  runDomDuelMove,
  selectGaidenDuelFighter,
  syncDomDuelHud,
} from "../duel_hud.ts";
import { runDomLandHub } from "../land_hub.ts";
import { runDomLandRepairModal, runDomLandWaterModal, runDomTreasureChartModal } from "../sea_modals.ts";
import { runDomFleetHub, runDomPersonInfo, runDomShipInfo } from "../fleet_panel.ts";
import { runDomInfoHub, runDomLordModal } from "../info_hub.ts";
import { runDomOrderHub } from "../order_hub.ts";
import { runDomMapModal, runDomWorldChartModal } from "../info_maps.ts";
import { runDomBelongings, runDomFormation } from "../info_modals.ts";
import { openDomUpdateModal } from "../update_modal.ts";
import { UI_STR } from "../strings.ts";
import { playGaidenOpenVideo, runGaidenHeroIntro } from "./gaiden_intro_player.ts";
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
  ModernCellSelect,
  ModernListSelect,
  ModernMenuSystem,
  ModernNameInput,
  ModernNumPad,
} from "./modern_controls.ts";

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
    runBank: (bank, classicFallback) => (hasDom() && c().codec ? runDomBankWorkbench(bank) : classicFallback()),
    runOffice: (office, classicFallback) => (hasDom() && c().codec ? runDomOfficeWorkbench(office) : classicFallback()),
    runGamble: (gamble, classicFallback) => (c().scr?.wideRenderer && hasDom() ? runDomGamble(gamble) : classicFallback()),
    runInn: (b, classicFallback) => (hasDom() && c().codec ? runDomInnWorkbench(b) : classicFallback()),
    runChurch: (b, base, classicFallback) => (hasDom() && c().codec ? runDomChurchWorkbench(b, base) : classicFallback()),
    runFortune: (b, classicFallback) => (hasDom() && c().codec ? runDomFortuneWorkbench(b) : classicFallback()),
    runItemShop: (shop, classicFallback) => (hasDom() && c().codec ? runDomItemShopWorkbench(shop) : classicFallback()),
    runHouse: (house, classicFallback) => (hasDom() && c().codec ? runDomHouseWorkbench(house) : classicFallback()),
    runGaidenSpecialHouse: (house, kind, classicFallback) =>
      hasDom() && c().codec ? runDomGaidenSpecialHouse(house, kind) : classicFallback(),
    runMarket: (market, classicFallback) =>
      c().scr?.wideRenderer && c().codec ? runDomMarketWorkbench(market) : classicFallback(),
    runPalace: (palace, classicFallback) => (hasDom() && c().codec ? runDomPalaceWorkbench(palace) : classicFallback()),
    runShipyard: (b, classicFallback) => (hasDom() && c().codec ? runDomShipyardWorkbench(b) : classicFallback()),
    runLeftovers: (b, goods, amt, classicFallback) =>
      c().scr?.wideRenderer && hasDom() && c().codec ? runDomLeftoversModal(b, goods, amt) : classicFallback(),
    runWharf: (b, classicFallback) => (c().scr?.wideRenderer && c().codec ? runDomWharfWorkbench(b) : classicFallback()),
    runTavern: async (b, drink, girlA, runGamble, classicFallback) => {
      if (!(hasDom() && c().scr?.wideRenderer && c().codec)) return classicFallback();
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
    runInfoHub: (cmd, classicFallback, initialTab = 0) =>
      c().scr?.wideRenderer && hasDom() && c().codec ? runDomInfoHub(cmd, initialTab) : classicFallback(),
    runFleetHub: (cmd, classicFallback, initialTab = 0) =>
      c().scr?.wideRenderer && c().codec ? runDomFleetHub(cmd, initialTab) : classicFallback(),
    runModernLordModal: (cmd, classicFallback) =>
      c().scr?.wideRenderer && hasDom() && c().codec ? runDomLordModal(cmd) : classicFallback(),
    runMapModal: async (cmd, opts) => {
      if (c().scr?.wideRenderer && hasDom() && c().codec) {
        await runDomMapModal(cmd, opts);
      }
    },
    runOrderHub: async (cmd, items, classicFallback) => {
      if (!(c().scr?.wideRenderer && hasDom())) {
        await classicFallback();
        return;
      }
      const menu = c().menu;
      for (;;) {
        menu.disabled |= cmd.orderDisabledMask();
        menu.count = items.length;
        await menu.waitRelease();
        const action = await runDomOrderHub(cmd, items, menu.disabled);
        menu.disabled = 0;
        menu.lineH = 0x10;
        c().con.bg = 0x0f;
        await menu.waitRelease();
        if (action === null || !(await cmd.orderSeaAction(action))) return;
      }
    },
    runLandHub: async (land, hasDiscovery, classicFallback) => {
      if (!(c().scr?.wideRenderer && hasDom())) {
        await classicFallback();
        return;
      }
      const discovery = Boolean(hasDiscovery());
      if (discovery) land.initDiscovery();
      else land.rt.bc18 = 0;
      land.m.globals.seaFlags2 &= ~SeaFlag2.LANDED_MASK;
      await runDomLandHub(land, discovery);
      if (!land.explorationInterrupted()) await c().palette.fadeToTarget();
    },
    runLandRepair: async (land, slot, slotView, classicFallback) => {
      if (!(c().scr?.wideRenderer && hasDom())) {
        await classicFallback();
        return;
      }
      await land.repairWide(slot, slotView, runDomLandRepairModal);
    },
    runLandWater: async (land, classicFallback) => {
      if (!(c().scr?.wideRenderer && hasDom() && c().codec)) {
        await classicFallback();
        return;
      }
      const adds = await runDomLandWaterModal(land.waterOptions());
      if (adds) land.applyWater(adds);
    },
    runBattleInfo: async (buildTarget, classicFallback) => {
      if (c().scr?.wideRenderer && c().scr?._battleHudActive && hasDom()) {
        const target = buildTarget();
        if (target?.battle) {
          await runDomBattleInfoModal(target.battle, target.tabSpec, target.data);
          return;
        }
      }
      await classicFallback();
    },
    runBattleSignal: async (battle, cur, classicFallback) => {
      if (c().scr?._battleHudActive && hasDom()) {
        await runDomBattleSignal(battle, cur);
        return;
      }
      await classicFallback();
    },
    runBattleShipOrders: async (battle, shipIdx, classicFallback) => {
      if (c().scr?._battleHudActive && hasDom()) {
        await runDomBattleShipOrders(battle, shipIdx);
        return;
      }
      await classicFallback();
    },
    runBattleCaptureSelect: async (battle, opts, classicFallback) => {
      if (!(c().scr?.wideRenderer && c().scr?._battleHudActive && hasDom())) {
        return await classicFallback();
      }
      for (;;) {
        const sel = await battle.sea.b.listSel().select(0x0e, opts.count, opts.buildPrompt());
        if (sel === -1) return -1;
        if (await runDomBattleShipModal(battle, opts.slots[sel], "俘获舰船", "capture")) return sel;
      }
    },
    runWorldChart: async ({ title, scene }, classicFallback) => {
      if (c().scr?.wideRenderer) {
        await runDomWorldChartModal(c(), title, scene);
        return;
      }
      await classicFallback();
    },
    runPortMap: async (_cmd, _buildTitle, classicFallback) => {
      await classicFallback();
    },
    runTreasureChart: async (buildSpec, classicFallback) => {
      if (c().scr?.wideRenderer && hasDom() && c().art) {
        const s = buildSpec();
        await runDomTreasureChartModal({ ...s, art: c().art });
        return;
      }
      await classicFallback();
    },
    runLordInfo: async (buildSpec, classicFallback) => {
      if (c().scr?.wideRenderer && c().codec) {
        const spec = buildSpec();
        const [moneyHeader, contribHeader] = splitLordHeader(spec.headerRaw);
        await runDomLordInfo({
          ...spec,
          title: spec.title || moneyHeader,
          moneyHeader,
          contribHeader,
        });
        return;
      }
      await classicFallback();
    },
    runLogBook: async (buildSpec, classicFallback) => {
      if (c().scr?.wideRenderer && c().codec) {
        const spec = buildSpec();
        await runDomLogBook(spec.title, spec.entries);
        return;
      }
      await classicFallback();
    },
    runBelongings: async (cmd, classicFallback) => {
      if (c().scr?.wideRenderer && hasDom() && c().codec) {
        await runDomBelongings(cmd);
        return;
      }
      await classicFallback();
    },
    runFormation: async (cmd, title, classicFallback) => {
      if (c().scr?.wideRenderer && hasDom() && c().codec) {
        const n = cmd.b.fleetShips();
        if (!n) return;
        if (n === 1) {
          await showWideNotice(c(), cmd.cap(() => c().message(0xd9)));
          return;
        }
        await runDomFormation(cmd, title);
        return;
      }
      await classicFallback();
    },
    runPersonInfo: async (data, classicFallback, confirmLabels) => {
      const ok = confirmLabels
        ? Boolean(c().scr?.wideRenderer && c().codec && hasDom() && data)
        : Boolean(hasDom() && data);
      if (ok) {
        return await runDomPersonInfo(
          c().art,
          data.personBytes,
          data.headerLines,
          data.stats,
          data.detailLines,
          confirmLabels,
          data.meta,
        );
      }
      if (!confirmLabels && c().scr?.wideRenderer && !hasDom()) {
        await c().menu.waitRelease();
        await c().menu.waitPress();
        await c().menu.waitRelease();
        return false as any;
      }
      return await classicFallback();
    },
    runShipInfo: async (data, classicFallback) => {
      if (hasDom() && data) {
        await runDomShipInfo(c().art, data.typeId, data.leftLines, data.bars, data.meta);
        return;
      }
      if (c().scr?.wideRenderer && !hasDom()) {
        await c().menu.waitRelease();
        await c().menu.waitPress();
        await c().menu.waitRelease();
        return;
      }
      await classicFallback();
    },
    runSettings: async (ctx, classicFallback) => {
      if (hasDom() && ctx?.codec) {
        await runModernSettings(ctx);
        return;
      }
      await classicFallback();
    },
    runTitleMenu: async (items, classicFallback) => {
      if (hasDom() && c().codec) {
        if (c().scr) {
          c().scr.wideRenderer = null;
          c().scr.dirty = true;
        }
        return await runDomTitleMenu([...UI_STR.titleMenu], true, {
          prefs: c().prefs,
          onOpenUpdate: () => openDomUpdateModal(c()),
        });
      }
      const { scr, art, codec, menu } = c();
      if (scr?.hdCtx && art && codec) {
        const e1 = art.graphEntry?.("GRAPH.DAT", 0x3c);
        const e2 = art.graphEntry?.("GRAPH.DAT", 0x3e);
        await Promise.all([
          e1 ? art.loadImage(`${art.baseUrl}/${e1.path}`).catch(() => {}) : null,
          e2 ? art.loadImage(`${art.baseUrl}/${e2.path}`).catch(() => {}) : null,
        ]);
        scr.wideRenderer = (c2d: CanvasRenderingContext2D, s: any) => renderWideTitle(c2d, art, s);
        scr.dirty = true;
        menu.wideAnchorCmd = -2;
        const sel = await menu.listMenu(0x18, 0x30, items.slice(0, 4), 0);
        menu.wideAnchorCmd = -1;
        return sel;
      }
      return await classicFallback();
    },
    runNewGame: async (opts, classicFallback) => {
      if (!(c().scr?.hdCtx && c().art && c().codec && hasDom())) {
        return await classicFallback();
      }
      const { gaidenHeroes, heroes } = await opts.prepareData();
      const gaidenOpts = gaidenHeroes
        ? {
            heroes: gaidenHeroes,
            onPlayVideo: () => playGaidenOpenVideo(c()),
          }
        : undefined;
      hideDomWorldHud();
      if (c().scr) {
        c().scr.wideRenderer = null;
        c().scr.dirty = true;
      }
      const res = await runDomNewGameSelect(heroes, [...UI_STR.heroStats], opts.di < 1, gaidenOpts);
      if (!res) return -1;
      return await opts.applySelection(res);
    },
    runGaidenOpenVideo: () => playGaidenOpenVideo(c()),
    runGaidenHeroIntro: (heroId: number) => runGaidenHeroIntro(c(), heroId),
    runGaidenBadEnding: async (_badKey, _heroId, runEnding) => {
      await runEnding();
      return true;
    },
  };
}

export class ModernGameUI implements IGameUI {
  readonly root: HTMLElement;
  readonly c: any;
  readonly stage: IGameUIStage;
  readonly primitives: IGameUIPrimitives;
  readonly workbenches: IGameUIWorkbenches;

  private currentText = "";
  private _wideTalk: ActiveWideTalk | null = null;
  private _buildingCtx: BuildingTalkContext = { kind: -1, name: "", artUrl: null };

  constructor(root: HTMLElement, ctx: any) {
    this.root = root;
    this.c = ctx;
    const isWide = () => Boolean(this.c.scr?.wideRenderer);

    this.stage = {
      runClassicOnly: (fn: () => void) => {
        if (!isWide()) fn();
      },
      runClassicAsync: async (fn: () => Promise<void>) => {
        if (!isWide()) await fn();
      },
      syncBattleAfterSubscene: (redraw: () => void) => {
        if (this.c.scr?._battleHudActive && hasDom()) redraw();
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
        this.c.shell?.syncInGame?.(false);
        const scr = this.c.scr;
        if (!scr) return;
        scr.wideRenderer = null;
        scr.wideDialog = null;
        if (this.c.codec) scr.clear(0);
        scr.dirty = true;
      },
      enterPort: (portScene: any) => {
        const scr = this.c.scr;
        if (!scr) return;
        scr.wideRenderer = (ctx2d: CanvasRenderingContext2D, s: any) => renderWidePort(ctx2d, s, portScene);
        scr.dirty = true;
      },
      enterBuilding: (portScene: any, kind: number, picId: number) => {
        const scr = this.c.scr;
        if (!scr) return;
        scr.wideRenderer = (ctx2d: CanvasRenderingContext2D, s: any) =>
          renderWideBuilding(ctx2d, s, portScene, kind, picId);
        scr.dirty = true;
      },
      enterSea: (seaScene: any) => {
        const scr = this.c.scr;
        if (!scr) return;
        scr.wideRenderer = (ctx2d: CanvasRenderingContext2D, s: any) => renderWideSea(ctx2d, s, seaScene);
        scr.dirty = true;
      },
      enterBattle: (battleScene: any) => {
        const scr = this.c.scr;
        if (!scr) return;
        scr._battleHudActive = hasDom();
        scr.wideRenderer = hasDom()
          ? (ctx2d: CanvasRenderingContext2D, s: any) => renderWideBattle(ctx2d, s, battleScene)
          : null;
        scr.dirty = true;
      },
      leaveBattle: () => {
        if (this.c.scr) this.c.scr._battleHudActive = false;
        hideDomBattleHud();
      },
      enterDuel: (duelScene: any) => {
        const scr = this.c.scr;
        if (!scr) return;
        scr._duelHudActive = hasDom();
        scr.wideRenderer = hasDom()
          ? (ctx2d: CanvasRenderingContext2D, s: any) => renderWideDuel(ctx2d, s, duelScene)
          : null;
        scr.dirty = true;
      },
      leaveDuel: (fallbackScene?: any) => {
        if (this.c.scr) this.c.scr._duelHudActive = false;
        hideDomDuelHud();
        if (this.c.scr) {
          this.c.scr.wideRenderer = fallbackScene
            ? (ctx2d: CanvasRenderingContext2D, s: any) => renderWideSea(ctx2d, s, fallbackScene)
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
        const s = snap as {
          wideRenderer?: any;
          battleHudActive?: boolean;
          duelHudActive?: boolean;
          battleViewport?: any;
        } | null;
        if (!scr || !s) return;
        scr.wideRenderer = s.wideRenderer ?? null;
        scr._battleHudActive = Boolean(s.battleHudActive);
        scr._duelHudActive = Boolean(s.duelHudActive);
        if (this.c.sys) this.c.sys._battleViewport = s.battleViewport ?? null;
        scr.dirty = true;
      },
      syncWorldHud: (scene: any) => {
        const portVal = scene?.m?.globals?.port ?? this.c?.state?.model?.globals?.port;
        syncDomWorldHud(scene, portVal === GameConst.EMPTY_SLOT);
      },
      syncBattleHud: (battleScene: any) => {
        syncDomBattleHud(battleScene);
      },
      syncDuelHud: (duelScene: any) => {
        syncDomDuelHud(duelScene);
      },
      hideAllHuds: () => {
        hideDomWorldHud();
        hideDomBattleHud();
        hideDomDuelHud();
      },
      drawBuildingAfter: (classicDraw: () => void) => {
        if (!this.c.scr?.wideRenderer) classicDraw();
      },
      applyClassicPalette: async (tableName: string) => {
        if (!hasDom()) {
          this.c.palette.setTarget(this.c.palette.table(tableName));
          await this.c.palette.fadeToTarget();
        }
      },
      restoreClassicTimePalette: async (time: number, atSea: boolean, weather: number) => {
        if (!hasDom()) {
          this.c.palette.selectTimePalette(time, atSea, weather);
          await this.c.palette.fadeToTarget();
        }
      },
      clearOverlays: () => {
        if (this.c.scr?.wideOverlays) this.c.scr.wideOverlays.length = 0;
      },
      hideDuelHud: () => {
        hideDomDuelHud();
      },
      enterPortInterior: async (portScene: any, classicFallback?: () => Promise<void> | void) => {
        const scr = this.c.scr;
        if (!scr || !hasDom()) {
          await classicFallback?.();
          return;
        }
        scr.wideRenderer = (ctx2d: CanvasRenderingContext2D, s: any) => renderWidePort(ctx2d, s, portScene);
        scr.dirty = true;
      },
      restoreOrEnterSea: (prevStage: StageSnapshot, seaScene: any) => {
        const prev = prevStage as { wideRenderer?: any } | null;
        if (prev?.wideRenderer) {
          this.stage.popStage(prevStage);
        } else if (seaScene) {
          this.stage.enterSea(seaScene);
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
      translateSeaInput: ({ key, sys, steerFromViewPos, onClassicMapClick }) => {
        if (isWide()) {
          if (key === 0xff && sys.mouse?.vx !== undefined) {
            sys.mouse.lastClick = null;
            return steerFromViewPos(sys.mouse.vx, sys.mouse.vy);
          }
          if (!key && sys.mouse?.lastClick) {
            const lc = sys.mouse.lastClick;
            sys.mouse.lastClick = null;
            if (performance.now() - lc.t < 600) return steerFromViewPos(lc.vx, lc.vy);
          }
          return key;
        }
        return key === 0xff && onClassicMapClick ? onClassicMapClick() : key;
      },
      appendClassicNavItems: () => false,
      initTitlePalette: async classicFade => {
        if (this.c.codec) {
          this.c.palette.cur.set(this.c.palette.target);
          this.c.palette.writeDAC();
        } else {
          await classicFade();
        }
      },
      fadeTitleIn: async classicFade => {
        if (this.c.codec) {
          this.c.palette.cur.set(this.c.palette.target);
          this.c.palette.writeDAC();
        } else {
          await classicFade();
        }
      },
      preloadTitleAssets: loadPortAssets => {
        if (!this.c.art) return;
        for (let i = 0; i < 6; i++) {
          const u = this.c.art.portraitUrl?.(i);
          if (u) this.c.art.loadImage?.(u).catch(() => {});
        }
        if (!this.c.portAssets && !this.c.portAssetsPromise) {
          this.c.portAssetsPromise = loadPortAssets()
            .then(pa => (this.c.portAssets = pa))
            .catch(() => null);
        }
      },
      preloadPortAssets: async (portScene: any, opts?: { background?: boolean }) => {
        const background = Boolean(opts?.background);
        if (!(this.c.art && this.c.prefs?.hdPortTextures !== false && (background || hasDom()))) return;
        const art = this.c.art;
        const sn = portScene?.chipSetName || "portchip_0";
        const stIdx = portScene?.hdLayout?.style;
        const gl = getSharedHd2dRenderer();
        gl?.releaseSeaTextures?.();
        art.retainPortHdStyle?.(sn, typeof stIdx === "number" ? stIdx : null);
        const needUrl = (key: string, u: string | null | undefined) => (u && !gl?.hasImageTex?.(key, u) ? u : null);
        const urls = [
          needUrl("alb", art.hdSheetUrl?.(sn)),
          needUrl("nrm", art.hdSheetNormalUrl?.(sn)),
          needUrl("mat", art.hdSheetMatUrl?.(sn)),
          needUrl("chAlb", art.hdSheetUrl?.("chars")),
          needUrl("chNrm", art.hdSheetNormalUrl?.("chars")),
          needUrl("ground_alb", art.hdGroundAtlasUrl?.()),
          needUrl("ground_nrm", art.hdGroundNormalUrl?.()),
          needUrl("door_arrow_alb", art.hdDoorArrowsUrl?.()),
          needUrl("door_arrow_nrm", art.hdDoorArrowsNormalUrl?.()),
          ...(background
            ? []
            : [
                needUrl("port_props_alb", art.hdPortPropsUrl?.()),
                needUrl("port_props_nrm", art.hdPortPropsNormalUrl?.()),
                needUrl("port_ships_alb", art.hdSheetUrl?.("sea_ships")),
                needUrl("port_ships_nrm", art.hdSheetNormalUrl?.("sea_ships")),
              ]),
          ...(typeof stIdx === "number"
            ? [
                needUrl("bld_alb", art.hdBuildingUrl?.(stIdx)),
                needUrl("bld_nrm", art.hdBuildingNormalUrl?.(stIdx)),
                needUrl("bld_mat", art.hdBuildingMatUrl?.(stIdx)),
              ]
            : []),
        ].filter(Boolean) as string[];
        if (urls.length > 0) {
          if (background) {
            void art
              .preloadUrls(urls)
              .then(() => {
                if (this.c?.scr) this.c.scr.dirty = true;
              })
              .catch(() => {});
          } else {
            await Promise.race([
              art.preloadUrls(urls).catch(() => {}),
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
            void art.preloadUrls(bannerUrls).catch(() => {});
          }
        }
      },
      releasePortStageCaches: () => {
        getSharedHd2dRenderer()?.releasePortTextures?.();
        releaseWorldRendererCaches();
        this.c.art?.retainPortHdStyle?.(null, null);
      },
      preloadBattleAssets: async () => {
        if (!(this.c.art && hasDom())) return;
        const art = this.c.art;
        const baseUrls = ["naval_battle", "battle_ships", "battle_fx_lg", "battle_fx_sm", "battle_ball", "board_fx", "dials"]
          .map(s => art.sheetUrl?.(s));
        const hdUrls =
          this.c.prefs?.hdPortTextures !== false
            ? [
                ...["battle_ships", "naval_battle", "battle_fx_lg", "battle_fx_sm", "battle_ball", "board_fx"].map(s =>
                  art.hdSheetUrl?.(s),
                ),
                art.hdBattleTerrainPropsUrl?.(),
              ]
            : [];
        const urls = [...baseUrls, ...hdUrls].filter(Boolean) as string[];
        await Promise.race([
          art.preloadUrls(urls).catch(() => {}),
          new Promise<void>(r => setTimeout(r, 2000)),
        ]);
      },
      preloadDuelAssets: async ({ bgMode, hero, oppPortrait, isGaiden }) => {
        if (!(this.c.art && hasDom())) return;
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
        const deckUrl =
          art.duelDeckUrl?.(bgMode) ?? (dm?.decks?.[bgMode] ? `${art.baseUrl}/${dm.decks[bgMode].path}` : null);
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
        if (this.c.scr && hasDom()) {
          this.c.scr._battleHudActive = true;
        }
      },
      activateBattleStage: (battleScene: any) => {
        const { scr, sys, con, codec } = this.c;
        if (!scr) return;
        if (hasDom()) {
          scr.wideRenderer = (ctx2d: CanvasRenderingContext2D, s: any) => renderWideBattle(ctx2d, s, battleScene);
          scr._battleMsg = () => battleScene._wideMsg || "";
          if (sys) sys._battleViewport = BATTLE_VIEWPORT;
          battleScene._msgRaw = [];
          battleScene._wideMsg = "";
          if (!battleScene._origBattlePutc && codec) {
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
        } else {
          scr.wideRenderer = null;
        }
        scr.dirty = true;
      },
      deactivateBattleStage: () => {
        if (this.c.scr) this.c.scr._battleHudActive = false;
        if (this.c.sys) this.c.sys._battleViewport = null;
        hideDomBattleHud();
      },
      hitCommandButton: (vx: number, vy: number) => {
        return this.c.scr?.wideRenderer ? hitWideCommandButton(vx, vy, this.c.scr) : -1;
      },
      releaseAllStageCaches: () => {
        getSharedHd2dRenderer()?.releaseAllTextures?.();
        releaseWorldRendererCaches();
        this.c.art?.retainPortHdStyle?.(null, null);
      },
      hasActiveTitleScreen: () => hasDom() && Boolean(this.c.codec) && hasActiveDomTitleScreen(),
      fadeOutTitleScreen: async () => {
        if (typeof document !== "undefined") delete document.body.dataset.uw2TitleActive;
        this.c.scr?.present?.();
        await fadeOutDomTitleScreen();
      },
      toggleSeaAnchor: async ({ stopped, stopText, moveText, apply, classicFallback }) => {
        if (isWide() && hasDom()) {
          apply();
          this.c.shell?.showToast?.(stopped ? moveText : stopText);
          return;
        }
        await classicFallback();
      },
      notifySeaSalary: async ({ speakerIdx, paid, amount, msgId, classicFallback }) => {
        if (!(isWide() && hasDom() && this.c.shell?.showNotice && this.c.codec)) {
          await classicFallback();
          return;
        }
        const m = this.c.state.model;
        const pid = speakerIdx >= 0 && speakerIdx < WorldConst.TOTAL_PERSONS ? speakerIdx : m.globals.hero;
        const text = captureConsoleText(this.c, () => this.c.message(msgId, amount)).trim()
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
        if (isWide() && hasDom() && validIndices.length === 1) return validIndices[0];
        return null;
      },
    };

    this.primitives = {
      pushBuildingContext: (kind: number, scene: any, name: string) => {
        const prev = this._buildingCtx;
        const label = name || getBuildingLabel(kind, scene) || "";
        const artUrl = hasDom() ? getBuildingArtUrl(this.c, kind, scene) : null;
        this._buildingCtx = { kind, name: label, artUrl };
        return () => {
          this._buildingCtx = prev;
        };
      },
      getBuildingArtUrl: (kind: number, scene: any) => {
        return hasDom() ? getBuildingArtUrl(this.c, kind, scene) : null;
      },
      beginTalk: (portraitOrThunk: TalkPortraitInput = null, prefix = "") => {
        const { con, scr, codec, win } = this.c;
        if (!scr?.wideRenderer || !codec) return false;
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
        const origPutc = con.putc;
        const raw: number[] = [];
        const sync = () => {
          const body = toSimp(codec.decode(Uint8Array.from(raw)).replace(/\{[0-9A-F]{2}\}/g, "").trim());
          const text = prefix ? (body ? `${prefix}\n${body}` : prefix) : body;
          scr.wideDialog = { text, portraitId, portraitComposed, portraitUrl, portraitKind, speaker, waiting: false };
          scr.dirty = true;
        };
        const marker = { wideTalk: true as const, onClose: () => { this.primitives.endTalk(); } };
        win?.stack?.push(marker);
        con.putc = createEscStripper(b => { raw.push(b); sync(); });
        this._wideTalk = { origPutc, raw, portraitId, portraitComposed, portraitUrl, portraitKind, speaker, prefix, sync, marker };
        sync();
        return true;
      },
      endTalk: () => {
        if (!this._wideTalk) return false;
        const wt = this._wideTalk;
        this._wideTalk = null;
        this.c.con.putc = wt.origPutc;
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
        if (scr?.wideRenderer && hasDom() && this.c.codec && scr.wideDialog) {
          scr.wideDialog.eventArtUrl = this.c.art?.graphUrl?.(graphFile, picId) ?? null;
          scr.dirty = true;
        }
      },
      promptDialog: async (opts, classicFallback) => {
        if (isWide() && this.c.codec) {
          this.primitives.setDialog({
            text: opts.buildText(),
            portraitId: opts.portraitId ?? null,
            portraitUrl: opts.portraitUrl ?? null,
            portraitKind: opts.portraitKind,
            speaker: opts.speaker ?? null,
            waiting: false,
          });
          opts.beforeWait?.();
          await this.c.menu.waitPrompt();
          this.primitives.setDialog(null);
          return;
        }
        await classicFallback();
      },
      confirmDialog: async (buildText, classicFallback) => {
        if (isWide() && this.c.codec) {
          this.primitives.setDialog({ text: buildText(), portraitId: null, waiting: false });
          const yes = await this.c.menu.yesNo();
          this.primitives.setDialog(null);
          return Boolean(yes);
        }
        return Boolean(await classicFallback());
      },
      promptNumber: async (buildText, min, max, classicFallback) => {
        if (isWide()) {
          this.primitives.setDialog({ text: buildText(), portraitId: null, waiting: false });
          const v = (await this.c.numpad.input(min, max)) & 0xffff;
          this.primitives.setDialog(null);
          return v;
        }
        return classicFallback();
      },
      openSpeakerBanner: (spec, classicFallback) => {
        if (isWide() && this.c.codec) {
          this.primitives.preloadPortrait(spec.portraitId);
          this.primitives.setDialog({ text: "", portraitId: spec.portraitId, speaker: spec.speaker, waiting: false });
          return true;
        }
        classicFallback();
        return false;
      },
      saySpeakerBanner: (spec, classicFallback) => {
        if (isWide() && this.c.codec) {
          this.primitives.setDialog({ text: spec.buildText(), portraitId: spec.portraitId, speaker: spec.speaker, waiting: false });
          return true;
        }
        classicFallback();
        return false;
      },
      promptCellTarget: (promptText, classicDraw) => {
        if (isWide()) this.primitives.setCellPrompt(promptText);
        else classicDraw();
      },
      expandCellProbes: (c: number) => (isWide() ? [c, c - 1, c - 0x18, c - 0x19, c + 1, c + 0x18] : [c]),
      closeTalkOrFallback: async classicClose => {
        if (isWide()) this.primitives.endTalk();
        else await classicClose();
      },
      suspendTalkDuring: async (fn, reopen) => {
        if (!isWide()) return fn();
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
        if (isWide()) fn();
      },
      switchTalkSpeaker: (modernSwitch, classicClear) => {
        if (isWide()) modernSwitch();
        else classicClear();
      },
      notice: async (textOrThunk: string | (() => string), opts?: TalkPortraitSpec) => {
        if (!(this.c.scr?.wideRenderer && hasDom())) return false;
        const text = typeof textOrThunk === "function" ? textOrThunk() : textOrThunk;
        await showWideNotice(this.c, text, opts as any);
        return true;
      },
      selectSeaWorldTarget: async (initWX: number, initWY: number, promptText = "") => {
        const scr = this.c.scr;
        if (!(scr?.wideRenderer && scr._wideSeaCam && this.c.cellSel?.selectWideSeaWorld)) {
          return { handled: false, target: null };
        }
        if (promptText) this.c.cellSel.widePrompt = promptText;
        return { handled: true, target: await this.c.cellSel.selectWideSeaWorld(initWX, initWY) };
      },
      pickLandingRect: async (seaScene: any, promptText: string) => {
        if (!this.c.scr?.wideRenderer) return null;
        return await runWideLandingRectPicker(this.c, seaScene, promptText);
      },
      showControls: async (title: string, buildControls: () => any[]) => {
        if (!(this.c.scr?.wideRenderer && this.c.codec)) return false;
        await runDomControls(title, buildControls());
        return true;
      },
      setCellPrompt: (promptText: string) => {
        if (this.c.scr?.wideRenderer && this.c.cellSel) {
          this.c.cellSel.widePrompt = promptText;
        }
      },
      createNameInput: (data: any) => new ModernNameInput(this.c, data),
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
        if (!(this.c.scr?.wideRenderer && this.c.codec && hasDom())) return null;
        const spec = buildSpec();
        return await runDomInfoLines(spec.title, spec.lines, spec.buttons, spec.imageUrl ?? null);
      },
      showStoryCard: async (buildSpec, opts) => {
        if (!(hasDom() && this.c.codec)) return false;
        if (!opts?.forceWhenDom && !(this.c.scr?.wideRenderer || this.c.scr?._battleHudActive)) return false;
        const spec = buildSpec();
        await runDomStoryCard(this.c.art, spec.picId, spec.text, spec.title, spec.buttonLabel);
        return true;
      },
      resolveEventArtUrl: (graphFile: string, picId: number) => {
        return this.c.scr?.wideRenderer && hasDom() && this.c.codec
          ? (this.c.art?.graphUrl?.(graphFile, picId) ?? null)
          : null;
      },
      setDialogEventArtUrl: (url: string | null) => {
        if (url && this.c.scr?.wideDialog) {
          this.c.scr.wideDialog.eventArtUrl = url;
          this.c.scr.dirty = true;
        }
      },
      pickDuelMove: async (round: number, isAttack: boolean, buildLabels: () => string[]) => {
        if (!(this.c.scr?.wideRenderer && hasDom() && this.c.codec)) return null;
        return (await runDomDuelMove(round, isAttack, buildLabels())) & 0xff;
      },
    };

    this.workbenches = createModernWorkbenches(this);
  }

  installControls(): void {
    this.c.menu = new ModernMenuSystem({
      sys: this.c.sys,
      scr: this.c.scr,
      con: this.c.con,
      win: this.c.win,
      gfx: this.c.gfx,
      graph: this.c.graph,
      codec: this.c.codec,
    });
    this.c.numpad = new ModernNumPad(this.c);
    this.c.listSel = new ModernListSelect(this.c);
    this.c.cellSel = new ModernCellSelect(this.c);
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
        if (e.key === "ArrowDown") { e.preventDefault(); setFocus(focusIdx + 1); }
        else if (e.key === "ArrowUp") { e.preventDefault(); setFocus(focusIdx - 1); }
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

      const sync = (v: number) => {
        const clamped = Math.max(min, Math.min(max, Math.trunc(v) || 0));
        num.value = String(clamped);
        range.value = String(clamped);
      };
      num.addEventListener("input", () => sync(Number(num.value)));
      range.addEventListener("input", () => sync(Number(range.value)));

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
      inp.maxLength = 16;
      inp.value = opts.defaultValue ?? "";
      inp.placeholder = "支持直接输入简体/繁体中文或英文 (UTF-8)";
      inp.style.width = "100%";
      inp.style.padding = "8px 12px";
      inp.style.fontSize = "16px";
      inp.style.border = "1px solid var(--uw2-gold)";
      inp.style.borderRadius = "6px";
      inp.style.background = "#fffdf6";
      inp.style.color = "var(--uw2-ink)";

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
        } catch (e: any) {
          return { ok: false, err: e?.message || "输入格式无效" };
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
