// 海战独立状态：舰队与战舰使用场内编号，不使用原版内存地址。
// 0 表示无舰队/无战舰，战舰编号在一场战斗中保持稳定。
export const BATTLE_WIDTH = 52;
export const BATTLE_HEIGHT = 48;
export const BATTLE_CELLS = BATTLE_WIDTH * BATTLE_HEIGHT;
export const BATTLE_FLEETS = 4;
export const SHIPS_PER_FLEET = 10;
export const MAX_BATTLE_STEPS = 10;
export const NO_DIRECTION = 15;

export interface BattleFleetState {
  flagshipId: number;
  currentShipId: number;
  fleetRef: number; // 世界舰队稳定编号
  admiralId: number;
  shipCount: number;
}

export interface BattleShipState {
  captainRef: number; // 世界人物引用
  slotRef: number; // 世界船位引用
  cell: number;
  targetId: number;
  nextShipId: number;
  direction: number;
  momentum: number;
  orders: number;
  affiliation: number;
  ammo: number;
  hitByDistance: number[];
  range: number;
  power: number;
  morale: number;
}

function makeFleet(): BattleFleetState {
  return { flagshipId: 0, currentShipId: 0, fleetRef: 0, admiralId: 255, shipCount: 0 };
}
function makeShip(): BattleShipState {
  return {
    captainRef: 0, slotRef: 0, cell: 0, targetId: 0, nextShipId: 0,
    direction: 0, momentum: 0, orders: 0, affiliation: 0,
    ammo: 0, hitByDistance: Array(5).fill(0), range: 0, power: 0, morale: 0,
  };
}

export class BattleState {
  readonly fleets = Array.from({ length: BATTLE_FLEETS + 1 }, makeFleet);
  readonly ships = Array.from({ length: BATTLE_FLEETS * SHIPS_PER_FLEET + 1 }, makeShip);
  readonly terrain = new Uint8Array(BATTLE_CELLS);
  readonly movement = new Uint8Array(BATTLE_CELLS);
  readonly threat = new Uint8Array(BATTLE_CELLS);
  readonly attackValue = new Uint8Array(BATTLE_CELLS);
  readonly camera = { x: 0, y: 0 };
  readonly wind = { direction: 0, strength: 0, directionCosts: Array(6).fill(0) };
  readonly route = Array(MAX_BATTLE_STEPS).fill(NO_DIRECTION) as number[];
  readonly candidateRoute = Array(MAX_BATTLE_STEPS).fill(NO_DIRECTION) as number[];
  readonly routeCells = Array(MAX_BATTLE_STEPS + 1).fill(0) as number[];
  readonly routeDirections = Array(MAX_BATTLE_STEPS + 1).fill(0) as number[];
  routeStep = 0;
  destination = 0;
  fewestTurns = NO_DIRECTION;
  cpuTargetId = 0;
  activeShipId = 0;
  activeFleetId = 0;
  playerAttacks = 0;
  friendlyStrength = 0;
  enemyStrength = 0;
  duelHealth = 0;
  duelOpponentRef = 0;
  endReason = 0;

  fleet(id: number): BattleFleetState { return this.fleets[id] ?? this.fleets[0]; }
  ship(id: number): BattleShipState { return this.ships[id] ?? this.ships[0]; }
}
