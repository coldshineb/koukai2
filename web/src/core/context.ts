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
  fleet: unknown;
  duel: unknown;
  monster: unknown;
  hdPorts: unknown;
}

export interface GameContext {
  scr: Screen;
  sys: Sys;
  ASSETS: string;
  state: unknown;
  initState: Uint8Array;
  _uw2InitState?: Uint8Array;
  campaign: CampaignId;
  schema: Record<string, unknown>;
  codec: unknown;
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
  clock?: unknown;
  events?: unknown;
  persons?: number[];
  halted?: boolean;
  noEvents?: boolean;
  portAssets?: PortAssets;
  saveFile?: SaveFile;
  randomParts?: number;
  innWakeSlot?: number;
  gaidenAssets?: unknown;
  gaidenForceHarborCheck?: boolean;
  seaScene?: unknown;
  scenarioFallbackArtUrl?: string | null;
  scenarioFallbackSpeaker?: string | null;
  nodesRT?: unknown;
  battleDS?: unknown;
  duelDSInit?: number;
  buf0c8e?: unknown;
  _uw2PortOverrides?: unknown;
}
