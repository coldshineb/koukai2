// Real Salvador chapter 15/20 handlers, with hardware-facing combat/input stubbed.
import fs from "node:fs";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";

const bundle = buildSync({
  stdin: {
    contents: `
      export { GameState } from "./web/src/game/state.ts";
      export { TextCodec, encodeState } from "./web/src/game/data.ts";
      export { encodeGaidenExtBuffer } from "./web/src/model/campaign.ts";
      export { Scenario, ENV_HERO } from "./web/src/game/scenario.ts";
      export { Duel, duelFromScenario } from "./web/src/scenes/duel.ts";
      export { NavalBattle, launchSeaFortressBattle } from "./web/src/scenes/battle.ts";
      export { GAIDEN_FORTRESS_BATTLE_UNAVAILABLE } from "./web/src/game/gaiden_fortress.ts";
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
  GameState, TextCodec, encodeState, encodeGaidenExtBuffer,
  Scenario, ENV_HERO, Duel, duelFromScenario, NavalBattle, launchSeaFortressBattle,
  GAIDEN_FORTRESS_BATTLE_UNAVAILABLE: unavailable,
} = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"));

const json = name => JSON.parse(fs.readFileSync(new URL("../../web/assets/" + name, import.meta.url), "utf8"));
const codec = new TextCodec(json("font/charmap.json"));
const schema = json("data/schema.json");
const world = json("gaiden/data/world_salvador.json");
const worldState = encodeState(world, schema, codec);
const extState = encodeGaidenExtBuffer(world, codec);
const story2 = json("gaiden/scenario/story2.json");
const vm = json("scenario/vm.json");
const battle = json("data/battle.json");
const portAssets = { battle, duel: { J: json("data/duel.json") } };

const no = () => {};
const asyncNo = async () => {};

function fixture(chapter, section, port) {
  const state = new GameState(worldState, schema);
  state.setCampaign("gaiden");
  state.loadExtBytes(extState);
  const m = state.model;
  const g = m.globals;
  g.port = port;
  g.heroChap = chapter;
  g.heroSec = section;
  const log = { endings: [], text: [] };
  const host = {
    openWindow: no, closeWindow: asyncNo, clearWindowText: no,
    selectWindow: no, drawFace: no, showText: no,
    showTextUtf8(text) { log.text.push(text); },
    waitKey: asyncNo, selectMenu: async () => 0, selectMenuUtf8: async () => 0,
    confirmYesNo: async () => true,
    playMusic: no, playGaidenMusic: no, showPicture: asyncNo, sleep: asyncNo,
    screenOp: asyncNo, refreshBuilding: asyncNo, refreshPanels: no,
    recalcFleetStrength: () => true, resumeFleet: () => true,
    async triggerEnding(code) { log.endings.push(code); },
    runDuel: duelFromScenario,
  };
  const ctx = {
    state, codec, font: { encode: s => codec.encode(s) },
    rt: { year: 24, month: 4, day: 8, time: 0 },
    con: { puts: no }, graph: { draw8: no },
    palette: { fadeBlack: asyncNo, fadeToTarget: asyncNo },
    ui: {
      stage: { pushStage: no, enterClassicFramebuffer: no, hideDuelHud: no },
      primitives: { getBuildingArtUrl: no },
    },
    portAssets, scenarioHost: host,
    scenarioData: { vm, gaidenStory: { 2: story2 } },
  };
  const scenario = new Scenario(ctx);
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
    assert.equal(this.u8(0x9c2a), 100);
    this.set8(0x9c2a, 0); // Test only the real post-combat path, not input or AI.
  };
  await h.trigger(4, 7);
  assert.equal(h.scenario.duelHp(), 0);
  assert.deepEqual(h.log.endings, [27]);
  assert.deepEqual([h.g.heroChap, h.g.heroSec], [15, 0]);
  console.log("OK   Salvador ch15: real duel handoff preserves 0 HP and takes defeat ending 27");

  const finals = mode => {
    const h = fixture(20, 5, 255);
    h.m.fleet(10).x = 1970;
    h.m.fleet(10).y = 680;
    if (mode !== "no launcher") {
      h.ctx.launchSeaFortressBattle = runner => launchSeaFortressBattle(runner);
      if (mode !== "no sea scene") h.ctx.seaScene = {
        c: h.ctx, P: mode === "no battle assets" ? {} : { battle },
      };
    }
    return h;
  };

  for (const mode of ["no launcher", "no sea scene", "no battle assets", "no result"]) {
    const h = finals(mode);
    let started = 0;
    NavalBattle.prototype.run = async function () {
      started++;
      this.set8(0x9bfb, 0);
    };
    await h.trigger(0xa0, 2);
    assert.equal(started, mode === "no result" ? 1 : 0);
    assert.equal(h.scenario.runner.getVar(49), unavailable);
    assert.deepEqual(h.log.endings, []);
    assert.deepEqual([h.g.heroChap, h.g.heroSec, h.g.port], [20, 5, 255]);
    assert.ok(h.log.text.some(line => line.includes("请稍后再试")));
    h.ctx.launchSeaFortressBattle = runner => launchSeaFortressBattle(runner);
    h.ctx.seaScene = { c: h.ctx, P: { battle } };
    NavalBattle.prototype.run = async function (attacker, defender) {
      assert.deepEqual([attacker, defender], [1, 60]);
      this.set8(0x9bfb, 4);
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
      this.set8(0x9bfb, code);
    };
    await h.trigger(0xa0, 2);
    assert.equal(h.scenario.runner.getVar(49), result);
    assert.deepEqual(h.log.endings, endings);
  }
  console.log("OK   Sea Fortress: real script still handles victory, defeat and retreat");
} finally {
  Duel.prototype.body = realDuelBody;
  NavalBattle.prototype.run = realBattle;
}
