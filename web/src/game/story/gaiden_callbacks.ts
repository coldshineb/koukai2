// Native Gaiden business actions. Inputs and outputs are explicit in each
// compiled story action; the source dispatch table exists only in the compiler.
import { GameConst } from "../../model/flags.ts";
import { GAIDEN_FORTRESS_BATTLE_UNAVAILABLE } from "../../domain/gaiden_fortress.ts";
import type { StoryRunner } from "./runner.ts";
import type { StoryStep } from "./schema.ts";
import type { WorldModel } from "../../model/schema_views.ts";

export const GAIDEN_PIRATE_THRESHOLDS = [30,80,200,0] as const;
export function settleGaidenPirateTribute(m:WorldModel,previousTotal:number):{paid:number;total:number;rank:number;remaining:number}{
  const hd=m.heroData(m.globals.hero),ext=m.gaidenExt;
  const units10k=Math.trunc(m.globals.money/10000),prevTotal=Math.max(previousTotal,ext?.tributeTotal??0);
  if(units10k<2){
    const rank=hd.rank,target=GAIDEN_PIRATE_THRESHOLDS[rank]??0;
    return {paid:0,total:prevTotal,rank,remaining:rank<3?Math.max(0,target-prevTotal):0};
  }
  const paid=Math.trunc(units10k/2),total=prevTotal+paid;
  const rank=total>=200?3:total>=80?2:total>=30?1:0;
  hd.rank=rank;
  if(ext){ext.tributeTotal=total;ext.pirateRank=rank;}
  return {paid,total,rank,remaining:rank<3?Math.max(0,(GAIDEN_PIRATE_THRESHOLDS[rank]??0)-total):0};
}

type GaidenAction=Extract<StoryStep,{op:"choose_regional_trade_good"|"read_regional_sell_price"|"guild_job_prompt"|"settle_pirate_tribute"|"voyage_to_algiers"|"sea_fortress_battle"|"refresh_port_building"|"check_harbor_on_exit"}>;
async function showGuildJobPrompt(runner:StoryRunner,step:Extract<GaidenAction,{op:"guild_job_prompt"}>):Promise<void>{
  const goodsId=runner.numberExpression(step.goods)&255,qty=runner.numberExpression(step.quantity),months=runner.numberExpression(step.months);
  const goods=runner.c.gaidenAssets?.scriptNames?.goods?.[goodsId]??"商品#"+goodsId;
  const destination=step.destination===undefined?"":runner.nameExpression(step.destination);
  if(step.portrait===undefined){runner.winOpen(0);runner.showText("§交易所老板§\n");}
  else{runner.winOpen(1);if(runner.cur>=0)runner.host.drawFace(runner.numberExpression(step.portrait)&255,runner.cur);}
  let msg="";
  switch(step.prompt){
    case "transportOffer":msg="在"+months+"个月以内，将"+qty+"箱"+goods+"运到"+destination+"港。";break;
    case "transportReminder":msg="还没有把"+goods+"送到"+destination+"港吗？";break;
    case "deliveryReminder":msg="还没有运"+goods+"吗？";break;
    case "purchaseOffer":msg="在"+months+"个月之内，购入"+qty+"箱"+goods+"。";break;
    case "purchaseReminder":msg="还没有买来"+qty+"箱"+goods+"吗？";break;
    case "royalPurchaseOffer":msg="这回试试你作为商人的本事。去买"+qty+"箱"+goods+"。";break;
    case "royalPurchaseReminder":msg="还没有买来"+qty+"箱"+goods+"吗？难道你不想干了？";break;
  }
  runner.showText(msg);await runner.host.waitKey();
}
export async function runGaidenAction(runner:StoryRunner,step:GaidenAction):Promise<void>{
  switch(step.op){
    case "choose_regional_trade_good":{
      const region=Math.max(0,Math.min(12,runner.numberExpression(step.region)&255)),index=runner.nextRand(6);
      runner.writeValue(step.selectionResult,index);
      runner.writeValue(step.goodsResult,runner.m.regionPrice(region).getBuyGoods(index));return;
    }
    case "read_regional_sell_price":{
      const region=Math.max(0,Math.min(12,runner.numberExpression(step.region)&255));
      const goods=Math.max(0,Math.min(45,runner.numberExpression(step.goods)&255));
      runner.writeValue(step.result,runner.m.regionPrice(region).getSellBase(goods));return;
    }
    case "guild_job_prompt":await showGuildJobPrompt(runner,step);return;
    case "settle_pirate_tribute":{
      const result=settleGaidenPirateTribute(runner.m,runner.readNumber(step.total));
      runner.writeValue(step.total,result.total);runner.writeValue(step.payment,result.paid);runner.writeValue(step.remaining,result.remaining);return;
    }
    case "voyage_to_algiers":await runner.c.ui?.workbenches?.runGaidenAlgiersVoyage?.();return;
    case "sea_fortress_battle":{
      await runner.closeAll();
      let outcome=GAIDEN_FORTRESS_BATTLE_UNAVAILABLE;
      if(typeof runner.c.launchSeaFortressBattle==="function"){
        const result=await runner.c.launchSeaFortressBattle(runner);
        if(result===0||result===1||result===2)outcome=result;
      }
      runner.writeValue(step.result,outcome);
      if(outcome===GAIDEN_FORTRESS_BATTLE_UNAVAILABLE){
        runner.winOpen(0);runner.showText("洋上要塞海战暂时无法开始。请稍后再试。");await runner.host.waitKey();
      }
      return;
    }
    case "refresh_port_building":{
      const g=runner.m.globals;
      if(g.port===GameConst.EMPTY_SLOT)g.port=g.lastPort<0x82?g.lastPort:49;
      await runner.closeAll();runner.blackout=false;
      if(runner.host.refreshBuilding)await runner.host.refreshBuilding(step.building);else runner.panels();
      return;
    }
    case "check_harbor_on_exit":runner.c.gaidenForceHarborCheck=true;return;
  }
}
