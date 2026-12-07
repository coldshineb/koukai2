// ui/dos/index.ts — 创建原版 UI 系统 (文字主控台 + 窗口 + 菜单 + GRAPH 图像 + 头像)
import { loadJSON } from "../../core/assets.ts";
import type { ArtRegistry } from "../../core/art_registry.ts";
import type { Font } from "../../core/font.ts";
import type { Screen } from "../../core/screen.ts";
import type { Sys } from "../../core/sys.ts";
import { Kao } from "../../decoders/kao.ts";
import { toSimp } from "../t2s.ts";
import { TextConsole } from "./console.ts";
import { Graph } from "./graph.ts";
import { MenuSystem } from "./menu.ts";
import { cprintf, type PrintfArg } from "./printf.ts";
import { WindowSystem } from "./window.ts";

export interface CreateUIContext {
  ASSETS: string;
  sys: Sys;
  scr: Screen;
  font: Font;
  art: ArtRegistry;
  codec: unknown;
  options: { readonly animate: boolean };
}

export async function createUI(ctx: CreateUIContext) {
  const gfx = new Uint8Array(0x4000);
  const msgText = await loadJSON<string[]>(ctx.ASSETS + "/text/message.json");
  const menuText = await loadJSON<string[]>(ctx.ASSETS + "/text/menu.json");
  const sys = ctx.sys;
  const con = new TextConsole(ctx.scr, ctx.font, { beep: () => {}, wait: n => sys.waitSpeed(n) });
  const win = new WindowSystem(ctx.scr, con, gfx, { wait: n => sys.waitTicks(n), options: ctx.options, sys });
  ctx.scr.wideArt = ctx.art;
  const graph = await new Graph(ctx.scr, ctx.art).load(ctx.ASSETS);
  const kao = new Kao(ctx.art);
  const menu = new MenuSystem({ sys, scr: ctx.scr, con, win, gfx, graph, codec: ctx.codec });

  const msgCache = new Map<number, Uint8Array>();
  const encodeMessage = (n: number): Uint8Array => {
    let buf = msgCache.get(n);
    if (!buf) {
      const raw = msgText[n] ?? "";
      buf = ctx.font.encode(raw.endsWith("{00}") ? raw : raw + "{00}");
      msgCache.set(n, buf);
    }
    return buf;
  };
  const message = (n: number, ...args: PrintfArg[]) => {
    cprintf(encodeMessage(n), args, ch => con.putc(ch));
  };
  const messageText = (n: number): string =>
    toSimp((msgText[n] ?? "").replace(/\{[0-9A-F]{2}\}/g, "").replace(/\uE2BE/g, "十"));
  const printf = (fmt: Uint8Array | string, ...args: PrintfArg[]) =>
    cprintf(typeof fmt === "string" ? ctx.font.encode(fmt + "\0") : fmt, args, ch => con.putc(ch));
  const menuItems = (n: number): Uint8Array[] =>
    menuText[n].replace(/^(?:\{[0-9A-F]{2}\}|[^{]){2}/, "").split("{00}").slice(0, -1).map(s => ctx.font.encode(s + "{00}"));

  return { con, win, graph, kao, menu, gfx, message, messageText, printf, menuItems };
}
