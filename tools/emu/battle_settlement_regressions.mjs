// node tools/emu/battle_settlement_regressions.mjs
// Optional: UW2_BATTLE_TEST_SLOT points to an exported V2 slot. It is read only;
// boundary states are constructed on new in-memory copies, never on the player's slot.
import assert from "node:assert/strict";
import fs from "node:fs";
import { buildSync } from "esbuild";

const entry = [
  "game/state", "game/data", "save/format", "game/gaiden_fortress", "game/combat_lifecycle",
  "core/keep_alive", "scenes/battle", "scenes/buildings", "scenes/duel",
  "model/world_helpers", "model/flags",
].map(path => `export * from "./web/src/${path}.ts";`).join("\n");
const built = buildSync({ stdin: { contents: entry, resolveDir: process.cwd() }, platform: "node", format: "esm", bundle: true, write: false });
const U = await import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].contents).toString("base64"));
const json = path => JSON.parse(fs.readFileSync(path, "utf8").replace(/^\uFEFF/, ""));
const data = name => json("web/assets/data/" + name + ".json");
const schema = data("schema"), codec = new U.TextCodec(json("web/assets/font/charmap.json"));
const base = U.encodeState(data("world"), schema, codec);
const fixture = process.env.UW2_BATTLE_TEST_SLOT;
const snapshot = fixture ? U.v2ToStateBytes(json(fixture).state, schema, codec, base) : base;
const noop = () => {}, done = async () => {};
const battleData = data("battle"), duelData = data("duel");
const roundtrip = st => {
  const save = U.createSaveSlotV2(0, st.exportSaveBytes(), undefined, schema, codec);
  return new U.GameState(U.v2ToStateBytes(save.state, schema, codec, base), schema).model;
};
function make() {
  const state = new U.GameState(snapshot, schema), m = state.model;
  const c = { state, codec, prefs: { unlockCashCap: true, fixPalaceHeroCaptain: true },
    sys: { rng: { random: () => 0 } }, palette: { fadeBlack: done }, scr: { clear: noop },
    ui: { stage: { pushStage: () => ({}), popStage: noop, hideDuelHud: noop,
      deactivateBattleStage: noop, syncBattleAfterSubscene: noop }, primitives: {}, workbenches: {} },
    con: {}, message: noop, menuItems: () => [], menu: { waitPrompt: done, popupMenu: async () => 2 },
    persons: new Uint16Array(256) };
  const b = Object.assign(Object.create(U.Buildings.prototype), { c, p: { panels: noop }, crewSpeaks: noop, closeTalk: done, distribute: done });
  const sea = { c, b, P: { battle: battleData, duel: { J: duelData }, data: { nations: Array(7).fill("41") } }, fleet: U.heroFleet(m).addr };
  const nb = new U.NavalBattle(sea);
  Object.assign(nb, { closeAllWin: done, talkWin: done, fadeOutField: done, fadeIn: done, redraw: noop, drawPanel: noop, msgArea: noop });
  return { state, nb, c, b, m, sea };
}
const tests = [];
const test = (name, f) => tests.push([name, f]);
const E = 0x97e8, B = 0x98f0, A = 0x9800, stride = 0x18;
function prizes(count = 1) {
  const h = make(), { nb, c, m } = h;
  m.globals.hero = 0; m.person(0).fleet = 0;
  for (let i = 0; i < 40; i++) {
    const s = U.heroOrDockSlot(m, i);
    s.flags = 0; s.ship = 0xff; m.ship(i).type = 0xff; m.crewSlot(i).captain = 0xff;
  }
  for (let i = 0; i < U.GameConst.PARTY_SLOTS; i++) m.setPartyCrew(i, 0xff);
  const owned = U.heroShipSlot(m, 0);
  owned.ship = 0; owned.flags = 16; owned.crew = 44; m.crewSlot(0).captain = 0;
  m.ship(0).type = 3; m.ship(0).maxCrew = 82;
  for (let i = 0; i < 2; i++) { m.setPartyCrew(i, 3 + i); m.person(3 + i).role = 6; }
  const F = m.fleet(1); F.cargoGood = 0xff; F.cargoAmt = 0; m.person(10).fleet = 1;
  nb.set16(E, B); nb.set16(E + 4, F.addr); nb.set8(E + 6, 10);
  for (let i = 0; i < count; i++) {
    const T = B + i * stride, S = U.fleetShipSlot(F, i), R = m.ship(41 + i);
    S.ship = 41 + i; S.flags = 16; S.crew = 90; S.durability = S.maxDurability = 70;
    R.type = i + 1; R.maxCrew = 125; R.maxCargo = 45;
    nb.set16(T + 2, S.addr); nb.set16(T + 4, i); nb.set8(T + 0xd, 0x10 + i);
    nb.set16(T + 8, i + 1 < count ? T + stride : 0);
  }
  c.ui.workbenches.runBattleCaptureSelect = async () => [{ index: 0 }];
  return { ...h, F };
}
const assign = (m, i, id, flag) => {
  const s = U.heroOrDockSlot(m, i); s.flags = flag; s.ship = id; m.ship(id).type = 3;
};
for (const which of ["full records", "nine active + one under construction", "no captain"]) {
  test("capture refuses without mutating fleet: " + which, async () => {
    const { nb, c, state, m, F } = prizes();
    if (which === "full records") for (let i = 0; i < 40; i++) m.ship(i).type = 3;
    if (which.startsWith("nine")) { for (let i = 1; i < 10; i++) assign(m, i, i, i === 9 ? 32 : 16); assign(m, 10, 10, 16); m.crewSlot(10).captain = 132; }
    if (which === "no captain") { m.person(3).role = 2; m.person(4).role = 2; }
    let offered = false; c.ui.workbenches.runBattleCaptureSelect = async () => { offered = true; return [{ index: 0 }]; };
    const before = state.b.slice();
    await nb.capture(E);
    assert.equal(offered, false);
    assert.equal(await nb.captureShip(U.fleetShipSlot(F, 0).addr, 3, { skipPrompt: true }), false);
    assert.deepEqual(state.b, before);
  });
}
test("record and berth limits are independent; reserved legacy ids and duplicate picks are not allocated", async () => {
  const { nb, c, state, m } = prizes(2);
  for (let i = 0; i < 40; i++) m.ship(i).type = i === 1 || i === 2 ? 0xff : 3;
  assign(m, 10, 1, 32); m.ship(1).type = 0xff; // occupied by an old dock slot even though its record looks empty
  c.ui.workbenches.runBattleCaptureSelect = async (_, opts) => {
    assert.equal(opts.left, 1); assert.equal(opts.count, 2);
    return [{ index: -1 }, { index: 1 }, { index: 1 }, { index: 0 }];
  };
  await nb.capture(E);
  const restored = roundtrip(state), newShip = U.heroShipSlot(restored, 1);
  assert.equal(newShip.ship, 2); assert.equal(restored.ship(2).type, 2); assert.equal(restored.ship(0).type, 3);
  assert.equal(U.heroShipSlot(restored, 2).flags, 0); assert.equal(restored.crewSlot(1).captain, 3);
  assert.equal(restored.person(3).role, 2); assert.equal(restored.person(4).role, 6);
  assert.equal(restored.dockSlot(0).ship, 1);
});
test("selection revalidates berth, record, and captain after the modal yields", async () => {
  for (const what of ["berth", "record", "captain"]) {
    const { nb, c, state, m } = prizes();
    let before;
    c.ui.workbenches.runBattleCaptureSelect = async () => {
      if (what === "berth") for (let i = 1; i < 10; i++) assign(m, i, i, 32);
      if (what === "record") for (let i = 0; i < 40; i++) m.ship(i).type = 3;
      if (what === "captain") { m.person(3).role = 2; m.person(4).role = 2; }
      before = state.b.slice(); return [{ index: 0 }];
    };
    await nb.capture(E); assert.ok(before); assert.deepEqual(state.b, before, what);
  }
});
test("retreating escort is neither selectable nor stripped of its share of cargo", async () => {
  const { nb, c, b, F } = prizes(2), T = B + stride;
  nb.set16(0x9bc2, T); nb.set16(T + 4, 20 * 52); nb.set16(B + 4, 20 * 52 + 1);
  nb.set8(0x9bef, 0); nb.set8(0x9bf0, 18); nb.set8(nb.mapAt(0, 20), 0);
  nb.erase = noop; nb.goalFlee(); assert.ok(nb.u8(T + 0xc) & 0x40);
  F.cargoGood = 10; F.cargoAmt = 20;
  c.ui.workbenches.runBattleCaptureSelect = async (_, opts) => { assert.deepEqual(opts.slots, [U.fleetShipSlot(F, 0).addr]); return []; };
  let cargo = 0; b.distribute = async (_types, amounts) => { cargo = amounts[4]; }; b.fleetTable = noop;
  await nb.capture(E); assert.equal(cargo, 10);
  U.fleetShipSlot(F, 0).durability = 0; c.ui.workbenches.runBattleCaptureSelect = () => assert.fail("escaped-only prize");
  cargo = 0; await nb.capture(E); assert.equal(cargo, 0);
});
test("national surrender keeps two thirds at and beyond original cap", async () => {
  for (const amount of [600_000_000, 1_073_741_824, 1_500_000_000, 2_000_000_000]) {
    const { nb, m, b, state } = make(); m.person(10).fleet = 10; m.person(10).face = 1; nb.set8(0x97e6, 10);
    b.money = amount; await nb.parleyEnemy();
    assert.equal(b.money, Math.trunc(amount * 2 / 3)); assert.equal(nb.u8(0x9bfb), 9);
    assert.equal(roundtrip(state).globals.money, Math.trunc(amount * 2 / 3));
  }
});
async function withDuelOutcome(f) {
  const { body, exp } = U.Duel.prototype;
  U.Duel.prototype.body = async function () { this.set8(0x9c2a, 200); }; U.Duel.prototype.exp = done;
  try { await f(); } finally { Object.assign(U.Duel.prototype, { body, exp }); }
}
test("winning a reinforcement duel empties actual saved crew, not scratch", () => withDuelOutcome(async () => {
  const { nb, m, state } = make(), es = U.fleetShipSlot(m.fleet(2), 0);
  es.flags = 16; es.crew = 83; es.durability = 70; es.ship = 41;
  nb.set16(0x9bc2, A); nb.set16(A, m.person(0).addr); nb.set16(B, m.person(11).addr);
  nb.set16(B + 2, es.addr); nb.set8(B + 0xd, 0x70); nb.W[es.addr] = 91;
  await nb.duel(1, B); assert.equal(es.crew, 0); assert.equal(nb.alive(B), false);
  assert.equal(nb.W[es.addr], 91); assert.equal(U.fleetShipSlot(roundtrip(state).fleet(2), 0).crew, 0);
}));
test("one surviving turret blocks a core duel and lethal shell; last turret down lets duel proceed", () => withDuelOutcome(async () => {
  const { nb, m, state } = prizes(2), core = U.fleetShipSlot(m.fleet(1), 0), turret = U.fleetShipSlot(m.fleet(1), 1);
  state.setCampaign("gaiden"); m.ship(core.ship).type = 25; m.ship(turret.ship).type = 26;
  core.durability = core.crew = 1; turret.durability = 4;
  const user = U.heroShipSlot(m, 0); user.crew = 201;
  nb.set16(0x9bc2, A); nb.set16(A + 2, user.addr); nb.set16(A, m.person(0).addr); nb.set16(B, m.person(60).addr);
  nb.set8(A + 0xd, 0x80); nb.confirm = async () => 1; nb.power = () => 1;
  nb.markTargets = () => 1; nb.pickTarget = async () => B; // select the core for an adjacent attack
  assert.equal(U.isFortressCoreProtected(nb, B), true);
  assert.equal(await nb.attack(), 1); assert.equal(nb.u8(0x9bfb), 0); assert.match(nb._wideMsg, /炮台/);
  nb.damage(B); assert.equal(core.durability, 1); assert.equal(core.crew, 1);
  nb.set16(0x9bc2, B); nb.set16(0x9bc0, E); nb.set16(0x97e0, A); nb.set16(0x97e4, nb.heroFleet);
  nb.abil = () => 250; nb.meleePower = () => 2; nb.boardAnim = done; // retaliation would remove the core's last crew
  await nb.board(A); assert.equal(nb.u8(0x9bfb), 0); assert.equal(core.crew, 1);
  nb.set16(0x9bc2, A);
  turret.durability = 0; assert.equal(U.isFortressCoreProtected(nb, B), false);
  assert.equal(await nb.attack(), 1); assert.equal(nb.u8(0x9bfb), 6);
}));
test("enemy challenge, defeat resolution, and return-to-sea all block emergency save with both HUDs hidden", () => withDuelOutcome(async () => {
  const { nb, c, m } = make(); nb.set16(0x9bc2, A); nb.set16(A, m.person(10).addr); nb.set16(B, m.person(0).addr);
  let writes = 0; c.rt = { year: 50, month: 3, day: 3, time: 36 }; c.saveFile = { store: { saveAuto: () => { writes++; } } };
  const inspect = new U.TabKeepAlive({ isBrowser: false, autoSaveIntervalMs: 0, minAutoSaveGapMs: 0,
    canAutoSave: () => !U.isCombatInProgress(c), performAutoSave: () => U.saveEmergencyAutoSnapshot(c) });
  let phases = 0;
  const blocked = reason => {
    assert.equal(Boolean(c.scr._battleHudActive || c.scr._duelHudActive), false);
    assert.equal(U.isCombatInProgress(c), true);
    assert.equal(U.saveEmergencyAutoSnapshot(c), false);
    assert.equal(inspect.triggerAutoSave(reason), false); phases++;
  };
  c.ui.primitives.showStoryCard = async () => { blocked("pagehide"); return true; };
  nb.allies = async () => blocked("hidden"); nb.open = async () => 0;
  nb.mainLoop = async () => { await nb.duel(0, B); blocked("freeze"); };
  nb.after = async () => blocked("beforeunload"); nb.backToSea = async () => blocked("pagehide");
  try {
    await nb.run(0, 10, 255, 255); assert.equal(phases, 5); assert.equal(writes, 0);
    assert.equal(inspect.triggerAutoSave("pagehide"), true); assert.equal(writes, 1);
    nb.open = async () => { throw new Error("aborted setup"); };
    await assert.rejects(nb.run(0, 10, 255, 255), /aborted setup/); assert.equal(U.isCombatInProgress(c), false);
  } finally { inspect.dispose(); }
}));

for (const [name, f] of tests) { await f(); console.log("ok:", name); }
console.log(`${tests.length} battle settlement regressions passed (${fixture ? "V2 fixture copy" : "bundled world"}).`);
