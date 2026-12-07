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
import type { NameInput } from "../ui/dos/nameinput.ts";
import type { IGameUI } from "../ui/dos/protocol.ts";
import type { HdPortsJson, PortScene } from "../scenes/port.ts";
import type { SeaScene } from "../scenes/sea.ts";
import type { DuelAssets } from "../scenes/duel.ts";
import type { GameRuntime } from "./runtime.ts";
import type { TabKeepAlive } from "./keep_alive.ts";
import type { ModernShell } from "../ui/shell.ts";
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
import type { ColonyObjectEntry } from "../ui/dos/listsel.ts";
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

export interface PortAssetsBuildData {
  levels: number[][];
  typeMsg: number[];
  cannonPrice: number[];
  cannons: string[];
  materials: string[];
  figureheads: string[];
  fmt: Record<string, string>;
  [key: string]: unknown;
}

export interface PortAssetsData {
  bld2?: Record<string, unknown>;
  build?: PortAssetsBuildData;
  tavern?: { crewRoles: string[]; [key: string]: unknown };
  market?: { cats: string[]; catEnd: number[]; fmt: { listCap: string; [key: string]: string }; [key: string]: unknown };
  wharf?: Record<string, unknown>;
  shipyard?: Record<string, unknown>;
  bargirl?: Record<string, unknown>;
  fmt?: Record<string, string>;
  months?: string[];
  nations?: string[];
  goods?: string[];
  mapSkills?: string[];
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
  colony: Array<string | ColonyObjectEntry>;
  itemMes: Record<number, string> | string[];
  commands: unknown;
  worldmap: unknown;
  sea: { str: Record<string, string>; [key: string]: unknown };
  battle: { ds?: Record<string, string>; [key: string]: unknown };
  fleet: { tab: FleetAITable; names: string; dsLow?: string; [key: string]: unknown };
  duel: DuelAssets;
  monster: unknown;
  hdPorts: HdPortsJson | null | undefined;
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
  hud?: { updatePort(p: PortScene): void; updateSea?(stats: unknown): void; [key: string]: unknown };
  gfx?: Uint8Array;
  cargoUsed?: (slot: number) => number;
  nameInput?: NameInput;
  landRT?: { b8e0: number; bc18: number };
  rt?: GameClockRuntime;
  clock?: GameClock;
  events?: Scenario | null;
  persons?: number[];
  halted?: boolean;
  noEvents?: boolean;
  noFleetAI?: boolean;
  noFleets?: boolean;
  portAssets?: PortAssets;
  portAssetsPromise?: Promise<PortAssets | null>;
  saveFile?: SaveFile;
  randomParts?: number;
  innWakeSlot?: number;
  gaidenAssets?: { worldMiranda?: unknown; worldSalvador?: unknown; [key: string]: unknown };
  gaidenForceHarborCheck?: boolean;
  seaScene?: SeaScene;
  scenarioFallbackArtUrl?: string | null;
  scenarioFallbackSpeaker?: string | null;
  nodesRT?: Uint8Array | null;
  battleDS?: Uint8Array | Record<number, number> | null;
  battleMv?: Uint8Array;
  battleMv2?: Uint8Array;
  battleMv3?: Uint8Array;
  duelDSInit?: number;
  buf0c8e?: Uint8Array | null;
  clip?: [number, number, number, number];
  runtime?: GameRuntime;
  modernUI?: IGameUI;
  keepAlive?: TabKeepAlive;
  launchSeaFortressBattle?: (runner: { c: GameContext }) => Promise<number>;
  probe?: (tag: string) => void;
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
  shell?: Partial<ModernShell>;
}
