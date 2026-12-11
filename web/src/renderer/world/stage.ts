// renderer/world/stage.ts — 画布复用、缓存释放与网格补间
import type { WorldMap } from "../../data/worldmap.ts";
import type { PortScene } from "../../scenes/port.ts";
import type { SeaScene } from "../../scenes/sea.ts";
import { palSheetCache, extrudedCache, clamp } from "./tiles.ts";

type WorldHudSync = (scene: PortScene, atSea: boolean) => void;
const worldHudSyncBox: { v: WorldHudSync | null } = { v: null };

/** 界面层注册：每帧画完世界后把悬浮 HUD 同步到 DOM（渲染层本身不依赖界面层） */
export function setWorldHudSync(fn: WorldHudSync | null): void {
  worldHudSyncBox.v = fn;
}

export function drawFloatingHud(scene: PortScene, atSea: boolean) {
  worldHudSyncBox.v?.(scene, atSea);
}

export const wideStageCanvasBox: { v: HTMLCanvasElement | null } = { v: null };
const wideStageCtxBox: { v: CanvasRenderingContext2D | null } = { v: null };
export const lastPortIdBox = { v: -1 };
export const lastPortWBox = { v: 0 };
export const lastPortHBox = { v: 0 };
export const portWaitStartMsBox = { v: 0 };
export const lastSeaReadyBox = { v: false };
export const seaWaitStartMsBox = { v: 0 };

interface SeaVisClampBias {
  cx: number;
  cy: number;
  visX: number;
  visY: number;
  lastMs: number;
  lastRawX: number;
  lastRawY: number;
}
export const seaVisClampBias = new Map<number, SeaVisClampBias>();
export const seaVisBiasSceneBox: { v: SeaScene | null } = { v: null };

/** 出海或回主菜单时清理港内 2D 离屏画布、调色盘/挤压图集及海图块缓存 */
export function releaseWorldRendererCaches() {
  palSheetCache.clear();
  extrudedCache.clear();
  seaChunkCache.clear();
  seaChunkTmpBox.v = null;
  seaChunkWmRefBox.v = null;
  seaChunkDiscSigBox.v = -1;
  seaBufCacheBox.v = null;
  seaBufKeyBox.v = "";
  seaVisClampBias.clear();
  seaVisBiasSceneBox.v = null;
  lastPortIdBox.v = -1;
  lastPortWBox.v = 0;
  lastPortHBox.v = 0;
  portWaitStartMsBox.v = 0;
  lastSeaReadyBox.v = false;
  seaWaitStartMsBox.v = 0;
  if (wideStageCanvasBox.v) {
    wideStageCanvasBox.v.width = 0;
    wideStageCanvasBox.v.height = 0;
    wideStageCanvasBox.v = null;
  }
  wideStageCtxBox.v = null;
}

/** 取得与屏幕 DPR 无关的 1:1 整数像素离屏舞台画布，杜绝 HiDPI 缩放下拼接图块产生 1px 黑线 */
export function getWideStageCtx(fallback: CanvasRenderingContext2D, vw: number, vh: number): CanvasRenderingContext2D {
  if (typeof document === "undefined") return fallback;
  if (!wideStageCanvasBox.v) {
    wideStageCanvasBox.v = document.createElement("canvas");
    wideStageCtxBox.v = wideStageCanvasBox.v.getContext("2d", { alpha: false });
  }
  if (wideStageCanvasBox.v.width !== vw || wideStageCanvasBox.v.height !== vh) {
    wideStageCanvasBox.v.width = vw;
    wideStageCanvasBox.v.height = vh;
  }
  return wideStageCtxBox.v || fallback;
}

interface GridTween {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  prevX: number;
  prevY: number;
  elapsed: number;
  dur: number;
}

/** 更新基于离散网格的 60fps 线性平滑补间（单格/邻格连续匀速滑行，跨格传送或长暂停时瞬切） */
export function stepGridTween(
  tw: GridTween | undefined,
  logicX: number,
  logicY: number,
  dt: number,
  dur: number,
  reset: boolean,
): GridTween {
  if (!tw || reset || Math.max(Math.abs(logicX - tw.prevX), Math.abs(logicY - tw.prevY)) > 1) {
    return { fromX: logicX, fromY: logicY, toX: logicX, toY: logicY, prevX: logicX, prevY: logicY, elapsed: dur, dur };
  }
  const prevDone = tw.elapsed >= tw.dur;
  tw.elapsed = Math.min(tw.dur, tw.elapsed + dt);
  const t = tw.dur > 0 ? clamp(tw.elapsed / tw.dur, 0, 1) : 1;
  const curX = tw.fromX + (tw.toX - tw.fromX) * t;
  const curY = tw.fromY + (tw.toY - tw.fromY) * t;
  if (logicX !== tw.prevX || logicY !== tw.prevY) {
    return { fromX: curX, fromY: curY, toX: logicX, toY: logicY, prevX: logicX, prevY: logicY, elapsed: prevDone ? dt : 0, dur };
  }
  return tw;
}

export function evalGridTween(tw: GridTween): [number, number] {
  const t = tw.dur > 0 ? clamp(tw.elapsed / tw.dur, 0, 1) : 1;
  return [tw.fromX + (tw.toX - tw.fromX) * t, tw.fromY + (tw.toY - tw.fromY) * t];
}

interface PortSmoothState {
  scene: PortScene;
  portId: number;
  lastMs: number;
  hero?: GridTween;
  npcs: (GridTween | undefined)[];
}

export const portSmoothBox: { v: PortSmoothState | null } = { v: null };

// 全球 24×24 海域图块无缝缓存（90×45 格 = 2160×1080 全球经度环绕，彻底消除跨 72×72 / 720 格边界的相机卡顿与跳变）
export const SEA_WORLD_W = 0x870; // 2160
export const SEA_WORLD_H = 0x438; // 1080
export const seaChunkCache = new Map<number, Uint8Array>();
export const seaChunkTmpBox: { v: Uint8Array | null } = { v: null };
export const seaChunkWmRefBox: { v: WorldMap | null } = { v: null };
export const seaChunkDiscSigBox = { v: -1 };
export const seaBufCacheBox: { v: Uint8Array | null } = { v: null };
export const seaBufKeyBox = { v: "" };
