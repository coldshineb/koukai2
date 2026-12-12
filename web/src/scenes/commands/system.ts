// scenes/commands/system.ts — Commands: 功能、设置、存读档与退出
// 这组方法由 commands.ts 的 mixinMethods 挂到 Commands.prototype 上； 方法里的 this 即 Commands（ThisType）。
import type { Commands } from "../commands.ts";
import { MenuId, OptionFlag, GameConst, EndingCode } from "../../model/flags.ts";
import { captureManualSave } from "../../save/format.ts";
import { readStoredSave, type LoadSource } from "../../save/store.ts";
import { canCaptureSave, withSaveBlocked } from "../../game/save_guard.ts";
import { loadGaidenAssets } from "../../game/gaiden_assets.ts";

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
          await this.saveLoad(0);
          break;
        case 2:
          if (await this.saveLoad(1)) return 1;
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

  async queueLoad(source: LoadSource): Promise<0 | 1> {
    const c = this.c;
    if (c.pendingGameLoad || c.palette!.ending) return 0;
    try {
      const saved = c.saveStore && readStoredSave(c.saveStore, source);
      if (!saved) {
        c.shell?.showToast?.("存档槽位为空");
        return 0;
      }
      if (saved.snapshot.campaign === "gaiden" && c.campaign !== "gaiden") {
        await withSaveBlocked(c, () => loadGaidenAssets(c));
      }
      c.pendingGameLoad = saved;
    } catch (error) {
      c.shell?.showToast?.("读取存档失败：" + (error instanceof Error ? error.message : String(error)));
      return 0;
    }
    // 先验证目标，再中止本局。统一由时钟重建场景，避免在旧场景中继续执行新档的事件。
    this.rt.time = this.rt.day = this.rt.month = GameConst.TIME_ABORT;
    c.palette!.ending = EndingCode.RETIRE;
    return 1;
  },

  async saveLoad(mode: number): Promise<0 | 1> {
    if (mode === 1) {
      const selected = await this.c.shell?.saveModal?.open("load");
      return selected == null ? 0 : this.queueLoad(selected);
    }
    await this.save(mode);
    return 0;
  },

  // 存盘
  async save(_mode: number): Promise<0 | 1> {
    if (!this.c.shell?.saveModal) return 0;
    const f = this.c.saveStore!;
    const sel = await this.c.shell.saveModal.open("save");
    if (sel === null || typeof sel !== "number") return 0;
    if (!canCaptureSave(this.c)) {
      this.c.shell.showToast?.("当前操作尚未结束，请稍后再保存");
      return 0;
    }
    try {
      await f.saveNamed(sel, captureManualSave(this.st, this.rt), this.st.extraTradeLogs);
    } catch (error) {
      this.c.shell.showToast?.("保存失败：" + (error instanceof Error ? error.message : String(error)));
      return 0;
    }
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
