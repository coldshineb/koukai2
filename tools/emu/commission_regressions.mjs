// node tools/emu/commission_regressions.mjs [optional exported UW2 slot]
// Construct quest states in RAM; never modify the source slot or write a build artifact.
import fs from "node:fs";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { createRequire } from "node:module";

const bundled = buildSync({
  stdin: { resolveDir: process.cwd(), loader: "ts", contents: [
    'export { GameState } from "./web/src/model/state";',
    'export { TextCodec, encodeState } from "./web/src/data/state_data";',
    'export { v2ToStateBytes } from "./web/src/save/format";',
    'export { Font } from "./web/src/text/font";',
    'export { Title } from "./web/src/game/title";',
    'export { Scenario, ENV_COMMON } from "./web/src/game/scenario";',
    'export { mainEnding, MainExit } from "./web/src/game/endgame";',
    'export { encodeGaidenExtBuffer } from "./web/src/model/campaign";',
    'export { heroFleet, fleetShipSlot } from "./web/src/model/world_helpers";',
    'export { GameConst, OptionFlag, ShipSlotFlag } from "./web/src/model/flags";',
  ].join("\n") },
  platform: "node", format: "cjs", bundle: true, write: false,
}).outputFiles[0].text;
const box = { exports: {} };
new Function("module", "exports", "require", bundled)(box, box.exports, createRequire(import.meta.url));
const M = box.exports;
const json = name => JSON.parse(fs.readFileSync(`web/assets/${name}.json`, "utf8"));
const schema = json("data/schema"), chars = json("font/charmap");
const codec = new M.TextCodec(chars), font = new M.Font().loadCharmap(chars);
const main = process.argv[2] ? M.v2ToStateBytes(JSON.parse(fs.readFileSync(process.argv[2], "utf8")).state, schema, codec)
  : M.encodeState(json("data/world"), schema, codec);
const miranda = json("gaiden/data/world_miranda");
const gaiden = M.encodeState(miranda, schema, codec), ext = M.encodeGaidenExtBuffer(miranda, codec);
const story = { uw2: json("scenario/story0"), gaiden: json("gaiden/scenario/story0") };
const noop = () => {};
function make(campaign) {
  const state = new M.GameState(campaign === "uw2" ? main : gaiden, schema);
  state.setCampaign(campaign);
  if (campaign === "gaiden") state.loadExtBytes(ext);
  const g = state.model.globals;
  Object.assign(g, { port: 12, year: 22, month: 4, day: 10, time: 18 });
  const host = {
    openWindow: noop, closeWindow: noop, clearWindowText: noop, selectWindow: noop, drawFace: noop,
    showText: noop, showTextUtf8: noop, waitKey: noop, confirmYesNo: () => true,
    refreshPanels: noop, closeAllPictures: noop, screenOp: noop,
  };
  const c = { campaign, state, codec, font, sys: { rng: { random: () => 0 } },
    rt: { year: g.year, month: g.month, day: g.day, time: g.time }, scenarioHost: host,
    scenarioData: { [campaign === "uw2" ? "story" : "gaidenStory"]: { 0: story[campaign] } } };
  const sc = new M.Scenario(c);
  sc.runner.env = M.ENV_COMMON;
  return { state, m: state.model, g, c, host, sc, v: (i, x) => sc.runner.setVar(i, x) };
}
async function enter(h, kind) {
  assert.equal(await h.sc.check(M.ENV_COMMON, h.g.port, kind), 1);
  return h.sc.run(M.ENV_COMMON);
}
let count = 0;
async function test(label, fn) { await fn(); count++; console.log("OK  ", label); }
async function reload(h) {
  const bytes = h.state.exportSaveBytes().slice(), extra = h.state.exportExtBytes();
  h.c.saveFile = { slot: () => bytes, slotCampaign: () => h.c.campaign, slotExtBytes: () => extra };
  assert.equal(await new M.Title(h.c).loadSlot(0), true);
}

for (const ready of [true, false]) {
  await test(`Courier paid exactly once after two loads (endingReady=${ready})`, async () => {
    const h = make("uw2");
    h.g.options = (h.g.options | M.OptionFlag.SCENARIO) & ~M.OptionFlag.ENDING_READY;
    if (ready) h.g.options |= M.OptionFlag.ENDING_READY;
    Object.assign(h.g, { commonChap: 3, commonSec: 0, money: 1000 });
    for (const [i, x] of [[16, 12], [17, 13], [21, 700], [22, 50], [24, 22 * 360 + 5 * 30 + 10]]) h.v(i, x);
    h.state.set8(M.ENV_COMMON.flags, 2);
    await reload(h); await reload(h);
    assert.deepEqual([h.g.commonChap, h.g.commonSec], [3, 0]);
    await enter(h, 6);
    assert.deepEqual([h.g.money, h.g.commonChap, h.g.commonSec], [1700, 0, 0]);
    await reload(h); await enter(h, 6); assert.equal(h.g.money, 1700);
  });
}
for (const [code, chap, expectedChap, mode] of [[15, 11, 0, 3], [15, 3, 3, 3], [0, 3, 3, 2]]) {
  await test(`Clear file code=${code}, incoming chapter=${chap}`, async () => {
    const h = make("uw2");
    Object.assign(h.g, { commonChap: chap, commonSec: 1, heroChap: 2, heroSec: 1 });
    h.g.options |= M.OptionFlag.SCENARIO | M.OptionFlag.ENDING_READY;
    Object.assign(h.c, { scr: { clear: noop }, textOut: { setCursor: noop, puts: noop }, palette: { fadeBlack: noop },
      win: { stack: [] }, message: noop, messageString: () => "", printfString: () => "", composeText: () => "", menu: {}, ui: { stage: { clearStage: noop, hideAllHuds: noop },
        primitives: { showStoryCard: () => true } } });
    let writes = 0;
    const scene = { c: h.c, commands: { save: m => { writes++; assert.equal(m, mode); assert.equal(h.g.commonChap, expectedChap); } } };
    await assert.rejects(M.mainEnding(scene, code), e => e instanceof M.MainExit && e.code === code);
    assert.equal(writes, 1);
    await reload(h);
    assert.equal(h.g.options & M.OptionFlag.ENDING_READY, 0);
    assert.equal(h.g.commonChap, expectedChap);
    assert.equal(h.g.heroChap, code === 15 ? 2 : 0xff);
  });
}

for (const campaign of ["uw2", "gaiden"]) {
  let offered;
  for (const mode of ["open", "blocked", "mixed", "stale", "overloaded"]) {
    await test(`${campaign} merchant freight: ${mode}`, async () => {
      const h = make(campaign), { m, g, sc, host } = h;
      Object.assign(g, { commonChap: 1, commonSec: 0 });
      h.v(16, 12); h.v(17, 13); h.v(23, 0); h.v(24, 2000);
      m.heroPerson().fleet = 0;
      const blockers = [0, 1, 2, 3, 4, 5].filter(x => x !== offered).slice(0, 5);
      for (let i = 0; i < M.GameConst.FLEET_SHIPS; i++) {
        const sv = M.fleetShipSlot(M.heroFleet(m), i);
        sv.flags = i < 3 ? M.ShipSlotFlag.ACTIVE : 0;
        if (i >= 3) continue;
        sv.ship = i;
        m.ship(i).maxCargo = mode === "overloaded" ? 1 : ((mode === "mixed" || mode === "stale") && i === 0 ? 32 : 400);
        const cs = m.crewSlot(i);
        Object.assign(cs, { water: 10, food: 10, ammo: 0, material: 0 });
        for (let k = 0; k < 5; k++) {
          const empty = (mode === "open" || mode === "stale" || mode === "overloaded") && k === 4;
          cs.setCargoGoods(k, mode === "mixed" && i === 0 && k === 1 ? offered : empty ? 0xff : blockers[k]);
          cs.setCargoAmts(k, empty ? 0 : 1);
        }
      }
      let yes = 0;
      host.confirmYesNo = () => {
        yes++;
        if (mode === "stale") for (const i of [1, 2]) {
          m.crewSlot(i).setCargoGoods(4, blockers[4]); m.crewSlot(i).setCargoAmts(4, 1);
        }
        return true;
      };
      await enter(h, 0);
      const goods = sc.runner.getVar(18), qty = sc.runner.getVar(19);
      if (mode === "open") offered = goods; else assert.equal(goods, offered);
      let carried = 0;
      for (let i = 0; i < 3; i++) for (let k = 0; k < 5; k++)
        if (m.crewSlot(i).getCargoGoods(k) === goods) carried += m.crewSlot(i).getCargoAmts(k);
      if (mode === "open") { assert.ok(qty >= 50); assert.deepEqual([yes, carried, g.commonSec], [1, qty, 1]); }
      if (mode === "mixed") assert.deepEqual([qty, yes, carried, g.commonSec], [20, 1, 21, 1]);
      if (mode === "blocked" || mode === "overloaded") assert.deepEqual([qty, yes, carried, g.commonSec], [0, 0, 0, 0]);
      if (mode === "stale") {
        assert.ok(qty >= 50); assert.deepEqual([yes, carried, g.commonSec], [1, 0, 0]);
        assert.equal(sc.runner.getVar(24), 2000, "failed loading must not start the deadline");
        assert.equal(sc.runner.getFlag(0), 0);
      }
    });
  }
}
console.log(`[commissions] ${count}/${count} passed`);
