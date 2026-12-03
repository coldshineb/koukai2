"""build_port_props.py — 基于全图洋红扣像 + 连通域精准切分构建 4×3 手绘 HD-2D 港内植被图集 (Albedo + Normal)，
并为全部 101 个港口生成完全固定、确定性的港湾停泊帆船与草地树木/草丛配置，直接写入 hd_ports.json。
"""

from __future__ import annotations

import json
import math
import pathlib
import random
import numpy as np
from PIL import Image
from scipy.ndimage import binary_dilation, gaussian_filter, label, sobel

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW_PROPS = ROOT / "tools" / "hd_assets" / "port_props_raw.jpg"
OUT_PROPS_ALB = ROOT / "web" / "assets" / "art" / "hd" / "buildings" / "hd_port_props.png"
OUT_PROPS_NRM = ROOT / "web" / "assets" / "art" / "hd" / "buildings" / "hd_port_props_nrm.png"
HD_PORTS_JSON = ROOT / "web" / "assets" / "data" / "hd_ports.json"

CELL_SZ = 256
GRID_COLS = 4
GRID_ROWS = 3

# 12 种港内草地装饰物定义 (ground=1 贴地绘制在人物脚下; ground=0 立面按 sortY 与建筑/角色交错遮挡)
PROP_DEFS = [
    {"id": "tree_oak",     "col": 0, "row": 0, "size": 3.25, "ground": 0, "elev": 0.78},
    {"id": "tree_cypress", "col": 1, "row": 0, "size": 3.35, "ground": 0, "elev": 0.80},
    {"id": "tree_palm",    "col": 2, "row": 0, "size": 3.25, "ground": 0, "elev": 0.78},
    {"id": "tree_pine",    "col": 3, "row": 0, "size": 3.15, "ground": 0, "elev": 0.78},
    {"id": "tree_olive",   "col": 0, "row": 1, "size": 2.75, "ground": 0, "elev": 0.72},
    {"id": "tree_blossom", "col": 1, "row": 1, "size": 2.85, "ground": 0, "elev": 0.74},
    {"id": "bush_lush",    "col": 2, "row": 1, "size": 1.55, "ground": 0, "elev": 0.54},
    {"id": "bush_flower",  "col": 3, "row": 1, "size": 1.48, "ground": 0, "elev": 0.52},
    {"id": "grass_tuft",   "col": 0, "row": 2, "size": 1.28, "ground": 1, "elev": 0.06},
    {"id": "grass_fern",   "col": 1, "row": 2, "size": 1.40, "ground": 1, "elev": 0.06},
    {"id": "grass_clover", "col": 2, "row": 2, "size": 1.48, "ground": 1, "elev": 0.06},
    {"id": "grass_reeds",  "col": 3, "row": 2, "size": 1.38, "ground": 1, "elev": 0.06},
]

# 7 套港口文化风格对应的树种权重分布
STYLE_TREES: dict[int, list[tuple[int, float]]] = {
    0: [(0, 0.36), (1, 0.24), (4, 0.30), (5, 0.10)],  # 伊比利亚/地中海：橡树、柏树、橄榄橘树、花树
    1: [(0, 0.52), (1, 0.30), (5, 0.18)],             # 汉萨/北欧：橡树、松柏、花树
    2: [(2, 0.50), (4, 0.30), (1, 0.20)],             # 奥斯曼/阿拉伯：椰枣棕榈、橄榄、柏树
    3: [(2, 0.45), (0, 0.35), (4, 0.20)],             # 殖民地/加勒比/非洲：棕榈、阔叶树、柑橘树
    4: [(3, 0.52), (5, 0.30), (0, 0.18)],             # 明朝/中华：迎客松、花树、大树
    5: [(3, 0.44), (5, 0.46), (0, 0.10)],             # 日本：造型松、樱/花树、绿树
    6: [(2, 0.52), (4, 0.28), (5, 0.20)],             # 莫卧儿/印度东南亚：棕榈、果树、花树
}

STYLE_BUSHES: dict[int, list[tuple[int, float]]] = {
    0: [(6, 0.55), (7, 0.45)],
    1: [(6, 0.62), (7, 0.38)],
    2: [(6, 0.65), (7, 0.35)],
    3: [(6, 0.52), (7, 0.48)],
    4: [(6, 0.55), (7, 0.45)],
    5: [(6, 0.50), (7, 0.50)],
    6: [(6, 0.52), (7, 0.48)],
}

STYLE_GRASS: dict[int, list[tuple[int, float]]] = {
    0: [(8, 0.26), (9, 0.22), (10, 0.30), (11, 0.22)],
    1: [(8, 0.28), (9, 0.30), (10, 0.24), (11, 0.18)],
    2: [(8, 0.32), (10, 0.22), (11, 0.46)],
    3: [(8, 0.26), (9, 0.34), (10, 0.18), (11, 0.22)],
    4: [(8, 0.26), (9, 0.28), (10, 0.24), (11, 0.22)],
    5: [(8, 0.24), (9, 0.26), (10, 0.30), (11, 0.20)],
    6: [(8, 0.26), (9, 0.32), (10, 0.18), (11, 0.24)],
}

# 外传在阿尔及尔(4)与热那亚(8)额外添加的建筑与道路区域，布点时主动避让
GAIDEN_EXTRA_RECTS: dict[int, list[tuple[int, int, int, int]]] = {
    4: [(45, 86, 7, 5), (42, 86, 10, 8)],
    8: [(65, 37, 7, 5), (63, 41, 9, 15)],
}


def _weighted_pick(rng: random.Random, items: list[tuple[int, float]]) -> int:
    tot = sum(w for _, w in items)
    r = rng.random() * tot
    acc = 0.0
    for val, w in items:
        acc += w
        if r <= acc:
            return val
    return items[-1][0]


def _extract_12_foliage_sprites(src_rgb: Image.Image) -> dict[tuple[int, int], Image.Image]:
    """整图洋红扣像后通过连通域与期望格心精确聚类，杜绝硬切网格截断树冠/树干与纤细芦苇茎。"""
    arr = np.asarray(src_rgb.convert("RGB"), dtype=np.float32)
    H, W, _ = arr.shape
    r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]

    # 洋红背景判据（略放宽以保护细芦苇茎与浅绿叶尖，同时彻底扣净纯洋红）
    m_diff = np.minimum(r, b) - g
    rb_sim = np.abs(r - b)
    bg_score = m_diff - rb_sim * 0.46
    is_solid_bg = (bg_score > 58.0) & (np.minimum(r, b) > 135.0)
    alpha = np.clip((62.0 - bg_score) / 42.0, 0.0, 1.0)
    alpha = np.where(is_solid_bg, 0.0, alpha)

    # 半透明边反向剥离洋红背景色并压帽残留紫溢色
    fringe = (alpha > 0.0) & (alpha < 0.98)
    a_safe = np.maximum(alpha, 0.24)
    r = np.where(fringe, np.clip((r - (1.0 - alpha) * 255.0) / a_safe, 0.0, 255.0), r)
    g = np.where(fringe, np.clip(g / a_safe, 0.0, 255.0), g)
    b = np.where(fringe, np.clip((b - (1.0 - alpha) * 255.0) / a_safe, 0.0, 255.0), b)

    m_diff2 = np.minimum(r, b) - g
    rb_sim2 = np.abs(r - b)
    spill = (alpha > 0.0) & (m_diff2 > 6.0) & (rb_sim2 < 72.0) & (b > g + 8.0)
    if np.any(spill):
        cap = np.minimum(245.0, g + 10.0)
        r = np.where(spill, np.minimum(r, cap + 6.0), r)
        b = np.where(spill, np.minimum(b, cap), b)

    full_rgba = np.zeros((H, W, 4), dtype=np.uint8)
    full_rgba[:, :, 0] = np.clip(r, 0, 255).astype(np.uint8)
    full_rgba[:, :, 1] = np.clip(g, 0, 255).astype(np.uint8)
    full_rgba[:, :, 2] = np.clip(b, 0, 255).astype(np.uint8)
    full_rgba[:, :, 3] = np.clip(alpha * 255.0, 0, 255).astype(np.uint8)

    # 轻度膨胀 2px 后做连通域聚类（确保双柏树细枝/芦苇穗与主体可靠归位）
    fg = alpha > 0.14
    lbl, n_c = label(binary_dilation(fg, iterations=2))
    counts = np.bincount(lbl.ravel()) if n_c > 0 else np.zeros(1, dtype=int)

    # 12 个期望槽位中心（比例坐标，结合实际原图三行排布）
    row_centers = [0.21, 0.58, 0.87]
    col_centers = [0.14, 0.39, 0.62, 0.86]

    slot_masks: dict[tuple[int, int], np.ndarray] = {
        (row, col): np.zeros((H, W), dtype=bool)
        for row in range(GRID_ROWS)
        for col in range(GRID_COLS)
    }

    for cid in range(1, n_c + 1):
        if counts[cid] < 25:
            continue
        ys, xs = np.where(lbl == cid)
        cx_n = float(xs.mean()) / W
        cy_n = float(ys.mean()) / H
        best_slot = min(
            slot_masks.keys(),
            key=lambda rc: ((cx_n - col_centers[rc[1]]) * 1.15) ** 2 + ((cy_n - row_centers[rc[0]]) * 1.45) ** 2,
        )
        # 底部草丛格过滤悬空细碎芦苇穗 (< 600px 的游离小块)，避免缩小后像漂浮点
        if best_slot == (2, 3) and counts[cid] < 600:
            continue
        slot_masks[best_slot] |= (lbl == cid)

    out_sprites: dict[tuple[int, int], Image.Image] = {}
    for (row, col), mask in slot_masks.items():
        ys, xs = np.where(mask & fg)
        if len(xs) == 0:
            out_sprites[(row, col)] = Image.new("RGBA", (CELL_SZ, CELL_SZ), (0, 0, 0, 0))
            continue
        x0, x1 = max(0, int(xs.min()) - 2), min(W, int(xs.max()) + 3)
        y0, y1 = max(0, int(ys.min()) - 2), min(H, int(ys.max()) + 3)
        sub_rgba = full_rgba[y0:y1, x0:x1].copy()
        sub_keep = binary_dilation(mask[y0:y1, x0:x1], iterations=1)
        sub_rgba[:, :, 3] = np.where(sub_keep, sub_rgba[:, :, 3], 0)

        # 低矮草丛底缘柔化淡出，自然融入草地
        if row == 2:
            ch = sub_rgba.shape[0]
            fade_rows = max(4, int(ch * 0.14))
            ramp = np.linspace(0.22, 1.0, fade_rows, dtype=np.float32)[::-1][:, None]
            sub_rgba[ch - fade_rows:, :, 3] = np.clip(
                sub_rgba[ch - fade_rows:, :, 3].astype(np.float32) * ramp, 0, 255
            ).astype(np.uint8)

        out_sprites[(row, col)] = Image.fromarray(sub_rgba, "RGBA")
    return out_sprites


def _make_prop_normal(cell_rgba: Image.Image, elev_base: float, is_grass: bool) -> Image.Image:
    """生成干净无轮廓毛刺的植物切线空间法线图 (_nrm) 与高程通道 (alpha)。"""
    arr = np.asarray(cell_rgba, dtype=np.float32)
    H, W, _ = arr.shape
    solid_f = (arr[:, :, 3] >= 115.0).astype(np.float32)
    solid_m = solid_f > 0.5

    if is_grass:
        nrm = np.zeros((H, W, 4), dtype=np.uint8)
        nrm[:, :, 0] = 128
        nrm[:, :, 1] = 140
        nrm[:, :, 2] = 252
        nrm[:, :, 3] = np.where(solid_m, int(round(elev_base * 255.0)), 0).astype(np.uint8)
        return Image.fromarray(nrm, "RGBA")

    lum = (0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]) / 255.0
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    ys, xs = np.where(solid_m)
    if len(xs) > 0:
        cx = float(xs.mean())
        cy = float(ys.min() + (ys.max() - ys.min()) * 0.42)
        rx = max(12.0, float(xs.max() - xs.min()) * 0.52)
        ry = max(12.0, float(ys.max() - ys.min()) * 0.52)
        rel_y = np.clip((yy - float(ys.min())) / max(1.0, float(ys.max() - ys.min())), 0.0, 1.0)
    else:
        cx, cy, rx, ry = W * 0.5, H * 0.45, W * 0.4, H * 0.4
        rel_y = yy / max(1.0, float(H))

    dx_n = np.clip((xx - cx) / rx, -1.0, 1.0)
    dy_n = np.clip((yy - cy) / ry, -1.0, 1.0)
    dome = np.sqrt(np.maximum(0.0, 1.0 - np.minimum(1.0, dx_n * dx_n * 0.65 + dy_n * dy_n * 0.65)))

    h_field = lum * 0.45 + dome * 0.55
    h_num = gaussian_filter(h_field * solid_f, sigma=1.4, mode="nearest")
    h_den = np.maximum(gaussian_filter(solid_f, sigma=1.4, mode="nearest"), 1e-4)
    h_smooth = h_num / h_den
    gx = sobel(h_smooth, axis=1, mode="nearest") / 4.0
    gy = sobel(h_smooth, axis=0, mode="nearest") / 4.0
    inner_w = np.clip((gaussian_filter(solid_f, sigma=1.4, mode="nearest") - 0.55) / 0.45, 0.0, 1.0)

    nx = (-gx * 1.10 + dx_n * 0.28) * inner_w
    ny = (-gy * 1.10 - dy_n * 0.22 + 0.14) * inner_w
    nz = np.ones_like(gx)
    nlen = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6

    elev_arr = np.where(solid_m, np.clip(elev_base + (1.0 - rel_y) * 0.10, 0.0, 0.94), 0.0)
    nrm = np.zeros((H, W, 4), dtype=np.uint8)
    nrm[:, :, 0] = np.clip((nx / nlen * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
    nrm[:, :, 1] = np.clip((ny / nlen * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
    nrm[:, :, 2] = np.clip((nz / nlen * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
    nrm[:, :, 3] = np.clip(elev_arr * 255.0, 0, 255).astype(np.uint8)
    return Image.fromarray(nrm, "RGBA")


def build_props_atlas() -> None:
    src = Image.open(RAW_PROPS).convert("RGB")
    sprites = _extract_12_foliage_sprites(src)

    atlas_alb = Image.new("RGBA", (CELL_SZ * GRID_COLS, CELL_SZ * GRID_ROWS), (0, 0, 0, 0))
    atlas_nrm = Image.new("RGBA", (CELL_SZ * GRID_COLS, CELL_SZ * GRID_ROWS), (128, 128, 255, 0))

    for pdef in PROP_DEFS:
        col, row = pdef["col"], pdef["row"]
        is_grass = bool(pdef["ground"])
        keyed = sprites[(row, col)]

        kw, kh = keyed.size
        max_span = CELL_SZ - 16
        sc = min(max_span / max(1, kw), max_span / max(1, kh))
        nw, nh = max(1, int(round(kw * sc))), max(1, int(round(kh * sc)))
        resized = keyed.resize((nw, nh), Image.Resampling.LANCZOS)

        cell_alb = Image.new("RGBA", (CELL_SZ, CELL_SZ), (0, 0, 0, 0))
        ox = (CELL_SZ - nw) // 2
        oy = CELL_SZ - 8 - nh
        cell_alb.alpha_composite(resized, (ox, oy))
        cell_nrm = _make_prop_normal(cell_alb, elev_base=pdef["elev"], is_grass=is_grass)

        atlas_alb.paste(cell_alb, (col * CELL_SZ, row * CELL_SZ))
        atlas_nrm.paste(cell_nrm, (col * CELL_SZ, row * CELL_SZ))

    OUT_PROPS_ALB.parent.mkdir(parents=True, exist_ok=True)
    atlas_alb.save(OUT_PROPS_ALB, optimize=True)
    atlas_nrm.save(OUT_PROPS_NRM, optimize=True)
    print(f"Saved foliage atlas: {OUT_PROPS_ALB} ({atlas_alb.size}) & {OUT_PROPS_NRM}")


def decode_rle(s: str, length: int = 96 * 96) -> bytearray:
    out = bytearray(length)
    if not s:
        return out
    idx = 0
    for tok in s.split():
        if "*" in tok:
            a, b = tok.split("*")
            v = int(a, 16)
            cnt = int(b)
            end = min(length, idx + cnt)
            out[idx:end] = bytes([v]) * (end - idx)
            idx = end
        elif idx < length:
            out[idx] = int(tok, 16)
            idx += 1
    return out


def bake_port_ships_and_props(port_id: int, prec: dict) -> tuple[list, list]:
    """为单个港口确定性生成固定停泊船只与可行走草地树木/草丛配置。"""
    rng = random.Random(20260517 + port_id * 7919)
    style = int(prec["s"])
    ground = decode_rle(prec.get("ground", ""))
    solid = decode_rle(prec.get("solid", ""))
    doors = prec.get("doors", [])
    buildings = prec.get("b", [])

    bld_rects: list[tuple[int, int, int, int]] = [(int(b[1]), int(b[2]), int(b[3]), int(b[4])) for b in buildings]
    for ex in GAIDEN_EXTRA_RECTS.get(port_id, []):
        bld_rects.append(ex)

    door_pts: list[tuple[int, int]] = []
    for k in range(0, min(24, len(doors)), 2):
        dx, dy = int(doors[k]), int(doors[k + 1])
        if (dx or dy) and dx < 0x5F and dy < 0x5F:
            door_pts.append((dx, dy))

    wharf_x = int(doors[6]) if len(doors) >= 8 and doors[6] < 0x5F else 48
    wharf_y = int(doors[7]) if len(doors) >= 8 and doors[7] < 0x5F else 64

    def g_at(x: int, y: int) -> int:
        if 0 <= x < 96 and 0 <= y < 96:
            return ground[y * 96 + x]
        return -1

    def s_at(x: int, y: int) -> int:
        if 0 <= x < 96 and 0 <= y < 96:
            return solid[y * 96 + x]
        return 1

    # ---------------- 1. 港湾海上固定停泊帆船 ----------------
    water_candidates: list[tuple[int, int, float, bool]] = []
    for y in range(4, 93):
        for x in range(4, 92):
            if g_at(x, y) != 0:
                continue
            # 船底吃水线周围 3×3 格必须全为纯水域（避免船体压上岸堤或绿地）
            if not all(g_at(x + dx, y + dy) == 0 for dy in (-1, 0, 1) for dx in (-1, 0, 1)):
                continue
            # 桅杆上方不可压到建筑实心区域
            if any(rx - 1 <= x <= rx + rw and ry <= y - 2 <= ry + rh for (rx, ry, rw, rh) in bld_rects):
                continue
            near_shore = any(
                g_at(x + dx, y + dy) > 0
                for dy in range(-5, 6)
                for dx in range(-5, 6)
                if max(abs(dx), abs(dy)) >= 2
            )
            dist_wharf = math.hypot(x - wharf_x, y - wharf_y)
            water_candidates.append((x, y, dist_wharf, near_shore))

    ships: list[list] = []
    target_ships = max(5, min(11, 4 + len(water_candidates) // 280))

    # 优先挑 2..3 艘紧邻码头港湾水域的帆船（玩家一出码头即可看到海面停泊船只）
    wharf_cove = [c for c in water_candidates if c[2] <= 17.0 and c[3]]
    shore_ring = [c for c in water_candidates if c[3] and c[2] > 17.0]
    open_bay = [c for c in water_candidates if not c[3]]
    rng.shuffle(wharf_cove)
    rng.shuffle(shore_ring)
    rng.shuffle(open_bay)

    def pick_ship_sprite() -> tuple[int, float]:
        is_large = rng.random() < 0.48
        is_rival_tint = rng.random() < 0.42
        row = (2 if is_rival_tint else 0) + (1 if is_large else 0)
        # 82% 侧舷停泊造型 (2=东, 6=西)，18% 船首/船尾造型 (0=北, 4=南)
        col = rng.choice([2, 6, 2, 6, 2, 6, 2, 6, 2, 0, 4])
        scale = rng.uniform(3.75, 4.15) if is_large else rng.uniform(3.25, 3.60)
        return row * 8 + col, round(scale, 2)

    def try_place_ship(cand: tuple[int, int, float, bool], min_dist: float) -> bool:
        cx, cy, _, _ = cand
        fx = round(cx + rng.uniform(-0.25, 0.25), 1)
        fy = round(cy + rng.uniform(-0.20, 0.20), 1)
        for sh in ships:
            if math.hypot(fx - sh[1], fy - sh[2]) < min_dist:
                return False
        s_idx, sc = pick_ship_sprite()
        ships.append([s_idx, fx, fy, sc])
        return True

    # 1) 码头近海港湾：最多放 3 艘，间距 >= 6.2 格
    for cand in wharf_cove:
        if len(ships) >= 3:
            break
        try_place_ship(cand, min_dist=6.2)

    # 2) 其余近岸与外湾：补足目标艘数
    rest_pool = shore_ring + open_bay + wharf_cove
    for cand in rest_pool:
        if len(ships) >= target_ships:
            break
        try_place_ship(cand, min_dist=7.6)

    # 3) 极窄河道/小港兜底保证至少 4 艘
    if len(ships) < 4:
        for cand in rest_pool:
            if len(ships) >= 4:
                break
            try_place_ship(cand, min_dist=5.0)

    # ---------------- 2. 草地固定装饰：树木、灌木与低矮草丛 (100% 不影响行走) ----------------
    props: list[list] = []

    def near_building(x: float, y: float, pad_x: float, pad_top: float, pad_bot: float) -> bool:
        for (rx, ry, rw, rh) in bld_rects:
            if (rx - pad_x) <= x <= (rx + rw + pad_x) and (ry - pad_top) <= y <= (ry + rh + pad_bot):
                return True
        return False

    def near_door(x: float, y: float, r_min: float) -> bool:
        for (dx, dy) in door_pts:
            if math.hypot(x - (dx + 0.5), y - (dy + 0.5)) < r_min:
                return True
        return False

    tree_cands: list[tuple[int, int]] = []
    bush_cands: list[tuple[int, int]] = []
    grass_cands: list[tuple[int, int]] = []

    for y in range(2, 94):
        for x in range(2, 94):
            if g_at(x, y) != 1 or s_at(x, y) != 0:
                continue
            if not near_building(x + 0.5, y + 0.5, 0.45, 0.45, 0.65) and not near_door(x + 0.5, y + 0.5, 2.0):
                grass_cands.append((x, y))
            if (
                g_at(x - 1, y) == 1 and g_at(x + 1, y) == 1 and g_at(x, y - 1) == 1 and g_at(x, y + 1) == 1
                and s_at(x - 1, y) == 0 and s_at(x + 1, y) == 0 and s_at(x, y - 1) == 0 and s_at(x, y + 1) == 0
                and not near_building(x + 0.5, y + 0.5, 0.9, 0.9, 1.2)
                and not near_door(x + 0.5, y + 0.5, 2.6)
            ):
                bush_cands.append((x, y))
            if all(g_at(x + dx, y + dy) == 1 and s_at(x + dx, y + dy) == 0 for dy in (-1, 0, 1) for dx in (-1, 0, 1)):
                if not near_building(x + 0.5, y + 0.5, 1.6, 1.4, 2.8) and not near_door(x + 0.5, y + 0.5, 3.6):
                    tree_cands.append((x, y))

    walk_grass = len(grass_cands)
    if walk_grass > 0:
        def dist_to_town(pt: tuple[int, int]) -> float:
            if not bld_rects:
                return math.hypot(pt[0] - 48, pt[1] - 48)
            return min(math.hypot(pt[0] - (rx + rw * 0.5), pt[1] - (ry + rh * 0.5)) for (rx, ry, rw, rh) in bld_rects)

        target_trees = max(12, min(72, walk_grass // 72))
        rng.shuffle(tree_cands)
        near_trees = [pt for pt in tree_cands if dist_to_town(pt) <= 22.0]
        far_trees = [pt for pt in tree_cands if dist_to_town(pt) > 22.0]
        near_tree_quota = int(target_trees * 0.65)
        ordered_trees = near_trees[:near_tree_quota * 3] + far_trees + near_trees[near_tree_quota * 3:]

        placed_trees: list[tuple[float, float]] = []
        tree_weights = STYLE_TREES.get(style, STYLE_TREES[0])
        for (tx, ty) in ordered_trees:
            if len(placed_trees) >= target_trees:
                break
            fx = round(tx + 0.5 + rng.uniform(-0.28, 0.28), 1)
            fy = round(ty + 0.5 + rng.uniform(-0.28, 0.28), 1)
            if any(math.hypot(fx - px, fy - py) < 4.2 for (px, py) in placed_trees):
                continue
            p_idx = _weighted_pick(rng, tree_weights)
            sc = round(rng.uniform(0.88, 1.12), 2)
            placed_trees.append((fx, fy))
            props.append([p_idx, fx, fy, sc])

        target_bushes = max(12, min(64, walk_grass // 82))
        rng.shuffle(bush_cands)
        near_bushes = [pt for pt in bush_cands if dist_to_town(pt) <= 22.0]
        far_bushes = [pt for pt in bush_cands if dist_to_town(pt) > 22.0]
        near_bush_quota = int(target_bushes * 0.70)
        ordered_bushes = near_bushes[:near_bush_quota * 3] + far_bushes + near_bushes[near_bush_quota * 3:]

        placed_bushes: list[tuple[float, float]] = []
        bush_weights = STYLE_BUSHES.get(style, STYLE_BUSHES[0])
        for (bx, by) in ordered_bushes:
            if len(placed_bushes) >= target_bushes:
                break
            fx = round(bx + 0.5 + rng.uniform(-0.25, 0.25), 1)
            fy = round(by + 0.5 + rng.uniform(-0.25, 0.25), 1)
            if any(math.hypot(fx - px, fy - py) < 1.9 for (px, py) in placed_trees):
                continue
            if any(math.hypot(fx - px, fy - py) < 2.8 for (px, py) in placed_bushes):
                continue
            p_idx = _weighted_pick(rng, bush_weights)
            sc = round(rng.uniform(0.86, 1.14), 2)
            placed_bushes.append((fx, fy))
            props.append([p_idx, fx, fy, sc])

        target_grass = max(28, min(165, walk_grass // 34))
        rng.shuffle(grass_cands)
        near_grass = [pt for pt in grass_cands if dist_to_town(pt) <= 22.0]
        far_grass = [pt for pt in grass_cands if dist_to_town(pt) > 22.0]
        near_grass_quota = int(target_grass * 0.75)
        ordered_grass = near_grass[:near_grass_quota * 3] + far_grass + near_grass[near_grass_quota * 3:]

        placed_grass: list[tuple[float, float]] = []
        grass_weights = STYLE_GRASS.get(style, STYLE_GRASS[0])
        for (gx, gy) in ordered_grass:
            if len(placed_grass) >= target_grass:
                break
            fx = round(gx + 0.5 + rng.uniform(-0.30, 0.30), 1)
            fy = round(gy + 0.5 + rng.uniform(-0.30, 0.30), 1)
            if any(math.hypot(fx - px, fy - py) < 1.1 for (px, py) in placed_trees):
                continue
            if any(math.hypot(fx - px, fy - py) < 1.1 for (px, py) in placed_bushes):
                continue
            if any(math.hypot(fx - px, fy - py) < 2.1 for (px, py) in placed_grass):
                continue
            p_idx = _weighted_pick(rng, grass_weights)
            sc = round(rng.uniform(0.84, 1.16), 2)
            placed_grass.append((fx, fy))
            props.append([p_idx, fx, fy, sc])

    return ships, props


def main() -> None:
    build_props_atlas()
    data = json.loads(HD_PORTS_JSON.read_text(encoding="utf-8"))
    data["propAtlas"] = {"cols": GRID_COLS, "rows": GRID_ROWS, "cellPx": CELL_SZ}
    data["propDefs"] = [
        {"id": d["id"], "col": d["col"], "row": d["row"], "size": d["size"], "ground": d["ground"]}
        for d in PROP_DEFS
    ]

    tot_ships = 0
    tot_trees = 0
    tot_bushes = 0
    tot_grass = 0
    min_ships = 999
    for pid, prec in enumerate(data["ports"]):
        ships, props = bake_port_ships_and_props(pid, prec)
        prec["ships"] = ships
        prec["props"] = props
        tot_ships += len(ships)
        min_ships = min(min_ships, len(ships))
        for pr in props:
            if pr[0] <= 5:
                tot_trees += 1
            elif pr[0] <= 7:
                tot_bushes += 1
            else:
                tot_grass += 1

    HD_PORTS_JSON.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    sz_kb = HD_PORTS_JSON.stat().st_size / 1024.0
    print(
        f"Baked all {len(data['ports'])} ports into {HD_PORTS_JSON} ({sz_kb:.1f} KB): "
        f"ships={tot_ships} (min={min_ships}/port), trees={tot_trees}, bushes={tot_bushes}, grass={tot_grass}"
    )
    print("Port 0 (Lisbon) ships:", data["ports"][0]["ships"])
    print("Port 0 (Lisbon) props count:", len(data["ports"][0]["props"]))


if __name__ == "__main__":
    main()
