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
export { StoryRunner } from "../../web/src/game/story_runner.ts";
export { ScenarioMemoryAdapter, ENV_COMMON, ENV_HERO } from "../../web/src/game/scenario_adapter.ts";
export { settleGaidenPirateTribute } from "../../web/src/game/gaiden_callbacks.ts";
export { collectTradeLogEntries, appendTradeLog, clearTradeLogsBuffer, collectAvailableCaptains } from "../../web/src/model/world_helpers.ts";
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
export { formatGaidenEndingText } from "../../web/src/game/gaiden_ending.ts";
export { addCashClamped, getCashCap } from "../../web/src/core/prefs.ts";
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
  assert.equal(stM.model.crewSlot(0).captain, 0);
  assert.equal(stS.model.globals.hero, 1);
  assert.equal(stS.model.globals.port, 4); // Algiers
  assert.equal(stS.model.person(1).portrait, 131);
  assert.equal(stS.model.crewSlot(0).captain, 1);
  // 校验 barmaids[30..33] 承载的 DS:PARTY_CREW (0..29) 与 DS:INVENTORY (0..19) 全为空槽 0xFF
  for (const st of [stM, stS]) {
    for (let i = 0; i < 30; i++) assert.equal(st.model.partyCrew(i), 0xff, `partyCrew[${i}] must be 0xff`);
    for (let i = 0; i < 20; i++) assert.equal(st.model.inventory(i), 0xff, `inventory[${i}] must be 0xff`);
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
  assert.equal(art.portraitUrl(128), "./assets/art/gaiden/portraits/portrait_128.png");
  assert.equal(art.portraitUrl(156), "./assets/art/gaiden/portraits/portrait_156.png");
  assert.equal(art.portraitUrl(4), "./assets/art/portraits/named/portrait_004.png"); // fallback to UW2
  assert.equal(art.shipUrl(25), "./assets/art/gaiden/ships/ship_25.png");
  assert.equal(art.sheetUrl("chars"), "./assets/art/gaiden/sheets/chars.png");
  assert.equal(art.sheetUrl("battle_fortress"), "./assets/art/gaiden/sheets/battle_fortress.png");
  assert.equal(art.sheetUrl("portchip_0"), "./assets/art/gaiden/sheets/portchip_0.png");
  assert.equal(art.sheet("portchip_2")?.count, 256);
  assert.equal(art.baseSheet("portchip_2")?.count, 240); // HD sheet metadata stays 16x15
  assert.equal(art.hdSheetUrl("chars"), null); // uses Gaiden pixel chars instead of UW2 HD 6-hero sheet
  assert.equal(art.duelFighter("iae4")?.url, "./assets/art/gaiden/duel/iae4.png");
  assert.equal(art.duelFighter("iae1")?.url, "./assets/art/duel/iae1.png"); // fallback to UW2 IAE1
  // Clear overlay restores pure UW2
  art.setCampaignOverlay(null);
  assert.equal(art.portraitUrl(128), null);
  assert.equal(art.hdSheetUrl("chars"), "./assets/art/hd/sheets/chars.png");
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

console.log(`[gaiden_tests] passed=${passed} failed=${failed}`);
if (failed > 0) process.exit(1);
