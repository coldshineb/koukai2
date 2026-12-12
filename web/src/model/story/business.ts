// 剧本变量与标志的业务语义适配器。
// 普通游戏代码通过具名业务接口访问剧情状态。
import type { WorldModel } from "../schema_views.ts";
import { readStoryValue,writeStoryValue,readStoryFlag,writeStoryFlag } from "./progress.ts";
import { WorkFlag } from "../flags.ts";


function readProgress(m:WorldModel,scope:"common"|"hero",name:string):number{
  const value=readStoryValue(m.runtime.story[scope],name);
  if(typeof value!=="number")throw Error("Expected numeric progress field "+name);
  return value;
}
function writeProgress(m:WorldModel,scope:"common"|"hero",name:string,value:number):void{
  writeStoryValue(m.runtime.story[scope],name,value);
}
const workFlags=["chapter.cargoDelivered","chapter.completedOnTime","chapter.completedLate","chapter.battleTargetMatches"];
const offerKinds=["offerKindA","offerKindB","offerKindC"];
const offerSeeds=["offerSeedA","offerSeedB","offerSeedC"];

/** 共用剧本（工作 / 国王召见 / 探索进度）状态 */
export function getWorkState(m: WorldModel) {
  const progress = m.runtime.story.common;
  return {
    get flags(): number { return workFlags.reduce((v, name, i) => v | (readStoryFlag(progress,name) ? 1 << i : 0), 0); },
    set flags(v: number) { for (let i = 0; i < workFlags.length; i++) writeStoryFlag(progress,workFlags[i],Boolean(v & (1 << i))); },
    get curKind(): number { return readProgress(m, "common", "contractKind"); },
    get curParam(): number { return readProgress(m, "common", "selectedOfferSeed"); },
    set curParam(v: number) { writeProgress(m, "common", "selectedOfferSeed", v); },
    get targetPort(): number { return readProgress(m, "common", "contractOriginPort"); },
    set targetPort(v: number) { writeProgress(m, "common", "contractOriginPort", v); },
    get targetPerson(): number { return readProgress(m, "common", "contractDestination"); },
    set targetPerson(v: number) { writeProgress(m, "common", "contractDestination", v); },
    get targetItem(): number { return readProgress(m, "common", "contractSubject"); },
    get targetItemWord(): number { return readProgress(m, "common", "contractSubject"); },
    set targetItemWord(v: number) { writeProgress(m, "common", "contractSubject", v); },
    get rewardScale(): number { return readProgress(m, "common", "contractQuantity"); },
    get randRange(): number { return readProgress(m, "common", "contractDifficulty"); },
    get royalChap(): number { return readProgress(m, "common", "royalRequestKind"); },
    get commonEvent(): number { return readProgress(m, "common", "eventHandled"); },
    get heroEvent(): number { return readProgress(m, "hero", "eventHandled"); },
    get commonBattleTarget(): number { return readProgress(m, "common", "battleOpponent"); },
    set commonBattleTarget(v: number) { writeProgress(m, "common", "battleOpponent", v); },
    get heroBattleTarget(): number { return readProgress(m, "hero", "battleOpponent"); },
    set heroBattleTarget(v: number) { writeProgress(m, "hero", "battleOpponent", v); },
    get exploreTotal(): number { return m.runtime.exploration.total; },
    get exploreUnrep(): number { return m.runtime.exploration.unreported; },
    set exploreUnrep(v: number) { m.runtime.exploration.unreported = v; },
    kindAt: (i: number) => readProgress(m,"common",offerKinds[i]),
    paramAt: (i: number) => readProgress(m,"common",offerSeeds[i]),
  };
}


export function setWorkCurParam(m: WorldModel, v: number): void {
  writeProgress(m, "common", "selectedOfferSeed", v);
}


export function getCommonProgress(m:WorldModel,name:string):number{return readProgress(m,"common",name);}
export function getHeroProgress(m:WorldModel,name:string):number{return readProgress(m,"hero",name);}
export function getHeroFlag(m:WorldModel,name:string):boolean{return readStoryFlag(m.runtime.story.hero,name);}
export function getCommonFlag(m:WorldModel,name:string):boolean{return readStoryFlag(m.runtime.story.common,name);}

/** 旧档若从外港提前离开侦察阶段，读档后可在塞维尔补做夺舰剧情。 */
export function restoreOttoReconnaissance(m: WorldModel): void {
  const g = m.globals;
  if (m.isGaiden || g.hero !== 2) return;
  if (g.heroChap !== 1 && !(g.heroChap === 0 && g.heroSec === 3)) return;
  const progress = m.runtime.story.hero;
  const branch = "otto.openingMissionBranch";
  if (readStoryValue(progress, branch) !== 1) return;
  g.heroChap = 0;
  g.heroSec = 2;
  writeStoryValue(progress, branch, 0);
}

// story0 chapters 4/0 and 12/2: the division of a person's fleet code by
// ten selects their nation. The selected nation is the active contract target.
export function assessCommissionBattleTarget(m: WorldModel): void {
  const work = getWorkState(m);
  const enemy = m.person(work.commonBattleTarget);
  const enemyNation = Math.trunc(enemy.fleet / 10);
  const targetNation = readProgress(m, "common", "contractSubject");
  work.flags = (work.flags & ~WorkFlag.BATTLE_TARGET) | (enemyNation === targetNation ? WorkFlag.BATTLE_TARGET : 0);
}
