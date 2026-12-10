"""paint_port.py — 大航海时代 II 港内手绘高清资产重绘器

遵循严格的 101 港口全拓扑零冲突规则：绝不跨用途错位覆盖城墙阴影、屋檐或中式木窗。
  1. 港口靠泊大船（横向 6×6 水上三桅卡拉克 + 纵向 3×3 / 3×4 沙岸旱坞大船，各自严选水/沙底衬，杜绝沙地上贴蓝水方块）
  2. 植物生态树木：仅重绘全港独立单株树冠（剔除 Set 3/6 连片棕榈林墙体块）
  3. 石砌纯平码头平台地砖与港湾防波堤护栏条石（无缝平顺，绝不加粗砖缝割裂瓷砖）
  4. 行会/商店蓝色高精浮雕徽章与长崎街头湿石微阴
"""

from __future__ import annotations

import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy.ndimage import binary_dilation, distance_transform_edt, gaussian_filter, sobel

ART_SOURCES_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "art_sources")

# 已通过全量 96×96 portmap 拓扑验证、绝不在港口陆地建筑复用的港湾靠泊大船矩形框（横侧向，水底衬）
MOORED_SHIP_RECTS: dict[int, tuple[int, list[list[int]]]] = {
    0: (
        63,
        [
            [63, 105, 106, 107, 63, 63],
            [63, 115, 116, 117, 118, 119],
            [124, 125, 126, 127, 128, 129],
            [134, 135, 136, 137, 138, 139],
            [144, 145, 146, 147, 148, 149],
            [153, 154, 155, 156, 157, 158],
        ],
    ),
    1: (
        40,
        [
            [40, 100, 101, 102, 40, 40],
            [40, 112, 113, 114, 115, 116],
            [123, 124, 125, 126, 127, 128],
            [135, 136, 137, 138, 139, 140],
            [147, 148, 149, 150, 151, 152],
            [159, 160, 161, 162, 163, 164],
        ],
    ),
    2: (
        38,
        [
            [38, 78, 79, 80, 38, 38],
            [38, 90, 91, 92, 93, 94],
            [101, 102, 103, 104, 105, 106],
            [113, 114, 115, 116, 117, 118],
            [125, 126, 127, 128, 129, 130],
            [134, 135, 136, 137, 138, 139],
        ],
    ),
    3: (
        41,
        [
            [41, 85, 86, 87, 41, 41],
            [41, 97, 98, 99, 100, 101],
            [108, 109, 110, 111, 112, 113],
            [119, 120, 121, 122, 123, 124],
            [128, 129, 130, 131, 132, 133],
            [138, 139, 140, 141, 142, 143],
        ],
    ),
}

# 旱坞/沙滩泊位上的纵向 3×3 / 3×4 正向靠泊船（全港严选，背景严格采用暖沙地砖色，绝不贴蓝色水框到沙地上！）
TOPDOWN_SHIP_RECTS: dict[int, list[list[int]]] = {
    0: [
        [140, 141, 142],
        [150, 151, 152],
        [159, 160, 161],
    ],
    1: [
        [141, 142, 143],
        [153, 154, 155],
        [165, 166, 167],
    ],
    2: [
        [119, 120, 121],
        [131, 132, 133],
        [140, 141, 142],
    ],
    3: [
        [102, 103, 104],
        [114, 115, 116],
        [125, 126, 127],
        [134, 135, 136],
    ],
}

# 严格仅限全港 101 座港口中作为独立单株树木使用的图块（剔除 Set 3/6 丛林木墙拼块）
PORT_TREE_TIDS: dict[int, set[int]] = {
    0: {114},
    1: {111},
    2: set(),
    3: {96},
    4: {82},
    5: {79},
    6: set(),
}

# 严格仅限纯平蓝黄斜格子码头地砖（绝不混入行人道路转角、Set 0 166 墙体、Set 3 194 檐口或中式木屋门廊）
PIER_PLAID_TIDS: dict[int, set[int]] = {
    0: {14},
    1: {14},
    2: set(),
    3: set(),
    4: set(),
    5: set(),
    6: set(),
}

# 需要忠实保留原几何边缘、仅把内部 16px 蓝黄点阵洗净为温润石砌（含转角/立柱/突尼斯女墙垛口）的瓦片集合
STONE_DEPLAID_TIDS: dict[int, set[int]] = {
    0: {33, 38, 77, 78, 79, 90, 91, 92},
    1: {22, 27, 58, 59, 60, 73, 74, 75},
    2: {22, 27, 76, 81, 83, 85, 86, 95, 97},
}

# 保留海堤压顶重绘：严格仅限于真正纯公园/海湾石头矮墙（绝不覆盖 Set 3/4/5/6 房屋门廊台阶、屋影与王宫墙体）
SEAWALL_PARAPET_TIDS: dict[int, set[int]] = {
    0: {108, 109},
    1: {103, 104},
    2: set(),
    3: set(),
    4: set(),
    5: set(),
    6: set(),
}

SEAWALL_WATER_LIPS: dict[int, set[int]] = {
    0: {58},
    1: {37},
    2: {36},
    3: set(),
    4: set(),
    5: {52},
    6: set(),
}

# 纯水面却带着原版 16px 白锯齿尖浪的波纹格
CALM_WAVE_TIDS: dict[int, set[int]] = {
    0: {56},
    1: {32},
    2: {38},
    3: {41},
}

# 街头水洼（极轻量阴湿石面点缀，禁止块状死框与荧光蓝）
COURTYARD_PUDDLE_TIDS: dict[int, set[int]] = {
    4: {80},
    5: {152, 159},
}


def _norm_from_height(h_map: np.ndarray, elev_map: np.ndarray, strength: float = 2.4) -> np.ndarray:
    gx = sobel(h_map.astype(np.float32), axis=1, mode="nearest") * (strength / 8.0)
    gy = sobel(h_map.astype(np.float32), axis=0, mode="nearest") * (strength / 8.0)
    nx, ny, nz = -gx, gy, np.ones_like(h_map, dtype=np.float32)
    n = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6
    out = np.empty((*h_map.shape, 4), dtype=np.uint8)
    out[:, :, 0] = np.clip(np.round((nx / n * 0.5 + 0.5) * 255.0), 0, 255).astype(np.uint8)
    out[:, :, 1] = np.clip(np.round((ny / n * 0.5 + 0.5) * 255.0), 0, 255).astype(np.uint8)
    out[:, :, 2] = np.clip(np.round((nz / n * 0.5 + 0.5) * 255.0), 0, 255).astype(np.uint8)
    out[:, :, 3] = np.clip(np.round(elev_map * 255.0), 0, 255).astype(np.uint8)
    return out


def _premul_resize(im: Image.Image, size: tuple[int, int]) -> np.ndarray:
    arr = np.array(im.convert("RGBA"), dtype=np.float32)
    a = arr[:, :, 3:4] / 255.0
    pm = np.concatenate([arr[:, :, :3] * a, arr[:, :, 3:4]], axis=2)
    chans = [
        np.array(Image.fromarray(np.clip(pm[:, :, k], 0, 255).astype(np.uint8), mode="L").resize(size, Image.Resampling.LANCZOS), dtype=np.float32)
        for k in range(4)
    ]
    out_pm = np.stack(chans, axis=2)
    a_r = np.maximum(out_pm[:, :, 3:4] / 255.0, 1e-4)
    rgb = np.where(out_pm[:, :, 3:4] > 1.0, np.clip(out_pm[:, :, :3] / a_r, 0.0, 255.0), 0.0)
    return np.dstack([rgb, np.clip(out_pm[:, :, 3], 0.0, 255.0)])


def paint_moored_galleons(
    set_idx: int,
    water_rgb: np.ndarray,
    water_alb_noise: np.ndarray,
    sand_rgb: np.ndarray | None = None,
    drydock_bg_64: np.ndarray | None = None,
    tile_size: int = 128,
) -> dict[int, tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]]:
    """绘制港湾停泊 6×6 大船（水上）与 3×3 / 3×4 旱坞泊位船（沙岸无缝底色，无假水块）。"""
    out: dict[int, tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]] = {}
    w_base = np.asarray(water_rgb, dtype=np.float32).ravel()[:3][None, None, :]
    sc_s = tile_size / 64.0

    spec = MOORED_SHIP_RECTS.get(set_idx)
    east_path = os.path.join(ART_SOURCES_DIR, "ship_carrack_east_pl.png")
    if spec is not None and os.path.exists(east_path):
        wt, grid = spec
        rows, cols = len(grid), len(grid[0])
        W, H = cols * tile_size, rows * tile_size
        ship_src = Image.open(east_path).convert("RGBA")
        tw, th = int(W * 0.86), int(H * 0.86)
        ship_rgba = _premul_resize(ship_src, (tw, th))
        canvas_rgba = np.zeros((H, W, 4), dtype=np.float32)
        ox, oy = (W - tw) // 2 + int(round(8 * sc_s)), (H - th) // 2 + int(round(10 * sc_s))
        canvas_rgba[oy:oy + th, ox:ox + tw] = ship_rgba

        refl_h = max(16, int(th * 0.24))
        refl_off = int(round(8 * sc_s))
        refl_strip = ship_rgba[max(0, th - refl_h - refl_off):max(0, th - refl_off), ::-1, :].copy()
        if refl_strip.shape[0] > 4:
            refl_strip = refl_strip[::-1, ::-1, :]
            yy_r = np.linspace(1.0, 0.0, refl_strip.shape[0], dtype=np.float32)[:, None]
            refl_strip[:, :, 3] *= yy_r * 0.28
            for ch in range(3):
                refl_strip[:, :, ch] = gaussian_filter(refl_strip[:, :, ch], sigma=(1.2 * sc_s, 2.4 * sc_s))
            ry0 = min(H - 4, oy + th - int(round(14 * sc_s)))
            ry1 = min(H, ry0 + refl_strip.shape[0])
            rh = ry1 - ry0
            if rh > 0:
                ra = refl_strip[:rh, :, 3:4] / 255.0
                cur = canvas_rgba[ry0:ry1, ox:ox + tw]
                mask_free = cur[:, :, 3:4] < 40.0
                cur[:, :, :3] = np.where(mask_free, refl_strip[:rh, :, :3] * 0.65, cur[:, :, :3])
                cur[:, :, 3:4] = np.where(mask_free, np.maximum(cur[:, :, 3:4], ra * 170.0), cur[:, :, 3:4])

        for r in range(rows):
            for c in range(cols):
                tid = grid[r][c]
                if tid == wt or tid in out:
                    continue
                patch = canvas_rgba[r * tile_size:(r + 1) * tile_size, c * tile_size:(c + 1) * tile_size]
                a = np.clip(patch[:, :, 3] / 255.0, 0.0, 1.0)
                solid = a > 0.25
                bg = np.broadcast_to(w_base, (tile_size, tile_size, 3)).astype(np.float32) + water_alb_noise
                alb = bg * (1.0 - a[:, :, None]) + patch[:, :, :3] * a[:, :, None]
                lum = (0.299 * patch[:, :, 0] + 0.587 * patch[:, :, 1] + 0.114 * patch[:, :, 2]) / 255.0
                h_map = gaussian_filter(np.where(solid, 0.36 + 0.44 * lum, 0.08).astype(np.float32), sigma=0.85, mode="nearest")
                elev = gaussian_filter(np.where(solid, 0.88, 0.0).astype(np.float32), sigma=1.1 * sc_s, mode="nearest")
                nrm = _norm_from_height(h_map, elev, strength=2.6)
                m_water = np.where(a < 0.35, 1.0 - a * 1.4, 0.0).astype(np.float32)
                spec_m = np.where(a >= 0.30, 0.94, 0.90).astype(np.float32)
                out[tid] = (alb.astype(np.float32), nrm, m_water, spec_m)

    # 旱坞沙岸正放船：严格把沙地背景色衬在透明区，并加轻柔落地沙影，彻底消除突尼斯沙地上的蓝水方块！
    td_grid = TOPDOWN_SHIP_RECTS.get(set_idx)
    bow_path = os.path.join(ART_SOURCES_DIR, "ship_carrack_bow_pl.png")
    if td_grid is not None and os.path.exists(bow_path):
        rows, cols = len(td_grid), len(td_grid[0])
        W, H = cols * tile_size, rows * tile_size
        bow_src = Image.open(bow_path).convert("RGBA")
        tw, th = int(W * 0.90), int(H * 0.90)
        bow_rgba = _premul_resize(bow_src, (tw, th))
        canvas = np.zeros((H, W, 4), dtype=np.float32)
        ox, oy = (W - tw) // 2, (H - th) // 2
        canvas[oy:oy + th, ox:ox + tw] = bow_rgba

        if drydock_bg_64 is not None:
            land_patch = np.asarray(drydock_bg_64, dtype=np.float32)[:, :, :3]
        else:
            land_c = (np.asarray(sand_rgb, dtype=np.float32).ravel()[:3] if sand_rgb is not None else np.array([175.0, 155.0, 125.0], dtype=np.float32))[None, None, :]
            land_patch = np.broadcast_to(land_c, (tile_size, tile_size, 3)).astype(np.float32)
        for r in range(rows):
            for c in range(cols):
                tid = td_grid[r][c]
                if tid in out:
                    continue
                patch = canvas[r * tile_size:(r + 1) * tile_size, c * tile_size:(c + 1) * tile_size]
                a = np.clip(patch[:, :, 3] / 255.0, 0.0, 1.0)
                solid = a > 0.25
                # 严保单一实时阴影：不烘焙静态贴图假影，全部交由 WebGL2 sunShadow 基于 elev=0.88 统一投射斜影
                alb = land_patch * (1.0 - a[:, :, None]) + patch[:, :, :3] * a[:, :, None]
                lum = (0.299 * patch[:, :, 0] + 0.587 * patch[:, :, 1] + 0.114 * patch[:, :, 2]) / 255.0
                h_map = gaussian_filter(np.where(solid, 0.38 + 0.42 * lum, 0.14).astype(np.float32), sigma=0.85, mode="nearest")
                elev = gaussian_filter(np.where(solid, 0.88, 0.0).astype(np.float32), sigma=1.1 * sc_s, mode="nearest")
                nrm = _norm_from_height(h_map, elev, strength=2.5)
                m_water = np.zeros((tile_size, tile_size), dtype=np.float32)
                spec_m = np.where(a >= 0.30, 0.94, 0.08).astype(np.float32)
                out[tid] = (alb.astype(np.float32), nrm, m_water, spec_m)

    # 旱坞船尾木质登船跳板/货箱（Set 0: 17, Set 1: 99, Set 2: 16, Set 3: 84）：无缝叠印在对应地面纹理上，告别锯齿马赛克小块
    gangway_tid = {0: 17, 1: 99, 2: 16, 3: 84}.get(set_idx)
    if gangway_tid is not None and gangway_tid not in out:
        S = 256
        gim = Image.new("RGBA", (S, S), (0, 0, 0, 0))
        gdr = ImageDraw.Draw(gim)
        # 两条垂直扶手绳索与温润实木跳板台阶（与正放船尾对齐）
        gdr.rounded_rectangle([84, 16, 172, 232], radius=10, fill=(138, 94, 52, 255), outline=(58, 38, 22, 255), width=6)
        for py in range(28, 220, 26):
            gdr.rectangle([90, py, 166, py + 16], fill=(166, 118, 68, 255), outline=(72, 48, 28, 255), width=2)
            gdr.line([(92, py + 2), (164, py + 2)], fill=(196, 148, 92, 255), width=2)
        for rx in (86, 166):
            gdr.line([(rx, 14), (rx, 236)], fill=(182, 146, 98, 255), width=5)
        g_big = _premul_resize(gim, (tile_size, tile_size))
        ga = np.clip(g_big[:, :, 3] / 255.0, 0.0, 1.0)
        g_solid = ga > 0.25
        if drydock_bg_64 is not None:
            g_land = np.asarray(drydock_bg_64, dtype=np.float32)[:, :, :3]
        else:
            lc = (np.asarray(sand_rgb, dtype=np.float32).ravel()[:3] if sand_rgb is not None else np.array([175.0, 155.0, 125.0], dtype=np.float32))[None, None, :]
            g_land = np.broadcast_to(lc, (tile_size, tile_size, 3)).astype(np.float32)
        galb = g_land * (1.0 - ga[:, :, None]) + g_big[:, :, :3] * ga[:, :, None]
        glum = (0.299 * g_big[:, :, 0] + 0.587 * g_big[:, :, 1] + 0.114 * g_big[:, :, 2]) / 255.0
        gh = gaussian_filter(np.where(g_solid, 0.34 + 0.30 * glum, 0.12).astype(np.float32), sigma=0.8, mode="nearest")
        gelev = gaussian_filter(np.where(g_solid, 0.32, 0.0).astype(np.float32), sigma=0.9 * sc_s, mode="nearest")
        gnrm = _norm_from_height(gh, gelev, strength=2.2)
        gspec = np.where(ga >= 0.30, 0.22, 0.08).astype(np.float32)
        out[gangway_tid] = (galb.astype(np.float32), gnrm, np.zeros((tile_size, tile_size), dtype=np.float32), gspec)

    return out


def paint_botanical_tree(set_idx: int, t_id: int, bg_rgb: np.ndarray, tile_size: int = 128) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """绘制 256×256 -> 128×128 手绘水彩生态树木（宽叶橡树/热带棕榈/东亚苍松）。"""
    S = 256
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    dr = ImageDraw.Draw(im)
    rng = np.random.default_rng(7001 + set_idx * 131 + t_id * 37)

    is_palm = set_idx == 3
    is_pine = set_idx == 5

    dr.ellipse([54, 198, 206, 236], fill=(24, 34, 24, 96))

    if is_palm:
        bend = float(rng.uniform(-14.0, 14.0))
        pts_trunk = []
        for k in range(18):
            t = k / 17.0
            cx = 128 + bend * np.sin(t * np.pi) + (1.0 - t) * (-bend * 0.4)
            cy = 218 - t * 124
            pts_trunk.append((cx, cy, 13.0 * (1.0 - 0.42 * t)))
        for cx, cy, rw in pts_trunk:
            dr.ellipse([cx - rw, cy - 6, cx + rw, cy + 6], fill=(122, 82, 50, 255), outline=(66, 42, 26, 255))
            dr.ellipse([cx - rw * 0.4, cy - 4, cx + rw * 0.5, cy + 3], fill=(154, 108, 66, 255))
        tx, ty = pts_trunk[-1][0], pts_trunk[-1][1]
        for dx, dy in ((-9, 4), (7, 5), (0, 8)):
            dr.ellipse([tx + dx - 8, ty + dy - 8, tx + dx + 8, ty + dy + 8], fill=(92, 62, 34, 255))
        for ang in [-2.55, -2.0, -1.35, -0.55, 0.15, 0.85, 1.55]:
            l_len = float(rng.uniform(76, 94))
            ca, sa = np.cos(ang), np.sin(ang)
            ex, ey = tx + ca * l_len, ty + sa * l_len + 18.0
            mx, my = tx + ca * l_len * 0.52, ty + sa * l_len * 0.52 - 12.0
            dr.polygon([(tx, ty), (mx - sa * 18, my + ca * 18), (ex, ey), (mx + sa * 16, my - ca * 16)], fill=(44, 118, 56, 255), outline=(28, 64, 34, 255))
            dr.polygon([(tx, ty - 2), (mx - sa * 9, my + ca * 9 - 2), (ex - ca * 6, ey - 3), (mx + sa * 8, my - ca * 8 - 2)], fill=(92, 166, 72, 255))
    elif is_pine:
        dr.polygon([(114, 218), (120, 146), (138, 146), (144, 218)], fill=(104, 62, 42, 255), outline=(54, 34, 24, 255))
        for px, py, rx, ry in [(100, 134, 64, 34), (160, 126, 62, 32), (128, 86, 76, 40)]:
            dr.ellipse([px - rx, py - ry + 6, px + rx, py + ry + 6], fill=(28, 72, 48, 255), outline=(22, 44, 30, 255))
            dr.ellipse([px - rx * 0.88, py - ry * 0.86, px + rx * 0.86, py + ry * 0.72], fill=(48, 112, 64, 255))
            dr.ellipse([px - rx * 0.62, py - ry * 0.78, px + rx * 0.58, py + ry * 0.24], fill=(86, 152, 76, 255))
    else:
        dr.polygon([(112, 222), (118, 146), (138, 146), (144, 222)], fill=(110, 74, 46, 255), outline=(58, 38, 26, 255))
        dr.polygon([(124, 220), (126, 150), (135, 150), (138, 220)], fill=(144, 100, 62, 255))
        dr.ellipse([44, 46, 212, 184], fill=(32, 84, 46, 255), outline=(26, 52, 32, 255))
        for lx, ly, rx, ry in [(84, 122, 46, 40), (172, 122, 46, 40), (128, 136, 52, 38), (78, 84, 46, 40), (174, 86, 44, 38), (128, 74, 54, 44)]:
            jx, jy = int(rng.uniform(-4, 4)), int(rng.uniform(-4, 4))
            dr.ellipse([lx + jx - rx, ly + jy - ry, lx + jx + rx, ly + jy + ry], fill=(56, 124, 62, 255))
        for lx, ly, rx, ry in [(96, 74, 32, 26), (144, 66, 36, 28), (168, 92, 28, 24), (118, 98, 32, 26)]:
            dr.ellipse([lx - rx, ly - ry, lx + rx, ly + ry], fill=(104, 168, 76, 255))
        dr.ellipse([114, 50, 158, 84], fill=(138, 194, 96, 255))

    tree128 = _premul_resize(im, (tile_size, tile_size))
    a = np.clip(tree128[:, :, 3] / 255.0, 0.0, 1.0)
    solid = a > 0.30
    bg = np.broadcast_to(bg_rgb[None, None, :], (tile_size, tile_size, 3)).astype(np.float32)
    alb = bg * (1.0 - a[:, :, None]) + tree128[:, :, :3] * a[:, :, None]

    sc_t = tile_size / 64.0
    yy, xx = np.mgrid[0:tile_size, 0:tile_size].astype(np.float32)
    dome = np.clip(1.0 - ((xx - 32.0 * sc_t) ** 2 + (yy - 26.0 * sc_t) ** 2) / ((26.0 * sc_t) ** 2), 0.0, 1.0)
    lum = (0.299 * tree128[:, :, 0] + 0.587 * tree128[:, :, 1] + 0.114 * tree128[:, :, 2]) / 255.0
    h_map = gaussian_filter(np.where(solid, 0.35 + 0.42 * dome + 0.22 * lum, 0.15).astype(np.float32), sigma=1.1 * sc_t, mode="nearest")
    elev = gaussian_filter(np.where(solid & (yy < 54 * sc_t), 0.85, 0.0).astype(np.float32), sigma=1.2 * sc_t, mode="nearest")
    nrm = _norm_from_height(h_map, elev, strength=2.6)
    spec = np.where(solid, 0.12, 0.05).astype(np.float32)
    return alb.astype(np.float32), nrm, elev, spec


def paint_seawall_parapet(stone_rgb: np.ndarray, has_water_bottom: bool, water_rgb: np.ndarray, tile_size: int = 128) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """无缝横贯连片石砌港湾海堤压顶（支持 128×128 锐利砌石）。"""
    S = 256
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    dr = ImageDraw.Draw(im)

    base = tuple(int(v) for v in np.clip(stone_rgb * 0.94, 40, 215))
    hi = tuple(int(v) for v in np.clip(stone_rgb * 1.10, 50, 228))
    mid = tuple(int(v) for v in np.clip(stone_rgb * 0.84, 35, 195))
    dark = tuple(int(v) for v in np.clip(stone_rgb * 0.62, 30, 130))
    moss = (56, 78, 66)

    wall_bot = 216 if has_water_bottom else 255
    dr.rectangle([0, 0, 255, 86], fill=base)
    dr.rectangle([0, 82, 255, 96], fill=hi)
    # 仅在内部 x=128 画轻淡砖缝，保持 tile x=0/255 左右衔接绝对连续无断纹
    dr.line([(128, 4), (128, 82)], fill=dark, width=3)
    dr.line([(0, 96), (255, 96)], fill=dark, width=4)

    for y0, y1, bx in [(99, 158, 64), (160, wall_bot, 192)]:
        dr.rectangle([0, y0, 255, y1], fill=mid)
        dr.rectangle([0, y0 + 2, 255, min(y0 + 10, y1)], fill=base)
        dr.line([(bx, y0 + 2), (bx, y1 - 2)], fill=dark, width=3)
        dr.line([(0, y1), (255, y1)], fill=dark, width=3)

    if has_water_bottom:
        dr.rectangle([0, 196, 255, 222], fill=moss)
        dr.rectangle([0, 220, 255, 230], fill=(168, 214, 224))
        w_col = tuple(int(v) for v in np.clip(np.asarray(water_rgb, dtype=np.float32).ravel()[:3], 10, 220))
        dr.rectangle([0, 228, 255, 255], fill=w_col)

    im = im.filter(ImageFilter.GaussianBlur(radius=0.5))
    arr_big = _premul_resize(im, (tile_size, tile_size))[:, :, :3].astype(np.float32)

    sc_t = tile_size / 64.0
    yy = np.mgrid[0:tile_size, 0:tile_size][0].astype(np.float32)
    h_map = np.where(yy < 24 * sc_t, 0.78, np.where(yy < (54 if has_water_bottom else 64) * sc_t, 0.56, 0.12)).astype(np.float32)
    h_map = gaussian_filter(h_map, sigma=0.9 * sc_t, mode="nearest")
    elev = np.where(yy < (53 if has_water_bottom else 64) * sc_t, 0.42, 0.0).astype(np.float32)
    nrm = _norm_from_height(h_map, elev, strength=2.2)

    m_water = np.clip((yy - 52.0 * sc_t) / (4.0 * sc_t), 0.0, 1.0).astype(np.float32) if has_water_bottom else np.zeros((tile_size, tile_size), dtype=np.float32)
    spec = np.where(m_water > 0.5, 0.90, 0.22).astype(np.float32)
    return arr_big, nrm, m_water, spec


def paint_guild_sign(tile_idx16: np.ndarray, stone_rgb: np.ndarray, is_dark_plaque: bool = False, tile_size: int = 128) -> tuple[np.ndarray, np.ndarray]:
    """绘制 256×256 -> 128×128 立体雕刻金属与珐琅浮雕铭牌（含柔化倒角、微径向光照与精致纹章层叠）。"""
    S = 256
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    dr = ImageDraw.Draw(im)

    wall = tuple(int(v) for v in np.clip(stone_rgb, 42, 205))
    dr.rectangle([0, 0, 255, 255], fill=wall)
    # 柔和接触投影与倒角浅石雕框（去黑线框，用明暗体积分离层次）
    dr.rounded_rectangle([12, 16, 246, 249], radius=22, fill=tuple(int(v * 0.42) for v in wall))
    dr.rounded_rectangle([10, 10, 242, 242], radius=20, fill=(208, 194, 166))
    dr.rounded_rectangle([12, 12, 238, 238], radius=18, fill=(224, 212, 186))
    dr.rounded_rectangle([16, 16, 240, 240], radius=17, fill=(182, 168, 142))
    dr.rounded_rectangle([16, 16, 236, 236], radius=16, fill=(206, 192, 164))

    inner_12 = tile_idx16[2:14, 2:14]
    c6 = int(np.sum(inner_12 == 6))
    c7 = int(np.sum((inner_12 == 7) | (inner_12 == 15)))
    c8 = int(np.sum(inner_12 == 8))
    c9 = int(np.sum(inner_12 == 9))
    c10 = int(np.sum(inner_12 == 10))
    c11 = int(np.sum(inner_12 == 11))
    c12 = int(np.sum(inner_12 == 12))
    c13 = int(np.sum(inner_12 == 13))

    is_white_shield = (c7 >= 55 and c9 >= 35 and c6 == 0 and c13 == 0)
    is_white_eagle = is_white_shield and int(np.sum(inner_12[5:9, 5:7] == 9)) >= 6
    is_tavern_chalice = (c13 >= 8 and c7 >= 18 and c6 >= 10)
    is_anchor_emblem = (is_dark_plaque and not is_tavern_chalice and c6 >= 14 and c7 >= 14 and c10 >= 20 and c11 == 0 and c9 == 0)
    is_shipyard_calipers = (is_dark_plaque and not is_tavern_chalice and c12 >= 4 and c8 >= 10 and c6 == 0 and c10 == 0)
    is_scales_emblem = (is_dark_plaque and not is_tavern_chalice and c7 >= 48 and c8 >= 12 and c12 == 0 and c9 == 0 and c6 == 0 and c11 <= 4)
    is_item_amphora = (is_dark_plaque and not is_tavern_chalice and c12 >= 14 and c11 >= 18 and c9 == 0 and c6 == 0 and c8 < 10)
    is_fortune_crystal = (is_dark_plaque and not is_tavern_chalice and c6 >= 14 and c7 >= 34 and c9 >= 10)
    is_inn_bed = (is_dark_plaque and not is_tavern_chalice and c6 >= 15 and c7 >= 22 and c8 >= 14 and c10 >= 10 and c9 == 0)
    is_gold_crescent = (is_dark_plaque and not is_tavern_chalice and c11 >= 28 and c7 >= 22 and c12 == 0 and c9 == 0)
    is_church_cross = (not is_dark_plaque and not is_white_shield and c9 >= 40 and c7 >= 22 and c6 == 0 and c10 == 0)
    is_office_guild = (not is_dark_plaque and not is_white_shield and c9 >= 20 and c7 >= 26 and c11 >= 12 and c12 >= 6 and c6 == 0)

    # 内凹奖章底色 + 细腻径向聚光质感
    if is_white_shield:
        base_bg = np.array([228.0, 220.0, 202.0])
        trim_col_in = (142, 130, 110)
    elif is_tavern_chalice:
        base_bg = np.array([24.0, 52.0, 42.0])
        trim_col_in = (162, 132, 74)
    elif is_dark_plaque:
        base_bg = np.array([28.0, 34.0, 48.0])
        trim_col_in = (156, 128, 76)
    else:
        base_bg = np.array([28.0, 64.0, 128.0])
        trim_col_in = (168, 136, 78)
    dr.rounded_rectangle([24, 24, 228, 228], radius=14, fill=tuple(base_bg.astype(int)), outline=trim_col_in, width=4)
    arr_bg = np.array(im, dtype=np.float32)
    yy_w, xx_w = np.mgrid[0:S, 0:S].astype(np.float32)
    well_mask = (xx_w >= 26) & (xx_w <= 226) & (yy_w >= 26) & (yy_w <= 226)
    rad_glow = np.clip(1.12 - np.hypot(xx_w - 116.0, yy_w - 110.0) / 145.0, 0.78, 1.14)
    arr_bg[well_mask, :3] = np.clip(arr_bg[well_mask, :3] * rad_glow[well_mask, None], 0.0, 245.0)
    im = Image.fromarray(np.clip(arr_bg, 0, 255).astype(np.uint8))
    dr = ImageDraw.Draw(im)

    cx, cy = 126, 126
    if is_tavern_chalice:
        # 1: 酒馆 (tid=81) — 金色葡萄酒高脚圣杯与红酒杯口
        for col, dx, dy in (((14, 24, 20), 2, 4), ((194, 146, 58), 0, 0), ((244, 208, 114), -1, -2)):
            dr.polygon([(cx - 42 + dx, 54 + dy), (cx + 42 + dx, 54 + dy), (cx + 32 + dx, 112 + dy), (cx + dx, 132 + dy), (cx - 32 + dx, 112 + dy)], fill=col)
            dr.rounded_rectangle([cx - 7 + dx, 124 + dy, cx + 7 + dx, 184 + dy], radius=4, fill=col)
            dr.ellipse([cx - 14 + dx, 144 + dy, cx + 14 + dx, 162 + dy], fill=col)
            dr.polygon([(cx - 36 + dx, 196 + dy), (cx + 36 + dx, 196 + dy), (cx + 22 + dx, 180 + dy), (cx - 22 + dx, 180 + dy)], fill=col)
        dr.ellipse([cx - 42, 46, cx + 42, 66], fill=(242, 224, 174), outline=(144, 104, 42), width=3)
        dr.ellipse([cx - 34, 50, cx + 34, 62], fill=(134, 28, 38))
        dr.ellipse([cx - 24, 52, cx + 6, 59], fill=(198, 62, 74))
    elif is_anchor_emblem:
        # 3: 码头 (tid=100) — 锻金船锚
        for col, dx, dy, w_add in (
            ((16, 14, 14), 2, 4, 4),
            ((192, 148, 70), 0, 0, 0),
            ((246, 210, 118), -1, -1, -4),
        ):
            dr.ellipse([cx - 18 + dx - w_add // 2, 42 + dy - w_add // 2, cx + 18 + dx + w_add // 2, 78 + dy + w_add // 2], outline=col, width=8 + max(-2, w_add // 2))
            dr.rounded_rectangle([cx - 46 + dx - w_add // 2, 84 + dy - w_add // 2, cx + 46 + dx + w_add // 2, 98 + dy + w_add // 2], radius=5, fill=col)
            dr.rounded_rectangle([cx - 9 + dx - w_add // 2, 78 + dy - w_add // 2, cx + 9 + dx + w_add // 2, 198 + dy + w_add // 2], radius=5, fill=col)
            dr.arc([cx - 58 + dx - w_add // 2, 118 + dy - w_add // 2, cx + 58 + dx + w_add // 2, 202 + dy + w_add // 2], start=15, end=165, fill=col, width=14 + w_add)
            dr.polygon([(cx - 64 + dx, 146 + dy), (cx - 40 + dx, 128 + dy), (cx - 42 + dx, 162 + dy)], fill=col)
            dr.polygon([(cx + 64 + dx, 146 + dy), (cx + 40 + dx, 128 + dy), (cx + 42 + dx, 162 + dy)], fill=col)
    elif is_scales_emblem:
        # 0: 交易所 (tid=80) — 公平天平
        for col, dx, dy, w_add in (
            ((16, 14, 14), 2, 4, 4),
            ((172, 164, 148), 0, 0, 0),
            ((240, 232, 214), -1, -1, -3),
        ):
            dr.ellipse([cx - 11 + dx, 44 + dy, cx + 11 + dx, 66 + dy], outline=col, width=5)
            dr.rounded_rectangle([cx - 6 + dx - w_add // 2, 64 + dy, cx + 6 + dx + w_add // 2, 192 + dy], radius=4, fill=col)
            dr.rounded_rectangle([cx - 42 + dx - w_add // 2, 186 + dy, cx + 42 + dx + w_add // 2, 202 + dy + w_add // 2], radius=5, fill=col)
            dr.rounded_rectangle([cx - 66 + dx - w_add // 2, 72 + dy, cx + 66 + dx + w_add // 2, 84 + dy + w_add // 2], radius=4, fill=col)
            for sx in (cx - 56, cx + 56):
                dr.line([(sx + dx, 82 + dy), (sx - 24 + dx, 142 + dy)], fill=col, width=max(3, 5 + w_add // 2))
                dr.line([(sx + dx, 82 + dy), (sx + 24 + dx, 142 + dy)], fill=col, width=max(3, 5 + w_add // 2))
                dr.chord([sx - 30 + dx - w_add // 2, 128 + dy, sx + 30 + dx + w_add // 2, 172 + dy + w_add // 2], start=0, end=180, fill=col)
    elif is_item_amphora:
        # 9: 道具店 (tid=235) — 典雅对称双耳瓷釉药壶/宝瓶（绝非单柄啤酒杯！）
        # 左右对称双耳环柄
        for sx0, sx1, a0, a1 in ((46, 98, 95, 265), (154, 206, 275, 85)):
            dr.arc([sx0, 82, sx1, 148], start=a0, end=a1, fill=(16, 16, 20), width=14)
            dr.arc([sx0 + 2, 84, sx1 - 2, 146], start=a0, end=a1, fill=(218, 178, 94), width=8)
        # 瓶足、圆润双耳壶身、细颈与撇口
        dr.polygon([(cx - 32, 196), (cx + 32, 196), (cx + 18, 174), (cx - 18, 174)], fill=(192, 152, 78))
        dr.ellipse([cx - 50, 86, cx + 50, 182], fill=(166, 144, 112))
        dr.ellipse([cx - 46, 88, cx + 32, 176], fill=(228, 214, 182))
        dr.ellipse([cx - 34, 98, cx - 8, 146], fill=(246, 238, 214))
        # 中腹金箍彩带
        dr.rectangle([cx - 48, 126, cx + 48, 138], fill=(214, 170, 74))
        dr.line([(cx - 46, 128), (cx + 46, 128)], fill=(246, 218, 136), width=3)
        # 瓶颈与瓶口沿
        dr.rectangle([cx - 18, 56, cx + 18, 96], fill=(212, 194, 158))
        dr.rectangle([cx - 16, 58, cx + 6, 94], fill=(238, 224, 196))
        dr.ellipse([cx - 28, 46, cx + 28, 64], fill=(228, 192, 112), outline=(72, 52, 26), width=3)
        dr.ellipse([cx - 16, 50, cx + 16, 59], fill=(38, 26, 20))
    elif is_church_cross:
        # 10: 教会 (tid=236) — 三叶金色圣十字架
        for col, dx, dy, w_add in (
            ((16, 22, 44), 2, 4, 4),
            ((196, 152, 74), 0, 0, 0),
            ((244, 208, 118), -1, -1, -3),
        ):
            dr.rounded_rectangle([cx - 10 + dx - w_add // 2, 52 + dy, cx + 10 + dx + w_add // 2, 200 + dy + w_add // 2], radius=4, fill=col)
            dr.rounded_rectangle([66 + dx - w_add // 2, 90 + dy - w_add // 2, 186 + dx + w_add // 2, 110 + dy + w_add // 2], radius=4, fill=col)
            for tx, ty in ((cx, 52), (cx, 200), (66, 100), (186, 100)):
                r_tip = 13 + max(0, w_add // 2)
                dr.ellipse([tx - r_tip + dx, ty - r_tip + dy, tx + r_tip + dx, ty + r_tip + dy], fill=col)
    elif is_white_eagle:
        # 7: 公爵邸/住宅 (tid=233) — 白石雕框皇家蓝鹰家徽
        for col, ox, oy in (((174, 168, 154), 3, 4), ((22, 56, 134), 0, 0), ((42, 92, 184), -1, -1)):
            dr.ellipse([cx - 11 + ox, 44 + oy, cx + 13 + ox, 66 + oy], fill=col)
            dr.polygon([(cx + 9 + ox, 50 + oy), (cx + 26 + ox, 56 + oy), (cx + 9 + ox, 61 + oy)], fill=col)
            dr.polygon([(cx - 15 + ox, 68 + oy), (cx + 15 + ox, 68 + oy), (cx + 11 + ox, 144 + oy), (cx + ox, 162 + oy), (cx - 11 + ox, 144 + oy)], fill=col)
            dr.polygon([(cx - 22 + ox, 194 + oy), (cx + ox, 148 + oy), (cx + 22 + ox, 194 + oy), (cx + ox, 180 + oy)], fill=col)
            for sgn in (-1, 1):
                for fi, (ang_y, span_x, w_f) in enumerate(((60, 82, 16), (82, 78, 14), (104, 66, 12), (124, 50, 10))):
                    dr.polygon([
                        (cx + sgn * 8 + ox, 76 + fi * 12 + oy),
                        (cx + sgn * span_x + ox, ang_y + oy),
                        (cx + sgn * (span_x - 6) + ox, ang_y + w_f + oy),
                        (cx + sgn * 10 + ox, 92 + fi * 12 + oy),
                    ], fill=col)
            dr.line([(cx - 10 + ox, 144 + oy), (cx - 32 + ox, 174 + oy)], fill=col, width=7)
            dr.line([(cx + 10 + ox, 144 + oy), (cx + 32 + ox, 174 + oy)], fill=col, width=7)
        dr.line([(cx, 78), (cx, 136)], fill=(216, 212, 200), width=3)
    elif is_white_shield:
        for col, ox, oy in (((174, 168, 154), 3, 3), ((24, 68, 156), 0, 0)):
            dr.ellipse([cx - 56 + ox, cy - 58 + oy, cx + 56 + ox, cy + 58 + oy], fill=col)
            dr.ellipse([cx - 32 + ox, cy - 62 + oy, cx + 68 + ox, cy + 44 + oy], fill=(228, 220, 202) if ox == 0 else col)
            if ox == 0:
                dr.ellipse([cx + 4, cy - 26, cx + 38, cy + 8], fill=col)
    elif is_inn_bed:
        # 4: 旅馆 (tid=215) — 温暖舒适的旅舍木床与白枕棉被
        dr.rounded_rectangle([48, 86, 204, 190], radius=8, fill=(18, 16, 16))
        # 床头深橡木柱与床尾护板
        dr.rounded_rectangle([52, 70, 74, 188], radius=5, fill=(146, 94, 48))
        dr.ellipse([52, 60, 74, 80], fill=(214, 168, 82))
        dr.rounded_rectangle([178, 102, 200, 188], radius=5, fill=(146, 94, 48))
        dr.ellipse([178, 92, 200, 112], fill=(214, 168, 82))
        # 床架横梁与洁白软枕头、折叠暖被
        dr.rectangle([68, 148, 184, 178], fill=(124, 78, 38))
        dr.rounded_rectangle([72, 104, 114, 134], radius=10, fill=(244, 238, 224))
        dr.rounded_rectangle([104, 108, 184, 154], radius=8, fill=(214, 198, 172))
        dr.rounded_rectangle([108, 112, 182, 148], radius=6, fill=(194, 112, 78))
        # 上方悬挂小壁灯暖光
        dr.ellipse([cx - 10, 46, cx + 10, 66], fill=(246, 208, 114))
    elif is_office_guild:
        # 6: 事务所 (tid=224) — 冒险者公会交叉银剑、金纹章盾与卷轴印记（绝非皇冠！）
        # 斜向交叉双长剑
        for col_s, ox, oy, ww in (((16, 22, 42), 2, 4, 14), ((188, 198, 214), 0, 0, 10), ((244, 248, 254), -1, -1, 5)):
            dr.line([(62 + ox, 186 + oy), (190 + ox, 58 + oy)], fill=col_s, width=ww)
            dr.line([(190 + ox, 186 + oy), (62 + ox, 58 + oy)], fill=col_s, width=ww)
        # 金色剑格护手
        for gx0, gy0, gx1, gy1 in ((54, 150, 92, 188), (198, 150, 160, 188)):
            dr.line([(gx0, gy0), (gx1, gy1)], fill=(224, 178, 80), width=9)
        # 中央盾形金边公会纹章
        dr.polygon([(cx - 34, 76), (cx + 34, 76), (cx + 32, 132), (cx, 172), (cx - 32, 132)], fill=(20, 24, 44))
        dr.polygon([(cx - 30, 80), (cx + 30, 80), (cx + 28, 130), (cx, 166), (cx - 28, 130)], fill=(208, 164, 72))
        dr.polygon([(cx - 22, 88), (cx + 22, 88), (cx + 20, 126), (cx, 154), (cx - 20, 126)], fill=(36, 74, 148))
        # 盾面精致金星罗盘心
        dr.polygon([(cx, 96), (cx + 12, 118), (cx, 142), (cx - 12, 118)], fill=(244, 210, 118))
    elif is_shipyard_calipers:
        # 2: 造船厂 (tid=83) — 造船匠青铜与精钢圆规/分规
        for col, dx, dy, w_add in (
            ((16, 16, 18), 2, 4, 4),
            ((176, 184, 198), 0, 0, 0),
            ((242, 246, 252), -1, -1, -3),
        ):
            dr.ellipse([cx - 14 + dx, 46 + dy, cx + 14 + dx, 74 + dy], fill=col)
            dr.line([(cx + dx, 70 + dy), (66 + dx, 198 + dy)], fill=col, width=max(6, 12 + w_add))
            dr.line([(cx + dx, 70 + dy), (186 + dx, 198 + dy)], fill=col, width=max(6, 12 + w_add))
            dr.arc([70 + dx, 94 + dy, 182 + dx, 166 + dy], start=25, end=155, fill=(214, 170, 82) if dx == 0 else col, width=max(4, 7 + w_add // 2))
        dr.ellipse([cx - 8, 52, cx + 8, 68], fill=(236, 196, 98))
    elif is_fortune_crystal:
        # 11: 占卜师 (tid=237) — 星月光晕水晶球与铜座
        # 右侧金弯月与小星
        dr.ellipse([cx + 6, 46, cx + 68, 108], fill=(238, 198, 94))
        dr.ellipse([cx + 24, 42, cx + 76, 96], fill=(28, 34, 48))
        dr.ellipse([cx - 48, 54, cx - 32, 70], fill=(246, 224, 146))
        # 中央水晶球底座 + 莹蓝宝石水晶球 + 高光星点
        dr.polygon([(cx - 34, 192), (cx + 34, 192), (cx + 22, 166), (cx - 22, 166)], fill=(192, 148, 68))
        dr.ellipse([cx - 44, 88, cx + 44, 176], fill=(44, 104, 178))
        dr.ellipse([cx - 38, 94, cx + 34, 166], fill=(86, 164, 228))
        dr.ellipse([cx - 26, 104, cx + 10, 138], fill=(184, 232, 252))
    elif is_gold_crescent:
        for col, dx, dy in (((16, 16, 18), 2, 4), ((236, 192, 88), 0, 0)):
            dr.ellipse([cx - 56 + dx, cy - 56 + dy, cx + 56 + dx, cy + 56 + dy], fill=col)
            dr.ellipse([cx - 28 + dx, cy - 58 + dy, cx + 68 + dx, cy + 40 + dy], fill=(28, 34, 48) if dx == 0 else col)
        dr.ellipse([cx + 6, cy - 26, cx + 38, cy + 6], fill=(246, 218, 128))
    else:
        # 8: 银行 (tid=234) — 饱满扎口金币钱袋与叠放金条金币（皇家蓝底）
        # 钱袋本体与束口
        dr.polygon([(cx - 22, 54), (cx + 22, 54), (cx + 12, 82), (cx - 12, 82)], fill=(214, 170, 78))
        dr.ellipse([cx - 46, 78, cx + 46, 182], fill=(20, 18, 22))
        dr.ellipse([cx - 44, 80, cx + 44, 178], fill=(198, 152, 68))
        dr.ellipse([cx - 38, 84, cx + 26, 166], fill=(238, 196, 98))
        dr.rounded_rectangle([cx - 18, 78, cx + 18, 88], radius=4, fill=(148, 88, 36))
        # 前方叠放三枚闪亮金币
        for mx, my in ((cx - 34, 158), (cx + 34, 158), (cx, 168)):
            dr.ellipse([mx - 20, my - 14, mx + 20, my + 16], fill=(168, 124, 42))
            dr.ellipse([mx - 18, my - 16, mx + 18, my + 12], fill=(246, 212, 112))
        # 钱袋金印标志
        dr.ellipse([cx - 12, 114, cx + 12, 138], fill=(168, 120, 42))
        dr.ellipse([cx - 8, 118, cx + 8, 134], fill=(248, 222, 136))

    arr = np.array(im, dtype=np.float32)
    arr_big = _premul_resize(Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)), (tile_size, tile_size))[:, :, :3].astype(np.float32)
    sc_t = tile_size / 64.0
    h_map = np.full((tile_size, tile_size), 0.45, dtype=np.float32)
    p0, p1 = int(round(4 * sc_t)), int(round(60 * sc_t))
    h_map[p0:p1, p0:p1] = 0.65
    nrm = _norm_from_height(gaussian_filter(h_map, sigma=0.8 * sc_t), np.full((tile_size, tile_size), 0.85, dtype=np.float32), strength=2.2)
    return arr_big, nrm


def _make_ashlar_tile(tile_size: int, stone_rgb: np.ndarray, mortar_rgb: np.ndarray, seed: int, dark_mode: bool = False) -> tuple[np.ndarray, np.ndarray]:
    """生成 128×128 手绘油画质感琢石砌体：石块天然斑驳、柔和倒角明暗、自然微圆角接缝与凹陷砂浆阴影，杜绝生硬矢量黑框。"""
    yy, xx = np.mgrid[0:tile_size, 0:tile_size].astype(np.float32)
    sc = tile_size / 128.0
    row_h = 32.0 * sc
    col_w = 64.0 * sc
    r_idx = np.floor(yy / row_h).astype(np.int32)
    x_shift = (xx + (r_idx % 2) * (col_w * 0.5)) % tile_size
    c_idx = np.floor(x_shift / col_w).astype(np.int32)
    ry = yy - r_idx * row_h
    rx = x_shift - c_idx * col_w

    # 砖块到四边灰缝的距离（含转角圆润倒角）
    d_top = ry
    d_bot = row_h - 1.0 - ry
    d_left = rx
    d_right = col_w - 1.0 - rx
    d_edge = np.minimum(np.minimum(d_top, d_bot), np.minimum(d_left, d_right))
    corner_dist = np.minimum(d_top, d_bot) + np.minimum(d_left, d_right)

    # 自然区块色调微差 + 左右柔和太阳方向受光梯度
    h_hash = ((r_idx * 37 + c_idx * 73 + seed * 19) % 19) - 9
    warm_shift = ((r_idx * 17 + c_idx * 53) % 7) - 3
    tint = 1.0 + h_hash * (0.011 if dark_mode else 0.009)
    col_tone = np.dstack([
        stone_rgb[0] * tint + warm_shift * 1.4,
        stone_rgb[1] * tint + warm_shift * 0.5,
        stone_rgb[2] * tint - warm_shift * 0.9,
    ])
    block_grad = np.clip(1.06 - (ry / row_h) * 0.11 - (rx / col_w) * 0.05, 0.88, 1.08)

    # 双尺度天然石材风化纹理（低频大块水渍风化 + 中高频石灰粒面）
    rng = np.random.default_rng(1000 + seed)
    blotch_lo = gaussian_filter(rng.normal(0.0, 5.5, (tile_size // 4, tile_size // 4)).astype(np.float32), sigma=1.4, mode="wrap")
    blotch = np.array(Image.fromarray(blotch_lo, mode="F").resize((tile_size, tile_size), Image.Resampling.BICUBIC), dtype=np.float32)
    grit_lo = gaussian_filter(rng.normal(0.0, 2.8, (tile_size, tile_size)).astype(np.float32), sigma=0.85, mode="wrap")

    # 柔和顶部/左侧亮斜角 + 底部/右侧柔和阴影，用柔和渐变替代死板黑描边
    catch_hi = np.clip(1.0 - np.abs(d_top - 2.6 * sc) / (2.4 * sc), 0.0, 1.0) * 0.08 + np.clip(1.0 - np.abs(d_left - 2.6 * sc) / (2.4 * sc), 0.0, 1.0) * 0.05
    bevel_shd = np.clip((3.6 * sc - np.minimum(d_bot, d_right)) / (3.2 * sc), 0.0, 1.0) * 0.12
    alb = col_tone * (block_grad + catch_hi - bevel_shd)[:, :, None] + (blotch + grit_lo)[:, :, None]

    # 柔和凹陷灰缝与转角轻微崩角圆弧
    m_w = np.clip((1.8 * sc - d_edge) / (1.3 * sc), 0.0, 1.0)
    m_c = np.clip((3.2 * sc - corner_dist) / (2.0 * sc), 0.0, 1.0) * 0.65
    m_mix = np.maximum(m_w, m_c)[:, :, None]
    alb = alb * (1.0 - m_mix) + mortar_rgb[None, None, :] * m_mix
    alb = np.clip(alb, 16.0, 240.0).astype(np.float32)

    h_map = np.full((tile_size, tile_size), 0.72, dtype=np.float32) + (catch_hi - bevel_shd) * 0.35 + (blotch + grit_lo) * 0.004
    h_map = h_map * (1.0 - np.maximum(m_w, m_c)) + 0.44 * np.maximum(m_w, m_c)
    return alb, h_map


def _make_shingle_tile(tile_size: int, tile_rgb: np.ndarray, shadow_rgb: np.ndarray, seed: int) -> tuple[np.ndarray, np.ndarray]:
    """生成 128×128 厚重层叠欧式鱼鳞瓦：强行间搭接投影阴影、天然石板风化与柔和边缘高光。"""
    yy, xx = np.mgrid[0:tile_size, 0:tile_size].astype(np.float32)
    sc = tile_size / 128.0
    row_h = 32.0 * sc
    col_w = 32.0 * sc
    r_idx = np.floor(yy / row_h).astype(np.int32)
    x_s = (xx + (r_idx % 2) * (col_w * 0.5)) % tile_size
    c_idx = np.floor(x_s / col_w).astype(np.int32)
    ry = yy - r_idx * row_h
    rx = (x_s - c_idx * col_w) - col_w * 0.5

    # 当前层与上一层的底缘弧线，形成明显行间搭接与下投阴影
    tab_curve = row_h - 4.0 * sc * (1.0 - (rx / (col_w * 0.5)) ** 2)
    x_prev = (xx + ((r_idx - 1) % 2) * (col_w * 0.5)) % tile_size
    rx_prev = (x_prev - np.floor(x_prev / col_w) * col_w) - col_w * 0.5
    prev_lip_drop = -4.0 * sc * (1.0 - (rx_prev / (col_w * 0.5)) ** 2)

    rng = np.random.default_rng(2000 + seed)
    grit = gaussian_filter(rng.normal(0.0, 3.2, (tile_size, tile_size)).astype(np.float32), sigma=0.95, mode="wrap")
    h_hash = ((r_idx * 53 + c_idx * 29 + seed * 13) % 15) - 7
    tint = 1.0 + h_hash * 0.015
    grad = np.clip(1.09 - (ry / row_h) * 0.16, 0.86, 1.10)

    alb = tile_rgb[None, None, :] * tint[:, :, None] * grad[:, :, None] + grit[:, :, None]

    # 上排瓦片落到本排顶部的厚重接触阴影 (AO)
    top_ao = np.exp(-np.maximum(0.0, ry - prev_lip_drop * 0.35) / (4.2 * sc)) * 0.42
    alb = alb * (1.0 - top_ao[:, :, None]) + shadow_rgb[None, None, :] * top_ao[:, :, None]

    # 本排瓦片下弧沿的厚边缘微光 + 弧线缝隙阴翳
    lip_dist = tab_curve - ry
    catch = np.exp(-((lip_dist - 2.2 * sc) / (1.4 * sc)) ** 2) * 0.16
    alb = alb * (1.0 + catch[:, :, None])
    seam_mix = np.clip((1.6 * sc - np.minimum(np.abs(lip_dist), col_w * 0.5 - np.abs(rx))) / (1.2 * sc), 0.0, 1.0)
    alb = alb * (1.0 - seam_mix[:, :, None] * 0.78) + shadow_rgb[None, None, :] * (seam_mix[:, :, None] * 0.78)
    alb = np.clip(alb, 16.0, 238.0).astype(np.float32)

    h_map = (0.68 + (1.0 - ry / row_h) * 0.15 - top_ao * 0.25).astype(np.float32)
    h_map = h_map * (1.0 - seam_mix * 0.35) + 0.44 * (seam_mix * 0.35)
    return alb, h_map


def _make_oak_wood_grain(tile_size: int, base_col: np.ndarray, seed: int) -> np.ndarray:
    """生成具有天然纵向橡木纤维肌理的木料基底。"""
    rng = np.random.default_rng(3000 + seed)
    raw = rng.normal(0.0, 1.0, (tile_size, tile_size)).astype(np.float32)
    fibers = gaussian_filter(raw, sigma=(9.0 * (tile_size / 128.0), 1.0 * (tile_size / 128.0)), mode="wrap")
    fibers = fibers / max(0.05, float(np.std(fibers))) * 6.5
    return np.clip(base_col[None, None, :] + fibers[:, :, None], 18.0, 235.0).astype(np.float32)


def paint_quay_water_tile(
    kind: str,
    stone_bg: np.ndarray,
    wall_col: np.ndarray,
    wall_shd: np.ndarray,
    trim_col: np.ndarray,
    tile_size: int = 128,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """统一手绘 Set 0/1/2/5 码头水岸转角、护城河角与滑道栈桥拼接块，彻底替换 1993 锯齿残留。"""
    sc = tile_size / 128.0
    yy, xx = np.mgrid[0:tile_size, 0:tile_size].astype(np.float32)
    water_deep = np.array([18.0, 74.0, 152.0], dtype=np.float32)
    shore_cyan = np.array([34.0, 148.0, 192.0], dtype=np.float32)
    alb = stone_bg.copy()
    h_map = np.zeros((tile_size, tile_size), dtype=np.float32)
    ev = np.zeros((tile_size, tile_size), dtype=np.float32)
    is_wat = np.zeros((tile_size, tile_size), dtype=bool)
    wall_m = np.zeros((tile_size, tile_size), dtype=bool)

    if kind in ("corner_bl_water", "quay_top_water"):
        # upper stone apron/parapet -> seawall band -> harbor water
        apron_y = 66.0 * sc if kind == "quay_top_water" else 44.0 * sc
        wall_bot = 104.0 * sc if kind == "quay_top_water" else 92.0 * sc
        if kind == "corner_bl_water":
            # L-shaped inner corner: top y<wall_bot & right x>=28*sc are quay stone; bottom-left is water
            in_quay = (yy < apron_y) | (xx >= 28.0 * sc)
            wall_band = (~in_quay) & (yy < wall_bot)
            is_wat = (~in_quay) & (~wall_band)
            wall_m = (yy < apron_y) | (xx >= 28.0 * sc) | wall_band
        else:
            wall_band = (yy >= apron_y) & (yy < wall_bot)
            is_wat = yy >= wall_bot
            wall_m = ~is_wat
        # Ashlar facade on seawall drop + trim coping
        seam = ((xx % (32.0 * sc)) < 1.8 * sc) | ((yy % (18.0 * sc)) < 1.6 * sc)
        f_col = np.where(seam[:, :, None], wall_shd[None, None, :] * 0.78, wall_col[None, None, :] * 0.88)
        moss = np.exp(-np.maximum(0.0, wall_bot - yy) / (8.0 * sc)) * wall_band * 0.45
        f_col = f_col * (1.0 - moss[:, :, None]) + np.array([48.0, 74.0, 60.0], dtype=np.float32)[None, None, :] * moss[:, :, None]
        alb = np.where(wall_band[:, :, None], f_col, alb)
        coping = wall_m & (~wall_band) & (
            (np.abs(yy - apron_y) < 12.0 * sc) if kind == "quay_top_water"
            else (((yy >= apron_y - 12.0 * sc) & (yy <= apron_y)) | ((xx >= 28.0 * sc) & (xx <= 42.0 * sc) & (yy >= apron_y)))
        )
        alb = np.where(coping[:, :, None], trim_col[None, None, :] * 0.94, alb)
        h_map[wall_m] = 0.52
        h_map[coping] = 0.72
        ev[wall_m] = 0.34
    elif kind == "corner_tl_water":
        # Water occupies left edge; quay wall rises on right strip (Set 5 moat right edge t32 / quay)
        is_wat = xx < 20.0 * sc
        curb = (xx >= 20.0 * sc) & (xx < 46.0 * sc)
        alb[curb] = trim_col * 0.94
        seam = curb & ((yy % (32.0 * sc)) < 2.0 * sc)
        alb[seam] = wall_shd * 0.82
        h_map[curb] = 0.65
        ev[curb] = 0.42
    elif kind in ("moat_corner_tr", "moat_water_edge"):
        # Set 5 Nagasaki castle moat water corner (53 = outer masonry rim + water BL, 69 = clean moat water)
        is_wat = (yy >= 34.0 * sc) & (xx < tile_size - 26.0 * sc) if kind == "moat_corner_tr" else np.ones((tile_size, tile_size), dtype=bool)
        curb = (~is_wat) if kind == "moat_corner_tr" else np.zeros((tile_size, tile_size), dtype=bool)
        if np.any(curb):
            alb[curb] = trim_col * 0.88
            c_seam = curb & (((xx % (24.0 * sc)) < 1.8 * sc) | ((yy % (22.0 * sc)) < 1.8 * sc))
            alb[c_seam] = wall_shd * 0.72
            h_map[curb] = 0.56
            ev[curb] = 0.36
    elif kind in ("slipway_left_water", "slipway_right_water", "slipway_mid_stairs"):
        # Set 0 威尼斯/热那亚下水石阶整组 (32/13/37)：统一温润石阶踏步与 12 号石阶顺接，杜绝 1993 噪点
        if kind == "slipway_mid_stairs":
            tread = 0.88 + 0.14 * np.sin(yy * (2.0 * np.pi / (18.0 * sc)))
            alb = np.clip(trim_col[None, None, :] * 0.74 * tread[:, :, None], 24.0, 215.0).astype(np.float32)
            h_map[:] = 0.36
            ev[:] = 0.24
        else:
            is_wat = yy >= 96.0 * sc
            rail = (xx < 26.0 * sc if kind == "slipway_left_water" else xx >= tile_size - 26.0 * sc) & (~is_wat)
            steps = (~rail) & (~is_wat)
            tread = 0.88 + 0.14 * np.sin(yy * (2.0 * np.pi / (18.0 * sc)))
            alb[steps] = np.clip(trim_col[None, None, :] * 0.74 * tread[:, :, None], 24.0, 215.0)[steps]
            alb[rail] = trim_col * 0.94
            h_map[steps] = 0.36
            h_map[rail] = 0.72
            ev[~is_wat] = 0.34
    elif kind in ("harbor_stairs_l", "harbor_stairs_mid", "harbor_stairs_r"):
        # Set 0 威尼斯/热那亚水中石阶下沿 (84, 85, 86)：彻底消除 1993 绿苔噪点，与深蓝港湾水面自然相融
        water_deep = np.array([16.0, 68.0, 144.0], dtype=np.float32)
        is_wat = np.ones((tile_size, tile_size), dtype=bool)
        if kind == "harbor_stairs_mid":
            step_band = yy < 40.0 * sc
            tread = 0.88 + 0.14 * np.sin(yy * (2.0 * np.pi / (18.0 * sc)))
            step_rgb = np.clip(trim_col[None, None, :] * 0.74 * tread[:, :, None], 24.0, 215.0)
            depth_fade = np.clip((yy - 2.0 * sc) / (38.0 * sc), 0.18, 0.92)
            alb[step_band] = (step_rgb * (1.0 - depth_fade[:, :, None]) + water_deep[None, None, :] * depth_fade[:, :, None])[step_band]
            is_wat[yy < 16.0 * sc] = False
            h_map[step_band] = 0.22 * (1.0 - depth_fade[step_band])
            ev[yy < 16.0 * sc] = 0.18

    if np.any(is_wat):
        dist_w = distance_transform_edt(is_wat).astype(np.float32) if np.any(~is_wat) else np.full((tile_size, tile_size), 30.0 * sc, dtype=np.float32)
        wave = np.sin(xx * (2.0 * np.pi / (32.0 * sc))) * np.cos(yy * (2.0 * np.pi / (64.0 * sc))) * 3.0
        sg = np.clip(1.0 - dist_w / (10.0 * sc), 0.0, 1.0) * 0.52
        w_col = water_deep[None, None, :] * (1.0 - sg[:, :, None]) + shore_cyan[None, None, :] * sg[:, :, None] + wave[:, :, None]
        foam = np.exp(-((dist_w - 1.5 * sc) / (1.4 * sc)) ** 2) * (0.28 if np.any(~is_wat) else 0.0)
        w_col = w_col * (1.0 - foam[:, :, None]) + np.array([228.0, 245.0, 252.0], dtype=np.float32)[None, None, :] * foam[:, :, None]
        alb = np.where(is_wat[:, :, None], np.clip(w_col, 14.0, 248.0), alb)
    m_w = gaussian_filter(is_wat.astype(np.float32), sigma=1.1 * sc, mode="nearest")
    sp = np.where(m_w > 0.5, 0.90, 0.22).astype(np.float32)
    return alb.astype(np.float32), h_map, ev, sp


def paint_horse_or_cart(
    kind: str,
    pr: int,
    pc: int,
    stone_bg: np.ndarray,
    tile_size: int = 128,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """统一矢量高清重绘 Set 4/5 街头骏马 (3×3) 与 Set 4 货车 (2×2)，无缝站在石板街面上。"""
    sc = tile_size / 128.0
    if kind == "horse":
        W, H = 768, 768  # 3x3 at 256/tile -> crop (pr, pc) -> LANCZOS to 128x128
        im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        dr = ImageDraw.Draw(im)

        def _draw_horse(ox: int, oy: int, coat_main: tuple, coat_dk: tuple, coat_hi: tuple, saddle: tuple):
            # Ground shadow ellipse
            dr.ellipse([ox + 34, oy + 286, ox + 360, oy + 348], fill=(24, 22, 20, 92))
            # Tail
            dr.polygon([(ox + 354, oy + 128), (ox + 412, oy + 168), (ox + 422, oy + 238), (ox + 372, oy + 224)], fill=(38, 32, 30, 255))
            # 4 legs with hooves
            for lx, rx_off, lw in [(88, -10, 24), (138, 12, 22), (288, -8, 26), (336, 16, 24)]:
                dr.polygon([(ox + lx, oy + 188), (ox + lx + lw, oy + 188), (ox + lx + lw + rx_off, oy + 312), (ox + lx + rx_off, oy + 312)], fill=coat_dk + (255,))
                dr.rectangle([ox + lx + rx_off - 2, oy + 298, ox + lx + lw + rx_off + 2, oy + 316], fill=(32, 28, 26, 255))
            # Barrel body + chest
            dr.ellipse([ox + 68, oy + 102, ox + 366, oy + 218], fill=coat_main + (255,), outline=coat_dk + (255,), width=4)
            dr.ellipse([ox + 108, oy + 114, ox + 320, oy + 178], fill=coat_hi + (180,))
            # Neck + head facing left
            dr.polygon([(ox + 64, oy + 168), (ox + 122, oy + 126), (ox + 108, oy + 36), (ox + 68, oy + 32), (ox + 36, oy + 96)], fill=coat_main + (255,))
            dr.polygon([(ox + 68, oy + 32), (ox + 42, oy + 14), (ox + 64, oy + 12), (ox + 88, oy + 36)], fill=coat_dk + (255,))  # Ears
            dr.polygon([(ox + 72, oy + 34), (ox + 12, oy + 94), (ox + 26, oy + 118), (ox + 86, oy + 82)], fill=coat_main + (255,))  # Muzzle
            # Mane & bridle
            dr.polygon([(ox + 84, oy + 38), (ox + 124, oy + 122), (ox + 138, oy + 112), (ox + 100, oy + 34)], fill=(40, 34, 30, 255))
            dr.ellipse([ox + 44, oy + 62, ox + 56, oy + 74], fill=(24, 22, 20, 255))
            dr.line([(ox + 24, oy + 98), (ox + 82, oy + 66), (ox + 196, oy + 120)], fill=(96, 58, 32, 255), width=6)
            # Saddle blanket + pack
            dr.rounded_rectangle([ox + 168, oy + 96, ox + 276, oy + 186], radius=16, fill=saddle + (255,), outline=(74, 48, 28, 255), width=4)
            dr.rounded_rectangle([ox + 192, oy + 88, ox + 252, oy + 128], radius=10, fill=(142, 92, 48, 255))

        # Back horse (slate grey) & foreground horse (chestnut bay)
        _draw_horse(178, 86, (146, 152, 166), (92, 96, 108), (186, 192, 206), (174, 154, 118))
        _draw_horse(140, 284, (164, 104, 52), (104, 62, 30), (198, 134, 72), (188, 166, 118))
        crop = im.crop((pc * 256, pr * 256, (pc + 1) * 256, (pr + 1) * 256))
    else:
        W, H = 768, 512  # 3x2 cart (150,151,168 / 159,160,169) at 256/tile
        im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        dr = ImageDraw.Draw(im)
        # Ground shadow
        dr.ellipse([64, 396, 670, 472], fill=(24, 22, 20, 96))
        # Wooden front shafts pointing left
        dr.line([(16, 304), (186, 336)], fill=(104, 68, 36, 255), width=16)
        dr.line([(28, 344), (192, 362)], fill=(86, 56, 30, 255), width=14)
        # Woven bamboo & sack cargo mound across columns 0..2
        dr.ellipse([128, 58, 650, 348], fill=(166, 140, 102, 255), outline=(88, 66, 42, 255), width=6)
        for rx in range(160, 620, 52):
            dr.arc([rx - 24, 70, rx + 24, 330], start=250, end=110, fill=(120, 96, 64, 255), width=5)
        # Cart plank bed & rear frame
        dr.rounded_rectangle([142, 264, 658, 366], radius=14, fill=(144, 94, 48, 255), outline=(74, 44, 22, 255), width=6)
        dr.line([(150, 308), (650, 308)], fill=(86, 52, 26, 255), width=5)
        # Large spoked wheel centered on middle/rear border
        wx, wy, r_w = 408, 366, 102
        dr.ellipse([wx - r_w, wy - r_w, wx + r_w, wy + r_w], outline=(78, 48, 24, 255), width=18)
        dr.ellipse([wx - r_w + 6, wy - r_w + 6, wx + r_w - 6, wy + r_w - 6], outline=(144, 94, 48, 255), width=8)
        for k in range(8):
            ang = k * np.pi / 4.0
            dr.line([(wx, wy), (wx + int(np.cos(ang) * (r_w - 10)), wy + int(np.sin(ang) * (r_w - 10)))], fill=(116, 74, 36, 255), width=8)
        dr.ellipse([wx - 22, wy - 22, wx + 22, wy + 22], fill=(92, 58, 30, 255), outline=(48, 32, 20, 255), width=4)
        crop = im.crop((pc * 256, pr * 256, (pc + 1) * 256, (pr + 1) * 256))

    arr = np.array(crop.resize((tile_size, tile_size), Image.Resampling.LANCZOS), dtype=np.float32)
    a = np.clip(arr[:, :, 3] / 255.0, 0.0, 1.0)
    rgb = np.where(a[:, :, None] > 0.02, arr[:, :, :3], stone_bg)
    alb = stone_bg * (1.0 - a[:, :, None]) + rgb * a[:, :, None]
    solid = a > 0.35
    h_map = gaussian_filter(np.where(solid, 0.68, 0.0).astype(np.float32), sigma=0.9 * sc, mode="nearest")
    ev = gaussian_filter(np.where(solid, 0.72, 0.0).astype(np.float32), sigma=1.1 * sc, mode="nearest")
    sp = np.where(solid, 0.16, 0.17).astype(np.float32)
    return alb.astype(np.float32), h_map, ev, sp


def paint_set0_architecture(
    t_id: int,
    tile_idx16: np.ndarray,
    outer_bg: np.ndarray,
    outer_sand: np.ndarray,
    outer_grass: np.ndarray,
    stone_ref: np.ndarray,
    grass_ref: np.ndarray,
    tile_size: int = 128,
    stone_tile: np.ndarray | None = None,
    grass_tile: np.ndarray | None = None,
) -> tuple[np.ndarray, np.ndarray, np.ndarray] | None:
    """统一 Set 0（里斯本/西欧港）厚重手绘风欧式建筑立面：环境光遮蔽投影、风化雕石墙体与拱券、天然木纹门窗、集市条纹蓬廊、层叠石板瓦与平滑八角教堂穹顶。"""
    sc = tile_size / 128.0
    px = lambda v: int(round(v * sc))
    sand_col = np.array([162.0, 143.0, 117.0], dtype=np.float32)
    sand_mortar = np.array([108.0, 94.0, 78.0], dtype=np.float32)
    granite_col = np.array([94.0, 100.0, 111.0], dtype=np.float32)
    granite_mortar = np.array([56.0, 58.0, 65.0], dtype=np.float32)
    cream_col = np.array([186.0, 178.0, 162.0], dtype=np.float32)
    cream_mortar = np.array([128.0, 120.0, 108.0], dtype=np.float32)
    trim_col = np.array([202.0, 194.0, 176.0], dtype=np.float32)
    trim_shd = np.array([138.0, 130.0, 116.0], dtype=np.float32)
    trim_dark = np.array([86.0, 78.0, 68.0], dtype=np.float32)
    slate_col = np.array([72.0, 92.0, 115.0], dtype=np.float32)
    slate_shd = np.array([44.0, 55.0, 70.0], dtype=np.float32)
    terra_col = np.array([126.0, 96.0, 76.0], dtype=np.float32)
    terra_shd = np.array([78.0, 58.0, 46.0], dtype=np.float32)

    em_map = np.zeros((tile_size, tile_size), dtype=np.float32)
    yy_g, xx_g = np.mgrid[0:tile_size, 0:tile_size].astype(np.float32)

    def apply_soft_box_ao(alb_arr: np.ndarray, box_mask: np.ndarray, rad: float = 5.5, strength: float = 0.34) -> np.ndarray:
        ao = gaussian_filter(box_mask.astype(np.float32), sigma=rad * sc, mode="nearest")
        ao = np.clip(ao * 1.4, 0.0, 1.0) * ~box_mask * strength
        return alb_arr * (1.0 - ao[:, :, None])

    def draw_soft_stone_block(alb_arr: np.ndarray, x0: int, y0: int, x1: int, y1: int, base_tone: np.ndarray, top_hi: float = 1.11, bot_sh: float = 0.85):
        x0c, y0c = max(0, x0), max(0, y0)
        x1c, y1c = min(tile_size, x1), min(tile_size, y1)
        if x1c <= x0c or y1c <= y0c:
            return
        bh = max(1.0, float(y1c - y0c))
        bw = max(1.0, float(x1c - x0c))
        by, bx = np.mgrid[0:y1c - y0c, 0:x1c - x0c].astype(np.float32)
        grad = np.clip(top_hi - (by / bh) * (top_hi - bot_sh) - (bx / bw) * 0.05, bot_sh, top_hi)
        # 边缘柔化暗缝而非硬黑线
        edge_d = np.minimum(np.minimum(by, bh - 1.0 - by), np.minimum(bx, bw - 1.0 - bx))
        seam = np.clip((1.6 * sc - edge_d) / (1.3 * sc), 0.0, 1.0) * 0.45
        patch = base_tone[None, None, :] * grad[:, :, None] * (1.0 - seam[:, :, None]) + trim_dark[None, None, :] * seam[:, :, None]
        alb_arr[y0c:y1c, x0c:x1c] = np.clip(patch, 18.0, 240.0)

    def composite_over_ground(alb_src: np.ndarray, h_src: np.ndarray, smooth_mask_big: np.ndarray | None = None) -> tuple[np.ndarray, np.ndarray]:
        if smooth_mask_big is None and not np.any(outer_bg):
            return alb_src, h_src
        if smooth_mask_big is not None:
            m_a = np.clip(smooth_mask_big, 0.0, 1.0)
        else:
            ob_big = np.array(
                Image.fromarray((outer_bg.astype(np.uint8) * 255), mode="L").resize((tile_size, tile_size), Image.Resampling.BILINEAR),
                dtype=np.float32,
            ) / 255.0
            ob_big = gaussian_filter(ob_big, sigma=1.8 * sc, mode="nearest")
            m_a = np.clip((1.0 - ob_big) * 1.15, 0.0, 1.0)
        sand_bg = stone_tile if stone_tile is not None else np.broadcast_to(stone_ref[None, None, :], (tile_size, tile_size, 3)).astype(np.float32)
        grass_bg = grass_tile if grass_tile is not None else np.broadcast_to(grass_ref[None, None, :], (tile_size, tile_size, 3)).astype(np.float32)
        g_mix = np.where(
            np.array(Image.fromarray((outer_grass.astype(np.uint8) * 255), mode="L").resize((tile_size, tile_size), Image.Resampling.NEAREST))[:, :, None] > 127,
            grass_bg,
            sand_bg,
        )
        alb_res = g_mix * (1.0 - m_a[:, :, None]) + alb_src * m_a[:, :, None]
        h_res = h_src * m_a
        return alb_res, h_res

    def paint_parapet_edge(alb_arr: np.ndarray, top_cap: bool = False, left_quoin: bool = False, right_quoin: bool = False, tall_merlons: bool = False):
        top_h = px(42) if tall_merlons else px(30)
        if top_cap:
            cap_h = px(13) if not tall_merlons else px(17)
            draw_soft_stone_block(alb_arr, 0, 0, tile_size, cap_h, trim_col, top_hi=1.13, bot_sh=0.88)
            for mx in range(0, tile_size, px(32)):
                draw_soft_stone_block(alb_arr, mx + px(4), cap_h, mx + px(22), top_h - px(3), trim_shd * 0.90, top_hi=0.95, bot_sh=0.78)
                draw_soft_stone_block(alb_arr, mx + px(22), cap_h, mx + px(32), top_h - px(2), trim_col, top_hi=1.08, bot_sh=0.88)
            # 檐口向下投射的深邃环境遮蔽阴影（让檐线真正立体凸出！）
            eave_ao = np.exp(-np.maximum(0.0, yy_g - (top_h - 2.0 * sc)) / (11.0 * sc)) * (yy_g >= top_h - 2.0 * sc) * 0.34
            alb_arr[:] = alb_arr * (1.0 - eave_ao[:, :, None])
        q_y0 = top_h if top_cap else 0
        for side, qx0, qx1 in (("L", 0, px(20)) if left_quoin else ("", 0, 0), ("R", tile_size - px(20), tile_size) if right_quoin else ("", 0, 0)):
            if not side:
                continue
            q_mask = np.zeros((tile_size, tile_size), dtype=bool)
            for qy in range(q_y0, tile_size, px(32)):
                w_off = px(6) if ((qy // px(32)) % 2 == 0) else 0
                x0 = qx0 if side == "L" else qx0 - w_off
                x1 = qx1 + w_off if side == "L" else qx1
                y1 = min(tile_size, qy + px(31))
                draw_soft_stone_block(alb_arr, x0, qy, x1, y1, trim_col * (0.98 if w_off else 0.92))
                q_mask[qy:y1, max(0, x0):min(tile_size, x1)] = True
            alb_arr[:] = apply_soft_box_ao(alb_arr, q_mask, rad=4.5, strength=0.26)

    def paint_window_tile(alb_base: np.ndarray, h_base: np.ndarray, is_blue_glass: bool, is_balcony: bool = False) -> tuple[np.ndarray, np.ndarray]:
        alb = alb_base.copy()
        win_mask = np.zeros((tile_size, tile_size), dtype=bool)
        oak_dark = _make_oak_wood_grain(tile_size, np.array([76.0, 52.0, 32.0], dtype=np.float32), seed=31)
        oak_mid = _make_oak_wood_grain(tile_size, np.array([108.0, 74.0, 44.0], dtype=np.float32), seed=32)

        for wx0, wx1 in ((px(10), px(58)), (px(70), px(118))):
            wy0, wy1 = px(8), px(114)
            # 石砌窗框与底部突出窗台
            draw_soft_stone_block(alb, wx0 - px(5), wy0 - px(5), wx1 + px(5), wy1 + px(2), trim_col, top_hi=1.08, bot_sh=0.88)
            win_mask[max(0, wy0 - px(5)):min(tile_size, wy1 + px(8)), max(0, wx0 - px(6)):min(tile_size, wx1 + px(6))] = True
            # 窗户木内框凹槽
            alb[wy0:wy1, wx0:wx1] = oak_dark[wy0:wy1, wx0:wx1] * 0.72
            if is_blue_glass:
                for py0, py1 in ((wy0 + px(6), wy0 + px(48)), (wy0 + px(55), wy1 - px(6))):
                    gx0, gx1 = wx0 + px(5), wx1 - px(5)
                    gy, gx = np.mgrid[py0:py1, gx0:gx1].astype(np.float32)
                    ucx, ucy = (gx0 + gx1) * 0.5, py0 + (py1 - py0) * 0.62
                    rad = np.clip(1.0 - np.hypot((gx - ucx) / ((gx1 - gx0) * 0.62), (gy - ucy) / ((py1 - py0) * 0.68)), 0.0, 1.0)
                    glass_col = (
                        np.array([32.0, 82.0, 166.0])[None, None, :] * (1.0 - rad[:, :, None])
                        + np.array([112.0, 186.0, 242.0])[None, None, :] * rad[:, :, None]
                    )
                    alb[py0:py1, gx0:gx1] = glass_col
                    mx = (gx0 + gx1) // 2
                    alb[py0:py1, mx - px(1):mx + px(2)] = oak_dark[py0:py1, mx - px(1):mx + px(2)] * 0.85
                em_map[wy0 + px(6):wy1 - px(6), wx0 + px(5):wx1 - px(5)] = 0.65
            else:
                alb[wy0 + px(4):wy1 - px(4), wx0 + px(4):wx1 - px(4)] = oak_mid[wy0 + px(4):wy1 - px(4), wx0 + px(4):wx1 - px(4)]
                for sy in range(wy0 + px(11), wy1 - px(10), px(12)):
                    alb[sy:sy + px(3), wx0 + px(5):wx1 - px(5)] *= 0.54
                    alb[sy + px(3):sy + px(5), wx0 + px(5):wx1 - px(5)] *= 1.12
                mx = (wx0 + wx1) // 2
                alb[wy0:wy1, mx - px(2):mx + px(2)] = oak_dark[wy0:wy1, mx - px(2):mx + px(2)] * 0.78
            # 窗框上部对内部投射的柔和遮蔽阴影
            win_ao = np.exp(-np.maximum(0.0, yy_g - wy0) / (6.5 * sc)) * (yy_g >= wy0) * (yy_g <= wy1) * 0.34
            alb[:, wx0:wx1] *= (1.0 - win_ao[:, wx0:wx1, None])
            # 窗台挑檐石块
            draw_soft_stone_block(alb, wx0 - px(7), wy1 - px(1), wx1 + px(7), wy1 + px(9), trim_col * 1.04, top_hi=1.12, bot_sh=0.80)

        alb = apply_soft_box_ao(alb, win_mask, rad=5.5, strength=0.30)
        if is_balcony:
            draw_soft_stone_block(alb, 0, px(4), tile_size, px(20), trim_col)
            for bx in range(px(8), tile_size, px(16)):
                alb[px(20):px(76), bx:bx + px(5)] = np.array([56.0, 58.0, 66.0], dtype=np.float32)
            draw_soft_stone_block(alb, 0, px(74), tile_size, px(86), trim_shd)
        h_out = h_base.copy()
        h_out[px(6):px(116), px(6):px(122)] = 0.62
        return alb, h_out

    def paint_arch_cap(alb: np.ndarray, h_map: np.ndarray, is_left: bool, r_in_px: float, r_out_px: float, has_mullions: bool = True) -> tuple[np.ndarray, np.ndarray]:
        cx_a = float(tile_size) if is_left else 0.0
        cy_a = float(tile_size)
        dist = np.hypot(xx_g - cx_a, yy_g - cy_a)
        r_in, r_out = r_in_px * sc, r_out_px * sc
        in_cav = dist < r_in
        in_ring = (dist >= r_in) & (dist <= r_out)
        # 拱石外周柔化接触阴影
        ring_ao = np.clip((r_out + 9.0 * sc - dist) / (9.0 * sc), 0.0, 1.0) * (dist > r_out) * 0.30
        alb[:] = alb * (1.0 - ring_ao[:, :, None])

        # 暖木透光/雕刻拱顶格窗扇面，消除纯黑死洞感
        cav_fade = np.clip(0.86 + 0.34 * (dist / max(1.0, r_in)), 0.72, 1.15)
        alb[in_cav] = np.clip(np.array([56.0, 44.0, 36.0])[None, None, :] * cav_fade[:, :, None], 22.0, 108.0)[in_cav]
        ang = np.arctan2(cy_a - yy_g, xx_g - cx_a if is_left else cx_a - xx_g)
        if has_mullions:
            # 清晰暖石/实木放射状弦月窗棂 + 底框横槛 + 柔光窗格
            panes = in_cav & (dist < r_in - px(6)) & (yy_g < cy_a - px(12))
            glass_rad = np.clip(1.0 - dist / max(1.0, r_in), 0.15, 1.0)
            alb[panes] = np.clip((np.array([62.0, 74.0, 92.0])[None, None, :] * (1.0 - glass_rad[:, :, None] * 0.4) + np.array([116.0, 134.0, 152.0])[None, None, :] * (glass_rad[:, :, None] * 0.4)), 24.0, 170.0)[panes]
            mullion = in_cav & ((np.abs(ang - 0.45) < 0.085) | (np.abs(ang - 0.96) < 0.085) | (yy_g >= cy_a - px(12)))
            alb[mullion] = trim_col * 0.88

        # 独立微调色温的径向楔形拱石 (voussoirs)
        v_idx = np.floor(ang * 7.0)
        v_frac = (ang * 7.0) % 1.0
        v_tone = 1.0 + (((v_idx.astype(np.int32) * 29) % 7) - 3) * 0.018
        stone_shade = np.clip((0.92 + 0.14 * np.sin(ang)) * v_tone, 0.80, 1.12)
        radial_bevel = np.clip(1.06 - (dist - r_in) / max(1.0, r_out - r_in) * 0.14, 0.88, 1.08)
        voussoir_gap = in_ring & ((v_frac < 0.06) | (v_frac > 0.94) | (dist < r_in + px(2)) | (dist > r_out - px(2)))
        alb[in_ring] = np.clip(trim_col[None, None, :] * stone_shade[:, :, None] * radial_bevel[:, :, None], 0.0, 240.0)[in_ring]
        alb[voussoir_gap] = trim_dark * 0.92
        h_map[in_ring] = 0.84
        h_map[in_cav] = 0.32
        return alb, h_map

    def paint_arch_span(alb: np.ndarray, h_map: np.ndarray, r_in_px: float, r_out_px: float) -> tuple[np.ndarray, np.ndarray]:
        """连续宽跨拱廊中段，在像素坐标与材质亮度上与左右 paint_arch_cap 严格无缝对接。"""
        y_top = float(tile_size) - r_out_px * sc
        y_in = float(tile_size) - r_in_px * sc
        top_ao = np.clip((y_top - yy_g) / (9.0 * sc), 0.0, 1.0)
        wall_fade = (1.0 - (1.0 - top_ao) * 0.30) * (yy_g < y_top)
        alb[:] = np.where((yy_g < y_top)[:, :, None], alb * (1.0 - np.clip((9.0 * sc - np.maximum(0.0, y_top - yy_g)) / (9.0 * sc), 0.0, 1.0)[:, :, None] * 0.30), alb)
        in_cav = yy_g > y_in
        cav_fade = np.clip(0.86 + 0.34 * ((float(tile_size) - yy_g) / max(1.0, r_in_px * sc)), 0.72, 1.15)
        alb[in_cav] = np.clip(np.array([56.0, 44.0, 36.0])[None, None, :] * cav_fade[:, :, None], 22.0, 108.0)[in_cav]
        panes = in_cav & (yy_g >= y_in + px(6)) & (yy_g < float(tile_size) - px(12))
        glass_rad = np.clip(1.0 - (float(tile_size) - yy_g) / max(1.0, r_in_px * sc), 0.15, 1.0)
        alb[panes] = np.clip(
            (np.array([62.0, 74.0, 92.0])[None, None, :] * (1.0 - glass_rad[:, :, None] * 0.4)
             + np.array([116.0, 134.0, 152.0])[None, None, :] * (glass_rad[:, :, None] * 0.4)),
            24.0, 170.0,
        )[panes]
        mx_dist = np.minimum(np.abs((xx_g % (42.666 * sc)) - 21.333 * sc), 999.0)
        mullion = in_cav & ((mx_dist < 3.6 * sc) | (yy_g >= float(tile_size) - px(12)))
        alb[mullion] = trim_col * 0.88
        in_ring = (yy_g >= y_top) & (yy_g <= y_in)
        jx = xx_g / (22.0 * sc)
        v_idx = np.floor(jx)
        v_frac = jx % 1.0
        v_tone = 1.0 + (((v_idx.astype(np.int32) * 29) % 7) - 3) * 0.018
        stone_shade = np.clip(1.06 * v_tone, 0.80, 1.12)
        radial_bevel = np.clip(1.06 - (yy_g - y_top) / max(1.0, y_in - y_top) * 0.14, 0.88, 1.08)
        voussoir_gap = in_ring & ((v_frac < 0.06) | (v_frac > 0.94) | (yy_g < y_top + px(2)) | (yy_g > y_in - px(2)))
        alb[in_ring] = np.clip(trim_col[None, None, :] * stone_shade[:, :, None] * radial_bevel[:, :, None], 0.0, 240.0)[in_ring]
        alb[voussoir_gap] = trim_dark * 0.92
        h_map[in_ring] = 0.84
        h_map[in_cav] = 0.32
        return alb, h_map

    # 1) 暖砂岩墙面系 (101, 93..99, 102, 104, 103 拱窗阳台)
    if t_id in (93, 94, 95, 96, 97, 98, 99, 101, 102, 103, 104):
        alb, h_map = _make_ashlar_tile(tile_size, sand_col, sand_mortar, seed=1)
        if t_id in (98, 99):
            alb_w, h_w = paint_window_tile(alb, h_map, is_blue_glass=(t_id == 98))
            return alb_w, h_w, em_map
        if t_id == 103:
            # 与 102 / 104 无缝衔接的宽跨连拱天窗廊眉
            alb_b, h_b = paint_arch_span(alb, h_map, r_in_px=72.0, r_out_px=102.0)
            return alb_b, h_b, em_map
        if t_id in (93, 94, 95, 96, 97):
            paint_parapet_edge(alb, top_cap=(t_id in (94, 95, 96)), left_quoin=(t_id in (93, 94)), right_quoin=(t_id in (96, 97)))
            if t_id in (94, 95, 96):
                h_map[:px(30), :] = 0.80
            return alb, h_map, em_map
        if t_id in (102, 104):
            alb, h_map = paint_arch_cap(alb, h_map, is_left=(t_id == 102), r_in_px=72.0, r_out_px=102.0, has_mullions=True)
            return alb, h_map, em_map
        return alb, h_map, em_map

    # 2) 深灰花岗岩墙面与教堂垛口廊柱系 (217..223, 225..228, 163, 181, 182)
    if t_id in (163, 181, 182, 217, 218, 219, 220, 221, 222, 223, 225, 226, 227, 228):
        alb, h_map = _make_ashlar_tile(tile_size, granite_col, granite_mortar, seed=2, dark_mode=True)
        if t_id in (222, 223):
            alb_w, h_w = paint_window_tile(alb, h_map, is_blue_glass=(t_id == 222), is_balcony=False)
            return alb_w, h_w, em_map
        if t_id == 227:
            # 与 226 / 228 无缝衔接的宽跨花岗岩拱顶天窗廊眉
            alb_b, h_b = paint_arch_span(alb, h_map, r_in_px=72.0, r_out_px=102.0)
            return alb_b, h_b, em_map
        if t_id in (217, 218, 219, 220, 221, 163):
            is_top_c = t_id in (218, 219, 220, 163)
            paint_parapet_edge(alb, top_cap=is_top_c, left_quoin=(t_id in (217, 218)), right_quoin=(t_id in (220, 221)), tall_merlons=(t_id == 163))
            if is_top_c:
                h_map[:px(44 if t_id == 163 else 30), :] = 0.82
            return alb, h_map, em_map
        if t_id in (181, 182):
            paint_parapet_edge(alb, top_cap=True, tall_merlons=True)
            for col_x in (px(12), px(60), px(106)):
                draw_soft_stone_block(alb, col_x, px(44), col_x + px(14), tile_size, trim_col)
            return alb, h_map, em_map
        if t_id in (226, 228):
            alb, h_map = paint_arch_cap(alb, h_map, is_left=(t_id == 226), r_in_px=72.0, r_out_px=102.0, has_mullions=True)
            return alb, h_map, em_map
        return alb, h_map, em_map

    # 3) 酒馆/集市折叠布篷走廊与地面遮蔽投影 (178, 216, 231, 16)
    if t_id in (178, 216, 231, 16):
        if t_id == 16:
            # 清爽地面石砖，仅保留顶部蓬檐落在地面的自然柔和投影
            alb_g = stone_tile.copy() if stone_tile is not None else np.broadcast_to(stone_ref[None, None, :], (tile_size, tile_size, 3)).astype(np.float32).copy()
            cast_ao = np.exp(-yy_g / (16.0 * sc)) * 0.28
            alb_g *= (1.0 - cast_ao[:, :, None])
            return alb_g, np.zeros((tile_size, tile_size), dtype=np.float32), em_map
        # 178(左石柱起头), 216(连续条纹篷), 231(右端收尾)
        alb_a = np.full((tile_size, tile_size, 3), 38.0, dtype=np.float32)
        h_a = np.full((tile_size, tile_size), 0.78, dtype=np.float32)
        # 底部拱廊纵深阴影凹洞 (rows 96..128)
        alb_a[px(94):, :] = np.array([34.0, 28.0, 26.0], dtype=np.float32)
        # 帆布褶皱条纹遮阳篷 (rows 0..94)：奶象牙色与典雅暖赭灰褐相间，带立体弧折光影与扇贝垂边
        canvas_light = np.array([224.0, 214.0, 194.0], dtype=np.float32)
        canvas_stripe = np.array([152.0, 108.0, 82.0], dtype=np.float32)
        stripe_w = 32.0 * sc
        s_pos = (xx_g % stripe_w) / stripe_w
        is_col_s = (s_pos >= 0.48)
        fold_shade = 0.90 + 0.14 * np.sin(s_pos * np.pi)
        slope_grad = np.clip(1.06 - (yy_g / (94.0 * sc)) * 0.16, 0.85, 1.08)
        # 扇贝形波浪垂边 (rows 80..96)
        scallop_y = 84.0 * sc + 8.0 * sc * np.abs(np.sin(xx_g * np.pi / (stripe_w * 0.5)))
        in_awning = yy_g < scallop_y
        awning_col = np.where(is_col_s[:, :, None], canvas_stripe[None, None, :], canvas_light[None, None, :])
        awning_col = np.clip(awning_col * fold_shade[:, :, None] * slope_grad[:, :, None], 24.0, 240.0)
        # 垂边落影
        edge_ao = np.exp(-np.maximum(0.0, yy_g - scallop_y) / (7.0 * sc)) * (yy_g >= scallop_y) * 0.45
        alb_a = np.where(in_awning[:, :, None], awning_col, alb_a * (1.0 - edge_ao[:, :, None]))
        # 178 左侧或 231 右侧保留石砌立柱与砖墙收边
        if t_id == 178:
            ash_w, _ = _make_ashlar_tile(tile_size, sand_col, sand_mortar, seed=11)
            alb_a[:, :px(24)] = ash_w[:, :px(24)]
            draw_soft_stone_block(alb_a, px(14), px(6), px(28), tile_size, trim_col)
        elif t_id == 231:
            ash_w, _ = _make_ashlar_tile(tile_size, sand_col, sand_mortar, seed=12)
            alb_a[:, tile_size - px(24):] = ash_w[:, tile_size - px(24):]
            draw_soft_stone_block(alb_a, tile_size - px(28), px(6), tile_size - px(14), tile_size, trim_col)
        return alb_a, h_a, em_map

    # 4) 天然木纹雕木门与柔和石柱门框 (22, 23, 41..46)
    if t_id in (22, 23, 41, 42, 43, 44, 45, 46):
        is_left = t_id in (22, 41, 43, 45)
        is_bottom = t_id in (22, 23)
        oak_frame = _make_oak_wood_grain(tile_size, np.array([62.0, 42.0, 26.0], dtype=np.float32), seed=41)
        oak_door = _make_oak_wood_grain(tile_size, np.array([118.0, 80.0, 44.0], dtype=np.float32), seed=42)
        oak_panel = _make_oak_wood_grain(tile_size, np.array([98.0, 66.0, 36.0], dtype=np.float32), seed=43)

        alb = oak_frame.copy()
        qx0, qx1 = (0, px(28)) if is_left else (tile_size - px(28), tile_size)
        q_mask = np.zeros((tile_size, tile_size), dtype=bool)
        for qy in range(0, tile_size, px(32)):
            c_blk = trim_col * (0.94 if ((qy // px(32)) % 2 == 0) else 0.84)
            draw_soft_stone_block(alb, qx0, qy, qx1, min(tile_size, qy + px(31)), c_blk)
            q_mask[qy:min(tile_size, qy + px(31)), qx0:qx1] = True

        fx0, fx1 = (px(28), tile_size) if is_left else (0, tile_size - px(28))
        # 深邃门套投影凹陷
        alb[:, fx0:fx1] = oak_frame[:, fx0:fx1] * 0.72
        dx0 = fx0 + px(9) if is_left else px(3)
        dx1 = tile_size - px(3) if is_left else fx1 - px(9)
        y_top = 0 if is_bottom else px(7)
        y_bot = tile_size - px(10) if is_bottom else tile_size
        alb[y_top:y_bot, dx0:dx1] = oak_door[y_top:y_bot, dx0:dx1]
        # 门板外圈竖挺微坡高光与中间门缝阴翳
        alb[y_top:y_bot, dx0:dx0 + px(3)] *= 1.10
        alb[y_top:y_bot, dx1 - px(3):dx1] *= 0.86
        if is_left:
            alb[y_top:y_bot, tile_size - px(3):tile_size] *= 0.55
        else:
            alb[y_top:y_bot, 0:px(3)] *= 0.55

        if is_bottom:
            # 石砌门槛 + 门下接触影
            draw_soft_stone_block(alb, fx0, tile_size - px(11), fx1, tile_size, trim_col * 0.88)
            alb[px(16):tile_size - px(24), dx0 + px(12):dx1 - px(12)] = oak_panel[px(16):tile_size - px(24), dx0 + px(12):dx1 - px(12)] * 0.90
            alb[px(24):tile_size - px(32), dx0 + px(18):dx1 - px(18)] = oak_door[px(24):tile_size - px(32), dx0 + px(18):dx1 - px(18)] * 1.06
            # 黄铜门环高光
            hx = dx1 - px(13) if is_left else dx0 + px(13)
            ring_d = np.hypot(xx_g - hx, yy_g - 12.0 * sc)
            alb[ring_d < 5.2 * sc] = np.array([216.0, 174.0, 82.0], dtype=np.float32)
            alb[ring_d < 2.2 * sc] = np.array([248.0, 224.0, 146.0], dtype=np.float32)
        else:
            # 门框上沿横梁对整扇木门投射柔和阴影
            lintel_ao = np.exp(-yy_g / (14.0 * sc)) * 0.36
            alb[:, dx0:dx1] *= (1.0 - lintel_ao[:, dx0:dx1, None])
            px0, py0, px1, py1 = dx0 + px(13), px(20), dx1 - px(13), tile_size - px(14)
            if t_id in (41, 42):
                alb[py0:py1, px0:px1] = oak_panel[py0:py1, px0:px1] * 0.78
                for ly in range(py0 + px(7), py1 - px(5), px(11)):
                    alb[ly:ly + px(5), px0 + px(3):px1 - px(3)] = oak_door[ly:ly + px(5), px0 + px(3):px1 - px(3)] * 1.12
                    alb[ly + px(5):ly + px(7), px0 + px(3):px1 - px(3)] *= 0.58
            elif t_id in (43, 44):
                gy, gx = np.mgrid[py0:py1, px0:px1].astype(np.float32)
                ucx, ucy = (px0 + px1) * 0.5, py0 + (py1 - py0) * 0.65
                rad = np.clip(1.0 - np.hypot((gx - ucx) / ((px1 - px0) * 0.65), (gy - ucy) / ((py1 - py0) * 0.70)), 0.0, 1.0)
                glass = np.array([176.0, 108.0, 48.0])[None, None, :] * (1.0 - rad[:, :, None]) + np.array([248.0, 212.0, 134.0])[None, None, :] * rad[:, :, None]
                alb[py0:py1, px0:px1] = glass
                ymid = (py0 + py1) // 2
                alb[ymid - px(1):ymid + px(2), px0:px1] = oak_frame[ymid - px(1):ymid + px(2), px0:px1] * 0.85
                em_map[py0:py1, px0:px1] = 0.85
            else:
                gy, gx = np.mgrid[py0:py1, px0:px1].astype(np.float32)
                ucx, ucy = (px0 + px1) * 0.5, py0 + (py1 - py0) * 0.62
                rad = np.clip(1.0 - np.hypot((gx - ucx) / ((px1 - px0) * 0.65), (gy - ucy) / ((py1 - py0) * 0.70)), 0.0, 1.0)
                glass = np.array([28.0, 74.0, 152.0])[None, None, :] * (1.0 - rad[:, :, None]) + np.array([124.0, 196.0, 244.0])[None, None, :] * rad[:, :, None]
                alb[py0:py1, px0:px1] = glass
                ymid = (py0 + py1) // 2
                alb[ymid - px(1):ymid + px(2), px0:px1] = oak_frame[ymid - px(1):ymid + px(2), px0:px1] * 0.85
                em_map[py0:py1, px0:px1] = 0.78
        alb = apply_soft_box_ao(alb, q_mask, rad=4.5, strength=0.25)
        h_map = np.full((tile_size, tile_size), 0.58, dtype=np.float32)
        h_map[:, qx0:qx1] = 0.76
        return alb, h_map, em_map

    # 5) 蓝灰鱼鳞石板屋顶系 (50, 51, 74, 75, 76, 82, 87, 88, 89)
    if t_id in (50, 51, 74, 75, 76, 82, 87, 88, 89):
        alb, h_map = _make_shingle_tile(tile_size, slate_col, slate_shd, seed=3)
        if t_id in (74, 75, 76):
            draw_soft_stone_block(alb, 0, px(5), tile_size, px(30), trim_col, top_hi=1.12, bot_sh=0.84)
            ao = np.exp(-np.maximum(0.0, yy_g - 30.0 * sc) / (8.0 * sc)) * (yy_g >= 30.0 * sc) * 0.30
            alb *= (1.0 - ao[:, :, None])
        if t_id in (50, 74, 87):
            draw_soft_stone_block(alb, 0, px(24) if t_id == 74 else 0, px(20), tile_size, trim_col)
        if t_id in (51, 76, 89):
            draw_soft_stone_block(alb, tile_size - px(20), px(24) if t_id == 76 else 0, tile_size, tile_size, trim_col * 0.94)
        alb_out, h_out = composite_over_ground(alb, h_map)
        return alb_out, h_out, em_map

    # 6) 浅灰石灰石拱门屋与褐瓦屋顶系 (166, 189, 190, 191, 30, 49, 193..201, 230, 232, 238, 239, 47, 48, 29, 35)
    if t_id in (166, 189, 190, 191, 30, 49, 197, 230, 232, 238, 239, 47, 48, 29, 35):
        alb, h_map = _make_ashlar_tile(tile_size, cream_col, cream_mortar, seed=4)
        if t_id == 166:
            return alb, h_map, em_map
        if t_id == 230:
            paint_parapet_edge(alb, top_cap=True, left_quoin=True, tall_merlons=True)
            h_map[:px(44), :] = 0.84
            return alb, h_map, em_map
        if t_id in (30, 49, 29, 35):
            alb_res = stone_tile.copy() if stone_tile is not None else np.broadcast_to(stone_ref[None, None, :], (tile_size, tile_size, 3)).astype(np.float32).copy()
            h_res = np.zeros((tile_size, tile_size), dtype=np.float32)
            col_slice = slice(0, px(32 if t_id in (30, 49) else 20)) if t_id in (30, 29) else slice(tile_size - px(32 if t_id in (30, 49) else 20), tile_size)
            alb_res[:, col_slice] = alb[:, col_slice]
            h_res[:, col_slice] = 0.85
            jw = (32.0 if t_id in (30, 49) else 20.0) * sc
            dist_p = np.maximum(0.0, xx_g - jw) if t_id in (30, 29) else np.maximum(0.0, (tile_size - jw) - xx_g)
            p_ao = np.exp(-dist_p / (7.0 * sc)) * (dist_p > 0.0) * 0.28
            alb_res *= (1.0 - p_ao[:, :, None])
            return alb_res, h_res, em_map
        if t_id in (190, 238):
            # 190/238 宽门楣横跨段：石灰岩挑檐横梁 + 温暖纵深拱廊（消除 75% 纯黑死块）
            draw_soft_stone_block(alb, 0, px(6), tile_size, px(34), trim_col * 1.02, top_hi=1.12, bot_sh=0.84)
            floor_fade = np.clip((yy_g - 68.0 * sc) / (60.0 * sc), 0.0, 1.0)
            deep_c = np.array([54.0, 44.0, 38.0], dtype=np.float32)
            bay_rgb = np.clip(deep_c[None, None, :] * (1.0 - floor_fade[:, :, None] * 0.52) + (stone_ref * 0.58)[None, None, :] * (floor_fade[:, :, None] * 0.52), 24.0, 165.0)
            alb[px(34):, :] = bay_rgb[px(34):, :]
            if t_id == 238:
                # 238 带有古典扇形木格窗棂
                for gx in (px(24), px(64), px(104)):
                    alb[px(38):px(108), gx - px(3):gx + px(3)] = np.array([96.0, 68.0, 44.0], dtype=np.float32)
            top_ao = np.exp(-np.maximum(0.0, yy_g - 34.0 * sc) / (10.0 * sc)) * (yy_g >= 34.0 * sc) * 0.36
            alb *= (1.0 - top_ao[:, :, None])
            h_map[:] = np.where(yy_g < px(34), 0.84, 0.42).astype(np.float32)
            return alb, h_map, em_map
        if t_id == 197:
            paint_parapet_edge(alb, top_cap=True, right_quoin=True, tall_merlons=True)
            h_map[:px(44), :] = 0.84
            return alb, h_map, em_map
        if t_id in (47, 48):
            # 塞维利亚大教堂宽三跨门洞左右雕石壁柱与阴翳门槛（无缝过渡至中间 34 过道石砖）
            is_l = (t_id == 47)
            base_plaza = stone_tile.copy() if stone_tile is not None else np.broadcast_to(stone_ref[None, None, :], (tile_size, tile_size, 3)).astype(np.float32).copy()
            res = base_plaza * 0.912
            if is_l:
                draw_soft_stone_block(res, 0, 0, px(34), tile_size, trim_col * 0.96)
                j_ao = np.exp(-np.maximum(0.0, xx_g - 34.0 * sc) / (10.0 * sc)) * (xx_g >= 34.0 * sc) * 0.28
            else:
                draw_soft_stone_block(res, tile_size - px(34), 0, tile_size, tile_size, trim_col * 0.94)
                j_ao = np.exp(-np.maximum(0.0, (tile_size - 34.0 * sc) - xx_g) / (10.0 * sc)) * (xx_g <= tile_size - 34.0 * sc) * 0.28
            res *= (1.0 - j_ao[:, :, None])
            h_map[:] = np.where((xx_g < px(34)) if is_l else (xx_g >= tile_size - px(34)), 0.85, 0.28).astype(np.float32)
            return res, h_map, em_map
        is_l_arch = t_id in (189, 232)
        alb, h_map = paint_arch_cap(alb, h_map, is_left=is_l_arch, r_in_px=96.0, r_out_px=126.0, has_mullions=(t_id in (232, 239)))
        h_map[:] = 0.85
        h_map[np.hypot(xx_g - (float(tile_size) if is_l_arch else 0.0), yy_g - float(tile_size)) < 96.0 * sc] = 0.32
        return alb, h_map, em_map

    if t_id in (25, 26, 133, 143, 193, 194, 195, 196, 198, 199, 200, 201):
        alb, h_map = _make_shingle_tile(tile_size, terra_col, terra_shd, seed=5)
        if t_id == 133:
            wall_a, wall_h = _make_ashlar_tile(tile_size, cream_col, cream_mortar, seed=4)
            res = alb.copy()
            res[:px(24), :] = grass_ref[None, None, :]
            res[px(24):px(90), :] = wall_a[px(24):px(90), :]
            for mx in range(0, tile_size, px(32)):
                draw_soft_stone_block(res, mx + px(10), px(12), mx + px(22), px(34), trim_col * 1.04)
            draw_soft_stone_block(res, 0, px(84), tile_size, px(98), trim_col * 0.95)
            h_res = np.where(yy_g < px(14), 0.0, 0.82).astype(np.float32)
            return res, h_res, em_map
        if t_id == 143:
            wall_a, _ = _make_ashlar_tile(tile_size, cream_col, cream_mortar, seed=4)
            res = alb.copy()
            draw_soft_stone_block(res, 0, px(38), tile_size, px(64), trim_col * 0.96, top_hi=1.10, bot_sh=0.84)
            res[px(64):, :] = wall_a[px(64):, :]
            eave_ao = np.exp(-np.maximum(0.0, yy_g - 64.0 * sc) / (9.0 * sc)) * (yy_g >= 64.0 * sc) * 0.32
            res[px(64):, :] *= (1.0 - eave_ao[px(64):, :, None])
            return res, np.full((tile_size, tile_size), 0.82, dtype=np.float32), em_map
        if t_id in (193, 194, 195):
            draw_soft_stone_block(alb, 0, 0, tile_size, px(24), trim_col, top_hi=1.10, bot_sh=0.86)
            ao = np.exp(-np.maximum(0.0, yy_g - 24.0 * sc) / (8.0 * sc)) * (yy_g >= 24.0 * sc) * 0.30
            alb *= (1.0 - ao[:, :, None])
        if t_id in (193, 196, 199):
            draw_soft_stone_block(alb, 0, 0, px(20), tile_size, trim_col)
        if t_id in (195, 198, 201):
            draw_soft_stone_block(alb, tile_size - px(20), 0, tile_size, tile_size, trim_col * 0.94)
        return alb, h_map, em_map

    # 7) 里斯本大教堂尖顶十字架与平滑八角蓝石板穹顶 (202..214)
    if 202 <= t_id <= 214:
        alb, h_map = _make_shingle_tile(tile_size, slate_col, slate_shd, seed=6)
        if t_id in (202, 203, 204):
            # 里斯本皇宫/教堂阶梯露台左翼瓦面与石质矮墙边线：保持干净暖红陶瓦底色，由 WebGL2 实时日光投射自然 45° 斜影，绝不烘焙死黑方块！
            t_alb, t_h = _make_shingle_tile(tile_size, terra_col, terra_shd, seed=5)
            lit_alb = np.clip(t_alb * 0.90, 24.0, 235.0).astype(np.float32)
            if t_id in (202, 204):
                res = lit_alb.copy()
                draw_soft_stone_block(res, 0, 0, px(22), tile_size, trim_col * 0.96)
                par_ao = np.exp(-np.maximum(0.0, xx_g - 22.0 * sc) / (8.0 * sc)) * (xx_g >= 22.0 * sc) * 0.24
                res *= (1.0 - par_ao[:, :, None])
                return res, np.full((tile_size, tile_size), 0.85, dtype=np.float32), em_map
            res = lit_alb.copy()
            draw_soft_stone_block(res, 0, 0, tile_size, px(22), trim_col * 0.98, top_hi=1.10, bot_sh=0.86)
            draw_soft_stone_block(res, 0, 0, px(22), tile_size, trim_col * 0.96)
            in_ao = np.exp(-np.maximum(0.0, np.minimum(xx_g - 22.0 * sc, yy_g - 22.0 * sc)) / (8.0 * sc)) * (xx_g >= 22.0 * sc) * (yy_g >= 22.0 * sc) * 0.24
            res *= (1.0 - in_ao[:, :, None])
            return res, np.full((tile_size, tile_size), 0.85, dtype=np.float32), em_map
        if t_id == 205:
            # 雕塑石十字架（背景严格对齐周边沙滩 tile_4 / 草原，零方框色差）
            alb_c = stone_tile.copy() if stone_tile is not None else np.broadcast_to(stone_ref[None, None, :], (tile_size, tile_size, 3)).astype(np.float32).copy()
            draw_soft_stone_block(alb_c, px(36), tile_size - px(22), px(92), tile_size, trim_col)
            draw_soft_stone_block(alb_c, px(55), px(8), px(73), tile_size - px(10), trim_col * 1.04)
            draw_soft_stone_block(alb_c, px(28), px(36), px(100), px(54), trim_col * 1.04)
            cross_mask = ((xx_g >= px(54)) & (xx_g <= px(74)) & (yy_g >= px(7)) & (yy_g <= tile_size)) | (
                (xx_g >= px(27)) & (xx_g <= px(101)) & (yy_g >= px(35)) & (yy_g <= px(55))
            ) | ((xx_g >= px(35)) & (xx_g <= px(93)) & (yy_g >= tile_size - px(23)))
            alb_out, h_out = composite_over_ground(alb_c, np.full((tile_size, tile_size), 0.78, dtype=np.float32), smooth_mask_big=gaussian_filter(cross_mask.astype(np.float32), sigma=1.1 * sc))
            return alb_out, h_out, em_map
        # 206..214 八角穹顶：用解析平滑斜坡剪影彻底消除顶排 206/207/208 阶梯锯齿！
        col_mod = (t_id - 206) % 3
        shade_f = 1.12 if col_mod == 0 else (0.98 if col_mod == 1 else 0.78)
        alb = np.clip(alb * shade_f, 16.0, 238.0)
        smooth_dome = None
        if t_id == 206:
            # 左斜锥面从左下 (0, 128) 平滑上升至右上 (128, 36)
            slope_y = 128.0 * sc - (xx_g / tile_size) * 92.0 * sc
            smooth_dome = np.clip((yy_g - slope_y) / (2.2 * sc) + 0.5, 0.0, 1.0)
        elif t_id == 207:
            # 居中拱尖承接 205 石十字架底座
            cone_y = 4.0 * sc + np.abs(xx_g - 64.0 * sc) * 0.52
            smooth_dome = np.clip((yy_g - cone_y) / (2.2 * sc) + 0.5, 0.0, 1.0)
        elif t_id == 208:
            # 右斜锥面从左上 (0, 36) 平滑下降至右下 (128, 128)
            slope_y = 36.0 * sc + (xx_g / tile_size) * 92.0 * sc
            smooth_dome = np.clip((yy_g - slope_y) / (2.2 * sc) + 0.5, 0.0, 1.0)
        alb_out, h_out = composite_over_ground(alb, h_map, smooth_mask_big=smooth_dome)
        return alb_out, h_out, em_map

    # 8) 里斯本皇宫门楼大拱门、两翼石柱壁龛与御道石缘 (162,164,165,168..177,179,180,183..188,192,229,18,33,34,38,39,40)
    # 关键：御道与门廊开放地面必须使用与 tid=14 码头青石完全一致的 pier_floor 基色 (stone_ref * 0.912)
    # 并在 build_textures 中输出 spec=0.23 / elev=0.0，才能让 WebGL2 世界坐标石板铺装贯穿无接缝。
    pier_floor = stone_ref * 0.912

    if t_id in (33, 38, 39):
        alb = np.broadcast_to(pier_floor[None, None, :], (tile_size, tile_size, 3)).astype(np.float32).copy()
        h_map = np.zeros((tile_size, tile_size), dtype=np.float32)
        curb_x0, curb_x1 = (0, px(28)) if t_id == 33 else (tile_size - px(28), tile_size)
        curb_mask = np.zeros((tile_size, tile_size), dtype=bool)
        for ky in range(0, tile_size, px(32)):
            draw_soft_stone_block(alb, curb_x0, ky, curb_x1, ky + px(31), trim_col * 0.96, top_hi=1.08, bot_sh=0.88)
        curb_mask[:, curb_x0:curb_x1] = True
        h_map[curb_mask] = 0.44
        alb = apply_soft_box_ao(alb, curb_mask, rad=3.0, strength=0.16)
        return alb, h_map, em_map

    if t_id in (18, 19, 20, 34, 40, 169, 170):
        alb = np.broadcast_to(pier_floor[None, None, :], (tile_size, tile_size, 3)).astype(np.float32).copy()
        h_map = np.zeros((tile_size, tile_size), dtype=np.float32)
        # 移除 1993 EGA 烘焙地面黑影，在 19/20/169/34/170 顶部柔和衔接门洞纵深采光渐变，外侧保留与拱门立柱衔接的石墩
        if t_id in (19, 20, 169, 34, 170):
            portal_ao = np.exp(-yy_g / (16.0 * sc)) * (0.28 if t_id in (19, 20) else 0.36)
            alb *= (1.0 - portal_ao[:, :, None])
        if t_id == 169:
            draw_soft_stone_block(alb, 0, 0, px(16), px(40), trim_col * 0.96)
            h_map[:px(40), :px(16)] = 0.84
            alb = apply_soft_box_ao(alb, h_map > 0.5, rad=4.0, strength=0.22)
        elif t_id == 170:
            draw_soft_stone_block(alb, tile_size - px(16), 0, tile_size, px(40), trim_col * 0.96)
            h_map[:px(40), tile_size - px(16):] = 0.84
            alb = apply_soft_box_ao(alb, h_map > 0.5, rad=4.0, strength=0.22)
        return alb, h_map, em_map

    if t_id in (162, 164, 172, 173, 229):
        alb, h_map = _make_ashlar_tile(tile_size, cream_col, cream_mortar, seed=4)
        if t_id in (162, 164):
            paint_parapet_edge(alb, top_cap=True, tall_merlons=True)
            h_map[:px(44), :] = 0.84
        if t_id in (162, 172):
            p_y0 = px(44) if t_id == 162 else 0
            draw_soft_stone_block(alb, 0, p_y0, px(24), tile_size, trim_col * 0.98)
            p_m = np.zeros((tile_size, tile_size), dtype=bool)
            p_m[p_y0:, :px(24)] = True
            alb = apply_soft_box_ao(alb, p_m, rad=4.5, strength=0.26)
        elif t_id in (164, 173):
            p_y0 = px(44) if t_id == 164 else 0
            draw_soft_stone_block(alb, tile_size - px(24), p_y0, tile_size, tile_size, trim_col * 0.95)
            p_m = np.zeros((tile_size, tile_size), dtype=bool)
            p_m[p_y0:, tile_size - px(24):] = True
            alb = apply_soft_box_ao(alb, p_m, rad=4.5, strength=0.26)
        elif t_id == 229:
            # 皇宫翼墙转角凹陷柱廊灰石影带 (cols 34..128 退台阴翳 + 竖向镶边线脚)
            recess = xx_g >= px(34)
            step_ao = np.exp(-np.maximum(0.0, xx_g - 34.0 * sc) / (12.0 * sc)) * recess * 0.24
            alb[recess] *= 0.72
            alb *= (1.0 - step_ao[:, :, None])
            draw_soft_stone_block(alb, px(30), 0, px(40), tile_size, trim_shd * 0.96)
            h_map[recess] = 0.70
        return alb, h_map, em_map

    palace_pos = {
        165: (0, 0), 174: (1, 0),
        175: (1, 1), 176: (1, 2), 177: (1, 3),
        183: (2, 0), 184: (2, 1), 185: (2, 2), 186: (2, 3), 187: (2, 4),
        168: (3, 0), 171: (3, 4),
        179: (4, 0), 180: (4, 4),
        188: (5, 0), 192: (5, 4),
    }
    if t_id in palace_pos:
        alb, h_map = _make_ashlar_tile(tile_size, cream_col, cream_mortar, seed=4)
        pr, pc = palace_pos[t_id]

        # 1) 165 / 174 城墙窄拱矢口壁龛 (c=47 & c=51 并存，沿对称轴 x=64 绘制)
        if t_id in (165, 174):
            draw_soft_stone_block(alb, px(40), px(82) if t_id == 165 else 0, px(88), tile_size if t_id == 165 else px(60), trim_col * 0.95)
            # 拱顶 + 竖向窄窗洞
            cx_s = 64.0 * sc
            in_slit = (
                (np.abs(xx_g - cx_s) <= 10.0 * sc) & (yy_g >= (102.0 * sc if t_id == 165 else 0.0)) & (yy_g <= (float(tile_size) if t_id == 165 else 42.0 * sc))
            )
            if t_id == 165:
                in_slit |= np.hypot(xx_g - cx_s, yy_g - 104.0 * sc) <= 10.0 * sc
            else:
                draw_soft_stone_block(alb, px(38), px(44), px(90), px(58), trim_col * 1.02)
            slit_rim = binary_dilation(in_slit, iterations=max(2, int(round(3 * sc)))) & ~in_slit
            alb[slit_rim] = trim_dark * 0.88
            alb[in_slit] = np.array([34.0, 29.0, 27.0], dtype=np.float32)
            h_map[in_slit] = 0.32
            return alb, h_map, em_map

        # 2) 世界坐标联绘五跨六行皇宫门楼 (cx_w = 320 = c=49 中心, 拱起线 cy_w = 384 = r=6/7 交界)
        gx_w = xx_g + float(pc * tile_size)
        gy_w = yy_g + float(pr * tile_size)
        cx_w, cy_w = 320.0 * sc, 384.0 * sc

        def _paint_fluted_column(col_x0_w: float, col_x1_w: float, y_bot_w: float = 9999.0, has_cap_at_y: float | None = None):
            in_x = (gx_w >= col_x0_w) & (gx_w <= col_x1_w) & (gy_w <= y_bot_w)
            if not np.any(in_x):
                return
            u = np.clip((gx_w - col_x0_w) / max(1.0, col_x1_w - col_x0_w), 0.0, 1.0)
            cyl = 0.84 + 0.24 * np.sin(u * np.pi)
            flute = 1.0 - 0.07 * np.cos(u * 5.0 * np.pi) * np.sin(u * np.pi)
            edge_ao = np.exp(-np.minimum(np.abs(gx_w - col_x0_w), np.abs(gx_w - col_x1_w)) / (2.5 * sc))
            col_rgb = trim_col[None, None, :] * (cyl * flute)[:, :, None] * (1.0 - edge_ao[:, :, None] * 0.14)
            alb[in_x] = np.clip(col_rgb, 24.0, 236.0)[in_x]
            # 对柱身外侧投射柔和阴影
            d_out = np.where(gx_w < col_x0_w, col_x0_w - gx_w, np.where(gx_w > col_x1_w, gx_w - col_x1_w, 999.0))
            c_ao = np.exp(-d_out / (4.5 * sc)) * (d_out > 0.0) * (gy_w <= y_bot_w) * 0.28
            alb[:] *= (1.0 - c_ao[:, :, None])
            h_map[in_x] = 0.86
            if has_cap_at_y is not None:
                # 顶部柱头/檐口线脚 (当地tile坐标)
                cy_loc = int(round(has_cap_at_y))
                x0l = int(round(col_x0_w - pc * tile_size)) - px(4)
                x1l = int(round(col_x1_w - pc * tile_size)) + px(4)
                draw_soft_stone_block(alb, x0l, cy_loc, x1l, cy_loc + px(14), trim_col * 1.06, top_hi=1.12, bot_sh=0.84)
                draw_soft_stone_block(alb, x0l + px(2), cy_loc + px(14), x1l - px(2), cy_loc + px(22), trim_shd * 0.98)

        # 大门左右双立柱（168/179/188 与 171/180/192 完全垂直对齐）
        if pc in (0, 4) and pr >= 2:
            if pr == 3:
                # 168 / 171 柱头承接 183 / 187 拱座
                if pc == 0:
                    _paint_fluted_column(4.0 * sc, 26.0 * sc, y_bot_w=9999.0, has_cap_at_y=4.0 * sc)
                    _paint_fluted_column(74.0 * sc, 102.0 * sc, y_bot_w=9999.0, has_cap_at_y=4.0 * sc)
                    draw_soft_stone_block(alb, px(70), 0, tile_size, px(20), trim_col * 1.02)
                else:
                    _paint_fluted_column(614.0 * sc, 636.0 * sc, y_bot_w=9999.0, has_cap_at_y=4.0 * sc)
                    _paint_fluted_column(538.0 * sc, 566.0 * sc, y_bot_w=9999.0, has_cap_at_y=4.0 * sc)
                    draw_soft_stone_block(alb, 0, 0, px(58), px(20), trim_col * 1.02)
            elif pr in (4, 5):
                is_left_wing = (pc == 0)
                y_inner_bot = 716.0 * sc if pr == 5 else 9999.0
                if is_left_wing:
                    _paint_fluted_column(4.0 * sc, 26.0 * sc)
                    _paint_fluted_column(74.0 * sc, 98.0 * sc, y_bot_w=y_inner_bot)
                else:
                    _paint_fluted_column(614.0 * sc, 636.0 * sc)
                    _paint_fluted_column(542.0 * sc, 566.0 * sc, y_bot_w=y_inner_bot)
                if pr == 5:
                    # 188 / 192 内柱 plinth 柱础与平滑草坪斜接（严格对齐两侧 grass_ref 与中间 33/39 路缘）
                    if is_left_wing:
                        draw_soft_stone_block(alb, px(70), px(62), px(102), px(78), trim_col * 0.94)
                        grass_y = 104.0 * sc - np.clip((xx_g - 26.0 * sc) / (102.0 * sc), 0.0, 1.0) * 32.0 * sc
                        m_grass_loc = np.clip((yy_g - grass_y) / (2.2 * sc) + 0.5, 0.0, 1.0) * (xx_g >= 26.0 * sc)
                    else:
                        draw_soft_stone_block(alb, px(26), px(62), px(58), px(78), trim_col * 0.94)
                        grass_y = 72.0 * sc + np.clip(xx_g / (102.0 * sc), 0.0, 1.0) * 32.0 * sc
                        m_grass_loc = np.clip((yy_g - grass_y) / (2.2 * sc) + 0.5, 0.0, 1.0) * (xx_g <= 102.0 * sc)
                    alb[:] = alb * (1.0 - m_grass_loc[:, :, None]) + grass_ref[None, None, :] * m_grass_loc[:, :, None]
                    h_map[m_grass_loc > 0.5] = 0.0

        # 3) 大椭圆拱券门圈 (跨越 pr in (1, 2) -> r=5, 6 与 pc in 0..4)
        if pr in (1, 2):
            # 对称椭圆方程：( (x - cx)/rx )^2 + ( (y - cy)/ry )^2 = 1
            rx_in, ry_in = 176.0 * sc, 184.0 * sc
            rx_out, ry_out = 206.0 * sc, 214.0 * sc
            d_in = np.hypot((gx_w - cx_w) / rx_in, (gy_w - cy_w) / ry_in)
            d_out = np.hypot((gx_w - cx_w) / rx_out, (gy_w - cy_w) / ry_out)
            in_upper = (gy_w <= cy_w + 1.0)
            in_cav = (d_in < 1.0) & in_upper
            in_ring = (d_in >= 1.0) & (d_out <= 1.0) & in_upper

            # 拱石外周柔和接触阴影
            ring_margin = (d_out - 1.0) * 220.0 * sc
            ring_ao = np.clip(1.0 - ring_margin / (10.0 * sc), 0.0, 1.0) * (d_out > 1.0) * in_upper * 0.28
            alb[:] *= (1.0 - ring_ao[:, :, None])

            # 纵深拱廊：上部锻铁花窗弦月轮 (gy_w < 276) + 横石楣梁 (270..292) + 下部深邃皇宫内廊
            cav_depth = np.clip(0.88 + 0.34 * d_in, 0.68, 1.16)
            cav_col = np.array([34.0, 29.0, 28.0], dtype=np.float32)[None, None, :] * cav_depth[:, :, None]
            # 下廊平滑过渡至 169/34/170 阴影石地，消除 1993 黑洞硬切线
            if pr == 2:
                floor_glow = np.clip((yy_g - 78.0 * sc) / (50.0 * sc), 0.0, 1.0)
                cav_col = cav_col * (1.0 - floor_glow[:, :, None] * 0.72) + (pier_floor * 0.64)[None, None, :] * (floor_glow[:, :, None] * 0.72)
            alb[in_cav] = np.clip(cav_col, 16.0, 130.0)[in_cav]

            ang_w = np.arctan2(cy_w - gy_w, gx_w - cx_w)
            # 上层弦月锻铁棂花
            in_lunette = in_cav & (gy_w < 274.0 * sc)
            if np.any(in_lunette):
                grille = np.zeros((tile_size, tile_size), dtype=bool)
                for deg_a in (0.38, 0.78, 1.18, 1.5708, 1.96, 2.36, 2.76):
                    grille |= in_lunette & (np.abs(ang_w - deg_a) < 0.045)
                grille |= in_lunette & (np.abs(d_in - 0.56) < 0.032)
                alb[grille] = np.array([78.0, 80.0, 88.0], dtype=np.float32)

            # 水平石砌过梁 (y_world 268..292 across 184, 185, 186)
            if pr == 2:
                transom = in_cav & (gy_w >= 268.0 * sc) & (gy_w <= 290.0 * sc)
                if np.any(transom):
                    ty_f = np.clip((gy_w - 268.0 * sc) / (22.0 * sc), 0.0, 1.0)
                    t_shade = 1.08 - 0.24 * ty_f
                    t_seam = ((gx_w % (32.0 * sc)) < 1.8 * sc) | (gy_w < 270.0 * sc) | (gy_w > 288.0 * sc)
                    alb[transom] = np.clip(trim_col[None, None, :] * t_shade[:, :, None], 24.0, 236.0)[transom]
                    alb[transom & t_seam] = trim_dark * 0.90
                transom_ao = np.exp(-np.maximum(0.0, gy_w - 290.0 * sc) / (10.0 * sc)) * (gy_w > 290.0 * sc) * in_cav * 0.42
                alb[:] *= (1.0 - transom_ao[:, :, None])

            # 楔形拱石 voussoirs (沿弧均匀切分 19 块)
            if np.any(in_ring):
                v_param = ang_w / np.pi * 17.0
                v_idx = np.floor(v_param)
                v_frac = v_param % 1.0
                v_tone = 1.0 + (((v_idx.astype(np.int32) * 23) % 7) - 3) * 0.018
                arch_shade = np.clip((0.92 + 0.14 * np.sin(ang_w)) * v_tone, 0.80, 1.12)
                rad_bevel = np.clip(1.06 - (d_out - d_in) * 0.0, 0.90, 1.08)
                v_gap = in_ring & ((v_frac < 0.055) | (v_frac > 0.945) | (d_in < 1.022) | (d_out > 0.978))
                alb[in_ring] = np.clip(trim_col[None, None, :] * arch_shade[:, :, None] * rad_bevel[:, :, None], 24.0, 238.0)[in_ring]
                alb[v_gap] = trim_dark * 0.90

            # 176 顶部中央雕塑拱心石 (keystone relief)
            if t_id == 176:
                draw_soft_stone_block(alb, px(51), px(34), px(77), px(82), trim_col * 1.07, top_hi=1.14, bot_sh=0.84)
                # 拱心石浮雕黄铜盾章微光
                kd = np.hypot((xx_g - 64.0 * sc) / (7.5 * sc), (yy_g - 58.0 * sc) / (10.5 * sc))
                alb[kd < 1.0] = np.array([186.0, 156.0, 92.0], dtype=np.float32)
                alb[kd < 0.55] = np.array([216.0, 188.0, 118.0], dtype=np.float32)

            if pr == 2 and pc in (0, 4):
                # 183 / 187 外柱上段接在拱背外缘外侧并加顶部柱头收口
                col_x0, col_x1 = (4.0 * sc, 26.0 * sc) if pc == 0 else (614.0 * sc, 636.0 * sc)
                _paint_fluted_column(col_x0, col_x1, has_cap_at_y=2.0 * sc)

            h_map[in_ring] = 0.86
            h_map[in_cav] = 0.34
            if pr == 2 and t_id in (184, 185, 186):
                h_map[in_cav & (gy_w >= 268.0 * sc) & (gy_w <= 290.0 * sc)] = 0.72
            if t_id == 176:
                h_map[px(34):px(82), px(51):px(77)] = 0.88
            return alb, h_map, em_map

        return alb, h_map, em_map

    # 9) 旱坞角落海水石墙 (59)、下水石阶整组 (13, 32, 37, 84, 85, 86)、以及皇宫水池精美石栏杆 (113)
    if t_id in (13, 32, 37, 59, 84, 85, 86):
        bg_s = stone_tile.copy() if stone_tile is not None else np.broadcast_to(stone_ref[None, None, :], (tile_size, tile_size, 3)).astype(np.float32).copy()
        kind = {
            13: "slipway_mid_stairs", 32: "slipway_left_water", 37: "slipway_right_water",
            59: "corner_bl_water", 84: "harbor_stairs_l", 85: "harbor_stairs_mid", 86: "harbor_stairs_r",
        }[t_id]
        alb, h_map, _, _ = paint_quay_water_tile(kind, bg_s, sand_col, sand_mortar, trim_col, tile_size=tile_size)
        return alb, h_map, em_map

    if t_id == 113:
        # Set 0 水池石雕栏杆 (位于 63 水域与 200 石砌地坪之间，精致立柱+顶部石扶手)
        alb = stone_tile.copy() if stone_tile is not None else np.broadcast_to(stone_ref[None, None, :], (tile_size, tile_size, 3)).astype(np.float32).copy()
        h_map = np.full((tile_size, tile_size), 0.42, dtype=np.float32)
        draw_soft_stone_block(alb, 0, px(6), tile_size, px(30), trim_col * 1.02, top_hi=1.12, bot_sh=0.84)
        draw_soft_stone_block(alb, 0, px(92), tile_size, px(120), trim_col * 0.94, top_hi=1.08, bot_sh=0.82)
        for bx in range(px(6), tile_size, px(32)):
            draw_soft_stone_block(alb, bx, px(30), bx + px(18), px(92), trim_col * 0.96, top_hi=1.08, bot_sh=0.84)
            alb[px(34):px(88), bx + px(18):min(tile_size, bx + px(30))] = sand_mortar * 0.62
        h_map[px(6):px(120), :] = 0.78
        return alb, h_map, em_map

    return None


def paint_calm_harbor_wave(water_rgb: np.ndarray, water_alb_noise: np.ndarray, seed: int, tile_size: int = 128) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """替换带 16px 白牙尖浪的水面波纹瓦片，与丝滑晴蓝海面融为一体。"""
    sc_t = tile_size / 64.0
    bg = np.broadcast_to(np.asarray(water_rgb, dtype=np.float32).ravel()[:3][None, None, :], (tile_size, tile_size, 3)).astype(np.float32) + water_alb_noise
    yy, xx = np.mgrid[0:tile_size, 0:tile_size].astype(np.float32)
    wave = np.sin(xx * (2.0 * np.pi / (32.0 * sc_t)) + seed * 0.7) * np.cos(yy * (2.0 * np.pi / (64.0 * sc_t)))
    alb = bg + wave[:, :, None] * np.array([2.5, 4.5, 6.0], dtype=np.float32)
    h_map = (0.12 + 0.04 * wave).astype(np.float32)
    nrm = _norm_from_height(gaussian_filter(h_map, sigma=1.2 * sc_t), np.zeros((tile_size, tile_size), dtype=np.float32), strength=1.2)
    return alb, nrm, np.ones((tile_size, tile_size), dtype=np.float32), np.full((tile_size, tile_size), 0.90, dtype=np.float32)


def paint_courtyard_damp_cobble(stone_rgb: np.ndarray, seed: int, tile_size: int = 128) -> tuple[np.ndarray, np.ndarray]:
    """将长崎街头电光蓝点状水洼柔和为与周围泥石地面无接缝的微阴青石纹理。"""
    sc_t = tile_size / 64.0
    base = np.broadcast_to(np.asarray(stone_rgb, dtype=np.float32).ravel()[:3][None, None, :], (tile_size, tile_size, 3)).astype(np.float32).copy()
    yy, xx = np.mgrid[0:tile_size, 0:tile_size].astype(np.float32)
    d = np.hypot((xx - 32.0 * sc_t) / (16.0 * sc_t), (yy - 34.0 * sc_t) / (10.0 * sc_t))
    damp = np.clip(1.0 - d * 0.90, 0.0, 1.0) ** 1.8
    alb = base * (1.0 - damp[:, :, None] * 0.09)
    h_map = (0.28 - damp * 0.03).astype(np.float32)
    nrm = _norm_from_height(gaussian_filter(h_map, sigma=1.1 * sc_t), np.zeros((tile_size, tile_size), dtype=np.float32), strength=1.0)
    return alb, nrm


class _ArchCtx:
    """跨 Set 1..6 复用的 128×128 手绘建筑通用几何与光影工具箱（消除跨套代码重复）。"""

    def __init__(
        self,
        tile_size: int,
        outer_bg: np.ndarray,
        outer_grass: np.ndarray,
        stone_ref: np.ndarray,
        grass_ref: np.ndarray,
        trim_col: np.ndarray | None = None,
        trim_shd: np.ndarray | None = None,
        trim_dark: np.ndarray | None = None,
        stone_tile: np.ndarray | None = None,
        grass_tile: np.ndarray | None = None,
    ):
        self.tile_size = tile_size
        self.sc = tile_size / 128.0
        self.px = lambda v: int(round(v * self.sc))
        self.outer_bg = outer_bg
        self.outer_grass = outer_grass
        self.stone_ref = stone_ref
        self.stone_tile = stone_tile
        self.grass_ref = grass_ref
        self.grass_tile = grass_tile
        self.em_map = np.zeros((tile_size, tile_size), dtype=np.float32)
        self.yy_g, self.xx_g = np.mgrid[0:tile_size, 0:tile_size].astype(np.float32)
        self.trim_col = trim_col if trim_col is not None else np.array([210.0, 198.0, 174.0], dtype=np.float32)
        self.trim_shd = trim_shd if trim_shd is not None else np.array([144.0, 134.0, 114.0], dtype=np.float32)
        self.trim_dark = trim_dark if trim_dark is not None else np.array([86.0, 76.0, 64.0], dtype=np.float32)

    def draw_block(self, alb_arr: np.ndarray, x0: int, y0: int, x1: int, y1: int, base_tone: np.ndarray, top_hi: float = 1.11, bot_sh: float = 0.85):
        x0c, y0c = max(0, x0), max(0, y0)
        x1c, y1c = min(self.tile_size, x1), min(self.tile_size, y1)
        if x1c <= x0c or y1c <= y0c:
            return
        bh = max(1.0, float(y1c - y0c))
        bw = max(1.0, float(x1c - x0c))
        by, bx = np.mgrid[0:y1c - y0c, 0:x1c - x0c].astype(np.float32)
        grad = np.clip(top_hi - (by / bh) * (top_hi - bot_sh) - (bx / bw) * 0.05, bot_sh, top_hi)
        edge_d = np.minimum(np.minimum(by, bh - 1.0 - by), np.minimum(bx, bw - 1.0 - bx))
        seam = np.clip((1.6 * self.sc - edge_d) / (1.3 * self.sc), 0.0, 1.0) * 0.45
        patch = base_tone[None, None, :] * grad[:, :, None] * (1.0 - seam[:, :, None]) + self.trim_dark[None, None, :] * seam[:, :, None]
        alb_arr[y0c:y1c, x0c:x1c] = np.clip(patch, 16.0, 242.0)

    def box_ao(self, alb_arr: np.ndarray, box_mask: np.ndarray, rad: float = 5.5, strength: float = 0.30) -> np.ndarray:
        if not np.any(box_mask):
            return alb_arr
        ao = gaussian_filter(box_mask.astype(np.float32), sigma=rad * self.sc, mode="nearest")
        ao = np.clip(ao * 1.4, 0.0, 1.0) * ~box_mask * strength
        return alb_arr * (1.0 - ao[:, :, None])

    def stone_canvas(self) -> np.ndarray:
        if self.stone_tile is not None:
            return self.stone_tile.copy()
        return np.broadcast_to(self.stone_ref[None, None, :], (self.tile_size, self.tile_size, 3)).astype(np.float32).copy()

    def grass_canvas(self) -> np.ndarray:
        if self.grass_tile is not None:
            return self.grass_tile.copy()
        return np.broadcast_to(self.grass_ref[None, None, :], (self.tile_size, self.tile_size, 3)).astype(np.float32).copy()

    def ground_rgb(self) -> np.ndarray:
        stone_layer = self.stone_tile if self.stone_tile is not None else self.stone_ref[None, None, :]
        grass_layer = self.grass_tile if self.grass_tile is not None else self.grass_ref[None, None, :]
        return np.where(
            np.array(Image.fromarray((self.outer_grass.astype(np.uint8) * 255), mode="L").resize((self.tile_size, self.tile_size), Image.Resampling.NEAREST))[:, :, None] > 127,
            grass_layer,
            stone_layer,
        )

    def composite_ground(self, alb_src: np.ndarray, h_src: np.ndarray, smooth_mask_big: np.ndarray | None = None, ground_spec: float = 0.08) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
        tsz = self.tile_size
        if smooth_mask_big is None and not np.any(self.outer_bg):
            ev = np.full((tsz, tsz), 0.85, dtype=np.float32)
            sp = np.where(self.em_map > 0.25, 0.78, 0.24).astype(np.float32)
            return alb_src, h_src, ev, sp
        if smooth_mask_big is not None:
            m_a = np.clip(smooth_mask_big, 0.0, 1.0)
        else:
            ob_big = np.array(
                Image.fromarray((self.outer_bg.astype(np.uint8) * 255), mode="L").resize((tsz, tsz), Image.Resampling.BILINEAR),
                dtype=np.float32,
            ) / 255.0
            ob_big = gaussian_filter(ob_big, sigma=1.8 * self.sc, mode="nearest")
            m_a = np.clip((1.0 - ob_big) * 1.15, 0.0, 1.0)
        g_mix = self.ground_rgb()
        alb_res = g_mix * (1.0 - m_a[:, :, None]) + alb_src * m_a[:, :, None]
        h_res = h_src * m_a
        solid = m_a > 0.45
        ev_res = np.where(solid, 0.85, 0.0).astype(np.float32)
        g_sp = np.where(
            np.array(Image.fromarray((self.outer_grass.astype(np.uint8) * 255), mode="L").resize((tsz, tsz), Image.Resampling.NEAREST)) > 127,
            0.05,
            ground_spec,
        ).astype(np.float32)
        sp_res = np.where(self.em_map > 0.25, 0.78, np.where(solid, 0.24, g_sp)).astype(np.float32)
        return alb_res, h_res, ev_res, sp_res

    def paint_roof_frame(self, roof_col: np.ndarray, roof_shd: np.ndarray, seed: int, left: bool = False, right: bool = False, top: bool = False, bottom: bool = False, ridge: bool = False) -> tuple[np.ndarray, np.ndarray]:
        alb, h_map = _make_shingle_tile(self.tile_size, roof_col, roof_shd, seed=seed)
        px = self.px
        c_edge = self.trim_col * 0.96
        if ridge:
            self.draw_block(alb, 0, px(54), self.tile_size, px(74), self.trim_col * 1.05, top_hi=1.14, bot_sh=0.84)
            h_map[px(54):px(74), :] = 0.86
        if top:
            self.draw_block(alb, 0, 0, self.tile_size, px(22), c_edge, top_hi=1.14, bot_sh=0.86)
            h_map[:px(22), :] = 0.86
        if bottom:
            self.draw_block(alb, 0, self.tile_size - px(24), self.tile_size, self.tile_size, self.trim_col * 0.94, top_hi=1.10, bot_sh=0.78)
            h_map[self.tile_size - px(24):, :] = 0.86
        if left:
            self.draw_block(alb, 0, 0, px(22), self.tile_size, c_edge)
            h_map[:, :px(22)] = 0.86
        if right:
            self.draw_block(alb, self.tile_size - px(22), 0, self.tile_size, self.tile_size, c_edge * 0.94)
            h_map[:, self.tile_size - px(22):] = 0.86
        return alb, h_map

    def paint_eave_band(self, wall_alb: np.ndarray, wall_h: np.ndarray, roof_col: np.ndarray, roof_shd: np.ndarray, seed: int, left_quoin: bool = False, right_quoin: bool = False, eave_h_px: int = 38) -> tuple[np.ndarray, np.ndarray]:
        alb = wall_alb.copy()
        h_map = wall_h.copy()
        px = self.px
        r_alb, _ = _make_shingle_tile(self.tile_size, roof_col, roof_shd, seed=seed)
        eh = px(eave_h_px)
        alb[:eh - px(10), :] = r_alb[:eh - px(10), :] * 0.92
        self.draw_block(alb, 0, eh - px(10), self.tile_size, eh, self.trim_col * 0.95, top_hi=1.10, bot_sh=0.82)
        ao = np.exp(-np.maximum(0.0, self.yy_g - eh) / (11.0 * self.sc)) * (self.yy_g >= eh) * 0.36
        alb *= (1.0 - ao[:, :, None])
        h_map[:eh, :] = 0.84
        if left_quoin:
            for qy in range(eh, self.tile_size, px(30)):
                w_off = px(6) if ((qy // px(30)) % 2 == 0) else 0
                self.draw_block(alb, 0, qy, px(18) + w_off, min(self.tile_size, qy + px(29)), self.trim_col * 0.96)
        if right_quoin:
            for qy in range(eh, self.tile_size, px(30)):
                w_off = px(6) if ((qy // px(30)) % 2 == 0) else 0
                self.draw_block(alb, self.tile_size - px(18) - w_off, qy, self.tile_size, min(self.tile_size, qy + px(29)), self.trim_col * 0.92)
        return alb, h_map

    def paint_quoined_wall(self, wall_alb: np.ndarray, wall_h: np.ndarray, left: bool = False, right: bool = False, plinth: bool = False) -> tuple[np.ndarray, np.ndarray]:
        alb = wall_alb.copy()
        h_map = wall_h.copy()
        px = self.px
        y_end = self.tile_size - px(24) if plinth else self.tile_size
        q_m = np.zeros((self.tile_size, self.tile_size), dtype=bool)
        if left:
            for qy in range(0, y_end, px(32)):
                w_off = px(6) if ((qy // px(32)) % 2 == 0) else 0
                y1 = min(y_end, qy + px(31))
                self.draw_block(alb, 0, qy, px(18) + w_off, y1, self.trim_col * 0.98)
                q_m[qy:y1, :px(18) + w_off] = True
        if right:
            for qy in range(0, y_end, px(32)):
                w_off = px(6) if ((qy // px(32)) % 2 == 0) else 0
                y1 = min(y_end, qy + px(31))
                self.draw_block(alb, self.tile_size - px(18) - w_off, qy, self.tile_size, y1, self.trim_col * 0.92)
                q_m[qy:y1, self.tile_size - px(18) - w_off:] = True
        if plinth:
            self.draw_block(alb, 0, self.tile_size - px(24), self.tile_size, self.tile_size, self.trim_col * 0.90, top_hi=1.10, bot_sh=0.80)
            q_m[self.tile_size - px(24):, :] = True
            # 墙脚底部柔化着地 AO
            bot_ao = np.exp(-np.maximum(0.0, (self.tile_size - 1.0) - self.yy_g) / (5.0 * self.sc)) * 0.22
            alb *= (1.0 - bot_ao[:, :, None])
        alb = self.box_ao(alb, q_m, rad=4.5, strength=0.25)
        h_map[q_m] = 0.78
        return alb, h_map

    def paint_twin_windows(self, wall_alb: np.ndarray, wall_h: np.ndarray, style: str = "pointed_blue", wood_col: np.ndarray | None = None) -> tuple[np.ndarray, np.ndarray]:
        alb = wall_alb.copy()
        h_map = wall_h.copy()
        px, sc = self.px, self.sc
        oak_d = _make_oak_wood_grain(self.tile_size, wood_col if wood_col is not None else np.array([82.0, 56.0, 34.0], dtype=np.float32), seed=41)
        win_m = np.zeros((self.tile_size, self.tile_size), dtype=bool)
        for wx0, wx1 in ((px(10), px(58)), (px(70), px(118))):
            wy0, wy1 = px(10), px(112)
            self.draw_block(alb, wx0 - px(5), wy0 - px(5), wx1 + px(5), wy1 + px(3), self.trim_col, top_hi=1.08, bot_sh=0.88)
            win_m[max(0, wy0 - px(5)):min(self.tile_size, wy1 + px(9)), max(0, wx0 - px(6)):min(self.tile_size, wx1 + px(6))] = True
            alb[wy0:wy1, wx0:wx1] = oak_d[wy0:wy1, wx0:wx1] * 0.76
            if style in ("pointed_blue", "blue"):
                gx0, gx1 = wx0 + px(5), wx1 - px(5)
                gy, gx = np.mgrid[wy0 + px(6):wy1 - px(6), gx0:gx1].astype(np.float32)
                ucx, ucy = (gx0 + gx1) * 0.5, wy0 + px(6) + (wy1 - wy0) * 0.58
                rad = np.clip(1.0 - np.hypot((gx - ucx) / ((gx1 - gx0) * 0.62), (gy - ucy) / ((wy1 - wy0) * 0.64)), 0.0, 1.0)
                glass = np.array([28.0, 82.0, 162.0])[None, None, :] * (1.0 - rad[:, :, None]) + np.array([118.0, 204.0, 242.0])[None, None, :] * rad[:, :, None]
                alb[wy0 + px(6):wy1 - px(6), gx0:gx1] = glass
                mx, my = (gx0 + gx1) // 2, (wy0 + wy1) // 2
                alb[wy0 + px(6):wy1 - px(6), mx - px(1):mx + px(2)] = oak_d[wy0 + px(6):wy1 - px(6), mx - px(1):mx + px(2)] * 0.85
                alb[my - px(1):my + px(2), gx0:gx1] = oak_d[my - px(1):my + px(2), gx0:gx1] * 0.85
                self.em_map[wy0 + px(6):wy1 - px(6), gx0:gx1] = 0.66
            elif style == "shoji":
                # 日式格子拉门障子窗 (暖米白和纸透暖烛光)
                gx0, gx1 = wx0 + px(4), wx1 - px(4)
                gy, gx = np.mgrid[wy0 + px(4):wy1 - px(4), gx0:gx1].astype(np.float32)
                ucx, ucy = (gx0 + gx1) * 0.5, wy0 + (wy1 - wy0) * 0.60
                rad = np.clip(1.0 - np.hypot((gx - ucx) / ((gx1 - gx0) * 0.68), (gy - ucy) / ((wy1 - wy0) * 0.68)), 0.0, 1.0)
                paper = np.array([218.0, 198.0, 162.0])[None, None, :] * (1.0 - rad[:, :, None] * 0.4) + np.array([248.0, 232.0, 194.0])[None, None, :] * (rad[:, :, None] * 0.4)
                alb[wy0 + px(4):wy1 - px(4), gx0:gx1] = paper
                for lx in range(gx0 + px(12), gx1 - px(4), px(12)):
                    alb[wy0 + px(4):wy1 - px(4), lx:lx + px(2)] = oak_d[wy0 + px(4):wy1 - px(4), lx:lx + px(2)] * 0.72
                for ly in range(wy0 + px(16), wy1 - px(6), px(18)):
                    alb[ly:ly + px(2), gx0:gx1] = oak_d[ly:ly + px(2), gx0:gx1] * 0.72
                self.em_map[wy0 + px(4):wy1 - px(4), gx0:gx1] = 0.68
            else:
                # 实木百叶/方格窗
                gx0, gx1 = wx0 + px(4), wx1 - px(4)
                oak_m = _make_oak_wood_grain(self.tile_size, np.array([124.0, 84.0, 48.0], dtype=np.float32), seed=43)
                alb[wy0 + px(4):wy1 - px(4), gx0:gx1] = oak_m[wy0 + px(4):wy1 - px(4), gx0:gx1]
                for sy in range(wy0 + px(12), wy1 - px(10), px(12)):
                    alb[sy:sy + px(3), gx0:gx1] *= 0.55
            win_ao = np.exp(-np.maximum(0.0, self.yy_g - wy0) / (6.5 * sc)) * (self.yy_g >= wy0) * (self.yy_g <= wy1) * 0.34
            alb[:, wx0:wx1] *= (1.0 - win_ao[:, wx0:wx1, None])
            self.draw_block(alb, wx0 - px(7), wy1 - px(1), wx1 + px(7), wy1 + px(9), self.trim_col * 1.04, top_hi=1.12, bot_sh=0.80)
        alb = self.box_ao(alb, win_m, rad=5.5, strength=0.30)
        h_out = h_map.copy()
        h_out[px(6):px(116), px(6):px(122)] = 0.62
        return alb, h_out

    def paint_arch_half(
        self,
        wall_alb: np.ndarray,
        wall_h: np.ndarray,
        is_left: bool,
        r_in_px: float = 82.0,
        r_out_px: float = 112.0,
        horseshoe: bool = False,
        fill_style: str = "fanlight",
        wood_col: np.ndarray | None = None,
        accent_col: np.ndarray | None = None,
    ) -> tuple[np.ndarray, np.ndarray]:
        alb = wall_alb.copy()
        h_map = wall_h.copy()
        sc, px, tsz = self.sc, self.px, self.tile_size
        cx_a = float(tsz) if is_left else 0.0
        cy_a = float(tsz) * (0.90 if horseshoe else 1.0)
        dist = np.hypot(self.xx_g - cx_a, self.yy_g - cy_a)
        r_in, r_out = r_in_px * sc, r_out_px * sc
        in_cav = dist < r_in
        if horseshoe:
            in_cav |= (np.abs(self.xx_g - cx_a) < (r_in - px(8))) & (self.yy_g >= cy_a)
        in_ring = (dist >= r_in) & (dist <= r_out)
        if horseshoe:
            stem = (~in_cav) & (np.abs(self.xx_g - cx_a) <= r_out) & (self.yy_g >= cy_a) & (np.abs(self.xx_g - cx_a) >= r_in - px(8))
            in_ring |= stem
        ring_ao = np.clip((r_out + 8.0 * sc - dist) / (8.0 * sc), 0.0, 1.0) * (dist > r_out) * 0.28
        alb *= (1.0 - ring_ao[:, :, None])
        ang = np.arctan2(cy_a - self.yy_g, self.xx_g - cx_a if is_left else cx_a - self.xx_g)

        if fill_style == "door_top":
            # 与下格木门严格对接的上层拱形门扇 (2格高拱顶双开大门，绝不留空黑洞!)
            w_col = wood_col if wood_col is not None else np.array([124.0, 80.0, 44.0], dtype=np.float32)
            oak_d = _make_oak_wood_grain(tsz, w_col, seed=61 if is_left else 62)
            oak_p = _make_oak_wood_grain(tsz, w_col * 0.70, seed=63 if is_left else 64)
            lat_col = accent_col if accent_col is not None else np.array([42.0, 108.0, 98.0], dtype=np.float32)
            alb[in_cav] = oak_d[in_cav]
            # 上半拱心雕刻格栅嵌板 + 下半实木竖挺顺接下层门框
            panel_in = in_cav & (dist < r_in - px(14)) & (self.yy_g < tsz - px(16)) & (
                (self.xx_g < tsz - px(14)) if is_left else (self.xx_g >= px(14))
            )
            alb[panel_in] = oak_p[panel_in] * 0.84
            # 铜绿/镶木交叉棂格纹理
            u_x = (self.xx_g / (16.0 * sc))
            v_y = (self.yy_g / (16.0 * sc))
            lattice = panel_in & (((np.abs((u_x + v_y) % 1.0 - 0.5) < 0.16) | (np.abs((u_x - v_y) % 1.0 - 0.5) < 0.16)))
            alb[lattice] = lat_col
            # 底部门腰横档与中缝阴影，精确对接下方 paint_door_leaf
            alb[in_cav & (self.yy_g >= tsz - px(18))] = oak_d[in_cav & (self.yy_g >= tsz - px(18))]
            seam_m = in_cav & ((self.xx_g >= tsz - px(3)) if is_left else (self.xx_g < px(3)))
            alb[seam_m] *= 0.52
            # 拱石内缘在门扇上落下的柔和接触阴翳
            arch_in_ao = np.exp(-np.maximum(0.0, r_in - dist) / (7.0 * sc)) * in_cav * 0.34
            alb *= (1.0 - arch_in_ao[:, :, None])
        elif fill_style == "fanlight":
            cav_fade = np.clip(0.86 + 0.34 * (dist / max(1.0, r_in)), 0.72, 1.15)
            alb[in_cav] = np.clip(np.array([54.0, 44.0, 38.0])[None, None, :] * cav_fade[:, :, None], 22.0, 108.0)[in_cav]
            panes = in_cav & (dist < r_in - px(6)) & (self.yy_g < cy_a - px(10))
            grad_g = np.clip(1.0 - dist / max(1.0, r_in), 0.18, 1.0)
            alb[panes] = np.clip((np.array([58.0, 74.0, 96.0])[None, None, :] * (1.0 - grad_g[:, :, None] * 0.42) + np.array([118.0, 138.0, 158.0])[None, None, :] * (grad_g[:, :, None] * 0.42)), 24.0, 174.0)[panes]
            mullion = in_cav & ((np.abs(ang - 0.45) < 0.085) | (np.abs(ang - 0.96) < 0.085) | (self.yy_g >= cy_a - px(10)))
            alb[mullion] = self.trim_col * 0.88
        else:
            cav_fade = np.clip(0.84 + 0.34 * (dist / max(1.0, r_in)), 0.70, 1.15)
            alb[in_cav] = np.clip(np.array([42.0, 35.0, 32.0])[None, None, :] * cav_fade[:, :, None], 18.0, 92.0)[in_cav]

        v_idx = np.floor(ang * 7.0)
        v_frac = (ang * 7.0) % 1.0
        v_tone = 1.0 + (((v_idx.astype(np.int32) * 29) % 7) - 3) * 0.018
        stone_sh = np.clip((0.92 + 0.14 * np.sin(ang)) * v_tone, 0.80, 1.12)
        v_gap = in_ring & ((v_frac < 0.06) | (v_frac > 0.94) | (dist < r_in + px(2)) | (dist > r_out - px(2)))
        alb[in_ring] = np.clip(self.trim_col[None, None, :] * stone_sh[:, :, None], 24.0, 240.0)[in_ring]
        alb[v_gap] = self.trim_dark * 0.90
        h_map[in_ring] = 0.85
        h_map[in_cav] = 0.58 if fill_style == "door_top" else 0.38
        return alb, h_map

    def paint_arch_span(
        self,
        wall_alb: np.ndarray,
        wall_h: np.ndarray,
        r_in_px: float = 84.0,
        r_out_px: float = 114.0,
        fill_style: str = "fanlight",
        wood_col: np.ndarray | None = None,
        accent_col: np.ndarray | None = None,
    ) -> tuple[np.ndarray, np.ndarray]:
        """连续宽跨连拱中段，在高度、拱石框线与天窗/格栅填充上与左右 paint_arch_half 严格无缝衔接。"""
        alb = wall_alb.copy()
        h_map = wall_h.copy()
        sc, px, tsz = self.sc, self.px, self.tile_size
        y_top = float(tsz) - r_out_px * sc
        y_in = float(tsz) - r_in_px * sc
        top_ao = np.clip((8.0 * sc - np.maximum(0.0, y_top - self.yy_g)) / (8.0 * sc), 0.0, 1.0) * (self.yy_g < y_top) * 0.28
        alb *= (1.0 - top_ao[:, :, None])
        in_cav = self.yy_g > y_in
        in_ring = (self.yy_g >= y_top) & (self.yy_g <= y_in)

        if fill_style == "door_top":
            w_col = wood_col if wood_col is not None else np.array([124.0, 80.0, 44.0], dtype=np.float32)
            oak_d = _make_oak_wood_grain(tsz, w_col, seed=65)
            oak_p = _make_oak_wood_grain(tsz, w_col * 0.70, seed=66)
            lat_col = accent_col if accent_col is not None else np.array([42.0, 108.0, 98.0], dtype=np.float32)
            alb[in_cav] = oak_d[in_cav]
            panel_in = in_cav & (self.yy_g >= y_in + px(12)) & (self.yy_g < float(tsz) - px(16))
            alb[panel_in] = oak_p[panel_in] * 0.84
            u_x = self.xx_g / (16.0 * sc)
            v_y = self.yy_g / (16.0 * sc)
            lattice = panel_in & ((np.abs((u_x + v_y) % 1.0 - 0.5) < 0.16) | (np.abs((u_x - v_y) % 1.0 - 0.5) < 0.16))
            alb[lattice] = lat_col
            arch_in_ao = np.exp(-np.maximum(0.0, self.yy_g - y_in) / (7.0 * sc)) * in_cav * 0.34
            alb *= (1.0 - arch_in_ao[:, :, None])
        elif fill_style == "fanlight":
            cav_fade = np.clip(0.86 + 0.34 * ((float(tsz) - self.yy_g) / max(1.0, r_in_px * sc)), 0.72, 1.15)
            alb[in_cav] = np.clip(np.array([54.0, 44.0, 38.0])[None, None, :] * cav_fade[:, :, None], 22.0, 108.0)[in_cav]
            panes = in_cav & (self.yy_g >= y_in + px(6)) & (self.yy_g < float(tsz) - px(10))
            grad_g = np.clip(1.0 - (float(tsz) - self.yy_g) / max(1.0, r_in_px * sc), 0.18, 1.0)
            alb[panes] = np.clip(
                (np.array([58.0, 74.0, 96.0])[None, None, :] * (1.0 - grad_g[:, :, None] * 0.42)
                 + np.array([118.0, 138.0, 158.0])[None, None, :] * (grad_g[:, :, None] * 0.42)),
                24.0, 174.0,
            )[panes]
            mx_dist = np.abs((self.xx_g % (42.666 * sc)) - 21.333 * sc)
            mullion = in_cav & ((mx_dist < 3.6 * sc) | (self.yy_g >= float(tsz) - px(10)))
            alb[mullion] = self.trim_col * 0.88
        else:
            cav_fade = np.clip(0.84 + 0.34 * ((float(tsz) - self.yy_g) / max(1.0, r_in_px * sc)), 0.70, 1.15)
            alb[in_cav] = np.clip(np.array([42.0, 35.0, 32.0])[None, None, :] * cav_fade[:, :, None], 18.0, 92.0)[in_cav]

        jx = self.xx_g / (22.0 * sc)
        v_idx = np.floor(jx)
        v_frac = jx % 1.0
        v_tone = 1.0 + (((v_idx.astype(np.int32) * 29) % 7) - 3) * 0.018
        stone_sh = np.clip(1.06 * v_tone, 0.80, 1.12)
        v_gap = in_ring & ((v_frac < 0.06) | (v_frac > 0.94) | (self.yy_g < y_top + px(2)) | (self.yy_g > y_in - px(2)))
        alb[in_ring] = np.clip(self.trim_col[None, None, :] * stone_sh[:, :, None], 24.0, 240.0)[in_ring]
        alb[v_gap] = self.trim_dark * 0.90
        h_map[in_ring] = 0.85
        h_map[in_cav] = 0.58 if fill_style == "door_top" else 0.38
        return alb, h_map

    def paint_door_leaf(
        self,
        wall_alb: np.ndarray,
        is_left: bool,
        wood_col: np.ndarray,
        is_arched_top: bool = False,
        brass_ring: bool = True,
        tier: str = "single",
        plinth: bool = False,
    ) -> tuple[np.ndarray, np.ndarray]:
        alb = wall_alb.copy()
        px, sc, tsz = self.px, self.sc, self.tile_size
        fx0, fx1 = (px(12), tsz) if is_left else (0, tsz - px(12))
        if plinth and not is_arched_top:
            wx0, wx1 = (0, px(12)) if is_left else (tsz - px(12), tsz)
            self.draw_block(alb, wx0, tsz - px(18), wx1, tsz, self.trim_col * 0.94, top_hi=1.06, bot_sh=0.80)
        jx0, jx1 = (px(12), px(30)) if is_left else (tsz - px(30), tsz - px(12))
        self.draw_block(alb, jx0, 0, jx1, tsz, self.trim_col * 0.96)
        dx0, dx1 = (px(30), tsz) if is_left else (0, tsz - px(30))
        oak_d = _make_oak_wood_grain(tsz, wood_col, seed=51 if is_left else 52)
        oak_p = _make_oak_wood_grain(tsz, wood_col * 0.72, seed=53 if is_left else 54)
        alb[:, dx0:dx1] = oak_d[:, dx0:dx1]
        if is_arched_top:
            cx_a = float(tsz) if is_left else 0.0
            dist = np.hypot(self.xx_g - cx_a, self.yy_g - float(tsz))
            out_arch = dist > (tsz - px(14))
            self.draw_block(alb, fx0, 0, fx1, px(24), self.trim_col * 0.98)
            alb[:, dx0:dx1] = np.where(out_arch[:, dx0:dx1, None] & (self.yy_g[:, dx0:dx1, None] < px(42)), wall_alb[:, dx0:dx1], alb[:, dx0:dx1])
        elif tier == "lower":
            # 双/三层大门的底层落地门扇 + 石砌门槛台阶（与上格 upper 门扇竖框严丝合缝）
            y_step = tsz - px(12)
            alb[px(8):y_step - px(14), dx0 + px(12):dx1 - px(12)] = oak_p[px(8):y_step - px(14), dx0 + px(12):dx1 - px(12)]
            alb[px(16):y_step - px(22), dx0 + px(18):dx1 - px(18)] = oak_d[px(16):y_step - px(22), dx0 + px(18):dx1 - px(18)] * 1.06
            self.draw_block(alb, fx0, y_step, fx1, tsz, self.trim_col * 0.88, top_hi=1.08, bot_sh=0.80)
            step_ao = np.exp(-np.maximum(0.0, self.yy_g - float(y_step)) / (5.0 * sc)) * (self.yy_g >= y_step) * 0.30
            alb[:, dx0:dx1] *= (1.0 - step_ao[:, dx0:dx1, None])
        else:
            y0_p = px(10) if tier == "upper" else px(14)
            y1_p = tsz - px(12) if tier == "upper" else tsz - px(16)
            alb[y0_p:y1_p, dx0 + px(12):dx1 - px(12)] = oak_p[y0_p:y1_p, dx0 + px(12):dx1 - px(12)]
            alb[y0_p + px(8):y1_p - px(8), dx0 + px(18):dx1 - px(18)] = oak_d[y0_p + px(8):y1_p - px(8), dx0 + px(18):dx1 - px(18)] * 1.06
        if brass_ring and not is_arched_top and tier != "lower":
            hx = dx1 - px(13) if is_left else dx0 + px(13)
            hy = (112.0 if tier == "upper" else 56.0) * sc
            rd = np.hypot(self.xx_g - hx, self.yy_g - hy)
            alb[rd < 5.0 * sc] = np.array([216.0, 174.0, 82.0], dtype=np.float32)
            alb[rd < 2.1 * sc] = np.array([248.0, 224.0, 146.0], dtype=np.float32)
        if is_left:
            alb[:, tsz - px(3):] *= 0.52
        else:
            alb[:, :px(3)] *= 0.52
        q_m = np.zeros((tsz, tsz), dtype=bool)
        q_m[:, fx0:fx1] = True
        alb = self.box_ao(alb, q_m, rad=4.5, strength=0.25)
        h_map = np.full((tsz, tsz), 0.58, dtype=np.float32)
        h_map[:, jx0:jx1] = 0.80
        if tier == "lower":
            h_map[tsz - px(12):, fx0:fx1] = 0.24
        return alb, h_map

    def paint_door_leaf_lower(
        self,
        wall_alb: np.ndarray,
        is_left: bool,
        wood_col: np.ndarray,
        plinth: bool = False,
        ground_spec: float = 0.08,
    ) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
        """双/三层大门的可通行底层门扇 + 石门槛（带真实立面与地槛深度分离）。"""
        alb, h_map = self.paint_door_leaf(
            wall_alb, is_left=is_left, wood_col=wood_col, brass_ring=False, tier="lower", plinth=plinth,
        )
        px, tsz = self.px, self.tile_size
        dx0, dx1 = (px(30), tsz) if is_left else (0, tsz - px(30))
        ev = np.full((tsz, tsz), 0.85, dtype=np.float32)
        ev[tsz - px(12):, dx0:dx1] = 0.16
        sp = np.where(ev > 0.4, 0.24, ground_spec).astype(np.float32)
        return alb, h_map, self.em_map, ev, sp

    def paint_awning(
        self,
        wall_alb: np.ndarray,
        wall_h: np.ndarray,
        role: str,
        stripe_a: np.ndarray,
        stripe_b: np.ndarray,
        under_col: np.ndarray | None = None,
    ) -> tuple[np.ndarray, np.ndarray]:
        """手绘带折褶、扇贝形垂边与边墙立柱的街市集市遮阳布篷。"""
        alb = wall_alb.copy()
        h_map = wall_h.copy()
        px, sc, tsz = self.px, self.sc, self.tile_size
        ax0 = px(18) if role == "left" else 0
        ax1 = tsz - px(18) if role == "right" else tsz
        in_x = (self.xx_g >= ax0) & (self.xx_g <= ax1)
        # 顶梁托檐
        self.draw_block(alb, ax0, px(6), ax1, px(20), self.trim_col * 0.98)
        # 下方幽暗店铺门廊衬底（温暖木调而非死黑块）
        u_col = under_col if under_col is not None else np.array([58.0, 46.0, 40.0], dtype=np.float32)
        below = in_x & (self.yy_g >= px(20))
        grad_b = np.clip(0.84 + (self.yy_g / tsz) * 0.34, 0.72, 1.16)
        alb[below] = np.clip(u_col[None, None, :] * grad_b[:, :, None], 24.0, 128.0)[below]
        if role == "left":
            self.draw_block(alb, px(12), px(20), px(28), tsz, self.trim_col * 0.96)
        elif role == "right":
            self.draw_block(alb, tsz - px(28), px(20), tsz - px(12), tsz, self.trim_col * 0.96)
        # 条纹褶皱帆布与扇贝形垂边
        sw = 32.0 * sc
        s_pos = (self.xx_g % sw) / sw
        scallop = 88.0 * sc + 8.0 * sc * np.abs(np.sin(self.xx_g * np.pi / (sw * 0.5)))
        in_awn = in_x & (self.yy_g >= px(18)) & (self.yy_g < scallop)
        fold = 0.90 + 0.14 * np.sin(s_pos * np.pi)
        slope = np.clip(1.06 - ((self.yy_g - 18.0 * sc) / (76.0 * sc)) * 0.16, 0.86, 1.08)
        col_s = np.where((s_pos >= 0.48)[:, :, None], stripe_b[None, None, :], stripe_a[None, None, :])
        alb[in_awn] = np.clip(col_s * fold[:, :, None] * slope[:, :, None], 20.0, 242.0)[in_awn]
        ao_b = np.exp(-np.maximum(0.0, self.yy_g - scallop) / (7.0 * sc)) * (self.yy_g >= scallop) * in_x * 0.42
        alb *= (1.0 - ao_b[:, :, None])
        h_map[in_awn] = 0.80
        h_map[below & ~in_awn] = 0.42
        return alb, h_map

    def paint_shaded_bay(self, wall_alb: np.ndarray, side: str, wood_col: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        """温暖纵深感 Open Arcade/Shop Interior（石柱框+木梁+暖灰地板过渡，避免纯黑方洞）。"""
        alb = wall_alb.copy()
        px, sc, tsz = self.px, self.sc, self.tile_size
        h_map = np.full((tsz, tsz), 0.40, dtype=np.float32)
        fx0 = px(28) if side == "left" else 0
        fx1 = tsz - px(28) if side == "right" else tsz
        in_bay = (self.xx_g >= fx0) & (self.xx_g <= fx1)
        floor_fade = np.clip((self.yy_g - 68.0 * sc) / (60.0 * sc), 0.0, 1.0)
        deep_col = np.array([54.0, 44.0, 38.0], dtype=np.float32)
        floor_tint = self.stone_ref * 0.64
        bay_rgb = deep_col[None, None, :] * (1.0 - floor_fade[:, :, None] * 0.65) + floor_tint[None, None, :] * (floor_fade[:, :, None] * 0.65)
        alb[in_bay] = np.clip(bay_rgb, 24.0, 175.0)[in_bay]
        # 内部竖向装饰木柱/窗台增加纵深层次
        oak = _make_oak_wood_grain(tsz, wood_col * 0.58, seed=77)
        for mx in (px(62),):
            if fx0 + px(12) < mx < fx1 - px(12):
                alb[px(12):tsz - px(16), mx:mx + px(8)] = oak[px(12):tsz - px(16), mx:mx + px(8)]
        top_ao = np.exp(-self.yy_g / (16.0 * sc)) * in_bay * 0.40
        alb *= (1.0 - top_ao[:, :, None])
        if side == "left":
            self.draw_block(alb, px(8), 0, px(28), tsz, self.trim_col * 0.96)
            h_map[:, :px(28)] = 0.84
        elif side == "right":
            self.draw_block(alb, tsz - px(28), 0, tsz - px(8), tsz, self.trim_col * 0.94)
            h_map[:, tsz - px(28):] = 0.84
        return alb, h_map


def paint_set2_architecture(
    t_id: int,
    tile_idx16: np.ndarray,
    outer_bg: np.ndarray,
    outer_sand: np.ndarray,
    outer_grass: np.ndarray,
    stone_ref: np.ndarray,
    grass_ref: np.ndarray,
    tile_size: int = 128,
    stone_tile: np.ndarray | None = None,
    grass_tile: np.ndarray | None = None,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray] | None:
    """Set 2（伊斯坦堡 / 突尼斯 / 亚历山大等 18 个奥斯曼伊斯兰港口）128×128 手绘清真寺、宣礼塔、双层拱门、集市布篷、石雕徽章与翡翠穹顶重绘。"""
    skip_tids = (
        {38, 78, 79, 80, 90, 91, 92, 93, 94, 101, 102, 103, 104, 105, 106, 113, 114, 115, 116, 117, 118, 125, 126, 127, 128, 129, 130, 134, 135, 136, 137, 138, 139}
        | {107, 108, 109, 119, 120, 121, 131, 132, 133, 140, 141, 142}
        | {56, 57, 58, 77, 87, 88, 89, 143, 144, 145}
    )
    if t_id in skip_tids or t_id < 17 or (30 <= t_id <= 49 and t_id not in (33, 35, 36, 46, 48)):
        return None

    sand_col = np.array([204.0, 182.0, 144.0], dtype=np.float32)
    sand_mortar = np.array([138.0, 118.0, 88.0], dtype=np.float32)
    trim_col = np.array([224.0, 212.0, 184.0], dtype=np.float32)
    trim_shd = np.array([154.0, 140.0, 116.0], dtype=np.float32)
    trim_dark = np.array([86.0, 74.0, 58.0], dtype=np.float32)
    teal_col = np.array([44.0, 128.0, 122.0], dtype=np.float32)
    teal_shd = np.array([24.0, 72.0, 74.0], dtype=np.float32)
    gold_col = np.array([218.0, 182.0, 92.0], dtype=np.float32)
    gold_hi = np.array([248.0, 226.0, 148.0], dtype=np.float32)
    cedar_col = np.array([148.0, 92.0, 52.0], dtype=np.float32)

    c = _ArchCtx(tile_size, outer_bg, outer_grass, stone_ref, grass_ref, trim_col, trim_shd, trim_dark, stone_tile=stone_tile, grass_tile=grass_tile)
    px, sc = c.px, c.sc
    xx_g, yy_g = c.xx_g, c.yy_g
    wall_alb, wall_h = _make_ashlar_tile(tile_size, sand_col, sand_mortar, seed=21)

    if t_id == 36:
        alb, h_map, ev, sp = paint_quay_water_tile("corner_bl_water", c.stone_canvas(), sand_col, sand_mortar, trim_col, tile_size=tile_size)
        return alb, h_map, c.em_map, ev, sp

    if t_id in (33, 35, 46, 48):
        # 绿洲水塘四角平滑岸线（匹配周围 Set 2 橄榄草坪 grass_canvas，零像素块与水线锯齿）
        w16 = (tile_idx16 == 1) | (tile_idx16 == 5) | (tile_idx16 == 9) | (tile_idx16 == 12)
        w_big = gaussian_filter(np.repeat(np.repeat(w16.astype(np.float32), tile_size // 16, axis=0), tile_size // 16, axis=1), sigma=3.8 * sc, mode="nearest")
        in_wat = w_big >= 0.48
        dist_w = distance_transform_edt(in_wat).astype(np.float32)
        bank_d = distance_transform_edt(~in_wat).astype(np.float32)
        shore_c = np.array([42.0, 154.0, 188.0], dtype=np.float32)
        deep_c = np.array([20.0, 78.0, 152.0], dtype=np.float32)
        sg = np.clip(1.0 - dist_w / (18.0 * sc), 0.0, 1.0)
        wat_rgb = deep_c[None, None, :] * (1.0 - sg[:, :, None] * 0.6) + shore_c[None, None, :] * (sg[:, :, None] * 0.6)
        foam = np.exp(-((dist_w - 2.0 * sc) / (1.8 * sc)) ** 2) * 0.24
        wat_rgb = wat_rgb * (1.0 - foam[:, :, None]) + np.array([228.0, 245.0, 252.0], dtype=np.float32)[None, None, :] * foam[:, :, None]
        g_rgb = c.grass_canvas()
        rim = np.exp(-((bank_d - 2.2 * sc) / (2.8 * sc)) ** 2) * (~in_wat) * 0.46
        g_rgb = g_rgb * (1.0 - rim[:, :, None]) + sand_col[None, None, :] * rim[:, :, None]
        m_a = np.clip((w_big - 0.42) / 0.14, 0.0, 1.0)
        alb = g_rgb * (1.0 - m_a[:, :, None]) + wat_rgb * m_a[:, :, None]
        h_map = np.where(in_wat, 0.05, 0.14).astype(np.float32)
        ev = np.zeros((tile_size, tile_size), dtype=np.float32)
        sp = np.where(m_a > 0.5, 0.90, 0.05).astype(np.float32)
        return alb.astype(np.float32), h_map, c.em_map, ev, sp

    def _ret_solid(alb_arr, h_arr, ev_val=0.85):
        ev = np.full((tile_size, tile_size), ev_val, dtype=np.float32)
        sp = np.where(c.em_map > 0.25, 0.78, 0.24).astype(np.float32)
        return alb_arr, h_arr, c.em_map, ev, sp

    # 0) 清爽沙地门槛投影地面 (17, 18, 19) -> 移除 1993 EGA 粗糙像素阴影块
    if t_id in (17, 18, 19):
        alb = c.stone_canvas()
        portal_ao = np.exp(-yy_g / (16.0 * sc)) * 0.26
        alb *= (1.0 - portal_ao[:, :, None])
        return alb, np.zeros((tile_size, tile_size), dtype=np.float32), c.em_map, np.zeros((tile_size, tile_size), dtype=np.float32), np.full((tile_size, tile_size), 0.08, dtype=np.float32)

    # 1) 翡翠釉陶普通民居/商铺屋顶 (50..55, 20, 25, 62, 70..72)
    if t_id in (50, 51, 52, 20, 25, 62, 70, 71, 72):
        alb, h_map = c.paint_roof_frame(
            teal_col, teal_shd, seed=22,
            left=(t_id in (50, 20, 70)), right=(t_id in (52, 25, 72)),
            top=(t_id in (50, 51, 52)), bottom=(t_id in (70, 71, 72)),
        )
        alb, h_map, ev, sp = c.composite_ground(alb, h_map, ground_spec=0.08)
        return alb, h_map, c.em_map, ev, sp

    if t_id in (53, 54, 55):
        alb, h_map = c.paint_eave_band(wall_alb, wall_h, teal_col, teal_shd, seed=22, left_quoin=(t_id == 53), right_quoin=(t_id == 55))
        return _ret_solid(alb, h_map)

    # 2) 普通奥斯曼暖砂岩墙面、浮雕68、双层拱门(98..100+59..60)、条纹布篷(110..112)与敞开商铺(122..124, 154)
    if t_id in (63, 65, 66, 73, 74, 75):
        alb, h_map = c.paint_quoined_wall(wall_alb, wall_h, left=(t_id in (63, 73)), right=(t_id in (65, 75)), plinth=(t_id in (73, 74, 75)))
        return _ret_solid(alb, h_map)

    if t_id == 64:
        alb, h_map = c.paint_twin_windows(wall_alb, wall_h, style="pointed_blue")
        return _ret_solid(alb, h_map)

    if t_id == 67:
        alb, h_map = wall_alb.copy(), wall_h.copy()
        d_r = np.hypot(xx_g - 64.0 * sc, yy_g - 64.0 * sc)
        ring = (d_r >= 22.0 * sc) & (d_r <= 34.0 * sc)
        alb[ring] = gold_col
        alb[d_r < 22.0 * sc] = np.array([152.0, 72.0, 52.0], dtype=np.float32)
        alb[d_r < 11.0 * sc] = trim_col
        h_map[d_r <= 34.0 * sc] = 0.80
        return _ret_solid(alb, h_map)

    if t_id == 68:
        # 奥斯曼行会石壁浮雕：立体倒角灰岩牌匾底 + 交叉铸铁长剑 + 鎏金剑格与星章
        alb, h_map = wall_alb.copy(), wall_h.copy()
        c.draw_block(alb, px(8), px(8), tile_size - px(8), tile_size - px(8), np.array([102.0, 96.0, 88.0], dtype=np.float32), top_hi=1.08, bot_sh=0.82)
        c.draw_block(alb, px(14), px(14), tile_size - px(14), tile_size - px(14), np.array([76.0, 70.0, 64.0], dtype=np.float32), top_hi=0.96, bot_sh=0.78)
        u = xx_g - 64.0 * sc
        v = yy_g - 62.0 * sc
        diag1 = np.abs(u - v) < 6.0 * sc
        diag2 = np.abs(u + v) < 6.0 * sc
        in_area = (np.abs(u) <= 44.0 * sc) & (np.abs(v) <= 44.0 * sc)
        blades = (diag1 | diag2) & in_area
        steel = np.where((u < 0)[:, :, None], np.array([214.0, 218.0, 224.0], dtype=np.float32)[None, None, :], np.array([164.0, 168.0, 178.0], dtype=np.float32)[None, None, :])
        alb[blades] = steel[blades]
        # 交叉剑锷鎏金装饰 (下方左右两柄金十字护手)
        for hx_s in (34.0 * sc, 94.0 * sc):
            gd = np.hypot((xx_g - hx_s) / (11.0 * sc), (yy_g - 92.0 * sc) / (6.0 * sc))
            alb[gd < 1.0] = gold_col
        # 中央浮雕铜星徽
        cd = np.hypot(u, v)
        alb[cd < 13.0 * sc] = gold_col
        alb[cd < 6.5 * sc] = gold_hi
        h_map[px(8):tile_size - px(8), px(8):tile_size - px(8)] = 0.78
        h_map[blades | (cd < 13.0 * sc)] = 0.88
        return _ret_solid(alb, h_map)

    if t_id == 96:
        alb, h_map = wall_alb.copy(), wall_h.copy()
        c.draw_block(alb, px(12), px(24), tile_size - px(12), tile_size - px(16), trim_col * 0.96)
        c.draw_block(alb, px(24), px(38), tile_size - px(24), tile_size - px(28), trim_shd * 0.92)
        h_map[px(24):tile_size - px(16), px(12):tile_size - px(12)] = 0.78
        return _ret_solid(alb, h_map)

    if t_id in (98, 99, 100):
        if t_id == 99:
            # 宽廊穹顶中段绿铜镂空木窗楣（像素级承接左右 98/100 拱形门眉）
            alb, h_map = c.paint_arch_span(
                wall_alb, wall_h, r_in_px=96.0, r_out_px=126.0,
                fill_style="door_top", wood_col=cedar_col, accent_col=teal_col,
            )
            return _ret_solid(alb, h_map)
        # 98 / 100 与下方 59 / 60 合为一扇完整的双层拱顶雕花雪松木门！
        alb, h_map = c.paint_arch_half(
            wall_alb, wall_h, is_left=(t_id == 98), r_in_px=96.0, r_out_px=126.0,
            horseshoe=False, fill_style="door_top", wood_col=cedar_col, accent_col=teal_col,
        )
        return _ret_solid(alb, h_map)

    if t_id in (59, 60):
        alb, h_map = c.paint_door_leaf(wall_alb, is_left=(t_id == 59), wood_col=cedar_col, is_arched_top=False, brass_ring=True, tier="upper")
        return _ret_solid(alb, h_map)

    if t_id in (110, 111, 112):
        # 街市百叶褶皱条纹布篷 (110 左缘, 111 中延, 112 右缘) -> 绝不是黑洞拱门！
        role = "left" if t_id == 110 else ("right" if t_id == 112 else "mid")
        alb, h_map = c.paint_awning(
            wall_alb, wall_h, role=role,
            stripe_a=np.array([224.0, 214.0, 194.0], dtype=np.float32),
            stripe_b=np.array([124.0, 118.0, 152.0], dtype=np.float32),
        )
        return _ret_solid(alb, h_map)

    if t_id in (122, 123, 124, 154):
        if t_id == 123:
            alb, h_map = c.paint_quoined_wall(wall_alb, wall_h, left=False, right=False, plinth=False)
            c.draw_block(alb, px(44), px(22), px(84), px(74), np.array([232.0, 188.0, 96.0], dtype=np.float32))
            c.em_map[px(26):px(70), px(48):px(80)] = 0.85
            return _ret_solid(alb, h_map)
        side = "left" if t_id == 122 else ("right" if t_id == 124 else "mid")
        alb, h_map = c.paint_shaded_bay(wall_alb, side=side, wood_col=cedar_col)
        return _ret_solid(alb, h_map, ev_val=0.45)

    if t_id in (21, 24, 26, 29):
        if t_id in (21, 26):
            return c.paint_door_leaf_lower(wall_alb, is_left=(t_id == 21), wood_col=cedar_col, plinth=True, ground_spec=0.08)
        alb = c.stone_canvas()
        portal_ao = np.exp(-yy_g / (14.0 * sc)) * 0.30
        alb *= (1.0 - portal_ao[:, :, None])
        h_map = np.zeros((tile_size, tile_size), dtype=np.float32)
        ev = np.zeros((tile_size, tile_size), dtype=np.float32)
        is_l = (t_id == 24)
        jx0, jx1 = (0, px(28)) if is_l else (tile_size - px(28), tile_size)
        c.draw_block(alb, jx0, 0, jx1, px(64), trim_col * 0.96)
        h_map[:px(64), jx0:jx1], ev[:px(64), jx0:jx1] = 0.82, 0.85
        alb = c.box_ao(alb, h_map > 0.5, rad=4.5, strength=0.22)
        sp = np.where(ev > 0.4, 0.24, 0.08).astype(np.float32)
        return alb, h_map, c.em_map, ev, sp

    # 3) 港口低矮砂岩护栏矮墙与垛口 (22, 27, 76, 81, 82, 83, 85, 86, 95, 97)
    if t_id in (22, 27, 76, 81, 82, 83, 85, 86, 95, 97):
        if t_id == 76:
            alb = c.stone_canvas()
            return alb, np.zeros((tile_size, tile_size), dtype=np.float32), c.em_map, np.zeros((tile_size, tile_size), dtype=np.float32), np.full((tile_size, tile_size), 0.08, dtype=np.float32)
        alb = c.stone_canvas()
        h_map = np.zeros((tile_size, tile_size), dtype=np.float32)
        ev = np.zeros((tile_size, tile_size), dtype=np.float32)
        if t_id == 22:
            c.draw_block(alb, 0, 0, px(26), tile_size, trim_col * 0.96)
            h_map[:, :px(26)], ev[:, :px(26)] = 0.45, 0.34
        elif t_id == 27:
            c.draw_block(alb, tile_size - px(26), 0, tile_size, tile_size, trim_col * 0.94)
            h_map[:, tile_size - px(26):], ev[:, tile_size - px(26):] = 0.45, 0.34
        elif t_id in (83, 85, 86):
            x0 = px(4) if t_id == 83 else 0
            x1 = tile_size - px(4) if t_id == 85 else tile_size
            c.draw_block(alb, x0, 0, x1, px(48), trim_col * 0.96)
            if t_id == 83:
                c.draw_block(alb, 0, px(46), px(26), tile_size, trim_col * 0.96)
                h_map[:, :px(26)], ev[:, :px(26)] = 0.45, 0.34
            elif t_id == 85:
                c.draw_block(alb, tile_size - px(26), px(46), tile_size, tile_size, trim_col * 0.94)
                h_map[:, tile_size - px(26):], ev[:, tile_size - px(26):] = 0.45, 0.34
            h_map[:px(48), x0:x1], ev[:px(48), x0:x1] = 0.48, 0.34
        else:
            alb, h_map = wall_alb.copy(), wall_h.copy()
            c.draw_block(alb, 0, 0, tile_size, px(36), trim_col * 0.95)
            h_map[:px(36), :] = 0.78
            alb, h_map, ev, sp = c.composite_ground(alb, h_map, ground_spec=0.08)
            return alb, h_map, c.em_map, np.minimum(ev, 0.42), sp
        alb = c.box_ao(alb, h_map > 0.2, rad=3.5, strength=0.18)
        sp = np.where(ev > 0.1, 0.24, 0.08).astype(np.float32)
        return alb, h_map, c.em_map, ev, sp

    # 4) 奥斯曼帝国清真寺与王宫群 (146..239) — 4座齐缝立柱宣礼塔 + 翼侧圆拱壁龛 + 经典山花正门 + 雕花柱础
    if t_id >= 146:
        r_alb, r_h = _make_shingle_tile(tile_size, teal_col, teal_shd, seed=26)
        rib = np.cos(xx_g * np.pi / (16.0 * sc)) ** 6 * 0.14
        r_alb = np.clip(r_alb * (0.94 + rib[:, :, None]), 18.0, 238.0).astype(np.float32)

        def _paint_seam_col(alb_arr, h_arr, side: str, style: str = "shaft", bg_is_wall: bool = True):
            """在格子左缘 (side='R', cx=0) 或右缘 (side='L', cx=128) 绘制对称贯穿的双格立柱/宝顶/柱础。"""
            cx_c = float(tile_size) if side == "L" else 0.0
            dx_c = np.abs(xx_g - cx_c)
            rad_c = 28.0 * sc
            in_c = dx_c <= rad_c
            u = np.clip(dx_c / max(1.0, rad_c), 0.0, 1.0)
            cyl = 0.84 + 0.24 * np.cos(u * np.pi * 0.5)
            flute = 1.0 - 0.06 * np.cos(u * 4.0 * np.pi)

            if style == "orb":
                # 顶部黄金宝珠顶 + 承托莲座 + 底下柱身
                orb_r = 32.0 * sc
                d_o = np.hypot(xx_g - cx_c, yy_g - 68.0 * sc)
                in_orb = d_o <= orb_r
                orb_l = np.clip(0.86 + 0.28 * ((yy_g - 52.0 * sc) / (-32.0 * sc)) - 0.14 * ((xx_g - cx_c) / orb_r), 0.70, 1.24)
                neck = (dx_c <= 22.0 * sc) & (yy_g >= 94.0 * sc)
                alb_arr[neck] = np.clip(trim_col[None, None, :] * (cyl * 0.96)[:, :, None], 24.0, 238.0)[neck]
                alb_arr[in_orb] = np.clip(gold_col[None, None, :] * orb_l[:, :, None], 24.0, 245.0)[in_orb]
                alb_arr[d_o < 12.0 * sc] = gold_hi
                h_arr[in_orb | neck] = 0.88
            elif style == "balcony":
                alb_arr[in_c] = np.clip(trim_col[None, None, :] * (cyl * flute)[:, :, None], 24.0, 238.0)[in_c]
                # 宣礼塔挑出石栏杆宣礼台
                balc_w = (dx_c <= 42.0 * sc) & (yy_g >= px(56)) & (yy_g <= px(92))
                alb_arr[balc_w] = np.clip(trim_col * 1.04, 24.0, 242.0)
                c.draw_block(alb_arr, int(max(0.0, cx_c - 42.0 * sc)), px(56), int(min(float(tile_size), cx_c + 42.0 * sc)), px(66), gold_col * 0.92)
                c.draw_block(alb_arr, int(max(0.0, cx_c - 38.0 * sc)), px(86), int(min(float(tile_size), cx_c + 38.0 * sc)), px(96), trim_shd * 0.92)
                bal_ao = np.exp(-np.maximum(0.0, yy_g - 96.0 * sc) / (8.0 * sc)) * (yy_g > 96.0 * sc) * in_c * 0.34
                alb_arr[:] *= (1.0 - bal_ao[:, :, None])
                h_arr[in_c | balc_w] = 0.86
            elif style == "cap":
                c.draw_block(alb_arr, 0, 0, tile_size, px(24), trim_col * 0.98, top_hi=1.08, bot_sh=0.84)
                eave_ao = np.exp(-np.maximum(0.0, yy_g - 24.0 * sc) / (9.0 * sc)) * (yy_g >= 24.0 * sc) * 0.26
                alb_arr[:] *= (1.0 - eave_ao[:, :, None])
                alb_arr[in_c & (yy_g >= px(20))] = np.clip(trim_col[None, None, :] * (cyl * flute)[:, :, None], 24.0, 240.0)[in_c & (yy_g >= px(20))]
                cap_b = (dx_c <= 36.0 * sc) & (yy_g >= px(22)) & (yy_g <= px(46))
                alb_arr[cap_b] = trim_col * 1.04
                c.draw_block(alb_arr, int(max(0.0, cx_c - 36.0 * sc)), px(42), int(min(float(tile_size), cx_c + 36.0 * sc)), px(50), gold_col * 0.90)
                h_arr[in_c | cap_b] = 0.86
            elif style == "base":
                if bg_is_wall:
                    c.draw_block(alb_arr, 0, tile_size - px(24), tile_size, tile_size, trim_col * 0.94)
                alb_arr[in_c] = np.clip(trim_col[None, None, :] * (cyl * flute)[:, :, None], 24.0, 240.0)[in_c]
                base_b = (dx_c <= 36.0 * sc) & (yy_g >= tile_size - px(32))
                alb_arr[base_b] = trim_col * 1.02
                c.draw_block(alb_arr, int(max(0.0, cx_c - 38.0 * sc)), tile_size - px(20), int(min(float(tile_size), cx_c + 38.0 * sc)), tile_size, trim_col * 0.96)
                h_arr[in_c | base_b] = 0.86
            elif style == "pedestal":
                # 地面层方形雕花涡卷柱础块 (x_rad = 40px, y = 0..84)
                ped_m = (dx_c <= 40.0 * sc) & (yy_g <= px(86))
                alb_arr[ped_m] = trim_col * 0.95
                inner_p = (dx_c <= 28.0 * sc) & (yy_g >= px(14)) & (yy_g <= px(72))
                alb_arr[inner_p] = np.clip(sand_col * 0.86, 24.0, 210.0)
                scroll_ring = (np.abs(np.hypot((xx_g - cx_c) / (22.0 * sc), (yy_g - 42.0 * sc) / (20.0 * sc)) - 0.65) < 0.20) & inner_p
                alb_arr[scroll_ring] = trim_col * 1.04
                c.draw_block(alb_arr, int(max(0.0, cx_c - 42.0 * sc)), 0, int(min(float(tile_size), cx_c + 42.0 * sc)), px(12), trim_col * 1.04)
                c.draw_block(alb_arr, int(max(0.0, cx_c - 42.0 * sc)), px(74), int(min(float(tile_size), cx_c + 42.0 * sc)), px(88), trim_shd * 0.94)
                h_arr[ped_m] = 0.86
            else:
                alb_arr[in_c] = np.clip(trim_col[None, None, :] * (cyl * flute)[:, :, None], 24.0, 240.0)[in_c]
                h_arr[in_c] = 0.86
            if style != "pedestal":
                ao_c = np.exp(-np.maximum(0.0, dx_c - rad_c) / (5.0 * sc)) * (~in_c) * 0.24
                alb_arr[:] *= (1.0 - ao_c[:, :, None])

        # A) 地面底层雕花柱础 (224, 225, 235, 236) -> 直接落在地面 courtyard 上
        if t_id in (224, 225, 235, 236):
            alb = c.stone_canvas()
            top_ao = np.exp(-yy_g / (14.0 * sc)) * 0.22
            alb *= (1.0 - top_ao[:, :, None])
            h_map = np.zeros((tile_size, tile_size), dtype=np.float32)
            _paint_seam_col(alb, h_map, side=("L" if t_id in (224, 235) else "R"), style="pedestal", bg_is_wall=False)
            ev = np.where(h_map > 0.5, 0.85, 0.0).astype(np.float32)
            alb = c.box_ao(alb, ev > 0.4, rad=4.5, strength=0.22)
            sp = np.where(ev > 0.4, 0.24, 0.08).astype(np.float32)
            return alb, h_map, c.em_map, ev, sp

        # B) 地面底层墙脚柱础与大门门柱脚 (233, 234, 237, 238)
        if t_id in (233, 234, 237, 238):
            alb = c.stone_canvas()
            portal_ao = np.exp(-yy_g / (16.0 * sc)) * 0.26
            alb *= (1.0 - portal_ao[:, :, None])
            h_map = np.zeros((tile_size, tile_size), dtype=np.float32)
            ev = np.zeros((tile_size, tile_size), dtype=np.float32)
            if t_id in (234, 237):
                # 对齐 223/226 的大门白色门柱底座 (64..92 on 234, 36..64 on 237) + 外侧立柱延伸
                jx0, jx1 = (px(62), px(96)) if t_id == 234 else (px(32), px(66))
                wx0, wx1 = (0, px(64)) if t_id == 234 else (px(64), tile_size)
                alb[:px(54), wx0:wx1] = wall_alb[:px(54), wx0:wx1]
                c.draw_block(alb, wx0, px(40), wx1, px(62), trim_col * 0.94)
                c.draw_block(alb, jx0, 0, jx1, px(72), trim_col * 0.98)
                h_map[:px(72), min(wx0, jx0):max(wx1, jx1)] = 0.84
                ev[:px(72), min(wx0, jx0):max(wx1, jx1)] = 0.85
                alb = c.box_ao(alb, h_map > 0.5, rad=4.5, strength=0.22)
                sp = np.where(ev > 0.4, 0.24, 0.08).astype(np.float32)
                return alb, h_map, c.em_map, ev, sp
            alb = wall_alb.copy()
            _paint_seam_col(alb, h_map, side=("L" if t_id == 238 else "R"), style="base", bg_is_wall=True)
            return _ret_solid(alb, h_map)

        # C) 清真寺顶部宣礼塔/穹顶屋檐系 (146..153, 155..166, 170..178)
        if t_id in (146, 147, 148, 149, 150, 151, 152, 153, 155, 156, 157, 158, 159, 160, 161, 162, 163, 164, 165, 166, 170, 171, 172, 173, 174, 175, 176, 177, 178, 205):
            # 155, 156, 163..166, 175, 178 位于砂地/屋顶高处转角，外侧裸露地面用 ground_rgb
            if t_id in (155, 156, 163, 166, 175, 178):
                alb = c.ground_rgb()
                h_map = np.zeros((tile_size, tile_size), dtype=np.float32)
                if t_id in (175, 178):
                    # 中央隆起穹顶左/右拐角外沿
                    if t_id == 175:
                        alb[:, px(88):] = r_alb[:, px(88):]
                        c.draw_block(alb, px(84), 0, tile_size, px(24), gold_col * 0.90)
                        h_map[:, px(84):] = 0.84
                    else:
                        alb[:, :px(40)] = r_alb[:, :px(40)]
                        c.draw_block(alb, 0, 0, px(44), px(24), gold_col * 0.90)
                        h_map[:, :px(44)] = 0.84
                _paint_seam_col(alb, h_map, side=("L" if t_id in (155, 163, 175) else "R"), style=("orb" if t_id in (155, 156) else "shaft"), bg_is_wall=False)
                ev = np.where(h_map > 0.4, 0.85, 0.0).astype(np.float32)
                sp = np.where(ev > 0.4, 0.24, 0.08).astype(np.float32)
                return alb, h_map, c.em_map, ev, sp

            if t_id == 205:
                # 205 右侧尖塔壁柱与 151 金色屋檐交汇角（延续 177 立柱，消除突兀青绿三角）
                alb = c.ground_rgb()
                h_map = np.zeros((tile_size, tile_size), dtype=np.float32)
                _paint_seam_col(alb, h_map, side="R", style="shaft", bg_is_wall=False)
                c.draw_block(alb, 0, tile_size - px(22), px(44), tile_size, gold_col * 0.90)
                ev = np.where(h_map > 0.4, 0.85, 0.0).astype(np.float32)
                sp = np.where(ev > 0.4, 0.24, 0.08).astype(np.float32)
                return alb, h_map, c.em_map, ev, sp

            alb, h_map = r_alb.copy(), r_h.copy()
            if t_id == 157:
                slope = (128.0 - xx_g / sc) * 0.72
                m_d = np.clip((yy_g - slope * sc) / (2.2 * sc) + 0.5, 0.0, 1.0)
                alb, h_map, ev, sp = c.composite_ground(alb, h_map, smooth_mask_big=m_d, ground_spec=0.08)
                return alb, h_map, c.em_map, ev, sp

            # 顶部/下缘金色屋檐横条 (146..151)
            if t_id in (146, 147, 148, 149, 150, 151):
                c.draw_block(alb, 0, tile_size - px(22), tile_size, tile_size, gold_col * 0.92)
            # 160 / 172 (以及 159/171 右侧、161/173 左侧) 绘双层金蓝伊斯兰雕栏门额带
            def _paint_frieze_band(x0_f: int, x1_f: int, is_upper: bool):
                if is_upper:
                    c.draw_block(alb, x0_f, px(44), x1_f, px(64), trim_col * 1.02)
                    c.draw_block(alb, x0_f, px(64), x1_f, px(108), np.array([32.0, 68.0, 128.0], dtype=np.float32))
                    for fx in range(x0_f + px(8), x1_f - px(6), px(20)):
                        c.draw_block(alb, fx, px(68), min(x1_f, fx + px(10)), px(104), trim_col * 0.98)
                    c.draw_block(alb, x0_f, px(108), x1_f, tile_size, gold_col * 0.90)
                else:
                    c.draw_block(alb, x0_f, 0, x1_f, px(20), trim_col * 0.98)
                    c.draw_block(alb, x0_f, px(20), x1_f, px(66), np.array([28.0, 62.0, 118.0], dtype=np.float32))
                    for fx in range(x0_f + px(8), x1_f - px(6), px(20)):
                        c.draw_block(alb, fx, px(24), min(x1_f, fx + px(10)), px(62), gold_col * 0.94)
                    c.draw_block(alb, x0_f, px(66), x1_f, px(92), trim_col * 1.02)
                    c.draw_block(alb, x0_f, px(92), x1_f, tile_size, gold_col * 0.88)

            if t_id in (159, 160, 161):
                _paint_frieze_band(px(28) if t_id == 159 else 0, tile_size - px(28) if t_id == 161 else tile_size, is_upper=True)
            elif t_id in (171, 172, 173):
                _paint_frieze_band(px(28) if t_id == 171 else 0, tile_size - px(28) if t_id == 173 else tile_size, is_upper=False)

            if t_id in (146, 149, 158, 161, 165, 170, 173, 177):
                st = "orb" if t_id in (146, 149) else ("balcony" if t_id in (158, 161) else "shaft")
                _paint_seam_col(alb, h_map, side="L", style=st, bg_is_wall=False)
            elif t_id in (147, 150, 159, 162, 164, 171, 174, 176):
                st = "orb" if t_id in (147, 150) else ("balcony" if t_id in (159, 162) else "shaft")
                _paint_seam_col(alb, h_map, side="R", style=st, bg_is_wall=False)
            alb, h_map, ev, sp = c.composite_ground(alb, h_map, ground_spec=0.08)
            return alb, h_map, c.em_map, ev, sp

        # D) 中央经典山花正门拱廊 (188..191 / 200..203 / 212..214) -> 清晰古典山花 + 统一大理石门楣，无碰撞穿模!
        portal_map = {
            188: (0, 0), 189: (0, 1), 190: (0, 2), 191: (0, 3),
            200: (1, 0), 201: (1, 1), 202: (1, 2), 203: (1, 3),
            212: (2, 0), 213: (2, 1), 214: (2, 3),
        }
        if t_id in portal_map:
            pr, pc = portal_map[t_id]
            alb, h_map = wall_alb.copy(), wall_h.copy()
            if t_id == 213:
                # 中央两格经典门额下沿灰缝横线 (0..82) + 紧贴双门顶缘的大理石过梁 (82..124) 与微阴门槽 (124..128)
                c.draw_block(alb, 0, 0, tile_size, px(36), trim_col * 0.96, top_hi=1.08, bot_sh=0.84)
                c.draw_block(alb, 0, px(36), tile_size, px(84), trim_shd * 0.88)
                c.draw_block(alb, 0, px(84), tile_size, px(120), trim_col * 1.02, top_hi=1.10, bot_sh=0.84)
                c.draw_block(alb, 0, px(120), tile_size, tile_size, np.array([46.0, 38.0, 32.0], dtype=np.float32))
                h_map[:px(120), :] = 0.86
                h_map[px(120):, :] = 0.45
                return _ret_solid(alb, h_map)

            gx_w = xx_g + float(pc * tile_size)
            gy_w = yy_g + float(pr * tile_size)
            cx_w, cy_w = 256.0 * sc, 260.0 * sc
            rx_in, ry_in = 178.0 * sc, 186.0 * sc
            rx_out, ry_out = 208.0 * sc, 214.0 * sc
            d_in = np.hypot((gx_w - cx_w) / rx_in, (gy_w - cy_w) / ry_in)
            d_out = np.hypot((gx_w - cx_w) / rx_out, (gy_w - cy_w) / ry_out)
            in_cav = (d_in < 1.0) & (gy_w <= cy_w + px(48))
            in_ring = (d_in >= 1.0) & (d_out <= 1.0) & (gy_w <= cy_w + px(48))
            alb[in_cav] = np.array([56.0, 46.0, 40.0], dtype=np.float32)

            # 古典三角形山花屋顶 (纯正嵌套于半圆拱腹内部，无底层突兀撞色三角!)
            ped_top = (146.0 * sc) + np.abs(gx_w - cx_w) * 0.38
            in_ped_cornice = (gy_w >= ped_top) & (gy_w <= ped_top + 16.0 * sc) & (np.abs(gx_w - cx_w) <= 172.0 * sc)
            in_ped_tymp = (gy_w > ped_top + 16.0 * sc) & (gy_w <= 212.0 * sc) & (np.abs(gx_w - cx_w) <= 162.0 * sc) & (gy_w >= ped_top + 16.0 * sc)
            in_ped_base = (gy_w >= 212.0 * sc) & (gy_w <= 232.0 * sc) & (np.abs(gx_w - cx_w) <= 176.0 * sc)
            alb[in_ped_tymp] = np.array([86.0, 74.0, 62.0], dtype=np.float32)
            # 山花内部垂直雕花柱齿 (dentils)
            tymp_ribs = in_ped_tymp & (np.abs((gx_w % (24.0 * sc)) - 12.0 * sc) < 3.6 * sc)
            alb[tymp_ribs] = trim_col * 0.92
            alb[in_ped_cornice | in_ped_base] = trim_col * 1.02

            ang = np.arctan2(cy_w - gy_w, gx_w - cx_w)
            vf = (ang / np.pi * 16.0) % 1.0
            stone_sh = np.clip(0.92 + 0.14 * np.sin(ang), 0.80, 1.12)
            alb[in_ring] = np.clip(trim_col[None, None, :] * stone_sh[:, :, None], 24.0, 238.0)[in_ring]
            alb[in_ring & ((vf < 0.06) | (vf > 0.94))] = trim_dark * 0.90
            alb[in_ring & (d_out > 0.90)] = teal_col
            if pr == 0:
                c.draw_block(alb, 0, 0, tile_size, px(24), trim_col * 0.98)
            if t_id in (212, 214):
                # 对齐 213 山花过梁 (84..120) 与下方 223/226 紧贴木门的加宽大理石门框 (64..128 on 212, 0..64 on 214)
                bay_d = np.array([46.0, 38.0, 32.0], dtype=np.float32)
                if t_id == 212:
                    c.draw_block(alb, px(64), 0, tile_size, px(84), trim_shd * 0.90)
                    c.draw_block(alb, px(64), px(84), tile_size, px(120), trim_col * 1.02, top_hi=1.10, bot_sh=0.84)
                    c.draw_block(alb, px(64), px(120), px(108), tile_size, trim_col * 0.98)
                    alb[px(120):, px(108):] = bay_d
                    alb[px(4):, px(44):px(60)] = teal_col * 0.88
                else:
                    c.draw_block(alb, 0, 0, px(64), px(84), trim_shd * 0.90)
                    c.draw_block(alb, 0, px(84), px(64), px(120), trim_col * 1.02, top_hi=1.10, bot_sh=0.84)
                    c.draw_block(alb, px(20), px(120), px(64), tile_size, trim_col * 0.98)
                    alb[px(120):, :px(20)] = bay_d
                    alb[px(4):, px(68):px(84)] = teal_col * 0.88
            h_map[in_ring | in_ped_cornice | in_ped_base] = 0.86
            h_map[in_cav & ~in_ped_tymp] = 0.50
            return _ret_solid(alb, h_map)

        # E) 正门下层拱廊纵深与大理石门框 (154, 223, 226 -> 门框直抵正门木扇，杜绝左右黑缝)
        if t_id == 154:
            floor_fade = np.clip((yy_g - 56.0 * sc) / (72.0 * sc), 0.0, 1.0)
            deep_col = np.array([52.0, 42.0, 36.0], dtype=np.float32)
            floor_tint = stone_ref * 0.56
            alb = np.clip(deep_col[None, None, :] * (1.0 - floor_fade[:, :, None] * 0.48) + floor_tint[None, None, :] * (floor_fade[:, :, None] * 0.48), 24.0, 165.0).astype(np.float32)
            return _ret_solid(alb, np.full((tile_size, tile_size), 0.40, dtype=np.float32), ev_val=0.42)

        if t_id in (223, 226):
            alb, h_map = wall_alb.copy(), wall_h.copy()
            is_l = (t_id == 223)
            if is_l:
                c.draw_block(alb, px(44), 0, px(60), tile_size, teal_col * 0.88)
                c.draw_block(alb, px(64), 0, px(108), tile_size, trim_col * 0.98)
                c.draw_block(alb, px(108), 0, tile_size, tile_size, trim_shd * 0.88)
            else:
                c.draw_block(alb, 0, 0, px(20), tile_size, trim_shd * 0.88)
                c.draw_block(alb, px(20), 0, px(64), tile_size, trim_col * 0.98)
                c.draw_block(alb, px(68), 0, px(84), tile_size, teal_col * 0.88)
            return _ret_solid(alb, h_map)

        # F) 左右两翼盲拱眉与均质砖墙 (195..197 / 207..209 / 219..220 -> 对称完整盲拱眉，绝不出现单边断框或暗灰影块!)
        if t_id in (195, 196, 197, 207, 208, 209, 219, 220):
            alb, h_map = wall_alb.copy(), wall_h.copy()
            if t_id in (195, 196, 197):
                pc = t_id - 195
                gx_n = xx_g + float(pc * tile_size)
                d_n = np.hypot(gx_n - 192.0 * sc, yy_g - 128.0 * sc)
                in_cav = (d_n < 118.0 * sc) & (gx_n >= 68.0 * sc) & (gx_n <= 316.0 * sc)
                in_rim = (d_n >= 118.0 * sc) & (d_n <= 144.0 * sc) & (gx_n >= 44.0 * sc) & (gx_n <= 340.0 * sc)
                alb[in_cav] = np.clip(wall_alb[in_cav] * 0.66, 20.0, 220.0)
                soffit = in_cav & (d_n >= 106.0 * sc)
                alb[soffit] = np.array([56.0, 46.0, 40.0], dtype=np.float32)
                ang_b = np.arctan2(128.0 * sc - yy_g, gx_n - 192.0 * sc)
                vb = (ang_b / np.pi * 12.0) % 1.0
                alb[in_rim] = trim_col * 0.98
                alb[in_rim & ((vb < 0.07) | (vb > 0.93) | (d_n > 140.0 * sc))] = trim_dark * 0.90
                # 左右柱头牛腿承托块 (195 左、197 右垂直无缝接至底边)
                if t_id == 195:
                    c.draw_block(alb, px(42), px(102), px(78), tile_size, trim_col * 0.98)
                    alb[px(102):, px(78):] = np.clip(wall_alb[px(102):, px(78):] * 0.66, 20.0, 220.0)
                elif t_id == 197:
                    c.draw_block(alb, px(50), px(102), px(86), tile_size, trim_col * 0.98)
                    alb[px(102):, :px(50)] = np.clip(wall_alb[px(102):, :px(50)] * 0.66, 20.0, 220.0)
                h_map[in_rim] = 0.86
                h_map[in_cav] = 0.42
                return _ret_solid(alb, h_map)
            if t_id in (207, 208, 209):
                return _ret_solid(alb, h_map)
            # 219, 220 底层连续基石踢脚线
            c.draw_block(alb, 0, tile_size - px(24), tile_size, tile_size, trim_col * 0.92)
            return _ret_solid(alb, h_map)

        # G) 所有竖向齐缝立柱墙身 (167..168, 179..180, 182, 186..187, 192, 194, 198..199, 204, 206, 210..211, 215, 217, 221..222, 227, 229, 232)
        left_cols = {167, 179, 186, 192, 198, 204, 210, 215, 221, 227, 232}
        right_cols = {168, 180, 182, 187, 194, 199, 206, 211, 217, 222, 229}
        if t_id in left_cols or t_id in right_cols:
            alb, h_map = wall_alb.copy(), wall_h.copy()
            side = "L" if t_id in left_cols else "R"
            st = "cap" if t_id in (182, 186, 187, 192) else ("base" if t_id in (179, 180, 229, 232) else "shaft")
            _paint_seam_col(alb, h_map, side=side, style=st, bg_is_wall=True)
            return _ret_solid(alb, h_map)

        # H) 侧翼水平屋檐 & 转角壁缘 (169, 181, 183, 184, 185, 193, 216, 218, 228, 230, 231)
        if t_id in (183, 184, 185):
            alb, h_map = wall_alb.copy(), wall_h.copy()
            c.draw_block(alb, 0, 0, tile_size, px(24), trim_col * 0.98, top_hi=1.08, bot_sh=0.84)
            eave_ao = np.exp(-np.maximum(0.0, yy_g - 24.0 * sc) / (9.0 * sc)) * (yy_g >= 24.0 * sc) * 0.26
            alb *= (1.0 - eave_ao[:, :, None])
            return _ret_solid(alb, h_map)

        alb, h_map = c.paint_quoined_wall(
            wall_alb, wall_h,
            left=(t_id in (169, 181)),
            right=(t_id in (216, 228, 239)),
            plinth=(t_id in (193, 230, 231, 239)),
        )
        if t_id in (169, 216):
            c.draw_block(alb, 0, 0, tile_size, px(24), trim_col * 0.96)
        return _ret_solid(alb, h_map)


def paint_set1_architecture(
    t_id: int,
    tile_idx16: np.ndarray,
    outer_bg: np.ndarray,
    outer_sand: np.ndarray,
    outer_grass: np.ndarray,
    stone_ref: np.ndarray,
    grass_ref: np.ndarray,
    tile_size: int = 128,
    stone_tile: np.ndarray | None = None,
    grass_tile: np.ndarray | None = None,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray] | None:
    """Set 1（伦敦 / 阿姆斯特丹 / 安特卫普等 15 个北欧港口）128×128 手绘红砖山墙、石板尖屋顶、条纹集市篷、圆柱城堡塔楼与双层大门重绘。"""
    skip_tids = (
        {40, 100, 101, 102, 112, 113, 114, 115, 116, 123, 124, 125, 126, 127, 128, 135, 136, 137, 138, 139, 140, 147, 148, 149, 150, 151, 152, 159, 160, 161, 162, 163, 164}
        | {105, 106, 107, 117, 118, 119, 129, 130, 131, 141, 142, 143, 153, 154, 155, 165, 166, 167}
        | {103, 104, 111}
        | {85, 86, 94, 95, 96, 97, 98, 108, 109, 230}
    )
    if t_id in skip_tids or t_id < 17 or (29 <= t_id <= 52 and t_id not in (30, 38, 44)):
        return None

    brick_col = np.array([154.0, 96.0, 74.0], dtype=np.float32)
    brick_mortar = np.array([98.0, 62.0, 48.0], dtype=np.float32)
    slate_col = np.array([62.0, 82.0, 104.0], dtype=np.float32)
    slate_shd = np.array([34.0, 46.0, 60.0], dtype=np.float32)
    keep_col = np.array([154.0, 144.0, 132.0], dtype=np.float32)
    keep_mortar = np.array([96.0, 88.0, 78.0], dtype=np.float32)
    trim_col = np.array([208.0, 198.0, 178.0], dtype=np.float32)
    trim_shd = np.array([142.0, 132.0, 116.0], dtype=np.float32)
    trim_dark = np.array([78.0, 70.0, 60.0], dtype=np.float32)
    oak_col = np.array([118.0, 78.0, 44.0], dtype=np.float32)

    c = _ArchCtx(tile_size, outer_bg, outer_grass, stone_ref, grass_ref, trim_col, trim_shd, trim_dark, stone_tile=stone_tile, grass_tile=grass_tile)
    px, sc, xx_g, yy_g = c.px, c.sc, c.xx_g, c.yy_g
    wall_alb, wall_h = _make_ashlar_tile(tile_size, brick_col, brick_mortar, seed=11)
    keep_alb, keep_h = _make_ashlar_tile(tile_size, keep_col, keep_mortar, seed=12)

    def _ret_solid(alb_arr, h_arr, ev_val=0.85):
        return alb_arr, h_arr, c.em_map, np.full((tile_size, tile_size), ev_val, dtype=np.float32), np.where(c.em_map > 0.25, 0.78, 0.24).astype(np.float32)

    # 0) 广场阈值落影 (17, 25, 26)、城堡外弯草坪基角 (20) 与码头水岸角 (38, 44)
    if t_id == 20:
        # 城堡圆塔右下角弧形基座 (左上角椭圆孤线平滑衔接 grass_canvas，绝不在右缘截断)
        r_pl = np.hypot(xx_g / (118.0 * sc), yy_g / (92.0 * sc))
        sm = np.clip((1.0 - r_pl) / 0.045 + 0.5, 0.0, 1.0)
        alb_b = keep_alb.copy()
        c.draw_block(alb_b, 0, 0, tile_size, px(30), trim_col * 0.94)
        alb_o = c.grass_canvas() * (1.0 - sm[:, :, None]) + alb_b * sm[:, :, None]
        return alb_o.astype(np.float32), np.where(r_pl < 1.0, 0.56, 0.0).astype(np.float32), c.em_map, np.where(sm > 0.45, 0.45, 0.0).astype(np.float32), np.where(sm > 0.45, 0.17, 0.05).astype(np.float32)

    if t_id in (38, 44):
        alb, h_map, ev, sp = paint_quay_water_tile("corner_bl_water" if t_id == 38 else "quay_top_water", c.stone_canvas(), keep_col, keep_mortar, trim_col, tile_size=tile_size)
        return alb, h_map, c.em_map, ev, sp

    if t_id in (17, 25, 26):
        alb = c.stone_canvas()
        portal_ao = np.exp(-yy_g / (16.0 * sc)) * 0.26
        alb *= (1.0 - portal_ao[:, :, None])
        return alb, np.zeros((tile_size, tile_size), dtype=np.float32), c.em_map, np.zeros((tile_size, tile_size), dtype=np.float32), np.full((tile_size, tile_size), 0.17, dtype=np.float32)

    # 1) 石板屋顶、虎皮屋顶山墙窗与屋檐 (55..57, 63..65, 70..72, 78..80, 83, 93)
    if t_id in (55, 56, 57, 63, 64, 65, 70, 71, 72, 83, 93):
        alb, h_map = c.paint_roof_frame(
            slate_col, slate_shd, seed=13,
            left=(t_id in (55, 63, 70)), right=(t_id in (57, 65, 72)),
            top=(t_id in (55, 56, 57)), bottom=(t_id in (70, 71, 72)),
        )
        if t_id in (83, 93):
            c.draw_block(alb, px(24), px(20) if t_id == 83 else 0, px(104), tile_size if t_id == 83 else px(108), trim_col * 0.96)
            win_y0 = px(38) if t_id == 83 else px(12)
            win_y1 = tile_size - px(8) if t_id == 83 else px(92)
            alb[win_y0:win_y1, px(40):px(88)] = np.array([48.0, 108.0, 178.0], dtype=np.float32)
            c.em_map[win_y0:win_y1, px(40):px(88)] = 0.72
            h_map[px(18):, px(24):px(104)] = 0.86
        alb, h_map, ev, sp = c.composite_ground(alb, h_map, ground_spec=0.17)
        return alb, h_map, c.em_map, ev, sp

    if t_id in (78, 79, 80):
        alb, h_map = c.paint_eave_band(wall_alb, wall_h, slate_col, slate_shd, seed=13, left_quoin=(t_id == 78), right_quoin=(t_id == 80))
        return _ret_solid(alb, h_map)

    # 2) 红砖房屋立面、壁饰(84)、蓝白条纹集市篷(156..158 + 168..170)、双层拱门与橡木门
    if t_id == 84:
        alb, h_map = wall_alb.copy(), wall_h.copy()
        c.draw_block(alb, px(14), px(12), tile_size - px(14), tile_size - px(12), trim_col * 0.96)
        c.draw_block(alb, px(54), px(20), px(74), tile_size - px(20), np.array([154.0, 52.0, 44.0], dtype=np.float32))
        c.draw_block(alb, px(34), px(42), px(94), px(62), np.array([154.0, 52.0, 44.0], dtype=np.float32))
        h_map[px(12):tile_size - px(12), px(14):tile_size - px(14)] = 0.82
        return _ret_solid(alb, h_map)

    if t_id in (77, 81, 91, 87, 88, 89, 99):
        alb, h_map = c.paint_quoined_wall(wall_alb, wall_h, left=(t_id in (77, 87)), right=(t_id in (81, 89)), plinth=(t_id in (87, 88, 89)))
        if t_id == 99:
            c.draw_block(alb, 0, px(44), tile_size, px(76), trim_col * 0.96)
        alb, h_map, ev, sp = c.composite_ground(alb, h_map, ground_spec=0.17)
        return alb, h_map, c.em_map, ev, sp

    if t_id in (82, 92, 90):
        alb, h_map = c.paint_twin_windows(wall_alb, wall_h, style="blue" if t_id in (82, 90) else "shutter")
        return _ret_solid(alb, h_map)

    if t_id in (156, 157, 158):
        # 156/157/158 在原版中是石砌天窗连拱廊 (156/158 亦用于教堂与造船厂大门拱顶)
        if t_id == 157:
            alb, h_map = c.paint_arch_span(wall_alb, wall_h, r_in_px=84.0, r_out_px=114.0, fill_style="fanlight")
        else:
            alb, h_map = c.paint_arch_half(
                wall_alb, wall_h, is_left=(t_id == 156), r_in_px=84.0, r_out_px=114.0,
                horseshoe=False, fill_style="fanlight",
            )
        return _ret_solid(alb, h_map)

    if t_id in (168, 169, 170):
        # 168/169/170 与 1993 原版一致，是石砌天窗拱顶下的蓝白/青灰条纹扇贝遮阳布篷
        role = "left" if t_id == 168 else ("right" if t_id == 170 else "mid")
        alb, h_map = c.paint_awning(
            wall_alb, wall_h, role=role,
            stripe_a=np.array([226.0, 224.0, 218.0], dtype=np.float32),
            stripe_b=np.array([104.0, 120.0, 152.0], dtype=np.float32),
            under_col=np.array([44.0, 36.0, 34.0], dtype=np.float32),
        )
        return _ret_solid(alb, h_map)

    if t_id in (61, 62, 68, 69):
        is_l = t_id in (61, 68)
        alb, h_map = c.paint_door_leaf(wall_alb, is_left=is_l, wood_col=oak_col, is_arched_top=False, brass_ring=True, tier="upper")
        if t_id in (68, 69):
            dx0, dx1 = (px(44), tile_size - px(14)) if is_l else (px(14), tile_size - px(44))
            alb[px(14):px(94), dx0:dx1] = np.array([186.0, 142.0, 74.0], dtype=np.float32)
            c.em_map[px(14):px(94), dx0:dx1] = 0.80
        return _ret_solid(alb, h_map)

    if t_id in (23, 24, 28, 30, 66, 67, 76, 22, 27):
        if t_id in (24, 28):
            return c.paint_door_leaf_lower(wall_alb, is_left=(t_id == 24), wood_col=oak_col, plinth=True, ground_spec=0.17)
        if t_id in (30, 66, 67):
            # 66/30/67 位于灰色城堡石墙拱门 (180..182) 下方，两侧墙体必须使用灰石 keep_alb
            side = "left" if t_id == 66 else ("right" if t_id == 67 else "mid")
            alb, h_map = c.paint_shaded_bay(keep_alb, side=side, wood_col=oak_col)
            return _ret_solid(alb, h_map, ev_val=0.45)
        alb = c.stone_canvas()
        if t_id in (23, 76):
            portal_ao = np.exp(-yy_g / (14.0 * sc)) * 0.30
            alb *= (1.0 - portal_ao[:, :, None])
            h_map = np.zeros((tile_size, tile_size), dtype=np.float32)
            ev = np.zeros((tile_size, tile_size), dtype=np.float32)
            if t_id == 23:
                c.draw_block(alb, 0, 0, px(28), tile_size, trim_col * 0.96)
                h_map[:, :px(28)], ev[:, :px(28)] = 0.82, 0.85
            elif t_id == 76:
                c.draw_block(alb, tile_size - px(28), 0, tile_size, tile_size, trim_col * 0.94)
                h_map[:, tile_size - px(28):], ev[:, tile_size - px(28):] = 0.82, 0.85
            alb = c.box_ao(alb, h_map > 0.5, rad=4.0, strength=0.22)
            sp = np.where(ev > 0.4, 0.24, 0.17).astype(np.float32)
            return alb, h_map, c.em_map, ev, sp
        h_map = np.zeros((tile_size, tile_size), dtype=np.float32)
        ev = np.zeros((tile_size, tile_size), dtype=np.float32)
        jx0, jx1 = (0, px(26)) if t_id == 22 else (tile_size - px(26), tile_size)
        c.draw_block(alb, jx0, 0, jx1, tile_size, trim_col * 0.95)
        h_map[:, jx0:jx1], ev[:, jx0:jx1] = 0.42, 0.28
        sp = np.where(ev > 0.2, 0.24, 0.17).astype(np.float32)
        return alb, h_map, c.em_map, ev, sp

    # 3) 教堂尖顶十字架 (53) & 八角黑绿石板穹顶 (120..122, 132..134, 144..146) & 沿岸石砌防波堤护墙 (58..60, 73..75 与 tile 14 石墙无缝统一)
    if t_id in (58, 59, 60, 73, 74, 75):
        alb, h_map = keep_alb.copy(), keep_h.copy()
        if t_id in (58, 59, 60):
            c.draw_block(alb, 0, 0, tile_size, px(34), trim_col * 0.96, top_hi=1.10, bot_sh=0.84)
        else:
            c.draw_block(alb, 0, tile_size - px(28), tile_size, tile_size, trim_col * 0.94, top_hi=1.08, bot_sh=0.82)
        alb, h_map, ev, sp = c.composite_ground(alb, h_map, ground_spec=0.17)
        return alb, h_map, c.em_map, ev, sp

    if t_id == 53:
        alb_c = c.stone_canvas()
        c.draw_block(alb_c, px(36), tile_size - px(22), px(92), tile_size, trim_col)
        c.draw_block(alb_c, px(55), px(8), px(73), tile_size - px(10), trim_col * 1.04)
        c.draw_block(alb_c, px(28), px(36), px(100), px(54), trim_col * 1.04)
        cross_mask = ((xx_g >= px(54)) & (xx_g <= px(74)) & (yy_g >= px(7))) | ((xx_g >= px(27)) & (xx_g <= px(101)) & (yy_g >= px(35)) & (yy_g <= px(55))) | ((xx_g >= px(35)) & (xx_g <= px(93)) & (yy_g >= tile_size - px(23)))
        alb_out, h_out, ev, sp = c.composite_ground(alb_c, np.full((tile_size, tile_size), 0.78, dtype=np.float32), smooth_mask_big=gaussian_filter(cross_mask.astype(np.float32), sigma=1.1 * sc), ground_spec=0.17)
        return alb_out, h_out, c.em_map, ev, sp

    if t_id in (120, 121, 122, 132, 133, 134, 144, 145, 146):
        alb, h_map = _make_shingle_tile(tile_size, np.array([42.0, 92.0, 88.0], dtype=np.float32), np.array([22.0, 54.0, 56.0], dtype=np.float32), seed=16)
        cm = 0 if t_id in (120, 132, 144) else (1 if t_id in (121, 133, 145) else 2)
        alb = np.clip(alb * (1.12 if cm == 0 else (0.98 if cm == 1 else 0.78)), 16.0, 236.0)
        sd = None
        if t_id == 120:
            sd = np.clip((yy_g - (128.0 * sc - (xx_g / tile_size) * 92.0 * sc)) / (2.2 * sc) + 0.5, 0.0, 1.0)
        elif t_id == 121:
            sd = np.clip((yy_g - (4.0 * sc + np.abs(xx_g - 64.0 * sc) * 0.52)) / (2.2 * sc) + 0.5, 0.0, 1.0)
        elif t_id == 122:
            sd = np.clip((yy_g - (36.0 * sc + (xx_g / tile_size) * 92.0 * sc)) / (2.2 * sc) + 0.5, 0.0, 1.0)
        alb, h_map, ev, sp = c.composite_ground(alb, h_map, smooth_mask_big=sd, ground_spec=0.17)
        return alb, h_map, c.em_map, ev, sp

    # 4) 北方花岗岩与米砂岩圆柱塔楼城堡群 (171..239)
    if t_id >= 171:
        if t_id in (178, 179, 180, 181, 182):
            # 178/179 为 2 列对称城堡大门拱顶 (上方接 68/69 木门组成两层门!), 180/181/182 为 3 列主堡大门拱顶
            if t_id in (178, 179):
                alb, h_map = c.paint_arch_half(
                    keep_alb, keep_h, is_left=(t_id == 178), r_in_px=96.0, r_out_px=126.0,
                    horseshoe=False, fill_style="door_top", wood_col=oak_col,
                )
                return _ret_solid(alb, h_map)
            if t_id == 181:
                alb, h_map = c.paint_arch_span(keep_alb, keep_h, r_in_px=84.0, r_out_px=114.0, fill_style="fanlight")
                return _ret_solid(alb, h_map)
            alb, h_map = c.paint_arch_half(keep_alb, keep_h, is_left=(t_id == 180), r_in_px=84.0, r_out_px=114.0, horseshoe=False, fill_style="fanlight")
            return _ret_solid(alb, h_map)

        if t_id == 216:
            # 城堡十字圣徽石刻浮雕
            alb, h_map = keep_alb.copy(), keep_h.copy()
            c.draw_block(alb, px(14), px(12), tile_size - px(14), tile_size - px(12), trim_col * 0.94)
            c.draw_block(alb, px(54), px(20), px(74), tile_size - px(20), np.array([154.0, 52.0, 44.0], dtype=np.float32))
            c.draw_block(alb, px(34), px(42), px(94), px(62), np.array([154.0, 52.0, 44.0], dtype=np.float32))
            h_map[px(12):tile_size - px(12), px(14):tile_size - px(14)] = 0.82
            return _ret_solid(alb, h_map)

        if t_id in (205, 217):
            alb, h_map = c.paint_twin_windows(keep_alb, keep_h, style="pointed_blue")
            return _ret_solid(alb, h_map)

        if t_id in (186, 187):
            # 城堡哥特彩绘蓝玻璃拱窗（186 为顶部石拱窗，187 为下部石柱长窗）
            alb, h_map = keep_alb.copy(), keep_h.copy()
            c.draw_block(alb, px(26), px(10) if t_id == 186 else 0, px(102), tile_size if t_id == 186 else px(112), trim_col * 0.94, top_hi=1.10, bot_sh=0.84)
            cx_w, cy_w = 64.0 * sc, 64.0 * sc if t_id == 186 else 0.0
            in_gl = ((np.abs(xx_g - cx_w) <= 22.0 * sc) & (yy_g >= (62.0 * sc if t_id == 186 else 0.0)) & (yy_g <= (float(tile_size) if t_id == 186 else 92.0 * sc)))
            if t_id == 186:
                in_gl |= np.hypot((xx_g - cx_w) / (22.0 * sc), (yy_g - 62.0 * sc) / (34.0 * sc)) <= 1.0
            rad_g = np.clip(1.0 - np.abs(xx_g - cx_w) / (26.0 * sc), 0.0, 1.0)
            gl_rgb = np.array([28.0, 82.0, 168.0], dtype=np.float32)[None, None, :] * (1.0 - rad_g[:, :, None] * 0.5) + np.array([104.0, 188.0, 246.0], dtype=np.float32)[None, None, :] * (rad_g[:, :, None] * 0.5)
            alb[in_gl] = gl_rgb[in_gl]
            mull = in_gl & ((np.abs(xx_g - cx_w) < 2.2 * sc) | ((yy_g % (32.0 * sc)) < 2.2 * sc))
            alb[mull] = trim_dark * 0.92
            c.em_map[in_gl & ~mull] = 0.78
            h_map[in_gl] = 0.42
            return _ret_solid(alb, h_map)

        if t_id in (195, 196, 197, 198, 199, 200, 201):
            alb, h_map = _make_shingle_tile(tile_size, slate_col, slate_shd, seed=17)
            c.draw_block(alb, 0, 0, tile_size, px(22), trim_col * 0.96)
            if t_id == 195:
                c.draw_block(alb, 0, 0, px(22), tile_size, trim_col * 0.98)
            elif t_id == 201:
                c.draw_block(alb, tile_size - px(22), 0, tile_size, tile_size, trim_col * 0.92)
            return _ret_solid(alb, h_map)

        # 城堡圆塔 3D 圆柱砖墙明暗系 (184/190..194/206..209/211..214/219..225/231..235)
        cyl_cols = {
            191: (0.00, 0.25), 219: (0.00, 0.28), 231: (0.00, 0.28),
            220: (0.28, 0.55), 232: (0.28, 0.55),
            206: (0.55, 0.78), 221: (0.55, 0.78), 233: (0.55, 0.78),
            207: (0.78, 0.98), 208: (0.78, 0.98), 222: (0.78, 0.98), 234: (0.78, 0.98),
            209: (0.98, 1.22), 211: (0.98, 1.22), 223: (0.98, 1.22), 235: (0.98, 1.22),
            212: (1.22, 1.50), 224: (1.22, 1.50),
            194: (1.50, 1.80), 213: (1.50, 1.80), 225: (1.50, 1.80),
        }
        if t_id in cyl_cols or t_id == 184:
            alb, h_map = keep_alb.copy(), keep_h.copy()
            if t_id == 184:
                # 塔间深邃凹角阴影竖槽
                recess = xx_g < px(44)
                ao_g = np.exp(-np.maximum(0.0, xx_g - 18.0 * sc) / (16.0 * sc)) * 0.42
                alb = np.clip(alb * (1.0 - ao_g[:, :, None]) * np.where(recess[:, :, None], 0.74, 1.0), 18.0, 238.0)
                return _ret_solid(alb, h_map)
            t0, t1 = cyl_cols[t_id]
            ang_u = t0 + (xx_g / tile_size) * (t1 - t0)
            cyl = 0.72 + 0.34 * np.sin(np.clip(ang_u, 0.0, 1.8) * np.pi / 1.8)
            alb = np.clip(alb * cyl[:, :, None], 22.0, 238.0)
            if t_id in (206, 209, 212, 214, 223, 224):
                c.draw_block(alb, 0, px(10), tile_size, px(28), trim_col * 0.96)
            if t_id in (206, 209, 212, 214, 224, 232, 234):
                c.draw_block(alb, px(54), px(44), px(74), px(90), trim_col * 0.88)
                alb[px(48):px(86), px(59):px(69)] = np.array([34.0, 30.0, 28.0], dtype=np.float32)
            if t_id in (231, 232, 233, 234, 235):
                # 塔楼圆弧底部 plinth 基座直接衔接外圈草坪/石砖（消除底部锯齿阶）
                c.draw_block(alb, 0, tile_size - px(34), tile_size, tile_size - px(10), trim_col * 0.92, top_hi=1.08, bot_sh=0.82)
            alb, h_map, ev, sp = c.composite_ground(alb, h_map, ground_spec=0.17)
            return alb, h_map, c.em_map, ev, sp

        if t_id == 204:
            # 城堡斜角收肩砖墙 (平滑 45° 斜裁至 outer_bg，无锯齿城垛!)
            alb, h_map = keep_alb.copy(), keep_h.copy()
            diag = np.clip(((xx_g + yy_g) - 108.0 * sc) / (3.0 * sc) + 0.5, 0.0, 1.0)
            alb, h_map, ev, sp = c.composite_ground(alb, h_map, smooth_mask_big=diag, ground_spec=0.17)
            return alb, h_map, c.em_map, ev, sp

        if t_id in (210, 236, 237):
            # 真正的城堡顶部连续女墙垛口 (仅限于顶缘 210 / 236 / 237!)
            alb, h_map = keep_alb.copy(), keep_h.copy()
            c.draw_block(alb, 0, 0, tile_size, px(34), trim_col * 0.98)
            for mx in range(0, tile_size, px(32)):
                c.draw_block(alb, mx + px(4), px(12), mx + px(22), px(34), trim_shd * 0.90)
                c.draw_block(alb, mx + px(22), px(12), mx + px(32), px(34), trim_col)
            eave_ao = np.exp(-np.maximum(0.0, yy_g - 34.0 * sc) / (9.0 * sc)) * (yy_g >= 34.0 * sc) * 0.28
            alb *= (1.0 - eave_ao[:, :, None])
            alb, h_map, ev, sp = c.composite_ground(alb, h_map, ground_spec=0.17)
            return alb, h_map, c.em_map, ev, sp

        if t_id in (226, 227, 228, 229, 239):
            alb, h_map = c.paint_quoined_wall(keep_alb, keep_h, left=(t_id == 226), right=(t_id == 229), plinth=True)
            alb, h_map, ev, sp = c.composite_ground(alb, h_map, ground_spec=0.17)
            return alb, h_map, c.em_map, ev, sp

        alb, h_map = c.paint_quoined_wall(
            keep_alb, keep_h,
            left=(t_id in (188, 207, 218)), right=(t_id in (215, 238)),
            plinth=False,
        )
        alb, h_map, ev, sp = c.composite_ground(alb, h_map, ground_spec=0.17)
        return alb, h_map, c.em_map, ev, sp

    return None


def paint_set4_architecture(
    t_id: int,
    tile_idx16: np.ndarray,
    outer_bg: np.ndarray,
    outer_sand: np.ndarray,
    outer_grass: np.ndarray,
    stone_ref: np.ndarray,
    grass_ref: np.ndarray,
    tile_size: int = 128,
    stone_tile: np.ndarray | None = None,
    grass_tile: np.ndarray | None = None,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray] | None:
    """Set 4（泉州 / 长安 / 杭州等中国港口）128×128 手绘琉璃瓦飞檐、朱漆楹柱雕花门窗、青灰城墙与官衙宫殿重绘。"""
    skip_tids = (
        {82, 170, 171}
        | {126, 127, 128, 135, 136, 137, 138, 139, 144, 145, 146, 147, 148, 153, 154, 155, 156, 157, 162, 163, 164, 165, 166}
        | {80, 81, 91, 98, 110, 115, 179, 191, 203, 215, 227, 230, 239}
    )
    if t_id in skip_tids or t_id < 36 or (48 <= t_id <= 71):
        return None

    jade_roof = np.array([38.0, 112.0, 108.0], dtype=np.float32)
    jade_shd = np.array([22.0, 66.0, 68.0], dtype=np.float32)
    indigo_roof = np.array([56.0, 74.0, 98.0], dtype=np.float32)
    indigo_shd = np.array([32.0, 44.0, 60.0], dtype=np.float32)
    crimson = np.array([154.0, 56.0, 46.0], dtype=np.float32)
    crimson_dk = np.array([98.0, 32.0, 26.0], dtype=np.float32)
    brick_wall = np.array([186.0, 168.0, 142.0], dtype=np.float32)
    brick_mortar = np.array([124.0, 110.0, 92.0], dtype=np.float32)
    city_wall = np.array([170.0, 160.0, 136.0], dtype=np.float32)
    city_mortar = np.array([112.0, 104.0, 88.0], dtype=np.float32)
    trim_col = np.array([208.0, 198.0, 180.0], dtype=np.float32)
    trim_shd = np.array([144.0, 134.0, 118.0], dtype=np.float32)
    trim_dark = np.array([80.0, 72.0, 62.0], dtype=np.float32)
    gold_orn = np.array([222.0, 182.0, 86.0], dtype=np.float32)
    wood_mahog = np.array([112.0, 64.0, 42.0], dtype=np.float32)

    c = _ArchCtx(tile_size, outer_bg, outer_grass, stone_ref, grass_ref, trim_col, trim_shd, trim_dark, stone_tile=stone_tile, grass_tile=grass_tile)
    px, sc, xx_g, yy_g = c.px, c.sc, c.xx_g, c.yy_g
    wall_alb, wall_h = _make_ashlar_tile(tile_size, brick_wall, brick_mortar, seed=41)
    city_alb, city_h = _make_ashlar_tile(tile_size, city_wall, city_mortar, seed=47)
    red_wood = _make_oak_wood_grain(tile_size, crimson, seed=42)
    mahog_wood = _make_oak_wood_grain(tile_size, wood_mahog, seed=43)

    def _ret_solid(alb_arr, h_arr, ev_val=0.85):
        return alb_arr, h_arr, c.em_map, np.full((tile_size, tile_size), ev_val, dtype=np.float32), np.where(c.em_map > 0.25, 0.78, 0.24).astype(np.float32)

    horse_s4 = {
        122: (0, 0), 123: (0, 1), 124: (0, 2),
        131: (1, 0), 132: (1, 1), 133: (1, 2),
        140: (2, 0), 141: (2, 1), 142: (2, 2),
    }
    if t_id in horse_s4:
        pr_h, pc_h = horse_s4[t_id]
        alb, h_map, ev, sp = paint_horse_or_cart("horse", pr_h, pc_h, c.stone_canvas(), tile_size=tile_size)
        return alb, h_map, c.em_map, ev, sp
    cart_s4 = {150: (0, 0), 151: (0, 1), 168: (0, 2), 159: (1, 0), 160: (1, 1), 169: (1, 2)}
    if t_id in cart_s4:
        pr_c, pc_c = cart_s4[t_id]
        alb, h_map, ev, sp = paint_horse_or_cart("cart", pr_c, pc_c, c.stone_canvas(), tile_size=tile_size)
        return alb, h_map, c.em_map, ev, sp

    # 1) 石阶台基与门口台阶 (36..47) & 滨水青石驳岸/宫苑石栏 (119..121, 128..130, 149, 158, 167)
    if t_id == 41:
        # 41 长安城门左侧草坪与石阶斜接过渡（与右侧 178 严格对称）
        alb = c.grass_canvas()
        s_m = np.clip((38.0 * sc - ((float(tile_size) - xx_g) + yy_g)) / (3.0 * sc) + 0.5, 0.0, 1.0)
        alb = alb * (1.0 - s_m[:, :, None]) + c.stone_canvas() * s_m[:, :, None]
        return alb, np.zeros((tile_size, tile_size), dtype=np.float32), c.em_map, np.zeros((tile_size, tile_size), dtype=np.float32), np.where(s_m > 0.5, 0.17, 0.05).astype(np.float32)

    if t_id == 36:
        alb = c.stone_canvas()
        stair_ao = np.exp(-yy_g / (16.0 * sc)) * 0.24
        alb *= (1.0 - stair_ao[:, :, None])
        return alb, np.zeros((tile_size, tile_size), dtype=np.float32), c.em_map, np.zeros((tile_size, tile_size), dtype=np.float32), np.full((tile_size, tile_size), 0.17, dtype=np.float32)

    if t_id in (37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47):
        # 中式商铺/官衙统一阶石挑台走廊 (全部台基 37..47 统一温暖青石台阶与平滑沙石街面衔接，无半截横条或突兀灰块！)
        sand_floor = np.array([186.0, 162.0, 122.0], dtype=np.float32)
        alb = np.broadcast_to(sand_floor[None, None, :], (tile_size, tile_size, 3)).astype(np.float32).copy()
        rng_f = np.random.default_rng(400 + t_id)
        alb = np.clip(alb + rng_f.normal(0.0, 2.2, (tile_size, tile_size, 1)).astype(np.float32), 20.0, 238.0)
        h_map = np.zeros((tile_size, tile_size), dtype=np.float32)
        ev = np.zeros((tile_size, tile_size), dtype=np.float32)
        if t_id != 42:
            # 统一挑台踏面 (0..72) + 双级柔和石阶 (72..98)
            c.draw_block(alb, 0, 0, tile_size, px(72), np.array([196.0, 178.0, 146.0], dtype=np.float32), top_hi=1.06, bot_sh=0.88)
            c.draw_block(alb, 0, 0, tile_size, px(16), trim_shd * 0.88)
            c.draw_block(alb, 0, px(70), tile_size, px(84), trim_col * 0.96, top_hi=1.10, bot_sh=0.80)
            c.draw_block(alb, 0, px(84), tile_size, px(98), trim_col * 0.88, top_hi=1.08, bot_sh=0.78)
            if t_id == 37:
                c.draw_block(alb, 0, 0, px(24), px(88), crimson * 0.85)
            elif t_id in (43, 47):
                c.draw_block(alb, tile_size - px(24), 0, tile_size, px(88), crimson * 0.85)
            h_map[:px(98), :], ev[:px(98), :] = 0.42, 0.14
            step_ao = np.exp(-np.maximum(0.0, yy_g - 98.0 * sc) / (10.0 * sc)) * (yy_g >= 98.0 * sc) * 0.24
            alb *= (1.0 - step_ao[:, :, None])
        return alb, h_map, c.em_map, ev, np.full((tile_size, tile_size), 0.14, dtype=np.float32)

    if t_id in (119, 120, 121, 128, 129, 130, 149, 158, 167):
        is_step = t_id in (149, 158, 167)
        s_alb, s_h = (city_alb.copy(), city_h.copy()) if is_step else _make_ashlar_tile(tile_size, np.array([138.0, 142.0, 148.0], dtype=np.float32), np.array([86.0, 88.0, 94.0], dtype=np.float32), seed=44, dark_mode=True)
        if t_id in (119, 120, 121):
            c.draw_block(s_alb, 0, 0, tile_size, px(30), trim_col * 0.96)
        elif is_step:
            for sy in range(px(8), tile_size, px(32)):
                c.draw_block(s_alb, 0, sy, tile_size, min(tile_size, sy + px(24)), trim_col * 0.96, top_hi=1.08, bot_sh=0.84)
        alb, h_map, ev, sp = c.composite_ground(s_alb, s_h, ground_spec=0.17)
        return alb, h_map, c.em_map, ev, sp

    # 2) 中式商铺/民居琉璃瓦筒屋顶 (72/83/92 靛青瓦; 73/84/93 翠玉琉璃瓦)
    if t_id in (72, 83, 92, 73, 84, 93):
        is_jade = t_id in (73, 84, 93)
        rc, rs = (jade_roof, jade_shd) if is_jade else (indigo_roof, indigo_shd)
        alb, h_map = _make_shingle_tile(tile_size, rc, rs, seed=45 if is_jade else 46)
        rib = 0.88 + 0.22 * np.cos(xx_g * (2.0 * np.pi / (18.0 * sc)))
        alb = np.clip(alb * rib[:, :, None], 16.0, 238.0)
        if t_id in (72, 73):
            c.draw_block(alb, 0, 0, tile_size, px(20), trim_col * 0.96)
        elif t_id in (92, 93):
            c.draw_block(alb, 0, tile_size - px(24), tile_size, tile_size, gold_orn * 0.88, top_hi=1.08, bot_sh=0.76)
            alb[tile_size - px(6):, :] *= 0.65
        alb, h_map, ev, sp = c.composite_ground(alb, h_map, ground_spec=0.17)
        return alb, h_map, c.em_map, ev, sp

    # 3) 中式二楼雕花木窗（含78/79月洞花窗）、朱漆飞檐托梁
    if t_id in (99, 100, 101, 102, 74, 75, 76, 77, 78, 79):
        alb, h_map = wall_alb.copy(), wall_h.copy()
        c.draw_block(alb, 0, 0, tile_size, px(18), crimson * 0.96, top_hi=1.08, bot_sh=0.80)
        eave_ao = np.exp(-np.maximum(0.0, yy_g - 18.0 * sc) / (9.0 * sc)) * (yy_g >= 18.0 * sc) * 0.34
        alb *= (1.0 - eave_ao[:, :, None])
        if t_id in (99, 100, 101, 102):
            px0, px1 = (0, px(24)) if t_id in (99, 101) else (tile_size - px(24), tile_size)
            alb[:, px0:px1] = red_wood[:, px0:px1]
            c.draw_block(alb, px(30), px(26), tile_size - px(30), px(106), crimson_dk)
            alb[px(34):px(98), px(38):tile_size - px(38)] = np.array([224.0, 198.0, 142.0], dtype=np.float32)
            c.em_map[px(34):px(98), px(38):tile_size - px(38)] = 0.56
        elif t_id in (78, 79):
            # 精美圆形团寿雕花和纸木窗
            c.draw_block(alb, px(10), px(24), tile_size - px(10), px(112), crimson_dk)
            alb[px(30):px(106), px(16):tile_size - px(16)] = np.array([232.0, 210.0, 158.0], dtype=np.float32)
            d_c = np.hypot(xx_g - 64.0 * sc, yy_g - 68.0 * sc)
            med = (d_c >= 24.0 * sc) & (d_c <= 31.0 * sc)
            cross_w = (np.abs(xx_g - 64.0 * sc) < px(3)) | (np.abs(yy_g - 68.0 * sc) < px(3))
            alb[med | (cross_w & (d_c <= 31.0 * sc))] = wood_mahog
            c.em_map[d_c < 24.0 * sc] = 0.72
        else:
            is_lit = t_id in (74, 75)
            c.draw_block(alb, px(8), px(22), tile_size - px(8), px(112), crimson_dk)
            inner = mahog_wood[px(30):px(104), px(16):tile_size - px(16)]
            if is_lit:
                alb[px(30):px(104), px(16):tile_size - px(16)] = np.array([228.0, 202.0, 144.0], dtype=np.float32)
                for gx in range(px(32), tile_size - px(24), px(20)):
                    alb[px(30):px(104), gx:gx + px(4)] = wood_mahog
                for gy in range(px(46), px(96), px(22)):
                    alb[gy:gy + px(4), px(16):tile_size - px(16)] = wood_mahog
                c.em_map[px(30):px(104), px(16):tile_size - px(16)] = 0.68
            else:
                alb[px(30):px(104), px(16):tile_size - px(16)] = inner
        return _ret_solid(alb, h_map)

    if t_id in (85, 86, 87, 88, 89, 90, 111, 112, 113, 114):
        alb, h_map = wall_alb.copy(), wall_h.copy()
        c.draw_block(alb, 0, px(8), tile_size, px(36), crimson, top_hi=1.08, bot_sh=0.80)
        for bx in range(px(8), tile_size, px(32)):
            c.draw_block(alb, bx, px(12), bx + px(16), px(30), gold_orn * 0.90)
        beam_ao = np.exp(-np.maximum(0.0, yy_g - 36.0 * sc) / (10.0 * sc)) * (yy_g >= 36.0 * sc) * 0.32
        alb *= (1.0 - beam_ao[:, :, None])
        return _ret_solid(alb, h_map)

    # 4) 底层朱漆楹柱廊、木柜店门与雕花木窗商铺立面 (94..97, 103..109, 116..118 -> 108 为闭窗货柜而非黑洞！)
    if t_id in (94, 95, 96, 97, 103, 104, 105, 106, 107, 108, 109, 116, 117, 118):
        if t_id in (105, 106):
            alb, h_map = c.paint_door_leaf(wall_alb, is_left=(t_id == 105), wood_col=crimson, is_arched_top=False, brass_ring=True)
            return _ret_solid(alb, h_map)
        if t_id == 109:
            alb = np.full((tile_size, tile_size, 3), 42.0, dtype=np.float32)
            tun_shade = np.clip(0.92 + (yy_g / tile_size) * 0.24, 0.85, 1.18)
            alb *= tun_shade[:, :, None]
            return _ret_solid(np.clip(alb, 36.0, 64.0).astype(np.float32), np.full((tile_size, tile_size), 0.35, dtype=np.float32), ev_val=0.40)
        if t_id == 107:
            alb, h_map = c.paint_shaded_bay(wall_alb, side="left", wood_col=crimson)
            return _ret_solid(alb, h_map, ev_val=0.45)
        alb = wall_alb.copy()
        alb[:, :] = np.clip(brick_wall * 0.92, 20.0, 235.0)
        if t_id == 108:
            # 108 商铺雕花格子窗 + 木柜台裙墙 (对照原版泉州码头左跨木窗，彻底消除门旁黑洞！)
            c.draw_block(alb, px(12), px(18), tile_size - px(12), px(64), crimson_dk)
            alb[px(24):px(58), px(20):tile_size - px(20)] = np.array([224.0, 198.0, 144.0], dtype=np.float32)
            for gx in range(px(34), tile_size - px(24), px(20)):
                alb[px(24):px(58), gx:gx + px(4)] = wood_mahog
            c.em_map[px(24):px(58), px(20):tile_size - px(20)] = 0.56
        alb[px(68):, :] = mahog_wood[px(68):, :]
        if t_id in (103, 96):
            alb[:, :px(26)] = red_wood[:, :px(26)]
        if t_id in (104, 97):
            alb[:, tile_size - px(26):] = red_wood[:, tile_size - px(26):]
        c.draw_block(alb, 0, tile_size - px(18), tile_size, tile_size, trim_col * 0.94)
        return _ret_solid(alb, wall_h)

    # 5) 明代官衙/王宫群落、青灰砖城墙、御苑深翠草坪与占卜牌匾 (172..238)
    if t_id >= 172:
        if t_id == 190:
            # 宫苑深绿草坪，与外围自然植被统一
            alb = np.broadcast_to(grass_ref[None, None, :], (tile_size, tile_size, 3)).astype(np.float32).copy()
            return alb, np.zeros((tile_size, tile_size), dtype=np.float32), c.em_map, np.zeros((tile_size, tile_size), dtype=np.float32), np.full((tile_size, tile_size), 0.05, dtype=np.float32)

        if t_id == 238:
            # 中式占卜/卦象牌匾
            alb = city_alb.copy()
            c.draw_block(alb, px(24), px(18), tile_size - px(24), tile_size - px(18), np.array([34.0, 48.0, 74.0], dtype=np.float32))
            d_o = np.hypot(xx_g - 64.0 * sc, yy_g - 64.0 * sc)
            alb[d_o < 26.0 * sc] = gold_orn
            alb[d_o < 16.0 * sc] = np.array([228.0, 214.0, 176.0], dtype=np.float32)
            c.em_map[d_o < 26.0 * sc] = 0.55
            return _ret_solid(alb, city_h)

        if t_id in (188, 202, 213, 225, 226, 231, 236, 237):
            # 青灰砖城墙（忠实还原原版厚重灰石古城垣！）
            alb, h_map = city_alb.copy(), city_h.copy()
            if t_id == 188:
                r_alb, _ = _make_shingle_tile(tile_size, indigo_roof, indigo_shd, seed=48)
                alb[:px(36), :] = r_alb[:px(36), :]
                c.draw_block(alb, 0, px(32), tile_size, px(46), trim_col * 0.96)
            elif t_id in (202, 225):
                c.draw_block(alb, 0, 0, px(22), tile_size, trim_col * 0.94)
            elif t_id in (213, 226, 236):
                c.draw_block(alb, tile_size - px(22), 0, tile_size, tile_size, trim_col * 0.94)
            alb, h_map, ev, sp = c.composite_ground(alb, h_map, ground_spec=0.17)
            return alb, h_map, c.em_map, ev, sp

        if t_id == 178:
            # 178 官衙城门右侧御苑草坪与石板斜接过渡
            alb = c.grass_canvas()
            s_m = np.clip((38.0 * sc - (xx_g + yy_g)) / (3.0 * sc) + 0.5, 0.0, 1.0)
            alb = alb * (1.0 - s_m[:, :, None]) + c.stone_canvas() * s_m[:, :, None]
            return alb, np.zeros((tile_size, tile_size), dtype=np.float32), c.em_map, np.zeros((tile_size, tile_size), dtype=np.float32), np.where(s_m > 0.5, 0.17, 0.05).astype(np.float32)

        if t_id in (172, 173, 174, 175, 176, 177, 180, 181, 182, 183, 184, 185, 186, 187, 192, 193, 194, 195, 196, 197, 198, 199, 200, 204, 205, 206, 207, 208, 216, 217, 218, 219, 220):
            alb, h_map = _make_shingle_tile(tile_size, indigo_roof, indigo_shd, seed=49)
            rib = 0.88 + 0.22 * np.cos(xx_g * (2.0 * np.pi / (18.0 * sc)))
            alb = np.clip(alb * rib[:, :, None], 16.0, 238.0)
            sm_mask = None
            if t_id in (172, 180, 181, 182, 175, 185, 186, 187, 199):
                if t_id == 180:
                    edge_y = (118.0 - (xx_g / sc) * 0.72) * sc
                    sm_mask = np.clip((yy_g - edge_y) / (2.2 * sc) + 0.5, 0.0, 1.0)
                elif t_id in (181, 182):
                    edge_y = (42.0 - (xx_g / sc) * 0.30) * sc
                    sm_mask = np.clip((yy_g - edge_y) / (2.2 * sc) + 0.5, 0.0, 1.0)
                elif t_id == 172:
                    edge_y = (104.0 - (xx_g / sc) * 0.82) * sc
                    sm_mask = np.clip((yy_g - edge_y) / (2.2 * sc) + 0.5, 0.0, 1.0)
                elif t_id in (185, 186, 187, 175, 199):
                    # 泉州/长安王宫右翼三跨连续平滑飞檐斜脊 (185->186->187 严格跨越全宽对齐，199/175 右侧齐平收口！)
                    if t_id in (185, 186, 187):
                        pc_s = t_id - 185
                        gx_s = xx_g + float(pc_s * tile_size)
                        edge_y = 6.0 * sc + gx_s * 0.31
                        sm_mask = np.clip((yy_g - edge_y) / (2.2 * sc) + 0.5, 0.0, 1.0)
                    else:
                        sm_mask = np.clip((114.0 * sc - xx_g) / (2.2 * sc) + 0.5, 0.0, 1.0)
            elif t_id in (205, 206, 207):
                c.draw_block(alb, 0, 0, tile_size, px(22), gold_orn * 0.90)
            elif t_id in (200, 217, 218, 219, 220):
                c.draw_block(alb, 0, tile_size - px(22), tile_size, tile_size, gold_orn * 0.86)
            alb, h_map, ev, sp = c.composite_ground(alb, h_map, smooth_mask_big=sm_mask, ground_spec=0.17)
            return alb, h_map, c.em_map, ev, sp

        if t_id in (209, 210, 211, 212, 221, 222, 223, 224, 233, 234, 235, 236):
            if t_id in (233, 234, 235):
                # 长安城门最底排石拱门墩与阴翳石板门洞通道（左右对齐 221/223 门框，绝不出现浮空楼梯！）
                alb = c.stone_canvas()
                tun_ao = np.exp(-yy_g / (28.0 * sc)) * 0.42
                alb *= (1.0 - tun_ao[:, :, None])
                if t_id == 233:
                    alb[:, :px(36)] = city_alb[:, :px(36)]
                    c.draw_block(alb, px(24), 0, px(40), tile_size, trim_col * 0.94)
                elif t_id == 235:
                    alb[:, tile_size - px(36):] = city_alb[:, tile_size - px(36):]
                    c.draw_block(alb, tile_size - px(40), 0, tile_size - px(24), tile_size, trim_col * 0.94)
                h_map = np.where((xx_g < px(40)) if t_id == 233 else ((xx_g >= tile_size - px(40)) if t_id == 235 else np.zeros((tile_size, tile_size), dtype=bool)), 0.84, 0.08).astype(np.float32)
                ev = np.where(h_map > 0.5, 0.85, 0.0).astype(np.float32)
                return alb, h_map, c.em_map, ev, np.full((tile_size, tile_size), 0.17, dtype=np.float32)
            if t_id == 236:
                # 长安城门南北通道地面 (接 224 门洞向下直抵 11 石路)，左侧保留草坪路缘石
                alb = c.stone_canvas() * 0.80
                alb[:, :px(18)] = c.grass_canvas()[:, :px(18)]
                c.draw_block(alb, px(16), 0, px(34), tile_size, trim_col * 0.92)
                h_map = np.where((xx_g >= px(16)) & (xx_g < px(34)), 0.48, 0.0).astype(np.float32)
                return alb, h_map, c.em_map, np.zeros((tile_size, tile_size), dtype=np.float32), np.where(xx_g < px(16), 0.05, 0.17).astype(np.float32)
            if t_id in (212, 224):
                # 长安内城墙北门拱洞左半 (212 上拱 / 224 门柱+暗门洞，左右接 189/200 与 202)
                dark_tun = np.array([38.0, 34.0, 32.0], dtype=np.float32)
                alb = city_alb.copy()
                c.draw_block(alb, px(16), 0, px(36), tile_size, trim_col * 0.95)
                if t_id == 212:
                    c.draw_block(alb, 0, px(12), px(22), px(44), trim_col * 0.96)
                    in_a = (xx_g >= px(36)) & (yy_g >= px(54)) & (np.hypot((tile_size - xx_g) / (92.0 * sc), (tile_size - yy_g) / (74.0 * sc)) < 1.0)
                    in_r = (xx_g >= px(20)) & (~in_a) & (np.hypot((tile_size - xx_g) / (112.0 * sc), (tile_size - yy_g) / (94.0 * sc)) < 1.0) & (yy_g >= px(34))
                    alb[in_r] = trim_col * 0.98
                    alb[in_a] = dark_tun
                    h_map = np.where(in_a, 0.35, 0.85).astype(np.float32)
                else:
                    alb[:, px(36):] = dark_tun
                    h_map = np.where(xx_g >= px(36), 0.35, 0.85).astype(np.float32)
                return _ret_solid(alb, h_map)
            if t_id == 222:
                # 城墙正面中段石刻金徽匾额（用于城墙第12行）
                alb = city_alb.copy()
                c.draw_block(alb, px(26), px(24), tile_size - px(26), tile_size - px(24), trim_col * 0.94)
                alb[px(36):tile_size - px(36), px(38):tile_size - px(38)] = np.array([44.0, 56.0, 82.0], dtype=np.float32)
                d_m = np.hypot(xx_g - 64.0 * sc, yy_g - 64.0 * sc)
                alb[d_m < 14.0 * sc] = gold_orn
                return _ret_solid(alb, city_h)
            if t_id in (209, 210, 211):
                # 长安城楼顶部三联黑幽石拱洞（深邃门洞，不嵌小红格子门）
                dark_tun = np.array([42.0, 38.0, 36.0], dtype=np.float32)
                if t_id == 210:
                    alb = city_alb.copy()
                    in_ring = (yy_g >= 12.0 * sc) & (yy_g <= 42.0 * sc)
                    jx = xx_g / (22.0 * sc)
                    v_frac = jx % 1.0
                    alb[in_ring] = np.clip(trim_col * 1.04, 24.0, 240.0)
                    alb[in_ring & ((v_frac < 0.06) | (v_frac > 0.94) | (yy_g < 14.0 * sc) | (yy_g > 40.0 * sc))] = trim_col * 0.62
                    alb[px(42):, :] = dark_tun
                    return _ret_solid(alb, np.where(yy_g < px(42), 0.85, 0.35).astype(np.float32))
                alb, h_map = c.paint_arch_half(city_alb, city_h, is_left=(t_id == 209), r_in_px=86.0, r_out_px=116.0, horseshoe=False, fill_style="fanlight")
                in_inner = (np.hypot(xx_g - (tile_size if t_id == 209 else 0.0), yy_g - tile_size) < 86.0 * sc)
                alb[in_inner] = dark_tun
                return _ret_solid(alb, h_map)
            if t_id in (221, 223):
                # 城门中段石砌门框立柱 + 深邃幽暗门洞开口（与 209/211 与 233/235 垂直贯通）
                alb = np.full((tile_size, tile_size, 3), 42.0, dtype=np.float32)
                is_l = t_id == 221
                jx0, jx1 = (0, px(42)) if is_l else (tile_size - px(42), tile_size)
                alb[:, jx0:jx1] = city_alb[:, jx0:jx1]
                bx0, bx1 = (px(24), px(42)) if is_l else (tile_size - px(42), tile_size - px(24))
                c.draw_block(alb, bx0, 0, bx1, tile_size, trim_col * 0.95)
                h_map = np.where((xx_g >= jx0) & (xx_g <= jx1), 0.85, 0.35).astype(np.float32)
                return _ret_solid(alb, h_map)
            side = "mid"
            alb, h_map = c.paint_shaded_bay(city_alb, side=side, wood_col=crimson)
            return _ret_solid(alb, h_map, ev_val=0.45)

        alb = red_wood.copy()
        if t_id == 189:
            alb = wall_alb.copy()
            c.draw_block(alb, 0, px(12), tile_size, px(44), trim_col * 0.98)
            for bx in range(px(12), tile_size, px(32)):
                c.draw_block(alb, bx, px(54), bx + px(16), px(106), crimson)
        else:
            c.draw_block(alb, 0, 0, tile_size, px(24), gold_orn * 0.86)
            c.draw_block(alb, 0, tile_size - px(22), tile_size, tile_size, trim_col * 0.94)
        alb, h_map, ev, sp = c.composite_ground(alb, wall_h, ground_spec=0.17)
        return alb, h_map, c.em_map, ev, sp

    return None


def paint_set5_architecture(
    t_id: int,
    tile_idx16: np.ndarray,
    outer_bg: np.ndarray,
    outer_sand: np.ndarray,
    outer_grass: np.ndarray,
    stone_ref: np.ndarray,
    grass_ref: np.ndarray,
    tile_size: int = 128,
    stone_tile: np.ndarray | None = None,
    grass_tile: np.ndarray | None = None,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray] | None:
    """Set 5（堺 / 长崎日本港口）128×128 手绘和风玄瓦町屋、暖光障子移门、靛蓝家纹暖帘、石垣与天守城门重绘。"""
    horse_s5 = {
        124: (0, 0), 125: (0, 1), 126: (0, 2),
        132: (1, 0), 133: (1, 1), 134: (1, 2),
        141: (2, 0), 142: (2, 1), 143: (2, 2),
    }
    skip_tids = (
        {79, 152}
        | (set(range(124, 150)) - set(horse_s5))
        | set(range(153, 166))
        | {97, 116, 171, 196, 208}
        | {52}
    )
    if t_id in skip_tids or (t_id < 33 and t_id != 32) or t_id in (38, 39, 41) or (46 <= t_id <= 69 and t_id not in (53, 69)):
        return None

    kawara_col = np.array([58.0, 66.0, 82.0], dtype=np.float32)
    kawara_shd = np.array([32.0, 36.0, 48.0], dtype=np.float32)
    cedar_dk = np.array([76.0, 56.0, 42.0], dtype=np.float32)
    cedar_md = np.array([116.0, 84.0, 56.0], dtype=np.float32)
    shikkui = np.array([218.0, 212.0, 196.0], dtype=np.float32)
    shikkui_m = np.array([154.0, 148.0, 134.0], dtype=np.float32)
    ishigaki_col = np.array([148.0, 136.0, 118.0], dtype=np.float32)
    ishigaki_m = np.array([84.0, 74.0, 62.0], dtype=np.float32)
    trim_col = np.array([204.0, 196.0, 180.0], dtype=np.float32)
    trim_shd = np.array([138.0, 132.0, 118.0], dtype=np.float32)
    trim_dark = np.array([72.0, 66.0, 58.0], dtype=np.float32)
    indigo = np.array([36.0, 74.0, 154.0], dtype=np.float32)
    bamboo = np.array([52.0, 122.0, 66.0], dtype=np.float32)
    gold_orn = np.array([224.0, 188.0, 88.0], dtype=np.float32)

    c = _ArchCtx(tile_size, outer_bg, outer_grass, stone_ref, grass_ref, trim_col, trim_shd, trim_dark, stone_tile=stone_tile, grass_tile=grass_tile)
    px, sc, xx_g, yy_g = c.px, c.sc, c.xx_g, c.yy_g
    plaster_alb, plaster_h = _make_ashlar_tile(tile_size, shikkui, shikkui_m, seed=51)

    if t_id in horse_s5:
        pr_h, pc_h = horse_s5[t_id]
        alb, h_map, ev, sp = paint_horse_or_cart("horse", pr_h, pc_h, c.stone_canvas(), tile_size=tile_size)
        return alb, h_map, c.em_map, ev, sp

    if t_id in (32, 53, 69):
        kind_s5 = "corner_tl_water" if t_id == 32 else ("moat_corner_tr" if t_id == 53 else "moat_water_edge")
        alb, h_map, ev, sp = paint_quay_water_tile(kind_s5, c.stone_canvas(), ishigaki_col, ishigaki_m, trim_col, tile_size=tile_size)
        return alb, h_map, c.em_map, ev, sp
    # 野生乱石野面积み石垣 (Voronoi 无规则天然石块 + 暖褐深石缝)
    gx_v = xx_g / (28.0 * sc)
    gy_v = yy_g / (22.0 * sc)
    rng_ig = np.random.default_rng(59)
    d1 = np.full((tile_size, tile_size), 1e9, dtype=np.float32)
    d2 = np.full((tile_size, tile_size), 1e9, dtype=np.float32)
    stone_hue = np.zeros((tile_size, tile_size), dtype=np.float32)
    cell_j = np.zeros((7, 7, 3), dtype=np.float32)
    for cy_i in range(7):
        for cx_i in range(7):
            cell_j[cy_i, cx_i, 0] = cx_i - 1.0 + rng_ig.uniform(0.18, 0.82)
            cell_j[cy_i, cx_i, 1] = cy_i - 1.0 + rng_ig.uniform(0.18, 0.82)
            cell_j[cy_i, cx_i, 2] = rng_ig.uniform(-0.14, 0.14)
    for cy_i in range(7):
        for cx_i in range(7):
            cxp, cyp, chue = cell_j[cy_i % 5 if 1 <= cy_i <= 5 else cy_i, cx_i % 5 if 1 <= cx_i <= 5 else cx_i]
            # Wrap periodicity on 5x5 cell grid so adjacent stone tiles stay seamless
            wx = (cx_i - 1) + (cell_j[(cy_i - 1) % 5 + 1, (cx_i - 1) % 5 + 1, 0] - ((cx_i - 1) % 5))
            wy = (cy_i - 1) + (cell_j[(cy_i - 1) % 5 + 1, (cx_i - 1) % 5 + 1, 1] - ((cy_i - 1) % 5))
            chue = cell_j[(cy_i - 1) % 5 + 1, (cx_i - 1) % 5 + 1, 2]
            dist = np.hypot(gx_v - wx, gy_v - wy)
            near1 = dist < d1
            d2 = np.where(near1, d1, np.minimum(d2, dist))
            stone_hue = np.where(near1, chue, stone_hue)
            d1 = np.where(near1, dist, d1)
    edge_ig = np.clip((0.12 - (d2 - d1)) / 0.10, 0.0, 1.0)
    ishigaki_alb = np.clip(
        ishigaki_col[None, None, :] * (1.0 + stone_hue[:, :, None]) * (1.0 - edge_ig[:, :, None] * 0.56)
        + ishigaki_m[None, None, :] * (edge_ig[:, :, None] * 0.42),
        20.0, 236.0,
    ).astype(np.float32)
    ishigaki_h = np.clip(0.84 - edge_ig * 0.28 + stone_hue * 0.20, 0.45, 0.94).astype(np.float32)
    wood_alb = _make_oak_wood_grain(tile_size, cedar_dk, seed=52)
    wood_lt = _make_oak_wood_grain(tile_size, cedar_md, seed=53)

    def _ret_solid(alb_arr, h_arr, ev_val=0.85):
        return alb_arr, h_arr, c.em_map, np.full((tile_size, tile_size), ev_val, dtype=np.float32), np.where(c.em_map > 0.25, 0.78, 0.22).astype(np.float32)

    # 1) 石阶庭院、门口走廊地面与城门石阶 (33..37, 40, 42..45)
    if t_id in (33, 34, 35, 36, 37, 40, 42, 43, 44, 45):
        if t_id == 45:
            alb = c.stone_canvas()
            for sy in range(px(12), tile_size - px(10), px(28)):
                c.draw_block(alb, 0, sy, tile_size, sy + px(22), trim_col * 0.96, top_hi=1.10, bot_sh=0.82)
            return alb, np.full((tile_size, tile_size), 0.36, dtype=np.float32), c.em_map, np.full((tile_size, tile_size), 0.14, dtype=np.float32), np.full((tile_size, tile_size), 0.17, dtype=np.float32)
        if t_id in (33, 34, 35, 36, 37, 40, 42, 43, 44):
            # 和风店铺门槛与左右实木门柱（地面温和投影）
            alb = c.stone_canvas()
            portal_ao = np.exp(-yy_g / (16.0 * sc)) * 0.28
            alb *= (1.0 - portal_ao[:, :, None])
            h_map = np.zeros((tile_size, tile_size), dtype=np.float32)
            ev = np.zeros((tile_size, tile_size), dtype=np.float32)
            if t_id != 35:
                jx0, jx1 = (0, px(26)) if t_id in (33, 34, 36) else (tile_size - px(26), tile_size)
                alb[:, jx0:jx1] = wood_alb[:, jx0:jx1]
                h_map[:, jx0:jx1], ev[:, jx0:jx1] = 0.78, 0.85
            sp = np.where(ev > 0.4, 0.20, 0.17).astype(np.float32)
            return alb, h_map, c.em_map, ev, sp

    # 2) 和风町屋玄瓦屋顶 (70..72, 81..83, 90..92)
    if t_id in (70, 71, 72, 81, 82, 83, 90, 91, 92):
        alb, h_map = _make_shingle_tile(tile_size, kawara_col, kawara_shd, seed=55)
        rib = 0.88 + 0.22 * np.cos(xx_g * (2.0 * np.pi / (18.0 * sc)))
        alb = np.clip(alb * rib[:, :, None], 16.0, 236.0)
        if t_id in (70, 71, 72):
            c.draw_block(alb, 0, 0, tile_size, px(22), trim_col * 0.94)
        if t_id in (70, 81, 90):
            c.draw_block(alb, 0, 0, px(20), tile_size, wood_lt[0, 0])
        if t_id in (72, 83, 92):
            c.draw_block(alb, tile_size - px(20), 0, tile_size, tile_size, wood_lt[0, 0] * 0.92)
        if t_id in (90, 91, 92):
            c.draw_block(alb, 0, tile_size - px(24), tile_size, tile_size, wood_lt[0, 0])
        alb, h_map, ev, sp = c.composite_ground(alb, h_map, ground_spec=0.17)
        return alb, h_map, c.em_map, ev, sp

    # 3) 町屋格栅、暖光和纸障子门、海事会徽117、家纹蓝染暖帘与竹篱墙
    if t_id == 117:
        # 日本海事/水师双钺交叉旗徽招牌
        alb = plaster_alb.copy()
        c.draw_block(alb, px(14), px(12), tile_size - px(14), tile_size - px(12), indigo * 0.92)
        u = xx_g - 64.0 * sc
        v = yy_g - 64.0 * sc
        cross_b = ((np.abs(u) < 9.0 * sc) & (np.abs(v) < 42.0 * sc)) | ((np.abs(v) < 9.0 * sc) & (np.abs(u) < 36.0 * sc))
        alb[cross_b] = np.array([224.0, 228.0, 234.0], dtype=np.float32)
        return _ret_solid(alb, plaster_h)

    if t_id in (96, 150, 151):
        # 马厩/车库木梁挑廊开放门厅（消除 96 / 150 / 151 死黑方块）
        side = "left" if t_id == 151 else ("right" if t_id == 150 else "mid")
        alb, h_map = c.paint_shaded_bay(wood_alb, side=side, wood_col=cedar_md)
        c.draw_block(alb, 0, px(6), tile_size, px(24), cedar_md)
        return _ret_solid(alb, h_map, ev_val=0.52)

    if t_id in (108, 109):
        # 108 和风红纸灯笼 (Chochin) / 109 神社绘马木牌 (Ema)
        alb = wood_alb.copy()
        c.draw_block(alb, 0, px(6), tile_size, px(22), cedar_md)
        if t_id == 108:
            ld = np.hypot((xx_g - 64.0 * sc) / (26.0 * sc), (yy_g - 66.0 * sc) / (36.0 * sc))
            in_l = ld < 1.0
            alb[in_l] = np.clip(np.array([224.0, 74.0, 44.0], dtype=np.float32)[None, None, :] * (1.12 - ld[:, :, None] * 0.35), 24.0, 245.0)[in_l]
            alb[in_l & (np.abs((yy_g % (14.0 * sc)) - 7.0 * sc) < 1.5 * sc)] *= 0.65
            c.draw_block(alb, px(46), px(24), px(82), px(34), cedar_dk)
            c.draw_block(alb, px(46), px(96), px(82), px(106), cedar_dk)
            c.em_map[in_l] = 0.85
        else:
            c.draw_block(alb, px(28), px(32), px(100), px(98), np.array([218.0, 194.0, 152.0], dtype=np.float32))
            c.draw_block(alb, px(48), px(44), px(80), px(82), np.array([62.0, 48.0, 38.0], dtype=np.float32))
        return _ret_solid(alb, plaster_h)

    if t_id in (77, 78, 84, 85):
        alb, h_map = c.paint_twin_windows(wood_alb, plaster_h, style="shoji", wood_col=cedar_dk)
        return _ret_solid(alb, h_map)

    if t_id in (98, 99, 100, 101, 102, 103, 104, 105, 106, 107, 110, 111, 112, 113, 114, 115):
        # 优雅蓝染家纹和风暖帘 (Noren)：下透暖光木质店堂而非死黑长方洞
        is_bottom = t_id >= 110
        noren_col = indigo if t_id in (98, 99, 100, 101, 102, 103, 110, 111, 112, 113) else np.array([154.0, 134.0, 106.0], dtype=np.float32)
        if not is_bottom:
            alb = wood_alb.copy()
            # 下端暖木店内障子微光
            alb[px(86):, :] = np.array([156.0, 118.0, 74.0], dtype=np.float32)
            c.draw_block(alb, 0, 0, tile_size, px(16), cedar_md)
            in_curtain = (yy_g >= px(16)) & (yy_g <= px(92))
            slit = ((np.abs(xx_g - 64.0 * sc) < 1.8 * sc) | (xx_g < 1.5 * sc) | (xx_g > tile_size - 1.5 * sc))
            fold = 0.90 + 0.14 * np.sin((xx_g % (64.0 * sc)) / (64.0 * sc) * np.pi)
            alb[in_curtain] = np.clip(noren_col[None, None, :] * fold[:, :, None], 16.0, 235.0)[in_curtain]
            alb[in_curtain & slit] = np.array([46.0, 36.0, 30.0], dtype=np.float32)
            # 每幅布帘中央绘白色和风圆形家纹徽章
            for kx in (32.0 * sc, 96.0 * sc):
                kd = np.hypot(xx_g - kx, yy_g - 54.0 * sc)
                kamon = (kd >= 9.0 * sc) & (kd <= 14.0 * sc)
                alb[kamon] = np.array([232.0, 228.0, 218.0], dtype=np.float32)
            c.em_map[px(92):, :] = 0.35
            return _ret_solid(alb, np.where(in_curtain, 0.74, 0.44).astype(np.float32))
        else:
            # 110..115 下半透暖光木移门入口 + 暖帘垂摆影子
            alb, h_map = c.paint_twin_windows(wood_alb, plaster_h, style="shoji", wood_col=cedar_dk)
            alb[:px(14), :] = wood_alb[:px(14), :] * 0.78
            return _ret_solid(alb, h_map)

    if t_id in (73, 74, 75, 76, 86, 87, 88, 89, 93, 94, 95, 166, 167):
        if t_id in (166, 167):
            stalk = (np.cos(xx_g * np.pi / (12.0 * sc)) > -0.35)[:, :, None]
            alb = np.where(stalk, bamboo[None, None, :] * 1.05, np.array([34.0, 64.0, 38.0], dtype=np.float32)[None, None, :]).astype(np.float32)
            c.draw_block(alb, 0, px(24), tile_size, px(36), bamboo * 0.85)
            c.draw_block(alb, 0, px(84), tile_size, px(96), bamboo * 0.85)
            return _ret_solid(alb, plaster_h)
        alb = wood_alb.copy()
        if t_id in (73, 74, 75):
            c.draw_block(alb, 0, px(8), tile_size, px(38), cedar_md)
            ao = np.exp(-np.maximum(0.0, yy_g - 38.0 * sc) / (10.0 * sc)) * (yy_g >= 38.0 * sc) * 0.34
            alb *= (1.0 - ao[:, :, None])
        else:
            for gx in range(px(6), tile_size, px(16)):
                c.draw_block(alb, gx, px(6), gx + px(10), tile_size - px(8), cedar_md)
        if t_id in (94, 95):
            c.draw_block(alb, 0, tile_size - px(20), tile_size, tile_size, trim_col * 0.90)
        return _ret_solid(alb, plaster_h)

    # 4) 日本天守城郭/大商家唐破风飞檐、二楼漆喰障子回廊、长崎城壁铳眼与大手门石垣 (169..239)
    if t_id >= 169:
        def _kawara_roof(seed_off: int = 58) -> tuple[np.ndarray, np.ndarray]:
            a, h = _make_shingle_tile(tile_size, kawara_col, kawara_shd, seed=seed_off)
            rib = 0.88 + 0.22 * np.cos(xx_g * (2.0 * np.pi / (18.0 * sc)))
            return np.clip(a * rib[:, :, None], 16.0, 236.0).astype(np.float32), h

        def _comp_mask(alb_a: np.ndarray, h_a: np.ndarray, mask_bool: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
            sm = gaussian_filter(mask_bool.astype(np.float32), sigma=1.1 * sc, mode="nearest")
            alb_o, h_o, ev_o, sp_o = c.composite_ground(alb_a, h_a, smooth_mask_big=sm, ground_spec=0.17)
            return alb_o, h_o, c.em_map, ev_o, sp_o

        # 4a) 顶层飞脊卯建柱与内凹瓦坡 (169, 170, 172, 173)
        if t_id in (169, 170, 172, 173):
            alb, h_map = _kawara_roof(56)
            if t_id in (169, 173):
                is_l = t_id == 169
                ux0, ux1 = (px(62), tile_size) if is_l else (0, tile_size - px(62))
                c.draw_block(alb, ux0, px(16), ux1, tile_size, trim_col * 0.98)
                c.draw_block(alb, px(58) if is_l else px(40), px(12), px(92) if is_l else px(70), px(28), trim_col * 1.04)
                ridge_drop = (yy_g >= px(90)) & ((xx_g >= ux1) if is_l else (xx_g <= ux0))
                udatsu_m = ((xx_g >= ux0) & (xx_g <= ux1) & (yy_g >= px(12))) | ridge_drop
                return _comp_mask(alb, np.where(udatsu_m, 0.86, 0.0).astype(np.float32), udatsu_m)
            # 170 / 172 凹曲瓦谷与鬼瓦斜脊
            is_l = t_id == 170
            u = xx_g if is_l else (float(tile_size) - 1.0 - xx_g)
            curve_y = (62.0 + 38.0 * np.clip(u / (96.0 * sc), 0.0, 1.0)) * sc
            in_valley = yy_g >= curve_y
            c.draw_block(alb, 0, px(94), tile_size, px(112), trim_col * 0.90)
            return _comp_mask(alb, np.where(in_valley, 0.84, 0.0).astype(np.float32), in_valley)

        # 4b) 上层主屋顶瓦坡 (181..185): 与下方 81..83 无缝连通（无白横条切断）
        if t_id in (181, 182, 183, 184, 185):
            alb, h_map = _kawara_roof(56)
            c.draw_block(alb, 0, px(4), tile_size, px(22), trim_col * 0.96)
            if t_id == 181:
                c.draw_block(alb, px(44), 0, px(76), tile_size, trim_col * 0.96)
            elif t_id == 185:
                c.draw_block(alb, tile_size - px(76), 0, tile_size - px(44), tile_size, trim_col * 0.96)
            return _ret_solid(alb, h_map)

        # 4c) 东西侧上翘唐破风翼檐 (193..195, 197..199, 205..207, 209..211, 217..220, 223)
        if t_id in (193, 194, 195, 197, 198, 199, 205, 206, 207, 209, 210, 211, 217, 218, 219, 220, 223):
            if t_id in (193, 194, 195, 197, 198, 199):
                alb, h_map = _kawara_roof(57)
                is_left_wing = t_id in (193, 194, 195)
                col_idx = {193: 0, 194: 1, 195: 2, 197: 2, 198: 1, 199: 0}[t_id]
                u = (xx_g + float(col_idx * tile_size)) if is_left_wing else ((float(3 * tile_size) - 1.0 - xx_g) - float((2 - col_idx) * tile_size))
                # 外侧上翘柔和反り翼曲线：外端 y=62*sc，内端连向主屋脊 y=0
                slope_y = np.maximum(0.0, 1.0 - u / (350.0 * sc)) ** 1.35 * 68.0 * sc
                in_wing = yy_g >= slope_y
                if col_idx == 0:
                    x_min = 12.0 * sc if is_left_wing else 0.0
                    x_max = float(tile_size) if is_left_wing else float(tile_size) - 12.0 * sc
                    in_wing = in_wing & (xx_g >= x_min) & (xx_g <= x_max)
                edge_ridge = in_wing & (yy_g <= slope_y + 14.0 * sc)
                alb[edge_ridge] = trim_col * 0.92
                return _comp_mask(alb, np.where(in_wing, 0.85, 0.0).astype(np.float32), in_wing)

            if t_id in (205, 206, 207, 209, 210, 211):
                alb, h_map = _kawara_roof(58)
                is_left_wing = t_id in (205, 206, 207)
                if t_id in (205, 211):
                    # 翼檐最外端柔和弧线收束至下排挑檐 (无直角凸块)
                    u = xx_g if t_id == 205 else (float(tile_size) - 1.0 - xx_g)
                    bot_cut = (128.0 - 20.0 * np.exp(-u / (42.0 * sc))) * sc
                    in_eave = (u >= 10.0 * sc) & (yy_g <= bot_cut)
                    soffit = in_eave & (yy_g >= bot_cut - 18.0 * sc)
                    alb[soffit] = cedar_md * 1.05
                    return _comp_mask(alb, np.where(in_eave, 0.85, 0.0).astype(np.float32), in_eave)
                c.draw_block(alb, 0, tile_size - px(16), tile_size, tile_size, cedar_md * 0.95)
                return _ret_solid(alb, h_map)

            if t_id in (217, 223):
                # 翼檐末梢挑角 (左 217 仅右上挑檐角 / 右 223 仅左上挑檐角，外侧与下方保持地面通透)
                alb = wood_lt.copy()
                r_alb, _ = _kawara_roof(58)
                u = (float(tile_size) - 1.0 - xx_g) if t_id == 217 else xx_g
                max_y = (54.0 * np.clip(1.0 - (u / (74.0 * sc)) ** 1.6, 0.0, 1.0)) * sc
                in_tip = (u <= 70.0 * sc) & (yy_g <= max_y)
                alb[yy_g <= px(22)] = r_alb[yy_g <= px(22)]
                c.draw_block(alb, 0, px(20), tile_size, px(34), trim_col * 0.90)
                return _comp_mask(alb, np.where(in_tip, 0.80, 0.0).astype(np.float32), in_tip)

            # 218, 219, 220: 深褐雕花斗拱檐桁与碧青唐破风饰带 (统一连续无破洞)
            alb = wood_alb.copy()
            r_alb, _ = _kawara_roof(58)
            alb[:px(38), :] = r_alb[:px(38), :]
            c.draw_block(alb, 0, px(36), tile_size, px(54), trim_col * 0.92)
            c.draw_block(alb, 0, px(56), tile_size, px(84), cedar_md * 0.88)
            for bx in range(px(14), tile_size, px(32)):
                c.draw_block(alb, bx, px(58), bx + px(14), px(98), np.array([46.0, 96.0, 82.0], dtype=np.float32))
            c.draw_block(alb, 0, tile_size - px(24), tile_size, tile_size, cedar_dk * 0.95)
            return _ret_solid(alb, np.full((tile_size, tile_size), 0.78, dtype=np.float32))

        # 4d) 二楼白漆喰高栏、暖纸格栅与长崎白漆喰箭眼城壁 (216, 228, 229, 230, 231, 232)
        if t_id in (229, 230, 231, 232):
            if t_id in (230, 231):
                alb, h_map = plaster_alb.copy(), plaster_h.copy()
                c.draw_block(alb, 0, 0, tile_size, px(16), cedar_dk)
                c.draw_block(alb, 0, tile_size - px(22), tile_size, tile_size, cedar_md * 0.95)
                in_shoji = (xx_g >= px(18)) & (xx_g <= tile_size - px(18)) & (yy_g >= px(20)) & (yy_g <= tile_size - px(26))
                alb[in_shoji] = np.array([232.0, 222.0, 198.0], dtype=np.float32)
                grid_s = in_shoji & ((np.abs((xx_g % (22.0 * sc)) - 11.0 * sc) < 1.6 * sc) | (np.abs((yy_g % (20.0 * sc)) - 10.0 * sc) < 1.6 * sc))
                alb[grid_s] = cedar_md * 0.86
                c.draw_block(alb, px(10), px(16), px(20), tile_size - px(18), cedar_dk)
                c.draw_block(alb, tile_size - px(20), px(16), tile_size - px(10), tile_size - px(18), cedar_dk)
                c.em_map[in_shoji & ~grid_s] = 0.25
                return _ret_solid(alb, h_map)
            if t_id == 232:
                # 二楼大广间绿青格栅窗与木质高栏
                alb, h_map = wood_alb.copy(), np.full((tile_size, tile_size), 0.78, dtype=np.float32)
                c.draw_block(alb, 0, 0, tile_size, px(18), cedar_dk)
                for cx0 in (px(12), px(72)):
                    win_b = (xx_g >= cx0) & (xx_g <= cx0 + px(44)) & (yy_g >= px(24)) & (yy_g <= px(82))
                    alb[win_b] = np.array([38.0, 84.0, 76.0], dtype=np.float32)
                    slat = win_b & (np.abs((xx_g % (11.0 * sc)) - 5.5 * sc) < 1.5 * sc)
                    alb[slat] = cedar_dk * 0.85
                c.draw_block(alb, 0, px(88), tile_size, tile_size - px(12), cedar_md * 0.94)
                c.draw_block(alb, 0, tile_size - px(12), tile_size, tile_size, trim_col * 0.92)
                return _ret_solid(alb, h_map)
            # 229: 城壁转接漆喰角
            alb, h_map = plaster_alb.copy(), plaster_h.copy()
            c.draw_block(alb, 0, 0, tile_size, px(24), cedar_dk)
            return _ret_solid(alb, h_map)

        if t_id in (216, 228):
            # 长崎白漆喰城郭矮墙 (216 顶排玄瓦压檐+半墙，228 下排箭眼狭间城壁)
            alb, h_map = plaster_alb.copy(), plaster_h.copy()
            if t_id == 216:
                r_alb, _ = _kawara_roof(56)
                alb[:px(54), :] = r_alb[:px(54), :]
                c.draw_block(alb, 0, px(52), tile_size, px(68), trim_col * 0.96)
                return _ret_solid(alb, np.where(yy_g < px(68), 0.84, 0.78).astype(np.float32))
            for bx in (px(28), px(96)):
                alb[px(26):px(64), bx - px(7):bx + px(7)] = np.array([42.0, 38.0, 36.0], dtype=np.float32)
            c.draw_block(alb, 0, tile_size - px(24), tile_size, tile_size, cedar_dk * 0.96)
            return _ret_solid(alb, h_map)

        # 4e) 大手门木造渡橹廊与双层巨木城门 (174..179, 190, 191, 202, 203, 214, 215, 226, 227)
        if t_id in (174, 175, 176, 177):
            alb = wood_alb.copy()
            c.draw_block(alb, 0, 0, tile_size, px(20), trim_col * 0.94)
            c.draw_block(alb, 0, px(94), tile_size, tile_size, cedar_md * 0.88)
            for bx in (px(24), px(64), px(104)):
                alb[px(34):px(76), bx - px(7):bx + px(7)] = np.array([42.0, 38.0, 36.0], dtype=np.float32)
            for cx_b in range(px(10), tile_size, px(32)):
                c.draw_block(alb, cx_b, px(98), cx_b + px(14), tile_size, cedar_dk * 0.82)
            return _ret_solid(alb, np.full((tile_size, tile_size), 0.82, dtype=np.float32))

        if t_id in (178, 179, 190, 191, 202, 203, 214, 215, 226, 227):
            is_l = t_id in (178, 190, 202, 214, 226)
            if t_id in (178, 179):
                # 城门顶横梁冠木 + 深木门上框 (对齐 96 走廊横梁)
                alb, h_map = wood_alb.copy(), np.full((tile_size, tile_size), 0.80, dtype=np.float32)
                c.draw_block(alb, 0, 0, tile_size, px(44), cedar_md * 0.86)
                jx = (0, px(24)) if is_l else (tile_size - px(24), tile_size)
                c.draw_block(alb, jx[0], px(44), jx[1], tile_size, cedar_dk * 0.90)
                return _ret_solid(alb, h_map)
            alb, h_map = c.paint_door_leaf(wood_alb, is_left=is_l, wood_col=cedar_dk, is_arched_top=False, brass_ring=(t_id in (202, 203)))
            if t_id in (214, 215, 226, 227):
                c.draw_block(alb, 0, tile_size - px(16), tile_size, tile_size, trim_col * 0.92)
            return _ret_solid(alb, h_map)

        # 4f) 野面积み城墙石垣与大手门斜坡石角 (186..189, 200, 201, 204, 212, 213, 221, 222, 224, 225, 233..239)
        if t_id in (186, 187, 188, 189, 200, 204, 221, 222, 224, 235, 236, 238, 239):
            alb, h_map = ishigaki_alb.copy(), ishigaki_h.copy()
            if t_id in (204,):
                alb_p, _ = plaster_alb.copy(), plaster_h.copy()
                alb[:px(54), :] = alb_p[:px(54), :]
                c.draw_block(alb, 0, px(52), tile_size, px(70), cedar_dk * 0.96)
            elif t_id in (186, 187, 188, 200, 239):
                c.draw_block(alb, 0, 0, tile_size, px(26), trim_col * 0.92)
            return _ret_solid(alb, h_map)

        # 内斜角石垣衔接路面: 212/234/201/213/225 紧贴左右城门框，仅底排 233/237 斜收过渡至石板通道
        if t_id in (212, 234, 233, 201, 213, 225, 237):
            alb, h_map = ishigaki_alb.copy(), ishigaki_h.copy()
            if t_id in (233, 237):
                in_wall = (xx_g <= px(96) - yy_g * 0.45) if t_id == 233 else (xx_g >= px(20) + yy_g * 0.35)
                alb[in_wall] = np.clip(alb * 0.94, 20.0, 232.0)[in_wall]
                return _comp_mask(alb, np.where(in_wall, h_map, 0.0).astype(np.float32), in_wall)
            edge_x0, edge_x1 = (tile_size - px(14), tile_size) if t_id in (212, 234) else (0, px(14))
            c.draw_block(alb, edge_x0, 0, edge_x1, tile_size, trim_col * 0.86)
            return _ret_solid(alb, h_map)

        # 其他兜底归入整洁玄瓦
        alb, h_map = _kawara_roof(58)
        alb_o, h_o, ev_o, sp_o = c.composite_ground(alb, h_map, ground_spec=0.17)
        return alb_o, h_o, c.em_map, ev_o, sp_o

    return None


def paint_set3_architecture(
    t_id: int,
    tile_idx16: np.ndarray,
    outer_bg: np.ndarray,
    outer_sand: np.ndarray,
    outer_grass: np.ndarray,
    stone_ref: np.ndarray,
    grass_ref: np.ndarray,
    tile_size: int = 128,
    stone_tile: np.ndarray | None = None,
    grass_tile: np.ndarray | None = None,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray] | None:
    """Set 3（美洲 / 非洲 / 南亚沿岸 38 个殖民石堡与热带茅草木屋港口）128×128 手绘金黄棕榈茅草高脚木屋、尖木栅栏、翡翠瓦顶与殖民木门重绘。"""
    skip_tids = (
        {41, 85, 86, 87, 97, 98, 99, 100, 101, 108, 109, 110, 111, 112, 113}
        | {119, 120, 121, 122, 123, 124, 128, 129, 130, 131, 132, 133, 138, 139, 140, 141, 142, 143}
        | {81, 82, 83, 93, 94, 95, 105, 106, 107, 117, 118, 158, 159}
    )
    allowed_low = (16, 17, 18, 19, 20, 21, 34, 35, 36, 37, 38, 43, 44, 49, 50, 51)
    if t_id in skip_tids or (t_id < 22 and t_id not in allowed_low) or (31 <= t_id <= 52 and t_id not in allowed_low):
        return None

    adobe_col = np.array([196.0, 174.0, 138.0], dtype=np.float32)
    adobe_mortar = np.array([134.0, 114.0, 88.0], dtype=np.float32)
    straw_col = np.array([192.0, 152.0, 84.0], dtype=np.float32)
    straw_shd = np.array([122.0, 88.0, 44.0], dtype=np.float32)
    teal_col = np.array([46.0, 124.0, 116.0], dtype=np.float32)
    teal_shd = np.array([26.0, 72.0, 72.0], dtype=np.float32)
    trim_col = np.array([218.0, 206.0, 182.0], dtype=np.float32)
    trim_shd = np.array([148.0, 136.0, 116.0], dtype=np.float32)
    trim_dark = np.array([82.0, 72.0, 58.0], dtype=np.float32)
    mahog_col = np.array([132.0, 84.0, 46.0], dtype=np.float32)
    teak_dk = np.array([88.0, 56.0, 32.0], dtype=np.float32)

    c = _ArchCtx(tile_size, outer_bg, outer_grass, stone_ref, grass_ref, trim_col, trim_shd, trim_dark, stone_tile=stone_tile, grass_tile=grass_tile)
    px, sc, xx_g, yy_g = c.px, c.sc, c.xx_g, c.yy_g
    wall_alb, wall_h = _make_ashlar_tile(tile_size, adobe_col, adobe_mortar, seed=31)
    wood_alb = _make_oak_wood_grain(tile_size, mahog_col, seed=33)
    teak_alb = _make_oak_wood_grain(tile_size, teak_dk, seed=35)

    def _ret_solid(alb_arr, h_arr, ev_val=0.85):
        return alb_arr, h_arr, c.em_map, np.full((tile_size, tile_size), ev_val, dtype=np.float32), np.where(c.em_map > 0.25, 0.78, 0.24).astype(np.float32)

    # 0a) 热带港湾木板栈桥 (16..21)：手绘柚木宽板、木钉与栈桥左右缘过渡
    if t_id in (16, 17, 18, 19, 20, 21):
        alb = wood_alb.copy()
        plank_h = 22.0 * sc
        p_phase = (yy_g % plank_h) / plank_h
        p_tone = 0.88 + (((np.floor(yy_g / plank_h).astype(np.int32) * 19 + t_id) % 5) - 2) * 0.045
        alb = np.clip(alb * p_tone[:, :, None], 24.0, 235.0)
        seam_y = (p_phase < 0.09) | (p_phase > 0.91)
        alb[seam_y] = teak_dk * 0.65
        for bx in (px(20), px(108)):
            alb[:, bx - px(2):bx + px(2)] = teak_dk * 0.58
        is_wat = (xx_g < px(14)) if t_id in (18, 20) else ((xx_g >= tile_size - px(14)) if t_id in (19, 21) else np.zeros((tile_size, tile_size), dtype=bool))
        if np.any(is_wat):
            w_deep = np.array([18.0, 74.0, 152.0], dtype=np.float32)
            alb[is_wat] = w_deep
        h_map = np.where(is_wat, 0.05, np.where(seam_y, 0.34, 0.52)).astype(np.float32)
        ev = np.where(is_wat, 0.0, 0.32).astype(np.float32)
        sp = np.where(is_wat, 0.90, 0.14).astype(np.float32)
        return alb.astype(np.float32), h_map, c.em_map, ev, sp

    # 0b) 丛林小湖水湾角落 (34..36, 43, 44, 49..51) 与绿洲孤棕 (96)
    if t_id in (34, 35, 36, 43, 44, 49, 50, 51):
        w16 = (tile_idx16 == 1) | (tile_idx16 == 5) | (tile_idx16 == 9) | (tile_idx16 == 12)
        w_big = gaussian_filter(np.repeat(np.repeat(w16.astype(np.float32), tile_size // 16, axis=0), tile_size // 16, axis=1), sigma=3.8 * sc, mode="nearest")
        in_wat = w_big >= 0.48
        dist_w = distance_transform_edt(in_wat).astype(np.float32)
        bank_d = distance_transform_edt(~in_wat).astype(np.float32)
        shore_c = np.array([38.0, 150.0, 188.0], dtype=np.float32)
        deep_c = np.array([18.0, 74.0, 152.0], dtype=np.float32)
        sg = np.clip(1.0 - dist_w / (18.0 * sc), 0.0, 1.0)
        wat_rgb = deep_c[None, None, :] * (1.0 - sg[:, :, None] * 0.6) + shore_c[None, None, :] * (sg[:, :, None] * 0.6)
        foam = np.exp(-((dist_w - 2.0 * sc) / (1.8 * sc)) ** 2) * 0.24
        wat_rgb = wat_rgb * (1.0 - foam[:, :, None]) + np.array([228.0, 245.0, 252.0], dtype=np.float32)[None, None, :] * foam[:, :, None]
        g_rgb = c.grass_canvas()
        rim = np.exp(-((bank_d - 2.2 * sc) / (2.8 * sc)) ** 2) * (~in_wat) * 0.48
        g_rgb = g_rgb * (1.0 - rim[:, :, None]) + adobe_col[None, None, :] * rim[:, :, None]
        m_a = np.clip((w_big - 0.42) / 0.14, 0.0, 1.0)
        alb = g_rgb * (1.0 - m_a[:, :, None]) + wat_rgb * m_a[:, :, None]
        h_map = np.where(in_wat, 0.05, 0.14).astype(np.float32)
        return alb.astype(np.float32), h_map, c.em_map, np.zeros((tile_size, tile_size), dtype=np.float32), np.where(m_a > 0.5, 0.90, 0.05).astype(np.float32)

    if t_id == 96:
        # 草原迷你热带小棕榈，无缝叠印在 grass_canvas 上（零暗绿方框）
        im = Image.new("RGBA", (256, 256), (0, 0, 0, 0))
        dr = ImageDraw.Draw(im)
        dr.ellipse([76, 198, 180, 232], fill=(20, 44, 24, 96))
        dr.polygon([(118, 214), (124, 114), (134, 114), (140, 214)], fill=(122, 86, 52, 255))
        for ang in (-2.5, -1.9, -1.2, -0.5, 0.2, 0.9, 1.6):
            ca, sa = np.cos(ang), np.sin(ang)
            tx, ty = 129, 114
            ex, ey = tx + ca * 76, ty + sa * 76 + 16
            mx, my = tx + ca * 42, ty + sa * 42 - 12
            dr.polygon([(tx, ty), (mx - sa * 14, my + ca * 14), (ex, ey), (mx + sa * 14, my - ca * 14)], fill=(48, 118, 52, 255))
            dr.polygon([(tx, ty - 2), (mx - sa * 7, my + ca * 7 - 2), (ex - ca * 5, ey - 2), (mx + sa * 7, my - ca * 7 - 2)], fill=(86, 158, 68, 255))
        arr = np.array(im.resize((tile_size, tile_size), Image.Resampling.LANCZOS), dtype=np.float32)
        a = np.clip(arr[:, :, 3] / 255.0, 0.0, 1.0)
        g_bg = c.grass_canvas()
        rgb = np.where(a[:, :, None] > 0.02, arr[:, :, :3], g_bg)
        alb = g_bg * (1.0 - a[:, :, None]) + rgb * a[:, :, None]
        solid = a > 0.35
        return alb.astype(np.float32), np.where(solid, 0.65, 0.0).astype(np.float32), c.em_map, np.where(solid, 0.65, 0.0).astype(np.float32), np.full((tile_size, tile_size), 0.05, dtype=np.float32)

    # 1) 翡翠瓦顶民居与殖民教堂十字架 (53..58, 65..75, 88, 89)
    if t_id in (53, 54, 55, 65, 66, 67, 72, 73, 74):
        alb, h_map = c.paint_roof_frame(
            teal_col, teal_shd, seed=34,
            left=(t_id in (53, 65, 72)), right=(t_id in (55, 67, 74)),
            top=(t_id in (53, 54, 55)), bottom=(t_id in (72, 73, 74)),
        )
        alb, h_map, ev, sp = c.composite_ground(alb, h_map, ground_spec=0.08)
        return alb, h_map, c.em_map, ev, sp

    if t_id in (56, 57, 58):
        alb, h_map = c.paint_eave_band(wall_alb, wall_h, teal_col, teal_shd, seed=34, left_quoin=(t_id == 56), right_quoin=(t_id == 58))
        return _ret_solid(alb, h_map)

    if t_id in (68, 70, 75):
        alb, h_map = c.paint_quoined_wall(wall_alb, wall_h, left=(t_id == 68), right=(t_id == 70), plinth=True)
        return _ret_solid(alb, h_map)

    if t_id == 69:
        alb, h_map = c.paint_twin_windows(wall_alb, wall_h, style="shutter")
        return _ret_solid(alb, h_map)

    if t_id in (88, 89):
        alb_c = c.stone_canvas()
        cross_body = (
            ((xx_g >= px(53)) & (xx_g <= px(75)) & (yy_g >= px(8)) & (yy_g <= tile_size - (px(10) if t_id == 88 else px(24))))
            | (((xx_g >= px(26)) & (xx_g <= px(102)) & (yy_g >= px(34)) & (yy_g <= px(54))) if t_id == 88 else False)
            | (((xx_g >= px(44)) & (xx_g <= px(84)) & (yy_g >= tile_size - px(28))) if t_id == 88 else ((xx_g >= px(36)) & (xx_g <= px(92)) & (yy_g >= tile_size - px(26))))
        )
        alb_c[cross_body] = trim_dark * 0.85
        cross_face = (
            ((xx_g >= px(57)) & (xx_g <= px(71)) & (yy_g >= px(12)) & (yy_g <= tile_size - (px(14) if t_id == 88 else px(26))))
            | (((xx_g >= px(30)) & (xx_g <= px(98)) & (yy_g >= px(38)) & (yy_g <= px(50))) if t_id == 88 else False)
            | (((xx_g >= px(48)) & (xx_g <= px(80)) & (yy_g >= tile_size - px(24))) if t_id == 88 else ((xx_g >= px(40)) & (xx_g <= px(88)) & (yy_g >= tile_size - px(22))))
        )
        alb_c[cross_face] = trim_col * 1.02
        alb_out, h_out, ev, sp = c.composite_ground(alb_c, np.full((tile_size, tile_size), 0.78, dtype=np.float32), smooth_mask_big=gaussian_filter(cross_body.astype(np.float32), sigma=1.1 * sc), ground_spec=0.08)
        return alb_out, h_out, c.em_map, ev, sp

    # 2) 拱门木门、条纹篷遮阴廊与门口木台阶 (59..63, 22..30, 76, 77; 37/38 已转至高脚木屋分支)
    if t_id in (59, 60, 61, 76, 77, 28):
        if t_id == 60:
            alb, h_map = c.paint_arch_span(wall_alb, wall_h, r_in_px=86.0, r_out_px=116.0, fill_style="fanlight")
            return _ret_solid(alb, h_map)
        if t_id in (28, 76, 77):
            side = "left" if t_id == 76 else ("right" if t_id == 77 else "mid")
            alb, h_map = c.paint_shaded_bay(wall_alb, side=side, wood_col=mahog_col)
            return _ret_solid(alb, h_map, ev_val=0.45)
        alb, h_map = c.paint_arch_half(wall_alb, wall_h, is_left=(t_id == 59), r_in_px=86.0, r_out_px=116.0, horseshoe=False, fill_style="fanlight")
        return _ret_solid(alb, h_map)

    if t_id in (62, 63):
        alb, h_map = c.paint_door_leaf(wall_alb, is_left=(t_id == 62), wood_col=mahog_col, is_arched_top=False, brass_ring=True, tier="upper")
        return _ret_solid(alb, h_map)

    if t_id in (22, 23, 24, 25, 26, 27, 29, 30):
        if t_id in (23, 27):
            return c.paint_door_leaf_lower(wall_alb, is_left=(t_id == 23), wood_col=mahog_col, plinth=True, ground_spec=0.08)
        # 高脚木屋踏步木梯 (24, 29 上排廊阶连两侧柚木廊墙 / 25, 30 底排落地木梯) 与殖民门柱门槛
        alb = c.stone_canvas()
        h_map = np.zeros((tile_size, tile_size), dtype=np.float32)
        ev = np.zeros((tile_size, tile_size), dtype=np.float32)
        if t_id in (24, 29):
            # 上排廊梯融入幽深木门廊玄关与左右柚木廊梁（彻底消除锚牌左下方浅色空洞感！）
            alb = np.where(teak_alb * 0.56 > 18.0, teak_alb * 0.56, 18.0).astype(np.float32)
            c.draw_block(alb, 0, tile_size - px(26), tile_size, tile_size, mahog_col * 0.96)
            for sy in range(px(8), tile_size - px(8), px(26)):
                c.draw_block(alb, px(8), sy, tile_size - px(8), sy + px(18), mahog_col * 1.02, top_hi=1.12, bot_sh=0.80)
            c.draw_block(alb, px(4), 0, px(20), tile_size, teak_dk * 1.15)
            c.draw_block(alb, tile_size - px(20), 0, tile_size - px(4), tile_size, teak_dk * 1.15)
            return alb, np.full((tile_size, tile_size), 0.72, dtype=np.float32), c.em_map, np.full((tile_size, tile_size), 0.85, dtype=np.float32), np.full((tile_size, tile_size), 0.14, dtype=np.float32)
        if t_id in (25, 30):
            portal_ao = np.exp(-yy_g / (14.0 * sc)) * 0.28
            alb *= (1.0 - portal_ao[:, :, None])
            for sy in range(px(8), px(96), px(24)):
                c.draw_block(alb, px(8), sy, tile_size - px(8), sy + px(18), mahog_col * 0.96, top_hi=1.10, bot_sh=0.80)
            c.draw_block(alb, px(6), 0, px(22), tile_size - px(14), teak_dk * 1.15)
            c.draw_block(alb, tile_size - px(22), 0, tile_size - px(6), tile_size - px(14), teak_dk * 1.15)
            h_map[:px(108), px(6):tile_size - px(6)], ev[:px(108), px(6):tile_size - px(6)] = 0.56, 0.28
            return alb, h_map, c.em_map, ev, np.full((tile_size, tile_size), 0.14, dtype=np.float32)
        portal_ao = np.exp(-yy_g / (14.0 * sc)) * 0.28
        alb *= (1.0 - portal_ao[:, :, None])
        is_l = t_id == 22
        jx0, jx1 = (0, px(28)) if is_l else (tile_size - px(28), tile_size)
        c.draw_block(alb, jx0, 0, jx1, px(70), trim_col * 0.96)
        h_map[:px(70), jx0:jx1], ev[:px(70), jx0:jx1] = 0.82, 0.85
        alb = c.box_ao(alb, h_map > 0.4, rad=4.0, strength=0.22)
        sp = np.where(ev > 0.4, 0.24, 0.08).astype(np.float32)
        return alb, h_map, c.em_map, ev, sp

    # 3) 热带垂直削尖木栅栏、藤蔓绑带与村寨木牌坊大门 (148..156, 160..166, 172..178, 185..190, 203)
    if t_id in (148, 149, 150, 151, 152, 153, 154, 155, 156, 160, 161, 162, 163, 164, 165, 166, 172, 173, 174, 175, 176, 177, 178, 185, 186, 187, 188, 189, 190, 203):
        if t_id in (149, 150, 151, 152, 161, 162, 163, 164):
            # 村寨大门横梁牌坊 (150/151 上檐跨梁 + 双立柱; 161 为开放过道门槛 + 左右门柱; 149/152/162..164 为单柱转角)
            alb = c.stone_canvas()
            c.draw_block(alb, 0, px(14), tile_size, px(44), mahog_col * 1.06, top_hi=1.10, bot_sh=0.80)
            in_gate_beam = yy_g <= px(44)
            in_posts = np.zeros((tile_size, tile_size), dtype=bool)
            if t_id in (150, 151):
                c.draw_block(alb, px(8), 0, px(36), tile_size, teak_dk * 1.16)
                c.draw_block(alb, tile_size - px(36), 0, tile_size - px(8), tile_size, teak_dk * 1.16)
                in_posts = (xx_g <= px(36)) | (xx_g >= tile_size - px(36))
            elif t_id == 161:
                # 中央通道地面保持干净沙土，左右立柱衔接 150/151 门柱
                alb[:px(14), :] = c.stone_canvas()[:px(14), :]
                in_gate_beam = np.zeros((tile_size, tile_size), dtype=bool)
                c.draw_block(alb, px(8), 0, px(32), tile_size, teak_dk * 1.14)
                c.draw_block(alb, tile_size - px(32), 0, tile_size - px(8), tile_size, teak_dk * 1.14)
                in_posts = (xx_g <= px(32)) | (xx_g >= tile_size - px(32))
            else:
                px_s = (0, px(34)) if t_id in (149, 162) else (tile_size - px(34), tile_size)
                c.draw_block(alb, px_s[0], 0, px_s[1], tile_size, teak_dk * 1.16)
                in_posts = (xx_g >= px_s[0]) & (xx_g <= px_s[1])
            solid_g = in_gate_beam | in_posts
            return alb, np.where(solid_g, 0.72, 0.0).astype(np.float32), c.em_map, np.where(solid_g, 0.55, 0.0).astype(np.float32), np.full((tile_size, tile_size), 0.08, dtype=np.float32)

        g_rgb = c.ground_rgb()
        log_phase = ((xx_g % (24.0 * sc)) / (24.0 * sc))
        cyl = 0.76 + 0.30 * np.sin(log_phase * np.pi)
        alb = np.clip(wood_alb * cyl[:, :, None], 18.0, 235.0)
        alb[:, ::px(24)] *= 0.62
        c.draw_block(alb, 0, px(30), tile_size, px(42), np.array([154.0, 128.0, 82.0], dtype=np.float32))
        c.draw_block(alb, 0, px(86), tile_size, px(98), np.array([154.0, 128.0, 82.0], dtype=np.float32))
        if t_id in (148, 153, 154, 155, 156):
            # 仅栅栏最顶行 (148, 153..156) 削尖露头！中段 160 严禁再出现锯齿横线
            tip_y = np.abs(log_phase - 0.5) * 28.0 * sc + 8.0 * sc
            in_log = yy_g >= tip_y
            alb = np.where(in_log[:, :, None], alb, g_rgb)
            return alb, np.where(in_log, 0.72, 0.0).astype(np.float32), c.em_map, np.where(in_log, 0.52, 0.0).astype(np.float32), np.full((tile_size, tile_size), 0.08, dtype=np.float32)
        if t_id in (165, 166, 177, 178, 185, 186, 187, 188, 189, 190):
            alb, h_map, ev, sp = c.composite_ground(alb, np.full((tile_size, tile_size), 0.72, dtype=np.float32), ground_spec=0.08)
            return alb, h_map, c.em_map, ev, sp
        return _ret_solid(alb, np.full((tile_size, tile_size), 0.72, dtype=np.float32), ev_val=0.52)

    # 3b) 旱坞船舶上方原版独立桅桁 (78..80, 90..92)：TOPDOWN_SHIP_RECTS[3] 已渲染完整 4×3 卡拉克正放船，清除上方浮空旧桅杆，直接衔接无缝沙滩
    if t_id in (78, 79, 80, 90, 91, 92):
        return c.stone_canvas(), np.zeros((tile_size, tile_size), dtype=np.float32), c.em_map, np.zeros((tile_size, tile_size), dtype=np.float32), np.full((tile_size, tile_size), 0.08, dtype=np.float32)

    # 3c) 热带椰树冠、无影椰干与蓬松丛林灌木群 (144..146, 215..217, 225..239 -> 三行统一世界坐标椰树 + 无影对齐树干 + 自然多尺度有机灌木)
    if t_id in (144, 145, 146, 215, 216, 217, 225, 226, 227, 228, 229, 230, 231, 232, 233, 234, 235, 236, 237, 238, 239):
        sand_bg = c.stone_canvas()
        palm_dk = np.array([26.0, 72.0, 36.0], dtype=np.float32)
        palm_md = np.array([46.0, 106.0, 52.0], dtype=np.float32)
        palm_hi = np.array([76.0, 142.0, 66.0], dtype=np.float32)
        trunk_c = np.array([124.0, 88.0, 56.0], dtype=np.float32)

        # 144..146/229..231 多尺度无缝有机热带灌木 + 215..228/237..239 连片可无缝拼接棕榈林冠 + 232..236 树干衔接
        rng_b = np.random.default_rng(325)
        low_n = gaussian_filter(rng_b.normal(0.0, 1.0, (tile_size, tile_size)).astype(np.float32), sigma=10.0 * sc, mode="wrap")
        mid_n = gaussian_filter(rng_b.normal(0.0, 1.0, (tile_size, tile_size)).astype(np.float32), sigma=4.2 * sc, mode="wrap")
        hi_n = gaussian_filter(rng_b.normal(0.0, 1.0, (tile_size, tile_size)).astype(np.float32), sigma=1.8 * sc, mode="wrap")
        n_mix = (low_n / max(0.05, float(np.std(low_n)))) * 0.45 + (mid_n / max(0.05, float(np.std(mid_n)))) * 0.40 + (hi_n / max(0.05, float(np.std(hi_n)))) * 0.15
        bush_rgb = np.where(
            n_mix[:, :, None] > 0.38, palm_hi[None, None, :], np.where(n_mix[:, :, None] > -0.35, palm_md[None, None, :], palm_dk[None, None, :])
        ).astype(np.float32)
        bush_rgb = np.clip(bush_rgb * (0.92 + 0.12 * n_mix[:, :, None]), 18.0, 224.0).astype(np.float32)
        h_bush = np.clip(0.54 + 0.14 * n_mix, 0.36, 0.76).astype(np.float32)

        if t_id == 228:
            # 228 密林腹地满格无缝有机椰林树冠（水平/垂直与 216/226/238 完全同源无缝）
            return _ret_solid(bush_rgb, np.clip(h_bush + 0.16, 0.48, 0.90).astype(np.float32), ev_val=0.78)

        if t_id in (215, 216, 217, 225, 226, 227, 237, 238, 239):
            if t_id in (215, 216, 217):
                pr, pc = 0, t_id - 215
            elif t_id in (225, 226, 227):
                pr, pc = 1, t_id - 225
            else:
                pr, pc = 2, t_id - 237
            wx = xx_g + float(pc * tile_size)
            wy = yy_g + float(pr * tile_size)
            dx_p = (wx - 192.0 * sc) / (172.0 * sc)
            dy_p = (wy - 172.0 * sc) / (168.0 * sc)
            ang = np.arctan2(dy_p, dx_p)
            r_n = np.hypot(dx_p, dy_p)
            lobe = 0.78 + 0.21 * np.cos(ang * 11.0 + np.sin(r_n * 3.0) * 0.35)
            in_frond = r_n <= lobe
            rib = np.cos(ang * 11.0)
            shade = np.clip(0.56 + 0.30 * (-(dy_p * 0.45 + dx_p * 0.35)) + 0.22 * rib, 0.22, 1.12)
            f_rgb = np.where(shade[:, :, None] > 0.74, palm_hi, np.where(shade[:, :, None] > 0.44, palm_md, palm_dk))
            f_rgb = np.clip(f_rgb * (0.86 + 0.20 * shade[:, :, None]), 18.0, 224.0).astype(np.float32)
            h_f = np.where(in_frond, 0.78 + 0.14 * np.clip(1.0 - r_n, 0.0, 1.0), 0.0).astype(np.float32)
            mask = in_frond.copy()
            trunk_x = 186.0 * sc
            in_tr = (np.abs(wx - trunk_x) <= 18.0 * sc) & (wy >= 164.0 * sc) & ~in_frond
            ring = 0.85 + 0.22 * np.sin(wy * (2.0 * np.pi / (22.0 * sc)))
            cy_sh = 1.0 - 0.34 * np.clip((wx - trunk_x) / (18.0 * sc), -0.4, 1.0)
            t_rgb = np.clip(trunk_c[None, None, :] * ring[:, :, None] * cy_sh[:, :, None], 22.0, 220.0)
            f_rgb = np.where(in_tr[:, :, None], t_rgb, f_rgb)
            h_f = np.where(in_tr, 0.68, h_f)
            mask |= in_tr
            sm = gaussian_filter(mask.astype(np.float32), sigma=1.1 * sc, mode="nearest")
            alb_o = sand_bg * (1.0 - sm[:, :, None]) + f_rgb * sm[:, :, None]
            ev_o = np.where(sm > 0.42, 0.78, 0.0).astype(np.float32)
            return alb_o.astype(np.float32), h_f, c.em_map, ev_o, np.full((tile_size, tile_size), 0.06, dtype=np.float32)

        if t_id in (235, 236):
            wx = xx_g + (0.0 if t_id == 235 else float(tile_size))
            trunk_cx = 186.0 * sc
            in_tr = np.abs(wx - trunk_cx) <= 18.0 * sc
            ring = 0.85 + 0.22 * np.sin(yy_g * (2.0 * np.pi / (22.0 * sc)))
            cy_sh = 1.0 - 0.34 * np.clip((wx - trunk_cx) / (18.0 * sc), -0.4, 1.0)
            tr_rgb = np.clip(trunk_c[None, None, :] * ring[:, :, None] * cy_sh[:, :, None], 22.0, 220.0)
            sm = gaussian_filter(in_tr.astype(np.float32), sigma=1.0 * sc, mode="nearest")
            alb_o = sand_bg * (1.0 - sm[:, :, None]) + tr_rgb * sm[:, :, None]
            return alb_o.astype(np.float32), np.where(in_tr, 0.68, 0.0).astype(np.float32), c.em_map, np.where(sm > 0.45, 0.72, 0.0).astype(np.float32), np.full((tile_size, tile_size), 0.08, dtype=np.float32)

        if t_id in (232, 233, 234):
            # 232/233/234 位于树冠下方、灌木上方：232/234 为纯沙滩，233 为贯穿衔接 236 与 230 的棕榈树干！
            alb_o = sand_bg.copy()
            in_b = np.zeros((tile_size, tile_size), dtype=bool)
            sm = np.zeros((tile_size, tile_size), dtype=np.float32)
            if t_id == 233:
                trunk_cx = 58.0 * sc
                in_tr = np.abs(xx_g - trunk_cx) <= 18.0 * sc
                ring = 0.85 + 0.22 * np.sin(yy_g * (2.0 * np.pi / (22.0 * sc)))
                cy_sh = 1.0 - 0.34 * np.clip((xx_g - trunk_cx) / (18.0 * sc), -0.4, 1.0)
                tr_rgb = np.clip(trunk_c[None, None, :] * ring[:, :, None] * cy_sh[:, :, None], 22.0, 220.0)
                sm = gaussian_filter(in_tr.astype(np.float32), sigma=0.9 * sc, mode="nearest")
                alb_o = sand_bg * (1.0 - sm[:, :, None]) + tr_rgb * sm[:, :, None]
                in_b = in_tr
            return alb_o.astype(np.float32), np.where(in_b, 0.68, 0.0).astype(np.float32), c.em_map, np.where(sm > 0.45, 0.72, 0.0).astype(np.float32), np.full((tile_size, tile_size), 0.08, dtype=np.float32)

        if t_id in (229, 230, 231, 144, 145, 146):
            # 144..146 底座铺满 grass_canvas() 与周围 t2/t5/t6/t0/t3/t1 无缝融合；229..231 顶缘按统一弧线平缓衔接 t11/t5 与 t9/t3，彻底消除白沙方缺口
            if t_id in (144, 145, 146):
                g_bg_b = c.grass_canvas()
                row_b = 1
                col_b = {144: 0, 145: 1, 146: 2}[t_id]
            else:
                row_b = 0
                col_b = {229: 0, 230: 1, 231: 2}[t_id]
                wx_b = xx_g + float(col_b * tile_size)
                g_top = 6.0 * sc + 14.0 * sc * (np.abs(wx_b - 192.0 * sc) / (192.0 * sc)) ** 1.4 + 4.0 * sc * n_mix
                in_g = yy_g >= g_top
                g_w = gaussian_filter(in_g.astype(np.float32), sigma=2.0 * sc, mode="nearest")
                g_bg_b = c.stone_canvas() * (1.0 - g_w[:, :, None]) + c.grass_canvas() * g_w[:, :, None]

            wy_b = yy_g + float(row_b * tile_size)
            if col_b == 1:
                dx_b = np.zeros_like(xx_g)
            elif col_b == 0:
                dx_b = (float(tile_size) - xx_g) / (114.0 * sc)
            else:
                dx_b = xx_g / (114.0 * sc)
            dy_b = (wy_b - 118.0 * sc) / (94.0 * sc)
            in_b = np.hypot(dx_b, dy_b) <= (1.0 + 0.08 * n_mix)
            sm = gaussian_filter(in_b.astype(np.float32), sigma=1.6 * sc, mode="nearest")
            alb_o = g_bg_b * (1.0 - sm[:, :, None]) + bush_rgb * sm[:, :, None]
            if t_id == 230:
                trunk_cx = 58.0 * sc
                in_tr_top = (np.abs(xx_g - trunk_cx) <= 18.0 * sc) & (yy_g <= 54.0 * sc)
                ring = 0.85 + 0.22 * np.sin(yy_g * (2.0 * np.pi / (22.0 * sc)))
                cy_sh = 1.0 - 0.34 * np.clip((xx_g - trunk_cx) / (18.0 * sc), -0.4, 1.0)
                tr_rgb = np.clip(trunk_c[None, None, :] * ring[:, :, None] * cy_sh[:, :, None], 22.0, 220.0)
                tr_sm = gaussian_filter(in_tr_top.astype(np.float32), sigma=0.9 * sc, mode="nearest")
                alb_o = alb_o * (1.0 - tr_sm[:, :, None]) + tr_rgb * tr_sm[:, :, None]
                in_b = in_b | in_tr_top
                sm = np.maximum(sm, tr_sm)
            return alb_o.astype(np.float32), np.where(in_b, h_bush, 0.0).astype(np.float32), c.em_map, np.where(sm > 0.45, 0.55, 0.0).astype(np.float32), np.full((tile_size, tile_size), 0.05, dtype=np.float32)
        return _ret_solid(bush_rgb, h_bush, ev_val=0.55)

    # 4) 热带棕榈茅草高脚木屋群落 (167..183, 191..224 + 37, 38)
    if t_id >= 167 or t_id in (37, 38):
        rng_st = np.random.default_rng(380 + t_id)
        fib = gaussian_filter(rng_st.normal(0.0, 1.0, (tile_size, tile_size)).astype(np.float32), sigma=(6.5 * sc, 1.1 * sc), mode="wrap")
        fib = fib / max(0.05, float(np.std(fib))) * 9.5
        straw_row = ((yy_g % (30.0 * sc)) / (30.0 * sc))
        thatch_alb = np.clip(straw_col[None, None, :] * (1.06 - straw_row[:, :, None] * 0.22) + fib[:, :, None], 22.0, 238.0).astype(np.float32)
        seam_r = (straw_row > 0.90)
        thatch_alb[seam_r] = straw_shd * 0.85

        # 屋檐与坡顶茅草 (167..171, 179..183 -> 平滑解析多边形斜坡，彻底根除 8px 锯齿狗啃洞!)
        if t_id in (167, 168, 169, 170, 171, 179, 180, 181, 182, 183, 191, 192, 193, 194, 195):
            alb = thatch_alb.copy()
            if t_id in (191, 192, 193, 194, 195):
                res = teak_alb.copy()
                eave_h = px(66)
                scallop = eave_h + 6.0 * sc * np.abs(np.sin(xx_g * np.pi / (18.0 * sc)))
                in_eave = yy_g < scallop
                res = np.where(in_eave[:, :, None], thatch_alb, teak_alb)
                eave_ao = np.exp(-np.maximum(0.0, yy_g - scallop) / (10.0 * sc)) * (yy_g >= scallop) * 0.44
                res *= (1.0 - eave_ao[:, :, None])
                if t_id == 191:
                    c.draw_block(res, 0, eave_h, px(24), tile_size, mahog_col * 0.92)
                elif t_id == 195:
                    c.draw_block(res, tile_size - px(24), eave_h, tile_size, tile_size, mahog_col * 0.92)
                return _ret_solid(res, np.full((tile_size, tile_size), 0.78, dtype=np.float32))
            if t_id in (167, 168, 170, 171, 179, 180, 182, 183):
                # 二排攒尖四坡屋顶解析轮廓: row 0 = (167,168,181,169,170,171), row 1 = (179,180,181,181,182,183)
                is_top_row = t_id in (167, 168, 170, 171)
                is_left = t_id in (167, 168, 179, 180)
                is_outer = t_id in (167, 171, 179, 183)
                u = xx_g if is_left else (float(tile_size) - 1.0 - xx_g)
                if is_top_row:
                    # 167/171 为纯沙滩退让；168/170 从 (28,128) 平直攀升至顶脊 (128,18) 并向右延伸脊梁
                    if is_outer:
                        return c.stone_canvas(), np.zeros((tile_size, tile_size), dtype=np.float32), c.em_map, np.zeros((tile_size, tile_size), dtype=np.float32), np.full((tile_size, tile_size), 0.08, dtype=np.float32)
                    slope_y = (128.0 - 124.0 * np.clip((u - 28.0 * sc) / (100.0 * sc), 0.0, 1.0)) * sc
                    in_r = (u >= 28.0 * sc) & (yy_g >= slope_y) & (yy_g >= px(4))
                    c.draw_block(alb, px(108) if is_left else 0, px(4), tile_size if is_left else tile_size - px(108), px(20), mahog_col * 0.96)
                else:
                    # 179 从 (0,128)->(128,28)，180 从 (0,28)->(28,0) 与 168 严丝合缝闭环无三角缺口！
                    u_w = u + (0.0 if is_outer else float(tile_size))
                    slope_y = (128.0 - 100.0 * np.clip(u_w / (156.0 * sc), 0.0, 1.0)) * sc
                    in_r = yy_g >= slope_y
                sm = gaussian_filter(in_r.astype(np.float32), sigma=1.1 * sc, mode="nearest")
                alb_o, h_o, ev_o, sp_o = c.composite_ground(alb, np.where(in_r, 0.82, 0.0).astype(np.float32), smooth_mask_big=sm, ground_spec=0.08)
                return alb_o, h_o, c.em_map, ev_o, sp_o
            c.draw_block(alb, 0, px(4), tile_size, px(20), mahog_col * 0.96)
            return _ret_solid(alb, np.full((tile_size, tile_size), 0.80, dtype=np.float32))

        # 高脚屋中央竹木门槛入口 (199, 200 -> 与下方 24/29 踏步梯无缝对齐!)
        if t_id in (199, 200):
            alb, h_map = c.paint_arch_half(
                teak_alb, np.full((tile_size, tile_size), 0.72, dtype=np.float32),
                is_left=(t_id == 199), r_in_px=96.0, r_out_px=122.0,
                horseshoe=False, fill_style="door_top", wood_col=mahog_col,
                accent_col=np.array([178.0, 146.0, 92.0], dtype=np.float32),
            )
            return _ret_solid(alb, h_map)

        # 高脚屋通风花窗 (201, 202)
        if t_id in (201, 202):
            alb, h_map = c.paint_twin_windows(teak_alb, np.full((tile_size, tile_size), 0.72, dtype=np.float32), style="shutter", wood_col=mahog_col)
            return _ret_solid(alb, h_map)

        # 高脚屋底排架空木桩地板 (218..222 -> 统一归入底层高脚木桩，223/224/38 归入廊墙下层!)
        if t_id in (218, 219, 220, 221, 222):
            alb_g = c.stone_canvas()
            c.draw_block(alb_g, 0, 0, tile_size, px(38), mahog_col * 0.85, top_hi=1.06, bot_sh=0.72)
            for px_leg in (px(14), px(60), px(106)):
                c.draw_block(alb_g, px_leg, px(34), px_leg + px(16), tile_size - px(8), teak_dk * 1.10)
            stilt_ao = np.exp(-np.maximum(0.0, yy_g - 38.0 * sc) / (14.0 * sc)) * (yy_g >= 38.0 * sc) * 0.34
            alb_g *= (1.0 - stilt_ao[:, :, None])
            return alb_g, np.where(yy_g < px(42), 0.65, 0.24).astype(np.float32), c.em_map, np.where(yy_g < px(42), 0.55, 0.0).astype(np.float32), np.full((tile_size, tile_size), 0.08, dtype=np.float32)

        # 高脚屋柚木立柱墙体 (196..198, 204..214, 223, 224, 37, 38)
        alb = teak_alb.copy()
        for vx in range(px(14), tile_size, px(44)):
            c.draw_block(alb, vx, 0, vx + px(14), tile_size, mahog_col * 0.94)
        c.draw_block(alb, 0, tile_size - px(26), tile_size, tile_size, mahog_col * 1.02)
        if t_id in (37, 38, 208, 209, 210, 211, 212, 214, 223, 224):
            return _ret_solid(alb, np.full((tile_size, tile_size), 0.74, dtype=np.float32))
        alb, h_map, ev, sp = c.composite_ground(alb, np.full((tile_size, tile_size), 0.74, dtype=np.float32), ground_spec=0.08)
        return alb, h_map, c.em_map, ev, sp

    return None


def paint_set6_architecture(
    t_id: int,
    tile_idx16: np.ndarray,
    outer_bg: np.ndarray,
    outer_sand: np.ndarray,
    outer_grass: np.ndarray,
    stone_ref: np.ndarray,
    grass_ref: np.ndarray,
    tile_size: int = 128,
    stone_tile: np.ndarray | None = None,
    grass_tile: np.ndarray | None = None,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray] | None:
    """Set 6（霍尔木兹 / 第乌 / 卡利卡特等波斯印度荒漠绿洲港）128×128 手绘蜂窝赭瓦民居、双层波斯拱门、四跨尖拱宫堡与莫卧儿葱头白玉穹顶重绘。"""
    skip_tids = (
        {82, 92, 93, 94, 95, 103, 104, 105, 106, 107, 108, 115, 116, 117, 118, 119, 120, 127, 128, 129, 130, 131, 132, 136, 137, 138, 139, 140, 141, 142, 143, 144}
        | {109, 110, 111, 121, 122, 123, 133, 134, 135}
        | {80, 90, 91, 145, 146, 147, 156, 157, 158, 159}
    )
    if t_id in skip_tids or t_id < 16 or (23 <= t_id <= 46 and t_id not in (24, 25, 26)):
        return None

    ochre_col = np.array([206.0, 174.0, 126.0], dtype=np.float32)
    ochre_mortar = np.array([142.0, 114.0, 78.0], dtype=np.float32)
    terra_col = np.array([162.0, 106.0, 62.0], dtype=np.float32)
    terra_shd = np.array([104.0, 64.0, 36.0], dtype=np.float32)
    marble_col = np.array([228.0, 222.0, 208.0], dtype=np.float32)
    marble_shd = np.array([162.0, 156.0, 144.0], dtype=np.float32)
    trim_col = np.array([224.0, 210.0, 182.0], dtype=np.float32)
    trim_shd = np.array([154.0, 140.0, 116.0], dtype=np.float32)
    trim_dark = np.array([86.0, 72.0, 56.0], dtype=np.float32)
    gold_col = np.array([224.0, 184.0, 88.0], dtype=np.float32)
    cedar_col = np.array([138.0, 84.0, 44.0], dtype=np.float32)
    cobalt_door = np.array([48.0, 82.0, 134.0], dtype=np.float32)

    c = _ArchCtx(tile_size, outer_bg, outer_grass, stone_ref, grass_ref, trim_col, trim_shd, trim_dark, stone_tile=stone_tile, grass_tile=grass_tile)
    px, sc, xx_g, yy_g = c.px, c.sc, c.xx_g, c.yy_g
    wall_alb, wall_h = _make_ashlar_tile(tile_size, ochre_col, ochre_mortar, seed=61)

    def _ret_solid(alb_arr, h_arr, ev_val=0.85):
        return alb_arr, h_arr, c.em_map, np.full((tile_size, tile_size), ev_val, dtype=np.float32), np.where(c.em_map > 0.25, 0.78, 0.24).astype(np.float32)

    if t_id in (16, 18, 19, 23):
        alb = c.stone_canvas()
        portal_ao = np.exp(-yy_g / (16.0 * sc)) * 0.26
        alb *= (1.0 - portal_ao[:, :, None])
        return alb, np.zeros((tile_size, tile_size), dtype=np.float32), c.em_map, np.zeros((tile_size, tile_size), dtype=np.float32), np.full((tile_size, tile_size), 0.08, dtype=np.float32)

    # 1) 赭陶蜂窝平顶屋顶 (47..49, 59..61, 71..73) & 墙体双层拱门与条纹敞开市集
    if t_id in (47, 48, 49, 59, 60, 61, 71, 72, 73):
        alb, h_map = c.paint_roof_frame(
            terra_col, terra_shd, seed=62,
            left=(t_id in (47, 59, 71)), right=(t_id in (49, 61, 73)),
            top=(t_id in (47, 48, 49)), bottom=(t_id in (71, 72, 73)),
        )
        alb, h_map, ev, sp = c.composite_ground(alb, h_map, ground_spec=0.08)
        return alb, h_map, c.em_map, ev, sp

    if t_id in (50, 51, 52, 53, 54, 55):
        alb, h_map = c.paint_eave_band(wall_alb, wall_h, terra_col, terra_shd, seed=62, left_quoin=(t_id in (50, 53)), right_quoin=(t_id in (52, 55)))
        return _ret_solid(alb, h_map)

    if t_id in (62, 63, 64, 65, 74, 75, 76, 85, 86, 87, 89, 97, 99, 66):
        if t_id == 63:
            alb, h_map = c.paint_shaded_bay(wall_alb, side="mid", wood_col=cedar_col)
            c.draw_block(alb, 0, 0, px(22), tile_size, trim_col * 0.96)
            c.draw_block(alb, tile_size - px(22), 0, tile_size, tile_size, trim_col * 0.94)
            return _ret_solid(alb, h_map)
        alb, h_map = c.paint_quoined_wall(wall_alb, wall_h, left=(t_id in (62, 74, 87, 97)), right=(t_id in (64, 76, 89, 99)), plinth=(t_id in (74, 75, 76)))
        if t_id == 66:
            d_r = np.hypot(xx_g - 64.0 * sc, yy_g - 64.0 * sc)
            alb[d_r <= 30.0 * sc] = gold_col
            alb[d_r <= 18.0 * sc] = np.array([154.0, 74.0, 52.0], dtype=np.float32)
        alb, h_map, ev, sp = c.composite_ground(alb, h_map, ground_spec=0.08)
        return alb, h_map, c.em_map, ev, sp

    if t_id in (68, 69):
        alb, h_map = c.paint_door_leaf(wall_alb, is_left=(t_id == 68), wood_col=cedar_col, is_arched_top=False, brass_ring=True, tier="upper")
        return _ret_solid(alb, h_map)

    if t_id in (100, 101, 102):
        if t_id == 101:
            alb, h_map = c.paint_arch_span(
                wall_alb, wall_h, r_in_px=96.0, r_out_px=124.0,
                fill_style="door_top", wood_col=cedar_col, accent_col=gold_col * 0.85,
            )
            return _ret_solid(alb, h_map)
        # 100 / 102 与下方 56 / 57 (或 68 / 69) 合为完整双层波斯拱顶雕木大门
        alb, h_map = c.paint_arch_half(
            wall_alb, wall_h, is_left=(t_id == 100), r_in_px=96.0, r_out_px=124.0,
            horseshoe=False, fill_style="door_top", wood_col=cedar_col, accent_col=gold_col * 0.85,
        )
        return _ret_solid(alb, h_map)

    if t_id in (112, 113, 114):
        role = "left" if t_id == 112 else ("right" if t_id == 114 else "mid")
        alb, h_map = c.paint_awning(
            wall_alb, wall_h, role=role,
            stripe_a=np.array([224.0, 212.0, 186.0], dtype=np.float32),
            stripe_b=np.array([158.0, 102.0, 58.0], dtype=np.float32),
        )
        return _ret_solid(alb, h_map)

    if t_id in (124, 126, 239):
        side = "left" if t_id == 124 else ("right" if t_id == 126 else "mid")
        alb, h_map = c.paint_shaded_bay(wall_alb, side=side, wood_col=cedar_col)
        return _ret_solid(alb, h_map, ev_val=0.45)

    if t_id in (56, 57):
        alb, h_map = c.paint_door_leaf(wall_alb, is_left=(t_id == 56), wood_col=cedar_col, is_arched_top=False, brass_ring=True, tier="upper")
        return _ret_solid(alb, h_map)

    if t_id in (17, 20, 21, 22, 24, 25, 26, 77, 78, 79, 81, 88, 98):
        if t_id in (17, 22):
            return c.paint_door_leaf_lower(wall_alb, is_left=(t_id == 17), wood_col=cedar_col, plinth=True, ground_spec=0.08)
        if t_id in (21, 26):
            # 莫卧儿宫门下方入口台阶与深影门槽（无错位小白块）
            alb = c.stone_canvas()
            portal_ao = np.exp(-yy_g / (24.0 * sc)) * 0.42
            alb *= (1.0 - portal_ao[:, :, None])
            c.draw_block(alb, px(8), px(10), tile_size - px(8), px(34), trim_col * 0.92, top_hi=1.08, bot_sh=0.82)
            c.draw_block(alb, px(4), px(42), tile_size - px(4), px(66), trim_col * 0.90, top_hi=1.06, bot_sh=0.82)
            h_map = np.where((yy_g >= px(10)) & (yy_g <= px(66)), 0.34, 0.0).astype(np.float32)
            ev = np.where((yy_g >= px(10)) & (yy_g <= px(66)), 0.18, 0.0).astype(np.float32)
            return alb, h_map, c.em_map, ev, np.full((tile_size, tile_size), 0.08, dtype=np.float32)
        if t_id in (20, 24, 25):
            alb = c.stone_canvas()
            portal_ao = np.exp(-yy_g / (14.0 * sc)) * 0.30
            alb *= (1.0 - portal_ao[:, :, None])
            h_map = np.zeros((tile_size, tile_size), dtype=np.float32)
            ev = np.zeros((tile_size, tile_size), dtype=np.float32)
            if t_id == 24:
                c.draw_block(alb, tile_size - px(28), 0, tile_size - px(8), px(64), trim_col * 0.96)
                h_map[:px(64), tile_size - px(28):tile_size - px(8)], ev[:px(64), tile_size - px(28):tile_size - px(8)] = 0.82, 0.85
            sp = np.where(ev > 0.4, 0.24, 0.08).astype(np.float32)
            return alb, h_map, c.em_map, ev, sp
        if t_id in (81, 88, 98):
            alb = c.stone_canvas()
            c.draw_block(alb, px(44), 0, px(84), tile_size, trim_col * 0.96)
            return alb, np.where((xx_g >= px(44)) & (xx_g <= px(84)), 0.70, 0.0).astype(np.float32), c.em_map, np.where((xx_g >= px(44)) & (xx_g <= px(84)), 0.42, 0.0).astype(np.float32), np.full((tile_size, tile_size), 0.08, dtype=np.float32)

    # 2) 莫卧儿白玉葱头大穹顶 (180..182, 190..192, 201..203, 213..215) -> 严格 3×4 世界坐标平滑拼接
    if t_id in (180, 181, 182, 190, 191, 192, 201, 202, 203, 213, 214, 215):
        dr_i, dc_i = {
            180: (0, 0), 181: (0, 1), 182: (0, 2),
            190: (1, 0), 191: (1, 1), 192: (1, 2),
            201: (2, 0), 202: (2, 1), 203: (2, 2),
            213: (3, 0), 214: (3, 1), 215: (3, 2),
        }[t_id]
        gx_d = xx_g + float(dc_i * tile_size)
        gy_d = yy_g + float(dr_i * tile_size)
        cx_d = 192.0 * sc
        rib = 0.90 + 0.14 * np.cos((gx_d - cx_d) * np.pi / (24.0 * sc))
        m_alb, _ = _make_shingle_tile(tile_size, marble_col, marble_shd, seed=64)
        m_alb = np.clip(m_alb * rib[:, :, None], 24.0, 240.0)
        if dr_i in (0, 1):
            # 葱头饱满光滑白色玉顶 (cy=210, rx=164, ry=142) + 顶部金刹宝顶
            g_rgb = c.ground_rgb()
            in_rod = (np.abs(gx_d - cx_d) <= 7.0 * sc) & (gy_d >= 16.0 * sc) & (gy_d <= 98.0 * sc)
            in_finial = np.hypot((gx_d - cx_d) / (18.0 * sc), (gy_d - 64.0 * sc) / (22.0 * sc)) < 1.0
            dome_d = np.hypot((gx_d - cx_d) / (178.0 * sc), (gy_d - 224.0 * sc) / (144.0 * sc))
            in_dome = np.clip((1.0 - dome_d) / 0.025 + 0.5, 0.0, 1.0)
            alb = g_rgb * (1.0 - in_dome[:, :, None]) + m_alb * in_dome[:, :, None]
            alb[in_rod | in_finial] = gold_col
            ev = np.where((in_dome > 0.45) | in_rod | in_finial, 0.85, 0.0).astype(np.float32)
            h_map = np.where(ev > 0.4, 0.86, 0.0).astype(np.float32)
            sp = np.where(ev > 0.4, 0.24, 0.08).astype(np.float32)
            return alb, h_map, c.em_map, ev, sp
        # dr_i 2..3: 白玉穹顶鼓座窗台 & 基座墙
        alb = wall_alb.copy()
        if dr_i == 2:
            alb[:px(54), :] = m_alb[:px(54), :]
            c.draw_block(alb, 0, px(50), tile_size, px(70), trim_col * 1.02)
        else:
            c.draw_block(alb, 0, 0, tile_size, px(24), trim_col * 0.96)
            for wx in (px(24), px(64), px(104)):
                in_w = (np.abs(xx_g - wx) < px(10)) & (yy_g >= px(42)) & (yy_g <= px(100))
                alb[in_w] = cobalt_door
        return _ret_solid(alb, wall_h)

    # 3) 波斯/印度大型砂岩宫堡、四列连续对齐伊万尖拱宫门与双层雪松木门 (148..179, 183, 187..189, 193..239)
    if t_id >= 148:
        # 177/178 兼作柯钦堡独立门拱顶与王宫内门拱顶；183/204 兼作锡兰造船厂上层双开门与王宫双开门
        if t_id in (177, 178):
            return _ret_solid(*c.paint_arch_half(wall_alb, wall_h, is_left=(t_id == 177), r_in_px=96.0, r_out_px=124.0, horseshoe=False, fill_style="door_top", wood_col=cedar_col, accent_col=gold_col * 0.85))
        if t_id in (183, 204):
            return _ret_solid(*c.paint_door_leaf(wall_alb, is_left=(t_id == 183), wood_col=cedar_col, is_arched_top=False, brass_ring=True, tier="upper"))

        # 4×4 世界坐标对齐王宫外框 ([152..155] / [164..167] / [176, _, _, 179] / [188, _, _, 189])
        mughal_portal = {
            152: (0, 0), 153: (0, 1), 154: (0, 2), 155: (0, 3),
            164: (1, 0), 165: (1, 1), 166: (1, 2), 167: (1, 3),
            176: (2, 0), 179: (2, 3),
            188: (3, 0), 189: (3, 3),
        }
        if t_id in mughal_portal:
            pr, pc = mughal_portal[t_id]
            alb, h_map = wall_alb.copy(), wall_h.copy()
            gx_w = xx_g + float(pc * tile_size)
            gy_w = yy_g + float(pr * tile_size)
            cx_w, cy_w = 256.0 * sc, 230.0 * sc
            # 莫卧儿尖瓣外框大拱 (spanning row 0..1 above standalone inner door arch 177/178)
            d_in = np.hypot((np.abs(gx_w - cx_w) + 18.0 * sc) / (148.0 * sc + 18.0 * sc), np.maximum(0.0, cy_w - gy_w) / (192.0 * sc))
            d_out = np.hypot((np.abs(gx_w - cx_w) + 18.0 * sc) / (178.0 * sc + 18.0 * sc), np.maximum(0.0, cy_w - gy_w) / (216.0 * sc))
            in_cav = (gy_w <= cy_w) & (d_in < 1.0)
            in_ring = (~in_cav) & (gy_w <= cy_w + 4.0 * sc) & (d_out < 1.0)
            # 凹雕伊万拱额（暖深砂岩底 + 金砂辐射几何雕花）
            alb[in_cav] = ochre_mortar * 0.56
            ang = np.arctan2(cy_w - gy_w, gx_w - cx_w)
            rad_d = np.hypot(gx_w - cx_w, cy_w - gy_w)
            lattice = in_cav & (
                (np.abs(np.cos(ang * 8.0)) > 0.90)
                | (np.abs((rad_d / (26.0 * sc)) % 1.0 - 0.5) < 0.08)
                | (np.abs(gx_w - cx_w) < 3.5 * sc)
            )
            alb[lattice] = gold_col * 0.78
            # 拱环与放射券石缝
            alb[in_ring] = trim_col * 0.98
            voussoir = in_ring & (np.abs(np.sin(ang * 14.0)) > 0.94)
            alb[voussoir] = trim_shd * 0.85
            # 横向雕刻楣梁（收口在 244*sc，留出底部 12px wall_alb 自然衔接 177/178）
            lintel = (gx_w >= 86.0 * sc) & (gx_w <= 426.0 * sc) & (gy_w >= cy_w) & (gy_w <= cy_w + 14.0 * sc)
            alb[lintel] = trim_col * 0.94
            h_map[lintel] = 0.84
            # 两侧立柱与柱头/柱础
            pilaster_x = ((gx_w >= 80.0 * sc) & (gx_w <= 114.0 * sc)) | ((gx_w >= 398.0 * sc) & (gx_w <= 432.0 * sc))
            pilaster = pilaster_x & (gy_w >= cy_w + 14.0 * sc)
            flute = pilaster & ((np.abs(((gx_w - 80.0 * sc) / (11.0 * sc)) % 1.0 - 0.5) > 0.34))
            alb[pilaster] = trim_col * 0.92
            alb[flute] = trim_shd * 0.88
            cap_base = pilaster_x & (((gy_w >= cy_w + 14.0 * sc) & (gy_w <= cy_w + 26.0 * sc)) | (gy_w >= 492.0 * sc))
            alb[cap_base] = trim_col * 0.99
            h_map[pilaster | cap_base] = 0.82
            # 顶部檐口与拱肩圆徽 (row 0)
            if pr == 0:
                c.draw_block(alb, 0, 0, tile_size, px(18), gold_col * 0.86)
                c.draw_block(alb, 0, px(18), tile_size, px(22), trim_shd * 0.90)
                if pc in (0, 3):
                    mx = 58.0 * sc if pc == 0 else 454.0 * sc
                    med = (~in_ring) & (~in_cav) & (np.hypot(gx_w - mx, gy_w - 64.0 * sc) < 16.0 * sc)
                    alb[med] = gold_col * 0.82
            h_map[in_ring] = 0.88
            h_map[in_cav] = 0.44
            return _ret_solid(alb, h_map)

        # 暖金砂岩城堡垛口女儿墙、八角城堡斜削转角与平台露台 (198, 210, 211, 216..231 + 148..151, 160..162, 172..174, 193, 194, 187)
        if t_id in (198, 210, 211, 216, 217, 218, 219, 224, 225, 226, 228, 229, 230, 231):
            alb, h_map = wall_alb.copy(), wall_h.copy()
            terrace_c = np.array([174.0, 152.0, 118.0], dtype=np.float32)
            # 城堡内部平台 (225) 为暖沙石板铺装，顶部垛口行 (198, 216..219, 224, 226, 228..230) 绘伊斯兰圆拱砂岩垛口
            if t_id == 225:
                alb = np.clip(wall_alb * 0.94 + terrace_c * 0.06, 24.0, 238.0)
            elif t_id in (210, 211):
                c.draw_block(alb, 0, px(8), tile_size, px(36), trim_col * 0.98, top_hi=1.10, bot_sh=0.84)
                for sx in range(0, tile_size, px(32)):
                    c.draw_block(alb, sx + px(8), px(46), sx + px(22), px(96), trim_shd * 0.88)
            elif t_id in (198, 216, 217, 218, 219, 226, 228, 229, 230):
                # 城垛顶部平滑圆头砂岩齿墙（仅顶部城垛，224 保持纯墙面）
                c.draw_block(alb, 0, px(32), tile_size, px(54), trim_col * 0.96)
                for mx in range(0, tile_size, px(32)):
                    c.draw_block(alb, mx + px(4), px(6), mx + px(22), px(34), trim_col * 1.02, top_hi=1.10, bot_sh=0.86)
                    c.draw_block(alb, mx + px(22), px(14), mx + px(32), px(34), trim_shd * 0.88)
            sm_mask = None
            if t_id in (216, 217):
                edge_y = (124.0 - (xx_g / sc) * 0.72) * sc if t_id == 216 else (32.0 - (xx_g / sc) * 0.35) * sc
                sm_mask = np.clip((yy_g - edge_y) / (2.2 * sc) + 0.5, 0.0, 1.0)
            elif t_id in (218, 219):
                edge_y = (18.0 + (xx_g / sc) * 0.55) * sc if t_id == 218 else (28.0 + (xx_g / sc) * 0.72) * sc
                sm_mask = np.clip((yy_g - edge_y) / (2.2 * sc) + 0.5, 0.0, 1.0)
            elif t_id == 221:
                sm_mask = np.clip((xx_g - (20.0 * sc + yy_g * 0.48)) / (2.2 * sc) + 0.5, 0.0, 1.0)
            alb, h_map, ev, sp = c.composite_ground(alb, h_map, smooth_mask_big=sm_mask, ground_spec=0.08)
            return alb, h_map, c.em_map, ev, sp

        if t_id in (209, 212):
            alb, h_map = c.paint_quoined_wall(
                wall_alb, wall_h, left=False, right=False, plinth=True,
            )
            px_l = (tile_size - px(26), tile_size) if t_id == 209 else (0, px(26))
            c.draw_block(alb, px_l[0], 0, px_l[1], tile_size, trim_col * 0.96, top_hi=1.06, bot_sh=0.82)
            return _ret_solid(alb, h_map)

        alb, h_map = c.paint_quoined_wall(
            wall_alb, wall_h,
            left=(t_id in (148, 160, 172, 193, 220, 232, 168)),
            right=(t_id in (151, 163, 175, 187, 223, 235, 171)),
            plinth=(t_id in (168, 169, 170, 171, 220, 221, 222, 223)),
        )
        alb, h_map, ev, sp = c.composite_ground(alb, h_map, ground_spec=0.08)
        return alb, h_map, c.em_map, ev, sp

    return None


def paint_port_architecture(
    set_idx: int,
    t_id: int,
    tile_idx16: np.ndarray,
    outer_bg: np.ndarray,
    outer_sand: np.ndarray,
    outer_grass: np.ndarray,
    stone_ref: np.ndarray,
    grass_ref: np.ndarray,
    tile_size: int = 128,
    stone_tile: np.ndarray | None = None,
    grass_tile: np.ndarray | None = None,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray | None, np.ndarray | None] | None:
    """全 7 套港口图集 128×128 手绘高清建筑总分发入口。"""
    if set_idx == 0:
        r0 = paint_set0_architecture(
            t_id, tile_idx16, outer_bg, outer_sand, outer_grass, stone_ref, grass_ref,
            tile_size=tile_size, stone_tile=stone_tile, grass_tile=grass_tile,
        )
        if r0 is None:
            return None
        return r0[0], r0[1], r0[2], None, None
    fn = {
        1: paint_set1_architecture,
        2: paint_set2_architecture,
        3: paint_set3_architecture,
        4: paint_set4_architecture,
        5: paint_set5_architecture,
        6: paint_set6_architecture,
    }.get(set_idx)
    if fn is None:
        return None
    return fn(
        t_id, tile_idx16, outer_bg, outer_sand, outer_grass, stone_ref, grass_ref,
        tile_size=tile_size, stone_tile=stone_tile, grass_tile=grass_tile,
    )
