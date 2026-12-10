// core/context.ts — 游戏全局上下文与港口资产共享类型契约
import type { ArtRegistry } from "../data/art_registry.ts";
import type { BGM } from "../platform/audio.ts";
import type { Font } from "../text/font.ts";
import type { Palette } from "../app/palette.ts";
import type { UserPrefs } from "../platform/prefs.ts";
import type { Screen } from "../app/screen.ts";
import type { SfxPort } from "../platform/sfx.ts";
import type { Sys } from "../platform/sys.ts";
import type { SaveFile } from "../save/savefile.ts";
import type { NameEditor } from "./controls_api.ts";
import type { IGameUI } from "./protocol.ts";
import type { PortLayoutsJson } from "../scenes/port.ts";
import type { SeaScene } from "../scenes/sea.ts";
import type { TabKeepAlive } from "../app/keep_alive.ts";
import type { Shell } from "../ui/shell.ts";
import type { GameClock } from "../game/clock.ts";
import type { SchemaJson, TextCodec } from "../data/state_data.ts";
import type { AiVars, FleetAITable } from "../game/fleetai.ts";
import type { FleetLowTables, FleetNamePool } from "../data/fleet_tables.ts";
import type { Scenario } from "../game/scenario.ts";
import type { GameState } from "../model/state.ts";
import type { TextOut } from "../text/text_out.ts";
import type { WindowStack } from "../text/window_stack.ts";
import type { CellPicker, ListPicker, MenuControl, NumberInput } from "./controls_api.ts";
import type { ColonyObjectEntry } from "../game/list_rows.ts";
import type { Graph } from "../app/graph.ts";
import type { PrintfArg } from "../text/printf.ts";

/** composeText 的输出端：与 ctx.message / ctx.printf 同参数，但只往字符串里拼 */
export interface TextSink {
  message(id: number, ...args: PrintfArg[]): void;
  printf(fmt: Uint8Array | string, ...args: PrintfArg[]): void;
  /** 原样输出一段原版字节串（到 0 为止），等价于旧的 textOut.puts */
  puts(bytes: ArrayLike<number>): void;
}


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
  availableShipTypeIds: number[][];
  cannonPrice: number[];
  [key: string]: unknown;
}

export interface PortAssetsData {
  bld2?: Record<string, unknown>;
  build?: PortAssetsBuildData;
  tavern?: { liquorPrice: number[]; fmt: Record<string, string> };
  market?: { fmt: { listCap: string; none: string } };
  bargirl?: Record<string, unknown>;
  fmt?: Record<string, string>;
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
  sea: import("../scenes/sea.ts").SeaJsonData;
  battle: import("../data/battle_data.ts").BattleJson;
  fleet: { tab: FleetAITable; names: FleetNamePool[]; dsLow: FleetLowTables; [key: string]: unknown };
  monster: unknown;
  portLayouts: PortLayoutsJson | null | undefined;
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
  newgameData?: import("../game/newgame.ts").NewGameData;
  mapNodes?: unknown;
  palette?: Palette;
  /** message / printf / puts 的字节流出口（对话框 sink / 海战讯息栏 tap） */
  textOut?: TextOut;
  /** 原版窗口栈的现代残留（只记层数；对话框标记关闭时结束对话） */
  win?: WindowStack;
  printf?: (fmt: Uint8Array | string, ...args: PrintfArg[]) => void;
  message?: (id: number, ...args: PrintfArg[]) => void;
  messageText?: (id: number, ...args: unknown[]) => string;
  /** 第 id 条消息按参数展开后的现代文本（不经过文字主控台；ui/text_util.ts formatCstrText） */
  messageString?: (id: number, ...args: PrintfArg[]) => string;
  /** 原版 printf 格式串按参数展开后的现代文本（不经过文字主控台） */
  printfString?: (fmt: Uint8Array | string, ...args: PrintfArg[]) => string;
  /** 多段 message / printf 依次拼成一段现代文本（不经过文字主控台；等价于旧的 captureConsoleText 包裹多次输出） */
  composeText?: (build: (t: TextSink) => void) => string;

  menuItems?: (id: number) => Uint8Array[];
  menu?: MenuControl;
  numpad?: NumberInput;
  listSel?: ListPicker;
  cellSel?: CellPicker;
  graph?: Graph;
  ui?: IGameUI;
  cargoUsed?: (slot: number) => number;
  nameInput?: NameEditor;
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
  clip?: [number, number, number, number];
  keepAlive?: TabKeepAlive;
  launchSeaFortressBattle?: (runner: { c: GameContext }) => Promise<number>;
  probe?: (tag: string) => void;
  _uw2PortOverrides?: unknown;
  _pendingLoadSlot?: number | "auto";
  _pendingGaidenIntro?: number | null;
  windOffset?: number;
  nameTbl?: Uint8Array;
  aiVars?: AiVars;
  scenarioMemory?: unknown;
  scenarioHost?: unknown;
  scenarioData?: {
    story?: Record<number, unknown>;
    gaidenStory?: Record<number, unknown>;
    snr?: Record<number, unknown>;
    mes?: Record<number, unknown>;
  };
  shell?: Partial<Shell>;
}
