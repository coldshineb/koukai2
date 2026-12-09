// core/scenario_host.ts — 阶段 5 现代高清剧情对话宿主 (实现 IScenarioHost)
// 保留原版事件插图 (EVENT*.DAT)、一骑打、音乐与结局，将剧情对话窗口、头像、菜单与是/否改以现代高清羊皮纸卡片呈现。
import type { IScenarioHost, ScenarioWindowDef } from "../ui/dos/protocol.ts";
import { GameConst, ItemFlag } from "../model/flags.ts";
import { WorldConst } from "../model/world_helpers.ts";
import { discardInventorySlot } from "../domain/inventory.ts";
import { GaidenStage, type GaidenStageActor, type GaidenStageCue } from "../game/gaiden_stage.ts";
import { stripEscBytes, toSimp } from "../ui/text_util.ts";
import {
  getBuildingArtUrl,
  getComposedPortraitCached,
  getComposedPortraitSrc,
  isDialogInputCovered,
  runDomMenu,
  runDomYesNo,
  waitDomContinue,
} from "../ui/modal_base.ts";
import { hideDomWorldHud } from "../ui/world_hud.ts";
import { GAIDEN_WAV_SFX_IDS } from "./sfx.ts";
import {
  extractLeadingSpeakerTag,
  getBuildingLabel,
  resolveUnifiedSpeaker,
} from "../ui/speaker_names.ts";

export interface ModernScenarioDeps {
  runDuel: (scenario: any, person: number, duelVar?: number) => Promise<void>;
  triggerEnding: (scene: any, code: number) => Promise<void>;
}

export class ModernScenarioHost implements IScenarioHost {
  readonly c: any;
  readonly root: HTMLElement;
  readonly getScene: () => any;
  readonly deps: ModernScenarioDeps;

  private cardEl: HTMLElement | null = null;
  private speakerEl: HTMLElement | null = null;
  private textEl: HTMLElement | null = null;
  private portraitImg: HTMLImageElement | null = null;
  private cgEl: HTMLElement | null = null;
  private fadeEl: HTMLElement | null = null;
  private stageBgEl: HTMLElement | null = null;
  private captionEl: HTMLElement | null = null;
  private readonly gaidenStage = new GaidenStage();
  private activeFaceId: number | null = null;
  private curWin: ScenarioWindowDef | null = null;
  private buffer = "";
  private pictureDialog: { parent: ScenarioWindowDef | null; text: string } | null = null;
  private readonly windowFaces = new Map<ScenarioWindowDef, number | null>();
  private readonly windowSpeakers = new Map<ScenarioWindowDef, string | null>();
  private readonly composedStyleCache = new Map<number, number>();

  constructor(ctx: any, root: HTMLElement, getScene: () => any, deps: ModernScenarioDeps) {
    this.c = ctx;
    this.root = root;
    this.getScene = getScene;
    this.deps = deps;
  }

  private decodeBytes(bytes: Uint8Array): string {
    if (!this.c?.codec) return "";
    const clean = stripEscBytes(bytes);
    return toSimp(this.c.codec.decode(clean).replace(/\{[0-9A-F]{2}\}/g, "").trim());
  }

  private ensureCard(): void {
    if (this.cardEl) return;
    const card = document.createElement("div");
    card.className = "uw2-card uw2-scenario-card";

    const img = document.createElement("img");
    img.className = "uw2-portrait-canvas";
    img.alt = "";
    img.style.display = "none";

    const body = document.createElement("div");
    body.className = "uw2-scenario-body";

    const speaker = document.createElement("div");
    speaker.className = "uw2-dialog-speaker";
    speaker.style.display = "none";

    const text = document.createElement("div");
    text.className = "uw2-dialog-text";

    body.append(speaker, text);
    card.append(img, body);
    this.root.appendChild(card);

    this.cardEl = card;
    this.speakerEl = speaker;
    this.textEl = text;
    this.portraitImg = img;
  }

  private destroyCg(): void {
    this.cgEl?.remove();
    this.cgEl = null;
  }

  private showCg(url: string): void {
    this.destroyCg();
    const wrap = document.createElement("div");
    wrap.className = "uw2-event-cg-overlay";
    const img = document.createElement("img");
    img.className = "uw2-event-cg-img";
    img.src = url;
    img.alt = "";
    wrap.appendChild(img);
    this.root.appendChild(wrap);
    this.cgEl = wrap;
  }

  private destroyFade(): void {
    this.fadeEl?.remove();
    this.fadeEl = null;
  }

  private destroyStageBg(): void {
    this.stageBgEl?.remove();
    this.stageBgEl = null;
  }

  private mountStageBg(url: string): HTMLElement {
    hideDomWorldHud();
    this.destroyStageBg();
    const bg = document.createElement("div");
    bg.className = "uw2-theater-bg";
    const frame = document.createElement("div");
    frame.className = "uw2-theater-bg-frame";
    const img = document.createElement("img");
    img.className = "uw2-theater-bg-img";
    img.src = url;
    img.alt = "";
    frame.appendChild(img);
    bg.appendChild(frame);
    this.root.appendChild(bg);
    this.stageBgEl = bg;
    return frame;
  }

  private paintGaidenStage(actors: readonly GaidenStageActor[]): void {
    if (this.fadeEl || this.cgEl) return;
    const previous = this.stageBgEl?.querySelector(".uw2-theater-actors");
    if (!actors.length) {
      previous?.remove();
      return;
    }
    const url = this.c.scenarioFallbackArtUrl;
    const frame = this.stageBgEl?.querySelector(".uw2-theater-bg-frame") ?? (url ? this.mountStageBg(url) : null);
    if (!frame) return;
    const layer = previous ?? document.createElement("div");
    if (!previous) {
      layer.className = "uw2-theater-actors";
      layer.setAttribute("aria-hidden", "true");
      frame.appendChild(layer);
    }
    const art = this.c.art;
    const chars = art?.sheet?.("chars");
    const sheetUrl = art?.sheetUrl?.("chars");
    const hero = this.c.state?.model?.globals?.hero ?? 0;
    const disguised = hero === 0 && Boolean((this.c.state?.model?.item(99).kindFlags ?? 0) & ItemFlag.EQUIPPED);
    const nodes = actors.map(actor => {
      const el = document.createElement("div");
      el.className = "uw2-theater-actor";
      el.style.left = `${actor.x * 5}%`;
      el.style.top = `${actor.y * 8}%`;
      // DA identifies Miranda/Salvador as 49/50 in the recorded scene casts
      // (130/131 in a few portrait-based cues). Port movement uses rows 0/1.
      // Keep other actors' named portrait rather than guessing a walk sheet.
      const row = actor.slot === 10 && disguised
        ? 3
        : actor.portrait === 49 || actor.portrait === 130
          ? 0
          : actor.portrait === 50 || actor.portrait === 131
            ? 1
            : actor.slot === 10 && actor.portrait === 255
              ? hero
              : null;
      if (row !== null && sheetUrl && chars?.cols > 1 && chars.rows > 1) {
        el.style.backgroundImage = `url("${sheetUrl}")`;
        el.style.backgroundSize = `${chars.cols * 100}% ${chars.rows * 100}%`;
        el.style.backgroundPosition = `${(actor.direction * 2 + actor.phase) * 100 / (chars.cols - 1)}% ${row * 100 / (chars.rows - 1)}%`;
      } else {
        const portrait = actor.portrait < 255 ? art?.portraitUrl?.(actor.portrait) : null;
        if (!portrait) return null;
        const img = document.createElement("img");
        img.alt = "";
        img.src = portrait;
        el.appendChild(img);
      }
      return el;
    }).filter((el): el is HTMLDivElement => el !== null);
    layer.replaceChildren(...nodes);
  }

  async playGaidenStageCue(cue: GaidenStageCue): Promise<void> {
    const canPresent = !this.fadeEl && !this.cgEl && (this.stageBgEl || this.c.scenarioFallbackArtUrl);
    await this.gaidenStage.run(cue, actors => this.paintGaidenStage(actors), canPresent ? ms => new Promise<void>(r => setTimeout(r, ms)) : async () => {});
  }

  endGaidenStage(): void {
    this.gaidenStage.reset();
    if (this.stageBgEl?.querySelector(".uw2-theater-actors")) this.destroyStageBg();
  }

  private destroyCaption(): void {
    this.captionEl?.remove();
    this.captionEl = null;
  }

  private destroyTheaterLayers(): void {
    this.destroyCg();
    this.destroyCaption();
    this.destroyStageBg();
    this.destroyFade();
  }

  private destroyCard(): void {
    this.cardEl?.remove();
    this.cardEl = null;
    this.speakerEl = null;
    this.textEl = null;
    this.portraitImg = null;
    this.activeFaceId = null;
    this.curWin = null;
    this.buffer = "";
    this.windowFaces.clear();
    this.windowSpeakers.clear();
  }

  private ensureFade(): void {
    hideDomWorldHud();
    if (!this.fadeEl) {
      const el = document.createElement("div");
      el.className = "uw2-theater-fade";
      this.root.appendChild(el);
      this.fadeEl = el;
    }
  }

  private waitTheaterPause(ms: number): Promise<void> {
    if (ms <= 0) return Promise.resolve();
    return new Promise<void>(resolve => {
      let settled = false;
      const scope: HTMLElement | Window = document.getElementById("uw2-stage") ?? window;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        scope.removeEventListener("click", onClick as EventListener, true);
        window.removeEventListener("keydown", onKey, true);
        resolve();
      };
      const onClick = (e: MouseEvent) => {
        if (document.querySelector(".uw2-modal-backdrop")) return;
        e.preventDefault();
        e.stopPropagation();
        done();
      };
      const onKey = (e: KeyboardEvent) => {
        if (document.querySelector(".uw2-modal-backdrop")) return;
        if (e.key === "Enter" || e.key === " " || e.key === "Escape") {
          e.preventDefault();
          e.stopImmediatePropagation();
          done();
        }
      };
      const timer = setTimeout(done, ms);
      scope.addEventListener("click", onClick as EventListener, true);
      window.addEventListener("keydown", onKey, true);
    });
  }

  private resolveComposedStyle(faceId: number): number {
    const hit = this.composedStyleCache.get(faceId);
    if (hit !== undefined) return hit;
    const m = this.c?.state?.model;
    const portId = m?.globals?.port;
    const style =
      m && portId !== undefined && portId !== GameConst.EMPTY_SLOT
        ? (m.port(portId).region & 7) % 7
        : ((faceId & 0x3f) + ((faceId >> 8) & 0x3f)) % 7;
    this.composedStyleCache.set(faceId, style);
    return style;
  }

  private syncSpeaker(name: string | null): void {
    const el = this.speakerEl;
    if (!el) return;
    const clean = (name ?? "").trim();
    el.textContent = clean;
    el.style.display = clean ? "" : "none";
  }

  private refreshCurrentSpeaker(extractedTag: string | null = null): void {
    const sticky = this.curWin ? (this.windowSpeakers.get(this.curWin) ?? null) : null;
    const speaker = resolveUnifiedSpeaker({
      ctx: this.c,
      faceId: this.activeFaceId,
      extractedTag,
      stickySpeaker: sticky,
      fallbackSpeaker: this.c?.scenarioFallbackSpeaker ?? null,
    });
    if (extractedTag && this.curWin) {
      this.windowSpeakers.set(this.curWin, speaker);
    }
    this.syncSpeaker(speaker);
  }

  private syncPortrait(faceId: number | null): void {
    this.activeFaceId = faceId;
    const img = this.portraitImg;
    if (!img) return;
    if (faceId !== null && faceId !== 0xff && faceId !== 0xffff && (faceId & 0xc000) !== 0) {
      img.classList.remove("is-building");
      const style = this.resolveComposedStyle(faceId);
      const cached = getComposedPortraitCached(style, faceId);
      if (cached) {
        img.src = cached;
        img.style.display = "block";
        return;
      }
      img.removeAttribute("src");
      img.style.display = "none";
      void getComposedPortraitSrc(this.c?.art, style, faceId)
        .then(src => {
          if (!src || this.portraitImg !== img || this.activeFaceId !== faceId) return;
          img.classList.remove("is-building");
          img.src = src;
          img.style.display = "block";
        })
        .catch(() => {});
      return;
    }
    if (faceId !== null && faceId >= 0 && faceId < 256) {
      const url = this.c?.art?.portraitUrl?.(faceId);
      if (url) {
        img.classList.remove("is-building");
        img.src = url;
        img.style.display = "block";
        return;
      }
    }
    const fallbackUrl = this.c?.scenarioFallbackArtUrl;
    if (fallbackUrl) {
      img.classList.add("is-building");
      img.src = fallbackUrl;
      img.style.display = "block";
      return;
    }
    img.classList.remove("is-building");
    img.removeAttribute("src");
    img.style.display = "none";
  }

  openWindow(id: number, w: ScenarioWindowDef): void {
    // 窗口 3 为剧情插图大框 (EVENT*.DAT / 外传事件 CG)
    if (id === 3) {
      this.pictureDialog = { parent: this.curWin, text: this.buffer };
      this.curWin = w;
      this.windowFaces.set(w, null);
      this.windowSpeakers.set(w, null);
      this.clearWindowText(w);
      this.syncPortrait(null);
      this.refreshCurrentSpeaker();
      if (this.c.state?.campaign !== "gaiden") {
        this.c.win.save(w.x, w.y, w.w, w.h);
        this.c.win.frame(w.x, w.y, w.w, w.h, 0);
      }
      return;
    }
    this.ensureCard();
    this.curWin = w;
    this.windowFaces.set(w, null);
    this.windowSpeakers.set(w, null);
    this.syncPortrait(null);
    this.refreshCurrentSpeaker();
  }

  async closeWindow(id: number, w: ScenarioWindowDef): Promise<void> {
    if (id === 3 && this.pictureDialog) {
      const { parent, text } = this.pictureDialog;
      this.pictureDialog = null;
      this.destroyCg();
      this.windowFaces.delete(w);
      this.windowSpeakers.delete(w);
      if (parent && this.windowFaces.has(parent)) {
        this.curWin = parent;
        this.buffer = text;
        if (this.textEl) this.textEl.textContent = text;
        this.syncPortrait(this.windowFaces.get(parent) ?? null);
        this.refreshCurrentSpeaker();
      } else {
        this.destroyCard();
      }
      if (this.c.state?.campaign !== "gaiden") {
        await this.c.win.close();
      }
      return;
    }
    this.windowFaces.delete(w);
    this.windowSpeakers.delete(w);
    if (this.curWin === w) this.curWin = null;
    if (this.windowFaces.size === 0) {
      this.destroyCard();
    } else {
      this.clearWindowText(w);
    }
  }

  closeAllPictures(): void {
    this.destroyCg();
  }

  clearWindowText(_w: ScenarioWindowDef): void {
    this.buffer = "";
    if (this.textEl) this.textEl.textContent = "";
  }

  selectWindow(w: ScenarioWindowDef, _textColor: Uint8Array): void {
    this.ensureCard();
    this.curWin = w;
    this.clearWindowText(w);
    this.syncPortrait(this.windowFaces.get(w) ?? null);
    this.refreshCurrentSpeaker();
  }

  drawFace(faceId: number, w: ScenarioWindowDef): void {
    this.ensureCard();
    this.curWin = w;
    const prevFid = this.windowFaces.get(w) ?? null;
    const fid = faceId & 0xffff;
    this.windowFaces.set(w, fid);
    if (prevFid !== fid) this.windowSpeakers.set(w, null);
    this.syncPortrait(fid);
    this.refreshCurrentSpeaker();
  }

  private appendDialogText(raw: string): void {
    this.ensureCard();
    const s = (raw ?? "").trim();
    if (!s) return;
    if (!this.buffer) {
      const { speaker, body } = extractLeadingSpeakerTag(s);
      if (speaker) {
        this.refreshCurrentSpeaker(speaker);
      } else {
        this.refreshCurrentSpeaker();
      }
      const cleanBody = body.trim();
      if (!cleanBody) return;
      this.buffer = cleanBody;
    } else {
      this.buffer = this.buffer + "\n" + s;
    }
    if (this.textEl) this.textEl.textContent = this.buffer;
  }

  showText(bytes: Uint8Array): void {
    this.appendDialogText(this.decodeBytes(bytes));
  }

  showTextUtf8(text: string): void {
    this.appendDialogText(text ?? "");
  }

  async waitKey(): Promise<void> {
    this.ensureCard();
    const next = document.createElement("div");
    next.className = "uw2-dialog-next";
    next.textContent = "▼";
    this.cardEl?.appendChild(next);
    try {
      await waitDomContinue();
    } finally {
      next.remove();
    }
  }

  async selectMenu(items: Uint8Array[]): Promise<number> {
    const labels = items.map(it => this.decodeBytes(it).replace(/[\s\u3000]+/g, ""));
    return this.selectMenuUtf8(labels);
  }

  async selectMenuUtf8(labels: string[]): Promise<number> {
    if (labels.length === 0) return 0;
    this.ensureCard();
    const body = this.textEl?.parentElement;
    if (!body) return 0;
    return await new Promise<number>(resolve => {
      let settled = false;
      let cursor = 0;
      const row = document.createElement("div");
      row.className = "uw2-scenario-menu";
      const btns: HTMLButtonElement[] = [];
      const finish = (idx: number) => {
        if (settled) return;
        settled = true;
        window.removeEventListener("keydown", onKey, true);
        row.remove();
        resolve(idx);
      };
      labels.forEach((lbl, i) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `uw2-btn ${i === 0 ? "uw2-btn-primary" : ""}`;
        btn.textContent = lbl;
        btn.addEventListener("click", () => finish(i));
        btns.push(btn);
        row.appendChild(btn);
      });
      const focusAt = (next: number) => {
        cursor = (next + btns.length) % btns.length;
        btns.forEach((b, i) => { b.className = `uw2-btn ${i === cursor ? "uw2-btn-primary" : ""}`; });
        btns[cursor]?.focus();
      };
      const onKey = (e: KeyboardEvent) => {
        if (e.isComposing || isDialogInputCovered()) return;
        const tgt = e.target as HTMLElement | null;
        if (tgt && (tgt.tagName === "INPUT" || tgt.tagName === "TEXTAREA" || tgt.isContentEditable)) return;
        if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
          e.preventDefault(); e.stopImmediatePropagation(); focusAt(cursor - 1);
        } else if (e.key === "ArrowRight" || e.key === "ArrowDown") {
          e.preventDefault(); e.stopImmediatePropagation(); focusAt(cursor + 1);
        } else if (e.key === "Enter" || e.key === " ") {
          e.preventDefault(); e.stopImmediatePropagation(); finish(cursor);
        }
      };
      window.addEventListener("keydown", onKey, true);
      body.appendChild(row);
      btns[0]?.focus();
    });
  }

  async confirmYesNo(): Promise<boolean> {
    this.ensureCard();
    const card = this.cardEl;
    if (!card) return false;
    return await new Promise<boolean>(resolve => {
      let settled = false;
      const row = document.createElement("div");
      row.className = "uw2-dialog-actions";
      const finish = (ans: boolean) => {
        if (settled) return;
        settled = true;
        window.removeEventListener("keydown", onKey, true);
        window.removeEventListener("contextmenu", onContext, true);
        row.remove();
        resolve(ans);
      };
      const noBtn = document.createElement("button");
      noBtn.type = "button";
      noBtn.className = "uw2-btn";
      noBtn.textContent = "否";
      noBtn.addEventListener("click", e => { e.stopPropagation(); finish(false); });

      const yesBtn = document.createElement("button");
      yesBtn.type = "button";
      yesBtn.className = "uw2-btn uw2-btn-primary";
      yesBtn.textContent = "是";
      yesBtn.addEventListener("click", e => { e.stopPropagation(); finish(true); });

      const onKey = (e: KeyboardEvent) => {
        if (e.isComposing || isDialogInputCovered()) return;
        const tgt = e.target as HTMLElement | null;
        if (tgt && (tgt.tagName === "INPUT" || tgt.tagName === "TEXTAREA" || tgt.isContentEditable)) return;
        if (e.key === "Escape" || e.key === "n" || e.key === "N") {
          e.preventDefault(); e.stopImmediatePropagation(); finish(false);
        } else if (e.key === "y" || e.key === "Y") {
          e.preventDefault(); e.stopImmediatePropagation(); finish(true);
        } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault(); e.stopImmediatePropagation();
          (document.activeElement === noBtn ? yesBtn : noBtn).focus();
        } else if (e.key === "Enter" || e.key === " ") {
          e.preventDefault(); e.stopImmediatePropagation();
          finish(document.activeElement !== noBtn);
        }
      };
      const onContext = (e: MouseEvent) => {
        if (isDialogInputCovered()) return;
        e.preventDefault(); e.stopImmediatePropagation(); finish(false);
      };
      window.addEventListener("keydown", onKey, true);
      window.addEventListener("contextmenu", onContext, true);
      row.append(noBtn, yesBtn);
      card.appendChild(row);
      yesBtn.focus();
    });
  }

  playMusic(song: number): void {
    this.c.bgm.playSong(song);
  }

  playGaidenMusic(song: number): void {
    if (song === 45 || song === 46) {
      this.c.bgm?.stop?.();
      return;
    }
    // 外传声音表 0x459270: 0..13 为 CD BGM 音轨; 14..44 为 WAVES.K2 一次性 WAV 音效 (21=死亡短号, 22=军乐短号, 25=门声, 26=拔剑等)，绝不可覆盖当前循环 BGM
    if (song >= 0 && song <= 13) {
      if (this.c.bgm?.playGaidenSong) this.c.bgm.playGaidenSong(song);
      else this.c.bgm?.playSong?.(song);
      return;
    }
    if (GAIDEN_WAV_SFX_IDS.has(song)) {
      this.c.sfx?.playGaidenSfx?.(song);
    }
  }

  async showPicture(x: number, y: number, pic: number): Promise<void> {
    if (this.c.state?.campaign === "gaiden") {
      const url = this.c.art?.eventUrl?.(0, pic);
      if (url) {
        this.showCg(url);
        await this.waitTheaterPause(2000);
      }
      return;
    }
    const { graph, state } = this.c;
    const name = this.c.eventFile ?? `EVENT${state.model.globals.hero + 1}.DAT`;
    if (this.pictureDialog && this.root) {
      const url = this.c.art?.graphUrl(name, pic);
      if (url) this.showCg(url);
      return;
    }
    await graph.ensure(this.c.ASSETS, name, "event/" + name);
    graph.drawFrom(name, pic, x, y);
    graph.useFile("GRAPH.DAT");
  }

  async showBlackoutText(text: string): Promise<void> {
    const clean = (text ?? "").trim();
    if (!clean) return;
    this.ensureFade();
    this.destroyCaption();
    const el = document.createElement("div");
    el.className = "uw2-theater-caption";
    el.textContent = clean;
    this.root.appendChild(el);
    this.captionEl = el;
    await this.waitTheaterPause(2000);
  }

  async sleep(ticks: number): Promise<void> {
    const ms = Math.min(2000, Math.max(0, ticks) * 20);
    if (!ms) return;
    await new Promise<void>(r => setTimeout(r, ms));
  }

  async screenOp(mode: number): Promise<void> {
    if (mode === 0) {
      this.c.scenarioFallbackArtUrl = null;
      this.c.scenarioFallbackSpeaker = null;
    }
    if (mode !== 0 && !this.fadeEl && !this.cgEl && !this.captionEl && !this.stageBgEl) return;
    this.destroyCg();
    this.destroyCaption();
    this.destroyStageBg();
    if (mode === 0) {
      this.ensureFade();
    } else {
      this.destroyFade();
    }
  }

  async discardItem(): Promise<void> {
    const m = this.c.state?.model;
    if (!m) return;
    const slots: { slot: number; id: number; label: string }[] = [];
    for (let i = 0; i < GameConst.INV_SLOTS; i++) {
      const id = m.inventory(i);
      if (id === GameConst.EMPTY_SLOT) return;
      const item = id < WorldConst.TOTAL_ITEMS ? m.item(id) : null;
      const name = (item && this.decodeBytes(item.nameBytes)) || `道具 #${id}`;
      slots.push({ slot: i, id, label: item && (item.kindFlags & ItemFlag.EQUIPPED) ? `${name}（已装备）` : name });
    }
    if (typeof document === "undefined" || !this.root) {
      discardInventorySlot(m, GameConst.INV_SLOTS - 1);
      return;
    }
    // Use a scrollable inventory list, not 20 wrapping buttons in the dialogue card.
    for (;;) {
      const pick = await runDomMenu(slots.map(s => s.label), 0, false, "随身物品已满", "请选择要丢弃的物品。");
      const chosen = slots[pick];
      if (!chosen || !await runDomYesNo(`确定丢弃「${chosen.label}」？`, "丢弃", "重新选择", undefined, { title: "丢弃物品", yesDanger: true })) continue;
      if (m.inventory(chosen.slot) === chosen.id) discardInventorySlot(m, chosen.slot);
      return;
    }
  }

  async refreshBuilding(bld: number): Promise<void> {
    this.destroyFade();
    this.destroyCaption();
    this.destroyCg();
    const url = getBuildingArtUrl(this.c, bld, this.getScene()) ?? this.c.art?.buildingUrl?.(bld) ?? null;
    this.c.scenarioFallbackArtUrl = url;
    this.c.scenarioFallbackSpeaker = getBuildingLabel(bld, this.getScene());
    if (url) this.mountStageBg(url);
    this.refreshPanels();
  }

  refreshPanels(): void {
    if (this.c.state.model.globals.port !== GameConst.EMPTY_SLOT) this.getScene()?.panels?.();
  }

  recalcFleetStrength(fleetAddr: number): boolean {
    const ai = this.getScene()?.ai;
    if (!ai) return false;
    ai.strength(fleetAddr);
    return true;
  }

  resumeFleet(fleetAddr: number): boolean {
    const ai = this.getScene()?.ai;
    if (!ai) return false;
    ai.resume(fleetAddr);
    return true;
  }

  async runDuel(scenario: any, person: number, duelVar?: number): Promise<void> {
    this.destroyCard();
    this.destroyTheaterLayers();
    await this.deps.runDuel(scenario, person, duelVar);
  }

  async triggerEnding(code: number): Promise<void> {
    this.destroyCard();
    this.destroyTheaterLayers();
    await this.deps.triggerEnding(this.getScene(), code & 0xff);
  }
}
