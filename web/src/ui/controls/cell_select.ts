// ui/controls/cell_select.ts — 宽屏画布点选与选格输入
import type { CellPicker } from "../../ports/controls_api.ts";
import { clientPosToView, createWidePromptBar } from "./list_num.ts";
import type { MenuInput } from "./menu.ts";
import { Key, isCancelKey } from "../../platform/keys.ts";
import { SEA_WORLD_W, SEA_WORLD_H } from "../../data/sea_map.ts";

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

/** 海面选点与海战选格 */
export class CellSelect implements CellPicker {
  constructor(readonly c: CellSelectContext) {}
  get m(): MenuInput { return this.c.menu; }

  /**
   * 海战选格：视口里 13 列 × 12 行的六角格（每格 32×32，和视口左列奇偶不同的列下移半格）。
   * 鼠标坐标用 sys.mouse.x / y（海战视口内的逻辑像素）；方向键和 1 3 7 9 斜向键移动光标。
   * 返回格子序号（行 × 13 + 列），取消返回 -1。
   */
  async selectBattleCell(init: number, oddCamera: boolean, onCursor: (cur: number) => void): Promise<number> {
    const { sys } = this.c;
    const m = this.m;
    const C = 13, ROWS = 12, N = C * ROWS;
    const mod = (a: number, b: number): number => a - Math.trunc(a / b) * b;
    let cur = init < N ? init : 0;
    const set = (c: number): void => { cur = c; onCursor(cur); };
    const cellAt = (x: number, y: number): number => {
      if (x < 0 || y < 0) return -1;
      const col = x >> 5;
      if (col >= C) return -1;
      const top = ((col + (oddCamera ? 1 : 0)) & 1) ? 16 : 0;
      if (y < top) return -1;
      const row = (y - top) >> 5;
      return row < ROWS ? row * C + col : -1;
    };
    const inField = (x: number, y: number): boolean => x >= 0 && x < C * 32 && y >= 0 && y < 400;

    // 读一个输入：在格子上松开左键 = 确定，刚按下就在战场外 = 取消
    const readKey = async (): Promise<number> => {
      let lastX = -1, lastY = -1, hit = false;
      for (;;) {
        sys.rng.random(100);
        let k = m.readEvent();
        if (m.mouseFlag && k === Key.ENTER) {
          let first = true;
          for (;;) {
            const { x, y } = sys.mousePos();
            if (x !== lastX || y !== lastY) {
              lastX = x; lastY = y;
              const c = cellAt(x, y);
              hit = c >= 0;
              if (hit) set(c);
            }
            k = hit ? Key.ENTER : first && !inField(lastX, lastY) ? Key.ESC : 0;
            first = false;
            if (!sys.mouseAny()) break;
            await sys.poll();
          }
        }
        if (k) return k;
        await sys.poll();
      }
    };

    const ev = !oddCamera, col = (c: number): number => mod(mod(c, C), 2);
    const move = (k: number): void => {
      let c = cur;
      switch (k) {
        case Key.RIGHT: case Key.NUM6: if (mod(c + 1, C) !== 0 && c + 1 < N) c += 1; else c -= C - 1; break;
        case Key.LEFT: case Key.NUM4: if (mod(c, C) !== 0) c -= 1; else if (c - N + 1 !== 0) c += C - 1; else c -= 1; break;
        case Key.UP: case Key.NUM8: if (C <= c) c -= C; else c += N - C; break;
        case Key.DOWN: case Key.NUM2: if (C + c < N) c += C; else c += C - N; break;
        case Key.NUM1:
          if (mod(c, C) === 0 || (c < N && c >= N - C && mod(c, 2) === (ev ? 0 : 1))) c = N - C;
          else c += (col(c) !== 0) === ev ? C - 1 : -1;
          break;
        case Key.NUM3:
          if (mod(Math.abs(c - (C - 1)), C) === 0 || (c < N && c >= N - C && mod(c, 2) === (ev ? 0 : 1))) c = N - 1;
          else c += (col(c) === 0) === ev ? 1 : C + 1;
          break;
        case Key.NUM7:
          if (mod(c, C) === 0 || (c < C && mod(c, 2) === (ev ? 0 : 1))) c = 0;
          else c -= (col(c) === 0) === ev ? C + 1 : 1;
          break;
        case Key.NUM9:
          if (mod(Math.abs(c - (C - 1)), C) === 0 || (c < C && mod(c, 2) === (ev ? 0 : 1))) c = C - 1;
          else c += (col(c) === 0) === ev ? -(C - 1) : 1;
          break;
      }
      set(c);
      sys.flush();
    };

    await m.waitRelease();
    set(cur);
    let k: number;
    for (;;) {
      k = await readKey();
      move(k);
      if (k === Key.ENTER || isCancelKey(k)) break;
    }
    await m.waitRelease();
    await m.waitRelease();
    return k === Key.ENTER ? cur : -1;
  }

  // 16:9 全视口海面目标格选择（无 24×24 正方形框限制，全屏幕任意可见海面/港口/舰队皆可点击）
  async selectWideSeaWorld(initWX: number, initWY: number, promptText = ""): Promise<{ wx: number; wy: number } | null> {
    const { sys, scr } = this.c;
    const m = this.m;
    const cam = scr._wideSeaCam;
    if (!cam) return null;
    await m.waitRelease();
    const viewCols = cam.viewCols ?? 40;
    const viewRows = cam.viewRows ?? 23;
    const worldW = cam.worldW ?? SEA_WORLD_W;
    const worldH = cam.worldH ?? SEA_WORLD_H;
    const maxCol = viewCols - 2;
    const maxRow = viewRows - 2;

    let initCol = initWX - cam.baseWX;
    if (initCol < -worldW / 2) initCol += worldW;
    else if (initCol > worldW / 2) initCol -= worldW;
    let curCol = Math.max(0, Math.min(maxCol, initCol | 0));
    let curRow = Math.max(0, Math.min(maxRow, (initWY - cam.baseWY) | 0));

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
        if (isCancelKey(k)) { ok = false; break; }
        if (k === Key.ENTER) {
          if (m.mouseFlag) updateFromView(vx, vy);
          ok = true; break;
        }
        if (k === Key.RIGHT || k === Key.NUM6) curCol = curCol < maxCol ? curCol + 1 : 0;
        else if (k === Key.LEFT || k === Key.NUM4) curCol = curCol > 0 ? curCol - 1 : maxCol;
        else if (k === Key.UP || k === Key.NUM8) curRow = curRow > 0 ? curRow - 1 : maxRow;
        else if (k === Key.DOWN || k === Key.NUM2) curRow = curRow < maxRow ? curRow + 1 : 0;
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
