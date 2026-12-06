// ui/modern/hd_opening_player.ts — 忠实还原原版 OPEN.EXE 12 幕分镜、矢量 SVG 字标、8 芒角标星光、宽银幕刚性平移与 GPU 直出 V2V 播放

type CaptionAlign = "left" | "right" | "bottom";
type CaptionTheme = "dark" | "white";
type CaptionPos = "upper" | "mid";

interface OpeningSceneSpec {
  id: string;
  duration: number;
  pano?: string;
  video?: string;
  videoStart?: number;
  videoDur?: number;
  endImg?: string;
  capStart?: number;
  capEnd?: number;
  capPos?: CaptionPos;
  title?: string;
  body?: string;
  align?: CaptionAlign;
}

const W = 1280;
const H = 720;
const CINEMA_Y = 160;
const CINEMA_H = 400;

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = clamp((x - e0) / Math.max(1e-5, e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
const easeOutCubic = (t: number): number => 1 - Math.pow(1 - clamp(t, 0, 1), 3);

function loadImg(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => resolve(null);
    im.src = url;
  });
}

function buildScenes(): OpeningSceneSpec[] {
  return [
    { id: "s0", duration: 11.94 },
    { id: "s1", duration: 12.9 },
    {
      id: "s2",
      duration: 21.82,
      pano: "s02_fleet_pano.webp",
      align: "bottom",
      body: "由此开始充满光荣与梦想、跨越欧洲海域的冒险时代。",
    },
    {
      id: "s3",
      duration: 9.5,
      video: "s03_otto.mp4",
      videoStart: 0.35,
      videoDur: 7.0,
      endImg: "s03_end.webp",
      capStart: 5.0,
      capEnd: 8.75,
      capPos: "upper",
      align: "right",
      title: "奥托·斯宾诺拉",
      body: "２５岁，英帝国皇家骑士，\n他将为国王亨利８世执行一项秘密行动，\n仅凭几支海盗船向所有西班牙舰队挑战，\n并将其击败。",
    },
    {
      id: "s4",
      duration: 10.05,
      video: "s04_catalina.mp4",
      videoStart: 0.35,
      videoDur: 7.0,
      endImg: "s04_end.webp",
      capStart: 5.2,
      capEnd: 9.25,
      capPos: "upper",
      align: "left",
      title: "卡特琳娜·艾兰茨",
      body: "迷人的红发女郎，\n１８岁就被迫背离祖国西班牙，\n沦为女海盗，只为找出那个葡萄牙人，\n那个杀害她大哥和情郎的凶手。",
    },
    {
      id: "s5",
      duration: 10.53,
      video: "s05_ernst.mp4",
      videoStart: 0.35,
      videoDur: 7.0,
      endImg: "s05_end.webp",
      capStart: 5.4,
      capEnd: 9.75,
      align: "right",
      title: "恩斯特·洛佩斯",
      body: "年仅２３岁的荷兰著名地理学者，\n应好友梅尔卡特邀请，环游世界，\n以求完成一幅精确周详的世界地图。",
    },
    {
      id: "s6",
      duration: 11.79,
      video: "s06_pietro.mp4",
      videoStart: 0.3,
      videoDur: 9.0,
      endImg: "s06_end.webp",
      capStart: 7.1,
      capEnd: 11.0,
      align: "left",
      title: "皮耶德·康迪",
      body: "康迪家族几年前破产，留给３３岁的皮耶德的\n只有一大堆债务，为了还债，他只好奔波各地，\n倒卖珍玩古董了。",
    },
    {
      id: "s7",
      duration: 10.66,
      video: "s07_ali.mp4",
      videoStart: 0.3,
      videoDur: 8.0,
      endImg: "s07_end.webp",
      capStart: 6.0,
      capEnd: 9.85,
      align: "right",
      title: "阿兰·维斯特",
      body: "１９岁，出身贫寒，几年来，\n在土耳其一直致力经商，现在，终于有了自己的货船，\n可以开始国际间贸易，实现自己作亿万富翁的梦想了。",
    },
    {
      id: "s8",
      duration: 9.2,
      video: "s08_barmaids.mp4",
      videoStart: 0.35,
      videoDur: 6.0,
      endImg: "s08_end.webp",
      capStart: 4.4,
      capEnd: 8.4,
      align: "left",
      body: "大航海时代的航海家们少不了这些\n性格迥异、多姿多彩的少女们的帮助。",
    },
    {
      id: "s9",
      duration: 7.55,
      video: "s09_antagonists.mp4",
      videoStart: 0.35,
      videoDur: 4.0,
      endImg: "s09_end.webp",
      capStart: 3.3,
      capEnd: 6.75,
      align: "left",
      body: "司令官艾泽格一直在追捕女海盗卡特琳娜。\n马库斯·马丁内斯企图颠覆葡萄牙王国。",
    },
    {
      id: "s10",
      duration: 13.5,
      video: "s10_joao.mp4",
      videoStart: 0.35,
      videoDur: 8.0,
      endImg: "s10_end.webp",
      capStart: 6.2,
      capEnd: 12.6,
      align: "left",
      title: "约翰·法雷尔",
      body: "１８岁，莱昂·法雷尔王子之子，\n为了葡萄牙的荣誉而远航，试图在环球之旅中\n能发现传说的普莱斯特·约翰王国。",
    },
    {
      id: "s11",
      duration: 22.97,
      pano: "s11_finale_pano.webp",
      align: "bottom",
      body: "为了各自的理想，朝着未知的世界，\n冒险家们启航了。",
    },
  ];
}

export async function playHdOpening(ctx: any): Promise<void> {
  const baseUrl = `${String(ctx.ASSETS || "./assets").replace(/\/+$/, "")}/art/opening_hd/`;
  const scenes = buildScenes();

  const imgKeys = new Set<string>([
    "s01_water.webp",
    "s01_sunset.webp",
    "s00_koei.svg",
    "s00_presents.svg",
    "s00_prod.svg",
    "s00_fromits.svg",
    "s00_rekoeition.svg",
    "s01_title_main.svg",
    "s01_title_ii.svg",
    "s01_title_tm.svg",
  ]);
  for (const s of scenes) {
    if (s.pano) imgKeys.add(s.pano);
    if (s.endImg) imgKeys.add(s.endImg);
  }
  const imgs: Record<string, HTMLImageElement | null> = {};
  const preloadPromise = Promise.all(
    Array.from(imgKeys).map(async (k) => {
      imgs[k] = await loadImg(baseUrl + k);
    }),
  );

  const wrap = document.createElement("div");
  wrap.className = "uw2-hd-opening";

  const stage = document.createElement("div");
  stage.className = "uw2-hd-opening-stage";

  // 全尺寸 GPU 硬件合成直出播放，始终保持 visible 以防 Chromium 挂起解码
  const videoEl = document.createElement("video");
  videoEl.className = "uw2-hd-opening-video";
  videoEl.muted = true;
  videoEl.playsInline = true;
  videoEl.preload = "auto";

  const preVideoEl = document.createElement("video");
  preVideoEl.muted = true;
  preVideoEl.playsInline = true;
  preVideoEl.preload = "auto";
  preVideoEl.style.cssText = "position:absolute;width:1px;height:1px;opacity:0;pointer-events:none;";

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  canvas.className = "uw2-hd-opening-canvas";

  const captionBox = document.createElement("div");
  captionBox.className = "uw2-opening-caption";
  captionBox.style.opacity = "0";

  const captionTitle = document.createElement("div");
  captionTitle.className = "uw2-opening-caption-title";
  const captionRule = document.createElement("div");
  captionRule.className = "uw2-opening-caption-rule";
  const captionBody = document.createElement("div");
  captionBody.className = "uw2-opening-caption-body";
  captionBox.append(captionTitle, captionRule, captionBody);

  const skipBtn = document.createElement("button");
  skipBtn.type = "button";
  skipBtn.className = "uw2-btn uw2-opening-skip-btn";
  skipBtn.textContent = "跳过开场 [Esc]";

  stage.append(videoEl, preVideoEl, canvas, captionBox);
  wrap.append(stage, skipBtn);
  document.body.appendChild(wrap);

  const g = canvas.getContext("2d")!;
  const titleBuf = document.createElement("canvas");
  titleBuf.width = W;
  titleBuf.height = H;
  const tg = titleBuf.getContext("2d")!;

  // 还原 DOS 原版 8 芒锐利蓝白冰晶星光（十字主刺 + 短斜刺 + 电光蓝外晕 + 纯白针尖核）
  const drawSparkleStar = (cx: number, cy: number, r: number, alpha: number) => {
    if (alpha <= 0.01 || r <= 0.5) return;
    g.save();
    g.translate(cx, cy);
    g.globalCompositeOperation = "screen";

    g.globalAlpha = alpha * 0.72;
    const rg = g.createRadialGradient(0, 0, 0, 0, 0, r * 0.75);
    rg.addColorStop(0, "rgba(255,255,255,0.95)");
    rg.addColorStop(0.22, "rgba(38,142,255,0.88)");
    rg.addColorStop(0.6, "rgba(18,90,235,0.32)");
    rg.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = rg;
    g.fillRect(-r * 0.85, -r * 0.85, r * 1.7, r * 1.7);

    const drawNeedle = (len: number, baseW: number, rotRad: number, color: string, op: number) => {
      g.save();
      g.rotate(rotRad);
      g.globalAlpha = alpha * op;
      g.fillStyle = color;
      g.beginPath();
      g.moveTo(0, -len);
      g.lineTo(baseW, 0);
      g.lineTo(0, len);
      g.lineTo(-baseW, 0);
      g.closePath();
      g.fill();
      g.restore();
    };

    const wMain = Math.max(1.2, r * 0.068);
    const rDiag = r * 0.44;
    const wDiag = Math.max(0.9, r * 0.05);
    drawNeedle(r, wMain * 1.55, 0, "#248eff", 0.78);
    drawNeedle(r, wMain * 1.55, Math.PI * 0.5, "#248eff", 0.78);
    drawNeedle(rDiag, wDiag * 1.45, Math.PI * 0.25, "#248eff", 0.72);
    drawNeedle(rDiag, wDiag * 1.45, -Math.PI * 0.25, "#248eff", 0.72);

    drawNeedle(r * 0.9, wMain * 0.75, 0, "#ffffff", 1.0);
    drawNeedle(r * 0.9, wMain * 0.75, Math.PI * 0.5, "#ffffff", 1.0);
    drawNeedle(rDiag * 0.8, wDiag * 0.7, Math.PI * 0.25, "#ffffff", 0.95);
    drawNeedle(rDiag * 0.8, wDiag * 0.7, -Math.PI * 0.25, "#ffffff", 0.95);

    g.restore();
  };

  // 原版 Scene 0 (11.94s): 全部采用精确抠出的矢量 SVG 还原原版字体与红黑镂空菱形
  const renderScene0 = (lt: number) => {
    g.fillStyle = "#000000";
    g.fillRect(0, 0, W, H);

    if (lt < 4.4) {
      const a = smoothstep(0.0, 1.0, lt) * (1 - smoothstep(3.3, 4.4, lt));
      if (a > 0.01) {
        g.save();
        g.globalAlpha = a;
        const imKoei = imgs["s00_koei.svg"];
        const imPres = imgs["s00_presents.svg"];
        if (imKoei) g.drawImage(imKoei, 432, 170, 416, 224);
        if (imPres) g.drawImage(imPres, 432, 452, 416, 48);
        g.restore();
      }
    } else if (lt < 7.2) {
      const a = smoothstep(4.4, 4.8, lt) * (1 - smoothstep(6.75, 7.2, lt));
      if (a > 0.01) {
        g.save();
        g.globalAlpha = a;
        const imProd = imgs["s00_prod.svg"];
        if (imProd) g.drawImage(imProd, 240, 336, 800, 48);
        g.restore();
      }
    } else if (lt < 10.9) {
      const a = smoothstep(7.2, 8.2, lt) * (1 - smoothstep(10.35, 10.9, lt));
      if (a > 0.01) {
        g.save();
        g.globalAlpha = a;
        const imFrom = imgs["s00_fromits.svg"];
        const imReko = imgs["s00_rekoeition.svg"];
        if (imFrom) g.drawImage(imFrom, 496, 224, 288, 112);
        if (imReko) g.drawImage(imReko, 256, 356, 768, 80);
        g.restore();
      }
    }
  };

  // 原版 Scene 1 (12.90s): 矢量 SVG 《大航海時代》+ II + TM 蒙版与水波/白炽/夕阳/角标双星
  const renderScene1 = (lt: number) => {
    const waterImg = imgs["s01_water.webp"];
    const sunsetImg = imgs["s01_sunset.webp"];
    const svgMain = imgs["s01_title_main.svg"];
    const svgII = imgs["s01_title_ii.svg"];
    const svgTM = imgs["s01_title_tm.svg"];

    g.fillStyle = "#000000";
    g.fillRect(0, 0, W, H);

    const panU = smoothstep(9.95, 10.35, lt);
    const mainX = lerp(157, 64, easeOutCubic(panU));
    const mainY = 248;

    tg.setTransform(1, 0, 0, 1, 0, 0);
    tg.globalAlpha = 1;
    tg.globalCompositeOperation = "source-over";
    tg.clearRect(0, 0, W, H);

    if (svgMain) {
      tg.drawImage(svgMain, mainX, mainY, 966, 224);
    }

    const iiAlpha = smoothstep(10.35, 10.95, lt);
    if (svgII && iiAlpha > 0.01) {
      tg.save();
      tg.globalAlpha = iiAlpha;
      tg.drawImage(svgII, 1014, 260, 152, 200);
      tg.restore();
    }

    const goldMix = smoothstep(11.85, 12.75, lt);
    if (svgTM && goldMix > 0.01) {
      tg.save();
      tg.globalAlpha = goldMix;
      tg.drawImage(svgTM, 964, 255, 46, 25);
      tg.restore();
    }

    tg.save();
    tg.globalCompositeOperation = "source-atop";
    if (lt < 12.3) {
      const waterGain = smoothstep(0.0, 1.4, lt);
      tg.globalAlpha = 1;
      tg.fillStyle = "#040a24";
      tg.fillRect(0, 0, W, H);
      tg.globalAlpha = waterGain;
      const scrollPx = (lt * 88) % H;
      if (waterImg) {
        tg.drawImage(waterImg, 0, -scrollPx, W, H);
        tg.drawImage(waterImg, 0, H - scrollPx, W, H);
      } else {
        tg.fillStyle = "#1650cc";
        tg.fillRect(0, 0, W, H);
      }
      const cycTint = (0.14 + 0.14 * (0.5 + 0.5 * Math.sin(lt * 2.5))) * waterGain;
      tg.globalAlpha = 1;
      tg.fillStyle = `rgba(110, 210, 255, ${cycTint})`;
      tg.fillRect(0, 0, W, H);

      const whiteSurge = smoothstep(7.55, 8.9, lt);
      if (whiteSurge > 0.005) {
        tg.fillStyle = `rgba(255, 255, 255, ${whiteSurge})`;
        tg.fillRect(0, 0, W, H);
      }
    }

    if (goldMix > 0.005) {
      tg.globalAlpha = goldMix;
      if (sunsetImg) {
        const sScale = 1.0 + 0.025 * Math.sin(Math.max(0, lt - 11.85) * 0.8);
        const sw = W * sScale;
        const sh = 420 * sScale;
        const sx = (W - sw) * 0.5 + Math.max(0, lt - 11.85) * -6;
        const sy = 360 - sh * 0.5;
        tg.drawImage(sunsetImg, sx, sy, sw, sh);
      } else {
        tg.fillStyle = "#f2b844";
        tg.fillRect(0, 0, W, H);
      }
    }
    tg.restore();

    g.drawImage(titleBuf, 0, 0);

    // 原版双星效果：先沿 II 上下边沿滑到右上角(1162,263)与左下角(1018,456)定住闪烁，再于夕阳金波前收束消散
    if (lt >= 11.05 && lt <= 11.95) {
      const slideU = clamp((lt - 11.05) / 0.24, 0, 1);
      const sx1 = lerp(1018, 1162, easeOutCubic(slideU));
      const sx2 = lerp(1162, 1018, easeOutCubic(slideU));
      const fadeStar = smoothstep(11.05, 11.15, lt) * (1 - smoothstep(11.78, 11.95, lt));
      const pulse = 0.72 + 0.28 * Math.abs(Math.sin(lt * 26));
      drawSparkleStar(sx1, 263, 46 * pulse, fadeStar);
      drawSparkleStar(sx2, 456, 46 * pulse, fadeStar);
    }
  };

  // 宽银幕刚性水平平移 + 仅限水线以下的轻量海浪波纹与波光，船体/桅杆/风帆绝对刚性不变形
  const drawCinemaPano = (
    pano: HTMLImageElement,
    panU: number,
    maxScrollPx: number,
    waterTopY: number,
    lt: number,
  ) => {
    const drawW = Math.round((pano.width * CINEMA_H) / pano.height);
    const scrollMax = maxScrollPx > 0 ? maxScrollPx : Math.max(0, drawW - W);
    const sx = -clamp(panU, 0, 1) * scrollMax;

    g.save();
    g.beginPath();
    g.rect(0, CINEMA_Y, W, CINEMA_H);
    g.clip();

    const shipH = clamp(waterTopY - CINEMA_Y, 0, CINEMA_H);
    const srcShipH = Math.round((shipH / CINEMA_H) * pano.height);
    if (shipH > 0) {
      g.drawImage(pano, 0, 0, pano.width, srcShipH, sx, CINEMA_Y, drawW, shipH);
    }

    const stripH = 4;
    for (let dy = waterTopY; dy < CINEMA_Y + CINEMA_H; dy += stripH) {
      const hOut = Math.min(stripH, CINEMA_Y + CINEMA_H - dy);
      const depth = (dy - waterTopY) / Math.max(1, CINEMA_Y + CINEMA_H - waterTopY);
      const sy0 = Math.round(((dy - CINEMA_Y) / CINEMA_H) * pano.height);
      const sh0 = Math.max(1, Math.round((hOut / CINEMA_H) * pano.height));
      const waveDx = Math.sin(lt * 3.1 + dy * 0.22) * (0.55 + depth * 0.85);
      g.drawImage(pano, 0, sy0, pano.width, sh0, sx + waveDx, dy, drawW, hOut);
    }

    g.globalCompositeOperation = "screen";
    for (let i = 0; i < 14; i++) {
      const phase = lt * (1.8 + (i % 3) * 0.5) + i * 1.73;
      const pulse = Math.max(0, Math.sin(phase));
      if (pulse < 0.55) continue;
      const gx = ((i * 197 + sx * 0.85 + Math.sin(lt + i) * 14) % W + W) % W;
      const gy = lerp(waterTopY + 8, CINEMA_Y + CINEMA_H - 8, ((i * 37) % 100) / 100);
      const a = (pulse - 0.55) * 0.7;
      g.fillStyle = `rgba(225, 245, 255, ${a.toFixed(3)})`;
      g.fillRect(gx - 8, gy, 16, 1.5);
    }

    g.restore();
  };

  let curSceneIdx = -1;
  let videoPlaying = false;
  let videoFailed = false;
  let videoEnded = false;
  let pendingSeekSec: number | null = null;

  const stopVideo = () => {
    videoPlaying = false;
    videoFailed = false;
    videoEnded = false;
    pendingSeekSec = null;
    try {
      videoEl.pause();
      if (videoEl.hasAttribute("src")) {
        videoEl.removeAttribute("src");
        videoEl.load();
      }
    } catch {
      /* ignore */
    }
  };

  videoEl.addEventListener("loadedmetadata", () => {
    if (pendingSeekSec !== null && videoEl.duration > 0) {
      try {
        videoEl.currentTime = clamp(pendingSeekSec, 0, Math.max(0, videoEl.duration - 0.05));
      } catch {
        /* ignore */
      }
      pendingSeekSec = null;
    }
  });

  const startScene = (idx: number) => {
    curSceneIdx = idx;
    stopVideo();
    const sc = scenes[idx];
    const next = scenes[idx + 1];
    if (next?.video) {
      preVideoEl.src = baseUrl + next.video;
      preVideoEl.load();
    }
    if (sc.body || sc.title) {
      captionBox.dataset.align = sc.align || "bottom";
      captionBox.dataset.theme = "dark";
      captionBox.dataset.pos = sc.capPos || "mid";
      captionTitle.textContent = sc.title || "";
      captionTitle.style.display = sc.title ? "block" : "none";
      captionRule.style.display = sc.title ? "block" : "none";
      captionBody.textContent = sc.body || "";
    } else {
      captionBox.style.opacity = "0";
    }
  };

  const triggerVideoIfReady = (sc: OpeningSceneSpec, lt: number) => {
    if (!sc.video || videoPlaying || videoFailed || videoEnded) return;
    const vs = sc.videoStart ?? 0;
    const vd = sc.videoDur ?? 7.0;
    if (lt >= vs && lt < vs + vd - 0.12) {
      videoPlaying = true;
      const offset = clamp(lt - vs, 0, Math.max(0, vd - 0.05));
      pendingSeekSec = offset > 0.12 ? offset : null;
      videoEl.src = baseUrl + sc.video;
      videoEl.onended = () => {
        videoEnded = true;
        videoPlaying = false;
      };
      videoEl.onerror = () => {
        videoFailed = true;
        videoPlaying = false;
      };
      void videoEl.play().catch(() => {
        videoFailed = true;
        videoPlaying = false;
      });
    }
  };

  const sceneOffsets: number[] = [];
  let acc = 0;
  for (const s of scenes) {
    sceneOffsets.push(acc);
    acc += s.duration;
  }
  const totalDur = acc;

  const seekParam = new URLSearchParams(location.search).get("openingSeek");
  let simElapsed = seekParam !== null && !Number.isNaN(Number(seekParam)) ? clamp(Number(seekParam), 0, totalDur - 0.1) : 0;

  let finished = false;
  let rafId = 0;
  let resolveDone!: () => void;
  const donePromise = new Promise<void>((res) => {
    resolveDone = res;
  });

  const finish = () => {
    if (finished) return;
    finished = true;
    if (rafId) cancelAnimationFrame(rafId);
    window.removeEventListener("keydown", onKey, true);
    ctx.bgm?.fadeOut?.();
    stopVideo();
    try {
      videoEl.removeAttribute("src");
      preVideoEl.removeAttribute("src");
      videoEl.load();
      preVideoEl.load();
    } catch {
      /* ignore */
    }
    wrap.remove();
    resolveDone();
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" || e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      e.stopImmediatePropagation();
      finish();
    }
  };
  skipBtn.addEventListener("click", finish);
  stage.addEventListener("dblclick", finish);
  stage.addEventListener("click", () => {
    void ctx.bgm?.unlock?.();
  });
  window.addEventListener("keydown", onKey, true);

  try {
    ctx.bgm?.playSong?.(0);
    if (ctx.bgm?.setLoop) ctx.bgm.setLoop(true);
    else if (ctx.bgm?.el) ctx.bgm.el.loop = true;
  } catch {
    /* ignore */
  }

  let prevNowMs = 0;
  const tick = (nowMs: number) => {
    if (finished || ctx.halted) {
      finish();
      return;
    }
    if (!prevNowMs) prevNowMs = nowMs;
    const dt = Math.min(0.08, Math.max(0, (nowMs - prevNowMs) / 1000));
    prevNowMs = nowMs;
    simElapsed += dt;

    if (simElapsed >= totalDur) {
      finish();
      return;
    }

    let sIdx = scenes.length - 1;
    for (let i = 0; i < scenes.length; i++) {
      if (simElapsed < sceneOffsets[i] + scenes[i].duration) {
        sIdx = i;
        break;
      }
    }
    const sc = scenes[sIdx];
    const lt = simElapsed - sceneOffsets[sIdx];
    if (sIdx !== curSceneIdx) {
      startScene(sIdx);
      if (sc.id === "s11") {
        if (ctx.bgm?.setLoop) ctx.bgm.setLoop(false);
        else if (ctx.bgm?.el) ctx.bgm.el.loop = false;
      }
    }

    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.globalCompositeOperation = "source-over";

    let capTheme: CaptionTheme = "dark";
    let capAlpha = 0;

    if (sc.id === "s0") {
      renderScene0(lt);
    } else if (sc.id === "s1") {
      renderScene1(lt);
    } else if (sc.id === "s2") {
      if (lt < 3.0) {
        renderScene1(12.9);
        const wFade = smoothstep(2.0, 3.0, lt);
        if (wFade > 0.005) {
          g.fillStyle = `rgba(0,0,0,${wFade})`;
          g.fillRect(0, 0, W, CINEMA_Y);
          g.fillRect(0, CINEMA_Y + CINEMA_H, W, H - CINEMA_Y - CINEMA_H);
          g.fillStyle = `rgba(255,255,255,${wFade})`;
          g.fillRect(0, CINEMA_Y, W, CINEMA_H);
        }
      } else if (lt < 7.6) {
        g.fillStyle = "#000000";
        g.fillRect(0, 0, W, H);
        g.fillStyle = "#ffffff";
        g.fillRect(0, CINEMA_Y, W, CINEMA_H);
        capTheme = "white";
        capAlpha = smoothstep(3.1, 3.7, lt) * (1 - smoothstep(6.8, 7.4, lt));
      } else {
        g.fillStyle = "#000000";
        g.fillRect(0, 0, W, H);
        const pano = sc.pano ? imgs[sc.pano] : null;
        if (pano) {
          const panU = clamp((lt - 9.0) / 10.6, 0, 1);
          drawCinemaPano(pano, panU, 496, 500, lt);
        }
        const whiteIn = 1 - smoothstep(7.6, 8.9, lt);
        if (whiteIn > 0.005) {
          g.fillStyle = `rgba(255,255,255,${whiteIn})`;
          g.fillRect(0, CINEMA_Y, W, CINEMA_H);
        }
        if (lt >= 19.6) {
          g.fillStyle = `rgba(0,0,0,${smoothstep(19.6, 21.82, lt)})`;
          g.fillRect(0, CINEMA_Y, W, CINEMA_H);
        }
      }
    } else if (sc.id === "s11") {
      g.fillStyle = "#000000";
      g.fillRect(0, 0, W, H);
      if (lt < 11.8) {
        const pano = sc.pano ? imgs[sc.pano] : null;
        if (pano) {
          const panU = clamp((lt - 1.2) / 10.6, 0, 1);
          drawCinemaPano(pano, panU, 320, 510, lt);
        }
        const blackIn = 1 - smoothstep(0.15, 1.15, lt);
        if (blackIn > 0.005) {
          g.fillStyle = `rgba(0,0,0,${blackIn})`;
          g.fillRect(0, CINEMA_Y, W, CINEMA_H);
        }
        const whiteOut = smoothstep(9.2, 11.8, lt);
        if (whiteOut > 0.005) {
          g.fillStyle = `rgba(255,255,255,${whiteOut})`;
          g.fillRect(0, CINEMA_Y, W, CINEMA_H);
        }
      } else {
        g.fillStyle = "#ffffff";
        g.fillRect(0, CINEMA_Y, W, CINEMA_H);
        capTheme = "white";
        capAlpha = smoothstep(13.2, 13.8, lt) * (1 - smoothstep(19.2, 19.8, lt));
        if (lt >= 20.5) {
          ctx.bgm?.fadeOut?.();
        }
        if (lt >= 20.8) {
          g.fillStyle = `rgba(0,0,0,${smoothstep(20.8, 22.97, lt)})`;
          g.fillRect(0, CINEMA_Y, W, CINEMA_H);
        }
      }
    } else {
      // S03–S10：全尺寸 GPU 原生直出播放，播放完毕自然停在末帧（0 闪烁），仅末 0.75s 在 canvas 叠加黑淡出
      const vs = sc.videoStart ?? 0.35;
      const vd = sc.videoDur ?? 7.0;
      triggerVideoIfReady(sc, lt);

      const gpuReady = !videoFailed && lt >= vs && (videoEl.readyState >= 2 || videoEl.currentTime > 0.05);
      if (gpuReady) {
        g.clearRect(0, 0, W, H);
      } else {
        g.fillStyle = "#000000";
        g.fillRect(0, 0, W, H);
        const endIm = sc.endImg ? imgs[sc.endImg] : null;
        if (lt >= vs + vd && endIm) {
          g.drawImage(endIm, 0, 0, W, H);
        }
      }

      if (lt > sc.duration - 0.75) {
        g.fillStyle = `rgba(0,0,0,${smoothstep(sc.duration - 0.75, sc.duration, lt)})`;
        g.fillRect(0, 0, W, H);
      }

      if ((sc.body || sc.title) && sc.capStart !== undefined && sc.capEnd !== undefined) {
        capAlpha = smoothstep(sc.capStart, sc.capStart + 0.55, lt) * (1 - smoothstep(sc.capEnd - 0.55, sc.capEnd, lt));
      }
    }

    if (sc.body || sc.title) {
      captionBox.dataset.theme = capTheme;
      captionBox.style.opacity = capAlpha.toFixed(3);
    } else {
      captionBox.style.opacity = "0";
    }

    rafId = requestAnimationFrame(tick);
  };

  rafId = requestAnimationFrame(tick);
  void preloadPromise;
  await donePromise;
}
