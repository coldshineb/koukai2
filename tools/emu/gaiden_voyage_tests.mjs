import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSync } from "esbuild";

const { outputFiles } = buildSync({
  stdin: {
    contents: `
      export { GameState } from "./web/src/model/state.ts";
      export { TextCodec, encodeState } from "./web/src/data/state_data.ts";
      export { encodeGaidenExtBuffer } from "./web/src/model/campaign.ts";
      export { StoryRunner } from "./web/src/game/story_runner.ts";
      export { SCENARIO_VM } from "./web/src/game/scenario_vm.ts";
      export { ScenarioMemoryAdapter, ENV_HERO } from "./web/src/game/scenario_adapter.ts";
      export { decodeWorldMapJson } from "./web/src/data/bin_json.ts";
      export { GameUI } from "./web/src/ui/presenter.ts";
    `,
    loader: "ts",
    resolveDir: process.cwd(),
  },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
});
const m = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].text).toString("base64"));
const json = path => JSON.parse(readFileSync(new URL("../../web/assets/" + path, import.meta.url), "utf8"));
const no = () => {};

async function withCanvas(test) {
  const original = Object.fromEntries(["document", "window", "requestAnimationFrame", "cancelAnimationFrame", "CustomEvent"]
    .map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const s = { frame: 0, renders: [], frames: new Map() };
  let body;
  class Element extends EventTarget {
    children = [];
    dataset = {};
    style = {};
    parent = null;
    constructor(tag) { super(); this.tagName = tag.toUpperCase(); }
    get isConnected() { return this === body || Boolean(this.parent?.isConnected); }
    append(...nodes) { for (const n of nodes) { n.parent = this; this.children.push(n); } }
    appendChild(n) { this.append(n); return n; }
    remove() {
      const parent = this.parent;
      if (parent) parent.children = parent.children.filter(n => n !== this);
      this.parent = null;
    }
    setAttribute() {}
    focus() { document.activeElement = this; }
    getContext(type) {
      if (type !== "2d") return null;
      return {
        save: no, restore: no, fillRect: no, beginPath: no, arc: no, fill: no,
        drawImage(image, sx, sy) {
          if (image.kind === "sea_ships") s.renders.push({ frame: s.frame, sx, sy });
        },
      };
    }
  }
  body = new Element("body");
  globalThis.document = { body, activeElement: null, createElement: tag => new Element(tag) };
  globalThis.window = new EventTarget();
  globalThis.window.matchMedia = () => ({ matches: false });
  globalThis.CustomEvent ??= class extends Event {};
  let next = 1;
  const start = performance.now();
  globalThis.requestAnimationFrame = fn => {
    const id = next++;
    s.frames.set(id, setImmediate(() => {
      s.frames.delete(id);
      fn(start + ++s.frame * 500);
    }));
    return id;
  };
  globalThis.cancelAnimationFrame = id => {
    if (s.frames.has(id)) clearImmediate(s.frames.get(id));
    s.frames.delete(id);
  };
  try { await test(s); } finally {
    for (const id of s.frames.values()) clearImmediate(id);
    for (const [k, desc] of Object.entries(original)) {
      if (desc) Object.defineProperty(globalThis, k, desc);
      else delete globalThis[k];
    }
  }
}

function setup() {
  const schema = json("data/schema.json");
  const codec = new m.TextCodec(json("font/charmap.json"));
  const world = json("gaiden/data/world_salvador.json");
  const state = new m.GameState(m.encodeState(world, schema, codec), schema);
  state.setCampaign("gaiden");
  state.loadExtBytes(m.encodeGaidenExtBuffer(world, codec));
  const images = Object.fromEntries(["seachip", "sea_ships"].map(kind => [kind, {
    kind, complete: true, naturalWidth: 1024, naturalHeight: 1024,
  }]));
  const preload = [];
  const ctx = {
    state,
    codec,
    font: { encode: s => codec.encode(s) },
    rt: { year: 24, month: 4, day: 8, time: 0 },
    portAssets: {
      worldmap: m.decodeWorldMapJson(json("data/worldmap.json")),
      sea: json("data/sea.json"),
      colony: json("gaiden/text/colony.json"),
    },
    gaidenAssets: {
      personNames: json("gaiden/data/person_names.json"),
      goodsNames: json("gaiden/data/goods_names.json"),
    },
    art: {
      sheetUrl: name => name,
      sheetNormalUrl: () => null,
      sheetMatUrl: () => null,
      sheet: () => ({ cols: 8, rows: 8 }),
      getImage: url => images[url] ?? null,
      preloadUrls: async urls => { preload.push(...urls.filter(Boolean)); },
    },
  };
  ctx.ui = new m.GameUI(document.body, ctx);
  return { state, ctx, preload };
}

await withCanvas(async ({ renders, frames }) => {
  const { state, ctx, preload } = setup();
  const g = state.model.globals;
  state.model.setPartyCrew(1, 71);
  state.model.person(71).fleet = 10;
  state.model.person(71).role = 6;
  g.port = 4;
  g.heroChap = 15;
  g.heroSec = 0;
  const steps = [];
  const host = {
    openWindow: no, closeWindow: async () => {}, clearWindowText: no, selectWindow: no, drawFace: no,
    showText: no, showTextUtf8: t => steps.push(t), waitKey: async () => {},
    selectMenu: async () => 0, selectMenuUtf8: async () => 0, confirmYesNo: async () => true,
    playMusic: no, playGaidenMusic: no, showPicture: async () => {}, sleep: async () => {},
    screenOp: async () => {}, refreshBuilding: async () => {}, refreshPanels: no,
    recalcFleetStrength: () => true, resumeFleet: () => true, runDuel: async () => {},
    triggerEnding: async code => assert.fail("Unexpected ending: " + code),
  };
  const actualVoyage = ctx.ui.workbenches.runGaidenAlgiersVoyage;
  ctx.ui.workbenches.runGaidenAlgiersVoyage = async () => {
    steps.push("航行开始");
    const before = state.exportSaveBytes().slice();
    const ext = state.exportExtBytes().slice();
    await actualVoyage();
    assert.deepEqual(state.exportSaveBytes(), before, "ferry does not reposition fleets or change saved state");
    assert.deepEqual(state.exportExtBytes(), ext);
    steps.push("航行结束");
  };
  const runner = new m.StoryRunner(ctx, new m.ScenarioMemoryAdapter(ctx, no), host, no, () => 200);
  runner.env = m.ENV_HERO;
  runner.chap = 15;
  runner.sec = 0;
  runner.setVmConfig(m.SCENARIO_VM);
  const story = json("gaiden/scenario/story2.json");
  assert(runner.matchTrigger(story, m.ENV_HERO, 4, 7));
  await runner.runHandler(story, m.ENV_HERO);
  assert.equal(steps.filter(t => t === "航行开始").length, 1);
  const start = steps.indexOf("航行开始");
  assert.match(steps[start - 1], /小姐，拜托了/);
  assert.equal(steps[start + 1], "航行结束");
  assert.match(steps[start + 2], /到了/);
  assert.equal(g.heroChap, 16);
  assert.deepEqual(preload, ["seachip", "sea_ships"]);
  assert(renders.some(r => r.frame > 2), "the timed voyage actually drew the sea ship atlas");
  assert.equal(frames.size, 0);
  assert.equal(document.body.children.length, 0);
  assert.equal(document.body.dataset.uw2WidePrompt, undefined);
});

await withCanvas(async ({ frames }) => {
  const { ctx } = setup();
  const focused = document.createElement("button");
  document.body.appendChild(focused);
  focused.focus();
  document.body.dataset.uw2WidePrompt = "open";
  const done = ctx.ui.workbenches.runGaidenAlgiersVoyage();
  assert.equal(document.body.children.length, 2, "voyage occupies an overlay until skip or completion");
  const esc = new Event("keydown", { cancelable: true });
  Object.defineProperty(esc, "key", { value: "Escape" });
  window.dispatchEvent(esc);
  assert(esc.defaultPrevented, "skip cannot leak Escape into the next dialogue");
  await done;
  assert.equal(frames.size, 0);
  assert.deepEqual(document.body.children, [focused]);
  assert.equal(document.activeElement, focused);
  assert.equal(document.body.dataset.uw2WidePrompt, "open", "preserve outer script input lock");
});

console.log("[gaiden_voyage] 2/2 passed: chapter 15 voyage, skip and input restoration");
