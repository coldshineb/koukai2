// ui/controls/menu.ts — 菜单系统
import type { MenuControl, MenuRect } from "../../ports/controls_api.ts";
import { cleanText } from "../../text/text_util.ts";
import { lockWidePromptInput, runDomFloatingYesNo, runDomMenu, runDomYesNo } from "../modal_base.ts";
import { runDomBattleMenu, runDomBattleYesNo, showDomBattleContinue } from "../battle_hud.ts";

const btImodM = (a: number, b: number): number => a - Math.trunc(a / b) * b;

export interface MenuDeps {
  sys: any;
  scr: any;
}

/**
 * 菜单与按键输入。列表菜单 / 弹出菜单 / 是否 / 确认都用 DOM 窗口；
 * customMenu（海战选格等在 rects 上移动光标的菜单）保留原版的按键 / 鼠标语义，光标由渲染器按 cur 画。
 */
export class MenuSystem implements MenuControl {
  sys: any;
  scr: any;
  disabled = 0;
  mouseFlag = 0;
  hit = 0;
  cancelable = 0;
  count = 0;
  prev = 0;
  lineH = 0;
  cur = 0;
  wideAnchorCmd = -1;
  wideMenuTitle = "";
  rects: MenuRect[] = Array.from({ length: 120 }, () => ({ x0: 0, x1: 0, y0: 0, y1: 0 }));
  lastX = -1;
  lastY = -1;
  hexX?: number;

  constructor({ sys, scr }: MenuDeps) {
    this.sys = sys;
    this.scr = scr;
  }

  source(): number { const s = this.sys; return s.mouseAny() ? 1 : s.kbhit() ? 2 : 0; }
  async waitRelease(): Promise<void> { while (this.source()) { this.sys.flush(); await this.sys.poll(); } }
  async waitPress(): Promise<void> { while (!this.source()) { this.sys.flush(); await this.sys.poll(); } }

  readEvent(): number {
    const s = this.source();
    if (s === 1) { this.mouseFlag = 1; const e = this.sys.mouseEvent(); return e === 0x81 ? 0x0d : e === 0x82 ? 0x1b : 0; }
    if (s === 2) { this.mouseFlag = 0; return this.sys.getKey(); }
    return 0;
  }

  // ---- customMenu：原版 0FEA 段的选择循环（不画高亮） ----

  hitTest(): void {
    const { x, y } = this.sys.mousePos();
    if (x === this.lastX && y === this.lastY) return;
    this.lastX = x; this.lastY = y;
    for (let i = 0; i < this.count; i++) {
      const r = this.rects[i];
      if (r.x0 > x || r.x1 <= x || r.y0 > y || r.y1 <= y) continue;
      this.cur = i; this.hit = 1; return;
    }
    this.hit = 0;
  }

  inRect(r: MenuRect): boolean { return !(r.x0 > this.lastX || r.x1 <= this.lastX || r.y0 > this.lastY || r.y1 <= this.lastY); }

  /** 点在所有项之外：可取消时点在 rects[count]（整个可选区域）外 = 取消 */
  outsideClick(only: number): number {
    if (only) return 0;
    if (this.cancelable && !this.inRect(this.rects[this.count])) return 0x1b;
    return 0;
  }

  async getKey(): Promise<number> {
    this.lastX = this.lastY = -1;
    for (;;) {
      this.sys.rng.random(100);
      let k = this.readEvent();
      if (this.mouseFlag && k === 0x0d) {
        let si = 0;
        do {
          this.prev = this.cur;
          this.hitTest();
          k = this.hit ? 0x0d : this.outsideClick(si);
          si = 1;
          if (!this.sys.mouseAny()) break;
          await this.sys.poll();
        } while (true);
      }
      if (k) return k;
      await this.sys.poll();
    }
  }

  async navigate(C: number, step: number): Promise<number> {
    const k = await this.getKey();
    this.prev = this.cur;
    if (C === 13) return this.navigateGrid(k, C, step);
    const n = this.count;
    switch (k) {
      case 0x1c: case 0x36:
        if ((this.cur + 1) % C !== 0 && this.cur + 1 < n) this.cur += step; else this.cur -= C - 1; break;
      case 0x1d: case 0x34:
        if (this.cur % C !== 0) this.cur -= step;
        else if (this.cur - n + 1 !== 0) this.cur += C - 1; else this.cur -= step; break;
      case 0x1e: case 0x38:
        if (C <= this.cur) this.cur -= C; else this.cur += n - C; break;
      case 0x1f: case 0x32:
        if (C + this.cur < n) this.cur += C; else this.cur += C - n; break;
    }
    if (this.cur < 0 || this.cur >= n) this.cur = 0;
    this.sys.flush();
    return k;
  }

  /** 13 列六角格（海战战场）：斜向键 1 3 7 9 按奇偶列错位 */
  navigateGrid(k: number, C: number, step: number): number {
    const n = this.count, ev = !((this.hexX ?? 0) & 1), col = (c: number) => btImodM(btImodM(c, 0x0d), 2);
    let c = this.cur;
    switch (k) {
      case 0x1c: case 0x36: if (btImodM(c + 1, C) !== 0 && c + 1 < n) c += step; else c -= C - 1; break;
      case 0x1d: case 0x34: if (btImodM(c, C) !== 0) c -= step; else if (c - n + 1 !== 0) c += C - 1; else c -= step; break;
      case 0x1e: case 0x38: if (C <= c) c -= C; else c += n - C; break;
      case 0x1f: case 0x32: if (C + c < n) c += C; else c += C - n; break;
      case 0x31:
        if (btImodM(c, C) === 0 || (c < 0x9c && c >= 0x8f && btImodM(c, 2) === (ev ? 0 : 1))) c = 0x8f;
        else c += (col(c) !== 0) === ev ? 0x0c : -1;
        break;
      case 0x33:
        if (btImodM(Math.abs(c - 0x0c), C) === 0 || (c < 0x9c && c >= 0x8f && btImodM(c, 2) === (ev ? 0 : 1))) c = 0x9b;
        else c += (col(c) === 0) === ev ? 1 : 0x0e;
        break;
      case 0x37:
        if (btImodM(c, C) === 0 || (c < 0x0d && btImodM(c, 2) === (ev ? 0 : 1))) c = 0;
        else c -= (col(c) === 0) === ev ? 0x0e : 1;
        break;
      case 0x39:
        if (btImodM(Math.abs(c - 0x0c), C) === 0 || (c < 0x0d && btImodM(c, 2) === (ev ? 0 : 1))) c = 0x0c;
        else c += (col(c) === 0) === ev ? -0x0c : 1;
        break;
    }
    this.cur = c;
    this.sys.flush();
    return k;
  }

  async select(C: number): Promise<number> {
    if (this.count <= this.cur) this.cur = 0;
    const step = C === 1 ? 0 : 1;
    let k: number;
    for (;;) {
      k = await this.navigate(C, step);
      if (k === 0x0d && this.cur >= 0 && this.cur < 16 && (this.disabled & (1 << this.cur))) continue;
      if (k === 0x0d || k === 0x1b || k === 0x30) break;
    }
    await this.waitRelease();
    return (k === 0x1b || k === 0x30) ? 0xff : this.cur;
  }

  async customMenu(count: number, C: number, flags: number): Promise<number> {
    await this.waitRelease();
    this.count = count & 0xff;
    if (!(flags & 2)) this.cur = 0;
    this.cancelable = flags & 1;
    let r: number;
    do r = await this.select(C & 0xff); while (!this.cancelable && r === 0xff);
    await this.waitRelease();
    this.disabled = 0;
    return r;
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
    this.lineH = 0x10;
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
