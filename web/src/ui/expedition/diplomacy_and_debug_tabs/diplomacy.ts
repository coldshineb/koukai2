// ui/expedition/diplomacy_and_debug_tabs/diplomacy.ts — 外交页：各国、酒馆女招待、贵族
import { NobleFlag, TreatyFlag, PersonFace, BarmaidFlag, BarmaidQuest } from "../../../model/flags.ts";
import { COUNTRY_NAMES, decText, getPortName, makeChipRow, makeNumEditor, syncGameVisuals } from "../shared.ts";
import { type DiplomacySubTab, tabState, makeSectionCard, makeSelectField, makeBtn, makeCheckbox, makeBadge, NOBLE_KIND_LABELS } from "./widgets.ts";
import { WorldConst } from "../../../model/world_helpers.ts";

// ==================== 1. 国家外交 / 酒吧女郎 / 住宅与国王 ====================

export function renderDiplomacyTab(root: HTMLElement, ctx: any, refresh: () => void): void {
  const m = ctx.state.model;

  const subChips = makeChipRow<DiplomacySubTab>(
    [
      ["countries", "国家外交"],
      ["barmaids", "酒吧女郎"],
      ["nobles", "住宅与国王"],
    ],
    tabState.dipSub,
    val => {
      tabState.dipSub = val;
      refresh();
    },
  );
  root.appendChild(subChips);

  if (tabState.dipSub === "countries") {
    renderCountriesSub(root, ctx, m, refresh);
  } else if (tabState.dipSub === "barmaids") {
    renderBarmaidsSub(root, ctx, m, refresh);
  } else {
    renderNoblesSub(root, ctx, m, refresh);
  }
}

function renderCountriesSub(root: HTMLElement, ctx: any, m: any, refresh: () => void): void {
  const srcId = Math.max(0, Math.min(6, tabState.selectedCountry));
  const c = m.country(srcId);

  const nationChips = makeChipRow<string>(
    COUNTRY_NAMES.map((name, i) => [String(i), `${i}: ${name}`]),
    String(srcId),
    val => {
      tabState.selectedCountry = Number(val);
      refresh();
    },
  );
  root.appendChild(nationChips);

  const portOpts: Array<[number, string]> = Array.from({ length: 100 }, (_, i) => [
    i,
    `${i}: ${getPortName(ctx, m, i)}`,
  ]);
  const shipOpts: Array<[number, string]> = Array.from({ length: 25 }, (_, t) => {
    const nm = decText(ctx, m.ship(40 + t).name) || `船型#${t}`;
    return [t, `${t}: ${nm}`];
  });

  const { card: infoCard, body: infoBody } = makeSectionCard(
    `${COUNTRY_NAMES[srcId]} (#${srcId}) 国家参数`,
  );
  const capitalRow = makeSelectField("首都港口", portOpts, c.capitalPort, v => {
    c.capitalPort = v;
    syncGameVisuals(ctx, "已更新首都港口");
    refresh();
  });
  const aidShipRow = makeSelectField("援助船型", shipOpts, c.aidShipType, v => {
    c.aidShipType = v;
    syncGameVisuals(ctx, "已更新援助船型");
    refresh();
  });

  const fields = document.createElement("div");
  fields.className = "uw2-exp-fields";
  fields.append(
    capitalRow,
    aidShipRow,
    makeNumEditor("国力/收益", c.power, 0, 65535, v => {
      c.power = v;
      syncGameVisuals(ctx, "已更新国力");
      refresh();
    }),
    makeNumEditor("资金援助 (千)", c.aidMoneyK, 0, 255, v => {
      c.aidMoneyK = v;
      syncGameVisuals(ctx, "已更新资金援助");
      refresh();
    }),
    makeNumEditor("援助船数", c.aidShipCount, 0, 255, v => {
      c.aidShipCount = v;
      syncGameVisuals(ctx, "已更新援助船数");
      refresh();
    }),
  );

  const quickRow = document.createElement("div");
  quickRow.className = "uw2-chip-row";
  quickRow.append(
    makeBtn("全势力友好 100", () => {
      for (let k = 0; k < 7; k++) {
        if (k !== srcId) c.setRelations(k, 100);
      }
      syncGameVisuals(ctx, `${COUNTRY_NAMES[srcId]} 对外友好度已全部设为 100`);
      refresh();
    }, true),
    makeBtn("解除所有封锁", () => {
      for (let k = 0; k < 7; k++) {
        c.setTreaties(k, c.getTreaties(k) & ~TreatyFlag.BLOCKADE);
      }
      syncGameVisuals(ctx, `${COUNTRY_NAMES[srcId]} 已解除全部封锁`);
      refresh();
    }),
    makeBtn("与主角国同盟", () => {
      const heroNation = m.heroPerson().face & PersonFace.NATION_MASK;
      if (heroNation < 0 || heroNation >= 7) return;
      if (heroNation === srcId) {
        ctx?.shell?.showToast?.("当前所选即为主角所属国");
        return;
      }
      c.setTreaties(heroNation, (c.getTreaties(heroNation) | TreatyFlag.ALLY) & ~TreatyFlag.BLOCKADE);
      const hc = m.country(heroNation);
      hc.setTreaties(srcId, (hc.getTreaties(srcId) | TreatyFlag.ALLY) & ~TreatyFlag.BLOCKADE);
      syncGameVisuals(ctx, `${COUNTRY_NAMES[srcId]} 已与 ${COUNTRY_NAMES[heroNation]} 结盟`);
      refresh();
    }),
  );
  infoBody.append(fields, quickRow);
  root.appendChild(infoCard);

  const { card: matCard, body: matBody } = makeSectionCard("外交关系与条约矩阵");
  const list = document.createElement("div");
  list.className = "uw2-list-col";
  for (let k = 0; k < 7; k++) {
    if (k === srcId) continue;
    const row = document.createElement("div");
    row.className = "uw2-slot-card";

    const label = document.createElement("span");
    label.className = "uw2-kv-label";
    label.textContent = `${k}: ${COUNTRY_NAMES[k]}`;

    const ctrls = document.createElement("div");
    ctrls.className = "uw2-exp-inline";
    const relEd = makeNumEditor("友好", c.getRelations(k), 0, 100, v => {
      c.setRelations(k, v);
      syncGameVisuals(ctx, "已更新友好度");
      refresh();
    });
    const treaties = c.getTreaties(k);
    const allyChk = makeCheckbox("同盟", (treaties & TreatyFlag.ALLY) !== 0, on => {
      const cur = c.getTreaties(k);
      c.setTreaties(k, on ? cur | TreatyFlag.ALLY : cur & ~TreatyFlag.ALLY);
      syncGameVisuals(ctx, "已更新同盟状态");
      refresh();
    });
    const blkChk = makeCheckbox("封锁", (treaties & TreatyFlag.BLOCKADE) !== 0, on => {
      const cur = c.getTreaties(k);
      c.setTreaties(k, on ? cur | TreatyFlag.BLOCKADE : cur & ~TreatyFlag.BLOCKADE);
      syncGameVisuals(ctx, "已更新封锁状态");
      refresh();
    });
    ctrls.append(relEd, allyChk, blkChk);
    row.append(label, ctrls);
    list.appendChild(row);
  }
  matBody.appendChild(list);
  root.appendChild(matCard);
}

function renderBarmaidsSub(root: HTMLElement, ctx: any, m: any, refresh: () => void): void {
  const ctrl = document.createElement("div");
  ctrl.className = "uw2-exp-inline";

  const search = document.createElement("input");
  search.type = "text";
  search.className = "uw2-input";
  search.dataset.uw2Field = "barmaidSearch";
  search.placeholder = "搜索女郎姓名、港口或编号 (0..29)";
  search.value = tabState.barmaidSearch;

  const maxBtn = makeBtn("全部女郎好感 100", () => {
    for (let i = 0; i < WorldConst.TOTAL_BARMAIDS; i++) m.barmaid(i).affection = 100;
    syncGameVisuals(ctx, "全部 30 位酒吧女郎好感度已设为 100");
    refresh();
  }, true);

  ctrl.append(search, maxBtn);
  root.appendChild(ctrl);

  const list = document.createElement("div");
  list.className = "uw2-list-col";
  const renderBarmaidList = () => {
    list.innerHTML = "";
    const q = tabState.barmaidSearch.trim().toLowerCase();

    for (let i = 0; i < 30; i++) {
      const bm = m.barmaid(i);
      const name = decText(ctx, bm.name) || `女郎 #${i}`;
      const portName = getPortName(ctx, m, bm.port);
      if (q && !name.toLowerCase().includes(q) && !portName.toLowerCase().includes(q) && !String(i).includes(q)) {
        continue;
      }

      const row = document.createElement("div");
      row.className = "uw2-action-box";

      const head = document.createElement("div");
      head.className = "uw2-info-head-row";
      const title = document.createElement("div");
      title.className = "uw2-row-card-main";
      const nameEl = document.createElement("strong");
      nameEl.textContent = `#${i} ${name}`;
      const portBadge = makeBadge(`${portName} (${bm.port})`);
      const questText =
        bm.quest === null
          ? "无委托"
          : `国家: ${COUNTRY_NAMES[bm.quest & BarmaidQuest.NATION_MASK] ?? `势力#${bm.quest & BarmaidQuest.NATION_MASK}`} · 类型: ${bm.quest >> BarmaidQuest.KIND_SHIFT} (剩${bm.questDays}天)`;
      const questBadge = makeBadge(questText, bm.quest === null ? "muted" : "ok");
      title.append(nameEl, portBadge, questBadge);
      head.appendChild(title);

      const questOpts: Array<[number, string]> = [
        [255, "无委托 (255)"],
        ...COUNTRY_NAMES.map((cn, idx) => [idx, `国家舰队调查: ${cn} (${idx})`] as [number, string]),
      ];

      const questRow = makeSelectField("委托编码 (255=无)", questOpts, bm.quest, v => {
        bm.quest = v;
        syncGameVisuals(ctx, `已更新 ${name} 委托`);
        renderBarmaidList();
      });

      const fields = document.createElement("div");
      fields.className = "uw2-exp-fields";
      fields.style.width = "100%";
      fields.append(
        questRow,
        makeNumEditor("芳龄", bm.age, 0, 99, v => {
          bm.age = v;
          syncGameVisuals(ctx, `已更新 ${name} 芳龄`);
          renderBarmaidList();
        }),
        makeNumEditor("好感", bm.affection, 0, 100, v => {
          bm.affection = v;
          syncGameVisuals(ctx, `已更新 ${name} 好感度`);
          renderBarmaidList();
        }),
        makeNumEditor("剩余天数", bm.questDays, 0, 255, v => {
          bm.questDays = v;
          syncGameVisuals(ctx, `已更新 ${name} 委托天数`);
          renderBarmaidList();
        }),
      );

      const checks = document.createElement("div");
      checks.className = "uw2-chip-row";
      checks.append(
        makeCheckbox("当前在店 (flags bit3)", (bm.flags & BarmaidFlag.IN_SHOP) !== 0, on => {
          bm.flags = on ? bm.flags | BarmaidFlag.IN_SHOP : bm.flags & ~BarmaidFlag.IN_SHOP;
          syncGameVisuals(ctx, `已更新 ${name} 在店状态`);
          renderBarmaidList();
        }),
        makeCheckbox("已登场激活 (flags bit6)", (bm.flags & BarmaidFlag.SPECIAL) !== 0, on => {
          bm.flags = on ? bm.flags | BarmaidFlag.SPECIAL : bm.flags & ~BarmaidFlag.SPECIAL;
          syncGameVisuals(ctx, `已更新 ${name} 登场状态`);
          renderBarmaidList();
        }),
        makeBtn("清除当前委托", () => {
          bm.quest = null;
          bm.questDays = null;
          syncGameVisuals(ctx, `已清除 ${name} 当前委托`);
          renderBarmaidList();
        }),
      );

      row.append(head, checks, fields);
      list.appendChild(row);
    }
  };
  let barmaidIme = false;
  search.addEventListener("compositionstart", () => { barmaidIme = true; });
  search.addEventListener("compositionend", () => { barmaidIme = false; tabState.barmaidSearch = search.value; renderBarmaidList(); });
  search.addEventListener("input", () => {
    tabState.barmaidSearch = search.value;
    if (!barmaidIme) renderBarmaidList();
  });
  renderBarmaidList();
  root.appendChild(list);
}

function renderNoblesSub(root: HTMLElement, ctx: any, m: any, refresh: () => void): void {
  const maxIdx = m.isGaiden ? 21 : 19;
  const list = document.createElement("div");
  list.className = "uw2-list-col";

  for (let i = 0; i <= maxIdx; i++) {
    const nb = m.noble(i);
    const name = decText(ctx, nb.name) || `人物 #${i}`;
    const kindLabel = NOBLE_KIND_LABELS[nb.kind] ?? `类型(${nb.kind})`;
    const portName = getPortName(ctx, m, nb.port);

    const row = document.createElement("div");
    row.className = "uw2-slot-card";
    row.style.flexWrap = "wrap";

    const title = document.createElement("div");
    title.className = "uw2-row-card-main";
    const nameEl = document.createElement("strong");
    nameEl.textContent = `#${i} ${name}`;
    const kindBadge = makeBadge(kindLabel, nb.kind === 255 ? "warn" : "ok");
    const portBadge = makeBadge(portName, "muted");
    title.append(nameEl, kindBadge, portBadge);

    const ctrls = document.createElement("div");
    ctrls.className = "uw2-exp-inline";
    ctrls.style.flexWrap = "wrap";
    ctrls.append(
      makeNumEditor("酬金等级", nb.flags & NobleFlag.REWARD_MASK, 0, 3, v => {
        nb.flags = (nb.flags & ~NobleFlag.REWARD_MASK) | (v & NobleFlag.REWARD_MASK);
        syncGameVisuals(ctx, `已更新 ${name} 酬金等级`);
        refresh();
      }),
      makeCheckbox("已签约 (CONTRACTED)", (nb.flags & NobleFlag.CONTRACTED) !== 0, on => {
        nb.flags = on ? nb.flags | NobleFlag.CONTRACTED : nb.flags & ~NobleFlag.CONTRACTED;
        syncGameVisuals(ctx, `已更新 ${name} 签约状态`);
        refresh();
      }),
    );

    row.append(title, ctrls);
    list.appendChild(row);
  }
  root.appendChild(list);
}
