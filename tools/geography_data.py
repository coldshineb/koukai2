"""Readable map asset formats. Coordinates and slot order follow the original data."""
import json
import struct
from pathlib import Path

BUILDINGS = ("market", "tavern", "shipyard", "wharf", "inn", "palace",
             "guild", "house", "bank", "itemShop", "church", "fortuneTeller")
DIRECTIONS = ("N", "NE", "E", "SE", "S", "SW", "W", "NW")


def nodes_document(raw):
    nodes = []
    for x, y, *tail in struct.iter_unpack("<6H4B", raw):
        links = [None if n == 0xffff else n for n in tail[:4]]
        nodes.append(dict(x=x & 0x7fff, y=y, hiFlag=x >> 15, links=links, costs=tail[4:]))
    return dict(format="uw2-mapnodes-v2", nodes=nodes)


def za_document(raw):
    ports = []
    for row in struct.iter_unpack("24B", raw):
        # Only split into named fields; even missing entrances retain their exact coordinate pair.
        ports.append(entrances_from_slots(row))
    return dict(format="uw2-za-v2", ports=ports)


def wind_document(raw):
    rows, cols = 15, 30
    assert len(raw) == 3 * rows * cols
    def grid(layer, fn):
        return [[fn(layer[y*cols+x]) for x in range(cols)] for y in range(rows)]
    data = dict(format="uw2-windcur-v2", rows=rows, cols=cols)
    for i, name in enumerate(("summerWind", "winterWind", "current")):
        layer = raw[i*rows*cols:(i+1)*rows*cols]
        data[name] = dict(direction=grid(layer, lambda v: DIRECTIONS[(v >> 3) & 7]),
                          strength=grid(layer, lambda v: v & 7))
        data[name]["weatherBits" if i < 2 else "reservedBits"] = grid(layer, lambda v: v >> 6)
    return data


def pack_tiles(tiles):
    from itertools import groupby
    runs = []
    for tile, run in groupby(tiles):
        n = sum(1 for _ in run)
        tile = int(tile)
        runs.append([tile, n] if n > 1 else tile)
    return runs


def unpack_tiles(runs, size):
    values = bytearray()
    for run in runs:
        tile, length = (run, 1) if isinstance(run, int) else run
        if not 0 <= tile <= 255 or not 1 <= length <= size - len(values):
            raise ValueError(f"invalid tile run {run}")
        values.extend(bytes([tile]) * length)
    if len(values) != size:
        raise ValueError(f"tile count {len(values)} != {size}")
    return values


def portmap_document(entries):
    ports = []
    for port_id, tiles in enumerate(entries):
        if len(tiles) != 96*96:
            raise ValueError("port map must be 96 x 96")
        ports.append(dict(portId=port_id, tileRuns=pack_tiles(tiles)))
    return dict(format="uw2-portmap-rle-v2", width=96, height=96,
                runFields=["tileCode", "length"], ports=ports)


def worldmap_document(codes):
    band_count, cols, rows, w, h = 3, 30, 45, 12, 12
    size = w*h
    if len(codes) != band_count*rows*cols*size:
        raise ValueError("incorrect world map size")
    def sector(i):
        runs = pack_tiles(codes[i*size:(i+1)*size])
        # Over half the world sectors contain one repeated tile. The scalar makes
        # such sectors recognizable without introducing an indexed dictionary.
        return runs[0][0] if len(runs) == 1 and isinstance(runs[0], list) else runs
    bands = [[[sector((b*rows+r)*cols+c) for c in range(cols)] for r in range(rows)]
             for b in range(band_count)]
    return dict(format="uw2-worldmap-rle-v2", sectorColumns=cols, sectorRows=rows,
                sectorWidth=w, sectorHeight=h, runFields=["tileCode", "length"], bands=bands)


def entrances_from_slots(slots):
    if len(slots) != 2*len(BUILDINGS):
        raise ValueError("incorrect number of port entrance coordinates")
    return {name: list(slots[2*i:2*i+2]) for i, name in enumerate(BUILDINGS)}


def portchip_document(tilesets, chip_no):
    limits = [dict(reserved=b0, rightBlockBandStart=p1, leftBlockFrom=p2, rightBlockFrom=p3)
              for b0, p1, p2, p3 in tilesets]
    if any(not 0 <= v < len(limits) for v in chip_no):
        raise ValueError("invalid port tileset number")
    return dict(format="uw2-portchip-v2", collisionLimitsByTileset=limits, portTilesetIds=list(chip_no))


ENCOUNTERS = (
    "loseQuarterCrew", "reduceCaptainsCourage", "loseNonFlagshipAndCaptain",
    "dialogueOnly", "raiseFleetMorale", "halveNonFlagshipPropulsion",
    "clearFleetCargo", "reduceFleetMorale", "halveNonFlagshipDurability", "reduceHeroLuck",
)


def monster_document(raw):
    entries = [dict(x=x, y=y, event=ENCOUNTERS[event]) if (x or y or event) else None
               for x, y, event in struct.iter_unpack("<HHB", raw)]
    return dict(format="uw2-sea-encounters-v2", encounters=entries)


# The fallback art tile for each of the four semantic ground surfaces by style.
SURFACES = ("water", "grass", "sand", "plaza")
SURFACE_CODES = (
    {"water": 63, "plaza": 4, "grass": 10, "sand": 4},
    {"water": 40, "plaza": 5, "grass": 7, "sand": 1},
    {"water": 38, "plaza": 6, "grass": 8, "sand": 6},
    {"water": 41, "plaza": 4, "grass": 6, "sand": 4},
    {"water": 58, "plaza": 4, "grass": 6, "sand": 13},
    {"water": 56, "plaza": 4, "grass": 6, "sand": 10},
    {"water": 35, "plaza": 6, "grass": 8, "sand": 6},
)


def pack_collision(blocked):
    runs = pack_tiles(blocked)
    pairs = [(run, 1) if isinstance(run, int) else run for run in runs]
    if not pairs or any(v not in (0, 1) for v, _ in pairs):
        raise ValueError("collision grid must use 0 and 1")
    # Adjacent runs always alternate; storing the rest of the tile codes is redundant.
    return dict(startsBlocked=bool(pairs[0][0]), runLengths=[n for _, n in pairs])


def unpack_collision(data, size):
    blocked = int(data["startsBlocked"])
    values = bytearray()
    for n in data["runLengths"]:
        if not 1 <= n <= size - len(values):
            raise ValueError(f"invalid collision run length {n}")
        values.extend(bytes([blocked])*n)
        blocked ^= 1
    if len(values) != size:
        raise ValueError(f"collision count {len(values)} != {size}")
    return values


def port_layout_record(port_id, style, base, blocked, ground, doors, buildings):
    size = 96 * 96
    if any(len(layer) != size for layer in (base, blocked, ground)):
        raise ValueError(f"invalid port grid size at port {port_id}")
    surface_tiles = [SURFACE_CODES[style][kind] for kind in SURFACES]
    if any(not 0 <= v < len(surface_tiles) or tile != surface_tiles[v] for v, tile in zip(ground, base)):
        raise ValueError(f" base art at port {port_id} does not match the terrain")
    return dict(portId=port_id, styleId=style, collision=pack_collision(blocked),
                terrainRuns=pack_tiles(ground), entrances=entrances_from_slots(doors),
                buildings=[dict(spriteKey=k, x=x, y=y, width=w, height=h) for k, x, y, w, h in buildings])


def port_layouts_document(ports, styles):
    return dict(format="uw2-port-layouts-v2", tilePx=96, width=96, height=96,
                terrainValues=list(SURFACES), runFields=["tileCode", "length"],
                sceneryPlacementFields=["definitionIndex", "x", "y", "scale"],
                styles=[dict(atlasWidth=style["w"], atlasHeight=style["h"], spriteUvRects=style["sprites"],
                             baseTileCodes=SURFACE_CODES[i])
                        for i, style in enumerate(styles)], ports=ports)


def ship_placement(sprite_idx, x, y, size):
    return dict(spriteIndex=sprite_idx, x=x, y=y, size=size)


def prop_definition(old):
    return dict(id=old["id"], atlasColumn=old["col"], atlasRow=old["row"],
                baseSize=old["size"], renderOnGround=bool(old["ground"]))


def tile_overlay(base, variant):
    w, h = base["width"], base["height"]
    if len(variant) != len(base["ports"]):
        raise ValueError("port count mismatch")
    patches = {}
    for i, (port, tiles) in enumerate(zip(base["ports"], variant)):
        if port["portId"] != i:
            raise ValueError(f"expected base map for port {i}")
        old = unpack_tiles(port["tileRuns"], w*h)
        if len(tiles) != len(old):
            raise ValueError(f"map dimensions at port {i}")
        edits = [[at % w, at // w, val] for at, val in enumerate(tiles) if old[at] != val]
        if edits:
            patches[str(i)] = edits
    return dict(format="uw2-portmap-overlay-v1", count=len(base["ports"]), w=w, h=h,
                tileFields=["x", "y", "tile"], ports=patches)


def za_overlay(base, variant):
    if len(variant["ports"]) != len(base["ports"]):
        raise ValueError("entrance count mismatch")
    patches = {}
    for i, (a, b) in enumerate(zip(base["ports"], variant["ports"])):
        changes = {name: b[name] for name in BUILDINGS if a[name] != b[name]}
        if changes:
            patches[str(i)] = changes
    return dict(format="uw2-za-overlay-v1", count=len(base["ports"]), ports=patches)


def render(doc):
    """One row/record per line instead of one line per byte or number."""
    def compact(v):
        return json.dumps(v, separators=(",", ":"), ensure_ascii=False)
    def lines(v, depth=0):
        if doc.get("format") == "uw2-worldmap-rle-v2" and depth == 3 and isinstance(v, list):
            return compact(v)  # one world sector row per line
        if depth >= 2 and (isinstance(v, dict) or (isinstance(v, list) and (not v or not isinstance(v[0], (list, dict))))):
            return compact(v)
        if isinstance(v, list):
            if not v: return "[]"
            return "[\n" + ",\n".join("  "*(depth+1) + lines(n, depth+1) for n in v) + "\n" + "  "*depth + "]"
        if isinstance(v, dict):
            if not v: return "{}"
            return "{\n" + ",\n".join("  "*(depth+1) + compact(k) + ": " + lines(n, depth+1) for k, n in v.items()) + "\n" + "  "*depth + "}"
        return compact(v)
    return lines(doc) + "\n"


def write_doc(folder, filename, doc):
    (Path(folder) / filename).write_text(render(doc), encoding="utf-8")


def write_gaiden_port_overlays(base_folder, output_folder, port_entries, za_raw):
    base = Path(base_folder)
    read = lambda name: json.loads((base / name).read_text(encoding="utf-8"))
    write_doc(output_folder, "portmap.json", tile_overlay(read("portmap.json"), port_entries))
    write_doc(output_folder, "za_dat.json", za_overlay(read("za_dat.json"), za_document(za_raw)))
