// ui/expedition_modal.ts — 独立可拖拽「航海统筹面板」浮窗（需在环境设置中开启，F8 或顶部栏入口呼出）
// 提供港口快速传送、当前存档未发现村落与补给港核查、主角数值/金币/声望/舰队与全体航海家资料编辑。
// 拆分说明：部分函数已移到 ui/expedition_modal/*.ts，这里重新导出原有的对外名字。
export { closeExpeditionWindow, toggleExpeditionWindow } from "./expedition_modal/window.ts";


