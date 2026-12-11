// ui/title_screen.ts — 标题画面、主人公选择与版本提示条
// 拆分说明：部分函数已移到 ui/title_screen/*.ts，这里重新导出原有的对外名字。
export { runDomNewGameSelect } from "./title_screen/new_game.ts";
export type { NewGameHeroOption, NewGameGaidenOptions } from "./title_screen/new_game.ts";
export { isDomTitleEntryLocked, subscribeTitleEntryLock, setDomTitleEntryLocked, setDomTitleWarmupStatus, hasActiveDomTitleScreen, wakeDomTitleMenu, fadeDomTitleScreenToBlack, fadeOutDomTitleScreen, runDomTitleMenu } from "./title_screen/menu.ts";
export type { TitleWarmupStatus } from "./title_screen/menu.ts";


