// ui/modern/hd_ending_player.ts — 本篇与外传全屏高清结局播放器（彻底取代 DOS 640×400 16 色帧缓冲模拟）
import { loadJSON } from "../../core/assets.ts";
import { showGaidenBadEndingCard } from "../../game/gaiden_ending.ts";
import { decodeCleanCstr, toSimp } from "../text_util.ts";

export interface Uw2EndingScriptDialogue {
  pos?: "top" | "bottom";
  face?: number;
  text?: string;
  closeAll?: boolean;
}

export interface Uw2EndingFlashback {
  eventPack: number;
  picId: number;
  lines: string[];
}

export interface Uw2EndingHeroScript {
  prologueLines: Uw2EndingScriptDialogue[];
  finalPic: { eventPack: number; picId: number };
  finalText: string;
  rank9FinalPic: { eventPack: number; picId: number };
  flashbacks: Uw2EndingFlashback[];
  finalePic: number;
  finalePosePic: number | null;
}

export interface Uw2EndingScriptsJson {
  format: string;
  faceToPortrait: number[];
  faceNames: string[];
  heroes: Uw2EndingHeroScript[];
  rank9: {
    lines: Array<{ pos: "top" | "bottom"; speaker: "monarch" | "hero"; text: string }>;
    finalText: string;
  };
  epilogueLines: string[];
}

export interface DecodedUw2EndingParams {
  hero: number;
  isRank9: boolean;
  nation: number;
  givenName: string;
  familyName: string;
  valid: boolean;
}

export type Uw2EndingInputParams =
  | { v3?: number; v4?: number; v5?: number; name?: Uint8Array }
  | {
      hero: number;
      isRank9?: boolean;
      nation?: number;
      givenName?: string;
      familyName?: string;
    };

const DEFAULT_HERO_NAMES: ReadonlyArray<{ given: string; family: string }> = [
  { given: "约翰", family: "法雷尔" },
  { given: "卡特琳娜", family: "艾兰茨" },
  { given: "奥托", family: "斯宾诺拉" },
  { given: "恩斯特", family: "洛佩斯" },
  { given: "皮耶德", family: "康迪" },
  { given: "阿兰", family: "维斯特" },
];

function decodeCstrPair(codec: any, nameBytes: Uint8Array | undefined, hero: number): { given: string; family: string } {
  const fb = DEFAULT_HERO_NAMES[hero] ?? DEFAULT_HERO_NAMES[0];
  if (!nameBytes || !nameBytes.length) return fb;
  const sp = nameBytes.indexOf(0x20);
  if (sp < 0) {
    const g = codec ? toSimp(decodeCleanCstr(codec, nameBytes)) : "";
    return { given: g || fb.given, family: fb.family };
  }
  const gBytes = nameBytes.subarray(0, sp);
  const fBytes = nameBytes.subarray(sp + 1);
  const g = codec ? toSimp(decodeCleanCstr(codec, gBytes)) : "";
  const f = codec ? toSimp(decodeCleanCstr(codec, fBytes)) : "";
  return { given: g || fb.given, family: f || fb.family };
}

export function decodeUw2EndingParams(params: Uw2EndingInputParams, codec?: any): DecodedUw2EndingParams {
  if ("hero" in params && typeof params.hero === "number") {
    const hero = Math.max(0, Math.min(5, params.hero));
    const fb = DEFAULT_HERO_NAMES[hero] ?? DEFAULT_HERO_NAMES[0];
    return {
      hero,
      isRank9: Boolean(params.isRank9),
      nation: params.nation ?? 0,
      givenName: params.givenName ?? fb.given,
      familyName: params.familyName ?? fb.family,
      valid: true,
    };
  }

  const legacy = params as { v3?: number; v4?: number; v5?: number; name?: Uint8Array };
  let v3 = legacy.v3 ?? 0;
  const v4 = legacy.v4 ?? 0;
  const chk = (legacy.v5 ?? 0) & 0xffff;
  let ax = (chk - 0x1465) & 0xffff;
  if (!(ax & 0x7f) && (ax >>= 6) <= 0x0e) {
    const c = [2, 3, 0, 1, -1, -1, 4, 5][ax >> 1];
    if (c >= 0) v3 = c;
  }
  for (const [k, nat, v] of [
    [0x9565, 0, 0x100],
    [0x95e4, 1, 0x101],
    [0x9466, 3, 0x102],
    [0x94e0, 5, 0x103],
    [0x9761, 4, 0x104],
    [0x97e7, 2, 0x105],
  ] as const) {
    if (chk === k && v4 === nat) v3 = v;
  }
  const valid = ((((v3 << 7) | v4) ^ 0x1565) & 0xffff) === chk;
  const isRank9 = (v3 & 0x100) !== 0;
  const hero = Math.max(0, Math.min(5, v3 & 0x0f));
  const { given, family } = decodeCstrPair(codec, legacy.name, hero);
  return {
    hero,
    isRank9,
    nation: Math.max(0, Math.min(5, v4 & 0x0f)),
    givenName: given,
    familyName: family,
    valid,
  };
}

function applyTemplate(tpl: string, given: string, family: string): string {
  return (tpl ?? "").replace(/\{(given|family)\}/g, (_, field) => field === "given" ? given : family);
}

function preloadImage(url: string | null | undefined): Promise<HTMLImageElement | null> {
  if (!url || typeof Image === "undefined") return Promise.resolve(null);
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

class HdEndingController {
  readonly wrap: HTMLDivElement;
  readonly stage: HTMLDivElement;
  readonly skipBtn: HTMLButtonElement;
  private aborted = false;
  private fastHeld = false;
  private waiterResolve: ((reason: "next" | "skip") => void) | null = null;
  private rafIds = new Set<number>();
  private timerIds = new Set<ReturnType<typeof setTimeout>>();

  private onKeyDownBound: (e: KeyboardEvent) => void;
  private onKeyUpBound: (e: KeyboardEvent) => void;
  private onPointerDownBound: (e: PointerEvent) => void;
  private onPointerUpBound: () => void;

  constructor(private readonly ctx: any) {
    this.wrap = document.createElement("div");
    this.wrap.className = "uw2-hd-ending";
    this.wrap.tabIndex = -1;

    this.stage = document.createElement("div");
    this.stage.className = "uw2-hd-ending-stage";

    this.skipBtn = document.createElement("button");
    this.skipBtn.type = "button";
    this.skipBtn.className = "uw2-btn uw2-ending-skip-btn";
    this.skipBtn.textContent = "跳过 [Esc]";

    this.wrap.append(this.stage, this.skipBtn);
    document.body.appendChild(this.wrap);

    this.onKeyDownBound = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        this.skip();
        return;
      }
      if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown" || e.key === "ArrowRight") {
        e.preventDefault();
        e.stopImmediatePropagation();
        this.fastHeld = true;
        this.advance();
      }
    };
    this.onKeyUpBound = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown" || e.key === "ArrowRight") {
        this.fastHeld = false;
      }
    };
    this.onPointerDownBound = (e: PointerEvent) => {
      if (e.target === this.skipBtn || this.skipBtn.contains(e.target as Node)) return;
      this.fastHeld = true;
      this.advance();
    };
    this.onPointerUpBound = () => {
      this.fastHeld = false;
    };

    this.skipBtn.addEventListener("click", () => this.skip());
    window.addEventListener("keydown", this.onKeyDownBound, true);
    window.addEventListener("keyup", this.onKeyUpBound, true);
    this.wrap.addEventListener("pointerdown", this.onPointerDownBound);
    window.addEventListener("pointerup", this.onPointerUpBound);
  }

  get isAborted(): boolean {
    return this.aborted;
  }

  get isFast(): boolean {
    return this.fastHeld;
  }

  skip(): void {
    if (this.aborted) return;
    this.aborted = true;
    this.resolveWaiter("skip");
  }

  advance(): void {
    this.resolveWaiter("next");
  }

  private resolveWaiter(reason: "next" | "skip"): void {
    const fn = this.waiterResolve;
    if (fn) {
      this.waiterResolve = null;
      fn(reason);
    }
  }

  sleep(ms: number): Promise<void> {
    if (this.aborted || ms <= 0) return Promise.resolve();
    return new Promise(resolve => {
      const id = setTimeout(() => {
        this.timerIds.delete(id);
        resolve();
      }, ms);
      this.timerIds.add(id);
    });
  }

  waitAdvance(autoMs = 0): Promise<"next" | "skip"> {
    if (this.aborted) return Promise.resolve("skip");
    return new Promise(resolve => {
      let tid: ReturnType<typeof setTimeout> | null = null;
      const done = (r: "next" | "skip") => {
        if (tid !== null) {
          clearTimeout(tid);
          this.timerIds.delete(tid);
          tid = null;
        }
        this.waiterResolve = null;
        resolve(r);
      };
      this.waiterResolve = done;
      if (autoMs > 0) {
        tid = setTimeout(() => done("next"), autoMs);
        this.timerIds.add(tid);
      }
    });
  }

  runRaf(step: (dtMs: number, elapsedMs: number) => boolean | void): Promise<void> {
    if (this.aborted) return Promise.resolve();
    const raf = typeof requestAnimationFrame === "function"
      ? requestAnimationFrame
      : (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 16) as unknown as number;
    return new Promise(resolve => {
      let last = performance.now();
      let elapsed = 0;
      const tick = (now: number) => {
        this.rafIds.delete(id);
        if (this.aborted) {
          resolve();
          return;
        }
        const rawDt = Math.min(64, Math.max(0, now - last));
        last = now;
        const dt = rawDt * (this.fastHeld ? 3 : 1);
        elapsed += dt;
        const cont = step(dt, elapsed);
        if (cont === false) {
          resolve();
          return;
        }
        id = raf(tick);
        this.rafIds.add(id);
      };
      let id = raf(tick);
      this.rafIds.add(id);
    });
  }

  async fadeOut(ms = 420): Promise<void> {
    this.stage.style.transition = `opacity ${ms}ms ease`;
    this.stage.style.opacity = "0";
    await this.sleep(ms);
  }

  async fadeIn(ms = 420): Promise<void> {
    this.stage.style.transition = `opacity ${ms}ms ease`;
    void this.stage.offsetWidth;
    this.stage.style.opacity = "1";
    await this.sleep(ms);
  }

  destroy(): void {
    this.aborted = true;
    this.resolveWaiter("skip");
    const caf = typeof cancelAnimationFrame === "function" ? cancelAnimationFrame : (id: number) => clearTimeout(id);
    for (const id of this.rafIds) caf(id);
    this.rafIds.clear();
    for (const id of this.timerIds) clearTimeout(id);
    this.timerIds.clear();
    window.removeEventListener("keydown", this.onKeyDownBound, true);
    window.removeEventListener("keyup", this.onKeyUpBound, true);
    this.wrap.removeEventListener("pointerdown", this.onPointerDownBound);
    window.removeEventListener("pointerup", this.onPointerUpBound);
    this.wrap.remove();
    this.ctx.sys?.flush?.();
  }
}

function buildTalkCard(
  pos: "top" | "bottom",
  portraitUrl: string | null,
  speakerName: string,
  text: string,
): HTMLDivElement {
  const card = document.createElement("div");
  card.className = `uw2-card uw2-ending-talk ${pos}`;

  const port = document.createElement("div");
  port.className = "uw2-ending-talk-port";
  if (portraitUrl) {
    const img = document.createElement("img");
    img.src = portraitUrl;
    img.className = "uw2-portrait-img";
    img.alt = speakerName;
    port.appendChild(img);
  }

  const body = document.createElement("div");
  body.className = "uw2-ending-talk-body";

  const head = document.createElement("div");
  head.className = "uw2-ending-talk-speaker";
  head.textContent = speakerName;

  const msg = document.createElement("div");
  msg.className = "uw2-ending-talk-text";
  msg.textContent = text;

  const prompt = document.createElement("span");
  prompt.className = "uw2-ending-prompt";
  prompt.textContent = "▾";

  body.append(head, msg, prompt);
  card.append(port, body);
  return card;
}

function updateTalkCard(
  card: HTMLDivElement,
  portraitUrl: string | null,
  speakerName: string,
  text: string,
): void {
  const port = card.querySelector(".uw2-ending-talk-port");
  if (port) {
    port.innerHTML = portraitUrl
      ? `<img src="${portraitUrl}" class="uw2-portrait-img" alt="${speakerName}" />`
      : "";
  }
  const head = card.querySelector(".uw2-ending-talk-speaker");
  if (head) head.textContent = speakerName;
  const msg = card.querySelector(".uw2-ending-talk-text");
  if (msg) msg.textContent = text;
}

async function runDialogueSequence(
  ctrl: HdEndingController,
  container: HTMLElement,
  steps: Array<{
    pos?: "top" | "bottom";
    portraitUrl: string | null;
    speaker: string;
    text: string;
    closeAll?: boolean;
  }>,
  autoMs = 0,
): Promise<void> {
  let topCard: HTMLDivElement | null = null;
  let botCard: HTMLDivElement | null = null;

  for (const step of steps) {
    if (ctrl.isAborted) return;
    if (step.closeAll) {
      topCard?.remove();
      botCard?.remove();
      topCard = null;
      botCard = null;
      await ctrl.sleep(220);
      continue;
    }
    const pos = step.pos ?? "bottom";
    if (pos === "top") {
      if (!topCard) {
        topCard = buildTalkCard("top", step.portraitUrl, step.speaker, step.text);
        container.appendChild(topCard);
      } else {
        updateTalkCard(topCard, step.portraitUrl, step.speaker, step.text);
      }
      topCard.classList.add("active");
      topCard.classList.remove("dim");
      botCard?.classList.remove("active");
      botCard?.classList.add("dim");
    } else {
      if (!botCard) {
        botCard = buildTalkCard("bottom", step.portraitUrl, step.speaker, step.text);
        container.appendChild(botCard);
      } else {
        updateTalkCard(botCard, step.portraitUrl, step.speaker, step.text);
      }
      botCard.classList.add("active");
      botCard.classList.remove("dim");
      topCard?.classList.remove("active");
      topCard?.classList.add("dim");
    }
    await ctrl.waitAdvance(autoMs);
  }
  topCard?.remove();
  botCard?.remove();
}

export async function playHdUw2Ending(
  ctx: any,
  rawParams: Uw2EndingInputParams,
): Promise<{ exit: "check" | "end" }> {
  const ui = ctx.ui;
  ui?.stage?.hideAllHuds?.();
  const decoded = decodeUw2EndingParams(rawParams, ctx.codec);
  if (!decoded.valid) return { exit: "check" };

  const assetsBase = String(ctx.ASSETS || "./assets").replace(/\/+$/, "");
  const scripts = await loadJSON<Uw2EndingScriptsJson>(`${assetsBase}/data/ending_scripts.json`);
  const art = ctx.art;
  const heroScript = scripts.heroes[decoded.hero] ?? scripts.heroes[0];
  const fullHeroName = `${decoded.givenName}·${decoded.familyName}`;

  const resolveSpeaker = (face: number): { name: string; portraitUrl: string | null } => {
    const rawName = scripts.faceNames[face] ?? fullHeroName;
    const name = rawName === "{hero}" ? fullHeroName : rawName;
    const pId = scripts.faceToPortrait[face] ?? decoded.hero;
    return { name, portraitUrl: art?.portraitUrl?.(pId, true) ?? null };
  };

  const ctrl = new HdEndingController(ctx);

  // 预加载核心高清插画
  const preloadUrls: Array<string | null | undefined> = [
    art?.endingUrl?.(56),
    art?.endingUrl?.(7),
    art?.endingUrl?.(6),
    art?.endingUrl?.(heroScript.finalePic),
    heroScript.finalePosePic !== null ? art?.endingUrl?.(heroScript.finalePosePic) : null,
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
    } else if (heroScript.prologueLines.length > 0) {
      const dlgSteps = heroScript.prologueLines.map(line => {
        if (line.closeAll) return { closeAll: true, portraitUrl: null, speaker: "", text: "" };
        const sp = resolveSpeaker(line.face ?? 0);
        return {
          pos: line.pos ?? "bottom",
          portraitUrl: sp.portraitUrl,
          speaker: sp.name,
          text: applyTemplate(line.text ?? "", decoded.givenName, decoded.familyName),
        };
      });
      await runDialogueSequence(ctrl, talkLayer, dlgSteps);
    }

    if (!ctrl.isAborted) {
      const finPic = decoded.isRank9 ? heroScript.rank9FinalPic : heroScript.finalPic;
      const finUrl = art?.eventUrl?.(finPic.eventPack, finPic.picId) ?? null;
      const finText = applyTemplate(
        decoded.isRank9 ? scripts.rank9.finalText : heroScript.finalText,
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
      sumPrompt.textContent = "▾";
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
      fbPrompt.textContent = "▾";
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
    heroImgA.src = art?.endingUrl?.(heroScript.finalePic) ?? "";
    const heroImgB = document.createElement("img");
    heroImgB.className = "uw2-ending-hero-img overlay";
    if (heroScript.finalePosePic !== null) {
      heroImgB.src = art?.endingUrl?.(heroScript.finalePosePic) ?? "";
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
    if (heroScript.finalePosePic !== null) {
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

export async function playHdGaidenEnding(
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
  const ed =
    ctx.gaidenAssets?.endingData ??
    (await loadJSON<any>(`${assetsBase}/gaiden/data/ending_data.json`).catch(() => ({})));
  const art = ctx.art;
  const m = ctx.state?.model;
  const fbGiven = heroId === 0 ? "米兰达" : "萨尔瓦多";
  const fbFamily = heroId === 0 ? "贝尔蒂" : "雷斯";
  let given = fbGiven;
  let family = fbFamily;
  if (m && ctx.codec) {
    const p = m.heroPerson();
    given = toSimp(decodeCleanCstr(ctx.codec, p.givenNameBytes)) || fbGiven;
    family = toSimp(decodeCleanCstr(ctx.codec, p.familyNameBytes)) || fbFamily;
  }

  const ctrl = new HdEndingController(ctx);
  const portrait = (id: number) => art?.portraitUrl?.(id, true) ?? art?.gaidenPortraitUrl?.(id) ?? null;

  try {
    if (heroId === 0) {
      // ---- 米兰达结局 ----
      const miranda = ed.miranda ?? {};
      const location: string = miranda.location ?? "热那亚的家";
      const intro: Array<{ speaker?: string; portrait: number; text: string }> = miranda.introDialog ?? [];
      const letterLines: string[] = miranda.letterLines ?? [];
      const punchline: string = miranda.punchline ?? "我！！";
      const fmt = (s: string) => (s ?? "").replace(/%s/g, given);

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
      const genoaBg = art?.backgroundUrl?.("ending_genoa_home");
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

      await runDialogueSequence(ctrl, talkLayer, [
        {
          pos: "bottom",
          portraitUrl: portrait(intro[0]?.portrait ?? 132),
          speaker: intro[0]?.speaker ?? "托尼",
          text: fmt(intro[0]?.text ?? "大叔、大婶，\n我回来了！"),
        },
        {
          pos: "top",
          portraitUrl: portrait(intro[1]?.portrait ?? 152),
          speaker: intro[1]?.speaker ?? "弗里奥",
          text: fmt(intro[1]?.text ?? "托尼，好久不见了，\n%s在哪儿？"),
        },
        {
          pos: "bottom",
          portraitUrl: portrait(intro[0]?.portrait ?? 132),
          speaker: intro[0]?.speaker ?? "托尼",
          text: fmt(intro[2]?.text ?? "这是%s的信，\n她让我带来的。"),
        },
      ]);

      if (ctrl.isAborted) return;
      await ctrl.fadeOut(450);
      ctrl.stage.innerHTML = "";

      // 3. 米兰达书信剧场 (event_08 -> 第26行切换 event_09)
      const letterAct = document.createElement("div");
      letterAct.className = "uw2-ending-act uw2-ending-letter-act";
      const ev8Url = art?.eventUrl?.(0, 8) ?? "";
      const ev9Url = art?.eventUrl?.(0, 9) ?? "";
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

      await ctrl.runRaf(dt => {
        yPos -= (pxPerSec * dt) / 1000;
        letterTrack.style.transform = `translate3d(0, ${yPos.toFixed(1)}px, 0)`;
        const progress = (sY - yPos) / (sY - eY);
        if (!swapped && progress >= 26 / Math.max(1, letterLines.length)) {
          swapped = true;
          letterImgB.style.opacity = "1";
        }
        return yPos > eY;
      });

      if (ctrl.isAborted) return;

      // 4. 米兰达跳出喊「我！！」
      const punchLayer = document.createElement("div");
      punchLayer.className = "uw2-ending-talk-layer";
      letterAct.appendChild(punchLayer);
      await runDialogueSequence(ctrl, punchLayer, [
        {
          pos: "bottom",
          portraitUrl: portrait(130),
          speaker: given,
          text: punchline,
        },
      ]);
      if (ctrl.isAborted) return;
      await ctrl.fadeOut(500);
      ctrl.stage.innerHTML = "";
    } else {
      // ---- 萨尔瓦多结局 ----
      const salvador = ed.salvador ?? {};
      const location: string = salvador.location ?? "在休达酒馆";
      const dlg: Array<{ speaker?: string; portrait: number; text: string }> = salvador.dialog ?? [];
      const fmt = (s: string) => {
        let si = 0;
        return (s ?? "").replace(/%s/g, () => (si++ % 2 === 0 ? given : family));
      };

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
      const tavernBg = art?.backgroundUrl?.("ending_ceuta_tavern");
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

      const ev10Url = art?.eventUrl?.(0, 10) ?? "";
      const ev11Url = art?.eventUrl?.(0, 11) ?? "";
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

      const toStep = (idx: number, pos: "top" | "bottom", closeAll = false) => ({
        pos,
        portraitUrl: portrait(dlg[idx]?.portrait ?? 137),
        speaker: dlg[idx]?.speaker ?? "",
        text: fmt(dlg[idx]?.text ?? ""),
        closeAll,
      });

      if (Number(code) === 2 && dlg.length >= 5) {
        await runDialogueSequence(ctrl, talkCol, [
          toStep(0, "top"),
          toStep(1, "top"),
          toStep(2, "bottom"),
          { portraitUrl: null, speaker: "", text: "", closeAll: true },
          toStep(3, "top"),
          toStep(4, "bottom"),
          { portraitUrl: null, speaker: "", text: "", closeAll: true },
        ]);
      }

      if (ctrl.isAborted) return;

      // 3. 右侧贴出通缉令 event_10 + 14 句对话
      posterCol.style.opacity = "1";
      await ctrl.sleep(500);

      const midSeq: Array<["top" | "bottom", number]> = [
        ["top", 5], ["bottom", 6], ["top", 7], ["bottom", 8], ["top", 9],
        ["bottom", 10], ["top", 11], ["top", 12], ["bottom", 13], ["bottom", 14],
        ["bottom", 15], ["bottom", 16], ["top", 17], ["bottom", 18],
      ];
      await runDialogueSequence(ctrl, talkCol, [
        ...midSeq.map(([p, i]) => toStep(i, p)),
        { portraitUrl: null, speaker: "", text: "", closeAll: true },
      ]);

      if (ctrl.isAborted) return;

      // 4. 通缉令特写 event_11 + 最后 2 句
      posterImgB.style.opacity = "1";
      await ctrl.sleep(550);
      await runDialogueSequence(ctrl, talkCol, [
        toStep(19, "top"),
        toStep(20, "bottom"),
      ]);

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
