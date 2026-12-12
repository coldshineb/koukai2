// Tests the actual current save format, not a byte-layout compatibility shim.
(async function () {
  const assert = require("node:assert/strict");
  const path = require("node:path");
  if (!globalThis.UI && typeof session === "undefined") require(path.resolve(__dirname,"../work/ui_bundle.js"));
  const U = (typeof session !== "undefined" ? session : globalThis).UI;
  const seed = require("./world_seed.cjs");
  const json = x => JSON.parse(JSON.stringify(x));
  const encode = x => new TextEncoder().encode(JSON.stringify(x));
  // 游戏的导入只走 importBufferDurably；每次导入给一个空的本地存储，只写入当前这个存档库
  const withStorage = async action => {
    const mem = new Map();
    globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) };
    try { return await action(); } finally { delete globalThis.localStorage; }
  };
  const importFile = (store, data) => withStorage(() => store.importBufferDurably(data));
  let count=0;
  const check=(name,fn)=>{fn();count++;console.log("OK   "+name);};
  for (const file of ["data/world.json","gaiden/data/world_miranda.json","gaiden/data/world_salvador.json"]) {
    const st=U.GameState.fromCurrentState(seed(file)), m=st.model, rt=st.session.runtime;
    m.person(2).givenName="远航者的完整中文姓名";
    m.ship(0).name="永不截断的远洋探险旗舰";
    m.port(100).name="新世界自由贸易港";
    m.globals.money=987654;
    m.party.waterRation=77;m.setPartyCrew(0,17);m.setInventory(19,12);
    rt.exploration.cells[5][8]=true;rt.exploration.total=91;rt.exploration.unreported=7;
    rt.portNpcs[0].x=17;rt.journal[0].dateWord=123;rt.journal[0].arg4=456;
    rt.pendingStoryCrew[0]=73;m.fleet(3).data.routeErr=1234;m.fleet(3).data.officers[0]=72;
    const ref={kind:"story-reference",table:"ports",index:13,field:"name"};
    rt.story.common.values.contractPortName=ref;rt.story.hero.flags[file.includes('miranda')?'chapter.miranda.tonyShipyardAdvice':file.includes('salvador')?'chapter.salvador.victoryShipReceived':'chapter.john.tavernFundingReceived']=true;
    rt.story.hero.values.eventHandled=st.campaign==='gaiden'?400000:40000;
    const expected=st.captureNamedState(), store=new U.SaveStore(U.createEmptyBundle());
    for(const index of [0,"auto"]){
      const slot=await withStorage(() => store.saveNamed(index,expected));
      check(file+" "+index+" current format",()=>{assert.equal(slot.format,"uw2-save-v4");assert.equal(slot.version,4);assert.equal(slot.state.modelVersion,5);assert.ok(!("statePatch" in slot.state)&&!("scriptWorkspace" in slot.state)&&!("gaidenExtHex" in slot.state));});
      check(file+" "+index+" exact object roundtrip",()=>assert.deepEqual(store.loadNamed(index),expected));
      const imported=new U.SaveStore(U.createEmptyBundle());
      await importFile(imported, encode(json(slot)));
      check(file+" "+index+" standalone export/import",()=>assert.deepEqual(imported.loadNamed(index),expected));
      const ctx={state:U.GameState.fromCurrentState(seed(file)),sys:{},campaign:expected.campaign,saveStore:imported};
      assert.equal(await new U.Title(ctx).loadSlot(index),true);
      check(file+" "+index+" actual title load",()=>{assert.equal(ctx.state.model.globals.money,987654);assert.equal(ctx.state.model.person(2).givenName,m.person(2).givenName);assert.deepEqual(ctx.state.session.runtime.story.common.values.contractPortName,ref);assert.equal(ctx.state.session.runtime.story.hero.values.eventHandled,expected.runtime.story.hero.values.eventHandled);assert.equal(ctx.state.session.runtime.journal[0].arg4,456);});
    }
    const other=new U.SaveStore(U.createEmptyBundle());
    await importFile(other, encode(json(store.bundle)));
    check(file+" complete backup roundtrip",()=>{assert.deepEqual(other.loadNamed(0),expected);assert.deepEqual(other.loadNamed("auto"),expected);});
    const auto=other.bundle.autoSave;await withStorage(() => other.deleteAuto());
    check(file+" delete auto",()=>assert.equal(other.loadNamed("auto"),null));
    await withStorage(() => other.restoreAuto(auto));
    check(file+" undo auto deletion",()=>assert.deepEqual(other.loadNamed("auto"),expected));
  }
  const st=U.GameState.fromCurrentState(seed("data/world.json")), store=new U.SaveStore(U.createEmptyBundle());
  const slot=await withStorage(() => store.saveNamed(0,st.captureNamedState())), before=JSON.stringify(store.bundle);
  const invalids=[
    {format:"uw2-save-v2",version:2,slots:[]},
    {...slot,format:"uw2-save-v2",version:2},
    {...slot,state:{...slot.state,modelVersion:4}},
    {...slot,state:{...slot.state,scriptWorkspace:[]}},
    {...slot,state:{...slot.state,statePatch:"1:ff"}},
    {...slot,state:{...slot.state,gaidenExtHex:"ff"}},
    {...slot,state:{...slot.state,runtime:undefined}},
    {...slot,state:{...slot.state,party:undefined}},
    {...slot,state:{...slot.state,tables:{...slot.state.tables,obsolete:[]}}},
    {...slot,state:{...slot.state,campaign:"unknown"}},
    {...slot,state:{...slot.state,runtime:{...slot.state.runtime,story:{...slot.state.runtime.story,hero:{...slot.state.runtime.story.hero,values:[1]}}}}}
  ];
  for(const [i,old] of invalids.entries()){
    await assert.rejects(importFile(store, encode(old)));count++;console.log("OK   reject historical/malformed import "+i);
    check("rejected import leaves existing saves intact "+i,()=>assert.equal(JSON.stringify(store.bundle),before));
  }
  check("reject historical world directly",()=>assert.throws(()=>U.GameState.fromCurrentState({...st.captureNamedState(),format:"uw2-world-4"})));
  const invalid={...slot,state:{...slot.state,modelVersion:3}};
  store.bundle.slots[1]=invalid;
  const notices=[],ctx={state:st,sys:{},campaign:"uw2",saveStore:store,shell:{showToast:s=>notices.push(s)}};
  assert.equal(await new U.Title(ctx).loadSlot(1),false);
  check("historical title load does not modify live state or erase slot",()=>{assert.equal(store.bundle.slots[1],invalid);assert.ok(notices.length);});
  console.log("[save_tests] passed="+count+" failed=0");
})().catch(error=>{console.error(error);process.exitCode=1;});
