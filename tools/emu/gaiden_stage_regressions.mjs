import assert from "node:assert/strict";
import fs from "node:fs";
import { buildSync } from "esbuild";

const js = buildSync({
  stdin: {
    contents: `
      export { GaidenStage, compileGaidenMovement } from "./web/src/game/gaiden_stage.ts";
      export { GameState } from "./web/src/game/state.ts";
      export { TextCodec, encodeState } from "./web/src/game/data.ts";
      export { encodeGaidenExtBuffer } from "./web/src/model/campaign.ts";
      export { StoryRunner } from "./web/src/game/story_runner.ts";
      export { ScenarioMemoryAdapter, ENV_HERO } from "./web/src/game/scenario_adapter.ts";
      export { liftScenarioToStory } from "./web/src/game/story_lifter.ts";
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
const load = name => JSON.parse(fs.readFileSync("web/assets/" + name, "utf8"));
const stage = new M.GaidenStage();
const frames = [];
const cue = (rawOp, stageArgs, movement) => stage.run({ rawOp, stageArgs, movement }, frame => frames.push(frame), async () => {});
await cue(0xda, [3, 127, 7, 8, 0]);
await cue(0xda, [4, 134, 9, 9, 0]);
await cue(0xda, [5, 67, 254, 255, 0]); // not a literal position
assert.deepEqual(frames.at(-1).map(({ slot, x, y }) => [slot, x, y]), [[3, 7, 8], [4, 9, 9]]);
frames.length = 0;
await cue(0xd6, [7, 255, 255, 255]);
await cue(0xdb, [3, 1], "U2Wr");
await cue(0xdb, [4, 2], "WL2");
await cue(0xdb, [5, 3], "U");
await cue(0xd6, [8, 255, 255, 255]);
assert.deepEqual(frames[2].map(({ slot, x, y }) => [slot, x, y]), [[3, 7, 6], [4, 8, 9]]);
assert.deepEqual(frames.at(-1).map(({ slot, x, y, direction, phase }) => [slot, x, y, direction, phase]), [[3, 7, 6, 1, 0], [4, 7, 9, 3, 0]]);
stage.reset();
await cue(0xdb, [3, 1], "U");
await cue(0xd6, [8, 255, 255, 255]);
assert.equal(frames.at(-1).some(actor => actor.slot === 5), false);
assert.deepEqual(M.compileGaidenMovement("S2WA19rD2"), [
  { steps: 1, move: false },
  { direction: 1, steps: 0, move: false },
  { direction: 2, steps: 2, move: true },
]);

function stageOperands(steps, out = []) {
  for (const s of steps) {
    if (s.op === "stage_nop") out.push([s.rawOp, s.stageArgs, s.movement]);
    for (const key of ["then", "else", "body"]) if (s[key]) stageOperands(s[key], out);
  }
  return out;
}

const stories = [];
for (const n of [1, 2]) {
  const shipped = load(`gaiden/scenario/story${n}.json`);
  const fresh = M.liftScenarioToStory(n, load(`gaiden/scenario/snr${n}.json`), load(`gaiden/text/snr${n}.json`), undefined, { gaiden: true });
  let count = 0;
  for (const [ci, chapter] of shipped.chapters.entries()) {
    for (const [si, sec] of (chapter?.sections ?? []).entries()) {
      for (const [id, handler] of Object.entries(sec?.handlers ?? {})) {
        const actual = stageOperands(handler.steps), expected = stageOperands(fresh.chapters[ci].sections[si].handlers[id].steps);
        assert.deepEqual(actual, expected, `stage operand parity: story${n} chapter ${ci}/${si} ${id}`);
        count += actual.length;
      }
    }
  }
  assert.equal(count, n === 1 ? 2650 : 8573);
  stories[n] = shipped;
}

async function replayOpening(n, port, buildings) {
  const schema = load("data/schema.json");
  const codec = new M.TextCodec(load("font/charmap.json"));
  const world = load(n === 1 ? "gaiden/data/world_miranda.json" : "gaiden/data/world_salvador.json");
  const state = new M.GameState(M.encodeState(world, schema, codec), schema);
  state.setCampaign("gaiden");
  state.loadExtBytes(M.encodeGaidenExtBuffer(world, codec));
  const ctx = { state, codec, font: codec, rt: { year: 24, month: 4, day: 8, time: 0 } };
  const motion = new M.GaidenStage(), cues = [], pictures = [], texts = [];
  let reset = 0;
  const noop = () => {};
  const host = {
    openWindow: noop, closeWindow: noop, clearWindowText: noop, selectWindow: noop, drawFace: noop,
    showText: noop, showTextUtf8: t => texts.push(t), waitKey: noop, playMusic: noop, playGaidenMusic: noop,
    screenOp: noop, refreshBuilding: noop, refreshPanels: noop, showPicture: noop, confirmYesNo: () => true,
    runDuel: noop, resumeFleet: () => true, recalcFleetStrength: () => true, triggerEnding: noop,
    async playGaidenStageCue(cue) {
      cues.push(cue);
      await motion.run(cue, frame => pictures.push(frame), async () => {});
    },
    endGaidenStage() { motion.reset(); reset++; },
  };
  const mem = new M.ScenarioMemoryAdapter(ctx, noop);
  const runner = new M.StoryRunner(ctx, mem, host, noop);
  runner.setVmConfig(load("scenario/vm.json"));
  runner.env = M.ENV_HERO;
  runner.chap = 0;
  runner.sec = 0;
  for (const bld of buildings) {
    assert.ok(runner.matchTrigger(stories[n], M.ENV_HERO, port, bld));
    await runner.runHandler(stories[n], M.ENV_HERO);
  }
  assert.ok(texts.length > 0 && cues.length > 0 && reset === buildings.length);
  return { cues, pictures };
}
const miranda = await replayOpening(1, 8, [1, 5, 1]);
const salvador = await replayOpening(2, 4, [7]);
assert.ok(miranda.cues.some(cue => cue.rawOp === 0xdb && cue.movement));
assert.ok(salvador.cues.some(cue => cue.rawOp === 0xda));
assert.ok(salvador.pictures.some(frame => frame.some(actor => actor.phase === 1)), "Salvador HQ scene plays an authored actor path");
console.log("Gaiden stage: 11,223 lifted cues preserve operands; concurrent movement and both opening handlers pass.");
