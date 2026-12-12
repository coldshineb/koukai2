// Exercises the normal shipyard buttons against near-full and previously aliased save states.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

// Run directly: delegate to ui_modal_tests (which bundles the game and provides the fake DOM) limited to these cases.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.env.UW2_UI_TEST_FILTER = "^(Shipyard: |Ship removal: )";
  // Not awaited: ui_modal_tests imports this module, so it can only run once this module has finished evaluating.
  import("./ui_modal_tests.mjs");
}


export async function testShipyardTrades(M, withFakeDom, test, names) {
  const { ACTIVE, CANNON_MASK } = M.ShipSlotFlag;
  const EMPTY = null;   // 没用到的船记录
  const inYard = scenario => withFakeDom(async ({ fakeBody, findAll }) => {
    const st = new M.GameState(), m = st.model, slot = i => M.heroOrDockSlot(m, i);
    const c = {
      state: st, art: null,
      names,
      textOut: { putc() {} }, message() {}, messageString: () => "", printfString: () => "", composeText: () => "", sys: { rng: { random: () => 0 } }, portAssets: {},
    };
    const b = new M.Buildings({ c, P: c.portAssets, panels() {} });
    m.globals.hero = 0; m.globals.port = 0; m.globals.money = 100000;
    m.portEconomy(0).industry = 900;
    m.portEconomy(0).data.buildDays = null;
    for (let i = 0; i < M.GameConst.PARTY_SLOTS; i++) m.setPartyCrew(i, null);
    // Repeated old trades could leave otherwise unused records marked occupied.
    for (let i = 0; i < 40; i++) m.ship(i).type = i === 39 ? EMPTY : 0;
    for (let i = 0; i < 2; i++) {
      slot(i).ship = i; slot(i).flags = ACTIVE | 3; slot(i).guns = 5; slot(i).crew = 12;
      m.crewSlot(i).captain = i; m.crewSlot(i).morale = 67; m.person(i).role = i ? 2 : 1;
      for (let k = 0; k < M.GameConst.CARGO_SLOTS; k++) m.crewSlot(i).setCargoGoods(k, null);
      m.ship(i).maxGuns = 8; m.ship(i).maxCrew = 20;
    }
    m.ship(0).name = "Flagship";
    m.ship(1).name = "Escort";
    m.ship(41).name = "Cutter";
    m.ship(41).maxCrew = 20;
    for (let i = 0; i < 25; i++) m.shipType(i).price = 100;
    const type = m.shipType(1);
    type.capacity = 80; type.maxGuns = 3;
    for (let k = 0; k < 5; k++) m.usedShipCache(0).setShipTypes(k, k < 3 ? 1 : null);
    const buttons = pred => findAll(fakeBody, el => el.tagName === "BUTTON" && pred(el));
    const click = (pred, i = 0) => {
      const el = buttons(pred)[i];
      assert.ok(el && !el.disabled, "expected an enabled shipyard action");
      el.dispatch("click", {});
    };
    const tab = i => click(el => el.classList?.contains("uw2-tab-btn"), i);
    const buy = (replace = true) => {
      tab(1);
      if (replace) click(el => el.textContent.startsWith("替换 "), 1);
      click(el => el.textContent.startsWith("买旧船（"));
    };
    const opened = M.runDomShipyardWorkbench(b);
    try { await scenario({ m, b, slot, buy, tab, click }); }
    finally { click(el => el.textContent === "关闭"); await opened; }
  });

  function fillFleetWithAidShip({ m, slot }, port) {
    for (let i = 2; i < M.GameConst.FLEET_SHIPS; i++) {
      slot(i).ship = i;
      slot(i).flags = ACTIVE;
      m.crewSlot(i).captain = i;
      m.person(i).role = 2;
    }
    m.setPartyCrew(0, 9);
    m.person(9).role = 6;
    slot(9).flags = M.ShipSlotFlag.BUILDING;
    m.crewSlot(9).captain = port | M.GameConst.DOCKED_CAPTAIN;
    m.portEconomy(port).data.buildDays = 0;
    m.ship(9).name = "Royal";
  }

  await test("Shipyard: a lone hero can buy the first ship without a trade-in", () =>
    inYard(({ m, b, slot, buy }) => {
      slot(0).flags = slot(1).flags = 0;
      const before = b.money;
      buy(false);
      assert.deepEqual(b.fleetSlots(), [0]);
      assert.equal(slot(0).ship, 39);
      assert.equal(m.crewSlot(0).captain, m.globals.hero);
      assert.equal(m.heroPerson().role, 1);
      assert.ok(b.money < before);
    }));

  await test("Shipyard: the first delivery gives the hero command even with an idle companion", () =>
    inYard(({ m, b, slot, tab, click }) => {
      slot(0).flags = slot(1).flags = 0;
      m.setPartyCrew(0, 2); m.person(2).role = 6;
      slot(10).ship = 5; slot(10).flags = M.ShipSlotFlag.BUILDING;
      m.crewSlot(10).captain = m.globals.port | M.GameConst.DOCKED_CAPTAIN;
      m.portEconomy(0).data.buildDays = 0;
      tab(0); click(el => el.textContent === "领取新船");
      assert.deepEqual(b.fleetSlots(), [0]);
      assert.equal(m.crewSlot(0).captain, m.globals.hero);
      assert.equal(m.person(2).role, 6);
    }));

  await test("Shipyard: the next ship goes to idle crew before an officer", () =>
    inYard(({ m, buy }) => {
      m.setPartyCrew(0, 2); m.person(2).role = 3;
      m.setPartyCrew(1, 3); m.person(3).role = 6;
      buy(false);
      assert.equal(m.crewSlot(2).captain, 3);
      assert.equal(m.person(3).role, 2);
      assert.equal(m.person(2).role, 3);
    }));

  await test("Shipyard: the last fleet slot can deliver its own royal aid ship", () =>
    inYard(h => {
      const { m, b, slot, tab, click } = h;
      fillFleetWithAidShip(h, 0);
      tab(0);
      click(el => el.textContent === "领取新船");
      assert.equal(b.fleetSlots().length, 10);
      assert.equal(slot(9).ship, 9);
      assert.equal(m.crewSlot(9).captain, 9);
      assert.equal(m.person(9).role, 2);
      assert.equal(m.portEconomy(0).data.buildDays, null);
    }));

  await test("Shipyard: a ship in another port reserves its slot during a used-ship trade", () =>
    inYard(h => {
      fillFleetWithAidShip(h, 1);
      h.buy();
      assert.equal(h.m.ship(h.slot(1).ship).type, 1);
      assert.equal(h.slot(9).flags, M.ShipSlotFlag.BUILDING);
      assert.equal(h.m.ship(h.slot(9).ship).name, "Royal");
      assert.equal(h.m.crewSlot(9).captain, 1 | M.GameConst.DOCKED_CAPTAIN);
    }));

  await test("Shipyard: repeated escort trades cannot consume records or overwrite the flagship", () =>
    inYard(({ m, slot, buy }) => {
      const used = () => Array.from({ length: 40 }, (_, i) => m.ship(i).type).filter(t => t !== EMPTY).length;
      const usedBefore = used(), name = Array.from(m.ship(0).name);
      buy(); buy();
      assert.deepEqual(Array.from(m.ship(0).name), name, "flagship record changed");
      assert.notEqual(slot(1).ship, slot(0).ship);
      assert.equal(m.ship(slot(1).ship).type, 1);
      assert.equal(used(), usedBefore, "a replacement must not leak a ship record");
      assert.equal(m.usedShipCache(0).getShipTypes(1), null, "second purchase committed");
      m.ship(39).type = 0; // a completed trade still works when the table is entirely full
      buy();
      assert.equal(m.usedShipCache(0).getShipTypes(2), null);
      assert.equal(used(), 40);
      assert.deepEqual(Array.from(m.ship(0).name), name);
    }));

  await test("Shipyard: used-ship trade retains the cannon type until the last gun is lost", () =>
    inYard(({ m, b, slot, buy }) => {
      m.crewSlot(1).water = 7; m.crewSlot(1).food = 4;
      buy();
      assert.deepEqual([m.crewSlot(1).water, m.crewSlot(1).food], [7, 4]);
      assert.equal(slot(1).guns, 3);
      assert.equal(slot(1).flags & CANNON_MASK, 3);
      assert.equal(slot(1).crew, 12); assert.equal(m.crewSlot(1).morale, 67);
      assert.equal(m.crewSlot(1).loadTotal, b.loadTotal(1));
      m.shipType(1).maxGuns = 0;
      buy();
      assert.equal(slot(1).guns, 0);
      assert.equal(slot(1).flags & CANNON_MASK, 0);
    }));

  await test("Shipyard: a full record table rejects both new orders and untraded used ships before payment", () =>
    inYard(({ m, b, slot, buy, tab, click }) => {
      m.ship(39).type = 0;
      m.setPartyCrew(0, 2); m.person(2).role = 6;
      const money = b.money, name = Array.from(m.ship(0).name);
      buy(false);
      assert.equal(b.money, money); assert.equal(m.usedShipCache(0).getShipTypes(0), 1);
      assert.equal(m.person(2).role, 6); assert.notEqual(b.slotState(2), ACTIVE);
      tab(0);
      click(el => el.textContent.startsWith("签约造船"));
      assert.equal(b.money, money); assert.notEqual(b.slotState(10), M.ShipSlotFlag.BUILDING);
      assert.equal(slot(0).ship, 0); assert.deepEqual(Array.from(m.ship(0).name), name);
    }));

  await test("Shipyard: replacing an escort sharing the flagship record uses a separate record", () =>
    inYard(({ m, slot, buy }) => {
      slot(1).ship = slot(0).ship;
      const name = Array.from(m.ship(0).name);
      buy();
      assert.equal(slot(1).ship, 39);
      assert.deepEqual(Array.from(m.ship(0).name), name);
    }));

  await test("Shipyard: a full table with an aliased trade-in refuses without altering either owner", () =>
    inYard(({ m, b, slot, buy }) => {
      slot(1).ship = slot(0).ship; m.ship(39).type = 0;
      const money = b.money, name = Array.from(m.ship(0).name);
      buy();
      assert.equal(slot(1).ship, 0); assert.equal(slot(1).guns, 5);
      assert.equal(slot(1).flags & CANNON_MASK, 3);
      assert.deepEqual(Array.from(m.ship(0).name), name);
      assert.equal(b.money, money); assert.equal(m.usedShipCache(0).getShipTypes(0), 1);
    }));

  const recordBytes = (m, id) => structuredClone(m.ship(id).data);
  await test("Shipyard: selling an aliased escort leaves all flagship record bytes intact", () =>
    inYard(({ m, b, slot, tab, click }) => {
      slot(1).ship = slot(0).ship;
      const before = recordBytes(m, 0), money = b.money;
      tab(3); click(el => el.classList.contains("uw2-row-card"), 1);
      click(el => el.textContent.startsWith("卖船（"));
      assert.equal(b.slotState(1), 0); assert.ok(b.money > money);
      assert.deepEqual(recordBytes(m, 0), before);
    }));

  await test("Shipyard: collecting a new ship in place of an aliased escort preserves the flagship", () =>
    inYard(({ m, slot, tab, click }) => {
      slot(1).ship = slot(0).ship;
      const before = recordBytes(m, 0);
      slot(10).ship = 5; slot(10).flags = M.ShipSlotFlag.BUILDING;
      m.crewSlot(10).captain = m.globals.port | 0x80;
      m.ship(5).type = 1; m.ship(5).maxGuns = 6; m.ship(5).maxCrew = 25; m.ship(5).maxCargo = 60;
      m.portEconomy(0).data.buildDays = 0;
      tab(0); click(el => el.textContent.startsWith("替换 "), 1);
      click(el => el.textContent === "领取新船");
      assert.equal(slot(1).ship, 5); assert.equal(slot(1).crew, 12);
      assert.deepEqual(recordBytes(m, 0), before);
    }));

  await test("Ship removal: active/building owners and templates are protected; last owners release normally", () =>
    inYard(({ m, b, slot }) => {
      const shared = recordBytes(m, 1);
      slot(10).ship = 1; slot(10).flags = M.ShipSlotFlag.BUILDING;
      M.SeaScene.prototype.removeShip.call({ m, b }, 1);
      assert.deepEqual(recordBytes(m, 1), shared, "a ship under construction still owns the record");
      b.removeShip(10);
      assert.equal(m.ship(1).type, EMPTY, "stale pointers in empty slots do not prevent release");
      assert.equal(m.ship(1).maxCrew, 0);
      slot(2).ship = 40; slot(2).flags = ACTIVE;
      const template = recordBytes(m, 40);
      b.removeShip(2);
      assert.deepEqual(recordBytes(m, 40), template);
    }));
}
