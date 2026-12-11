import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { readAssetJson, storySteps } from "./assets.mjs";
const {text}=buildSync({stdin:{contents:`
export { GameState } from "./web/src/model/state.ts";
export { assessCommissionBattleTarget } from "./web/src/model/story/business.ts";
export { StoryStateAccess } from "./web/src/game/story/adapter.ts";
export { storyReference } from "./web/src/model/story/fields.ts";
`,resolveDir:process.cwd(),loader:"ts"},bundle:true,platform:"node",format:"esm",write:false}).outputFiles[0];
const M=await import("data:text/javascript;base64,"+Buffer.from(text).toString("base64"));
for(const [campaign,folder] of [["uw2","scenario"],["gaiden","gaiden/scenario"]]){
  const st=new M.GameState();
  st.setCampaign(campaign);
  st.records.persons[42].fleet=37;
  const common=st.session.runtime.story.common;
  common.values.battleOpponent=42;common.values.contractSubject=3;
  common.flags['chapter.completedLate']=true;common.flags['chapter.completedOnTime']=true;
  M.assessCommissionBattleTarget(st.model);
  assert.equal(!!common.flags['chapter.battleTargetMatches'],true);
  common.values.contractSubject=4;
  M.assessCommissionBattleTarget(st.model);
  assert.equal(!!common.flags['chapter.battleTargetMatches'],false);
  assert.equal(common.flags['chapter.completedLate'],true);assert.equal(common.flags['chapter.completedOnTime'],true);
  assert.deepEqual(Object.keys(common.values).sort(),["battleOpponent","contractSubject"]);
  const mem=new M.StoryStateAccess({state:st},msg=>{throw Error(msg)});
  const rank=M.storyReference("heroData",0,"rank");
  const fame=M.storyReference("heroData",0,"tradeFame");
  mem.writeProperty(rank,260);mem.writeProperty(fame,66000);
  assert.equal(mem.readProperty(rank),4);assert.equal(mem.readProperty(fame),464);
  const script=readAssetJson("web/assets/"+folder+"/story0.json");
  assert.ok([...storySteps(script)].some(n=>n.op==="assess_commission_battle_target"));
  console.log("OK "+campaign+" direct commission predicate and wrapped numeric story fields");
}
