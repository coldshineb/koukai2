import { readAssetJson } from "./assets.mjs";
import readWorldSeed from "./world_seed.cjs";
// Real Salvador chapter 15/20 handlers, with hardware-facing combat/input stubbed.
import fs from "node:fs";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";

const bundle = buildSync({
  stdin: {
    contents: `
      export { GameState } from "./web/src/model/state.ts";
      export { StorySession, ENV_HERO } from "./web/src/game/story/session.ts";
      export { Duel, duelFromStory } from "./web/src/scenes/duel.ts";
      export { NavalBattle, launchSeaFortressBattle } from "./web/src/scenes/battle.ts";
      export { GAIDEN_FORTRESS_BATTLE_UNAVAILABLE } from "./web/src/domain/gaiden_fortress.ts";
    `,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
});

const {
  GameState,
  StorySession, ENV_HERO, Duel, duelFromStory, NavalBattle, launchSeaFortressBattle,
  GAIDEN_FORTRESS_BATTLE_UNAVAILABLE: unavailable,
} = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"));

const json = name => readAssetJson(new URL("../../web/assets/" + name, import.meta.url));
const world = readWorldSeed("gaiden/data/world_salvador.json");
const story2 = json("gaiden/scenario/story2.json");
const portAssets = { worldmap: new Uint8Array(0) };

const no = () => {};
const asyncNo = async () => {};

// The DOS fallback still reads the original six C strings through their DS pointer tables.
{
  const calls = [];
  const d = new Duel({
    ui: { primitives: { pickDuelMove: async () => null } },
    scr: {}, textOut: { puts: no }, printf: no,
    menu: { listMenuKeep: async (_x, _y, labels) => {
      calls.push(labels.map(bytes => (bytes)));
      return 1;
    } },
  }, portAssets);
  assert.equal(await d.ask(0, true), 1);
  assert.equal(await d.ask(0, false), 1);
  assert.deepEqual(calls, [
    ["劈刺", "横斩", "力劈"],
    ["化解", "力敌", "闪躲"],
  ]);
  console.log("OK   Unicode duel fallback keeps action order");
}

function fixture(chapter, section, port) {
  const state = GameState.fromCurrentState(structuredClone(world));
  state.setCampaign("gaiden");
  const m = state.model;
  const g = m.globals;
  g.port = port;
  g.heroChap = chapter;
  g.heroSec = section;
  const log = { endings: [], text: [] };
  const host = {
    openWindow: no, closeWindow: asyncNo, clearWindowText: no,
    selectWindow: no, drawFace: no,
    showText(text) { log.text.push(text); },
    waitKey: asyncNo, selectMenu: async () => 0,
    confirmYesNo: async () => true,
    playMusic: no, playGaidenMusic: no, showPicture: asyncNo, sleep: asyncNo,
    screenOp: asyncNo, refreshBuilding: asyncNo, refreshPanels: no,
    recalcFleetStrength: () => true, resumeFleet: () => true,
    async triggerEnding(code) { log.endings.push(code); },
    runDuel: duelFromStory,
  };
  const ctx = {
    state, rt: { year: 24, month: 4, day: 8, time: 0 },
    textOut: { puts: no },
    palette: { fadeBlack: asyncNo, fadeToTarget: asyncNo },
    ui: {
      stage: { pushStage: no, clearStage: no, hideDuelHud: no },
      primitives: { getBuildingArtUrl: no },
    },
    portAssets, storyHost: host,
    storyData: { gaidenStory: { 2: story2 } },
  };
  const scenario = new StorySession(ctx);
  return { ctx, m, g, log, scenario,
    async trigger(at, building) {
      assert.equal(await scenario.check(ENV_HERO, at, building), 1);
      await scenario.run(ENV_HERO);
    },
  };
}

const realDuelBody = Duel.prototype.body;
const realBattle = NavalBattle.prototype.run;

try {
  const h = fixture(15, 0, 4); // 阿尔及尔住宅：里奥诺与萨尔瓦多的决斗
  h.m.setPartyCrew(1, 71);
  h.m.person(71).fleet = h.m.heroPerson().fleet;
  h.m.person(71).role = 6;
  let duels = 0;
  Duel.prototype.body = async function () {
    assert.equal(++duels, 1, "a defeated player must not be forced to duel again");
    assert.equal(h.m.person(60).portrait, 0x93);
    assert.equal(this.healthBalance, 100);
    this.healthBalance = 0; // Test only the real post-combat path, not input or AI.
  };
  await h.trigger(4, 7);
  assert.equal(h.scenario.duelHp(), 0);
  assert.deepEqual(h.log.endings, [27]);
  assert.deepEqual([h.g.heroChap, h.g.heroSec], [15, 0]);
  console.log("OK   Salvador ch15: real duel handoff preserves 0 HP and takes defeat ending 27");

  const finals = mode => {
    const h = fixture(20, 5, null);
    h.m.fleet(10).x = 1970;
    h.m.fleet(10).y = 680;
    if (mode !== "no launcher") {
      h.ctx.launchSeaFortressBattle = runner => launchSeaFortressBattle(runner);
      if (mode !== "no sea scene") h.ctx.seaScene = {
        c: h.ctx, P: mode === "no sea assets" ? {} : portAssets,
      };
    }
    return h;
  };

  for (const mode of ["no launcher", "no sea scene", "no sea assets", "no result"]) {
    const h = finals(mode);
    let started = 0;
    NavalBattle.prototype.run = async function () {
      started++;
      this.endReason = 0;
    };
    await h.trigger(0xa0, 2);
    assert.equal(started, mode === "no result" ? 1 : 0);
    assert.equal(h.scenario.runner.readNumber("local.salvadorFortressBattleOutcome"), unavailable);
    assert.equal(h.m.runtime.story.hero.values["salvador.fortressBattleOutcome"],undefined,"battle result must not enter the save");
    assert.deepEqual(h.log.endings, []);
    assert.deepEqual([h.g.heroChap, h.g.heroSec, h.g.port], [20, 5, null]);
    assert.ok(h.log.text.some(line => line.includes("请稍后再试")));
    h.ctx.launchSeaFortressBattle = runner => launchSeaFortressBattle(runner);
    h.ctx.seaScene = { c: h.ctx, P: portAssets };
    NavalBattle.prototype.run = async function (attacker, defender) {
      assert.deepEqual([attacker, defender], [1, 60]);
      this.endReason = 4;
    };
    await h.trigger(0xa0, 2);
    assert.deepEqual(h.log.endings, [2]);
    console.log("OK   Sea Fortress " + mode + ": no ending; next trigger can launch and win");
  }

  for (const { code, result, endings } of [
    { code: 4, result: 0, endings: [2] },
    { code: 5, result: 1, endings: [] },
    { code: 2, result: 2, endings: [27] },
  ]) {
    const h = finals("normal");
    NavalBattle.prototype.run = async function () {
      this.endReason = code;
    };
    await h.trigger(0xa0, 2);
    assert.equal(h.scenario.runner.readNumber("local.salvadorFortressBattleOutcome"), result);
    assert.deepEqual(h.log.endings, endings);
  }
  console.log("OK   Sea Fortress: real script still handles victory, defeat and retreat");
} finally {
  Duel.prototype.body = realDuelBody;
  NavalBattle.prototype.run = realBattle;
}
