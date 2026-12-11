// scenes/commands/system.ts — Commands: 功能、设置、存读档与退出
// 这组方法由 commands.ts 的 mixinMethods 挂到 Commands.prototype 上； 方法里的 this 即 Commands（ThisType）。
import type { Commands } from "../commands.ts";
import { MenuId, OptionFlag, GameConst, EndingCode } from "../../model/flags.ts";
import { WorldConst } from "../../model/world_helpers.ts";

export const systemMethods = {

  // 功能
  async functions(): Promise<0 | 1> {
    const g = this.m.globals;
    const { menu, palette } = this.c;
    const items = this.c.menuItems!(MenuId.FUNCTIONS).slice(0, 4);
    while (!palette!.ending) {
      menu!.disabled = 0;
      const r = await this.popMenu(0xf8, items, "功能");
      switch (r) {
        case 0: {
          const o = g.options;
          await this.settings();
          if ((g.options ^ o) & OptionFlag.FRAME_16) {
            await this.reenter();
          }   // 环境设置不会改 bit7 (死码, 照搬)
          break;
        }
        case 1:
          if (g.port !== null) g.lastPort = WorldConst.TOTAL_PORTS;                // 读档后重新读入入口表但保留位置
          await this.saveLoad(0);
          break;
        case 2:
          if (await this.saveLoad(1)) {
            this.rt.time = this.rt.day = this.rt.month = GameConst.TIME_ABORT;
            return 1;
          }
          break;
        case 3: await this.quit(); break;
        default: return 0;
      }
    }
    return 0;
  },

  // 环境设置
  async settings(): Promise<void> {
    await this.ui.workbenches.runSettings?.(this.c);
  },

  async saveLoad(mode: number): Promise<0 | 1> {
    if (mode === 1) {
      const ok = await this.c.openSaveMenu?.();
      if (ok) {
        await this.reenter();
        return 1;
      }
      return 0;
    }
    await this.save(mode);
    return 0;
  },

  // 存盘
  async save(_mode: number): Promise<0 | 1> {
    if (!this.c.shell?.saveModal) return 0;
    const m = this.m;
    const g = m.globals;
    const f = this.c.saveStore!;
    const sel = await this.c.shell.saveModal.open("save");
    if (sel === null || typeof sel !== "number") return 0;
    const rt = this.rt;
    g.year = rt.year;
    g.month = rt.month;
    g.day = rt.day;
    g.time = rt.time;
    f.saveNamed(sel, this.st.captureNamedState(), this.st.extraTradeLogs);
    this.c.shell?.showToast?.(`已保存到槽位 ${sel + 1}`);
    return 1;
  },

  async quit(): Promise<void> {
    const { palette } = this.c;
    const yes = await this.ui.primitives.confirmDialog(
      () => this.dec(this.S.quitAsk),
    );
    if (!yes) return;
    await palette!.fadeBlack();
    palette!.ending = EndingCode.QUIT_TO_TITLE;
  },
} satisfies ThisType<Commands>;

export type SystemMethods = typeof systemMethods;
