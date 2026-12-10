// model/campaign.ts — 双战役隔离配置与热切换 (UW2 本篇 1521 vs 外传 Gaiden 1524)
import type { GaidenGoodsNameTable, GaidenPersonNameTable } from "../data/name_items.ts";
import type { GaidenIntroData } from "../game/gaiden_intro.ts";
import type { GaidenEndingData } from "../game/gaiden_ending.ts";
import { loadJSON } from "../platform/assets.ts";
import { GAIDEN_BGM, type BgmGaidenOverlay } from "../platform/bgm_tracks.ts";
import { encodeState } from "../data/state_data.ts";
import { applyPortMapOverlay, applyZaOverlay, decodePortMapJson, decodeZaDatJson, type PortMapJson, type ZaDatJson } from "../data/bin_json.ts";
import { DS } from "./schema_views.ts";
import { EXT_TAIL_SIZE } from "./state.ts";
import { getUI } from "../ports/protocol.ts";

export type CampaignId = "uw2" | "gaiden";

export interface CampaignProfile {
  readonly id: CampaignId;
  readonly label: string;
  readonly startYear: number;
  readonly heroCount: number;
  readonly nobleCount: number;
  readonly shipCount: number;
  readonly shipTypeCount: number;
  readonly maxPortraitId: number;
  readonly scenarioPrefix: string;
  readonly textPrefix: string;
}

export const CAMPAIGN_PROFILES: Readonly<Record<CampaignId, CampaignProfile>> = {
  uw2: {
    id: "uw2",
    label: "本篇",
    startYear: 1521,
    heroCount: 6,
    nobleCount: 20,
    shipCount: 65,
    shipTypeCount: 25,
    maxPortraitId: 127,
    scenarioPrefix: "scenario",
    textPrefix: "text",
  },
  gaiden: {
    id: "gaiden",
    label: "外传",
    startYear: 1525,
    heroCount: 2,
    nobleCount: 22,
    shipCount: 72,
    shipTypeCount: 32,
    maxPortraitId: 156,
    scenarioPrefix: "gaiden/scenario",
    textPrefix: "gaiden/text",
  },
};

export interface GaidenAssetBundle {
  worldMiranda: any;
  worldSalvador: any;
  initStateMiranda: Uint8Array;
  initExtMiranda: Uint8Array;
  initStateSalvador: Uint8Array;
  initExtSalvador: Uint8Array;
  artManifest: any;
  bgmMap: BgmGaidenOverlay;
  za: Uint8Array;
  map: Uint8Array;
  colony: any;
  itemMes: any;
  personNames: GaidenPersonNameTable;
  goodsNames: GaidenGoodsNameTable;
  introData: GaidenIntroData;
  endingData: GaidenEndingData;
}

function writeCstr(buf: Uint8Array, off: number, maxLen: number, str: string, codec: any): void {
  const enc: Uint8Array = codec.encode(str || "");
  const n = Math.min(enc.length, maxLen - 1);
  buf.fill(0, off, off + maxLen);
  buf.set(enc.subarray(0, n), off);
}

/** 将外传世界 JSON 中的 extTables (nobles[20..21], ships[65..71], shipTypes[25..31]) 与 gaidenExt 编码为 0x4E8 bytes 扩展区 */
export function encodeGaidenExtBuffer(worldDoc: any, codec: any): Uint8Array {
  const ext = new Uint8Array(EXT_TAIL_SIZE);
  const base = DS.STATE_END;
  const set8 = (ds: number, v: number) => { ext[ds - base] = v & 0xff; };
  const set16 = (ds: number, v: number) => {
    const o = ds - base;
    ext[o] = v & 0xff;
    ext[o + 1] = (v >> 8) & 0xff;
  };
  const set32 = (ds: number, v: number) => {
    set16(ds, v & 0xffff);
    set16(ds + 2, (v >>> 16) & 0xffff);
  };

  // 1. extTables.nobles (2 × 0x16 @ EXT_NOBLE_BASE)
  const extNobles: any[] = worldDoc?.extTables?.nobles ?? [];
  for (let i = 0; i < 2 && i < extNobles.length; i++) {
    const nb = extNobles[i];
    const a = DS.EXT_NOBLE_BASE + i * 0x16;
    writeCstr(ext, a - base, 0x11, nb.name ?? "", codec);
    set8(a + 0x11, nb.kind ?? 0xff);
    set16(a + 0x12, nb.portrait ?? 0);
    set8(a + 0x14, nb.flags ?? 0);
    set8(a + 0x15, nb.port ?? 0xff);
  }

  // 2. extTables.ships (7 × 0x16 @ EXT_SHIP_BASE: #65..71 洋上要塞模板)
  const extShips: any[] = worldDoc?.extTables?.ships ?? [];
  for (let i = 0; i < 7 && i < extShips.length; i++) {
    const sh = extShips[i];
    const a = DS.EXT_SHIP_BASE + i * 0x16;
    writeCstr(ext, a - base, 0x0f, sh.name ?? "", codec);
    set8(a + 0x0f, sh.type ?? 0xff);
    set8(a + 0x10, sh.flags ?? 0);
    set8(a + 0x11, sh.maxGuns ?? 0);
    set16(a + 0x12, sh.maxCrew ?? 0);
    set16(a + 0x14, sh.maxCargo ?? 0);
  }

  // 3. extTables.shipTypes (7 × 0x0C @ EXT_SHIP_TYPE_BASE: #25..31 洋上要塞规格)
  const extTypes: any[] = worldDoc?.extTables?.shipTypes ?? [];
  for (let i = 0; i < 7 && i < extTypes.length; i++) {
    const st = extTypes[i];
    const a = DS.EXT_SHIP_TYPE_BASE + i * 0x0c;
    set8(a + 0x00, st.shipClass ?? 0xff);
    set8(a + 0x01, st.durability ?? 0);
    set8(a + 0x02, st.turn ?? 0);
    set8(a + 0x03, st.propulsion ?? 0);
    set8(a + 0x04, st.maxCrewDiv10 ?? 0);
    set8(a + 0x05, st.minCrew ?? 0);
    set16(a + 0x06, st.capacity ?? 0);
    set8(a + 0x08, st.maxGuns ?? 0);
    set8(a + 0x09, st.buildLevel ?? 0);
    set16(a + 0x0a, st.price ?? 0);
  }

  // 4. gaidenExt scalars + extraMates[10] + extraMatePay[10]
  const gext = worldDoc?.gaidenExt ?? {};
  set32(DS.EXT_GAIDEN_STATE + 0, gext.tributeTotal ?? 0);
  set8(DS.EXT_GAIDEN_STATE + 4, gext.pirateRank ?? 0);
  set8(DS.EXT_GAIDEN_STATE + 5, gext.wolfGunpowderFlag ?? 0);
  set8(DS.EXT_GAIDEN_STATE + 6, gext.endingReadyFlag ?? 0);
  const extraMates: number[] = gext.extraMates ?? Array(10).fill(0xff);
  const extraMatePay: number[] = gext.extraMatePay ?? Array(10).fill(20);
  for (let i = 0; i < 10; i++) {
    set8(DS.EXT_GAIDEN_STATE + 8 + i, extraMates[i] ?? 0xff);
    set16(DS.EXT_GAIDEN_STATE + 18 + i * 2, extraMatePay[i] ?? 20);
  }

  // 5. personNameIndices (120 × 2B @ EXT_PERSON_NAMES)
  const pni: [number, number][] = gext.personNameIndices ?? [];
  for (let i = 0; i < 120; i++) {
    const pair = pni[i] ?? [0xff, 0xff];
    set8(DS.EXT_PERSON_NAMES + i * 2, pair[0] ?? 0xff);
    set8(DS.EXT_PERSON_NAMES + i * 2 + 1, pair[1] ?? 0xff);
  }

  return ext;
}

/** 延迟加载并缓存全部外传数据包 (含双主角初始态、美术覆盖、BGM 覆盖、地图/文本/开场/结局) */
export async function loadGaidenAssets(ctx: any): Promise<GaidenAssetBundle> {
  if (ctx._gaidenAssets) return ctx._gaidenAssets as GaidenAssetBundle;
  const A: string = ctx.ASSETS;
  const [
    worldMiranda,
    worldSalvador,
    artManifest,
    zaJson,
    mapJson,
    colony,
    itemMes,
    personNames,
    goodsNames,
    introData,
    endingData,
  ] = await Promise.all([
    loadJSON(`${A}/gaiden/data/world_miranda.json`),
    loadJSON(`${A}/gaiden/data/world_salvador.json`),
    loadJSON(`${A}/art/gaiden/manifest.json`),
    loadJSON(`${A}/gaiden/data/za_dat.json`),
    loadJSON(`${A}/gaiden/data/portmap.json`),
    loadJSON(`${A}/gaiden/text/colony.json`),
    loadJSON(`${A}/gaiden/text/item_mes.json`),
    loadJSON<GaidenPersonNameTable>(`${A}/gaiden/data/person_names.json`),
    loadJSON<GaidenGoodsNameTable>(`${A}/gaiden/data/goods_names.json`),
    loadJSON<GaidenIntroData>(`${A}/gaiden/data/intro_data.json`),
    loadJSON<GaidenEndingData>(`${A}/gaiden/data/ending_data.json`),
  ]);

  // A direct Gaiden launch can precede the first main port. When already loaded,
  // use the decoded main buffers instead of loading the full assets a second time.
  const mainMaps = ctx._uw2PortOverrides;
  const [baseZa, baseMap] = mainMaps ? [mainMaps.za, mainMaps.map] : await Promise.all([
    loadJSON<ZaDatJson>(`${A}/data/za_dat.json`, { cache: false }).then(decodeZaDatJson),
    loadJSON<PortMapJson>(`${A}/data/portmap.json`, { cache: false }).then(decodePortMapJson),
  ]);

  const initStateMiranda = encodeState(worldMiranda, ctx.schema, ctx.codec);
  const initExtMiranda = encodeGaidenExtBuffer(worldMiranda, ctx.codec);
  const initStateSalvador = encodeState(worldSalvador, ctx.schema, ctx.codec);
  const initExtSalvador = encodeGaidenExtBuffer(worldSalvador, ctx.codec);

  const bundle: GaidenAssetBundle = {
    worldMiranda,
    worldSalvador,
    initStateMiranda,
    initExtMiranda,
    initStateSalvador,
    initExtSalvador,
    artManifest,
    bgmMap: GAIDEN_BGM,
    za: applyZaOverlay(baseZa, zaJson),
    map: applyPortMapOverlay(baseMap, mapJson),
    colony,
    itemMes,
    personNames,
    goodsNames,
    introData,
    endingData,
  };
  ctx._gaidenAssets = bundle;
  return bundle;
}

/**
 * 热切换运行期战役 ("uw2" <-> "gaiden"):
 * - 更新 ctx.campaign & state.campaign
 * - 切换 ArtRegistry 覆盖清单 & 预加载外传关键精灵
 * - 切换 BGM 覆盖映射
 * - 切换 portAssets 的战役专属部分 (za / map / colony / itemMes)
 * - 重置剧本/海战/单挑缓存，可选加载初始状态快照
 */
export async function activateCampaign(
  ctx: any,
  campaignId: CampaignId,
  opts: { heroId?: number; skipStateReset?: boolean } = {},
): Promise<void> {
  // 保存本篇原始快照以便随时切回
  if (!ctx._uw2InitState) ctx._uw2InitState = ctx.initState;
  if (ctx.portAssets && !ctx._uw2PortOverrides) {
    ctx._uw2PortOverrides = {
      za: ctx.portAssets.za,
      map: ctx.portAssets.map,
      colony: ctx.portAssets.colony,
      itemMes: ctx.portAssets.itemMes,
    };
  }

  ctx.campaign = campaignId;
  ctx.state.setCampaign(campaignId);
  getUI(ctx).stage.releaseAllStageCaches();
  // 清除与战役绑定的运行期缓存
  ctx.scenarioData = null;
  ctx.events = null;
  ctx.battleDS = null;
  ctx.duelDSInit = 0;
  ctx._colony = null;

  if (campaignId === "gaiden") {
    const gd = await loadGaidenAssets(ctx);
    ctx.gaidenAssets = gd;
    ctx.art?.setCampaignOverlay?.(gd.artManifest, "gaiden");
    void ctx.art?.preloadUiArt?.().catch(() => {});
    ctx.bgm?.setCampaignOverlay?.(gd.bgmMap);
    // 必须等待外传角色贴图就绪后再进场景，避免首帧因 chars 未加载完成回退到 2D 纯色地板闪屏
    if (ctx.art) {
      await ctx.art.preloadUrls([
        ctx.art.sheetUrl?.("chars"),
        ctx.art.sheetNormalUrl?.("chars"),
      ]).catch(() => {});
    }
    if (ctx.portAssets) {
      ctx.portAssets.za = gd.za;
      ctx.portAssets.map = gd.map;
      ctx.portAssets.colony = gd.colony;
      ctx.portAssets.itemMes = gd.itemMes;
    }
    if (!opts.skipStateReset) {
      const isSalvador = (opts.heroId ?? 0) === 1;
      const snap = isSalvador ? gd.initStateSalvador : gd.initStateMiranda;
      const ext = isSalvador ? gd.initExtSalvador : gd.initExtMiranda;
      ctx.initState = snap;
      ctx.state.resetFromSnapshot(snap, ext);
    }
  } else {
    ctx.art?.setCampaignOverlay?.(null, "");
    void ctx.art?.preloadUiArt?.().catch(() => {});
    ctx.bgm?.setCampaignOverlay?.(null);
    if (ctx.portAssets && ctx._uw2PortOverrides) {
      ctx.portAssets.za = ctx._uw2PortOverrides.za;
      ctx.portAssets.map = ctx._uw2PortOverrides.map;
      ctx.portAssets.colony = ctx._uw2PortOverrides.colony;
      ctx.portAssets.itemMes = ctx._uw2PortOverrides.itemMes;
    }
    ctx.initState = ctx._uw2InitState;
    if (!opts.skipStateReset) {
      ctx.state.resetFromSnapshot(ctx._uw2InitState, null);
    }
  }
}
