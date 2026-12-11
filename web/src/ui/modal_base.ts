// ui/modal_base.ts — 通用弹窗与基础交互组件库
// 统一管理弹窗栈、头像合成与确认/列表/数值输入窗口。
// 严格遵守：100% 原版游戏文本、支持多层嵌套弹窗 (modalDepth)。
// 拆分说明：部分函数已移到 ui/modal_base/*.ts，这里重新导出原有的对外名字。
export { isDialogInputCovered, preserveScroll, createScrollMemory, getComposedPortraitCached, getComposedPortraitSrc, getPersonPortraitSrc, isWorldInputLocked, isWidePromptInputLocked, lockWidePromptInput } from "./modal_base/stack.ts";
export type { ScrollMemory, PersonPortraitOptions } from "./modal_base/stack.ts";
export { waitDomContinue, getGraphArtUrl, getBuildingArtUrl, mountBuildingBanner, syncTabButtons, isEditableControl, bindNumericDraftPair, handleModalTabArrowKey } from "./modal_base/navigation.ts";
export type { DomModalHandle, TabButtonSpec } from "./modal_base/navigation.ts";
export { createDomModal, runDomMenu, runDomYesNo, runDomList, createSegGroup } from "./modal_base/modal.ts";
export type { DomDialogPortrait, SegBtnSpec } from "./modal_base/modal.ts";
export { runDomNumPad, runDomStoryCard, runDomInfoLines, splitLordHeader } from "./modal_base/cards.ts";
export { syncDomDialog, runDomFloatingYesNo, showWideNotice } from "./modal_base/dialog.ts";
export { syncAndroidSafeInsets, getSafeInsets, onSafeInsetsChange, initSafeAreaSync } from "./modal_base/safe_area.ts";
export type { SafeInsets } from "./modal_base/safe_area.ts";


