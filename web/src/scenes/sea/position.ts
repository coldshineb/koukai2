// scenes/sea/position.ts — SeaScene: 海上时刻、陆地判定、就近海面与传送
// 这组方法由 sea.ts 的 mixinMethods 挂到 SeaScene.prototype 上； 方法里的 this 即 SeaScene（ThisType）。
import type { SeaScene } from "../sea.ts";
import { FleetFlag, SeaFlag2, PortRegion } from "../../model/flags.ts";
import { WorldConst, heroFleet } from "../../model/world_helpers.ts";
import { SEA_WORLD_W, SEA_WORLD_H, SEA_CELL, SEA_PAGE_W, SeaTile } from "../../data/sea_map.ts";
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
    // 船身可能跨出已解码区域，四个格子分别判断是否可读当前缓冲区。
    return this.isSeaTileLand(x, y) || this.isSeaTileLand(x + 1, y)
      || this.isSeaTileLand(x, y + 1) || this.isSeaTileLand(x + 1, y + 1) ? 1 : 0;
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
    // 跨页寻路和进出港时海图可能尚未切换，直接查询世界坐标。
    return this._worldCellTileLand(x, y) || this._worldCellTileLand(x + 1, y)
      || this._worldCellTileLand(x, y + 1) || this._worldCellTileLand(x + 1, y + 1);
  },

  findNearestSeaCoord(tx: number, ty: number): [number, number] | null {
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) return null;
    const wx = ((Math.round(tx) % SEA_WORLD_W) + SEA_WORLD_W) % SEA_WORLD_W;
    const wy = Math.max(2, Math.min(1076, Math.round(ty)));
    if (!this.safeWorldLandAt(wx, wy)) return [wx, wy];
    for (let r = 1; r <= 12; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
          const sx = (wx + dx + SEA_WORLD_W) % SEA_WORLD_W, sy = Math.max(2, Math.min(1076, wy + dy));
          if (!this.safeWorldLandAt(sx, sy)) return [sx, sy];
        }
      }
    }
    return null;
  },

  findPortSeaCoord(tx: number, ty: number): [number, number] | null {
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) return null;
    const wx = ((Math.round(tx) % SEA_WORLD_W) + SEA_WORLD_W) % SEA_WORLD_W;
    const wy = Math.max(2, Math.min(1076, Math.round(ty)));
    const nearOffsets = [0, -2, 0, 2, 2, 0, -2, 0, -1, -2, 1, -2, 2, -1, 2, 1, -1, 2, 1, 2, -2, -1, -2, 1];
    for (let i = 0; i < 12; i++) {
      const sx = (wx + nearOffsets[2 * i] + SEA_WORLD_W) % SEA_WORLD_W;
      const sy = Math.max(2, Math.min(1076, wy + nearOffsets[2 * i + 1]));
      if (!this.safeWorldLandAt(sx, sy)) return [sx, sy];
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
    if (!Number.isInteger(pid) || pid < 0 || pid >= WorldConst.TOTAL_PORTS) return false;
    const m = this.m, g = m.globals, pv = m.port(pid), fl = heroFleet(m);
    const berth = this.findPortSeaCoord(pv.x, pv.y);
    if (!berth) return false;
    const [sx, sy] = berth;
    if (g.port !== pid) this.leaveLandForMapTravel();
    pv.region |= (PortRegion.DISCOVERED | PortRegion.VISITED);
    fl.x = sx; fl.y = sy; fl.subX = 0; fl.subY = 0; fl.dir = 8; fl.mission = 0; fl.routeFlags = 0;
    this.stopNavigation();
    fl.flags = (fl.flags & ~FleetFlag.IN_PORT) | FleetFlag.AT_SEA;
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

  teleportToSeaNear(tx: number, ty: number): [number, number] | null {
    const pos = this.findNearestSeaCoord(tx, ty);
    if (!pos) return null;
    const [sx, sy] = pos;
    const m = this.m, g = m.globals, fl = heroFleet(m);
    if (g.port !== null || fl.x !== sx || fl.y !== sy) {
      this.leaveLandForMapTravel();
      fl.subX = 0; fl.subY = 0;
    }
    this._pendingTeleportPort = undefined;
    fl.x = sx; fl.y = sy; fl.dir = 8; fl.mission = 0; fl.routeFlags = 0;
    fl.flags = (fl.flags & ~FleetFlag.IN_PORT) | FleetFlag.AT_SEA;
    this.stopNavigation();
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
      g.daysAtSea = 0;
      g.port = null;
      g.lastPort = null;
    }
    return [sx, sy];
  },
} satisfies ThisType<SeaScene>;

export type PositionMethods = typeof positionMethods;
