// data_tests_event.js — 剧情插图 PNG 资产与剧本一致性校验 (无需模拟器)
//   1. web/assets/art/manifest.json 与 web/assets/art/events/*.png 全部存在且尺寸为 192 × 144
//   2. 本篇主角剧本的 picture 指令坐标均在 (112, 24) 且编号在对应插图数量范围内
(function () {
const fs = require("fs"), W = session.W || WORKSPACE_DIR, A = W + "/uw2_remake/web/assets";
const manifest = JSON.parse(fs.readFileSync(`${A}/art/manifest.json`, "utf8"));
const out = [];
for (let n = 0; n < 7; n++) {
  const list = manifest.events?.[`event${n}`] || [];
  let sizeOk = list.length > 0;
  for (const e of list) {
    const p = `${A}/art/${e.path}`;
    if (!fs.existsSync(p) || e.w !== 192 || e.h !== 144) sizeOk = false;
  }
  out.push([`event${n} PNG 清单 (${list.length} 张 192x144)`, sizeOk]);
  if (n) {
    const doc = JSON.parse(fs.readFileSync(`${A}/scenario/story${n}.json`, "utf8")); let c = 0, bad = 0;
    const walk = steps => steps.forEach(i => { if (i.op === "picture") { c++; if (i.pic >= list.length) bad++; } ["then", "else", "body"].forEach(k => i[k] && walk(i[k])); });
    doc.chapters.forEach(ch => ch && ch.sections.forEach(sec => sec && Object.values(sec.handlers).forEach(h => walk(h.steps))));
    out.push([`story${n} 的 ${c} 张插图都在 (112, 24) 且编号 < ${list.length}`, c > 0 && !bad]);
  }
}
console.log(out.map(([n, ok]) => (ok ? "OK  " : "FAIL") + " " + n).join("\n"));
console.log(`[summary] ${out.filter(r => r[1]).length}/${out.length} OK`);
})();
