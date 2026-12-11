// ui/ending_player/script.ts — 结局脚本类型、参数解码与模板

export type Uw2EndingScriptDialogue =
  | { kind: "line"; position: "top" | "bottom"; speakerId: number; text: string }
  | { kind: "close" };

export interface Uw2EndingFlashback {
  eventPack: number;
  picId: number;
  lines: string[];
}

export interface Uw2EndingHeroScript {
  prologue: Uw2EndingScriptDialogue[];
  summary: {
    art: { eventPack: number; picId: number };
    rank9Art?: { eventPack: number; picId: number };
    text: string;
  };
  flashbacks: Uw2EndingFlashback[];
  finale: { artId: number; poseArtId: number | null };
}

export interface Uw2EndingScriptsJson {
  format: "uw2-ending-scripts-v2";
  speakers: Array<{ name: string; portrait: number }>;
  heroes: Uw2EndingHeroScript[];
  rank9: {
    lines: Array<{ pos: "top" | "bottom"; speaker: "monarch" | "hero"; text: string }>;
    finalText: string;
  };
  epilogueLines: string[];
}

export interface DecodedUw2EndingParams {
  hero: number;
  isRank9: boolean;
  nation: number;
  givenName: string;
  familyName: string;
  valid: boolean;
}

export interface Uw2EndingInputParams {
  hero: number;
  isRank9?: boolean;
  nation?: number;
  givenName?: string;
  familyName?: string;
}

const DEFAULT_HERO_NAMES: ReadonlyArray<{ given: string; family: string }> = [
  { given: "约翰", family: "法雷尔" },
  { given: "卡特琳娜", family: "艾兰茨" },
  { given: "奥托", family: "斯宾诺拉" },
  { given: "恩斯特", family: "洛佩斯" },
  { given: "皮耶德", family: "康迪" },
  { given: "阿兰", family: "维斯特" },
];

/** 补齐结局参数：主角编号限定在 0..5，缺少的名字用主角的默认名 */
export function decodeUw2EndingParams(params: Uw2EndingInputParams): DecodedUw2EndingParams {
  const hero = Math.max(0, Math.min(5, params.hero));
  const fb = DEFAULT_HERO_NAMES[hero] ?? DEFAULT_HERO_NAMES[0];
  return {
    hero,
    isRank9: Boolean(params.isRank9),
    nation: params.nation ?? 0,
    givenName: params.givenName || fb.given,
    familyName: params.familyName || fb.family,
    valid: true,
  };
}

export function applyTemplate(tpl: string, given: string, family: string): string {
  return (tpl ?? "").replace(/\{(given|family)\}/g, (_, field) => field === "given" ? given : family);
}

export function preloadImage(url: string | null | undefined): Promise<HTMLImageElement | null> {
  if (!url || typeof Image === "undefined") return Promise.resolve(null);
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}
