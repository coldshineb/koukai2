import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { buildSync } from "esbuild";

const blob = buildSync({ stdin: { resolveDir: process.cwd(), contents:
  'export { battleCoastByMask, CANNON_GUNNERY, HEX_NEIGHBORS } from "./web/src/data/battle_data.ts"; export { BattleState } from "./web/src/model/battle_state.ts";',
}, format: "esm", platform: "node", bundle: true, write: false }).outputFiles[0].text;
const m = await import("data:text/javascript;base64," + Buffer.from(blob).toString("base64"));
assert.equal(existsSync(new URL("../../web/assets/data/battle.json", import.meta.url)), false);
const combat = new m.BattleState();
assert.equal(combat.terrain.length, 52 * 48);
assert.equal(combat.movement.length, 52 * 48);
assert.equal(combat.ships.length, 41);
assert.equal(combat.fleets.length, 5);
assert.deepEqual(m.HEX_NEIGHBORS, [
  { dx: 0, evenColumnDy: -1, oddColumnDy: -1 },
  { dx: 1, evenColumnDy: -1, oddColumnDy: 0 },
  { dx: 1, evenColumnDy: 0, oddColumnDy: 1 },
  { dx: 0, evenColumnDy: 1, oddColumnDy: 1 },
  { dx: -1, evenColumnDy: 0, oddColumnDy: 1 },
  { dx: -1, evenColumnDy: -1, oddColumnDy: 0 },
]);
combat.ship(1).ammo = 5;
assert.equal(combat.ship(2).ammo, 0);
assert.equal(combat.routeCells.length, 11);
assert.equal(combat.routeDirections.length, 11);
assert.deepEqual(m.CANNON_GUNNERY.map(x => x.range), [0, 3, 2, 2, 5, 5, 2, 5]);
assert.deepEqual(m.CANNON_GUNNERY.map(x => x.hitScale), [0, 20, 14, 10, 10, 4, 4, 20]);
const coast = [...m.battleCoastByMask()].sort(([a], [b]) => a - b);
assert.equal(createHash("sha256").update(Buffer.from(coast.flat())).digest("hex"),
  "4f65ea2434fdc7197a060c637fba46b1273e5971e8895847a4fa90757e23cda6");
console.log("OK   independent battle objects, hex directions, eight cannon types, and all 36 coast rules");

