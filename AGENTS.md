# Repository Rules — 大航海时代 II Remake

1. **UI Consistency & Design Spec**:
   - All modern UI work in `web/src/ui/` MUST follow [docs/UI_SPEC.md](docs/UI_SPEC.md).
   - Never add inline `.style.padding`, `.style.height`, `.style.fontSize`, or size-overriding `.style.cssText` on buttons (use `.uw2-btn`, `.uw2-btn-primary`, `.uw2-btn-sm`, `.uw2-btn-icon-sq`, `.uw2-btn-danger`).
   - Never use `.uw2-step-btn` as a confirm/cancel/back/delete action button; reserve it strictly for numeric steppers (`-10`, `+1`, `MAX`, etc.).
   - Every `<input type="range">` must include `uw2-slider` and never set inline or CSS `accent-color`.
   - Keep picker/utility modals lightweight and proportional to the task: prefer a single compact toolbar row and a pinned always-visible action footer; avoid unnecessary search boxes or bloated multi-row button bars on small lists.
   - Never use raw native browser `<select>` dropdowns inside themed parchment/gold modals; build lightweight theme-matched custom popovers instead.
   - Every UI change must pass `npm run check:ui` (and `npm run build`).
2. **Architecture & Legacy Preservation**:
   - Core layers (`web/src/scenes/`, `game/`, `model/`, `domain/`) must stay decoupled from DOM/renderer symbols and pass `npm run check:arch`. The DOS UI layer (`ui/dos/`: text console, window system, LegacyGameUI) has been removed; game text goes through `core/text_out.ts` to the modern dialog / battle message bar. The 640×400 indexed framebuffer has also been removed: `core/screen.ts` only hosts the wide renderers and the image layer (title / KOEI logo / story-picture fallback); do not reintroduce DOS pixel drawing.
   - The DOS x86/VGA emulator diff-regression suite (`regress_all.js`, `*_route.js`, `harness*.js`) has been removed; the legacy DOS build lives on the `legacy` branch. Current tests are the `test:*` scripts in `package.json`; keep them green.
3. **Brand Art Fidelity & Clean Asset Layout**:
   - Never replace original game logos, brand badges, credits text, or stylized title lettering with guessed system/web fonts or estimated CSS offsets; reuse existing traced SVGs or vectorize all graphic + text elements 1:1 from authentic assets so layout and proportions stay exact.
   - Place art assets directly under functional folders in `web/assets/art/`, never introduce extra resolution-tier sub-nesting (no `hd/` or `*_hd/` folders or names — there is only one version of the game now), and delete superseded legacy DOS image files instead of leaving orphan duplicates on disk.
