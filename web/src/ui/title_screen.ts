// ui/title_screen.ts — 标题画面、主人公选择与版本提示条
import { toSimp } from "../text/text_util.ts";
import { createDomModal } from "./modal_base.ts";
import { hideDomWorldHud } from "./world_hud.ts";
import { getBuildBadgeLabel, getBuildInfo } from "../platform/build_info.ts";
import type { UserPrefs } from "../platform/prefs.ts";
import {
  getCachedUpdateResult,
  isUpdateAvailableForUser,
  subscribeUpdateResult,
  type UpdateCheckResult,
} from "../platform/updater.ts";
const HERO_ORIGINS = [
  { origin: "葡萄牙 · 里斯本", diff: "难度 ★★☆", role: "探险贵族" },
  { origin: "西班牙 · 塞维利亚", diff: "难度 ★★★", role: "复仇女海盗" },
  { origin: "英格兰 · 伦敦", diff: "难度 ★★★", role: "私掠舰长" },
  { origin: "荷兰 · 阿姆斯特丹", diff: "难度 ★★☆", role: "制图学者" },
  { origin: "意大利 · 热那亚", diff: "难度 ★★☆", role: "冒险商人" },
  { origin: "奥斯曼 · 伊斯坦堡", diff: "难度 ★☆☆", role: "商界雄主" },
];

const GAIDEN_HERO_ORIGINS = [
  { origin: "热那亚 · 贝尔蒂家", diff: "难度 ★☆☆", role: "少女冒险家" },
  { origin: "阿尔及尔 · 海盗总部", diff: "难度 ★★★", role: "地中海海盗" },
];

export interface NewGameHeroOption {
  id: number;
  name: string;
  given: string;
  family: string;
  age: number;
  stats: number[];
  skill: string;
  intro: string;
  portraitUrl: string | null;
}

export interface NewGameGaidenOptions {
  heroes: NewGameHeroOption[];
  onPlayVideo?: () => Promise<void>;
  initialCampaign?: "uw2" | "gaiden";
}

/** 新建游戏：选择主角与档案界面（支持 本篇 1521 / 外传 1524 双战役页签） */
export function runDomNewGameSelect(
  heroes: NewGameHeroOption[],
  statLabels: string[],
  cancelable: boolean,
  gaidenOpts?: NewGameGaidenOptions,
  onPreviewHero?: (campaign: "uw2" | "gaiden", heroId: number) => void,
): Promise<{ id: number; given: string; family: string; campaign: "uw2" | "gaiden" } | null> {
  return new Promise(resolve => {
    let activeCampaign: "uw2" | "gaiden" = gaidenOpts?.initialCampaign ?? "uw2";
    let selected = 0;
    let settled = false;
    const customNamesByCamp = {
      uw2: heroes.map(h => ({ given: h.given, family: h.family })),
      gaiden: (gaidenOpts?.heroes ?? []).map(h => ({ given: h.given, family: h.family })),
    };

    const curHeroes = () => (activeCampaign === "gaiden" && gaidenOpts?.heroes?.length ? gaidenOpts.heroes : heroes);
    const curNames = () => (activeCampaign === "gaiden" ? customNamesByCamp.gaiden : customNamesByCamp.uw2);
    const curOrigins = () => (activeCampaign === "gaiden" ? GAIDEN_HERO_ORIGINS : HERO_ORIGINS);

    const h = createDomModal({
      title: "开始新航海 · 选择主人公",
      size: "wide",
      cancelable,
      closeLabel: "关闭",
      onCancel: () => done(null),
    });
    h.modal.classList.add("uw2-hero-modal");
    h.modal.dataset.noTabArrows = "1";

    const done = (v: { id: number; given: string; family: string; campaign: "uw2" | "gaiden" } | null) => {
      if (settled) return;
      settled = true;
      unsubLock();
      window.removeEventListener("keydown", onKey, true);
      h.close();
      resolve(v);
    };

    const footer = document.createElement("div");
    footer.className = "uw2-modal-footer";
    footer.style.justifyContent = "flex-end";
    const okBtn = document.createElement("button");
    okBtn.className = "uw2-btn uw2-btn-primary";
    const syncStartLock = (locked: boolean) => {
      okBtn.disabled = locked;
      okBtn.textContent = locked ? "等待着色器预热…" : "开始航海";
      okBtn.title = locked ? "正在编译着色器与初始化资源，就绪后即可开始" : "";
    };
    syncStartLock(titleEntryLocked);
    const unsubLock = subscribeTitleEntryLock(syncStartLock);
    okBtn.addEventListener("click", () => {
      if (titleEntryLocked) return;
      const nm = curNames()[selected];
      done({ id: selected, given: nm.given.trim(), family: nm.family.trim(), campaign: activeCampaign });
    });
    footer.appendChild(okBtn);
    h.modal.appendChild(footer);

    // 战役页签栏 (本篇 1521 | 外传 1524 + 播放外传开场动画)
    let tabUw2Btn: HTMLButtonElement | null = null;
    let tabGdBtn: HTMLButtonElement | null = null;
    let videoBtn: HTMLButtonElement | null = null;
    if (gaidenOpts?.heroes?.length) {
      const tabBar = document.createElement("div");
      tabBar.className = "uw2-campaign-tabs";

      tabUw2Btn = document.createElement("button");
      tabUw2Btn.type = "button";
      tabUw2Btn.dataset.campaign = "uw2";
      tabUw2Btn.className = "uw2-tab-btn";
      tabUw2Btn.textContent = "本篇 · 1521 (6人)";
      tabUw2Btn.addEventListener("click", () => switchCampaign("uw2"));

      tabGdBtn = document.createElement("button");
      tabGdBtn.type = "button";
      tabGdBtn.dataset.campaign = "gaiden";
      tabGdBtn.className = "uw2-tab-btn";
      tabGdBtn.textContent = "外传 · 1525 (2人)";
      tabGdBtn.addEventListener("click", () => switchCampaign("gaiden"));

      tabBar.append(tabUw2Btn, tabGdBtn);

      if (gaidenOpts.onPlayVideo) {
        videoBtn = document.createElement("button");
        videoBtn.type = "button";
        videoBtn.className = "uw2-btn uw2-btn-sm uw2-gaiden-video-btn";
        videoBtn.textContent = "▶ 播放外传开场动画";
        videoBtn.addEventListener("click", async () => {
          await gaidenOpts.onPlayVideo?.();
        });
        tabBar.appendChild(videoBtn);
      }
      h.body.appendChild(tabBar);
    }

    const split = document.createElement("div");
    split.className = "uw2-hero-split";

    const grid = document.createElement("div");
    grid.className = "uw2-hero-grid";
    let cards: HTMLButtonElement[] = [];

    const rebuildGrid = () => {
      const list = curHeroes();
      const origins = curOrigins();
      grid.innerHTML = "";
      grid.classList.toggle("gaiden", activeCampaign === "gaiden");
      cards = [];
      list.forEach((hero, i) => {
        const card = document.createElement("button");
        card.className = `uw2-pers-card ${i === selected ? "selected" : ""}`;
        if (hero.portraitUrl) {
          const img = document.createElement("img");
          img.className = `uw2-portrait-img uw2-hero-card-img ${activeCampaign === "gaiden" ? "gaiden" : ""}`;
          img.src = hero.portraitUrl;
          card.appendChild(img);
        }
        const nm = document.createElement("div");
        nm.className = "uw2-hero-card-name";
        nm.textContent = hero.name;
        const meta = origins[i] ?? { origin: "", diff: "", role: "" };
        const tag = document.createElement("div");
        tag.className = "uw2-pers-tag";
        tag.textContent = meta.role || meta.origin.split(" · ")[0];
        card.append(nm, tag);
        card.addEventListener("click", () => { selected = i; syncHero(); });
        card.addEventListener("dblclick", () => {
          selected = i;
          const nmObj = curNames()[selected];
          done({ id: selected, given: nmObj.given.trim(), family: nmObj.family.trim(), campaign: activeCampaign });
        });
        cards.push(card);
        grid.appendChild(card);
      });
    };

    const dossier = document.createElement("div");
    dossier.className = "uw2-dossier";

    const head = document.createElement("div");
    head.className = "uw2-dossier-head";
    const titleEl = document.createElement("div");
    titleEl.className = "uw2-dossier-title";
    const badgeRow = document.createElement("div");
    badgeRow.className = "uw2-dossier-badge-row";
    const originChip = document.createElement("span");
    originChip.className = "uw2-seal-chip navy";
    const diffChip = document.createElement("span");
    diffChip.className = "uw2-seal-chip";
    const ageSkillChip = document.createElement("span");
    ageSkillChip.className = "uw2-seal-chip";
    badgeRow.append(originChip, diffChip, ageSkillChip);
    head.append(titleEl, badgeRow);

    const nameRow = document.createElement("div");
    nameRow.className = "uw2-hero-name-row";
    const mkInkField = (label: string) => {
      const box = document.createElement("label");
      box.className = "uw2-ink-field";
      const span = document.createElement("span");
      span.textContent = label;
      const inp = document.createElement("input");
      inp.type = "text";
      inp.maxLength = 6;
      box.append(span, inp);
      return { box, inp };
    };
    const givenField = mkInkField("名字");
    const familyField = mkInkField("姓氏");
    givenField.inp.addEventListener("input", () => { curNames()[selected].given = givenField.inp.value; });
    familyField.inp.addEventListener("input", () => { curNames()[selected].family = familyField.inp.value; });
    nameRow.append(givenField.box, familyField.box);

    const intro = document.createElement("div");
    intro.className = "uw2-dossier-quote";

    const statsGrid = document.createElement("div");
    statsGrid.className = "uw2-hero-stats";
    const statEls = (heroes[0]?.stats ?? []).map((_, idx) => {
      const row = document.createElement("div");
      const top = document.createElement("div");
      top.style.cssText = "display:flex;justify-content:space-between;font-size:12px;font-weight:700;margin-bottom:3px;color:var(--uw2-ink-muted);";
      const lbl = document.createElement("span");
      lbl.textContent = statLabels[idx] || "";
      const val = document.createElement("span");
      val.style.color = "var(--uw2-ink)";
      top.append(lbl, val);
      const track = document.createElement("div");
      track.className = "uw2-bar-track";
      const fill = document.createElement("div");
      fill.className = "uw2-bar-fill uw2-stat-bar-anim";
      track.appendChild(fill);
      row.append(top, track);
      statsGrid.appendChild(row);
      return { val, fill };
    });

    dossier.append(head, nameRow, intro, statsGrid);
    split.append(grid, dossier);
    h.body.appendChild(split);

    const syncHero = () => {
      tabUw2Btn?.classList.toggle("active", activeCampaign === "uw2");
      tabGdBtn?.classList.toggle("active", activeCampaign === "gaiden");
      if (videoBtn) {
        const showVideo = activeCampaign === "gaiden";
        videoBtn.style.visibility = showVideo ? "visible" : "hidden";
        videoBtn.style.pointerEvents = showVideo ? "" : "none";
        videoBtn.tabIndex = showVideo ? 0 : -1;
        videoBtn.setAttribute("aria-hidden", showVideo ? "false" : "true");
      }
      cards.forEach((c, i) => c.classList.toggle("selected", i === selected));
      const list = curHeroes();
      const cur = list[selected] ?? list[0];
      const curName = curNames()[selected] ?? { given: cur.given, family: cur.family };
      const meta = curOrigins()[selected] ?? { origin: "未知海域", diff: "标准", role: "航海家" };
      titleEl.textContent = cur.name;
      originChip.textContent = meta.origin;
      diffChip.textContent = meta.diff;
      ageSkillChip.textContent = `${cur.age}岁 · ${cur.skill || meta.role}`;
      givenField.inp.value = curName.given;
      familyField.inp.value = curName.family;
      intro.textContent = cur.intro;
      cur.stats.forEach((v, idx) => {
        const el = statEls[idx];
        if (!el) return;
        el.val.textContent = String(v);
        el.fill.className = `uw2-bar-fill uw2-stat-bar-anim ${v >= 80 ? "" : "green"}`;
        el.fill.style.width = `${Math.min(100, Math.max(0, v))}%`;
      });
      onPreviewHero?.(activeCampaign, selected);
    };

    const switchCampaign = (next: "uw2" | "gaiden") => {
      if (activeCampaign === next) return;
      activeCampaign = next;
      selected = 0;
      rebuildGrid();
      syncHero();
    };

    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.tagName === "INPUT") return;
      if (document.querySelector(".uw2-gaiden-video-overlay")) return;
      if (gaidenOpts?.heroes?.length && (e.code === "KeyQ" || e.code === "KeyE" || e.key === "Tab")) {
        e.preventDefault();
        switchCampaign(activeCampaign === "uw2" ? "gaiden" : "uw2");
        return;
      }
      const list = curHeroes();
      const cols = activeCampaign === "gaiden" ? 2 : 3;
      if (e.key === "ArrowLeft" || e.code === "KeyA") { e.preventDefault(); selected = (selected + list.length - 1) % list.length; syncHero(); }
      else if (e.key === "ArrowRight" || e.code === "KeyD") { e.preventDefault(); selected = (selected + 1) % list.length; syncHero(); }
      else if (e.key === "ArrowUp" || e.code === "KeyW") { e.preventDefault(); selected = (selected + list.length - cols) % list.length; syncHero(); }
      else if (e.key === "ArrowDown" || e.code === "KeyS") { e.preventDefault(); selected = (selected + cols) % list.length; syncHero(); }
      else if (e.key === "Enter") {
        e.preventDefault();
        if (titleEntryLocked) return;
        const nm = curNames()[selected];
        done({ id: selected, given: nm.given.trim(), family: nm.family.trim(), campaign: activeCampaign });
      }
    };

    window.addEventListener("keydown", onKey, true);
    rebuildGrid();
    syncHero();
  });
}

const SVG_ANCHOR = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="5" r="2.2"/><path d="M12 7.2V21"/><path d="M7.5 10.5h9"/><path d="M5 14.5a7 7 0 0 0 14 0"/><path d="M3.5 15.5 5 14.5l1.5 1.5"/><path d="M17.5 16 19 14.5l1.5 1.5"/></svg>`;
const SVG_COMPASS = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polygon points="15.8 8.2 13.7 13.7 8.2 15.8 10.3 10.3 15.8 8.2"/></svg>`;
const SVG_HELM = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4M4.9 4.9l2.9 2.9m8.4 8.4 2.9 2.9M19.1 4.9l-2.9 2.9M7.8 16.2l-2.9 2.9"/></svg>`;
const SVG_QUIT = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>`;

const TITLE_MENU_META: Record<string, { ico: string; sub: string }> = {
  继续航海进度: { ico: SVG_ANCHOR, sub: "CONTINUE VOYAGE" },
  开始新航海: { ico: SVG_COMPASS, sub: "NEW EXPEDITION" },
  设置: { ico: SVG_HELM, sub: "PREFERENCES" },
  结束游戏: { ico: SVG_QUIT, sub: "QUIT TO PORT" },
};

export interface TitleWarmupStatus {
  active: boolean;
  label: string;
  progress: number;
  done?: boolean;
}

let lastWarmupStatus: TitleWarmupStatus | null = null;
let warmupHideTimer: number | null = null;
let titleEntryLocked = false;
const titleEntryLockListeners = new Set<(locked: boolean) => void>();

let activeTitleScreen: {
  backdrop: HTMLElement;
  stop: () => void;
  rearm: () => Promise<number>;
  wake: () => void;
  syncWarmup: (status: TitleWarmupStatus | null) => void;
} | null = null;

/** 当前主标题是否仍在首次着色器/贴图预热中，未就绪前禁止读档/开新档进入游戏 */
export function isDomTitleEntryLocked(): boolean {
  return titleEntryLocked;
}

/** 订阅首次预热锁定状态变化（用于读档/选角弹窗就绪时自动解锁进入按钮） */
export function subscribeTitleEntryLock(fn: (locked: boolean) => void): () => void {
  titleEntryLockListeners.add(fn);
  return () => titleEntryLockListeners.delete(fn);
}

/** 切换进入游戏按钮锁定状态（不阻塞设置、退出及存档导入/导出） */
export function setDomTitleEntryLocked(locked: boolean): void {
  if (titleEntryLocked === locked) return;
  titleEntryLocked = locked;
  for (const fn of titleEntryLockListeners) {
    try { fn(locked); } catch { /* ignore */ }
  }
}

function scheduleWarmupHide(): void {
  if (warmupHideTimer !== null) {
    window.clearTimeout(warmupHideTimer);
    warmupHideTimer = null;
  }
  if (!lastWarmupStatus?.done) return;
  warmupHideTimer = window.setTimeout(() => {
    warmupHideTimer = null;
    if (lastWarmupStatus?.done) {
      lastWarmupStatus = null;
      activeTitleScreen?.syncWarmup(null);
    }
  }, 1400);
}

/** 更新主标题右下角的后台着色器/贴图预热进度条 */
export function setDomTitleWarmupStatus(status: TitleWarmupStatus | null): void {
  if (warmupHideTimer !== null) {
    window.clearTimeout(warmupHideTimer);
    warmupHideTimer = null;
  }
  lastWarmupStatus = status && status.active
    ? { ...status, progress: Math.max(0, Math.min(1, status.progress)) }
    : null;
  activeTitleScreen?.syncWarmup(lastWarmupStatus);
  if (lastWarmupStatus?.done) {
    scheduleWarmupHide();
  }
}

/** 保持主标题底图覆盖在底层画布之上，待首帧港口/海面渲染就绪后平滑淡出 */
export function hasActiveDomTitleScreen(): boolean {
  return !!(activeTitleScreen && activeTitleScreen.backdrop.isConnected);
}

/** 唤醒主标题等待循环（供顶部「存档管理」直接读档进入游戏） */
export function wakeDomTitleMenu(): boolean {
  if (titleEntryLocked) return false;
  if (!activeTitleScreen || !activeTitleScreen.backdrop.isConnected) return false;
  activeTitleScreen.wake();
  return true;
}

/** 立即销毁主标题画布层 */
function disposeDomTitleScreen(): void {
  if (!activeTitleScreen) return;
  if (warmupHideTimer !== null) {
    window.clearTimeout(warmupHideTimer);
    warmupHideTimer = null;
  }
  if (lastWarmupStatus?.done) {
    lastWarmupStatus = null;
  }
  activeTitleScreen.stop();
  activeTitleScreen.backdrop.remove();
  activeTitleScreen = null;
  delete document.body.dataset.uw2TitleActive;
}

/** 在首帧港口/海域就绪后，将保留的主标题画面平滑交叉淡出（无黑屏闪烁，不阻塞进港交互） */
export async function fadeOutDomTitleScreen(): Promise<void> {
  if (warmupHideTimer !== null) {
    window.clearTimeout(warmupHideTimer);
    warmupHideTimer = null;
  }
  if (lastWarmupStatus?.done) {
    lastWarmupStatus = null;
  }
  if (!activeTitleScreen || !activeTitleScreen.backdrop.isConnected) {
    disposeDomTitleScreen();
    return;
  }
  const ref = activeTitleScreen;
  activeTitleScreen = null;
  ref.stop();
  ref.backdrop.style.pointerEvents = "none";
  delete document.body.dataset.uw2TitleActive;
  // 等浏览器实际合成出底层港口/海面首帧后，立刻启动交叉淡出并异步卸载遮罩节点
  await new Promise<void>(r => requestAnimationFrame(() => r()));
  ref.backdrop.classList.add("fade-out");
  window.setTimeout(() => {
    ref.backdrop.remove();
  }, 210);
}

/** 主标题界面：全屏动态海景 Canvas、旋转星盘与菜单面板 */
export function runDomTitleMenu(
  labels: string[],
  keepBackdrop = false,
  opts?: { prefs?: UserPrefs; onOpenUpdate?: () => void | Promise<void> },
): Promise<number> {
  hideDomWorldHud();
  if (keepBackdrop && activeTitleScreen && activeTitleScreen.backdrop.isConnected) {
    return activeTitleScreen.rearm();
  }
  disposeDomTitleScreen();

  let selected = 0;
  let rafId = 0;
  let settled = false;
  let resolveCurrent: (v: number) => void = () => {};
  let unsubUpdate: (() => void) | null = null;

  const backdrop = document.createElement("div");
  backdrop.className = "uw2-title-screen";

  const canvas = document.createElement("canvas");
  canvas.className = "uw2-title-canvas";
  backdrop.appendChild(canvas);

  const vignette = document.createElement("div");
  vignette.className = "uw2-title-vignette";
  backdrop.appendChild(vignette);

  const updateBtn = document.createElement("button");
  updateBtn.type = "button";
  updateBtn.className = "uw2-title-update-btn";
  const syncUpdateBadge = (res: UpdateCheckResult | null) => {
    const info = getBuildInfo();
    const baseLabel = getBuildBadgeLabel(info);
    if (isUpdateAvailableForUser(res, opts?.prefs)) {
      const cnt = res?.newCommits.length ?? 0;
      const suffix = cnt > 0 ? ` · ${cnt} 项新提交` : "";
      updateBtn.classList.add("has-update");
      updateBtn.innerHTML = `<span class="uw2-title-update-dot"></span><span>发现新版 Nightly (${res!.latest!.shortSha}${suffix})</span>`;
    } else {
      updateBtn.classList.remove("has-update");
      updateBtn.textContent = baseLabel;
    }
  };
  syncUpdateBadge(getCachedUpdateResult());
  unsubUpdate = subscribeUpdateResult(syncUpdateBadge);
  if (opts?.onOpenUpdate) {
    updateBtn.addEventListener("click", async () => {
      if (settled || backdrop.classList.contains("dimmed")) return;
      backdrop.classList.add("dimmed");
      pauseLoop();
      try {
        await opts.onOpenUpdate!();
      } finally {
        if (!settled && backdrop.isConnected) {
          backdrop.classList.remove("dimmed");
          document.body.dataset.uw2Modal = "open";
          resumeLoop();
        }
      }
    });
  }
  backdrop.appendChild(updateBtn);

  const compassWrap = document.createElement("div");
  compassWrap.innerHTML =
    `<svg class="uw2-title-compass" viewBox="0 0 260 260" aria-hidden="true">` +
      `<circle cx="130" cy="130" r="122" fill="none" stroke="rgba(232,192,107,0.22)" stroke-width="1.2" stroke-dasharray="3 6"/>` +
      `<circle cx="130" cy="130" r="102" fill="none" stroke="rgba(232,192,107,0.16)" stroke-width="1"/>` +
      `<polygon points="130,8 142,118 252,130 142,142 130,252 118,142 8,130 118,118" fill="rgba(232,192,107,0.06)" stroke="rgba(232,192,107,0.26)" stroke-width="1"/>` +
      `<polygon points="130,36 138,122 224,130 138,138 130,224 122,138 36,130 122,122" fill="rgba(255,222,148,0.05)"/>` +
    `</svg>` +
    `<svg class="uw2-title-compass-inner" viewBox="0 0 200 200" aria-hidden="true">` +
      `<circle cx="100" cy="100" r="92" fill="none" stroke="rgba(232,192,107,0.18)" stroke-width="1" stroke-dasharray="10 4 2 4"/>` +
      `<circle cx="100" cy="100" r="64" fill="none" stroke="rgba(232,192,107,0.14)" stroke-width="1"/>` +
    `</svg>`;
  backdrop.appendChild(compassWrap);

  const stage = document.createElement("div");
  stage.className = "uw2-title-stage";

  const hero = document.createElement("div");
  hero.className = "uw2-title-hero";
  hero.innerHTML =
    `<div class="uw2-title-sub">UNCHARTED WATERS II</div>` +
    `<h1 class="uw2-title-main">大航海时代 II</h1>` +
    `<div class="uw2-title-rule"><span class="uw2-title-rule-gem"></span></div>`;
  stage.appendChild(hero);

  const card = document.createElement("div");
  card.className = "uw2-title-menu";
  const btns: HTMLButtonElement[] = [];

  const sync = () => btns.forEach((b, i) => b.classList.toggle("selected", i === selected));
  const onKey = (e: KeyboardEvent) => {
    if (backdrop.classList.contains("dimmed") || document.querySelector(".uw2-modal-backdrop")) return;
    if (e.key === "ArrowUp") { e.preventDefault(); e.stopPropagation(); selected = (selected + labels.length - 1) % labels.length; sync(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); e.stopPropagation(); selected = (selected + 1) % labels.length; sync(); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); done(selected); }
  };

  let resizeCanvas = () => {};
  let startRenderLoop = () => {};
  const pauseLoop = () => {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
  };
  const resumeLoop = () => {
    if (!settled && backdrop.isConnected && !backdrop.classList.contains("dimmed") && !rafId) {
      startRenderLoop();
    }
  };
  const stopLoop = () => {
    pauseLoop();
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("resize", resizeCanvas);
    if (unsubUpdate) { unsubUpdate(); unsubUpdate = null; }
  };

  const done = (idx: number) => {
    if (settled) return;
    settled = true;
    window.removeEventListener("keydown", onKey, true);
    delete document.body.dataset.uw2Modal;
    if (keepBackdrop) {
      backdrop.classList.add("dimmed");
      pauseLoop();
    } else {
      stopLoop();
      delete document.body.dataset.uw2TitleActive;
      backdrop.remove();
      activeTitleScreen = null;
    }
    resolveCurrent(idx);
  };

  labels.forEach((raw, i) => {
    const label = toSimp(raw).replace(/\s+/g, "");
    const meta = TITLE_MENU_META[label] ?? { ico: SVG_COMPASS, sub: "" };
    const btn = document.createElement("button");
    btn.className = `uw2-title-btn ${i === selected ? "selected" : ""}`;
    btn.innerHTML =
      `<span class="uw2-title-btn-ico">${meta.ico}</span>` +
      `<span class="uw2-title-btn-text">` +
        `<span class="uw2-title-btn-main">${label}</span>` +
      `</span>` +
      `<span class="uw2-title-btn-arr">▸</span>`;
    btn.addEventListener("mouseenter", () => { selected = i; sync(); });
    btn.addEventListener("click", () => done(i));
    btns.push(btn);
    card.appendChild(btn);
  });

  stage.appendChild(card);
  backdrop.appendChild(stage);

  const warmupEl = document.createElement("div");
  warmupEl.className = "uw2-title-warmup";
  warmupEl.setAttribute("aria-live", "polite");
  warmupEl.innerHTML =
    `<div class="uw2-title-warmup-row">` +
      `<span class="uw2-title-warmup-dot"></span>` +
      `<span class="uw2-title-warmup-label"></span>` +
      `<span class="uw2-title-warmup-pct"></span>` +
    `</div>` +
    `<div class="uw2-title-warmup-track"><div class="uw2-title-warmup-bar"></div></div>`;
  const warmupLabelEl = warmupEl.querySelector(".uw2-title-warmup-label") as HTMLElement;
  const warmupPctEl = warmupEl.querySelector(".uw2-title-warmup-pct") as HTMLElement;
  const warmupBarEl = warmupEl.querySelector(".uw2-title-warmup-bar") as HTMLElement;
  const syncWarmup = (st: TitleWarmupStatus | null) => {
    if (!st || !st.active) {
      warmupEl.classList.remove("visible", "done");
      return;
    }
    const pct = Math.max(0, Math.min(1, st.progress));
    warmupLabelEl.textContent = st.label;
    warmupPctEl.textContent = `${Math.round(pct * 100)}%`;
    warmupBarEl.style.width = `${(pct * 100).toFixed(1)}%`;
    warmupEl.classList.toggle("done", Boolean(st.done));
    warmupEl.classList.add("visible");
  };
  backdrop.appendChild(warmupEl);
  syncWarmup(lastWarmupStatus);
  if (lastWarmupStatus?.done && warmupHideTimer === null) {
    scheduleWarmupHide();
  }

  if (document.body.dataset.uw2FromOpening === "1") {
    delete document.body.dataset.uw2FromOpening;
    const curtain = document.createElement("div");
    curtain.className = "uw2-title-curtain";
    curtain.addEventListener("animationend", () => curtain.remove(), { once: true });
    backdrop.appendChild(curtain);
  }

  return new Promise(resolve => {
    resolveCurrent = resolve;
    activeTitleScreen = {
      backdrop,
      stop: stopLoop,
      wake: () => done(0xff),
      syncWarmup,
      rearm: () => new Promise(res => {
        settled = false;
        resolveCurrent = res;
        backdrop.classList.remove("dimmed");
        document.body.dataset.uw2Modal = "open";
        sync();
        window.addEventListener("keydown", onKey, true);
        resumeLoop();
      }),
    };

    // ── 动态海洋黄昏帆船 Canvas 舞台 ──
    const ctx = canvas.getContext("2d");
    const mapImg = new Image();
    mapImg.src = "./assets/art/backgrounds/worldmap.png";

    const stars = Array.from({ length: 68 }, (_, idx) => ({
      x: ((idx * 173) % 1000) / 1000,
      y: ((idx * 317) % 520) / 1000,
      r: 0.7 + ((idx * 29) % 10) * 0.14,
      phase: idx * 0.87,
      speed: 0.9 + ((idx * 17) % 7) * 0.25,
    }));
    const embers = Array.from({ length: 28 }, (_, idx) => ({
      x: ((idx * 241) % 1000) / 1000,
      y: 0.15 + ((idx * 193) % 800) / 1000,
      r: 1.0 + ((idx * 13) % 8) * 0.24,
      vx: -0.008 - ((idx * 7) % 5) * 0.003,
      vy: -0.006 - ((idx * 11) % 6) * 0.0025,
      phase: idx * 1.13,
    }));

    let cw = 1280;
    let ch = 720;
    const bgCanvas = document.createElement("canvas");
    const bgCtx = bgCanvas.getContext("2d");

    const bakeBg = () => {
      if (!bgCtx) return;
      bgCanvas.width = cw;
      bgCanvas.height = ch;
      const horizonY = ch * 0.56;

      // 1. 深空暮光海天渐变
      const sky = bgCtx.createLinearGradient(0, 0, 0, ch);
      sky.addColorStop(0, "#050b16");
      sky.addColorStop(0.36, "#0b1a30");
      sky.addColorStop(0.55, "#192d4a");
      sky.addColorStop(0.58, "#3e373a");
      sky.addColorStop(0.75, "#0d2038");
      sky.addColorStop(1, "#050c18");
      bgCtx.fillStyle = sky;
      bgCtx.fillRect(0, 0, cw, ch);

      // 2. 古世界海图暗纹叠加（预烘焙进离屏画布，避免每帧放大绘制）
      if (mapImg.complete && mapImg.naturalWidth > 0) {
        bgCtx.save();
        bgCtx.globalAlpha = 0.08;
        const sx = mapImg.naturalWidth * 0.08;
        const sy = mapImg.naturalHeight * 0.1;
        const sw = mapImg.naturalWidth * 0.84;
        const sh = mapImg.naturalHeight * 0.8;
        const scale = Math.max((cw + 48) / sw, (ch + 48) / sh);
        const mw = sw * scale;
        const mh = sh * scale;
        bgCtx.drawImage(mapImg, sx, sy, sw, sh, (cw - mw) * 0.5, (ch - mh) * 0.5, mw, mh);
        bgCtx.restore();
      }

      // 3. 大气地平线金晖
      const sunX = cw * 0.72;
      const sunGlow = bgCtx.createRadialGradient(sunX, horizonY, 8, sunX, horizonY, cw * 0.36);
      sunGlow.addColorStop(0, "rgba(255,204,118,0.42)");
      sunGlow.addColorStop(0.35, "rgba(218,144,72,0.18)");
      sunGlow.addColorStop(1, "rgba(18,34,58,0)");
      bgCtx.fillStyle = sunGlow;
      bgCtx.fillRect(0, 0, cw, ch);

      // 4. 航海恒星经纬线
      bgCtx.strokeStyle = "rgba(232,192,107,0.06)";
      bgCtx.lineWidth = 1;
      for (let gx = 0; gx < cw; gx += 160) {
        bgCtx.beginPath();
        bgCtx.moveTo(gx, 0);
        bgCtx.lineTo(gx, horizonY);
        bgCtx.stroke();
      }
      for (let gy = 80; gy < horizonY; gy += 120) {
        bgCtx.beginPath();
        bgCtx.moveTo(0, gy);
        bgCtx.lineTo(cw, gy);
        bgCtx.stroke();
      }
    };

    mapImg.onload = bakeBg;

    resizeCanvas = () => {
      cw = Math.max(640, window.innerWidth);
      ch = Math.max(360, window.innerHeight);
      canvas.width = cw;
      canvas.height = ch;
      if (ctx) ctx.setTransform(1, 0, 0, 1, 0, 0);
      bakeBg();
    };

    const drawGalleon = (
      gCtx: CanvasRenderingContext2D,
      cx: number,
      cy: number,
      scale: number,
      tilt: number,
      time: number,
      alpha: number,
    ) => {
      gCtx.save();
      gCtx.translate(cx, cy);
      gCtx.rotate(tilt);
      gCtx.scale(scale, scale);
      gCtx.globalAlpha = alpha;

      // 船尾吃水浪花
      gCtx.strokeStyle = "rgba(195,228,255,0.28)";
      gCtx.lineWidth = 2;
      for (let w = 0; w < 3; w++) {
        gCtx.beginPath();
        const wy = 24 + w * 4;
        gCtx.moveTo(-78 - w * 14, wy);
        gCtx.quadraticCurveTo(0, wy + Math.sin(time * 2.4 + w) * 3, 74 + w * 8, wy);
        gCtx.stroke();
      }

      // 索具缆绳与瞭望台
      gCtx.strokeStyle = "rgba(232,192,107,0.22)";
      gCtx.lineWidth = 0.9;
      gCtx.beginPath();
      gCtx.moveTo(-34, -72); gCtx.lineTo(2, -96); gCtx.lineTo(36, -66); gCtx.lineTo(76, -18);
      gCtx.moveTo(-48, -6); gCtx.lineTo(-34, -72);
      gCtx.moveTo(-10, -2); gCtx.lineTo(2, -96);
      gCtx.stroke();
      gCtx.fillStyle = "#162133";
      gCtx.fillRect(-39, -68, 10, 2.5);
      gCtx.fillRect(-4, -88, 12, 2.8);

      // 主桅与前桅、后桅
      gCtx.strokeStyle = "#162133";
      gCtx.fillStyle = "#111b2b";
      const masts = [
        { x: -34, h: 72 },
        { x: 2, h: 96 },
        { x: 36, h: 66 },
      ];
      for (const m of masts) {
        gCtx.fillRect(m.x - 1.5, -m.h, 3, m.h + 10);
      }
      // 斜帆首桁
      gCtx.beginPath();
      gCtx.moveTo(42, 4);
      gCtx.lineTo(78, -18);
      gCtx.lineWidth = 2.6;
      gCtx.stroke();

      // 鼓风双色调立面帆面（受光面暖金 + 阴影褶皱）
      const billow = 11 + Math.sin(time * 1.9) * 2.5;
      const drawSail = (mx: number, top: number, bot: number, w: number, tint: string, shadow: string, crest = false) => {
        gCtx.beginPath();
        gCtx.moveTo(mx - w * 0.45, top);
        gCtx.quadraticCurveTo(mx + billow, (top + bot) * 0.5, mx - w * 0.45, bot);
        gCtx.lineTo(mx + w * 0.55, bot + 2);
        gCtx.quadraticCurveTo(mx + w * 0.55 + billow * 0.85, (top + bot) * 0.5, mx + w * 0.55, top + 2);
        gCtx.closePath();
        gCtx.fillStyle = tint;
        gCtx.fill();

        // 左侧阴影褶边增加立体受光感
        gCtx.beginPath();
        gCtx.moveTo(mx - w * 0.45, top);
        gCtx.quadraticCurveTo(mx + billow, (top + bot) * 0.5, mx - w * 0.45, bot);
        gCtx.lineTo(mx - w * 0.12, bot + 1);
        gCtx.quadraticCurveTo(mx + billow * 0.5, (top + bot) * 0.5, mx - w * 0.12, top + 1);
        gCtx.closePath();
        gCtx.fillStyle = shadow;
        gCtx.fill();

        gCtx.strokeStyle = "rgba(232,192,107,0.38)";
        gCtx.lineWidth = 1;
        gCtx.stroke();

        if (crest) {
          const cy2 = (top + bot) * 0.5;
          const cx2 = mx + billow * 0.52;
          gCtx.fillStyle = "rgba(176,56,42,0.72)";
          gCtx.fillRect(cx2 - 1.5, cy2 - 7, 3, 14);
          gCtx.fillRect(cx2 - 6, cy2 - 1.5, 12, 3);
        }
      };

      drawSail(-34, -62, -26, 26, "rgba(226,204,166,0.9)", "rgba(150,126,96,0.38)");
      drawSail(2, -84, -44, 34, "rgba(248,228,188,0.95)", "rgba(172,140,104,0.34)", true);
      drawSail(2, -40, -10, 38, "rgba(232,208,168,0.9)", "rgba(156,128,96,0.38)");
      drawSail(36, -54, -22, 24, "rgba(222,198,158,0.88)", "rgba(146,122,94,0.4)");

      // 旗帜飘扬
      gCtx.beginPath();
      gCtx.moveTo(2, -96);
      gCtx.quadraticCurveTo(-10, -101 + Math.sin(time * 5) * 2.5, -22, -95 + Math.cos(time * 4.5) * 2);
      gCtx.lineTo(2, -90);
      gCtx.closePath();
      gCtx.fillStyle = "rgba(214,154,64,0.88)";
      gCtx.fill();

      // 船体剪影 + 船舷金线装饰
      gCtx.beginPath();
      gCtx.moveTo(-54, 4);
      gCtx.lineTo(-48, -6);
      gCtx.lineTo(-22, 0);
      gCtx.lineTo(36, 2);
      gCtx.lineTo(58, -4);
      gCtx.lineTo(50, 22);
      gCtx.lineTo(-42, 24);
      gCtx.closePath();
      gCtx.fillStyle = "#162033";
      gCtx.fill();
      gCtx.strokeStyle = "rgba(232,192,107,0.52)";
      gCtx.lineWidth = 1.2;
      gCtx.stroke();
      gCtx.beginPath();
      gCtx.moveTo(-47, 1);
      gCtx.lineTo(48, 4);
      gCtx.strokeStyle = "rgba(214,174,96,0.42)";
      gCtx.lineWidth = 1;
      gCtx.stroke();

      // 船尾灯笼微光（轻量半透明同心晕，避免每帧分配径向渐变）
      gCtx.fillStyle = "rgba(255,198,98,0.16)";
      gCtx.beginPath();
      gCtx.arc(-37, 6, 16, 0, Math.PI * 2);
      gCtx.fill();
      gCtx.fillStyle = "rgba(255,208,118,0.34)";
      gCtx.beginPath();
      gCtx.arc(-37, 6, 7, 0, Math.PI * 2);
      gCtx.fill();
      gCtx.fillStyle = `rgba(255,220,140,${(0.68 + Math.sin(time * 4) * 0.2).toFixed(2)})`;
      for (let lx = -43; lx <= -31; lx += 6) {
        gCtx.fillRect(lx, 4, 3, 4);
      }

      gCtx.restore();
    };

    const startTs = performance.now();
    const renderFrame = (now: number) => {
      rafId = 0;
      if (!ctx || !backdrop.isConnected || settled || backdrop.classList.contains("dimmed")) return;
      const t = (now - startTs) * 0.001;
      const horizonY = ch * 0.56;
      const sunX = cw * 0.72;

      // 1-4. 直接拷贝预烘焙海天+海图+金晖+经纬底图
      ctx.drawImage(bgCanvas, 0, 0, cw, ch);

      // 5. 闪烁星辰
      for (const s of stars) {
        const a = 0.2 + 0.55 * (0.5 + 0.5 * Math.sin(t * s.speed + s.phase));
        ctx.fillStyle = `rgba(255,238,196,${a.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(s.x * cw, s.y * horizonY * 0.92, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // 6. 远景小帆船剪影 + 前景双桅旗舰
      const farX = ((cw * 0.44 - t * 9) % (cw + 160) + (cw + 160)) % (cw + 160) - 80;
      const farY = horizonY + 8 + Math.sin(t * 1.1) * 2.5;
      drawGalleon(ctx, farX, farY, 0.52, Math.sin(t * 1.2) * 0.025, t + 2.1, 0.65);

      const heroShipX = cw * 0.72 + Math.sin(t * 0.25) * 18;
      const heroShipY = horizonY + 22 + Math.sin(t * 1.45) * 5.0;
      drawGalleon(ctx, heroShipX, heroShipY, 1.48, Math.sin(t * 1.45 - 0.6) * 0.032, t, 0.96);

      // 7. 5 层波浪与海面金光碎影
      const waveLayers = [
        { y: horizonY + 2, amp: 4, freq: 0.012, speed: 0.9, col: "rgba(18,44,76,0.72)" },
        { y: horizonY + 26, amp: 6, freq: 0.010, speed: 1.35, col: "rgba(13,34,62,0.82)" },
        { y: horizonY + 58, amp: 9, freq: 0.008, speed: 1.75, col: "rgba(10,27,51,0.88)" },
        { y: horizonY + 98, amp: 12, freq: 0.007, speed: 2.1, col: "rgba(7,19,38,0.92)" },
        { y: horizonY + 148, amp: 15, freq: 0.006, speed: 2.45, col: "rgba(4,12,25,0.96)" },
      ];
      for (let li = 0; li < waveLayers.length; li++) {
        const wl = waveLayers[li];
        ctx.beginPath();
        ctx.moveTo(0, ch);
        for (let x = 0; x <= cw + 24; x += 24) {
          const wy = wl.y + Math.sin(x * wl.freq + t * wl.speed + li * 1.3) * wl.amp;
          ctx.lineTo(x, wy);
        }
        ctx.lineTo(cw, ch);
        ctx.closePath();
        ctx.fillStyle = wl.col;
        ctx.fill();
      }

      // 海面碎金倒影
      for (let i = 0; i < 22; i++) {
        const ry = horizonY + 8 + i * ((ch - horizonY) / 24);
        const rw = 26 + Math.sin(t * 2.8 + i * 0.9) * 18 + i * 2.2;
        const rx = sunX + Math.sin(t * 1.6 + i * 1.7) * (10 + i * 1.6) - rw * 0.5;
        ctx.fillStyle = `rgba(255,212,130,${Math.max(0.03, 0.22 - i * 0.008).toFixed(3)})`;
        ctx.fillRect(rx, ry, rw, 2);
      }

      // 8. 漂浮金色微尘
      for (const e of embers) {
        const px = (((e.x + t * e.vx) % 1) + 1) % 1;
        const py = (((e.y + t * e.vy) % 1) + 1) % 1;
        const ea = 0.18 + 0.35 * (0.5 + 0.5 * Math.sin(t * 2.2 + e.phase));
        ctx.fillStyle = `rgba(255,216,128,${ea.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(px * cw, py * ch, e.r, 0, Math.PI * 2);
        ctx.fill();
      }

      rafId = requestAnimationFrame(renderFrame);
    };

    startRenderLoop = () => {
      if (!rafId) rafId = requestAnimationFrame(renderFrame);
    };
    resizeCanvas();
    window.addEventListener("resize", resizeCanvas);
    startRenderLoop();

    document.body.dataset.uw2Modal = "open";
    document.body.dataset.uw2TitleActive = "1";
    document.body.appendChild(backdrop);
    window.addEventListener("keydown", onKey, true);
  });
}
