// ui/modern/world_overlays.ts — 海面登陆点选框与宽屏港图 Canvas 覆盖层
import { UI_FONT } from "../text_util.ts";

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

  const drawFn = (c2d: CanvasRenderingContext2D) => {
    c2d.save();
    for (let i = 0; i < menu.count; i++) {
      if (i === menu.cur) continue;
      const { x0, y0, x1, y1 } = toBox(i);
      c2d.fillStyle = "rgba(255, 224, 130, 0.10)";
      c2d.fillRect(x0, y0, x1 - x0, y1 - y0);
      c2d.strokeStyle = "rgba(255, 224, 130, 0.55)";
      c2d.lineWidth = 2;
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

export async function runWidePortMapOverlay(cmd: any): Promise<void> {
  const { scr, sys, menu, art } = cmd.c;
  const p = cmd.p;
  const sheetName = p.chipSetName || "portchip_0";
  const meta = art?.sheet?.(sheetName);
  const sheetImg = meta ? art.getImage(art.sheetUrl(sheetName)) : null;
  const lab = cmd.c.menuItems(0x3a);

  const X = p.hx + p.vx;
  const Y = p.hy + p.vy;
  let di = Math.trunc(X / 24);
  let si = Math.trunc(Y / 24);
  if (X % 24 < 12 ? di !== 0 : di === 3) di--;
  if (Y % 24 < 12 ? si !== 0 : si === 3) si--;
  const startCol = Math.max(0, Math.min(48, di * 24));
  const startRow = Math.max(0, Math.min(48, si * 24));
  const tilePx = 11;
  const mapPx = 48 * tilePx;
  const boxW = mapPx + 36;
  const boxH = mapPx + 66;
  const bx = Math.round((1280 - boxW) / 2);
  const by = Math.round((720 - boxH) / 2);
  const mx = bx + 18;
  const my = by + 48;

  const drawFn = (ctx: CanvasRenderingContext2D) => {
    ctx.save();
    ctx.fillStyle = "rgba(5, 11, 22, 0.58)";
    ctx.fillRect(0, 0, 1280, 720);
    ctx.fillStyle = "rgba(12, 26, 46, 0.96)";
    ctx.strokeStyle = "rgba(214, 174, 96, 0.88)";
    ctx.lineWidth = 2;
    ctx.fillRect(bx, by, boxW, boxH);
    ctx.strokeRect(bx, by, boxW, boxH);

    ctx.font = `700 17px ${UI_FONT}`;
    ctx.fillStyle = "#f2d89b";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const portName = cmd.dec(cmd.st.model.port(p.port).nameBytes);
    ctx.fillText(portName, bx + 18, by + 24);

    if (meta && sheetImg) {
      ctx.imageSmoothingEnabled = false;
      const scaleX = (sheetImg.naturalWidth || meta.w) / meta.w;
      const scaleY = (sheetImg.naturalHeight || meta.h) / meta.h;
      const useHdLayout = Boolean(cmd.c?.prefs?.hdPortTextures !== false && p.hdBaseMap && p.hdLayout);
      const M = useHdLayout ? p.hdBaseMap : p.map;
      for (let r = 0; r < 48; r++) {
        const mr = startRow + r;
        for (let c = 0; c < 48; c++) {
          const mc = startCol + c;
          const t = M[mr * 96 + mc];
          if (t < 0 || t >= meta.count) continue;
          const sx = (t % meta.cols) * meta.tileW * scaleX;
          const sy = Math.floor(t / meta.cols) * meta.tileH * scaleY;
          ctx.drawImage(sheetImg, sx, sy, meta.tileW * scaleX, meta.tileH * scaleY, mx + c * tilePx, my + r * tilePx, tilePx, tilePx);
        }
      }
      if (useHdLayout && Array.isArray(p.hdLayout?.buildings)) {
        for (const b of p.hdLayout.buildings) {
          const bbx = mx + (b.x - startCol) * tilePx;
          const bby = my + (b.y - startRow) * tilePx;
          const bw = b.w * tilePx;
          const bh = b.h * tilePx;
          if (bbx + bw <= mx || bbx >= mx + mapPx || bby + bh <= my || bby >= my + mapPx) continue;
          ctx.fillStyle = "#b85a3a";
          ctx.fillRect(
            Math.max(mx, bbx + 1),
            Math.max(my, bby + 1),
            Math.max(2, Math.min(mx + mapPx, bbx + bw - 1) - Math.max(mx, bbx + 1)),
            Math.max(2, Math.min(my + mapPx, bby + bh - 1) - Math.max(my, bby + 1)),
          );
          ctx.strokeStyle = "#3a1d12";
          ctx.lineWidth = 1;
          ctx.strokeRect(bbx + 1.5, bby + 1.5, Math.max(1, bw - 3), Math.max(1, bh - 3));
        }
      }
    }

    const hx = mx + (X - startCol) * tilePx + tilePx / 2;
    const hy = my + (Y - startRow) * tilePx + tilePx / 2;
    ctx.fillStyle = "#ff4d4d";
    ctx.beginPath();
    ctx.arc(hx, hy, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.font = `700 12px ${UI_FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let k = 0; k < 12; k++) {
      let text = "";
      if (k === 7) {
        if (!cmd.st.model.isGaiden || (p.port !== 4 && p.port !== 8)) continue;
        text = p.port === 4 ? "海盗总部" : "贝尔蒂家";
      } else {
        text = cmd.dec(lab[k]);
      }
      const dx = p.door[k * 2];
      const dy = p.door[k * 2 + 1];
      if (dx < startCol || dx >= startCol + 48 || dy < startRow || dy >= startRow + 48) continue;
      if (!text) continue;
      const lx = mx + (dx - startCol) * tilePx + tilePx / 2;
      const ly = Math.max(my + 12, my + (dy - startRow) * tilePx - 10);
      const tw = ctx.measureText(text).width + 12;
      ctx.fillStyle = "rgba(8, 18, 34, 0.88)";
      ctx.fillRect(lx - tw / 2, ly - 9, tw, 18);
      ctx.strokeStyle = "rgba(232, 194, 114, 0.9)";
      ctx.lineWidth = 1;
      ctx.strokeRect(lx - tw / 2, ly - 9, tw, 18);
      ctx.fillStyle = "#fff4d6";
      ctx.fillText(text, lx, ly + 1);
    }
    ctx.restore();
  };

  scr.wideOverlays.push(drawFn);
  scr.dirty = true;
  try {
    sys.flush();
    await menu.waitRelease();
    await menu.waitPress();
    await menu.waitRelease();
  } finally {
    const idx = scr.wideOverlays.indexOf(drawFn);
    if (idx >= 0) scr.wideOverlays.splice(idx, 1);
    scr.dirty = true;
  }
}
