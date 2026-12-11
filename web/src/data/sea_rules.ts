// 航行寻路和中古船固定规则。
import { HEADING_STEPS } from "./fleet_tables.ts";

/** 航向顺序与舰队移动一致；斜向移动成本为 3，正向为 2。 */
export const NAVIGATION_STEPS = HEADING_STEPS.map(({ x, y }, heading) => ({
  dx: x, dy: y, cost: heading % 2 ? 3 : 2, spriteDirection: [0,1,1,1,2,3,3,3][heading],
}));

export const HEADING_BY_DELTA = [
  [7,0,1],
  [6,8,2],
  [5,4,3],
] as const;

export const DOCK_OFFSETS = [
  {"dx":-1,"dy":-2},
  {"dx":0,"dy":-2},
  {"dx":1,"dy":-2},
  {"dx":-2,"dy":-1},
  {"dx":-2,"dy":0},
  {"dx":-2,"dy":1},
  {"dx":2,"dy":-1},
  {"dx":2,"dy":0},
  {"dx":2,"dy":1},
  {"dx":-1,"dy":2},
  {"dx":0,"dy":2},
  {"dx":1,"dy":2},
] as const;

export const LANDING_OFFSETS = [
  {"dx":0,"dy":-1},
  {"dx":1,"dy":-1},
  {"dx":2,"dy":0},
  {"dx":2,"dy":1},
  {"dx":1,"dy":2},
  {"dx":0,"dy":2},
  {"dx":-1,"dy":1},
  {"dx":-1,"dy":0},
] as const;

export const USED_SHIPYARD = {
  typeIdsByRegion: [
    [0,18,5,7,19,8,9,10],
    [6,8,9,10,13,14,15,null],
    [1,5,8,9,10,14,16,null],
    [1,18,6,19,8,12,21,10],
    [18,4,5,3,19,8,20,9],
    [18,5,19,8,11,20,9,null],
    [18,2,11,null,null,null,null,null],
    [18,6,8,9,null,null,null,null],
    [17,null,null,null,null,null,null,null],
    [24,23,22,null,null,null,null,null],
    [7,12,8,9,10,null,null,null],
  ],
  typeIdsByCommerce: [0,1,18,4,5,6,2,3,19,7,8,20,12,9,21,11,10,13],
} as const;
