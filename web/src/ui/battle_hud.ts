// ui/battle_hud.ts — 海战 HUD、战场 Canvas 视图与信息弹窗
// 左侧 (20, 10, 728×700) 渲染 1.75× 缩放六角格海战场，右侧显示旗舰状态、风向与战术小地图。
import { createDomModal, createScrollMemory, getPersonPortraitSrc } from "./modal_base.ts";
import { encodeUtf8FieldBytes } from "../core/utf8_cstr.ts";
import { getWebUiScale } from "../core/ui_scale.ts";
import type { Screen } from "../core/screen.ts";
import type { NavalBattle } from "../scenes/battle.ts";
import type { BattleCapturePick } from "./dos/protocol.ts";
import {
  renderPersonDetailsCard,
  renderPersonIdentityHead,
  renderPersonListItem,
  renderPersonStatGrid,
  type PersonInfoMeta,
} from "./info_cards.ts";
import { hideDomWorldHud } from "./world_hud.ts";
import { decodeCleanCstr, toSimp } from "./text_util.ts";
import { GameConst, ShipSlotFlag } from "../model/flags.ts";
import {
  fleetByAddr,
  fleetShipSlot,
  getPartySalaryUnit,
  personByAddr,
  personRawBytes,
  shipSlotByAddr,
} from "../model/world_helpers.ts";
import type { PersonView, ShipSlotView, WorldModel } from "../model/schema_views.ts";
import { isFortressCoreProtected } from "../game/gaiden_fortress.ts";
import {
  battleHexCenter,
  type BattleViewport,
  renderHdBattle,
  resetBattleSmoothState,
} from "../renderer/battle_hd.ts";

export const BATTLE_VIEWPORT = { x: 20, y: 10, w: 728, h: 700, srcW: 416, srcH: 400 };

const WIND_NAMES = ["北", "东北", "东南", "南", "西南", "西北"];
const WIND_ANGLES = [0, 60, 120, 180, 240, 300];

let battleRoot: HTMLElement | null = null;
let statusCard: HTMLElement | null = null;
let miniCanvas: HTMLCanvasElement | null = null;
let miniCtx: CanvasRenderingContext2D | null = null;
let msgCard: HTMLElement | null = null;
let msgText: HTMLElement | null = null;
let actionCard: HTMLElement | null = null;
let hoverCard: HTMLElement | null = null;
let miniResetBtn: HTMLButtonElement | null = null;
let activeBattle: NavalBattle | null = null;
let lastStatusKey = "";

function arrowSvg(deg: number): string {
  return `<svg class="uw2-dir-arrow" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">`
    + `<circle cx="12" cy="12" r="10" fill="rgba(61,40,23,0.06)" stroke="rgba(138,93,23,0.45)" stroke-width="1.2"/>`
    + `<g transform="rotate(${deg} 12 12)">`
    + `<polygon points="12,3.5 16,14 12,11.6 8,14" fill="#9e2a2b"/>`
    + `<polygon points="12,20.5 14.5,14 12,15.4 9.5,14" fill="#5e4732"/>`
    + `</g></svg>`;
}

export function computeBattleMinimapCenter(relX: number, relY: number): { cx: number; cy: number } {
  const nx = Math.max(0, Math.min(1, relX));
  const ny = Math.max(0, Math.min(1, relY));
  return { cx: nx * 0x34, cy: ny * 0x30 };
}

function resetBattleCamOverride(battle: NavalBattle) {
  if (!battle || !battle._hdCamOverride) return;
  battle._hdCamOverride = null;
  if (battle.c?.scr) battle.c.scr.dirty = true;
  if (miniResetBtn) miniResetBtn.style.display = "none";
  statusCard?.classList.remove("is-panned");
}

function panBattleFromMinimap(battle: NavalBattle, clientX: number, clientY: number) {
  if (!battle || !miniCanvas || battle._hdPickActive || document.body?.dataset.uw2Modal === "open") return;
  const rect = miniCanvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  battle._hdCamOverride = computeBattleMinimapCenter((clientX - rect.left) / rect.width, (clientY - rect.top) / rect.height);
  if (battle.c?.scr) battle.c.scr.dirty = true;
  if (miniResetBtn) miniResetBtn.style.display = "";
  statusCard?.classList.add("is-panned");
  hideBattleHoverCard();
}

function ensureBattleRoot(): HTMLElement | null {
  const host = document.getElementById("uw2-overlay");
  if (!host) return null;
  if (!hoverCard || hoverCard.parentElement !== host) {
    hoverCard = document.createElement("div");
    hoverCard.className = "uw2-card uw2-battle-hover-card";
    hoverCard.style.display = "none";
    host.appendChild(hoverCard);
  }
  if (battleRoot && battleRoot.parentElement === host) return battleRoot;

  battleRoot = document.createElement("div");
  battleRoot.className = "uw2-battle-hud";

  statusCard = document.createElement("div");
  statusCard.className = "uw2-card uw2-battle-card uw2-battle-status-card";
  statusCard.addEventListener("click", () => {
    if (activeBattle?._hdCamOverride) resetBattleCamOverride(activeBattle);
  });

  const miniCard = document.createElement("div");
  miniCard.className = "uw2-card uw2-battle-card uw2-battle-mini-card";
  const miniHead = document.createElement("div");
  miniHead.className = "uw2-battle-mini-head";
  const miniTitle = document.createElement("span");
  miniTitle.className = "uw2-pane-title";
  miniTitle.textContent = "战场态势";
  miniResetBtn = document.createElement("button");
  miniResetBtn.type = "button";
  miniResetBtn.className = "uw2-btn uw2-btn-sm uw2-battle-mini-reset";
  miniResetBtn.textContent = "回旗舰";
  miniResetBtn.style.display = "none";
  miniResetBtn.addEventListener("click", () => { if (activeBattle) resetBattleCamOverride(activeBattle); });
  miniHead.append(miniTitle, miniResetBtn);

  miniCanvas = document.createElement("canvas");
  miniCanvas.width = 208;
  miniCanvas.height = 192;
  miniCanvas.className = "uw2-battle-mini-canvas";
  miniCtx = miniCanvas.getContext("2d");
  let dragging = false;
  miniCanvas.addEventListener("pointerdown", e => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (!activeBattle || activeBattle._hdPickActive || document.body?.dataset.uw2Modal === "open") return;
    e.preventDefault();
    e.stopPropagation();
    dragging = true;
    miniCanvas?.setPointerCapture?.(e.pointerId);
    panBattleFromMinimap(activeBattle, e.clientX, e.clientY);
  });
  miniCanvas.addEventListener("pointermove", e => {
    if (!dragging || !activeBattle) return;
    e.preventDefault();
    panBattleFromMinimap(activeBattle, e.clientX, e.clientY);
  });
  const endDrag = (e: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    miniCanvas?.releasePointerCapture?.(e.pointerId);
  };
  miniCanvas.addEventListener("pointerup", endDrag);
  miniCanvas.addEventListener("pointercancel", endDrag);
  miniCanvas.addEventListener("contextmenu", e => {
    if (!activeBattle?._hdCamOverride) return;
    e.preventDefault();
    e.stopPropagation();
    resetBattleCamOverride(activeBattle);
  });
  miniCard.append(miniHead, miniCanvas);

  msgCard = document.createElement("div");
  msgCard.className = "uw2-card uw2-battle-card uw2-battle-msg-card";
  const msgTitle = document.createElement("div");
  msgTitle.className = "uw2-pane-title";
  msgTitle.textContent = "战况";
  msgText = document.createElement("div");
  msgText.className = "uw2-battle-msg-text";
  msgCard.append(msgTitle, msgText);

  actionCard = document.createElement("div");
  actionCard.className = "uw2-card uw2-battle-card uw2-battle-action-card";
  actionCard.style.display = "none";

  battleRoot.append(statusCard, miniCard, msgCard, actionCard);
  host.appendChild(battleRoot);
  return battleRoot;
}

function hideBattleHoverCard() {
  if (!hoverCard) return;
  hoverCard.style.display = "none";
  hoverCard.innerHTML = "";
}

export function hideDomBattleHud() {
  if (battleRoot) battleRoot.style.display = "none";
  if (actionCard) { actionCard.style.display = "none"; actionCard.innerHTML = ""; }
  if (msgCard) msgCard.style.display = "flex";
  if (miniResetBtn) miniResetBtn.style.display = "none";
  statusCard?.classList.remove("is-panned");
  if (activeBattle) activeBattle._hdCamOverride = null;
  activeBattle = null;
  hideBattleHoverCard();
  delete document.body.dataset.uw2Battle;
  lastStatusKey = "";
  resetBattleSmoothState();
}

function syncBattleMessage(message: string) {
  const text = toSimp(message.trim()) || "—";
  if (msgText && msgText.textContent !== text) msgText.textContent = text;
}

export function showDomBattleContinue(message: string, onContinue: () => void): () => void {
  ensureBattleRoot();
  syncBattleMessage(message);

  const row = document.createElement("div");
  row.className = "uw2-battle-action-head";
  const status = document.createElement("span");
  status.setAttribute("role", "status");
  status.textContent = "等待继续";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "uw2-btn uw2-btn-primary";
  button.textContent = "继续";
  button.onclick = onContinue;
  row.append(status, button);
  msgCard?.appendChild(row);
  return () => {
    button.onclick = null;
    row.remove();
  };
}

export type BattleShipHit = {
  ptr: number;
  kind: "flagship" | "subordinate" | "other";
  isAlly: boolean;
  sideIdx: number;
};

export function hitTestBattleShip(battle: NavalBattle, clientX: number, clientY: number, coarse = false): BattleShipHit | null {
  const scr = battle?.c?.scr;
  const canvas = scr?.canvas as HTMLCanvasElement | undefined;
  const vp = battle?.c?.sys?._battleViewport as BattleViewport | undefined;
  if (!canvas || !vp) return null;
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  const vw = scr.viewW || 1280;
  const vh = scr.viewH || 720;
  const vx = ((clientX - rect.left) * vw) / rect.width;
  const vy = ((clientY - rect.top) * vh) / rect.height;
  if (vx < vp.x || vx > vp.x + vp.w || vy < vp.y || vy > vp.y + vp.h) return null;

  const ox = battle.u8(0x9bef);
  const oy = battle.u8(0x9bf0);
  const scale = vp.scale ?? (vp.w / vp.srcW);
  const hitR = (coarse ? 28 : 22) * scale;
  const curFlagship = battle.u16(0x9bc2);
  const currentSide = battle.u16(0x9bc0);
  const heroSideParity = battle.u16(0x9d3e) ? 0 : 1;
  let best: BattleShipHit | null = null;
  let bestD = Infinity;

  for (let k = 0; k < 4; k++) {
    const E = 0x97e0 + 8 * k;
    for (let B = battle.u16(E); B; B = battle.u16(B + 8)) {
      const slotAddr = battle.u16(B + 2);
      if (!slotAddr) continue;
      if (!shipSlotByAddr(battle.m, slotAddr).durability || (battle.u8(B + 0x0c) & 0x40)) continue;
      const [gx, gy] = battle.pos(B);
      const [sx, sy] = battleHexCenter(gx, gy, ox, oy, vp, scale);
      const d = Math.hypot(vx - sx, vy - sy);
      if (d <= hitR && d < bestD) {
        bestD = d;
        const kind: BattleShipHit["kind"] =
          B === curFlagship
            ? "flagship"
            : E === currentSide && battle.alive(B)
              ? "subordinate"
              : "other";
        best = { ptr: B, kind, isAlly: (k & 1) === heroSideParity, sideIdx: k };
      }
    }
  }
  return best;
}

function appendHoverStat(wrap: HTMLElement, label: string, value: string, danger = false) {
  const item = infoEl("span", danger ? "uw2-battle-stat-item is-danger" : "uw2-battle-stat-item");
  item.append(infoEl("span", "", `${label} `), infoEl("strong", "", value));
  wrap.appendChild(item);
}

function showBattleHoverCard(battle: NavalBattle, hit: BattleShipHit) {
  if (typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)")?.matches) {
    hideBattleHoverCard();
    return;
  }
  ensureBattleRoot();
  if (!hoverCard) return;

  const m: WorldModel = battle.m;
  const codec = battle.c.codec;
  const dec = (bts: Uint8Array) => toSimp(decodeCleanCstr(codec, bts));
  const B = hit.ptr;
  const slot = shipSlotByAddr(m, battle.u16(B + 2));
  const ship = m.ship(slot.ship);
  const type = m.shipType(ship.type);
  const typeName = dec(m.ship(ship.type + 0x28).nameBytes);
  const sName = dec(ship.nameBytes);
  const fl = battle.u8(B + 0x0d);
  const E = 0x97e0 + 8 * hit.sideIdx;
  const currentSide = battle.u16(0x9bc0);
  const isOwn = E === currentSide;
  const isFlag = battle.u16(E) === B;
  const factionLabel = isOwn ? "我方" : hit.isAlly ? "盟友" : hit.sideIdx >= 2 ? "敌援" : "敌方";
  const titleText = isOwn ? `${(fl & 0x0f) + 1}号 ${sName}` : sName;

  const scr = battle?.c?.scr;
  const canvas = scr?.canvas as HTMLCanvasElement | undefined;
  const vp = battle?.c?.sys?._battleViewport as BattleViewport | undefined;
  if (canvas?.getBoundingClientRect && vp) {
    const rect = canvas.getBoundingClientRect();
    const vw = scr.viewW || 1280;
    const vh = scr.viewH || 720;
    if (rect.width > 0 && rect.height > 0) {
      const s = getWebUiScale() || 1;
      const leftPx = Math.round((rect.left + (vp.x / vw) * rect.width + 12) / s);
      const bottomPx = Math.round((window.innerHeight - (rect.top + ((vp.y + vp.h) / vh) * rect.height) + 12) / s);
      hoverCard.style.left = `${Math.max(8, leftPx)}px`;
      hoverCard.style.bottom = `${Math.max(8, bottomPx)}px`;
    }
  }

  hoverCard.replaceChildren();
  const head = infoEl("div", "uw2-battle-hover-head");
  head.append(makePill(factionLabel, hit.isAlly ? "ok" : "err"));
  if (isFlag) head.appendChild(makePill("旗舰", "is-gold"));
  head.append(infoEl("strong", "uw2-battle-hover-name", titleText), makePill(typeName));
  hoverCard.appendChild(head);

  const stats = infoEl("div", "uw2-battle-hover-stats");
  const durPct = slot.maxDurability > 0 ? (slot.durability * 100) / slot.maxDurability : 0;
  const crewDanger = slot.crew < type.minCrew || (ship.maxCrew > 0 && slot.crew * 100 < ship.maxCrew * 35);
  const ammo = battle.u16(B + 0x0e);
  const morale = battle.u8(B + 0x17);
  const range = battle.u8(B + 0x15);
  appendHoverStat(stats, "耐久", `${slot.durability}/${slot.maxDurability}`, durPct < 35);
  appendHoverStat(stats, "水手", `${slot.crew}/${ship.maxCrew}`, crewDanger);
  appendHoverStat(stats, "火炮", slot.guns ? `${slot.guns}门(射${range})` : "无");
  appendHoverStat(stats, "弹药", `${ammo}`);
  appendHoverStat(stats, "士气", `${morale}`, morale < 35);
  hoverCard.appendChild(stats);

  if (hit.kind === "subordinate") {
    const f = battle.u8(B + 0x0c);
    const orders = infoEl("div", "uw2-battle-hover-orders");
    orders.append(
      makePill((f & 2) ? "攻击" : "退避", (f & 2) ? "ok" : ""),
      makePill((f & 0x10) ? "炮击" : "肉搏"),
    );
    if (f & 0x80) {
      const T = battle.u16(B + 6);
      const sideTag = (battle.u8(T + 0x0d) & 0x20) ? "敌援" : "敌";
      orders.appendChild(makePill(`目标 ${sideTag}·${dec(battle.shipName(battle.u8(T + 0x0d) & 0x0f))}`, "err"));
    } else {
      orders.appendChild(makePill("目标 委任"));
    }
    hoverCard.appendChild(orders);
  }

  hoverCard.style.display = "flex";
}

function bindBattleCanvasPick(
  battle: NavalBattle,
  canvas: HTMLCanvasElement | undefined,
  opts: {
    getHoverPtr: (hit: BattleShipHit | null) => number;
    onPick: (hit: BattleShipHit) => void;
  },
): () => void {
  const scr = battle?.c?.scr;
  const clearHover = () => {
    if (battle._hdHoverShip) {
      battle._hdHoverShip = 0;
      if (scr) scr.dirty = true;
    }
    if (canvas) canvas.style.cursor = "";
    hideBattleHoverCard();
  };
  if (!canvas) return clearHover;

  let touchTrack: { id: number; startX: number; startY: number; downAt: number; moved: boolean } | null = null;
  let multiTouchBlocked = false;
  let lastTouchTapAt = 0;

  const onMouseMove = (e: MouseEvent) => {
    if (document.body?.dataset.uw2Modal === "open") { clearHover(); return; }
    const hit = hitTestBattleShip(battle, e.clientX, e.clientY);
    const hoverPtr = opts.getHoverPtr(hit);
    if (battle._hdHoverShip !== hoverPtr) {
      battle._hdHoverShip = hoverPtr;
      if (scr) scr.dirty = true;
    }
    canvas.style.cursor = hit ? "pointer" : "";
    if (hit) showBattleHoverCard(battle, hit);
    else hideBattleHoverCard();
  };

  const dispatchPick = (clientX: number, clientY: number, coarse: boolean, e: Event) => {
    if (document.body?.dataset.uw2Modal === "open") return;
    const hit = hitTestBattleShip(battle, clientX, clientY, coarse);
    if (!hit) return;
    e.preventDefault?.();
    e.stopPropagation?.();
    opts.onPick(hit);
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === "mouse" || document.body?.dataset.uw2Modal === "open") return;
    const pid = e.pointerId ?? 0;
    if (touchTrack && touchTrack.id !== pid) {
      multiTouchBlocked = true;
      touchTrack = null;
      return;
    }
    multiTouchBlocked = false;
    touchTrack = {
      id: pid,
      startX: e.clientX,
      startY: e.clientY,
      downAt: performance.now(),
      moved: false,
    };
  };

  const onPointerMove = (e: PointerEvent) => {
    const pid = e.pointerId ?? 0;
    if (!touchTrack || pid !== touchTrack.id || touchTrack.moved) return;
    if (Math.hypot(e.clientX - touchTrack.startX, e.clientY - touchTrack.startY) > 14) {
      touchTrack.moved = true;
    }
  };

  const onPointerUp = (e: PointerEvent) => {
    if (e.pointerType === "mouse") return;
    const pid = e.pointerId ?? 0;
    if (!touchTrack || pid !== touchTrack.id) {
      multiTouchBlocked = false;
      return;
    }
    const track = touchTrack;
    touchTrack = null;
    const blocked = multiTouchBlocked;
    multiTouchBlocked = false;
    if (blocked || track.moved || performance.now() - track.downAt >= 450) return;
    lastTouchTapAt = performance.now();
    dispatchPick(e.clientX, e.clientY, true, e);
  };

  const onPointerCancel = (e: PointerEvent) => {
    const pid = e.pointerId ?? 0;
    if (touchTrack?.id === pid) touchTrack = null;
    multiTouchBlocked = false;
  };

  const onClick = (e: MouseEvent) => {
    if (e.button !== 0 || performance.now() - lastTouchTapAt < 400) return;
    dispatchPick(e.clientX, e.clientY, false, e);
  };

  canvas.addEventListener("mousemove", onMouseMove);
  canvas.addEventListener("mouseleave", clearHover);
  canvas.addEventListener("pointerdown", onPointerDown, true);
  canvas.addEventListener("pointermove", onPointerMove, true);
  canvas.addEventListener("pointerup", onPointerUp, true);
  canvas.addEventListener("pointercancel", onPointerCancel, true);
  canvas.addEventListener("click", onClick, true);

  return () => {
    canvas.removeEventListener("mousemove", onMouseMove);
    canvas.removeEventListener("mouseleave", clearHover);
    canvas.removeEventListener("pointerdown", onPointerDown, true);
    canvas.removeEventListener("pointermove", onPointerMove, true);
    canvas.removeEventListener("pointerup", onPointerUp, true);
    canvas.removeEventListener("pointercancel", onPointerCancel, true);
    canvas.removeEventListener("click", onClick, true);
    clearHover();
  };
}

/** 右侧海战 HUD 主回合指令面板：内联「全舰信号」切换 + 6 项主指令 + 战场直点友船/情报 */
export function runDomBattleTurnPanel(
  battle: NavalBattle,
  labels: string[],
  disabledMask: number,
): Promise<{ cmd: number; shipPtr?: number; inspectShipPtr?: number }> {
  const root = ensureBattleRoot();
  if (!root || !actionCard || !msgCard) return Promise.resolve({ cmd: 0 });
  const scr = battle?.c?.scr;
  const canvas = scr?.canvas as HTMLCanvasElement | undefined;
  const cur = battle.u16(0x9bc2);
  const canSignal = labels.length >= 8 && !(disabledMask & (1 << 3));

  return new Promise(resolve => {
    let settled = false;
    const cmdIndices = labels.length >= 8 ? [0, 1, 2, 5, 6, 7] : labels.map((_, i) => i);
    const enabledIndices = cmdIndices.filter(i => !(disabledMask & (1 << i)));
    let selPos = 0;

    let unbindCanvasPick = () => {};
    const done = (res: { cmd: number; shipPtr?: number; inspectShipPtr?: number }) => {
      if (settled) return;
      settled = true;
      window.removeEventListener("keydown", onKey, true);
      unbindCanvasPick();
      if (actionCard) { actionCard.style.display = "none"; actionCard.innerHTML = ""; }
      if (msgCard) msgCard.style.display = "flex";
      resolve(res);
    };

    msgCard!.style.display = "none";
    actionCard!.style.display = "flex";
    actionCard!.innerHTML = "";

    if (canSignal) {
      const sigBar = document.createElement("div");
      sigBar.className = "uw2-battle-signal-bar";
      const sigTitle = document.createElement("span");
      sigTitle.className = "uw2-pane-title";
      sigTitle.textContent = "全舰信号";
      const sigPills = document.createElement("div");
      sigPills.className = "uw2-battle-signal-pills";

      const sigDefs: { bit: number; onText: string; offText: string; onTone: "is-danger" | "is-on" }[] = [
        { bit: 8, onText: "撤离", offText: "作战", onTone: "is-danger" },
        { bit: 4, onText: "集结", offText: "分散", onTone: "is-on" },
        { bit: 1, onText: "攻势", offText: "守势", onTone: "is-danger" },
      ];
      const syncSignalBtns = () => {
        const f = battle.u8(cur + 0x0c);
        sigPills.innerHTML = "";
        for (const def of sigDefs) {
          const isOn = Boolean(f & def.bit);
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = `uw2-battle-sig-btn${isOn ? ` ${def.onTone}` : " is-ok"}`;
          btn.textContent = isOn ? def.onText : def.offText;
          btn.addEventListener("click", () => {
            const nf = battle.u8(cur + 0x0c) ^ def.bit;
            battle.set8(cur + 0x0c, nf);
            for (let B = battle.u16(cur + 8); B; B = battle.u16(B + 8)) {
              battle.set8(B + 0x0c, (battle.u8(B + 0x0c) & 0xf0) | (nf & 0x0d) | ((nf & 1) << 1));
            }
            if (scr) scr.dirty = true;
            syncSignalBtns();
          });
          sigPills.appendChild(btn);
        }
      };
      syncSignalBtns();
      sigBar.append(sigTitle, sigPills);
      actionCard!.appendChild(sigBar);
    }

    const head = document.createElement("div");
    head.className = "uw2-battle-action-head";
    const tEl = document.createElement("span");
    tEl.className = "uw2-pane-title";
    tEl.textContent = "战斗指令";
    head.appendChild(tEl);

    const grid = document.createElement("div");
    grid.className = cmdIndices.length <= 3 ? "uw2-battle-cmd-row" : "uw2-battle-cmd-grid";
    const btns = new Map<number, HTMLButtonElement>();

    cmdIndices.forEach(idx => {
      const dis = !!(disabledMask & (1 << idx));
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "uw2-battle-cmd-btn";
      btn.disabled = dis;
      btn.textContent = toSimp(labels[idx] || "");
      btn.addEventListener("mouseenter", () => {
        if (!dis) {
          const p = enabledIndices.indexOf(idx);
          if (p >= 0) { selPos = p; syncSel(); }
        }
      });
      btn.addEventListener("click", () => { if (!dis) done({ cmd: idx }); });
      btns.set(idx, btn);
      grid.appendChild(btn);
    });

    const syncSel = () => {
      const activeIdx = enabledIndices[selPos];
      btns.forEach((b, idx) => b.classList.toggle("selected", idx === activeIdx));
    };
    syncSel();

    const move = (step: number) => {
      if (!enabledIndices.length) return;
      selPos = (selPos + step + enabledIndices.length) % enabledIndices.length;
      syncSel();
    };

    const onKey = (e: KeyboardEvent) => {
      if (document.body?.dataset.uw2Modal === "open") return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === "ArrowUp" || e.key === "ArrowLeft" || e.code === "KeyW" || e.code === "KeyA") { e.preventDefault(); e.stopPropagation(); move(-1); }
      else if (e.key === "ArrowDown" || e.key === "ArrowRight" || e.code === "KeyS" || e.code === "KeyD") { e.preventDefault(); e.stopPropagation(); move(1); }
      else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault(); e.stopPropagation();
        const activeIdx = enabledIndices[selPos];
        if (activeIdx !== undefined) done({ cmd: activeIdx });
      }
    };

    window.addEventListener("keydown", onKey, true);
    unbindCanvasPick = bindBattleCanvasPick(battle, canvas, {
      getHoverPtr: hit => (hit ? hit.ptr : 0),
      onPick: hit => {
        if (hit.kind === "subordinate") done({ cmd: -1, shipPtr: hit.ptr });
        else done({ cmd: -1, inspectShipPtr: hit.ptr });
      },
    });

    actionCard!.append(head, grid);
  });
}

/** 在右侧海战 HUD 底部无遮挡呈现战斗指令菜单（绝不模糊或盖住左侧战场） */
export function runDomBattleMenu(
  labels: string[],
  disabledMask: number,
  cancelable: boolean,
  title = "战斗指令",
): Promise<number> {
  const root = ensureBattleRoot();
  if (!root || !actionCard || !msgCard) return Promise.resolve(cancelable ? 0xff : 0);

  return new Promise(resolve => {
    let settled = false;
    let selected = 0;
    for (let i = 0; i < labels.length; i++) {
      if (!(disabledMask & (1 << i))) { selected = i; break; }
    }

    const done = (idx: number) => {
      if (settled) return;
      settled = true;
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("contextmenu", onCtx, true);
      if (actionCard) { actionCard.style.display = "none"; actionCard.innerHTML = ""; }
      if (msgCard) msgCard.style.display = "flex";
      resolve(idx);
    };

    msgCard!.style.display = "none";
    actionCard!.style.display = "flex";
    actionCard!.innerHTML = "";

    const head = document.createElement("div");
    head.className = "uw2-battle-action-head";
    const tEl = document.createElement("span");
    tEl.className = "uw2-pane-title";
    tEl.textContent = title || "战斗指令";
    head.appendChild(tEl);
    if (cancelable) {
      const backBtn = document.createElement("button");
      backBtn.className = "uw2-btn uw2-btn-sm";
      backBtn.textContent = "返回";
      backBtn.addEventListener("click", () => done(0xff));
      head.appendChild(backBtn);
    }

    const grid = document.createElement("div");
    grid.className = labels.length <= 3 ? "uw2-battle-cmd-row" : "uw2-battle-cmd-grid";
    const btns: HTMLButtonElement[] = [];

    labels.forEach((raw, i) => {
      const dis = !!(disabledMask & (1 << i));
      const btn = document.createElement("button");
      btn.className = "uw2-battle-cmd-btn";
      btn.disabled = dis;
      btn.textContent = toSimp(raw);
      btn.addEventListener("mouseenter", () => { if (!dis) { selected = i; syncSel(); } });
      btn.addEventListener("click", () => { if (!dis) done(i); });
      btns.push(btn);
      grid.appendChild(btn);
    });

    const syncSel = () => {
      btns.forEach((b, i) => b.classList.toggle("selected", i === selected));
    };
    syncSel();

    const move = (step: number) => {
      for (let k = 1; k <= labels.length; k++) {
        const next = (selected + step * k + labels.length) % labels.length;
        if (!(disabledMask & (1 << next))) { selected = next; syncSel(); break; }
      }
    };

    const onKey = (e: KeyboardEvent) => {
      if (document.body?.dataset.uw2Modal === "open") return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === "ArrowUp" || e.key === "ArrowLeft" || e.code === "KeyW" || e.code === "KeyA") { e.preventDefault(); e.stopPropagation(); move(-1); }
      else if (e.key === "ArrowDown" || e.key === "ArrowRight" || e.code === "KeyS" || e.code === "KeyD") { e.preventDefault(); e.stopPropagation(); move(1); }
      else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault(); e.stopPropagation();
        if (!(disabledMask & (1 << selected))) done(selected);
      } else if (e.key === "Escape" && cancelable) {
        e.preventDefault(); e.stopPropagation();
        done(0xff);
      }
    };
    const onCtx = (e: MouseEvent) => {
      if (document.body?.dataset.uw2Modal === "open") return;
      if (cancelable) { e.preventDefault(); e.stopPropagation(); done(0xff); }
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("contextmenu", onCtx, true);

    actionCard!.append(head, grid);
  });
}

/** 在右侧海战 HUD 底部无遮挡呈现是/否确认（同时显示完整战况提问，绝不盖住战场） */
export function runDomBattleYesNo(promptText: string, yesLabel = "是", noLabel = "否"): Promise<number> {
  const root = ensureBattleRoot();
  if (!root || !actionCard || !msgCard) return Promise.resolve(0);

  return new Promise(resolve => {
    let settled = false;
    const done = (v: number) => {
      if (settled) return;
      settled = true;
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("contextmenu", onCtx, true);
      if (actionCard) { actionCard.style.display = "none"; actionCard.innerHTML = ""; }
      if (msgCard) msgCard.style.display = "flex";
      resolve(v);
    };

    msgCard!.style.display = "none";
    actionCard!.style.display = "flex";
    actionCard!.innerHTML = "";

    const head = document.createElement("div");
    head.className = "uw2-pane-title";
    head.textContent = "确认";

    const msg = document.createElement("div");
    msg.className = "uw2-battle-msg-text";
    msg.textContent = promptText || "确定执行此操作？";

    const row = document.createElement("div");
    row.className = "uw2-dialog-actions";
    row.style.marginTop = "auto";

    const noBtn = document.createElement("button");
    noBtn.className = "uw2-btn";
    noBtn.textContent = noLabel;
    noBtn.addEventListener("click", () => done(0));

    const yesBtn = document.createElement("button");
    yesBtn.className = "uw2-btn uw2-btn-primary";
    yesBtn.textContent = yesLabel;
    yesBtn.addEventListener("click", () => done(1));

    const onKey = (e: KeyboardEvent) => {
      if (document.body?.dataset.uw2Modal === "open") return;
      if (e.key === "Enter" || e.key === "y" || e.key === "Y") { e.preventDefault(); e.stopPropagation(); done(1); }
      else if (e.key === "Escape" || e.key === "n" || e.key === "N") { e.preventDefault(); e.stopPropagation(); done(0); }
    };
    const onCtx = (e: MouseEvent) => {
      if (document.body?.dataset.uw2Modal === "open") return;
      e.preventDefault(); e.stopPropagation(); done(0);
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("contextmenu", onCtx, true);

    row.append(noBtn, yesBtn);
    actionCard!.append(head, msg, row);
  });
}

type BattleInfoTab = "ships" | "crew" | "fleets" | "otherShips" | "orders";
type BattleInfoFleet = { addr: number; admiral: number; own: boolean; role: string; ships: number[] };
type BattleInfoData = {
  crew: number[];
  fleets: BattleInfoFleet[];
  ownShips: number[];
  otherShips: number[];
  disabled: number;
};

type FactionFilter = "all" | "ally" | "enemy";

function infoEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  text?: string,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function makePill(text: string, variant: "" | "ok" | "err" | "is-gold" = ""): HTMLSpanElement {
  return infoEl("span", variant ? `uw2-pill ${variant}` : "uw2-pill", text);
}

function makeBadge(text: string, variant: "" | "ok" | "warn" | "muted" | "dim" = ""): HTMLSpanElement {
  return infoEl("span", variant ? `uw2-badge ${variant}` : "uw2-badge", text);
}

function makeKvRow(label: string, value: string, danger = false): HTMLDivElement {
  const row = infoEl("div", "uw2-kv-row");
  row.append(
    infoEl("span", "uw2-kv-label", label),
    infoEl("span", danger ? "uw2-kv-val is-danger" : "uw2-kv-val", value),
  );
  return row;
}

function makeBarRow(
  label: string,
  cur: number,
  max: number,
  tone: "auto" | "green" | "red" | "gold" = "auto",
  valueText?: string,
): HTMLDivElement {
  const pct = max > 0 ? Math.max(0, Math.min(100, Math.round((cur * 100) / max))) : 0;
  let fillCls = "uw2-bar-fill";
  if (tone === "red" || (tone === "auto" && pct < 35)) fillCls += " red";
  else if (tone === "green" || (tone === "auto" && pct >= 35)) fillCls += " green";

  const row = document.createElement("div");
  const head = infoEl("div", "uw2-bar-head");
  head.append(infoEl("span", "", label), infoEl("span", "", valueText ?? `${cur} / ${max}`));
  const track = infoEl("div", "uw2-bar-track");
  const fill = infoEl("div", fillCls);
  fill.style.width = `${pct}%`;
  track.appendChild(fill);
  row.append(head, track);
  return row;
}

function makeSectionHeader(
  title: string,
  count: number,
  pillVariant: "" | "ok" | "err" = "",
): HTMLDivElement {
  const wrap = infoEl("div", "uw2-pane-title-split");
  wrap.append(infoEl("span", "uw2-pane-title", title), makePill(`${count}`, pillVariant));
  return wrap;
}

/** 宽屏海战情报。切换页签和条目时共用一个弹窗及输入锁。 */
export function runDomBattleInfoModal(
  battle: NavalBattle,
  entry: { tab: BattleInfoTab; fleetAddr?: number; other?: boolean; shipPtr?: number },
  data: BattleInfoData,
): Promise<void> {
  hideBattleHoverCard();
  const m: WorldModel = battle.m;
  const { art, codec } = battle.c;
  const cmdObj = battle.sea?.commandsObj?.();
  const bObj = battle.sea?.b;
  const { cannons = [], skills = [], gunW = [] } = (cmdObj?.T ?? {}) as {
    cannons?: Uint8Array[];
    skills?: Uint8Array[];
    gunW?: number[];
  };
  const statLabels = [0, 1, 2, 3, 4, 5, 6]
    .map(i => (bObj?.T?.stats?.[i] ? toSimp(decodeCleanCstr(codec, bObj.T.stats[i])) : ["统率力", "航海术", "知识", "直觉", "勇气", "剑术", "魅力"][i]))
    .concat("运气");
  const crewRoles = (bObj?.T?.crewRoles ?? []) as Uint8Array[];
  const nations = (bObj?.BG?.nations ?? []) as Uint8Array[];
  const dec = (bytes: Uint8Array) => toSimp(decodeCleanCstr(codec, bytes));
  const personName = (p: PersonView) => [dec(p.givenNameBytes), dec(p.familyNameBytes)].filter(Boolean).join("·");
  const shipSlot = (B: number) => shipSlotByAddr(m, battle.u16(B + 2));
  const shipName = (slot: ShipSlotView) => dec(m.ship(slot.ship).nameBytes);

  const isFleetAlly = (fleet: BattleInfoFleet) => fleet.own || fleet.role === "盟友";
  const fleetFactionShort = (fleet: BattleInfoFleet) =>
    fleet.own ? "我方" : fleet.role === "盟友" ? "盟友" : fleet.role === "敌方援军" ? "敌援" : "敌方";

  const fleetByShipPtr = new Map<number, BattleInfoFleet>();
  for (const fleet of data.fleets) {
    for (const ptr of fleet.ships) fleetByShipPtr.set(ptr, fleet);
  }
  const ownFleet = data.fleets.find(fleet => fleet.own);
  const otherFleet = data.fleets.find(fleet => !fleet.own);
  const heroSlotIndexByAddr = new Map<number, number>();
  if (ownFleet) {
    const hf = fleetByAddr(m, ownFleet.addr);
    for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
      const s = fleetShipSlot(hf, i);
      if ((s.flags & ShipSlotFlag.STATE_MASK) === ShipSlotFlag.ACTIVE) {
        heroSlotIndexByAddr.set(s.addr, i);
      }
    }
  }

  const isShipAlly = (B?: number, fleet?: BattleInfoFleet) => {
    if (fleet) return isFleetAlly(fleet);
    if (!B) return false;
    const owner = fleetByShipPtr.get(B);
    if (owner) return isFleetAlly(owner);
    return Boolean(battle.u8(B + 0x0d) & 0x80);
  };
  const isFlagshipPtr = (B?: number, fleet?: BattleInfoFleet) => {
    if (!B) return false;
    const owner = fleet ?? fleetByShipPtr.get(B);
    return owner ? owner.ships[0] === B : Boolean(battle.u8(B + 0x0c) & 0x20);
  };

  const shipStatusMeta = (slot: ShipSlotView, B?: number): { text: string; badge: "ok" | "warn" | "muted" | "dim"; pill: "" | "ok" | "err" } => {
    if (!slot.durability) return { text: "已击沉", badge: "dim", pill: "err" };
    if (B && (battle.u8(B + 0x0c) & 0x40)) return { text: "已离场", badge: "muted", pill: "" };
    if (!slot.crew) return { text: "无人船", badge: "warn", pill: "" };
    if (B && isFortressCoreProtected(battle, B)) return { text: "炮台保护中", badge: "warn", pill: "" };
    if (B) return { text: "在战场", badge: "ok", pill: "ok" };
    return { text: "未参战", badge: "dim", pill: "" };
  };

  const portraitSrcFor = (p: PersonView, personId: number) =>
    getPersonPortraitSrc(art, personRawBytes(p), { isGaiden: m.isGaiden, personId });

  const renderShipCard = (slot: ShipSlotView, B?: number, fleetCtx?: BattleInfoFleet) => {
    const ownerFleet = fleetCtx ?? (B ? fleetByShipPtr.get(B) : undefined);
    const ally = isShipAlly(B, ownerFleet);
    const flagship = isFlagshipPtr(B, ownerFleet);
    const ship = m.ship(slot.ship);
    const type = m.shipType(ship.type);
    const typeName = dec(m.ship(ship.type + 0x28).nameBytes);
    const st = shipStatusMeta(slot, B);
    const heroSlotIdx = heroSlotIndexByAddr.get(slot.addr);
    const isHeroShip = heroSlotIdx !== undefined;
    const cannonIdx = slot.flags & ShipSlotFlag.CANNON_MASK;
    const cannonBytes = cannons[cannonIdx];
    const cannonName = cannonBytes ? dec(cannonBytes) : "无";
    const gunWeight = cannonIdx && gunW[cannonIdx] !== undefined ? ((gunW[cannonIdx] * slot.guns) << 16) >> 16 : 0;

    const fragment = document.createDocumentFragment();

    // 顶部舰船图 + 4 格核心战况指标（与情报中心舰船页保持同等紧凑比例）
    const heroBox = infoEl("div", "uw2-action-box uw2-ship-hero-row");
    const shipUrl = art?.shipUrl?.(ship.type);
    if (shipUrl) {
      const img = document.createElement("img");
      img.src = shipUrl;
      img.alt = typeName;
      img.className = "uw2-ship-art-lg";
      heroBox.appendChild(img);
    }
    if (isHeroShip) {
      const fhId = m.crewSlot(heroSlotIdx).figurehead;
      const fhUrl = fhId ? art?.figureheadUrl?.(fhId) : null;
      if (fhUrl) {
        const fImg = document.createElement("img");
        fImg.src = fhUrl;
        fImg.alt = "";
        fImg.className = "uw2-figurehead-art";
        heroBox.appendChild(fImg);
      }
    }

    if (B) {
      const kpiStrip = infoEl("div", "uw2-ship-supply-grid");
      const ammo = battle.u16(B + 0x0e);
      const power = battle.u8(B + 0x16);
      const morale = battle.u8(B + 0x17);
      const range = battle.u8(B + 0x15);
      const speedVal = isHeroShip && (battle.u8(B + 0x0d) & 0x80) && typeof bObj?.shipSpeed === "function"
        ? `${(bObj.shipSpeed(heroSlotIdx) + 1) >> 1} 节`
        : null;
      const miniCells: Array<[string, string | number]> = [
        ["弹药", ammo],
        ["战力", power],
        ["士气", morale],
        speedVal ? ["航速", speedVal] : ["射程", range],
      ];
      for (const [lb, val] of miniCells) {
        const cell = infoEl("div", "uw2-slot-card uw2-sup-mini-card");
        cell.append(infoEl("span", "uw2-slot-sub", lb), infoEl("strong", "uw2-kv-val", String(val)));
        kpiStrip.appendChild(cell);
      }
      heroBox.appendChild(kpiStrip);
    }
    fragment.appendChild(heroBox);

    // 双栏详情：左栏编成武装 + 右栏耐久/水手/机动进度条
    const bodySplit = infoEl("div", "uw2-split");
    const leftBox = infoEl("div", "uw2-action-box");
    const leftHead = infoEl("div", "uw2-info-head-row");
    const titleEl = infoEl("div", "uw2-detail-title", shipName(slot));
    const tags = infoEl("div", "uw2-meta-tags");
    tags.appendChild(makePill(ownerFleet ? fleetFactionShort(ownerFleet) : ally ? "我方" : "敌方", ally ? "ok" : "err"));
    if (flagship) tags.appendChild(makePill("旗舰", "is-gold"));
    tags.appendChild(makePill(typeName));
    if (st.text !== "在战场") tags.appendChild(makeBadge(st.text, st.badge));
    leftHead.append(titleEl, tags);
    leftBox.appendChild(leftHead);

    const kvList = infoEl("div", "uw2-kv-list");
    if (ownerFleet) {
      const adm = m.person(ownerFleet.admiral);
      kvList.appendChild(makeKvRow("所属舰队", `${personName(adm)}`));
    }
    if (B) {
      const captain = personByAddr(m, battle.u16(B));
      kvList.appendChild(makeKvRow("船长", personName(captain) || "—"));
    } else if (isHeroShip) {
      const cap = m.person(m.crewSlot(heroSlotIdx).captain);
      kvList.appendChild(makeKvRow("船长", personName(cap) || "—"));
    }
    kvList.appendChild(
      makeKvRow(
        "火炮",
        cannonIdx ? `${cannonName} · ${slot.guns}/${ship.maxGuns} 门${gunWeight ? `（重 ${gunWeight}）` : ""}` : cannonName,
      ),
    );
    if (B) {
      kvList.appendChild(makeKvRow("射程", `${battle.u8(B + 0x15)}`));
    }
    kvList.appendChild(makeKvRow("必要水手", `${type.minCrew} 名`, slot.crew < type.minCrew));
    if (isHeroShip) {
      const cs = m.crewSlot(heroSlotIdx);
      const total = slot.crew;
      const watch = Math.trunc(((cs.lookRatio * total) >>> 0) / 100) & 0xffff;
      const drive = Math.trunc(((cs.navRatio * total) >>> 0) / 100) & 0xffff;
      const deck = Math.max(0, total - watch - drive);
      kvList.appendChild(makeKvRow("水手分工", `驾驶 ${drive} · 瞭望 ${watch} · 甲板 ${deck}`));
    }
    leftBox.appendChild(kvList);

    const rightBox = infoEl("div", "uw2-action-box");
    rightBox.appendChild(infoEl("div", "uw2-pane-title", "船体性能"));
    rightBox.appendChild(makeBarRow("耐久", slot.durability, slot.maxDurability || 1, "auto", `${slot.durability} / ${slot.maxDurability}`));
    rightBox.appendChild(
      makeBarRow(
        "水手",
        slot.crew,
        ship.maxCrew || 1,
        slot.crew < type.minCrew || (ship.maxCrew > 0 && slot.crew * 100 < ship.maxCrew * 35) ? "red" : "green",
        `${slot.crew} / ${ship.maxCrew}`,
      ),
    );
    rightBox.appendChild(makeBarRow("转向", slot.turn, type.turn || 1, "gold", `${slot.turn} / ${type.turn}`));
    rightBox.appendChild(makeBarRow("推进", slot.propulsion, type.propulsion || 1, "gold", `${slot.propulsion} / ${type.propulsion}`));
    if (B) {
      const morale = battle.u8(B + 0x17);
      rightBox.appendChild(makeBarRow("士气", morale, 100, morale < 35 ? "red" : "green", `${morale} / 100`));
    }

    bodySplit.append(leftBox, rightBox);
    fragment.appendChild(bodySplit);
    return fragment;
  };

  const personIdByAddr = new Map<number, number>();
  for (const id of data.crew) personIdByAddr.set(m.person(id).addr, id);
  for (const fleet of data.fleets) personIdByAddr.set(m.person(fleet.admiral).addr, fleet.admiral);

  const ownCommandShips = new Map<number, string[]>();
  for (const B of data.ownShips) {
    const capId = personIdByAddr.get(battle.u16(B));
    if (capId === undefined) continue;
    const list = ownCommandShips.get(capId) ?? [];
    list.push(`${isFlagshipPtr(B, ownFleet) ? "旗舰·" : ""}${shipName(shipSlot(B))}`);
    ownCommandShips.set(capId, list);
  }

  type BattlePersonEntry = {
    id: number;
    isAlly: boolean;
    isOwnCrew: boolean;
    isAdmiral: boolean;
    factionShort: string;
    roleLabel: string;
    fleetLabel: string;
    shipTitle: string;
  };

  const personMap = new Map<number, BattlePersonEntry>();
  for (const id of data.crew) {
    const p = m.person(id);
    const isHero = id === m.globals.hero;
    const baseRole = crewRoles[p.role] ? dec(crewRoles[p.role]) : "";
    const cmdShips = ownCommandShips.get(id) ?? [];
    const roleLabel = isHero ? "提督" : cmdShips.length ? (baseRole ? `${baseRole}·舰长` : "舰长") : (baseRole || "航海士");
    personMap.set(id, {
      id,
      isAlly: true,
      isOwnCrew: true,
      isAdmiral: isHero,
      factionShort: "我方",
      roleLabel,
      fleetLabel: ownFleet ? `${personName(m.person(ownFleet.admiral))} 舰队` : "我方舰队",
      shipTitle: cmdShips.join("、"),
    });
  }
  for (const fleet of data.fleets) {
    const ally = isFleetAlly(fleet);
    const flagB = fleet.ships[0];
    const flagTitle = flagB ? `旗舰·${shipName(shipSlot(flagB))}` : "";
    const existing = personMap.get(fleet.admiral);
    if (existing) {
      existing.isAdmiral = true;
      existing.roleLabel = "提督";
      if (!existing.shipTitle && flagTitle) existing.shipTitle = flagTitle;
      continue;
    }
    personMap.set(fleet.admiral, {
      id: fleet.admiral,
      isAlly: ally,
      isOwnCrew: false,
      isAdmiral: true,
      factionShort: fleetFactionShort(fleet),
      roleLabel: "提督",
      fleetLabel: `${personName(m.person(fleet.admiral))} 舰队`,
      shipTitle: flagTitle,
    });
  }
  const peopleList = Array.from(personMap.values()).sort((a, b) => Number(b.isAlly) - Number(a.isAlly));

  const renderBattlePersonCard = (entryInfo: BattlePersonEntry) => {
    const id = entryInfo.id;
    const p = m.person(id);
    const isHero = id === m.globals.hero;

    let titleLabel = "";
    let titleValue = "";
    let salary: number | null = null;
    if (isHero) {
      const H = m.heroInfo();
      const ti = H.rank;
      if (m.isGaiden && m.globals.hero === 1) {
        const prNames = ["见习海盗", "战士", "猛士", "英雄"];
        titleLabel = "海盗等级";
        titleValue = prNames[Math.max(0, Math.min(3, ti))];
      } else {
        titleLabel = "爵位";
        const titleTable = m.globals.hero === 5 ? bObj?.T?.ottomanTitles : bObj?.T?.titles;
        titleValue = ti && titleTable?.[ti] ? dec(titleTable[ti]) : "无";
      }
    } else if (entryInfo.isOwnCrew) {
      for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
        if (m.partyCrew(i) === id) {
          salary = 10 * getPartySalaryUnit(m, i);
          break;
        }
      }
    }

    const meta: PersonInfoMeta = {
      isHero,
      mode: entryInfo.isOwnCrew,
      fullName: personName(p),
      age: p.age,
      shipName: entryInfo.shipTitle,
      roleLabel: entryInfo.roleLabel,
      titleLabel,
      titleValue,
      salary,
      loyalty: p.loyalty,
      navLevel: p.navLevel,
      navExp: p.navExp,
      battleLevel: p.battleLevel,
      battleExp: p.battleExp,
      nation: nations[p.face & 0x0f] ? dec(nations[p.face & 0x0f]) : "—",
      skills: skills.map((sk, i) => ({ label: dec(sk), owned: Boolean(p.skills & (0x10 >> i)) })),
    };

    const card = infoEl("div", "uw2-split uw2-talk-card");
    const leftCard = infoEl("div", "uw2-action-box");
    const head = renderPersonIdentityHead(portraitSrcFor(p, id), meta, undefined, 17);
    const tagsEl = head.querySelector(".uw2-meta-tags");
    if (tagsEl) {
      tagsEl.prepend(makePill(entryInfo.factionShort, entryInfo.isAlly ? "ok" : "err"));
    }
    leftCard.appendChild(head);

    const extraKv = infoEl("div", "uw2-kv-list");
    extraKv.appendChild(makeKvRow("所属舰队", entryInfo.fleetLabel));
    if (entryInfo.isOwnCrew && !isHero) {
      extraKv.appendChild(makeKvRow("忠诚", `${p.loyalty}`, p.loyalty < 30));
    }
    leftCard.appendChild(extraKv);
    renderPersonDetailsCard(leftCard, meta);

    const rightCard = infoEl("div", "uw2-action-box");
    const stats = statLabels.map((label, i) => ({ label, val: p.getStats(i) }));
    rightCard.appendChild(renderPersonStatGrid(stats));

    card.append(leftCard, rightCard);
    return card;
  };

  let jumpToShip: ((ptr: number, ally: boolean) => void) | null = null;
  const jumpableShipPtrs = new Set<number>([
    ...data.ownShips,
    ...((data.disabled & 0x20) ? [] : data.otherShips),
  ]);

  const renderBattleFleetCard = (fleetInfo: BattleInfoFleet) => {
    const { addr, admiral, ships: chain } = fleetInfo;
    const ally = isFleetAlly(fleetInfo);
    const fleet = fleetByAddr(m, addr);
    const p = m.person(admiral);
    const bySlot = new Map(chain.map(B => [shipSlot(B).addr, B]));
    const ships: ShipSlotView[] = [];
    let aliveCount = 0, totalCrew = 0, totalCannons = 0, minDur = 100, minTurn = 100, minProp = 100;
    for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
      const slot = fleetShipSlot(fleet, i);
      if ((slot.flags & ShipSlotFlag.STATE_MASK) !== ShipSlotFlag.ACTIVE) continue;
      ships.push(slot);
      const B = bySlot.get(slot.addr);
      if (slot.durability > 0 && !(B && (battle.u8(B + 0x0c) & 0x40))) aliveCount++;
      totalCrew += slot.crew;
      totalCannons += slot.guns;
      minDur = Math.min(minDur, slot.durability);
      minTurn = Math.min(minTurn, slot.turn);
      minProp = Math.min(minProp, slot.propulsion);
    }

    const fragment = document.createDocumentFragment();
    const summary = infoEl("div", "uw2-action-box uw2-fleet-summary");
    const pImg = document.createElement("img");
    pImg.className = "uw2-portrait-img";
    pImg.alt = personName(p);
    void portraitSrcFor(p, admiral).then(src => { if (src && pImg.isConnected) pImg.src = src; });

    const admBox = infoEl("div", "uw2-fleet-admiral");
    admBox.appendChild(infoEl("div", "uw2-fleet-admiral-name", `${personName(p)} 舰队`));
    const admTags = infoEl("div", "uw2-meta-tags");
    admTags.append(
      makePill(fleetFactionShort(fleetInfo), ally ? "ok" : "err"),
      makePill(`航海 Lv.${p.navLevel}`),
      makePill(`战斗 Lv.${p.battleLevel}`),
    );
    admBox.appendChild(admTags);

    const kpiGrid = infoEl("div", "uw2-fleet-kpi-grid");
    const kpis: Array<{ label: string; val: string; danger?: boolean }> = [
      { label: "存活", val: `${aliveCount}/${ships.length} 艘`, danger: aliveCount === 0 },
      { label: "水手", val: `${totalCrew} 名` },
      { label: "火炮", val: `${totalCannons} 门` },
      { label: "最低耐久", val: String(ships.length ? minDur : 0), danger: ships.length > 0 && minDur < 40 },
      { label: "转向/推进", val: `${ships.length ? minTurn : 0} / ${ships.length ? minProp : 0}` },
      { label: "战力", val: String(fleet.strength) },
    ];
    for (const kpi of kpis) {
      const cell = infoEl("div", "uw2-fleet-kpi");
      cell.append(
        infoEl("span", "uw2-fleet-kpi-label", kpi.label),
        infoEl("span", kpi.danger ? "uw2-fleet-kpi-val is-danger" : "uw2-fleet-kpi-val", kpi.val),
      );
      kpiGrid.appendChild(cell);
    }
    summary.append(pImg, admBox, kpiGrid);
    fragment.appendChild(summary);

    fragment.appendChild(makeSectionHeader("舰队舰船", ships.length, ally ? "ok" : "err"));

    const flagship = chain[0];
    ships.forEach(slot => {
      const B = bySlot.get(slot.addr);
      const ship = m.ship(slot.ship);
      const typeName = dec(m.ship(ship.type + 0x28).nameBytes);
      const st = shipStatusMeta(slot, B);
      const row = document.createElement("button");
      row.type = "button";
      row.className = "uw2-row-card";

      const textWrap = infoEl("div", "uw2-row-card-text");
      const titleRow = infoEl("div", "uw2-row-card-main");
      titleRow.appendChild(infoEl("span", "uw2-slot-title", shipName(slot)));
      if (B && B === flagship) titleRow.appendChild(makePill("旗舰", "is-gold"));
      if (st.text !== "在战场") titleRow.appendChild(makeBadge(st.text, st.badge));
      const subLine = infoEl(
        "div",
        "uw2-slot-sub",
        `${typeName} · 耐久 ${slot.durability}/${slot.maxDurability} · 水手 ${slot.crew}/${ship.maxCrew} · 炮 ${slot.guns}`,
      );
      textWrap.append(titleRow, subLine);

      const metaRight = infoEl("div", "uw2-row-card-meta");
      metaRight.append(
        infoEl("div", "uw2-fleet-row-cap", `转${slot.turn} · 推${slot.propulsion}`),
        infoEl("div", "uw2-slot-sub", B ? `弹药 ${battle.u16(B + 0x0e)}` : "未出战"),
      );
      row.append(textWrap, metaRight);
      if (B && jumpToShip && jumpableShipPtrs.has(B)) {
        row.addEventListener("click", () => jumpToShip?.(B, ally));
      } else {
        row.disabled = true;
      }
      fragment.appendChild(row);
    });
    return fragment;
  };

  const renderOrdersPane = () => {
    const fragment = document.createDocumentFragment();
    const flag = battle.u16(battle.u16(0x9bc0));
    const cards: HTMLElement[] = [];
    for (let B = flag; B; B = battle.u16(B + 8)) {
      if (!battle.alive(B)) continue;
      const slot = shipSlot(B);
      const ship = m.ship(slot.ship);
      const f = battle.u8(B + 0x0c);
      const num = (battle.u8(B + 0x0d) & 0x0f) + 1;

      const card = infoEl("div", "uw2-action-box");
      const topRow = infoEl("div", "uw2-info-head-row");
      const titleGrp = infoEl("div", "uw2-row-card-main");
      titleGrp.appendChild(infoEl("span", "uw2-slot-title", `${num}号 ${shipName(slot)}`));
      if (B === flag) titleGrp.appendChild(makePill("旗舰", "is-gold"));

      const tags = infoEl("div", "uw2-meta-tags");
      if (B === flag) {
        tags.appendChild(makePill("提督指挥", "is-gold"));
      } else {
        const form = (f & 8) ? "撤离" : (f & 4) ? "集结" : "分散";
        const stance = (f & 1) ? "攻势" : "守势";
        const strat = (f & 2) ? "攻击" : "退避";
        const tactic = (f & 0x10) ? "炮击" : "肉搏";
        tags.append(
          makeBadge(form, (f & 8) ? "warn" : "muted"),
          makePill(stance, (f & 1) ? "err" : "ok"),
          makeBadge(strat, (f & 2) ? "ok" : "warn"),
          makeBadge(tactic, "muted"),
        );
        if (f & 0x80) {
          const T = battle.u16(B + 6);
          const sideTag = (battle.u8(T + 0x0d) & 0x20) ? "敌援" : "敌";
          const targetName = `${sideTag}·${dec(battle.shipName(battle.u8(T + 0x0d) & 0x0f))}`;
          tags.appendChild(makePill(`目标：${targetName}`, "err"));
        } else {
          tags.appendChild(makeBadge("委任", "dim"));
        }
      }
      topRow.append(titleGrp, tags);
      card.appendChild(topRow);
      card.appendChild(
        infoEl(
          "div",
          "uw2-slot-sub",
          `耐久 ${slot.durability}/${slot.maxDurability} · 水手 ${slot.crew}/${ship.maxCrew} · 弹药 ${battle.u16(B + 0x0e)} · 战力 ${battle.u8(B + 0x16)}`,
        ),
      );
      cards.push(card);
    }

    if (cards.length) fragment.append(...cards);
    else fragment.appendChild(infoEl("div", "uw2-empty", "当前无存活船只"));
    return fragment;
  };

  const fleets = data.fleets.slice().sort((a, b) => Number(isFleetAlly(b)) - Number(isFleetAlly(a)) || Number(b.own) - Number(a.own));
  const fleetStart = fleets.findIndex(fleet => fleet.addr === (entry.fleetAddr ?? (entry.other ? otherFleet : ownFleet)?.addr));
  const crewStart = entry.other ? peopleList.findIndex(p => p.id === otherFleet?.admiral) : 0;

  const detail = infoEl("div", "uw2-pane uw2-battle-info-detail");
  detail.dataset.uw2Scroll = "1";

  type ListEntry = {
    ptr?: number;
    isAlly: boolean;
    makeRow: (selected: boolean, onClick: () => void) => HTMLButtonElement;
    render: () => void;
  };

  const makeShipEntries = (ships: number[]): ListEntry[] => {
    const sorted = ships.slice().sort((a, b) => Number(isShipAlly(b)) - Number(isShipAlly(a)));
    return sorted.map(B => {
      const slot = shipSlot(B);
      const ship = m.ship(slot.ship);
      const typeName = dec(m.ship(ship.type + 0x28).nameBytes);
      const ownerFleet = fleetByShipPtr.get(B);
      const ally = isShipAlly(B, ownerFleet);
      const flagship = isFlagshipPtr(B, ownerFleet);
      const st = shipStatusMeta(slot, B);
      const factionLabel = ownerFleet ? fleetFactionShort(ownerFleet) : ally ? "我方" : "敌方";
      const showFactionBadge = ships === data.otherShips && sorted.some(ptr => isShipAlly(ptr));

      return {
        ptr: B,
        isAlly: ally,
        makeRow: (selected, onClick) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = `uw2-row-card${selected ? " selected" : ""}`;
          const textWrap = infoEl("div", "uw2-row-card-text");
          const mainRow = infoEl("div", "uw2-row-card-main");
          mainRow.appendChild(infoEl("span", "uw2-slot-title", shipName(slot)));
          if (showFactionBadge) mainRow.appendChild(makePill(factionLabel, ally ? "ok" : "err"));
          if (flagship) mainRow.appendChild(makePill("旗舰", "is-gold"));
          if (st.text !== "在战场") mainRow.appendChild(makeBadge(st.text, st.badge));
          const subLine = infoEl(
            "div",
            "uw2-slot-sub",
            `${typeName} · 耐久 ${slot.durability}/${slot.maxDurability} · 水手 ${slot.crew}`,
          );
          textWrap.append(mainRow, subLine);
          const metaRight = infoEl("div", "uw2-row-card-meta");
          metaRight.append(
            infoEl("div", "uw2-fleet-row-cap", `炮 ${slot.guns}`),
            infoEl("div", "uw2-slot-sub", `战力 ${battle.u8(B + 0x16)}`),
          );
          btn.append(textWrap, metaRight);
          btn.addEventListener("click", onClick);
          return btn;
        },
        render: () => detail.replaceChildren(renderShipCard(slot, B, ownerFleet)),
      };
    });
  };

  const makeCrewEntries = (): ListEntry[] =>
    peopleList.map(info => {
      const p = m.person(info.id);
      const subParts = [info.roleLabel, info.shipTitle || `航海Lv.${p.navLevel} · 战Lv.${p.battleLevel}`];
      return {
        isAlly: info.isAlly,
        makeRow: (selected, onClick) => {
          const { btn } = renderPersonListItem({
            name: personName(p),
            sub: subParts.join(" · "),
            portrait: portraitSrcFor(p, info.id),
            selected,
            onClick,
          });
          const textCol = btn.querySelector(".uw2-row-card-text");
          const nameEl = textCol?.querySelector(".uw2-item-name");
          if (textCol && nameEl) {
            const headRow = infoEl("div", "uw2-person-row-head");
            nameEl.replaceWith(headRow);
            headRow.append(nameEl, makePill(info.factionShort, info.isAlly ? "ok" : "err"));
          }
          return btn;
        },
        render: () => detail.replaceChildren(renderBattlePersonCard(info)),
      };
    });

  const makeFleetEntries = (): ListEntry[] =>
    fleets.map(fleetInfo => {
      const ally = isFleetAlly(fleetInfo);
      const p = m.person(fleetInfo.admiral);
      const fleet = fleetByAddr(m, fleetInfo.addr);
      const bySlot = new Map(fleetInfo.ships.map(B => [shipSlot(B).addr, B]));
      let totalShips = 0, aliveShips = 0, totalCrew = 0, totalGuns = 0;
      for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
        const s = fleetShipSlot(fleet, i);
        if ((s.flags & ShipSlotFlag.STATE_MASK) !== ShipSlotFlag.ACTIVE) continue;
        totalShips++;
        const B = bySlot.get(s.addr);
        if (s.durability > 0 && !(B && (battle.u8(B + 0x0c) & 0x40))) aliveShips++;
        totalCrew += s.crew;
        totalGuns += s.guns;
      }
      return {
        isAlly: ally,
        makeRow: (selected, onClick) => {
          const { btn } = renderPersonListItem({
            name: `${personName(p)} 舰队`,
            sub: `${aliveShips}/${totalShips}艘 · 水手 ${totalCrew} · 炮 ${totalGuns}`,
            portrait: portraitSrcFor(p, fleetInfo.admiral),
            selected,
            onClick,
          });
          const textCol = btn.querySelector(".uw2-row-card-text");
          const nameEl = textCol?.querySelector(".uw2-item-name");
          if (textCol && nameEl) {
            const headRow = infoEl("div", "uw2-person-row-head");
            nameEl.replaceWith(headRow);
            headRow.append(nameEl, makePill(fleetFactionShort(fleetInfo), ally ? "ok" : "err"));
          }
          return btn;
        },
        render: () => detail.replaceChildren(renderBattleFleetCard(fleetInfo)),
      };
    });

  const entries: Record<BattleInfoTab, ListEntry[]> = {
    ships: makeShipEntries(data.ownShips),
    crew: makeCrewEntries(),
    fleets: makeFleetEntries(),
    otherShips: makeShipEntries(data.otherShips),
    orders: [],
  };

  const selected: Record<BattleInfoTab, number> = {
    ships: 0,
    crew: Math.max(0, crewStart),
    fleets: Math.max(0, fleetStart),
    otherShips: 0,
    orders: 0,
  };
  const filters: Record<BattleInfoTab, FactionFilter> = {
    ships: "all",
    crew: "all",
    fleets: "all",
    otherShips: "all",
    orders: "all",
  };

  let allyAliveTotal = 0;
  let enemyAliveTotal = 0;
  for (const fleet of data.fleets) {
    const ally = isFleetAlly(fleet);
    for (const B of fleet.ships) {
      const slot = shipSlot(B);
      if (slot.durability > 0 && !(battle.u8(B + 0x0c) & 0x40)) {
        if (ally) allyAliveTotal++;
        else enemyAliveTotal++;
      }
    }
  }

  const otherHasAllies = entries.otherShips.some(e => e.isAlly);
  const tabs: [BattleInfoTab, string, number][] = [
    ["fleets", `参战舰队 (${entries.fleets.length})`, 0],
    ["ships", `我方舰船 (${entries.ships.length})`, 0],
    ["otherShips", `${otherHasAllies ? "他方舰船" : "敌方舰船"} (${entries.otherShips.length})`, 0x20],
    ["crew", `航海士 / 提督 (${entries.crew.length})`, 0],
    ["orders", "作战一览", 0x40],
  ];

  return new Promise(resolve => {
    const h = createDomModal({ title: "海战情报", size: "wide", onCancel: () => resolve() });
    h.modal.classList.add("uw2-info-hub", "uw2-battle-info");
    h.headerRight.prepend(
      makePill(`我方 ${allyAliveTotal} 艘`, "ok"),
      makePill(`敌方 ${enemyAliveTotal} 艘`, "err"),
    );

    const tabBar = infoEl("div", "uw2-modal-toolbar");
    h.modal.insertBefore(tabBar, h.body);
    const split = infoEl("div", "uw2-split narrow-left uw2-battle-info-split");
    const leftPane = infoEl("div", "uw2-pane");
    const leftTop = infoEl("div", "");
    leftTop.style.cssText = "display:flex;flex-direction:column;gap:6px;";
    const list = infoEl("div", "uw2-list-col");
    leftPane.append(leftTop, list);
    split.append(leftPane, detail);
    h.body.append(split);

    const tabButtons = new Map<BattleInfoTab, HTMLButtonElement>();
    const scrollMem = createScrollMemory(h.body);
    const visitedTabs = new Set<BattleInfoTab>();
    let activeTab: BattleInfoTab | undefined;

    const renderListForTab = (tab: BattleInfoTab, scrollSelectedIntoView: boolean) => {
      const allItems = entries[tab];
      const allyCount = allItems.filter(it => it.isAlly).length;
      const enemyCount = allItems.length - allyCount;
      const hasBothSides = allyCount > 0 && enemyCount > 0;
      if (!hasBothSides) filters[tab] = "all";
      const curFilter = filters[tab];

      leftTop.replaceChildren();
      if (hasBothSides) {
        const chipBar = infoEl("div", "uw2-cargo-chips-bar");
        const filterSpecs: Array<[FactionFilter, string]> = [
          ["all", `全部 ${allItems.length}`],
          ["ally", `我方 ${allyCount}`],
          ["enemy", `敌方 ${enemyCount}`],
        ];
        for (const [fKey, fLabel] of filterSpecs) {
          const chip = document.createElement("button");
          chip.type = "button";
          chip.className = `uw2-cargo-chip${curFilter === fKey ? " selected" : ""}`;
          chip.textContent = fLabel;
          chip.addEventListener("click", () => {
            if (filters[tab] === fKey) return;
            filters[tab] = fKey;
            renderListForTab(tab, true);
          });
          chipBar.appendChild(chip);
        }
        leftTop.appendChild(chipBar);
      }

      const indexed = allItems
        .map((item, index) => ({ item, index }))
        .filter(({ item }) => curFilter === "all" || (curFilter === "ally" ? item.isAlly : !item.isAlly));

      list.replaceChildren();
      if (!indexed.length) {
        detail.replaceChildren(infoEl("div", "uw2-empty", "无对应条目"));
        return;
      }

      if (!indexed.some(it => it.index === selected[tab])) {
        selected[tab] = indexed[0].index;
      }

      const rowByIndex = new Map<number, HTMLButtonElement>();
      const select = (index: number, resetDetailScroll = false) => {
        selected[tab] = index;
        rowByIndex.forEach((row, idx) => {
          row.classList.toggle("selected", idx === index);
          row.setAttribute("aria-pressed", String(idx === index));
        });
        allItems[index]?.render();
        if (resetDetailScroll) detail.scrollTop = 0;
      };

      const appendGroup = (headerTitle: string, groupItems: typeof indexed, pillVariant: "ok" | "err") => {
        if (!groupItems.length) return;
        if (hasBothSides && curFilter === "all") {
          list.appendChild(makeSectionHeader(headerTitle, groupItems.length, pillVariant));
        }
        for (const { item, index } of groupItems) {
          const row = item.makeRow(index === selected[tab], () => select(index, true));
          row.setAttribute("aria-pressed", String(index === selected[tab]));
          rowByIndex.set(index, row);
          list.appendChild(row);
        }
      };

      const allyGroup = indexed.filter(x => x.item.isAlly);
      const enemyGroup = indexed.filter(x => !x.item.isAlly);
      const allyGroupTitle = tab === "fleets" ? "我方舰队" : tab === "crew" ? "我方" : "我方盟友舰船";
      const enemyGroupTitle = tab === "fleets" ? "敌方舰队" : tab === "crew" ? "敌方" : "敌方舰船";
      appendGroup(allyGroupTitle, allyGroup, "ok");
      appendGroup(enemyGroupTitle, enemyGroup, "err");

      select(selected[tab], false);
      if (scrollSelectedIntoView) {
        rowByIndex.get(selected[tab])?.scrollIntoView({ block: "nearest" });
      }
    };

    const showTab = (tab: BattleInfoTab) => {
      if (tab === activeTab || tabButtons.get(tab)?.disabled) return;
      const isFirstVisit = !visitedTabs.has(tab);
      visitedTabs.add(tab);
      activeTab = tab;
      tabButtons.forEach((button, key) => {
        button.classList.toggle("active", tab === key);
        button.setAttribute("aria-pressed", String(tab === key));
      });
      const isOrders = tab === "orders";
      split.classList.toggle("uw2-battle-info-orders", isOrders);
      leftPane.style.display = isOrders ? "none" : "";
      scrollMem.run(`tab:${tab}`, () => {
        list.replaceChildren();
        if (isOrders) {
          detail.replaceChildren(renderOrdersPane());
          return;
        }
        renderListForTab(tab, isFirstVisit);
      });
    };

    jumpToShip = (ptr: number, ally: boolean) => {
      const ownIdx = entries.ships.findIndex(e => e.ptr === ptr);
      if (ownIdx >= 0) {
        selected.ships = ownIdx;
        showTab("ships");
        return;
      }
      const otherIdx = entries.otherShips.findIndex(e => e.ptr === ptr);
      if (otherIdx >= 0 && !tabButtons.get("otherShips")?.disabled) {
        filters.otherShips = ally ? "ally" : "enemy";
        selected.otherShips = otherIdx;
        showTab("otherShips");
      }
    };

    tabs.forEach(([tab, label, mask]) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "uw2-tab-btn";
      button.textContent = label;
      button.disabled = !!(data.disabled & mask);
      button.addEventListener("click", () => showTab(tab));
      tabButtons.set(tab, button);
      tabBar.appendChild(button);
    });
    if (entry.shipPtr) {
      const ownIdx = entries.ships.findIndex(e => e.ptr === entry.shipPtr);
      if (ownIdx >= 0) {
        selected.ships = ownIdx;
        showTab("ships");
      } else {
        const otherIdx = entries.otherShips.findIndex(e => e.ptr === entry.shipPtr);
        if (otherIdx >= 0 && !tabButtons.get("otherShips")?.disabled) {
          filters.otherShips = "all";
          selected.otherShips = otherIdx;
          showTab("otherShips");
        } else {
          showTab(tabButtons.get(entry.tab)?.disabled ? "fleets" : entry.tab);
        }
      }
    } else {
      showTab(tabButtons.get(entry.tab)?.disabled ? "fleets" : entry.tab);
    }
  });
}

/** 右侧海战 HUD 无遮挡「信号」面板（3 个可点击开关 + 确定） */
export function runDomBattleSignal(battle: NavalBattle, cur: number): Promise<void> {
  const root = ensureBattleRoot();
  if (!root || !actionCard || !msgCard) return Promise.resolve();

  return new Promise(resolve => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("contextmenu", onCtx, true);
      if (actionCard) { actionCard.style.display = "none"; actionCard.innerHTML = ""; }
      if (msgCard) msgCard.style.display = "flex";
      resolve();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "Enter") { e.preventDefault(); e.stopPropagation(); finish(); }
    };
    const onCtx = (e: MouseEvent) => {
      if (document.body?.dataset.uw2Modal === "open") return;
      e.preventDefault(); e.stopPropagation(); finish();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("contextmenu", onCtx, true);

    const render = () => {
      msgCard!.style.display = "none";
      actionCard!.style.display = "flex";
      actionCard!.innerHTML = "";

      const f = battle.u8(cur + 0x0c);
      const head = document.createElement("div");
      head.className = "uw2-battle-action-head";
      head.innerHTML = `<span class="uw2-pane-title">全舰信号</span>`;
      const doneBtn = document.createElement("button");
      doneBtn.className = "uw2-btn uw2-btn-primary uw2-btn-sm";
      doneBtn.textContent = "确定";
      doneBtn.addEventListener("click", finish);
      head.appendChild(doneBtn);

      const grid = document.createElement("div");
      grid.className = "uw2-battle-cmd-row";
      const defs: [string, string, number][] = [
        ["行动", (f & 8) ? "撤离" : "继续作战", 8],
        ["阵形", (f & 4) ? "集结" : "分散", 4],
        ["态势", (f & 1) ? "攻势" : "守势", 1],
      ];
      for (const [label, val, bit] of defs) {
        const btn = document.createElement("button");
        btn.className = "uw2-battle-cmd-btn";
        btn.style.cssText = "display:flex;justify-content:space-between;align-items:center;";
        btn.innerHTML = `<span style="color:var(--uw2-ink-muted);font-weight:600;">${label}</span><strong>${val}</strong>`;
        btn.addEventListener("click", () => {
          battle.set8(cur + 0x0c, battle.u8(cur + 0x0c) ^ bit);
          render();
        });
        grid.appendChild(btn);
      }
      actionCard!.append(head, grid);
    };
    render();
  });
}

/** 右侧海战 HUD 无遮挡「作战」单船指令面板（策略 / 战术分段直点，支持直接点选或切船） */
export async function runDomBattleShipOrders(battle: NavalBattle, B: number): Promise<void> {
  const root = ensureBattleRoot();
  if (!root || !actionCard || !msgCard) return;
  const m = battle.m, codec = battle.c.codec, scr = battle.c?.scr;
  const canvas = scr?.canvas as HTMLCanvasElement | undefined;
  const dec = (bts: Uint8Array) => toSimp(decodeCleanCstr(codec, bts));
  let curB = B;

  const getAliveSubordinates = (): number[] => {
    const flag = battle.u16(battle.u16(0x9bc0));
    const list: number[] = [];
    for (let s = battle.u16(flag + 8); s; s = battle.u16(s + 8)) {
      if (battle.alive(s)) list.push(s);
    }
    return list;
  };

  try {
    for (;;) {
      battle._hdSelectedShip = curB;
      if (scr) scr.dirty = true;

      const shipSlot = shipSlotByAddr(m, battle.u16(curB + 2));
      const ship = m.ship(shipSlot.ship);
      const shipType = m.shipType(ship.type);
      const shipLabel = `${(battle.u8(curB + 0x0d) & 0x0f) + 1}号 ${dec(ship.nameBytes)}`;
      const subs = getAliveSubordinates();

      const action = await new Promise<{ type: "pickTarget" | "done" | "switchShip" | "inspect"; shipPtr?: number }>(resolve => {
        let settled = false;
        let unbindCanvasPick = () => {};
        const done = (v: { type: "pickTarget" | "done" | "switchShip" | "inspect"; shipPtr?: number }) => {
          if (settled) return;
          settled = true;
          window.removeEventListener("keydown", onKey, true);
          window.removeEventListener("contextmenu", onCtx, true);
          unbindCanvasPick();
          if (actionCard) { actionCard.style.display = "none"; actionCard.innerHTML = ""; }
          if (msgCard) msgCard.style.display = "flex";
          resolve(v);
        };
        const onKey = (e: KeyboardEvent) => {
          if (document.body?.dataset.uw2Modal === "open") return;
          if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done({ type: "done" }); }
        };
        const onCtx = (e: MouseEvent) => {
          if (document.body?.dataset.uw2Modal === "open") return;
          e.preventDefault(); e.stopPropagation(); done({ type: "done" });
        };

        window.addEventListener("keydown", onKey, true);
        window.addEventListener("contextmenu", onCtx, true);
        unbindCanvasPick = bindBattleCanvasPick(battle, canvas, {
          getHoverPtr: hit => (hit && hit.ptr !== curB ? hit.ptr : 0),
          onPick: hit => {
            if (hit.kind === "subordinate" && hit.ptr !== curB) {
              done({ type: "switchShip", shipPtr: hit.ptr });
            } else if (hit.kind !== "subordinate") {
              done({ type: "inspect", shipPtr: hit.ptr });
            }
          },
        });

        const renderCard = () => {
          msgCard!.style.display = "none";
          actionCard!.style.display = "flex";
          actionCard!.innerHTML = "";

          const f = battle.u8(curB + 0x0c);
          const head = document.createElement("div");
          head.className = "uw2-battle-action-head";
          const titleEl = document.createElement("span");
          titleEl.className = "uw2-pane-title";
          titleEl.textContent = `作战 · ${shipLabel}`;
          head.appendChild(titleEl);

          const navBtns = document.createElement("div");
          navBtns.className = "uw2-battle-nav-btns";
          if (subs.length > 1) {
            const idx = subs.indexOf(curB);
            const prevBtn = document.createElement("button");
            prevBtn.type = "button";
            prevBtn.className = "uw2-btn uw2-btn-sm";
            prevBtn.textContent = "◀";
            prevBtn.title = "上一艘友船";
            prevBtn.addEventListener("click", () => done({ type: "switchShip", shipPtr: subs[(idx - 1 + subs.length) % subs.length] }));

            const nextBtn = document.createElement("button");
            nextBtn.type = "button";
            nextBtn.className = "uw2-btn uw2-btn-sm";
            nextBtn.textContent = "▶";
            nextBtn.title = "下一艘友船";
            nextBtn.addEventListener("click", () => done({ type: "switchShip", shipPtr: subs[(idx + 1) % subs.length] }));
            navBtns.append(prevBtn, nextBtn);
          }
          const detailBtn = document.createElement("button");
          detailBtn.type = "button";
          detailBtn.className = "uw2-btn uw2-btn-sm";
          detailBtn.textContent = "详情";
          detailBtn.addEventListener("click", () => done({ type: "inspect", shipPtr: curB }));
          const doneBtn = document.createElement("button");
          doneBtn.type = "button";
          doneBtn.className = "uw2-btn uw2-btn-primary uw2-btn-sm";
          doneBtn.textContent = "完成";
          doneBtn.addEventListener("click", () => done({ type: "done" }));
          navBtns.append(detailBtn, doneBtn);
          head.appendChild(navBtns);

          const statusStrip = infoEl("div", "uw2-battle-order-stats");
          const durPct = shipSlot.maxDurability > 0 ? (shipSlot.durability * 100) / shipSlot.maxDurability : 0;
          const crewDanger = shipSlot.crew < shipType.minCrew || (ship.maxCrew > 0 && shipSlot.crew * 100 < ship.maxCrew * 35);
          const ammo = battle.u16(curB + 0x0e);
          const morale = battle.u8(curB + 0x17);
          appendHoverStat(statusStrip, "耐久", `${shipSlot.durability}/${shipSlot.maxDurability}`, durPct < 35);
          appendHoverStat(statusStrip, "水手", `${shipSlot.crew}/${ship.maxCrew}`, crewDanger);
          appendHoverStat(statusStrip, "火炮", `${shipSlot.guns}门`);
          appendHoverStat(statusStrip, "弹药", `${ammo}`);
          appendHoverStat(statusStrip, "士气", `${morale}`, morale < 35);

          const rowsWrap = document.createElement("div");
          rowsWrap.className = "uw2-battle-order-rows";

          const makeSegRow = (label: string, leftLabel: string, rightLabel: string, leftActive: boolean, onPick: (isLeft: boolean) => void) => {
            const row = document.createElement("div");
            row.className = "uw2-battle-order-row";
            const lb = document.createElement("span");
            lb.className = "uw2-battle-order-label";
            lb.textContent = label;
            const grp = document.createElement("div");
            grp.className = "uw2-battle-seg-group";
            const b1 = document.createElement("button");
            b1.type = "button";
            b1.className = `uw2-battle-seg-btn${leftActive ? " active" : ""}`;
            b1.textContent = leftLabel;
            b1.addEventListener("click", () => onPick(true));
            const b2 = document.createElement("button");
            b2.type = "button";
            b2.className = `uw2-battle-seg-btn${!leftActive ? " active" : ""}`;
            b2.textContent = rightLabel;
            b2.addEventListener("click", () => onPick(false));
            grp.append(b1, b2);
            row.append(lb, grp);
            return row;
          };

          rowsWrap.appendChild(
            makeSegRow("策略", "攻击", "退避", Boolean(f & 2), isAttack => {
              const curF = battle.u8(curB + 0x0c);
              battle.set8(curB + 0x0c, isAttack ? (curF | 3) : (curF & ~3));
              if (scr) scr.dirty = true;
              renderCard();
            }),
          );
          rowsWrap.appendChild(
            makeSegRow("战术", "炮击", "肉搏", Boolean(f & 0x10), isGun => {
              const curF = battle.u8(curB + 0x0c);
              battle.set8(curB + 0x0c, isGun ? (curF | 0x10) : (curF & ~0x10));
              if (scr) scr.dirty = true;
              renderCard();
            }),
          );

          const tgtRow = document.createElement("div");
          tgtRow.className = "uw2-battle-order-row";
          const tgtLb = document.createElement("span");
          tgtLb.className = "uw2-battle-order-label";
          tgtLb.textContent = "目标";
          const tgtCtrls = document.createElement("div");
          tgtCtrls.className = "uw2-battle-seg-group";
          let targetText = "委任";
          const hasTarget = Boolean(f & 0x80);
          if (hasTarget) {
            const T = battle.u16(curB + 6);
            const sideTag = (battle.u8(T + 0x0d) & 0x20) ? "敌援" : "敌";
            targetText = `${sideTag}·${dec(battle.shipName(battle.u8(T + 0x0d) & 0x0f))}`;
          }
          const tgtPill = document.createElement("span");
          tgtPill.className = `uw2-pill${hasTarget ? " err" : ""}`;
          tgtPill.textContent = targetText;
          const pickBtn = document.createElement("button");
          pickBtn.type = "button";
          pickBtn.className = "uw2-battle-seg-btn";
          pickBtn.textContent = hasTarget ? "更换" : "指定";
          pickBtn.addEventListener("click", () => done({ type: "pickTarget" }));
          tgtCtrls.append(tgtPill, pickBtn);
          if (hasTarget) {
            const clearBtn = document.createElement("button");
            clearBtn.type = "button";
            clearBtn.className = "uw2-battle-seg-btn";
            clearBtn.textContent = "清除";
            clearBtn.addEventListener("click", () => {
              battle.and8(curB + 0x0c, 0x7f);
              battle.set16(curB + 6, 0);
              if (scr) scr.dirty = true;
              renderCard();
            });
            tgtCtrls.appendChild(clearBtn);
          }
          tgtRow.append(tgtLb, tgtCtrls);
          rowsWrap.appendChild(tgtRow);

          actionCard!.append(head, statusStrip, rowsWrap);
        };
        renderCard();
      });

      if (action.type === "done") break;
      if (action.type === "switchShip" && action.shipPtr) {
        curB = action.shipPtr;
        continue;
      }
      if (action.type === "inspect") {
        const inspectPtr = action.shipPtr || curB;
        const tab: BattleInfoTab = battle.isOwnBattleShip?.(inspectPtr) ? "ships" : "otherShips";
        const target = battle.buildBattleInfoTarget(tab, { shipPtr: inspectPtr });
        if (target?.battle) {
          await runDomBattleInfoModal(target.battle, target.tabSpec, target.data);
        }
        continue;
      }
      if (action.type === "pickTarget") {
        battle.or8(curB + 0x0c, 0x80);
        battle.set16(curB + 6, await battle.pickTargetFor());
        if (!battle.u16(curB + 6)) battle.and8(curB + 0x0c, 0x7f);
      }
    }
  } finally {
    battle._hdSelectedShip = 0;
    battle._hdHoverShip = 0;
    if (canvas) canvas.style.cursor = "";
    if (scr) scr.dirty = true;
  }
}

/** 战后缴获舰船统一收编工作台：分栏预览参数、改名并勾选批量收编。 */
export function runDomBattleCaptureModal(
  battle: NavalBattle,
  opts: { count: number; left: number; slots: number[]; captains?: number[] },
): Promise<BattleCapturePick[]> {
  hideBattleHoverCard();
  const m: WorldModel = battle.m;
  const { art, codec } = battle.c;
  const cannons = (battle.sea?.commandsObj?.()?.T?.cannons ?? []) as Uint8Array[];
  const dec = (bts: Uint8Array) => toSimp(decodeCleanCstr(codec, bts));
  const personName = (id: number) => {
    const p = m.person(id);
    return [dec(p.givenNameBytes), dec(p.familyNameBytes)].filter(Boolean).join("·") || `#${id}`;
  };

  const count = Math.min(opts.count, opts.slots.length);
  const maxPick = Math.max(0, Math.min(opts.left, count));
  const entries = Array.from({ length: count }, (_, origIdx) => {
    const slotAddr = opts.slots[origIdx];
    const slot = shipSlotByAddr(m, slotAddr);
    const ship = m.ship(slot.ship);
    const shipType = m.shipType(ship.type);
    const defaultName = dec(ship.nameBytes);
    const typeName = dec(m.ship(ship.type + 0x28).nameBytes);
    const cannonIdx = slot.flags & ShipSlotFlag.CANNON_MASK;
    const cannonName = cannons[cannonIdx] ? dec(cannons[cannonIdx]) : "无";
    const durRatio = slot.maxDurability > 0 ? slot.durability / slot.maxDurability : 0;
    const score = durRatio * 200 + slot.durability * 2 + slot.guns * 3 + slot.propulsion + slot.turn;
    const capturedCrew = Math.min(Math.trunc(slot.crew / 10), ship.maxCrew);
    return {
      origIdx,
      slotAddr,
      slot,
      ship,
      shipType,
      defaultName,
      typeName,
      cannonIdx,
      cannonName,
      capturedCrew,
      durPct: Math.round(durRatio * 100),
      score,
    };
  }).sort((a, b) => b.score - a.score || a.origIdx - b.origIdx);

  if (!entries.length || maxPick <= 0) return Promise.resolve([]);

  const customNames = new Map<number, string>();
  const pickedOrder: number[] = [];
  let focusedOrigIdx = entries[0].origIdx;

  return new Promise(resolve => {
    let settled = false;
    const finish = (res: BattleCapturePick[]) => {
      if (settled) return;
      settled = true;
      h.close();
      resolve(res);
    };

    const h = createDomModal({
      title: "缴获舰船收编",
      size: "wide",
      cancelable: true,
      closeLabel: "放弃收编",
      onCancel: () => finish([]),
    });
    h.modal.classList.add("uw2-info-hub", "uw2-battle-info");
    const scrollMem = createScrollMemory(h.body);

    const confirmBtn = document.createElement("button");
    confirmBtn.type = "button";
    confirmBtn.className = "uw2-btn uw2-btn-primary";
    confirmBtn.addEventListener("click", () => {
      const picks: BattleCapturePick[] = pickedOrder.map(origIdx => {
        const ent = entries.find(e => e.origIdx === origIdx)!;
        const custom = (customNames.get(origIdx) ?? "").trim();
        const encoded = custom && custom !== ent.defaultName ? encodeUtf8FieldBytes(custom, 14) : undefined;
        return { index: origIdx, nameBytes: encoded?.length ? encoded : undefined };
      });
      finish(picks);
    });
    h.headerRight.appendChild(confirmBtn);

    const toolbar = infoEl("div", "uw2-modal-toolbar uw2-battle-info-toolbar");
    const summaryText = infoEl("span", "uw2-muted");
    const quickBtns = infoEl("div", "uw2-battle-nav-btns");
    const autoPickBtn = document.createElement("button");
    autoPickBtn.type = "button";
    autoPickBtn.className = "uw2-btn uw2-btn-sm";
    autoPickBtn.textContent = "择优全选";
    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "uw2-btn uw2-btn-sm";
    clearBtn.textContent = "清空";
    quickBtns.append(autoPickBtn, clearBtn);
    toolbar.append(summaryText, quickBtns);
    h.modal.insertBefore(toolbar, h.body);

    const split = infoEl("div", "uw2-split narrow-left uw2-battle-info-split");
    const leftPane = infoEl("div", "uw2-pane");
    const listCol = infoEl("div", "uw2-list-col");
    leftPane.append(makeSectionHeader("缴获战舰", entries.length), listCol);

    const detailPane = infoEl("div", "uw2-pane uw2-battle-info-detail");
    detailPane.dataset.uw2Scroll = "1";
    split.append(leftPane, detailPane);
    h.body.appendChild(split);

    const captainNames = (opts.captains ?? []).map(personName);
    const rowTitleEls = new Map<number, HTMLElement>();

    const displayShipName = (origIdx: number, fallback: string) => {
      const custom = (customNames.get(origIdx) ?? "").trim();
      return custom || fallback;
    };

    const togglePick = (origIdx: number) => {
      const pos = pickedOrder.indexOf(origIdx);
      if (pos >= 0) pickedOrder.splice(pos, 1);
      else if (pickedOrder.length < maxPick) pickedOrder.push(origIdx);
      focusedOrigIdx = origIdx;
      renderAll();
    };

    autoPickBtn.addEventListener("click", () => {
      pickedOrder.length = 0;
      for (const ent of entries.slice(0, maxPick)) pickedOrder.push(ent.origIdx);
      renderAll();
    });
    clearBtn.addEventListener("click", () => {
      pickedOrder.length = 0;
      renderAll();
    });

    const renderList = () => {
      listCol.replaceChildren();
      rowTitleEls.clear();
      const full = pickedOrder.length >= maxPick;
      for (const ent of entries) {
        const order = pickedOrder.indexOf(ent.origIdx);
        const picked = order >= 0;
        const card = infoEl(
          "div",
          `uw2-row-card${picked ? " selected" : ""}${ent.origIdx === focusedOrigIdx ? " focused" : ""}`,
        );
        card.tabIndex = 0;
        card.addEventListener("click", () => {
          if (focusedOrigIdx === ent.origIdx) return;
          focusedOrigIdx = ent.origIdx;
          renderAll();
        });

        const textWrap = infoEl("div", "uw2-row-card-text");
        const main = infoEl("div", "uw2-row-card-main");
        const titleEl = infoEl("span", "uw2-slot-title", displayShipName(ent.origIdx, ent.defaultName));
        rowTitleEls.set(ent.origIdx, titleEl);
        main.appendChild(titleEl);
        if (picked) main.appendChild(makePill(`#${order + 1}`, "is-gold"));

        const sub = infoEl(
          "div",
          "uw2-slot-sub",
          `耐久 ${ent.slot.durability}/${ent.slot.maxDurability} · 炮 ${ent.slot.guns} · 水手 ${ent.capturedCrew}`,
        );
        textWrap.append(main, sub);

        const metaRight = infoEl("div", "uw2-row-card-meta");
        const pickBtn = document.createElement("button");
        pickBtn.type = "button";
        pickBtn.className = `uw2-battle-sig-btn${picked ? " is-on" : " is-ok"}`;
        pickBtn.textContent = picked ? "已选" : "收编";
        pickBtn.disabled = !picked && full;
        pickBtn.addEventListener("click", e => {
          e.stopPropagation();
          togglePick(ent.origIdx);
        });
        metaRight.appendChild(pickBtn);

        card.append(textWrap, metaRight);
        listCol.appendChild(card);
      }
    };

    const renderDetail = () => {
      const ent = entries.find(e => e.origIdx === focusedOrigIdx) ?? entries[0];
      const order = pickedOrder.indexOf(ent.origIdx);
      const picked = order >= 0;
      const full = pickedOrder.length >= maxPick;
      const captainIdx = picked ? order : Math.min(pickedOrder.length, Math.max(0, maxPick - 1));
      const captainLabel = captainNames[captainIdx] ?? "待分派航海士";

      detailPane.replaceChildren();

      const heroBox = infoEl("div", "uw2-action-box uw2-ship-hero-row");
      const shipUrl = art?.shipUrl?.(ent.ship.type);
      if (shipUrl) {
        const img = document.createElement("img");
        img.src = shipUrl;
        img.alt = ent.typeName;
        img.className = "uw2-ship-art-lg";
        heroBox.appendChild(img);
      }
      const headInfo = infoEl("div", "uw2-detail-head");
      const titleRow = infoEl("div", "uw2-row-card-main");
      titleRow.append(
        infoEl("div", "uw2-detail-title", ent.typeName),
        makeBadge(ent.durPct >= 85 ? "完好" : ent.durPct >= 45 ? "轻伤" : "重伤", ent.durPct >= 85 ? "ok" : ent.durPct >= 45 ? "warn" : "dim"),
      );
      const capSub = infoEl(
        "div",
        "uw2-muted",
        picked ? `船长：${captainLabel}` : full ? `名额已满 (${maxPick})` : `备选船长：${captainLabel}`,
      );
      const toggleBtn = document.createElement("button");
      toggleBtn.type = "button";
      toggleBtn.className = picked ? "uw2-btn" : "uw2-btn uw2-btn-primary";
      toggleBtn.textContent = picked ? "取消收编" : full ? "名额已满" : "收编此船";
      toggleBtn.disabled = !picked && full;
      toggleBtn.addEventListener("click", () => togglePick(ent.origIdx));
      headInfo.append(titleRow, capSub, toggleBtn);
      heroBox.appendChild(headInfo);
      detailPane.appendChild(heroBox);

      const nameBox = infoEl("div", "uw2-action-box");
      const nameHead = infoEl("div", "uw2-battle-action-head");
      nameHead.appendChild(infoEl("span", "uw2-pane-title", "舰船命名"));
      const resetNameBtn = document.createElement("button");
      resetNameBtn.type = "button";
      resetNameBtn.className = "uw2-btn uw2-btn-sm";
      resetNameBtn.textContent = "恢复原名";
      nameHead.appendChild(resetNameBtn);

      const nameInput = document.createElement("input");
      nameInput.type = "text";
      nameInput.className = "uw2-input uw2-input-block";
      nameInput.maxLength = 12;
      nameInput.placeholder = ent.defaultName;
      nameInput.value = customNames.get(ent.origIdx) ?? ent.defaultName;

      const syncRowTitle = (raw: string) => {
        const trimmed = raw.trim();
        if (!trimmed || trimmed === ent.defaultName) customNames.delete(ent.origIdx);
        else customNames.set(ent.origIdx, trimmed);
        const titleNode = rowTitleEls.get(ent.origIdx);
        if (titleNode) titleNode.textContent = trimmed || ent.defaultName;
      };
      nameInput.addEventListener("input", () => syncRowTitle(nameInput.value));
      nameInput.addEventListener("blur", () => {
        if (!nameInput.value.trim()) {
          nameInput.value = ent.defaultName;
          syncRowTitle(ent.defaultName);
        }
      });
      resetNameBtn.addEventListener("click", () => {
        nameInput.value = ent.defaultName;
        syncRowTitle(ent.defaultName);
      });
      nameBox.append(nameHead, nameInput);
      detailPane.appendChild(nameBox);

      const barBox = infoEl("div", "uw2-action-box");
      barBox.append(
        makeBarRow("耐久度", ent.slot.durability, ent.slot.maxDurability, "auto"),
        makeBarRow(
          "编入水手",
          ent.capturedCrew,
          ent.ship.maxCrew || 1,
          ent.capturedCrew < ent.shipType.minCrew ? "red" : "green",
          `${ent.capturedCrew} / ${ent.ship.maxCrew}（必要 ${ent.shipType.minCrew}）`,
        ),
      );
      detailPane.appendChild(barBox);

      const statsBox = infoEl("div", "uw2-action-box");
      const statsGrid = infoEl("div", "uw2-battle-info-stats");
      statsGrid.append(
        makeKvRow("配备火炮", ent.cannonIdx ? `${ent.cannonName} · ${ent.slot.guns}/${ent.ship.maxGuns} 门` : "无火炮"),
        makeKvRow("最大载货", `${ent.ship.maxCargo}`),
        makeKvRow("转向", `${ent.slot.turn} / ${ent.shipType.turn}`),
        makeKvRow("推进", `${ent.slot.propulsion} / ${ent.shipType.propulsion}`),
      );
      statsBox.appendChild(statsGrid);
      detailPane.appendChild(statsBox);
    };

    const renderAll = () => {
      summaryText.textContent = `缴获 ${entries.length} · 已选 ${pickedOrder.length}/${maxPick}`;
      confirmBtn.textContent = `确认收编 (${pickedOrder.length})`;
      confirmBtn.disabled = pickedOrder.length === 0;
      autoPickBtn.disabled = pickedOrder.length >= maxPick;
      clearBtn.disabled = pickedOrder.length === 0;
      scrollMem.run("capture", () => {
        renderList();
        renderDetail();
      });
    };

    renderAll();
  });
}

export function syncDomBattleHud(battle: NavalBattle) {
  hideDomWorldHud();
  const root = ensureBattleRoot();
  if (!root || !statusCard || !msgCard) return;
  activeBattle = battle;
  if (miniResetBtn) miniResetBtn.style.display = battle?._hdCamOverride ? "" : "none";
  statusCard.classList.toggle("is-panned", Boolean(battle?._hdCamOverride));
  root.style.display = "";
  document.body.dataset.uw2Battle = "1";

  const m = battle.m;
  const codec = battle.c.codec;
  const dec = (bts: Uint8Array) => toSimp(decodeCleanCstr(codec, bts));

  let B = 0, flagSlot: ReturnType<typeof shipSlotByAddr> | null = null;
  let flagShip: ReturnType<typeof m.ship> | null = null;
  let flagType: ReturnType<typeof m.shipType> | null = null;
  let allyShips = 0, enemyShips = 0;
  const heroSideParity = battle.u16(0x9d3e) ? 0 : 1;
  for (let k = 0; k < 4; k++) {
    const E = 0x97e0 + 8 * k;
    if (battle.u16(E + 4) === battle.heroFleet) {
      B = battle.u16(E);
      if (B) {
        const di = battle.u16(B + 2);
        flagSlot = shipSlotByAddr(m, di);
        flagShip = m.ship(flagSlot.ship);
        flagType = m.shipType(flagShip.type);
      }
    }
    for (let s = battle.u16(E); s; s = battle.u16(s + 8)) {
      const slot = battle.u16(s + 2);
      if (slot && shipSlotByAddr(m, slot).durability && !(battle.u8(s + 0x0c) & 0x40)) {
        if ((k & 1) === heroSideParity) allyShips++;
        else enemyShips++;
      }
    }
  }

  const shipName = flagShip ? dec(flagShip.nameBytes) : "旗舰";
  const t = (battle.c.rt?.time ?? 0) & 0xff;
  const hh = String(Math.floor(t / 3)).padStart(2, "0");
  const mm = String((t % 3) * 20).padStart(2, "0");
  const windDir = battle.u8(0x9bf8) % 6;
  const windStr = battle.u8(0x9bf9);
  const dur = flagSlot ? flagSlot.durability : 0;
  const maxDur = flagSlot ? flagSlot.maxDurability : 100;
  const crew = flagSlot ? flagSlot.crew : 0;
  const maxCrew = flagShip ? flagShip.maxCrew : 100;
  const turn = flagSlot ? flagSlot.turn : 0;
  const maxTurn = flagType ? flagType.turn : 0;
  const prop = flagSlot ? flagSlot.propulsion : 0;
  const maxProp = flagType ? flagType.propulsion : 0;
  const ammo = B ? battle.u16(B + 0x0e) : 0;

  const skey = `${shipName}|${hh}:${mm}|${windDir}|${windStr}|${dur}/${maxDur}|${crew}/${maxCrew}|${turn}/${maxTurn}|${prop}/${maxProp}|${ammo}|${allyShips}|${enemyShips}`;
  if (skey !== lastStatusKey) {
    lastStatusKey = skey;
    const durPct = maxDur > 0 ? Math.min(100, Math.round((dur * 100) / maxDur)) : 0;
    const crewPct = maxCrew > 0 ? Math.min(100, Math.round((crew * 100) / maxCrew)) : 0;
    statusCard.innerHTML =
      `<div class="uw2-battle-head">` +
        `<div><div class="uw2-battle-ship">${shipName}</div><div class="uw2-battle-sub">我方 ${allyShips} 艘 · 敌方 ${enemyShips} 艘</div></div>` +
        `<div class="uw2-battle-meta">` +
          `<div class="uw2-battle-clock">${hh}:${mm}</div>` +
          `<div class="uw2-battle-wind">${arrowSvg(WIND_ANGLES[windDir])}<span>${WIND_NAMES[windDir]} ${windStr}</span></div>` +
        `</div>` +
      `</div>` +
      `<div class="uw2-battle-bars">` +
        `<div class="uw2-battle-stat"><span>耐久</span><div class="uw2-bar-track"><div class="uw2-bar-fill ${durPct < 35 ? "red" : "green"}" style="width:${durPct}%"></div></div><strong>${dur}/${maxDur}</strong></div>` +
        `<div class="uw2-battle-stat"><span>水手</span><div class="uw2-bar-track"><div class="uw2-bar-fill ${crewPct < 35 ? "red" : "green"}" style="width:${crewPct}%"></div></div><strong>${crew}/${maxCrew}</strong></div>` +
      `</div>` +
      `<div class="uw2-battle-grid">` +
        `<div><span>转向</span><strong>${turn}/${maxTurn}</strong></div>` +
        `<div><span>推进</span><strong>${prop}/${maxProp}</strong></div>` +
        `<div><span>炮弹</span><strong>${ammo}</strong></div>` +
      `</div>`;
  }

  if (miniCtx) {
    miniCtx.fillStyle = "#163b64";
    miniCtx.fillRect(0, 0, 208, 192);
    miniCtx.fillStyle = "#5b7a48";
    for (let y = 0; y < 0x30; y++) {
      for (let x = 0; x < 0x34; x++) {
        if (battle.u8(battle.mapAt(x, y)) & 0x80) {
          miniCtx.fillRect(x * 4, y * 4, 4, 4);
        }
      }
    }
    const ox = battle.u8(0x9bef), oy = battle.u8(0x9bf0);
    const vp = battle?.c?.sys?._battleViewport as BattleViewport | undefined;
    const rx = Math.max(0.75, (vp?.camX ?? ox) * 4 + 0.75);
    const ry = Math.max(0.75, (vp?.camY ?? oy) * 4 + 0.75);
    const rw = Math.max(8, Math.min(207.25 - rx, (vp?.visCols ?? 13) * 4 - 1.5));
    const rh = Math.max(8, Math.min(191.25 - ry, (vp?.visRows ?? 12) * 4 - 1.5));
    miniCtx.strokeStyle = "rgba(255, 244, 204, 0.85)";
    miniCtx.lineWidth = 1.5;
    miniCtx.strokeRect(rx, ry, rw, rh);
    for (let k = 0; k < 4; k++) {
      for (let s = battle.u16(0x97e0 + 8 * k); s; s = battle.u16(s + 8)) {
        const slot = battle.u16(s + 2);
        if (!slot || !shipSlotByAddr(m, slot).durability || (battle.u8(s + 0x0c) & 0x40)) continue;
        const [sx, sy] = battle.pos(s);
        const fl = battle.u8(s + 0x0d);
        const isFlag = battle.u16(0x97e0 + ((fl & 0x30) >> 1)) === s;
        miniCtx.fillStyle = (fl & 0x80) ? (isFlag ? "#ffe066" : "#6ee7b7") : (isFlag ? "#ff5a5f" : "#fca5a5");
        miniCtx.fillRect(sx * 4, sy * 4, 4, 4);
      }
    }
  }

  syncBattleMessage(battle._wideMsg || "");
}

/** 计算铺满左侧可用区域的自适应海战视口（保持六角格等比不拉伸，并在设置界面缩放或矮屏/移动端下同步放大） */
export function computeBattleViewport(
  vw: number,
  vh: number,
  safe: { top?: number; right?: number; bottom?: number; left?: number },
  hudLeftInView: number | null,
  ox: number,
  oy: number,
  camCenter?: { cx: number; cy: number } | null,
  opts?: {
    cssH?: number | null;
    isCoarse?: boolean;
    focusPos?: [number, number] | null;
    uiScale?: number;
  },
): BattleViewport {
  const leftPad = Math.max(12, 8 + (safe.left || 0));
  const topPad = Math.max(10, 10 + (safe.top || 0));
  const bottomPad = Math.max(10, 10 + (safe.bottom || 0));
  const fallbackHudLeft = vw - (Math.min(vw * 0.41, 512) + (safe.right || 0));
  const rightEdge = hudLeftInView !== null ? hudLeftInView - 12 : fallbackHudLeft - 8;
  const w = Math.max(240, Math.round(rightEdge - leftPad));
  const h = Math.max(240, Math.round(vh - topPad - bottomPad));
  const baseScale = Math.min(w / BATTLE_VIEWPORT.srcW, h / BATTLE_VIEWPORT.srcH);
  let scale = baseScale;
  const uiScale = Math.max(1, opts?.uiScale || 1);
  if (uiScale > 1.01) {
    const maxScaleByUi = Math.min(h / (32 * 6.0), w / (32 * 6.5));
    scale = Math.max(scale, Math.min(baseScale * uiScale, Math.max(baseScale, maxScaleByUi)));
  }
  const cssH = opts?.cssH;
  if (cssH && cssH > 0) {
    const cssPerView = cssH / vh;
    const curHexCss = 32 * scale * cssPerView;
    const targetHexCss = opts?.isCoarse ? 48 : 46;
    if (curHexCss > 0 && curHexCss < targetHexCss) {
      const maxScaleByMinRows = h / (32 * 8.2);
      const maxScaleByMinCols = w / (32 * 8.5);
      const maxScale = Math.max(scale, Math.min(baseScale * 1.5, maxScaleByMinRows, maxScaleByMinCols));
      scale = Math.min(maxScale, scale * (targetHexCss / curHexCss));
    }
  }
  const coreW = BATTLE_VIEWPORT.srcW * scale;
  const coreH = BATTLE_VIEWPORT.srcH * scale;
  const visCols = w / (32 * scale);
  const visRows = h / (32 * scale);
  const targetCx = camCenter
    ? camCenter.cx
    : scale > baseScale * 1.01 && opts?.focusPos
      ? opts.focusPos[0] + 0.5
      : ox + 6.5;
  const targetCy = camCenter
    ? camCenter.cy
    : scale > baseScale * 1.01 && opts?.focusPos
      ? opts.focusPos[1] + 0.5
      : oy + 6.25;
  const camX = Math.max(0, Math.min(Math.max(0, 0x34 - visCols), targetCx - visCols / 2));
  const camY = Math.max(0, Math.min(Math.max(0, 0x30 - visRows), targetCy - visRows / 2));
  const coreX = leftPad + (ox - camX) * 32 * scale;
  const coreY = topPad + (oy - camY) * 32 * scale;
  return {
    x: leftPad,
    y: topPad,
    w,
    h,
    srcW: BATTLE_VIEWPORT.srcW,
    srcH: BATTLE_VIEWPORT.srcH,
    coreX,
    coreY,
    coreW,
    coreH,
    scale,
    camX,
    camY,
    visCols,
    visRows,
  };
}

/** 解析手机/缩放视口的镜头锚点：仅锚定玩家选定船或玩家旗舰，AI 回合切换 0x9bc2 时保持静止不跳闪。 */
export function resolveBattleFocusPos(battle: NavalBattle): [number, number] | null {
  if (!battle) return null;
  const selShip = battle._hdSelectedShip;
  if (selShip && battle.u16?.(selShip + 2)) {
    return (battle.pos?.(selShip) as [number, number]) ?? null;
  }
  for (let k = 0; k < 4; k++) {
    const E = 0x97e0 + 8 * k;
    if (battle.u16?.(E + 4) === battle.heroFleet) {
      const flag = battle.u16(E);
      if (flag && battle.u16(flag + 2)) {
        return (battle.pos?.(flag) as [number, number]) ?? null;
      }
      break;
    }
  }
  return null;
}

/** 自适应现代海战场渲染器：铺满左侧全部可用区域渲染六角格战场，右侧交由羊皮纸 DOM HUD */
export function renderWideBattle(ctx: CanvasRenderingContext2D, scr: Screen, battle: NavalBattle) {
  const vw = scr?.viewW || 1280;
  const vh = scr?.viewH || 720;
  const safe = typeof scr?.getSafeViewInsets === "function"
    ? scr.getSafeViewInsets()
    : { top: 0, right: 0, bottom: 0, left: 0 };

  let hudLeftInView: number | null = null;
  let cssH: number | null = null;
  if (scr?.canvas?.getBoundingClientRect) {
    const cr = scr.canvas.getBoundingClientRect();
    if (cr.height > 0) cssH = cr.height;
    if (battleRoot && battleRoot.style.display !== "none") {
      const hr = battleRoot.getBoundingClientRect();
      if (cr.width > 0 && hr.width > 0) {
        hudLeftInView = ((hr.left - cr.left) * vw) / cr.width;
      }
    }
  }
  const isCoarse = typeof window !== "undefined" && Boolean(window.matchMedia?.("(pointer: coarse)")?.matches);
  const focusPos = resolveBattleFocusPos(battle);

  const vp = computeBattleViewport(
    vw,
    vh,
    safe,
    hudLeftInView,
    battle.u8(0x9bef),
    battle.u8(0x9bf0),
    battle?._hdCamOverride ?? null,
    { cssH, isCoarse, focusPos, uiScale: getWebUiScale() },
  );
  if (battle?.c?.sys) battle.c.sys._battleViewport = vp;

  ctx.fillStyle = "#081222";
  ctx.fillRect(0, 0, vw, vh);

  renderHdBattle(ctx, scr, battle, vp);

  ctx.save();
  ctx.strokeStyle = "#b8904a";
  ctx.lineWidth = 2;
  ctx.strokeRect(vp.x - 1, vp.y - 1, vp.w + 2, vp.h + 2);
  ctx.restore();

  if (scr._battleHudActive) syncDomBattleHud(battle);
}
