import { readAssetJson } from "./assets.mjs";
import readWorldSeed from "./world_seed.cjs";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";

const root = fileURLToPath(new URL("../../", import.meta.url));
const code = buildSync({
  stdin: {
    resolveDir: root,
    contents: `
      export { GameState } from "./web/src/model/state.ts";
      export { GameClock } from "./web/src/app/clock.ts";
      export { StorySession, ENV_HERO } from "./web/src/game/story/session.ts";
      export { Title } from "./web/src/app/title.ts";
      export { createNamedSaveSlot, namedWorldFromSave } from "./web/src/save/format.ts";
      export { getPartySalaryUnit, setPartySalaryUnit } from "./web/src/model/world_helpers.ts";
    `,
  },
  bundle: true, write: false, platform: "node", format: "esm",
}).outputFiles[0].text;
const M = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
const asset = path => readAssetJson(new URL("../../web/assets/" + path, import.meta.url));

const base = readWorldSeed("data/world.json");
const storyData = { story: { 2: asset("scenario/story2.json") } };
const GIDEON = 73, EMPTY = 0xff, HERO_FLEET = 10;
function makeState(full) {
  const st = M.GameState.fromCurrentState(structuredClone(base)), m = st.model;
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
    drawFace: noop, showText: text => displayed.push(text),
    waitKey: noop, selectMenu: () => EMPTY, playMusic: noop, showPicture: noop,
    confirmYesNo: () => true, refreshPanels: noop, recalcFleetStrength: () => true,
    resumeFleet: () => true, runDuel: noop, triggerEnding: noop,
  };
  const ctx = {
    state: st, sys: {},
    rt: { year: 22, month: 4, day: 10, time: 18 }, storyData, storyHost: host,
    palette: { fadeState: 7, selectTimePalette: noop, fadeToTarget: noop, setTarget: noop, T: {} },
  };
  return { ctx, displayed };
}

async function playBattleAftermath(st, modern) {
  const { ctx, displayed } = makeContext(st, modern);
  const sc = new M.StorySession(ctx);
  assert.equal(await sc.check(M.ENV_HERO, 162, 0), 1, "Catarina 1-4's post-battle SNR2 trigger");
  assert.equal(sc.runner.handler, storyData.story[2].chapters[1].sections[4].handlers.h_23, "execute the actual Gideon recruitment handler");
  await sc.run(M.ENV_HERO);
  assert.deepEqual([st.model.globals.heroChap, st.model.globals.heroSec], [2, 0]);
  return displayed;
}

function roundTrip(st) {
  const save=M.createNamedSaveSlot(0,st.captureNamedState());
  return M.GameState.fromCurrentState(M.namedWorldFromSave(JSON.parse(JSON.stringify(save)).state));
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
  assert.ok(st.session.runtime.pendingStoryCrew.every(id=>id===255));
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
  assert.ok(shown.some(s => s.includes("同伴名单已满")), "full roster notice uses either host");
  assert.deepEqual(roster(st.model), before);
  assert.deepEqual(gideon(st.model), reserved, "waiting recruits have no partial role/fleet mutation");
  assert.equal(st.session.runtime.pendingStoryCrew[0], GIDEON);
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
  assert.ok(loaded.session.runtime.pendingStoryCrew.every(id=>id===255));
}

console.log("OK: actual SNR2 recruitment, roster-full notice, named queue, retry, and no duplicate/demotion.");
