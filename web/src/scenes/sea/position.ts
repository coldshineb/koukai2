// scenes/sea/position.ts — SeaScene: 海上时刻、陆地判定、就近海面与传送
// 这组方法由 sea.ts 的 mixinMethods 挂到 SeaScene.prototype 上； 方法里的 this 即 SeaScene（ThisType）。
import type { SeaScene } from "../sea.ts";
import { FleetFlag, GameConst, SeaFlag2 } from "../../model/flags.ts";
import { WorldConst, heroFleet } from "../../model/world_helpers.ts";
import { seaS16 } from "./util.ts";

export const positionMethods = {

  // 6cfc
  async seaTick(): Promise<void> {
    const si = this.regionOf();
    if (this.region !== si) { this.region = si; this.decodeRegion(si); this.fleetsRegion(); this.explore(); }
    this.toggle ^= 1;
    this.viewOffset();
    await this.waitSeaStepPace();
  },

  landAt(x: number, y: number): 0 | 1 {
    const o = ((seaS16(y) - this.bufOriginY) * 0x60 + (seaS16(x) % 0x2d0) - this.bufOriginX) & 0xffff, B = this.mapBuf, g = (i: number): number => B[i & 0xffff] ?? 0;
    return g(o) >= 0x34 || g(o + 1) >= 0x34 || g(o + 0x60) >= 0x34 || g(o + 0x61) >= 0x34 ? 1 : 0;
  },

  _worldCellTileLand(wx: number, wy: number): 0 | 1 {
    if (wy < 0 || wy >= 0x438) return 1;
    const x = ((wx % 0x870) + 0x870) % 0x870;
    const cellX = Math.trunc(x / 24), cellY = Math.trunc(wy / 24);
    const item = Math.trunc(cellX / 30), col = cellX % 30;
    const subC = Math.trunc((x % 24) / 2), subR = Math.trunc((wy % 24) / 2);
    const codes = this.wm?.codes;
    if (!codes) return 0;
    const v = codes[((item * 1350 + cellY * 30 + col) * 144 + subR * 12 + subC) | 0] ?? 0;
    const quad = ((wy & 1) << 1) | (x & 1);
    if (v < 0x10) return (v & (8 >> quad)) ? 1 : 0;
    if (v === 0x10 || v === 0x11 || v === 0x12) return 1;
    return this.wm.terrainTile(v, quad) >= 0x34 ? 1 : 0;
  },

  safeWorldLandAt(x: number, y: number): 0 | 1 {
    const wx = ((seaS16(x) % 0x870) + 0x870) % 0x870;
    const wy = seaS16(y);
    if (wy < 0 || wy >= 0x438) return 1;
    const item = Math.trunc(wx / 0x2d0);
    const lx = (wx % 0x2d0) - this.bufOriginX;
    const ly = wy - this.bufOriginY;
    if (item === (this.item & 0xff) && lx >= 0 && lx <= 94 && ly >= 0 && ly <= 94) {
      return this.landAt(wx, wy);
    }
    return (this._worldCellTileLand(wx, wy) || this._worldCellTileLand(wx + 1, wy)
      || this._worldCellTileLand(wx, wy + 1) || this._worldCellTileLand(wx + 1, wy + 1)) ? 1 : 0;
  },

  findNearestSeaCoord(tx: number, ty: number): [number, number] {
    const wx = ((Math.round(tx) % 0x870) + 0x870) % 0x870;
    const wy = Math.max(2, Math.min(1076, Math.round(ty)));
    const item = Math.trunc(wx / 0x2d0) % 3;
    const cx = Math.max(0, Math.min(0x1b, (Math.trunc(wx / 24) % 30) - 1));
    const cy = Math.max(0, Math.min(0x2a, Math.trunc(wy / 24) - 1));
    const tmp = new Uint8Array(0x2400);
    this.wm.decode(this.m.st, item, 30 * cy + cx, tmp);
    const ox0 = cx * 24, oy0 = cy * 24;
    const isSea = (gx: number, gy: number): boolean => {
      const lx = (((gx % 0x870) + 0x870) % 0x870) - item * 0x2d0 - ox0;
      const ly = gy - oy0;
      if (lx < 0 || lx >= 70 || ly < 0 || ly >= 70) return false;
      const o = ly * 0x60 + lx;
      return tmp[o] < 0x34 && tmp[o + 1] < 0x34 && tmp[o + 0x60] < 0x34 && tmp[o + 0x61] < 0x34;
    };
    if (isSea(wx, wy)) return [wx, wy];
    for (let r = 1; r <= 12; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
          const sx = (wx + dx + 0x870) % 0x870, sy = Math.max(2, Math.min(1076, wy + dy));
          if (isSea(sx, sy)) return [sx, sy];
        }
      }
    }
    return [wx, wy];
  },

  findPortSeaCoord(tx: number, ty: number): [number, number] {
    const wx = ((Math.round(tx) % 0x870) + 0x870) % 0x870;
    const wy = Math.max(2, Math.min(1076, Math.round(ty)));
    const item = Math.trunc(wx / 0x2d0) % 3;
    const cx = Math.max(0, Math.min(0x1b, (Math.trunc(wx / 24) % 30) - 1));
    const cy = Math.max(0, Math.min(0x2a, Math.trunc(wy / 24) - 1));
    const tmp = new Uint8Array(0x2400);
    this.wm.decode(this.m.st, item, 30 * cy + cx, tmp);
    const ox0 = cx * 24, oy0 = cy * 24;
    const isSea = (gx: number, gy: number): boolean => {
      const lx = (((gx % 0x870) + 0x870) % 0x870) - item * 0x2d0 - ox0;
      const ly = gy - oy0;
      if (lx < 0 || lx >= 70 || ly < 0 || ly >= 70) return false;
      const o = ly * 0x60 + lx;
      return tmp[o] < 0x34 && tmp[o + 1] < 0x34 && tmp[o + 0x60] < 0x34 && tmp[o + 0x61] < 0x34;
    };
    const nearOffsets = [0, -2, 0, 2, 2, 0, -2, 0, -1, -2, 1, -2, 2, -1, 2, 1, -1, 2, 1, 2, -2, -1, -2, 1];
    for (let i = 0; i < 12; i++) {
      const sx = (wx + nearOffsets[2 * i] + 0x870) % 0x870;
      const sy = Math.max(2, Math.min(1076, wy + nearOffsets[2 * i + 1]));
      if (isSea(sx, sy)) return [sx, sy];
    }
    return this.findNearestSeaCoord(tx, ty);
  },

  leaveLandForMapTravel(): void {
    this.landVisitId++;
    const g = this.m.globals;
    g.seaFlags2 &= ~SeaFlag2.LANDED_MASK;
    g.discoveryId = GameConst.EMPTY_SLOT;
    this.landSite = undefined;
    this.landFlag = 1;
    if (this.c.landRT) { this.c.landRT.waterFound = 0; this.c.landRT.guideCount = 0; }
  },

  teleportToPort(portId: number): boolean {
    const pid = portId & 0xff;
    if (pid >= WorldConst.TOTAL_PORTS) return false;
    const m = this.m, g = m.globals, pv = m.port(pid), fl = heroFleet(m);
    const [sx, sy] = this.findPortSeaCoord(pv.x, pv.y);
    if (g.port !== pid) this.leaveLandForMapTravel();
    pv.region |= 0x50;
    fl.x = sx; fl.y = sy; fl.subX = 0; fl.subY = 0; fl.dir = 8; fl.mission = 0; fl.routeFlags = 0;
    this.resetDelegateRouteState(null);
    fl.flags = (fl.flags & ~0x10) | 1;
    g.seaFlags2 = (g.seaFlags2 & ~0x80) | SeaFlag2.STOPPED;
    const base = Math.trunc(sx / 0x2d0) * 0x2d0;
    g.seaViewX = Math.max(base, Math.min(base + 0x2b8, sx - 11));
    g.seaViewY = Math.max(0, Math.min(0x420, sy - 11));
    if (g.port !== GameConst.EMPTY_SLOT) {
      g.port = pid;
      g.lastPort = GameConst.EMPTY_SLOT;
      this.region = 0xffff;
      this.loadEntrances();
      this.loadPort();
      const hasDock = this.entrances.wharf[0] < 0x60 && this.entrances.wharf[1] < 0x60;
      const ex = hasDock ? this.entrances.wharf[0] : (this.entrances.market[0] < 0x60 ? this.entrances.market[0] : 24);
      const rawEy = hasDock ? this.entrances.wharf[1] : (this.entrances.market[1] < 0x60 ? this.entrances.market[1] : 24);
      const ey = this.doorEntryY(rawEy);
      this.vx = Math.max(0, Math.min(0x48, ex - 12));
      this.vy = Math.max(0, Math.min(0x48, ey - 13));
      this.hx = Math.max(0, Math.min(23, ex - this.vx));
      this.hy = Math.max(0, Math.min(23, ey - this.vy + 1));
      if (this.heroBlocked() && this.entrances.wharf[0] < 0x5f && this.entrances.wharf[1] < 0x5f) {
        const dex = this.entrances.wharf[0], dey = this.doorEntryY(this.entrances.wharf[1]);
        this.vy = Math.max(0, Math.min(0x47, dey - 13));
        this.vx = Math.max(0, Math.min(0x47, dex - 12));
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
      this.needle = 0xff;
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
    if (g.port !== GameConst.EMPTY_SLOT || fl.x !== sx || fl.y !== sy) {
      this.leaveLandForMapTravel();
      fl.subX = 0; fl.subY = 0;
    }
    this._pendingTeleportPort = undefined;
    fl.x = sx; fl.y = sy; fl.dir = 8; fl.mission = 0; fl.routeFlags = 0;
    fl.flags = (fl.flags & ~FleetFlag.IN_PORT) | FleetFlag.AT_SEA;
    this.resetDelegateRouteState(null);
    g.seaFlags2 = (g.seaFlags2 & ~0x80) | SeaFlag2.STOPPED;
    const base = Math.trunc(sx / 0x2d0) * 0x2d0;
    g.seaViewX = Math.max(base, Math.min(base + 0x2b8, sx - 11));
    g.seaViewY = Math.max(0, Math.min(0x420, sy - 11));
    if (g.port === GameConst.EMPTY_SLOT) {
      this.region = 0xffff;
      this.item = Math.trunc(this.worldViewX / 0x2d0) & 0xff;
      this.seaView();
      this.c.scr.dirty = true;
    } else {
      this._pendingTeleportSea = { x: sx, y: sy };
      g.port = GameConst.EMPTY_SLOT;
      g.lastPort = GameConst.EMPTY_SLOT;
    }
    return [sx, sy];
  },
} satisfies ThisType<SeaScene>;

export type PositionMethods = typeof positionMethods;
