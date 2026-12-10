"""第二批港口建築 (王宮 / 事務所 / 住宅 / 銀行 / 道具店) 用的 MAIN.EXE 常數 → web/assets/data/buildings2.json
可重複執行: python tools/extract_buildings2.py   (需要 tools/work/sea2/MAIN.EXE)
字串使用原版字模對照表解碼；控制碼及原樣位元組沿用 TextCodec 標記。"""
import os, json, struct
from legacy_asset_text import asset_text_decoder
read_text = asset_text_decoder()
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
ex = open(os.path.join(ROOT, "tools", "work", "sea2", "MAIN.EXE"), "rb").read()
code = ex[struct.unpack("<H", ex[8:10])[0] * 16:]
DS = 0x38150
def cb(o):
    b = bytearray()
    while code[DS + o + len(b)]: b.append(code[DS + o + len(b)])
    return bytes(b)
def h(o): return read_text(cb(o))
def raw(o, n): return list(code[DS + o:DS + o + n])
assert raw(0xb4c8, 3) == raw(0xb4dc, 3)  # 制图和测量检查同一组能力。
out = {
    "format": "uw2-building-rules-v2",
    "office": {"jobs": [h(0xb40a), h(0xb413), h(0xb41c), h(0xb425), h(0xb42e)]},
    "palace": {
        "audience": {
            "kingName": h(0x8b62),         # seg0:7e60 「〔%s〕\n」
            "kingTalk": h(0x8b80),         # seg0:7fa8 ESC C0 01 ESC B7
        },
        "regionIncomeDivisor": raw(0xb244, 8),  # 29fe7 势力状况
    },
    "house": {
        "skillStats": {
            "navigation": raw(0xb4c8, 3),  # 2d93a / 2ddb6
            "gunnery": raw(0xb4e0, 3),     # 2def5
        },
    },
}
if __name__ == "__main__":
    dst = os.path.join(ROOT, "web", "assets", "data", "buildings2.json")
    with open(dst, "w", encoding="utf-8") as target:
        json.dump(out, target, ensure_ascii=False, indent=1)
    print("wrote", dst)
