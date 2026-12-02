// tools/emu/gaiden_tests.mjs — 外传 (Gaiden) 双战役状态、扩展表、存档、美术覆盖、音轨与剧本回归测试
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";

const ROOT = process.cwd();
const TMP = path.join(ROOT, "tools/work/gaiden_test_bundle.mjs");

// Bundle TS/JS modules used by tests
const ENTRY = path.join(ROOT, "tools/work/gaiden_test_entry.ts");
fs.mkdirSync(path.dirname(ENTRY), { recursive: true });
fs.writeFileSync(
  ENTRY,
  `
export { GameState, STATE_SIZE, EXT_TAIL_SIZE } from "../../web/src/game/state.js";
export { TextCodec, encodeState, decodeState } from "../../web/src/game/data.js";
export { DS } from "../../web/src/model/schema_views.ts";
export { encodeGaidenExtBuffer, CAMPAIGN_PROFILES } from "../../web/src/model/campaign.ts";
export { SaveStore } from "../../web/src/save/store.ts";
export { createEmptyBundleV2, createSaveSlotV2, decodeGaidenExtHex } from "../../web/src/save/format.ts";
export { ArtRegistry } from "../../web/src/core/art_registry.ts";
export { BGM } from "../../web/src/core/audio.js";
`,
  "utf8",
);

buildSync({
  entryPoints: [ENTRY],
  bundle: true,
  format: "esm",
  platform: "node",
  outfile: TMP,
});

const M = await import("file://" + TMP.replace(/\\/g, "/"));

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    console.log("OK  ", name);
    passed++;
  } catch (e) {
    console.error("FAIL", name, "->", e?.stack || e);
    failed++;
  }
}

const assets = path.join(ROOT, "web/assets");
const schema = JSON.parse(fs.readFileSync(path.join(assets, "data/schema.json"), "utf8"));
const charmap = JSON.parse(fs.readFileSync(path.join(assets, "font/charmap.json"), "utf8"));
const codec = new M.TextCodec(charmap);
const worldUw2 = JSON.parse(fs.readFileSync(path.join(assets, "data/world.json"), "utf8"));
const worldMiranda = JSON.parse(fs.readFileSync(path.join(assets, "gaiden/data/world_miranda.json"), "utf8"));
const worldSalvador = JSON.parse(fs.readFileSync(path.join(assets, "gaiden/data/world_salvador.json"), "utf8"));
const uw2Init = M.encodeState(worldUw2, schema, codec);

test("Miranda & Salvador worlds encode to exact 0x8074 bytes (1524-04-08)", () => {
  const bM = M.encodeState(worldMiranda, schema, codec);
  const bS = M.encodeState(worldSalvador, schema, codec);
  assert.equal(bM.length, M.STATE_SIZE);
  assert.equal(bS.length, M.STATE_SIZE);
  const stM = new M.GameState(bM, schema);
  const stS = new M.GameState(bS, schema);
  assert.equal(1500 + stM.model.globals.year, 1524);
  assert.equal(stM.model.globals.hero, 0);
  assert.equal(stM.model.globals.port, 8); // Genoa
  assert.equal(stS.model.globals.hero, 1);
  assert.equal(stS.model.globals.port, 4); // Algiers
});

test("Gaiden ext buffer encodes nobles[20..21], Sea Fortress ships[65..71] & shipTypes[25..31]", () => {
  const bM = M.encodeState(worldMiranda, schema, codec);
  const ext = M.encodeGaidenExtBuffer(worldMiranda, codec);
  assert.equal(ext.length, M.EXT_TAIL_SIZE);
  const st = new M.GameState(bM, schema);
  st.setCampaign("gaiden");
  st.loadExtBytes(ext);
  // Overflow nobles 20..21
  assert.equal(st.model.noble(20).port, 98);
  assert.equal(st.model.noble(21).port, 97);
  // Sea Fortress ship types 25..31
  assert.equal(st.model.shipType(25).shipClass, 255);
  assert.equal(st.model.shipType(25).durability, 100);
  assert.equal(st.model.shipType(25).maxCrewDiv10, 30); // 300 crew
  for (let t = 26; t <= 31; t++) {
    assert.equal(st.model.shipType(t).shipClass, 255);
    assert.equal(st.model.shipType(t).durability, 70);
    assert.equal(st.model.shipType(t).maxGuns, 100);
  }
  // Sea Fortress ships 65..71
  assert.equal(st.model.ship(65).type, 25);
  assert.equal(st.model.ship(71).type, 31);
  // Gaiden ext scalars & extra party crew slots 20..29
  st.model.gaidenExt.tributeTotal = 1234567;
  st.model.gaidenExt.pirateRank = 2;
  st.model.gaidenExt.wolfGunpowderFlag = 1;
  st.model.gaidenExt.endingReadyFlag = 1;
  st.model.setPartyCrew(25, 42);
  assert.equal(st.model.gaidenExt.tributeTotal, 1234567);
  assert.equal(st.model.gaidenExt.pirateRank, 2);
  assert.equal(st.model.gaidenExt.wolfGunpowderFlag, 1);
  assert.equal(st.model.gaidenExt.endingReadyFlag, 1);
  assert.equal(st.model.partyCrew(25), 42);
  // Standard 0x8074 buffer remains exact length
  assert.equal(st.exportSaveBytes().length, M.STATE_SIZE);
});

test("SaveStore dual-campaign roundtrip preserves Gaiden campaign & extBytes without affecting UW2", () => {
  const store = new M.SaveStore(M.createEmptyBundleV2(0), schema, codec, uw2Init);
  // Slot 0: UW2 save
  store.saveSlot(0, uw2Init);
  assert.equal(store.loadSlotCampaign(0), "uw2");
  assert.equal(store.loadSlotExtBytes(0), null);
  // Slot 1: Gaiden Salvador save with mutated tribute & Sea Fortress state
  const bS = M.encodeState(worldSalvador, schema, codec);
  const extS = M.encodeGaidenExtBuffer(worldSalvador, codec);
  const st = new M.GameState(bS, schema);
  st.setCampaign("gaiden");
  st.loadExtBytes(extS);
  st.model.gaidenExt.tributeTotal = 850000;
  st.model.gaidenExt.pirateRank = 2;
  store.saveSlot(1, st.exportSaveBytes(), undefined, [], { campaign: "gaiden", extBytes: st.exportExtBytes() });
  assert.equal(store.loadSlotCampaign(1), "gaiden");
  assert.equal(store.getSlot(1).summary.campaign, "gaiden");
  const loadedBytes = store.loadSlotBytes(1);
  const loadedExt = store.loadSlotExtBytes(1);
  assert.deepEqual(loadedBytes, bS);
  assert.deepEqual(loadedExt, st.exportExtBytes());
  const st2 = new M.GameState(loadedBytes, schema);
  st2.setCampaign("gaiden");
  st2.loadExtBytes(loadedExt);
  assert.equal(st2.model.gaidenExt.tributeTotal, 850000);
  assert.equal(st2.model.gaidenExt.pirateRank, 2);
  assert.equal(st2.model.shipType(25).durability, 100);
});

test("ArtRegistry campaign overlay switches portraits, Sea Fortress, duelists, and chars cleanly", () => {
  const uwManifest = JSON.parse(fs.readFileSync(path.join(assets, "art/manifest.json"), "utf8"));
  const gdManifest = JSON.parse(fs.readFileSync(path.join(assets, "art/gaiden/manifest.json"), "utf8"));
  const art = new M.ArtRegistry("./assets");
  art.manifest = uwManifest;
  // Base UW2 mode
  assert.equal(art.portraitUrl(128), null);
  assert.equal(art.shipUrl(25), null);
  assert.equal(art.hdSheetUrl("chars"), "./assets/art/hd/sheets/chars.png");
  // Enable Gaiden overlay
  art.setCampaignOverlay(gdManifest, "gaiden");
  assert.equal(art.portraitUrl(128), "./assets/art/gaiden/portraits/portrait_128.png");
  assert.equal(art.portraitUrl(156), "./assets/art/gaiden/portraits/portrait_156.png");
  assert.equal(art.portraitUrl(4), "./assets/art/portraits/named/portrait_004.png"); // fallback to UW2
  assert.equal(art.shipUrl(25), "./assets/art/gaiden/ships/ship_25.png");
  assert.equal(art.sheetUrl("chars"), "./assets/art/gaiden/sheets/chars.png");
  assert.equal(art.sheetUrl("battle_fortress"), "./assets/art/gaiden/sheets/battle_fortress.png");
  assert.equal(art.hdSheetUrl("chars"), null); // uses Gaiden pixel chars instead of UW2 HD 6-hero sheet
  assert.equal(art.duelFighter("iae4")?.url, "./assets/art/gaiden/duel/iae4.png");
  assert.equal(art.duelFighter("iae1")?.url, "./assets/art/duel/iae1.png"); // fallback to UW2 IAE1
  // Clear overlay restores pure UW2
  art.setCampaignOverlay(null);
  assert.equal(art.portraitUrl(128), null);
  assert.equal(art.hdSheetUrl("chars"), "./assets/art/hd/sheets/chars.png");
});

test("Gaiden BGM overlay maps all 14 tracks & every referenced MP3 exists on disk", () => {
  const bgmGaiden = JSON.parse(fs.readFileSync(path.join(assets, "gaiden/data/bgm_gaiden.json"), "utf8"));
  for (const [id, rel] of Object.entries(bgmGaiden.songs)) {
    const full = path.join(ROOT, "web/bgm", rel);
    assert.ok(fs.existsSync(full), `Missing BGM track ${id}: ${full}`);
  }
  assert.ok(fs.existsSync(path.join(assets, "gaiden/video/open.webm")), "Missing open.webm");
});

test("Gaiden lifted stories (story0..2), colony, intro_data, ending_data are valid", () => {
  for (let i = 0; i < 3; i++) {
    const doc = JSON.parse(fs.readFileSync(path.join(assets, `gaiden/scenario/story${i}.json`), "utf8"));
    assert.equal(doc.format, "uw2-story-v1");
    assert.equal(doc.encoding, "utf8");
    assert.equal(doc.campaign, "gaiden");
  }
  const colony = JSON.parse(fs.readFileSync(path.join(assets, "gaiden/text/colony.json"), "utf8"));
  assert.equal(colony.length, 100);
  assert.equal(colony[0].icon, 57);
  assert.ok(colony[0].desc.length > 5);
  const intro = JSON.parse(fs.readFileSync(path.join(assets, "gaiden/data/intro_data.json"), "utf8"));
  assert.equal(intro.miranda.leg1.length, 5);
  assert.equal(intro.miranda.leg2.length, 6);
  assert.equal(intro.salvador.chasePath.length, 8);
  const ending = JSON.parse(fs.readFileSync(path.join(assets, "gaiden/data/ending_data.json"), "utf8"));
  assert.ok(ending.miranda.letterLines.length >= 30);
  assert.ok(ending.salvador.dialog.length >= 15);
});

console.log(`[gaiden_tests] passed=${passed} failed=${failed}`);
if (failed > 0) process.exit(1);
