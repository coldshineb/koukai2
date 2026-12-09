// domain_tests.js — 纯 TS 领域层 (economy.ts / fleet.ts) 与 ScenarioMemoryAdapter 单元测试
(function () {
  if (typeof session === "undefined" && typeof globalThis.UI === "undefined") {
    const fs = require("fs");
    const path = require("path");
    const { execFileSync } = require("child_process");
    const bundlePath = path.resolve(__dirname, "../work/ui_bundle.js");
    if (!fs.existsSync(bundlePath)) {
      const rootDir = path.resolve(__dirname, "../..");
      const py = process.platform === "win32" ? "python" : "python3";
      execFileSync(py, [path.join(__dirname, "make_test_bundle.py"), rootDir, bundlePath], {
        cwd: rootDir,
        stdio: "inherit",
      });
    }
    require(bundlePath);
  }
  const U = (typeof session !== "undefined" ? session : globalThis).UI;
  let passed = 0, failed = 0;
  function check(name, cond, detail) {
    if (cond) { passed++; console.log("OK   " + name); }
    else { failed++; console.error("FAIL " + name + (detail !== undefined ? " -> " + JSON.stringify(detail) : "")); }
  }
  function eq(name, actual, expected) {
    check(name, actual === expected, { actual, expected });
  }

  // ---- 1. Bank balance encode / decode ----
  {
    const e1 = U.encodeBankBalance(12345, "normal");
    eq("bank normal encode quotient", e1.quotient, 123);
    eq("bank normal encode rem", e1.rem, 45);
    eq("bank normal decode roundtrip", U.decodeBankBalance(e1.quotient, e1.rem), 12345);

    // 原版贷款奇特性: -1000 存为 (quotient=-11, rem=100) -> 100 * -11 + 100 = -1000
    const e2 = U.encodeBankBalance(-1000, "loan");
    eq("bank loan -1000 quotient", U.domS16(e2.quotient), -11);
    eq("bank loan -1000 rem", e2.rem, 100);
    eq("bank loan -1000 decode", U.decodeBankBalance(e2.quotient, e2.rem), -1000);

    const e3 = U.encodeBankBalance(-1234, "loan");
    eq("bank loan -1234 decode", U.decodeBankBalance(e3.quotient, e3.rem), -1234);

    // 还款清零 vs 部分还款
    const e4 = U.encodeBankBalance(0, "repay");
    eq("bank repay 0 quotient", e4.quotient, 0);
    eq("bank repay 0 rem", e4.rem, 0);
    const e5 = U.encodeBankBalance(-500, "repay");
    eq("bank repay -500 decode", U.decodeBankBalance(e5.quotient, e5.rem), -500);

    // 存款与贷款上限
    eq("bank deposit limit capped by cash", U.calcDepositLimit(0, 0, 50000), 50000);
    eq("bank deposit limit capped by 1M", U.calcDepositLimit(9990, 50, 50000), 950);
    eq("bank canTakeLoan rank 0 at q=0", U.canTakeLoan(0, 0), true);
    eq("bank canTakeLoan rank 0 at q=-10", U.canTakeLoan(0, -10 & 0xffff), false);
    eq("bank loan limit rank 2 bal -500", U.calcLoanLimit(2, -500), 40500);
  }

  // ---- 2. Market pricing, license, haggle, price shifts ----
  {
    const catEnd = [5, 10, 15, 20, 25, 30, 35, 40, 45, 50];
    eq("goodsCategory 0 -> 0", U.goodsCategory(0, catEnd), 0);
    eq("goodsCategory 14 -> 2", U.goodsCategory(14, catEnd), 2);
    eq("goodsCategory 99 -> 0", U.goodsCategory(99, catEnd), 0);

    eq("hasTradeLicense Portugal (0) with 0x23", U.hasTradeLicense(0, [0xff, 0x23, 0xff]), true);
    eq("hasTradeLicense Spain (1) without 0x24", U.hasTradeLicense(1, [0x23, 0xff]), false);
    eq("hasTradeLicense neutral region 6", U.hasTradeLicense(6, [0x29]), false);

    eq("calcBuyPrice licensed idx=50 base=200", U.calcBuyPrice(50, 200, true), 200);
    eq("calcBuyPrice unlicensed idx=50 base=200", U.calcBuyPrice(50, 200, false), 240);
    eq("calcSellPrice regular idx=50 base=200", U.calcSellPrice(50, 200, false), 200);
    eq("calcSellPrice specialty idx=50 base=200", U.calcSellPrice(50, 200, true), 100);

    const h = U.calcHaggleBounds(1000, 3);
    eq("calcHaggleBounds lo (bonus=3)", h.lo, 800);
    eq("calcHaggleBounds mid (bonus=3)", h.mid, 900);

    const bs = U.calcBuyPriceShift(3500, 500);
    eq("calcBuyPriceShift catDelta", bs.catDelta, 3);
    eq("calcBuyPriceShift allDelta", bs.allDelta, 3);
    eq("clampPriceIndexUp 98+5 -> 100", U.clampPriceIndexUp(98, 5), 100);
    eq("clampPriceIndexDown 3-10 -> 0", U.clampPriceIndexDown(3, 10), 0);

    // 道具店与码头补给共用定价公式
    eq("calcItemBuyPrice 15 -> 1500", U.calcItemBuyPrice(15), 1500);
    eq("calcItemSellBasePrice 15 -> 700", U.calcItemSellBasePrice(15), 700);
    eq("calcItemHaggleSellPrice 700, 80 -> 980", U.calcItemHaggleSellPrice(700, 80), 980);
    eq("getWharfSupplyPriceCategory water/food/lumber/ammo",
      [0, 1, 2, 3].map(k => U.getWharfSupplyPriceCategory(k)).join(","), "-1,2,9,2");
    eq("calcWharfSupplyUnitPrice water/food/lumber/ammo @ idx=50",
      [0, 1, 2, 3].map(k => U.calcWharfSupplyUnitPrice(50, k)).join(","), "0,20,90,120");
  }

  // ---- 3. Fleet cargo, loadTotal, shipSpeed ----
  {
    const used = U.calcCargoUsed(100, 200, 15, 25, [3, 0xff, 7, 0xff, 0xff], [40, 999, 60, 0, 0]);
    eq("calcCargoUsed ignores 0xff slots", used, 10 + 20 + 15 + 25 + 40 + 60);
    eq("calcShipFreeCargo 500 - 170", U.calcShipFreeCargo(500, used), 330);
    eq("calcShipLoadTotal", U.calcShipLoadTotal(170, 20, 10, 50), 170 + 20 + 50);

    const spdNormal = U.calcShipSpeed({
      speedRate: 15, propulsion: 50, sailRatio: 50, crew: 100, minCrew: 50,
      loadTotal: 100, capacity: 300, captainNavLevel: 5, captainSailing: 75,
    });
    check("calcShipSpeed normal in (0..40]", spdNormal > 0 && spdNormal <= 40, spdNormal);

    const spdFull = U.calcShipSpeed({
      speedRate: 15, propulsion: 50, sailRatio: 50, crew: 100, minCrew: 50,
      loadTotal: 300, capacity: 300, captainNavLevel: 5, captainSailing: 75,
    });
    check("calcShipSpeed full load slower than light load", spdFull < spdNormal, { spdFull, spdNormal });

    // Regression: Buildings.shipSpeed reads crewSlot.lookRatio (+0x09 = 驾驶) NOT navRatio (+0x08 = 瞭望)
    const speedSt = new U.GameState();
    const mSpd = speedSt.model;
    mSpd.globals.hero = 0;
    mSpd.person(0).fleet = 0;
    mSpd.person(0).navLevel = 5;
    mSpd.person(0).setStats(1, 75);
    mSpd.ship(0).type = 0;
    mSpd.shipType(0).minCrew = 10;
    mSpd.shipType(0).capacity = 300;
    const slot0 = U.heroOrDockSlot(mSpd, 0);
    slot0.ship = 0;
    slot0.propulsion = 60;
    slot0.crew = 30;
    const cs0 = mSpd.crewSlot(0);
    cs0.captain = 0;
    cs0.loadTotal = 50;
    cs0.navRatio = 0;    // 瞭望 = 0%
    cs0.lookRatio = 100; // 驾驶 = 100%
    const fakeBld = { m: mSpd, LO: { speedRate: [15] } };
    const spdZeroWatch = U.Buildings.prototype.shipSpeed.call(fakeBld, 0);
    check("Buildings.shipSpeed uses lookRatio (+0x09 驾驶) when navRatio (+0x08 瞭望) = 0", spdZeroWatch > 0, spdZeroWatch);
    cs0.navRatio = 100;
    cs0.lookRatio = 0;
    eq("Buildings.shipSpeed returns 0 when lookRatio (+0x09 驾驶) = 0", U.Buildings.prototype.shipSpeed.call(fakeBld, 0), 0);
  }

  // ---- 4. ScenarioMemoryAdapter ----
  {
    const st = new U.GameState();
    const rt = { year: 22, month: 5, day: 17, time: 9 };
    const todos = [];
    const mem = new U.ScenarioMemoryAdapter({ state: st, rt, persons: [0x1234, 0x5678] }, m => todos.push(m));
    mem.wr16(U.DS.MONEY, 0x4240);
    eq("ScenarioMemoryAdapter rd16 DS.MONEY", mem.rd16(U.DS.MONEY), 0x4240);
    eq("ScenarioMemoryAdapter rt year/month/day/time", mem.rd8(0x0532) * 100 + mem.rd8(0x0533), 2205);
    eq("ScenarioMemoryAdapter persons[0]", mem.rd16(0x0538), 0x1234);
    mem.wr8(0x041e, 0x41);
    eq("ScenarioMemoryAdapter str buffer", mem.str[0], 0x41);
    eq("ScenarioMemoryAdapter recordAddr country[2]+4", mem.recordAddr(0, 2, 4), (U.DS.TBL_COUNTRY + 2 * 0x20 + 4) & 0xffff);
    eq("ScenarioMemoryAdapter zero unexpected todos", todos.length, 0);
  }

  // ---- 5. Readable Data JSON Decoders (windcur/za_dat/monster/mapnodes/worldmap/portmap) ----
  {
    const fs = require("fs");
    const path = require("path");
    const {
      decodeWindCurJson,
      decodeZaDatJson,
      decodeMonsterJson,
      decodeMapNodesJson,
      decodeWorldMapJson,
      decodePortMapJson,
    } = U;
    const dataDir = path.resolve(__dirname, "../../web/assets/data");
    const rd = (f) => JSON.parse(fs.readFileSync(path.join(dataDir, f), "utf8"));
    eq("windcur.json decoded byte length", decodeWindCurJson(rd("windcur.json")).length, 1350);
    eq("za_dat.json decoded byte length", decodeZaDatJson(rd("za_dat.json")).length, 2424);
    eq("monster.json decoded byte length", decodeMonsterJson(rd("monster.json")).length, 200);
    eq("mapnodes.json decoded byte length", decodeMapNodesJson(rd("mapnodes.json")).length, 9952);
    eq("worldmap.json decoded byte length", decodeWorldMapJson(rd("worldmap.json")).length, 583200);
    eq("portmap.json decoded byte length", decodePortMapJson(rd("portmap.json")).length, 930816);
  }

  // ---- 6. 固定游戏规则、可选体验修复与音轨 ----
  {
    const fs = require("fs");
    const path = require("path");
    const prefs = U.createDefaultPrefs();
    eq("default prefs bgmPack == ps1", prefs.bgmPack, "ps1");
    eq("default prefs uiScale == auto", prefs.uiScale, "auto");
    const removed = ["unlock1552", "unlockCashCap", "fixItemShopNight", "fixPalaceHeroCaptain", "fixScoutSpeedArgs", "unlockTradeLogCap"];
    check("retired overrides are absent from defaults and settings", removed.every(key =>
      !(key in prefs) && !U.RULE_TOGGLES.some(t => t.key === key)));
    eq("default prefs fixPirateChase & fixDelegateRoute on", prefs.fixPirateChase && prefs.fixDelegateRoute, true);
    check("RULE_TOGGLES exposes fixPirateChase", U.RULE_TOGGLES.some(t => t.key === "fixPirateChase"), true);
    check("RULE_TOGGLES exposes fixDelegateRoute", U.RULE_TOGGLES.some(t => t.key === "fixDelegateRoute"), true);
    {
      const origLS = globalThis.localStorage;
      let stored = JSON.stringify({ bgmPack: "ps1", ...Object.fromEntries(removed.map(key => [key, false])) });
      globalThis.localStorage = { getItem: () => stored, setItem: (_k, v) => { stored = v; } };
      try {
        const migrated = U.loadPrefs();
        check("loadPrefs ignores retired overrides", removed.every(key => !(key in migrated)));
        eq("loadPrefs missing fixPirateChase preserves default true", migrated.fixPirateChase, true);
        eq("loadPrefs missing fixDelegateRoute preserves default true", migrated.fixDelegateRoute, true);
        stored = JSON.stringify({ fixPirateChase: false, fixDelegateRoute: false });
        const explicitOff = U.loadPrefs();
        eq("loadPrefs explicit fixPirateChase=false honored", explicitOff.fixPirateChase, false);
        eq("loadPrefs explicit fixDelegateRoute=false honored", explicitOff.fixDelegateRoute, false);
      } finally {
        globalThis.localStorage = origLS;
      }
    }
    eq("default prefs expeditionConsole off", prefs.expeditionConsole, false);
    {
      const [mHdr, cHdr] = U.splitLordHeader("所持金     贡献度");
      eq("splitLordHeader money", mHdr, "所持金");
      eq("splitLordHeader contrib", cHdr, "贡献度");
      const initEmptyLogs = st => { for (let i = 0; i < 48; i++) st.set16(U.DS.TRADE_LOGS + i * 16, 0xffff); };
      const st = new U.GameState();
      initEmptyLogs(st);
      for (let k = 0; k < 55; k++) U.appendTradeLog(st.model, { year: 22, month: 0, day: 0 }, 9, k, 0, 0);
      const allLogs = U.collectTradeLogEntries(st.model);
      eq("trade logs preserve 55 entries without preferences", allLogs.length, 55);
      eq("trade logs preserve oldest #0", allLogs[0].argU16(0), 0);
      eq("trade logs preserve newest #54", allLogs[54].argU16(0), 54);
      eq("overflow archive keeps the seven displaced entries", st.extraTradeLogs.length, 7);
      eq("legacy buffer retains newest 48, starting at #7", st.u16(U.DS.TRADE_LOGS + 4), 7);
    }
    eq("fixed wallet cap is 2B", U.GameConst.MAX_CASH, 2_000_000_000);
    eq("cash accepts 1.5B without preferences", U.addCashClamped(1_000_000_000, 500_000_000), 1_500_000_000);
    eq("cash addition clamps before i32 overflow", U.addCashClamped(1_900_000_000, 500_000_000), 2_000_000_000);

    const st = new U.GameState();
    st.model.globals.hero = 0;
    st.model.heroPerson().fleet = 0;
    st.model.fleet(0).shipSlot(0).flags = 0x10;
    st.model.crewSlot(0).captain = 2; // hero not commanding slot 0
    // empty slot 1 has captain=0 (john) and flags=0
    eq("empty slot does not prevent hero 0 from captaining", U.collectAvailableCaptains(st.model).includes(0), true);
    st.model.crewSlot(0).captain = 0;
    eq("hero 0 cannot captain a second active ship", U.collectAvailableCaptains(st.model).includes(0), false);

    const bgmJson = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../web/assets/data/bgm.json"), "utf8"));
    const bgmDir = path.resolve(__dirname, "../../web/bgm");
    const ps1Files = Object.values(bgmJson.songs).filter(Boolean);
    const cd30Unique = [...new Set(Object.values(bgmJson.packs?.cd30 || {}).filter(Boolean))];
    check("bgm ps1 files all exist", ps1Files.length >= 20 && ps1Files.every(f => fs.existsSync(path.join(bgmDir, f))));
    check("bgm cd30 files all exist", cd30Unique.length === 12 && bgmJson.packs?.cd30?.["3"] === "cd30/cd30_02.mp3" && cd30Unique.every(f => fs.existsSync(path.join(bgmDir, f))));
  }

  // ---- 7. GameClock month/year rollover never exposes rt.day >= daysInMonth or rt.month >= 12 ----
  (async () => {
    const stClock = new U.GameState();
    const g = stClock.model.globals;
    g.year = 34; g.month = 9; g.day = 30; g.time = 0; // 10 月 31 日 (0-based 9, 30)
    const snapshots = [];
    const ctx = {
      state: stClock,
      rt: { year: 34, month: 9, day: 30, time: 0 },
      palette: { ending: 0 },
      portAssets: { data: { daysInMonth: [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] } },
    };
    const clk = new U.GameClock(ctx);
    {
      const late = new U.GameState();
      const c = { rt: { year: 0x34 }, palette: { ending: 0 }, prefs: U.createDefaultPrefs() };
      let rollovers = 0;
      const mon = new U.Monthly({ c, m: late.model, sea: { seaYear() { rollovers++; } } });
      mon.yearEnd();
      eq("1552 cutoff does not end the game", c.palette.ending, 0);
      eq("year advances and normal rollover still runs", c.rt.year, 0x35);
      eq("year rollover invokes sea updates", rollovers, 1);
    }
    {
      const m = new U.GameState().model;
      m.person(0).fleet = 0;
      m.globals.portFlags = (3 << 3) | 5;
      m.globals.windCur = (6 << 3) | 2;
      const picks = [0, 255], captured = [];
      await U.SeaScene.prototype.scout.call({
        m, c: { sys: { rng: {} }, menuItems: () => [] }, nationNames: [],
        scoutPick: async () => picks.shift(),
        fleetSpeed: (_fleet, ...args) => { captured.push(...args); return 0; },
        ui: { primitives: { showInfoLines: async () => true } },
      });
      eq("scouting reads the same wind/current ordering as sailing", captured.join(","), "3,5,2,6");
    }
    {
      const m = new U.GameState().model;
      const buildings = {
        money: U.GameConst.MAX_CASH,
        crewSpeaks() {}, greet() {}, talkPerson() {}, async closeTalk() {},
      };
      const c = { sys: { rng: { random: () => 149 } }, message() {}, menu: { async waitPrompt() {} } };
      await U.PortScene.prototype.refused.call({ c, m, buildings }, 1, m.heroInfo());
      eq("port confiscation leaves a quarter at the 2B cash cap", buildings.money, 500_000_000);
    }
    clk.portScene = {
      seaYear() {},
      seaMonth() {},
      seaDay() { snapshots.push({ m: ctx.rt.month, d: ctx.rt.day, at: "seaDay" }); },
    };
    let steps = 0;
    clk.day = async () => {
      steps++;
      snapshots.push({ m: ctx.rt.month, d: ctx.rt.day, at: "day" });
      if (steps >= 4) ctx.palette.ending = 1; // 跑完 10/31 -> 11/01 后也测跨年边界
    };
    clk.mon = {
      ai: undefined,
      async monthEnd() {
        await Promise.resolve(); // 模拟异步通知/发薪期间渲染采样
        snapshots.push({ m: ctx.rt.month, d: ctx.rt.day, at: "monthEnd" });
        g.day = 0;
      },
      yearEnd() {
        snapshots.push({ m: ctx.rt.month, d: ctx.rt.day, at: "yearEnd" });
        g.month = 0;
        ctx.rt.year++;
      },
    };
    await clk.mainLoop();
    const octEnd = snapshots.find(s => s.at === "monthEnd");
    check("during Oct monthEnd rt.day remains 30 (Oct 31), never 31 (Oct 32)", octEnd && octEnd.m === 9 && octEnd.d === 30, octEnd);
    check("no snapshot ever has rt.day >= daysInMonth", snapshots.every(s => s.d >= 0 && s.d < ctx.portAssets.data.daysInMonth[s.m]), snapshots);
    check("Nov starts cleanly on month=10 day=0 (11月1日)", snapshots.some(s => s.at === "day" && s.m === 10 && s.d === 0), snapshots);

    // 跨年 12/31 -> 次年 1/1 验证 rt.month 永不越界为 12
    const yrSnaps = [];
    g.year = 34; g.month = 11; g.day = 30;
    ctx.rt = { year: 34, month: 11, day: 30, time: 0 };
    ctx.palette.ending = 0;
    let yrSteps = 0;
    clk.day = async () => {
      yrSteps++;
      yrSnaps.push({ y: ctx.rt.year, m: ctx.rt.month, d: ctx.rt.day, at: "day" });
      if (yrSteps >= 2) ctx.palette.ending = 1;
    };
    clk.mon = {
      ai: undefined,
      async monthEnd() { yrSnaps.push({ y: ctx.rt.year, m: ctx.rt.month, d: ctx.rt.day, at: "monthEnd" }); g.day = 0; },
      yearEnd() { yrSnaps.push({ y: ctx.rt.year, m: ctx.rt.month, d: ctx.rt.day, at: "yearEnd" }); g.month = 0; ctx.rt.year++; },
    };
    await clk.mainLoop();
    check("Dec->Jan rollover never produces month >= 12", yrSnaps.every(s => s.m >= 0 && s.m < 12 && s.d >= 0 && s.d < 31), yrSnaps);
    check("Jan 1 starts with incremented year=35 month=0 day=0", yrSnaps.some(s => s.at === "day" && s.y === 35 && s.m === 0 && s.d === 0), yrSnaps);

    // ---- 8. Pirate chase / escape cooldown optional rule toggle ----
    {
      const setupAiCase = fixPirateChase => {
        const st = new U.GameState();
        const m = st.model;
        m.globals.hero = 0;
        m.globals.port = 0xff;
        const heroFl = m.fleet(0);
        heroFl.admiral = 0;
        heroFl.flags = U.FleetFlag.AT_SEA;
        heroFl.x = 580; heroFl.y = 240;
        heroFl.stayDays = 0;
        m.person(0).fleet = 0;
        m.person(0).face = 0x20;
        m.heroInfo().rank = 3;

        const pirateFl = m.fleet(61);
        pirateFl.admiral = 61;
        pirateFl.homePort = 20;
        pirateFl.flags = U.FleetFlag.AT_SEA;
        pirateFl.x = 580; pirateFl.y = 240;
        pirateFl.mission = 5;
        pirateFl.target = 0;
        pirateFl.strength = 80;
        m.person(61).fleet = 61;
        m.person(61).face = 0x26;
        m.port(20).x = 900; m.port(20).y = 300;

        let battleCalls = 0;
        const ctxAi = {
          state: st,
          prefs: { ...U.createDefaultPrefs(), fixPirateChase },
          rt: { time: 0x18 },
          persons: new Uint16Array(64),
          sys: {
            rng: { random: () => 1 }, // 模拟 rnd(3) 连续掷出非 0（原版不会脱战）
            mouseHide() {},
            mouseShow() {},
          },
        };
        const seaMock = {
          c: ctxAi,
          st,
          fleet: heroFl.addr,
          inRegion: () => 1,
          landAt: () => 0,
          async navalBattle() { battleCalls++; },
        };
        const ai = new U.FleetAI(seaMock);
        return { st, m, heroFl, pirateFl, ctxAi, ai, getBattleCalls: () => battleCalls };
      };

      // Classic OFF: keeps chasing on rnd(3)=1 and immediately re-contacts on same square
      const orig = setupAiCase(false);
      await orig.ai.fight(0, orig.pirateFl);
      eq("fixPirateChase=false (classic) keeps mission=5 when rnd(3)=1", orig.pirateFl.mission, 5);
      eq("fixPirateChase=false (classic) re-contacts hero immediately", orig.ai.contact(orig.pirateFl), 0);

      // Toggle ON: single escape stops chase 100%, adds cooldown, stops docked port camping & n=0 fallback
      const fixed = setupAiCase(true);
      await fixed.ai.fight(0, fixed.pirateFl);
      eq("fixPirateChase=true exits battle with pirate mission=0 (home)", fixed.pirateFl.mission, 0);
      fixed.pirateFl.mission = 5; // even if another fleet or aggressive state tries re-engaging
      fixed.pirateFl.target = 0;
      eq("fixPirateChase=true blocks immediate re-contact during escape grace", fixed.ai.contact(fixed.pirateFl), 0xff);
      for (let i = 0; i < 80; i++) fixed.ai.tickGraceCounters();
      eq("fixPirateChase=true allows contact again after cooldown expires", fixed.ai.contact(fixed.pirateFl), 0);

      // Docked hero breaks retarget/chaseFleet instead of camping harbor door
      fixed.m.globals.port = 0;
      fixed.ai.retarget(fixed.pirateFl);
      eq("fixPirateChase=true stops retarget while hero docked", fixed.pirateFl.mission, 0);

      // Leaving port disperses hovering pirates within 6 tiles and grants harbor grace
      fixed.m.globals.port = 0xff;
      fixed.pirateFl.x = 582; fixed.pirateFl.y = 242;
      fixed.pirateFl.mission = 4;
      fixed.ai.onPortDepart();
      eq("fixPirateChase=true sends nearby harbor pirates home on depart", fixed.pirateFl.mission, 0);
      eq("fixPirateChase=true blocks ambush contact right after port depart", fixed.ai.contact(fixed.pirateFl), 0xff);

      // Empty decide candidate pool with stale persons[0]=0 no longer triggers chaseFleet(5, 0)
      fixed.pirateFl.mission = 4;
      fixed.pirateFl.target = 0;
      let rngStep = 0;
      fixed.ctxAi.sys.rng.random = n => {
        rngStep++;
        // First roll is line 235 random home check -> non-zero; line 248 hunt trigger -> 0
        return rngStep === 1 ? (n > 1 ? 1 : 0) : 0;
      };
      fixed.ctxAi.persons[0] = 0;
      fixed.ai.v.c2ea = 61;
      fixed.m.heroInfo().rank = 0;
      fixed.ai.decide(fixed.pirateFl);
      eq("fixPirateChase=true avoids chasing hero fleet 0 when n=0", fixed.pirateFl.mission, 4);
    }

    // ---- 9. Delegation initial direction & destination overshoot optional rule toggle (default ON) ----
    {
      const fs = require("fs");
      const path = require("path");
      const dataDir = path.resolve(__dirname, "../../web/assets/data");
      const rd = (f) => JSON.parse(fs.readFileSync(path.join(dataDir, f), "utf8"));
      const schema = rd("schema.json");
      const worldJson = rd("world.json");
      const seaJson = rd("sea.json");
      const portJson = rd("port.json");
      const commandsJson = rd("commands.json");
      const wm = U.decodeWorldMapJson(rd("worldmap.json"));
      const rawMapNodes = U.decodeMapNodesJson(rd("mapnodes.json"));
      for (let i = 0; i < seaJson.nodeCount; i++) rawMapNodes[(i << 4) + 1] |= 0x80;

      const simRoute = (fromPid, toPid, fixDelegateRoute, maxSteps = 220) => {
        const codec = { decode: () => "", encode: s => Buffer.from(s, "latin1") };
        const st = new U.GameState(U.encodeState(worldJson, schema, codec), schema);
        const mapNodes = Uint8Array.from(rawMapNodes);
        const ctx = {
          state: st,
          mapNodes,
          prefs: { ...U.createDefaultPrefs(), fixDelegateRoute },
          rt: { year: 22, month: 4, day: 1, time: 0 },
          con: { left: 0, right: 0, setCursor() {}, puts() {} },
          printf() {},
          sys: { rng: { random: () => 0 }, mouseHide() {}, mouseShow() {}, mousePos: () => ({ x: 0, y: 0 }), setCursorShape() {} },
          art: { drawSheetTile() {} },
          scr: { setAtmosphere() {}, fillRectPxPlanes() {}, box() {} },
        };
        const ss = new U.SeaScene(ctx, { data: portJson, commands: commandsJson, sea: seaJson, worldmap: wm, mapNodes, portmap: new Uint8Array(0) });
        const m = st.model;
        const pa = m.port(fromPid), pb = m.port(toPid);
        const [sx, sy] = ss.findPortSeaCoord(pa.x, pa.y);
        const F = U.heroFleet(m);
        F.x = sx; F.y = sy; F.subX = 0; F.subY = 0;
        m.globals.port = 0xff;
        m.globals.windCur = 0;
        ss.item = Math.trunc(F.x / 0x2d0) & 0xff;
        let r = ss.regionOf(); ss.region = r; ss.decodeRegion(r);

        // Give hero survey navigator (role=3, skill 0x10) so delegateToPort works
        m.setPartyCrew(0, 0);
        m.person(0).role = 3;
        m.person(0).skills |= 0x10;
        pb.region |= 0x10;
        ss.delegateToPort(toPid);

        const traj = [];
        for (let t = 0; t < maxSteps; t++) {
          if (fixDelegateRoute && ss.isAtTargetDockRing(F, ss.resolveDelegatedPortId(F))) {
            traj.push({ x: F.x, y: F.y, d: 8 });
            break;
          }
          if (F.x === F.destX && F.y === F.destY) {
            traj.push({ x: F.x, y: F.y, d: 8 });
            break;
          }
          const d = ss.autoSteer(F);
          traj.push({ x: F.x, y: F.y, d });
          if (d === 8 || d === 0xffff) break;
          F.x = (F.x + ss.SJ.tab.dirX[d] + 0x870) % 0x870;
          F.y += ss.SJ.tab.dirY[d];
          ss.item = Math.trunc(F.x / 0x2d0) & 0xff;
          const nr = ss.regionOf();
          if (nr !== ss.region) { ss.region = nr; ss.decodeRegion(nr); }
        }
        return { ss, F, pb, traj };
      };

      const wdx = (a, b) => { let d = b - a; if (d > 0x438) d -= 0x870; else if (d < -0x438) d += 0x870; return d; };
      const maxRetreatAfterNear = (res) => {
        const { traj, pb } = res;
        let minD = Infinity, minIdx = -1;
        for (let i = 0; i < traj.length; i++) {
          const dk = Math.hypot(wdx(traj[i].x, pb.x), pb.y - traj[i].y);
          if (dk < minD) { minD = dk; minIdx = i; }
        }
        let maxAfter = 0;
        for (let i = minIdx; i < traj.length; i++) {
          const dk = Math.hypot(wdx(traj[i].x, pb.x), pb.y - traj[i].y);
          if (dk > maxAfter) maxAfter = dk;
        }
        return { minD, retreat: +(maxAfter - minD).toFixed(2) };
      };

      // Case 1: Port 45 (1922,584) -> Port 42 (1904,588 West): classic sails East backwards first, fixed goes West directly
      const p45Off = simRoute(45, 42, false);
      const p45On = simRoute(45, 42, true);
      check("fixDelegateRoute=false (classic) 45->42 goes East backwards on step 0", p45Off.traj[1].x > p45Off.traj[0].x, p45Off.traj.slice(0, 3));
      check("fixDelegateRoute=true 45->42 goes West immediately toward dest", p45On.traj[1].x < p45On.traj[0].x && p45On.traj.at(-1).d === 8, p45On.traj.slice(0, 3));
      check("fixDelegateRoute=true 45->42 completes strictly faster without detour", p45On.traj.length <= 25 && p45Off.traj.length > p45On.traj.length * 2, { off: p45Off.traj.length, on: p45On.traj.length });

      // Case 2: Port 87 -> Port 88 (Ceylon): fixed docks cleanly on West side instead of sailing North-East past harbor
      const ceyOff = simRoute(87, 88, false);
      const ceyOn = simRoute(87, 88, true);
      check("fixDelegateRoute=false (classic) 87->88 overshoots onto North-East side", ceyOff.traj.length >= 70 && ceyOff.traj.at(-1).y === 658, { len: ceyOff.traj.length, end: ceyOff.traj.at(-1) });
      check("fixDelegateRoute=true 87->88 arrives directly on West approach (~41 vs 76 ticks)", ceyOn.traj.at(-1).d === 8 && ceyOn.traj.length <= 45 && ceyOff.traj.length > ceyOn.traj.length + 25, { off: ceyOff.traj.length, on: ceyOn.traj.length, end: ceyOn.traj.at(-1) });

      // Case 3: Port 3 -> Port 26 (Ceuta): eliminates 13-tile overshoot past harbor
      const ceuOff = simRoute(3, 26, false);
      const ceuOn = simRoute(3, 26, true);
      const rCeuOff = maxRetreatAfterNear(ceuOff), rCeuOn = maxRetreatAfterNear(ceuOn);
      check("fixDelegateRoute=false (classic) 3->26 overshoots past Ceuta", rCeuOff.retreat >= 10, rCeuOff);
      check("fixDelegateRoute=true 3->26 stops at Ceuta harbor ring immediately", ceuOn.traj.at(-1).d === 8 && rCeuOn.retreat < 0.5, rCeuOn);

      // Case 4: Port 90 -> Port 91 (cape-blocked nearest node 93): fixed takes open sea south-east cleanly
      const p90On = simRoute(90, 91, true, 120);
      check("fixDelegateRoute=true 90->91 avoids land-locked node & arrives cleanly", p90On.traj.at(-1).d === 8 && p90On.traj.length < 100, { len: p90On.traj.length, last: p90On.traj.at(-1) });

      // Case 5: Overlapping dock ring (Port 35 vs Port 38) preserves exact delegated target port id & cancel clears it
      {
        const { ss, F } = simRoute(38, 35, true, 1);
        eq("resolveDelegatedPortId returns explicit target 35", ss.resolveDelegatedPortId(F), 35);
        F.x = 242; F.y = 243; // simultaneously on dock12 ring of both Port 35 (240,244) and Port 38 (244,242)
        eq("isAtTargetDockRing matches delegated Port 35", ss.isAtTargetDockRing(F, 35), true);
        eq("wrapDeltaX handles Pacific date-line wrap 2158 -> 2", ss.wrapDeltaX(2158, 2), 4);
        ss.cancelDelegate();
        eq("cancelDelegate clears delegated port id", ss.resolveDelegatedPortId(F), null);
      }

      // Case 6: Ocean current lateral/cross drift during autoSteer keeps converging smoothly
      {
        const { ss, F, pb } = simRoute(42, 45, true, 1);
        ss.m.globals.windCur = (4 << 3) | 3; // southward current
        ss.m.globals.portFlags = 0x15; // steady wind
        let docked = false;
        for (let t = 0; t < 80; t++) {
          if (ss.isAtTargetDockRing(F, ss.resolveDelegatedPortId(F)) || (F.x === F.destX && F.y === F.destY)) {
            docked = true; break;
          }
          const d = ss.autoSteer(F);
          if (d === 8 || d === 0xffff) break;
          ss.speed = 24;
          ss.vx1006 = Math.max(0, ss.vx1006 || (Math.trunc(F.x / 24) * 24 - 12));
          ss.vy1008 = Math.max(0, ss.vy1008 || (Math.trunc(F.y / 24) * 24 - 12));
          const out = {};
          if (ss.stepFleet(d, out)) {
            if (ss.stepFleet((d + 1) & 7, out)) ss.stepFleet((d - 1) & 7, out);
          }
          ss.item = Math.trunc(F.x / 0x2d0) & 0xff;
          const nr = ss.regionOf();
          if (nr !== ss.region) { ss.region = nr; ss.decodeRegion(nr); }
        }
        check("fixDelegateRoute=true 42->45 docks cleanly under lateral ocean current", docked && Math.hypot(F.x - pb.x, F.y - pb.y) <= 3, { docked, x: F.x, y: F.y, dest: [pb.x, pb.y] });
      }

      // Case 7: Calicut (625,550) & Lisbon->Sakai under SW 6 / SE 2 + item-seam crossings (0 <-> 2 and 1 <-> 0)
      {
        const fleetJson = rd("fleet.json");
        const simFullSea = (startPosOrPid, toPid, wDir = 5, wStr = 6, cDir = 3, cStr = 2, maxSteps = 8000) => {
          const codec = { decode: () => "", encode: s => Buffer.from(s, "latin1") };
          const st = new U.GameState(U.encodeState(worldJson, schema, codec), schema);
          const mapNodes = Uint8Array.from(rawMapNodes);
          const ctx = {
            state: st,
            mapNodes,
            nodesRT: Uint8Array.from(mapNodes),
            prefs: { ...U.createDefaultPrefs(), fixDelegateRoute: true },
            rt: { year: 34, month: 0, day: 9, time: 0 },
            con: { left: 0, right: 0, setCursor() {}, puts() {} },
            printf() {},
            sys: { rng: { random: () => 0 }, mouseHide() {}, mouseShow() {}, mouseEvent() { return 0; }, mousePos: () => ({ x: 0, y: 0 }), setCursorShape() {} },
            art: { drawSheetTile() {} },
            scr: { wideRenderer: null, setAtmosphere() {}, fillRectPxPlanes() {}, box() {} },
            menu: { disabled: 0 },
            win: {},
            palette: { ending: 0 },
            persons: new Array(256).fill(0),
          };
          const ss = new U.SeaScene(ctx, { data: portJson, commands: commandsJson, sea: seaJson, fleet: fleetJson, worldmap: wm, mapNodes, portmap: new Uint8Array(0) });
          const m = st.model;
          m.globals.hero = 0; m.globals.port = 0xff;
          m.globals.portFlags = (wDir << 3) | wStr;
          m.globals.windCur = (cDir << 3) | cStr;
          m.setPartyCrew(0, 0); m.person(0).role = 3; m.person(0).skills |= 0x10;
          m.port(toPid).region |= 0x10;
          const F = U.heroFleet(m);
          if (typeof startPosOrPid === "number") {
            const pa = m.port(startPosOrPid);
            const [sx, sy] = ss.findPortSeaCoord(pa.x, pa.y);
            F.x = sx; F.y = sy;
          } else {
            F.x = startPosOrPid[0]; F.y = startPosOrPid[1];
          }
          F.subX = 0; F.subY = 0;
          ss.item = Math.trunc(F.x / 0x2d0) & 0xff;
          ss.region = ss.regionOf(); ss.decodeRegion(ss.region);
          ss.delegateToPort(toPid);
          let docked = false, lastX = F.x, minItemCrosses = 0;
          for (let t = 0; t < maxSteps; t++) {
            const r0 = ss.regionOf();
            if (r0 !== ss.region) { ss.region = r0; ss.decodeRegion(r0); }
            if (ss.isAtTargetDockRing(F, toPid) || (F.x === F.destX && F.y === F.destY)) { docked = true; break; }
            const d = ss.autoSteer(F);
            if (d === 8 || d === 0xffff || d > 7) break;
            F.dir = d;
            ss.speed = Math.max(8, Math.min(25, ss.shipSpeedAt(d, wStr, wDir) || 20));
            const ox = F.x, oy = F.y, out = {};
            if (ss.stepFleet(d, out)) {
              if (ss.stepFleet((d + 1) & 7, out)) {
                if (ss.stepFleet((d - 1) & 7, out)) ss.recoverBlockedStep(F, d, out);
              }
            }
            const pk = `${F.x},${F.y}`;
            if (ss._heroLastKey === pk) {
              ss._heroStuckTicks = (ss._heroStuckTicks || 0) + 1;
              if (ss._heroStuckTicks >= 8) { ss.recoverBlockedStep(F, d, out); if (F.x !== ox || F.y !== oy) ss._heroStuckTicks = 0; }
            } else { ss._heroLastKey = pk; ss._heroStuckTicks = 0; }
            if (out.crossed) {
              minItemCrosses++;
              ss.item = Math.trunc(F.x / 0x2d0) & 0xff;
              const r = ss.regionOf(); ss.decodeRegion(r);
              if (ss.landAt(F.x, F.y)) { F.x = ox; F.y = oy; ss.item = Math.trunc(F.x / 0x2d0) & 0xff; }
              ss.region = 0xffff;
            }
            lastX = F.x;
          }
          return { docked, x: F.x, y: F.y, crosses: minItemCrosses, lastX };
        };
        const calicutRes = simFullSea([625, 550], 98, 5, 6, 3, 2, 3000);
        check("fixDelegateRoute=true Calicut (625,550)->Sakai escapes SW6/SE2 coast cleanly", calicutRes.docked, calicutRes);
        const sakaiLisbonRes = simFullSea(98, 0, 5, 6, 3, 2, 7000);
        check("fixDelegateRoute=true Sakai->Lisbon crosses x=720 item boundary cleanly", sakaiLisbonRes.docked && sakaiLisbonRes.crosses >= 1, sakaiLisbonRes);
        const lisbonCaribRes = simFullSea(0, 42, 5, 6, 3, 2, 5000);
        check("fixDelegateRoute=true Lisbon->Port42 crosses x=0 world wrap cleanly", lisbonCaribRes.docked && lisbonCaribRes.crosses >= 1, lisbonCaribRes);

        // Case 7b: Low-speed (<10kt) delegated sailing keeps per-cell heading stable and does not trigger false stuck recovery in open water
        {
          const stLow = new U.GameState(undefined, schema);
          stLow._prefs = { ...U.createDefaultPrefs(), fixDelegateRoute: true };
          const mLow = stLow.model, gLow = mLow.globals;
          gLow.port = 0xff;
          gLow.hero = 0;
          gLow.portFlags = 0;
          gLow.windCur = 0;
          const ctxLow = {
            state: stLow,
            prefs: stLow._prefs,
            rt: { year: 22, month: 0, day: 0, time: 24 },
            mapNodes: Uint8Array.from(rawMapNodes),
            nodesRT: Uint8Array.from(rawMapNodes),
            portAssets: { data: portJson, commands: commandsJson, sea: seaJson, fleet: fleetJson, worldmap: wm, colony: [] },
            sys: { rng: { random: () => 0 }, mouseHide() {}, mouseShow() {}, mousePos: () => ({ x: 0, y: 0 }), setCursorShape() {} },
            scr: { wideRenderer: null },
            ui: { stage: { runClassicOnly() {}, primitives: {} } },
          };
          const ssLow = new U.SeaScene(ctxLow, ctxLow.portAssets);
          const FLow = mLow.fleet(mLow.heroPerson().fleet);
          FLow.x = 45; FLow.y = 360; FLow.subX = 0; FLow.subY = 0;
          FLow.destX = 65; FLow.destY = 368; FLow.mission = 0; FLow.routeFlags = 0x6000;
          gLow.seaFlags2 = (gLow.seaFlags2 & 0xdf) | 0x80;
          ssLow.item = Math.trunc(FLow.x / 0x2d0) & 0xff;
          ssLow.region = ssLow.regionOf(); ssLow.decodeRegion(ssLow.region);
          ssLow.speed = 4; // 2kt
          const dirsPerCell = new Map();
          let maxStepSubDist = 0;
          for (let t = 0; t < 32; t++) {
            const d = ssLow.autoSteer(FLow);
            const cell = `${FLow.x},${FLow.y}`;
            if (!dirsPerCell.has(cell)) dirsPerCell.set(cell, new Set());
            dirsPerCell.get(cell).add(d);
            const px = FLow.x + FLow.subX / 60;
            const py = FLow.y + FLow.subY / 60;
            const out = {};
            ssLow.stepFleet(d, out);
            const exactKey = `${FLow.x},${FLow.y},${FLow.subX},${FLow.subY}`;
            if (ssLow._heroLastKey === exactKey) ssLow._heroStuckTicks++;
            else { ssLow._heroLastKey = exactKey; ssLow._heroStuckTicks = 0; }
            check("low-speed open water never triggers false exact-subpos stuck", ssLow._heroStuckTicks < 8, ssLow._heroStuckTicks);
            const nx = FLow.x + FLow.subX / 60;
            const ny = FLow.y + FLow.subY / 60;
            maxStepSubDist = Math.max(maxStepSubDist, Math.hypot(nx - px, ny - py));
          }
          let flippedSameCell = false;
          for (const set of dirsPerCell.values()) if (set.size > 1) flippedSameCell = true;
          check("low-speed autoSteer holds steady heading within each integer cell", !flippedSameCell, [...dirsPerCell.entries()].map(([k, v]) => [k, [...v]]));
          check("low-speed step distance stays ~4/60*sqrt(2) without double-step surge", maxStepSubDist < 0.12, maxStepSubDist);
        }

        // Case 8: Med NPC fleets under FleetAI.seaTick + daily never stack on concave pockets or region borders
        const newgameBin = fs.existsSync(path.resolve(__dirname, "../work/newgame.bin"))
          ? new Uint8Array(fs.readFileSync(path.resolve(__dirname, "../work/newgame.bin")))
          : null;
        if (newgameBin) {
          const stNpc = new U.GameState(newgameBin, schema);
          stNpc._prefs = { ...U.createDefaultPrefs(), fixDelegateRoute: true };
          const ctxNpc = {
            state: stNpc,
            prefs: stNpc._prefs,
            rt: { year: 34, month: 0, day: 9, time: 0 },
            mapNodes: Uint8Array.from(rawMapNodes),
            nodesRT: Uint8Array.from(rawMapNodes),
            portAssets: { data: portJson, commands: commandsJson, sea: seaJson, fleet: fleetJson, worldmap: wm, colony: [] },
            sys: { rng: { _s: 1, random(n) { this._s = (Math.imul(this._s, 1103515245) + 12345) & 0x7fffffff; return n ? this._s % n : 0; } }, mouseHide() {}, mouseShow() {}, mouseEvent() { return 0; }, mousePos: () => ({ x: 0, y: 0 }), setCursorShape() {} },
            scr: { wideRenderer: null }, menu: { disabled: 0 }, con: { left: 0, right: 80, puts() {} }, win: {}, palette: { ending: 0 }, noFleets: 0, persons: new Array(256).fill(0),
            ui: { stage: { runClassicOnly() {} }, primitives: { notice() { return false; } } },
          };
          const seaNpc = new U.SeaScene(ctxNpc, ctxNpc.portAssets);
          const aiNpc = new U.FleetAI(seaNpc);
          const mn = stNpc.model;
          mn.globals.port = 0xff;
          mn.globals.portFlags = (2 << 3) | 4;
          mn.globals.windCur = (4 << 3) | 1;
          const H = U.heroFleet(mn); H.x = 220; H.y = 360;
          seaNpc.item = 0; seaNpc.region = seaNpc.regionOf(); seaNpc.decodeRegion(seaNpc.region);
          const hist = new Map();
          for (let tick = 0; tick < 1800; tick++) {
            ctxNpc.rt.time = tick % 72;
            if (tick % 72 === 0) {
              mn.globals.portFlags = (((Math.floor(tick / 72) * 3) & 7) << 3) | 4;
              for (let k = 0; k < 70; k++) { const fl = mn.fleet(k); if (fl.addr !== H.addr) await aiNpc.daily(fl); }
            }
            await aiNpc.seaTick();
            for (let k = 0; k < 70; k++) {
              const fl = mn.fleet(k);
              if (fl.addr === H.addr || !(fl.flags & 1) || (fl.flags & 0x20) || !seaNpc.inRegion(fl.x, fl.y)) { hist.delete(k); continue; }
              const arr = hist.get(k) || [];
              arr.push(`${fl.x},${fl.y}`);
              if (arr.length > 90) arr.shift();
              hist.set(k, arr);
            }
          }
          const stuckNpc = [];
          for (const [k, arr] of hist) if (arr.length >= 85 && new Set(arr).size <= 3) stuckNpc.push(k);
          check("Med NPC fleets have 0 concave-bay/border stuck ships over 1800 ticks", stuckNpc.length === 0, stuckNpc);

          // Case 9: Manual sailing (seaFlags2 & 0x80 === 0) blocked against land does NOT bounce or change heading
          mn.globals.seaFlags2 &= ~0x80;
          H.x = 220; H.y = 360;
          seaNpc.item = 0; seaNpc.region = seaNpc.regionOf(); seaNpc.decodeRegion(seaNpc.region);
          let bx = -1, by = -1;
          for (let y = 1; y < 71 && bx < 0; y++) {
            for (let x = 1; x < 71; x++) {
              if (!seaNpc.mapBuf || seaNpc.mapBuf[y * 0x60 + x] >= 0x34) continue;
              if (seaNpc.mapBuf[(y - 1) * 0x60 + x] >= 0x34 && seaNpc.mapBuf[(y - 1) * 0x60 + x + 1] >= 0x34 && seaNpc.mapBuf[(y - 1) * 0x60 + x - 1] >= 0x34) {
                bx = (seaNpc.item * 0x2d0 + seaNpc.bda6 + x) % 0x870;
                by = seaNpc.bdaa + y;
                break;
              }
            }
          }
          if (bx >= 0) {
            H.x = bx; H.y = by; H.dir = 0;
            seaNpc.blocked();
            check("Manual sailing blocked() does not bounce position or overwrite heading", H.x === bx && H.y === by && H.dir === 0, { bx, by, x: H.x, y: H.y, dir: H.dir });
          }

          // Case 10: _exactFleetCoord clamps visual subX/subY at coastline so ship sprite never overlaps adjacent land
          {
            let eastCoast = null;
            let openSea = null;
            for (let y = 2; y < 68; y++) {
              for (let x = 2; x < 68; x++) {
                const isWater2x2 =
                  seaNpc.mapBuf[y * 0x60 + x] < 0x34 &&
                  seaNpc.mapBuf[y * 0x60 + x + 1] < 0x34 &&
                  seaNpc.mapBuf[(y + 1) * 0x60 + x] < 0x34 &&
                  seaNpc.mapBuf[(y + 1) * 0x60 + x + 1] < 0x34;
                if (!isWater2x2) continue;
                const eastLand = seaNpc.mapBuf[y * 0x60 + x + 2] >= 0x34 || seaNpc.mapBuf[(y + 1) * 0x60 + x + 2] >= 0x34;
                const southWater = seaNpc.mapBuf[(y + 2) * 0x60 + x] < 0x34 && seaNpc.mapBuf[(y + 2) * 0x60 + x + 1] < 0x34;
                const eastWater = seaNpc.mapBuf[y * 0x60 + x + 2] < 0x34 && seaNpc.mapBuf[(y + 1) * 0x60 + x + 2] < 0x34;
                const seWater = seaNpc.mapBuf[(y + 2) * 0x60 + x + 2] < 0x34;
                if (!eastCoast && eastLand && southWater) eastCoast = { x, y };
                if (!openSea && eastWater && southWater && seWater) openSea = { x, y };
                if (eastCoast && openSea) break;
              }
              if (eastCoast && openSea) break;
            }
            if (eastCoast) {
              const gx = (seaNpc.item * 0x2d0 + seaNpc.bda6 + eastCoast.x) % 0x870;
              const gy = seaNpc.bdaa + eastCoast.y;
              H.x = gx; H.y = gy; H.subX = 0x3b; H.subY = 0x1e;
              const ec = seaNpc._exactFleetCoord(H);
              check("_exactFleetCoord clamps visual subX at east coast land border while keeping logical subX", ec[0] === gx && ec[1] > gy && H.subX === 0x3b, { gx, gy, ec, subX: H.subX });
            }
            if (openSea) {
              const gx = (seaNpc.item * 0x2d0 + seaNpc.bda6 + openSea.x) % 0x870;
              const gy = seaNpc.bdaa + openSea.y;
              H.x = gx; H.y = gy; H.subX = 0x3b; H.subY = 0x1e;
              const ec = seaNpc._exactFleetCoord(H);
              check("_exactFleetCoord preserves sub-tile interpolation in open water", Math.abs(ec[0] - (gx + 0x3b / 0x3c)) < 1e-6 && Math.abs(ec[1] - (gy + 0x1e / 0x3c)) < 1e-6, { gx, gy, ec });
            }
            let southCorner = null;
            for (let y = 3; y < 68 && !southCorner; y++) {
              for (let x = 4; x < 68 && !southCorner; x++) {
                const isWater2x2 =
                  seaNpc.mapBuf[y * 0x60 + x] < 0x34 &&
                  seaNpc.mapBuf[y * 0x60 + x + 1] < 0x34 &&
                  seaNpc.mapBuf[(y + 1) * 0x60 + x] < 0x34 &&
                  seaNpc.mapBuf[(y + 1) * 0x60 + x + 1] < 0x34;
                if (!isWater2x2) continue;
                const southLand = seaNpc.mapBuf[(y + 2) * 0x60 + x] >= 0x34;
                const swColWater =
                  seaNpc.mapBuf[y * 0x60 + x - 1] < 0x34 &&
                  seaNpc.mapBuf[(y + 1) * 0x60 + x - 1] < 0x34 &&
                  seaNpc.mapBuf[(y + 2) * 0x60 + x - 1] < 0x34 &&
                  seaNpc.mapBuf[(y + 2) * 0x60 + x - 2] < 0x34 &&
                  seaNpc.mapBuf[(y + 2) * 0x60 + x - 3] < 0x34;
                const seLandWater = seaNpc.mapBuf[(y + 2) * 0x60 + x + 1] < 0x34;
                if (southLand && swColWater && seLandWater) southCorner = { x, y };
              }
            }
            if (southCorner) {
              const gx = (seaNpc.item * 0x2d0 + seaNpc.bda6 + southCorner.x) % 0x870;
              const gy = seaNpc.bdaa + southCorner.y;
              H.x = gx; H.y = gy; H.subX = 0x05; H.subY = 0x32;
              seaNpc.resetSeaInterp();
              seaNpc.beginSeaStepSnapshot();
              // Move NW completely clear of the south headland corner: static _exactFleetCoord pops south, rawInterp stays monotone NW
              H.x = (gx - 3 + 0x870) % 0x870; H.y = gy; H.subX = 0x30; H.subY = 0x28;
              seaNpc.commitSeaStepSnapshot();
              const rp = seaNpc._seaInterp.rawPrev.get(H.addr);
              const rc = seaNpc._seaInterp.rawCurr.get(H.addr);
              const cp = seaNpc._seaInterp.prev.get(H.addr);
              const cc = seaNpc._seaInterp.curr.get(H.addr);
              check(
                "rawInterp snapshots stay monotone NW off coastal corner without backward Y unclamp pop",
                Boolean(rp && rc && cp && cc && cp[1] === gy && cc[1] > gy && rc[1] < rp[1]),
                { rp, rc, cp, cc },
              );
            }
          }
          // Case 11: NPC port entry docks cleanly around capes, narrow straits, and inland harbor icons
          {
            const dockCases = [
              ["Seville strait -> port 1", 1, 134, 376],
              ["Athens east isthmus -> port 16", 16, 331, 366],
              ["Antwerp north cape -> port 35", 35, 239, 238],
              ["Inland port 46", 46, 1822, 594],
              ["Inland port 98", 98, 1004, 392],
            ];
            for (const [label, pid, sx, sy] of dockCases) {
              const stDock = new U.GameState(newgameBin, schema);
              stDock._prefs = { ...U.createDefaultPrefs(), fixDelegateRoute: true };
              const ctxDock = {
                state: stDock,
                prefs: stDock._prefs,
                rt: { year: 34, month: 0, day: 9, time: 0 },
                mapNodes: Uint8Array.from(rawMapNodes),
                nodesRT: Uint8Array.from(rawMapNodes),
                portAssets: { data: portJson, commands: commandsJson, sea: seaJson, fleet: fleetJson, worldmap: wm, colony: [] },
                sys: { rng: { random: () => 0 }, mouseHide() {}, mouseShow() {}, mouseEvent() { return 0; }, mousePos: () => ({ x: 0, y: 0 }), setCursorShape() {} },
                scr: { wideRenderer: null }, menu: { disabled: 0 }, con: { left: 0, right: 80, puts() {} }, win: {}, palette: { ending: 0 }, noFleets: 0, persons: new Array(256).fill(0),
                ui: { stage: { runClassicOnly() {} }, primitives: { notice() { return false; } } },
              };
              const seaDock = new U.SeaScene(ctxDock, ctxDock.portAssets);
              const aiDock = new U.FleetAI(seaDock);
              const mnDock = stDock.model;
              mnDock.globals.port = 0xff;
              mnDock.globals.portFlags = (2 << 3) | 4;
              mnDock.globals.windCur = 0;
              const HDock = U.heroFleet(mnDock);
              HDock.x = sx; HDock.y = sy;
              seaDock.item = Math.trunc(sx / 0x2d0);
              seaDock.region = seaDock.regionOf();
              seaDock.decodeRegion(seaDock.region);
              const flDock = mnDock.fleet(5);
              const ptDock = mnDock.port(pid);
              flDock.flags = 1; flDock.mission = 0; flDock.homePort = pid; flDock.target = pid;
              flDock.destX = ptDock.x; flDock.destY = ptDock.y;
              flDock.x = sx; flDock.y = sy; flDock.subX = 0; flDock.subY = 0;
              flDock.routeFlags = 0x4000;
              let docked = false;
              for (let t = 0; t < 240; t++) {
                await aiDock.seaTick();
                if (flDock.flags & U.FleetFlag.IN_PORT) { docked = true; break; }
              }
              check(`NPC docking (${label}) arrives cleanly without coastal stall`, docked, { pid, end: [flDock.x, flDock.y], rf: flDock.routeFlags.toString(16) });
            }
          }

          // Case 12: Headwind NPC fleets across key regions never oscillate between <=5 cells
          {
            const oscRegions = [
              ["Canary/WAfrica", 100, 440],
              ["Med-East", 340, 375],
              ["NorthSea", 230, 240],
              ["Caribbean", 1830, 520],
              ["WestAfrica-Cape", 250, 720],
            ];
            for (const [label, hx, hy] of oscRegions) {
              const stOsc = new U.GameState(newgameBin, schema);
              stOsc._prefs = { ...U.createDefaultPrefs(), fixDelegateRoute: true, fixPirateChase: true };
              let oscRng = 12345;
              const ctxOsc = {
                state: stOsc,
                prefs: stOsc._prefs,
                rt: { year: 35, month: 3, day: 20, time: 0 },
                mapNodes: Uint8Array.from(rawMapNodes),
                nodesRT: Uint8Array.from(rawMapNodes),
                portAssets: { data: portJson, commands: commandsJson, sea: seaJson, fleet: fleetJson, worldmap: wm, colony: [] },
                sys: { rng: { random: n => (n ? ((Math.imul(1103515245, ++oscRng) >>> 16) % n) : 0) }, mouseHide() {}, mouseShow() {}, mouseEvent() { return 0; }, mousePos: () => ({ x: 0, y: 0 }), setCursorShape() {} },
                scr: { wideRenderer: null }, menu: { disabled: 0 }, con: { left: 0, right: 80, puts() {} }, win: {}, palette: { ending: 0 }, noFleets: 0, persons: new Array(256).fill(0),
                ui: { stage: { runClassicOnly() {} }, primitives: { notice() { return false; } } },
              };
              const seaOsc = new U.SeaScene(ctxOsc, ctxOsc.portAssets);
              const aiOsc = new U.FleetAI(seaOsc);
              const mnOsc = stOsc.model;
              mnOsc.globals.port = 0xff;
              mnOsc.globals.portFlags = (4 << 3) | 4;
              mnOsc.globals.windCur = (4 << 3) | 2;
              const HOsc = U.heroFleet(mnOsc);
              HOsc.x = hx; HOsc.y = hy;
              seaOsc.item = Math.trunc(hx / 0x2d0);
              seaOsc.region = seaOsc.regionOf();
              seaOsc.decodeRegion(seaOsc.region);

              const winHist = new Map();
              const oscillated = [];
              for (let tick = 0; tick < 900; tick++) {
                ctxOsc.rt.time = tick % 72;
                if (tick % 72 === 0) {
                  for (let k = 0; k < 70; k++) { const fl = mnOsc.fleet(k); if (fl.addr !== HOsc.addr) await aiOsc.daily(fl); }
                }
                await aiOsc.seaTick();
                for (let k = 0; k < 70; k++) {
                  const fl = mnOsc.fleet(k);
                  if (fl.addr === HOsc.addr || !(fl.flags & 1) || (fl.flags & 0x20) || !seaOsc.inRegion(fl.x, fl.y)) { winHist.delete(k); continue; }
                  const arr = winHist.get(k) || [];
                  arr.push(`${fl.x},${fl.y}`);
                  if (arr.length > 60) arr.shift();
                  winHist.set(k, arr);
                  if (arr.length === 60) {
                    const seq = [arr[0]];
                    for (let i = 1; i < arr.length; i++) if (arr[i] !== arr[i - 1]) seq.push(arr[i]);
                    const uniq = new Set(seq);
                    const revisits = seq.length - uniq.size;
                    if (uniq.size <= 5 && revisits >= 2 && !oscillated.includes(k)) oscillated.push(k);
                  }
                }
              }
              check(`NPC headwind navigation (${label}) has 0 oscillating fleets over 900 ticks`, oscillated.length === 0, oscillated);
            }
          }

          // Case 12: Continuous stepless physics engine on real terrain (SW Iberia staircase, Gibraltar strait, 360° heading, 1-tile gap rejection, delegated + NPC)
          {
            const mkContSea = (hx, hy, curCode) => {
              const stC = new U.GameState(newgameBin, schema);
              stC._prefs = { ...U.createDefaultPrefs(), fixDelegateRoute: true };
              let cRng = 777;
              const ctxC = {
                state: stC,
                prefs: stC._prefs,
                rt: { year: 35, month: 3, day: 20, time: 0 },
                mapNodes: Uint8Array.from(rawMapNodes),
                nodesRT: Uint8Array.from(rawMapNodes),
                portAssets: { data: portJson, commands: commandsJson, sea: seaJson, fleet: fleetJson, worldmap: wm, colony: [] },
                sys: {
                  timer: { virtual: false },
                  rng: { random: n => (n ? ((Math.imul(1103515245, ++cRng) >>> 16) % n) : 0) },
                  mouseHide() {}, mouseShow() {}, mouseEvent() { return 0; }, mousePos: () => ({ x: 0, y: 0 }), setCursorShape() {},
                },
                scr: { wideRenderer: null }, menu: { disabled: 0 }, con: { left: 0, right: 80, puts() {} }, win: {}, palette: { ending: 0 }, noFleets: 0, persons: new Array(256).fill(0),
                ui: { stage: { runClassicOnly() {}, translateSeaInput: ({ key }) => key }, primitives: { notice() { return false; } } },
              };
              const seaC = new U.SeaScene(ctxC, ctxC.portAssets);
              const aiC = new U.FleetAI(seaC);
              const mnC = stC.model;
              mnC.globals.port = 0xff;
              mnC.globals.portFlags = (2 << 3) | 5;
              mnC.globals.windCur = curCode;
              const HC = U.heroFleet(mnC);
              HC.x = hx; HC.y = hy; HC.subX = 0; HC.subY = 0; HC.dir = 2;
              U.heroShipSlot(mnC, 0).flags = 0x10;
              seaC.item = Math.trunc(hx / 0x2d0);
              seaC.region = seaC.regionOf();
              seaC.decodeRegion(seaC.region);
              seaC.resetSeaInterp();
              return { seaC, aiC, mnC, HC };
            };

            // 12a: SW Iberia staircase coast (136, 379) eastbound with North2 and South2 currents
            for (const [label, curCode] of [["North2", (0 << 3) | 2], ["South2", (4 << 3) | 2]]) {
              const { seaC, HC } = mkContSea(136, 379, curCode);
              const isLand = (tx, ty) => seaC.isSeaTileLand(tx, ty);
              seaC.steerAngle(Math.PI / 2); // due East
              let prevPos = seaC.getContinuousFleetPos(HC);
              let maxFrameDist = 0;
              let anyOverlap = false;
              let anyLandAnchor = false;
              for (let f = 0; f < 600; f++) {
                seaC.stepContinuousFrame(1 / 60);
                const pos = seaC.getContinuousFleetPos(HC);
                if (!pos || !U.isCircleWaterClear(pos[0] + 1.0, pos[1] + 1.0, U.SHIP_COLLISION_RADIUS - 2e-3, isLand)) {
                  anyOverlap = true;
                }
                if (seaC.landAt(HC.x, HC.y)) anyLandAnchor = true;
                const d = Math.hypot(U.wrapDeltaX(prevPos[0], pos[0]), pos[1] - prevPos[1]);
                if (d > maxFrameDist) maxFrameDist = d;
                prevPos = pos;
              }
              const endPos = seaC.getContinuousFleetPos(HC);
              check(
                `Continuous SW Iberia staircase (${label}): 0 overlap, 0 land anchor, smooth maxFrameDist=${maxFrameDist.toFixed(4)}, enters strait wx=${endPos[0].toFixed(2)}`,
                !anyOverlap && !anyLandAnchor && maxFrameDist < 0.28 && endPos[0] > 142,
                { anyOverlap, anyLandAnchor, maxFrameDist, endPos },
              );
            }

            // 12b: Gibraltar 2-tile strait passage (136, 381) eastbound
            {
              const { seaC, HC } = mkContSea(136, 381, 0);
              const isLand = (tx, ty) => seaC.isSeaTileLand(tx, ty);
              seaC.steerAngle(Math.PI / 2);
              let anyOverlap = false;
              for (let f = 0; f < 600; f++) {
                seaC.stepContinuousFrame(1 / 60);
                const pos = seaC.getContinuousFleetPos(HC);
                if (!U.isCircleWaterClear(pos[0] + 1.0, pos[1] + 1.0, U.SHIP_COLLISION_RADIUS - 2e-3, isLand)) anyOverlap = true;
              }
              const endPos = seaC.getContinuousFleetPos(HC);
              check("Continuous Gibraltar 2-tile strait sails smoothly through to wx > 146 with 0 overlap", !anyOverlap && endPos[0] > 146, { anyOverlap, endPos });
            }

            // 12c: Synthetic 1-tile gap rejects circle hull R=0.96
            {
              const canalLand = (tx, ty) => ty < 10 || ty >= 11; // 1-tile tall gap at y=10
              const clear = U.isCircleWaterClear(10.5, 10.5, U.SHIP_COLLISION_RADIUS, canalLand);
              check("Continuous hull R=0.96 rejects 1-tile gap", clear === false, { clear });
            }

            // 12d: 360° arbitrary angle (33° NE) moves along true bearing in open Atlantic
            {
              const { seaC, HC } = mkContSea(100, 400, 0);
              const rad = (33 * Math.PI) / 180;
              seaC.steerAngle(rad);
              const start = seaC.getContinuousFleetPos(HC);
              for (let f = 0; f < 60; f++) seaC.stepContinuousFrame(1 / 60);
              const end = seaC.getContinuousFleetPos(HC);
              const dx = U.wrapDeltaX(start[0], end[0]);
              const dy = end[1] - start[1];
              const actualAng = U.normalizeAngle(Math.atan2(dx, -dy));
              check("Continuous 360° arbitrary heading (33°) sails along exact bearing", Math.abs(U.shortestAngleDelta(rad, actualAng)) < 0.08 && Math.hypot(dx, dy) > 0.2, { rad, actualAng, dx, dy });
            }

            // 12e: External teleport/load resyncs SeaPhysicsWorld immediately
            {
              const { seaC, HC } = mkContSea(100, 400, 0);
              HC.x = 112; HC.y = 408; HC.subX = 0; HC.subY = 0;
              const synced = seaC.getContinuousFleetPos(HC);
              check("Continuous physics resyncs immediately when fleet coords are externally modified", Boolean(synced && Math.abs(synced[0] - 112) < 1e-3 && Math.abs(synced[1] - 408) < 1e-3), synced);
            }

            // A game day is 72 sea ticks. Changing wall-clock speed must not change its distance.
            for (const frameMs of [17, 20, 40, 80]) {
              const sailDay = async (scale) => {
                const { seaC, HC } = mkContSea(100, 400, 0);
                let now = 0, polls = 0;
                seaC._seaClockNow = () => now;
                seaC.calcSeaStepMs = () => 40; // 17ms frames deliberately leave time for the next tick
                seaC.continuousHeroSpeed = () => 8; // stay on the same unobstructed water leg
                seaC.c.sys.timeScale = scale;
                seaC.c.sys.poll = async () => {
                  if (++polls > 400) throw Error("sea day stalled");
                  now += frameMs;
                };
                seaC.c.menu.source = () => 0;
                seaC.resetSeaInterp();
                seaC.steerAngle(Math.PI / 2);
                const start = seaC.getContinuousFleetPos(HC)[0];
                for (let i = 0; i < 72; i++) await seaC.waitSeaStepPace();
                return U.wrapDeltaX(start, seaC.getContinuousFleetPos(HC)[0]);
              };
              const normal = await sailDay(1), fast = await sailDay(4);
              check(`Sea day distance at 4x matches 1x (${frameMs}ms wall frames)`, normal > 0 && Math.abs(fast - normal) < 1e-6, { normal, fast });
            }

            // A new physics world (load/reset) must round-trip the saved 1/60-tile position.
            {
              const { seaC, HC } = mkContSea(100, 400, 0);
              HC.subX = 45; HC.subY = 15; // older/DOS save, nonnegative residuals
              let p = seaC.getContinuousFleetPos(HC);
              check("Existing sea save restores positive sub-tile bytes", Math.abs(p[0] - 100.75) < 1e-8 && Math.abs(p[1] - 400.25) < 1e-8, p);
              const water = () => false;
              for (const [x, y] of [[100.2, 400.7], [100.8, 400.1], [U.SEA_WORLD_W - 0.25, 404.75]]) {
                const saved = U.projectToLegal2x2(x, y, water);
                Object.assign(HC, saved);
                p = new U.SeaPhysicsWorld().getPos(HC, water);
                check(`Continuous position round-trips anchor and fractional bytes (${x}, ${y})`, Math.abs(U.wrapDeltaX(x, p[0])) <= 1/120 + 1e-8 && Math.abs(y - p[1]) <= 1/120 + 1e-8, { saved, p });
              }
              // Floor anchor overlaps land, although the circle itself is clear.
              const shore = (x, y) => x === 100 && y === 400;
              const saved = U.projectToLegal2x2(100.8, 400.6, shore);
              Object.assign(HC, saved);
              p = new U.SeaPhysicsWorld().getPos(HC, shore);
              check("Coastal save retains signed residual from a legal anchor", U.isFootprint2x2WaterAt(saved.x, saved.y, shore)
                && saved.subX > 127 && Math.abs(p[0] - 100.8) < 1e-8 && Math.abs(p[1] - 400.6) < 1e-8, { saved, p });
            }

            // 12f: Continuous NPC fleet stepping keeps 0 overlap and valid landAt=0 anchors
            {
              const { seaC, aiC, mnC, HC } = mkContSea(136, 381, 0);
              const isLand = (tx, ty) => seaC.isSeaTileLand(tx, ty);
              let npcMoved = 0;
              let npcBad = 0;
              for (let tick = 0; tick < 30; tick++) {
                await aiC.seaTick();
                for (let f = 0; f < 10; f++) seaC.stepContinuousFrame(1 / 60);
              }
              for (let k = 0; k < 70; k++) {
                const fl = mnC.fleet(k);
                if (fl.addr === HC.addr || !(fl.flags & 1) || (fl.flags & 0x20)) continue;
                const pos = seaC.physics.bodies.get(fl.addr);
                if (pos && pos.npcActive) {
                  npcMoved++;
                  if (seaC.landAt(fl.x, fl.y) || !U.isCircleWaterClear(pos.wx + 1.0, pos.wy + 1.0, U.SHIP_COLLISION_RADIUS - 2e-3, isLand)) npcBad++;
                }
              }
              check(`Continuous NPC fleets move smoothly in-region with 0 overlap (active=${npcMoved})`, npcBad === 0, { npcMoved, npcBad });
            }

            // 12g: Right-click pause toggles off cleanly on second right-click or left-click 360° steer
            {
              let mEvent = 0x82;
              let polls = 0;
              const stR = new U.GameState(newgameBin, schema);
              stR._prefs = { ...U.createDefaultPrefs(), fixDelegateRoute: true };
              const ctxR = {
                state: stR,
                prefs: stR._prefs,
                rt: { year: 35, month: 3, day: 20, time: 0 },
                mapNodes: Uint8Array.from(rawMapNodes),
                nodesRT: Uint8Array.from(rawMapNodes),
                portAssets: { data: portJson, commands: commandsJson, sea: seaJson, fleet: fleetJson, worldmap: wm, colony: [] },
                sys: {
                  timer: { virtual: false },
                  rng: { random: () => 0 },
                  kbhit: () => false,
                  mouseAny: () => (mEvent === 0x80 ? 0 : 1),
                  mouseEvent: () => mEvent,
                  mousePos: () => ({ x: 0, y: 0 }),
                  mouse: { vx: 900, vy: 360, lastClick: null },
                  flush() {},
                  async poll() {
                    polls++;
                    if (polls === 1) mEvent = 0x80;       // release first right-click -> stays paused
                    else if (polls === 3) mEvent = 0x82;  // second right-click -> resumes
                    else if (polls === 4) mEvent = 0x80;  // release second right-click
                    else if (polls > 20) throw new Error("seaInput right-click resume hung");
                  },
                  mouseHide() {}, mouseShow() {}, setCursorShape() {},
                },
                scr: { viewW: 1280, viewH: 720, wideRenderer: null },
                menu: {
                  source: () => (mEvent === 0x80 ? 0 : 1),
                  async waitRelease() { while (mEvent !== 0x80) await ctxR.sys.poll(); },
                },
                con: { left: 0, right: 80, puts() {} },
                win: {},
                palette: { ending: 0 },
                noFleets: 0,
                persons: new Array(256).fill(0),
                ui: {
                  stage: {
                    runClassicOnly() {},
                    translateSeaInput: ({ key, sys, steerFromViewPos }) => {
                      if (key === 0xff && sys.mouse?.vx !== undefined && sys.mouse?.vy !== undefined) {
                        return steerFromViewPos(sys.mouse.vx, sys.mouse.vy);
                      }
                      return key;
                    },
                  },
                  primitives: { notice() { return false; } },
                },
              };
              const seaR = new U.SeaScene(ctxR, ctxR.portAssets);
              stR.model.globals.port = 0xff;
              U.heroFleet(stR.model).x = 100;
              U.heroFleet(stR.model).y = 400;
              U.heroShipSlot(stR.model, 0).flags = 0x10;
              seaR.item = 0;
              seaR.region = seaR.regionOf();
              seaR.decodeRegion(seaR.region);
              seaR.resetSeaInterp();

              await seaR.seaInput();
              check("Right-click pause resumes cleanly on second right-click", (seaR.a9c8 & 1) === 0 && polls >= 4, { a9c8: seaR.a9c8, polls });

              // Pause again with right-click, then resume by left-clicking open sea (360° steer)
              mEvent = 0x82;
              polls = 0;
              ctxR.sys.poll = async () => {
                polls++;
                if (polls === 1) mEvent = 0x80;
                else if (polls === 3) mEvent = 0x81; // left-click steer
                else if (polls === 4) mEvent = 0x80;
                else if (polls > 20) throw new Error("seaInput left-click steer resume hung");
              };
              await seaR.seaInput();
              check("Right-click pause resumes cleanly on left-click 360° steer", (seaR.a9c8 & 1) === 0 && polls >= 3, { a9c8: seaR.a9c8, polls });
            }

            // 12j: Modern sea pacing & scroll ignore legacy save fields seaSpeed and seaScroll
            {
              const { seaC, mnC, HC } = mkContSea(120, 400, 0);
              mnC.globals.seaSpeed = 0; const s0 = seaC.calcSeaStepMs();
              mnC.globals.seaSpeed = 5; const s5 = seaC.calcSeaStepMs();
              mnC.globals.seaSpeed = 10; const s10 = seaC.calcSeaStepMs();
              check(
                "Modern calcSeaStepMs locks to fixed 0 baseline regardless of globals.seaSpeed",
                s0 === s5 && s5 === s10 && s5 > 32 && s5 < 35,
                { s0, s5, s10 },
              );

              const runScrollAt = (scrollVal) => {
                mnC.globals.seaScroll = scrollVal;
                HC.x = 120; HC.y = 400;
                seaC.vx1006 = 100; seaC.vy1008 = 390;
                seaC.scroll();
                return [seaC.vx1006, seaC.vy1008];
              };
              const sc0 = runScrollAt(0);
              const sc10 = runScrollAt(10);
              check(
                "Modern scroll() ignores globals.seaScroll and locks to 0 (0 vs 10 identical in non-virtual mode)",
                sc0[0] === 101 && sc0[1] === 389 && sc10[0] === 101 && sc10[1] === 389,
                { sc0, sc10 },
              );

              // Non-virtual Title ignores globals.options & OptionFlag.BGM
              let fadeOuts = 0;
              const titleMockCtx = {
                scr: { clear() {} },
                palette: { fadeToTarget: async () => {}, fadeBlack: async () => {} },
                state: { model: { globals: { options: 0, weather: 0, mouseSens: 3 } } },
                sys: { timer: { virtual: false }, setMousePos() {}, mickeyRatio: [10, 10] },
                con: { f29: 0 },
                bgm: { optionOff: () => true, fadeOut() { fadeOuts++; } },
                sfx: { off() {}, voice() {}, note() {} },
                ui: { stage: { initTitlePalette: async fn => { await fn(); } } },
              };
              const titleObj = new U.Title(titleMockCtx);
              await titleObj.init();
              titleMockCtx.state.model.globals.options = 0;
              await titleObj.afterLoad();
              check(
                "Modern non-virtual Title clears bgm.optionOff and ignores options.BGM=0 on afterLoad",
                titleMockCtx.bgm.optionOff === null && fadeOuts === 0,
                { optionOff: titleMockCtx.bgm.optionOff, fadeOuts },
              );
            }

            // 12h: Crossing item 0 -> 1 (Lisbon -> Wellington) syncs item, _decodedItem, vx1006 and blocks NE Wellington peninsula land
            {
              const { seaC, HC } = mkContSea(112, 379, 0);
              seaC.vx1006 = 100;
              seaC.vy1008 = 368;
              HC.x = 1210; HC.y = 900; HC.subX = 0; HC.subY = 0;
              seaC.syncRegionAfterContinuousMove();
              check(
                "Crossing item 0->1 resets region, decodes item 1, and recenters vx1006 into item 1",
                seaC.item === 1 && seaC._decodedItem === 1 && Math.trunc(seaC.vx1006 / 720) === 1 && seaC.isSeaTileLand(1215, 905) === true,
                { item: seaC.item, decodedItem: seaC._decodedItem, vx1006: seaC.vx1006, land1215: seaC.isSeaTileLand(1215, 905) },
              );
            }

            // 12i: Wellington South Island diagonal cove (1200, 910) escapes cleanly NE into open water
            {
              const { seaC, HC } = mkContSea(1200, 910, 0);
              const isLand = (tx, ty) => seaC.isSeaTileLand(tx, ty);
              seaC.steerAngle(Math.PI / 4); // NE
              for (let f = 0; f < 180; f++) seaC.stepContinuousFrame(1 / 60);
              const endPos = seaC.getContinuousFleetPos(HC);
              check(
                "Wellington diagonal cove (1200, 910) escapes cleanly NE without trapping",
                Boolean(endPos && endPos[0] >= 1202 && endPos[1] <= 908 && !seaC.landAt(HC.x, HC.y) && U.isCircleWaterClear(endPos[0] + 1.0, endPos[1] + 1.0, 0.65, isLand)),
                { endPos, fx: HC.x, fy: HC.y },
              );
            }

            // 12j: fixSupplyMorale toggle prevents cross-ship supply morale over-penalty and unsigned desert() crew wipeout
            {
              check("DEFAULT_PREFS enables fixSupplyMorale by default", U.DEFAULT_PREFS.fixSupplyMorale === true && U.RULE_TOGGLES.some(t => t.key === "fixSupplyMorale"));
              const runSupplyCase = (fixOn) => {
                const stS = new U.GameState(newgameBin, schema);
                const mS = stS.model;
                const prefs = { ...U.createDefaultPrefs(), fixSupplyMorale: fixOn };
                const ctxS = {
                  state: stS,
                  prefs,
                  rt: { year: 35, month: 3, day: 20, time: 0 },
                  portAssets: { data: portJson, commands: commandsJson, sea: seaJson, fleet: fleetJson, worldmap: wm, colony: [] },
                  sys: { timer: { virtual: true }, rng: { random: () => 0 } },
                  scr: { wideRenderer: null },
                };
                const seaS = new U.SeaScene(ctxS, ctxS.portAssets);
                mS.globals.port = 0xff;
                U.setFoodRationPct(mS, 50);
                U.setWaterRationPct(mS, 50);
                for (let i = 0; i < 4; i++) {
                  const sv = U.heroShipSlot(mS, i);
                  const cs = mS.crewSlot(i);
                  sv.flags = 0x10;
                  sv.crew = 50;
                  cs.captain = i;
                  mS.person(i).setStats(0, 50); // leadership=50 -> v = 100 - 10 - 50 = 40 -> d = 8
                  cs.food = i === 0 ? 500 : 0;
                  cs.water = i === 0 ? 500 : 0;
                  cs.morale = i === 0 ? 22 : 80;
                }
                seaS.foodDaily();
                return {
                  crews: [0, 1, 2, 3].map(i => U.heroShipSlot(mS, i).crew),
                  morales: [0, 1, 2, 3].map(i => mS.crewSlot(i).morale),
                  food0: mS.crewSlot(0).food,
                  directDesertOnHighMorale: (() => {
                    const before = U.heroShipSlot(mS, 1).crew;
                    seaS.desert(1);
                    return { before, after: U.heroShipSlot(mS, 1).crew };
                  })(),
                };
              };
              const offRes = runSupplyCase(false);
              const onRes = runSupplyCase(true);
              check(
                "fixSupplyMorale=false reproduces classic DOS underflow crew wipe on borrowing ships",
                offRes.crews[1] === 0 && offRes.crews[2] === 0 && offRes.crews[3] === 0 && offRes.morales[0] === 0,
                offRes,
              );
              check(
                "fixSupplyMorale=true deducts food from supplier, applies morale per ship, and prevents crew wipeout",
                onRes.crews[1] === 50 && onRes.crews[2] === 50 && onRes.crews[3] === 50
                  && onRes.crews[0] === 46
                  && onRes.morales[0] === 14 && onRes.morales[1] === 72 && onRes.morales[2] === 72 && onRes.morales[3] === 72
                  && onRes.food0 === 396
                  && onRes.directDesertOnHighMorale.after === 50,
                onRes,
              );
            }
          }
        }
      }
    }

    console.log(`[domain_tests] passed=${passed} failed=${failed}`);
    if (failed > 0) process.exit(1);
  })();
})();
