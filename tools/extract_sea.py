# extract_sea.py — 出海与航海用的数据 → web/assets (可重复运行; 不改 tools/extract_port.py)
#   data/worldmap.json WORLDMAP.LZW 3 项解码后的格码: 每项 45 行 × 30 列个「海域格」(24×24 地图格), 每格 12×12 个码 (1 码 = 2×2 地图格)
#                      排列: 项 k (0..2) → 格 i = 列×30 + 栏 → 144 bytes (12 行 × 12), 共 3 × 1350 × 144 bytes
#   gfx/seachip.bin    DATA1.LZW #11 (海上图块 128 块 × 128 bytes + 船只精灵 32×32, 每个 512 bytes), 加载到 [03ee]
#   gfx/seacompass.bin DATA1.LZW #7 (海上罗盘指针 18 × 512 bytes), 加载到 [0c86]+0x3ea0
#   data/sea.json      原版海岸贴图、打开寻址的港口/发现物索引、地形四格图块，及航海/路径/中古船数据。
#                      DATA1 #10 ([03f8]), #12 ([06d0]), #18 ([03fc]) 和 MAIN.EXE 数据段。
#   (WORLDMAP 的格式与解码见 tools/extract_worldmap.py)
# 用法: python tools/extract_sea.py <sea2 目录> <web/assets 目录>   (或 exec 后调用 main(sea2, assets))
import json, os, struct, sys
from legacy_asset_text import asset_text_decoder

DS = 0x38150
HERE = os.path.dirname(os.path.abspath(__file__))

# DS:06d8 速度系数、DS:0718/0720 航向位移保留在 fleet.dsLow；不用重复输出。
STR = {
    "dateColor": 0x8b8f, "n5": 0x8b96, "n5b": 0x8b9a, "n3": 0x8b9e, "day2": 0x8b28, "month": 0x8b32, "speed": 0x8b1a,
    "dialNum": 0x8c1a,
    "captain": 0xb758, "foundPort": 0xb75f, "foundVillage": 0xb76b,   # 30b34 发现
    "assistant": 0xa652, "captainT": 0xa657, "levelUp": 0xa65c, "listSep": 0xa672, "rise": 0xa677,   # 1bc14 升级
    "move": 0xa9c9, "stop": 0xa9d0,                                    # 20ee3 停船 / 出航
    # 1feae 侦察 (舰队数据: 名•姓 / 国名+种类 / 速度 / 航向 / 船名「%-14s」/ 换行)、1fd9c 港口、3119b 指定目的地
    "scName": 0xa93b, "scNation": 0xa943, "scSpeed": 0xa949, "scHead": 0xa95b, "scShip": 0xa96b, "nl": 0xa971,
    "scPort": 0xa92a, "destPrompt": 0xb7be,
    "seaEvent": 0xb777,                                                # 30e9f 海上特殊地点「船长！不得了啦！快看海面上！」
    "lsMark": 0xa183, "lsShip": 0xa187, "lsColor0": 0xa18c, "lsPad": 0xa1c5, "lsWater": 0xa1c7,   # 清单种类 0x0a (148c1) / 0x0b (14bc1)
}


def ls_unpack(b):
    g = {}
    exec(open(os.path.join(HERE, "uw2lib.py"), encoding="utf-8").read(), g)
    return g["ls_unpack"](b)


def main(sea2, assets):
    ex = open(os.path.join(sea2, "MAIN.EXE"), "rb").read(); img = ex[struct.unpack("<H", ex[8:10])[0] * 16:]
    b = lambda o, n: img[DS + o:DS + o + n]
    d1 = ls_unpack(open(os.path.join(sea2, "DATA1.LZW"), "rb").read())
    wp = os.path.join(HERE, "extract_worldmap.py")
    g = {"__name__": "extract_worldmap", "__fi" + "le__": wp}
    exec(compile(open(wp, encoding="utf-8").read(), wp, "exec"), g)
    codes = g["decode_all"](sea2)
    from geography_data import monster_document, worldmap_document, write_doc
    write_doc(os.path.join(assets, "data"), "worldmap.json", worldmap_document(codes))
    open(os.path.join(assets, "gfx", "seachip.bin"), "wb").write(d1[11])
    open(os.path.join(assets, "gfx", "seacompass.bin"), "wb").write(d1[7])
    # DATA1 #12 每半 256 字节；(x+y)%255 只能访问前 255 槽，保留两末字节以便无损回写。
    no_id = lambda value: None if value == 0xff else value
    coast, slots, terrain = d1[10], d1[12], d1[18]
    if (len(coast), len(slots), len(terrain)) != (512, 512, 1024):
        raise ValueError("Unexpected DATA1 sea table dimensions")
    neighbors = [
        {"dx": dx, "dy": dy, "cost": cost, "spriteDirection": sprite}
        for (dx, dy, cost), sprite in zip(struct.iter_unpack("bbb", b(0xae18, 24)), b(0x8b20, 8))
    ]
    if [(row["dx"], row["dy"]) for row in neighbors] != list(zip(
        struct.unpack("8b", b(0x0718, 8)), struct.unpack("8b", b(0x0720, 8))
    )):
        raise ValueError("Path and steering tables have different directions")
    read_text = asset_text_decoder(assets)
    def cs(o):
        t = b(o, 256)
        return read_text(t[:t.index(0)])
    out = {
        "mapTiles": {
            # 邻居 bit 0..7: N, NE, E, SE, S, SW, W, NW。各掩码映射一个贴图编号。
            "coastByLandNeighbors": {"landCenter": list(coast[:256]), "waterCenter": list(coast[256:])},
            "coordinateHash": {
                "ports": [no_id(i) for i in slots[:255]], "discoveries": [no_id(i) for i in slots[256:511]],
                "unusedPortByte": slots[255], "unusedDiscoveryByte": slots[511],
            },
            "terrainTileQuads": [
                {"northWest": nw, "northEast": ne, "southWest": sw, "southEast": se}
                for nw, ne, sw, se in struct.iter_unpack("BBBB", terrain)
            ],
        },
        "navigation": {
            # 航向编号按顺时针 (N, NE, E, SE, S, SW, W, NW)。
            "steps": neighbors,
            # 行/列分别为 dy/dx +1；正中格是未移动的编号 8。
            "headingByDelta": [list(b(o, 3)) for o in (0xae38, 0xae3b, 0xae3e)],
            "dockOffsets": [{"dx": x, "dy": y} for x, y in struct.iter_unpack("bb", b(0xa6e8, 24))],
            "landingOffsets": [
                {"dx": x, "dy": y} for x, y in zip(
                    struct.unpack("<8h", b(0xb92e, 16)), struct.unpack("<8h", b(0xb93e, 16))
                )
            ],
        },
        "usedShipyard": {
            "typeIdsByRegion": [[no_id(i) for i in b(0xa67e + 8 * region, 8)] for region in range(11)],
            "typeIdsByCommerce": list(b(0xa6d6, 18)),
        },
        "str": {k: cs(v) for k, v in STR.items()},
    }
    with open(os.path.join(sea2, "MONSTER.DAT"), "rb") as source:
        write_doc(os.path.join(assets, "data"), "monster.json", monster_document(source.read()))
    p = os.path.join(assets, "data", "sea.json")
    with open(p, "w", encoding="utf-8") as dest:
        # Keep the two 255-slot maps compact while giving structure and records their own lines.
        def compact(value, level=0):
            if isinstance(value, list) and (not value or all(not isinstance(i, (list, dict)) for i in value)):
                return json.dumps(value, ensure_ascii=False)
            if isinstance(value, list):
                return "[\n" + ",\n".join(" " * (level + 1) + json.dumps(i, ensure_ascii=False) for i in value) + "\n" + " " * level + "]"
            if isinstance(value, dict):
                return "{\n" + ",\n".join(
                    " " * (level + 1) + json.dumps(k) + ": " + compact(v, level + 1) for k, v in value.items()
                ) + "\n" + " " * level + "}"
            return json.dumps(value, ensure_ascii=False)
        dest.write(compact(out) + "\n")
    print("->", p, "worldmap", len(codes), "bytes; seachip", len(d1[11]), "seacompass", len(d1[7]))
    return out


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
