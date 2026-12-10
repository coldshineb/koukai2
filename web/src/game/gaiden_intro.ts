// game/gaiden_intro.ts — 外传序章数据类型与航迹计算。
const DIR8_DX = [0, 1, 1, 1, 0, -1, -1, -1] as const;
const DIR8_DY = [-1, -1, 0, 1, 1, 1, 0, -1] as const;

export interface IntroDialogLine {
  speaker: string;
  portrait: number;
  text: string;
}

const INTRO_HEADING_INDEX = { north: 0, northEast: 1, east: 2, southEast: 3, south: 4, southWest: 5, west: 6, northWest: 7 } as const;
export type IntroHeading = keyof typeof INTRO_HEADING_INDEX;
export const introHeadingDir = (heading: IntroHeading): number => INTRO_HEADING_INDEX[heading];

export interface IntroSeaLegStep { heading: IntroHeading; steps: number }
export interface IntroShipStart { x: number; y: number; heading: IntroHeading }

export interface GaidenIntroData {
  format: "gaiden-intro-v2";
  miranda: {
    genoaStreet: { title: string; prologue: string[]; bgm: number; dialog: IntroDialogLine[] };
    genoaApproach: { title: string[]; start: IntroShipStart; outboundLeg: IntroSeaLegStep[]; midSeaDialog: IntroDialogLine[]; arrivalLeg: IntroSeaLegStep[] };
    genoaDocks: { title: string; dialog: IntroDialogLine[] };
  };
  salvador: {
    algiersNight: { bgm: number; dialog: IntroDialogLine[] };
    pursuit: {
      title: string; bgm: number; start: IntroShipStart; course: IntroSeaLegStep[];
      targetLead: { start: number; end: number };
      boardingDialog: IntroDialogLine[]; duelTitle: string; postDuelDialog: IntroDialogLine[]; yorkDialog: IntroDialogLine[];
    };
  };
}

export interface SeaWaypointPos {
  x: number;
  y: number;
  dir: number;
}

/** 纯函数: 按具名航向和外传 1/8 格步进 计算航迹终点 (供单元测试与动画插值共用) */
export function simulateWaypointLeg(
  startX: number,
  startY: number,
  leg: readonly IntroSeaLegStep[],
  unitScale = 1 / 8,
): SeaWaypointPos {
  let x = startX;
  let y = startY;
  let dir = 0;
  for (const { heading, steps } of leg) {
    dir = introHeadingDir(heading);
    x += DIR8_DX[dir] * steps * unitScale;
    y += DIR8_DY[dir] * steps * unitScale;
  }
  return { x, y, dir };
}

