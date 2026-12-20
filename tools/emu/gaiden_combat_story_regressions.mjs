import { readAssetJson } from "./assets.mjs";
import readWorldSeed from "./world_seed.cjs";
// Real Salvador chapter 15/20 handlers, with hardware-facing combat/input stubbed.
import fs from "node:fs";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";

const bundle = buildSync({
  stdin: {
    contents: `
      export { GameState } from "./web/src/model/state.ts";
      export { StorySession, ENV_HERO, ENV_COMMON } from "./web/src/game/story/session.ts";
      export { Duel, duelFromStory, duelFromGaidenIntro, isGaidenIntroDuelWin } from "./web/src/scenes/duel.ts";
      export { NavalBattle, launchSeaFortressBattle } from "./web/src/scenes/battle.ts";
      export { GAIDEN_FORTRESS_BATTLE_UNAVAILABLE, prepareSeaFortressEnemyFleet } from "./web/src/domain/gaiden_fortress.ts";
      export { BattleCell, BATTLE_WIDTH } from "./web/src/model/battle_state.ts";
      export { SEA_BUF_SIZE } from "./web/src/data/sea_map.ts";
      export { writeStoryFlag, writeStoryValue, readStoryValue, readStoryFlag } from "./web/src/model/story/progress.ts";
      export { FleetAI } from "./web/src/game/fleetai.ts";
      export { FleetFlag, ShipSlotFlag, GameConst, OptionFlag, DiscoveryFlag } from "./web/src/model/flags.ts";
      export { NewGame } from "./web/src/game/newgame.ts";
      export { Rng } from "./web/src/platform/sys.ts";
      export { cannonGunnery } from "./web/src/data/battle_data.ts";
      export { cannonItems } from "./web/src/data/name_items.ts";
    `,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
});

const {
  GameState,
  StorySession, ENV_HERO, ENV_COMMON, Duel, duelFromStory, duelFromGaidenIntro, isGaidenIntroDuelWin, NavalBattle, launchSeaFortressBattle,
  GAIDEN_FORTRESS_BATTLE_UNAVAILABLE: unavailable, prepareSeaFortressEnemyFleet, BattleCell, BATTLE_WIDTH, SEA_BUF_SIZE,
  writeStoryFlag, writeStoryValue, readStoryValue, readStoryFlag, FleetAI, FleetFlag, ShipSlotFlag, GameConst, OptionFlag, DiscoveryFlag, NewGame, Rng, cannonGunnery, cannonItems,
} = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"));

const json = name => readAssetJson(new URL("../../web/assets/" + name, import.meta.url));
const world = readWorldSeed("gaiden/data/world_salvador.json");
const story0 = json("gaiden/scenario/story0.json");
const story1 = json("gaiden/scenario/story1.json");
const story2 = json("gaiden/scenario/story2.json");
const portAssets = { worldmap: new Uint8Array(0) };

const no = () => {};
const asyncNo = async () => {};

// The DOS fallback still reads the original six C strings through their DS pointer tables.
{
  const calls = [];
  const d = new Duel({
    ui: { primitives: { pickDuelMove: async () => null } },
    scr: {}, textOut: { puts: no }, printf: no,
    menu: { listMenuKeep: async (_x, _y, labels) => {
      calls.push(labels.map(bytes => (bytes)));
      return 1;
    } },
  }, portAssets);
  assert.equal(await d.ask(0, true), 1);
  assert.equal(await d.ask(0, false), 1);
  assert.deepEqual(calls, [
    ["劈刺", "横斩", "力劈"],
    ["化解", "力敌", "闪躲"],
  ]);
  console.log("OK   Unicode duel fallback keeps action order");
}

function fixture(chapter, section, port) {
  const state = GameState.fromCurrentState(structuredClone(world));
  state.setCampaign("gaiden");
  const m = state.model;
  const g = m.globals;
  g.port = port;
  g.heroChap = chapter;
  g.heroSec = section;
  const log = { endings: [], text: [] };
  const host = {
    openWindow: no, closeWindow: asyncNo, clearWindowText: no,
    selectWindow: no, drawFace: no,
    showText(text) { log.text.push(text); },
    waitKey: asyncNo, selectMenu: async () => 0,
    confirmYesNo: async () => true,
    playMusic: no, playGaidenMusic: no, showPicture: asyncNo, sleep: asyncNo,
    screenOp: asyncNo, refreshBuilding: asyncNo, refreshPanels: no,
    recalcFleetStrength: () => true, resumeFleet: () => true,
    async triggerEnding(code) { log.endings.push(code); },
    runDuel: duelFromStory,
  };
  const ctx = {
    state, rt: { year: 24, month: 4, day: 8, time: 0 },
    textOut: { puts: no },
    palette: { fadeBlack: asyncNo, fadeToTarget: asyncNo },
    ui: {
      stage: { pushStage: no, clearStage: no, hideDuelHud: no },
      primitives: { getBuildingArtUrl: no },
    },
    portAssets, storyHost: host,
    storyData: { gaidenStory: { 0: story0, 1: story1, 2: story2 } },
  };
  const scenario = new StorySession(ctx);
  return { ctx, m, g, log, scenario,
    async trigger(at, building) {
      assert.equal(await scenario.check(ENV_HERO, at, building), 1);
      await scenario.run(ENV_HERO);
    },
  };
}

const realDuelBody = Duel.prototype.body;
const realBattle = NavalBattle.prototype.run;

try {
  const h = fixture(15, 0, 4); // 阿尔及尔住宅：里奥诺与萨尔瓦多的决斗
  h.m.setPartyCrew(1, 71);
  h.m.person(71).fleet = h.m.heroPerson().fleet;
  h.m.person(71).role = 6;
  let duels = 0;
  Duel.prototype.body = async function () {
    assert.equal(++duels, 1, "a defeated player must not be forced to duel again");
    assert.equal(h.m.person(60).portrait, 0x93);
    assert.equal(this.healthBalance, 100);
    this.healthBalance = 0; // Test only the real post-combat path, not input or AI.
  };
  await h.trigger(4, 7);
  assert.equal(h.scenario.duelHp(), 0);
  assert.deepEqual(h.log.endings, [27]);
  assert.deepEqual([h.g.heroChap, h.g.heroSec], [15, 0]);
  console.log("OK   Salvador ch15: real duel handoff preserves 0 HP and takes defeat ending 27");

  const finals = mode => {
    const h = fixture(20, 5, null);
    h.m.fleet(10).x = 1970;
    h.m.fleet(10).y = 680;
    if (mode !== "no launcher") {
      h.ctx.launchSeaFortressBattle = runner => launchSeaFortressBattle(runner);
      if (mode !== "no sea scene") h.ctx.seaScene = {
        c: h.ctx, P: mode === "no sea assets" ? {} : portAssets,
      };
    }
    return h;
  };

  for (const mode of ["no launcher", "no sea scene", "no sea assets", "no result"]) {
    const h = finals(mode);
    let started = 0;
    NavalBattle.prototype.run = async function () {
      started++;
      this.endReason = 0;
    };
    await h.trigger(0xa0, 2);
    assert.equal(started, mode === "no result" ? 1 : 0);
    assert.equal(h.scenario.runner.readNumber("local.salvadorFortressBattleOutcome"), unavailable);
    assert.equal(h.m.runtime.story.hero.values["salvador.fortressBattleOutcome"],undefined,"battle result must not enter the save");
    assert.deepEqual(h.log.endings, []);
    assert.deepEqual([h.g.heroChap, h.g.heroSec, h.g.port], [20, 5, null]);
    assert.ok(h.log.text.some(line => line.includes("请稍后再试")));
    h.ctx.launchSeaFortressBattle = runner => launchSeaFortressBattle(runner);
    h.ctx.seaScene = { c: h.ctx, P: portAssets };
    NavalBattle.prototype.run = async function (attacker, defender) {
      assert.deepEqual([attacker, defender], [1, 60]);
      this.endReason = 4;
    };
    await h.trigger(0xa0, 2);
    assert.deepEqual(h.log.endings, [2]);
    console.log("OK   Sea Fortress " + mode + ": no ending; next trigger can launch and win");
  }

  for (const { code, result, endings } of [
    { code: 4, result: 0, endings: [2] },
    { code: 5, result: 1, endings: [] },
    { code: 2, result: 2, endings: [27] },
  ]) {
    const h = finals("normal");
    NavalBattle.prototype.run = async function () {
      this.endReason = code;
    };
    await h.trigger(0xa0, 2);
    assert.equal(h.scenario.runner.readNumber("local.salvadorFortressBattleOutcome"), result);
    assert.deepEqual(h.log.endings, endings);
  }
  console.log("OK   Sea Fortress: real script still handles victory, defeat and retreat");

  // 萨尔瓦多序章甲板单挑：海上背景、临时佩剑、不改背包与全局人物表、胜负分支对应 17000 / 8000 金币
  assert.equal(isGaidenIntroDuelWin(200), true);
  assert.equal(isGaidenIntroDuelWin(125), true);
  assert.equal(isGaidenIntroDuelWin(100), false);
  assert.equal(isGaidenIntroDuelWin(0), false);
  {
    const h = fixture(1, 0, 4);
    const invBefore = h.m.st.session.party.inventory.slice();
    const personsBefore = JSON.stringify(h.m.st.records.persons);
    let fadeBlacks = 0;
    h.ctx.palette.fadeBlack = async () => { fadeBlacks++; };
    h.ctx.scr = { dirty: false };
    h.ctx.ui.stage.popStage = no;
    Duel.prototype.body = async function () {
      assert.equal(fadeBlacks, 1, "duelFromGaidenIntro fades to black before entering duel");
      this.equip();
      assert.equal(this.duelBgMode(), "sea");
      assert.equal(this.enemy.person.givenName, "敌船长");
      assert.equal(this.enemy.person.portrait, 151);
      assert.equal(this.player.equipment.weapon, 15);
      assert.equal(this.player.equipment.armor, GameConst.EMPTY_SLOT);
      this.healthBalance = 140;
    };
    const hp = await duelFromGaidenIntro(h.ctx);
    assert.equal(fadeBlacks, 2, "duelFromGaidenIntro fades to black on exit too");
    assert.equal(hp, 140);
    assert.equal(isGaidenIntroDuelWin(hp), true);
    assert.equal(h.ctx.duelHealthBalance, undefined);
    assert.deepEqual(h.m.st.session.party.inventory, invBefore);
    assert.equal(JSON.stringify(h.m.st.records.persons), personsBefore);

    for (const [won, expectedMoney] of [[true, 17000], [false, 8000]]) {
      const c = fixture(0, 1, 4);
      c.m.globals.money = 0;
      writeStoryFlag(c.m.runtime.story.hero, "chapter.salvador.victoryShipReceived", true);
      writeStoryFlag(c.m.runtime.story.hero, "chapter.salvador.tavernMeetingClue", true);
      writeStoryValue(c.m.runtime.story.hero, "salvador.tributePayment", won ? 1 : 0);
      await c.trigger(4, 1);
      assert.equal(c.m.globals.money, expectedMoney);
    }
    console.log("OK   Salvador intro duel: sea deck, temp sabre, and 17000/8000 starting funds");
  }

  // Issue #10: 萨尔瓦多第3章那不勒斯剧情，雅各布追踪入港主角、单挑获胜后正确结算旗舰消失与战利品
  {
    const h = fixture(3, 0, 10);
    const heroFleet = h.m.fleet(h.m.heroPerson().fleet);
    heroFleet.flags &= ~FleetFlag.AT_SEA;
    heroFleet.x = 290;
    heroFleet.y = 75;
    const jacob = h.m.fleet(60);
    jacob.admiral = 60;
    jacob.mission = 7;
    jacob.target = 1;
    jacob.flags = FleetFlag.AT_SEA | FleetFlag.SCENARIO;
    jacob.strength = 0;
    const sh = jacob.shipSlot(0);
    sh.flags = ShipSlotFlag.ACTIVE;
    sh.type = 22;
    sh.sailors = 100;
    sh.guns = 20;
    sh.durability = 80;
    const fc = new FleetAI({ c: h.ctx, st: h.m.st, land: () => false });
    fc.resume(jacob);
    assert.equal(Boolean(jacob.flags & FleetFlag.AT_SEA), true, "Jacob scenario fleet stays at sea while hero is docked in Naples");
    assert.equal(jacob.mission, 7);
    assert.equal(jacob.target, 1);
    assert.ok(jacob.strength > 0, "Jacob scenario fleet computes positive strength");

    const h2 = fixture(3, 2, null);
    h2.m.person(60).fleet = 255;
    writeStoryValue(h2.m.runtime.story.hero, "battleOpponent", 60);
    writeStoryValue(h2.m.runtime.story.hero, "salvador.fleetXCoordinate", 290);
    await h2.trigger(0xa2, 60);
    assert.equal(h2.log.text.some(line => line.includes("敌人的旗舰还在")), false, "post-battle check must not see high-byte X coordinate as remaining flagship");
    assert.equal(h2.scenario.runner.readNumber("local.salvadorOpponentFleetId2"), 255);
    assert.ok(h2.m.st.session.party.inventory.includes(71), "awards 豪华之剑 (item 71)");
    assert.ok(h2.m.st.session.party.inventory.includes(72), "awards 华丽之铠 (item 72)");
    assert.equal(h2.g.heroChap, 4, "advances Salvador to chapter 4");
    console.log("OK   Issue #10: Jacob chases docked hero and post-duel victory advances chapter");
  }

  // Issue #11: 剧情对话连续使用 win 0/1/2 时，第 3 个窗口也必须入栈并在结束时全部关闭
  {
    const h = fixture(0, 1, 4);
    const opened = [];
    const closed = [];
    h.ctx.storyHost.openWindow = w => { opened.push(w); };
    h.ctx.storyHost.closeWindow = async w => { closed.push(w); };
    writeStoryFlag(h.m.runtime.story.hero, "chapter.salvador.victoryShipReceived", true);
    writeStoryFlag(h.m.runtime.story.hero, "chapter.salvador.togoReprimandConversation", false);
    await h.trigger(4, 11);
    assert.deepEqual(opened, [0, 1, 2], "opens all three windows 0, 1, 2");
    assert.deepEqual(closed, [2, 1, 0], "closes all three windows in reverse order");
    console.log("OK   Issue #11: 3-window story dialog opens and closes all windows cleanly");
  }

  // Issue #12-1: 外传火炮 #7 重加农炮 (射程4) / #8 臼炮 (射程5) 与低 4 位 CANNON_MASK、汉堡码头检查一致
  {
    assert.equal(ShipSlotFlag.CANNON_MASK, 0x0f);
    assert.deepEqual(cannonGunnery(7, true), { range: 4, hitScale: 20 });
    assert.deepEqual(cannonGunnery(8, true), { range: 5, hitScale: 20 });
    assert.deepEqual(cannonGunnery(7, false), { range: 5, hitScale: 20 });
    assert.equal(cannonItems({}, true)[7], "重加农炮");
    assert.equal(cannonItems({}, true)[8], "臼炮");
    assert.equal(cannonItems({}, false)[7], "臼炮");

    // Ch11 s5 汉堡码头 h_215 检查重加农炮 (#7)
    const h7 = fixture(11, 5, 35);
    writeStoryValue(h7.m.runtime.story.hero, "salvador.gunpowderMissionResolved", 1);
    const s7 = h7.m.fleet(h7.m.heroPerson().fleet).shipSlot(0);
    s7.flags = ShipSlotFlag.ACTIVE | 7;
    await h7.trigger(35, 3);
    assert.equal(h7.log.text.some(line => line.includes("没有装备新型炮")), false, "equipped Heavy Cannon #7 passes h_215");

    // Ch20 s5 汉堡码头 h_63 检查臼炮 (#8 = bit3)
    const h8 = fixture(20, 5, 35);
    writeStoryValue(h8.m.runtime.story.hero, "salvador.finalDiscoveryResolved", 1);
    const s8 = h8.m.fleet(h8.m.heroPerson().fleet).shipSlot(0);
    s8.flags = ShipSlotFlag.ACTIVE | 8;
    assert.equal(s8.flags & ShipSlotFlag.CANNON_MASK, 8, "CANNON_MASK preserves mortar #8");
    await h8.trigger(35, 3);
    assert.equal(h8.log.text.some(line => line.includes("还没有装配新型炮")), false, "equipped Mortar #8 passes h_63");
    console.log("OK   Issue #12-1: Gaiden cannons #7 (重加农炮) and #8 (臼炮) preserve 4-bit mask and pass story checks");
  }

  // Issue #12-2: 萨尔瓦多第5章与约克竞争海盗声望时，海战结算写入 salvador.battleContribution 并由 h_2021 累加
  {
    const h = fixture(5, 3, 4);
    const m = h.m;
    const today = (h.ctx.rt.year * 12 + h.ctx.rt.month) * 30 + h.ctx.rt.day;
    writeStoryValue(m.runtime.story.hero, "salvador.missionStartDate", today - 5);
    writeStoryValue(m.runtime.story.hero, "salvador.missionDeadline", today + 55);
    writeStoryValue(m.runtime.story.hero, "salvador.battleContributionTotal", 0);
    // 准备一个海盗敌方提督 (fleet 61 -> nation 6, battleLevel 10)
    const enemyId = 61;
    m.person(enemyId).fleet = 61;
    m.person(enemyId).battleLevel = 10;
    const beforeFame = m.heroInfo().pirateFame;
    const battleStub = {
      m,
      c: {
        message: no,
        messageString: () => "",
        menu: { waitPrompt: asyncNo },
        bgm: { playSong: no },
        rt: h.ctx.rt,
        palette: { ending: 0 },
      },
      ui: { primitives: { showStoryCard: asyncNo } },
      sea: { b: { closeTalk: asyncNo }, ai: { goPort: no } },
      nations: ["葡萄牙","西班牙","奥斯曼帝国","英国","义大利","荷兰","海盗"],
      endReason: 4,
      classify: () => 0,
      loot: asyncNo,
      leave: no,
      fadeOutField: asyncNo,
    };
    await NavalBattle.prototype.result.call(battleStub, enemyId);
    const expectedGain = (10 * 10 * 9) + 200; // pirate hero => fameScale = 3*3 = 9
    assert.equal(m.heroInfo().pirateFame, Math.min(50000, beforeFame + expectedGain));
    assert.equal(readStoryValue(m.runtime.story.hero, "salvador.battleContribution"), expectedGain);
    await h.trigger(0xa2, enemyId);
    assert.equal(readStoryValue(m.runtime.story.hero, "salvador.battleContributionTotal"), expectedGain);

    // 下一场日落休战 (endReason=1) 不得重复累加前一场贡献
    battleStub.endReason = 1;
    await NavalBattle.prototype.result.call(battleStub, enemyId);
    assert.equal(readStoryValue(m.runtime.story.hero, "salvador.battleContribution"), 0);
    await h.trigger(0xa2, enemyId);
    assert.equal(readStoryValue(m.runtime.story.hero, "salvador.battleContributionTotal"), expectedGain);

    // 回到阿尔及尔海盗总部 (port=4, building=7 -> h_32) 汇报应显示提高了 expectedGain 点海盗声望
    h.log.text.length = 0;
    await h.trigger(4, 7);
    assert.equal(h.log.text.some(line => line.includes("还没有提高")), false, "Algiers HQ must not claim no pirate fame gain");
    assert.ok(h.log.text.some(line => line.includes(`${expectedGain}点海盗声望`)), `Algiers HQ reports exact ${expectedGain} gain`);
    console.log("OK   Issue #12-2: Salvador battle fame gain feeds salvador.battleContribution and York contest");
  }

  // 停港期间 FleetAI 不得将追击/跟随主角的 SCENARIO 剧情舰队遣返母港（本篇与外传共用）
  {
    const h = fixture(6, 1, 10);
    const m = h.m;
    const heroFl = m.fleet(m.heroPerson().fleet);
    heroFl.flags = (heroFl.flags | FleetFlag.IN_PORT) & ~FleetFlag.AT_SEA;
    heroFl.x = 290;
    heroFl.y = 75;

    const scenarioChase = m.fleet(60);
    scenarioChase.admiral = 60;
    scenarioChase.mission = 7;
    scenarioChase.target = 1;
    scenarioChase.x = 292;
    scenarioChase.y = 76;
    scenarioChase.flags = FleetFlag.AT_SEA | FleetFlag.SCENARIO;

    const scenarioEscort = m.fleet(20);
    scenarioEscort.admiral = 2;
    scenarioEscort.mission = 10;
    scenarioEscort.target = 1;
    scenarioEscort.x = 295;
    scenarioEscort.y = 77;
    scenarioEscort.flags = FleetFlag.AT_SEA | FleetFlag.SCENARIO;

    const normalPirate = m.fleet(61);
    normalPirate.admiral = 61;
    normalPirate.mission = 5;
    normalPirate.target = 1;
    normalPirate.x = 292;
    normalPirate.y = 76;
    normalPirate.flags = FleetFlag.AT_SEA;

    const seaStub = {
      c: { ...h.ctx, prefs: { fixPirateChase: true }, sys: { rng: { random: () => 0 } } },
      st: m.st,
      fleet: heroFl.ref,
      inRegion: () => true,
      route: () => false,
      land: () => false,
    };
    const ai = new FleetAI(seaStub);

    ai.retarget(scenarioChase);
    ai.retarget(scenarioEscort);
    ai.followTarget(scenarioChase, true);
    assert.equal(ai.cellTarget(scenarioChase), GameConst.EMPTY_SLOT);
    assert.equal(ai.contact(scenarioChase), GameConst.EMPTY_SLOT);
    await ai.fight(1, scenarioChase, 24);
    assert.equal(scenarioChase.mission, 7, "SCENARIO chasing fleet keeps mission 7 while hero is docked");
    assert.equal(scenarioChase.target, 1);
    assert.equal(scenarioChase.destX, 290);
    assert.equal(scenarioChase.destY, 75);
    assert.equal(scenarioEscort.mission, 10, "SCENARIO escort fleet keeps mission 10 while hero is docked");
    assert.equal(scenarioEscort.target, 1);

    // 非剧情追击海盗仍应在主角停港时回母港
    ai.retarget(normalPirate);
    assert.equal(normalPirate.mission, 0, "non-SCENARIO pirate returns home when hero is docked");
    console.log("OK   FleetAI keeps SCENARIO pursuit/escort fleets active while hero is docked");
  }

  // 洋上要塞最终战：同步坐标到主角海域、清出可航海域且不重叠、跳过 StorySession 重入与战前交涉、禁止掳获要塞部件
  {
    NavalBattle.prototype.run = realBattle;
    const realMainLoop = NavalBattle.prototype.mainLoop;
    const realParley = NavalBattle.prototype.parley;
    let parleyCalls = 0;
    let enterSeaCalls = 0;
    try {
      const h = fixture(20, 5, null);
      const m = h.m;
      // 故意同时挂载行会剿灭海盗委托 (commonChap=4, p=161/162, b=255)，验证不会重入 StorySession 破坏 h_173
      h.g.commonChap = 4;
      h.g.commonSec = 0;
      const heroFl = m.fleet(10);
      heroFl.x = 1970;
      heroFl.y = 680;
      heroFl.flags = FleetFlag.AT_SEA;
      const heroSlot = heroFl.shipSlot(0);
      heroSlot.flags = ShipSlotFlag.ACTIVE | 8;
      heroSlot.durability = 100;
      heroSlot.maxDurability = 100;
      heroSlot.crew = 100;
      heroSlot.guns = 50;
      m.crewSlot(0).captain = 1;
      m.crewSlot(0).ammo = 100;

      const seaBuf = new Uint8Array(SEA_BUF_SIZE).fill(0x50); // 全陆地缓冲，验证要塞周围仍能清出可航海域
      const seaMock = {
        c: h.ctx,
        st: m.st,
        P: portAssets,
        fleet: heroFl.ref,
        bufOriginX: 1970 % 720 - 10,
        bufOriginY: 680 % 1080 - 10,
        seaBuf,
        nations: ["葡萄牙","西班牙","奥斯曼帝国","英国","义大利","荷兰","海盗"],
        nearAdmirals: () => [],
        enterSea: async () => { enterSeaCalls++; },
        b: { beginWideTalk: no, endWideTalk: no, closeTalk: asyncNo, removeShip: no },
        ai: { strength: no, goPort: no },
      };
      h.ctx.events = h.scenario;
      h.ctx.seaScene = seaMock;
      h.ctx.launchSeaFortressBattle = runner => launchSeaFortressBattle(runner);
      h.ctx.scr = { clear: no };
      h.ctx.bgm = { playSong: no };
      let rngSeq = 0;
      h.ctx.sys = { rng: { random: n => (n > 0 ? (rngSeq = (rngSeq + 3) % n) : 0) } };
      h.ctx.palette = { ending: 0, fadeBlack: asyncNo, fadeTo: asyncNo, table: () => null };
      h.ctx.ui = {
        stage: {
          pushStage: no, clearStage: no, hideDuelHud: no, clearOverlays: no,
          preloadBattleAssets: asyncNo, prepareBattleStage: no, activateBattleStage: no, deactivateBattleStage: no,
        },
        primitives: { setDialog: no, endTalk: no, getBuildingArtUrl: no, showStoryCard: asyncNo },
      };

      NavalBattle.prototype.parley = async function () { parleyCalls++; return 0; };
      NavalBattle.prototype.mainLoop = async function () {
        // 验证坐标已同步、要塞在偶数列、周围已清出海面且与主角舰船无重叠
        assert.equal(m.fleet(60).x, 1970);
        assert.equal(m.fleet(60).y, 680);
        const coreCell = this.combat.ship(this.combat.fleet(2).flagshipId).cell;
        const [fx, fy] = [coreCell % BATTLE_WIDTH, Math.trunc(coreCell / BATTLE_WIDTH)];
        assert.equal(fx % 2, 0, "fortress core column must be even for tight 1-hex ring");
        const fortCells = new Set();
        for (let B = this.combat.fleet(2).flagshipId; B; B = this.combat.ship(B).nextShipId) {
          const cIdx = this.combat.ship(B).cell;
          fortCells.add(cIdx);
          assert.equal(this.combat.terrain[cIdx] & BattleCell.TILE_MASK, 1, "fortress cell uses pure sea tile 1");
          assert.equal(this.combat.terrain[cIdx] & BattleCell.BLOCKED, 0, "fortress cell is not blocked land");
        }
        assert.equal(fortCells.size, 7, "all 7 Sea Fortress parts occupy distinct cells");
        for (let B = this.combat.fleet(1).flagshipId; B; B = this.combat.ship(B).nextShipId) {
          assert.equal(fortCells.has(this.combat.ship(B).cell), false, "hero ship must not overlap fortress");
        }
        // 验证不可掳获洋上要塞核心
        assert.equal(await this.captureShip(this.combat.ship(this.combat.fleet(2).flagshipId).slotRef, 1, { skipPrompt: true }), false);
        this.endReason = 4; // 击沉核心获胜
      };

      await h.trigger(0xa0, 2);
      assert.equal(parleyCalls, 0, "Sea Fortress battle skips generic pirate parley");
      assert.equal(enterSeaCalls, 0, "Sea Fortress battle transitions straight into ending without flashing sea");
      assert.equal(h.scenario.runner.env, ENV_HERO, "StoryRunner env not corrupted by re-entrant battle hooks");
      assert.deepEqual([h.g.heroChap, h.g.heroSec], [20, 5], "heroChap/heroSec preserved");
      assert.equal(h.scenario.runner.readNumber("local.salvadorFortressBattleOutcome"), 0);
      assert.deepEqual(h.log.endings, [2], "victory launches Salvador ending 2");
      console.log("OK   Sea Fortress full engagement: synced coords, open sea ring, no re-entrancy, no capture, clean ending");
    } finally {
      NavalBattle.prototype.mainLoop = realMainLoop;
      NavalBattle.prototype.parley = realParley;
    }
  }

  // 外传威尼斯银行讨债 (story0 ch5 s0/s1) 必须输出债务人姓名而非纯数字索引；米兰达第 1 章无日文漏翻
  {
    const h = fixture(0, 0, 13);
    const m = h.m;
    h.g.commonChap = 5;
    h.g.commonSec = 0;
    const debtorId = 25;
    const debtor = m.person(debtorId);
    const expectedName = `${debtor.givenName}·${debtor.familyName}`;
    assert.ok(expectedName.length > 2 && !/^\d+·\d+$/.test(expectedName));
    // 让 choose_debtor 稳定挑中 debtorId（设为待追讨条件之外，直接测 s0/s1 文本展开与 s1 提醒）
    writeStoryValue(m.runtime.story.common, "contractDestination", debtorId);
    writeStoryValue(m.runtime.story.common, "contractSubject", 255);
    writeStoryValue(m.runtime.story.common, "contractDeadline", 999999);
    h.g.commonSec = 1;
    h.log.text.length = 0;
    assert.equal(await h.scenario.check(ENV_COMMON, 13, 8), 1);
    await h.scenario.run(ENV_COMMON);
    assert.ok(h.log.text.some(line => line.includes(`${expectedName}先生欠的钱`)), "story0 ch5 s1 renders debtor name");
    assert.equal(h.log.text.some(line => /\d+·\d+先生/.test(line)), false, "must not print numeric gaidenNames indices");

    const s1Raw = JSON.stringify(story1);
    assert.equal(/[\u3040-\u309f\u30a0-\u30ff]/.test(s1Raw), false, "Gaiden story1 has zero Japanese kana remnants");
    console.log("OK   Gaiden story0 ch5 debtor names & story1 kana cleanup verified");
  }

  // Issue #15: 外传萨尔瓦多第10章第2节，阿尔及尔凌晨 2:00–4:00 (rt.time = 6..11) 码头放行，01:40 (5) 与 04:00 (12) 拦截
  {
    const checkAlgiersWharf = async (timeSlot, expectedPass) => {
      const h = fixture(10, 2, 4);
      h.ctx.rt.time = timeSlot;
      writeStoryValue(h.m.runtime.story.hero, "salvador.battleProgress", 0);
      h.log.text.length = 0;
      assert.equal(await h.scenario.check(ENV_HERO, 4, 3), 1);
      const ret = await h.scenario.run(ENV_HERO);
      if (expectedPass) {
        assert.equal(ret, 1, `rt.time=${timeSlot} must allow departure`);
        assert.ok(h.log.text.some(line => line.includes("好像没被发现")), `rt.time=${timeSlot} should pass stealth check`);
        assert.equal(h.log.text.some(line => line.includes("不是让你待命吗")), false, `rt.time=${timeSlot} must not be caught`);
      } else {
        assert.equal(ret, 0, `rt.time=${timeSlot} must block departure`);
        assert.ok(h.log.text.some(line => line.includes("不是让你待命吗")), `rt.time=${timeSlot} should warn guard caught player`);
      }
    };
    await checkAlgiersWharf(5, false);  // 01:40 AM -> hour 1
    await checkAlgiersWharf(6, true);   // 02:00 AM -> hour 2
    await checkAlgiersWharf(9, true);   // 03:00 AM -> hour 3
    await checkAlgiersWharf(11, true);  // 03:40 AM -> hour 3
    await checkAlgiersWharf(12, false); // 04:00 AM -> hour 4
    console.log("OK   Issue #15: Salvador Algiers ch10 s2 allows wharf exit during 02:00-03:40 AM (rt.time 6..11)");
  }

  // Issue #16: 外传米兰达第6章第1节，补给港开普敦 (#102) 与塔马塔夫 (#104) 命中 port=163 触发器
  {
    const mirandaSeed = readWorldSeed("gaiden/data/world_miranda.json");
    const stM = GameState.fromCurrentState(structuredClone(mirandaSeed));
    stM.setCampaign("gaiden");
    const mM = stM.model;
    mM.globals.hero = 0;
    mM.globals.options |= OptionFlag.SCENARIO;
    mM.globals.heroChap = 6;
    mM.globals.heroSec = 1;
    const logM = [];
    const ctxM = {
      state: stM, ASSETS: "web/assets", campaign: "gaiden",
      rt: { year: 25, month: 4, day: 1, time: 24 },
      storyData: { gaidenStory: [story0, story1, story2] },
      sys: { rng: new Rng(1) },
      storyHost: new Proxy({
        openWindow: no, closeWindow: asyncNo, clearWindowText: no, selectMenu: async () => 0,
        confirmYesNo: async () => true, showText: text => { logM.push(text); },
        waitKey: asyncNo, screenOp: asyncNo, sleep: asyncNo,
        refreshPanels: no, recalcFleetStrength: () => true,
      }, { get: (t, k) => (k in t ? t[k] : no) }),
      ui: { primitives: { setDialog: no, endTalk: no, getBuildingArtUrl: no } },
      bgm: { playSong: no, playGaidenSong: no, stop: no },
    };
    const scM = new StorySession(ctxM);

    // 停靠开普敦 (#102) 码头触发马达加斯加线索
    mM.globals.port = 102;
    assert.equal(await scM.check(ENV_HERO, 102, 3), 1, "Cape Town supply port #102 matches 0xa3 trigger");
    await scM.run(ENV_HERO);
    assert.ok(logM.some(line => line.includes("马达加斯加岛做测量")), "Cape Town plays Madagascar clue dialogue");
    assert.equal(readStoryFlag(mM.runtime.story.hero, "chapter.miranda.madagascarSurveyClue"), true);

    // 停靠塔马塔夫 (#104) 码头见到恩斯特并推进到第 2 节
    logM.length = 0;
    mM.globals.port = 104;
    assert.equal(await scM.check(ENV_HERO, 104, 3), 1, "Tamatave supply port #104 matches 0xa3 trigger");
    await scM.run(ENV_HERO);
    assert.ok(logM.some(line => line.includes("恩斯特·洛佩斯")), "Tamatave triggers Ernst rescue dialogue");
    assert.deepEqual([mM.globals.heroChap, mM.globals.heroSec], [6, 2], "advances Miranda ch6 to section 2");
    console.log("OK   Issue #16: Miranda ch6 s1 triggers at Cape Town (#102) and Tamatave (#104) supply ports");
  }

  // Issue #17: 外传 shuffleDiscoveries 不得把剧情地图/道具 #87 鳞之地图、#88 铠之地图、#89 优质火药随机绑定到野外发现物
  {
    const stS = GameState.fromCurrentState(structuredClone(world));
    stS.setCampaign("gaiden");
    const ng = new NewGame({ state: stS, sys: { rng: new Rng(42) } }, []);
    ng.shuffleDiscoveries(new Rng(42));
    const mS = stS.model;
    assert.equal(mS.item(87).power, 0, "Gaiden item 87 (鳞之地图) must not be bound to a random discovery");
    assert.equal(mS.item(88).power, 0, "Gaiden item 88 (铠之地图) must not be bound to a random discovery");
    assert.equal(mS.item(89).power, 0, "Gaiden item 89 (优质火药) must not be bound to a random discovery");
    for (let i = 0; i < 98; i++) {
      assert.ok(mS.discovery(i).item < 97, `discovery #${i} must not receive Gaiden story item #${mS.discovery(i).item}`);
    }
    console.log("OK   Issue #17: Gaiden shuffleDiscoveries leaves story items #87..#89 unbound");
  }
} finally {
  Duel.prototype.body = realDuelBody;
  NavalBattle.prototype.run = realBattle;
}
