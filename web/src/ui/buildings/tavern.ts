// ui/buildings/tavern.ts — 酒馆一体化工作台
import { GameConst } from "../../model/flags.ts";
import { barmaidByAddr, heroOrDockSlot, personRawBytes } from "../../model/world_helpers.ts";
import { domS16 } from "../../domain/economy.ts";
import { ListSelect } from "../dos/listsel.ts";
import { captureConsoleText, decodeCleanCstr } from "../text_util.ts";
import { createScrollMemory, createSegGroup, getBuildingArtUrl, syncTabButtons } from "../modal_base.ts";
import type { Buildings } from "../../scenes/buildings.ts";
import type { PrintfArg } from "../dos/printf.ts";
import { UI_STR } from "../strings.ts";
import {
  capMsg, createTalkSplit, createWorkbenchShell, fmtMoneyPill, plUmin,
  renderTalkCard, renderTalkCardHead, renderTalkSplit, talkCardData,
} from "./shared.ts";
// ============================================================================
// 7. 酒馆面板 (Tavern)
// ============================================================================
export async function runDomTavernWorkbench(b: Buildings, drinkNameBytes: Uint8Array, onGamble: () => Promise<unknown>): Promise<void> {
  const c = b.c, m = b.st.model, codec = c.codec, art = c.art;
  const portName = decodeCleanCstr(codec, m.port(b.port).nameBytes);
  const tabLabels = [...UI_STR.tavernTabs];
  const drinkName = decodeCleanCstr(codec, drinkNameBytes);
  const k = m.portEconomy(b.port).liquor;
  const drinkPrice = b.T.liquorPrice[k];
  const initGreet = capMsg(c, 0x12, drinkNameBytes);

  let tab = 2;
  if (b.fleetShips() && !(m.globals.dailyFlags & 1)) tab = 0;
  let rounds = 1;
  let notice = initGreet;
  let chatPid = -1;
  let chatGreetingPid = -1;
  let chatGreeting = "";
  const hireAdds = new Map<number, number>();
  const dismissSubs = new Map<number, number>();
  const scrollMem = createScrollMemory();
  const barmaid = createBarmaidWorkbench(b);

  for (;;) {
    let pending: null | { kind: "drink" | "talk" | "gamble"; arg?: number; action?: string } = null;

    await new Promise<void>(resolve => {
      let settled = false;

      const done = () => {
        if (settled) return;
        settled = true;
        scrollMem.save();
        shell.h.close();
        resolve();
      };

      const shell = createWorkbenchShell(
        `${portName} · 酒馆`, b.money, done, getBuildingArtUrl(c, 1, b.p),
        () => tab === 4 && barmaid.cancelSurvey(render),
      );
      scrollMem.attach(shell.h.body);

      const renderCrewAllocator = (isHire: boolean, hiredToday: boolean) => {
        const nShips = b.fleetShips();
        const ships = Array.from({ length: nShips }, (_, i) => {
          const slot = c.persons![i] & 0xff;
          const slotView = heroOrDockSlot(m, slot);
          const cs = m.crewSlot(slot);
          const ship = m.ship(slotView.ship);
          const stype = m.shipType(ship.type);
          const cap = decodeCleanCstr(codec, m.person(cs.captain).givenNameBytes);
          return { slot, slotView, cs, ship, stype, cap, cur: slotView.crew, room: Math.max(0, ship.maxCrew - slotView.crew) };
        });

        const eco0 = m.portEconomy(b.port).commerce;
        const A = b.tvA;
        const apps = Math.trunc(((A * eco0) >>> 0) / 500) & 0xffff;
        const rank = m.heroInfo().rank;
        const si = plUmin(((rank + 1) * A) & 0xffff, apps);
        const wage = Math.trunc(eco0 / 20) + 5;
        const totalRoom = ships.reduce((acc, s) => acc + s.room, 0);
        const byMoney = Math.floor(b.money / wage);
        const lim = isHire && !hiredToday && b.money >= 10 ? Math.min(byMoney, si, totalRoom) : 0;

        const draftMap = isHire ? hireAdds : dismissSubs;
        let running = 0;
        for (const s of ships) {
          const rawMax = isHire ? Math.max(0, Math.min(s.room, lim - running)) : s.cur;
          const clamped = Math.max(0, Math.min(rawMax, Math.trunc(draftMap.get(s.slot) || 0)));
          if (clamped > 0) draftMap.set(s.slot, clamped);
          else draftMap.delete(s.slot);
          running += clamped;
        }

        const wrap = document.createElement("div");
        wrap.className = "uw2-pane";

        const headBox = document.createElement("div");
        headBox.className = "uw2-action-box";

        if (isHire && !hiredToday) {
          const msgEl = document.createElement("div");
          msgEl.className = "uw2-speech-box";
          if (totalRoom === 0) msgEl.textContent = capMsg(c, 0x1d);
          else if (b.money < 10) msgEl.textContent = capMsg(c, 0x1e);
          else {
            const countLine = capMsg(c, si >= 0x14 ? 0x79 : si > 0 ? 0x7a : 0x7b, si);
            const warn = A < 0x1e ? `${capMsg(c, 0x1f)} ` : "";
            msgEl.textContent = `${warn}${countLine} ${capMsg(c, 0x7c, wage)} ${capMsg(c, 0x7d, lim)}`.trim();
          }
          headBox.appendChild(msgEl);
        }

        const summaryBar = document.createElement("div");
        summaryBar.style.cssText = "display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:space-between;";
        const totalBadge = document.createElement("span");
        totalBadge.style.cssText = "font-size:14px;font-weight:700;color:var(--uw2-ink);";
        const btnBar = document.createElement("div");
        btnBar.style.cssText = "display:flex;align-items:center;gap:8px;margin-left:auto;";

        const quickSeg = createSegGroup([
          ...(isHire ? [{ label: "最大", disabled: lim <= 0, onClick: () => {} }] : []),
          { label: "0", onClick: () => {} },
        ]);
        const fillAllBtn = isHire ? quickSeg.buttons[0] : document.createElement("button");
        const clearBtn = isHire ? quickSeg.buttons[1] : quickSeg.buttons[0];

        const commitBtn = document.createElement("button");
        commitBtn.className = "uw2-btn uw2-btn-primary";
        commitBtn.textContent = tabLabels[isHire ? 0 : 1] || (isHire ? "水手雇用" : "水手解雇");

        btnBar.append(quickSeg.root, commitBtn);
        summaryBar.append(totalBadge, btnBar);
        headBox.appendChild(summaryBar);
        wrap.appendChild(headBox);

        const list = document.createElement("div");
        list.className = "uw2-list-col";

        const rowSyncs: (() => void)[] = [];
        const getTotalSelected = () => ships.reduce((acc, s) => acc + (draftMap.get(s.slot) || 0), 0);
        const syncAll = () => {
          const total = getTotalSelected();
          totalBadge.textContent = isHire
            ? `+${total}（${(total * wage).toLocaleString()}）`
            : `-${total}`;
          clearBtn.disabled = total <= 0;
          commitBtn.disabled = total <= 0 || (isHire && lim <= 0);
          rowSyncs.forEach(fn => fn());
        };

        for (const s of ships) {
          const rowMax = isHire ? Math.min(s.room, lim) : s.cur;
          const card = document.createElement("div");
          card.className = "uw2-slot-card";
          card.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;";

          const leftInfo = document.createElement("div");
          leftInfo.style.cssText = "display:flex;align-items:center;gap:10px;min-width:240px;flex:1;";
          const shipImgUrl = art?.shipUrl?.(s.ship.type);
          if (shipImgUrl) {
            const img = document.createElement("img");
            img.src = shipImgUrl;
            img.style.cssText = "width:56px;height:42px;object-fit:cover;border-radius:6px;border:1px solid rgba(154,119,56,0.35);background:#1b2a40;flex-shrink:0;";
            leftInfo.appendChild(img);
          }
          const txt = document.createElement("div");
          txt.style.cssText = "display:flex;flex-direction:column;gap:2px;";
          const titleLine = document.createElement("div");
          titleLine.style.cssText = "font-weight:700;font-size:14px;color:var(--uw2-ink);";
          titleLine.textContent = `${decodeCleanCstr(codec, s.ship.nameBytes)}（船长 ${s.cap}）`;
          const metaLine = document.createElement("div");
          metaLine.style.cssText = "font-size:12px;color:var(--uw2-ink-muted);";
          txt.append(titleLine, metaLine);
          leftInfo.appendChild(txt);

          const ctrl = document.createElement("div");
          ctrl.className = "uw2-step-row";
          ctrl.style.flexWrap = "nowrap";

          const slider = document.createElement("input");
          slider.type = "range";
          slider.className = "uw2-slider";
          slider.min = "0";
          slider.max = String(rowMax);
          slider.value = String(draftMap.get(s.slot) || 0);
          slider.style.width = "120px";
          slider.disabled = rowMax <= 0;

          const deltaBadge = document.createElement("span");
          deltaBadge.style.cssText = "min-width:46px;text-align:right;font-weight:700;font-size:13px;font-variant-numeric:tabular-nums;";

          const setSlotDelta = (desired: number) => {
            const curTotal = getTotalSelected();
            const prevVal = draftMap.get(s.slot) || 0;
            const avail = isHire ? Math.min(s.room, Math.max(0, lim - (curTotal - prevVal))) : s.cur;
            const nextVal = Math.max(0, Math.min(avail, Math.trunc(desired) || 0));
            if (nextVal > 0) draftMap.set(s.slot, nextVal);
            else draftMap.delete(s.slot);
            syncAll();
          };

          slider.addEventListener("input", () => setSlotDelta(Number(slider.value)));

          const rowSeg = createSegGroup([
            { label: "-5", onClick: () => setSlotDelta((draftMap.get(s.slot) || 0) - 5) },
            { label: "-1", onClick: () => setSlotDelta((draftMap.get(s.slot) || 0) - 1) },
            { label: "+1", onClick: () => setSlotDelta((draftMap.get(s.slot) || 0) + 1) },
            { label: "+5", onClick: () => setSlotDelta((draftMap.get(s.slot) || 0) + 5) },
            { label: isHire ? "满" : "全", onClick: () => setSlotDelta(rowMax) },
          ]);
          const stepBtns = rowSeg.buttons.slice(0, 4);
          const maxBtn = rowSeg.buttons[4];

          rowSyncs.push(() => {
            const v = draftMap.get(s.slot) || 0;
            const nextCrew = isHire ? s.cur + v : s.cur - v;
            const nextMorale = isHire
              ? (v > 0 && nextCrew > 0 ? Math.trunc((v * 0x3c + s.cs.morale * s.cur) / nextCrew) : s.cs.morale)
              : (nextCrew === 0 ? 0 : s.cs.morale);
            metaLine.textContent = v > 0
              ? `水手 ${s.cur} → ${nextCrew}/${s.ship.maxCrew} (必要 ${s.stype.minCrew}) · 士气 ${s.cs.morale} → ${nextMorale}`
              : `水手 ${s.cur}/${s.ship.maxCrew} (必要 ${s.stype.minCrew}) · 士气 ${s.cs.morale}`;
            slider.value = String(v);
            deltaBadge.textContent = v > 0 ? (isHire ? `+${v}` : `-${v}`) : "0";
            deltaBadge.style.color = v > 0 ? (isHire ? "#247544" : "#a13626") : "var(--uw2-ink-muted)";
            const avail = isHire ? Math.min(s.room, Math.max(0, lim - (getTotalSelected() - v))) : s.cur;
            stepBtns[0].disabled = v <= 0;
            stepBtns[1].disabled = v <= 0;
            stepBtns[2].disabled = v >= avail;
            stepBtns[3].disabled = v >= avail;
            maxBtn.disabled = avail <= 0 || v >= avail;
          });

          ctrl.append(slider, rowSeg.root, deltaBadge);
          card.append(leftInfo, ctrl);
          list.appendChild(card);
        }

        fillAllBtn.addEventListener("click", () => {
          hireAdds.clear();
          let leftLim = lim;
          // 优先补足未达到最低必要人数的船只，再按顺序补满其余空位
          for (const pass of [0, 1]) {
            for (const s of ships) {
              if (leftLim <= 0) break;
              const prev = hireAdds.get(s.slot) || 0;
              const need = pass === 0 ? Math.max(0, s.stype.minCrew - (s.cur + prev)) : Math.max(0, s.room - prev);
              const take = Math.min(leftLim, need);
              if (take > 0) {
                hireAdds.set(s.slot, prev + take);
                leftLim -= take;
              }
            }
          }
          syncAll();
        });

        clearBtn.addEventListener("click", () => {
          draftMap.clear();
          syncAll();
        });

        commitBtn.addEventListener("click", () => {
          const total = getTotalSelected();
          if (total <= 0) return;
          if (isHire) {
            if (hiredToday || total > lim) return;
            if (!b.payMoney(wage * total)) { notice = "金币不足，请重新选择雇用人数。"; render(); return; }
            for (const s of ships) {
              const add = hireAdds.get(s.slot) || 0;
              if (add <= 0) continue;
              const old = (s.cur << 16) >> 16;
              s.slotView.crew = old + add;
              const now = (s.slotView.crew << 16) >> 16;
              if (old < now) s.cs.morale = Math.trunc(((now - old) * 0x3c + s.cs.morale * old) / now);
            }
            m.globals.dailyFlags |= 1;
            hireAdds.clear();
            b.p.panels();
            notice = `+${total}（${(total * wage).toLocaleString()} 金币）`;
          } else {
            for (const s of ships) {
              const sub = dismissSubs.get(s.slot) || 0;
              if (sub <= 0) continue;
              s.slotView.crew = Math.max(0, s.cur - sub);
              if (!s.slotView.crew) s.cs.morale = 0;
            }
            dismissSubs.clear();
            b.p.panels();
            notice = `-${total}`;
          }
          render();
        });

        syncAll();
        wrap.appendChild(list);
        return wrap;
      };

      const render = () => scrollMem.run(tab === 4 ? `barmaid:${barmaid.view}` : `tab:${tab}`, () => {
        shell.moneyPill.textContent = fmtMoneyPill(b.money);
        shell.toastEl.textContent = notice;

        const hasFleet = b.fleetShips() > 0;
        const hiredToday = !!(m.globals.dailyFlags & 1);
        const hasGirl = !!b.girl;

        syncTabButtons(
          shell.toolbar,
          tabLabels.map((lbl: string, idx: number) => ({
            key: idx,
            label: lbl,
            active: tab === idx,
            disabled:
              (idx === 0 && (hiredToday || !hasFleet)) ||
              (idx === 1 && !hasFleet) ||
              (idx === 4 && !hasGirl),
            onClick: () => {
              if (idx === 4 && tab !== 4) barmaid.enter();
              tab = idx;
              render();
            },
          })),
        );

        if (tab === 4) {
          barmaid.mount(shell.h.body, render);
          return;
        }
        shell.h.body.innerHTML = "";

        if (tab === 0 || tab === 1) {
          shell.h.body.appendChild(renderCrewAllocator(tab === 0, hiredToday));
        } else if (tab === 2) {
          const box = document.createElement("div");
          box.className = "uw2-action-box";
          let si = (b.money % 10000) & 0xffff;
          if (b.money >= 10000) si = (si + 10000) & 0xffff;
          const maxRounds = Math.min(50, Math.trunc(domS16(si) / drinkPrice));
          if (rounds > maxRounds) rounds = Math.max(0, maxRounds);

          const p = document.createElement("div");
          p.style.cssText = "font-size:14px;color:var(--uw2-ink);";
          p.textContent = capMsg(c, 0x13, b.T.liquors[k], drinkPrice);

          const row = document.createElement("div");
          row.style.cssText = "display:flex;align-items:center;gap:12px;";
          const slider = document.createElement("input");
          slider.type = "range";
          slider.className = "uw2-slider";
          slider.style.flex = "1";
          slider.min = "0";
          slider.max = String(maxRounds);
          slider.value = String(rounds);
          const badge = document.createElement("span");
          badge.style.cssText = "font-size:14px;font-weight:700;min-width:110px;text-align:right;";
          const syncR = () => { badge.textContent = `${rounds} 杯（${rounds * drinkPrice} 金币）`; };
          slider.addEventListener("input", () => { rounds = Number(slider.value); syncR(); });
          syncR();
          row.append(slider, badge);

          const btn = document.createElement("button");
          btn.className = "uw2-btn uw2-btn-primary";
          btn.style.alignSelf = "flex-start";
          btn.disabled = maxRounds <= 0;
          btn.textContent = `请大家喝${drinkName}并打听传闻`;
          btn.addEventListener("click", () => {
            if (rounds <= 0) return;
            pending = { kind: "drink", arg: rounds };
            done();
          });

          box.append(p, row, btn);
          shell.h.body.appendChild(box);
        } else if (tab === 3) {
          const n = b.tavernPersons();
          const hasPeople = n > 0 && c.persons![0] !== 0xff;
          const pids = hasPeople ? Array.from({ length: n }, (_, i) => c.persons![i] & 0xff) : [];
          if (!pids.includes(chatPid)) chatPid = pids[0] ?? -1;
          const emptyText = b.tvA >= 0x32 ? capMsg(c, 0x26) : capMsg(c, 0x27);
          const chatLabels = c.menuItems!(12).slice(0, 3).map((it: Uint8Array) => decodeCleanCstr(codec, it));

          const people = pids.map(pid => {
            const pv = m.person(pid);
            const nm = [decodeCleanCstr(codec, pv.givenNameBytes), decodeCleanCstr(codec, pv.familyNameBytes)].filter(Boolean).join("·");
            const role = decodeCleanCstr(codec, b.T.crewRoles[pv.role] ?? b.T.crewRoles[0]);
            return { pid, name: nm, role, portraitBytes: personRawBytes(pv) };
          });

          if (chatGreetingPid !== chatPid) {
            chatGreetingPid = chatPid;
            chatGreeting = chatPid >= 0 ? b.chatIntroText(chatPid) : "";
          }

          let card: HTMLElement | null = null;
          if (chatPid >= 0) {
            const data = talkCardData(b, chatPid);
            const actions = data.sameFleet ? [] : [
              {
                label: chatLabels[0], primary: true,
                onClick: () => { pending = { kind: "talk", arg: chatPid, action: "treat" }; done(); },
              },
              {
                label: chatLabels[1],
                onClick: () => { pending = { kind: "talk", arg: chatPid, action: "info" }; done(); },
              },
              {
                label: chatLabels[2],
                onClick: () => { pending = { kind: "talk", arg: chatPid, action: "hire" }; done(); },
              },
            ];
            card = renderTalkCard(b, data, chatGreeting, actions);
          }

          shell.h.body.appendChild(renderTalkSplit(art, {
            title: tabLabels[3],
            emptyText,
            people,
            selectedPid: chatPid,
            onSelect: pid => { chatPid = pid; render(); },
            card,
          }));
        } else {
          const box = document.createElement("div");
          box.className = "uw2-action-box";
          const btn = document.createElement("button");
          btn.className = "uw2-btn uw2-btn-primary";
          btn.style.alignSelf = "flex-start";
          btn.textContent = tabLabels[5] || "赌博";
          btn.addEventListener("click", () => { pending = { kind: "gamble" }; done(); });
          box.append(btn);
          shell.h.body.appendChild(box);
        }
      });

      render();
    });

    if (!pending) break;
    const act: { kind: string; arg?: number; action?: string } = pending;
    if (act.kind === "drink") {
      const v = act.arg ?? 1;
      const heat = Math.trunc(((v * 200) & 0xffff) / m.portEconomy(b.port).commerce);
      const d = Math.trunc(domS16(heat * m.heroPerson().getStats(6)) / 10) + b.tvA;
      b.tvA = Math.min(100, d);
      b.payMoney(domS16(drinkPrice * v));
      await b.rumor(heat);
    } else if (act.kind === "talk") {
      if (act.arg !== undefined && act.action) await b.chatAction(act.arg, act.action, 1);
    } else if (act.kind === "gamble") await onGamble();
    b.after();
  }
}

interface BarmaidDialogue {
  say: (id: number, ...args: PrintfArg[]) => void;
  append: (id: number, ...args: PrintfArg[]) => void;
  position: (x: number, y: number) => void;
  wait: () => void;
}

function createBarmaidWorkbench(b: Buildings) {
  const c = b.c, m = b.m;
  const decode = (bytes: Uint8Array) => decodeCleanCstr(c.codec, bytes);
  const shared = new Set<number>();
  const response = ["", "", "", ""];
  let view = 0;
  let admitted = false;
  let discovery = -1;
  let gift = -1;
  let survey: { nation: number | null } | null = null;

  const enter = () => {
    view = b.girlOffersVoyageGift() ? 0 : 2;
    discovery = gift = -1;
    survey = null;
    response.fill("");
    admitted = b.payGirlAdmission();
    if (admitted) b.p.panels();
  };
  const cancelSurvey = (refresh: () => void) => {
    if (!survey) return false;
    survey = null;
    refresh();
    return true;
  };

  const wrap = document.createElement("div");
  wrap.className = "uw2-pane uw2-barmaid";
  const profile = document.createElement("div");
  profile.className = "uw2-action-box";
  const profileHeadSlot = document.createElement("div");
  const nav = document.createElement("div");
  nav.className = "uw2-talk-actions";
  const denySlot = document.createElement("div");
  profile.append(profileHeadSlot, nav, denySlot);
  wrap.appendChild(profile);
  let splitSlot: HTMLElement | null = null;

  const mount = (body: HTMLElement, refresh: () => void) => {
    const girl = barmaidByAddr(m, b.girl);
    const labels: string[] = c.menuItems!(14).map(decode);
    if (body.firstElementChild !== wrap) body.replaceChildren(wrap);
    const country = girl.quest & 0x0f;
    const kind = girl.quest >> 4;
    const hasQuest = girl.quest !== GameConst.EMPTY_SLOT;
    const quest = hasQuest
      ? `${decode(b.BG.nations[country])} · ${decode(b.surveyFleetKinds(country)[kind])} · ${
        girl.questDays ? `剩余 ${girl.questDays} 天` : "报告可领取"}`
      : "待命";
    const { head, ident } = renderTalkCardHead(decode(girl.nameBytes), `好感 ${girl.affection} / 100`,
      c.art?.portraitUrl?.(b.girlFace()) ?? null);
    const status = document.createElement("div");
    status.className = "uw2-detail-sub";
    status.textContent = `委托调查 · ${quest}`;
    ident.appendChild(status);

    const speech = (text: string) => {
      const line = document.createElement("div");
      line.className = "uw2-speech-box uw2-barmaid-speech";
      line.textContent = text;
      return line;
    };
    ident.appendChild(speech(capMsg(c, 0x92, girl.nameBytes)));
    profileHeadSlot.replaceChildren(head);
    if (!admitted) {
      nav.style.display = "none";
      denySlot.style.display = "";
      denySlot.replaceChildren(speech(capMsg(c, 0x93)));
      if (splitSlot) { splitSlot.remove(); splitSlot = null; }
      return;
    }

    denySlot.style.display = "none";
    denySlot.replaceChildren();
    nav.style.display = "";

    const button = (label: string, onClick: () => void, className = "uw2-btn") => {
      const btn = document.createElement("button");
      btn.className = className;
      btn.textContent = label;
      btn.addEventListener("click", onClick);
      return btn;
    };
    const navKeys = b.girlOffersVoyageGift() ? [0, 1, 2, 3] : [2, 3];
    syncTabButtons(
      nav,
      navKeys.map(idx => ({
        key: idx,
        label: labels[idx],
        active: view === idx,
        onClick: () => {
          if (view === idx) return;
          view = idx;
          survey = null;
          refresh();
        },
      })),
    );

    const { split, left, right } = createTalkSplit(labels[view]);
    const list = document.createElement("div");
    list.className = "uw2-list-col";
    left.appendChild(list);
    const detail = document.createElement("div");
    detail.className = "uw2-action-box";
    right.appendChild(detail);
    wrap.appendChild(split);

    const addDetail = (title: string, lines: string[], imageUrl?: string | null) => {
      const titleEl = document.createElement("div");
      titleEl.className = "uw2-detail-title";
      titleEl.textContent = title;
      detail.appendChild(titleEl);
      if (imageUrl) {
        const img = document.createElement("img");
        img.className = "uw2-barmaid-detail-img";
        img.src = imageUrl;
        img.alt = "";
        detail.appendChild(img);
      }
      for (const text of lines) {
        const line = document.createElement("div");
        line.textContent = text;
        detail.appendChild(line);
      }
    };
    const run = async (action: (dialogue: BarmaidDialogue) => Promise<unknown>) => {
      const actionView = view;
      const lines: string[] = [];
      const say = (id: number, ...args: PrintfArg[]) => { lines.push(capMsg(c, id, ...args)); };
      await action({
        say, append: say,
        position: (x, y) => { lines.push(captureConsoleText(c, () => b.latLong(x, y))); },
        wait: () => {},
      });
      response[actionView] = lines.filter(Boolean).join("\n");
      refresh();
    };
    const select = (label: string, onClick: () => void, selected = false) =>
      button(label, onClick, `uw2-row-card${selected ? " selected" : ""}`);
    const confirm = (label: string, onClick: () => void) =>
      button(label, onClick, "uw2-btn uw2-btn-primary");
    const beginSurvey = () => { survey = { nation: null }; };

    if (survey) {
      const nation = survey.nation;
      const choices: Uint8Array[] = nation === null ? b.BG.nations : b.surveyFleetKinds(nation);
      detail.appendChild(speech(capMsg(c, nation === null ? 0x216 : 0x217)));
      if (nation !== null) addDetail(decode(b.BG.nations[nation]), []);
      choices.forEach((bytes, idx) => {
        list.appendChild(select(decode(bytes), () => {
          if (nation === null) {
            survey = { nation: idx };
          } else {
            b.startGirlSurvey(nation, idx);
            response[view] = capMsg(c, 0x218, girl.questDays);
            survey = null;
          }
          refresh();
        }));
      });
      detail.appendChild(button("取消委托", () => cancelSurvey(refresh)));
    } else if (view === 0) {
      const choices: number[] = b.girlVoyageChoices();
      if (!choices.includes(discovery)) discovery = choices[0] ?? -1;
      choices.forEach(id => {
        const name = decode(ListSelect.colonyRec(c, id));
        list.appendChild(select(shared.has(id) ? `${name} · 已分享` : name,
          () => {
            if (discovery === id) return;
            discovery = id;
            response[0] = "";
            refresh();
          }, id === discovery));
      });
      if (discovery < 0) detail.appendChild(speech(capMsg(c, 0x138)));
      else {
        const id = discovery;
        const { title, category, importance, description, imageUrl } = b.discoveryDetails(id);
        addDetail(title, [category, importance, description, shared.has(id) ? "本次酒馆内已分享" : "本次酒馆内未分享"], imageUrl);
        detail.appendChild(confirm("确认讲述", () => run(async dialogue => {
          m.globals.discoveryId = id;
          await b.shareGirlVoyage(id, dialogue);
          shared.add(id);
        })));
      }
    } else if (view === 1) {
      const stock = new Map<number, number>();
      for (const id of b.girlGiftChoices() as number[]) stock.set(id, (stock.get(id) ?? 0) + 1);
      if (gift < 0) gift = stock.keys().next().value ?? -1;
      for (const [id, count] of stock) {
        list.appendChild(select(`${decode(m.item(id).nameBytes)} × ${count}`,
          () => {
            if (gift === id) return;
            gift = id;
            response[1] = "";
            refresh();
          }, id === gift));
      }
      if (gift < 0) detail.appendChild(speech(capMsg(c, girl.flags & 1 ? 0x14a : 0x14b)));
      else {
        const id = gift, item = m.item(id), count = stock.get(id) ?? 0;
        const { add } = b.girlGiftEffect(id);
        addDetail(decode(item.nameBytes), [
          ...b.itemInfoLines(id, 0), `持有 ${count} 件 · 赠送消耗 1 件`,
          `好感 +${Math.min(add, Math.max(0, 100 - girl.affection))}`,
        ], c.art?.itemUrl?.(item.icon) ?? null);
        const give = confirm("确认赠送", () => run(dialogue => b.giveGirlGift(id, dialogue)));
        give.disabled = count === 0;
        detail.appendChild(give);
      }
    } else if (view === 2) {
      if (hasQuest && girl.questDays) detail.appendChild(speech(capMsg(c, 0x219)));
      else if (hasQuest) {
        list.appendChild(select("领取调查报告", () => run(dialogue => b.surveyReport(dialogue))));
      } else if (girl.affection < b.girlSurveyMinimum()) {
        detail.appendChild(speech(capMsg(c, 0x215)));
      } else {
        list.appendChild(select("委托调查", () => { beginSurvey(); refresh(); }));
      }
    } else {
      const items: Uint8Array[] = c.menuItems!(0x0d);
      const work = select(decode(items[0]), () => run(dialogue => b.girlWork(dialogue, () => { beginSurvey(); })));
      work.disabled = !b.girlWorkAvailable();
      list.append(
        work,
        select(decode(items[1]), () => run(dialogue => b.girlLikes(dialogue))),
        select(decode(items[2]), () => run(dialogue => b.girlAge(dialogue))),
      );
    }
    if (!survey) {
      const text = response[view] || (view === 3 ? capMsg(c, 0x18e) : "");
      if (text) {
        const reaction = speech(text);
        reaction.setAttribute("role", "status");
        detail.appendChild(reaction);
      }
    }
    if (splitSlot) splitSlot.replaceWith(split);
    else wrap.appendChild(split);
    splitSlot = split;
  };
  return { enter, cancelSurvey, mount, get view() { return view; } };
}
