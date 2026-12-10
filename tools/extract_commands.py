# extract_commands.py — 港口指令按钮 (情报 / 经营 / 命令 / 航海术, 1b8c8 → DS:a642 表) 用到的 MAIN.EXE 常数 → web/assets/data/commands.json
#   文本使用原版字表的 Unicode 与可逆控制码，技能名称共享 names.skills。
#   结论: docs/RE_NOTES.md 第 26 节
# 用法: python tools/extract_commands.py <sea2 目录> <web/assets 目录>   (或 exec 后调用 main(sea2, assets))
import json, os, struct, sys
from legacy_asset_text import asset_text_decoder

DS = 0x38150          # DGROUP 在 MAIN.EXE 加载映像中的线性地址

STR = {
    # 航海术 随身物 29a4c (294d5 佩戴 / 299f5 使用 / 2962f 用不了)
    "noEquip": 0xb11e, "unequip": 0xb12f, "equipped": 0xb13a,
    "kDefense": 0xb145, "kWeapon": 0xb14a, "kShield": 0xb14f, "kArmor": 0xb152, "kThing": 0xb155, "cantUse": 0xb15c,
    "hour": 0xb16b, "minute": 0xb170, "farSight": 0xb176, "meow": 0xb185,
    "ratGone": 0xb18c, "noTrouble": 0xb199, "stormNight": 0xb1b0, "stormDay": 0xb1c9, "noTrouble2": 0xb1e2,
    "scurvyCured": 0xb1f9, "good": 0xb208,
    # 停船 20ee3
    "move": 0xa9c9, "stop": 0xa9d0,
    "on": 0xaa5e, "off": 0xaa65, "quitAsk": 0xaa9f,
    "saveYear": 0xa39e,
    # 配给与水手编组：DOM 工作台仍显示这些原版词条。
    "water": 0xa99f, "food": 0xa9a2, "pct": 0xa9a7, "slRest": 0xa88e,
    "rDrive": 0xa8d3, "rWatch": 0xa8d8, "rDeck": 0xa8dd,
    # 舰船、人物情报与航海日志格式
    "siColor": 0xa760, "n4": 0xa767, "siClass": 0xa76b, "siHi": 0xa771, "siMid": 0xa775,
    "piColor": 0xa785, "piStat": 0xa78c, "piTitle": 0xa794, "n3": 0xa798,
    "logDate": 0xa7f6,
}
# 常用航向/商品表共享 fleet.json，炮击表共享战斗常数。仅保留指令用的每门炮重量。
# 注意: seg0:92f7 百分比条的颜色 DS:bafa / bafc 在 BSS (不在文件内), 由 seg0:9376 设置 (初值 0)


def main(sea2, assets):
    ex = open(os.path.join(sea2, "MAIN.EXE"), "rb").read(); img = ex[struct.unpack("<H", ex[8:10])[0] * 16:]
    b = lambda o, n: img[DS + o:DS + o + n]

    read_text = asset_text_decoder(assets)
    def cs(o):
        t = b(o, 256); return read_text(t[:t.index(0)])
    out = {"str": {k: cs(v) for k, v in STR.items()},
           "cannonWeight": list(struct.unpack("<8H", b(0x07dc, 16)))}     # 炮种编号 → 单门炮重量
    p = os.path.join(assets, "data", "commands.json")
    json.dump(out, open(p, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("->", p, len(out["str"]), "strings")
    return out


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
