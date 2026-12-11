// ui/battle_hud.ts — 海战 HUD、战场 Canvas 视图与信息弹窗
// 左侧 (20, 10, 728×700) 渲染 1.75× 缩放六角格海战场，右侧显示旗舰状态、风向与战术小地图。
// 拆分说明：部分函数已移到 ui/battle_hud/*.ts，这里重新导出原有的对外名字。
export { BATTLE_VIEWPORT, computeBattleMinimapCenter, hideDomBattleHud, showDomBattleContinue, hitTestBattleShip, syncDomBattleHud } from "./battle_hud/root.ts";
export type { BattleShipHit } from "./battle_hud/root.ts";
export { runDomBattleTurnPanel, runDomBattleMenu, runDomBattleYesNo } from "./battle_hud/turn.ts";
export { runDomBattleInfoModal } from "./battle_hud/info_modal.ts";
export { runDomBattleSignal, runDomBattleShipOrders } from "./battle_hud/orders.ts";
export { runDomBattleCaptureModal } from "./battle_hud/capture.ts";
export { computeBattleViewport, resolveBattleFocusPos, renderWideBattle } from "./battle_hud/view.ts";


