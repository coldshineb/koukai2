// Original MAIN.EXE tables, compared after the real game codec has encoded each C string.
// No DOS installation required. Digests cover table keys, index/order, empty entries and bytes.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { buildSync } from "esbuild";

const entry = ["data/state_data", "data/name_items", "model/port_input", "platform/asset_text", "scenes/buildings", "text/text_util", "ui/strings"]
  .map(p => `export * from "./web/src/${p}.ts";`).join("\n");
const bundle = buildSync({ stdin: { contents: entry, resolveDir: process.cwd() }, write: false, bundle: true, format: "esm", platform: "node" });
const U = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
const json = p => JSON.parse(readFileSync("web/assets/" + p + ".json", "utf8"));
const ctx = { codec: new U.TextCodec(json("font/charmap")), names: json("data/names") };
const port = json("data/port"), buildingRules = json("data/buildings2");
const buildings = { jobs: buildingRules.office.jobs, fmt: { ...buildingRules.palace.audience, ld: "%ld", ld2: "%ld", ld3: "%ld" } };
const names = group => U.nameItems(ctx, group);
function restore(obj, additions) {
  for (const k of Object.keys(additions)) assert.ok(!(k in obj), "duplicate JSON table: " + k);
  Object.assign(obj, additions);
}
assert.ok(!("gamble" in port) && !("shipyard" in port), "retired DOS screen text should not be shipped");
// MAIN.EXE DS:a59e 的 12 个按钮记录（方向键 ×2 组 + 4 个指令按钮）；运行时只保留指令按钮 PORT_COMMANDS，方向键区域只在这里核对原版数据
const DIRS = [[528, 304, 576, 344, 0x38, 0x1e], [552, 336, 600, 376, 0x36, 0x1c], [528, 368, 576, 408, 0x32, 0x1f], [504, 336, 552, 376, 0x34, 0x1d]];
const buttons = [
  ...DIRS.map(([l, t, r, b, numKey]) => [l, t, r, b, numKey]),
  ...DIRS.map(([l, t, r, b, , arrowKey]) => [l, t, r, b, arrowKey]),
  ...U.PORT_COMMANDS.map(({ left, top, right, bottom, key }) => [left, top, right, bottom, key]),
];
const winColor = "{1B}C0{1B}B7";
restore(port, { nations: names("countries"), goods: names("goods"), buttons, wharf: { winColor } });
restore(port.tavern, { liquors: names("liquors"), titles: names("titles"), ottomanTitles: names("ottomanTitles"), stats: names("stats"), crewRoles: U.crewRoleItems(ctx) });
const dockFull = "{1B}C0所屬艦隊以外的船隻，最多三{#92B1}艘．";
assert.equal(U.UI_STR.shipyardDockFull, U.decodeCleanCstr(ctx.codec, U.assetCstr(ctx, dockFull)));
restore(port.build, { cannons: names("cannons"), materials: U.hullMaterialItems(ctx), figureheads: U.figureheadItems(ctx), fmt: { dockFull } });
restore(port.bargirl, { discCats: names("discoveryCategories"), itemTypes: U.itemCategoryItems(ctx) });
restore(port.market, { cats: names("goodsCategories") });
assert.ok(!("catEnd" in port.market) && !("typeMsg" in port.build));
const types = port.build.availableShipTypeIds;
assert.equal(types.length, 11);
assert.ok(types.every(row => row.length <= 8 && row.every(t => Number.isInteger(t) && t >= 0 && t < 25)));
const shipRegionRows = types.map(ids => [...ids, ...Array(8 - ids.length).fill(255)]);
const { navigation, gunnery } = buildingRules.house.skillStats;
restore(buildings, { nations: names("countries"), stats: [...names("stats"), "d"] });

function fingerprint(value, numbers = false) {
  const leaves = [];
  function visit(x, path) {
    if (Array.isArray(x)) x.forEach((v, i) => visit(v, path + "." + i));
    else if (x && typeof x === "object") for (const key of Object.keys(x).sort()) visit(x[key], path + "." + key);
    else if (typeof x === "string") {
      const b = U.assetCstr(ctx, x);
      assert.equal(b.at(-1), 0, "not a C string: " + path);
      leaves.push([path, Buffer.from(b.subarray(0, -1)).toString("hex")]);
    } else if (numbers) leaves.push([path, x]);
  }
  visit(value, "");
  return [leaves.length, createHash("sha256").update(JSON.stringify(leaves)).digest("hex")];
}
assert.deepEqual(fingerprint(port), [206, "7acf486acdc805b06172ee6146d276276d19024b68e9df50698835e703675875"]);
assert.deepEqual(fingerprint(buildings), [25, "384d557f3536cc40cfd41294954891decd08c5fa887497451453d450c5a2be79"]);
assert.deepEqual(fingerprint(buttons, true), [60, "fd92215de0a97acf23b68865d87b670c0fcc2374c5131b54b7a95b8446ab3a52"]);
assert.deepEqual(fingerprint({ levels: shipRegionRows, catEnd: json("data/fleet").tab.goodsCat, house: [navigation, navigation, gunnery], regionDiv: buildingRules.palace.regionIncomeDivisor }, true), [115, "ae09c7a7784523ce5890b008a99b97dc68a8027703e3caa60d3d0b18bf5f8a73"]);
console.log("Port asset parity: 231 live DOS text entries, all 12 button records, 11 ship regions and grouped building rules");
