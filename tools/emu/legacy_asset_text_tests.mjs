// Independent oracles for MAIN.EXE strings (including C NUL), lookup-table IDs
// and all 13 packed DS:a9d8 controls. The hashes are from the original DOS image.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";

const root = fileURLToPath(new URL("../../", import.meta.url));
const js = buildSync({
  stdin: { contents: [
    'export { assetCstr } from "./web/src/platform/asset_text.ts";',
    'export { TextCodec } from "./web/src/data/state_data.ts";',
    'export { Font } from "./web/src/text/font.ts";',
    'export { nameItems } from "./web/src/data/name_items.ts";',
    'export { SEA_BUTTONS } from "./web/src/scenes/sea_buttons.ts";',
    'export { encodeFleetWindSpeedRegion } from "./web/src/data/fleet_tables.ts";',
  ].join("\n"), resolveDir: root }, bundle: true, write: false, format: "esm", platform: "node",
}).outputFiles[0];
const { assetCstr, TextCodec, Font, nameItems, SEA_BUTTONS, encodeFleetWindSpeedRegion } = await import(
  "data:text/javascript;base64," + Buffer.from(js.contents).toString("base64")
);
const json = f => JSON.parse(fs.readFileSync(path.join(root, "web/assets", f), "utf8"));
const map = json("font/charmap.json"), names = json("data/names.json");
const ctx = { codec: new TextCodec(map), names }, oldCtx = { font: new Font().loadCharmap(map) };
const byKey = obj => Object.keys(obj).sort().map(key => obj[key]);
function check(label, bytes, expected) {
  const digest = createHash("sha256").update(bytes).digest("hex");
  assert.equal(digest, expected, label);
  console.log(label + ": " + bytes.length + " original bytes");
}
function strings(label, texts, expected) {
  const records = texts.map(s => {
    const encoded = assetCstr(ctx, s);
    assert.deepEqual(encoded, assetCstr(oldCtx, s), label + ": Font/TextCodec disagreement");
    return encoded;
  });
  check(label + " (" + records.length + ")", Buffer.concat(records), expected);
}

const commands = json("data/commands.json"), sea = json("data/sea.json");
const ng = json("data/newgame.json"), battle = json("data/battle.json");
assert.equal("ptr" in commands || "tab" in commands || "tab" in sea || "nodeCount" in sea || "heroSkill" in ng || "shipNames" in battle, false);
assert.deepEqual(ng.heroes.map(({ skillId }) => nameItems(ctx, "skills")[skillId]), ["交涉", "砲術", "砲術", "地圖製作", "測量", "會計"]);
assert.equal(commands.str.noEquip, "這東西不能裝備．");
assert.equal(sea.str.foundPort, "發現%s港！\n");
const { prompts, keyboard, strings: keyboardText } = ng.nameInput;
const nameLabels = [prompts.givenName, prompts.familyName, prompts.shipName, prompts.nickname];
assert.deepEqual(nameLabels, ["名字？", "姓氏？", "船名？", "暱稱？"]);
strings("command strings", byKey(commands.str), "974ec193e0baa73751f1f5ce21a593851e974586820c47d761ecaa1bc72acef5");
strings("sailing strings", byKey(sea.str), "d9ca654778581adf9a3135458322e437aebc9042e086c7ca933a45e7fd41a257");
strings("name keyboard strings", byKey(keyboardText), "073fa0343905cfa2351ef96e58f0284fb75ce8a98be28435c77d09d044fc6b46");
strings("name prompts", nameLabels, "ec18040eb56b9fa7e477897576eeb0fc95c5191ed758503cc3a5598283575369");
strings("shared skills", nameItems(ctx, "skills"), "93858abc81deb75a9704f0d5cd02222027dbf12bc4683c86f367a3456f7eee91");
strings("shared stat prefix", nameItems(ctx, "stats").slice(0, 4), "6c664567af883e6419d7b0f76927b58f97170aedc0eaad864f64dd31777f41e3");
strings("shared battle ship slots", nameItems(ctx, "shipSlots"), "fb9d7a899419d03b42def54c254b9b1bfba556941eed36cc94e3f7f50c23e579");
assert.deepEqual([...assetCstr(ctx, "{1B}C7{7B}{7D}{#8080}{FF}")], [27, 67, 55, 123, 125, 128, 128, 255, 0]);

const packed = Buffer.alloc(13 * 9);
for (const [i, {x, y, width, height, key}] of SEA_BUTTONS.entries()) {
  for (const [k, v] of [x, y, width, height].entries()) packed.writeInt16LE(v, 9 * i + 2 * k);
  packed[9 * i + 8] = key;
}
check("13 sailing controls", packed, "6c4003210c9d1ffb5e66a4269dc6a558d9ebba4502bcee3f1a434b7ed755e5a8");

// Pack semantic numbers back into their former layouts, including ignored trailing hash bytes.
const u8 = values => Buffer.from(values.map(value => value ?? 0xff));
const word = values => {
  const bytes = Buffer.alloc(values.length * 2);
  values.forEach((v, i) => bytes.writeUInt16LE(v & 0xffff, i * 2));
  return bytes;
};
const { coastByLandNeighbors: coast, coordinateHash: hash, terrainTileQuads: quads } = sea.mapTiles;
check("coast, coordinate hashes and tile quadrants", u8([
  ...coast.landCenter, ...coast.waterCenter,
  ...hash.ports, hash.unusedPortByte, ...hash.discoveries, hash.unusedDiscoveryByte,
  ...quads.flatMap(q => [q.northWest, q.northEast, q.southWest, q.southEast]),
]), "2e500808ced630cdba19be7f6b5352db4c7f1b10edaebeaeb674e679978ee57b");
const { steps, headingByDelta, dockOffsets, landingOffsets } = sea.navigation;
assert.ok(!Object.hasOwn(sea, "treasureCrossHalfMaskRows"), "discarded DOS chart mask must not ship");
check("navigation and used ships", Buffer.concat([
  u8([...steps.map(s => s.spriteDirection), ...steps.flatMap(s => [s.dx, s.dy, s.cost]),
    ...headingByDelta.flat(), ...dockOffsets.flatMap(o => [o.dx, o.dy])]),
  word(landingOffsets.map(o => o.dx)), word(landingOffsets.map(o => o.dy)),
  u8([...sea.usedShipyard.typeIdsByRegion.flat(), ...sea.usedShipyard.typeIdsByCommerce]),
]), "7b04eddde26eeb34ac72ce6d1bdec2fbbdffa9650a2887e1c3b851de77ba07e7");
check("shared fleet wind memory span", encodeFleetWindSpeedRegion(json("data/fleet.json").dsLow), "9a68d2fe8381fa3f98354229ea872d884241232e29f780cbee67185db613251a");
check("cannon weights", word(commands.cannonWeight), "6cfff683e770bbb7d362ed14d1f7af8fd0753ea0f3a73d1fe6f62baa15cae5f4");
check("protagonist intro/skill table", u8([...ng.heroes.map(h => h.introMessageId), ...ng.heroes.map(h => h.skillId)]),
  "8b4dcb86c52685cf45d6a95943ed56ac3042a3a778a45b09c9fbddc3f4b7fcc3");
assert.deepEqual(keyboard.strokeGroups.map(row => row.strokes), [...Array.from({ length: 19 }, (_, i) => i + 1), null]);
check("keyboard code ranges", word([
  ...["startCode", "resumeAtCode", "skipAtCode", "endCodeExclusive"].flatMap(key => keyboard.strokeGroups.map(row => row[key])),
  keyboard.alphanumeric.startCode, keyboard.alphanumeric.endCodeExclusive,
]), "d07c762a7986f40aecd5bdfa30574499779af7ce1164ad4d48e402d45f89dc44");

// A checkout with the retail input can additionally verify all four extractors end to end.
const retail = path.join(root, "tools/work/sea2");
if (["MAIN.EXE", "DATA1.LZW", "WORLDMAP.LZW", "HDAT.PUT", "MONSTER.DAT"].every(f => fs.existsSync(path.join(retail, f)))) {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "uw2-asset-text-"));
  try {
    for (const sub of ["data", "gfx"]) fs.mkdirSync(path.join(scratch, sub));
    for (const key of ["commands", "newgame", "sea", "battle"]) {
      execFileSync(process.platform === "win32" ? "python" : "python3",
        ["-B", path.join(root, "tools/extract_" + key + ".py"), retail, scratch],
        { cwd: root, env: { ...process.env, PYTHONIOENCODING: "utf-8" } });
      const extracted = JSON.parse(fs.readFileSync(path.join(scratch, "data", key + ".json"), "utf8"));
      assert.deepEqual(extracted, json("data/" + key + ".json"), key + " re-extraction");
    }
    console.log("4 fresh retail extractions match the committed semantic assets");
  } finally { fs.rmSync(scratch, { recursive: true, force: true }); }
}
