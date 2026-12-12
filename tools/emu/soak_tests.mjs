// node tools/emu/soak_tests.mjs [days] [seed] [presetFilter]
// 随机试玩：从 web/assets/presets 的预设存档出发，用真实的 GameClock 主循环推进时间
// （舰队 AI、月末年末、天候、海上移动、靠港、发现物、剧情、海战、单挑）。
// 界面换成自动应答的桩；主角的港内行动 / 海上操舵 / 剧情选项由机器人随机决定；海战里主角旗舰也交给电脑 AI。
// 每天结束检查一次世界状态：所有数值字段必须是有限整数。出错时打印预设、种子和天数，同样的参数可以复现。
import assert from "node:assert/strict";
import fs from "node:fs";
import { buildSync } from "esbuild";
import readWorldSeed from "./world_seed.cjs";

const entry = `
  export { GameState } from "./web/src/model/state.ts";
  export { GameClock } from "./web/src/app/clock.ts";
  export { Title } from "./web/src/app/title.ts";
  export { SeaScene } from "./web/src/scenes/sea.ts";
  export { loadPortAssets } from "./web/src/scenes/port/util.ts";
  export { NavalBattle } from "./web/src/scenes/battle.ts";
  export { Duel, duelFromStory } from "./web/src/scenes/duel.ts";
  export { Rng } from "./web/src/platform/sys.ts";
  export { createDefaultPrefs } from "./web/src/platform/prefs.ts";
  export { isCircleWaterClear, shipCollisionRadiusAt, wrapDeltaX } from "./web/src/game/sea_physics.ts";
  export { createTextSystem } from "./web/src/ui/text_system.ts";
  export { NAME_CATALOG } from "./web/src/text/name_catalog.ts";
  export { GameConst, SeaFlag2, ShipSlotFlag } from "./web/src/model/flags.ts";
  export { fleetShipSlot } from "./web/src/model/world_helpers.ts";
`;
const built = buildSync({ stdin: { contents: entry, resolveDir: process.cwd(), loader: "ts" }, platform: "node", format: "esm", bundle: true, write: false });
const M = await import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].contents).toString("base64"));

const DAYS = +(process.argv[2] ?? 200);
const SEED = +(process.argv[3] ?? 1);
const FILTER = process.argv[4] ?? "";
const ASSETS = "web/assets";
const ALL_PRESETS = fs.readdirSync(ASSETS + "/presets").filter(f => /^(uw2|gaiden)_h\d_c\d+\.json$/.test(f)).sort();
const PRESETS = ALL_PRESETS.filter(file => file.includes(FILTER));
assert.ok(PRESETS.length, "没有匹配的预设存档");
assert.ok(Number.isInteger(DAYS) && DAYS > 0, "长测天数必须是正整数");

// fetch → 读本地文件（游戏用 ./assets/… 或 web/assets/…）
globalThis.fetch = async url => {
  const p = String(url).replace(/^\.\/assets\//, ASSETS + "/");
  if (!fs.existsSync(p)) return { ok: false, status: 404, json: async () => null };
  return { ok: true, status: 200, json: async () => JSON.parse(fs.readFileSync(p, "utf8").replace(/^\uFEFF/, "")) };
};

// 界面桩用的随机数（和游戏的 rng 分开，保证同种子可复现）
class BotRng {
  constructor(s) { this.s = (Math.imul(s, 2654435761) >>> 0) || 1; }
  next() { this.s ^= this.s << 13; this.s >>>= 0; this.s ^= this.s >>> 17; this.s ^= this.s << 5; this.s >>>= 0; return this.s / 4294967296; }
  int(n) { return Math.floor(this.next() * n); }
}

const touched = new Map();
/** 自动应答桩：任意属性都是可调用的桩，调用结果也是桩；当数字用时是 0，不是 thenable。记录被调用的路径。 */
function stub(path, overrides = {}) {
  return new Proxy(function () {}, {
    get(_t, k) {
      if (k === "then") return undefined;
      if (k === Symbol.toPrimitive) return () => 0;
      if (k === Symbol.iterator) return function* () {};
      if (typeof k === "symbol") return undefined;
      if (k in overrides) return overrides[k];
      return stub(path + "." + k);
    },
    set(_t, k, v) { overrides[k] = v; return true; },
    has(_t, k) { return k in overrides; },
    apply() { touched.set(path, (touched.get(path) ?? 0) + 1); return stub(path + "()"); },
  });
}

function makeContext(bot, stats) {
  const world = readWorldSeed("data/world.json");
  const state = M.GameState.fromCurrentState(world);
  const sys = stub("sys", {
    rng: new M.Rng(SEED * 7919 + 17), timeScale: 1, speed: 2, keybuf: [], mouse: { x: 320, y: 200, buttons: 0 },
    waitTicks: async () => {}, waitTenths: async () => {}, waitOrKey: async () => 0, waitOrKeyTenths: async () => 0,
    _frameDriverActive: true, lastFrameMs: 0,
    poll: async () => { sys.lastFrameMs += 16; }, kbhit: () => false, getKey: () => 0, readRaw: () => 0, translate: () => 0, flush() {},
    heldDirKey: () => 0, heldDirVector: () => null, clearHeldDirs() {},
    mouseLeft: () => 0, mouseRight: () => 0, mouseAny: () => 0, mouseEvent: () => 0x80, mousePos: () => ({ x: 320, y: 200 }),
  });
  const palette = stub("palette", {
    ending: 0, fadeState: 0, target: null, T: { night: 0, dawn: 0, day: 0, dusk: 0, overcast: 0 },
    cur: { set() {} },
    timeTransition: () => 0, fadeStepSync: () => 0, fadeStepTarget: async () => 0,
    fadeToTarget: async () => {}, fadeBlack: async () => {}, fadeIn: async () => {}, selectTimePalette() {}, setTarget() {}, writeDAC() {},
  });
  const menu = stub("menu", {
    waitPrompt: async () => {}, waitRelease: async () => {}, source: () => 0,
    waitPress: async () => {}, readEvent: () => 0x0d,
    disabled: 0, mouseFlag: 0, wideMenuTitle: "", wideAnchorCmd: 0,
    // 菜单：随机选一项，偶尔取消
    popupMenu: async (table, cancelable) => (cancelable && bot.int(6) === 0) ? 0xff : bot.int(Math.max(1, table?.length ?? 1)),
    listMenu: async (_x, _y, table, cancelable) => (cancelable && bot.int(6) === 0) ? 0xff : bot.int(Math.max(1, table?.length ?? 1)),
    listMenuKeep: async (_x, _y, table, cancelable) => (cancelable && bot.int(6) === 0) ? 0xff : bot.int(Math.max(1, table?.length ?? 1)),
    yesNo: async () => bot.int(2),
  });
  const c = {
    state, sys, palette, menu, ASSETS, campaign: "uw2", initWorld: world, _uw2InitWorld: world,
    prefs: M.createDefaultPrefs(), names: M.NAME_CATALOG, noEvents: false,
    scr: stub("scr"), bgm: stub("bgm"), sfx: stub("sfx"), art: stub("art"), shell: stub("shell"),
    options: { animate: false },
    numpad: { input: async (min, max, opts) => (bot.int(8) === 0 ? (opts?.cancelReturnsNull ? null : 0) : min + bot.int(Math.max(1, max - min + 1))) },
    listSel: { select: async (_kind, items) => (!items.length || bot.int(6) === 0) ? -1 : bot.int(items.length) },
    cellSel: { selectWideSeaWorld: async () => null, selectBattleCell: async () => (bot.int(6) === 0 ? -1 : bot.int(13 * 12)) },
    nameInput: { prompt() {}, run: async () => 3 },
  };
  const nodes = JSON.parse(fs.readFileSync(ASSETS + "/data/mapnodes.json", "utf8")).nodes;
  c.mapNodes = nodes; c.mapNodePositions = nodes.map(({ x, y }) => ({ x, y }));
  c.ui = stub("ui", {
    primitives: stub("ui.primitives", {
      setDialog() {}, showStoryCard: async () => {}, notice: async () => {}, showInfoLines: async () => 0,
      pickLandingCell: async (_sea, cells) => (bot.int(6) === 0 ? null : bot.int(cells.length)),
      pickDuelMove: async () => bot.int(4),
      // 目的地：离主角最近的 8 个港口里随机挑一个
      selectSeaWorldTarget: async (fx, fy) => {
        const m = c.state.model, d = [];
        for (let p = 0; p < 100; p++) {
          const P = m.port(p), dx = Math.abs(P.x - fx) % 2160;
          d.push([Math.hypot(Math.min(dx, 2160 - dx), P.y - fy), P]);
        }
        d.sort((a, b) => a[0] - b[0]);
        const P = d[1 + bot.int(8)][1];
        return { wx: P.x, wy: P.y };
      },
    }),
    stage: stub("ui.stage", {
      hasActiveTitleScreen: () => false,
      translateSeaInput: ({ key }) => key,
      preloadBattleAssets: async () => {},
    }),
    workbenches: stub("ui.workbenches", { runBattleCaptureSelect: async () => [] }),
  });
  c.storyHost = {
    openWindow() {}, closeWindow: async () => {}, clearWindowText() {}, selectWindow() {}, drawFace() {},
    showText() {}, waitKey: async () => {},
    selectMenu: async labels => bot.int(Math.max(1, labels.length)),
    confirmYesNo: async () => bot.int(2) === 0,
    playMusic() {}, playGaidenMusic() {}, showPicture: async () => {}, showBlackoutText: async () => {},
    closeAllPictures() {}, sleep: async () => {}, screenOp: async () => {}, discardItem: async () => {},
    refreshBuilding: async () => {}, refreshPanels() {},
    recalcFleetStrength: ref => { if (ref > 0 && ref <= 70) { c.seaScene.ai.strength(ref); return true; } return false; },
    resumeFleet: ref => { if (ref > 0 && ref <= 70) { c.seaScene.ai.resume(ref); return true; } return false; },
    runDuel: (sc, person, duelVar) => M.duelFromStory(sc, person, duelVar),
    triggerEnding: async code => { stats.ending = code; c.palette.ending = 0x7f; },
  };
  return { c, state };
}

function checkWorld(tag, value, path = "") {
  if (typeof value === "number") {
    assert.ok(Number.isInteger(value), `${tag}: ${path} = ${value}`);
    return;
  }
  if (!value || typeof value !== "object") return;
  if (ArrayBuffer.isView(value)) return;
  for (const [k, v] of Object.entries(value)) checkWorld(tag, v, path + "." + k);
}

// 海战：主角旗舰也由电脑指挥；单挑不等动画
M.NavalBattle.prototype.playerTurn = function () { return this.cpuTurn(); };
M.Duel.prototype.wait = async () => {};
let current = null;
for (const [Cls, name, key] of [[M.NavalBattle, "run", "battles"], [M.Duel, "body", "duels"]]) {
  const real = Cls.prototype[name];
  Cls.prototype[name] = function (...a) { if (current) current[key]++; return real.apply(this, a); };
}

const { fleetShipSlot, SeaFlag2, ShipSlotFlag, isCircleWaterClear, shipCollisionRadiusAt, wrapDeltaX } = M;
// 建筑 / 登陆这类界面很重的流程：出错先记下来（可能是界面桩不够像），最后统一打印
const visitErrors = new Map();
async function visit(kind, fn) {
  if (current) current[kind] = (current[kind] ?? 0) + 1;
  try { await fn(); } catch (e) {
    const at = String(e?.stack ?? "").split("\n").slice(1, 4).map(s => s.trim()).join(" | ").replace(/data:text\/javascript;base64,[A-Za-z0-9+/=]+/g, "<bundle>");
    const key = `${kind}: ${e?.message ?? e} @ ${at}`;
    visitErrors.set(key, (visitErrors.get(key) ?? 0) + 1);
    if (current) current.failed = true;
  }
}
async function session(file, k, stats) {
  const tag = `${file} seed ${SEED}/${k}`;
  // 只重跑报错预设时也必须得到全量长测中的同一串操作。
  const bot = new BotRng(SEED * 31 + ALL_PRESETS.indexOf(file) * 101 + k);
  current = stats;
  const { c, state } = makeContext(bot, stats);
  Object.assign(c, await M.createTextSystem({ ASSETS, sys: c.sys, scr: c.scr, art: c.art }));
  const slot = JSON.parse(fs.readFileSync(ASSETS + "/presets/" + file, "utf8"));
  assert.ok(await new M.Title(c).applySaveSlot(slot), tag + ": 预设读取失败");
  const g = state.model.globals;

  const clock = new M.GameClock(c);
  c.clock = clock;
  c.portAssets = await M.loadPortAssets(c);
  const sea = new M.SeaScene(c, c.portAssets);
  sea.clock = clock; clock.portScene = sea; c.seaScene = sea;

  // 机器人：港内每次行动随机花掉 1..12 格时间，多数时候补满水和食物，一定概率出航
  sea.action = async function () {
    const m = this.m, F = m.fleet(m.heroPerson().fleet);
    let ships = 0, ready = true;
    for (let i = 0; i < M.GameConst.FLEET_SHIPS; i++) {
      const S = fleetShipSlot(F, i);
      if ((S.flags & ShipSlotFlag.STATE_MASK) !== ShipSlotFlag.ACTIVE) continue;
      ships++;
      const C = m.crewSlot(i);
      if (bot.int(10) < 8) {
        C.water = Math.max(C.water, 200); C.food = Math.max(C.food, 200);
        S.crew = Math.max(S.crew, Math.min(m.ship(S.ship).maxCrew, 40));
      }
      if (S.crew * C.lookRatio < 100) ready = false;
    }
    if (ships && ready && bot.int(10) === 0) {
      const { waterDays, foodDays } = this.commandsObj().orderSummary();
      const days = Math.min(waterDays, foodDays);
      if (days > 0) {
        const pid = m.globals.port;
        assert.ok(await this.departFromPort(days), tag + ": 码头出航失败");
        assert.equal(this.nearbyDockPort(), pid, tag + ": 出港后不在本港码头");
        lastPos = null; stuck = 0; atSea = 0;
        stats.departures++;
        return 1;
      }
    } else if (bot.int(3) === 0) await visit("building", () => this.b.enter(bot.int(12)));
    return 1 + bot.int(12);
  };
  // 机器人：海上没有目的地就挑一个附近的港口委任航行，偶尔手动换方向
  const realHeroMove = sea.heroMove;
  const DX = [0, 1, 1, 1, 0, -1, -1, -1], DY = [-1, -1, 0, 1, 1, 1, 0, -1];
  let lastPos = null, stuck = 0, atSea = 0;
  sea.heroMove = async function () {
    const F = this.m.fleet(this.m.heroPerson().fleet), pos = this.getContinuousFleetPos(F);
    const [wx, wy] = pos;
    stuck = lastPos && Math.hypot(wrapDeltaX(lastPos[0], wx), lastPos[1] - wy) < 1e-5 ? stuck + 1 : 0;
    lastPos = pos;
    atSea++;
    if (bot.int(500) === 0) { await visit("land", () => this.landExplore()); return; }
    if (bot.int(600) === 0) {
      const p = 6 + bot.int(90), host = { c, scene: this, buildingKind: 0, closeAll: async () => {} };
      if (p !== this.m.globals.hero) { await M.duelFromStory(host, p); return; }
    }
    const t = c.rt.time;
    if (t >= 0x0f && t < 0x3c && bot.int(25) === 0) {
      const near = this.nearAdmirals(2);
      if (near.length) { await this.navalBattle(this.m.globals.hero, near[bot.int(near.length)], 0xff, 0xff); return; }
    }
    if (atSea > 72 * 6) {
      // 海上待太久：就近进港（等同于到港）
      let best = 0, bd = 1e9;
      for (let p = 0; p < 100; p++) {
        const P = this.m.port(p), dx = Math.abs(P.x - F.x) % 2160, d = Math.hypot(Math.min(dx, 2160 - dx), P.y - F.y);
        if (d < bd) { bd = d; best = p; }
      }
      assert.ok(this.teleportToPort(best), tag + ": 无法返回最近的港口");
      atSea = 0; stats.forcedDock = (stats.forcedDock ?? 0) + 1; return;
    }
    if (atSea > 72 && bot.int(2) === 0 && this.nearbyDockPort() !== null) {
      await this.dock();
      if (g.port !== null) return;
    }
    if (stuck > 6) {
      // 左上角落在陆格不等于搁浅。真正重叠时保留出错现场，委任航行交给游戏自行重规划。
      const land = (x, y) => this.isSeaTileLand(x, y);
      assert.ok(isCircleWaterClear(wx + 1, wy + 1, shipCollisionRadiusAt(wx, wy, land), land),
        tag + ": 船身与陆地持续重叠 " + pos);
      if (!(g.seaFlags2 & SeaFlag2.AUTO_MASK)) {
        const water = DX.map((_, d) => d).filter(d => !this.landAt(F.x + DX[d], F.y + DY[d]));
        if (water.length) this.steer(water[bot.int(water.length)]);
      }
      stuck = 0;
    } else if (bot.int(400) === 0) this.steer(bot.int(8));
    else if (!(g.seaFlags2 & SeaFlag2.AUTO_MASK) && bot.int(12) === 0) await this.chooseDest();
    return realHeroMove.call(this);
  };
  const realLost = sea.lost;
  sea.lost = async function () {
    const before = c.palette.ending;
    await realLost.call(this);
    if (process.env.SOAK_DEBUG && c.palette.ending && !before) {
      const m = this.m, F = m.fleet(m.heroPerson().fleet);
      console.log("  lost: fleet", m.heroPerson().fleet, "ships", JSON.stringify(Array.from({ length: 10 }, (_, i) => { const S = state.captureNamedState().tables.fleets[m.heroPerson().fleet].ships[i]; const C = m.crewSlot(i); return [S?.flags, S?.crew, C.water, C.food, C.captain]; })));
    }
  };
  const realEnter = sea.enter;
  sea.enter = async function (...a) { stats.dockings++; return realEnter.apply(this, a); };

  const realDay = clock.day;
  clock.day = async function () {
    await realDay.call(this);
    stats.days++;
    checkWorld(`${tag} day ${stats.days}`, state.captureNamedState());
    if (stats.days >= DAYS && !c.palette.ending) c.palette.ending = 0x7f;
  };
  try {
    if (g.port !== null) await sea.enter({ immediate: true });
    else await sea.enterSea({ immediate: true });
    await clock.mainLoop();
    if (c.palette.ending !== 0x7f) (stats.endings ??= []).push(stats.ending ?? c.palette.ending);
    delete stats.ending;
  } catch (e) {
    console.error(`[soak] ${tag} failed on day ${stats.days}`);
    console.error(String(e?.stack ?? e).replace(/data:text\/javascript;base64,[A-Za-z0-9+/=]+/g, "<bundle>").split("\n").slice(0, 16).join("\n"));
    process.exitCode = 1;
    stats.failed = true;
  }
  return stats;
}

// 碰到结局（全员失踪、战败…）就换个种子从同一个预设重开，直到凑满天数
async function soak(file) {
  const stats = { days: 0, battles: 0, duels: 0, departures: 0, dockings: 0 };
  for (let k = 0; k < 8 && stats.days < DAYS && !stats.failed; k++) await session(file, k, stats);
  if (stats.days < DAYS) stats.failed = true;
  return stats;
}

let failed = 0;
for (const file of PRESETS) {
  const t0 = Date.now();
  const s = await soak(file);
  if (s.failed) failed++;
  console.log(`[soak] ${file}: ${JSON.stringify(s)} ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}
if (process.env.SOAK_STUBS) for (const [k, v] of [...touched].sort()) console.log("  stub", k, v);
for (const [k, v] of visitErrors) console.log(`  [visit error ×${v}] ${k}`);
if (failed || visitErrors.size) process.exitCode = 1;
console.log(`[soak] ${PRESETS.length - failed}/${PRESETS.length} presets ran ${DAYS} days without error (seed ${SEED})`);
