// ui/modern/world_overlays.ts — 海面登陆点选框覆盖层

export async function runWideLandingRectPicker(ctx: any, seaScene: any, promptText: string): Promise<number> {
  const { sys, menu, scr } = ctx;
  await menu.waitRelease();
  if (sys.mouse) sys.mouse.lastClick = null;
  if (menu.count <= menu.cur) menu.cur = 0;

  const getCam = () => {
    if (scr._wideSeaCam) return scr._wideSeaCam;
    const vw = scr.viewW || 1280;
    const vh = scr.viewH || 760;
    const tile = 48;
    const F = seaScene.fleet;
    const baseWX = (((seaScene.wx(F) - Math.floor(vw / tile / 2 - 1)) % 0x870) + 0x870) % 0x870;
    const baseWY = Math.max(0, Math.min(1080 - vh / tile, seaScene.wy(F) - Math.floor(vh / tile / 2 - 1)));
    return {
      camX: 0,
      camY: 0,
      baseWX,
      baseWY,
      tile,
      viewW: vw,
      viewH: vh,
      vx1006: seaScene.vx1006,
      vy1008: seaScene.vy1008,
      worldW: 0x870,
    };
  };

  const toBox = (i: number) => {
    const cam = getCam();
    const r = menu.rects[i];
    const col = Math.trunc((r.x0 - 0x60) / 16);
    const row = Math.trunc((r.y0 - 8) / 16);
    let dx = cam.vx1006 + col - cam.baseWX;
    if (dx < -cam.worldW / 2) dx += cam.worldW;
    else if (dx > cam.worldW / 2) dx -= cam.worldW;
    const dy = cam.vy1008 + row - cam.baseWY;
    const x0 = (dx - cam.camX) * cam.tile;
    const y0 = (dy - cam.camY) * cam.tile;
    const scale = cam.tile / 16;
    return { x0, y0, x1: x0 + (r.x1 - r.x0) * scale, y1: y0 + (r.y1 - r.y0) * scale };
  };

  const valid: number[] = Array.isArray(seaScene?._validLandIndices) ? seaScene._validLandIndices : [];
  const validSet = valid.length ? new Set(valid) : null;
  if (validSet && !validSet.has(menu.cur)) menu.cur = valid[0];

  const drawFn = (c2d: CanvasRenderingContext2D) => {
    c2d.save();
    for (let i = 0; i < menu.count; i++) {
      if (i === menu.cur) continue;
      const { x0, y0, x1, y1 } = toBox(i);
      const isValid = !validSet || validSet.has(i);
      c2d.fillStyle = isValid ? "rgba(245, 200, 92, 0.14)" : "rgba(180, 195, 215, 0.04)";
      c2d.fillRect(x0, y0, x1 - x0, y1 - y0);
      c2d.strokeStyle = isValid ? "rgba(255, 224, 130, 0.82)" : "rgba(200, 210, 225, 0.24)";
      c2d.lineWidth = isValid ? 2.2 : 1.2;
      c2d.setLineDash([6, 4]);
      c2d.strokeRect(x0 + 1, y0 + 1, x1 - x0 - 2, y1 - y0 - 2);
      c2d.setLineDash([]);
    }
    const { x0, y0, x1, y1 } = toBox(menu.cur);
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
    for (let i = 0; i < menu.count; i++) {
      const r = toBox(i);
      if (x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1) return i;
    }
    return -1;
  };
  const select = (i: number) => {
    if (i === menu.cur) return;
    menu.prev = menu.cur;
    menu.cur = i;
    scr.dirty = true;
  };

  let rightCancelled = false;
  const onContext = (e: MouseEvent) => {
    if (document.body?.dataset.uw2Modal === "open" || document.body?.dataset.uw2DialogChoice === "open") return;
    e.preventDefault();
    rightCancelled = true;
  };
  sys.mouseShow();
  if (typeof window !== "undefined") window.addEventListener("contextmenu", onContext, true);
  scr.wideOverlays.push(drawFn);
  scr.dirty = true;

  let last = pointer();
  try {
    for (;;) {
      if (rightCancelled) return 0xff;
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
        return 0xff;
      }
      const k = menu.readEvent();
      if (k === 0x1b || k === 0x30) return 0xff;
      if (k === 0x0d) {
        if (!menu.mouseFlag) return menu.cur;
        if (hov >= 0) {
          select(hov);
          return hov;
        }
        return 0xff;
      }
      if (k === 0x34 || k === 0x1d || k === 0x1e || k === 0x38) select((menu.cur + menu.count - 1) % menu.count);
      else if (k === 0x36 || k === 0x1c || k === 0x1f || k === 0x32) select((menu.cur + 1) % menu.count);
      await sys.poll();
    }
  } finally {
    if (typeof window !== "undefined") window.removeEventListener("contextmenu", onContext, true);
    const idx = scr.wideOverlays.indexOf(drawFn);
    if (idx >= 0) scr.wideOverlays.splice(idx, 1);
    scr.dirty = true;
    if (sys.mouse) sys.mouse.lastClick = null;
    await menu.waitRelease();
    sys.mouseHide();
  }
}
