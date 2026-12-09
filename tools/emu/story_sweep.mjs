// Broad trigger and save/resume smoke tests; targeted suites cover plot preconditions
// and check player-visible outcomes. Each trigger here starts from an isolated checkpoint.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { buildSync } from "esbuild";

const { text: bundle } = buildSync({
  stdin: {
    contents: `
      export { GameState } from "./web/src/game/state.ts";
      export { NewGame } from "./web/src/game/newgame.ts";
      export { Title } from "./web/src/game/title.ts";
      export { Scenario, ENV_COMMON, ENV_HERO } from "./web/src/game/scenario.ts";
      export { TextCodec, encodeState } from "./web/src/game/data.ts";
      export { encodeGaidenExtBuffer } from "./web/src/model/campaign.ts";
      export { OptionFlag } from "./web/src/model/flags.ts";
      export { Rng } from "./web/src/core/sys.ts";
    `,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
}).outputFiles[0];
const M = await import("data:text/javascript;base64," + Buffer.from(bundle).toString("base64"));

const read = file => JSON.parse(fs.readFileSync(path.join("web/assets", file), "utf8"));
const schema = read("data/schema.json");
const codec = new M.TextCodec(read("font/charmap.json"));
const commonAssets = { names: read("data/names.json"), codec, font: { encode: s => codec.encode(s) } };
const gaidenAssets = {
  personNames: read("gaiden/data/person_names.json"),
  goodsNames: read("gaiden/data/goods_names.json"),
};
const colony = read("gaiden/text/colony.json");
const vm = read("scenario/vm.json");
// These include triggers for the palace's inner room and for pre/post sea battles,
// not just entrances that look like ordinary buildings.
const buildings = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 21, 60, 255];

function startWorld(campaign, hero) {
  const isGaiden = campaign === "gaiden";
  const w = read(isGaiden ? `gaiden/data/world_${hero === 0 ? "miranda" : "salvador"}.json` : "data/world.json");
  const st = new M.GameState(M.encodeState(w, schema, codec), schema);
  st.setCampaign(campaign);
  if (isGaiden) st.loadExtBytes(M.encodeGaidenExtBuffer(w, codec));
  st.model.globals.hero = hero;
  new M.NewGame({ state: st, sys: { rng: new M.Rng(92) } }, { skillNames: [] }, new Uint8Array()).init();
  return st;
}

function inputFor(section, trigger, env, home) {
  const ports = trigger.port === 163 ? [home, ...Array.from({ length: env.portMax }, (_, i) => i)] : [trigger.port];
  for (const port of ports) for (const building of trigger.building === 255 ? buildings : [trigger.building]) {
    const match = section.triggers.find(t => (t.port === port || t.port === 163 && port < env.portMax)
      && (t.building === building || t.building === 255));
    if (match === trigger) return [port, building];
  }
  throw new Error("Trigger is shadowed by an earlier one");
}

async function runTrial(seed, docs, doc, chapter, section, port, building, variant, reload) {
  const st = new M.GameState(seed.b, schema);
  st.setCampaign(seed.campaign);
  st.loadExtBytes(seed.exportExtBytes());
  const g = st.model.globals;
  g.options = M.OptionFlag.SCENARIO;
  g.port = port >= 160 ? 255 : port;
  g.time = 18;
  const env = doc.id === 0 ? M.ENV_COMMON : M.ENV_HERO;
  if (doc.id === 0) { g.commonChap = chapter; g.commonSec = section; }
  else { g.heroChap = chapter; g.heroSec = section; }
  // Catarina has already picked up the tavern clue in 4/2 before 4/3 reads
  // v17 as a pointer to the named port. Supply that checkpoint precondition.
  if (seed.campaign === "uw2" && doc.id === 2 && chapter === 4 && section === 3) {
    const cluePort = 3;
    st.set16(env.vars + 16 * 2, cluePort);
    st.set16(env.vars + 17 * 2, st.model.port(cluePort).addr + 4);
  }
  if (variant & 2) {
    const hero = st.model.heroInfo();
    hero.rank = 3;
    hero.tradeFame = hero.pirateFame = hero.adventureFame = 36000;
    g.money = 1000000;
  }

  // The real VM/Title are used on both paths. Input, media and interactive combat
  // are supplied by this host so the comparison is fast and deterministic.
  const trace = [];
  const add = (event, ...args) => trace.push([event, ...args]);
  const noop = () => {};
  const choose = async () => variant & 1;
  const host = {
    openWindow: id => add("open", id),
    closeWindow: async id => add("close", id),
    clearWindowText: noop, selectWindow: noop,
    drawFace: id => add("face", id),
    showText: bytes => add("text", Buffer.from(bytes).toString("hex")),
    showTextUtf8: s => add("utf8", s),
    waitKey: async () => add("wait"),
    selectMenu: choose, selectMenuUtf8: choose,
    confirmYesNo: async () => Boolean(variant & 1),
    playMusic: id => add("music", id),
    playGaidenMusic: id => add("gaidenMusic", id),
    refreshPanels: noop,
    recalcFleetStrength: () => true, resumeFleet: () => true,
    runDuel: async (_s, who, hp) => add("duel", who, hp),
    triggerEnding: async id => add("ending", id),
    showPicture: async (_x, _y, id) => add("picture", id),
    sleep: async () => {}, screenOp: async () => {}, refreshBuilding: async () => {},
  };
  const ctx = {
    ...commonAssets, gaidenAssets, portAssets: { colony },
    state: st, sys: {}, persons: [], scenarioHost: host,
    rt: { year: g.year, month: g.month, day: g.day, time: g.time },
    scenarioData: { vm, [seed.campaign === "gaiden" ? "gaidenStory" : "story"]: docs },
  };
  if (reload) new M.Title(ctx).applyLoad(st.exportSaveBytes().slice(), undefined, st.exportExtBytes());
  const sc = new M.Scenario(ctx);
  sc.duelHp = () => variant & 2 ? 200 : 0;
  const execOne = sc.runner.execOne.bind(sc.runner);
  let steps = 0;
  sc.runner.execOne = step => {
    if (++steps > 20_000) throw new Error("Script exceeded the instruction budget");
    return execOne(step);
  };
  assert.equal(await sc.check(env, port, building), 1, "Entry must match");
  const result = await sc.run(env);
  return { result, trace, world: st.b, ext: st.exportExtBytes() };
}

for (const [campaign, count] of [["uw2", 7], ["gaiden", 3]]) {
  const folder = campaign === "gaiden" ? "gaiden/scenario" : "scenario";
  const docs = Array.from({ length: count }, (_, i) => read(`${folder}/story${i}.json`));
  const seeds = Array.from({ length: count - 1 }, (_, i) => startWorld(campaign, i));
  let entrances = 0;
  let cases = 0;
  for (const doc of docs) {
    const seed = seeds[Math.max(0, doc.id - 1)];
    const env = doc.id === 0 ? M.ENV_COMMON : M.ENV_HERO;
    for (const chapter of doc.chapters.filter(Boolean)) for (const section of chapter.sections.filter(Boolean)) {
      for (const trigger of section.triggers) {
        const tag = `${campaign} SNR${doc.id} ${chapter.chapter}/${section.section} ${trigger.handler}`;
        try {
          assert.ok(section.handlers[trigger.handler], "Missing handler");
          const [port, building] = inputFor(section, trigger, env, seed.model.globals.port);
          for (let v = 0; v < 4; v++) {
            const args = [seed, docs, doc, chapter.chapter, section.section, port, building, v];
            assert.deepEqual(await runTrial(...args, true), await runTrial(...args, false), `after reload (variant ${v})`);
            cases++;
          }
        } catch (err) {
          throw new Error(tag + ": " + err.message, { cause: err });
        }
        entrances++;
      }
    }
  }
  console.log(`[story sweep] ${campaign}: ${entrances} entries, ${cases} save/resume comparisons`);
}
