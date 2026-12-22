// scenes/port/loading.ts — PortScene: 进港、读取港口布局、NPC 布置
// 这组方法由 port.ts 的 mixinMethods 挂到 PortScene.prototype 上； 方法里的 this 即 PortScene（ThisType）。
import type { PortScene } from "../port.ts";
import { decodeCollisionRuns, decodeTileRuns, ENTRANCES } from "../../data/bin_json.ts";
import { StorySession } from "../../game/story/session.ts";
import { TreatyFlag, PortRegion, PersonFace } from "../../model/flags.ts";
import { isMirandaOttomanDisguised } from "../../model/world_helpers.ts";
import { Buildings } from "../buildings.ts";
import { GAIDEN_EXTRA_HOUSES, P_MAP_W, P_VIEW_MAX, PORT_NPC_NONE, PORT_NPC_HIDDEN } from "./util.ts";
import type { PropPlacement } from "./types.ts";

export const loadingMethods = {

  // 进港
  async enter(opts: { immediate?: boolean } = {}): Promise<void> {
    const { palette } = this.c;
    const g = this.m.globals;
    if (palette!.ending) {
      await palette!.fadeBlack();
      return;
    }
    const immediate = !!opts.immediate;
    if (!immediate) await palette!.fadeBlack();
    const changedPort = g.lastPort !== this.port;
    const enteringFromSea = g.lastPort === null;
    this.loadEntrances();
    this.loadPort();                                                  // (先淡黑再切换港图与高清碰撞表，避免进港闪错图块及用旧港地图做 NPC 寻路)
    await this.ui.stage.preloadPortAssets(this);
    if (changedPort) {
      if (enteringFromSea) {
        const ex = this.entrances.wharf[0];
        const ey = this.doorEntryY(this.entrances.wharf[1]);  // 第 3 个入口 (码头)
        this.vy = ey - 13;
        this.vx = ex - 12;
        if (this.vx < 0) this.vx = 0;
        else if (this.vx >= P_VIEW_MAX) this.vx = P_VIEW_MAX;
        if (this.vy < 0) this.vy = 0;
        else if (this.vy >= P_VIEW_MAX) this.vy = P_VIEW_MAX;
        this.hx = ex - this.vx;
        this.hy = ey - this.vy + 1;
        this.initNpcs();
      }
      g.lastPort = this.port;
      this.talkCool = 10;
    }
    if (this.heroBlocked() && this.entrances.wharf[0] < P_MAP_W - 1 && this.entrances.wharf[1] < P_MAP_W - 1) {
      const ex = this.entrances.wharf[0];
      const ey = this.doorEntryY(this.entrances.wharf[1]);
      this.vy = Math.max(0, Math.min(P_VIEW_MAX - 1, ey - 13));
      this.vx = Math.max(0, Math.min(P_VIEW_MAX - 1, ex - 12));
      this.hx = Math.max(0, Math.min(23, ex - this.vx));
      this.hy = Math.max(0, Math.min(23, ey - this.vy + 1));
    }
    // 防御性修复：若初始态中站立 NPC 表全为 0 (npc(5)/npc(7) 均为 d=0 商贩)，重跑 initNpcs() 恢复狗/卫兵/老人
    if (this.npc(5).d === 0 && this.npc(7).d === 0) this.initNpcs();
    if (!this.night()) this.placeNpcsCleanly();
    this.toggle = 0;
    this.c.scr.clear();
    this.viewBufOffset = this.vy * P_MAP_W + this.vx;
    palette!.selectTimePalette(this.time, false, g.weather);          // (先设置目标调色盘供文字取色)
    if (immediate) {
      palette!.cur.set(palette!.target);
      palette!.writeDAC();
    }
    this.redraw();
    this.panels();
    this.ui.primitives.setDialog(null);
    this.ui.stage.enterPort(this);
    this.buildings ??= new Buildings(this);
    if (!this.c.noEvents) {
      const sc = (this.c.events ??= new StorySession(this.c));
      sc.scene = this;
      if (immediate) {
        setTimeout(() => {
          if (this.c.events === sc) void sc.preload();
        }, 180);
      } else {
        void sc.preload();
      }
    }
    this.needle = null;
    this.portBgm();
    if (!immediate) await palette!.fadeToTarget();
  },

  /** 建筑入口与现代港口布局来自同一份资源。 */
  loadEntrances(): void {
    const m = Math.min(this.port!, 100);
    this.entrances = structuredClone(this.P.portLayouts.ports[m].entrances);
    const extra = this.m.isGaiden ? GAIDEN_EXTRA_HOUSES[m] : null;
    if (extra && this.entrances.house[0] >= 95) this.entrances.house = [extra.doorX, extra.doorY];
  },

  entrance(id: number): readonly [number, number] {
    return this.entrances[ENTRANCES[id]] ?? [255, 255];
  },

  /** 现代港口布局是地形、碰撞、建筑和贴图的唯一来源。 */
  loadPort(): void {
    const m = Math.min(this.port!, 100);
    const layoutPack = this.P.portLayouts;
    const layoutRec = layoutPack.ports[m];
    if (!layoutRec || !layoutPack.styles[layoutRec.styleId]) throw new Error("港口布局缺失：" + m);
    this.chipSetName = `portchip_${layoutRec.styleId}`;
    this.tileCache.clear();
    {
      const size = layoutPack.width * layoutPack.height;
      const style = layoutPack.styles[layoutRec.styleId];
      layoutRec._solidDecoded ??= decodeCollisionRuns(layoutRec.collision, size);
      layoutRec._groundDecoded ??= decodeTileRuns(layoutRec.terrainRuns, size);
      if (!layoutRec._baseDecoded) {
        const codes = layoutPack.terrainValues.map(surface => style.baseTileCodes[surface]);
        layoutRec._baseDecoded = layoutRec._groundDecoded.map(terrain => {
          const tile = codes[terrain];
          if (tile === undefined) throw new Error(`Invalid terrain index ${terrain}`);
          return tile;
        });
      }
      const spMap = style.spriteUvRects;
      layoutRec._buildings ??= layoutRec.buildings.map(({ spriteKey, x, y, width, height }) => ({
        kStr: spriteKey, x, y, w: width, h: height, uvRect: spMap[spriteKey] || null,
      })).filter(b => b.uvRect);
      layoutRec._ships ??= (layoutRec.mooredShips ?? []).map(({ spriteIndex, x, y, size }) => ({
        spriteIdx: spriteIndex, x, y, size,
      }));
      if (!layoutRec._props) {
        const pDefs = layoutPack.propDefs ?? [];
        const { cols, rows, cellPx } = layoutPack.propAtlas ?? { cols: 4, rows: 3, cellPx: 256 };
        const padU = 1 / Math.max(1, cols * cellPx);
        const padV = 1 / Math.max(1, rows * cellPx);
        layoutRec._props = (layoutRec.sceneryPlacements ?? []).map(([propIdx, x, y, scale]): PropPlacement | null => {
          const def = pDefs[propIdx];
          if (!def) return null;
          return {
            propIdx,
            x,
            y,
            size: def.baseSize * scale,
            ground: def.renderOnGround ? 1 : 0,
            uvRect: [
              def.atlasColumn / cols + padU,
              def.atlasRow / rows + padV,
              (def.atlasColumn + 1) / cols - padU,
              (def.atlasRow + 1) / rows - padV,
            ],
          };
        }).filter((x): x is PropPlacement => Boolean(x));
      }
      let solidBuf = layoutRec._solidDecoded;
      let groundBuf = layoutRec._groundDecoded;
      let buildings = layoutRec._buildings;
      const extra = this.m.isGaiden ? GAIDEN_EXTRA_HOUSES[m] : null;
      if (extra && spMap[extra.kStr]) {
        solidBuf = new Uint8Array(layoutRec._solidDecoded);
        for (let yy = extra.y; yy < extra.y + extra.h; yy++) {
          for (let xx = extra.x; xx < extra.x + extra.w; xx++) {
            const isDoorGap = yy === extra.y + extra.h - 1 && (xx === extra.doorX || xx === extra.doorX + 1);
            if (!isDoorGap) solidBuf[yy * P_MAP_W + xx] = 1;
          }
        }
        if (layoutRec._groundDecoded && Array.isArray(extra.roadRects)) {
          groundBuf = new Uint8Array(layoutRec._groundDecoded);
          for (const [rx, ry, rw, rh] of extra.roadRects) {
            for (let yy = ry; yy < ry + rh; yy++) {
              if (yy < 0 || yy >= P_MAP_W) continue;
              for (let xx = rx; xx < rx + rw; xx++) {
                if (xx < 0 || xx >= P_MAP_W) continue;
                const off = yy * P_MAP_W + xx;
                if (!solidBuf[off]) groundBuf[off] = 3;
              }
            }
          }
        }
        buildings = [
          ...layoutRec._buildings,
          { kStr: extra.kStr, x: extra.x, y: extra.y, w: extra.w, h: extra.h, uvRect: spMap[extra.kStr] },
        ];
      }
      this.layoutBaseMap = layoutRec._baseDecoded;
      this.map = this.layoutBaseMap;
      this.solidMap = solidBuf;
      this.groundMap = groundBuf;
      this.portLayout = {
        style: layoutRec.styleId,
        tilePx: layoutPack.tilePx,
        buildings,
        ships: layoutRec._ships,
        props: layoutRec._props,
      };
    }
  },

  // 行人初始位置
  initNpcs(): void {
    for (let i = 0, skip = 0; i < 4; i++) {
      if (i === 3) skip++;
      const [x, y] = this.entrance(skip + i);
      if (x >= PORT_NPC_NONE || y >= PORT_NPC_NONE) {
        this.setNpc(i, 0, PORT_NPC_HIDDEN);
        this.setNpc(i, 1, PORT_NPC_HIDDEN);
        this.setNpc(i, 2, 2);
        this.setNpc(i + 4, 0, PORT_NPC_HIDDEN);
        this.setNpc(i + 4, 1, PORT_NPC_HIDDEN);
        this.setNpc(i + 4, 2, i);
        continue;
      }
      this.setNpc(i, 0, x - 2);
      this.setNpc(i, 1, y + 1);
      this.setNpc(i, 2, 2);
      this.setNpc(i + 4, 0, x + 2);
      this.setNpc(i + 4, 1, y + 1);
      this.setNpc(i + 4, 2, i);
      if (i === 2) {
        this.setNpc(i, 0, x);
        this.setNpc(i, 1, y);
        this.setNpc(i + 4, 0, PORT_NPC_HIDDEN);
        this.setNpc(i + 4, 1, PORT_NPC_HIDDEN);
      }
    }
    const m = this.m;
    const nation = m.port(this.port!).region & PortRegion.OWNER_MASK;
    if (!this.night() && nation < 6) {
      const heroNation = m.heroPerson().face & PersonFace.NATION_MASK;
      const wy = this.doorEntryY(this.entrances.wharf[1]);
      if (!(nation === 2 && isMirandaOttomanDisguised(m))
        && (m.country(nation).getTreaties(heroNation) & TreatyFlag.BLOCKADE)
        && this.entrances.wharf[0] - this.hx === this.vx
        && wy - this.hy - this.vy + 1 === 0) {
        for (let i = 0; i < 3; i++) {
          this.setNpc(i + 4, 0, (i - 1) * 2 + this.entrances.wharf[0]);
          this.setNpc(i + 4, 1, (i % 2) + wy + 2);
          this.setNpc(i + 4, 2, 2);
        }
      }
    }
  },

  /** 判定 (x,y) 对 NPC 是否安全 */
  npcSafeSpot(x: number, y: number, allowWallSide = false): boolean {
    if (!this.groundMap || !this.solidMap) return true;
    const isRoadTile = (px: number, py: number): boolean => {
      if (px < 2 || py < 2 || px > P_MAP_W - 4 || py > P_MAP_W - 4) return false;
      if (this.blockedAt((py + 1) * P_MAP_W + px)) return false;
      return this.groundMap![(py + 1) * P_MAP_W + px] === 3 && this.groundMap![(py + 1) * P_MAP_W + px + 1] === 3;
    };
    if (!isRoadTile(x, y)) return false;
    for (let k = 0; k < 12; k++) {
      const dx = this.entrance(k)[0];
      const rawDy = this.entrance(k)[1];
      if (dx >= PORT_NPC_NONE || rawDy >= PORT_NPC_NONE) continue;
      const ey = this.doorEntryY(rawDy);
      if (Math.abs(x - dx) <= 2 && Math.abs(y - ey) <= 2) return false;
      if (Math.abs(x - dx) <= 2 && Math.abs(y - rawDy) <= 2) return false;
    }
    const clearRow = (py: number): boolean => {
      if (py < 2 || py > P_MAP_W - 4) return false;
      for (let cx = x - 2; cx <= x + 2; cx++) if (this.blockedAt((py + 1) * P_MAP_W + cx)) return false;
      return true;
    };
    const clearCol = (px: number): boolean => {
      if (px < 2 || px > P_MAP_W - 4) return false;
      for (let cy = y - 2; cy <= y + 2; cy++) if (this.blockedAt((cy + 1) * P_MAP_W + px)) return false;
      return true;
    };
    if ((clearRow(y - 2) || clearRow(y + 2)) && (clearCol(x - 2) || clearCol(x + 2))) return true;
    if (allowWallSide && this.blockedAt(y * P_MAP_W + x) && clearRow(y + 2)) return true;
    return false;
  },

  /** 重整 NPC */
  placeNpcsCleanly(): void {
    if (!this.groundMap || !this.solidMap) return;
    if (this.port! >= 100) {
      for (let idx = 0; idx < 8; idx++) {
        this.setNpc(idx, 0, PORT_NPC_HIDDEN);
        this.setNpc(idx, 1, PORT_NPC_HIDDEN);
      }
      return;
    }
    if (this.npc(5).d === 1) {
      this.setNpc(5, 0, PORT_NPC_HIDDEN);
      this.setNpc(5, 1, PORT_NPC_HIDDEN);
    }
    const taken: Array<[number, number]> = [];
    const nonGuardTaken: Array<[number, number]> = [];
    const preservedGuards = new Set<number>();
    for (let idx = 4; idx < 8; idx++) {
      const cur = this.npc(idx);
      if (cur.d === 2 && cur.x < P_MAP_W - 2 && cur.y < P_MAP_W - 2 && !this.blockedAt((cur.y + 1) * P_MAP_W + cur.x)) {
        preservedGuards.add(idx);
        taken.push([cur.x, cur.y]);
      }
    }
    const freeFromTaken = (x: number, y: number): boolean =>
      taken.every(([tx, ty]) => Math.abs(tx - x) > 3 || Math.abs(ty - y) > 3);
    const doorTargets: Array<[number, number]> = [];
    for (let k = 0; k < 12; k++) {
      const dx = this.entrance(k)[0];
      const rawDy = this.entrance(k)[1];
      if (dx < P_MAP_W - 1 && rawDy < P_MAP_W - 1) doorTargets.push([dx, this.doorEntryY(rawDy)]);
    }
    const sx = this.vx + this.hx;
    const sy = this.vy + this.hy;
    const npcBlk = new Uint8Array(P_MAP_W * P_MAP_W);
    const seen = new Uint8Array(P_MAP_W * P_MAP_W);
    const q = new Int32Array(P_MAP_W * P_MAP_W);
    const runBfs = (extraX: number, extraY: number): void => {
      npcBlk.fill(0);
      for (let i = 0; i < nonGuardTaken.length; i++) {
        const nx = nonGuardTaken[i][0];
        const ny = nonGuardTaken[i][1];
        for (let oy = Math.max(0, ny - 1); oy <= Math.min(P_MAP_W - 2, ny + 1); oy++) {
          for (let ox = Math.max(0, nx - 1); ox <= Math.min(P_MAP_W - 2, nx + 1); ox++) npcBlk[oy * P_MAP_W + ox] = 1;
        }
      }
      if (extraX >= 0) {
        for (let oy = Math.max(0, extraY - 1); oy <= Math.min(P_MAP_W - 2, extraY + 1); oy++) {
          for (let ox = Math.max(0, extraX - 1); ox <= Math.min(P_MAP_W - 2, extraX + 1); ox++) npcBlk[oy * P_MAP_W + ox] = 1;
        }
      }
      seen.fill(0);
      let head = 0;
      let tail = 0;
      const start = sy * P_MAP_W + sx;
      if (start >= 0 && start < P_MAP_W * P_MAP_W) {
        q[tail++] = start;
        seen[start] = 1;
      }
      while (head < tail) {
        const cur = q[head++];
        const cx = cur % P_MAP_W;
        const cy = Math.trunc(cur / P_MAP_W);
        if (cy > 0) {
          const idx = cur - P_MAP_W;
          if (!seen[idx] && !npcBlk[idx] && !this.blockedAt(cur)) { seen[idx] = 1; q[tail++] = idx; }
        }
        if (cx < P_MAP_W - 2) {
          const idx = cur + 1;
          if (!seen[idx] && !npcBlk[idx] && !this.blockedAt(idx + P_MAP_W)) { seen[idx] = 1; q[tail++] = idx; }
        }
        if (cy < P_MAP_W - 2) {
          const idx = cur + P_MAP_W;
          if (!seen[idx] && !npcBlk[idx] && !this.blockedAt(idx + P_MAP_W)) { seen[idx] = 1; q[tail++] = idx; }
        }
        if (cx > 0) {
          const idx = cur - 1;
          if (!seen[idx] && !npcBlk[idx] && !this.blockedAt(idx + P_MAP_W)) { seen[idx] = 1; q[tail++] = idx; }
        }
      }
    };
    runBfs(-1, -1);
    const reachableDoors = doorTargets.filter(([tx, ty]) => seen[ty * P_MAP_W + tx]);
    const bfsAllDoorsReachable = (candX: number, candY: number): boolean => {
      if (reachableDoors.length === 0) return true;
      runBfs(candX, candY);
      return reachableDoors.every(([tx, ty]) => seen[ty * P_MAP_W + tx]);
    };
    const UW2_NPC_ANCHOR = [0, 1, 2, 4, 0, 1, 2, 4];
    const fallbackAnchors = [0, 1, 4, 3, 2, 6, 8, 9].filter(k => this.entrance(k)[0] < P_MAP_W - 1);
    for (let idx = 0; idx < 8; idx++) {
      if (preservedGuards.has(idx)) continue;
      const cur = this.npc(idx);
      if (cur.x >= PORT_NPC_NONE || cur.y >= PORT_NPC_NONE) continue;
      const prefK = UW2_NPC_ANCHOR[idx];
      const k = this.entrance(prefK)[0] < P_MAP_W - 1 ? prefK : (fallbackAnchors[idx % Math.max(1, fallbackAnchors.length)] ?? 3);
      const doorX = this.entrance(k)[0];
      const ay = this.entrance(k)[1];
      const isStanding = idx >= 4;
      let best: [number, number] | null = null;
      const walkRoomDirs = (tx: number, ty: number): number => {
        let dirs = 0;
        for (const [ox, oy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
          const nx = tx + ox;
          const ny = ty + oy;
          if (nx >= 0 && ny >= 0 && nx < P_MAP_W - 2 && ny < P_MAP_W - 2 && !this.blockedAt((ny + 1) * P_MAP_W + nx) && this.npcSafeSpot(nx, ny, false)) {
            dirs++;
          }
        }
        return dirs;
      };
      const canPlace = (tx: number, ty: number, minDirs: number): boolean =>
        this.npcSafeSpot(tx, ty, isStanding) &&
        (isStanding || walkRoomDirs(tx, ty) >= minDirs) &&
        freeFromTaken(tx, ty) &&
        bfsAllDoorsReachable(tx, ty);
      const dyOrder = isStanding ? [0, 1, 2] : [2, 3, 1, 4];
      const sideOrder = isStanding ? [-3, 3, -4, 4, -5, 5, -6, 6] : [-3, 3, -4, 4, -5, 5, -6, 6, -7, 7, -8, 8];
      for (const minDirs of isStanding ? [0] : [2, 1, 0]) {
        for (const dy of dyOrder) {
          for (const side of sideOrder) {
            const tx = doorX + side;
            const ty = ay + dy;
            if (!canPlace(tx, ty, minDirs)) continue;
            best = [tx, ty];
            break;
          }
          if (best) break;
        }
        if (best) break;
        for (let r = 1; r <= 28 && !best; r++) {
          for (let oy = -r; oy <= r && !best; oy++) {
            for (let ox = -r; ox <= r && !best; ox++) {
              if (Math.abs(ox) !== r && Math.abs(oy) !== r) continue;
              const tx = doorX + ox;
              const ty = ay + oy;
              if (canPlace(tx, ty, minDirs)) best = [tx, ty];
            }
          }
        }
        if (best) break;
      }
      if (best) {
        this.setNpc(idx, 0, best[0]);
        this.setNpc(idx, 1, best[1]);
        taken.push(best);
        nonGuardTaken.push(best);
      } else {
        this.setNpc(idx, 0, PORT_NPC_HIDDEN);
        this.setNpc(idx, 1, PORT_NPC_HIDDEN);
      }
    }
  },
} satisfies ThisType<PortScene>;

export type LoadingMethods = typeof loadingMethods;
