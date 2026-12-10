// ui/buildings/church_inn_fortune.ts — 旅馆 / 教会 / 占卜师一体化工作台
import { WorldConst, personRawBytes } from "../../model/world_helpers.ts";
import { getGaidenFortuneFameHint } from "../../game/gaiden_info.ts";
import { decodeCleanCstr } from "../../text/text_util.ts";
import { bindNumericDraftPair, createScrollMemory, getBuildingArtUrl, syncTabButtons } from "../modal_base.ts";
import type { Buildings } from "../../scenes/buildings.ts";
import { UI_STR } from "../strings.ts";
import { capMsg, createWorkbenchShell, fmtMoneyPill, renderTalkCard, renderTalkSplit, talkCardData } from "./shared.ts";

// 原版 MAIN.EXE DS:b49a：占卜结果显示的逐级声望门槛。
const TITLE_FAME = [500, 2000, 4500, 8000, 12500, 18000, 24500, 32000, 40000, 54400] as const;
// ============================================================================
// 4. 旅馆面板 (Inn)
// ============================================================================
export async function runDomInnWorkbench(b: Buildings): Promise<void> {
  const c = b.c, m = b.st.model, codec = c.codec, art = c.art;
  const portName = decodeCleanCstr(codec, m.port(b.port).nameBytes);
  const tabLabels = [...UI_STR.innTabs];
  let isCapital = false;
  for (let i = 0; i < WorldConst.TOTAL_COUNTRIES; i++) if (m.country(i).capitalPort === b.port) isCapital = true;
  const initGreet = capMsg(c, 0x42);

  let tab = 0;
  let notice = initGreet;
  let wakeHour = 8;
  let chatPid = -1;
  let chatGreetingPid = -1;
  let chatGreeting = "";
  const scrollMem = createScrollMemory();

  for (;;) {
    let talkTarget = -1;
    let talkAction = "";
    let doSleep = false;
    let chosenWakeHour = 8;

    await new Promise<void>(resolve => {
      let settled = false;

      const done = () => {
        if (settled) return;
        settled = true;
        scrollMem.save();
        shell.h.close();
        resolve();
      };

      const shell = createWorkbenchShell(`${portName} · 旅馆`, b.money, done, getBuildingArtUrl(c, 4, b.p));
      scrollMem.attach(shell.h.body);

      const render = () => scrollMem.run(`inn:${tab}`, () => {
        shell.moneyPill.textContent = fmtMoneyPill(b.money);
        shell.toastEl.textContent = notice;

        syncTabButtons(
          shell.toolbar,
          tabLabels.map((lbl: string, idx: number) => ({
            key: idx,
            label: lbl,
            active: tab === idx,
            disabled: idx === 1 && isCapital,
            onClick: () => {
              tab = idx;
              if (idx === 2) {
                notice = "";
              }
              render();
            },
          })),
        );

        shell.h.body.innerHTML = "";

        if (tab === 0) {
          const n = b.portPersons();
          const hasPeople = n > 0 && c.persons![0] !== 0xff;
          const pids = hasPeople ? Array.from({ length: n }, (_, i) => c.persons![i] & 0xff) : [];
          if (!pids.includes(chatPid)) chatPid = pids[0] ?? -1;
          const emptyText = n === 0 ? capMsg(c, 0x43) : capMsg(c, 0x44);
          const chatLabels = c.menuItems!(3).slice(0, 2).map((it: Uint8Array) => decodeCleanCstr(codec, it));

          const people = pids.map(pid => {
            const pv = m.person(pid);
            const nm = [decodeCleanCstr(codec, pv.givenNameBytes), decodeCleanCstr(codec, pv.familyNameBytes)].filter(Boolean).join("·");
            const role = decodeCleanCstr(codec, b.T.crewRoles[pv.role] ?? b.T.crewRoles[0]);
            return { pid, name: nm, role, portraitBytes: personRawBytes(pv) };
          });

          if (chatGreetingPid !== chatPid) {
            chatGreetingPid = chatPid;
            chatGreeting = chatPid >= 0 ? b.innGreetText(chatPid) : "";
          }

          let card: HTMLElement | null = null;
          if (chatPid >= 0) {
            const data = talkCardData(b, chatPid);
            const actions = data.sameFleet ? [] : [
              {
                label: chatLabels[0], primary: true,
                onClick: () => { talkTarget = chatPid; talkAction = "info"; done(); },
              },
              {
                label: chatLabels[1],
                onClick: () => { talkTarget = chatPid; talkAction = "hire"; done(); },
              },
            ];
            card = renderTalkCard(b, data, chatGreeting, actions);
          }

          shell.h.body.appendChild(renderTalkSplit(art, {
            title: tabLabels[0],
            emptyText,
            people,
            selectedPid: chatPid,
            onSelect: pid => { chatPid = pid; render(); },
            card,
          }));
        } else if (tab === 1) {
          const eco = m.portEconomy(b.port);
          const allyIdx = m.port(b.port).region & WorldConst.PORT_OWNER_MASK;

          const pane = document.createElement("div");
          pane.className = "uw2-pane";
          const pt = document.createElement("div");
          pt.className = "uw2-pane-title";
          pt.textContent = "各国海港支持度";
          pane.appendChild(pt);

          const box = document.createElement("div");
          box.className = "uw2-action-box";
          for (let i = 0; i < WorldConst.TOTAL_COUNTRIES; i++) {
            const pct = eco.getInfluence(i);
            const nn = decodeCleanCstr(codec, b.p.nations[i]);
            const row = document.createElement("div");
            row.style.cssText = "display:flex;flex-direction:column;gap:4px;";
            row.innerHTML =
              `<div style="display:flex;justify-content:space-between;font-size:14px;font-weight:700;">` +
                `<span>${nn}${allyIdx === i ? " ★ 同盟港" : ""}</span>` +
                `<span>${pct}%</span>` +
              `</div>` +
              `<div class="uw2-bar-track"><div class="uw2-bar-fill ${allyIdx === i ? "" : "green"}" style="width:${Math.min(100, pct)}%"></div></div>`;
            box.appendChild(row);
          }
          pane.appendChild(box);
          shell.h.body.appendChild(pane);
        } else {
          const pad2 = (n: number) => String(n).padStart(2, "0");
          const periodMeta = (hr: number): { cls: string; label: string; icon: string } => {
            if (hr < 4 || hr >= 20) {
              return {
                cls: "is-night",
                label: hr < 4 ? "深夜" : "夜晚",
                icon: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`,
              };
            }
            if (hr < 8) {
              return {
                cls: "is-dawn",
                label: "黎明",
                icon: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v4M4.93 10.93l2.83 2.83M19.07 10.93l-2.83 2.83M2 18h20M7 18a5 5 0 0 1 10 0"/></svg>`,
              };
            }
            if (hr < 16) {
              return {
                cls: "is-day",
                label: hr < 12 ? "上午" : "正午",
                icon: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>`,
              };
            }
            return {
              cls: "is-dusk",
              label: "黄昏",
              icon: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 10V2M4.93 10.93l2.83 2.83M19.07 10.93l-2.83 2.83M2 18h20M17 18a5 5 0 0 0-10 0"/></svg>`,
            };
          };

          const wrap = document.createElement("div");
          wrap.className = "uw2-inn-sleep";

          const hero = document.createElement("div");
          hero.className = "uw2-inn-sleep-hero";
          const heroMain = document.createElement("div");
          heroMain.className = "uw2-inn-sleep-main";
          const icoEl = document.createElement("span");
          icoEl.className = "uw2-inn-sleep-ico";
          const clockEl = document.createElement("span");
          clockEl.className = "uw2-inn-sleep-clock";
          const periodPill = document.createElement("span");
          periodPill.className = "uw2-pill uw2-inn-sleep-pill";
          heroMain.append(icoEl, clockEl, periodPill);

          const btnConfirm = document.createElement("button");
          btnConfirm.type = "button";
          btnConfirm.className = "uw2-btn uw2-btn-primary";
          btnConfirm.textContent = "就寝";
          btnConfirm.addEventListener("click", () => {
            chosenWakeHour = wakeHour;
            doSleep = true;
            done();
          });
          hero.append(heroMain, btnConfirm);

          const presetsGrid = document.createElement("div");
          presetsGrid.className = "uw2-inn-presets";
          const presetItems = [
            [2, "02:00", "夜市"],
            [4, "04:00", "黎明"],
            [8, "08:00", "清晨"],
            [12, "12:00", "正午"],
            [16, "16:00", "黄昏"],
            [20, "20:00", "夜晚"],
          ] as const;
          const presetBtns: Array<{ hour: number; btn: HTMLButtonElement }> = [];
          for (const [hr, tm, tag] of presetItems) {
            const pb = document.createElement("button");
            pb.type = "button";
            pb.className = "uw2-inn-preset-btn";
            pb.dataset.hour = String(hr);
            pb.innerHTML = `<span class="uw2-inn-preset-time">${tm}</span><span class="uw2-inn-preset-tag">${tag}</span>`;
            pb.addEventListener("click", () => syncWake(hr));
            presetBtns.push({ hour: hr, btn: pb });
            presetsGrid.appendChild(pb);
          }

          const sliderRow = document.createElement("div");
          sliderRow.className = "uw2-inn-slider-row";
          const minusBtn = document.createElement("button");
          minusBtn.type = "button";
          minusBtn.className = "uw2-btn uw2-btn-step";
          minusBtn.textContent = "−";

          const slider = document.createElement("input");
          slider.type = "range";
          slider.className = "uw2-slider uw2-inn-slider";
          slider.min = "0";
          slider.max = "23";
          slider.step = "1";

          const plusBtn = document.createElement("button");
          plusBtn.type = "button";
          plusBtn.className = "uw2-btn uw2-btn-step";
          plusBtn.textContent = "+";
          sliderRow.append(minusBtn, slider, plusBtn);

          const syncWake = (hr: number) => {
            wakeHour = Math.max(0, Math.min(23, Math.trunc(hr)));
            const meta = periodMeta(wakeHour);
            hero.className = `uw2-inn-sleep-hero ${meta.cls}`;
            icoEl.innerHTML = meta.icon;
            clockEl.textContent = `次日 ${pad2(wakeHour)}:00`;
            periodPill.textContent = meta.label;
            for (const p of presetBtns) p.btn.classList.toggle("is-active", p.hour === wakeHour);
            slider.value = String(wakeHour);
            minusBtn.disabled = wakeHour <= 0;
            plusBtn.disabled = wakeHour >= 23;
          };

          slider.addEventListener("input", () => syncWake(Number(slider.value)));
          minusBtn.addEventListener("click", () => syncWake(wakeHour - 1));
          plusBtn.addEventListener("click", () => syncWake(wakeHour + 1));
          syncWake(wakeHour);

          wrap.append(hero, presetsGrid, sliderRow);
          shell.h.body.appendChild(wrap);
        }
      });

      render();
    });

    if (talkTarget >= 0) {
      await b.innTalkAction(talkTarget, talkAction);
      b.after();
      continue;
    }
    if (doSleep) {
      await b.innSleep(chosenWakeHour);
      return;
    }
    break;
  }
}

// ============================================================================
// 5. 教会 / 清真寺一体化工作台 (Church)
// ============================================================================
export function runDomChurchWorkbench(b: Buildings, base: number): Promise<void> {
  const c = b.c, m = b.st.model, codec = c.codec;
  const portName = decodeCleanCstr(codec, m.port(b.port).nameBytes);
  const tabLabels = [...UI_STR.churchTabs];
  const initGreet = capMsg(c, base + 0x5b);

  return new Promise(resolve => {
    let settled = false;
    let tab = 0;
    let amt = 0;
    let notice = initGreet;

    const done = () => {
      if (settled) return;
      settled = true;
      shell.h.close();
      b.p.panels();
      b.after();
      resolve();
    };

    const shell = createWorkbenchShell(`${portName} · ${b.mosque ? "清真寺" : "教会"}`, b.money, done, getBuildingArtUrl(c, 10, b.p));
    const scrollMem = createScrollMemory(shell.h.body);

    const render = () => scrollMem.run(`church:${tab}`, () => {
      shell.moneyPill.textContent = fmtMoneyPill(b.money);
      shell.toastEl.textContent = notice;

      syncTabButtons(
        shell.toolbar,
        tabLabels.map((lbl: string, idx: number) => ({
          key: idx,
          label: lbl,
          active: tab === idx,
          onClick: () => { tab = idx; render(); },
        })),
      );

      shell.h.body.innerHTML = "";
      const box = document.createElement("div");
      box.className = "uw2-action-box";

      if (tab === 0) {
        const p = document.createElement("div");
        p.style.cssText = "font-size:14px;color:var(--uw2-ink);";
        p.textContent = notice || capMsg(c, base + 0x5b);
        const btn = document.createElement("button");
        btn.className = "uw2-btn uw2-btn-primary";
        btn.style.alignSelf = "flex-start";
        btn.textContent = tabLabels[0] || "祈祷";
        btn.addEventListener("click", () => {
          if (b.worship) {
            const hero = m.heroPerson();
            const v = c.sys.rng.random(2) + hero.getStats(7);
            hero.setStats(7, Math.min(100, v));
            b.worship = 0;
          }
          notice = capMsg(c, base + 0x5c);
          render();
        });
        box.append(p, btn);
      } else {
        const max = b.money;
        if (amt > max) amt = max;
        const p = document.createElement("div");
        p.style.cssText = "font-size:14px;color:var(--uw2-ink);";
        p.textContent = capMsg(c, base + 0x5d);

        const numInp = document.createElement("input");
        numInp.type = "number";
        numInp.className = "uw2-amount-input";
        numInp.min = "0";
        numInp.max = String(max);
        numInp.value = String(amt);

        const slider = document.createElement("input");
        slider.type = "range";
        slider.className = "uw2-slider";
        slider.style.width = "100%";
        slider.min = "0";
        slider.max = String(max);
        slider.value = String(amt);

        bindNumericDraftPair({
          input: numInp,
          slider,
          min: 0,
          max,
          fallback: 0,
          onChange: v => {
            amt = v;
          },
        });

        const btn = document.createElement("button");
        btn.className = "uw2-btn uw2-btn-primary";
        btn.style.alignSelf = "flex-start";
        btn.textContent = `确认${tabLabels[1] || "捐款"}`;
        btn.addEventListener("click", () => {
          if (amt <= 0 || amt > b.money) return;
          const ratio = Math.trunc(b.money / amt) | 0;
          if (ratio > 10) {
            notice = capMsg(c, base + 0x5e);
          } else {
            notice = capMsg(c, base + 0x5f);
            const r = ((c.sys.rng.random(5) + 1) * 100) & 0xffff;
            if (amt >= r) {
              const hero = m.heroPerson();
              hero.setStats(7, Math.min(100, (hero.getStats(7) - ratio + 11) & 0xffff));
            }
          }
          b.money = (b.money - amt) | 0;
          amt = 0;
          b.p.panels();
          render();
        });
        box.append(p, numInp, slider, btn);
      }

      shell.h.body.appendChild(box);
    });

    render();
  });
}

// ============================================================================
// 6. 占卜师一体化工作台 (Fortune)
// ============================================================================
export function runDomFortuneWorkbench(b: Buildings): Promise<void> {
  const c = b.c, m = b.st.model, codec = c.codec;
  const portName = decodeCleanCstr(codec, m.port(b.port).nameBytes);
  const tabLabels = [...UI_STR.fortuneTabs];
  const initGreet = capMsg(c, 0x12a);

  const expNeed = (lv: number) => { const m = Math.min(lv, 0x12); return (m * m * 30) & 0xffff; };

  return new Promise(resolve => {
    let settled = false;
    let tab = 0;
    let selCrew = 0;
    let reading = "";
    let notice = initGreet;

    const done = () => {
      if (settled) return;
      settled = true;
      shell.h.close();
      b.p.panels();
      b.after();
      resolve();
    };

    const shell = createWorkbenchShell(`${portName} · 占卜师`, b.money, done, getBuildingArtUrl(c, 11, b.p));
    const scrollMem = createScrollMemory(shell.h.body);

    const render = () => scrollMem.run(`fortune:${tab}`, () => {
      shell.moneyPill.textContent = fmtMoneyPill(b.money);
      shell.toastEl.textContent = notice;

      const crewN = b.crewCount();
      const crewIds = Array.from({ length: crewN }, (_, i) => c.persons![i] & 0xff);
      if (selCrew >= crewIds.length) selCrew = 0;

      syncTabButtons(
        shell.toolbar,
        tabLabels.map((lbl: string, idx: number) => ({
          key: idx,
          label: lbl,
          active: tab === idx,
          disabled: (idx === 3 && crewN === 0) || (idx === 2 && m.globals.hero === 1),
          onClick: () => { tab = idx; reading = ""; render(); },
        })),
      );

      shell.h.body.innerHTML = "";
      const box = document.createElement("div");
      box.className = "uw2-action-box";

      if (tab === 3 && crewIds.length) {
        const list = document.createElement("div");
        list.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;";
        crewIds.forEach((pid, idx) => {
          const pv = m.person(pid);
          const nm = [decodeCleanCstr(codec, pv.givenNameBytes), decodeCleanCstr(codec, pv.familyNameBytes)].filter(Boolean).join("·");
          const cb = document.createElement("button");
          cb.className = `uw2-btn ${idx === selCrew ? "active" : ""}`;
          cb.textContent = nm;
          cb.addEventListener("click", () => { selCrew = idx; render(); });
          list.appendChild(cb);
        });
        box.appendChild(list);
      }

      const ask = document.createElement("div");
      ask.style.cssText = "font-size:14px;color:var(--uw2-ink);";
      ask.textContent = capMsg(c, 0x12b);
      box.appendChild(ask);

      const btn = document.createElement("button");
      btn.className = "uw2-btn uw2-btn-primary";
      btn.style.alignSelf = "flex-start";
      btn.textContent = `占卜「${tabLabels[tab]}」（50 金币）`;
      btn.addEventListener("click", () => {
        if (b.money < 0x32) { notice = capMsg(c, 0x12c); render(); return; }
        b.money = (b.money - 0x32) | 0;
        b.p.panels();
        notice = capMsg(c, 0x12d);
        if (tab === 0) {
          const baseLife = capMsg(c, Math.trunc(m.heroPerson().getStats(7) / 25) + 0x12e);
          const fameHint = getGaidenFortuneFameHint(m);
          reading = fameHint ? `${baseLife}\n\n${fameHint}` : baseLife;
        } else if (tab === 1) {
          const hero = m.heroPerson(), hd = m.heroInfo();
          const lines = [
            capMsg(c, 0x221, (expNeed(hero.navLevel) - hero.navExp) << 16 >> 16),
            capMsg(c, 0x222, (expNeed(hero.battleLevel) - hero.battleExp) << 16 >> 16),
          ];
          if ((hero.face & 15) !== 6) {
            const fame = Math.max(hd.tradeFame, hd.pirateFame, hd.adventureFame);
            const need = TITLE_FAME[hd.rank];
            lines.push(need > fame ? capMsg(c, 0x223, (need - fame) & 0xffff) : capMsg(c, 0x2f2));
          }
          reading = lines.join("\n");
        } else if (tab === 2) {
          let foundGirl = null;
          for (let i = 0; i < 30; i++) {
            const bm = m.barmaid(i);
            if (bm.port === b.port && (bm.flags & 8) && !(bm.flags & 0x40)) { foundGirl = bm; break; }
          }
          if (!foundGirl) reading = capMsg(c, 0x149);
          else if (foundGirl.affection >= 80) reading = capMsg(c, 0x146, foundGirl.nameBytes);
          else reading = capMsg(c, foundGirl.affection >= 50 ? 0x147 : 0x148);
        } else if (crewIds.length) {
          const pv = m.person(crewIds[selCrew]);
          reading = [
            capMsg(c, 0x4e + Math.trunc(pv.getStats(7) / 25)),
            capMsg(c, 0x319 + Math.trunc(pv.loyalty / 25)),
          ].join("\n");
        }
        render();
      });
      box.appendChild(btn);

      if (reading) {
        const resEl = document.createElement("div");
        resEl.style.cssText = "white-space:pre-line;font-size:14px;line-height:1.75;color:var(--uw2-ink);padding:10px 12px;border-radius:8px;background:rgba(255,252,242,0.82);border:1px solid rgba(154,119,56,0.34);";
        resEl.textContent = reading;
        box.appendChild(resEl);
      }

      shell.h.body.appendChild(box);
    });

    render();
  });
}
