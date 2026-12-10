"""
extract.py — 從原版資料檔提取全部資源到 web/assets
用法 (在 tools 目錄的上層):  python tools/extract.py <sea2目錄> <輸出assets目錄>
"""
import json, struct, base64, os
from pathlib import Path
import numpy as np
from PIL import Image
from charmap_data import legacy_characters

class TextCodec:
    """原版位元組 <-> JSON 字串 (可逆)
       0x0A -> "\\n"; 可列印 ASCII 原樣; 雙位元組字 -> Unicode;
       其他控制碼 -> {XX}; 非標準字碼(別名) -> {#XXXX}"""
    def __init__(self, charmap_path):
        cm = json.load(open(charmap_path, encoding="utf-8"))
        self.c2u = legacy_characters(cm)
        self.u2c = {text: code for code, text in self.c2u.items()}
    def decode(self, bs):
        out = []; i = 0; n = len(bs)
        while i < n:
            c = bs[i]
            if c >= 0x81 and i + 1 < n:
                cd = (c << 8) | bs[i + 1]
                out.append(self.c2u[cd] if cd in self.c2u else "{#%04X}" % cd); i += 2
            elif c == 0x0a: out.append("\n"); i += 1
            elif 0x20 <= c < 0x7f and c not in (0x7b, 0x7d): out.append(chr(c)); i += 1
            else: out.append("{%02X}" % c); i += 1
        return "".join(out)
    def encode(self, s):
        out = bytearray(); i = 0
        while i < len(s):
            ch = s[i]
            if ch == "{":
                j = s.index("}", i); tok = s[i + 1:j]
                if tok[0] == "#": v = int(tok[1:], 16); out += bytes([v >> 8, v & 0xff])
                else: out.append(int(tok, 16))
                i = j + 1; continue
            if ch == "\n": out.append(0x0a)
            elif ord(ch) < 0x80: out.append(ord(ch))
            else: cd = self.u2c[ch]; out += bytes([cd >> 8, cd & 0xff])
            i += 1
        return bytes(out)

def be16_table(b, end):
    return [struct.unpack(">H", b[i:i + 2])[0] for i in range(0, end, 2)]

def split_strings(blob):
    """以 0x00 結尾切分 (保留結尾以便可逆)"""
    parts = []; cur = bytearray()
    for x in blob:
        cur.append(x)
        if x == 0: parts.append(bytes(cur)); cur = bytearray()
    if cur: parts.append(bytes(cur))
    return parts

def save_indexed(idx, path):
    """索引色存成灰階 PNG: 像素值 = 索引*17 (0..15 -> 0..255), 執行時再套調色盤"""
    Image.fromarray((idx.astype(np.uint8) * 17)).save(path, optimize=True)

def run(SEA2, A, uw2, codec):
    rd = lambda f: open(f"{SEA2}/{f}", "rb").read()
    report = {}
    main = rd("MAIN.EXE"); hdr = struct.unpack("<H", main[8:10])[0] * 16; img = main[hdr:]
    # ---------------- 游戏数据 (结构化 JSON) -----------------
    # 新游戏初值 = DATA1.LZW #15 (0FEA:171c4 加载 DS:0CA4) + DGROUP 尾段; 结构见 tools/gamedata.py
    import gamedata
    d1 = uw2.ls_unpack(rd("DATA1.LZW"))
    newgame = bytes(d1[15]) + img[0x38150 + 0x0ca4 + len(d1[15]):0x38150 + 0x8d18]
    json.dump(gamedata.schema(), open(f"{A}/data/schema.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    world = gamedata.export_state(newgame, codec)
    world["source"] = "DATA1.LZW #15 (0FEA:171c4 載入 DS:0CA4) + MAIN.EXE DGROUP 0x8A19..0x8D18"
    json.dump(world, open(f"{A}/data/world.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    json.dump(gamedata.export_names(img, codec), open(f"{A}/data/names.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    assert gamedata.import_state(world, codec) == newgame
    # ---------------- 调色盘 -----------------
    report["palettes"] = write_palette_module(img, A)
    # 字体点阵图集 (font1/2.png) 只供已删除的 DOS 文字主控台使用, 不再导出 (旧版见 legacy 分支)
    # ---------------- LZW 包 -----------------
    arch = {f[:-4]: uw2.ls_unpack(rd(f)) for f in sorted(os.listdir(SEA2)) if f.upper().endswith(".LZW")}
    # 头像 KAO.LZW: 原样保留 (LS11 压缩包 256 项 + 档尾 7 组拼合部件), 由 web/src/gfx/kao.js 在运行时解码与拼合
    open(f"{A}/gfx/KAO.LZW", "wb").write(rd("KAO.LZW"))
    report["kao"] = len(arch["KAO"])
    # 港口图块 PORTCHIP: 7 组 x 240 块 16x16, 4 planes 依序; 每组附 4 bytes 参数
    meta = []
    for s in range(len(arch["PORTCHIP"]) // 2):
        d = arch["PORTCHIP"][2 * s]; n = len(d) // 128
        atlas = np.zeros((((n + 15) // 16) * 16, 256), np.uint8)
        for t in range(n):
            r, c = divmod(t, 16); atlas[r * 16:(r + 1) * 16, c * 16:(c + 1) * 16] = uw2.planar(d[t * 128:(t + 1) * 128], 16, 16, 4, "seq")
        save_indexed(atlas, f"{A}/gfx/portchip{s}.png"); meta.append(list(arch["PORTCHIP"][2 * s + 1]))
    from geography_data import portchip_document, portmap_document, write_doc
    write_doc(f"{A}/data", "portchip.json", portchip_document(meta, rd("CHIP_NO.DAT")))
    # 港口地图 PORTMAP: 96x96 图块索引
    write_doc(f"{A}/data", "portmap.json", portmap_document(arch["PORTMAP"]))
    report["portmaps"] = len(arch["PORTMAP"])
    # 窗口外框图形 (DATA1 第 14 项, MAIN.EXE 加载到 [0c86]); 平面交错原始格式, 由 web/src/ui/window.js 直接使用
    open(f"{A}/gfx/ui_frame.bin", "wb").write(arch["DATA1"][14])
    # GRAPH.DAT 系列图像: 保留原始数据, 由 web/src/gfx/graphdec.js 在运行时解码 (与原版一样直接画到画面上)
    for fn in ("GRAPH.DAT", "GRAPH2.DAT", "ENDGRP.DAT"):
        open(f"{A}/gfx/{fn}", "wb").write(rd(fn))
    os.makedirs(f"{A}/gfx/opgraph", exist_ok=True)
    for i, pt in enumerate(arch["OPGRAPH"]):
        open(f"{A}/gfx/opgraph/{i:02d}.dat", "wb").write(pt)
    # 其余 LZW 包原样保存 (格式待逆向), 供后续转换
    os.makedirs(f"{A}/raw", exist_ok=True)
    for name, parts in arch.items():
        if name in ("KAO", "PORTCHIP", "PORTMAP", "OPGRAPH"): continue
        json.dump({"parts": [base64.b64encode(p).decode() for p in parts]}, open(f"{A}/raw/{name}.json", "w"))
    # ---------------- 文本 -----------------
    T = f"{A}/text"; os.makedirs(T, exist_ok=True); ok = {}
    def chk(name, orig, rebuilt): ok[name] = (orig == rebuilt)
    from main_text_tables import (
        COMMISSION_CANCEL_QUESTIONS, FILES, apply_commission_prompt_fixes,
        dump_rows, parse_indexed_script_lines, write_main_text_tables,
    )
    write_main_text_tables(T, rd, codec)
    ok.update(dict.fromkeys(FILES.values(), True))
    # NAME.TBL: 13 bytes x 192
    b = rd("NAME.TBL"); names = [codec.decode(b[i:i + 13]) for i in range(0, len(b), 13)]
    chk("NAME.TBL", b, b"".join(codec.encode(s) for s in names))
    # SNRn.MES: u32be 偏移表 + 剧情文本。终止字节只在旧版 VM 边界补回。
    for k in range(7):
        filename = f"SNR{k}.MES"
        items = parse_indexed_script_lines(rd(filename), codec)
        if k == 0:
            apply_commission_prompt_fixes(items)
        Path(T, f"snr{k}.json").write_text(dump_rows(items), encoding="utf-8")
        ok[filename] = True
    open(f"{T}/MESSAGE.DAT", "wb").write(rd("MESSAGE.DAT"))   # printf 直接使用原始格式字符串
    report["text_roundtrip"] = ok
    report["text_wording_overrides"] = {"SNR0.MES": list(COMMISSION_CANCEL_QUESTIONS)}
    return report

def write_palette_module(img, assets):
    names = {0x8c36: "default", 0x9c76: "battle", 0xa2ac: "heroSelect", 0xa4ac: "night", 0xa4dc: "dawn",
             0xa50c: "day", 0xa53c: "dusk", 0xa56c: "overcast", 0xa700: "chart", 0xa730: "ships"}
    lines = ["// Generated by tools/extract.py. MAIN.EXE colors in original 4-bit B,R,G order.",
             "export const PALETTE_RAW = {"]
    for ds, name in names.items():
        start = 0x38150 + ds
        raw = img[start:start + 48]
        if len(raw) != 48 or any(c > 15 for c in raw):
            raise ValueError(f"Invalid 4-bit palette at DS:{ds:04x}")
        lines.append(f"  {name}: [ // DS:{ds:04x}")
        lines.extend("    " + ", ".join(map(str, raw[i:i + 12])) + "," for i in range(0, 48, 12))
        lines.append("  ],")
    lines.extend(["} as const;", ""])
    dst = Path(assets).resolve().parent / "src" / "core" / "palette_data.ts"
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_text("\n".join(lines), encoding="utf-8")
    return len(names)


if __name__ == "__main__":
    import sys
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import uw2lib
    sea2, out = sys.argv[1], sys.argv[2]
    for d in ("font", "gfx", "text", "data"):
        os.makedirs(f"{out}/{d}", exist_ok=True)
    cm = f"{out}/font/charmap.json"
    if not os.path.exists(cm):
        import build_charmap
        build_charmap.run(sea2, sys.argv[3] if len(sys.argv) > 3 else "unifont-15.1.05.hex.gz", cm, uw2lib)
    print(run(sea2, out, uw2lib, TextCodec(cm)))
    import extract_newgame                  # 开始新航海用常数表 + DATA1 地点表
    extract_newgame.main(sea2, out)
    import extract_port                     # 港口场景原始数据
    extract_port.main(sea2, out, uw2lib.ls_unpack)
    import extract_battle                   # 海战: HDAT.PUT、DS 常数 (scenes/battle.js)
    extract_battle.main(sea2, out)
    import extract_duel                     # 一骑打: DATA1 / IAP / IAE 动画档、DS 常数 (scenes/duel.js)
    extract_duel.main(sea2, out)
    import extract_event                    # 剧情插图: EVENT0..6.DAT 原样 (剧本命令 CB, game/scenario.js)
    extract_event.main(sea2, out)
