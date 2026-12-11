export { getWorkState, setWorkCurParam } from "./story/business.ts";
// 强类型领域视图与复合业务辅助函数。
import {
  BarmaidView,
  CountryView,
  FleetView,
  PersonView,
  PortEconomyView,
  ShipSlotView,
  WorldModel,
} from "./schema_views.ts";
import { copyNamedFields } from "./named_state.ts";
import { GameConst, ShipSlotFlag } from "./flags.ts";

export const WorldConst = {
  NORMAL_PORTS: 100,
  TOTAL_PORTS: 130,
  TOTAL_DISCOVERIES: 100,
  TOTAL_ITEMS: 100,
  TOTAL_FLEETS: 70,
  TOTAL_PERSONS: 120,
  TOTAL_BARMAIDS: 24,
  TOTAL_NOBLES: 20,
  TOTAL_COUNTRIES: 6,
  TOTAL_SHIP_TYPES: 25,
  TOTAL_DOCK_SLOTS: 30,
  PORT_DISCOVERED_BIT: 0x10,
  PORT_OWNER_MASK: 0x07,
  DISCOVERY_CHART_BIT: 0x40,
  SHIP_LARGE_BIT: 0x10,
} as const;

/** 舰队内第 slot 艘船的船位视图 (0..9) */
export function fleetShipSlot(fleet: FleetView, slot: number): ShipSlotView {
  return fleet.shipSlot(slot);
}

/** 业务引用使用稳定实体编号，不包含原版内存地址。 */
export function personByRef(m: WorldModel, ref: number): PersonView { return m.person(ref - 1); }
export function fleetByRef(m: WorldModel, ref: number): FleetView { return m.fleet(ref - 1); }
export function shipSlotByRef(m: WorldModel, ref: number): ShipSlotView { return m.shipSlotByRef(ref); }
export function barmaidByRef(m: WorldModel, ref: number): BarmaidView { return m.barmaid(ref - 1); }

/** 当前主角所属舰队 */
export function heroFleet(m: WorldModel): FleetView {
  return m.fleet(m.heroPerson().fleet);
}

/** 主角舰队船位 (0..9) */
export function heroShipSlot(m: WorldModel, slot: number): ShipSlotView {
  return fleetShipSlot(heroFleet(m), slot);
}

/** 主角舰队船位 (0..9) 或船坞寄存船位 (10..39) */
export function heroOrDockSlot(m: WorldModel, slot: number): ShipSlotView {
  return slot < 10 ? fleetShipSlot(heroFleet(m), slot) : m.dockSlot(slot - 10);
}

// 前 40 条是玩家船只记录；其后是船型模板，不能分配或释放。
const PERSONAL_SHIP_RECORDS = GameConst.FLEET_SHIPS + WorldConst.TOTAL_DOCK_SLOTS;

function occupiedShipRecordIds(m: WorldModel, exceptSlot: number): Set<number> {
  const records = new Set<number>();
  for (let i = 0; i < PERSONAL_SHIP_RECORDS; i++) {
    if (i === exceptSlot) continue;
    const s = heroOrDockSlot(m, i), state = s.flags & ShipSlotFlag.STATE_MASK;
    if (state === ShipSlotFlag.ACTIVE || state === ShipSlotFlag.BUILDING) records.add(s.ship);
  }
  return records;
}

/** 同一船只记录可能被多个船位引用；最后一个所有者才能释放记录。 */
export function canReleaseShipRecord(m: WorldModel, slot: number): boolean {
  const id = heroOrDockSlot(m, slot).ship;
  return id < PERSONAL_SHIP_RECORDS && !occupiedShipRecordIds(m, slot).has(id);
}

function unclaimedShipRecords(m: WorldModel, reserved: Set<number>): number[] {
  const free: number[] = [];
  for (let i = 0; i < PERSONAL_SHIP_RECORDS; i++) {
    if (!reserved.has(i) && m.ship(i).type === GameConst.EMPTY_SLOT) free.push(i);
  }
  return free;
}

/** 海战收编同时需要空记录及空舰队位，不能抢用船坞、在建船或其他船位引用。 */
export function findFreeShipRecords(m: WorldModel): number[] {
  return unclaimedShipRecords(m, occupiedShipRecordIds(m, -1));
}

/** 换购优先复用旧船独有记录；无安全候选时返回 -1，不能退回记录 0。 */
export function findShipRecord(m: WorldModel, tradeSlot = -1): number {
  const reserved = occupiedShipRecordIds(m, tradeSlot);
  if (tradeSlot >= 0) {
    const current = heroOrDockSlot(m, tradeSlot).ship;
    if (current < PERSONAL_SHIP_RECORDS && !reserved.has(current)) return current;
  }
  return unclaimedShipRecords(m, reserved)[0] ?? -1;
}

/** 写入出航天数 */
export function setDaysAtSea(m: WorldModel, days: number): void {
  m.globals.daysAtSea = days;
}

/** 头像渲染只接收实际需要的业务字段。 */
export interface PersonPortraitData { portrait: number; face: number; hasName: boolean }
export function personPortrait(p: PersonView): PersonPortraitData {
  return { portrait: p.portrait, face: p.face, hasName: Boolean(p.givenName || p.familyName) };
}

/** 海上气象、海流与出航天数 */
export function getSeaEnv(m: WorldModel) {
  const a = m.globals.portFlags;
  const b = m.globals.windCur;
  return {
    windDir: (a & 0x38) >> 3,
    windStr: a & 7,
    curDir: (b & 0x38) >> 3,
    curStr: b & 7,
    daysAtSea: m.globals.daysAtSea,
  };
}

/** 世界航海图 (90×45) 某格是否已探索 (MSB 优先) */
export function isWorldCellExplored(m: WorldModel, col: number, row: number): boolean {
  return m.runtime.exploration.cells[row]?.[((col % 90) + 90) % 90] ?? false;
}

export interface ExtraTradeLogRecord {
  dateWord: number;
  type: number;
  arg4: number;
  arg6: number;
  arg8: number;
  arg10: number;
}

export interface TradeLogEntryView {
  dateWord: number;
  type: number;
  argU8: (off: number) => number;
  argU16: (off: number) => number;
  argI32HiLo: (off: number) => number;
}

function makeExtraTradeLogAccessor(rec: ExtraTradeLogRecord): TradeLogEntryView {
  const words = [rec.arg4, rec.arg6, rec.arg8, rec.arg10];
  return {
    dateWord: rec.dateWord & 0xffff,
    type: rec.type & 0xffff,
    argU8: (off: number) => {
      const w = words[off >> 1] ?? 0;
      return (off & 1 ? w >> 8 : w) & 0xff;
    },
    argU16: (off: number) => (words[off >> 1] ?? 0) & 0xffff,
    argI32HiLo: (off: number) => {
      const hi = words[off >> 1] ?? 0;
      const lo = words[(off >> 1) + 1] ?? 0;
      return ((lo | (hi << 16)) | 0);
    },
  };
}

/** 航海日志第 index 笔 (0..47) */
export function getTradeLogEntry(m: WorldModel, index: number): TradeLogEntryView {
  return makeExtraTradeLogAccessor(m.runtime.journal[index]);
}

/** 按时间顺序返回航海日志：扩展历史在前，原版缓冲的最近 48 笔在后。 */
export function collectTradeLogEntries(m: WorldModel): TradeLogEntryView[] {
  const extra: ExtraTradeLogRecord[] = (m.st as any).extraTradeLogs ?? [];
  const out = extra.map(makeExtraTradeLogAccessor);
  for (let i = 0; i < GameConst.TRADE_LOG_COUNT; i++) {
    const e = getTradeLogEntry(m, i);
    if (e.dateWord === 0xffff) break;
    out.push(e);
  }
  return out;
}

/** 是否存在至少一笔航海日志 */
export function hasTradeLogEntries(m: WorldModel): boolean {
  const extra: ExtraTradeLogRecord[] = (m.st as any).extraTradeLogs ?? [];
  return extra.length > 0 || getTradeLogEntry(m, 0).dateWord !== 0xffff;
}

/** 有符号 16 位转换 */
export function toS16(v: number): number {
  return (v << 16) >> 16;
}

/** 国家记录补充字段（敌对国、重点港、援助清零） */
export function getCountryExtra(country: CountryView) {
  return {
    get rival(): number { return country.data.rival; },
    set rival(v: number) { country.data.rival = v & 255; },
    get keyPort(): number { return country.data.keyPort; },
    set keyPort(v: number) { country.data.keyPort = v & 255; },
    clearAidExtra(): void { country.data.aidExtra = 0; },
  };
}

/** 港口经济补充字段（造船地域表索引、造船剩余天数） */
export function getPortEcoExtra(eco: PortEconomyView) { return eco.data; 
}

/** 写入当前工作参数 */

/** 写入未报告探索格数 */
export function setExploreUnrep(m: WorldModel, v: number): void {
  m.runtime.exploration.unreported = v & 65535;
}

/** 完成世界地图后全量点亮 90×45 探索位图 */
export function revealEntireWorldMap(m: WorldModel): void {
  for (const row of m.runtime.exploration.cells) { row.fill(true, 0, 90); row.fill(false, 90); }
}

/** 写入海流字节 */
export function setWindCurrent(m: WorldModel, v: number): void {
  m.globals.windCur = v;
}

/** 读取/写入出航天数 */
export function getDaysAtSea(m: WorldModel): number {
  return m.globals.daysAtSea;
}

/** 读取/写入每日冷却计数器 (DS:0x10a6) */
export function getSeaCooldown(m: WorldModel): number {
  return m.globals.stormCooldown;
}
export function setSeaCooldown(m: WorldModel, v: number): void {
  m.globals.stormCooldown = v;
}

/** 港口经济造船倒数天数写入 */
export function setPortBuildDays(eco: PortEconomyView, days: number): void {
  eco.data.buildDays = days & 255;
}

/** 读取/写入 32 位金钱（与 GlobalsView.money 同步） */
export function setHeroMoney(m: WorldModel, v: number): void {
  m.globals.money = Math.min(v, GameConst.MAX_CASH);
}

/** 先加再限制上限，避免位运算提前将 32 位现金溢出为负值。 */
export function addCashClamped(cash: number, delta: number): number {
  return Math.min(cash + delta, GameConst.MAX_CASH) | 0;
}

/** 收集可用作新船船长的人选：主角未任船长时列入主角，再加职务 > 2 的随行同伴 */
export function collectAvailableCaptains(m: WorldModel): number[] {
  const heroId = m.globals.hero;
  const list: number[] = [];
  let i = 0;
  for (; i < GameConst.FLEET_SHIPS; i++) {
    if ((heroShipSlot(m, i).flags & ShipSlotFlag.STATE_MASK) === 0) continue;
    if (m.crewSlot(i).captain === heroId) break;
  }
  if (i === GameConst.FLEET_SHIPS) list.push(heroId);
  for (let k = 0; k < GameConst.PARTY_SLOTS; k++) {
    const n = m.partyCrew(k);
    if (n !== GameConst.EMPTY_SLOT && m.person(n).role > 2) list.push(n);
  }
  return list;
}

/** 将原版航海日志工作区清为 FF。 */
export function clearTradeLogsBuffer(m: WorldModel): void {
  for (const record of m.runtime.journal) Object.assign(record, {
    dateWord: 65535, type: 65535, arg4: 65535, arg6: 65535, arg8: 65535, arg10: 65535,
  });
}

export function clearExploreMap(m: WorldModel): void {
  for (const row of m.runtime.exploration.cells) row.fill(false);
}

export function markWorldCellExplored(m: WorldModel, col: number, row: number): void {
  const cells = m.runtime.exploration.cells[row];
  if (!cells || col < 0 || col >= 90) return;
  cells[col] = true;
  m.runtime.exploration.total = (m.runtime.exploration.total + 1) & 65535;
}

export function markExploreLocationNode(m: WorldModel, nodeIdx: number): void {
  if (nodeIdx >= 0 && nodeIdx < m.runtime.exploration.locationNodes.length) m.runtime.exploration.locationNodes[nodeIdx] = true;
}

/** 同伴薪水/贡献基准字节 (DS:0x2e39 + slot) */
export function getPartySalaryUnit(m: WorldModel, slot: number): number {
  return m.party.salaryUnits[slot] ?? 0;
}

export function setPartySalaryUnit(m: WorldModel, slot: number, v: number): void {
  if (slot >= 0 && slot < m.party.salaryUnits.length) m.party.salaryUnits[slot] = v & 255;
}

/** 海上补给配给比例 (DS:0x2e19 水 %, DS:0x2e1a 食物 %) */
export function getWaterRationPct(m: WorldModel): number {
  return m.party.waterRation;
}
export function setWaterRationPct(m: WorldModel, v: number): void {
  m.party.waterRation = v & 255;
}
export function getFoodRationPct(m: WorldModel): number {
  return m.party.foodRation;
}
export function setFoodRationPct(m: WorldModel, v: number): void {
  m.party.foodRation = v & 255;
}

/** 舰队补充视图 (舰员特长槽 +0x1d..+0x20 等) */
export function getFleetOfficer(fleet: FleetView, i: number): number {
  return fleet.data.officers[i] ?? GameConst.EMPTY_SLOT;
}
export function setFleetOfficer(fleet: FleetView, i: number, v: number): void {
  if (i >= 0 && i < fleet.data.officers.length) fleet.data.officers[i] = v & 255;
}

/** 国家记录额外扩展 (方针 +3, 资金援助附加 +6, 活跃度 +9, 占领港 +0x19+i) */
export function getCountryMonthlyExtra(country: CountryView) {
  return {
    get policy(): number { return country.data.policy; },
    set policy(v: number) { country.data.policy = v & 255; },
    get aggressiveness(): number { return country.data.aggressiveness; },
    get aidExtra(): number { return country.data.aidExtra; },
    set aidExtra(v: number) { country.data.aidExtra = v & 255; },
    setCapturedPort(i: number, portId: number): void {
      if (i >= 0 && i < country.data.capturedPorts.length) country.data.capturedPorts[i] = portId & 255;
    },
  };
}

/** 读人物任意偏移字节 (仅限未命名字节如 +0x1b, 待后续具名化) */
export function isComposedPortrait(p: PersonView): boolean {
  return Boolean(p.portrait & 49152);
}

/** 写入航海日志：最近 48 笔沿用原版环形缓冲，移出的历史保存在扩展列表。 */
export function appendTradeLog(
  m: WorldModel,
  rt: { year: number; month: number; day: number },
  kind: number,
  g: number,
  price: number,
  amount: number,
  a6 = 0,
): void {
  const journal = m.runtime.journal;
  let i = journal.findIndex(record => record.dateWord === 65535);
  if (i < 0) {
    const { dateWord, type, arg4, arg6, arg8, arg10 } = journal[0];
    const list: ExtraTradeLogRecord[] = ((m.st as any).extraTradeLogs ??= []);
    list.push({ dateWord, type, arg4, arg6, arg8, arg10 });
    for (let k = 0; k < journal.length - 1; k++) Object.assign(journal[k], journal[k + 1]);
    i = journal.length - 1;
  }
  Object.assign(journal[i], {
    dateWord: ((12 * rt.year + rt.month) * 31 + rt.day) & 65535,
    type: kind & 65535, arg4: g & 65535, arg6: a6 & 65535, arg8: price & 65535, arg10: amount & 65535,
  });
}

/** 港内 NPC 坐标/朝向 (DS:0x0cbc + i * 3) */
export function getPortNpc(m: WorldModel, i: number) {
  return { ...m.runtime.portNpcs[i] };
}

export function setPortNpc(m: WorldModel, i: number, field: number, v: number): void {
  const npc = m.runtime.portNpcs[i], key = (["x", "y", "d"] as const)[field];
  if (npc && key) npc[key] = v & 255;
}

/** 交换两个船位 (0..39) 的船位记录 (9B) 与船员配置记录 (30B) */
export function swapShipAndCrewSlots(m: WorldModel, a: number, b: number): void {
  const swap = (first: object, second: object) => {
    const previous = structuredClone(first);
    copyNamedFields(first, second);
    copyNamedFields(second, previous);
  };
  swap(heroOrDockSlot(m, a).data, heroOrDockSlot(m, b).data);
  swap(m.crewSlot(a).data, m.crewSlot(b).data);
}

/** 舰队自动航行路线模式与 Bresenham 误差寄存器 (+0x0d/+0x0e) */
export function getFleetRouteExtra(fleet: FleetView) {
  return {
    get routeMode(): number { return fleet.routeFlags >>> 8; },
    set routeMode(v: number) { fleet.routeFlags = (fleet.routeFlags & 255) | ((v & 255) << 8); },
    get routeErr(): number { return fleet.data.routeErr; },
    set routeErr(v: number) { fleet.data.routeErr = v & 65535; },
  };
}

/** 探索世界地图网格：若该格尚未探索，置位并递增总探索数与未报告格数 */
export function discoverWorldCellIfUnseen(m: WorldModel, col: number, row: number): void {
  const exploration = m.runtime.exploration;
  const cells = exploration.cells[row];
  if (!cells) return;
  const c = ((col % 90) + 90) % 90;
  if (!cells[c]) {
    exploration.total = (exploration.total + 1) & 65535;
    exploration.unreported = (exploration.unreported + 1) & 65535;
    cells[c] = true;
  }
}

/** 地点探索位图查询 (DS:0x1046) */
export function isExploreLocationNodeMarked(m: WorldModel, nodeIdx: number): boolean {
  return m.runtime.exploration.locationNodes[nodeIdx] ?? false;
}

/** 海上特殊事件/海怪触发点 (DS:0x1012 + 4*i, 事件编号 0x103a + i, 当前序号 0x1044) */
export function getSeaEncounter(m: WorldModel, i: number) {
  return m.runtime.seaEncounters[i];
}

export function getSeaEncounterIndex(m: WorldModel): number {
  return m.runtime.seaEncounterIndex;
}

export function setSeaEncounterIndex(m: WorldModel, v: number): void {
  m.runtime.seaEncounterIndex = v & 255;
}

/** 将中古船缓存第 slotIdx 项（8B）提升至第 0 格 */
export function promoteUsedShipCache(m: WorldModel, slotIdx: number): void {
  const cache = m.records.usedShipCache, selected = structuredClone(cache[slotIdx]);
  for (let k = slotIdx; k > 0; k--) copyNamedFields(cache[k], cache[k - 1]);
  copyNamedFields(cache[0], selected);
}

/** 中古船缓存整体后移 1 格，准备填入新进港的数据 */
export function shiftUsedShipCache(m: WorldModel): void {
  const cache = m.records.usedShipCache;
  for (let k = cache.length - 1; k > 0; k--) copyNamedFields(cache[k], cache[k - 1]);
}

/** 读写指定地址的 0 结尾字符串（供 NameInput 等通用编辑框使用） */

/** 依职务优先序在随行同伴中择一发言者（未命中则保留最后一个有效同伴或返回 EMPTY_SLOT，对应 seg0:9076 / 909b） */
export function pickCrewSpeaker(m: WorldModel, order: readonly number[] = [3, 4, 5, 2, 6]): number {
  let who: number = GameConst.EMPTY_SLOT;
  for (let k = 0; k < order.length; k++) {
    for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
      const n = m.partyCrew(i);
      if (n === GameConst.EMPTY_SLOT) continue;
      who = n;
      if (m.person(n).role === order[k]) return who;
    }
  }
  return who;
}
