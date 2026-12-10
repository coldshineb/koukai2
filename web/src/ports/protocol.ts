// ui/protocol.ts — 语意化 UI 与剧本宿主交互界面 (解耦业务逻辑与 640×400 / 现代高清渲染)

import type { GameContext, PortAssets } from "./context.ts";
import type { Sys } from "../platform/sys.ts";
import type { WorldMap } from "../data/worldmap.ts";
import type { Bank } from "../scenes/bank.ts";
import type { BattleInfoTarget, NavalBattle } from "../scenes/battle.ts";
import type { Buildings } from "../scenes/buildings.ts";
import type { Commands } from "../scenes/commands.ts";
import type { Duel } from "../scenes/duel.ts";
import type { Gamble } from "../scenes/gamble.ts";
import type { House } from "../scenes/house.ts";
import type { ItemShop } from "../scenes/itemshop.ts";
import type { Land } from "../scenes/land.ts";
import type { Market } from "../scenes/market.ts";
import type { Office } from "../scenes/office.ts";
import type { Palace } from "../scenes/palace.ts";
import type { PortScene } from "../scenes/port.ts";
import type { SeaScene } from "../scenes/sea.ts";
import type { ShipSlotView, StateBuffer } from "../model/schema_views.ts";
import type { NameEditor, NameInputData } from "./controls_api.ts";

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
  syncBattleAfterSubscene(redraw: () => void): void;
  /** 关掉当前的渲染器、对话框与叠加层，回到黑屏（结局 / 游戏结束 / 单挑后 / 离开标题时使用） */
  clearStage(): void;
  enterTitle(): void;
  enterPort(portScene: PortScene): void;
  enterBuilding(portScene: PortScene, kind: number, picId: number): void;
  enterSea(seaScene: SeaScene): void;
  enterDuel(duelScene: Duel): void;
  pushStage(): StageSnapshot;
  popStage(snap: StageSnapshot): void;
  syncDuelHud(duelScene: Duel): void;
  hideAllHuds(): void;
  clearOverlays(): void;
  hideDuelHud(): void;
  enterPortInterior(portScene: PortScene): Promise<void> | void;
  restoreOrEnterSea(prevStage: StageSnapshot, seaScene: PortScene | SeaScene | null | undefined): void;
  resolvePortDirection(opts: {
    key: number;
    mousePos: () => { x: number; y: number };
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
  }): number;
  initTitlePalette(): Promise<void>;
  fadeTitleIn(): Promise<void>;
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
  }): Promise<void>;
  notifySeaSalary(opts: {
    speakerIdx: number;
    paid: boolean;
    amount: number;
    msgId: number;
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
  promptDialog(
    opts: {
      buildText: () => string;
      portraitId?: number | null;
      portraitUrl?: string | null;
      portraitKind?: "person" | "building";
      speaker?: string | null;
      beforeWait?: () => void;
    },
  ): Promise<void>;
  confirmDialog(buildText: () => string): Promise<boolean>;
  openSpeakerBanner(spec: { portraitId: number; speaker: string | null }): boolean;
  saySpeakerBanner(spec: { portraitId: number | null; speaker: string | null; buildText: () => string }): boolean;
  promptCellTarget(promptText: string): void;
  expandCellProbes(c: number): number[];
  closeTalkOrFallback(): Promise<void>;
  suspendTalkDuring<T>(fn: () => Promise<T>, reopen: () => void): Promise<T>;
  reopenTalk(fn: () => void): void;
  switchTalkSpeaker(switchSpeaker: () => void): void;
  notice(textOrThunk: string | (() => string), opts?: TalkPortraitSpec): Promise<boolean>;
  selectSeaWorldTarget(
    initWX: number,
    initWY: number,
    promptText?: string,
  ): Promise<{ handled: boolean; target: { wx: number; wy: number } | null }>;
  pickLandingRect(seaScene: SeaScene, promptText: string): Promise<number | null>;
  setCellPrompt(promptText: string): void;
  createNameInput(data: NameInputData): NameEditor;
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
  pickDuelMove(isAttack: boolean): Promise<number | null>;
}

export type WorkbenchHandler<Target = unknown, T = unknown> = (target: Target) => Promise<T>;

export interface BattleCapturePick {
  index: number;
  nameBytes?: Uint8Array;
}

export interface IGameUIWorkbenches {
  runBank?: WorkbenchHandler<Bank, void>;
  runOffice?: WorkbenchHandler<Office, void>;
  runGamble?: WorkbenchHandler<Gamble, void>;
  runInn?: WorkbenchHandler<Buildings, void>;
  runChurch?: (target: Buildings, base: number) => Promise<void>;
  runFortune?: WorkbenchHandler<Buildings, void>;
  runItemShop?: WorkbenchHandler<ItemShop, void>;
  runHouse?: WorkbenchHandler<House, void>;
  runGaidenSpecialHouse?: (
    target: House,
    kind: "pirate_hq" | "miranda_home" | "wolf_lab" | "generic",
  ) => Promise<void>;
  runMarket?: WorkbenchHandler<Market, void>;
  runPalace?: WorkbenchHandler<Palace, void>;
  runShipyard?: WorkbenchHandler<Buildings, void>;
  runLeftovers?: (
    target: Buildings,
    goods: Uint8Array | number[],
    amt: Uint16Array | number[],
  ) => Promise<void>;
  runWharf?: WorkbenchHandler<Buildings, unknown>;
  runTavern?: (
    target: Buildings,
    drink: Uint8Array,
    girlA: number,
    runGamble: () => Promise<unknown>,
  ) => Promise<void>;
  runInfoHub?: (cmd: Commands, initialTab?: number) => Promise<void>;
  runFleetHub?: (cmd: Commands, initialTab?: number) => Promise<void>;
  runLordModal?: (cmd: Commands) => Promise<void>;
  runMapModal?: (
    cmd: Commands,
    opts?: {
      canDelegate?: boolean;
      onDelegatePort?: (portId: number) => void;
    },
  ) => Promise<void>;
  runOrderHub?: (cmd: Commands, items: Uint8Array[]) => Promise<void>;
  runLandHub?: (land: Land, hasDiscovery: () => boolean) => Promise<void>;
  runLandRepair?: (land: Land, slot: number, slotView: ShipSlotView) => Promise<void>;
  runLandWater?: (land: Land) => Promise<void>;
  runBattleInfo?: (buildTarget: () => BattleInfoTarget) => Promise<void>;
  runBattleTurnMenu: (
    battle: NavalBattle,
    items: Uint8Array[],
    disabledMask: number,
  ) => Promise<{ cmd: number; shipPtr?: number; inspectShipPtr?: number }>;
  runBattleSignal?: (battle: NavalBattle, cur: number) => Promise<void>;
  runBattleShipOrders?: (battle: NavalBattle, shipIdx: number) => Promise<void>;
  runBattleCaptureSelect: (
    battle: NavalBattle,
    opts: { count: number; left: number; slots: number[]; captains?: number[]; buildPrompt: () => string },
  ) => Promise<BattleCapturePick[]>;
  runTreasureChart: (
    buildSpec: () => { title: string; x: number; y: number; wm: WorldMap; st: StateBuffer; c?: GameContext },
  ) => Promise<void>;
  runBelongings?: WorkbenchHandler<Commands, void>;
  runFormation?: (cmd: Commands, title: string) => Promise<void>;
  runPersonInfo: (data: unknown, confirmLabels?: [string, string]) => Promise<boolean>;
  runSettings?: (ctx: GameContext) => Promise<void>;
  runTitleMenu: (items: Uint8Array[]) => Promise<number>;
  runNewGame: (
    opts: {
      di: number;
      prepareData: () => Promise<{ heroes: unknown[]; gaidenHeroes?: unknown[] }>;
      applySelection: (res: unknown) => Promise<number>;
    },
  ) => Promise<number>;
  runGaidenHeroIntro?: (heroId: number) => Promise<void>;
  runGaidenAlgiersVoyage?: () => Promise<void>;
  runGaidenBadEnding: (badKey: string, heroId: number, runEnding: () => Promise<void>) => Promise<boolean>;
  runGaidenVictoryEnding?: (code: number, heroId: number) => Promise<void>;
}

export interface IGameUI {
  readonly stage: IGameUIStage;
  readonly primitives: IGameUIPrimitives;
  readonly workbenches: IGameUIWorkbenches;

}

/** 取得当前界面（main.ts 在启动时设置 ctx.ui = GameUI）；没有设置时直接报错。 */
export function getUI(ctx: { ui?: IGameUI | null }): IGameUI {
  if (!ctx.ui) throw new Error("getUI: ctx.ui 未设置");
  return ctx.ui;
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
  playGaidenStageCue?(cue: import("../game/gaiden_stage.ts").GaidenStageCue): Promise<void>;
  endGaidenStage?(): void;
  discardItem?(): Promise<void>;
  refreshBuilding?(bld: number): Promise<void>;
  refreshPanels(): void;
  recalcFleetStrength(fleetAddr: number): boolean;
  resumeFleet(fleetAddr: number): boolean;
  runDuel(scenario: unknown, person: number, duelVar?: number): Promise<void>;
  triggerEnding(code: number): Promise<void>;
}
