// ui/text_system.ts — 创建文字输出与窗口栈（message / printf / messageString / composeText、TextOut、WindowStack）及 GRAPH 图像 / 头像读取；菜单等输入控件由 GameUI.installControls 装上
import { loadJSON } from "../platform/assets.ts";
import { mainMenuItems, mainMessageBytes, messageDisplayText, type MainMenu, type MainMessage } from "../text/main_text.ts";
import type { ArtRegistry } from "../data/art_registry.ts";
import type { TextSink } from "../ports/context.ts";

import type { Font } from "../text/font.ts";
import type { Screen } from "../app/screen.ts";
import type { Sys } from "../platform/sys.ts";
import { toSimp } from "../text/t2s.ts";
import { composeCstrText, formatCstrText } from "../text/text_util.ts";
import { TextOut } from "../text/text_out.ts";
import { Graph } from "../app/graph.ts";
import { cprintf, type PrintfArg } from "../text/printf.ts";
import { WindowStack } from "../text/window_stack.ts";

export interface TextSystemContext {
  ASSETS: string;
  sys: Sys;
  scr: Screen;
  font: Font;
  art: ArtRegistry;
  codec: unknown;
  options: { readonly animate: boolean };
}

export async function createTextSystem(ctx: TextSystemContext) {
  const msgText = await loadJSON<MainMessage[]>(ctx.ASSETS + "/text/message.json");
  const menuText = await loadJSON<MainMenu[]>(ctx.ASSETS + "/text/menu.json");
  const textOut = new TextOut();
  const win = new WindowStack();
  ctx.scr.wideArt = ctx.art;
  const graph = await new Graph(ctx.scr, ctx.art).load(ctx.ASSETS);
  // 预载随机头像部件图集（现代对话框 / 弹窗拼合无名人物头像用）
  if (typeof ctx.art?.kaoPartSheet === "function") {
    const art = ctx.art;
    const parts = ["a", "b", "c", "d", "e"]
      .map(k => art.kaoPartSheet(k))
      .filter((e): e is NonNullable<typeof e> => Boolean(e))
      .map(e => `${art.baseUrl}/${e.path}`);
    void art.preloadUrls(parts);
  }

  const msgCache = new Map<number, Uint8Array>();
  const encodeMessage = (n: number): Uint8Array => {
    let buf = msgCache.get(n);
    if (!buf) {
      buf = mainMessageBytes(ctx.font, msgText[n]);
      msgCache.set(n, buf);
    }
    return buf;
  };
  const message = (n: number, ...args: PrintfArg[]) => {
    cprintf(encodeMessage(n), args, ch => textOut.putc(ch));
  };
  const messageText = (n: number): string =>
    toSimp(messageDisplayText(msgText[n]).replace(/\uE2BE/g, "十"));
  const printf = (fmt: Uint8Array | string, ...args: PrintfArg[]) =>
    cprintf(typeof fmt === "string" ? ctx.font.encode(fmt + "\0") : fmt, args, ch => textOut.putc(ch));
  const menuItems = (n: number): Uint8Array[] => mainMenuItems(ctx.font, menuText[n]);
  /** 第 n 条 MESSAGE.DAT 消息展开后的现代文本（不经过文字主控台） */
  const messageString = (n: number, ...args: PrintfArg[]): string => formatCstrText(ctx.codec, encodeMessage(n), args);
  const toFmtBytes = (fmt: Uint8Array | string): Uint8Array => (typeof fmt === "string" ? ctx.font.encode(fmt + "\0") : fmt);
  /** 原版 printf 格式串展开后的现代文本（不经过文字主控台） */
  const printfString = (fmt: Uint8Array | string, ...args: PrintfArg[]): string =>
    formatCstrText(ctx.codec, toFmtBytes(fmt), args);
  /** 多段 message / printf 依次拼成一段现代文本（不经过文字主控台） */
  const composeText = (build: (t: TextSink) => void): string =>
    composeCstrText(ctx.codec, (emit, puts) => build({
      message: (n, ...args) => emit(encodeMessage(n), args),
      printf: (fmt, ...args) => emit(toFmtBytes(fmt), args),
      puts,
    }));

  return { textOut, win, graph, message, messageText, messageString, printf, printfString, composeText, menuItems };
}
