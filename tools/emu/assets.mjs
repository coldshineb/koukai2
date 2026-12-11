// 测试里读取 web/assets 下的 JSON（剧本也是普通 JSON，按原样读取）
import fs from "node:fs";
export function readAssetJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}
/** 遍历剧本里的全部指令（含 then / else / body 里的子指令） */
export function* storySteps(doc) {
  function* walk(steps) {
    for (const s of steps) {
      yield s;
      for (const k of ["then", "else", "body"]) if (s[k]) yield* walk(s[k]);
    }
  }
  for (const ch of doc.chapters) for (const sec of ch?.sections ?? []) for (const h of Object.values(sec?.handlers ?? {})) yield* walk(h.steps);
}
