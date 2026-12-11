// PortScene 各方法组共用的小工具（原文件里的模块级工具函数）
import { loadJSON, evictAsset } from "../../platform/assets.ts";
import type { GameContext, PortAssets } from "../../ports/context.ts";
import { decodeWorldMapJson, type WindCurJson, type MonsterJson } from "../../data/bin_json.ts";
import type { GaidenExtraHouseDef, PortLayoutsJson } from "./types.ts";

export const P_MAP_W = 96;

export const P_VIEW = 24;


        // 1b966: 无 / ↑ / → / ↓ / ←
export const pS16 = (v: number): number => (v << 16) >> 16;

// 外传在阿尔及尔(4)与热那亚(8)新增了建筑 7 (海盗总部 / 贝尔蒂家)，动态叠加入港口布局 (仅外传态生效，不修改本篇 port_layouts.json)
export const GAIDEN_EXTRA_HOUSES: Record<number, GaidenExtraHouseDef> = {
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

export async function loadPortAssets(ctx: GameContext): Promise<PortAssets> {
  const A = ctx.ASSETS;
  const [wind, colony, itemMes, worldmapJson, monsterJson, portLayouts] = await Promise.all([
    loadJSON<WindCurJson>(A + "/data/windcur.json"),
    loadJSON(A + "/text/colony.json"),
    loadJSON<PortAssets["itemMes"]>(A + "/text/item_mes.json"),
    loadJSON(A + "/data/worldmap.json"),
    loadJSON<MonsterJson>(A + "/data/monster.json"),
    loadJSON<PortLayoutsJson>(A + "/data/port_layouts.json"),
  ]);
  if (portLayouts.format !== "uw2-port-layouts-v2" || portLayouts.width !== P_MAP_W ||
      portLayouts.height !== P_MAP_W || portLayouts.ports.length !== 101 ||
      portLayouts.ports.some((p, id) => p.portId !== id || !portLayouts.styles[p.styleId] || !p.entrances || !p.collision)) {
    throw new Error("港口布局资源不完整");
  }
  const worldmap = decodeWorldMapJson(worldmapJson);
  evictAsset(A + "/data/worldmap.json");
  const result: PortAssets = { wind, colony, itemMes, worldmap, monster: monsterJson.encounters, portLayouts };
  ctx._uw2PortOverrides = { colony, itemMes };
  if (ctx.campaign === "gaiden" && ctx.gaidenAssets) {
    result.colony = ctx.gaidenAssets.colony as PortAssets["colony"];
    result.itemMes = ctx.gaidenAssets.itemMes as PortAssets["itemMes"];
  }
  return result;
}

/** 把方法组挂到类的 prototype（与 class 语法定义的方法一样不可枚举，getter / setter 描述符原样保留） */
export function mixinMethods(target: { prototype: object }, ...groups: object[]): void {
  for (const g of groups) {
    for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(g))) {
      Object.defineProperty(target.prototype, k, { ...d, enumerable: false });
    }
  }
}
