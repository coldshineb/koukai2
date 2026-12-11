// ui/controls/list_num.ts — 清单选择、数量输入与宽屏提示条
import { MenuId } from "../../model/flags.ts";
import type { ListPicker, NumberInput } from "../../ports/controls_api.ts";
import { ListRowFormatter, type ListRowContext } from "../../game/list_rows.ts";
import type { WorldModel } from "../../model/schema_views.ts";
import { cleanText } from "../../text/text_util.ts";
import { UI_STR } from "../strings.ts";
import { runDomDelegatePortPicker } from "../delegate_port_modal.ts";
import { runDomPersonPicker } from "../person_picker_modal.ts";
import { runDomList } from "../modal_base/modal.ts";
import { runDomNumPad } from "../modal_base/cards.ts";
import type { MenuInput } from "./menu.ts";

export interface ListSelectContext extends ListRowContext {
  menu: MenuInput;
  menuItems: (id: number) => string[];
}

/** 清单选择（kind 5 港口、kind 9 人物用专门的选择窗，其余用通用清单窗） */
export class ListSelect implements ListPicker {
  c: ListSelectContext;
  /** 最近一次 select 的清单种类与条目数 */
  k = 0;
  total = 0;
  titles: string[] | null = null;
  rowFmt: ListRowFormatter;

  constructor(ctx: ListSelectContext) { this.c = ctx; this.rowFmt = new ListRowFormatter(ctx); }
  get model(): WorldModel { return this.c.state.model; }
  get m(): MenuInput { return this.c.menu; }

  async select(kind: number, items: readonly number[], promptText?: string): Promise<number> {
    const m = this.m;
    this.total = items.length;
    this.k = kind & 0x3f;
    const title = UI_STR.listTitles[this.k] ?? cleanText((this.titles ??= this.c.menuItems(MenuId.LIST_TITLES))[this.k]);
    await m.waitRelease();
    let sel: number;
    if (this.k === 5) sel = await runDomDelegatePortPicker(this.c, items, title, promptText || "");
    else if (this.k === 9) sel = await runDomPersonPicker(this.c, items, title, promptText || "");
    else sel = await runDomList(title, items.map(v => this.rowFmt.text(this.k, v)), promptText);
    await m.waitRelease();
    return sel;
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

export function clientPosToView(canvas: HTMLCanvasElement | null, scr: any, e: { clientX: number; clientY: number }) {
  if (!canvas) return { vx: -1, vy: -1 };
  const r = canvas.getBoundingClientRect();
  const vw = scr?.viewW || 1280;
  const vh = scr?.viewH || 720;
  return {
    vx: Math.max(0, Math.min(vw - 1, Math.floor(((e.clientX - r.left) * vw) / r.width))),
    vy: Math.max(0, Math.min(vh - 1, Math.floor(((e.clientY - r.top) * vh) / r.height))),
  };
}

export function createWidePromptBar(promptText: string, onCancel: () => void): HTMLDivElement | null {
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
