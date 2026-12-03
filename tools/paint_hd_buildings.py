"""paint_hd_buildings.py — 基于手绘 HD-2D 建筑原图与区域色彩迁移构建 7 套港口整栋建筑图集 (Albedo + Normal + Mat/Emissive)。

特性：
- 全部地标 (palace / church / shipyard / wharf) 均直接使用独立绘制的手绘 HD-2D 建筑精怪 (style_0..6_A)；
- 全套商业建筑 (market / tavern / inn / bank / office / itemshop / house) 基于手绘高清店铺原图按 7 种区域文化配色与材料掩码迁移；
- 门旁统一压印原版同等 `1×1` 格大尺度高对比象牙边金蓝设施徽章（⚓码头 / ⚖交易所 / 🍺酒馆 / 🛏旅馆 / 💰银行 / ⚙造船厂等），清晰直白；
- 自动生成法线/高度 (`_nrm`) 与夜间暖窗/徽章微自发光 (`_mat`)。
"""

from __future__ import annotations

import pathlib
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import binary_dilation, gaussian_filter, label, sobel

BLD_TILE_PX = 96
RAW_DIR = pathlib.Path(__file__).resolve().parent / "hd_assets" / "bld_raw"

# 7 套区域写实建筑着色目标 (屋顶目标 RGB + 墙面目标上/下 RGB + 风格标签)
REGION_RETHEME: dict[int, dict] = {
    0: {"name": "Iberian"},
    1: {
        "name": "Hansa",
        "roof_target": np.array([62.0, 84.0, 118.0]),
        "wall_lo": np.array([154.0, 66.0, 50.0]),
        "wall_hi": np.array([224.0, 214.0, 192.0]),
        "two_tone": True,
    },
    2: {
        "name": "Ottoman",
        "roof_target": np.array([36.0, 146.0, 138.0]),
        "wall_lo": np.array([218.0, 188.0, 140.0]),
        "wall_hi": np.array([238.0, 222.0, 188.0]),
        "ablaq": True,
    },
    3: {
        "name": "Colonial",
        "roof_target": np.array([208.0, 168.0, 82.0]),
        "wall_lo": np.array([148.0, 96.0, 54.0]),
        "wall_hi": np.array([218.0, 206.0, 184.0]),
        "two_tone": True,
    },
    4: {
        "name": "Ming",
        "roof_target": np.array([34.0, 96.0, 118.0]),
        "wall_lo": np.array([158.0, 162.0, 164.0]),
        "wall_hi": np.array([168.0, 170.0, 172.0]),
        "crimson_accents": True,
    },
    5: {
        "name": "Japan",
        "roof_target": np.array([50.0, 62.0, 88.0]),
        "wall_lo": np.array([74.0, 58.0, 46.0]),
        "wall_hi": np.array([234.0, 230.0, 222.0]),
        "two_tone": True,
    },
    6: {
        "name": "Mughal",
        "roof_target": np.array([196.0, 142.0, 74.0]),
        "wall_lo": np.array([204.0, 166.0, 114.0]),
        "wall_hi": np.array([224.0, 188.0, 136.0]),
    },
}

_CACHE_A: dict[int, list[Image.Image]] = {}
_CACHE_B: dict[int, list[Image.Image]] = {}

# 依据 door_ruler_check.png 实测校准每栋手绘建筑实际大门中心在图块宽度的水平比例 (0.0..1.0)
SPRITE_DOOR_U_MONUMENT: dict[tuple[int, str], float] = {
    (0, "church"): 0.41,
    (1, "palace"): 0.45,
    (1, "wharf"): 0.68,
    (1, "itemshop"): 0.72,
    (1, "fortune"): 0.72,
    (1, "house_res"): 0.72,
    (1, "house_deco"): 0.72,
    (2, "shipyard"): 0.31,
    (2, "wharf"): 0.42,
    (2, "itemshop"): 0.72,
    (2, "fortune"): 0.72,
    (2, "house_res"): 0.72,
    (2, "house_deco"): 0.72,
    (3, "itemshop"): 0.72,
    (3, "fortune"): 0.72,
    (3, "house_res"): 0.72,
    (3, "house_deco"): 0.72,
    (4, "shipyard"): 0.55,
    (4, "itemshop"): 0.71,
    (4, "fortune"): 0.71,
    (4, "house_res"): 0.71,
    (4, "house_deco"): 0.71,
    (5, "market"): 0.50,
    (5, "tavern"): 0.61,
    (5, "itemshop"): 0.69,
    (5, "fortune"): 0.69,
    (5, "house_res"): 0.69,
    (5, "house_deco"): 0.69,
    (6, "shipyard"): 0.31,
}

SPRITE_DOOR_U_ROLE: dict[str, float] = {
    "market": 0.54,
    "tavern": 0.68,
    "inn": 0.50,
    "bank": 0.50,
    "office": 0.50,
    "itemshop": 0.74,
    "fortune": 0.74,
    "house_res": 0.74,
    "house_deco": 0.74,
    "twin_arcade": 0.50,
}


def get_sprite_door_u(style: int, role: str) -> float:
    return SPRITE_DOOR_U_MONUMENT.get((style, role), SPRITE_DOOR_U_ROLE.get(role, 0.50))


def _key_magenta_sprite(rgb_im: Image.Image) -> Image.Image:
    """精确扣除 #FF00FF 洋红背景（含开放拱门内部）并去除边缘紫晕。"""
    arr = np.asarray(rgb_im.convert("RGB"), dtype=np.float32)
    r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]
    m_diff = np.minimum(r, b) - g
    rb_sim = np.abs(r - b)

    # 洋红背景核心判据：min(R,B) 显著高于 G，且 R≈B
    bg_score = m_diff - rb_sim * 0.42
    is_solid_bg = (bg_score > 48.0) & (np.minimum(r, b) > 135.0)
    alpha = np.clip((52.0 - bg_score) / 34.0, 0.0, 1.0)
    alpha = np.where(is_solid_bg, 0.0, alpha)

    # 清除白色十字分隔线遗留 (< 3px 孤立浅像素) 与微尘噪点
    fg = alpha > 0.15
    lbl, n_c = label(fg)
    if n_c > 0:
        counts = np.bincount(lbl.ravel())
        keep = counts >= 60
        keep[0] = False
        fg_clean = keep[lbl]
        alpha = np.where(fg_clean | binary_dilation(fg_clean, iterations=1), alpha, 0.0)

    # 对半透明/边缘像素做去紫溢色 (Magenta Despill)
    edge_m = (alpha > 0.0) & (m_diff > 10.0) & (rb_sim < 65.0)
    if np.any(edge_m):
        cap = np.minimum(248.0, g + 16.0)
        arr[:, :, 0] = np.where(edge_m, np.minimum(r, cap), r)
        arr[:, :, 2] = np.where(edge_m, np.minimum(b, cap), b)

    rgba = np.zeros((arr.shape[0], arr.shape[1], 4), dtype=np.uint8)
    rgba[:, :, :3] = np.clip(arr, 0, 255).astype(np.uint8)
    rgba[:, :, 3] = np.clip(alpha * 255.0, 0, 255).astype(np.uint8)
    im_out = Image.fromarray(rgba, "RGBA")

    # 裁剪有效边界
    ys, xs = np.where(rgba[:, :, 3] > 24)
    if len(xs) == 0:
        return im_out
    x0, x1 = max(0, int(xs.min()) - 2), min(rgba.shape[1], int(xs.max()) + 3)
    y0, y1 = max(0, int(ys.min()) - 2), min(rgba.shape[0], int(ys.max()) + 3)
    return im_out.crop((x0, y0, x1, y1))


def _extract_components_grid(im_rgb: Image.Image, cols: int, rows: int, strip_center_cross: bool = False) -> list[Image.Image]:
    """整张洋红扣像后按连通域重心归位到 (rows × cols) 格，彻底避免邻近建筑物飞檐/塔尖/吊臂跨区截断渗漏！"""
    arr = np.asarray(im_rgb.convert("RGB"), dtype=np.float32)
    H, W, _ = arr.shape
    if strip_center_cross:
        # style_1_A 十字细白分隔线及外围抗锯齿泛白带清除为纯洋红（绝不残留边界竖线/横线）
        hw, hh = W // 2, H // 2
        cross_m = np.zeros((H, W), dtype=bool)
        cross_m[:, max(0, hw - 6):min(W, hw + 7)] = True
        cross_m[max(0, hh - 6):min(H, hh + 7), :] = True
        arr[cross_m] = np.array([255.0, 0.0, 255.0], dtype=np.float32)

    r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]
    m_diff = np.minimum(r, b) - g
    rb_sim = np.abs(r - b)
    bg_score = m_diff - rb_sim * 0.42
    is_solid_bg = (bg_score > 46.0) & (np.minimum(r, b) > 130.0)
    alpha = np.clip((52.0 - bg_score) / 34.0, 0.0, 1.0)
    alpha = np.where(is_solid_bg, 0.0, alpha)

    # 边缘去紫溢色
    edge_m = (alpha > 0.0) & (m_diff > 8.0) & (rb_sim < 72.0)
    if np.any(edge_m):
        cap = np.minimum(248.0, g + 14.0)
        arr[:, :, 0] = np.where(edge_m, np.minimum(r, cap), r)
        arr[:, :, 2] = np.where(edge_m, np.minimum(b, cap), b)

    # 连通域提取各大建筑物主块 (保留每个格重心最近的连通域 + 邻近小件并入最近主建筑)
    fg = alpha > 0.22
    lbl, n_c = label(fg)
    counts = np.bincount(lbl.ravel()) if n_c > 0 else np.zeros(1, dtype=int)
    major_ids = [cid for cid in range(1, n_c + 1) if counts[cid] >= 3000]
    # 计算各主建筑质心与包围盒，并按 (row, col) 分配到期望格
    centroids: dict[int, tuple[float, float]] = {}
    bboxes: dict[int, tuple[int, int, int, int]] = {}
    for cid in major_ids:
        ys, xs = np.where(lbl == cid)
        centroids[cid] = (float(xs.mean()), float(ys.mean()))
        bboxes[cid] = (int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max()))

    # 把独立大块直接配对到 cols*rows 目标槽位
    slots: dict[tuple[int, int], list[int]] = {(ry, cx): [] for ry in range(rows) for cx in range(cols)}
    for cid, (cx, cy) in centroids.items():
        gr = min(rows - 1, max(0, int(cy * rows / H)))
        gc = min(cols - 1, max(0, int(cx * cols / W)))
        slots[(gr, gc)].append(cid)

    # 把小附属件(面积 80..2999，例如悬空旗帜尖)按所在格与主建筑包围盒最近距离归位，绝不误挂到邻近建筑
    if major_ids:
        for cid in range(1, n_c + 1):
            if counts[cid] < 80 or cid in centroids:
                continue
            ys, xs = np.where(lbl == cid)
            sx, sy = float(xs.mean()), float(ys.mean())
            gr = min(rows - 1, max(0, int(sy * rows / H)))
            gc = min(cols - 1, max(0, int(sx * cols / W)))
            candidates = [m for m in slots.get((gr, gc), []) if m in bboxes] or major_ids

            def _bbox_dist2(mid: int) -> float:
                bx0, by0, bx1, by1 = bboxes[mid]
                dx = max(0.0, bx0 - sx, sx - bx1)
                dy = max(0.0, by0 - sy, sy - by1)
                return dx * dx + dy * dy

            best_cid = min(candidates, key=_bbox_dist2)
            for k_sl, cids in slots.items():
                if best_cid in cids:
                    slots[k_sl].append(cid)
                    break

    rgba_full = np.zeros((H, W, 4), dtype=np.uint8)
    rgba_full[:, :, :3] = np.clip(arr, 0, 255).astype(np.uint8)

    out_sprites: list[Image.Image] = []
    for ry in range(rows):
        for cx in range(cols):
            cids = slots[(ry, cx)]
            if not cids:
                # 退化兜底：切格内扣像
                x0, x1 = cx * (W // cols), (cx + 1) * (W // cols)
                y0, y1 = ry * (H // rows), (ry + 1) * (H // rows)
                out_sprites.append(_key_magenta_sprite(im_rgb.crop((x0, y0, x1, y1))))
                continue
            mask = np.isin(lbl, cids)
            mask = mask | (binary_dilation(mask, iterations=1) & (alpha > 0.05))
            sp_alpha = np.where(mask, alpha, 0.0)
            ys, xs = np.where(sp_alpha > 0.08)
            x0, x1 = max(0, int(xs.min()) - 2), min(W, int(xs.max()) + 3)
            y0, y1 = max(0, int(ys.min()) - 2), min(H, int(ys.max()) + 3)
            crop = rgba_full[y0:y1, x0:x1].copy()
            crop[:, :, 3] = np.clip(sp_alpha[y0:y1, x0:x1] * 255.0, 0, 255).astype(np.uint8)
            out_sprites.append(Image.fromarray(crop, "RGBA"))
    return out_sprites


def _load_sheet_a(style: int) -> list[Image.Image]:
    if style in _CACHE_A:
        return _CACHE_A[style]
    im = Image.open(RAW_DIR / f"style_{style}_A.png").convert("RGB")
    if style in (0, 3):
        # 移除原 AI 配图屋顶无历史依据的虚构装饰国旗，避免与港口实际所属国冲突
        arr = np.asarray(im).copy()
        if style == 3:
            arr[530:621, 755:835] = np.array([255, 0, 255], dtype=np.uint8)
        else:
            arr[585:653, 868:950] = np.array([255, 0, 255], dtype=np.uint8)
        im = Image.fromarray(arr, "RGB")
    res = _extract_components_grid(im, 2, 2, strip_center_cross=(style == 1))
    _CACHE_A[style] = res
    return res


def _load_sheet_b(style: int) -> tuple[list[Image.Image], bool]:
    native_path = RAW_DIR / f"style_{style}_B.png"
    cache_key = style if native_path.exists() else 0
    is_native = native_path.exists()
    if cache_key in _CACHE_B:
        return _CACHE_B[cache_key], is_native
    path = native_path if is_native else (RAW_DIR / "style_0_B.png")
    im = Image.open(path).convert("RGB")
    res = _extract_components_grid(im, 3, 2, strip_center_cross=False)
    _CACHE_B[cache_key] = res
    return res, is_native


def _retheme_shop_to_style(src_im: Image.Image, style: int, role: str) -> Image.Image:
    """保留全部手绘墨线、砖缝、暖窗光、货摊遮阳篷，按 1..6 号港口建筑材料风格做色彩迁移。"""
    if style == 0:
        return src_im.copy()
    arr = np.asarray(src_im, dtype=np.float32).copy()
    rgb = arr[:, :, :3]
    alpha = arr[:, :, 3]
    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    lum = (0.299 * r + 0.587 * g + 0.114 * b)
    H, W = r.shape
    yy, _ = np.mgrid[0:H, 0:W].astype(np.float32)
    y_norm = yy / max(1.0, float(H - 1))

    # 识别：暖金灯光窗 (保护不偏色)、深墨线 (保护高对比)、全部屋顶瓦片 (含暗沟缝)、墙面抹灰/砖石
    is_fg = alpha > 24.0
    is_ink = lum < 52.0
    is_glow_win = (r > 205.0) & (g > 125.0) & (b < 115.0) & ((r - b) > 75.0)
    is_awning = (y_norm > 0.36) & (r > 135.0) & (g < 90.0) & (b < 90.0)
    # 扩大屋顶橙红瓦片掩码 (包括瓦垄阴沟与浅高光)，防止蓝瓦/黛瓦上残留橙边！
    is_roof_hue = (r > b + 20.0) & (r >= g + 4.0) & (g < 185.0)
    is_roof = is_fg & (~is_ink) & (~is_glow_win) & (~is_awning) & (y_norm < 0.56) & is_roof_hue
    # market / bank 顶檐深色平冠也统一按屋顶目标着色
    if role in ("market", "bank"):
        is_roof = is_roof | (is_fg & (~is_ink) & (y_norm < 0.25) & (~is_glow_win))

    spec = REGION_RETHEME[style]
    rt = spec["roof_target"]
    if np.any(is_roof):
        roof_lum = lum / np.maximum(1.0, float(np.median(lum[is_roof])))
        new_r = np.clip(rt[None, None, :] * roof_lum[:, :, None], 16.0, 244.0)
        rgb = np.where(is_roof[:, :, None], new_r, rgb)

    # 识别墙体：除屋顶/暖窗/遮阳棚/绿色植物/底部货袋木桶之外的所有立面抹灰石墙（含米黄墙漆）
    is_green = (g > r + 10.0) & (g > b + 10.0)
    is_wood_prop = (y_norm > 0.58) & (r > b + 35.0) & (g < 145.0) & (lum < 155.0)
    sat = (np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b)) / np.maximum(1.0, np.maximum(np.maximum(r, g), b))
    is_wall = is_fg & (~is_ink) & (~is_glow_win) & (~is_roof) & (~is_awning) & (~is_green) & (~is_wood_prop) & (lum > 92.0) & (sat < 0.54)
    if np.any(is_wall):
        wl = spec["wall_lo"]
        wh = spec["wall_hi"]
        wall_lum = lum / np.maximum(1.0, float(np.median(lum[is_wall])))
        if spec.get("two_tone"):
            t_col = np.where((y_norm < 0.54)[:, :, None], wh[None, None, :], wl[None, None, :])
        elif spec.get("ablaq"):
            band = (((yy // 18.0).astype(np.int32) % 3) == 0)[:, :, None]
            t_col = np.where(band, wh[None, None, :], wl[None, None, :])
        else:
            t_col = wl[None, None, :]
        new_w = np.clip(t_col * wall_lum[:, :, None], 16.0, 244.0)
        rgb = np.where(is_wall[:, :, None], rgb * 0.10 + new_w * 0.90, rgb)

    if spec.get("crimson_accents"):
        # 大明风格将暖棕色竖梁/窗框向朱红靠拢（局部饱和度提亮）
        is_trim = is_fg & (~is_ink) & (~is_roof) & (r > g + 18.0) & (g > b + 8.0) & (lum > 68.0) & (lum < 155.0) & (y_norm > 0.35) & (y_norm < 0.82)
        crim = np.array([154.0, 44.0, 38.0]) * (lum[:, :, None] / 100.0)
        rgb = np.where(is_trim[:, :, None], np.clip(rgb * 0.45 + crim * 0.55, 14.0, 240.0), rgb)

    arr[:, :, :3] = np.clip(rgb, 0, 255)
    return Image.fromarray(arr.astype(np.uint8), "RGBA")


def _stamp_bold_facility_plaque(alb_im: Image.Image, em_im: Image.Image, k: int, W: int, H: int, door_x: int, T: int):
    """在建筑门口旁显著位置绘制 4x 超采样精雕木金招牌 (124×124 px)，实机一眼分明辨认所有设施。"""
    if k < 0:
        return
    from PIL import ImageDraw, ImageFilter

    sz = 124
    half = sz // 2
    # 尽量挂在门框右/左侧较高立面，避免贴在地板或被木桶遮挡
    alb_a = np.asarray(alb_im)[:, :, 3]
    cand_xs = [door_x + 114, door_x - 114, door_x + 136, door_x - 136, W - half - 14, half + 14]
    cy = max(half + 16, min(H - half - 18, H - 82))
    cx = max(half + 12, min(W - half - 12, door_x + 114))
    for try_x in cand_xs:
        tx = max(half + 12, min(W - half - 12, try_x))
        if tx + half + 6 <= W and tx - half - 6 >= 0 and alb_a[cy - 28:cy + 28, tx - 28:tx + 28].mean() > 180:
            cx = tx
            break

    # 4x 超采样画布 (496x496 -> 124x124)
    SS = sz * 4
    C = SS // 2
    R = int(C * 0.80)
    sign_hi = Image.new("RGBA", (SS, SS), (0, 0, 0, 0))
    shad_hi = Image.new("RGBA", (SS, SS), (0, 0, 0, 0))

    bg_map = {
        0: (22, 54, 118),   # 交易所：皇家蓝
        1: (136, 26, 28),   # 酒馆：暖赤红
        2: (18, 86, 98),    # 造船厂：深海青
        3: (18, 52, 120),   # 码头：海军蓝
        4: (24, 92, 56),    # 旅馆：翠绿
        5: (92, 24, 108),   # 王宫：皇室紫
        6: (48, 44, 108),   # 事务所：靛青
        7: (64, 52, 36),    # 住宅：暖褐金
        8: (28, 78, 36),    # 银行：墨绿金库
        9: (92, 34, 116),   # 道具店：宝紫
        10: (116, 24, 38),  # 教会：圣堂红
        11: (54, 24, 104),  # 占卜师：星夜紫
    }
    bg = bg_map.get(k, (22, 54, 118))
    brass_hi = (255, 224, 104, 255)
    brass_md = (212, 152, 38, 255)
    rim_dk = (44, 28, 16, 255)
    gold = (255, 220, 72, 255)
    cream = (255, 252, 240, 255)
    ink = (36, 22, 12, 255)

    ImageDraw.Draw(shad_hi).rounded_rectangle(
        [C - R + 8, C - R + 18, C + R + 16, C + R + 26], radius=44, fill=(14, 10, 6, 185)
    )
    shad_hi = shad_hi.filter(ImageFilter.GaussianBlur(radius=14))

    dr = ImageDraw.Draw(sign_hi)
    # 顶部小铁环挂耳
    dr.rounded_rectangle([C - 44, C - R - 28, C + 44, C - R + 10], radius=16, fill=rim_dk, outline=brass_md, width=8)
    # 外层暗棕包边 -> 厚实雕花金框 -> 饱满彩色珐琅底板
    dr.rounded_rectangle([C - R - 14, C - R - 14, C + R + 14, C + R + 14], radius=42, fill=rim_dk)
    dr.rounded_rectangle([C - R - 4, C - R - 4, C + R + 4, C + R + 4], radius=36, fill=brass_hi, outline=brass_md, width=10)
    dr.rounded_rectangle([C - R + 18, C - R + 18, C + R - 18, C + R - 18], radius=26, fill=bg, outline=(255, 238, 150, 210), width=6)

    # 独立层绘制前景设施图标，确保夜间自发光只点亮前景图标笔画与金属内框，绝不把深色底板刷成一片糊白
    fg_hi = Image.new("RGBA", (SS, SS), (0, 0, 0, 0))
    fdr = ImageDraw.Draw(fg_hi)

    s = R * 0.56
    if k == 0:  # 交易所：超大清晰双盘天平
        fdr.line([(C, C - s), (C, C + s * 0.85)], fill=ink, width=28)
        fdr.line([(C, C - s), (C, C + s * 0.85)], fill=gold, width=16)
        fdr.line([(C - s * 0.55, C + s * 0.85), (C + s * 0.55, C + s * 0.85)], fill=ink, width=30)
        fdr.line([(C - s * 0.55, C + s * 0.85), (C + s * 0.55, C + s * 0.85)], fill=gold, width=20)
        fdr.line([(C - s * 0.96, C - s * 0.55), (C + s * 0.96, C - s * 0.55)], fill=ink, width=28)
        fdr.line([(C - s * 0.96, C - s * 0.55), (C + s * 0.96, C - s * 0.55)], fill=gold, width=18)
        for sx_p in (C - s * 0.88, C + s * 0.88):
            fdr.line([(sx_p, C - s * 0.55), (sx_p - 34, C + s * 0.25)], fill=cream, width=10)
            fdr.line([(sx_p, C - s * 0.55), (sx_p + 34, C + s * 0.25)], fill=cream, width=10)
            fdr.chord([sx_p - 44, C - 4, sx_p + 44, C + s * 0.65], 0, 180, fill=gold, outline=ink, width=8)
    elif k == 1:  # 酒馆：大号白沫啤酒扎杯
        fdr.rounded_rectangle([C - s * 0.52, C - s * 0.35, C + s * 0.36, C + s * 0.82], radius=16, fill=gold, outline=ink, width=10)
        fdr.arc([C + s * 0.14, C - s * 0.15, C + s * 0.84, C + s * 0.55], 270, 90, fill=gold, width=20)
        fdr.ellipse([C - s * 0.60, C - s * 0.82, C + s * 0.44, C - s * 0.18], fill=cream, outline=ink, width=8)
        fdr.ellipse([C - s * 0.24, C - s * 0.96, C + s * 0.24, C - s * 0.48], fill=cream)
    elif k == 2:  # 造船厂：清晰金舵轮 ☸
        rr = s * 0.72
        for ang_deg in range(0, 360, 45):
            ang = np.deg2rad(ang_deg)
            x2 = C + np.cos(ang) * (rr + 32)
            y2 = C + np.sin(ang) * (rr + 32)
            fdr.line([(C, C), (x2, y2)], fill=ink, width=22)
            fdr.line([(C, C), (x2, y2)], fill=gold, width=12)
        fdr.ellipse([C - rr, C - rr, C + rr, C + rr], outline=ink, width=28)
        fdr.ellipse([C - rr, C - rr, C + rr, C + rr], outline=gold, width=16)
        fdr.ellipse([C - 26, C - 26, C + 26, C + 26], fill=cream, outline=ink, width=8)
    elif k == 3:  # 码头：超大黄金铁锚 ⚓
        fdr.ellipse([C - 28, C - s * 0.96, C + 28, C - s * 0.42], outline=ink, width=26)
        fdr.line([(C, C - s * 0.46), (C, C + s * 0.86)], fill=ink, width=32)
        fdr.line([(C - s * 0.66, C - s * 0.20), (C + s * 0.66, C - s * 0.20)], fill=ink, width=28)
        fdr.arc([C - s * 0.86, C - s * 0.05, C + s * 0.86, C + s * 0.88], 10, 170, fill=ink, width=32)
        fdr.ellipse([C - 28, C - s * 0.96, C + 28, C - s * 0.42], outline=gold, width=16)
        fdr.line([(C, C - s * 0.46), (C, C + s * 0.86)], fill=gold, width=22)
        fdr.line([(C - s * 0.66, C - s * 0.20), (C + s * 0.66, C - s * 0.20)], fill=gold, width=18)
        fdr.arc([C - s * 0.86, C - s * 0.05, C + s * 0.86, C + s * 0.88], 10, 170, fill=gold, width=22)
        fdr.polygon([(C - s * 1.02, C + s * 0.18), (C - s * 0.48, C - s * 0.04), (C - s * 0.56, C + s * 0.56)], fill=cream, outline=ink, width=6)
        fdr.polygon([(C + s * 1.02, C + s * 0.18), (C + s * 0.48, C - s * 0.04), (C + s * 0.56, C + s * 0.56)], fill=cream, outline=ink, width=6)
    elif k == 4:  # 旅馆：清晰双层舒适睡床 + 白枕
        fdr.rectangle([C - s * 0.88, C - s * 0.55, C - s * 0.62, C + s * 0.72], fill=gold, outline=ink, width=8)
        fdr.rectangle([C + s * 0.62, C - s * 0.15, C + s * 0.88, C + s * 0.72], fill=gold, outline=ink, width=8)
        fdr.rounded_rectangle([C - s * 0.66, C + s * 0.02, C + s * 0.66, C + s * 0.58], radius=12, fill=(236, 134, 62, 255), outline=cream, width=8)
        fdr.rounded_rectangle([C - s * 0.54, C - s * 0.30, C - s * 0.02, C + s * 0.06], radius=14, fill=cream, outline=ink, width=6)
    elif k == 5:  # 王宫：皇冠
        pts = [(C - s * 0.86, C + s * 0.58), (C - s * 0.94, C - s * 0.46), (C - s * 0.42, C + s * 0.06), (C, C - s * 0.76), (C + s * 0.42, C + s * 0.06), (C + s * 0.94, C - s * 0.46), (C + s * 0.86, C + s * 0.58)]
        fdr.polygon(pts, fill=gold, outline=ink, width=10)
        fdr.rectangle([C - s * 0.86, C + s * 0.36, C + s * 0.86, C + s * 0.66], fill=brass_md, outline=ink, width=8)
    elif k == 6:  # 事务所：羊皮卷轴 + 鹅毛笔
        fdr.rounded_rectangle([C - s * 0.66, C - s * 0.76, C + s * 0.52, C + s * 0.76], radius=20, fill=cream, outline=ink, width=10)
        fdr.line([(C - s * 0.40, C - s * 0.32), (C + s * 0.28, C - s * 0.32)], fill=ink, width=12)
        fdr.line([(C - s * 0.40, C + s * 0.02), (C + s * 0.28, C + s * 0.02)], fill=ink, width=12)
        fdr.line([(C - s * 0.40, C + s * 0.36), (C + s * 0.10, C + s * 0.36)], fill=ink, width=12)
        fdr.line([(C + s * 0.14, C + s * 0.44), (C + s * 0.88, C - s * 0.76)], fill=gold, width=22)
    elif k == 7:  # 住宅：温馨金色钥匙
        fdr.ellipse([C - s * 0.78, C - s * 0.38, C - s * 0.08, C + s * 0.32], outline=ink, width=30)
        fdr.line([(C - s * 0.12, C - s * 0.04), (C + s * 0.84, C - s * 0.04)], fill=ink, width=30)
        fdr.line([(C + s * 0.44, C - s * 0.04), (C + s * 0.44, C + s * 0.38)], fill=ink, width=28)
        fdr.line([(C + s * 0.76, C - s * 0.04), (C + s * 0.76, C + s * 0.44)], fill=ink, width=28)
        fdr.ellipse([C - s * 0.78, C - s * 0.38, C - s * 0.08, C + s * 0.32], outline=gold, width=20)
        fdr.line([(C - s * 0.12, C - s * 0.04), (C + s * 0.84, C - s * 0.04)], fill=gold, width=20)
        fdr.line([(C + s * 0.44, C - s * 0.04), (C + s * 0.44, C + s * 0.38)], fill=gold, width=18)
        fdr.line([(C + s * 0.76, C - s * 0.04), (C + s * 0.76, C + s * 0.44)], fill=gold, width=18)
    elif k == 8:  # 银行：叠放金币堆 + 钱袋
        fdr.ellipse([C - s * 0.68, C + s * 0.24, C + s * 0.68, C + s * 0.76], fill=brass_md, outline=ink, width=10)
        fdr.ellipse([C - s * 0.68, C - s * 0.14, C + s * 0.68, C + s * 0.38], fill=gold, outline=ink, width=10)
        fdr.ellipse([C - s * 0.68, C - s * 0.52, C + s * 0.68, C], fill=cream, outline=ink, width=10)
        fdr.line([(C, C - s * 0.40), (C, C - s * 0.12)], fill=brass_md, width=12)
    elif k == 9:  # 道具店：闪亮蓝宝石药水瓶
        fdr.ellipse([C - s * 0.64, C - s * 0.18, C + s * 0.64, C + s * 0.86], fill=(92, 206, 255, 255), outline=ink, width=10)
        fdr.ellipse([C - s * 0.34, C + s * 0.06, C - s * 0.04, C + s * 0.36], fill=cream)
        fdr.rectangle([C - s * 0.28, C - s * 0.78, C + s * 0.28, C - s * 0.12], fill=gold, outline=ink, width=10)
        fdr.rectangle([C - s * 0.42, C - s * 0.62, C + s * 0.42, C - s * 0.38], fill=cream, outline=ink, width=8)
    elif k == 10:  # 教会：金十字架
        fdr.line([(C, C - s * 0.86), (C, C + s * 0.86)], fill=ink, width=36)
        fdr.line([(C - s * 0.62, C - s * 0.28), (C + s * 0.62, C - s * 0.28)], fill=ink, width=36)
        fdr.line([(C, C - s * 0.86), (C, C + s * 0.86)], fill=gold, width=22)
        fdr.line([(C - s * 0.62, C - s * 0.28), (C + s * 0.62, C - s * 0.28)], fill=gold, width=22)
    elif k == 11:  # 占卜师：晶莹水晶球 + 金座 + 星芒
        fdr.polygon([(C - s * 0.52, C + s * 0.82), (C + s * 0.52, C + s * 0.82), (C + s * 0.28, C + s * 0.42), (C - s * 0.28, C + s * 0.42)], fill=gold, outline=ink, width=10)
        fdr.ellipse([C - s * 0.66, C - s * 0.76, C + s * 0.66, C + s * 0.56], fill=(138, 224, 255, 255), outline=ink, width=10)
        fdr.ellipse([C - s * 0.32, C - s * 0.48, C, C - s * 0.16], fill=cream)

    sign_hi = Image.alpha_composite(sign_hi, fg_hi)
    comp = Image.alpha_composite(shad_hi, sign_hi).resize((sz, sz), Image.LANCZOS)
    px0, py0 = cx - half, cy - half
    alb_im.paste(comp, (px0, py0), comp)

    # 精确生成夜间自发光贴图：仅前景明亮笔画发柔和清晰的暖/原色光 (190)，金属边框微亮 (72)，深色珐琅底板与描边维持 0 自发光以保持极高夜间对比度
    fg_arr = np.asarray(fg_hi.resize((sz, sz), Image.LANCZOS), dtype=np.float32)
    fg_lum = (0.299 * fg_arr[:, :, 0] + 0.587 * fg_arr[:, :, 1] + 0.114 * fg_arr[:, :, 2])
    is_glyph = (fg_arr[:, :, 3] > 90.0) & (fg_lum > 110.0)

    em_sub = np.zeros((sz, sz, 4), dtype=np.uint8)
    em_sub[:, :, 3] = 255
    rim_em = Image.new("L", (SS, SS), 0)
    ImageDraw.Draw(rim_em).rounded_rectangle([C - R - 2, C - R - 2, C + R + 2, C + R + 2], radius=34, outline=48, width=14)
    rim_vals = np.asarray(rim_em.resize((sz, sz), Image.LANCZOS), dtype=np.uint8)
    em_g = np.where(is_glyph, 150, rim_vals).astype(np.uint8)
    em_sub[:, :, 0] = em_g
    em_sub[:, :, 1] = em_g
    em_sub[:, :, 2] = em_g
    em_cur = np.asarray(em_im, dtype=np.uint8).copy()
    sub_slice = em_cur[py0:py0 + sz, px0:px0 + sz]
    sub_slice[:, :, :3] = np.maximum(sub_slice[:, :, :3], em_sub[:, :, :3])
    em_im.paste(Image.fromarray(em_cur, "RGBA"), (0, 0))


def _assemble_building(style: int, role: str, w_tiles: int, h_tiles: int, doors: list[tuple[int, int]]) -> tuple[Image.Image, Image.Image, Image.Image]:
    T = BLD_TILE_PX
    W, H = w_tiles * T, h_tiles * T
    sheet_a = _load_sheet_a(style)
    sheet_b, is_native_b = _load_sheet_b(style)
    shop_slot_by_role = {
        "market": 0,
        "tavern": 1,
        "inn": 2,
        "bank": 3,
        "office": 4,
        "itemshop": 5,
        "fortune": 5,
        "house_res": 5,
        "house_deco": 5,
    }

    if role == "palace":
        src = sheet_a[0]
    elif role == "church":
        src = sheet_a[1]
    elif role == "shipyard":
        src = sheet_a[2]
    elif role == "wharf":
        src = sheet_a[3]
    elif role == "twin_arcade":
        # 果阿双门连体教堂/官署：Style 6 用本风格皇宫主体，其余风格用本风格官署原画（未提供原生 B 表时回退色调迁移）
        if style == 6:
            src = sheet_a[0]
        else:
            src = sheet_b[4] if is_native_b else _retheme_shop_to_style(sheet_b[4], style, role)
    else:
        slot_idx = shop_slot_by_role.get(role, 5)
        raw_shop = sheet_b[slot_idx]
        src = raw_shop if is_native_b else _retheme_shop_to_style(raw_shop, style, role)

    # 保留建筑比例并在水平方向严格将「原画大门中心」对齐到运行时角色入口 (d_col + 1.0) * T！
    sw, sh = src.size
    max_w, max_h = W - 8, H - 4
    scale_x = max_w / max(1, sw)
    scale_y = max_h / max(1, sh)
    door_u = get_sprite_door_u(style, role)
    if role in ("palace", "church"):
        sc = min(scale_x, scale_y * 1.05)
        nw = min(max_w, int(round(sw * min(scale_x, sc * 1.15))))
        nh = min(max_h, int(round(sh * min(scale_y, sc * 1.12))))
    else:
        sc = min(scale_x, scale_y)
        # 若门严重偏左/偏右 (如 tavern=0.68, shop=0.74, shipyard=0.31)，留出微调余量确保 0px 对准入口！
        fill_w = 0.88 if abs(door_u - 0.50) > 0.12 else 0.93
        nw = min(max_w, max(int(sw * sc), int(max_w * fill_w)))
        nh = min(max_h, max(int(sh * sc), int(max_h * 0.88)))

    resized = src.resize((nw, nh), Image.LANCZOS)
    alb_im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    if doors and doors[0][0] >= 0:
        target_door_x = (doors[0][1] + 1.0) * T
        ox = max(0, min(W - nw, int(round(target_door_x - door_u * nw))))
    else:
        ox = (W - nw) // 2
    oy = H - 2 - nh
    alb_im.alpha_composite(resized, (ox, oy))

    # 初始自发光图保持全 0：建筑原画为日间手绘，不再按橙黄色阈值误把陶瓦屋顶/暖色石墙标成夜间自发光；
    # 夜间自发光仅由下方 _stamp_bold_facility_plaque 精确写入设施铭牌图标。
    em_arr = np.zeros((H, W, 4), dtype=np.uint8)
    em_arr[:, :, 3] = 255
    em_im = Image.fromarray(em_arr, "RGBA")

    # 在实测对齐后的真正大门中心旁压印大号高对比设施铭牌（绝不挡门洞；非入口装饰建筑 k < 0 不压印）
    for k, d_col in doors:
        if k < 0:
            continue
        actual_door_cx = int(round(ox + door_u * nw))
        door_cx = min(W - 44, max(44, actual_door_cx))
        _stamp_bold_facility_plaque(alb_im, em_im, k, W, H, door_cx, T)

    # 合成 PBR 切线法线图 (_nrm) 与高度图：使用归一化高斯滤波消除剪影外缘 Sobel 陡坎法线伪影，
    # 并采用连续屋檐坡度斜率与克制凹凸强度，避免手绘墨线/瓦缝在夜间月光下反相起棱。
    a_fin = np.asarray(alb_im, dtype=np.float32)
    solid_f = (a_fin[:, :, 3] >= 115.0).astype(np.float32)
    solid_m = solid_f > 0.5
    lum = (0.299 * a_fin[:, :, 0] + 0.587 * a_fin[:, :, 1] + 0.114 * a_fin[:, :, 2]) / 255.0
    yy, _ = np.mgrid[0:H, 0:W].astype(np.float32)
    rel_y = np.clip((yy - oy) / max(1.0, float(nh)), 0.0, 1.0)

    h_field = lum * 0.42 + (1.0 - rel_y) * 0.58
    h_num = gaussian_filter(h_field * solid_f, sigma=1.1, mode="nearest")
    h_den = np.maximum(gaussian_filter(solid_f, sigma=1.1, mode="nearest"), 1e-4)
    h_smooth = h_num / h_den
    gx = sobel(h_smooth, axis=1, mode="nearest") / 4.0
    gy = sobel(h_smooth, axis=0, mode="nearest") / 4.0
    # 剪影外 1px 过渡区衰减梯度，防止贴图边缘产生硬光环
    inner_weight = np.clip((gaussian_filter(solid_f, sigma=1.2, mode="nearest") - 0.55) / 0.45, 0.0, 1.0)
    roof_tilt = 0.24 * np.clip((0.48 - rel_y) / 0.20, 0.0, 1.0) * solid_f
    nx = -gx * 1.35 * inner_weight
    ny = -gy * 1.35 * inner_weight + roof_tilt
    nz = np.ones_like(gx)
    nlen = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6

    elev_arr = np.where(solid_m, np.clip(0.84 + (1.0 - rel_y) * 0.14, 0.0, 1.0), 0.0)
    nrm_rgba = np.zeros((H, W, 4), dtype=np.uint8)
    nrm_rgba[:, :, 0] = np.clip((nx / nlen * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
    nrm_rgba[:, :, 1] = np.clip((ny / nlen * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
    nrm_rgba[:, :, 2] = np.clip((nz / nlen * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
    nrm_rgba[:, :, 3] = np.clip(elev_arr * 255.0, 0, 255).astype(np.uint8)

    em_fin = np.asarray(em_im, dtype=np.uint8)
    mat_rgba = np.zeros((H, W, 4), dtype=np.uint8)
    mat_rgba[:, :, 1] = np.where(solid_m, em_fin[:, :, 0], 0).astype(np.uint8)
    spec_v = 0.55 if style in (2, 4, 6) else 0.24
    mat_rgba[:, :, 2] = np.clip(np.where(solid_m, spec_v * 255.0, 0.0), 0, 255).astype(np.uint8)
    mat_rgba[:, :, 3] = a_fin[:, :, 3].astype(np.uint8)

    return alb_im, Image.fromarray(nrm_rgba, "RGBA"), Image.fromarray(mat_rgba, "RGBA")


def build_style_atlases(templates_by_style: list[set[tuple]], out_dir) -> dict[int, dict]:
    out_p = pathlib.Path(out_dir)
    out_p.mkdir(parents=True, exist_ok=True)
    uv_meta: dict[int, dict] = {}
    MAX_W, PAD = 4096, 8

    for style in range(7):
        specs = sorted(templates_by_style[style], key=lambda s: (-s[2], -s[1], s[0], s[3]))
        rendered = [(spec, *_assemble_building(style, spec[0], spec[1], spec[2], list(spec[3]))) for spec in specs]
        placements = []
        cur_x, cur_y, row_h = PAD, PAD, 0
        for spec, alb, nrm, mat in rendered:
            bw, bh = alb.size
            if cur_x + bw + PAD > MAX_W:
                cur_x, cur_y, row_h = PAD, cur_y + row_h + PAD, 0
            placements.append((spec, alb, nrm, mat, cur_x, cur_y, bw, bh))
            cur_x += bw + PAD
            row_h = max(row_h, bh)
        total_h = max(256, cur_y + row_h + PAD)

        atlas_alb = Image.new("RGBA", (MAX_W, total_h), (0, 0, 0, 0))
        atlas_nrm = Image.new("RGBA", (MAX_W, total_h), (128, 128, 255, 0))
        atlas_mat = Image.new("RGBA", (MAX_W, total_h), (0, 0, 0, 0))
        style_uvs = {}
        for spec, alb, nrm, mat, px, py, bw, bh in placements:
            atlas_alb.paste(alb, (px, py))
            atlas_nrm.paste(nrm, (px, py))
            atlas_mat.paste(mat, (px, py))
            key_str = f"{spec[0]}|{spec[1]}x{spec[2]}|" + ",".join(f"{k}:{c}" for k, c in spec[3])
            style_uvs[key_str] = [px / MAX_W, py / total_h, (px + bw) / MAX_W, (py + bh) / total_h]

        atlas_alb.save(out_p / f"bld_style_{style}.png", optimize=True)
        atlas_nrm.save(out_p / f"bld_style_{style}_nrm.png", optimize=True)
        atlas_mat.save(out_p / f"bld_style_{style}_mat.png", optimize=True)
        uv_meta[style] = {"w": MAX_W, "h": total_h, "sprites": style_uvs}
        print(f"Generated bld_style_{style}.png ({MAX_W}x{total_h}, {len(placements)} sprites)")

    build_door_arrow_strip(out_p)
    return uv_meta


def build_door_arrow_strip(out_dir: str | pathlib.Path) -> None:
    """生成 7 套地域建筑风格的 672x96 高清门口黄色箭头指示图集 (hd_door_arrows.png + _nrm.png)。"""
    from PIL import ImageDraw, ImageFilter

    out_p = pathlib.Path(out_dir)
    S = 96
    SS = S * 4  # 384x384 supersampled per style cell for razor-sharp bevels
    strip_alb = Image.new("RGBA", (S * 7, S), (0, 0, 0, 0))
    strip_nrm = Image.new("RGBA", (S * 7, S), (128, 128, 255, 0))

    # Per-style frame/trim/gold-gradient/highlight motif
    styles_cfg = [
        # 0 Iberia: Mediterranean warm wrought-bronze rim + sunlit Florentine gold chevron
        {"rim": (52, 34, 20, 255), "trim": (168, 112, 38, 255), "top": (255, 240, 120, 255), "bot": (235, 162, 22, 255), "spec": (255, 252, 205, 240), "shape": "chevron"},
        # 1 Hansa: North Sea dark pewter rim + Nordic amber-gold faceted shield-arrow
        {"rim": (36, 42, 54, 255), "trim": (132, 138, 152, 255), "top": (255, 226, 98, 255), "bot": (214, 140, 18, 255), "spec": (255, 246, 185, 240), "shape": "faceted"},
        # 2 Ottoman: Dark bronze + turquoise-fleck accent + saffron-gold pointed arabesque spear
        {"rim": (48, 30, 18, 255), "trim": (38, 138, 146, 255), "top": (255, 224, 78, 255), "bot": (228, 146, 14, 255), "spec": (255, 248, 188, 240), "shape": "ogee"},
        # 3 Colonial: Heavy charred timber / brass stud rim + bright sunlit ochre pointer
        {"rim": (46, 30, 16, 255), "trim": (146, 92, 36, 255), "top": (255, 232, 92, 255), "bot": (224, 154, 24, 255), "spec": (255, 250, 195, 235), "shape": "timber"},
        # 4 Ming China: Black lacquer + cinnabar red trim + gilded bronze cloud-winged chevron
        {"rim": (34, 20, 18, 255), "trim": (176, 44, 32, 255), "top": (255, 228, 86, 255), "bot": (226, 148, 16, 255), "spec": (255, 248, 195, 240), "shape": "cloud"},
        # 5 Japan: Charcoal iron tetsu border + hammered gold-leaf sharp yajiri arrowhead
        {"rim": (28, 30, 38, 255), "trim": (104, 108, 124, 255), "top": (255, 232, 96, 255), "bot": (218, 152, 20, 255), "spec": (255, 250, 202, 245), "shape": "yajiri"},
        # 6 Mughal India: Warm sandstone rim + ornate marigold-gold lotus petal chevron
        {"rim": (62, 36, 18, 255), "trim": (182, 106, 36, 255), "top": (255, 220, 72, 255), "bot": (230, 142, 14, 255), "spec": (255, 244, 182, 240), "shape": "lotus"},
    ]

    cx = SS // 2
    for idx, cfg in enumerate(styles_cfg):
        shape = cfg["shape"]
        # Large, bold silhouettes filling ~86% of cell height (y=24..360) pointing UP into entrance
        if shape == "chevron":
            outer = [(cx, 24), (354, 198), (274, 198), (274, 356), (110, 356), (110, 198), (30, 198)]
            inner = [(cx, 54), (318, 180), (252, 180), (252, 334), (132, 334), (132, 180), (66, 180)]
        elif shape == "faceted":
            outer = [(cx, 22), (350, 190), (302, 224), (264, 202), (264, 356), (120, 356), (120, 202), (82, 224), (34, 190)]
            inner = [(cx, 52), (316, 182), (248, 184), (244, 334), (140, 334), (136, 184), (68, 182)]
        elif shape == "ogee":
            outer = [(cx, 18), (266, 110), (354, 194), (268, 200), (256, 326), (cx, 362), (128, 326), (116, 200), (30, 194), (118, 110)]
            inner = [(cx, 48), (250, 128), (314, 182), (248, 184), (238, 310), (cx, 338), (146, 310), (136, 184), (70, 182), (134, 128)]
        elif shape == "timber":
            outer = [(cx, 26), (354, 202), (276, 202), (276, 354), (108, 354), (108, 202), (30, 202)]
            inner = [(cx, 56), (318, 184), (254, 184), (254, 332), (130, 332), (130, 184), (66, 184)]
        elif shape == "cloud":
            outer = [(cx, 22), (284, 126), (360, 192), (324, 226), (270, 202), (270, 356), (114, 356), (114, 202), (60, 226), (24, 192), (100, 126)]
            inner = [(cx, 52), (322, 184), (252, 184), (250, 334), (134, 334), (132, 184), (62, 184)]
        elif shape == "yajiri":
            outer = [(cx, 16), (350, 212), (258, 188), (240, 358), (144, 358), (126, 188), (34, 212)]
            inner = [(cx, 48), (310, 192), (236, 172), (222, 336), (162, 336), (148, 172), (74, 192)]
        else:  # lotus
            outer = [(cx, 20), (276, 114), (354, 196), (276, 206), (258, 356), (126, 356), (108, 206), (30, 196), (108, 114)]
            inner = [(cx, 50), (318, 184), (250, 186), (242, 334), (142, 334), (134, 186), (66, 184)]

        # 1) Soft drop shadow under indicator
        shad = Image.new("RGBA", (SS, SS), (0, 0, 0, 0))
        ImageDraw.Draw(shad).polygon([(px, py + 16) for px, py in outer], fill=(12, 8, 4, 155))
        shad = shad.filter(ImageFilter.GaussianBlur(radius=14))

        # 2) Outer rim & regional bevel trim
        body = Image.new("RGBA", (SS, SS), (0, 0, 0, 0))
        dr = ImageDraw.Draw(body)
        dr.polygon(outer, fill=cfg["rim"])
        # Inner colored architectural trim ring
        mid = [(int(px * 0.72 + cx * 0.28), int(py * 0.72 + 195 * 0.28)) for px, py in outer]
        # Scale outer inward slightly toward centroid
        cy_m = sum(py for _, py in outer) / len(outer)
        trim_poly = [(int(cx + (px - cx) * 0.90), int(cy_m + (py - cy_m) * 0.90)) for px, py in outer]
        dr.polygon(trim_poly, fill=cfg["trim"])
        dr.polygon(inner, fill=cfg["top"])

        # Apply smooth vertical golden gradient + top ridge highlight on the arrow face
        arr = np.asarray(body, dtype=np.float32)
        alpha = arr[:, :, 3:4]
        mask_in = Image.new("L", (SS, SS), 0)
        ImageDraw.Draw(mask_in).polygon(inner, fill=255)
        m_arr = (np.asarray(mask_in, dtype=np.float32) / 255.0)[:, :, None]
        yy = np.linspace(0.0, 1.0, SS, dtype=np.float32)[:, None, None]
        t_col = np.array(cfg["top"][:3], dtype=np.float32)[None, None, :]
        b_col = np.array(cfg["bot"][:3], dtype=np.float32)[None, None, :]
        grad_rgb = t_col * (1.0 - yy * 0.75) + b_col * (yy * 0.75)
        # Central ridge highlight line along symmetry axis
        xx_grid = np.arange(SS, dtype=np.float32)[None, :, None]
        ridge = np.exp(-((xx_grid - cx) / 22.0) ** 2) * 0.22
        grad_rgb = np.clip(grad_rgb + np.array([255, 250, 210], dtype=np.float32)[None, None, :] * ridge, 0, 255)
        arr[:, :, :3] = arr[:, :, :3] * (1.0 - m_arr) + grad_rgb * m_arr
        arr[:, :, 3:4] = alpha

        # Composite shadow + body
        comp = Image.alpha_composite(shad, Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGBA"))
        # Crisp bright top specular accent line along arrowhead tip
        s_dr = ImageDraw.Draw(comp, "RGBA")
        s_dr.line([inner[1], inner[0], inner[-1]], fill=cfg["spec"], width=8)

        # Downsample 4x -> 96x96
        tile_im = comp.resize((S, S), Image.LANCZOS)
        strip_alb.paste(tile_im, (idx * S, 0))

        # Generate upward-tilted carved bevel normal map
        from scipy.ndimage import sobel
        a_np = np.asarray(tile_im, dtype=np.float32)
        h_map = (a_np[:, :, 3] / 255.0) * (0.4 + 0.6 * (a_np[:, :, :3].mean(axis=2) / 255.0))
        gx = sobel(h_map, axis=1) * 1.4
        gy = sobel(h_map, axis=0) * 1.4
        nz = np.ones_like(gx)
        ln = np.sqrt(gx * gx + gy * gy + nz * nz) + 1e-6
        n_np = np.zeros((S, S, 4), dtype=np.uint8)
        n_np[:, :, 0] = np.clip(((-gx / ln) * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
        n_np[:, :, 1] = np.clip(((-gy / ln) * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
        n_np[:, :, 2] = np.clip(((nz / ln) * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
        n_np[:, :, 3] = 28
        strip_nrm.paste(Image.fromarray(n_np, "RGBA"), (idx * S, 0))

    strip_alb.save(out_p / "hd_door_arrows.png", optimize=True)
    strip_nrm.save(out_p / "hd_door_arrows_nrm.png", optimize=True)
    print("Generated 672x96 style-matched hd_door_arrows.png + _nrm.png")
