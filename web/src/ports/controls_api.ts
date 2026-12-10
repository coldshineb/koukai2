// ports/controls_api.ts — 场景与游戏逻辑使用的输入控件接口（实现在 ui/controls.ts，由 GameUI.installControls 装到 ctx 上）

/** 菜单项 / 可点区域（原版 640×400 坐标） */
export interface MenuRect {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/**
 * 菜单与按键输入（原版 MAIN.EXE 0FEA 段菜单系统的输入语义）：
 * 选中项 cur、上一项 prev、条目数 count、停用位 disabled（第 i 位 = 第 i 项不可选），
 * 菜单返回选中的序号，取消返回 0xff；yesNo 返回 1 = 是、0 = 否。
 */
export interface MenuControl {
  disabled: number;
  mouseFlag: number;
  count: number;
  prev: number;
  cur: number;
  lineH: number;
  hexX?: number;
  wideMenuTitle: string;
  wideAnchorCmd: number;
  rects: MenuRect[];
  /** 1 = 鼠标按着，2 = 有按键，0 = 无输入 */
  source(): number;
  waitRelease(): Promise<void>;
  waitPress(): Promise<void>;
  /** 读一个输入：鼠标左键 = 0x0d，右键 = 0x1b，其余是按键码 */
  readEvent(): number;
  listMenu(x: number, y: number, table: Uint8Array[], cancelable: number): Promise<number>;
  listMenuKeep(x: number, y: number, table: Uint8Array[], cancelable: number): Promise<number>;
  popupMenu(table: Uint8Array[], cancelable: number): Promise<number>;
  /** 在 rects[0..count) 上按 C 列移动光标选一项（flags 1 = 可取消，2 = 保留当前 cur） */
  customMenu(count: number, C: number, flags: number): Promise<number>;
  yesNo(promptText?: string): Promise<number>;
  /** 等玩家确认（对话框的“继续”） */
  waitPrompt(): Promise<void>;
}

export interface NameInputKeyboardData {
  strokeGroups: { strokes: number | null; startCode: number; skipAtCode: number; resumeAtCode: number; endCodeExclusive: number }[];
  alphanumeric: { startCode: number; endCodeExclusive: number };
}

/** 姓名输入用的资料（newgame.json） */
export interface NameInputData {
  strings: Record<string, string>;
  prompts: Record<"givenName" | "familyName" | "shipName" | "nickname", string>;
  keyboard: NameInputKeyboardData;
}

/** 姓名 / 船名输入：prompt 选提示种类，run 把结果写到 dest 地址（1 = 确定，2 / 3 = 取消类） */
export interface NameEditor {
  prompt(kind: number, n: number): void;
  run(dest: number, max: number): Promise<1 | 2 | 3>;
}

/** 数量输入：取消时返回 0（cancelReturnsNull 时返回 null） */
export interface NumberInput {
  input(min: number, max: number, opts?: { cancelReturnsNull?: boolean }): Promise<number | null>;
}

/**
 * 清单选择：al 低 6 位是清单种类（kind），0x40 = 返回 ctx.persons[选中行] 而不是行号，
 * 0x80 = 选完关窗（原版语义，现代清单没有对应的窗口层）；取消返回 -1。条目是 ctx.persons[0..count)。
 */
export interface ListPicker {
  select(al: number, count: number, promptText?: string): Promise<number>;
}

/** 海面选格：返回格子序号，取消返回 -1 */
export interface CellPicker {
  select(x0: number, y0: number, cols: number, w: number, h: number, rows: number, init: number): Promise<number>;
  /** 下一次选格时显示的提示（选完清空） */
  widePrompt?: string;
  /** 全视口海面选点（不限 24×24 窗口），取消返回 null */
  selectWideSeaWorld?(initWX: number, initWY: number): Promise<{ wx: number; wy: number } | null>;
}
