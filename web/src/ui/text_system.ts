// ui/text_system.ts — 创建文字输出（TextOut + text/messages.ts）与窗口栈；菜单等输入控件由 GameUI.installControls 装上
import { loadJSON } from "../platform/assets.ts";
import type { ArtRegistry } from "../data/art_registry.ts";
import type { Screen } from "../renderer/screen.ts";
import type { Sys } from "../platform/sys.ts";
import { TextOut } from "../text/text_out.ts";
import { createMessageApi } from "../text/messages.ts";
import { WindowStack } from "../text/window_stack.ts";

export interface TextSystemContext {
  ASSETS: string;
  sys: Sys;
  scr: Screen;
  art: ArtRegistry;
}

export async function createTextSystem(ctx: TextSystemContext) {
  const messages = await loadJSON<string[]>(ctx.ASSETS + "/text/message.json");
  const textOut = new TextOut();
  const win = new WindowStack();
  ctx.scr.wideArt = ctx.art;
  // 预载随机头像部件图集（对话框 / 弹窗拼合无名人物头像用）
  if (typeof ctx.art?.kaoPartSheet === "function") {
    const art = ctx.art;
    const parts = ["a", "b", "c", "d", "e"]
      .map(k => art.kaoPartSheet(k))
      .filter((e): e is NonNullable<typeof e> => Boolean(e))
      .map(e => `${art.baseUrl}/${e.path}`);
    void art.preloadUrls(parts);
  }
  return { textOut, win, ...createMessageApi(messages, textOut) };
}
