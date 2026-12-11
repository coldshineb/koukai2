// scenes/sea/position.ts — SeaScene: 海上时刻、陆地判定、就近海面与传送
// 这组方法由 sea.ts 的 mixinMethods 挂到 SeaScene.prototype 上； 方法里的 this 即 SeaScene（ThisType）。
import type { SeaScene } from "../sea.ts";
import { FleetFlag, SeaFlag2, PortRegion } from "../../model/flags.ts";
import { WorldConst, heroFleet } from "../../model/world_helpers.ts";
import { SEA_WORLD_W, SEA_WORLD_H, SEA_CELL, SEA_PAGE_W, SEA_PAGE_COLS, SEA_BUF_W, SEA_BUF_SIZE, SEA_BUF_MAX_COL, SEA_BUF_MAX_ROW, SeaTile } from "../../data/sea_map.ts";
import { P_MAP_W, P_VIEW_MAX } from "../port/util.ts";

export const positionMethods = {

  async seaTick(): Promise<void> {
    const region = this.regionOf();
    if (this.region !== region) { this.region = region; this.decodeRegion(region); this.fleetsRegion(); this.explore(); }
    this.toggle ^= 1;
    this.viewOffset();
    await this.waitSeaStepPace();
  },

  landAt(x: number, y: number): 0 | 1 {
    const o = (y - this.bufOriginY) * SEA_BUF_W + (x % SEA_PAGE_W) - this.bufOriginX, B = this.mapBuf, g = (i: number): number => B[i] ?? 0;
    return g(o) >= SeaTile.LAND_MIN || g(o + 1) >= SeaTile.LAND_MIN || g(o + SEA_BUF_W) >= SeaTile.LAND_MIN || g(o + SEA_BUF_W + 1) >= SeaTile.LAND_MIN ? 1 : 0;
  },

  _worldCellTileLand(wx: number, wy: number): 0 | 1 {
    if (wy < 0 || wy >= SEA_WORLD_H) return 1;
    const x = ((wx % SEA_WORLD_W) + SEA_WORLD_W) % SEA_WORLD_W;
    const cellX = Math.trunc(x / 24), cellY = Math.trunc(wy / 24);
    const item = Math.trunc(cellX / 30), col = cellX % 30;
    const subC = Math.trunc((x % 24) / 2), subR = Math.trunc((wy % 24) / 2);
    const codes = this.wm?.codes;
    if (!codes) return 0;
    const v = codes[(item * 1350 + cellY * 30 + col) * 144 + subR * 12 + subC] ?? 0;
    const quad = ((wy & 1) << 1) | (x & 1);
    if (v < 0x10) return (v & (8 >> quad)) ? 1 : 0;
    if (v === 0x10 || v === 0x11 || v === 0x12) return 1;
    return this.wm.terrainTile(v, quad) >= SeaTile.LAND_MIN ? 1 : 0;
  },

  safeWorldLandAt(x: number, y: number): 0 | 1 {
    const wx = ((x % SEA_WORLD_W) + SEA_WORLD_W) % SEA_WORLD_W;
    const wy = y;
    if (wy < 0 || wy >= SEA_WORLD_H) return 1;
    const item = Math.trunc(wx / SEA_PAGE_W);
    const lx = (wx % SEA_PAGE_W) - this.bufOriginX;
    const ly = wy - this.bufOriginY;
    if (item === this.item && lx >= 0 && lx <= 94 && ly >= 0 && ly <= 94) {
      return this.landAt(wx, wy);
    }
    return (this._worldCellTileLand(wx, wy) || this._worldCellTileLand(wx + 1, wy)
      || this._worldCellTileLand(wx, wy + 1) || this._worldCellTileLand(wx + 1, wy + 1)) ? 1 : 0;
  },

  findNearestSeaCoord(tx: number, ty: number): [number, number] {
    const wx = ((Math.round(tx) % SEA_WORLD_W) + SEA_WORLD_W) % SEA_WORLD_W;
    const wy = Math.max(2, Math.min(1076, Math.round(ty)));
    const item = Math.trunc(wx / SEA_PAGE_W) % 3;
    const cx = Math.max(0, Math.min(SEA_BUF_MAX_COL, (Math.trunc(wx / SEA_CELL) % SEA_PAGE_COLS) - 1));
    const cy = Math.max(0, Math.min(SEA_BUF_MAX_ROW, Math.trunc(wy / SEA_CELL) - 1));
    const tmp = new Uint8Array(SEA_BUF_SIZE);
    this.wm.decode(this.m.st, item, 30 * cy + cx, tmp);
    const ox0 = cx * 24, oy0 = cy * 24;
    const isSea = (gx: number, gy: number): boolean => {
      const lx = (((gx % SEA_WORLD_W) + SEA_WORLD_W) % SEA_WORLD_W) - item * SEA_PAGE_W - ox0;
      const ly = gy - oy0;
      if (lx < 0 || lx >= 70 || ly < 0 || ly >= 70) return false;
      const o = ly * SEA_BUF_W + lx;
      return tmp[o] < SeaTile.LAND_MIN && tmp[o + 1] < SeaTile.LAND_MIN && tmp[o + SEA_BUF_W] < SeaTile.LAND_MIN && tmp[o + SEA_BUF_W + 1] < SeaTile.LAND_MIN;
    };
    if (isSea(wx, wy)) return [wx, wy];
    for (let r = 1; r <= 12; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
          const sx = (wx + dx + SEA_WORLD_W) % SEA_WORLD_W, sy = Math.max(2, Math.min(1076, wy + dy));
          if (isSea(sx, sy)) return [sx, sy];
        }
      }
    }
    return [wx, wy];
  },

  findPortSeaCoord(tx: number, ty: number): [number, number] {
    const wx = ((Math.round(tx) % SEA_WORLD_W) + SEA_WORLD_W) % SEA_WORLD_W;
    const wy = Math.max(2, Math.min(1076, Math.round(ty)));
    const item = Math.trunc(wx / SEA_PAGE_W) % 3;
    const cx = Math.max(0, Math.min(SEA_BUF_MAX_COL, (Math.trunc(wx / SEA_CELL) % SEA_PAGE_COLS) - 1));
    const cy = Math.max(0, Math.min(SEA_BUF_MAX_ROW, Math.trunc(wy / SEA_CELL) - 1));
    const tmp = new Uint8Array(SEA_BUF_SIZE);
    this.wm.decode(this.m.st, item, 30 * cy + cx, tmp);
    const ox0 = cx * 24, oy0 = cy * 24;
    const isSea = (gx: number, gy: number): boolean => {
      const lx = (((gx % SEA_WORLD_W) + SEA_WORLD_W) % SEA_WORLD_W) - item * SEA_PAGE_W - ox0;
      const ly = gy - oy0;
      if (lx < 0 || lx >= 70 || ly < 0 || ly >= 70) return false;
      const o = ly * SEA_BUF_W + lx;
      return tmp[o] < SeaTile.LAND_MIN && tmp[o + 1] < SeaTile.LAND_MIN && tmp[o + SEA_BUF_W] < SeaTile.LAND_MIN && tmp[o + SEA_BUF_W + 1] < SeaTile.LAND_MIN;
    };
    const nearOffsets = [0, -2, 0, 2, 2, 0, -2, 0, -1, -2, 1, -2, 2, -1, 2, 1, -1, 2, 1, 2, -2, -1, -2, 1];
    for (let i = 0; i < 12; i++) {
      const sx = (wx + nearOffsets[2 * i] + SEA_WORLD_W) % SEA_WORLD_W;
      const sy = Math.max(2, Math.min(1076, wy + nearOffsets[2 * i + 1]));
      if (isSea(sx, sy)) return [sx, sy];
    }
    return this.findNearestSeaCoord(tx, ty);
  },

  leaveLandForMapTravel(): void {
    this.landVisitId++;
    const g = this.m.globals;
    g.seaFlags2 &= ~SeaFlag2.LANDED_MASK;
    g.discoveryId = null;
    this.landSite = undefined;
    this.landFlag = 1;
    if (this.c.landRT) { this.c.landRT.waterFound = 0; this.c.landRT.guideCount = 0; }
  },

  teleportToPort(portId: number): boolean {
    const pid = portId;
    if (pid >= WorldConst.TOTAL_PORTS) return false;
    const m = this.m, g = m.globals, pv = m.port(pid), fl = heroFleet(m);
    const [sx, sy] = this.findPortSeaCoord(pv.x, pv.y);
    if (g.port !== pid) this.leaveLandForMapTravel();
    pv.region |= (PortRegion.DISCOVERED | PortRegion.VISITED);
    fl.x = sx; fl.y = sy; fl.subX = 0; fl.subY = 0; fl.dir = 8; fl.mission = 0; fl.routeFlags = 0;
    this.resetDelegateRouteState(null);
    fl.flags = (fl.flags & ~FleetFlag.IN_PORT) | FleetFlag.AT_SEA;
    g.seaFlags2 = (g.seaFlags2 & ~SeaFlag2.DELEGATED) | SeaFlag2.STOPPED;
    const base = Math.trunc(sx / SEA_PAGE_W) * SEA_PAGE_W;
    g.seaViewX = Math.max(base, Math.min(base + SEA_PAGE_W - SEA_CELL, sx - 11));
    g.seaViewY = Math.max(0, Math.min(SEA_WORLD_H - SEA_CELL, sy - 11));
    if (g.port !== null) {
      g.port = pid;
      g.lastPort = null;
      this.region = 0xffff;
      this.loadEntrances();
      this.loadPort();
      const hasDock = this.entrances.wharf[0] < P_MAP_W && this.entrances.wharf[1] < P_MAP_W;
      const ex = hasDock ? this.entrances.wharf[0] : (this.entrances.market[0] < P_MAP_W ? this.entrances.market[0] : 24);
      const rawEy = hasDock ? this.entrances.wharf[1] : (this.entrances.market[1] < P_MAP_W ? this.entrances.market[1] : 24);
      const ey = this.doorEntryY(rawEy);
      this.vx = Math.max(0, Math.min(P_VIEW_MAX, ex - 12));
      this.vy = Math.max(0, Math.min(P_VIEW_MAX, ey - 13));
      this.hx = Math.max(0, Math.min(23, ex - this.vx));
      this.hy = Math.max(0, Math.min(23, ey - this.vy + 1));
      if (this.heroBlocked() && this.entrances.wharf[0] < P_MAP_W - 1 && this.entrances.wharf[1] < P_MAP_W - 1) {
        const dex = this.entrances.wharf[0], dey = this.doorEntryY(this.entrances.wharf[1]);
        this.vy = Math.max(0, Math.min(P_VIEW_MAX - 1, dey - 13));
        this.vx = Math.max(0, Math.min(P_VIEW_MAX - 1, dex - 12));
        this.hx = Math.max(0, Math.min(23, dex - this.vx));
        this.hy = Math.max(0, Math.min(23, dey - this.vy + 1));
      }
      this.viewBufOffset = this.vy * 96 + this.vx;
      this.initNpcs();
      if (!this.night()) {
        this._needNpcClean = false;
        this.placeNpcsCleanly();
      } else {
        this._needNpcClean = true;
      }
      g.lastPort = pid;
      this.talkCool = 10;
      this.toggle = 0;
      this.needle = null;
      this.c.palette!.selectTimePalette(this.time, false, g.weather);
      void this.ui.stage.preloadPortAssets(this, { background: true });
      this.redraw();
      this.panels();
      this.portBgm();
      this.c.scr.dirty = true;
    } else {
      this._pendingTeleportPort = pid;
      this.seaPaused = false;
    }
    return true;
  },

  teleportToSeaNear(tx: number, ty: number): [number, number] {
    const [sx, sy] = this.findNearestSeaCoord(tx, ty);
    const m = this.m, g = m.globals, fl = heroFleet(m);
    if (g.port !== null || fl.x !== sx || fl.y !== sy) {
      this.leaveLandForMapTravel();
      fl.subX = 0; fl.subY = 0;
    }
    this._pendingTeleportPort = undefined;
    fl.x = sx; fl.y = sy; fl.dir = 8; fl.mission = 0; fl.routeFlags = 0;
    fl.flags = (fl.flags & ~FleetFlag.IN_PORT) | FleetFlag.AT_SEA;
    this.resetDelegateRouteState(null);
    g.seaFlags2 = (g.seaFlags2 & ~SeaFlag2.DELEGATED) | SeaFlag2.STOPPED;
    const base = Math.trunc(sx / SEA_PAGE_W) * SEA_PAGE_W;
    g.seaViewX = Math.max(base, Math.min(base + SEA_PAGE_W - SEA_CELL, sx - 11));
    g.seaViewY = Math.max(0, Math.min(SEA_WORLD_H - SEA_CELL, sy - 11));
    if (g.port === null) {
      this.region = 0xffff;
      this.item = Math.trunc(this.worldViewX / SEA_PAGE_W);
      this.seaView();
      this.c.scr.dirty = true;
    } else {
      this._pendingTeleportSea = { x: sx, y: sy };
      g.port = null;
      g.lastPort = null;
    }
    return [sx, sy];
  },
} satisfies ThisType<SeaScene>;

export type PositionMethods = typeof positionMethods;
