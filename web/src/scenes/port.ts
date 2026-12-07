// scenes/port.ts — 港口场景 (MAIN.EXE seg0:5f0c..6a65, 869f..8c53, 8dfd..8f03, 9453..95f2 与 0FEA 段 1b1a3..1bb49)
import { loadBinary, loadJSON, evictAsset } from "../core/assets.ts";
import type { GameContext, PortAssets } from "../core/context.ts";
import {
  decodeMonsterJson,
  decodePortMapJson,
  decodeWindCurJson,
  decodeWorldMapJson,
  decodeZaDatJson,
} from "../decoders/bin_json.ts";
import type { GameState } from "../game/state.ts";
import { Scenario, ENV_COMMON, ENV_HERO } from "../game/scenario.ts";
import { GameConst, ItemFlag, TreatyFlag } from "../model/flags.ts";
import type { HeroDataView, WorldModel } from "../model/schema_views.ts";
import { getPortNpc, getWorkState, setPortNpc } from "../model/world_helpers.ts";
import { getUI } from "../ui/dos/legacy_presenter.ts";
import type { IGameUI } from "../ui/dos/protocol.ts";
import { getBuildingLabel } from "../ui/speaker_names.ts";
import { captureConsoleText } from "../ui/text_util.ts";
import { Buildings } from "./buildings.ts";
import { Commands } from "./commands.ts";
import { loadDuelAssets } from "./duel.ts";
import { PortMove } from "./portmove.ts";

const pHex = (s: string): Uint8Array => {
  const b = Uint8Array.from((s.match(/../g) || []).map(h => parseInt(h, 16)));
  const o = new Uint8Array(b.length + 1);
  o.set(b);
  return o;
};
const P_MAP_W = 96;
const P_VIEW = 24;
const P_VIEW_X = 96;
const P_VIEW_Y = 8;
const P_CURSORS = [0x2570, 0x29f0, 0x28d0, 0x2690, 0x27b0];        // 1b966: 无 / ↑ / → / ↓ / ←
const pS16 = (v: number): number => (v << 16) >> 16;

interface GaidenExtraHouseDef {
  kStr: string;
  x: number;
  y: number;
  w: number;
  h: number;
  doorX: number;
  doorY: number;
  roadRects: Array<[number, number, number, number]>;
}

// 外传在阿尔及尔(4)与热那亚(8)新增了建筑 7 (海盗总部 / 贝尔蒂家)，动态叠加入 HD 港口布局 (仅外传态生效，不修改本篇 hd_ports.json)
const GAIDEN_HD_EXTRA_HOUSES: Record<number, GaidenExtraHouseDef> = {
  4: {
    kStr: "house_res|7x5|7:4",
    x: 45,
    y: 86,
    w: 7,
    h: 5,
    doorX: 49,
    doorY: 90,
    roadRects: [[49, 90, 2, 1], [42, 86, 3, 7], [43, 91, 9, 2]],
  },
  8: {
    kStr: "house_res|7x5|7:4",
    x: 65,
    y: 37,
    w: 7,
    h: 5,
    doorX: 69,
    doorY: 41,
    roadRects: [[69, 41, 2, 1], [63, 42, 9, 5], [67, 47, 4, 9]],
  },
};

export interface HdBuildingRect {
  kStr: string;
  x: number;
  y: number;
  w: number;
  h: number;
  uvRect: [number, number, number, number] | null;
}

export interface HdShipPlacement {
  spriteIdx: number;
  x: number;
  y: number;
  size: number;
}

export interface HdPropPlacement {
  propIdx: number;
  x: number;
  y: number;
  size: number;
  ground: number;
  uvRect: [number, number, number, number];
}

export interface HdPortLayout {
  style: number;
  tilePx: number;
  buildings: HdBuildingRect[];
  ships: HdShipPlacement[];
  props: HdPropPlacement[];
}

interface HdPortRecord {
  s: number;
  doors?: number[];
  base?: string;
  solid?: string;
  ground?: string;
  b?: Array<[string, number, number, number, number]>;
  ships?: Array<[number, number, number, number]>;
  props?: Array<[number, number, number, number]>;
  _baseDecoded?: Uint8Array;
  _solidDecoded?: Uint8Array;
  _groundDecoded?: Uint8Array | null;
  _buildings?: HdBuildingRect[];
  _ships?: HdShipPlacement[];
  _props?: HdPropPlacement[];
}

export interface HdPortsJson {
  tilePx?: number;
  ports?: HdPortRecord[];
  styles?: Record<number, { sprites?: Record<string, [number, number, number, number]> }>;
  propDefs?: Array<{ col: number; row: number; size?: number; ground?: boolean }>;
  propAtlas?: { cols?: number; rows?: number; cellPx?: number };
}

function decodeHdRle(s: string | undefined, len = 0x2400): Uint8Array {
  const out = new Uint8Array(len);
  if (!s) return out;
  let idx = 0;
  for (const tok of s.split(" ")) {
    if (!tok) continue;
    const star = tok.indexOf("*");
    if (star >= 0) {
      const v = parseInt(tok.slice(0, star), 16);
      const cnt = parseInt(tok.slice(star + 1), 10);
      out.fill(v, idx, Math.min(len, idx + cnt));
      idx += cnt;
    } else if (idx < len) {
      out[idx++] = parseInt(tok, 16);
    }
  }
  return out;
}

export async function loadPortAssets(ctx: GameContext): Promise<PortAssets> {
  const A = ctx.ASSETS;
  const [zaJson, mapJson, data, windJson, portchipMeta, colony, itemMes, commands, worldmapJson, sea, battle, fleet, duel, monsterJson, hdPorts] = await Promise.all([
    loadJSON(A + "/data/za_dat.json"),
    loadJSON(A + "/data/portmap.json"),
    loadJSON<PortAssets["data"]>(A + "/data/port.json"),
    loadJSON(A + "/data/windcur.json"),
    loadJSON<{ chipNo: number[]; tilesets: number[][] }>(A + "/data/portchip.json"),
    loadJSON(A + "/text/colony.json"),
    loadJSON<PortAssets["itemMes"]>(A + "/text/item_mes.json"),
    loadJSON(A + "/data/commands.json"),
    loadJSON(A + "/data/worldmap.json"),
    loadJSON(A + "/data/sea.json"),
    loadJSON(A + "/data/battle.json"),
    loadJSON<PortAssets["fleet"]>(A + "/data/fleet.json"),
    loadDuelAssets(A, loadBinary, loadJSON),
    loadJSON(A + "/data/monster.json"),
    loadJSON(A + "/data/hd_ports.json").catch(() => null),
  ]);
  const za = decodeZaDatJson(zaJson);
  const map = decodePortMapJson(mapJson);
  const wind = decodeWindCurJson(windJson);
  const worldmap = decodeWorldMapJson(worldmapJson);
  const monster = decodeMonsterJson(monsterJson);
  data.bld2 = await loadJSON<Record<string, unknown>>(A + "/data/buildings2.json");
  // 已解码为紧凑 TypedArray/结构的数据立即退出 assets 缓存，避免双倍保留大 JSON 对象
  for (const rel of ["za_dat.json", "portmap.json", "windcur.json", "worldmap.json", "monster.json"]) {
    evictAsset(`${A}/data/${rel}`);
  }
  // 仅预加载常驻轻量 HUD 图集；7 套港口、海面、海战、赌博图集全部按进入场景按需加载并在离开时释放
  if (ctx.art) {
    const hudSheets = ["compass", "seacompass", "dials", "supply_icons", "hud_buttons"];
    await ctx.art.preloadUrls(hudSheets.map(s => ctx.art.sheetUrl(s)));
  }
  const result: PortAssets = {
    za,
    map,
    data,
    wind,
    chipNo: portchipMeta.chipNo,
    tilesets: portchipMeta.tilesets,
    colony,
    itemMes,
    commands,
    worldmap,
    sea,
    battle,
    fleet,
    duel,
    monster,
    hdPorts,
  };
  ctx._uw2PortOverrides = { za, map, colony, itemMes };
  if (ctx.campaign === "gaiden" && ctx.gaidenAssets) {
    result.za = ctx.gaidenAssets.za as Uint8Array;
    result.map = ctx.gaidenAssets.map as Uint8Array;
    result.colony = ctx.gaidenAssets.colony as PortAssets["colony"];
    result.itemMes = ctx.gaidenAssets.itemMes as PortAssets["itemMes"];
  }
  return result;
}

export class PortScene {
  c: GameContext;
  P: PortAssets;
  F: Record<string, Uint8Array>;
  months: Uint8Array[];
  nations: Uint8Array[];
  goods: Uint8Array[];
  cache: Int16Array;
  door: Uint8Array;
  bd78: Uint8Array;
  phase: number;
  toggle: number;
  talkCool: number;
  needle: number;
  cursor: number;
  bdba: number;
  tileCache: Map<number, unknown>;
  map!: Uint8Array;
  chipSetName?: string;
  hdBaseMap: Uint8Array | null = null;
  hdSolid: Uint8Array | null = null;
  hdGroundMap: Uint8Array | null = null;
  hdLayout: HdPortLayout | null = null;
  buildings?: Buildings;
  commands?: Commands;
  pmTarget?: number;
  pendingCmd?: number | string | { type: string; tab?: number; slotKey?: number | "auto"; itemId?: number };
  _pendingTeleportSea?: boolean | { x: number; y: number };
  _hdNeedNpcClean?: boolean;
  _npcFrames?: number[];
  _lastDir?: number;
  _rawCutsceneCamera?: boolean;
  _overrideHeroSpriteRow?: number | null;
  _hideHeroSprite?: boolean;
  _extraCutsceneSprites?: Array<{ wx: number; wy: number; spriteIdx: number }> | null;
  oldVx = 0;
  oldVy = 0;
  lastTalkCode = 0;

  get ui(): IGameUI { return getUI(this.c); }

  constructor(ctx: GameContext, P: PortAssets) {
    this.c = ctx;
    this.P = P;
    const F = P.data.fmt as Record<string, string>;
    this.F = {};
    for (const k in F) this.F[k] = pHex(F[k]);
    this.months = (P.data.months as string[]).map(pHex);
    this.nations = (P.data.nations as string[]).map(pHex);
    this.goods = (P.data.goods as string[]).map(pHex);
    this.cache = new Int16Array(P_VIEW * P_VIEW).fill(-1);
    this.door = new Uint8Array(24);       // DS:0904
    this.bd78 = new Uint8Array(4);
    this.phase = 0;                        // [8b0a]
    this.toggle = 0;                       // [8b1e]
    this.talkCool = 10;                    // [8b08]
    this.needle = 0xff;                    // [8c1d]
    this.cursor = 0xffff;                  // [06d6]
    this.bdba = 0;
    this.tileCache = new Map();
  }

  get st(): GameState { return this.c.state; }
  get m(): WorldModel { return this.c.state.model; }
  commandsObj(): Commands { return (this.commands ??= new Commands(this)); }
  get port(): number { return this.m.globals.port; }

  // ---- 状态字段 (具名访问) ----
  get vx(): number { return pS16(this.m.globals.portViewX); }
  set vx(v: number) { this.m.globals.portViewX = v; }
  get vy(): number { return pS16(this.m.globals.portViewY); }
  set vy(v: number) { this.m.globals.portViewY = v; }
  get hx(): number { return pS16(this.m.globals.heroWinX); }
  set hx(v: number) { this.m.globals.heroWinX = v; }
  get hy(): number { return pS16(this.m.globals.heroWinY); }
  set hy(v: number) { this.m.globals.heroWinY = v; }
  npc(i: number) { return getPortNpc(this.m, i); }
  setNpc(i: number, k: number, v: number): void { setPortNpc(this.m, i, k, v); }
  get time(): number { return this.c.rt!.time; }

  // ================= 进港 seg0:8c53 =================
  async enter(opts: { immediate?: boolean } = {}): Promise<void> {
    const { palette, sys } = this.c;
    const g = this.m.globals;
    if (palette!.ending) {
      await palette!.fadeBlack();
      return;
    }
    const immediate = !!opts.immediate;
    if (!immediate) await palette!.fadeBlack();
    const changedPort = g.lastPort !== this.port;
    const enteringFromSea = g.lastPort === GameConst.EMPTY_SLOT;
    this.loadZa();                                                    // 88a7 (移植版没有常驻的 DS:0904, 每次进港重新取得)
    this.loadPort();                                                  // 88e9 (先淡黑再切换港图与高清碰撞表，避免进港闪错图块及用旧港地图做 NPC 寻路)
    await this.ui.stage.preloadPortAssets(this);
    if (changedPort) {
      if (enteringFromSea) {
        const ex = this.door[6];
        const ey = this.doorEntryY(this.door[7]);  // [090a]/[090b] = 第 3 个入口 (码头)
        this.vy = ey - 13;
        this.vx = ex - 12;
        if (this.vx < 0) this.vx = 0;
        else if (this.vx >= 0x48) this.vx = 0x48;
        if (this.vy < 0) this.vy = 0;
        else if (this.vy >= 0x48) this.vy = 0x48;
        this.hx = ex - this.vx;
        this.hy = ey - this.vy + 1;
        this.initNpcs();                                              // 8b3b
      }
      g.lastPort = this.port;
      this.talkCool = 10;
    }
    if (this.heroBlocked() && this.door[6] < 0x5f && this.door[7] < 0x5f) {
      const ex = this.door[6];
      const ey = this.doorEntryY(this.door[7]);
      this.vy = Math.max(0, Math.min(0x47, ey - 13));
      this.vx = Math.max(0, Math.min(0x47, ex - 12));
      this.hx = Math.max(0, Math.min(23, ex - this.vx));
      this.hy = Math.max(0, Math.min(23, ey - this.vy + 1));
    }
    // 防御性修复：若旧档/初始态中站立 NPC 表全为 0 (npc(5)/npc(7) 均为 d=0 商贩)，重跑 initNpcs() 恢复狗/卫兵/老人
    if (this.npc(5).d === 0 && this.npc(7).d === 0) this.initNpcs();
    if (!this.night()) this.placeHdNpcsCleanly();
    sys.mouseHide();
    this.toggle = 0;
    this.c.scr.clear(0);
    this.bdba = this.vy * P_MAP_W + this.vx;
    palette!.selectTimePalette(this.time, false, g.weather);          // 0fea:98ce = 1976e (先设置目标调色盘供 HD 文字取色)
    if (immediate) {
      palette!.cur.set(palette!.target);
      palette!.writeDAC();
    }
    this.redraw();                                                    // 0fea:b303 = 1b1a3
    this.panels();                                                    // 8894
    this.c.scr.setAtmosphere?.({ active: true, atSea: false });
    this.ui.primitives.setDialog(null);
    this.ui.stage.enterPort(this);
    this.buildings ??= new Buildings(this);
    if (!this.c.noEvents) {
      const sc = (this.c.events ??= new Scenario(this.c));
      sc.scene = this;
      if (immediate) {
        setTimeout(() => {
          if (this.c.events === sc && !this.c.halted) void sc.preload();
        }, 180);
      } else {
        void sc.preload();
      }
    }
    this.needle = 0xff;
    this.portBgm();                                                   // 0fea:b516 = 1b3b6
    sys.mouseShow();
    if (!immediate) await palette!.fadeToTarget();
  }

  // 88a7: ZA_DAT.DAT 第 min(港,100) 笔 24 bytes → DS:0904
  loadZa(): void {
    const m = Math.min(this.port, 100);
    const hdPack = this.P.hdPorts as HdPortsJson | null | undefined;
    const hdDoors = hdPack?.ports?.[m]?.doors;
    if (hdDoors && hdDoors.length >= 24) {
      for (let i = 0; i < 24; i++) this.door[i] = hdDoors[i];
      const extra = this.m.isGaiden ? GAIDEN_HD_EXTRA_HOUSES[m] : null;
      if (extra && this.door[14] >= 0x5f) {
        this.door[14] = extra.doorX;
        this.door[15] = extra.doorY;
      }
    } else {
      this.door.set(this.P.za.subarray(m * 24, m * 24 + 24));
    }
  }

  // 88e9: 图块组 (CHIP_NO.DAT) / 参数 bd78 / 地图; 港口编号 >= 100 用第 3 组与第 100 张
  loadPort(): void {
    const p = this.port;
    const set = p < 100 ? this.P.chipNo[p] : 3;
    this.chipSetName = `portchip_${set}`;
    this.bd78.set(this.P.tilesets[set]);
    const m = p < 100 ? p : 100;
    this.map = this.P.map.subarray(m * 0x2400, (m + 1) * 0x2400);
    this.tileCache.clear();
    const hdPack = this.P.hdPorts as HdPortsJson | null | undefined;
    const hdRec = hdPack?.ports?.[m];
    if (hdRec && hdPack?.styles?.[hdRec.s]) {
      hdRec._baseDecoded ??= decodeHdRle(hdRec.base, 0x2400);
      hdRec._solidDecoded ??= decodeHdRle(hdRec.solid, 0x2400);
      hdRec._groundDecoded ??= hdRec.ground ? decodeHdRle(hdRec.ground, 0x2400) : null;
      const spMap = hdPack.styles[hdRec.s].sprites || {};
      if (!hdRec._buildings) {
        hdRec._buildings = (hdRec.b || []).map(([kStr, x, y, w, h]) => ({
          kStr, x, y, w, h, uvRect: spMap[kStr] || null,
        })).filter(b => b.uvRect);
      }
      if (!hdRec._ships) {
        hdRec._ships = (hdRec.ships || []).map(([spriteIdx, x, y, size]) => ({
          spriteIdx, x, y, size,
        }));
      }
      if (!hdRec._props) {
        const pDefs = hdPack.propDefs || [];
        const pAtlas = hdPack.propAtlas || { cols: 4, rows: 3, cellPx: 256 };
        const cols = pAtlas.cols || 4;
        const rows = pAtlas.rows || 3;
        const padU = 1 / Math.max(1, cols * (pAtlas.cellPx || 256));
        const padV = 1 / Math.max(1, rows * (pAtlas.cellPx || 256));
        hdRec._props = (hdRec.props || []).map(([propIdx, x, y, scale]): HdPropPlacement | null => {
          const def = pDefs[propIdx];
          if (!def) return null;
          return {
            propIdx,
            x,
            y,
            size: (def.size || 1.5) * (scale || 1),
            ground: def.ground ? 1 : 0,
            uvRect: [
              def.col / cols + padU,
              def.row / rows + padV,
              (def.col + 1) / cols - padU,
              (def.row + 1) / rows - padV,
            ],
          };
        }).filter((x): x is HdPropPlacement => Boolean(x));
      }
      let solidBuf = hdRec._solidDecoded;
      let groundBuf = hdRec._groundDecoded;
      let buildings = hdRec._buildings;
      const extra = this.m.isGaiden ? GAIDEN_HD_EXTRA_HOUSES[m] : null;
      if (extra && spMap[extra.kStr]) {
        solidBuf = new Uint8Array(hdRec._solidDecoded);
        for (let yy = extra.y; yy < extra.y + extra.h; yy++) {
          for (let xx = extra.x; xx < extra.x + extra.w; xx++) {
            const isDoorGap = yy === extra.y + extra.h - 1 && (xx === extra.doorX || xx === extra.doorX + 1);
            if (!isDoorGap) solidBuf[yy * P_MAP_W + xx] = 1;
          }
        }
        if (hdRec._groundDecoded && Array.isArray(extra.roadRects)) {
          groundBuf = new Uint8Array(hdRec._groundDecoded);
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
          ...hdRec._buildings,
          { kStr: extra.kStr, x: extra.x, y: extra.y, w: extra.w, h: extra.h, uvRect: spMap[extra.kStr] },
        ];
      }
      this.hdBaseMap = hdRec._baseDecoded;
      this.hdSolid = solidBuf;
      this.hdGroundMap = groundBuf;
      this.hdLayout = {
        style: hdRec.s,
        tilePx: hdPack.tilePx || 96,
        buildings,
        ships: hdRec._ships,
        props: hdRec._props,
      };
    } else {
      this.hdBaseMap = null;
      this.hdSolid = null;
      this.hdGroundMap = null;
      this.hdLayout = null;
    }
  }

  // 8b3b: 行人初始位置
  initNpcs(): void {
    const D = this.door;
    for (let si = 0, di = 0; si < 4; si++) {
      if (si === 3) di++;
      const k = (di + si) * 2;
      const x = D[k];
      const y = D[k + 1];
      if (x >= 0xfe || y >= 0xfe) {
        this.setNpc(si, 0, 0xff);
        this.setNpc(si, 1, 0xff);
        this.setNpc(si, 2, 2);
        this.setNpc(si + 4, 0, 0xff);
        this.setNpc(si + 4, 1, 0xff);
        this.setNpc(si + 4, 2, si);
        continue;
      }
      this.setNpc(si, 0, x - 2);
      this.setNpc(si, 1, y + 1);
      this.setNpc(si, 2, 2);
      this.setNpc(si + 4, 0, x + 2);
      this.setNpc(si + 4, 1, y + 1);
      this.setNpc(si + 4, 2, si);
      if (si === 2) {
        this.setNpc(si, 0, x);
        this.setNpc(si, 1, y);
        this.setNpc(si + 4, 0, 0xff);
        this.setNpc(si + 4, 1, 0xff);
      }
    }
    const m = this.m;
    const nation = m.port(this.port).region & 7;
    if (!this.night() && nation < 6) {
      const di = m.heroPerson().face & 15;
      const wy = this.doorEntryY(this.door[7]);
      if ((m.country(nation).getTreaties(di) & TreatyFlag.BLOCKADE)
        && this.door[6] - this.hx === this.vx
        && wy - this.hy - this.vy + 1 === 0) {
        for (let si = 0; si < 3; si++) {
          this.setNpc(si + 4, 0, (si - 1) * 2 + this.door[6]);
          this.setNpc(si + 4, 1, (si % 2) + wy + 2);
          this.setNpc(si + 4, 2, 2);
        }
      }
    }
  }

  /** HD 模式下判定 (x,y) 对 NPC 是否安全 */
  hdNpcSafeSpot(x: number, y: number, allowWallSide = false): boolean {
    if (!this.hdGroundMap || !this.hdSolid) return true;
    const isRoadTile = (px: number, py: number): boolean => {
      if (px < 2 || py < 2 || px > 0x5c || py > 0x5c) return false;
      if (this.blockedAt((py + 1) * P_MAP_W + px)) return false;
      return this.hdGroundMap![(py + 1) * P_MAP_W + px] === 3 && this.hdGroundMap![(py + 1) * P_MAP_W + px + 1] === 3;
    };
    if (!isRoadTile(x, y)) return false;
    for (let k = 0; k < 12; k++) {
      const dx = this.door[k * 2];
      const rawDy = this.door[k * 2 + 1];
      if (dx >= 0xfe || rawDy >= 0xfe) continue;
      const ey = this.doorEntryY(rawDy);
      if (Math.abs(x - dx) <= 2 && Math.abs(y - ey) <= 2) return false;
      if (Math.abs(x - dx) <= 2 && Math.abs(y - rawDy) <= 2) return false;
    }
    const clearRow = (py: number): boolean => {
      if (py < 2 || py > 0x5c) return false;
      for (let cx = x - 2; cx <= x + 2; cx++) if (this.blockedAt((py + 1) * P_MAP_W + cx)) return false;
      return true;
    };
    const clearCol = (px: number): boolean => {
      if (px < 2 || px > 0x5c) return false;
      for (let cy = y - 2; cy <= y + 2; cy++) if (this.blockedAt((cy + 1) * P_MAP_W + px)) return false;
      return true;
    };
    if ((clearRow(y - 2) || clearRow(y + 2)) && (clearCol(x - 2) || clearCol(x + 2))) return true;
    if (allowWallSide && this.blockedAt(y * P_MAP_W + x) && clearRow(y + 2)) return true;
    return false;
  }

  /** HD 模式下重整 NPC */
  placeHdNpcsCleanly(): void {
    if (!this.hdGroundMap || !this.hdSolid) return;
    if (this.port >= 100) {
      for (let idx = 0; idx < 8; idx++) {
        this.setNpc(idx, 0, 0xff);
        this.setNpc(idx, 1, 0xff);
      }
      return;
    }
    if (this.npc(5).d === 1) {
      this.setNpc(5, 0, 0xff);
      this.setNpc(5, 1, 0xff);
    }
    const taken: Array<[number, number]> = [];
    const nonGuardTaken: Array<[number, number]> = [];
    const preservedGuards = new Set<number>();
    for (let idx = 4; idx < 8; idx++) {
      const cur = this.npc(idx);
      if (cur.d === 2 && cur.x < 0x5e && cur.y < 0x5e && !this.blockedAt((cur.y + 1) * P_MAP_W + cur.x)) {
        preservedGuards.add(idx);
        taken.push([cur.x, cur.y]);
      }
    }
    const freeFromTaken = (x: number, y: number): boolean =>
      taken.every(([tx, ty]) => Math.abs(tx - x) > 3 || Math.abs(ty - y) > 3);
    const doorTargets: Array<[number, number]> = [];
    for (let k = 0; k < 12; k++) {
      const dx = this.door[k * 2];
      const rawDy = this.door[k * 2 + 1];
      if (dx < 0x5f && rawDy < 0x5f) doorTargets.push([dx, this.doorEntryY(rawDy)]);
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
        for (let oy = Math.max(0, ny - 1); oy <= Math.min(0x5e, ny + 1); oy++) {
          for (let ox = Math.max(0, nx - 1); ox <= Math.min(0x5e, nx + 1); ox++) npcBlk[oy * P_MAP_W + ox] = 1;
        }
      }
      if (extraX >= 0) {
        for (let oy = Math.max(0, extraY - 1); oy <= Math.min(0x5e, extraY + 1); oy++) {
          for (let ox = Math.max(0, extraX - 1); ox <= Math.min(0x5e, extraX + 1); ox++) npcBlk[oy * P_MAP_W + ox] = 1;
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
        const cy = (cur / P_MAP_W) | 0;
        if (cy > 0) {
          const idx = cur - P_MAP_W;
          if (!seen[idx] && !npcBlk[idx] && !this.blockedAt(cur)) { seen[idx] = 1; q[tail++] = idx; }
        }
        if (cx < 0x5e) {
          const idx = cur + 1;
          if (!seen[idx] && !npcBlk[idx] && !this.blockedAt(idx + P_MAP_W)) { seen[idx] = 1; q[tail++] = idx; }
        }
        if (cy < 0x5e) {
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
    const fallbackAnchors = [0, 1, 4, 3, 2, 6, 8, 9].filter(k => this.door[k * 2] < 0x5f);
    for (let idx = 0; idx < 8; idx++) {
      if (preservedGuards.has(idx)) continue;
      const cur = this.npc(idx);
      if (cur.x >= 0xfe || cur.y >= 0xfe) continue;
      const prefK = UW2_NPC_ANCHOR[idx];
      const k = this.door[prefK * 2] < 0x5f ? prefK : (fallbackAnchors[idx % Math.max(1, fallbackAnchors.length)] ?? 3);
      const ax = this.door[k * 2];
      const ay = this.door[k * 2 + 1];
      const isStanding = idx >= 4;
      let best: [number, number] | null = null;
      const walkRoomDirs = (tx: number, ty: number): number => {
        let dirs = 0;
        for (const [ox, oy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
          const nx = tx + ox;
          const ny = ty + oy;
          if ((nx & 0xffff) < 0x5e && (ny & 0xffff) < 0x5e && !this.blockedAt((ny + 1) * P_MAP_W + nx) && this.hdNpcSafeSpot(nx, ny, false)) {
            dirs++;
          }
        }
        return dirs;
      };
      const canPlace = (tx: number, ty: number, minDirs: number): boolean =>
        this.hdNpcSafeSpot(tx, ty, isStanding) &&
        (isStanding || walkRoomDirs(tx, ty) >= minDirs) &&
        freeFromTaken(tx, ty) &&
        bfsAllDoorsReachable(tx, ty);
      const dyOrder = isStanding ? [0, 1, 2] : [2, 3, 1, 4];
      const sideOrder = isStanding ? [-3, 3, -4, 4, -5, 5, -6, 6] : [-3, 3, -4, 4, -5, 5, -6, 6, -7, 7, -8, 8];
      for (const minDirs of isStanding ? [0] : [2, 1, 0]) {
        for (const dy of dyOrder) {
          for (const side of sideOrder) {
            const tx = ax + side;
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
              const tx = ax + ox;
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
        this.setNpc(idx, 0, 0xff);
        this.setNpc(idx, 1, 0xff);
      }
    }
  }

  // 615d 夜间 (时刻 < 12 或 >= 60)
  night(): boolean {
    const t = this.time;
    return t < 12 || t >= 0x3c;
  }

  // 1b3b6 依地区播放港口音乐
  portBgm(): void {
    const T = [0, 0, 0, 1, 2, 1, 1, 1, 1, 2, 3, 4, 4];
    const song = this.port < 100 ? T[this.m.portEconomy(this.port).priceRegion] + 10 : 15;
    this.c.bgm.playSong(song);
  }

  // ================= 绘图 =================
  drawTileAt(t: number, dx: number, dy: number): void {
    this.c.art?.drawSheetTile(this.c.scr, this.chipSetName || "portchip_0", t, dx, dy);
  }

  clearCache(): void { this.cache.fill(-1); }

  drawMap(): void {
    this.ui.stage.runClassicOnly(() => {
      const M = this.map;
      for (let r = 0; r < P_VIEW; r++) {
        for (let c = 0; c < P_VIEW; c++) {
          const t = M[(this.bdba + r * P_MAP_W + c) & 0xffff];
          const k = r * P_VIEW + c;
          if (this.cache[k] === t) continue;
          this.cache[k] = t;
          this.drawTileAt(t, P_VIEW_X + c * 16, P_VIEW_Y + r * 16);
        }
      }
    });
  }

  invalidate(k: number): void {
    for (const d of [0, 1, P_VIEW, P_VIEW + 1]) {
      if (k + d < this.cache.length) this.cache[k + d] = -1;
    }
  }

  drawFigure(x: number, y: number, off: number): void {
    this.ui.stage.runClassicOnly(() => {
      const M = this.map;
      const i = (y + this.vy) * P_MAP_W + x + this.vx;
      const dx = (x + 6) * 16;
      const dy = y * 16 + 8;
      this.drawTileAt(M[i], dx, dy);
      this.drawTileAt(M[i + 1], dx + 16, dy);
      this.drawTileAt(M[i + 0x60], dx, dy + 16);
      this.drawTileAt(M[i + 0x61], dx + 16, dy + 16);
      const localIdx = Math.floor(off / 0x280);
      const globalIdx = localIdx < 8 ? this.m.globals.hero * 8 + localIdx : 48 + (localIdx - 8);
      this.c.art?.drawSheetTile(this.c.scr, "chars", globalIdx, dx, dy, { transparent: true });
    });
    this.invalidate(y * P_VIEW + x);
  }

  drawHero(x: number, y: number, dir: number): void {
    this._lastDir = dir;
    this.phase ^= 0x280;
    this.drawFigure(x, y, dir * 0x500 + this.phase);
    this.invalidate(y * P_VIEW + x);
  }

  redraw(): void {
    this.ui.primitives.setDialog(null);
    this.ui.stage.clearOverlays();
    this.clearCache();
    this.drawMap();
    this.drawHero(this.hx, this.hy, 2);
    if (this.port !== 0xff) this.ui.stage.enterPort(this);
    this.c.scr.dirty = true;
  }

  needleDraw(base: number): void {
    const n = this.needle;
    if (n === 0xff) return;
    const col = n === 1 ? 0x45 : n === 3 ? 0x3f : 0x42;
    const y = n === 0 ? 0x130 : n === 2 ? 0x170 : 0x150;
    this.c.art?.drawSheetTile(this.c.scr, "compass", n + base, col * 8, y);
  }

  compass(dir: number): void {
    if (this.needle === dir) return;
    const { sys } = this.c;
    sys.mouseHide();
    this.needleDraw(0);
    if (!this.c.sys?.timer?.virtual || (this.m.globals.options & 1)) {
      this.needle = dir;
      this.needleDraw(4);
    } else {
      this.needle = 0xff;
    }
    sys.mouseShow();
  }

  panels(): void {
    const s = this.c.sys;
    s.mouseHide();
    this.panel();
    this.panel();
    s.mouseShow();
    this.c.hud?.updatePort(this);
  }

  panel(): void {
    this.ui.stage.runClassicOnly(() => {
      const { con, printf, message } = this.c;
      const m = this.m;
      const g = m.globals;
      const F = this.F;
      const rt = this.c.rt!;
      const P = this.port;
      con!.puts(F.color);
      con!.setCursor(6, 0x10);
      printf!(F.year, rt.year + 1);
      con!.setCursor(3, 0x28);
      printf!(F.date, this.months[rt.month], rt.day + 1);
      con!.setCursor(1, 0x90);
      const t = rt.time;
      printf!(F.clock, ((Math.floor(t / 3) + 11) % 12) + 1, (t % 3) * 20, t >= 0x24 ? 0x50 : 0x41);
      con!.left = 5;
      con!.lineH = 0x28;
      con!.right = 0x4f;
      const hd = m.heroInfo();
      let fame = hd.tradeFame;
      if (hd.pirateFame > fame) fame = hd.pirateFame;
      if (hd.adventureFame > fame) fame = hd.adventureFame;
      con!.setCursor(6, 0xf8);
      printf!(F.fame, fame);
      con!.setCursor(5, 0x140);
      const money = g.money;
      printf!(F.money, money % 10000, Math.trunc(money / 10000));
      con!.lineH = 0x10;
      con!.left = 0x3d;
      con!.setCursor(0x3d, 8);
      if (P < 100) {
        message!(0x181 + m.portEconomy(P).priceRegion);
        con!.puts(F.empty);
      } else {
        con!.puts(F.supply);
      }
      this.c.scr.fillCols(0x3d, 0x18, 0x12, 0x10, 7);
      printf!(F.portName, m.port(P).nameBytes);
      if (P < 100) {
        con!.left = 0x46;
        con!.lineH = 0x20;
        const E = m.portEconomy(P);
        con!.setCursor(0x46, 0x60);
        let sum = 0;
        for (let i = 0; i < 10; i++) sum += E.getPrices(i);
        printf!(F.economy, pS16(E.commerce), E.commerceInvest, pS16(E.industry), E.industryInvest, Math.trunc(sum / 10) + 50);
      }
      con!.lineH = 0x18;
    });
  }

  wallpaper(mode: number): void {
    const s = this.c.scr;
    const g = this.c.gfx!;
    for (let r = 0; r < 6; r++) {
      for (let k = 0; k < 3; k++) {
        s.glyphMode(k * 16 + 12, r * 64 + 8, 8, 0x40, g.subarray(0x3ca0), mode);
        s.glyphMode(k * 16 + 20, r * 64 + 40, 8, 0x20, g.subarray(0x3ca0), mode);
        s.glyphMode(k * 16 + 20, r * 64 + 8, 8, 0x20, g.subarray(0x3da0), mode);
      }
    }
  }

  async interior(k: number): Promise<void> {
    if (this.port === GameConst.EMPTY_SLOT) return;
    await this.ui.stage.enterPortInterior(this, async () => {
      const { art } = this.c;
      const picId = k === 10 && this.colonyChurch() ? 0x14 : k + 6;
      const entry = art?.graphEntry?.("GRAPH.DAT", picId);
      if (entry) await art.loadImage(`${art.baseUrl}/${entry.path}`);
      this.ui.stage.enterBuilding(this, k, picId);
    });
  }

  colonyChurch(): boolean { return this.port < 100 && this.P.chipNo[this.port] === 2; }

  // ================= 行人 =================
  outOfView(x: number, y: number): boolean {
    return !(this.vx <= x && this.vx + 0x17 > x && this.vy <= y && this.vy + 0x17 > y);
  }

  blockedAt(i: number): number {
    if (this.hdSolid) {
      return (this.hdSolid[i] | this.hdSolid[i + 1]) ? 1 : 0;
    }
    const M = this.map;
    const [, P1, P2, P3] = this.bd78;
    const m0 = M[i];
    const m1 = M[i + 1];
    if (m0 >= P2) return 1;
    if (m1 >= P1 && m1 < P2) return 1;
    if (m1 >= P3) return 1;
    return 0;
  }

  heroBlocked(): number {
    return this.blockedAt((this.hy + this.vy) * P_MAP_W + this.hx + this.vx + P_MAP_W);
  }

  collide(self: number, x: number, y: number): number {
    if (this.night()) return 0;
    for (let b = 0; b < 8; b++) {
      if (b === self) continue;
      const n = this.npc(b);
      if (n.x - 1 <= x && n.x + 1 >= x && n.y - 1 <= y && n.y + 1 >= y) return b > 3 && n.d === 2 ? 7 : b + 1;
    }
    if (self === -1) return 0;
    const hx = this.hx + this.vx;
    const hy = this.hy + this.vy;
    if (hx >= x - 1 && hx <= x + 1 && hy >= y - 1 && hy <= y + 1) return 1;
    return 0;
  }

  npcs(): void {
    if (this.night()) {
      this._hdNeedNpcClean = true;
      this.initNpcs();
      return;
    }
    if (this._hdNeedNpcClean) {
      this._hdNeedNpcClean = false;
      this.placeHdNpcsCleanly();
    }
    const rng = this.c.sys.rng;
    const frames = (this._npcFrames ??= [0, 0, 0, 0]);
    for (let si = 4; si < 8; si++) {
      const n = this.npc(si);
      if (this.outOfView(n.x, n.y)) {
        frames[si - 4] = (this.toggle ^ si) & 1;
        continue;
      }
      const f = rng.random(2);
      frames[si - 4] = f;
      const fr = f + (n.d + 12) * 2;
      this.drawFigure(n.x - this.vx, n.y - this.vy, fr * 0x280);
    }
    for (let di = 0; di < 4; di++) {
      const n = this.npc(di);
      let x = n.x;
      let y = n.y;
      const dir = rng.random(10) === 0 ? rng.random(4) : n.d;
      if (rng.random(3) === 0) {
        if (dir & 1) x = dir === 1 ? n.x + 1 : n.x - 1;
        else y = dir === 0 ? n.y - 1 : n.y + 1;
      }
      const set = (di & 1) * 4 + dir + 4;
      let nd: number;
      const hdStayOnRoad = !this.hdGroundMap || this.hdNpcSafeSpot(x, y);
      if (!this.collide(di, x, y) && (x & 0xffff) < 0x5e && (y & 0xffff) < 0x5e && !this.blockedAt((y + 1) * P_MAP_W + x) && hdStayOnRoad) {
        if (!this.outOfView(x, y)) this.drawFigure(x - this.vx, y - this.vy, set * 0x500 + (((x + y) & 1) === 0 ? 0x280 : 0));
        this.setNpc(di, 0, x);
        this.setNpc(di, 1, y);
        nd = dir;
      } else {
        if (!this.outOfView(n.x, n.y)) this.drawFigure(n.x - this.vx, n.y - this.vy, set * 0x500 + (((n.x + n.y) % 2) === 0 ? 0x280 : 0));
        nd = (rng.random(3) + dir - 1) & 3;
      }
      this.setNpc(di, 2, nd);
    }
  }

  async talk(code: number): Promise<void> {
    const { sys, win, menu, message } = this.c;
    const m = this.m;
    const P = this.port;
    const port = m.port(P);
    const nation = port.region & 7;
    const emit = (): void => {
      switch (code) {
        case 1:
          if (P < 100) message!(0x282 + P);
          else message!(0x242, port.nameBytes);
          break;
        case 2: message!((this.c.rt!.day % 10) + 0x276); break;
        case 3: {
          const cache = m.usedShipCache(0);
          let k = 0;
          while (k < 5 && cache.getShipTypes(k) === GameConst.EMPTY_SLOT) k++;
          if (k < 5) message!(0x280, m.ship(cache.getShipTypes(k) + 40).nameBytes);
          else message!(0x281);
          break;
        }
        case 4: message!(nation + 0x26f); break;
        case 5:
          if (P >= 100) {
            message!(0x242, port.nameBytes);
            break;
          }
          if (this.isCapital()) {
            message!(0x243, this.nations[nation], port.nameBytes);
            break;
          }
          if (nation !== 6) message!(0x244, this.nations[nation], port.region & 0x80 ? this.F.colony : this.F.ally, port.nameBytes);
          else message!(0x245, port.nameBytes);
          break;
        case 6: message!((P % 3) + 0x26b); break;
        case 7: message!(0x26e, this.nations[m.heroPerson().face & 15]); break;
        case 8: {
          message!(0x268);
          const g = P < 100 ? m.portEconomy(P).specialtyGood : GameConst.EMPTY_SLOT;
          if (g !== GameConst.EMPTY_SLOT && g < this.goods.length && this.goods[g]) message!(0x269, this.goods[g]);
          else message!(0x26a);
          break;
        }
      }
    };
    const npcSpeaker = code === 7 ? "卫兵" : code === 6 ? "市民" : "港内行人";
    await this.ui.primitives.promptDialog(
      {
        buildText: () => captureConsoleText(this.c, emit),
        speaker: npcSpeaker,
        beforeWait: () => sys.flush(),
      },
      async () => {
        sys.mouseHide();
        win!.shadowedSaved(0x10, 0xa0, 0x24, 0x80, 0);
        emit();
        sys.flush();
        sys.mouseShow();
        await menu!.waitPrompt();
        sys.mouseHide();
        await win!.close();
        sys.mouseShow();
      },
    );
  }

  isCapital(): boolean {
    for (let i = 0; i < 6; i++) if (this.m.country(i).capitalPort === this.port) return true;
    return false;
  }

  // ================= 主角移动 66be =================
  async move(dir: number): Promise<0 | 1> {
    const { sys } = this.c;
    const dx = dir === 1 ? 1 : dir === 3 ? -1 : 0;
    const dy = dir === 2 ? 1 : dir < 1 ? -1 : 0;
    let face = dir;
    const ox = this.hx;
    const oy = this.hy;
    let di = dx;
    let si = dy;
    moved: {
      if (ox + dx < 0 || ox + dx >= 0x17 || oy + dy < 0 || oy + dy >= 0x17) break moved;
      this.oldVy = this.vy;
      this.oldVx = this.vx;
      const code = this.collide(-1, this.vx + ox + dx, oy + this.vy + dy);
      if (code && (code !== this.lastTalkCode || this.talkCool >= 3)) {
        await this.talk(code);
        this.lastTalkCode = code;
        this.talkCool = 0;
        return 0;
      }
      if (this.talkCool < 10) this.talkCool++;
      this.hx += dx;
      this.hy += dy;
      if (this.heroBlocked() || this.collide(-1, this.hx + this.vx, this.hy + this.vy)) {
        // 被挡住: 往两侧找最近的空隙 (各试 1..19 格)
        const tryside = (sgn: number): number => {
          for (let k = 1; k < 20; k++) {
            this.hy = oy + sgn * dx * k;
            this.hx = ox + sgn * dy * k;
            let ax = this.hx + this.vx;
            let ay = this.hy + this.vy;
            if (ax < 0 || ax >= 0x5f || ay < 0 || ay >= 0x5f) return 20;
            if (this.heroBlocked() || this.collide(-1, ax, ay)) return 20;
            ay += dy;
            ax += dx;
            if (ax < 0 || ax >= 0x5f || ay < 0 || ay >= 0x5f) return 20;
            this.hx += dx;
            this.hy += dy;
            if (!this.heroBlocked() && !this.collide(-1, this.hx + this.vx, this.hy + this.vy)) return k;
          }
          return 20;
        };
        const plus = tryside(1);
        const minus = tryside(-1);
        if (plus === 20 && minus === 20) {
          this.hx = ox;
          this.hy = oy;
          si = dy;
          di = dx;
        } else {
          if (plus < minus) { di = dy; si = dx; }
          else { di = -dy; si = -dx; }
          this.hx = ox + di;
          this.hy = oy + si;
        }
      }
      // 靠近边缘时滚动窗口
      if ((di === -1 && this.hx < 4 && this.vx !== 0) || (di === 1 && this.hx > 0x12 && this.vx !== 0x48)) {
        this.hx -= di;
        if (this.vx + di >= 0 && this.vx + di < 0x49) this.vx += di;
      }
      if ((si === -1 && this.hy < 4 && this.vy !== 0) || (si === 1 && this.hy > 0x12 && this.vy !== 0x48)) {
        this.hy -= si;
        if (this.vy + si >= 0 && this.vy + si < 0x49) this.vy += si;
      }
      face = si < 0 ? 0 : si > 0 ? 2 : di >= 0 ? 1 : 3;
    }
    this.bdba = this.vy * P_MAP_W + this.vx;
    this.compass(face);
    this.toggle ^= 1;
    sys.mouseHide();
    this.drawMap();
    sys.flush();
    this.drawHero(this.hx, this.hy, face);
    this.npcs();
    sys.mouseShow();
    return 1;
  }

  doorEntryY(ey: number): number {
    if (ey <= 0 || ey >= 0xfe) return ey;
    const m = Math.min(this.port, 100);
    const hdPack = this.P.hdPorts as HdPortsJson | null | undefined;
    const hasHd = Boolean(this.hdSolid || (hdPack?.ports?.[m] && hdPack?.styles?.[hdPack.ports[m].s]));
    return hasHd ? ey - 1 : ey;
  }

  doorAt(): number {
    const x = (this.hx + this.vx) & 0xff;
    const y = (this.hy + this.vy) & 0xff;
    for (let k = 0; k < 12; k++) {
      if (this.door[k * 2] === x && this.doorEntryY(this.door[k * 2 + 1]) === y) return k;
    }
    return -1;
  }

  isOpen(k: number): boolean {
    const t = this.time;
    switch (k) {
      case 0: case 2: case 5: case 6: case 8: return t >= 12 && t < 0x3c;
      case 1: return t < 12 || t >= 0x18;
      case 9:
        if (t >= 0x18 && t < 0x3c) return true;
        return t >= 6 && t < 9;
      case 10: return t >= 12;
      case 11: return t >= 0x30;
      default: return true;
    }
  }

  // 高清港口模式下撞上关门建筑时退回门外一格，避免角色停在门洞凹槽内
  stepOutOfClosedDoor(): void {
    const wx = this.vx + this.hx;
    const wy = this.vy + this.hy;
    if (wy + 1 >= 0x5f || this.blockedAt((wy + 2) * P_MAP_W + wx)) return;
    this.hy++;
    if (this.hy > 0x12 && this.vy < 0x48) {
      this.hy--;
      this.vy++;
    } else if (this.hy >= 0x17) {
      this.hy = 0x16;
      if (this.vy < 0x48) this.vy++;
    }
    this.bdba = this.vy * P_MAP_W + this.vx;
    this.drawMap();
    this.drawHero(this.hx, this.hy, 0);
    this.c.scr.dirty = true;
  }

  // 1b6ba: 返回消耗的时间 (0 = 没有进入)
  async tryEnter(): Promise<number> {
    const { sys, bgm } = this.c;
    const k = this.doorAt();
    if (k < 0) return 0;
    this.cursor = 0x2570;
    sys.setCursorShape(0x2570);
    if (!this.isOpen(k)) {
      if (this.hdSolid) this.stepOutOfClosedDoor();
      await this.closed(k);
      return 0;
    }
    const cost = sys.rng.random(3) + 2;
    await this.interior(k);
    if (k === 1) bgm.playSong(0x13);
    else if (k === 5) bgm.playSong(0x12);
    else if (k === 7 && this.m.isGaiden && this.port === 4) bgm.playGaidenSong?.(13);
    this.hy++;
    sys.mouseHide();
    let r1: unknown = 1;
    let r2: unknown = 1;
    if (!this.c.noEvents) {
      const sc = (this.c.events ??= new Scenario(this.c));
      sc.scene = this;
      if (!getWorkState(this.m).commonEvent) void sc.preload();
      if (await sc.check(ENV_COMMON, this.port, k)) r1 = await sc.run(ENV_COMMON);
      if (!getWorkState(this.m).commonEvent && await sc.check(ENV_HERO, this.port, k)) r2 = await sc.run(ENV_HERO);
      if (this.c.gaidenForceHarborCheck) {
        this.c.gaidenForceHarborCheck = false;
        if (await sc.check(ENV_HERO, this.port, 0x13)) await sc.run(ENV_HERO);
      }
    }
    sys.mouseShow();
    if (!((r1 && r2) || k === 4)) {
      sys.mouseHide();
      this.portBgm();
      this.redraw();
      sys.mouseShow();
      return cost;
    }
    sys.mouseHide();
    const m = this.m;
    const hd = m.heroInfo();
    const nation = m.port(this.port).region & 7;
    const ottomanDisguised = m.isGaiden && m.globals.hero === 0 && nation === 2 && Boolean(m.item(99).kindFlags & ItemFlag.EQUIPPED);
    if (![5, 7, 3, 10].includes(k) && nation !== 6 && !ottomanDisguised && hd.getCountryStanding(nation) < 80) {
      if (sys.rng.random(3) === 0 && sys.rng.random(100) > hd.getCountryStanding(nation) + 20) {
        await this.refused(nation, hd, k);
        if (this.port !== GameConst.EMPTY_SLOT) {
          this.portBgm();
          this.redraw();
        }
        sys.mouseShow();
        return cost;
      }
      const b = (this.buildings ??= new Buildings(this));
      b.crewSpeaks();
      this.c.message!(0x346, this.nations[nation]);
      await this.c.menu!.waitPrompt();
      await b.closeTalk();
    }
    await this.building(k);
    if (this.port !== GameConst.EMPTY_SLOT) {
      this.portBgm();
      this.redraw();
    }
    sys.mouseShow();
    return cost;
  }

  async refused(nation: number, hd: HeroDataView, buildingKind = -1): Promise<void> {
    const b = (this.buildings ??= new Buildings(this));
    const { sys, message, menu } = this.c;
    const m = this.m;
    const hero = m.heroPerson();
    const prevKind = b._curBuildingKind;
    const prevName = b._curBuildingName;
    const prevUrl = b._curBuildingArtUrl;
    let restoreCtx: (() => void) | null = null;
    if (buildingKind >= 0 && buildingKind <= 11) {
      b._curBuildingKind = buildingKind;
      b._curBuildingName = getBuildingLabel(buildingKind, this) ?? "";
      b._curBuildingArtUrl = this.ui.primitives.getBuildingArtUrl(buildingKind, this);
      restoreCtx = this.ui.primitives.pushBuildingContext(buildingKind, this, b._curBuildingName);
    }
    try {
      b.crewSpeaks();
      message!(0x347);
      await menu!.waitPrompt();
      await b.closeTalk();
      b.greet(0x348, hero.familyNameBytes);
      await menu!.waitPrompt();
      let si = hero.getStats(5);
      b.talkPerson(m.globals.hero);
      const r = sys.rng.random(150);
      si = (si + Math.trunc((hero.battleLevel * si) / 100)) & 0xffff;
      if (si < r) {
        message!(0x349);
        await menu!.waitPrompt();
        b.greet(0x34d);
        await menu!.waitPrompt();
        b.money = (b.money - Math.trunc(Math.imul(b.money, 3) / 4)) | 0;
        hd.setCountryStanding(nation, (hd.getCountryStanding(nation) + 20) & 0xff);
      } else {
        message!(0x34a);
        await menu!.waitPrompt();
        await b.closeTalk();
        b.crewSpeaks();
        message!(0x34b);
        await menu!.waitPrompt();
      }
      await b.closeTalk();
    } finally {
      restoreCtx?.();
      b._curBuildingKind = prevKind;
      b._curBuildingName = prevName;
      b._curBuildingArtUrl = prevUrl;
    }
  }

  async building(k: number): Promise<unknown> {
    return (this.buildings ??= new Buildings(this)).enter(k);
  }

  async closed(buildingKind = -1): Promise<void> {
    const { sys, win, menu, message } = this.c;
    const bldUrl = buildingKind >= 0 ? this.ui.primitives.getBuildingArtUrl(buildingKind, this) : null;
    const bldLabel = buildingKind >= 0 ? getBuildingLabel(buildingKind, this) : null;
    await this.ui.primitives.promptDialog(
      {
        buildText: () => captureConsoleText(this.c, () => message!(0x2fd)),
        portraitUrl: bldUrl,
        portraitKind: bldUrl ? "building" : undefined,
        speaker: bldLabel,
      },
      async () => {
        sys.mouseHide();
        win!.shadowedSaved(0x1c, 0x30, 0x14, 0x30, 0);
        message!(0x2fd);
        await menu!.waitPrompt();
        await win!.close();
        sys.mouseShow();
      },
    );
  }

  // ================= 走路循环 1b966 =================
  readInput(): number {
    const { menu, sys } = this.c;
    const src = menu!.source();
    if (src === 1) return sys.mouseEvent() === 0x81 ? 0xff : 0;
    if (src !== 2) return 0;
    const k = sys.getKey();
    if (k === 0xff) return 0;
    switch (k) {
      case 0x2d: case 0x02: return 0x2b;
      case 0x14: return 0x2a;
      case 0x16: return 0x2f;
      case 0x19: case 0x2b: return 0x3d;
    }
    return k;
  }

  async buttons(key: number): Promise<number> {
    const B = this.P.data.buttons!;
    if (key && key !== 0xff) {
      for (let i = 8; i < 12; i++) {
        if (B[i][4] === key) {
          await (this.commands ??= new Commands(this)).button(i - 8);
          return 0xff;
        }
      }
    }
    return this.ui.stage.resolvePortDirection({
      key,
      mousePos: () => this.c.sys.mousePos(),
      buttons: B,
      onClassicCommand: async (idx: number) => {
        await (this.commands ??= new Commands(this)).button(idx);
      },
    });
  }

  async walk(): Promise<number> {
    const { sys, palette } = this.c;
    let face = 2;
    let di = 0;
    sys.mickeys();
    for (;;) {
      if (palette!.ending) return 0;
      const key = this.readInput();
      const mk = sys.mickeys();
      sys.mousePos();
      if (this.pendingCmd !== undefined) {
        const cmd = this.pendingCmd;
        this.pendingCmd = undefined;
        const cmds = (this.commands ??= new Commands(this));
        if (typeof cmd === "number") await cmds.button(cmd);
        else await cmds.runModernAction(cmd);
        if (this.port === 0xff || this.timeAbort()) return 0;
        if (this.pmTarget === undefined && !palette!.ending) this.panels();
        continue;
      }
      if (this.pmTarget !== undefined) {
        const k = this.pmTarget;
        this.pmTarget = undefined;
        sys.mouseHide();
        PortMove.teleport(this, k);
        sys.mouseShow();
        const r = await this.tryEnter();
        if (r) return r;
        continue;
      }
      const step = await this.ui.stage.stepPortWalk({
        key,
        mk,
        sys,
        prevDi: di,
        resolveButton: (k: number) => this.buttons(k),
      });
      const effKey = step.effKey;
      di = step.di;
      if (this.port === 0xff) return 0;
      if (this.timeAbort()) return 0;
      const shape = P_CURSORS[step.cursorIdx];
      if (shape !== this.cursor) {
        this.cursor = shape;
        sys.setCursorShape(shape);
      }
      const portBaseTicks = !sys.timer.virtual || (this.m.globals.options & 1) ? 8 : 4;
      sys.timer.set(sys.timer.virtual ? portBaseTicks : Math.max(1, Math.round(portBaseTicks / 1.5)));
      if (effKey && di) {
        face = di - 1;
        await this.move(di - 1);
        const r = await this.tryEnter();
        if (r) return r;
      } else {
        this.toggle ^= 1;
        sys.mouseHide();
        this.drawMap();
        this.drawHero(this.hx, this.hy, face);
        this.drawHero(this.hx, this.hy, face);
        this.npcs();
        this.c.scr.dirty = true;
        sys.mouseShow();
      }
      await sys.poll();
      while (sys.timer.get()) {
        if (this.pendingCmd !== undefined || this.pmTarget !== undefined || this.port === GameConst.EMPTY_SLOT || this.timeAbort()) break;
        if (!effKey && sys.timeScale !== 0 && (this.c.menu!.source() || step.shouldWakeIdle())) break;
        await sys.poll();
      }
    }
  }

  timeAbort(): boolean {
    const r = this.c.rt!;
    return r.month >= 0xf0 || r.day >= 0xf0 || r.time >= 0xf0;
  }

  async action(): Promise<number> {
    const { palette, menu } = this.c;
    this.panels();
    for (;;) {
      if (palette!.ending || this.port === 0xff || this.timeAbort()) return 0;
      await menu!.waitRelease();
      const r = await this.walk();
      await menu!.waitRelease();
      if (r) return r;
    }
  }
}
