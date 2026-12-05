// ui/buildings/shared.ts — 12 建筑一体化工作台共用壳体、数字/消息工具与统一双栏投资面板
import { GameConst } from "../../model/flags.ts";
import { personRawBytes } from "../../model/world_helpers.ts";
import { captureConsoleText, decodeCleanCstr, toSimp } from "../text_util.ts";
import { createDomModal, getPersonPortraitSrc, mountBuildingBanner } from "../modals.ts";

export const capMsg = (c: any, id: number, ...args: any[]) =>
  toSimp(captureConsoleText(c, () => c.message(id, ...args)).trim());

export const fmtMoneyPill = (money: number) => `金块 ${Math.trunc(money / 10000)}  ·  金币 ${money % 10000}`;

export const plS16 = (v: number) => (v << 16) >> 16;
export const plUmin = (a: number, b: number) => ((a & 0xffff) > (b & 0xffff) ? b & 0xffff : a & 0xffff);
export const plUmax = (a: number, b: number) => ((b & 0xffff) >= (a & 0xffff) ? b & 0xffff : a & 0xffff);

export function createWorkbenchShell(
  title: string, money: number, onClose: () => void, artUrl: string | null = null, onBack?: () => boolean,
) {
  const h = createDomModal({
    title,
    size: "wide",
    cancelable: true,
    closeLabel: "关闭",
    onCancel: onClose,
    onBack,
  });
  const moneyPill = document.createElement("span");
  moneyPill.className = "uw2-pill";
  moneyPill.textContent = fmtMoneyPill(money);
  h.headerRight.prepend(moneyPill);

  const toolbar = mountBuildingBanner(h.modal, h.body, artUrl);

  const footer = document.createElement("div");
  footer.className = "uw2-modal-footer";
  const toastEl = document.createElement("span");
  toastEl.style.cssText = "font-size:13px;font-weight:600;color:#247544;";
  footer.appendChild(toastEl);
  h.modal.appendChild(footer);

  return { h, moneyPill, toolbar, footer, toastEl };
}

/** 交易所「商业投资」与造船厂「工业投资」共用 1:1 统一双栏投资面板 */
export function renderUnifiedInvestPane(opts: {
  container: HTMLElement;
  leftTitle: string;
  rightTitle: string;
  statLabel: string;
  statValue: number;
  investLabel: string;
  curInvest: number;
  maxInvest: number;
  amount: number;
  blockMsg: string;
  promptMsg: string;
  confirmLabel: string;
  onAmountChange: (v: number) => void;
  onConfirm: (v: number) => void;
}) {
  const split = document.createElement("div");
  split.className = "uw2-split";

  const left = document.createElement("div");
  left.className = "uw2-pane";
  const lt = document.createElement("div");
  lt.className = "uw2-pane-title";
  lt.textContent = opts.leftTitle;
  left.appendChild(lt);

  const info = document.createElement("div");
  info.className = "uw2-action-box";
  info.innerHTML =
    `<div class="uw2-kv-row"><span class="uw2-kv-label">${opts.statLabel}</span><span class="uw2-kv-val">${opts.statValue}</span></div>` +
    `<div class="uw2-kv-row"><span class="uw2-kv-label">${opts.investLabel}</span><span class="uw2-kv-val">${opts.curInvest.toLocaleString()} / ${GameConst.MAX_INVEST.toLocaleString()}</span></div>`;
  left.appendChild(info);

  const right = document.createElement("div");
  right.className = "uw2-pane";
  const rt = document.createElement("div");
  rt.className = "uw2-pane-title";
  rt.textContent = opts.rightTitle;
  right.appendChild(rt);

  const box = document.createElement("div");
  box.className = "uw2-action-box";
  if (opts.blockMsg) {
    const p = document.createElement("div");
    p.className = "uw2-speech-box";
    p.textContent = opts.blockMsg;
    box.appendChild(p);
  } else {
    let cur = Math.max(0, Math.min(opts.maxInvest, Math.trunc(opts.amount || 0)));
    if (opts.promptMsg) {
      const p = document.createElement("div");
      p.className = "uw2-speech-box";
      p.textContent = opts.promptMsg;
      box.appendChild(p);
    }

    const numInp = document.createElement("input");
    numInp.type = "number";
    numInp.className = "uw2-amount-input";
    numInp.min = "0";
    numInp.max = String(opts.maxInvest);
    numInp.value = String(cur);

    const sl = document.createElement("input");
    sl.type = "range";
    sl.className = "uw2-slider";
    sl.style.width = "100%";
    sl.min = "0";
    sl.max = String(opts.maxInvest);
    sl.value = String(cur);

    const invBtn = document.createElement("button");
    invBtn.className = "uw2-btn uw2-btn-primary";
    invBtn.style.cssText = "padding:8px 28px;align-self:flex-start;";
    invBtn.textContent = opts.confirmLabel;

    const sync = (v: number) => {
      cur = Math.max(0, Math.min(opts.maxInvest, Math.trunc(v || 0)));
      numInp.value = String(cur);
      sl.value = String(cur);
      invBtn.disabled = cur <= 0 || opts.maxInvest <= 0;
      opts.onAmountChange(cur);
    };
    numInp.addEventListener("input", () => sync(Number(numInp.value)));
    sl.addEventListener("input", () => sync(Number(sl.value)));

    const stepRow = document.createElement("div");
    stepRow.className = "uw2-step-row";
    for (const [lb, fn] of [
      ["-5000", () => sync(cur - 5000)],
      ["-1000", () => sync(cur - 1000)],
      ["+1000", () => sync(cur + 1000)],
      ["+5000", () => sync(cur + 5000)],
      ["MAX", () => sync(opts.maxInvest)],
    ] as const) {
      const qb = document.createElement("button");
      qb.className = "uw2-step-btn";
      qb.disabled = opts.maxInvest <= 0;
      qb.textContent = lb;
      qb.addEventListener("click", fn);
      stepRow.appendChild(qb);
    }

    invBtn.disabled = cur <= 0 || opts.maxInvest <= 0;
    invBtn.addEventListener("click", () => opts.onConfirm(cur));
    box.append(numInp, sl, stepRow, invBtn);
  }
  right.appendChild(box);
  split.append(left, right);
  opts.container.appendChild(split);
}

// ============================================================================
// 酒馆 / 旅馆「与航海者闲聊」现代人物卡
// ============================================================================
export interface TalkCardData {
  pid: number;
  name: string;
  age: string;
  role: string;
  stats: { label: string; val: number }[];
  levels: string[];
  skills: string;
  portraitBytes: Uint8Array;
  sameFleet: boolean;
}

export interface TalkCardAction {
  label: string;
  primary?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

export function renderTalkCardHead(name: string, subtitle: string, portrait: string | Promise<string | null> | null) {
  const head = document.createElement("div");
  head.style.cssText = "display:flex;gap:14px;align-items:flex-start;";
  if (portrait) {
    const img = document.createElement("img");
    img.className = "uw2-portrait-img";
    img.style.cssText = "width:96px;height:120px;flex-shrink:0;";
    img.alt = "";
    if (typeof portrait === "string") img.src = portrait;
    else void portrait.then(src => { if (src) img.src = src; });
    head.appendChild(img);
  }
  const ident = document.createElement("div");
  ident.style.cssText = "display:flex;flex-direction:column;gap:4px;min-width:0;";
  const nm = document.createElement("div");
  nm.className = "uw2-detail-title";
  nm.textContent = name;
  const meta = document.createElement("div");
  meta.className = "uw2-detail-sub";
  meta.textContent = subtitle;
  ident.append(nm, meta);
  head.appendChild(ident);
  return { head, ident };
}

/** 直接从人物记录读取人物情报所需字段，避免工作台内再走一次 DOS 人物情报窗口 */
export function talkCardData(b: any, pid: number): TalkCardData {
  const m = b.m, c = b.c, P = m.person(pid);
  const cap = (n: number, ...args: any[]) =>
    b.captureMessage(n, ...args).replace(/\s*\n\s*/g, " ").trim();
  const role = decodeCleanCstr(c.codec, b.T.crewRoles[P.role] ?? b.T.crewRoles[0]);
  const skillLabels = (b.p.commandsObj?.()?.T.skills ?? []) as Uint8Array[];
  return {
    pid,
    name: cap(0x381, P.givenNameBytes, P.familyNameBytes),
    age: cap(0x382, P.age),
    role,
    stats: b.T.stats.slice(0, 7).map((lb: Uint8Array, i: number) => ({
      label: decodeCleanCstr(c.codec, lb),
      val: P.getStats(i),
    })),
    levels: [
      `${cap(0x386, P.navLevel)}  ${cap(0x387, P.navExp)}`,
      `${cap(0x388, P.battleLevel)}  ${cap(0x389, P.battleExp)}`,
      cap(0x38a, b.p.nations[P.face & 0x0f]),
    ],
    skills: [
      cap(0x38b),
      ...skillLabels.map((sk, i) => ((P.skills & (0x10 >> i)) ? "○ " : "· ") + decodeCleanCstr(c.codec, sk)),
    ].filter(Boolean).join(" "),
    portraitBytes: personRawBytes(P),
    sameFleet: m.heroPerson().fleet === P.fleet,
  };
}

export function renderTalkCard(
  b: any,
  data: TalkCardData,
  greeting: string,
  actions: TalkCardAction[],
): HTMLElement {
  const card = document.createElement("div");
  card.className = "uw2-split uw2-talk-card";

  const left = document.createElement("div");
  left.className = "uw2-action-box";
  left.style.gap = "12px";

  const { head } = renderTalkCardHead(
    data.name, [data.age, data.role].filter(Boolean).join(" · "), getPersonPortraitSrc(b.c.art, data.portraitBytes),
  );
  left.appendChild(head);

  if (greeting) {
    const g = document.createElement("div");
    g.className = "uw2-speech-box";
    g.style.whiteSpace = "pre-line";
    g.textContent = greeting;
    left.appendChild(g);
  }

  if (actions.length) {
    const row = document.createElement("div");
    row.className = "uw2-talk-actions";
    for (const a of actions) {
      const btn = document.createElement("button");
      btn.className = a.primary ? "uw2-btn uw2-btn-primary" : "uw2-btn";
      btn.disabled = !!a.disabled;
      btn.style.cssText = "padding:8px 14px;min-width:112px;";
      btn.textContent = a.label;
      btn.addEventListener("click", a.onClick);
      row.appendChild(btn);
    }
    left.appendChild(row);
  }

  const right = document.createElement("div");
  right.className = "uw2-action-box";
  right.style.gap = "10px";

  const statGrid = document.createElement("div");
  statGrid.className = "uw2-talk-stats";
  for (const s of data.stats) {
    const row = document.createElement("div");
    row.innerHTML =
      `<div style="display:flex;justify-content:space-between;font-size:13px;font-weight:700;margin-bottom:3px;"><span>${s.label}</span><span>${s.val}</span></div>` +
      `<div class="uw2-bar-track"><div class="uw2-bar-fill ${s.val >= 80 ? "" : "green"}" style="width:${Math.min(100, s.val)}%"></div></div>`;
    statGrid.appendChild(row);
  }
  right.appendChild(statGrid);

  const info = document.createElement("div");
  info.style.cssText = "display:flex;flex-direction:column;gap:4px;font-size:13px;line-height:1.65;color:var(--uw2-ink);";
  for (const line of data.levels) {
    const d = document.createElement("div");
    d.textContent = line;
    info.appendChild(d);
  }
  if (data.skills) {
    const d = document.createElement("div");
    d.style.marginTop = "4px";
    d.textContent = data.skills;
    info.appendChild(d);
  }
  right.appendChild(info);

  card.append(left, right);
  return card;
}

export function createTalkSplit(title: string) {
  const split = document.createElement("div");
  split.className = "uw2-split narrow-left uw2-talk-split";
  const left = document.createElement("div");
  left.className = "uw2-pane";
  const heading = document.createElement("div");
  heading.className = "uw2-pane-title";
  heading.textContent = title;
  left.appendChild(heading);
  const right = document.createElement("div");
  right.className = "uw2-pane";
  split.append(left, right);
  return { split, left, right };
}

/** 左侧人物列表 + 右侧人物卡的双栏闲聊界面 */
export function renderTalkSplit(
  art: any,
  opts: {
    title: string;
    emptyText: string;
    people: { pid: number; name: string; role: string; portraitBytes: Uint8Array }[];
    selectedPid: number;
    onSelect: (pid: number) => void;
    card: HTMLElement | null;
  },
): HTMLElement {
  const { split, left, right } = createTalkSplit(opts.title);

  if (!opts.people.length) {
    const box = document.createElement("div");
    box.className = "uw2-action-box";
    box.textContent = opts.emptyText;
    left.appendChild(box);
  } else {
    const list = document.createElement("div");
    list.className = "uw2-list-col";
    for (const p of opts.people) {
      const btn = document.createElement("button");
      btn.className = `uw2-row-card ${p.pid === opts.selectedPid ? "selected" : ""}`;
      btn.style.cssText = "display:flex;align-items:center;gap:10px;text-align:left;";
      const img = document.createElement("img");
      img.className = "uw2-portrait-img";
      img.style.cssText = "width:38px;height:48px;flex-shrink:0;";
      void getPersonPortraitSrc(art, p.portraitBytes).then(src => { if (src) img.src = src; });
      const txt = document.createElement("div");
      txt.style.cssText = "display:flex;flex-direction:column;gap:2px;min-width:0;";
      const nm = document.createElement("span");
      nm.style.cssText = "font-weight:700;";
      nm.textContent = p.name;
      const role = document.createElement("span");
      role.style.cssText = "font-size:12px;color:var(--uw2-ink-muted);";
      role.textContent = p.role;
      txt.append(nm, role);
      btn.append(img, txt);
      btn.addEventListener("click", () => opts.onSelect(p.pid));
      list.appendChild(btn);
    }
    left.appendChild(list);
  }

  if (opts.card) right.appendChild(opts.card);
  return split;
}
