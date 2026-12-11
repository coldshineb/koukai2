// ui/controls/cell_select.ts — 宽屏画布点选与选格输入
import type { CellPicker } from "../../ports/controls_api.ts";
import { clientPosToView, createWidePromptBar } from "./list_num.ts";
import type { MenuInput } from "./menu.ts";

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

export interface CellSelectContext {
  sys: any;
  scr: any;
  menu: MenuInput;
}

/** 海面选格：只支持 24×24 海面窗口（侦察 / 指定目的地），在海面镜头上点选 */
export class CellSelect implements CellPicker {
  widePrompt = "";

  constructor(readonly c: CellSelectContext) {}
  get m(): MenuInput { return this.c.menu; }

  async select(_x0: number, _y0: number, cols: number, _w: number, _h: number, rows: number, init: number): Promise<number> {
    const { scr } = this.c;
    if (cols === 0x18 && rows === 0x18 && scr._wideSeaCam) {
      return this.selectWideSea(init);
    }
    // 原版其余的选格窗口（航海图等原版画面）没有现代界面，按取消处理
    console.warn(`选格: 不支持的窗口 ${cols}×${rows}${scr._wideSeaCam ? "" : "（海面镜头未就绪）"}`);
    this.widePrompt = "";
    return -1;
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
      let dx = (cam.worldViewX + col) - cam.baseWX;
      if (dx < -cam.worldW / 2) dx += cam.worldW;
      else if (dx > cam.worldW / 2) dx -= cam.worldW;
      const dy = (cam.worldViewY + row) - cam.baseWY;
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
      let col = wx - cam.worldViewX;
      if (col < -cam.worldW / 2) col += cam.worldW;
      else if (col > cam.worldW / 2) col -= cam.worldW;
      let row = wy - cam.worldViewY;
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
    }
    if (!ok) return null;
    const wx = (((cam.baseWX + curCol) % worldW) + worldW) % worldW;
    const wy = Math.max(0, Math.min(worldH - 1, cam.baseWY + curRow));
    return { wx, wy };
  }
}
