// 外传初始世界只保存不同的具名字段，三个战役初值共用基础实体。
import type { NamedWorldState } from "./named_state.ts";
import type { WorldRecords } from "../data/world_records.ts";

type Fields<T> = Partial<T>;

export interface GaidenStartVariant {
  format: "uw2-gaiden-start-v3";
  globals: Fields<NamedWorldState["globals"]>;
  persons: { personId: number; fields: Fields<WorldRecords["persons"][number]> }[];
  crewSlots: { slotId: number; fields: Fields<WorldRecords["crewSlots"][number]> }[];
  personNameIndices: number[];
}

type WorldTableOverrides = {
  [K in keyof WorldRecords]?: { id: number; fields: Fields<WorldRecords[K][number]> }[];
};
export interface GaidenWorldVariant {
  format: "uw2-gaiden-world-v3";
  globals: Fields<NamedWorldState["globals"]>;
  party: Fields<NamedWorldState["party"]>;
  tableOverrides: WorldTableOverrides;
  personNameIndices: number[];
}

/** 仅覆盖已有的具名字段；数组作为完整业务字段替换，不引入原版布局。 */
function applyFields<T extends object>(target: T, fields: Fields<T>, label: string): void {
  for (const key of Object.keys(fields)) {
    if (!Object.hasOwn(target, key)) throw new Error("未知外传字段：" + label + "/" + key);
  }
  Object.assign(target, structuredClone(fields));
}

function applyRows<T extends object>(rows: T[], changes: { id: number; fields: Fields<T> }[], label: string): void {
  const seen = new Set<number>();
  for (const { id, fields } of changes) {
    if (!Number.isInteger(id) || id < 0 || id >= rows.length || seen.has(id)) {
      throw new Error("外传世界实体编号无效：" + label + "/" + id);
    }
    seen.add(id);
    applyFields(rows[id], fields, label + "/" + id);
  }
}

export function expandGaidenStart(base: NamedWorldState, variant: GaidenStartVariant): NamedWorldState {
  if (base.format !== "uw2-world-5" || base.campaign !== "gaiden" || variant.format !== "uw2-gaiden-start-v3") {
    throw new Error("外传初始世界格式错误");
  }
  const world = structuredClone(base);
  applyFields(world.globals, variant.globals, "globals");
  applyRows(world.tables.persons, variant.persons.map(({ personId, fields }) => ({ id: personId, fields })), "persons");
  applyRows(world.tables.crewSlots, variant.crewSlots.map(({ slotId, fields }) => ({ id: slotId, fields })), "crewSlots");
  if (!world.runtime || variant.personNameIndices.length !== 240 ||
      variant.personNameIndices.some(v => !Number.isInteger(v) || v < 0 || v > 255)) throw new Error("外传人物名索引无效");
  world.runtime.gaiden.personNameIndices = [...variant.personNameIndices];
  return world;
}

export function expandGaidenWorld(base: NamedWorldState, variant: GaidenWorldVariant): NamedWorldState {
  if (base.format !== "uw2-world-5" || base.campaign !== "uw2" || variant.format !== "uw2-gaiden-world-v3") {
    throw new Error("外传共享世界格式错误");
  }
  const world = structuredClone(base);
  world.campaign = "gaiden";
  applyFields(world.globals, variant.globals, "globals");
  applyFields(world.party, variant.party, "party");
  for (const key of Object.keys(variant.tableOverrides) as (keyof WorldRecords)[]) {
    if (!Object.hasOwn(world.tables, key)) throw new Error("未知外传实体表：" + key);
    const changes = variant.tableOverrides[key];
    if (changes) applyRows<WorldRecords[keyof WorldRecords][number]>(world.tables[key], changes, key);
  }
  if (!world.runtime || variant.personNameIndices.length !== 240 ||
      variant.personNameIndices.some(v => !Number.isInteger(v) || v < 0 || v > 255)) throw new Error("外传人物名索引无效");
  world.runtime.gaiden.personNameIndices = [...variant.personNameIndices];
  return world;
}
