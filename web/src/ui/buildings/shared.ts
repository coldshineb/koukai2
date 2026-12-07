// ui/buildings/shared.ts — 12 建筑一体化工作台共用壳体、数字/消息工具与统一双栏投资面板
import type { ArtRegistry } from "../../core/art_registry.ts";
import type { GameContext } from "../../core/context.ts";
import type { Buildings } from "../../scenes/buildings.ts";
import type { PrintfArg } from "../dos/printf.ts";
import { GameConst } from "../../model/flags.ts";
import { personRawBytes } from "../../model/world_helpers.ts";
import { captureConsoleText, decodeCleanCstr, toSimp } from "../text_util.ts";
import { bindNumericDraftPair, createDomModal, createSegGroup, getPersonPortraitSrc, mountBuildingBanner } from "../modal_base.ts";
import {
  renderPersonDetailsCard,
  renderPersonListItem,
  renderPersonStatGrid,
  type PersonInfoMeta,
} from "../info_cards.ts";

export const capMsg = (c: GameContext, id: number, ...args: PrintfArg[]) =>
  toSimp(captureConsoleText(c, () => c.message!(id, ...args)).trim());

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
    invBtn.style.alignSelf = "flex-start";
    invBtn.textContent = opts.confirmLabel;

    const stepRow = document.createElement("div");
    stepRow.className = "uw2-step-row";
    let leftSeg: ReturnType<typeof createSegGroup>;
    let rightSeg: ReturnType<typeof createSegGroup>;
    const applyPair = bindNumericDraftPair({
      input: numInp,
      slider: sl,
      min: 0,
      max: opts.maxInvest,
      fallback: 0,
      onChange: v => {
        cur = v;
        invBtn.disabled = cur <= 0 || opts.maxInvest <= 0;
        opts.onAmountChange(cur);
        if (!leftSeg || !rightSeg) return;
        const dis = opts.maxInvest <= 0;
        leftSeg.buttons[0].disabled = dis || cur <= 0;
        leftSeg.buttons[1].disabled = dis || cur <= 0;
        rightSeg.buttons[0].disabled = dis || cur >= opts.maxInvest;
        rightSeg.buttons[1].disabled = dis || cur >= opts.maxInvest;
        rightSeg.buttons[2].disabled = dis || cur >= opts.maxInvest;
      },
    });
    const syncAll = (v: number) => {
      applyPair(v);
    };
    leftSeg = createSegGroup([
      { label: "-5000", onClick: () => syncAll(cur - 5000) },
      { label: "-1000", onClick: () => syncAll(cur - 1000) },
    ]);
    rightSeg = createSegGroup([
      { label: "+1000", onClick: () => syncAll(cur + 1000) },
      { label: "+5000", onClick: () => syncAll(cur + 5000) },
      { label: "MAX", onClick: () => syncAll(opts.maxInvest) },
    ]);
    syncAll(cur);
    stepRow.append(leftSeg.root, rightSeg.root);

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
  meta: PersonInfoMeta;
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
  ident.style.cssText = "display:flex;flex-direction:column;gap:6px;min-width:0;";
  const nm = document.createElement("div");
  nm.className = "uw2-detail-title";
  nm.textContent = name;
  ident.appendChild(nm);
  if (subtitle) {
    const meta = document.createElement("div");
    meta.className = "uw2-detail-sub";
    meta.textContent = subtitle;
    ident.appendChild(meta);
  }
  head.appendChild(ident);
  return { head, ident };
}

/** 直接从人物记录读取人物情报所需字段，避免工作台内再走一次 DOS 人物情报窗口 */
export function talkCardData(b: Buildings, pid: number): TalkCardData {
  const m = b.m, c = b.c, P = m.person(pid);
  const cap = (n: number, ...args: PrintfArg[]) =>
    b.captureMessage(n, ...args).replace(/\s*\n\s*/g, " ").trim();
  const role = decodeCleanCstr(c.codec, b.T.crewRoles[P.role] ?? b.T.crewRoles[0]);
  const skillLabels = (b.p.commandsObj?.()?.T.skills ?? []) as Uint8Array[];
  const fullName = cap(0x381, P.givenNameBytes, P.familyNameBytes);
  const nation = decodeCleanCstr(c.codec, b.p.nations[P.face & 0x0f]).trim();
  const skillItems = skillLabels.map((sk, i) => ({
    label: decodeCleanCstr(c.codec, sk),
    owned: Boolean(P.skills & (0x10 >> i)),
  }));
  return {
    pid,
    name: fullName,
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
      ...skillItems.map(sk => (sk.owned ? "○ " : "· ") + sk.label),
    ].filter(Boolean).join(" "),
    portraitBytes: personRawBytes(P),
    sameFleet: m.heroPerson().fleet === P.fleet,
    meta: {
      isHero: false,
      mode: false,
      fullName,
      age: P.age,
      shipName: "",
      roleLabel: role,
      titleLabel: "",
      titleValue: "",
      salary: null,
      loyalty: P.loyalty,
      navLevel: P.navLevel,
      navExp: P.navExp,
      battleLevel: P.battleLevel,
      battleExp: P.battleExp,
      nation,
      skills: skillItems,
    },
  };
}

export function renderTalkCard(
  b: Buildings,
  data: TalkCardData,
  greeting: string,
  actions: TalkCardAction[],
): HTMLElement {
  const card = document.createElement("div");
  card.className = "uw2-split uw2-talk-card";

  const left = document.createElement("div");
  left.className = "uw2-action-box";
  left.style.gap = "12px";

  const { head, ident } = renderTalkCardHead(
    data.name, "", getPersonPortraitSrc(b.c.art, data.portraitBytes),
  );
  const tags = document.createElement("div");
  tags.className = "uw2-meta-tags";
  const agePill = document.createElement("span");
  agePill.className = "uw2-pill";
  agePill.textContent = `${data.meta.age} 岁`;
  tags.appendChild(agePill);
  if (data.meta.roleLabel) {
    const rolePill = document.createElement("span");
    rolePill.className = "uw2-pill is-gold";
    rolePill.textContent = data.meta.roleLabel;
    tags.appendChild(rolePill);
  }
  ident.appendChild(tags);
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
      btn.textContent = a.label;
      btn.addEventListener("click", a.onClick);
      row.appendChild(btn);
    }
    left.appendChild(row);
  }

  const right = document.createElement("div");
  right.className = "uw2-action-box";
  right.style.gap = "10px";

  const statGrid = renderPersonStatGrid(data.stats);
  right.appendChild(statGrid);
  renderPersonDetailsCard(right, data.meta, [...data.levels, data.skills].filter(Boolean));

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
  art: ArtRegistry | null | undefined,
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
      const { btn } = renderPersonListItem({
        name: p.name,
        sub: p.role,
        portrait: getPersonPortraitSrc(art, p.portraitBytes),
        selected: p.pid === opts.selectedPid,
        onClick: () => opts.onSelect(p.pid),
      });
      list.appendChild(btn);
    }
    left.appendChild(list);
  }

  if (opts.card) right.appendChild(opts.card);
  return split;
}
