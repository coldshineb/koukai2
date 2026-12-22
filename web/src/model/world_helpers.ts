// 强类型领域视图与复合业务辅助函数。
import {
  BarmaidView,
  CountryView,
  FleetView,
  PersonView,
  PortEconomyView,
  PortView,
  ShipSlotView,
  WorldModel,
} from "./schema_views.ts";
import { copyNamedFields } from "./named_state.ts";
import { FleetFlag, GameConst, ItemFlag, PersonFace, PortRegion, ShipSlotFlag, SeaWind } from "./flags.ts";

export const WorldConst = {
  NORMAL_PORTS: 100,
  TOTAL_PORTS: 130,
  MAP_DISCOVERIES: 98, // 最后两条存档记录没有对应的地图地点
  TOTAL_DISCOVERIES: 100,
  TOTAL_ITEMS: 100,
  TOTAL_FLEETS: 70,
  TOTAL_PERSONS: 120,
  TOTAL_BARMAIDS: 30,
  TOTAL_NOBLES: 20,
  TOTAL_COUNTRIES: 6,
  TOTAL_SHIP_TYPES: 25,
  TOTAL_DOCK_SLOTS: 30,
  TOTAL_SHIPS: 40,
} as const;

export function isCapitalPort(m: WorldModel, port: number): boolean {
  for (let i = 0; i < WorldConst.TOTAL_COUNTRIES; i++) if (m.country(i).capitalPort === port) return true;
  return false;
}

/** 外传米兰达是否已装备「伊斯兰女装」(#99) 进行奥斯曼伪装。 */
export function isMirandaOttomanDisguised(m: WorldModel): boolean {
  return Boolean(
    m.isGaiden &&
    m.globals.hero === 0 &&
    (m.item(99).kindFlags & ItemFlag.EQUIPPED) !== 0,
  );
}

/** 旧档可能有两国同时过线或支持度越界。保留已过线的属国，其他国家按比例分享剩余额度。 */
function normalizePortInfluence(eco: PortEconomyView, preferred: number): number {
  let owner = 6;
  let total = 0;
  for (let i = 0; i < WorldConst.TOTAL_COUNTRIES; i++) {
    const value = Math.min(100, Math.max(0, Math.trunc(eco.getInfluence(i))));
    if (value !== eco.data.influence[i]) eco.setInfluence(i, value);
    if (value >= 75) owner = i;
    total += value;
  }
  if (total <= 100) return owner;
  if (preferred < WorldConst.TOTAL_COUNTRIES && eco.getInfluence(preferred) >= 75) owner = preferred;
  const own = owner === 6 ? 0 : eco.getInfluence(owner);
  let room = 100 - own;
  total -= own;
  for (let i = 0; i < WorldConst.TOTAL_COUNTRIES && total > 0; i++) {
    if (i === owner) continue;
    const before = eco.getInfluence(i);
    const retained = Math.round(before * room / total);
    eco.setInfluence(i, retained);
    room -= retained;
    total -= before;
  }
  return owner;
}

/** 玩家与电脑投资都从其他国家轮流扣减。无国籍时仅削减他国支持度。 */
export function transferPortInfluence(port: PortView, eco: PortEconomyView, nation: number, points: number): void {
  normalizePortInfluence(eco, port.region & PortRegion.OWNER_MASK);
  const own = eco.getInfluence(nation);
  let remaining = Math.min(100 - own, Math.max(0, Math.trunc(points)));
  if (nation < WorldConst.TOTAL_COUNTRIES) eco.setInfluence(nation, own + remaining);
  while (remaining > 0) {
    const before = remaining;
    for (let i = 0; i < WorldConst.TOTAL_COUNTRIES && remaining > 0; i++) {
      if (i === nation || eco.getInfluence(i) <= 0) continue;
      eco.setInfluence(i, eco.getInfluence(i) - 1);
      remaining--;
    }
    if (remaining === before) break;
  }
}

/** 投资、日结和夺港共用归属规则。旧档有两国同时过线时，优先保留当前属国。 */
export function resolvePortOwner(port: PortView, eco: PortEconomyView, conqueror?: number): number {
  const previous = port.region & PortRegion.OWNER_MASK;
  const owner = normalizePortInfluence(eco, conqueror ?? previous);
  if (owner !== previous) {
    port.region = (port.region & ~PortRegion.OWNER_MASK) | owner;
    if (owner === 6) port.region &= ~PortRegion.IMPORTANT;
    else if (port.id >= 42 && eco.commerce < 150) port.region |= PortRegion.IMPORTANT;
  }
  return owner;
}

/** 海盗也参与双边外交，同国交战只影响个人声望。旧档数值不对称时，交战不能让任何一方更友好。 */
export function lowerMutualRelations(m: WorldModel, a: number, b: number, loss: number): void {
  if (a === b) return;
  const first = m.country(a), second = m.country(b);
  const before = Math.min(100, first.getRelations(b), second.getRelations(a));
  const after = Math.max(0, before - loss);
  first.setRelations(b, after);
  second.setRelations(a, after);
}

/** 舰队内第 slot 艘船的船位视图 (0..9) */
export function fleetShipSlot(fleet: FleetView, slot: number): ShipSlotView {
  return fleet.shipSlot(slot);
}

/** 战力由现役船的耐久总和决定，船坞和在建船不计入。 */
export function fleetStrength(fl: FleetView): number {
  let sum = 0;
  for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
    const ship = fleetShipSlot(fl, i);
    if ((ship.flags & ShipSlotFlag.STATE_MASK) === ShipSlotFlag.ACTIVE) sum += ship.durability;
  }
  return Math.trunc((sum + 4) / 5);
}

export function updateFleetStrength(fl: FleetView): void {
  fl.strength = fleetStrength(fl);
  if (!fl.strength) fl.flags &= ~FleetFlag.AT_SEA;
}

/** 预设和旧档中可能未写入战力。初始化时保留现有值和剧情舰队的出航状态。 */
export function fillMissingFleetStrengths(m: WorldModel): void {
  for (let i = 0; i < WorldConst.TOTAL_FLEETS; i++) {
    const fl = m.fleet(i);
    if (!fl.strength && (fl.flags & FleetFlag.AT_SEA)) fl.strength = fleetStrength(fl);
  }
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
    if (!reserved.has(i) && m.ship(i).type === null) free.push(i);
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

/** 舰队位也能被外港的在建船占用，不能按现役船只数量判断是否有空位。 */
export function findFreeFleetSlot(m: WorldModel): number {
  for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
    const state = heroShipSlot(m, i).flags & ShipSlotFlag.STATE_MASK;
    if (state !== ShipSlotFlag.ACTIVE && state !== ShipSlotFlag.BUILDING) return i;
  }
  return -1;
}

/** 王室援助和剧情赠船共用。先确认船位与独立记录均可用，再修改舰队。 */
export function prepareGrantedShip(m: WorldModel, type: number, port: number, replaceSlot?: number) {
  const slot = replaceSlot ?? findFreeFleetSlot(m);
  if (!Number.isInteger(slot) || slot < 0 || slot >= GameConst.FLEET_SHIPS) return null;
  const sv = heroShipSlot(m, slot), cs = m.crewSlot(slot);
  const state = sv.flags & ShipSlotFlag.STATE_MASK;
  if (state === ShipSlotFlag.BUILDING) return null;
  const replacing = state === ShipSlotFlag.ACTIVE;
  const record = findShipRecord(m, replacing ? slot : -1);
  if (record < 0) return null;

  const captain = replacing ? cs.captain : null;
  const stype = m.shipType(type), tmpl = m.ship(type + WorldConst.TOTAL_SHIPS);
  const ship = m.ship(record), durability = Math.trunc(9 * stype.durability / 10);
  sv.maxDurability = sv.durability = durability;
  sv.turn = stype.turn; sv.propulsion = stype.propulsion;
  sv.guns = 0; sv.crew = 0; sv.ship = record; sv.flags = ShipSlotFlag.BUILDING;
  cs.water = 0; cs.food = 0; cs.material = 0; cs.ammo = 0;
  cs.navRatio = 25; cs.lookRatio = 50; cs.captain = port | GameConst.DOCKED_CAPTAIN; cs.loadTotal = 0;
  for (let k = 0; k < GameConst.CARGO_SLOTS; k++) {
    cs.setCargoGoods(k, null); cs.setCargoAmts(k, 0);
  }
  ship.maxGuns = tmpl.maxGuns; ship.type = type; ship.flags = tmpl.flags; ship.maxCrew = tmpl.maxCrew;
  ship.maxCargo = stype.capacity - ship.maxGuns - ship.maxCrew;
  return { slot, record, captain };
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
    windDir: (a & SeaWind.DIR_MASK) >> 3,
    windStr: a & SeaWind.STRENGTH_MASK,
    curDir: (b & SeaWind.DIR_MASK) >> 3,
    curStr: b & SeaWind.STRENGTH_MASK,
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
    dateWord: rec.dateWord,
    type: rec.type,
    argU8: (off: number) => {
      const w = words[off >> 1] ?? 0;
      return off & 1 ? w >> 8 : w;
    },
    argU16: (off: number) => words[off >> 1] ?? 0,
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
/** 国家记录补充字段（敌对国、重点港、援助清零） */
export function getCountryExtra(country: CountryView) {
  return {
    get rival(): number { return country.data.rival; },
    set rival(v: number) { country.data.rival = v; },
    get keyPort(): number { return country.data.keyPort; },
    set keyPort(v: number) { country.data.keyPort = v; },
    clearAidExtra(): void { country.data.aidExtra = 0; },
  };
}

/** 港口经济补充字段（造船地域表索引、造船剩余天数） */
export function getPortEcoExtra(eco: PortEconomyView) { return eco.data; 
}

/** 写入当前工作参数 */

/** 完成世界地图后全量点亮 90×45 探索位图 */
export function revealEntireWorldMap(m: WorldModel): void {
  for (const row of m.runtime.exploration.cells) { row.fill(true, 0, 90); row.fill(false, 90); }
}

/** 读取/写入 32 位金钱（与 GlobalsView.money 同步） */
export function setHeroMoney(m: WorldModel, v: number): void {
  m.globals.money = Math.min(v, GameConst.MAX_CASH);
}

/** 先加再限制上限，避免位运算提前将 32 位现金溢出为负值。 */
export function addCashClamped(cash: number, delta: number): number {
  return Math.min(cash + delta, GameConst.MAX_CASH);
}

/** 船员栏里的同伴（不含主角） */
export function partyMembers(m: WorldModel): number[] {
  const L: number[] = [];
  for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
    const v = m.partyCrew(i);
    if (v !== null) L.push(v);
  }
  return L;
}

/** 随身物（去掉空格） */
export function inventoryItems(m: WorldModel): number[] {
  const L: number[] = [];
  for (let i = 0; i < GameConst.INV_SLOTS; i++) {
    const v = m.inventory(i);
    if (v !== null) L.push(v);
  }
  return L;
}

/** 入队前由调用方确认空位。原提督离开后，旧舰队留船等候重新指派。 */
export function enlistCrew(m: WorldModel, slot: number, id: number, stayPort: number | null = null): void {
  const person = m.person(id), fleet = m.heroPerson().fleet;
  if (person.fleet < WorldConst.TOTAL_FLEETS && person.fleet !== fleet) {
    const old = m.fleet(person.fleet);
    if (old.admiral === id) {
      old.flags &= ~FleetFlag.AT_SEA;
      old.admiral = null;
    }
  }
  m.setPartyCrew(slot, id);
  person.face |= PersonFace.ACTIVE;
  person.role = 6;
  person.fleet = fleet;
  person.stayPort = stayPort;
}

export function captainSlot(m: WorldModel, person: number): number {
  for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
    if ((heroShipSlot(m, i).flags & ShipSlotFlag.STATE_MASK) === ShipSlotFlag.ACTIVE && m.crewSlot(i).captain === person) return i;
  }
  return -1;
}

/** 无船开局可以存档，调换船长中途不能留下无旗舰的舰队。 */
export function needsCommandShip(m: WorldModel): boolean {
  let active = false;
  for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
    if ((heroShipSlot(m, i).flags & ShipSlotFlag.STATE_MASK) !== ShipSlotFlag.ACTIVE) continue;
    if (m.crewSlot(i).captain === m.globals.hero) return false;
    active = true;
  }
  return active;
}

/** 收集可用作新船船长的人选：主角未任船长时列入主角，再优先列入闲置人员（职务 > 5），最后列入助手/会计/水手长 */
export function collectAvailableCaptains(m: WorldModel): number[] {
  const heroId = m.globals.hero;
  const list: number[] = [];
  if (captainSlot(m, heroId) < 0) list.push(heroId);
  const idle: number[] = [];
  const officers: number[] = [];
  for (let k = 0; k < GameConst.PARTY_SLOTS; k++) {
    const n = m.partyCrew(k);
    if (n === null) continue;
    const role = m.person(n).role;
    if (role > 5) idle.push(n);
    else if (role > 2) officers.push(n);
  }
  list.push(...idle, ...officers);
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
  m.runtime.exploration.total = m.runtime.exploration.total + 1;
}

export function markExploreLocationNode(m: WorldModel, nodeIdx: number): void {
  if (nodeIdx >= 0 && nodeIdx < m.runtime.exploration.locationNodes.length) m.runtime.exploration.locationNodes[nodeIdx] = true;
}

/** 同伴薪水/贡献基准字节 */
export function getPartySalaryUnit(m: WorldModel, slot: number): number {
  return m.party.salaryUnits[slot] ?? 0;
}

export function setPartySalaryUnit(m: WorldModel, slot: number, v: number): void {
  if (slot >= 0 && slot < m.party.salaryUnits.length) m.party.salaryUnits[slot] = v;
}

/** 舰队补充视图 (舰员特长槽 +0x1d..+0x20 等) */
export function getFleetOfficer(fleet: FleetView, i: number): number | null {
  return fleet.data.officers[i] ?? null;
}
export function setFleetOfficer(fleet: FleetView, i: number, v: number | null): void {
  if (i >= 0 && i < fleet.data.officers.length) fleet.data.officers[i] = v;
}

/** 国家记录额外扩展 (方针 +3, 资金援助附加 +6, 活跃度 +9, 占领港 +0x19+i) */
export function getCountryMonthlyExtra(country: CountryView) {
  return {
    get policy(): number { return country.data.policy; },
    set policy(v: number) { country.data.policy = v; },
    get aggressiveness(): number { return country.data.aggressiveness; },
    get aidExtra(): number { return country.data.aidExtra; },
    set aidExtra(v: number) { country.data.aidExtra = v; },
    setCapturedPort(i: number, portId: number | null): void {
      if (i >= 0 && i < country.data.capturedPorts.length) country.data.capturedPorts[i] = portId;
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
    dateWord: (12 * rt.year + rt.month) * 31 + rt.day,
    type: kind, arg4: g, arg6: a6, arg8: price, arg10: amount,
  });
}

/** 港内 NPC 坐标/朝向 */
export function getPortNpc(m: WorldModel, i: number) {
  return { ...m.runtime.portNpcs[i] };
}

export function setPortNpc(m: WorldModel, i: number, field: number, v: number): void {
  const npc = m.runtime.portNpcs[i], key = (["x", "y", "d"] as const)[field];
  if (npc && key) npc[key] = v;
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
    set routeMode(v: number) { fleet.routeFlags = (fleet.routeFlags & 255) | (v << 8); },
    get routeErr(): number { return fleet.data.routeErr; },
    set routeErr(v: number) { fleet.data.routeErr = v; },
  };
}

/** 探索世界地图网格：若该格尚未探索，置位并递增总探索数与未报告格数 */
export function discoverWorldCellIfUnseen(m: WorldModel, col: number, row: number): void {
  const exploration = m.runtime.exploration;
  const cells = exploration.cells[row];
  if (!cells) return;
  const c = ((col % 90) + 90) % 90;
  if (!cells[c]) {
    exploration.total = exploration.total + 1;
    exploration.unreported = exploration.unreported + 1;
    cells[c] = true;
  }
}

/** 地点探索位图查询 */
export function isExploreLocationNodeMarked(m: WorldModel, nodeIdx: number): boolean {
  return m.runtime.exploration.locationNodes[nodeIdx] ?? false;
}

/** 海上特殊事件/海怪触发点 */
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

/** 依职务优先序在随行同伴中择一发言者（未命中则保留最后一个有效同伴或返回 EMPTY_SLOT，对应） */
export function pickCrewSpeaker(m: WorldModel, order: readonly number[] = [3, 4, 5, 2, 6]): number {
  let who: number = GameConst.EMPTY_SLOT;
  for (let k = 0; k < order.length; k++) {
    for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
      const n = m.partyCrew(i);
      if (n === null) continue;
      who = n;
      if (m.person(n).role === order[k]) return who;
    }
  }
  return who;
}
