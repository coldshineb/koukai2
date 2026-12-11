// tools/emu/story_case_tests.mjs — 共用剧本里几段有分支的剧情：按事先准备好的状态进入建筑，检查走了哪条分支、结果对不对。
// 覆盖：第 0 章事务所委托（声望够不够）、第 3 章送信（按时 / 迟到 / 放弃 / 过期）、第 5 章寻人、第 10 章王宫找珍宝，
// 以及 6 位主角的开场。每个入口在初始世界上的完整行为另有 story_replay_tests.mjs 比对。
import { readAssetJson } from "./assets.mjs";
import readWorldSeed from "./world_seed.cjs";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { createRequire } from "node:module";

const bundled = buildSync({
  stdin: { resolveDir: process.cwd(), loader: "ts", contents: [
    'export { GameState } from "./web/src/model/state.ts";',
    'export { StorySession, ENV_COMMON, ENV_HERO } from "./web/src/game/story/session";',
    'export { heroFleet } from "./web/src/model/world_helpers";',
    'export { OptionFlag } from "./web/src/model/flags";',
  ].join("\n") },
  platform: "node", format: "cjs", bundle: true, write: false,
}).outputFiles[0].text;
const box = { exports: {} };
new Function("module", "exports", "require", bundled)(box, box.exports, createRequire(import.meta.url));
const M = box.exports;
const world = readWorldSeed("data/world.json");
const stories = {};
for (let n = 0; n < 7; n++) stories[n] = readAssetJson(`web/assets/scenario/story${n}.json`);
const noop = () => {};

/** 新世界；日期 22 年 4 月 10 日，yesNo 是依次回答的是 / 否 */
function make({ port, hero = 0, yesNo = [] }) {
  const state = M.GameState.fromCurrentState(structuredClone(world));
  const m = state.model, g = m.globals;
  Object.assign(g, { hero, port, year: 22, month: 4, day: 10, time: 18, money: 1000 });
  g.options |= M.OptionFlag.SCENARIO;
  const texts = [];
  let answer = 0;
  const host = {
    openWindow: noop, closeWindow: noop, clearWindowText: noop, selectWindow: noop, drawFace: noop,
    showText: t => texts.push(String(t)), showTextUtf8: t => texts.push(String(t)), selectMenuUtf8: () => 0, waitKey: noop, playMusic: noop, showPicture: noop, closeAllPictures: noop,
    confirmYesNo: () => { if (answer >= yesNo.length) throw Error("没准备第 " + (answer + 1) + " 个是 / 否的回答"); return yesNo[answer++]; },
    selectMenu: () => 0, refreshPanels: noop, screenOp: noop, recalcFleetStrength: () => true, resumeFleet: () => true,
  };
  const c = { campaign: "uw2", state, sys: { rng: { random: () => 0 } },
    rt: { year: 22, month: 4, day: 10, time: 18 }, storyHost: host, storyData: { story: stories } };
  const sc = new M.StorySession(c);
  const said = s => texts.some(t => t.includes(s));
  return { state, m, g, sc, texts, said, answered: () => answer };
}
/** 在当前港进入建筑 kind，触发并跑完剧情；返回是否触发 */
async function enter(h, env, kind) {
  const hit = await h.sc.check(env, h.g.port, kind);
  if (hit === 1) await h.sc.run(env);
  return hit === 1;
}
const common = (h, chap, sec, vars = {}, flags = {}) => {
  Object.assign(h.g, { commonChap: chap, commonSec: sec });
  h.sc.runner.env = M.ENV_COMMON;
  for (const [k, v] of Object.entries(vars)) h.sc.runner.writeValue(k, v);
  for (const [k, v] of Object.entries(flags)) h.sc.runner.writeFlag(k, v);
};
const readVar = (h, k) => { h.sc.runner.env = M.ENV_COMMON; return h.sc.runner.readValue(k); };
const readFlag = (h, k) => { h.sc.runner.env = M.ENV_COMMON; return h.sc.runner.readFlag(k); };
const day = (y, mo, d) => (y * 12 + mo) * 30 + d;

let count = 0;
async function test(label, fn) { await fn(); count++; console.log("OK  ", label); }

// ---- 第 0 章：事务所委托 ----
await test("第 0 章事务所：声望不足时不提王宫委托", async () => {
  const h = make({ port: 0 });
  common(h, 0, 0);
  const hd = h.m.heroInfo(0);
  Object.assign(hd, { tradeFame: 0, pirateFame: 0, adventureFame: 0, rank: 0 });
  assert.equal(await enter(h, M.ENV_COMMON, 6), true);
  assert.equal(readFlag(h, "chapter.commissionFameEligible"), false);
});
await test("第 0 章事务所：声望刚好到门槛时准备王宫委托（委托种类 6 起）", async () => {
  const h = make({ port: 0 });
  common(h, 0, 0);
  const hd = h.m.heroInfo(0);
  Object.assign(hd, { tradeFame: 4500, pirateFame: 0, adventureFame: 0, rank: 2 });   // 门槛 = (爵位 + 1)² × 500
  assert.equal(await enter(h, M.ENV_COMMON, 6), true);
  assert.equal(readFlag(h, "chapter.commissionFameEligible"), true);
  assert.ok(readVar(h, "royalRequestKind") >= 6);
});

// ---- 第 3 章：送信（那不勒斯 #12 → 威尼斯 #13） ----
// 剧本里「目的港名」存的是指向港口名的引用
const namePort = (h, k, port) => { h.sc.runner.env = M.ENV_COMMON; h.sc.runner.writeValue(k, h.sc.mem.select("ports", port, "name")); };
const courier = { contractOriginPort: 12, contractDestination: 13, contractReward: 700, contractFameReward: 50, contractDeadline: day(22, 5, 10) };
await test("第 3 章送信：期限内到威尼斯事务所 → 记为按时送到", async () => {
  const h = make({ port: 13 });
  common(h, 3, 0, courier);
  await enter(h, M.ENV_COMMON, 6);
  assert.equal(readFlag(h, "chapter.completedOnTime"), true);
  assert.equal(readFlag(h, "chapter.completedLate"), false);
  assert.equal(h.g.commonChap, 3);
});
await test("第 3 章送信：过了期限才到威尼斯 → 记为迟到", async () => {
  const h = make({ port: 13 });
  common(h, 3, 0, { ...courier, contractDeadline: day(22, 4, 1) });
  await enter(h, M.ENV_COMMON, 6);
  assert.equal(readFlag(h, "chapter.completedOnTime"), false);
  assert.equal(readFlag(h, "chapter.completedLate"), true);
});
await test("第 3 章送信：按时送到后回那不勒斯 → 拿全额酬金和声望，本章结束", async () => {
  const h = make({ port: 12 });
  common(h, 3, 0, courier, { "chapter.completedOnTime": true });
  const fame = h.m.heroInfo(0).tradeFame;
  await enter(h, M.ENV_COMMON, 6);
  assert.equal(h.g.money, 1700);
  assert.equal(h.m.heroInfo(0).tradeFame, fame + 50);
  assert.notEqual(h.g.commonChap, 3);
});
await test("第 3 章送信：迟到后回那不勒斯 → 酬金减半，没有声望", async () => {
  const h = make({ port: 12 });
  common(h, 3, 0, courier, { "chapter.completedLate": true });
  const fame = h.m.heroInfo(0).tradeFame;
  await enter(h, M.ENV_COMMON, 6);
  assert.equal(h.g.money, 1350);
  assert.equal(h.m.heroInfo(0).tradeFame, fame);
  assert.ok(h.said("酬金只给一半"));
  assert.notEqual(h.g.commonChap, 3);
});
await test("第 3 章送信：没送就回那不勒斯，选「否」继续做 → 任务保留，不扣声望", async () => {
  const h = make({ port: 12, yesNo: [false] });
  common(h, 3, 0, courier);
  h.m.heroInfo(0).tradeFame = 1000;
  namePort(h, "contractPortName", 13);
  await enter(h, M.ENV_COMMON, 6);
  assert.equal(h.answered(), 1);
  assert.equal(h.m.heroInfo(0).tradeFame, 1000);
  assert.deepEqual([h.g.commonChap, h.g.commonSec], [3, 0]);
});
await test("第 3 章送信：没送就回那不勒斯，选「是」放弃 → 商人声望打九折，本章结束", async () => {
  const h = make({ port: 12, yesNo: [true] });
  common(h, 3, 0, courier);
  h.m.heroInfo(0).tradeFame = 1000;
  namePort(h, "contractPortName", 13);
  await enter(h, M.ENV_COMMON, 6);
  assert.equal(h.m.heroInfo(0).tradeFame, 900);
  assert.notEqual(h.g.commonChap, 3);
});
await test("第 3 章送信：过了期限还没送 → 商人声望打八折，本章结束", async () => {
  const h = make({ port: 12 });
  common(h, 3, 0, { ...courier, contractDeadline: day(22, 4, 1) });
  h.m.heroInfo(0).tradeFame = 1000;
  namePort(h, "contractPortName", 13);
  await enter(h, M.ENV_COMMON, 6);
  assert.ok(h.said("期限已经过了"));
  assert.equal(h.m.heroInfo(0).tradeFame, 800);
  assert.notEqual(h.g.commonChap, 3);
});

// ---- 第 5 章：威尼斯银行的寻人委托 ----
for (const difficulty of [0, 1]) {
  await test(`第 5 章寻人（难度 ${difficulty}）：接下 → 对象在${difficulty ? "远" : "近"}处的港口，定下酬金和期限`, async () => {
    const h = make({ port: 13, yesNo: [true] });
    common(h, 5, 0, { contractDifficulty: difficulty });
    await enter(h, M.ENV_COMMON, 8);
    const who = readVar(h, "contractDestination");
    assert.ok(who >= 79 && who < 120);
    const stay = h.m.person(who).stayPort;
    assert.ok(stay !== null && (difficulty ? stay >= 42 : stay <= 41));
    assert.equal(readVar(h, "contractReward"), difficulty ? 20000 : 5000);
    assert.equal(readVar(h, "contractDeadline"), day(22, 4 + (difficulty ? 3 : 1), 10));
    assert.deepEqual([h.g.commonChap, h.g.commonSec], [5, 1]);
  });
}
await test("第 5 章寻人：不接 → 托别人，本章结束", async () => {
  const h = make({ port: 13, yesNo: [false] });
  common(h, 5, 0, { contractDifficulty: 0 });
  await enter(h, M.ENV_COMMON, 8);
  assert.ok(h.said("那我只好托别人了。"));
  assert.notEqual(h.g.commonChap, 5);
});

// ---- 第 10 章：夜里去母港王宫交珍宝 ----
function palace(yesNo, setup) {
  const h = make({ port: 0, yesNo });
  common(h, 10, 2, { contractQuantity: 10 });
  M.heroFleet(h.m).homePort = 0;
  for (let i = 0; i < 100; i++) h.m.discovery(i).flags &= ~0x20;   // 没有「调查过、还没报告」的发现物
  setup?.(h);
  return h;
}
// 第 5 号发现物：调查过、还没报告
const found = (h, importance) => { const d = h.m.discovery(5); d.flags = (d.flags & ~0xb0) | 0x20; d.importance = importance; };
const fames = h => { const d = h.m.heroInfo(0); return [d.tradeFame, d.pirateFame, d.adventureFame]; };
await test("第 10 章王宫：没有新珍宝，选「否」→ 什么都不变", async () => {
  const h = palace([false]);
  const before = fames(h);
  await enter(h, M.ENV_COMMON, 21);
  assert.ok(h.said("还没找到"));
  assert.deepEqual(fames(h), before);
  assert.equal(h.g.commonChap, 10);
});
await test("第 10 章王宫：没有新珍宝，选「是」拒绝 → 三种声望减半，本章结束", async () => {
  const h = palace([true], h => Object.assign(h.m.heroInfo(0), { tradeFame: 1000, pirateFame: 300, adventureFame: 51 }));
  await enter(h, M.ENV_COMMON, 21);
  assert.deepEqual(fames(h), [500, 150, 25]);
  assert.notEqual(h.g.commonChap, 10);
});
await test("第 10 章王宫：交上足够贵重的珍宝 → 记为已报告、爵位 +1，本章结束", async () => {
  const h = palace([], h => found(h, 50));
  const rank = h.m.heroInfo(0).rank;
  await enter(h, M.ENV_COMMON, 21);
  assert.ok(h.m.discovery(5).flags & 0x10);
  assert.equal(h.m.heroInfo(0).rank, rank + 1);
  assert.notEqual(h.g.commonChap, 10);
});
await test("第 10 章王宫：珍宝不够贵重 → 记为已报告，还差的价值继续累计", async () => {
  const h = palace([], h => found(h, 4));
  const rank = h.m.heroInfo(0).rank;
  await enter(h, M.ENV_COMMON, 21);
  assert.ok(h.m.discovery(5).flags & 0x10);
  assert.equal(h.m.heroInfo(0).rank, rank);
  assert.equal(readVar(h, "contractQuantity"), 6);
  assert.equal(h.g.commonChap, 10);
});

// ---- 6 位主角的开场：在起始港的各个建筑里，至少有一处会触发开场剧情并说话 ----
for (const [hero, name] of ["约翰", "卡特琳娜", "奥托", "恩斯特", "皮耶德", "阿兰"].entries()) {
  await test(`${name}的开场剧情能触发并说话`, async () => {
    const sec = stories[hero + 1].chapters[0].sections[0];
    const spots = sec.triggers.filter(tr => tr.port < 160 && tr.building !== 255);
    let talked = 0;
    for (const tr of spots) {
      const h = make({ port: tr.port, hero, yesNo: Array(8).fill(true) });
      Object.assign(h.g, { heroChap: 0, heroSec: 0 });
      assert.equal(await enter(h, M.ENV_HERO, tr.building), true, `${name} 在 ${tr.buildingLabel} 没有触发`);
      if (h.texts.length) talked++;
    }
    assert.ok(talked > 0, `${name} 的开场在 ${spots.length} 处建筑都没说话`);
  });
}

console.log(`[story_cases] ${count}/${count} passed`);
