// 新游戏资源只含实际初值，不重复保存运行时空数组或旧存档结构。
import type { NamedWorldState } from "./named_state.ts";
import { createWorldRuntime, type WorldRuntime } from "./session_state.ts";

export type InitialWorldSeed = Omit<NamedWorldState, "format" | "campaign" | "runtime"> & {
  format: "uw2-world-seed-v2";
  campaign: "uw2";
  seaEncounters: WorldRuntime["seaEncounters"];
};

export function expandInitialWorld(seed: InitialWorldSeed): NamedWorldState {
  if (seed.format !== "uw2-world-seed-v2" || seed.campaign !== "uw2") throw new Error("本篇初始世界格式错误");
  const { format: _format, seaEncounters, ...state } = structuredClone(seed);
  const runtime = createWorldRuntime();
  runtime.seaEncounters = seaEncounters;
  // 新游戏没有航海日志；不再从旧程序缓冲区复制未初始化的内容。
  for (const entry of runtime.journal) {
    entry.dateWord = entry.type = entry.arg4 = entry.arg6 = entry.arg8 = entry.arg10 = 65535;
  }
  return { ...state, format: "uw2-world-5", runtime };
}
