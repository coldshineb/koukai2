// ui/dos/protocol.ts — 语意化 UI 与剧本宿主交互界面 (解耦业务逻辑与 640×400 / 现代高清渲染)

import type { GameContext, PortAssets } from "../../core/context.ts";
import type { Sys } from "../../core/sys.ts";
import type { WorldMap } from "../../decoders/worldmap.ts";
import type { Bank } from "../../scenes/bank.ts";
import type { BattleInfoTarget, NavalBattle } from "../../scenes/battle.ts";
import type { Buildings } from "../../scenes/buildings.ts";
import type { Commands } from "../../scenes/commands.ts";
import type { Duel } from "../../scenes/duel.ts";
import type { Gamble } from "../../scenes/gamble.ts";
import type { House } from "../../scenes/house.ts";
import type { ItemShop } from "../../scenes/itemshop.ts";
import type { Land } from "../../scenes/land.ts";
import type { Market } from "../../scenes/market.ts";
import type { Office } from "../../scenes/office.ts";
import type { Palace } from "../../scenes/palace.ts";
import type { PortScene } from "../../scenes/port.ts";
import type { SeaScene } from "../../scenes/sea.ts";
import type { ShipSlotView, StateBuffer } from "../../model/schema_views.ts";
import type { NameInput } from "./nameinput.ts";
import type { PrintfArg } from "./printf.ts";

export interface ScenarioWindowDef {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly textX: number;
  readonly textY: number;
  readonly textW: number;
  readonly textH: number;
  readonly faceX: number;
  readonly faceY: number;
}

export interface TalkPortraitSpec {
  portraitId?: number | null;
  portraitComposed?: { type: number; parts: number } | null;
  portraitUrl?: string | null;
  portraitKind?: "person" | "building";
  speaker?: string | null;
  eventArtUrl?: string | null;
}

export type TalkPortraitInput =
  | number
  | TalkPortraitSpec
  | null
  | (() => number | TalkPortraitSpec | null);

export interface WideDialogState {
  text: string;
  portraitId?: number | null;
  portraitComposed?: { type: number; parts: number } | null;
  portraitUrl?: string | null;
  portraitKind?: "person" | "building";
  speaker?: string | null;
  waiting?: boolean;
  eventArtUrl?: string | null;
}

export type StageSnapshot = unknown;

export interface IGameUIStage {
  runClassicOnly(fn: () => void): void;
  runClassicAsync(fn: () => Promise<void>): Promise<void>;
  syncBattleAfterSubscene(redraw: () => void): void;
  enterClassicFramebuffer(): void;
  enterTitle(): void;
  enterPort(portScene: PortScene): void;
  enterBuilding(portScene: PortScene, kind: number, picId: number): void;
  enterSea(seaScene: SeaScene): void;
  enterBattle(battleScene: NavalBattle): void;
  leaveBattle(): void;
  enterDuel(duelScene: Duel): void;
  leaveDuel(fallbackScene?: PortScene | SeaScene): void;
  pushStage(): StageSnapshot;
  popStage(snap: StageSnapshot): void;
  syncWorldHud(scene: PortScene): void;
  syncBattleHud(battleScene: NavalBattle): void;
  syncDuelHud(duelScene: Duel): void;
  hideAllHuds(): void;
  drawBuildingAfter(classicDraw: () => void): void;
  applyClassicPalette(tableName: string): Promise<void>;
  restoreClassicTimePalette(time: number, atSea: boolean, weather: number): Promise<void>;
  clearOverlays(): void;
  hideDuelHud(): void;
  enterPortInterior(portScene: PortScene, classicFallback?: () => Promise<void> | void): Promise<void> | void;
  restoreOrEnterSea(prevStage: StageSnapshot, seaScene: PortScene | SeaScene | null | undefined): void;
  resolvePortDirection(opts: {
    key: number;
    mousePos: () => { x: number; y: number };
    buttons: number[][];
    onClassicCommand: (cmd: number) => Promise<void>;
  }): Promise<number>;
  stepPortWalk(opts: {
    key: number;
    mk: { h: number; v: number };
    sys: Sys;
    prevDi: number;
    resolveButton: (effKey: number) => Promise<number>;
  }): Promise<{ effKey: number; di: number; cursorIdx: number; shouldWakeIdle: () => boolean }>;
  translateSeaInput(opts: {
    key: number;
    sys: Sys;
    steerFromViewPos: (vx: number, vy: number) => number;
    onClassicMapClick?: () => number;
  }): number;
  appendClassicNavItems(items: Uint8Array[], buildPortMoveLabel: () => Uint8Array | null): boolean;
  initTitlePalette(classicFade: () => Promise<void>): Promise<void>;
  fadeTitleIn(classicFade: () => Promise<void>): Promise<void>;
  preloadTitleAssets(loadPortAssets: () => Promise<PortAssets>): void;
  preloadPortAssets(portScene: PortScene, opts?: { background?: boolean }): Promise<void>;
  warmupPortByTarget?(target: { portId: number; campaign?: "uw2" | "gaiden" }): void;
  releasePortStageCaches(): void;
  preloadBattleAssets(battleScene: NavalBattle): Promise<void>;
  preloadDuelAssets(opts: { bgMode: string; hero: number; oppPortrait: number; isGaiden: boolean }): Promise<void>;
  prepareBattleStage(): void;
  activateBattleStage(battleScene: NavalBattle): void;
  deactivateBattleStage(): void;
  releaseAllStageCaches(): void;
  hasActiveTitleScreen(): boolean;
  fadeOutTitleScreen(): Promise<void>;
  toggleSeaAnchor(opts: {
    stopped: boolean;
    stopText: string;
    moveText: string;
    apply: () => void;
    classicFallback: () => Promise<void>;
  }): Promise<void>;
  notifySeaSalary(opts: {
    speakerIdx: number;
    paid: boolean;
    amount: number;
    msgId: number;
    classicFallback: () => Promise<void>;
  }): Promise<void>;
  autoPickSingleLanding(validIndices: number[]): number | null;
}

export interface IGameUIPrimitives {
  pushBuildingContext(kind: number, scene: PortScene, name: string): () => void;
  getBuildingArtUrl(kind: number, scene: PortScene): string | null;
  beginTalk(portrait?: TalkPortraitInput, prefix?: string): boolean;
  endTalk(): boolean;
  clearTalk(): boolean;
  hasActiveTalk(): boolean;
  getActiveTalkState(): unknown;
  setDialog(dialog: WideDialogState | null): void;
  getDialogText(): string;
  attachDialogEventArt(graphFile: string, picId: number): void;
  promptDialog(
    opts: {
      buildText: () => string;
      portraitId?: number | null;
      portraitUrl?: string | null;
      portraitKind?: "person" | "building";
      speaker?: string | null;
      beforeWait?: () => void;
    },
    classicFallback: () => Promise<void>,
  ): Promise<void>;
  confirmDialog(buildText: () => string, classicFallback: () => Promise<boolean>): Promise<boolean>;
  promptNumber(buildText: () => string, min: number, max: number, classicFallback: () => Promise<number>): Promise<number>;
  openSpeakerBanner(spec: { portraitId: number; speaker: string | null }, classicFallback: () => void): boolean;
  saySpeakerBanner(
    spec: { portraitId: number | null; speaker: string | null; buildText: () => string },
    classicFallback: () => void,
  ): boolean;
  promptCellTarget(promptText: string, classicDraw: () => void): void;
  expandCellProbes(c: number): number[];
  closeTalkOrFallback(classicClose: () => Promise<void>): Promise<void>;
  suspendTalkDuring<T>(fn: () => Promise<T>, reopen: () => void): Promise<T>;
  reopenTalk(fn: () => void): void;
  switchTalkSpeaker(modernSwitch: () => void, classicClear: () => void): void;
  notice(textOrThunk: string | (() => string), opts?: TalkPortraitSpec): Promise<boolean>;
  selectSeaWorldTarget(
    initWX: number,
    initWY: number,
    promptText?: string,
  ): Promise<{ handled: boolean; target: { wx: number; wy: number } | null }>;
  pickLandingRect(seaScene: SeaScene, promptText: string): Promise<number | null>;
  showControls(title: string, buildControls: () => unknown[]): Promise<boolean>;
  setCellPrompt(promptText: string): void;
  createNameInput(data: unknown): NameInput;
  preloadPortrait(faceId: number): void;
  saveTalkRaw(): number[] | null;
  restoreTalkRaw(raw: number[] | null): void;
  showInfoLines(buildSpec: () => { title: string; lines: string[]; buttons?: string[]; imageUrl?: string | null }): Promise<number | null>;
  showStoryCard(
    buildSpec: () => { picId: number | null; text: string; title?: string; buttonLabel?: string },
    opts?: { forceWhenDom?: boolean },
  ): Promise<boolean>;
  resolveEventArtUrl(graphFile: string, picId: number): string | null;
  setDialogEventArtUrl(url: string | null): void;
  pickDuelMove(round: number, isAttack: boolean, buildLabels: () => string[]): Promise<number | null>;
}

export type WorkbenchHandler<Target = unknown, T = unknown> = (target: Target, classicFallback: () => Promise<T>) => Promise<T>;

export interface BattleCapturePick {
  index: number;
  nameBytes?: Uint8Array;
}

export interface IGameUIWorkbenches {
  runBank: WorkbenchHandler<Bank, void>;
  runOffice: WorkbenchHandler<Office, void>;
  runGamble: WorkbenchHandler<Gamble, void>;
  runInn: WorkbenchHandler<Buildings, void>;
  runChurch: (target: Buildings, base: number, classicFallback: () => Promise<void>) => Promise<void>;
  runFortune: WorkbenchHandler<Buildings, void>;
  runItemShop: WorkbenchHandler<ItemShop, void>;
  runHouse: WorkbenchHandler<House, void>;
  runGaidenSpecialHouse: (
    target: House,
    kind: "pirate_hq" | "miranda_home" | "wolf_lab" | "generic",
    classicFallback: () => Promise<void>,
  ) => Promise<void>;
  runMarket: WorkbenchHandler<Market, void>;
  runPalace: WorkbenchHandler<Palace, void>;
  runShipyard: WorkbenchHandler<Buildings, void>;
  runLeftovers: (
    target: Buildings,
    goods: Uint8Array | number[],
    amt: Uint16Array | number[],
    classicFallback: () => Promise<void>,
  ) => Promise<void>;
  runWharf: WorkbenchHandler<Buildings, unknown>;
  runTavern: (
    target: Buildings,
    drink: Uint8Array,
    girlA: number,
    runGamble: () => Promise<unknown>,
    classicFallback: () => Promise<void>,
  ) => Promise<void>;
  runBarGirl: WorkbenchHandler<Buildings, void>;
  runInfoHub: (cmd: Commands, classicFallback: () => Promise<void>, initialTab?: number) => Promise<void>;
  runFleetHub: (cmd: Commands, classicFallback: () => Promise<void>, initialTab?: number) => Promise<void>;
  runModernLordModal: (cmd: Commands, classicFallback: () => Promise<void>) => Promise<void>;
  runMapModal: (
    cmd: Commands,
    opts?: {
      canDelegate?: boolean;
      onDelegatePort?: (portId: number) => void;
    },
  ) => Promise<void>;
  runOrderHub: (cmd: Commands, items: Uint8Array[], classicFallback: () => Promise<void>) => Promise<void>;
  runLandHub: (land: Land, hasDiscovery: () => boolean, classicFallback: () => Promise<void>) => Promise<void>;
  runLandRepair: (land: Land, slot: number, slotView: ShipSlotView, classicFallback: () => Promise<void>) => Promise<void>;
  runLandWater: (land: Land, classicFallback: () => Promise<void>) => Promise<void>;
  runBattleInfo: (buildTarget: () => BattleInfoTarget, classicFallback: () => Promise<void>) => Promise<void>;
  runBattleTurnMenu: (
    battle: NavalBattle,
    items: Uint8Array[],
    disabledMask: number,
    classicFallback: () => Promise<number>,
  ) => Promise<{ cmd: number; shipPtr?: number; inspectShipPtr?: number }>;
  runBattleSignal: (battle: NavalBattle, cur: number, classicFallback: () => Promise<void>) => Promise<void>;
  runBattleShipOrders: (battle: NavalBattle, shipIdx: number, classicFallback: () => Promise<void>) => Promise<void>;
  runBattleCaptureSelect: (
    battle: NavalBattle,
    opts: { count: number; left: number; slots: number[]; captains?: number[]; buildPrompt: () => string },
    classicFallback: () => Promise<number>,
  ) => Promise<BattleCapturePick[]>;
  runWorldChart: (opts: { title: string; scene: PortScene | SeaScene }, classicFallback: () => Promise<void>) => Promise<void>;
  runPortMap: (cmd: Commands, buildTitle: () => string, classicFallback: () => Promise<void>) => Promise<void>;
  runTreasureChart: (
    buildSpec: () => { title: string; x: number; y: number; wm: WorldMap; st: StateBuffer; c?: GameContext },
    classicFallback: () => Promise<void>,
  ) => Promise<void>;
  runLordInfo: (
    buildSpec: () => {
      title: string;
      headerRaw: string;
      portraitUrl: string | null;
      heroName?: string;
      bars?: number;
      gold?: number;
      moneyLines: string[];
      fameHeader: string;
      fameLines: { label: string; value: number }[];
      nations: { label: string; value: number; rawText: string }[];
    },
    classicFallback: () => Promise<void>,
  ) => Promise<void>;
  runLogBook: (
    buildSpec: () => { title: string; entries: { date: string; text: string }[] },
    classicFallback: () => Promise<void>,
  ) => Promise<void>;
  runBelongings: WorkbenchHandler<Commands, void>;
  runFormation: (cmd: Commands, title: string, classicFallback: () => Promise<void>) => Promise<void>;
  runPersonInfo: <T = void>(
    data: unknown,
    classicFallback: () => Promise<T>,
    confirmLabels?: [string, string],
  ) => Promise<T | boolean>;
  runShipInfo: (data: unknown, classicFallback: () => Promise<void>) => Promise<void>;
  runSettings: (ctx: GameContext, classicFallback: () => Promise<void>) => Promise<void>;
  runTitleMenu: (items: Uint8Array[], classicFallback: () => Promise<number>) => Promise<number>;
  runNewGame: (
    opts: {
      di: number;
      prepareData: () => Promise<{ heroes: unknown[]; gaidenHeroes?: unknown[] }>;
      applySelection: (res: unknown) => Promise<number>;
    },
    classicFallback: () => Promise<number>,
  ) => Promise<number>;
  runGaidenOpenVideo: () => Promise<void>;
  runGaidenHeroIntro: (heroId: number) => Promise<void>;
  runGaidenAlgiersVoyage?: () => Promise<void>;
  runGaidenBadEnding: (badKey: string, heroId: number, runEnding: () => Promise<void>) => Promise<boolean>;
  runGaidenVictoryEnding?: (code: number, heroId: number) => Promise<void>;
}

export interface IGameUI {
  readonly stage: IGameUIStage;
  readonly primitives: IGameUIPrimitives;
  readonly workbenches: IGameUIWorkbenches;

  showMessage(msgId: number, ...args: PrintfArg[]): void;
  waitPrompt(): Promise<void>;
  confirmYesNo(): Promise<boolean>;
  selectMenu(x: number, y: number, items: Uint8Array[], cancelable: number): Promise<number>;
  selectList(kind: number, count: number): Promise<number>;
  inputNumber(min: number, max: number): Promise<number>;
  fadeBlack(): Promise<void>;
  fadeToTarget(): Promise<void>;
  playMusic(song: number): void;
  refreshPanels(): void;
}

export interface IScenarioHost {
  openWindow(id: number, def: ScenarioWindowDef): void;
  closeWindow(id: number, def: ScenarioWindowDef): Promise<void>;
  clearWindowText(def: ScenarioWindowDef): void;
  selectWindow(def: ScenarioWindowDef, textColor: Uint8Array): void;
  drawFace(faceId: number, def: ScenarioWindowDef): void;
  showText(bytes: Uint8Array): void;
  showTextUtf8?(text: string): void;
  waitKey(): Promise<void>;
  selectMenu(items: Uint8Array[]): Promise<number>;
  selectMenuUtf8?(labels: string[]): Promise<number>;
  confirmYesNo(): Promise<boolean>;
  playMusic(song: number): void;
  playGaidenMusic?(song: number): void;
  showPicture(x: number, y: number, pic: number): Promise<void>;
  showBlackoutText?(text: string): Promise<void>;
  closeAllPictures?(): void;
  sleep?(ticks: number): Promise<void>;
  screenOp?(mode: number): Promise<void>;
  playGaidenStageCue?(cue: import("../../game/gaiden_stage.ts").GaidenStageCue): Promise<void>;
  endGaidenStage?(): void;
  discardItem?(): Promise<void>;
  refreshBuilding?(bld: number): Promise<void>;
  refreshPanels(): void;
  recalcFleetStrength(fleetAddr: number): boolean;
  resumeFleet(fleetAddr: number): boolean;
  runDuel(scenario: unknown, person: number, duelVar?: number): Promise<void>;
  triggerEnding(code: number): Promise<void>;
}
