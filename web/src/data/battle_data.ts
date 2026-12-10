import { assetCstr, type AssetTextContext } from "../platform/asset_text.ts";
import { PALETTE_RAW } from "./palette_data.ts";

type HexNeighbor = { dx: number; evenColumnDy: number; oddColumnDy: number };
type FarPointer = { offset: number; segment: number };

export interface BattleSeed {
  minimapGlyphs: number[][];
  hexNeighbors: HexNeighbor[];
  initialDuelHp: number;
  initialWorkBytes: number[];
  paletteCycle: { framesBgr: [number, number, number][][]; playOrder: number[] };
  panelText: Record<string, string>;
  infoAndSignalText: Record<string, string>;
  infoCommandPointers: FarPointer[];
  battleCommandPointers: FarPointer[];
}

const NEIGHBOR_MASKS = { NW: 0x80, N: 0x40, NE: 0x20, W: 0x10, E: 8, SW: 4, S: 2, SE: 1 } as const;
export interface BattleJson {
  coastTiles: { waterNeighbors: (keyof typeof NEIGHBOR_MASKS)[]; tile: number }[];
  seed: BattleSeed;
}

export function battleCoastByMask(tiles: BattleJson["coastTiles"]): Map<number, number> {
  return new Map(tiles.map(({ waterNeighbors, tile }) => [
    waterNeighbors.reduce((mask, dir) => mask | NEIGHBOR_MASKS[dir], 0), tile,
  ]));
}

// MAIN.EXE DS:07ec / 07fc, indexed by the cannon slot's low three bits.
export const CANNON_GUNNERY = [
  { range: 0, hitScale: 0 },
  { range: 3, hitScale: 20 },
  { range: 2, hitScale: 14 },
  { range: 2, hitScale: 10 },
  { range: 5, hitScale: 10 },
  { range: 5, hitScale: 4 },
  { range: 2, hitScale: 4 },
  { range: 5, hitScale: 20 },
] as const;

export function createBattleMemory(ctx: AssetTextContext, battle?: BattleJson): Uint8Array {
  const memory = new Uint8Array(0x10000);
  if (!battle?.seed) return memory;
  const s = battle.seed;
  const view = new DataView(memory.buffer);
  const words = (at: number, values: readonly number[]) =>
    values.forEach((word, i) => view.setUint16(at + 2 * i, word, true));
  const addresses = (at: number, entries: FarPointer[]) =>
    words(at, entries.flatMap(({ offset, segment }) => [offset, segment]));
  const strings = (entries: Record<string, string>) => {
    for (const [address, value] of Object.entries(entries)) {
      memory.set(assetCstr(ctx, value), Number.parseInt(address, 16));
    }
  };
  memory.set(s.minimapGlyphs.flat(), 0x9bfe);
  words(0x9c06, s.hexNeighbors.flatMap(({ dx, evenColumnDy, oddColumnDy }) => [dx, evenColumnDy, oddColumnDy]));
  memory[0x9c2a] = s.initialDuelHp;
  memory.set(s.initialWorkBytes, 0x9c2b);
  words(0x9c2e, s.paletteCycle.framesBgr.flatMap(frame =>
    frame.map(([b, r, g]) => b | r << 4 | g << 8)));
  words(0x9c6e, s.paletteCycle.playOrder.map(i => 0x9c2e + 16 * i));
  memory.set(PALETTE_RAW.battle, 0x9c76);
  strings(s.panelText);
  strings(s.infoAndSignalText);
  addresses(0x8d36, s.infoCommandPointers);
  addresses(0x8df4, s.battleCommandPointers);
  return memory;
}
