// ui/expedition_modal/hero.ts — 主角页
import { GameConst, ShipSlotFlag, SkillFlag } from "../../model/flags.ts";
import { fleetShipSlot, heroFleet } from "../../model/world_helpers.ts";
import { createSegGroup } from "../modal_base/modal.ts";
import { getBankTotal, syncGameVisuals, setBankTotal, PIRATE_RANK_NAMES, RANK_NAMES, makeNumEditor, COUNTRY_NAMES, decText, STAT_LABELS, SKILL_ITEMS } from "./shared.ts";
import { renderContents } from "./window.ts";

export function renderHeroTab(root: HTMLElement, ctx: any): void {
  const m = ctx.state.model;
  const g = m.globals;
  const hd = m.heroInfo();
  const hero = m.heroPerson();
  const cap = GameConst.MAX_CASH;

  const grid = document.createElement("div");
  grid.className = "uw2-exp-grid";

  // 1. 资金与银行
  const finBox = document.createElement("div");
  finBox.className = "uw2-action-box";
  const curCash = g.money;
  const curBank = getBankTotal(m);
  finBox.innerHTML = `<div class="uw2-pane-title">资金与存款（现金上限 ${cap.toLocaleString()}）</div>`;

  const cashRow = document.createElement("div");
  cashRow.className = "uw2-exp-inline";
  const cashInp = document.createElement("input");
  cashInp.type = "number";
  cashInp.className = "uw2-input";
  cashInp.min = "0";
  cashInp.max = String(cap);
  cashInp.value = String(curCash);
  const cashApply = document.createElement("button");
  cashApply.type = "button";
  cashApply.className = "uw2-btn uw2-btn-primary";
  cashApply.textContent = "应用现金";
  cashApply.addEventListener("click", () => {
    const v = Math.max(0, Math.min(cap, Math.trunc(Number(cashInp.value) || 0)));
    g.money = v | 0;
    syncGameVisuals(ctx, `已设置随身现金为 ${v.toLocaleString()}`);
    renderContents();
  });
  cashRow.append(cashInp, cashApply);

  const presets = document.createElement("div");
  presets.className = "uw2-chip-row";
  const cashPresets = createSegGroup(
    ([["+10万", 100_000], ["+100万", 1_000_000], ["+1000万", 10_000_000], ["设为上限", cap]] as const).map(([lb, addVal]) => ({
      label: lb,
      onClick: () => {
        const next = addVal === cap ? cap : Math.min(cap, g.money + addVal);
        g.money = next | 0;
        syncGameVisuals(ctx, `随身现金已更新为 ${next.toLocaleString()}`);
        renderContents();
      },
    })),
  );
  presets.appendChild(cashPresets.root);

  const bankRow = document.createElement("div");
  bankRow.className = "uw2-exp-inline";
  const bankInp = document.createElement("input");
  bankInp.type = "number";
  bankInp.className = "uw2-input";
  bankInp.value = String(curBank);
  const bankApply = document.createElement("button");
  bankApply.type = "button";
  bankApply.className = "uw2-btn";
  bankApply.textContent = "设银行存款";
  bankApply.addEventListener("click", () => {
    const next = Math.trunc(Number(bankInp.value) || 0);
    setBankTotal(m, next);
    syncGameVisuals(ctx, `银行存款已调整为 ${getBankTotal(m).toLocaleString()}`);
    renderContents();
  });
  bankRow.append(bankInp, bankApply);
  finBox.append(cashRow, presets, bankRow);

  // 2. 爵位/海盗等级、名声与各国功绩
  const isSalvador = Boolean(m.isGaiden && m.globals.hero === 1);
  const fameBox = document.createElement("div");
  fameBox.className = "uw2-action-box";
  fameBox.innerHTML = `<div class="uw2-pane-title">${isSalvador ? "海盗等级、上缴金块与名声" : "爵位、名声与各国声望"}</div>`;
  const rankRow = document.createElement("div");
  rankRow.className = "uw2-exp-field";
  const rankLbl = document.createElement("label");
  rankLbl.textContent = isSalvador ? "海盗等级" : "爵位";
  const rankSel = document.createElement("select");
  rankSel.className = "uw2-input";
  const rankList = isSalvador ? PIRATE_RANK_NAMES : RANK_NAMES;
  rankList.forEach((rn, idx) => {
    const opt = document.createElement("option");
    opt.value = String(idx);
    opt.textContent = `${idx}: ${rn}`;
    if (hd.rank === idx) opt.selected = true;
    rankSel.appendChild(opt);
  });
  rankSel.addEventListener("change", () => {
    const nextRank = Number(rankSel.value);
    hd.rank = nextRank;
    if (isSalvador && m.gaidenExt) m.gaidenExt.pirateRank = nextRank;
    syncGameVisuals(ctx, `${isSalvador ? "海盗等级" : "爵位"}已改为 ${rankList[nextRank] ?? nextRank}`);
    renderContents();
  });
  rankRow.append(rankLbl, rankSel);

  const tributeRow = isSalvador && m.gaidenExt
    ? makeNumEditor("累计上缴金块", m.gaidenExt.tributeTotal ?? 0, 0, 9999, v => {
        if (!m.gaidenExt) return;
        m.gaidenExt.tributeTotal = v;
        syncGameVisuals(ctx, `累计上缴金块已改为 ${v}`);
        renderContents();
      })
    : null;

  const fameGrid = document.createElement("div");
  fameGrid.className = "uw2-exp-fields";
  fameGrid.append(
    makeNumEditor("商业名声", hd.tradeFame, 0, 50000, v => { hd.tradeFame = v; syncGameVisuals(ctx); renderContents(); }),
    makeNumEditor("海盗名声", hd.pirateFame, 0, 50000, v => { hd.pirateFame = v; syncGameVisuals(ctx); renderContents(); }),
    makeNumEditor("冒险名声", hd.adventureFame, 0, 50000, v => { hd.adventureFame = v; syncGameVisuals(ctx); renderContents(); }),
  );
  const standGrid = document.createElement("div");
  standGrid.className = "uw2-exp-fields";
  for (let i = 0; i < 6; i++) {
    standGrid.appendChild(
      makeNumEditor(COUNTRY_NAMES[i], hd.getCountryStanding(i), 0, 200, v => {
        hd.setCountryStanding(i, v);
        syncGameVisuals(ctx);
      }),
    );
  }
  fameBox.append(rankRow);
  if (tributeRow) fameBox.append(tributeRow);
  fameBox.append(fameGrid, standGrid);

  // 3. 主角自身能力与等级
  const heroStatBox = document.createElement("div");
  heroStatBox.className = "uw2-action-box";
  heroStatBox.innerHTML = `<div class="uw2-pane-title">主角属性 (${decText(ctx, hero.givenName)})</div>`;
  const hGrid = document.createElement("div");
  hGrid.className = "uw2-exp-fields";
  hGrid.append(
    makeNumEditor("航海等级", hero.navLevel, 1, 100, v => { hero.navLevel = v; syncGameVisuals(ctx); }),
    makeNumEditor("战斗等级", hero.battleLevel, 1, 100, v => { hero.battleLevel = v; syncGameVisuals(ctx); }),
    makeNumEditor("航海经验", hero.navExp, 0, 65000, v => { hero.navExp = v; syncGameVisuals(ctx); }),
    makeNumEditor("战斗经验", hero.battleExp, 0, 65000, v => { hero.battleExp = v; syncGameVisuals(ctx); }),
  );
  for (let i = 0; i < 8; i++) {
    hGrid.appendChild(
      makeNumEditor(STAT_LABELS[i], hero.getStats(i), 1, 100, v => { hero.setStats(i, v); syncGameVisuals(ctx); }),
    );
  }
  const hSkills = document.createElement("div");
  hSkills.className = "uw2-chip-row";
  for (const [bit, label] of SKILL_ITEMS) {
    const lbl = document.createElement("label");
    lbl.className = "uw2-exp-check";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = (hero.skills & bit) !== 0;
    cb.addEventListener("change", () => {
      if (cb.checked) hero.skills |= bit;
      else hero.skills &= ~bit;
      syncGameVisuals(ctx);
    });
    lbl.append(cb, document.createTextNode(label));
    hSkills.appendChild(lbl);
  }
  const boostBtn = document.createElement("button");
  boostBtn.type = "button";
  boostBtn.className = "uw2-btn";
  boostBtn.textContent = "主角全属性 100 · 全技能 · 等级 50";
  boostBtn.addEventListener("click", () => {
    for (let i = 0; i < 8; i++) hero.setStats(i, 100);
    hero.navLevel = Math.max(hero.navLevel, 50);
    hero.battleLevel = Math.max(hero.battleLevel, 50);
    hero.skills |= SkillFlag.ALL;
    syncGameVisuals(ctx, "已强化主角全属性与技能");
    renderContents();
  });
  heroStatBox.append(hGrid, hSkills, boostBtn);

  // 4. 舰队一键整备
  const fleetBox = document.createElement("div");
  fleetBox.className = "uw2-action-box";
  fleetBox.innerHTML = `<div class="uw2-pane-title">当前舰队快速整备</div>`;
  const fleetActions = document.createElement("div");
  fleetActions.className = "uw2-chip-row";
  const fl = heroFleet(m);

  const repairBtn = document.createElement("button");
  repairBtn.type = "button";
  repairBtn.className = "uw2-btn uw2-btn-primary";
  repairBtn.textContent = "全舰满耐久修复";
  repairBtn.addEventListener("click", () => {
    let fixed = 0;
    for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
      const s = fleetShipSlot(fl, i);
      if ((s.flags & ShipSlotFlag.STATE_MASK) !== ShipSlotFlag.ACTIVE) continue;
      s.durability = s.maxDurability;
      fixed++;
    }
    syncGameVisuals(ctx, `已修复当前舰队 ${fixed} 艘船只耐久`);
  });

  const supplyBtn = document.createElement("button");
  supplyBtn.type = "button";
  supplyBtn.className = "uw2-btn";
  supplyBtn.textContent = "补满水手·水粮·弹药·资材";
  supplyBtn.addEventListener("click", () => {
    let count = 0;
    for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
      const s = fleetShipSlot(fl, i);
      if ((s.flags & ShipSlotFlag.STATE_MASK) !== ShipSlotFlag.ACTIVE) continue;
      const ship = m.ship(s.ship);
      const cs = m.crewSlot(i);
      s.crew = ship.maxCrew;
      s.guns = ship.maxGuns;
      const freeSpace = Math.max(40, ship.maxCargo);
      const each = Math.min(250, Math.floor(freeSpace / 2));
      cs.water = Math.max(cs.water, each * 5);
      cs.food = Math.max(cs.food, each * 5);
      cs.ammo = Math.max(cs.ammo, Math.min(200, ship.maxGuns * 2));
      cs.material = Math.max(cs.material, 40);
      cs.morale = 100;
      count++;
    }
    syncGameVisuals(ctx, `已补充 ${count} 艘现役船水手与物资`);
  });

  const exploreBtn = document.createElement("button");
  exploreBtn.type = "button";
  exploreBtn.className = "uw2-btn";
  exploreBtn.textContent = "补满行动力 / 清异常天候";
  exploreBtn.addEventListener("click", () => {
    m.globals.weather = 0;
    m.globals.daysAtSea = 0;
    syncGameVisuals(ctx, "当前天候已转晴并重置出航天数");
  });

  fleetActions.append(repairBtn, supplyBtn, exploreBtn);
  fleetBox.append(fleetActions);

  grid.append(finBox, fameBox, heroStatBox, fleetBox);
  root.appendChild(grid);
}
