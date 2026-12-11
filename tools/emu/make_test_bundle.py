"""把 web/src 的 ES/TS 模組打包成一個 IIFE 腳本 (tools/work/ui_bundle.js), 供沙盒/Node 測試載入"""
import os, subprocess, sys

ENTRY_IMPORTS = """
export * from "./web/src/model/flags.ts";
export * from "./web/src/model/state.ts";
export * from "./web/src/model/schema_views.ts";
export * from "./web/src/model/world_helpers.ts";
export * from "./web/src/domain/economy.ts";
export * from "./web/src/domain/fleet.ts";
export * from "./web/src/data/bin_json.ts";
export * from "./web/src/data/worldmap.ts";
export * from "./web/src/data/sea_rules.ts";
export * from "./web/src/data/port_rules.ts";
export * from "./web/src/data/name_items.ts";
export * from "./web/src/text/port_text.ts";
export * from "./web/src/ports/protocol.ts";
export * from "./web/src/text/text_out.ts";
export * from "./web/src/text/printf.ts";
export * from "./web/src/game/list_rows.ts";
export * from "./web/src/ui/sea_modal.ts";
export * from "./web/src/ui/map_modal.ts";
export * from "./web/src/ui/belongings_modal.ts";
export * from "./web/src/ui/info_modal.ts";
export { splitLordHeader } from "./web/src/ui/modal_base/cards.ts";
export * from "./web/src/ui/buildings/shipyard_parts.ts";
export * from "./web/src/ui/buildings/shipyard.ts";
export * from "./web/src/platform/prefs.ts";
export * from "./web/src/platform/sfx.ts";
export * from "./web/src/platform/bgm_tracks.ts";
export * from "./web/src/renderer/screen.ts";
export * from "./web/src/text/text_util.ts";
export * from "./web/src/platform/sys.ts";
export * from "./web/src/app/palette.ts";
export * from "./web/src/save/format.ts";
export * from "./web/src/save/store.ts";
export * from "./web/src/game/story/adapter.ts";
export * from "./web/src/game/story/session.ts";
export * from "./web/src/game/newgame.ts";
export * from "./web/src/game/sea_physics.ts";
export * from "./web/src/data/sea_map.ts";
export * from "./web/src/game/fleetai.ts";
export * from "./web/src/game/monthly.ts";
export * from "./web/src/app/clock.ts";
export * from "./web/src/app/title.ts";
export * from "./web/src/app/endgame.ts";
export * from "./web/src/scenes/duel.ts";
export * from "./web/src/scenes/gamble.ts";
export * from "./web/src/scenes/market.ts";
export * from "./web/src/scenes/palace.ts";
export * from "./web/src/scenes/office.ts";
export * from "./web/src/scenes/house.ts";
export * from "./web/src/scenes/bank.ts";
export * from "./web/src/scenes/itemshop.ts";
export * from "./web/src/scenes/wharf.ts";
export * from "./web/src/scenes/shipyard.ts";
export * from "./web/src/scenes/church_inn_fortune.ts";
export * from "./web/src/scenes/buildings.ts";
export * from "./web/src/scenes/portmove.ts";
export * from "./web/src/scenes/commands.ts";
export * from "./web/src/scenes/port.ts";
export * from "./web/src/scenes/negotiate.ts";
export * from "./web/src/scenes/battle.ts";
export * from "./web/src/scenes/land.ts";
export * from "./web/src/scenes/sea.ts";
export { getWorkState, setWorkCurParam } from "./web/src/model/story/business.ts";
export { NAME_CATALOG } from "./web/src/text/name_catalog.ts";
export { createSegGroup } from "./web/src/ui/modal_base/modal.ts";
export { runDomLordModal } from "./web/src/ui/info_modal/lord.ts";
export { REGION_INCOME_DIVISORS } from "./web/src/data/fleet_tables.ts";
export { loadPortAssets } from "./web/src/scenes/port/util.ts";
export { BattleEndReason } from "./web/src/scenes/battle/types.ts";
"""


def bundle(root, _mods=None, out=None, _names=None):
    out_path = os.path.abspath(out)
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    node_script = """
const esbuild = require('esbuild');
const out = process.argv[1];
let contents = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', c => contents += c);
process.stdin.on('end', () => {
  esbuild.buildSync({
    stdin: { contents, resolveDir: process.cwd(), loader: 'ts' },
    bundle: true,
    format: 'iife',
    globalName: '__uw2_ui',
    platform: 'node',
    footer: { js: "(typeof session!=='undefined'?session:globalThis).UI=__uw2_ui;" },
    outfile: out,
  });
});
"""
    p = subprocess.run(
        ["node", "-e", node_script, out_path],
        input=ENTRY_IMPORTS, text=True, capture_output=True, cwd=root, encoding="utf-8",
    )
    if p.returncode != 0:
        raise RuntimeError(f"esbuild bundle failed:\n{p.stderr}")


if __name__ == "__main__":
    bundle(sys.argv[1], None, sys.argv[2], None)
