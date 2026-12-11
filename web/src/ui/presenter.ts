// ui/presenter.ts — 16:9 DOM/CSS + WebGL2 渲染管线的 IGameUI 实现
// 拆分说明：部分函数已移到 ui/presenter/*.ts，这里重新导出原有的对外名字。
import type { IGameUI, IGameUIPrimitives, IGameUIStage, IGameUIWorkbenches } from "../ports/protocol.ts";
import { GameConst } from "../model/flags.ts";
import { loadGaidenAssets } from "../game/gaiden_assets.ts";
import type { GameContext } from "../ports/context.ts";
import { VIEW_H, VIEW_W } from "../platform/view.ts";
import { syncDomDialog } from "./modal_base.ts";
import { setWorldHudSync } from "../renderer/world.ts";
import { getSharedStageRenderer } from "../renderer/stage_gl.ts";
import { hideDomWorldHud, syncDomWorldHud } from "./world_hud.ts";
import { setDomTitleEntryLocked, setDomTitleWarmupStatus } from "./title_screen.ts";
import { hideDomBattleHud } from "./battle_hud.ts";
import { hideDomDuelHud } from "./duel_hud.ts";
import { type ListSelectContext, type CellSelectContext, CellSelect, ListSelect, MenuSystem, NumPad, type NameDialogResult } from "./controls.ts";
import type { ActiveWideTalk, BuildingTalkContext } from "./presenter/shared.ts";
import { createStageApi } from "./presenter/stage.ts";
import { createPrimitivesApi } from "./presenter/primitives.ts";
import { createWorkbenches } from "./presenter/workbenches.ts";
import { singleLine } from "../text/text_util.ts";
export { createStageApi } from "./presenter/stage.ts";
export { createPrimitivesApi } from "./presenter/primitives.ts";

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

  resolveDefaultTitleTarget(): { portId: number; campaign: "uw2" | "gaiden" } {
    const bundle = this.c.saveStore?.bundle;
    const slot = bundle?.autoSave ?? bundle?.slots?.find(Boolean) ?? null;
    if (slot) {
      const portId = typeof slot.summary?.portId === "number" ? slot.summary.portId : 0;
      const campaign = (slot.summary?.campaign ?? slot.state?.campaign) === "gaiden" ? "gaiden" : "uw2";
      return { portId, campaign };
    }
    return { portId: 0, campaign: "uw2" };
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

  async runPortTextureWarmup(
    target: { portId: number; campaign?: "uw2" | "gaiden" },
    opts?: { progressStart?: number; progressEnd?: number; finalizePipeline?: boolean; silentIfReady?: boolean },
  ): Promise<boolean> {
    if (this.c.scr?.wideRenderer || !this.c.art) {
      return false;
    }
    const gen = ++this._warmupGen;
    const art = this.c.art;
    const campaign = target.campaign === "gaiden" ? "gaiden" : "uw2";
    const portId = target.portId;
    if (campaign === "gaiden") {
      void loadGaidenAssets(this.c).catch(() => null);
    }

    const pa = this.c.portAssets ?? (await this.c.portAssetsPromise);
    if (!pa || gen !== this._warmupGen || this.c.scr?.wideRenderer) return false;
    const gl = getSharedStageRenderer();
    if (!gl?.isReady?.()) return false;

    const entries: Array<{ key: string; url: string | null | undefined }> = [];
    if (portId === GameConst.EMPTY_SLOT) {
      entries.push(
        { key: "sea_alb", url: art.sheetUrl?.("seachip") },
        { key: "sea_nrm", url: art.sheetNormalUrl?.("seachip") },
        { key: "sea_mat", url: art.sheetMatUrl?.("seachip") },
        { key: "sea_chAlb", url: art.sheetUrl?.("sea_ships") },
        { key: "sea_chNrm", url: art.sheetNormalUrl?.("sea_ships") },
      );
    } else {
      const p = Math.max(0, portId);
      const m = p < 100 ? p : 100;
      const layoutRec = pa.portLayouts?.ports?.[m];
      const stIdx = layoutRec && pa.portLayouts?.styles[layoutRec.styleId] ? layoutRec.styleId : undefined;
      const skipChars = campaign === "gaiden" && !art.hasOverlay;
      entries.push(
        ...(!skipChars
          ? [
              { key: "chAlb", url: art.sheetUrl?.("chars") },
              { key: "chNrm", url: art.sheetNormalUrl?.("chars") },
            ]
          : []),
        { key: "ground_alb", url: art.groundAtlasUrl?.() },
        { key: "ground_nrm", url: art.groundNormalUrl?.() },
        { key: "door_arrow_alb", url: art.doorArrowsUrl?.() },
        { key: "door_arrow_nrm", url: art.doorArrowsNormalUrl?.() },
        { key: "port_props_alb", url: art.portPropsUrl?.() },
        { key: "port_props_nrm", url: art.portPropsNormalUrl?.() },
        { key: "port_ships_alb", url: art.sheetUrl?.("sea_ships") },
        { key: "port_ships_nrm", url: art.sheetNormalUrl?.("sea_ships") },
        ...(typeof stIdx === "number"
          ? [
              { key: "bld_alb", url: art.buildingAtlasUrl?.(stIdx) },
              { key: "bld_nrm", url: art.buildingAtlasNormalUrl?.(stIdx) },
              { key: "bld_mat", url: art.buildingAtlasMatUrl?.(stIdx) },
            ]
          : []),
      );
    }

    const missing = entries.filter(
      (e): e is { key: string; url: string } => Boolean(e.url && !gl.hasImageTex(e.key, e.url)),
    );
    const needPipeline = Boolean(opts?.finalizePipeline && !gl.isPipelineWarmed());
    if (missing.length === 0 && !needPipeline) {
      if (!opts?.silentIfReady) {
        setDomTitleWarmupStatus({ active: true, done: true, progress: 1, label: "着色器与材质已就绪" });
      }
      return true;
    }

    const nextFrame = () =>
      new Promise<void>(r => {
        if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => r());
        else setTimeout(r, 0);
      });

    const pStart = opts?.progressStart ?? 0.05;
    const pEnd = opts?.progressEnd ?? 0.94;
    const targetLabel = portId === GameConst.EMPTY_SLOT ? "海域高清材质" : "港口高清材质";

    if (missing.length > 0 && typeof art.loadGlBitmap === "function") {
      const total = missing.length;
      let uploaded = 0;
      setDomTitleWarmupStatus({
        active: true,
        progress: pStart,
        label: `正在预热${targetLabel} (0/${total})`,
      });

      // 限并发 4 解码，并通过帧队列串行上传，避免主标题掉帧
      let uploadChain = Promise.resolve();
      let cursor = 0;
      const worker = async () => {
        while (cursor < missing.length) {
          if (gen !== this._warmupGen || this.c.scr?.wideRenderer) return;
          const item = missing[cursor++];
          const bm = await art.loadGlBitmap(item.url);
          if (!bm) continue;
          uploadChain = uploadChain.then(async () => {
            if (gen !== this._warmupGen || this.c.scr?.wideRenderer || !gl.isReady()) {
              return;
            }
            await nextFrame();
            if (gen !== this._warmupGen || this.c.scr?.wideRenderer || !gl.isReady()) {
              return;
            }
            if (gl.warmUpImageTex(item.key, bm, true, item.url)) {
              art.evictGlBitmap?.(item.url, bm);
            }
            uploaded++;
            const frac = uploaded / total;
            setDomTitleWarmupStatus({
              active: true,
              progress: pStart + (pEnd - pStart) * frac,
              label: `正在预热${targetLabel} (${uploaded}/${total})`,
            });
          });
        }
      };
      const workerCount = Math.min(4, missing.length);
      await Promise.all(Array.from({ length: workerCount }, () => worker()));
      await uploadChain;
    }

    if (gen !== this._warmupGen || this.c.scr?.wideRenderer || !gl.isReady()) {
      return false;
    }

    if (needPipeline) {
      setDomTitleWarmupStatus({
        active: true,
        progress: Math.max(pEnd, 0.94),
        label: "正在预热渲染管线...",
      });
      await nextFrame();
      if (gen !== this._warmupGen || this.c.scr?.wideRenderer || !gl.isReady()) {
        return false;
      }
      gl.warmUpPipeline(VIEW_W, VIEW_H);
    } else {
      gl.flush();
    }

    if (gen === this._warmupGen && !this.c.scr?.wideRenderer) {
      setDomTitleWarmupStatus({
        active: true,
        done: true,
        progress: 1,
        label: opts?.finalizePipeline ? "着色器与材质已就绪" : `${targetLabel}已就绪`,
      });
    }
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
