// 航行、舰队补给及国家 AI 固定规则。全部使用业务编号，不重建原版内存。
export const REGION_INCOME_DIVISORS = [4,3,3,2,3,1,1,1] as const;
export const GOODS_CATEGORY_ENDS = [6,10,17,21,26,31,33,36,40,46] as const;

/** 相对风向（0–7）与船舶建造等级（0–7）的航行效率。 */
export const WIND_EFFICIENCY = [
  [10,8,10,9,9,8,10,10],
  [10,9,10,10,10,10,10,10],
  [8,9,10,10,10,10,10,10],
  [6,7,8,9,9,10,9,10],
  [4,6,6,7,7,8,9,10],
  [6,7,8,9,9,10,9,10],
  [8,9,10,10,10,10,10,10],
  [10,9,10,10,10,10,10,10],
] as const;

export const HEADING_STEPS = [
  { x: 0, y: -1 },
  { x: 1, y: -1 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
  { x: -1, y: 1 },
  { x: -1, y: 0 },
  { x: -1, y: -1 },
] as const;

export function sailingWindFactor(relativeHeading: number, buildLevel: number): number {
  const heading = ((Math.trunc(relativeHeading) % 8) + 8) % 8;
  const level = Math.max(0, Math.min(7, Math.trunc(buildLevel)));
  return WIND_EFFICIENCY[heading]?.[level] ?? 0;
}

/** 关系等级 × 双方国力类别 × 条约类别；保留现有外交规则数值。 */
export const DIPLOMACY_OUTCOMES = [
  [[0,3,0],[1,3,5],[0,3,1],[1,3,5]],
  [[6,4,9],[1,3,10],[6,7,9],[0,3,10]],
  [[6,4,2],[6,3,1],[6,7,8],[6,7,8]],
  [[120,5,137],[7,153,8],[120,7,137],[7,153,9]],
  [[88,5,137],[8,155,9],[92,5,137],[5,137,8]],
  [[67,4,51],[4,153,3],[88,1,137],[5,153,9]],
  [[136,12,154],[8,154,9],[187,10,220],[11,204,12]],
] as const;

/** 国家方针下的三组舰队任务编号，依次对应舰队 1–4、0/5/6、7–9。 */
export const FLEET_MISSIONS_BY_POLICY = [
  [1,9,8],
  [1,9,8],
  [2,9,8],
  [1,6,6],
  [1,5,6],
  [1,5,6],
  [1,5,6],
  [6,9,6],
  [6,4,6],
] as const;

export enum ReinforcementGroup { First = "first", Second = "second", Third = "third" }

/** 每个国家、国力等级、随机选择对应实际船只模板编号。 */
export const REINFORCEMENT_RULES = {
  [ReinforcementGroup.First]: {
    powerDivisor: 50, firstFleet: 1, endFleet: 5, durabilityTier: 0,
    shipsByCountryAndPower: [
      [[48,47,45],[49,48,47],[49,49,48]],
      [[48,47,47],[49,48,47],[49,49,49]],
      [[48,45,45],[49,48,48],[51,49,49]],
      [[52,45,45],[49,48,45],[49,48,48]],
      [[43,44,44],[43,43,44],[49,49,43]],
      [[48,45,41],[49,48,45],[49,49,49]],
      [[48,48,52],[50,49,48],[50,49,49]],
    ],
  },
  [ReinforcementGroup.Second]: {
    powerDivisor: 75, firstFleet: 5, endFleet: 7, durabilityTier: 1,
    shipsByCountryAndPower: [
      [[59,59,58],[60,61,59],[60,60,60]],
      [[59,59,58],[60,61,59],[60,60,60]],
      [[59,58,58],[60,59,59],[60,60,60]],
      [[53,49,48],[50,50,49],[50,50,50]],
      [[61,61,58],[60,60,61],[60,60,60]],
      [[49,49,48],[50,50,49],[50,50,50]],
      [[59,59,58],[60,60,59],[60,60,60]],
    ],
  },
  [ReinforcementGroup.Third]: {
    powerDivisor: 75, firstFleet: 7, endFleet: 10, durabilityTier: 1,
    shipsByCountryAndPower: [
      [[49,49,48],[50,50,49],[50,50,50]],
      [[49,49,48],[50,50,49],[50,50,50]],
      [[49,49,48],[51,51,49],[51,51,51]],
      [[49,49,48],[50,50,49],[50,50,50]],
      [[43,43,48],[49,43,48],[50,50,49]],
      [[49,49,48],[50,50,49],[50,50,50]],
      [[48,52,52],[50,50,48],[50,50,50]],
    ],
  },
} as const;

/** 对手换船：对手类型 × 爵位等级，直接保存船只模板编号。 */
export const RIVAL_SHIP_UPGRADES = [
  [54,49,49,49,49,49,49,49],
  [61,60,49,49,49,49,49,49],
  [54,50,49,49,49,49,49,49],
  [51,49,49,49,49,49,49,49],
] as const;
