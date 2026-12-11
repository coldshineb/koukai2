// ports/context.ts — 游戏全局上下文与港口资产共享类型契约
import type { ArtRegistry } from "../data/art_registry.ts";
import type { BGM } from "../platform/audio.ts";
import type { Palette } from "../app/palette.ts";
import type { UserPrefs } from "../platform/prefs.ts";
import type { Screen } from "../renderer/screen.ts";
import type { SfxPort } from "../platform/sfx.ts";
import type { Sys } from "../platform/sys.ts";
import type { SaveStore } from "../save/store.ts";
import type { NameEditor } from "./controls_api.ts";
import type { IGameUI } from "./protocol.ts";
import type { PortLayoutsJson } from "../scenes/port.ts";
import type { SeaScene } from "../scenes/sea.ts";
import type { TabKeepAlive } from "../app/keep_alive.ts";
import type { Shell } from "../ui/shell.ts";
import type { GameClock } from "../app/clock.ts";
import type { ClimateCell, CurrentCell } from "../data/bin_json.ts";
import type { FleetView } from "../model/schema_views.ts";
import type { AiVars } from "../game/fleetai.ts";
import type { StorySession } from "../game/story/session.ts";
import type { GameState } from "../model/state.ts";
import type { NamedWorldState } from "../model/named_state.ts";
import type { TextOut } from "../text/text_out.ts";
import type { WindowStack } from "../text/window_stack.ts";
import type { CellPicker, ListPicker, MenuControl, NumberInput } from "./controls_api.ts";
import type { MainColony } from "../text/main_text.ts";
import type { PrintfArg } from "../text/printf.ts";

import type { TextSink } from "../text/messages.ts";
export type { TextSink };


export type CampaignId = "uw2" | "gaiden";

/** 场景需要从游戏时钟取得的风 / 洋流查询（由 app/clock.ts 的 GameClock 实现，场景层不直接依赖时钟类） */
export interface WindClock {
  windAt(fl: FleetView): [ClimateCell, CurrentCell];
}

export interface GameClockRuntime {
  year: number;
  month: number;
  day: number;
  time: number;
}

export interface GameOptionsView {
  readonly animate: boolean;
}

export interface PortAssets {
  wind: import("../data/bin_json.ts").WindCurJson;
  colony: MainColony[];
  itemMes: Record<number, string> | string[];
  worldmap: unknown;
  monster: import("../data/bin_json.ts").MonsterJson["encounters"];
  portLayouts: PortLayoutsJson;
}

export interface GameContext {
  scr: Screen;
  sys: Sys;
  ASSETS: string;
  state: GameState;
  initWorld: NamedWorldState;
  _uw2InitWorld: NamedWorldState;
  campaign: CampaignId;
  prefs: UserPrefs;
  art: ArtRegistry;
  names: unknown;
  bgm: BGM;
  sfx: SfxPort;
  options: GameOptionsView;
  portMove: boolean;
  mapNodePositions?: readonly { x: number; y: number }[];
  mapNodes?: readonly import("../data/bin_json.ts").MapNode[];
  palette?: Palette;
  /** message / printf / puts 的输出口（对话框 sink / 海战讯息栏 tap） */
  textOut?: TextOut;
  /** 原版窗口栈的现代残留（只记层数；对话框标记关闭时结束对话） */
  win?: WindowStack;
  printf?: (fmt: string, ...args: PrintfArg[]) => void;
  message?: (id: number, ...args: PrintfArg[]) => void;
  /** 第 id 条消息的原文（不展开参数） */
  messageText?: (id: number) => string;
  /** 第 id 条消息按参数展开后的文本 */
  messageString?: (id: number, ...args: PrintfArg[]) => string;
  /** 格式串按参数展开后的文本 */
  printfString?: (fmt: string, ...args: PrintfArg[]) => string;
  /** 多段 message / printf 依次拼成一段文本 */
  composeText?: (build: (t: TextSink) => void) => string;

  menuItems?: (id: number) => string[];
  menu?: MenuControl;
  numpad?: NumberInput;
  listSel?: ListPicker;
  cellSel?: CellPicker;
  ui?: IGameUI;
  cargoUsed?: (slot: number) => number;
  nameInput?: NameEditor;
  landRT?: { waterFound: number; guideCount: number };
  rt?: GameClockRuntime;
  clock?: GameClock;
  events?: StorySession | null;
  persons?: number[];
  halted?: boolean;
  noEvents?: boolean;
  noFleetAI?: boolean;
  noFleets?: boolean;
  portAssets?: PortAssets;
  portAssetsPromise?: Promise<PortAssets | null>;
  saveStore?: SaveStore;
  innWakeSlot?: number;
  gaidenAssets?: { worldMiranda?: unknown; worldSalvador?: unknown; [key: string]: unknown };
  gaidenForceHarborCheck?: boolean;
  seaScene?: SeaScene;
  storyFallbackArtUrl?: string | null;
  storyFallbackSpeaker?: string | null;
  duelHealthBalance?: number;
  clip?: [number, number, number, number];
  keepAlive?: TabKeepAlive;
  launchSeaFortressBattle?: (runner: { c: GameContext }) => Promise<number>;
  probe?: (tag: string) => void;
  _uw2PortOverrides?: unknown;
  _pendingLoadSlot?: number | "auto";
  /** 打开读档菜单（返回非 0 = 已读入存档）；由 main.ts 接到标题流程上，场景层不直接依赖标题 */
  openSaveMenu?: () => Promise<number>;
  _pendingGaidenIntro?: number | null;
  windSeason?: import("../data/bin_json.ts").WindSeason;
  aiVars?: AiVars;
  storyMemory?: unknown;
  storyHost?: unknown;
  storyData?: {
    story?: Record<number, unknown>;
    gaidenStory?: Record<number, unknown>;
  };
  shell?: Partial<Shell>;
}
