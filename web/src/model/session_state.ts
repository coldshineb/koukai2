// 现代游戏会话状态。业务字段独立于剧情虚拟机地址和存档布局。
import { createStoryProgress, type StoryProgress } from "./story/progress.ts";
export interface GameGlobals {
  options: number;
  seaSpeed: number;
  mouseSens: number;
  seaScroll: number;
  year: number;
  month: number;
  day: number;
  time: number;
  port: number;
  lastPort: number;
  dailyFlags: number;
  portFlags: number;
  windCur: number;
  weather: number;
  portViewX: number;
  portViewY: number;
  heroWinX: number;
  heroWinY: number;
  heroChap: number;
  heroSec: number;
  commonChap: number;
  commonSec: number;
  seaFlags: number;
  seaFlags2: number;
  seaViewX: number;
  seaViewY: number;
  cooldown10a6: number;
  bankQuotient: number;
  bankRem: number;
  hero: number;
  discoveryId: number;
  money: number;
}

export interface PartyState {
  daysAtSea: number;
  waterRation: number;
  foodRation: number;
  crewIds: number[];
  salaryUnits: number[];
  inventory: number[];
  gaidenExtraCrewIds: number[];
}

export interface JournalRecord {
  dateWord: number;
  type: number;
  arg4: number;
  arg6: number;
  arg8: number;
  arg10: number;
}

export interface WorldRuntime {
  story: { hero: StoryProgress; common: StoryProgress };
  pendingStoryCrew: number[];
  portNpcs: { x: number; y: number; d: number }[];
  exploration: {
    /** 每行 90 个有效地图格，末尾 6 个剧本保留位。 */
    cells: boolean[][];
    total: number;
    unreported: number;
    locationNodes: boolean[];
  };
  seaEncounters: { x: number; y: number; eventId: number }[];
  seaEncounterIndex: number;
  journal: JournalRecord[];
  gaiden: { personNameIndices: number[]; tributeTotal: number; pirateRank: number; wolfGunpowderFlag: number; endingReadyFlag: number };
}

export function createWorldRuntime(): WorldRuntime {
  return {
    story: { hero: createStoryProgress(), common: createStoryProgress() },
    pendingStoryCrew: Array(8).fill(255),
    portNpcs: Array.from({ length: 8 }, () => ({ x: 0, y: 0, d: 0 })),
    exploration: { cells: Array.from({ length: 45 }, () => Array(96).fill(false)), total: 0, unreported: 0, locationNodes: Array(768).fill(false) },
    seaEncounters: Array.from({ length: 10 }, () => ({ x: 0, y: 0, eventId: 0 })),
    seaEncounterIndex: 0,
    journal: Array.from({ length: 48 }, () => ({ dateWord: 0, type: 0, arg4: 0, arg6: 0, arg8: 0, arg10: 0 })),
    gaiden: { personNameIndices: Array(240).fill(0), tributeTotal: 0, pirateRank: 0, wolfGunpowderFlag: 0, endingReadyFlag: 0 },
  };
}

export interface SessionState {
  runtime: WorldRuntime;
  globals: GameGlobals;
  party: PartyState;
}

export function createSessionState(): SessionState {
  return {
    runtime: createWorldRuntime(),
    globals: {
      options: 0,
      seaSpeed: 0,
      mouseSens: 0,
      seaScroll: 0,
      year: 0,
      month: 0,
      day: 0,
      time: 0,
      port: 0,
      lastPort: 0,
      dailyFlags: 0,
      portFlags: 0,
      windCur: 0,
      weather: 0,
      portViewX: 0,
      portViewY: 0,
      heroWinX: 0,
      heroWinY: 0,
      heroChap: 0,
      heroSec: 0,
      commonChap: 0,
      commonSec: 0,
      seaFlags: 0,
      seaFlags2: 0,
      seaViewX: 0,
      seaViewY: 0,
      cooldown10a6: 0,
      bankQuotient: 0,
      bankRem: 0,
      hero: 0,
      discoveryId: 0,
      money: 0,
    },
    party: {
      daysAtSea: 0, waterRation: 0, foodRation: 0,
      crewIds: Array(30).fill(0),
      salaryUnits: Array(30).fill(0),
      inventory: Array(20).fill(0),
      gaidenExtraCrewIds: Array(10).fill(0),
    },
  };
}

