// renderer/battle_view.ts — 海战实时海面/岛屿/战船/炮火渲染器
// 直接读取 NavalBattle 状态 (六角格地图、舰船、风向风力、时段、战术标记与炮击/接舷动画)，
// 以原生宽屏高分辨率绘制动态海浪、手绘礁石岛屿、6 方向高清战舰与实时光影特效。
// 拆分说明：部分函数已移到 renderer/battle_view/*.ts，这里重新导出原有的对外名字。
import { type BattleViewport, readyImg, smoothStateBox, battleModeFromTime, drawAnimatedOcean, drawTerrainAndHexGrid, drawTacticalMarks } from "./battle_view/terrain.ts";
import { drawBattleShips, drawCombatFx, drawAtmosphereFinish } from "./battle_view/units.ts";
export { battleHexCenter } from "./battle_view/terrain.ts";
export type { BattleViewport } from "./battle_view/terrain.ts";

/** 渲染海战主视口 */
export function renderBattle(
  ctx: CanvasRenderingContext2D,
  _scr: any,
  battle: any,
  vp: BattleViewport,
): boolean {
  const art = battle?.c?.art;
  if (!art) return false;

  const shipsUrl = art.sheetUrl?.("battle_ships");
  const shipsImg = shipsUrl ? art.getImage?.(shipsUrl) : null;
  if (!readyImg(shipsImg)) return false;

  const propsUrl = art.battleTerrainPropsUrl?.();
  const propsImg = propsUrl ? art.getImage?.(propsUrl) : null;
  const fxLgImg = art.getImage?.(art.sheetUrl?.("battle_fx_lg"));
  const fxSmImg = art.getImage?.(art.sheetUrl?.("battle_fx_sm"));
  const ballImg = art.getImage?.(art.sheetUrl?.("battle_ball"));
  const boardImg = art.getImage?.(art.sheetUrl?.("board_fx"));
  const fortUrl = battle?.m?.isGaiden ? art.sheetUrl?.("battle_fortress") : null;
  const fortImg = fortUrl ? art.getImage?.(fortUrl) : null;

  const now = typeof performance !== "undefined" ? performance.now() : Date.now();
  const tSec = now * 0.001;
  const dt = smoothStateBox.v ? Math.min(50, Math.max(0, now - smoothStateBox.v.lastMs)) : 16;
  if (smoothStateBox.v) smoothStateBox.v.lastMs = now;

  const ox = battle.combat.camera.x;
  const oy = battle.combat.camera.y;
  const windDir = battle.combat.wind.direction % 6;
  const windStr = battle.combat.wind.strength;
  const mode = battleModeFromTime(battle.c.rt?.time ?? 30, battle.m?.globals?.weather ?? 0);
  const scale = vp.scale ?? (vp.w / vp.srcW);

  ctx.save();
  ctx.beginPath();
  ctx.rect(vp.x, vp.y, vp.w, vp.h);
  ctx.clip();

  drawAnimatedOcean(ctx, vp, scale, ox, oy, tSec, windDir, windStr, mode);
  drawTerrainAndHexGrid(ctx, battle, vp, scale, ox, oy, tSec, mode, readyImg(propsImg) ? propsImg : null);
  drawTacticalMarks(ctx, battle, vp, scale, ox, oy, tSec);
  drawBattleShips(ctx, battle, vp, scale, ox, oy, tSec, dt, shipsImg, readyImg(fortImg) ? fortImg : null);
  drawCombatFx(
    ctx,
    battle,
    vp,
    scale,
    ox,
    oy,
    readyImg(fxLgImg) ? fxLgImg : null,
    readyImg(fxSmImg) ? fxSmImg : null,
    readyImg(ballImg) ? ballImg : null,
    readyImg(boardImg) ? boardImg : null,
  );
  drawAtmosphereFinish(ctx, vp, mode);

  ctx.restore();
  return true;
}

export function resetBattleSmoothState() {
  smoothStateBox.v = null;
}
