// ui/gaiden_intro_player/video.ts — 外传片头视频


    // 40×22.5 格 = 1280×720 全屏铺满

export async function playGaidenOpenVideo(ctx: any): Promise<void> {
  const host = document.body;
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
      "z-index:21000",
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
      "z-index:21001",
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
      video.muted = true;
      void video.play().catch(() => {});
    });
  });

  if (!prevPaused) {
    ctx.bgm?.playSong?.(3);
  }
}
