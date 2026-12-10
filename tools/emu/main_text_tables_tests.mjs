// Rebuild the four retail DOS files using the same encoders and lookup paths as the game.
// The digests cover endian offsets, every C terminator, noncanonical glyphs and fixed-record padding.
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";

const root = fileURLToPath(new URL("../../", import.meta.url));
const source = [
  'export { Font } from "./web/src/text/font.ts";',
  'export { mainMenuItems, mainMessageBytes, messageDisplayText, mainItemDescriptionBytes } from "./web/src/text/main_text.ts";',
  'export { colonyRecord } from "./web/src/game/list_rows.ts";',
  'export { ScenarioMemoryAdapter, SC_COLONY } from "./web/src/game/scenario_adapter.ts";',
  'export { StoryRunner } from "./web/src/game/story_runner.ts";',
].join("\n");
const js = buildSync({ stdin: { contents: source, resolveDir: root, loader: "ts" }, bundle: true, write: false, format: "esm", platform: "node" }).outputFiles[0];
const M = await import("data:text/javascript;base64," + Buffer.from(js.contents).toString("base64"));
const json = file => JSON.parse(fs.readFileSync(path.join(root, "web/assets", file), "utf8"));
const font = new M.Font().loadCharmap(json("font/charmap.json"));
function check(filename, chunks, digest, offsetWidth = 0, wordingOverrides = []) {
  let data = Buffer.concat(chunks);
  if (offsetWidth) {
    const header = Buffer.alloc(chunks.length * offsetWidth);
    let offset = header.length;
    for (let i = 0; i < chunks.length; i++) {
      header.writeUIntBE(offset, i * offsetWidth, offsetWidth);
      offset += chunks[i].length;
    }
    data = Buffer.concat([header, data]);
  }
  assert.equal(createHash("sha256").update(data).digest("hex"), digest, filename);
  const original = path.join(root, "tools/work/sea2", filename);
  if (fs.existsSync(original)) {
    const source = fs.readFileSync(original);
    if (!wordingOverrides.length) assert.deepEqual(data, source, filename);
    else {
      const offsets = i => source.readUIntBE(i * offsetWidth, offsetWidth);
      assert.equal(offsets(0), chunks.length * offsetWidth, filename);
      const differences = chunks.flatMap((chunk, i) =>
        source.subarray(offsets(i), i + 1 < chunks.length ? offsets(i + 1) : source.length).equals(chunk) ? [] : [i]);
      assert.deepEqual(differences, wordingOverrides, filename);
    }
  }
  const result = wordingOverrides.length ? `bytes (including ${wordingOverrides.length} existing wording fixes)` : "identical bytes";
  console.log(filename + ": " + chunks.length + " records / " + data.length + " " + result);
}
const menus = json("text/menu.json");
check("MENU.DAT", menus.map(menu => Buffer.concat([
  Buffer.from([menu.width, menu.items.length]), ...M.mainMenuItems(font, menu),
])), "dcf2391a8724ed8edb237952bf6723b412f48567fd2adca611408c16e4217001", 2);
const messages = json("text/message.json");
check("MESSAGE.DAT", messages.map(m => M.mainMessageBytes(font, m)), "f232fe2835b0dc216830b3bf92721b34df0932313f1deb8916a689e3089eabd8", 2);
assert.equal(M.messageDisplayText(messages[885]), "船長:%s\n");
assert.equal(M.messageDisplayText(messages[908]), "");
const descriptions = json("text/item_mes.json");
check("ITEM.MES", descriptions.map(s => M.mainItemDescriptionBytes(font, s)), "2494b975034f989f27de9d4e682535fc37736d3f300a05d3ff8c2d44c9288f54");

const colony = json("text/colony.json"), ctx = { font, portAssets: { colony } };
const mem = new M.ScenarioMemoryAdapter(ctx, () => {});
const records = colony.map((_, i) => {
  const bytes = M.colonyRecord(ctx, i); // discovery card
  mem.colonyRead(i); // story VM writing a save-addressed discovery record
  assert.deepEqual(mem.extra.slice(M.SC_COLONY, M.SC_COLONY + 177), bytes);
  return bytes;
});
check("COLONY.DAT", records, "957af1e72b267d0c4832b5da449a7d6d821c8934c98112f389bcdaf887515426");
assert.deepEqual(colony[26].nameTail, [29, 148]);
const gd = json("gaiden/text/colony.json");
const gdCtx = { font, portAssets: { colony: gd } };
const gdMem = new M.ScenarioMemoryAdapter(gdCtx, () => {});
gdMem.colonyRead(0);
assert.equal(gdMem.utf8Ptrs.get(M.SC_COLONY), gd[0].name);
assert.equal(M.colonyRecord(gdCtx, 0)[15], gd[0].icon);

const snrDigests = [
  "a7a8edec7b0d90a06923912d5021d7bdfe2191ac61d4d47bbf21fda8455fdd8f",
  "c6af51a6d4830dee69ce220e1606515bf67d52a8cb9f22578fd0160946233aad",
  "64c19a1dbee956af823781e64ea8b7822a2fbcda70f46c5a331b5e97819e5f59",
  "da66856ca083a2d90e3aa16fc99d4cecab68b25355cea84a58ac8ef6ae28d38f",
  "08fcd13af41c990db0b1c5338c1e83b638bc7bce7e0209701e5554525195eeff",
  "2f29eeb478db8baf177b96d0470742161f38ca1311442827fcab89b735862d3d",
  "8a587089f6b9c0262f55a7b94c5cc0a2bf8f9af20071c9357498643e92ecc2ad",
];
const encodeScript = M.StoryRunner.prototype.encodeText.bind({ c: { font } });
for (const [i, digest] of snrDigests.entries()) {
  const lines = json(`text/snr${i}.json`);
  assert.ok(lines.every(s => typeof s === "string" && !s.includes("{00}")));
  const wordingOverrides = i === 0 ? [16, 20, 29, 35, 43] : [];
  for (const n of wordingOverrides) assert.ok(lines[n].endsWith("不想做了嗎？"));
  check(`SNR${i}.MES`, lines.map(encodeScript), digest, 4, wordingOverrides);
}
