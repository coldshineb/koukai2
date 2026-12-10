// Verify every byte against the original data (or the pre-migration Gaiden extraction),
// not merely that the decoded arrays have the right length.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { buildSync } from "esbuild";

const js = buildSync({
  stdin: { contents: `
    export * from "./web/src/data/bin_json.ts";
    export { loadGaidenAssets } from "./web/src/model/campaign.ts";
    export { loadPortAssets, PortScene } from "./web/src/scenes/port.ts";
    export { TextCodec } from "./web/src/data/state_data.ts";`, resolveDir: process.cwd(), loader: "ts" },
  platform: "node", format: "esm", bundle: true, write: false,
}).outputFiles[0].text;
const M = await import("data:text/javascript;base64," + Buffer.from(js + "\n//# sourceURL=geography-regression-bundle.mjs").toString("base64"));
const json = path => JSON.parse(readFileSync("web/assets/" + path + ".json", "utf8"));
const hash = a => createHash("sha256").update(a).digest("hex");
const base = {
  za: M.decodeZaDatJson(json("data/za_dat")),
  map: M.decodePortMapJson(json("data/portmap")),
};
const nodes = json("data/mapnodes"), zw = json("gaiden/data/za_dat"), pm = json("gaiden/data/portmap");
assert.deepEqual(nodes.nodes[0].links, [1, null, 184, null]);
assert.deepEqual(nodes.nodes[0].costs, [132,59,28,255]);
assert.equal(hash(M.decodeMapNodesJson(nodes)), "14ee6be3305c73300a4570c7a37c406b45fab1df38e12ff2260d3aadb3c08a01");
assert.equal(hash(M.decodeWindCurJson(json("data/windcur"))), "2a005353a2a09b13bd8b09e208b99abb5cd26d95aa429a50aab9803fb5caf337");
const expected = {
  za: "d446bf59b0b0d3fd7e9630bcf24be149f0dbd01d1055ecffeddc8c005db4e0c1",
  map: "4bc89ac5bdade74ba9ef9602621a7ce1e4c1dacdb189b90f39321f3b3cac2bb4",
};
assert.equal(hash(M.applyPortMapOverlay(base.map, pm)), expected.map);
assert.equal(hash(M.applyZaOverlay(base.za, zw)), expected.za);
assert.equal(Object.values(pm.ports).flat().length, 662);
assert.deepEqual(Object.keys(zw.ports), ["4", "8", "100"]);
assert.equal(hash(base.za), "6760ebc1cdb7356b3f6a66c67fed1a3e29eb3e357a9958ff698b4598774ad92a");
assert.equal(hash(base.map), "4b0958c3c2b1c2aed0d7e4b83af90a35fb918d09283ee2c5efe46f33ee83cae1");
console.log("OK map data: 622 routing nodes, 1,350 wind/current cells, both campaigns' maps and entrances match the original bytes");

const schema = json("data/schema"), codec = new M.TextCodec(json("font/charmap"));
const origFetch = globalThis.fetch;
try {
  for (const reuseMain of [false, true]) {
    const req = [];
    globalThis.fetch = async url => {
      const path = String(url).replace(/^\w+\//, "");
      req.push(path);
      return { ok: true, json: async () => json(path.replace(/\.json$/, "")) };
    };
    const ctx = { ASSETS: reuseMain ? "reused" : "direct", schema, codec,
      ...(reuseMain && { _uw2PortOverrides: base }) };
    const gd = await M.loadGaidenAssets(ctx);
    assert.equal(hash(gd.map), expected.map);
    assert.equal(hash(gd.za), expected.za);
    for (const name of ["portmap", "za_dat"]) assert.equal(req.includes("data/" + name + ".json"), !reuseMain);
    assert.equal(await M.loadGaidenAssets(ctx), gd);
  }
} finally { globalThis.fetch = origFetch; }
console.log("OK Gaiden asset loading: direct launch and reuse of the main decoded buffers");
const [x, y, val] = pm.ports["4"][0];
const py = process.platform === "win32" ? "python" : "python3";
const cell = (...args) => Number(execFileSync(py, ["tools/export_map_grid.py", ...args], { encoding:"utf8" }).trim());
assert.equal(cell("port","--port","4","--gaiden","--at",String(x),String(y)), val);
assert.equal(cell("port","--port","4","--at",String(x),String(y)), base.map[4*96*96+y*96+x]);
const world = M.decodeWorldMapJson(json("data/worldmap"));
for (const [sx, sy] of [[0,0],[35,107],[1079,539]]) {
  const sector = Math.floor(sx / 360) * 1350 + Math.floor(sy / 12)*30 + Math.floor((sx % 360) / 12);
  assert.equal(cell("world","--at",String(sx),String(sy)), world[sector*144 + (sy%12)*12 + sx%12]);
}
console.log("OK shipped tile grid export/coordinate query, main and Gaiden, both world edges");

assert.equal(hash(world), "a736d0c16aabbf115e2b354f589b2e1d4031d90956f2dfe6dc13ee6254028d2f");
const encounters = json("data/monster");
assert.equal(encounters.encounters[0].event, "clearFleetCargo");
assert.ok(encounters.encounters.slice(30).every(e => e === null));
assert.equal(hash(M.decodeMonsterJson(encounters)), "d147596aeb092e473cc1f36ad9a7192f365a7b639783db2efc62c5c28bea1b98");
const chip = M.decodePortChipJson(json("data/portchip"));
assert.equal(hash(Uint8Array.from([...chip.tilesets.flat(), ...chip.chipNo])), "340ada06cd8508dc0b81cd60e763d532d33aa467199feff3b61b980bdea1e7c1");
console.log("OK all world tile codes, port tileset IDs/limits, and sea encounters match original bytes");

globalThis.fetch = async url => {
  const path = String(url).replace(/^geography\//, "").replace(/\.json$/, "");
  return { ok: true, json: async () => json(path) };
};
let portAssets;
try {
  portAssets = await M.loadPortAssets({ ASSETS: "geography" });
} finally {
  globalThis.fetch = origFetch;
}
assert.deepEqual(portAssets.tilesets, chip.tilesets);
assert.equal(hash(portAssets.worldmap), hash(world));
assert.equal(hash(portAssets.monster), hash(M.decodeMonsterJson(encounters)));

function enterPort(port, isGaiden = false) {
  const scene = { port, P: portAssets, m: { isGaiden }, door: new Uint8Array(24),
    bd78: new Uint8Array(4), tileCache: new Map() };
  M.PortScene.prototype.loadZa.call(scene);
  M.PortScene.prototype.loadPort.call(scene);
  return scene;
}

// Hash the layout as consumed by the game, from the pre-migration pack.
// This covers every collision, terrain, and base tile, entrance, UV and placement.
const layoutHash = createHash("sha256");
const add = value => layoutHash.update(JSON.stringify(value));
add(portAssets.portLayouts.styles.map(s => [s.atlasWidth, s.atlasHeight, s.spriteUvRects]));
for (let port = 0; port < 101; port++) {
  const scene = enterPort(port);
  const { style, tilePx, buildings, ships, props } = scene.portLayout;
  for (const layer of [scene.layoutBaseMap, scene.solidMap, scene.groundMap, scene.door]) layoutHash.update(layer);
  add([style, tilePx,
    buildings.map(b => [b.kStr, b.x, b.y, b.w, b.h, b.uvRect]),
    ships.map(s => [s.spriteIdx, s.x, s.y, s.size]),
    props.map(p => [p.propIdx, p.x, p.y, p.size, p.ground, p.uvRect])]);
}
assert.equal(layoutHash.digest("hex"), "8288617cfef894c3638dfce46dd98fc885368118398248a9e0f30035fb80e045");
for (const [port, x, y, doorX, doorY] of [[4, 45, 86, 49, 90], [8, 65, 37, 69, 41]]) {
  const alt = enterPort(port, true);
  const main = enterPort(port);
  assert.deepEqual([...alt.door.slice(14, 16)], [doorX, doorY]);
  assert.equal(alt.portLayout.buildings.length, main.portLayout.buildings.length + 1);
  assert.ok(alt.portLayout.buildings.some(b => b.x === x && b.y === y));
  assert.notDeepEqual(alt.solidMap, main.solidMap);
}
console.log("OK all 101 layouts and both Gaiden building overlays through the port scene");
