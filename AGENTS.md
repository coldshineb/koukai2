# Repository Rules — 大航海时代 II HD-2D Remake

1. **UI Consistency & Design Spec**:
   - All modern UI work in `web/src/ui/` MUST follow [docs/UI_SPEC.md](docs/UI_SPEC.md).
   - Never add inline `.style.padding`, `.style.height`, `.style.fontSize`, or size-overriding `.style.cssText` on buttons (use `.uw2-btn`, `.uw2-btn-primary`, `.uw2-btn-sm`, `.uw2-btn-icon-sq`, `.uw2-btn-danger`).
   - Never use `.uw2-step-btn` as a confirm/cancel/back/delete action button; reserve it strictly for numeric steppers (`-10`, `+1`, `MAX`, etc.).
   - Every `<input type="range">` must include `uw2-slider` and never set inline or CSS `accent-color`.
   - Keep picker/utility modals lightweight and proportional to the task: prefer a single compact toolbar row and a pinned always-visible action footer; avoid unnecessary search boxes or bloated multi-row button bars on small lists.
   - Never use raw native browser `<select>` dropdowns inside themed parchment/gold modals; build lightweight theme-matched custom popovers instead.
   - Every UI change must pass `npm run check:ui` (and `npm run build`).
2. **Architecture & Legacy Preservation**:
   - Core layers (`web/src/scenes/`, `game/`, `ui/dos/`, `model/`, `domain/`) must stay decoupled from DOM/renderer symbols and pass `npm run check:arch`.
   - Keep `LegacyGameUI` and `tools/emu/` regression parity intact; never edit `tools/emu/regress_all.js` or `tools/emu/prep_local.py`.
