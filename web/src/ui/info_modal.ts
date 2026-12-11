// 拆分说明：部分函数已移到 ui/info_modal/*.ts，这里重新导出原有的对外名字。
import { MenuId } from "../model/flags.ts";
import { MessageId } from "../text/message_ids.ts";
import { DiscoveryFlag, GameConst, ShipSlotFlag, SkillFlag } from "../model/flags.ts";
import { domS16 } from "../domain/economy.ts";
import { CANNON_GUNNERY } from "../data/battle_data.ts";
import { collectTradeLogEntries, fleetShipSlot, getPartySalaryUnit, hasTradeLogEntries, heroFleet, heroOrDockSlot, personPortrait } from "../model/world_helpers.ts";
import { colonyEntry } from "../game/list_rows.ts";
import { cleanText } from "../text/text_util.ts";
import { createDomModal, createScrollMemory, getPersonPortraitSrc, syncTabButtons } from "./modal_base.ts";
import { UI_STR } from "./strings.ts";
import { formatGaidenLogEntry } from "../game/gaiden_info.ts";
import { renderPersonDetailsCard, renderPersonIdentityHead, renderPersonListItem, renderPersonStatGrid, renderShipDetailsCard } from "./info_cards.ts";
import { s16, umin, element, mountMateWageForm } from "./info_modal/lord.ts";

const INFO_TABS = ["舰队与积载", "人物", "发现物", "航海日志"] as const;
export { runDomLordModal } from "./info_modal/lord.ts";

export const INFO_HUB_TAB = {
  FLEET_CARGO: 0,
  PERSON: 1,
  DISCOVERY: 2,
  LOG: 3,
} as const;

/** F1 情报中心多标签页弹窗（精简 4 标签：舰队与积载 / 人物 / 发现物 / 航海日志） */
export async function runDomInfoHub(cmd: any, initialTab = 0): Promise<void> {
  const c = cmd.c, m = cmd.st.model, b = cmd.b, p = cmd.p, art = c.art;
  const dec = (bts: string) => cleanText(bts);

  const tabLabels = [...INFO_TABS];
  const infoTitle = UI_STR.cmdButtons[0];

  const hasShips = () => b.fleetShips() > 0;
  const hasDisc = () => !!cmd.discList(1);
  const hasLog = () => hasTradeLogEntries(m);

  const isDisabled = (idx: number): boolean => {
    if (idx === INFO_HUB_TAB.FLEET_CARGO) return !hasShips();
    if (idx === INFO_HUB_TAB.DISCOVERY) return !hasDisc();
    if (idx === INFO_HUB_TAB.LOG) return !hasLog();
    return false;
  };

  let activeTab = typeof initialTab === "number" && initialTab >= 0 && initialTab < tabLabels.length
    ? initialTab
    : (hasShips() ? INFO_HUB_TAB.FLEET_CARGO : INFO_HUB_TAB.PERSON);
  let selShipIdx = 0;
  let selPersonIdx = 0;
  let selGoodId: number | null = null;
  let selDiscIdx = 0;

  return new Promise(resolve => {
    const h = createDomModal({
      title: infoTitle,
      size: "wide",
      cancelable: true,
      closeLabel: "关闭",
      onCancel: () => resolve(),
    });
    h.modal.classList.add("uw2-info-hub");

    const toolbar = document.createElement("div");
    toolbar.className = "uw2-modal-toolbar";
    h.modal.insertBefore(toolbar, h.body);

    const scrollMem = createScrollMemory(h.body);

    const render = (keepScroll = true) => {
      if (isDisabled(activeTab)) activeTab = hasShips() ? INFO_HUB_TAB.FLEET_CARGO : INFO_HUB_TAB.PERSON;

      syncTabButtons(
        toolbar,
        tabLabels.map((lb, i) => ({
          key: i,
          label: lb,
          active: i === activeTab,
          disabled: isDisabled(i),
          onClick: () => {
            activeTab = i;
            render();
          },
        })),
      );

      scrollMem.run(`tab:${activeTab}`, () => {
        h.body.innerHTML = "";
        if (activeTab === INFO_HUB_TAB.FLEET_CARGO) renderFleetAndCargoTab(h.body);
        else if (activeTab === INFO_HUB_TAB.PERSON) renderPersonTab(h.body);
        else if (activeTab === INFO_HUB_TAB.DISCOVERY) renderDiscoveryTab(h.body);
        else if (activeTab === INFO_HUB_TAB.LOG) renderLogTab(h.body);
      }, { keep: keepScroll });
    };

      // ---- Tab 0: 舰队与积载（自舰队总览 + 单船详情/补给 + 单船货舱 + 全舰队积载汇总与高价港） ----
      const renderFleetAndCargoTab = (root: HTMLElement) => {
        const fl = heroFleet(m);
        const admiral = m.person(fl.admiral);
        const wind = Math.abs(((m.globals.portFlags & 0x38) >> 3) - fl.dir) & 0xff;
        let best = 10000, slow = fleetShipSlot(fl, 0), sumSail = 0, sumGuns = 0, sumX = 0, minDur = 100;

        for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
          const slot = fleetShipSlot(fl, i);
          if ((slot.flags & ShipSlotFlag.STATE_MASK) !== ShipSlotFlag.ACTIVE) continue;
          const ship = m.ship(slot.ship);
          const t = ship.type, shipType = m.shipType(t);
          const minS = shipType.minCrew, sail = s16(slot.crew);
          sumSail = (sumSail + slot.crew) & 0xffff;
          const cs = m.crewSlot(i);
          const r8 = cs.navRatio;
          const r9 = cs.lookRatio;
          const w = s16(cs.loadTotal);
          const maxw = s16(shipType.capacity), s5 = slot.propulsion;
          const capP = m.person(cs.captain), pc = capP.navLevel, pd = capP.getStats(1);
          sumGuns = (sumGuns + slot.guns) & 0xffff;
          const deck = umin(300, Math.trunc(s16((100 - r9 - r8) * sail) / 100) & 0xffff);
          const { range, hitScale } = CANNON_GUNNERY[slot.flags & ShipSlotFlag.CANNON_MASK];
          const g = Math.trunc((umin(slot.guns, deck) * ((2 * range + hitScale) & 0xffff)) / 10) & 0xffff;
          sumX = (sumX + 2 * slot.durability + g + deck) & 0xffff;
          const di2 = s16(cmd.windFactor(wind, shipType.buildLevel) * s5);
          const q = umin(100, Math.trunc((r9 * sail) / (minS || 1)) & 0xffff);
          const cc = umin(150, (180 - umin(180, Math.trunc(s16(100 * w) / (maxw || 1)) & 0xffff)) & 0xffff);
          const x = Math.trunc(s16(q * di2) / 100) & 0xffff;
          const di3 = Math.trunc(((x * cc) >>> 0) / 100) & 0xffff;
          const v = umin(30, (Math.trunc(s16(di3 * pc) / 10) + di3) & 0xffff);
          const sp = umin(40, Math.trunc(s16(v * pd) / 75) & 0xffff);
          if (sp < best) { best = sp; slow = slot; }
          if (slot.durability < minDur) minDur = slot.durability;
        }

        const summary = element("div", "uw2-action-box uw2-fleet-summary");
        const pImg = document.createElement("img");
        pImg.className = "uw2-portrait-img";
        void getPersonPortraitSrc(art, personPortrait(admiral), { isGaiden: m.isGaiden, personId: m.globals.hero }).then(src => { if (src) pImg.src = src; });

        const admBox = element("div", "uw2-fleet-admiral");
        admBox.append(element("div", "uw2-fleet-admiral-name", dec(admiral.givenName)));
        const admTags = element("div", "uw2-meta-tags");
        admTags.append(
          element("span", "uw2-pill", `航海 Lv.${admiral.navLevel}`),
          element("span", "uw2-pill", `战斗 Lv.${admiral.battleLevel}`),
        );
        admBox.append(admTags);

        const kpiGrid = element("div", "uw2-fleet-kpi-grid");
        const kpis: Array<{ label: string; val: string; danger?: boolean }> = [
          { label: "舰队转向", val: String(slow.turn) },
          { label: "舰队推进", val: String(slow.propulsion) },
          { label: "最低耐久", val: String(minDur), danger: minDur < 40 },
          { label: "水手总数", val: `${sumSail} 名` },
          { label: "总炮门数", val: `${sumGuns} 门` },
          { label: "舰队战力", val: String(sumX) },
        ];
        for (const kpi of kpis) {
          const cell = element("div", "uw2-fleet-kpi");
          cell.append(
            element("span", "uw2-fleet-kpi-label", kpi.label),
            element("span", kpi.danger ? "uw2-fleet-kpi-val is-danger" : "uw2-fleet-kpi-val", kpi.val),
          );
          kpiGrid.append(cell);
        }
        summary.append(pImg, admBox, kpiGrid);
        root.append(summary);

        // 统计全舰队在役船只与交易品汇总
        const n = b.fleetShips();
        const slots: number[] = [];
        for (let i = 0; i < n; i++) slots.push(c.persons[i] & 0xff);
        if (selShipIdx >= slots.length) selShipIdx = Math.max(0, slots.length - 1);

        const totals = new Map<number, number>();
        const perShip = new Map<number, { shipName: string; amt: number }[]>();
        let totalGoodsCount = 0;
        for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
          const slotView = heroOrDockSlot(m, i);
          if ((slotView.flags & ShipSlotFlag.STATE_MASK) !== ShipSlotFlag.ACTIVE) continue;
          const shipName = dec(m.ship(slotView.ship).name);
          const cs = m.crewSlot(i);
          for (let j = 0; j < GameConst.CARGO_SLOTS; j++) {
            const g = cs.getCargoGoods(j);
            if (g === GameConst.EMPTY_SLOT) continue;
            const amt = cs.getCargoAmts(j);
            totalGoodsCount = (totalGoodsCount + amt) & 0xffff;
            totals.set(g, ((totals.get(g) ?? 0) + amt) & 0xffff);
            const list = perShip.get(g) ?? [];
            const prev = list.find(x => x.shipName === shipName);
            if (prev) prev.amt = (prev.amt + amt) & 0xffff;
            else list.push({ shipName, amt });
            perShip.set(g, list);
          }
        }
        const goodsList = Array.from(totals.entries());
        if (!goodsList.length) selGoodId = null;
        else if (selGoodId === null || !totals.has(selGoodId)) selGoodId = goodsList[0][0];

        const split = element("div", "uw2-split narrow-left");
        const leftPane = element("div", "uw2-pane");
        leftPane.append(element("div", "uw2-pane-title", `舰队船只 (${slots.length})`));
        const left = element("div", "uw2-list-col");
        slots.forEach((slot, i) => {
          const sv = heroOrDockSlot(m, slot);
          const ship = m.ship(sv.ship);
          const used = domS16(b.cargoUsed(slot));
          const maxCargo = domS16(ship.maxCargo);
          const free = Math.max(0, maxCargo - used);
          const itemBtn = document.createElement("button");
          itemBtn.type = "button";
          itemBtn.className = `uw2-row-card ${i === selShipIdx ? "selected" : ""}`;

          const textWrap = element("div", "uw2-row-card-text");
          const titleRow = element("div", "uw2-row-card-main");
          titleRow.append(element("span", "uw2-slot-title", dec(ship.name)));
          if (i === 0) titleRow.append(element("span", "uw2-pill is-gold", "旗舰"));
          const subLine = element(
            "div",
            "uw2-slot-sub",
            `耐久 ${sv.durability}/${sv.maxDurability} · 水手 ${sv.crew} · 炮 ${sv.guns}`,
          );
          textWrap.append(titleRow, subLine);

          const metaRight = element("div", "uw2-row-card-meta");
          metaRight.append(
            element("div", "uw2-fleet-row-cap", `载 ${used}/${maxCargo}`),
            element("div", "uw2-slot-sub", `空余 ${free}`),
          );
          itemBtn.append(textWrap, metaRight);
          itemBtn.addEventListener("click", () => { selShipIdx = i; render(); });
          left.append(itemBtn);
        });
        leftPane.append(left);

        const right = element("div", "uw2-pane");
        if (slots.length) {
          const slot = slots[selShipIdx];
          const data = cmd.shipInfo(slot);
          if (data) {
            const topRow = element("div", "uw2-action-box uw2-ship-hero-row");
            const shipUrl = art?.shipUrl?.(data.typeId);
            if (shipUrl) {
              const img = document.createElement("img");
              img.src = shipUrl;
              img.className = "uw2-ship-art-lg";
              topRow.appendChild(img);
            }
            if (data.figureheadId) {
              const fhUrl = art?.figureheadUrl?.(data.figureheadId);
              if (fhUrl) {
                const fImg = document.createElement("img");
                fImg.src = fhUrl;
                fImg.className = "uw2-figurehead-art";
                topRow.appendChild(fImg);
              }
            }
            const supNames = UI_STR.supplies;
            const supGrid = element("div", "uw2-ship-supply-grid");
            for (let k = 0; k < 4; k++) {
              const box = element("div", "uw2-slot-card uw2-sup-mini-card");
              box.append(
                element("span", "uw2-slot-sub", supNames[k] || ""),
                element("strong", "uw2-kv-val", String(data.supplies?.[k] ?? 0)),
              );
              supGrid.appendChild(box);
            }
            topRow.appendChild(supGrid);

            const bodySplit = element("div", "uw2-split");
            const infoBox = element("div", "uw2-action-box");
            renderShipDetailsCard(infoBox, data.meta, data.leftLines);
            const barBox = element("div", "uw2-action-box");
            for (const br of data.bars) {
              const pct = br.max > 0 ? Math.min(100, Math.round((br.cur / br.max) * 100)) : 0;
              const row = document.createElement("div");
              row.innerHTML = `<div class="uw2-bar-head"><span>${br.label}</span><span>${br.cur} / ${br.max}</span></div><div class="uw2-bar-track"><div class="uw2-bar-fill" style="width:${pct}%"></div></div>`;
              barBox.appendChild(row);
            }
            bodySplit.append(infoBox, barBox);

            // 单船货舱积载明细（点击货物可直接联动下方高价港提示）
            const cargoBox = element("div", "uw2-action-box");
            const cs = m.crewSlot(slot);
            const shipCargoItems: Array<{ goodId: number; amt: number }> = [];
            let shipCargoTotal = 0;
            for (let k = 0; k < GameConst.CARGO_SLOTS; k++) {
              const g = cs.getCargoGoods(k);
              if (g === GameConst.EMPTY_SLOT) continue;
              const amt = cs.getCargoAmts(k);
              shipCargoItems.push({ goodId: g, amt });
              shipCargoTotal = (shipCargoTotal + amt) & 0xffff;
            }
            const cargoHead = element("div", "uw2-info-head-row");
            cargoHead.append(
              element("div", "uw2-pane-title", "本船积载货物"),
              element(
                "span",
                "uw2-pill",
                shipCargoItems.length ? `${shipCargoItems.length} 种 · ${shipCargoTotal} 箱` : "空舱",
              ),
            );
            cargoBox.append(cargoHead);
            if (!shipCargoItems.length) {
              cargoBox.append(element("div", "uw2-slot-sub", "—"));
            } else {
              const cargoGrid = element("div", "uw2-ship-cargo-grid");
              for (const item of shipCargoItems) {
                const cardEl = document.createElement("button");
                cardEl.type = "button";
                cardEl.className = `uw2-slot-card uw2-cargo-slot-btn ${item.goodId === selGoodId ? "selected" : ""}`;
                cardEl.append(
                  element("span", "", dec(p.goods[item.goodId])),
                  element("strong", "uw2-kv-val", `×${item.amt}`),
                );
                cardEl.addEventListener("click", () => { selGoodId = item.goodId; render(); });
                cargoGrid.append(cardEl);
              }
              cargoBox.append(cargoGrid);
            }

            right.append(topRow, bodySplit, cargoBox);
          }
        }

        // 合并原「积载一览」：全舰队交易品总和、分船分布与会计高价港口推荐
        const fleetCargoBox = element("div", "uw2-action-box uw2-fleet-cargo-box");
        const fleetCargoHead = element("div", "uw2-info-head-row");
        fleetCargoHead.append(
          element("div", "uw2-pane-title", "全舰队积载汇总与行情"),
          element(
            "span",
            "uw2-pill",
            goodsList.length ? `共 ${goodsList.length} 种 · ${totalGoodsCount} 箱` : "无交易品",
          ),
        );
        fleetCargoBox.append(fleetCargoHead);

        if (!goodsList.length) {
          fleetCargoBox.append(element("div", "uw2-slot-sub", "全舰队当前未装载任何交易品。"));
        } else {
          const chipsBar = element("div", "uw2-cargo-chips-bar");
          for (const [g, amt] of goodsList) {
            const chip = document.createElement("button");
            chip.type = "button";
            chip.className = `uw2-cargo-chip ${g === selGoodId ? "selected" : ""}`;
            chip.append(
              element("span", "", dec(p.goods[g])),
              element("strong", "uw2-cargo-chip-amt", `×${amt}`),
            );
            chip.addEventListener("click", () => { selGoodId = g; render(); });
            chipsBar.append(chip);
          }
          fleetCargoBox.append(chipsBar);

          if (selGoodId !== null) {
            const activeGoodId = selGoodId;
            const shipBreakdown = perShip.get(activeGoodId) ?? [];
            if (shipBreakdown.length) {
              const distRow = element("div", "uw2-cargo-ship-chips");
              distRow.append(element("span", "uw2-kv-label", "分船分布"));
              for (const item of shipBreakdown) {
                distRow.append(element("span", "uw2-pill", `${item.shipName} ×${item.amt}`));
              }
              fleetCargoBox.append(distRow);
            }

            const bestPortName = m.port(cmd.bestPort(activeGoodId)).name;
            const hero = m.heroPerson();
            const remarks: { pid: number; text: string }[] = [];
            if (hero.skills & SkillFlag.ACCOUNTING) {
              remarks.push({ pid: m.globals.hero, text: c.messageString!(MessageId.GoodsBestPriceKnown, p.goods[activeGoodId], bestPortName) });
            } else {
              for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
                const cid = m.partyCrew(i);
                if (cid === GameConst.EMPTY_SLOT) continue;
                const cp = m.person(cid);
                if (cp.role !== 4) continue;
                const txt = (cp.skills & SkillFlag.ACCOUNTING)
                  ? c.messageString!(MessageId.GoodsBestPriceRemembered, p.goods[activeGoodId], bestPortName)
                  : c.messageString!(MessageId.GoodsBestPriceUnknown, p.goods[activeGoodId]);
                remarks.push({ pid: cid, text: txt });
              }
            }
            for (const rm of remarks) {
              const box = document.createElement("div");
              box.className = "uw2-fleet-quote-row";
              const img = document.createElement("img");
              img.className = "uw2-portrait-img uw2-fleet-quote-ava";
              void getPersonPortraitSrc(art, personPortrait(m.person(rm.pid)), { isGaiden: m.isGaiden, personId: rm.pid }).then(src => { if (src) img.src = src; });
              const txt = element("div", "uw2-fleet-quote-text", rm.text);
              box.append(img, txt);
              fleetCargoBox.append(box);
            }
            if (!remarks.length) {
              fleetCargoBox.append(element("div", "uw2-slot-sub", "暂无会计技能成员，无法推算最高价卖出港口。"));
            }
          }
        }
        right.append(fleetCargoBox);

        split.append(leftPane, right);
        root.append(split);
      };

      // ---- Tab 1: 人物（左侧带头像列表 + 右侧统一双栏人物卡与酬金设置） ----
      const renderPersonTab = (root: HTMLElement) => {
        const n = b.captainPool();
        const pids: number[] = [];
        for (let i = 0; i < n; i++) pids.push(c.persons[i] & 0xff);
        if (selPersonIdx >= pids.length) selPersonIdx = Math.max(0, pids.length - 1);

        const split = document.createElement("div");
        split.className = "uw2-split narrow-left uw2-talk-split";
        const leftPane = element("div", "uw2-pane");
        leftPane.append(element("div", "uw2-pane-title", "舰队人物"));
        const left = document.createElement("div");
        left.className = "uw2-list-col";
        const subByPid = new Map<number, HTMLElement>();
        const fmtSub = (pid: number) => {
          const pv = m.person(pid);
          const roleTxt = dec(b.T.crewRoles[pv.role]);
          return pid === m.globals.hero ? roleTxt : `${roleTxt} · 忠诚 ${pv.loyalty}`;
        };

        pids.forEach((pid, i) => {
          const pv = m.person(pid);
          const fullName = [dec(pv.givenName), dec(pv.familyName)].filter(Boolean).join("·");
          const { btn, subEl } = renderPersonListItem({
            name: fullName,
            sub: fmtSub(pid),
            portrait: getPersonPortraitSrc(art, personPortrait(pv), { isGaiden: m.isGaiden, personId: pid }),
            selected: i === selPersonIdx,
            onClick: () => { selPersonIdx = i; render(); },
          });
          subByPid.set(pid, subEl);
          left.appendChild(btn);
        });
        leftPane.append(left);

        const right = document.createElement("div");
        right.className = "uw2-pane";
        if (pids.length) {
          const pid = pids[selPersonIdx];
          const data = cmd.personInfo(pid, 1);
          if (data) {
            const card = document.createElement("div");
            card.className = "uw2-split uw2-talk-card";

            const leftCard = document.createElement("div");
            leftCard.className = "uw2-action-box";
            leftCard.append(renderPersonIdentityHead(getPersonPortraitSrc(art, data.personPortraitData, { isGaiden: m.isGaiden, personId: pid }), data.meta, data.headerLines, 17));

            const rightCard = document.createElement("div");
            rightCard.className = "uw2-action-box";
            rightCard.append(renderPersonStatGrid(data.stats));
            const { salaryValEl } = renderPersonDetailsCard(rightCard, data.meta, data.detailLines);

            if (pid !== m.globals.hero) {
              const wageBox = element("div", "uw2-skill-section uw2-person-wage-box");
              wageBox.append(element("div", "uw2-kv-label", "酬金设置"));
              const wageBody = element("div", "uw2-person-wage-body");
              wageBox.append(wageBody);
              mountMateWageForm(cmd, wageBody, pid, {
                showHead: false,
                onApplied: updatedPid => {
                  const sub = subByPid.get(updatedPid);
                  if (sub) sub.textContent = fmtSub(updatedPid);
                  if (salaryValEl) {
                    for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
                      if (m.partyCrew(i) === updatedPid) {
                        const unit = 10 * getPartySalaryUnit(m, i);
                        salaryValEl.textContent = data.meta
                          ? `${unit} 金币`
                          : c.messageString!(MessageId.PersonInfoSalary, unit);
                        break;
                      }
                    }
                  }
                },
              });
              leftCard.append(wageBox);
            } else {
              const H = m.heroInfo();
              const fameWrap = element("div", "uw2-skill-section");
              fameWrap.append(element("div", "uw2-kv-label", "声望"));
              const fameList = element("div", "uw2-kv-list");
              for (const [lbl, val] of [
                ["贸易声望", H.tradeFame],
                ["海盗声望", H.pirateFame],
                ["冒险声望", H.adventureFame],
              ] as const) {
                const row = element("div", "uw2-kv-row");
                row.append(element("span", "uw2-kv-label", lbl), element("span", "uw2-kv-val", String(val)));
                fameList.append(row);
              }
              fameWrap.append(fameList);
              leftCard.append(fameWrap);
            }

            card.append(leftCard, rightCard);
            right.append(card);
          }
        }
        split.append(leftPane, right);
        root.appendChild(split);
      };

      // ---- Tab 2: 发现物 ----
      const renderDiscoveryTab = (root: HTMLElement) => {
        const n = cmd.discList(0);
        const ids: number[] = [];
        for (let i = 0; i < n; i++) ids.push(c.persons[i] & 0xff);
        if (selDiscIdx >= ids.length) selDiscIdx = Math.max(0, ids.length - 1);

        const split = document.createElement("div");
        split.className = "uw2-split narrow-left";
        const left = document.createElement("div");
        left.className = "uw2-list-col";
        ids.forEach((id, i) => {
          const rec = colonyEntry(c, id);
          const btn = document.createElement("button");
          btn.className = `uw2-row-card ${i === selDiscIdx ? "selected" : ""}`;
          btn.textContent = rec.name;
          btn.addEventListener("click", () => { selDiscIdx = i; render(); });
          left.appendChild(btn);
        });

        const rightPane = document.createElement("div");
        rightPane.className = "uw2-pane";
        const right = document.createElement("div");
        right.className = "uw2-action-box";
        if (ids.length) {
          const id = ids[selDiscIdx];
          const disc = m.discovery(id);
          const imp = c.menuItems(MenuId.ITEM_GRADES);
          const rec = colonyEntry(c, id);
          const B = b.BG;

          const head = document.createElement("div");
          head.style.cssText = "display:flex;gap:16px;align-items:center;";
          const imgUrl = art?.discoveryUrl?.(rec.icon);
          if (imgUrl) {
            const img = document.createElement("img");
            img.src = imgUrl;
            img.style.cssText = "width:96px;height:96px;object-fit:contain;border-radius:8px;border:1px solid var(--uw2-gold);background:#141c2b;flex-shrink:0;";
            head.appendChild(img);
          }
          const meta = document.createElement("div");
          meta.style.cssText = "display:flex;flex-direction:column;gap:8px;min-width:0;";
          const tEl = document.createElement("div");
          tEl.style.cssText = "font-size:20px;font-weight:700;color:var(--uw2-ink);";
          tEl.textContent = rec.name;
          const tags = element("div", "uw2-meta-tags");
          tags.append(
            element("span", "uw2-pill is-gold", dec(B.discCats[disc.flags & DiscoveryFlag.KIND_MASK])),
            element("span", "uw2-pill", `重要度 · ${dec(imp[Math.trunc(disc.importance / 25)] ?? "")}`),
          );
          meta.append(tEl, tags);
          head.appendChild(meta);

          const descEl = document.createElement("div");
          descEl.style.cssText = "font-size:15px;line-height:1.75;color:var(--uw2-ink);margin-top:8px;padding-top:10px;border-top:1px solid rgba(154,119,56,0.28);";
          descEl.textContent = rec.description;

          right.append(head, descEl);
        }
        rightPane.appendChild(right);
        split.append(left, rightPane);
        root.appendChild(split);
      };

      // ---- Tab 3: 航海日志 ----
      const renderLogTab = (root: HTMLElement) => {
        const S = cmd.S;
        const entries: { date: string; text: string }[] = [];
        for (const e of collectTradeLogEntries(m)) {
          const w = e.dateWord;
          if (w === 0xffff) break;
          const d = Math.trunc(w / 31), mon = Math.trunc(d / 12);
          const date = c.printfString!(S.logDate, mon + 1501, d % 12 + 1, w % 31 + 1);
          const t = e.type;
          let text = c.composeText!((s: any) => {
            if (t === 0 || t === 1) s.message(t ? 0x16f : 0x16e, e.argU16(0), m.port(e.argU8(2)).name);
            else if (t === 2) {
              const m34 = c.menuItems(MenuId.BATTLE_FLEET_LABELS), m35 = c.menuItems(MenuId.BATTLE_OUTCOMES), v = e.argU16(0);
              const k = v >= 60 ? 0 : v % 10 === 0 ? 0 : v % 10 < 5 ? 1 : 2;
              s.message(MessageId.BattleJournalResult, p.nations[Math.trunc(v / 10)], m34[k], m35[e.argU16(2)]);
            } else if (t === 9) s.message(MessageId.PortDiscovered, m.port(e.argU8(0)).name);
            else if (t === 12) s.message(MessageId.TradePurchaseJournal, p.goods[e.argU16(0)], e.argI32HiLo(2), e.argU16(6));
          });
          if (!text && m.isGaiden) {
            text = formatGaidenLogEntry(c, m, e) ?? "";
          }
          entries.push({ date, text });
        }
        const list = document.createElement("div");
        list.className = "uw2-list-col";
        for (const e of [...entries].reverse()) {
          const card = document.createElement("div");
          card.className = "uw2-slot-card";
          const d = document.createElement("span");
          d.style.cssText = "font-weight:700;color:#8a5d17;white-space:nowrap;font-size:13px;";
          d.textContent = e.date;
          const tx = document.createElement("span");
          tx.style.cssText = "flex:1;font-size:14px;color:var(--uw2-ink);";
          tx.textContent = e.text;
          card.append(d, tx);
          list.appendChild(card);
        }
        root.appendChild(list);
      };

      render(false);
  });
}
