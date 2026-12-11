// ui/expedition/diplomacy_and_debug_tabs/debug_fleets.ts — 调试页：NPC 舰队与只读数据
import { GameConst, ShipSlotFlag, FleetFlag } from "../../../model/flags.ts";
import { WorldConst, clearTradeLogsBuffer, collectTradeLogEntries } from "../../../model/world_helpers.ts";
import { getWorkState } from "../../../model/story/business.ts";
import { decText, formatLatLon, getGoodsNames, getPersonName, getPortName, getShipTypeName, makeChipRow, makeNumEditor, syncGameVisuals } from "../shared.ts";
import { countActiveShips, tabState, makeBadge, FLEET_MISSION_NAMES, makeSummaryBox, makeSectionCard, makeSelectField, makeBtn, formatTradeLogDate, describeTradeLog, makeCheckbox, makeKvRow } from "./widgets.ts";

export function renderNpcFleetsSub(root: HTMLElement, ctx: any, m: any, refresh: () => void): void {
  const activeFleetIds: number[] = [];
  const fleetIds: number[] = [];
  for (let f = 1; f <= 69; f++) {
    const fl = m.fleet(f);
    const activeCount = countActiveShips(fl);
    const isActive = (fl.flags & FleetFlag.AT_SEA) !== 0 || activeCount > 0 || fl.admiral !== null;
    if (isActive) activeFleetIds.push(f);
    if (!tabState.fleetOnlyActive || isActive) fleetIds.push(f);
  }

  const ctrl = document.createElement("div");
  ctrl.className = "uw2-exp-ctrl";
  const filterChips = makeChipRow<"active" | "all">(
    [
      ["active", `仅活跃舰队 (${activeFleetIds.length})`],
      ["all", "全部 1..69 (69)"],
    ],
    tabState.fleetOnlyActive ? "active" : "all",
    val => {
      tabState.fleetOnlyActive = val === "active";
      refresh();
    },
  );
  ctrl.appendChild(filterChips);

  if (fleetIds.length > 0 && !fleetIds.includes(tabState.selectedFleetId)) {
    tabState.selectedFleetId = fleetIds[0];
  }

  const split = document.createElement("div");
  split.className = "uw2-split narrow-left";

  const leftList = document.createElement("div");
  leftList.className = "uw2-list-col uw2-exp-list";
  for (const f of fleetIds) {
    const fl = m.fleet(f);
    const activeCount = countActiveShips(fl);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `uw2-row-card ${f === tabState.selectedFleetId ? "selected" : ""}`;
    btn.addEventListener("click", () => {
      tabState.selectedFleetId = f;
      refresh();
    });

    const textWrap = document.createElement("div");
    textWrap.className = "uw2-row-card-text";
    const main = document.createElement("div");
    main.className = "uw2-row-card-main";
    const nameEl = document.createElement("strong");
    nameEl.textContent = `#${f} ${getPersonName(ctx, m, fl.admiral)}`;
    const badge = makeBadge(`${activeCount}船`, activeCount > 0 ? "ok" : "muted");
    main.append(nameEl, badge);

    const sub = document.createElement("div");
    sub.className = "uw2-slot-sub";
    const mLabel = FLEET_MISSION_NAMES[fl.mission] ?? `任务 ${fl.mission}`;
    sub.textContent = `母港:${getPortName(ctx, m, fl.homePort)} · ${mLabel} · ${formatLatLon(fl.x, fl.y).full}`;
    textWrap.append(main, sub);
    btn.appendChild(textWrap);
    leftList.appendChild(btn);
  }
  if (fleetIds.length === 0) {
    const empty = document.createElement("div");
    empty.className = "uw2-empty";
    empty.textContent = "无符合条件的舰队";
    leftList.appendChild(empty);
  }

  const rightPane = document.createElement("div");
  rightPane.className = "uw2-pane";
  const selId = Math.max(1, Math.min(69, tabState.selectedFleetId));
  const fl = m.fleet(selId);
  const goodsNames = getGoodsNames(ctx);
  const activeShips = countActiveShips(fl);

  const cargoLabel = `${fl.cargoGood < 46 ? goodsNames[fl.cargoGood] : "无"} ×${fl.cargoAmt}`;
  const isFleetActive = (fl.flags & FleetFlag.AT_SEA) !== 0;
  const summaryCard = makeSummaryBox(
    `舰队 #${selId} · 提督 ${getPersonName(ctx, m, fl.admiral)}`,
    [
      makeBadge(isFleetActive ? "活跃" : "休眠", isFleetActive ? "ok" : "muted"),
      makeBadge(FLEET_MISSION_NAMES[fl.mission] ?? `任务 ${fl.mission}`),
    ],
    [
      { label: "母港", val: getPortName(ctx, m, fl.homePort) },
      { label: "坐标", val: formatLatLon(fl.x, fl.y).full },
      { label: "现役船数", val: `${activeShips}/10`, danger: activeShips === 0 },
      { label: "载货", val: cargoLabel },
      { label: "舰队资金", val: String(fl.funds) },
      { label: "战力", val: String(fl.strength) },
    ],
  );

  const { card: editCard, body: editBody } = makeSectionCard("舰队参数编辑");
  const portOpts: Array<[number, string]> = [
    ...Array.from({ length: WorldConst.TOTAL_PORTS }, (_, i) => [i, `${i}: ${getPortName(ctx, m, i)}`] as [number, string]),
    [GameConst.EMPTY_SLOT, "海上/无母港 (255)"],
  ];

  const homePortRow = makeSelectField("母港", portOpts, fl.homePort, v => {
    fl.homePort = v;
    syncGameVisuals(ctx, `已更新舰队 #${selId} 母港为 ${getPortName(ctx, m, v)}`);
    refresh();
  });
  const missionRow = makeSelectField(
    "任务 (mission)",
    [
      ...Array.from({ length: 12 }, (_, i) => [i, FLEET_MISSION_NAMES[i] ?? `任务 ${i}`] as [number, string]),
      ...(fl.mission > 11 ? [[fl.mission, `未知任务 (${fl.mission})`] as [number, string]] : []),
    ],
    fl.mission,
    v => {
      fl.mission = v;
      syncGameVisuals(ctx, `已更新舰队 #${selId} 任务`);
      refresh();
    },
  );

  const fields = document.createElement("div");
  fields.className = "uw2-exp-fields";
  fields.append(
    homePortRow,
    missionRow,
    makeNumEditor("坐标 X", fl.x, 0, 2160, v => {
      fl.x = v;
      syncGameVisuals(ctx, `已更新舰队 #${selId} X`);
      refresh();
    }),
    makeNumEditor("坐标 Y", fl.y, 0, 1080, v => {
      fl.y = v;
      syncGameVisuals(ctx, `已更新舰队 #${selId} Y`);
      refresh();
    }),
    makeNumEditor("舰队资金", fl.funds, 0, 65535, v => {
      fl.funds = v;
      syncGameVisuals(ctx, `已更新舰队 #${selId} 资金`);
      refresh();
    }),
    makeNumEditor("战力 (strength)", fl.strength, 0, 255, v => {
      fl.strength = v;
      syncGameVisuals(ctx, `已更新舰队 #${selId} 战力`);
      refresh();
    }),
    makeNumEditor("停港天数", fl.stayDays, 0, 255, v => {
      fl.stayDays = v;
      syncGameVisuals(ctx, `已更新舰队 #${selId} 停港天数`);
      refresh();
    }),
  );
  editBody.appendChild(fields);

  const { card: slotsCard, body: slotsBody } = makeSectionCard("10 艘船位只读状态");
  const slotsList = document.createElement("div");
  slotsList.className = "uw2-kv-list";
  for (let k = 0; k < GameConst.FLEET_SHIPS; k++) {
    const sl = fl.shipSlot(k);
    const isAct = (sl.flags & ShipSlotFlag.ACTIVE) !== 0;
    const isBld = (sl.flags & ShipSlotFlag.BUILDING) !== 0;
    const status = isAct ? "现役" : isBld ? "建造/寄存" : "空位";
    const shipLabel = sl.ship < 72 ? decText(ctx, m.ship(sl.ship).name) || `船#${sl.ship}` : `船#${sl.ship}`;

    const sRow = document.createElement("div");
    sRow.className = "uw2-kv-row";
    const lbl = document.createElement("span");
    lbl.className = "uw2-kv-label";
    const statusBadge = makeBadge(status, isAct ? "ok" : isBld ? "warn" : "dim");
    lbl.append(`#${k} `, statusBadge, ` ${shipLabel}`);

    const val = document.createElement("span");
    val.className = "uw2-kv-val";
    val.textContent = `耐久 ${sl.durability}/${sl.maxDurability} · 水手 ${sl.crew} · 炮 ${sl.guns} · 转/推 ${sl.turn}/${sl.propulsion}`;
    sRow.append(lbl, val);
    slotsList.appendChild(sRow);
  }
  slotsBody.appendChild(slotsList);

  rightPane.append(summaryCard, editCard, slotsCard);

  split.append(leftList, rightPane);
  root.append(ctrl, split);
}

export function renderReadonlyDebugSub(root: HTMLElement, ctx: any, m: any, refresh: () => void): void {
  const g = m.globals;
  const goodsNames = getGoodsNames(ctx);

  // 1. 航海日志（只读检索）
  const { card: logCard, body: logBody } = makeSectionCard("航海日志（只读检索）");
  const logCtrl = document.createElement("div");
  logCtrl.className = "uw2-exp-inline";

  const logSearch = document.createElement("input");
  logSearch.type = "text";
  logSearch.className = "uw2-input";
  logSearch.dataset.uw2Field = "logSearch";
  logSearch.placeholder = "按关键字或类型编号过滤...";
  logSearch.value = tabState.logSearch;

  const clearBtn = makeBtn("清空日志缓冲", () => {
    clearTradeLogsBuffer(m);
    if (ctx.state) ctx.state.extraTradeLogs = [];
    (m.st as any).extraTradeLogs = [];
    syncGameVisuals(ctx, "已清空航海日志缓冲");
    refresh();
  }, "danger");
  logCtrl.append(logSearch, clearBtn);

  const entries = collectTradeLogEntries(m);
  const logList = document.createElement("div");
  logList.className = "uw2-list-col";
  logList.style.maxHeight = "220px";
  logList.style.overflowY = "auto";
  const reversed = [...entries].reverse();

  const renderLogList = () => {
    logList.innerHTML = "";
    const q = tabState.logSearch.trim().toLowerCase();
    for (const e of reversed) {
      const dateStr = formatTradeLogDate(e.dateWord);
      const desc = describeTradeLog(ctx, m, e, goodsNames);
      const lineText = `[${dateStr}] ${desc}`;
      if (q && !lineText.toLowerCase().includes(q) && !String(e.type).includes(q)) continue;
      const card = document.createElement("div");
      card.className = "uw2-slot-card";
      const d = document.createElement("span");
      d.style.cssText = "font-weight:700;color:#8a5d17;white-space:nowrap;font-size:13px;";
      d.textContent = dateStr;
      const tx = document.createElement("span");
      tx.style.cssText = "flex:1;font-size:14px;color:var(--uw2-ink);";
      tx.textContent = desc;
      card.append(d, tx);
      logList.appendChild(card);
    }
    if (logList.childElementCount === 0) {
      const empty = document.createElement("div");
      empty.className = "uw2-empty";
      empty.textContent = entries.length === 0 ? "暂无航海日志" : "无匹配日志";
      logList.appendChild(empty);
    }
  };
  let logIme = false;
  logSearch.addEventListener("compositionstart", () => { logIme = true; });
  logSearch.addEventListener("compositionend", () => { logIme = false; tabState.logSearch = logSearch.value; renderLogList(); });
  logSearch.addEventListener("input", () => {
    tabState.logSearch = logSearch.value;
    if (!logIme) renderLogList();
  });
  renderLogList();
  logBody.append(logCtrl, logList);
  root.appendChild(logCard);

  // 2. 剧情与工作状态机
  const ws = getWorkState(m);
  const { card: fsmCard, body: fsmBody } = makeSectionCard("剧情与工作状态机");
  const unlockChk = makeCheckbox("解锁高危调试（允许修改剧本章节）", tabState.unlockDangerDebug, on => {
    tabState.unlockDangerDebug = on;
    refresh();
  });
  fsmBody.appendChild(unlockChk);

  if (tabState.unlockDangerDebug) {
    const warn = document.createElement("div");
    warn.style.cssText =
      "padding:6px 10px;border-radius:6px;background:rgba(185,28,28,0.14);border:1px solid rgba(185,28,28,0.45);color:#991b1b;font-size:12px;font-weight:700;";
    warn.textContent = "高危警告：直接修改剧本章节 (heroChap/heroSec/commonChap/commonSec) 可能导致剧情卡死或事件错乱！";
    const chapFields = document.createElement("div");
    chapFields.className = "uw2-exp-fields";
    chapFields.append(
      makeNumEditor("主角剧本 章 (heroChap)", g.heroChap, 0, 255, v => {
        g.heroChap = v;
        syncGameVisuals(ctx, "已修改主角剧本 章");
        refresh();
      }),
      makeNumEditor("主角剧本 节 (heroSec)", g.heroSec, 0, 255, v => {
        g.heroSec = v;
        syncGameVisuals(ctx, "已修改主角剧本 节");
        refresh();
      }),
      makeNumEditor("共用工作 章 (commonChap)", g.commonChap, 0, 255, v => {
        g.commonChap = v;
        syncGameVisuals(ctx, "已修改共用工作 章");
        refresh();
      }),
      makeNumEditor("共用工作 节 (commonSec)", g.commonSec, 0, 255, v => {
        g.commonSec = v;
        syncGameVisuals(ctx, "已修改共用工作 节");
        refresh();
      }),
    );
    fsmBody.append(warn, chapFields);
  }

  const targetPortName = getPortName(ctx, m, ws.targetPort);
  const targetPersonName = getPersonName(ctx, m, ws.targetPerson);
  const targetItemName =
    ws.targetItem !== GameConst.EMPTY_SLOT && ws.targetItem < 120
      ? decText(ctx, m.item(ws.targetItem).name) || `物品#${ws.targetItem}`
      : "无";

  const stateKv = document.createElement("div");
  stateKv.className = "uw2-kv-list";
  stateKv.append(
    makeKvRow("主角剧本 (章 / 节)", `${g.heroChap} / ${g.heroSec}`, "is-gold"),
    makeKvRow("共用工作 (章 / 节)", `${g.commonChap} / ${g.commonSec}`),
    makeKvRow("海上状态位", `seaFlags=0x${g.seaFlags.toString(16)} · seaFlags2=0x${g.seaFlags2.toString(16)}`),
    makeKvRow(
      "视口 / 坐标",
      `portView=(${g.portViewX},${g.portViewY}) · heroWin=(${g.heroWinX},${g.heroWinY}) · seaView=(${g.seaViewX},${g.seaViewY})`,
    ),
    makeKvRow("工作状态机", `flags=0x${ws.flags.toString(16)} · curKind=${ws.curKind} · curParam=${ws.curParam}`),
    makeKvRow("目标港口 / 人物", `${targetPortName} (${ws.targetPort}) / ${targetPersonName} (${ws.targetPerson})`),
    makeKvRow("目标物品 / 敕命章", `${targetItemName} (${ws.targetItem}) / ${ws.royalChap}`),
  );
  fsmBody.appendChild(stateKv);
  root.appendChild(fsmCard);

  // 3. 全局船型模板只读速览
  const maxShipType = m.isGaiden ? 31 : 24;
  const { card: tplCard, body: tplBody } = makeSectionCard(`全局船型模板只读速览 (0..${maxShipType})`);
  const tplList = document.createElement("div");
  tplList.className = "uw2-kv-list";
  tplList.style.maxHeight = "240px";
  tplList.style.overflowY = "auto";

  for (let t = 0; t <= maxShipType; t++) {
    const name = getShipTypeName(ctx, m, t);
    const st = m.shipType(t);
    tplList.appendChild(
      makeKvRow(
        `#${t} ${name}`,
        `耐久 ${st.durability} · 转向 ${st.turn} · 推进 ${st.propulsion} · 载重 ${st.capacity} · 最大炮 ${st.maxGuns} · 最小水手 ${st.minCrew} · 工业 ${st.buildLevel} · 造价 ${st.price}`,
      ),
    );
  }
  tplBody.appendChild(tplList);
  root.appendChild(tplCard);
}
