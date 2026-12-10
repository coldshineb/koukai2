# extract_newgame.py — 提取「开始新航海」常数与航路节点 → web/assets/data/{newgame,mapnodes}.json
# 用法: python extract_newgame.py <sea2 目录> <web/assets 目录>
# 各表地址见 docs/RE_NOTES.md 第 14 节。
import json, os, struct, sys
from legacy_asset_text import asset_text_decoder

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from uw2lib import ls_unpack
DS = 0x38150          # DGROUP 在加载映像中的线性地址
IMG = b""
def dsbytes(o, n): return IMG[DS + o:DS + o + n]

def u16(o): return struct.unpack("<H", dsbytes(o, 2))[0]
def words(o, n): return [u16(o + 2 * i) for i in range(n)]
def cstr(o, maxlen=64):
    b = dsbytes(o, maxlen); return b[:b.index(0)] if 0 in b else b

def main(sea2, assets):
    global IMG
    ex = open(os.path.join(sea2, "MAIN.EXE"), "rb").read()
    IMG = ex[struct.unpack("<H", ex[8:10])[0] * 16:]
    out = {}
    # 主角选择由 DOM 卡片绘制；DOS 头像矩形和调色盘指针不参与运行。
    # 1637a: 主角介绍消息编号 DS:a36e, 技能 DS:a374 → 技能名表 DS:08ec
    # 技能编号仍使用 names.skills 所定义的索引。
    out["heroes"] = [
        {"introMessageId": intro, "skillId": skill}
        for intro, skill in zip(dsbytes(0xa36e, 6), dsbytes(0xa374, 6))
    ]
    read_text = asset_text_decoder(assets)
    S = {"kbColor2": 0xb652, "kbSpaces": 0xb656, "kbColor0": 0xb65b, "kbPrev": 0xb65f, "kbNext": 0xb668,
         "nameBg7": 0xb714, "markOld": 0xb718, "markNew": 0xb71e, "blank": 0xb72a, "slot": 0xb754}
    # 30735 键盘：光标 10..28 = 1..19 画、29 = 其他。两段字码范围，中间按指定位置跳转。
    spans = zip(words(0xb670, 20), words(0xb6c0, 20), words(0xb698, 20), words(0xb6e8, 20))
    out["nameInput"] = {
        "strings": {k: read_text(cstr(v)) for k, v in S.items()},
        "prompts": {k: read_text(cstr(o)) for k, o in zip(
            ("givenName", "familyName", "shipName", "nickname"), (0xb738, 0xb73f, 0xb746, 0xb74d)
        )},
        "keyboard": {
            "strokeGroups": [
                {"strokes": i if i < 20 else None, "startCode": start, "skipAtCode": gap,
                 "resumeAtCode": resume, "endCodeExclusive": end}
                for i, (start, gap, resume, end) in enumerate(spans, 1)
            ],
            "alphanumeric": {"startCode": u16(0xb710), "endCodeExclusive": u16(0xb712)},
        },
    }
    os.makedirs(os.path.join(assets, "data"), exist_ok=True)
    with open(os.path.join(assets, "data", "newgame.json"), "w", encoding="utf-8") as f: json.dump(out, f, ensure_ascii=False, indent=1)
    # 1667a: DATA1.LZW 第 5 项 = 地点数, 第 4 项 = 地点表 (每笔 16 bytes, +0 x&7fff, +2 y); 1fd9:333a 用来标记已探索地点
    parts = ls_unpack(open(os.path.join(sea2, "DATA1.LZW"), "rb").read())
    n = struct.unpack("<H", parts[5][:2])[0]
    from geography_data import nodes_document, write_doc
    write_doc(os.path.join(assets, "data"), "mapnodes.json", nodes_document(parts[4][:n * 16]))
    print("newgame.json ok; mapnodes", n)

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
