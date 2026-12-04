"""build_hd_battle_assets.py — 构建全套海战 HD-2D 精灵图集：
- web/assets/art/hd/sheets/battle_ships.png (768×512: 6方向 × 4舰类/阵营, 128×128/格)
- web/assets/art/hd/sheets/naval_battle.png (1024×256: 8×2 高清六角格海面/暗礁/岛屿图集)
- web/assets/art/hd/sheets/battle_terrain_props.png (512×128: 透明背景高清暗礁/海岸悬崖/森林岛屿)
- web/assets/art/hd/sheets/battle_fx_lg.png (512×128: 4帧炮击爆炸火球)
- web/assets/art/hd/sheets/battle_fx_sm.png (256×80: 4帧炮弹落水浪柱)
- web/assets/art/hd/sheets/battle_ball.png (32×32: 高清铁制炮弹)
- web/assets/art/hd/sheets/board_fx.png (512×128: 4帧白刃接舷弯刀交锋)
"""

from __future__ import annotations

import pathlib
import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter
from scipy.ndimage import binary_dilation, label

ROOT = pathlib.Path(__file__).resolve().parent.parent
HD_ASSETS = ROOT / "tools" / "hd_assets"
OUT_SHEETS = ROOT / "web" / "assets" / "art" / "hd" / "sheets"

RAW_SHIPS = HD_ASSETS / "battle_ships_raw.jpg"
RAW_VFX = HD_ASSETS / "battle_vfx_raw.jpg"


def key_magenta_grid(src_rgb: Image.Image, cols: int, rows: int, min_comp: int = 80, keep_warm_glow: bool = False) -> dict[tuple[int, int], Image.Image]:
    """全图高精度扣除 #FF00FF 洋红背景并按连通域重心归位至 (row, col) 槽位。"""
    arr = np.asarray(src_rgb.convert("RGB"), dtype=np.float32)
    H, W, _ = arr.shape
    r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]

    m_diff = np.minimum(r, b) - g
    rb_sim = np.abs(r - b)
    bg_score = m_diff - rb_sim * 0.45

    hi_thresh = 52.0 if keep_warm_glow else 46.0
    is_solid_bg = (bg_score > hi_thresh) & (np.minimum(r, b) > 130.0)
    alpha = np.clip((hi_thresh + 6.0 - bg_score) / 38.0, 0.0, 1.0)
    alpha = np.where(is_solid_bg, 0.0, alpha)

    # 半透明边反混洋红 (255, 0, 255)
    fringe = (alpha > 0.0) & (alpha < 0.98)
    a_safe = np.maximum(alpha, 0.24)
    r = np.where(fringe, np.clip((r - (1.0 - alpha) * 255.0) / a_safe, 0.0, 255.0), r)
    g = np.where(fringe, np.clip(g / a_safe, 0.0, 255.0), g)
    b = np.where(fringe, np.clip((b - (1.0 - alpha) * 255.0) / a_safe, 0.0, 255.0), b)

    # 压帽残留洋红紫溢色（保护红旗/火球：要求 B 与 R 接近且 B 明显高于 G）
    m_diff2 = np.minimum(r, b) - g
    rb_sim2 = np.abs(r - b)
    spill = (alpha > 0.0) & (m_diff2 > 8.0) & (rb_sim2 < 64.0) & (b > g + 12.0)
    if np.any(spill):
        cap = np.minimum(245.0, g + 12.0)
        r = np.where(spill, np.minimum(r, cap + 10.0), r)
        b = np.where(spill, np.minimum(b, cap), b)

    full_rgba = np.zeros((H, W, 4), dtype=np.uint8)
    full_rgba[:, :, 0] = np.clip(r, 0, 255).astype(np.uint8)
    full_rgba[:, :, 1] = np.clip(g, 0, 255).astype(np.uint8)
    full_rgba[:, :, 2] = np.clip(b, 0, 255).astype(np.uint8)
    full_rgba[:, :, 3] = np.clip(alpha * 255.0, 0, 255).astype(np.uint8)

    fg = alpha > 0.14
    lbl, n_c = label(binary_dilation(fg, iterations=2))
    counts = np.bincount(lbl.ravel()) if n_c > 0 else np.zeros(1, dtype=int)

    row_centers = [(i + 0.5) / rows for i in range(rows)]
    col_centers = [(i + 0.5) / cols for i in range(cols)]
    slot_masks: dict[tuple[int, int], np.ndarray] = {
        (row, col): np.zeros((H, W), dtype=bool)
        for row in range(rows)
        for col in range(cols)
    }

    for cid in range(1, n_c + 1):
        if counts[cid] < min_comp:
            continue
        ys, xs = np.where(lbl == cid)
        cx_n = float(xs.mean()) / W
        cy_n = float(ys.mean()) / H
        best_slot = min(
            slot_masks.keys(),
            key=lambda rc: ((cx_n - col_centers[rc[1]]) * 1.15) ** 2 + ((cy_n - row_centers[rc[0]]) * 1.35) ** 2,
        )
        slot_masks[best_slot] |= (lbl == cid)

    out: dict[tuple[int, int], Image.Image] = {}
    for (row, col), mask in slot_masks.items():
        ys, xs = np.where(mask & fg)
        if len(xs) == 0:
            out[(row, col)] = Image.new("RGBA", (128, 128), (0, 0, 0, 0))
            continue
        x0, x1 = max(0, int(xs.min()) - 2), min(W, int(xs.max()) + 3)
        y0, y1 = max(0, int(ys.min()) - 2), min(H, int(ys.max()) + 3)
        sub = full_rgba[y0:y1, x0:x1].copy()
        keep_m = binary_dilation(mask[y0:y1, x0:x1], iterations=1)
        sub[:, :, 3] = np.where(keep_m, sub[:, :, 3], 0)
        out[(row, col)] = Image.fromarray(sub, "RGBA")
    return out


def fit_cell(im: Image.Image, w: int, h: int, pad: int = 4, bottom_align: bool = False) -> Image.Image:
    sw, sh = im.size
    if sw <= 0 or sh <= 0:
        return Image.new("RGBA", (w, h), (0, 0, 0, 0))
    sc = min((w - pad * 2) / sw, (h - pad * 2) / sh)
    nw, nh = max(1, int(round(sw * sc))), max(1, int(round(sh * sc)))
    resized = im.resize((nw, nh), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    ox = (w - nw) // 2
    oy = (h - pad - nh) if bottom_align else (h - nh) // 2
    canvas.alpha_composite(resized, (ox, oy))
    return canvas


def recolor_enemy_ship(im: Image.Image) -> Image.Image:
    """将我方战船（白蓝帆+红旗）平滑转为敌方战船配色（统一暖米金帆+翠绿旗，与 sea_ships 敌舰风格 100% 一致）。"""
    arr = np.asarray(im.convert("RGBA"), dtype=np.float32)
    H, W, _ = arr.shape
    r, g, b, a = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2], arr[:, :, 3]
    op = a > 16.0

    # 1) 连续平滑权重识别白/淡蓝帆面（排除深褐木船体 r > b + 30）
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    cool_neutral = np.clip((b - r + 26.0) / 30.0, 0.0, 1.0)
    bright_w = np.clip((lum - 88.0) / 52.0, 0.0, 1.0)
    # 保护深蓝帆面十字徽章 (b - r > 35 且 lum < 135)
    not_emblem = 1.0 - np.clip(((b - r) - 32.0) / 28.0, 0.0, 1.0) * np.clip((145.0 - lum) / 40.0, 0.0, 1.0)
    sail_w = cool_neutral * bright_w * not_emblem * op.astype(np.float32)

    # 平滑转暖米琥珀帆色（无硬边色块）
    r_s = np.clip(r * 1.08 + 18.0, 0, 255)
    g_s = np.clip(g * 0.94 + 5.0, 0, 255)
    b_s = np.clip(b * 0.64 - 4.0, 0, 255)

    # 2) 仅在船体上半区（桅顶旗帜区 y < 0.62*H）识别鲜红旗帜 -> 翠绿敌舰旗（绝不误伤船身红木）
    yy = np.arange(H, dtype=np.float32)[:, None] / max(1.0, float(H))
    in_flag_zone = (yy < 0.62).astype(np.float32)
    red_excess = np.minimum(r - g, r - b)
    flag_w = np.clip((red_excess - 34.0) / 36.0, 0.0, 1.0) * np.clip((r - 110.0) / 45.0, 0.0, 1.0) * in_flag_zone * op.astype(np.float32)
    # 转为与 ship_*_ai.png 一致的明快翠绿旗帜
    r_f = np.clip(g * 0.60 + 18.0, 0, 255)
    g_f = np.clip(r * 0.96 + 22.0, 0, 255)
    b_f = np.clip(b * 0.72 + 24.0, 0, 255)

    out_r = r * (1.0 - sail_w) + r_s * sail_w
    out_g = g * (1.0 - sail_w) + g_s * sail_w
    out_b = b * (1.0 - sail_w) + b_s * sail_w

    out_r = out_r * (1.0 - flag_w) + r_f * flag_w
    out_g = out_g * (1.0 - flag_w) + g_f * flag_w
    out_b = out_b * (1.0 - flag_w) + b_f * flag_w

    out = arr.copy()
    out[:, :, 0] = np.clip(out_r, 0, 255)
    out[:, :, 1] = np.clip(out_g, 0, 255)
    out[:, :, 2] = np.clip(out_b, 0, 255)
    return Image.fromarray(out.astype(np.uint8), "RGBA")


def build_battle_ships() -> None:
    """构建 768×512 (6列×4行, 128×128/格) 高清海战战船图集。
    方向顺序严格对齐原版 battle_ships.png: 0=北(上), 1=东北(右上), 2=东南(右下), 3=南(下), 4=西南(左下), 5=西北(左上)
    行顺序: 0=我方大型帆船, 1=敌方大型帆船, 2=我方划桨/三角帆快船, 3=敌方划桨/三角帆快船
    """
    sprites = key_magenta_grid(Image.open(RAW_SHIPS), cols=4, rows=2, min_comp=400)

    # 已有正北(船尾)与正南(船首)高清手绘舰船
    gal_n_pl = Image.open(HD_ASSETS / "ship_carrack_stern_pl.png").convert("RGBA")
    gal_s_pl = Image.open(HD_ASSETS / "ship_carrack_bow_pl.png").convert("RGBA")
    gal_n_ai = Image.open(HD_ASSETS / "ship_carrack_stern_ai.png").convert("RGBA")
    gal_s_ai = Image.open(HD_ASSETS / "ship_carrack_bow_ai.png").convert("RGBA")

    car_n_pl = Image.open(HD_ASSETS / "ship_caravel_stern_pl.png").convert("RGBA")
    car_s_pl = Image.open(HD_ASSETS / "ship_caravel_bow_pl.png").convert("RGBA")
    car_n_ai = Image.open(HD_ASSETS / "ship_caravel_stern_ai.png").convert("RGBA")
    car_s_ai = Image.open(HD_ASSETS / "ship_caravel_bow_ai.png").convert("RGBA")

    # 斜向 4 个六角方向直接取自本次手绘战船图板 (Row 0 = 大帆船, Row 1 = 划桨三角帆战船)
    gal_ne_pl = sprites[(0, 0)]
    gal_se_pl = sprites[(0, 1)]
    gal_sw_pl = sprites[(0, 3)]
    gal_nw_pl = gal_ne_pl.transpose(Image.Transpose.FLIP_LEFT_RIGHT)

    car_ne_pl = sprites[(1, 0)]
    car_se_pl = sprites[(1, 1)]
    car_sw_pl = sprites[(1, 3)]
    car_nw_pl = car_ne_pl.transpose(Image.Transpose.FLIP_LEFT_RIGHT)

    rows_imgs = [
        [gal_n_pl, gal_ne_pl, gal_se_pl, gal_s_pl, gal_sw_pl, gal_nw_pl],
        [
            gal_n_ai,
            recolor_enemy_ship(gal_ne_pl),
            recolor_enemy_ship(gal_se_pl),
            gal_s_ai,
            recolor_enemy_ship(gal_sw_pl),
            recolor_enemy_ship(gal_nw_pl),
        ],
        [car_n_pl, car_ne_pl, car_se_pl, car_s_pl, car_sw_pl, car_nw_pl],
        [
            car_n_ai,
            recolor_enemy_ship(car_ne_pl),
            recolor_enemy_ship(car_se_pl),
            car_s_ai,
            recolor_enemy_ship(car_sw_pl),
            recolor_enemy_ship(car_nw_pl),
        ],
    ]

    CELL = 128
    sheet = Image.new("RGBA", (CELL * 6, CELL * 4), (0, 0, 0, 0))
    for r_i, row_list in enumerate(rows_imgs):
        for c_i, im in enumerate(row_list):
            # 正北/正南原素材略窄，给 4px 边距；斜向大船给 5px 边距，保证视觉体量统一
            pad = 4 if c_i in (0, 3) else 5
            cell = fit_cell(im, CELL, CELL, pad=pad, bottom_align=False)
            sheet.paste(cell, (c_i * CELL, r_i * CELL))

    out = OUT_SHEETS / "battle_ships.png"
    sheet.save(out, optimize=True)
    print(f"Saved {out} ({sheet.size})")


def _make_ocean_tile(size: int, seed: int, lighter: bool = False) -> Image.Image:
    """绘制柔和海面底纹图块（供 naval_battle.png 兼容模式使用）。"""
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    u = xx / size * 2.0 * np.pi
    v = yy / size * 2.0 * np.pi
    w1 = np.sin(u * 2.0 + v * 1.0 + seed * 1.3) * 0.5 + 0.5
    w2 = np.cos(u * 3.0 - v * 2.0 + seed * 2.1) * 0.5 + 0.5
    crest = np.power(np.clip(w1 * 0.6 + w2 * 0.4, 0.0, 1.0), 3.0)
    base_r = 22.0 if lighter else 15.0
    base_g = 94.0 if lighter else 76.0
    base_b = 158.0 if lighter else 142.0
    r = np.clip(base_r + crest * 34.0, 0, 255)
    g = np.clip(base_g + crest * 52.0, 0, 255)
    b = np.clip(base_b + crest * 46.0, 0, 255)
    rgba = np.dstack([r, g, b, np.full_like(r, 255.0)]).astype(np.uint8)
    return Image.fromarray(rgba, "RGBA")


def build_vfx_and_terrain() -> None:
    sprites = key_magenta_grid(Image.open(RAW_VFX), cols=4, rows=2, min_comp=25, keep_warm_glow=True)

    reef = sprites[(0, 0)]
    cliff = sprites[(0, 1)]
    forest = sprites[(0, 2)]
    swords = sprites[(0, 3)]
    starburst = sprites[(1, 0)]
    explosion = sprites[(1, 1)]
    geyser = sprites[(1, 2)]
    spray = sprites[(1, 3)]

    # 1) 透明地形道具图集 battle_terrain_props.png (512×128: 0=暗礁, 1=海岸悬崖, 2=岛屿森林, 3=镜像海岸悬崖)
    props = Image.new("RGBA", (512, 128), (0, 0, 0, 0))
    props.paste(fit_cell(reef, 128, 128, pad=4), (0, 0))
    props.paste(fit_cell(cliff, 128, 128, pad=2), (128, 0))
    props.paste(fit_cell(forest, 128, 128, pad=2), (256, 0))
    props.paste(fit_cell(cliff.transpose(Image.Transpose.FLIP_LEFT_RIGHT), 128, 128, pad=2), (384, 0))
    props.save(OUT_SHEETS / "battle_terrain_props.png", optimize=True)
    print(f"Saved {OUT_SHEETS / 'battle_terrain_props.png'} ({props.size})")

    # 2) 标准 8×2 海战图块集 naval_battle.png (1024×256, 128×128/格, 完整覆盖 0..12 号图块)
    nb = Image.new("RGBA", (1024, 256), (0, 0, 0, 0))
    sea0 = _make_ocean_tile(128, 0, lighter=False)
    sea1 = _make_ocean_tile(128, 1, lighter=True)
    for t in range(13):
        col, row = t % 8, t // 8
        tile = sea1.copy() if t in (1, 3) else sea0.copy()
        if t == 2:
            tile.alpha_composite(fit_cell(reef, 128, 128, pad=6))
        elif t == 3:
            # 浅滩浪花
            dr = ImageDraw.Draw(tile, "RGBA")
            for x0, y0, w0 in [(18, 28, 34), (66, 44, 40), (26, 76, 44), (72, 96, 32)]:
                dr.arc((x0, y0, x0 + w0, y0 + 18), 195, 345, fill=(224, 246, 255, 200), width=4)
        elif t == 4:
            # 密林岛屿内部铺满绿树
            tile = Image.new("RGBA", (128, 128), (38, 92, 42, 255))
            f_big = forest.resize((140, 140), Image.Resampling.LANCZOS)
            tile.alpha_composite(f_big, (-6, -6))
        elif t >= 5:
            # 海岸悬崖与岬角
            src_c = cliff if (t % 2 == 1) else cliff.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
            tile.alpha_composite(fit_cell(src_c, 128, 128, pad=2, bottom_align=(t >= 9)))
        nb.paste(tile, (col * 128, row * 128))
    nb.save(OUT_SHEETS / "naval_battle.png", optimize=True)
    print(f"Saved {OUT_SHEETS / 'naval_battle.png'} ({nb.size})")

    # 3) 炮击爆炸特效 battle_fx_lg.png (512×128, 4帧)
    fx_lg = Image.new("RGBA", (512, 128), (0, 0, 0, 0))
    f0 = fit_cell(starburst, 128, 128, pad=18)
    f1 = fit_cell(explosion, 128, 128, pad=16)
    f1_flash = fit_cell(starburst, 128, 128, pad=24)
    f1.alpha_composite(f1_flash)
    f2 = fit_cell(explosion, 128, 128, pad=4)
    # 第 4 帧：烟雾扩散余烬
    f3 = fit_cell(explosion, 128, 128, pad=2)
    f3 = ImageEnhance.Color(f3).enhance(0.55)
    f3 = ImageEnhance.Brightness(f3).enhance(0.75)
    f3_arr = np.asarray(f3, dtype=np.float32)
    f3_arr[:, :, 3] *= 0.72
    f3 = Image.fromarray(np.clip(f3_arr, 0, 255).astype(np.uint8), "RGBA")
    for i, fr in enumerate([f0, f1, f2, f3]):
        fx_lg.paste(fr, (i * 128, 0))
    fx_lg.save(OUT_SHEETS / "battle_fx_lg.png", optimize=True)
    print(f"Saved {OUT_SHEETS / 'battle_fx_lg.png'} ({fx_lg.size})")

    # 4) 炮弹落水浪柱特效 battle_fx_sm.png (256×80, 4帧 = 64×80/帧)
    fx_sm = Image.new("RGBA", (256, 80), (0, 0, 0, 0))
    # 帧0: 初起水花(矮且尖，无平顶截断)  帧1: 跃起浪柱(中)  帧2: 冲天水柱(高)  帧3: 四散水雾
    g0_small = geyser.resize((max(1, int(geyser.width * 0.75)), max(1, int(geyser.height * 0.42))), Image.Resampling.LANCZOS)
    fr0 = fit_cell(g0_small, 64, 80, pad=6, bottom_align=True)
    fr1 = fit_cell(geyser, 64, 80, pad=10, bottom_align=True)
    fr2 = fit_cell(geyser, 64, 80, pad=2, bottom_align=True)
    fr3 = fit_cell(spray, 64, 80, pad=3, bottom_align=True)
    for i, fr in enumerate([fr0, fr1, fr2, fr3]):
        fx_sm.paste(fr, (i * 64, 0))
    fx_sm.save(OUT_SHEETS / "battle_fx_sm.png", optimize=True)
    print(f"Saved {OUT_SHEETS / 'battle_fx_sm.png'} ({fx_sm.size})")

    # 5) 高清铁制炮弹 battle_ball.png (32×32)
    ball = Image.new("RGBA", (32, 32), (0, 0, 0, 0))
    dr = ImageDraw.Draw(ball, "RGBA")
    dr.ellipse((4, 4, 28, 28), fill=(36, 40, 48, 255), outline=(14, 16, 22, 255), width=2)
    dr.ellipse((7, 7, 23, 23), fill=(58, 64, 76, 255))
    dr.ellipse((9, 8, 17, 15), fill=(138, 148, 166, 230))
    dr.ellipse((10, 9, 14, 12), fill=(242, 246, 255, 245))
    # 微弱炽热底缘反光
    dr.arc((6, 6, 26, 26), 15, 115, fill=(255, 148, 56, 170), width=2)
    ball.save(OUT_SHEETS / "battle_ball.png", optimize=True)
    print(f"Saved {OUT_SHEETS / 'battle_ball.png'} ({ball.size})")

    # 6) 白刃接舷交叉弯刀特效 board_fx.png (512×128, 4帧)
    bfx = Image.new("RGBA", (512, 128), (0, 0, 0, 0))
    angles = [-10, 0, 10, -4]
    scales = [0.88, 1.0, 0.96, 1.04]
    for i in range(4):
        rot = swords.rotate(angles[i], resample=Image.Resampling.BICUBIC, expand=True)
        sz = int(round(118 * scales[i]))
        fr = fit_cell(rot, 128, 128, pad=max(2, (128 - sz) // 2))
        if i in (1, 3):
            # 交锋金属火星
            spark = fit_cell(starburst, 54, 54, pad=4)
            fr.alpha_composite(spark, (37, 28))
        bfx.paste(fr, (i * 128, 0))
    bfx.save(OUT_SHEETS / "board_fx.png", optimize=True)
    print(f"Saved {OUT_SHEETS / 'board_fx.png'} ({bfx.size})")


def main() -> None:
    OUT_SHEETS.mkdir(parents=True, exist_ok=True)
    build_battle_ships()
    build_vfx_and_terrain()


if __name__ == "__main__":
    main()
