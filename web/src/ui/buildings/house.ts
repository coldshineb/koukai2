import { MenuId, DiscoveryFlag, GameConst, NobleFlag, SkillFlag, ItemId, PersonStat } from "../../model/flags.ts";
import { MessageId } from "../../text/message_ids.ts";
// ui/buildings/house.ts — 住宅一体化工作台
import { addCashClamped, revealEntireWorldMap } from "../../model/world_helpers.ts";
import { getWorkState } from "../../model/story/business.ts";
import { cleanText } from "../../text/text_util.ts";
import { createScrollMemory, preserveScroll } from "../modal_base/stack.ts";
import { getBuildingArtUrl, syncTabButtons } from "../modal_base/navigation.ts";
import { runDomStoryCard } from "../modal_base/cards.ts";
import { colonyEntry } from "../../game/list_rows.ts";
import type { House } from "../../scenes/house.ts";
import type { DiscoveryView } from "../../model/schema_views.ts";
import { capMsg, createWorkbenchShell, fmtMoneyPill } from "./shared.ts";
import { UI_STR } from "../strings.ts";
import { SEA_WORLD_W, EQUATOR_Y, GREENWICH_X } from "../../data/sea_map.ts";
// =========================================================================
// 9. 住宅一体化工作台 (House — 发现物收购 / 地图制作 / 测量技术 / 炮术)
// =========================================================================
export async function runDomHouseWorkbench(house: House): Promise<void> {
  const b = house.b, c = house.c, m = house.m, noble = house.noble!;
  const { art, sys } = c;
  const kind = noble.kind;
  const portName = cleanText(m.port(b.port).name);
  const nobleName = cleanText(noble.name);
  const hero = m.heroPerson();

  const tabLabels = kind === 0
    ? [
        ...c.menuItems!(MenuId.DISCOVERY_PATRON).slice(0, 3).map((x: string) => cleanText(x)),
        ...(m.isGaiden && b.port === 9 ? ["学交涉"] : []),
      ]
    : kind === 1
      ? [
          ...c.menuItems!(MenuId.CARTOGRAPHY_PATRON).slice(0, 4).map((x: string) => cleanText(x)),
          ...(m.isGaiden && b.port === 13 ? ["学会计"] : []),
        ]
      : [kind === 3 ? "炮术" : "测量技术"];

  const initGreet = (() => {
    if (kind === 0) return noble.flags & NobleFlag.CONTRACTED ? capMsg(c, 0x1de, hero.familyName) : capMsg(c, 0x1dd);
    if (kind === 1) return capMsg(c, noble.flags & NobleFlag.CONTRACTED ? 0x1ee : 0x1ed, hero.familyName);
    return capMsg(c, kind === 3 ? 0x2e7 : 0x2ee);
  })();

  let activeTab = 0;
  let selDiscIdx = 0;
  let reportedGeo = false;
  let speechText = "";
  let notice = initGreet;
  const scrollMem = createScrollMemory();

  for (;;) {
    const pendingStory = await new Promise<{ txt: string } | null>(resolve => {
      let settled = false;
      const finish = (story: { txt: string } | null) => {
        if (settled) return;
        settled = true;
        scrollMem.save();
        shell.h.close();
        resolve(story);
      };

      const shell = createWorkbenchShell(`${portName} · 住宅`, house.money, () => finish(null), getBuildingArtUrl(c, 7, b.p));
      scrollMem.attach(shell.h.body);

      const hasTreasureMap = () => {
        for (let i = 0; i < GameConst.INV_SLOTS; i++) {
          const v = m.inventory(i);
          if (v !== null && v >= ItemId.TREASURE_MAP_FIRST && v <= ItemId.TREASURE_MAP_LAST) return true;
        }
        return false;
      };

      const getReportableDiscs = () => {
        const out: number[] = [];
        for (let i = 0; i < 100; i++) {
          const f = m.discovery(i).flags;
          if (!(f & DiscoveryFlag.FOUND) && (f & DiscoveryFlag.KNOWN) && !(f & DiscoveryFlag.REPORTED)) out.push(i);
        }
        return out;
      };

      const render = () => scrollMem.run(`tab:${activeTab}`, () => {
        shell.moneyPill.textContent = fmtMoneyPill(house.money);
        shell.toastEl.textContent = notice;

        syncTabButtons(
          shell.toolbar,
          tabLabels.map((lbl: string, idx: number) => ({
            key: idx,
            label: lbl,
            active: activeTab === idx,
            className: "uw2-tab-btn",
            onClick: () => { activeTab = idx; speechText = ""; render(); },
          })),
        );

        shell.h.body.innerHTML = "";
        const split = document.createElement("div");
        split.className = "uw2-split";

        const left = document.createElement("div");
        left.className = "uw2-pane";
        const right = document.createElement("div");
        right.className = "uw2-pane";

        // 左栏：主人头像与基本信息（或发现物报告清单）
        const profile = document.createElement("div");
        profile.style.cssText = "display:flex;gap:14px;align-items:center;";
        const url = art?.portraitUrl?.(noble.portrait);
        if (url) {
          const img = document.createElement("img");
          img.className = "uw2-portrait-img";
          img.src = url;
          profile.appendChild(img);
        }
        const meta = document.createElement("div");
        meta.style.cssText = "display:flex;flex-direction:column;gap:4px;";
        meta.innerHTML =
          `<div class="uw2-detail-title">${nobleName}</div>` +
          (kind <= 1
            ? `<div class="uw2-detail-sub">${noble.flags & NobleFlag.CONTRACTED ? "已签约" : "未签约"}</div>`
            : `<div class="uw2-detail-sub">${kind === 3 ? "炮术指导" : "测量技术指导"}</div>`);
        profile.appendChild(meta);
        left.appendChild(profile);

        if (kind === 0 && activeTab === 1) {
          const discs = getReportableDiscs();
          const lt = document.createElement("div");
          lt.className = "uw2-pane-title";
          lt.textContent = `${tabLabels[1]} (${discs.length})`;
          left.appendChild(lt);

          const list = document.createElement("div");
          list.className = "uw2-list-col";
          if (!discs.length) {
            const emp = document.createElement("div");
            emp.className = "uw2-speech-box";
            emp.textContent = capMsg(c, 0x1e4);
            list.appendChild(emp);
          } else {
            if (selDiscIdx >= discs.length) selDiscIdx = 0;
            discs.forEach((n, idx) => {
              const d = m.discovery(n), v = d.importance;
              const kMul = (5 - (noble.flags & NobleFlag.REWARD_MASK)) * (v === 100 ? 4 : 1);
              const pay = kMul * v * 50;
              const name = colonyEntry(c, n).name;
              const row = document.createElement("button");
              row.className = `uw2-row-card ${idx === selDiscIdx ? "selected" : ""}`;
              row.innerHTML = `<span class="uw2-item-name">${name}</span><span class="uw2-item-price">${pay.toLocaleString()} 金币</span>`;
              row.addEventListener("click", () => { selDiscIdx = idx; speechText = ""; render(); });
              list.appendChild(row);
            });
          }
          left.appendChild(list);
        } else if (kind === 1) {
          const kvBox = document.createElement("div");
          kvBox.style.cssText = "display:flex;flex-direction:column;gap:8px;margin-top:8px;";
          const wk = getWorkState(m);
          const unrep = wk.exploreUnrep;
          const total = wk.exploreTotal;
          kvBox.innerHTML =
            `<div class="uw2-kv-row"><span class="uw2-kv-label">地图制作技能</span><span class="uw2-kv-val">${hero.skills & SkillFlag.CARTOGRAPHY ? "已习得" : "未习得"}</span></div>` +
            `<div class="uw2-kv-row"><span class="uw2-kv-label">未报告探索格数</span><span class="uw2-kv-val">${unrep}</span></div>` +
            `<div class="uw2-kv-row"><span class="uw2-kv-label">累计探索格数</span><span class="uw2-kv-val">${total} / 3300</span></div>`;
          left.appendChild(kvBox);
        } else if (kind >= 2) {
          const isGun = kind === 3;
          const req = isGun ? [75, 65, 80] : [70, 80, 70];
          const idxs = isGun ? house.skillStats.gunnery : house.skillStats.navigation;
          const learned = !!(hero.skills & (isGun ? SkillFlag.GUNNERY : SkillFlag.SURVEY));
          const kvBox = document.createElement("div");
          kvBox.style.cssText = "display:flex;flex-direction:column;gap:8px;margin-top:8px;";
          let html = `<div class="uw2-kv-row"><span class="uw2-kv-label">状态</span><span class="uw2-kv-val">${learned ? "已习得" : "未习得"}</span></div>`;
          for (let i = 0; i < 3; i++) {
            const sName = cleanText(house.stats[idxs[i]]);
            const cur = hero.getStats(idxs[i]);
            html += `<div class="uw2-kv-row"><span class="uw2-kv-label">${sName}</span><span class="uw2-kv-val" style="color:${cur >= req[i] ? "#247544" : "#b83d3d"};">${cur} / ${req[i]}</span></div>`;
          }
          html += `<div class="uw2-kv-row"><span class="uw2-kv-label">学费</span><span class="uw2-item-price">${house.fee().toLocaleString()} 金币</span></div>`;
          kvBox.innerHTML = html;
          left.appendChild(kvBox);
        }

        // 右栏：对应页签的操作面板
        const rt = document.createElement("div");
        rt.className = "uw2-pane-title";
        rt.textContent = tabLabels[activeTab];
        right.appendChild(rt);

        const renderKnowledgeSkillTab = (skillLabel: string, skillBit: number, minKnowledge: number) => {
          const curKnowledge = hero.getStats(PersonStat.Knowledge);
          const learned = !!(hero.skills & skillBit);
          const fee = house.fee();

          const kv = document.createElement("div");
          kv.style.cssText = "display:flex;flex-direction:column;gap:6px;";
          kv.innerHTML =
            `<div class="uw2-kv-row"><span class="uw2-kv-label">${cleanText(house.stats[PersonStat.Knowledge] || "知识")}</span><span class="uw2-kv-val" style="color:${curKnowledge >= minKnowledge ? "#247544" : "#b83d3d"};">${curKnowledge} / ${minKnowledge}</span></div>` +
            `<div class="uw2-kv-row"><span class="uw2-kv-label">学费</span><span class="uw2-item-price">${fee.toLocaleString()} 金币</span></div>`;
          right.appendChild(kv);

          const box = document.createElement("div");
          box.className = "uw2-speech-box";
          box.textContent = speechText || (learned ? capMsg(c, 0x2ef) : capMsg(c, 0x1f7, fee));
          right.appendChild(box);

          if (!learned) {
            const btn = document.createElement("button");
            btn.className = "uw2-btn uw2-btn-primary";
            btn.style.alignSelf = "flex-start";
            btn.textContent = `学习${skillLabel}（${fee.toLocaleString()} 金币）`;
            btn.addEventListener("click", () => {
              if (curKnowledge < minKnowledge) {
                speechText = capMsg(c, 0x2f0, house.stats[PersonStat.Knowledge], minKnowledge);
                notice = speechText;
                render();
                return;
              }
              if (house.money < fee) {
                speechText = capMsg(c, 0x1f8);
                notice = speechText;
                render();
                return;
              }
              house.money = (house.money - fee) | 0;
              hero.skills |= skillBit;
              b.p.panels();
              speechText = capMsg(c, 0x1fd);
              notice = speechText;
              render();
            });
            right.appendChild(btn);
          }
        };

        if (kind === 0) {
          if (activeTab === 0) {
            const box = document.createElement("div");
            box.className = "uw2-speech-box";
            box.textContent = speechText || (noble.flags & NobleFlag.CONTRACTED
              ? capMsg(c, 0x1de, hero.familyName)
              : `${capMsg(c, 0x1e0, hero.familyName)} ${capMsg(c, 0x1e1)}`);
            right.appendChild(box);
            if (!(noble.flags & NobleFlag.CONTRACTED)) {
              const btn = document.createElement("button");
              btn.className = "uw2-btn uw2-btn-primary";
              btn.style.alignSelf = "flex-start";
              btn.textContent = tabLabels[0];
              btn.addEventListener("click", () => {
                const maxNobles = m.isGaiden ? 22 : 20;
                for (let i = 0; i < maxNobles; i++) { const n = m.noble(i); if (n.kind === 0) n.flags &= ~NobleFlag.CONTRACTED; }
                noble.flags |= NobleFlag.CONTRACTED;
                speechText = capMsg(c, 0x1e3);
                notice = speechText;
                render();
              });
              right.appendChild(btn);
            }
          } else if (activeTab === 1) {
            const discs = getReportableDiscs();
            if (!(noble.flags & NobleFlag.CONTRACTED)) {
              const box = document.createElement("div");
              box.className = "uw2-speech-box";
              box.textContent = capMsg(c, 0x1dd);
              right.appendChild(box);
            } else if (!discs.length) {
              const box = document.createElement("div");
              box.className = "uw2-speech-box";
              box.textContent = speechText || capMsg(c, 0x1e4);
              right.appendChild(box);
            } else {
              const n = discs[selDiscIdx] ?? discs[0];
              const d = m.discovery(n), v = d.importance;
              const kMul = (5 - (noble.flags & NobleFlag.REWARD_MASK)) * (v === 100 ? 4 : 1);
              const pay = kMul * v * 50;
              const name = colonyEntry(c, n).name;
              const box = document.createElement("div");
              box.className = "uw2-speech-box";
              box.textContent = speechText || capMsg(c, 0x1e5);
              right.appendChild(box);

              const btn = document.createElement("button");
              btn.className = "uw2-btn uw2-btn-primary";
              btn.style.alignSelf = "flex-start";
              btn.textContent = `${tabLabels[1]}「${name}」（+${pay.toLocaleString()} 金币）`;
              btn.addEventListener("click", () => {
                speechText = capMsg(c, 0x1e6 + Math.trunc(v / 25), colonyEntry(c, n).name, pay);
                notice = speechText;
                house.money = addCashClamped(house.money, pay);
                const hd = m.heroInfo(), add = (v === 100 ? 15 : 8) * v;
                hd.adventureFame = hd.adventureFame + Math.min(GameConst.MAX_FAME - hd.adventureFame, add);
                d.flags |= DiscoveryFlag.REPORTED;
                b.p.panels();
                render();
              });
              right.appendChild(btn);
            }
          } else if (activeTab === 2) {
            const box = document.createElement("div");
            box.className = "uw2-speech-box";
            box.textContent = speechText || (noble.flags & NobleFlag.CONTRACTED ? capMsg(c, 0x1de, hero.familyName) : capMsg(c, 0x1dd));
            right.appendChild(box);
            if (noble.flags & NobleFlag.CONTRACTED) {
              const btn = document.createElement("button");
              btn.className = "uw2-btn uw2-btn-primary";
              btn.style.alignSelf = "flex-start";
              btn.textContent = tabLabels[2];
              btn.addEventListener("click", () => {
                const dir = c.menuItems!(MenuId.COORDINATE_DIRECTIONS);
                let d: DiscoveryView | null = null;
                for (let i = 0; i < 50; i++) { const dc = m.discovery(i); if (!(dc.flags & DiscoveryFlag.FOUND) && !(dc.flags & DiscoveryFlag.SEEN_AT_SEA)) { d = dc; break; } }
                if (!d) { speechText = capMsg(c, 0x1eb); notice = speechText; render(); return; }
                let ew, lon, ns, lat;
                if (sys.rng.random(80) > hero.getStats(7)) {
                  const roll = sys.rng.random(72);
                  ew = roll >= 36 ? 1 : 0;
                  lon = Math.abs(roll - 36) * 5;
                  const r = sys.rng.random(27);
                  ns = r >= 50 ? 2 : 3;
                  lat = Math.abs(r - 10) * 5;
                } else {
                  ew = 0;
                  let lonOffset = (d.x + (SEA_WORLD_W - GREENWICH_X)) % SEA_WORLD_W;
                  if (lonOffset > SEA_WORLD_W / 2) { ew = 1; lonOffset = SEA_WORLD_W - lonOffset; }
                  lon = Math.trunc(Math.trunc(lonOffset / 6) / 5) * 5;
                  const v = EQUATOR_Y - d.y;
                  ns = v >= 0 ? 2 : 3;
                  lat = Math.trunc(Math.trunc((Math.abs(v) << 3) / 0x39) / 5) * 5;
                }
                speechText = capMsg(c, 0x1ec, dir[ew], lon, dir[ns], lat);
                notice = speechText;
                render();
              });
              right.appendChild(btn);
            }
          } else if (activeTab === 3 && m.isGaiden && b.port === 9) {
            renderKnowledgeSkillTab("交涉", SkillFlag.NEGOTIATE, 80);
          }
        } else if (kind === 1) {
          if (activeTab === 0) {
            const box = document.createElement("div");
            box.className = "uw2-speech-box";
            box.textContent = speechText || (noble.flags & NobleFlag.CONTRACTED ? capMsg(c, 0x1ee, hero.familyName) : capMsg(c, 0x1ef));
            right.appendChild(box);
            if (!(noble.flags & NobleFlag.CONTRACTED)) {
              const btn = document.createElement("button");
              btn.className = "uw2-btn uw2-btn-primary";
              btn.style.alignSelf = "flex-start";
              btn.textContent = tabLabels[0];
              btn.addEventListener("click", () => {
                if (!(hero.skills & SkillFlag.CARTOGRAPHY)) { speechText = capMsg(c, 0x1f0); notice = speechText; render(); return; }
                const maxNobles = m.isGaiden ? 22 : 20;
                for (let i = 0; i < maxNobles; i++) { const n = m.noble(i); if (n.kind === 1) n.flags &= ~NobleFlag.CONTRACTED; }
                noble.flags |= NobleFlag.CONTRACTED;
                m.runtime.exploration.unreported = 0;
                speechText = capMsg(c, 0x1f4);
                notice = speechText;
                render();
              });
              right.appendChild(btn);
            }
          } else if (activeTab === 1) {
            const names = c.menuItems!(MenuId.SURVEY_SKILL_LABELS);
            const fee = house.fee();
            const kv = document.createElement("div");
            kv.style.cssText = "display:flex;flex-direction:column;gap:6px;";
            let html = "";
            for (let i = 0; i < 3; i++) {
              const cur = hero.getStats(house.skillStats.navigation[i]);
              html += `<div class="uw2-kv-row"><span class="uw2-kv-label">${cleanText(names[i])}</span><span class="uw2-kv-val" style="color:${cur >= 75 ? "#247544" : "#b83d3d"};">${cur} / 75</span></div>`;
            }
            html += `<div class="uw2-kv-row"><span class="uw2-kv-label">学费</span><span class="uw2-item-price">${fee.toLocaleString()} 金币</span></div>`;
            kv.innerHTML = html;
            right.appendChild(kv);

            const box = document.createElement("div");
            box.className = "uw2-speech-box";
            box.textContent = speechText || capMsg(c, 0x1f5);
            right.appendChild(box);

            if (!(hero.skills & SkillFlag.CARTOGRAPHY)) {
              const btn = document.createElement("button");
              btn.className = "uw2-btn uw2-btn-primary";
              btn.style.alignSelf = "flex-start";
              btn.textContent = `${tabLabels[1]}（${fee.toLocaleString()} 金币）`;
              btn.addEventListener("click", () => {
                for (let i = 0; i < 3; i++) {
                  if (hero.getStats(house.skillStats.navigation[i]) < 75) {
                    speechText = capMsg(c, 0x1f6, names[i]);
                    notice = speechText;
                    render();
                    return;
                  }
                }
                if (house.money < fee) { speechText = capMsg(c, 0x1f8); notice = speechText; render(); return; }
                house.money = (house.money - fee) | 0;
                hero.skills |= SkillFlag.CARTOGRAPHY;
                b.p.panels();
                speechText = capMsg(c, 0x1f7, fee);
                notice = speechText;
                render();
              });
              right.appendChild(btn);
            }
          } else if (activeTab === 2) {
            const unrep = getWorkState(m).exploreUnrep;
            const pay = (5 - (noble.flags & NobleFlag.REWARD_MASK)) * unrep * 20;
            const box = document.createElement("div");
            box.className = "uw2-speech-box";
            box.textContent = speechText || (unrep ? capMsg(c, 0x1fc, pay) : capMsg(c, 0x1fa));
            right.appendChild(box);
            if ((noble.flags & NobleFlag.CONTRACTED) && !reportedGeo && unrep > 0) {
              const btn = document.createElement("button");
              btn.className = "uw2-btn uw2-btn-primary";
              btn.style.alignSelf = "flex-start";
              btn.textContent = `${tabLabels[2]}（+${pay.toLocaleString()} 金币）`;
              btn.addEventListener("click", () => {
                reportedGeo = true;
                const total = getWorkState(m).exploreTotal;
                const hd = m.heroInfo();
                hd.adventureFame = hd.adventureFame + Math.min(GameConst.MAX_FAME - hd.adventureFame, 5 * unrep);
                const room = GameConst.MAX_CASH - house.money;
                house.money = (house.money + (room > pay ? pay : room)) | 0;
                m.runtime.exploration.unreported = 0;
                b.p.panels();
                if (total >= 3300) {
                  revealEntireWorldMap(m);
                  const txt = capMsg(c, 0x1fb);
                  speechText = capMsg(c, 0x1fc, pay);
                  notice = speechText;
                  finish({ txt });
                  return;
                }
                speechText = `${capMsg(c, 0x1fc, pay)} ${capMsg(c, 0x1fd)}`;
                notice = speechText;
                render();
              });
              right.appendChild(btn);
            }
          } else if (activeTab === 3) {
            const hasMap = hasTreasureMap();
            const box = document.createElement("div");
            box.className = "uw2-speech-box";
            box.textContent = speechText || (hasMap ? capMsg(c, 0x311) : capMsg(c, 0x1fa));
            right.appendChild(box);
            if (hasMap) {
              const btn = document.createElement("button");
              btn.className = "uw2-btn uw2-btn-primary";
              btn.style.alignSelf = "flex-start";
              btn.textContent = `${tabLabels[3]}（20,000 金币）`;
              btn.addEventListener("click", () => {
                if (house.money <= 20000) { speechText = capMsg(c, 0xef); notice = speechText; render(); return; }
                let idx = 0;
                for (; idx < GameConst.INV_SLOTS; idx++) { const v = m.inventory(idx); if (v !== null && v >= ItemId.TREASURE_MAP_FIRST && v <= ItemId.TREASURE_MAP_LAST) break; }
                const d = m.discovery(m.item(m.inventory(idx) ?? 0).power);
                let lonOffset = (d.x + (SEA_WORLD_W - GREENWICH_X)) % SEA_WORLD_W, latOffset = EQUATOR_Y - d.y, ew = 0x80;
                if (lonOffset > SEA_WORLD_W / 2) { ew = 0x81; lonOffset = SEA_WORLD_W - lonOffset; }
                const ns = latOffset >= 0 ? 0x7e : 0x7f;
                latOffset = Math.trunc((Math.abs(latOffset) << 3) / 0x39);
                lonOffset = (Math.trunc(Math.trunc(lonOffset / 6) / 5) + sys.rng.random(2)) * 5;
                latOffset = (Math.trunc(latOffset / 5) + sys.rng.random(2)) * 5;
                house.money = (house.money - 20000) | 0;
                speechText = c.composeText!(t => {
                  t.message(MessageId.TreasureMapLocationPrefix); t.message(ns, latOffset); t.message(ew, lonOffset); t.message(MessageId.TreasureMapLocationSuffix);
                }).trim();
                notice = speechText;
                render();
              });
              right.appendChild(btn);
            }
          } else if (activeTab === 4 && m.isGaiden && b.port === 13) {
            renderKnowledgeSkillTab("会计", SkillFlag.ACCOUNTING, 90);
          }
        } else {
          // 种类 2 测量技术 / 种类 3 炮术
          const isGun = kind === 3;
          const M = isGun
            ? { ask: 0x2e7, done: 0x2e8, lack: 0x2e9, poor: 0x2eb, ok: 0x2ec, bye: 0x2ed, bit: SkillFlag.GUNNERY, req: [75, 65, 80], idx: house.skillStats.gunnery }
            : { ask: 0x2ee, done: 0x2ef, lack: 0x2f0, poor: 0x1f8, ok: 0x1f9, bye: 0x2f1, bit: SkillFlag.SURVEY, req: [70, 80, 70], idx: house.skillStats.navigation };
          const learned = !!(hero.skills & M.bit);
          const fee = house.fee();

          const box = document.createElement("div");
          box.className = "uw2-speech-box";
          box.textContent = speechText || (learned ? capMsg(c, M.done) : capMsg(c, M.ask));
          right.appendChild(box);

          if (!learned) {
            const btn = document.createElement("button");
            btn.className = "uw2-btn uw2-btn-primary";
            btn.style.alignSelf = "flex-start";
            btn.textContent = `${tabLabels[0]}（${fee.toLocaleString()} 金币）`;
            btn.addEventListener("click", () => {
              for (let i = 0; i < 3; i++) {
                if (hero.getStats(M.idx[i]) < M.req[i]) {
                  speechText = capMsg(c, M.lack, house.stats[M.idx[i]], M.req[i]);
                  notice = speechText;
                  render();
                  return;
                }
              }
              if (house.money < fee) { speechText = capMsg(c, M.poor); notice = speechText; render(); return; }
              house.money = (house.money - fee) | 0;
              hero.skills |= M.bit;
              b.p.panels();
              speechText = capMsg(c, M.bye);
              notice = speechText;
              render();
            });
            right.appendChild(btn);
          }

          // 外传 0x42BF35: 汉堡 (port=35) 沃尔夫博士特殊改良火药选项
          if (isGun && m.isGaiden && b.port === 35 && m.globals.hero === 1 && m.gaidenExt?.wolfGunpowderFlag) {
            const gBtn = document.createElement("button");
            gBtn.className = "uw2-btn uw2-btn-primary";
            gBtn.style.cssText = "align-self:flex-start;margin-top:8px;";
            gBtn.textContent = "领取改良火药（补满舰队弹药）";
            gBtn.addEventListener("click", () => {
              for (let s = 0; s < GameConst.FLEET_SHIPS; s++) {
                const cs = m.crewSlot(s);
                if (cs.captain !== GameConst.EMPTY_SLOT) {
                  cs.ammo = Math.max(cs.ammo, 200);
                }
              }
              speechText = "沃尔夫博士：「改良火药已经全部装船完毕，定能击穿洋上要塞的装甲！」";
              notice = "舰队火炮弹药已补充至满编。";
              b.p.panels();
              render();
            });
            right.appendChild(gBtn);
          }
        }

        split.append(left, right);
        shell.h.body.appendChild(split);
      });

      render();
    });

    if (pendingStory) {
      await runDomStoryCard(art, 0x3f, pendingStory.txt, "世界地图完成");
      continue;
    }
    b.after();
    break;
  }
}

const PIRATE_RANK_THRESHOLDS = [30, 80, 200, 200] as const;

/** 外传特殊住宅工作台: 阿尔及尔海盗总部 (port=4) / 热那亚贝尔蒂家 (port=8) / 沃尔夫实验室 */
export async function runDomGaidenSpecialHouse(
  house: House,
  mode: "pirate_hq" | "miranda_home" | "wolf_lab" | "generic",
): Promise<void> {
  const b = house.b, c = house.c, m = house.m, noble = house.noble;
  const { art } = c;
  const portName = cleanText(m.port(b.port).name);
  const hero = m.heroPerson();
  const heroId = m.globals.hero;
  const titleMap: Record<typeof mode, string> = {
    pirate_hq: `${portName} · 海盗总部`,
    miranda_home: `${portName} · 贝尔蒂家`,
    wolf_lab: `${portName} · 沃尔夫研究室`,
    generic: `${portName} · 住宅`,
  };
  const fallbackPortrait = mode === "pirate_hq" ? 127 : mode === "miranda_home" ? 152 : (noble?.portrait ?? 152);
  const hostName = mode === "pirate_hq"
    ? "希尔顿·雷斯"
    : mode === "miranda_home"
      ? "弗里奥·贝尔蒂"
      : cleanText(noble?.name ?? "");

  let speechText = mode === "pirate_hq"
    ? (heroId === 1
        ? "希尔顿·雷斯：「萨尔瓦多，阿尔及尔海盗的旗帜绝不能倒下。去地中海闯出名堂吧！」"
        : "海盗卫兵：「这里是阿尔及尔海盗总部，外人少来凑热闹。」")
    : mode === "miranda_home"
      ? (heroId === 0
          ? "弗里奥·贝尔蒂：「米兰达，出海要多保重！不管遇到什么困难，贝尔蒂家永远是你的港湾。」"
          : "「贝尔蒂家目前只有托尼在看家。」")
      : "「欢迎光临。」";
  let notice = speechText;

  await new Promise<void>(resolve => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      shell.h.close();
      resolve();
    };
    const shell = createWorkbenchShell(titleMap[mode], house.money, finish, getBuildingArtUrl(c, 7, b.p));

    const render = () => preserveScroll(shell.h.body, () => {
      shell.moneyPill.textContent = fmtMoneyPill(house.money);
      shell.toastEl.textContent = notice;
      shell.toolbar.innerHTML = "";
      shell.h.body.innerHTML = "";

      const split = document.createElement("div");
      split.className = "uw2-split";
      const left = document.createElement("div");
      left.className = "uw2-pane";
      const right = document.createElement("div");
      right.className = "uw2-pane";

      const profile = document.createElement("div");
      profile.style.cssText = "display:flex;gap:14px;align-items:center;";
      const url = art?.portraitUrl?.(fallbackPortrait);
      if (url) {
        const img = document.createElement("img");
        img.className = "uw2-portrait-img";
        img.src = url;
        profile.appendChild(img);
      }
      const meta = document.createElement("div");
      meta.style.cssText = "display:flex;flex-direction:column;gap:4px;";
      const subText = mode === "pirate_hq" ? "阿尔及尔海盗首领" : mode === "miranda_home" ? "热那亚商船船长" : "外传人物";
      meta.innerHTML = `<div class="uw2-detail-title">${hostName}</div><div class="uw2-detail-sub">${subText}</div>`;
      profile.appendChild(meta);
      left.appendChild(profile);

      if (mode === "pirate_hq" && heroId === 1) {
        const hd = m.heroData(1);
        const ext = m.gaidenExt;
        const rank = Math.max(0, Math.min(3, hd.rank));
        const total = ext?.tributeTotal ?? 0;
        const nextNeed = rank < 3 ? Math.max(0, PIRATE_RANK_THRESHOLDS[rank] - total) : 0;
        const kv = document.createElement("div");
        kv.style.cssText = "display:flex;flex-direction:column;gap:8px;margin-top:10px;";
        kv.innerHTML =
          `<div class="uw2-kv-row"><span class="uw2-kv-label">海盗等级</span><span class="uw2-kv-val">${UI_STR.pirateRanks[rank]} (${rank}/3)</span></div>` +
          `<div class="uw2-kv-row"><span class="uw2-kv-label">累计上缴金块</span><span class="uw2-kv-val">${total} 金块</span></div>` +
          `<div class="uw2-kv-row"><span class="uw2-kv-label">距下一等级</span><span class="uw2-kv-val">${rank >= 3 ? "已达最高等级（免缴贡金）" : `${nextNeed} 金块`}</span></div>`;
        left.appendChild(kv);

        const rt = document.createElement("div");
        rt.className = "uw2-pane-title";
        rt.textContent = "海盗总部事务";
        right.appendChild(rt);

        const box = document.createElement("div");
        box.className = "uw2-speech-box";
        box.textContent = speechText;
        right.appendChild(box);

        if (rank < 3) {
          const btn = document.createElement("button");
          btn.className = "uw2-btn uw2-btn-primary";
          btn.style.alignSelf = "flex-start";
          btn.textContent = "主动上缴 10 金块（100,000 金币）";
          btn.disabled = house.money < 100000;
          btn.addEventListener("click", () => {
            if (house.money < 100000) return;
            house.money = (house.money - 100000) | 0;
            const newTotal = (ext?.tributeTotal ?? 0) + 10;
            let newRank = 0;
            if (newTotal >= 200) newRank = 3;
            else if (newTotal >= 80) newRank = 2;
            else if (newTotal >= 30) newRank = 1;
            hd.rank = newRank;
            if (ext) {
              ext.tributeTotal = newTotal;
              ext.pirateRank = newRank;
            }
            speechText = newRank > rank
              ? `希尔顿·雷斯：「干得好！你现在已经晋升为「${UI_STR.pirateRanks[newRank]}」等级的海盗了！」`
              : `希尔顿·雷斯：「收下了这 10 个金块，累计已上缴 ${newTotal} 金块。继续努力！」`;
            notice = speechText;
            b.p.panels();
            render();
          });
          right.appendChild(btn);
        }
      } else {
        const rt = document.createElement("div");
        rt.className = "uw2-pane-title";
        rt.textContent = mode === "miranda_home" ? "家中叙旧" : "会客";
        right.appendChild(rt);

        const box = document.createElement("div");
        box.className = "uw2-speech-box";
        box.textContent = speechText;
        right.appendChild(box);

        if (mode === "miranda_home" && heroId === 0) {
          const kv = document.createElement("div");
          kv.style.cssText = "display:flex;flex-direction:column;gap:8px;margin-top:10px;";
          kv.innerHTML =
            `<div class="uw2-kv-row"><span class="uw2-kv-label">当前章节</span><span class="uw2-kv-val">第 ${m.globals.heroChap + 1} 章</span></div>` +
            `<div class="uw2-kv-row"><span class="uw2-kv-label">航海等级</span><span class="uw2-kv-val">Lv.${hero.navLevel}</span></div>` +
            `<div class="uw2-kv-row"><span class="uw2-kv-label">战斗等级</span><span class="uw2-kv-val">Lv.${hero.battleLevel}</span></div>`;
          left.appendChild(kv);
        }
      }

      split.append(left, right);
      shell.h.body.appendChild(split);
    });

    render();
  });
  b.after();
}
