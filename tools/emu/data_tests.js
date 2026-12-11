// data_tests.js — 现代世界数据 JSON 与初始状态快照往返
(function () {
const U = session.UI;
const readWorldSeed = require("./world_seed.cjs");
const world = readWorldSeed("data/world.json");
const out = [];
const st = U.GameState.fromCurrentState(world);
const snap = st.captureNamedState();
out.push(["named world snapshot round-trips", JSON.stringify(U.GameState.fromCurrentState(snap).captureNamedState()) === JSON.stringify(snap)]);
out.push(["party runtime is named data", st.session.party.crewIds.every(x => x === null) && st.session.party.waterRation === 100]);
console.log(out.map(([n, ok]) => (ok ? "OK  " : "FAIL") + " " + n).join("\n"));
if (out.some(([, ok]) => !ok)) throw new Error("Game data roundtrip test failed");
})();
