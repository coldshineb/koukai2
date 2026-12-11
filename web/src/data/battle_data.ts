// 海战固定规则：海岸贴图按相邻水面方向选择，六角格按列奇偶计算邻格。
type CoastDirection = "NW" | "N" | "NE" | "W" | "E" | "SW" | "S" | "SE";
const NEIGHBOR_MASKS: Record<CoastDirection, number> = { NW: 128, N: 64, NE: 32, W: 16, E: 8, SW: 4, S: 2, SE: 1 };

export const BATTLE_COAST_TILES: readonly { waterNeighbors: readonly CoastDirection[]; tile: number }[] = [
  { waterNeighbors: ["SE"], tile: 140 },
  { waterNeighbors: ["S"], tile: 139 },
  { waterNeighbors: ["S","SE"], tile: 139 },
  { waterNeighbors: ["SW"], tile: 140 },
  { waterNeighbors: ["SW","S"], tile: 139 },
  { waterNeighbors: ["SW","S","SE"], tile: 139 },
  { waterNeighbors: ["E"], tile: 137 },
  { waterNeighbors: ["E","SE"], tile: 137 },
  { waterNeighbors: ["E","S","SE"], tile: 140 },
  { waterNeighbors: ["E","SW","S","SE"], tile: 140 },
  { waterNeighbors: ["W"], tile: 136 },
  { waterNeighbors: ["W","SW"], tile: 136 },
  { waterNeighbors: ["W","SW","S"], tile: 138 },
  { waterNeighbors: ["W","SW","S","SE"], tile: 138 },
  { waterNeighbors: ["NE"], tile: 140 },
  { waterNeighbors: ["NE","E"], tile: 137 },
  { waterNeighbors: ["NE","E","SE"], tile: 137 },
  { waterNeighbors: ["NE","E","S","SE"], tile: 140 },
  { waterNeighbors: ["NE","E","SW","S","SE"], tile: 140 },
  { waterNeighbors: ["N"], tile: 134 },
  { waterNeighbors: ["N","NE"], tile: 134 },
  { waterNeighbors: ["N","NE","E"], tile: 135 },
  { waterNeighbors: ["N","NE","E","SE"], tile: 135 },
  { waterNeighbors: ["NW"], tile: 140 },
  { waterNeighbors: ["NW","W"], tile: 136 },
  { waterNeighbors: ["NW","W","SW"], tile: 136 },
  { waterNeighbors: ["NW","W","SW","S"], tile: 138 },
  { waterNeighbors: ["NW","W","SW","S","SE"], tile: 138 },
  { waterNeighbors: ["NW","N"], tile: 134 },
  { waterNeighbors: ["NW","N","W"], tile: 133 },
  { waterNeighbors: ["NW","N","W","SW"], tile: 133 },
  { waterNeighbors: ["NW","N","NE"], tile: 134 },
  { waterNeighbors: ["NW","N","NE","E"], tile: 135 },
  { waterNeighbors: ["NW","N","NE","E","SE"], tile: 135 },
  { waterNeighbors: ["NW","N","NE","W"], tile: 133 },
  { waterNeighbors: ["NW","N","NE","W","SW"], tile: 133 },
];

export const HEX_NEIGHBORS = [
  { dx: 0, evenColumnDy: -1, oddColumnDy: -1 },
  { dx: 1, evenColumnDy: -1, oddColumnDy: 0 },
  { dx: 1, evenColumnDy: 0, oddColumnDy: 1 },
  { dx: 0, evenColumnDy: 1, oddColumnDy: 1 },
  { dx: -1, evenColumnDy: 0, oddColumnDy: 1 },
  { dx: -1, evenColumnDy: -1, oddColumnDy: 0 },
] as const;

export function battleCoastByMask(): Map<number, number> {
  return new Map(BATTLE_COAST_TILES.map(({ waterNeighbors, tile }) => [
    waterNeighbors.reduce((mask, dir) => mask | NEIGHBOR_MASKS[dir], 0), tile,
  ]));
}

// 各炮种的射程与命中系数，按炮种编号索引。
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

