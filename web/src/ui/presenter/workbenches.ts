// ui/presenter/workbenches.ts — 建筑 / 各类弹窗工作台入口表
import type { IGameUIWorkbenches } from "../../ports/protocol.ts";
import { SeaFlag2 } from "../../model/flags.ts";
import type { PersonPortraitData } from "../../model/world_helpers.ts";
import { cleanText } from "../../text/text_util.ts";
import { hideDomWorldHud } from "../world_hud.ts";
import { type NewGameHeroOption, runDomNewGameSelect } from "../title_screen/new_game.ts";
import { runDomTitleMenu } from "../title_screen/menu.ts";
import { runDomBattleCaptureModal } from "../battle_hud/capture.ts";
import { runDomBattleInfoModal } from "../battle_hud/info_modal.ts";
import { runDomBattleShipOrders, runDomBattleSignal } from "../battle_hud/orders.ts";
import { runDomBattleTurnPanel } from "../battle_hud/turn.ts";
import { runDomLandHub } from "../land_modal.ts";
import { runDomLandWaterModal, runDomTreasureChartModal } from "../sea_modal.ts";
import { runDomFleetHub } from "../fleet_modal/hub.ts";
import { runDomPersonInfo } from "../fleet_modal.ts";
import { runDomInfoHub } from "../info_modal.ts";
import { runDomLordModal } from "../info_modal/lord.ts";
import { runDomOrderHub } from "../order_modal.ts";
import { runDomMapModal } from "../map_modal.ts";
import { runDomBelongings } from "../belongings_modal.ts";
import { openDomUpdateModal } from "../update_modal.ts";
import { openDomPresetModal } from "../preset_modal.ts";
import { showGaidenBadEndingCard } from "../../game/gaiden_ending.ts";
import { playGaidenAlgiersVoyage } from "../gaiden_intro_player/voyage.ts";
import { playGaidenOpenVideo } from "../gaiden_intro_player/video.ts";
import { runGaidenHeroIntro } from "../gaiden_intro_player.ts";
import { playGaidenEnding } from "../ending_player.ts";
import { runDomSettings } from "../settings_controller.ts";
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
import type { GameUI } from "../presenter.ts";
import { GAIDEN_START_PORTS, UW2_START_PORTS } from "./shared.ts";
import { NAME_CATALOG } from "../../text/name_catalog.ts";

const TITLE_MENU = ["继续航海进度", "开始新航海", "预制剧本", "设置"] as const;

export function createWorkbenches(ui: GameUI): IGameUIWorkbenches {
  const c = () => ui.c;
  return {
    runBank: (bank) => runDomBankWorkbench(bank),
    runOffice: (office) => runDomOfficeWorkbench(office),
    runGamble: (gamble) => runDomGamble(gamble),
    runInn: (b) => runDomInnWorkbench(b),
    runChurch: (b, base) => runDomChurchWorkbench(b, base),
    runFortune: (b) => runDomFortuneWorkbench(b),
    runItemShop: (shop) => runDomItemShopWorkbench(shop),
    runHouse: (house) => runDomHouseWorkbench(house),
    runGaidenSpecialHouse: (house, kind) => runDomGaidenSpecialHouse(house, kind),
    runMarket: (market) => runDomMarketWorkbench(market),
    runPalace: (palace) => runDomPalaceWorkbench(palace),
    runShipyard: (b) => runDomShipyardWorkbench(b),
    runLeftovers: (b, goods, amt) => runDomLeftoversModal(b, goods, amt),
    runWharf: (b) => runDomWharfWorkbench(b),
    runTavern: async (b, drink, girlA, runGamble) => {
      if (b.noEvent()) {
        if (girlA) {
          b.talkGirl(0x61, b.m.barmaid(0).ref);
          b.talkMessage2(0x11, b.m.heroPerson().givenName, drink);
          await b.wait();
          await b.closeTalk();
        }
        if (b.girl) await b.girlHello();
      }
      await runDomTavernWorkbench(b, drink, runGamble);
    },
    runInfoHub: (cmd, initialTab = 0) => runDomInfoHub(cmd, initialTab),
    runFleetHub: (cmd, initialTab = 0) => runDomFleetHub(cmd, initialTab),
    runLordModal: (cmd) => runDomLordModal(cmd),
    runMapModal: async (cmd, opts) => {
      await runDomMapModal(cmd, opts);
    },
    runOrderHub: async (cmd, items) => {
      const menu = c().menu!;
      for (;;) {
        menu.disabled |= cmd.orderDisabledMask();
        await menu.waitRelease();
        const action = await runDomOrderHub(cmd, items, menu.disabled);
        menu.disabled = 0;
        await menu.waitRelease();
        if (action === null || !(await cmd.orderSeaAction(action))) return;
      }
    },
    runLandHub: async (land, hasDiscovery) => {
      const discovery = Boolean(hasDiscovery());
      if (discovery) land.initDiscovery();
      else land.rt.guideCount = 0;
      land.m.globals.seaFlags2 &= ~SeaFlag2.LANDED_MASK;
      await runDomLandHub(land, discovery);
      if (!land.explorationInterrupted()) await c().palette!.fadeToTarget();
    },
    runLandWater: async (land) => {
      const adds = await runDomLandWaterModal(land.waterOptions());
      if (adds) land.applyWater(adds);
    },
    runBattleInfo: async (buildTarget) => {
      const target = buildTarget();
      if (target?.battle) {
        await runDomBattleInfoModal(target.battle, target.tabSpec, target.data);
      }
    },
    runBattleTurnMenu: async (battle, items, disabledMask) => {
      const menu = c().menu!;
      await menu.waitRelease();
      const labels = items.map(s => cleanText(s));
      const res = await runDomBattleTurnPanel(battle, labels, disabledMask);
      menu.disabled = 0;
      await menu.waitRelease();
      return res;
    },
    runBattleSignal: async (battle, cur) => {
      await runDomBattleSignal(battle, cur);
    },
    runBattleShipOrders: async (battle, shipIdx) => {
      await runDomBattleShipOrders(battle, shipIdx);
    },
    runBattleCaptureSelect: (battle, opts) => runDomBattleCaptureModal(battle, opts),
    runTreasureChart: async (buildSpec) => {
      const s = buildSpec();
      await runDomTreasureChartModal({ ...s, art: c().art, c: c() });
    },
    runBelongings: async (cmd) => {
      await runDomBelongings(cmd);
    },
    runPersonInfo: async (data, confirmLabels) => {
      const ok = Boolean(data);
      if (!ok) return false;
      const d = data as {
        personPortraitData: PersonPortraitData;
        headerLines: string[];
        stats: { label: string; val: number }[];
        detailLines: string[];
        meta?: Parameters<typeof runDomPersonInfo>[6];
      };
      return Boolean(await runDomPersonInfo(
        c().art,
        d.personPortraitData,
        d.headerLines,
        d.stats,
        d.detailLines,
        confirmLabels,
        d.meta,
      ));
    },
    runSettings: async (ctx) => {
      await runDomSettings(ctx);
    },
    runPresetScenarios: async (ctx) => {
      return await openDomPresetModal(ctx);
    },
    runTitleMenu: async () => {
      if (c().scr) {
        c().scr.wideRenderer = null;
        c().scr.dirty = true;
      }
      return await runDomTitleMenu([...TITLE_MENU], true, {
        prefs: c().prefs,
        onOpenUpdate: () => openDomUpdateModal(c()),
      });
    },
    runNewGame: async opts => {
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
        [...NAME_CATALOG.stats],
        opts.attempt < 1,
        gaidenOpts,
        (campaign, heroId) => {
          const portId = campaign === "gaiden"
            ? (GAIDEN_START_PORTS[heroId] ?? 8)
            : (UW2_START_PORTS[heroId] ?? 0);
          c().ui?.stage?.warmupPortByTarget?.({ portId, campaign });
        },
      );
      if (!res) return -1;
      await ui.stage.fadeTitleScreenToBlack?.();
      return await opts.applySelection(res);
    },
    runGaidenHeroIntro: (heroId: number) => runGaidenHeroIntro(c(), heroId),
    runGaidenAlgiersVoyage: () => playGaidenAlgiersVoyage(c()),
    runGaidenBadEnding: async (badKey, heroId, runEnding) => {
      if (await showGaidenBadEndingCard(c(), badKey, heroId)) return true;
      await runEnding();
      return true;
    },
    runGaidenVictoryEnding: (code: number, heroId: number) => playGaidenEnding(c(), code, heroId),
  };
}
