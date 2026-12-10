// decoders/worldmap.ts — 海上地图区域解码 (MAIN.EXE 1fd9:2fd2 = 线性 22d62, 及其调用的 22b19 / 22028 / 22a47 / 22a5d / 22aba)
const WM_W = 0x60;

export interface WorldMapStateReader {
  u8(addr: number): number;
  u16(addr: number): number;
}

type TileQuad = { northWest: number; northEast: number; southWest: number; southEast: number };

export interface SeaTilesData {
  mapTiles: {
    coastByLandNeighbors: { landCenter: number[]; waterCenter: number[] };
    coordinateHash: { ports: (number | null)[]; discoveries: (number | null)[] };
    terrainTileQuads: TileQuad[];
  };
}

export class WorldMap {
  codes: Uint8Array;
  private readonly coastTiles: SeaTilesData["mapTiles"]["coastByLandNeighbors"];
  private readonly locations: SeaTilesData["mapTiles"]["coordinateHash"];
  private readonly quads: TileQuad[];

  constructor(codes: Uint8Array, sea: SeaTilesData) {
    this.codes = codes;
    this.coastTiles = sea.mapTiles.coastByLandNeighbors;
    this.locations = sea.mapTiles.coordinateHash;
    this.quads = sea.mapTiles.terrainTileQuads;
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

  // 22b19: 以海域格 idx (列×30+栏, 项内) 为左上的 3×3 格 → 36×36 码
  cells(item: number, idx: number): Uint8Array {
    const out = new Uint8Array(36 * 36), C = this.codes;
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
      const src = ((item * 1350 + idx + r * 30 + c) * 144) | 0;
      for (let y = 0; y < 12; y++) out.set(C.subarray(src + y * 12, src + y * 12 + 12), (r * 12 + y) * 36 + c * 12);
    }
    return out;
  }

  // 22a47 座标哈希 (x + y) mod 255 (16 比特无号)
  static hashXY(x: number, y: number): number { return ((x + y) & 0xffff) % 0xff; }

  // 22a5d 由座标找港口编号 (表 [06d0]+0..0xfe, 每笔碰撞往后 0x13); 找不到返回 0xffff
  portAt(st: WorldMapStateReader, x: number, y: number): number {
    let si = WorldMap.hashXY(x, y);
    for (;;) {
      const id = this.locations.ports[si];
      if (id == null) return 0xffff;
      const R = 0x5f54 + ((id * 0x16) & 0xffff);
      if (st.u16(R) === (x & 0xffff) && st.u16(R + 2) === (y & 0xffff)) return id;
      si = (si + 0x13) % 0xff;
    }
  }

  // 22aba 由座标找发现物编号 (表 [06d0]+0x100.., 记录 DS:7f8c + 7×id)
  discAt(st: WorldMapStateReader, x: number, y: number): number {
    let si = WorldMap.hashXY(x, y);
    for (;;) {
      const id = this.locations.discoveries[si];
      if (id == null) return 0xffff;
      const R = 0x7f8c + ((id * 7) & 0xffff);
      if (st.u16(R) === (x & 0xffff) && st.u16(R + 2) === (y & 0xffff)) return id;
      si = (si + 0x13) % 0xff;
    }
  }

  // 22d62: 解码区域 idx 到 buf (96×96)
  decode(st: WorldMapStateReader, item: number, idx: number, buf: Uint8Array): void {
    const codes = this.cells(item, idx);
    for (let r = 0, si = 0, k = 0; r < 36; r++, si += 0x78) for (let c = 0; c < 36; c++, k++, si += 2) {
      const v = codes[k];
      if (v >= 0x10) {
        const q = this.quads[v], f = (a: number) => (a >= 0x34 ? a : 0);
        buf[si] = f(q.northWest); buf[si + 1] = f(q.northEast);
        buf[si + 0x60] = f(q.southWest); buf[si + 0x61] = f(q.southEast);
      } else {
        buf[si] = v & 8 ? 0x41 : 0; buf[si + 0x60] = v & 2 ? 0x41 : 0; buf[si + 1] = v & 4 ? 0x41 : 0; buf[si + 0x61] = v & 1 ? 0x41 : 0;
      }
    }
    const x0 = ((idx % 30) + 30 * item) * 24, y0 = Math.trunc(idx / 30) * 24;
    let di = Math.trunc(y0 / 24);
    this.coast(buf, di);
    let sea = 0;
    for (let r = 0, si = 0, k = 0; r < 36; r++, si += 0x78) {
      if (r % 12 === 0) { sea = di === 0 || di === 0x2c ? 0x51 : di >= 0x0e && di <= 0x1e ? 0x41 : 0x49; di++; }
      for (let c = 0; c < 36; c++, k++, si += 2) {
        const v = codes[k];
        if (v < 0x10) continue;
        let fill: number;
        if (v === 0x10 || v === 0x12) {
          const id = this.portAt(st, c * 2 + x0, r * 2 + y0) & 0xff;
          if (st.u8(0x5f54 + id * 0x16 + 0x15) & 0x10) continue;
          fill = sea;
        } else if (v === 0x11) {
          const id = this.discAt(st, c * 2 + x0, r * 2 + y0) & 0xff;
          if (st.u8(0x7f8c + id * 7 + 6) & 0x40) continue;
          fill = buf[si - 1] === 0x59 ? 0x59 : sea;
        } else {
          const q = this.quads[v];
          buf[si] = q.northWest; buf[si + 1] = q.northEast;
          buf[si + 0x60] = q.southWest; buf[si + 0x61] = q.southEast;
          continue;
        }
        buf[si] = fill; buf[si + 1] = fill; buf[si + 0x60] = fill; buf[si + 0x61] = fill;
      }
    }
  }

  // 1fd9:3187 = 22f17 随身物 地图 (1d710 模式 1) 用的解码
  decodeChart(item: number, idx: number, buf: Uint8Array): void;
  decodeChart(st: WorldMapStateReader, item: number, idx: number, buf: Uint8Array): void;
  decodeChart(st: WorldMapStateReader | number, item: number, idx: number | Uint8Array, buf?: Uint8Array): void {
    // Support both (st, item, idx, buf) and legacy call signatures safely
    const realItem = typeof st === "number" ? st : item;
    const realIdx = typeof st === "number" ? item : (idx as number);
    const realBuf = (typeof st === "number" ? (idx as Uint8Array) : buf)!;
    const codes = this.cells(realItem, realIdx);
    for (let r = 0, si = 0, k = 0; r < 36; r++, si += 0x78) for (let c = 0; c < 36; c++, k++, si += 2) {
      const v = codes[k];
      if (v >= 0x10) {
        const q = this.quads[v], f = (a: number) => (a >= 0x34 ? a : 0);
        realBuf[si] = f(q.northWest); realBuf[si + 1] = f(q.northEast);
        realBuf[si + 0x60] = f(q.southWest); realBuf[si + 0x61] = f(q.southEast);
      } else {
        realBuf[si] = v & 8 ? 0x41 : 0; realBuf[si + 0x60] = v & 2 ? 0x41 : 0; realBuf[si + 1] = v & 4 ? 0x41 : 0; realBuf[si + 0x61] = v & 1 ? 0x41 : 0;
      }
    }
    let di = Math.trunc(realIdx / 30);
    this.coast(realBuf, di);
    let sea = 0;
    for (let r = 0, si = 0, k = 0; r < 36; r++, si += 0x78) {
      if (r % 0x18 === 0) { sea = di === 0 || di === 0x2c ? 0x51 : di >= 0x0e && di <= 0x1e ? 0x41 : 0x49; di++; }
      for (let c = 0; c < 36; c++, k++, si += 2) {
        const v = codes[k];
        if (v < 0x10) continue;
        if (v === 0x10 || v === 0x12) {
          const fill = realBuf[si - 1] === 0x59 ? 0x59 : sea;
          realBuf[si] = fill; realBuf[si + 1] = fill; realBuf[si + 0x60] = fill; realBuf[si + 0x61] = fill;
        } else {
          const q = this.quads[v];
          realBuf[si] = q.northWest; realBuf[si + 1] = q.northEast;
          realBuf[si + 0x60] = q.southWest; realBuf[si + 0x61] = q.southEast;
        }
      }
    }
  }

  // 22028 海岸自动接边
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
        buf[p] = v === 0 ? 0 : (v + (near59 ? 0x18 : off)) & 0xff;
      }
    }
  }
}
