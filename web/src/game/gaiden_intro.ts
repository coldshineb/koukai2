// game/gaiden_intro.ts — 外传独立开场视频 (open.webm) 与米兰达/萨尔瓦多实机海上自动航行序章演出
import { hasDom } from "../ui/modals.ts";
import { loadPortAssets } from "../scenes/port.js";

const DIR8_DX = [0, 1, 1, 1, 0, -1, -1, -1] as const;
const DIR8_DY = [-1, -1, 0, 1, 1, 1, 0, -1] as const;

export interface IntroDialogLine {
  speaker: string;
  portrait: number;
  text: string;
}

export interface SeaWaypointPos {
  x: number;
  y: number;
  dir: number;
}

/** 纯函数: 按外传 1/8 格步进表 [dir8, steps][] 计算航迹终点 (供单元测试与动画插值共用) */
export function simulateWaypointLeg(
  startX: number,
  startY: number,
  leg: ReadonlyArray<readonly [number, number]>,
  unitScale = 1 / 8,
): SeaWaypointPos {
  let x = startX;
  let y = startY;
  let dir = 0;
  for (const [d, steps] of leg) {
    dir = d & 7;
    x += DIR8_DX[dir] * steps * unitScale;
    y += DIR8_DY[dir] * steps * unitScale;
  }
  return { x, y, dir };
}

/** 播放外传独立开场视频 (web/assets/gaiden/video/open.webm) */
export async function playGaidenOpenVideo(ctx: any): Promise<void> {
  if (!hasDom()) return;
  const host = document.getElementById("uw2-overlay") ?? document.body;
  const src = `${ctx.ASSETS.replace(/\/+$/, "")}/gaiden/video/open.webm`;

  const prevPaused = Boolean(ctx.bgm?.paused);
  ctx.bgm?.stop?.();

  await new Promise<void>(resolve => {
    let settled = false;
    const wrap = document.createElement("div");
    wrap.className = "uw2-gaiden-video-overlay";
    wrap.style.cssText = [
      "position:fixed",
      "inset:0",
      "z-index:9999",
      "background:#050810",
      "display:flex",
      "align-items:center",
      "justify-content:center",
      "flex-direction:column",
    ].join(";");

    const video = document.createElement("video");
    video.src = src;
    video.autoplay = true;
    video.playsInline = true;
    video.controls = false;
    video.style.cssText = "width:100%;height:100%;max-width:1280px;max-height:720px;object-fit:contain;background:#000;";

    const skipBtn = document.createElement("button");
    skipBtn.type = "button";
    skipBtn.className = "uw2-btn uw2-gaiden-skip-btn";
    skipBtn.textContent = "跳过动画 [Esc]";
    skipBtn.style.cssText = [
      "position:fixed",
      "top:18px",
      "right:22px",
      "z-index:10001",
      "padding:8px 18px",
      "background:rgba(16,22,36,0.85)",
      "color:#f3e2b7",
      "border:1px solid rgba(212,175,95,0.7)",
      "border-radius:8px",
      "font-size:14px",
      "cursor:pointer",
    ].join(";");

    const finish = () => {
      if (settled) return;
      settled = true;
      window.removeEventListener("keydown", onKey, true);
      try {
        video.pause();
        video.removeAttribute("src");
        video.load();
      } catch { /* ignore */ }
      wrap.remove();
      resolve();
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === " " || e.key === "Enter") {
        e.preventDefault();
        e.stopImmediatePropagation();
        finish();
      }
    };

    skipBtn.addEventListener("click", finish);
    video.addEventListener("ended", finish);
    video.addEventListener("error", finish);
    window.addEventListener("keydown", onKey, true);

    wrap.append(video, skipBtn);
    host.appendChild(wrap);
    void video.play().catch(() => {
      // 浏览器自动播放限制时改为静音重试, 保证画面继续播放
      video.muted = true;
      void video.play().catch(() => {});
    });
  });

  if (!prevPaused) {
    ctx.bgm?.playSong?.(3);
  }
}

interface CutsceneShip {
  x: number;
  y: number;
  dir: number;
  isHero: boolean;
}

/** 使用真实 worldmap + seachip + sea_ships 在全屏画布渲染 60fps 地中海实机自动航行过场 */
class LiveSeaCutsceneStage {
  readonly canvas: HTMLCanvasElement;
  readonly g2d: CanvasRenderingContext2D;
  readonly ctx: any;
  readonly worldmap: Uint8Array | null;
  readonly tilePx = 32;
  private animPhase = 0;

  constructor(ctx: any) {
    this.ctx = ctx;
    this.worldmap = ctx.portAssets?.worldmap ?? null;
    this.canvas = document.createElement("canvas");
    this.canvas.width = 1280;
    this.canvas.height = 720;
    this.canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;";
    this.g2d = this.canvas.getContext("2d")!;
  }

  private seaTileAt(wx: number, wy: number): number {
    if (!this.worldmap) return 0x41;
    const x = ((wx % 2160) + 2160) % 2160;
    const y = Math.max(0, Math.min(1079, wy));
    return this.worldmap[y * 2160 + x] ?? 0x41;
  }

  render(camCenterX: number, camCenterY: number, ships: CutsceneShip[], tSec: number): void {
    const g = this.g2d;
    const vw = this.canvas.width;
    const vh = this.canvas.height;
    const T = this.tilePx;
    const art = this.ctx.art;

    g.fillStyle = "#0b2a52";
    g.fillRect(0, 0, vw, vh);

    const viewCols = Math.ceil(vw / T) + 2;
    const viewRows = Math.ceil(vh / T) + 2;
    const camX = camCenterX - viewCols / 2 + 1;
    const camY = camCenterY - viewRows / 2 + 1;
    const baseWX = Math.floor(camX);
    const baseWY = Math.floor(camY);
    const offX = (camX - baseWX) * T;
    const offY = (camY - baseWY) * T;

    const seaMeta = art?.sheet?.("seachip");
    const seaUrl = art?.hdSheetUrl?.("seachip") ?? art?.sheetUrl?.("seachip");
    const seaImg = seaUrl ? art.getImage(seaUrl) : null;

    g.imageSmoothingEnabled = false;
    if (seaMeta && seaImg && seaImg.complete && (seaImg.naturalWidth || seaImg.width)) {
      const nw = seaImg.naturalWidth || seaImg.width;
      const nh = seaImg.naturalHeight || seaImg.height;
      const tw = nw / seaMeta.cols;
      const th = nh / seaMeta.rows;
      for (let r = 0; r < viewRows; r++) {
        const wy = baseWY + r;
        const dy = Math.round(r * T - offY);
        for (let c = 0; c < viewCols; c++) {
          const tid = this.seaTileAt(baseWX + c, wy);
          const col = tid % seaMeta.cols;
          const row = Math.floor(tid / seaMeta.cols);
          g.drawImage(seaImg, col * tw, row * th, tw, th, Math.round(c * T - offX), dy, T, T);
        }
      }
    } else {
      // 回退: 简明蓝海与陆地色块
      for (let r = 0; r < viewRows; r++) {
        const wy = baseWY + r;
        const dy = Math.round(r * T - offY);
        for (let c = 0; c < viewCols; c++) {
          const tid = this.seaTileAt(baseWX + c, wy);
          g.fillStyle = tid < 0x40 || (tid >= 0x74 && tid <= 0x7f) ? "#4f7a44" : "#124278";
          g.fillRect(Math.round(c * T - offX), dy, T, T);
        }
      }
    }

    // 柔和海面反光波纹
    g.save();
    g.fillStyle = "rgba(255,244,210,0.08)";
    for (let i = 0; i < 18; i++) {
      const rx = ((i * 197 + tSec * 38) % (vw + 120)) - 60;
      const ry = (i * 89) % vh;
      g.fillRect(rx, ry, 42, 2);
    }
    g.restore();

    // 绘制船只精灵 (优先用 sea_ships 图集)
    const shipMeta = art?.sheet?.("sea_ships");
    const shipUrl = art?.hdSheetUrl?.("sea_ships") ?? art?.sheetUrl?.("sea_ships");
    const shipImg = shipUrl ? art.getImage(shipUrl) : null;
    this.animPhase = Math.floor(tSec * 4) & 1;

    for (const s of ships) {
      const sx = Math.round((s.x - camX) * T);
      const sy = Math.round((s.y - camY) * T);
      // 船尾白浪尾迹
      g.save();
      g.fillStyle = "rgba(235, 248, 255, 0.45)";
      const wakeX = sx - DIR8_DX[s.dir & 7] * 18;
      const wakeY = sy - DIR8_DY[s.dir & 7] * 18;
      g.beginPath();
      g.ellipse(wakeX, wakeY + 12, 14, 6, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();

      if (shipMeta && shipImg && shipImg.complete && (shipImg.naturalWidth || shipImg.width)) {
        const nw = shipImg.naturalWidth || shipImg.width;
        const nh = shipImg.naturalHeight || shipImg.height;
        const tw = nw / shipMeta.cols;
        const th = nh / shipMeta.rows;
        const baseIdx = s.isHero ? 0 : 16;
        const idx = (baseIdx + ((s.dir & 7) * 2) + this.animPhase) % shipMeta.count;
        const col = idx % shipMeta.cols;
        const row = Math.floor(idx / shipMeta.cols);
        const sw = T * 2.2;
        const sh = T * 2.2;
        g.drawImage(shipImg, col * tw, row * th, tw, th, Math.round(sx - sw / 2), Math.round(sy - sh / 2), sw, sh);
      } else {
        g.fillStyle = s.isHero ? "#f5d77f" : "#d95b5b";
        g.beginPath();
        g.arc(sx, sy, 12, 0, Math.PI * 2);
        g.fill();
      }
    }
  }
}

/** 运行外传主角开局序章演出 (含米兰达实机自动航行入热那亚 / 萨尔瓦多地中海追击商船) */
export async function runGaidenHeroIntro(ctx: any, heroId: number): Promise<void> {
  if (!hasDom()) return;
  const introData = ctx.gaidenAssets?.introData;
  if (!introData) return;
  if (!ctx.portAssets) {
    try {
      ctx.portAssets = await loadPortAssets(ctx);
    } catch { /* fallback colors */ }
  }

  const host = document.getElementById("uw2-overlay") ?? document.body;
  let skipped = false;
  let cancelWait: (() => void) | null = null;

  const root = document.createElement("div");
  root.className = "uw2-gaiden-intro-overlay";
  root.style.cssText = [
    "position:fixed",
    "inset:0",
    "z-index:9500",
    "background:#08101e",
    "display:flex",
    "align-items:center",
    "justify-content:center",
    "overflow:hidden",
  ].join(";");

  const bgLayer = document.createElement("div");
  bgLayer.style.cssText = "position:absolute;inset:0;display:flex;align-items:center;justify-content:center;";

  const titleBanner = document.createElement("div");
  titleBanner.style.cssText = [
    "position:relative",
    "z-index:20",
    "text-align:center",
    "color:#f6e6be",
    "font-size:32px",
    "font-weight:700",
    "letter-spacing:4px",
    "text-shadow:0 4px 18px rgba(0,0,0,0.85)",
    "white-space:pre-line",
    "display:none",
  ].join(";");

  const dialogCard = document.createElement("div");
  dialogCard.className = "uw2-card uw2-scenario-card";
  dialogCard.style.cssText = [
    "position:absolute",
    "left:50%",
    "bottom:30px",
    "transform:translateX(-50%)",
    "width:min(760px,92vw)",
    "z-index:30",
    "display:none",
  ].join(";");

  const portraitImg = document.createElement("img");
  portraitImg.className = "uw2-portrait-canvas";
  portraitImg.alt = "";
  portraitImg.style.display = "none";

  const dialogBody = document.createElement("div");
  dialogBody.className = "uw2-scenario-body";
  const speakerEl = document.createElement("div");
  speakerEl.style.cssText = "font-size:13px;font-weight:800;color:#9b4a16;margin-bottom:4px;letter-spacing:1px;";
  const textEl = document.createElement("div");
  textEl.className = "uw2-dialog-text";
  const nextEl = document.createElement("div");
  nextEl.className = "uw2-dialog-next";
  nextEl.textContent = "▼";
  dialogBody.append(speakerEl, textEl);
  dialogCard.append(portraitImg, dialogBody, nextEl);

  const skipBtn = document.createElement("button");
  skipBtn.type = "button";
  skipBtn.className = "uw2-btn uw2-gaiden-intro-skip";
  skipBtn.textContent = "跳过序章 [Esc]";
  skipBtn.style.cssText = [
    "position:fixed",
    "top:18px",
    "right:22px",
    "z-index:9600",
    "padding:8px 18px",
    "background:rgba(16,22,36,0.86)",
    "color:#f3e2b7",
    "border:1px solid rgba(212,175,95,0.7)",
    "border-radius:8px",
    "font-size:14px",
    "cursor:pointer",
  ].join(";");

  const triggerSkip = () => {
    skipped = true;
    cancelWait?.();
  };
  skipBtn.addEventListener("click", triggerSkip);

  const onGlobalKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopImmediatePropagation();
      triggerSkip();
    }
  };
  window.addEventListener("keydown", onGlobalKey, true);

  root.append(bgLayer, titleBanner, dialogCard, skipBtn);
  host.appendChild(root);

  const waitAdvance = () => new Promise<void>(resolve => {
    if (skipped) { resolve(); return; }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      cancelWait = null;
      window.removeEventListener("keydown", onKey, true);
      root.removeEventListener("click", onClick);
      resolve();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        e.stopImmediatePropagation();
        finish();
      }
    };
    const onClick = (e: MouseEvent) => {
      if (e.target === skipBtn) return;
      finish();
    };
    cancelWait = finish;
    window.addEventListener("keydown", onKey, true);
    root.addEventListener("click", onClick);
  });

  const waitMs = (ms: number) => new Promise<void>(resolve => {
    if (skipped) { resolve(); return; }
    const timer = setTimeout(() => { cancelWait = null; resolve(); }, ms);
    cancelWait = () => { clearTimeout(timer); cancelWait = null; resolve(); };
  });

  const showTitleCard = async (lines: string | string[], ms = 2200) => {
    if (skipped) return;
    dialogCard.style.display = "none";
    titleBanner.textContent = Array.isArray(lines) ? lines.join("\n") : lines;
    titleBanner.style.display = "block";
    await waitMs(ms);
    titleBanner.style.display = "none";
  };

  const setStaticBackdrop = (artUrl: string | null) => {
    bgLayer.innerHTML = "";
    if (!artUrl) return;
    const img = document.createElement("img");
    img.src = artUrl;
    img.alt = "";
    img.style.cssText = "max-width:720px;max-height:460px;width:auto;height:auto;border-radius:12px;border:2px solid rgba(212,175,95,0.55);box-shadow:0 20px 60px rgba(0,0,0,0.75);image-rendering:pixelated;";
    bgLayer.appendChild(img);
  };

  const playDialogList = async (list: IntroDialogLine[]) => {
    for (const line of list) {
      if (skipped) return;
      dialogCard.style.display = "flex";
      speakerEl.textContent = line.speaker || "";
      textEl.textContent = line.text || "";
      if (line.portrait >= 0 && ctx.art?.portraitUrl) {
        const u = ctx.art.portraitUrl(line.portrait);
        if (u) {
          portraitImg.src = u;
          portraitImg.style.display = "block";
        } else {
          portraitImg.style.display = "none";
        }
      } else {
        portraitImg.style.display = "none";
      }
      await waitAdvance();
    }
    dialogCard.style.display = "none";
  };

  const playSeaLeg = async (
    stage: LiveSeaCutsceneStage,
    ship: CutsceneShip,
    leg: ReadonlyArray<readonly [number, number]>,
    targetShip?: CutsceneShip & { dx: number; dy: number },
    stepMs = 34,
  ) => {
    if (skipped) return;
    const flatDirs: number[] = [];
    for (const [d, cnt] of leg) {
      for (let i = 0; i < cnt; i++) flatDirs.push(d & 7);
    }
    const totalMs = Math.max(400, flatDirs.length * stepMs);
    const startX = ship.x;
    const startY = ship.y;
    const tStartX = targetShip?.x ?? 0;
    const tStartY = targetShip?.y ?? 0;

    // 预计算每个子步的累计坐标
    const xs = new Float32Array(flatDirs.length + 1);
    const ys = new Float32Array(flatDirs.length + 1);
    xs[0] = startX;
    ys[0] = startY;
    for (let i = 0; i < flatDirs.length; i++) {
      xs[i + 1] = xs[i] + DIR8_DX[flatDirs[i]] / 8;
      ys[i + 1] = ys[i] + DIR8_DY[flatDirs[i]] / 8;
    }

    await new Promise<void>(resolve => {
      let rafId = 0;
      const t0 = performance.now();
      const finish = () => {
        if (rafId) cancelAnimationFrame(rafId);
        cancelWait = null;
        ship.x = xs[flatDirs.length];
        ship.y = ys[flatDirs.length];
        if (flatDirs.length) ship.dir = flatDirs[flatDirs.length - 1];
        resolve();
      };
      cancelWait = finish;

      const tick = (now: number) => {
        if (skipped) { finish(); return; }
        const elapsed = now - t0;
        const frac = Math.min(1, elapsed / totalMs);
        const fIdx = frac * flatDirs.length;
        const lo = Math.min(flatDirs.length, Math.floor(fIdx));
        const hi = Math.min(flatDirs.length, lo + 1);
        const sub = fIdx - lo;
        ship.x = xs[lo] + (xs[hi] - xs[lo]) * sub;
        ship.y = ys[lo] + (ys[hi] - ys[lo]) * sub;
        if (lo < flatDirs.length) ship.dir = flatDirs[lo];

        const ships: CutsceneShip[] = [ship];
        if (targetShip) {
          targetShip.x = tStartX + targetShip.dx * frac * 0.7;
          targetShip.y = tStartY + targetShip.dy * frac * 0.7;
          ships.push(targetShip);
        }
        stage.render(ship.x, ship.y, ships, elapsed * 0.001);
        if (frac >= 1) { finish(); return; }
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    });
  };

  try {
    if (heroId === 0 && introData.miranda) {
      const md = introData.miranda;
      // 第一幕: 1522 热那亚 · 贝尔蒂家 (与皮耶德初遇)
      ctx.bgm?.playGaidenSong?.(1);
      await showTitleCard([md.act1Title, "", ...(md.act1Prologue ?? [])], 2600);
      setStaticBackdrop(ctx.art?.buildingUrl?.(7) ?? null);
      await playDialogList(md.act1Dialog ?? []);

      // 第二幕: 3年后 · 热那亚海上实机 60fps 自动航行
      if (!skipped) {
        bgLayer.innerHTML = "";
        await showTitleCard(md.act2Title ?? ["3年后", "热那亚海上"], 1800);
        const stage = new LiveSeaCutsceneStage(ctx);
        bgLayer.appendChild(stage.canvas);
        const ship: CutsceneShip = {
          x: md.seaStart?.x ?? 200,
          y: md.seaStart?.y ?? 350,
          dir: md.seaStart?.dir ?? 2,
          isHero: true,
        };
        await playSeaLeg(stage, ship, md.leg1 ?? [], undefined, 26);
        if (!skipped) {
          stage.render(ship.x, ship.y, [ship], 0);
          await playDialogList(md.midSeaDialog ?? []);
        }
        await playSeaLeg(stage, ship, md.leg2 ?? [], undefined, 26);
      }

      // 第三幕: 热那亚广场
      if (!skipped) {
        setStaticBackdrop(ctx.art?.buildingUrl?.(0) ?? null);
        await showTitleCard(md.act3Title ?? "热那亚港", 1200);
        await playDialogList(md.act3Dialog ?? []);
      }
    } else if (heroId === 1 && introData.salvador) {
      const sd = introData.salvador;
      // 第一幕: 萨尔瓦多童年往事
      ctx.bgm?.playGaidenSong?.(13);
      setStaticBackdrop(ctx.art?.buildingUrl?.(7) ?? null);
      await playDialogList(sd.act1Dialog ?? []);

      // 第二幕: 1525 地中海双船追击实机过场
      if (!skipped) {
        ctx.bgm?.playGaidenSong?.(sd.seaBgm ?? 2);
        bgLayer.innerHTML = "";
        await showTitleCard(sd.act2Title ?? "1525年  地中海", 1800);
        const stage = new LiveSeaCutsceneStage(ctx);
        bgLayer.appendChild(stage.canvas);
        const playerShip: CutsceneShip = {
          x: sd.playerStart?.x ?? 200,
          y: sd.playerStart?.y ?? 374,
          dir: sd.playerStart?.dir ?? 6,
          isHero: true,
        };
        const targetShip = {
          x: sd.targetStart?.x ?? 176,
          y: sd.targetStart?.y ?? 367,
          dir: sd.targetStart?.dir ?? 1,
          dx: sd.targetStart?.dx ?? 4,
          dy: sd.targetStart?.dy ?? -4,
          isHero: false,
        };
        await playSeaLeg(stage, playerShip, sd.chasePath ?? [], targetShip, 22);
        if (!skipped) {
          stage.render(playerShip.x, playerShip.y, [playerShip, targetShip], 0);
          await playDialogList(sd.boardDialog ?? []);
        }
        if (!skipped) {
          await showTitleCard("甲板白刃战 · 萨尔瓦多获胜！", 1200);
          await playDialogList(sd.postDuelDialog ?? []);
          await playDialogList(sd.yorkDialog ?? []);
        }
      }
    }
  } finally {
    window.removeEventListener("keydown", onGlobalKey, true);
    root.remove();
  }
}
