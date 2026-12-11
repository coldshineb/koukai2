import { MessageId } from "../../text/message_ids.ts";
// ui/buildings/office.ts — 事务所一体化工作台
import { GameConst, TreatyFlag, PersonFleet, PersonFace, WorkFlag, WorkKind } from "../../model/flags.ts";
import { getCountryExtra, WorldConst } from "../../model/world_helpers.ts";
import { getWorkState, setWorkCurParam } from "../../model/story/business.ts";
import { cleanText } from "../../text/text_util.ts";
import { createScrollMemory } from "../modal_base/stack.ts";
import { getBuildingArtUrl, syncTabButtons } from "../modal_base/navigation.ts";
import type { Office } from "../../scenes/office.ts";
import { capMsg, createWorkbenchShell, fmtMoneyPill } from "./shared.ts";

const OFFICE_TABS = ["工作介绍", "各国情报"] as const;

type QuestHint = { text: string; officeMap?: true };

function resolveJobHint(office: Office): QuestHint {
  const b = office.b, c = office.c, m = office.m, sys = c.sys;
  const wk = getWorkState(m);
  let dx = 1;
  if (wk.curKind === WorkKind.TREASURE_MAP) {
    const t = wk.targetItem;
    for (let i = 0; i < GameConst.INV_SLOTS; i++) {
      const v = m.inventory(i);
      if (v === t - 10 || v === t) { dx = 0; break; }
    }
  }
  if (!dx || wk.curKind !== WorkKind.TREASURE_MAP) return { text: capMsg(c, 0x253) };
  if (wk.targetPort === 0xff) wk.targetPort = sys.rng.random(42);
  const item = m.item(wk.targetItem).name;
  if (wk.targetPort === b.port) {
    const heroFleet = m.heroPerson().fleet;
    const joined = (who: number) => heroFleet !== PersonFleet.NONE && m.person(who).fleet === heroFleet;
    const who = wk.targetPerson & 0xff;
    const current = who < WorldConst.TOTAL_PERSONS ? m.person(who) : null;
    // A known contact can change ports or sail in another fleet (rumors still track
    // them). Replace only a missing/unreachable contact or a member of our own fleet.
    if (!current || !(current.face & PersonFace.ACTIVE) || joined(who)
        || ((current.stayPort === null || current.stayPort >= WorldConst.NORMAL_PORTS) && current.fleet >= WorldConst.TOTAL_FLEETS)) {
      const far = sys.rng.random(wk.randRange + 1) !== 0;
      const preferred: number[] = [], alternate: number[] = [];
      for (let id = 79; id < 120; id++) {
        const p = m.person(id);
        if (p.stayPort === null || p.stayPort >= WorldConst.NORMAL_PORTS || !(p.face & PersonFace.ACTIVE) || joined(id)) continue;
        ((p.stayPort >= 42) === far ? preferred : alternate).push(id);
      }
      const pool = preferred.length ? preferred : alternate;
      if (!pool.length) {
        wk.targetPerson = GameConst.EMPTY_SLOT;
        return { text: "能提供线索的航海士都不在港。事务所留有一份地图，可按原价购买。", officeMap: true };
      }
      wk.targetPerson = pool[sys.rng.random(pool.length)];
    }
    const p = m.person(wk.targetPerson & 0xff);
    return { text: `${capMsg(c, 0x254, item, p.givenName, p.familyName)}\n${capMsg(c, 0x255)}` };
  }
  const q = wk.targetPort, port = m.port(q);
  const posMsg = c.composeText!(t => {
    t.message(MessageId.PortLocationPrefix, port.name);
    b.latLong(port.x, port.y, t);
    t.message(MessageId.PortLocationSuffix);
  }).trim();
  return { text: `${capMsg(c, 0x256, item, port.name)}\n${posMsg}` };
}

// ============================================================================
// 3. 事务所面板 (Office)
// ============================================================================
export async function runDomOfficeWorkbench(office: Office): Promise<void> {
  const b = office.b, c = office.c, m = office.m, g = m.globals;
  const portName = cleanText(m.port(b.port).name);
  const tabLabels = [...OFFICE_TABS];
  const nationNames = office.nations.slice(0, 6).map((raw: string) => cleanText(raw).replace(/\s+/g, ""));
  const initGreet = capMsg(c, 0x55);

  const nationLines = (sel: number) => {
    const ce = getCountryExtra(m.country(sel));
    const rival = ce.rival;
    const rivalTxt = rival < 7
      ? capMsg(c, 0x58, office.nations[sel], office.nations[rival])
      : capMsg(c, 0x355, office.nations[sel]);
    const portTxt = capMsg(c, 0x59, office.portName(ce.keyPort));
    return { rivalTxt, portTxt };
  };

  let tab = 0; // 0: 工作介绍, 1: 各国情报
  let selNation = 0;
  let paidNation = -1;
  let notice = initGreet;
  const scrollMem = createScrollMemory();

  for (;;) {
    let pickJobIdx = -1;
    let cachedHint: QuestHint | null = null;
    let buyOfficeMap = false;

    await new Promise<void>(resolve => {
      let settled = false;

      const done = () => {
        if (settled) return;
        settled = true;
        scrollMem.save();
        shell.h.close();
        resolve();
      };

      const shell = createWorkbenchShell(`${portName} · 事务所`, b.money, done, getBuildingArtUrl(c, 6, b.p));
      scrollMem.attach(shell.h.body);

      const render = () => scrollMem.run(`tab:${tab}`, () => {
        shell.moneyPill.textContent = fmtMoneyPill(b.money);
        shell.toastEl.textContent = notice;

        syncTabButtons(
          shell.toolbar,
          tabLabels.map((lbl: string, idx: number) => ({
            key: idx,
            label: lbl,
            active: tab === idx,
            onClick: () => {
              tab = idx;
              if (tab === 1) {
                if (paidNation === selNation) {
                  const { rivalTxt, portTxt } = nationLines(selNation);
                  notice = `${rivalTxt}\n${portTxt}`;
                } else {
                  notice = capMsg(c, 0xa2);
                }
              } else {
                notice = initGreet;
              }
              render();
            },
          })),
        );

        shell.h.body.innerHTML = "";
        const split = document.createElement("div");
        split.className = "uw2-split";

        const left = document.createElement("div");
        left.className = "uw2-pane";
        const right = document.createElement("div");
        right.className = "uw2-pane";

        if (tab === 0) {
          const lt = document.createElement("div");
          lt.className = "uw2-pane-title";
          lt.textContent = "委托列表";
          left.appendChild(lt);

          const rt = document.createElement("div");
          rt.className = "uw2-pane-title";
          rt.textContent = "委托状态";
          right.appendChild(rt);

          const wk = getWorkState(m);
          const locked = Boolean(g.commonChap || (wk.flags & (WorkFlag.CARGO_DELIVERED | WorkFlag.ON_TIME)) === (WorkFlag.CARGO_DELIVERED | WorkFlag.ON_TIME));

          const list = document.createElement("div");
          list.className = "uw2-list-col";
          for (let i = 0; i < 3; i++) {
            const k = wk.kindAt(i);
            const btn = document.createElement("button");
            btn.className = "uw2-row-card";
            btn.disabled = locked;
            btn.textContent = office.jobs[k] ?? office.jobs[0];
            btn.addEventListener("click", () => { pickJobIdx = i; done(); });
            list.appendChild(btn);
          }
          left.appendChild(list);

          const box = document.createElement("div");
          box.className = "uw2-action-box";

          const p = document.createElement("div");
          p.style.cssText = "font-size:14px;color:var(--uw2-ink);line-height:1.6;white-space:pre-line;";

          if (g.commonChap) {
            if (wk.curKind < 6) {
              const tp = wk.targetPort;
              p.textContent = tp === b.port ? capMsg(c, 0x3a3) : capMsg(c, 0x152, office.portName(tp));
            } else {
              cachedHint ??= resolveJobHint(office);
              p.textContent = cachedHint.text;
            }
          } else if ((wk.flags & (WorkFlag.CARGO_DELIVERED | WorkFlag.ON_TIME)) === (WorkFlag.CARGO_DELIVERED | WorkFlag.ON_TIME)) {
            p.textContent = c.composeText!(t => {
              t.message(MessageId.KingManuel + (m.heroPerson().face & PersonFace.NATION_MASK));
              t.message(MessageId.SomeoneSeekingHero);
            }).trim();
          } else {
            p.style.color = "var(--uw2-ink-muted)";
            p.textContent = "—";
          }
          box.appendChild(p);
          if (cachedHint?.officeMap) {
            const buy = document.createElement("button");
            buy.type = "button";
            buy.className = "uw2-btn uw2-btn-primary";
            buy.textContent = "购买藏宝图（1,000 金）";
            buy.addEventListener("click", () => { buyOfficeMap = true; done(); });
            box.appendChild(buy);
          }
          right.appendChild(box);
        } else {
          const lt = document.createElement("div");
          lt.className = "uw2-pane-title";
          lt.textContent = "国家列表";
          left.appendChild(lt);

          const list = document.createElement("div");
          list.className = "uw2-list-col";
          nationNames.forEach((nn: string, idx: number) => {
            const btn = document.createElement("button");
            btn.className = `uw2-row-card ${idx === selNation ? "selected" : ""}`;
            btn.textContent = nn;
            btn.addEventListener("click", () => {
              selNation = idx;
              if (paidNation === selNation) {
                const { rivalTxt, portTxt } = nationLines(selNation);
                notice = `${rivalTxt}\n${portTxt}`;
              } else {
                notice = capMsg(c, 0xa2);
              }
              render();
            });
            list.appendChild(btn);
          });
          left.appendChild(list);

          const rt = document.createElement("div");
          rt.className = "uw2-pane-title";
          rt.textContent = `${nationNames[selNation]} · ${tabLabels[1]}`;
          right.appendChild(rt);

          const box = document.createElement("div");
          box.className = "uw2-action-box";

          if (paidNation !== selNation) {
            const cCard = document.createElement("div");
            cCard.className = "uw2-action-box";
            cCard.style.cssText = "padding:12px;border-radius:8px;background:rgba(255,252,242,0.85);border:1px solid rgba(154,119,56,0.34);";
            const p = document.createElement("div");
            p.style.cssText = "font-size:14px;color:var(--uw2-ink);";
            p.textContent = capMsg(c, 0x56);

            const actRow = document.createElement("div");
            actRow.style.cssText = "display:flex;gap:8px;justify-content:flex-end;";

            const noBtn = document.createElement("button");
            noBtn.type = "button";
            noBtn.className = "uw2-btn";
            noBtn.textContent = "否";
            noBtn.addEventListener("click", () => {
              notice = capMsg(c, 0x57);
              render();
            });

            const yesBtn = document.createElement("button");
            yesBtn.type = "button";
            yesBtn.className = "uw2-btn uw2-btn-primary";
            yesBtn.textContent = "是";
            yesBtn.addEventListener("click", () => {
              if (b.money < 100) { notice = capMsg(c, 0xa3); render(); return; }
              b.money = (b.money - 100) | 0;
              b.p.panels();
              paidNation = selNation;
              const { rivalTxt, portTxt } = nationLines(selNation);
              notice = `${rivalTxt}\n${portTxt}`;
              render();
            });

            actRow.append(noBtn, yesBtn);
            cCard.append(p, actRow);
            box.appendChild(cCard);
          } else {
            const country = m.country(selNation);
            const hd = m.heroInfo();
            const standing = hd.getCountryStanding(selNation);
            const contrib = 100 - standing;
            const { rivalTxt, portTxt } = nationLines(selNation);

            const top = document.createElement("div");
            top.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:13px;";
            top.innerHTML =
              `<div>国力收益：<strong>${country.power}</strong></div>` +
              `<div>贡献度：<strong style="color:${standing < 100 ? "#b83d3d" : "#247544"};">${standing < 100 ? "-" : ""}${Math.abs(contrib)}</strong></div>` +
              `<div style="grid-column:1/-1;color:var(--uw2-ink-muted);">${rivalTxt} ${portTxt}</div>`;
            box.appendChild(top);

            const relList = document.createElement("div");
            relList.className = "uw2-list-col";
            for (let i = 0; i < 6; i++) {
              if (i === selNation) continue;
              const rel = country.getRelations(i);
              const diff = 30 - rel;
              const treaty = country.getTreaties(i);
              const tags: string[] = [];
              if (treaty & TreatyFlag.ALLY) tags.push("同盟");
              if (treaty & TreatyFlag.BLOCKADE) tags.push("封锁");
              const row = document.createElement("div");
              row.className = "uw2-slot-card";
              row.innerHTML =
                `<span style="font-weight:700;min-width:90px;">${nationNames[i]}</span>` +
                `<span style="font-size:13px;color:${rel < 30 ? "#b83d3d" : "#247544"};">友好度 ${rel < 30 ? "-" : ""}${Math.abs(diff)}</span>` +
                `<span style="font-size:12px;color:#7c5216;font-weight:700;">${tags.join(" · ") || "—"}</span>`;
              relList.appendChild(row);
            }
            box.appendChild(relList);
          }
          right.appendChild(box);
        }

        split.append(left, right);
        shell.h.body.appendChild(split);
      });

      render();
    });

    if (buyOfficeMap) {
      // Reuse the informant's normal offer: confirmation, price, inventory and discovery.
      b.talkPerson(0x78);
      try { await b.questItem(); } finally { await b.closeTalk(); }
      b.after();
      continue;
    }
    if (pickJobIdx >= 0) {
      const wk = getWorkState(m);
      const k = wk.kindAt(pickJobIdx);
      g.commonSec = k + 1;
      setWorkCurParam(m, wk.paramAt(pickJobIdx));
      if (await office.event(6)) g.commonChap = getWorkState(m).curKind;
      g.commonSec = 0;
      b.after();
      continue;
    }
    break;
  }
}
