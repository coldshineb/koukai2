// NavalBattle 各方法组共用的类型
import type { NavalBattle } from "../battle.ts";

            // seg0:37bc (32 比特乘法, 取低 32 比特)

export interface BattleFx {
  ball: {
    vx: number;
    vy: number;
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    trail: Array<[number, number]>;
  } | null;
  impact: {
    tx: number;
    ty: number;
    lgFrame: number;
    smFrame: number;
    smOffset: number;
  } | null;
  board: {
    x: number;
    y: number;
    frame: number;
  } | null;
}

export type BattleInfoTab = "fleets" | "ships" | "otherShips";

export interface BattleInfoFleet {
  ref: number;
  admiral: number;
  own: boolean;
  role: string;
  ships: number[];
}

export interface BattleInfoTarget {
  battle: NavalBattle;
  tabSpec: { tab: BattleInfoTab; shipPtr?: number };
  data: {
    crew: number[];
    fleets: BattleInfoFleet[];
    ownShips: number[];
    otherShips: number[];
    disabled: number;
  };
}

export interface BattleCaptureShipOpts {
  skipPrompt?: boolean;
  customName?: string;
}

export enum BattleEndReason {
  Ongoing = 0,
  Nightfall = 1,
  EnemyRetreated = 2,
  PlayerRetreated = 3,
  EnemyDefeated = 4,
  PlayerDefeated = 5,
  DuelWon = 6,
  DuelLost = 7,
  Cancelled = 8,
  PlayerSurrendered = 9,
}
