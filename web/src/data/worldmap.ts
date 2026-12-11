// data/worldmap.ts — 海上地图区域解码 (线性, 及其调用的)
const WM_W = 0x60;

import type { WorldRecords } from "./world_records.ts";

export interface WorldMapStateReader { readonly records: Pick<WorldRecords, "ports" | "discoveries">; }

import { COAST_TILES, TERRAIN_TILE_QUADS } from "./sea_tiles.ts";

export class WorldMap {
  codes: Uint8Array;
  private readonly coastTiles = COAST_TILES;
  private readonly quads = TERRAIN_TILE_QUADS;

  constructor(codes: Uint8Array) {
    this.codes = codes;
  }

  terrainTile(code: number, quadrant: number): number {
    const q = this.quads[code];
    if (!q) return 0;
    switch (quadrant) {
      case 0: return q.northWest;
      case 1: return q.northEast;
      case 2: return q.southWest;
      default: return q.southEast;
    }
  }

  // 以海域格 idx (列×30+栏, 项内) 为左上的 3×3 格 → 36×36 码
  cells(item: number, idx: number): Uint8Array {
    const out = new Uint8Array(36 * 36), C = this.codes;
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
      const src = (item * 1350 + idx + r * 30 + c) * 144;
      for (let y = 0; y < 12; y++) out.set(C.subarray(src + y * 12, src + y * 12 + 12), (r * 12 + y) * 36 + c * 12);
    }
    return out;
  }

  // 查询当前实体坐标，不依赖旧版固定哈希槽。
  portAt(st: WorldMapStateReader, x: number, y: number): number {
    const id = st.records.ports.findIndex(port => port.x === x && port.y === y);
    return id < 0 ? 65535 : id;
  }

  discAt(st: WorldMapStateReader, x: number, y: number): number {
    const id = st.records.discoveries.findIndex(discovery => discovery.x === x && discovery.y === y);
    return id < 0 ? 65535 : id;
  }

  // 解码区域 idx 到 buf (96×96)
  decode(st: WorldMapStateReader, item: number, idx: number, buf: Uint8Array): void {
    const codes = this.cells(item, idx);
    for (let r = 0, p = 0, k = 0; r < 36; r++, p += 0x78) for (let c = 0; c < 36; c++, k++, p += 2) {
      const v = codes[k];
      if (v >= 0x10) {
        const q = this.quads[v], f = (a: number) => (a >= 0x34 ? a : 0);
        buf[p] = f(q.northWest); buf[p + 1] = f(q.northEast);
        buf[p + 0x60] = f(q.southWest); buf[p + 0x61] = f(q.southEast);
      } else {
        buf[p] = v & 8 ? 0x41 : 0; buf[p + 0x60] = v & 2 ? 0x41 : 0; buf[p + 1] = v & 4 ? 0x41 : 0; buf[p + 0x61] = v & 1 ? 0x41 : 0;
      }
    }
    const x0 = ((idx % 30) + 30 * item) * 24, y0 = Math.trunc(idx / 30) * 24;
    let mapRow = Math.trunc(y0 / 24);
    this.coast(buf, mapRow);
    let sea = 0;
    for (let r = 0, p = 0, k = 0; r < 36; r++, p += 0x78) {
      if (r % 12 === 0) { sea = mapRow === 0 || mapRow === 0x2c ? 0x51 : mapRow >= 0x0e && mapRow <= 0x1e ? 0x41 : 0x49; mapRow++; }
      for (let c = 0; c < 36; c++, k++, p += 2) {
        const v = codes[k];
        if (v < 0x10) continue;
        let fill: number;
        if (v === 0x10 || v === 0x12) {
          const id = this.portAt(st, c * 2 + x0, r * 2 + y0);
          if ((st.records.ports[id]?.region ?? 0) & 16) continue;
          fill = sea;
        } else if (v === 0x11) {
          const id = this.discAt(st, c * 2 + x0, r * 2 + y0);
          if ((st.records.discoveries[id]?.flags ?? 0) & 64) continue;
          fill = buf[p - 1] === 0x59 ? 0x59 : sea;
        } else {
          const q = this.quads[v];
          buf[p] = q.northWest; buf[p + 1] = q.northEast;
          buf[p + 0x60] = q.southWest; buf[p + 0x61] = q.southEast;
          continue;
        }
        buf[p] = fill; buf[p + 1] = fill; buf[p + 0x60] = fill; buf[p + 0x61] = fill;
      }
    }
  }

  // 随身物 地图 (模式 1) 用的解码
  decodeChart(item: number, idx: number, buf: Uint8Array): void;
  decodeChart(st: WorldMapStateReader, item: number, idx: number, buf: Uint8Array): void;
  decodeChart(st: WorldMapStateReader | number, item: number, idx: number | Uint8Array, buf?: Uint8Array): void {
    // Support both (st, item, idx, buf) and legacy call signatures safely
    const realItem = typeof st === "number" ? st : item;
    const realIdx = typeof st === "number" ? item : (idx as number);
    const realBuf = (typeof st === "number" ? (idx as Uint8Array) : buf)!;
    const codes = this.cells(realItem, realIdx);
    for (let r = 0, p = 0, k = 0; r < 36; r++, p += 0x78) for (let c = 0; c < 36; c++, k++, p += 2) {
      const v = codes[k];
      if (v >= 0x10) {
        const q = this.quads[v], f = (a: number) => (a >= 0x34 ? a : 0);
        realBuf[p] = f(q.northWest); realBuf[p + 1] = f(q.northEast);
        realBuf[p + 0x60] = f(q.southWest); realBuf[p + 0x61] = f(q.southEast);
      } else {
        realBuf[p] = v & 8 ? 0x41 : 0; realBuf[p + 0x60] = v & 2 ? 0x41 : 0; realBuf[p + 1] = v & 4 ? 0x41 : 0; realBuf[p + 0x61] = v & 1 ? 0x41 : 0;
      }
    }
    let mapRow = Math.trunc(realIdx / 30);
    this.coast(realBuf, mapRow);
    let sea = 0;
    for (let r = 0, p = 0, k = 0; r < 36; r++, p += 0x78) {
      if (r % 0x18 === 0) { sea = mapRow === 0 || mapRow === 0x2c ? 0x51 : mapRow >= 0x0e && mapRow <= 0x1e ? 0x41 : 0x49; mapRow++; }
      for (let c = 0; c < 36; c++, k++, p += 2) {
        const v = codes[k];
        if (v < 0x10) continue;
        if (v === 0x10 || v === 0x12) {
          const fill = realBuf[p - 1] === 0x59 ? 0x59 : sea;
          realBuf[p] = fill; realBuf[p + 1] = fill; realBuf[p + 0x60] = fill; realBuf[p + 0x61] = fill;
        } else {
          const q = this.quads[v];
          realBuf[p] = q.northWest; realBuf[p + 1] = q.northEast;
          realBuf[p + 0x60] = q.southWest; realBuf[p + 0x61] = q.southEast;
        }
      }
    }
  }

  // 海岸自动接边
  coast(buf: Uint8Array, row: number): void {
    const N = 72, L = new Uint8Array(N * N), T = this.coastTiles;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) L[y * N + x] = buf[y * WM_W + x] >= 0x29 ? 1 : 0;
    const lat = (r: number) => (r === 0 || r === 0x2c ? 0x10 : r < 0x0e || r > 0x1e ? 8 : 0);
    let off = lat(row);
    const f = (x: number, y: number) => L[(y < 0 ? 0 : y >= N ? N - 1 : y) * N + (x < 0 ? 0 : x >= N ? N - 1 : x)];
    for (let y = 0; y < N; y++) {
      if (y && y % 24 === 0) { row++; off = row === 0 || row === 0x2c ? 0x10 : row < 0x0e || row > 0x1e ? 8 : 0; }
      for (let x = 0; x < N; x++) {
        const p = y * WM_W + x;
        if (buf[p] >= 0x59) continue;
        const m = f(x, y - 1) | f(x + 1, y - 1) << 1 | f(x + 1, y) << 2 | f(x + 1, y + 1) << 3 | f(x, y + 1) << 4 | f(x - 1, y + 1) << 5 | f(x - 1, y) << 6 | f(x - 1, y - 1) << 7;
        const v = (L[y * N + x] ? T.landCenter : T.waterCenter)[m];
        const near59 = (y > 0 && buf[p - WM_W] === 0x59) || (x > 0 && buf[p - 1] === 0x59) || (x < N - 1 && buf[p + 1] === 0x59) || (y < N - 1 && buf[p + WM_W] === 0x59);
        buf[p] = v === 0 ? 0 : v + (near59 ? 0x18 : off);
      }
    }
  }
}
