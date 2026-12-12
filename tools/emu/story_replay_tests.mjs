// tools/emu/story_replay_tests.mjs — 剧情回放回归：每个剧情入口在全新世界上各跑两遍（是 / 选项 0，否 / 选项 1），
// 记录对界面的调用、返回值、警告和跑完后的完整存档，取哈希和基准比对。任何剧情行为的变化都会被发现。
// 用法: node tools/emu/story_replay_tests.mjs            比对基准
//       node tools/emu/story_replay_tests.mjs --update   有意改动剧情行为后，重写基准
//       node tools/emu/story_replay_tests.mjs --show 片段 把 id 含该片段的运行详情写到 tools/work/story_replay_detail.json
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { buildSync } from "esbuild";

const require = createRequire(import.meta.url);
const readWorldSeed = require("./world_seed.cjs");
const ROOT = process.cwd();
const BASELINE = path.join(ROOT, "tools/emu/story_replay_baseline.json");
const update = process.argv.includes("--update");
const showAt = process.argv.indexOf("--show");
const show = showAt > 0 ? process.argv[showAt + 1] : null;

const js = buildSync({
  stdin: {
    contents: `
      export { GameState } from "./web/src/model/state.ts";
      export { StoryRunner } from "./web/src/game/story/runner.ts";
      export { StoryStateAccess, ENV_COMMON, ENV_HERO } from "./web/src/game/story/adapter.ts";
      export { NAME_CATALOG } from "./web/src/text/name_catalog.ts";
      export { expandGaidenScriptNames } from "./web/src/data/name_items.ts";
      export { parseStoryDoc } from "./web/src/game/story/resource.ts";
    `,
    resolveDir: ROOT, loader: "ts",
  },
  bundle: true, platform: "node", format: "esm", write: false,
}).outputFiles[0].text;
const M = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));

const A = path.join(ROOT, "web/assets");
const J = p => JSON.parse(fs.readFileSync(path.join(A, p), "utf8"));
const load = p => M.parseStoryDoc(J(p));
const worlds = { uw2: readWorldSeed("data/world.json"), miranda: readWorldSeed("gaiden/data/world_miranda.json"), salvador: readWorldSeed("gaiden/data/world_salvador.json") };
const scriptNames = M.expandGaidenScriptNames(J("gaiden/data/script_names.json"));
const colony = { uw2: J("text/colony.json"), gaiden: J("gaiden/text/colony.json") };
const norm = v => v instanceof Uint8Array ? new TextDecoder().decode(v) : Array.isArray(v) ? v.map(norm) : v;
const canon = x => Array.isArray(x) ? x.map(canon) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map(k => [k, canon(x[k])])) : x;

const docs = [];
for (let n = 0; n < 7; n++) docs.push(["uw2", n, load(`scenario/story${n}.json`)]);
for (let n = 0; n < 3; n++) docs.push(["gaiden", n, load(`gaiden/scenario/story${n}.json`)]);

const out = {};
let errors = 0;
for (const [camp, n, doc] of docs) {
  const env = n === 0 ? M.ENV_COMMON : M.ENV_HERO;
  const world = camp === "uw2" ? worlds.uw2 : n === 2 ? worlds.salvador : worlds.miranda;
  for (const [ci, ch] of doc.chapters.entries()) {
    if (!ch) continue;
    for (const [si, sec] of ch.sections.entries()) {
      if (!sec) continue;
      for (const [key, h] of Object.entries(sec.handlers)) {
        const tr = sec.triggers.find(t => t.handler === key) ?? { port: 0, building: 0 };
        for (const variant of [0, 1]) {
          const id = `${camp}/story${n}|${ci}|${si}|${key}|${variant}`;
          const st = M.GameState.fromCurrentState(structuredClone(world));
          if (camp === "gaiden") st.setCampaign("gaiden");
          if (n > 0) st.model.globals.hero = n - 1;
          const calls = [];
          let budget = 20000;
          const answers = { confirmYesNo: async () => variant === 0, selectMenu: async () => variant, selectMenuUtf8: async () => variant, resumeFleet: () => true, recalcFleetStrength: () => true };
          const host = new Proxy({}, { get(_t, name) {
            if (typeof name !== "string" || name === "then" || name === "discardItem") return undefined;
            return (...args) => {
              if (--budget < 0) throw Error("host call budget exceeded");
              let rec = name, a = args.map(norm);
              if (name === "showTextUtf8") rec = "showText";
              if (name === "selectMenuUtf8") rec = "selectMenu";
              if (rec === "selectMenu") a = [a[0].map(s => String(s).replace(/[\s\u3000]+/g, ""))];
              if (rec === "showText") a = [String(a[0]).trim()];
              // 窗口调用只记窗口号 / 头像号（窗口坐标和文字颜色不记）
              if (rec === "openWindow" || rec === "closeWindow" || rec === "drawFace") a = [a[0]];
              else if (rec === "clearWindowText" || rec === "selectWindow") a = [];
              else if (rec === "showPicture") a = [a[a.length - 1]];
              calls.push([rec, ...a.filter(x => typeof x !== "object" || Array.isArray(x))]);
              return answers[name] ? answers[name]() : undefined;
            };
          } });
          const ctx = { state: st, names: M.NAME_CATALOG, rt: { year: 24, month: 4, day: 8, time: 9 },
            gaidenAssets: { scriptNames }, portAssets: { colony: colony[camp] }, persons: [], launchSeaFortressBattle: async () => 0 };
          const warns = [];
          const mem = new M.StoryStateAccess(ctx, w => warns.push(w));
          const runner = new M.StoryRunner(ctx, mem, host, w => warns.push(w));
          let steps = 200000;
          const execOne = runner.execOne.bind(runner);
          runner.execOne = s => { if (--steps < 0) throw Error("step budget exceeded"); return execOne(s); };
          runner.env = env; runner.chap = ci; runner.sec = si; runner.handler = h; runner.triggerPort = tr.port; runner.b876 = runner.buildingKind = tr.building;
          let err = null, ret;
          try { ret = await runner.runHandler(doc, env); } catch (e) {
            err = String(e?.message ?? e).slice(0, 200);
            console.error(`ERROR ${id}: ${err}`);
            errors++;
          }
          const rec = { calls, ret, err, warns, state: canon(st.captureNamedState()) };
          const s = JSON.stringify(rec);
          out[id] = crypto.createHash("sha1").update(s).digest("hex").slice(0, 16);
          if (show && id.includes(show)) {
            fs.mkdirSync(path.join(ROOT, "tools/work"), { recursive: true });
            fs.writeFileSync(path.join(ROOT, "tools/work/story_replay_detail.json"), JSON.stringify({ id, ...rec }, null, 1));
          }
        }
      }
    }
  }
}

const runs = Object.keys(out).length;
if (errors) {
  console.error(`[story_replay] ${errors} handlers failed. Baseline unchanged.`);
  process.exit(1);
}
if (update) {
  fs.writeFileSync(BASELINE, JSON.stringify(out) + "\n");
  console.log(`[story_replay] baseline written: ${runs} runs (${errors} ended with an error)`);
  process.exit(0);
}
const base = JSON.parse(fs.readFileSync(BASELINE, "utf8"));
const changed = Object.keys(out).filter(k => base[k] !== out[k]);
const missing = Object.keys(base).filter(k => !(k in out));
if (changed.length || missing.length) {
  for (const k of changed.slice(0, 30)) console.log(`DIFF ${k}${k in base ? "" : " (new entry)"}`);
  for (const k of missing.slice(0, 30)) console.log(`GONE ${k}`);
  console.log(`[story_replay] ${changed.length} changed, ${missing.length} missing of ${runs} runs. Inspect with --show <id>; if the change is intended, rerun with --update.`);
  process.exit(1);
}
console.log(`[story_replay] passed=${runs} failed=0`);
