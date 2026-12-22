import { MessageId } from "../text/message_ids.ts";
import type { SaveSlot } from "../save/format.ts";
// ui/world_hud.ts — 港口/海面主 HUD
import { GameConst, SeaFlag2, ShipSlotFlag, PortRegion } from "../model/flags.ts";
import { fleetByRef, fleetShipSlot, getPortEcoExtra, getSeaEnv, isMirandaOttomanDisguised, personPortrait, WorldConst } from "../model/world_helpers.ts";
import { getWorkState } from "../model/story/business.ts";
import { cleanText } from "../text/text_util.ts";
import { getPersonPortraitSrc, isWorldInputLocked } from "./modal_base/stack.ts";
import { hideDomBattleHud } from "./battle_hud/root.ts";
import { PortMove } from "../scenes/portmove.ts";

let hudRoot: HTMLElement | null = null;
let tlWrapEl: HTMLElement | null = null;
let tlEl: HTMLElement | null = null;
let statusStripEl: HTMLElement | null = null;
let trWrapEl: HTMLElement | null = null;
let trEl: HTMLElement | null = null;
let pmEl: HTMLElement | null = null;
let pmToggleEl: HTMLButtonElement | null = null;
let seaStatsExpanded = false;
let portSupportExpanded = false;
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
let lastPmReachScene: any = null;
let lastPmReachKey = "";
let lastPmReachMask = 0;
let lastBlKey = "";
let lastBlToolsKey = "";
let lastSeaCtxKey = "";
let lastSeaBarKey = "";
let lastSeaTileScene: any = null;
let lastSeaTileKey = "";
let cachedDockPid: number | null = null;
let cachedDockName = "";
let cachedLandInfo: { landed: boolean; count: number; discoveryName: string } = { landed: false, count: 0, discoveryName: "" };
let cachedCanDel = false;
let lastSeaOrdScene: any = null;
let lastSeaOrdKey = "";
let cachedOrdSum: { nearFleets: number; isNight: boolean } = { nearFleets: 0, isNight: false };
let lastBlToolsSurveyKey = "";
let cachedCanWorldMap = false;
let cachedSurveyItem: { itemId: number; name: string } | null = null;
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

// 12 种建筑专属线性图标 (4×3 固定宫格)
const BLD_ICONS = [
  // 0 交易所：天平/商贸
  `<svg class="uw2-pm-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v18"/><path d="M5 7h14"/><path d="M3 14l2-7 2 7a2 2 0 0 1-4 0z"/><path d="M17 14l2-7 2 7a2 2 0 0 1-4 0z"/><path d="M8 21h8"/></svg>`,
  // 1 酒馆：酒杯
  `<svg class="uw2-pm-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 4h10v9a5 5 0 0 1-10 0V4z"/><path d="M16 7h2a2 2 0 0 1 0 4h-2"/><path d="M5 20h12"/></svg>`,
  // 2 造船厂：舵轮
  `<svg class="uw2-pm-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4M4.9 4.9l2.8 2.8M16.3 16.3l2.8 2.8M19.1 4.9l-2.8 2.8M7.7 16.3l-2.8 2.8"/></svg>`,
  // 3 码头：船锚
  `<svg class="uw2-pm-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="5" r="2.5"/><path d="M12 7.5V21"/><path d="M5 13a7 7 0 0 0 14 0"/><path d="M8 10h8"/></svg>`,
  // 4 旅馆：床铺
  `<svg class="uw2-pm-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 18v-8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v8"/><path d="M3 14h18"/><path d="M7 10v4"/></svg>`,
  // 5 王宫：皇冠
  `<svg class="uw2-pm-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 18h18l-1.5-9-4.5 4L12 5l-3 8-4.5-4L3 18z"/></svg>`,
  // 6 事务所：公文卷轴
  `<svg class="uw2-pm-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 4h11a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/><path d="M8 9h7M8 13h7M8 17h4"/></svg>`,
  // 7 住宅：钥匙
  `<svg class="uw2-pm-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7.5" cy="12" r="3.5"/><path d="M11 12h9"/><path d="M16 12v3.5"/><path d="M19 12v2.5"/></svg>`,
  // 8 银行：钱袋/金库
  `<svg class="uw2-pm-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="10" width="18" height="10" rx="2"/><path d="M3 10l9-6 9 6"/><path d="M8 14v3M12 14v3M16 14v3"/></svg>`,
  // 9 道具店：药水瓶
  `<svg class="uw2-pm-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 3h5"/><path d="M10.5 3v4.5l-.3 2.3a5.5 5.5 0 1 0 3.6 0l-.3-2.3V3"/><path d="M7.2 14.5h9.6"/></svg>`,
  // 10 教会：十字教堂
  `<svg class="uw2-pm-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v7"/><path d="M9 6h6"/><path d="M6 21V11l6-3 6 3v10"/><path d="M10 21v-4h4v4"/></svg>`,
  // 11 占卜师：水晶球
  `<svg class="uw2-pm-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="10" r="6"/><path d="M9 10a3 3 0 0 1 3-3"/><path d="M7 20h10l-1.5-3h-7L7 20z"/></svg>`,
];

// 底部常驻 3 枚主指令按钮：情报 / 经营 / 随身物（已移除 F1-F4 快捷键）
const CMD_DEFS: Array<{ label: string; action: any }> = [
  { label: "情报", action: "info" },
  { label: "经营", action: "manage" },
  { label: "随身物", action: "belongings" },
];

const DIR_LABELS = ["北", "东北", "东", "东南", "南", "西南", "西", "西北"];

function dispatchHudAction(action: any): void {
  if (!currentScene) return;
  if (currentScene.pendingCmd?.type === "loadSlot") return;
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
export function requestLoadSlot(slot: SaveSlot): boolean {
  if (!currentScene || currentScene.pendingCmd?.type === "loadSlot" || !hudRoot || hudRoot.style.display === "none" || currentScene.c?.scr?.wideDialog) {
    return false;
  }
  if (typeof document !== "undefined" && document.querySelectorAll(".uw2-modal-backdrop").length > 1) {
    return false;
  }
  dispatchHudAction({ type: "loadSlot", slot });
  return true;
}

function ensureHudRoot(): HTMLElement | null {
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
      if (e.isComposing || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
      const tgt = e.target as HTMLElement | null;
      const tag = tgt?.tagName;
      const activeTag = (document.activeElement as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tgt?.isContentEditable || activeTag === "INPUT" || activeTag === "TEXTAREA") return;

      const atSea = hudRoot.classList.contains("at-sea");
      const curModel = currentScene?.m ?? currentScene?.c?.state?.model;
      const g = curModel?.globals;
      const landed = Boolean(g && (g.seaFlags2 & SeaFlag2.LANDED_MASK));

      let action: any = null;
      if (e.code === "KeyM") {
        const canWorld = Boolean(curModel && getWorkState(curModel).exploreTotal);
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

  const c = scene.c, st = c.state, m = st.model, rt = c.rt, art = c.art;
  currentSys = c.sys;
  currentScene = scene;
  const cm = scene.commandsObj?.() ?? scene.commands;

  // 1. 左上：头像 + 日期时刻 + 声望/金块/金币 + 点击直达主公情报
  const heroId = m.globals.hero;
  const months = scene.months ?? [];
  const monthStr = months[rt.month] ? cleanText(months[rt.month]) : `${rt.month + 1}`;
  const t = rt.time;
  const hh = ((Math.floor(t / 3) + 11) % 12) + 1;
  const mm = String((t % 3) * 20).padStart(2, "0");
  const ap = t >= 36 ? "PM" : "AM";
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
    const fl = fleetByRef(m, scene.fleet);
    let w = 0, f = 0, l = 0, a = 0;
    for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
      const slot = fleetShipSlot(fl, i);
      if ((slot.flags & ShipSlotFlag.STATE_MASK) !== ShipSlotFlag.ACTIVE) continue;
      const crew = m.crewSlot(i);
      w = w + crew.water;
      f = f + crew.food;
      l = l + crew.material;
      a = a + crew.ammo;
    }
    seaWater = Math.floor(w / 10);
    seaFood = Math.floor(f / 10);
    seaLumber = l;
    seaAmmo = a;
  }
  const tlKey = atSea && ss
    ? `S|${heroId}|${dateText}|${seaWater}|${seaFood}|${seaLumber}|${seaAmmo}`
    : `P|${heroId}|${dateText}|${fame}|${bars}|${gold}`;
  if (tlKey !== lastTlKey) {
    lastTlKey = tlKey;
    tlEl.innerHTML = "";
    const img = document.createElement("img");
    img.className = "uw2-portrait-img uw2-hud-portrait";
    void getPersonPortraitSrc(art, personPortrait(m.person(heroId)), { isGaiden: m.isGaiden, personId: heroId }).then(src => { if (src) img.src = src; });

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
    const isDelegated = Boolean(g.seaFlags2 & SeaFlag2.DELEGATED);
    const isStopped = Boolean(g.seaFlags2 & SeaFlag2.STOPPED) && !isLanded;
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
    const portName = cleanText(m.port(P).name);
    const E = P < 100 ? m.portEconomy(P) : null;
    const regionName = E ? c.messageText(MessageId.IberiaRegion + E.priceRegion).trim() : "补给港";
    const ownerIdx = P < 100 ? (m.port(P).region & PortRegion.OWNER_MASK) : 6;
    const nationName = ownerIdx < WorldConst.TOTAL_COUNTRIES && scene.nations?.[ownerIdx]
      ? cleanText(scene.nations[ownerIdx]).trim()
      : "";
    const standing = ownerIdx < WorldConst.TOTAL_COUNTRIES ? hd.getCountryStanding(ownerIdx) : 100;
    const ottomanDisguised = ownerIdx === 2 && isMirandaOttomanDisguised(m);
    const isAlert = ownerIdx < WorldConst.TOTAL_COUNTRIES && !ottomanDisguised && standing < 80;
    const ownerBadgeText = ownerIdx >= WorldConst.TOTAL_COUNTRIES
      ? "中立港"
      : isAlert
        ? `${nationName || "他国"} · ⚠ 警戒`
        : ottomanDisguised
          ? `${nationName || "奥斯曼"} · 伪装`
          : `${nationName || "本国"}同盟`;
    const ownerBadgeCls = ownerIdx >= WorldConst.TOTAL_COUNTRIES
      ? "is-neutral"
      : isAlert
        ? "is-alert"
        : "is-ally";
    const buildDays = E ? getPortEcoExtra(E).buildDays : GameConst.EMPTY_SLOT;
    const hasShipBuild = buildDays !== null;
    let avgPrice = 100;
    const com = E ? E.commerce : 0;
    const ind = E ? E.industry : 0;
    const comInv = E ? E.commerceInvest : 0;
    const indInv = E ? E.industryInvest : 0;
    if (E) {
      let sum = 0;
      for (let i = 0; i < 10; i++) sum += E.getPrices(i);
      avgPrice = Math.trunc(sum / 10) + 50;
    }
    const infVals: number[] = [];
    if (E && !isAlert) {
      for (let i = 0; i < WorldConst.TOTAL_COUNTRIES; i++) infVals.push(E.getInfluence(i));
    }
    const showSupportBody = Boolean(E && !isAlert && portSupportExpanded);
    const trKey = `P|${P}|${portName}|${regionName}|${ownerBadgeText}|${buildDays}|${com}|${ind}|${comInv}|${indInv}|${avgPrice}|${showSupportBody ? infVals.join(",") : "C"}`;
    if (trKey !== lastTrKey) {
      lastTrKey = trKey;
      const supRowsHtml = showSupportBody
        ? infVals.map((pct, i) => {
            const nn = scene.nations?.[i] ? cleanText(scene.nations[i]).trim() : `国${i + 1}`;
            const isOwner = ownerIdx === i;
            return `<div class="uw2-hud-sup-row">` +
              `<div class="uw2-hud-sup-head"><span>${nn}${isOwner ? " ★" : ""}</span><b>${pct}%</b></div>` +
              `<div class="uw2-bar-track" style="height:5px;"><div class="uw2-bar-fill ${isOwner ? "" : "green"}" style="width:${Math.min(100, pct)}%"></div></div>` +
              `</div>`;
          }).join("")
        : "";
      trEl.innerHTML = `
        <div class="uw2-hud-port-body">
          <div class="uw2-hud-port-head">
            <span class="uw2-hud-port-name">${portName}</span>
            <div class="uw2-hud-port-tags">
              <span class="uw2-hud-owner-pill ${ownerBadgeCls}">${ownerBadgeText}</span>
              <span class="uw2-hud-port-region">${regionName}</span>
            </div>
          </div>
          ${E ? `
          <div class="uw2-hud-port-row">
            <span>商业 <b>${com}</b> <small class="uw2-hud-port-inv">(投资 ${comInv})</small></span>
            <span>物价 <b class="uw2-hud-port-accent">${avgPrice}%</b></span>
          </div>
          <div class="uw2-hud-port-row">
            <span>工业 <b>${ind}</b> <small class="uw2-hud-port-inv">(投资 ${indInv})</small></span>
            ${hasShipBuild ? `<span class="uw2-hud-build-pill">${buildDays > 0 ? `造船 剩${buildDays}天` : "新船完工"}</span>` : ""}
          </div>
          ${isAlert ? `<div class="uw2-hud-alert-hint">⚠ 声望不足 80，进店可能遭盘查（支持度需入旅馆打探）</div>` : ""}` : ""}
        </div>
      `;
      if (E && !isAlert) {
        const supWrap = document.createElement("div");
        supWrap.className = "uw2-hud-sup-wrap";
        const supBtn = document.createElement("button");
        supBtn.type = "button";
        supBtn.className = "uw2-hud-sup-btn";
        supBtn.textContent = portSupportExpanded ? "收起各国支持度 ▴" : "各国支持度 ▾";
        supBtn.addEventListener("pointerdown", e => e.stopPropagation());
        supBtn.addEventListener("mousedown", e => e.stopPropagation());
        supBtn.addEventListener("click", e => {
          e.stopPropagation();
          if (isHudHotkeysBlocked()) return;
          portSupportExpanded = !portSupportExpanded;
          syncDomWorldHud(scene, false);
        });
        supWrap.appendChild(supBtn);
        if (showSupportBody) {
          const grid = document.createElement("div");
          grid.className = "uw2-hud-sup-grid";
          grid.innerHTML = supRowsHtml;
          supWrap.appendChild(grid);
        }
        (trEl.firstElementChild ?? trEl).appendChild(supWrap);
      }
    }

    // 港内建筑一键直达（4×3 固定宫格占位 + 专属图标，保持肌肉记忆位置不变）
    if (PortMove.enabled(c) && scene.entrances) {
      let presentMask = 0;
      let openMask = 0;
      for (let k = 0; k < 12; k++) {
        if (!PortMove.present(scene, k)) continue;
        presentMask |= 1 << k;
        if (scene.isOpen?.(k)) openMask |= 1 << k;
      }
      let guardKey = "N";
      if (!scene.night?.()) {
        const gParts: string[] = [];
        for (let b = 4; b < 8; b++) {
          const n = scene.npc?.(b);
          if (n && n.d === 2) gParts.push(`${n.x},${n.y}`);
        }
        guardKey = gParts.join(";");
      }
      const pmReachKey = `${m.isGaiden ? "G" : "U"}|${P}|${presentMask}|${openMask}|${scene.hx},${scene.hy},${scene.vx},${scene.vy}|${guardKey}`;
      if (scene !== lastPmReachScene || pmReachKey !== lastPmReachKey) {
        lastPmReachScene = scene;
        lastPmReachKey = pmReachKey;
        lastPmReachMask = presentMask ? PortMove.reachableMask(scene) : 0;
      }
      const reachMask = lastPmReachMask;
      const pmKey = `${m.isGaiden ? "G" : "U"}|${P}|${presentMask}|${openMask}|${reachMask}`;
      pmEl.style.display = presentMask ? "grid" : "none";
      pmEl.style.gridTemplateColumns = "";
      pmEl.style.gap = "";
      if (pmKey !== lastPmKey) {
        lastPmKey = pmKey;
        pmEl.innerHTML = "";
        for (let k = 0; k < 12; k++) {
          const present = (presentMask & (1 << k)) !== 0;
          const open = (openMask & (1 << k)) !== 0;
          const ok = (reachMask & (1 << k)) !== 0;
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = present
            ? `uw2-pm-btn ${open ? "open" : "closed"}`
            : "uw2-pm-btn absent";
          btn.disabled = !present || !ok;
          const bldLabel =
            k === 7 && m.isGaiden
              ? P === 4
                ? "海盗总部"
                : P === 8
                  ? "贝尔蒂家"
                  : BLD_NAMES[k]
              : BLD_NAMES[k] || "";
          btn.title = present ? bldLabel : `${bldLabel}（本港无此设施）`;
          btn.innerHTML = `${present ? `<span class="uw2-pm-dot"></span>` : ""}${BLD_ICONS[k] || ""}<span class="uw2-pm-lbl">${bldLabel}</span>`;
          btn.addEventListener("pointerdown", e => e.stopPropagation());
          btn.addEventListener("mousedown", e => e.stopPropagation());
          if (present) {
            btn.addEventListener("click", e => {
              e.stopPropagation();
              if (isWorldInputLocked()) return;
              if (!currentScene || currentScene.c?.scr?.wideDialog) return;
              currentScene.pmTarget = k;
            });
          }
          pmEl.appendChild(btn);
        }
      }
    } else {
      pmEl.style.display = "none";
    }
  } else {
    lastPmReachScene = null;
    lastPmReachKey = "";
    const { windDir, windStr, curDir, curStr, daysAtSea: days } = getSeaEnv(m);
    const fl = fleetByRef(m, scene.fleet);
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
        const fl = fleetByRef(m, scene.fleet);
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
  const rawNeedle = scene.needle ?? 0;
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
    const invKey = `${atSea ? 1 : 0}|${m.globals.port ?? -1}|${m.party.inventory.join(",")}|${m.globals.daysAtSea}`;
    if (invKey !== lastBlToolsSurveyKey) {
      lastBlToolsSurveyKey = invKey;
      cachedCanWorldMap = Boolean(getWorkState(m).exploreTotal);
      cachedSurveyItem = atSea && cm?.findBestSurveyItem ? cm.findBestSurveyItem() : null;
    }
    const canWorldMap = cachedCanWorldMap;
    const surveyItem = cachedSurveyItem;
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
      lastSeaTileScene = null;
      lastSeaTileKey = "";
      lastSeaOrdScene = null;
      lastSeaOrdKey = "";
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
      const fl = fleetByRef(m, scene.fleet);
      const hasSeaInterp = Boolean(scene._seaInterp);
      const seaTileKey = `${fl.x}|${fl.y}|${m.globals.seaFlags}|${m.globals.seaFlags2}|${m.globals.time}|${m.globals.weather}`;
      if (!hasSeaInterp || scene !== lastSeaTileScene || seaTileKey !== lastSeaTileKey) {
        lastSeaTileScene = hasSeaInterp ? scene : null;
        lastSeaTileKey = seaTileKey;
        cachedDockPid = scene.nearbyDockPort?.() ?? null;
        cachedDockName = cachedDockPid !== null ? cleanText(m.port(cachedDockPid).name) : "";
        cachedLandInfo = scene.nearbyLandInfo?.() ?? { landed: false, count: 0, discoveryName: "" };
        cachedCanDel = Boolean(scene.canDelegate?.());
      }
      const ordBucket = Math.floor((scene._seaInterp?.seq ?? 0) / 3);
      const seaOrdKey = `${fl.x}|${fl.y}|${m.globals.time}|${ordBucket}`;
      if (!hasSeaInterp || scene !== lastSeaOrdScene || seaOrdKey !== lastSeaOrdKey) {
        lastSeaOrdScene = hasSeaInterp ? scene : null;
        lastSeaOrdKey = seaOrdKey;
        cachedOrdSum = cm?.orderSummary ? cm.orderSummary() : { nearFleets: 0, isNight: false };
      }
      const dockPid = cachedDockPid;
      const dockName = cachedDockName;
      const landInfo = cachedLandInfo;
      const isStopped = Boolean(m.globals.seaFlags2 & SeaFlag2.STOPPED);
      const canDel = cachedCanDel;
      const ordSum = cachedOrdSum;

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
