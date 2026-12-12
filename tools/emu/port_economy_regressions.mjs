import assert from "node:assert/strict";

// Exercise the UI prices, quantity limits, cash and goods together, not just arithmetic helpers.
export async function testPortEconomy({ M, test, withFakeDom, createBuildingHarness, loadTestSnapshot }) {
  const bench = (name, check) => test("Port economy: " + name, () => withFakeDom(async dom => {
    const h = createBuildingHarness(dom.fakeBody), { b, m } = h;
    const flag = M.fleetShipSlot(M.heroFleet(m), 0);
    flag.ship = 0; flag.crew = 10; m.ship(0).maxCargo = 420; m.ship(0).maxCrew = 100;
    const cs = m.crewSlot(0);
    cs.water = cs.food = cs.material = cs.ammo = 0;
    for (let i = 0; i < 5; i++) { cs.setCargoGoods(i, null); cs.setCargoAmts(i, 0); }
    const cls = (c, root = dom.fakeBody) => dom.findAll(root, e => e.classList?.contains(c));
    const tab = name => cls("uw2-tab-btn").find(btn => btn.textContent === name).click();
    const button = name => dom.findAll(dom.fakeBody, el => el.tagName === "BUTTON" && el.textContent === name)[0];
    const read = () => Array.from({ length: 5 }, (_, i) => [cs.getCargoGoods(i), cs.getCargoAmts(i)]).filter(([g]) => g !== null);
    const visit = async id => { const closed = b.enter(id); await new Promise(r => setImmediate(r)); return { closed }; };
    const close = async v => { button("关闭").click(); await v.closed; };
    const reload = () => loadTestSnapshot(h, h.st.captureNamedState());
    await check({ ...h, cs, flag, cls, tab, button, read, visit, close, reload });
  }));

  await bench("changing supplies preserves partial barrels and persists the actual load", async ({ b, m, cs, cls, visit, close, reload }) => {
    m.party.waterRation = 50; m.party.foodRation = 50;
    cs.water = 59; cs.food = 57;
    const v = await visit(3);
    assert.ok(cls("uw2-pill").some(el => el.textContent === "9 天"), "each stock covers nine days at six units a day");
    const set = (k, amount) => {
      const input = cls("uw2-input-num-sm")[k];
      input.value = String(amount); input.dispatch("change", {});
    };
    const confirm = () => cls("uw2-btn").find(el => el.textContent.startsWith("确认补给")).click();
    set(2, 1); confirm();
    assert.deepEqual([cs.water, cs.food, cs.material], [59, 57, 1]);
    assert.equal(cs.loadTotal, b.loadTotal(0));
    set(0, 6); set(1, 4); confirm();
    await close(v); await reload();
    assert.deepEqual([cs.water, cs.food], [69, 47]);
    assert.equal(cs.loadTotal, b.loadTotal(0));
  });

  await bench("buying after a hole keeps one row; split rows also sell at the aggregate price", async ({ b, m, cs, cls, tab, read, visit, close, reload }) => {
    const market = new M.Market(b), a = market.reg.getBuyGoods(0), g = market.reg.getBuyGoods(1);
    const v = await visit(0);
    const buy = (index, n) => {
      const list = cls("uw2-pane")[0];
      cls("uw2-row-card", list)[index].click();
      const slider = cls("uw2-slider")[0];
      slider.value = String(n); slider.dispatch("input", {});
      cls("uw2-btn-primary").at(-1).click();
    };
    buy(0, 10); buy(1, 20);
    assert.deepEqual(read(), [[a, 10], [g, 20]]);
    assert.equal(cs.loadTotal, b.loadTotal(0));
    tab("卖出"); cls("uw2-btn-primary").at(-1).click();
    assert.equal(cs.loadTotal, b.loadTotal(0));
    tab("买进"); buy(1, 3);
    assert.deepEqual(read(), [[g, 23]]);
    // Two cargo slots can contain the same good.
    cs.setCargoGoods(0, g); cs.setCargoAmts(0, 3);
    cs.setCargoGoods(1, g); cs.setCargoAmts(1, 20);
    await reload(); tab("卖出");
    const price = market.sellPrice(g), before = b.money, slider = cls("uw2-slider")[0];
    assert.equal(Number(slider.max), 23);
    slider.value = "1"; slider.dispatch("input", {});
    cls("uw2-btn-primary").at(-1).click(); await reload();
    assert.deepEqual([read(), b.money - before], [[[g, 22]], price]);
    await close(v);
  });
  for (const [label, units, extra] of [
    ["full wallet", 0, 0], ["one coin short", 0, -1],
    ["partial batch", 2, 1], ["exact proceeds", 10, 0], ["ordinary sale", 20, 0],
  ]) {
    await bench("market: " + label, async ({ b, cs, cls, tab, visit, close, reload }) => {
      const cap = M.GameConst.MAX_CASH;
      const market = new M.Market(b), code = market.reg.getBuyGoods(0), price = market.sellPrice(code);
      assert.ok(price > 1);
      cs.setCargoGoods(0, code); cs.setCargoAmts(0, 10);
      const room = extra < 0 ? price - 1 : price * units + extra;
      b.money = cap - room; const before = b.money;
      const v = await visit(0); tab("卖出");
      const slider = cls("uw2-slider")[0], action = cls("uw2-btn-primary").at(-1);
      const max = Math.min(10, Math.floor(room / price));
      assert.equal(Number(slider.max), max); assert.equal(Boolean(action.disabled), !max);
      if (max) action.click();
      if (max) assert.ok(cls("uw2-modal-footer")[0].children.some(el => el.textContent.includes("+" + max * price)));
      await reload();
      assert.deepEqual([cs.getCargoAmts(0), b.money - before], [10 - max, price * max]);
      await close(v);
    });
  }
  for (const [label, room, succeeds] of [
    ["full wallet", 0, false], ["one coin short", 2499, false],
    ["exact receipts", 2500, true], ["ordinary sale", 5000, true],
  ]) {
    await bench("indivisible item: " + label, async ({ m, b, cls, tab, visit, close, reload }) => {
      const cap = M.GameConst.MAX_CASH;
      for (let i = 0; i < M.GameConst.INV_SLOTS; i++) m.setInventory(i, null);
      const id = 24; m.setInventory(0, id); m.item(id).kindFlags &= ~0x10;
      m.item(id).priceDiv100 = 50; m.item(id).power = 1;
      b.money = cap - room; const before = b.money, v = await visit(9); tab("卖出");
      const sell = cls("uw2-btn-primary").at(-1);
      assert.ok(sell.textContent.includes("2,500")); assert.equal(!!sell.disabled, !succeeds);
      // Programmatic clicks in this fake DOM also exercise the guard at commit time.
      sell.click();
      if (succeeds) assert.ok(cls("uw2-modal-footer")[0].children.some(el => el.textContent.includes("+2,500")));
      await reload(); assert.deepEqual([m.inventory(0), b.money - before], [succeeds ? null : id, succeeds ? 2500 : 0]);
      await close(v);
    });
  }
  for (const [money, expected] of [[44 * 2, 2], [44 * 65536 - 1, 40], [44 * 65536, 40], [44 * 65536 + 132, 40]]) {
    await bench("crew offer and payment at " + money, async ({ c, m, b, flag, cls, button, reload }) => {
      m.portEconomy(0).commerce = 780; m.heroInfo().rank = 9; m.globals.dailyFlags &= ~1;
      b.money = money; b.tvA = 26;
      const oldCrew = flag.crew;
      const closed = c.ui.workbenches.runTavern(b, Uint8Array.of(0), 0, async () => {});
      await new Promise(r => setImmediate(r));
      assert.equal(Number(cls("uw2-slider")[0].max), expected);
      button("最大").click();
      const commit = cls("uw2-btn-primary").find(el => el.textContent.includes("水手"));
      assert.ok(commit && !commit.disabled); commit.click();
      assert.deepEqual([b.money, flag.crew], [money - expected * 44, oldCrew + expected]);
      assert.equal(m.crewSlot(0).loadTotal, b.loadTotal(0));
      await reload(); assert.equal(b.money, money - expected * 44);
      cls("uw2-tab-btn")[1].click();
      button("+1").click();
      cls("uw2-btn-primary").find(el => el.textContent.includes("水手")).click();
      assert.equal(flag.crew, oldCrew + expected - 1);
      assert.equal(m.crewSlot(0).loadTotal, b.loadTotal(0));
      button("关闭").click(); await closed;
    });
  }
  await bench("stale market sale cannot remove goods or shift prices without full payment", async ({ b, cs, cls, tab, visit, close }) => {
    const market = new M.Market(b), code = market.reg.getBuyGoods(0);
    cs.setCargoGoods(0, code); cs.setCargoAmts(0, 10);
    const v = await visit(0); tab("卖出");
    const oldButton = cls("uw2-btn-primary").at(-1), prices = () => Array.from({ length: 10 }, (_, i) => market.eco.getPrices(i));
    const prev = prices();
    b.money = M.GameConst.MAX_CASH - 1;
    oldButton.click();
    assert.deepEqual([cs.getCargoAmts(0), b.money, prices()], [10, M.GameConst.MAX_CASH - 1, prev]);
    await close(v);
  });
  await bench("a stale item quote or zero-price item cannot consume inventory", async ({ b, m, cls, tab, visit, close }) => {
    const id = 24;
    for (let i = 0; i < M.GameConst.INV_SLOTS; i++) m.setInventory(i, null);
    m.setInventory(0, id); m.item(id).kindFlags &= ~0x10; m.item(id).power = 1; m.item(id).priceDiv100 = 50;
    const v = await visit(9); tab("卖出");
    const old = cls("uw2-btn-primary").at(-1); b.money = M.GameConst.MAX_CASH - 1; old.click();
    assert.deepEqual([m.inventory(0), b.money], [id, M.GameConst.MAX_CASH - 1]);
    m.item(id).priceDiv100 = 1; tab("卖出");
    const free = cls("uw2-btn-primary").at(-1);
    assert.equal(free.disabled, true); free.click();
    assert.deepEqual([m.inventory(0), b.money], [id, M.GameConst.MAX_CASH - 1]); await close(v);
  });
  await bench("trade-in / prize cargo can auto-stow into an old split stack", async ({ b, cs, button, read, reload }) => {
    const code = 12, goods = new Array(9).fill(null), amt = new Uint16Array(9);
    goods[0] = code; amt[0] = 1;
    cs.setCargoGoods(0, code); cs.setCargoAmts(0, 3); cs.setCargoGoods(1, code); cs.setCargoAmts(1, 20);
    await reload();
    const closed = b.leftovers({ goods, amt });
    button("一键装入舰队").click(); await closed;
    await reload();
    assert.deepEqual([read(), goods[0], amt[0]], [[[code, 24]], null, 0]);
  });
}
