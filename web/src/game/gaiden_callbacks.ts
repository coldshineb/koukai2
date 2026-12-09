// game/gaiden_callbacks.ts — 外传 (Gaiden) 0xD9 回调表实现
// 对照 KOUKAIGD.EXE 0x47F100 派发表 (Group 0..4):
//   Group 0: 0..1 空操作; 2 抽取物价区商品; 3 查物价区售价; 4..10 交易所/公爵委任文本
//   Group 2: 0 萨尔瓦多海盗进贡与爵位结算 (30/80/200 金块); 1 米兰达送萨尔瓦多回阿尔及尔; 2 洋上要塞最终海战
//   Group 3: 重绘港内建筑背景与标题
//   Group 4: 强制触发离港/码头剧情检查 (building = 0x13)
import { GameConst } from "../model/flags.ts";
import { GAIDEN_FORTRESS_BATTLE_UNAVAILABLE } from "./gaiden_fortress.ts";
import type { StoryRunner } from "./story_runner.ts";

/** 萨尔瓦多海盗进贡门槛 (单位: 1 万金币 = 1 金块; 对照 0x47F068: 30, 80, 200) */
export const GAIDEN_PIRATE_THRESHOLDS = [30, 80, 200, 0] as const;

function getGoodsNameUtf8(runner: StoryRunner, goodsId: number): string {
  const gn = runner.c.gaidenAssets?.goodsNames;
  return gn?.items?.[goodsId] ?? gn?.itemsTrad?.[goodsId] ?? `商品#${goodsId}`;
}

/** 0x440710: 萨尔瓦多海盗进贡与海盗等级结算 (d9(2, 0)) */
export function settleGaidenPirateTribute(runner: StoryRunner): {
  paid: number;
  total: number;
  rank: number;
  remaining: number;
} {
  const m = runner.m;
  const hero = m.globals.hero;
  const hd = m.heroData(hero);
  const ext = m.gaidenExt;
  const units10k = Math.trunc(m.globals.money / 10000);
  const prevTotal = Math.max(runner.getVar(40), ext?.tributeTotal ?? 0);

  if (units10k < 2) {
    runner.setVar(40, prevTotal);
    runner.setVar(41, 0);
    const curRank = hd.rank;
    const target = GAIDEN_PIRATE_THRESHOLDS[curRank] ?? 0;
    const rem = curRank < 3 ? Math.max(0, target - prevTotal) : 0;
    runner.setVar(42, rem);
    return { paid: 0, total: prevTotal, rank: curRank, remaining: rem };
  }

  const paid = Math.trunc(units10k / 2);
  const nextTotal = prevTotal + paid;
  runner.setVar(41, paid);
  runner.setVar(40, nextTotal);

  let nextRank = 0;
  if (nextTotal >= 200) nextRank = 3;
  else if (nextTotal >= 80) nextRank = 2;
  else if (nextTotal >= 30) nextRank = 1;

  hd.rank = nextRank;
  if (ext) {
    ext.tributeTotal = nextTotal;
    ext.pirateRank = nextRank;
  }
  const target = GAIDEN_PIRATE_THRESHOLDS[nextRank] ?? 0;
  const rem = nextRank < 3 ? Math.max(0, target - nextTotal) : 0;
  runner.setVar(42, rem);
  return { paid, total: nextTotal, rank: nextRank, remaining: rem };
}

/** 0x440180: SNR0 商业委任文本输出 (d9(0, 4..10)) */
async function showGuildJobPrompt(runner: StoryRunner, id: number): Promise<void> {
  const goodsId = runner.getVar(18) & 0xff;
  const qty = runner.getVar(19);
  const months = runner.getVar(20);
  const portPtr = runner.getVar(33) & 0xffff;
  const goodsName = getGoodsNameUtf8(runner, goodsId);
  const portName = runner.decodeCstrUtf8(portPtr);

  if (id <= 8) {
    runner.winOpen(0);
    runner.showUtf8Text("§交易所老板§\n");
  } else {
    runner.winOpen(1);
    const face = runner.getVar(50) & 0xff;
    if (runner.cur >= 0) runner.host.drawFace(face, runner.W(runner.cur));
  }

  let msg = "";
  switch (id) {
    case 4: msg = `在${months}个月以内，将${qty}箱${goodsName}运到${portName}港。`; break;
    case 5: msg = `还没有把${goodsName}送到${portName}港吗？`; break;
    case 6: msg = `还没有运${goodsName}吗？`; break;
    case 7: msg = `在${months}个月之内，购入${qty}箱${goodsName}。`; break;
    case 8: msg = `还没有买来${qty}箱${goodsName}吗？`; break;
    case 9: msg = `这回试试你作为商人的本事。去买${qty}箱${goodsName}。`; break;
    case 10: msg = `还没有买来${qty}箱${goodsName}吗？难道你不想干了？`; break;
  }
  if (msg) runner.showUtf8Text(msg);
  await runner.host.waitKey();
}

/** 执行外传 0xD9(group, id) 回调 */
export async function runGaidenCallback(runner: StoryRunner, group: number, id: number): Promise<void> {
  switch (group) {
    case 0: {
      // 0x4406c0: SNR0 通用委托辅助
      if (id === 0 || id === 1) return;
      if (id === 2) {
        // 0x440110: var[9] = rand(6); var[18] = regionPrice[var[12]].buyGoods[var[9]]
        const regionIdx = Math.max(0, Math.min(12, runner.getVar(12) & 0xff));
        const rIdx = runner.nextRand(6);
        runner.setVar(9, rIdx);
        const goodsId = runner.m.regionPrice(regionIdx).getBuyGoods(rIdx);
        runner.setVar(18, goodsId);
        return;
      }
      if (id === 3) {
        // 0x440140: var[13] = regionPrice[var[11]].sellBase[var[18]]
        const regionIdx = Math.max(0, Math.min(12, runner.getVar(11) & 0xff));
        const goodsId = Math.max(0, Math.min(45, runner.getVar(18) & 0xff));
        const price = runner.m.regionPrice(regionIdx).getSellBase(goodsId);
        runner.setVar(13, price);
        return;
      }
      if (id >= 4 && id <= 10) {
        await showGuildJobPrompt(runner, id);
      }
      return;
    }

    case 1:
      // 0x4406f0: 原版全部指向 0x4406e0 (空操作)
      return;

    case 2: {
      // 0x4409a0: 萨尔瓦多专属剧情回调
      if (id === 0) {
        settleGaidenPirateTribute(runner);
        return;
      }
      if (id === 1) {
        // 0x4407c0: SNR2 15/0, 在搭船对白（MES 2946）和抵达对白（2947）之间演出。
        // 只演出航行；港口/舰队等剧情状态仍由剧本处理。
        await runner.c.ui?.workbenches?.runGaidenAlgiersVoyage?.();
        return;
      }
      if (id === 2) {
        // 0x407bf0: 洋上要塞最终海战 (对阵 person #60; 战果写入 v49: 0=胜, 1=负, 2=撤退)
        await runner.closeAll();
        let outcome = GAIDEN_FORTRESS_BATTLE_UNAVAILABLE;
        if (typeof runner.c.launchSeaFortressBattle === "function") {
          const result = await runner.c.launchSeaFortressBattle(runner);
          if (result === 0 || result === 1 || result === 2) outcome = result;
        }
        runner.setVar(49, outcome);
        if (outcome === GAIDEN_FORTRESS_BATTLE_UNAVAILABLE) {
          runner.winOpen(0);
          runner.showUtf8Text("洋上要塞海战暂时无法开始。请稍后再试。");
          await runner.host.waitKey();
        }
        return;
      }
      return;
    }

    case 3: {
      // 0x442f30: 若在海域 (port === 0xFF) 则先恢复 lastPort (或港口 49)，关窗、清除黑屏并重绘港口建筑背景
      const m = runner.m;
      const g = m.globals;
      if (g.port === GameConst.EMPTY_SLOT) {
        g.port = g.lastPort < 0x82 ? g.lastPort : 49;
      }
      const bld = id & 0x7f;
      await runner.closeAll();
      runner.blackout = false;
      if (runner.host.refreshBuilding) {
        await runner.host.refreshBuilding(bld);
      } else {
        runner.panels();
      }
      return;
    }

    case 4: {
      // 0x443090: 设置离港强制剧情触发标志 (0x4BADD8 = 1 -> 离建筑后立刻检查 building=0x13 剧本)
      runner.c.gaidenForceHarborCheck = true;
      return;
    }
  }
}
