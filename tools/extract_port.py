# extract_port.py — 港口场景用到的原始数据 → web/assets
#   data/za_dat.json  ZA_DAT.DAT 的 101 组具名建筑入口 (原版 x,y；DS:0904, seg0:88a7)
#   gfx/transit.bin   TRANSIT.DAT 原样 (船首像 2b119)
#   data/windcur.json WINDCUR.DAT 的夏季风、冬季风、海流网格 (方向/强度/高两位)
#   gfx/char.bin      CHAR.LZW: 主角 #0..5 各 0x1400 + #6 (0x3C00) 依序相接
#                     (seg0:88e9 把 #主角 读到 [06ce]:0, #6 读到 [06ce]:1400; 精灵格式见 RE_NOTES 第 15 节)
#   gfx/compass.bin   DATA1.LZW #6 (3840 bytes; seg0:8c53 读到 [0c86]+0x3EA0, 罗盘指针 8 张 5 栏×24 行)
#   gfx/portchip.bin  PORTCHIP.LZW 14 项原样相接 (7 组 × (0x7800 图块 + 4 bytes 参数))
#   data/portmap.json PORTMAP.LZW 的 101 张 96×96 港口图块图
# 用法: python extract_port.py <sea2 目录> <web/assets 目录>
import json, os, struct, sys
from legacy_asset_text import asset_text_decoder

DS = 0x38150          # DGROUP 在 MAIN.EXE 加载映像中的线性地址
def ds_tables(sea2, assets=None):
    read_text = asset_text_decoder(assets)
    ex = open(os.path.join(sea2, "MAIN.EXE"), "rb").read(); img = ex[struct.unpack("<H", ex[8:10])[0] * 16:]
    b = lambda o, n: img[DS + o:DS + o + n]
    u16 = lambda o: struct.unpack("<H", b(o, 2))[0]
    def cs(o):
        t = b(o, 64); return read_text(t[:t.index(0)])
    ptrs = lambda o, n: [cs(u16(o + 2 * i)) for i in range(n)]
    assert [u16(0xb2c0 + i * 2) for i in range(25)] == list(range(0xa8, 0xc1))  # 船型说明消息连续，由代码计算
    return {
        # seg0:869f 左右面板
        "fmt": {k: cs(v) for k, v in {"color": 0x8ba2, "year": 0x8ba9, "date": 0x8baf, "clock": 0x8bb6, "fame": 0x8bc4,
                "money": 0x8bc8, "empty": 0x8bd0, "supply": 0x8bd1, "portName": 0x8bd8, "economy": 0x8bde,
                "colony": 0x8b0c, "ally": 0x8b13}.items()},
        # 酒馆 (1fd9:78f5 及子功能, 见 RE_NOTES 第 17 节)
        "tavern": {
            "liquorPrice": list(b(0x07be, 14)),         # DS:07be 每杯价格
            "fmt": {k: cs(v) for k, v in {"girlName": 0x8b6a, "talk2": 0x8b88, "talk3": 0x8b72, "shipName": 0xaef2,
                    "captain": 0xaef8, "crewHdr": 0xaf07, "crew": 0xaf1d, "need": 0xaf2f}.items()},
        },
        # 造新船 / 买旧船 / 改造 (RE_NOTES 20.6..20.8)
        "build": {
            # DS:b268 每个造船地区的可造船型，去除以 FF 结尾的填充。
            "availableShipTypeIds": [list(b(0xb268 + 8 * lv, 8).split(b"\xff", 1)[0]) for lv in range(11)],
            "cannonPrice": [u16(0x080c + 2 * i) for i in range(8)],       # DS:080c 每门砲价格
        },
        # 酒馆 酒吧女郎 (1fd9:7337 及子功能, RE_NOTES 17.8)
        "bargirl": {
            "surveyRange": list(b(0xaf52, 4)),          # DS:af52 调查结果: 种类 k 的舰队编号 [k]..[k+1]
            "fmt": {k: cs(v) for k, v in {"discHdr": 0xb910, "s": 0xb917, "cat": 0xb91a, "imp": 0xb921, "itemHdr": 0xb0e4,
                    "equip": 0xb0ed, "atk": 0xb0fa, "def": 0xb10a, "color0": 0xb11a}.items()},
        },
        # 交易所 (1fd9:52f9 及子功能, RE_NOTES 21)
        "market": {
            "fmt": {"none": cs(0xaec9), "listCap": cs(0xa19d)},
        },
        # 折抵旧船剩余货物重新分配 (0fea:e788 / fe57, RE_NOTES 20.9)
        "leftover": {
            "speedRate": list(b(0x06d8, 25)),                               # DS:06d8 船型速度系数 (1c0a8)
            "gunWeight": [struct.unpack("<h", b(0x07dc + 2 * i, 2))[0] for i in range(8)],   # DS:07dc 每门砲重量 ×10 (seg0:5db1)
            "supplies": ptrs(0xa8f4, 4),                                    # DS:a8f4 水 / 粮食 / 资材 / 弹药
        },
    }

def main(sea2, assets, ls_unpack):
    rd = lambda n: open(os.path.join(sea2, n), "rb").read()
    os.makedirs(os.path.join(assets, "data"), exist_ok=True); os.makedirs(os.path.join(assets, "gfx"), exist_ok=True)
    wr = lambda p, b: open(os.path.join(assets, p), "wb").write(b)
    from geography_data import za_document, wind_document, portchip_document, portmap_document, write_doc
    write_doc(os.path.join(assets, "data"), "za_dat.json", za_document(rd("ZA_DAT.DAT")))
    write_doc(os.path.join(assets, "data"), "windcur.json", wind_document(rd("WINDCUR.DAT")))
    wr("gfx/transit.bin", rd("TRANSIT.DAT"))   # 船首像 (2b119: 偏移 0x1980 + 0x480×船首像, 6 栏 × 48 行 平面交错)
    ch = ls_unpack(rd("CHAR.LZW")); assert [len(p) for p in ch] == [0x1400] * 6 + [0x3c00]
    wr("gfx/char.bin", b"".join(ch))
    d1 = ls_unpack(rd("DATA1.LZW")); assert len(d1[6]) == 0xf00
    wr("gfx/compass.bin", d1[6])
    assert len(d1[9]) == 0x15c0
    wr("gfx/gamble.bin", d1[9])          # 赌博: 扑克牌 (4 花色 + 背面, 各 0x300) 与骰子 (6 面, 各 0x120, 偏移 0xf00)
    pc = ls_unpack(rd("PORTCHIP.LZW")); assert len(pc) == 14
    wr("gfx/portchip.bin", b"".join(pc))
    write_doc(os.path.join(assets, "data"), "portchip.json", portchip_document(pc[1::2], rd("CHIP_NO.DAT")))
    pm = ls_unpack(rd("PORTMAP.LZW")); assert all(len(p) == 0x2400 for p in pm)
    write_doc(os.path.join(assets, "data"), "portmap.json", portmap_document(pm))
    json.dump(ds_tables(sea2, assets), open(os.path.join(assets, "data", "port.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("port assets ok:", len(pm), "maps")

if __name__ == "__main__":
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from uw2lib import ls_unpack
    main(sys.argv[1], sys.argv[2], ls_unpack)
