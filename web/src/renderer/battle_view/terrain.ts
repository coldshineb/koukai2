// renderer/battle_view/terrain.ts — 海战类型、六角几何、海面、地形与战术标记
import { BattleCell, ROUTE_MARK, BATTLE_WIDTH, BATTLE_HEIGHT } from "../../model/battle_state.ts";


export interface BattleViewport {
  x: number;
  y: number;
  w: number;
  h: number;
  srcW: number;
  srcH: number;
  coreX?: number;
  coreY?: number;
  coreW?: number;
  coreH?: number;
  scale?: number;
  camX?: number;
  camY?: number;
  visCols?: number;
  visRows?: number;
}

interface ShipSmooth {
  visX: number;
  visY: number;
  prevX: number;
  prevY: number;
  moving: number;
}

interface BattleSmoothState {
  battle: any;
  lastMs: number;
  ships: Map<number, ShipSmooth>;
}

const WIND_RAD = [
  -Math.PI / 2,        // 0: 北
  -Math.PI / 6,        // 1: 东北
  Math.PI / 6,         // 2: 东南
  Math.PI / 2,         // 3: 南
  (5 * Math.PI) / 6,   // 4: 西南
  (-5 * Math.PI) / 6,  // 5: 西北
];

// 6 方向单位向量 (用于航线箭头绘制: 0=北, 1=东北, 2=东南, 3=南, 4=西南, 5=西北)
export const DIR_VEC: readonly [number, number][] = [
  [0, -1],
  [0.866, -0.5],
  [0.866, 0.5],
  [0, 1],
  [-0.866, 0.5],
  [-0.866, -0.5],
];

export const smoothStateBox: { v: BattleSmoothState | null } = { v: null };

export function battleModeFromTime(time: number, weather: number): "day" | "dawn" | "dusk" | "night" | "storm" | "overcast" {
  const w = weather & 15;
  if (w === 1) return "storm";
  if (w === 3) return "overcast";
  const t = time;
  if (t >= 24 && t < 48) return "day";
  if (t >= 12 && t < 24) return "dawn";
  if (t >= 48 && t < 60) return "dusk";
  return "night";
}

export function readyImg(im: HTMLImageElement | null | undefined): im is HTMLImageElement {
  return Boolean(im && im.complete && (im.naturalWidth || im.width) > 0);
}

/** 绘制精确无缝密铺的平顶六角形路径（匹配 32×32 奇偶半格错排矩阵: halfH=16, flatHalfW=10.67, tipHalfW=21.33） */
export function traceHex(ctx: CanvasRenderingContext2D, cx: number, cy: number, scale: number, shrink = 1.0) {
  const hh = 16 * scale * shrink;
  const a = 10.67 * scale * shrink;
  const r = 21.33 * scale * shrink;
  ctx.beginPath();
  ctx.moveTo(cx - a, cy - hh);
  ctx.lineTo(cx + a, cy - hh);
  ctx.lineTo(cx + r, cy);
  ctx.lineTo(cx + a, cy + hh);
  ctx.lineTo(cx - a, cy + hh);
  ctx.lineTo(cx - r, cy);
  ctx.closePath();
}

export function battleHexCenter(
  gx: number,
  gy: number,
  ox: number,
  oy: number,
  vp: BattleViewport,
  scale: number,
): [number, number] {
  const cx0 = vp.coreX ?? vp.x;
  const cy0 = vp.coreY ?? vp.y;
  const vx = (gx - ox) * 32 + 16;
  const vy = (gy - oy) * 32 + ((gx & 1) ? 16 : 0) + 16;
  return [cx0 + vx * scale, cy0 + vy * scale];
}

export function hexCenter(gx: number, gy: number, ox: number, oy: number, vp: BattleViewport, scale: number): [number, number] {
  return battleHexCenter(gx, gy, ox, oy, vp, scale);
}

export function visibleGridBounds(ox: number, oy: number, vp: BattleViewport) {
  const camX = vp.camX ?? ox;
  const camY = vp.camY ?? oy;
  const visCols = vp.visCols ?? 13;
  const visRows = vp.visRows ?? 12.5;
  return {
    minGx: Math.max(0, Math.floor(camX) - 1),
    maxGx: Math.min(BATTLE_WIDTH - 1, Math.ceil(camX + visCols) + 1),
    minGy: Math.max(0, Math.floor(camY) - 1),
    maxGy: Math.min(BATTLE_HEIGHT - 1, Math.ceil(camY + visRows) + 1),
  };
}

function hash2(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

export function drawAnimatedOcean(
  ctx: CanvasRenderingContext2D,
  vp: BattleViewport,
  scale: number,
  ox: number,
  oy: number,
  tSec: number,
  windDir: number,
  windStr: number,
  mode: ReturnType<typeof battleModeFromTime>,
) {
  // 1) 时段海洋底色梯度
  const grad = ctx.createLinearGradient(vp.x, vp.y, vp.x, vp.y + vp.h);
  if (mode === "night") {
    grad.addColorStop(0, "#091732");
    grad.addColorStop(0.52, "#10274f");
    grad.addColorStop(1, "#163668");
  } else if (mode === "dusk") {
    grad.addColorStop(0, "#1c2c54");
    grad.addColorStop(0.46, "#244c7a");
    grad.addColorStop(1, "#2c618a");
  } else if (mode === "dawn") {
    grad.addColorStop(0, "#1a3864");
    grad.addColorStop(0.5, "#22578a");
    grad.addColorStop(1, "#2c74a6");
  } else if (mode === "storm") {
    grad.addColorStop(0, "#0c1b2e");
    grad.addColorStop(0.5, "#142a43");
    grad.addColorStop(1, "#1b3654");
  } else if (mode === "overcast") {
    grad.addColorStop(0, "#16375a");
    grad.addColorStop(0.5, "#1e4b75");
    grad.addColorStop(1, "#265d8a");
  } else {
    grad.addColorStop(0, "#0c427c");
    grad.addColorStop(0.48, "#125ea2");
    grad.addColorStop(1, "#1a79bc");
  }
  ctx.fillStyle = grad;
  ctx.fillRect(vp.x, vp.y, vp.w, vp.h);

  // 2) 天光/日光/月光在海面的柔和漫反射光斑
  const sheen = ctx.createRadialGradient(
    vp.x + vp.w * (mode === "dusk" ? 0.78 : 0.68),
    vp.y + vp.h * 0.22,
    vp.w * 0.04,
    vp.x + vp.w * 0.58,
    vp.y + vp.h * 0.36,
    vp.w * 0.72,
  );
  if (mode === "dusk") {
    sheen.addColorStop(0, "rgba(255, 192, 118, 0.24)");
    sheen.addColorStop(0.45, "rgba(255, 152, 92, 0.08)");
    sheen.addColorStop(1, "rgba(255, 152, 92, 0)");
  } else if (mode === "dawn") {
    sheen.addColorStop(0, "rgba(255, 214, 210, 0.20)");
    sheen.addColorStop(0.5, "rgba(180, 210, 245, 0.06)");
    sheen.addColorStop(1, "rgba(180, 210, 245, 0)");
  } else if (mode === "night") {
    sheen.addColorStop(0, "rgba(166, 208, 255, 0.16)");
    sheen.addColorStop(0.5, "rgba(96, 146, 215, 0.05)");
    sheen.addColorStop(1, "rgba(96, 146, 215, 0)");
  } else if (mode === "storm") {
    sheen.addColorStop(0, "rgba(150, 185, 215, 0.08)");
    sheen.addColorStop(1, "rgba(150, 185, 215, 0)");
  } else {
    sheen.addColorStop(0, "rgba(128, 224, 255, 0.18)");
    sheen.addColorStop(0.5, "rgba(64, 178, 232, 0.06)");
    sheen.addColorStop(1, "rgba(64, 178, 232, 0)");
  }
  ctx.fillStyle = sheen;
  ctx.fillRect(vp.x, vp.y, vp.w, vp.h);

  // 3) 随风流动的宽阔柔和长涌带（无规整网格感）
  const wAng = WIND_RAD[windDir % 6] ?? 0;
  const speed = 11 + windStr * 3.8;
  const wx = Math.cos(wAng);
  const wy = Math.sin(wAng);
  const camX = vp.camX ?? ox;
  const camY = vp.camY ?? oy;
  const worldDriftX = tSec * speed * wx - camX * 32 * scale;
  const worldDriftY = tSec * speed * wy - camY * 32 * scale;

  ctx.save();
  const bandGap = 62 * scale * 0.72;
  const bandShift = (((worldDriftY * 0.6 + worldDriftX * 0.25) % bandGap) + bandGap) % bandGap;
  for (let i = -2; i <= Math.ceil(vp.h / bandGap) + 2; i++) {
    const by = vp.y + i * bandGap + bandShift;
    const isLight = (i & 1) === 0;
    ctx.strokeStyle = isLight
      ? (mode === "dusk" ? "rgba(255, 206, 146, 0.055)" : mode === "night" ? "rgba(145, 195, 255, 0.045)" : "rgba(156, 232, 255, 0.06)")
      : (mode === "night" || mode === "storm" ? "rgba(4, 10, 26, 0.11)" : "rgba(5, 34, 76, 0.09)");
    ctx.lineWidth = (18 + (i & 3) * 4) * scale * 0.55;
    ctx.beginPath();
    for (let px = -40; px <= vp.w + 40; px += 48) {
      const x = vp.x + px;
      const waveY = by + Math.sin((px - worldDriftX * 0.45) * 0.011 + i * 1.7 + tSec * 0.65) * 11 * scale * 0.6;
      if (px === -40) ctx.moveTo(x, waveY);
      else ctx.lineTo(x, waveY);
    }
    ctx.stroke();
  }

  // 4) 世界坐标锚定的自然抖动碎浪与日/月光粼粼波光
  const cellW = 54 * scale * 0.62;
  const cellH = 32 * scale * 0.62;
  const startCol = Math.floor(-worldDriftX / cellW) - 2;
  const endCol = Math.ceil((vp.w - worldDriftX) / cellW) + 2;
  const startRow = Math.floor(-worldDriftY / cellH) - 2;
  const endRow = Math.ceil((vp.h - worldDriftY) / cellH) + 2;

  const waveDarkRgb = mode === "night" || mode === "storm" ? "4, 12, 28" : "6, 38, 82";
  const waveCrestRgb =
    mode === "night" ? "165, 208, 255"
    : mode === "dusk" ? "255, 204, 140"
    : mode === "dawn" ? "255, 220, 214"
    : mode === "storm" ? "186, 212, 232"
    : "194, 242, 255";
  const glintRgb =
    mode === "night" ? "214, 234, 255"
    : mode === "dusk" ? "255, 228, 168"
    : mode === "storm" ? "216, 234, 248"
    : "242, 252, 255";

  ctx.lineCap = "round";
  for (let gy = startRow; gy <= endRow; gy++) {
    for (let gx = startCol; gx <= endCol; gx++) {
      const h1 = hash2(gx, gy);
      if (h1 < 0.24) continue; // 自然留白，打破任何阵列感
      const h2 = hash2(gx + 19.3, gy - 7.1);
      const h3 = hash2(gx - 31.7, gy + 13.9);
      const h4 = hash2(gx + 53.1, gy + 29.4);

      const cx = vp.x + (gx + 0.5 + (h2 - 0.5) * 0.84) * cellW + worldDriftX;
      const cy = vp.y + (gy + 0.5 + (h3 - 0.5) * 0.82) * cellH + worldDriftY;
      if (cx < vp.x - 45 || cx > vp.x + vp.w + 45 || cy < vp.y - 25 || cy > vp.y + vp.h + 25) continue;

      const breath = 0.5 + 0.5 * Math.sin(tSec * (1.15 + h4 * 1.15) + h1 * 6.283 + h2 * 4.1);
      const visAlpha = 0.28 + 0.72 * breath;
      const halfLen = (7 + h4 * 13) * scale * 0.62;
      const tilt = (h2 - 0.5) * 0.24;
      const dx = Math.cos(tilt) * halfLen;
      const dy = Math.sin(tilt) * halfLen;
      const lift = (1.1 + h3 * 2.1) * scale * 0.58;

      // 柔和暗波谷
      ctx.strokeStyle = `rgba(${waveDarkRgb}, ${(0.14 * visAlpha).toFixed(3)})`;
      ctx.lineWidth = Math.max(1.1, (1.4 + h3 * 1.1) * scale * 0.55);
      ctx.beginPath();
      ctx.moveTo(cx - dx, cy + 2.4 - dy);
      ctx.quadraticCurveTo(cx, cy + 2.4 - lift * 0.65, cx + dx, cy + 2.4 + dy);
      ctx.stroke();

      // 柔和亮水脊
      ctx.strokeStyle = `rgba(${waveCrestRgb}, ${(0.17 * visAlpha).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.9, (1.0 + h4 * 0.9) * scale * 0.55);
      ctx.beginPath();
      ctx.moveTo(cx - dx * 0.92, cy - dy * 0.92);
      ctx.quadraticCurveTo(cx, cy - lift, cx + dx * 0.92, cy + dy * 0.92);
      ctx.stroke();

      // 稀疏自然波光微闪（集中于受光侧）
      if (h1 > 0.76 && breath > 0.68) {
        const spark = (breath - 0.68) / 0.32;
        ctx.fillStyle = `rgba(${glintRgb}, ${(spark * (mode === "storm" ? 0.22 : 0.42)).toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(cx + (h3 - 0.5) * 4, cy - lift * 0.45, (2.6 + spark * 2.2) * scale * 0.55, 1.05 * scale * 0.55, tilt, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

export function drawTerrainAndHexGrid(
  ctx: CanvasRenderingContext2D,
  battle: any,
  vp: BattleViewport,
  scale: number,
  ox: number,
  oy: number,
  tSec: number,
  mode: ReturnType<typeof battleModeFromTime>,
  propsImg: HTMLImageElement | null,
) {
  const { minGx, maxGx, minGy, maxGy } = visibleGridBounds(ox, oy, vp);
  // 无人船所在格在原版里被标成不可通行 (bit7)，但仍是水格：按被标记前的地形绘制，不画陆地贴图
  const unmanned: Set<string> | undefined = battle._unmanned;
  const cellAt = (gx: number, gy: number): number => {
    const c = battle.combat.terrain[battle.mapAt(gx, gy)];
    return unmanned?.has(`${gx},${gy}`) ? c & ~BattleCell.BLOCKED : c;
  };
  // 1) 柔和六角战术底格（仅水格绘制，帮助玩家直观判读走位与炮击射程）
  ctx.save();
  ctx.strokeStyle = mode === "night" ? "rgba(170, 212, 255, 0.095)" : "rgba(255, 255, 255, 0.085)";
  ctx.lineWidth = 1;
  for (let gy = minGy; gy <= maxGy; gy++) {
    for (let gx = minGx; gx <= maxGx; gx++) {
      const cell = cellAt(gx, gy);
      if (cell & BattleCell.BLOCKED) continue;
      const [sx, sy] = hexCenter(gx, gy, ox, oy, vp, scale);
      traceHex(ctx, sx, sy, scale, 0.99);
      ctx.stroke();
    }
  }
  ctx.restore();

  // 2) 浅海翡翠晕染、动态岸浪与浅滩白沫
  const landQueue: { gx: number; gy: number; t: number; sx: number; sy: number }[] = [];
  for (let gy = minGy; gy <= maxGy; gy++) {
    for (let gx = minGx; gx <= maxGx; gx++) {
      const cell = cellAt(gx, gy);
      const t = cell & BattleCell.TILE_MASK;
      const isLand = Boolean(cell & BattleCell.BLOCKED) || t >= 2;
      if (!isLand) continue;
      const [sx, sy] = hexCenter(gx, gy, ox, oy, vp, scale);
      if (t === 3 && !(cell & BattleCell.BLOCKED)) {
        // 浅滩浪花区
        const pulse = 0.5 + 0.5 * Math.sin(tSec * 2.4 + gx * 1.1 + gy * 1.7);
        const rad = 20 * scale;
        const g = ctx.createRadialGradient(sx, sy, 2, sx, sy, rad);
        g.addColorStop(0, "rgba(86, 206, 224, 0.34)");
        g.addColorStop(1, "rgba(86, 206, 224, 0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(sx, sy, rad, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = `rgba(235, 250, 255, ${(0.28 + 0.25 * pulse).toFixed(2)})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(sx, sy + 2 * scale, (7 + 3 * pulse) * scale, Math.PI * 1.15, Math.PI * 1.85);
        ctx.stroke();
        continue;
      }
      // 暗礁/岛屿外围浅水圈与呼吸岸浪
      const surf = 0.5 + 0.5 * Math.sin(tSec * 2.2 + gx * 0.9 + gy * 1.4);
      const haloR = (t === 2 ? 23 : 28) * scale;
      const halo = ctx.createRadialGradient(sx, sy + 2 * scale, 4 * scale, sx, sy + 2 * scale, haloR);
      halo.addColorStop(0, "rgba(62, 198, 212, 0.42)");
      halo.addColorStop(0.65, "rgba(42, 168, 194, 0.18)");
      halo.addColorStop(1, "rgba(30, 140, 180, 0)");
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(sx, sy + 2 * scale, haloR, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = `rgba(232, 248, 255, ${(0.22 + 0.20 * surf).toFixed(2)})`;
      ctx.lineWidth = Math.max(1.2, 1.6 * scale * 0.6);
      ctx.beginPath();
      ctx.ellipse(sx, sy + 4 * scale, (17 + 2.2 * surf) * scale, (11.5 + 1.6 * surf) * scale, 0, 0, Math.PI * 2);
      ctx.stroke();

      landQueue.push({ gx, gy, t, sx, sy });
    }
  }

  // 3) 按纵深绘制手绘高清暗礁、松林悬崖与森林岛屿 (battle_terrain_props.png: 4×1, 128×128/格)
  landQueue.sort((a, b) => a.sy - b.sy);
  if (propsImg) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    for (const item of landQueue) {
      let propIdx = 1;
      let mult = 1.36;
      if (item.t === 2) {
        propIdx = 0; // 暗礁
        mult = 1.24;
      } else if (item.t === 4) {
        propIdx = 2; // 密林岛屿内部
        mult = 1.48;
      } else {
        propIdx = ((item.gx * 7 + item.gy * 13) & 1) ? 1 : 3; // 海岸悬崖正/镜像
        mult = 1.38;
      }
      const sz = 32 * scale * mult;
      ctx.drawImage(propsImg, propIdx * 128, 0, 128, 128, item.sx - sz * 0.5, item.sy - sz * 0.56, sz, sz);
    }
  }
}

export function drawTacticalMarks(
  ctx: CanvasRenderingContext2D,
  battle: any,
  vp: BattleViewport,
  scale: number,
  ox: number,
  oy: number,
  tSec: number,
) {
  const marks: Map<string, number> | undefined = battle._marks;
  const pulse = 0.5 + 0.5 * Math.sin(tSec * 5.2);

  const { minGx, maxGx, minGy, maxGy } = visibleGridBounds(ox, oy, vp);
  if (marks && marks.size > 0) {
    for (const [key, t] of marks.entries()) {
      const comma = key.indexOf(",");
      if (comma < 0) continue;
      const gx = Number(key.slice(0, comma));
      const gy = Number(key.slice(comma + 1));
      if (gx < minGx || gx > maxGx || gy < minGy || gy > maxGy) continue;
      const [sx, sy] = hexCenter(gx, gy, ox, oy, vp, scale);

      ctx.save();
      if (t & ROUTE_MARK) {
        // 已规划航线节点 + 方向箭头
        const dir = t & 7;
        const [dx, dy] = DIR_VEC[dir % 6] || [0, -1];
        traceHex(ctx, sx, sy, scale, 0.90);
        ctx.fillStyle = "rgba(86, 212, 255, 0.24)";
        ctx.fill();
        ctx.strokeStyle = "rgba(176, 240, 255, 0.88)";
        ctx.lineWidth = Math.max(1.5, 1.8 * scale * 0.65);
        ctx.stroke();

        // 方向锐角箭头
        const ang = Math.atan2(dy, dx);
        ctx.translate(sx, sy);
        ctx.rotate(ang);
        const r = 8.5 * scale;
        ctx.fillStyle = "#fff1a8";
        ctx.strokeStyle = "#1b3a5c";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(r, 0);
        ctx.lineTo(-r * 0.65, -r * 0.62);
        ctx.lineTo(-r * 0.25, 0);
        ctx.lineTo(-r * 0.65, r * 0.62);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (t === 1) {
        // 第一步可达格 / 我方选中船
        traceHex(ctx, sx, sy, scale, 0.92);
        ctx.fillStyle = `rgba(56, 224, 152, ${(0.20 + 0.08 * pulse).toFixed(2)})`;
        ctx.fill();
        ctx.strokeStyle = "#6ef7be";
        ctx.lineWidth = Math.max(1.8, 2.2 * scale * 0.65);
        ctx.stroke();
      } else if (t === 2) {
        // 后续可达格 / 可检视目标
        traceHex(ctx, sx, sy, scale, 0.91);
        ctx.fillStyle = "rgba(92, 184, 255, 0.16)";
        ctx.fill();
        ctx.strokeStyle = "rgba(148, 218, 255, 0.72)";
        ctx.lineWidth = Math.max(1.2, 1.5 * scale * 0.65);
        ctx.stroke();
      } else if (t === 3) {
        // 炮击射程内敌舰：琥珀金准星六角框
        traceHex(ctx, sx, sy, scale, 0.94);
        ctx.fillStyle = `rgba(255, 192, 56, ${(0.22 + 0.10 * pulse).toFixed(2)})`;
        ctx.fill();
        ctx.strokeStyle = "#ffd666";
        ctx.lineWidth = Math.max(2.0, 2.4 * scale * 0.65);
        ctx.stroke();
      } else if (t === 4) {
        // 接舷白刃目标：猩红警示六角框
        traceHex(ctx, sx, sy, scale, 0.94);
        ctx.fillStyle = `rgba(255, 72, 82, ${(0.24 + 0.10 * pulse).toFixed(2)})`;
        ctx.fill();
        ctx.strokeStyle = "#ff6b74";
        ctx.lineWidth = Math.max(2.2, 2.6 * scale * 0.65);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  // 当前正在选格 (pickCell) 的鼠标/键盘呼吸金框
  if (battle._pickActive) {
    const cur = battle._pickCursor;
    if (cur >= 0 && cur < 156) {
      const gx = ox + (cur % 13);
      const gy = oy + Math.floor(cur / 13);
      const [sx, sy] = hexCenter(gx, gy, ox, oy, vp, scale);
      ctx.save();
      traceHex(ctx, sx, sy, scale, 0.96);
      ctx.fillStyle = `rgba(255, 232, 128, ${(0.14 + 0.10 * pulse).toFixed(2)})`;
      ctx.fill();
      ctx.strokeStyle = "#fff099";
      ctx.lineWidth = Math.max(2.2, 2.8 * scale * 0.65);
      ctx.shadowColor = "rgba(255, 220, 96, 0.85)";
      ctx.shadowBlur = 10;
      ctx.stroke();
      ctx.restore();
    }
  }
}
