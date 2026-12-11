// TavernMixin 各方法组共用的类型
import type { PrintfArg } from "../../text/printf.ts";

export interface GirlDialogue {
  say(n: number, ...args: PrintfArg[]): void;
  append(n: number, ...args: PrintfArg[]): void;
  position(x: number, y: number): void;
  wait(): Promise<void> | void;
}
