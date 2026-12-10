# extract_battle.py — 海战 (MAIN.EXE 10f7e 以下, docs/RE_NOTES.md 第 30 节) 用到的原始数据 → web/assets
#   gfx/hdat.bin       HDAT.PUT 原样 (0x7b88 bytes; 0be20 读到 [03ee]:0): 战场图块 13 张 × 0x200 (32×32, 4 平面交错) 起于 0,
#                      船的图 0x1a00 + (种类 × 6 + 方向) × 0x280 (前 0x80 = 1bpp 遮罩 4 栏 × 32 行, 后 0x200 = 4 平面图像)
#   data/battle.json   海战面板、信号、跳转表、小地图点阵、邻格和颜色循环。
#   海岸图块规则由 MAIN.EXE ec77..ed4d 的机器码求值，输出水面邻格的方向。
#   炮种常量在 battle_data.ts；海战调色与船名复用 palette_data.ts / names.shipSlots。
# 用法: python extract_battle.py <sea2 目录> <web/assets 目录>
import json, os, shutil, struct, sys
from legacy_asset_text import asset_text_decoder

DS = 0x38150          # DGROUP 在 MAIN.EXE 加载映像中的线性地址


def coast_table(img):
    """0ebce 的分歧鏈: AX = 鄰格位元組合 (0..255), 從 ec77 執行到寫入圖塊的區塊 (8b5ef4 8bc6 b93400 f7e9 8bf8 c681148e XX) 或預設 (8b5ef4 e9)"""
    WRITE = bytes.fromhex("8b5ef48bc6b93400f7e98bf8c681148e")
    out = {}
    for v in range(256):
        ax, p, zf, sf, of = v, 0xec77, False, False, False
        for _ in range(400):
            op = img[p]
            if op == 0x48:                                   # dec ax
                a, b = ax, 1; ax = (ax - 1) & 0xffff; p += 1
            elif op == 0x2d:                                 # sub ax, imm16
                a, b = ax, struct.unpack("<H", img[p + 1:p + 3])[0]; ax = (ax - b) & 0xffff; p += 3
            else:
                if op == 0xe9: t = (p + 3 + struct.unpack("<h", img[p + 1:p + 3])[0]) & 0xfffff; take = True
                elif op == 0xeb: t = p + 2 + struct.unpack("<b", img[p + 1:p + 2])[0]; take = True
                else:
                    t = p + 2 + struct.unpack("<b", img[p + 1:p + 2])[0]
                    take = {0x75: not zf, 0x74: zf, 0x7d: sf == of, 0x7c: sf != of, 0x7f: (not zf) and sf == of, 0x7e: zf or sf != of}[op]
                if not take:
                    p += 2; continue
                if img[t:t + 16] == WRITE:
                    out[v] = img[t + 16]; break
                if img[t:t + 4] == bytes.fromhex("8b5ef4e9"):
                    break
                p = t; continue
            r = (a - b) & 0xffff; zf = r == 0; sf = bool(r & 0x8000)
            sa = a - (0x10000 if a & 0x8000 else 0); of = not (-32768 <= sa - b <= 32767)
        else:
            raise RuntimeError("coast chain")
    return out


def battle_asset(img, assets):
    b = lambda o, n: img[DS + o:DS + o + n]
    decode = asset_text_decoder(assets)

    def words(address, count, signed=False):
        return list(struct.unpack("<" + ("h" if signed else "H") * count, b(address, 2 * count)))

    def strings(*spans):
        out = {}
        for start, end in spans:
            addr = start
            for raw in b(start, end - start).split(b"\0"):
                if raw:
                    out[f"{addr:04x}"] = decode(raw)
                addr += len(raw) + 1
        return out

    def pointers(start, count):
        return [dict(zip(("offset", "segment"), words(start + 4 * i, 2))) for i in range(count)]

    cycle = [words(0x9c2e + 16 * i, 8) for i in range(4)]
    cycle_pointers = words(0x9c6e, 4)
    assert all(color <= 0xfff for frame in cycle for color in frame)
    assert all(p in range(0x9c2e, 0x9c6e, 16) for p in cycle_pointers)

    # The game reads these two small fixed tables as paired constants in battle_data.ts.
    assert words(0x07ec, 8) == [0, 3, 2, 2, 5, 5, 2, 5]
    assert words(0x07fc, 8) == [0, 20, 14, 10, 10, 4, 4, 20]
    return {
        "coastTiles": [
            {"waterNeighbors": [direction for i, direction in enumerate(("NW", "N", "NE", "W", "E", "SW", "S", "SE"))
                                 if mask & (128 >> i)], "tile": tile}
            for mask, tile in sorted(coast_table(img).items())
        ],
        "seed": {
            "minimapGlyphs": [list(b(0x9bfe + 4 * i, 4)) for i in range(2)],
            "hexNeighbors": [dict(zip(("dx", "evenColumnDy", "oddColumnDy"), words(0x9c06 + 6 * i, 3, signed=True))) for i in range(6)],
            "initialDuelHp": b(0x9c2a, 1)[0],
            "initialWorkBytes": list(b(0x9c2b, 3)),
            "paletteCycle": {
                "framesBgr": [[[c & 15, (c >> 4) & 15, (c >> 8) & 15] for c in frame] for frame in cycle],
                "playOrder": [(p - 0x9c2e) // 16 for p in cycle_pointers],
            },
            "panelText": strings((0x9ca6, 0x9d30)),
            "infoAndSignalText": strings((0x8cd6, 0x8d36), (0x8d52, 0x8df4)),
            "infoCommandPointers": pointers(0x8d36, 7),
            "battleCommandPointers": pointers(0x8df4, 8),
        },
    }


def main(sea2, assets):
    ex = open(os.path.join(sea2, "MAIN.EXE"), "rb").read(); img = ex[struct.unpack("<H", ex[8:10])[0] * 16:]
    os.makedirs(os.path.join(assets, "gfx"), exist_ok=True)
    shutil.copyfile(os.path.join(sea2, "HDAT.PUT"), os.path.join(assets, "gfx", "hdat.bin"))
    J = battle_asset(img, assets)
    json.dump(J, open(os.path.join(assets, "data", "battle.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("battle.json", len(J["coastTiles"]), "coast entries; hdat.bin", os.path.getsize(os.path.join(assets, "gfx", "hdat.bin")))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
