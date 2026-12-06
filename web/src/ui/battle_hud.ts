// ui/battle_hud.ts — 海战 HUD、战场 Canvas 视图与信息弹窗
// 左侧 (20, 10, 728×700) 渲染 1.75× 缩放六角格海战场，右侧显示旗舰状态、风向与战术小地图。
import { createDomModal, getPersonPortraitSrc } from "./modal_base.ts";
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
import { renderHdBattle, resetBattleSmoothState } from "../renderer/battle_hd.ts";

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
let lastStatusKey = "";

function arrowSvg(deg: number): string {
  return `<svg class="uw2-dir-arrow" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">`
    + `<circle cx="12" cy="12" r="10" fill="rgba(61,40,23,0.06)" stroke="rgba(138,93,23,0.45)" stroke-width="1.2"/>`
    + `<g transform="rotate(${deg} 12 12)">`
    + `<polygon points="12,3.5 16,14 12,11.6 8,14" fill="#9e2a2b"/>`
    + `<polygon points="12,20.5 14.5,14 12,15.4 9.5,14" fill="#5e4732"/>`
    + `</g></svg>`;
}

function ensureBattleRoot(): HTMLElement | null {
  const host = document.getElementById("uw2-overlay");
  if (!host) return null;
  if (battleRoot && battleRoot.parentElement === host) return battleRoot;

  battleRoot = document.createElement("div");
  battleRoot.className = "uw2-battle-hud";

  statusCard = document.createElement("div");
  statusCard.className = "uw2-card uw2-battle-card uw2-battle-status-card";

  const miniCard = document.createElement("div");
  miniCard.className = "uw2-card uw2-battle-card uw2-battle-mini-card";
  const miniTitle = document.createElement("div");
  miniTitle.className = "uw2-pane-title";
  miniTitle.textContent = "战场态势";
  miniCanvas = document.createElement("canvas");
  miniCanvas.width = 208;
  miniCanvas.height = 192;
  miniCanvas.className = "uw2-battle-mini-canvas";
  miniCtx = miniCanvas.getContext("2d");
  miniCard.append(miniTitle, miniCanvas);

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

export function hideDomBattleHud() {
  if (battleRoot) battleRoot.style.display = "none";
  if (actionCard) { actionCard.style.display = "none"; actionCard.innerHTML = ""; }
  if (msgCard) msgCard.style.display = "flex";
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
  battle: any,
  entry: { tab: BattleInfoTab; fleetAddr?: number; other?: boolean },
  data: BattleInfoData,
): Promise<void> {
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
  const fleetFactionFull = (fleet: BattleInfoFleet) =>
    fleet.own ? "我方本队" : fleet.role === "盟友" ? "我方盟友" : fleet.role === "敌方援军" ? "敌方援军" : "敌方主力";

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

    // 顶部舰船主卡：船只立绘 + 敌我/旗舰/状态徽章 + 核心战况指标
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

    const headInfo = document.createElement("div");
    headInfo.style.cssText = "flex:1;min-width:190px;display:flex;flex-direction:column;gap:8px;";
    const headRow = infoEl("div", "uw2-info-head-row");
    const nameEl = infoEl("div", "uw2-detail-title", shipName(slot));
    const tags = infoEl("div", "uw2-meta-tags");
    tags.appendChild(makePill(ownerFleet ? fleetFactionFull(ownerFleet) : ally ? "我方" : "敌方", ally ? "ok" : "err"));
    if (flagship) tags.appendChild(makePill("旗舰", "is-gold"));
    tags.appendChild(makePill(typeName));
    tags.appendChild(makePill(st.text, st.pill));
    headRow.append(nameEl, tags);
    headInfo.appendChild(headRow);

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
        ["剩余弹药", ammo],
        ["当前战力", power],
        ["当前士气", morale],
        speedVal ? ["航速", speedVal] : ["火炮射程", range],
      ];
      for (const [lb, val] of miniCells) {
        const cell = infoEl("div", "uw2-slot-card uw2-sup-mini-card");
        cell.append(infoEl("span", "uw2-slot-sub", lb), infoEl("strong", "uw2-kv-val", String(val)));
        kpiStrip.appendChild(cell);
      }
      headInfo.appendChild(kpiStrip);
    }
    heroBox.appendChild(headInfo);
    fragment.appendChild(heroBox);

    // 双栏详情：左栏编成武装 + 右栏耐久/水手/机动进度条
    const bodySplit = infoEl("div", "uw2-split");
    const leftBox = infoEl("div", "uw2-action-box");
    leftBox.appendChild(infoEl("div", "uw2-pane-title", "舰船编成与武装"));
    const kvList = infoEl("div", "uw2-kv-list");
    if (ownerFleet) {
      const adm = m.person(ownerFleet.admiral);
      kvList.appendChild(makeKvRow("所属舰队", `${personName(adm)}（${ownerFleet.role}）`));
    }
    if (B) {
      const captain = personByAddr(m, battle.u16(B));
      kvList.appendChild(makeKvRow("船长", personName(captain) || "—"));
    } else if (isHeroShip) {
      const cap = m.person(m.crewSlot(heroSlotIdx).captain);
      kvList.appendChild(makeKvRow("船长", personName(cap) || "—"));
    }
    kvList.appendChild(makeKvRow("船型", typeName));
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
    rightBox.appendChild(infoEl("div", "uw2-pane-title", "船体与性能"));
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
    factionFull: string;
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
    const roleLabel = isHero ? "本方提督" : cmdShips.length ? (baseRole ? `${baseRole}·舰长` : "舰长") : (baseRole || "航海士");
    personMap.set(id, {
      id,
      isAlly: true,
      isOwnCrew: true,
      isAdmiral: isHero,
      factionShort: "我方",
      factionFull: "我方本队",
      roleLabel,
      fleetLabel: ownFleet ? `${personName(m.person(ownFleet.admiral))} 舰队（本方）` : "我方本队",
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
      existing.roleLabel = `${fleet.role}提督`;
      if (!existing.shipTitle && flagTitle) existing.shipTitle = flagTitle;
      continue;
    }
    personMap.set(fleet.admiral, {
      id: fleet.admiral,
      isAlly: ally,
      isOwnCrew: false,
      isAdmiral: true,
      factionShort: fleetFactionShort(fleet),
      factionFull: fleetFactionFull(fleet),
      roleLabel: `${fleet.role}提督`,
      fleetLabel: `${personName(m.person(fleet.admiral))} 舰队（${fleet.role}）`,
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
    const factionHead = infoEl("div", "uw2-info-head-row");
    factionHead.append(
      makePill(entryInfo.factionFull, entryInfo.isAlly ? "ok" : "err"),
      makePill(entryInfo.isAdmiral ? "舰队提督" : "随行军官", "is-gold"),
    );
    leftCard.appendChild(factionHead);
    leftCard.appendChild(renderPersonIdentityHead(portraitSrcFor(p, id), meta, undefined, 17));

    const ctxSec = infoEl("div", "uw2-skill-section");
    ctxSec.appendChild(infoEl("div", "uw2-kv-label", "战场态势"));
    const ctxKv = infoEl("div", "uw2-kv-list");
    ctxKv.appendChild(makeKvRow("所属舰队", entryInfo.fleetLabel));
    ctxKv.appendChild(makeKvRow("指挥船只", entryInfo.shipTitle || "无（随舰队行动）"));
    ctxSec.appendChild(ctxKv);
    if (entryInfo.isOwnCrew && !isHero) {
      ctxSec.appendChild(makeBarRow("忠诚度", p.loyalty, 100, p.loyalty < 30 ? "red" : "green", `${p.loyalty}`));
    }
    leftCard.appendChild(ctxSec);

    const rightCard = infoEl("div", "uw2-action-box");
    const stats = statLabels.map((label, i) => ({ label, val: p.getStats(i) }));
    rightCard.appendChild(renderPersonStatGrid(stats));
    renderPersonDetailsCard(rightCard, meta);

    card.append(leftCard, rightCard);
    return card;
  };

  const fleetShipSelection = new Map<number, number>();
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
      makePill(fleetFactionFull(fleetInfo), ally ? "ok" : "err"),
      makePill("提督", "is-gold"),
      makePill(`航海 Lv.${p.navLevel}`),
      makePill(`战斗 Lv.${p.battleLevel}`),
    );
    admBox.appendChild(admTags);

    const kpiGrid = infoEl("div", "uw2-fleet-kpi-grid");
    const kpis: Array<{ label: string; val: string; danger?: boolean }> = [
      { label: "存活舰船", val: `${aliveCount}/${ships.length} 艘`, danger: aliveCount === 0 },
      { label: "水手总数", val: `${totalCrew} 名` },
      { label: "总炮门数", val: `${totalCannons} 门` },
      { label: "最低耐久", val: String(ships.length ? minDur : 0), danger: ships.length > 0 && minDur < 40 },
      { label: "机动(转/推)", val: `${ships.length ? minTurn : 0} / ${ships.length ? minProp : 0}` },
      { label: "战前战力", val: String(fleet.strength) },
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

    fragment.appendChild(
      makeSectionHeader(`舰队编制（点击船只展开详情）`, ships.length, ally ? "ok" : "err"),
    );

    const expanded = document.createElement("div");
    const rows: HTMLButtonElement[] = [];
    const selectShip = (index: number) => {
      fleetShipSelection.set(addr, index);
      rows.forEach((row, i) => {
        row.classList.toggle("selected", i === index);
        row.setAttribute("aria-expanded", String(i === index));
      });
      expanded.remove();
      if (index < 0 || !ships[index]) return;
      const slot = ships[index];
      expanded.replaceChildren(renderShipCard(slot, bySlot.get(slot.addr), fleetInfo));
      rows[index].after(expanded);
    };

    const flagship = chain[0];
    ships.forEach((slot, i) => {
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
      titleRow.appendChild(makeBadge(fleetFactionShort(fleetInfo), ally ? "ok" : "warn"));
      titleRow.appendChild(makeBadge(st.text, st.badge));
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
      row.addEventListener("click", () => selectShip(fleetShipSelection.get(addr) === i ? -1 : i));
      rows.push(row);
      fragment.appendChild(row);
    });
    selectShip(fleetShipSelection.get(addr) ?? (ships.length ? 0 : -1));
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
      titleGrp.appendChild(makePill("我方", "ok"));
      if (B === flag) titleGrp.appendChild(makePill("旗舰", "is-gold"));

      const tags = infoEl("div", "uw2-meta-tags");
      if (B === flag) {
        tags.appendChild(makePill("提督直辖指挥", "is-gold"));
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
          tags.appendChild(makeBadge("目标：委任", "dim"));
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

    const headerBox = infoEl("div", "uw2-action-box");
    const hdr = infoEl("div", "uw2-info-head-row");
    hdr.append(infoEl("div", "uw2-detail-title", "我方舰队作战指令一览"), makePill(`存活 ${cards.length} 艘`, "ok"));
    headerBox.appendChild(hdr);
    fragment.appendChild(headerBox);
    if (cards.length) fragment.append(...cards);
    else fragment.appendChild(infoEl("div", "uw2-empty", "当前暂无可查看指令的我方船只"));
    return fragment;
  };

  const fleets = data.fleets.slice().sort((a, b) => Number(isFleetAlly(b)) - Number(isFleetAlly(a)) || Number(b.own) - Number(a.own));
  const fleetStart = fleets.findIndex(fleet => fleet.addr === (entry.fleetAddr ?? (entry.other ? otherFleet : ownFleet)?.addr));
  const crewStart = entry.other ? peopleList.findIndex(p => p.id === otherFleet?.admiral) : 0;

  const detail = infoEl("div", "uw2-battle-info-detail");

  type ListEntry = {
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

      return {
        isAlly: ally,
        makeRow: (selected, onClick) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = `uw2-row-card${selected ? " selected" : ""}`;
          const textWrap = infoEl("div", "uw2-row-card-text");
          const mainRow = infoEl("div", "uw2-row-card-main");
          mainRow.appendChild(infoEl("span", "uw2-slot-title", shipName(slot)));
          mainRow.appendChild(makePill(factionLabel, ally ? "ok" : "err"));
          if (flagship) mainRow.appendChild(makePill("旗舰", "is-gold"));
          mainRow.appendChild(makeBadge(st.text, st.badge));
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
          btn.appendChild(makePill(info.factionShort, info.isAlly ? "ok" : "err"));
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
            sub: `${aliveShips}/${totalShips}艘存活 · 水手 ${totalCrew} · 炮 ${totalGuns}`,
            portrait: portraitSrcFor(p, fleetInfo.admiral),
            selected,
            onClick,
          });
          btn.appendChild(makePill(fleetFactionShort(fleetInfo), ally ? "ok" : "err"));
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
    ["ships", `我方船只 (${entries.ships.length})`, 0],
    ["crew", `将领 / 航海士 (${entries.crew.length})`, 0],
    ["fleets", `参战舰队 (${entries.fleets.length})`, 0],
    ["otherShips", `${otherHasAllies ? "他方舰船" : "敌方舰船"} (${entries.otherShips.length})`, 0x20],
    ["orders", "作战一览", 0x40],
  ];

  return new Promise(resolve => {
    const h = createDomModal({ title: "海战情报", size: "wide", onCancel: () => resolve() });
    h.modal.classList.add("uw2-battle-info");
    h.headerRight.prepend(
      makePill(`我方 ${allyAliveTotal} 艘`, "ok"),
      makePill(`敌方 ${enemyAliveTotal} 艘`, "err"),
    );

    const tabBar = infoEl("div", "uw2-tabs");
    const split = infoEl("div", "uw2-split narrow-left");
    const leftPane = infoEl("div", "uw2-pane");
    const leftTop = infoEl("div", "");
    leftTop.style.cssText = "display:flex;flex-direction:column;gap:6px;";
    const list = infoEl("div", "uw2-list-col");
    leftPane.append(leftTop, list);
    split.append(leftPane, detail);
    h.body.append(tabBar, split);

    const tabButtons = new Map<BattleInfoTab, HTMLButtonElement>();
    const scroll = new Map<BattleInfoTab, number>();
    let activeTab: BattleInfoTab | undefined;

    const renderListForTab = (tab: BattleInfoTab, preserveScrollPos: boolean) => {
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
            renderListForTab(tab, false);
          });
          chipBar.appendChild(chip);
        }
        leftTop.appendChild(chipBar);
      } else {
        const titleTxt = tab === "ships"
          ? "我方出战船只"
          : enemyCount > 0 && allyCount === 0
            ? "敌方清单"
            : "我方清单";
        leftTop.appendChild(makeSectionHeader(titleTxt, allItems.length, enemyCount > 0 && allyCount === 0 ? "err" : "ok"));
      }

      const indexed = allItems
        .map((item, index) => ({ item, index }))
        .filter(({ item }) => curFilter === "all" || (curFilter === "ally" ? item.isAlly : !item.isAlly));

      list.replaceChildren();
      if (!indexed.length) {
        detail.replaceChildren(infoEl("div", "uw2-empty", "暂无可查看的情报"));
        return;
      }

      if (!indexed.some(it => it.index === selected[tab])) {
        selected[tab] = indexed[0].index;
      }

      const rowByIndex = new Map<number, HTMLButtonElement>();
      const select = (index: number) => {
        selected[tab] = index;
        rowByIndex.forEach((row, idx) => {
          row.classList.toggle("selected", idx === index);
          row.setAttribute("aria-pressed", String(idx === index));
        });
        allItems[index]?.render();
        detail.scrollTop = 0;
      };

      const appendGroup = (headerTitle: string, groupItems: typeof indexed, pillVariant: "ok" | "err") => {
        if (!groupItems.length) return;
        if (hasBothSides && curFilter === "all") {
          list.appendChild(makeSectionHeader(headerTitle, groupItems.length, pillVariant));
        }
        for (const { item, index } of groupItems) {
          const row = item.makeRow(index === selected[tab], () => select(index));
          row.setAttribute("aria-pressed", String(index === selected[tab]));
          rowByIndex.set(index, row);
          list.appendChild(row);
        }
      };

      const allyGroup = indexed.filter(x => x.item.isAlly);
      const enemyGroup = indexed.filter(x => !x.item.isAlly);
      const allyGroupTitle = tab === "fleets" ? "我方舰队" : tab === "crew" ? "我方提督与航海士" : "我方盟友舰船";
      const enemyGroupTitle = tab === "fleets" ? "敌方舰队" : tab === "crew" ? "敌方提督" : "敌方舰船";
      appendGroup(allyGroupTitle, allyGroup, "ok");
      appendGroup(enemyGroupTitle, enemyGroup, "err");

      select(selected[tab]);
      if (preserveScrollPos && scroll.has(tab)) {
        list.scrollTop = scroll.get(tab)!;
      } else {
        rowByIndex.get(selected[tab])?.scrollIntoView({ block: "nearest" });
      }
    };

    const showTab = (tab: BattleInfoTab) => {
      if (tab === activeTab || tabButtons.get(tab)?.disabled) return;
      if (activeTab) scroll.set(activeTab, list.scrollTop);
      activeTab = tab;
      tabButtons.forEach((button, key) => {
        button.classList.toggle("active", tab === key);
        button.setAttribute("aria-pressed", String(tab === key));
      });
      const isOrders = tab === "orders";
      split.classList.toggle("uw2-battle-info-orders", isOrders);
      leftPane.style.display = isOrders ? "none" : "";
      list.replaceChildren();
      detail.scrollTop = 0;
      if (isOrders) {
        detail.replaceChildren(renderOrdersPane());
        return;
      }
      renderListForTab(tab, true);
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
    showTab(tabButtons.get(entry.tab)?.disabled ? "fleets" : entry.tab);
  });
}

/** 右侧海战 HUD 无遮挡「信号」面板（3 个可点击开关 + 确定） */
export function runDomBattleSignal(battle: any, cur: number): Promise<void> {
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

/** 右侧海战 HUD 无遮挡「作战」单船指令面板（策略 / 战术 / 目标均可直接点击） */
export async function runDomBattleShipOrders(battle: any, B: number): Promise<void> {
  const root = ensureBattleRoot();
  if (!root || !actionCard || !msgCard) return;
  const m = battle.m, codec = battle.c.codec;
  const dec = (bts: Uint8Array) => toSimp(decodeCleanCstr(codec, bts));
  const ship = m.ship(shipSlotByAddr(m, battle.u16(B + 2)).ship);
  const shipLabel = `${(battle.u8(B + 0x0d) & 0x0f) + 1}号 ${dec(ship.nameBytes)}`;

  for (;;) {
    const action = await new Promise<"strat" | "tactic" | "target" | "done">(resolve => {
      let settled = false;
      const done = (v: "strat" | "tactic" | "target" | "done") => {
        if (settled) return;
        settled = true;
        window.removeEventListener("keydown", onKey, true);
        window.removeEventListener("contextmenu", onCtx, true);
        if (actionCard) { actionCard.style.display = "none"; actionCard.innerHTML = ""; }
        if (msgCard) msgCard.style.display = "flex";
        resolve(v);
      };
      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done("done"); }
      };
      const onCtx = (e: MouseEvent) => {
        if (document.body?.dataset.uw2Modal === "open") return;
        e.preventDefault(); e.stopPropagation(); done("done");
      };
      window.addEventListener("keydown", onKey, true);
      window.addEventListener("contextmenu", onCtx, true);

      msgCard!.style.display = "none";
      actionCard!.style.display = "flex";
      actionCard!.innerHTML = "";

      const f = battle.u8(B + 0x0c);
      const head = document.createElement("div");
      head.className = "uw2-battle-action-head";
      head.innerHTML = `<span class="uw2-pane-title">作战 · ${shipLabel}</span>`;
      const doneBtn = document.createElement("button");
      doneBtn.className = "uw2-btn uw2-btn-primary uw2-btn-sm";
      doneBtn.textContent = "完成";
      doneBtn.addEventListener("click", () => done("done"));
      head.appendChild(doneBtn);

      let targetText = "委任";
      if (f & 0x80) {
        const T = battle.u16(B + 6);
        const sideTag = (battle.u8(T + 0x0d) & 0x20) ? "敌援" : "敌";
        targetText = `${sideTag}${dec(battle.shipName(battle.u8(T + 0x0d) & 0x0f))}`;
      }

      const grid = document.createElement("div");
      grid.className = "uw2-battle-cmd-row";
      const rows: [string, string, "strat" | "tactic" | "target"][] = [
        ["策略", (f & 2) ? "攻击" : "退避", "strat"],
        ["战术", (f & 0x10) ? "炮击为主" : "肉搏为主", "tactic"],
        ["目标", targetText, "target"],
      ];
      for (const [label, val, act] of rows) {
        const btn = document.createElement("button");
        btn.className = "uw2-battle-cmd-btn";
        btn.style.cssText = "display:flex;justify-content:space-between;align-items:center;";
        btn.innerHTML = `<span style="color:var(--uw2-ink-muted);font-weight:600;">${label}</span><strong>${val}</strong>`;
        btn.addEventListener("click", () => done(act));
        grid.appendChild(btn);
      }
      actionCard!.append(head, grid);
    });

    if (action === "done") break;
    if (action === "strat") {
      battle.set8(B + 0x0c, battle.u8(B + 0x0c) ^ 2);
      battle.and8(B + 0x0c, 0xfe);
      battle.or8(B + 0x0c, (battle.u8(B + 0x0c) & 2) >> 1);
    } else if (action === "tactic") {
      battle.set8(B + 0x0c, battle.u8(B + 0x0c) ^ 0x10);
    } else if (action === "target") {
      if (!(battle.u8(B + 0x0c) & 0x80)) {
        battle.or8(B + 0x0c, 0x80);
        battle.set16(B + 6, await battle.pickTargetFor());
      } else {
        battle.and8(B + 0x0c, 0x7f);
        battle.set16(B + 6, 0);
      }
      if (!battle.u16(B + 6)) battle.and8(B + 0x0c, 0x7f);
    }
  }
}

/** 海战单船情报弹窗，俘获时返回是否收编此船。 */
export function runDomBattleShipModal(battle: any, slotAddr: number, titleOverride?: string): Promise<void>;
export function runDomBattleShipModal(battle: any, slotAddr: number, titleOverride: string, mode: "capture"): Promise<boolean>;
export async function runDomBattleShipModal(battle: any, slotAddr: number, titleOverride = "", mode?: "capture"): Promise<boolean | void> {
  const capture = mode === "capture";
  const m = battle.m, art = battle.c.art, codec = battle.c.codec;
  const dec = (bts: Uint8Array) => toSimp(decodeCleanCstr(codec, bts));
  const slot = shipSlotByAddr(m, slotAddr);
  const ship = m.ship(slot.ship);
  const shipType = m.shipType(ship.type);
  const shipName = dec(ship.nameBytes);
  const shipUrl = art?.shipUrl?.(ship.type);
  const cannons = battle.sea.commandsObj().T.cannons;
  const cannonName = dec(cannons[slot.flags & ShipSlotFlag.CANNON_MASK] ?? Uint8Array.of(0));

  const dur = slot.durability, maxDur = slot.maxDurability;
  const crew = slot.crew, maxCrew = ship.maxCrew;
  const turn = slot.turn, maxTurn = shipType.turn;
  const prop = slot.propulsion, maxProp = shipType.propulsion;
  const guns = slot.guns;

  return new Promise(resolve => {
    const h = createDomModal({
      title: titleOverride || shipName,
      size: "md",
      cancelable: true,
      closeLabel: capture ? "返回清单" : "关闭",
      onCancel: () => resolve(capture ? false : undefined),
    });
    if (capture) {
      const recruit = document.createElement("button");
      recruit.className = "uw2-btn uw2-btn-primary";
      recruit.textContent = "收编此船";
      recruit.addEventListener("click", () => { h.close(); resolve(true); });
      h.headerRight.appendChild(recruit);
    }
    const box = document.createElement("div");
    box.className = "uw2-action-box";
    if (shipUrl) {
      const img = document.createElement("img");
      img.src = shipUrl;
      img.style.cssText = "width:100%;max-height:140px;object-fit:contain;border-radius:8px;background:#0e1b30;border:1px solid var(--uw2-gold);padding:8px;image-rendering:pixelated;";
      box.appendChild(img);
    }
    const grid = document.createElement("div");
    grid.style.cssText = "display:grid;grid-template-columns:repeat(2,1fr);gap:8px 16px;font-size:14px;color:var(--uw2-ink);";
    grid.innerHTML =
      `<div>船名：<strong>${shipName}</strong></div>` +
      `<div>火炮：<strong>${cannonName} (${guns}门)</strong></div>` +
      `<div>耐久：<strong>${dur} / ${maxDur}</strong></div>` +
      `<div>水手：<strong>${crew} / ${maxCrew}</strong></div>` +
      `<div>转向：<strong>${turn} / ${maxTurn}</strong></div>` +
      `<div>推进：<strong>${prop} / ${maxProp}</strong></div>`;
    box.appendChild(grid);
    h.body.appendChild(box);
  });
}

export function syncDomBattleHud(battle: any) {
  hideDomWorldHud();
  const root = ensureBattleRoot();
  if (!root || !statusCard || !msgCard) return;
  root.style.display = "flex";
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
  const t = battle.c.rt.time & 0xff;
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
    miniCtx.strokeStyle = "rgba(255, 244, 204, 0.85)";
    miniCtx.lineWidth = 1.5;
    miniCtx.strokeRect(ox * 4 + 0.75, oy * 4 + 0.75, 13 * 4 - 1.5, 12 * 4 - 1.5);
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

/** 自适应现代海战场渲染器：左侧等比渲染六角格战场，右侧交由羊皮纸 DOM HUD */
export function renderWideBattle(ctx: CanvasRenderingContext2D, scr: any, battle: any) {
  const vw = scr?.viewW || 1280;
  const vh = scr?.viewH || 720;
  const safe = typeof scr?.getSafeViewInsets === "function"
    ? scr.getSafeViewInsets()
    : { top: 0, right: 0, bottom: 0, left: 0 };
  const leftPad = Math.max(20, 12 + (safe.left || 0));
  const hudReserve = Math.min(vw * 0.41, 512) + (safe.right || 0);
  const availW = Math.max(240, vw - hudReserve - leftPad - 8);
  const availH = Math.max(240, vh - 20 - (safe.top || 0) - (safe.bottom || 0));
  const scale = Math.min(availW / BATTLE_VIEWPORT.srcW, availH / BATTLE_VIEWPORT.srcH);
  const w = Math.round(BATTLE_VIEWPORT.srcW * scale);
  const h = Math.round(BATTLE_VIEWPORT.srcH * scale);
  const x = leftPad;
  const y = (safe.top || 0) + Math.round((vh - (safe.top || 0) - (safe.bottom || 0) - h) / 2);
  const vp = { x, y, w, h, srcW: BATTLE_VIEWPORT.srcW, srcH: BATTLE_VIEWPORT.srcH };
  if (battle?.c?.sys) battle.c.sys._battleViewport = vp;

  ctx.fillStyle = "#081222";
  ctx.fillRect(0, 0, vw, vh);

  const drewHd = renderHdBattle(ctx, scr, battle, vp);
  if (!drewHd) {
    if (scr.hdCanvas) {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(scr.hdCanvas, 0, 0, vp.srcW * 2, vp.srcH * 2, x, y, w, h);
    }
    if (scr.fbCanvas) {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(scr.fbCanvas, 0, 40, vp.srcW, vp.srcH, x, y, w, h);
    }
  }

  ctx.save();
  ctx.strokeStyle = "#b8904a";
  ctx.lineWidth = 2;
  ctx.strokeRect(x - 1, y - 1, w + 2, h + 2);
  ctx.restore();

  if (scr._battleHudActive) syncDomBattleHud(battle);
}
