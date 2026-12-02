// game/gaiden_ending.ts — 外传通关结局 (米兰达书信 / 萨尔瓦多休达酒馆) 与 6 种 Bad Ending 演出
import { hasDom } from "../ui/modals.ts";
import { decodeCleanCstr, toSimp } from "../ui/text_util.ts";

/** 格式化外传结局文本模板中的 %w (年/月/日) 与 %s (名/姓) */
export function formatGaidenEndingText(
  template: string,
  year: number,
  month: number,
  day: number,
  given: string,
  family: string,
): string {
  const wVals = [year, month, day];
  let wi = 0;
  let si = 0;
  return (template ?? "")
    .replace(/%w/g, () => String(wVals[wi++] ?? 0))
    .replace(/%s/g, () => (si++ % 2 === 0 ? given : family));
}

function getHeroNamePair(ctx: any, heroId: number): { given: string; family: string } {
  const m = ctx.state?.model;
  if (m && ctx.codec) {
    const p = m.heroPerson();
    const given = toSimp(decodeCleanCstr(ctx.codec, p.givenNameBytes)) || (heroId === 0 ? "米兰达" : "萨尔瓦多");
    const family = toSimp(decodeCleanCstr(ctx.codec, p.familyNameBytes)) || (heroId === 0 ? "贝尔蒂" : "雷斯");
    return { given, family };
  }
  return heroId === 0 ? { given: "米兰达", family: "贝尔蒂" } : { given: "萨尔瓦多", family: "雷斯" };
}

/** 播放外传胜利结局或 Bad Ending */
export async function runGaidenEnding(
  ctx: any,
  code: number | string,
  heroId = ctx.state?.model?.globals?.hero ?? 0,
): Promise<void> {
  if (!hasDom()) return;
  const ed = ctx.gaidenAssets?.endingData;
  const host = document.getElementById("uw2-overlay") ?? document.body;
  const { given, family } = getHeroNamePair(ctx, heroId);
  const rt = ctx.rt ?? { year: 24, month: 4, day: 8 };
  const year = 1500 + (rt.year & 0xff);
  const month = rt.month & 0xff;
  const day = rt.day & 0xff;

  const isVictory = code === 1 || code === 2;
  ctx.bgm?.playGaidenSong?.(isVictory ? 11 : 12);

  const root = document.createElement("div");
  root.className = "uw2-gaiden-ending-overlay";
  root.style.cssText = [
    "position:fixed",
    "inset:0",
    "z-index:9700",
    "background:#050811",
    "display:flex",
    "flex-direction:column",
    "align-items:center",
    "justify-content:center",
    "overflow:hidden",
    "color:#f6e7c4",
  ].join(";");

  const bgImg = document.createElement("img");
  bgImg.alt = "";
  bgImg.style.cssText = "position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0.45;filter:saturate(0.95);pointer-events:none;";
  const cliffUrl = ctx.art?.backgroundUrl?.("ending_cliff");
  if (cliffUrl) bgImg.src = cliffUrl;

  const stage = document.createElement("div");
  stage.style.cssText = "position:relative;z-index:10;width:min(760px,92vw);display:flex;flex-direction:column;align-items:center;gap:18px;";

  root.append(bgImg, stage);
  host.appendChild(root);

  const waitContinue = (label = "继续") => new Promise<void>(resolve => {
    let done = false;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "uw2-btn uw2-btn-primary";
    btn.style.cssText = "padding:9px 28px;margin-top:8px;";
    btn.textContent = label;
    const finish = () => {
      if (done) return;
      done = true;
      window.removeEventListener("keydown", onKey, true);
      btn.remove();
      resolve();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " " || e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        finish();
      }
    };
    btn.addEventListener("click", finish);
    window.addEventListener("keydown", onKey, true);
    stage.appendChild(btn);
    btn.focus();
  });

  const showDialogLine = async (speaker: string, portrait: number, text: string) => {
    stage.innerHTML = "";
    const card = document.createElement("div");
    card.className = "uw2-card uw2-scenario-card";
    card.style.cssText = "position:relative;width:100%;display:flex;align-items:flex-start;gap:16px;";
    const pUrl = portrait >= 0 ? ctx.art?.portraitUrl?.(portrait) : null;
    if (pUrl) {
      const img = document.createElement("img");
      img.className = "uw2-portrait-canvas";
      img.src = pUrl;
      card.appendChild(img);
    }
    const body = document.createElement("div");
    body.className = "uw2-scenario-body";
    const sp = document.createElement("div");
    sp.style.cssText = "font-size:13px;font-weight:800;color:#9b4a16;margin-bottom:4px;";
    sp.textContent = speaker;
    const tx = document.createElement("div");
    tx.className = "uw2-dialog-text";
    tx.textContent = text;
    body.append(sp, tx);
    card.appendChild(body);
    stage.appendChild(card);
    await waitContinue("下一页 ▼");
  };

  try {
    if (!isVictory) {
      const badMap = ed?.badEndings ?? {};
      const badKey = typeof code === "string" && badMap[code] ? code : "defeat";
      const raw = badMap[badKey] ?? "%w年%w月%w日，%s·%s的航程就此画上了句号。";
      const formatted = formatGaidenEndingText(raw, year, month, day, given, family);
      bgImg.style.opacity = "0.22";
      stage.innerHTML =
        `<div style="font-size:26px;font-weight:800;letter-spacing:4px;color:#e5b869;">航海终结</div>` +
        `<div class="uw2-card" style="padding:26px 32px;font-size:18px;line-height:1.9;white-space:pre-line;text-align:center;color:var(--uw2-ink);width:100%;">${formatted}</div>`;
      await waitContinue("返回主标题");
      return;
    }

    if (code === 1 && ed?.miranda) {
      // 米兰达通关结局: 热那亚之家对话 -> 41行书信卷轴 -> "我！！" -> FIN
      const md = ed.miranda;
      for (const line of md.introDialog ?? []) {
        await showDialogLine(line.speaker, line.portrait, line.text.replace(/%s/g, given));
      }
      stage.innerHTML = "";
      const letterCard = document.createElement("div");
      letterCard.className = "uw2-card";
      letterCard.style.cssText = "width:100%;max-height:66vh;overflow-y:auto;padding:26px 36px;color:var(--uw2-ink);line-height:1.9;font-size:16px;text-align:center;";
      const heading = document.createElement("div");
      heading.style.cssText = "font-size:20px;font-weight:800;color:#8c4b14;margin-bottom:14px;letter-spacing:2px;";
      heading.textContent = `${given}·${family} 的来信`;
      const body = document.createElement("div");
      body.style.whiteSpace = "pre-line";
      body.textContent = (md.letterLines ?? []).join("\n");
      const punch = document.createElement("div");
      punch.style.cssText = "font-size:28px;font-weight:900;color:#a0261c;margin-top:14px;letter-spacing:4px;";
      punch.textContent = md.punchline ?? "我！！";
      letterCard.append(heading, body, punch);
      stage.appendChild(letterCard);
      await waitContinue("尾声");
    } else if (code === 2 && ed?.salvador) {
      // 萨尔瓦多通关结局: 休达酒馆 (安娜与吕蓓卡对话)
      const sd = ed.salvador;
      for (const line of sd.dialog ?? []) {
        const txt = formatGaidenEndingText(line.text, year, month, day, given, family);
        await showDialogLine(line.speaker, line.portrait, txt);
      }
    }

    // 终幕徽章画面 (end_logo.png)
    stage.innerHTML = "";
    const logoUrl = ctx.art?.backgroundUrl?.("end_logo");
    if (logoUrl) {
      const logo = document.createElement("img");
      logo.src = logoUrl;
      logo.alt = "Uncharted Waters Gaiden FIN";
      logo.style.cssText = "max-width:520px;width:80%;border-radius:10px;box-shadow:0 18px 50px rgba(0,0,0,0.8);image-rendering:pixelated;";
      stage.appendChild(logo);
    }
    const fin = document.createElement("div");
    fin.style.cssText = "font-size:22px;font-weight:800;letter-spacing:5px;color:#f5dc9f;text-shadow:0 3px 12px rgba(0,0,0,0.9);";
    fin.textContent = `大航海时代外传 · ${given}·${family}篇 完`;
    stage.appendChild(fin);
    await waitContinue("返回主标题");
  } finally {
    root.remove();
  }
}
