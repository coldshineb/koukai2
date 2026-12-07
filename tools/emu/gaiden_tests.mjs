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
export { GameState, STATE_SIZE, EXT_TAIL_SIZE } from "../../web/src/game/state.ts";
export { TextCodec, encodeState, decodeState } from "../../web/src/game/data.ts";
export { DS } from "../../web/src/model/schema_views.ts";
export { encodeGaidenExtBuffer, CAMPAIGN_PROFILES } from "../../web/src/model/campaign.ts";
export { SaveStore } from "../../web/src/save/store.ts";
export { createEmptyBundleV2, createSaveSlotV2, decodeGaidenExtHex } from "../../web/src/save/format.ts";
export { ArtRegistry } from "../../web/src/core/art_registry.ts";
export { BGM } from "../../web/src/core/audio.ts";
export { StoryRunner } from "../../web/src/game/story_runner.ts";
export { ScenarioMemoryAdapter, ENV_COMMON, ENV_HERO } from "../../web/src/game/scenario_adapter.ts";
export { settleGaidenPirateTribute } from "../../web/src/game/gaiden_callbacks.ts";
export { collectTradeLogEntries, appendTradeLog, clearTradeLogsBuffer, collectAvailableCaptains, getWorkState, setWorkCurParam, personRawBytes, heroShipSlot } from "../../web/src/model/world_helpers.ts";
export { getPersonPortraitSrc } from "../../web/src/ui/modal_base.ts";
export { convertGaidenSlotBytes, GAIDEN_LEGACY_SLOT_SIZE } from "../../web/src/save/legacy_import.ts";
export {
  isSeaFortressType,
  isSeaFortressCore,
  fortressSpriteIndex,
  isFortressCoreProtected,
  prepareSeaFortressEnemyFleet,
  mapFortressBattleResult,
} from "../../web/src/game/gaiden_fortress.ts";
export { selectGaidenDuelFighter } from "../../web/src/ui/duel_hud.ts";
export { simulateWaypointLeg } from "../../web/src/game/gaiden_intro.ts";
export { buildGaidenBadEndingCardSpec, formatGaidenEndingText, GaidenEnding, runGaidenEnding } from "../../web/src/game/gaiden_ending.ts";
export { Screen } from "../../web/src/core/screen.ts";
export { Sys } from "../../web/src/core/sys.ts";
export { addCashClamped, getCashCap } from "../../web/src/core/prefs.ts";
export {
  getGaidenActiveMissions,
  getGaidenContracts,
  getGaidenFortuneFameHint,
  formatGaidenLogEntry,
} from "../../web/src/game/gaiden_info.ts";
export { toSimp, encodeTextLossy, encodeTextForFont } from "../../web/src/ui/t2s.ts";
export { GameClock } from "../../web/src/game/clock.ts";
export { Buildings } from "../../web/src/scenes/buildings.ts";
export { ItemShop } from "../../web/src/scenes/itemshop.ts";
export { Duel } from "../../web/src/scenes/duel.ts";
export { NavalBattle } from "../../web/src/scenes/battle.ts";
export { cprintf } from "../../web/src/ui/dos/printf.ts";
export { Kao } from "../../web/src/decoders/kao.ts";
export { runDomBelongings } from "../../web/src/ui/belongings_modal.ts";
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
async function test(name, fn) {
  try {
    await fn();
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

await test("Miranda & Salvador worlds encode to exact 0x8074 bytes (1525-04-08) with clean partyCrew/inventory/portraits", () => {
  const bM = M.encodeState(worldMiranda, schema, codec);
  const bS = M.encodeState(worldSalvador, schema, codec);
  assert.equal(bM.length, M.STATE_SIZE);
  assert.equal(bS.length, M.STATE_SIZE);
  const stM = new M.GameState(bM, schema);
  stM.setCampaign("gaiden");
  stM.loadExtBytes(M.encodeGaidenExtBuffer(worldMiranda, codec));
  const stS = new M.GameState(bS, schema);
  stS.setCampaign("gaiden");
  stS.loadExtBytes(M.encodeGaidenExtBuffer(worldSalvador, codec));
  assert.equal(1501 + stM.model.globals.year, 1525);
  assert.equal(stM.model.globals.hero, 0);
  assert.equal(stM.model.globals.port, 8); // Genoa
  assert.equal(stM.model.person(0).portrait, 130);
  assert.equal(stM.model.person(1).portrait, 131);
  assert.equal(stM.model.crewSlot(0).captain, 0);
  assert.equal(stS.model.globals.hero, 1);
  assert.equal(stS.model.globals.port, 4); // Algiers
  assert.equal(stS.model.person(0).portrait, 130);
  assert.equal(stS.model.person(1).portrait, 131);
  assert.equal(stS.model.crewSlot(0).captain, 1);
  // 校验 barmaids[30..33] 承载的 DS:PARTY_CREW (0..29) 与 DS:INVENTORY (0..19) 全为空槽 0xFF
  for (const st of [stM, stS]) {
    for (let i = 0; i < 30; i++) assert.equal(st.model.partyCrew(i), 0xff, `partyCrew[${i}] must be 0xff`);
    for (let i = 0; i < 20; i++) assert.equal(st.model.inventory(i), 0xff, `inventory[${i}] must be 0xff`);
    // 校验 7 国舰队母港与资金未因 KOUKAIGD +0x22..+0x26 5 字节顺序差异错位
    assert.equal(st.model.fleet(0).homePort, 8);   // 米兰达: 热那亚
    assert.equal(st.model.fleet(10).homePort, 4);  // 萨尔瓦多: 阿尔及尔
    assert.equal(st.model.fleet(11).homePort, 1);  // 西班牙: 塞维利亚
    assert.equal(st.model.fleet(21).homePort, 2);  // 奥斯曼: 伊斯坦布尔
    assert.equal(st.model.fleet(31).homePort, 29); // 英格兰: 伦敦
    assert.equal(st.model.fleet(41).homePort, 8);  // 意大利: 热那亚
    assert.equal(st.model.fleet(51).homePort, 33); // 荷兰: 阿姆斯特丹
    assert.equal(st.model.fleet(61).homePort, 42); // 海盗据点
    assert.equal(st.model.fleet(31).cargoAmt, 0);
    assert.equal(st.model.fleet(31).funds, 55);
  }
});

await test("Gaiden ext buffer encodes nobles[20..21], Sea Fortress ships[65..71] & shipTypes[25..31]", () => {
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

await test("SaveStore dual-campaign roundtrip preserves Gaiden campaign & extBytes without affecting UW2", () => {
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
  assert.equal(store.getSlot(1).summary.year, 1525);
  assert.equal(store.getSlot(1).summary.dateStr, "1525-04-08");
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

await test("ArtRegistry campaign overlay switches portraits, Sea Fortress, duelists, and chars cleanly", () => {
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
  assert.equal(art.portraitUrl(128), "./assets/art/gaiden/hd/portraits/portrait_128.png");
  assert.equal(art.portraitUrl(156), "./assets/art/gaiden/hd/portraits/portrait_156.png");
  assert.equal(art.portraitUrl(4), "./assets/art/hd/portraits/named/portrait_004.png"); // fallback to UW2 HD
  assert.equal(art.shipUrl(25), "./assets/art/gaiden/ships/ship_25.png");
  assert.equal(art.sheetUrl("chars"), "./assets/art/gaiden/sheets/chars.png");
  assert.equal(art.sheetUrl("battle_fortress"), "./assets/art/gaiden/sheets/battle_fortress.png");
  assert.equal(art.sheetUrl("portchip_0"), "./assets/art/gaiden/sheets/portchip_0.png");
  assert.equal(art.sheet("portchip_2")?.count, 256);
  assert.equal(art.baseSheet("portchip_2")?.count, 240); // HD sheet metadata stays 16x15
  assert.equal(art.hdSheetUrl("chars"), "./assets/art/gaiden/hd/sheets/chars.png");
  assert.equal(art.hdSheetNormalUrl("chars"), "./assets/art/gaiden/hd/sheets/chars_nrm.png");
  assert.ok(fs.existsSync(path.join(assets, "art/gaiden/hd/sheets/chars.png")), "Missing gaiden HD chars.png");
  assert.ok(fs.existsSync(path.join(assets, "art/gaiden/hd/sheets/chars_nrm.png")), "Missing gaiden HD chars_nrm.png");
  assert.equal(art.duelFighter("iae4")?.url, "./assets/art/gaiden/duel/iae4.png");
  assert.equal(art.duelFighter("iae1")?.url, "./assets/art/duel/iae1.png"); // fallback to UW2 IAE1
  // Clear overlay restores pure UW2
  art.setCampaignOverlay(null);
  assert.equal(art.portraitUrl(128), null);
  assert.equal(art.hdSheetUrl("chars"), "./assets/art/hd/sheets/chars.png");
});

await test("ArtRegistry hdPortraits toggles UW2 named, Gaiden overlay, and kaoParts HD assets & all files exist", () => {
  const uwManifest = JSON.parse(fs.readFileSync(path.join(assets, "art/manifest.json"), "utf8"));
  const gdManifest = JSON.parse(fs.readFileSync(path.join(assets, "art/gaiden/manifest.json"), "utf8"));
  const art = new M.ArtRegistry("./assets");
  art.manifest = uwManifest;
  art.setHdPortraits(true);
  assert.equal(art.portraitUrl(0), "./assets/art/hd/portraits/named/portrait_000.png");
  assert.equal(art.kaoPartSheet("a")?.path, "hd/portraits/parts/part_a.png");
  assert.equal(art.gaidenPortraitUrl(130), "./assets/art/gaiden/hd/portraits/portrait_130.png");
  art.setCampaignOverlay(gdManifest, "gaiden");
  assert.equal(art.portraitUrl(130), "./assets/art/gaiden/hd/portraits/portrait_130.png");
  assert.equal(art.portraitUrl(4), "./assets/art/hd/portraits/named/portrait_004.png");
  // Verify all 128 UW2 HD portraits, 30 Gaiden HD portraits, and 5 HD kaoPart sheets exist on disk
  for (let i = 0; i < 128; i++) {
    const p = path.join(assets, `art/hd/portraits/named/portrait_${String(i).padStart(3, "0")}.png`);
    assert.ok(fs.existsSync(p), `Missing UW2 HD portrait: ${p}`);
  }
  for (const k of Object.keys(gdManifest.portraits)) {
    const p = path.join(assets, "art/gaiden/hd", gdManifest.portraits[k].path);
    assert.ok(fs.existsSync(p), `Missing Gaiden HD portrait: ${p}`);
  }
  for (const k of ["a", "b", "c", "d", "e"]) {
    const p = path.join(assets, `art/hd/portraits/parts/part_${k}.png`);
    assert.ok(fs.existsSync(p), `Missing HD kaoPart sheet: ${p}`);
  }
  // Unified HD portraits keep HD paths even if legacy toggle is invoked
  art.setHdPortraits(false);
  assert.equal(art.portraitUrl(130), "./assets/art/gaiden/hd/portraits/portrait_130.png");
  assert.equal(art.portraitUrl(0), "./assets/art/hd/portraits/named/portrait_000.png");
  assert.equal(art.kaoPartSheet("c")?.path, "hd/portraits/parts/part_c.png");
  assert.equal(art.gaidenPortraitUrl(131), "./assets/art/gaiden/hd/portraits/portrait_131.png");

  // Verify all 87 new HD illustration PNGs (interiors, graph events, UW2/Gaiden events, endings, cliff backdrop) resolve and exist on disk
  const assetDiskPath = (url) => path.join(assets, String(url || "").replace(/^\.\/assets\//, ""));
  art.setCampaignOverlay(null);
  for (let i = 0; i < 16; i++) {
    const url = art.buildingUrl(i);
    assert.ok(url && url.endsWith(".png") && fs.existsSync(assetDiskPath(url)), `Missing HD building: ${url}`);
    assert.equal(art.graphUrl("GRAPH.DAT", 6 + i), url);
  }
  for (const idx of [24, 53, 54, 55, 56, 57, 58, 59, 61, 63, 64]) {
    const url = art.graphUrl("GRAPH.DAT", idx);
    assert.ok(url && url.includes("/hd/graph/") && fs.existsSync(assetDiskPath(url)), `Missing HD graph #${idx}: ${url}`);
  }
  for (let h = 0; h <= 6; h++) {
    const arr = uwManifest.events[`event${h}`] ?? [];
    for (let i = 0; i < arr.length; i++) {
      const url = art.eventUrl(h, i);
      assert.ok(url && url.includes("/hd/events/") && fs.existsSync(assetDiskPath(url)), `Missing HD UW2 event ${h}:${i}: ${url}`);
    }
  }
  for (const idx of [0, 1, 2, 3, 4, 5, 6, 7, 10, 15, 23, 30, 37, 45, 56]) {
    const url = art.endingUrl(idx);
    assert.ok(url && url.includes("/hd/ending/") && fs.existsSync(assetDiskPath(url)), `Missing HD ending #${idx}: ${url}`);
  }
  art.setCampaignOverlay(gdManifest, "gaiden");
  for (let i = 0; i < 12; i++) {
    const url = art.eventUrl(0, i);
    assert.ok(url && url.includes("/gaiden/hd/events/") && fs.existsSync(assetDiskPath(url)), `Missing HD Gaiden event #${i}: ${url}`);
  }
  const cliffUrl = art.backgroundUrl("ending_cliff");
  assert.ok(cliffUrl && cliffUrl.includes("/gaiden/hd/backgrounds/") && fs.existsSync(assetDiskPath(cliffUrl)), `Missing HD cliff bg: ${cliffUrl}`);
});

await test("Gaiden BGM overlay maps all 14 tracks & every referenced MP3 exists on disk", () => {
  const bgmGaiden = JSON.parse(fs.readFileSync(path.join(assets, "gaiden/data/bgm_gaiden.json"), "utf8"));
  for (const [id, rel] of Object.entries(bgmGaiden.songs)) {
    const full = path.join(ROOT, "web/bgm", rel);
    assert.ok(fs.existsSync(full), `Missing BGM track ${id}: ${full}`);
  }
  assert.ok(fs.existsSync(path.join(assets, "gaiden/video/open.webm")), "Missing open.webm");
});

await test("Gaiden lifted stories (story0..2), colony, intro_data, ending_data are valid", () => {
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
  assert.ok(intro.miranda.act1Dialog.some(d => d.speaker === "米兰达" && d.portrait === 130));
  assert.ok(intro.miranda.midSeaDialog.some(d => d.speaker === "弗里奥" && d.portrait === 152));
  assert.ok(intro.salvador.boardDialog.some(d => d.speaker === "萨尔瓦多" && d.portrait === 131));
  assert.ok(intro.salvador.boardDialog.some(d => d.portrait === 133));
  const ending = JSON.parse(fs.readFileSync(path.join(assets, "gaiden/data/ending_data.json"), "utf8"));
  assert.ok(ending.miranda.letterLines.length >= 30);
  assert.ok(ending.salvador.dialog.length >= 15);
});

// ---- Phase 3: StoryRunner, ScenarioAdapter & Gaiden Callbacks ----
const vmConfig = JSON.parse(fs.readFileSync(path.join(assets, "scenario/vm.json"), "utf8"));
const story0 = JSON.parse(fs.readFileSync(path.join(assets, "gaiden/scenario/story0.json"), "utf8"));
const story1 = JSON.parse(fs.readFileSync(path.join(assets, "gaiden/scenario/story1.json"), "utf8"));
const story2 = JSON.parse(fs.readFileSync(path.join(assets, "gaiden/scenario/story2.json"), "utf8"));
const personNames = JSON.parse(fs.readFileSync(path.join(assets, "gaiden/data/person_names.json"), "utf8"));
const goodsNames = JSON.parse(fs.readFileSync(path.join(assets, "gaiden/data/goods_names.json"), "utf8"));
const colonyGaiden = JSON.parse(fs.readFileSync(path.join(assets, "gaiden/text/colony.json"), "utf8"));

function makeGaidenRunner(worldJson) {
  const b = M.encodeState(worldJson, schema, codec);
  const ext = M.encodeGaidenExtBuffer(worldJson, codec);
  const st = new M.GameState(b, schema);
  st.setCampaign("gaiden");
  st.loadExtBytes(ext);
  const log = { texts: [], faces: [], songs: [], duels: [], endings: [], sleeps: [], buildings: [] };
  const ctx = {
    state: st,
    codec,
    font: { encode: s => codec.encode(s) },
    rt: { year: 24, month: 4, day: 8, time: 0 },
    gaidenAssets: { personNames, goodsNames },
    portAssets: { colony: colonyGaiden },
    launchSeaFortressBattle: async () => 0,
  };
  const host = {
    openWindow() {},
    async closeWindow() {},
    clearWindowText() {},
    selectWindow() {},
    drawFace(id) { log.faces.push(id); },
    showText() {},
    showTextUtf8(t) { log.texts.push(t); },
    async waitKey() {},
    async selectMenu() { return 0; },
    async selectMenuUtf8() { return 0; },
    async confirmYesNo() { return true; },
    playMusic(s) { log.songs.push(["uw2", s]); },
    playGaidenMusic(s) { log.songs.push(["gd", s]); },
    async showPicture() {},
    async sleep(t) { log.sleeps.push(t); },
    async screenOp() {},
    async refreshBuilding(bld) { log.buildings.push(bld); },
    refreshPanels() {},
    recalcFleetStrength() { return true; },
    resumeFleet() { return true; },
    async runDuel(_sc, person, duelVar) { log.duels.push([person, duelVar]); },
    async triggerEnding(code) { log.endings.push(code); },
  };
  const warns = [];
  const mem = new M.ScenarioMemoryAdapter(ctx, m => warns.push(m));
  const runner = new M.StoryRunner(ctx, mem, host, m => warns.push(m));
  runner.setVmConfig(vmConfig);
  return { ctx, st, mem, runner, log, warns };
}

await test("Phase 3: Miranda Ch0 s0 runs real story1.json (Genoa Tavern -> Shipyard -> Harbor -> Home)", async () => {
  const { runner, log, warns } = makeGaidenRunner(worldMiranda);
  runner.env = M.ENV_HERO;
  runner.chap = 0;
  runner.sec = 0;
  for (const bld of [1, 2, 3, 7]) {
    if (runner.matchTrigger(story1, M.ENV_HERO, 8, bld)) {
      await runner.runHandler(story1, M.ENV_HERO);
    }
  }
  assert.ok(log.texts.length >= 10, `Expected Miranda dialogue lines, got ${log.texts.length}`);
  assert.ok(log.texts.some(t => t.includes("米兰达") || t.includes("玛琪露塔")));
  assert.ok(log.faces.some(f => f >= 128), `Expected Gaiden portrait >= 128, got ${log.faces}`);
  assert.equal(warns.length, 0, `Unexpected warnings: ${warns}`);
});

await test("Phase 3: Salvador Ch0 s0 runs real story2.json (Algiers Pirate HQ, 166 steps) with d9(3,2), log_add, music & portraits", async () => {
  const { st, runner, log, warns } = makeGaidenRunner(worldSalvador);
  runner.env = M.ENV_HERO;
  runner.chap = 0;
  runner.sec = 0;
  // Algiers (port=4) Pirate HQ (building=7): 希尔顿·雷斯 166 步开篇主线
  assert.ok(runner.matchTrigger(story2, M.ENV_HERO, 4, 7));
  await runner.runHandler(story2, M.ENV_HERO);
  assert.ok(log.texts.length >= 10, `Expected Salvador dialogue lines, got ${log.texts.length}`);
  assert.ok(log.songs.some(([kind, s]) => kind === "gd" && s === 13), `Expected Gaiden Pirate HQ music(13), got ${JSON.stringify(log.songs)}`);
  assert.ok(log.buildings.includes(2), `Expected d9(3,2) building redraw, got ${log.buildings}`);
  const logs = M.collectTradeLogEntries(st.model);
  assert.ok(logs.some(e => e.type === 120 && e.argU16(0) === 3), "Expected log_add [120, 3] recorded");
  assert.ok(st.model.globals.heroChap > 0 || st.model.globals.heroSec > 0, "Expected Salvador chapter/section advance");
  assert.equal(warns.length, 0, `Unexpected warnings: ${warns}`);
});

await test("Phase 3: Dynamic boss rename (persons[60].givenNameIdx/familyNameIdx) & goods.name $rNN", async () => {
  const { st, mem, runner } = makeGaidenRunner(worldMiranda);
  runner.env = M.ENV_HERO;
  runner.doc = story1;
  // Rename person[60] to index 117 / 116 (used in Miranda ch5 s3)
  const gAddr = mem.recordAddr(3, 60, 100);
  const fAddr = mem.recordAddr(3, 60, 101);
  mem.wr8(gAddr, 117);
  mem.wr8(fAddr, 116);
  assert.equal(mem.rd8(gAddr), 117);
  assert.equal(mem.rd8(fAddr), 116);
  const decodedGiven = codec.decode(st.model.person(60).givenNameBytes).replace(/\{00\}.*/, "").trim();
  const decodedFamily = codec.decode(st.model.person(60).familyNameBytes).replace(/\{00\}.*/, "").trim();
  assert.equal(decodedGiven, personNames.given[117]);
  assert.equal(decodedFamily, personNames.family[116]);
  // Goods name kind=19 -> $r01 UTF-8 expansion
  const ptr = mem.recordAddr(19, 2, 0); // 胡椒
  runner.setVar(1, ptr);
  assert.equal(runner.expandTextUtf8("请运送$r01！"), "请运送胡椒！");
  // globals.heroGivenName kind=2, field=100
  const hPtr = mem.recordAddr(2, 0, 100);
  runner.setVar(0, hPtr);
  assert.equal(runner.expandTextUtf8("你好，$r00"), "你好，米兰达");
});

await test("Phase 3: Salvador d9(2,0) Pirate Tribute + 32-bit var math (no 16-bit overflow!)", async () => {
  const { st, runner } = makeGaidenRunner(worldSalvador);
  runner.env = M.ENV_HERO;
  runner.doc = story2;
  // Start with 800,000 gold (80金块) -> tribute = 40金块 (400,000 gold!) -> Rank 1 (战士, >=30)
  st.model.globals.money = 800000;
  const r1 = M.settleGaidenPirateTribute(runner);
  assert.equal(r1.paid, 40);
  assert.equal(r1.total, 40);
  assert.equal(r1.rank, 1);
  assert.equal(r1.remaining, 40); // 80 - 40
  assert.equal(st.model.heroData(1).rank, 1);
  assert.equal(st.model.gaidenExt.tributeTotal, 40);
  // Execute exact story2 ch4 s0 deduction sequence: v41 * 100 * 100 -> money_sub(41)
  runner.setVar(41, runner.getVar(41) * 100);
  runner.setVar(41, runner.getVar(41) * 100);
  assert.equal(runner.getVar(41), 400000, "32-bit var must hold 400,000 without 16-bit wrap!");
  // Simulate money_sub
  st.model.globals.money -= runner.getVar(41);
  assert.equal(st.model.globals.money, 400000);
  // Second tribute with 3,600,000 gold -> paid=180 -> total=220 -> Rank 3 (英雄, >=200)
  st.model.globals.money = 3600000;
  const r2 = M.settleGaidenPirateTribute(runner);
  assert.equal(r2.paid, 180);
  assert.equal(r2.total, 220);
  assert.equal(r2.rank, 3);
  assert.equal(r2.remaining, 0);
  assert.equal(st.model.heroData(1).rank, 3);
});

await test("Phase 3: SNR0 d9(0,2/3/4), d9(2,2) Sea Fortress v49, d9(4,0) harbor flag & discard_item", async () => {
  const { ctx, st, runner, log } = makeGaidenRunner(worldSalvador);
  runner.env = M.ENV_COMMON;
  runner.doc = story0;
  runner.setVar(12, 0); // region 0
  runner.setVar(11, 0);
  runner.setVar(19, 50); // 50箱
  runner.setVar(20, 2);  // 2个月
  const portPtr = runner.mem.recordAddr(12, 4, 4); // 阿尔及尔
  runner.setVar(33, portPtr);
  // Execute mini synthetic handler covering d9(0,2), d9(0,3), d9(0,4), d9(2,2), d9(4,0), discard_item
  runner.handler = {
    steps: [
      { op: "gd_call", group: 0, id: 2 },
      { op: "gd_call", group: 0, id: 3 },
      { op: "gd_call", group: 0, id: 4 },
      { op: "gd_call", group: 2, id: 2 },
      { op: "gd_call", group: 4, id: 0 },
      { op: "discard_item" },
    ],
  };
  // Fill all 20 inventory slots so discard_item clears slot 19
  for (let i = 0; i < 20; i++) st.model.setInventory(i, i + 1);
  ctx.launchSeaFortressBattle = async () => 2; // test retreat code = 2
  await runner.runHandler(story0, M.ENV_COMMON);
  assert.ok(runner.getVar(18) < 46, "d9(0,2) picked valid goods ID");
  assert.ok(runner.getVar(13) > 0, "d9(0,3) looked up positive sell price");
  assert.ok(log.texts.some(t => t.includes("2个月以内") && t.includes("50箱")), `d9(0,4) formatted prompt: ${log.texts}`);
  assert.equal(runner.getVar(49), 2, "d9(2,2) wrote Sea Fortress outcome into v49");
  assert.equal(ctx.gaidenForceHarborCheck, true, "d9(4,0) set harbor departure check flag");
  assert.equal(st.model.inventory(19), 0xff, "discard_item freed full inventory slot");
});

// ---- Phase 4: Sea Fortress, Duelists, Waypoints, Endings & Prefs ----
await test("Phase 4: Sea Fortress 7-part fleet, core immunity until all 6 turrets destroyed & result map", () => {
  const { st } = makeGaidenRunner(worldSalvador);
  const m = st.model;
  M.prepareSeaFortressEnemyFleet(m, 60);
  const fl = m.fleet(m.person(60).fleet);
  // Build mock NavalBattle DS ship chain for side 1 (7 fortress parts at 0x98f0 + i*0x18)
  const W = new Uint8Array(0x10000);
  const set16 = (a, v) => { W[a] = v & 0xff; W[a + 1] = (v >> 8) & 0xff; };
  const baseB = 0x98f0;
  set16(0x97e8, baseB); // side 1 flagship = core
  for (let i = 0; i < 7; i++) {
    const B = baseB + i * 0x18;
    const slotAddr = fl.addr + 0x2b + i * 9;
    set16(B + 2, slotAddr);
    set16(B + 8, i < 6 ? B + 0x18 : 0);
    W[B + 0x0d] = (1 << 4) | i; // side 1
  }
  const mockBattle = {
    m,
    u8: a => W[a & 0xffff],
    u16: a => W[a & 0xffff] | (W[(a + 1) & 0xffff] << 8),
  };
  // All 7 parts alive -> core (B0) is protected; turrets (B1..B6) are NOT protected
  assert.equal(M.isFortressCoreProtected(mockBattle, baseB), true);
  assert.equal(M.isFortressCoreProtected(mockBattle, baseB + 0x18), false);
  // Destroy 5 turrets -> 1 turret left -> core STILL protected
  for (let i = 1; i <= 5; i++) {
    m.st.set8(fl.addr + 0x2b + i * 9 + 2, 0); // durability = 0
  }
  assert.equal(M.isFortressCoreProtected(mockBattle, baseB), true);
  // Destroy 6th turret -> only core remains -> core NOW vulnerable!
  m.st.set8(fl.addr + 0x2b + 6 * 9 + 2, 0);
  assert.equal(M.isFortressCoreProtected(mockBattle, baseB), false);
  // Sprite indices & battle result mapping
  assert.equal(M.fortressSpriteIndex(25, false), 0);
  assert.equal(M.fortressSpriteIndex(31, false), 6);
  assert.equal(M.fortressSpriteIndex(25, true), 7);
  assert.equal(M.fortressSpriteIndex(31, true), 13);
  assert.equal(M.mapFortressBattleResult(4), 0);
  assert.equal(M.mapFortressBattleResult(6), 0);
  assert.equal(M.mapFortressBattleResult(5), 1);
  assert.equal(M.mapFortressBattleResult(1), 2);
  assert.equal(M.mapFortressBattleResult(2), 2);
});

await test("Phase 4: Gaiden duelist fighter mapping (iap1/2, iae2..6) preserves UW2 defaults", () => {
  assert.equal(M.selectGaidenDuelFighter(0, 0, 0, true), "iap1");
  assert.equal(M.selectGaidenDuelFighter(0, 1, 0, true), "iap2");
  assert.equal(M.selectGaidenDuelFighter(1, 0, 0x58, true), "iae2");
  assert.equal(M.selectGaidenDuelFighter(1, 0, 0x59, true), "iae3");
  assert.equal(M.selectGaidenDuelFighter(1, 0, 0x88, true), "iae4");
  assert.equal(M.selectGaidenDuelFighter(1, 0, 0x87, true), "iae5");
  assert.equal(M.selectGaidenDuelFighter(1, 0, 0x89, true), "iae6");
  assert.equal(M.selectGaidenDuelFighter(1, 0, 0x04, true), "iae1");
  // UW2 unchanged
  assert.equal(M.selectGaidenDuelFighter(0, 4, 0x58, false), "iap5");
  assert.equal(M.selectGaidenDuelFighter(1, 4, 0x58, false), "iae1");
});

await test("Phase 4: Miranda auto-sailing waypoints arrive at Genoa (~230,322) & ending formatter works", () => {
  const intro = JSON.parse(fs.readFileSync(path.join(assets, "gaiden/data/intro_data.json"), "utf8"));
  const p1 = M.simulateWaypointLeg(intro.miranda.seaStart.x, intro.miranda.seaStart.y, intro.miranda.leg1);
  const p2 = M.simulateWaypointLeg(p1.x, p1.y, intro.miranda.leg2);
  assert.ok(Math.abs(p2.x - 230) <= 2 && Math.abs(p2.y - 322) <= 2, `Miranda should arrive near Genoa (230,322), got (${p2.x},${p2.y})`);
  const ending = JSON.parse(fs.readFileSync(path.join(assets, "gaiden/data/ending_data.json"), "utf8"));
  const formatted = M.formatGaidenEndingText(ending.badEndings.defeat, 1525, 6, 15, "萨尔瓦多", "雷斯");
  assert.ok(formatted.includes("1525年6月15日") && formatted.includes("萨尔瓦多·雷斯"), `Formatted bad ending: ${formatted}`);
});

await test("Phase 4: Global prefs toggles (cash cap, trade log cap, hero captain fix) work in Gaiden", () => {
  const { st } = makeGaidenRunner(worldMiranda);
  const ctxUnlocked = { prefs: { unlockCashCap: true, unlockTradeLogCap: true, fixPalaceHeroCaptain: true } };
  assert.equal(M.getCashCap(ctxUnlocked), 2000000000);
  assert.equal(M.addCashClamped(1000000000, 500000000, ctxUnlocked), 1500000000);
  // Trade log cap unlock in Gaiden
  M.clearTradeLogsBuffer(st.model);
  st._prefs = ctxUnlocked.prefs;
  for (let i = 0; i < 55; i++) {
    M.appendTradeLog(st.model, { year: 24, month: 4, day: 8 }, 60, i, 0, 0);
  }
  assert.equal(M.collectTradeLogEntries(st.model).length, 55);
  // Palace hero captain fix for Miranda (hero === 0)
  for (let s = 0; s < 10; s++) st.model.crewSlot(s).captain = 0xff;
  const caps = M.collectAvailableCaptains(st.model, true);
  assert.ok(caps.includes(0), "fixPalaceHeroCaptain includes Miranda (hero=0)");
});

await test("Phase 5: GlobalsView daysAtSea/windCur/cooldown10a6 & ship_name '南风'/'胜利者' encoding", async () => {
  const { ctx, st, runner } = makeGaidenRunner(worldMiranda);
  const g = st.model.globals;
  g.daysAtSea = 0;
  assert.equal(g.daysAtSea, 0);
  assert.equal(g.daysAtSea <= 0x1e, true, "Day 0 at sea must block ratsStart()");
  g.daysAtSea = 35;
  assert.equal(st.u8(M.DS.DAYS_AT_SEA), 35);
  assert.equal(g.daysAtSea, 35);
  g.windCur = 0x25;
  assert.equal(st.u8(M.DS.WIND_CUR), 0x25);
  assert.equal(g.windCur, 0x25);
  g.cooldown10a6 = 12;
  assert.equal(st.u8(M.DS.COOLDOWN_10A6), 12);
  assert.equal(g.cooldown10a6, 12);

  // StoryRunner ship_name with simplified Chinese ("南风", "胜利者") must encode cleanly into ship.nameBytes
  ctx.font = { encode: s => codec.encode(s) };
  runner.env = M.ENV_HERO;
  runner.doc = story1;
  runner.handler = {
    steps: [
      { op: "ship_new", type: 0 },
      { op: "ship_name", text: "南风" },
      { op: "ship_new", type: 2 },
      { op: "ship_name", text: "胜利者" },
    ],
  };
  await runner.runHandler(story1, M.ENV_HERO);
  const fl = st.model.fleet(st.model.heroPerson().fleet);
  const ship0 = st.model.ship(fl.shipSlot(0).ship);
  const ship1 = st.model.ship(fl.shipSlot(1).ship);
  assert.equal(M.toSimp(codec.decode(ship0.nameBytes).replace(/\{00\}.*/, "").trim()), "南风");
  assert.equal(M.toSimp(codec.decode(ship1.nameBytes).replace(/\{00\}.*/, "").trim()), "胜利者");
});

await test("Phase 5: Gaiden current missions, contracts, voyage log & inn wake-up hour", async () => {
  const { ctx, st } = makeGaidenRunner(worldMiranda);
  const m = st.model;
  // Miranda Ch1 s1 -> Bordeaux letter mission
  m.globals.heroChap = 1;
  m.globals.heroSec = 1;
  assert.equal(M.getGaidenActiveMissions(ctx, m).mainTask, "给波尔多港的摩尔迪斯教授送去信件。");
  // Miranda Ch2 -> Sphinx before & after discovery
  m.globals.heroChap = 2;
  m.discovery(2).flags = 0;
  assert.equal(M.getGaidenActiveMissions(ctx, m).mainTask, "调查埃及的狮身人面像。");
  m.discovery(2).flags = 0x20;
  assert.equal(M.getGaidenActiveMissions(ctx, m).mainTask, "向朱亚诺教授报告狮身人面像。");
  // Contracts (noble[18] Giuliano + noble[9] Mercator)
  m.noble(18).flags |= 0x10;
  m.noble(9).flags |= 0x10;
  const ctr = M.getGaidenContracts(ctx, m);
  assert.equal(ctr.scholar, "朱亚诺秘密研究所");
  assert.equal(ctr.mapmaker, "梅尔卡特和洛佩斯地图工房");
  // Fortune fame hint
  m.heroInfo().adventureFame = 1000;
  assert.ok(M.getGaidenFortuneFameHint(m)?.includes("冒险"));
  m.heroInfo().adventureFame = 35000;
  assert.equal(M.getGaidenFortuneFameHint(m), null);
  // Gaiden log formatter (Miranda #0, #22 with goods/qty, Salvador #0, #44)
  M.clearTradeLogsBuffer(m);
  M.appendTradeLog(m, { year: 25, month: 4, day: 10 }, 60, 0, 0, 0, 0);
  M.appendTradeLog(m, { year: 25, month: 4, day: 11 }, 60, 22, 30, 0, 2);
  M.appendTradeLog(m, { year: 25, month: 4, day: 12 }, 120, 0, 0, 0, 0);
  M.appendTradeLog(m, { year: 25, month: 4, day: 13 }, 120, 44, 0, 0, 0);
  const logs = M.collectTradeLogEntries(m).map(e => M.formatGaidenLogEntry(ctx, m, e));
  assert.equal(logs[0], "与那不勒斯的朱亚诺教授签订了合同。");
  assert.equal(logs[1], "受朱亚诺教授的委托去购买30箱胡椒。");
  assert.equal(logs[2], "被提拔为勇士。");
  assert.equal(logs[3], "得到了约克在新大陆的大河流域的情报。");

  // Inn custom wake-up hour in GameClock.dayEnd()
  const mockClock = new M.GameClock({
    state: st,
    innWakeSlot: 20 * 3,
    sys: { rng: { random: () => 0 } },
  });
  mockClock.portScene = { seaDaily: async () => {}, seaPanel: () => {} };
  m.globals.dailyFlags = 0x80;
  await mockClock.dayEnd();
  assert.equal(m.globals.time, 60, "20:00 wake-up should set g.time = 60");
  assert.equal(mockClock.c.innWakeSlot, undefined, "innWakeSlot should reset after dayEnd");
});

await test("Phase 6: Gaiden SFX 21/22 WAVs exist (not in BGM map), guild cancel clears curKind, ending data 1:1", async () => {
  // 1. bgm_gaiden.json must ONLY contain CD tracks 0..13 (never 21/22 SFX!)
  const bgmGaiden = JSON.parse(fs.readFileSync(path.join(assets, "gaiden/data/bgm_gaiden.json"), "utf8"));
  assert.equal("21" in bgmGaiden.songs, false, "song 21 is WAVES.K2 SFX, must not be in BGM songs map");
  assert.equal("22" in bgmGaiden.songs, false, "song 22 is WAVES.K2 SFX, must not be in BGM songs map");
  for (const sfxSong of [15, 16, 20, 21, 22, 23, 25, 26, 35, 36, 37, 40, 41, 42]) {
    const p = path.join(ROOT, "web/bgm/gaiden/sfx", `gd_sfx_${sfxSong}.wav`);
    assert.ok(fs.existsSync(p), `Missing extracted WAVES.K2 SFX: ${p}`);
    const hdr = fs.readFileSync(p).subarray(0, 12).toString("ascii");
    assert.ok(hdr.startsWith("RIFF") && hdr.endsWith("WAVE"), `Invalid WAV header for song ${sfxSong}`);
  }

  // 2. Guild right-click cancel must NOT leave stale WorkDS.CUR_KIND locking g.commonChap
  const { st, runner, mem } = makeGaidenRunner(worldMiranda);
  const m = st.model;
  // Simulate stale non-zero UW2 WorkDS.CUR_KIND (0x0d74) as happens after importing KOUKAIGD.DAT
  st.set16(0x0d74, 3);
  runner.env = M.ENV_COMMON;
  runner.chap = 0;
  runner.sec = 1; // cargo transport job offer
  // User cancels (right-click -> confirmYesNo returns false)
  runner.host.confirmYesNo = async () => false;
  assert.ok(runner.matchTrigger(story0, M.ENV_COMMON, 8, 6));
  await runner.runHandler(story0, M.ENV_COMMON);
  assert.equal(M.getWorkState(m).curKind, 0, "Canceling guild job must yield curKind === 0 in Gaiden");
  // User accepts (confirmYesNo returns true)
  runner.host.confirmYesNo = async () => true;
  assert.ok(runner.matchTrigger(story0, M.ENV_COMMON, 8, 6));
  await runner.runHandler(story0, M.ENV_COMMON);
  assert.equal(M.getWorkState(m).curKind, 1, "Accepting guild job sec=1 must yield curKind === 1 in Gaiden");
  // clearEvent clears Gaiden EXT_COMMON_VARS[63]
  mem.wr32(M.DS.EXT_COMMON_VARS + 63 * 4, 1);
  assert.equal(M.getWorkState(m).commonEvent, 1);
  mem.clearEvent(M.ENV_COMMON);
  assert.equal(M.getWorkState(m).commonEvent, 0);

  // 3. Gaiden 1:1 ending assets & data integrity
  const ending = JSON.parse(fs.readFileSync(path.join(assets, "gaiden/data/ending_data.json"), "utf8"));
  assert.equal(ending.miranda.introDialog[1].portrait, 152, "Furio portrait must be 152 (0x98)");
  assert.equal(ending.miranda.letterLines.length, 47, "Miranda letter must have exact 47 (0x2f) lines");
  assert.equal(ending.miranda.letterLines[26], "", "Line 26 (0x1a) is exact event_09 swap break");
  assert.equal(ending.salvador.dialog.length, 21, "Salvador ending dialog must have all 21 lines");
  assert.equal(ending.uiTilesHex.length, 1088, "uiTilesHex must be 544B (cursor 0x20b0 + corners + 3 styles)");
  assert.equal(
    ending.uiTilesHex.slice(0, 64),
    "ffffffff60066006300c300c181818180c300c300660066003c003c001800180",
    "uiTilesHex[0..31] must match DATA1[14] 0x20b0 hollow ▽ cursor",
  );
  assert.equal(ending.wallpaperHex.length, 1024, "wallpaperHex must be 512B (DATA1[14] 0x3ca0..0x3ea0)");
  for (const rel of ["hd/events/event_08.png", "hd/events/event_09.png", "hd/events/event_10.png", "hd/events/event_11.png", "backgrounds/end_logo.png", "hd/portraits/portrait_152.png"]) {
    assert.ok(fs.existsSync(path.join(assets, "art/gaiden", rel)), `Missing ending art: ${rel}`);
  }

  // 4. Execute real 1:1 Screen.fb VGA framebuffer emulator (wallpaper, DATA1[14] borders, saveBg/restoreBg, Miranda/Salvador/Bad flows)
  const scr = new M.Screen(null);
  const sys = new M.Sys({ virtual: true, poll: async () => {} });
  const playedSongs = [];
  const emu = new M.GaidenEnding(
    { scr, sys, bgm: { playGaidenSong: s => playedSongs.push(s), fadeOut: () => {} }, font: null, art: null },
    ending,
  );
  emu.drawWallpaper(1);
  // Full 640x400 wallpaper (left col 1, center col 40, right col 78 all have sailing-ship halftone pixels — zero sidebars)
  assert.ok(scr.fb.subarray(16 * 640, 16 * 640 + 64).some(v => v === 1), "Left edge must be wallpaper, not sidebar");
  assert.ok(scr.fb.subarray(16 * 640 + 576, 16 * 640 + 640).some(v => v === 1), "Right edge must be wallpaper, not sidebar");
  const snapBefore = new Uint8Array(scr.fb);
  await emu.openWinAnim(18, 216, 44, 168, 1);
  assert.equal(emu.bgStack.length, 1);
  assert.equal(scr.fb[240 * 640 + 200], 7, "Window interior must be VGA color index 7");
  await emu.restoreBg();
  assert.equal(emu.bgStack.length, 0);
  assert.deepEqual(scr.fb, snapBefore, "restoreBg must losslessly restore scr.fb pixels");

  // Full Miranda & Salvador victory runs on virtual timer
  await emu.run(1, 0);
  assert.equal(scr.wideRenderer, null);
  assert.equal(emu.bgStack.length, 0);
  assert.ok(playedSongs.includes(11), "Miranda victory ending must play Gaiden track 11");
  await emu.run(2, 1);
  assert.equal(emu.bgStack.length, 0);
  // Bad ending with simulated key press to exit infinite promptWait
  let ioCalls = 0;
  sys.onIO = s => { if (++ioCalls === 5) s.pushKey(0x1c, 0x0d); };
  await emu.run("storm", 0);
  sys.onIO = null;
  assert.equal(emu.bgStack.length, 0);
  assert.ok(playedSongs.includes(12), "Bad ending must play Gaiden track 12");

  // 5. Gaiden bad ending modern story-card parity & legacy DOS fallback
  const bSpec = M.encodeState(worldMiranda, schema, codec);
  const stSpec = new M.GameState(bSpec, schema);
  stSpec.setCampaign("gaiden");
  const cardCtx = {
    state: stSpec,
    codec,
    rt: { year: 24, month: 3, day: 7 },
    gaidenAssets: { endingData: ending },
  };
  const noCrewSpec = M.buildGaidenBadEndingCardSpec(cardCtx, "noCrew", 0);
  assert.equal(noCrewSpec.picId, 0x3d, "Starvation/noCrew bad ending uses GRAPH.DAT #0x3d like main campaign");
  assert.equal(noCrewSpec.title, "航海终结");
  assert.equal(noCrewSpec.buttonLabel, "返回标题");
  assert.ok(noCrewSpec.text.includes("1525年4月8日") && noCrewSpec.text.includes("丧失了所有水手"));

  const duelDefeatSpec = M.buildGaidenBadEndingCardSpec(cardCtx, "duelDefeat", 0);
  assert.equal(duelDefeatSpec.picId, null, "duelDefeat omits shipwreck art");
  assert.ok(duelDefeatSpec.text.includes("战败了"));

  const journalSpec = M.buildGaidenBadEndingCardSpec(cardCtx, "journal", 0);
  assert.equal(journalSpec.picId, null, "journal omits shipwreck art like main campaign");

  // Modern UI intercepts bad ending via showStoryCard without touching GaidenEnding framebuffer
  const shownCards = [];
  const modernSongs = [];
  let fadedOut = 0;
  const modernCtx = {
    scr,
    sys,
    codec,
    state: stSpec,
    rt: { year: 24, month: 3, day: 7 },
    gaidenAssets: { endingData: ending },
    bgm: {
      playGaidenSong: s => modernSongs.push(s),
      fadeOut: () => { fadedOut++; },
    },
    ui: {
      stage: { enterClassicFramebuffer() {}, hideAllHuds() {} },
      primitives: {
        showStoryCard: async (buildSpec, opts) => {
          shownCards.push({ spec: buildSpec(), opts });
          return true;
        },
      },
    },
  };
  await M.runGaidenEnding(modernCtx, "noCrew", 0);
  assert.equal(shownCards.length, 1);
  assert.equal(shownCards[0].opts?.forceWhenDom, true);
  assert.equal(shownCards[0].spec.picId, 0x3d);
  assert.equal(modernSongs[0], 12);
  assert.equal(fadedOut, 1);

  await M.runGaidenEnding(modernCtx, "duelDefeat", 0);
  assert.equal(shownCards.length, 2);
  assert.equal(shownCards[1].spec.picId, null);

  // Legacy UI fallback (showStoryCard -> false) runs 1:1 GaidenEnding framebuffer
  const legacySongs = [];
  let legacyIo = 0;
  const legacySys = new M.Sys({ virtual: true, poll: async () => {} });
  legacySys.onIO = s => { if (++legacyIo === 5) s.pushKey(0x1c, 0x0d); };
  const legacyCtx = {
    scr,
    sys: legacySys,
    codec,
    state: stSpec,
    rt: { year: 24, month: 3, day: 7 },
    gaidenAssets: { endingData: ending },
    bgm: { playGaidenSong: s => legacySongs.push(s), fadeOut: () => {} },
    ui: {
      stage: { enterClassicFramebuffer() {}, hideAllHuds() {} },
      primitives: { showStoryCard: async () => false },
    },
  };
  await M.runGaidenEnding(legacyCtx, "noCrew", 0);
  assert.ok(legacySongs.includes(12), "Legacy fallback must run GaidenEnding framebuffer with track 12");
});

await test("Phase 7: Gaiden ItemShop (Genoa [9,21,58]), encodeTextLossy & itemInfo/itemInfoLines for all 100 items", () => {
  const bM = M.encodeState(worldMiranda, schema, codec);
  const st = new M.GameState(bM, schema);
  st.setCampaign("gaiden");
  st.loadExtBytes(M.encodeGaidenExtBuffer(worldMiranda, codec));

  const portJson = JSON.parse(fs.readFileSync(path.join(assets, "data/port.json"), "utf8"));
  portJson.bld2 = JSON.parse(fs.readFileSync(path.join(assets, "data/buildings2.json"), "utf8"));
  const menuJson = JSON.parse(fs.readFileSync(path.join(assets, "text/menu.json"), "utf8"));
  const itemMesGaiden = JSON.parse(fs.readFileSync(path.join(assets, "gaiden/text/item_mes.json"), "utf8"));

  for (let i = 0; i < itemMesGaiden.length; i++) {
    const enc = M.encodeTextLossy({ encode: s => codec.encode(s) }, itemMesGaiden[i]);
    assert.ok(enc.length > 0, `encodeTextLossy failed on itemMes[${i}]`);
  }

  const scr = { wideRenderer: () => {}, dirty: true };
  const con = {
    x: 0, y: 0, left: 0, right: 79, lineH: 24,
    putc() {},
    puts(bytes) { for (let i = 0; i < bytes.length && bytes[i]; i++) this.putc(bytes[i]); },
    setCursor() {},
  };
  const menuItems = n => menuJson[n].replace(/^(?:\{[0-9A-F]{2}\}|[^{]){2}/, "").split("{00}").slice(0, -1).map(s => codec.encode(s + "{00}"));
  const c = {
    state: st,
    codec,
    scr,
    con,
    rt: { year: 24, month: 3, day: 7, time: 32 },
    font: { encode: s => codec.encode(s) },
    menuItems,
    printf(fmt, ...args) { M.cprintf(fmt, args, ch => con.putc(ch)); },
    portAssets: { data: portJson, itemMes: itemMesGaiden },
    persons: new Array(0x50).fill(0),
  };
  const b = new M.Buildings({ c, P: { data: portJson } });
  const shop = new M.ItemShop(b);

  // Miranda opens at Genoa (port=8, time=32 -> 3 items: 9 短弯刀, 21 六分仪, 58 天鹅绒大氅)
  assert.equal(shop.shopList(), 3);
  assert.deepEqual(c.persons.slice(0, 3), [9, 21, 58]);

  // All 100 Gaiden items render cleanly through itemInfo & itemInfoLines (no "unmapped 长" / "unmapped ～" throw!)
  for (let it = 0; it < 100; it++) {
    const lines = b.itemInfoLines(it, 0);
    const hasDesc = Boolean(itemMesGaiden[it]?.trim());
    assert.ok(lines.length >= (hasDesc ? 2 : 1), `Expected lines for item ${it}, got ${lines.length}`);
  }
  const swordLines = b.itemInfoLines(9, 0);
  assert.ok(swordLines.some(l => l.includes("刀身长四十～五十厘米的厚刃蛮刀")), `Expected verbatim description for item 9: ${swordLines}`);
});

await test("Phase 8: Duel bg modes (sea/port/cliff), Gaiden blackout intertitles, 16-bit portraits & gd_call(3,1)", async () => {
  const duelData = JSON.parse(fs.readFileSync(path.join(assets, "data/duel.json"), "utf8"));
  const battleData = JSON.parse(fs.readFileSync(path.join(assets, "data/battle.json"), "utf8"));
  const baseArt = JSON.parse(fs.readFileSync(path.join(assets, "art/manifest.json"), "utf8"));
  const gaidenArt = JSON.parse(fs.readFileSync(path.join(assets, "art/gaiden/manifest.json"), "utf8"));

  const reg = new M.ArtRegistry("assets");
  reg.manifest = baseArt;
  reg.setCampaignOverlay(gaidenArt, "gaiden");
  assert.equal(reg.duelDeckUrl("sea"), "assets/art/duel/deck_sea.png");
  assert.equal(reg.duelDeckUrl("port"), "assets/art/duel/deck_port.png");
  assert.equal(reg.duelDeckUrl("cliff"), "assets/art/gaiden/duel/deck_cliff.png");
  assert.equal(reg.backgroundUrl("ending_cliff"), "assets/art/gaiden/hd/backgrounds/ending_cliff.png");
  reg.hdPortraits = true;
  assert.equal(reg.portraitUrl(152), "assets/art/gaiden/hd/portraits/portrait_152.png");
  assert.equal(reg.portraitUrl(152, false), "assets/art/gaiden/hd/portraits/portrait_152.png");

  const bM = M.encodeState(worldMiranda, schema, codec);
  const st = new M.GameState(bM, schema);
  st.setCampaign("gaiden");
  const d = new M.Duel({ state: st, art: reg }, { duel: { J: duelData }, battle: battleData });
  const gil = st.model.person(60);
  gil.portrait = 0x87; // story1 ch12 s7 [111] sets person[60].portrait = 135 (基尔) before duel
  assert.equal(gil.portrait & 0xff, 0x87);
  d.set16(0x9d44, st.model.heroPerson().addr);
  d.set16(0x9d46, gil.addr);

  st.model.globals.port = 0xff;
  assert.equal(d.duelBgMode(), "cliff");
  assert.equal(d.isAtSea(), false);

  st.model.globals.port = 8;
  assert.equal(d.duelBgMode(), "port");
  assert.equal(d.isAtSea(), false);

  st.model.globals.port = 0xff;
  d.set16(0x9d46, st.model.person(1).addr);
  assert.equal(d.duelBgMode(), "sea");
  assert.equal(d.isAtSea(), true);

  // StoryRunner blackout intertitles, 16-bit portrait IDs, and gd_call(3,1) port restore
  const { st: st2, runner } = makeGaidenRunner(worldMiranda);
  const events = [];
  const customHost = {
    openWindow() { events.push(["open"]); },
    async closeWindow() { events.push(["close"]); },
    clearWindowText() {},
    selectWindow() {},
    drawFace(id) { events.push(["face", id]); },
    showText() {},
    showTextUtf8(t) { events.push(["text", t]); },
    async showBlackoutText(t) { events.push(["blackoutText", t]); },
    closeAllPictures() { events.push(["closePics"]); },
    async waitKey() {},
    async selectMenu() { return 0; },
    async selectMenuUtf8() { return 0; },
    async confirmYesNo() { return true; },
    playMusic() {},
    playGaidenMusic() {},
    async showPicture(_x, _y, pic) { events.push(["pic", pic]); },
    async sleep() {},
    async screenOp(mode) { events.push(["screenOp", mode]); },
    async refreshBuilding(bld) { events.push(["refreshBuilding", bld]); },
    refreshPanels() {},
    recalcFleetStrength() { return true; },
    resumeFleet() { return true; },
    async runDuel() {},
    async triggerEnding(code) { events.push(["ending", code]); },
  };
  const warns = [];
  const mem2 = new M.ScenarioMemoryAdapter(runner.c, m => warns.push(m));
  const r2 = new M.StoryRunner(runner.c, mem2, customHost, m => warns.push(m));
  r2.setVmConfig(vmConfig);
  st2.model.globals.port = 0xff;
  st2.model.globals.lastPort = 0xff;
  const mockDoc = {
    id: "test",
    campaign: "gaiden",
    encoding: "utf8",
    chapters: [{
      sections: [{
        handlers: [{
          steps: [
            { op: "say", win: 2, face: 53925, text: "全16位头像" },
            { op: "screen_op", mode: 0 },
            { op: "say", text: "在山崖上" },
            { op: "gd_call", group: 3, id: 1 },
          ],
        }],
      }],
    }],
  };
  r2.handler = mockDoc.chapters[0].sections[0].handlers[0];
  await r2.runHandler(mockDoc, M.ENV_HERO);
  assert.ok(events.some(e => e[0] === "face" && e[1] === 53925), `Expected full 16-bit portrait 53925, got ${JSON.stringify(events)}`);
  assert.ok(events.some(e => e[0] === "blackoutText" && e[1] === "在山崖上"), `Expected blackoutText 在山崖上, got ${JSON.stringify(events)}`);
  assert.ok(events.some(e => e[0] === "refreshBuilding" && e[1] === 1), `Expected gd_call(3,1) refreshBuilding(1), got ${JSON.stringify(events)}`);
  assert.equal(st2.model.globals.port, 49, "Expected gd_call(3,1) to restore g.port=49 when g.port=0xFF & lastPort=0xFF");
  assert.equal(warns.length, 0, `Unexpected warnings: ${warns}`);
});

await test("Gaiden SNR0 ch3 sec0 courier delivery (Naples -> Venice -> Naples) sets F1=1 and pays reward", async () => {
  const story0 = JSON.parse(fs.readFileSync(path.join(assets, "gaiden/scenario/story0.json"), "utf8"));
  const { st, runner, log } = makeGaidenRunner(worldMiranda);
  const startMoney = st.model.globals.money;
  // Setup active letter delivery: origin Naples (#12), target Venice (#13), reward 700, fame 50, deadline future
  st.model.globals.commonChap = 3;
  st.model.globals.commonSec = 0;
  runner.env = M.ENV_COMMON;
  runner.setVar(16, 12);
  runner.setVar(17, 13);
  runner.setVar(21, 700);
  runner.setVar(22, 50);
  const rt = runner.c.rt;
  runner.setVar(24, (rt.year * 12 + rt.month + 1) * 30 + rt.day);
  runner.setFlag(1, false);
  runner.setFlag(2, false);

  // 1) Arrive at Venice (#13) guild (building 6): should deliver letter and set F1=1
  st.model.globals.port = 13;
  runner.chap = 3;
  runner.sec = 0;
  assert.equal(runner.matchTrigger(story0, M.ENV_COMMON, 13, 6), true);
  const retVenice = await runner.runHandler(story0, M.ENV_COMMON);
  assert.equal(retVenice, 0, "Venice courier delivery should return 0 to intercept guild menu");
  assert.equal(runner.getFlag(1), 1, "Venice delivery should set F1=1");
  assert.ok(log.texts.some(t => t.includes("来的信")), `Expected Venice courier dialog, got ${JSON.stringify(log.texts)}`);

  // 2) Return to Naples (#12) guild (building 6): should pay 700 gold and clear commonChap
  log.texts.length = 0;
  st.model.globals.port = 12;
  runner.chap = 3;
  runner.sec = 0;
  assert.equal(runner.matchTrigger(story0, M.ENV_COMMON, 12, 6), true);
  const retNaples = await runner.runHandler(story0, M.ENV_COMMON);
  assert.equal(retNaples, 0);
  assert.equal(st.model.globals.money, startMoney + 700, "Naples guild should pay 700 gold courier reward");
  assert.equal(st.model.globals.commonChap, 0, "Completing courier mission should reset commonChap to 0");
  assert.equal(runner.getFlag(1), 0, "Completing courier mission should clear common flags");
});

await test("Gaiden & UW2 item/belongings art mapping (0x68 vs 0x55), Kao.drawItemIcon & runDomBelongings", async () => {
  const uwManifest = JSON.parse(fs.readFileSync(path.join(assets, "art/manifest.json"), "utf8"));
  const gdManifest = JSON.parse(fs.readFileSync(path.join(assets, "art/gaiden/manifest.json"), "utf8"));
  const gdColony = JSON.parse(fs.readFileSync(path.join(assets, "gaiden/text/colony.json"), "utf8"));
  const itemMesGaiden = JSON.parse(fs.readFileSync(path.join(assets, "gaiden/text/item_mes.json"), "utf8"));
  const portJson = JSON.parse(fs.readFileSync(path.join(assets, "data/port.json"), "utf8"));
  portJson.bld2 = JSON.parse(fs.readFileSync(path.join(assets, "data/buildings2.json"), "utf8"));
  const menuJson = JSON.parse(fs.readFileSync(path.join(assets, "text/menu.json"), "utf8"));

  assert.equal(gdManifest.itemIconOffset, 104, "art/gaiden/manifest.json must declare itemIconOffset=104 (0x68)");

  const art = new M.ArtRegistry("./assets");
  art.manifest = uwManifest;

  // 1) UW2 base mode uses +0x55 (85) -> HD discoveries pool
  assert.equal(art.itemIconOffset(), 0x55);
  assert.equal(art.itemUrl(0), "./assets/art/hd/discoveries/disc_085.png");
  for (let i = 0; i < 128; i++) {
    const fn = `disc_${String(i).padStart(3, "0")}.png`;
    const diskPath = path.join(assets, `art/hd/discoveries/${fn}`);
    assert.ok(fs.existsSync(diskPath), `Missing UW2 HD discovery PNG ${fn}`);
    assert.ok(fs.statSync(diskPath).size > 1024, `UW2 HD PNG ${fn} unexpectedly small`);
  }
  for (let i = 0; i < worldUw2.tables.items.length; i++) {
    const it = worldUw2.tables.items[i];
    const url = art.itemUrl(it.icon);
    const expectedIdx = String(it.icon + 0x55).padStart(3, "0");
    assert.equal(url, `./assets/art/hd/discoveries/disc_${expectedIdx}.png`, `UW2 item[${i}] (${it.name}) mismatch`);
    assert.ok(fs.existsSync(path.join(assets, `art/hd/discoveries/disc_${expectedIdx}.png`)), `Missing UW2 HD item PNG disc_${expectedIdx}.png`);
  }

  // 2) Gaiden overlay uses +0x68 (104), fixing 匕首=disc_104 instead of disc_085 (penguin)
  art.setCampaignOverlay(gdManifest, "gaiden");
  assert.equal(art.itemIconOffset(), 0x68);
  assert.equal(art.itemUrl(0), "./assets/art/gaiden/hd/discoveries/disc_104.png");
  assert.notEqual(art.itemUrl(0), "./assets/art/gaiden/hd/discoveries/disc_085.png");
  for (const k of Object.keys(gdManifest.discoveries)) {
    const fn = `disc_${String(Number(k)).padStart(3, "0")}.png`;
    const diskPath = path.join(assets, `art/gaiden/hd/discoveries/${fn}`);
    assert.ok(fs.existsSync(diskPath), `Missing Gaiden HD discovery PNG ${fn}`);
    assert.ok(fs.statSync(diskPath).size > 1024, `Gaiden HD PNG ${fn} unexpectedly small`);
  }

  for (const [tag, wDoc] of [["Miranda", worldMiranda], ["Salvador", worldSalvador]]) {
    for (let i = 0; i < wDoc.tables.items.length; i++) {
      const it = wDoc.tables.items[i];
      const url = art.itemUrl(it.icon);
      const expectedIdx = String(it.icon + 0x68).padStart(3, "0");
      assert.equal(url, `./assets/art/gaiden/hd/discoveries/disc_${expectedIdx}.png`, `${tag} item[${i}] (${it.name}) icon=${it.icon} mismatch`);
      assert.ok(fs.existsSync(path.join(assets, `art/gaiden/hd/discoveries/disc_${expectedIdx}.png`)), `Missing Gaiden HD item PNG disc_${expectedIdx}.png`);
    }
  }

  // Verify discoveries (0..103) remain unshifted and exist on disk
  for (let i = 0; i < gdColony.length; i++) {
    const entry = gdColony[i];
    const url = art.discoveryUrl(entry.icon);
    assert.ok(url && url.startsWith("./assets/art/"), `Missing discoveryUrl for colony[${i}] (${entry.name}) icon=${entry.icon}`);
    const diskRel = url.replace("./assets/", "");
    assert.ok(fs.existsSync(path.join(assets, diskRel)), `Missing discovery file on disk: ${diskRel}`);
  }
  assert.equal(art.discoveryUrl(98), "./assets/art/gaiden/hd/discoveries/disc_098.png"); // 狮身人面像
  assert.equal(art.discoveryUrl(9), "./assets/art/hd/discoveries/disc_009.png"); // 莱昂企鹅

  // 3) Kao.drawItemIcon draws Gaiden itemEntry (+0x68) and reverts cleanly when overlay is cleared
  const drawnPaths = [];
  const mockScr = { drawImage(img) { drawnPaths.push(img?.src ?? img); } };
  const kao = new M.Kao(art);
  art.loadImage = async () => null; // prevent async image load in Node
  art.images.set("./assets/art/gaiden/hd/discoveries/disc_104.png", { src: "disc_104", naturalWidth: 256, naturalHeight: 256 });
  art.images.set("./assets/art/gaiden/hd/discoveries/disc_164.png", { src: "disc_164", naturalWidth: 256, naturalHeight: 256 });
  art.images.set("./assets/art/hd/discoveries/disc_085.png", { src: "uw2_disc_085", naturalWidth: 256, naturalHeight: 256 });
  assert.equal(kao.drawItemIcon(mockScr, 0, 0x10, 0xc0, true), 0);
  assert.equal(kao.drawItemIcon(mockScr, 60, 0x10, 0xc0, true), 0);
  art.setCampaignOverlay(null);
  assert.equal(art.itemIconOffset(), 0x55);
  assert.equal(kao.drawItemIcon(mockScr, 0, 0x10, 0xc0, false), 0);
  assert.deepEqual(drawnPaths, ["disc_104", "disc_164", "uw2_disc_085"]);

  // 4) Modern runDomBelongings end-to-end check with Gaiden Miranda inventory
  art.setCampaignOverlay(gdManifest, "gaiden");
  const bM = M.encodeState(worldMiranda, schema, codec);
  const st = new M.GameState(bM, schema);
  st.setCampaign("gaiden");
  st.loadExtBytes(M.encodeGaidenExtBuffer(worldMiranda, codec));
  const testIds = [0, 16, 25, 24, 11, 73, 75, 21, 28, 46, 22, 42];
  testIds.forEach((id, slot) => st.model.setInventory(slot, id));

  const menuItems = n => menuJson[n].replace(/^(?:\{[0-9A-F]{2}\}|[^{]){2}/, "").split("{00}").slice(0, -1).map(s => codec.encode(s + "{00}"));
  const cmdCtx = {
    state: st,
    codec,
    art,
    font: { encode: s => codec.encode(s) },
    menuItems,
    portAssets: { data: portJson, itemMes: itemMesGaiden },
    persons: new Array(0x50).fill(0),
    scr: { wideRenderer: () => {}, dirty: true },
    con: { x: 0, y: 0, left: 0, right: 79, lineH: 24, putc() {}, puts() {}, setCursor() {} },
    printf() {},
    message() {},
  };
  const bld = new M.Buildings({ c: cmdCtx, P: { data: portJson } });
  const fakeCmd = {
    c: cmdCtx,
    st,
    b: bld,
    itemList() {
      let n = 0;
      for (let i = 0; i < 20; i++) { const v = st.model.inventory(i); if (v !== 0xff) cmdCtx.persons[n++] = v; }
      return n;
    },
    cap(fn) { fn(); return ""; },
    toggleEquipDirect() { return { changed: false, text: "" }; },
    abort() { return false; },
    async use() {},
  };

  // Minimal DOM harness (like tools/emu/ui_modal_tests.mjs)
  const origWinDesc = Object.getOwnPropertyDescriptor(globalThis, "window");
  const origDocDesc = Object.getOwnPropertyDescriptor(globalThis, "document");
  const makeEl = tag => {
    const listeners = new Map(), children = [], classes = new Set();
    let clsStr = "", ih = "";
    const el = {
      tagName: tag.toUpperCase(), id: "", textContent: "", src: "", scrollTop: 0, disabled: false,
      style: {}, dataset: {}, attributes: {}, children, parentNode: null,
      get parentElement() { return el.parentNode; },
      get isConnected() { let cur = el; while (cur) { if (cur === fakeBody) return true; cur = cur.parentNode; } return false; },
      get className() { return clsStr; },
      set className(v) { clsStr = String(v || ""); classes.clear(); for (const t of clsStr.split(/\s+/).filter(Boolean)) classes.add(t); },
      classList: {
        toggle(c, f) { const on = f === undefined ? !classes.has(c) : Boolean(f); if (on) classes.add(c); else classes.delete(c); clsStr = [...classes].join(" "); return on; },
        contains: c => classes.has(c),
        add: (...cs) => { for (const c of cs) classes.add(c); clsStr = [...classes].join(" "); },
        remove: (...cs) => { for (const c of cs) classes.delete(c); clsStr = [...classes].join(" "); },
      },
      get innerHTML() { return ih; },
      set innerHTML(v) { ih = String(v || ""); if (!ih) children.splice(0, children.length); },
      get firstElementChild() { return children[0] ?? null; },
      setAttribute(k, v) { el.attributes[k] = String(v); },
      append(...ns) { for (const n of ns) { const nd = typeof n === "string" ? { tagName: "#TEXT", textContent: n, children: [], parentNode: el } : n; children.push(nd); nd.parentNode = el; } },
      appendChild(n) { children.push(n); n.parentNode = el; return n; },
      querySelectorAll() { return []; },
      focus() {},
      remove() { if (!el.parentNode) return; const i = el.parentNode.children.indexOf(el); if (i >= 0) el.parentNode.children.splice(i, 1); el.parentNode = null; },
      addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(fn); },
      removeEventListener(t, fn) { listeners.get(t)?.delete(fn); },
      dispatch(t, evt = {}) { for (const fn of [...(listeners.get(t) ?? [])]) fn(evt); },
    };
    return el;
  };
  const findAll = (root, pred, out = []) => { if (!root) return out; if (pred(root)) out.push(root); for (const c of root.children ?? []) findAll(c, pred, out); return out; };
  const fakeBody = makeEl("body");
  const fakeWin = makeEl("window");
  fakeWin.dispatchEvent = () => true;
  const fakeDoc = {
    documentElement: makeEl("html"),
    body: fakeBody,
    createElement: makeEl,
    querySelector: () => null,
    getElementById: id => findAll(fakeBody, node => node.id === id)[0] ?? null,
  };
  Object.defineProperty(globalThis, "window", { value: fakeWin, configurable: true, writable: true });
  Object.defineProperty(globalThis, "document", { value: fakeDoc, configurable: true, writable: true });
  try {
    const pBelongings = M.runDomBelongings(fakeCmd);
    // Verify top equipped slots only show 武器 & 护甲 (unused 护具 removed)
    const slotLabels = findAll(fakeBody, el => el.classList?.contains("uw2-belong-equip-slot")).map(
      slot => findAll(slot, c => c.classList?.contains("uw2-slot-sub"))[0]?.textContent,
    );
    assert.deepEqual(slotLabels, ["武器", "护甲"]);
    // Initial selection is index 0 -> 匕首 (icon=0 -> disc_104.png)
    let imgs = findAll(fakeBody, el => el.tagName === "IMG");
    assert.equal(imgs.length, 1);
    assert.equal(imgs[0].src, "./assets/art/gaiden/hd/discoveries/disc_104.png");
    // Click each item row and confirm its illustration matches disc_(104 + item.icon).png
    for (let idx = 0; idx < testIds.length; idx++) {
      const rows = findAll(fakeBody, el => el.tagName === "BUTTON" && el.classList.contains("uw2-row-card"));
      rows[idx].dispatch("click", {});
      imgs = findAll(fakeBody, el => el.tagName === "IMG");
      const it = st.model.item(testIds[idx]);
      const expected = `./assets/art/gaiden/hd/discoveries/disc_${String(it.icon + 0x68).padStart(3, "0")}.png`;
      assert.equal(imgs[0]?.src, expected, `runDomBelongings row ${idx} (item ${testIds[idx]}) expected ${expected}`);
    }
    const closeBtn = findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "关闭")[0];
    closeBtn.dispatch("click", {});
    await pBelongings;
  } finally {
    if (origWinDesc) Object.defineProperty(globalThis, "window", origWinDesc); else delete globalThis.window;
    if (origDocDesc) Object.defineProperty(globalThis, "document", origDocDesc); else delete globalThis.document;
  }
});

await test("Gaiden portrait fallback resolves Miranda/Salvador saves cleanly and hides empty event slots", async () => {
  const uwManifest = JSON.parse(fs.readFileSync(path.join(assets, "art/manifest.json"), "utf8"));
  const gdManifest = JSON.parse(fs.readFileSync(path.join(assets, "art/gaiden/manifest.json"), "utf8"));
  const art = new M.ArtRegistry("./assets");
  art.manifest = uwManifest;
  art.setHdPortraits(true);
  art.setCampaignOverlay(gdManifest, "gaiden");

  // Simulate an older Gaiden save where unselected hero (#0 or #1) and unnamed event slots (#2..#4) still have portrait=0
  const st = new M.GameState(M.encodeState(worldMiranda, schema, codec), schema);
  st.setCampaign("gaiden");
  st.model.person(0).portrait = 0;
  st.model.person(1).portrait = 0;
  assert.equal(await M.getPersonPortraitSrc(art, M.personRawBytes(st.model.person(0)), { isGaiden: true, personId: 0 }), "./assets/art/gaiden/hd/portraits/portrait_130.png");
  assert.equal(await M.getPersonPortraitSrc(art, M.personRawBytes(st.model.person(1)), { isGaiden: true, personId: 1 }), "./assets/art/gaiden/hd/portraits/portrait_131.png");
  assert.equal(await M.getPersonPortraitSrc(art, M.personRawBytes(st.model.person(2)), { isGaiden: true, personId: 2 }), null);
  assert.equal(await M.getPersonPortraitSrc(art, M.personRawBytes(st.model.person(5)), { isGaiden: true, personId: 5 }), "./assets/art/hd/portraits/named/portrait_058.png");

  // Legacy KOUKAIGD.DAT import also upgrades zeroed protagonist portraits 0/1 -> 130/131
  const rawSlot = new Uint8Array(M.GAIDEN_LEGACY_SLOT_SIZE);
  const { stateBytes } = M.convertGaidenSlotBytes(rawSlot, codec, {
    personNames,
    worldMiranda,
    worldSalvador,
    baseStateMiranda: M.encodeState(worldMiranda, schema, codec),
    baseStateSalvador: M.encodeState(worldSalvador, schema, codec),
  });
  const imp = new M.GameState(stateBytes, schema);
  assert.equal(imp.model.person(0).portrait, 130);
  assert.equal(imp.model.person(1).portrait, 131);

  // Base UW2 keeps person(0) portrait=0 -> João Ferrero
  art.setCampaignOverlay(null);
  const stUw2 = new M.GameState(uw2Init, schema);
  assert.equal(await M.getPersonPortraitSrc(art, M.personRawBytes(stUw2.model.person(0)), { isGaiden: false, personId: 0 }), "./assets/art/hd/portraits/named/portrait_000.png");
});

await test("NavalBattle.desert advances linked list past loyal captains and removes disloyal ones without hanging", async () => {
  const battleData = JSON.parse(fs.readFileSync(path.join(assets, "data/battle.json"), "utf8"));
  const st = new M.GameState(uw2Init, schema);
  const m = st.model;
  const msgs = [];
  const removed = [];
  const heroFleetAddr = m.fleet(m.heroPerson().fleet).addr;
  const mockSea = {
    fleet: heroFleetAddr,
    c: {
      state: st,
      message: (id) => msgs.push(id),
      menu: { waitPrompt: async () => {} },
      sys: { rng: { random: () => 0 } },
    },
    P: { battle: battleData },
    b: { removeShip: (i) => removed.push(i) },
  };
  const nb = new M.NavalBattle(mockSea);
  nb.talkWin = async () => ({ op_win_close: async () => {} });

  // Outgunned hero fleet: [9d40] + 0x14 <= [9d42]
  nb.set16(0x9d40, 10);
  nb.set16(0x9d42, 100);
  nb.set16(0x97e0, 0x9800);
  nb.set16(0x97e0 + 4, nb.heroFleet);

  const p0 = m.heroPerson();
  const p1 = m.person(1);
  const p2 = m.person(2);
  const p3 = m.person(3);
  p1.loyalty = 80; // >= 0x28 (loyal)
  p2.loyalty = 20; // <  0x28 (disloyal)
  p3.loyalty = 60; // >= 0x28 (loyal)
  m.crewSlot(2).captain = 2;

  const nodes = [
    { ptr: 0x9800, person: p0, slot: 0, cell: 0x010, next: 0x9818 },
    { ptr: 0x9818, person: p1, slot: 1, cell: 0x020, next: 0x9830 },
    { ptr: 0x9830, person: p2, slot: 2, cell: 0x030, next: 0x9848 },
    { ptr: 0x9848, person: p3, slot: 3, cell: 0x040, next: 0 },
  ];
  for (const n of nodes) {
    nb.set16(n.ptr + 0, n.person.addr);
    nb.set16(n.ptr + 2, M.heroShipSlot(m, n.slot).addr);
    nb.set16(n.ptr + 4, n.cell);
    nb.set16(n.ptr + 8, n.next);
  }
  nb.set8(0x8e14 + 0x030, 0x85);

  await nb.desert();

  assert.deepEqual(removed, [2]);
  assert.equal(msgs.length, 1);
  assert.equal(nb.u16(0x9800 + 8), 0x9818);
  assert.equal(nb.u16(0x9818 + 8), 0x9848);
  assert.equal(nb.u16(0x9848 + 8), 0);
  assert.equal(nb.u8(0x8e14 + 0x030), 0x05);
  assert.equal(p2.role, 0);
  assert.equal(p2.fleet, 0xff);
});

console.log(`[gaiden_tests] passed=${passed} failed=${failed}`);
if (failed > 0) process.exit(1);
