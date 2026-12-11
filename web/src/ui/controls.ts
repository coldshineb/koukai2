// ui/controls.ts — 16:9 DOM 输入控件（菜单、清单、数量输入、选格、姓名输入）
// 拆分说明：部分函数已移到 ui/controls/*.ts，这里重新导出原有的对外名字。
import type { NameEditor } from "../ports/controls_api.ts";
export { MenuSystem } from "./controls/menu.ts";
export type { MenuDeps, MenuInput } from "./controls/menu.ts";
export { ListSelect, NumPad } from "./controls/list_num.ts";
export type { ListSelectContext } from "./controls/list_num.ts";
export { CellSelect } from "./controls/cell_select.ts";
export type { CellSelectContext } from "./controls/cell_select.ts";

/** 姓名输入框的结果：1 = 确认（text 为新名字），2 = 取消，3 = 留空 */
export type NameDialogResult = { status: 1 | 2 | 3; text?: string };
type OpenNameDialog = (opts: { title: string; defaultValue: string }) => Promise<NameDialogResult>;

export class NameInput implements NameEditor {
  private kind = 3;

  constructor(private readonly open: OpenNameDialog) {}

  prompt(kind: number): void {
    this.kind = kind;
  }

  async run(dest: { name: string }, _max: number): Promise<1 | 2 | 3> {
    const titles = ["请输入名字", "请输入姓氏", "请输入船名", "请输入名称"];
    const res = await this.open({ title: titles[this.kind] ?? "请输入名称", defaultValue: dest.name });
    if (res.status === 1 && res.text) dest.name = res.text;
    return res.status;
  }
}
