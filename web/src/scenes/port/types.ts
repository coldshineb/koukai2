// PortScene 各方法组共用的类型
import { type CollisionRuns, type PortEntrances, type TileRun } from "../../data/bin_json.ts";

export interface GaidenExtraHouseDef {
  kStr: string;
  x: number;
  y: number;
  w: number;
  h: number;
  doorX: number;
  doorY: number;
  roadRects: Array<[number, number, number, number]>;
}

export interface BuildingRect {
  kStr: string;
  x: number;
  y: number;
  w: number;
  h: number;
  uvRect: [number, number, number, number] | null;
}

export interface ShipPlacement {
  spriteIdx: number;
  x: number;
  y: number;
  size: number;
}

export interface PropPlacement {
  propIdx: number;
  x: number;
  y: number;
  size: number;
  ground: number;
  uvRect: [number, number, number, number];
}

export interface PortLayout {
  style: number;
  tilePx: number;
  buildings: BuildingRect[];
  ships: ShipPlacement[];
  props: PropPlacement[];
}

export interface PortLayoutRecord {
  portId: number;
  styleId: number;
  entrances: PortEntrances;
  collision: CollisionRuns;
  terrainRuns: TileRun[];
  buildings: { spriteKey: string; x: number; y: number; width: number; height: number }[];
  mooredShips?: { spriteIndex: number; x: number; y: number; size: number }[];
  sceneryPlacements?: [definitionIndex: number, x: number, y: number, scale: number][];
  _baseDecoded?: Uint8Array;
  _solidDecoded?: Uint8Array;
  _groundDecoded?: Uint8Array;
  _buildings?: BuildingRect[];
  _ships?: ShipPlacement[];
  _props?: PropPlacement[];
}

export interface PortLayoutsJson {
  format: "uw2-port-layouts-v2";
  width: number;
  height: number;
  tilePx: number;
  terrainValues: ["water", "grass", "sand", "plaza"];
  runFields: ["tileCode", "length"];
  sceneryPlacementFields: ["definitionIndex", "x", "y", "scale"];
  ports: PortLayoutRecord[];
  styles: {
    atlasWidth: number;
    atlasHeight: number;
    spriteUvRects: Record<string, [number, number, number, number]>;
    baseTileCodes: Record<"water" | "grass" | "sand" | "plaza", number>;
  }[];
  propDefs?: { id: string; atlasColumn: number; atlasRow: number; baseSize: number; renderOnGround: boolean }[];
  propAtlas?: { cols: number; rows: number; cellPx: number };
}
