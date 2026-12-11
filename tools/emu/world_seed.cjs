// Test and offline tools resolve the same start variant as the game.
const { buildSync } = require("esbuild");
const fs = require("node:fs"), path = require("node:path");
const root = path.resolve(__dirname, "../..");
const code = buildSync({ stdin: { contents: 'export * from "./web/src/model/gaiden_start.ts"; export * from "./web/src/model/world_seed.ts";', resolveDir: root }, bundle: true, write: false, platform: "node", format: "cjs" }).outputFiles[0].text;
const mod = { exports: {} };
new Function("module", "exports", "require", code)(mod, mod.exports, require);
module.exports = function readWorldSeed(file) {
  const filename = path.resolve(root, "web/assets", file);
  const doc = JSON.parse(fs.readFileSync(filename, "utf8"));
  if (doc.format === "uw2-world-seed-v2") return mod.exports.expandInitialWorld(doc);
  if (doc.format === "uw2-gaiden-world-v3") return mod.exports.expandGaidenWorld(readWorldSeed("data/world.json"), doc);
  if (doc.format === "uw2-gaiden-start-v3") return mod.exports.expandGaidenStart(readWorldSeed(path.join(path.dirname(filename), "world_miranda.json")), doc);
  return doc;
};
