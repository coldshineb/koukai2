// ui/hud.ts — 港口/海面主 HUD、标题菜单、主人公选择与环境设定弹窗
import { GameConst, SeaFlag2, ShipSlotFlag } from "../model/flags.ts";
import { fleetByAddr, fleetShipSlot, getSeaEnv, getWorkState, personRawBytes, toS16, WorldConst } from "../model/world_helpers.ts";
import { decodeCleanCstr, toSimp } from "./text_util.ts";
import { createDomModal, hasDom, getPersonPortraitSrc, isWorldInputLocked } from "./modals.ts";
import { hideDomBattleHud } from "./battle_hud.ts";
import { PortMove } from "../scenes/portmove.js";
import { getBuildBadgeLabel, getBuildInfo } from "../core/build_info.ts";
import type { UserPrefs } from "../core/prefs.ts";
import {
  getCachedUpdateResult,
  isUpdateAvailableForUser,
  subscribeUpdateResult,
  type UpdateCheckResult,
} from "../core/updater.ts";

let hudRoot: HTMLElement | null = null;
let tlWrapEl: HTMLElement | null = null;
let tlEl: HTMLElement | null = null;
let statusStripEl: HTMLElement | null = null;
let trWrapEl: HTMLElement | null = null;
let trEl: HTMLElement | null = null;
let pmEl: HTMLElement | null = null;
let pmToggleEl: HTMLButtonElement | null = null;
let seaStatsExpanded = false;
let blWrapEl: HTMLElement | null = null;
let blEl: HTMLElement | null = null;
let blToolsEl: HTMLElement | null = null;
let brWrapEl: HTMLElement | null = null;
let seaCtxEl: HTMLElement | null = null;
let seaBarEl: HTMLElement | null = null;
let brEl: HTMLElement | null = null;
let lastTlKey = "";
let lastStatusKey = "";
let lastTrKey = "";
let lastPmKey = "";
let lastBlKey = "";
let lastBlToolsKey = "";
let lastSeaCtxKey = "";
let lastSeaBarKey = "";
let currentSys: any = null;
let currentScene: any = null;

const SVG_LORD = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 18h16l-1.5-9-4 3.5L12 6l-2.5 6.5-4-3.5L4 18z"/></svg>`;
const SVG_MAP = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"/><line x1="8" y1="2" x2="8" y2="18"/><line x1="16" y1="6" x2="16" y2="22"/></svg>`;
const SVG_SURVEY = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="7"/><line x1="12" y1="2" x2="12" y2="6"/><line x1="12" y1="18" x2="12" y2="22"/><line x1="2" y1="12" x2="6" y2="12"/><line x1="18" y1="12" x2="22" y2="12"/><circle cx="12" cy="12" r="2"/></svg>`;

const BLD_NAMES = [
  "交易所", "酒馆", "造船厂", "码头",
  "旅馆", "王宫", "事务所", "住宅",
  "银行", "道具店", "教会", "占卜师",
];

// 底部常驻 3 枚主指令按钮：情报 / 经营 / 随身物（F1-F4 快捷键仍全数兼容）
const CMD_DEFS: Array<{ label: string; action: any }> = [
  { label: "情报", action: "info" },
  { label: "经营", action: "manage" },
  { label: "随身物", action: "belongings" },
];

const DIR_LABELS = ["北", "东北", "东", "东南", "南", "西南", "西", "西北"];

function dispatchHudAction(action: any): void {
  if (!currentScene) return;
  if (currentSys?.mouse) currentSys.mouse.lastClick = null;
  currentScene.pendingCmd = action;
}

function isHudHotkeysBlocked(): boolean {
  if (isWorldInputLocked()) return true;
  if (currentScene?.c?.scr?.wideDialog) return true;
  return false;
}

function bindHudInteractive(el: HTMLElement, getAction: () => any, isDisabled?: () => boolean): void {
  let pressedDuringPrompt = false;
  el.addEventListener("pointerdown", e => {
    e.stopPropagation();
    pressedDuringPrompt = isHudHotkeysBlocked();
    if (pressedDuringPrompt) e.preventDefault();
  });
  el.addEventListener("mousedown", e => e.stopPropagation());
  el.addEventListener("click", e => {
    e.stopPropagation();
    const startedDuringPrompt = e.detail !== 0 && pressedDuringPrompt;
    pressedDuringPrompt = false;
    if (startedDuringPrompt || isHudHotkeysBlocked() || isDisabled?.()) return;
    const action = getAction();
    if (action !== null && action !== undefined) dispatchHudAction(action);
  });
}

/** 顶部栏「返回标题」按钮触发 */
export function requestReturnToTitle(): void {
  if (!currentScene || !hudRoot || hudRoot.style.display === "none" || isHudHotkeysBlocked()) {
    currentScene?.c?.shell?.showToast?.("请先关闭当前界面后再返回标题");
    return;
  }
  dispatchHudAction("quit");
}

/** 从顶部「存档管理」请求读取指定槽位（需避开浮动对话/叠加弹窗） */
export function requestLoadSlot(slotKey: number | "auto"): boolean {
  if (!currentScene || !hudRoot || hudRoot.style.display === "none" || currentScene.c?.scr?.wideDialog) {
    return false;
  }
  if (typeof document !== "undefined" && document.querySelectorAll(".uw2-modal-backdrop").length > 1) {
    return false;
  }
  dispatchHudAction({ type: "loadSlot", slotKey });
  return true;
}

function ensureHudRoot(): HTMLElement | null {
  if (!hasDom()) return null;
  const host = document.getElementById("uw2-overlay");
  if (!host) return null;
  if (hudRoot && hudRoot.parentElement === host) return hudRoot;

  hudRoot = document.createElement("div");
  hudRoot.className = "uw2-world-hud";

  tlWrapEl = document.createElement("div");
  tlWrapEl.className = "uw2-hud-tl-wrap";

  tlEl = document.createElement("div");
  tlEl.className = "uw2-card uw2-hud-card uw2-hud-tl";
  tlEl.setAttribute("role", "button");
  tlEl.tabIndex = 0;
  tlEl.title = "主公情报 (C)";
  bindHudInteractive(tlEl, () => "lord");
  tlEl.addEventListener("keydown", e => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      e.stopPropagation();
      if (!isHudHotkeysBlocked()) dispatchHudAction("lord");
    }
  });

  statusStripEl = document.createElement("div");
  statusStripEl.className = "uw2-hud-status-strip";
  statusStripEl.style.display = "none";

  tlWrapEl.append(tlEl, statusStripEl);

  trWrapEl = document.createElement("div");
  trWrapEl.className = "uw2-hud-tr-wrap";

  trEl = document.createElement("div");
  trEl.className = "uw2-card uw2-hud-card";

  pmToggleEl = document.createElement("button");
  pmToggleEl.type = "button";
  pmToggleEl.className = "uw2-btn uw2-hud-pm-toggle";
  pmToggleEl.style.display = "none";
  pmToggleEl.addEventListener("pointerdown", e => e.stopPropagation());
  pmToggleEl.addEventListener("mousedown", e => e.stopPropagation());
  pmToggleEl.addEventListener("click", e => {
    e.stopPropagation();
    seaStatsExpanded = !seaStatsExpanded;
    hudRoot?.classList.toggle("compact-sea", !seaStatsExpanded);
    if (pmToggleEl) pmToggleEl.textContent = seaStatsExpanded ? "收起船况 ▴" : "船况详情 ▾";
  });

  pmEl = document.createElement("div");
  pmEl.className = "uw2-card uw2-hud-pm";

  trWrapEl.append(trEl, pmToggleEl, pmEl);

  blWrapEl = document.createElement("div");
  blWrapEl.className = "uw2-hud-bl-wrap";

  blEl = document.createElement("div");
  blEl.className = "uw2-card uw2-hud-compass";

  blToolsEl = document.createElement("div");
  blToolsEl.className = "uw2-hud-bl-tools";

  blWrapEl.append(blEl, blToolsEl);

  brWrapEl = document.createElement("div");
  brWrapEl.className = "uw2-hud-br-wrap";

  seaCtxEl = document.createElement("div");
  seaCtxEl.className = "uw2-hud-seactx";
  seaCtxEl.style.display = "none";

  seaBarEl = document.createElement("div");
  seaBarEl.className = "uw2-hud-seabar";
  seaBarEl.style.display = "none";

  brEl = document.createElement("div");
  brEl.className = "uw2-hud-cmdbar";
  CMD_DEFS.forEach(({ label, action }) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "uw2-btn uw2-hud-cmdbtn";
    btn.textContent = label;
    bindHudInteractive(btn, () => action);
    brEl!.appendChild(btn);
  });

  brWrapEl.append(seaCtxEl, seaBarEl, brEl);

  if (!(window as any).__uw2CmdKeyHooked) {
    (window as any).__uw2CmdKeyHooked = true;
    window.addEventListener("keydown", e => {
      if (isHudHotkeysBlocked()) return;
      if (!hudRoot || hudRoot.style.display === "none") return;
      if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      const atSea = hudRoot.classList.contains("at-sea");
      const g = currentScene?.m?.globals;
      const landed = Boolean(g && (g.seaFlags2 & SeaFlag2.LANDED_MASK));

      let action: any = null;
      if (e.key === "F1") action = 0;
      else if (e.key === "F2") action = 1;
      else if (e.key === "F3") action = 2;
      else if (e.key === "F4") action = atSea ? 3 : "belongings";
      else if (e.code === "KeyM") {
        const canWorld = Boolean(currentScene && getWorkState(currentScene.m).exploreTotal);
        if (canWorld) action = "map";
      } else if (e.code === "KeyB" || e.code === "KeyI") action = "belongings";
      else if (e.code === "KeyC") action = "lord";
      else if (e.code === "Space" && atSea && !landed) action = "stopToggle";

      if (action === null) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      dispatchHudAction(action);
    }, true);
  }

  hudRoot.append(tlWrapEl, trWrapEl, blWrapEl, brWrapEl);
  host.appendChild(hudRoot);
  return hudRoot;
}

export function hideDomWorldHud() {
  if (hudRoot) hudRoot.style.display = "none";
}

export function syncDomWorldHud(scene: any, atSea: boolean) {
  hideDomBattleHud();
  const root = ensureHudRoot();
  if (!root || !tlEl || !trEl || !pmEl || !blEl) return;
  scene?.c?.shell?.syncInGame?.(true);
  root.style.display = "block";
  root.classList.toggle("at-sea", atSea);
  root.classList.toggle("compact-sea", atSea && !seaStatsExpanded);
  if (pmToggleEl) {
    pmToggleEl.style.display = atSea ? "" : "none";
    if (atSea) pmToggleEl.textContent = seaStatsExpanded ? "收起船况 ▴" : "船况详情 ▾";
  }

  const c = scene.c, st = c.state, m = st.model, rt = c.rt, art = c.art, codec = c.codec;
  currentSys = c.sys;
  currentScene = scene;
  const cm = scene.commandsObj?.() ?? scene.commands;

  // 1. 左上：头像 + 日期时刻 + 声望/金块/金币 + 点击直达主公情报
  const heroId = m.globals.hero;
  const months = scene.months ?? [];
  const monthStr = months[rt.month] ? decodeCleanCstr(codec, months[rt.month]) : `${rt.month + 1}`;
  const t = rt.time;
  const hh = ((Math.floor(t / 3) + 11) % 12) + 1;
  const mm = String((t % 3) * 20).padStart(2, "0");
  const ap = t >= 0x24 ? "PM" : "AM";
  const dateOnlyText = `A.D.${rt.year + 1501} ${monthStr} ${rt.day + 1}`;
  const dateText = atSea ? dateOnlyText : `${dateOnlyText}  ${hh}:${mm}${ap}`;
  const hd = m.heroInfo();
  const fame = Math.max(hd.tradeFame, hd.pirateFame, hd.adventureFame);
  const money = m.globals.money;
  const bars = Math.trunc(money / 10000);
  const gold = money % 10000;

  const ss = atSea ? scene._seaStats : null;
  let seaWater = ss?.water ?? 0;
  let seaFood = ss?.food ?? 0;
  let seaLumber = ss?.lumber ?? 0;
  let seaAmmo = ss?.ammo ?? 0;
  if (atSea && scene.fleet) {
    const fl = fleetByAddr(m, scene.fleet);
    let w = 0, f = 0, l = 0, a = 0;
    for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
      const slot = fleetShipSlot(fl, i);
      if ((slot.flags & ShipSlotFlag.STATE_MASK) !== ShipSlotFlag.ACTIVE) continue;
      const crew = m.crewSlot(i);
      w = (w + crew.water) & 0xffff;
      f = (f + crew.food) & 0xffff;
      l = (l + crew.material) & 0xffff;
      a = (a + crew.ammo) & 0xffff;
    }
    seaWater = Math.floor(w / 10);
    seaFood = Math.floor(f / 10);
    seaLumber = toS16(l);
    seaAmmo = toS16(a);
  }
  const hdPor = art?.hdPortraits ? 1 : 0;
  const tlKey = atSea && ss
    ? `S|${heroId}|${hdPor}|${dateText}|${seaWater}|${seaFood}|${seaLumber}|${seaAmmo}`
    : `P|${heroId}|${hdPor}|${dateText}|${fame}|${bars}|${gold}`;
  if (tlKey !== lastTlKey) {
    lastTlKey = tlKey;
    tlEl.innerHTML = "";
    const img = document.createElement("img");
    img.className = "uw2-portrait-img uw2-hud-portrait";
    void getPersonPortraitSrc(art, personRawBytes(m.person(heroId))).then(src => { if (src) img.src = src; });

    const info = document.createElement("div");
    info.className = "uw2-hud-tl-info";
    const headHtml = `<div class="uw2-hud-tl-head"><div class="uw2-hud-tl-date">${dateText}</div><span class="uw2-hud-lord-badge">${SVG_LORD}<span>主公</span></span></div>`;
    if (atSea && ss) {
      info.innerHTML = `${headHtml}
        <div class="uw2-hud-tl-grid">
          <span style="white-space:nowrap;">水 <b style="color:${seaWater <= 10 ? "#b83d3d" : "#2a6bb8"};">${seaWater}</b></span>
          <span style="white-space:nowrap;">粮食 <b style="color:${seaFood <= 10 ? "#b83d3d" : "#247544"};">${seaFood}</b></span>
          <span style="white-space:nowrap;">物资 <b>${seaLumber}</b></span>
          <span style="white-space:nowrap;">炮弹 <b>${seaAmmo}</b></span>
        </div>
      `;
    } else {
      info.innerHTML = `${headHtml}
        <div class="uw2-hud-tl-grid">
          <span style="white-space:nowrap;">声望 <b>${fame}</b></span>
          <span style="white-space:nowrap;">金块 <b style="color:#8a5d17;">${bars}</b></span>
          <span style="white-space:nowrap;">金币 <b style="color:#8a5d17;">${gold}</b></span>
        </div>
      `;
    }
    tlEl.append(img, info);
  }

  // 1b. 左上状态条（海上委任 / 停船 / 暴风雨・鼠患・坏血病道具一键使用）
  if (statusStripEl) {
    const g = m.globals;
    const isLanded = Boolean(g.seaFlags2 & SeaFlag2.LANDED_MASK);
    const isDelegated = Boolean(g.seaFlags2 & 0x80);
    const isStopped = Boolean(g.seaFlags2 & 0x20) && !isLanded;
    const delegatedName = atSea && isDelegated ? (scene.delegatedPortName?.() ?? "") : "";
    const disasters: Array<{ kind: string; label: string; itemId: number; hasItem: boolean; itemName: string }> =
      atSea && cm?.activeSeaDisasters ? cm.activeSeaDisasters() : [];
    const statusKey = atSea
      ? `${isDelegated ? 1 : 0}:${delegatedName}|${isStopped ? 1 : 0}|` +
        disasters.map(d => `${d.kind}:${d.hasItem ? 1 : 0}`).join(",")
      : "PORT";
    if (statusKey !== lastStatusKey) {
      lastStatusKey = statusKey;
      statusStripEl.replaceChildren();
      if (!atSea || (!isDelegated && !isStopped && !disasters.length)) {
        statusStripEl.style.display = "none";
      } else {
        statusStripEl.style.display = "flex";
        if (isDelegated) {
          const pill = document.createElement("div");
          pill.className = "uw2-hud-status-pill is-nav";
          const txt = document.createElement("span");
          txt.textContent = delegatedName ? `自动航行 · ${delegatedName}` : "自动航行";
          const cancelBtn = document.createElement("button");
          cancelBtn.type = "button";
          cancelBtn.className = "uw2-hud-status-act";
          cancelBtn.textContent = "取消";
          bindHudInteractive(cancelBtn, () => "cancelDelegate");
          pill.append(txt, cancelBtn);
          statusStripEl.append(pill);
        } else if (isStopped) {
          const pill = document.createElement("button");
          pill.type = "button";
          pill.className = "uw2-hud-status-pill is-nav is-clickable";
          pill.textContent = "已停船 · 起航";
          pill.title = "点击起航 (Space)";
          bindHudInteractive(pill, () => "stopToggle");
          statusStripEl.append(pill);
        }
        for (const d of disasters) {
          const pill = document.createElement("div");
          pill.className = "uw2-hud-status-pill is-danger";
          const lbl = document.createElement("span");
          lbl.textContent = `⚠ ${d.label}`;
          pill.append(lbl);
          if (d.hasItem) {
            const useBtn = document.createElement("button");
            useBtn.type = "button";
            useBtn.className = "uw2-hud-status-act";
            useBtn.textContent = `使用${d.itemName}`;
            bindHudInteractive(useBtn, () => ({ type: "medicine", itemId: d.itemId }));
            pill.append(useBtn);
          }
          statusStripEl.append(pill);
        }
      }
    }
  }

  // 2. 右上：港情（含商业/工业投资额）+ 港内置筑一键直达  或  海上气象
  if (!atSea) {
    const P = scene.port;
    if (P >= WorldConst.TOTAL_PORTS) return;
    const portName = decodeCleanCstr(codec, m.port(P).nameBytes);
    const E = P < 100 ? m.portEconomy(P) : null;
    const regionName = E ? toSimp(c.messageText(0x181 + E.priceRegion).trim()) : "补给港";
    let avgPrice = 100;
    const com = E ? (E.commerce << 16) >> 16 : 0;
    const ind = E ? (E.industry << 16) >> 16 : 0;
    const comInv = E ? E.commerceInvest : 0;
    const indInv = E ? E.industryInvest : 0;
    if (E) {
      let sum = 0;
      for (let i = 0; i < 10; i++) sum += E.getPrices(i);
      avgPrice = Math.trunc(sum / 10) + 50;
    }
    const trKey = `P|${P}|${portName}|${regionName}|${com}|${ind}|${comInv}|${indInv}|${avgPrice}`;
    if (trKey !== lastTrKey) {
      lastTrKey = trKey;
      trEl.innerHTML = `
        <div style="display:flex;flex-direction:column;gap:5px;width:100%;">
          <div style="display:flex;justify-content:space-between;align-items:baseline;gap:12px;">
            <span style="font-size:19px;font-weight:700;color:var(--uw2-ink);">${portName}</span>
            <span style="font-size:13.5px;font-weight:600;color:#7a4e10;">${regionName}</span>
          </div>
          ${E ? `
          <div style="display:flex;justify-content:space-between;font-size:14.5px;color:var(--uw2-ink);">
            <span>商业 <b>${com}</b> <small style="color:#7a4e10;font-size:12.5px;">(投资 ${comInv})</small></span>
            <span>物价 <b style="color:#8a5d17;">${avgPrice}%</b></span>
          </div>
          <div style="display:flex;justify-content:space-between;font-size:14.5px;color:var(--uw2-ink);">
            <span>工业 <b>${ind}</b> <small style="color:#7a4e10;font-size:12.5px;">(投资 ${indInv})</small></span>
          </div>` : ""}
        </div>
      `;
    }

    // 港内置筑一键直达（只在允许港内移动时显示）
    if (PortMove.enabled(c) && scene.door) {
      const items: { k: number; open: boolean; ok: boolean }[] = [];
      for (let k = 0; k < 12; k++) {
        if (!PortMove.present(scene, k)) continue;
        items.push({ k, open: !!scene.isOpen?.(k), ok: PortMove.reachable(scene, k) });
      }
      const pmKey = `${m.isGaiden ? "G" : "U"}|${P}|${rt.time}|${scene.hx},${scene.hy},${scene.vx},${scene.vy}|` + items.map(x => `${x.k}:${x.open ? 1 : 0}${x.ok ? 1 : 0}`).join(",");
      pmEl.style.display = items.length ? "grid" : "none";
      pmEl.style.gridTemplateColumns = items.length === 1 ? "1fr" : "";
      pmEl.style.gap = "";
      if (pmKey !== lastPmKey) {
        lastPmKey = pmKey;
        pmEl.innerHTML = "";
        for (const it of items) {
          const btn = document.createElement("button");
          btn.className = `uw2-pm-btn ${it.open ? "open" : "closed"}`;
          btn.disabled = !it.ok;
          const bldLabel =
            it.k === 7 && m.isGaiden
              ? P === 4
                ? "海盗总部"
                : P === 8
                  ? "贝尔蒂家"
                  : BLD_NAMES[it.k]
              : BLD_NAMES[it.k] || "";
          btn.innerHTML = `<span class="uw2-pm-dot"></span><span>${bldLabel}</span>`;
          btn.addEventListener("pointerdown", e => e.stopPropagation());
          btn.addEventListener("mousedown", e => e.stopPropagation());
          btn.addEventListener("click", e => {
            e.stopPropagation();
            if (isWorldInputLocked()) return;
            if (!currentScene || currentScene.c?.scr?.wideDialog) return;
            currentScene.pmTarget = it.k;
          });
          pmEl.appendChild(btn);
        }
      }
    } else {
      pmEl.style.display = "none";
    }
  } else {
    const { windDir, windStr, curDir, curStr, daysAtSea: days } = getSeaEnv(m);
    const fl = fleetByAddr(m, scene.fleet);
    const headDir = fl.dir;
    const spd = (scene.speed + 1) >> 1;
    const trKey = `S|${windDir}|${windStr}|${curDir}|${curStr}|${headDir}|${spd}|${days}`;
    if (trKey !== lastTrKey) {
      lastTrKey = trKey;
      const arrowSvg = (dir: number, active: boolean, color: string) => active && dir < 8
        ? `<svg class="uw2-hud-sea-svg" viewBox="0 0 28 28" aria-hidden="true">
             <circle cx="14" cy="14" r="12" fill="rgba(255,252,244,0.9)" stroke="#b3873a" stroke-width="1.3"/>
             <g transform="rotate(${dir * 45} 14 14)">
               <polygon points="14,4 18.5,18 14,15 9.5,18" fill="${color}"/>
             </g>
           </svg>`
        : `<svg class="uw2-hud-sea-svg" viewBox="0 0 28 28" aria-hidden="true">
             <circle cx="14" cy="14" r="12" fill="rgba(255,252,244,0.75)" stroke="#b3873a" stroke-width="1.3"/>
             <circle cx="14" cy="14" r="3" fill="#8a7a62"/>
           </svg>`;
      trEl.innerHTML = `
        <div class="uw2-hud-sea-env">
          <div style="min-width:0;">
            <div style="color:var(--uw2-ink-muted);margin-bottom:2px;font-weight:600;">风向</div>
            ${arrowSvg(windDir, windStr > 0, "#247544")}
            <b style="display:block;white-space:nowrap;">${windStr ? `${DIR_LABELS[windDir]} ${windStr}` : "无风"}</b>
          </div>
          <div style="min-width:0;">
            <div style="color:var(--uw2-ink-muted);margin-bottom:2px;font-weight:600;">洋流</div>
            ${arrowSvg(curDir, curStr > 0, "#2a6bb8")}
            <b style="display:block;white-space:nowrap;">${curStr ? `${DIR_LABELS[curDir]} ${curStr}` : "平静"}</b>
          </div>
          <div style="min-width:0;">
            <div style="color:var(--uw2-ink-muted);margin-bottom:2px;font-weight:600;">航向</div>
            ${arrowSvg(headDir, headDir < 8, "#c93b2b")}
            <b style="display:block;white-space:nowrap;color:#8a5d17;">${spd}kt · ${days}天</b>
          </div>
        </div>
      `;
    }

    // 海上右侧舰队完整状态栏（还原原版 7 项属性：转向力 / 推进力 / 耐久度 / 吃水量 / 瞭望范围 / 水手 / 船舰状态）
    if (ss) {
      let turn = ss.turn;
      let prop = ss.prop;
      if ((turn === undefined || prop === undefined) && scene.fleet) {
        const fl = fleetByAddr(m, scene.fleet);
        let minT = 100, minP = 100, found = false;
        for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
          const slot = fleetShipSlot(fl, i);
          if ((slot.flags & ShipSlotFlag.STATE_MASK) !== ShipSlotFlag.ACTIVE) continue;
          found = true;
          minT = Math.min(minT, slot.turn);
          minP = Math.min(minP, slot.propulsion);
        }
        if (turn === undefined) turn = found ? minT : 0;
        if (prop === undefined) prop = found ? minP : 0;
      }
      turn = turn ?? 0;
      prop = prop ?? 0;
      const sightPct = ss.sightPct ?? (typeof scene.sight === "number" ? Math.trunc((100 * scene.sight) / 24) : 0);
      const crewPct = ss.maxCrewSum > 0 ? Math.min(100, Math.round((ss.crewSum * 100) / ss.maxCrewSum)) : 0;
      const seaPmKey = `SEA|${turn}|${prop}|${ss.minDur}|${ss.loadPct}|${sightPct}|${ss.crewSum}/${ss.maxCrewSum}|${ss.morale}`;
      pmEl.style.display = "grid";
      pmEl.style.gridTemplateColumns = "1fr 1fr";
      pmEl.style.gap = "8px 14px";
      if (seaPmKey !== lastPmKey) {
        lastPmKey = seaPmKey;
        const barRow = (lbl: string, valTxt: string, pct: number, cls = "") =>
          `<div style="display:flex;flex-direction:column;gap:3px;">` +
          `<div style="display:flex;justify-content:space-between;font-size:14px;font-weight:700;color:var(--uw2-ink);"><span style="color:var(--uw2-ink-muted);">${lbl}</span><span style="font-variant-numeric:tabular-nums;">${valTxt}</span></div>` +
          `<div class="uw2-bar-track" style="height:7px;"><div class="uw2-bar-fill ${cls}" style="width:${Math.max(0, Math.min(100, pct))}%"></div></div>` +
          `</div>`;
        pmEl.innerHTML =
          barRow("转向力", `${turn}`, turn) +
          barRow("推进力", `${prop}`, prop) +
          barRow("耐久度", `${ss.minDur}`, ss.minDur, ss.minDur < 40 ? "red" : "green") +
          barRow("吃水量", `${ss.loadPct}%`, ss.loadPct, ss.loadPct >= 90 ? "red" : "") +
          barRow("瞭望范围", `${sightPct}%`, sightPct) +
          barRow("水手", `${ss.crewSum}/${ss.maxCrewSum}`, crewPct, crewPct < 40 ? "red" : "green") +
          barRow("船舰状态", `${ss.morale}`, ss.morale, ss.morale < 40 ? "red" : "green");
      }
    } else {
      pmEl.style.display = "none";
    }
  }

  // 3. 左下：罗盘
  const rawNeedle = scene.needle === 0xff ? 0 : scene.needle;
  const deg = atSea ? rawNeedle * 45 : rawNeedle * 90;
  const blKey = `${deg}`;
  if (blKey !== lastBlKey) {
    lastBlKey = blKey;
    blEl.innerHTML = `
      <svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true">
        <circle cx="32" cy="32" r="28" fill="none" stroke="#b3873a" stroke-width="1.5" opacity="0.55"/>
        <text x="32" y="12" text-anchor="middle" font-size="9" font-weight="700" fill="#7a4e10">N</text>
        <text x="32" y="58" text-anchor="middle" font-size="9" font-weight="700" fill="#7a4e10">S</text>
        <text x="10" y="35" text-anchor="middle" font-size="9" font-weight="700" fill="#7a4e10">W</text>
        <text x="54" y="35" text-anchor="middle" font-size="9" font-weight="700" fill="#7a4e10">E</text>
        <g transform="rotate(${deg} 32 32)">
          <polygon points="32,14 36,32 28,32" fill="#c93b2b"/>
          <polygon points="32,50 36,32 28,32" fill="#3a4c66"/>
          <circle cx="32" cy="32" r="3" fill="#e5c170"/>
        </g>
      </svg>
    `;
  }

  // 3b. 左下快捷工具（航海图 + 海上背包测位）
  if (blToolsEl) {
    const canWorldMap = Boolean(getWorkState(m).exploreTotal);
    const surveyItem = atSea && cm?.findBestSurveyItem ? cm.findBestSurveyItem() : null;
    const blToolsKey = `${atSea ? 1 : 0}|${canWorldMap ? 1 : 0}|${surveyItem ? `${surveyItem.itemId}:${surveyItem.name}` : ""}`;
    if (blToolsKey !== lastBlToolsKey) {
      lastBlToolsKey = blToolsKey;
      blToolsEl.replaceChildren();
      const mapBtn = document.createElement("button");
      mapBtn.type = "button";
      mapBtn.className = "uw2-btn uw2-hud-icon-btn";
      mapBtn.disabled = !canWorldMap;
      mapBtn.title = "航海图 (M)";
      mapBtn.innerHTML = `${SVG_MAP}<span>航海图</span>`;
      bindHudInteractive(mapBtn, () => "map", () => !canWorldMap);
      blToolsEl.append(mapBtn);

      if (surveyItem) {
        const svBtn = document.createElement("button");
        svBtn.type = "button";
        svBtn.className = "uw2-btn uw2-hud-icon-btn";
        svBtn.title = `测量坐标（${surveyItem.name}）`;
        svBtn.innerHTML = `${SVG_SURVEY}<span>测位</span>`;
        bindHudInteractive(svBtn, () => "survey");
        blToolsEl.append(svBtn);
      }
    }
  }

  // 4. 右下海上专属快捷行动条（情境条上置 + 固定宽度核心条，避免航行中按钮横向跳动）
  const mkSeaBtn = (
    label: string,
    action: any,
    opts?: { cls?: string; disabled?: boolean; title?: string; badge?: string; badgeOk?: boolean },
  ) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `uw2-btn uw2-hud-seabtn${opts?.cls ? ` ${opts.cls}` : ""}`;
    btn.disabled = Boolean(opts?.disabled);
    if (opts?.title) btn.title = opts.title;
    const sp = document.createElement("span");
    sp.className = "uw2-hud-sealabel";
    sp.textContent = label;
    btn.append(sp);
    if (opts?.badge) {
      const bg = document.createElement("span");
      bg.className = `uw2-hud-badge${opts.badgeOk ? " ok" : ""}`;
      bg.textContent = opts.badge;
      btn.append(bg);
    }
    bindHudInteractive(btn, () => action, () => Boolean(opts?.disabled));
    return btn;
  };
  if (seaCtxEl && seaBarEl) {
    if (!atSea) {
      if (lastSeaCtxKey !== "PORT") {
        lastSeaCtxKey = "PORT";
        seaCtxEl.style.display = "none";
        seaCtxEl.replaceChildren();
      }
      if (lastSeaBarKey !== "PORT") {
        lastSeaBarKey = "PORT";
        seaBarEl.style.display = "none";
        seaBarEl.replaceChildren();
      }
    } else {
      const dockPid: number | null = scene.nearbyDockPort?.() ?? null;
      const dockName = dockPid !== null ? toSimp(decodeCleanCstr(codec, m.port(dockPid).nameBytes)) : "";
      const landInfo = scene.nearbyLandInfo?.() ?? { landed: false, count: 0, discoveryName: "" };
      const isStopped = Boolean(m.globals.seaFlags2 & 0x20);
      const canDel = Boolean(scene.canDelegate?.());
      const ordSum = cm?.orderSummary ? cm.orderSummary() : { nearFleets: 0, isNight: false };

      const seaCtxKey = `D${dockPid ?? -1}:${dockName}|L${landInfo.landed ? "E" : landInfo.count}:${landInfo.discoveryName}`;
      if (seaCtxKey !== lastSeaCtxKey) {
        lastSeaCtxKey = seaCtxKey;
        seaCtxEl.replaceChildren();
        const hasCtx = dockPid !== null || landInfo.landed || landInfo.count > 0;
        seaCtxEl.style.display = hasCtx ? "flex" : "none";
        if (dockPid !== null) {
          seaCtxEl.append(mkSeaBtn(`靠港 · ${dockName}`, "dock", { cls: "is-context", title: `进入 ${dockName}` }));
        }
        if (landInfo.landed || landInfo.count > 0) {
          const landLabel = landInfo.landed
            ? "探索"
            : landInfo.discoveryName
              ? `登陆 · ${landInfo.discoveryName}`
              : "登陆";
          seaCtxEl.append(mkSeaBtn(landLabel, "land", { cls: "is-context" }));
        }
      }

      const seaBarKey =
        `S${isStopped ? 1 : 0}|L${landInfo.landed ? 1 : 0}|G${canDel ? 1 : 0}|N${ordSum.nearFleets}|T${ordSum.isNight ? 1 : 0}`;
      if (seaBarKey !== lastSeaBarKey) {
        lastSeaBarKey = seaBarKey;
        seaBarEl.replaceChildren();
        seaBarEl.style.display = "flex";
        seaBarEl.append(
          mkSeaBtn(isStopped ? "起航" : "停船", "stopToggle", {
            cls: isStopped ? "is-active" : "",
            disabled: landInfo.landed,
            title: "停船 / 起航 (Space)",
          }),
          mkSeaBtn("委任", "delegate", { disabled: !canDel }),
        );

        const sep = document.createElement("span");
        sep.className = "uw2-hud-seasep";
        seaBarEl.append(
          sep,
          mkSeaBtn("侦察", "scout"),
          mkSeaBtn("交涉", "negotiate", ordSum.nearFleets > 0 ? { badge: String(ordSum.nearFleets), badgeOk: true } : undefined),
          mkSeaBtn(
            "战斗",
            "battle",
            ordSum.nearFleets > 0
              ? { badge: String(ordSum.nearFleets), badgeOk: true }
              : ordSum.isNight
                ? { badge: "夜" }
                : undefined,
          ),
        );
      }
    }
  }
}

const HERO_ORIGINS = [
  { origin: "葡萄牙 · 里斯本", diff: "难度 ★★☆", role: "探险贵族" },
  { origin: "西班牙 · 塞维利亚", diff: "难度 ★★★", role: "复仇女海盗" },
  { origin: "英格兰 · 伦敦", diff: "难度 ★★★", role: "私掠舰长" },
  { origin: "荷兰 · 阿姆斯特丹", diff: "难度 ★★☆", role: "制图学者" },
  { origin: "意大利 · 热那亚", diff: "难度 ★★☆", role: "冒险商人" },
  { origin: "奥斯曼 · 伊斯坦堡", diff: "难度 ★☆☆", role: "商界雄主" },
];

const GAIDEN_HERO_ORIGINS = [
  { origin: "热那亚 · 贝尔蒂家", diff: "难度 ★☆☆", role: "少女冒险家" },
  { origin: "阿尔及尔 · 海盗总部", diff: "难度 ★★★", role: "地中海海盗" },
];

export interface NewGameHeroOption {
  id: number;
  name: string;
  given: string;
  family: string;
  age: number;
  stats: number[];
  skill: string;
  intro: string;
  portraitUrl: string | null;
}

export interface NewGameGaidenOptions {
  heroes: NewGameHeroOption[];
  onPlayVideo?: () => Promise<void>;
  initialCampaign?: "uw2" | "gaiden";
}

/** 新建游戏：选择主角与档案界面（支持 本篇 1521 / 外传 1524 双战役页签） */
export function runDomNewGameSelect(
  heroes: NewGameHeroOption[],
  statLabels: string[],
  cancelable: boolean,
  gaidenOpts?: NewGameGaidenOptions,
): Promise<{ id: number; given: string; family: string; campaign: "uw2" | "gaiden" } | null> {
  return new Promise(resolve => {
    let activeCampaign: "uw2" | "gaiden" = gaidenOpts?.initialCampaign ?? "uw2";
    let selected = 0;
    let settled = false;
    const customNamesByCamp = {
      uw2: heroes.map(h => ({ given: h.given, family: h.family })),
      gaiden: (gaidenOpts?.heroes ?? []).map(h => ({ given: h.given, family: h.family })),
    };

    const curHeroes = () => (activeCampaign === "gaiden" && gaidenOpts?.heroes?.length ? gaidenOpts.heroes : heroes);
    const curNames = () => (activeCampaign === "gaiden" ? customNamesByCamp.gaiden : customNamesByCamp.uw2);
    const curOrigins = () => (activeCampaign === "gaiden" ? GAIDEN_HERO_ORIGINS : HERO_ORIGINS);

    const h = createDomModal({
      title: "开始新航海 · 选择主人公",
      size: "wide",
      cancelable,
      closeLabel: "关闭",
      onCancel: () => done(null),
    });
    h.modal.classList.add("uw2-hero-modal");
    h.modal.dataset.noTabArrows = "1";

    const done = (v: { id: number; given: string; family: string; campaign: "uw2" | "gaiden" } | null) => {
      if (settled) return;
      settled = true;
      window.removeEventListener("keydown", onKey, true);
      h.close();
      resolve(v);
    };

    const footer = document.createElement("div");
    footer.className = "uw2-modal-footer";
    footer.style.justifyContent = "flex-end";
    const okBtn = document.createElement("button");
    okBtn.className = "uw2-btn uw2-btn-primary";
    okBtn.textContent = "开始航海";
    okBtn.addEventListener("click", () => {
      const nm = curNames()[selected];
      done({ id: selected, given: nm.given.trim(), family: nm.family.trim(), campaign: activeCampaign });
    });
    footer.appendChild(okBtn);
    h.modal.appendChild(footer);

    // 战役页签栏 (本篇 1521 | 外传 1524 + 播放外传开场动画)
    let tabUw2Btn: HTMLButtonElement | null = null;
    let tabGdBtn: HTMLButtonElement | null = null;
    let videoBtn: HTMLButtonElement | null = null;
    if (gaidenOpts?.heroes?.length) {
      const tabBar = document.createElement("div");
      tabBar.className = "uw2-campaign-tabs";
      tabBar.style.cssText = "display:flex;align-items:center;gap:8px;margin-bottom:12px;flex-wrap:wrap;";

      tabUw2Btn = document.createElement("button");
      tabUw2Btn.type = "button";
      tabUw2Btn.dataset.campaign = "uw2";
      tabUw2Btn.className = "uw2-tab-btn";
      tabUw2Btn.textContent = "本篇 · 1521 (6人)";
      tabUw2Btn.addEventListener("click", () => switchCampaign("uw2"));

      tabGdBtn = document.createElement("button");
      tabGdBtn.type = "button";
      tabGdBtn.dataset.campaign = "gaiden";
      tabGdBtn.className = "uw2-tab-btn";
      tabGdBtn.textContent = "外传 · 1525 (2人)";
      tabGdBtn.addEventListener("click", () => switchCampaign("gaiden"));

      tabBar.append(tabUw2Btn, tabGdBtn);

      if (gaidenOpts.onPlayVideo) {
        videoBtn = document.createElement("button");
        videoBtn.type = "button";
        videoBtn.className = "uw2-btn uw2-btn-sm uw2-gaiden-video-btn";
        videoBtn.style.marginLeft = "auto";
        videoBtn.textContent = "▶ 播放外传开场动画";
        videoBtn.addEventListener("click", async () => {
          await gaidenOpts.onPlayVideo?.();
        });
        tabBar.appendChild(videoBtn);
      }
      h.body.appendChild(tabBar);
    }

    const split = document.createElement("div");
    split.className = "uw2-hero-split";

    const grid = document.createElement("div");
    grid.className = "uw2-hero-grid";
    let cards: HTMLButtonElement[] = [];

    const rebuildGrid = () => {
      const list = curHeroes();
      const origins = curOrigins();
      grid.innerHTML = "";
      grid.classList.toggle("gaiden", activeCampaign === "gaiden");
      cards = [];
      list.forEach((hero, i) => {
        const card = document.createElement("button");
        card.className = `uw2-pers-card ${i === selected ? "selected" : ""}`;
        if (hero.portraitUrl) {
          const img = document.createElement("img");
          img.className = `uw2-portrait-img uw2-hero-card-img ${activeCampaign === "gaiden" ? "gaiden" : ""}`;
          img.src = hero.portraitUrl;
          card.appendChild(img);
        }
        const nm = document.createElement("div");
        nm.className = "uw2-hero-card-name";
        nm.textContent = hero.name;
        const meta = origins[i] ?? { origin: "", diff: "", role: "" };
        const tag = document.createElement("div");
        tag.className = "uw2-pers-tag";
        tag.textContent = meta.origin.split(" · ")[0] || meta.role;
        card.append(nm, tag);
        card.addEventListener("click", () => { selected = i; syncHero(); });
        card.addEventListener("dblclick", () => {
          selected = i;
          const nmObj = curNames()[selected];
          done({ id: selected, given: nmObj.given.trim(), family: nmObj.family.trim(), campaign: activeCampaign });
        });
        cards.push(card);
        grid.appendChild(card);
      });
    };

    const dossier = document.createElement("div");
    dossier.className = "uw2-dossier";

    const head = document.createElement("div");
    head.className = "uw2-dossier-head";
    const titleEl = document.createElement("div");
    titleEl.className = "uw2-dossier-title";
    const badgeRow = document.createElement("div");
    badgeRow.className = "uw2-dossier-badge-row";
    const originChip = document.createElement("span");
    originChip.className = "uw2-seal-chip navy";
    const diffChip = document.createElement("span");
    diffChip.className = "uw2-seal-chip";
    const ageSkillChip = document.createElement("span");
    ageSkillChip.className = "uw2-seal-chip";
    badgeRow.append(originChip, diffChip, ageSkillChip);
    head.append(titleEl, badgeRow);

    const nameRow = document.createElement("div");
    nameRow.className = "uw2-hero-name-row";
    const mkInkField = (label: string) => {
      const box = document.createElement("label");
      box.className = "uw2-ink-field";
      const span = document.createElement("span");
      span.textContent = label;
      const inp = document.createElement("input");
      inp.type = "text";
      inp.maxLength = 6;
      box.append(span, inp);
      return { box, inp };
    };
    const givenField = mkInkField("名字");
    const familyField = mkInkField("姓氏");
    givenField.inp.addEventListener("input", () => { curNames()[selected].given = givenField.inp.value; });
    familyField.inp.addEventListener("input", () => { curNames()[selected].family = familyField.inp.value; });
    nameRow.append(givenField.box, familyField.box);

    const intro = document.createElement("div");
    intro.className = "uw2-dossier-quote";

    const statsGrid = document.createElement("div");
    statsGrid.className = "uw2-hero-stats";
    const statEls = (heroes[0]?.stats ?? []).map((_, idx) => {
      const row = document.createElement("div");
      const top = document.createElement("div");
      top.style.cssText = "display:flex;justify-content:space-between;font-size:12px;font-weight:700;margin-bottom:3px;color:var(--uw2-ink-muted);";
      const lbl = document.createElement("span");
      lbl.textContent = statLabels[idx] || "";
      const val = document.createElement("span");
      val.style.color = "var(--uw2-ink)";
      top.append(lbl, val);
      const track = document.createElement("div");
      track.className = "uw2-bar-track";
      const fill = document.createElement("div");
      fill.className = "uw2-bar-fill uw2-stat-bar-anim";
      track.appendChild(fill);
      row.append(top, track);
      statsGrid.appendChild(row);
      return { val, fill };
    });

    dossier.append(head, nameRow, intro, statsGrid);
    split.append(grid, dossier);
    h.body.appendChild(split);

    const syncHero = () => {
      tabUw2Btn?.classList.toggle("active", activeCampaign === "uw2");
      tabGdBtn?.classList.toggle("active", activeCampaign === "gaiden");
      if (videoBtn) videoBtn.style.display = activeCampaign === "gaiden" ? "" : "none";
      cards.forEach((c, i) => c.classList.toggle("selected", i === selected));
      const list = curHeroes();
      const cur = list[selected] ?? list[0];
      const curName = curNames()[selected] ?? { given: cur.given, family: cur.family };
      const meta = curOrigins()[selected] ?? { origin: "未知海域", diff: "标准", role: "航海家" };
      titleEl.textContent = cur.name;
      originChip.textContent = meta.origin;
      diffChip.textContent = meta.diff;
      ageSkillChip.textContent = `${cur.age}岁 · ${cur.skill || meta.role}`;
      givenField.inp.value = curName.given;
      familyField.inp.value = curName.family;
      intro.textContent = cur.intro;
      cur.stats.forEach((v, idx) => {
        const el = statEls[idx];
        if (!el) return;
        el.val.textContent = String(v);
        el.fill.className = `uw2-bar-fill uw2-stat-bar-anim ${v >= 80 ? "" : "green"}`;
        el.fill.style.width = `${Math.min(100, Math.max(0, v))}%`;
      });
    };

    const switchCampaign = (next: "uw2" | "gaiden") => {
      if (activeCampaign === next) return;
      activeCampaign = next;
      selected = 0;
      rebuildGrid();
      syncHero();
    };

    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.tagName === "INPUT") return;
      if (document.querySelector(".uw2-gaiden-video-overlay")) return;
      if (gaidenOpts?.heroes?.length && (e.code === "KeyQ" || e.code === "KeyE" || e.key === "Tab")) {
        e.preventDefault();
        switchCampaign(activeCampaign === "uw2" ? "gaiden" : "uw2");
        return;
      }
      const list = curHeroes();
      const cols = activeCampaign === "gaiden" ? 2 : 3;
      if (e.key === "ArrowLeft" || e.code === "KeyA") { e.preventDefault(); selected = (selected + list.length - 1) % list.length; syncHero(); }
      else if (e.key === "ArrowRight" || e.code === "KeyD") { e.preventDefault(); selected = (selected + 1) % list.length; syncHero(); }
      else if (e.key === "ArrowUp" || e.code === "KeyW") { e.preventDefault(); selected = (selected + list.length - cols) % list.length; syncHero(); }
      else if (e.key === "ArrowDown" || e.code === "KeyS") { e.preventDefault(); selected = (selected + cols) % list.length; syncHero(); }
      else if (e.key === "Enter") {
        e.preventDefault();
        const nm = curNames()[selected];
        done({ id: selected, given: nm.given.trim(), family: nm.family.trim(), campaign: activeCampaign });
      }
    };

    window.addEventListener("keydown", onKey, true);
    rebuildGrid();
    syncHero();
  });
}

const SVG_ANCHOR = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="5" r="2.2"/><path d="M12 7.2V21"/><path d="M7.5 10.5h9"/><path d="M5 14.5a7 7 0 0 0 14 0"/><path d="M3.5 15.5 5 14.5l1.5 1.5"/><path d="M17.5 16 19 14.5l1.5 1.5"/></svg>`;
const SVG_COMPASS = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polygon points="15.8 8.2 13.7 13.7 8.2 15.8 10.3 10.3 15.8 8.2"/></svg>`;
const SVG_HELM = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4M4.9 4.9l2.9 2.9m8.4 8.4 2.9 2.9M19.1 4.9l-2.9 2.9M7.8 16.2l-2.9 2.9"/></svg>`;
const SVG_QUIT = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>`;

const TITLE_MENU_META: Record<string, { ico: string; sub: string }> = {
  继续航海进度: { ico: SVG_ANCHOR, sub: "CONTINUE VOYAGE" },
  开始新航海: { ico: SVG_COMPASS, sub: "NEW EXPEDITION" },
  环境设定: { ico: SVG_HELM, sub: "PREFERENCES" },
  结束游戏: { ico: SVG_QUIT, sub: "QUIT TO PORT" },
};

let activeTitleScreen: {
  backdrop: HTMLElement;
  stop: () => void;
  rearm: () => Promise<number>;
  wake: () => void;
} | null = null;

/** 保持主标题底图覆盖在底层画布之上，待首帧港口/海面渲染就绪后平滑淡出 */
export function hasActiveDomTitleScreen(): boolean {
  return !!(activeTitleScreen && activeTitleScreen.backdrop.isConnected);
}

/** 唤醒主标题等待循环（供顶部「存档管理」直接读档进入游戏） */
export function wakeDomTitleMenu(): boolean {
  if (!activeTitleScreen || !activeTitleScreen.backdrop.isConnected) return false;
  activeTitleScreen.wake();
  return true;
}

/** 立即销毁主标题画布层 */
export function disposeDomTitleScreen(): void {
  if (!activeTitleScreen) return;
  activeTitleScreen.stop();
  activeTitleScreen.backdrop.remove();
  activeTitleScreen = null;
  delete document.body.dataset.uw2TitleActive;
}

/** 在首帧港口/海域就绪后，将保留的主标题画面平滑交叉淡出（无黑屏闪烁） */
export async function fadeOutDomTitleScreen(): Promise<void> {
  if (!activeTitleScreen || !activeTitleScreen.backdrop.isConnected) {
    disposeDomTitleScreen();
    return;
  }
  const ref = activeTitleScreen;
  ref.backdrop.style.pointerEvents = "none";
  // 等浏览器实际合成出底层港口/海面首帧后，再开始交叉淡出
  await new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r())));
  ref.backdrop.classList.add("fade-out");
  await new Promise<void>(r => window.setTimeout(r, 380));
  if (activeTitleScreen === ref) disposeDomTitleScreen();
}

/** 主标题界面：全屏动态海景 Canvas、旋转星盘与菜单面板 */
export function runDomTitleMenu(
  labels: string[],
  keepBackdrop = false,
  opts?: { prefs?: UserPrefs; onOpenUpdate?: () => void | Promise<void> },
): Promise<number> {
  if (!hasDom()) return Promise.resolve(0);
  hideDomWorldHud();
  if (keepBackdrop && activeTitleScreen && activeTitleScreen.backdrop.isConnected) {
    return activeTitleScreen.rearm();
  }
  disposeDomTitleScreen();

  let selected = 0;
  let rafId = 0;
  let settled = false;
  let resolveCurrent: (v: number) => void = () => {};
  let unsubUpdate: (() => void) | null = null;

  const backdrop = document.createElement("div");
  backdrop.className = "uw2-title-screen";

  const canvas = document.createElement("canvas");
  canvas.className = "uw2-title-canvas";
  backdrop.appendChild(canvas);

  const vignette = document.createElement("div");
  vignette.className = "uw2-title-vignette";
  backdrop.appendChild(vignette);

  const updateBtn = document.createElement("button");
  updateBtn.type = "button";
  updateBtn.className = "uw2-title-update-btn";
  const syncUpdateBadge = (res: UpdateCheckResult | null) => {
    const info = getBuildInfo();
    const baseLabel = getBuildBadgeLabel(info);
    if (isUpdateAvailableForUser(res, opts?.prefs)) {
      const cnt = res?.newCommits.length ?? 0;
      const suffix = cnt > 0 ? ` · ${cnt} 项新提交` : "";
      updateBtn.classList.add("has-update");
      updateBtn.innerHTML = `<span class="uw2-title-update-dot"></span><span>发现新版 Nightly (${res!.latest!.shortSha}${suffix})</span>`;
    } else {
      updateBtn.classList.remove("has-update");
      updateBtn.textContent = baseLabel;
    }
  };
  syncUpdateBadge(getCachedUpdateResult());
  unsubUpdate = subscribeUpdateResult(syncUpdateBadge);
  if (opts?.onOpenUpdate) {
    updateBtn.addEventListener("click", async () => {
      if (settled || backdrop.classList.contains("dimmed")) return;
      backdrop.classList.add("dimmed");
      try {
        await opts.onOpenUpdate!();
      } finally {
        if (!settled && backdrop.isConnected) {
          backdrop.classList.remove("dimmed");
          document.body.dataset.uw2Modal = "open";
        }
      }
    });
  }
  backdrop.appendChild(updateBtn);

  const compassWrap = document.createElement("div");
  compassWrap.innerHTML =
    `<svg class="uw2-title-compass" viewBox="0 0 260 260" aria-hidden="true">` +
      `<circle cx="130" cy="130" r="122" fill="none" stroke="rgba(232,192,107,0.22)" stroke-width="1.2" stroke-dasharray="3 6"/>` +
      `<circle cx="130" cy="130" r="102" fill="none" stroke="rgba(232,192,107,0.16)" stroke-width="1"/>` +
      `<polygon points="130,8 142,118 252,130 142,142 130,252 118,142 8,130 118,118" fill="rgba(232,192,107,0.06)" stroke="rgba(232,192,107,0.26)" stroke-width="1"/>` +
      `<polygon points="130,36 138,122 224,130 138,138 130,224 122,138 36,130 122,122" fill="rgba(255,222,148,0.05)"/>` +
    `</svg>` +
    `<svg class="uw2-title-compass-inner" viewBox="0 0 200 200" aria-hidden="true">` +
      `<circle cx="100" cy="100" r="92" fill="none" stroke="rgba(232,192,107,0.18)" stroke-width="1" stroke-dasharray="10 4 2 4"/>` +
      `<circle cx="100" cy="100" r="64" fill="none" stroke="rgba(232,192,107,0.14)" stroke-width="1"/>` +
    `</svg>`;
  backdrop.appendChild(compassWrap);

  const stage = document.createElement("div");
  stage.className = "uw2-title-stage";

  const hero = document.createElement("div");
  hero.className = "uw2-title-hero";
  hero.innerHTML =
    `<div class="uw2-title-sub">UNCHARTED WATERS II</div>` +
    `<h1 class="uw2-title-main">大航海时代 II</h1>` +
    `<div class="uw2-title-rule"><span class="uw2-title-rule-gem"></span></div>`;
  stage.appendChild(hero);

  const card = document.createElement("div");
  card.className = "uw2-title-menu";
  const btns: HTMLButtonElement[] = [];

  const sync = () => btns.forEach((b, i) => b.classList.toggle("selected", i === selected));
  const onKey = (e: KeyboardEvent) => {
    if (backdrop.classList.contains("dimmed") || document.querySelector(".uw2-modal-backdrop")) return;
    if (e.key === "ArrowUp") { e.preventDefault(); e.stopPropagation(); selected = (selected + labels.length - 1) % labels.length; sync(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); e.stopPropagation(); selected = (selected + 1) % labels.length; sync(); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); done(selected); }
  };

  let resizeCanvas = () => {};
  const stopLoop = () => {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("resize", resizeCanvas);
    if (unsubUpdate) { unsubUpdate(); unsubUpdate = null; }
  };

  const done = (idx: number) => {
    if (settled) return;
    settled = true;
    window.removeEventListener("keydown", onKey, true);
    delete document.body.dataset.uw2Modal;
    if (keepBackdrop) {
      backdrop.classList.add("dimmed");
    } else {
      stopLoop();
      delete document.body.dataset.uw2TitleActive;
      backdrop.remove();
      activeTitleScreen = null;
    }
    resolveCurrent(idx);
  };

  labels.forEach((raw, i) => {
    const label = toSimp(raw).replace(/\s+/g, "");
    const meta = TITLE_MENU_META[label] ?? { ico: SVG_COMPASS, sub: "" };
    const btn = document.createElement("button");
    btn.className = `uw2-title-btn ${i === selected ? "selected" : ""}`;
    btn.innerHTML =
      `<span class="uw2-title-btn-ico">${meta.ico}</span>` +
      `<span class="uw2-title-btn-text">` +
        `<span class="uw2-title-btn-main">${label}</span>` +
      `</span>` +
      `<span class="uw2-title-btn-arr">▸</span>`;
    btn.addEventListener("mouseenter", () => { selected = i; sync(); });
    btn.addEventListener("click", () => done(i));
    btns.push(btn);
    card.appendChild(btn);
  });

  stage.appendChild(card);
  backdrop.appendChild(stage);

  if (document.body.dataset.uw2FromOpening === "1") {
    delete document.body.dataset.uw2FromOpening;
    const curtain = document.createElement("div");
    curtain.className = "uw2-title-curtain";
    curtain.addEventListener("animationend", () => curtain.remove(), { once: true });
    backdrop.appendChild(curtain);
  }

  return new Promise(resolve => {
    resolveCurrent = resolve;
    activeTitleScreen = {
      backdrop,
      stop: stopLoop,
      wake: () => done(0xff),
      rearm: () => new Promise(res => {
        settled = false;
        resolveCurrent = res;
        backdrop.classList.remove("dimmed");
        document.body.dataset.uw2Modal = "open";
        sync();
        window.addEventListener("keydown", onKey, true);
      }),
    };

    // ── 动态海洋黄昏帆船 Canvas 舞台 ──
    const ctx = canvas.getContext("2d");
    const mapImg = new Image();
    mapImg.src = "./assets/art/backgrounds/worldmap.png";

    const stars = Array.from({ length: 68 }, (_, idx) => ({
      x: ((idx * 173) % 1000) / 1000,
      y: ((idx * 317) % 520) / 1000,
      r: 0.7 + ((idx * 29) % 10) * 0.14,
      phase: idx * 0.87,
      speed: 0.9 + ((idx * 17) % 7) * 0.25,
    }));
    const embers = Array.from({ length: 28 }, (_, idx) => ({
      x: ((idx * 241) % 1000) / 1000,
      y: 0.15 + ((idx * 193) % 800) / 1000,
      r: 1.0 + ((idx * 13) % 8) * 0.24,
      vx: -0.008 - ((idx * 7) % 5) * 0.003,
      vy: -0.006 - ((idx * 11) % 6) * 0.0025,
      phase: idx * 1.13,
    }));

    let cw = 1280;
    let ch = 720;
    const bgCanvas = document.createElement("canvas");
    const bgCtx = bgCanvas.getContext("2d");

    const bakeBg = () => {
      if (!bgCtx) return;
      bgCanvas.width = cw;
      bgCanvas.height = ch;
      const horizonY = ch * 0.56;

      // 1. 深空暮光海天渐变
      const sky = bgCtx.createLinearGradient(0, 0, 0, ch);
      sky.addColorStop(0, "#050b16");
      sky.addColorStop(0.36, "#0b1a30");
      sky.addColorStop(0.55, "#192d4a");
      sky.addColorStop(0.58, "#3e373a");
      sky.addColorStop(0.75, "#0d2038");
      sky.addColorStop(1, "#050c18");
      bgCtx.fillStyle = sky;
      bgCtx.fillRect(0, 0, cw, ch);

      // 2. 古世界海图暗纹叠加（预烘焙进离屏画布，避免每帧放大绘制）
      if (mapImg.complete && mapImg.naturalWidth > 0) {
        bgCtx.save();
        bgCtx.globalAlpha = 0.08;
        const sx = mapImg.naturalWidth * 0.08;
        const sy = mapImg.naturalHeight * 0.1;
        const sw = mapImg.naturalWidth * 0.84;
        const sh = mapImg.naturalHeight * 0.8;
        const scale = Math.max((cw + 48) / sw, (ch + 48) / sh);
        const mw = sw * scale;
        const mh = sh * scale;
        bgCtx.drawImage(mapImg, sx, sy, sw, sh, (cw - mw) * 0.5, (ch - mh) * 0.5, mw, mh);
        bgCtx.restore();
      }

      // 3. 大气地平线金晖
      const sunX = cw * 0.72;
      const sunGlow = bgCtx.createRadialGradient(sunX, horizonY, 8, sunX, horizonY, cw * 0.36);
      sunGlow.addColorStop(0, "rgba(255,204,118,0.42)");
      sunGlow.addColorStop(0.35, "rgba(218,144,72,0.18)");
      sunGlow.addColorStop(1, "rgba(18,34,58,0)");
      bgCtx.fillStyle = sunGlow;
      bgCtx.fillRect(0, 0, cw, ch);

      // 4. 航海恒星经纬线
      bgCtx.strokeStyle = "rgba(232,192,107,0.06)";
      bgCtx.lineWidth = 1;
      for (let gx = 0; gx < cw; gx += 160) {
        bgCtx.beginPath();
        bgCtx.moveTo(gx, 0);
        bgCtx.lineTo(gx, horizonY);
        bgCtx.stroke();
      }
      for (let gy = 80; gy < horizonY; gy += 120) {
        bgCtx.beginPath();
        bgCtx.moveTo(0, gy);
        bgCtx.lineTo(cw, gy);
        bgCtx.stroke();
      }
    };

    mapImg.onload = bakeBg;

    resizeCanvas = () => {
      cw = Math.max(640, window.innerWidth);
      ch = Math.max(360, window.innerHeight);
      canvas.width = cw;
      canvas.height = ch;
      if (ctx) ctx.setTransform(1, 0, 0, 1, 0, 0);
      bakeBg();
    };

    const drawGalleon = (
      gCtx: CanvasRenderingContext2D,
      cx: number,
      cy: number,
      scale: number,
      tilt: number,
      time: number,
      alpha: number,
    ) => {
      gCtx.save();
      gCtx.translate(cx, cy);
      gCtx.rotate(tilt);
      gCtx.scale(scale, scale);
      gCtx.globalAlpha = alpha;

      // 船尾吃水浪花
      gCtx.strokeStyle = "rgba(195,228,255,0.28)";
      gCtx.lineWidth = 2;
      for (let w = 0; w < 3; w++) {
        gCtx.beginPath();
        const wy = 24 + w * 4;
        gCtx.moveTo(-78 - w * 14, wy);
        gCtx.quadraticCurveTo(0, wy + Math.sin(time * 2.4 + w) * 3, 74 + w * 8, wy);
        gCtx.stroke();
      }

      // 索具缆绳与瞭望台
      gCtx.strokeStyle = "rgba(232,192,107,0.22)";
      gCtx.lineWidth = 0.9;
      gCtx.beginPath();
      gCtx.moveTo(-34, -72); gCtx.lineTo(2, -96); gCtx.lineTo(36, -66); gCtx.lineTo(76, -18);
      gCtx.moveTo(-48, -6); gCtx.lineTo(-34, -72);
      gCtx.moveTo(-10, -2); gCtx.lineTo(2, -96);
      gCtx.stroke();
      gCtx.fillStyle = "#162133";
      gCtx.fillRect(-39, -68, 10, 2.5);
      gCtx.fillRect(-4, -88, 12, 2.8);

      // 主桅与前桅、后桅
      gCtx.strokeStyle = "#162133";
      gCtx.fillStyle = "#111b2b";
      const masts = [
        { x: -34, h: 72 },
        { x: 2, h: 96 },
        { x: 36, h: 66 },
      ];
      for (const m of masts) {
        gCtx.fillRect(m.x - 1.5, -m.h, 3, m.h + 10);
      }
      // 斜帆首桁
      gCtx.beginPath();
      gCtx.moveTo(42, 4);
      gCtx.lineTo(78, -18);
      gCtx.lineWidth = 2.6;
      gCtx.stroke();

      // 鼓风双色调立面帆面（受光面暖金 + 阴影褶皱）
      const billow = 11 + Math.sin(time * 1.9) * 2.5;
      const drawSail = (mx: number, top: number, bot: number, w: number, tint: string, shadow: string, crest = false) => {
        gCtx.beginPath();
        gCtx.moveTo(mx - w * 0.45, top);
        gCtx.quadraticCurveTo(mx + billow, (top + bot) * 0.5, mx - w * 0.45, bot);
        gCtx.lineTo(mx + w * 0.55, bot + 2);
        gCtx.quadraticCurveTo(mx + w * 0.55 + billow * 0.85, (top + bot) * 0.5, mx + w * 0.55, top + 2);
        gCtx.closePath();
        gCtx.fillStyle = tint;
        gCtx.fill();

        // 左侧阴影褶边增加立体受光感
        gCtx.beginPath();
        gCtx.moveTo(mx - w * 0.45, top);
        gCtx.quadraticCurveTo(mx + billow, (top + bot) * 0.5, mx - w * 0.45, bot);
        gCtx.lineTo(mx - w * 0.12, bot + 1);
        gCtx.quadraticCurveTo(mx + billow * 0.5, (top + bot) * 0.5, mx - w * 0.12, top + 1);
        gCtx.closePath();
        gCtx.fillStyle = shadow;
        gCtx.fill();

        gCtx.strokeStyle = "rgba(232,192,107,0.38)";
        gCtx.lineWidth = 1;
        gCtx.stroke();

        if (crest) {
          const cy2 = (top + bot) * 0.5;
          const cx2 = mx + billow * 0.52;
          gCtx.fillStyle = "rgba(176,56,42,0.72)";
          gCtx.fillRect(cx2 - 1.5, cy2 - 7, 3, 14);
          gCtx.fillRect(cx2 - 6, cy2 - 1.5, 12, 3);
        }
      };

      drawSail(-34, -62, -26, 26, "rgba(226,204,166,0.9)", "rgba(150,126,96,0.38)");
      drawSail(2, -84, -44, 34, "rgba(248,228,188,0.95)", "rgba(172,140,104,0.34)", true);
      drawSail(2, -40, -10, 38, "rgba(232,208,168,0.9)", "rgba(156,128,96,0.38)");
      drawSail(36, -54, -22, 24, "rgba(222,198,158,0.88)", "rgba(146,122,94,0.4)");

      // 旗帜飘扬
      gCtx.beginPath();
      gCtx.moveTo(2, -96);
      gCtx.quadraticCurveTo(-10, -101 + Math.sin(time * 5) * 2.5, -22, -95 + Math.cos(time * 4.5) * 2);
      gCtx.lineTo(2, -90);
      gCtx.closePath();
      gCtx.fillStyle = "rgba(214,154,64,0.88)";
      gCtx.fill();

      // 船体剪影 + 船舷金线装饰
      gCtx.beginPath();
      gCtx.moveTo(-54, 4);
      gCtx.lineTo(-48, -6);
      gCtx.lineTo(-22, 0);
      gCtx.lineTo(36, 2);
      gCtx.lineTo(58, -4);
      gCtx.lineTo(50, 22);
      gCtx.lineTo(-42, 24);
      gCtx.closePath();
      gCtx.fillStyle = "#162033";
      gCtx.fill();
      gCtx.strokeStyle = "rgba(232,192,107,0.52)";
      gCtx.lineWidth = 1.2;
      gCtx.stroke();
      gCtx.beginPath();
      gCtx.moveTo(-47, 1);
      gCtx.lineTo(48, 4);
      gCtx.strokeStyle = "rgba(214,174,96,0.42)";
      gCtx.lineWidth = 1;
      gCtx.stroke();

      // 船尾灯笼微光（轻量半透明同心晕，避免每帧分配径向渐变）
      gCtx.fillStyle = "rgba(255,198,98,0.16)";
      gCtx.beginPath();
      gCtx.arc(-37, 6, 16, 0, Math.PI * 2);
      gCtx.fill();
      gCtx.fillStyle = "rgba(255,208,118,0.34)";
      gCtx.beginPath();
      gCtx.arc(-37, 6, 7, 0, Math.PI * 2);
      gCtx.fill();
      gCtx.fillStyle = `rgba(255,220,140,${(0.68 + Math.sin(time * 4) * 0.2).toFixed(2)})`;
      for (let lx = -43; lx <= -31; lx += 6) {
        gCtx.fillRect(lx, 4, 3, 4);
      }

      gCtx.restore();
    };

    const startTs = performance.now();
    const renderFrame = (now: number) => {
      if (!ctx || !backdrop.isConnected) return;
      // 当子弹窗打开遮住主标题时暂停逐帧绘制以节省 GPU/CPU，仅保留画面作为优雅背景
      if (document.body.dataset.uw2Modal === "open" && backdrop.classList.contains("dimmed")) {
        rafId = requestAnimationFrame(renderFrame);
        return;
      }
      const t = (now - startTs) * 0.001;
      const horizonY = ch * 0.56;
      const sunX = cw * 0.72;

      // 1-4. 直接拷贝预烘焙海天+海图+金晖+经纬底图
      ctx.drawImage(bgCanvas, 0, 0, cw, ch);

      // 5. 闪烁星辰
      for (const s of stars) {
        const a = 0.2 + 0.55 * (0.5 + 0.5 * Math.sin(t * s.speed + s.phase));
        ctx.fillStyle = `rgba(255,238,196,${a.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(s.x * cw, s.y * horizonY * 0.92, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // 6. 远景小帆船剪影 + 前景双桅旗舰
      const farX = ((cw * 0.44 - t * 9) % (cw + 160) + (cw + 160)) % (cw + 160) - 80;
      const farY = horizonY + 8 + Math.sin(t * 1.1) * 2.5;
      drawGalleon(ctx, farX, farY, 0.52, Math.sin(t * 1.2) * 0.025, t + 2.1, 0.65);

      const heroShipX = cw * 0.72 + Math.sin(t * 0.25) * 18;
      const heroShipY = horizonY + 22 + Math.sin(t * 1.45) * 5.0;
      drawGalleon(ctx, heroShipX, heroShipY, 1.48, Math.sin(t * 1.45 - 0.6) * 0.032, t, 0.96);

      // 7. 5 层波浪与海面金光碎影
      const waveLayers = [
        { y: horizonY + 2, amp: 4, freq: 0.012, speed: 0.9, col: "rgba(18,44,76,0.72)" },
        { y: horizonY + 26, amp: 6, freq: 0.010, speed: 1.35, col: "rgba(13,34,62,0.82)" },
        { y: horizonY + 58, amp: 9, freq: 0.008, speed: 1.75, col: "rgba(10,27,51,0.88)" },
        { y: horizonY + 98, amp: 12, freq: 0.007, speed: 2.1, col: "rgba(7,19,38,0.92)" },
        { y: horizonY + 148, amp: 15, freq: 0.006, speed: 2.45, col: "rgba(4,12,25,0.96)" },
      ];
      for (let li = 0; li < waveLayers.length; li++) {
        const wl = waveLayers[li];
        ctx.beginPath();
        ctx.moveTo(0, ch);
        for (let x = 0; x <= cw + 24; x += 24) {
          const wy = wl.y + Math.sin(x * wl.freq + t * wl.speed + li * 1.3) * wl.amp;
          ctx.lineTo(x, wy);
        }
        ctx.lineTo(cw, ch);
        ctx.closePath();
        ctx.fillStyle = wl.col;
        ctx.fill();
      }

      // 海面碎金倒影
      for (let i = 0; i < 22; i++) {
        const ry = horizonY + 8 + i * ((ch - horizonY) / 24);
        const rw = 26 + Math.sin(t * 2.8 + i * 0.9) * 18 + i * 2.2;
        const rx = sunX + Math.sin(t * 1.6 + i * 1.7) * (10 + i * 1.6) - rw * 0.5;
        ctx.fillStyle = `rgba(255,212,130,${Math.max(0.03, 0.22 - i * 0.008).toFixed(3)})`;
        ctx.fillRect(rx, ry, rw, 2);
      }

      // 8. 漂浮金色微尘
      for (const e of embers) {
        const px = (((e.x + t * e.vx) % 1) + 1) % 1;
        const py = (((e.y + t * e.vy) % 1) + 1) % 1;
        const ea = 0.18 + 0.35 * (0.5 + 0.5 * Math.sin(t * 2.2 + e.phase));
        ctx.fillStyle = `rgba(255,216,128,${ea.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(px * cw, py * ch, e.r, 0, Math.PI * 2);
        ctx.fill();
      }

      rafId = requestAnimationFrame(renderFrame);
    };

    resizeCanvas();
    window.addEventListener("resize", resizeCanvas);
    rafId = requestAnimationFrame(renderFrame);

    document.body.dataset.uw2Modal = "open";
    document.body.dataset.uw2TitleActive = "1";
    document.body.appendChild(backdrop);
    window.addEventListener("keydown", onKey, true);
  });
}

export interface DomSettingsToggle {
  label: string;
  onText: string;
  offText: string;
  hint?: string;
  get: () => boolean;
  toggle: () => void | Promise<void>;
}

export interface DomSettingsSlider {
  label: string;
  min: number;
  max: number;
  get: () => number;
  set: (v: number) => void;
}

/** 独立现代环境设置界面（开关分段钮 + 可拖拽古铜金滑杆 + 复刻扩展开关 + 实验性开关，标题画面与游戏内共用） */
export function runDomSettingsModal(opts: {
  title: string;
  toggles: DomSettingsToggle[];
  sliders: DomSettingsSlider[];
  ruleToggles?: DomSettingsToggle[];
  experimentalToggles?: DomSettingsToggle[];
  assistToggles?: DomSettingsToggle[];
  updateInfo?: {
    buildLabel: string;
    buildHint: string;
    autoCheckToggle: DomSettingsToggle;
    onOpenUpdate: () => void | Promise<void>;
  };
}): Promise<void> {
  if (!hasDom()) return Promise.resolve();

  return new Promise(resolve => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      h.close();
      resolve();
    };

    const h = createDomModal({
      title: toSimp(opts.title),
      size: "md",
      cancelable: true,
      closeLabel: "关闭",
      onCancel: done,
    });
    h.modal.classList.add("uw2-settings-modal");

    const wrap = document.createElement("div");
    wrap.className = "uw2-settings-wrap";

    const renderToggleSection = (heading: string, items: DomSettingsToggle[], compactLabel = true) => {
      if (!items.length) return;
      const sec = document.createElement("div");
      sec.className = "uw2-settings-section";
      const hd = document.createElement("div");
      hd.className = "uw2-settings-heading";
      hd.textContent = heading;
      sec.appendChild(hd);

      items.forEach(item => {
        const row = document.createElement("div");
        row.className = "uw2-settings-row";

        const labelWrap = document.createElement("div");
        labelWrap.style.cssText = "display:flex;flex-direction:column;gap:2px;flex:1;min-width:0;";
        const lbl = document.createElement("span");
        lbl.className = "uw2-settings-label";
        lbl.textContent = compactLabel ? toSimp(item.label).replace(/\s+/g, "") : toSimp(item.label);
        labelWrap.appendChild(lbl);
        if (item.hint) {
          const hintEl = document.createElement("span");
          hintEl.className = "uw2-settings-hint";
          hintEl.textContent = item.hint;
          labelWrap.appendChild(hintEl);
        }

        const seg = document.createElement("div");
        seg.className = "uw2-seg-group";
        const btnOn = document.createElement("button");
        btnOn.type = "button";
        btnOn.className = "uw2-seg-btn";
        btnOn.textContent = toSimp(item.onText).replace(/\s+/g, "") || "开";

        const btnOff = document.createElement("button");
        btnOff.type = "button";
        btnOff.className = "uw2-seg-btn";
        btnOff.textContent = toSimp(item.offText).replace(/\s+/g, "") || "关";

        const sync = () => {
          const on = item.get();
          btnOn.classList.toggle("active", on);
          btnOff.classList.toggle("active", !on);
        };

        let busy = false;
        const setTarget = async (wantOn: boolean) => {
          if (busy || item.get() === wantOn) return;
          busy = true;
          try { await item.toggle(); } finally { busy = false; sync(); }
        };
        btnOn.addEventListener("click", () => { void setTarget(true); });
        btnOff.addEventListener("click", () => { void setTarget(false); });
        sync();

        seg.append(btnOn, btnOff);
        row.append(labelWrap, seg);
        sec.appendChild(row);
      });
      wrap.appendChild(sec);
    };

    renderToggleSection("显示与音频", opts.toggles, true);

    if (opts.sliders.length) {
      const sec = document.createElement("div");
      sec.className = "uw2-settings-section";
      const hd = document.createElement("div");
      hd.className = "uw2-settings-heading";
      hd.textContent = "操作与速度";
      sec.appendChild(hd);

      opts.sliders.forEach(item => {
        const row = document.createElement("div");
        row.className = "uw2-settings-row";

        const lbl = document.createElement("span");
        lbl.className = "uw2-settings-label";
        lbl.textContent = toSimp(item.label).replace(/\s+/g, "");

        const ctrl = document.createElement("div");
        ctrl.className = "uw2-settings-slider-box";

        const minusBtn = document.createElement("button");
        minusBtn.type = "button";
        minusBtn.className = "uw2-btn uw2-btn-step";
        minusBtn.textContent = "−";

        const range = document.createElement("input");
        range.type = "range";
        range.className = "uw2-slider uw2-settings-slider";
        range.min = String(item.min);
        range.max = String(item.max);
        range.step = "1";

        const plusBtn = document.createElement("button");
        plusBtn.type = "button";
        plusBtn.className = "uw2-btn uw2-btn-step";
        plusBtn.textContent = "+";

        const valBadge = document.createElement("span");
        valBadge.className = "uw2-settings-val";

        const sync = () => {
          const cur = item.get();
          range.value = String(cur);
          valBadge.textContent = `${cur} / ${item.max}`;
          minusBtn.disabled = cur <= item.min;
          plusBtn.disabled = cur >= item.max;
        };

        range.addEventListener("input", () => {
          item.set(Number(range.value));
          sync();
        });
        minusBtn.addEventListener("click", () => {
          item.set(Math.max(item.min, item.get() - 1));
          sync();
        });
        plusBtn.addEventListener("click", () => {
          item.set(Math.min(item.max, item.get() + 1));
          sync();
        });
        sync();

        ctrl.append(minusBtn, range, plusBtn, valBadge);
        row.append(lbl, ctrl);
        sec.appendChild(row);
      });
      wrap.appendChild(sec);
    }

    if (opts.ruleToggles?.length) {
      renderToggleSection("复刻扩展选项（独立开关 · 默认关）", opts.ruleToggles, false);
    }

    if (opts.experimentalToggles?.length) {
      renderToggleSection("实验性选项（默认关）", opts.experimentalToggles, false);
    }

    if (opts.assistToggles?.length) {
      renderToggleSection("辅助与便捷选项（默认关）", opts.assistToggles, false);
    }

    if (opts.updateInfo) {
      const updInfo = opts.updateInfo;
      renderToggleSection("版本与更新", [updInfo.autoCheckToggle], false);
      const lastSec = wrap.lastElementChild;
      if (lastSec) {
        const row = document.createElement("div");
        row.className = "uw2-settings-row";

        const labelWrap = document.createElement("div");
        labelWrap.style.cssText = "display:flex;flex-direction:column;gap:2px;flex:1;min-width:0;";
        const lbl = document.createElement("span");
        lbl.className = "uw2-settings-label";
        lbl.textContent = updInfo.buildLabel;
        const hintEl = document.createElement("span");
        hintEl.className = "uw2-settings-hint";
        hintEl.textContent = updInfo.buildHint;
        labelWrap.append(lbl, hintEl);

        const checkBtn = document.createElement("button");
        checkBtn.type = "button";
        checkBtn.className = "uw2-btn";
        checkBtn.textContent = "检查更新与日志";
        checkBtn.addEventListener("click", () => { void updInfo.onOpenUpdate(); });

        row.append(labelWrap, checkBtn);
        lastSec.appendChild(row);
      }
    }

    h.body.appendChild(wrap);

    const footer = document.createElement("div");
    footer.className = "uw2-modal-footer";
    const okBtn = document.createElement("button");
    okBtn.type = "button";
    okBtn.className = "uw2-btn uw2-btn-primary";
    okBtn.textContent = "完成";
    okBtn.addEventListener("click", done);
    footer.appendChild(okBtn);
    h.modal.appendChild(footer);
  });
}
