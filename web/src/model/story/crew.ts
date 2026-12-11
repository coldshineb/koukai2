// 剧情入队与原版 30 格名单：满员时保留剧情，不覆盖已有同伴。
import { GameConst } from "../flags.ts";
import type { WorldModel } from "../schema_views.ts";
import { setPartySalaryUnit } from "../world_helpers.ts";

const QUEUE_LENGTH = 8;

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
  for (const id of m.runtime.pendingStoryCrew) {
    if (id >= 0 && id < 120 && id !== m.globals.hero && !pending.includes(id)) pending.push(id);
  }
  return pending;
}

function writeQueue(m: WorldModel, pending: readonly number[]): void {
  for (let i = 0; i < QUEUE_LENGTH; i++) m.runtime.pendingStoryCrew[i] = pending[i] ?? GameConst.EMPTY_SLOT;
}

/** 优先补齐已承诺入队的同伴；港内和海上共用，不依赖界面。 */
export function completePendingStoryCrew(m: WorldModel): void {
  const pending = readQueue(m);
  if (!pending.length) return;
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
