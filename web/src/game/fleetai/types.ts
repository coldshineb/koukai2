// FleetAI 各方法组共用的类型

export interface AiVars {
  curFleet: number;
  missionNation: number;
  missionFleet: number;
  heroAmbushGrace?: number;
  fleetCooldowns?: Map<number, number>;
}
