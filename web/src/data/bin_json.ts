// data/bin_json.ts — 将原版可读化 JSON 数据无损还原为场景所需的紧凑 Uint8Array 视图
// 对应 web/assets/data/{windcur,za_dat,monster,mapnodes,worldmap,portmap}.json

export const DIRECTIONS = { N: 0, NE: 1, E: 2, SE: 3, S: 4, SW: 5, W: 6, NW: 7 } as const;
export enum WeatherHazard { None, Storm, Calm, Fog }
export enum WeatherRisk { None = 0, Overboard = 1, Hazard = 2 }
export type WindSeason = "summerWind" | "winterWind";
export interface ClimateCell { direction: number; strength: number; risk: WeatherRisk }
export interface CurrentCell { direction: number; strength: number; hazard: WeatherHazard }
type WindGrid = { direction: (keyof typeof DIRECTIONS)[][]; strength: number[][] };
export interface WindCurJson {
  format: "uw2-windcur-v2";
  rows: number;
  cols: number;
  summerWind: WindGrid & { weatherRisk: WeatherRisk[][] };
  winterWind: WindGrid & { weatherRisk: WeatherRisk[][] };
  current: WindGrid & { hazardKind: WeatherHazard[][] };
}

export const ENTRANCES = ["market", "tavern", "shipyard", "wharf", "inn", "palace",
  "guild", "house", "bank", "itemShop", "church", "fortuneTeller"] as const;
export type PortEntrances = Record<typeof ENTRANCES[number], [number, number]>;

export const SEA_ENCOUNTERS = {
  loseQuarterCrew: 0, reduceCaptainsCourage: 1, loseNonFlagshipAndCaptain: 2,
  dialogueOnly: 3, raiseFleetMorale: 4, halveNonFlagshipPropulsion: 5,
  clearFleetCargo: 6, reduceFleetMorale: 7, halveNonFlagshipDurability: 8, reduceHeroLuck: 9,
} as const;
export interface MonsterJson {
  format: "uw2-sea-encounters-v2";
  encounters: ({ x: number; y: number; event: keyof typeof SEA_ENCOUNTERS } | null)[];
}

export type SeaEncounter = NonNullable<MonsterJson["encounters"][number]>;

export interface MapNodesJson {
  format: "uw2-mapnodes-v2";
  nodes: MapNode[];
}
export interface MapNode {
  x: number;
  y: number;
  links: (number | null)[];
  costs: number[];
}

export type TileRun = number | [tileCode: number, length: number];
type WorldSector = number | TileRun[];
export interface WorldMapJson {
  format: "uw2-worldmap-rle-v2";
  sectorColumns: number;
  sectorRows: number;
  sectorWidth: number;
  sectorHeight: number;
  runFields: ["tileCode", "length"];
  /** [west-to-east band][north-to-south row][west-to-east column] */
  bands: WorldSector[][][];
}

/** A literal is one tile; a pair is a decimal tile code followed by its run length. */
function writeTileRuns(runs: TileRun[], dst: Uint8Array, start: number, size: number): void {
  let p = start;
  for (const run of runs) {
    if (typeof run === "number") {
      if (p >= start + size) throw new Error("Tile runs exceed grid size");
      dst[p++] = checkedIndex(run, 256);
    } else {
      const [tile, length] = run;
      if (!Number.isInteger(length) || length < 2 || p + length > start + size) throw new Error("Invalid tile run length");
      dst.fill(checkedIndex(tile, 256), p, p + length);
      p += length;
    }
  }
  if (p !== start + size) throw new Error(`Tile count ${p - start} does not match ${size}`);
}

export function decodeTileRuns(runs: TileRun[], size: number): Uint8Array {
  const out = new Uint8Array(size);
  writeTileRuns(runs, out, 0, size);
  return out;
}

export interface CollisionRuns {
  startsBlocked: boolean;
  runLengths: number[];
}

export function decodeCollisionRuns(runs: CollisionRuns, size: number): Uint8Array {
  const out = new Uint8Array(size);
  let p = 0, blocked = Number(runs.startsBlocked);
  for (const length of runs.runLengths) {
    if (!Number.isInteger(length) || length < 1 || p + length > size) throw new Error("Invalid collision run length");
    if (blocked) out.fill(1, p, p + length);
    p += length;
    blocked ^= 1;
  }
  if (p !== size) throw new Error(`Collision cell count ${p} does not match ${size}`);
  return out;
}

export function decodeWorldMapJson(j: WorldMapJson): Uint8Array {
  const sectorBytes = j.sectorWidth * j.sectorHeight;
  const out = new Uint8Array(j.bands.length * j.sectorRows * j.sectorColumns * sectorBytes);
  let p = 0;
  for (const band of j.bands) {
    if (band.length !== j.sectorRows) throw new Error("Invalid world sector row count");
    for (const row of band) {
      if (row.length !== j.sectorColumns) throw new Error("Invalid world sector column count");
      for (const sector of row) {
        if (typeof sector === "number") out.fill(checkedIndex(sector, 256), p, p + sectorBytes);
        else writeTileRuns(sector, out, p, sectorBytes);
        p += sectorBytes;
      }
    }
  }
  return out;
}

function checkedIndex(value: number, limit: number): number {
  if (!Number.isInteger(value) || value < 0 || value >= limit) throw new Error(`Invalid map index ${value} (limit ${limit})`);
  return value;
}
