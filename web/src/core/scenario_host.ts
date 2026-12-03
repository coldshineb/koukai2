// core/scenario_host.ts — 阶段 5 现代高清剧情对话宿主 (实现 IScenarioHost)
// 保留原版事件插图 (EVENT*.DAT)、一骑打、音乐与结局，将剧情对话窗口、头像、菜单与是/否改以现代高清羊皮纸卡片呈现。
import type { IScenarioHost, ScenarioWindowDef } from "../ui/dos/protocol.ts";
import { GameConst } from "../model/flags.ts";
import { stripEscBytes, toSimp } from "../ui/text_util.ts";
import { waitDomContinue } from "../ui/modals.ts";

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
  private textEl: HTMLElement | null = null;
  private portraitImg: HTMLImageElement | null = null;
  private cgEl: HTMLElement | null = null;
  private fadeEl: HTMLElement | null = null;
  private buffer = "";
  private activePictureWin = false;
  private readonly windowFaces = new Map<ScenarioWindowDef, number | null>();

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

    const text = document.createElement("div");
    text.className = "uw2-dialog-text";

    body.appendChild(text);
    card.append(img, body);
    this.root.appendChild(card);

    this.cardEl = card;
    this.textEl = text;
    this.portraitImg = img;
  }

  private destroyCg(): void {
    this.cgEl?.remove();
    this.cgEl = null;
  }

  private destroyFade(): void {
    this.fadeEl?.remove();
    this.fadeEl = null;
  }

  private destroyCard(): void {
    this.cardEl?.remove();
    this.cardEl = null;
    this.textEl = null;
    this.portraitImg = null;
    this.buffer = "";
    this.windowFaces.clear();
  }

  private syncPortrait(faceId: number | null): void {
    const img = this.portraitImg;
    if (!img) return;
    if (faceId !== null && faceId >= 0 && faceId < 256) {
      const url = this.c?.art?.portraitUrl?.(faceId);
      if (url) {
        img.src = url;
        img.style.display = "block";
        return;
      }
    }
    const fallbackUrl = this.c?.scenarioFallbackArtUrl;
    if (fallbackUrl) {
      img.src = fallbackUrl;
      img.style.display = "block";
      return;
    }
    img.removeAttribute("src");
    img.style.display = "none";
  }

  openWindow(id: number, w: ScenarioWindowDef): void {
    // 窗口 3 为剧情插图大框 (EVENT*.DAT / 外传事件 CG)
    if (id === 3) {
      this.activePictureWin = true;
      if (this.c.state?.campaign !== "gaiden") {
        this.c.win.save(w.x, w.y, w.w, w.h);
        this.c.win.frame(w.x, w.y, w.w, w.h, 0);
      }
      return;
    }
    this.ensureCard();
    this.windowFaces.set(w, null);
    this.syncPortrait(null);
  }

  async closeWindow(id: number, w: ScenarioWindowDef): Promise<void> {
    if (id === 3 && this.activePictureWin) {
      this.activePictureWin = false;
      this.destroyCg();
      if (this.c.state?.campaign !== "gaiden") {
        await this.c.win.close();
      }
      return;
    }
    this.windowFaces.delete(w);
    this.destroyCard();
    this.destroyCg();
    this.destroyFade();
  }

  clearWindowText(_w: ScenarioWindowDef): void {
    this.buffer = "";
    if (this.textEl) this.textEl.textContent = "";
  }

  selectWindow(w: ScenarioWindowDef, _textColor: Uint8Array): void {
    this.ensureCard();
    this.clearWindowText(w);
    this.syncPortrait(this.windowFaces.get(w) ?? null);
  }

  drawFace(faceId: number, w: ScenarioWindowDef): void {
    this.ensureCard();
    const fid = faceId & 0xff;
    this.windowFaces.set(w, fid);
    this.syncPortrait(fid);
  }

  showText(bytes: Uint8Array): void {
    this.ensureCard();
    const s = this.decodeBytes(bytes);
    if (!s) return;
    this.buffer = this.buffer ? this.buffer + "\n" + s : s;
    if (this.textEl) this.textEl.textContent = this.buffer;
  }

  showTextUtf8(text: string): void {
    this.ensureCard();
    const s = (text ?? "").trim();
    if (!s) return;
    this.buffer = this.buffer ? this.buffer + "\n" + s : s;
    if (this.textEl) this.textEl.textContent = this.buffer;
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
      noBtn.className = "uw2-step-btn";
      noBtn.style.padding = "8px 20px";
      noBtn.textContent = "否";
      noBtn.addEventListener("click", e => { e.stopPropagation(); finish(false); });

      const yesBtn = document.createElement("button");
      yesBtn.type = "button";
      yesBtn.className = "uw2-btn uw2-btn-primary";
      yesBtn.style.padding = "8px 22px";
      yesBtn.textContent = "是";
      yesBtn.addEventListener("click", e => { e.stopPropagation(); finish(true); });

      const onKey = (e: KeyboardEvent) => {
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
    const GAIDEN_WAV_SFX = new Set([15, 16, 20, 21, 22, 23, 25, 26, 27, 35, 36, 37, 40, 41, 42]);
    if (GAIDEN_WAV_SFX.has(song) && this.c.bgm?.playGaidenSfx) {
      this.c.bgm.playGaidenSfx(song, this.c.sfx);
      return;
    }
    if (this.c.sfx?.play) {
      const sfxId = song === 35 || song === 36 ? 0x05 : song === 40 || song === 41 ? 0x09 : 0x01;
      this.c.sfx.play(sfxId);
    }
  }

  async showPicture(x: number, y: number, pic: number): Promise<void> {
    if (this.c.state?.campaign === "gaiden") {
      const url = this.c.art?.eventUrl?.(0, pic);
      if (url && typeof document !== "undefined") {
        this.destroyCg();
        const wrap = document.createElement("div");
        wrap.className = "uw2-event-cg-overlay";
        wrap.style.cssText = [
          "position:absolute",
          "left:50%",
          "top:42%",
          "transform:translate(-50%,-50%)",
          "z-index:25",
          "padding:8px",
          "border-radius:10px",
          "background:rgba(18,12,8,0.88)",
          "border:2px solid rgba(212,175,95,0.7)",
          "box-shadow:0 16px 48px rgba(0,0,0,0.7)",
          "pointer-events:none",
        ].join(";");
        const img = document.createElement("img");
        img.src = url;
        img.alt = "";
        img.style.cssText = "display:block;max-width:520px;max-height:360px;width:auto;height:auto;image-rendering:pixelated;border-radius:4px;";
        wrap.appendChild(img);
        this.root.appendChild(wrap);
        this.cgEl = wrap;
      }
      return;
    }
    const { graph, state } = this.c;
    const name = this.c.eventFile ?? `EVENT${state.model.globals.hero + 1}.DAT`;
    await graph.ensure(this.c.ASSETS, name, "event/" + name);
    graph.drawFrom(name, pic, x, y);
    graph.useFile("GRAPH.DAT");
  }

  async sleep(ticks: number): Promise<void> {
    const ms = Math.min(2000, Math.max(0, ticks) * 20);
    if (!ms) return;
    await new Promise<void>(r => setTimeout(r, ms));
  }

  async screenOp(mode: number): Promise<void> {
    if (typeof document === "undefined") return;
    if (mode === 0) {
      if (!this.fadeEl) {
        const el = document.createElement("div");
        el.style.cssText = "position:absolute;inset:0;background:#000;opacity:0.85;z-index:20;pointer-events:none;transition:opacity 220ms;";
        this.root.appendChild(el);
        this.fadeEl = el;
      }
    } else {
      this.destroyFade();
    }
  }

  async discardItem(): Promise<void> {
    const m = this.c.state?.model;
    if (!m) return;
    const invSlots: { slot: number; itemId: number; name: string }[] = [];
    for (let i = 0; i < GameConst.INV_SLOTS; i++) {
      const id = m.inventory(i);
      if (id === GameConst.EMPTY_SLOT) continue;
      // 跳过已装备或关键剧情道具 (flags bit0=已装备)
      const it = m.item(id);
      const rawName = this.c.codec ? toSimp(this.c.codec.decode(it.name).trim()) : `道具#${id}`;
      invSlots.push({ slot: i, itemId: id, name: rawName || `道具#${id}` });
    }
    if (invSlots.length < GameConst.INV_SLOTS) return;
    // DOM 模式提供丢弃选择面板; 无 DOM 时丢弃最后一格
    if (typeof document === "undefined" || !this.root) {
      const last = invSlots[invSlots.length - 1];
      m.setInventory(last.slot, GameConst.EMPTY_SLOT);
      return;
    }
    const labels = invSlots.slice(0, 8).map(x => `丢弃: ${x.name}`);
    this.showTextUtf8("随身物品已满，请选择要丢弃的物品：");
    const picked = await this.selectMenuUtf8(labels);
    const chosen = invSlots[picked] ?? invSlots[invSlots.length - 1];
    m.setInventory(chosen.slot, GameConst.EMPTY_SLOT);
  }

  async refreshBuilding(bld: number): Promise<void> {
    const url = this.c.art?.buildingUrl?.(bld);
    if (url) this.c.scenarioFallbackArtUrl = url;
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
    this.destroyCg();
    this.destroyFade();
    await this.deps.runDuel(scenario, person, duelVar);
  }

  async triggerEnding(code: number): Promise<void> {
    this.destroyCard();
    this.destroyCg();
    this.destroyFade();
    await this.deps.triggerEnding(this.getScene(), code & 0xff);
  }
}
