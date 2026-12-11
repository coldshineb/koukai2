// ui/duel_hud.ts — 现代全屏高清舞台 + 对峙双牌 + 精简出招栏 (一骑打 HUD)
import { getPersonPortraitSrc } from "./modal_base.ts";
import { hideDomWorldHud } from "./world_hud.ts";
import { hideDomBattleHud } from "./battle_hud.ts";
import { cleanText } from "../text/text_util.ts";
import { GameConst } from "../model/flags.ts";
import { personPortrait } from "../model/world_helpers.ts";
import type { ArtEntry } from "../data/art_registry.ts";
import type { Screen } from "../renderer/screen.ts";
import type { Duel } from "../scenes/duel.ts";

let duelRoot: HTMLElement | null = null;
let topBar: HTMLElement | null = null;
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

  botBar = document.createElement("div");
  botBar.className = "uw2-card uw2-duel-bot";
  botBar.style.display = "none";

  duelRoot.append(topBar, botBar);
  host.appendChild(duelRoot);
  return duelRoot;
}

export function hideDomDuelHud() {
  if (duelRoot) duelRoot.style.display = "none";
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
  const isGaiden = duel.st?.campaign === "gaiden";

  const key = `${enemyName}|${heroName}|${enemyHp}|${heroHp}|${enemyWep}|${enemyArm}|${heroWep}|${heroArm}|${roundNum}|${phase}|${evSeq}|${isGaiden ? 1 : 0}`;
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
  });
  void getPersonPortraitSrc(art, personPortrait(heroP), { isGaiden }).then(src => {
    if (src && hSlot && hSlot.isConnected) hSlot.innerHTML = `<img src="${src}" class="uw2-portrait-img uw2-duel-port-img" />`;
  });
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

/** 外传单挑立绘映射 (对照 KOUKAIGD.EXE 0x414344) */
export function selectGaidenDuelFighter(
  sideIdx: number,
  heroId: number,
  oppPortrait: number,
  isGaiden: boolean,
): string {
  if (!isGaiden) {
    return sideIdx === 0 ? `iap${(heroId & 7) + 1}` : "iae1";
  }
  if (sideIdx === 0) {
    return heroId === 0 ? "iap1" : "iap2";
  }
  switch (oppPortrait & 0xff) {
    case 0x58: return "iae2";
    case 0x59: return "iae3";
    case 0x88: return "iae4";
    case 0x87: return "iae5";
    case 0x89: return "iae6";
    default: return "iae1";
  }
}

export function renderWideDuel(ctx: CanvasRenderingContext2D, scr: Screen, duel: Duel) {
  const vw = scr?.viewW || 1280;
  const vh = scr?.viewH || 720;
  const isPortrait = vh > vw && vw <= 640;
  const isCompact = vw <= 980 || vh <= 540;
  const topPad = isPortrait ? 124 : isCompact ? 76 : 106;
  const botPad = isPortrait ? 92 : isCompact ? 64 : 84;

  const availW = Math.max(280, vw - (isCompact ? 20 : 64));
  const availH = Math.max(96, vh - topPad - botPad);
  const scale = Math.min(availW / 400, availH / 120, isPortrait ? 1.85 : isCompact ? 2.4 : 2.8);
  const dw = Math.round(400 * scale);
  const dh = Math.round(120 * scale);
  const dx = Math.round((vw - dw) * 0.5);
  const dy = Math.round(topPad + (availH - dh) * (isPortrait ? 0.94 : 0.80));

  const art = duel.c?.art;
  const dm = art?.manifest?.duel;
  const getImg = (entry: ArtEntry | null | undefined) => (entry ? art?.getImage(`${art.baseUrl}/${entry.path}`) : null);

  const bgMode: "sea" | "port" | "cliff" = duel.duelBgMode?.() ?? (duel.isAtSea?.() ? "sea" : "port");

  let bgUrl: string | null = null;
  let bgFallback = "#0b1526";
  let groundNorm = 0.86;
  if (bgMode === "cliff") {
    bgUrl = art?.backgroundUrl?.("ending_cliff") ?? null;
    bgFallback = "#1b4d7a";
    groundNorm = 0.84;
  } else if (bgMode === "port") {
    const portBgEntry = art?.graphEntry?.("GRAPH.DAT", 0x18);
    bgUrl = portBgEntry ? `${art.baseUrl}/${portBgEntry.path}` : null;
    bgFallback = "#140c08";
    groundNorm = 0.90;
  } else {
    bgUrl = art?.backgroundUrl?.("duel_bg") ?? null;
    bgFallback = "#0e3156";
    groundNorm = 0.86;
  }
  const bgImg = bgUrl ? art.getImage(bgUrl) : null;

  ctx.fillStyle = bgFallback;
  ctx.fillRect(0, 0, vw, vh);

  if (bgImg) {
    const bw = bgImg.naturalWidth || 1440;
    const bh = bgImg.naturalHeight || 528;
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    const coverScale = Math.max(vw / bw, vh / bh);
    const drawW = bw * coverScale;
    const drawH = bh * coverScale;
    const drawX = (vw - drawW) * 0.5;
    const idealDrawY = (dy + dh) - groundNorm * drawH;
    const drawY = Math.min(0, Math.max(vh - drawH, idealDrawY));
    ctx.drawImage(bgImg, 0, 0, bw, bh, drawX, drawY, drawW, drawH);
    ctx.restore();
  }

  // Soft edge gradients for HUD contrast
  const topGrad = ctx.createLinearGradient(0, 0, 0, Math.min(vh * 0.32, topPad + 60));
  topGrad.addColorStop(0, "rgba(7, 13, 24, 0.55)");
  topGrad.addColorStop(1, "rgba(7, 13, 24, 0)");
  ctx.fillStyle = topGrad;
  ctx.fillRect(0, 0, vw, Math.min(vh * 0.32, topPad + 60));

  const botStart = Math.max(0, vh - Math.min(vh * 0.30, botPad + 50));
  const botGrad = ctx.createLinearGradient(0, botStart, 0, vh);
  botGrad.addColorStop(0, "rgba(7, 13, 24, 0)");
  botGrad.addColorStop(1, "rgba(7, 13, 24, 0.55)");
  ctx.fillStyle = botGrad;
  ctx.fillRect(0, botStart, vw, vh - botStart);

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  const vs = duel.viewState;
  const fighterCenters: Array<{ x: number; y: number } | null> = [null, null];

  const drawFighter = (sideIdx: number, winColOffset: number, actionVal: number, offDx: number, offDy: number) => {
    const isGaiden = duel.st?.campaign === "gaiden";
    const oppPortrait = duel.enemy.person?.portrait ?? 0;
    const fighterKey = selectGaidenDuelFighter(sideIdx, duel.m.globals.hero, oppPortrait, isGaiden);
    const resolved = art?.duelFighter?.(fighterKey);
    const sheet = resolved?.sheet ?? dm?.fighters?.[fighterKey];
    const sheetImg = resolved?.url ? art.getImage(resolved.url) : getImg(sheet);
    if (!sheet || !sheetImg) return;

    const isWalk = actionVal < 6;
    const baseAction = isWalk ? 0 : (duel.curAction?.[sideIdx] ?? 0);
    const frameIdx = isWalk ? actionVal : actionVal - 6;
    const wepKind = duel.weaponKind?.(sideIdx) ?? 0;

    const action = sheet.actions[baseAction];
    if (!action) return;
    let minX = Infinity, maxX = -Infinity, minY = Infinity;
    const drawList: Array<{ source: typeof action.body[number]["atlasRect"]; fx: number; fy: number }> = [];
    for (const f of [action.body[frameIdx], action.weaponLayers[wepKind]?.[frameIdx]]) {
      if (!f) continue;
      const fx = dx + (winColOffset + f.drawOrigin.column8px + offDx) * 8 * scale;
      const fy = dy + (f.drawOrigin.pixelY + offDy) * scale;
      minX = Math.min(minX, fx);
      maxX = Math.max(maxX, fx + f.atlasRect.width * scale);
      minY = Math.min(minY, fy);
      drawList.push({ source: f.atlasRect, fx, fy });
    }
    if (!drawList.length) return;

    const cx = (minX + maxX) * 0.5;
    fighterCenters[sideIdx] = { x: cx, y: minY };

    const liftFactor = Math.max(0.55, 1 - Math.max(0, -offDy) * 0.025);
    const shadowRx = Math.max(18 * scale, (maxX - minX) * 0.36) * liftFactor;
    const shadowRy = 4.2 * scale * liftFactor;
    const shadowY = dy + dh - 2 * scale;
    ctx.save();
    ctx.fillStyle = `rgba(6, 10, 18, ${(0.40 * liftFactor).toFixed(2)})`;
    ctx.beginPath();
    ctx.ellipse(cx, shadowY, shadowRx, shadowRy, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const ts = sheet.texScale ?? 1;
    ctx.save();
    ctx.imageSmoothingEnabled = ts > 1;
    if (ts > 1) ctx.imageSmoothingQuality = "high";
    for (const { source: { x, y, width, height }, fx, fy } of drawList) {
      ctx.drawImage(sheetImg, x * ts, y * ts, width * ts, height * ts, fx, fy, width * scale, height * scale);
    }
    ctx.restore();
  };

  if (vs) {
    const winCol = (vs.mode === "apart" ? vs.si : vs.L) + 8;
    drawFighter(0, winCol, vs.a, vs.dxA, vs.dyA);
    drawFighter(1, winCol, vs.b, vs.dxB, vs.dyB);
  }
  ctx.restore();

  const ev = duel.lastEvent;
  if (ev && (ev.kind === "hit" || ev.kind === "block")) {
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    const elapsed = now - ev.at;
    if (elapsed >= 0 && elapsed < 1100) {
      const t = elapsed / 1100;
      const alpha = t > 0.65 ? Math.max(0, 1 - (t - 0.65) / 0.35) : 1;
      const hudSide = ev.targetSide;
      const stageSideIdx = hudSide === 0 ? 1 : 0;
      const anchor = fighterCenters[stageSideIdx] ?? {
        x: dx + dw * (hudSide === 0 ? 0.38 : 0.62),
        y: dy + dh * 0.25,
      };
      const floatY = anchor.y - (8 + t * 28) * Math.min(scale, 2.2);

      if (ev.kind === "hit" && t < 0.22) {
        const burstR = (18 + t * 90) * Math.min(scale, 2.2);
        const burstGrad = ctx.createRadialGradient(anchor.x, anchor.y + 24, 2, anchor.x, anchor.y + 24, burstR);
        burstGrad.addColorStop(0, `rgba(255, 240, 185, ${(0.85 * (1 - t / 0.22)).toFixed(2)})`);
        burstGrad.addColorStop(0.5, `rgba(235, 105, 45, ${(0.45 * (1 - t / 0.22)).toFixed(2)})`);
        burstGrad.addColorStop(1, "rgba(235, 105, 45, 0)");
        ctx.fillStyle = burstGrad;
        ctx.beginPath();
        ctx.arc(anchor.x, anchor.y + 24, burstR, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.save();
      ctx.globalAlpha = alpha;
      const fontSize = Math.round(Math.max(20, Math.min(34, 15 * scale)));
      ctx.font = `800 ${fontSize}px "Noto Serif SC", "Microsoft YaHei UI", sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      const label = ev.kind === "hit" ? `-${ev.dmg}` : "格挡";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "rgba(12, 16, 26, 0.92)";
      ctx.strokeText(label, anchor.x, floatY);
      ctx.fillStyle = ev.kind === "hit" ? "#ffcf66" : "#dce8f8";
      ctx.fillText(label, anchor.x, floatY);
      ctx.restore();
    }
  }

  if (duel.active !== false) syncDomDuelHud(duel);
}
