// tools/emu/platform_storage_tests.mjs — 跨端持久化存储桥接、偏好设置同步与分页滚动状态保持测试
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { compileFunction } from "node:vm";
import { buildSync } from "esbuild";
import readWorldSeed from "./world_seed.cjs";

const ROOT = process.cwd();
const ENTRY = path.join(ROOT, "tools/work/platform_storage_test_entry.ts");
const TMP = path.join(ROOT, "tools/work/platform_storage_test_bundle.mjs");
const AUDIO_TMP = path.join(ROOT, "tools/work/platform_audio_bundle.mjs");

fs.mkdirSync(path.dirname(ENTRY), { recursive: true });
fs.writeFileSync(
  ENTRY,
  `
export { GameState } from "../../web/src/model/state.ts";
export { GameClock } from "../../web/src/app/clock.ts";
export { systemMethods } from "../../web/src/scenes/commands/system.ts";
export { SAVE_STORAGE_KEY, SaveStore } from "../../web/src/save/store.ts";
export { createEmptyBundle, createNamedSaveSlot } from "../../web/src/save/format.ts";
export { loadPrefs, savePrefs } from "../../web/src/platform/prefs.ts";
export { getNativePlatform, exportViaNativeDialog } from "../../web/src/platform/storage_bridge.ts";
export { createScrollMemory } from "../../web/src/ui/modal_base/stack.ts";
export { syncAndroidSafeInsets, initSafeAreaSync, getSafeInsets } from "../../web/src/ui/modal_base/safe_area.ts";
export { calcLandWaterMatchFood } from "../../web/src/ui/sea_modal.ts";
export { ArtRegistry } from "../../web/src/data/art_registry.ts";
export { SfxPort, UW2_SFX_TABLE, GAIDEN_WAV_SFX_IDS } from "../../web/src/platform/sfx.ts";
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

buildSync({
  entryPoints: [path.join(ROOT, "web/src/platform/audio.ts")],
  bundle: true,
  format: "esm",
  platform: "node",
  outfile: AUDIO_TMP,
});

const M = await import("file://" + TMP.replace(/\\/g, "/"));

const assets = path.join(ROOT, "web/assets");
const initState = readWorldSeed("data/world.json");
const newState = () => M.GameState.fromCurrentState(structuredClone(initState));

function makeMemoryLocalStorage() {
  const map = new Map();
  return {
    get length() { return map.size; },
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: k => map.delete(k),
    _map: map,
  };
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

await test("Electron rejects duplicate launches, restores the main window and denies child windows", async () => {
  const dir = path.join(ROOT, "electron");
  const require = createRequire(import.meta.url);
  const run = compileFunction(fs.readFileSync(path.join(dir, "main.cjs"), "utf8"), ["require", "__dirname"]);
  const windows = [], calls = [];
  class Window {
    static getAllWindows() { return windows; }
    webContents = { setWindowOpenHandler: fn => { this.open = fn; } };
    constructor() { windows.push(this); }
    loadURL(url) { calls.push(url); }
    isMinimized() { return true; }
    restore() { calls.push("restore"); }
    show() { calls.push("show"); }
    focus() { calls.push("focus"); }
  }
  const launch = first => {
    const app = Object.assign(new EventEmitter(), {
      requestSingleInstanceLock: () => first, quit: () => calls.push("quit"),
      commandLine: { appendSwitch() {} }, whenReady: async () => {},
    });
    const electron = { app, BrowserWindow: Window, Menu: { setApplicationMenu() {}, buildFromTemplate() {} },
      ipcMain: { on() {}, handle() {} }, protocol: { registerSchemesAsPrivileged() {}, handle() {} } };
    run(name => name === "electron" ? electron : require(name), dir);
    return app;
  };
  const app = launch(true);
  await Promise.resolve();
  launch(false);
  app.emit("second-instance");
  await Promise.resolve();
  assert.equal(windows.length, 1);
  assert.deepEqual(calls, ["uw2://app/index.html", "quit", "restore", "show", "focus"]);
  assert.equal(windows[0].open().action, "deny");
  app.emit("activate");
  assert.equal(windows.length, 1);
  windows.pop();
  app.emit("activate");
  assert.equal(windows.length, 1);
});

await test("getNativePlatform detects electron property & android getPlatform()", async () => {
  globalThis.uw2Storage = { platform: "electron" };
  assert.equal(M.getNativePlatform(), "electron");
  globalThis.uw2Storage = { getPlatform: () => "android" };
  assert.equal(M.getNativePlatform(), "android");
  delete globalThis.uw2Storage;
  assert.equal(M.getNativePlatform(), null);
});

await test("Historical browser save key is never read or overwritten", async () => {
  const ls = makeMemoryLocalStorage();
  const historic = JSON.stringify({ format: "uw2-save-v2", version: 2, slots: [{statePatch:"01"}] });
  ls.setItem("uw2.saves.v2", historic);
  const reads = [], get = ls.getItem;
  ls.getItem = key => { reads.push(key); return get(key); };
  globalThis.localStorage = ls;
  try {
    const store = await M.SaveStore.open();
    assert.ok(store.bundle.slots.every(slot => slot === null));
    assert.equal(store.bundle.autoSave, null);
    assert.equal(reads.includes("uw2.saves.v2"), false);
    assert.equal(ls._map.get("uw2.saves.v2"), historic);
    assert.equal(JSON.parse(ls._map.get("uw2.saves.v4")).format, "uw2-save-v4");
  } finally { delete globalThis.localStorage; }
});

// 模拟异步读事务与原子读写事务。触发写前变更时不创建新的浏览器窗口。
async function withBrowserDb(initial, testBody) {
  const key = M.SAVE_STORAGE_KEY, records = new Map([[key, structuredClone(initial)]]);
  const local = makeMemoryLocalStorage();
  const overrides = { beforeWrite: null };
  const request = read => {
    const req = {};
    setImmediate(() => { req.result = read(); req.onsuccess(); });
    return req;
  };
  const db = {
    close() {},
    transaction(name, mode) {
      assert.equal(name, "bundles");
      if (mode === "readwrite") overrides.beforeWrite?.();
      const writes = new Map();
      const tx = {
        abort() { tx.aborted = true; setImmediate(() => tx.onabort()); },
        objectStore: () => ({
          get: k => request(() => structuredClone(records.get(k))),
          add(value, k) {
            assert.ok(!records.has(k));
            writes.set(k, structuredClone(value));
          },
          put(value, k) {
            writes.set(k, structuredClone(value));
            setImmediate(() => {
              if (tx.aborted) return;
              for (const [slot, v] of writes) records.set(slot, v);
              tx.oncomplete();
            });
          },
        }),
      };
      return tx;
    },
  };
  globalThis.localStorage = local;
  globalThis.indexedDB = { open: () => request(() => db) };
  try { await testBody({ key, records, local, overrides }); }
  finally { delete globalThis.indexedDB; delete globalThis.localStorage; }
}

await test("an incompatible IndexedDB auto slot cannot lock all manual saves in a single tab", async () => {
  const state = newState().captureNamedState(), broken = M.createEmptyBundle();
  broken.slots[0] = M.createNamedSaveSlot(0, state);
  broken.autoSave = M.createNamedSaveSlot("auto", state);
  broken.autoSave.state.globals.obsoleteSetting = 1;
  await withBrowserDb(broken, async ({ key, records, local }) => {
    local.setItem(key, JSON.stringify(broken));
    const store = await M.SaveStore.open();
    await store.saveNamed(1, state);
    assert.deepEqual(store.getSlot(0), broken.slots[0]);
    assert.equal(store.bundle.autoSave, null);
    const backups = [...records].filter(([k]) => k !== key);
    assert.equal(backups.length, 1);
    assert.deepEqual(backups[0][1], broken);
    await assert.rejects(store.importBufferDurably(new TextEncoder().encode(JSON.stringify(broken))));
    await Promise.all([store.saveNamed("auto", state), store.saveNamed(12, state)]);
    local.setItem = () => { throw Error("quota"); };
    await store.saveNamed(2, state);
    const reopened = await M.SaveStore.open();
    for (const slot of [0, 1, 2, 12, "auto"]) assert.deepEqual(reopened.loadNamed(slot), state);
    assert.equal(records.size, 2);
  });
});

await test("a wholly unreadable IndexedDB bundle is archived even with no usable mirror", async () => {
  const state = newState().captureNamedState(), broken = M.createEmptyBundle();
  broken.slots[0] = M.createNamedSaveSlot(0, state);
  broken.slots[0].summary.money++;
  await withBrowserDb(broken, async ({ key, records }) => {
    const store = await M.SaveStore.open();
    await store.saveNamed(0, state);
    assert.deepEqual(records.get(key).slots[0], store.getSlot(0));
    assert.deepEqual([...records.values()][1], broken);
  });
});

await test("IndexedDB fills only rejected slots from the mirror and retries a real change", async () => {
  const state = newState().captureNamedState(), mirror = M.createEmptyBundle();
  mirror.slots[0] = M.createNamedSaveSlot(0, state);
  mirror.autoSave = M.createNamedSaveSlot("auto", state);
  const db = structuredClone(mirror);
  db.slots[0] = null;
  db.slots[1] = M.createNamedSaveSlot(1, state);
  db.autoSave.summary.money++;
  db.updatedAt = new Date(Date.parse(mirror.updatedAt) + 1).toISOString();
  await withBrowserDb(db, async ({ key, records, local, overrides }) => {
    local.setItem(key, JSON.stringify(mirror));
    const store = await M.SaveStore.open();
    assert.equal(store.getSlot(0), null);
    assert.deepEqual(store.bundle.autoSave, mirror.autoSave);
    let writes = 0;
    overrides.beforeWrite = () => {
      if (++writes === 1) records.get(key).slots[3] = M.createNamedSaveSlot(3, state);
    };
    await store.saveNamed(2, state);
    assert.equal(writes, 2);
    assert.ok(records.get(key).slots[3]);
    assert.ok(records.get(key).slots[2]);
  });
});

await test("one bad slot header does not erase valid siblings on any storage backend", async () => {
  const state = newState().captureNamedState(), original = M.createEmptyBundle();
  original.slots[4] = M.createNamedSaveSlot(4, state);
  original.autoSave = M.createNamedSaveSlot("auto", state);
  delete original.autoSave.summary;
  const check = async () => {
    const store = await M.SaveStore.open();
    assert.deepEqual(store.getSlot(4)?.summary, original.slots[4].summary);
    assert.equal(store.bundle.autoSave, null);
    await store.saveNamed(1, state);
    const after = await M.SaveStore.open();
    assert.deepEqual(after.loadNamed(4), state);
    assert.deepEqual(after.loadNamed(1), state);
    await assert.rejects(store.importBufferDurably(new TextEncoder().encode(JSON.stringify(original))));
  };
  await withBrowserDb(original, check);
  for (const native of [false, true]) {
    const ls = makeMemoryLocalStorage();
    let raw = JSON.stringify(original);
    globalThis.localStorage = ls;
    if (native) globalThis.uw2Storage = { readSaves: () => raw, writeSaves: value => { raw = value; } };
    else ls.setItem(M.SAVE_STORAGE_KEY, raw);
    try {
      await check();
      assert.ok([...ls._map.values()].includes(JSON.stringify(original)), "incompatible original backed up before repair");
    } finally { delete globalThis.uw2Storage; delete globalThis.localStorage; }
  }
});

await test("a corrupt mirror never replaces its only remaining original on open", async () => {
  const ls = makeMemoryLocalStorage();
  const broken = M.createEmptyBundle();
  broken.autoSave = M.createNamedSaveSlot("auto", newState().captureNamedState());
  broken.autoSave.summary.day++;
  const raw = JSON.stringify(broken);
  ls.setItem(M.SAVE_STORAGE_KEY, raw);
  globalThis.localStorage = ls;
  try {
    const store = await M.SaveStore.open();
    assert.equal(ls.getItem(M.SAVE_STORAGE_KEY) === raw, true);
    await store.saveNamed(1, newState().captureNamedState());
    assert.ok([...ls._map.values()].includes(raw));
    assert.ok((await M.SaveStore.open()).getSlot(1));
  } finally { delete globalThis.localStorage; }
});

await test("failed reads never permit blank startup or emergency writes over an uninspected save", async () => {
  const state = newState().captureNamedState(), original = M.createEmptyBundle();
  original.slots[7] = M.createNamedSaveSlot(7, state);
  for (const backend of ["local", "native", "android"]) {
    let unavailable = true, raw = JSON.stringify(original), writes = 0;
    const read = () => {
      if (!unavailable) return raw;
      if (backend === "android") return "";
      throw Error("temporary read failure");
    };
    const write = value => { raw = value; writes++; };
    if (backend === "local") globalThis.localStorage = { getItem: read, setItem: (_, v) => write(v) };
    else globalThis.uw2Storage = { readSaves: read, writeSaves: write };
    try {
      const store = await M.SaveStore.open();
      assert.equal(writes, 0, backend);
      await assert.rejects(store.saveNamed("auto", state), /未保存/);
      await assert.rejects(store.saveNamed(2, state), /未保存/);
      assert.equal(writes, 0, backend);
      unavailable = false;
      await store.saveNamed(2, state);
      const next = await M.SaveStore.open();
      assert.ok(next.getSlot(2) && next.getSlot(7), backend);
    } finally { delete globalThis.uw2Storage; delete globalThis.localStorage; }
  }
});

await test("a full recovery store keeps the only damaged original intact until there is room", async () => {
  const ls = makeMemoryLocalStorage(), state = newState().captureNamedState();
  const raw = "{incomplete", key = M.SAVE_STORAGE_KEY;
  ls.setItem(key, raw);
  ls.setItem(key + ".recovery.0", "previous");
  globalThis.localStorage = ls;
  try {
    const write = ls.setItem;
    ls.setItem = (k, v) => { if (k !== key) throw Error("quota"); write(k, v); };
    const store = await M.SaveStore.open();
    await assert.rejects(store.saveNamed("auto", state), /未保存/);
    assert.equal(ls.getItem(key), raw);
    ls.setItem = write;
    await store.saveNamed("auto", state);
    assert.equal(ls.getItem(key + ".recovery.0"), "previous");
    assert.equal(ls.getItem(key + ".recovery.1"), raw);
    assert.ok((await M.SaveStore.open()).bundle.autoSave);
  } finally { delete globalThis.localStorage; }
});

await test("undo and stale delete confirmations cannot overwrite a newer autosave in the same game", async () => {
  globalThis.localStorage = makeMemoryLocalStorage();
  try {
    const store = await M.SaveStore.open(), state = newState().captureNamedState();
    const previous = await store.saveNamed("auto", state);
    await store.deleteAuto();
    state.globals.money += 250;
    const newer = await store.saveNamed("auto", state);
    await assert.rejects(store.restoreAuto(previous), /重新确认/);
    await assert.rejects(store.deleteSlot("auto", previous), /重新确认/);
    assert.deepEqual((await M.SaveStore.open()).bundle.autoSave, newer);
    await store.deleteSlot("auto", newer);
    assert.equal((await M.SaveStore.open()).bundle.autoSave, null);
  } finally { delete globalThis.localStorage; }
});

await test("immediate deletion of an appended slot is serialized after the pending write", async () => {
  globalThis.localStorage = makeMemoryLocalStorage();
  try {
    const store = await M.SaveStore.open(), state = newState().captureNamedState();
    await store.saveNamed(3, state);
    await Promise.all([store.saveNamed(15, state), store.deleteSlot(15)]);
    const reopened = await M.SaveStore.open();
    assert.equal(!!reopened.getSlot(15), false);
    assert.deepEqual(reopened.loadNamed(3), state);
    for (const key of [-1, 1.5, NaN, 0xffffffff]) await assert.rejects(store.saveNamed(key, state), /槽位/);
    const sparse = new TextEncoder().encode(JSON.stringify({ ...store.getSlot(3), slotIndex: 100_000 }));
    await assert.rejects(store.importBufferDurably(sparse), /追加导入/);
    await store.importBufferDurably(sparse, 4);
    assert.deepEqual((await M.SaveStore.open()).loadNamed(4), state);
  } finally { delete globalThis.localStorage; }
});

await test("SaveStore.open prefers native disk saves over empty/stale localStorage & syncs", async () => {
  const ls = makeMemoryLocalStorage();
  globalThis.localStorage = ls;

  const nativeBundle = M.createEmptyBundle();
  nativeBundle.updatedAt = "2026-12-03T10:00:00.000Z";
  nativeBundle.slots[0] = M.createNamedSaveSlot(0, newState().captureNamedState());
  let diskSaves = JSON.stringify(nativeBundle);

  globalThis.uw2Storage = {
    platform: "electron",
    readSaves: async () => diskSaves,
    writeSaves: async json => { diskSaves = json; return true; },
  };

  const store = await M.SaveStore.open();
  assert.ok(store.getSlot(0) !== null, "native save slot 0 loaded");
  const syncedLs = ls.getItem("uw2.saves.v4");
  assert.ok(syncedLs && JSON.parse(syncedLs).slots[0] !== null, "localStorage backfilled from native file");

  // Save another slot and verify native disk receives update
  await store.saveNamed(2, newState().captureNamedState());
  const parsedDisk = JSON.parse(diskSaves);
  assert.ok(parsedDisk.slots[2] !== null, "disk file updated after saveSlot(2)");

  delete globalThis.uw2Storage;
  delete globalThis.localStorage;
});

await test("SaveStore.open syncs current localStorage saves into empty native Android storage", async () => {
  const ls = makeMemoryLocalStorage();
  globalThis.localStorage = ls;

  const lsBundle = M.createEmptyBundle();
  lsBundle.slots[1] = M.createNamedSaveSlot(1, newState().captureNamedState());
  ls.setItem("uw2.saves.v4", JSON.stringify(lsBundle));

  let androidDiskSaves = null;
  globalThis.uw2Storage = {
    getPlatform: () => "android",
    readSaves: async () => androidDiskSaves,
    writeSaves: async json => { androidDiskSaves = json; return true; },
  };

  const store = await M.SaveStore.open();
  await Promise.resolve();
  assert.ok(store.getSlot(1) !== null);
  assert.ok(androidDiskSaves !== null, "localStorage migrated to Android persistent file");
  assert.ok(JSON.parse(androidDiskSaves).slots[1] !== null);

  delete globalThis.uw2Storage;
  delete globalThis.localStorage;
});

await test("backup import is durable, atomic and compares against the latest save, not a stale open window", async () => {
  const stateFor = idx => { const st = newState(); st.model.globals.money += idx+1; return st.captureNamedState(); };
  const slot = (idx,key) => M.createNamedSaveSlot(key,stateFor(idx));
  const baseline = M.createEmptyBundle();
  baseline.slots[6] = slot(4, 6);
  baseline.autoSave = slot(5, "auto");
  let disk = JSON.stringify(baseline), allow = false;
  globalThis.localStorage = { getItem: () => null, setItem: () => { throw Error("test quota"); } };
  globalThis.uw2Storage = { platform: "electron", readSaves: async () => disk, writeSaves: async json => {
    if (allow) disk = json;
    return allow;
  } };
  try {
    const open = () => M.SaveStore.open();
    const a = await open(), b = await open();
    const manual = slot(1, 10), auto = slot(2, "auto");
    const plan = () => [{ slot: manual, targetIndex: 10, expected: null }, { slot: auto, targetIndex: "auto", expected: a.bundle.autoSave }];
    const before = JSON.stringify(a.bundle), oldDisk = disk;
    await assert.rejects(a.importSlotsDurably(plan()), /没有可写的存储/);
    assert.equal(JSON.stringify(a.bundle), before, "failed commit does not change live state");
    assert.equal(disk, oldDisk);

    allow = true;
    const stale = plan();
    await b.importSlotsDurably([{ slot: slot(9, 19), targetIndex: 19, expected: null }, { slot: slot(7, "auto"), targetIndex: "auto", expected: b.bundle.autoSave }]);
    const newest = disk;
    await assert.rejects(a.importSlotsDurably(stale), /重新确认/);
    assert.equal(disk, newest, "conflict aborts the entire backup");
    assert.ok(a.getSlot(19), "a new confirmation sees the latest durable state");
    assert.equal(await a.importSlotsDurably(plan()), 2);
    const restored = await open();
    assert.deepEqual(restored.loadNamed(6), stateFor(4));
    assert.deepEqual(restored.loadNamed(19), stateFor(9));
    assert.deepEqual(restored.loadNamed(10), stateFor(1));
    assert.deepEqual(restored.loadNamed("auto"), stateFor(2));
  } finally { delete globalThis.uw2Storage; delete globalThis.localStorage; }
});

await test("stale localStorage after a quota failure cannot roll back native saves", async () => {
  const ls = makeMemoryLocalStorage();
  let disk = null;
  globalThis.localStorage = ls;
  globalThis.uw2Storage = { readSaves: () => disk, writeSaves: json => { disk = json; } };
  try {
    const store = await M.SaveStore.open(), snapshot = newState().captureNamedState();
    await store.saveNamed(0, snapshot);
    const write = ls.setItem;
    ls.setItem = () => { throw Error("quota"); };
    await store.saveNamed(1, snapshot);
    await store.saveNamed("auto", snapshot);
    assert.ok(JSON.parse(disk).slots[1]);
    ls.setItem = write;
    const saving = store.saveNamed("auto", snapshot);
    assert.ok(JSON.parse([...ls._map.values()][0]).slots[1], "synchronous emergency copy preserves new slot");
    await saving;
    const reopened = await M.SaveStore.open();
    assert.ok(reopened.getSlot(0) && reopened.getSlot(1) && reopened.bundle.autoSave);
  } finally { delete globalThis.localStorage; delete globalThis.uw2Storage; }
});

await test("manual save waits for acknowledgement and reports failed writes without changing the live state", async () => {
  const state = newState(), notices = [], store = new M.SaveStore(M.createEmptyBundle());
  const before = state.captureNamedState();
  let resolveWrite;
  globalThis.uw2Storage = { writeSaves: () => new Promise(resolve => { resolveWrite = resolve; }) };
  globalThis.localStorage = { getItem: () => null, setItem: () => { throw Error("quota"); } };
  try {
    const rt = { year: 28, month: 2, day: 4, time: 24 };
    const c = { state, rt, saveStore: store, shell: { saveModal: { open: async () => 0 }, showToast: msg => notices.push(msg) } };
    const save = () => M.systemMethods.save.call({ c, st: state, m: state.model, rt }, 0);
    const failed = save();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(notices, []);
    assert.equal(store.getSlot(0), null);
    resolveWrite(false);
    assert.equal(await failed, 0);
    assert.match(notices.pop(), /保存失败/);
    assert.equal(store.getSlot(0), null);
    const succeeded = save();
    await new Promise(resolve => setImmediate(resolve));
    resolveWrite(true);
    assert.equal(await succeeded, 1);
    assert.deepEqual(notices, ["已保存到槽位 1"]);
    assert.equal(store.getSlot(0).summary.time, 24);
    assert.deepEqual(state.captureNamedState(), before);
  } finally { delete globalThis.localStorage; delete globalThis.uw2Storage; }
});

await test("saving at sea and loading mid-day both preserve the weather schedule", async () => {
  globalThis.localStorage = makeMemoryLocalStorage();
  try {
    const store = await M.SaveStore.open();
    const run = async (state, saveAt) => {
      const g = state.model.globals, ticks = [];
      const rt = { year: g.year, month: g.month, day: g.day, time: g.time };
      const c = { state, rt, noEvents: true, noFleetAI: true, palette: { ending: 0 }, saveStore: store,
        shell: { saveModal: { open: async () => 0 } } };
      const clock = new M.GameClock(c);
      clock.weather = async () => ticks.push(rt.time);
      clock.portScene = { seaTick() {}, discover() {} };
      clock.dayEnd = async () => { g.time = 0; };
      clock.slot = async () => {
        if (rt.time === saveAt) {
          const original = g.time;
          assert.equal(await M.systemMethods.save.call({ c, rt, st: state, m: state.model }, 0), 1);
          assert.equal(g.time, original);
        }
        rt.time++;
      };
      await clock.day();
      return ticks;
    };
    const state = newState();
    state.model.globals.port = null;
    state.model.globals.time = 0;
    assert.deepEqual(await run(state, 25), [0, 12, 24, 36, 48, 60]);
    assert.deepEqual(await run(M.GameState.fromCurrentState(store.loadNamed(0))), [36, 48, 60]);
  } finally { delete globalThis.localStorage; }
});

await test("loadPrefs & savePrefs read from and mirror to native disk storage", async () => {
  const ls = makeMemoryLocalStorage();
  globalThis.localStorage = ls;
  let diskPrefs = JSON.stringify({ bgmPack: "cd30", unlock1552: false, expeditionConsole: true });

  globalThis.uw2Storage = {
    getPlatform: () => "android",
    readPrefsSync: () => diskPrefs,
    writePrefs: json => { diskPrefs = json; return true; },
  };

  const p = M.loadPrefs();
  assert.equal(p.bgmPack, "cd30");
  assert.equal(Object.hasOwn(p, "unlock1552"), false);
  assert.equal(p.expeditionConsole, true);
  assert.equal(p.uiScale, "auto");

  M.savePrefs({ ...p, unlockCashCap: false, uiScale: "1.5" });
  assert.equal(Object.hasOwn(JSON.parse(diskPrefs), "unlock1552"), false);
  assert.equal(Object.hasOwn(JSON.parse(diskPrefs), "unlockCashCap"), false);
  assert.deepEqual(JSON.parse(ls.getItem("uw2.prefs.v1")), JSON.parse(diskPrefs));
  assert.equal(M.loadPrefs().uiScale, "1.5");

  delete globalThis.uw2Storage;
  delete globalThis.localStorage;
});

await test("exportViaNativeDialog handles Electron promise & Android async SAF callback", async () => {
  globalThis.uw2Storage = {
    platform: "electron",
    exportFile: async () => ({ ok: false, canceled: true }),
  };
  assert.equal(await M.exportViaNativeDialog("a.json", "{}"), "canceled");

  let capturedReq = "";
  globalThis.uw2Storage = {
    getPlatform: () => "android",
    exportFileAsync: (reqId) => {
      capturedReq = reqId;
      queueMicrotask(() => globalThis.__uw2NativeExportDone(reqId, "saved"));
    },
  };
  assert.equal(await M.exportViaNativeDialog("b.json", "{}"), "saved");
  assert.ok(capturedReq.startsWith("exp_"));
  delete globalThis.uw2Storage;
});

await test("createScrollMemory isolates scrollTop per viewKey & resets fresh/zero tabs cleanly", async () => {
  const listA = { scrollTop: 0 };
  const listB = { scrollTop: 0 };
  let active = listA;
  const root = {
    scrollTop: 0,
    querySelectorAll: sel => (sel === ".uw2-list-col" ? [active] : []),
  };
  const mem = M.createScrollMemory(root);

  mem.run("tabA", () => { active = listA; });
  root.scrollTop = 260;
  listA.scrollTop = 320;

  // Switching to never-visited tabB MUST reset root.scrollTop and reused container to 0
  mem.run("tabB", () => { active = listB; });
  assert.equal(root.scrollTop, 0, "fresh tabB resets root.scrollTop to 0");
  assert.equal(listB.scrollTop, 0, "fresh tabB list starts at 0");
  listB.scrollTop = 140;
  root.scrollTop = 90;

  // Back to tabA: restores tabA's exact scroll positions
  mem.run("tabA", () => { active = listA; });
  assert.equal(root.scrollTop, 260, "tabA root.scrollTop restored");
  assert.equal(listA.scrollTop, 320, "tabA list.scrollTop restored");

  // Fresh tabC (or zero-scrolled tab) also starts at 0, never inherits tabA
  const listC = listA;
  mem.run("tabC", () => { active = listC; });
  assert.equal(root.scrollTop, 0, "tabC root.scrollTop starts at 0");
  assert.equal(listC.scrollTop, 0, "reused list in tabC starts at 0");

  // Back to tabB: restores tabB's independent scroll positions
  mem.run("tabB", () => { active = listB; });
  assert.equal(root.scrollTop, 90, "tabB root.scrollTop restored");
  assert.equal(listB.scrollTop, 140, "tabB list.scrollTop restored");

  // Reopening a fresh modal DOM (Inn/Tavern navigator chat loop): save() + attach(root2) restores scrollTop
  const pane1 = { scrollTop: 0 };
  const root1 = {
    scrollTop: 0,
    querySelectorAll: sel => (sel === ".uw2-pane" ? [pane1] : []),
  };
  const modalMem = M.createScrollMemory();
  modalMem.attach(root1);
  modalMem.run("tab:3", () => {});
  root1.scrollTop = 180;
  pane1.scrollTop = 415;
  modalMem.save();

  // Simulate modal close & reopen with brand-new zeroed DOM nodes
  const pane2 = { scrollTop: 0 };
  const root2 = {
    scrollTop: 0,
    querySelectorAll: sel => (sel === ".uw2-pane" ? [pane2] : []),
  };
  modalMem.attach(root2);
  modalMem.run("tab:3", () => {});
  assert.equal(root2.scrollTop, 180, "reopened modal restores root scrollTop");
  assert.equal(pane2.scrollTop, 415, "reopened modal restores .uw2-pane scrollTop");
});

await test("Main BGM routes CD overrides, PS1 fallback, one-shot tracks and silence", async () => {
  const { BGM } = await import(`file://${AUDIO_TMP.replace(/\\/g, "/")}`);
  const bgm = new BGM("./assets");
  const calls = [];
  bgm.playFile = async (file, loop) => { calls.push([file, loop]); };
  bgm.stop = () => { calls.push(["stop"]); };
  bgm.pack = "cd30";
  await bgm.playSong(3);
  await bgm.playSong(21);
  await bgm.playSong(22);
  await bgm.playSong(255);
  assert.deepEqual(calls, [["cd30/cd30_02.mp3", true], ["ps1_13.mp3", false], ["stop"]]);
});

await test("BGM uses Android native uw2Bgm bridge when present (loop, jingle, fadeOut)", async () => {
  const calls = [];
  let seq = 0;
  let endedCb = null;
  const origWin = globalThis.window;
  globalThis.window = {
    addEventListener() {},
    removeEventListener() {},
    set uw2Bgm(v) {},
    get uw2Bgm() { return this._b; },
  };
  const bridge = {
    play: (rel, loop, vol) => {
      const gen = ++seq;
      calls.push({ op: "play", rel, loop, vol, gen });
      return gen;
    },
    setLoop: (gen, loop) => calls.push({ op: "setLoop", gen, loop }),
    setVolume: (gen, vol) => calls.push({ op: "setVolume", gen, vol }),
    stop: gen => calls.push({ op: "stop", gen }),
    resume: gen => calls.push({ op: "resume", gen }),
  };
  globalThis.window._b = bridge;
  globalThis.window.__uw2NativeBgmEnded = undefined;

  // Dynamic import after window stub ensures module top-level hooks register on our stub
  const audioMod = await import(`file://${AUDIO_TMP.replace(/\\/g, "/")}?t=${Date.now()}`);
  endedCb = globalThis.window.__uw2NativeBgmEnded;
  assert.equal(typeof endedCb, "function");

  const bgm = new audioMod.BGM("./assets");
  bgm.playFile("ps1_03.mp3", true);
  assert.equal(calls[0].op, "play");
  assert.equal(calls[0].rel, "ps1_03.mp3");
  assert.equal(calls[0].loop, true);
  const g1 = calls[0].gen;

  bgm.setLoop(false);
  assert.deepEqual(calls[1], { op: "setLoop", gen: g1, loop: false });

  bgm.setLoop(true);
  // Jingle saves previous looping track, stops it, waits for ended, restores previous track
  const jp = bgm.playJingleAndWait("gaiden/gd_inn_sleep.wav", 2000);
  const playJingleCall = calls.find(c => c.op === "play" && c.rel === "gaiden/gd_inn_sleep.wav");
  assert.ok(playJingleCall && playJingleCall.loop === false);
  endedCb(playJingleCall.gen);
  await jp;

  const restored = calls[calls.length - 1];
  assert.equal(restored.op, "play");
  assert.equal(restored.rel, "ps1_03.mp3");
  assert.equal(restored.loop, true);

  bgm.fadeOut();
  await bgm.stopped();
  assert.equal(bgm.cur, null);

  if (origWin === undefined) delete globalThis.window;
  else globalThis.window = origWin;
});

await test("initSafeAreaSync converts physical Android display cutout px via devicePixelRatio", async () => {
  const vars = new Map();
  const origDoc = globalThis.document;
  const origWin = globalThis.window;
  const origGcs = globalThis.getComputedStyle;
  globalThis.document = {
    body: {},
    documentElement: {
      style: { setProperty: (k, v) => vars.set(k, v) },
    },
  };
  globalThis.window = {
    devicePixelRatio: 3,
    addEventListener() {},
    uw2Storage: { getSafeInsets: () => "0,24,0,98,3.0000" },
  };
  globalThis.getComputedStyle = () => ({
    scrollPaddingTop: vars.get("--uw2-android-safe-top") || "0px",
    scrollPaddingRight: vars.get("--uw2-android-safe-right") || "0px",
    scrollPaddingBottom: vars.get("--uw2-android-safe-bottom") || "0px",
    scrollPaddingLeft: vars.get("--uw2-android-safe-left") || "0px",
  });

  const insets = M.initSafeAreaSync();
  assert.deepEqual(insets, { top: 0, right: 8, bottom: 0, left: 33 });
  assert.equal(vars.get("--uw2-android-safe-left"), "33px");

  // Rotation flips notch from left to right
  globalThis.window.__uw2SetSafeInsets(0, 102, 0, 0, 3);
  assert.deepEqual(M.getSafeInsets(), { top: 0, right: 34, bottom: 0, left: 0 });

  if (origDoc === undefined) delete globalThis.document; else globalThis.document = origDoc;
  if (origWin === undefined) delete globalThis.window; else globalThis.window = origWin;
  if (origGcs === undefined) delete globalThis.getComputedStyle; else globalThis.getComputedStyle = origGcs;
});

await test("ArtRegistry.retainPortStyle evicts inactive styles and notifies Electron trimMemory", async () => {
  const origImg = globalThis.Image;
  const origWin = globalThis.window;
  let trimCount = 0;
  const created = [];
  globalThis.Image = class FakeImage {
    constructor() {
      this._src = "";
      this.onload = null;
      this.onerror = null;
      created.push(this);
    }
    set src(v) {
      this._src = v;
      if (v && this.onload) queueMicrotask(() => this.onload?.());
    }
    get src() { return this._src; }
  };
  globalThis.window = { uw2Storage: { trimMemory: () => { trimCount++; } } };

  const art = new M.ArtRegistry("./assets");
  const keepUrls = [
    "./assets/art/buildings/bld_style_2.png",
    "./assets/art/sheets/seachip.png",
    "./assets/art/buildings/ground_atlas.png",
  ];
  const dropPortUrls = [
    "./assets/art/buildings/bld_style_0.png",
    "./assets/art/buildings/bld_style_0_nrm.png",
    "./assets/art/opening/op01_00.png",
    "./assets/art/gaiden/duel/duel_bg.png",
  ];
  await art.preloadUrls([...keepUrls, ...dropPortUrls]);
  const evicted1 = art.retainPortStyle(2);
  assert.equal(evicted1, 4);
  assert.equal(trimCount, 1);
  for (const u of keepUrls) assert.ok(art.getImage(u), `expected kept: ${u}`);
  for (const u of dropPortUrls) assert.equal(art.images.has(u), false, `expected evicted: ${u}`);

  const evictedSea = art.retainPortStyle(null);
  assert.equal(evictedSea, 2); // bld_style_2, ground_atlas; seachip stays!
  assert.equal(trimCount, 2);
  assert.ok(art.images.has("./assets/art/sheets/seachip.png"));

  if (origImg === undefined) delete globalThis.Image; else globalThis.Image = origImg;
  if (origWin === undefined) delete globalThis.window; else globalThis.window = origWin;
});

await test("calcLandWaterMatchFood fills ship deficits first then fleet water shortfall", async () => {
  const ships = [
    { slot: 0, name: "A", captain: "C1", crew: 30, waterRaw: 15, foodRaw: 300, usedCargo: 45, maxCargo: 50, free: 5 },
    { slot: 1, name: "B", captain: "C2", crew: 40, waterRaw: 200, foodRaw: 200, usedCargo: 40, maxCargo: 90, free: 50 },
  ];
  const adds = M.calcLandWaterMatchFood(ships);
  assert.equal(adds.get(0), 5, "ship 0 fills its max free 5 barrels toward its own deficit");
  assert.equal(adds.get(1), 24, "ship 1 covers the remaining 235 points with whole barrels");
  const nextWater = ships.reduce((sum, s) => sum + s.waterRaw + (adds.get(s.slot) ?? 0) * 10, 0);
  assert.equal(nextWater, 505, "enough for 500 food points without discarding the partial barrel");

  const alreadyFull = M.calcLandWaterMatchFood([
    { slot: 0, name: "A", captain: "C1", crew: 30, waterRaw: 250, foodRaw: 200, usedCargo: 45, maxCargo: 50, free: 5 },
  ]);
  assert.equal(alreadyFull.size, 0, "returns empty map when water already >= food");
  const one = [{ ...ships[0], crew: 10, waterRaw: 30, foodRaw: 30, free: 12 }];
  // 100% water and 50% food use 11 and 6 points per day. Five days need 55 water points.
  assert.deepEqual([...M.calcLandWaterMatchFood(one, 100, 50)], [[0, 3]]);
  assert.equal(M.calcLandWaterMatchFood([{ ...one[0], waterRaw: 17 }], 50, 100).size, 0);
});

await test("Unified SfxPort plays normalized UW2 + Gaiden WAVs via shared gainNode and supports off()/guards/HTML fallback", async () => {
  const origAudioCtx = globalThis.AudioContext;
  const origFetch = globalThis.fetch;
  const origAudio = globalThis.Audio;

  // 1. Verify all 9 UW2 & 14 Gaiden WAV files exist, are 16-bit PCM RIFF/WAVE, non-empty, and normalized <= 0.56 peak
  const uw2Files = Object.values(M.UW2_SFX_TABLE).map(e => e.file);
  const gaidenFiles = [...M.GAIDEN_WAV_SFX_IDS]
    .filter(id => id !== 27)
    .map(id => `gaiden/sfx/gd_sfx_${id}.wav`);
  for (const rel of [...uw2Files, ...gaidenFiles]) {
    const full = path.join(ROOT, "web/bgm", rel);
    assert.ok(fs.existsSync(full), `Missing SFX WAV: ${full}`);
    const buf = fs.readFileSync(full);
    assert.equal(buf.toString("ascii", 0, 4), "RIFF", `${rel} must be RIFF`);
    assert.equal(buf.toString("ascii", 8, 12), "WAVE", `${rel} must be WAVE`);
    assert.equal(buf.readUInt16LE(34), 16, `${rel} must be normalized 16-bit PCM`);
    const dataSz = buf.readUInt32LE(40);
    assert.ok(dataSz > 2000, `${rel} must have non-trivial audio payload`);
    let maxAbs = 0;
    for (let off = 44; off + 2 <= buf.length; off += 2) {
      const s = Math.abs(buf.readInt16LE(off)) / 32768;
      if (s > maxAbs) maxAbs = s;
    }
    assert.ok(maxAbs > 0.05 && maxAbs <= 0.56, `${rel} peak=${maxAbs.toFixed(3)} out of normalized bounds`);
  }

  class MockGainNode {
    constructor() {
      this.gain = { value: 1 };
      this.connectedTo = [];
    }
    connect(dst) { this.connectedTo.push(dst); }
  }
  class MockBufferSource {
    constructor() {
      this.buffer = null;
      this.loop = false;
      this.connectedTo = [];
      this.started = false;
      this.stopped = false;
      this.onended = null;
    }
    connect(dst) { this.connectedTo.push(dst); }
    start() { this.started = true; }
    stop() { this.stopped = true; }
  }

  const createdSources = [];
  const fetchedUrls = [];
  const fakeDestination = { kind: "destination" };

  globalThis.AudioContext = class MockAudioContext {
    constructor() {
      this.state = "running";
      this.currentTime = 0;
      this.destination = fakeDestination;
    }
    resume() { return Promise.resolve(); }
    createGain() { return new MockGainNode(); }
    createBufferSource() {
      const s = new MockBufferSource();
      createdSources.push(s);
      return s;
    }
    decodeAudioData() { return Promise.resolve({ duration: 1.2 }); }
  };
  globalThis.fetch = url => {
    fetchedUrls.push(url);
    return Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) });
  };

  // 3. Unified Web Audio SfxPort
  const sfx = new M.SfxPort("./assets/../bgm", { gain: 1 });
  sfx.setVolume(0.8);

  // Guard checks
  sfx.setMuted(true);
  sfx.playGaidenSfx(21);
  sfx.voice(0x0bec);
  sfx.note(0x24);
  assert.equal(fetchedUrls.length, 0, "muted sfxPort must not fetch/play");
  sfx.setMuted(false);

  sfx.setVolume(0);
  sfx.playGaidenSfx(21);
  assert.equal(fetchedUrls.length, 0, "zero-volume sfxPort must not fetch/play");
  sfx.setVolume(0.8);

  // Looping UW2 FM voice (0x0c5a storm)
  sfx.voice(0x0c5a);
  sfx.note(0x30);
  await new Promise(r => setTimeout(r, 0));
  assert.equal(fetchedUrls[0], "./assets/../bgm/sfx/uw2_0c5a.wav");
  assert.equal(createdSources.length, 1);
  assert.equal(createdSources[0].started, true);
  assert.equal(createdSources[0].loop, true);
  assert.equal(sfx.gainNode.connectedTo[0], fakeDestination);
  assert.equal(createdSources[0].connectedTo[0].connectedTo[0], sfx.gainNode);

  // off() stops active looping source
  sfx.off();
  assert.equal(createdSources[0].stopped, true);

  // Stale in-flight fetch cancellation when off() occurs before decode finishes
  sfx.voice(0x0bec);
  sfx.note(0x24);
  sfx.off();
  await new Promise(r => setTimeout(r, 0));
  assert.equal(createdSources.length, 1, "stale in-flight UW2 fetch cancelled by off()");

  // One-shot UW2 FM voice (0x0bec cannon)
  sfx.voice(0x0bec);
  sfx.note(0x24);
  await new Promise(r => setTimeout(r, 0));
  assert.equal(createdSources.length, 2);
  assert.equal(createdSources[1].loop, false);
  assert.equal(fetchedUrls[fetchedUrls.length - 1], "./assets/../bgm/sfx/uw2_0bec.wav");

  // Gaiden WAV SFX uses the exact same SfxPort bus & live volume/mute
  sfx.playGaidenSfx(21);
  await new Promise(r => setTimeout(r, 0));
  assert.equal(fetchedUrls[fetchedUrls.length - 1], "./assets/../bgm/gaiden/sfx/gd_sfx_21.wav");
  assert.equal(createdSources.length, 3);
  assert.ok(Math.abs(sfx.gainNode.gain.value - 0.8) < 1e-9);

  sfx.setVolume(0.25);
  assert.ok(Math.abs(sfx.gainNode.gain.value - 0.25) < 1e-9);
  sfx.setMuted(true);
  assert.equal(sfx.gainNode.gain.value, 0);
  sfx.setMuted(false);
  assert.ok(Math.abs(sfx.gainNode.gain.value - 0.25) < 1e-9);

  // 4. HTMLAudioElement fallback path (no AudioContext)
  delete globalThis.AudioContext;
  const htmlInstances = [];
  globalThis.Audio = class MockHtmlAudio {
    constructor(src) {
      this.src = src;
      this.loop = false;
      this.volume = 1;
      this.paused = false;
      this._listeners = new Map();
      htmlInstances.push(this);
    }
    addEventListener(ev, fn) { this._listeners.set(ev, fn); }
    play() { return Promise.resolve(); }
    pause() { this.paused = true; }
    emit(ev) {
      const fn = this._listeners.get(ev);
      if (fn) { this._listeners.delete(ev); fn(); }
    }
  };

  const sfxHtml = new M.SfxPort("./assets/../bgm");
  sfxHtml.setVolume(0.8);

  sfxHtml.voice(0x0c5a);
  sfxHtml.note(0x30);
  assert.equal(htmlInstances.length, 1);
  const elFm = htmlInstances[0];
  assert.equal(elFm.loop, true);
  assert.ok(Math.abs(elFm.volume - 0.8) < 1e-9);
  sfxHtml.off();
  assert.equal(elFm.paused, true);

  sfxHtml.playGaidenSfx(26);
  assert.equal(htmlInstances.length, 2);
  const elGd = htmlInstances[1];
  assert.ok(Math.abs(elGd.volume - 0.8) < 1e-9);

  sfxHtml.setVolume(0.2);
  assert.ok(Math.abs(elGd.volume - 0.2) < 1e-9);
  sfxHtml.setMuted(true);
  assert.equal(elGd.volume, 0);
  sfxHtml.setMuted(false);
  assert.ok(Math.abs(elGd.volume - 0.2) < 1e-9);

  elGd.emit("ended");
  sfxHtml.setVolume(0.9);
  assert.ok(Math.abs(elGd.volume - 0.2) < 1e-9);

  if (origAudioCtx === undefined) delete globalThis.AudioContext; else globalThis.AudioContext = origAudioCtx;
  if (origFetch === undefined) delete globalThis.fetch; else globalThis.fetch = origFetch;
  if (origAudio === undefined) delete globalThis.Audio; else globalThis.Audio = origAudio;
});

console.log(`[platform_storage_tests] passed=${passed} failed=${failed}`);
if (failed > 0) process.exit(1);
