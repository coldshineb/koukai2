// game/gaiden_assets.ts — 外传数据包：延迟加载并缓存双主角初始态、美术覆盖、BGM 覆盖、文本 / 开场 / 结局数据
import { expandGaidenStart, expandGaidenWorld, type GaidenStartVariant, type GaidenWorldVariant } from "../model/gaiden_start.ts";
import type { NamedWorldState } from "../model/named_state.ts";
import { expandInitialWorld, type InitialWorldSeed } from "../model/world_seed.ts";
import { expandGaidenScriptNames, type GaidenScriptNames, type GaidenScriptNameSource } from "../data/name_items.ts";
import type { GaidenIntroData } from "./gaiden_intro.ts";
import type { GaidenEndingData } from "./gaiden_ending.ts";
import { loadJSON } from "../platform/assets.ts";
import { GAIDEN_BGM, type BgmGaidenOverlay } from "../platform/bgm_tracks.ts";

export interface GaidenAssetBundle {
  worldMiranda: NamedWorldState;
  worldSalvador: NamedWorldState;
  artManifest: any;
  bgmMap: BgmGaidenOverlay;
  colony: any;
  itemMes: any;
  scriptNames: GaidenScriptNames;
  introData: GaidenIntroData;
  endingData: GaidenEndingData;
}

/** 延迟加载并缓存全部外传数据包 (含双主角初始态、美术覆盖、BGM 覆盖、文本/开场/结局) */
export async function loadGaidenAssets(ctx: any): Promise<GaidenAssetBundle> {
  if (ctx._gaidenAssets) return ctx._gaidenAssets as GaidenAssetBundle;
  const A: string = ctx.ASSETS;
  const [
    mirandaVariant,
    salvadorVariant,
    artManifest,
    colony,
    itemMes,
    scriptNameSource,
    introData,
    endingData,
  ] = await Promise.all([
    loadJSON<GaidenWorldVariant>(`${A}/gaiden/data/world_miranda.json`),
    loadJSON<GaidenStartVariant>(`${A}/gaiden/data/world_salvador.json`),
    loadJSON(`${A}/art/gaiden/manifest.json`),
    loadJSON(`${A}/gaiden/text/colony.json`),
    loadJSON(`${A}/gaiden/text/item_mes.json`),
    loadJSON<GaidenScriptNameSource>(`${A}/gaiden/data/script_names.json`),
    loadJSON<GaidenIntroData>(`${A}/gaiden/data/intro_data.json`),
    loadJSON<GaidenEndingData>(`${A}/gaiden/data/ending_data.json`),
  ]);

  const mainWorld: NamedWorldState = ctx._uw2InitWorld ?? expandInitialWorld(await loadJSON<InitialWorldSeed>(`${A}/data/world.json`));
  const worldMiranda = expandGaidenWorld(mainWorld, mirandaVariant);
  const worldSalvador = expandGaidenStart(worldMiranda, salvadorVariant);

  const bundle: GaidenAssetBundle = {
    worldMiranda,
    worldSalvador,
    artManifest,
    bgmMap: GAIDEN_BGM,
    colony,
    itemMes,
    scriptNames: expandGaidenScriptNames(scriptNameSource),
    introData,
    endingData,
  };
  ctx._gaidenAssets = bundle;
  return bundle;
}
