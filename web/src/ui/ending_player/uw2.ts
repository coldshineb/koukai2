// ui/ending_player/uw2.ts — 本篇结局演出
import { loadJSON } from "../../platform/assets.ts";
import { type Uw2EndingInputParams, decodeUw2EndingParams, type Uw2EndingScriptsJson, preloadImage, applyTemplate } from "./script.ts";
import { EndingController, runDialogueSequence } from "./controller.ts";

export async function playUw2Ending(
  ctx: any,
  rawParams: Uw2EndingInputParams,
): Promise<{ exit: "check" | "end" }> {
  const ui = ctx.ui;
  ui?.stage?.hideAllHuds?.();
  const decoded = decodeUw2EndingParams(rawParams);
  if (!decoded.valid) return { exit: "check" };

  const assetsBase = String(ctx.ASSETS || "./assets").replace(/\/+$/, "");
  const scripts = await loadJSON<Uw2EndingScriptsJson>(`${assetsBase}/data/ending_scripts.json`);
  const art = ctx.art;
  const heroScript = scripts.heroes[decoded.hero] ?? scripts.heroes[0];
  const fullHeroName = `${decoded.givenName}·${decoded.familyName}`;

  const resolveSpeaker = (face: number): { name: string; portraitUrl: string | null } => {
    const entry = scripts.speakers[face];
    const rawName = entry?.name ?? fullHeroName;
    const name = rawName === "{hero}" ? fullHeroName : rawName;
    const pId = entry?.portrait ?? decoded.hero;
    return { name, portraitUrl: art?.portraitUrl?.(pId) ?? null };
  };

  const ctrl = new EndingController(ctx);

  // 预加载核心高清插画
  const preloadUrls: Array<string | null | undefined> = [
    art?.endingUrl?.(56),
    art?.endingUrl?.(7),
    art?.endingUrl?.(6),
    art?.endingUrl?.(heroScript.finale.artId),
    heroScript.finale.poseArtId !== null ? art?.endingUrl?.(heroScript.finale.poseArtId) : null,
    art?.endingUrl?.(0),
    art?.endingUrl?.(1),
    art?.endingUrl?.(2),
    art?.endingUrl?.(3),
    art?.endingUrl?.(4),
    art?.endingUrl?.(5),
  ];
  void Promise.all(preloadUrls.map(preloadImage));

  try {
    // ---- Act 1: 序幕对话 + 终幕总结卡 (BGM 1) ----
    ctx.bgm?.playSong?.(1);
    ctx.bgm?.setLoop?.(true);

    const act1 = document.createElement("div");
    act1.className = "uw2-ending-act uw2-ending-act1";
    const bg56 = art?.endingUrl?.(56);
    if (bg56) {
      const bgImg = document.createElement("img");
      bgImg.src = bg56;
      bgImg.className = "uw2-ending-bg-img";
      act1.appendChild(bgImg);
    }
    const talkLayer = document.createElement("div");
    talkLayer.className = "uw2-ending-talk-layer";
    act1.appendChild(talkLayer);
    ctrl.stage.appendChild(act1);
    await ctrl.fadeIn(450);

    if (decoded.isRank9) {
      const monarchFace = decoded.nation + 6;
      const dlgSteps = scripts.rank9.lines.map(line => {
        const face = line.speaker === "monarch" ? monarchFace : decoded.hero;
        const sp = resolveSpeaker(face);
        return {
          pos: line.pos,
          portraitUrl: sp.portraitUrl,
          speaker: sp.name,
          text: applyTemplate(line.text, decoded.givenName, decoded.familyName),
        };
      });
      await runDialogueSequence(ctrl, talkLayer, dlgSteps);
    } else if (heroScript.prologue.length > 0) {
      const dlgSteps = heroScript.prologue.map(line => {
        if (line.kind === "close") return { closeAll: true, portraitUrl: null, speaker: "", text: "" };
        const sp = resolveSpeaker(line.speakerId);
        return {
          pos: line.position,
          portraitUrl: sp.portraitUrl,
          speaker: sp.name,
          text: applyTemplate(line.text, decoded.givenName, decoded.familyName),
        };
      });
      await runDialogueSequence(ctrl, talkLayer, dlgSteps);
    }

    if (!ctrl.isAborted) {
      const finPic = (decoded.isRank9 ? heroScript.summary.rank9Art : undefined) ?? heroScript.summary.art;
      const finUrl = art?.eventUrl?.(finPic.eventPack, finPic.picId) ?? null;
      const finText = applyTemplate(
        decoded.isRank9 ? scripts.rank9.finalText : heroScript.summary.text,
        decoded.givenName,
        decoded.familyName,
      );
      const summaryCard = document.createElement("div");
      summaryCard.className = "uw2-card uw2-ending-summary-card";
      if (finUrl) {
        const artBox = document.createElement("div");
        artBox.className = "uw2-ending-summary-art";
        const img = document.createElement("img");
        img.src = finUrl;
        img.alt = "";
        artBox.appendChild(img);
        summaryCard.appendChild(artBox);
      }
      const sumText = document.createElement("div");
      sumText.className = "uw2-ending-summary-text";
      sumText.textContent = finText;
      const sumPrompt = document.createElement("span");
      sumPrompt.className = "uw2-ending-prompt";
      sumPrompt.textContent = "▼";
      summaryCard.append(sumText, sumPrompt);
      talkLayer.appendChild(summaryCard);
      await ctrl.waitAdvance();
    }

    if (ctrl.isAborted) return { exit: "end" };
    ctx.bgm?.fadeOut?.();
    await ctrl.fadeOut(500);
    ctrl.stage.innerHTML = "";

    // ---- Act 2: 航海日志 5 幕回忆杀 (仅剧本结局, BGM 2) ----
    ctx.bgm?.playSong?.(2);
    ctx.bgm?.setLoop?.(true);

    if (!decoded.isRank9) {
      const act2 = document.createElement("div");
      act2.className = "uw2-ending-act uw2-ending-act2";
      const bg07 = art?.endingUrl?.(7);
      if (bg07) {
        const bgImg = document.createElement("img");
        bgImg.src = bg07;
        bgImg.className = "uw2-ending-bg-img uw2-ending-bg-dim";
        act2.appendChild(bgImg);
      }
      const lantern = document.createElement("div");
      lantern.className = "uw2-ending-lantern-glow";
      act2.appendChild(lantern);

      const fbGrid = document.createElement("div");
      fbGrid.className = "uw2-ending-fb-grid";

      const artFrame = document.createElement("div");
      artFrame.className = "uw2-card uw2-ending-fb-art";
      const artImg = document.createElement("img");
      artImg.className = "uw2-ending-fb-img";
      artFrame.appendChild(artImg);

      const textPanel = document.createElement("div");
      textPanel.className = "uw2-card uw2-ending-fb-text";
      const textBody = document.createElement("div");
      textBody.className = "uw2-ending-fb-lines";
      const fbPrompt = document.createElement("span");
      fbPrompt.className = "uw2-ending-prompt";
      fbPrompt.textContent = "▼";
      textPanel.append(textBody, fbPrompt);

      fbGrid.append(artFrame, textPanel);
      act2.appendChild(fbGrid);
      ctrl.stage.appendChild(act2);
      await ctrl.fadeIn(500);

      for (const seg of heroScript.flashbacks) {
        if (ctrl.isAborted) break;
        const evUrl = art?.eventUrl?.(seg.eventPack, seg.picId) ?? null;
        if (evUrl) {
          artImg.src = evUrl;
          artFrame.classList.remove("reveal");
          void artFrame.offsetWidth;
          artFrame.classList.add("reveal");
        }
        const fullText = seg.lines.join("\n");
        textBody.textContent = "";
        fbPrompt.style.opacity = "0";
        let charIdx = 0;
        const msPerChar = 48;
        let accum = 0;
        let clickedEarly = false;
        const earlyPromise = ctrl.waitAdvance().then(r => {
          if (r === "next") clickedEarly = true;
        });
        await ctrl.runRaf(dt => {
          if (clickedEarly) return false;
          accum += dt;
          while (accum >= msPerChar && charIdx < fullText.length) {
            accum -= msPerChar;
            charIdx++;
          }
          textBody.textContent = fullText.slice(0, charIdx);
          return charIdx < fullText.length;
        });
        void earlyPromise;
        textBody.textContent = fullText;
        fbPrompt.style.opacity = "1";
        if (!ctrl.isAborted && !clickedEarly) {
          await ctrl.waitAdvance(2400);
        }
      }

      if (ctrl.isAborted) return { exit: "end" };
      await ctrl.fadeOut(480);
      ctrl.stage.innerHTML = "";
    }

    // ---- Act 3: 主角终幕图 + 时代剪影 + 17 行历史结语滚动 + Fin ----
    const act3 = document.createElement("div");
    act3.className = "uw2-ending-act uw2-ending-act3";

    const leftPane = document.createElement("div");
    leftPane.className = "uw2-ending-finale-left";
    const heroCard = document.createElement("div");
    heroCard.className = "uw2-card uw2-ending-hero-frame" + (decoded.hero === 3 ? " portrait-tall" : "");
    const heroImgA = document.createElement("img");
    heroImgA.className = "uw2-ending-hero-img";
    heroImgA.src = art?.endingUrl?.(heroScript.finale.artId) ?? "";
    const heroImgB = document.createElement("img");
    heroImgB.className = "uw2-ending-hero-img overlay";
    if (heroScript.finale.poseArtId !== null) {
      heroImgB.src = art?.endingUrl?.(heroScript.finale.poseArtId) ?? "";
    }
    heroCard.append(heroImgA, heroImgB);
    leftPane.appendChild(heroCard);

    const rightPane = document.createElement("div");
    rightPane.className = "uw2-ending-finale-right";

    const vigCard = document.createElement("div");
    vigCard.className = "uw2-card uw2-ending-vignette-frame";
    const vigImgA = document.createElement("img");
    vigImgA.className = "uw2-ending-vig-img";
    vigImgA.src = art?.endingUrl?.(0) ?? "";
    const vigImgB = document.createElement("img");
    vigImgB.className = "uw2-ending-vig-img overlay";
    vigCard.append(vigImgA, vigImgB);

    const scrollBox = document.createElement("div");
    scrollBox.className = "uw2-ending-epilogue-viewport";
    const scrollTrack = document.createElement("div");
    scrollTrack.className = "uw2-ending-epilogue-track";
    for (const line of scripts.epilogueLines) {
      const p = document.createElement("div");
      p.className = "uw2-ending-epilogue-line";
      p.textContent = line;
      scrollTrack.appendChild(p);
    }
    scrollBox.appendChild(scrollTrack);

    const finOverlay = document.createElement("div");
    finOverlay.className = "uw2-ending-fin-wrap";
    finOverlay.innerHTML = `<img class="uw2-ending-fin-svg" src="${assetsBase}/art/ending/end_fin.svg" alt="Fin" />`;

    rightPane.append(vigCard, scrollBox, finOverlay);
    act3.append(leftPane, rightPane);
    ctrl.stage.appendChild(act3);

    await ctrl.fadeIn(500);

    // 滚动 17 行历史结语，同时同步交叉淡入 end_00..end_05 时代剪影
    const viewH = Math.max(180, scrollBox.clientHeight || 220);
    const totalH = Math.max(400, scrollTrack.scrollHeight || 560);
    const startY = viewH;
    const endY = -totalH - 20;
    const scrollPxPerSec = 26;
    let curY = startY;
    let curVigIdx = 0;

    await ctrl.runRaf(dt => {
      curY -= (scrollPxPerSec * dt) / 1000;
      scrollTrack.style.transform = `translate3d(0, ${curY.toFixed(1)}px, 0)`;
      const progress = Math.max(0, Math.min(1, (startY - curY) / (startY - endY)));
      const targetVig = Math.min(5, Math.floor(progress * 6));
      if (targetVig !== curVigIdx) {
        curVigIdx = targetVig;
        const nextUrl = art?.endingUrl?.(curVigIdx);
        if (nextUrl) {
          vigImgB.src = nextUrl;
          vigImgB.style.opacity = "1";
          setTimeout(() => {
            if (!ctrl.isAborted) {
              vigImgA.src = nextUrl;
              vigImgB.style.opacity = "0";
            }
          }, 550);
        }
      }
      return curY > endY;
    });

    if (ctrl.isAborted) return { exit: "end" };

    // 主角终幕差分切换（闭眼微笑/合上日记）+ 时代图切至合上的航海日志 end_06 + Fin 浮现
    if (heroScript.finale.poseArtId !== null) {
      heroImgB.style.opacity = "1";
    } else {
      heroCard.classList.add("glow-swell");
    }
    const end06 = art?.endingUrl?.(6);
    if (end06) {
      vigImgB.src = end06;
      vigImgB.style.opacity = "1";
    }
    await ctrl.sleep(700);
    finOverlay.classList.add("visible");
    await ctrl.waitAdvance(4200);

    if (ctrl.isAborted) return { exit: "end" };
    ctx.bgm?.fadeOut?.();
    await ctrl.fadeOut(750);
    ctrl.stage.innerHTML = "";

    // ---- Act 4: KOEI 徽章落幕 ----
    const act4 = document.createElement("div");
    act4.className = "uw2-ending-act uw2-ending-act4";
    const koeiSvgUrl = `${assetsBase}/art/opening/s00_koei.svg`;
    const copySvgUrl = `${assetsBase}/art/ending/end_copyright.svg`;
    act4.innerHTML =
      `<img class="uw2-ending-koei-logo" src="${koeiSvgUrl}" alt="KOEI" />` +
      `<img class="uw2-ending-copyright-svg" src="${copySvgUrl}" alt="© 1994 KOEI Corporation" />`;
    ctrl.stage.appendChild(act4);
    await ctrl.fadeIn(650);
    await ctrl.waitAdvance(6000);
    await ctrl.fadeOut(500);
    return { exit: "end" };
  } finally {
    ctrl.destroy();
  }
}
