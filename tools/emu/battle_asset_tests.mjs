import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { buildSync } from "esbuild";

const blob = buildSync({ stdin: { resolveDir: process.cwd(), contents:
  'export { TextCodec } from "./web/src/data/state_data.ts";' +
  'export { battleCoastByMask, CANNON_GUNNERY, createBattleMemory } from "./web/src/data/battle_data.ts";',
}, format: "esm", platform: "node", bundle: true, write: false }).outputFiles[0].text;
const m = await import("data:text/javascript;base64," + Buffer.from(blob).toString("base64"));
const load = rel => JSON.parse(readFileSync(new URL("../../web/assets/" + rel, import.meta.url), "utf8"));
const battle = load("data/battle.json");
assert.equal(battle.seed.panelText["9cc8"], "風向");
const memory = m.createBattleMemory({ codec: new m.TextCodec(load("font/charmap.json")) }, battle);
// Both complete ranges from the original retail executable, including zero bytes, overlaps and pointer records.
for (const [start, end, sha] of [
  [0x9bfe, 0x9d30, "16bf67b09e25e387787cb4d26f7f2f65ad6efde22057ee38b7e21d4cb57b05b8"],
  [0x8cd6, 0x8e14, "e22bcfac3907f528be66d53278459aeb7796185b0a380f8a635fc0cde13e27e2"],
]) assert.equal(createHash("sha256").update(memory.subarray(start, end)).digest("hex"), sha);
assert.deepEqual(m.CANNON_GUNNERY.map(x => x.range), [0, 3, 2, 2, 5, 5, 2, 5]);
assert.deepEqual(m.CANNON_GUNNERY.map(x => x.hitScale), [0, 20, 14, 10, 10, 4, 4, 20]);
const coast = [...m.battleCoastByMask(battle.coastTiles)].sort(([a], [b]) => a - b);
assert.equal(createHash("sha256").update(Buffer.from(coast.flat())).digest("hex"),
  "4f65ea2434fdc7197a060c637fba46b1273e5971e8895847a4fa90757e23cda6");
console.log("OK   624 original battle DS bytes, eight cannon types, and all 36 coast rules");

