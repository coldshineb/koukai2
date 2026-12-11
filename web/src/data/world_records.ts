// 现代游戏实体。业务对象不包含原版地址、字段偏移或字节数组。
// 名称直接保存为 Unicode 字符串。
export interface CountryState {
  rival: number;
  policy: number;
  keyPort: number;
  aidExtra: number;
  aggressiveness: number;
  capturedPorts: (number | null)[];
  power: number;
  aidMoneyK: number;
  aidShipType: number;
  aidShipCount: number;
  capitalPort: number;
  relations: number[];
  treaties: number[];
}

export interface HeroDataState {
  tradeFame: number;
  pirateFame: number;
  adventureFame: number;
  countryStanding: number[];
  rank: number;
}

export interface PersonState {
  givenName: string;
  familyName: string;
  portrait: number;
  stats: number[];
  navLevel: number;
  battleLevel: number;
  navExp: number;
  battleExp: number;
  age: number;
  loyalty: number;
  fleet: number;
  stayPort: number | null;
  role: number;
  flags: number;
  skills: number;
  face: number;
}

export interface NobleState {
  name: string;
  kind: number;
  portrait: number;
  flags: number;
  port: number;
}

export interface BarmaidState {
  name: string;
  age: number;
  port: number;
  affection: number;
  quest: number | null;
  questDays: number | null;
  flags: number;
}

export interface FleetState {
  routeErr: number;
  officers: (number | null)[];
  x: number;
  y: number;
  destX: number;
  destY: number;
  midX: number;
  midY: number;
  routeFlags: number;
  routePts: number[];
  subX: number;
  subY: number;
  dir: number;
  mission: number;
  target: number;
  cargoGood: number | null;
  cargoAmt: number;
  funds: number;
  homePort: number;
  stayDays: number;
  strength: number;
  flags: number;
  admiral: number | null;
  ships: ShipSlotState[];
}

export interface CrewSlotState {
  water: number;
  food: number;
  material: number;
  ammo: number;
  navRatio: number;
  lookRatio: number;
  loadTotal: number;
  cargoAmts: number[];
  cargoGoods: (number | null)[];
  captain: number;
  morale: number;
  figurehead: number;
}

export interface ShipSlotState {
  crew: number;
  durability: number;
  maxDurability: number;
  turn: number;
  propulsion: number;
  guns: number;
  ship: number;
  flags: number;
}

export interface ShipState {
  name: string;
  type: number | null;
  flags: number;
  maxGuns: number;
  maxCrew: number;
  maxCargo: number;
}

export interface ShipTypeState {
  shipClass: number;
  durability: number;
  turn: number;
  propulsion: number;
  maxCrewDiv10: number;
  minCrew: number;
  capacity: number;
  maxGuns: number;
  buildLevel: number;
  price: number;
}

export interface PortState {
  name: string;
  x: number;
  y: number;
  region: number;
}

export interface PortEconomyState {
  shipRegion: number;
  buildDays: number | null;
  commerce: number;
  commerceInvest: number;
  industry: number;
  industryInvest: number;
  influence: number[];
  prices: number[];
  specialtyBase: number;
  specialtyGood: number | null;
  specialtyLevel: number;
  regionGroup: number;
  shopItems: (number | null)[];
  priceRegion: number;
  liquor: number;
}

export interface RegionPriceState {
  sellBase: number[];
  buyBase: number[];
  buyGoods: (number | null)[];
  buyLevels: number[];
}

export interface UsedShipCacheState {
  shipTypes: (number | null)[];
  port: number | null;
}

export interface DiscoveryState {
  x: number;
  y: number;
  item: number;
  importance: number;
  flags: number;
}

export interface ItemState {
  name: string;
  icon: number;
  priceDiv100: number;
  power: number;
  kindFlags: number;
}

export interface WorldRecords {
  countries: CountryState[];
  heroData: HeroDataState[];
  persons: PersonState[];
  nobles: NobleState[];
  barmaids: BarmaidState[];
  fleets: FleetState[];
  crewSlots: CrewSlotState[];
  dockSlots: ShipSlotState[];
  ships: ShipState[];
  shipTypes: ShipTypeState[];
  ports: PortState[];
  portEconomy: PortEconomyState[];
  regionPrices: RegionPriceState[];
  usedShipCache: UsedShipCacheState[];
  discoveries: DiscoveryState[];
  items: ItemState[];
}

function slots(): ShipSlotState {
  return { crew: 0, durability: 0, maxDurability: 0, turn: 0, propulsion: 0, guns: 0, ship: 0, flags: 0 };
}

export function createWorldRecords(): WorldRecords {
  return {
    countries: Array.from({ length: 7 }, () => ({ rival: 0, policy: 0, keyPort: 0, aidExtra: 0, aggressiveness: 0, capturedPorts: Array(7).fill(null), power: 0, aidMoneyK: 0, aidShipType: 0, aidShipCount: 0, capitalPort: 0, relations: Array(7).fill(0), treaties: Array(7).fill(0) })),
    heroData: Array.from({ length: 6 }, () => ({ tradeFame: 0, pirateFame: 0, adventureFame: 0, countryStanding: Array(7).fill(0), rank: 0 })),
    persons: Array.from({ length: 120 }, () => ({ givenName: "", familyName: "", portrait: 0, stats: Array(8).fill(0), navLevel: 0, battleLevel: 0, navExp: 0, battleExp: 0, age: 0, loyalty: 0, fleet: 0, stayPort: 0, role: 0, flags: 0, skills: 0, face: 0 })),
    nobles: Array.from({ length: 22 }, () => ({ name: "", kind: 0, portrait: 0, flags: 0, port: 0 })),
    barmaids: Array.from({ length: 30 }, () => ({ name: "", age: 0, port: 0, affection: 0, quest: 0, questDays: 0, flags: 0 })),
    fleets: Array.from({ length: 70 }, () => ({ routeErr: 0, officers: Array(4).fill(null), x: 0, y: 0, destX: 0, destY: 0, midX: 0, midY: 0, routeFlags: 0, routePts: Array(4).fill(0), subX: 0, subY: 0, dir: 0, mission: 0, target: 0, cargoGood: null, cargoAmt: 0, funds: 0, homePort: 0, stayDays: 0, strength: 0, flags: 0, admiral: 0, ships: Array.from({ length: 10 }, slots) })),
    crewSlots: Array.from({ length: 40 }, () => ({ water: 0, food: 0, material: 0, ammo: 0, navRatio: 0, lookRatio: 0, loadTotal: 0, cargoAmts: Array(5).fill(0), cargoGoods: Array(5).fill(null), captain: 0, morale: 0, figurehead: 0 })),
    dockSlots: Array.from({ length: 30 }, slots),
    ships: Array.from({ length: 72 }, () => ({ name: "", type: 0, flags: 0, maxGuns: 0, maxCrew: 0, maxCargo: 0 })),
    shipTypes: Array.from({ length: 32 }, () => ({ shipClass: 0, durability: 0, turn: 0, propulsion: 0, maxCrewDiv10: 0, minCrew: 0, capacity: 0, maxGuns: 0, buildLevel: 0, price: 0 })),
    ports: Array.from({ length: 130 }, () => ({ name: "", x: 0, y: 0, region: 0 })),
    portEconomy: Array.from({ length: 100 }, () => ({ shipRegion: 0, buildDays: 0, commerce: 0, commerceInvest: 0, industry: 0, industryInvest: 0, influence: Array(6).fill(0), prices: Array(10).fill(0), specialtyBase: 0, specialtyGood: 0, specialtyLevel: 0, regionGroup: 0, shopItems: Array(4).fill(null), priceRegion: 0, liquor: 0 })),
    regionPrices: Array.from({ length: 13 }, () => ({ sellBase: Array(46).fill(0), buyBase: Array(9).fill(0), buyGoods: Array(9).fill(null), buyLevels: Array(9).fill(0) })),
    usedShipCache: Array.from({ length: 3 }, () => ({ shipTypes: Array(5).fill(null), port: 0 })),
    discoveries: Array.from({ length: 100 }, () => ({ x: 0, y: 0, item: 0, importance: 0, flags: 0 })),
    items: Array.from({ length: 100 }, () => ({ name: "", icon: 0, priceDiv100: 0, power: 0, kindFlags: 0 })),
  };
}
