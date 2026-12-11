// platform/keys.ts — 游戏内按键码：Sys.getKey() 和 MenuControl.readEvent() 返回的值
// 数字和字母键就是它们的 ASCII 码；方向键、功能键等由 Sys 换算成下面这些码。
export const Key = {
  /** 回车、空格，菜单里也代表鼠标左键 */
  ENTER: 0x0d,
  /** Esc，菜单里也代表鼠标右键 */
  ESC: 0x1b,
  /** 数字 0：和 Esc 一样当作取消 */
  ZERO: 0x30,
  RIGHT: 0x1c,
  LEFT: 0x1d,
  UP: 0x1e,
  DOWN: 0x1f,
  /** 数字键 1–9：小键盘方向（7 8 9 / 4 5 6 / 1 2 3），5 是停船 */
  NUM1: 0x31, NUM2: 0x32, NUM3: 0x33, NUM4: 0x34, NUM5: 0x35, NUM6: 0x36, NUM7: 0x37, NUM8: 0x38, NUM9: 0x39,
  F1: 0x16,
  F2: 0x14,
  F3: 0x02,
  F4: 0x19,
  PAGE_UP: 0x3f,
  PAGE_DOWN: 0x3e,
  DELETE: 0x7f,
  /** 没有对应游戏键的按键 */
  UNKNOWN: 0xff,
  /** 走路、航海时的鼠标左键点击（和 UNKNOWN 同值） */
  CLICK: 0xff,
} as const;

/** Sys.mouseEvent() 的返回值 */
export const MouseCode = {
  NONE: 0x80,
  LEFT: 0x81,
  RIGHT: 0x82,
} as const;

/** Esc 或数字 0 */
export const isCancelKey = (k: number): boolean => k === Key.ESC || k === Key.ZERO;

export const KeyDir = { NONE: 0, UP: 1, RIGHT: 2, DOWN: 3, LEFT: 4 } as const;
export type KeyDir = typeof KeyDir[keyof typeof KeyDir];

/** 方向键、小键盘 8/6/2/4、WASD（大小写）对应的方向；其它键为 NONE */
export function keyDir(k: number): KeyDir {
  switch (k) {
    case Key.UP: case Key.NUM8: case 0x77: case 0x57: return KeyDir.UP;       // w W
    case Key.RIGHT: case Key.NUM6: case 0x64: case 0x44: return KeyDir.RIGHT; // d D
    case Key.DOWN: case Key.NUM2: case 0x73: case 0x53: return KeyDir.DOWN;   // s S
    case Key.LEFT: case Key.NUM4: case 0x61: case 0x41: return KeyDir.LEFT;   // a A
    default: return KeyDir.NONE;
  }
}
