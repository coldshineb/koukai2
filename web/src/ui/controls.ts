// ui/controls.ts — 16:9 DOM 输入控件（菜单、清单、数量输入、选格、姓名输入）
import type { CellPicker, ListPicker, MenuControl, MenuRect, NameEditor, NumberInput } from "../ports/controls_api.ts";
import { ListRowFormatter, type ListRowContext } from "../game/list_rows.ts";
import type { WorldModel } from "../model/schema_views.ts";
import { encodeUtf8FieldBytes } from "../text/utf8_cstr.ts";
import { readCstrAtAddr, writeCstrAtAddr } from "../model/world_helpers.ts";
import { decodeCleanCstr, toSimp } from "../text/text_util.ts";
import { UI_STR } from "./strings.ts";
import { runDomDelegatePortPicker } from "./delegate_port_modal.ts";
import { runDomPersonPicker } from "./person_picker_modal.ts";
import {
  lockWidePromptInput,
  runDomFloatingYesNo,
  runDomList,
  runDomMenu,
  runDomNumPad,
  runDomYesNo,
} from "./modal_base.ts";
import { runDomBattleMenu, runDomBattleYesNo, showDomBattleContinue } from "./battle_hud.ts";

const btImodM = (a: number, b: number): number => a - Math.trunc(a / b) * b;

export interface MenuDeps {
  sys: any;
  scr: any;
  codec?: unknown;
}

/**
 * 菜单与按键输入。列表菜单 / 弹出菜单 / 是否 / 确认都用 DOM 窗口；
 * customMenu（海战选格等在 rects 上移动光标的菜单）保留原版的按键 / 鼠标语义，光标由渲染器按 cur 画。
 */
export class MenuSystem implements MenuControl {
  sys: any;
  scr: any;
  codec: any;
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

  constructor({ sys, scr, codec = null }: MenuDeps) {
    this.sys = sys;
    this.scr = scr;
    this.codec = codec;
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
    this.sys.mouseShow();
    if (this.count <= this.cur) this.cur = 0;
    const step = C === 1 ? 0 : 1;
    let k: number;
    for (;;) {
      k = await this.navigate(C, step);
      if (k === 0x0d && this.cur >= 0 && this.cur < 16 && (this.disabled & (1 << this.cur))) continue;
      if (k === 0x0d || k === 0x1b || k === 0x30) break;
    }
    await this.waitRelease();
    this.sys.mouseHide();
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

  async listMenu(_x: number, _y: number, table: Uint8Array[], cancelable: number): Promise<number> {
    return this.wideListMenu(table, cancelable);
  }

  async listMenuKeep(_x: number, _y: number, table: Uint8Array[], cancelable: number): Promise<number> {
    return this.wideListMenu(table, cancelable);
  }


  async wideListMenu(table: Uint8Array[], cancelable: number): Promise<number> {
    await this.waitRelease();
    const labels = table.map(bytes => decodeCleanCstr(this.codec, bytes));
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

  async popupMenu(table: Uint8Array[], cancelable: number): Promise<number> {
    return this.wideListMenu(table, cancelable);
  }

  async yesNo(promptText?: string): Promise<0 | 1> {
    return (await this.wideYesNo(promptText)) ? 1 : 0;
  }

  async wideYesNo(promptText?: string): Promise<number> {
    await this.waitRelease();
    const r = this.scr._battleHudActive
      ? await runDomBattleYesNo(promptText ?? toSimp(this.scr._battleMsg?.() || this.scr.wideDialog?.text || ""), "是", "否")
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

export interface ListSelectContext extends ListRowContext {
  codec?: { decode(bytes: Uint8Array): string };
  menu: MenuInput;
  persons: ArrayLike<number>;
  menuItems: (id: number) => Uint8Array[];
}

/** 清单选择（条目是 ctx.persons[0..count)；kind 5 港口、kind 9 人物用专门的选择窗，其余用通用清单窗） */
export class ListSelect implements ListPicker {
  c: ListSelectContext;
  /** 最近一次 select 的清单种类与条目数 */
  k = 0;
  total = 0;
  titles: Uint8Array[] | null = null;
  rowFmt: ListRowFormatter;

  constructor(ctx: ListSelectContext) { this.c = ctx; this.rowFmt = new ListRowFormatter(ctx); }
  get model(): WorldModel { return this.c.state.model; }
  get m(): MenuInput { return this.c.menu; }

  async select(al: number, count: number, promptText?: string): Promise<number> {
    return this.wideSelect(al, count, promptText);
  }

  captureRowText(val: number): string {
    return this.rowFmt.text(this.k, val);
  }

  async wideSelect(al: number, count: number, promptText?: string): Promise<number> {
    const { codec } = this.c;
    const m = this.m;
    this.total = count;
    this.k = al & 0x3f;
    const titleBytes = (this.titles ??= this.c.menuItems(0x2f))[this.k] ?? Uint8Array.of(0);
    const title = UI_STR.listTitles[this.k] ?? toSimp(decodeCleanCstr(codec, titleBytes));
    if (this.k === 5) {
      await m.waitRelease();
      const sel = await runDomDelegatePortPicker(this.c, count, title, promptText || "");
      await m.waitRelease();
      return (al & 0x40) && sel !== -1 ? this.c.persons[sel] : sel;
    }
    if (this.k === 9) {
      await m.waitRelease();
      const sel = await runDomPersonPicker(this.c, count, title, promptText || "");
      await m.waitRelease();
      return (al & 0x40) && sel !== -1 ? this.c.persons[sel] : sel;
    }
    const rows: string[] = [];
    for (let i = 0; i < count; i++) rows.push(this.captureRowText(this.c.persons[i]));
    await m.waitRelease();
    const sel = await runDomList(title, rows, promptText);
    await m.waitRelease();
    return (al & 0x40) && sel !== -1 ? this.c.persons[sel] : sel;
  }
}

/** 数量输入（带当前对话框的文字与头像） */
export class NumPad implements NumberInput {
  constructor(readonly c: { scr?: any }) {}

  async input(min: number, max: number, { cancelReturnsNull = false }: { cancelReturnsNull?: boolean } = {}): Promise<any> {
    return runDomNumPad(min, max, this.c.scr?.wideDialog?.text || "", {
      art: this.c.scr?.wideArt,
      portraitId: this.c.scr?.wideDialog?.portraitId ?? null,
      portraitComposed: this.c.scr?.wideDialog?.portraitComposed ?? null,
      portraitUrl: this.c.scr?.wideDialog?.portraitUrl ?? null,
      portraitKind: this.c.scr?.wideDialog?.portraitKind,
      speaker: this.c.scr?.wideDialog?.speaker ?? null,
    }, { cancelReturnsNull });
  }
}

function clientPosToView(canvas: HTMLCanvasElement | null, scr: any, e: { clientX: number; clientY: number }) {
  if (!canvas) return { vx: -1, vy: -1 };
  const r = canvas.getBoundingClientRect();
  const vw = scr?.viewW || 1280;
  const vh = scr?.viewH || 720;
  return {
    vx: Math.max(0, Math.min(vw - 1, Math.floor(((e.clientX - r.left) * vw) / r.width))),
    vy: Math.max(0, Math.min(vh - 1, Math.floor(((e.clientY - r.top) * vh) / r.height))),
  };
}

function createWidePromptBar(promptText: string, onCancel: () => void): HTMLDivElement | null {
  if (typeof document === "undefined" || !document.body) return null;
  const bar = document.createElement("div");
  bar.className = "uw2-card uw2-cellpick-bar";
  bar.style.cssText =
    "position:fixed;top:calc(var(--uw2-topbar-offset, calc(var(--uw2-topbar-h, 40px) + var(--uw2-safe-top, 0px))) + 6px);left:50%;transform:translateX(-50%);z-index:60;pointer-events:auto;" +
    "zoom:var(--uw2-web-ui-scale, 1);" +
    "display:flex;align-items:center;gap:10px;padding:6px 12px;border-radius:8px;font-size:14px;" +
    "font-weight:700;color:var(--uw2-ink);box-shadow:0 6px 20px rgba(0,0,0,0.35);white-space:nowrap;" +
    "max-width:calc((100vw - 16px - var(--uw2-safe-left, 0px) - var(--uw2-safe-right, 0px)) / var(--uw2-web-ui-scale, 1));";
  const txt = document.createElement("span");
  txt.textContent = promptText || "点选目标";
  const cancelBtn = document.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.className = "uw2-btn uw2-btn-sm";
  cancelBtn.textContent = "取消";
  const stop = (e: Event) => e.stopPropagation();
  bar.addEventListener("touchstart", stop, { passive: true });
  bar.addEventListener("pointerdown", stop);
  bar.addEventListener("mousedown", stop);
  cancelBtn.addEventListener("click", e => {
    e.stopPropagation();
    onCancel();
  });
  bar.append(txt, cancelBtn);
  document.body.appendChild(bar);
  return bar;
}

function attachWideCanvasPicker(
  canvas: HTMLCanvasElement | null,
  scr: any,
  sys: any,
  applyViewPos: (vx: number, vy: number) => void,
  setResult: (s: "ok" | "cancel") => void,
) {
  let touchId: number | null = null;
  let startX = 0;
  let startY = 0;
  let moved = false;
  let touchCancelled = false;
  let lpTimer: ReturnType<typeof setTimeout> | 0 = 0;
  const clearLp = () => {
    if (lpTimer) { clearTimeout(lpTimer); lpTimer = 0; }
  };

  const onMove = (e: MouseEvent) => {
    const { vx, vy } = clientPosToView(canvas, scr, e);
    applyViewPos(vx, vy);
  };
  const onDown = (e: MouseEvent) => {
    if (e.button === 2) { setResult("cancel"); e.preventDefault(); return; }
    if (e.button === 0) {
      const { vx, vy } = clientPosToView(canvas, scr, e);
      applyViewPos(vx, vy);
      setResult("ok");
      e.preventDefault();
    }
  };
  const onTouchStart = (e: TouchEvent) => {
    if (e.touches.length >= 2) {
      clearLp();
      touchCancelled = true;
      touchId = null;
      setResult("cancel");
      e.preventDefault();
      return;
    }
    const t = e.changedTouches[0];
    if (!t) return;
    touchId = t.identifier;
    startX = t.clientX;
    startY = t.clientY;
    moved = false;
    touchCancelled = false;
    const { vx, vy } = clientPosToView(canvas, scr, t);
    applyViewPos(vx, vy);
    clearLp();
    lpTimer = setTimeout(() => {
      lpTimer = 0;
      if (touchId !== null && !moved) {
        touchCancelled = true;
        setResult("cancel");
      }
    }, 460);
    e.preventDefault();
  };
  const onTouchMove = (e: TouchEvent) => {
    const t = Array.from(e.touches).find(it => it.identifier === touchId) || e.touches[0];
    if (!t) return;
    if (!moved && Math.hypot(t.clientX - startX, t.clientY - startY) > 12) {
      moved = true;
      clearLp();
    }
    const { vx, vy } = clientPosToView(canvas, scr, t);
    applyViewPos(vx, vy);
    e.preventDefault();
  };
  const onTouchEnd = (e: TouchEvent) => {
    clearLp();
    const t = Array.from(e.changedTouches).find(it => it.identifier === touchId);
    if (!t) return;
    touchId = null;
    if (!touchCancelled) {
      const { vx, vy } = clientPosToView(canvas, scr, t);
      applyViewPos(vx, vy);
      setResult("ok");
    }
    if (sys?.mouse) {
      sys.mouse.lastClick = null;
      sys.mouse.buttons &= ~1;
    }
    e.preventDefault();
  };
  const onTouchCancel = () => {
    clearLp();
    touchId = null;
    touchCancelled = true;
  };

  sys._touchSelectMode = true;
  canvas?.addEventListener("mousemove", onMove);
  canvas?.addEventListener("mousedown", onDown);
  canvas?.addEventListener("touchstart", onTouchStart, { passive: false });
  canvas?.addEventListener("touchmove", onTouchMove, { passive: false });
  canvas?.addEventListener("touchend", onTouchEnd, { passive: false });
  canvas?.addEventListener("touchcancel", onTouchCancel);

  return () => {
    clearLp();
    sys._touchSelectMode = false;
    canvas?.removeEventListener("mousemove", onMove);
    canvas?.removeEventListener("mousedown", onDown);
    canvas?.removeEventListener("touchstart", onTouchStart);
    canvas?.removeEventListener("touchmove", onTouchMove);
    canvas?.removeEventListener("touchend", onTouchEnd);
    canvas?.removeEventListener("touchcancel", onTouchCancel);
  };
}

function drawWideTargetBox(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  const pulse = 0.72 + 0.28 * Math.sin(performance.now() * 0.008);
  ctx.fillStyle = `rgba(245, 200, 92, ${(0.18 * pulse).toFixed(3)})`;
  ctx.fillRect(x, y, size, size);
  ctx.strokeStyle = `rgba(255, 224, 130, ${(0.95 * pulse).toFixed(3)})`;
  ctx.lineWidth = 3;
  ctx.strokeRect(x + 1.5, y + 1.5, size - 3, size - 3);
  const cl = 14;
  ctx.strokeStyle = "#fff4cc";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(x - 2, y + cl); ctx.lineTo(x - 2, y - 2); ctx.lineTo(x + cl, y - 2);
  ctx.moveTo(x + size - cl, y - 2); ctx.lineTo(x + size + 2, y - 2); ctx.lineTo(x + size + 2, y + cl);
  ctx.moveTo(x - 2, y + size - cl); ctx.lineTo(x - 2, y + size + 2); ctx.lineTo(x + cl, y + size + 2);
  ctx.moveTo(x + size - cl, y + size + 2); ctx.lineTo(x + size + 2, y + size + 2); ctx.lineTo(x + size + 2, y + size - cl);
  ctx.stroke();
}

export interface CellSelectContext {
  sys: any;
  scr: any;
  menu: MenuInput;
}

/** 海面选格：只支持 24×24 海面窗口（侦察 / 指定目的地），在海面镜头上点选 */
export class CellSelect implements CellPicker {
  widePrompt = "";

  constructor(readonly c: CellSelectContext) {}
  get m(): MenuInput { return this.c.menu; }

  async select(_x0: number, _y0: number, cols: number, _w: number, _h: number, rows: number, init: number): Promise<number> {
    const { scr } = this.c;
    if (cols === 0x18 && rows === 0x18 && scr._wideSeaCam) {
      return this.selectWideSea(init);
    }
    // 原版其余的选格窗口（航海图等原版画面）没有现代界面，按取消处理
    console.warn(`选格: 不支持的窗口 ${cols}×${rows}${scr._wideSeaCam ? "" : "（海面镜头未就绪）"}`);
    this.widePrompt = "";
    return -1;
  }

  // 16:9 宽屏幕海面目标格选择 (侦察 / 指定目的地等 24×24 窗口)
  async selectWideSea(init: number): Promise<number> {
    const { sys, scr } = this.c;
    const m = this.m;
    const cols = 0x18, rows = 0x18, span = 2;
    await m.waitRelease();
    let cur = Math.max(0, Math.min((rows - 2) * cols + (cols - span), init | 0));
    const promptText = this.widePrompt || "";
    this.widePrompt = "";

    const cellToScreen = (idx: number) => {
      const cam = scr._wideSeaCam;
      if (!cam) return null;
      const col = idx % cols, row = Math.trunc(idx / cols);
      let dx = (cam.vx1006 + col) - cam.baseWX;
      if (dx < -cam.worldW / 2) dx += cam.worldW;
      else if (dx > cam.worldW / 2) dx -= cam.worldW;
      const dy = (cam.vy1008 + row) - cam.baseWY;
      return {
        x: (dx - cam.camX) * cam.tile,
        y: (dy - cam.camY) * cam.tile,
        size: cam.tile * 2,
      };
    };

    const screenToCell = (vx: number, vy: number, clampToRange = false) => {
      const cam = scr._wideSeaCam;
      if (!cam || vx < 0 || vy < 0 || vx >= (cam.viewW || 1280) || vy >= (cam.viewH || 720)) return -1;
      const mx = Math.floor(cam.camX + (vx - cam.tile * 0.5) / cam.tile);
      const my = Math.floor(cam.camY + (vy - cam.tile * 0.5) / cam.tile);
      const wx = cam.baseWX + mx;
      const wy = cam.baseWY + my;
      let col = wx - cam.vx1006;
      if (col < -cam.worldW / 2) col += cam.worldW;
      else if (col > cam.worldW / 2) col -= cam.worldW;
      let row = wy - cam.vy1008;
      if (clampToRange) {
        col = Math.max(0, Math.min(cols - span, col));
        row = Math.max(0, Math.min(rows - span, row));
        return row * cols + col;
      }
      if (col < 0 || col > cols - span || row < 0 || row > rows - span) return -1;
      return row * cols + col;
    };

    const drawFn = (ctx: CanvasRenderingContext2D) => {
      const box = cellToScreen(cur);
      ctx.save();
      const tl = cellToScreen(0);
      if (tl && scr._wideSeaCam) {
        const rangePx = cols * scr._wideSeaCam.tile;
        ctx.strokeStyle = "rgba(230, 198, 124, 0.35)";
        ctx.lineWidth = 1.5;
        ctx.setLineDash([8, 6]);
        ctx.strokeRect(tl.x, tl.y, rangePx, rangePx);
        ctx.setLineDash([]);
      }
      if (box) drawWideTargetBox(ctx, box.x, box.y, box.size);
      ctx.restore();
    };

    let clickStatus: "ok" | "cancel" | null = null;
    const setStatus = (s: "ok" | "cancel") => {
      if (clickStatus === null) clickStatus = s;
    };
    const promptEl = createWidePromptBar(promptText, () => setStatus("cancel"));
    const applyPos = (vx: number, vy: number) => {
      const hov = screenToCell(vx, vy, true);
      if (hov >= 0 && hov !== cur) {
        cur = hov;
        scr.dirty = true;
      }
    };
    const detachPicker = attachWideCanvasPicker(scr.canvas, scr, sys, applyPos, setStatus);

    scr.wideOverlays.push(drawFn);
    scr.dirty = true;
    sys.mouseShow();
    let result = -1;
    let lastVx = -1, lastVy = -1;
    try {
      for (;;) {
        if (clickStatus === "cancel") { result = -1; break; }
        if (clickStatus === "ok") { result = cur; break; }
        const vx = sys.mouse?.vx ?? -1;
        const vy = sys.mouse?.vy ?? -1;
        if (vx !== lastVx || vy !== lastVy) {
          lastVx = vx; lastVy = vy;
          applyPos(vx, vy);
        }
        const k = m.readEvent();
        if (k === 0x1b || k === 0x30) { result = -1; break; }
        if (k === 0x0d) {
          if (m.mouseFlag) applyPos(vx, vy);
          result = cur; break;
        }
        const c = cur % cols;
        if (k === 0x1c || k === 0x36) cur += cols - span > c ? 1 : span - cols;
        else if (k === 0x1d || k === 0x34) cur += c > 0 ? -1 : cols - span;
        else if (k === 0x1e || k === 0x38) cur += cur >= cols ? -cols : (rows - 2) * cols;
        else if (k === 0x1f || k === 0x32) cur += (rows - 2) * cols > cur ? cols : (2 - rows) * cols;
        scr.dirty = true;
        await sys.poll();
      }
    } finally {
      promptEl?.remove();
      detachPicker();
      const idx = scr.wideOverlays.indexOf(drawFn);
      if (idx >= 0) scr.wideOverlays.splice(idx, 1);
      scr.dirty = true;
      await m.waitRelease();
      if (sys.mouse) sys.mouse.lastClick = null;
      sys.flush();
      sys.mouseHide();
    }
    return result;
  }

  // 16:9 全视口海面目标格选择（无 24×24 正方形框限制，全屏幕任意可见海面/港口/舰队皆可点击）
  async selectWideSeaWorld(initWX: number, initWY: number): Promise<{ wx: number; wy: number } | null> {
    const { sys, scr } = this.c;
    const m = this.m;
    const cam = scr._wideSeaCam;
    if (!cam) return null;
    await m.waitRelease();
    const viewCols = cam.viewCols ?? 40;
    const viewRows = cam.viewRows ?? 23;
    const worldW = cam.worldW ?? 0x870;
    const worldH = cam.worldH ?? 0x438;
    const maxCol = viewCols - 2;
    const maxRow = viewRows - 2;

    let initCol = initWX - cam.baseWX;
    if (initCol < -worldW / 2) initCol += worldW;
    else if (initCol > worldW / 2) initCol -= worldW;
    let curCol = Math.max(0, Math.min(maxCol, initCol | 0));
    let curRow = Math.max(0, Math.min(maxRow, (initWY - cam.baseWY) | 0));

    const promptText = this.widePrompt || "";
    this.widePrompt = "";

    const drawFn = (ctx: CanvasRenderingContext2D) => {
      const x = (curCol - (cam.camX ?? 0)) * cam.tile;
      const y = (curRow - (cam.camY ?? 0)) * cam.tile;
      const size = cam.tile * 2;
      ctx.save();
      drawWideTargetBox(ctx, x, y, size);
      ctx.restore();
    };

    let clickResult: "ok" | "cancel" | null = null;
    const setStatus = (s: "ok" | "cancel") => {
      if (clickResult === null) clickResult = s;
    };
    const promptEl = createWidePromptBar(promptText, () => setStatus("cancel"));
    const updateFromView = (vx: number, vy: number) => {
      if (vx < 0 || vy < 0) return;
      const nc = Math.max(0, Math.min(maxCol, Math.round((cam.camX ?? 0) + vx / cam.tile - 1)));
      const nr = Math.max(0, Math.min(maxRow, Math.round((cam.camY ?? 0) + vy / cam.tile - 1)));
      if (nc !== curCol || nr !== curRow) { curCol = nc; curRow = nr; scr.dirty = true; }
    };
    const detachPicker = attachWideCanvasPicker(scr.canvas, scr, sys, updateFromView, setStatus);

    scr.wideOverlays.push(drawFn);
    scr.dirty = true;
    sys.mouseShow();
    let ok = false;
    let lastVx = -1, lastVy = -1;
    try {
      for (;;) {
        if (clickResult === "cancel") { ok = false; break; }
        if (clickResult === "ok") { ok = true; break; }
        const vx = sys.mouse?.vx ?? -1;
        const vy = sys.mouse?.vy ?? -1;
        if (vx !== lastVx || vy !== lastVy) {
          lastVx = vx; lastVy = vy;
          updateFromView(vx, vy);
        }
        const k = m.readEvent();
        if (k === 0x1b || k === 0x30) { ok = false; break; }
        if (k === 0x0d) {
          if (m.mouseFlag) updateFromView(vx, vy);
          ok = true; break;
        }
        if (k === 0x1c || k === 0x36) curCol = curCol < maxCol ? curCol + 1 : 0;
        else if (k === 0x1d || k === 0x34) curCol = curCol > 0 ? curCol - 1 : maxCol;
        else if (k === 0x1e || k === 0x38) curRow = curRow > 0 ? curRow - 1 : maxRow;
        else if (k === 0x1f || k === 0x32) curRow = curRow < maxRow ? curRow + 1 : 0;
        scr.dirty = true;
        await sys.poll();
      }
    } finally {
      promptEl?.remove();
      detachPicker();
      const idx = scr.wideOverlays.indexOf(drawFn);
      if (idx >= 0) scr.wideOverlays.splice(idx, 1);
      scr.dirty = true;
      await m.waitRelease();
      if (sys.mouse) sys.mouse.lastClick = null;
      sys.flush();
      sys.mouseHide();
    }
    if (!ok) return null;
    const wx = (((cam.baseWX + curCol) % worldW) + worldW) % worldW;
    const wy = Math.max(0, Math.min(worldH - 1, cam.baseWY + curRow));
    return { wx, wy };
  }
}

type NameInputContext = {
  state: { model: WorldModel };
  codec?: { decode(bytes: Uint8Array): string };
};

type OpenNameDialog = (opts: {
  title: string;
  defaultValue: string;
  maxBytes: number;
  encode: (s: string) => Uint8Array;
}) => Promise<{ status: 1 | 2 | 3; bytes?: Uint8Array }>;

export class NameInput implements NameEditor {
  private kind = 3;

  constructor(private readonly ctx: NameInputContext, private readonly open: OpenNameDialog) {}

  prompt(kind: number): void {
    this.kind = kind;
  }

  async run(dest: number, max: number): Promise<1 | 2 | 3> {
    const { state, codec } = this.ctx;
    const titles = ["请输入名字", "请输入姓氏", "请输入船名", "请输入名称"];
    const existing = codec ? decodeCleanCstr(codec, readCstrAtAddr(state.model, dest)) : "";
    const maxPayload = Math.max(4, max * 2);
    const res = await this.open({
      title: titles[this.kind] ?? "请输入名称",
      defaultValue: existing,
      maxBytes: maxPayload,
      encode: s => encodeUtf8FieldBytes(s, maxPayload),
    });
    if (res.status === 1 && res.bytes) writeCstrAtAddr(state.model, dest, res.bytes);
    return res.status;
  }
}
