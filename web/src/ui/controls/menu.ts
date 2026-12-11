// ui/controls/menu.ts — 菜单系统
import type { MenuControl } from "../../ports/controls_api.ts";
import { cleanText } from "../../text/text_util.ts";
import { lockWidePromptInput } from "../modal_base/stack.ts";
import { runDomFloatingYesNo } from "../modal_base/dialog.ts";
import { runDomMenu, runDomYesNo } from "../modal_base/modal.ts";
import { runDomBattleMenu, runDomBattleYesNo } from "../battle_hud/turn.ts";
import { showDomBattleContinue } from "../battle_hud/root.ts";
import { Key, MouseCode } from "../../platform/keys.ts";

export interface MenuDeps {
  sys: any;
  scr: any;
}

/**
 * 菜单与按键输入。列表菜单 / 弹出菜单 / 是否 / 确认都用 DOM 窗口。
 */
export class MenuSystem implements MenuControl {
  sys: any;
  scr: any;
  disabled = 0;
  mouseFlag = 0;
  wideAnchorCmd = -1;
  wideMenuTitle = "";

  constructor({ sys, scr }: MenuDeps) {
    this.sys = sys;
    this.scr = scr;
  }

  source(): number { const s = this.sys; return s.mouseAny() ? 1 : s.kbhit() ? 2 : 0; }
  async waitRelease(): Promise<void> { while (this.source()) { this.sys.flush(); await this.sys.poll(); } }
  async waitPress(): Promise<void> { while (!this.source()) { this.sys.flush(); await this.sys.poll(); } }

  readEvent(): number {
    const s = this.source();
    if (s === 1) { this.mouseFlag = 1; const e = this.sys.mouseEvent(); return e === MouseCode.LEFT ? Key.ENTER : e === MouseCode.RIGHT ? Key.ESC : 0; }
    if (s === 2) { this.mouseFlag = 0; return this.sys.getKey(); }
    return 0;
  }

  // ---- DOM 菜单 ----

  async listMenu(_x: number, _y: number, table: string[], cancelable: number): Promise<number> {
    return this.wideListMenu(table, cancelable);
  }

  async listMenuKeep(_x: number, _y: number, table: string[], cancelable: number): Promise<number> {
    return this.wideListMenu(table, cancelable);
  }


  async wideListMenu(table: string[], cancelable: number): Promise<number> {
    await this.waitRelease();
    const labels = table.map(s => cleanText(s));
    const r = this.scr._battleHudActive
      ? await runDomBattleMenu(labels, this.disabled, !!cancelable, this.wideMenuTitle || "战斗指令")
      : await runDomMenu(
          labels,
          this.disabled,
          !!cancelable,
          this.wideMenuTitle || "",
          this.scr.wideDialog?.text || "",
          {
            art: this.scr.wideArt,
            portraitId: this.scr.wideDialog?.portraitId ?? null,
            portraitComposed: this.scr.wideDialog?.portraitComposed ?? null,
            portraitUrl: this.scr.wideDialog?.portraitUrl ?? null,
            portraitKind: this.scr.wideDialog?.portraitKind,
            speaker: this.scr.wideDialog?.speaker ?? null,
          },
        );
    this.disabled = 0;
    await this.waitRelease();
    return r;
  }

  async popupMenu(table: string[], cancelable: number): Promise<number> {
    return this.wideListMenu(table, cancelable);
  }

  async yesNo(promptText?: string): Promise<0 | 1> {
    return (await this.wideYesNo(promptText)) ? 1 : 0;
  }

  async wideYesNo(promptText?: string): Promise<number> {
    await this.waitRelease();
    const r = this.scr._battleHudActive
      ? await runDomBattleYesNo(promptText ?? (this.scr._battleMsg?.() || this.scr.wideDialog?.text || ""), "是", "否")
      : (this.scr.wideDialog?.text && document.body?.dataset.uw2Modal !== "open")
        ? await runDomFloatingYesNo(this.scr, "是", "否")
        : await runDomYesNo(this.scr.wideDialog?.text || "", "是", "否", {
            art: this.scr.wideArt,
            portraitId: this.scr.wideDialog?.portraitId ?? null,
            portraitComposed: this.scr.wideDialog?.portraitComposed ?? null,
            portraitUrl: this.scr.wideDialog?.portraitUrl ?? null,
            portraitKind: this.scr.wideDialog?.portraitKind,
            speaker: this.scr.wideDialog?.speaker ?? null,
          });
    await this.waitRelease();
    return r;
  }

  async waitBattlePrompt(): Promise<void> {
    const { sys, scr } = this;
    const unlock = lockWidePromptInput();
    const canvas = scr.canvas;
    let confirmed = false;
    let confirmKey = "";
    const confirm = () => { confirmed = true; };
    const onClick = (e: MouseEvent) => { if (e.button === 0) confirm(); };
    const onKeyDown = (e: KeyboardEvent) => {
      if (document.body.dataset.uw2Modal === "open" || (e.key !== "Enter" && e.key !== " ")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat && !confirmKey) confirmKey = e.code || e.key;
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (!confirmKey || (e.code || e.key) !== confirmKey) return;
      confirmKey = "";
      confirm();
    };
    const onBlur = () => { confirmKey = ""; };
    let hideContinue: (() => void) | undefined;
    try {
      await this.waitRelease();
      sys.mouse.lastClick = null;
      hideContinue = showDomBattleContinue(scr._battleMsg?.() || "", confirm);
      canvas?.addEventListener("click", onClick);
      window.addEventListener("keydown", onKeyDown, true);
      window.addEventListener("keyup", onKeyUp, true);
      window.addEventListener("blur", onBlur);
      // 等确认键松开，防止长按产生的重复输入进入后续战斗。
      while (!confirmed || confirmKey) {
        if (sys.mouseLeft()) confirm();
        sys.flush();
        await sys.poll();
      }
      await this.waitRelease();
    } finally {
      canvas?.removeEventListener("click", onClick);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", onBlur);
      hideContinue?.();
      sys.mouse.lastClick = null;
      unlock?.();
    }
  }

  async waitPrompt(): Promise<void> {
    const dialog = this.scr.wideDialog;
    if (dialog) {
      const unlock = this.scr._battleHudActive ? undefined : lockWidePromptInput();
      try {
        if (unlock) this.sys.mouse.lastClick = null;
        await this.waitRelease();
        dialog.waiting = true;
        this.scr.dirty = true;
        try {
          await this.waitPress();
        } finally {
          dialog.waiting = false;
          this.scr.dirty = true;
        }
        await this.waitRelease();
      } finally {
        if (unlock) {
          this.sys.mouse.lastClick = null;
          unlock();
        }
      }
      return;
    }
    if (this.scr._battleHudActive) {
      await this.waitBattlePrompt();
      return;
    }
    // 没有对话框时（原版直接写在画面上的文字，现代界面不显示），只等玩家按一次键
    await this.waitRelease();
    while (!(await this.sys.waitOrKeyTenths(4))) { /* 等按键或点击 */ }
    await this.waitRelease();
  }
}

/** 现代控件用到的菜单输入：等按键松开、读一个按键 / 鼠标事件 */
export interface MenuInput {
  waitRelease(): Promise<void>;
  readEvent(): number;
  mouseFlag: number;
}
