// ui/presenter.ts — 16:9 DOM/CSS + WebGL2 渲染管线的 IGameUI 实现
import type { IGameUI, IGameUIPrimitives, IGameUIStage, IGameUIWorkbenches } from "../ports/protocol.ts";
import type { GameContext } from "../ports/context.ts";
import { syncDomDialog } from "./modal_base/dialog.ts";
import { setWorldHudSync } from "../renderer/world/stage.ts";
import { getSharedStageRenderer } from "../renderer/stage_gl.ts";
import { hideDomWorldHud, syncDomWorldHud } from "./world_hud.ts";
import { setDomTitleEntryLocked, setDomTitleWarmupStatus } from "./title_screen/menu.ts";
import { hideDomBattleHud } from "./battle_hud/root.ts";
import { hideDomDuelHud } from "./duel_hud.ts";
import { type ListSelectContext, ListSelect, NumPad } from "./controls/list_num.ts";
import { type CellSelectContext, CellSelect } from "./controls/cell_select.ts";
import { MenuSystem } from "./controls/menu.ts";
import type { NameDialogResult } from "./controls.ts";
import type { ActiveWideTalk, BuildingTalkContext } from "./presenter/shared.ts";
import { createStageApi } from "./presenter/stage.ts";
import { createPrimitivesApi } from "./presenter/primitives.ts";
import { createWorkbenches } from "./presenter/workbenches.ts";
import { singleLine } from "../text/text_util.ts";

export class GameUI implements IGameUI {
  readonly root: HTMLElement;
  readonly c: GameContext;
  readonly stage: IGameUIStage;
  readonly primitives: IGameUIPrimitives;
  readonly workbenches: IGameUIWorkbenches;

  _wideTalk: ActiveWideTalk | null = null;
  _buildingCtx: BuildingTalkContext = { kind: -1, name: "", artUrl: null };
  _titleWarmupScheduled = false;
  _titleWarmupActive = false;
  _initialWarmupDone = false;
  _warmupGen = 0;

  unlockTitleEntry(): void {
    this._initialWarmupDone = true;
    setDomTitleEntryLocked(false);
  }

  constructor(root: HTMLElement, ctx: GameContext) {
    this.root = root;
    this.c = ctx;
    setWorldHudSync(syncDomWorldHud);
    if (ctx.scr) {
      ctx.scr.surfaceHooks = {
        syncDialog: syncDomDialog,
        hideAllHuds: () => { hideDomWorldHud(); hideDomBattleHud(); hideDomDuelHud(); },
      };
    }

    this.stage = createStageApi(this);

    this.primitives = createPrimitivesApi(this);

    this.workbenches = createWorkbenches(this);
  }

  /** 确保 WebGL2 全部着色器编译链接完成（在进游戏黑屏幕布下调用，支持并行编译时轮询进度） */
  async ensureGlProgramsReady(opts?: {
    showProgress?: boolean;
    progressStart?: number;
    progressEnd?: number;
  }): Promise<boolean> {
    const gl = getSharedStageRenderer();
    if (!gl?.isReady?.()) return false;
    gl.ensureAllProgramsStarted();
    const show = Boolean(opts?.showProgress);
    const pStart = opts?.progressStart ?? 0.05;
    const pEnd = opts?.progressEnd ?? 0.28;
    const deadline = performance.now() + 3000;
    while (!gl.areProgramsCompiled()) {
      if (show) {
        const cp = gl.getCompileProgress();
        const frac = cp.total > 0 ? cp.done / cp.total : 1;
        setDomTitleWarmupStatus({
          active: true,
          progress: pStart + (pEnd - pStart) * frac,
          label: `正在编译着色器 (${cp.done}/${cp.total})`,
        });
      }
      if (performance.now() >= deadline) break;
      await new Promise<void>(r => setTimeout(r, 32));
      if (!gl.isReady()) return false;
    }
    if (gl.isReady()) {
      gl.finalizePendingPrograms();
      return true;
    }
    return false;
  }

  /** 主标题空闲期轻量预热：仅在浏览器空闲帧逐张上传小型共享贴图，绝不上传 4K 建筑图集或同步预热管线 */
  async runSharedTextureWarmup(opts?: { progressStart?: number; progressEnd?: number; silent?: boolean }): Promise<boolean> {
    if (this.c.scr?.wideRenderer || !this.c.art) return false;
    const gen = ++this._warmupGen;
    const art = this.c.art;
    const gl = getSharedStageRenderer();
    if (!gl?.isReady?.() || typeof art.loadGlBitmap !== "function") return false;

    const pStart = opts?.progressStart ?? 0.5;
    const pEnd = opts?.progressEnd ?? 1;
    const silent = Boolean(opts?.silent);
    const report = (progress: number, label: string, done = false) => {
      if (silent || gen !== this._warmupGen || this.c.scr?.wideRenderer) return;
      setDomTitleWarmupStatus({ active: true, done, progress, label });
    };

    const entries: Array<{ key: string; url: string | null | undefined }> = [
      { key: "ground_alb", url: art.groundAtlasUrl?.() },
      { key: "ground_nrm", url: art.groundNormalUrl?.() },
      { key: "door_arrow_alb", url: art.doorArrowsUrl?.() },
      { key: "door_arrow_nrm", url: art.doorArrowsNormalUrl?.() },
      ...(!art.hasOverlay
        ? [
            { key: "chAlb", url: art.sheetUrl?.("chars") },
            { key: "chNrm", url: art.sheetNormalUrl?.("chars") },
          ]
        : []),
    ];
    const missing = entries.filter(
      (e): e is { key: string; url: string } => Boolean(e.url && !gl.hasImageTex(e.key, e.url)),
    );
    if (missing.length === 0) {
      report(1, "基础着色器与共享材质已就绪", true);
      return true;
    }

    const total = missing.length;
    let uploaded = 0;
    report(pStart, `正在后台预热共享材质 (0/${total})`);

    const waitIdle = () =>
      new Promise<void>(r => {
        const ric = (globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
        if (typeof ric === "function") ric(() => r(), { timeout: 140 });
        else setTimeout(r, 80);
      });

    for (const item of missing) {
      if (gen !== this._warmupGen || this.c.scr?.wideRenderer || !gl.isReady()) return false;
      await waitIdle();
      if (gen !== this._warmupGen || this.c.scr?.wideRenderer || !gl.isReady()) return false;
      const bm = await art.loadGlBitmap(item.url);
      if (!bm) continue;
      await waitIdle();
      if (gen !== this._warmupGen || this.c.scr?.wideRenderer || !gl.isReady()) {
        art.evictGlBitmap?.(item.url, bm);
        return false;
      }
      if (gl.warmUpImageTex(item.key, bm, true, item.url)) {
        art.evictGlBitmap?.(item.url, bm);
      }
      uploaded++;
      report(
        pStart + (pEnd - pStart) * (uploaded / total),
        `正在后台预热共享材质 (${uploaded}/${total})`,
      );
    }
    report(1, "基础着色器与共享材质已就绪", true);
    return true;
  }

  installControls(): void {
    this.c.menu = new MenuSystem({
      sys: this.c.sys,
      scr: this.c.scr,
    });
    this.c.numpad = new NumPad(this.c);
    this.c.listSel = new ListSelect(this.c as ListSelectContext);
    this.c.cellSel = new CellSelect(this.c as CellSelectContext);
  }

  inputName(opts: { title: string; defaultValue?: string }): Promise<NameDialogResult> {
    return new Promise(resolve => {
      document.body.dataset.uw2Modal = "open";
      const box = document.createElement("div");
      box.className = "uw2-card uw2-numpad";

      const title = document.createElement("div");
      title.style.fontWeight = "700";
      title.style.fontSize = "15px";
      title.textContent = opts.title;

      const inp = document.createElement("input");
      inp.type = "text";
      inp.className = "uw2-input uw2-input-block";
      inp.maxLength = 16;
      inp.value = opts.defaultValue ?? "";
      inp.placeholder = "可输入中文或英文";

      const statusEl = document.createElement("div");
      statusEl.style.fontSize = "12px";
      statusEl.style.color = "var(--uw2-ink-muted)";

      const updateStatus = () => {
        statusEl.textContent = `${singleLine(inp.value).length} / 16 字`;
      };
      inp.addEventListener("input", updateStatus);

      const actions = document.createElement("div");
      actions.className = "uw2-dialog-actions";
      const cancelBtn = document.createElement("button");
      cancelBtn.className = "uw2-btn";
      cancelBtn.style.color = "var(--uw2-ink)";
      cancelBtn.textContent = "取消 (Esc)";
      const okBtn = document.createElement("button");
      okBtn.className = "uw2-btn uw2-btn-primary";
      okBtn.textContent = "确认 (Enter)";
      actions.append(cancelBtn, okBtn);

      box.append(title, inp, statusEl, actions);

      const finish = (res: NameDialogResult) => {
        window.removeEventListener("keydown", onKey);
        box.remove();
        delete document.body.dataset.uw2Modal;
        resolve(res);
      };
      const submit = () => {
        const text = singleLine(inp.value);
        finish(text ? { status: 1, text } : { status: 3 });
      };
      const onKey = (e: KeyboardEvent) => {
        if (e.isComposing) return;
        if (e.key === "Enter") { e.preventDefault(); submit(); }
        else if (e.key === "Escape") { e.preventDefault(); finish({ status: 2 }); }
      };
      cancelBtn.addEventListener("click", () => finish({ status: 2 }));
      okBtn.addEventListener("click", submit);
      window.addEventListener("keydown", onKey);
      this.root.appendChild(box);
      updateStatus();
      inp.focus();
      inp.select();
    });
  }

}
