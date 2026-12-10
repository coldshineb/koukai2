// decoders/bin_json.ts — 将原版可读化 JSON 数据无损还原为场景所需的紧凑 Uint8Array 视图
// 对应 web/assets/data/{windcur,za_dat,monster,mapnodes,worldmap,portmap}.json

const DIRECTIONS = { N: 0, NE: 1, E: 2, SE: 3, S: 4, SW: 5, W: 6, NW: 7 } as const;
type WindGrid = { direction: (keyof typeof DIRECTIONS)[][]; strength: number[][] };
export interface WindCurJson {
  format: "uw2-windcur-v2";
  rows: number;
  cols: number;
  summerWind: WindGrid & { weatherBits: number[][] };
  winterWind: WindGrid & { weatherBits: number[][] };
  current: WindGrid & { reservedBits: number[][] };
}

const ENTRANCES = ["market", "tavern", "shipyard", "wharf", "inn", "palace",
  "guild", "house", "bank", "itemShop", "church", "fortuneTeller"] as const;
export type PortEntrances = Record<typeof ENTRANCES[number], [number, number]>;

export interface ZaDatJson {
  format: "uw2-za-v2";
  ports: PortEntrances[];
}

export interface ZaOverlay {
  format: "uw2-za-overlay-v1";
  count: number;
  ports: Record<string, Partial<PortEntrances>>;
}

export interface PortMapOverlay {
  format: "uw2-portmap-overlay-v1";
  count: number;
  w: number;
  h: number;
  tileFields: ["x", "y", "tile"];
  ports: Record<string, [number, number, number][]>;
}

const SEA_ENCOUNTERS = {
  loseQuarterCrew: 0, reduceCaptainsCourage: 1, loseNonFlagshipAndCaptain: 2,
  dialogueOnly: 3, raiseFleetMorale: 4, halveNonFlagshipPropulsion: 5,
  clearFleetCargo: 6, reduceFleetMorale: 7, halveNonFlagshipDurability: 8, reduceHeroLuck: 9,
} as const;
export interface MonsterJson {
  format: "uw2-sea-encounters-v2";
  encounters: ({ x: number; y: number; event: keyof typeof SEA_ENCOUNTERS } | null)[];
}

export interface PortChipJson {
  format: "uw2-portchip-v2";
  collisionLimitsByTileset: { reserved: number; rightBlockBandStart: number; leftBlockFrom: number; rightBlockFrom: number }[];
  portTilesetIds: number[];
}

export interface MapNodesJson {
  format: "uw2-mapnodes-v2";
  nodes: { x: number; y: number; hiFlag: number; links: (number | null)[]; costs: number[] }[];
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

export interface PortMapJson {
  format: "uw2-portmap-rle-v2";
  width: number;
  height: number;
  runFields: ["tileCode", "length"];
  ports: { portId: number; tileRuns: TileRun[] }[];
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

export function decodeWindCurJson(j: WindCurJson): Uint8Array {
  const layerSize = j.rows * j.cols;
  const out = new Uint8Array(layerSize * 3);
  const writeLayer = (grid: WindGrid, hi: number[][], base: number) => {
    let p = base;
    for (let r = 0; r < j.rows; r++) {
      for (let c = 0; c < j.cols; c++) {
        const dir = DIRECTIONS[grid.direction[r][c]], strength = grid.strength[r][c], flags = hi[r][c];
        if (dir == null || !Number.isInteger(strength) || strength < 0 || strength > 7 ||
            !Number.isInteger(flags) || flags < 0 || flags > 3) throw new Error(`Invalid wind/current cell (${c},${r})`);
        out[p++] = strength | (dir << 3) | (flags << 6);
      }
    }
  };
  writeLayer(j.summerWind, j.summerWind.weatherBits, 0);
  writeLayer(j.winterWind, j.winterWind.weatherBits, layerSize);
  writeLayer(j.current, j.current.reservedBits, layerSize * 2);
  return out;
}

export function writePortEntrances(buildings: PortEntrances, out: Uint8Array, p = 0): void {
  for (const slot of ENTRANCES) {
    const [x, y] = buildings[slot];
    out[p++] = checkedIndex(x, 256);
    out[p++] = checkedIndex(y, 256);
  }
}

export function decodeZaDatJson(j: ZaDatJson): Uint8Array {
  const out = new Uint8Array(j.ports.length * 24);
  j.ports.forEach((buildings, i) => writePortEntrances(buildings, out, i * 24));
  return out;
}

export function decodeMonsterJson(j: MonsterJson): Uint8Array {
  const out = new Uint8Array(j.encounters.length * 5);
  const view = new DataView(out.buffer);
  j.encounters.forEach((encounter, i) => {
    if (encounter === null) return; // the original record is five zero bytes
    view.setUint16(i * 5, checkedIndex(encounter.x, 0x10000), true);
    view.setUint16(i * 5 + 2, checkedIndex(encounter.y, 0x10000), true);
    out[i * 5 + 4] = checkedIndex(SEA_ENCOUNTERS[encounter.event], 10);
  });
  return out;
}

export function decodePortChipJson(j: PortChipJson): { chipNo: number[]; tilesets: number[][] } {
  const tilesets = j.collisionLimitsByTileset.map(limits => [
    limits.reserved, limits.rightBlockBandStart, limits.leftBlockFrom, limits.rightBlockFrom,
  ].map(n => checkedIndex(n, 256)));
  const chipNo = j.portTilesetIds.map(id => checkedIndex(id, tilesets.length));
  return { chipNo, tilesets };
}

export function decodeMapNodesJson(j: MapNodesJson): Uint8Array {
  const out = new Uint8Array(j.nodes.length * 16);
  let p = 0;
  for (const node of j.nodes) {
    const w0 = checkedIndex(node.x, 0x8000) | (checkedIndex(node.hiFlag, 2) << 15);
    const w2 = checkedIndex(node.y, 0x10000);
    out[p] = w0 & 0xff;
    out[p + 1] = (w0 >> 8) & 0xff;
    out[p + 2] = w2 & 0xff;
    out[p + 3] = (w2 >> 8) & 0xff;
    if (node.links.length !== 4 || node.costs.length !== 4) throw new Error("Invalid map node edge count");
    for (let k = 0; k < 4; k++) {
      const neighbor = node.links[k] === null ? 0xffff : checkedIndex(node.links[k] as number, 0xffff);
      out[p + 4 + k*2] = neighbor & 0xff;
      out[p + 5 + k*2] = neighbor >>> 8;
      out[p + 12 + k] = checkedIndex(node.costs[k], 256); // empty neighbor slots may still have a cost
    }
    p += 16;
  }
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

export function decodePortMapJson(j: PortMapJson): Uint8Array {
  const mapBytes = j.width * j.height;
  const out = new Uint8Array(j.ports.length * mapBytes);
  j.ports.forEach(({portId, tileRuns}, i) => {
    if (portId !== i) throw new Error(`Invalid port map id ${portId}, expected ${i}`);
    writeTileRuns(tileRuns, out, i * mapBytes, mapBytes);
  });
  return out;
}

function checkedIndex(value: number, limit: number): number {
  if (!Number.isInteger(value) || value < 0 || value >= limit) throw new Error(`Invalid map index ${value} (limit ${limit})`);
  return value;
}

/** Apply to a copy: loading Gaiden must never edit the main campaign's map. */
export function applyPortMapOverlay(base: Uint8Array, overlay: PortMapOverlay): Uint8Array {
  const { count, w, h } = overlay;
  if (overlay.format !== "uw2-portmap-overlay-v1" || base.length !== count*w*h) throw new Error("Mismatched base port maps");
  const out = base.slice();
  for (const [id, edits] of Object.entries(overlay.ports)) {
    const offset = checkedIndex(Number(id), count)*w*h;
    for (const [x, y, tile] of edits) {
      out[offset + checkedIndex(y, h)*w + checkedIndex(x, w)] = checkedIndex(tile, 256);
    }
  }
  return out;
}

export function applyZaOverlay(base: Uint8Array, overlay: ZaOverlay): Uint8Array {
  if (overlay.format !== "uw2-za-overlay-v1" || base.length !== overlay.count*24) throw new Error("Mismatched base port entrances");
  const out = base.slice();
  for (const [id, edits] of Object.entries(overlay.ports)) {
    const offset = checkedIndex(Number(id), overlay.count)*24;
    for (const [slot, pair] of Object.entries(edits)) {
      const k = checkedIndex(ENTRANCES.indexOf(slot as typeof ENTRANCES[number]), ENTRANCES.length);
      out[offset + 2*k] = checkedIndex(pair[0], 256);
      out[offset + 2*k + 1] = checkedIndex(pair[1], 256);
    }
  }
  return out;
}
