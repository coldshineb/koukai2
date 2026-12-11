// SeaScene 各方法组共用的类型


export interface LandSite {
  x: number;
  y: number;
}

export interface SeaPointRef {
  x: number;
  y: number;
}

export interface SeaInterpState {
  accumMs: number;
  lastWallMs: number;
  stepMs: number;
  prev: Map<number, [number, number]>;
  curr: Map<number, [number, number]>;
  pendingPrev: Map<number, [number, number]>;
  rawPrev: Map<number, [number, number]>;
  rawCurr: Map<number, [number, number]>;
  rawPendingPrev: Map<number, [number, number]>;
  seq: number;
  stepStartMs: number;
  steerSnapHero: [number, number] | null;
  rawSteerSnapHero: [number, number] | null;
}

export interface SeaStatsSummary {
  turn: number;
  prop: number;
  minDur: number;
  loadPct: number;
  sight: number;
  sightPct: number;
  crewSum: number;
  maxCrewSum: number;
  morale: number;
  water: number;
  food: number;
  lumber: number;
  ammo: number;
  daysAtSea: number;
}

export interface SeaLandInfo {
  landed: boolean;
  count: number;
  validIndices: number[];
  discoveryName: string;
}
