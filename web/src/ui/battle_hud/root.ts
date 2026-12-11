// ui/battle_hud/root.ts — 海战 HUD 根节点与全部模块级状态、状态卡、悬浮信息、画布点选与 HUD 同步
import { getWebUiScale } from "../../platform/ui_scale.ts";
import type { NavalBattle } from "../../scenes/battle.ts";
import { hideDomWorldHud } from "../world_hud.ts";
import { cleanText } from "../../text/text_util.ts";
import { shipSlotByRef } from "../../model/world_helpers.ts";
import type { WorldModel } from "../../model/schema_views.ts";
import { battleHexCenter, type BattleViewport } from "../../renderer/battle_view/terrain.ts";
import { resetBattleSmoothState } from "../../renderer/battle_view.ts";
import { infoEl, makePill } from "./widgets.ts";
import { ShipOrder, BattleCell, Affiliation, BATTLE_WIDTH, BATTLE_HEIGHT } from "../../model/battle_state.ts";

export const BATTLE_VIEWPORT = { x: 20, y: 10, w: 728, h: 700, srcW: 416, srcH: 400 };

const WIND_NAMES = ["北", "东北", "东南", "南", "西南", "西北"];
const WIND_ANGLES = [0, 60, 120, 180, 240, 300];

export let battleRoot: HTMLElement | null = null;
let statusCard: HTMLElement | null = null;
let miniCanvas: HTMLCanvasElement | null = null;
let miniCtx: CanvasRenderingContext2D | null = null;
export let msgCard: HTMLElement | null = null;
let msgText: HTMLElement | null = null;
export let actionCard: HTMLElement | null = null;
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
  return { cx: nx * BATTLE_WIDTH, cy: ny * BATTLE_HEIGHT };
}

function resetBattleCamOverride(battle: NavalBattle) {
  if (!battle || !battle._camOverride) return;
  battle._camOverride = null;
  if (battle.c?.scr) battle.c.scr.dirty = true;
  if (miniResetBtn) miniResetBtn.style.display = "none";
  statusCard?.classList.remove("is-panned");
}

function panBattleFromMinimap(battle: NavalBattle, clientX: number, clientY: number) {
  if (!battle || !miniCanvas || battle._pickActive || document.body?.dataset.uw2Modal === "open") return;
  const rect = miniCanvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  battle._camOverride = computeBattleMinimapCenter((clientX - rect.left) / rect.width, (clientY - rect.top) / rect.height);
  if (battle.c?.scr) battle.c.scr.dirty = true;
  if (miniResetBtn) miniResetBtn.style.display = "";
  statusCard?.classList.add("is-panned");
  hideBattleHoverCard();
}

export function ensureBattleRoot(): HTMLElement | null {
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
    if (activeBattle?._camOverride) resetBattleCamOverride(activeBattle);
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
    if (!activeBattle || activeBattle._pickActive || document.body?.dataset.uw2Modal === "open") return;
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
    if (!activeBattle?._camOverride) return;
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

export function hideBattleHoverCard() {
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
  if (activeBattle) activeBattle._camOverride = null;
  activeBattle = null;
  hideBattleHoverCard();
  delete document.body.dataset.uw2Battle;
  lastStatusKey = "";
  resetBattleSmoothState();
}

function syncBattleMessage(message: string) {
  const text = message.trim() || "—";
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

  const ox = battle.combat.camera.x;
  const oy = battle.combat.camera.y;
  const scale = vp.scale ?? (vp.w / vp.srcW);
  const hitR = (coarse ? 28 : 22) * scale;
  const curFlagship = battle.combat.activeShipId;
  const currentSide = battle.combat.activeFleetId;
  const heroSideParity = battle.combat.playerAttacks ? 0 : 1;
  let best: BattleShipHit | null = null;
  let bestD = Infinity;

  for (let k = 0; k < 4; k++) {
    const E = k + 1;
    for (let B = battle.combat.fleet(E).flagshipId; B; B = battle.combat.ship(B).nextShipId) {
      const slotRef = battle.combat.ship(B).slotRef;
      if (!slotRef) continue;
      if (!shipSlotByRef(battle.m, slotRef).durability || (battle.combat.ship(B).orders & ShipOrder.OUT)) continue;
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

export function appendHoverStat(wrap: HTMLElement, label: string, value: string, danger = false) {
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
  const dec = (bts: string) => cleanText(bts);
  const B = hit.ptr;
  const slot = shipSlotByRef(m, battle.combat.ship(B).slotRef);
  const ship = m.ship(slot.ship);
  const type = m.shipType(ship.typeId);
  const typeName = dec(m.ship(ship.typeId + 40).name);
  const sName = dec(ship.name);
  const fl = battle.combat.ship(B).affiliation;
  const E = hit.sideIdx + 1;
  const currentSide = battle.combat.activeFleetId;
  const isOwn = E === currentSide;
  const isFlag = battle.combat.fleet(E).flagshipId === B;
  const factionLabel = isOwn ? "我方" : hit.isAlly ? "盟友" : hit.sideIdx >= 2 ? "敌援" : "敌方";
  const titleText = isOwn ? `${(fl & Affiliation.INDEX_MASK) + 1}号 ${sName}` : sName;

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
  const ammo = battle.combat.ship(B).ammo;
  const morale = battle.combat.ship(B).morale;
  const range = battle.combat.ship(B).range;
  appendHoverStat(stats, "耐久", `${slot.durability}/${slot.maxDurability}`, durPct < 35);
  appendHoverStat(stats, "水手", `${slot.crew}/${ship.maxCrew}`, crewDanger);
  appendHoverStat(stats, "火炮", slot.guns ? `${slot.guns}门(射${range})` : "无");
  appendHoverStat(stats, "弹药", `${ammo}`);
  appendHoverStat(stats, "士气", `${morale}`, morale < 35);
  hoverCard.appendChild(stats);

  if (hit.kind === "subordinate") {
    const f = battle.combat.ship(B).orders;
    const orders = infoEl("div", "uw2-battle-hover-orders");
    orders.append(
      makePill((f & ShipOrder.ATTACK) ? "攻击" : "退避", (f & ShipOrder.ATTACK) ? "ok" : ""),
      makePill((f & ShipOrder.GUNNERY) ? "炮击" : "肉搏"),
    );
    if (f & ShipOrder.HAS_TARGET) {
      const T = battle.combat.ship(B).targetId;
      const sideTag = (battle.combat.ship(T).affiliation & Affiliation.REINFORCEMENT_SLOT) ? "敌援" : "敌";
      orders.appendChild(makePill(`目标 ${sideTag}·${dec(battle.shipName(battle.combat.ship(T).affiliation & Affiliation.INDEX_MASK))}`, "err"));
    } else {
      orders.appendChild(makePill("目标 委任"));
    }
    hoverCard.appendChild(orders);
  }

  hoverCard.style.display = "flex";
}

export function bindBattleCanvasPick(
  battle: NavalBattle,
  canvas: HTMLCanvasElement | undefined,
  opts: {
    getHoverPtr: (hit: BattleShipHit | null) => number;
    onPick: (hit: BattleShipHit) => void;
  },
): () => void {
  const scr = battle?.c?.scr;
  const clearHover = () => {
    if (battle._hoverShip) {
      battle._hoverShip = 0;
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
    if (battle._hoverShip !== hoverPtr) {
      battle._hoverShip = hoverPtr;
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

export function syncDomBattleHud(battle: NavalBattle) {
  hideDomWorldHud();
  const root = ensureBattleRoot();
  if (!root || !statusCard || !msgCard) return;
  activeBattle = battle;
  if (miniResetBtn) miniResetBtn.style.display = battle?._camOverride ? "" : "none";
  statusCard.classList.toggle("is-panned", Boolean(battle?._camOverride));
  root.style.display = "";
  document.body.dataset.uw2Battle = "1";

  const m = battle.m;
  const dec = (bts: string) => cleanText(bts);

  let B = 0, flagSlot: ReturnType<typeof shipSlotByRef> | null = null;
  let flagShip: ReturnType<typeof m.ship> | null = null;
  let flagType: ReturnType<typeof m.shipType> | null = null;
  let allyShips = 0, enemyShips = 0;
  const heroSideParity = battle.combat.playerAttacks ? 0 : 1;
  for (let k = 0; k < 4; k++) {
    const E = k + 1;
    if (battle.combat.fleet(E).fleetRef === battle.heroFleet) {
      B = battle.combat.fleet(E).flagshipId;
      if (B) {
        const slotRef = battle.combat.ship(B).slotRef;
        flagSlot = shipSlotByRef(m, slotRef);
        flagShip = m.ship(flagSlot.ship);
        flagType = m.shipType(flagShip.typeId);
      }
    }
    for (let s = battle.combat.fleet(E).flagshipId; s; s = battle.combat.ship(s).nextShipId) {
      const slot = battle.combat.ship(s).slotRef;
      if (slot && shipSlotByRef(m, slot).durability && !(battle.combat.ship(s).orders & ShipOrder.OUT)) {
        if ((k & 1) === heroSideParity) allyShips++;
        else enemyShips++;
      }
    }
  }

  const shipName = flagShip ? dec(flagShip.name) : "旗舰";
  const t = battle.c.rt?.time ?? 0;
  const hh = String(Math.floor(t / 3)).padStart(2, "0");
  const mm = String((t % 3) * 20).padStart(2, "0");
  const windDir = battle.combat.wind.direction % 6;
  const windStr = battle.combat.wind.strength;
  const dur = flagSlot ? flagSlot.durability : 0;
  const maxDur = flagSlot ? flagSlot.maxDurability : 100;
  const crew = flagSlot ? flagSlot.crew : 0;
  const maxCrew = flagShip ? flagShip.maxCrew : 100;
  const turn = flagSlot ? flagSlot.turn : 0;
  const maxTurn = flagType ? flagType.turn : 0;
  const prop = flagSlot ? flagSlot.propulsion : 0;
  const maxProp = flagType ? flagType.propulsion : 0;
  const ammo = B ? battle.combat.ship(B).ammo : 0;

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
    for (let y = 0; y < BATTLE_HEIGHT; y++) {
      for (let x = 0; x < BATTLE_WIDTH; x++) {
        if (battle.combat.terrain[battle.mapAt(x, y)] & BattleCell.BLOCKED) {
          miniCtx.fillRect(x * 4, y * 4, 4, 4);
        }
      }
    }
    const ox = battle.combat.camera.x, oy = battle.combat.camera.y;
    const vp = battle?.c?.sys?._battleViewport as BattleViewport | undefined;
    const rx = Math.max(0.75, (vp?.camX ?? ox) * 4 + 0.75);
    const ry = Math.max(0.75, (vp?.camY ?? oy) * 4 + 0.75);
    const rw = Math.max(8, Math.min(207.25 - rx, (vp?.visCols ?? 13) * 4 - 1.5));
    const rh = Math.max(8, Math.min(191.25 - ry, (vp?.visRows ?? 12) * 4 - 1.5));
    miniCtx.strokeStyle = "rgba(255, 244, 204, 0.85)";
    miniCtx.lineWidth = 1.5;
    miniCtx.strokeRect(rx, ry, rw, rh);
    for (let k = 0; k < 4; k++) {
      for (let s = battle.combat.fleet(k + 1).flagshipId; s; s = battle.combat.ship(s).nextShipId) {
        const slot = battle.combat.ship(s).slotRef;
        if (!slot || !shipSlotByRef(m, slot).durability || (battle.combat.ship(s).orders & ShipOrder.OUT)) continue;
        const [sx, sy] = battle.pos(s);
        const fl = battle.combat.ship(s).affiliation;
        const isFlag = battle.combat.fleet(((fl >> 4) & 3) + 1).flagshipId === s;
        miniCtx.fillStyle = (fl & Affiliation.PLAYER_SIDE) ? (isFlag ? "#ffe066" : "#6ee7b7") : (isFlag ? "#ff5a5f" : "#fca5a5");
        miniCtx.fillRect(sx * 4, sy * 4, 4, 4);
      }
    }
  }

  syncBattleMessage(battle._wideMsg || "");
}
