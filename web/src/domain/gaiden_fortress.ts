// domain/gaiden_fortress.ts — 外传洋上要塞 (Sea Fortress, shipTypes 25..31) 核心机制与编成
// 对照 KOUKAIGD.EXE 0x407BF0 (d9(2,2)) 与 0x409980 (要塞主体免伤/不可接舷判定):
//   - shipType 25: 要塞核心 (dur=100, turn=0, prop=0, maxCrew=300, guns=0)
//   - shipType 26..31: 6 座外围炮台 (dur=70, turn=0, prop=0, maxCrew=200, guns=100)
//   - 只要外围 6 座炮台任意一座尚未摧毁 (存活要塞部件数 > 1), 核心 (type 25) 不可被击沉或接舷夺取!
//   - 贴图: art.sheet("battle_fortress"), 0..6 完好形态, 7..13 损毁形态。
import type { WorldModel } from "../model/schema_views.ts";
import { FleetFlag, ShipSlotFlag } from "../model/flags.ts";
import { fleetShipSlot, shipSlotByRef } from "../model/world_helpers.ts";
import { ShipOrder } from "../model/battle_state.ts";

export const FORTRESS_CORE_TYPE = 25;
export const FORTRESS_TURRET_MAX = 31;
// v49 的 0/1/2 都是已经开打的结果；-1 让剧本保留当前章节、等下次触发。
export const GAIDEN_FORTRESS_BATTLE_UNAVAILABLE = -1;

/** 六角格洋上要塞固定阵型: [dx, dy] 相对核心中心 */
export const SEA_FORTRESS_HEX_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [0, 0],   // type 25: 核心
  [0, -1],  // type 26: 北炮台
  [1, -1],  // type 27: 东北炮台
  [1, 0],   // type 28: 东南炮台
  [0, 1],   // type 29: 南炮台
  [-1, 0],  // type 30: 西南炮台
  [-1, -1], // type 31: 西北炮台
];

export function isSeaFortressType(typeId: number): boolean {
  return typeId >= FORTRESS_CORE_TYPE && typeId <= FORTRESS_TURRET_MAX;
}

export function isSeaFortressCore(typeId: number): boolean {
  return typeId === FORTRESS_CORE_TYPE;
}

/** battle_fortress.png 图块索引: 0..6 完好, 7..13 损毁 */
export function fortressSpriteIndex(typeId: number, destroyed: boolean): number {
  const part = Math.max(0, Math.min(6, typeId - FORTRESS_CORE_TYPE));
  return (destroyed ? 7 : 0) + part;
}

/** 统计海战场上某一方仍存活的洋上要塞部件数量 */
export function countLivingFortressParts(battle: any, sideIdx = 1): number {
  const m: WorldModel = battle.m;
  const E = sideIdx + 1;
  let living = 0;
  for (let B = battle.combat.fleet(E).flagshipId; B; B = battle.combat.ship(B).nextShipId) {
    const slotRef = battle.combat.ship(B).slotRef;
    if (!slotRef) continue;
    const S = shipSlotByRef(m, slotRef);
    const typeId = m.ship(S.ship).typeId;
    if (!isSeaFortressType(typeId)) continue;
    if (S.durability > 0 && !(battle.combat.ship(B).orders & ShipOrder.OUT)) {
      living++;
    }
  }
  return living;
}

/** 0x409980: 当任意外围炮台尚存时, 洋上要塞核心 (type 25) 处于护盾保护中 */
export function isFortressCoreProtected(battle: any, targetB: number): boolean {
  if (!battle?.m?.isGaiden) return false;
  const slotRef = battle.combat.ship(targetB).slotRef;
  if (!slotRef) return false;
  const S = shipSlotByRef(battle.m, slotRef);
  const typeId = battle.m.ship(S.ship).typeId;
  if (!isSeaFortressCore(typeId)) return false;
  const sideIdx = (battle.combat.ship(targetB).affiliation >> 4) & 3;
  return countLivingFortressParts(battle, sideIdx) > 1;
}

/** 为人物理编号 bossPersonId (默认 60) 编成完整 7 部件洋上要塞舰队 (ships[65..71]) */
export function prepareSeaFortressEnemyFleet(m: WorldModel, bossPersonId = 60): void {
  const boss = m.person(bossPersonId);
  const fl = m.fleet(boss.fleet);
  fl.flags = (fl.flags | FleetFlag.AT_SEA) & ~FleetFlag.IN_PORT;
  for (let i = 0; i < 10; i++) {
    const sv = fleetShipSlot(fl, i);
    if (i < 7) {
      const shipIdx = 65 + i;
      const typeId = FORTRESS_CORE_TYPE + i;
      const st = m.shipType(typeId);
      sv.ship = shipIdx;
      sv.durability = st.durability;
      sv.maxDurability = st.durability;
      sv.turn = 0;
      sv.propulsion = 0;
      sv.guns = i === 0 ? 0 : st.maxGuns;
      sv.crew = i === 0 ? 300 : 200;
      sv.flags = ShipSlotFlag.ACTIVE;
    } else {
      sv.flags = 0;
      sv.durability = 0;
      sv.crew = 0;
    }
  }
}

/** 海战结束码 (0x9BFB) 映射至外传 d9(2,2) v49: 0=胜利, 1=失败, 2=撤退 */
export function mapFortressBattleResult(battleResult: number): number {
  // 4=击沉敌旗舰, 6=单挑击败敌提督 -> 胜利 (0)
  if (battleResult === 4 || battleResult === 6) return 0;
  // 1=日落, 2/3/8/9=撤离/停战 -> 撤退 (2)
  if (battleResult === 1 || battleResult === 2 || battleResult === 3 || battleResult === 8 || battleResult === 9) return 2;
  // 5/7=主角方战败 -> 失败 (1); 0 或未知值表示没有有效战果。
  if (battleResult === 5 || battleResult === 7) return 1;
  return GAIDEN_FORTRESS_BATTLE_UNAVAILABLE;
}
