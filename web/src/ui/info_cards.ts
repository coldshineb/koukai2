// ui/info_cards.ts — 人物与舰船结构化情报卡（无业务面板循环依赖，供情报中心、单独弹窗及建筑闲聊共用）

export interface ShipInfoMeta {
  shipTitle: string;
  shipClass: string;
  captainName: string;
  cannonName: string;
  hasCannon: boolean;
  guns: number;
  maxGuns: number;
  gunWeight: number;
  driveCrew: number;
  watchCrew: number;
  deckCrew: number;
  curCrew: number;
  minCrew: number;
  loadPct: number;
  speedKt: number;
}

export interface PersonInfoMeta {
  isHero: boolean;
  mode: boolean;
  fullName: string;
  age: number;
  shipName: string;
  roleLabel: string;
  titleLabel: string;
  titleValue: string;
  salary: number | null;
  loyalty: number;
  navLevel: number;
  navExp: number;
  battleLevel: number;
  battleExp: number;
  nation: string;
  skills: Array<{ label: string; owned: boolean }>;
}

function makeEl<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) {
  const el = document.createElement(tag);
  el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function appendKvRow(list: HTMLElement, label: string, valueText: string, valCls = "", subText = ""): HTMLElement {
  const row = makeEl("div", "uw2-kv-row");
  const lEl = makeEl("span", "uw2-kv-label", label);
  const vWrap = makeEl("span", valCls ? `uw2-kv-val ${valCls}` : "uw2-kv-val", valueText);
  if (subText) vWrap.append(" ", makeEl("span", "uw2-kv-sub", subText));
  row.append(lEl, vWrap);
  list.append(row);
  return vWrap;
}

export function renderShipDetailsCard(
  container: HTMLElement,
  meta?: ShipInfoMeta,
  fallbackLines: string[] = [],
): void {
  if (!meta) {
    for (const l of fallbackLines) {
      const d = document.createElement("div");
      d.style.cssText = "font-size:13.5px;line-height:1.55;color:var(--uw2-ink);";
      d.textContent = l;
      container.appendChild(d);
    }
    return;
  }

  const head = makeEl("div", "uw2-info-head-row");
  const titleEl = makeEl("div", "", meta.shipTitle);
  titleEl.style.cssText = "font-size:17px;font-weight:700;color:var(--uw2-ink);";
  head.append(titleEl, makeEl("span", "uw2-pill", meta.shipClass));
  container.append(head);

  const list = makeEl("div", "uw2-kv-list");
  appendKvRow(list, "船长", meta.captainName || "—");
  appendKvRow(
    list,
    "武装",
    meta.hasCannon ? `${meta.cannonName} · ${meta.guns}/${meta.maxGuns} 门（${meta.gunWeight}）` : meta.cannonName,
  );
  appendKvRow(list, "水手分工", `驾驶 ${meta.driveCrew} · 瞭望 ${meta.watchCrew} · 甲板 ${meta.deckCrew}`);
  appendKvRow(list, "必要水手", `${meta.minCrew} 名`, meta.curCrew < meta.minCrew ? "is-danger" : "");
  appendKvRow(
    list,
    "积载率",
    `${meta.loadPct}%`,
    meta.loadPct >= 80 ? "is-danger" : meta.loadPct > 30 ? "is-warn" : "",
  );
  appendKvRow(list, "航速", `${meta.speedKt} 节`);
  container.append(list);
}

export function renderPersonListItem(opts: {
  name: string;
  sub: string;
  portrait?: string | Promise<string | null> | null;
  selected: boolean;
  onClick: () => void;
}): { btn: HTMLButtonElement; subEl: HTMLElement } {
  const btn = document.createElement("button");
  btn.className = `uw2-row-card is-media ${opts.selected ? "selected" : ""}`;
  const img = document.createElement("img");
  img.className = "uw2-portrait-img";
  img.style.cssText = "width:38px;height:48px;flex-shrink:0;";
  img.alt = "";
  if (typeof opts.portrait === "string" && opts.portrait) img.src = opts.portrait;
  else if (opts.portrait && typeof opts.portrait !== "string") {
    void opts.portrait.then(src => { if (src) img.src = src; });
  }
  const txt = document.createElement("div");
  txt.className = "uw2-row-card-text";
  const nm = makeEl("span", "uw2-item-name", opts.name);
  const subEl = makeEl("span", "uw2-slot-sub", opts.sub);
  txt.append(nm, subEl);
  btn.append(img, txt);
  btn.addEventListener("click", opts.onClick);
  return { btn, subEl };
}

export function renderPersonIdentityHead(
  portrait: string | Promise<string | null> | null,
  meta?: PersonInfoMeta,
  fallbackHeaderLines: string[] = [],
  titleSizePx = 17,
): HTMLElement {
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
  const hCol = document.createElement("div");
  hCol.style.cssText = "flex:1;min-width:0;display:flex;flex-direction:column;gap:6px;";
  renderPersonHeader(hCol, meta, fallbackHeaderLines, titleSizePx);
  head.appendChild(hCol);
  return head;
}

export function renderPersonStatGrid(stats: { label: string; val: number }[]): HTMLElement {
  const grid = makeEl("div", "uw2-talk-stats");
  for (const s of stats) {
    const row = document.createElement("div");
    row.innerHTML =
      `<div style="display:flex;justify-content:space-between;font-size:13px;font-weight:700;margin-bottom:3px;"><span>${s.label}</span><span>${s.val}</span></div>` +
      `<div class="uw2-bar-track"><div class="uw2-bar-fill ${s.val >= 80 ? "" : "green"}" style="width:${Math.min(100, s.val)}%"></div></div>`;
    grid.appendChild(row);
  }
  return grid;
}

export function renderPersonHeader(
  container: HTMLElement,
  meta?: PersonInfoMeta,
  fallbackHeaderLines: string[] = [],
  titleSizePx = 17,
): void {
  if (!meta) {
    fallbackHeaderLines.forEach((l, i) => {
      const d = document.createElement("div");
      d.style.cssText = i === 0 ? `font-size:${titleSizePx}px;font-weight:700;` : "font-size:13.5px;color:var(--uw2-ink-muted);";
      d.textContent = l;
      container.appendChild(d);
    });
    return;
  }
  const titleEl = makeEl("div", "", meta.fullName);
  titleEl.style.cssText = `font-size:${titleSizePx}px;font-weight:700;color:var(--uw2-ink);line-height:1.3;`;
  const tags = makeEl("div", "uw2-meta-tags");
  tags.append(makeEl("span", "uw2-pill", `${meta.age} 岁`));
  if (meta.roleLabel) tags.append(makeEl("span", "uw2-pill is-gold", meta.roleLabel));
  if (meta.shipName) tags.append(makeEl("span", "uw2-pill", meta.shipName));
  container.append(titleEl, tags);
}

export function renderPersonDetailsCard(
  container: HTMLElement,
  meta?: PersonInfoMeta,
  fallbackDetailLines: string[] = [],
): { salaryValEl: HTMLElement | null } {
  if (!meta) {
    let salaryValEl: HTMLElement | null = null;
    fallbackDetailLines.forEach((dl, idx) => {
      const d = document.createElement("div");
      d.style.cssText = "font-size:13.5px;line-height:1.65;color:var(--uw2-ink);";
      d.textContent = dl;
      if (idx === 0) salaryValEl = d;
      container.appendChild(d);
    });
    return { salaryValEl };
  }

  let salaryValEl: HTMLElement | null = null;
  const list = makeEl("div", "uw2-kv-list");
  if (meta.mode && meta.isHero && meta.titleLabel) {
    appendKvRow(list, meta.titleLabel, meta.titleValue || "无", "is-gold");
  } else if (meta.mode && meta.salary !== null) {
    salaryValEl = appendKvRow(list, "酬金", `${meta.salary} 金币`, "is-gold");
  }
  appendKvRow(list, "国籍", meta.nation);
  appendKvRow(list, "航海等级", `Lv.${meta.navLevel}`, "", `经验 ${meta.navExp}`);
  appendKvRow(list, "战斗等级", `Lv.${meta.battleLevel}`, "", `经验 ${meta.battleExp}`);
  container.append(list);

  const skWrap = makeEl("div", "uw2-skill-section");
  skWrap.append(makeEl("div", "uw2-kv-label", "技能"));
  const pills = makeEl("div", "uw2-skill-pills");
  for (const sk of meta.skills) {
    const pill = makeEl("span", `uw2-skill-pill${sk.owned ? " is-owned" : ""}`);
    if (sk.owned) {
      pill.innerHTML = `<svg class="uw2-skill-pill-check" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.2 8.4L6.4 11.6L12.8 4.8" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    }
    pill.append(makeEl("span", "", sk.label));
    pills.append(pill);
  }
  skWrap.append(pills);
  container.append(skWrap);
  return { salaryValEl };
}
