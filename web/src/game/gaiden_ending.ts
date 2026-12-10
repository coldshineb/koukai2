// game/gaiden_ending.ts — 外传结局分发与坏结局故事卡规格
import { getUI } from "../ports/protocol.ts";
import { decodeCleanCstr, toSimp } from "../text/text_util.ts";

export type GaidenEndingStep =
  | { kind: "line"; position: "top" | "bottom"; portrait: number; speaker: string; text: string }
  | { kind: "close" };
interface GaidenBadEnding {
  layout: "shipwreckArt" | "textOnly";
  template: string;
}
export interface GaidenEndingData {
  format: "gaiden-ending-v2";
  miranda: {
    home: { location: string; background: string; dialog: GaidenEndingStep[] };
    letter: { lines: string[]; eventArt: number; changeArt: { afterLine: number; eventArt: number }; reply: { portrait: number; text: string } };
  };
  salvador: {
    tavern: { location: string; background: string };
    tavernIntroduction: GaidenEndingStep[];
    wantedPoster: { eventArt: number; dialog: GaidenEndingStep[] };
    posterCloseUp: { eventArt: number; dialog: GaidenEndingStep[] };
  };
  badEndings: Record<string, GaidenBadEnding>;
}

/** 外传结局显式日期与主角名占位符。 */
export function formatGaidenEndingText(
  template: string,
  year: number,
  month: number,
  day: number,
  given: string,
  family: string,
): string {
  const fields = { year, month, day, given, family };
  return (template ?? "").replace(/\{(year|month|day|given|family)\}/g, (_, key: keyof typeof fields) => String(fields[key]));
}

const DEFAULT_BAD_ENDINGS: Readonly<Record<string, string>> = {
  defeat: "{year}年{month}月{day}日，\n{given}·{family}战败。旗舰的碎片四处漂流。此后，谁也没再见到过{given}·{family}。",
  storm: "{year}年{month}月{day}日，\n{given}·{family}的船遭遇猛烈的暴风雨，船体严重受损，不久即沉没。从此，再也没有人见到过{given}·{family}。",
  noCrew: "{year}年{month}月{day}日，\n{given}·{family}的船勉强航行，丧失了所有水手，不能航行了。此后，再也没有人见到过{given}·{family}和他的船。",
  retire: "{year}年{month}月{day}日，\n{given}·{family}结束了海上的生活。长期的航海，在他的脸上刻下了深深的皱纹。以后，他平静地度过了余生。",
  journal: "{year}年{month}月{day}日，\n{given}·{family}的航海日记写完了最后一页。{given}·{family}奔波传奇的生涯就此结束。",
  duelDefeat: "{year}年{month}月{day}日，\n{given}·{family}战败了。\n此后，没人知道{given}·{family}\n和他的伙伴们的去向。",
};

function getGaidenEndingDate(ctx: any): { year: number; month: number; day: number } {
  const rt = ctx?.rt ?? { year: 24, month: 3, day: 7 };
  return {
    year: 1501 + (rt.year & 0xff),
    month: (rt.month & 0xff) + 1,
    day: (rt.day & 0xff) + 1,
  };
}

function resolveGaidenBadEndingKey(code: string, badMap: Readonly<Partial<GaidenEndingData["badEndings"]>>): string {
  return badMap[code] || DEFAULT_BAD_ENDINGS[code] ? code : "defeat";
}

function isGaidenBadEndingNoPic(badKey: string): boolean {
  return badKey === "journal" || badKey === "duelDefeat" || badKey === "retire";
}

function formatResolvedGaidenBadEnding(
  code: string,
  badMap: Readonly<Partial<GaidenEndingData["badEndings"]>>,
  year: number,
  month: number,
  day: number,
  given: string,
  family: string,
): { isNoPic: boolean; text: string } {
  const badKey = resolveGaidenBadEndingKey(code, badMap);
  const scene = badMap[badKey];
  const raw = scene?.template ?? DEFAULT_BAD_ENDINGS[badKey] ?? DEFAULT_BAD_ENDINGS.defeat;
  return {
    isNoPic: scene ? scene.layout === "textOnly" : isGaidenBadEndingNoPic(badKey),
    text: formatGaidenEndingText(raw, year, month, day, given, family),
  };
}

function getHeroNamePair(ctx: any, heroId: number): { given: string; family: string } {
  const m = ctx.state?.model;
  if (m && ctx.codec) {
    const p = m.heroPerson();
    const given = toSimp(decodeCleanCstr(ctx.codec, p.givenNameBytes)) || (heroId === 0 ? "米兰达" : "萨尔瓦多");
    const family = toSimp(decodeCleanCstr(ctx.codec, p.familyNameBytes)) || (heroId === 0 ? "贝尔蒂" : "雷斯");
    return { given, family };
  }
  return heroId === 0 ? { given: "米兰达", family: "贝尔蒂" } : { given: "萨尔瓦多", family: "雷斯" };
}

/** 构建外传坏结局现代故事卡规格（与本篇航海终结卡片统一：展示 GRAPH.DAT #0x3d） */
export function buildGaidenBadEndingCardSpec(
  ctx: any,
  code: string,
  heroId = ctx?.state?.model?.globals?.hero ?? 0,
): { picId: number | null; text: string; title: string; buttonLabel: string } {
  const badMap = ctx?.gaidenAssets?.endingData?.badEndings ?? {};
  const { given, family } = getHeroNamePair(ctx, heroId);
  const { year, month, day } = getGaidenEndingDate(ctx);
  const { isNoPic, text } = formatResolvedGaidenBadEnding(code, badMap, year, month, day, given, family);
  return {
    picId: isNoPic ? null : 0x3d,
    text,
    title: "航海终结",
    buttonLabel: "返回标题",
  };
}

/** 在现代 UI 下以与本篇一致的 showStoryCard 展示外传坏结局 */
export async function showGaidenBadEndingCard(
  ctx: any,
  code: string,
  heroId = ctx?.state?.model?.globals?.hero ?? 0,
): Promise<boolean> {
  if (!ctx?.scr || !ctx?.sys) return false;
  const ui = getUI(ctx);
  ui.stage.clearStage();
  ui.stage.hideAllHuds();
  ctx.scr.clear?.(0);
  ctx.bgm?.playGaidenSong?.(12);
  const shown = await ui.primitives.showStoryCard(
    () => buildGaidenBadEndingCardSpec(ctx, code, heroId),
    { forceWhenDom: true },
  );
  if (!shown) return false;
  ctx.bgm?.fadeOut?.();
  ctx.scr.clear?.(0);
  return true;
}

/** 播放外传结局（坏结局走故事卡，通关结局走全屏高清结局播放器） */
export async function runGaidenEnding(
  ctx: any,
  code: number | string,
  heroId = ctx.state?.model?.globals?.hero ?? 0,
): Promise<void> {
  if (!ctx?.scr || !ctx?.sys) return;
  const isVictory = code === 1 || code === 2;
  if (!isVictory) {
    await showGaidenBadEndingCard(ctx, String(code), heroId);
    return;
  }
  const ui = getUI(ctx);
  await ui.workbenches.runGaidenVictoryEnding?.(Number(code), heroId);
}
