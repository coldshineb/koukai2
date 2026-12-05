// game/gaiden_intro.ts — 外传序章航迹纯计算函数与序章演出入口（DOM/HD-2D 播放器位于 ui/modern/gaiden_intro_player.ts）
import { getUI } from "../ui/dos/legacy_presenter.ts";

const DIR8_DX = [0, 1, 1, 1, 0, -1, -1, -1] as const;
const DIR8_DY = [-1, -1, 0, 1, 1, 1, 0, -1] as const;

export interface IntroDialogLine {
  speaker: string;
  portrait: number;
  text: string;
}

export interface SeaWaypointPos {
  x: number;
  y: number;
  dir: number;
}

/** 纯函数: 按外传 1/8 格步进表 [dir8, steps][] 计算航迹终点 (供单元测试与动画插值共用) */
export function simulateWaypointLeg(
  startX: number,
  startY: number,
  leg: ReadonlyArray<readonly [number, number]>,
  unitScale = 1 / 8,
): SeaWaypointPos {
  let x = startX;
  let y = startY;
  let dir = 0;
  for (const [d, steps] of leg) {
    dir = d & 7;
    x += DIR8_DX[dir] * steps * unitScale;
    y += DIR8_DY[dir] * steps * unitScale;
  }
  return { x, y, dir };
}

export async function playGaidenOpenVideo(ctx: any): Promise<void> {
  await getUI(ctx).workbenches.runGaidenOpenVideo();
}

export async function runGaidenHeroIntro(ctx: any, heroId: number): Promise<void> {
  await getUI(ctx).workbenches.runGaidenHeroIntro(heroId);
}
