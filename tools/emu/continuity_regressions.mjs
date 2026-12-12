// 从预设世界走真实的存读档、时钟、剧情和海图逻辑。仅替代交互、墙钟和存储设备。
// npm run test:continuity 运行定向用例。追加 -- --routes --years 可检查 130 港近邻航线和八位主角各三年在港推演。
import { buildSync } from "esbuild";
import fs from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";

const sources = [
  "model/state", "model/flags", "model/world_helpers", "model/story/crew", "platform/sys", "platform/prefs",
  "app/clock", "app/title", "app/keep_alive", "save/store", "save/format", "scenes/sea", "scenes/port/util",
  "scenes/battle", "scenes/commands", "scenes/palace", "game/story/session", "game/save_guard", "game/sea_physics",
  "ui/expedition_modal/shared",
  "data/sea_map",
];
const code = buildSync({
  stdin: {
    contents: sources.map(p => 'export * from "./web/src/' + p + '.ts";').join("\n"),
    resolveDir: process.cwd(), loader: "ts",
  },
  bundle: true, format: "cjs", platform: "node", write: false,
}).outputFiles[0].text;
const mod = { exports: {} };
new Function("module", code)(mod);
const M = mod.exports;
const base = "web/assets";
const read = file => JSON.parse(fs.readFileSync(file, "utf8"));
globalThis.fetch = async url => {
  const file = String(url).replace(/^\.\/assets\//, base + "/");
  assert.ok(file.startsWith(base + "/"));
  return { ok: true, status: 200, json: async () => read(file) };
};
const assets = await M.loadPortAssets({ ASSETS: base });
const nodes = read(base + "/data/mapnodes.json").nodes;
let mirror;
Object.defineProperty(globalThis, "localStorage", {
  value: { getItem: () => mirror, setItem: (_, value) => { mirror = value; } }, configurable: true,
});

const noop = () => {};
const yes = async () => true;
const stub = (overrides = {}) => new Proxy(overrides, { get: (obj, name) => name in obj ? obj[name] : noop });

function session(preset = "uw2_h0_c01") {
  const slot = read(base + "/presets/" + preset + ".json");
  const state = M.GameState.fromCurrentState(M.namedWorldFromSave(slot.state));
  const m = state.model, g = m.globals;
  const c = {
    state, ASSETS: base, campaign: state.campaign, portAssets: assets,
    mapNodes: nodes, mapNodePositions: nodes.map(({ x, y }) => ({ x, y })),
    prefs: M.createDefaultPrefs(), noEvents: true, noFleets: true, noFleetAI: true,
    windSeason: g.month >= 3 && g.month < 9 ? "summerWind" : "winterWind",
    rt: { time: g.time, year: g.year, month: g.month, day: g.day },
    sys: stub({ rng: new M.Rng(42), timeScale: 1, mouse: {}, lastFrameMs: 0, _frameDriverActive: true,
      poll: async () => { c.sys.lastFrameMs += 16; } }),
    palette: stub({ ending: 0, fadeState: 0, cur: { set: noop }, T: {}, timeTransition: () => 0 }),
    menu: stub({ yesNo: yes, source: () => 0 }),
    ui: { primitives: stub(), stage: stub(), workbenches: stub() },
    storyHost: stub({ recalcFleetStrength: () => true, confirmYesNo: yes, selectMenu: async () => 0 }),
    bgm: stub(), sfx: stub(), textOut: stub(), scr: { clear: noop }, shell: { isInGame: true },
    menuItems: () => [], message: noop, printf: noop, messageString: () => "",
    saveStore: new M.SaveStore(M.createEmptyBundle()),
  };
  const sea = new M.SeaScene(c, assets), clock = new M.GameClock(c);
  c.clock = clock; clock.portScene = sea; c.seaScene = sea; sea.clock = clock;
  return { c, m, g, sea, clock, get F() { return M.heroFleet(m); },
    ship: i => M.heroShipSlot(m, i), crew: i => m.crewSlot(i) };
}

async function depart({ m, F, sea, g }, id = 0) {
  const port = m.port(id);
  [F.x, F.y] = sea.findPortSeaCoord(port.x, port.y);
  F.subX = F.subY = 0; F.dir = 8;
  F.flags = (F.flags & ~M.FleetFlag.IN_PORT) | M.FleetFlag.AT_SEA;
  g.lastPort = null; g.seaFlags2 = 0; g.daysAtSea = 0;
  await sea.enterSea({ fromPort: true, immediate: true });
}

async function snapshot(c) {
  mirror = null;
  assert.ok(M.saveEmergencyAutoSnapshot(c));
  await new Promise(resolve => setImmediate(resolve));
  return M.parseSaveJson(mirror).autoSave;
}

async function restore(slot, a = session()) {
  assert.ok(await new M.Title(a.c).applySaveSlot(slot));
  if (a.g.port === null) await a.sea.enterSea({ immediate: true });
  else await a.sea.enter({ immediate: true });
  return a;
}

function extraShip(a, record = 1) {
  const captain = a.m.partyCrew(0);
  Object.assign(a.m.ship(record).data, structuredClone(a.m.ship(0).data), { name: "二号船" });
  Object.assign(a.ship(1).data, a.ship(0).data, { ship: record });
  Object.assign(a.crew(1).data, structuredClone(a.crew(0).data), { captain });
  a.m.person(captain).role = 2;
  a.sea.b.fleetRecalc();
}

async function story(a, env, building) {
  const sc = new M.StorySession(a.c);
  sc.scene = a.sea;
  assert.ok(await sc.check(env, a.g.port, building));
  return sc;
}

await test("各开局首船由主角接管，出港后的载重与港内一致", () => {
  for (const file of fs.readdirSync(base + "/presets").filter(name => /_c\d+\.json$/.test(name))) {
    const a = session(file.slice(0, -5)), b = a.sea.b;
    const slots = b.fleetSlots();
    if (!slots.length) {
      assert.equal(b.findMate(), 1, file);
      assert.equal(b.deliveryCaptain, a.g.hero, file);
      continue;
    }
    const loads = slots.map(i => b.loadTotal(i));
    a.g.port = null; a.sea.seaPanel();
    assert.deepEqual(slots.map(i => a.crew(i).loadTotal), loads, file);
  }
});

await test("本船的水粮不足时跨船补足，配给和岸上减半按用餐船结算一次", async () => {
  const a = session();
  extraShip(a);
  await depart(a);
  a.ship(0).crew = 10; a.ship(1).crew = 12;
  a.m.party.waterRation = 100; a.m.party.foodRation = 50;
  a.crew(0).water = 3; a.crew(1).water = 65;
  a.crew(0).food = 3; a.crew(1).food = 36;
  a.crew(0).morale = a.crew(1).morale = 90;
  const before = a.sea.commandsObj().orderSummary();
  assert.deepEqual([before.waterDays, before.foodDays], [2, 3]);
  a.sea.waterDaily(); a.sea.foodDaily();
  assert.deepEqual([a.crew(0).water, a.crew(1).water, a.crew(0).food, a.crew(1).food], [0, 44, 0, 26]);
  const reloaded = await restore(await snapshot(a.c));
  const next = reloaded.sea.commandsObj().orderSummary();
  assert.deepEqual([next.waterDays, next.foodDays], [1, 2]);
  reloaded.g.seaFlags2 |= M.SeaFlag2.LANDED_COAST;
  reloaded.sea.foodDaily(); reloaded.sea.waterDaily();
  assert.deepEqual([reloaded.crew(1).water, reloaded.crew(1).food], [31, 19]);
});

await test("靠港等待确认期间存档仍在海上，确认后只结算一次", async () => {
  const a = session();
  await depart(a, 1);
  a.g.daysAtSea = 5;
  a.m.port(1).region &= ~M.PortRegion.VISITED;
  let pending;
  a.c.menu.yesNo = async () => { pending = await snapshot(a.c); return false; };
  await a.sea.dock();
  const reloaded = await restore(pending);
  assert.equal(reloaded.g.port, null);
  assert.equal(reloaded.m.port(1).region & M.PortRegion.VISITED, 0);
  assert.equal(reloaded.sea.nearbyDockPort(), 1);
  await reloaded.sea.dock();
  assert.equal(reloaded.g.port, 1);
  assert.ok(reloaded.m.port(1).region & M.PortRegion.VISITED);
  assert.ok(M.canCaptureSave(reloaded.c));
});

await test("委任途中手动靠港立即结束海上行动，重读再出港也不会续走旧航线", async () => {
  const a = session(), { sea, g, c, clock, m } = a;
  await depart(a, 0);
  m.port(1).region |= M.PortRegion.DISCOVERED;
  setCourse(a, 1);
  const time = c.rt.time;
  sea.fleetsMove = sea.heroMove = () => assert.fail("已经上岸，不得在港口地图执行海上移动");
  sea.pendingCmd = "dock";
  await clock.slot();
  assert.equal(c.rt.time, time + 1);
  assert.equal(g.port, 0);
  assert.equal(g.seaFlags2 & M.SeaFlag2.AUTO_MASK, 0);
  const back = await restore(await snapshot(c));
  await back.sea.departFromPort(3);
  const berth = back.sea.getContinuousFleetPos(back.F);
  await back.sea.heroMove();
  await back.sea.seaTick();
  assert.equal(back.sea.nearbyDockPort(), 0);
  assert.deepEqual(back.sea.getContinuousFleetPos(back.F), berth);
});

await test("预设和旧船位出港时定位到当前码头，只扣一次出港补给", async () => {
  for (const preset of ["uw2_h0_c05", "gaiden_h0_c01"]) {
    const a = session(preset), { sea, g, F, c } = a;
    const pid = g.port;
    if (preset.startsWith("gaiden")) { F.x = 118; F.y = 358; }
    g.daysAtSea = 10;
    g.seaFlags2 |= M.SeaFlag2.DELEGATED;
    const stock = () => sea.commandsObj().orderSummary().waterDays;
    const days = stock();
    assert.ok(days > 0);
    c.palette.fadeBlack = () => assert.equal(M.canCaptureSave(c), false);
    assert.equal(await sea.departFromPort(days), true);
    assert.equal(g.port, null);
    assert.equal(g.lastPort, null);
    assert.equal(g.seaFlags2 & M.SeaFlag2.AUTO_MASK, 0);
    assert.equal(g.daysAtSea, 0);
    assert.equal(stock(), days - 1);
    assert.equal(sea.nearbyDockPort(), pid);
    assert.deepEqual(sea.getContinuousFleetPos(F), [F.x, F.y]);
    assert.equal(M.canCaptureSave(c), true);
  }
});

await test("空槽、坏档和无效请求保留正在运行的日历和舰队", async () => {
  const { c, g, sea, clock } = session();
  Object.assign(c.rt, { year: 34, month: 6, day: 11, time: 56 });
  const now = { ...c.rt }, notices = [], old = c.state.captureNamedState();
  c.shell.showToast = msg => notices.push(msg);
  c.saveStore.bundle.slots[1] = M.createNamedSaveSlot(1, old);
  c.saveStore.bundle.slots[1].state.tables.fleets.pop();
  for (const slotKey of [9, 1, "auto", undefined]) {
    await sea.commandsObj().runAction({ type: "loadSlot", slotKey });
    assert.equal(clock.abort(), false);
    assert.equal(c.palette.ending, 0);
    assert.deepEqual(c.rt, now);
    assert.deepEqual(c.state.captureNamedState(), old);
  }
  assert.ok(notices.length >= 3);
  assert.notEqual(g.day, now.day);
});

await test("指令菜单和顶部读档都只应用一次已选快照，切换期间更新自动档不影响读档", async () => {
  for (const mode of ["menu", "hud"]) {
    const { clock, c, g } = session();
    const key = mode === "menu" ? 0 : "auto";
    const before = g.money, target = c.state.captureNamedState();
    Object.assign(target.globals, { money: before + 918, time: 44, day: 8 });
    const put = slot => {
      if (key === "auto") c.saveStore.bundle.autoSave = slot;
      else c.saveStore.bundle.slots[key] = slot;
    };
    const shown = M.createNamedSaveSlot(key, target);
    put(shown);
    c.shell.saveModal = { open: async mode => { assert.equal(mode, "load"); return shown; } };
    const done = new Error("done");
    let previous;
    clock.mainLoop = async () => {
      if (!previous) {
        previous = clock.portScene;
        const cmd = previous.commandsObj();
        put(M.createNamedSaveSlot(key, c.state.captureNamedState()));
        if (mode === "menu") assert.equal(await cmd.saveLoad(1), 1);
        else await cmd.runAction({ type: "loadSlot", slotKey: key, slot: shown });
        assert.equal(g.money, before);
        assert.equal(M.saveEmergencyAutoSnapshot(c), false);
        put(null);
        return;
      }
      assert.notEqual(clock.portScene, previous);
      assert.equal(g.money, before + 918);
      assert.deepEqual([c.rt.day, c.rt.time], [8, 44]);
      assert.ok(M.canCaptureSave(c));
      throw done;
    };
    await assert.rejects(clock.run(), err => err === done);
  }
});

await test("外传资源加载失败保留本篇与当前日期，重试会重新读取失败文件再切换", async () => {
  const { c, clock, g, sea } = session(), fetchLocal = globalThis.fetch;
  c.portAssets = { ...assets };
  c.saveStore.bundle.slots[0] = read(base + "/presets/gaiden_h0_c01.json");
  const original = c.state.captureNamedState(), now = { ...c.rt }, notices = [];
  c.shell.showToast = msg => notices.push(msg);
  const failUrl = "/gaiden/data/world_miranda.json";
  let attempts = 0, fail = true;
  c.ASSETS = base + "/retry";
  globalThis.fetch = async url => {
    if (String(url).endsWith(failUrl)) {
      attempts++;
      if (fail) return { ok: false, status: 503 };
    }
    return fetchLocal(String(url).replace(c.ASSETS, base));
  };
  try {
    const load = scene => scene.commandsObj().runAction({ type: "loadSlot", slotKey: 0 });
    await load(sea);
    assert.deepEqual(c.state.captureNamedState(), original);
    assert.equal(c.campaign, "uw2");
    assert.deepEqual(c.rt, now);
    assert.ok(M.canCaptureSave(c));
    assert.match(notices.at(-1), /503/);
    fail = false;
    const done = new Error("done");
    let pass = 0;
    clock.mainLoop = async () => {
      if (pass++ === 0) {
        await load(clock.portScene);
        assert.equal(c.campaign, "uw2");
        assert.ok(clock.abort());
        return;
      }
      assert.equal(c.campaign, "gaiden");
      assert.equal(c.state.campaign, "gaiden");
      assert.equal(g.port, 10);
      assert.equal(c.portAssets.colony, c.gaidenAssets.colony);
      assert.equal(attempts, 2);
      throw done;
    };
    await assert.rejects(clock.run(), err => err === done);
  } finally {
    globalThis.fetch = fetchLocal;
  }
});

await test("旅馆淡出不能覆盖完整存档，跨天后保留自选起床时间，港内不增加出海天数", async () => {
  const { sea, g, c, clock } = session();
  g.time = c.rt.time = 40;
  g.daysAtSea = 7;
  const last = await snapshot(c);
  c.palette.fadeBlack = () => assert.equal(M.saveEmergencyAutoSnapshot(c), false);
  sea.action = async () => {
    await sea.b.innSleep(3);
    assert.equal(M.canCaptureSave(c), false);
    return 2;
  };
  await clock.day();
  assert.deepEqual(M.parseSaveJson(mirror).autoSave, last);
  assert.equal(g.daysAtSea, 7);
  assert.equal(g.time, 9);
  c.rt.day++;
  c.rt.time = g.time;
  assert.equal((await restore(await snapshot(c))).c.rt.time, 9);
  sea.teleportToSeaNear(118, 358);
  assert.equal(g.daysAtSea, 0);
});

await test("旧档已在旅馆就寝时直接结算到次日，不再额外行动", async () => {
  const { sea, g, c, clock } = session();
  g.time = c.rt.time = 40;
  g.dailyFlags |= M.DailyFlag.SLEPT_AT_INN;
  sea.action = () => assert.fail("已就寝不应再请求一次港内操作");
  await clock.day();
  assert.equal(g.time, 24);
  assert.equal(g.dailyFlags, 0);
});

await test("暴风雨结算后的手动和自动存档不会在同一时刻再次扣耐久", async () => {
  const a = session();
  await depart(a);
  a.g.time = a.c.rt.time = 12;
  a.g.dailyFlags = M.DailyFlag.HIRED_SAILORS;
  a.g.weather = M.Weather.PROTECTED | 1;
  a.g.seaFlags2 = M.SeaFlag2.STOPPED;
  a.ship(0).durability = a.ship(0).maxDurability = 95;
  a.c.sys.rng.random = () => 0;
  let auto, manual;
  a.sea.seaInput = async () => {
    auto = await snapshot(a.c);
    manual = M.createNamedSaveSlot(0, M.captureManualSave(a.c.state, a.c.rt));
    a.c.palette.ending = 0x7f;
  };
  await a.clock.day();
  const hp = a.ship(0).durability;
  assert.ok(hp < 95);
  for (const slot of [manual, auto]) {
    const back = await restore(slot);
    back.c.sys.rng.random = () => 0;
    let next = false;
    back.sea.seaInput = async () => {
      const time = back.c.rt.time;
      assert.ok(back.g.dailyFlags & M.DailyFlag.HIRED_SAILORS);
      if (time < 24) {
        assert.equal(back.ship(0).durability, hp, "同一时刻风暴伤害重复结算");
        assert.equal(back.ship(0).maxDurability, 94);
      } else {
        assert.equal(time, 24);
        assert.ok(back.ship(0).durability < hp);
        assert.equal(back.ship(0).maxDurability, 93);
        back.c.palette.ending = 0x7f;
        next = true;
      }
    };
    await back.clock.day();
    assert.ok(next);
  }
});

await test("风暴中途沉船不可保存半支舰队的结算，结束后可保存", async () => {
  const a = session();
  extraShip(a);
  await depart(a);
  a.g.time = a.c.rt.time = 12;
  a.g.weather = M.Weather.PROTECTED | 1;
  a.ship(1).durability = 1;
  let prompts = 0;
  a.c.menu.waitPrompt = async () => {
    prompts++;
    assert.equal(M.saveEmergencyAutoSnapshot(a.c), false);
  };
  a.sea.seaInput = async () => {
    assert.ok(M.canCaptureSave(a.c));
    a.c.palette.ending = 0x7f;
  };
  await a.clock.day();
  assert.equal(prompts, 1);
  assert.deepEqual(a.sea.b.fleetSlots(), [0]);
});

await test("跨天鼠患对话不能把已经扣过的补给和旧日期一起存下", async () => {
  const a = session();
  await depart(a);
  a.g.time = a.c.rt.time = 71;
  a.g.daysAtSea = 31; a.g.weather = 0; a.g.seaFlags2 = M.SeaFlag2.STOPPED;
  a.crew(0).food = a.crew(0).water = 100;
  a.sea.seaItemFlags = 0;
  a.c.sys.rng.random = n => n === 105 ? 104 : 0;
  const last = await snapshot(a.c);
  let prompts = 0;
  a.c.menu.waitPrompt = async () => {
    prompts++;
    assert.equal(a.c.rt.time, 72);
    assert.ok(a.crew(0).water < 100);
    assert.equal(M.saveEmergencyAutoSnapshot(a.c), false);
  };
  await a.clock.day();
  assert.equal(prompts, 1);
  assert.equal(a.g.daysAtSea, 32);
  assert.deepEqual(M.parseSaveJson(mirror).autoSave, last);
  a.c.rt.day++;
  a.c.rt.time = a.g.time;
  const b = await restore(await snapshot(a.c));
  assert.deepEqual([b.g.time, b.g.daysAtSea, b.crew(0).water], [0, 32, a.crew(0).water]);
});

await test("剧情奖励只发一次，读档后回里斯本住宅也不能重复领", async () => {
  const a = session();
  a.g.heroChap = 3; a.g.heroSec = 13; a.g.port = 0;
  const before = a.g.money;
  let waits = 0;
  a.c.storyHost.waitKey = async () => {
    waits++;
    assert.equal(M.saveEmergencyAutoSnapshot(a.c), false);
  };
  await (await story(a, M.ENV_HERO, 7)).run(M.ENV_HERO);
  assert.ok(waits > 0);
  assert.equal(a.g.money, before + 10000);
  const b = await restore(await snapshot(a.c));
  await (await story(b, M.ENV_HERO, 7)).run(M.ENV_HERO);
  assert.equal(b.g.money, before + 10000);
  await assert.rejects(M.withSaveBlocked(b.c, () => M.withSaveBlocked(b.c, async () => { throw Error("cancel"); })));
  assert.ok(M.canCaptureSave(b.c));
});

await test("奥托换船按编队船位分配独立记录，保留船长和港内造船订单", async () => {
  const a = session("uw2_h2_c01");
  extraShip(a);
  a.sea.b.swapSlots(0, 1);
  a.g.heroChap = 0; a.g.heroSec = 2; a.g.port = 1; a.c.rt.time = 63;
  const old = structuredClone(a.m.ship(0).data);
  Object.assign(a.m.ship(2).data, old, { name: "在建船" });
  Object.assign(a.m.dockSlot(0).data, { ship: 2, flags: M.ShipSlotFlag.BUILDING });
  a.crew(10).captain = 1 | M.GameConst.DOCKED_CAPTAIN;
  a.m.portEconomy(1).data.buildDays = 12;
  const sc = await story(a, M.ENV_HERO, 3);
  sc.runner.writeFlag("chapter.otto.welcomeOrSevilleTavernIntel", true);
  await sc.run(M.ENV_HERO);
  const b = await restore(await snapshot(a.c));
  assert.equal(b.g.heroSec, 3);
  assert.deepEqual([b.ship(0).ship, b.ship(1).ship], [1, 0]);
  assert.deepEqual([b.crew(0).captain, b.crew(1).captain], [b.m.partyCrew(0), b.g.hero]);
  assert.equal(b.m.ship(1).name, "巴克斯");
  assert.deepEqual(b.m.ship(0).data, old);
  assert.equal(b.m.portEconomy(1).data.buildDays, 12);
  assert.equal(b.m.ship(2).name, "在建船");
});

await test("海上遇难后清空货舱、释放个人记录并重算战力，船长仍在队", async () => {
  const a = session();
  await depart(a);
  const strength = a.F.strength, free = M.findFreeShipRecords(a.m).length;
  extraShip(a);
  a.crew(1).setCargoGoods(0, 2); a.crew(1).setCargoAmts(0, 12);
  const encounter = a.m.runtime.seaEncounters.find(e => e.eventId === 2);
  a.F.x = encounter.x; a.F.y = encounter.y;
  a.c.menu.waitPrompt = async () => assert.equal(M.canCaptureSave(a.c), false);
  await a.sea.discover();
  const b = await restore(await snapshot(a.c));
  assert.equal(M.findFreeShipRecords(b.m).length, free);
  assert.equal(b.F.strength, strength);
  assert.equal(b.ship(1).flags, 0);
  assert.equal(b.crew(1).water, 0);
  assert.equal(b.crew(1).getCargoGoods(0), null);
  assert.equal(b.crew(1).getCargoAmts(0), 0);
  assert.equal(b.m.person(b.m.partyCrew(0)).role, 6);
});

await test("个人记录或舰队船位耗尽时王室援助不覆盖旗舰或相邻舰队", () => {
  for (const fullRecords of [true, false]) {
    const a = session(), palace = new M.Palace(a.sea.b);
    if (fullRecords) {
      for (let i = 1; i < M.WorldConst.TOTAL_SHIPS; i++) a.m.ship(i).type = 5;
    } else {
      for (let i = 1; i < M.GameConst.FLEET_SHIPS; i++) {
        Object.assign(a.ship(i).data, { ship: i, flags: M.ShipSlotFlag.BUILDING });
      }
    }
    const before = a.c.state.captureNamedState();
    assert.equal(palace.makeShip(10), null);
    assert.deepEqual(a.c.state.captureNamedState(), before);
  }
  const a = session();
  assert.equal(new M.Palace(a.sea.b).makeShip(10), 1);
  assert.equal(a.ship(1).flags, M.ShipSlotFlag.BUILDING);
});

await test("海上失踪或临阵离队的船长不会把工资留给下一位剧情同伴", async () => {
  for (const desert of [false, true]) {
    const a = session();
    extraShip(a, 4);
    M.setPartySalaryUnit(a.m, 0, 13);
    if (desert) new M.NavalBattle(a.sea).leave(1);
    else a.sea.dropShip(1, a.crew(1));
    assert.equal(M.requestStoryCrew(a.m, 72), "joined");
    assert.equal(a.m.partyCrew(0), 72);
    assert.equal(M.getPartySalaryUnit(a.m, 0), 0);
    const gold = a.g.money;
    await a.clock.monthly.salary();
    assert.equal(gold - a.g.money, 40);
  }
});

await test("船长失踪后不再隶属主角，下月复用旧人物记录时能在酒馆招募", async () => {
  const a = session(), { m, c, sea, clock } = a;
  extraShip(a);
  const id = a.crew(1).captain, p = m.person(id);
  p.portrait |= M.Portrait.COMPOSED;
  sea.dropShip(1, a.crew(1));
  assert.deepEqual([p.fleet, p.role, p.stayPort, p.face & M.PersonFace.ACTIVE], [M.PersonFleet.NONE, 0, null, 0]);
  p.role = 6; // 旧档的空记录可能还带着船员职务。
  clock.monthly.rnd = n => n === 3 ? 0 : c.sys.rng.random(n);
  clock.monthly.persons();
  assert.ok(p.face & M.PersonFace.ACTIVE);
  assert.notEqual(p.stayPort, null);
  sea.b.mate = p.ref;
  assert.equal(await sea.b.mateHireCheck(0), 1);
});

await test("月末对手追级最多升到 100，能力只成长实际获得的级数", () => {
  const { m, clock, sea } = session(), h = m.heroPerson(), p = m.person(1);
  h.navLevel = h.battleLevel = 100;
  p.navLevel = p.battleLevel = 99;
  const growth = [];
  clock.monthly.grow = (id, d, kind) => { if (id === p.id) growth.push([d, kind]); };
  clock.monthly.rnd = n => n - 1;
  clock.monthly.rivals();
  assert.deepEqual([p.navLevel, p.battleLevel], [100, 100]);
  assert.deepEqual(growth, [[1, 0], [1, 1]]);
  p.navLevel = p.battleLevel = 101;
  assert.equal(sea.levelUp(p, 10000), 0);
  assert.equal(new M.NavalBattle(sea).levelUp(p, 10000), 0);
});

await test("载入预设时按现役船耐久补齐各国舰队的战力，保留已设定的值", () => {
  for (const file of fs.readdirSync(base + "/presets").filter(name => /_c\d+\.json$/.test(name))) {
    const { m } = session(file.slice(0, -5));
    for (let id = 0; id < M.WorldConst.TOTAL_FLEETS; id++) {
      const f = m.fleet(id);
      if (!(f.flags & M.FleetFlag.AT_SEA)) continue;
      let sum = 0;
      for (let i = 0; i < M.GameConst.FLEET_SHIPS; i++) {
        const s = f.shipSlot(i);
        if ((s.flags & M.ShipSlotFlag.STATE_MASK) === M.ShipSlotFlag.ACTIVE) sum += s.durability;
      }
      assert.equal(f.strength, Math.ceil(sum / 5), file + " fleet " + id);
    }
    m.fleet(1).strength = 123;
    M.fillMissingFleetStrengths(m);
    assert.equal(m.fleet(1).strength, 123);
  }
});

await test("原提督已在酒馆加入我方，追兵不得把玩家当作普通舰队自动扣耐久", async () => {
  const a = session(), { m, c, g, sea, F } = a, ai = sea.ai;
  const old = m.fleet(1), target = old.admiral, pursuer = m.fleet(67);
  ai.release(old);
  const p = m.person(target);
  assert.notEqual(p.stayPort, null);
  g.port = p.stayPort;
  sea.b.mate = p.ref; sea.b.mateNo = target;
  assert.equal(await sea.b.mateHireCheck(0), 1);
  assert.equal(await sea.b.mateFee(500), 0);
  await depart(a, g.port);
  for (let i = 0; i < 73; i++) ai.tickGraceCounters();
  assert.equal(ai.hasHeroEncounterCooldown(pursuer), false);
  c.rt.time = 22; ai.v.curFleet = pursuer.id;
  const before = a.ship(0).durability;
  for (const action of ["contact", "cellTarget", "retarget", "fight"]) {
    pursuer.mission = 5; pursuer.target = target; pursuer.x = F.x; pursuer.y = F.y;
    if (action === "fight") await ai.fight(target, pursuer);
    else if (action === "retarget") ai.retarget(pursuer);
    else assert.equal(ai[action](pursuer), M.GameConst.EMPTY_SLOT);
    assert.equal(pursuer.mission, 0);
    assert.equal(a.ship(0).durability, before);
  }
});

await test("其他舰队交战按实际参战国结算外交关系，战败解散也不漏算", async () => {
  for (const sink of [false, true]) {
    const { m, sea, c } = session(), ai = sea.ai;
    const attacker = m.fleet(1), defender = m.fleet(11);
    for (const fl of [attacker, defender]) {
      fl.flags = M.FleetFlag.AT_SEA;
      for (let i = 0; i < M.GameConst.FLEET_SHIPS; i++) fl.shipSlot(i).flags = i ? 0 : M.ShipSlotFlag.ACTIVE;
      fl.shipSlot(0).durability = fl === defender && sink ? 1 : 100;
      ai.strength(fl);
    }
    attacker.mission = 7;
    ai.v.curFleet = attacker.id;
    ai.v.missionNation = 2; // 上一个在港执行任务的是第三国。
    c.rt.time = 23;
    sea.inRegion = () => true;
    const before = m.country(0).getRelations(1), other = m.country(2).getRelations(1);
    await ai.fight(defender.admiral, attacker);
    assert.equal(defender.admiral === null, sink);
    assert.ok(m.country(0).getRelations(1) < before);
    assert.equal(m.country(1).getRelations(0), m.country(0).getRelations(1));
    assert.equal(m.country(2).getRelations(1), other);
  }
});

await test("交接船长时不可存下无旗舰的编队，主角重新任职后可以保存", async () => {
  const a = session(), { c, m, sea, g } = a;
  const cmd = new M.Commands(sea);
  await snapshot(c);
  const previous = mirror;
  cmd.setCaptain(0, m.partyCrew(0));
  assert.equal(M.saveEmergencyAutoSnapshot(c), false);
  assert.equal(mirror, previous);
  cmd.setCaptain(0, g.hero);
  const b = await restore(await snapshot(c));
  assert.equal(b.crew(0).captain, g.hero);
  assert.equal(M.canCaptureSave(session("uw2_h0_c00").c), true);
});

await test("远征面板召入提督会解除原指挥权，移出前必须先交接船长，工资跟随同伴", () => {
  const a = session(), { m, sea, F } = a, old = m.fleet(1), id = old.admiral;
  assert.equal(M.setPersonInParty(m, id, true), true);
  assert.equal(old.admiral, null);
  assert.equal(old.flags & M.FleetFlag.AT_SEA, 0);
  assert.deepEqual([m.person(id).fleet, m.person(id).role, M.ROLE_NAMES[m.person(id).role]], [F.id, 6, "水手"]);
  assert.equal(M.setPersonInParty(m, id, true), true);
  assert.equal(M.partyMembers(m).filter(p => p === id).length, 1);
  extraShip(a);
  const captain = a.crew(1).captain, next = m.partyCrew(1);
  assert.equal(M.setPersonInParty(m, captain, false), false);
  M.setPartySalaryUnit(m, 1, 12);
  new M.Commands(sea).setCaptain(1, id);
  assert.equal(M.setPersonInParty(m, captain, false), true);
  assert.deepEqual([m.partyCrew(0), M.getPartySalaryUnit(m, 0)], [next, 12]);
  assert.equal(a.crew(1).captain, id);
  assert.equal(m.person(captain).role, 0);
});

await test("报废船只后立即释放船位与个人记录，并同步舰队战力", async () => {
  const a = session(), { m, sea, c, F } = a;
  extraShip(a);
  c.ui.primitives.confirmDialog = yes;
  await new M.Commands(sea).scrapShip(1);
  assert.deepEqual(sea.b.fleetSlots(), [0]);
  assert.ok(M.findFreeShipRecords(m).includes(1));
  assert.equal(F.strength, Math.ceil(a.ship(0).durability / 5));
});

await test("本篇和外传的王宫委托在无目标时结束，有目标时能找到最后一项", async () => {
  for (const preset of ["uw2_h0_c01", "gaiden_h0_c01"]) {
    for (const available of [false, true]) {
      const a = session(preset);
      a.g.commonChap = 11; a.g.commonSec = 1; a.g.port = a.F.homePort;
      for (let i = 0; i < M.WorldConst.TOTAL_DISCOVERIES; i++) a.m.discovery(i).flags |= M.DiscoveryFlag.REPORTED;
      if (available) {
        const last = a.m.discovery(M.WorldConst.TOTAL_DISCOVERIES - 1);
        last.flags = M.DiscoveryFlag.FOUND; last.item = 95;
      }
      const sc = await story(a, M.ENV_COMMON, 21);
      let budget = 2000;
      const step = sc.runner.execOne.bind(sc.runner);
      sc.runner.execOne = action => {
        assert.ok(--budget > 0, "王宫找物循环未退出");
        return step(action);
      };
      await sc.run(M.ENV_COMMON);
      if (available) assert.equal(a.m.runtime.story.common.values.contractSubject, 95);
      else assert.deepEqual([a.g.commonChap, a.g.commonSec], [0, 0]);
    }
  }
});

function setCourse(a, dest) {
  for (let i = 0; i < nodes.length; i++) M.markExploreLocationNode(a.m, i);
  const mate = a.m.person(a.m.partyCrew(0));
  mate.skills |= M.SkillFlag.SURVEY;
  mate.role = 3;
  assert.equal(a.sea.delegateToPort(dest), 1);
}

await test("换船或登陆的余货分配完成前保留上一次完整存档", async () => {
  const a = session();
  const before = await snapshot(a.c);
  const left = { goods: [3], amt: [12] };
  a.c.ui.workbenches.runLeftovers = async (_b, goods, amt) => {
    assert.equal(M.saveEmergencyAutoSnapshot(a.c), false);
    a.crew(0).setCargoGoods(0, goods[0]);
    a.crew(0).setCargoAmts(0, amt[0]);
    assert.equal(M.saveEmergencyAutoSnapshot(a.c), false);
  };
  await a.sea.b.leftovers(left);
  assert.deepEqual(M.parseSaveJson(mirror).autoSave, before);
  const b = await restore(await snapshot(a.c));
  assert.equal(b.crew(0).getCargoAmts(0), 12);
});

await test("同一窗口读档后重建委任目标，不继承前一局的追击冷却、向导或起床时间", async () => {
  const a = session();
  await depart(a);
  setCourse(a, 1);
  for (let i = 0; i < 90; i++) {
    a.g.portFlags = 5;
    await a.sea.heroMove();
    await a.sea.seaTick();
  }
  const slot = await snapshot(a.c);
  const fresh = await restore(slot);
  setCourse(a, 0);
  a.c.landRT = { waterFound: 2, guideCount: 3 };
  a.c.innWakeSlot = 41;
  a.sea.ai.grantEscapeGrace(a.m.fleet(1));
  assert.equal(a.sea.ai.hasHeroEncounterCooldown(a.m.fleet(1)), true);
  await restore(slot, a);
  for (const game of [a, fresh]) {
    assert.equal(game.sea.resolveDelegatedPortId(game.F), 1);
    assert.equal(game.sea.ai.hasHeroEncounterCooldown(game.m.fleet(1)), false);
    assert.equal(game.c.landRT, undefined);
    assert.equal(game.c.innWakeSlot, undefined);
  }
});

// 只验证委任寻路和移动。船只按原始速度航行，禁用随机遭遇、风暴及补给结算。
// 不干预路径，不传送、强制靠港或自动改向。每个逻辑刻只让 seaTick 推进一次物理帧。
async function voyage(src, dest, fixedWind, limit, fromMap = false) {
  const a = session(), { m, sea, c, g, clock, F } = a;
  for (let i = 0; i < M.WorldConst.TOTAL_PORTS; i++) m.port(i).region |= M.PortRegion.DISCOVERED;
  await depart(a, src);
  const goal = m.port(dest);
  if (fromMap) {
    for (let i = 0; i < nodes.length; i++) M.markExploreLocationNode(m, i);
    c.ui.primitives.selectSeaWorldTarget = async () => ({ wx: goal.x, wy: goal.y });
    assert.equal(await sea.chooseDest(), 1);
  } else setCourse(a, dest);
  const tag = m.port(src).name + " → " + goal.name + (fixedWind ? " 固定风" : " 变化风");
  g.portFlags = 5; g.windCur = 0;
  c.ui.primitives.selectSeaWorldTarget = () => assert.fail(tag + " 中途丢失目标");
  c.menu.yesNo = async () => {
    assert.equal(sea.nearbyDockPort(), dest, tag);
    return true;
  };
  for (let t = 0; t < limit; t++) {
    c.rt.time = t % 72;
    if (!fixedWind && t % 12 === 0) {
      await clock.weather();
      g.weather = 0;
    }
    await sea.heroMove();
    if (g.port !== null) {
      assert.equal(g.port, dest, tag);
      return;
    }
    assert.ok(g.seaFlags2 & M.SeaFlag2.DELEGATED, tag);
    assert.equal(F.destX, goal.x, tag);
    assert.equal(F.destY, goal.y, tag);
    await sea.seaTick();
  }
  assert.fail(tag + " 超时，船位 " + F.x + "," + F.y);
}

await test("航行区域的边缘和分页处按船身占用的四格判断水陆", async () => {
  const a = session(), sea = a.sea;
  await depart(a);
  const left = sea.item * 720 + sea.bufOriginX, top = sea.bufOriginY;
  for (let dx = 0; dx < 96; dx++) for (let dy = 0; dy < 96; dy++) {
    const x = left + dx, y = top + dy;
    const expected = sea._worldCellTileLand(x, y) || sea._worldCellTileLand(x + 1, y)
      || sea._worldCellTileLand(x, y + 1) || sea._worldCellTileLand(x + 1, y + 1);
    assert.equal(sea.safeWorldLandAt(x, y), expected, `世界坐标 ${x},${y}`);
    assert.equal(sea.landAt(x, y), expected, `局部航线 ${x},${y}`);
  }
  for (const [x, y] of [[718, 480], [719, 480], [1438, 50], [2159, 168], [-1, 168]]) {
    assert.equal(sea.safeWorldLandAt(x, y), 0);
    assert.deepEqual(sea.findNearestSeaCoord(x, y), [x < 0 ? x + 2160 : x, y]);
  }
});

await test("远征传送只落在水面，空发现物和非法港口不改变当前位置或营地", async () => {
  const a = session(), { sea, g, m, F } = a;
  const original = a.c.state.captureNamedState();
  assert.equal(sea.teleportToSeaNear(0, 0), null);
  assert.equal(sea.teleportToPort(-1), false);
  assert.equal(sea.teleportToPort(NaN), false);
  const berthFinder = sea.findPortSeaCoord;
  sea.findPortSeaCoord = () => null;
  assert.equal(await sea.departFromPort(3), false);
  assert.equal(sea.teleportToPort(0), false);
  sea.findPortSeaCoord = berthFinder;
  assert.deepEqual(a.c.state.captureNamedState(), original);
  assert.equal(sea._pendingTeleportSea, undefined);
  await depart(a);
  g.seaFlags2 = M.SeaFlag2.LANDED_COAST | M.SeaFlag2.STOPPED;
  g.discoveryId = 5;
  const berth = [F.x, F.y];
  for (const [x, y] of [[0, 0], [1, 0], [NaN, 0], [0, Infinity]]) {
    assert.equal(sea.teleportToSeaNear(x, y), null);
    assert.equal(g.discoveryId, 5);
    assert.deepEqual([F.x, F.y], berth);
  }
  for (let i = 0; i < M.WorldConst.MAP_DISCOVERIES; i++) {
    const d = m.discovery(i);
    const pos = sea.findNearestSeaCoord(d.x, d.y);
    assert.ok(pos && !sea.safeWorldLandAt(...pos), "发现物 " + i);
  }
  for (let i = 0; i < M.WorldConst.TOTAL_PORTS; i++) {
    const p = m.port(i);
    const pos = sea.findPortSeaCoord(p.x, p.y);
    assert.ok(pos && !sea.safeWorldLandAt(...pos), "港口 " + i);
  }
});

await test("斜向窄水道双向通过时没有跳格，中途停船存读档只产生格内取整误差", async () => {
  for (const [x0, y0, sx, sy] of [[990, 394, -1, -1], [989, 393, 1, 1], [1200, 910, 1, -1], [1201, 909, -1, 1]]) {
    const a = session(), { sea, F, c } = a;
    await depart(a);
    sea.teleportToSeaNear(x0, y0);
    const land = (x, y) => sea.isSeaTileLand(x, y);
    let x = x0, y = y0;
    for (let i = 1; i <= 12; i++) {
      const p = M.resolveCircleSeaMove(x, y, sx * 0.08, sy * 0.08, land);
      assert.ok(Math.hypot(p.wx - x, p.wy - y) < 0.13, "窄口中线不应把船推到另一岸");
      x = p.wx; y = p.wy;
      const saved = M.projectToLegal2x2(x, y, land);
      Object.assign(F, saved);
      assert.equal(sea.landAt(F.x, F.y), 0);
      if (i === 5) {
        const back = await restore(await snapshot(c));
        const [bx, by] = back.sea.getContinuousFleetPos(back.F);
        assert.ok(Math.hypot(bx - x, by - y) <= Math.SQRT2 / 120 + 1e-8, `读档偏移 ${x},${y} → ${bx},${by}`);
      }
    }
    assert.ok(Math.hypot(x - x0 - sx, y - y0 - sy) < 0.13);
  }
});

await test("委任航行允许从当前航点出发，缺少中途航点时不沿用上一条航线", () => {
  for (const fix of [false, true]) {
    const { F, m, c, sea } = session();
    c.prefs.fixDelegateRoute = fix;
    m.runtime.exploration.locationNodes.fill(false);
    const start = nodes[0], mid = nodes[184], goal = nodes[618];
    F.x = start.x; F.y = start.y;
    F.destX = mid.x; F.destY = mid.y;
    F.routeFlags = M.RouteFlag.NEEDS_ROUTE;
    assert.equal(sea.routeSearch(F), 1);
    assert.ok(F.routeFlags & M.RouteFlag.NODES_LEFT);
    assert.equal(F.getRoutePts(0), 184);
    F.destX = goal.x; F.destY = goal.y;
    F.setRoutePts(0, 137);
    F.routeFlags = M.RouteFlag.NEEDS_ROUTE;
    assert.equal(sea.routeSearch(F), 0);
    assert.equal(F.routeFlags & M.RouteFlag.NODES_LEFT, 0);
    assert.ok(F.routeFlags & M.RouteFlag.NEEDS_ROUTE);
    assert.equal(sea.autoSteer(F), 0xff);
    M.markExploreLocationNode(m, 184);
    assert.equal(sea.routeSearch(F), 1);
    assert.deepEqual([F.getRoutePts(0), F.getRoutePts(1)], [184, 618]);
  }
});

await test("已经在航行的船找不到指定航线时确实停船，读档后也不会漂移", async () => {
  for (const fix of [true, false]) {
    const a = session(), { F, m, g, sea, c } = a;
    c.prefs.fixDelegateRoute = fix;
    await depart(a);
    m.runtime.exploration.locationNodes.fill(false);
    g.portFlags = 5; g.windCur = 0;
    sea.steer(6);
    await sea.heroMove();
    await sea.seaTick();
    const before = sea.getContinuousFleetPos(F);
    c.ui.primitives.selectSeaWorldTarget = async () => ({ wx: m.port(98).x, wy: m.port(98).y });
    assert.equal(await sea.chooseDest(), 1);
    await sea.heroMove();
    assert.equal(g.seaFlags2 & M.SeaFlag2.AUTO_MASK, 0);
    await sea.seaTick();
    assert.deepEqual(sea.getContinuousFleetPos(F), before);
    assert.ok(g.seaFlags2 & M.SeaFlag2.STOPPED);
    const back = await restore(await snapshot(c));
    const pos = back.sea.getContinuousFleetPos(back.F);
    await back.sea.heroMove();
    await back.sea.seaTick();
    assert.deepEqual(back.sea.getContinuousFleetPos(back.F), pos);
    back.sea.steer(6);
    await back.sea.seaTick();
    assert.notDeepEqual(back.sea.getContinuousFleetPos(back.F), pos);
  }
});

await test("取消重选目的地不应冻结原委任，抵达后放弃靠港则停船", async () => {
  const a = session(), { sea, g, F, c, m } = a;
  await depart(a);
  m.port(1).region |= M.PortRegion.DISCOVERED;
  setCourse(a, 1);
  c.ui.primitives.selectSeaWorldTarget = async () => null;
  assert.equal(await sea.chooseDest(), 0);
  assert.equal(g.seaFlags2 & (M.SeaFlag2.STOPPED | M.SeaFlag2.AUTO_MASK), M.SeaFlag2.DELEGATED);
  assert.equal(sea.resolveDelegatedPortId(F), 1);
  c.menu.yesNo = async () => false;
  setCourse(a, 0);
  await sea.heroMove();
  assert.equal(g.port, null);
  assert.equal(g.seaFlags2 & (M.SeaFlag2.STOPPED | M.SeaFlag2.AUTO_MASK), M.SeaFlag2.STOPPED);
});

await test("在营地时长按方向键和拖动海图均不能让船开走", async () => {
  const a = session(), { sea, g, F, c } = a;
  await depart(a);
  g.seaFlags2 = M.SeaFlag2.LANDED_COAST | M.SeaFlag2.STOPPED;
  const before = sea.getContinuousFleetPos(F);
  c.sys.heldDirVector = () => ({ dx: -1, dy: 0 });
  await sea.seaTick();
  c.sys.heldDirVector = () => null;
  Object.assign(c.sys.mouse, { dragActive: true, vx: 10, vy: 300 });
  await sea.seaTick();
  assert.deepEqual(sea.getContinuousFleetPos(F), before);
  assert.equal(g.seaFlags2, M.SeaFlag2.LANDED_COAST | M.SeaFlag2.STOPPED);
});

await test("委任航行能绕过半岛、穿过河道和跨越海图分页，远洋小岛不绕大陆", async () => {
  for (const [src, dest, limit] of [
    [35, 38, 600], [38, 35, 600], [14, 103, 1500], [105, 109, 2500], [120, 121, 3600], [118, 119, 1300],
  ]) await voyage(src, dest, false, limit);
});

await test("海图点选港口也会绕行，不能只按直线追踪隔岸的码头", async () => {
  await voyage(38, 35, false, 600, true);
  await voyage(14, 103, false, 1500, true);
});

if (process.argv.includes("--years")) {
  const presets = ["uw2_h0", "uw2_h1", "uw2_h2", "uw2_h3", "uw2_h4", "uw2_h5", "gaiden_h0", "gaiden_h1"];
  for (const [index, hero] of presets.entries()) {
    await test(hero + " 连续三年在港，逐日核对提督归属、舰队战力、等级和外交关系", async () => {
      const { c, m, g, sea, clock, F } = session(hero + "_c01");
      c.sys.rng = new M.Rng(42 + index);
      c.noFleetAI = c.noFleets = false;
      assert.notEqual(g.port, null);
      await sea.enter({ immediate: true });
      // 仅替代玩家操作和画面刷新。交给主循环推进日期、每日舰队行动、月底和年底结算。
      sea.action = async () => 1;
      sea.redraw = noop;
      const start = { ...c.rt }, day = clock.day.bind(clock);
      let days = 0;
      clock.day = async () => {
        const { year, month, day: date } = c.rt;
        const tag = hero + " day " + days;
        const party = new Set([g.hero, ...M.partyMembers(m)]);
        for (let i = 0; i < M.WorldConst.TOTAL_FLEETS; i++) {
          const f = m.fleet(i);
          if (!(f.flags & M.FleetFlag.AT_SEA)) continue;
          const where = tag + " fleet " + i;
          assert.notEqual(f.admiral, null, where);
          assert.equal(m.person(f.admiral).fleet, i, where);
          assert.equal(party.has(f.admiral), i === F.id, where);
          assert.equal(f.strength, M.fleetStrength(f), where);
        }
        for (let i = 0; i < M.WorldConst.TOTAL_PERSONS; i++) {
          const p = m.person(i);
          if (party.has(i)) assert.equal(p.fleet, F.id, tag);
          else if (p.fleet < M.WorldConst.TOTAL_FLEETS) assert.equal(m.fleet(p.fleet).admiral, i, tag);
          assert.ok(p.navLevel <= 100 && p.battleLevel <= 100, tag);
        }
        for (let i = 0; i < M.WorldConst.TOTAL_COUNTRIES; i++) {
          assert.equal(m.country(i).getRelations(i), 100, tag);
          for (let j = 0; j < i; j++) assert.equal(m.country(i).getRelations(j), m.country(j).getRelations(i), tag);
        }
        if (year === start.year + 3 && month === start.month && date === start.day) {
          c.palette.ending = M.EndingCode.QUIT_TO_TITLE;
          return;
        }
        assert.ok(++days <= 1096, tag);
        await day();
      };
      await clock.mainLoop();
      assert.equal(days, 1095);
    });
  }
}

if (process.argv.includes("--routes")) {
  await test("全海图每个斜向窄口双向斜切，船身不压岸、跳格或在重建船位时漂移", () => {
    const { sea, F } = session(), { SEA_WORLD_W: w, SEA_WORLD_H: h } = M;
    const land = (x, y) => sea.isSeaTileLand(x, y);
    const open = new Uint8Array(w * h);
    for (let y = 0; y < h - 1; y++) for (let x = 0; x < w; x++) {
      open[y * w + x] = M.isFootprint2x2WaterAt(x, y, land);
    }
    let passages = 0;
    const step = 0.055;
    for (let y = 0; y < h - 2; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, j = y * w + (x + 1) % w;
      if (open[i] === open[j] || open[i] !== open[j + w] || open[j] !== open[i + w]) continue;
      passages++;
      for (const sy of [1, -1]) {
        const sx = open[i] ? sy : -sy;
        const x0 = sx > 0 ? x : x + 1, y0 = sy > 0 ? y : y + 1;
        for (let turn = -40; turn <= 40; turn += 5) {
          const tag = `窄口 ${x0},${y0} 偏角 ${turn}°`;
          const angle = Math.atan2(sy, sx) + turn * Math.PI / 180;
          let wx = x0, wy = y0;
          for (let k = 0; k < 26; k++) {
            const p = M.resolveCircleSeaMove(wx, wy, step * Math.cos(angle), step * Math.sin(angle), land);
            assert.ok(Math.hypot(M.wrapDeltaX(wx, p.wx), p.wy - wy) < 2 * step, tag);
            wx = p.wx; wy = p.wy;
            assert.ok(M.isCircleWaterClear(wx + 1, wy + 1, M.shipCollisionRadiusAt(wx, wy, land), land), tag);
            Object.assign(F, M.projectToLegal2x2(wx, wy, land));
            assert.ok(open[F.y * w + F.x], tag);
            sea.physics.clear();
            const [rx, ry] = sea.getContinuousFleetPos(F);
            assert.ok(Math.hypot(M.wrapDeltaX(rx, wx), ry - wy) <= Math.SQRT2 / 120 + 1e-8, tag);
          }
          if (turn === 0) assert.ok(Math.hypot(M.wrapDeltaX(wx, x0 + sx), wy - y0 - sy) < step, tag);
        }
      }
    }
    assert.ok(passages > 0);
  });

  const ports = session().c.state.records.ports;
  for (const fixed of [true, false]) {
    await test((fixed ? "固定风" : "变化风") + "下 130 个港口分别前往两个最近的港口", async () => {
      const failures = [];
      for (const [i, p] of ports.entries()) {
        const nearest = ports.map((q, j) => ({ j, dist: Math.hypot(M.wrapDeltaX(p.x, q.x), p.y - q.y) }))
          .filter(v => v.j !== i).sort((a, b) => a.dist - b.dist).slice(0, 2);
        for (const { j } of nearest) {
          try { await voyage(i, j, fixed, 7200); }
          catch (error) { failures.push([i, j, error.message]); }
        }
      }
      assert.deepEqual(failures, []);
    });
  }
}
