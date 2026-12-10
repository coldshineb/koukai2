// Read-only views of verified fields outside the main record tables.
// node tools/inspect_world.mjs [world.json | save.json [slotIndex | auto]]
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";

const root = fileURLToPath(new URL("../", import.meta.url));
const json = path => JSON.parse(readFileSync(path, "utf8"));
const hex = n => n.toString(16).padStart(4, "0");
const known = { u8: 1, u16: 2, u32: 4 };

export function inspectWorldBytes(bytes, schema, { seed = false, sourceGaps = {}, extraTradeLogs = [] } = {}) {
  const data = Buffer.from(bytes), base = schema.stateBase;
  if (data.length !== schema.stateEnd - base) throw new Error("Expected a full base world-state buffer");
  const readable = new Map(schema.globals.map(g => [g.ds, { name: g.name, size: known[g.type] }]));
  // These additional addresses have named readers/writers in schema_views.ts / world_helpers.ts.
  readable.set(0x0cb2, { name: "windCurrent", size: 1 });
  for (let i = 0; i < 8; i++) {
    for (const [j, field] of ["x", "y", "direction"].entries())
      readable.set(0x0cbc + 3 * i + j, { name: `portNpcs[${i}].${field}`, size: 1 });
  }
  // ScenarioEnv declares eight flag bytes followed by 64 little-endian words for each program.
  // In Gaiden these base words are the 16-bit mirrors; the extension holds its full 32-bit values.
  const jobMeaning = { 0: "offerKind[0]", 1: "offerKind[1]", 2: "offerKind[2]",
    3: "offerParam[0]", 4: "offerParam[1]", 5: "offerParam[2]", 6: "currentKind", 8: "currentParam",
    16: "targetPort", 17: "targetPerson", 18: "targetItemWord", 19: "rewardScale", 23: "randomRange", 30: "royalChapter" };
  for (const [which, flags, vars] of [["hero", 0x0cd6, 0x0cde], ["common", 0x0d60, 0x0d68]]) {
    for (let i = 0; i < 8; i++) readable.set(flags + i, {
      name: `story.${which}.flags[${8 * i}..${8 * i + 7}]`, size: 1, bitBase: i * 8,
      meaning: which === "common" && i === 2 ? "work.flags" : undefined,
    });
    for (let i = 0; i < 64; i++) readable.set(vars + 2 * i, {
      name: `story.${which}.vars[${i}]`, size: 2, meaning: i === 63 ? "event" : i === 60 ? "battleTarget" :
        which === "common" && jobMeaning[i] ? "work." + jobMeaning[i] : undefined,
    });
  }
  // 90 map columns occupy 12 bytes per row (MSB first); the remaining six bits are not map cells.
  for (let i = 0; i < 45; i++) readable.set(0x0de8 + 12 * i, {
    name: `exploration.rows[${i}]`, size: 12, mapRow: true,
  });
  readable.set(0x100e, { name: "exploration.total", size: 2 });
  readable.set(0x1010, { name: "exploration.unreported", size: 2 });
  for (let i = 0; i < 10; i++) {
    readable.set(0x1012 + 4 * i, { name: `seaEncounters[${i}].x`, size: 2 });
    readable.set(0x1014 + 4 * i, { name: `seaEncounters[${i}].y`, size: 2 });
    readable.set(0x103a + i, { name: `seaEncounters[${i}].eventId`, size: 1 });
  }
  readable.set(0x1044, { name: "seaEncounterIndex", size: 1 });
  readable.set(0x10a6, { name: "dailyCooldown", size: 1 });
  for (let i = 0; i < 20; i++) readable.set(0x2e57 + i, { name: `inventory[${i}]`, size: 1 });
  // EncodeState writes schema.globals AFTER the raw gaps. Report the effective value;
  // where a seed has a different embedded placeholder, preserve that source byte as well.
  const gaps = {};
  function gap(start, end) {
    const result = [], original = sourceGaps[hex(start)] ? Buffer.from(sourceGaps[hex(start)], "hex") : null;
    for (let addr = start; addr < end;) {
      const f = readable.get(addr), off = addr - base;
      if (f?.mapRow) {
        const ranges = [];
        for (let i = 0; i < 90; i++) if (data[off + (i >> 3)] & (0x80 >> (i & 7))) {
          if (ranges.length && ranges.at(-1)[1] === i - 1) ranges.at(-1)[1] = i;
          else ranges.push([i, i]);
        }
        result.push({ ds: hex(addr), field: f.name, exploredColumns: ranges, unusedLowBits: data[off + 11] & 63 });
        addr += f.size;
      } else if (f) {
        const value = data.readUIntLE(off, f.size), row = { ds: hex(addr), field: f.name, value };
        if (f.meaning) row.meaning = f.meaning;
        if (f.bitBase !== undefined) {
          row.enabled = Array.from({ length: 8 }, (_, i) => i).filter(i => value & (1 << i)).map(i => f.bitBase + i);
        }
        if (f.name === "bankQuotient") row.signed = data.readInt16LE(off);
        if (original) {
          const v = original.readUIntLE(addr - start, f.size);
          if (v !== value) row.sourceGapValue = v;
        }
        result.push(row); addr += f.size;
      } else {
        let next = addr + 1;
        while (next < end && !readable.has(next)) next++;
        result.push({ ds: hex(addr), rawHex: data.subarray(off, next - base).toString("hex") });
        addr = next;
      }
    }
    gaps[hex(start)] = result;
  }
  let cursor = base;
  for (const t of schema.tables) {
    if (cursor < t.ds) gap(cursor, t.ds);
    cursor = t.ds + t.stride * t.count;
  }
  if (cursor < schema.tail.ds) gap(cursor, schema.tail.ds);
  const tail = data.subarray(schema.tail.ds - base, schema.tail.ds - base + schema.tail.size);
  assert.equal(tail.length, 48 * 16);
  const slots = [];
  let endSlot = null;
  for (let i = 0; i < 48; i++) {
    const off = i * 16, dateWord = tail.readUInt16LE(off);
    if (!seed && endSlot === null && dateWord === 0xffff) endSlot = i;
    const status = seed ? "seed" : endSlot === null ? "entry" : endSlot === i ? "end" : "afterEnd";
    const slot = { index: i, status, dateWord, type: tail.readUInt16LE(off + 2),
      args: [4, 6, 8, 10].map(delta => tail.readUInt16LE(off + delta)),
      reservedHex: tail.subarray(off + 12, off + 16).toString("hex") };
    if (status === "entry") {
      const month = Math.trunc(dateWord / 31);
      slot.date = { year: 1501 + Math.trunc(month / 12), month: month % 12 + 1, day: dateWord % 31 + 1 };
    }
    slots.push(slot);
  }
  return { gaps, journal: { role: seed ? "initial memory, not player history" : "saved journal", endSlot, slots,
    ...(extraTradeLogs.length ? { olderEntries: extraTradeLogs } : {}) } };
}

async function main() {
  const [arg, slotArg] = process.argv.slice(2);
  if (arg === "--help" || arg === "-h") {
    console.log("node tools/inspect_world.mjs [world.json | save.json [zero-based slot index | auto]]");
    return;
  }
  const assets = resolve(root, "web/assets");
  const schema = json(resolve(assets, "data/schema.json"));
  const source = arg === "-" ? JSON.parse(readFileSync(0, "utf8")) : json(arg ?? resolve(assets, "data/world.json"));
  const js = buildSync({
    stdin: { contents: 'export { TextCodec, encodeState, worldSeedToLegacy } from "./web/src/data/state_data.ts"; export { v2ToStateBytes } from "./web/src/save/format.ts";', resolveDir: root },
    write: false, bundle: true, platform: "node", format: "esm",
  }).outputFiles[0].contents;
  const { TextCodec, encodeState, worldSeedToLegacy, v2ToStateBytes } = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));
  const codec = new TextCodec(json(resolve(assets, "font/charmap.json")));
  let view;
  if (source.format === "uw2-state-1" || source.format === "uw2-state-2") {
    if (slotArg !== undefined) throw new Error("World seeds do not have save slots");
    const legacy = source.format === "uw2-state-2" ? worldSeedToLegacy(source, schema, codec) : source;
    view = inspectWorldBytes(encodeState(legacy, schema, codec), schema, { seed: true, sourceGaps: legacy.gaps });
  } else {
    let slot = source;
    if (Array.isArray(source.slots)) {
      if (slotArg === "auto") slot = source.autoSave;
      else if (slotArg === undefined) slot = source.slots.find(Boolean) ?? source.autoSave;
      else if (/^\d+$/.test(slotArg)) slot = source.slots[Number(slotArg)];
      else throw new Error("Invalid slot: use an index or auto");
    }
    if (!slot?.state) throw new Error("No save slot at the selected index");
    // Portable save patches are relative to the base UW2 world, including Gaiden, exactly as in SaveStore.
    const baseBytes = encodeState(json(resolve(assets, "data/world.json")), schema, codec);
    view = inspectWorldBytes(v2ToStateBytes(slot.state, schema, codec, baseBytes), schema,
      { extraTradeLogs: slot.state.extraTradeLogs });
  }
  process.stdout.write(JSON.stringify(view, null, 2) + "\n");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
