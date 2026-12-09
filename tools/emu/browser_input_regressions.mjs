import assert from "node:assert/strict";
import fs from "node:fs";

const tick = () => new Promise(r => setImmediate(r));
const event = fields => ({ preventDefault() {}, stopImmediatePropagation() {}, stopPropagation() {}, ...fields });

export async function testBrowserInteractions(M, test, withFakeDom) {
  await test("Gaiden full inventory: choose the named twentieth item, reconsider, discard and clear exactly its equipment bit", () =>
    withFakeDom(async ({ fakeDoc, fakeBody }) => {
      const json = name => JSON.parse(fs.readFileSync("web/assets/" + name + ".json", "utf8"));
      const schema = json("data/schema"), codec = new M.TextCodec(json("font/charmap"));
      const state = new M.GameState(M.encodeState(json("gaiden/data/world_miranda"), schema, codec), schema);
      state.setCampaign("gaiden");
      const m = state.model, host = new M.ModernScenarioHost({ state, codec }, fakeBody, () => null, {});
      for (let i = 0; i < 20; i++) m.setInventory(i, i + 1);
      m.item(20).kindFlags |= 0x10;
      const oldFlags = m.item(20).kindFlags;
      const closed = host.discardItem(), rows = () => fakeBody.querySelectorAll(".uw2-row-card");
      assert.equal(rows().length, 20);
      assert(rows().every((el, i) => el.textContent.includes(M.toSimp(codec.decode(m.item(i + 1).nameBytes).trim())) && !el.textContent.includes("#")));
      assert.match(rows()[19].textContent, /已装备/);
      rows()[19].click(); await tick();
      assert.equal(fakeDoc.activeElement.textContent, "重新选择");
      fakeDoc.activeElement.click(); await tick();
      assert.deepEqual(Array.from({ length: 20 }, (_, i) => m.inventory(i)), Array.from({ length: 20 }, (_, i) => i + 1));
      rows()[19].click(); await tick(); fakeBody.querySelector(".uw2-btn-danger").click(); await closed;
      assert.deepEqual(Array.from({ length: 20 }, (_, i) => m.inventory(i)), [...Array.from({ length: 19 }, (_, i) => i + 1), 255]);
      assert.equal(m.item(20).kindFlags, oldFlags & ~0x10);
      await host.discardItem(); assert.equal(rows().length, 0, "not full: no discard menu");
      m.setInventory(19, 1); m.item(1).kindFlags |= 0x10;
      M.discardInventorySlot(m, 19); assert(m.item(1).kindFlags & 0x10, "another equipped copy remains");
      M.discardInventorySlot(m, 0); assert(!(m.item(1).kindFlags & 0x10));
    }));

  await test("Nested modals own keys and context menu, trap Tab/Shift+Tab and restore focus after Escape", () =>
    withFakeDom(async ({ fakeDoc, fakeBody, fakeWin }) => {
      fakeDoc.querySelector = s => fakeBody.querySelector(s);
      const host = new M.ModernScenarioHost({}, fakeBody, () => null, {});
      let answer = "pending"; const done = host.confirmYesNo().then(v => { answer = v; });
      const promptButton = fakeDoc.activeElement;
      const modal = M.createDomModal({ title: "设置" });
      assert.equal(fakeDoc.activeElement, modal.modal);
      assert.equal(modal.modal.getAttribute("aria-modal"), "true");
      const first = modal.headerRight.children[0], last = fakeDoc.createElement("button"); modal.body.append(last);
      for (const el of [first, last]) {
        el.tabIndex = 0; el.matches = () => false; el.getClientRects = () => [{}];
      }
      const original = globalThis.getComputedStyle;
      globalThis.getComputedStyle = () => ({ visibility: "visible" });
      try {
        const key = (key, shiftKey = false) => fakeWin.dispatch("keydown", event({ key, shiftKey, target: fakeDoc.activeElement }));
        key("Tab"); assert.equal(fakeDoc.activeElement, first); key("Tab", true); assert.equal(fakeDoc.activeElement, last);
        key("Tab"); assert.equal(fakeDoc.activeElement, first);
        const child = M.createDomModal({ title: "确认" });
        key("Escape"); assert(!child.backdrop.isConnected); assert.equal(fakeDoc.activeElement, first);
        fakeWin.dispatch("contextmenu", event({ target: modal.modal })); key("N"); key("Escape"); await tick();
        assert.equal(answer, "pending"); assert(!modal.backdrop.isConnected); assert.equal(fakeDoc.activeElement, promptButton);
        key("y"); await done; assert.equal(answer, true);
      } finally {
        if (original === undefined) delete globalThis.getComputedStyle; else globalThis.getComputedStyle = original;
      }
    }));

  await test("Only a fresh short stage tap advances one dialogue; drag-return, hold, multi-finger and blur cancel", () =>
    withFakeDom(async ({ fakeWin, fakeDoc, fakeBody }) => {
      const stage = fakeDoc.createElement("div"), canvas = fakeDoc.createElement("canvas");
      stage.id = "uw2-stage"; stage.append(canvas); fakeBody.append(stage); fakeDoc.removeEventListener = () => {};
      const host = new M.ModernScenarioHost({}, stage, () => null, {});
      let page = 0;
      const done = (async () => { for (; page < 2; page++) await host.waitKey(); })();
      const p = (x, id = 1) => ({ identifier: id, clientX: x, clientY: 4 });
      const send = (kind, timeStamp, touches, changedTouches) => stage.dispatch("touch" + kind,
        event({ touches, changedTouches, target: canvas, timeStamp }));
      const start = (t, pts = [p(4)]) => send("start", t, pts, pts);
      const end = (t, pts = [p(4)]) => send("end", t, [], pts);
      start(0); send("move", 5, [p(40)], [p(40)]); end(10); await tick();
      start(100); end(700); start(800, [p(4), p(6, 2)]); end(840, [p(4), p(6, 2)]);
      start(900); fakeWin.dispatch("blur"); end(910); await tick(); assert.equal(page, 0);
      start(1000); end(1030); await tick(); assert.equal(page, 1);
      end(1031); stage.dispatch("click", event({ button: 0, target: canvas })); await tick(); assert.equal(page, 1);
      start(2000); end(2040); await done; assert.equal(page, 2);
    }));

  await test("Window blur, pagehide, tab hiding and touchcancel each release held buttons and steering", () =>
    withFakeDom(async ({ fakeWin, fakeDoc }) => {
      const docEvents = fakeDoc.createElement("div"); fakeDoc.addEventListener = docEvents.addEventListener;
      const canvas = fakeDoc.createElement("canvas"); canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 });
      const sys = new M.Sys(); M.bindInput(canvas, sys);
      for (const signal of ["blur", "pagehide", "visibilitychange", "touchcancel"]) {
        canvas.dispatch("mousedown", event({ button: 0, clientX: 4, clientY: 10 }));
        canvas.dispatch("mousedown", event({ button: 2, clientX: 4, clientY: 10 }));
        sys.pushKey(0x1c, 13); sys.setDirHeld("ArrowUp", 0x1e, true);
        assert.equal(sys.mouse.buttons, 3);
        if (signal === "visibilitychange") { fakeDoc.hidden = true; docEvents.dispatch(signal); }
        else if (signal === "touchcancel") canvas.dispatch(signal);
        else fakeWin.dispatch(signal);
        assert.deepEqual([sys.mouse.buttons, sys.mouse.dragActive, sys.mouse.lastClick, sys.heldDirKey(), sys.kbhit()], [0, false, null, 0, false]);
      }
    }));
}
