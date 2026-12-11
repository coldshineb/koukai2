// ports/controls_api.ts — 场景与游戏逻辑使用的输入控件接口（实现在 ui/controls.ts，由 GameUI.installControls 装到 ctx 上）

/**
 * 菜单与按键输入：停用位 disabled（第 i 位 = 第 i 项不可选），
 * 菜单返回选中的序号，取消返回 0xff；yesNo 返回 1 = 是、0 = 否。
 */
export interface MenuControl {
  disabled: number;
  mouseFlag: number;
  wideMenuTitle: string;
  wideAnchorCmd: number;
  /** 1 = 鼠标按着，2 = 有按键，0 = 无输入 */
  source(): number;
  waitRelease(): Promise<void>;
  waitPress(): Promise<void>;
  /** 读一个输入：鼠标左键 = 0x0d，右键 = 0x1b，其余是按键码 */
  readEvent(): number;
  listMenu(x: number, y: number, table: string[], cancelable: number): Promise<number>;
  listMenuKeep(x: number, y: number, table: string[], cancelable: number): Promise<number>;
  popupMenu(table: string[], cancelable: number): Promise<number>;
  yesNo(promptText?: string): Promise<number>;
  /** 等玩家确认（对话框的“继续”） */
  waitPrompt(): Promise<void>;
}

/** 名称编辑：确认时直接更新具名实体的名称。 */
export interface NameEditor {
  prompt(kind: number, n: number): void;
  run(dest: { name: string }, max: number): Promise<1 | 2 | 3>;
}

/** 数量输入：取消时返回 0（cancelReturnsNull 时返回 null） */
export interface NumberInput {
  input(min: number, max: number, opts?: { cancelReturnsNull?: boolean }): Promise<number | null>;
}

/**
 * 清单选择：kind 低 6 位是清单种类，条目是 items；返回选中的行号，取消返回 -1。
 */
export interface ListPicker {
  select(kind: number, items: readonly number[], promptText?: string): Promise<number>;
}

/** 海面选点与海战选格 */
export interface CellPicker {
  /** 全视口海面选点，取消返回 null */
  selectWideSeaWorld(initWX: number, initWY: number, promptText?: string): Promise<{ wx: number; wy: number } | null>;
  /** 海战视口 13 × 12 六角格选格，返回行 × 13 + 列，取消返回 -1；onCursor 在光标移动时调用（供渲染光标） */
  selectBattleCell(init: number, oddCamera: boolean, onCursor: (cur: number) => void): Promise<number>;
}
