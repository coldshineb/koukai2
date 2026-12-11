// 港口业务的固定规则。炮重、造船区域等在所有场景共享。
import { USED_SHIPYARD } from "./sea_rules.ts";
import { WIND_EFFICIENCY } from "./fleet_tables.ts";

export const LIQUOR_PRICES = [3,4,5,6,3,3,2,2,1,1,3,2,3,2] as const;
export const CANNON_PRICES = [0,360,80,40,250,40,5,600] as const;
export const CANNON_WEIGHTS = [0,20,13,10,15,11,4,15] as const;
export const SHIP_TYPES_BY_REGION = USED_SHIPYARD.typeIdsByRegion.map(row => row.filter((id): id is Exclude<typeof id, null> => id !== null));
export const FLEET_SURVEY_BOUNDARIES = [1,5,7,10] as const;
// 保留当前静态航速规则的取值；不再从旧 DS 内存区读取。
export const SHIP_TYPE_SPEED_RATES = WIND_EFFICIENCY.flat().slice(0, 25);
export const SUPPLY_NAMES = ["水","粮食","资材","弹药"] as const;
