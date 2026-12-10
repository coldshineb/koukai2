"""Inspect compact resources without changing game bytes.

Examples:
    python tools/inspect_game_data.py battle
    python tools/inspect_game_data.py encounters
    python tools/inspect_game_data.py tilesets
    python tools/inspect_game_data.py port-layout 8 --layer solid
"""
import argparse
from collections import Counter
import json
from pathlib import Path
import sys

from geography_data import BUILDINGS as BUILDING_SLOTS, ENCOUNTERS as ENCOUNTER_EFFECTS, unpack_collision, unpack_tiles
ASSETS = Path(__file__).resolve().parent.parent / "web" / "assets"
BUILDINGS = ("交易所", "酒馆", "造船厂", "码头", "旅馆", "王宫", "事务所",
             "住宅", "银行", "道具店", "教会", "占卜师")
ENCOUNTER_NAMES = ("海妖歌声", "巨眼与触手", "浓雾中失船", "巨鲟鱼", "桅杆磷光",
              "火鸟", "龙卷风", "海龙", "鲸群", "幽灵船")
GROUND = {"0": "水面", "1": "草地", "2": "沙地", "3": "广场或道路"}


def read(rel):
    return json.loads((ASSETS / rel).read_text(encoding="utf-8"))


def port_layout(port_id, layer=None):
    pack = read("data/port_layouts.json")
    p = pack["ports"][port_id]
    w, h = pack["width"], pack["height"]
    terrain = unpack_tiles(p["terrainRuns"], w*h)
    terrain_tiles = pack["styles"][p["styleId"]]["baseTileCodes"]
    surface_codes = [terrain_tiles[name] for name in pack["terrainValues"]]
    layers = {"base": bytes(surface_codes[t] for t in terrain),
              "solid": unpack_collision(p["collision"], w*h), "ground": terrain}
    if layer:
        cells = layers[layer]
        return "\n".join(",".join(map(str, cells[i:i+w])) for i in range(0, len(cells), w))
    xy = lambda v: dict(zip(("x", "y"), v))
    props = pack.get("propDefs", [])
    return {
        "portId": p["portId"],
        "styleId": p["styleId"],
        "tilePixels": pack["tilePx"],
        "doors": {label: None if pair == [255, 255] else xy(pair)
                  for label, slot in zip(BUILDINGS, BUILDING_SLOTS) for pair in [p["entrances"][slot]]},
        "buildings": p["buildings"],
        "ships": p.get("mooredShips", []),
        "props": [dict(definition=props[i]["id"], x=x, y=y, scale=scale)
                  for i, x, y, scale in p.get("sceneryPlacements", [])],
        "layerTileCounts": {k: dict(sorted(Counter(cells).items())) for k, cells in layers.items()},
        "solidLegend": {"0": "通行", "1": "阻挡"},
        "groundLegend": GROUND,
    }


def tilesets():
    data = read("data/portchip.json")
    names = read("data/world.json")["tables"]["ports"]
    return {
        "ports": [{"portId": i, "name": names[i]["name"], "tileSet": value}
                  for i, value in enumerate(data["portTilesetIds"])],
        "tileSets": [dict(id=i, **limits) for i, limits in enumerate(data["collisionLimitsByTileset"])],
    }


def encounters():
    messages = read("text/message.json")
    out = []
    for slot, entry in enumerate(read("data/monster.json")["encounters"]):
        if entry is None:
            out.append({"slot": slot, "empty": True})
            continue
        event = ENCOUNTER_EFFECTS.index(entry["event"])
        dialogue = [messages[i].removesuffix("{00}") for i in range(510 + 2 * event, 512 + 2 * event)]
        out.append({"slot": slot, **entry, "name": ENCOUNTER_NAMES[event], "dialogue": dialogue})
    return out


def battle():
    data = read("data/battle.json")
    return {**data["seed"], "coastTiles": data["coastTiles"],
            "paletteSource": "web/src/data/palette_data.ts:PALETTE_RAW.battle"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    for name in ("battle", "encounters", "tilesets"):
        sub.add_parser(name)
    pl = sub.add_parser("port-layout")
    pl.add_argument("id", type=int, choices=range(101), metavar="0..100")
    pl.add_argument("--layer", choices=("base", "solid", "ground"), help="output decoded 96×96 CSV")
    args = parser.parse_args()
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    result = port_layout(args.id, args.layer) if args.command == "port-layout" else {
        "battle": battle, "encounters": encounters, "tilesets": tilesets,
    }[args.command]()
    print(result if isinstance(result, str) else json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
