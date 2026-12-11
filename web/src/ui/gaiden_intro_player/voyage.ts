// ui/gaiden_intro_player/voyage.ts — 萨尔瓦多返回阿尔及尔航行
import type { GameContext } from "../../ports/context.ts";
import { isWidePromptInputLocked, lockWidePromptInput } from "../modal_base/stack.ts";
import { LiveSeaCutsceneStage } from "./stages.ts";

/** story2 15/0: Miranda's ship carries the cast to Algiers. This stage is presentational only. */
export async function playGaidenAlgiersVoyage(ctx: GameContext): Promise<void> {
  if (typeof document === "undefined" || typeof window === "undefined" || !ctx.state || !ctx.portAssets?.worldmap) return;
  const stage = new LiveSeaCutsceneStage(ctx);
  if (!stage.g2d) return;

  const harbor = ctx.state.model.port(4);
  const route = stage.harborApproach(harbor.x, harbor.y);
  if (!route) return;
  const { start, end } = route;

  const wrap = document.createElement("div");
  wrap.className = "uw2-gaiden-intro-overlay";
  wrap.style.cssText = "position:fixed;inset:0;z-index:20000;background:#08101e;overflow:hidden;";
  wrap.setAttribute("role", "dialog");
  wrap.setAttribute("aria-modal", "true");
  wrap.setAttribute("aria-label", "航向阿尔及尔");
  const skip = document.createElement("button");
  skip.type = "button";
  skip.className = "uw2-btn";
  skip.textContent = "跳过过场 [Esc]";
  skip.style.cssText = "position:absolute;top:18px;right:22px;z-index:1;";
  wrap.append(stage.canvas, skip);

  const previousFocus = document.activeElement as HTMLElement | null;
  const releaseInput = isWidePromptInputLocked() ? undefined : lockWidePromptInput();
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const duration = reducedMotion ? 700 : 2500;
  const art = ctx.art;
  try {
    // Request the same atlases as the intro player. The canvas stage can use
    // its existing 2D fallback while assets are loading or WebGL is unavailable.
    void art?.preloadUrls([
      art.sheetUrl("seachip"), art.sheetNormalUrl("seachip"), art.sheetMatUrl("seachip"),
      art.sheetUrl("sea_ships"), art.sheetNormalUrl("sea_ships"),
    ]).catch(() => {});
    document.body.appendChild(wrap);
    skip.focus({ preventScroll: true });

    await new Promise<void>(resolve => {
      const t0 = performance.now();
      let raf = 0;
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        cancelAnimationFrame(raf);
        clearTimeout(timeout);
        window.removeEventListener("keydown", onKey, true);
        skip.removeEventListener("click", finish);
        resolve();
      };
      const onKey = (e: KeyboardEvent) => {
        if (e.ctrlKey || e.altKey || e.metaKey) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat && (e.key === "Escape" || e.key === "Enter" || e.key === " ")) finish();
      };
      const timeout = setTimeout(finish, duration + 500);
      window.addEventListener("keydown", onKey, true);
      skip.addEventListener("click", finish);

      const tick = (now: number) => {
        const elapsed = Math.max(0, now - t0);
        const p = reducedMotion ? 1 : Math.min(1, elapsed / duration);
        const ship = { ...end, x: start.x + (end.x - start.x) * p, y: start.y + (end.y - start.y) * p };
        try {
          stage.render(ship.x, ship.y, [ship], reducedMotion ? 0 : elapsed * 0.001, !reducedMotion && p < 1);
          if (!reducedMotion) {
            const g = stage.g2d;
            const fade = Math.min(1, Math.max(0, 1 - elapsed / 180, 1 - (duration - elapsed) / 220));
            g.save();
            g.globalAlpha = fade;
            g.fillStyle = "#08101e";
            g.fillRect(0, 0, stage.canvas.width, stage.canvas.height);
            g.restore();
          }
        } catch {
          // A presentation error must not interrupt the chapter.
          finish();
          return;
        }
        if (elapsed >= duration) finish();
        else raf = requestAnimationFrame(tick);
      };
      tick(t0);
    });
  } finally {
    wrap.remove();
    releaseInput?.();
    if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
  }
}
