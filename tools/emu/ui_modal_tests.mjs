// tools/emu/ui_modal_tests.mjs — DOM 弹窗与交互生命周期回归测试
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";

const ROOT = process.cwd();
const ENTRY = path.join(ROOT, "tools/work/ui_modal_test_entry.ts");
const TMP = path.join(ROOT, "tools/work/ui_modal_test_bundle.mjs");

fs.mkdirSync(path.dirname(ENTRY), { recursive: true });
fs.writeFileSync(
  ENTRY,
  `
export { createDomModal, lockWidePromptInput, runDomFloatingYesNo, syncDomDialog } from "../../web/src/ui/modals.ts";
export { ModernSaveModal } from "../../web/src/ui/save_modal.ts";
export { renderPersonDetailsCard, renderPersonListItem, renderPersonStatGrid } from "../../web/src/ui/info_cards.ts";
export { ModernShell } from "../../web/src/ui/shell.ts";
export { syncDomWorldHud } from "../../web/src/ui/hud.ts";
export { Monthly } from "../../web/src/game/monthly.js";
export { GameState } from "../../web/src/game/state.js";
export { LegacyGameUI } from "../../web/src/ui/dos/legacy_presenter.ts";
export { ModernGameUI } from "../../web/src/ui/modern/modern_ui.ts";
export { pickCrewSpeaker, setHeroMoney, setPartySalaryUnit, writeCstrAtAddr } from "../../web/src/model/world_helpers.ts";
export { GameConst } from "../../web/src/model/flags.ts";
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

function withFakeDom(fn) {
  const origWinDesc = Object.getOwnPropertyDescriptor(globalThis, "window");
  const origDocDesc = Object.getOwnPropertyDescriptor(globalThis, "document");

  function makeEl(tag) {
    const listeners = new Map();
    const children = [];
    const classes = new Set();
    let clsStr = "";
    const el = {
      tagName: tag.toUpperCase(),
      id: "",
      title: "",
      textContent: "",
      _innerHTML: "",
      scrollTop: 0,
      disabled: false,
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
      querySelectorAll() { return []; },
      focus() {},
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
    createElement: tag => makeEl(tag),
    querySelector: () => null,
    getElementById: id => findAll(fakeBody, node => node.id === id)[0] ?? null,
  };

  Object.defineProperty(globalThis, "window", { value: fakeWin, configurable: true, writable: true });
  Object.defineProperty(globalThis, "document", { value: fakeDoc, configurable: true, writable: true });
  return Promise.resolve()
    .then(() => fn({ fakeWin, fakeBody, fakeDoc, findAll }))
    .finally(() => {
      if (origWinDesc) Object.defineProperty(globalThis, "window", origWinDesc); else delete globalThis.window;
      if (origDocDesc) Object.defineProperty(globalThis, "document", origDocDesc); else delete globalThis.document;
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

await test("ModernSaveModal deletes/exports autoSave in manage mode and saves in-game directly", async () => {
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

    const modal = new M.ModernSaveModal({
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
    const p3 = modal.open("manage");
    await new Promise(r => setTimeout(r, 10));
    const disLoad = findAll(fakeBody, el => el.tagName === "BUTTON" && el.textContent === "读取");
    assert.equal(disLoad.length, 1);
    assert.equal(disLoad[0].disabled, true);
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
    assert.ok(imgs[0].style.cssText.includes("width:38px"));
    assert.ok(imgs[0].style.cssText.includes("height:48px"));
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

await test("Monthly.salary uses non-blocking ModernShell notification in modern mode and blocking fallback in legacy mode", async () => {
  await withFakeDom(async ({ fakeBody, fakeDoc, findAll }) => {
    const stage = fakeDoc.createElement("div");
    stage.id = "uw2-stage";
    const overlay = fakeDoc.createElement("div");
    overlay.id = "uw2-overlay";
    const topbar = fakeDoc.createElement("div");
    topbar.id = "uw2-topbar";
    fakeBody.append(topbar, stage, overlay);

    const shell = new M.ModernShell({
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

    const makeCtx = wideRenderer => {
      const ctx = {
        state: st,
        prefs: { cashCapUnlocked: false, unlockCashCap: false },
        codec: { decode: bytes => new TextDecoder().decode(Uint8Array.from(bytes)) },
        con: { right: 0x50, putc: () => {} },
        sys: { mouseHide() {}, mouseShow() {} },
        menu: { waitPrompt: async () => { waitCalls++; } },
        win: { close: async () => { winCloseCalls++; } },
        scr: { wideRenderer, wideDialog: null },
        shell,
        art: { portraitUrl: id => `/portraits/${id}.png` },
        message: (id, total) => {
          lastMsgArgs = [id, total];
          const text = id === 0x23e ? `船長，支付了${total}枚金幣作為大家的工資。` : "船長，支付不起大家的工資了。";
          for (const b of new TextEncoder().encode(text)) ctx.con.putc(b);
        },
        ui: null,
      };
      ctx.ui = wideRenderer ? new M.ModernGameUI(overlay, ctx) : new M.LegacyGameUI(ctx);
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

    // 3. Legacy mode -> retains exact blocking classic behavior for DOS / emulator differential parity
    M.setHeroMoney(m, 500);
    const legacyCtx = makeCtx(null);
    await runSalary(legacyCtx);
    assert.equal(classicCrewCalls, 1, "legacy mode invokes classic crewSpeaks");
    assert.equal(waitCalls, 1, "legacy mode invokes blocking menu.waitPrompt()");
    assert.equal(winCloseCalls, 1, "legacy mode invokes win.close()");
    assert.deepEqual(lastMsgArgs, [0x23e, 120]);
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

console.log(`[ui_modal_tests] passed=${passed} failed=${failed}`);
if (failed > 0) process.exit(1);
