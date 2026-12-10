"""Query or export actual game tile codes from the shipped map data (decimal CSV)."""
import argparse
import csv
import json
import sys
from pathlib import Path

from geography_data import unpack_tiles

ASSETS = Path(__file__).resolve().parents[1] / "web" / "assets"


def document(path):
    return json.loads((ASSETS / path).read_text(encoding="utf-8"))


def port_grid(index, gaiden):
    m = document("data/portmap.json")
    if not 0 <= index < len(m["ports"]):
        raise ValueError("port index out of range")
    w, h = m["width"], m["height"]
    data = unpack_tiles(m["ports"][index]["tileRuns"], w*h)
    if gaiden:
        edits = document("gaiden/data/portmap.json")["ports"].get(str(index), [])
        for x, y, tile in edits:
            data[y*w+x] = tile
    return [data[i:i+w] for i in range(0, len(data), w)]


def world_grid():
    m = document("data/worldmap.json")
    # Original item layout: 3 east/west bands, 45 rows by 30 sectors.
    bands, rows, cols = m["bands"], m["sectorRows"], m["sectorColumns"]
    w, h = m["sectorWidth"], m["sectorHeight"]
    grid = [bytearray(len(bands) * cols * w) for _ in range(rows*h)]
    for b, band in enumerate(bands):
        if len(band) != rows or any(len(row) != cols for row in band):
            raise ValueError("world sector count mismatch")
        for r, row in enumerate(band):
            for c, sector in enumerate(row):
                data = bytes([sector])*(w*h) if isinstance(sector, int) else unpack_tiles(sector, w*h)
                x = (b*cols + c)*w
                for dy in range(h):
                    grid[r*h+dy][x:x+w] = data[dy*w:dy*w+w]
    return grid


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("kind", choices=("port", "world"))
    p.add_argument("--port", type=int, help="port index (0..100)")
    p.add_argument("--gaiden", action="store_true", help="apply Gaiden port overrides")
    p.add_argument("--at", nargs=2, type=int, metavar=("X", "Y"), help="print only the code at X,Y")
    p.add_argument("--csv", type=Path, help="write grid as decimal CSV (default: stdout)")
    args = p.parse_args()
    if (args.kind == "port") != (args.port is not None) or (args.kind == "world" and args.gaiden):
        p.error("choose port --port INDEX [--gaiden], or world")
    if args.at is not None and args.csv:
        p.error("choose --at or --csv")
    try:
        grid = world_grid() if args.kind == "world" else port_grid(args.port, args.gaiden)
    except ValueError as e:
        p.error(str(e))
    if args.at is not None:
        x, y = args.at
        if not (0 <= y < len(grid) and 0 <= x < len(grid[y])):
            p.error(f"coordinates must lie inside {len(grid[0])} × {len(grid)}")
        print(grid[y][x])
    elif args.csv:
        with args.csv.open("w", newline="", encoding="utf-8") as f:
            csv.writer(f).writerows(grid)
    else:
        csv.writer(sys.stdout, lineterminator="\n").writerows(grid)


if __name__ == "__main__":
    main()
