import fs from "node:fs";
import assert from "node:assert/strict";

// Optional read-only V2 fixture; CI doesn't depend on a player's save.
export async function testFleetStaging({ M, test, withFakeDom, createHubHarness }) {
  const json = p => JSON.parse(fs.readFileSync(p, "utf8"));
  const schema = json("web/assets/data/schema.json");
  const codec = new M.TextCodec(json("web/assets/font/charmap.json"));
  const base = M.encodeState(json("web/assets/data/world.json"), schema, codec);
  const fixture = process.env.UW2_FLEET_TEST_SLOT;
  const harness = () => {
    const { cmd, m } = createHubHarness(M);
    if (fixture) {
      cmd.st.loadSaveBytes(M.v2ToStateBytes(json(fixture).state, schema, codec, base));
      cmd.b.fleetShips = () => {
        let n = 0;
        for (let i = 0; i < M.GameConst.FLEET_SHIPS; i++) {
          if ((M.heroOrDockSlot(m, i).flags & M.ShipSlotFlag.STATE_MASK) === M.ShipSlotFlag.ACTIVE) cmd.c.persons[n++] = i;
        }
        return n;
      };
    } else {
      m.crewSlot(0).water = 833; m.crewSlot(0).food = 1018;
      m.ship(0).maxCargo = 420;
    }
    return { cmd, m };
  };
  const controls = ({ findAll, fakeBody }) => {
    const button = (root, name) => findAll(root, el => el.tagName === "BUTTON" && el.textContent === name)[0];
    return {
      crew: label => button(findAll(fakeBody, el => el.classList?.contains("uw2-fleet-crew-top"))[0], label).click(),
      cargo: (name, n) => {
        const input = findAll(fakeBody, el => el.classList?.contains("uw2-fleet-cargo-num") && el.getAttribute("aria-label") === name + "数量")[0];
        input.value = String(n); input.dispatch("change");
      },
      select: i => findAll(fakeBody, el => el.classList?.contains("uw2-fleet-ship-row"))[i].click(),
      click: name => button(fakeBody, name).click(),
    };
  };

  await test("Fleet staging: hidden/pagehide saves the latest settled allocation, not a half-empty ship", () => withFakeDom(async dom => {
    const { cmd, m } = harness();
    const { fakeWin, fakeDoc, fakeBody } = dom;
    // Use an event target for document lifecycle events, just like the mock window.
    fakeDoc.addEventListener = fakeBody.addEventListener;
    fakeDoc.removeEventListener = fakeBody.removeEventListener;
    const { crew, cargo, click, select } = controls(dom);
    const counts = model => [0, 1].map(i => M.heroOrDockSlot(model, i).crew);
    const before = counts(m), water = m.crewSlot(0).water, food = m.crewSlot(0).food;
    const rt = { year: 34, month: 0, day: 9, time: 24 };
    let persisted, lastReason;
    const ctx = { state: cmd.st, rt, saveFile: { store: { saveAuto(bytes, header, logs, meta) {
      persisted = JSON.stringify(M.createSaveSlotV2("auto", bytes, header, schema, codec, { ...meta, baseStateBytes: base, extraTradeLogs: logs }));
    } } } };
    const keep = new M.TabKeepAlive({ isBrowser: false, autoSaveIntervalMs: 0, minAutoSaveGapMs: 0, canAutoSave: () => true,
      performAutoSave: reason => { lastReason = reason; return M.saveEmergencyAutoSnapshot(ctx); } });
    const reload = () => {
      const restored = new M.GameState();
      restored.loadSaveBytes(M.v2ToStateBytes(JSON.parse(persisted).state, schema, codec, base));
      return restored.model;
    };
    try {
      const closed = M.runDomFleetHub(cmd);
      crew("-1"); select(1); crew("+1"); // Complete one transfer before starting the unfinished batch.
      const settled = [before[0] - 1, before[1] + 1];
      assert.deepEqual(counts(m), settled);
      select(0); crew("-10"); cargo("水", 0); cargo("粮食", 0);
      const cash = m.globals.money + 77; m.globals.money = cash;
      const ration = cmd.setWaterRation;
      cmd.setWaterRation = n => { ration(n); M.setWaterRationPct(m, n); };
      click("舰队统筹");
      const waterCard = dom.findAll(fakeBody, el => el.classList?.contains("uw2-order-ration-card"))[0];
      dom.findAll(waterCard, el => el.tagName === "BUTTON" && el.textContent === "50%")[0].click();
      click("舰船整备");
      fakeDoc.hidden = true; fakeBody.dispatch("visibilitychange");
      assert.equal(lastReason, "hidden");
      const hidden = reload();
      assert.deepEqual(counts(hidden), settled, "latest committed crew arrangement, not the pool or modal-entry state");
      assert.equal(hidden.crewSlot(0).water, water);
      assert.equal(hidden.crewSlot(0).food, food);
      assert.equal(hidden.globals.money, cash, "independent state changes still save during staging");
      assert.equal(hidden.st.u8(0x2e19), 50, "the ration selected while a batch is pending is committed");
      assert.equal(M.heroOrDockSlot(m, 0).crew, settled[0] - 10, "saving must not disturb an open editor");
      fakeWin.dispatch("pagehide");
      assert.equal(lastReason, "pagehide");
      assert.equal(reload().crewSlot(0).water, water);
      // Settle the crew on the other ship while both supplies are still pending.
      select(1); crew("+10"); fakeWin.dispatch("pagehide");
      const moved = [settled[0] - 10, settled[1] + 10];
      assert.deepEqual(counts(reload()), moved);
      assert.equal(reload().crewSlot(0).food, food);
      select(0); cargo("水", Math.trunc(water / 10)); cargo("粮食", Math.trunc(food / 10));
      click("关闭");
      await closed;
      fakeWin.dispatch("pagehide");
      assert.deepEqual(counts(reload()), moved);
      // Confirmed dismiss/discard becomes authoritative, unlike an unconfirmed transfer.
      const again = M.runDomFleetHub(cmd);
      crew("-1"); cargo("水", Math.trunc(water / 10) - 1); click("关闭");
      click("解雇并关闭"); await Promise.resolve();
      click("放弃剩余"); await again;
      fakeWin.dispatch("pagehide");
      assert.deepEqual(counts(reload()), [moved[0] - 1, moved[1]]);
      assert.equal(reload().crewSlot(0).water, water - 10);
    } finally { keep.dispose(); }
  }));

  await test("Fleet staging: unloading the last whole water/food barrel preserves its raw remainder", () => withFakeDom(async dom => {
    const { cmd, m } = harness();
    const { cargo, click } = controls(dom);
    const closed = M.runDomFleetHub(cmd), cs = m.crewSlot(0);
    for (const [name, field] of [["水", "water"], ["粮食", "food"]]) {
      const raw = cs[field];
      assert.ok(raw > 10 && raw % 10 > 0);
      cargo(name, 0);
      assert.equal(cs[field], raw % 10, "only whole barrels entered staging");
      cargo(name, Math.trunc(raw / 10));
      assert.equal(cs[field], raw, "no units lost on an unload/reload round trip");
    }
    click("关闭"); await closed;
  }));
  await test("Fleet staging: move one unit from a loaded legacy split commodity without losing its other stack", () => withFakeDom(async dom => {
    const { cmd, m } = harness(), { click, select } = controls(dom);
    const src = m.crewSlot(0), dst = m.crewSlot(1), code = 12;
    for (const s of [src, dst]) for (let i = 0; i < 5; i++) { s.setCargoGoods(i, 255); s.setCargoAmts(i, 0); }
    src.setCargoGoods(0, code); src.setCargoAmts(0, 3);
    src.setCargoGoods(1, code); src.setCargoAmts(1, 20);
    cmd.st.loadSaveBytes(cmd.st.exportSaveBytes().slice());
    const closed = M.runDomFleetHub(cmd);
    const inputs = () => dom.findAll(dom.fakeBody, el => el.classList?.contains("uw2-fleet-cargo-num"));
    const send = (el, n) => { el.value = String(n); el.dispatch("change"); };
    const row = inputs().find(el => Number(el.value) === 23);
    assert.ok(row, "quantity editor shows both old physical rows as one good");
    const label = row.getAttribute("aria-label");
    send(row, 22); select(1); send(inputs().find(el => el.getAttribute("aria-label") === label), 1);
    click("关闭"); await closed;
    cmd.st.loadSaveBytes(cmd.st.exportSaveBytes().slice());
    const stacks = s => Array.from({ length: 5 }, (_, i) => [s.getCargoGoods(i), s.getCargoAmts(i)]).filter(([id]) => id === code);
    assert.deepEqual([stacks(src), stacks(dst)], [[[code, 22]], [[code, 1]]]);
  }));
}
