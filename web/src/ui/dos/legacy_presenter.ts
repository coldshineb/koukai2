// ui/dos/legacy_presenter.ts — 原版 640×400 渲染管线的 IGameUI / IScenarioHost 适配器
import type {
  IGameUI,
  IGameUIPrimitives,
  IGameUIStage,
  IGameUIWorkbenches,
  IScenarioHost,
  ScenarioWindowDef,
} from "./protocol.ts";
import { GameConst } from "../../model/flags.ts";
import { NameInput } from "./nameinput.ts";

function createLegacyWorkbenches(): IGameUIWorkbenches {
  return {
    runBank: (_target, classicFallback) => classicFallback(),
    runOffice: (_target, classicFallback) => classicFallback(),
    runGamble: (_target, classicFallback) => classicFallback(),
    runInn: (_target, classicFallback) => classicFallback(),
    runChurch: (_target, _base, classicFallback) => classicFallback(),
    runFortune: (_target, classicFallback) => classicFallback(),
    runItemShop: (_target, classicFallback) => classicFallback(),
    runHouse: (_target, classicFallback) => classicFallback(),
    runGaidenSpecialHouse: (_target, _kind, classicFallback) => classicFallback(),
    runMarket: (_target, classicFallback) => classicFallback(),
    runPalace: (_target, classicFallback) => classicFallback(),
    runShipyard: (_target, classicFallback) => classicFallback(),
    runLeftovers: (_target, _goods, _amt, classicFallback) => classicFallback(),
    runWharf: (_target, classicFallback) => classicFallback(),
    runTavern: (_target, _drink, _girlA, _runGamble, classicFallback) => classicFallback(),
    runBarGirl: (_target, classicFallback) => classicFallback(),
    runInfoHub: (_target, classicFallback) => classicFallback(),
    runFleetHub: (_cmd, classicFallback) => classicFallback(),
    runModernLordModal: (_cmd, classicFallback) => classicFallback(),
    runMapModal: async () => {},
    runOrderHub: (_cmd, _items, classicFallback) => classicFallback(),
    runLandHub: (_land, _hasDiscovery, classicFallback) => classicFallback(),
    runLandRepair: (_land, _slot, _slotView, classicFallback) => classicFallback(),
    runLandWater: (_land, classicFallback) => classicFallback(),
    runBattleInfo: (_buildTarget, classicFallback) => classicFallback(),
    runBattleTurnMenu: async (_battle, _items, _disabledMask, classicFallback) => ({ cmd: await classicFallback() }),
    runBattleSignal: (_battle, _cur, classicFallback) => classicFallback(),
    runBattleShipOrders: (_battle, _shipIdx, classicFallback) => classicFallback(),
    runBattleCaptureSelect: async (_battle, _opts, classicFallback) => {
      const sel = await classicFallback();
      return sel >= 0 ? [{ index: sel }] : [];
    },
    runWorldChart: (_opts, classicFallback) => classicFallback(),
    runPortMap: (_cmd, _buildTitle, classicFallback) => classicFallback(),
    runTreasureChart: (_buildSpec, classicFallback) => classicFallback(),
    runLordInfo: (_buildSpec, classicFallback) => classicFallback(),
    runLogBook: (_buildSpec, classicFallback) => classicFallback(),
    runBelongings: (_target, classicFallback) => classicFallback(),
    runFormation: (_cmd, _title, classicFallback) => classicFallback(),
    runPersonInfo: (_data, classicFallback) => classicFallback(),
    runShipInfo: (_data, classicFallback) => classicFallback(),
    runSettings: (_ctx, classicFallback) => classicFallback(),
    runTitleMenu: (_items, classicFallback) => classicFallback(),
    runNewGame: (_opts, classicFallback) => classicFallback(),
    runGaidenOpenVideo: async () => {},
    runGaidenHeroIntro: async () => {},
    runGaidenBadEnding: async (_badKey, _heroId, runEnding) => {
      await runEnding();
      return true;
    },
    runGaidenVictoryEnding: async () => {},
  };
}

export class LegacyGameUI implements IGameUI {
  readonly c: any;
  scene: any;
  readonly stage: IGameUIStage;
  readonly primitives: IGameUIPrimitives;
  readonly workbenches: IGameUIWorkbenches;

  constructor(ctx: any, scene?: any) {
    this.c = ctx;
    this.scene = scene ?? null;

    this.stage = {
      runClassicOnly: (fn: () => void) => {
        fn();
      },
      runClassicAsync: async (fn: () => Promise<void>) => {
        await fn();
      },
      syncBattleAfterSubscene: () => {},
      enterClassicFramebuffer: () => {},
      enterTitle: () => {},
      enterPort: () => {},
      enterBuilding: () => {},
      enterSea: () => {},
      enterBattle: () => {},
      leaveBattle: () => {},
      enterDuel: () => {},
      leaveDuel: () => {},
      pushStage: () => null,
      popStage: () => {},
      syncWorldHud: () => {},
      syncBattleHud: () => {},
      syncDuelHud: () => {},
      hideAllHuds: () => {},
      drawBuildingAfter: (classicDraw: () => void) => {
        classicDraw();
      },
      applyClassicPalette: async (tableName: string) => {
        this.c.palette.setTarget(this.c.palette.table(tableName));
        await this.c.palette.fadeToTarget();
      },
      restoreClassicTimePalette: async (time: number, atSea: boolean, weather: number) => {
        this.c.palette.selectTimePalette(time, atSea, weather);
        await this.c.palette.fadeToTarget();
      },
      clearOverlays: () => {},
      hideDuelHud: () => {},
      enterPortInterior: async (_portScene, classicFallback) => {
        await classicFallback?.();
      },
      restoreOrEnterSea: () => {},
      resolvePortDirection: async ({ key, mousePos, buttons, onClassicCommand }) => {
        const { x, y } = mousePos();
        for (let i = 0; i < 12; i++) {
          const [x0, y0, x1, y1, k] = buttons[i];
          if (k !== key && !(x >= x0 && x1 >= x && y0 <= y && y1 >= y)) continue;
          if (key === 0) return 0;
          if (i < 8) return i >= 4 ? i - 3 : i + 1;
          await onClassicCommand(i - 8);
          return 0xff;
        }
        return 0xff;
      },
      stepPortWalk: async ({ key, mk, prevDi, resolveButton }) => {
        let di = prevDi;
        if (Math.abs(mk.h) > 8 || Math.abs(mk.v) > 8) {
          di = Math.abs(mk.v) < Math.abs(mk.h) ? (mk.h >= 0 ? 2 : 4) : (mk.v >= 0 ? 3 : 1);
        }
        const b = await resolveButton(key);
        if (b !== 0xff) di = b;
        return { effKey: key, di, cursorIdx: di, shouldWakeIdle: () => false };
      },
      translateSeaInput: ({ key, onClassicMapClick }) => (key === 0xff && onClassicMapClick ? onClassicMapClick() : key),
      appendClassicNavItems: (items, buildPortMoveLabel) => {
        const label = buildPortMoveLabel();
        if (!label) return false;
        items.push(label);
        return true;
      },
      initTitlePalette: async classicFade => {
        await classicFade();
      },
      fadeTitleIn: async classicFade => {
        await classicFade();
      },
      preloadTitleAssets: () => {},
      preloadPortAssets: async () => {},
      warmupPortByTarget: () => {},
      releasePortStageCaches: () => {},
      preloadBattleAssets: async () => {},
      preloadDuelAssets: async () => {},
      prepareBattleStage: () => {},
      activateBattleStage: () => {},
      deactivateBattleStage: () => {},
      releaseAllStageCaches: () => {},
      hasActiveTitleScreen: () => false,
      fadeOutTitleScreen: async () => {},
      toggleSeaAnchor: async ({ classicFallback }) => {
        await classicFallback();
      },
      notifySeaSalary: async ({ classicFallback }) => {
        await classicFallback();
      },
      autoPickSingleLanding: () => null,
    };

    this.primitives = {
      pushBuildingContext: () => () => {},
      getBuildingArtUrl: () => null,
      // 严禁在 Legacy 下求值 thunk，避免破坏原版 sys.rng 序列
      beginTalk: () => false,
      endTalk: () => false,
      clearTalk: () => false,
      hasActiveTalk: () => false,
      getActiveTalkState: () => null,
      setDialog: () => {},
      getDialogText: () => "",
      attachDialogEventArt: () => {},
      promptDialog: async (_opts, classicFallback) => {
        await classicFallback();
      },
      confirmDialog: async (_buildText, classicFallback) => Boolean(await classicFallback()),
      promptNumber: async (_buildText, _min, _max, classicFallback) => classicFallback(),
      openSpeakerBanner: (_spec, classicFallback) => {
        classicFallback();
        return false;
      },
      saySpeakerBanner: (_spec, classicFallback) => {
        classicFallback();
        return false;
      },
      promptCellTarget: (_promptText, classicDraw) => {
        classicDraw();
      },
      expandCellProbes: (c: number) => [c],
      closeTalkOrFallback: async classicClose => {
        await classicClose();
      },
      suspendTalkDuring: async fn => fn(),
      reopenTalk: () => {},
      switchTalkSpeaker: (_modernSwitch, classicClear) => {
        classicClear();
      },
      notice: async () => false,
      selectSeaWorldTarget: async () => ({ handled: false, target: null }),
      pickLandingRect: async () => null,
      showControls: async () => false,
      setCellPrompt: () => {},
      createNameInput: (data: any) => new NameInput(this.c, data),
      preloadPortrait: () => {},
      saveTalkRaw: () => null,
      restoreTalkRaw: () => {},
      showInfoLines: async () => null,
      showStoryCard: async () => false,
      resolveEventArtUrl: () => null,
      setDialogEventArtUrl: () => {},
      pickDuelMove: async () => null,
    };

    this.workbenches = createLegacyWorkbenches();
  }

  showMessage(msgId: number, ...args: unknown[]): void {
    this.c.message(msgId, ...args);
  }
  async waitPrompt(): Promise<void> {
    await this.c.menu.waitPrompt();
  }
  async confirmYesNo(): Promise<boolean> {
    return !!(await this.c.menu.yesNo());
  }
  async selectMenu(x: number, y: number, items: Uint8Array[], cancelable: number): Promise<number> {
    return this.c.menu.listMenu(x, y, items, cancelable);
  }
  async selectList(kind: number, count: number): Promise<number> {
    return this.c.listSel.select(kind, count);
  }
  async inputNumber(min: number, max: number): Promise<number> {
    return this.c.numpad.input(min, max);
  }
  async fadeBlack(): Promise<void> {
    await this.c.palette.fadeBlack();
  }
  async fadeToTarget(): Promise<void> {
    await this.c.palette.fadeToTarget();
  }
  playMusic(song: number): void {
    this.c.bgm.playSong(song);
  }
  refreshPanels(): void {
    this.scene?.panels?.();
  }
}

export function getUI(ctx: any): IGameUI {
  return ctx.ui ?? (ctx.ui = new LegacyGameUI(ctx));
}

export interface LegacyScenarioDeps {
  runDuel: (scenario: any, person: number, duelVar?: number) => Promise<void>;
  triggerEnding: (scene: any, code: number) => Promise<void>;
}

export class LegacyScenarioHost implements IScenarioHost {
  readonly c: any;
  readonly getScene: () => any;
  readonly deps: LegacyScenarioDeps;

  constructor(ctx: any, getScene: () => any, deps: LegacyScenarioDeps) {
    this.c = ctx;
    this.getScene = getScene;
    this.deps = deps;
  }
  clearWindowText(w: ScenarioWindowDef): void {
    this.c.scr.fillCols(w.textX, w.textY, w.textW, w.textH, 7);
  }
  selectWindow(w: ScenarioWindowDef, textColor: Uint8Array): void {
    const { con } = this.c;
    con.left = w.textX;
    con.right = w.textW + w.textX - 2;
    con.setCursor(w.textX, w.textY);
    this.clearWindowText(w);
    con.puts(textColor);
  }
  openWindow(id: number, w: ScenarioWindowDef): void {
    const { win } = this.c;
    if (id !== 0) win.save(w.x, w.y, w.w, w.h);
    win.frame(w.x, w.y, w.w, w.h, 0);
  }
  async closeWindow(id: number, w: ScenarioWindowDef): Promise<void> {
    if (id !== 0) await this.c.win.close();
    else this.clearWindowText(w);
  }
  drawFace(faceId: number, w: ScenarioWindowDef): void {
    this.c.kao.drawNamed(this.c.scr, faceId & 0xff, w.faceX, w.faceY);
  }
  showText(bytes: Uint8Array): void {
    this.c.con.puts(bytes);
  }
  async waitKey(): Promise<void> {
    await this.c.menu.waitPrompt();
  }
  async selectMenu(items: Uint8Array[]): Promise<number> {
    return this.c.menu.listMenu(0x3c, 0x50, items, 0);
  }
  async confirmYesNo(): Promise<boolean> {
    return !!(await this.c.menu.yesNo());
  }
  playMusic(song: number): void {
    this.c.bgm.playSong(song);
  }
  async showPicture(x: number, y: number, pic: number): Promise<void> {
    const { graph, state } = this.c;
    const name = this.c.eventFile ?? `EVENT${state.model.globals.hero + 1}.DAT`;
    const g = await graph.ensure(this.c.ASSETS, name, "event/" + name);
    g.draw(this.c.scr.fb, pic, x, y);
    this.c.scr.dirty = true;
    graph.useFile("GRAPH.DAT");
  }
  refreshPanels(): void {
    if (this.c.state.model.globals.port !== GameConst.EMPTY_SLOT) this.getScene()?.panels?.();
  }
  recalcFleetStrength(fleetAddr: number): boolean {
    const ai = this.getScene()?.ai;
    if (!ai) return false;
    ai.strength(fleetAddr);
    return true;
  }
  resumeFleet(fleetAddr: number): boolean {
    const ai = this.getScene()?.ai;
    if (!ai) return false;
    ai.resume(fleetAddr);
    return true;
  }
  async runDuel(scenario: any, person: number, duelVar?: number): Promise<void> {
    await this.deps.runDuel(scenario, person, duelVar);
  }
  async triggerEnding(code: number): Promise<void> {
    await this.deps.triggerEnding(this.getScene(), code & 0xff);
  }
}
