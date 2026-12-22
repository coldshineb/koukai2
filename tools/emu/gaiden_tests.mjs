import { readAssetJson } from "./assets.mjs";
import readWorldSeed from "./world_seed.cjs";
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
export { GameState } from "../../web/src/model/state.ts";
export { NAME_CATALOG } from "../../web/src/text/name_catalog.ts";
export { expandGaidenScriptNames } from "../../web/src/data/name_items.ts";
export { createMessageApi } from "../../web/src/text/messages.ts";
export { SaveStore } from "../../web/src/save/store.ts";
export { createEmptyBundle, createNamedSaveSlot } from "../../web/src/save/format.ts";
export { ArtRegistry } from "../../web/src/data/art_registry.ts";
export { BGM } from "../../web/src/platform/audio.ts";
export { GAIDEN_BGM } from "../../web/src/platform/bgm_tracks.ts";
export { StoryRunner } from "../../web/src/game/story/runner.ts";
export { StoryStateAccess, ENV_COMMON, ENV_HERO } from "../../web/src/game/story/adapter.ts";
export { settleGaidenPirateTribute } from "../../web/src/game/story/gaiden_callbacks.ts";
export { collectTradeLogEntries, appendTradeLog, clearTradeLogsBuffer, collectAvailableCaptains, personPortrait, heroShipSlot, fleetShipSlot } from "../../web/src/model/world_helpers.ts";
export { getWorkState, setWorkCurParam } from "../../web/src/model/story/business.ts";
export { getPersonPortraitSrc } from "../../web/src/ui/modal_base/stack.ts";
export {
  isSeaFortressType,
  isSeaFortressCore,
  fortressSpriteIndex,
  isFortressCoreProtected,
  prepareSeaFortressEnemyFleet,
  mapFortressBattleResult,
} from "../../web/src/domain/gaiden_fortress.ts";
export { introHeadingDir } from "../../web/src/game/gaiden_intro.ts";
export { buildGaidenBadEndingCardSpec, formatGaidenEndingText, runGaidenEnding } from "../../web/src/game/gaiden_ending.ts";
export { decodeUw2EndingParams } from "../../web/src/ui/ending_player/script.ts";
export { Screen } from "../../web/src/renderer/screen.ts";
export { Sys } from "../../web/src/platform/sys.ts";
export { addCashClamped, isMirandaOttomanDisguised } from "../../web/src/model/world_helpers.ts";
export {
  getGaidenActiveMissions,
  getGaidenContracts,
  getGaidenFortuneFameHint,
  formatGaidenLogEntry,
} from "../../web/src/game/gaiden_info.ts";
export { GameClock } from "../../web/src/app/clock.ts";
export { Buildings } from "../../web/src/scenes/buildings.ts";
export { ItemShop } from "../../web/src/scenes/itemshop.ts";
export { Commands } from "../../web/src/scenes/commands.ts";
export { ItemFlag } from "../../web/src/model/flags.ts";
export { Duel } from "../../web/src/scenes/duel.ts";
export { NavalBattle } from "../../web/src/scenes/battle.ts";
export { BattleState } from "../../web/src/model/battle_state.ts";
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
const names = M.NAME_CATALOG;

const worldUw2 = readWorldSeed("data/world.json");
const worldMiranda = readWorldSeed("gaiden/data/world_miranda.json");
const worldSalvador = readWorldSeed("gaiden/data/world_salvador.json");
const newState = (world, campaign) => {
  const st = M.GameState.fromCurrentState(structuredClone(world));
  if (campaign) st.setCampaign(campaign);
  return st;
};

await test("Miranda & Salvador worlds start at 1525-04-08 with clean partyCrew/inventory/portraits", () => {
  const stM = newState(worldMiranda, "gaiden");
  const stS = newState(worldSalvador, "gaiden");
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
    for (let i = 0; i < 30; i++) assert.equal(st.model.partyCrew(i), null, `partyCrew[${i}] must be null`);
    for (let i = 0; i < 20; i++) assert.equal(st.model.inventory(i), null, `inventory[${i}] must be null`);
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

await test("Gaiden world has nobles[20..21], Sea Fortress ships[65..71] & shipTypes[25..31]", () => {
  const st = newState(worldMiranda, "gaiden");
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
  // Extra party crew slots 20..29
  st.model.setPartyCrew(25, 42);
  assert.equal(st.model.partyCrew(25), 42);
});

await test("SaveStore dual-campaign roundtrip preserves Gaiden campaign & named state without affecting UW2", async () => {
  const store = new M.SaveStore(M.createEmptyBundle(0));
  let disk = null;
  globalThis.uw2Storage = { readSaves: () => disk, writeSaves: json => { disk = json; } };
  try {
    // Slot 0: UW2 save
    await store.saveNamed(0, newState(worldUw2).captureNamedState());
    assert.equal(store.loadNamed(0).campaign, "uw2");
    // Slot 1: Gaiden Salvador save with mutated rank, story tribute & Sea Fortress state
    const st = newState(worldSalvador, "gaiden");
    st.model.heroData(1).rank = 2;
    st.model.runtime.story.hero.values["salvador.tributeTotal"] = 85;
    await store.saveNamed(1, st.captureNamedState());
    assert.equal(store.loadNamed(1).campaign, "gaiden");
    assert.equal(store.getSlot(1).summary.campaign, "gaiden");
    assert.equal(store.getSlot(1).summary.year, 1525);
    assert.equal(store.getSlot(1).summary.dateStr, "1525-04-08");
    const st2 = M.GameState.fromCurrentState(store.loadNamed(1));
    assert.deepEqual(st2.captureNamedState(),st.captureNamedState());
    assert.equal(st2.model.heroData(1).rank, 2);
    assert.equal(st2.model.runtime.story.hero.values["salvador.tributeTotal"], 85);
    assert.equal(st2.model.shipType(25).durability, 100);
    // Legacy Gaiden saves carrying retired runtime.gaiden keys still load cleanly
    const legacySnap = structuredClone(st.captureNamedState());
    legacySnap.runtime.gaiden.tributeTotal = 40;
    legacySnap.runtime.gaiden.pirateRank = 1;
    legacySnap.runtime.gaiden.wolfGunpowderFlag = 1;
    legacySnap.runtime.gaiden.endingReadyFlag = 0;
    const stLegacy = M.GameState.fromCurrentState(legacySnap);
    assert.deepEqual(Object.keys(stLegacy.captureNamedState().runtime.gaiden), ["personNameIndices"]);
  } finally { delete globalThis.uw2Storage; }
});

await test("ArtRegistry campaign overlay switches portraits, Sea Fortress, and chars cleanly", () => {
  const uwManifest = JSON.parse(fs.readFileSync(path.join(assets, "art/manifest.json"), "utf8"));
  const gdManifest = JSON.parse(fs.readFileSync(path.join(assets, "art/gaiden/manifest.json"), "utf8"));
  const art = new M.ArtRegistry("./assets");
  art.manifest = uwManifest;
  // Base UW2 mode
  assert.equal(art.portraitUrl(128), null);
  assert.equal(art.shipUrl(25), null);
  assert.equal(art.sheetUrl("chars"), "./assets/art/sheets/chars.png");
  // Enable Gaiden overlay
  art.setCampaignOverlay(gdManifest, "gaiden");
  assert.equal(art.portraitUrl(128), "./assets/art/gaiden/portraits/portrait_128.png");
  assert.equal(art.portraitUrl(156), "./assets/art/gaiden/portraits/portrait_156.png");
  assert.equal(art.portraitUrl(4), "./assets/art/portraits/named/portrait_004.png"); // fallback to UW2 
  assert.equal(art.shipUrl(25), "./assets/art/gaiden/ships/ship_25.png");
  assert.equal(art.sheetUrl("chars"), "./assets/art/gaiden/sheets/chars.png");
  assert.equal(art.sheetUrl("battle_fortress"), "./assets/art/gaiden/sheets/battle_fortress.png");
  assert.equal(art.sheetNormalUrl("chars"), "./assets/art/gaiden/sheets/chars_nrm.png");
  assert.ok(fs.existsSync(path.join(assets, "art/gaiden/sheets/chars.png")), "Missing gaiden chars.png");
  assert.ok(fs.existsSync(path.join(assets, "art/gaiden/sheets/chars_nrm.png")), "Missing gaiden chars_nrm.png");
  // Clear overlay restores pure UW2
  art.setCampaignOverlay(null);
  assert.equal(art.portraitUrl(128), null);
  assert.equal(art.sheetUrl("chars"), "./assets/art/sheets/chars.png");
});

await test("ArtRegistry resolves UW2 named, Gaiden overlay, and kaoParts assets & all files exist", () => {
  const uwManifest = JSON.parse(fs.readFileSync(path.join(assets, "art/manifest.json"), "utf8"));
  const gdManifest = JSON.parse(fs.readFileSync(path.join(assets, "art/gaiden/manifest.json"), "utf8"));
  const art = new M.ArtRegistry("./assets");
  art.manifest = uwManifest;
  assert.equal(art.portraitUrl(0), "./assets/art/portraits/named/portrait_000.png");
  assert.equal(art.kaoPartSheet("a")?.path, "portraits/parts/part_a.png");
  assert.equal(art.gaidenPortraitUrl(130), "./assets/art/gaiden/portraits/portrait_130.png");
  art.setCampaignOverlay(gdManifest, "gaiden");
  assert.equal(art.portraitUrl(130), "./assets/art/gaiden/portraits/portrait_130.png");
  assert.equal(art.portraitUrl(4), "./assets/art/portraits/named/portrait_004.png");
  // Verify all 128 UW2 portraits, 30 Gaiden portraits, and 5 kaoPart sheets exist on disk
  for (let i = 0; i < 128; i++) {
    const p = path.join(assets, `art/portraits/named/portrait_${String(i).padStart(3, "0")}.png`);
    assert.ok(fs.existsSync(p), `Missing UW2 portrait: ${p}`);
  }
  for (const k of Object.keys(gdManifest.portraits)) {
    const p = path.join(assets, "art/gaiden", gdManifest.portraits[k].path);
    assert.ok(fs.existsSync(p), `Missing Gaiden portrait: ${p}`);
  }
  for (const k of ["a", "b", "c", "d", "e"]) {
    const p = path.join(assets, `art/portraits/parts/part_${k}.png`);
    assert.ok(fs.existsSync(p), `Missing kaoPart sheet: ${p}`);
  }

  // Verify all illustration PNGs (interiors, graph events, UW2/Gaiden events, endings, backgrounds) resolve and exist on disk
  const assetDiskPath = (url) => path.join(assets, String(url || "").replace(/^\.\/assets\//, ""));
  art.setCampaignOverlay(null);
  for (let i = 0; i < 16; i++) {
    const url = art.buildingUrl(i);
    assert.ok(url && url.endsWith(".png") && fs.existsSync(assetDiskPath(url)), `Missing building: ${url}`);
    assert.equal(art.graphUrl("GRAPH.DAT", 6 + i), url);
  }
  for (const idx of [24, 53, 54, 55, 56, 57, 58, 59, 61, 63, 64]) {
    const url = art.graphUrl("GRAPH.DAT", idx);
    assert.ok(url && url.includes("/graph/") && fs.existsSync(assetDiskPath(url)), `Missing graph #${idx}: ${url}`);
  }
  for (let h = 0; h <= 6; h++) {
    const arr = uwManifest.events[`event${h}`] ?? [];
    for (let i = 0; i < arr.length; i++) {
      const url = art.eventUrl(h, i);
      assert.ok(url && url.includes("/events/") && fs.existsSync(assetDiskPath(url)), `Missing UW2 event ${h}:${i}: ${url}`);
    }
  }
  for (const idx of [0, 1, 2, 3, 4, 5, 6, 7, 10, 11, 15, 16, 23, 30, 37, 38, 45, 46, 56]) {
    const url = art.endingUrl(idx);
    assert.ok(url && url.includes("/ending/") && fs.existsSync(assetDiskPath(url)), `Missing ending #${idx}: ${url}`);
  }
  art.setCampaignOverlay(gdManifest, "gaiden");
  for (let i = 0; i < 12; i++) {
    const url = art.eventUrl(0, i);
    assert.ok(url && url.includes("/gaiden/events/") && fs.existsSync(assetDiskPath(url)), `Missing Gaiden event #${i}: ${url}`);
  }
  for (const bgKey of ["ending_cliff", "ending_genoa_home", "ending_ceuta_tavern"]) {
    const bgUrl = art.backgroundUrl(bgKey);
    assert.ok(bgUrl && bgUrl.includes("/gaiden/backgrounds/") && fs.existsSync(assetDiskPath(bgUrl)), `Missing Gaiden bg ${bgKey}: ${bgUrl}`);
  }
});

await test("Gaiden BGM overlay maps all 14 tracks & every referenced MP3 exists on disk", async () => {
  const bgmGaiden = M.GAIDEN_BGM;
  assert.equal(Object.keys(bgmGaiden.songs).length, 14);
  for (const [id, rel] of Object.entries(bgmGaiden.songs)) {
    const full = path.join(ROOT, "web/bgm", rel);
    assert.ok(fs.existsSync(full), `Missing BGM track ${id}: ${full}`);
  }
  for (const packName of ["ps1", "pc98"]) {
    for (const [id, rel] of Object.entries(bgmGaiden.packs[packName])) {
      const full = path.join(ROOT, "web/bgm", rel);
      assert.ok(fs.existsSync(full), `Missing Gaiden ${packName} track ${id}: ${full}`);
    }
  }
  // Verify hot-switching BGM pack in Gaiden keeps the same Gaiden track ID (never remaps via UW2_TO_GAIDEN_SONG)
  const bgm = new M.BGM("");
  const played = [];
  bgm.playFile = async (f) => { played.push(f); bgm.cur = f; };
  bgm.setCampaignOverlay(bgmGaiden);
  await bgm.playGaidenSong(10);
  assert.equal(bgm.song, 10);
  await bgm.setPack("pc98");
  assert.equal(bgm.song, 10);
  assert.equal(played.at(-1), "pc98/pc98_42.mp3");
  await bgm.setPack("ps1");
  assert.equal(bgm.song, 10);
  assert.equal(played.at(-1), "ps1_10.mp3");
  await bgm.setPack("cd30");
  assert.equal(bgm.song, 10);
  assert.equal(played.at(-1), "cd30/cd30_11.mp3");
  // Genoa (UW2 10 -> Gaiden 5) & Algiers (UW2 11 -> Gaiden 5) both play Empty Eyes across CD30, PS1 & PC-98
  await bgm.setPack("cd30");
  await bgm.playSong(10);
  assert.equal(bgm.song, 5);
  assert.equal(played.at(-1), "cd30/cd30_06.mp3");
  await bgm.setPack("ps1");
  assert.equal(bgm.song, 5);
  assert.equal(played.at(-1), "ps1_16.mp3");
  await bgm.setPack("pc98");
  assert.equal(bgm.song, 5);
  assert.equal(played.at(-1), "pc98/pc98_36.mp3");
  await bgm.setPack("cd30");
  await bgm.playSong(11);
  assert.equal(bgm.song, 5);
  assert.equal(played.at(-1), "cd30/cd30_06.mp3");
  await bgm.setPack("ps1");
  assert.equal(bgm.song, 5);
  assert.equal(played.at(-1), "ps1_16.mp3");
  await bgm.setPack("pc98");
  assert.equal(bgm.song, 5);
  assert.equal(played.at(-1), "pc98/pc98_36.mp3");
  assert.ok(fs.existsSync(path.join(assets, "gaiden/video/open.webm")), "Missing open.webm");
});

await test("Gaiden lifted stories (story0..2), colony, intro_data, ending_data are valid", () => {
  for (let i = 0; i < 3; i++) {
    const doc = readAssetJson(path.join(assets, `gaiden/scenario/story${i}.json`));
    assert.equal(doc.format, "uw2-story-v3");
    assert.equal(doc.campaign, "gaiden");
  }
  const colony = JSON.parse(fs.readFileSync(path.join(assets, "gaiden/text/colony.json"), "utf8"));
  assert.equal(colony.length, 100);
  assert.equal(colony[0].icon, 57);
  assert.ok(colony[0].description.length > 5);
  const intro = JSON.parse(fs.readFileSync(path.join(assets, "gaiden/data/intro_data.json"), "utf8"));
  assert.equal(intro.miranda.genoaApproach.outboundLeg.length, 5);
  assert.equal(intro.miranda.genoaApproach.arrivalLeg.length, 6);
  assert.equal(intro.salvador.pursuit.course.length, 8);
  assert.ok(intro.miranda.genoaStreet.dialog.some(d => d.speaker === "米兰达" && d.portrait === 130));
  assert.ok(intro.miranda.genoaApproach.midSeaDialog.some(d => d.speaker === "弗里奥" && d.portrait === 152));
  assert.ok(intro.salvador.pursuit.boardingDialog.some(d => d.speaker === "萨尔瓦多" && d.portrait === 131));
  assert.ok(intro.salvador.pursuit.boardingDialog.some(d => d.portrait === 133));
  const ending = JSON.parse(fs.readFileSync(path.join(assets, "gaiden/data/ending_data.json"), "utf8"));
  assert.ok(ending.miranda.letter.lines.length >= 30);
  assert.ok(ending.salvador.wantedPoster.dialog.length >= 15);
});

// ---- Phase 3: StoryRunner, ScenarioAdapter & Gaiden Callbacks ----
const story0 = readAssetJson(path.join(assets, "gaiden/scenario/story0.json"));
const story1 = readAssetJson(path.join(assets, "gaiden/scenario/story1.json"));
const story2 = readAssetJson(path.join(assets, "gaiden/scenario/story2.json"));
const scriptNames = M.expandGaidenScriptNames(JSON.parse(fs.readFileSync(path.join(assets, "gaiden/data/script_names.json"), "utf8")));
const colonyGaiden = JSON.parse(fs.readFileSync(path.join(assets, "gaiden/text/colony.json"), "utf8"));

function makeGaidenRunner(worldJson) {
  const st = newState(worldJson, "gaiden");
  const log = { texts: [], faces: [], songs: [], duels: [], endings: [], sleeps: [], buildings: [] };
  const ctx = {
    state: st,
    names,
    rt: { year: 24, month: 4, day: 8, time: 0 },
    gaidenAssets: { scriptNames },
    portAssets: { colony: colonyGaiden },
    launchSeaFortressBattle: async () => 0,
  };
  const host = {
    openWindow() {},
    async closeWindow() {},
    clearWindowText() {},
    selectWindow() {},
    drawFace(id) { log.faces.push(id); },
    showText(t) { log.texts.push(t); },
    async waitKey() {},
    async selectMenu() { return 0; },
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
  const mem = new M.StoryStateAccess(ctx, m => warns.push(m));
  const runner = new M.StoryRunner(ctx, mem, host, m => warns.push(m));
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
  const gAddr = mem.select("gaidenNames",60,"givenNameIdx");
  const fAddr = mem.select("gaidenNames",60,"familyNameIdx");
  mem.writeProperty(gAddr, 117);
  mem.writeProperty(fAddr, 116);
  assert.equal(mem.readProperty(gAddr), 117);
  assert.equal(mem.readProperty(fAddr), 116);
  assert.equal(st.model.person(60).givenName, scriptNames.persons[117].given);
  assert.equal(st.model.person(60).familyName, scriptNames.persons[116].family);
  // Goods name kind=19 -> $r01 UTF-8 expansion
  const ptr = mem.select("goodsText",2,"name"); // 胡椒
  runner.writeValue("local.goodsName", ptr);
  assert.equal(runner.expandText("请运送{{name:local.goodsName}}！"), "请运送胡椒！");
  // globals.heroGivenName kind=2, field=100
  const hPtr = mem.select("persons",st.model.globals.hero,"givenName");
  runner.writeValue("local.heroName", hPtr);
  assert.equal(runner.expandText("你好，{{name:local.heroName}}"), "你好，米兰达");
});

await test("Phase 3: Salvador d9(2,0) Pirate Tribute + 32-bit var math (no 16-bit overflow!)", async () => {
  const { st, runner } = makeGaidenRunner(worldSalvador);
  runner.env = M.ENV_HERO;
  runner.doc = story2;
  // Start with 800,000 gold (80金块) -> tribute = 40金块 (400,000 gold!) -> Rank 1 (战士, >=30)
  st.model.globals.money = 800000;
  const r1 = M.settleGaidenPirateTribute(st.model,0);
  runner.writeValue("salvador.tributePayment",r1.paid);
  assert.equal(r1.paid, 40);
  assert.equal(r1.total, 40);
  assert.equal(r1.rank, 1);
  assert.equal(r1.remaining, 40); // 80 - 40
  assert.equal(st.model.heroData(1).rank, 1);
  // Execute exact story2 ch4 s0 deduction sequence: v41 * 100 * 100 -> money_sub(41)
  runner.writeValue("salvador.tributePayment", runner.readNumber("salvador.tributePayment") * 100);
  runner.writeValue("salvador.tributePayment", runner.readNumber("salvador.tributePayment") * 100);
  assert.equal(runner.readNumber("salvador.tributePayment"), 400000, "32-bit var must hold 400,000 without 16-bit wrap!");
  // Simulate money_sub
  st.model.globals.money -= runner.readNumber("salvador.tributePayment");
  assert.equal(st.model.globals.money, 400000);
  // Second tribute with 3,600,000 gold -> paid=180 -> total=220 -> Rank 3 (英雄, >=200)
  st.model.globals.money = 3600000;
  const r2 = M.settleGaidenPirateTribute(st.model,r1.total);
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
  runner.writeValue("contractQuantity",50);
  runner.writeValue("contractDurationMonths",2);
  // Execute mini synthetic handler covering d9(0,2), d9(0,3), d9(0,4), d9(2,2), d9(4,0), discard_item
  runner.handler = {
    steps: [
      { op:"choose_regional_trade_good", region:0, selectionResult:"local.selection", goodsResult:"contractSubject" },
      { op:"read_regional_sell_price", region:0, goods:{variableValue:"contractSubject"}, result:"local.marketPrice" },
      { op:"guild_job_prompt", prompt:"transportOffer", goods:{variableValue:"contractSubject"}, quantity:{variableValue:"contractQuantity"}, months:{variableValue:"contractDurationMonths"}, destination:{selection:{collection:"ports",index:4,property:"name"}} },
      { op:"sea_fortress_battle", result:"local.fortressOutcome" },
      { op:"check_harbor_on_exit" },
      { op: "discard_item" },
    ],
  };
  // Fill all 20 inventory slots so discard_item clears slot 19
  for (let i = 0; i < 20; i++) st.model.setInventory(i, i + 1);
  ctx.launchSeaFortressBattle = async () => 2; // test retreat code = 2
  await runner.runHandler(story0, M.ENV_COMMON);
  assert.ok(runner.readNumber("contractSubject") < 46, "d9(0,2) picked valid goods ID");
  assert.ok(runner.readNumber("local.marketPrice") > 0, "d9(0,3) looked up positive sell price");
  assert.ok(log.texts.some(t => t.includes("2个月以内") && t.includes("50箱")), `d9(0,4) formatted prompt: ${log.texts}`);
  assert.equal(runner.readNumber("local.fortressOutcome"), 2, "d9(2,2) wrote Sea Fortress outcome into v49");
  assert.equal(ctx.gaidenForceHarborCheck, true, "d9(4,0) set harbor departure check flag");
  assert.equal(st.model.inventory(19), null, "discard_item freed full inventory slot");
});

// ---- Phase 4: Sea Fortress, Duelists, Waypoints, Endings & Prefs ----
await test("Phase 4: Sea Fortress 7-part fleet, core immunity until all 6 turrets destroyed & result map", () => {
  const { st } = makeGaidenRunner(worldSalvador);
  const m = st.model;
  M.prepareSeaFortressEnemyFleet(m, 60);
  const fl = m.fleet(m.person(60).fleet);
  const combat = new M.BattleState(), baseB = 11;
  combat.fleet(2).flagshipId = baseB;
  for (let i = 0; i < 7; i++) {
    const ship = combat.ship(baseB + i);
    ship.slotRef = M.fleetShipSlot(fl, i).ref;
    ship.nextShipId = i < 6 ? baseB + i + 1 : 0;
    ship.affiliation = (1 << 4) | i;
  }
  const mockBattle = { m, combat };
  // All 7 parts alive -> core (B0) is protected; turrets (B1..B6) are NOT protected
  assert.equal(M.isFortressCoreProtected(mockBattle, baseB), true);
  assert.equal(M.isFortressCoreProtected(mockBattle, baseB + 1), false);
  // Destroy 5 turrets -> 1 turret left -> core STILL protected
  for (let i = 1; i <= 5; i++) {
    M.fleetShipSlot(fl, i).durability = 0;
  }
  assert.equal(M.isFortressCoreProtected(mockBattle, baseB), true);
  // Destroy 6th turret -> only core remains -> core NOW vulnerable!
  M.fleetShipSlot(fl, 6).durability = 0;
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

await test("Phase 4: Miranda auto-sailing waypoints arrive at Genoa (~230,322) & ending formatter works", () => {
  const intro = JSON.parse(fs.readFileSync(path.join(assets, "gaiden/data/intro_data.json"), "utf8"));
  // 与序章播放器相同：具名航向，每步 1/8 格
  const DX = [0, 1, 1, 1, 0, -1, -1, -1], DY = [-1, -1, 0, 1, 1, 1, 0, -1];
  const sail = (x, y, leg) => { for (const { heading, steps } of leg) { const d = M.introHeadingDir(heading); x += DX[d] * steps / 8; y += DY[d] * steps / 8; } return { x, y }; };
  const p1 = sail(intro.miranda.genoaApproach.start.x, intro.miranda.genoaApproach.start.y, intro.miranda.genoaApproach.outboundLeg);
  const p2 = sail(p1.x, p1.y, intro.miranda.genoaApproach.arrivalLeg);
  assert.ok(Math.abs(p2.x - 230) <= 2 && Math.abs(p2.y - 322) <= 2, `Miranda should arrive near Genoa (230,322), got (${p2.x},${p2.y})`);
  const ending = JSON.parse(fs.readFileSync(path.join(assets, "gaiden/data/ending_data.json"), "utf8"));
  const formatted = M.formatGaidenEndingText(ending.badEndings.defeat.template, 1525, 6, 15, "萨尔瓦多", "雷斯");
  assert.ok(formatted.includes("1525年6月15日") && formatted.includes("萨尔瓦多·雷斯"), `Formatted bad ending: ${formatted}`);
});

await test("Phase 4: Gaiden uses fixed cash, full logs and captain eligibility without prefs", () => {
  const { st } = makeGaidenRunner(worldMiranda);
  assert.equal(M.addCashClamped(1_000_000_000, 500_000_000), 1_500_000_000);
  assert.equal(M.addCashClamped(1_900_000_000, 500_000_000), 2_000_000_000);
  M.clearTradeLogsBuffer(st.model);
  for (let i = 0; i < 55; i++) {
    M.appendTradeLog(st.model, { year: 24, month: 4, day: 8 }, 60, i, 0, 0);
  }
  assert.equal(M.collectTradeLogEntries(st.model).length, 55);
  for (let s = 0; s < 10; s++) {
    st.model.fleet(0).shipSlot(s).flags = 0;
    st.model.crewSlot(s).captain = 0; // the empty slot must not reserve Miranda
  }
  assert.ok(M.collectAvailableCaptains(st.model).includes(0));

});

await test("Phase 5: GlobalsView daysAtSea/windCur/stormCooldown & ship_name '南风'/'胜利者' encoding", async () => {
  const { ctx, st, runner } = makeGaidenRunner(worldMiranda);
  const g = st.model.globals;
  g.daysAtSea = 0;
  assert.equal(g.daysAtSea, 0);
  assert.equal(g.daysAtSea <= 0x1e, true, "Day 0 at sea must block ratsStart()");
  g.daysAtSea = 35;
  assert.equal(g.daysAtSea, 35);
  g.windCur = 0x25;
  assert.equal(g.windCur, 0x25);
  g.stormCooldown = 12;
  assert.equal(g.stormCooldown, 12);

  // StoryRunner ship_name 直接把展开后的文本写成船名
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
  assert.equal(ship0.name, "南风");
  assert.equal(ship1.name, "胜利者");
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
  const ctr = M.getGaidenContracts(m);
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
  // 1. Gaiden CD tracks 0..13 only; 21/22 are SFX.
  const bgmGaiden = M.GAIDEN_BGM;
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
  // Simulate a stale non-zero contract kind after a canceled job interaction.
  st.model.runtime.story.common.values.contractKind = 3;
  assert.equal(M.getWorkState(m).curKind, 3);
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
  mem.progress(M.ENV_COMMON).values.eventHandled = 1;
  assert.equal(M.getWorkState(m).commonEvent, 1);
  mem.clearEvent(M.ENV_COMMON);
  assert.equal(M.getWorkState(m).commonEvent, 0);

  // 3. ending scripts & Gaiden ending assets integrity (zero DOS framebuffer)
  const uwScriptsRaw = fs.readFileSync(path.join(assets, "data/ending_scripts.json"), "utf8");
  assert.ok(!/[\uE000-\uF8FF]/.test(uwScriptsRaw), "ending_scripts.json must have zero PUA characters");
  const uwScripts = JSON.parse(uwScriptsRaw);
  assert.equal(uwScripts.heroes.length, 6, "ending_scripts.json must contain all 6 heroes");
  assert.equal(uwScripts.epilogueLines.length, 17, "ending_scripts.json must contain 17 epilogue lines");
  assert.equal(uwScripts.speakers.length, 21, "speakers must map all 21 ending faces");
  assert.equal(uwScripts.rank9.lines.length, 4, "rank9 must have 4 prologue dialogue lines");

  const ending = JSON.parse(fs.readFileSync(path.join(assets, "gaiden/data/ending_data.json"), "utf8"));
  assert.equal(ending.miranda.home.dialog[1].portrait, 152, "Furio portrait must be 152 (0x98)");
  assert.equal(ending.miranda.letter.lines.length, 47, "Miranda letter must have exact 47 (0x2f) lines");
  assert.deepEqual(ending.miranda.letter.changeArt, { afterLine: 26, eventArt: 9 });
  assert.equal(ending.miranda.letter.lines[ending.miranda.letter.changeArt.afterLine], "", "Letter cue uses the original blank line");
  assert.equal([ending.salvador.tavernIntroduction, ending.salvador.wantedPoster.dialog, ending.salvador.posterCloseUp.dialog].flat().filter(d => d.kind === "line").length, 21, "Salvador ending dialog must have all 21 lines");
  assert.equal(ending.uiTilesHex, undefined, "DOS uiTilesHex must be removed");
  assert.equal(ending.wallpaperHex, undefined, "DOS wallpaperHex must be removed");
  for (const rel of ["events/event_08.png", "events/event_09.png", "events/event_10.png", "events/event_11.png", "backgrounds/ending_genoa_home.png", "backgrounds/ending_ceuta_tavern.png", "backgrounds/end_logo.svg", "portraits/portrait_152.png"]) {
    assert.ok(fs.existsSync(path.join(assets, "art/gaiden", rel)), `Missing ending art: ${rel}`);
  }

  // 结局参数：缺少的名字用主角默认名
  assert.deepEqual(M.decodeUw2EndingParams({ hero: 0 }), { hero: 0, isRank9: false, nation: 0, givenName: "约翰", familyName: "法雷尔", valid: true });
  assert.deepEqual(M.decodeUw2EndingParams({ hero: 2, isRank9: true, nation: 3, givenName: "Joao" }), { hero: 2, isRank9: true, nation: 3, givenName: "Joao", familyName: "斯宾诺拉", valid: true });

  const scr = new M.Screen(null);
  const sys = new M.Sys({ poll: async () => {} });
  sys.timer.get = function () { if (this.count) this.count--; return this.count; };   // 测试里按调用次数走表，不等真实时间

  // 4. Gaiden bad ending modern story-card parity & victory dispatch
  const stSpec = newState(worldMiranda, "gaiden");
  const cardCtx = {
    state: stSpec,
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

  // Modern UI intercepts bad ending via showStoryCard and victory via runGaidenVictoryEnding
  const shownCards = [];
  const victoryCalls = [];
  const modernSongs = [];
  let fadedOut = 0;
  const modernCtx = {
    scr,
    sys,
    state: stSpec,
    rt: { year: 24, month: 3, day: 7 },
    gaidenAssets: { endingData: ending },
    bgm: {
      playGaidenSong: s => modernSongs.push(s),
      fadeOut: () => { fadedOut++; },
    },
    ui: {
      stage: { clearStage() {}, hideAllHuds() {} },
      primitives: {
        showStoryCard: async (buildSpec, opts) => {
          shownCards.push({ spec: buildSpec(), opts });
          return true;
        },
      },
      workbenches: {
        runGaidenVictoryEnding: async (code, heroId) => {
          victoryCalls.push({ code, heroId });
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

  await M.runGaidenEnding(modernCtx, 2, 1);
  assert.deepEqual(victoryCalls, [{ code: 2, heroId: 1 }]);
});

await test("Phase 7: Gaiden ItemShop (Genoa [9,21,58]), UTF-8 item descriptions & itemInfo/itemInfoLines for all 100 items", () => {
  const st = newState(worldMiranda, "gaiden");

  const itemMesGaiden = JSON.parse(fs.readFileSync(path.join(assets, "gaiden/text/item_mes.json"), "utf8"));

  const scr = { wideRenderer: () => {}, dirty: true };
  const textOut = { puts() {} };
  const { menuItems, printf, composeText } = M.createMessageApi([], textOut);
  const c = {
    state: st,
    names,
    scr,
    textOut,
    rt: { year: 24, month: 3, day: 7, time: 32 },
    menuItems,
    printf,
    composeText,
    portAssets: { itemMes: itemMesGaiden },
  };
  const b = new M.Buildings({ c, P: {} });
  const shop = new M.ItemShop(b);

  // Miranda opens at Genoa (port=8, time=32 -> 3 items: 9 短弯刀, 21 六分仪, 58 天鹅绒大氅)
  assert.deepEqual(shop.shopItems(), [9, 21, 58]);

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
  const baseArt = JSON.parse(fs.readFileSync(path.join(assets, "art/manifest.json"), "utf8"));
  const gaidenArt = JSON.parse(fs.readFileSync(path.join(assets, "art/gaiden/manifest.json"), "utf8"));

  const reg = new M.ArtRegistry("assets");
  reg.manifest = baseArt;
  reg.setCampaignOverlay(gaidenArt, "gaiden");
  // 单挑改为立绘对峙后，美术清单里不再有单挑精灵图
  assert.equal(baseArt.duel, undefined);
  assert.equal(gaidenArt.duel, undefined);
  assert.equal(reg.backgroundUrl("ending_cliff"), "assets/art/gaiden/backgrounds/ending_cliff.png");
  assert.equal(reg.portraitUrl(152), "assets/art/gaiden/portraits/portrait_152.png");
  assert.equal(reg.portraitUrl(152, false), "assets/art/gaiden/portraits/portrait_152.png");

  const st = newState(worldMiranda, "gaiden");
  const d = new M.Duel({ state: st, art: reg }, {});
  const gil = st.model.person(60);
  gil.portrait = 0x87; // story1 ch12 s7 [111] sets person[60].portrait = 135 (基尔) before duel
  assert.equal(gil.portrait & 0xff, 0x87);
  d.configure(st.model.heroPerson(), gil, 0, 100);

  st.model.globals.port = null;
  assert.equal(d.duelBgMode(), "cliff");
  assert.equal(d.isAtSea(), false);

  st.model.globals.port = 8;
  assert.equal(d.duelBgMode(), "port");
  assert.equal(d.isAtSea(), false);

  st.model.globals.port = null;
  d.configure(st.model.heroPerson(), st.model.person(1), 0, 100);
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
    showText(t) { events.push(["text", t]); },
    async showBlackoutText(t) { events.push(["blackoutText", t]); },
    closeAllPictures() { events.push(["closePics"]); },
    async waitKey() {},
    async selectMenu() { return 0; },
    async confirmYesNo() { return true; },
    playMusic() {},
    playGaidenMusic() {},
    async showPicture(pic) { events.push(["pic", pic]); },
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
  const mem2 = new M.StoryStateAccess(runner.c, m => warns.push(m));
  const r2 = new M.StoryRunner(runner.c, mem2, customHost, m => warns.push(m));
  st2.model.globals.port = null;
  st2.model.globals.lastPort = null;
  const mockDoc = {
    id: "test",
    campaign: "gaiden",
    chapters: [{
      sections: [{
        handlers: [{
          steps: [
            { op: "say", win: 2, face: 53925, text: "全16位头像" },
            { op: "screen_op", mode: 0 },
            { op: "say", text: "在山崖上" },
            { op:"refresh_port_building", building:1 },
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
  assert.equal(st2.model.globals.port, null, "Expected gd_call(3,1) at sea to refresh building art without mutating g.port into a port");
  assert.equal(warns.length, 0, `Unexpected warnings: ${warns}`);
});

await test("Gaiden SNR0 ch3 sec0 courier delivery (Naples -> Venice -> Naples) sets F1=1 and pays reward", async () => {
  const story0 = readAssetJson(path.join(assets, "gaiden/scenario/story0.json"));
  const { st, runner, log } = makeGaidenRunner(worldMiranda);
  const startMoney = st.model.globals.money;
  // Setup active letter delivery: origin Naples (#12), target Venice (#13), reward 700, fame 50, deadline future
  st.model.globals.commonChap = 3;
  st.model.globals.commonSec = 0;
  runner.env = M.ENV_COMMON;
  runner.writeValue("contractOriginPort", 12);
  runner.writeValue("contractDestination", 13);
  runner.writeValue("contractReward", 700);
  runner.writeValue("contractFameReward", 50);
  const rt = runner.c.rt;
  runner.writeValue("contractDeadline", (rt.year * 12 + rt.month + 1) * 30 + rt.day);
  runner.writeFlag("chapter.completedOnTime", false);
  runner.writeFlag("chapter.completedLate", false);

  // 1) Arrive at Venice (#13) guild (building 6): should deliver letter and set F1=1
  st.model.globals.port = 13;
  runner.chap = 3;
  runner.sec = 0;
  assert.equal(runner.matchTrigger(story0, M.ENV_COMMON, 13, 6), true);
  const retVenice = await runner.runHandler(story0, M.ENV_COMMON);
  assert.equal(retVenice, 0, "Venice courier delivery should return 0 to intercept guild menu");
  assert.equal(runner.readFlag("chapter.completedOnTime"), true, "Venice delivery should set F1=1");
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
  assert.equal(runner.readFlag("chapter.completedOnTime"), false, "Completing courier mission should clear common flags");
});

await test("Gaiden & UW2 item/belongings art mapping (0x68 vs 0x55), itemEntry drawing & runDomBelongings", async () => {
  const uwManifest = JSON.parse(fs.readFileSync(path.join(assets, "art/manifest.json"), "utf8"));
  const gdManifest = JSON.parse(fs.readFileSync(path.join(assets, "art/gaiden/manifest.json"), "utf8"));
  const gdColony = JSON.parse(fs.readFileSync(path.join(assets, "gaiden/text/colony.json"), "utf8"));
  const itemMesGaiden = JSON.parse(fs.readFileSync(path.join(assets, "gaiden/text/item_mes.json"), "utf8"));


  assert.equal(gdManifest.itemIconOffset, 104, "art/gaiden/manifest.json must declare itemIconOffset=104 (0x68)");

  const art = new M.ArtRegistry("./assets");
  art.manifest = uwManifest;

  // 1) UW2 base mode uses +0x55 (85) -> discoveries pool
  assert.equal(art.itemIconOffset(), 0x55);
  assert.equal(art.itemUrl(0), "./assets/art/discoveries/disc_085.png");
  for (let i = 0; i < 128; i++) {
    const fn = `disc_${String(i).padStart(3, "0")}.png`;
    const diskPath = path.join(assets, `art/discoveries/${fn}`);
    assert.ok(fs.existsSync(diskPath), `Missing UW2 discovery PNG ${fn}`);
    assert.ok(fs.statSync(diskPath).size > 1024, `UW2 PNG ${fn} unexpectedly small`);
  }
  for (let i = 0; i < worldUw2.tables.items.length; i++) {
    const it = worldUw2.tables.items[i];
    const url = art.itemUrl(it.icon);
    const expectedIdx = String(it.icon + 0x55).padStart(3, "0");
    assert.equal(url, `./assets/art/discoveries/disc_${expectedIdx}.png`, `UW2 item[${i}] (${it.name}) mismatch`);
    assert.ok(fs.existsSync(path.join(assets, `art/discoveries/disc_${expectedIdx}.png`)), `Missing UW2 item PNG disc_${expectedIdx}.png`);
  }

  // 2) Gaiden overlay uses +0x68 (104), fixing 匕首=disc_104 instead of disc_085 (penguin)
  art.setCampaignOverlay(gdManifest, "gaiden");
  assert.equal(art.itemIconOffset(), 0x68);
  assert.equal(art.itemUrl(0), "./assets/art/gaiden/discoveries/disc_104.png");
  assert.notEqual(art.itemUrl(0), "./assets/art/discoveries/disc_085.png");
  for (const k of Object.keys(gdManifest.discoveries)) {
    const fn = `disc_${String(Number(k)).padStart(3, "0")}.png`;
    const diskPath = path.join(assets, `art/gaiden/discoveries/${fn}`);
    assert.ok(fs.existsSync(diskPath), `Missing Gaiden discovery PNG ${fn}`);
    assert.ok(fs.statSync(diskPath).size > 1024, `Gaiden PNG ${fn} unexpectedly small`);
  }

  for (const [tag, wDoc] of [["Miranda", worldMiranda], ["Salvador", worldSalvador]]) {
    for (let i = 0; i < wDoc.tables.items.length; i++) {
      const it = wDoc.tables.items[i];
      const url = art.itemUrl(it.icon);
      const expectedIdx = String(it.icon + 0x68).padStart(3, "0");
      assert.equal(url, `./assets/art/gaiden/discoveries/disc_${expectedIdx}.png`, `${tag} item[${i}] (${it.name}) icon=${it.icon} mismatch`);
      assert.ok(fs.existsSync(path.join(assets, `art/gaiden/discoveries/disc_${expectedIdx}.png`)), `Missing Gaiden item PNG disc_${expectedIdx}.png`);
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
  assert.equal(art.discoveryUrl(98), "./assets/art/gaiden/discoveries/disc_098.png"); // 狮身人面像
  assert.equal(art.discoveryUrl(9), "./assets/art/discoveries/disc_009.png"); // 莱昂企鹅

  // 3) art.itemEntry uses Gaiden item art (+0x68) and reverts cleanly when overlay is cleared
  const itemUrl = id => art.resolveEntry(art.itemEntry(id));
  assert.equal(itemUrl(0), "./assets/art/gaiden/discoveries/disc_104.png");
  assert.equal(itemUrl(60), "./assets/art/gaiden/discoveries/disc_164.png");
  art.setCampaignOverlay(null);
  assert.equal(art.itemIconOffset(), 0x55);
  assert.equal(itemUrl(0), "./assets/art/discoveries/disc_085.png");

  // 4) Modern runDomBelongings end-to-end check with Gaiden Miranda inventory
  art.setCampaignOverlay(gdManifest, "gaiden");
  const st = newState(worldMiranda, "gaiden");
  const testIds = [0, 16, 25, 24, 11, 73, 75, 21, 28, 46, 22, 42];
  testIds.forEach((id, slot) => st.model.setInventory(slot, id));

  const { menuItems } = M.createMessageApi([]);
  const cmdCtx = {
    state: st,
    names,
    art,
    menuItems,
    portAssets: { itemMes: itemMesGaiden },
    scr: { wideRenderer: () => {}, dirty: true },
    textOut: { puts() {} },
    printf() {},
    message() {},
    messageString: () => "", printfString: () => "", composeText: () => "",
  };
  const bld = new M.Buildings({ c: cmdCtx, P: {} });
  const fakeCmd = {
    c: cmdCtx,
    st,
    b: bld,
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
    assert.equal(imgs[0].src, "./assets/art/gaiden/discoveries/disc_104.png");
    // Click each item row and confirm its illustration matches disc_(104 + item.icon).png
    for (let idx = 0; idx < testIds.length; idx++) {
      const rows = findAll(fakeBody, el => el.tagName === "BUTTON" && el.classList.contains("uw2-row-card"));
      rows[idx].dispatch("click", {});
      imgs = findAll(fakeBody, el => el.tagName === "IMG");
      const it = st.model.item(testIds[idx]);
      const expected = `./assets/art/gaiden/discoveries/disc_${String(it.icon + 0x68).padStart(3, "0")}.png`;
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
  art.setCampaignOverlay(gdManifest, "gaiden");

  // Simulate an older Gaiden save where unselected hero (#0 or #1) and unnamed event slots (#2..#4) still have portrait=0
  const st = newState(worldMiranda, "gaiden");
  st.model.person(0).portrait = 0;
  st.model.person(1).portrait = 0;
  assert.equal(await M.getPersonPortraitSrc(art, M.personPortrait(st.model.person(0)), { isGaiden: true, personId: 0 }), "./assets/art/gaiden/portraits/portrait_130.png");
  assert.equal(await M.getPersonPortraitSrc(art, M.personPortrait(st.model.person(1)), { isGaiden: true, personId: 1 }), "./assets/art/gaiden/portraits/portrait_131.png");
  assert.equal(await M.getPersonPortraitSrc(art, M.personPortrait(st.model.person(2)), { isGaiden: true, personId: 2 }), null);
  assert.equal(await M.getPersonPortraitSrc(art, M.personPortrait(st.model.person(5)), { isGaiden: true, personId: 5 }), "./assets/art/portraits/named/portrait_058.png");

  // Base UW2 keeps person(0) portrait=0 -> João Ferrero
  art.setCampaignOverlay(null);
  const stUw2 = newState(worldUw2);
  assert.equal(await M.getPersonPortraitSrc(art, M.personPortrait(stUw2.model.person(0)), { isGaiden: false, personId: 0 }), "./assets/art/portraits/named/portrait_000.png");
});

await test("NavalBattle.desert advances linked list past loyal captains and removes disloyal ones without hanging", async () => {
  const st = newState(worldUw2);
  const m = st.model;
  const msgs = [];
  const removed = [];
  const heroFleetAddr = m.fleet(m.heroPerson().fleet).ref;
  const mockSea = {
    fleet: heroFleetAddr,
    c: {
      state: st,
      message: (id) => msgs.push(id),
      messageString: (id) => { msgs.push(id); return ""; },
      menu: { waitPrompt: async () => {} },
      sys: { rng: { random: () => 0 } },
    },
    P: {},
    b: { removeShip: (i) => removed.push(i) },
  };
  const nb = new M.NavalBattle(mockSea);
  nb.talkWin = async () => ({ op_win_close: async () => {} });

  // Outgunned hero fleet: [9d40] + 0x14 <= [9d42]
  nb.combat.friendlyStrength = 10;
  nb.combat.enemyStrength = 100;
  nb.combat.fleet(1).flagshipId = 1;
  nb.combat.fleet(1).fleetRef = nb.heroFleet;

  const p0 = m.heroPerson();
  const p1 = m.person(1);
  const p2 = m.person(2);
  const p3 = m.person(3);
  p1.loyalty = 80; // >= 0x28 (loyal)
  p2.loyalty = 20; // <  0x28 (disloyal)
  p3.loyalty = 60; // >= 0x28 (loyal)
  m.crewSlot(2).captain = 2;

  const nodes = [
    { ptr: 1, person: p0, slot: 0, cell: 0x010, next: 2 },
    { ptr: 2, person: p1, slot: 1, cell: 0x020, next: 3 },
    { ptr: 3, person: p2, slot: 2, cell: 0x030, next: 4 },
    { ptr: 4, person: p3, slot: 3, cell: 0x040, next: 0 },
  ];
  for (const n of nodes) {
    Object.assign(nb.combat.ship(n.ptr), {
      captainRef: n.person.ref, slotRef: M.heroShipSlot(m, n.slot).ref,
      cell: n.cell, nextShipId: n.next,
    });
  }
  nb.combat.terrain[48] = 133;

  await nb.desert();

  assert.deepEqual(removed, [2]);
  assert.equal(msgs.length, 1);
  assert.equal(nb.combat.ship(1).nextShipId, 2);
  assert.equal(nb.combat.ship(2).nextShipId, 4);
  assert.equal(nb.combat.ship(4).nextShipId, 0);
  assert.equal(nb.combat.terrain[48], 0x05);
  assert.equal(p2.role, 0);
  assert.equal(p2.fleet, 0xff);
});

await test("Gaiden formatGaidenLogEntry formats t=15 debtor, t=16 mon/qty, and t=18 royal commands (19,20,24..30)", () => {
  const { ctx, st } = makeGaidenRunner(worldMiranda);
  const m = st.model;
  const makeEntry = (type, words) => ({
    type,
    argU8: (off) => words[off >> 1] & 0xff,
    argU16: (off) => words[off >> 1] ?? 0,
  });
  ctx.gaidenAssets = {
    scriptNames: {
      persons: { 10: { given: "罗伯特", family: "金" } },
      goods: { 1: "肉桂" },
      nations: ["葡萄牙"],
    },
  };
  assert.equal(M.formatGaidenLogEntry(ctx, m, makeEntry(15, [10, 10])), "接受了向罗伯特·金讨债的工作。");
  assert.equal(M.formatGaidenLogEntry(ctx, m, makeEntry(16, [0x7f, 1, 3, 50])), "接受了在3个月内购入50箱肉桂的工作。");
  assert.equal(M.formatGaidenLogEntry(ctx, m, makeEntry(18, [19, 0, 0])), "拒绝了王命。");
  assert.equal(M.formatGaidenLogEntry(ctx, m, makeEntry(18, [20, 0, 0])), "顺利地完成了王命。");
  assert.equal(M.formatGaidenLogEntry(ctx, m, makeEntry(18, [24, 1, 20])), "接受了购入20箱肉桂的王命。");
  assert.equal(M.formatGaidenLogEntry(ctx, m, makeEntry(18, [28, 0, 0])), "受命去发现珍奇东西。");
  assert.equal(M.formatGaidenLogEntry(ctx, m, makeEntry(18, [30, 6, 0])), "受命去讨伐海盗。");
});

await test("Gaiden Miranda equips item 99 (disguise) in its own 4th slot without overwriting weapon/armor/ornament", () => {
  const { ctx, st } = makeGaidenRunner(worldMiranda);
  const m = st.model;
  let weaponId = 0, armorId = 0;
  for (let id = 0; id < 99; id++) {
    const k = m.item(id).kindFlags & M.ItemFlag.KIND_MASK;
    if (k <= 3 && !weaponId) weaponId = id;
    if ((k === 4 || k === 5 || k === 6) && !armorId) armorId = id;
  }
  assert.ok(weaponId > 0 && armorId > 0 && weaponId !== armorId);
  m.setInventory(0, weaponId);
  m.setInventory(1, armorId);
  m.setInventory(2, 99); // 伊斯兰女装
  m.item(weaponId).kindFlags &= ~M.ItemFlag.EQUIPPED;
  m.item(armorId).kindFlags &= ~M.ItemFlag.EQUIPPED;
  m.item(99).kindFlags &= ~M.ItemFlag.EQUIPPED;
  ctx.sys = { sfx: { play: () => {} } };
  const cmd = new M.Commands({ c: ctx, state: st, isPort: true, panels: () => {} });
  assert.equal(cmd.toggleEquipDirect(weaponId).equipped, true);
  assert.equal(cmd.toggleEquipDirect(armorId).equipped, true);
  assert.equal(cmd.toggleEquipDirect(99).equipped, true);
  assert.ok(m.item(weaponId).kindFlags & M.ItemFlag.EQUIPPED);
  assert.ok(m.item(armorId).kindFlags & M.ItemFlag.EQUIPPED);
  assert.ok(m.item(99).kindFlags & M.ItemFlag.EQUIPPED);
  assert.equal(M.isMirandaOttomanDisguised(m), true);
  assert.equal(cmd.toggleEquipDirect(99).equipped, false);
  assert.equal(M.isMirandaOttomanDisguised(m), false);
});

await test("Issue #18: Miranda disguise uses female headscarf sprite row 6 and bypasses Ottoman port/building checks", () => {
  const portRendererSrc = fs.readFileSync(path.join(ROOT, "web/src/renderer/world/port.ts"), "utf8");
  assert.match(portRendererSrc, /isMirandaDisguised\s*\?\s*6\s*:/, "disguise sprite row must be 6 (headscarf woman), not 3 (male)");
  for (const rel of [
    "web/src/scenes/port/movement.ts",
    "web/src/scenes/palace.ts",
    "web/src/scenes/church_inn_fortune.ts",
    "web/src/scenes/port/loading.ts",
    "web/src/scenes/wharf.ts",
    "web/src/ui/world_hud.ts",
  ]) {
    const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
    assert.ok(src.includes("isMirandaOttomanDisguised"), `${rel} must consult isMirandaOttomanDisguised`);
  }
  const { st } = makeGaidenRunner(worldMiranda);
  const m = st.model;
  m.globals.hero = 0;
  m.item(99).kindFlags &= ~M.ItemFlag.EQUIPPED;
  assert.equal(M.isMirandaOttomanDisguised(m), false);
  m.item(99).kindFlags |= M.ItemFlag.EQUIPPED;
  assert.equal(M.isMirandaOttomanDisguised(m), true);
  m.globals.hero = 1; // Salvador
  assert.equal(M.isMirandaOttomanDisguised(m), false);
});

console.log(`[gaiden_tests] passed=${passed} failed=${failed}`);
if (failed > 0) process.exit(1);
