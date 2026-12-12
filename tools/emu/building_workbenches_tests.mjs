import { readAssetJson } from "./assets.mjs";
import readWorldSeed from "./world_seed.cjs";
// tools/emu/building_workbenches_tests.mjs — 全 12 类港口建筑 + 赌博工作台端到端冒烟回归测试
// 每次迁移或修改 ui/buildings/* 与 scenes/* 时，验证全部工作台都能正常打开、切换所有页签、不抛异常且可干净关闭
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { testPortEconomy } from "./port_economy_regressions.mjs";

const ROOT = process.cwd();
const ENTRY = path.join(ROOT, "tools/work/building_workbenches_test_entry.ts");
const TMP = path.join(ROOT, "tools/work/building_workbenches_test_bundle.mjs");

fs.mkdirSync(path.dirname(ENTRY), { recursive: true });
fs.writeFileSync(
  ENTRY,
  `
export { GameState } from "../../web/src/model/state.ts";
export { NAME_CATALOG } from "../../web/src/text/name_catalog.ts";
export { Title } from "../../web/src/app/title.ts";
export { SaveStore } from "../../web/src/save/store.ts";
export { createEmptyBundle, createNamedSaveSlot } from "../../web/src/save/format.ts";
export { mainEnding } from "../../web/src/app/endgame.ts";
export { MainExit } from "../../web/src/game/main_exit.ts";
export { TextOut } from "../../web/src/text/text_out.ts";
export { createMessageApi } from "../../web/src/text/messages.ts";
export { Buildings } from "../../web/src/scenes/buildings.ts";
export { Market } from "../../web/src/scenes/market.ts";
export { Palace } from "../../web/src/scenes/palace.ts";
export { Office } from "../../web/src/scenes/office.ts";
export { House } from "../../web/src/scenes/house.ts";
export { Bank } from "../../web/src/scenes/bank.ts";
export { ItemShop } from "../../web/src/scenes/itemshop.ts";
export { Gamble } from "../../web/src/scenes/gamble.ts";
export { GameUI } from "../../web/src/ui/presenter.ts";
export { decodeUw2EndingParams } from "../../web/src/ui/ending_player/script.ts";
export { GameConst, ShipSlotFlag, SkillFlag, NobleFlag, ItemFlag, OptionFlag } from "../../web/src/model/flags.ts";
export { heroFleet, fleetShipSlot } from "../../web/src/model/world_helpers.ts";
export { writeStoryValue } from "../../web/src/model/story/progress.ts";
export { getWorkState } from "../../web/src/model/story/business.ts";
`,
  "utf8",
);

buildSync({
  entryPoints: [ENTRY],
  bundle: true,
  format: "esm",
  platform: "node",
  outfile: TMP,
});

const M = await import("file://" + TMP.replace(/\\/g, "/"));

const ASSETS = path.join(ROOT, "web/assets");
const world = readWorldSeed("data/world.json");
const names = M.NAME_CATALOG;
const msgText = JSON.parse(fs.readFileSync(path.join(ASSETS, "text/message.json"), "utf8"));
const itemMes = JSON.parse(fs.readFileSync(path.join(ASSETS, "text/item_mes.json"), "utf8"));


function withFakeDom(fn) {
  const origWinDesc = Object.getOwnPropertyDescriptor(globalThis, "window");
  const origDocDesc = Object.getOwnPropertyDescriptor(globalThis, "document");
  const origAddELDesc = Object.getOwnPropertyDescriptor(globalThis, "addEventListener");
  const origRaf = globalThis.requestAnimationFrame;

  function matchesSel(node, sel) {
    if (!node || !node.tagName) return false;
    if (sel.startsWith(".")) return Boolean(node.classList?.contains(sel.slice(1)));
    if (sel.startsWith("#")) return node.id === sel.slice(1);
    return node.tagName.toLowerCase() === sel.toLowerCase();
  }

  function makeEl(tag) {
    const children = [];
    const listeners = new Map();
    const classes = new Set();
    let clsStr = "";
    const el = {
      tagName: tag.toUpperCase(),
      id: "",
      type: "",
      value: "",
      disabled: false,
      style: { cssText: "", setProperty() {} },
      dataset: {},
      attributes: {},
      children,
      parentNode: null,
      textContent: "",
      _innerHTML: "",
      scrollTop: 0,
      scrollLeft: 0,
      get isConnected() {
        let cur = el;
        while (cur) {
          if (cur === fakeBody) return true;
          cur = cur.parentNode;
        }
        return false;
      },
      get className() { return clsStr; },
      set className(v) {
        clsStr = String(v || "");
        classes.clear();
        for (const t of clsStr.split(/\s+/).filter(Boolean)) classes.add(t);
      },
      classList: {
        toggle(c, force) {
          const on = force === undefined ? !classes.has(c) : Boolean(force);
          if (on) classes.add(c); else classes.delete(c);
          clsStr = [...classes].join(" ");
          return on;
        },
        contains: c => classes.has(c),
        add: (...cs) => { for (const c of cs) classes.add(c); clsStr = [...classes].join(" "); },
        remove: (...cs) => { for (const c of cs) classes.delete(c); clsStr = [...classes].join(" "); },
      },
      get innerHTML() { return el._innerHTML; },
      set innerHTML(v) {
        el._innerHTML = String(v || "");
        if (!el._innerHTML) children.splice(0, children.length);
      },
      get firstElementChild() { return children[0] ?? null; },
      get childElementCount() { return children.length; },
      setAttribute(k, v) { el.attributes[k] = String(v); },
      getAttribute(k) { return el.attributes[k] ?? null; },
      hasAttribute(k) { return k in el.attributes; },
      contains(other) {
        let cur = other;
        while (cur) {
          if (cur === el) return true;
          cur = cur.parentNode;
        }
        return false;
      },
      closest(sel) {
        let cur = el;
        while (cur && cur.tagName) {
          if (matchesSel(cur, sel)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      append(...nodes) {
        for (const n of nodes) {
          const node = typeof n === "string" ? { tagName: "#TEXT", textContent: n, children: [], parentNode: el } : n;
          children.push(node);
          node.parentNode = el;
        }
      },
      appendChild(n) { children.push(n); n.parentNode = el; return n; },
      prepend(...nodes) {
        for (const n of [...nodes].reverse()) {
          const node = typeof n === "string" ? { tagName: "#TEXT", textContent: n, children: [], parentNode: el } : n;
          children.unshift(node);
          node.parentNode = el;
        }
      },
      insertBefore(n, ref) {
        const idx = ref ? children.indexOf(ref) : -1;
        if (idx >= 0) children.splice(idx, 0, n); else children.push(n);
        n.parentNode = el;
        return n;
      },
      replaceChildren(...nodes) {
        children.splice(0, children.length);
        for (const n of nodes) {
          const node = typeof n === "string" ? { tagName: "#TEXT", textContent: n, children: [], parentNode: el } : n;
          children.push(node);
          node.parentNode = el;
        }
      },
      querySelectorAll(sel) { return findAll(el, node => node !== el && matchesSel(node, sel)); },
      querySelector(sel) { return el.querySelectorAll(sel)[0] ?? null; },
      focus() { fakeDoc.activeElement = el; },
      scrollIntoView() {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 30, right: 100, bottom: 30 }),
      click() { el.dispatch("click", { target: el }); },
      remove() {
        if (!el.parentNode) return;
        const idx = el.parentNode.children.indexOf(el);
        if (idx >= 0) el.parentNode.children.splice(idx, 1);
        el.parentNode = null;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
      dispatch(type, evt = {}) {
        for (const fn of [...(listeners.get(type) ?? [])]) fn(evt);
      },
    };
    return el;
  }

  function findAll(root, pred, out = []) {
    if (!root) return out;
    if (pred(root)) out.push(root);
    for (const c of root.children ?? []) findAll(c, pred, out);
    return out;
  }

  const fakeWin = makeEl("window");
  fakeWin.dispatchEvent = () => true;
  fakeWin.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  fakeWin.getComputedStyle = () => ({ getPropertyValue: () => "0" });
  fakeWin.setTimeout = (fn, ms) => setTimeout(fn, ms);
  fakeWin.clearTimeout = id => clearTimeout(id);
  const fakeHtml = makeEl("html");
  fakeHtml.style.setProperty = () => {};
  const fakeBody = makeEl("body");
  const fakeDoc = {
    documentElement: fakeHtml,
    body: fakeBody,
    activeElement: fakeBody,
    createElement: tag => makeEl(tag),
    querySelector: sel => findAll(fakeBody, node => matchesSel(node, sel))[0] ?? null,
    getElementById: id => findAll(fakeBody, node => node.id === id)[0] ?? null,
    addEventListener: () => {},
  };

  Object.defineProperty(globalThis, "window", { value: fakeWin, configurable: true, writable: true });
  Object.defineProperty(globalThis, "document", { value: fakeDoc, configurable: true, writable: true });
  Object.defineProperty(globalThis, "addEventListener", { value: fakeWin.addEventListener, configurable: true, writable: true });
  globalThis.requestAnimationFrame = cb => { queueMicrotask(() => cb(0)); return 1; };

  return Promise.resolve()
    .then(() => fn({ fakeWin, fakeBody, fakeDoc, findAll }))
    .finally(() => {
      if (origWinDesc) Object.defineProperty(globalThis, "window", origWinDesc); else delete globalThis.window;
      if (origDocDesc) Object.defineProperty(globalThis, "document", origDocDesc); else delete globalThis.document;
      if (origAddELDesc) Object.defineProperty(globalThis, "addEventListener", origAddELDesc); else delete globalThis.addEventListener;
      if (origRaf) globalThis.requestAnimationFrame = origRaf; else delete globalThis.requestAnimationFrame;
    });
}

function createBuildingHarness(fakeBody) {
  const st = M.GameState.fromCurrentState(world);
  const m = st.model;
  m.globals.hero = 0;
  m.globals.port = 0;
  m.globals.money = 50000;
  m.heroInfo().setCountryStanding(0, 95);
  m.setInventory(0, 1);

  const fl = M.heroFleet(m);
  const s0 = M.fleetShipSlot(fl, 0);
  s0.flags = M.ShipSlotFlag.ACTIVE;
  s0.durability = 80;
  s0.maxDurability = 100;
  s0.crew = 30;
  s0.guns = 10;

  const scr = {
    wideRenderer: () => {},
    wideOverlays: [],
    wideDialog: null,
    dirty: true,
    clear() {},
  };
  const textOut = new M.TextOut();
  const { message, messageText, printf, messageString, printfString, composeText, menuItems } = M.createMessageApi(msgText, textOut);

  const c = {
    state: st,
    names,
    scr,
    sys: {
      rng: { random: n => (n > 0 ? 0 : 0) },
      
      
      flush() {},
    },
    gfx: new Uint8Array(0x4000),
    textOut,
    win: { open() {}, close: async () => {} },
    menu: { wideAnchorCmd: 0, wideMenuTitle: "", waitPrompt: async () => {}, listMenu: async () => 0xff },
    numpad: null,
    listSel: null,
    cellSel: null,
    art: null,
    rt: { year: 22, month: 4, day: 10, time: 0x20 },
    noEvents: true,
    portAssets: { itemMes },
    message,
    messageString,
    printfString,
    composeText,
    messageText,
    printf,
    menuItems,
  };
  c.ui = new M.GameUI(fakeBody, c);
  // 剧本宿主：测试只需要剧本能跑完，不需要真的画出对话窗口
  c.storyHost = {
    openWindow() {}, async closeWindow() {}, clearWindowText() {}, selectWindow() {}, drawFace() {}, showText() {},
    async waitKey() {}, async selectMenu() { return 0xff; }, async confirmYesNo() { return false; },
    playMusic() {}, async showPicture() {}, refreshPanels() {},
    recalcFleetStrength() { return false; }, resumeFleet() { return false; },
    async runDuel() {}, async triggerEnding() {},
  };

  const scene = {
    c,
    P: {},
    port: 0,
    nations: names.countries.slice(),
    colonyChurch: () => false,
    panels() {},
    clearCache() {},
    drawMap() {},
    foodDaily() { return 5; },
    waterDaily() { return 5; },
    commandsObj() { return { T: { skills: menuItems(0x28) } }; },
    async enterSea() { m.globals.port = null; },
  };
  const b = new M.Buildings(scene);
  return { c, st, m, scene, b };
}

function assertModalPopulated(modal, label) {
  assert.ok(modal, `${label}: modal exists`);
  const body = modal.querySelector(".uw2-modal-body");
  assert.ok(body, `${label}: .uw2-modal-body exists`);
  assert.ok(body.children.length > 0 || body._innerHTML.length > 0 || body.textContent.length > 0, `${label}: body is not empty`);
}

async function smokeBuilding({ enterFn, label, fakeBody, findAll, skipTabs = [] }) {
  const p = enterFn();
  await new Promise(r => setTimeout(r, 5));

  const modal = findAll(fakeBody, el => el.classList?.contains("uw2-modal"))[0];
  assertModalPopulated(modal, label);

  // Switch through top toolbar tabs (if present) and verify body stays non-empty
  const tabBar = modal.querySelector(".uw2-building-tabs");
  if (tabBar) {
    const tabBtns = findAll(tabBar, el => el.tagName === "BUTTON");
    for (const btn of tabBtns) {
      if (skipTabs.includes(btn.textContent)) continue;
      btn.dispatch("click", {});
      assertModalPopulated(modal, `${label} tab[${btn.textContent}]`);
    }
  }

  // Close modal via header close button & verify Promise resolves cleanly
  const closeBtn = findAll(modal, el => el.tagName === "BUTTON" && el.textContent === "关闭")[0];
  assert.ok(closeBtn, `${label}: close button exists`);
  closeBtn.dispatch("click", {});
  await p;
}

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log("OK  ", name);
    passed++;
  } catch (e) {
    console.error("FAIL", name, "->", e?.stack || e);
    failed++;
  }
}

const CASES = [
  { k: 0, name: "交易所 (Market)" },
  { k: 1, name: "酒馆 (Tavern)", skipTabs: ["赌博"] },
  { k: 2, name: "造船厂 (Shipyard)" },
  { k: 3, name: "码头 (Wharf)" },
  { k: 4, name: "旅馆 (Inn)" },
  { k: 5, name: "王宫 (Palace)", setup: ({ m }) => { m.heroInfo().rank = 1; } },
  { k: 6, name: "事务所 (Office)" },
  { k: 7, name: "住宅 (House)", setup: ({ m }) => { m.noble(0).port = 0; m.noble(0).kind = 0; } },
  { k: 8, name: "银行 (Bank)" },
  { k: 9, name: "道具店 (ItemShop)" },
  { k: 10, name: "教会 (Church)" },
  { k: 11, name: "占卜师 (Fortune)" },
];

for (const tc of CASES) {
  await test(`Building k=${tc.k} ${tc.name} opens, switches tabs, and closes cleanly`, async () => {
    await withFakeDom(async ({ fakeBody, findAll }) => {
      const h = createBuildingHarness(fakeBody);
      tc.setup?.(h);
      await smokeBuilding({
        enterFn: () => h.b.enter(tc.k),
        label: tc.name,
        fakeBody,
        findAll,
        skipTabs: tc.skipTabs ?? [],
      });
    });
  });
}
await test("Item shop greeting and inventory agree at both night market boundaries", () => withFakeDom(async ({ fakeBody, findAll }) => {
  for (const [time, night] of [[5, false], [6, true], [8, true], [9, false], [12, false]]) {
    const h = createBuildingHarness(fakeBody);
    h.c.rt.time = time;
    const port = h.m.portEconomy(0);
    for (let i = 0; i < 4; i++) port.setShopItems(i, i + 1);
    assert.equal(new M.ItemShop(h.b).shopItems().length, night ? 4 : 3);
    const calls = [], message = h.c.message, messageString = h.c.messageString;
    h.c.message = (id, ...args) => { calls.push(id); return message(id, ...args); };
    h.c.messageString = (id, ...args) => { calls.push(id); return messageString(id, ...args); };
    const closed = h.b.enter(9);
    await new Promise(r => setImmediate(r));
    assert.equal(calls[0], night ? 0x2fc : 0xeb);
    findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "关闭")[0].click();
    await closed;
  }
}));


async function loadTestSnapshot(h, snapshot) {
  const bundle = M.createEmptyBundle();
  bundle.slots[0] = M.createNamedSaveSlot(0, snapshot);
  h.c.campaign = snapshot.campaign;
  h.c.saveStore = new M.SaveStore(JSON.parse(JSON.stringify(bundle)));
  assert.equal(await new M.Title(h.c).loadSlot(0), true);
}

await testPortEconomy({ M, test, withFakeDom, createBuildingHarness, loadTestSnapshot });

for (const [name, room, existingDebt, expected] of [
  ["ordinary credit limit", 12500, 245, 10755],
  ["exact headroom", 11000, 0, 11000],
  ["near wallet cap", 37, 245, 37],
  ["single coin of headroom", 1, 245, 1],
  ["no headroom", 0, 0, 0],
]) {
  await test(`Bank loan credits exactly the new debt: ${name}`, () => withFakeDom(async ({ fakeBody, findAll }) => {
    const h = createBuildingHarness(fakeBody);
    const cap = M.GameConst.MAX_CASH;
    h.b.money = cap - room;
    h.m.heroInfo().rank = 1;
    const bank = new M.Bank(h.b);
    bank.store(-existingDebt, "loan");
    const start = bank.money, startBalance = bank.bal;
    const button = text => findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === text)[0];
    const visit = h.b.enter(8);
    await new Promise(r => setImmediate(r));
    button("贷款").click();
    const amount = findAll(fakeBody, el => el.tagName === "INPUT" && el.type === "number")[0];
    button("全部")?.click();
    button("确认贷款")?.click();
    assert.deepEqual([bank.money - start, startBalance - bank.bal], [expected, expected]);
    assert.equal(Number(amount?.max ?? 0), expected, "input only offers money that can actually be received");
    const snapshot = h.st.captureNamedState();
    await loadTestSnapshot(h, snapshot);
    assert.deepEqual([bank.money, bank.bal], [start + expected, startBalance - expected], "cash and debt round-trip together");
    button("关闭").click();
    await visit;
  }));
}

await test("Bank does not charge a stale loan draft after available wallet space changes", () => withFakeDom(async ({ fakeBody, findAll }) => {
  const h = createBuildingHarness(fakeBody), bank = new M.Bank(h.b);
  const button = text => findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === text)[0];
  bank.store(0);
  h.m.heroInfo().rank = 1;
  h.b.money = M.GameConst.MAX_CASH - 250;
  const visit = h.b.enter(8);
  await new Promise(r => setImmediate(r));
  button("贷款").click();
  button("全部").click();
  h.b.money = M.GameConst.MAX_CASH - 10;
  button("确认贷款").click();
  assert.deepEqual([bank.money, bank.bal], [M.GameConst.MAX_CASH - 10, 0], "reject stale amount before changing balance");
  button("全部").click();
  button("确认贷款").click();
  assert.deepEqual([bank.money, bank.bal], [M.GameConst.MAX_CASH, -10]);
  button("关闭").click();
  await visit;
}));

await test("Gamble workbench opens, switches 二十一点 / 扑克骰子 tabs, and closes cleanly", async () => {
  await withFakeDom(async ({ fakeBody, findAll }) => {
    const h = createBuildingHarness();
    const gamble = new M.Gamble(h.b);
    await smokeBuilding({
      enterFn: () => gamble.run(),
      label: "赌博 (Gamble)",
      fakeBody,
      findAll,
    });
  });
});

await test("Inn 就寝 tab offers single-screen presets, slider, steppers, and direct sleep confirmation", async () => {
  await withFakeDom(async ({ fakeBody, findAll }) => {
    const h = createBuildingHarness(fakeBody);
    h.c.palette = { fadeBlack: async () => {} };
    const pInn = h.b.enter(4);
    await new Promise(r => setTimeout(r, 10));

    const sleepTab = findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "就寝")[0];
    assert.ok(sleepTab, "Inn renders 就寝 tab");
    sleepTab.dispatch("click", {});
    await new Promise(r => setTimeout(r, 10));

    assert.equal(findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent.includes("自选时间")).length, 0, "removes 2-step 自选时间 flow");
    const presets = findAll(fakeBody, el => el.classList?.contains("uw2-inn-preset-btn"));
    assert.equal(presets.length, 6, "renders 6 quick-pick hour presets");
    const slider = findAll(fakeBody, el => el.tagName === "INPUT" && el.type === "range")[0];
    assert.ok(slider, "renders 0..23 hour slider");
    assert.equal(slider.value, "8");

    const clockEl = findAll(fakeBody, el => el.classList?.contains("uw2-inn-sleep-clock"))[0];
    assert.equal(clockEl?.textContent, "次日 08:00");
    const confirmBtn = findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "就寝" && el.classList?.contains("uw2-btn-primary"))[0];
    assert.ok(confirmBtn, "renders primary 就寝 confirm button");

    // Click 02:00 夜市 preset -> updates slider & clock text
    presets.find(b => b.dataset.hour === "2")?.dispatch("click", {});
    assert.equal(slider.value, "2");
    assert.equal(clockEl.textContent, "次日 02:00");

    // Step +1 to 03:00 and confirm sleep
    const plusBtn = findAll(fakeBody, el => el.tagName === "BUTTON" && el.classList?.contains("uw2-btn-step") && el.textContent === "+")[0];
    assert.ok(plusBtn, "renders + stepper");
    plusBtn.dispatch("click", {});
    assert.equal(slider.value, "3");
    assert.equal(clockEl.textContent, "次日 03:00");

    confirmBtn.dispatch("click", {});
    await pInn;
    assert.equal(h.c.innWakeSlot, 9, "innSleep(3) sets innWakeSlot=9");
    assert.equal(Boolean(h.m.globals.dailyFlags & 0x80), true, "innSleep sets dailyFlags 0x80");
  });
});

await test("Foreign palace enables 免税证 (disables 私掠许可证), grants permit without cash overflow, and Market reflects tax-free status & price", async () => {
  await withFakeDom(async ({ fakeBody, findAll }) => {
    const h = createBuildingHarness(fakeBody);
    // Hero is Portugal (0), rank 2; Port 1 is Seville (Spain, region & 7 === 1)
    h.m.heroPerson().face = 0x60;
    h.m.heroInfo().rank = 2;
    h.m.heroInfo().setCountryStanding(1, 100);
    h.m.globals.port = 1;
    h.m.port(1).region = 0x51;
    h.b.money = 400_000_000; // > 327,680,000 to verify no gold-ingot overflow

    // 1) Market BEFORE permit: 20% tax active
    const pMkt1 = h.b.enter(0);
    await new Promise(r => setTimeout(r, 10));
    const pills1 = findAll(fakeBody, el => el.classList?.contains("uw2-pill")).map(el => el.textContent);
    assert.ok(pills1.includes("购入税 20%"), `expected 购入税 20% pill before permit, got: ${pills1.join(", ")}`);
    const mktObj = new M.Market(h.b);
    const priceBefore = mktObj.price(0);
    assert.equal(mktObj.license(), 0, "no license before purchase");
    findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "关闭")[0].dispatch("click", {});
    await pMkt1;

    // 2) Foreign Palace (Spain): 私掠许可证 disabled, 免税证 enabled & purchasable for (11 - 2) * 10000 = 90000
    const pPal = h.b.enter(5);
    await new Promise(r => setTimeout(r, 10));
    const permTab = findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "许可与归化")[0];
    assert.ok(permTab, "Palace renders 许可与归化 tab");
    permTab.dispatch("click", {});
    await new Promise(r => setTimeout(r, 10));

    const lomBtn = findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "私掠许可证")[0];
    const tfBtn = findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "免税证")[0];
    assert.equal(Boolean(lomBtn?.disabled), true, "foreign palace disables 私掠许可证");
    assert.equal(Boolean(tfBtn?.disabled), false, "foreign palace enables 免税证");

    tfBtn.dispatch("click", {});
    await new Promise(r => setTimeout(r, 10));
    const yesBtn = findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "是")[0];
    assert.ok(yesBtn, "confirm button appears for foreign tax-exemption permit");
    yesBtn.dispatch("click", {});
    await new Promise(r => setTimeout(r, 10));

    assert.equal(h.b.money, 400_000_000 - 90_000, "deducts (11 - rank) * 10000 for foreign permit");
    let hasSpainPermit = false;
    for (let i = 0; i < M.GameConst.INV_SLOTS; i++) {
      if (h.m.inventory(i) === 0x24) hasSpainPermit = true;
    }
    assert.equal(hasSpainPermit, true, "writes Spain tax-exemption permit (0x24) to inventory");

    findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "关闭")[0].dispatch("click", {});
    await pPal;

    // 3) Market AFTER permit: 已免税 pill & buy price drops (no 20% tax)
    const pMkt2 = h.b.enter(0);
    await new Promise(r => setTimeout(r, 10));
    const pills2 = findAll(fakeBody, el => el.classList?.contains("uw2-pill")).map(el => el.textContent);
    assert.ok(pills2.includes("已免税"), `expected 已免税 pill after permit, got: ${pills2.join(", ")}`);
    assert.equal(mktObj.license(), 1, "license active after purchase");
    const priceAfter = mktObj.price(0);
    assert.ok(priceAfter < priceBefore, `expected tax-free price (${priceAfter}) < taxed price (${priceBefore})`);
    findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "关闭")[0].dispatch("click", {});
    await pMkt2;
  });
});

// Royal treasure commission: check the real office workbench, not just the picker.
async function exerciseTreasureOffice({ fakeBody, findAll }, opts) {
  const { b, c, m, st } = createBuildingHarness(fakeBody);
  const g = m.globals, targetItem = 0x50, map = targetItem - 10;
  g.commonChap = 11; g.commonSec = 2; g.port = 0;
  m.heroPerson().fleet = 0;
  const common = m.runtime.story.common, wk = M.getWorkState(m);
  M.writeStoryValue(common, "contractKind", 0x0b); M.writeStoryValue(common, "contractOriginPort", 0);
  M.writeStoryValue(common, "contractDestination", opts.assigned ?? 0xff);
  M.writeStoryValue(common, "contractSubject", targetItem); M.writeStoryValue(common, "contractDifficulty", 1);
  for (let id = 79; id <= 119; id++) {
    const p = m.person(id);
    p.face |= 0x20; p.fleet = 0; p.stayPort = null;
  }
  for (const [id, port] of opts.people) { m.person(id).fleet = 0xff; m.person(id).stayPort = port; }
  if (opts.gone !== undefined) m.person(opts.gone).fleet = 0xff;
  for (let k = 0; k < M.GameConst.INV_SLOTS; k++) m.setInventory(k, opts.full ? 1 : null);
  if (opts.owned) m.setInventory(1, opts.owned === "map" ? map : targetItem);
  const start = b.money = opts.gold ?? 1000;
  let calls = 0;
  c.sys.rng.random = n => {
    assert.ok(++calls < 12, "hint selection must always terminate");
    return n === 2 && opts.far ? 1 : 0;
  };
  const button = text => findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === text)[0];
  const visit = b.enter(6);
  await new Promise(r => setTimeout(r, 0));
  const buy = button("购买藏宝图（1,000 金）");
  if (opts.owned) {
    assert.equal(buy, undefined, "already owns map/treasure: no duplicate offer");
    assert.equal(wk.targetPerson, 0xff, "no need to assign any informant");
    assert.equal(b.money, start);
  } else if (opts.person !== undefined) {
    assert.equal(wk.targetPerson, opts.person);
    assert.equal(buy, undefined, "never sell a shortcut while an informant is available");
  } else {
    assert.ok(buy);
    assert.equal(wk.targetPerson, 0xff);
    // Suppress just the presentation and answer the clerk. The actual quest offer,
    // its price/inventory checks and the item+discovery award are not mocked.
    b.talkPerson = b.talkClear = () => {};
    b.closeTalk = b.wait = async () => {};
    c.message = () => {};
    c.menu.yesNo = async () => opts.agree !== false;
    buy.click();
    await new Promise(r => setTimeout(r, 0));
    assert.equal(b.money, start - (opts.award ? 1000 : 0));
    assert.equal(Array.from({ length: M.GameConst.INV_SLOTS }, (_, i) => m.inventory(i)).includes(map), !!opts.award);
    assert.equal(g.commonChap, 11, "buying the map does not skip finding the treasure");
    assert.equal(Boolean(button("购买藏宝图（1,000 金）")), !opts.award);
  }
  button("关闭").click();
  await visit;
}

for (const [label, opts] of [
  ["preferred far", { people: [[79, 2], [80, 60]], far: true, person: 80 }],
  ["preferred near", { people: [[79, 2], [80, 60]], person: 79 }],
  ["all far hired", { people: [[79, 2]], far: true, person: 79 }],
  ["all near hired", { people: [[80, 60]], person: 80 }],
  ["saved informant later hired", { people: [[79, 2]], assigned: 80, person: 79 }],
  ["saved informant moved port: honor assignment", { people: [[79, 2], [80, 60]], assigned: 80, person: 80 }],
  ["saved informant disappeared", { people: [[79, 2]], assigned: 80, gone: 80, person: 79 }],
  ["no available sailor: can buy map", { people: [], award: true }],
  ["no available sailor: may decline", { people: [], agree: false }],
  ["no available sailor: 999 gold is not enough", { people: [], gold: 999 }],
  ["no available sailor: full inventory", { people: [], full: true }],
  ["map already owned", { people: [], owned: "map" }],
  ["treasure already owned", { people: [], owned: "treasure" }],
]) {
  await test(`Office treasure: ${label}`, () => withFakeDom(dom => exerciseTreasureOffice(dom, opts)));
}

// Restore the serialized rank/ending flags (no new save metadata). Click the actual
// audience button, not its identically named tab. The common script can match a
// wildcard handler even though this visit contains no dialogue.
for (const [campaign, foreign, ready, commonChap] of [
  ["uw2", true, true, 0], ["uw2", true, false, 0], ["uw2", true, true, 0xff],
  ["gaiden", true, true, 0], ["gaiden", false, true, 0], ["uw2", false, true, 0],
]) {
  const label = `${campaign} ${foreign ? "foreign" : "home"} Duke, ending=${ready}, chapter=${commonChap}`;
  await test(`Loaded save: ${label} audience`, () => withFakeDom(async ({ fakeBody, findAll }) => {
    const h = createBuildingHarness(fakeBody);
    if (campaign === "gaiden") {
      const miranda = readWorldSeed("gaiden/data/world_miranda.json");
      h.st.restoreCurrentState(miranda);
    }
    h.st.setCampaign(campaign);
    const g = h.m.globals;
    const home = h.m.heroPerson().face & 7;
    const nation = foreign ? (home === 1 ? 0 : 1) : home;
    g.port = h.m.country(nation).capitalPort;
    assert.equal(h.m.port(g.port).region & 7, nation);
    h.m.heroInfo().setCountryStanding(nation, 100);
    h.m.heroInfo().rank = 9;
    g.heroChap = M.GameConst.EMPTY_SLOT;
    g.commonChap = commonChap; g.commonSec = 0;
    g.options = M.OptionFlag.SCENARIO | (ready ? M.OptionFlag.ENDING_READY : 0);
    const snapshot = h.st.captureNamedState();
    h.m.heroInfo().rank = 0;
    await loadTestSnapshot(h, snapshot);
    assert.equal(h.m.heroInfo().rank, 9);
    const savedFlags = g.options;
    const file = p => readAssetJson(path.join(ASSETS, p));
    h.c.noEvents = false;
    h.c.storyData = {
      [campaign === "gaiden" ? "gaidenStory" : "story"]: { 0: file(`${campaign === "gaiden" ? "gaiden/" : ""}scenario/story0.json`) } };
    const endingReached = new Error("entered mainEnding");
    h.c.palette = { fadeBlack: async () => { throw endingReached; } };
    const outcome = h.b.enter(5).then(() => "closed", err => err);
    const tick = () => new Promise(r => setImmediate(r));
    await tick();
    const modal = () => findAll(fakeBody, el => el.classList?.contains("uw2-modal"))[0];
    const original = modal();
    const audience = findAll(original, el => el.textContent === "晋见国王" && el.classList?.contains("uw2-btn-primary"))[0];
    assert.ok(audience, "audience action is available");
    audience.click();
    await tick();
    if (campaign === "uw2" && !foreign && ready) {
      assert.equal(await Promise.race([outcome, tick().then(() => "still open")]), endingReached, "home UW2 ending remains reachable");
      return;
    }
    assert.equal(await Promise.race([outcome, tick().then(() => "still open")]), "still open", "ordinary visit must not leave the game");
    const current = modal();
    assert.ok(current?.isConnected, "royal workbench is still open");
    if (commonChap === 0xff) assert.equal(current, original, "no eligible script: do not flash/remount the workbench");
    assert.ok(findAll(current, el => el.classList?.contains("uw2-tab-btn") && el.classList.contains("active") && el.textContent === "势力状况").length,
      "completed audience shows the king's realm report");
    assert.equal(g.options, savedFlags, "foreign visits do not consume a pending ending");
    findAll(current, el => el.tagName === "BUTTON" && el.textContent === "关闭")[0].click();
    assert.equal(await outcome, "closed");
  }));
}

function setupEndingHandoff(h) {
  const saves = [];
  h.c.win.stack = [];
  h.c.palette = { fadeBlack: async () => {} };
  h.c.ui.stage.clearStage = () => {};
  h.c.ui.stage.hideAllHuds = () => {};
  h.c.ui.primitives.showStoryCard = async () => true;
  h.scene.commands = { save: async kind => saves.push(kind) };
  return saves;
}

await test("A naturalized Duke gets the ending for the new country through the palace audience", () => withFakeDom(async ({ fakeBody, findAll }) => {
  const h = createBuildingHarness(fakeBody);
  const g = h.m.globals;
  const nation = 1;
  h.scene.port = g.port = h.m.country(nation).capitalPort;
  g.options = M.OptionFlag.SCENARIO | M.OptionFlag.ENDING_READY;
  g.heroChap = M.GameConst.EMPTY_SLOT;
  g.commonChap = 0;
  h.m.heroInfo().rank = 9;
  const saves = setupEndingHandoff(h);
  const pending = h.b.enter(5).catch(error => error);
  const tick = () => new Promise(resolve => setImmediate(resolve));
  await tick();
  const click = (label, cls) => {
    const modal = findAll(fakeBody, el => el.classList?.contains("uw2-modal"))[0];
    const button = findAll(modal, el => el.tagName === "BUTTON" && el.textContent === label
      && (!cls || el.classList.contains(cls)))[0];
    assert.ok(button && !button.disabled, label);
    button.click();
  };
  click("许可与归化");
  click("申请国籍");
  click("是");
  assert.equal(h.m.heroPerson().face & 7, nation);
  click("晋见国王", "uw2-tab-btn");
  click("晋见国王", "uw2-btn-primary");
  const ending = await Promise.race([pending, tick().then(() => "still open")]);
  assert.ok(ending instanceof M.MainExit, String(ending));
  assert.deepEqual(saves, [3]);
  assert.equal(g.options & M.OptionFlag.ENDING_READY, 0);
  assert.deepEqual(ending.params, ending.uw2Ending);
  assert.deepEqual(M.decodeUw2EndingParams(ending.params), {
    hero: 0, isRank9: true, nation, givenName: "约翰", familyName: "法雷尔", valid: true,
  });
}));

await test("UW2 scenario-ending handoff preserves full UTF-8 names with internal spaces", () => withFakeDom(async ({ fakeBody }) => {
  for (const [givenName, familyName] of [
    ["林小雪", "欧阳明"],
    ["Anne Marie", "de la Vega"],
    ["Captain Anne Marie", "歐陽明"],
  ]) {
    const h = createBuildingHarness(fakeBody);
    const saves = setupEndingHandoff(h);
    h.m.heroPerson().givenName = givenName;
    h.m.heroPerson().familyName = familyName;
    await assert.rejects(M.mainEnding(h.scene, 0), error => {
      assert.ok(error instanceof M.MainExit);
      assert.deepEqual(M.decodeUw2EndingParams(error.params), {
        hero: 0, isRank9: false, nation: 0, givenName, familyName, valid: true,
      });
      return true;
    });
    assert.deepEqual(saves, [2]);
  }
}));

await test("Audience gives a blocking story the screen once and respects its abort", () => withFakeDom(async ({ fakeBody, findAll }) => {
  const h = createBuildingHarness(fakeBody);
  const tick = () => new Promise(r => setImmediate(r));
  const modals = () => findAll(fakeBody, el => el.classList?.contains("uw2-modal"));
  h.m.heroInfo().rank = 9;
  h.m.globals.options |= M.OptionFlag.ENDING_READY;
  h.c.noEvents = false;
  let finishStory;
  const story = new Promise(r => { finishStory = r; });
  const calls = [];
  h.c.events = {
    async check(env, port, building) { calls.push([env.scope, port, building]); return 1; },
    async run() { assert.equal(modals().length, 0, "palace cannot intercept script input"); return story; },
  };
  const visit = h.b.enter(5);
  await tick();
  const audience = findAll(modals()[0], el => el.classList?.contains("uw2-btn-primary") && el.textContent === "晋见国王")[0];
  audience.click(); audience.click();
  await tick();
  assert.equal(modals().length, 0);
  finishStory(0);
  await tick();
  assert.deepEqual(calls, [["hero", 0, 0x15]], "an aborted hero script must not run the common script or ending");
  const active = findAll(modals()[0], el => el.classList?.contains("uw2-tab-btn") && el.classList.contains("active"))[0];
  assert.equal(active?.textContent, "晋见国王");
  findAll(modals()[0], el => el.tagName === "BUTTON" && el.textContent === "关闭")[0].click();
  await visit;
}));

await test("Gaiden Pisa learns negotiation (Knowledge>=80) and Venice learns accounting (Knowledge>=90) in house workbench", () => withFakeDom(async ({ fakeBody, findAll }) => {
  const tick = () => new Promise(r => setImmediate(r));
  const checkSkillHouse = async (campaign, port, tabText, skillBit, passKnow, failKnow) => {
    const h = createBuildingHarness(fakeBody);
    if (campaign === "gaiden") h.c.state.setCampaign("gaiden");
    h.m.globals.port = port;
    h.m.globals.money = 500000;
    h.m.heroPerson().skills = 0;
    h.m.heroPerson().setStats(2, failKnow);
    const visit = h.b.enter(7);
    await tick();
    const tabs = findAll(fakeBody, el => el.classList?.contains("uw2-tab-btn"));
    const targetTab = tabs.find(el => el.textContent === tabText);
    if (campaign !== "gaiden") {
      assert.equal(targetTab, undefined, `UW2 port ${port} must not offer ${tabText}`);
      findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "关闭")[0].click();
      await visit;
      return;
    }
    assert.ok(targetTab, `Gaiden port ${port} must offer ${tabText}`);
    targetTab.click();
    await tick();
    const learnBtn = () => findAll(fakeBody, el => el.classList?.contains("uw2-btn-primary") && el.textContent.startsWith("学习"))[0];
    learnBtn().click();
    await tick();
    assert.equal(h.m.heroPerson().skills & skillBit, 0, `Knowledge=${failKnow} must not grant skill`);
    h.m.heroPerson().setStats(2, passKnow);
    targetTab.click();
    await tick();
    learnBtn().click();
    await tick();
    assert.equal(h.m.heroPerson().skills & skillBit, skillBit, `Knowledge=${passKnow} must grant skill`);
    findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "关闭")[0].click();
    await visit;
  };
  await checkSkillHouse("uw2", 9, "学交涉", M.SkillFlag.NEGOTIATE, 80, 79);
  await checkSkillHouse("gaiden", 9, "学交涉", M.SkillFlag.NEGOTIATE, 80, 79);
  await checkSkillHouse("gaiden", 13, "学会计", M.SkillFlag.ACCOUNTING, 90, 89);
}));

console.log(`[building_workbenches_tests] passed=${passed} failed=${failed}`);
if (failed > 0) process.exit(1);
