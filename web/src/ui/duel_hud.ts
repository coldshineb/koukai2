// ui/duel_hud.ts — 简化版现代单挑舞台 + 对峙双牌 + 精简出招栏 (一骑打 HUD)
import { getPersonPortraitSrc } from "./modal_base/stack.ts";
import { hideDomWorldHud } from "./world_hud.ts";
import { hideDomBattleHud } from "./battle_hud/root.ts";
import { cleanText } from "../text/text_util.ts";
import { GameConst } from "../model/flags.ts";
import { personPortrait } from "../model/world_helpers.ts";
import type { Screen } from "../renderer/screen.ts";
import type { Duel } from "../scenes/duel.ts";

let duelRoot: HTMLElement | null = null;
let topBar: HTMLElement | null = null;
let stageCard: HTMLElement | null = null;
let botBar: HTMLElement | null = null;
let lastTopKey = "";
let lastDuel: Duel | null = null;
let lastHitSeq = 0;

const SVG_SWORD = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 17.5 3 6V3h3l11.5 11.5"/><path d="M13 19l6-6"/><path d="M16 16l4 4"/><path d="M19 21l2-2"/></svg>`;
const SVG_SHIELD = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>`;
const SVG_CREST = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 17.5 3 6V3h3l11.5 11.5"/><path d="M9.5 17.5 21 6V3h-3L6.5 14.5"/><path d="M3 21l4-4"/><path d="M21 21l-4-4"/></svg>`;

function ensureDuelRoot(): HTMLElement | null {
  const host = document.getElementById("uw2-overlay");
  if (!host) return null;
  if (duelRoot && duelRoot.parentElement === host) return duelRoot;

  duelRoot = document.createElement("div");
  duelRoot.className = "uw2-duel-hud";

  topBar = document.createElement("div");
  topBar.className = "uw2-duel-top";

  stageCard = document.createElement("div");
  stageCard.className = "uw2-duel-stage";

  botBar = document.createElement("div");
  botBar.className = "uw2-card uw2-duel-bot";
  botBar.style.display = "none";

  duelRoot.append(topBar, stageCard, botBar);
  host.appendChild(duelRoot);
  return duelRoot;
}

export function hideDomDuelHud() {
  if (duelRoot) {
    duelRoot.style.display = "none";
    duelRoot.style.opacity = "";
  }
  if (stageCard) stageCard.innerHTML = "";
  if (botBar) {
    botBar.style.display = "none";
    botBar.innerHTML = "";
  }
  lastTopKey = "";
  lastDuel = null;
  lastHitSeq = 0;
}

export function syncDomDuelHud(duel: Duel) {
  hideDomWorldHud();
  hideDomBattleHud();
  lastDuel = duel;
  const root = ensureDuelRoot();
  if (!root || !topBar) return;
  root.style.display = "flex";
  const bright = duel.c?.scr?.brightness;
  root.style.opacity = typeof bright === "number" ? String(bright) : "1";

  const art = duel.c.art, h = duel.h;
  const dec = (bts: string) => cleanText(bts);
  const heroP = duel.player.person, enemyP = duel.enemy.person;
  if (!heroP || !enemyP) return;
  const fullName = (p: typeof heroP) => {
    const g = p.givenName, f = p.familyName;
    return f ? `${g}·${f}` : g;
  };
  const itemText = (id: number) => id === GameConst.EMPTY_SLOT ? "无" : dec(duel.itemName(id));
  const enemyName = fullName(enemyP), heroName = fullName(heroP);
  const enemyWep = itemText(duel.enemy.equipment.weapon), enemyArm = itemText(duel.enemy.equipment.armor);
  const heroWep = itemText(duel.player.equipment.weapon), heroArm = itemText(duel.player.equipment.armor);
  const v = duel.healthBalance;
  const enemyHp = h === 0 ? 200 - v : v;
  const heroHp = h === 0 ? v : 200 - v;
  const roundNum = Math.max(1, Math.min(10, duel.roundNum || 1));
  const phase = duel.phase ?? "enter";
  const evSeq = duel.lastEvent?.seq ?? 0;
  const evKind = duel.lastEvent?.kind ?? "";
  const evDmg = duel.lastEvent?.dmg ?? 0;
  const evTarget = duel.lastEvent?.targetSide ?? -1;
  const sideTurn = duel.side;
  const eMove = duel.enemy.move;
  const hMove = duel.player.move;
  const isGaiden = duel.st?.campaign === "gaiden";

  const key = `${enemyName}|${heroName}|${enemyHp}|${heroHp}|${enemyWep}|${enemyArm}|${heroWep}|${heroArm}|${roundNum}|${phase}|${evSeq}|${evKind}|${evDmg}|${evTarget}|${sideTurn}|${eMove}|${hMove}|${isGaiden ? 1 : 0}`;
  if (key === lastTopKey) return;
  lastTopKey = key;

  const enemyPct = Math.max(0, Math.min(100, Math.round((enemyHp * 100) / 200)));
  const heroPct = Math.max(0, Math.min(100, Math.round((heroHp * 100) / 200)));
  const hitEvent = duel.lastEvent && duel.lastEvent.seq !== lastHitSeq && duel.lastEvent.kind === "hit"
    ? duel.lastEvent
    : null;
  if (hitEvent) lastHitSeq = hitEvent.seq;
  const enemyHitClass = hitEvent && hitEvent.targetSide === 0 ? " uw2-duel-hit" : "";
  const heroHitClass = hitEvent && hitEvent.targetSide === 1 ? " uw2-duel-hit" : "";

  topBar.innerHTML =
    `<div class="uw2-card uw2-duel-card enemy${enemyHitClass}">` +
      `<div class="uw2-duel-port" data-side="enemy"></div>` +
      `<div class="uw2-duel-info">` +
        `<div class="uw2-duel-head-row">` +
          `<span class="uw2-duel-name">${enemyName}</span>` +
          `<span class="uw2-duel-hp">${enemyHp}</span>` +
        `</div>` +
        `<div class="uw2-duel-eq">` +
          `<span class="uw2-duel-eq-item">${SVG_SWORD}<span>${enemyWep}</span></span>` +
          `<span class="uw2-duel-eq-item">${SVG_SHIELD}<span>${enemyArm}</span></span>` +
        `</div>` +
        `<div class="uw2-duel-hp-track"><div class="uw2-duel-hp-fill enemy" style="width:${enemyPct}%"></div></div>` +
      `</div>` +
    `</div>` +
    `<div class="uw2-card uw2-duel-crest">` +
      `<div class="uw2-duel-crest-head">${SVG_CREST}<span>第 ${roundNum} 回合</span></div>` +
      `<div class="uw2-duel-tug" aria-label="双方体力">` +
        `<div class="uw2-duel-tug-enemy" style="width:${enemyPct}%"></div>` +
        `<div class="uw2-duel-tug-mid"></div>` +
        `<div class="uw2-duel-tug-hero" style="width:${heroPct}%"></div>` +
      `</div>` +
    `</div>` +
    `<div class="uw2-card uw2-duel-card hero${heroHitClass}">` +
      `<div class="uw2-duel-info">` +
        `<div class="uw2-duel-head-row">` +
          `<span class="uw2-duel-hp">${heroHp}</span>` +
          `<span class="uw2-duel-name">${heroName}</span>` +
        `</div>` +
        `<div class="uw2-duel-eq">` +
          `<span class="uw2-duel-eq-item">${SVG_SWORD}<span>${heroWep}</span></span>` +
          `<span class="uw2-duel-eq-item">${SVG_SHIELD}<span>${heroArm}</span></span>` +
        `</div>` +
        `<div class="uw2-duel-hp-track"><div class="uw2-duel-hp-fill hero" style="width:${heroPct}%"></div></div>` +
      `</div>` +
      `<div class="uw2-duel-port" data-side="hero"></div>` +
    `</div>`;

  const eSlot = topBar.querySelector('[data-side="enemy"]');
  const hSlot = topBar.querySelector('[data-side="hero"]');
  void getPersonPortraitSrc(art, personPortrait(enemyP), { isGaiden }).then(src => {
    if (src && eSlot && eSlot.isConnected) eSlot.innerHTML = `<img src="${src}" class="uw2-portrait-img uw2-duel-port-img" />`;
    if (src && stageCard && stageCard.isConnected) {
      const se = stageCard.querySelector('[data-stage-side="enemy"]');
      if (se) se.innerHTML = `<img src="${src}" class="uw2-portrait-img uw2-duel-stage-port-img" />`;
    }
  });
  void getPersonPortraitSrc(art, personPortrait(heroP), { isGaiden }).then(src => {
    if (src && hSlot && hSlot.isConnected) hSlot.innerHTML = `<img src="${src}" class="uw2-portrait-img uw2-duel-port-img" />`;
    if (src && stageCard && stageCard.isConnected) {
      const sh = stageCard.querySelector('[data-stage-side="hero"]');
      if (sh) sh.innerHTML = `<img src="${src}" class="uw2-portrait-img uw2-duel-stage-port-img" />`;
    }
  });

  if (stageCard) {
    const eIsAtk = sideTurn === 1;
    const hIsAtk = sideTurn === 0;
    const showMoves = phase === "clash" || phase === "result";
    const moveText = (isAtk: boolean, m: number) => (isAtk ? ATTACK_LABELS[m] : DEFEND_LABELS[m]) ?? "";
    const enemyMoveHtml = showMoves
      ? `<span class="uw2-duel-stage-move ${eIsAtk ? "atk" : "def"}">${moveText(eIsAtk, eMove)}</span>`
      : "";
    const heroMoveHtml = showMoves
      ? `<span class="uw2-duel-stage-move ${hIsAtk ? "atk" : "def"}">${moveText(hIsAtk, hMove)}</span>`
      : "";

    let clashBadge = `<div class="uw2-duel-stage-vs">${SVG_CREST}<span>VS</span></div>`;
    if (duel.lastEvent && (phase === "clash" || phase === "result")) {
      const ev = duel.lastEvent;
      if (ev.kind === "hit") {
        clashBadge = `<div class="uw2-duel-stage-result hit">-${ev.dmg}</div>`;
      } else if (ev.kind === "block") {
        clashBadge = `<div class="uw2-duel-stage-result block">格挡</div>`;
      } else if (ev.kind === "ko") {
        clashBadge = `<div class="uw2-duel-stage-result ko">-${ev.dmg}</div>`;
      } else if (ev.kind === "draw") {
        clashBadge = `<div class="uw2-duel-stage-result block">平局</div>`;
      }
    }

    const enemyLunge = phase === "clash" && eIsAtk ? " uw2-duel-lunge-r" : "";
    const heroLunge = phase === "clash" && hIsAtk ? " uw2-duel-lunge-l" : "";

    stageCard.innerHTML =
      `<div class="uw2-card uw2-duel-fighter-box enemy${enemyHitClass}${enemyLunge}">` +
        `<div class="uw2-duel-stage-port" data-stage-side="enemy"></div>` +
        enemyMoveHtml +
      `</div>` +
      `<div class="uw2-duel-stage-center">${clashBadge}</div>` +
      `<div class="uw2-card uw2-duel-fighter-box hero${heroHitClass}${heroLunge}">` +
        `<div class="uw2-duel-stage-port" data-stage-side="hero"></div>` +
        heroMoveHtml +
      `</div>`;
  }
}

const ATTACK_LABELS = ["劈刺", "横斩", "力劈"] as const;
const DEFEND_LABELS = ["化解", "力敌", "闪躲"] as const;

export function runDomDuelMove(isAttack: boolean): Promise<number> {
  const labels = isAttack ? ATTACK_LABELS : DEFEND_LABELS;
  const root = ensureDuelRoot();
  if (!root || !botBar) return Promise.resolve(0);

  return new Promise(resolve => {
    let settled = false;
    let selected = 0;

    const done = (idx: number) => {
      if (settled) return;
      settled = true;
      window.removeEventListener("keydown", onKey, true);
      if (botBar) {
        botBar.style.display = "none";
        botBar.innerHTML = "";
      }
      resolve(idx);
    };

    botBar!.style.display = "flex";
    botBar!.innerHTML = "";

    const badge = document.createElement("span");
    badge.className = `uw2-duel-phase-badge ${isAttack ? "attack" : "defend"}`;
    badge.innerHTML = `${isAttack ? SVG_SWORD : SVG_SHIELD}<span>${isAttack ? "进攻" : "防守"}</span>`;

    const row = document.createElement("div");
    row.className = "uw2-duel-moves";
    const btns: HTMLButtonElement[] = [];
    const heroWeaponKind = lastDuel ? (lastDuel.weaponKind?.(0) ?? 0) : 0;

    labels.forEach((label, i) => {
      const hasAffinity = isAttack && heroWeaponKind > 0 && heroWeaponKind === i + 1;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `uw2-duel-move-card ${i === selected ? "selected" : ""}`;
      btn.innerHTML =
        `<span class="uw2-duel-keycap">${i + 1}</span>` +
        `<span class="uw2-duel-move-name">${label}</span>` +
        (hasAffinity ? `<span class="uw2-duel-affinity" title="武器契合">★</span>` : "");
      btn.addEventListener("mouseenter", () => { selected = i; sync(); });
      btn.addEventListener("click", () => done(i));
      btns.push(btn);
      row.appendChild(btn);
    });

    const sync = () => btns.forEach((b, i) => b.classList.toggle("selected", i === selected));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" || e.code === "KeyA") { e.preventDefault(); selected = (selected + labels.length - 1) % labels.length; sync(); }
      else if (e.key === "ArrowRight" || e.code === "KeyD") { e.preventDefault(); selected = (selected + 1) % labels.length; sync(); }
      else if (e.key === "1" || e.key === "2" || e.key === "3") {
        const idx = Number(e.key) - 1;
        if (idx < labels.length) { e.preventDefault(); done(idx); }
      } else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); done(selected); }
    };
    window.addEventListener("keydown", onKey, true);

    botBar!.append(badge, row);
  });
}

export function renderWideDuel(ctx: CanvasRenderingContext2D, scr: Screen, duel: Duel) {
  const vw = scr?.viewW || 1280;
  const vh = scr?.viewH || 720;
  const art = duel.c?.art;
  const bgMode: "sea" | "port" | "cliff" = duel.duelBgMode?.() ?? (duel.isAtSea?.() ? "sea" : "port");

  let bgUrl: string | null = null;
  let bgFallback = "#0b1526";
  if (bgMode === "cliff") {
    bgUrl = art?.backgroundUrl?.("ending_cliff") ?? null;
    bgFallback = "#1b4d7a";
  } else if (bgMode === "port") {
    const portBgEntry = art?.graphEntry?.("GRAPH.DAT", 0x18);
    bgUrl = portBgEntry ? `${art.baseUrl}/${portBgEntry.path}` : null;
    bgFallback = "#140c08";
  } else {
    bgUrl = art?.backgroundUrl?.("duel_bg") ?? null;
    bgFallback = "#0e3156";
  }

  ctx.fillStyle = bgFallback;
  ctx.fillRect(0, 0, vw, vh);

  const bgImg = bgUrl ? art?.getImage(bgUrl) : null;
  if (!bgImg && bgUrl && art) {
    void art.preloadUrls([bgUrl]).then(() => { if (duel.c?.scr) duel.c.scr.dirty = true; }).catch(() => {});
  }
  if (bgImg) {
    const bw = bgImg.naturalWidth || 1440;
    const bh = bgImg.naturalHeight || 528;
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    const coverScale = Math.max(vw / bw, vh / bh);
    const drawW = bw * coverScale;
    const drawH = bh * coverScale;
    const drawX = (vw - drawW) * 0.5;
    const drawY = (vh - drawH) * 0.5;
    ctx.drawImage(bgImg, 0, 0, bw, bh, drawX, drawY, drawW, drawH);
    ctx.restore();
  }

  // Soft edge & center vignette for card contrast
  const topGrad = ctx.createLinearGradient(0, 0, 0, Math.min(vh * 0.32, 160));
  topGrad.addColorStop(0, "rgba(7, 13, 24, 0.55)");
  topGrad.addColorStop(1, "rgba(7, 13, 24, 0)");
  ctx.fillStyle = topGrad;
  ctx.fillRect(0, 0, vw, Math.min(vh * 0.32, 160));

  const botStart = Math.max(0, vh - Math.min(vh * 0.30, 140));
  const botGrad = ctx.createLinearGradient(0, botStart, 0, vh);
  botGrad.addColorStop(0, "rgba(7, 13, 24, 0)");
  botGrad.addColorStop(1, "rgba(7, 13, 24, 0.55)");
  ctx.fillStyle = botGrad;
  ctx.fillRect(0, botStart, vw, vh - botStart);

  if (duel.active !== false) syncDomDuelHud(duel);
}
