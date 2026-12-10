// Losslessness, independent RNG, world/save field views. Run with node from any directory.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { buildSync } from "esbuild";
import { inspectWorldBytes } from "../inspect_world.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const assets = resolve(root, "web/assets");
const json = path => JSON.parse(readFileSync(resolve(assets, path), "utf8"));
const exeRoot = resolve(root, "tools/work/sea2");
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const js = buildSync({ stdin: { contents: [
  'export { TextCodec, encodeState, worldSeedToLegacy } from "./web/src/data/state_data.ts";',
  'export { encodeGaidenExtBuffer } from "./web/src/model/campaign.ts";',
  'export { GameState } from "./web/src/model/state.ts";',
  'export { Monthly } from "./web/src/game/monthly.ts";',
  'export { SeaScene } from "./web/src/scenes/sea.ts";',
  'export { encodeFleetNamePools, encodeFleetLowTables, encodeFleetWindSpeedRegion } from "./web/src/data/fleet_tables.ts";',
  'export { stateBytesToV2 } from "./web/src/save/format.ts";',
].join("\n"), resolveDir: root }, bundle: true, platform: "node", format: "esm", write: false }).outputFiles[0].contents;
const M = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));
const codec = new M.TextCodec(json("font/charmap.json"));
const schema = json("data/schema.json"), fleet = json("data/fleet.json");
const names = Buffer.from(M.encodeFleetNamePools(fleet.names, codec));
const catalog = json("data/names.json");
const ds = Buffer.from(M.encodeFleetLowTables(fleet.dsLow, fleet.tab.goodsCat, catalog, codec));
assert.deepEqual(Buffer.from(M.encodeFleetWindSpeedRegion(fleet.dsLow)), ds.subarray(0x06d8, 0x0758));
// Goldens are from the original DOS files, not from an encoder built from this JSON.
assert.equal(names.length, 2496);
assert.equal(ds.length, 3236);
assert.equal(hash(names), "13aac22505cdbd021d5a92392e74352fbb2c2109eca83421444b221e89787b30");
assert.equal(hash(ds), "20eaa16a7e65eb2c0893179b9afeee1f8bf27d7eb4caec9e0df8a1e572da8f33");
if (existsSync(resolve(exeRoot, "NAME.TBL")))
  assert.deepEqual(names, readFileSync(resolve(exeRoot, "NAME.TBL")));
if (existsSync(resolve(exeRoot, "MAIN.EXE"))) {
  const exe = readFileSync(resolve(exeRoot, "MAIN.EXE")), base = exe.readUInt16LE(8) * 16 + 0x38150;
  assert.deepEqual(ds, exe.subarray(base, base + 0x0ca4));
}
assert.throws(() => M.encodeFleetNamePools(fleet.names.slice(1), codec));
const badName = structuredClone(fleet.names); badName[2].given[1] = "12345678901234";
assert.throws(() => M.encodeFleetNamePools(badName, codec));
assert.throws(() => M.encodeFleetLowTables({ ...fleet.dsLow, stepX: [] }, fleet.tab.goodsCat, catalog, codec));
assert.throws(() => M.encodeFleetLowTables({ ...fleet.dsLow, rawSegments: [{ ds: 0, hex: "zz" }] }, fleet.tab.goodsCat, catalog, codec));
assert.throws(() => M.encodeFleetLowTables(fleet.dsLow, fleet.tab.goodsCat, { ...catalog, goods: [] }, codec));

// No random draw is introduced by decoding names. Force different given/family rows and
// compare all 26 bytes, not just the displayed names. Empty state avoids accidental duplicates.
const st = new M.GameState(null, schema), c = { portAssets: { fleet }, codec };
const draws = [], monthly = new M.Monthly({ c, m: st.model, rnd(n) {
  draws.push(n);
  if (draws.length > 20) throw new Error("unexpected duplicate-name reroll");
  return draws.length === 1 ? 3 : draws.length === 2 ? 12 : 0;
} });
monthly.newPerson(70, 4, 2);
assert.deepEqual(draws.slice(0, 3), [16, 16, 16]); // given, family, age
const field = (i, fam) => names.subarray((4 * 16 + i) * 26 + 13 * fam, (4 * 16 + i) * 26 + 13 * (fam + 1));
const person = st.model.person(70);
assert.deepEqual(Buffer.from(st.b.subarray(person.addr - schema.stateBase, person.addr - schema.stateBase + 26)),
  Buffer.concat([field(3, 0), field(12, 1)]));
const scene = { c: { names: catalog, codec }, P: { fleet }, m: st.model };
for (const addr of [0, 0x06d7, 0x06d8, 0x0717, 0x0718 + 0xff, 0x0720 + 0xff, 0x0ca3])
  assert.equal(M.SeaScene.prototype.readDsLow.call(scene, addr), ds[addr]);
st.set8(0x12ae, 0xa1);
assert.equal(M.SeaScene.prototype.readDsLow.call(scene, 0x12ae), 0xa1);

function reconstructJournal(journal) {
  const b = Buffer.alloc(16 * 48);
  for (const slot of journal.slots) {
    const off = 16 * slot.index;
    [slot.dateWord, slot.type, ...slot.args].forEach((word, j) => b.writeUInt16LE(word, off + 2 * j));
    Buffer.from(slot.reservedHex, "hex").copy(b, off + 12);
  }
  return b;
}

// Captured from the three previous uw2-state-1 files before migrating the actual JSON assets.
const seedFixtures = [
  ["data/world.json", "b94595af9ed340f7d6a46bb4abdb3e82a9a2607806801875a5fd9aebf186ac7d"],
  ["gaiden/data/world_miranda.json", "a41d76e48205de130cc8cd4d4784ba6adcf8fb8b8524bbcc74ad6b9fc223857f", "a4068cc40f9802a2cd34d3acfa2337e7cb895c292d2523570a5d73081a37b753"],
  ["gaiden/data/world_salvador.json", "8a879cdc81f97b6fcbeba0f186e203949ef914ba80ea3db50a7adcd47ef2839b", "0750af912e81df101b5556696c3d177ecada430bbd2017dbbfb902067e5213fa"],
];
const gapHashes = {
  "0ca4": "13a20a1529c901e272fd05c3cecb2cb7ecaba5b07e9ae005554865e73c2f2f70",
  "12ae": "af5570f5a1810b7af78caf4bc70a660f0df51e42baf91d4de5b2328de0e83dfc",
  "2e64": "fe201f272033302dcbd159f4a69e796cd947a58e1919909abfe4064313a02c7c",
};
for (const [path, stateHash, extHash] of seedFixtures) {
  const doc = json(path), bytes = M.encodeState(doc, schema, codec);
  assert.equal(doc.format, "uw2-state-2");
  assert.equal(doc.tables.crewSlots.length, 40);
  assert.equal(doc.gaps.navigationAndStory.portNpcs.length, 8);
  assert.equal(doc.gaps.navigationAndStory.exploredMapRows.length, 45);
  assert.equal(doc.journalSlots.length, 48);
  assert.equal(bytes.length, 32884);
  assert.equal(hash(bytes), stateHash);
  if (extHash) assert.equal(hash(M.encodeGaidenExtBuffer(doc, codec)), extHash);
  const seed = M.worldSeedToLegacy(doc, schema, codec);
  assert.deepEqual(bytes, M.encodeState(seed, schema, codec));
  assert.equal(hash(Buffer.from(seed.tail, "hex")), "ef91c77debb928c6a4bd9e273e3c47a7dadeea69d95af1c90d070ff59f111cee");
  for (const [key, value] of Object.entries(seed.gaps)) assert.equal(hash(Buffer.from(value, "hex")), gapHashes[key]);
  const view = inspectWorldBytes(bytes, schema, { seed: true, sourceGaps: seed.gaps });
  assert.equal(view.journal.slots.length, 48);
  assert.equal(view.journal.endSlot, null);
  assert.ok(view.journal.slots.every(s => s.status === "seed" && !s.date));
  assert.deepEqual(reconstructJournal(view.journal), Buffer.from(seed.tail, "hex"));
  assert.deepEqual(Object.keys(view.gaps).sort(), Object.keys(seed.gaps).sort());
  // Show that every displayed gap is reversible. Check both effective memory and original embedded gaps
  // (Gaiden's saved hero id can differ from the raw seed placeholder).
  for (const [key, rows] of Object.entries(view.gaps)) {
    const start = parseInt(key, 16), original = Buffer.from(seed.gaps[key], "hex");
    const memory = Buffer.alloc(original.length), embedded = Buffer.alloc(original.length);
    rows.forEach((r, i) => {
      const off = parseInt(r.ds, 16) - start;
      const size = (rows[i + 1] ? parseInt(rows[i + 1].ds, 16) - start : original.length) - off;
      if (r.exploredColumns) {
        for (const [from, to] of r.exploredColumns) for (let col = from; col <= to; col++)
          memory[off + (col >> 3)] |= 0x80 >> (col & 7);
        memory[off + 11] |= r.unusedLowBits;
      } else if (r.rawHex != null) Buffer.from(r.rawHex, "hex").copy(memory, off);
      else memory.writeUIntLE(r.value, off, size);
      memory.copy(embedded, off, off, off + size);
      if (r.sourceGapValue !== undefined) embedded.writeUIntLE(r.sourceGapValue, off, size);
    });
    assert.deepEqual(memory, Buffer.from(bytes.subarray(start - schema.stateBase, start - schema.stateBase + memory.length)));
    assert.deepEqual(embedded, original);
  }
  const fields = Object.values(view.gaps).flat().filter(row => row.field);
  assert.equal(fields.filter(row => /^story\.(common|hero)\.vars\[/.test(row.field)).length, 128);
  assert.equal(fields.filter(row => row.exploredColumns).length, 45);
  assert.equal(fields.find(row => row.field === "money").value, seed.globals.money);
  assert.equal(fields.find(row => row.field === "hero").value, seed.globals.hero);
  if (seed.globals.hero !== 0) assert.equal(fields.find(row => row.field === "hero").sourceGapValue,
    Buffer.from(seed.gaps["12ae"], "hex")[7]);
  assert.equal(fields.filter(row => /^portNpcs\[/.test(row.field)).length, 24);
  assert.equal(fields.filter(row => /^seaEncounters\[/.test(row.field)).length, 30);
}

const baseline = M.encodeState(json("data/world.json"), schema, codec);
const bytes = Buffer.from(baseline), tail = schema.tail.ds - schema.stateBase;
[ (24 * 12 + 3) * 31 + 7, 4, 0xfedc, 22, 33, 44 ].forEach((v, i) => bytes.writeUInt16LE(v, tail + 2 * i));
bytes.writeUInt32LE(0x11223344, tail + 12);
bytes.writeUInt16LE(0xffff, tail + 16); bytes.writeUInt16LE(0x7abc, tail + 32);
bytes[0x10a6 - schema.stateBase] = 17;
bytes.fill(0, 0x0de8 - schema.stateBase, 0x0de8 - schema.stateBase + 12);
bytes[0x0de8 - schema.stateBase] = 0xc1;
bytes[0x0de8 - schema.stateBase + 11] = 0x6a; // visible last column + preserved lower six bits
bytes[0x0cd6 - schema.stateBase] = 0x81;
bytes.writeUInt16LE(0xbd, 0x0d88 - schema.stateBase);
const logs = [{ dateWord: 1, type: 2, arg4: 3, arg6: 4, arg8: 5, arg10: 6 }];
const live = inspectWorldBytes(bytes, schema, { extraTradeLogs: logs });
assert.deepEqual(live.journal.slots[0].date, { year: 1525, month: 4, day: 8 });
assert.deepEqual(live.journal.slots[0].args, [0xfedc, 22, 33, 44]);
assert.equal(live.journal.slots[0].reservedHex, "44332211");
assert.equal(live.journal.endSlot, 1);
assert.equal(live.journal.slots[1].status, "end");
assert.equal(live.journal.slots[2].status, "afterEnd");
assert.deepEqual(live.journal.olderEntries, logs);
const fields = live.gaps["0ca4"];
assert.deepEqual(fields.find(r => r.field === "exploration.rows[0]").exploredColumns, [[0, 1], [7, 7], [89, 89]]);
assert.equal(fields.find(r => r.field === "exploration.rows[0]").unusedLowBits, 0x2a);
assert.deepEqual(fields.find(r => r.field === "story.hero.flags[0..7]").enabled, [0, 7]);
assert.equal(fields.find(r => r.meaning === "work.targetPort").value, 0xbd);
assert.deepEqual(reconstructJournal(live.journal), bytes.subarray(tail, tail + 768));
// Run the public CLI with a sparse save bundle and an explicit slot, the same format as SaveStore exports.
const state = M.stateBytesToV2(bytes, schema, codec, { includeCompat: false, baseStateBytes: baseline });
state.extraTradeLogs = logs;
const cli = execFileSync(process.execPath, [resolve(root, "tools/inspect_world.mjs"), "-", "2"], { input: JSON.stringify({
  format: "uw2-save-v2", slots: [null, null, { slotIndex: 2, state }]
}), encoding: "utf8" });
assert.deepEqual(JSON.parse(cli), live);
console.log("Fleet original NAME.TBL 2496/2496, DS 3236/3236; independent names + DS fallback; three world seeds + portable journal/gaps: OK.");
