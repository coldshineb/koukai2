// ui/ending_player/controller.ts — 结局播放控制器、对话卡与对话序列
import { createDialogCard, updateDialogCard } from "../dialog_card.ts";

export class EndingController {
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
    this.wrap.className = "uw2-ending-overlay";
    this.wrap.tabIndex = -1;

    this.stage = document.createElement("div");
    this.stage.className = "uw2-ending-overlay-stage";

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
  const card = createDialogCard(`uw2-ending-talk ${pos}`);
  updateDialogCard(card, { portraitUrl, speaker: speakerName, text });
  return card;
}

function updateTalkCard(
  card: HTMLDivElement,
  portraitUrl: string | null,
  speakerName: string,
  text: string,
): void {
  updateDialogCard(card, { portraitUrl, speaker: speakerName, text });
}

export async function runDialogueSequence(
  ctrl: EndingController,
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
