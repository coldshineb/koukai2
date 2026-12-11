// renderer/battle_view/units.ts — 战船、炮火与大气收尾
import { fortressSpriteIndex, isSeaFortressType } from "../../domain/gaiden_fortress.ts";
import { shipSlotByRef } from "../../model/world_helpers.ts";
import { type BattleViewport, visibleGridBounds, smoothStateBox, hexCenter, traceHex, DIR_VEC, battleModeFromTime } from "./terrain.ts";
import { ShipOrder, Affiliation } from "../../model/battle_state.ts";
import { ShipFlag } from "../../model/flags.ts";

export function drawBattleShips(
  ctx: CanvasRenderingContext2D,
  battle: any,
  vp: BattleViewport,
  scale: number,
  ox: number,
  oy: number,
  tSec: number,
  dt: number,
  shipsImg: HTMLImageElement,
  fortressImg: HTMLImageElement | null,
) {
  const m = battle.m;
  const activeShipAddr = battle.combat.activeShipId;
  const hoverShipAddr = battle._hoverShip || 0;
  const selectedShipAddr = battle._selectedShip || 0;
  const { minGx, maxGx, minGy, maxGy } = visibleGridBounds(ox, oy, vp);
  const cx0 = vp.coreX ?? vp.x;
  const cy0 = vp.coreY ?? vp.y;

  if (!smoothStateBox.v || smoothStateBox.v.battle !== battle || dt > 250) {
    smoothStateBox.v = { battle, lastMs: performance.now(), ships: new Map() };
  }
  const smoothMap = smoothStateBox.v.ships;
  const lerpAlpha = 1 - Math.exp((-16 * dt) / 1000);

  interface ShipRenderItem {
    B: number;
    sx: number;
    sy: number;
    moving: number;
    dir: number;
    fl: number;
    isPlayerSide: boolean;
    isAllyReinforce: boolean;
    isFlag: boolean;
    slotIdx: number;
    crew: number;
    dur: number;
    maxDur: number;
    spriteIdx: number;
    isFortress: boolean;
    fortressIdx: number;
    destroyed: boolean;
  }

  const list: ShipRenderItem[] = [];
  const seen = new Set<number>();

  for (let k = 0; k < 4; k++) {
    const E = k + 1;
    const flagAddr = battle.combat.fleet(E).flagshipId;
    for (let B = flagAddr; B; B = battle.combat.ship(B).nextShipId) {
      const slotRef = battle.combat.ship(B).slotRef;
      if (!slotRef) continue;
      const S = shipSlotByRef(m, slotRef);
      const shipRec = m.ship(S.ship);
      const shipType = shipRec.type;
      const isFort = Boolean(m.isGaiden && isSeaFortressType(shipType));
      const destroyed = !S.durability || Boolean(battle.combat.ship(B).orders & ShipOrder.OUT);
      if (destroyed && !isFort) continue;

      const [gx, gy] = battle.pos(B);
      const [targetX, targetY] = hexCenter(gx, gy, ox, oy, vp, scale);
      // 跳过视口外超过 2 格的船
      if (gx < minGx - 1 || gx > maxGx + 1 || gy < minGy - 1 || gy > maxGy + 1) {
        smoothMap.delete(B);
        continue;
      }

      seen.add(B);
      let sm = smoothMap.get(B);
      if (!sm || Math.hypot(gx - sm.prevX, gy - sm.prevY) > 2.2) {
        sm = { visX: gx, visY: gy, prevX: gx, prevY: gy, moving: 0 };
        smoothMap.set(B, sm);
      } else {
        if (gx !== sm.prevX || gy !== sm.prevY) {
          sm.prevX = gx;
          sm.prevY = gy;
          sm.moving = 1;
        }
        sm.visX += (gx - sm.visX) * lerpAlpha;
        sm.visY += (gy - sm.visY) * lerpAlpha;
        const rem = Math.hypot(gx - sm.visX, gy - sm.visY);
        if (rem < 0.015) {
          sm.visX = gx;
          sm.visY = gy;
          sm.moving = Math.max(0, sm.moving - dt * 0.004);
        } else {
          sm.moving = 1;
        }
      }

      // 将平滑网格坐标换算回屏幕像素（保持六角格奇偶纵偏移平滑过渡）
      const vx = (sm.visX - ox) * 32 + 16;
      const fracX = sm.visX - Math.floor(sm.visX);
      const par0 = (Math.floor(sm.visX) & 1) ? 16 : 0;
      const par1 = ((Math.floor(sm.visX) + 1) & 1) ? 16 : 0;
      const staggerY = par0 + (par1 - par0) * fracX;
      const vy = (sm.visY - oy) * 32 + staggerY + 16;
      const sx = cx0 + vx * scale;
      const sy = cy0 + vy * scale;

      const fl = battle.combat.ship(B).affiliation;
      const isPlayerSide = Boolean(fl & Affiliation.PLAYER_SIDE);
      const isAllyReinforce = isPlayerSide && Boolean(fl & Affiliation.REINFORCEMENT);
      const dir = battle.combat.ship(B).direction % 6;
      let spriteRow = isPlayerSide ? 0 : 1;
      if (!(shipRec.flags & ShipFlag.LARGE)) spriteRow += 2;

      list.push({
        B,
        sx: Math.abs(sx - targetX) < 0.5 ? targetX : sx,
        sy: Math.abs(sy - targetY) < 0.5 ? targetY : sy,
        moving: sm.moving,
        dir,
        fl,
        isPlayerSide,
        isAllyReinforce,
        isFlag: flagAddr === B,
        slotIdx: fl & Affiliation.INDEX_MASK,
        crew: S.crew,
        dur: S.durability,
        maxDur: S.maxDurability,
        spriteIdx: spriteRow * 6 + dir,
        isFortress: isFort,
        fortressIdx: isFort ? fortressSpriteIndex(shipType, destroyed) : 0,
        destroyed,
      });
    }
  }

  for (const key of smoothMap.keys()) {
    if (!seen.has(key)) smoothMap.delete(key);
  }

  list.sort((a, b) => a.sy - b.sy);

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  for (const sh of list) {
    const bob = sh.isFortress ? 0 : Math.sin(tSec * 2.2 + sh.B * 0.13) * 1.6 * scale;
    const drawY = sh.sy + bob;
    const isActing = sh.B === activeShipAddr && !sh.destroyed;

    // 1) 当前行动 / 选中设置 / 鼠标悬停舰船光环
    if (sh.B === selectedShipAddr && !sh.destroyed) {
      const p = 0.5 + 0.5 * Math.sin(tSec * 5.2);
      ctx.save();
      traceHex(ctx, sh.sx, sh.sy, scale, 0.92);
      ctx.fillStyle = `rgba(255, 224, 102, ${(0.16 + 0.08 * p).toFixed(2)})`;
      ctx.fill();
      ctx.strokeStyle = "#ffe066";
      ctx.lineWidth = Math.max(2.0, 2.5 * scale * 0.65);
      ctx.stroke();
      ctx.restore();
    } else if (sh.B === hoverShipAddr && !sh.destroyed) {
      ctx.save();
      traceHex(ctx, sh.sx, sh.sy, scale, 0.90);
      ctx.fillStyle = "rgba(125, 224, 255, 0.14)";
      ctx.fill();
      ctx.strokeStyle = "rgba(148, 232, 255, 0.88)";
      ctx.lineWidth = Math.max(1.6, 2.0 * scale * 0.62);
      ctx.stroke();
      ctx.restore();
    } else if (isActing) {
      const p = 0.5 + 0.5 * Math.sin(tSec * 4.5);
      ctx.save();
      ctx.strokeStyle = sh.isPlayerSide ? `rgba(255, 232, 118, ${(0.55 + 0.35 * p).toFixed(2)})` : `rgba(255, 110, 110, ${(0.55 + 0.35 * p).toFixed(2)})`;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.ellipse(sh.sx, sh.sy + 5 * scale, 16 * scale, 10 * scale, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 2) 船体吃水波纹与航行白浪尾迹
    if (!sh.isFortress) {
      const rip = 0.5 + 0.5 * Math.sin(tSec * 2.8 + sh.B * 0.21);
      ctx.save();
      ctx.strokeStyle = `rgba(220, 246, 255, ${(0.20 + 0.14 * rip).toFixed(2)})`;
      ctx.lineWidth = Math.max(1.1, 1.4 * scale * 0.6);
      ctx.beginPath();
      ctx.ellipse(sh.sx, sh.sy + 6 * scale, (13.5 + 2.0 * rip) * scale, (6.5 + 1.0 * rip) * scale, 0, 0, Math.PI * 2);
      ctx.stroke();

      if (sh.moving > 0.05) {
        const [dx, dy] = DIR_VEC[sh.dir % 6] || [0, -1];
        ctx.strokeStyle = `rgba(235, 250, 255, ${(0.45 * sh.moving).toFixed(2)})`;
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.moveTo(sh.sx - dx * 6 * scale, sh.sy + 5 * scale - dy * 6 * scale);
        ctx.lineTo(sh.sx - dx * 20 * scale, sh.sy + 5 * scale - dy * 20 * scale);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 3) 船体本体 + 斜向水面投影与水面倒影
    if (sh.isFortress) {
      if (fortressImg) {
        const sz = 36 * scale;
        const col = sh.fortressIdx % 7;
        const row = Math.floor(sh.fortressIdx / 7);
        const tw = Math.floor((fortressImg.naturalWidth || fortressImg.width) / 7);
        const th = Math.floor((fortressImg.naturalHeight || fortressImg.height) / 2);
        ctx.drawImage(fortressImg, col * tw, row * th, tw, th, sh.sx - sz * 0.5, sh.sy - sz * 0.5, sz, sz);
      }
    } else {
      const col = sh.spriteIdx % 6;
      const row = Math.floor(sh.spriteIdx / 6);
      const sz = 32 * scale * 1.48;

      // 柔和倾斜水面投影
      ctx.save();
      ctx.fillStyle = "rgba(4, 14, 34, 0.34)";
      ctx.beginPath();
      ctx.ellipse(sh.sx - 4 * scale, sh.sy + 7.5 * scale, sz * 0.34, sz * 0.16, -0.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // 柔和倒影
      ctx.save();
      ctx.globalAlpha = 0.22;
      ctx.translate(sh.sx, sh.sy + 11.5 * scale);
      ctx.scale(1, -0.42);
      ctx.drawImage(shipsImg, col * 128, row * 128, 128, 128, -sz * 0.5, -sz * 0.60, sz, sz);
      ctx.restore();

      // 高清手绘战船本体
      ctx.drawImage(shipsImg, col * 128, row * 128, 128, 128, sh.sx - sz * 0.5, drawY - sz * 0.56, sz, sz);
    }

    // 4) 清晰现代舰号角标与受损耐久血条
    if (!sh.destroyed) {
      const badgeX = sh.sx + ((sh.fl & Affiliation.REINFORCEMENT_SLOT) ? 10 : -11) * scale;
      const badgeY = drawY - 12 * scale;
      const bw = (sh.isFlag ? 20 : 15) * Math.max(0.85, scale * 0.62);
      const bh = 13 * Math.max(0.85, scale * 0.62);

      ctx.save();
      if (!sh.crew) {
        ctx.fillStyle = "rgba(42, 48, 58, 0.88)";
        ctx.strokeStyle = "#94a3b8";
      } else if (sh.isPlayerSide) {
        ctx.fillStyle = sh.isAllyReinforce ? "rgba(16, 110, 82, 0.92)" : "rgba(24, 68, 138, 0.92)";
        ctx.strokeStyle = sh.isFlag ? "#ffd859" : "#93c5fd";
      } else {
        ctx.fillStyle = "rgba(148, 28, 36, 0.92)";
        ctx.strokeStyle = sh.isFlag ? "#ffd859" : "#fca5a5";
      }
      ctx.lineWidth = sh.isFlag ? 1.6 : 1.1;
      ctx.beginPath();
      ctx.roundRect(badgeX - bw * 0.5, badgeY - bh * 0.5, bw, bh, 4);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = sh.isFlag ? "#ffe87a" : "#ffffff";
      ctx.font = `700 ${Math.round(9.5 * Math.max(0.85, scale * 0.62))}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const label = !sh.crew ? "×" : sh.isFlag ? `★${sh.slotIdx}` : String(sh.slotIdx);
      ctx.fillText(label, badgeX, badgeY + 0.5);

      // 受损时在船底显示精致小血条
      if (sh.maxDur > 0 && sh.dur < sh.maxDur) {
        const pct = Math.max(0, Math.min(1, sh.dur / sh.maxDur));
        const barW = 22 * scale * 0.85;
        const barH = Math.max(3, 3.5 * scale * 0.6);
        const bx = sh.sx - barW * 0.5;
        const by = sh.sy + 11 * scale;
        ctx.fillStyle = "rgba(8, 16, 30, 0.78)";
        ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);
        ctx.fillStyle = pct < 0.35 ? "#ef4444" : pct < 0.68 ? "#f59e0b" : "#34d399";
        ctx.fillRect(bx, by, barW * pct, barH);
      }
      ctx.restore();
    }
  }
}

export function drawCombatFx(
  ctx: CanvasRenderingContext2D,
  battle: any,
  vp: BattleViewport,
  scale: number,
  ox: number,
  oy: number,
  fxLgImg: HTMLImageElement | null,
  fxSmImg: HTMLImageElement | null,
  ballImg: HTMLImageElement | null,
  boardImg: HTMLImageElement | null,
) {
  const fx = battle._fx;
  if (!fx) return;

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  const cx0 = vp.coreX ?? vp.x;
  const cy0 = vp.coreY ?? vp.y;

  // 1) 炮弹飞行轨迹 + 硝烟尾迹 + 海面投影
  if (fx.ball) {
    const b = fx.ball;
    const trail: [number, number][] = b.trail || [];
    for (let i = 0; i < trail.length; i++) {
      const [tvx, tvy] = trail[i];
      const frac = (i + 1) / Math.max(1, trail.length);
      const px = cx0 + tvx * scale;
      const py = cy0 + tvy * scale;
      ctx.fillStyle = `rgba(232, 236, 244, ${(frac * 0.42).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(px, py, (2.2 + (1 - frac) * 3.8) * scale * 0.65, 0, Math.PI * 2);
      ctx.fill();
    }

    const bx = cx0 + b.vx * scale;
    const by = cy0 + b.vy * scale;
    // 炮弹贴海投影
    const totalD = Math.max(1, Math.hypot(b.x1 - b.x0, b.y1 - b.y0));
    const curD = Math.hypot(b.vx - b.x0, b.vy - b.y0);
    const tLin = Math.max(0, Math.min(1, curD / totalD));
    const seaX = cx0 + (b.x0 + (b.x1 - b.x0) * tLin) * scale;
    const seaY = cy0 + (b.y0 + (b.y1 - b.y0) * tLin) * scale + 6 * scale;
    ctx.fillStyle = "rgba(4, 12, 28, 0.38)";
    ctx.beginPath();
    ctx.ellipse(seaX, seaY, 4.5 * scale * 0.65, 2.5 * scale * 0.65, 0, 0, Math.PI * 2);
    ctx.fill();

    // 炽热光晕 + 铁制炮弹
    const glow = ctx.createRadialGradient(bx, by, 1, bx, by, 11 * scale * 0.65);
    glow.addColorStop(0, "rgba(255, 210, 120, 0.72)");
    glow.addColorStop(1, "rgba(255, 120, 40, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(bx, by, 11 * scale * 0.65, 0, Math.PI * 2);
    ctx.fill();

    const bSz = 11 * scale;
    if (ballImg) {
      ctx.drawImage(ballImg, bx - bSz * 0.5, by - bSz * 0.5, bSz, bSz);
    } else {
      ctx.fillStyle = "#262c38";
      ctx.beginPath();
      ctx.arc(bx, by, bSz * 0.42, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 2) 炮击命中爆炸火球 + 落水冲天浪柱
  if (fx.impact) {
    const imp = fx.impact;
    const [sx, sy] = hexCenter(imp.tx, imp.ty, ox, oy, vp, scale);

    if (imp.smFrame >= 0) {
      const smOffX = (imp.smOffset ? 8 : -8) * scale;
      const smX = sx + smOffX;
      const smY = sy + 6 * scale;
      // 扩散浪环
      const ringR = (8 + imp.smFrame * 6) * scale;
      ctx.strokeStyle = `rgba(224, 248, 255, ${(0.72 - imp.smFrame * 0.15).toFixed(2)})`;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.ellipse(smX, smY + 4 * scale, ringR, ringR * 0.52, 0, 0, Math.PI * 2);
      ctx.stroke();

      if (fxSmImg) {
        const sw = 24 * scale * 1.15;
        const sh = 30 * scale * 1.15;
        ctx.drawImage(fxSmImg, imp.smFrame * 64, 0, 64, 80, smX - sw * 0.5, smY - sh * 0.78, sw, sh);
      }
    }

    if (imp.lgFrame >= 0) {
      const flashR = (imp.lgFrame <= 1 ? 30 : 22) * scale;
      const flash = ctx.createRadialGradient(sx, sy, 2, sx, sy, flashR);
      flash.addColorStop(0, imp.lgFrame <= 1 ? "rgba(255, 240, 170, 0.78)" : "rgba(255, 160, 60, 0.35)");
      flash.addColorStop(1, "rgba(255, 100, 20, 0)");
      ctx.fillStyle = flash;
      ctx.beginPath();
      ctx.arc(sx, sy, flashR, 0, Math.PI * 2);
      ctx.fill();

      if (fxLgImg) {
        const sz = 32 * scale * 1.55;
        ctx.drawImage(fxLgImg, imp.lgFrame * 128, 0, 128, 128, sx - sz * 0.5, sy - sz * 0.54, sz, sz);
      }
    }
  }

  // 3) 接舷白刃战弯刀交锋
  if (fx.board) {
    const bd = fx.board;
    const [sx, sy] = hexCenter(bd.x, bd.y, ox, oy, vp, scale);
    const sz = 32 * scale * 1.45;
    if (boardImg) {
      ctx.drawImage(boardImg, (bd.frame & 3) * 128, 0, 128, 128, sx - sz * 0.5, sy - sz * 0.55, sz, sz);
    }
  }

  ctx.restore();
}

export function drawAtmosphereFinish(
  ctx: CanvasRenderingContext2D,
  vp: BattleViewport,
  mode: ReturnType<typeof battleModeFromTime>,
) {
  ctx.save();
  if (mode === "dusk") {
    const g = ctx.createLinearGradient(vp.x + vp.w, vp.y, vp.x, vp.y + vp.h);
    g.addColorStop(0, "rgba(255, 148, 72, 0.16)");
    g.addColorStop(1, "rgba(38, 22, 62, 0.12)");
    ctx.fillStyle = g;
    ctx.fillRect(vp.x, vp.y, vp.w, vp.h);
  } else if (mode === "dawn") {
    const g = ctx.createLinearGradient(vp.x, vp.y, vp.x + vp.w, vp.y + vp.h);
    g.addColorStop(0, "rgba(255, 186, 194, 0.14)");
    g.addColorStop(1, "rgba(28, 52, 92, 0.08)");
    ctx.fillStyle = g;
    ctx.fillRect(vp.x, vp.y, vp.w, vp.h);
  } else if (mode === "night") {
    ctx.fillStyle = "rgba(10, 22, 54, 0.22)";
    ctx.fillRect(vp.x, vp.y, vp.w, vp.h);
  } else if (mode === "storm") {
    ctx.fillStyle = "rgba(8, 16, 30, 0.24)";
    ctx.fillRect(vp.x, vp.y, vp.w, vp.h);
  }

  // 电影级微暗角增强战场纵深聚焦
  const cx = vp.x + vp.w * 0.5;
  const cy = vp.y + vp.h * 0.5;
  const rad = Math.hypot(vp.w, vp.h) * 0.58;
  const vig = ctx.createRadialGradient(cx, cy, rad * 0.52, cx, cy, rad);
  vig.addColorStop(0, "rgba(0, 0, 0, 0)");
  vig.addColorStop(1, "rgba(4, 10, 22, 0.34)");
  ctx.fillStyle = vig;
  ctx.fillRect(vp.x, vp.y, vp.w, vp.h);
  ctx.restore();
}
