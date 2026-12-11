// ui/ending_player.ts — 本篇与外传的全屏结局播放器
// 拆分说明：部分函数已移到 ui/ending_player/*.ts，这里重新导出原有的对外名字。
import { loadJSON } from "../platform/assets.ts";
import { showGaidenBadEndingCard, type GaidenEndingData, type GaidenEndingStep } from "../game/gaiden_ending.ts";
import { cleanText } from "../text/text_util.ts";
import { EndingController, runDialogueSequence } from "./ending_player/controller.ts";
import { applyTemplate, preloadImage } from "./ending_player/script.ts";
export { decodeUw2EndingParams } from "./ending_player/script.ts";
export type { Uw2EndingScriptDialogue, Uw2EndingFlashback, Uw2EndingHeroScript, Uw2EndingScriptsJson, DecodedUw2EndingParams, Uw2EndingInputParams } from "./ending_player/script.ts";
export { playUw2Ending } from "./ending_player/uw2.ts";

export async function playGaidenEnding(
  ctx: any,
  code: number | string,
  heroId = ctx.state?.model?.globals?.hero ?? 0,
): Promise<void> {
  const isVictory = code === 1 || code === 2;
  if (!isVictory) {
    await showGaidenBadEndingCard(ctx, String(code), heroId);
    return;
  }

  const ui = ctx.ui;
  ui?.stage?.hideAllHuds?.();

  const assetsBase = String(ctx.ASSETS || "./assets").replace(/\/+$/, "");
  const ed: GaidenEndingData | undefined = ctx.gaidenAssets?.endingData ??
    (await loadJSON<GaidenEndingData>(`${assetsBase}/gaiden/data/ending_data.json`).catch(() => undefined));
  const art = ctx.art;
  const m = ctx.state?.model;
  const fbGiven = heroId === 0 ? "米兰达" : "萨尔瓦多";
  const fbFamily = heroId === 0 ? "贝尔蒂" : "雷斯";
  let given = fbGiven;
  let family = fbFamily;
  if (m) {
    const p = m.heroPerson();
    given = cleanText(p.givenName) || fbGiven;
    family = cleanText(p.familyName) || fbFamily;
  }

  const ctrl = new EndingController(ctx);
  const portrait = (id: number) => art?.portraitUrl?.(id) ?? art?.gaidenPortraitUrl?.(id) ?? null;
  const dialogue = (steps: GaidenEndingStep[] = []) => steps.map(step => step.kind === "close"
    ? { portraitUrl: null, speaker: "", text: "", closeAll: true }
    : { pos: step.position, portraitUrl: portrait(step.portrait), speaker: step.speaker, text: applyTemplate(step.text, given, family) });

  try {
    if (heroId === 0) {
      // ---- 米兰达结局 ----
      const home = ed?.miranda.home;
      const letter = ed?.miranda.letter;
      const location = home?.location ?? "热那亚的家";
      const letterLines = letter?.lines ?? [];
      const homeDialog: GaidenEndingStep[] = home?.dialog ?? [
        { kind: "line", position: "bottom", speaker: "托尼", portrait: 132, text: "大叔、大婶，\n我回来了！" },
        { kind: "line", position: "top", speaker: "弗里奥", portrait: 152, text: "托尼，好久不见了，\n{given}在哪儿？" },
        { kind: "line", position: "bottom", speaker: "托尼", portrait: 132, text: "这是{given}的信，\n她让我带来的。" },
      ];

      // 1. 黑丝绒地点标题卡
      const locCard = document.createElement("div");
      locCard.className = "uw2-ending-act uw2-ending-loc-card";
      const locTitle = document.createElement("div");
      locTitle.className = "uw2-ending-loc-title";
      locTitle.textContent = location;
      locCard.appendChild(locTitle);
      ctrl.stage.appendChild(locCard);
      await ctrl.fadeIn(450);
      await ctrl.waitAdvance(1650);
      if (ctrl.isAborted) return;
      await ctrl.fadeOut(420);
      ctrl.stage.innerHTML = "";

      // 2. 热那亚之家双对话
      ctx.bgm?.playGaidenSong?.(11);
      const genoaAct = document.createElement("div");
      genoaAct.className = "uw2-ending-act";
      const genoaBg = art?.backgroundUrl?.(home?.background ?? "ending_genoa_home");
      if (genoaBg) {
        const bgImg = document.createElement("img");
        bgImg.src = genoaBg;
        bgImg.className = "uw2-ending-bg-img";
        genoaAct.appendChild(bgImg);
      }
      const talkLayer = document.createElement("div");
      talkLayer.className = "uw2-ending-talk-layer";
      genoaAct.appendChild(talkLayer);
      ctrl.stage.appendChild(genoaAct);
      await ctrl.fadeIn(450);

      await runDialogueSequence(ctrl, talkLayer, dialogue(homeDialog));

      if (ctrl.isAborted) return;
      await ctrl.fadeOut(450);
      ctrl.stage.innerHTML = "";

      // 3. 米兰达书信剧场 (event_08 -> 第26行切换 event_09)
      const letterAct = document.createElement("div");
      letterAct.className = "uw2-ending-act uw2-ending-letter-act";
      const ev8Url = art?.eventUrl?.(0, letter?.eventArt ?? 8) ?? "";
      const ev9Url = art?.eventUrl?.(0, letter?.changeArt.eventArt ?? 9) ?? "";
      void preloadImage(ev9Url);

      const letterArtFrame = document.createElement("div");
      letterArtFrame.className = "uw2-card uw2-ending-letter-art";
      const letterImgA = document.createElement("img");
      letterImgA.src = ev8Url;
      const letterImgB = document.createElement("img");
      letterImgB.className = "overlay";
      letterImgB.src = ev9Url;
      letterArtFrame.append(letterImgA, letterImgB);

      const letterViewport = document.createElement("div");
      letterViewport.className = "uw2-ending-letter-viewport";
      const letterTrack = document.createElement("div");
      letterTrack.className = "uw2-ending-letter-track";
      for (const line of letterLines) {
        const div = document.createElement("div");
        div.className = "uw2-ending-letter-line" + (line.trim() === "" ? " blank" : "");
        div.textContent = line || " ";
        letterTrack.appendChild(div);
      }
      letterViewport.appendChild(letterTrack);
      letterAct.append(letterArtFrame, letterViewport);
      ctrl.stage.appendChild(letterAct);
      await ctrl.fadeIn(450);

      const vH = Math.max(180, letterViewport.clientHeight || 220);
      const tH = Math.max(700, letterTrack.scrollHeight || 1100);
      const sY = vH;
      const eY = -tH - 20;
      const pxPerSec = 28;
      let yPos = sY;
      let swapped = false;

      // 原版：信的最后一句话出现后几秒就跳出「我！！」，不必等整封信滚出屏幕。
      // 末行完全进入视窗后计时 REPLY_DELAY_MS，到点即在信继续滚动的同时叠出对话。
      const REPLY_DELAY_MS = 2500;
      const lastTextLine = Array.from(letterTrack.children)
        .reverse()
        .find(el => (el.textContent ?? "").trim() !== "") as HTMLElement | undefined;
      const lastLineBottom = lastTextLine ? lastTextLine.offsetTop + lastTextLine.offsetHeight : tH;
      let sinceLastLine = -1;
      let replyPromise: Promise<void> | null = null;
      let replyDone = false;
      const startReply = () => {
        const punchLayer = document.createElement("div");
        punchLayer.className = "uw2-ending-talk-layer";
        letterAct.appendChild(punchLayer);
        replyPromise = runDialogueSequence(ctrl, punchLayer, [
          {
            pos: "bottom",
            portraitUrl: portrait(letter?.reply.portrait ?? 130),
            speaker: given,
            text: letter?.reply.text ?? "我！！",
          },
        ]).then(() => { replyDone = true; });
      };

      await ctrl.runRaf(dt => {
        yPos -= (pxPerSec * dt) / 1000;
        letterTrack.style.transform = `translate3d(0, ${yPos.toFixed(1)}px, 0)`;
        const progress = (sY - yPos) / (sY - eY);
        if (!swapped && progress >= (letter?.changeArt.afterLine ?? 26) / Math.max(1, letterLines.length)) {
          swapped = true;
          letterImgB.style.opacity = "1";
        }
        if (!replyPromise && yPos + lastLineBottom <= vH * 0.88) {
          sinceLastLine = Math.max(0, sinceLastLine) + dt;
          if (sinceLastLine >= REPLY_DELAY_MS) startReply();
        }
        return yPos > eY && !replyDone;
      });

      if (ctrl.isAborted) return;

      // 4. 米兰达跳出喊「我！！」（极端情况下信已滚完才到点则此处补上）
      if (!replyPromise) startReply();
      await replyPromise;
      if (ctrl.isAborted) return;
      await ctrl.fadeOut(500);
      ctrl.stage.innerHTML = "";
    } else {
      // ---- 萨尔瓦多结局 ----
      const salvador = ed?.salvador;
      const location = salvador?.tavern.location ?? "在休达酒馆";

      // 1. 地点标题卡
      const locCard = document.createElement("div");
      locCard.className = "uw2-ending-act uw2-ending-loc-card";
      const locTitle2 = document.createElement("div");
      locTitle2.className = "uw2-ending-loc-title";
      locTitle2.textContent = location;
      locCard.appendChild(locTitle2);
      ctrl.stage.appendChild(locCard);
      await ctrl.fadeIn(450);
      await ctrl.waitAdvance(1650);
      if (ctrl.isAborted) return;
      await ctrl.fadeOut(420);
      ctrl.stage.innerHTML = "";

      // 2. 休达酒馆场景
      ctx.bgm?.playGaidenSong?.(11);
      const tavernAct = document.createElement("div");
      tavernAct.className = "uw2-ending-act";
      const tavernBg = art?.backgroundUrl?.(salvador?.tavern.background ?? "ending_ceuta_tavern");
      if (tavernBg) {
        const bgImg = document.createElement("img");
        bgImg.src = tavernBg;
        bgImg.className = "uw2-ending-bg-img";
        tavernAct.appendChild(bgImg);
      }

      const layout = document.createElement("div");
      layout.className = "uw2-ending-salvador-layout";
      const talkCol = document.createElement("div");
      talkCol.className = "uw2-ending-salvador-talk";
      const posterCol = document.createElement("div");
      posterCol.className = "uw2-card uw2-ending-salvador-poster";
      posterCol.style.opacity = "0";

      const ev10Url = art?.eventUrl?.(0, salvador?.wantedPoster.eventArt ?? 10) ?? "";
      const ev11Url = art?.eventUrl?.(0, salvador?.posterCloseUp.eventArt ?? 11) ?? "";
      void preloadImage(ev10Url);
      void preloadImage(ev11Url);
      const posterImgA = document.createElement("img");
      posterImgA.src = ev10Url;
      const posterImgB = document.createElement("img");
      posterImgB.className = "overlay";
      posterImgB.src = ev11Url;
      posterCol.append(posterImgA, posterImgB);

      layout.append(talkCol, posterCol);
      tavernAct.appendChild(layout);
      ctrl.stage.appendChild(tavernAct);
      await ctrl.fadeIn(450);

      if (Number(code) === 2) {
        await runDialogueSequence(ctrl, talkCol, dialogue(salvador?.tavernIntroduction));
      }

      if (ctrl.isAborted) return;

      // 3. 右侧贴出通缉令 event_10 + 14 句对话
      posterCol.style.opacity = "1";
      await ctrl.sleep(500);

      await runDialogueSequence(ctrl, talkCol, dialogue(salvador?.wantedPoster.dialog));

      if (ctrl.isAborted) return;

      // 4. 通缉令特写 event_11 + 最后 2 句
      posterImgB.style.opacity = "1";
      await ctrl.sleep(550);
      await runDialogueSequence(ctrl, talkCol, dialogue(salvador?.posterCloseUp.dialog));

      if (ctrl.isAborted) return;
      await ctrl.fadeOut(500);
      ctrl.stage.innerHTML = "";
    }

    // ---- 终幕 KOEI 外传矢量徽章 ----
    ctx.bgm?.fadeOut?.();
    const logoAct = document.createElement("div");
    logoAct.className = "uw2-ending-act uw2-ending-act4-gaiden";
    const gdLogoUrl = `${assetsBase}/art/gaiden/backgrounds/end_logo.svg`;
    logoAct.innerHTML = `<img class="uw2-ending-gaiden-koei-svg" src="${gdLogoUrl}" alt="©1997,1999 KOEI CO.,LTD." />`;
    ctrl.stage.appendChild(logoAct);
    await ctrl.fadeIn(550);
    await ctrl.waitAdvance(6000);
    await ctrl.fadeOut(500);
  } finally {
    ctrl.destroy();
  }
}
