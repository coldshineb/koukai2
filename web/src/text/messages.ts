// text/messages.ts — 游戏文本接口：message / printf 写到对话框，messageString / printfString / composeText 只返回字符串。
// 游戏（ui/text_system.ts）与测试共用这一份实现。
import { MAIN_MENUS } from "./main_text.ts";
import { formatGameText, type PrintfArg } from "./printf.ts";
import { cleanText } from "./text_util.ts";
import type { TextOut } from "./text_out.ts";

export interface TextSink {
  message(id: number, ...args: PrintfArg[]): void;
  printf(fmt: string, ...args: PrintfArg[]): void;
  puts(text: string): void;
}

export function createMessageApi(messages: readonly string[], textOut?: TextOut | null) {
  const messageText = (n: number): string => messages[n] ?? "";
  return {
    messageText,
    message: (n: number, ...args: PrintfArg[]) => textOut?.puts(formatGameText(messageText(n), args)),
    printf: (fmt: string, ...args: PrintfArg[]) => textOut?.puts(formatGameText(fmt, args)),
    /** 第 n 条消息按参数展开后的文本 */
    messageString: (n: number, ...args: PrintfArg[]): string => cleanText(formatGameText(messageText(n), args)),
    /** 格式串按参数展开后的文本 */
    printfString: (fmt: string, ...args: PrintfArg[]): string => cleanText(formatGameText(fmt, args)),
    /** 多段 message / printf 依次拼成一段文本 */
    composeText: (build: (t: TextSink) => void): string => {
      let out = "";
      build({
        message: (n, ...args) => { out += formatGameText(messageText(n), args); },
        printf: (fmt, ...args) => { out += formatGameText(fmt, args); },
        puts: text => { out += text; },
      });
      return cleanText(out);
    },
    menuItems: (n: number): string[] => [...(MAIN_MENUS[n] ?? [])],
  };
}
