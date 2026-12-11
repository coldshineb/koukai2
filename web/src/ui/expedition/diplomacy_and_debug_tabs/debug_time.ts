// ui/expedition/diplomacy_and_debug_tabs/debug_time.ts — 调试页：世界与时间 / 探索
import { OptionFlag, DailyFlag } from "../../../model/flags.ts";
import { clearExploreMap, getSeaEnv, isWorldCellExplored, revealEntireWorldMap } from "../../../model/world_helpers.ts";
import { DIR_LABELS, PIRATE_RANK_NAMES, WEATHER_NAMES, formatGameClock, makeChipRow, makeNumEditor, syncGameVisuals } from "../shared.ts";
import { type DebugSubTab, tabState, makeSectionCard, makeSelectField, makeBadge, makeCheckbox, makeBtn, makeSummaryBox } from "./widgets.ts";
import { renderNpcFleetsSub, renderReadonlyDebugSub } from "./debug_fleets.ts";

// ==================== 2. 天时与探索 / NPC 舰队 / 高危调试 ====================

export function renderWorldDebugTab(root: HTMLElement, ctx: any, refresh: () => void): void {
  const m = ctx.state.model;

  const subChips = makeChipRow<DebugSubTab>(
    [
      ["time_explore", "天时与探索"],
      ["npc_fleets", "他国舰队"],
      ["readonly_debug", "日志·剧本·模板(只读/调试)"],
    ],
    tabState.debugSub,
    val => {
      tabState.debugSub = val;
      refresh();
    },
  );
  root.appendChild(subChips);

  if (tabState.debugSub === "time_explore") {
    renderTimeExploreSub(root, ctx, m, refresh);
  } else if (tabState.debugSub === "npc_fleets") {
    renderNpcFleetsSub(root, ctx, m, refresh);
  } else {
    renderReadonlyDebugSub(root, ctx, m, refresh);
  }
}

function renderTimeExploreSub(root: HTMLElement, ctx: any, m: any, refresh: () => void): void {
  const g = m.globals;

  const syncRtDateTime = () => {
    if (ctx.rt) {
      ctx.rt.year = g.year;
      ctx.rt.month = g.month;
      ctx.rt.day = g.day;
      ctx.rt.time = g.time;
    }
  };

  // 日期与时刻
  const { card: dateCard, body: dateBody } = makeSectionCard(
    `日期与时刻 (当前 ${1501 + g.year}年 ${g.month + 1}月 ${g.day + 1}日 · ${formatGameClock(g.time)})`,
  );
  const dateFields = document.createElement("div");
  dateFields.className = "uw2-exp-fields";
  dateFields.append(
    makeNumEditor(`年份 (1501+${g.year})`, g.year, 0, 255, v => {
      g.year = v;
      syncRtDateTime();
      syncGameVisuals(ctx, `已设为 ${1501 + v} 年`);
      refresh();
    }),
    makeNumEditor("月份 (1..12)", g.month + 1, 1, 12, v => {
      g.month = v - 1;
      syncRtDateTime();
      syncGameVisuals(ctx, `已设为 ${v} 月`);
      refresh();
    }),
    makeNumEditor("日期 (1..31)", g.day + 1, 1, 31, v => {
      g.day = v - 1;
      syncRtDateTime();
      syncGameVisuals(ctx, `已设为 ${v} 日`);
      refresh();
    }),
    makeNumEditor(`时刻 ${formatGameClock(g.time)} (0..71)`, g.time, 0, 71, v => {
      g.time = v;
      syncRtDateTime();
      syncGameVisuals(ctx, `已设为时刻 ${formatGameClock(v)} (${v})`);
      refresh();
    }),
  );
  dateBody.appendChild(dateFields);
  root.appendChild(dateCard);

  // 海象与冷却
  const seaEnv = getSeaEnv(m);
  const { card: seaCard, body: seaBody } = makeSectionCard("海象与冷却");
  const weatherOpts: Array<[number, string]> = WEATHER_NAMES.map((w, i) => [i, `${i}: ${w}`]);
  const dirOpts: Array<[number, string]> = DIR_LABELS.map((d, i) => [i, `${i}: ${d}`]);
  const weatherRow = makeSelectField("天候", weatherOpts, g.weather, v => {
    g.weather = v;
    syncGameVisuals(ctx, `已切换天候为 ${WEATHER_NAMES[v] ?? v}`);
    refresh();
  });
  const curDirRow = makeSelectField("海流方向", dirOpts, seaEnv.curDir, dir => {
    const cur = getSeaEnv(m);
    m.globals.windCur = ((dir & 7) << 3) | (cur.curStr & 7);
    syncGameVisuals(ctx, `已更新海流方向为 ${DIR_LABELS[dir] ?? dir}`);
    refresh();
  });
  const seaFields = document.createElement("div");
  seaFields.className = "uw2-exp-fields";
  seaFields.append(
    weatherRow,
    curDirRow,
    makeNumEditor("海流强度 (0..7)", seaEnv.curStr, 0, 7, str => {
      const cur = getSeaEnv(m);
      m.globals.windCur = ((cur.curDir & 7) << 3) | (str & 7);
      syncGameVisuals(ctx, `已更新海流强度为 ${str}`);
      refresh();
    }),
    makeNumEditor("出航天数", g.daysAtSea, 0, 255, v => {
      m.globals.daysAtSea = v;
      syncGameVisuals(ctx, "已更新出航天数");
      refresh();
    }),
    makeNumEditor("暴风雨冷却天数", g.stormCooldown, 0, 255, v => {
      m.globals.stormCooldown = v;
      syncGameVisuals(ctx, "已更新暴风雨冷却天数");
      refresh();
    }),
  );

  const dailyRow = document.createElement("div");
  dailyRow.className = "uw2-chip-row";
  const dailyHex = makeBadge(`每日标志: 0x${g.dailyFlags.toString(16).padStart(2, "0")}`);
  dailyRow.append(
    dailyHex,
    makeCheckbox("bit1: 今日造船厂被拒", (g.dailyFlags & DailyFlag.SHIPYARD_ANGRY) !== 0, on => {
      g.dailyFlags = on ? g.dailyFlags | DailyFlag.SHIPYARD_ANGRY : g.dailyFlags & ~DailyFlag.SHIPYARD_ANGRY;
      syncGameVisuals(ctx, "已更新每日造船厂冷却标志");
      refresh();
    }),
    makeCheckbox("bit6: 今日女郎见闻已探听", (g.dailyFlags & DailyFlag.BARMAID_HEARD) !== 0, on => {
      g.dailyFlags = on ? g.dailyFlags | DailyFlag.BARMAID_HEARD : g.dailyFlags & ~DailyFlag.BARMAID_HEARD;
      syncGameVisuals(ctx, "已更新每日女郎探听标志");
      refresh();
    }),
    makeBtn("重置每日冷却", () => {
      g.dailyFlags = 0;
      syncGameVisuals(ctx, "已重置每日冷却标志");
      refresh();
    }),
  );

  seaBody.append(seaFields, dailyRow);
  root.appendChild(seaCard);

  // OptionFlag 位开关
  const { card: optCard, body: optBody } = makeSectionCard("环境与全局标志位");
  const optRow = document.createElement("div");
  optRow.className = "uw2-chip-row";
  const optList: Array<[number, string]> = [
    [OptionFlag.ANIMATION, "窗口与转场动画 (0x01)"],
    [OptionFlag.ENDING_READY, "结局尚未触发 (0x02)"],
    [OptionFlag.BGM, "背景音乐 BGM (0x04)"],
    [OptionFlag.SFX, "效果音 SFX (0x08)"],
    [OptionFlag.SCENARIO, "主角专属剧本 (0x40)"],
  ];
  for (const [bit, label] of optList) {
    optRow.appendChild(
      makeCheckbox(label, (g.options & bit) !== 0, on => {
        g.options = on ? g.options | bit : g.options & ~bit;
        syncGameVisuals(ctx, "已更新全局标志位");
        refresh();
      }),
    );
  }
  optBody.appendChild(optRow);
  root.appendChild(optCard);

  // 外传专有状态
  if (m.isGaiden) {
    const ext = m.gaidenExt;
    const { card: gCard, body: gBody } = makeSectionCard("外传专有状态 (Gaiden)");
    const pirateRankOpts: Array<[number, string]> = PIRATE_RANK_NAMES.map((n, i) => [i, `${i}: ${n}`]);
    const rankRow = makeSelectField("海盗爵位", pirateRankOpts, ext.pirateRank, v => {
      ext.pirateRank = v;
      syncGameVisuals(ctx, `已更新海盗爵位为 ${PIRATE_RANK_NAMES[v] ?? v}`);
      refresh();
    });
    const gFields = document.createElement("div");
    gFields.className = "uw2-exp-fields";
    gFields.append(
      rankRow,
      makeNumEditor("沃尔夫火药事件标记", ext.wolfGunpowderFlag, 0, 255, v => {
        ext.wolfGunpowderFlag = v;
        syncGameVisuals(ctx, "已更新沃尔夫火药事件标记");
        refresh();
      }),
      makeNumEditor("累计上缴金块", ext.tributeTotal, 0, 0x7fffffff, v => {
        ext.tributeTotal = v;
        syncGameVisuals(ctx, "已更新累计上缴金块");
        refresh();
      }),
    );
    const gChecks = document.createElement("div");
    gChecks.className = "uw2-chip-row";
    gChecks.append(
      makeCheckbox("外传结局待触发标记", ext.endingReadyFlag !== 0, on => {
        ext.endingReadyFlag = on ? 1 : 0;
        syncGameVisuals(ctx, "已更新外传结局待触发标记");
        refresh();
      }),
    );
    gBody.append(gFields, gChecks);
    root.appendChild(gCard);
  }

  // 世界地图探索度
  const exploreTotal = m.runtime.exploration.total;
  const exploreUnrep = m.runtime.exploration.unreported;
  const explorePct = Math.min(100, (exploreTotal / 4050) * 100).toFixed(1);
  const expSummary = makeSummaryBox(
    "世界地图探索度",
    [
      makeBadge(
        exploreTotal >= 4050 ? "已全开" : "探索中",
        exploreTotal >= 4050 ? "ok" : "muted",
      ),
      makeBadge(`未报告 ${exploreUnrep}`, exploreUnrep > 0 ? "warn" : "dim"),
    ],
    [
      { label: "已探索总格数", val: String(exploreTotal) },
      { label: "未报告格数", val: String(exploreUnrep) },
      { label: "完成度 %", val: `${explorePct}%` },
    ],
  );
  const { card: expCard, body: expBody } = makeSectionCard("探索地图缩略图与操作");

  const canvas = document.createElement("canvas");
  canvas.width = 270;
  canvas.height = 72;
  canvas.style.cssText =
    "width:270px;height:72px;border:1px solid rgba(154,119,56,0.55);border-radius:4px;background:#1e293b;image-rendering:pixelated;";
  const c2d = canvas.getContext("2d");
  if (c2d) {
    c2d.fillStyle = "#1e293b";
    c2d.fillRect(0, 0, 270, 72);
    for (let row = 0; row < 45; row++) {
      const y0 = Math.floor((row * 72) / 45);
      const y1 = Math.max(y0 + 1, Math.floor(((row + 1) * 72) / 45));
      for (let col = 0; col < 90; col++) {
        if (isWorldCellExplored(m, col, row)) {
          c2d.fillStyle = "#e6b85c";
          c2d.fillRect(col * 3, y0, 3, y1 - y0);
        }
      }
    }
  }

  const expCtrls = document.createElement("div");
  expCtrls.className = "uw2-chip-row";
  expCtrls.append(
    makeBtn("一键全开世界地图", () => {
      revealEntireWorldMap(m);
      syncGameVisuals(ctx, "已全开世界探索地图");
      refresh();
    }, "primary"),
    makeBtn("清零未报告格数", () => {
      m.runtime.exploration.unreported = 0;
      syncGameVisuals(ctx, "已清零未报告探索格数");
      refresh();
    }),
    makeBtn("重置探索迷雾", () => {
      clearExploreMap(m);
      syncGameVisuals(ctx, "已重置世界探索迷雾");
      refresh();
    }, "danger"),
    makeNumEditor("未报告格数 (EXPLORE_UNREP)", exploreUnrep, 0, 4000, v => {
      m.runtime.exploration.unreported = v;
      syncGameVisuals(ctx, "已更新未报告探索格数");
      refresh();
    }),
  );

  expBody.append(canvas, expCtrls);
  root.append(expSummary, expCard);
}
