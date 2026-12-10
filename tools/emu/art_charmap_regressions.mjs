import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";

const root = fileURLToPath(new URL("../../", import.meta.url));
const source = [
  'export { ArtRegistry } from "./web/src/data/art_registry.ts";',
  'export { TextCodec } from "./web/src/data/state_data.ts";',
  'export { Font } from "./web/src/text/font.ts";',
].join("\n");
const out = buildSync({ stdin: { contents: source, resolveDir: root }, bundle: true, write: false, platform: "node", format: "esm" }).outputFiles[0];
const { ArtRegistry, TextCodec, Font } = await import(
  "data:text/javascript;base64," + Buffer.from(out.contents).toString("base64")
);
// 原版字码 → 1.pat / 2.pat 字序 (MAIN.EXE seg0:4554)；运行时的点阵字库已删除，这里只用来核对 charmap 数据不变
function tidx(T) {
  if (T >= 0x30 && T <= 0x39) return T - 0x30;
  if (T >= 0x41 && T <= 0x5a) return T - 0x41 + 10;
  if (T >= 0x61 && T <= 0x7a) return T - 0x61 + 36;
  if (T >= 0x80 && T <= 0xfd) return T - 0x80 + 62;
  return -1;
}
function codeToGlyph(code) {
  const L = code >> 8, T = code & 0xff;
  if (code >= 0x8130 && code <= 0xaf68) {
    if (L === 0x82) return (T >= 0xa0 && T <= 0xf3) ? [1, T - 0xa0 + 0xeb] : null;
    const t = tidx(T); if (t < 0) return null;
    if (L === 0x81) return [1, t + 1];
    if (L === 0x91) return null;
    if (L >= 0x92) return [1, (L - 0x92) * 188 + 591 + t];
    return [1, (L - 0x81) * 188 + 591 + t];
  }
  if (code >= 0xb030 && code <= 0xd8c3) {
    const t = tidx(T); if (t < 0) return null;
    return [2, (L - 0xb0) * 188 + t + 1];
  }
  return null;
}
const json = file => JSON.parse(fs.readFileSync(path.join(root, "web/assets", file), "utf8"));
function check(label, value, digest) {
  assert.equal(createHash("sha256").update(JSON.stringify(value)).digest("hex"), digest, label);
  console.log(label + ": original data preserved");
}

const doc = json("font/charmap.json");
const codec = new TextCodec(doc), font = new Font().loadCharmap(doc);
const rows = [...codec.c2u].sort((a, b) => a[0] - b[0]).map(([code, unicode]) => {
  const positions = codeToGlyph(code);
  assert.ok(positions, code.toString(16));
  const raw = Uint8Array.of(code >> 8, code & 0xff);
  assert.equal(codec.decodeLegacy(raw), unicode);
  assert.equal(font.decodeCode(code), unicode);
  assert.deepEqual(codec.encode(unicode), raw);
  assert.deepEqual(font.encode(unicode), raw);
  return [code, ...positions, unicode];
});
assert.equal(rows.length, 13417);
check("DOS charmap Unicode/glyph identity", rows, "c6ea484ba0f5f29fbe843ee7bd0633ea70a22bc48adf7fb95ecdf68344df4d0c");
const aliases = Object.entries(doc.glyphAliases).sort((a, b) => parseInt(a[0], 16) - parseInt(b[0], 16));
for (const [alias, canon] of aliases) {
  const code = parseInt(alias, 16);
  assert.deepEqual(codeToGlyph(code), codeToGlyph(parseInt(canon, 16)));
  assert.deepEqual(codec.encode("{#" + alias + "}"), Uint8Array.of(code >> 8, code & 0xff));
}
assert.equal(aliases.length, 2632);
check("DOS alias identity", aliases, "a9b5867706549545da980213ca85d69aa07c14e9d3ffa76227d655021a45447d");

const base = json("art/manifest.json"), gaiden = json("art/gaiden/manifest.json");
const art = new ArtRegistry("/assets");
art.manifest = base;
for (const [kind, manifest, digest] of [
  ["UW2", base, "85a5bd9e0812d928cc9a8230668fb8fa22f4bc96fa8cf12e82f8a63a1055612a"],
  ["Gaiden", gaiden, "4e642a93a5249d92d63dcb9d1d9ffd93c4c8a7390411892cb2e8d8e54f6cf73b"],
]) {
  assert.equal(manifest.format, "uw2-art-v2");
  const frames = Object.entries(manifest.duel.fighters).sort().map(([id, sheet]) => {
    const { path: image, w, h, actions } = sheet;
    assert.equal(actions.length, 7);
    const layers = actions.flatMap(({ body, weaponLayers }) => {
      assert.equal(weaponLayers.length, 4);
      return [body, ...weaponLayers];
    });
    return [id, image, w, h, layers.map(layer => layer.map(({ drawOrigin, atlasRect }) => {
      const { x, y, width, height } = atlasRect;
      assert.ok(x >= 0 && y >= 0 && x + width <= w && y + height <= h && width % 8 === 0);
      return { x: drawOrigin.column8px, y: drawOrigin.pixelY, w: width / 8, h: height, sx: x, sy: y, sw: width, sh: height };
    }))];
  });
  assert.equal(frames.length, 7);
  check(kind + " duel sprite frames", frames, digest);
}
check("GRAPH.DAT picture routing", {
  "GRAPH.DAT": Array.from({ length: 65 }, (_, i) => art.graphEntry("GRAPH.DAT", i)),
}, "fa7dc6510fb664831562bd9dc2d8df43b4cbfb0a035daace496f27be03eedf50");
check("Ending picture IDs", Array.from({ length: 60 }, (_, i) => base.ending[i] ?? null), "2155992df7f152c4c2156e6f2e299ec7eb2615db9b0d3263b3610a5bfaa72b45");
assert.equal(art.graphUrl("EVENT2.DAT", 0), "/assets/art/events/event2_00.png");
art.setCampaignOverlay(gaiden, "gaiden");
assert.equal(art.duelFighter("iap1").url, "/assets/art/gaiden/duel/iap1.png");
assert.equal(art.duelFighter("iae1").url, "/assets/art/duel/iae1.png");
assert.equal(art.graphUrl("EVENT2.DAT", 0), "/assets/art/gaiden/events/event_00.png");
