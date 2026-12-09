import assert from "node:assert/strict";

export async function testHiddenFrames(M, test) {
  await test("Hidden simulation has a single owner, pauses if disabled/frozen/pagehidden and never replays suspended time", () => {
    const original = Object.fromEntries(["window", "document", "navigator", "setInterval", "clearInterval"].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
    const put = (k, value) => Object.defineProperty(globalThis, k, { configurable: true, writable: true, value });
    const target = hidden => Object.assign(new EventTarget(), { hidden });
    const win = target(false), doc = target(false), timers = new Map();
    const fire = (obj, name) => obj.dispatchEvent(new Event(name));
    const timerFor = ms => [...timers.values()].filter(t => t.ms === ms);
    let nextId = 1, driver, playing = true, frames = 0, wall = 1000;
    const saves = [];
    try {
      put("window", win); put("document", doc); put("navigator", {});
      put("setInterval", (fn, ms) => { const id = nextId++; timers.set(id, { fn, ms }); return id; });
      put("clearInterval", id => timers.delete(id));
      const sys = new M.Sys(); sys._frameDriverActive = true;
      driver = new M.TabKeepAlive({
        enabled: true, isBrowser: true, autoSaveIntervalMs: 5000, minAutoSaveGapMs: 0,
        isInGame: () => playing, canAutoSave: () => playing,
        performAutoSave: reason => { saves.push(reason); return true; },
        onFrameBoundary: () => sys.resetFrameTime(),
        onHiddenFrame: () => { frames++; sys.advanceFrame(wall); },
      });
      assert(driver.canPresentFrame); assert.equal(timerFor(50).length, 0);
      sys.advanceFrame(wall); sys.timer.set(100);
      doc.hidden = true; fire(doc, "visibilitychange"); fire(doc, "visibilitychange");
      assert(!driver.canPresentFrame); assert.equal(timerFor(50).length, 1);
      const hidden = timerFor(50)[0].fn;
      wall += 1000; hidden(); const base = sys.lastFrameMs;
      playing = false; hidden(); assert.equal(frames, 1, "title screen does not advance");
      playing = true; wall += 50; hidden(); assert.equal(sys.lastFrameMs, base + 50);
      const remain = sys.timer.get(); assert(remain < 100);
      timerFor(5000)[0].fn(); assert(saves.includes("interval"), "ongoing hidden progress is saved");
      fire(doc, "freeze"); assert.equal(timerFor(50).length, 0); hidden(); assert.equal(frames, 2);
      fire(doc, "resume"); assert.equal(timerFor(50).length, 1); wall += 24*3600*1000;
      timerFor(50)[0].fn(); assert.equal(sys.lastFrameMs, base + 50); assert.equal(sys.timer.get(), remain);
      wall += 5000; timerFor(50)[0].fn(); assert.equal(sys.lastFrameMs, base + 130, "one delayed delivery is bounded, not banked");
      driver.setEnabled(false); assert.equal(timerFor(50).length, 0); assert(!driver.canPresentFrame);
      const n = frames, stamp = sys.lastFrameMs; hidden(); assert.equal(frames, n);
      fire(win, "pagehide"); assert(saves.includes("pagehide")); assert.equal(timerFor(50).length, 0);
      driver.setEnabled(true); assert.equal(timerFor(50).length, 0, "bfcache page remains suspended");
      doc.hidden = false; fire(win, "pageshow"); fire(doc, "visibilitychange");
      assert(driver.canPresentFrame); hidden(); assert.equal(frames, n);
      wall += 48*3600*1000; sys.advanceFrame(wall); assert.equal(sys.lastFrameMs, stamp);
      wall += 16; sys.advanceFrame(wall); assert.equal(sys.lastFrameMs, stamp + 16);
      driver.dispose(); assert.equal(timers.size, 0);
    } finally {
      driver?.dispose();
      for (const [k, desc] of Object.entries(original)) { if (desc) Object.defineProperty(globalThis, k, desc); else delete globalThis[k]; }
    }
  });
}
