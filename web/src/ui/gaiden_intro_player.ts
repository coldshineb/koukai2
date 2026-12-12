// ui/gaiden_intro_player.ts — 外传独立开场视频 (open.webm) 与米兰达/萨尔瓦多全屏实机序章演出
import { introHeadingDir, type GaidenIntroData, type IntroDialogLine, type IntroSeaLegStep } from "../game/gaiden_intro.ts";
import { hideDomWorldHud } from "./world_hud.ts";
import { createDialogCard, setDialogCardVisible, updateDialogCard } from "./dialog_card.ts";
import { loadPortAssets } from "../scenes/port/util.ts";
import { LivePortCutsceneStage, LiveSeaCutsceneStage, type CutsceneShip, type CutscenePortActor, DIR8_DX, DIR8_DY } from "./gaiden_intro_player/stages.ts";
import { PortRegion } from "../model/flags.ts";
import { duelFromGaidenIntro, isGaidenIntroDuelWin } from "../scenes/duel.ts";
import { writeStoryValue } from "../model/story/progress.ts";

export async function runGaidenHeroIntro(ctx: any, heroId: number): Promise<void> {
  const introData: GaidenIntroData | undefined = ctx.gaidenAssets?.introData;
  if (!introData) return;

  hideDomWorldHud();
  if (!ctx.portAssets) {
    try {
      ctx.portAssets = await loadPortAssets(ctx);
    } catch { /* ignore */ }
  }

  if (ctx.art?.preloadUrls) {
    const styleIdx = heroId === 1 ? 2 : 0;
    const urls: (string | null | undefined)[] = [
      ctx.art.sheetUrl?.("seachip"),
      ctx.art.sheetNormalUrl?.("seachip"),
      ctx.art.sheetMatUrl?.("seachip"),
      ctx.art.sheetUrl?.("sea_ships"),
      ctx.art.sheetNormalUrl?.("sea_ships"),
      ctx.art.sheetUrl?.("chars"),
      ctx.art.sheetNormalUrl?.("chars"),
      ctx.art.groundAtlasUrl?.(),
      ctx.art.groundNormalUrl?.(),
      ctx.art.doorArrowsUrl?.(),
      ctx.art.doorArrowsNormalUrl?.(),
      ctx.art.portPropsUrl?.(),
      ctx.art.portPropsNormalUrl?.(),
      ctx.art.buildingAtlasUrl?.(styleIdx),
      ctx.art.buildingAtlasNormalUrl?.(styleIdx),
      ctx.art.buildingAtlasMatUrl?.(styleIdx),
      ctx.art.backgroundUrl?.("duel_bg"),
    ];
    try {
      await ctx.art.preloadUrls(urls);
    } catch { /* ignore */ }
  }

  // 确保热那亚(8)与阿尔及尔(4)在海面上以已发现港口绘制
  try {
    ctx.state.model.port(8).region |= PortRegion.DISCOVERED;
    ctx.state.model.port(4).region |= PortRegion.DISCOVERED;
  } catch { /* ignore */ }

  const host = document.body;
  let skipped = false;
  let cancelWait: (() => void) | null = null;
  let activePortStage: LivePortCutsceneStage | null = null;
  let activeSeaStage: LiveSeaCutsceneStage | null = null;

  const stopActiveStages = () => {
    activePortStage?.stopLoop();
    activePortStage = null;
    activeSeaStage?.stopIdleWaves();
    activeSeaStage = null;
  };

  const root = document.createElement("div");
  root.className = "uw2-gaiden-intro-overlay";
  root.style.cssText = [
    "position:fixed",
    "inset:0",
    "z-index:20000",
    "background:#08101e",
    "display:flex",
    "align-items:center",
    "justify-content:center",
    "overflow:hidden",
  ].join(";");

  const bgLayer = document.createElement("div");
  bgLayer.style.cssText = "position:absolute;inset:0;overflow:hidden;";

  const veilLayer = document.createElement("div");
  veilLayer.style.cssText = [
    "position:absolute",
    "inset:0",
    "z-index:10",
    "pointer-events:none",
    "background:radial-gradient(ellipse at center, rgba(6,12,24,0.06) 45%, rgba(4,8,18,0.48) 100%)",
    "transition:background 300ms ease",
  ].join(";");

  const titleBanner = document.createElement("div");
  titleBanner.style.cssText = [
    "position:relative",
    "z-index:20",
    "text-align:center",
    "color:#f8e8c0",
    "font-size:32px",
    "font-weight:700",
    "line-height:1.65",
    "letter-spacing:4px",
    "padding:26px 46px",
    "border-radius:14px",
    "background:rgba(8,15,28,0.72)",
    "border:1px solid rgba(212,175,95,0.45)",
    "box-shadow:0 18px 50px rgba(0,0,0,0.6)",
    "text-shadow:0 3px 14px rgba(0,0,0,0.9)",
    "white-space:pre-line",
    "display:none",
  ].join(";");

  // 与普通对话框、结局同一个对话卡（ui/dialog_card.ts）；这里只决定它摆在哪里
  const dialogCard = createDialogCard();
  setDialogCardVisible(dialogCard, false);
  dialogCard.style.cssText = [
    "position:absolute",
    "left:50%",
    "bottom:28px",
    "transform:translateX(-50%)",
    "z-index:30",
  ].join(";");

  const skipBtn = document.createElement("button");
  skipBtn.type = "button";
  skipBtn.className = "uw2-btn uw2-gaiden-intro-skip";
  skipBtn.textContent = "跳过序章 [Esc]";
  skipBtn.style.cssText = [
    "position:fixed",
    "top:18px",
    "right:22px",
    "z-index:20001",
    "padding:8px 18px",
    "background:rgba(16,22,36,0.86)",
    "color:#f3e2b7",
    "border:1px solid rgba(212,175,95,0.7)",
    "border-radius:8px",
    "font-size:14px",
    "cursor:pointer",
  ].join(";");

  const triggerSkip = () => {
    skipped = true;
    cancelWait?.();
  };
  skipBtn.addEventListener("click", triggerSkip);

  const onGlobalKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopImmediatePropagation();
      triggerSkip();
    }
  };
  window.addEventListener("keydown", onGlobalKey, true);

  root.append(bgLayer, veilLayer, titleBanner, dialogCard, skipBtn);
  host.appendChild(root);
  await ctx.ui?.stage?.fadeOutTitleScreen?.();

  const waitAdvance = () => new Promise<void>(resolve => {
    if (skipped) { resolve(); return; }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      cancelWait = null;
      window.removeEventListener("keydown", onKey, true);
      root.removeEventListener("click", onClick);
      root.removeEventListener("contextmenu", onRightClick);
      resolve();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        e.stopImmediatePropagation();
        finish();
      }
    };
    const onClick = (e: MouseEvent) => {
      if (e.target === skipBtn) return;
      finish();
    };
    const onRightClick = (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      finish();
    };
    cancelWait = finish;
    window.addEventListener("keydown", onKey, true);
    root.addEventListener("click", onClick);
    root.addEventListener("contextmenu", onRightClick);
  });

  const waitCardOrClick = (ms: number) => new Promise<void>(resolve => {
    if (skipped) { resolve(); return; }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      cancelWait = null;
      window.removeEventListener("keydown", onKey, true);
      root.removeEventListener("click", onClick);
      root.removeEventListener("contextmenu", onRightClick);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        e.stopImmediatePropagation();
        finish();
      }
    };
    const onClick = (e: MouseEvent) => {
      if (e.target === skipBtn) return;
      finish();
    };
    const onRightClick = (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      finish();
    };
    cancelWait = finish;
    window.addEventListener("keydown", onKey, true);
    root.addEventListener("click", onClick);
    root.addEventListener("contextmenu", onRightClick);
  });

  const showTitleCard = async (lines: string | string[], ms = 2200) => {
    if (skipped) return;
    setDialogCardVisible(dialogCard, false);
    veilLayer.style.background = "rgba(6,12,24,0.48)";
    titleBanner.textContent = Array.isArray(lines) ? lines.join("\n") : lines;
    titleBanner.style.display = "block";
    await waitCardOrClick(ms);
    titleBanner.style.display = "none";
    veilLayer.style.background = "radial-gradient(ellipse at center, rgba(6,12,24,0.06) 45%, rgba(4,8,18,0.48) 100%)";
  };

  const mountPortStage = (portId: number, camX: number, camY: number, gameTime = 32): LivePortCutsceneStage => {
    stopActiveStages();
    bgLayer.innerHTML = "";
    const stage = new LivePortCutsceneStage(ctx, portId, gameTime);
    stage.camX = camX;
    stage.camY = camY;
    bgLayer.appendChild(stage.canvas);
    stage.render();
    stage.startLoop();
    activePortStage = stage;
    return stage;
  };

  const mountSeaStage = (camX: number, camY: number, ships: CutsceneShip[]): LiveSeaCutsceneStage => {
    stopActiveStages();
    bgLayer.innerHTML = "";
    const stage = new LiveSeaCutsceneStage(ctx);
    bgLayer.appendChild(stage.canvas);
    stage.setScene(camX, camY, ships, false);
    stage.render(camX, camY, ships, 0, false);
    stage.startIdleWaves();
    activeSeaStage = stage;
    return stage;
  };

  const walkPortActors = async (
    stage: LivePortCutsceneStage,
    moves: Array<{ actor: CutscenePortActor; path: Array<[number, number]>; speedTilesPerSec?: number }>,
    followActor?: CutscenePortActor,
    camEndOffset?: readonly [number, number],
  ) => {
    if (skipped) return;
    const tracks = moves.map(m => {
      const pts: Array<[number, number]> = [[m.actor.wx, m.actor.wy], ...m.path];
      let totalDist = 0;
      const segs: Array<{ x0: number; y0: number; x1: number; y1: number; d: number; dir: number }> = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const dx = pts[i + 1][0] - pts[i][0];
        const dy = pts[i + 1][1] - pts[i][1];
        const d = Math.hypot(dx, dy);
        if (d < 1e-4) continue;
        const dir = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 1 : 3) : dy >= 0 ? 2 : 0;
        segs.push({ x0: pts[i][0], y0: pts[i][1], x1: pts[i + 1][0], y1: pts[i + 1][1], d, dir });
        totalDist += d;
      }
      const speed = m.speedTilesPerSec ?? 9.5;
      return { actor: m.actor, segs, totalDist, durMs: Math.max(150, (totalDist / speed) * 1000) };
    });
    const maxDur = Math.max(...tracks.map(t => t.durMs), 150);
    const startCamOffX = followActor ? stage.camX - followActor.wx : 0;
    const startCamOffY = followActor ? stage.camY - followActor.wy : 0;
    const endCamOffX = camEndOffset ? camEndOffset[0] : startCamOffX;
    const endCamOffY = camEndOffset ? camEndOffset[1] : startCamOffY;

    await new Promise<void>(resolve => {
      let rafId = 0;
      const t0 = performance.now();
      const finish = () => {
        if (rafId) cancelAnimationFrame(rafId);
        cancelWait = null;
        for (const tr of tracks) {
          const last = tr.segs[tr.segs.length - 1];
          if (last) {
            tr.actor.wx = last.x1;
            tr.actor.wy = last.y1;
            tr.actor.dir = last.dir;
            tr.actor.phase = 0;
          }
        }
        if (followActor) {
          stage.camX = followActor.wx + endCamOffX;
          stage.camY = followActor.wy + endCamOffY;
        }
        resolve();
      };
      cancelWait = finish;

      const tick = (now: number) => {
        if (skipped) { finish(); return; }
        const elapsed = now - t0;
        for (const tr of tracks) {
          const p = Math.min(1, elapsed / tr.durMs);
          let rem = p * tr.totalDist;
          for (const seg of tr.segs) {
            if (rem <= seg.d || seg === tr.segs[tr.segs.length - 1]) {
              const f = seg.d > 0 ? Math.min(1, rem / seg.d) : 1;
              tr.actor.wx = seg.x0 + (seg.x1 - seg.x0) * f;
              tr.actor.wy = seg.y0 + (seg.y1 - seg.y0) * f;
              tr.actor.dir = seg.dir;
              tr.actor.phase = p < 1 ? (Math.floor(elapsed / 120) & 1) : 0;
              break;
            }
            rem -= seg.d;
          }
        }
        if (followActor) {
          const cp = Math.min(1, elapsed / maxDur);
          const s = cp * cp * (3 - 2 * cp);
          stage.camX = followActor.wx + startCamOffX + (endCamOffX - startCamOffX) * s;
          stage.camY = followActor.wy + startCamOffY + (endCamOffY - startCamOffY) * s;
        }
        if (elapsed >= maxDur) { finish(); return; }
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    });
  };

  const playDialogList = async (list: IntroDialogLine[]) => {
    for (const line of list) {
      if (skipped) return;
      updateDialogCard(dialogCard, {
        portraitUrl: line.portrait >= 0 ? (ctx.art?.portraitUrl?.(line.portrait) ?? null) : null,
        speaker: line.speaker,
        text: line.text || "",
      });
      setDialogCardVisible(dialogCard, true);
      await waitAdvance();
    }
    setDialogCardVisible(dialogCard, false);
  };

  const playSeaLeg = async (
    stage: LiveSeaCutsceneStage,
    ship: CutsceneShip,
    leg: readonly IntroSeaLegStep[],
    chaseTarget?: { ship: CutsceneShip; startLead: number; endLead: number },
    stepMs = 26,
  ) => {
    if (skipped) return;
    stage.stopIdleWaves();
    const flatDirs: number[] = [];
    for (const { heading, steps } of leg) {
      for (let i = 0; i < steps; i++) flatDirs.push(introHeadingDir(heading));
    }
    const totalMs = Math.max(500, flatDirs.length * stepMs);
    const xs = new Float32Array(flatDirs.length + 1);
    const ys = new Float32Array(flatDirs.length + 1);
    xs[0] = ship.x;
    ys[0] = ship.y;
    for (let i = 0; i < flatDirs.length; i++) {
      xs[i + 1] = xs[i] + DIR8_DX[flatDirs[i]] / 8;
      ys[i + 1] = ys[i] + DIR8_DY[flatDirs[i]] / 8;
    }

    const updateTargetAhead = (frac: number) => {
      if (!chaseTarget) return;
      const leadSteps = Math.round((chaseTarget.startLead * (1 - frac) + chaseTarget.endLead * frac) * 8);
      const tIdx = Math.min(flatDirs.length, Math.floor(frac * flatDirs.length) + leadSteps);
      const baseX = xs[tIdx];
      const baseY = ys[tIdx];
      const extra = Math.max(0, Math.floor(frac * flatDirs.length) + leadSteps - flatDirs.length) / 8;
      const lastD = flatDirs[Math.max(0, flatDirs.length - 1)] ?? 0;
      chaseTarget.ship.x = baseX + DIR8_DX[lastD] * extra;
      chaseTarget.ship.y = baseY + DIR8_DY[lastD] * extra;
      chaseTarget.ship.dir = flatDirs[Math.min(flatDirs.length - 1, tIdx)] ?? lastD;
    };

    await new Promise<void>(resolve => {
      let rafId = 0;
      const t0 = performance.now();
      const finish = () => {
        if (rafId) cancelAnimationFrame(rafId);
        cancelWait = null;
        ship.x = xs[flatDirs.length];
        ship.y = ys[flatDirs.length];
        if (flatDirs.length) ship.dir = flatDirs[flatDirs.length - 1];
        updateTargetAhead(1);
        const finalShips = chaseTarget ? [ship, chaseTarget.ship] : [ship];
        stage.setScene(ship.x, ship.y, finalShips, false);
        stage.render(ship.x, ship.y, finalShips, (performance.now() - t0) * 0.001, false);
        stage.startIdleWaves();
        resolve();
      };
      cancelWait = finish;

      const tick = (now: number) => {
        if (skipped) { finish(); return; }
        const elapsed = now - t0;
        const frac = Math.min(1, elapsed / totalMs);
        const fIdx = frac * flatDirs.length;
        const lo = Math.min(flatDirs.length, Math.floor(fIdx));
        const hi = Math.min(flatDirs.length, lo + 1);
        const sub = fIdx - lo;
        ship.x = xs[lo] + (xs[hi] - xs[lo]) * sub;
        ship.y = ys[lo] + (ys[hi] - ys[lo]) * sub;
        if (lo < flatDirs.length) ship.dir = flatDirs[lo];

        updateTargetAhead(frac);
        const ships: CutsceneShip[] = chaseTarget ? [ship, chaseTarget.ship] : [ship];
        stage.render(ship.x, ship.y, ships, elapsed * 0.001, true);
        if (frac >= 1) { finish(); return; }
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    });
  };

  try {
    if (heroId === 0 && introData.miranda) {
      const { genoaStreet, genoaApproach, genoaDocks } = introData.miranda;
      const act1Lines = genoaStreet.dialog;

      // 第一幕：1522 热那亚街道（银行 51,52 / 66,42 -> 贝尔蒂家 69,41 / 90,59）
      ctx.bgm?.playGaidenSong?.(genoaStreet.bgm);
      const bankCam = [51, 53];
      const genoaStage = mountPortStage(8, bankCam[0], bankCam[1], 32);
      const pietro: CutscenePortActor = { row: 4, wx: 51, wy: 53, dir: 2, phase: 0 };
      const creditor: CutscenePortActor = { row: 7, wx: 44, wy: 54, dir: 1, phase: 0, hidden: true };
      const miranda: CutscenePortActor = { row: 0, wx: 69, wy: 42, dir: 2, phase: 0 };
      genoaStage.actors = [pietro, creditor, miranda];

      await showTitleCard([genoaStreet.title, "", ...genoaStreet.prologue], 2600);

      if (!skipped && act1Lines.length >= 3) {
        await playDialogList(act1Lines.slice(0, 1));
        creditor.hidden = false;
        await walkPortActors(genoaStage, [
          { actor: creditor, path: [[49, 54]], speedTilesPerSec: 11 },
        ]);
        await playDialogList(act1Lines.slice(1, 3));
        await walkPortActors(
          genoaStage,
          [
                { actor: pietro, path: [[51, 54], [69, 54], [69, 43]], speedTilesPerSec: 12 },
                { actor: creditor, path: [[67, 54], [67, 44]], speedTilesPerSec: 11.2 },
              ],
          pietro,
          [-1, -2],
        );
        pietro.dir = 0;
        miranda.dir = 2;
        creditor.dir = 1;
        await playDialogList(act1Lines.slice(3));
      } else if (!skipped) {
        await playDialogList(act1Lines);
      }

      // 第二幕：热那亚海域入港
      if (!skipped) {
        const ship: CutsceneShip = {
          x: genoaApproach.start.x,
          y: genoaApproach.start.y,
          dir: introHeadingDir(genoaApproach.start.heading),
          isHero: true,
        };
        const seaStage = mountSeaStage(ship.x, ship.y, [ship]);
        await showTitleCard(genoaApproach.title, 1800);
        await playSeaLeg(seaStage, ship, genoaApproach.outboundLeg, undefined, 24);
        if (!skipped) {
          await playDialogList(genoaApproach.midSeaDialog);
        }
        await playSeaLeg(seaStage, ship, genoaApproach.arrivalLeg, undefined, 24);
      }

      // 第三幕：热那亚码头
      if (!skipped) {
        const act3Lines = genoaDocks.dialog;
        const dockStage = mountPortStage(8, 46, 63, 34);
        const furio: CutscenePortActor = { row: 5, wx: 45, wy: 64, dir: 1, phase: 0 };
        const merchant: CutscenePortActor = { row: 7, wx: 48, wy: 64, dir: 3, phase: 0 };
        const mirandaDock: CutscenePortActor = { row: 0, wx: 46, wy: 65, dir: 0, phase: 0 };
        dockStage.actors = [furio, merchant, mirandaDock];
        await showTitleCard(genoaDocks.title, 1200);
        if (act3Lines.length >= 7) {
          await playDialogList(act3Lines.slice(0, 7));
          await walkPortActors(dockStage, [
            {
              actor: mirandaDock,
              path: [[53, 65], [53, 55]],
              speedTilesPerSec: 12,
            },
          ]);
          mirandaDock.hidden = true;
          await playDialogList(act3Lines.slice(7));
        } else {
          await playDialogList(act3Lines);
        }
      }
    } else if (heroId === 1 && introData.salvador) {
      const { algiersNight: night, pursuit } = introData.salvador;
      // 第一幕：阿尔及尔夜港（总部广场 48,84 / 78,82）
      ctx.bgm?.playGaidenSong?.(night.bgm);
      const algiersNight = mountPortStage(4, 48, 84, 4);
      const esmeralda: CutscenePortActor = { row: 6, wx: 47, wy: 83, dir: 2, phase: 0 };
      const jose: CutscenePortActor = { row: 5, wx: 49, wy: 83, dir: 3, phase: 0 };
      const aydin: CutscenePortActor = { row: 2, wx: 40, wy: 84, dir: 1, phase: 0, hidden: true };
      const hilton: CutscenePortActor = { row: 7, wx: 39, wy: 84, dir: 1, phase: 0, hidden: true };
      algiersNight.actors = [esmeralda, jose, aydin, hilton];

      const s1Lines = night.dialog;
      if (s1Lines.length >= 6) {
        await playDialogList(s1Lines.slice(0, 3));
        await walkPortActors(algiersNight, [
          { actor: jose, path: [[49, 84], [43, 84]], speedTilesPerSec: 8 },
        ]);
        jose.hidden = true;
        await playDialogList(s1Lines.slice(3, 5));
        aydin.hidden = false;
        hilton.hidden = false;
        await walkPortActors(algiersNight, [
          { actor: aydin, path: [[45, 84]], speedTilesPerSec: 9 },
          { actor: hilton, path: [[44, 84]], speedTilesPerSec: 8 },
        ]);
        await playDialogList(s1Lines.slice(5));
      } else {
        await playDialogList(s1Lines);
      }

      // 第二幕：1525 地中海双船追击
      if (!skipped) {
        ctx.bgm?.playGaidenSong?.(pursuit.bgm);
        const playerShip: CutsceneShip = {
          x: pursuit.start.x,
          y: pursuit.start.y,
          dir: introHeadingDir(pursuit.start.heading),
          isHero: true,
        };
        const targetShip: CutsceneShip = {
          x: playerShip.x,
          y: playerShip.y - pursuit.targetLead.start,
          dir: 0,
          isHero: false,
        };
        const seaStage = mountSeaStage(playerShip.x, playerShip.y, [playerShip, targetShip]);
        await showTitleCard(pursuit.title, 1800);
        await playSeaLeg(
          seaStage,
          playerShip,
          pursuit.course,
          { ship: targetShip, startLead: pursuit.targetLead.start, endLead: pursuit.targetLead.end },
          20,
        );
        if (!skipped) {
          await playDialogList(pursuit.boardingDialog);
        }
        if (!skipped) {
          if (ctx.ui?.stage?.hasActiveTitleScreen?.()) await ctx.ui.stage.fadeOutTitleScreen();
          document.querySelectorAll(".uw2-title-screen").forEach(el => el.remove());
          delete document.body.dataset.uw2TitleActive;
          setDialogCardVisible(dialogCard, false);
          root.style.display = "none";
          window.removeEventListener("keydown", onGlobalKey, true);
          let duelHp = 100;
          try {
            duelHp = await duelFromGaidenIntro(ctx);
          } finally {
            window.addEventListener("keydown", onGlobalKey, true);
            root.style.display = "flex";
          }
          const wonDuel = isGaidenIntroDuelWin(duelHp);
          writeStoryValue(ctx.state.session.runtime.story.hero, "salvador.tributePayment", wonDuel ? 1 : 0);
          await playDialogList(wonDuel ? pursuit.postDuelDialog : (pursuit.defeatPostDuelDialog ?? pursuit.postDuelDialog));
          await playDialogList(pursuit.yorkDialog);
        }
      }
    }
  } finally {
    stopActiveStages();
    window.removeEventListener("keydown", onGlobalKey, true);
    root.remove();
  }
}
