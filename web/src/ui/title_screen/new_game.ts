// ui/title_screen/new_game.ts — 新游戏主人公选择
import { createDomModal } from "../modal_base/modal.ts";
import { titleEntryLocked, subscribeTitleEntryLock } from "./menu.ts";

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
