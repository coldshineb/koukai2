// game/campaign_switch.ts — 运行期热切换战役 ("uw2" <-> "gaiden")。战役配置与资源打包在 model/campaign.ts，这里只负责把它们装到运行中的游戏上。
import { loadGaidenAssets } from "./gaiden_assets.ts";
import type { CampaignId } from "../model/campaign.ts";
import { getUI } from "../ports/protocol.ts";

/**
 * 热切换运行期战役:
 * - 更新 ctx.campaign & state.campaign
 * - 切换 ArtRegistry 覆盖清单 & 预加载外传关键精灵
 * - 切换 BGM 覆盖映射
 * - 切换 portAssets 的战役专属文本 (colony / itemMes)
 * - 重置剧本/海战/单挑缓存，可选加载初始状态快照
 */
export async function activateCampaign(
  ctx: any,
  campaignId: CampaignId,
  opts: { heroId?: number; skipStateReset?: boolean } = {},
): Promise<void> {
  // 保存本篇原始快照以便随时切回
  if (!ctx._uw2InitWorld && ctx.initWorld) ctx._uw2InitWorld = ctx.initWorld;
  // 加载失败时保留原战役、世界和已绑定的资源，后续仍可以重新选择。
  const gd = campaignId === "gaiden" ? await loadGaidenAssets(ctx) : null;
  if (ctx.portAssets && !ctx._uw2PortOverrides) {
    ctx._uw2PortOverrides = {
      colony: ctx.portAssets.colony,
      itemMes: ctx.portAssets.itemMes,
    };
  }

  ctx.campaign = campaignId;
  ctx.state.setCampaign(campaignId);
  getUI(ctx).stage.releaseAllStageCaches();
  // 清除与战役绑定的运行期缓存
  ctx.storyData = null;
  ctx.events = null;
  ctx.duelHealthBalance = undefined;

  if (gd) {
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
      ctx.portAssets.colony = gd.colony;
      ctx.portAssets.itemMes = gd.itemMes;
    }
    const isSalvador = (opts.heroId ?? 0) === 1;
    const world = isSalvador ? gd.worldSalvador : gd.worldMiranda;
    ctx.initWorld = world;
    if (!opts.skipStateReset) ctx.state.restoreCurrentState(world);
  } else {
    ctx.art?.setCampaignOverlay?.(null, "");
    void ctx.art?.preloadUiArt?.().catch(() => {});
    ctx.bgm?.setCampaignOverlay?.(null);
    if (ctx.portAssets && ctx._uw2PortOverrides) {
      ctx.portAssets.colony = ctx._uw2PortOverrides.colony;
      ctx.portAssets.itemMes = ctx._uw2PortOverrides.itemMes;
    }
    ctx.initWorld = ctx._uw2InitWorld;
    if (!opts.skipStateReset) ctx.state.restoreCurrentState(ctx.initWorld);
  }
}
