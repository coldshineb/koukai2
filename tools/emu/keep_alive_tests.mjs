// tools/emu/keep_alive_tests.mjs — 浏览器标签页防休眠保活、prefs 开关与自动安全快照测试
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { testHiddenFrames } from "./hidden_frame_regressions.mjs";

const ROOT = process.cwd();
const ENTRY = path.join(ROOT, "tools/work/keep_alive_test_entry.ts");
const TMP = path.join(ROOT, "tools/work/keep_alive_test_bundle.mjs");

fs.mkdirSync(path.dirname(ENTRY), { recursive: true });
fs.writeFileSync(
  ENTRY,
  `
export { SaveStore } from "../../web/src/save/store.ts";
export { loadPrefs, savePrefs } from "../../web/src/platform/prefs.ts";
export { TextCodec, encodeState } from "../../web/src/data/state_data.ts";
export { TabKeepAlive, buildAutoSaveSnapshot, saveEmergencyAutoSnapshot, KEEP_ALIVE_FREQ_HZ, KEEP_ALIVE_GAIN } from "../../web/src/app/keep_alive.ts";
export { DS } from "../../web/src/model/schema_views.ts";
export { GameState } from "../../web/src/model/state.ts";
export { Sys, TICK_MS } from "../../web/src/platform/sys.ts";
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

const assets = path.join(ROOT, "web/assets");
const schema = JSON.parse(fs.readFileSync(path.join(assets, "data/schema.json"), "utf8"));
const charmap = JSON.parse(fs.readFileSync(path.join(assets, "font/charmap.json"), "utf8"));
const world = JSON.parse(fs.readFileSync(path.join(assets, "data/world.json"), "utf8"));
const codec = new M.TextCodec(charmap);
const initState = M.encodeState(world, schema, codec);

function makeMemoryLocalStorage() {
  const map = new Map();
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: k => map.delete(k),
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

await test("keepTabAlive preference defaults to true and persists false", async () => {
  const ls = makeMemoryLocalStorage();
  globalThis.localStorage = ls;
  try {
    const def = M.loadPrefs();
    assert.equal(def.keepTabAlive, true);
    M.savePrefs({ ...def, keepTabAlive: false });
    assert.equal(JSON.parse(ls.getItem("uw2.prefs.v1")).keepTabAlive, false);
    assert.equal(M.loadPrefs().keepTabAlive, false);
  } finally {
    delete globalThis.localStorage;
  }
});

await test("buildAutoSaveSnapshot & saveEmergencyAutoSnapshot preserve live state and deduplicate", async () => {
  const ls = makeMemoryLocalStorage();
  globalThis.localStorage = ls;
  try {
    const store = await M.SaveStore.open("", initState, schema, codec);
    const state = new M.GameState(initState, schema);
    const origYear = state.u8(M.DS.YEAR);
    const origMonth = state.u8(M.DS.MONTH);
    const origDay = state.u8(M.DS.DAY);
    const origTime = state.u8(M.DS.TIME);

    const rt = { year: 27, month: 5, day: 19, time: 33 };
    const snap = M.buildAutoSaveSnapshot(state.exportSaveBytes(), rt);
    assert.equal(snap[M.DS.YEAR - M.DS.STATE_BASE], 27);
    assert.equal(snap[M.DS.MONTH - M.DS.STATE_BASE], 5);
    assert.equal(snap[M.DS.DAY - M.DS.STATE_BASE], 19);
    assert.equal(snap[M.DS.TIME - M.DS.STATE_BASE], 33);
    assert.equal(state.u8(M.DS.YEAR), origYear, "live state.b YEAR must stay untouched");
    assert.equal(state.u8(M.DS.MONTH), origMonth, "live state.b MONTH must stay untouched");
    assert.equal(state.u8(M.DS.DAY), origDay, "live state.b DAY must stay untouched");
    assert.equal(state.u8(M.DS.TIME), origTime, "live state.b TIME must stay untouched");

    const ref = { bytes: null, extraLen: -1, extBytes: null, campaign: "" };
    const fakeCtx = { state, rt, saveFile: { store } };
    assert.equal(M.saveEmergencyAutoSnapshot(fakeCtx, ref), true);
    assert.equal(store.bundle.autoSave?.summary.year, 1528); // HUD and original save headers: 1501 + raw year.
    assert.equal(store.bundle.autoSave?.summary.month, 6);
    assert.equal(store.bundle.autoSave?.summary.day, 20);
    assert.equal(store.bundle.autoSave?.summary.time, 33);

    // Duplicate snapshot should be skipped cleanly
    assert.equal(M.saveEmergencyAutoSnapshot(fakeCtx, ref), false);

    // Mutating rt produces a fresh snapshot write
    rt.time = 34;
    assert.equal(M.saveEmergencyAutoSnapshot(fakeCtx, ref), true);
    assert.equal(store.bundle.autoSave?.summary.time, 34);
  } finally {
    delete globalThis.localStorage;
  }
});

await test("TabKeepAlive manages locks, wakeLock, infrasonic audio, autosave & beforeunload gating", async () => {
  const origWinDesc = Object.getOwnPropertyDescriptor(globalThis, "window");
  const origDocDesc = Object.getOwnPropertyDescriptor(globalThis, "document");
  const origNavDesc = Object.getOwnPropertyDescriptor(globalThis, "navigator");

  function makeEmitter(extra = {}) {
    const map = new Map();
    return Object.assign(extra, {
      _listeners: map,
      addEventListener(type, fn) {
        if (!map.has(type)) map.set(type, new Set());
        map.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        map.get(type)?.delete(fn);
      },
      dispatch(type, evt = {}) {
        for (const fn of [...(map.get(type) ?? [])]) fn(evt);
      },
    });
  }

  let audioConstructions = 0;
  let audioInstances = [];
  class FakeAudioContext {
    constructor(opts) {
      audioConstructions++;
      this.opts = opts;
      this.state = "suspended";
      this.currentTime = 1.0;
      this.destination = {};
      this.suspendCount = 0;
      this.resumeCount = 0;
      this.closed = false;
      this.osc = null;
      this.gain = null;
      this._listeners = new Map();
      audioInstances.push(this);
    }
    createOscillator() {
      this.osc = { type: "", frequency: { value: 0 }, connect() {}, start() {}, stop() {}, disconnect() {} };
      return this.osc;
    }
    createGain() {
      const g = {
        gain: {
          value: 0,
          rampedTo: null,
          cancelScheduledValues() {},
          setValueAtTime(v) { this.value = v; },
          linearRampToValueAtTime(v) { this.rampedTo = v; this.value = v; },
        },
        connect() {},
        disconnect() {},
      };
      this.gain = g;
      return g;
    }
    addEventListener(t, fn) { this._listeners.set(t, fn); }
    removeEventListener(t) { this._listeners.delete(t); }
    async resume() { this.resumeCount++; this.state = "running"; }
    async suspend() { this.suspendCount++; this.state = "suspended"; }
    async close() { this.closed = true; this.state = "closed"; }
  }

  const fakeWin = makeEmitter({ AudioContext: FakeAudioContext });
  const fakeDoc = makeEmitter({ hidden: false });

  let lockRequests = 0;
  let lockNames = [];
  let lockResolvedCount = 0;
  let wakeRequests = 0;
  let wakeReleases = 0;
  let persistCalls = 0;

  const fakeNav = {
    locks: {
      request(name, cb) {
        lockRequests++;
        lockNames.push(name);
        return Promise.resolve(cb()).then(() => { lockResolvedCount++; });
      },
    },
    wakeLock: {
      async request(type) {
        assert.equal(type, "screen");
        wakeRequests++;
        return {
          released: false,
          async release() { this.released = true; wakeReleases++; },
          addEventListener() {},
          removeEventListener() {},
        };
      },
    },
    storage: {
      async persist() { persistCalls++; return true; },
    },
  };

  Object.defineProperty(globalThis, "window", { value: fakeWin, configurable: true, writable: true });
  Object.defineProperty(globalThis, "document", { value: fakeDoc, configurable: true, writable: true });
  Object.defineProperty(globalThis, "navigator", { value: fakeNav, configurable: true, writable: true });

  let inGame = false;
  const saveReasons = [];
  let keepAlive = null;
  try {
    keepAlive = new M.TabKeepAlive({
      enabled: true,
      isBrowser: true,
      autoSaveIntervalMs: 0,
      minAutoSaveGapMs: 0,
      isInGame: () => inGame,
      canAutoSave: () => inGame,
      performAutoSave: r => { saveReasons.push(r); return true; },
    });
    await new Promise(r => setTimeout(r, 15));

    assert.equal(persistCalls, 1, "requests persistent storage once");
    assert.equal(lockRequests, 1, "requests unique Web Lock on start");
    assert.ok(lockNames[0].startsWith("uw2-tab-keepalive-"));
    assert.equal(wakeRequests, 1, "requests screen Wake Lock when visible");
    assert.equal(audioConstructions, 0, "does NOT construct AudioContext before user gesture");

    // First user gesture starts 12 Hz / 0.0006 infrasonic audio
    keepAlive.notifyUserGesture();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(audioConstructions, 1);
    assert.equal(audioInstances[0].osc.frequency.value, M.KEEP_ALIVE_FREQ_HZ);
    assert.equal(audioInstances[0].gain.gain.rampedTo, M.KEEP_ALIVE_GAIN);
    assert.equal(audioInstances[0].state, "running");

    // Disabling releases locks & suspends audio
    keepAlive.setEnabled(false);
    await new Promise(r => setTimeout(r, 75));
    assert.equal(lockResolvedCount, 1, "Web Lock released when disabled");
    assert.equal(wakeReleases, 1, "Wake Lock released when disabled");
    assert.equal(audioInstances[0].suspendCount, 1, "AudioContext suspended when disabled");

    // Re-enabling re-acquires locks & resumes audio
    keepAlive.setEnabled(true);
    await new Promise(r => setTimeout(r, 15));
    assert.equal(lockRequests, 2);
    assert.equal(wakeRequests, 2);
    assert.equal(audioInstances[0].resumeCount >= 2, true);
    assert.equal(audioInstances[0].state, "running");

    // Title screen: beforeunload must NOT call preventDefault
    inGame = false;
    let prevented = false;
    fakeWin.dispatch("beforeunload", { preventDefault() { prevented = true; } });
    assert.equal(prevented, false, "title screen does not block beforeunload");
    assert.equal(saveReasons.length, 0);

    // In-game: triggers autosaves and blocks beforeunload
    inGame = true;
    fakeDoc.hidden = true;
    fakeDoc.dispatch("visibilitychange", {});
    fakeDoc.dispatch("freeze", {});
    fakeWin.dispatch("pagehide", {});
    fakeWin.dispatch("beforeunload", { preventDefault() { prevented = true; } });
    assert.equal(prevented, true, "in-game browser mode prevents accidental tab close");
    assert.deepEqual(saveReasons, ["hidden", "freeze", "pagehide", "beforeunload"]);

    // Dispose browser keepAlive before testing non-browser isolation on same fakeWin
    keepAlive.dispose();
    keepAlive = null;
    assert.equal(fakeWin._listeners.get("beforeunload")?.size ?? 0, 0, "dispose removes window listeners");
    assert.equal(fakeDoc._listeners.get("visibilitychange")?.size ?? 0, 0, "dispose removes document listeners");

    // Non-browser mode: never constructs audio or blocks beforeunload
    const nativeKa = new M.TabKeepAlive({
      enabled: true,
      isBrowser: false,
      autoSaveIntervalMs: 0,
      isInGame: () => true,
      canAutoSave: () => true,
      performAutoSave: () => true,
    });
    nativeKa.notifyUserGesture();
    assert.equal(audioConstructions, 1, "non-browser skips Web Audio keep-alive");
    let nativePrevented = false;
    fakeWin.dispatch("beforeunload", { preventDefault() { nativePrevented = true; } });
    nativeKa.dispose();
    assert.equal(nativePrevented, false, "non-browser never blocks window close");
  } finally {
    keepAlive?.dispose();
    if (origWinDesc) Object.defineProperty(globalThis, "window", origWinDesc); else delete globalThis.window;
    if (origDocDesc) Object.defineProperty(globalThis, "document", origDocDesc); else delete globalThis.document;
    if (origNavDesc) Object.defineProperty(globalThis, "navigator", origNavDesc); else delete globalThis.navigator;
  }
});

await testHiddenFrames(M, test);

console.log(`[keep_alive_tests] passed=${passed} failed=${failed}`);
if (failed > 0) process.exit(1);
