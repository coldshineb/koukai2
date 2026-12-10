// Compare shipped scene assets to the previous reviewed extraction, without needing a Gaiden CD.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { buildSync } from "esbuild";

const entry = ["game/gaiden_intro", "game/gaiden_ending", "data/name_items", "data/state_data"]
  .map(p => `export * from "./web/src/${p}.ts";`).join("\n");
const bundle = buildSync({ stdin: { contents: entry, resolveDir: process.cwd() }, write: false, bundle: true, format: "esm", platform: "node" });
const U = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
const json = p => JSON.parse(readFileSync("web/assets/" + p + ".json", "utf8"));
const canon = x => Array.isArray(x) ? x.map(canon)
  : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map(k => [k, canon(x[k])])) : x;
const digests = {
  "data/names": "493d268061052a5a727afbe5daccde521c16a4ed33ec2d0a0aa589fb7d2705cb",
  "gaiden/data/person_names": "d1303246e83d7f39cbf365c33051495b37307693e44465ed08acc6e8942ec11c",
  "gaiden/data/goods_names": "02d7fc5e319866d7fba59f24eece2edf5dabb519f3ca44010f4b5ef1c4b7d822",
  "gaiden/data/intro_data": "95dc0e5c0c07ad8d735fef63fb6da096036a0bf5bdc9cc090e5e722ab24b0d65",
  "gaiden/data/ending_data": "ed00d6dd427eb25dd6d7481436cb5296bf92d6e42b443b828cc149a8802fce15",
  "data/ending_scripts": "73eef4a00a06958e2f1d53c320ad672156c3ad635dd660bbd806f66367bb3fc7"
};
const same = (name, value) => assert.equal(
  createHash("sha256").update(JSON.stringify(canon(value))).digest("hex"), digests[name], name,
);

const { format: nFmt, ...nameCatalog } = json("data/names");
assert.equal(nFmt, "uw2-name-catalog-v2");
assert.ok(Object.values(nameCatalog).every(group => Array.isArray(group) && group.every(s => typeof s === "string")));
same("data/names", nameCatalog);

const people = json("gaiden/data/person_names");
const { entries: goods, format: gFmt } = json("gaiden/data/goods_names");
assert.equal(people.format, "gaiden-person-names-v2");
assert.equal(gFmt, "gaiden-goods-names-v2");
assert.equal(people.entries.length, 216);
assert.equal(goods.length, 46);
const codec = new U.TextCodec(json("font/charmap"));
const given = people.entries.map((r, i) => U.legacyGaidenPersonName(people, i, "given"));
const family = people.entries.map((r, i) => U.legacyGaidenPersonName(people, i, "family"));
for (const s of [...given, ...family, ...goods.map(g => g.legacyName ?? g.name)]) assert.equal(codec.decode(codec.encode(s)), s);
same("gaiden/data/person_names", { given, family, givenUtf8: people.entries.map(r => r.given), familyUtf8: people.entries.map(r => r.family) });
same("gaiden/data/goods_names", { items: goods.map(g => g.name), itemsTrad: goods.map(g => g.legacyName ?? g.name) });

const intro = json("gaiden/data/intro_data");
assert.equal(intro.format, "gaiden-intro-v2");
const { genoaStreet, genoaApproach, genoaDocks } = intro.miranda;
const { algiersNight, pursuit } = intro.salvador;
const start = ({ x, y, heading }) => ({ x, y, dir: U.introHeadingDir(heading) });
const course = leg => leg.map(({ heading, steps }) => [U.introHeadingDir(heading), steps]);
assert.equal(algiersNight.bgm, 13);
assert.deepEqual(pursuit.targetLead, { start: 4.5, end: 1.1 });
same("gaiden/data/intro_data", {
  miranda: {
    act1Title: genoaStreet.title, act1Prologue: genoaStreet.prologue, act1Dialog: genoaStreet.dialog,
    act2Title: genoaApproach.title, seaStart: start(genoaApproach.start), seaBgm: genoaStreet.bgm,
    leg1: course(genoaApproach.outboundLeg), midSeaDialog: genoaApproach.midSeaDialog, leg2: course(genoaApproach.arrivalLeg),
    act3Title: genoaDocks.title, act3Dialog: genoaDocks.dialog,
  },
  salvador: {
    act1Dialog: algiersNight.dialog, act2Title: pursuit.title, playerStart: start(pursuit.start), seaBgm: pursuit.bgm,
    chasePath: course(pursuit.course), boardDialog: pursuit.boardingDialog, postDuelDialog: pursuit.postDuelDialog, yorkDialog: pursuit.yorkDialog,
  },
});

const gd = json("gaiden/data/ending_data");
assert.equal(gd.format, "gaiden-ending-v2");
const { home, letter } = gd.miranda;
const { tavern, tavernIntroduction, wantedPoster, posterCloseUp } = gd.salvador;
const legacyText = text => text.replace(/\{(year|month|day)\}/g, "%w").replace(/\{(given|family)\}/g, "%s");
const line = ({ speaker, portrait, text }) => ({ speaker, portrait, text: legacyText(text) });
const rows = block => block.filter(c => c.kind === "line").map(line);
const sequence = block => block.map(c => c.kind === "line" ? c.position : "close");
assert.deepEqual(sequence(home.dialog), ["bottom", "top", "bottom"]);
assert.deepEqual(sequence(tavernIntroduction), ["top", "top", "bottom", "close", "top", "bottom", "close"]);
assert.deepEqual(sequence(wantedPoster.dialog), ["top", "bottom", "top", "bottom", "top", "bottom", "top", "top", "bottom", "bottom", "bottom", "bottom", "top", "bottom", "close"]);
assert.deepEqual(sequence(posterCloseUp.dialog), ["top", "bottom"]);
assert.deepEqual([letter.eventArt, letter.changeArt.eventArt, wantedPoster.eventArt, posterCloseUp.eventArt], [8, 9, 10, 11]);
assert.equal(letter.lines[letter.changeArt.afterLine], "");
assert.equal(letter.changeArt.afterLine, 26);
for (const [key, spec] of Object.entries(gd.badEndings)) assert.equal(spec.layout, ["retire", "journal", "duelDefeat"].includes(key) ? "textOnly" : "shipwreckArt");
assert.equal(U.formatGaidenEndingText("{given}/{year}/{family}/{given}", 1525, 1, 1, "A$&", "B"), "A$&/1525/B/A$&");
same("gaiden/data/ending_data", {
  miranda: { location: home.location, introDialog: rows(home.dialog), letterLines: letter.lines, punchline: letter.reply.text },
  salvador: { location: tavern.location, dialog: [...rows(tavernIntroduction), ...rows(wantedPoster.dialog), ...rows(posterCloseUp.dialog)] },
  badEndings: Object.fromEntries(Object.entries(gd.badEndings).map(([key, { template }]) => [key, legacyText(template)])),
});

const main = json("data/ending_scripts");
assert.equal(main.format, "uw2-ending-scripts-v2");
assert.equal(main.heroes.filter(h => h.summary.rank9Art).length, 2, "only distinct rank-9 ending illustrations are overrides");
same("data/ending_scripts", {
  faceToPortrait: main.speakers.map(s => s.portrait),
  faceNames: main.speakers.map(s => s.name),
  heroes: main.heroes.map(h => ({
    prologueLines: h.prologue.map(l => l.kind === "close" ? { closeAll: true } : { pos: l.position, face: l.speakerId, text: l.text }),
    finalPic: h.summary.art, finalText: h.summary.text, rank9FinalPic: h.summary.rank9Art ?? h.summary.art,
    flashbacks: h.flashbacks, finalePic: h.finale.artId, finalePosePic: h.finale.poseArtId,
  })),
  rank9: main.rank9,
  epilogueLines: main.epilogueLines,
});
console.log("Scene assets: 15 UW2 name groups, 216 Gaiden name rows, 46 goods, intro routes, both victory endings and all six bad endings unchanged");
