import readWorldSeed from "./world_seed.cjs";
// Losslessness, independent RNG, world/save field views. Run with node from any directory.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";

const root = fileURLToPath(new URL("../../", import.meta.url));
const assets = resolve(root, "web/assets");
const json = path => JSON.parse(readFileSync(resolve(assets, path), "utf8"));
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const js = buildSync({ stdin: { contents: [
  'export { GameState } from "./web/src/model/state.ts";',
  'export { Monthly } from "./web/src/game/monthly.ts";',
  'export { SeaScene } from "./web/src/scenes/sea.ts";',
  'export * from "./web/src/data/fleet_tables.ts";',
  'export { FLEET_NAME_POOLS } from "./web/src/data/fleet_names.ts";',
  'export { createNamedSaveSlot, createEmptyBundle } from "./web/src/save/format.ts";',
].join("\n"), resolveDir: root }, bundle: true, platform: "node", format: "esm", write: false }).outputFiles[0].contents;
const M = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));
assert.equal(existsSync(resolve(assets, "data/fleet.json")), false);
assert.equal(M.FLEET_NAME_POOLS.length, 6);
for (const [i, pool] of M.FLEET_NAME_POOLS.entries()) {
  assert.equal(pool.countryId, i);
  assert.equal(pool.given.length, 16);
  assert.equal(pool.family.length, 16);
}
const wind = M.WIND_EFFICIENCY;
assert.equal(wind.length, 8);
assert.ok(wind.every(row => row.length === 8));
for (let heading = 0; heading < 8; heading++) {
  for (let level = 0; level < 8; level++) assert.equal(M.sailingWindFactor(heading, level), wind[heading][level]);
}
assert.equal(M.sailingWindFactor(8, 99), wind[0][7]);
assert.deepEqual(M.HEADING_STEPS.map(s => s.x), [0, 1, 1, 1, 0, -1, -1, -1]);
assert.deepEqual(M.HEADING_STEPS.map(s => s.y), [-1, -1, 0, 1, 1, 1, 0, -1]);

// Verify the actual semantic values against the previous rules, including choice order.
assert.deepEqual(M.DIPLOMACY_OUTCOMES.flat(2), [0,3,0,1,3,5,0,3,1,1,3,5,6,4,9,1,3,10,6,7,9,0,3,10,6,4,2,6,3,1,6,7,8,6,7,8,120,5,137,7,153,8,120,7,137,7,153,9,88,5,137,8,155,9,92,5,137,5,137,8,67,4,51,4,153,3,88,1,137,5,153,9,136,12,154,8,154,9,187,10,220,11,204,12]);
assert.deepEqual(M.FLEET_MISSIONS_BY_POLICY.map(([first, second, third]) => first * 256 + second * 16 + third), [408,408,664,358,342,342,342,1686,1606]);
for (const [group, base, expected] of [
  [M.ReinforcementGroup.First, 40, [1400,1929,2201,1912,1929,2457,1368,2185,2459,1372,1417,2185,1091,1075,921,344,1417,2457,3208,2202,2458]],
  [M.ReinforcementGroup.Second, 48, [2747,3036,3276,2747,3036,3276,2731,3004,3276,21,290,546,2781,3532,3276,17,290,546,2747,3020,3276]],
  [M.ReinforcementGroup.Third, 40, [2201,2474,2730,2201,2474,2730,2201,2491,3003,2201,2474,2730,2099,2105,2474,2201,2474,2730,3272,2218,2730]],
]) {
  assert.deepEqual(M.REINFORCEMENT_RULES[group].shipsByCountryAndPower.flat().map(([a,b,c]) => a-base + 16*(b-base) + 256*(c-base)), expected);
}
assert.deepEqual(M.RIVAL_SHIP_UPGRADES.map(row => row.reduce((sum, id, i) => sum + (id-49)*16**i, 0)), [5,188,21,2]);

const st = new M.GameState(), c = {};
const draws = [], monthly = new M.Monthly({ c, m: st.model, rnd(n) {
  draws.push(n);
  if (draws.length > 20) throw new Error("unexpected duplicate-name reroll");
  return draws.length === 1 ? 3 : draws.length === 2 ? 12 : 0;
} });
monthly.newPerson(70, 4, 2);
assert.deepEqual(draws.slice(0, 3), [16, 16, 16]);
const person = st.model.person(70);
assert.equal((person.givenName), M.FLEET_NAME_POOLS[4].given[3]);
assert.equal((person.familyName), M.FLEET_NAME_POOLS[4].family[12]);
const scene = {};
for (let dir = 0; dir < 8; dir++) assert.deepEqual(M.SeaScene.prototype.movementStep.call(scene, dir), M.HEADING_STEPS[dir]);
assert.equal(M.SeaScene.prototype.movementStep.call(scene, 255), null);

// Captured from the three previous uw2-state-1 files before migrating the actual JSON assets.
const seedFixtures = [
  ["data/world.json", "约翰", "法雷尔"],
  ["gaiden/data/world_miranda.json", "米兰达", "贝尔蒂"],
  ["gaiden/data/world_salvador.json", "米兰达", "贝尔蒂"],
];
// Expected full worlds: the only differences from the reviewed baseline are retired window parameters and empty journal/padding.
const canonical = x => Array.isArray(x) ? x.map(canonical)
  : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map(k => [k, canonical(x[k])])) : x;
const seedHashes = {
  "data/world.json": "32b8c52d73284c0c881c3b718df8e80d1edb6bb62c4e6142915af7e7b75c745a",
  "gaiden/data/world_miranda.json": "6ce16406255ee4c1ea20574a639f8253d8939e42b9e00e81004e39829c617bad",
  "gaiden/data/world_salvador.json": "e216c63bec7203dd9332ed5c6368f10156780e523c42af87689473f5b8673ef4",
};
for (const [path, givenName, familyName] of seedFixtures) {
  const doc = readWorldSeed(path), state = M.GameState.fromCurrentState(doc);
  // Compare the exact prior object shape, not a new hash: only the
  // register and name-index storage locations changed.
  const previousShape = structuredClone(doc);
  // Reconstruct only the frozen source-audit shape for the previously reviewed hashes.
  previousShape.format="uw2-world-3";
  previousShape.scriptWorkspace=[{offset:1,values:[5]},{offset:8648,values:Array(9).fill(255)}];
  if(doc.campaign==="gaiden")for(let offset=33184;offset<=33202;offset+=2)previousShape.scriptWorkspace.push({offset,values:[20]});
  const story = previousShape.runtime.story;
  for (const r of Object.values(story)) {
    assert.ok(Object.keys(r.flags).length === 0);
    assert.ok(Object.keys(r.values).length === 0);
  }
  delete previousShape.runtime.story;
  const indices = previousShape.runtime.gaiden.personNameIndices;
  if (doc.campaign === "gaiden") {
    assert.equal(indices.length, 240);
    previousShape.scriptWorkspace.push({ offset: 33212, values: indices });
  } else assert.ok(indices.every(v => v === 0));
  delete previousShape.runtime.gaiden.personNameIndices;
  assert.equal(hash(JSON.stringify(canonical(previousShape))), seedHashes[path], path + " expanded world unchanged except named story storage");
  assert.equal(doc.format, "uw2-world-5");
  assert.ok(!("scriptWorkspace" in doc));
  assert.equal(doc.tables.crewSlots.length, 40);
  assert.equal(state.records.persons[0].givenName, givenName);
  assert.equal(state.records.persons[0].familyName, familyName);
  assert.deepEqual(state.captureNamedState(), doc);
  const direct = M.GameState.fromCurrentState(doc);
  assert.deepEqual(direct.captureNamedState(), doc, path + " direct current-world initialization");
  const journal = doc.runtime.journal;
  assert.equal(journal.length, 48);
  assert.ok(journal.every(s => s.dateWord === 65535 && s.type === 65535 && [s.arg4, s.arg6, s.arg8, s.arg10].every(v => v === 65535)));
  assert.ok(!("listSelections" in doc.runtime));
}

console.log("Fleet names, wind efficiency, movement directions, three modern world seeds: OK.");
