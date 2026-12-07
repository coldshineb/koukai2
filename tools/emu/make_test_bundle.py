"""把 web/src 的 ES/TS 模組打包成一個 IIFE 腳本 (tools/work/ui_bundle.js), 供沙盒/Node 測試載入"""
import os, subprocess, sys

ENTRY_IMPORTS = """
export * from "./web/src/model/flags.ts";
export * from "./web/src/model/schema_views.ts";
export * from "./web/src/model/world_helpers.ts";
export * from "./web/src/domain/economy.ts";
export * from "./web/src/domain/fleet.ts";
export * from "./web/src/decoders/bin_json.ts";
export * from "./web/src/decoders/kao.ts";
export * from "./web/src/decoders/png_index.ts";
export * from "./web/src/decoders/worldmap.ts";
export * from "./web/src/ui/dos/protocol.ts";
export * from "./web/src/ui/dos/legacy_presenter.ts";
export * from "./web/src/ui/dos/console.ts";
export * from "./web/src/ui/dos/window.ts";
export * from "./web/src/ui/dos/printf.ts";
export * from "./web/src/ui/dos/menu.ts";
export * from "./web/src/ui/dos/graph.ts";
export * from "./web/src/ui/dos/nameinput.ts";
export * from "./web/src/ui/dos/numpad.ts";
export * from "./web/src/ui/dos/listsel.ts";
export * from "./web/src/ui/dos/cellsel.ts";
export * from "./web/src/ui/sea_modal.ts";
export * from "./web/src/ui/map_modal.ts";
export * from "./web/src/ui/belongings_modal.ts";
export * from "./web/src/ui/info_modal.ts";
export { splitLordHeader } from "./web/src/ui/modal_base.ts";
export * from "./web/src/ui/buildings/shipyard_parts.ts";
export * from "./web/src/ui/buildings/shipyard.ts";
export * from "./web/src/core/opl.ts";
export * from "./web/src/core/prefs.ts";
export * from "./web/src/core/sfx.ts";
export * from "./web/src/core/screen.ts";
export * from "./web/src/core/font.ts";
export * from "./web/src/core/utf8_cstr.ts";
export * from "./web/src/ui/text_util.ts";
export * from "./web/src/core/sys.ts";
export * from "./web/src/core/palette.ts";
export * from "./web/src/save/format.ts";
export * from "./web/src/save/legacy_import.ts";
export * from "./web/src/save/store.ts";
export * from "./web/src/save/savefile.ts";
export * from "./web/src/game/data.ts";
export * from "./web/src/game/state.ts";
export * from "./web/src/game/scenario_adapter.ts";
export * from "./web/src/game/scenario.ts";
export * from "./web/src/game/newgame.ts";
export * from "./web/src/game/sea_physics.ts";
export * from "./web/src/game/fleetai.ts";
export * from "./web/src/game/monthly.ts";
export * from "./web/src/game/clock.ts";
export * from "./web/src/game/title.ts";
export * from "./web/src/game/ending_pro.ts";
export * from "./web/src/game/ending.ts";
export * from "./web/src/game/endgame.ts";
export * from "./web/src/scenes/duel.ts";
export * from "./web/src/scenes/gamble.ts";
export * from "./web/src/scenes/market.ts";
export * from "./web/src/scenes/palace.ts";
export * from "./web/src/scenes/office.ts";
export * from "./web/src/scenes/house.ts";
export * from "./web/src/scenes/bank.ts";
export * from "./web/src/scenes/itemshop.ts";
export * from "./web/src/scenes/tavern.ts";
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
    external: ['opencc-js'],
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
