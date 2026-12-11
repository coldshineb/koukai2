// 海战独立状态：舰队与战舰使用场内编号，不使用原版内存地址。
// 0 表示无舰队/无战舰，战舰编号在一场战斗中保持稳定。
export const BATTLE_WIDTH = 52;
export const BATTLE_HEIGHT = 48;
export const BATTLE_CELLS = BATTLE_WIDTH * BATTLE_HEIGHT;
export const BATTLE_FLEETS = 4;
export const SHIPS_PER_FLEET = 10;
export const MAX_BATTLE_STEPS = 10;
export const NO_DIRECTION = 15;
/** 画面上一次看得到的格数（13 × 12） */
export const BATTLE_VIEW_COLS = 13;
export const BATTLE_VIEW_ROWS = 12;
/** 到了这个时刻天黑，还没分出胜负就休战 */
export const BATTLE_NIGHTFALL = 63;
/** 惯性上限；惯性到 TURN_MOMENTUM 以上才能往斜前方转 */
export const MAX_MOMENTUM = 100;
export const TURN_MOMENTUM = 50;

/** 船的指令 orders：每一位是一个开关 */
export const ShipOrder = {
  /** 全舰信号「态势」：攻势（否则守势） */
  OFFENSIVE: 0x01,
  /** 本船策略：攻击（否则退避） */
  ATTACK: 0x02,
  /** 全舰信号「阵形」：集结（否则分散） */
  CONCENTRATE: 0x04,
  /** 撤离。旗舰伤得太重时电脑会自动打开 */
  RETREAT: 0x08,
  /** 战术：炮击（否则肉搏） */
  GUNNERY: 0x10,
  /** 这条是旗舰 */
  FLAGSHIP: 0x20,
  /** 已经离场或沉没 */
  OUT: 0x40,
  /** 指定了攻击目标（targetId） */
  HAS_TARGET: 0x80,
  /** 低 4 位合起来决定电脑往哪走：< 2 找安全处，2–3 接近目标，4–5 守在旗舰旁，6–7 跟着旗舰，≥ 8 撤离 */
  MOVE_MASK: 0x0f,
  /** 旗舰发信号时抄给僚舰的三位（态势、阵形、撤离） */
  SIGNALS: 0x0d,
} as const;

/** 战场格子 terrain：低 5 位是地形图块，高 3 位是占用情况 */
export const BattleCell = {
  TILE_MASK: 0x1f,
  /** 有第 0 / 2 号舰队位置那一方的船；另一方是 SIDE_A << 1 */
  SIDE_A: 0x20,
  SIDE_B: 0x40,
  /** 过不去：陆地，或没有水手的船 */
  BLOCKED: 0x80,
  /** 有船或过不去 */
  OCCUPIED: 0xe0,
  /** 刚生成地图时的陆地（之后换成海岸图块） */
  LAND: 0x84,
} as const;

/** 移动表 movement：每轮计算前清空，不同的计算借用同一张表 */
export const MoveCell = {
  /** 低 4 位：到这格时的朝向；NO_DIRECTION = 还没算 */
  DIR_MASK: 0x0f,
  /** 这一回合走得到 */
  REACHABLE: 0x10,
  /** 可以选的格；电脑算路时表示在这里能攻击，低 4 位是那时的朝向 */
  MARKED: 0x80,
  /** 这格有能攻击的敌船 */
  TARGET: 0x40,
  /** 能炮击 */
  CAN_SHOOT: 0x02,
  /** 能接舷肉搏 */
  CAN_BOARD: 0x01,
} as const;

/** 战船的归属 affiliation */
export const Affiliation = {
  /** 低 4 位：舰队里的序号 */
  INDEX_MASK: 0x0f,
  /** 舰队位置 k 的高位：k ≥ 2 是援军的位置 */
  REINFORCEMENT_SLOT: 0x20,
  /** 援军（不是交战双方的本队） */
  REINFORCEMENT: 0x40,
  /** 玩家这一方 */
  PLAYER_SIDE: 0x80,
} as const;

/** 标记图里的航线节点，低 3 位是方向 */
export const ROUTE_MARK = 0x80;

/** pickDir 除了方向 0..5 以外的结果 */
export const DirPick = {
  /** 点了当前格：退回一步 */
  BACK: 0x80,
  CANCEL: 0xff,
} as const;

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
