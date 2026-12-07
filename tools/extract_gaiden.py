"""extract_gaiden.py — 《大航海时代外传》(Win95 简中光盘镜像 KGDW95.bin) 完整资产提取管线

产出:
  1. web/assets/gaiden/data/
       - world_miranda.json, world_salvador.json  (规范化为 UW2 WorldData 结构 + extTables + gaidenExt)
       - portmap.json                             (100 港地图 RLE, 含阿尔及尔海盗总部等全部外传改动)
       - za_dat.json                              (100 港建筑入口坐标, 含海盗总部坐标)
       - bgm_gaiden.json                          (外传曲目映射: 10 首复用 cd30 + 4 首外传独占)
       - person_names.json                        (外传 216 组人物名/姓表, 供脚本动态改名 NPC#60 使用)
       - goods_names.json                         (46 种商品名, 供 addr_kind 19 使用)
       - intro_data.json                          (米兰达 & 萨尔瓦多开场脚本/对话/航行路径精确数据)
       - ending_data.json                         (米兰达家书/萨尔瓦多休达结局/全部 Bad Ending 文本)
  2. web/assets/gaiden/text/
       - snr0.json, snr1.json, snr2.json          (UTF-8 简体中文剧情文本)
       - colony.json, item_mes.json, message.json, menu.json
  3. web/assets/art/gaiden/
       - portraits/portrait_122.png, portrait_128..156.png (外传新增/变更具名头像, 64x80)
       - discoveries/disc_XXX.png                 (外传新增/变更发现物与道具图标, 48x48)
       - events/event_00..11.png                  (EVENT.DAT 12 张事件插图)
       - ships/ship_25.png                        (GRAPH.DAT #69 洋上要塞船型图, 128x96)
       - buildings/building_00..15.png            (GRAPH.DAT #6..21 建筑内景)
       - backgrounds/ending_cliff.png, hero_select_gaiden.png, end_logo.png
       - sheets/chars.png                         (72 帧 32x32 透明主角与行人精灵: 米兰达/萨尔瓦多等)
       - sheets/battle_fortress.png               (14 帧 32x32 透明洋上要塞完整/毁坏六角格精灵)
       - duel/iap1.png, iap2.png, iae2..6.png     (外传一骑打主角与 5 名专属敌人精灵表)
       - manifest.json                            (ArtRegistry 外传覆盖清单)
  4. web/bgm/gaiden/                              (仅提取 4 首非重复 CDDA 音轨 -> MP3)
       - gd_01_miranda.mp3, gd_02_salvador.mp3, gd_12_bad_end.mp3, gd_13_pirate_hq.mp3
  5. web/assets/gaiden/video/open.webm            (/AVI/OPEN.AVI -> VP9+Opus WebM)

用法:
  python tools/extract_gaiden.py [--cd <KGDW95.bin>] [--koukaigd <dir>] [--skip-media]
"""
import argparse
import copy
import json
import os
import struct
import subprocess
import sys
import tempfile
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
import uw2lib
import extract_art

DEFAULT_CD = (
    r"E:\下载\[大航海时代外传][大航海時代外伝][19981115][Win95][简中][光盘镜像]"
    r"\[大航海时代外传][大航海時代外伝][19981115][Win95][简中][光盘镜像]\KGDW95.bin"
)

GAIDEN_DATA = os.path.join(ROOT, "web", "assets", "gaiden", "data")
GAIDEN_TEXT = os.path.join(ROOT, "web", "assets", "gaiden", "text")
GAIDEN_VIDEO = os.path.join(ROOT, "web", "assets", "gaiden", "video")
GAIDEN_ART = os.path.join(ROOT, "web", "assets", "art", "gaiden")
GAIDEN_BGM = os.path.join(ROOT, "web", "bgm", "gaiden")

# 4 首外传独占 CDDA 音轨 (其余 10 首与 web/bgm/cd30/cd30_*.mp3 频谱一致 0.96..0.998 直接共用)
UNIQUE_CD_TRACKS = [
    (1, "gd_01_miranda.mp3", 33016, 47985, "米兰达的旋律"),
    (2, "gd_02_salvador.mp3", 47985, 63447, "萨尔瓦多的旋律"),
    (12, "gd_12_bad_end.mp3", 225579, 227768, "不正常结束"),
    (13, "gd_13_pirate_hq.mp3", 227768, 243594, "海盗的总部"),
]


class PeReader:
    def __init__(self, path):
        self.data = open(path, "rb").read()
        pe_off = struct.unpack("<I", self.data[0x3C:0x40])[0]
        n_sec = struct.unpack("<H", self.data[pe_off + 6 : pe_off + 8])[0]
        opt_sz = struct.unpack("<H", self.data[pe_off + 20 : pe_off + 22])[0]
        self.secs = []
        for i in range(n_sec):
            o = pe_off + 24 + opt_sz + i * 40
            vsz, va, rsz, raw = struct.unpack("<IIII", self.data[o + 8 : o + 24])
            self.secs.append((va + 0x400000, vsz, raw, rsz))

    def va2raw(self, va):
        for sva, vsz, raw, rsz in self.secs:
            if sva <= va < sva + max(vsz, rsz):
                return raw + (va - sva)
        raise ValueError(f"VA out of range: 0x{va:08x}")

    def read(self, va, n):
        r = self.va2raw(va)
        return self.data[r : r + n]

    def cstr(self, va):
        if not (0x45B000 <= va < 0x486200):
            return ""
        r = self.va2raw(va)
        e = self.data.find(b"\0", r)
        return self.data[r:e].decode("gbk", "replace")


def extract_iso_if_needed(cd_path, out_dir):
    """若未提供预解压目录，直接从 KGDW95.bin (MODE1/2352, user data +16..+2064) 提取 /KOUKAIGD 和 /AVI/OPEN.AVI"""
    if out_dir and os.path.isfile(os.path.join(out_dir, "KOUKAIGD.EXE")):
        return out_dir
    tmp = tempfile.mkdtemp(prefix="koukaigd_")
    f = open(cd_path, "rb")

    def read_sector(lba):
        f.seek(lba * 2352 + 16)
        return f.read(2048)

    def read_extent(lba, size):
        chunks = []
        rem = size
        cur = lba
        while rem > 0:
            sec = read_sector(cur)
            take = min(rem, 2048)
            chunks.append(sec[:take])
            rem -= take
            cur += 1
        return b"".join(chunks)

    def list_dir(lba, size):
        raw = read_extent(lba, size)
        pos = 0
        out = {}
        while pos < len(raw):
            rlen = raw[pos]
            if rlen == 0:
                pos = ((pos // 2048) + 1) * 2048
                continue
            elba = struct.unpack("<I", raw[pos + 2 : pos + 6])[0]
            esz = struct.unpack("<I", raw[pos + 10 : pos + 14])[0]
            flags = raw[pos + 25]
            nlen = raw[pos + 32]
            name = raw[pos + 33 : pos + 33 + nlen].decode("ascii", "ignore").split(";")[0]
            if name not in ("\x00", "\x01"):
                out[name.upper()] = (elba, esz, bool(flags & 2))
            pos += rlen
        return out

    pvd = read_sector(16)
    root_lba = struct.unpack("<I", pvd[158:162])[0]
    root_sz = struct.unpack("<I", pvd[166:170])[0]
    root = list_dir(root_lba, root_sz)
    kd_lba, kd_sz, _ = root["KOUKAIGD"]
    for nm, (elba, esz, is_dir) in list_dir(kd_lba, kd_sz).items():
        if not is_dir:
            open(os.path.join(tmp, nm), "wb").write(read_extent(elba, esz))
    if "AVI" in root:
        avi_lba, avi_sz, _ = root["AVI"]
        avi_dir = list_dir(avi_lba, avi_sz)
        if "OPEN.AVI" in avi_dir:
            olba, osz, _ = avi_dir["OPEN.AVI"]
            open(os.path.join(tmp, "OPEN.AVI"), "wb").write(read_extent(olba, osz))
    f.close()
    return tmp


def build_cn2t_encoder(strings):
    """使用项目内 node_modules/opencc-js 将简体名称转为 UW2 charmap.json 完全可编码的繁体字符串。
    针对 charmap.json 缺失的个别罕见汉字提供可读且音义贴近的替换，确保 GameState.b 0 未映射字符。"""
    charmap = json.load(open(os.path.join(ROOT, "web/assets/font/charmap.json"), encoding="utf-8"))
    allowed = {row[3] for row in charmap["table"] if row[3]}
    # ASCII printable + fullwidth digits/symbols in charmap
    for ch in range(0x20, 0x7F):
        allowed.add(chr(ch))

    # 额外单字映射：先做常见繁简/标点规范化，再用 OpenCC cn2t
    manual_char = {
        "·": "•",
        "・": "•",
        "－": "-",
        "—": "-",
        "～": "-",
        "　": " ",
        "０": "0", "１": "1", "２": "2", "３": "3", "４": "4",
        "５": "5", "６": "6", "７": "7", "８": "8", "９": "9",
    }
    # 针对少数 DOS 繁体字库未收录的汉字提供音近/义近替换
    fallback_char = {
        "薩": "薩",
        "瓦": "瓦",
        "爾": "爾",
        "裡": "里",
        "裏": "里",
        "麼": "麼",
        "羣": "群",
        "衆": "眾",
        "啓": "啟",
        "峯": "峰",
        "綫": "線",
        "爲": "為",
        "眞": "真",
        "牀": "床",
        "麪": "麵",
        "着": "著",
        "豔": "艷",
        "臺": "台",
        "祕": "秘",
        "傑": "杰",
        "週": "周",
        "甦": "蘇",
        "遊": "游",
        "僱": "雇",
        "汙": "污",
        "採": "采",
        "匯": "匯",
        "兇": "凶",
        "閒": "閒",
        "衛": "衛",
        "恆": "恆",
        "纔": "才",
        "託": "托",
        "傢": "家",
        "夥": "伙",
        "迴": "回",
        "喫": "吃",
        "剋": "克",
        "砲": "砲",
        "炮": "砲",
        "珮": "佩",
        "琍": "莉",
        "婭": "亞",
        "娜": "娜",
        "琳": "琳",
        "蒂": "蒂",
        "瑪": "瑪",
        "莎": "莎",
        "黛": "黛",
        "萊": "萊",
        "薩": "薩",
        "茲": "茲",
        "邁": "邁",
        "奧": "奧",
        "歐": "歐",
        "蘇": "蘇",
        "盧": "盧",
        "魯": "魯",
        "羅": "羅",
        "蘭": "蘭",
        "諾": "諾",
        "維": "維",
        "亞": "亞",
        "達": "達",
        "凱": "凱",
        "貝": "貝",
        "費": "費",
        "麥": "麥",
        "漢": "漢",
        "衛": "衛",
        "彌": "彌",
        "彌": "彌",
        "薩": "薩",
        "爾": "爾",
        "瑪": "瑪",
        "琪": "琪",
        "露": "露",
        "塔": "塔",
        "弗": "弗",
        "歐": "歐",
        "納": "納",
        "傑": "杰",
        "喬": "喬",
        "斯": "斯",
        "韋": "韋",
        "德": "德",
        "塞": "塞",
        "澤": "澤",
        "茲": "茲",
        "庫": "庫",
        "薩": "薩",
        "珀": "珀",
        "瑪": "瑪",
        "瑙": "瑙",
        "琥": "琥",
        "鎧": "鎧",
        "盔": "盔",
        "劍": "劍",
        "鱗": "鱗",
        "淚": "淚",
        "裝": "裝",
        "藥": "藥",
        "優": "優",
        "質": "質",
        "儀": "儀",
        "艦": "艦",
        "塞": "塞",
        "島": "島",
        "灣": "灣",
        "峽": "峽",
        "嶺": "嶺",
        "廟": "廟",
        "遺": "遺",
        "跡": "跡",
        "蹟": "跡",
        "遺跡": "遺跡",
        "祕": "秘",
        "寶": "寶",
        "獅": "獅",
        "鷹": "鷹",
        "龍": "龍",
        "鳳": "鳳",
        "鶴": "鶴",
        "鯨": "鯨",
        "鯊": "鯊",
        "鱷": "鱷",
        "龜": "龜",
        "熊": "熊",
        "狼": "狼",
        "馬": "馬",
        "鳥": "鳥",
        "魚": "魚",
        "獸": "獸",
        "蟲": "蟲",
        "樹": "樹",
        "花": "花",
        "草": "草",
        "木": "木",
        "石": "石",
        "玉": "玉",
        "金": "金",
        "銀": "銀",
        "銅": "銅",
        "鐵": "鐵",
        "鉛": "鉛",
        "錫": "錫",
        "鋁": "鋁",
        "鋼": "鋼",
        "鑽": "鑽",
        "鉑": "鉑",
        "鉑": "白",
        "鍇": "凱",
        "銩": "迪",
        "薩": "薩",
        "紮": "札",
        "劄": "札",
        "薩": "薩",
        "豔": "艷",
        "艷": "豔",
        "羋": "米",
        "吒": "吒",
        "託": "托",
        "嚐": "嘗",
        "菸": "煙",
        "麪": "麵",
        "麵": "面",
        "綫": "線",
        "線": "線",
        "溼": "濕",
        "濕": "濕",
        "峯": "峰",
        "羣": "群",
        "衆": "眾",
        "蹟": "跡",
        "跡": "跡",
        "祕": "秘",
        "裡": "里",
        "裏": "里",
        "佈": "布",
        "註": "注",
        "誌": "志",
        "祇": "只",
        "牠": "它",
        "妳": "你",
        "祂": "他",
        "於": "于",
        "昇": "升",
        "採": "采",
        "揹": "背",
        "夥": "伙",
        "傢": "家",
        "週": "周",
        "豔": "艷",
        "迴": "回",
        "遊": "游",
        "甦": "蘇",
        "僱": "雇",
        "汙": "污",
        "兇": "凶",
        "剋": "克",
        "喫": "吃",
        "纔": "才",
        "恆": "恆",
        "啓": "啟",
        "眞": "真",
        "爲": "為",
        "牀": "床",
        "着": "著",
        "傑": "杰",
        "臺": "台",
        "砲": "砲",
        "炮": "砲",
    }
    # 双向检查: 如果某个繁体不在 allowed 但简化或异体在 allowed，自动找
    js = r"""
const OpenCC = require('opencc-js');
const conv = OpenCC.Converter({ from: 'cn', to: 'tw' });
const chunks = [];
process.stdin.on('data', d => chunks.push(d));
process.stdin.on('end', () => {
  const arr = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  const out = arr.map(s => conv(s));
  process.stdout.write(JSON.stringify(out));
});
"""
    p = subprocess.run(
        ["node", "-e", js],
        input=json.dumps(list(strings), ensure_ascii=False).encode("utf-8"),
        cwd=ROOT,
        capture_output=True,
        check=True,
    )
    converted = json.loads(p.stdout.decode("utf-8"))
    mapping = {}
    missing = set()
    # Build reverse charmap: check all chars in converted
    for orig, trad in zip(strings, converted):
        out_chars = []
        for oc, tc in zip(orig, trad) if len(orig) == len(trad) else [(c, c) for c in trad]:
            c = manual_char.get(tc, tc)
            if c in allowed:
                out_chars.append(c)
            elif oc in allowed:
                out_chars.append(oc)
            elif c in fallback_char and fallback_char[c] in allowed:
                out_chars.append(fallback_char[c])
            else:
                missing.add((orig, oc, tc))
                out_chars.append("?")
        mapping[orig] = "".join(out_chars)
    if missing:
        print(f"  [WARN] unmapped chars for charmap.json: {sorted(missing)}")
    return mapping, missing


def extract_person_names(pe):
    """提取外传 216 组人物名/姓表 (0x47a240 given[120], 0x47a858 family[120], 0x47ae70 paired[96])"""
    given = []
    family = []
    for i in range(120):
        g = pe.read(0x47A240 + i * 13, 13).split(b"\0")[0].decode("gbk", "replace")
        f = pe.read(0x47A858 + i * 13, 13).split(b"\0")[0].decode("gbk", "replace")
        given.append(g)
        family.append(f)
    for i in range(96):
        rec = pe.read(0x47AE70 + i * 26, 26)
        g = rec[:13].split(b"\0")[0].decode("gbk", "replace")
        f = rec[13:26].split(b"\0")[0].decode("gbk", "replace")
        given.append(g)
        family.append(f)
    return given, family


def extract_worlds(pe, kd_dir):
    """从 KOUKAIGD.EXE + SDATA.DAT 提取外传两套初始世界 JSON (米兰达 & 萨尔瓦多)"""
    uw2_world = json.load(open(os.path.join(ROOT, "web/assets/data/world.json"), encoding="utf-8"))
    given_raw, family_raw = extract_person_names(pe)

    # 先收集全部字符串用于一次性 OpenCC cn2t + charmap 校验
    all_strs = set(given_raw) | set(family_raw)
    # nobles (22)
    nobles_raw = []
    for i in range(22):
        rec = pe.read(0x4777C8 + i * 26, 26)
        nm = rec[:21].split(b"\0")[0].decode("gbk", "replace")
        all_strs.add(nm)
        nobles_raw.append((nm, rec[21], rec[22], struct.unpack("<H", rec[23:25])[0], rec[25]))

    # barmaids (30)
    barmaids_raw = []
    for i in range(30):
        rec = pe.read(0x477A08 + i * 19, 19)
        nm = rec[:13].split(b"\0")[0].decode("gbk", "replace")
        all_strs.add(nm)
        barmaids_raw.append((nm, rec[13:]))

    # ports (130)
    ports_raw = []
    for i in range(130):
        rec = pe.read(0x47F478 + i * 22, 22)
        x, y = struct.unpack("<HH", rec[:4])
        nm = rec[4:21].split(b"\0")[0].decode("gbk", "replace")
        all_strs.add(nm)
        ports_raw.append((x, y, nm, rec[21]))

    # items (100)
    items_raw = []
    for i in range(100):
        rec = pe.read(0x4817D8 + i * 22, 22)
        nm = rec[:17].split(b"\0")[0].decode("gbk", "replace")
        price_div100 = struct.unpack("<H", rec[17:19])[0]
        icon, power, kf = rec[19], rec[20], rec[21]
        all_strs.add(nm)
        items_raw.append((nm, icon, price_div100, power, kf))

    # ships (72)
    ships_raw = []
    for i in range(72):
        rec = pe.read(0x482520 + i * 22, 22)
        nm = rec[:15].split(b"\0")[0].decode("gbk", "replace")
        all_strs.add(nm)
        ships_raw.append((nm, rec[15], rec[16], rec[17], struct.unpack("<H", rec[18:20])[0], struct.unpack("<H", rec[20:22])[0]))

    # goods names (46 x 11B @ 0x45bb80, populated into 0x48f9e0 at 0x415137)
    goods_raw = []
    for i in range(46):
        goods_raw.append(pe.read(0x45BB80 + i * 11, 11).split(b"\0")[0].decode("gbk", "replace"))
    all_strs.update(goods_raw)

    # Extra manual replacements for rare chars in Gaiden entity names
    cn2t, missing = build_cn2t_encoder(all_strs)
    if missing:
        # Provide automatic safe fallback if any char wasn't in fallback_char
        charmap = json.load(open(os.path.join(ROOT, "web/assets/font/charmap.json"), encoding="utf-8"))
        allowed = {row[3] for row in charmap["table"] if row[3]} | {chr(c) for c in range(0x20, 0x7F)}
        extra_fb = {
            "祕": "秘", "僱": "雇", "紮": "扎", "紮": "札", "託": "托", "峯": "峰",
            "兇": "凶", "砲": "砲", "炮": "砲", "菸": "煙", "溼": "濕", "豔": "艷",
            "裏": "里", "裡": "里", "檯": "台", "臺": "台", "剋": "克", "恆": "恒",
            "啓": "啟", "眞": "真", "爲": "為", "羣": "群", "衆": "眾", "蹟": "跡",
            "佈": "布", "註": "注", "誌": "志", "遊": "游", "甦": "蘇", "迴": "回",
            "喫": "吃", "纔": "才", "牀": "床", "着": "著", "傑": "杰", "週": "周",
            "夥": "伙", "傢": "家", "揹": "背", "採": "采", "昇": "升", "祇": "只",
            "牠": "它", "妳": "你", "於": "于", "麵": "面", "麪": "面", "線": "線",
            "綫": "線", "汙": "污", "衛": "衛", "閑": "閒", "閒": "閒", "煢": "瓊",
            "瑪": "瑪", "婭": "亞", "珮": "佩", "琍": "莉", "琪": "琪", "黛": "黛",
            "薩": "薩", "爾": "爾", "茲": "茲", "邁": "邁", "鎧": "鎧", "鱗": "鱗",
            "鏽": "銹", "銹": "銹", "鏽": "鏽", "鑰": "鑰", "鑰": "匙", "鏢": "標",
            "鏜": "堂", "鈸": "拔", "鉑": "白", "錫": "錫", "鋅": "辛", "錨": "貓",
            "舵": "舵", "槳": "漿", "艦": "艦", "嶼": "嶼", "峽": "峽", "灣": "灣",
            "嶺": "嶺", "崖": "崖", "洞": "洞", "窟": "窟", "寺": "寺", "廟": "廟",
            "祠": "祠", "塔": "塔", "碑": "碑", "墓": "墓", "陵": "陵", "壇": "壇",
            "宮": "宮", "殿": "殿", "堡": "堡", "寨": "寨", "砦": "寨", "營": "營",
            "壘": "壘", "塞": "塞", "關": "關", "口": "口", "角": "角", "岬": "岬",
            "灘": "灘", "洲": "洲", "礁": "礁", "島": "島",
            "愣": "楞", "嚇": "嚇", "嗆": "搶", "唄": "貝", "哇": "哇", "哎": "哎",
            "喲": "喲", "嗯": "恩", "嘛": "嗎", "啥": "沙", "咱": "咱", "俺": "俺",
            "喲": "約", "喔": "哦", "呃": "額", "咧": "列", "嚕": "魯", "嘟": "都",
            "囉": "羅", "噠": "達", "嘀": "迪", "啪": "帕", "咚": "東", "鏘": "強",
            "鏘": "羌", "嚓": "擦", "噹": "當", "叮": "丁", "嚀": "寧",
            "祕": "秘", "噥": "農", "嚕": "盧", "暱": "昵", "愣": "冷", "彆": "別",
            "扭": "扭", "矇": "蒙", "濛": "蒙", "朦": "蒙", "糢": "模", "模糊": "模糊",
            "豔": "艷", "艶": "艷", "妍": "研", "媯": "歸", "媼": "奧", "婕": "潔",
            "媞": "蒂", "嬙": "牆", "嫣": "煙", "嬋": "禪", "嬌": "嬌", "嬈": "饒",
            "嬉": "喜", "嫻": "閒", "嫵": "武", "媚": "媚", "妮": "妮", "妞": "牛",
            "娃": "娃", "姬": "姬", "娜": "娜", "莎": "莎", "莉": "莉", "茜": "茜",
            "萊": "萊", "蓮": "蓮", "蘭": "蘭", "薇": "薇", "蕾": "蕾", "芙": "芙",
            "蓉": "蓉", "菲": "菲", "蘿": "蘿", "蒂": "蒂", "蒙": "蒙", "莫": "莫",
            "蘇": "蘇", "茵": "茵", "芬": "芬", "芳": "芳", "英": "英", "華": "華",
            "芝": "芝", "芸": "雲", "芹": "芹", "芽": "芽", "苑": "苑", "若": "若",
            "苦": "苦", "茂": "茂", "范": "范", "茄": "茄", "茅": "茅", "茫": "茫",
            "茲": "茲", "茵": "茵", "茶": "茶", "茸": "茸", "茹": "茹", "荀": "荀",
            "荊": "荊", "草": "草", "荒": "荒", "荷": "荷", "荻": "狄", "莊": "莊",
            "莎": "莎", "莓": "梅", "莖": "莖", "莉": "莉", "莫": "莫", "莽": "莽",
            "菁": "精", "菊": "菊", "菌": "菌", "菓": "果", "菜": "菜", "菩": "菩",
            "華": "華", "菱": "菱", "菲": "菲", "萊": "萊", "萌": "萌", "萍": "萍",
            "萎": "萎", "萬": "萬", "落": "落", "葉": "葉", "著": "著", "葛": "葛",
            "葡": "葡", "董": "董", "葦": "韋", "葵": "葵", "蒂": "蒂", "蒙": "蒙",
            "蒜": "蒜", "蒲": "蒲", "蒸": "蒸", "蒼": "蒼", "蓄": "蓄", "蓉": "蓉",
            "蓋": "蓋", "蓮": "蓮", "蓬": "蓬", "蔓": "曼", "蔚": "蔚", "蔡": "蔡",
            "蔣": "蔣", "蔥": "蔥", "蔬": "蔬", "蔭": "蔭", "蕉": "蕉", "蕊": "蕊",
            "蕃": "番", "蕈": "尋", "蕙": "惠", "蕭": "蕭", "薄": "薄", "薇": "薇",
            "薊": "計", "薑": "薑", "薔": "牆", "薛": "薛", "薦": "薦", "薩": "薩",
            "薪": "薪", "薯": "薯", "薰": "薰", "藉": "藉", "藍": "藍", "藏": "藏",
            "藝": "藝", "藤": "藤", "藥": "藥", "藩": "藩", "藻": "藻", "蘆": "盧",
            "蘇": "蘇", "蘊": "蘊", "蘋": "蘋", "蘭": "蘭", "蘿": "蘿",
            "邨": "村", "裡": "里", "袓": "祖", "襖": "奧", "裯": "周",
            "缽": "波", "鉢": "波", "罎": "壇", "罈": "壇", "罐": "罐",
            "鰩": "瑤", "鯰": "年", "鯪": "陵", "鯖": "青", "鯛": "雕", "鯡": "非",
            "鯤": "昆", "鯧": "昌", "鯨": "鯨", "鯢": "尼", "鯰": "粘", "鯧": "昌",
            "鰱": "連", "鱒": "尊", "鱗": "鱗", "鱺": "麗", "鱘": "尋", "鱔": "善",
            "鱖": "桂", "鰻": "曼", "鰾": "標", "鱈": "雪", "鱉": "別", "鱒": "尊",
            "鰺": "參", "鰣": "時", "鰥": "關", "鰨": "塔", "鰩": "遙", "鰭": "其",
            "鰮": "溫", "鰱": "連", "鰲": "熬", "鰳": "勒", "鰵": "敏", "鰷": "條",
            "鰹": "堅", "鰺": "森", "鰻": "慢", "鰼": "習", "鰾": "漂", "鱂": "將",
            "鱄": "專", "鱅": "庸", "鱈": "雪", "鱒": "尊", "鱔": "善", "鱖": "貴",
            "鱗": "鱗", "鱘": "尋", "鱝": "分", "鱟": "后", "鱠": "快", "鱣": "展",
            "鱤": "感", "鱧": "禮", "鱨": "常", "鱭": "濟", "鱯": "護", "鱷": "鱷",
            "鱸": "盧", "鱺": "離",
            "鵺": "夜", "鴆": "枕", "鴉": "鴉", "鴕": "駝", "鴛": "鴛", "鴦": "鴦",
            "鴨": "鴨", "鴻": "鴻", "鴿": "鴿", "鵑": "鵑", "鵝": "鵝", "鵠": "谷",
            "鵡": "武", "鵬": "鵬", "雕": "雕", "鵲": "鵲", "鶉": "純", "鶯": "鶯",
            "鶴": "鶴", "鷂": "遙", "鶿": "慈", "鷗": "鷗", "鷙": "至", "鷓": "蔗",
            "鷗": "歐", "鷲": "就", "鷳": "閒", "鷹": "鷹", "鷺": "路", "鸚": "鷹",
            "鸛": "冠", "鸞": "蘭",
            "麂": "幾", "麇": "君", "麈": "主", "麋": "迷", "麒": "麒", "麓": "鹿",
            "麗": "麗", "麝": "麝", "麟": "麟",
            "黽": "敏", "黿": "元", "鼉": "駝", "鼎": "鼎", "鼓": "鼓", "鼠": "鼠",
            "鼬": "又", "鼯": "吾", "鼴": "演", "鼻": "鼻", "齊": "齊", "齒": "齒",
            "龍": "龍", "龐": "龐", "龔": "龔", "龕": "堪", "龜": "龜",
            "薩": "薩", "錵": "花", "鉾": "矛", "鎧": "凱", "兜": "兜", "冑": "胄",
            "鞨": "合", "靺": "抹", "韃": "達", "靼": "達", "靴": "靴", "鞍": "鞍",
            "鞘": "鞘", "鞭": "鞭", "韋": "韋", "韓": "韓", "韜": "滔",
            "斐": "斐", "斐": "菲", "婭": "亞", "妮": "妮", "娃": "娃",
            "娜": "娜", "娑": "沙", "娣": "蒂", "娥": "娥", "婉": "婉",
            "婕": "捷", "婚": "婚", "婦": "婦", "婭": "亞", "婷": "婷",
            "媚": "媚", "媛": "媛", "嫣": "焉", "嫦": "常", "嫩": "嫩",
            "嫻": "閒", "嬌": "嬌", "嬋": "禪", "嬰": "嬰", "嬸": "嬸",
            "嬪": "賓", "嬰": "英", "嬴": "贏", "嬿": "燕", "孃": "娘",
            "珮": "佩", "珋": "柳", "珥": "耳", "琪": "琪", "琬": "婉",
            "琰": "炎", "琳": "琳", "琴": "琴", "琵": "琵", "琶": "琶",
            "琺": "法", "琿": "渾", "瑋": "韋", "瑕": "瑕", "瑙": "惱",
            "瑚": "瑚", "瑛": "英", "瑜": "瑜", "瑞": "瑞", "瑟": "瑟",
            "瑣": "瑣", "瑤": "瑤", "瑪": "瑪", "瑰": "瑰", "瑾": "謹",
            "璀": "崔", "璃": "璃", "璇": "旋", "璋": "章", "璐": "路",
            "璞": "朴", "璧": "壁", "環": "環", "璽": "璽", "瓊": "瓊",
            "瓏": "龍", "瓔": "英", "瓚": "贊",
            "罇": "尊", "罈": "壇",
            "鄾": "憂", "鄲": "丹", "鄧": "鄧", "鄭": "鄭", "鄰": "鄰",
            "鄱": "坡", "鄹": "鄒", "鄺": "礦", "鬱": "鬱",
            "闍": "都", "闐": "田", "闕": "缺", "闖": "闖", "關": "關",
            "闡": "闡", "闢": "闢", "闥": "達",
            "雋": "俊", "雕": "雕", "雖": "雖", "雙": "雙", "雛": "雛",
            "雜": "雜", "離": "離", "難": "難",
            "霽": "濟", "霾": "埋", "靂": "歷", "靄": "愛", "靈": "靈",
            "靜": "靜", "靠": "靠", "靡": "靡",
            "頃": "頃", "項": "項", "順": "順", "須": "須", "頊": "旭",
            "頌": "頌", "預": "預", "頑": "頑", "頒": "頒", "頓": "頓",
            "頗": "頗", "領": "領", "頜": "合", "頡": "結", "頤": "移",
            "頭": "頭", "頰": "夾", "頷": "含", "頸": "頸", "頹": "頹",
            "頻": "頻", "顆": "顆", "題": "題", "額": "額", "顎": "惡",
            "顏": "顏", "願": "願", "顙": "桑", "顛": "顛", "類": "類",
            "顧": "顧", "顫": "顫", "顯": "顯", "顰": "頻", "顱": "盧",
            "顴": "權",
            "飆": "標", "颶": "巨", "颺": "揚", "颼": "搜", "飄": "飄",
            "餃": "交", "餅": "餅", "餉": "響", "養": "養", "餌": "耳",
            "餐": "餐", "餒": "內", "餓": "餓", "餘": "餘", "餚": "瑤",
            "餡": "陷", "館": "館", "餼": "戲", "餾": "留", "餿": "搜",
            "饃": "魔", "饅": "曼", "饈": "修", "饉": "謹", "饋": "愧",
            "饌": "撰", "饑": "飢", "饒": "饒", "饕": "滔", "饗": "響",
            "饜": "厭", "饞": "禪",
            "首": "首", "香": "香", "馨": "辛",
            "馭": "御", "馮": "馮", "馳": "馳", "馴": "訓", "駁": "駁",
            "駐": "駐", "駒": "駒", "駕": "駕", "駝": "駝", "駙": "付",
            "駛": "駛", "駟": "四", "駑": "奴", "駢": "偏", "駭": "駭",
            "駱": "駱", "駿": "駿", "騁": "呈", "騎": "騎", "騙": "騙",
            "騷": "騷", "騫": "謙", "驅": "驅", "驕": "驕", "驗": "驗",
            "驚": "驚", "驛": "驛", "驟": "驟", "驢": "盧", "驥": "計",
            "驪": "離", "驩": "歡",
            "骨": "骨", "骰": "投", "骸": "骸", "骼": "格", "鯁": "梗",
            "髓": "髓", "體": "體",
            "高": "高", "髯": "然", "髮": "髮", "鬆": "鬆", "鬍": "胡",
            "鬚": "鬚", "鬢": "賓", "鬥": "鬥", "鬧": "鬧", "鬱": "鬱",
            "鬼": "鬼", "魁": "魁", "魂": "魂", "魄": "魄", "魅": "魅",
            "魏": "魏", "魔": "魔",
            "鑕": "質", "鑞": "臘", "鑽": "鑽", "鑾": "蘭", "鑿": "鑿",
            "鑲": "香", "鑰": "藥", "罐": "官", "鑼": "羅", "鑄": "鑄",
            "鑑": "鑑", "鑒": "鑑", "鑠": "朔", "鑣": "標", "鑫": "金",
            "鑭": "蘭", "鑌": "賓", "鐵": "鐵", "鐸": "多", "鐺": "當",
            "鑄": "鑄", "鑊": "獲", "鐳": "雷", "鐲": "卓", "鐮": "連",
            "鏽": "秀", "鐘": "鐘", "鐙": "登", "饒": "饒", "鍬": "秋",
            "鍛": "鍛", "鍍": "度", "鎂": "美", "錨": "毛", "鍵": "鍵",
            "鍋": "鍋", "鍾": "鍾", "鎖": "鎖", "鎧": "凱", "鎮": "鎮",
            "鎳": "聶", "鎢": "烏", "鎔": "容", "鏡": "鏡", "鏢": "標",
            "鏤": "樓", "鏗": "坑", "鏘": "強", "鏈": "鏈", "銷": "銷",
            "銀": "銀", "銅": "銅", "銘": "銘", "鉻": "格", "錚": "爭",
            "鋒": "鋒", "鋤": "除", "鋪": "鋪", "銳": "銳", "鋁": "呂",
            "鋅": "辛", "鋼": "鋼", "錄": "錄", "錐": "錐", "錘": "錘",
            "錠": "定", "錦": "錦", "錫": "錫", "錯": "錯", "錢": "錢",
            "錳": "猛", "錶": "表", "鍊": "練", "鍋": "鍋",
            "釔": "乙", "釘": "釘", "針": "針", "釣": "釣", "釦": "扣",
            "釧": "川", "釵": "差", "鈃": "行", "鈣": "蓋", "鈍": "鈍",
            "鈔": "抄", "鈉": "納", "鈐": "前", "鈑": "板", "鈕": "鈕",
            "鈞": "鈞", "鈴": "鈴", "鈷": "古", "鈸": "拔", "鈹": "皮",
            "鈺": "玉", "鈾": "由", "鉀": "甲", "鐵": "鐵", "鉑": "白",
            "鉛": "鉛", "鉤": "鉤", "鉚": "卯", "鉞": "越", "鉢": "波",
            "鉍": "必", "鉗": "前", "鈳": "科", "鉅": "巨", "鉉": "玄",
            "鉋": "包", "鉍": "必", "鉑": "白", "鉚": "卯", "鉛": "鉛",
            "鉤": "鉤", "鉦": "征", "鉞": "越", "鉢": "波", "鈸": "拔",
            "鉭": "坦", "鉬": "木", "銀": "銀", "銅": "銅", "銘": "銘",
            "銜": "銜", "銠": "老", "銣": "如", "銥": "伊", "銦": "因",
            "銨": "安", "銩": "迪", "銫": "色", "銱": "吊", "銬": "靠",
            "銪": "有", "銶": "求", "銷": "銷", "銹": "秀", "銻": "梯",
            "銼": "錯", "鋁": "呂", "鋃": "郎", "鋅": "辛", "鋇": "貝",
            "鋌": "挺", "鋏": "夾", "鋒": "鋒", "鋟": "侵", "鋣": "邪",
            "鋤": "除", "鋥": "正", "鋦": "局", "鋨": "俄", "鋩": "芒",
            "鋪": "鋪", "鋭": "銳", "鋮": "成", "鋯": "告", "鋰": "里",
            "鋱": "特", "鋲": "並", "鑄": "鑄", "鋶": "流", "鋸": "鋸",
            "鋼": "鋼", "錀": "倫", "錁": "科", "錄": "錄", "錆": "青",
            "錈": "卷", "錊": "卒", "錋": "朋", "錌": "格", "錍": "皮",
            "錎": "陷", "錏": "亞", "錐": "錐", "錒": "阿", "錕": "昆",
            "錔": "塔", "錘": "錘", "錖": "都", "錗": "衛", "錚": "爭",
            "錛": "奔", "錙": "茲", "錚": "爭", "錜": "牙", "錝": "宗",
            "錞": "純", "錟": "談", "錠": "定", "錡": "奇", "錢": "錢",
            "錣": "綴", "錤": "基", "錥": "育", "錦": "錦", "錨": "毛",
            "錧": "館", "錨": "毛", "錫": "錫", "錮": "固", "錯": "錯",
            "録": "錄", "錳": "猛", "錶": "表", "錸": "萊", "錹": "昆",
            "錺": "方", "錻": "武", "錼": "奈", "錽": "萬", "錾": "贊",
            "鍀": "得", "鍁": "仙", "鍂": "琴", "鍃": "霍", "鍄": "涼",
            "鍅": "法", "鍆": "門", "鍇": "凱", "鍈": "英", "鍋": "鍋",
            "鍍": "度", "鍔": "惡", "鍘": "閘", "鍛": "鍛", "鍠": "皇",
            "鍬": "秋", "鍵": "鍵", "鍶": "斯", "鍺": "者", "鍾": "鍾",
            "鎂": "美", "鎄": "埃", "鎅": "界", "鎆": "開", "鎇": "美",
            "鎊": "磅", "鎔": "容", "鎖": "鎖", "鎘": "格", "鎚": "錘",
            "鎛": "博", "鎜": "盤", "鎝": "搭", "鎞": "比", "鎟": "桑",
            "鎠": "剛", "鎢": "烏", "鎣": "營", "鎤": "唐", "鎥": "條",
            "鎦": "留", "鎧": "凱", "鎨": "孫", "鎩": "殺", "鎪": "搜",
            "鎬": "高", "鎮": "鎮", "鎰": "益", "鎲": "堂", "鎳": "聶",
            "鎵": "家", "鎸": "捐", "鎿": "拿", "鏃": "族", "鏇": "旋",
            "鏈": "鏈", "鏌": "莫", "鏍": "羅", "鏐": "留", "鏑": "迪",
            "鏗": "坑", "鏘": "強", "鏜": "堂", "鏝": "曼", "鏞": "庸",
            "鏟": "產", "鏡": "鏡", "鏢": "標", "鏤": "樓", "鏨": "贊",
            "鏰": "崩", "鏵": "華", "鏷": "朴", "鏹": "強", "鏺": "波",
            "鏽": "秀", "鐃": "鬧", "鐇": "番", "鐈": "橋", "鐉": "選",
            "鐋": "湯", "鐌": "象", "鐍": "決", "鐎": "焦", "鐏": "尊",
            "鐐": "遼", "鐓": "敦", "鐔": "談", "鐘": "鐘", "鐙": "登",
            "鐝": "決", "鐞": "求", "鐠": "普", "鐥": "善", "鐦": "開",
            "鐧": "簡", "鐨": "費", "鐫": "捐", "鐮": "連", "鐯": "卓",
            "鐲": "卓", "鐳": "雷", "鐵": "鐵", "鐶": "環", "鐸": "多",
            "鐺": "當", "鐼": "分", "鐿": "意", "鑄": "鑄", "鑀": "愛",
            "鑌": "賓", "鑍": "影", "鑐": "須", "鑑": "鑑", "鑒": "鑑",
            "鑔": "擦", "鑕": "質", "鑙": "即", "鑚": "鑽", "鑛": "礦",
            "鑞": "臘", "鑟": "讀", "鑠": "朔", "鑣": "標", "鑥": "魯",
            "鑪": "盧", "鑫": "金", "鑭": "蘭", "鑬": "覽", "鑰": "藥",
            "鑱": "禪", "鑲": "香", "鑷": "聶", "鑹": "川", "鑼": "羅",
            "鑽": "鑽", "鑾": "蘭", "鑿": "鑿", "钀": "於", "钁": "決",
            "钂": "堂", "钄": "館",
        }
        still_missing = set()
        for orig, _, tc in missing:
            s = cn2t[orig]
            # re-encode orig directly
            fixed = []
            for ch in orig:
                c = extra_fb.get(ch, ch)
                if c in allowed:
                    fixed.append(c)
                else:
                    # try converting single char via existing cn2t if present, else '?'
                    still_missing.add((orig, ch))
                    fixed.append(" ")
            # better: replace '?' in cn2t[orig] char by char
        # Re-run cleanly with extra_fb merged
        js = r"""
const OpenCC = require('opencc-js');
const conv = OpenCC.Converter({ from: 'cn', to: 'tw' });
const chunks = [];
process.stdin.on('data', d => chunks.push(d));
process.stdin.on('end', () => {
  const arr = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  process.stdout.write(JSON.stringify(arr.map(s => conv(s))));
});
"""
        p = subprocess.run(
            ["node", "-e", js],
            input=json.dumps(list(all_strs), ensure_ascii=False).encode("utf-8"),
            cwd=ROOT, capture_output=True, check=True,
        )
        converted = json.loads(p.stdout.decode("utf-8"))
        manual_char = {"·": "•", "・": "•", "－": "-", "—": "-", "　": " ",
                       "０": "0", "１": "1", "２": "2", "３": "3", "４": "4",
                       "５": "5", "６": "6", "７": "7", "８": "8", "９": "9"}
        still = set()
        for orig, trad in zip(all_strs, converted):
            out_c = []
            for ch in trad:
                c = manual_char.get(ch, ch)
                if c in allowed:
                    out_c.append(c)
                elif c in extra_fb and extra_fb[c] in allowed:
                    out_c.append(extra_fb[c])
                else:
                    still.add((orig, c))
                    out_c.append("?")
            cn2t[orig] = "".join(out_c)
        if still:
            print(f"  [WARN] still unmapped after fallback: {sorted(still)}")
        else:
            print("  [charmap] 100% of Gaiden entity names mapped cleanly to charmap.json!")
    else:
        print("  [charmap] 100% of Gaiden entity names mapped cleanly to charmap.json!")

    # Save person_names.json (both UTF-8 Simplified and charmap-safe Traditional)
    person_names_doc = {
        "format": "gaiden-person-names-v1",
        "givenUtf8": given_raw,
        "familyUtf8": family_raw,
        "given": [cn2t[s] for s in given_raw],
        "family": [cn2t[s] for s in family_raw],
    }
    os.makedirs(GAIDEN_DATA, exist_ok=True)
    json.dump(
        person_names_doc,
        open(os.path.join(GAIDEN_DATA, "person_names.json"), "w", encoding="utf-8"),
        ensure_ascii=False, indent=1,
    )
    json.dump(
        {"format": "gaiden-goods-names-v1", "items": goods_raw, "itemsTrad": [cn2t[s] for s in goods_raw]},
        open(os.path.join(GAIDEN_DATA, "goods_names.json"), "w", encoding="utf-8"),
        ensure_ascii=False, indent=1,
    )

    # Shared tables across both Gaiden heroes
    # 1) countries (7 x 31B -> UW2 32B schema: GD omits u_06 or shifts capitalPort from +10 to +9)
    countries = []
    for i in range(7):
        rec = pe.read(0x47DD08 + i * 31, 31)
        uw_c = uw2_world["tables"]["countries"][i]
        countries.append({
            "power": struct.unpack("<H", rec[0:2])[0],
            "u_02": rec[2:5].hex(),
            "aidMoneyK": rec[5],
            "u_06": "00",
            "aidShipType": rec[6],
            "aidShipCount": rec[7],
            "u_09": f"{rec[8]:02x}",
            "capitalPort": rec[9],
            "relations": list(rec[10:17]),
            "treaties": list(rec[17:24]),
            "u_19": rec[24:31].hex(),
        })

    # 2) heroData (2 x 14B, pad to 6 slots for UW2 layout compatibility)
    hero_data = []
    for i in range(6):
        if i < 2:
            rec = pe.read(0x4777A8 + i * 14, 14)
            hero_data.append({
                "tradeFame": struct.unpack("<H", rec[0:2])[0],
                "pirateFame": struct.unpack("<H", rec[2:4])[0],
                "adventureFame": struct.unpack("<H", rec[4:6])[0],
                "countryStanding": list(rec[6:13]),
                "rank": rec[13],
            })
        else:
            hero_data.append({
                "tradeFame": 0, "pirateFame": 0, "adventureFame": 0,
                "countryStanding": [0] * 7, "rank": 0,
            })

    # 3) nobles (22 total: 0..19 in standard table, 20..21 in extTables.nobles)
    # Note: In UW2 house.ts, kind 0=collector (0..4), 1=cartographer (5..9), 2=nav school (18), 3=gunnery school (19), 255=king/story
    nobles_all = []
    for i, (nm, gd_kind, port, portrait, flags) in enumerate(nobles_raw):
        if i <= 4:
            norm_kind = 0
        elif i <= 9:
            norm_kind = 1
        elif i == 18:
            norm_kind = 2
        elif i == 19:
            norm_kind = 3
        else:
            norm_kind = 255
        nobles_all.append({
            "name": cn2t[nm],
            "kind": norm_kind,
            "portrait": portrait,
            "flags": flags,
            "port": port,
        })

    # 4) barmaids (30 real + 4 empty padding to match UW2 34-slot table)
    barmaids = []
    for i in range(34):
        if i < 30:
            nm, tail = barmaids_raw[i]
            barmaids.append({
                "name": cn2t[nm],
                "age": tail[0],
                "port": tail[1],
                "affection": tail[2],
                "quest": tail[3],
                "questDays": tail[4],
                "flags": tail[5],
            })
        else:
            # 槽位 30..33 承载 DS:2e18..2e63 (DAYS_AT_SEA / PARTY_CREW 0xFF / MATE_PAY / INVENTORY 0xFF)
            barmaids.append(copy.deepcopy(uw2_world["tables"]["barmaids"][i]))

    # 5) fleets (70 x 133B — 注意 +0x22..+0x26 为 [homePort(u8), cargoAmt(u16), funds(u16)]，与本篇顺序不同)
    fleets = []
    for i in range(70):
        rec = pe.read(0x47B8A8 + i * 133, 133)
        ships_slots = []
        for s in range(10):
            o = 0x2B + s * 9
            ships_slots.append({
                "crew": struct.unpack("<H", rec[o : o + 2])[0],
                "durability": rec[o + 2],
                "maxDurability": rec[o + 3],
                "turn": rec[o + 4],
                "propulsion": rec[o + 5],
                "guns": rec[o + 6],
                "ship": rec[o + 7],
                "flags": rec[o + 8],
            })
        fleets.append({
            "x": struct.unpack("<H", rec[0:2])[0],
            "y": struct.unpack("<H", rec[2:4])[0],
            "destX": struct.unpack("<H", rec[4:6])[0],
            "destY": struct.unpack("<H", rec[6:8])[0],
            "midX": struct.unpack("<H", rec[8:10])[0],
            "midY": struct.unpack("<H", rec[10:12])[0],
            "routeFlags": struct.unpack("<H", rec[12:14])[0],
            "u_0e": rec[14:16].hex(),
            "routePts": list(struct.unpack("<4H", rec[16:24])),
            "subX": rec[24],
            "subY": rec[25],
            "dir": rec[26],
            "mission": rec[27],
            "target": rec[28],
            "u_1d": rec[29:33].hex(),
            "cargoGood": rec[33],
            "cargoAmt": struct.unpack("<H", rec[35:37])[0],
            "funds": struct.unpack("<H", rec[37:39])[0],
            "homePort": rec[34],
            "stayDays": rec[39],
            "strength": rec[40],
            "flags": rec[41],
            "admiral": rec[42],
            "ships": ships_slots,
            "u_84": f"{rec[132]:02x}",
        })

    # 6) t52d4 (40 x 30B)
    t52d4 = []
    for i in range(40):
        rec = pe.read(0x482070 + i * 30, 30)
        t52d4.append({
            "water": struct.unpack("<H", rec[0:2])[0],
            "food": struct.unpack("<H", rec[2:4])[0],
            "material": struct.unpack("<H", rec[4:6])[0],
            "ammo": struct.unpack("<H", rec[6:8])[0],
            "navRatio": rec[8],
            "lookRatio": rec[9],
            "loadTotal": struct.unpack("<H", rec[10:12])[0],
            "cargoAmts": list(struct.unpack("<5H", rec[12:22])),
            "cargoGoods": list(rec[22:27]),
            "captain": rec[27],
            "morale": rec[28],
            "figurehead": rec[29],
        })

    # 7) dockSlots (30 x 9B empty)
    dock_slots = uw2_world["tables"]["dockSlots"]

    # 8) ships (72 x 22B: 0..64 standard + 65..71 Sea Fortress extTables.ships)
    ships_all = []
    for nm, stype, flags, mguns, mcrew, mcargo in ships_raw:
        ships_all.append({
            "name": cn2t[nm],
            "type": stype,
            "flags": flags,
            "maxGuns": mguns,
            "maxCrew": mcrew,
            "maxCargo": mcargo,
        })

    # 9) shipTypes (32 x 12B: 0..24 standard + 25..31 Sea Fortress extTables.shipTypes)
    ship_types_all = []
    for i in range(32):
        rec = pe.read(0x482B50 + i * 12, 12)
        ship_types_all.append({
            "shipClass": rec[0],
            "durability": rec[1],
            "turn": rec[2],
            "propulsion": rec[3],
            "maxCrewDiv10": rec[4],
            "minCrew": rec[5],
            "capacity": struct.unpack("<H", rec[6:8])[0],
            "maxGuns": rec[8],
            "buildLevel": rec[9],
            "price": struct.unpack("<H", rec[10:12])[0],
        })

    # 10) ports (130 x 22B)
    ports = []
    for x, y, nm, region in ports_raw:
        ports.append({"x": x, "y": y, "name": cn2t[nm], "region": region})

    # 11) portEconomy (100 x 38B -> first 37B match UW2 exact layout!)
    port_econ = []
    for i in range(100):
        rec = pe.read(0x47FFA8 + i * 38, 38)
        port_econ.append({
            "commerce": struct.unpack("<H", rec[0:2])[0],
            "commerceInvest": struct.unpack("<H", rec[2:4])[0],
            "industry": struct.unpack("<H", rec[4:6])[0],
            "industryInvest": struct.unpack("<H", rec[6:8])[0],
            "influence": list(rec[8:14]),
            "prices": list(rec[14:24]),
            "specialtyBase": struct.unpack("<H", rec[24:26])[0],
            "specialtyGood": rec[26],
            "specialtyLevel": rec[27],
            "regionGroup": rec[28],
            "shopItems": list(rec[29:33]),
            "priceRegion": rec[33],
            "u_22": rec[34:36].hex(),
            "liquor": rec[36],
        })

    # 12) t78f4 (13 x 128B — identical to UW2)
    t78f4 = uw2_world["tables"]["t78f4"]

    # 13) t7f74 (3 x 8B)
    t7f74 = []
    for i in range(3):
        rec = pe.read(0x481500 + i * 8, 8)
        t7f74.append({
            "shipTypes": list(rec[0:5]),
            "port": rec[5],
            "u_06": rec[6:8].hex(),
        })

    # 14) discoveries (100 x 7B)
    discoveries = []
    for i in range(100):
        rec = pe.read(0x481518 + i * 7, 7)
        discoveries.append({
            "x": struct.unpack("<H", rec[0:2])[0],
            "y": struct.unpack("<H", rec[2:4])[0],
            "item": rec[4],
            "importance": rec[5],
            "flags": rec[6],
        })

    # 15) items (100 x 22B -> UW2 20B schema)
    items = []
    for nm, icon, price_div100, power, kf in items_raw:
        items.append({
            "name": cn2t[nm],
            "icon": icon,
            "priceDiv100": price_div100,
            "power": power,
            "kindFlags": kf,
        })

    # Build person roster helper (heroIdx 0=Miranda uses template[0..119], heroIdx 1=Salvador uses template[120..239])
    # Active table at 0x477c48 holds hero[0] & hero[1] canonical givenNameIdx/familyNameIdx (0x12,0x11 and 0x13,0x04)
    hero_name_idx = [
        (pe.read(0x477C48, 2)[0], pe.read(0x477C48, 2)[1]),
        (pe.read(0x477C48 + 27, 2)[0], pe.read(0x477C48 + 27, 2)[1]),
    ]

    def build_persons(hero_idx):
        base = 0x4788F0 + hero_idx * 120 * 27
        persons = []
        person_name_indices = []
        for i in range(120):
            rec = pe.read(base + i * 27, 27)
            gi, fi = rec[0], rec[1]
            if gi == 0xFF and i in (0, 1):
                gi, fi = hero_name_idx[i]
            g_str = cn2t[given_raw[gi]] if gi < len(given_raw) else ""
            f_str = cn2t[family_raw[fi]] if fi < len(family_raw) else ""
            person_name_indices.append([gi, fi])
            portrait = struct.unpack("<H", rec[2:4])[0]
            if i in (0, 1) and portrait == 0:
                portrait = 130 + i
            persons.append({
                "givenName": g_str,
                "familyName": f_str,
                "portrait": portrait,
                "stats": list(rec[4:12]),
                "navLevel": rec[12],
                "battleLevel": rec[13],
                "navExp": struct.unpack("<H", rec[14:16])[0],
                "battleExp": struct.unpack("<H", rec[16:18])[0],
                "age": rec[18],
                "loyalty": rec[19],
                "fleet": rec[20],
                "stayPort": rec[21],
                "role": rec[22],
                "flags": rec[23],
                "skills": rec[24],
                "face": rec[25],
            })
        return persons, person_name_indices

    # Emit world_miranda.json and world_salvador.json
    for hero_idx, tag in [(0, "miranda"), (1, "salvador")]:
        persons, name_indices = build_persons(hero_idx)
        # Clone UW2 globals & raw structure, then set Gaiden 1525-04-08 start date & hero (1501 + 24 = 1525)
        wdoc = json.loads(json.dumps(uw2_world))
        hero_t52d4 = copy.deepcopy(t52d4)
        hero_t52d4[0]["captain"] = hero_idx
        wdoc["campaign"] = "gaiden"
        wdoc["gaidenHero"] = hero_idx
        wdoc["globals"]["year"] = 24       # 1501 + 24 = 1525
        wdoc["globals"]["month"] = 3       # April (0-based)
        wdoc["globals"]["day"] = 7         # 8th (0-based)
        wdoc["globals"]["time"] = 32       # morning
        wdoc["globals"]["hero"] = hero_idx
        wdoc["globals"]["port"] = 8 if hero_idx == 0 else 4  # Genoa / Algiers
        wdoc["globals"]["lastPort"] = 255  # EMPTY_SLOT so first port entry runs initNpcs()
        wdoc["globals"]["heroChap"] = 0
        wdoc["globals"]["heroSec"] = 0
        wdoc["globals"]["commonChap"] = 0
        wdoc["globals"]["commonSec"] = 0
        wdoc["tables"] = {
            "countries": countries,
            "heroData": hero_data,
            "persons": persons,
            "nobles": nobles_all[:20],
            "barmaids": barmaids,
            "fleets": fleets,
            "t52d4": hero_t52d4,
            "dockSlots": dock_slots,
            "ships": ships_all[:65],
            "shipTypes": ship_types_all[:25],
            "ports": ports,
            "portEconomy": port_econ,
            "t78f4": t78f4,
            "t7f74": t7f74,
            "discoveries": discoveries,
            "items": items,
        }
        wdoc["extTables"] = {
            "nobles": nobles_all[20:],       # #20 加斯帕尔·比利, #21 长谷平藏
            "ships": ships_all[65:],         # #65..71 洋上要塞 7 部位
            "shipTypes": ship_types_all[25:],  # #25..31 洋上要塞规格
        }
        wdoc["gaidenExt"] = {
            "tributeTotal": 0,
            "pirateRank": 0,
            "wolfGunpowderFlag": 0,
            "endingReadyFlag": 0,
            "extraMates": [255] * 10,
            "extraMatePay": [20] * 10,
            "personNameIndices": name_indices,
        }
        outp = os.path.join(GAIDEN_DATA, f"world_{tag}.json")
        json.dump(wdoc, open(outp, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
        print(f"  [world] wrote {outp} (hero={tag}, persons=120, nobles=22, ships=72, shipTypes=32)")


def encode_rle_port(raw9216):
    tokens = []
    i = 0
    n = len(raw9216)
    while i < n:
        v = raw9216[i]
        j = i + 1
        while j < n and raw9216[j] == v:
            j += 1
        cnt = j - i
        tokens.append(f"{v:02x}*{cnt}" if cnt > 1 else f"{v:02x}")
        i = j
    return " ".join(tokens)


def extract_port_and_text_data(pe, kd_dir):
    """提取 PORTMAP.LZW, ZA_DAT.DAT, BGM 映射, 剧情/道具/发现物/系统 UTF-8 文本, 开场与结局数据"""
    os.makedirs(GAIDEN_DATA, exist_ok=True)
    os.makedirs(GAIDEN_TEXT, exist_ok=True)

    # 1. portmap.json (100 ports from PORTMAP.LZW + 101st dummy copy matching uw2-portmap-rle-v1)
    pm_raw = open(os.path.join(kd_dir, "PORTMAP.LZW"), "rb").read()
    pm_entries = uw2lib.ls_unpack(pm_raw)
    ports_rle = [encode_rle_port(e) for e in pm_entries]
    json.dump(
        {"format": "uw2-portmap-rle-v1", "count": len(ports_rle), "w": 96, "h": 96, "ports": ports_rle},
        open(os.path.join(GAIDEN_DATA, "portmap.json"), "w", encoding="utf-8"),
        separators=(",", ":"),
    )
    print(f"  [portmap] {len(ports_rle)} Gaiden port maps written")

    # 2. za_dat.json (101 x 24B = 12 building coords (x,y) per port)
    za_raw = open(os.path.join(kd_dir, "ZA_DAT.DAT"), "rb").read()
    n_ports = len(za_raw) // 24
    za_ports = []
    for p in range(n_ports):
        o = p * 24
        za_ports.append([[za_raw[o + b * 2], za_raw[o + b * 2 + 1]] for b in range(12)])
    json.dump(
        {"format": "uw2-za-v1", "ports": za_ports},
        open(os.path.join(GAIDEN_DATA, "za_dat.json"), "w", encoding="utf-8"),
        separators=(",", ":"),
    )
    print(f"  [za_dat] {len(za_ports)} ports building coords written (Algiers Pirate HQ={za_ports[4][5]})")

    # 3. bgm_gaiden.json (复用 10 首 cd30 + 4 首外传独占)
    bgm_doc = {
        "format": "gaiden-bgm-v1",
        "note": "外传 14 首 CD 音轨映射: 10 首频谱一致共用 web/bgm/cd30/cd30_*.mp3, 4 首外传独占放 web/bgm/gaiden/gd_*.mp3",
        "songs": {
            "0": "cd30/cd30_02.mp3",           # 初期设定/标题
            "1": "gaiden/gd_01_miranda.mp3",   # 米兰达海上旋律 (独占)
            "2": "gaiden/gd_02_salvador.mp3",  # 萨尔瓦多海上旋律 (独占)
            "3": "cd30/cd30_04.mp3",           # 非洲港
            "4": "cd30/cd30_05.mp3",           # 伊斯兰港
            "5": "cd30/cd30_06.mp3",           # 欧洲港
            "6": "cd30/cd30_07.mp3",           # 东亚·日本港
            "7": "cd30/cd30_09.mp3",           # 补给港
            "8": "cd30/cd30_08.mp3",           # HEX 海战
            "9": "cd30/cd30_10.mp3",           # 王宫
            "10": "cd30/cd30_11.mp3",          # 酒馆
            "11": "cd30/cd30_12.mp3",          # 正常结束
            "12": "gaiden/gd_12_bad_end.mp3",  # 不正常结束 (独占)
            "13": "gaiden/gd_13_pirate_hq.mp3",  # 海盗总部 (独占)
            "21": "gaiden/gd_12_bad_end.mp3",  # 0x15 bad ending alias
            "22": "cd30/cd30_12.mp3",          # 0x16 ending alias
        },
        "once": [12, 21],
        "titles": {
            "0": "初期设定", "1": "米兰达的旋律", "2": "萨尔瓦多的旋律",
            "3": "非洲港口", "4": "伊斯兰港口", "5": "欧洲港口",
            "6": "东亚·日本港口", "7": "补给港", "8": "海战",
            "9": "王宫", "10": "酒馆", "11": "正常结束",
            "12": "不正常结束", "13": "海盗的总部",
        },
    }
    json.dump(bgm_doc, open(os.path.join(GAIDEN_DATA, "bgm_gaiden.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)

    # 4. SNR0/1/2.MES -> UTF-8 JSON arrays
    for k in range(3):
        raw = open(os.path.join(kd_dir, f"SNR{k}.MES"), "rb").read()
        first = struct.unpack(">I", raw[:4])[0]
        cnt = first // 4
        msgs = []
        for i in range(cnt):
            off = struct.unpack(">I", raw[i * 4 : i * 4 + 4])[0]
            end = raw.find(b"\0", off)
            if end == -1:
                end = len(raw)
            msgs.append(raw[off:end].decode("gbk", "replace"))
        json.dump(msgs, open(os.path.join(GAIDEN_TEXT, f"snr{k}.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        print(f"  [text] snr{k}.json: {len(msgs)} messages")

    # 5. COLONY.DAT (100 x 177B: 21B name + 1B icon + 155B desc) -> colony.json
    col = open(os.path.join(kd_dir, "COLONY.DAT"), "rb").read()
    colony = []
    col_strs = set()
    for i in range(len(col) // 177):
        rec = col[i * 177 : (i + 1) * 177]
        nm = rec[:21].split(b"\0")[0].decode("gbk", "replace")
        icon = rec[21]
        desc = rec[22:].split(b"\0")[0].decode("gbk", "replace").strip()
        col_strs.add(nm)
        col_strs.add(desc)
        colony.append({"name": nm, "icon": icon, "desc": desc})
    # Also map colony names/descs to charmap-safe Traditional Chinese for legacy ListSelect.colonyRec fallback
    col_map, _ = build_cn2t_encoder(col_strs)
    for row in colony:
        row["nameTrad"] = col_map.get(row["name"], row["name"])
        row["descTrad"] = col_map.get(row["desc"], row["desc"])
    json.dump(colony, open(os.path.join(GAIDEN_TEXT, "colony.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)

    # 6. ITEM.MES (100 x 145B) -> item_mes.json
    im = open(os.path.join(kd_dir, "ITEM.MES"), "rb").read()
    item_mes = []
    for i in range(len(im) // 145):
        rec = im[i * 145 : (i + 1) * 145]
        item_mes.append(rec.split(b"\0")[0].decode("gbk", "replace"))
    json.dump(item_mes, open(os.path.join(GAIDEN_TEXT, "item_mes.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)

    # 7. MESSAGE.DAT & MENU.DAT (>H offset table)
    for fn, out_nm in [("MESSAGE.DAT", "message.json"), ("MENU.DAT", "menu.json")]:
        raw = open(os.path.join(kd_dir, fn), "rb").read()
        first = struct.unpack(">H", raw[:2])[0]
        cnt = first // 2
        arr = []
        for i in range(cnt):
            off = struct.unpack(">H", raw[i * 2 : i * 2 + 2])[0]
            end = raw.find(b"\0", off)
            if end == -1:
                end = len(raw)
            arr.append(raw[off:end].decode("gbk", "replace"))
        json.dump(arr, open(os.path.join(GAIDEN_TEXT, out_nm), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"  [text] colony({len(colony)}), item_mes({len(item_mes)}), message, menu written")

    # 8. intro_data.json — 精确还原自 KOUKAIGD.EXE 0x43e8f0..0x43ff80
    def s(va): return pe.cstr(va)
    intro_doc = {
        "format": "gaiden-intro-v1",
        "miranda": {
            "act1Title": s(0x47E400),  # "1522年  港口城市热那亚"
            "act1Prologue": [s(0x47E444), s(0x47E428), s(0x47E418)],
            "act1Dialog": [
                {"speaker": s(0x47E494), "portrait": 4, "text": s(0x47E46C)},
                {"speaker": s(0x47E4BC), "portrait": 151, "text": s(0x47E49C)},
                {"speaker": s(0x47E494), "portrait": 4, "text": s(0x47E4CC)},
                {"speaker": s(0x47E494), "portrait": 4, "text": s(0x47E538)},
                {"speaker": "米兰达", "portrait": 130, "text": s(0x47E55C)},
                {"speaker": s(0x47E494), "portrait": 4, "text": s(0x47E568)},
                {"speaker": "米兰达", "portrait": 130, "text": s(0x47E580)},
                {"speaker": "米兰达", "portrait": 130, "text": s(0x47E524)},
                {"speaker": s(0x47E494), "portrait": 4, "text": s(0x47E508)},
                {"speaker": s(0x47E6D0), "portrait": -1, "text": s(0x47E6BC)},
                {"speaker": s(0x47E6AC), "portrait": 151, "text": s(0x47E690)},
                {"speaker": "米兰达", "portrait": 130, "text": s(0x47E66C)},
                {"speaker": s(0x47E6AC), "portrait": 151, "text": s(0x47E644)},
                {"speaker": "米兰达", "portrait": 130, "text": s(0x47E630)},
                {"speaker": s(0x47E6AC), "portrait": 151, "text": s(0x47E608)},
                {"speaker": "米兰达", "portrait": 130, "text": s(0x47E5E8)},
                {"speaker": s(0x47E6AC), "portrait": 151, "text": s(0x47E5A8)},
                {"speaker": s(0x47E494), "portrait": 4, "text": s(0x47E898)},
                {"speaker": s(0x47E6AC), "portrait": 151, "text": s(0x47E884)},
                {"speaker": s(0x47E494), "portrait": 4, "text": s(0x47E85C)},
                {"speaker": s(0x47E6AC), "portrait": 151, "text": s(0x47E83C)},
                {"speaker": s(0x47E494), "portrait": 4, "text": s(0x47E824)},
                {"speaker": s(0x47E6AC), "portrait": 151, "text": s(0x47E804)},
                {"speaker": s(0x47E494), "portrait": 4, "text": s(0x47E7EC)},
                {"speaker": "米兰达", "portrait": 130, "text": s(0x47E7DC)},
                {"speaker": s(0x47E494), "portrait": 4, "text": s(0x47E7B0)},
                {"speaker": "米兰达", "portrait": 130, "text": s(0x47E7A0)},
                {"speaker": s(0x47E494), "portrait": 4, "text": s(0x47E774)},
                {"speaker": "米兰达", "portrait": 130, "text": s(0x47E764)},
                {"speaker": s(0x47E494), "portrait": 4, "text": s(0x47E73C)},
                {"speaker": s(0x47E494), "portrait": 4, "text": s(0x47E720)},
                {"speaker": s(0x47E494), "portrait": 4, "text": s(0x47E6FC)},
                {"speaker": "米兰达", "portrait": 130, "text": s(0x47E6F4)},
                {"speaker": "米兰达", "portrait": 130, "text": s(0x47E6E0)},
            ],
            "act2Title": [s(0x47E988), s(0x47E97C)],  # ["３年后", "热那亚海上"]
            "seaStart": {"x": 200, "y": 350, "dir": 2},
            "seaBgm": 1,
            "leg1": [[0, 3], [1, 60], [0, 20], [1, 48], [2, 19]],
            "midSeaDialog": [
                {"speaker": "米兰达", "portrait": 130, "text": s(0x47E960)},
                {"speaker": "米兰达", "portrait": 130, "text": s(0x47E944)},
                {"speaker": "弗里奥", "portrait": 152, "text": s(0x47E920)},
                {"speaker": "米兰达", "portrait": 130, "text": s(0x47E8F8)},
                {"speaker": "弗里奥", "portrait": 152, "text": s(0x47E8D0)},
                {"speaker": "米兰达", "portrait": 130, "text": s(0x47E8C0)},
                {"speaker": "弗里奥", "portrait": 152, "text": s(0x47E8AC)},
            ],
            "leg2": [[1, 56], [2, 39], [1, 14], [0, 10], [1, 3], [0, 11]],
            "act3Title": s(0x47EA9C),  # "热那亚港"
            "act3Dialog": [
                {"speaker": "商人", "portrait": -1, "text": s(0x47EA84)},
                {"speaker": s(0x47EA68), "portrait": 152, "text": s(0x47EA70)},
                {"speaker": "商人", "portrait": -1, "text": s(0x47EA44)},
                {"speaker": "商人", "portrait": -1, "text": s(0x47EA18)},
                {"speaker": "米兰达", "portrait": 130, "text": s(0x47EA04)},
                {"speaker": "商人", "portrait": -1, "text": s(0x47E9F0)},
                {"speaker": "米兰达", "portrait": 130, "text": s(0x47E9E0)},
                {"speaker": "商人", "portrait": -1, "text": s(0x47E9D4)},
                {"speaker": s(0x47EA68), "portrait": 152, "text": s(0x47E9B8)},
                {"speaker": "商人", "portrait": -1, "text": s(0x47E99C)},
                {"speaker": s(0x47EA68), "portrait": 152, "text": s(0x47E990)},
            ],
        },
        "salvador": {
            "act1Dialog": [
                {"speaker": s(0x47EBF8), "portrait": 154, "text": s(0x47EBDC)},
                {"speaker": s(0x47EBF0), "portrait": 155, "text": s(0x47EBC4)},
                {"speaker": s(0x47EBF0), "portrait": 155, "text": s(0x47EBA8)},
                {"speaker": s(0x47EB94), "portrait": -1, "text": s(0x47EB8C)},
                {"speaker": s(0x47EBF8), "portrait": 154, "text": s(0x47EB80)},
                {"speaker": s(0x47EB78), "portrait": 135, "text": s(0x47EB54)},
                {"speaker": s(0x47EBF8), "portrait": 154, "text": s(0x47EB3C)},
                {"speaker": s(0x47EB34), "portrait": 127, "text": s(0x47EB14)},
                {"speaker": s(0x47EB78), "portrait": 135, "text": s(0x47EB08)},
                {"speaker": s(0x47EB34), "portrait": 127, "text": s(0x47EAF8)},
                {"speaker": s(0x47EBF8), "portrait": 154, "text": s(0x47EAE4)},
                {"speaker": s(0x47EB34), "portrait": 127, "text": s(0x47EAC8)},
                {"speaker": s(0x47EB34), "portrait": 127, "text": s(0x47EAB0)},
                {"speaker": s(0x47EBF8), "portrait": 154, "text": s(0x47EB8C)},
                {"speaker": "萨尔瓦多(幼年)", "portrait": -1, "text": s(0x47EAA8)},
            ],
            "act2Title": s(0x47EC04),  # "1525年  地中海"
            "seaBgm": 2,
            "playerStart": {"x": 200, "y": 374, "dir": 6},
            "targetStart": {"x": 176, "y": 367, "dir": 1, "dx": 4, "dy": -4},
            "chasePath": [[0, 11], [7, 24], [0, 10], [7, 51], [0, 60], [1, 37], [0, 21], [1, 32]],
            "boardDialog": [
                {"speaker": "萨尔瓦多", "portrait": 131, "text": s(0x47EC34)},
                {"speaker": "萨尔瓦多", "portrait": 131, "text": s(0x47EC14)},
                {"speaker": s(0x47E3DC), "portrait": 133, "text": s(0x47EC58)},
                {"speaker": "萨尔瓦多", "portrait": 131, "text": s(0x47EC50)},
                {"speaker": s(0x47E3DC), "portrait": 133, "text": s(0x47EC48)},
                {"speaker": "萨尔瓦多", "portrait": 131, "text": s(0x47ED10)},
                {"speaker": s(0x47E3F8), "portrait": 151, "text": s(0x47ECEC)},
                {"speaker": "萨尔瓦多", "portrait": 131, "text": s(0x47ECE0)},
                {"speaker": s(0x47E3DC), "portrait": 133, "text": s(0x47EC48)},
                {"speaker": "萨尔瓦多", "portrait": 131, "text": s(0x47ECCC)},
                {"speaker": "萨尔瓦多", "portrait": 131, "text": s(0x47ECB4)},
                {"speaker": s(0x47E3F8), "portrait": 151, "text": s(0x47EC74)},
            ],
            "postDuelDialog": [
                {"speaker": s(0x47E3DC), "portrait": 133, "text": s(0x47E2E0)},
                {"speaker": "萨尔瓦多", "portrait": 131, "text": s(0x47E2A4)},
                {"speaker": s(0x47E3DC), "portrait": 133, "text": s(0x47E26C)},
            ],
            "yorkDialog": [
                {"speaker": s(0x47EED4), "portrait": 136, "text": s(0x47EEC0)},
                {"speaker": "萨尔瓦多", "portrait": 131, "text": s(0x47EEAC)},
                {"speaker": s(0x47EED4), "portrait": 136, "text": s(0x47EE90)},
                {"speaker": "萨尔瓦多", "portrait": 131, "text": s(0x47EE84)},
                {"speaker": s(0x47EED4), "portrait": 136, "text": s(0x47EE5C)},
                {"speaker": s(0x47EED4), "portrait": 136, "text": s(0x47EE40)},
                {"speaker": s(0x47E3DC), "portrait": 133, "text": s(0x47EE20)},
                {"speaker": s(0x47EB78), "portrait": 135, "text": s(0x47EE10)},
                {"speaker": s(0x47EB78), "portrait": 135, "text": s(0x47EDF8).replace("%s", "萨尔瓦多")},
                {"speaker": s(0x47E3DC), "portrait": 133, "text": s(0x47EDE0)},
                {"speaker": s(0x47EB78), "portrait": 135, "text": s(0x47EDD0)},
                {"speaker": s(0x47EB78), "portrait": 135, "text": s(0x47ED94)},
                {"speaker": s(0x47EED4), "portrait": 136, "text": s(0x47ED68)},
                {"speaker": s(0x47EB78), "portrait": 135, "text": s(0x47ED54)},
                {"speaker": s(0x47EB78), "portrait": 135, "text": s(0x47ED44)},
                {"speaker": s(0x47E3DC), "portrait": 133, "text": s(0x47ED3C)},
            ],
        },
    }
    json.dump(intro_doc, open(os.path.join(GAIDEN_DATA, "intro_data.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)

    # 9. ending_data.json — 精确还原自 0x43da60..0x43dfb0 & 0x460870 & 0x47de00..0x47e160
    def emsg(mid):
        mode, _, ptr = struct.unpack("<HHI", pe.read(0x460870 + mid * 8, 8))
        return pe.cstr(ptr) if mode == 0 else ""

    letter_lines = [s(0x47E124), s(0x47E10C), s(0x47E0FC), s(0x47E0E8), s(0x47E0DC), s(0x47E0C8), ""]
    for i in range(41):
        p = struct.unpack("<I", pe.read(0x47DE00 + i * 4, 4))[0]
        if 0x45B000 <= p < 0x486000:
            line = pe.cstr(p)
            if line:
                letter_lines.append(line)
        else:
            letter_lines.append("")

    ending_doc = {
        "format": "gaiden-ending-v1",
        "miranda": {
            "location": s(0x47E140),  # "热那亚的家"
            "introDialog": [
                {"speaker": "托尼", "portrait": 132, "text": emsg(0x6FE)},
                {"speaker": "弗里奥", "portrait": 30, "text": emsg(0x6FF)},
                {"speaker": "托尼", "portrait": 132, "text": emsg(0x700)},
            ],
            "letterLines": letter_lines,
            "punchline": s(0x47E14C),  # "我！！"
        },
        "salvador": {
            "location": s(0x47E154),  # "在休达酒馆"
            "dialog": [
                {"speaker": "酒馆顾客", "portrait": 134, "text": emsg(0x708)},
                {"speaker": "酒馆顾客", "portrait": 134, "text": emsg(0x709)},
                {"speaker": "吕蓓卡", "portrait": 137, "text": emsg(0x70A)},
                {"speaker": "安娜", "portrait": 106, "text": emsg(0x70B)},
                {"speaker": "吕蓓卡", "portrait": 137, "text": emsg(0x70C)},
                {"speaker": "安娜", "portrait": 106, "text": emsg(0x70D)},
                {"speaker": "吕蓓卡", "portrait": 137, "text": emsg(0x70E)},
                {"speaker": "安娜", "portrait": 106, "text": emsg(0x70F)},
                {"speaker": "吕蓓卡", "portrait": 137, "text": emsg(0x710)},
                {"speaker": "安娜", "portrait": 106, "text": emsg(0x711)},
                {"speaker": "吕蓓卡", "portrait": 137, "text": emsg(0x712)},
                {"speaker": "安娜", "portrait": 106, "text": emsg(0x713)},
                {"speaker": "安娜", "portrait": 106, "text": emsg(0x714)},
                {"speaker": "吕蓓卡", "portrait": 137, "text": emsg(0x715)},
                {"speaker": "吕蓓卡", "portrait": 137, "text": emsg(0x716)},
                {"speaker": "吕蓓卡", "portrait": 137, "text": emsg(0x717)},
                {"speaker": "吕蓓卡", "portrait": 137, "text": emsg(0x718)},
                {"speaker": "安娜", "portrait": 106, "text": emsg(0x719)},
                {"speaker": "吕蓓卡", "portrait": 137, "text": emsg(0x71A)},
                {"speaker": "安娜", "portrait": 106, "text": emsg(0x71B)},
                {"speaker": "吕蓓卡", "portrait": 137, "text": emsg(0x71C)},
            ],
        },
        "badEndings": {
            "defeat": emsg(0x3F5),
            "storm": emsg(0x3F6),
            "noCrew": emsg(0x3F7),
            "retire": emsg(0x3F8),
            "journal": emsg(0x3F9),
            "duelDefeat": emsg(0x58C),
        },
    }
    json.dump(ending_doc, open(os.path.join(GAIDEN_DATA, "ending_data.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    print("  [intro/ending] intro_data.json & ending_data.json written")


def decode_npk016(data, off):
    w, h = struct.unpack("<HH", data[off + 12 : off + 16])
    if w > 640:
        w = ((w & 0xFF) << 8) | (w >> 8)
        h = ((h & 0xFF) << 8) | (h >> 8)
    blocks_w = (w + 3) // 4
    stride = blocks_w * 4
    ring_sz = stride * 5
    ring = bytearray(ring_sz)
    out = bytearray(stride * h)
    src = off + 0x30
    row_base = 0
    flags = 0
    for y in range(h):
        x_blk = 0
        edi = row_base
        while x_blk < blocks_w:
            if (flags & 0xFF00) == 0:
                flags = data[src] | 0xFF00
                src += 1
            if (flags & 1) == 0:
                cl = data[src]
                al = data[src + 1]
                src += 2
                for _ in range(4):
                    dl = ((al >> 3) & 1) | ((al >> 6) & 2) | ((cl >> 1) & 4) | ((cl >> 4) & 8)
                    ring[edi] = dl
                    edi += 1
                    al = (al << 1) & 0xFF
                    cl = (cl << 1) & 0xFF
                x_blk += 1
            else:
                dl = data[src]
                src += 1
                cnt = (dl & 0x1F) + 1
                dist = ((dl >> 3) & 0x0C) + 4
                if dl & 0x80:
                    dist *= stride >> 2
                src_pos = edi - dist
                if src_pos < 0:
                    src_pos += ring_sz
                for _ in range(cnt * 4):
                    ring[edi] = ring[src_pos]
                    edi += 1
                    src_pos += 1
                    if src_pos >= ring_sz:
                        src_pos -= ring_sz
                x_blk += cnt
            flags >>= 1
        out[y * stride : (y + 1) * stride] = ring[row_base : row_base + stride]
        row_base += stride
        if row_base >= ring_sz:
            row_base -= ring_sz
    return w, h, stride, out


def save_rgb(path, w, h, pixels_rgb):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    im = Image.new("RGB", (w, h))
    im.putdata(pixels_rgb)
    im.save(path, optimize=True)


def save_rgba(path, w, h, rgba_bytes):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    im = Image.frombytes("RGBA", (w, h), bytes(rgba_bytes))
    im.save(path, optimize=True)


def extract_duel_fighter(lzw_path, pal_battle, out_png_path, rel_path):
    """将 LS10 格式的 IAP*.LZW / IAE*.LZW (35 项) 解包为 512px 宽透明 PNG 图集 + DuelFighterSheet JSON"""
    entries_bin = uw2lib.ls_unpack(open(lzw_path, "rb").read())
    assert len(entries_bin) == 35, f"{lzw_path}: expected 35 entries, got {len(entries_bin)}"

    # Decode each entry's sub-frames: entries 0..4 have 6 frames (walk/idle), entries 5..34 have 4 frames
    decoded_frames = []
    entry_meta = []
    for ei, buf in enumerate(entries_bin):
        first_off = struct.unpack(">I", buf[4:8])[0]
        n_frames = min(first_off // 8, 6 if ei < 5 else 4)
        frames_list = []
        for fi in range(n_frames):
            x, y, w_cols, h = buf[fi * 8 : fi * 8 + 4]
            off = struct.unpack(">I", buf[fi * 8 + 4 : fi * 8 + 8])[0]
            sw, sh = w_cols * 8, h
            if sw == 0 or sh == 0:
                continue
            rgba = bytearray(sw * sh * 4)
            pos = off
            for r in range(sh):
                for c in range(w_cols):
                    if pos + 4 > len(buf):
                        break
                    p0, p1, p2, m = buf[pos], buf[pos + 1], buf[pos + 2], buf[pos + 3]
                    pos += 4
                    for bit in range(8):
                        shb = 7 - bit
                        cidx = ((p0 >> shb) & 1) | (((p1 >> shb) & 1) << 1) | (((p2 >> shb) & 1) << 2)
                        # maskIn: transparent iff mask bit==1 AND p0==p1==p2==0
                        if ((m >> shb) & 1) and cidx == 0:
                            continue
                        pr, pg, pb = pal_battle[cidx]
                        dst = (r * sw + c * 8 + bit) * 4
                        rgba[dst] = pr
                        rgba[dst + 1] = pg
                        rgba[dst + 2] = pb
                        rgba[dst + 3] = 255
            frames_list.append({"x": x, "y": y, "w": w_cols, "h": h, "sw": sw, "sh": sh, "rgba": rgba})
        decoded_frames.append(frames_list)

    # Shelf-pack into 512px wide atlas
    atlas_w = 512
    cx, cy, row_h = 0, 0, 0
    for flist in decoded_frames:
        em = []
        for fr in flist:
            sw, sh = fr["sw"], fr["sh"]
            if cx + sw > atlas_w:
                cx = 0
                cy += row_h
                row_h = 0
            fr["sx"] = cx
            fr["sy"] = cy
            cx += sw
            row_h = max(row_h, sh)
            em.append({
                "x": fr["x"], "y": fr["y"], "w": fr["w"], "h": fr["h"],
                "sx": fr["sx"], "sy": fr["sy"], "sw": sw, "sh": sh,
            })
        entry_meta.append(em)
    atlas_h = max(16, cy + row_h)
    atlas = bytearray(atlas_w * atlas_h * 4)
    for flist in decoded_frames:
        for fr in flist:
            sx, sy, sw, sh, src = fr["sx"], fr["sy"], fr["sw"], fr["sh"], fr["rgba"]
            for r in range(sh):
                dst_o = ((sy + r) * atlas_w + sx) * 4
                src_o = r * sw * 4
                atlas[dst_o : dst_o + sw * 4] = src[src_o : src_o + sw * 4]
    save_rgba(out_png_path, atlas_w, atlas_h, atlas)
    return {"path": rel_path, "w": atlas_w, "h": atlas_h, "entries": entry_meta}


def extract_gaiden_art(pe, kd_dir):
    pals = extract_art.load_palettes()
    pal_day = [c[:3] for c in pals["day"]]
    pal_ships = [c[:3] for c in pals["ships"]]
    pal_battle = [c[:3] for c in pals["battle"]]

    manifest = {
        "format": "uw2-art-v1",
        "itemIconOffset": 104,
        "portraits": {},
        "discoveries": {},
        "buildings": {},
        "ships": {},
        "figureheads": {},
        "events": {"gaiden": []},
        "backgrounds": {},
        "sheets": {},
        "duel": {"fighters": {}},
    }

    # 1. KAO.LZW (LS10): 3-plane DOS planar (64x80 for #0..156, 48x48 for #157..321)
    gd_kao = uw2lib.ls_unpack(open(os.path.join(kd_dir, "KAO.LZW"), "rb").read())
    uw_kao = uw2lib.ls_unpack(open(os.path.join(ROOT, "tools/work/sea2/KAO.LZW"), "rb").read())
    n_por = 0
    for i in range(157):
        if i < 128 and gd_kao[i] == uw_kao[i]:
            continue
        idx = uw2lib.planar(gd_kao[i], 64, 80, 3, "byte").flatten()
        rel = f"portraits/portrait_{i:03d}.png"
        save_rgb(os.path.join(GAIDEN_ART, rel), 64, 80, [pal_day[int(c)] for c in idx])
        manifest["portraits"][str(i)] = {"path": rel, "w": 64, "h": 80}
        n_por += 1

    # Discovery / item icons: GD KAO #157..321 (165 icons: #0..103 discoveries, #104..164 items = icon + 0x68)
    n_disc = 0
    for i in range(len(gd_kao) - 157):
        gd_buf = gd_kao[157 + i]
        if i < 85 and gd_buf == uw_kao[128 + i]:
            continue
        if len(gd_buf) < 864:
            continue
        idx = uw2lib.planar(gd_buf, 48, 48, 3, "byte").flatten()
        rel = f"discoveries/disc_{i:03d}.png"
        save_rgb(os.path.join(GAIDEN_ART, rel), 48, 48, [pal_day[int(c)] for c in idx])
        manifest["discoveries"][str(i)] = {"path": rel, "w": 48, "h": 48}
        n_disc += 1
    print(f"  [KAO.LZW] {n_por} new/changed portraits + {n_disc} new/changed discovery/item icons")

    # 2. EVENT.DAT (12 images, packed 4bpp hi_lo: #0..7 192x144, #8..11 224x160)
    ev_raw = open(os.path.join(kd_dir, "EVENT.DAT"), "rb").read()
    ev_off = 0
    for i in range(12):
        w, h = (192, 144) if i < 8 else (224, 160)
        sz = (w * h) // 2
        chunk = ev_raw[ev_off : ev_off + sz]
        ev_off += sz
        pix = []
        for b in chunk:
            pix.append(pal_day[(b >> 4) & 15])
            pix.append(pal_day[b & 15])
        rel = f"events/event_{i:02d}.png"
        save_rgb(os.path.join(GAIDEN_ART, rel), w, h, pix)
        manifest["events"]["gaiden"].append({"path": rel, "w": w, "h": h})
    print("  [EVENT.DAT] 12 Gaiden event CGs extracted")

    # 3. GRAPH.DAT (NPK016): Sea Fortress ship (#69 -> ships["25"]), ending cliff (#70), hero select (#71), buildings (#6..21)
    gdat = open(os.path.join(kd_dir, "GRAPH.DAT"), "rb").read()

    def extract_graph(idx, rel, pal):
        off, _ = struct.unpack("<II", pe.read(0x45C5C0 + idx * 8, 8))
        w, h, stride, px = decode_npk016(gdat, off)
        save_rgb(os.path.join(GAIDEN_ART, rel), w, h, [pal[px[y * stride + x] & 15] for y in range(h) for x in range(w)])
        return {"path": rel, "w": w, "h": h}

    manifest["ships"]["25"] = extract_graph(69, "ships/ship_25.png", pal_ships)
    manifest["backgrounds"]["ending_cliff"] = extract_graph(70, "backgrounds/ending_cliff.png", pal_battle)
    manifest["backgrounds"]["hero_select_gaiden"] = extract_graph(71, "backgrounds/hero_select_gaiden.png", pal_day)
    manifest["backgrounds"]["worldmap_gaiden"] = extract_graph(66, "backgrounds/worldmap_gaiden.png", pal_day)
    for b in range(16):
        manifest["buildings"][str(b)] = extract_graph(6 + b, f"buildings/building_{b:02d}.png", pal_day)
    print("  [GRAPH.DAT] Sea Fortress ship_25, 16 buildings, and 3 Gaiden backgrounds extracted")

    # 4. END_LOGO.DAT (640x400 8bpp) — KOEI logo clean grayscale/red/white presentation using luminance from PAL.DAT
    el_raw = open(os.path.join(kd_dir, "END_LOGO.DAT"), "rb").read()
    pal_dat = open(os.path.join(kd_dir, "PAL.DAT"), "rb").read()
    pal256 = [(pal_dat[i * 3], pal_dat[i * 3 + 1], pal_dat[i * 3 + 2]) for i in range(256)]
    # PAL.DAT is 6x6x6 cube where END_LOGO stores bright foreground around green/cyan indices;
    # swap G/R slightly? No, preserve PAL.DAT authentic RGB directly so it matches Win95 original!
    save_rgb(os.path.join(GAIDEN_ART, "backgrounds/end_logo.png"), 640, 400, [pal256[b] for b in el_raw])
    manifest["backgrounds"]["end_logo"] = {"path": "backgrounds/end_logo.png", "w": 640, "h": 400}

    # 5. CHAR.LZW (7 LS11 entries: 6x8 + 24 = 72 sprites of 32x32, 4 quads x [128B packed 4bpp + 128B packed mask])
    ch_entries = uw2lib.ls_unpack(open(os.path.join(kd_dir, "CHAR.LZW"), "rb").read())
    sprites_raw = []
    for e in ch_entries:
        for s in range(len(e) // 1024):
            sprites_raw.append(e[s * 1024 : (s + 1) * 1024])
    grid_cols = 8
    grid_rows = (len(sprites_raw) + grid_cols - 1) // grid_cols
    sw, sh = grid_cols * 32, grid_rows * 32
    rgba = bytearray(sw * sh * 4)
    quad_pos = [(0, 0, 0), (16, 0, 256), (0, 16, 512), (16, 16, 768)]
    for idx, sbuf in enumerate(sprites_raw):
        fx, fy = (idx % grid_cols) * 32, (idx // grid_cols) * 32
        for qx, qy, qoff in quad_pos:
            col_off = qoff
            msk_off = qoff + 128
            for r in range(16):
                for x2 in range(8):
                    cb = sbuf[col_off + r * 8 + x2]
                    mb = sbuf[msk_off + r * 8 + x2]
                    for nib, shift in [(0, 4), (1, 0)]:
                        mv = (mb >> shift) & 15
                        if mv != 0:
                            continue  # 0xF = transparent background in Win95 packed mask
                        cv = (cb >> shift) & 15
                        pr, pg, pb = pal_day[cv]
                        dst = ((fy + qy + r) * sw + (fx + qx + x2 * 2 + nib)) * 4
                        rgba[dst] = pr
                        rgba[dst + 1] = pg
                        rgba[dst + 2] = pb
                        rgba[dst + 3] = 255
    save_rgba(os.path.join(GAIDEN_ART, "sheets/chars.png"), sw, sh, rgba)
    manifest["sheets"]["chars"] = {
        "path": "sheets/chars.png", "w": sw, "h": sh,
        "tileW": 32, "tileH": 32, "cols": grid_cols, "rows": grid_rows, "count": len(sprites_raw),
    }
    print(f"  [CHAR.LZW] {len(sprites_raw)} alpha-masked character sprites extracted")

    # 6. HDAT.PUT Sea Fortress sprites (last 28 blocks of 512B = 14 pairs of [color 32x32, mask 32x32]:
    #    pair 0..6 = intact core+6 turrets, pair 7..13 = destroyed core+6 turrets)
    hdat = open(os.path.join(kd_dir, "HDAT.PUT"), "rb").read()
    # In hdat_hi_lo.png (14 cols x 9 rows = 126 blocks), Sea Fortress starts at block 98 (row 7 col 0 -> Wait:
    # row 7 col 0 is blank/fx? Let's inspect pairs 99..125: block 99 = core color, 100 = core mask?
    # Look at hdat_hi_lo.png: Row 7 col 1 (idx 99) is core turret, col 2 (idx 100) is mask of next piece!
    # Wait: count from row 7 col 1:
    #   idx 98 (row 7 col 0) = mask (all black), idx 99 (row 7 col 1) = core intact (no mask needed, solid hex),
    #   idx 100 = mask for piece 1, idx 101 = piece 1 intact,
    #   idx 102 = mask for piece 2, idx 103 = piece 2 intact,
    #   idx 104 = mask for piece 3, idx 105 = piece 3 intact,
    #   idx 106 = mask for piece 4, idx 107 = piece 4 intact,
    #   idx 108 = mask for piece 5, idx 109 = piece 5 intact,
    #   idx 110 = mask for piece 6, idx 111 = piece 6 intact!
    #   AND Row 8 (idx 112..125): EXACT SAME [mask, color] pairs for DESTROYED state!
    #   (idx 112=mask0, 113=core destroyed, ..., 124=mask6, 125=piece 6 destroyed!)
    fw, fh = 7 * 32, 2 * 32
    f_rgba = bytearray(fw * fh * 4)
    for state in range(2):  # 0=intact, 1=destroyed
        for part in range(7):  # 0=core, 1..6=outer segments
            mask_idx = 98 + state * 14 + part * 2
            col_idx = mask_idx + 1
            mbuf = hdat[mask_idx * 512 : (mask_idx + 1) * 512]
            cbuf = hdat[col_idx * 512 : (col_idx + 1) * 512]
            gx, gy = part * 32, state * 32
            for y in range(32):
                for x2 in range(16):
                    cb = cbuf[y * 16 + x2]
                    mb = mbuf[y * 16 + x2]
                    for nib, shift in [(0, 4), (1, 0)]:
                        # In battle palette, mask nibble != 0 (0x1/blue in hdat_hi_lo) is transparent background, 0 (black) is opaque!
                        if ((mb >> shift) & 15) != 0:
                            continue
                        cv = (cb >> shift) & 15
                        pr, pg, pb = pal_battle[cv]
                        dst = ((gy + y) * fw + (gx + x2 * 2 + nib)) * 4
                        f_rgba[dst] = pr
                        f_rgba[dst + 1] = pg
                        f_rgba[dst + 2] = pb
                        f_rgba[dst + 3] = 255
    save_rgba(os.path.join(GAIDEN_ART, "sheets/battle_fortress.png"), fw, fh, f_rgba)
    manifest["sheets"]["battle_fortress"] = {
        "path": "sheets/battle_fortress.png", "w": fw, "h": fh,
        "tileW": 32, "tileH": 32, "cols": 7, "rows": 2, "count": 14,
    }
    print("  [HDAT.PUT] 14 alpha-masked Sea Fortress hex sprites extracted")

    # 7. Duel fighters & Gaiden mountain duel deck: IAP1 (Miranda), IAP2 (Salvador), IAE2..IAE6, DATA1[19]
    d1_entries = uw2lib.ls_unpack(open(os.path.join(kd_dir, "DATA1.LZW"), "rb").read())
    cliff_idx = uw2lib.planar(d1_entries[19], 384, 120, 4, "byte").flatten()
    save_rgb(
        os.path.join(GAIDEN_ART, "duel/deck_cliff.png"),
        384,
        120,
        [pal_battle[int(c) & 15] for c in cliff_idx],
    )
    manifest["duel"]["decks"] = {"cliff": {"path": "duel/deck_cliff.png", "w": 384, "h": 120}}
    for fn, key in [
        ("IAP1.LZW", "iap1"), ("IAP2.LZW", "iap2"),
        ("IAE2.LZW", "iae2"), ("IAE3.LZW", "iae3"),
        ("IAE4.LZW", "iae4"), ("IAE5.LZW", "iae5"), ("IAE6.LZW", "iae6"),
    ]:
        rel = f"duel/{key}.png"
        manifest["duel"]["fighters"][key] = extract_duel_fighter(
            os.path.join(kd_dir, fn), pal_battle, os.path.join(GAIDEN_ART, rel), rel
        )
    print("  [IAP/IAE/DATA1] deck_cliff + 7 Gaiden duel fighter spritesheets extracted (iap1..2, iae2..6)")

    # 8. PORTCHIP.LZW (7 tilesets × 256 tiles of 16x16 packed 4bpp hi_lo = 256x256 PNGs; includes tiles 240..243!)
    pc_entries = uw2lib.ls_unpack(open(os.path.join(kd_dir, "PORTCHIP.LZW"), "rb").read())
    for idx in range(7):
        raw = pc_entries[idx * 2]
        n_tiles = len(raw) // 128
        cols = 16
        rows = (n_tiles + cols - 1) // cols
        pw, ph = cols * 16, rows * 16
        pix = [(0, 0, 0)] * (pw * ph)
        for t in range(n_tiles):
            tbuf = raw[t * 128 : (t + 1) * 128]
            gx, gy = (t % cols) * 16, (t // cols) * 16
            for y in range(16):
                row_off = (gy + y) * pw + gx
                for x2 in range(8):
                    b = tbuf[y * 8 + x2]
                    pix[row_off + x2 * 2] = pal_day[(b >> 4) & 15]
                    pix[row_off + x2 * 2 + 1] = pal_day[b & 15]
        rel = f"sheets/portchip_{idx}.png"
        save_rgb(os.path.join(GAIDEN_ART, rel), pw, ph, pix)
        manifest["sheets"][f"portchip_{idx}"] = {
            "path": rel, "w": pw, "h": ph,
            "tileW": 16, "tileH": 16, "cols": cols, "rows": rows, "count": n_tiles,
        }
    print("  [PORTCHIP.LZW] 7 Gaiden port tilesets (256 tiles each, incl. 240..243 signs) extracted")

    os.makedirs(GAIDEN_ART, exist_ok=True)
    mpath = os.path.join(GAIDEN_ART, "manifest.json")
    json.dump(manifest, open(mpath, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    print(f"  [art] manifest written to {mpath}")


def extract_media(cd_path, kd_dir):
    import imageio_ffmpeg
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    os.makedirs(GAIDEN_BGM, exist_ok=True)
    os.makedirs(GAIDEN_VIDEO, exist_ok=True)

    # 1. Extract ONLY the 4 unique CDDA tracks from KGDW95.bin -> MP3 192kbps
    cd_file = open(cd_path, "rb")
    for tid, fname, lba_start, lba_end, title in UNIQUE_CD_TRACKS:
        out_mp3 = os.path.join(GAIDEN_BGM, fname)
        if os.path.isfile(out_mp3) and os.path.getsize(out_mp3) > 50000:
            print(f"  [bgm] {fname} already exists, skipping")
            continue
        n_sectors = lba_end - lba_start
        cd_file.seek(lba_start * 2352)
        pcm = cd_file.read(n_sectors * 2352)
        cmd = [
            ffmpeg, "-y", "-f", "s16le", "-ar", "44100", "-ac", "2", "-i", "pipe:0",
            "-codec:a", "libmp3lame", "-b:a", "192k", "-loglevel", "error", out_mp3,
        ]
        subprocess.run(cmd, input=pcm, check=True)
        sz_kb = os.path.getsize(out_mp3) // 1024
        print(f"  [bgm] Track {tid:02d} ({title}) -> {fname} ({sz_kb} KB)")
    cd_file.close()

    # 2. Transcode OPEN.AVI -> web/assets/gaiden/video/open.webm (VP9 + Opus, crisp 640x480)
    open_avi = os.path.join(kd_dir, "OPEN.AVI")
    if not os.path.isfile(open_avi) and os.path.isfile(cd_path):
        # Extract /AVI/OPEN.AVI directly from CD image (LBA 701, 18,491,380 bytes)
        print("  [video] extracting /AVI/OPEN.AVI from CD image...")
        with open(cd_path, "rb") as cdf:
            rem = 18491380
            lba = 701
            with open(open_avi, "wb") as outf:
                while rem > 0:
                    cdf.seek(lba * 2352 + 16)
                    sec = cdf.read(2048)
                    take = min(rem, 2048)
                    outf.write(sec[:take])
                    rem -= take
                    lba += 1
    out_webm = os.path.join(GAIDEN_VIDEO, "open.webm")
    if os.path.isfile(out_webm) and os.path.getsize(out_webm) > 200000:
        print(f"  [video] open.webm already exists ({os.path.getsize(out_webm)//1024} KB), skipping")
    elif os.path.isfile(open_avi):
        print("  [video] transcoding OPEN.AVI -> open.webm (VP9 + Opus, native 320x240)...")
        cmd = [
            ffmpeg, "-y", "-i", open_avi,
            "-c:v", "libvpx-vp9", "-crf", "32", "-b:v", "0", "-deadline", "good", "-cpu-used", "4",
            "-c:a", "libopus", "-b:a", "96k",
            "-loglevel", "error", out_webm,
        ]
        subprocess.run(cmd, check=True)
        print(f"  [video] wrote {out_webm} ({os.path.getsize(out_webm)//1024} KB)")
    else:
        print("  [WARN] OPEN.AVI not found, skipping video transcode")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cd", default=DEFAULT_CD)
    ap.add_argument("--koukaigd", default="")
    ap.add_argument("--skip-media", action="store_true")
    args = ap.parse_args()

    kd_dir = extract_iso_if_needed(args.cd, args.koukaigd)
    pe = PeReader(os.path.join(kd_dir, "KOUKAIGD.EXE"))
    print(f"[extract_gaiden] source={kd_dir}")
    extract_worlds(pe, kd_dir)
    extract_port_and_text_data(pe, kd_dir)
    extract_gaiden_art(pe, kd_dir)
    if not args.skip_media:
        extract_media(args.cd, kd_dir)
    print("[extract_gaiden] DONE!")


if __name__ == "__main__":
    main()
