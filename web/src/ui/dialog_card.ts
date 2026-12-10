// ui/dialog_card.ts — 独立全屏覆盖层（结局、外传序章）使用的对话卡。
// 结构与类名和普通对话框 (modal_base.syncDomDialog) 完全一致：头像 / 正文区（说话人 + 文字）/ ▼，
// 所以头像边框、字号、内边距、网页缩放与窄屏规则都只有 theme.css 里 .uw2-dialog-floating 这一处。

export interface DialogCardContent {
  portraitUrl?: string | null;
  speaker?: string | null;
  text: string;
}

/**
 * extraClass：调用方自己的摆放类（如结局的 uw2-ending-talk top）。尺寸、边框、字体都不要在那里再写。
 * withNext：是否一开始就带 ▼（剧本宿主只在等待按键时才临时挂 ▼，传 false）。
 */
export function createDialogCard(extraClass = "", opts: { withNext?: boolean } = {}): HTMLDivElement {
  const card = document.createElement("div");
  card.className = `uw2-card uw2-dialog-floating uw2-dialog-standalone ${extraClass}`.trim();

  const body = document.createElement("div");
  body.className = "uw2-dialog-floating-body";
  const msg = document.createElement("div");
  msg.className = "uw2-dialog-floating-text";
  body.appendChild(msg);
  card.appendChild(body);

  if (opts.withNext !== false) {
    const next = document.createElement("div");
    next.className = "uw2-dialog-next";
    next.textContent = "▼";
    card.appendChild(next);
  }
  return card;
}

export function updateDialogCard(card: HTMLElement, content: DialogCardContent): void {
  const speaker = (content.speaker ?? "").trim();

  let img = card.querySelector<HTMLImageElement>(":scope > .uw2-portrait-img");
  if (content.portraitUrl) {
    if (!img) {
      img = document.createElement("img");
      img.className = "uw2-portrait-img";
      card.insertBefore(img, card.firstChild);
    }
    img.src = content.portraitUrl;
    img.alt = speaker;
  } else if (img) {
    img.remove();
  }

  const body = card.querySelector(".uw2-dialog-floating-body");
  let head = card.querySelector(".uw2-dialog-speaker");
  if (speaker) {
    if (!head && body) {
      head = document.createElement("div");
      head.className = "uw2-dialog-speaker";
      body.insertBefore(head, body.firstChild);
    }
    if (head) head.textContent = speaker;
  } else if (head) {
    head.remove();
  }

  const msg = card.querySelector(".uw2-dialog-floating-text");
  if (msg) msg.textContent = content.text;
}

export function setDialogCardVisible(card: HTMLElement, visible: boolean): void {
  card.classList.toggle("is-hidden", !visible);
}
