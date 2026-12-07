// core/context.ts — 游戏全局上下文与港口资产共享类型契约
import type { ArtRegistry } from "./art_registry.ts";
import type { BGM } from "./audio.ts";
import type { Font } from "./font.ts";
import type { Palette } from "./palette.ts";
import type { UserPrefs } from "./prefs.ts";
import type { Screen } from "./screen.ts";
import type { SfxPort } from "./sfx.ts";
import type { Sys } from "./sys.ts";
import type { Kao } from "../decoders/kao.ts";
import type { SaveFile } from "../save/savefile.ts";
import type { IGameUI } from "../ui/dos/protocol.ts";
import type { GameClock } from "../game/clock.ts";
import type { SchemaJson, TextCodec } from "../game/data.ts";
import type { AiVars, FleetAITable } from "../game/fleetai.ts";
import type { Scenario } from "../game/scenario.ts";
import type { GameState } from "../game/state.ts";
import type { TextConsole } from "../ui/dos/console.ts";
import type { WindowSystem } from "../ui/dos/window.ts";
import type { MenuSystem } from "../ui/dos/menu.ts";
import type { NumPad } from "../ui/dos/numpad.ts";
import type { ListSelect } from "../ui/dos/listsel.ts";
import type { CellSelect } from "../ui/dos/cellsel.ts";
import type { Graph } from "../ui/dos/graph.ts";
import type { PrintfArg } from "../ui/dos/printf.ts";

export type CampaignId = "uw2" | "gaiden";

export interface GameClockRuntime {
  year: number;
  month: number;
  day: number;
  time: number;
}

export interface GameOptionsView {
  readonly animate: boolean;
}

export interface PortAssetsData {
  bld2?: Record<string, unknown>;
  tavern?: Record<string, unknown>;
  market?: Record<string, unknown>;
  wharf?: Record<string, unknown>;
  shipyard?: Record<string, unknown>;
  bargirl?: Record<string, unknown>;
  fmt?: Record<string, string>;
  months?: string[];
  nations?: string[];
  goods?: string[];
  titleFame?: number[];
  buttons?: number[][];
  daysInMonth: number[];
  [key: string]: unknown;
}

export interface PortAssets {
  za: Uint8Array;
  map: Uint8Array;
  data: PortAssetsData;
  wind: Uint8Array;
  chipNo: number[];
  tilesets: number[][];
  colony: unknown;
  itemMes: Record<number, string> | string[];
  commands: unknown;
  worldmap: unknown;
  sea: unknown;
  battle: unknown;
  fleet: { tab: FleetAITable; names: string; [key: string]: unknown };
  duel: unknown;
  monster: unknown;
  hdPorts: unknown;
}

export interface GameContext {
  scr: Screen;
  sys: Sys;
  ASSETS: string;
  state: GameState;
  initState: Uint8Array;
  _uw2InitState?: Uint8Array;
  campaign: CampaignId;
  schema: SchemaJson;
  codec: TextCodec;
  prefs: UserPrefs;
  art: ArtRegistry;
  names: unknown;
  font: Font;
  bgm: BGM;
  sfx: SfxPort;
  options: GameOptionsView;
  portMove: boolean;
  palettes?: unknown;
  newgameData?: unknown;
  mapNodes?: unknown;
  palette?: Palette;
  con?: TextConsole;
  win?: WindowSystem;
  printf?: (fmt: Uint8Array | string, ...args: PrintfArg[]) => void;
  message?: (id: number, ...args: PrintfArg[]) => void;
  messageText?: (id: number, ...args: unknown[]) => string;
  menuItems?: (id: number) => Uint8Array[];
  menu?: MenuSystem;
  numpad?: NumPad;
  listSel?: ListSelect;
  cellSel?: CellSelect;
  graph?: Graph;
  kao?: Kao;
  ui?: IGameUI;
  hud?: unknown;
  rt?: GameClockRuntime;
  clock?: GameClock;
  events?: Scenario | null;
  persons?: number[];
  halted?: boolean;
  noEvents?: boolean;
  noFleetAI?: boolean;
  noFleets?: boolean;
  portAssets?: PortAssets;
  portAssetsPromise?: Promise<PortAssets>;
  saveFile?: SaveFile;
  randomParts?: number;
  innWakeSlot?: number;
  gaidenAssets?: { worldMiranda?: unknown; worldSalvador?: unknown; [key: string]: unknown };
  gaidenForceHarborCheck?: boolean;
  seaScene?: unknown;
  scenarioFallbackArtUrl?: string | null;
  scenarioFallbackSpeaker?: string | null;
  nodesRT?: unknown;
  battleDS?: Uint8Array | Record<number, number> | null;
  duelDSInit?: number;
  buf0c8e?: Uint8Array | null;
  _uw2PortOverrides?: unknown;
  _pendingLoadSlot?: number | "auto";
  _pendingGaidenIntro?: number | null;
  windOffset?: number;
  eventFile?: string;
  scenario?: number;
  flag03d5?: number;
  barColors?: [number, number];
  nameTbl?: Uint8Array;
  aiVars?: AiVars;
  scenarioMemory?: unknown;
  scenarioHost?: unknown;
  scenarioData?: {
    vm?: unknown;
    story?: Record<number, unknown>;
    gaidenStory?: Record<number, unknown>;
    snr?: Record<number, unknown>;
    mes?: Record<number, unknown>;
  };
  shell?: {
    saveModal?: { open(mode: "load" | "save"): Promise<number | "auto" | null> };
    clearNotices?: () => void;
    [key: string]: unknown;
  };
}
