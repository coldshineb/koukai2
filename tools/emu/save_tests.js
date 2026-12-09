// save_tests.js — 现代 uw2-save-v2 JSON 存盘格式、只读 KOUKAI2.DAT 导入器与 SaveStore 单元测试
(function () {
  const fs = require("fs");
  const path = require("path");
  const ROOT = path.resolve(__dirname, "../..");
  if (typeof session === "undefined" && typeof globalThis.UI === "undefined") {
    require(path.resolve(ROOT, "tools/work/ui_bundle.js"));
  }
  const U = (typeof session !== "undefined" ? session : globalThis).UI;
  const A = path.resolve(ROOT, "web/assets");
  const schema = JSON.parse(fs.readFileSync(path.join(A, "data/schema.json"), "utf8"));
  const codec = new U.TextCodec(JSON.parse(fs.readFileSync(path.join(A, "font/charmap.json"), "utf8")));
  const newgame = new Uint8Array(fs.readFileSync(path.resolve(ROOT, "tools/work/newgame.bin")));
  const k2 = new Uint8Array(fs.readFileSync(path.resolve(ROOT, "tools/work/sea2/KOUKAI2.DAT")));

  let passed = 0, failed = 0;
  function check(name, cond, detail) {
    if (cond) { passed++; console.log("OK   " + name); }
    else { failed++; console.error("FAIL " + name + (detail !== undefined ? " -> " + JSON.stringify(detail) : "")); }
  }
  const eqBytes = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

  function hasUnknownKeys(obj) {
    if (!obj || typeof obj !== "object") return false;
    if (Array.isArray(obj)) return obj.some(hasUnknownKeys);
    for (const [k, v] of Object.entries(obj)) {
      if (k.startsWith("u_") || k.endsWith("Tail")) return true;
      if (hasUnknownKeys(v)) return true;
    }
    return false;
  }

  // ---- 1. uw2-save-v2 clean named JSON + exact roundtrip ----
  {
    const v2 = U.stateBytesToV2(newgame, schema, codec, { includeCompat: true });
    check("v2 tables contain zero u_xx / *Tail keys", !hasUnknownKeys(v2.tables));
    check("v2 exact roundtrip == newgame.bin", eqBytes(U.v2ToStateBytes(v2, schema, codec), newgame));

    // Pure semantic JSON (no _compat) overlaid onto baseState
    const pure = U.stateBytesToV2(newgame, schema, codec, { includeCompat: false });
    check("pure v2 has no _compat", pure._compat === undefined);
    check("pure v2 overlaid onto baseState == newgame.bin", eqBytes(U.v2ToStateBytes(pure, schema, codec, newgame), newgame));

    // Mutate named field in pure JSON and verify encoded bytes reflect change
    pure.globals.money = 123456;
    const mutatedBytes = U.v2ToStateBytes(pure, schema, codec, newgame);
    const st = new U.GameState(mutatedBytes, schema);
    check("pure v2 mutated globals.money reflected in GameState", st.model.globals.money === 123456, st.model.globals.money);
  }

  // ---- 2. Read-only KOUKAI2.DAT importer ----
  {
    check("isLegacyKoukaiDat accepts real KOUKAI2.DAT", U.isLegacyKoukaiDat(k2));
    check("isLegacyKoukaiDat rejects invalid length", !U.isLegacyKoukaiDat(new Uint8Array(100)));

    const hdrs = U.parseLegacyHeaders(k2);
    check("parseLegacyHeaders returns 10 slots", hdrs.length === 10);

    const bundle = U.importLegacySave(k2, schema, codec);
    check("importLegacySave returns uw2-save-v2 bundle", U.isSaveBundleV2(bundle));

    let occupiedCount = 0;
    for (let i = 0; i < 10; i++) {
      const slot = bundle.slots[i];
      if (!hdrs[i].occupied) {
        check(`KOUKAI2.DAT slot ${i} empty -> null`, slot === null);
        continue;
      }
      occupiedCount++;
      check(`KOUKAI2.DAT slot ${i} has readable summary`, slot !== null && slot.summary.year >= 1500 && slot.summary.portName.length > 0, slot?.summary);
      // Full JSON serialization roundtrip -> byte-identical to original KOUKAI2.DAT slot
      const jsonRoundtrip = JSON.parse(JSON.stringify(slot));
      const rebuilt = U.v2ToStateBytes(jsonRoundtrip.state, schema, codec);
      const orig = k2.subarray(0x97 + i * 0x8074, 0x97 + (i + 1) * 0x8074);
      check(`KOUKAI2.DAT slot ${i} JSON roundtrip byte-identical`, eqBytes(rebuilt, orig));
    }
    check("KOUKAI2.DAT imported at least 1 occupied slot", occupiedCount > 0, occupiedCount);
  }

  // ---- 3. SaveStore & SaveFile JSON persistence / import / export ----
  {
    const bundle = U.createEmptyBundleV2(0);
    const store = new U.SaveStore(bundle, schema, codec, newgame);

    // Import KOUKAI2.DAT into SaveStore
    const impDat = store.importBuffer(k2);
    check("SaveStore.importBuffer detects legacy-dat", impDat.kind === "legacy-dat" && impDat.importedSlots > 0, impDat);

    // Export clean JSON (stripped _compat) and re-import into a fresh store
    const cleanJson = store.exportJson({ pretty: false, stripCompat: true });
    const parsedClean = JSON.parse(cleanJson);
    check("exportJson(stripCompat) removes _compat", parsedClean.slots.every(s => !s || s.state._compat === undefined));

    const store2 = new U.SaveStore(U.createEmptyBundleV2(0), schema, codec, newgame);
    const impJson = store2.importBuffer(new TextEncoder().encode(cleanJson));
    check("SaveStore.importBuffer detects json-bundle", impJson.kind === "json-bundle" && impJson.importedSlots === impDat.importedSlots, impJson);

    // Default SaveStore persistence must NOT emit _compat, while still preserving mutated gaps/tail/unknownFields!
    const runtimeSt = new U.GameState(newgame, schema);
    runtimeSt.set8(U.WorkDS.EXPLORE_MAP + 17, 0xab);
    runtimeSt.set8(U.DS.DAYS_AT_SEA, 42);
    runtimeSt.set8(U.DS.TRADE_LOGS + 3, 0x5c);
    const buildDaysAddr = schema.tables.find(t => t.name === "portEconomy").ds + 5 * 37 + 0x23;
    runtimeSt.set8(buildDaysAddr, 9);
    // Direct UTF-8 player inputs (outside charmap.json & >12 UTF-8 bytes!)
    const heroGivenUtf8 = "艾露希娅维多利亚";
    const shipUtf8 = "无敌圣玛利亚号";
    const portUtf8 = "新世界自由贸易港";
    U.writePersonNamePart(runtimeSt.model.heroPerson(), false, U.encodeUtf8FieldBytes(heroGivenUtf8, 12));
    U.writeShipName(runtimeSt.model.ship(0), U.encodeUtf8FieldBytes(shipUtf8, 14));
    U.writePortName(runtimeSt.model.port(100), U.encodeUtf8FieldBytes(portUtf8, 16));

    const savedRuntimeSlot = store2.saveSlot(3, runtimeSt.exportSaveBytes(), undefined, []);
    check("SaveStore.saveSlot omits _compat by default", savedRuntimeSlot.state._compat === undefined);
    const exportedDefault = JSON.parse(store2.exportJson({ slotIndex: 3 }));
    check("SaveStore.exportJson defaults stripCompat=true", exportedDefault.state._compat === undefined);
    check("JSON saves custom hero name in direct clean UTF-8", exportedDefault.state.tables.persons[0].givenName === heroGivenUtf8, exportedDefault.state.tables.persons[0].givenName);
    check("JSON saves custom ship name in direct clean UTF-8", exportedDefault.state.tables.ships[0].name === shipUtf8, exportedDefault.state.tables.ships[0].name);
    check("JSON saves custom port name in direct clean UTF-8", exportedDefault.state.tables.ports[100].name === portUtf8, exportedDefault.state.tables.ports[100].name);

    const store3 = new U.SaveStore(U.createEmptyBundleV2(0), schema, codec, newgame);
    store3.importBuffer(new TextEncoder().encode(JSON.stringify(exportedDefault)), 0);
    const reloadedBytes = store3.loadSlotBytes(0);
    const reloadedSt = new U.GameState(reloadedBytes, schema);
    check("Non-_compat save preserves WorkDS.EXPLORE_MAP", reloadedSt.u8(U.WorkDS.EXPLORE_MAP + 17) === 0xab);
    check("Non-_compat save preserves DAYS_AT_SEA", reloadedSt.u8(U.DS.DAYS_AT_SEA) === 42);
    check("Non-_compat save preserves TRADE_LOGS tail", reloadedSt.u8(U.DS.TRADE_LOGS + 3) === 0x5c);
    check("Non-_compat save preserves portEconomy.buildDays (+0x23)", reloadedSt.u8(buildDaysAddr) === 9);
    check("Reloaded UTF-8 hero/ship/port decode cleanly via decodeCleanCstr",
      U.decodeCleanCstr(codec, reloadedSt.model.heroPerson().givenNameBytes) === heroGivenUtf8 &&
      U.decodeCleanCstr(codec, reloadedSt.model.ship(0).nameBytes) === shipUtf8 &&
      U.decodeCleanCstr(codec, reloadedSt.model.port(100).nameBytes) === portUtf8);

    // Auto-save roundtrip + export/delete
    store2.saveAuto(newgame);
    const autoBytes = store2.loadAutoBytes();
    check("SaveStore autoSave roundtrip == newgame.bin", autoBytes !== null && eqBytes(autoBytes, newgame));
    const autoJson = JSON.parse(store2.exportJson({ slotIndex: "auto" }));
    check("SaveStore.exportJson(auto) returns single autoSave slot", autoJson.slotIndex === "auto");

    // SaveFile backed by SaveStore
    const sf = new U.SaveFile(new Uint8Array(U.FILE_SIZE || 328991), store2);
    const h15 = new Uint8Array(15);
    h15[0] = 0x31; h15[1] = 0x37; h15[2] = 0x2f; h15[12] = 0; h15[13] = 1;
    sf.writeSlot(9, h15, newgame);
    check("SaveFile(store).slot(9) roundtrip == newgame.bin", eqBytes(sf.slot(9), newgame));
    check("SaveFile(store).header(9)[0] == '1'", sf.header(9)[0] === 0x31);
    sf.writeSlot(8, undefined, newgame);
    check("SaveFile(store).writeSlot without header15 roundtrips cleanly", eqBytes(sf.slot(8), newgame));
    sf.deleteSlot("auto");
    check("SaveFile(store).deleteSlot('auto') clears bundle.autoSave", store2.bundle.autoSave === null && store2.loadAutoBytes() === null);
    sf.restoreAuto(autoJson);
    check("SaveFile(store).restoreAuto recovers deleted autoSave roundtrip", eqBytes(store2.loadAutoBytes(), newgame));
  }

  // Production DAT data as first opened by automatic migration, before a modern re-save.
  {
    const dos = U.importLegacySave(k2, schema, codec);
    const wrap = bundle => new U.SaveFile(new Uint8Array(U.FILE_SIZE), new U.SaveStore(bundle, schema, codec, newgame));
    const fresh = () => wrap(U.createEmptyBundleV2());
    const encode = text => new TextEncoder().encode(text);
    const migrated = wrap(dos);
    const fromDat = i => k2.subarray(U.LEGACY_SLOT_OFF + i * U.LEGACY_SLOT_SIZE, U.LEGACY_SLOT_OFF + (i + 1) * U.LEGACY_SLOT_SIZE);
    const hdrs = U.parseLegacyHeaders(k2);
    const ids = hdrs.filter(h => h.occupied).map(h => h.slotIndex);
    const restored = fresh();
    restored.importBuffer(encode(migrated.exportJson()));
    for (const i of ids) {
      const single = fresh(), json = migrated.exportJson({ slotIndex: i });
      single.importBuffer(encode(json));
      check(`default DAT backup slot ${i + 1}: standalone and bundle both retain every byte`,
        !JSON.parse(json).state._compat && eqBytes(single.slot(i), fromDat(i)) && eqBytes(restored.slot(i), fromDat(i)));
      const origYear = Number(hdrs[i].rawDate.match(/(\d{4})$/)?.[1]);
      check(`main story summary matches native slot ${i + 1} date`, migrated.store.getSlot(i).summary.year === origYear);
    }

    // Real state payloads, deliberately placed at separated modern indices; use distinct source progress for each target.
    const sparse = U.createEmptyBundleV2(3);
    const put = (i, slot) => ({ ...slot, slotIndex: i });
    sparse.slots[0] = put(0, dos.slots[ids[0]]);
    sparse.slots[10] = put(10, dos.slots[ids[1]]);
    sparse.slots[15] = put(15, dos.slots[ids[2]]);
    sparse.autoSave = put("auto", dos.slots[ids[3]]);
    const source = wrap(sparse), doc = encode(source.exportJson()), dest = fresh();
    const other = dos.slots[ids[4]];
    dest.importSlots([{ slot: other, targetIndex: 6 }]);
    const r = dest.importBuffer(doc);
    check("whole backup preserves sparse manual indices and distinct auto without touching unrelated progress",
      r.importedSlots === 4 && eqBytes(dest.slot(0), fromDat(ids[0])) && eqBytes(dest.slot(10), fromDat(ids[1])) &&
      eqBytes(dest.slot(15), fromDat(ids[2])) && eqBytes(dest.store.loadAutoBytes(), fromDat(ids[3])) &&
      eqBytes(dest.slot(6), fromDat(ids[4])) && dest.store.bundle.slots.map((s, i) => s ? i : -1).filter(i => i >= 0).join() === "0,6,10,15" &&
      dest.store.bundle.autoSave.slotIndex === "auto" && dest.headers().length === 150);

    const onlyAuto = U.createEmptyBundleV2();
    onlyAuto.autoSave = sparse.autoSave;
    const autoJson = encode(wrap(onlyAuto).exportJson()), autoDest = fresh();
    check("auto-only backup restores into independent auto, never into manual 1",
      autoDest.importBuffer(autoJson).importedSlots === 1 && autoDest.store.getSlot(0) === null &&
      eqBytes(autoDest.store.loadAutoBytes(), fromDat(ids[3])));
    autoDest.importSlots([{ slot: other, targetIndex: "auto" }]);
    const before = JSON.stringify(autoDest.store.bundle);
    let conflict = false;
    try { autoDest.importBuffer(doc); } catch { conflict = true; }
    check("conflicting auto in bundle is rejected atomically, including all nonconflicting manuals",
      conflict && JSON.stringify(autoDest.store.bundle) === before);

    const vintage = JSON.parse(migrated.exportJson({ slotIndex: ids[0] }));
    const correctYear = vintage.summary.year, savedAt = vintage.summary.savedAt;
    vintage.summary.year--;
    vintage.summary.dateStr = vintage.summary.dateStr.replace(String(correctYear), String(correctYear - 1));
    const stored = U.createEmptyBundleV2();
    stored.slots[0] = vintage;
    const reopened = wrap(stored), external = fresh();
    external.importBuffer(encode(JSON.stringify(vintage)));
    check("already-written main story summary corrected on open and JSON import, save time and state unchanged",
      [reopened, external].every(f => f.store.getSlot(0).summary.year === correctYear &&
        f.store.getSlot(0).summary.dateStr.startsWith(correctYear + "-") && f.store.getSlot(0).summary.savedAt === savedAt &&
        eqBytes(f.slot(0), fromDat(ids[0]))));
  }

  // ---- 4. Gaiden KOUKAIGD.DAT read-only import (312,411 bytes = 0x97 + 10 × 0x79FA) ----
  {
    const personNames = JSON.parse(fs.readFileSync(path.join(A, "gaiden/data/person_names.json"), "utf8"));
    const worldMiranda = JSON.parse(fs.readFileSync(path.join(A, "gaiden/data/world_miranda.json"), "utf8"));
    const worldSalvador = JSON.parse(fs.readFileSync(path.join(A, "gaiden/data/world_salvador.json"), "utf8"));
    const baseStateMiranda = U.encodeState(worldMiranda, schema, codec);
    const baseStateSalvador = U.encodeState(worldSalvador, schema, codec);

    const gdDat = new Uint8Array(U.GAIDEN_LEGACY_FILE_SIZE);
    check("GAIDEN_LEGACY_FILE_SIZE == 312411", gdDat.length === 312411, gdDat.length);
    check("isLegacyGaidenDat accepts 312411B buffer", U.isLegacyGaidenDat(gdDat));
    check("isLegacyGaidenDat rejects KOUKAI2.DAT", !U.isLegacyGaidenDat(k2));

    // Populate synthetic Miranda slot 0 (13/Jun/1530, port 49, money 1725239, chap 12/6, rank 8)
    const hdrStr = "13/Jun/1530";
    for (let k = 0; k < hdrStr.length; k++) gdDat[1 + k] = hdrStr.charCodeAt(k);
    gdDat[1 + 12] = 49;
    const s0 = 0x97;
    gdDat[s0 + 0x0000] = 0x7f; // options
    gdDat[s0 + 0x0001] = 5;    // seaSpeed
    gdDat[s0 + 0x0004] = 29;   // year -> 1501 + 29 = 1530
    gdDat[s0 + 0x0005] = 5;    // month -> June
    gdDat[s0 + 0x0006] = 12;   // day -> 13
    gdDat[s0 + 0x0007] = 30;   // time
    gdDat[s0 + 0x0008] = 49;   // port (Veracruz)
    gdDat[s0 + 0x0009] = 0x82; // lastPort
    gdDat[s0 + 0x0038] = 12;   // heroChap
    gdDat[s0 + 0x0039] = 6;    // heroSec
    gdDat[s0 + 0x04de] = 0;    // heroId = Miranda
    // GBK "米兰达" (C3 D7 C0 BC B4 EF) & "贝尔蒂" (B1 B4 B6 FB B5 D9)
    gdDat.set([0xc3, 0xd7, 0xc0, 0xbc, 0xb4, 0xef], s0 + 0x188e);
    gdDat.set([0xb1, 0xb4, 0xb6, 0xfb, 0xb5, 0xd9], s0 + 0x188e + 13);
    // money = 1725239 (0x001a5337)
    gdDat.set([0x37, 0x53, 0x1a, 0x00], s0 + 0x188e + 26);
    // heroData[0]: advFame = 38819 (0x97a3), rank = 8
    gdDat[s0 + 0x18b0 + 4] = 0xa3; gdDat[s0 + 0x18b0 + 5] = 0x97;
    gdDat[s0 + 0x18b0 + 13] = 8;
    // partyCrew[0] = 69 (Tony), pay = 20 gold -> 2 units
    gdDat[s0 + 0x3d2a + 3] = 69;
    gdDat[s0 + 0x3d2a + 33] = 20;
    // fleet[31] (England): KOUKAIGD layout +0x22=homePort(29), +0x23..24=cargoAmt(120), +0x25..26=funds(55)
    const fl31Off = s0 + 0x18cc + 31 * 133;
    gdDat[fl31Off + 0x22] = 29;
    gdDat[fl31Off + 0x23] = 120; gdDat[fl31Off + 0x24] = 0;
    gdDat[fl31Off + 0x25] = 55;  gdDat[fl31Off + 0x26] = 0;

    const gdStore = new U.SaveStore(U.createEmptyBundleV2(0), schema, codec, baseStateMiranda);
    gdStore.setGaidenImportContext({ personNames, worldMiranda, worldSalvador, baseStateMiranda, baseStateSalvador });
    const impGd = gdStore.importBuffer(gdDat);
    check("SaveStore.importBuffer detects legacy-gaiden-dat", impGd.kind === "legacy-gaiden-dat" && impGd.importedSlots === 1, impGd);
    check("Imported Gaiden slot marks campaign=gaiden", gdStore.loadSlotCampaign(0) === "gaiden");
    const gdSlot = gdStore.getSlot(0);
    check("Imported Gaiden summary year/date/port/money exact",
      gdSlot.summary.dateStr === "1530-06-13" &&
      gdSlot.summary.portId === 49 &&
      gdSlot.summary.money === 1725239 &&
      (gdSlot.summary.heroName === "米兰达 贝尔蒂" || gdSlot.summary.heroName === "米蘭達 貝爾蒂"),
      gdSlot.summary);
    const gdExt = gdStore.loadSlotExtBytes(0);
    check("Imported Gaiden slot produces 1256B extBytes", gdExt !== null && gdExt.length === 1256, gdExt?.length);
    const gdBytes = gdStore.loadSlotBytes(0);
    const gdSt = new U.GameState(baseStateMiranda);
    gdSt.setCampaign("gaiden");
    gdSt.loadSaveBytes(gdBytes);
    gdSt.loadExtBytes(gdExt);
    check("Loaded Gaiden state preserves heroChap/rank/money/partyCrew",
      gdSt.model.globals.heroChap === 12 &&
      gdSt.model.globals.heroSec === 6 &&
      gdSt.model.globals.money === 1725239 &&
      gdSt.model.heroInfo().rank === 8 &&
      gdSt.model.partyCrew(0) === 69 &&
      gdSt.model.fleet(31).homePort === 29 &&
      gdSt.model.fleet(31).cargoAmt === 120 &&
      gdSt.model.fleet(31).funds === 55);
  }

  console.log(`[save_tests] passed=${passed} failed=${failed}`);
  if (failed > 0) process.exit(1);
})();
