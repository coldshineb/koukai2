import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";

const root = fileURLToPath(new URL("../../", import.meta.url));
const code = buildSync({
  stdin: {
    resolveDir: root,
    contents: `
      export { GameState } from "./web/src/game/state.ts";
      export { GameClock } from "./web/src/game/clock.ts";
      export { Scenario, ENV_HERO } from "./web/src/game/scenario.ts";
      export { Title } from "./web/src/game/title.ts";
      export { Font } from "./web/src/core/font.ts";
      export { TextCodec, encodeState } from "./web/src/game/data.ts";
      export { createSaveSlotV2, v2ToStateBytes } from "./web/src/save/format.ts";
      export { getPartySalaryUnit, setPartySalaryUnit } from "./web/src/model/world_helpers.ts";
    `,
  },
  bundle: true, write: false, platform: "node", format: "esm",
}).outputFiles[0].text;
const M = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
const asset = path => JSON.parse(readFileSync(new URL("../../web/assets/" + path, import.meta.url), "utf8"));
const schema = asset("data/schema.json");
const charmap = asset("font/charmap.json");
const codec = new M.TextCodec(charmap);
const font = new M.Font().loadCharmap(charmap);
const base = M.encodeState(asset("data/world.json"), schema, codec);
const scenarioData = { vm: asset("scenario/vm.json"), story: { 2: asset("scenario/story2.json") } };
const GIDEON = 73, EMPTY = 0xff, HERO_FLEET = 10;
const queueStart = 0x0d4e, queueMagic = 0x0d5a;

// Keep the reserved save words out of future raw script operands.
for (const [dir, count] of [["scenario", 6], ["gaiden/scenario", 2]]) {
  for (let i = 1; i <= count; i++) {
    const snr = JSON.stringify(asset(`${dir}/snr${i}.json`));
    assert.doesNotMatch(snr, /"(?:var|ptr|index_var|var_goods|var_amount)":(?:56|57|58|59|62)\b/,
      `${dir}/snr${i} uses a story-crew save word`);
  }
}

function makeState(full) {
  const st = new M.GameState(base, schema), m = st.model;
  Object.assign(m.globals, { hero: 1, heroChap: 1, heroSec: 4, options: 0x42, port: EMPTY });
  m.heroPerson().fleet = HERO_FLEET;
  for (let i = 0; i < 30; i++) m.setPartyCrew(i, full ? 6 + i : EMPTY);
  return st;
}

function roster(m) {
  return Array.from({ length: 30 }, (_, i) => m.partyCrew(i));
}

function gideon(m) {
  const { role, fleet, stayPort } = m.person(GIDEON);
  return { role, fleet, stayPort };
}

function makeContext(st, modern) {
  const displayed = [];
  const noop = () => {};
  const host = {
    openWindow: noop, closeWindow: noop, clearWindowText: noop, selectWindow: noop,
    drawFace: noop, showText: bytes => displayed.push(codec.decode(bytes)),
    waitKey: noop, selectMenu: () => EMPTY, playMusic: noop, showPicture: noop,
    confirmYesNo: () => true, refreshPanels: noop, recalcFleetStrength: () => true,
    resumeFleet: () => true, runDuel: noop, triggerEnding: noop,
    ...(modern && { showTextUtf8: text => displayed.push(text) }),
  };
  const ctx = {
    state: st, codec, font, sys: {},
    rt: { year: 22, month: 4, day: 10, time: 18 }, scenarioData, scenarioHost: host,
    palette: { fadeState: 7, selectTimePalette: noop, fadeToTarget: noop, invert: true },
  };
  return { ctx, displayed };
}

async function playBattleAftermath(st, modern) {
  const { ctx, displayed } = makeContext(st, modern);
  const sc = new M.Scenario(ctx);
  assert.equal(await sc.check(M.ENV_HERO, 162, 0), 1, "Catarina 1-4's post-battle SNR2 trigger");
  assert.equal(sc.runner.handler.entryAt, 23, "execute the actual Gideon recruitment handler");
  await sc.run(M.ENV_HERO);
  assert.deepEqual([st.model.globals.heroChap, st.model.globals.heroSec], [2, 0]);
  return displayed;
}

function roundTrip(st) {
  const save = M.createSaveSlotV2(0, st.exportSaveBytes(), undefined, schema, codec, { baseStateBytes: base });
  const disk = JSON.parse(JSON.stringify(save)).state;
  const bytes = M.v2ToStateBytes(disk, schema, codec, base);
  assert.equal(bytes.length, base.length, "portable V2 didn't change the DOS slot size");
  const loaded = new M.GameState(base, schema);
  new M.Title(makeContext(loaded, false).ctx).applyLoad(bytes);
  return loaded;
}

async function tickInPort(st) {
  st.model.globals.port = 0;
  const clock = new M.GameClock(makeContext(st, false).ctx);
  clock.portScene = { action: async () => 0, redraw() {} };
  await clock.slot();
}

{
  const st = makeState(false), m = st.model;
  await playBattleAftermath(st, false);
  assert.deepEqual(roster(m), [GIDEON, ...Array(29).fill(EMPTY)]);
  assert.deepEqual(gideon(m), { role: 6, fleet: HERO_FLEET, stayPort: m.heroPerson().stayPort });
  assert.equal(st.u16(queueMagic), 0, "normal DOS path creates no extension marker");
  m.person(GIDEON).role = 4;
  M.setPartySalaryUnit(m, 0, 5);
  Object.assign(m.globals, { heroChap: 1, heroSec: 4 });
  await playBattleAftermath(st, false);
  assert.equal(roster(m).filter(id => id === GIDEON).length, 1);
  assert.equal(m.person(GIDEON).role, 4, "replayed dialogue must not demote assigned crew");
  assert.equal(M.getPartySalaryUnit(m, 0), 5);
}

for (const modern of [false, true]) {
  const st = makeState(true), before = roster(st.model), reserved = gideon(st.model);
  const shown = await playBattleAftermath(st, modern);
  assert.ok(shown.some(s => s.includes("同伴名單已滿")), "full roster notice uses either host");
  assert.deepEqual(roster(st.model), before);
  assert.deepEqual(gideon(st.model), reserved, "waiting recruits have no partial role/fleet mutation");
  assert.equal(st.u8(queueStart), GIDEON + 1);
  const loaded = roundTrip(st), m = loaded.model;
  assert.deepEqual(roster(m), before);
  assert.deepEqual(gideon(m), reserved);
  m.setPartyCrew(11, EMPTY);
  M.setPartySalaryUnit(m, 11, 19);
  await tickInPort(loaded);
  before[11] = GIDEON;
  assert.deepEqual(roster(m), before, "the vacancy goes to Gideon without replacing anyone else");
  assert.deepEqual(gideon(m), { role: 6, fleet: HERO_FLEET, stayPort: m.heroPerson().stayPort });
  assert.equal(M.getPartySalaryUnit(m, 11), 0, "do not inherit stale salary");
  assert.equal(loaded.u16(queueMagic), 0, "draining the queue clears its signature");
}

for (const full of [false, true]) {
  const damaged = makeState(full), m = damaged.model;
  Object.assign(m.globals, { heroChap: 2, heroSec: 0 });
  Object.assign(m.person(GIDEON), { role: 6, fleet: HERO_FLEET, stayPort: m.heroPerson().stayPort });
  const loaded = roundTrip(damaged), n = loaded.model;
  if (full) {
    assert.deepEqual(roster(n), roster(m), "migration does not evict an existing companion");
    assert.deepEqual(gideon(n), { role: 0, fleet: 0xfe, stayPort: EMPTY });
    n.setPartyCrew(2, EMPTY);
    await tickInPort(loaded);
  }
  assert.ok(roster(n).includes(GIDEON), "restore Gideon from previously affected saves");
  assert.equal(n.person(GIDEON).role, 6);
  assert.equal(n.person(GIDEON).fleet, HERO_FLEET);
  assert.equal(loaded.u16(queueMagic), 0);
}

console.log("OK: actual SNR2 recruitment, modern/legacy roster-full notice, V2 queue, retry, migration, and no duplicate/demotion.");
