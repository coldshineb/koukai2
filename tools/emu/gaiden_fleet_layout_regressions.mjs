// Regression tests for the Win95 Gaiden fleet layout at both story and DAT boundaries.
import assert from "node:assert/strict";
import fs from "node:fs";
import { buildSync } from "esbuild";

const build = buildSync({
  stdin: {
    contents: `
      export { GameState } from "./web/src/game/state.ts";
      export { TextCodec, encodeState } from "./web/src/game/data.ts";
      export { Scenario, ENV_COMMON, ENV_HERO } from "./web/src/game/scenario.ts";
      export { encodeGaidenExtBuffer } from "./web/src/model/campaign.ts";
      export { DS, OFF } from "./web/src/model/schema_views.ts";
      export { OptionFlag, WorkDS } from "./web/src/model/flags.ts";
      export { getGaidenGuildWork } from "./web/src/game/gaiden_info.ts";
      export { Palace } from "./web/src/scenes/palace.ts";
      export { convertGaidenSlotBytes, GAIDEN_LEGACY_SLOT_SIZE } from "./web/src/save/legacy_import.ts";
    `,
    loader: "ts",
    resolveDir: process.cwd(),
  },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
});
const M = await import("data:text/javascript;base64," + Buffer.from(build.outputFiles[0].contents).toString("base64"));
const read = name => JSON.parse(fs.readFileSync("web/assets/" + name + ".json", "utf8"));
const schema = read("data/schema");
const codec = new M.TextCodec(read("font/charmap"));
const scenarioData = {
  vm: read("scenario/vm"),
  gaidenStory: [0, 1, 2].map(n => read("gaiden/scenario/story" + n)),
};

function fixture(hero) {
  const world = read("gaiden/data/world_" + hero);
  const state = new M.GameState(M.encodeState(world, schema, codec), schema);
  state.setCampaign("gaiden");
  state.loadExtBytes(M.encodeGaidenExtBuffer(world, codec));
  state.model.globals.options |= M.OptionFlag.SCENARIO;
  const { year, month, day, time } = state.model.globals;
  const messages = [];
  const scenarioHost = {
    openWindow() {}, async closeWindow() {}, selectWindow() {}, clearWindowText() {},
    drawFace() {}, showText() {}, showTextUtf8(text) { messages.push(text); },
    async waitKey() {}, async confirmYesNo() { return true; },
    async selectMenu() { return 0; }, async selectMenuUtf8() { return 0; },
    playMusic() {}, playGaidenMusic() {}, async showPicture() {}, async sleep() {},
    async screenOp() {}, async refreshBuilding() {}, refreshPanels() {},
    recalcFleetStrength() { return true; }, resumeFleet() { return true; },
    async runDuel() {}, async triggerEnding() {},
  };
  const ctx = {
    state, codec, scenarioData, scenarioHost, rt: { year, month, day, time },
    gaidenAssets: { goodsNames: read("gaiden/data/goods_names") },
    portAssets: { colony: read("gaiden/text/colony") },
  };
  return { ctx, state, messages };
}

const setCommon = (state, number, value) => {
  const addr = M.DS.EXT_COMMON_VARS + number * 4;
  state.set16(addr, value);
  state.set16(addr + 2, 0);
};
for (let chapter = 6; chapter <= 12; chapter++) {
  const { ctx, state } = fixture("miranda");
  const m = state.model;
  const fl = m.fleet(m.heroPerson().fleet);
  assert.equal(fl.homePort, 8);
  fl.cargoAmt = 123;
  m.globals.commonChap = chapter;
  m.globals.commonSec = 0;
  state.set8(M.WorkDS.FLAGS, 3); // F16 set; F17 summoned by the governor.
  setCommon(state, 6, chapter);
  setCommon(state, 30, chapter);
  const scenario = new M.Scenario(ctx);
  assert.equal(await scenario.check(M.ENV_COMMON, 8, 5), 1);
  assert.equal(await scenario.run(M.ENV_COMMON), 0, "summons takes the royal audience path");
  assert.equal(m.globals.commonSec, 1, "arrival advances the commission to its offer");
}
console.log("OK   Gaiden SNR0 chapters 6–12 use the fleet home port regardless of cargo");

{
  const { ctx, state, messages } = fixture("miranda");
  const m = state.model;
  m.globals.heroChap = 255;
  m.globals.port = 8;
  m.globals.commonChap = 10;
  m.globals.commonSec = 0;
  state.set8(M.WorkDS.FLAGS, 3);
  setCommon(state, 6, 10);
  setCommon(state, 30, 10);
  const p = { P: { data: { bld2: read("data/buildings2") } } };
  const palace = new M.Palace({ p, c: ctx, st: state, port: 8 });
  await palace.runAudienceEvents();
  assert.equal(m.globals.commonSec, 2);
  assert.ok(messages.length >= 4);
  assert.match(M.getGaidenGuildWork(ctx, m), /发现物/);
  const d = m.discovery(4);
  d.flags = 0x20;
  d.importance = 100;
  const before = m.heroInfo().rank;
  await palace.runAudienceEvents();
  assert.equal(m.heroInfo().rank, before + 1);
  assert.equal(m.globals.commonChap, 0);
  assert.equal(M.getGaidenGuildWork(ctx, m), null);
}
console.log("OK   Miranda's Genoa audience opens the discovery job and awards her title");

{
  const { ctx, state } = fixture("salvador");
  const m = state.model;
  m.globals.port = 10;
  m.globals.heroChap = 3;
  m.globals.heroSec = 0;
  const fl = m.fleet(60);
  fl.cargoAmt = 0;
  fl.funds = 55;
  const priorHome = fl.homePort;
  const scenario = new M.Scenario(ctx);
  assert.equal(await scenario.check(M.ENV_HERO, 10, 3), 1);
  await scenario.run(M.ENV_HERO);
  assert.equal(m.globals.heroSec, 1);
  assert.equal(fl.cargoAmt, 200);
  assert.equal(fl.funds, 55);
  assert.equal(fl.homePort, priorHome);
}
console.log("OK   Salvador's Naples dock scene writes 200 cargo without overwriting fleet funds");

{
  const slot = new Uint8Array(M.GAIDEN_LEGACY_SLOT_SIZE);
  const data = new DataView(slot.buffer);
  const rawTable = 0x47b8a8, stride = 133;
  const offsets = [0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27];
  for (const bank of [0x42, 0x14c]) {
    for (let i = 0; i < offsets.length; i++) {
      const fleet = bank === 0x42 ? 0 : 69;
      data.setUint32(bank + 4 * i, rawTable + stride * fleet + offsets[i], true);
    }
  }
  const { stateBytes, extBytes } = M.convertGaidenSlotBytes(slot, codec);
  const state = new M.GameState(stateBytes, schema);
  state.setCampaign("gaiden");
  state.loadExtBytes(extBytes);
  const { CARGO_AMT, FUNDS, HOME_PORT } = M.OFF.FLEET;
  const expected = [0x21, HOME_PORT, CARGO_AMT, CARGO_AMT + 1, FUNDS, FUNDS + 1, 0x27];
  for (const [vars, ext, fleet] of [
    [M.ENV_HERO.vars, M.DS.EXT_HERO_VARS, 0], [M.ENV_COMMON.vars, M.DS.EXT_COMMON_VARS, 69],
  ]) {
    for (let i = 0; i < expected.length; i++) {
      const addr = M.DS.TBL_FLEET + stride * fleet + expected[i];
      assert.equal(state.u16(vars + 2 * i), addr);
      assert.equal(state.u16(ext + 4 * i), addr);
      assert.equal(state.u16(ext + 4 * i + 2), 0);
    }
  }
}
console.log("OK   legacy DAT relocates each Win95 fleet field byte in both script banks");
