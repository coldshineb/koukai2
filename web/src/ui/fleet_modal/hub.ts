// ui/fleet_modal/hub.ts — 舰队总览窗口
import { MenuId, GameConst, ShipSlotFlag } from "../../model/flags.ts";
import { MessageId } from "../../text/message_ids.ts";
import { heroOrDockSlot, personPortrait, partyMembers } from "../../model/world_helpers.ts";
import { FleetStaging } from "../../game/fleet_staging.ts";
import { cleanText } from "../../text/text_util.ts";
import { createDomModal, runDomYesNo, createSegGroup } from "../modal_base/modal.ts";
import { createScrollMemory, getPersonPortraitSrc } from "../modal_base/stack.ts";
import { syncTabButtons } from "../modal_base/navigation.ts";
import { findEditableTarget } from "../edit_context_menu.ts";
import { mountDomFormation } from "../belongings_modal.ts";
import { makeEl, mountDomRations, makeBtn, mountFleetCargoEditor } from "./cargo.ts";

const FLEET_HUB_TABS = ["舰船整备", "舰队统筹"] as const;
const CREW_POSTS = ["助手", "会计", "水手长"] as const;
const FORMATION_TITLE = "队形变更";

// ============================================================================
// 3. 舰队经营面板（舰船整备：船长/水手比例/积载分配；舰队统筹：队形/粮食分配/人事变更）
// ============================================================================
export const FLEET_HUB_TAB = {
  SHIPS: 0,
  FLEET: 1,
} as const;

export function runDomFleetHub(cmd: any, initialTab = 0): Promise<void> {
  const c = cmd.c, m = cmd.st.model, b = cmd.b, { art } = c;
  const dec = (bts: string) => cleanText(bts);
  const m1b = c.menuItems(MenuId.FLEET_MANAGEMENT).slice(0, 6).map(dec);
  const tabLabels = [...FLEET_HUB_TABS];
  const statLabels = c.menuItems(MenuId.SHIP_STAT_LABELS).slice(0, 7).map(dec);
  const roleLabels = [...CREW_POSTS];

  return new Promise(resolve => {
    const hasShips = () => b.fleetSlots().length > 0;
    const isTabDisabled = (idx: number) => idx !== FLEET_HUB_TAB.FLEET && !hasShips();
    let activeTab = typeof initialTab === "number" && initialTab >= 0 && initialTab < tabLabels.length
      ? initialTab
      : (hasShips() ? FLEET_HUB_TAB.SHIPS : FLEET_HUB_TAB.FLEET);
    let selShipIdx = 0;
    let pool = 0;
    let poolMorale = 0;
    let toastMsg = "";
    const tempLg = new Array<number | null>(9).fill(null);
    const tempLa = new Array<number>(9).fill(0);
    let closing = false;
    const hasTempLeft = () => tempLg.some((g, i) => g !== null && tempLa[i] > 0);
    const staging = new FleetStaging(cmd.st, kind => b.LO?.gunWeight?.[kind] ?? 0);
    const afterTransfer = () => staging.settle(pool > 0, hasTempLeft());

    const tryClose = async () => {
      if (closing) return;
      if (b.fleetSlots().length > 0) {
        let heroCap = false;
        for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
          if ((heroOrDockSlot(m, i).flags & ShipSlotFlag.STATE_MASK) === ShipSlotFlag.ACTIVE && m.crewSlot(i).captain === m.globals.hero) { heroCap = true; break; }
        }
        if (!heroCap) { toastMsg = c.messageString!(MessageId.HeroHasNoCommandShip); render(); return; }
      }
      if (pool > 0) {
        closing = true;
        const dismiss = await runDomYesNo(
          `尚有 ${pool} 名待命水手未分配至舰船，离开后将被解雇。\n确定解雇剩余水手并关闭吗？`,
          "解雇并关闭",
          "返回分配",
        );
        closing = false;
        if (!dismiss) { activeTab = FLEET_HUB_TAB.SHIPS; render(); return; }
      }
      if (hasTempLeft()) {
        closing = true;
        const discard = await runDomYesNo(
          "积载暂存区尚有未装回船只的物资，未装入部分将被放弃。\n确定放弃剩余物资并关闭吗？",
          "放弃剩余",
          "返回分配",
        );
        closing = false;
        if (!discard) { activeTab = FLEET_HUB_TAB.SHIPS; render(); return; }
        c.shell?.showToast?.("已放弃暂存区剩余物资");
      }
      // 两个确认都结束才提交；在第二步返回不应悄悄解雇水手。
      if (pool) c.shell?.showToast?.(`已解雇 ${pool} 名待命水手`);
      staging.settle(false, false);
      h.close();
      resolve();
    };

    const h = createDomModal({
      title: "经营",
      size: "wide",
      cancelable: false,
    });
    h.modal.classList.add("uw2-fleet-modal");
    h.body.classList.add("uw2-fleet-body");

    const poolPill = document.createElement("span");
    poolPill.className = "uw2-pill";
    const closeBtn = document.createElement("button");
    closeBtn.className = "uw2-btn";
    closeBtn.textContent = "关闭";
    closeBtn.addEventListener("click", tryClose);
    h.headerRight.append(poolPill, closeBtn);

    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); tryClose(); }
    };
    window.addEventListener("keydown", onEsc);
    h.backdrop.addEventListener("contextmenu", e => {
      if (findEditableTarget(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      tryClose();
    });
    const origClose = h.close;
    h.close = () => { window.removeEventListener("keydown", onEsc); origClose(); };

    const toolbar = document.createElement("div");
    toolbar.className = "uw2-modal-toolbar";
    h.modal.insertBefore(toolbar, h.body);

    const footer = document.createElement("div");
    footer.className = "uw2-modal-footer uw2-fleet-footer";
    const toastEl = makeEl("span", "uw2-fleet-toast");
    footer.appendChild(toastEl);
    h.modal.appendChild(footer);

    const scanPosts = () => {
      const posts = [GameConst.EMPTY_SLOT, GameConst.EMPTY_SLOT, GameConst.EMPTY_SLOT];
      for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
        const n = m.partyCrew(i);
        if (n === null) continue;
        const r = m.person(n).role;
        if (r >= 3 && r <= 5) posts[r - 3] = n;
      }
      return posts;
    };

    const getShips = () => {
      const fleet = b.fleetSlots(), n = fleet.length, out = [];
      for (let i = 0; i < n; i++) {
        const slot = fleet[i], slotView = heroOrDockSlot(m, slot), cs = m.crewSlot(slot);
        const capId = cs.captain;
        if (capId & GameConst.DOCKED_CAPTAIN) continue;
        const ship = m.ship(slotView.ship);
        out.push({
          slot, name: dec(ship.name), typeId: ship.type, capId,
          capName: dec(m.person(capId).givenName),
          crew: slotView.crew, maxCrew: ship.maxCrew,
          dur: slotView.durability, maxDur: slotView.maxDurability,
          turn: slotView.turn, prop: slotView.propulsion,
          used: b.cargoUsed(slot), maxCargo: ship.maxCargo,
          speed: (b.shipSpeed(slot) + 1) >> 1,
          navR: cs.navRatio, lookR: cs.lookRatio,
        });
      }
      return out;
    };

    const adjustSailors = (slot: number, delta: number) => {
      const cs = m.crewSlot(slot), slotView = heroOrDockSlot(m, slot);
      const ship = m.ship(slotView.ship);
      const cur = slotView.crew, maxCrew = ship.maxCrew, mor = cs.morale;
      const next = Math.max(0, Math.min(cur + delta, Math.min(cur + pool, maxCrew)));
      if (next === cur) return;
      staging.track(slot, "crew");
      slotView.crew = next;
      // 士气跟随水手：只混合接收方，部分调出不改变留下水手的士气。
      if (next < cur) {
        const count = cur - next;
        poolMorale = Math.trunc((poolMorale * pool + mor * count) / (pool + count));
        pool += count;
        if (!next) cs.morale = 0;
      } else {
        const count = next - cur;
        cs.morale = Math.trunc((mor * cur + poolMorale * count) / next);
        pool -= count;
        if (!pool) poolMorale = 0;
      }
      cs.loadTotal = b.loadTotal(slot);
      afterTransfer();
      render();
    };

    const stepRatio = (slot: number, r: number, times = 1) => {
      const cs = m.crewSlot(slot);
      for (let k = 0; k < times; k++) {
        const a = cs.navRatio, b9 = cs.lookRatio, rest = 100 - a - b9;
        if (r <= 1) { const t = [b9, a, rest]; cmd.ratioStep(r, t); cs.navRatio = t[1]; cs.lookRatio = t[0]; }
        else if (r <= 3) { const t = [a, rest, b9]; cmd.ratioStep(r, t); cs.navRatio = t[0]; cs.lookRatio = t[2]; }
        else { const t = [rest, b9, a]; cmd.ratioStep(r, t); cs.navRatio = t[2]; cs.lookRatio = t[1]; }
      }
      render();
    };

    const scrollMem = createScrollMemory(h.body);
    let resetCargoScroll = false;

    const render = (keepScroll = true) => {
      if (isTabDisabled(activeTab)) activeTab = FLEET_HUB_TAB.FLEET;
      h.modal.classList.toggle("is-macro", activeTab === FLEET_HUB_TAB.FLEET);
      poolPill.style.display = pool > 0 ? "inline-flex" : "none";
      poolPill.textContent = `${dec(cmd.S.slRest)}: ${pool}`;
      toastEl.textContent = toastMsg;

      syncTabButtons(
        toolbar,
        tabLabels.map((lb: string, i: number) => ({
          key: i,
          label: lb,
          active: i === activeTab,
          disabled: isTabDisabled(i),
          onClick: () => { activeTab = i; render(); },
        })),
      );

      const ships = getShips();
      if (selShipIdx >= ships.length) selShipIdx = Math.max(0, ships.length - 1);
      const curShip = ships[selShipIdx];
      const resetCargo = resetCargoScroll;
      resetCargoScroll = false;

      scrollMem.run(`tab:${activeTab}`, () => {
        h.body.innerHTML = "";

        // ---- Tab 1: 舰队统筹（上：左队形变更 + 右人事变更横向名片；下：通栏双卡粮食分配） ----
        if (activeTab === FLEET_HUB_TAB.FLEET) {
          const macro = makeEl("div", "uw2-fleet-macro-grid");
          const topRow = makeEl("div", "uw2-fleet-macro-top");

          const formCard = makeEl("div", "uw2-action-box uw2-fleet-section-box uw2-formation-card");
          const formHead = makeEl("div", "uw2-info-head-row");
          formHead.append(
            makeEl("div", "uw2-pane-title", FORMATION_TITLE),
            makeEl("span", "uw2-pill", ships.length ? `${ships.length} 艘` : "0 艘"),
          );
          formCard.append(formHead);
          if (!hasShips()) {
            formCard.append(makeEl("div", "uw2-empty", "当前暂无在役舰船，无法调整队形。"));
          } else if (staging.pinsSlots) {
            formCard.append(makeEl("div", "uw2-empty", "请先完成当前舰船调配，再调整队形。"));
          } else {
            const formHost = makeEl("div", "uw2-formation-host");
            const formActions = makeEl("div", "uw2-dialog-actions uw2-formation-actions");
            formCard.append(formHost, formActions);
            mountDomFormation(cmd, formHost, formActions);
          }

          const postsCard = makeEl("div", "uw2-action-box uw2-fleet-section-box uw2-fleet-posts-card");
          const postsHead = makeEl("div", "uw2-info-head-row");
          postsHead.append(
            makeEl("div", "uw2-pane-title", "人事变更"),
            makeEl("span", "uw2-pill", `在籍 ${partyMembers(m).length} 人`),
          );
          postsCard.append(postsHead);

          const posts = scanPosts();
          const postsGrid = makeEl("div", "uw2-fleet-posts-grid");
          for (let k = 0; k < 3; k++) {
            const pid = posts[k];
            const card = document.createElement("button");
            card.type = "button";
            card.className = "uw2-pers-card uw2-fleet-post-card";
            const img = document.createElement("img");
            img.className = "uw2-portrait-img uw2-fleet-post-ava";
            const metaBox = makeEl("div", "uw2-fleet-post-meta");
            const roleEl = makeEl("div", "uw2-pers-tag", roleLabels[k]);
            const nameEl = makeEl("div", "uw2-fleet-post-name");
            if (pid !== GameConst.EMPTY_SLOT) {
              const p = m.person(pid);
              nameEl.textContent = dec(p.givenName);
              void getPersonPortraitSrc(art, personPortrait(p), { isGaiden: m.isGaiden, personId: pid }).then(src => { if (src) img.src = src; });
            } else {
              nameEl.textContent = "----";
            }
            metaBox.append(roleEl, nameEl);
            const chev = makeEl("span", "uw2-fleet-post-chev", "更换 ›");
            card.append(img, metaBox, chev);
            card.addEventListener("click", async () => {
              if (!partyMembers(m).length) { toastMsg = c.messageString!(MessageId.NoCompanions); render(); return; }
              toastMsg = "";
              cmd.posts = scanPosts();
              await cmd.setPost(k);
              render();
            });
            postsGrid.append(card);
          }
          postsCard.append(postsGrid);

          topRow.append(formCard, postsCard);

          const rationCard = makeEl("div", "uw2-action-box uw2-fleet-section-box uw2-fleet-ration-box");
          const rationHead = makeEl("div", "uw2-info-head-row");
          rationHead.append(makeEl("div", "uw2-pane-title", "粮食分配"));
          if (!hasShips()) {
            rationCard.append(rationHead, makeEl("div", "uw2-empty", "当前暂无在役舰船，无法设置配给。"));
          } else {
            const rationMeta = makeEl("div", "uw2-fleet-ration-meta");
            rationHead.append(rationMeta);
            rationCard.append(rationHead);
            mountDomRations(cmd, rationCard, rationMeta);
          }

          macro.append(topRow, rationCard);
          h.body.appendChild(macro);
          return;
        }

        // ---- Tab 0: 舰船整备（左：船只列表 + 全舰队总览；右：船况与水手并排 + 紧凑积载分配） ----
        const split = makeEl("div", "uw2-split narrow-left uw2-fleet-ships-split");

        const leftPane = makeEl("div", "uw2-pane uw2-fleet-left-pane");
        const leftHead = makeEl("div", "uw2-pane-title-split");
        leftHead.append(makeEl("div", "uw2-pane-title", `舰队船只 (${ships.length})`));
        leftPane.append(leftHead);

        const left = makeEl("div", "uw2-list-col uw2-fleet-ship-list");
        const leftCardMeta: { slot: number; maxCargo: number; cargoEl: HTMLElement }[] = [];
        ships.forEach((s, i) => {
          const row = document.createElement("button");
          row.type = "button";
          row.className = `uw2-row-card uw2-fleet-ship-row ${i === selShipIdx ? "selected" : ""}`;

          const metaLeft = makeEl("div", "uw2-row-card-text");
          const titleLine = makeEl("div", "uw2-row-card-main");
          titleLine.append(makeEl("span", "uw2-slot-title", s.name));
          if (i === 0) titleLine.append(makeEl("span", "uw2-pill is-gold", "旗舰"));
          metaLeft.append(titleLine, makeEl("div", "uw2-slot-sub", s.capName));

          const metaRight = makeEl("div", "uw2-row-card-meta");
          const crewEl = makeEl("div", "uw2-fleet-row-cap", `水手 ${s.crew}/${s.maxCrew} · ${s.speed} 节`);
          const free = Math.max(0, s.maxCargo - s.used);
          const cargoEl = makeEl("div", "uw2-slot-sub", `空余 ${free} (${s.used}/${s.maxCargo})`);
          metaRight.append(crewEl, cargoEl);

          row.append(metaLeft, metaRight);
          row.addEventListener("click", () => {
            if (selShipIdx === i) return;
            selShipIdx = i;
            resetCargoScroll = true;
            render();
          });
          left.append(row);
          leftCardMeta.push({ slot: s.slot, maxCargo: s.maxCargo, cargoEl });
        });

        // 左下角固定全舰队整备总览卡片
        const sumCard = makeEl("div", "uw2-action-box uw2-fleet-left-summary");
        const sumHead = makeEl("div", "uw2-info-head-row");
        sumHead.append(makeEl("div", "uw2-pane-title", "舰队整备总览"));
        if (pool > 0) sumHead.append(makeEl("span", "uw2-pill is-gold", `${dec(cmd.S.slRest)} ${pool}`));
        sumCard.append(sumHead);

        const totalCrew = ships.reduce((acc, s) => acc + s.crew, 0);
        const totalMaxCrew = ships.reduce((acc, s) => acc + s.maxCrew, 0);
        const minSpeed = ships.length ? Math.min(...ships.map(s => s.speed)) : 0;

        const leftKpiGrid = makeEl("div", "uw2-fleet-left-kpi-grid");
        const mkKpi = (label: string, val = "", valCls = "uw2-fleet-left-kpi-val") => {
          const box = makeEl("div", "uw2-fleet-left-kpi");
          const lEl = makeEl("span", "uw2-fleet-left-kpi-lbl", label);
          const vEl = makeEl("span", valCls, val);
          box.append(lEl, vEl);
          leftKpiGrid.append(box);
          return vEl;
        };
        mkKpi("水手总计", `${totalCrew} / ${totalMaxCrew}`);
        const totalFreeValEl = mkKpi("总空余舱");
        mkKpi("舰队航速", `${minSpeed} 节`);
        const stagingValEl = mkKpi("跨船暂存");

        const syncLeftSummary = () => {
          let totFree = 0, totMax = 0;
          for (const s of ships) {
            const used = b.cargoUsed(s.slot);
            totMax += s.maxCargo;
            totFree += Math.max(0, s.maxCargo - used);
          }
          totalFreeValEl.textContent = `${totFree} / ${totMax}`;
          let stagingKinds = 0, stagingUnits = 0;
          for (let i = 0; i < tempLg.length; i++) {
            if (tempLg[i] !== null && tempLa[i] > 0) {
              stagingKinds++;
              stagingUnits += tempLa[i];
            }
          }
          if (stagingKinds > 0) {
            stagingValEl.textContent = `${stagingKinds} 种 · ${stagingUnits}`;
            stagingValEl.className = "uw2-fleet-left-kpi-val is-gold";
          } else {
            stagingValEl.textContent = "空";
            stagingValEl.className = "uw2-fleet-left-kpi-val is-ok";
          }
        };
        syncLeftSummary();

        sumCard.append(leftKpiGrid);
        leftPane.append(left, sumCard);

        const right = makeEl("div", "uw2-pane uw2-fleet-right-pane");
        if (curShip) {
          // 1. 顶部一体化船况与水手配置卡（彻底不套娃、两列紧凑排版）
          const heroCard = makeEl("div", "uw2-action-box uw2-fleet-hero-card");
          const head = makeEl("div", "uw2-fleet-ship-head");
          const shipUrl = art?.shipUrl?.(curShip.typeId);
          if (shipUrl) {
            const img = document.createElement("img");
            img.src = shipUrl;
            img.className = "uw2-fleet-ship-art";
            head.append(img);
          }
          const meta = makeEl("div", "uw2-fleet-ship-meta");
          const shipTitleRow = makeEl("div", "uw2-row-card-main");
          shipTitleRow.append(makeEl("span", "uw2-fleet-ship-name", curShip.name));
          if (selShipIdx === 0) shipTitleRow.append(makeEl("span", "uw2-pill is-gold", "旗舰"));
          meta.append(shipTitleRow, makeEl("div", "uw2-slot-sub", `船长 · ${curShip.capName} · 航速 ${curShip.speed} 节`));

          const btns = makeEl("div", "uw2-fleet-ship-actions");
          const capBtn = makeBtn(m1b[0] || "变更船长", async () => {
            toastMsg = "";
            const pool = b.heroAndCrew();
            const s = await b.listSel().select(0x89, pool, `选派「${curShip.name}」船长`);
            if (s !== -1) { cmd.setCaptain(curShip.slot, pool[s]); render(); }
          }, "uw2-btn uw2-btn-sm");
          const scrapBtn = makeBtn(m1b[4] || "报废", async () => {
            if (staging.pinsSlots || staging.holds(curShip.slot)) return;
            toastMsg = "";
            await cmd.scrapShip(curShip.slot);
            for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
              const slotView = heroOrDockSlot(m, i);
              if ((slotView.flags & ShipSlotFlag.STATE_MASK) === ShipSlotFlag.ACTIVE && m.crewSlot(i).captain === GameConst.EMPTY_SLOT) slotView.flags = 0;
            }
            render();
          }, "uw2-btn uw2-btn-sm uw2-btn-danger");
          const syncScrap = () => {
            const pending = staging.pinsSlots || staging.holds(curShip.slot);
            scrapBtn.disabled = pending || ships.length <= 1 || curShip.capId === m.globals.hero;
            scrapBtn.title = pending ? "请先完成水手和积载分配，再报废此船。" : "";
          };
          syncScrap();
          btns.append(capBtn, scrapBtn);
          head.append(meta, btns);

          const prepCols = makeEl("div", "uw2-fleet-prep-cols");

          // 左列：船体与载况 4 项单行细条（移除与右侧重复的水手行）
          const statsCol = makeEl("div", "uw2-fleet-stats-col");
          statsCol.append(makeEl("div", "uw2-kv-label", "船体与载况"));
          const statList = makeEl("div", "uw2-fleet-stat-list");
          let cargoValEl: HTMLElement | null = null;
          let cargoFillEl: HTMLElement | null = null;
          const statSpecs: Array<{ label: string; val: number; max: number; isCargo?: boolean }> = [
            { label: statLabels[0] || "耐久", val: curShip.dur, max: curShip.maxDur || 100 },
            { label: statLabels[1] || "转向", val: curShip.turn, max: 100 },
            { label: statLabels[2] || "推进", val: curShip.prop, max: 100 },
            { label: statLabels[5] || "积载", val: curShip.used, max: curShip.maxCargo || 1, isCargo: true },
          ];
          for (const st of statSpecs) {
            const sRow = makeEl("div", "uw2-fleet-stat-row");
            sRow.append(makeEl("span", "uw2-fleet-stat-lbl", st.label));
            const track = makeEl("div", "uw2-bar-track");
            const fill = makeEl("div", "uw2-bar-fill");
            fill.style.width = `${Math.min(100, Math.round((st.val / (st.max || 1)) * 100))}%`;
            track.append(fill);
            const valEl = makeEl("span", "uw2-fleet-stat-val", `${st.val}/${st.max}`);
            sRow.append(track, valEl);
            statList.append(sRow);
            if (st.isCargo) {
              cargoValEl = valEl;
              cargoFillEl = fill;
            }
          }
          statsCol.append(statList);

          // 右列：水手人数连体分段条 + 3 行无框比例配置
          const crewCol = makeEl("div", "uw2-fleet-crew-col");
          const crewTop = makeEl("div", "uw2-fleet-crew-top");
          const crewTitleGroup = makeEl("div", "uw2-row-card-main");
          crewTitleGroup.append(makeEl("div", "uw2-kv-label", `${m1b[2] || "水手分配"} (${curShip.crew}/${curShip.maxCrew})`));
          if (pool > 0) crewTitleGroup.append(makeEl("span", "uw2-pill is-gold", `${dec(cmd.S.slRest)} ${pool}`));
          const { root: crewSeg } = createSegGroup([
            { label: "-10", disabled: curShip.crew <= 0, onClick: () => adjustSailors(curShip.slot, -10) },
            { label: "-1", disabled: curShip.crew <= 0, onClick: () => adjustSailors(curShip.slot, -1) },
            { label: "+1", disabled: pool <= 0 || curShip.crew >= curShip.maxCrew, onClick: () => adjustSailors(curShip.slot, 1) },
            { label: "+10", disabled: pool <= 0 || curShip.crew >= curShip.maxCrew, onClick: () => adjustSailors(curShip.slot, 10) },
          ]);
          crewTop.append(crewTitleGroup, crewSeg);

          const ratioList = makeEl("div", "uw2-fleet-ratio-list");
          const drvPeople = Math.trunc((curShip.lookR * curShip.crew) / 100);
          const watchPeople = Math.trunc((curShip.navR * curShip.crew) / 100);
          const deckPct = Math.max(0, 100 - curShip.navR - curShip.lookR);
          const deckPeople = Math.max(0, curShip.crew - drvPeople - watchPeople);
          for (const [lb, pct, people, da, ia] of [
            [dec(cmd.S.rDrive), curShip.lookR, drvPeople, 0, 1],
            [dec(cmd.S.rWatch), curShip.navR, watchPeople, 2, 3],
            [dec(cmd.S.rDeck), deckPct, deckPeople, 4, 5],
          ] as [string, number, number, number, number][]) {
            const rRow = makeEl("div", "uw2-fleet-ratio-row");
            const lbl = makeEl("span", "uw2-fleet-ratio-lbl", lb);
            const meter = makeEl("div", "uw2-fleet-ratio-meter");
            const val = makeEl("span", "uw2-fleet-ratio-val", `${people}人 (${pct}%)`);
            const mTrack = makeEl("div", "uw2-bar-track");
            const mFill = makeEl("div", "uw2-bar-fill");
            mFill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
            mTrack.append(mFill);
            meter.append(val, mTrack);

            const { root: ctrl } = createSegGroup([
              { label: "-5", disabled: pct <= 0, onClick: () => stepRatio(curShip.slot, da, 5) },
              { label: "-", disabled: pct <= 0, onClick: () => stepRatio(curShip.slot, da, 1) },
              { label: "+", disabled: pct >= 100, onClick: () => stepRatio(curShip.slot, ia, 1) },
              { label: "+5", disabled: pct >= 100, onClick: () => stepRatio(curShip.slot, ia, 5) },
            ], "uw2-fleet-ratio-btns");
            rRow.append(lbl, meter, ctrl);
            ratioList.append(rRow);
          }
          crewCol.append(crewTop, ratioList);

          prepCols.append(statsCol, crewCol);
          heroCard.append(head, prepCols);

          // 2. 积载分配卡（唯一可能发生内部列表滚动的独立区域）
          const cargoCard = makeEl("div", "uw2-action-box uw2-fleet-cargo-card");
          mountFleetCargoEditor({
            b,
            m,
            lg: tempLg,
            la: tempLa,
            shipSlot: curShip.slot,
            container: cargoCard,
            beforeTransfer: slot => staging.track(slot, "cargo"),
            afterTransfer,
            onAutoFillDone: () => {
              render();
              return true;
            },
            onMutate: () => {
              syncScrap();
              for (const lc of leftCardMeta) {
                const used = b.cargoUsed(lc.slot);
                const free = Math.max(0, lc.maxCargo - used);
                lc.cargoEl.textContent = `空余 ${free} (${used}/${lc.maxCargo})`;
              }
              syncLeftSummary();
              const curMax = curShip.maxCargo || 1;
              const curUsed = b.cargoUsed(curShip.slot);
              if (cargoValEl) cargoValEl.textContent = `${curUsed}/${curShip.maxCargo}`;
              if (cargoFillEl) cargoFillEl.style.width = `${Math.min(100, Math.round((curUsed / curMax) * 100))}%`;
            },
          });

          right.append(heroCard, cargoCard);
        }

        split.append(leftPane, right);
        h.body.appendChild(split);
      }, { keep: keepScroll, resetSelectors: resetCargo ? ["[data-uw2-scroll]"] : undefined });
    };

    render(false);
  });
}
