// ui/world_overlays.ts — 海面登陆点选框覆盖层
import type { LandingCell } from "../ports/protocol.ts";
import { Key, isCancelKey } from "../platform/keys.ts";
import { SEA_WORLD_W } from "../data/sea_map.ts";

/** 在海面上从候选格里选一个登陆点，返回 cells 的下标，取消返回 null */
export async function runWideLandingRectPicker(ctx: any, seaScene: any, cells: LandingCell[], promptText: string): Promise<number | null> {
  const { sys, menu, scr } = ctx;
  await menu.waitRelease();
  if (sys.mouse) sys.mouse.lastClick = null;

  const getCam = () => {
    if (scr._wideSeaCam) return scr._wideSeaCam;
    const vw = scr.viewW || 1280;
    const vh = scr.viewH || 760;
    const tile = 48;
    const F = seaScene.fleet;
    const baseWX = (((seaScene.wx(F) - Math.floor(vw / tile / 2 - 1)) % SEA_WORLD_W) + SEA_WORLD_W) % SEA_WORLD_W;
    const baseWY = Math.max(0, Math.min(1080 - vh / tile, seaScene.wy(F) - Math.floor(vh / tile / 2 - 1)));
    return {
      camX: 0,
      camY: 0,
      baseWX,
      baseWY,
      tile,
      viewW: vw,
      viewH: vh,
      worldViewX: seaScene.worldViewX,
      worldViewY: seaScene.worldViewY,
      worldW: SEA_WORLD_W,
    };
  };

  const toBox = (i: number) => {
    const cam = getCam();
    const { col, row } = cells[i];
    let dx = cam.worldViewX + col - cam.baseWX;
    if (dx < -cam.worldW / 2) dx += cam.worldW;
    else if (dx > cam.worldW / 2) dx -= cam.worldW;
    const dy = cam.worldViewY + row - cam.baseWY;
    const x0 = (dx - cam.camX) * cam.tile;
    const y0 = (dy - cam.camY) * cam.tile;
    return { x0, y0, x1: x0 + cam.tile, y1: y0 + cam.tile };
  };

  const firstValid = cells.findIndex(c => c.valid);
  let cur = firstValid >= 0 ? firstValid : 0;

  const drawFn = (c2d: CanvasRenderingContext2D) => {
    c2d.save();
    for (let i = 0; i < cells.length; i++) {
      if (i === cur) continue;
      const { x0, y0, x1, y1 } = toBox(i);
      const isValid = cells[i].valid;
      c2d.fillStyle = isValid ? "rgba(245, 200, 92, 0.14)" : "rgba(180, 195, 215, 0.04)";
      c2d.fillRect(x0, y0, x1 - x0, y1 - y0);
      c2d.strokeStyle = isValid ? "rgba(255, 224, 130, 0.82)" : "rgba(200, 210, 225, 0.24)";
      c2d.lineWidth = isValid ? 2.2 : 1.2;
      c2d.setLineDash([6, 4]);
      c2d.strokeRect(x0 + 1, y0 + 1, x1 - x0 - 2, y1 - y0 - 2);
      c2d.setLineDash([]);
    }
    const { x0, y0, x1, y1 } = toBox(cur);
    const pulse = 0.72 + 0.28 * Math.sin(performance.now() * 0.008);
    c2d.fillStyle = `rgba(245, 200, 92, ${(0.24 * pulse).toFixed(3)})`;
    c2d.fillRect(x0, y0, x1 - x0, y1 - y0);
    c2d.strokeStyle = `rgba(255, 232, 148, ${(0.98 * pulse).toFixed(3)})`;
    c2d.lineWidth = 3.5;
    c2d.strokeRect(x0 + 1.75, y0 + 1.75, x1 - x0 - 3.5, y1 - y0 - 3.5);
    const vw = scr.viewW || 1280;
    c2d.font = '700 15px "Microsoft YaHei UI", "PingFang SC", "Noto Sans SC", sans-serif';
    const pw = c2d.measureText(promptText).width + 36;
    const ph = 38;
    const px = (vw - pw) / 2;
    const py = 20;
    c2d.fillStyle = "rgba(246, 236, 212, 0.96)";
    c2d.strokeStyle = "#9c7432";
    c2d.lineWidth = 2;
    c2d.beginPath();
    c2d.roundRect(px, py, pw, ph, 8);
    c2d.fill();
    c2d.stroke();
    c2d.fillStyle = "#3d2817";
    c2d.textAlign = "center";
    c2d.textBaseline = "middle";
    c2d.fillText(promptText, vw / 2, py + ph / 2);
    c2d.restore();
  };

  const pointer = (mouse = sys.mouse) => ({ x: mouse?.vx ?? -1, y: mouse?.vy ?? -1 });
  const hitIdx = ({ x, y }: { x: number; y: number }) => {
    for (let i = 0; i < cells.length; i++) {
      const r = toBox(i);
      if (x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1) return i;
    }
    return -1;
  };
  const select = (i: number) => {
    if (i === cur) return;
    cur = i;
    scr.dirty = true;
  };

  let rightCancelled = false;
  const onContext = (e: MouseEvent) => {
    if (document.body?.dataset.uw2Modal === "open" || document.body?.dataset.uw2DialogChoice === "open") return;
    e.preventDefault();
    rightCancelled = true;
  };
  if (typeof window !== "undefined") window.addEventListener("contextmenu", onContext, true);
  scr.wideOverlays.push(drawFn);
  scr.dirty = true;

  const n = cells.length;
  let last = pointer();
  try {
    for (;;) {
      if (rightCancelled) return null;
      const pos = pointer();
      const hov = hitIdx(pos);
      if (pos.x !== last.x || pos.y !== last.y) {
        last = pos;
        if (hov >= 0) select(hov);
      }
      if (sys.mouse?.lastClick) {
        const hit = hitIdx(pointer(sys.mouse.lastClick));
        sys.mouse.lastClick = null;
        if (hit >= 0) {
          select(hit);
          return hit;
        }
        return null;
      }
      const k = menu.readEvent();
      if (isCancelKey(k)) return null;
      if (k === Key.ENTER) {
        if (!menu.mouseFlag) return cur;
        if (hov >= 0) {
          select(hov);
          return hov;
        }
        return null;
      }
      if (k === Key.NUM4 || k === Key.LEFT || k === Key.UP || k === Key.NUM8) select((cur + n - 1) % n);
      else if (k === Key.NUM6 || k === Key.RIGHT || k === Key.DOWN || k === Key.NUM2) select((cur + 1) % n);
      await sys.poll();
    }
  } finally {
    if (typeof window !== "undefined") window.removeEventListener("contextmenu", onContext, true);
    const idx = scr.wideOverlays.indexOf(drawFn);
    if (idx >= 0) scr.wideOverlays.splice(idx, 1);
    scr.dirty = true;
    if (sys.mouse) sys.mouse.lastClick = null;
    await menu.waitRelease();
  }
}
