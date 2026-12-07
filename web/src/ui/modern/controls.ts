// ui/modern/controls.ts — 现代 16:9 DOM 控件子类（从 ui/dos/* 剥离宽屏与 DOM 逻辑，保持 ui/dos 纯净 640×400）
import { MenuSystem } from "../dos/menu.ts";
import { ListSelect, type ListSelectContext } from "../dos/listsel.ts";
import { NumPad } from "../dos/numpad.ts";
import { CellSelect } from "../dos/cellsel.ts";
import { NameInput, type NameInputContext } from "../dos/nameinput.ts";
import { encodeUtf8FieldBytes } from "../../core/utf8_cstr.ts";
import { readCstrAtAddr, writeCstrAtAddr } from "../../model/world_helpers.ts";
import { captureConsoleText, decodeCleanCstr, toSimp } from "../text_util.ts";
import { UI_STR } from "../strings.ts";
import { runDomDelegatePortPicker } from "../delegate_port_modal.ts";
import { runDomPersonPicker } from "../person_picker_modal.ts";
import {
  lockWidePromptInput,
  runDomFloatingYesNo,
  runDomList,
  runDomMenu,
  runDomNumPad,
  runDomYesNo,
} from "../modal_base.ts";
import { runDomBattleMenu, runDomBattleYesNo, showDomBattleContinue } from "../battle_hud.ts";

export class ModernMenuSystem extends MenuSystem {
  declare sys: any;
  declare scr: any;
  declare con: any;
  declare win: any;
  declare gfx: any;
  declare graph: any;
  declare codec: any;
  wideAnchorCmd = -1;
  wideMenuTitle = "";

  async listMenu(x: number, y: number, table: Uint8Array[], cancelable: number): Promise<number> {
    if (this.codec) {
      return this.wideListMenu(table, cancelable);
    }
    return super.listMenu(x, y, table, cancelable);
  }

  async wideListMenu(table: Uint8Array[], cancelable: number): Promise<number> {
    await this.waitRelease();
    const labels = table.map(bytes => decodeCleanCstr(this.codec, bytes));
    const r = this.scr._battleHudActive
      ? await runDomBattleMenu(labels, this.disabled, !!cancelable, this.wideMenuTitle || "战斗指令")
      : await runDomMenu(
          labels,
          this.disabled,
          !!cancelable,
          this.wideMenuTitle || "",
          this.scr.wideDialog?.text || "",
          {
            art: this.scr.wideArt,
            portraitId: this.scr.wideDialog?.portraitId ?? null,
            portraitComposed: this.scr.wideDialog?.portraitComposed ?? null,
            portraitUrl: this.scr.wideDialog?.portraitUrl ?? null,
            portraitKind: this.scr.wideDialog?.portraitKind,
            speaker: this.scr.wideDialog?.speaker ?? null,
          },
        );
    this.disabled = 0;
    this.lineH = 0x10;
    this.con.bg = 0x0f;
    await this.waitRelease();
    return r;
  }

  async popupMenu(table: Uint8Array[], cancelable: number): Promise<number> {
    if (this.codec) {
      return this.wideListMenu(table, cancelable);
    }
    return super.popupMenu(table, cancelable);
  }

  async yesNo(promptText?: string): Promise<0 | 1> {
    return (await this.wideYesNo(promptText)) ? 1 : 0;
  }

  async wideYesNo(promptText?: string): Promise<number> {
    await this.waitRelease();
    const r = this.scr._battleHudActive
      ? await runDomBattleYesNo(promptText ?? toSimp(this.scr._battleMsg?.() || this.scr.wideDialog?.text || ""), "是", "否")
      : (this.scr.wideDialog?.text && document.body?.dataset.uw2Modal !== "open")
        ? await runDomFloatingYesNo(this.scr, "是", "否")
        : await runDomYesNo(this.scr.wideDialog?.text || "", "是", "否", {
            art: this.scr.wideArt,
            portraitId: this.scr.wideDialog?.portraitId ?? null,
            portraitComposed: this.scr.wideDialog?.portraitComposed ?? null,
            portraitUrl: this.scr.wideDialog?.portraitUrl ?? null,
            portraitKind: this.scr.wideDialog?.portraitKind,
            speaker: this.scr.wideDialog?.speaker ?? null,
          });
    await this.waitRelease();
    return r;
  }

  async waitBattlePrompt(): Promise<void> {
    const { sys, scr } = this;
    const unlock = lockWidePromptInput();
    const canvas = scr.canvas;
    let confirmed = false;
    let confirmKey = "";
    const confirm = () => { confirmed = true; };
    const onClick = (e: MouseEvent) => { if (e.button === 0) confirm(); };
    const onKeyDown = (e: KeyboardEvent) => {
      if (document.body.dataset.uw2Modal === "open" || (e.key !== "Enter" && e.key !== " ")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat && !confirmKey) confirmKey = e.code || e.key;
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (!confirmKey || (e.code || e.key) !== confirmKey) return;
      confirmKey = "";
      confirm();
    };
    const onBlur = () => { confirmKey = ""; };
    let hideContinue: (() => void) | undefined;
    try {
      await this.waitRelease();
      sys.mouse.lastClick = null;
      hideContinue = showDomBattleContinue(scr._battleMsg?.() || "", confirm);
      canvas?.addEventListener("click", onClick);
      window.addEventListener("keydown", onKeyDown, true);
      window.addEventListener("keyup", onKeyUp, true);
      window.addEventListener("blur", onBlur);
      // 等确认键松开，防止长按产生的重复输入进入后续战斗。
      while (!confirmed || confirmKey) {
        if (sys.mouseLeft()) confirm();
        sys.flush();
        await sys.poll();
      }
      await this.waitRelease();
    } finally {
      canvas?.removeEventListener("click", onClick);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", onBlur);
      hideContinue?.();
      sys.mouse.lastClick = null;
      unlock?.();
    }
  }

  async waitPrompt(): Promise<void> {
    const dialog = this.scr.wideDialog;
    if (dialog) {
      const unlock = this.scr._battleHudActive ? undefined : lockWidePromptInput();
      try {
        if (unlock) this.sys.mouse.lastClick = null;
        await this.waitRelease();
        dialog.waiting = true;
        this.scr.dirty = true;
        try {
          await this.waitPress();
        } finally {
          dialog.waiting = false;
          this.scr.dirty = true;
        }
        await this.waitRelease();
      } finally {
        if (unlock) {
          this.sys.mouse.lastClick = null;
          unlock();
        }
      }
      return;
    }
    if (this.scr._battleHudActive) {
      await this.waitBattlePrompt();
      return;
    }
    return super.waitPrompt();
  }
}

export interface ModernListSelectContext extends ListSelectContext {
  codec?: { decode(bytes: Uint8Array): string };
}

export class ModernListSelect extends ListSelect {
  declare c: ModernListSelectContext;

  async select(al: number, count: number, promptText?: string): Promise<number> {
    if (this.c.codec) {
      return this.wideSelect(al, count, promptText);
    }
    return super.select(al, count);
  }

  captureRowText(val: number): string {
    return captureConsoleText(this.c, () => this.format(val));
  }

  async wideSelect(al: number, count: number, promptText?: string): Promise<number> {
    const { codec } = this.c;
    const m = this.m;
    this.total = count;
    this.k = al & 0x3f;
    const titleBytes = (this.titles ??= this.c.menuItems(0x2f))[this.k] ?? Uint8Array.of(0);
    const title = UI_STR.listTitles[this.k] ?? toSimp(decodeCleanCstr(codec, titleBytes));
    if (this.k === 5) {
      await m.waitRelease();
      const sel = await runDomDelegatePortPicker(this.c, count, title, promptText || "");
      await m.waitRelease();
      return (al & 0x40) && sel !== -1 ? this.c.persons[sel] : sel;
    }
    if (this.k === 9) {
      await m.waitRelease();
      const sel = await runDomPersonPicker(this.c, count, title, promptText || "");
      await m.waitRelease();
      return (al & 0x40) && sel !== -1 ? this.c.persons[sel] : sel;
    }
    const rows: string[] = [];
    for (let i = 0; i < count; i++) rows.push(this.captureRowText(this.c.persons[i]));
    await m.waitRelease();
    const sel = await runDomList(title, rows, promptText);
    await m.waitRelease();
    return (al & 0x40) && sel !== -1 ? this.c.persons[sel] : sel;
  }
}

export class ModernNumPad extends NumPad {
  async input(min: number, max: number, { cancelReturnsNull = false }: { cancelReturnsNull?: boolean } = {}): Promise<any> {
    return runDomNumPad(min, max, this.c.scr?.wideDialog?.text || "", {
      art: this.c.scr?.wideArt,
      portraitId: this.c.scr?.wideDialog?.portraitId ?? null,
      portraitComposed: this.c.scr?.wideDialog?.portraitComposed ?? null,
      portraitUrl: this.c.scr?.wideDialog?.portraitUrl ?? null,
      portraitKind: this.c.scr?.wideDialog?.portraitKind,
      speaker: this.c.scr?.wideDialog?.speaker ?? null,
    }, { cancelReturnsNull });
  }
}

function clientPosToView(canvas: HTMLCanvasElement | null, scr: any, e: { clientX: number; clientY: number }) {
  if (!canvas) return { vx: -1, vy: -1 };
  const r = canvas.getBoundingClientRect();
  const vw = scr?.viewW || 1280;
  const vh = scr?.viewH || 720;
  return {
    vx: Math.max(0, Math.min(vw - 1, Math.floor(((e.clientX - r.left) * vw) / r.width))),
    vy: Math.max(0, Math.min(vh - 1, Math.floor(((e.clientY - r.top) * vh) / r.height))),
  };
}

function createWidePromptBar(promptText: string, onCancel: () => void): HTMLDivElement | null {
  if (typeof document === "undefined" || !document.body) return null;
  const bar = document.createElement("div");
  bar.className = "uw2-card uw2-cellpick-bar";
  bar.style.cssText =
    "position:fixed;top:calc(var(--uw2-topbar-offset, calc(var(--uw2-topbar-h, 40px) + var(--uw2-safe-top, 0px))) + 6px);left:50%;transform:translateX(-50%);z-index:60;pointer-events:auto;" +
    "zoom:var(--uw2-web-ui-scale, 1);" +
    "display:flex;align-items:center;gap:10px;padding:6px 12px;border-radius:8px;font-size:14px;" +
    "font-weight:700;color:var(--uw2-ink);box-shadow:0 6px 20px rgba(0,0,0,0.35);white-space:nowrap;" +
    "max-width:calc((100vw - 16px - var(--uw2-safe-left, 0px) - var(--uw2-safe-right, 0px)) / var(--uw2-web-ui-scale, 1));";
  const txt = document.createElement("span");
  txt.textContent = promptText || "点选目标";
  const cancelBtn = document.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.className = "uw2-btn uw2-btn-sm";
  cancelBtn.textContent = "取消";
  const stop = (e: Event) => e.stopPropagation();
  bar.addEventListener("touchstart", stop, { passive: true });
  bar.addEventListener("pointerdown", stop);
  bar.addEventListener("mousedown", stop);
  cancelBtn.addEventListener("click", e => {
    e.stopPropagation();
    onCancel();
  });
  bar.append(txt, cancelBtn);
  document.body.appendChild(bar);
  return bar;
}

function attachWideCanvasPicker(
  canvas: HTMLCanvasElement | null,
  scr: any,
  sys: any,
  applyViewPos: (vx: number, vy: number) => void,
  setResult: (s: "ok" | "cancel") => void,
) {
  let touchId: number | null = null;
  let startX = 0;
  let startY = 0;
  let moved = false;
  let touchCancelled = false;
  let lpTimer: ReturnType<typeof setTimeout> | 0 = 0;
  const clearLp = () => {
    if (lpTimer) { clearTimeout(lpTimer); lpTimer = 0; }
  };

  const onMove = (e: MouseEvent) => {
    const { vx, vy } = clientPosToView(canvas, scr, e);
    applyViewPos(vx, vy);
  };
  const onDown = (e: MouseEvent) => {
    if (e.button === 2) { setResult("cancel"); e.preventDefault(); return; }
    if (e.button === 0) {
      const { vx, vy } = clientPosToView(canvas, scr, e);
      applyViewPos(vx, vy);
      setResult("ok");
      e.preventDefault();
    }
  };
  const onTouchStart = (e: TouchEvent) => {
    if (e.touches.length >= 2) {
      clearLp();
      touchCancelled = true;
      touchId = null;
      setResult("cancel");
      e.preventDefault();
      return;
    }
    const t = e.changedTouches[0];
    if (!t) return;
    touchId = t.identifier;
    startX = t.clientX;
    startY = t.clientY;
    moved = false;
    touchCancelled = false;
    const { vx, vy } = clientPosToView(canvas, scr, t);
    applyViewPos(vx, vy);
    clearLp();
    lpTimer = setTimeout(() => {
      lpTimer = 0;
      if (touchId !== null && !moved) {
        touchCancelled = true;
        setResult("cancel");
      }
    }, 460);
    e.preventDefault();
  };
  const onTouchMove = (e: TouchEvent) => {
    const t = Array.from(e.touches).find(it => it.identifier === touchId) || e.touches[0];
    if (!t) return;
    if (!moved && Math.hypot(t.clientX - startX, t.clientY - startY) > 12) {
      moved = true;
      clearLp();
    }
    const { vx, vy } = clientPosToView(canvas, scr, t);
    applyViewPos(vx, vy);
    e.preventDefault();
  };
  const onTouchEnd = (e: TouchEvent) => {
    clearLp();
    const t = Array.from(e.changedTouches).find(it => it.identifier === touchId);
    if (!t) return;
    touchId = null;
    if (!touchCancelled) {
      const { vx, vy } = clientPosToView(canvas, scr, t);
      applyViewPos(vx, vy);
      setResult("ok");
    }
    if (sys?.mouse) {
      sys.mouse.lastClick = null;
      sys.mouse.buttons &= ~1;
    }
    e.preventDefault();
  };
  const onTouchCancel = () => {
    clearLp();
    touchId = null;
    touchCancelled = true;
  };

  sys._touchSelectMode = true;
  canvas?.addEventListener("mousemove", onMove);
  canvas?.addEventListener("mousedown", onDown);
  canvas?.addEventListener("touchstart", onTouchStart, { passive: false });
  canvas?.addEventListener("touchmove", onTouchMove, { passive: false });
  canvas?.addEventListener("touchend", onTouchEnd, { passive: false });
  canvas?.addEventListener("touchcancel", onTouchCancel);

  return () => {
    clearLp();
    sys._touchSelectMode = false;
    canvas?.removeEventListener("mousemove", onMove);
    canvas?.removeEventListener("mousedown", onDown);
    canvas?.removeEventListener("touchstart", onTouchStart);
    canvas?.removeEventListener("touchmove", onTouchMove);
    canvas?.removeEventListener("touchend", onTouchEnd);
    canvas?.removeEventListener("touchcancel", onTouchCancel);
  };
}

function drawWideTargetBox(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  const pulse = 0.72 + 0.28 * Math.sin(performance.now() * 0.008);
  ctx.fillStyle = `rgba(245, 200, 92, ${(0.18 * pulse).toFixed(3)})`;
  ctx.fillRect(x, y, size, size);
  ctx.strokeStyle = `rgba(255, 224, 130, ${(0.95 * pulse).toFixed(3)})`;
  ctx.lineWidth = 3;
  ctx.strokeRect(x + 1.5, y + 1.5, size - 3, size - 3);
  const cl = 14;
  ctx.strokeStyle = "#fff4cc";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(x - 2, y + cl); ctx.lineTo(x - 2, y - 2); ctx.lineTo(x + cl, y - 2);
  ctx.moveTo(x + size - cl, y - 2); ctx.lineTo(x + size + 2, y - 2); ctx.lineTo(x + size + 2, y + cl);
  ctx.moveTo(x - 2, y + size - cl); ctx.lineTo(x - 2, y + size + 2); ctx.lineTo(x + cl, y + size + 2);
  ctx.moveTo(x + size - cl, y + size + 2); ctx.lineTo(x + size + 2, y + size + 2); ctx.lineTo(x + size + 2, y + size - cl);
  ctx.stroke();
}

export class ModernCellSelect extends CellSelect {
  widePrompt = "";

  async select(x0: number, y0: number, cols: number, w: number, h: number, rows: number, init: number): Promise<number> {
    const { scr } = this.c;
    if (cols === 0x18 && rows === 0x18 && scr._wideSeaCam) {
      return this.selectWideSea(init);
    }
    return super.select(x0, y0, cols, w, h, rows, init);
  }

  // 16:9 宽屏幕海面目标格选择 (侦察 / 指定目的地等 24×24 窗口)
  async selectWideSea(init: number): Promise<number> {
    const { sys, scr } = this.c;
    const m = this.m;
    const cols = 0x18, rows = 0x18, span = 2;
    await m.waitRelease();
    let cur = Math.max(0, Math.min((rows - 2) * cols + (cols - span), init | 0));
    const promptText = this.widePrompt || "";
    this.widePrompt = "";

    const cellToScreen = (idx: number) => {
      const cam = scr._wideSeaCam;
      if (!cam) return null;
      const col = idx % cols, row = Math.trunc(idx / cols);
      let dx = (cam.vx1006 + col) - cam.baseWX;
      if (dx < -cam.worldW / 2) dx += cam.worldW;
      else if (dx > cam.worldW / 2) dx -= cam.worldW;
      const dy = (cam.vy1008 + row) - cam.baseWY;
      return {
        x: (dx - cam.camX) * cam.tile,
        y: (dy - cam.camY) * cam.tile,
        size: cam.tile * 2,
      };
    };

    const screenToCell = (vx: number, vy: number, clampToRange = false) => {
      const cam = scr._wideSeaCam;
      if (!cam || vx < 0 || vy < 0 || vx >= (cam.viewW || 1280) || vy >= (cam.viewH || 720)) return -1;
      const mx = Math.floor(cam.camX + (vx - cam.tile * 0.5) / cam.tile);
      const my = Math.floor(cam.camY + (vy - cam.tile * 0.5) / cam.tile);
      const wx = cam.baseWX + mx;
      const wy = cam.baseWY + my;
      let col = wx - cam.vx1006;
      if (col < -cam.worldW / 2) col += cam.worldW;
      else if (col > cam.worldW / 2) col -= cam.worldW;
      let row = wy - cam.vy1008;
      if (clampToRange) {
        col = Math.max(0, Math.min(cols - span, col));
        row = Math.max(0, Math.min(rows - span, row));
        return row * cols + col;
      }
      if (col < 0 || col > cols - span || row < 0 || row > rows - span) return -1;
      return row * cols + col;
    };

    const drawFn = (ctx: CanvasRenderingContext2D) => {
      const box = cellToScreen(cur);
      ctx.save();
      const tl = cellToScreen(0);
      if (tl && scr._wideSeaCam) {
        const rangePx = cols * scr._wideSeaCam.tile;
        ctx.strokeStyle = "rgba(230, 198, 124, 0.35)";
        ctx.lineWidth = 1.5;
        ctx.setLineDash([8, 6]);
        ctx.strokeRect(tl.x, tl.y, rangePx, rangePx);
        ctx.setLineDash([]);
      }
      if (box) drawWideTargetBox(ctx, box.x, box.y, box.size);
      ctx.restore();
    };

    let clickStatus: "ok" | "cancel" | null = null;
    const setStatus = (s: "ok" | "cancel") => {
      if (clickStatus === null) clickStatus = s;
    };
    const promptEl = createWidePromptBar(promptText, () => setStatus("cancel"));
    const applyPos = (vx: number, vy: number) => {
      const hov = screenToCell(vx, vy, true);
      if (hov >= 0 && hov !== cur) {
        cur = hov;
        scr.dirty = true;
      }
    };
    const detachPicker = attachWideCanvasPicker(scr.canvas, scr, sys, applyPos, setStatus);

    scr.wideOverlays.push(drawFn);
    scr.dirty = true;
    sys.mouseShow();
    let result = -1;
    let lastVx = -1, lastVy = -1;
    try {
      for (;;) {
        if (clickStatus === "cancel") { result = -1; break; }
        if (clickStatus === "ok") { result = cur; break; }
        const vx = sys.mouse?.vx ?? -1;
        const vy = sys.mouse?.vy ?? -1;
        if (vx !== lastVx || vy !== lastVy) {
          lastVx = vx; lastVy = vy;
          applyPos(vx, vy);
        }
        const k = m.readEvent();
        if (k === 0x1b || k === 0x30) { result = -1; break; }
        if (k === 0x0d) {
          if (m.mouseFlag) applyPos(vx, vy);
          result = cur; break;
        }
        const c = cur % cols;
        if (k === 0x1c || k === 0x36) cur += cols - span > c ? 1 : span - cols;
        else if (k === 0x1d || k === 0x34) cur += c > 0 ? -1 : cols - span;
        else if (k === 0x1e || k === 0x38) cur += cur >= cols ? -cols : (rows - 2) * cols;
        else if (k === 0x1f || k === 0x32) cur += (rows - 2) * cols > cur ? cols : (2 - rows) * cols;
        scr.dirty = true;
        await sys.poll();
      }
    } finally {
      promptEl?.remove();
      detachPicker();
      const idx = scr.wideOverlays.indexOf(drawFn);
      if (idx >= 0) scr.wideOverlays.splice(idx, 1);
      scr.dirty = true;
      await m.waitRelease();
      if (sys.mouse) sys.mouse.lastClick = null;
      sys.flush();
      sys.mouseHide();
    }
    return result;
  }

  // 16:9 全视口海面目标格选择（无 24×24 正方形框限制，全屏幕任意可见海面/港口/舰队皆可点击）
  async selectWideSeaWorld(initWX: number, initWY: number): Promise<{ wx: number; wy: number } | null> {
    const { sys, scr } = this.c;
    const m = this.m;
    const cam = scr._wideSeaCam;
    if (!cam) return null;
    await m.waitRelease();
    const viewCols = cam.viewCols ?? 40;
    const viewRows = cam.viewRows ?? 23;
    const worldW = cam.worldW ?? 0x870;
    const worldH = cam.worldH ?? 0x438;
    const maxCol = viewCols - 2;
    const maxRow = viewRows - 2;

    let initCol = initWX - cam.baseWX;
    if (initCol < -worldW / 2) initCol += worldW;
    else if (initCol > worldW / 2) initCol -= worldW;
    let curCol = Math.max(0, Math.min(maxCol, initCol | 0));
    let curRow = Math.max(0, Math.min(maxRow, (initWY - cam.baseWY) | 0));

    const promptText = this.widePrompt || "";
    this.widePrompt = "";

    const drawFn = (ctx: CanvasRenderingContext2D) => {
      const x = (curCol - (cam.camX ?? 0)) * cam.tile;
      const y = (curRow - (cam.camY ?? 0)) * cam.tile;
      const size = cam.tile * 2;
      ctx.save();
      drawWideTargetBox(ctx, x, y, size);
      ctx.restore();
    };

    let clickResult: "ok" | "cancel" | null = null;
    const setStatus = (s: "ok" | "cancel") => {
      if (clickResult === null) clickResult = s;
    };
    const promptEl = createWidePromptBar(promptText, () => setStatus("cancel"));
    const updateFromView = (vx: number, vy: number) => {
      if (vx < 0 || vy < 0) return;
      const nc = Math.max(0, Math.min(maxCol, Math.round((cam.camX ?? 0) + vx / cam.tile - 1)));
      const nr = Math.max(0, Math.min(maxRow, Math.round((cam.camY ?? 0) + vy / cam.tile - 1)));
      if (nc !== curCol || nr !== curRow) { curCol = nc; curRow = nr; scr.dirty = true; }
    };
    const detachPicker = attachWideCanvasPicker(scr.canvas, scr, sys, updateFromView, setStatus);

    scr.wideOverlays.push(drawFn);
    scr.dirty = true;
    sys.mouseShow();
    let ok = false;
    let lastVx = -1, lastVy = -1;
    try {
      for (;;) {
        if (clickResult === "cancel") { ok = false; break; }
        if (clickResult === "ok") { ok = true; break; }
        const vx = sys.mouse?.vx ?? -1;
        const vy = sys.mouse?.vy ?? -1;
        if (vx !== lastVx || vy !== lastVy) {
          lastVx = vx; lastVy = vy;
          updateFromView(vx, vy);
        }
        const k = m.readEvent();
        if (k === 0x1b || k === 0x30) { ok = false; break; }
        if (k === 0x0d) {
          if (m.mouseFlag) updateFromView(vx, vy);
          ok = true; break;
        }
        if (k === 0x1c || k === 0x36) curCol = curCol < maxCol ? curCol + 1 : 0;
        else if (k === 0x1d || k === 0x34) curCol = curCol > 0 ? curCol - 1 : maxCol;
        else if (k === 0x1e || k === 0x38) curRow = curRow > 0 ? curRow - 1 : maxRow;
        else if (k === 0x1f || k === 0x32) curRow = curRow < maxRow ? curRow + 1 : 0;
        scr.dirty = true;
        await sys.poll();
      }
    } finally {
      promptEl?.remove();
      detachPicker();
      const idx = scr.wideOverlays.indexOf(drawFn);
      if (idx >= 0) scr.wideOverlays.splice(idx, 1);
      scr.dirty = true;
      await m.waitRelease();
      if (sys.mouse) sys.mouse.lastClick = null;
      sys.flush();
      sys.mouseHide();
    }
    if (!ok) return null;
    const wx = (((cam.baseWX + curCol) % worldW) + worldW) % worldW;
    const wy = Math.max(0, Math.min(worldH - 1, cam.baseWY + curRow));
    return { wx, wy };
  }
}

export interface ModernNameInputContext extends NameInputContext {
  codec?: { decode(bytes: Uint8Array): string };
  modernUI?: {
    inputName(opts: {
      title: string;
      defaultValue: string;
      maxBytes: number;
      encode: (s: string) => Uint8Array;
    }): Promise<{ status: 1 | 2 | 3; bytes?: Uint8Array }>;
  };
}

export class ModernNameInput extends NameInput {
  declare c: ModernNameInputContext;
  _lastKind = 3;

  prompt(kind: number, n: number): void {
    this._lastKind = kind;
    if (this.c.modernUI) return;
    super.prompt(kind, n);
  }

  async run(dest: number, max: number): Promise<1 | 2 | 3> {
    if (this.c.modernUI) {
      const titles = ["请输入名字", "请输入姓氏", "请输入船名", "请输入名称"];
      const existing = this.c.codec ? decodeCleanCstr(this.c.codec, readCstrAtAddr(this.c.state.model, dest)) : "";
      const maxPayload = Math.max(4, max * 2);
      const res = await this.c.modernUI.inputName({
        title: titles[this._lastKind ?? 3] ?? "请输入名称",
        defaultValue: existing,
        maxBytes: maxPayload,
        encode: (s: string) => encodeUtf8FieldBytes(s, maxPayload),
      });
      if (res.status === 1 && res.bytes) {
        writeCstrAtAddr(this.c.state.model, dest, res.bytes);
      }
      return res.status;
    }
    return super.run(dest, max);
  }
}
