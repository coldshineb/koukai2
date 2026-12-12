// Focused sea regression scenarios. Optional: UW2_EXPLORATION_SLOT=<read-only V2 save>.
import fs from "node:fs";
import assert from "node:assert/strict";

export async function testSeaExploration({ M, test, withFakeDom, createHubHarness }) {
  const json = p => JSON.parse(fs.readFileSync(p, "utf8"));


  const fixture = process.env.UW2_EXPLORATION_SLOT;
  const host = () => {
    const { cmd, m } = createHubHarness(M);
    if (fixture) cmd.st.restoreCurrentState(M.namedWorldFromSave(M.validateSaveSlot(json(fixture)).state));
    const c = Object.assign(cmd.c, { state: cmd.st, sys: { rng: { random: () => 0 } },
      prefs: { fixPirateChase: true }, rt: { time: 23, day: 2, month: 1, year: 30 },
      palette: {}, scr: {}, portAssets: {} });
    const s = Object.assign(Object.create(M.SeaScene.prototype), { c, P: c.portAssets,
      seaPanel() {}, seaView() {}, timeAbort: () => false, landFlag: 0, landVisitId: 0 });
    const f = M.heroFleet(m);
    return { s, m, f, c };
  };

  await test("Sea: the wharf departure button enters through the protected port departure path", () => withFakeDom(async ({ fakeBody, findAll }) => {
    const { s, m, f } = host();
    m.globals.port = 0; f.x = 118; f.y = 358;
    const entries = []; s.enterSea = opts => { entries.push(opts); m.globals.port = null; };
    s.foodDaily = s.waterDaily = () => {};
    const open = M.runDomWharfWorkbench(s.b);
    const button = findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "出航")[0];
    assert.ok(button && !button.disabled);
    button.dispatch("click", {});
    await open;
    assert.deepEqual(entries, [{ fromPort: true }]);
  }));

  await test("Sea: native camp bits restore coast, desert and village on fresh and reused scenes", async () => {
    const { s, m, c } = host();
    m.globals.port = null; m.globals.discoveryId = null; m.heroPerson().setStats(7,100);
    c.ui = { workbenches: { runLandHub: () => {} } };
    for (const [bits, stale, expected] of [[8,0,1], [16,1,0], [8,1,1], [16,0,0], [24,0,1]]) {
      m.globals.seaFlags2 = 32 | bits;
      const snap = s.st.captureNamedState();
      m.globals.seaFlags2 = 0; s.landFlag = stale;
      s.st.restoreCurrentState(snap);
      const land = new M.Land(s); await land.run();
      assert.deepEqual([land.flag, land.rt.waterFound], [expected, expected], "camp bits " + bits + ", previous " + stale);
    }
  });

  await test("Sea: relocating from camp clears the old site but inspecting/targeting the current anchorage does not", () => {
    const { s, m, f, c } = host(), g = m.globals;
    c.ui = { stage: { runClassicOnly() {} } }; c.landRT = { waterFound: 1, guideCount: 10 };
    g.port = null; g.seaFlags2 = 0x28; g.discoveryId = 3;
    f.x = 118; f.y = 357; f.subX = 11; f.subY = 0xff; s.landSite = { x: 120, y: 357 };
    s.findNearestSeaCoord = (x, y) => [x, y];
    const oldLand = new M.Land(s);
    s.teleportToSeaNear(118, 357);
    assert.equal(g.seaFlags2 & 24, 8); assert.equal(g.discoveryId, 3);
    assert.equal(oldLand.explorationInterrupted(), false);
    g.seaFlags2 |= 0x80;
    assert.deepEqual(s.teleportToSeaNear(228, 321), [228, 321]);
    assert.equal(g.seaFlags2 & (0x80 | 0x20 | 0x18), 0x20);
    assert.equal(g.discoveryId, null); assert.equal(s.landSite, undefined);
    assert.deepEqual([f.x, f.y, f.subX, f.subY, f.dir, f.mission, f.routeFlags], [228,321,0,0,8,0,0]);
    assert.equal(oldLand.explorationInterrupted(), true, "previous shore UI cannot resume its old camp");
    assert.equal(s.nearbyLandInfo().landed, false);
    g.seaFlags2 = 0x30; g.discoveryId = 9; s.landSite = { x: 230, y: 320 };
    s.findPortSeaCoord = () => [f.x, f.y];
    assert.equal(s.teleportToPort(8), true);
    assert.equal(g.seaFlags2 & 24, 0, "entering a port leaves camp even when anchored on its dock ring");
    assert.equal(g.discoveryId, null); assert.equal(s._pendingTeleportPort, 8);
  });

  await test("Sea: NPC negotiation crosses longitude zero in both directions but never wraps latitude", () => {
    const { s, m, f, c } = host();
    m.globals.port = null;
    for (let k = 0; k < 70; k++) m.fleet(k).flags = 0;
    const npc = m.fleet(1); npc.flags = 1; npc.admiral = 6;
    for (const [x, y, tx, ty, n] of [[2159,168,0,168,1],[0,168,2159,168,1],[1,168,0,168,1],[2157,168,0,168,0],[0,2,0,1077,0]]) {
      f.x=x; f.y=y; npc.x=tx; npc.y=ty;
      assert.deepEqual(s.nearAdmirals(2), n ? [6] : [], String([x,y,tx,ty]));
      assert.equal(s.commandsObj().orderSummary().nearFleets, n, "HUD and negotiation use the same distance");
    }
    npc.x = f.x; npc.y = f.y; npc.admiral = null;
    assert.deepEqual(s.nearAdmirals(2), []);
    assert.equal(s.commandsObj().orderSummary().nearFleets, 0);
  });

  await test("Land: whole barrels keep partial water and respect hold limits; match-food uses the same arithmetic", () => {
    const { s, m } = host(), land = new M.Land(s);
    const slot = M.heroOrDockSlot(m,0), cs = m.crewSlot(0), ship = m.ship(slot.ship);
    cs.water = 764; ship.maxCargo = s.b.cargoUsed(0) + 2;
    land.applyWater([[0,1]]); assert.equal(cs.water, 774);
    land.applyWater([[0,50]]); assert.equal(cs.water, 784, "only one barrel of hold space remains");
    land.applyWater([[0,1],[0,0],[0,-1]]); assert.equal(cs.water, 784);
    assert.equal(s.b.cargoUsed(0), ship.maxCargo);
    assert.deepEqual(Array.from(M.calcLandWaterMatchFood([{slot:0,crew:10,waterRaw:17,foodRaw:25,free:3}])), [[0,1]]);
  });
}
