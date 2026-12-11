import { readAssetJson, storySteps } from "./assets.mjs";
import readWorldSeed from "./world_seed.cjs";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";

const js = buildSync({
  stdin: {
    contents: `
      export { GameState } from "./web/src/model/state.ts";
      export { StoryRunner } from "./web/src/game/story/runner.ts";
      export { StoryStateAccess, ENV_HERO } from "./web/src/game/story/adapter.ts";
    `,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
}).outputFiles[0].text;
const M = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));
const load = name => readAssetJson("web/assets/" + name);
const stories = [];
for (const n of [1, 2]) {
  stories[n] = load(`gaiden/scenario/story${n}.json`);
  for (const step of storySteps(stories[n])) assert.notEqual(step.op, "stage_nop");
}

async function replayOpening(n, port, buildings) {
  const world = readWorldSeed(n === 1 ? "gaiden/data/world_miranda.json" : "gaiden/data/world_salvador.json");
  const state = M.GameState.fromCurrentState(world);
  state.setCampaign("gaiden");
  const ctx = { state, rt: { year: 24, month: 4, day: 8, time: 0 } };
  const texts = [];
  const noop = () => {};
  const host = {
    openWindow: noop, closeWindow: noop, clearWindowText: noop, selectWindow: noop, drawFace: noop,
    showText: t => texts.push(t), waitKey: noop, playMusic: noop, playGaidenMusic: noop,
    screenOp: noop, refreshBuilding: noop, refreshPanels: noop, showPicture: noop, confirmYesNo: () => true,
    runDuel: noop, resumeFleet: () => true, recalcFleetStrength: () => true, triggerEnding: noop,
  };
  const mem = new M.StoryStateAccess(ctx, noop);
  const runner = new M.StoryRunner(ctx, mem, host, noop);
  runner.env = M.ENV_HERO;
  runner.chap = 0;
  runner.sec = 0;
  for (const bld of buildings) {
    assert.ok(runner.matchTrigger(stories[n], M.ENV_HERO, port, bld));
    await runner.runHandler(stories[n], M.ENV_HERO);
  }
  assert.ok(texts.length > 0);
  return texts;
}
await replayOpening(1, 8, [1, 5, 1]);
await replayOpening(2, 4, [7]);
console.log("Gaiden stage: no stage no-op instructions in runtime stories; both openings pass.");
