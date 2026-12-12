// domain/fleet.ts — 纯 TypeScript 舰队与船只领域公式 (载货量 / 总载重 / 船速)
// 无任何 DOM / Canvas / 帧缓冲依赖，完整保留原版 16/32 比特整数语意。

export interface ShipSpeedParams {
  speedRate: number;
  propulsion: number;
  sailRatio: number;
  crew: number;
  minCrew: number;
  loadTotal: number;
  capacity: number;
  captainNavLevel: number;
  captainSailing: number;
}

/** 单船每天消耗的水或粮食点数。各船单独取整，上岸期间减半。 */
export function dailySupplyCost(crew: number, ration: number, landed = false): number {
  return Math.floor(crew * ration / (landed ? 200 : 100)) + 1;
}

/** 船上已用的载货量 (水/食物除以 10 + 资材 + 炮弹 + 5 格商品) */
export function calcCargoUsed(
  water: number,
  food: number,
  lumber: number,
  ammo: number,
  cargoGoods: ReadonlyArray<number | null>,
  cargoAmts: ReadonlyArray<number>,
): number {
  let v = Math.trunc(food / 10) + lumber + ammo + Math.trunc(water / 10);
  for (let k = 0; k < 5; k++) {
    if (cargoGoods[k] !== null) v += cargoAmts[k];
  }
  return v;
}

/** 船只总载重 = 已用载货 + 炮重 + 水手数 */
export function calcShipLoadTotal(cargoUsed: number, gunWeight: number, guns: number, crew: number): number {
  const g = Math.trunc((gunWeight * guns) / 10);
  return cargoUsed + g + crew;
}

/** 船只航速计算 */
export function calcShipSpeed(p: ShipSpeedParams): number {
  let speed = Math.trunc((p.speedRate * p.propulsion * 4) / 150);
  const q = Math.trunc((p.sailRatio * p.crew) / (p.minCrew || 1));
  const a = Math.min(100, q);
  const c = Math.min(150, 180 - Math.trunc((100 * p.loadTotal) / p.capacity));
  const x = Math.trunc((a * speed) / 100);
  speed = Math.floor((x * c) / 100);
  const v = Math.min(30, Math.trunc((p.captainNavLevel * speed) / 10) + speed);
  return Math.min(40, Math.trunc((p.captainSailing * v) / 75));
}
