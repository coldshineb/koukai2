// tools/emu/ui_modal_tests.mjs — DOM 弹窗与交互生命周期回归测试
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { testBrowserInteractions } from "./browser_input_regressions.mjs";
import { testFleetStaging } from "./fleet_staging_regressions.mjs";
import { testShipyardTrades } from "./shipyard_trade_tests.mjs";
import { testSeaExploration } from "./sea_exploration_regressions.mjs";

const ROOT = process.cwd();
const ENTRY = path.join(ROOT, "tools/work/ui_modal_test_entry.ts");
const TMP = path.join(ROOT, "tools/work/ui_modal_test_bundle.mjs");

fs.mkdirSync(path.dirname(ENTRY), { recursive: true });
fs.writeFileSync(
  ENTRY,
  `
export { bindNumericDraftPair, createDomModal, lockWidePromptInput, runDomFloatingYesNo, runDomList, runDomMenu, runDomNumInput, syncDomDialog } from "../../web/src/ui/modal_base.ts";
export { SaveModal } from "../../web/src/ui/save_modal.ts";
export { ScenarioHost } from "../../web/src/ui/scenario_host.ts";
export { Sys } from "../../web/src/platform/sys.ts";
export { discardInventorySlot } from "../../web/src/domain/inventory.ts";
export { renderPersonDetailsCard, renderPersonListItem, renderPersonStatGrid } from "../../web/src/ui/info_cards.ts";
export { Shell } from "../../web/src/ui/shell.ts";
export { mountDomWorldChart } from "../../web/src/ui/map_modal.ts";
export { runDomTreasureChartModal } from "../../web/src/ui/sea_modal.ts";
export { calcLandWaterMatchFood } from "../../web/src/ui/sea_modal.ts";
export { Land } from "../../web/src/scenes/land.ts";
export { GameRuntime } from "../../web/src/platform/runtime.ts";
export { syncDomWorldHud } from "../../web/src/ui/world_hud.ts";
export { bindInput } from "../../web/src/app/input.ts";
export { runDomShipyardWorkbench } from "../../web/src/ui/buildings/shipyard.ts";
export { runDomWharfWorkbench } from "../../web/src/ui/buildings/wharf.ts";
export { runDomItemShopWorkbench } from "../../web/src/ui/buildings/itemshop.ts";
export { ItemShop } from "../../web/src/scenes/itemshop.ts";
export { setDomTitleWarmupStatus, runDomTitleMenu, fadeOutDomTitleScreen } from "../../web/src/ui/title_screen.ts";
export { Buildings } from "../../web/src/scenes/buildings.ts";
export { Commands } from "../../web/src/scenes/commands.ts";
export { Monthly } from "../../web/src/game/monthly.ts";
export { GameState } from "../../web/src/model/state.ts";
export { TextCodec, encodeState } from "../../web/src/data/state_data.ts";
export { encodeUtf8FieldBytes } from "../../web/src/text/utf8_cstr.ts";
export { createSaveSlotV2, v2ToStateBytes } from "../../web/src/save/format.ts";
export { TabKeepAlive, saveEmergencyAutoSnapshot } from "../../web/src/app/keep_alive.ts";
export { createDefaultPrefs } from "../../web/src/platform/prefs.ts";
export { setFoodRationPct, setWaterRationPct } from "../../web/src/model/world_helpers.ts";
export { GameClock } from "../../web/src/game/clock.ts";
export { GameUI } from "../../web/src/ui/presenter.ts";
export { PortScene } from "../../web/src/scenes/port.ts";
export { SeaScene } from "../../web/src/scenes/sea.ts";
export { ListSelect, MenuSystem } from "../../web/src/ui/controls.ts";
export { runDomDelegatePortPicker } from "../../web/src/ui/delegate_port_modal.ts";
export { runDomPersonPicker } from "../../web/src/ui/person_picker_modal.ts";
export { INFO_HUB_TAB, runDomInfoHub } from "../../web/src/ui/info_modal.ts";
export { FLEET_HUB_TAB, runDomFleetHub } from "../../web/src/ui/fleet_modal.ts";
export { runDomOrderHub } from "../../web/src/ui/order_modal.ts";
export { battleHexCenter } from "../../web/src/renderer/battle_view.ts";
export { computeBattleMinimapCenter, computeBattleViewport, hitTestBattleShip, resolveBattleFocusPos, runDomBattleCaptureModal, runDomBattleTurnPanel } from "../../web/src/ui/battle_hud.ts";
export { UI_STR } from "../../web/src/ui/strings.ts";
export { syncDomDuelHud, runDomDuelMove, hideDomDuelHud, renderWideDuel } from "../../web/src/ui/duel_hud.ts";
export { openTutorialModal } from "../../web/src/ui/tutorial_modal.ts";
export { toSimp, composeCstrText } from "../../web/src/text/text_util.ts";
export { computeAutoUiScale, resolveUiScaleFactor, applyUiScale, UI_SCALE_OPTIONS } from "../../web/src/platform/ui_scale.ts";
export { runDomSettingsModal } from "../../web/src/ui/settings_modal.ts";
export { runDomSettings } from "../../web/src/ui/settings_controller.ts";
export { findEditableTarget, showEditContextMenu, closeEditContextMenu, initEditContextMenu } from "../../web/src/ui/edit_context_menu.ts";
export { pickCrewSpeaker, setHeroMoney, setPartySalaryUnit, setPortBuildDays, writeCstrAtAddr, fleetShipSlot, heroFleet, heroOrDockSlot } from "../../web/src/model/world_helpers.ts";
export { GameConst, ShipSlotFlag, SkillFlag, WorkDS } from "../../web/src/model/flags.ts";
export { playUw2Ending, playGaidenEnding } from "../../web/src/ui/ending_player.ts";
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

const gameAsset = rel => JSON.parse(fs.readFileSync(path.join(ROOT, "web/assets", rel), "utf8"));
const gameCodec = new M.TextCodec(gameAsset("font/charmap.json"));
const gameNames = gameAsset("data/names.json");
const playerText = text => M.encodeUtf8FieldBytes(text, 12);

function withFakeDom(fn) {
  const origWinDesc = Object.getOwnPropertyDescriptor(globalThis, "window");
  const origDocDesc = Object.getOwnPropertyDescriptor(globalThis, "document");
  const origAddELDesc = Object.getOwnPropertyDescriptor(globalThis, "addEventListener");

  function makeEl(tag) {
    const listeners = new Map();
    const children = [];
    const classes = new Set();
    let clsStr = "";
    const matchesSimple = (node, part) => {
      const p = part.trim();
      if (!p) return false;
      if (p.startsWith(".")) return Boolean(node.classList?.contains(p.slice(1)));
      if (p.startsWith("[") && p.endsWith("]")) return p.slice(1, -1) in (node.attributes ?? {});
      return node.tagName === p.toUpperCase();
    };
    const matchesSel = (node, sel) => sel.split(",").some(s => matchesSimple(node, s));

    const el = {
      tagName: tag.toUpperCase(),
      id: "",
      title: "",
      textContent: "",
      _innerHTML: "",
      scrollTop: 0,
      disabled: false,
      hidden: false,
      style: {},
      dataset: {},
      attributes: {},
      children,
      parentNode: null,
      get parentElement() { return el.parentNode; },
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
      scrollIntoView(arg) { el._scrolledTo = arg; fakeDoc._scrollLog.push({ el, arg }); },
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
  const fakeHtml = makeEl("html");
  fakeHtml.style.setProperty = () => {};
  const fakeBody = makeEl("body");
  const fakeDoc = {
    documentElement: fakeHtml,
    body: fakeBody,
    activeElement: fakeBody,
    _scrollLog: [],
    createElement: tag => makeEl(tag),
    querySelector: () => null,
    createTextNode: text => Object.assign(makeEl("#text"), { textContent: text }),
    getElementById: id => findAll(fakeBody, node => node.id === id)[0] ?? null,
    addEventListener: () => {},
  };

  Object.defineProperty(globalThis, "window", { value: fakeWin, configurable: true, writable: true });
  Object.defineProperty(globalThis, "document", { value: fakeDoc, configurable: true, writable: true });
  Object.defineProperty(globalThis, "addEventListener", { value: fakeWin.addEventListener, configurable: true, writable: true });
  return Promise.resolve()
    .then(() => fn({ fakeWin, fakeBody, fakeDoc, findAll }))
    .finally(() => {
      if (origWinDesc) Object.defineProperty(globalThis, "window", origWinDesc); else delete globalThis.window;
      if (origDocDesc) Object.defineProperty(globalThis, "document", origDocDesc); else delete globalThis.document;
      if (origAddELDesc) Object.defineProperty(globalThis, "addEventListener", origAddELDesc); else delete globalThis.addEventListener;
    });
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

await testBrowserInteractions(M, test, withFakeDom);

await test("createDomModal close button honors onBack when onCancel is omitted instead of orphaning modal", async () => {
  await withFakeDom(({ fakeBody }) => {
    let backCalls = 0;
    const h = M.createDomModal({
      title: "登陆",
      size: "wide",
      onBack: () => { backCalls++; return true; },
    });
    const closeBtn = h.headerRight.children[0];
    assert.equal(closeBtn.textContent, "关闭");
    closeBtn.dispatch("click", {});
    assert.equal(backCalls, 1, "close button triggers onBack instead of silent teardown");
    assert.equal(h.backdrop.parentNode, fakeBody, "modal stays mounted until onBack resolves workflow");
    h.close();
    assert.equal(h.backdrop.parentNode, null, "explicit close unmounts modal cleanly");
  });
});

await test("SaveModal deletes/exports autoSave in manage mode and saves in-game directly", async () => {
  await withFakeDom(async ({ fakeBody, findAll }) => {
    const mkSlot = (idx, heroName = "约翰 法雷尔") => ({
      slotIndex: idx,
      summary: {
        heroId: 0,
        heroName,
        dateStr: "1534-01-10",
        year: 1534,
        month: 1,
        day: 10,
        time: 12,
        portId: 0,
        portName: "里斯本",
        money: 2148459,
        flag: 0,
        savedAt: "2026-12-05T18:35:00.000Z",
      },
      state: { globals: { hero: 0 } },
    });

    let autoSlot = mkSlot("auto");
    const slots = [mkSlot(0)];
    let canSave = false;
    let canLoad = true;
    const deleted = [];
    const savedCalls = [];
    const loadedCalls = [];
    const exported = [];
    const toasts = [];

    const modal = new M.SaveModal({
      getSlots: async () => [...slots],
      getAutoSave: async () => autoSlot,
      deleteSlot: async key => {
        deleted.push(key);
        if (key === "auto") autoSlot = null;
        else slots[key] = null;
      },
      restoreAutoSave: async slot => {
        autoSlot = slot;
      },
      exportJson: async key => {
        exported.push(key);
        return JSON.stringify({ slotIndex: key });
      },
      inspectImportBuffer: async () => ({ kind: "json-bundle", heroId: 0, entries: [] }),
      importSlots: async items => {
        for (const it of items) slots[it.targetIndex] = { ...it.slot, slotIndex: it.targetIndex };
        return items.length;
      },
      importBuffer: async () => ({ kind: "json-bundle", importedSlots: 0 }),
      canSaveCurrent: () => canSave,
      saveCurrentToSlot: async idx => {
        savedCalls.push(idx);
        slots[idx] = mkSlot(idx, `新档${idx + 1}`);
      },
      canLoadCurrent: () => canLoad,
      loadFromSlot: async key => {
        loadedCalls.push(key);
        return true;
      },
      exportSaveFile: async () => "saved",
      onToast: m => toasts.push(m),
    });

    // 1. Title screen manage mode: autoSave delete asks confirmation, supports cancel & undo
    const p1 = modal.open("manage");
    await new Promise(r => setTimeout(r, 10));
    const autoRow = findAll(fakeBody, el => el.tagName === "BUTTON" && el._innerHTML.includes("自动 ·"));
    assert.equal(autoRow.length, 1, "autoSave row visible in manage mode");
    autoRow[0].dispatch("click", {});

    const autoDelBtn = findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "删除");
    const autoExpBtn = findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "导出 JSON");
    const autoLoadBtn = findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "读取");
    assert.equal(autoDelBtn.length, 1, "autoSave renders Delete button");
    assert.equal(autoExpBtn.length, 1, "autoSave renders Export JSON button");
    assert.equal(autoLoadBtn.length, 1, "autoSave renders Load button in manage mode");

    autoExpBtn[0].dispatch("click", {});
    await new Promise(r => setTimeout(r, 5));
    assert.deepEqual(exported, ["auto"]);

    // Click Delete -> click Cancel first -> autoSlot stays intact
    autoDelBtn[0].dispatch("click", {});
    await new Promise(r => setTimeout(r, 5));
    const cancelDelBtn = findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "取消");
    assert.equal(cancelDelBtn.length, 1, "delete shows confirmation dialog with Cancel");
    cancelDelBtn[0].dispatch("click", {});
    await new Promise(r => setTimeout(r, 10));
    assert.equal(deleted.length, 0, "canceling confirmation keeps autoSave intact");
    assert.ok(autoSlot !== null);

    // Click Delete -> click Confirm Delete -> deletes autoSave and exposes Undo button
    autoDelBtn[0].dispatch("click", {});
    await new Promise(r => setTimeout(r, 5));
    const confirmDelBtn = findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "确认删除");
    assert.equal(confirmDelBtn.length, 1, "delete shows Confirm Delete button");
    confirmDelBtn[0].dispatch("click", {});
    await new Promise(r => setTimeout(r, 10));
    assert.deepEqual(deleted, ["auto"]);
    assert.equal(autoSlot, null, "autoSave deleted after confirmation");
    assert.equal(findAll(fakeBody, el => el.tagName === "BUTTON" && el._innerHTML.includes("自动 ·")).length, 0);

    const undoAutoBtn = findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent.startsWith("撤回删除") && el.style.display !== "none");
    assert.equal(undoAutoBtn.length, 1, "Undo Delete button appears in footer");
    undoAutoBtn[0].dispatch("click", {});
    await new Promise(r => setTimeout(r, 10));
    assert.ok(autoSlot !== null, "Undo restores deleted autoSave cleanly");
    assert.equal(findAll(fakeBody, el => el.tagName === "BUTTON" && el._innerHTML.includes("自动 ·")).length, 1);

    const closeBtn1 = findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "关闭")[0];
    closeBtn1.dispatch("click", {});
    await p1;

    // 2. In-game manage mode: delete gap -> "+ 新建存档" fills gap slot + Overwrite asks confirm
    canSave = true;
    slots[0] = mkSlot(0);
    slots[1] = null; // empty gap at slot 2 (index 1)
    slots[2] = mkSlot(2);
    const p2 = modal.open("manage");
    await new Promise(r => setTimeout(r, 10));
    const newSaveBtn = findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent.startsWith("+ 新建存档"));
    assert.equal(newSaveBtn.length, 1, "in-game manage mode renders '+ 新建存档' button");
    assert.ok(newSaveBtn[0].textContent.includes("槽位 2"), "targets first empty slot 2 instead of skipping gap");

    newSaveBtn[0].dispatch("click", {});
    await new Promise(r => setTimeout(r, 10));
    assert.deepEqual(savedCalls, [1], "clicking '+ 新建存档' writes empty slot index 1 immediately");
    assert.ok(toasts.some(t => t.includes("已保存到槽位 2")));

    // After filling slot 2, next target appends to slot 4
    const updatedNewBtn = findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent.startsWith("+ 新建存档"));
    assert.ok(updatedNewBtn[0].textContent.includes("槽位 4"));

    // Delete slot 1 with confirmation -> undo restores slot 1
    const slot1Row = findAll(fakeBody, el => el.tagName === "BUTTON" && el._innerHTML.includes("槽位 1 ·"));
    slot1Row[0].dispatch("click", {});
    const delSlot1Btn = findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "删除")[0];
    delSlot1Btn.dispatch("click", {});
    await new Promise(r => setTimeout(r, 5));
    findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "确认删除")[0].dispatch("click", {});
    await new Promise(r => setTimeout(r, 10));
    assert.equal(slots[0], null);
    findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent.startsWith("撤回删除") && el.style.display !== "none")[0].dispatch("click", {});
    await new Promise(r => setTimeout(r, 10));
    assert.ok(slots[0] !== null, "Undo restores deleted numeric slot 1 cleanly");

    // Overwrite occupied slot 1 -> requires confirmation
    findAll(fakeBody, el => el.tagName === "BUTTON" && el._innerHTML.includes("槽位 1 ·"))[0].dispatch("click", {});
    const overwriteBtn = findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "覆盖");
    const loadInGameBtn = findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "读取");
    assert.equal(overwriteBtn.length, 1, "selecting occupied slot in-game renders Overwrite button");
    assert.equal(loadInGameBtn.length, 1, "selecting occupied slot in-game ALSO renders Load button");
    overwriteBtn[0].dispatch("click", {});
    await new Promise(r => setTimeout(r, 5));
    findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "确认覆盖")[0].dispatch("click", {});
    await new Promise(r => setTimeout(r, 10));
    assert.deepEqual(savedCalls, [1, 0], "confirming Overwrite writes slot index 0");

    // Load occupied slot 1 in-game -> asks confirm and triggers loadFromSlot(0) + closes modal
    findAll(fakeBody, el => el.tagName === "BUTTON" && el._innerHTML.includes("槽位 1 ·"))[0].dispatch("click", {});
    const loadBtn2 = findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "读取")[0];
    loadBtn2.dispatch("click", {});
    await new Promise(r => setTimeout(r, 5));
    findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "确认读取")[0].dispatch("click", {});
    await p2;
    assert.deepEqual(loadedCalls, [0], "confirming Load inside manage mode loads slot 0 cleanly");

    // Manage mode when canLoadCurrent() is false keeps Load button visibly disabled
    canSave = false;
    canLoad = false;
    slots[1] = {
      ...mkSlot(1, "約翰•法雷爾"),
      summary: { ...mkSlot(1, "約翰•法雷爾").summary, portName: "熱那亞" },
    };
    const p3 = modal.open("manage");
    await new Promise(r => setTimeout(r, 10));
    const disLoad = findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "读取");
    assert.equal(disLoad.length, 1);
    assert.equal(disLoad[0].disabled, true);
    const slot2Row = findAll(fakeBody, el => el.tagName === "BUTTON" && el._innerHTML.includes("槽位 2 ·"))[0];
    assert.ok(slot2Row._innerHTML.includes("约翰·法雷尔"), "converts Traditional heroName & middle dot to Simplified");
    assert.ok(slot2Row._innerHTML.includes("热那亚"), "converts Traditional portName to Simplified");
    assert.equal(M.toSimp("米蘭達・貝爾蒂"), "米兰达·贝尔蒂");
    findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "关闭")[0].dispatch("click", {});
    await p3;
  });
});

await test("renderPersonDetailsCard uses SVG checkmarks in skill pills and renderPersonListItem mounts portrait", async () => {
  await withFakeDom(({ fakeDoc, findAll }) => {
    const box = fakeDoc.createElement("div");
    M.renderPersonDetailsCard(box, {
      isHero: false,
      mode: true,
      fullName: "迪艾哥 索萨",
      age: 49,
      shipName: "YH号",
      roleLabel: "船长",
      titleLabel: "",
      titleValue: "",
      salary: 400,
      loyalty: 85,
      navLevel: 9,
      navExp: 241,
      battleLevel: 11,
      battleExp: 105,
      nation: "葡萄牙",
      skills: [
        { label: "测量", owned: false },
        { label: "炮术", owned: true },
      ],
    });
    const pills = findAll(box, el => el.classList?.contains("uw2-skill-pill"));
    assert.equal(pills.length, 2);
    assert.equal(pills[0]._innerHTML, "");
    assert.equal(pills[0].children[0]?.textContent, "测量");
    assert.ok(pills[1]._innerHTML.includes("uw2-skill-pill-check"), "owned skill uses inline SVG check instead of glyph ✓");
    assert.equal(pills[1].children[0]?.textContent, "炮术", "no raw unicode check character that stretches line height");

    const { btn } = M.renderPersonListItem({
      name: "迪艾哥 索萨",
      sub: "船长 · 忠诚 85",
      portrait: "data:image/png;base64,AA==",
      selected: true,
      onClick: () => {},
    });
    assert.ok(btn.className.includes("is-media"));
    const imgs = findAll(btn, el => el.tagName === "IMG");
    assert.equal(imgs.length, 1, "person list item mounts portrait img");
    assert.ok(imgs[0].className.includes("uw2-portrait-img"), "person list item uses portrait base class");
    assert.ok(imgs[0].className.includes("uw2-person-row-ava"), "person list item uses CSS class uw2-person-row-ava instead of hardcoded inline size");
  });
});

await test("uw2HudLocked tracks floating dialog, wide prompt, and floating choices uniformly; theme.css locks HUD controls", async () => {
  await withFakeDom(async ({ fakeBody, fakeDoc }) => {
    const overlay = fakeDoc.createElement("div");
    overlay.id = "uw2-overlay";
    fakeBody.appendChild(overlay);

    // 1. syncDomDialog toggles uw2HudLocked when dialog appears/clears
    M.syncDomDialog(null, { text: "米开罗的航海等级有所提高。", speaker: "弗兰克·罗罗诺阿", portraitId: null, waiting: true });
    assert.equal(fakeBody.dataset.uw2HudLocked, "1", "floating dialog locks world HUD visually");
    M.syncDomDialog(null, null);
    assert.equal(fakeBody.dataset.uw2HudLocked, undefined, "closing dialog clears uw2HudLocked");

    // 2. lockWidePromptInput toggles uw2HudLocked & uw2WidePrompt
    const unlock = M.lockWidePromptInput();
    assert.equal(fakeBody.dataset.uw2WidePrompt, "open");
    assert.equal(fakeBody.dataset.uw2HudLocked, "1");
    unlock?.();
    assert.equal(fakeBody.dataset.uw2WidePrompt, undefined);
    assert.equal(fakeBody.dataset.uw2HudLocked, undefined);

    // 3. runDomFloatingYesNo locks during choice and unlocks cleanly when resolved
    M.syncDomDialog(null, { text: "确定离开吗？", speaker: "副官", portraitId: null, waiting: false });
    const pickPromise = M.runDomFloatingYesNo({ wideArt: null, wideDialog: { text: "确定离开吗？", speaker: "副官", portraitId: null, waiting: false } });
    assert.equal(fakeBody.dataset.uw2DialogChoice, "open");
    assert.equal(fakeBody.dataset.uw2HudLocked, "1");
    const yesBtn = overlay.children[0].children.find(n => n.className === "uw2-dialog-actions").children[1];
    yesBtn.dispatch("click", { stopPropagation() {} });
    const picked = await pickPromise;
    assert.equal(picked, 1);
    assert.equal(fakeBody.dataset.uw2DialogChoice, undefined);
    M.syncDomDialog(null, null);
    assert.equal(fakeBody.dataset.uw2HudLocked, undefined);
  });

  const css = fs.readFileSync(path.join(ROOT, "web/src/ui/theme.css"), "utf8");
  assert.ok(css.includes(":where(.uw2-btn:hover:not(:disabled))"), "base .uw2-btn hover uses zero specificity so variant buttons cannot be overridden");
  assert.ok(css.includes(".uw2-btn.uw2-btn-primary:hover:not(:disabled)"), "primary buttons (like topbar save button) keep bright gold hover background");
  assert.ok(css.includes(".uw2-btn.active:hover:not(:disabled)"), "active toggle buttons keep bright gold hover background");
  assert.ok(css.includes(".uw2-btn.uw2-btn-exp:hover:not(:disabled)"), "expedition toggle button defines explicit hover styling");
  assert.ok(css.includes('body[data-uw2-hud-locked="1"] .uw2-world-hud .uw2-btn.uw2-hud-cmdbtn:hover'), "locked cmdbtn pins parchment background on hover");
  assert.ok(css.includes('body[data-uw2-hud-locked="1"] .uw2-world-hud .uw2-btn.uw2-hud-seabtn'), "locked sea bar dims and blocks cursor cleanly");
  assert.ok(css.includes(".uw2-hud-seactx"), "context sea bar strip separated above fixed core sea bar");
  assert.match(css, /\.uw2-btn\.uw2-hud-seabtn\s*\{[^}]*width:\s*68px;/, "core sea bar buttons keep constant fixed width");
  assert.match(css, /\.uw2-hud-badge\s*\{[^}]*position:\s*absolute;/, "day/night & fleet count badge is positioned at corner without expanding button width");
});

await test("Monthly.salary uses non-blocking Shell notification in modern mode and blocking fallback in legacy mode", async () => {
  await withFakeDom(async ({ fakeBody, fakeDoc, findAll }) => {
    const stage = fakeDoc.createElement("div");
    stage.id = "uw2-stage";
    const overlay = fakeDoc.createElement("div");
    overlay.id = "uw2-overlay";
    const topbar = fakeDoc.createElement("div");
    topbar.id = "uw2-topbar";
    fakeBody.append(topbar, stage, overlay);

    const shell = new M.Shell({
      runtime: {
        speed: 1,
        paused: false,
        bgmMuted: false,
        sfxMuted: false,
        setSpeed() {},
        togglePause() {},
        toggleBgmMute() {},
        toggleSfxMute() {},
        subscribe(fn) {
          fn({ speed: 1, paused: false, bgmVol: 0.7, sfxVol: 0.7, bgmMuted: false, sfxMuted: false });
          return () => {};
        },
        bgmVol: 0.7,
        sfxVol: 0.7,
        setBgmVolume() {},
        setSfxVolume() {},
      },
      saveBridge: {
        canSave: () => false,
        listSlots: async () => [],
        saveToSlot: async () => {},
        loadFromSlot: async () => false,
        deleteSlot: async () => {},
        restoreAuto: async () => null,
        exportSlot: async () => "",
        exportAll: async () => "",
        importSlots: async () => 0,
        loadAuto: async () => null,
        saveAuto: async () => {},
        clearAuto: async () => {},
      },
    });

    const st = new M.GameState();
    const m = st.model;
    m.globals.hero = 0;
    m.globals.port = M.GameConst.EMPTY_SLOT;
    m.globals.weather = 0;
    M.setHeroMoney(m, 5000);
    for (let i = 0; i < M.GameConst.PARTY_SLOTS; i++) m.setPartyCrew(i, M.GameConst.EMPTY_SLOT);
    m.setPartyCrew(0, 1);
    M.setPartySalaryUnit(m, 0, 12); // salary = 120
    m.person(1).role = 4;
    m.person(1).portrait = 1;
    m.person(1).loyalty = 50;

    let waitCalls = 0;
    let classicCrewCalls = 0;
    let winCloseCalls = 0;
    let lastMsgArgs = null;

    const salaryBytes = (id, total) => {
      lastMsgArgs = [id, total];
      const text = id === 0x23e ? `船長，支付了${total}枚金幣作為大家的工資。` : "船長，支付不起大家的工資了。";
      return new TextEncoder().encode(text);
    };
    const makeCtx = wideRenderer => {
      const ctx = {
        state: st,
        codec: { decode: bytes => new TextDecoder().decode(Uint8Array.from(bytes)) },
        textOut: { right: 0x50, putc: () => {} },
        sys: { mouseHide() {}, mouseShow() {} },
        menu: { waitPrompt: async () => { waitCalls++; } },
        win: { close: async () => { winCloseCalls++; } },
        scr: { wideRenderer, wideDialog: null },
        shell,
        art: { portraitUrl: id => `/portraits/${id}.png` },
        message: (id, total) => {
          for (const b of salaryBytes(id, total)) ctx.textOut.putc(b);
        },
        messageString: (id, total) => M.composeCstrText(ctx.codec, (_emit, puts) => puts(salaryBytes(id, total))),
        composeText: build => M.composeCstrText(ctx.codec, (emit, puts) => build({ message: (id, total) => puts(salaryBytes(id, total)), printf: (fmt, ...a) => emit(fmt, a), puts })),
        ui: null,
      };
      ctx.ui = new M.GameUI(overlay, ctx);
      return ctx;
    };

    const runSalary = async ctx => {
      const ai = {
        c: ctx,
        m,
        sea: {
          b: {
            crewSpeaks: () => {
              classicCrewCalls++;
              return 1;
            },
          },
        },
      };
      const monthly = new M.Monthly(ai);
      await monthly.salary();
    };

    // 1. Modern mode paid payroll -> non-blocking notice, gold deducted, NO waitPrompt/wideDialog/uw2HudLocked
    const modernCtx = makeCtx(() => {});
    await runSalary(modernCtx);
    assert.equal(m.globals.money, 4880, "120 gold salary deducted");
    assert.equal(waitCalls, 0, "modern sea payroll does NOT block on waitPrompt()");
    assert.equal(classicCrewCalls, 0, "modern sea payroll does NOT open classic crewSpeaks talk window");
    assert.equal(fakeBody.dataset.uw2HudLocked, undefined, "non-blocking notice leaves HUD unlocked");
    assert.equal(modernCtx.scr.wideDialog, null, "does not mount wideDialog");
    let cards = findAll(stage, el => el.classList?.contains("uw2-notice-card"));
    assert.equal(cards.length, 1, "renders one notification card in #uw2-stage");
    assert.ok(!cards[0].classList.contains("is-danger"));
    assert.ok(findAll(cards[0], el => el.className === "uw2-notice-msg")[0].textContent.includes("120"));

    // 2. Modern mode unpaid payroll -> danger notification card + face frown flag, still non-blocking
    M.setHeroMoney(m, 50); // < 120
    m.person(1).face = 0;
    await runSalary(modernCtx);
    assert.equal(m.globals.money, 50, "insufficient funds leaves money unchanged");
    assert.equal(m.person(1).face & 0x80, 0x80, "unpaid crew frowns");
    assert.equal(waitCalls, 0, "insufficient funds notice also stays non-blocking");
    cards = findAll(stage, el => el.classList?.contains("uw2-notice-card"));
    assert.equal(cards.length, 2, "stacks second notice without overwriting first");
    assert.ok(cards[1].classList.contains("is-danger"), "unpaid wage notice highlights danger state");

    // Manual close button removes card cleanly
    const closeBtn = findAll(cards[0], el => el.className === "uw2-notice-close")[0];
    closeBtn.dispatch("click", { stopPropagation() {} });
    assert.equal(findAll(stage, el => el.classList?.contains("uw2-notice-card")).length, 1);
    shell.clearNotices();
  });
});

await test("syncDomWorldHud puts dock/land in .uw2-hud-seactx above fixed 5-button .uw2-hud-seabar", async () => {
  await withFakeDom(({ fakeBody, fakeDoc, findAll }) => {
    const stage = fakeDoc.createElement("div");
    stage.id = "uw2-stage";
    const overlay = fakeDoc.createElement("div");
    overlay.id = "uw2-overlay";
    fakeBody.append(stage, overlay);

    const st = new M.GameState();
    const m = st.model;
    m.globals.hero = 0;
    m.globals.seaFlags2 = 0;
    M.writeCstrAtAddr(m, m.port(3).addr + 0x04, new TextEncoder().encode("锡兰"));
    let nearDock = 3;
    let isNight = false;
    let nearFleets = 0;

    const scene = {
      c: {
        state: st,
        rt: { year: 34, month: 1, day: 24, time: 0 },
        art: null,
        codec: { decode: bytes => new TextDecoder().decode(Uint8Array.from(bytes)) },
        sys: { mouse: {} },
        scr: { wideDialog: null },
        messageText: () => "",
      },
      fleet: 0,
      speed: 2,
      sight: 12,
      needle: 0,
      months: ["1", "2", "3"],
      _seaStats: { water: 100, food: 100, lumber: 0, ammo: 0, sailors: 60, maxSailors: 100, loadPct: 35, hull: 100, maxHull: 100, speedKt: 10, daysLeft: 40, sightPct: 50 },
      commands: { orderSummary: () => ({ nearFleets, isNight }) },
      nearbyDockPort: () => nearDock,
      nearbyLandInfo: () => ({ landed: false, count: 0, discoveryName: "" }),
      canDelegate: () => true,
    };

    M.syncDomWorldHud(scene, true);
    const seaCtx = findAll(overlay, el => el.className === "uw2-hud-seactx")[0];
    const seaBar = findAll(overlay, el => el.className === "uw2-hud-seabar")[0];
    assert.ok(seaCtx && seaBar, "both seactx and seabar mounted");
    assert.equal(seaCtx.style.display, "flex");
    assert.equal(seaCtx.children.length, 1, "dock button renders inside .uw2-hud-seactx");
    assert.ok(findAll(seaCtx.children[0], n => n.textContent.includes("靠港")).length > 0, "context dock label preserved in seactx");

    const coreButtons = () => findAll(seaBar, el => el.tagName === "BUTTON");
    assert.equal(coreButtons().length, 5, "core seaBar stays strictly 5 fixed buttons (停船/委任/侦察/交涉/战斗)");

    // Sail away from port into night + nearby fleet: core button count stays identical & dock hides above
    nearDock = null;
    isNight = true;
    nearFleets = 2;
    M.syncDomWorldHud(scene, true);
    assert.equal(seaCtx.style.display, "none", "leaving dock hides .uw2-hud-seactx without changing seaBar buttons");
    assert.equal(coreButtons().length, 5, "core seaBar remains 5 buttons when night & fleet badges appear");
    const batBadges = findAll(coreButtons()[4], el => el.classList?.contains("uw2-hud-badge"));
    assert.equal(batBadges[0].textContent, "2", "battle corner badge renders fleet count cleanly");
  });
});

function createHubHarness(M, withShips = true) {
  const st = new M.GameState();
  const m = st.model;
  m.globals.hero = 0;
  m.globals.fleetAddr = 0;
  // Synthetic player-entered names are UTF-8 framed, unlike original fixed terms.
  const enc = playerText;
  const fl = M.heroFleet(m);
  fl.admiral = 0;
  fl.dir = 0;

  M.writeCstrAtAddr(m, m.person(0).addr + 0x05, enc("约翰"));
  m.person(0).navLevel = 5;
  m.person(0).battleLevel = 3;
  m.person(0).skills = M.SkillFlag.ACCOUNTING;
  M.writeCstrAtAddr(m, m.person(1).addr + 0x05, enc("罗柯"));
  m.person(1).role = 3;
  M.writeCstrAtAddr(m, m.person(2).addr + 0x05, enc("恩里克"));
  m.person(2).role = 4;
  m.person(2).skills = M.SkillFlag.ACCOUNTING;

  m.setPartyCrew(0, 0);
  m.setPartyCrew(1, 1);
  m.setPartyCrew(2, 2);

  M.writeCstrAtAddr(m, m.port(0).nameAddr ?? (m.port(0).addr + 0x04), enc("里斯本"));
  M.writeCstrAtAddr(m, m.port(1).nameAddr ?? (m.port(1).addr + 0x04), enc("塞维利亚"));

  const shipsCount = withShips ? 2 : 0;
  if (withShips) {
    M.writeCstrAtAddr(m, m.ship(0).nameAddr ?? m.ship(0).addr, enc("旗舰圣乔治"));
    m.ship(0).type = 0;
    m.ship(0).maxCrew = 100;
    m.ship(0).maxCargo = 300;
    m.shipType(0).minCrew = 10;
    m.shipType(0).capacity = 350;

    M.writeCstrAtAddr(m, m.ship(1).nameAddr ?? m.ship(1).addr, enc("轻快盖伦"));
    m.ship(1).type = 0;
    m.ship(1).maxCrew = 80;
    m.ship(1).maxCargo = 200;

    for (let i = 0; i < 2; i++) {
      const sl = M.fleetShipSlot(fl, i);
      sl.ship = i;
      sl.flags = M.ShipSlotFlag.ACTIVE;
      sl.durability = i === 0 ? 100 : 80;
      sl.maxDurability = 100;
      sl.crew = i === 0 ? 40 : 30;
      sl.guns = 10;
      sl.turn = 80;
      sl.propulsion = 90;
      const cs = m.crewSlot(i);
      cs.captain = i;
      cs.navRatio = 30;
      cs.lookRatio = 40;
      cs.water = 200;
      cs.food = 200;
      cs.material = 10;
      cs.ammo = 15;
      cs.setCargoGoods(0, 0);
      cs.setCargoAmts(0, i === 0 ? 25 : 15);
      if (i === 1) {
        cs.setCargoGoods(1, 1);
        cs.setCargoAmts(1, 12);
      }
    }
  }

  let waterPct = 100;
  let foodPct = 80;
  const personsArr = new Uint8Array(16);
  personsArr[0] = 0;
  personsArr[1] = 1;
  personsArr[2] = 2;

  const msgCalls = [];
  const codec = gameCodec;
  const stubMessage = (id, args) => {
    msgCalls.push({ id, args });
    if (id === 0x350 || id === 0x351) return enc(`${codec.decode(args[0])}在${codec.decode(args[1])}能卖出高价`);
    if (id === 0xe2) return enc("提督必须担任船长");
    if (id === 0xd9) return enc("仅剩一艘船");
    return [];
  };
  const c = {
    names: gameNames,
    persons: personsArr,
    art: null,
    codec,
    textOut: { putc() {}, bg: 0x0f },
    menu: { disabled: 0, count: 0, lineH: 0x10, waitRelease: async () => {} },
    menuItems: kind => {
      if (kind === 0x1b) return ["变更船长", "水手比例", "水手人数", "比例设置", "报废", "积载分配"].map(enc);
      if (kind === 0x29) return ["耐久", "转向", "推进", "水手", "炮门", "积载", "船体"].map(enc);
      return ["丝绸", "胡椒", "高价港"].map(enc);
    },
    message: (id, ...args) => {
      for (const ch of stubMessage(id, args)) c.textOut.putc(ch);
    },
    messageString: (id, ...args) => M.composeCstrText(codec, (_emit, puts) => puts(stubMessage(id, args))),
    composeText: build => M.composeCstrText(codec, (emit, puts) => build({ message: (id, ...args) => puts(stubMessage(id, args)), printf: (fmt, ...a) => emit(fmt, a), puts })),
  };

  const T = { crewRoles: [enc("提督"), enc("大副"), enc("船医"), enc("助手"), enc("会计"), enc("水手长")] };

  const b = {
    c,
    m,
    st,
    T,
    fleetShips: () => shipsCount,
    captainPool: () => 2,
    crewCount: () => 3,
    shipSpeed: () => 20,
    cargoUsed: slot => {
      const cs = m.crewSlot(slot);
      let used = Math.trunc(cs.water / 10) + Math.trunc(cs.food / 10) + cs.material + cs.ammo;
      for (let k = 0; k < M.GameConst.CARGO_SLOTS; k++) {
        if (cs.getCargoGoods(k) !== M.GameConst.EMPTY_SLOT) used += cs.getCargoAmts(k);
      }
      return used;
    },
    loadTotal: () => 50,
    listSel: () => ({ select: async () => -1 }),
  };

  const cmd = {
    c,
    b,
    st,
    S: {
      water: enc("水"),
      food: enc("粮食"),
      rDrive: enc("驾驶"),
      rWatch: enc("瞭望"),
      rDeck: enc("甲板"),
      slRest: enc("待命"),
    },
    p: { goods: [enc("丝绸"), enc("胡椒")], nations: [enc("葡萄牙")] },
    T,
    windFactor: () => 5,
    dec: bts => codec.decode(bts),
    cap: fn => {
      const buf = [];
      const orig = c.textOut.putc;
      c.textOut.putc = ch => buf.push(ch);
      try { fn(); } finally { c.textOut.putc = orig; }
      return codec.decode(Uint8Array.from(buf));
    },
    discList: () => 0,
    bestPort: g => (g === 0 ? 1 : 0),
    shipInfo: slot => {
      const sv = m.crewSlot(slot);
      const sl = M.fleetShipSlot(fl, slot);
      const goodsTotal = [sv.getCargoAmts(0), sv.getCargoAmts(1)].filter(Boolean).reduce((x, y) => x + y, 0);
      return {
        typeId: 0,
        figureheadId: 0,
        supplies: [Math.trunc(sv.water / 10), Math.trunc(sv.food / 10), sv.material, sv.ammo],
        bars: [{ label: "耐久", cur: sl.durability, max: sl.maxDurability }, { label: "积载", cur: goodsTotal, max: 300 }],
        leftLines: ["详情"],
        meta: {
          shipTitle: slot === 0 ? "旗舰圣乔治" : "轻快盖伦",
          shipClass: "卡拉克",
          captainName: slot === 0 ? "约翰" : "罗柯",
          cannonName: "加农炮",
          hasCannon: true,
          guns: 10,
          maxGuns: 20,
          gunWeight: 10,
          driveCrew: 16,
          watchCrew: 12,
          deckCrew: 12,
          curCrew: sl.crew,
          minCrew: 10,
          loadPct: 30,
          speedKt: 10,
        },
      };
    },
    personInfo: pid => ({
      personBytes: new Uint8Array(24),
      headerLines: [pid === 0 ? "约翰" : "罗柯"],
      stats: [{ label: "统御力", val: 85 }],
      detailLines: ["葡萄牙"],
    }),
    wageTerms: () => ({ person: m.person(1), current: 10, max: 500, locked: true }),
    wagePromptText: () => "",
    crewRoleLabel: () => "大副",
    orderSummary: () => ({
      shipCount: shipsCount,
      crewCount: 3,
      waterPct,
      foodPct,
      waterRaw: 400,
      foodRaw: 400,
      totalCrew: 70,
      waterDays: 20,
      foodDays: 18,
      nearFleets: 0,
      isNight: false,
    }),
    setWaterRation: v => { waterPct = Math.max(0, Math.min(100, v)); },
    setFoodRation: v => { foodPct = Math.max(0, Math.min(100, v)); },
    fmApply: () => {},
    setCaptain: () => {},
    scrapShip: async () => {},
    setPost: async () => {},
    ratioStep: (r, t) => {
      if (r & 1) { if (t[0] < 100) { t[0]++; if (t[1]) t[1]--; else t[2] = (t[2] - 1) & 0xff; } }
      else if (t[0]) { t[0]--; t[1] = (t[1] + 1) & 0xff; }
    },
  };

  return { cmd, m };
}

await testFleetStaging({ M, test, withFakeDom, createHubHarness });

await test("runDomInfoHub consolidates 自舰队 + 舰船 + 积载一览 into 4 tabs and preserves cargo best-port lookup", async () => {
  await withFakeDom(async ({ fakeBody, findAll }) => {
    const { cmd } = createHubHarness(M, true);
    const closed = M.runDomInfoHub(cmd, M.INFO_HUB_TAB.FLEET_CARGO);
    await new Promise(r => setTimeout(r, 10));

    const tabs = findAll(fakeBody, el => el.classList?.contains("uw2-tab-btn"));
    assert.deepEqual(tabs.map(t => t.textContent), ["舰队与积载", "人物", "发现物", "航海日志"]);
    assert.ok(tabs[0].classList.contains("active"), "tab 0 active initially");
    assert.ok(findAll(fakeBody, el => el.classList?.contains("uw2-fleet-summary")).length === 1, "renders fleet KPI summary");

    const chips = findAll(fakeBody, el => el.classList?.contains("uw2-cargo-chip"));
    assert.equal(chips.length, 2, "renders whole-fleet unique trade goods chips (丝绸 + 胡椒)");
    assert.ok(findAll(fakeBody, el => el.className === "uw2-fleet-quote-text" && el.textContent.includes("塞维利亚")).length === 1, "shows best port for first good (丝绸)");

    // Switch to 胡椒 chip -> bestPort updates to 里斯本 + single-ship chip shows 轻快盖伦 ×12
    chips[1].dispatch("click", {});
    const quotesAfter = findAll(fakeBody, el => el.className === "uw2-fleet-quote-text");
    assert.ok(quotesAfter[0].textContent.includes("里斯本"), "selecting 胡椒 updates best port quote");
    const pills = findAll(fakeBody, el => el.className === "uw2-pill" && el.textContent.includes("轻快盖伦 ×12"));
    assert.equal(pills.length, 1, "shows per-ship distribution pill for selected cargo");

    const closeBtn = findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "关闭")[0];
    closeBtn.dispatch("click", {});
    await closed;
  });

  // Zero-ship fallback opens cleanly on 人物 tab (index 1)
  await withFakeDom(async ({ fakeBody, findAll }) => {
    const { cmd } = createHubHarness(M, false);
    const closed = M.runDomInfoHub(cmd, M.INFO_HUB_TAB.FLEET_CARGO);
    await new Promise(r => setTimeout(r, 10));
    const tabs = findAll(fakeBody, el => el.classList?.contains("uw2-tab-btn"));
    assert.equal(tabs[0].disabled, true, "舰队与积载 disabled with 0 ships");
    assert.ok(tabs[1].classList.contains("active"), "defaults to 人物 tab when 0 ships");
    findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "关闭")[0].dispatch("click", {});
    await closed;
  });
});

await test("runDomFleetHub merges into 舰船整备 & 舰队统筹 and enforces empty-ship rules", async () => {
  await withFakeDom(async ({ fakeBody, findAll }) => {
    const { cmd } = createHubHarness(M, true);
    const closed = M.runDomFleetHub(cmd, M.FLEET_HUB_TAB.SHIPS);
    await new Promise(r => setTimeout(r, 10));

    const tabs = findAll(fakeBody, el => el.classList?.contains("uw2-tab-btn"));
    assert.deepEqual(tabs.map(t => t.textContent), ["舰船整备", "舰队统筹"]);
    assert.ok(tabs[0].classList.contains("active"));

    // Tab 0 contains Captain/Scrap + Crew & Ratios + Cargo Allocation simultaneously
    assert.equal(findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "变更船长").length, 1);
    assert.equal(findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "一键装回舰队").length, 1);
    assert.ok(findAll(fakeBody, el => el.classList?.contains("uw2-fleet-ratio-row")).length === 3, "3 sailor ratio rows visible on Tab 0");

    // Verify deck ratio uses DOS remainder (crew - drive - watch), e.g. 30 with 80%/18%/2% => 24 + 5 + 1 = 30
    assert.ok(findAll(fakeBody, el => el.classList?.contains("uw2-stepper-btn")).length > 0, "uses dedicated uw2-stepper-btn (never collides with settings .uw2-seg-btn)");
    assert.equal(findAll(fakeBody, el => el.classList?.contains("uw2-seg-btn")).length, 0, "zero settings .uw2-seg-btn collision inside fleet hub");

    // Verify unassigned sailor pool (>0) prompts before dismissing on close
    const dec1Btn = findAll(fakeBody, el => el.classList?.contains("uw2-stepper-btn") && el.textContent === "-1")[0];
    assert.ok(dec1Btn, "crew -1 stepper button present");
    dec1Btn.dispatch("click", {});
    await new Promise(r => setTimeout(r, 10));

    let closedDone = false;
    closed.then(() => { closedDone = true; });
    findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "关闭")[0].dispatch("click", {});
    await new Promise(r => setTimeout(r, 10));
    const returnBtn = findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "返回分配")[0];
    const dismissBtn = findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "解雇并关闭")[0];
    assert.ok(returnBtn && dismissBtn, "prompts with 解雇并关闭 / 返回分配 when pool > 0");
    assert.equal(closedDone, false, "modal does not close silently with pool > 0");
    returnBtn.dispatch("click", {});
    await new Promise(r => setTimeout(r, 10));
    assert.equal(closedDone, false, "cancelling dismissal returns to fleet hub");

    findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "关闭")[0].dispatch("click", {});
    await new Promise(r => setTimeout(r, 10));
    findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "解雇并关闭")[0].dispatch("click", {});
    await closed;
  });

  await withFakeDom(async ({ fakeBody, findAll }) => {
    const { cmd, m } = createHubHarness(M, true);
    const fl = M.heroFleet(m);
    M.fleetShipSlot(fl, 0).crew = 30;
    m.crewSlot(0).lookRatio = 80;
    m.crewSlot(0).navRatio = 18;
    const closed = M.runDomFleetHub(cmd, M.FLEET_HUB_TAB.SHIPS);
    await new Promise(r => setTimeout(r, 10));
    const vals = findAll(fakeBody, el => el.classList?.contains("uw2-fleet-ratio-val")).map(el => el.textContent);
    assert.deepEqual(vals, ["24人 (80%)", "5人 (18%)", "1人 (2%)"], "sailor allocation counts sum exactly to crew=30 matching DOS remainder");
    findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "关闭")[0].dispatch("click", {});
    await closed;
  });

  await withFakeDom(async ({ fakeBody, findAll }) => {
    const { cmd } = createHubHarness(M, true);
    const closed = M.runDomFleetHub(cmd, M.FLEET_HUB_TAB.SHIPS);
    await new Promise(r => setTimeout(r, 10));
    const tabs = findAll(fakeBody, el => el.classList?.contains("uw2-tab-btn"));

    // Switch to Tab 1 (舰队统筹): Formation + Rations + Crew Posts all rendered together & modal gets is-macro
    tabs[1].dispatch("click", {});
    assert.ok(findAll(fakeBody, el => el.classList?.contains("is-macro") && el.classList?.contains("uw2-fleet-modal")).length === 1, "fleet modal toggles is-macro for auto height on Tab 1");
    assert.ok(findAll(fakeBody, el => el.classList?.contains("uw2-formation-card")).length === 1, "formation card rendered");
    assert.ok(findAll(fakeBody, el => el.classList?.contains("uw2-order-ration-card")).length === 2, "water & food ration cards rendered");
    assert.ok(findAll(fakeBody, el => el.classList?.contains("uw2-fleet-post-card")).length === 3, "3 officer post cards rendered");

    findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "关闭")[0].dispatch("click", {});
    await closed;
  });

  // Zero-ship fallback opens directly on Tab 1 (舰队统筹) with posts accessible
  await withFakeDom(async ({ fakeBody, findAll }) => {
    const { cmd } = createHubHarness(M, false);
    const closed = M.runDomFleetHub(cmd, M.FLEET_HUB_TAB.SHIPS);
    await new Promise(r => setTimeout(r, 10));
    const tabs = findAll(fakeBody, el => el.classList?.contains("uw2-tab-btn"));
    assert.equal(tabs[0].disabled, true, "舰船整备 disabled with 0 ships");
    assert.ok(tabs[1].classList.contains("active"), "舰队统筹 active with 0 ships");
    assert.equal(findAll(fakeBody, el => el.classList?.contains("uw2-fleet-post-card")).length, 3, "posts stay available with 0 ships");
    findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "关闭")[0].dispatch("click", {});
    await closed;
  });
});

await test("Gaiden: collect a fourth ship, reassign sailors in batches, then sail on shared supplies", async () => {
  await withFakeDom(async ({ fakeBody, findAll }) => {
    const { cmd, m } = createHubHarness(M);
    cmd.st.setCampaign("gaiden");
    const data = name => JSON.parse(fs.readFileSync(path.join(ROOT, "web/assets/data", name + ".json"), "utf8"));
    const assets = { data: data("port"), sea: data("sea"), worldmap: new Uint8Array(0) };
    const c = Object.assign(cmd.c, {
      state: cmd.st, portAssets: assets, prefs: M.createDefaultPrefs(),
      sys: { rng: { random: () => 0 } }, persons: new Array(80).fill(0),
    });
    assert.equal(c.prefs.fixSupplyMorale, true);
    const yard = new M.Buildings({ c, P: assets, panels() {} });
    cmd.b.fleetShips = () => yard.fleetShips();
    const slots = [0, 1, 2, 3];
    const crew = () => slots.map(i => M.heroOrDockSlot(m, i).crew);
    for (const i of slots) {
      m.setPartyCrew(i, i);
      m.person(i).role = [1, 2, 2, 6][i];
      m.person(i).setStats(0, 0);
      const slot = i === 3 ? 10 : i;
      const s = M.heroOrDockSlot(m, slot), cs = m.crewSlot(slot);
      s.ship = i; s.flags = i === 3 ? M.ShipSlotFlag.BUILDING : M.ShipSlotFlag.ACTIVE;
      s.crew = [40, 30, 12, 0][i]; cs.morale = [80, 40, 60, 0][i];
      cs.captain = i === 3 ? (m.globals.port | 0x80) : i;
      m.ship(i).maxCrew = 100;
      cs.food = cs.water = i === 0 ? 4000 : 0;
    }
    M.setPortBuildDays(m.portEconomy(m.globals.port), 0);
    const clickText = (root, label) => findAll(root, el => el.tagName === "BUTTON" && el.textContent === label)[0].dispatch("click", {});
    const delivery = M.runDomShipyardWorkbench(yard);
    clickText(fakeBody, "领取新船");
    clickText(fakeBody, "关闭");
    await delivery;
    assert.equal(M.heroOrDockSlot(m, 3).ship, 3);
    assert.deepEqual(crew(), [40, 30, 12, 0]);

    const hub = M.runDomFleetHub(cmd);
    const select = i => findAll(fakeBody, el => el.classList?.contains("uw2-fleet-ship-row"))[i].dispatch("click", {});
    const step = label => clickText(findAll(fakeBody, el => el.classList?.contains("uw2-fleet-crew-top"))[0], label);
    step("-10"); select(3); step("+1"); step("+10");
    assert.equal(m.crewSlot(3).morale, 80, "a partial withdrawal must not reset the flagship sailors left in the pool");
    step("-10"); select(0); step("+10"); // return the same men; empty the pool before mixing sources
    assert.deepEqual(crew(), [40, 30, 12, 0]);
    step("-10"); select(1); step("-10");       // pool: 10 × 80 + 10 × 40
    select(3); step("+1"); step("+10"); step("+10"); // allocate all 20 in three batches
    clickText(fakeBody, "关闭");
    await hub;
    assert.deepEqual(crew(), [30, 20, 12, 20]);

    m.globals.port = 0xff; m.globals.weather = 0;
    M.setFoodRationPct(m, 100); M.setWaterRationPct(m, 100);
    const sea = new M.SeaScene(c, assets);
    for (let day = 0; day < 3; day++) { sea.foodDaily(); sea.waterDaily(); }
    assert.deepEqual(crew(), [30, 20, 12, 20], "no desertion after a healthy crew transfers to the new ship");
    assert.deepEqual(slots.map(i => m.crewSlot(i).morale), [80, 40, 60, 60]);
    m.crewSlot(3).morale = 10;
    sea.foodDaily();
    assert.ok(crew()[3] < 20, "genuinely low morale still causes desertion");
  });
});

await test("runDomOrderHub routes formation/rations to 舰队统筹 and wage to 人物", async () => {
  await withFakeDom(async ({ fakeBody, findAll }) => {
    const { cmd } = createHubHarness(M, true);
    const p = M.runDomOrderHub(cmd, [], 7); // port (!atSea) -> opens runDomFleetHub at Tab 1 (舰队统筹)
    await new Promise(r => setTimeout(r, 10));
    const tabs = findAll(fakeBody, el => el.classList?.contains("uw2-tab-btn"));
    assert.deepEqual(tabs.map(t => t.textContent), ["舰船整备", "舰队统筹"]);
    assert.ok(tabs[1].classList.contains("active"), "port F3 lands on 舰队统筹");
    findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "关闭")[0].dispatch("click", {});
    await p;
  });

  await withFakeDom(async ({ fakeBody, findAll }) => {
    const { cmd } = createHubHarness(M, true);
    const p = M.runDomOrderHub(cmd, [], 0); // at sea
    await new Promise(r => setTimeout(r, 10));
    // Click 酬金设置 (3rd setting button) -> should open runDomInfoHub at Tab 1 (人物)
    const settingBtns = findAll(fakeBody, el => el.classList?.contains("uw2-order-setting"));
    assert.equal(settingBtns.length, 3);
    settingBtns[2].dispatch("click", {});
    await new Promise(r => setTimeout(r, 10));
    const infoTabs = findAll(fakeBody, el => el.classList?.contains("uw2-tab-btn"));
    assert.deepEqual(infoTabs.map(t => t.textContent), ["舰队与积载", "人物", "发现物", "航海日志"]);
    assert.ok(infoTabs[1].classList.contains("active"), "酬金设置 opens merged 人物 tab");
    findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "关闭")[0].dispatch("click", {});
    await new Promise(r => setTimeout(r, 10));
    // Back on sea order menu -> close it
    findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "关闭")[0].dispatch("click", {});
    await p;
  });
});

await test("ListSelect kind 5 opens structured delegate port picker with distance sort, search, filters & original index mapping", async () => {
  await withFakeDom(async ({ fakeBody, findAll }) => {
    const { cmd, m } = createHubHarness(M, true);
    const enc = playerText;
    const fl = M.heroFleet(m);
    fl.x = 580;
    fl.y = 240;

    // 0: 里斯本 (近), 10: 长崎 (远, 日本), 100: 圣安东尼奥 (补给港, 中距离)
    M.writeCstrAtAddr(m, m.port(0).addr + 0x04, enc("里斯本"));
    m.port(0).x = 584;
    m.port(0).y = 240;
    m.port(0).region = 0x10; // Portugal + discovered
    m.portEconomy(0).priceRegion = 0;
    m.portEconomy(0).commerce = 800;
    m.portEconomy(0).industry = 700;

    M.writeCstrAtAddr(m, m.port(10).addr + 0x04, enc("长崎"));
    m.port(10).x = 1440;
    m.port(10).y = 260;
    m.port(10).region = 0x16; // Neutral + discovered
    m.portEconomy(10).priceRegion = 4;
    m.portEconomy(10).commerce = 500;
    m.portEconomy(10).industry = 400;

    M.writeCstrAtAddr(m, m.port(100).addr + 0x04, enc("休达补给站"));
    m.port(100).x = 620;
    m.port(100).y = 248;
    m.port(100).region = 0x10;

    // Input order intentionally scrambled: [10 (长崎), 0 (里斯本), 100 (休达补给站)]
    cmd.c.persons[0] = 10;
    cmd.c.persons[1] = 0;
    cmd.c.persons[2] = 100;
    cmd.c.state = cmd.st;
    cmd.c.scr = { wideRenderer: true };
    cmd.c.menu.waitRelease = async () => {};
    cmd.c.menuItems = () => ["", "", "", "", "", enc("选择港口")];
    cmd.c.messageText = id => (id === 0x181 ? "伊比利亚" : id === 0x185 ? "远东" : "未知");

    const ls = new M.ListSelect(cmd.c);

    // 1. Default distance sort puts 里斯本 (dist 4) first, 休达补给站 (dist 41) second, 长崎 (dist 860) third
    const selPromise = ls.select(0x85, 3);
    await new Promise(r => setTimeout(r, 10));

    const portRows = () => findAll(fakeBody, el => el.classList?.contains("uw2-delegate-row"));
    assert.equal(portRows().length, 3, "renders all 3 discovered ports");
    assert.ok(findAll(portRows()[0], n => n.textContent === "里斯本").length === 1, "nearest port 里斯本 sorted first");
    assert.ok(findAll(portRows()[1], n => n.textContent === "休达补给站").length === 1, "medium supply port sorted second");
    assert.ok(findAll(portRows()[2], n => n.textContent === "长崎").length === 1, "distant port 长崎 sorted last");

    // 2. Filter chip 补给港 isolates port #100
    const filterChips = findAll(fakeBody, el => el.classList?.contains("uw2-cargo-chip"));
    const supplyChip = filterChips.find(el => el.textContent.startsWith("补给港"));
    assert.ok(supplyChip, "renders supply port filter chip");
    supplyChip.dispatch("click", {});
    assert.equal(portRows().length, 1, "supply filter shows only 休达补给站");
    assert.ok(findAll(portRows()[0], n => n.textContent === "休达补给站").length === 1);

    // 3. Switch back to 全部 + Search "长崎" + confirm -> returns ORIGINAL index 0 (c.persons[0] === 10)!
    filterChips[0].dispatch("click", {});
    const searchInput = findAll(fakeBody, el => el.classList?.contains("uw2-delegate-search"))[0];
    searchInput.value = "长崎";
    searchInput.dispatch("input", {});
    assert.equal(portRows().length, 1, "search narrows list to 长崎");

    const goBtn = findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent.includes("委任前往"))[0];
    assert.ok(goBtn.textContent.includes("长崎"), "confirm button reflects active matched port");
    goBtn.dispatch("click", {});

    const pickedOriginalIdx = await selPromise;
    assert.equal(pickedOriginalIdx, 0, "returns original index in c.persons matching 长崎 despite sorted/filtered display");
  });
});

await test("wide modern HUD removes ghost bottom-right F1-F4/航海术 canvas click hitbox above 随身物", async () => {
  await withFakeDom(async ({ fakeBody, fakeDoc, findAll }) => {
    const overlay = fakeDoc.createElement("div");
    overlay.id = "uw2-overlay";
    fakeBody.append(overlay);

    const st = new M.GameState();
    st.model.globals.hero = 0;
    st.model.globals.port = 0;
    const cmdsTriggered = [];
    const ctx = {
      state: st,
      rt: { year: 34, month: 1, day: 1, time: 0 },
      codec: { decode: bytes => new TextDecoder().decode(Uint8Array.from(bytes)) },
      scr: { wideRenderer: () => {}, wideDialog: null, viewW: 1280, viewH: 720 },
      // Inside the real legacy navigation hitbox for both port and sea.
      sys: { mouse: { vx: 1215, vy: 681 }, mousePos: () => ({ x: 620, y: 350 }) },
      menu: { wideAnchorCmd: -1, waitRelease: async () => {} },
      messageText: () => "",
    };
    ctx.ui = new M.GameUI(overlay, ctx);

    const mockPort = {
      c: ctx,
      ui: ctx.ui,
      commands: { button: async idx => { cmdsTriggered.push(`port:${idx}`); } },
    };
    const portRes = await M.PortScene.prototype.buttons.call(mockPort, 0xff);
    assert.equal(portRes, 0xff, "port mouse click above 随身物 falls through without direction");
    assert.deepEqual(cmdsTriggered, [], "must NOT trigger ghost F1-F4 / 航海术 command in wide port");

    const mockSea = {
      c: ctx,
      m: st.model,
      ui: ctx.ui,
      a9c8: 2,
      seaPanel: () => {},
      commandsObj: () => ({
        info: async () => cmdsTriggered.push("sea:0"),
        manage: async () => cmdsTriggered.push("sea:1"),
        order: async () => cmdsTriggered.push("sea:2"),
        nav: async () => cmdsTriggered.push("sea:3"),
      }),
    };
    await M.SeaScene.prototype.seaButton.call(mockSea, 0xff);
    assert.deepEqual(cmdsTriggered, [], "must NOT trigger ghost 航海术 command in wide sea");

    // Verify DOM cmdbar renders strictly 3 buttons: 情报 / 经营 / 随身物
    M.syncDomWorldHud({
      c: ctx,
      fleet: 0,
      speed: 0,
      needle: 0,
      months: ["1", "2", "3"],
    }, false);
    const cmdLabels = findAll(overlay, el => el.classList?.contains("uw2-hud-cmdbtn")).map(el => el.textContent);
    assert.deepEqual(cmdLabels, ["情报", "经营", "随身物"], "bottom-right cmdbar stays strictly 3 DOM buttons");
  });
});

await test("ListSelect kind 9 opens modern person picker with skill filter, stat sort, search & original index mapping", async () => {
  await withFakeDom(async ({ fakeBody, findAll }) => {
    const { cmd, m } = createHubHarness(M, true);
    const enc = playerText;
    M.writeCstrAtAddr(m, m.person(0).addr + 0x00, enc("约翰"));
    m.person(0).role = 1; m.person(0).skills = 0; m.person(0).setStats(0, 70);
    M.writeCstrAtAddr(m, m.person(1).addr + 0x00, enc("罗柯"));
    m.person(1).role = 6; m.person(1).skills = M.SkillFlag.SURVEY; m.person(1).setStats(0, 92);
    M.writeCstrAtAddr(m, m.person(2).addr + 0x00, enc("恩里克"));
    m.person(2).role = 2; m.person(2).skills = M.SkillFlag.ACCOUNTING; m.person(2).setStats(0, 60);

    cmd.c.persons[0] = 0;
    cmd.c.persons[1] = 2;
    cmd.c.persons[2] = 1;
    cmd.c.state = cmd.st;
    cmd.c.scr = { wideRenderer: true };
    cmd.c.portAssets = { data: gameAsset("data/port.json"), commands: gameAsset("data/commands.json") };
    cmd.c.menuItems = () => ["", "", "", "", "", "", "", "", "", enc("选择船员")];
    const ls = new M.ListSelect(cmd.c);

    const selPromise = ls.select(0x89, 3, "任命助手");
    await new Promise(r => setTimeout(r, 10));

    const persRows = () => findAll(fakeBody, el => el.classList?.contains("uw2-pers-pick-row"));
    assert.equal(persRows().length, 3, "renders all 3 person candidates with portraits");
    assert.equal(findAll(fakeBody, el => el.tagName === "INPUT").length, 0, "simplified picker has no search input");
    assert.equal(findAll(fakeBody, el => el.tagName === "SELECT").length, 0, "simplified picker uses custom themed sort popover instead of native select");

    const okBtn = findAll(fakeBody, el => el.classList?.contains("uw2-pers-picker-footer"))[0]
      ?.children?.find(b => b.textContent.includes("确认选择") || b.textContent.includes("不可任用"));
    assert.ok(okBtn, "renders pinned confirm button in footer");

    const capRow = persRows().find(r => findAll(r, n => n.textContent.includes("恩里克")).length > 0);
    assert.ok(capRow, "captain candidate 恩里克 present in list");
    capRow.dispatch("click", {});
    assert.equal(okBtn.disabled, true, "disables confirm button when selecting active captain in 人事变更");

    const sortTrigger = findAll(fakeBody, el => el.classList?.contains("uw2-pers-sort-trigger"))[0];
    const sortWrap = findAll(fakeBody, el => el.classList?.contains("uw2-pers-sort-wrap"))[0];
    assert.ok(sortTrigger && sortWrap, "renders custom sort trigger and popover wrapper");
    sortTrigger.dispatch("click", { stopPropagation: () => {} });
    assert.ok(sortWrap.classList.contains("is-open"), "clicking sort trigger opens themed popover");
    const stat0Opt = findAll(fakeBody, el => el.classList?.contains("uw2-pers-sort-opt") && el.textContent === "统御力")[0];
    assert.ok(stat0Opt, "统御力 option present in custom sort popover");
    stat0Opt.dispatch("click", {});
    assert.ok(!sortWrap.classList.contains("is-open"), "selecting option closes popover");
    assert.ok(findAll(persRows()[0], n => n.textContent.includes("罗柯")).length > 0, "sorting by 统御力 moves 罗柯 (92) to top");

    const freeChip = findAll(fakeBody, el => el.classList?.contains("uw2-cargo-chip") && el.textContent === "仅空闲")[0];
    assert.ok(freeChip, "renders 仅空闲 toggle chip");
    freeChip.dispatch("click", {});
    assert.equal(persRows().length, 1, "仅空闲 filters out hero/captain leaving 罗柯");

    const surveyChip = findAll(fakeBody, el => el.classList?.contains("uw2-cargo-chip") && el.textContent === "测量")[0];
    assert.ok(surveyChip, "renders 测量 skill filter chip");
    surveyChip.dispatch("click", {});
    assert.equal(persRows().length, 1, "测量 filter isolates 罗柯 (pid 1)");
    assert.equal(okBtn.disabled, false, "enables confirm button for eligible candidate 罗柯");
    assert.ok(findAll(fakeBody, el => el.classList?.contains("uw2-skill-pill") && el.classList?.contains("is-owned")).length >= 1, "renders styled skill pills in preview card");

    okBtn.dispatch("click", {});
    const pickedOrigIdx = await selPromise;
    assert.equal(pickedOrigIdx, 2, "returns original index 2 in c.persons matching 罗柯");
  });
});

await test("Universal W/S and ArrowUp/ArrowDown list navigation preserves focus, calls scrollIntoView & skips menu auto-click", async () => {
  await withFakeDom(async ({ fakeWin, fakeBody, fakeDoc, findAll }) => {
    const { cmd } = createHubHarness(M, true);
    const closed = M.runDomInfoHub(cmd, M.INFO_HUB_TAB.FLEET_CARGO);
    await new Promise(r => setTimeout(r, 10));

    const getShipRows = () => findAll(fakeBody, el => el.classList?.contains("uw2-list-col"))[0]?.children ?? [];
    assert.equal(getShipRows().length, 2);
    assert.ok(getShipRows()[0].classList.contains("selected"), "ship 0 initially selected");

    fakeDoc._scrollLog.length = 0;
    let prevented = false;
    fakeWin.dispatch("keydown", { code: "KeyS", key: "s", preventDefault: () => { prevented = true; }, stopImmediatePropagation: () => {} });
    assert.equal(prevented, true, "KeyS handled inside info hub list");
    assert.ok(getShipRows()[1].classList.contains("selected"), "KeyS advances selection to ship 1");
    assert.equal(fakeDoc.activeElement, getShipRows()[1], "focus moves onto newly rebuilt row 1");
    assert.equal(fakeDoc._scrollLog.at(-1)?.el, getShipRows()[1], "scrollIntoView reveals newly selected row");

    fakeWin.dispatch("keydown", { key: "ArrowUp", preventDefault: () => {}, stopImmediatePropagation: () => {} });
    assert.ok(getShipRows()[0].classList.contains("selected"), "ArrowUp returns selection to ship 0");

    // Must not hijack KeyS when focused inside an INPUT
    const inp = fakeDoc.createElement("input");
    fakeDoc.activeElement = inp;
    fakeWin.dispatch("keydown", { code: "KeyS", key: "s", target: inp, preventDefault: () => {} });
    assert.ok(getShipRows()[0].classList.contains("selected"), "KeyS inside input leaves list selection unchanged");

    findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "关闭")[0].dispatch("click", {});
    await closed;

    // Action menus (runDomMenu) move focus without triggering .click() / closing prematurely
    let menuResolved = false;
    const menuPromise = M.runDomMenu(["第一项", "第二项", "第三项"], 0, true, "菜单");
    menuPromise.then(() => { menuResolved = true; });
    await new Promise(r => setTimeout(r, 10));
    const menuRows = findAll(fakeBody, el => el.classList?.contains("uw2-row-card"));
    assert.ok(menuRows[0].classList.contains("focused"), "menu initializes focus on item 0");
    fakeWin.dispatch("keydown", { code: "KeyS", key: "s", preventDefault: () => {}, stopImmediatePropagation: () => {} });
    assert.equal(menuResolved, false, "KeyS on action menu must NOT click/close menu");
    assert.ok(menuRows[1].classList.contains("focused"), "KeyS moves focus highlight to item 1");
    findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "关闭")[0].dispatch("click", {});
    assert.equal(await menuPromise, 0xff);
  });
});

await test("Shipyard workbench left lists match real quoted prices (950 / 9,900) and F1-F4 HUD/input hotkeys are removed", async () => {
  await withFakeDom(async ({ fakeWin, fakeBody, fakeDoc, findAll }) => {
    const st = new M.GameState();
    const m = st.model;
    m.globals.hero = 0; m.globals.port = 0;
    m.portEconomy(0).industry = 770; m.portEconomy(0).commerce = 780;
    m.shipType(0).price = 120; m.shipType(0).durability = 24; m.shipType(0).shipClass = 0;
    m.shipType(0).capacity = 50; m.shipType(0).minCrew = 5; m.shipType(0).maxGuns = 10; m.shipType(0).turn = 70; m.shipType(0).propulsion = 80;
    m.shipType(1).price = 1000; m.shipType(1).durability = 34; m.shipType(1).shipClass = 1;
    m.shipType(1).capacity = 180; m.shipType(1).minCrew = 10; m.shipType(1).maxGuns = 20; m.shipType(1).turn = 90; m.shipType(1).propulsion = 70;
    m.usedShipCache(0).setShipTypes(0, 1);
    for (let i = 1; i < 5; i++) m.usedShipCache(0).setShipTypes(i, 0xff);
    const enc = s => new TextEncoder().encode(s);
    M.writeCstrAtAddr(m, m.port(0).addr + 0x04, enc("里斯本"));
    M.writeCstrAtAddr(m, m.ship(40).addr, enc("轻木帆船"));
    M.writeCstrAtAddr(m, m.ship(41).addr, enc("多桅小型帆船"));
    const codec = { decode: bytes => new TextDecoder().decode(Uint8Array.from(bytes)) };
    const personsArr = new Uint8Array(32);
    const bMock = {
      port: 0,
      st,
      c: {
        codec, art: null, persons: personsArr,
        menuItems: () => Array.from({ length: 10 }, () => enc("项")),
        sys: { rng: { random: () => 0 } },
        portAssets: { data: { shipyard: { shipNames: [enc("轻木帆船")] }, build: { materials: ["b2", "b3"], figureheads: ["b1"] } } },
        message: () => {}, messageString: () => "", printfString: () => "", composeText: () => "", textOut: { putc() {} },
      },
      T: { crewRoles: [], fmt: {} },
      SY: {},
      BT: { availableShipTypeIds: [[0]] },
      priceIndex: () => 49, // priceIndex + 50 === 99 => 120 base mat=0 -> 950, 1000 used -> 9900
      fleetShips: () => 0,
      freeSlots: () => { personsArr[0] = 10; return 1; },
      findMate: () => 1,
      roleMember: () => 0xff,
      cargoUsed: () => 0,
      loadTotal: () => 0,
      shipPrice: () => 100,
      slotState: () => 0,
      swapSlots: () => {},
      transfer: () => {},
      after: () => {},
      closeTalk: () => {},
      compactSlots: () => {},
      fleetRecalc: () => {},
      investOwner: () => {},
      investSupport: () => {},
      isCapital: () => false,
      leftovers: async () => {},
      sellDone: () => {},
      wait: async () => {},
      listSel: () => ({ format: () => {}, capture: () => {}, m }),
      p: { panels() {} },
      cap: () => {},
      greet: () => {},
      captainAndSlot: async () => 1,
    };
    const closedSy = M.runDomShipyardWorkbench(bMock);
    await new Promise(r => setTimeout(r, 10));
    const newRowHtml = findAll(fakeBody, el => el.classList?.contains("uw2-row-card")).map(el => el.innerHTML).join("\n");
    assert.ok(newRowHtml.includes("950 金币"), `造新船 left list uses quoted 950 instead of raw 120: ${newRowHtml}`);
    const tabs = findAll(fakeBody, el => el.classList?.contains("uw2-tab-btn"));
    tabs[1].dispatch("click", {});
    const usedRowHtml = findAll(fakeBody, el => el.classList?.contains("uw2-row-card")).map(el => el.innerHTML).join("\n");
    assert.ok(usedRowHtml.includes("9,900 金币"), `买旧船 left list uses quoted 9,900 instead of raw 1000: ${usedRowHtml}`);
    findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "关闭")[0].dispatch("click", {});
    await closedSy;

    // Verify F1-F4 do NOT trigger bindInput or HUD shortcuts in wide mode while KeyM still triggers map
    const pushedKeys = [];
    M.bindInput(fakeBody, { pushKey: (a, b) => pushedKeys.push([a, b]), mouse: {}, clearHeldDirs() {}, setDirHeld() {} }, { wideRenderer: () => {} });
    for (const k of ["F1", "F2", "F3", "F4"]) {
      fakeWin.dispatch("keydown", { key: k, code: k, preventDefault: () => {}, stopImmediatePropagation: () => {} });
    }
    assert.deepEqual(pushedKeys, [], "bindInput ignores F1-F4 in wide modern mode");

    st.set16(M.WorkDS.EXPLORE_TOTAL, 1);
    const overlay = fakeDoc.createElement("div");
    overlay.id = "uw2-overlay";
    fakeBody.append(overlay);
    const hudScene = {
      m: st.model,
      port: 0,
      fleet: 0,
      speed: 0,
      needle: 0,
      months: [enc("1")],
      pendingCmd: null,
      c: {
        state: st, rt: { year: 34, month: 1, day: 1, time: 0 }, codec, art: null,
        scr: { wideRenderer: () => {}, wideDialog: null, viewW: 1280, viewH: 720 },
        sys: { mouse: {}, mousePos: () => ({ x: 0, y: 0 }) }, menu: {}, messageText: () => "",
      },
    };
    M.syncDomWorldHud(hudScene, false);
    for (const k of ["F1", "F2", "F3", "F4"]) {
      fakeWin.dispatch("keydown", { key: k, code: k, preventDefault: () => {}, stopImmediatePropagation: () => {} });
    }
    assert.equal(hudScene.pendingCmd, null, "HUD ignores F1-F4 hotkeys");
    fakeWin.dispatch("keydown", { key: "m", code: "KeyM", preventDefault: () => {}, stopImmediatePropagation: () => {} });
    assert.equal(hudScene.pendingCmd, "map", "HUD preserves KeyM map shortcut");
  });
});

await test("Shell settings button auto-pauses sys.timeScale and restores previous speed on close", async () => {
  await withFakeDom(async ({ fakeBody, fakeDoc, findAll }) => {
    const stage = fakeDoc.createElement("div");
    stage.id = "uw2-stage";
    const topbar = fakeDoc.createElement("div");
    topbar.id = "uw2-topbar";
    const overlay = fakeDoc.createElement("div");
    overlay.id = "uw2-overlay";
    fakeBody.append(stage, topbar, overlay);

    let clearedDirs = 0;
    const sys = { timeScale: 1, clearHeldDirs: () => { clearedDirs++; } };
    const rt = new M.GameRuntime({ sys, bgm: null, sfx: null });
    assert.equal(rt.settings.speed, 1, "default UI speed tier stays 1");
    assert.equal(sys.timeScale, 1, "global 1x speed tier stays 1x");
    rt.setSpeed(4);
    assert.equal(sys.timeScale, 4);
    rt.setSpeed(1);
    assert.equal(sys.timeScale, 1);
    rt.setSpeed(2);
    assert.equal(sys.timeScale, 2);

    let releaseSettings = null;
    new M.Shell({
      runtime: rt,
      onOpenSettings: () => new Promise(res => { releaseSettings = res; }),
      saveBridge: { getSlots: async () => [], getAutoSave: async () => null },
    });

    const settingsBtn = findAll(topbar, el => el.tagName === "BUTTON" && el.title === "设置")[0];
    assert.ok(settingsBtn, "topbar settings button mounted");
    settingsBtn.dispatch("click", {});
    await new Promise(r => setTimeout(r, 10));

    assert.equal(sys.timeScale, 0, "opening settings auto-pauses sys.timeScale to 0");
    assert.equal(rt.settings.speed, 2, "saved runtime speed remains 2 while auto-paused");
    assert.ok(clearedDirs >= 1, "clears held directional keys when auto-pausing");

    releaseSettings();
    await new Promise(r => setTimeout(r, 10));
    assert.equal(sys.timeScale, 2, "closing settings restores prior speed 2");

    // When manually paused (speed=0) beforehand, opening/closing settings stays paused at 0
    rt.setSpeed(0);
    settingsBtn.dispatch("click", {});
    await new Promise(r => setTimeout(r, 10));
    assert.equal(sys.timeScale, 0);
    releaseSettings();
    await new Promise(r => setTimeout(r, 10));
    assert.equal(sys.timeScale, 0, "stays paused when user had manually paused");
  });
});

await test("mountDomWorldChart preloads portSc seachip sheet", async () => {
  await withFakeDom(async ({ fakeBody, fakeDoc }) => {
    const st = new M.GameState();
    const codec = { decode: bytes => new TextDecoder().decode(Uint8Array.from(bytes)) };
    const loadedUrls = [];
    const container = fakeDoc.createElement("div");
    fakeBody.append(container);
    M.mountDomWorldChart(container, {
      state: st,
      codec,
      prefs: {},
      art: {
        baseUrl: "/assets/art",
        graphEntry: () => null,
        sheet: name => (name === "seachip" ? { cols: 16, tileW: 16, tileH: 16, w: 256, h: 128, count: 128 } : null),
        sheetUrl: name => `/assets/art/sheets/${name}.png`,
        getImage: () => null,
        loadImage: async url => { loadedUrls.push(url); return {}; },
      },
    });
    assert.ok(loadedUrls.includes("/assets/art/sheets/seachip.png"), `expected flattened seachip preload, got: ${loadedUrls.join(",")}`);
  });
});

await test("syncDomWorldHud shows port nation, build countdown, and gates support drawer on alert ports", async () => {
  await withFakeDom(async ({ fakeBody, fakeDoc, findAll }) => {
    const overlay = fakeDoc.createElement("div");
    overlay.id = "uw2-overlay";
    fakeBody.append(overlay);

    const st = new M.GameState();
    const m = st.model;
    const enc = s => Buffer.from(s, "utf8");
    const codec = { decode: b => Buffer.from(b).toString("utf8") };
    const nations = ["葡萄牙", "西班牙", "奥斯曼", "英格兰", "意大利", "荷兰"].map(enc);

    // 港口 0：西班牙同盟港，主角声望 40 (<80) -> 警戒港，不泄露支持度
    m.port(0).region = 1;
    m.portEconomy(0).setInfluence(1, 88);
    M.setPortBuildDays(m.portEconomy(0), 12);
    m.heroInfo().setCountryStanding(1, 40);
    m.globals.port = 0;

    const scene = {
      port: 0,
      needle: 0,
      nations,
      months: [enc("1月")],
      c: { state: st, rt: { year: 22, month: 0, day: 0, time: 24 }, codec, messageText: () => "伊比利亚", sys: {} },
    };

    M.syncDomWorldHud(scene, false);
    const trWrap = findAll(overlay, el => el.className?.includes("uw2-hud-tr-wrap"))[0];
    const trCard = findAll(trWrap, el => el.className?.includes("uw2-hud-card"))[0];
    assert.ok(trCard.innerHTML.includes("西班牙 · ⚠ 警戒"), "alert badge shown when standing < 80");
    assert.ok(trCard.innerHTML.includes("造船 剩12天"), "shipyard build countdown shown");
    assert.ok(!findAll(overlay, el => el.className?.includes("uw2-hud-sup-btn")).length, "support toggle hidden on alert port");
    assert.ok(trCard.innerHTML.includes("支持度需入旅馆打探"), "alert port hints visiting inn");

    // 提升西班牙声望至 90 (>=80) -> 解锁支持度折叠按钮并可展开
    m.heroInfo().setCountryStanding(1, 90);
    M.syncDomWorldHud(scene, false);
    const supBtn = findAll(overlay, el => el.className?.includes("uw2-hud-sup-btn"))[0];
    assert.ok(supBtn, "support toggle unlocked on friendly port");
    supBtn.dispatch("click", { stopPropagation() {} });
    const supGrid = findAll(overlay, el => el.className?.includes("uw2-hud-sup-grid"))[0];
    assert.ok(supGrid && supGrid.innerHTML.includes("88%"), "support percentage displayed after expanding drawer");
  });
});

await test("runDomTreasureChartModal uses pure seachip without world minimap, sea group, retro toggle, or out-of-bounds spoilers", async () => {
  await withFakeDom(async ({ fakeBody, findAll }) => {
    const st = new M.GameState();
    const m = st.model;
    const enc = s => Buffer.from(s, "utf8");
    const codec = { decode: b => Buffer.from(b).toString("utf8") };

    // 远在万里之外的已发现港 + 图框内未发现港 + 千里之外的我方舰队：均不得泄露任何提示
    M.writeCstrAtAddr(m, m.port(0).addr + 0x04, enc("里斯本"));
    m.port(0).x = 120;
    m.port(0).y = 120;
    m.port(0).region = 0x10;
    m.portEconomy(0).regionGroup = 0;

    M.writeCstrAtAddr(m, m.port(1).addr + 0x04, enc("隐秘港"));
    m.port(1).x = 602;
    m.port(1).y = 258;
    m.port(1).region = 0; // 未发现

    const fl = M.heroFleet(m);
    fl.x = 120;
    fl.y = 120;

    const loadedUrls = [];
    const art = {
      baseUrl: "/assets/art",
      sheet: () => ({ cols: 16, w: 128, h: 128, tileW: 8, tileH: 8, count: 256 }),
      sheetUrl: () => "/assets/art/sheets/seachip.png",
      getImage: () => null,
      loadImage: async url => {
        loadedUrls.push(url);
        return null;
      },
    };
    const wm = { decodeChart: (_st, _idx, _cell, buf) => buf.fill(0x41) };

    const closed = M.runDomTreasureChartModal({
      title: "古代秘宝图",
      x: 600,
      y: 260,
      art,
      wm,
      st: m.st,
      c: { state: st, codec, messageText: () => "伊比利亚" },
    });
    await new Promise(r => setTimeout(r, 10));

    assert.ok(loadedUrls.includes("/assets/art/sheets/seachip.png"), "treasure chart loads flattened seachip sheet");
    assert.ok(!loadedUrls.some(u => u.includes("g1_25")), "no global minimap spoiler loaded");

    const allText = findAll(fakeBody, el => Boolean(el.textContent)).map(el => el.textContent).join(" ");
    assert.ok(!allText.includes("里斯本") && !allText.includes("隐秘港") && !allText.includes("伊比利亚"), "does not spoil region or distant/undiscovered ports");
    assert.ok(!allText.includes("怀旧原版") && !allText.includes("高清海图"), "no retro/ toggle bar rendered");
    assert.ok(!allText.includes("图内已知港") && !allText.includes("我方舰队"), "omits legend when neither port nor fleet is inside the 48x48 box");

    const canvases = findAll(fakeBody, el => el.tagName === "CANVAS");
    assert.equal(canvases.length, 1, "renders pure single 48x48 treasure canvas");
    assert.ok(canvases[0].classList?.contains("uw2-treasure-canvas"), "uses treasure canvas class");

    findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "关闭")[0].dispatch("click", {});
    await closed;
  });
});

await test("Gaiden starvation bad ending (0x19 / noCrew) renders modern story card with GRAPH.DAT #0x3d like main campaign", async () => {
  await withFakeDom(async ({ fakeBody, findAll }) => {
    const endingData = JSON.parse(fs.readFileSync(path.join(ROOT, "web/assets/gaiden/data/ending_data.json"), "utf8"));
    const st = new M.GameState();
    st.setCampaign("gaiden");
    st.model.globals.hero = 0;

    const scr = {
      dirty: false,
      wideRenderer: null,
      wideDialog: null,
      wideOverlays: [],
      clear() {},
    };
    const palette = { ending: 0x19, async fadeBlack() {} };
    const playedGaidenSongs = [];
    const ctx = {
      state: st,
      codec: { decode: () => "" },
      rt: { year: 24, month: 3, day: 7 },
      gaidenAssets: { endingData },
      scr,
      sys: { _battleViewport: null },
      sfx: { off() {} },
      textOut: { puts() {} },
      palette,
      bgm: {
        playGaidenSong: s => playedGaidenSongs.push(s),
        fadeOut() {},
      },
      art: {
        baseUrl: "/assets/art",
        graphEntry: (f, idx) => (f === "GRAPH.DAT" && idx === 0x3d ? { path: "graph/g1_61.png" } : null),
      },
    };
    const ui = new M.GameUI(fakeBody, ctx);
    ctx.ui = ui;

    const clock = new M.GameClock(ctx);
    const endingDone = clock.ending(0x19);
    await new Promise(r => setTimeout(r, 10));

    assert.equal(playedGaidenSongs[0], 12, "plays Gaiden track 12");
    const imgs = findAll(fakeBody, el => el.tagName === "IMG");
    assert.ok(imgs.some(img => img.src?.includes("graph/g1_61.png")), "renders GRAPH.DAT #0x3d shipwreck art");
    const modalText = findAll(fakeBody, el => Boolean(el.textContent)).map(el => el.textContent).join(" ");
    assert.ok(modalText.includes("航海终结"), "shows 航海终结 title");
    assert.ok(modalText.includes("1525年4月8日") && modalText.includes("米兰达·贝尔蒂") && modalText.includes("丧失了所有水手"), "shows Gaiden noCrew Simplified Chinese text");

    const backBtn = findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "返回标题")[0];
    assert.ok(backBtn, "shows 返回标题 button");
    backBtn.dispatch("click", {});

    const res = await endingDone;
    assert.equal(res, true);
    assert.equal(palette.ending, 0);
  });
});

await testShipyardTrades(M, withFakeDom, test, gameCodec, gameNames);
await testSeaExploration({ M, test, withFakeDom, createHubHarness });

await test("Wharf dock disables equip without role>2 mate and Shipyard delivery preserves trade-in cargo/guns/crew", async () => {
  await withFakeDom(async ({ fakeBody, findAll }) => {
    const portData = gameAsset("data/port.json");
    const enc = s => gameCodec.encode(s);

    const st = new M.GameState();
    const m = st.model;
    // Initialize hero (slot 0) + 1 companion (person 10 with role=2, NOT free as mate)
    m.globals.hero = 0; m.globals.port = 0; m.globals.money = 100000;
    m.country(0).capitalPort = 0;
    m.person(0).role = 1; m.person(0).fleet = 0;
    for (let k = 0; k < M.GameConst.PARTY_SLOTS; k++) m.setPartyCrew(k, 0xff);
    m.setPartyCrew(0, 10); m.person(10).role = 2;

    M.writeCstrAtAddr(m, m.port(0).addr + 0x04, enc("里斯本"));
    M.writeCstrAtAddr(m, m.ship(0).addr, enc("旗艦"));
    M.writeCstrAtAddr(m, m.ship(2).addr, enc("保管船"));
    M.writeCstrAtAddr(m, m.ship(5).addr, enc("新造船"));

    const s0 = M.heroOrDockSlot(m, 0);
    s0.flags = M.ShipSlotFlag.ACTIVE; s0.ship = 0; s0.crew = 15; s0.guns = 5;
    m.crewSlot(0).morale = 73;
    m.ship(0).type = 0; m.ship(0).maxCrew = 20; m.ship(0).maxGuns = 10; m.ship(0).maxCargo = 50;
    m.crewSlot(0).captain = 0;
    m.crewSlot(0).water = 50; m.crewSlot(0).food = 50;
    m.crewSlot(0).setCargoGoods(0, 1); m.crewSlot(0).setCargoAmts(0, 10);

    const ds10 = M.heroOrDockSlot(m, 10);
    ds10.flags = M.ShipSlotFlag.ACTIVE; ds10.ship = 2; ds10.crew = 0;
    m.ship(2).type = 1; m.ship(2).maxCrew = 50;
    m.crewSlot(10).captain = 0 | 0x80;

    const c = {
      state: st,
      codec: gameCodec, names: gameNames,
      art: null,
      sys: { rng: { random: () => 0 } },
      rt: { year: 1522, month: 5, day: 1, time: 20 },
      scr: { wideRenderer() {}, viewW: 1280, viewH: 720 },
      menu: { rects: Array.from({ length: 20 }, () => ({})) },
      textOut: { puts() {}, putc() {} },
      printf() {}, message() {}, messageString: () => "", printfString: () => "", composeText: () => "",
      menuItems: () => Array.from({ length: 10 }, () => enc("項")),
      portAssets: { data: portData },
    };
    const b = new M.Buildings({ c, P: { data: portData }, panels() {}, seaPanel() {} });

    // 1) Wharf dock: person 10 has role=2 so no free captain -> 配备 must be disabled (not assign dock slot 10!)
    const pWharf = M.runDomWharfWorkbench(b);
    await new Promise(r => setTimeout(r, 10));
    findAll(fakeBody, el => el.classList?.contains("uw2-tab-btn"))[1].dispatch("click", {});
    await new Promise(r => setTimeout(r, 5));
    const takeBtn = findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "配备")[0];
    assert.equal(takeBtn.disabled, true, "配备 disabled when partyCrew lacks role>2 mate");
    findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "关闭")[0].dispatch("click", {});
    await pWharf;

    // 2) Shipyard 领取新船 with trade-in (remove mate -> needPickReplace=true, buildSlot 11 -> trade in slot 0)
    m.setPartyCrew(0, 0xff);
    ds10.flags = 0; ds10.ship = 0xff; m.crewSlot(10).captain = 0xff;
    b.freeSlots();
    const bs = c.persons[0];
    const sb = M.heroOrDockSlot(m, bs);
    sb.flags = M.ShipSlotFlag.BUILDING; sb.ship = 5; sb.maxDurability = 50; sb.durability = 50;
    m.ship(5).type = 1; m.ship(5).maxCrew = 40; m.ship(5).maxGuns = 20; m.ship(5).maxCargo = 100;
    m.shipType(0).price = 100; m.shipType(1).price = 200;
    m.crewSlot(bs).captain = 0 | 0x80;
    M.setPortBuildDays(m.portEconomy(0), 0);

    const pSy = M.runDomShipyardWorkbench(b);
    await new Promise(r => setTimeout(r, 10));
    findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "领取新船")[0].dispatch("click", {});
    await new Promise(r => setTimeout(r, 10));

    assert.equal(m.person(0).role, 1, "hero keeps flagship role=1 after trade-in delivery");
    assert.equal(M.heroOrDockSlot(m, 0).ship, 5, "new ship moved into slot 0");
    assert.equal(M.heroOrDockSlot(m, 0).guns, 5, "traded-in guns preserved");
    assert.equal(M.heroOrDockSlot(m, 0).crew, 15, "traded-in crew preserved");
    assert.equal(m.crewSlot(0).morale, 73, "the transferred crew brings its morale to the replacement hull");
    assert.equal(m.crewSlot(0).water, 50, "traded-in water preserved");
    assert.equal(m.crewSlot(0).food, 50, "traded-in food preserved");
    assert.equal(m.crewSlot(0).getCargoGoods(0), 1, "traded-in cargo item preserved");
    assert.equal(m.crewSlot(0).getCargoAmts(0), 10, "traded-in cargo qty preserved");

    findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "关闭")[0].dispatch("click", {});
    await pSy;
  });
});

await test("4K UI scale calculation, Electron/Web applyUiScale, and settings choice row", async () => {
  assert.equal(M.computeAutoUiScale(1920, 1080), 1, "1080p stays unscaled");
  assert.equal(M.computeAutoUiScale(1360, 820), 1, "default window stays unscaled");
  assert.equal(M.computeAutoUiScale(2560, 1440), 1.25, "1440p scales to 1.25x");
  assert.equal(M.computeAutoUiScale(3840, 2160), 1.9, "4K scales cleanly around 1.9x");
  assert.equal(M.resolveUiScaleFactor({ uiScale: "1.5" }, 1920, 1080), 1.5, "manual scale overrides auto");

  await withFakeDom(async ({ fakeWin, fakeDoc, fakeBody, findAll }) => {
    const props = new Map();
    const classes = new Set();
    fakeDoc.documentElement = {
      style: {
        setProperty: (k, v) => props.set(k, v),
        removeProperty: k => props.delete(k),
      },
      classList: {
        add: c => classes.add(c),
        remove: c => classes.delete(c),
        toggle: (c, f) => { if (f === undefined ? !classes.has(c) : f) classes.add(c); else classes.delete(c); },
      },
    };

    // Web path at 4K
    fakeWin.innerWidth = 3840;
    fakeWin.innerHeight = 2160;
    fakeWin.uw2App = undefined;
    const webScale = M.applyUiScale({ uiScale: "auto" });
    assert.equal(webScale, 1.9);
    assert.equal(props.get("--uw2-web-ui-scale"), "1.9");
    assert.equal(classes.has("uw2-web-scaled"), true);

    // Electron path uses unzoomed dimensions (prevents resize feedback loop)
    let curZoom = 1;
    fakeWin.uw2App = {
      getZoomFactor: () => curZoom,
      setZoomFactor: f => { curZoom = f; return f; },
    };
    const e1 = M.applyUiScale({ uiScale: "auto" });
    assert.equal(e1, 1.9);
    assert.equal(classes.has("uw2-web-scaled"), false);
    // Simulate Electron shrinking innerWidth/innerHeight by curZoom
    fakeWin.innerWidth = 3840 / curZoom;
    fakeWin.innerHeight = 2160 / curZoom;
    const e2 = M.applyUiScale({ uiScale: "auto" });
    assert.equal(e2, 1.9, "re-applying on zoomed resize preserves 1.9x without oscillation");
    assert.equal(classes.has("uw2-topbar-tight"), false, "4K effective width stays spacious");

    // Simulate 1360px window zoomed manually to 150% (effective width ~907px) -> activates tight topbar
    curZoom = 1;
    fakeWin.innerWidth = 1360;
    fakeWin.innerHeight = 820;
    const e150 = M.applyUiScale({ uiScale: "1.5" });
    assert.equal(e150, 1.5);
    assert.equal(classes.has("uw2-topbar-compact"), true, "1360px @ 150% activates compact topbar");
    assert.equal(classes.has("uw2-topbar-tight"), true, "1360px @ 150% activates tight topbar");

    // Settings choice row renders & updates, and omitting sliders hides range inputs & 操作与速度 heading
    let curChoice = "auto";
    const pSet = M.runDomSettingsModal({
      title: "设置",
      toggles: [{ label: "BGM", onText: "ON", offText: "OFF", get: () => true, toggle: () => {} }],
      choices: [{
        label: "界面缩放",
        options: M.UI_SCALE_OPTIONS,
        get: () => curChoice,
        set: v => { curChoice = v; },
      }],
    });
    await new Promise(r => setTimeout(r, 10));
    assert.equal(findAll(fakeBody, el => el.tagName === "INPUT" && el.type === "range").length, 0, "omitted sliders renders zero range inputs");
    assert.equal(findAll(fakeBody, el => el.classList?.contains("uw2-settings-heading") && el.textContent === "操作与速度").length, 0, "omitted sliders hides 操作与速度 heading");
    const btn150 = findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "150%")[0];
    assert.ok(btn150, "settings modal renders 150% scale button");
    btn150.dispatch("click", {});
    await new Promise(r => setTimeout(r, 5));
    assert.equal(curChoice, "1.5");
    assert.equal(btn150.classList.contains("active"), true);
    findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "关闭")[0].dispatch("click", {});
    await pSet;

    // runDomSettings renders 4 tabbed categories, switches panes, resets rules, and omits deprecated controls
    const testPrefs = {
      bgmPack: "ps1",
      uiScale: "auto",
      fixPirateChase: false,
      fixDelegateRoute: true,
      fixSupplyMorale: true,
      keepTabAlive: true,
      autoCheckUpdate: true,
      expeditionConsole: false,
    };
    const pModern = M.runDomSettings({
      prefs: testPrefs,
      state: { model: { globals: { options: 0, seaScroll: 5, seaSpeed: 5, weather: 0 } } },
      bgm: { song: 0xff, setPack: async () => {} },
    });
    await new Promise(r => setTimeout(r, 10));
    const navBtns = findAll(fakeBody, el => el.classList?.contains("uw2-settings-nav-btn"));
    assert.deepEqual(
      navBtns.map(b => b.dataset.tab),
      ["general", "rules", "assist", "about"],
      "runDomSettings renders 4 category tabs",
    );
    const panes = findAll(fakeBody, el => el.classList?.contains("uw2-settings-pane"));
    assert.equal(panes.find(p => p.dataset.tab === "general")?.hidden, false, "general pane active initially");
    assert.equal(panes.find(p => p.dataset.tab === "rules")?.hidden, true, "rules pane hidden initially");
    navBtns.find(b => b.dataset.tab === "rules")?.dispatch("click", {});
    assert.equal(panes.find(p => p.dataset.tab === "general")?.hidden, true, "general pane hides after switching tab");
    assert.equal(panes.find(p => p.dataset.tab === "rules")?.hidden, false, "rules pane becomes visible on click");

    const resetBtn = findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "恢复默认")[0];
    assert.ok(resetBtn, "rules pane exposes 恢复默认 button");
    resetBtn.dispatch("click", {});
    await new Promise(r => setTimeout(r, 5));
    assert.equal(testPrefs.fixPirateChase, true, "reset restores fixPirateChase=true");
    assert.equal(findAll(fakeBody, el => el.textContent === "原版扩展").length, 0);
    assert.equal(findAll(panes.find(p => p.dataset.tab === "rules"), el =>
      el.classList?.contains("uw2-settings-label")).length, 3, "only the three independent experience fixes remain");

    assert.equal(findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "完成").length, 0, "settings modal must not render redundant 完成 footer button");
    const headingsAndHints = findAll(fakeBody, el => el.classList?.contains("uw2-settings-heading") || el.classList?.contains("uw2-settings-hint")).map(el => el.textContent || "");
    for (const txt of headingsAndHints) {
      assert.equal(txt.includes("默认开启") || txt.includes("默认关闭"), false, `settings must not repeat 默认开启/默认关闭: ${txt}`);
    }

    const settingLabels = findAll(fakeBody, el => el.classList?.contains("uw2-settings-label")).map(el => el.textContent);
    for (const removed of ["动画效果", "背景音乐", "海上移动值", "海上速度"]) {
      assert.equal(settingLabels.includes(removed), false, `runDomSettings must omit deprecated setting ${removed}`);
    }
    assert.equal(findAll(fakeBody, el => el.classList?.contains("uw2-settings-heading") && el.textContent === "操作与速度").length, 0, "runDomSettings omits 操作与速度 heading");
    assert.equal(settingLabels.includes("音乐版本"), true, "runDomSettings keeps 音乐版本");
    assert.equal(settingLabels.includes("界面缩放"), true, "runDomSettings keeps 界面缩放");
    findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "关闭")[0].dispatch("click", {});
    await pModern;
  });
});

await test("editable input context menu offers 复制/粘贴/剪切/清空 and does not close modals", async () => {
  await withFakeDom(async ({ fakeWin, fakeBody, fakeDoc, findAll }) => {
    const dispatched = [];
    let closedByBackdrop = false;
    const h = M.createDomModal({
      title: "编辑测试",
      cancelable: true,
      onCancel: () => { closedByBackdrop = true; },
    });
    const inp = fakeDoc.createElement("input");
    inp.type = "text";
    inp.value = "里斯本";
    inp.selectionStart = 0;
    inp.selectionEnd = 3;
    inp.setSelectionRange = (s, e) => { inp.selectionStart = s; inp.selectionEnd = e; };
    inp.dispatchEvent = ev => { dispatched.push(ev.type); inp.dispatch(ev.type, ev); return true; };

    const range = fakeDoc.createElement("input");
    range.type = "range";
    range.value = "50";
    h.body.append(inp, range);

    assert.equal(M.findEditableTarget(inp), inp);
    assert.equal(M.findEditableTarget(range), null, "range slider is not an editable text box");

    // Backdrop right-click on input must NOT trigger modal close
    h.backdrop.dispatch("mousedown", { button: 2, target: inp, preventDefault() {}, stopPropagation() {} });
    h.backdrop.dispatch("contextmenu", { target: inp, preventDefault() {}, stopPropagation() {} });
    assert.equal(closedByBackdrop, false, "right-clicking inside input must not close modal");

    // Initialize global context menu and dispatch right-click on input
    M.initEditContextMenu();
    let prevented = false;
    let stopped = false;
    fakeWin.dispatch("contextmenu", {
      target: inp,
      clientX: 120,
      clientY: 160,
      preventDefault() { prevented = true; },
      stopPropagation() {},
      stopImmediatePropagation() { stopped = true; },
    });
    assert.equal(prevented, true);
    assert.equal(stopped, true);

    const items = findAll(fakeBody, el => el.classList?.contains("uw2-ctx-menu-item"));
    assert.deepEqual(items.map(b => b.textContent), ["复制", "粘贴", "剪切", "清空"]);

    // Click 复制 -> keeps value, populates clipboard
    await items[0].dispatch("click", { preventDefault() {}, stopPropagation() {} });
    assert.equal(inp.value, "里斯本");
    assert.equal(findAll(fakeBody, el => el.classList?.contains("uw2-ctx-menu")).length, 0, "menu closes after action");

    // Reopen and click 清空 -> clears value & emits input
    M.showEditContextMenu(inp, 100, 100);
    const itemsAfterCopy = findAll(fakeBody, el => el.classList?.contains("uw2-ctx-menu-item"));
    await itemsAfterCopy[3].dispatch("click", { preventDefault() {}, stopPropagation() {} });
    assert.equal(inp.value, "");
    assert.equal(dispatched.includes("input"), true);

    // Reopen and click 粘贴 -> restores copied text & emits input + change
    inp.selectionStart = 0;
    inp.selectionEnd = 0;
    M.showEditContextMenu(inp, 100, 100);
    const itemsBeforePaste = findAll(fakeBody, el => el.classList?.contains("uw2-ctx-menu-item"));
    await itemsBeforePaste[1].dispatch("click", { preventDefault() {}, stopPropagation() {} });
    assert.equal(inp.value, "里斯本");
    assert.equal(dispatched.includes("change"), true);

    // Reopen and click 剪切 -> clears selected value and preserves clipboard for subsequent paste
    inp.selectionStart = 0;
    inp.selectionEnd = 3;
    M.showEditContextMenu(inp, 100, 100);
    const itemsBeforeCut = findAll(fakeBody, el => el.classList?.contains("uw2-ctx-menu-item"));
    await itemsBeforeCut[2].dispatch("click", { preventDefault() {}, stopPropagation() {} });
    assert.equal(inp.value, "");

    M.showEditContextMenu(inp, 100, 100);
    await findAll(fakeBody, el => el.classList?.contains("uw2-ctx-menu-item"))[1].dispatch("click", { preventDefault() {}, stopPropagation() {} });
    assert.equal(inp.value, "里斯本");

    // Right-clicking non-editable body area still closes the modal
    h.backdrop.dispatch("mousedown", { button: 2, target: h.body, preventDefault() {}, stopPropagation() {} });
    h.backdrop.dispatch("contextmenu", { target: h.body, preventDefault() {}, stopPropagation() {} });
    assert.equal(closedByBackdrop, true, "right-clicking outside inputs still closes modal");
  });
});

await test("bindNumericDraftPair preserves empty/partial drafts on input and commits clamped value on blur/change", async () => {
  await withFakeDom(({ fakeDoc }) => {
    const numInput = fakeDoc.createElement("input");
    const rangeInput = fakeDoc.createElement("input");
    numInput.value = "50";
    rangeInput.value = "50";
    const changes = [];
    const setValue = M.bindNumericDraftPair({
      input: numInput,
      slider: rangeInput,
      min: 10,
      max: 500,
      fallback: 50,
      onChange(v) { changes.push(v); },
    });

    // Clearing the input with Backspace must not snap back to fallback/min while typing
    numInput.value = "";
    numInput.dispatch("input", {});
    assert.equal(numInput.value, "", "empty draft is preserved during input");
    assert.equal(changes.length, 0, "empty draft does not trigger onChange while typing");

    // Typing a partial below-min prefix like "1" (on the way to "120") must stay "1" in input
    numInput.value = "1";
    numInput.dispatch("input", {});
    assert.equal(numInput.value, "1", "below-min partial prefix is preserved in input during typing");
    assert.equal(rangeInput.value, "10", "slider tracks clamped value");

    // Typing an in-range value "120" updates slider & callback without clobbering input text
    numInput.value = "120";
    numInput.dispatch("input", {});
    assert.equal(numInput.value, "120");
    assert.equal(rangeInput.value, "120");
    assert.equal(changes[changes.length - 1], 120);

    // Out-of-range draft is clamped and written back on blur
    numInput.value = "5";
    numInput.dispatch("input", {});
    assert.equal(numInput.value, "5");
    numInput.dispatch("blur", {});
    assert.equal(numInput.value, "10", "blur commits clamped min back to input");
    assert.equal(rangeInput.value, "10");

    setValue(250);
    assert.equal(numInput.value, "250");
    assert.equal(rangeInput.value, "250");
  });
});

await test("createDomModal ignores Escape while IME composition is active", async () => {
  await withFakeDom(({ fakeWin, fakeDoc }) => {
    let closes = 0;
    const h = M.createDomModal({ title: "IME测试", cancelable: true, onCancel: () => { closes++; } });
    fakeWin.dispatch("keydown", { key: "Escape", isComposing: true, target: fakeDoc.body, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} });
    assert.equal(closes, 0, "Escape during IME composition must not close modal");
    fakeWin.dispatch("keydown", { key: "Escape", isComposing: false, target: fakeDoc.body, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} });
    assert.equal(closes, 1, "normal Escape closes modal");
    h.close();
  });
});

await test("All UI inputs & selects share unified .uw2-input stylesheet tokens without inline border/background hacks", () => {
  const cssPath = path.resolve(ROOT, "web/src/ui/theme.css");
  const css = fs.readFileSync(cssPath, "utf8");
  assert.match(css, /\.uw2-amount-input,\s*\n\.uw2-input\s*\{/, "amount and standard inputs share base rule");
  assert.match(css, /\.uw2-amount-input:focus,\s*\n\.uw2-input:focus\s*\{/, "amount and standard inputs share focus halo");
  const uiDir = path.resolve(ROOT, "web/src/ui");
  const walk = dir => {
    const out = [];
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) out.push(...walk(p));
      else if (ent.name.endsWith(".ts")) out.push(p);
    }
    return out;
  };
  const violations = [];
  for (const file of walk(uiDir)) {
    const src = fs.readFileSync(file, "utf8");
    const lines = src.split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (/(inp|Inp|sel|Sel|search|Search)\.style\.(cssText|border|background|padding)\s*=/.test(line)) {
        violations.push(`${path.relative(ROOT, file)}:${idx + 1}: ${line.trim()}`);
      }
    });
  }
  assert.deepEqual(violations, [], "no inline border/background/padding hacks on UI inputs or selects");
});

await test("Battle info modal shares uw2-info-hub styling, clean tab order, consistent naming, and zero filler prose", () => {
  const src = fs.readFileSync(path.resolve(ROOT, "web/src/ui/battle_hud.ts"), "utf8");
  assert.match(src, /classList\.add\("uw2-info-hub",\s*"uw2-battle-info"\)/, "reuses uw2-info-hub compact layout tokens");
  assert.match(src, /createScrollMemory\(h\.body\)/, "uses createScrollMemory for per-tab left & right pane scroll preservation");
  assert.match(src, /detail\.dataset\.uw2Scroll\s*=\s*"1"/, "marks battle info right detail pane for scroll memory capture");
  assert.doesNotMatch(src, /随行军官|点击船只展开详情|随舰队行动|我方船只/, "no non-UW2 officer titles, bloated help text, or inconsistent ship naming");
  const idxFleets = src.indexOf('["fleets", `参战舰队');
  const idxOwn = src.indexOf('["ships", `我方舰船');
  const idxEnemy = src.indexOf('["otherShips",');
  const idxCrew = src.indexOf('["crew", `航海士 / 提督');
  const idxOrders = src.indexOf('["orders", "作战一览"');
  assert.ok(
    idxFleets > 0 && idxFleets < idxOwn && idxOwn < idxEnemy && idxEnemy < idxCrew && idxCrew < idxOrders,
    "battle info tab order follows 参战舰队 -> 我方舰船 -> 敌方舰船 -> 航海士 / 提督 -> 作战一览",
  );
  const css = fs.readFileSync(path.resolve(ROOT, "web/src/ui/theme.css"), "utf8");
  assert.match(css, /\.uw2-info-hub\.uw2-battle-info\s+\.uw2-fleet-kpi-grid\s*\{[^}]*repeat\(3,\s*minmax\(0,\s*1fr\)\)/, "battle info fleet KPI uses 3x2 grid to avoid cell wrapping");
  assert.match(src, /const tabBar = infoEl\("div",\s*"uw2-modal-toolbar"\);\s*\n\s*h\.modal\.insertBefore\(tabBar,\s*h\.body\);/, "pins battle info tab bar in modal toolbar outside scrollable body");
  assert.match(src, /infoEl\("div",\s*"uw2-pane uw2-battle-info-detail"\)/, "gives battle info detail pane .uw2-pane for mobile sticky layout parity");
  assert.doesNotMatch(src, /scr\.layerCanvas|scr\.fbCanvas/, "removes DOS pixel canvas fallback from renderWideBattle");
  assert.match(css, /\.uw2-info-hub\.uw2-battle-info\s*>\s*\.uw2-modal-body\s*>\s*\.uw2-battle-info-split\.uw2-battle-info-orders\s*\{\s*grid-template-columns:\s*minmax\(0,\s*1fr\);/, "keeps 作战一览 single full-width column on mobile");
  assert.match(css, /\.uw2-battle-info\s+\.uw2-kv-label\s*\{[^}]*white-space:\s*nowrap;/, "prevents battle info KV labels from wrapping onto two lines");

  const battleSrc = fs.readFileSync(path.resolve(ROOT, "web/src/scenes/battle.ts"), "utf8");
  assert.match(battleSrc, /this\._camOverride\s*=\s*null/, "auto-resets panned camera when battle actions or pickCell run");
  assert.doesNotMatch(battleSrc, /infoShipMarked|markOthers|pickOther|enemyShipInfo|infoEnemyShip/, "removes legacy DOS viewport ship filter and battle info fallbacks");
  assert.match(battleSrc, /const otherShips = Array\.from\(this\.infoOtherShips\(\)\)\.filter\(/, "includes all alive non-hero ships regardless of viewport");
});

await test("Battle viewport fills left area uniformly, clamps map edges, and wires direct wingman orders & inline signal bar", () => {
  const vpWide = M.computeBattleViewport(1280, 720, { top: 0, right: 0, bottom: 0, left: 0 }, 772, 10, 10);
  assert.ok(vpWide.w > vpWide.coreW, "expands battlefield width beyond 416x400 core to fill left area");
  assert.equal(vpWide.x + vpWide.w, 760, "extends cleanly to 12px before HUD left edge");
  assert.ok(vpWide.camX >= 0 && vpWide.camX <= 0x34 - vpWide.visCols + 1e-6, "clamps camX inside 52-col map");
  assert.ok(vpWide.camY >= 0 && vpWide.camY <= 0x30 - vpWide.visRows + 1e-6, "clamps camY inside 48-row map");
  assert.ok(vpWide.coreX >= vpWide.x && vpWide.coreX + vpWide.coreW <= vpWide.x + vpWide.w + 1e-6, "keeps 13x12 core inside expanded viewport");

  const vpEdge = M.computeBattleViewport(1280, 720, { top: 0, right: 0, bottom: 0, left: 0 }, 772, 0, 0);
  assert.equal(vpEdge.camX, 0, "clamps camX cleanly at west map border");
  assert.equal(vpEdge.camY, 0, "clamps camY cleanly at north map border");

  assert.deepEqual(M.computeBattleMinimapCenter(0.5, 0.5), { cx: 26, cy: 24 }, "maps minimap center to 52x48 battle grid");
  assert.deepEqual(M.computeBattleMinimapCenter(-0.2, 1.5), { cx: 0, cy: 48 }, "clamps minimap coordinates to [0..52, 0..48]");
  const vpPan = M.computeBattleViewport(1280, 720, { top: 0, right: 0, bottom: 0, left: 0 }, 772, 0, 0, { cx: 48, cy: 44 });
  assert.ok(Math.abs(vpPan.camX - (0x34 - vpPan.visCols)) < 1e-6, "pans camera to southeast corner when minimap clicked");
  assert.ok(Math.abs(vpPan.camY - (0x30 - vpPan.visRows)) < 1e-6, "clamps panned camY at south map border");

  const vpUiScaled = M.computeBattleViewport(1280, 720, { top: 0, right: 0, bottom: 0, left: 0 }, 772, 10, 10, null, {
    cssH: 720,
    isCoarse: false,
    focusPos: [16, 16],
    uiScale: 1.5,
  });
  assert.ok(vpUiScaled.scale > vpWide.scale * 1.45, "scales left battlefield viewport with Settings UI scale");
  assert.ok(vpUiScaled.visRows < 9.0, "zoomed viewport shows fewer rows when UI scale > 1");

  const vpMobileBase = M.computeBattleViewport(960, 540, { top: 0, right: 0, bottom: 0, left: 0 }, 560, 10, 10);
  const vpMobileZoom = M.computeBattleViewport(960, 540, { top: 0, right: 0, bottom: 0, left: 0 }, 560, 10, 10, null, {
    cssH: 380,
    isCoarse: true,
    focusPos: [16, 16],
    uiScale: 1,
  });
  assert.ok(vpMobileZoom.scale > vpMobileBase.scale * 1.35, "boosts battlefield zoom on compact/mobile viewports");
  const mobileHexCss = 32 * vpMobileZoom.scale * (380 / 540);
  assert.ok(mobileHexCss >= 42, "keeps mobile hex tiles at least 42 CSS px for touch clarity");

  const hudSrc = fs.readFileSync(path.resolve(ROOT, "web/src/ui/battle_hud.ts"), "utf8");
  assert.match(hudSrc, /panBattleFromMinimap/, "supports clicking and dragging minimap to pan battlefield camera");
  assert.match(hudSrc, /resetBattleCamOverride/, "supports snapping camera back to active flagship");
  assert.match(hudSrc, /runDomBattleTurnPanel/, "exports inline turn panel with signal toggles & direct canvas click");
  assert.match(hudSrc, /\[0,\s*1,\s*2,\s*5,\s*6,\s*7\]/, "omits redundant 信号 and 作战 buttons from 2x3 turn command grid");
  assert.match(hudSrc, /全舰信号/, "renders inline fleet signal toggles on main turn card");
  assert.match(hudSrc, /hitTestBattleShip/, "supports universal canvas hit-testing across flagship, wingmen, and enemy/ally ships");
  assert.match(hudSrc, /uw2-battle-hover-card/, "mounts floating bottom-left hover quick-inspect card");
  assert.match(hudSrc, /uw2-battle-order-stats/, "embeds compact ship status summary inside wingman orders card");
  assert.match(hudSrc, /detailBtn\.textContent\s*=\s*"详情"/, "provides 详情 button in wingman orders card to jump to battle info");
  assert.match(hudSrc, /entry\.shipPtr/, "supports deep-linking runDomBattleInfoModal directly to clicked shipPtr");
  assert.match(hudSrc, /root\.style\.display\s*=\s*""/, "clears inline display on battle HUD root so mobile CSS grid takes effect");
  assert.match(hudSrc, /uw2-battle-seg-group/, "renders segmented strategy & tactic controls in ship orders panel");

  const cssSrc = fs.readFileSync(path.resolve(ROOT, "web/src/ui/theme.css"), "utf8");
  assert.match(cssSrc, /\.uw2-battle-mini-card\s*\{[^}]*grid-column:\s*2;\s*grid-row:\s*1;/, "places mobile battle minimap in top-right grid cell beside flagship status");
  assert.match(cssSrc, /html\.uw2-web-scaled\s+\.uw2-battle-hover-card\s*\{\s*zoom:\s*var\(--uw2-web-ui-scale\)/, "scales bottom-left hover card with Settings UI scale");

  const inputSrc = fs.readFileSync(path.resolve(ROOT, "web/src/app/input.ts"), "utf8");
  assert.match(inputSrc, /bv\.coreX\s*\?\?\s*bv\.x/, "maps mouse coordinates relative to coreX/coreY inside expanded battle viewport");

  const battleSrc = fs.readFileSync(path.resolve(ROOT, "web/src/scenes/battle.ts"), "utf8");
  assert.match(battleSrc, /this\._camOverride\s*=\s*null/, "auto-resets panned camera when battle actions or pickCell run");
  assert.match(battleSrc, /runBattleTurnMenu/, "routes playerTurn through IGameUI.workbenches.runBattleTurnMenu");
  assert.match(battleSrc, /res\?\.inspectShipPtr/, "handles canvas click ship inspection directly in Battle.playerTurn");
});

await test("runDomBattleTurnPanel handles touch pointer taps on canvas ships without synthesized click", async () => {
  await withFakeDom(async ({ fakeDoc, fakeBody }) => {
    const origCreate = fakeDoc.createElement.bind(fakeDoc);
    fakeDoc.createElement = tag => {
      const el = origCreate(tag);
      if (String(tag).toLowerCase() === "canvas") el.getContext = () => null;
      return el;
    };
    const overlay = fakeDoc.createElement("div");
    overlay.id = "uw2-overlay";
    fakeBody.appendChild(overlay);

    const canvas = fakeDoc.createElement("canvas");
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1280, height: 720, right: 1280, bottom: 720 });
    const vp = { x: 20, y: 10, w: 728, h: 700, srcW: 416, srcH: 400, coreX: 20, coreY: 10, coreW: 728, coreH: 700, scale: 1.75 };

    const st = new M.GameState();
    const m = st.model;
    const s0 = M.heroOrDockSlot(m, 0);
    s0.durability = 50;
    const s1 = M.heroOrDockSlot(m, 1);
    s1.durability = 50;
    const se = M.fleetShipSlot(m.fleet(1), 0);
    se.durability = 40;
    const slot0Addr = s0.addr;
    const slot1Addr = s1.addr;
    const enemySlotAddr = se.addr;

    // Ships memory layout: 0x97e0 own list (flagship 0x9100 -> wingman 0x9120), 0x97e8 enemy list (0x9200)
    const u8 = new Map([[0x9bef, 0], [0x9bf0, 0]]);
    const u16 = new Map([
      [0x9bc0, 0x97e0],
      [0x9bc2, 0x9100],
      [0x9d3e, 1],
      [0x97e0, 0x9100],
      [0x97e8, 0x9200],
      [0x9100 + 2, slot0Addr], [0x9100 + 8, 0x9120],
      [0x9120 + 2, slot1Addr], [0x9120 + 8, 0],
      [0x9200 + 2, enemySlotAddr], [0x9200 + 8, 0],
    ]);
    const positions = new Map([[0x9100, [5, 5]], [0x9120, [7, 5]], [0x9200, [9, 6]]]);
    const battle = {
      m,
      u8: addr => u8.get(addr) ?? 0,
      u16: addr => u16.get(addr) ?? 0,
      set8: (addr, v) => u8.set(addr, v),
      pos: ptr => positions.get(ptr) ?? [0, 0],
      alive: () => true,
      c: { scr: { canvas, viewW: 1280, viewH: 720, dirty: false }, sys: { _battleViewport: vp } },
    };

    const [wingX, wingY] = M.battleHexCenter(7, 5, 0, 0, vp, vp.scale);
    const [enemyX, enemyY] = M.battleHexCenter(9, 6, 0, 0, vp, vp.scale);

    // 1. Drag > 14px should NOT pick wingman
    const p1 = M.runDomBattleTurnPanel(battle, ["移动", "攻击", "情报", "信号", "作战", "停船", "随身物", "撤离"], 0);
    canvas.dispatch("pointerdown", { pointerType: "touch", pointerId: 1, clientX: wingX, clientY: wingY, preventDefault() {}, stopPropagation() {} });
    canvas.dispatch("pointermove", { pointerType: "touch", pointerId: 1, clientX: wingX + 20, clientY: wingY, preventDefault() {}, stopPropagation() {} });
    canvas.dispatch("pointerup", { pointerType: "touch", pointerId: 1, clientX: wingX + 20, clientY: wingY, preventDefault() {}, stopPropagation() {} });

    // 2. Clean tap on wingman (pointerup without click event) picks subordinate shipPtr
    canvas.dispatch("pointerdown", { pointerType: "touch", pointerId: 2, clientX: wingX + 2, clientY: wingY + 2, preventDefault() {}, stopPropagation() {} });
    canvas.dispatch("pointerup", { pointerType: "touch", pointerId: 2, clientX: wingX + 2, clientY: wingY + 2, preventDefault() {}, stopPropagation() {} });
    const resWing = await p1;
    assert.deepEqual(resWing, { cmd: -1, shipPtr: 0x9120 }, "touch tap on wingman opens subordinate orders without click");

    // 3. Clean tap on enemy ship picks inspectShipPtr
    const p2 = M.runDomBattleTurnPanel(battle, ["移动", "攻击", "情报", "信号", "作战", "停船", "随身物", "撤离"], 0);
    canvas.dispatch("pointerdown", { pointerType: "touch", pointerId: 3, clientX: enemyX, clientY: enemyY, preventDefault() {}, stopPropagation() {} });
    canvas.dispatch("pointerup", { pointerType: "touch", pointerId: 3, clientX: enemyX, clientY: enemyY, preventDefault() {}, stopPropagation() {} });
    const resEnemy = await p2;
    assert.deepEqual(resEnemy, { cmd: -1, inspectShipPtr: 0x9200 }, "touch tap on enemy ship opens inspect modal without click");

    // 4. Camera focus stays anchored on player flagship even while AI turn steps 0x9bc2 onto enemy/wingman ships
    u16.set(0x97e0 + 4, 0x1000);
    u16.set(0x97e8 + 4, 0x2000);
    battle.heroFleet = 0x1000;
    u16.set(0x9bc2, 0x9200);
    assert.deepEqual(M.resolveBattleFocusPos(battle), [5, 5], "AI enemy turn must not snap mobile camera onto enemy ship");
    u16.set(0x9bc2, 0x9120);
    assert.deepEqual(M.resolveBattleFocusPos(battle), [5, 5], "AI wingman turn keeps mobile camera anchored on player flagship");
    battle._selectedShip = 0x9120;
    assert.deepEqual(M.resolveBattleFocusPos(battle), [7, 5], "explicitly selected wingman orders focuses that wingman");
  });
});

await test("runDomBattleCaptureModal unifies preview, custom ship naming, and batch pick within uw2-info-hub layout", async () => {
  await withFakeDom(async ({ fakeDoc, fakeBody, findAll }) => {
    const enc = s => new TextEncoder().encode(s);
    const codec = { decode: b => new TextDecoder().decode(b) };
    const st = new M.GameState();
    const m = st.model;

    // Prepare captain person 10 & 11
    M.writeCstrAtAddr(m, m.person(10).addr + 0x06, enc("亚历山大"));
    M.writeCstrAtAddr(m, m.person(11).addr + 0x06, enc("奥托"));

    // Setup 3 captured ship slots on enemy fleet (fleet 1 slots 0,1,2)
    const cannons = [enc("无"), enc("加农炮")];
    const sA = M.fleetShipSlot(m.fleet(1), 0); // Damaged
    sA.ship = 20; sA.durability = 30; sA.maxDurability = 90; sA.crew = 100; sA.guns = 20; sA.turn = 60; sA.propulsion = 60; sA.flags = 0x11;
    const sB = M.fleetShipSlot(m.fleet(1), 1); // Best (full HP + 50 guns)
    sB.ship = 21; sB.durability = 90; sB.maxDurability = 90; sB.crew = 320; sB.guns = 50; sB.turn = 70; sB.propulsion = 70; sB.flags = 0x11;
    const sC = M.fleetShipSlot(m.fleet(1), 2); // Medium
    sC.ship = 22; sC.durability = 75; sC.maxDurability = 90; sC.crew = 200; sC.guns = 30; sC.turn = 65; sC.propulsion = 65; sC.flags = 0x11;

    M.writeCstrAtAddr(m, m.ship(20).addr, enc("劣损炮舰")); m.ship(20).type = 5; m.ship(20).maxCrew = 320; m.ship(20).maxGuns = 50; m.ship(20).maxCargo = 400;
    M.writeCstrAtAddr(m, m.ship(21).addr, enc("完好炮舰")); m.ship(21).type = 5; m.ship(21).maxCrew = 320; m.ship(21).maxGuns = 50; m.ship(21).maxCargo = 400;
    M.writeCstrAtAddr(m, m.ship(22).addr, enc("中等炮舰")); m.ship(22).type = 5; m.ship(22).maxCrew = 320; m.ship(22).maxGuns = 50; m.ship(22).maxCargo = 400;
    M.writeCstrAtAddr(m, m.ship(5 + 0x28).addr, enc("威尼斯炮舰"));
    m.shipType(5).minCrew = 15; m.shipType(5).turn = 70; m.shipType(5).propulsion = 70;

    const battle = {
      m,
      c: { codec, art: { shipUrl: () => "/assets/art/ships/ship_05.png" } },
      sea: { commandsObj: () => ({ T: { cannons } }) },
    };

    const pDone = M.runDomBattleCaptureModal(battle, {
      count: 3,
      left: 2,
      slots: [sA.addr, sB.addr, sC.addr],
      captains: [10, 11],
    });
    await new Promise(r => setTimeout(r, 10));

    const modal = findAll(fakeBody, el => el.classList?.contains("uw2-modal"))[0];
    assert.ok(modal.classList.contains("uw2-info-hub") && modal.classList.contains("uw2-battle-info"), "reuses uw2-info-hub uw2-battle-info layout classes");

    // Sorted best-first: 完好炮舰 (origIdx 1) should be first & focused
    const rows = findAll(modal, el => el.classList?.contains("uw2-row-card"));
    assert.equal(rows.length, 3);
    assert.ok(rows[0].children[0].children[0].children[0].textContent.includes("完好炮舰"), "sorts highest-condition ship first");

    // Rename focused ship inline & verify title updates in place without rebuilding detail
    const nameInp = findAll(modal, el => el.tagName === "INPUT")[0];
    nameInp.value = "旗舰一号";
    nameInp.dispatch("input", {});
    assert.equal(rows[0].children[0].children[0].children[0].textContent, "旗舰一号", "updates list card title in place on input");
    assert.equal(findAll(modal, el => el.tagName === "INPUT")[0], nameInp, "preserves input element instance for IME safety");

    // Auto-pick best 2 (maxPick=2 -> origIdx 1 and 2)
    const autoBtn = findAll(modal, el => el.tagName === "BUTTON" && el.textContent === "择优全选")[0];
    autoBtn.dispatch("click", {});

    const confirmBtn = findAll(modal, el => el.tagName === "BUTTON" && el.textContent.startsWith("确认收编"))[0];
    assert.equal(confirmBtn.textContent, "确认收编 (2)");
    assert.equal(confirmBtn.disabled, false);
    confirmBtn.dispatch("click", {});

    const picks = await pDone;
    assert.equal(picks.length, 2, "returns 2 batch picks");
    assert.equal(picks[0].index, 1, "maps sorted selection back to original slot index 1");
    assert.equal(picks[1].index, 2, "second pick maps to original slot index 2");
    assert.equal(new TextDecoder().decode(picks[0].nameBytes), "\x7F旗舰一号\x7F", "includes framed custom UTF-8 ship name bytes");
    assert.equal(picks[1].nameBytes, undefined, "keeps default name undefined when unedited");
  });
});

await test("Modern ship-name editor uses its dialog directly and preserves a canceled name", () => withFakeDom(async ({ fakeBody }) => {
  const state = new M.GameState();
  const codec = new M.TextCodec(JSON.parse(fs.readFileSync(path.join(ROOT, "web/assets/font/charmap.json"), "utf8")));
  const ship = state.model.ship(0);
  M.writeCstrAtAddr(state.model, ship.addr, codec.encode("舊船"));
  const ui = new M.GameUI(fakeBody, { state, codec });
  const editor = ui.primitives.createNameInput();
  editor.prompt(2, 7);
  ui.inputName = async ({ title, defaultValue, maxBytes, encode }) => {
    assert.deepEqual([title, defaultValue, maxBytes], ["请输入船名", "旧船", 14]);
    return { status: 1, bytes: encode("新船") };
  };
  assert.equal(await editor.run(ship.addr, 7), 1);
  assert.equal(M.toSimp(codec.decode(ship.nameBytes)).replace(/\{00\}/g, ""), "新船");
  const original = ship.nameBytes.slice();
  ui.inputName = async () => ({ status: 2 });
  assert.equal(await editor.run(ship.addr, 7), 2);
  assert.deepEqual(ship.nameBytes, original);
}));

await test("Building distribution forwards cargo and Commands.winE2 opens one window layer", async () => {
  assert.equal(typeof M.Buildings.prototype.distribute, "function", "distribute is installed on Buildings.prototype");
  assert.equal(typeof M.Commands.prototype.winE2, "function", "winE2 exists on Commands.prototype");
  let winOpens = 0;
  M.Commands.prototype.winE2.call({ c: { win: { open: () => { winOpens++; } } } });
  assert.equal(winOpens, 1);
  let captured = null;
  const fakeB = {
    ui: {
      workbenches: {
        runLeftovers: async (self, lg, la) => {
          captured = { self, lg, la };
          return "ok";
        },
      },
    },
  };
  const res = await M.Buildings.prototype.distribute.call(fakeB, [0x80, 0x81], [12, 8]);
  assert.equal(res, "ok");
  assert.deepEqual(captured.lg, [0x80, 0x81]);
  assert.deepEqual(captured.la, [12, 8]);
  assert.equal(captured.self, fakeB);
});

await test("ItemShop renders Buy/Sell and formats prices without a legacy data file", async () => {
  await withFakeDom(async ({ fakeBody, findAll }) => {
    const st = new M.GameState();
    const m = st.model;
    m.globals.port = 0;
    m.globals.money = 5000;
    const enc = s => gameCodec.encode(s);
    M.writeCstrAtAddr(m, m.port(0).nameAddr ?? (m.port(0).addr + 0x04), enc("里斯本"));

    const itShop = m.item(1);
    M.writeCstrAtAddr(m, itShop.nameAddr ?? itShop.addr, enc("西洋劍"));
    itShop.priceDiv100 = 10;
    itShop.power = 15;
    itShop.kindFlags = 1;
    m.portEconomy(0).setShopItems(0, 1);

    const itInv = m.item(2);
    M.writeCstrAtAddr(m, itInv.nameAddr ?? itInv.addr, enc("短劍"));
    itInv.priceDiv100 = 6;
    itInv.power = 8;
    itInv.kindFlags = 1;
    m.setInventory(0, 2);

    let afterCalls = 0;
    const c = {
      state: st,
      rt: { time: 10 },
      codec: gameCodec, names: gameNames,
      art: null,
      sys: { rng: { random: () => 0 } },
      persons: new Array(0x50).fill(0),
      menuItems: () => [enc("D"), enc("C"), enc("B"), enc("A"), enc("S")],
      message: (id) => { c.textOut.puts(`msg:${id}`); },
      printf: (fmt, val) => { assert.equal(fmt, "%ld"); c.textOut.puts(` ${val}`); },
      messageString: (id) => `msg:${id}`,
      composeText: build => {
        let s = "";
        build({ message: id => { s += `msg:${id}`; }, printf: (fmt, val) => { assert.equal(fmt, "%ld"); s += ` ${val}`; }, puts: () => {} });
        return s;
      },
      textOut: { putc() {}, puts() {} },
    };
    const b = {
      c,
      st,
      m,
      port: 0,
      get money() { return m.globals.money; },
      set money(v) { m.globals.money = v; },
      p: { P: { data: {} }, panels() {} },
      BG: { itemTypes: [enc("武器"), enc("武器")] },
      itemInfoLines: () => ["西洋剑"],
      setPersons: (L) => { for (let i = 0; i < L.length; i++) c.persons[i] = L[i]; },
      after: () => { afterCalls++; },
    };

    const shop = new M.ItemShop(b);

    const p = M.runDomItemShopWorkbench(shop);
    const modal = findAll(fakeBody, el => el.classList?.contains("uw2-modal"))[0];
    assert.ok(modal, "itemshop modal mounted");

    const splitBuy = findAll(modal, el => el.classList?.contains("uw2-split"));
    assert.equal(splitBuy.length, 1, "itemshop body is populated with .uw2-split (not empty)");
    assert.ok(findAll(modal, el => el.classList?.contains("uw2-row-card")).length >= 1, "buy tab lists shop items");
    assert.ok(findAll(modal, el => el.classList?.contains("uw2-speech-box")).length === 1, "buy tab renders speech box");

    // Switch to Sell tab
    const sellTab = findAll(modal, el => el.tagName === "BUTTON" && el.textContent === "卖出")[0];
    assert.ok(sellTab, "sell tab button exists");
    sellTab.dispatch("click", {});
    assert.ok(findAll(modal, el => el.classList?.contains("uw2-row-card")).length >= 1, "sell tab lists inventory items");
    assert.ok(findAll(modal, el => el.classList?.contains("uw2-speech-box")).length === 1, "sell tab renders speech box");

    // Close modal & ensure Promise resolves cleanly and calls b.after()
    const closeBtn = findAll(modal, el => el.tagName === "BUTTON" && el.textContent === "关闭")[0];
    assert.ok(closeBtn, "close button exists");
    closeBtn.dispatch("click", {});
    await p;
    assert.equal(afterCalls, 1, "b.after() called once on close");
  });
});

await test("Title warmup 100% status auto-hides even when warmup finishes before runDomTitleMenu mounts", async () => {
  await withFakeDom(async ({ fakeWin, fakeBody, fakeDoc, findAll }) => {
    const origSetTimeout = fakeWin.setTimeout;
    const origClearTimeout = fakeWin.clearTimeout;
    const origImage = globalThis.Image;
    const origRaf = globalThis.requestAnimationFrame;
    const origCancelRaf = globalThis.cancelAnimationFrame;
    const origCreateElement = fakeDoc.createElement.bind(fakeDoc);

    let nextTimerId = 1;
    const timers = new Map();
    const rafQueue = [];
    fakeWin.setTimeout = (fn, ms) => {
      const id = nextTimerId++;
      timers.set(id, { fn, ms });
      return id;
    };
    fakeWin.clearTimeout = (id) => {
      timers.delete(id);
    };
    globalThis.Image = class { constructor() { this.src = ""; } };
    globalThis.requestAnimationFrame = (cb) => { rafQueue.push(cb); return rafQueue.length; };
    globalThis.cancelAnimationFrame = () => {};
    fakeDoc.createElement = (tag) => {
      const el = origCreateElement(tag);
      if (tag === "canvas") {
        el.getContext = () => null;
      } else if (tag === "div") {
        const labelEl = origCreateElement("span");
        const pctEl = origCreateElement("span");
        const barEl = origCreateElement("div");
        const origQs = el.querySelector.bind(el);
        el.querySelector = (sel) => {
          if (sel === ".uw2-title-warmup-label") return labelEl;
          if (sel === ".uw2-title-warmup-pct") return pctEl;
          if (sel === ".uw2-title-warmup-bar") return barEl;
          return origQs(sel);
        };
      }
      return el;
    };

    try {
      // Simulate warmup completing BEFORE runDomTitleMenu() mounts
      M.setDomTitleWarmupStatus({
        active: true,
        done: true,
        progress: 1,
        label: "着色器与材质已就绪",
      });
      assert.equal(timers.size, 1, "1400ms hide timer scheduled before title mount");

      const menuPromise = M.runDomTitleMenu(["新游戏"]);
      const warmupEl = findAll(fakeBody, el => el.classList?.contains("uw2-title-warmup"))[0];
      assert.ok(warmupEl, "warmup pill mounted");
      assert.ok(warmupEl.classList.contains("visible"), "warmup pill initially visible");
      assert.ok(warmupEl.classList.contains("done"), "warmup pill initially marked done");
      assert.equal(timers.size, 1, "1400ms hide timer NOT dropped during initial title mount");

      // Fire the scheduled 1400ms timer callback
      const [{ fn }] = [...timers.values()];
      timers.clear();
      fn();
      assert.equal(warmupEl.classList.contains("visible"), false, "warmup pill hides after 1400ms timer fires");
      assert.equal(warmupEl.classList.contains("done"), false, "warmup pill clears done state");

      const pFade = M.fadeOutDomTitleScreen();
      while (rafQueue.length) rafQueue.shift()(0);
      await pFade;
      void menuPromise;
    } finally {
      M.setDomTitleWarmupStatus(null);
      fakeWin.setTimeout = origSetTimeout;
      fakeWin.clearTimeout = origClearTimeout;
      if (origImage) globalThis.Image = origImage; else delete globalThis.Image;
      if (origRaf) globalThis.requestAnimationFrame = origRaf; else delete globalThis.requestAnimationFrame;
      if (origCancelRaf) globalThis.cancelAnimationFrame = origCancelRaf; else delete globalThis.cancelAnimationFrame;
    }
  });
});

await test("PortScene.tryEnter steps hero out of closed doorway in ports while preserving classic behavior", async () => {
  const makePortScene = (solidMap) => {
    const st = new M.GameState();
    st.model.globals.port = 1;
    const closedCalls = [];
    const scene = Object.create(M.PortScene.prototype);
    scene.c = {
      state: st,
      rt: { time: 0x20 },
      sys: { setCursorShape() {} },
      scr: { dirty: false },
    };
    scene.P = {};
    scene.door = new Uint8Array(24);
    scene.door[11 * 2] = 58;
    scene.door[11 * 2 + 1] = 52;
    scene.solidMap = solidMap;
    scene.vx = 46;
    scene.vy = 39;
    scene.hx = 58 - 46;
    scene.hy = (solidMap ? 51 : 52) - 39;
    scene.cursor = 0;
    scene.bdba = 0;
    scene.drawMap = () => {};
    scene.drawHero = (_hx, _hy, dir) => { scene._lastDir = dir; };
    scene.closed = async (k) => {
      closedCalls.push({ k, wy: scene.vy + scene.hy, dir: scene._lastDir });
    };
    return { scene, closedCalls };
  };

  const solidMap = new Uint8Array(96 * 96);
  const portSc = makePortScene(solidMap);
  const rHd = await portSc.scene.tryEnter();
  assert.equal(rHd, 0);
  assert.equal(portSc.scene.vx + portSc.scene.hx, 58);
  assert.equal(portSc.scene.vy + portSc.scene.hy, 52, "hero steps back outside doorway onto y=52");
  assert.equal(portSc.closedCalls[0].wy, 52, "stepped out before closed dialog");
  assert.equal(portSc.closedCalls[0].dir, 0, "hero faces up toward closed door");

  const cl = makePortScene(null);
  const rCl = await cl.scene.tryEnter();
  assert.equal(rCl, 0);
  assert.equal(cl.scene.vy + cl.scene.hy, 52, "classic mode preserves original coordinates");
});

await test("Duel HUD renders plaques/tug-of-war/ticker, cleans move cards with weapon affinity, and draws background without legacy deck slab", async () => {
  await withFakeDom(async ({ fakeDoc, fakeWin, fakeBody, findAll }) => {
    const overlay = fakeDoc.createElement("div");
    overlay.id = "uw2-overlay";
    fakeBody.appendChild(overlay);
    const origGetEl = fakeDoc.getElementById;
    fakeDoc.getElementById = id => (id === "uw2-overlay" ? overlay : origGetEl.call(fakeDoc, id));

    const st = new M.GameState();
    const m = st.model;
    const enc = s => new TextEncoder().encode(s);
    const codec = { decode: b => Buffer.from(b).toString("utf8").replace(/\0.*$/, "") };
    M.writeCstrAtAddr(m, m.person(0).addr + 0x05, enc("约翰"));
    M.writeCstrAtAddr(m, m.person(32).addr + 0x05, enc("丹尼尔"));
    const itemNames = new Map([[11, enc("弯刀")], [15, enc("佩剑")], [17, enc("皮甲")], [18, enc("短甲")], [19, enc("锁子甲")]]);
    const W = new Uint8Array(0x10000);
    const set8 = (a, v) => { W[a & 0xffff] = v & 0xff; };
    const set16 = (a, v) => { set8(a, v & 0xff); set8(a + 1, (v >> 8) & 0xff); };
    set16(0x9d44, m.person(0).addr);
    set16(0x9d46, m.person(32).addr);
    set16(0x9d48, 0);
    set8(0x9c2a, 120);
    set8(0xa01e, 15);
    set8(0xa01f, 18);
    set8(0xa020, 1); // weaponKind = 1 -> matches move 0
    set8(0xa025, 11);
    set8(0xa026, 17);

    const drawCalls = [];
    const largeBgImg = { naturalWidth: 1440, naturalHeight: 528 };
    const legacyDeckImg = { naturalWidth: 384, naturalHeight: 120 };
    const art = {
      baseUrl: "./assets/art",
      manifest: { duel: {} },
      backgroundUrl: name => (name === "duel_bg" ? "./assets/art/backgrounds/duel_sea.png" : null),
      duelDeckUrl: () => "./assets/art/duel/deck_sea.png",
      getImage: url => (url.includes("duel_sea.png") ? largeBgImg : url.includes("deck_sea.png") ? legacyDeckImg : null),
      portraitUrl: () => null,
    };

    const duel = {
      c: { art, codec, state: st },
      st,
      m,
      h: 0,
      active: true,
      roundNum: 3,
      phase: "attack",
      lastEvent: { seq: 1, kind: "hit", targetSide: 0, dmg: 28, text: "一击命中！造成 28 点伤害", at: 1e15 },
      curAction: [0, 0],
      viewState: { mode: "frame", L: 5, a: 0, b: 0, dxA: -1, dyA: 0, dxB: 1, dyB: 0 },
      u8: a => W[a & 0xffff],
      u16: a => W[a & 0xffff] | (W[(a + 1) & 0xffff] << 8),
      itemName: n => itemNames.get(n) ?? enc("无"),
      duelBgMode: () => "sea",
      isAtSea: () => true,
      weaponKind: () => W[0xa020],
    };

    const ctx2d = {
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      font: "",
      textAlign: "",
      textBaseline: "",
      globalAlpha: 1,
      imageSmoothingEnabled: false,
      save() {},
      restore() {},
      beginPath() {},
      ellipse() {},
      arc() {},
      fill() {},
      fillRect() {},
      strokeText() {},
      fillText() {},
      createLinearGradient: () => ({ addColorStop() {} }),
      createRadialGradient: () => ({ addColorStop() {} }),
      drawImage(img) { drawCalls.push(img); },
    };

    M.renderWideDuel(ctx2d, { viewW: 1280, viewH: 720 }, duel);
    assert.ok(drawCalls.includes(largeBgImg), "draws duel_sea background");
    assert.equal(drawCalls.includes(legacyDeckImg), false, "does not stamp legacy 16-color deck slab over background");

    const topEl = findAll(overlay, el => el.className === "uw2-duel-top")[0];
    assert.ok(topEl._innerHTML.includes("第 3 回合"), "renders compact round crest");
    assert.ok(topEl._innerHTML.includes("uw2-duel-tug-enemy") && topEl._innerHTML.includes("uw2-duel-tug-hero"), "renders tug-of-war bar");
    const botEl = findAll(overlay, el => el.className.includes("uw2-duel-bot"))[0];
    assert.equal(botEl.style.display, "none", "hides bottom bar when not picking");

    // Armor change triggers top bar re-render
    set8(0xa01f, 19);
    M.syncDomDuelHud(duel);
    assert.ok(topEl._innerHTML.includes("锁子甲"), "refreshes armor label");

    // The same fixed labels are used for both campaigns, without decoding assets.
    const movePromise = M.runDomDuelMove(true);
    assert.equal(botEl.style.display, "flex");
    assert.ok(!botEl._innerHTML.includes("选招") && !botEl._innerHTML.includes("低耗势"), "zero filler prose");
    const moveBtns = findAll(overlay, el => el.className.includes("uw2-duel-move-card"));
    assert.equal(moveBtns.length, 3);
    assert.deepEqual(moveBtns.map(btn => btn._innerHTML.match(/uw2-duel-move-name">([^<]+)/)?.[1]), ["劈刺", "横斩", "力劈"]);
    assert.ok(moveBtns[0]._innerHTML.includes("★"), "highlights move matching hero weaponKind");
    fakeWin.dispatch("keydown", { key: "2", preventDefault() {} });
    assert.equal(await movePromise, 1, "key '2' selects move index 1");

    const movePromise2 = M.runDomDuelMove(false);
    const defenseBtns = findAll(overlay, el => el.className.includes("uw2-duel-move-card"));
    assert.deepEqual(defenseBtns.map(btn => btn._innerHTML.match(/uw2-duel-move-name">([^<]+)/)?.[1]), ["化解", "力敌", "闪躲"]);
    fakeWin.dispatch("keydown", { key: "ArrowRight", preventDefault() {} });
    fakeWin.dispatch("keydown", { key: "Enter", preventDefault() {} });
    assert.equal(await movePromise2, 1, "ArrowRight + Enter confirms move index 1");

    M.hideDomDuelHud();
  });
});

await test("MenuSystem customMenu keeps original grid navigation, disabled items, cancel & waitPrompt key wait", async () => {
  const makeSys = keys => {
    let armed = false;
    return {
      mouseAny: () => false,
      kbhit: () => armed,
      getKey: () => { armed = false; return keys.shift(); },
      mouseEvent: () => 0,
      mousePos: () => ({ x: -1, y: -1 }),
      flush() {},
      poll: async () => { if (keys.length) armed = true; },
      waitOrKeyTenths: async () => { if (!keys.length) return true; keys.shift(); return true; },
      rng: { random() {} },
      mouseShow() {},
      mouseHide() {},
    };
  };
  const run = async (keys, setup, count, C, flags) => {
    const menu = new M.MenuSystem({ sys: makeSys(keys), scr: {}, codec: null });
    setup?.(menu);
    const r = await menu.customMenu(count, C, flags);
    return { r, menu };
  };
  // 3 列 × 2 行：右 → 1，下 → 4，确定 → 4
  assert.equal((await run([0x1c, 0x1f, 0x0d], null, 6, 3, 1)).r, 4);
  // 右边界换行：从 2 向右回到本行开头 0
  assert.equal((await run([0x1c, 0x0d], m => { m.cur = 2; }, 6, 3, 3)).r, 0);
  // 停用项不能确定；可取消时 Esc → 0xff，返回后 disabled 清零
  const dis = await run([0x1c, 0x0d, 0x1b], m => { m.disabled = 1 << 1; }, 6, 3, 1);
  assert.equal(dis.r, 0xff);
  assert.equal(dis.menu.disabled, 0);
  // 不可取消时 Esc 被忽略，继续选择
  assert.equal((await run([0x1b, 0x1f, 0x0d], null, 6, 3, 0)).r, 3);
  // 没有对话框时 waitPrompt 只等一次按键
  const keys = [0x0d];
  const menu = new M.MenuSystem({ sys: makeSys(keys), scr: {}, codec: null });
  await menu.waitPrompt();
  assert.equal(keys.length, 0);
});

await test("Tutorial opens from bundled content and shows all 60 tips", async () => {
  await withFakeDom(async ({ fakeBody, findAll }) => {
    const opened = M.openTutorialModal();
    await M.openTutorialModal(); // second request shares the lazy-load boundary, without opening a duplicate
    assert.equal(findAll(fakeBody, el => el.classList.contains("uw2-tut-title")).length, 1);
    const tips = findAll(fakeBody, el => el.textContent === "航海小贴士 (60)")[0];
    assert.ok(tips);
    tips.dispatch("click", {});
    assert.equal(findAll(fakeBody, el => el.classList.contains("uw2-tut-tip-row")).length, 60);
    const close = findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "关闭")[0];
    assert.ok(close);
    close.dispatch("click", {});
    await opened;
  });
});

await test("playUw2Ending & playGaidenEnding mount cinema overlay, switch BGM, and clean up on Esc skip", async () => {
  await withFakeDom(async ({ fakeWin, fakeBody, findAll }) => {
    const scriptsJson = JSON.parse(fs.readFileSync(path.join(ROOT, "web/assets/data/ending_scripts.json"), "utf8"));
    const gaidenEndingJson = JSON.parse(fs.readFileSync(path.join(ROOT, "web/assets/gaiden/data/ending_data.json"), "utf8"));
    const origFetch = globalThis.fetch;
    globalThis.fetch = async url => {
      const s = String(url);
      if (s.includes("ending_scripts.json")) return { ok: true, json: async () => scriptsJson };
      if (s.includes("ending_data.json")) return { ok: true, json: async () => gaidenEndingJson };
      return { ok: false, status: 404, json: async () => ({}) };
    };
    try {
      const songs = [];
      const ctx = {
        ASSETS: "./assets",
        art: {
          portraitUrl: id => `assets/art/portraits/named/portrait_${String(id).padStart(3, "0")}.png`,
          endingUrl: id => `assets/art/ending/end_${String(id).padStart(2, "0")}.png`,
          eventUrl: (p, i) => `assets/art/events/event${p}_${String(i).padStart(2, "0")}.png`,
          backgroundUrl: k => `assets/art/gaiden/backgrounds/${k}.png`,
        },
        bgm: {
          playSong: s => songs.push(["uw2", s]),
          playGaidenSong: s => songs.push(["gaiden", s]),
          setLoop() {},
          fadeOut() {},
        },
        sys: { flush() {} },
        ui: { stage: { hideAllHuds() {} } },
      };

      const pUw2 = M.playUw2Ending(ctx, { hero: 0, isRank9: false, givenName: "约翰", familyName: "法雷尔" });
      await new Promise(r => setTimeout(r, 30));
      assert.equal(findAll(fakeBody, el => el.className === "uw2-ending-overlay").length, 1, "mounts UW2 ending overlay");
      assert.ok(songs.some(x => x[0] === "uw2" && x[1] === 1), "plays UW2 ending BGM 1");
      fakeWin.dispatch("keydown", { key: "Escape", preventDefault() {}, stopImmediatePropagation() {} });
      const resUw2 = await pUw2;
      assert.equal(resUw2.exit, "end");
      assert.equal(findAll(fakeBody, el => el.className === "uw2-ending-overlay").length, 0, "removes overlay on Esc skip");

      const pGd = M.playGaidenEnding(ctx, 1, 0);
      await new Promise(r => setTimeout(r, 30));
      assert.equal(findAll(fakeBody, el => el.className === "uw2-ending-overlay").length, 1, "mounts Gaiden ending overlay");
      fakeWin.dispatch("keydown", { key: "Escape", preventDefault() {}, stopImmediatePropagation() {} });
      await pGd;
      assert.equal(findAll(fakeBody, el => el.className === "uw2-ending-overlay").length, 0, "removes Gaiden overlay on Esc skip");
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

console.log(`[ui_modal_tests] passed=${passed} failed=${failed}`);
if (failed > 0) process.exit(1);
