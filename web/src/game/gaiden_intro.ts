// game/gaiden_intro.ts — 外传序章数据类型与航迹计算。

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
      boardingDialog: IntroDialogLine[]; duelTitle?: string; postDuelDialog: IntroDialogLine[]; defeatPostDuelDialog?: IntroDialogLine[]; yorkDialog: IntroDialogLine[];
    };
  };
}

