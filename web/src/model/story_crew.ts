// 剧情入队与原版 30 格名单：满员时保留剧情，不覆盖已有同伴。
import { GameConst } from "./flags.ts";
import type { WorldModel } from "./schema_views.ts";
import { setPartySalaryUnit } from "./world_helpers.ts";

// 已验证本篇、外传原始主角剧本均不使用 V56–V59 / V62。这几个持久化
// 工作变量同时经原版二进制和 V2 statePatch 往返，避免扩大 30 格表或改存档格式。
// 未进入等待队列的原版流程不写这些字节。
const QUEUE_DS = 0x0d4e; // 主角 V56–V59 的 8 个字节
const QUEUE_LENGTH = 8; // 每位主角的正式剧本最多 3 位入队角色
const QUEUE_MAGIC_DS = 0x0d5a; // 主角 V62
const QUEUE_MAGIC = 0x5343; // "SC"
const GIDEON = 73;

function rosterSlot(m: WorldModel, personId: number): number {
  for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
    if (m.partyCrew(i) === personId) return i;
  }
  return -1;
}

function addStoryCrew(m: WorldModel, personId: number, slot: number, fromQueue: boolean): void {
  const person = m.person(personId), hero = m.heroPerson();
  m.setPartyCrew(slot, personId);
  // 延后入队可填入刚腾出的格子；不要继承旧船员还残留的工资。
  if (fromQueue) setPartySalaryUnit(m, slot, 0);
  person.role = 6;
  person.fleet = hero.fleet;
  person.stayPort = hero.stayPort;
}

function readQueue(m: WorldModel): number[] {
  const pending: number[] = [];
  if (m.st.u16(QUEUE_MAGIC_DS) !== QUEUE_MAGIC) return pending;
  for (let i = 0; i < QUEUE_LENGTH; i++) {
    const id = m.st.u8(QUEUE_DS + i) - 1;
    if (id >= 0 && id < 120 && id !== m.globals.hero && !pending.includes(id)) pending.push(id);
  }
  return pending;
}

function writeQueue(m: WorldModel, pending: readonly number[]): void {
  for (let i = 0; i < QUEUE_LENGTH; i++) m.st.set8(QUEUE_DS + i, (pending[i] ?? -1) + 1);
  m.st.set16(QUEUE_MAGIC_DS, pending.length ? QUEUE_MAGIC : 0);
}

/** 优先补齐已承诺入队的同伴；港内和海上共用，不依赖界面。 */
export function completePendingStoryCrew(m: WorldModel): void {
  if (m.st.u16(QUEUE_MAGIC_DS) !== QUEUE_MAGIC) return;
  const pending = readQueue(m);
  let consumed = 0;
  for (const id of pending) {
    if (rosterSlot(m, id) < 0) {
      const slot = rosterSlot(m, GameConst.EMPTY_SLOT);
      if (slot < 0) break;
      addStoryCrew(m, id, slot, true);
    }
    consumed++;
  }
  if (consumed || !pending.length) writeQueue(m, pending.slice(consumed));
}

/** 先确保名单有格位，再同步人物状态；同一角色重复触发时不降职/加第二份。 */
export function requestStoryCrew(m: WorldModel, personId: number): "joined" | "pending" | "unavailable" {
  if (!Number.isInteger(personId) || personId < 0 || personId >= 120 || personId === m.globals.hero) return "unavailable";
  completePendingStoryCrew(m);
  if (rosterSlot(m, personId) >= 0) return "joined";
  const slot = rosterSlot(m, GameConst.EMPTY_SLOT);
  if (slot >= 0) {
    addStoryCrew(m, personId, slot, false);
    return "joined";
  }
  const pending = readQueue(m);
  if (pending.includes(personId)) return "pending";
  if (pending.length >= QUEUE_LENGTH) return "unavailable";
  writeQueue(m, [...pending, personId]);
  return "pending";
}

/** 老版满员读档：第 2 章以后，基德已标为己方水手但未出现在名单才是幽灵入队。 */
export function recoverMissingGideon(m: WorldModel): void {
  if (m.isGaiden || m.globals.hero !== 1 || m.globals.heroChap < 2 ||
      rosterSlot(m, GIDEON) >= 0) return;
  const person = m.person(GIDEON);
  if (person.role !== 6 || person.fleet !== m.heroPerson().fleet) return;
  const status = requestStoryCrew(m, GIDEON);
  if (status === "pending") {
    // 恢复剧本登场前的保留记录；不是把角色丢进自由提督的候选名单。
    person.role = 0;
    person.fleet = 0xfe;
    person.stayPort = GameConst.EMPTY_SLOT;
  }
}
