// ui/modal_base/cards.ts — 故事卡、信息行与领主表头
import { type DomDialogPortrait, type DomNumPadOptions, createDomModal, appendModalPrompt, createSegGroup } from "./modal.ts";
import { bindNumericDraftPair } from "./navigation.ts";
import { modalStack } from "./stack.ts";

export function runDomNumPad(min: number, max: number, promptText?: string, portrait?: DomDialogPortrait): Promise<number>;
export function runDomNumPad(min: number, max: number, promptText?: string, portrait?: DomDialogPortrait, options?: DomNumPadOptions): Promise<number | null>;
export function runDomNumPad(min: number, max: number, promptText = "", portrait?: DomDialogPortrait, { cancelReturnsNull = false }: DomNumPadOptions = {}): Promise<number | null> {
  return new Promise(resolve => {
    let settled = false;
    const clamp = (v: number) => Math.max(min, Math.min(max, Math.trunc(v || 0)));
    let value = clamp(min);
    const done = (v: number | null) => { if (settled) return; settled = true; h.close(); resolve(v); };

    const h = createDomModal({
      title: "请输入数量",
      size: "sm",
      cancelable: true,
      onCancel: () => done(cancelReturnsNull ? null : min),
    });

    appendModalPrompt(h.body, promptText, portrait, "uw2-dialog-text");

    const input = document.createElement("input");
    input.type = "number";
    input.className = "uw2-amount-input";
    input.min = String(min);
    input.max = String(max);
    input.value = String(value);

    const slider = document.createElement("input");
    slider.type = "range";
    slider.className = "uw2-slider";
    slider.min = String(min);
    slider.max = String(max);
    slider.value = String(value);
    slider.style.width = "100%";

    const sync = bindNumericDraftPair({
      input,
      slider,
      min,
      max,
      fallback: min,
      onChange: clamped => {
        value = clamped;
      },
    });

    const span = max - min;
    const stepDefs: [string, () => void][] = [];
    if (span >= 200) stepDefs.push(["-100", () => sync(value - 100)]);
    if (span >= 20) stepDefs.push(["-10", () => sync(value - 10)]);
    stepDefs.push(["-1", () => sync(value - 1)]);
    stepDefs.push(["+1", () => sync(value + 1)]);
    if (span >= 20) stepDefs.push(["+10", () => sync(value + 10)]);
    if (span >= 200) stepDefs.push(["+100", () => sync(value + 100)]);
    stepDefs.push(["最大", () => sync(max)]);

    const steps = document.createElement("div");
    steps.className = "uw2-step-row";
    const { root: stepCapsule } = createSegGroup(stepDefs.map(([label, onClick]) => ({ label, onClick })));
    steps.appendChild(stepCapsule);

    const actions = document.createElement("div");
    actions.className = "uw2-dialog-actions";
    const okBtn = document.createElement("button");
    okBtn.className = "uw2-btn uw2-btn-primary";
    okBtn.textContent = "确定";
    okBtn.addEventListener("click", () => done(value));
    actions.appendChild(okBtn);

    h.body.append(input, slider, steps, actions);
    input.focus();
    input.select();
  });
}

export function runDomStoryCard(
  art: any,
  graphId: number | null,
  text: string,
  title = "",
  buttonLabel = "继续",
): Promise<void> {
  return new Promise(resolve => {
    let settled = false;
    const onKey = (e: KeyboardEvent) => {
      if (modalStack[modalStack.length - 1] !== h.backdrop) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        e.stopImmediatePropagation();
        done();
      }
    };
    const done = () => {
      if (settled) return;
      settled = true;
      window.removeEventListener("keydown", onKey, true);
      h.close();
      resolve();
    };
    const h = createDomModal({
      title: title || "航海日志",
      size: "md",
      cancelable: true,
      closeLabel: "关闭",
      onCancel: () => done(),
    });
    window.addEventListener("keydown", onKey, true);
    h.modal.addEventListener("click", () => done());
    if (graphId !== null && art) {
      const entry = art.graphEntry?.("GRAPH.DAT", graphId);
      if (entry) {
        const img = document.createElement("img");
        img.src = `${art.baseUrl}/${entry.path}`;
        img.style.cssText = "display:block;width:auto;max-width:100%;height:auto;max-height:min(340px,48vh);margin:0 auto;border-radius:8px;border:1px solid var(--uw2-gold);box-shadow:0 4px 16px rgba(10,18,32,0.22);";
        h.body.appendChild(img);
      }
    }
    const body = document.createElement("div");
    body.style.cssText = "font-size:clamp(15.5px,1vw,20px);line-height:1.75;color:var(--uw2-ink);white-space:pre-wrap;padding:6px 4px;";
    body.textContent = text;
    h.body.appendChild(body);

    const actions = document.createElement("div");
    actions.className = "uw2-dialog-actions";
    const btn = document.createElement("button");
    btn.className = "uw2-btn uw2-btn-primary";
    btn.textContent = buttonLabel;
    btn.addEventListener("click", () => done());
    actions.appendChild(btn);
    h.body.appendChild(actions);
    btn.focus();
  });
}

// ---------------- 5. 现代信息卡片弹窗 (积载/发现物/随身物/皇宫港口表，支持可选插图) ----------------
export function runDomInfoLines(
  title: string,
  lines: string[],
  actionLabels?: string[],
  imageUrl?: string | null,
): Promise<number> {
  return new Promise(resolve => {
    let settled = false;
    const done = (v: number) => { if (settled) return; settled = true; h.close(); resolve(v); };

    const h = createDomModal({
      title,
      size: "md",
      cancelable: true,
      onCancel: () => done(-1),
    });

    const box = document.createElement("div");
    box.className = "uw2-action-box";
    if (imageUrl) {
      const wrap = document.createElement("div");
      wrap.style.cssText = "display:flex;gap:14px;align-items:flex-start;";
      const img = document.createElement("img");
      img.src = imageUrl;
      img.style.cssText = "width:clamp(96px,6.5vw,132px);height:clamp(96px,6.5vw,132px);object-fit:contain;border-radius:8px;border:1px solid var(--uw2-gold);background:#141c2b;flex-shrink:0;";
      const col = document.createElement("div");
      col.style.cssText = "flex:1;min-width:0;display:flex;flex-direction:column;gap:4px;";
      for (const line of lines) {
        const div = document.createElement("div");
        div.style.cssText = "font-size:clamp(15px,0.95vw,18px);line-height:1.6;color:var(--uw2-ink);";
        div.textContent = line || "\u00a0";
        col.appendChild(div);
      }
      wrap.append(img, col);
      box.appendChild(wrap);
    } else {
      for (const line of lines) {
        const div = document.createElement("div");
        div.style.cssText = "font-size:clamp(15px,0.95vw,18px);line-height:1.6;color:var(--uw2-ink);";
        div.textContent = line || "\u00a0";
        box.appendChild(div);
      }
    }
    h.body.appendChild(box);

    if (actionLabels?.length) {
      const row = document.createElement("div");
      row.className = "uw2-dialog-actions";
      actionLabels.forEach((lb, i) => {
        const btn = document.createElement("button");
        btn.className = i === 0 ? "uw2-btn uw2-btn-primary" : "uw2-btn";
        btn.textContent = lb;
        btn.addEventListener("click", () => done(i));
        row.appendChild(btn);
      });
      h.body.appendChild(row);
    }
  });
}

/** 原版消息 #0x38e 把「所持金」与「贡献度」放在同一行，拆成左右栏独立标题 */
export function splitLordHeader(raw: string): [string, string] {
  const parts = raw.trim().split(/\s+/).filter(Boolean);
  return [parts[0] || "所持金", parts[1] || "贡献度"];
}
