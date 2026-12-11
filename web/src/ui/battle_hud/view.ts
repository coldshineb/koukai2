// ui/battle_hud/view.ts — 视口计算与宽屏海战渲染
import { getWebUiScale } from "../../platform/ui_scale.ts";
import type { Screen } from "../../renderer/screen.ts";
import type { NavalBattle } from "../../scenes/battle.ts";
import type { BattleViewport } from "../../renderer/battle_view/terrain.ts";
import { renderBattle } from "../../renderer/battle_view.ts";
import { BATTLE_VIEWPORT, battleRoot, syncDomBattleHud } from "./root.ts";
import { BATTLE_WIDTH, BATTLE_HEIGHT } from "../../model/battle_state.ts";

/** 计算铺满左侧可用区域的自适应海战视口（保持六角格等比不拉伸，并在设置界面缩放或矮屏/移动端下同步放大） */
export function computeBattleViewport(
  vw: number,
  vh: number,
  safe: { top?: number; right?: number; bottom?: number; left?: number },
  hudLeftInView: number | null,
  ox: number,
  oy: number,
  camCenter?: { cx: number; cy: number } | null,
  opts?: {
    cssH?: number | null;
    isCoarse?: boolean;
    focusPos?: [number, number] | null;
    uiScale?: number;
  },
): BattleViewport {
  const leftPad = Math.max(12, 8 + (safe.left || 0));
  const topPad = Math.max(10, 10 + (safe.top || 0));
  const bottomPad = Math.max(10, 10 + (safe.bottom || 0));
  const fallbackHudLeft = vw - (Math.min(vw * 0.41, 512) + (safe.right || 0));
  const rightEdge = hudLeftInView !== null ? hudLeftInView - 12 : fallbackHudLeft - 8;
  const w = Math.max(240, Math.round(rightEdge - leftPad));
  const h = Math.max(240, Math.round(vh - topPad - bottomPad));
  const baseScale = Math.min(w / BATTLE_VIEWPORT.srcW, h / BATTLE_VIEWPORT.srcH);
  let scale = baseScale;
  const uiScale = Math.max(1, opts?.uiScale || 1);
  if (uiScale > 1.01) {
    const maxScaleByUi = Math.min(h / (32 * 6.0), w / (32 * 6.5));
    scale = Math.max(scale, Math.min(baseScale * uiScale, Math.max(baseScale, maxScaleByUi)));
  }
  const cssH = opts?.cssH;
  if (cssH && cssH > 0) {
    const cssPerView = cssH / vh;
    const curHexCss = 32 * scale * cssPerView;
    const targetHexCss = opts?.isCoarse ? 48 : 46;
    if (curHexCss > 0 && curHexCss < targetHexCss) {
      const maxScaleByMinRows = h / (32 * 8.2);
      const maxScaleByMinCols = w / (32 * 8.5);
      const maxScale = Math.max(scale, Math.min(baseScale * 1.5, maxScaleByMinRows, maxScaleByMinCols));
      scale = Math.min(maxScale, scale * (targetHexCss / curHexCss));
    }
  }
  const coreW = BATTLE_VIEWPORT.srcW * scale;
  const coreH = BATTLE_VIEWPORT.srcH * scale;
  const visCols = w / (32 * scale);
  const visRows = h / (32 * scale);
  const targetCx = camCenter
    ? camCenter.cx
    : scale > baseScale * 1.01 && opts?.focusPos
      ? opts.focusPos[0] + 0.5
      : ox + 6.5;
  const targetCy = camCenter
    ? camCenter.cy
    : scale > baseScale * 1.01 && opts?.focusPos
      ? opts.focusPos[1] + 0.5
      : oy + 6.25;
  const camX = Math.max(0, Math.min(Math.max(0, BATTLE_WIDTH - visCols), targetCx - visCols / 2));
  const camY = Math.max(0, Math.min(Math.max(0, BATTLE_HEIGHT - visRows), targetCy - visRows / 2));
  const coreX = leftPad + (ox - camX) * 32 * scale;
  const coreY = topPad + (oy - camY) * 32 * scale;
  return {
    x: leftPad,
    y: topPad,
    w,
    h,
    srcW: BATTLE_VIEWPORT.srcW,
    srcH: BATTLE_VIEWPORT.srcH,
    coreX,
    coreY,
    coreW,
    coreH,
    scale,
    camX,
    camY,
    visCols,
    visRows,
  };
}

/** 解析手机/缩放视口的镜头锚点：仅锚定玩家选定船或玩家旗舰，AI 回合切换 0x9bc2 时保持静止不跳闪。 */
export function resolveBattleFocusPos(battle: NavalBattle): [number, number] | null {
  if (!battle) return null;
  const selShip = battle._selectedShip;
  if (selShip && battle.combat.ship(selShip).slotRef) {
    return (battle.pos?.(selShip) as [number, number]) ?? null;
  }
  for (let k = 0; k < 4; k++) {
    const E = k + 1;
    if (battle.combat.fleet(E).fleetRef === battle.heroFleet) {
      const flag = battle.combat.fleet(E).flagshipId;
      if (flag && battle.combat.ship(flag).slotRef) {
        return (battle.pos?.(flag) as [number, number]) ?? null;
      }
      break;
    }
  }
  return null;
}

/** 自适应现代海战场渲染器：铺满左侧全部可用区域渲染六角格战场，右侧交由羊皮纸 DOM HUD */
export function renderWideBattle(ctx: CanvasRenderingContext2D, scr: Screen, battle: NavalBattle) {
  const vw = scr?.viewW || 1280;
  const vh = scr?.viewH || 720;
  const safe = typeof scr?.getSafeViewInsets === "function"
    ? scr.getSafeViewInsets()
    : { top: 0, right: 0, bottom: 0, left: 0 };

  let hudLeftInView: number | null = null;
  let cssH: number | null = null;
  if (scr?.canvas?.getBoundingClientRect) {
    const cr = scr.canvas.getBoundingClientRect();
    if (cr.height > 0) cssH = cr.height;
    if (battleRoot && battleRoot.style.display !== "none") {
      const hr = battleRoot.getBoundingClientRect();
      if (cr.width > 0 && hr.width > 0) {
        hudLeftInView = ((hr.left - cr.left) * vw) / cr.width;
      }
    }
  }
  const isCoarse = typeof window !== "undefined" && Boolean(window.matchMedia?.("(pointer: coarse)")?.matches);
  const focusPos = resolveBattleFocusPos(battle);

  const vp = computeBattleViewport(
    vw,
    vh,
    safe,
    hudLeftInView,
    battle.combat.camera.x,
    battle.combat.camera.y,
    battle?._camOverride ?? null,
    { cssH, isCoarse, focusPos, uiScale: getWebUiScale() },
  );
  if (battle?.c?.sys) battle.c.sys._battleViewport = vp;

  ctx.fillStyle = "#081222";
  ctx.fillRect(0, 0, vw, vh);

  renderBattle(ctx, scr, battle, vp);

  ctx.save();
  ctx.strokeStyle = "#b8904a";
  ctx.lineWidth = 2;
  ctx.strokeRect(vp.x - 1, vp.y - 1, vp.w + 2, vp.h + 2);
  ctx.restore();

  if (scr._battleHudActive) syncDomBattleHud(battle);
}
