// renderer/world.ts — 16:9 (1280×720) 全屏 Canvas 2D 港口/海面视口渲染器
// 拆分说明：部分函数已移到 renderer/world/*.ts，这里重新导出原有的对外名字。
export { setWorldHudSync, releaseWorldRendererCaches } from "./world/stage.ts";
export { renderWidePort } from "./world/port.ts";
export { renderWideSea } from "./world/sea.ts";

