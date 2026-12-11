import { readAssetJson } from "./assets.mjs";
import readWorldSeed from "./world_seed.cjs";
// tools/emu/story_tests.js — 语义化剧情 JSON (story0..6.json) + StoryRunner 回归测试
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";

const ROOT = process.cwd();
const TMP = path.join(ROOT, "tools/work/story_test_bundle.mjs");

buildSync({
  stdin: {
    contents: `
      export { GameState } from "./web/src/model/state.ts";
      export { StorySession, ENV_COMMON, ENV_HERO } from "./web/src/game/story/session.ts";
      export { OptionFlag } from "./web/src/model/flags.ts";
    `,
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  outfile: TMP,
});

const {
  GameState, StorySession, ENV_COMMON, ENV_HERO, OptionFlag,
} = await import("file://" + TMP.replace(/\\/g, "/"));

const assetsDir = path.join(ROOT, "web/assets");
const newgame = readWorldSeed("data/world.json");
const freshState = () => GameState.fromCurrentState(structuredClone(newgame));

// 记录 IStoryHost 调用日志并按剧本交互脚本返回选择
function makeSpyHost(yesNoScript = [], menuScript = []) {
  const events = [];
  let yIdx = 0, mIdx = 0;
  return {
    events,
    openWindow(win) { events.push(["openWindow", win]); },
    async closeWindow(win) { events.push(["closeWindow", win]); },
    clearWindowText(win) { events.push(["clearText", win]); },
    selectWindow(win) { events.push(["selectWindow", win]); },
    drawFace(face, win) { events.push(["drawFace", face, win]); },
    showText(text) { events.push(["showText", text]); },
    async waitKey() { events.push(["waitKey"]); },
    async selectMenu(items) {
      const choice = mIdx < menuScript.length ? menuScript[mIdx++] : 0;
      events.push(["selectMenu", items.length, choice]);
      return choice;
    },
    playMusic(song) { events.push(["playMusic", song]); },
    async confirmYesNo() {
      const ans = yIdx < yesNoScript.length ? yesNoScript[yIdx++] : 0;
      events.push(["confirmYesNo", ans]);
      return ans;
    },
    async showPicture(pic) { events.push(["showPicture", pic]); },
    refreshPanels() { events.push(["refreshPanels"]); },
    recalcFleetStrength(addr) { events.push(["recalcFleet", addr]); return true; },
    resumeFleet(addr) { events.push(["resumeFleet", addr]); return true; },
    async runDuel(_sc, person) { events.push(["runDuel", person]); },
    async triggerEnding(code) { events.push(["triggerEnding", code]); },
  };
}

const storyDocs = [];
for (let n = 0; n < 7; n++) {
  storyDocs.push(readAssetJson(path.join(assetsDir, `scenario/story${n}.json`)));
}

let passed = 0;
function ok(name, cond) {
  assert.ok(cond, name);
  console.log(`OK   ${name}`);
  passed++;
}

// 1. 静态检查所有 7 份 story0..6.json 的结构
for (let n = 0; n < 7; n++) {
  const s = storyDocs[n];
  ok(`story${n}.json format == uw2-story-v3`, s.format === "uw2-story-v3" && s.id === n && s.campaign === "uw2" && Array.isArray(s.chapters));
}

// 2. 剧本可以直接注入 StorySession
{
  const hostSpy = makeSpyHost();
  const st = freshState();
  st.model.globals.hero = 0; st.model.globals.port = 0; st.model.globals.options |= OptionFlag.SCENARIO;
  st.model.globals.heroChap = 1; st.model.globals.heroSec = 1;
  const sc = new StorySession({
    state: st, rt: { year: 22, month: 4, day: 10, time: 18 }, persons: [],
    storyHost: hostSpy, storyData: { story: { 1: storyDocs[1] } },
  });
  const chk = await sc.check(ENV_HERO, 0, 7);
  const ret = await sc.run(ENV_HERO);
  ok("StorySession runs an injected story", chk === 1 && ret === 0 && hostSpy.events.some(e => e[0] === "showText"));
}

// SNR register values survive the named-save JSON boundary, including string references.
{
  const st = freshState();
  const context = state => ({
    state, rt: { year: 22, month: 4, day: 10, time: 18 }, persons: [], storyHost: makeSpyHost(),
  });
  const sc = new StorySession(context(st));
  sc.runner.env = ENV_COMMON;
  const ref = sc.mem.select("ports",13,"name");
  assert.equal(typeof ref, "object");
  sc.runner.writeValue("contractPortName", ref);
  sc.runner.writeFlag("chapter.completedOnTime", true);
  const name = sc.runner.nameExpression({selection:{collection:"ports",index:13,property:"name"}});
  assert.ok(name.length > 0);
  const restored = GameState.fromCurrentState(JSON.parse(JSON.stringify(st.captureNamedState())));
  const replay = new StorySession(context(restored));
  replay.runner.env = ENV_COMMON;
  assert.deepEqual(replay.runner.readValue("contractPortName"), ref);
  assert.equal(replay.runner.readFlag("chapter.completedOnTime"), true);
  assert.equal(replay.runner.nameExpression({variableValue:"contractPortName"}), name);
  assert.deepEqual(restored.captureNamedState(), st.captureNamedState());
  ok("Named-save JSON preserves typed SNR string references and flags", true);
}
console.log(`[story_tests] passed=${passed} failed=0`);
