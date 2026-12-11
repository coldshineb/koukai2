// Current named world state; no unmodeled byte workspace.
import type { GameGlobals, PartyState, WorldRuntime } from "./session_state.ts";
import { copyStoryDictionary, type StoryScope } from "./story/progress.ts";
import type { WorldRecords } from "../data/world_records.ts";

export interface NamedWorldState {
  format: "uw2-world-5";
  campaign: "uw2" | "gaiden";
  globals: GameGlobals;
  party: PartyState;
  tables: WorldRecords;
  runtime: WorldRuntime;
}

// 数字字段可以是 null（表示“没有”），和数字视为同一类
const kind = (v: unknown): string => (v === null ? "number" : typeof v);
const badNumber = (v: unknown): boolean => typeof v === "number" && !Number.isFinite(v);

/** 在独立副本上验证形状，再原位复制，保留模型、数组与适配层引用。 */
export function copyNamedFields(target: unknown, source: unknown, path = "state"): void {
  const storyPath = /\.story\.(hero|common)\.(values|flags)$/.exec(path);
  if (storyPath) {copyStoryDictionary(target as Record<string,unknown>,source,storyPath[1] as StoryScope,storyPath[2] as "values"|"flags");return;}
  if (Array.isArray(target)) {
    if (!Array.isArray(source) || source.length !== target.length) throw new Error("存档数组长度异常：" + path);
    for (let i = 0; i < target.length; i++) {
      const value = target[i];
      if (value !== null && typeof value === "object") copyNamedFields(value, source[i], path + "[" + i + "]");
      else {
        if (kind(source[i]) !== kind(value) || badNumber(source[i])) throw new Error("存档字段类型异常：" + path);
        target[i] = source[i];
      }
    }
    return;
  }
  if (target === null || typeof target !== "object" || source === null || typeof source !== "object") throw new Error("存档对象缺失：" + path);
  const dst = target as Record<string, unknown>, src = source as Record<string, unknown>;
  if (Object.keys(src).length !== Object.keys(dst).length || Object.keys(src).some(key => !Object.hasOwn(dst, key))) throw new Error("存档包含未知字段：" + path);
  for (const key of Object.keys(dst)) {
    const value = dst[key], next = src[key];
    if (value !== null && typeof value === "object") copyNamedFields(value, next, path + "." + key);
    else {
      if (kind(next) !== kind(value) || badNumber(next)) throw new Error("存档字段类型异常：" + path + "." + key);
      dst[key] = next;
    }
  }
}
