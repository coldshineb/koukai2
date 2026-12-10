import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { buildSync } from "esbuild";

const bundle = buildSync({
  stdin: { resolveDir: process.cwd(), contents: 'export * from "./web/src/app/palette.ts"; export { Screen } from "./web/src/app/screen.ts";' },
  bundle: true, write: false,
  platform: "node", format: "esm",
}).outputFiles[0].text;
const { Palette, Screen, paletteTables } = await import("data:text/javascript;base64," + Buffer.from(bundle).toString("base64"));

const tables = paletteTables();
assert.deepEqual(Object.keys(tables), ["default", "battle", "heroSelect", "night", "dawn", "day", "dusk", "overcast", "chart", "ships"]);
const raw = Buffer.concat(Object.values(tables).map(x => Buffer.from(x)));
assert.equal(raw.length, 480);
assert.equal(createHash("sha256").update(raw).digest("hex"),
  "61aee5a03e80030f995c232e89208c0270c1f00b945a7eb4cf002619dc907b1f");

tables.day[0] = 15;
assert.equal(paletteTables().day[0], 0);

const screen = new Screen();
const palette = new Palette(screen, {}, paletteTables());
for (const [time, atSea, weather, expected] of [
  [0, false, 0, "night"], [12, false, 0, "dawn"], [24, false, 0, "day"], [48, false, 0, "dusk"],
  [30, true, 3, "overcast"], [30, true, 1, "night"], [30, false, 3, "day"],
]) {
  assert.equal(palette.selectTimePalette(time, atSea, weather), expected);
  assert.deepEqual(palette.target, palette.T[expected]);
  assert.equal(screen.lightingMode, expected);
}
screen.dirty = false;
assert.equal(palette.timeTransition(48), 1);
assert.equal(screen.lightingMode, "dusk");
assert.equal(screen.dirty, true);
const originalDocument = globalThis.document;
globalThis.document = { getElementById: () => null, body: { dataset: {} } };
try {
  let wideFrames = 0;
  let layerDraws = 0;
  screen.ctx = { fillRect() {}, drawImage() { layerDraws++; } };
  screen._layerCanvas = { width: 1280, height: 800 };
  screen.wideRenderer = () => { wideFrames++; };
  screen.present();
  assert.equal(wideFrames, 1);
  assert.equal(layerDraws, 0);
  assert.equal(screen._layerCanvas, null, "wide renderer releases the layer");

  screen.wideRenderer = null;
  screen._layerCanvas = { width: 1280, height: 800 };
  screen.dirty = true;
  globalThis.document.body.dataset.uw2FromOpening = "1";
  screen.present();
  assert.equal(layerDraws, 0);

  delete globalThis.document.body.dataset.uw2FromOpening;
  screen.dirty = true;
  screen.present();
  assert.equal(layerDraws, 1);
} finally {
  if (originalDocument === undefined) delete globalThis.document;
  else globalThis.document = originalDocument;
}
console.log("OK   original palettes and lighting; non-wide screens only show the layer");

