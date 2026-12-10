"""build_textures.py — 生成大航海时代 II 港口 PBR 材质图集
为每个港口图集 (portchip_0..6) 与角色图集 (chars) 生成 4× 分辨率贴图：
  - portchip_{s}.png      : 高质感真彩漫反射贴图 (Albedo，保留锐利石砖/瓦片/木纹/草叶颗粒感)
  - portchip_{s}_nrm.png  : 切线空间凹凸法线 (RGB) + 物理高程遮挡高度 (A，用于实时斜向太阳投影)
  - portchip_{s}_mat.png  : 材质属性掩膜 (R=水体动态反射遮罩, G=夜景发光窗户/灯火, B=高光/湿润度, A=漫反射保留度)
  - chars.png / chars_nrm.png : 4× 清晰轮廓角色与法线高光贴图
"""
import argparse
import json
import math
import os
from collections import deque
from PIL import Image
import numpy as np
from scipy.ndimage import binary_closing, binary_dilation, binary_fill_holes, distance_transform_edt, gaussian_filter, label, sobel, zoom

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ART_SHEETS = os.path.join(ROOT, "web", "assets", "art", "sheets")
SHEETS_DIR = os.path.join(ROOT, "web", "assets", "art", "sheets")
PORTCHIP_JSON = os.path.join(ROOT, "web", "assets", "data", "portchip.json")
PORTMAP_JSON = os.path.join(ROOT, "web", "assets", "data", "portmap.json")

DAY_PAL_RAW = [
    0, 0, 0,   13, 0, 4,   0, 13, 4,   10, 13, 6,
    6, 0, 10,  15, 0, 10,  6, 15, 10,  13, 15, 14,
    9, 7, 7,   12, 0, 4,   0, 10, 6,   5, 14, 11,
    15, 0, 8,  6, 0, 7,    6, 0, 11,   13, 15, 14,
]

def dac8(v4: int) -> int:
    return round((v4 & 15) * 4 * 255 / 63)

DAY_PAL_RGB = np.array([
    (dac8(DAY_PAL_RAW[i * 3 + 1]), dac8(DAY_PAL_RAW[i * 3 + 2]), dac8(DAY_PAL_RAW[i * 3]))
    for i in range(16)
], dtype=np.uint8)

# 温润自然的现代水彩/油画风物理色盘：与航行大地图同一色温体系（避免过曝惨白，保留沙石砖瓦的丰富明暗层次）
MODERN_GROUND_PAL = np.array([
    [54, 46, 44],     # 0: 柔和暖深褐砖缝/地缝阴影
    [28, 80, 178],    # 1: 皇家钴蓝
    [176, 78, 38],    # 2: 暖红陶褐
    [172, 98, 140],   # 3: 紫粉
    [34, 134, 86],    # 4: 翠青
    [52, 142, 198],   # 5: 晴蓝
    [212, 144, 78],   # 6: 暖琥珀灯火/皮肤
    [206, 196, 178],  # 7: 温润暖石灰石膏
    [122, 124, 132],  # 8: 日照浅石灰青石砖
    [16, 68, 144],    # 9: 深港湾蔚蓝 (与海图 DEEP_OCEAN_RGB 严格统一)
    [156, 114, 68],   # 10: 暖沙岩木/实木栈桥
    [198, 166, 114],  # 11: 暖砂岩/沙滩金
    [58, 134, 194],   # 12: 亮波蓝/窗玻璃
    [38, 102, 56],    # 13: 浓草地深林绿 (与海图 FOREST_MOSS_RGB 对齐)
    [68, 140, 70],    # 14: 自然日照草坪
    [214, 204, 186],  # 15: 暖石高光
], dtype=np.float32)

MODERN_SPRITE_PAL = np.array([
    [46, 38, 40],     # 0: 温润水彩深褐描边（柔和不死黑）
    [34, 84, 182],    # 1: 皇家蓝/阴影
    [176, 78, 36],    # 2: 皮革棕红
    [186, 88, 104],   # 3: 暖玫瑰红（避免面颊颧骨偏紫）
    [34, 142, 90],    # 4: 翠绿衣饰
    [56, 150, 208],   # 5: 晴海蓝外衣
    [224, 156, 100],  # 6: 暖肤色
    [222, 208, 186],  # 7: 象牙白衬衫/金发高光
    [104, 108, 124],  # 8: 暖蓝灰阴影
    [26, 76, 172],    # 9: 深蓝
    [146, 88, 38],    # 10: 棕皮革/褐发
    [212, 168, 96],   # 11: 金发/暖高光
    [56, 134, 212],   # 12: 浅蓝
    [36, 106, 84],    # 13: 深绿
    [50, 148, 88],    # 14: 翠绿
    [226, 214, 194],  # 15: 亮象牙白
], dtype=np.float32)

# 建筑专用色盘：保持丰富砖缝与瓦面对比（[66, 56, 52] 沉稳暖石缝，既无死黑点阵亦不显白雾过曝）
MODERN_ARCH_PAL = MODERN_GROUND_PAL.copy()
MODERN_ARCH_PAL[0] = [66, 56, 52]
MODERN_ARCH_PAL[7] = [210, 200, 182]
MODERN_ARCH_PAL[8] = [130, 130, 138]
MODERN_ARCH_PAL[10] = [162, 118, 70]
MODERN_ARCH_PAL[11] = [204, 174, 124]
MODERN_ARCH_PAL[13] = [56, 88, 76]
MODERN_ARCH_PAL[14] = [68, 138, 84]
MODERN_ARCH_PAL[15] = [220, 210, 194]

# 仅对“真正纯大面积平铺”的沙地/草坪/水体做棋盘格消噪，保留砖块与木门肌理
GROUND_DITHER_PAIRS = {
    (10, 11), (11, 10),
    (11, 15), (15, 11),
    (11, 7), (7, 11),
    (13, 14), (14, 13),
    (9, 12), (12, 9),
    (8, 15), (15, 8),
    (8, 7), (7, 8),
    (8, 11), (11, 8),
    (8, 10), (10, 8),
}

# 建筑平滑消除白墙/瓦顶/石壁/木船的颗粒抖动点阵
ARCH_DITHER_PAIRS = {
    (11, 15), (15, 11),
    (11, 7), (7, 11),
    (12, 15), (15, 12),
    (12, 7), (7, 12),
    (13, 14), (14, 13),
    (8, 13), (13, 8),
    (10, 13), (13, 10),
    (9, 12), (12, 9),
    (8, 10), (10, 8),
    (8, 11), (11, 8),
    (10, 11), (11, 10),
    (10, 15), (15, 10),
    (8, 15), (15, 8),
}

# 高对比暗点棋盘（如瓦背/拱廊/船壳中交替的 0-x 点阵）：仅在严格 2×2 棋盘围合时才混融，绝不模糊 1px 直线窗框或桅杆描边
STRONG_ARCH_CHECKER_PAIRS = {
    (0, 8), (8, 0),
    (0, 10), (10, 0),
    (0, 13), (13, 0),
    (0, 11), (11, 0),
    (0, 12), (12, 0),
    (0, 15), (15, 0),
}

SPRITE_DITHER_PAIRS = {
    (1, 5), (5, 1),
    (5, 7), (7, 5),
    (1, 3), (3, 1),
    (2, 6), (6, 2),
    (3, 6), (6, 3),
    (4, 3), (3, 4),
    (8, 12), (12, 8),
    (9, 12), (12, 9),
    (10, 11), (11, 10),
    (6, 11), (11, 6),
    (8, 15), (15, 8),
    (13, 14), (14, 13),
    (8, 9), (9, 8),
}

MAP_PAL_ORDER = [0, 8, 9, 10, 11, 12, 13, 14, 15, 1, 2, 3, 4, 5, 6, 7]

def extract_indices(rgba: np.ndarray, prefer_map: bool = True):
    h, w, _ = rgba.shape
    idx = np.full((h, w), 255, dtype=np.uint8)
    opaque = rgba[:, :, 3] >= 128
    rgb = rgba[:, :, :3].astype(np.int32)
    order = MAP_PAL_ORDER if prefer_map else list(range(16))
    pal = DAY_PAL_RGB[order].astype(np.int32)
    diff = rgb[:, :, None, :] - pal[None, None, :, :]
    dist = np.sum(diff * diff, axis=3)
    best_pos = np.argmin(dist, axis=2)
    best = np.array(order, dtype=np.uint8)[best_pos]
    idx[opaque] = best[opaque]
    return idx

def epx_2x_rgb(img: np.ndarray) -> np.ndarray:
    h, w, c = img.shape
    p = np.pad(img, ((1, 1), (1, 1), (0, 0)), mode="edge")
    P, A, B, C, D = p[1:-1, 1:-1], p[:-2, 1:-1], p[1:-1, 2:], p[1:-1, :-2], p[2:, 1:-1]
    eq = lambda u, v: np.max(np.abs(u - v), axis=2) < 8.0
    cond = (~eq(A, D)) & (~eq(C, B))
    out = np.empty((h * 2, w * 2, c), dtype=img.dtype)
    out[0::2, 0::2] = np.where((cond & eq(C, A))[:, :, None], C, P)
    out[0::2, 1::2] = np.where((cond & eq(A, B))[:, :, None], B, P)
    out[1::2, 0::2] = np.where((cond & eq(D, C))[:, :, None], C, P)
    out[1::2, 1::2] = np.where((cond & eq(B, D))[:, :, None], B, P)
    return out

def epx_2x_mask(mask: np.ndarray) -> np.ndarray:
    h, w = mask.shape
    p = np.pad(mask, ((1, 1), (1, 1)), mode="edge")
    P, A, B, C, D = p[1:-1, 1:-1], p[:-2, 1:-1], p[1:-1, 2:], p[1:-1, :-2], p[2:, 1:-1]
    cond = (A != D) & (C != B)
    out = np.empty((h * 2, w * 2), dtype=mask.dtype)
    out[0::2, 0::2] = np.where(cond & (C == A), C, P)
    out[0::2, 1::2] = np.where(cond & (A == B), B, P)
    out[1::2, 0::2] = np.where(cond & (D == C), C, P)
    out[1::2, 1::2] = np.where(cond & (B == D), B, P)
    return out

def periodic_noise(sz: int, freqs=(4, 8, 16), seed=42) -> np.ndarray:
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:sz, 0:sz].astype(np.float32) * (2.0 * math.pi / sz)
    acc = np.zeros((sz, sz), dtype=np.float32)
    wsum = 0.0
    for idx_f, freq in enumerate(freqs):
        w = 1.0 / (1.0 + idx_f * 0.75)
        n_dir = 10
        for _ in range(n_dir):
            kx = int(rng.integers(1, freq + 1)) * (1 if rng.random() > 0.5 else -1)
            ky = int(rng.integers(1, freq + 1)) * (1 if rng.random() > 0.5 else -1)
            ph = float(rng.uniform(0, 2.0 * math.pi))
            acc += w * np.sin(kx * xx + ky * yy + ph)
        wsum += w * n_dir
    acc /= max(1e-5, wsum)
    m = np.max(np.abs(acc))
    return acc / max(1e-5, m)

def make_tactile_materials(sz: int = 64):
    """生成区分石板广场、风蚀沙滩/荒漠、自然草簇、海床与建筑风化岩木理的物理高度与微色差贴图"""
    yy, xx = np.mgrid[0:sz, 0:sz].astype(np.float32)

    # 1A. 港口石砌广场/码头铺砖 (错缝方石，柔和风化浅缝隙与温润冷暖块差，仅用于砖石广场格)
    row_idx = np.floor(yy / 16.0)
    ox = (xx + (row_idx % 2) * 8.0) % 16.0
    oy = yy % 16.0
    dx = np.minimum(ox, 16.0 - ox)
    dy = np.minimum(oy, 16.0 - oy)
    edge_d = np.minimum(dx, dy)
    bevel = np.clip(edge_d / 2.6, 0.0, 1.0)
    grout = (1.0 - bevel) ** 1.4
    cell_id = (row_idx % 4) * 4 + (np.floor((xx + (row_idx % 2) * 8.0) / 16.0) % 4)
    tile_tone = np.sin(cell_id * 12.9898) * 0.5
    stone_grain = periodic_noise(sz, (6, 14, 24), seed=107)
    stone_broad = periodic_noise(sz, (2, 4), seed=109)

    plaza_albedo = (
        tile_tone * 5.2
        + stone_broad * 4.5
        + stone_grain * 4.2
        - grout * 10.5
    )[:, :, None] * np.array([1.02, 0.96, 0.84], dtype=np.float32)
    plaza_height = np.clip(0.56 * bevel + 0.14 * stone_grain + 0.12 * stone_broad, 0.0, 1.0)

    # 1B. 自然沙滩/沙漠土路 (风吹微沙波与矿物砂粒，绝无人工瓷砖方格线条)
    wind_phase = (xx * 0.55 + yy * 0.85) * (2.0 * math.pi / sz) * 3.0
    dune_ripple = np.sin(wind_phase + stone_broad * 1.6) * 0.5
    sand_fine = periodic_noise(sz, (8, 16, 28), seed=113)
    sand_albedo = (
        dune_ripple * 3.4
        + stone_broad * 5.5
        + sand_fine * 3.8
    )[:, :, None] * np.array([1.05, 0.96, 0.78], dtype=np.float32)
    sand_height = np.clip(0.45 + 0.22 * dune_ripple + 0.18 * stone_broad + 0.14 * sand_fine, 0.0, 1.0)

    # 2. 自然植物草坪肌理 (柔和团簇起伏与细腻草叶方向微颗粒)
    g_clump = periodic_noise(sz, (3, 7), seed=205)
    g_blade = periodic_noise(sz, (12, 22, 30), seed=208)
    grass_albedo = (g_clump * 8.5 + g_blade * 5.8)[:, :, None] * np.array([0.82, 1.10, 0.62], dtype=np.float32)
    grass_height = np.clip(0.45 + 0.34 * g_clump + 0.22 * g_blade, 0.0, 1.0)

    # 3. 港湾深水底色 (波动由 WebGL2 实时着色器主导)
    w_deep = periodic_noise(sz, (2, 4), seed=303)
    water_albedo = (w_deep * 5.0)[:, :, None] * np.array([0.45, 0.85, 1.2], dtype=np.float32)

    # 4. 建筑石材/木质/灰泥柔和微风化颗粒与雕刻细节 (温润石木肌理与浅浮雕凹凸)
    arch_macro = periodic_noise(sz, (3, 7), seed=401)
    arch_grain = periodic_noise(sz, (12, 22), seed=407)
    arch_albedo = (arch_macro * 5.2 + arch_grain * 4.0)[:, :, None] * np.array([1.0, 0.96, 0.89], dtype=np.float32)
    arch_detail_h = (arch_macro * 0.11 + arch_grain * 0.07).astype(np.float32)

    return plaza_albedo, plaza_height, sand_albedo, sand_height, grass_albedo, grass_height, water_albedo, arch_albedo, arch_detail_h

def bilateral_tile_rgb(
    rgb: np.ndarray,
    mask: np.ndarray,
    sigma_s: float = 1.2,
    sigma_c: float = 34.0,
    radius: int = 2,
) -> np.ndarray:
    """向量化 5×5 保边双边滤波：抹平建筑/瓦片/船体 4× 放大锯齿与色斑，同时保持窗框、砖缝与屋檐锐利"""
    if not np.any(mask):
        return rgb
    h, w, _ = rgb.shape
    pad = radius
    p_rgb = np.pad(rgb, ((pad, pad), (pad, pad), (0, 0)), mode="edge")
    p_msk = np.pad(mask.astype(np.float32), ((pad, pad), (pad, pad)), mode="constant", constant_values=0.0)
    num = np.zeros_like(rgb, dtype=np.float32)
    den = np.zeros((h, w), dtype=np.float32)
    inv_2s2 = 1.0 / (2.0 * sigma_s * sigma_s)
    inv_2c2 = 1.0 / (2.0 * sigma_c * sigma_c)
    for dy in range(-radius, radius + 1):
        for dx in range(-radius, radius + 1):
            ws = math.exp(-(dy * dy + dx * dx) * inv_2s2)
            nb = p_rgb[pad + dy:pad + dy + h, pad + dx:pad + dx + w]
            nm = p_msk[pad + dy:pad + dy + h, pad + dx:pad + dx + w]
            diff = nb - rgb
            dc2 = np.sum(diff * diff, axis=2) / 3.0
            wt = ws * np.exp(-dc2 * inv_2c2) * nm
            num += nb * wt[:, :, None]
            den += wt
    out = np.where((den > 1e-4)[:, :, None] & mask[:, :, None], num / np.maximum(den[:, :, None], 1e-4), rgb)
    return out

def dedither_tile_rgb(
    idx_tile: np.ndarray,
    pal_rgb: np.ndarray,
    dither_pairs: set,
    strict_pairs: set | None = None,
    is_water: np.ndarray | None = None,
    wrap_edges: bool = False,
) -> np.ndarray:
    h, w = idx_tile.shape
    base = pal_rgb[np.clip(idx_tile, 0, 15)].copy()
    out = base.copy()
    clean_idx = idx_tile.copy()
    if is_water is not None:
        water_speck = is_water & ((clean_idx == 0) | (clean_idx == 8))
        out[water_speck] = pal_rgb[9] * 0.88 + pal_rgb[8] * 0.12
        clean_idx[water_speck] = 9

    def get_px(yy, xx):
        if wrap_edges:
            return yy % h, xx % w
        if 0 <= yy < h and 0 <= xx < w:
            return yy, xx
        return None

    for y in range(h):
        for x in range(w):
            ci = int(clean_idx[y, x])
            if ci >= 16:
                continue
            nb = []
            same_orth = 0
            for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                pos = get_px(y + dy, x + dx)
                if pos is not None:
                    ny, nx = pos
                    ni = int(clean_idx[ny, nx])
                    nb.append((ni, base[ny, nx]))
                    if ni == ci:
                        same_orth += 1
            matches = [(ni, rgb) for ni, rgb in nb if (ci, ni) in dither_pairs]
            strict_matches = [(ni, rgb) for ni, rgb in nb if strict_pairs and (ci, ni) in strict_pairs]
            diag_same = 0
            for dy, dx in ((-1, -1), (-1, 1), (1, -1), (1, 1)):
                pos = get_px(y + dy, x + dx)
                if pos is not None and int(clean_idx[pos[0], pos[1]]) == ci:
                    diag_same += 1
            # 1) 通用菱形棋盘网格消除（码头栈桥/斜点阵地板等：0.50/0.50 使交替格点代数归零消除菱形残影）
            if same_orth <= 1 and diag_same >= 2 and len(nb) >= 3:
                avg_orth = np.mean([rgb for _, rgb in nb], axis=0)
                out[y, x] = base[y, x] * 0.50 + avg_orth * 0.50
            elif matches and ((len(matches) >= 2 and diag_same >= 1) or len(matches) >= 3):
                avg_nb = np.mean([rgb for _, rgb in matches], axis=0)
                out[y, x] = base[y, x] * 0.50 + avg_nb * 0.50
            elif strict_matches and (len(strict_matches) >= 2 and diag_same >= 1):
                avg_nb = np.mean([rgb for _, rgb in strict_matches], axis=0)
                out[y, x] = base[y, x] * 0.50 + avg_nb * 0.50
    return out

def height_to_normal_rgba(height: np.ndarray, elevation: np.ndarray, strength: float = 2.6) -> np.ndarray:
    """将微凹凸高度场转成切线空间法线 RGB，并与物理建筑高程 A 通道打包"""
    gx = sobel(height, axis=1, mode="nearest") * (strength / 8.0)
    gy = sobel(height, axis=0, mode="nearest") * (strength / 8.0)
    nx = -gx
    ny = gy  # WebGL 屏幕 Y 朝上对应正 Y
    nz = np.ones_like(height)
    norm = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6
    nx /= norm
    ny /= norm
    nz /= norm
    out = np.empty((*height.shape, 4), dtype=np.uint8)
    out[:, :, 0] = np.clip(np.round((nx * 0.5 + 0.5) * 255.0), 0, 255).astype(np.uint8)
    out[:, :, 1] = np.clip(np.round((ny * 0.5 + 0.5) * 255.0), 0, 255).astype(np.uint8)
    out[:, :, 2] = np.clip(np.round((nz * 0.5 + 0.5) * 255.0), 0, 255).astype(np.uint8)
    out[:, :, 3] = np.clip(np.round(elevation * 255.0), 0, 255).astype(np.uint8)
    return out

def detect_emissive_windows(tile_idx: np.ndarray, t_id: int, p2: int, is_water: np.ndarray) -> np.ndarray:
    """识别建筑暖光门窗 (index 6) 与被暗框包裹的蓝玻璃窗格 (index 12)，用于在黄昏/夜晚亮起暖色灯火"""
    em = np.zeros_like(tile_idx, dtype=np.float32)
    if t_id < p2:
        return em
    # 1. 原版自带暖橙色玻璃/灯笼像素 (index 6) 且不在水面/看板大色块
    warm = (tile_idx == 6) & ~is_water
    em[warm] = 0.95
    # 2. 建筑冷蓝窗格 (index 12，不含成片水域及砖墙孤立 1px 高光麻点): 需连片 >=3px (12/9) 且上下左右 2px 内紧邻黑框/木框 (0/10)
    glass = (tile_idx == 12) & ~is_water
    if np.any(glass) and int(np.sum(is_water)) < 24:
        lbl_g, n_g = label(((tile_idx == 12) | (tile_idx == 9)) & ~is_water)
        pane_mask = np.zeros_like(glass)
        for gid in range(1, n_g + 1):
            gm = (lbl_g == gid)
            if int(np.sum(gm)) >= 3 and int(np.sum(gm & glass)) >= 2:
                pane_mask |= gm
        frame = (tile_idx == 0) | (tile_idx == 10)
        fpad = np.pad(frame.astype(np.int32), ((2, 2), (2, 2)), mode="constant", constant_values=0)
        fsum = sum(fpad[dy:dy + 16, dx:dx + 16] for dy in range(5) for dx in range(5))
        em[glass & pane_mask & (fsum >= 4)] = 0.85
    return em

def compute_portmap_context(meta: dict):
    """统计每个图块集在真实港内地图中的邻接关系，区分岸边系泊船与陆地建筑/道具周围的开放地面"""
    from geography_data import unpack_tiles
    pm = json.load(open(PORTMAP_JSON, "r", encoding="utf-8"))
    chipno = meta["portTilesetIds"]
    tilesets = meta["collisionLimitsByTileset"]
    water_adj = [set() for _ in range(len(tilesets))]
    open_edges = [{} for _ in range(len(tilesets))]
    door_voids = [set() for _ in range(len(tilesets))]

    for s, bounds in enumerate(tilesets):
        p1, p2 = bounds["rightBlockBandStart"], bounds["leftBlockFrom"]
        rgba = np.array(Image.open(os.path.join(ART_SHEETS, f"portchip_{s}.png")).convert("RGBA"))
        idx = extract_indices(rgba, prefer_map=True)
        cols = idx.shape[1] // 16

        def get_t(tid: int) -> np.ndarray:
            r, c = divmod(tid, cols)
            return idx[r * 16:(r + 1) * 16, c * 16:(c + 1) * 16]

        walk_kind = {}
        pure_sea_tids = set()
        for tid in range(idx.shape[0] // 16 * cols):
            t = get_t(tid)
            u = set(np.unique(t).tolist())
            if 9 in u and u.issubset({0, 8, 9, 12}):
                pure_sea_tids.add(tid)
            if tid >= p1 or int(np.sum((t == 9) | (t == 12))) >= 40 or int(np.sum(t == 0)) >= 60:
                continue
            if u.issubset({13, 14}):
                walk_kind[tid] = ("grass", {13, 14})
            elif u.issubset({10, 13, 14}) and 14 in u and int(np.sum(t == 14)) >= 60:
                walk_kind[tid] = ("grass10", {10, 13, 14})
            elif u.issubset({10, 11, 15, 7}):
                walk_kind[tid] = ("sand", {10, 11, 15})
            elif u.issubset({8, 11, 15}) and 11 in u:
                walk_kind[tid] = ("dither_sand", {8, 11, 15})
            elif u.issubset({8, 10, 11}) and 10 in u:
                walk_kind[tid] = ("dither_earth", {8, 10})
            elif u.issubset({0, 8, 10, 11, 13, 14, 15}):
                walk_kind[tid] = ("mixed", {10, 11, 13, 14, 15})

        adj_pairs = []  # (tid, ei, nb_tid)
        below_nbs: dict[int, set[int]] = {}
        for pid, cs in enumerate(chipno):
            if cs != s or pid >= len(pm["ports"]):
                continue
            grid = unpack_tiles(pm["ports"][pid]["tileRuns"], 96 * 96)
            for r in range(96):
                for c in range(96):
                    tid = grid[r * 96 + c]
                    if r + 1 < 96:
                        below_nbs.setdefault(tid, set()).add(grid[(r + 1) * 96 + c])
                    if tid < p1:
                        continue
                    for ei, (dr, dc) in enumerate(((-1, 0), (0, 1), (1, 0), (0, -1))):
                        nr, nc = r + dr, c + dc
                        if not (0 <= nr < 96 and 0 <= nc < 96):
                            continue
                        nb = grid[nr * 96 + nc]
                        if nb in pure_sea_tids:
                            water_adj[s].add(tid)
                        if nb in walk_kind:
                            k, _ = walk_kind[nb]
                            nbt = get_t(nb)
                            nb_edge = set((nbt[15, :] if ei == 0 else (nbt[:, 0] if ei == 1 else (nbt[0, :] if ei == 2 else nbt[:, 15]))).tolist())
                            if k == "grass":
                                allowed = {13, 14}
                            elif k == "grass10":
                                allowed = {10, 13, 14}
                            elif k == "sand":
                                allowed = {10, 11, 15}
                            elif k == "dither_sand":
                                allowed = {8, 11, 15}
                            elif k == "dither_earth":
                                allowed = {8, 10}
                            else:
                                allowed = set()
                                if {13, 14}.issubset(nb_edge):
                                    allowed |= {13, 14}
                                elif 14 in nb_edge and 10 in nb_edge:
                                    allowed |= {10, 13, 14}
                                if {11, 15}.issubset(nb_edge):
                                    allowed |= {10, 11, 15}
                            if allowed:
                                open_edges[s].setdefault(tid, {}).setdefault(ei, set()).update(allowed)
                        elif nb >= p2 and nb not in water_adj[s] and tid not in WALL_PLAQUE_SKIP_SAND.get(s, set()) and nb not in WALL_PLAQUE_SKIP_SAND.get(s, set()):
                            adj_pairs.append((tid, ei, nb))

        for tid in range(p2, (idx.shape[0] // 16) * cols):
            t = get_t(tid)
            if int(np.sum(t == 0)) < 48:
                continue
            bot0 = int(np.sum(t[15, :] == 0))
            if bot0 >= 10 or any(b < p2 for b in below_nbs.get(tid, ())):
                door_voids[s].add(tid)

        # 多轮传播开放地面边界（例如旱坞船中间的桅杆格 103/115 虽不直接邻接 tile 4，但两侧与 102/104 开放沙地相通）
        unique_adj = set(adj_pairs)
        for _ in range(2):
            changed = False
            for tid, ei, nb in unique_adj:
                if tid in water_adj[s] or nb in water_adj[s] or tid < p2:
                    continue
                nb_emap = open_edges[s].get(nb)
                if not nb_emap:
                    continue
                nb_arr = get_t(nb)
                # 检查 nb 朝向 tid 的边缘是否已有开放地面连通（例如从 nb 对侧开放沙地穿行到朝向 tid 的一侧）
                os_nb, og_nb = extract_outer_ground(nb_arr, s, nb, p2, nb_emap, np.zeros((16, 16), dtype=bool), False)
                bg_nb = os_nb | og_nb
                edge_bg_nb = bg_nb[15, :] if ei == 0 else (bg_nb[:, 0] if ei == 1 else (bg_nb[0, :] if ei == 2 else bg_nb[:, 15]))
                if int(np.sum(edge_bg_nb)) >= 3:
                    vals = set(nb_arr[15, edge_bg_nb].tolist() if ei == 0 else (nb_arr[edge_bg_nb, 0].tolist() if ei == 1 else (nb_arr[0, edge_bg_nb].tolist() if ei == 2 else nb_arr[edge_bg_nb, 15].tolist())))
                    cur = open_edges[s].setdefault(tid, {}).setdefault(ei, set())
                    if not vals.issubset(cur):
                        cur.update(vals)
                        changed = True
            if not changed:
                break
    return water_adj, open_edges, door_voids

# 排除纯米白石膏墙体/招牌图块被误判为沙地（教堂顶十字架 s0:205/s1:53/s3:88 与清真寺尖塔 s2:155..178 均保留外围沙地剥离）
WALL_PLAQUE_SKIP_SAND = {
    0: {83},
    1: {129, 131},
    2: {56},
    3: {89, 169, 181, 189},
    4: {44, 45, 46, 47, 110},
    5: {54, 62, 97},
    6: {56, 157},
}

# 马赛克码头岸壁格：无论 open_edges 是否被相邻水域阻断，均严格剥离最底 y>=14 的地面砖边距（set 0/2 为 {11,15}，set 1 为 {8,10}），绝不向上侵蚀墙体
QUAY_APRON_TILES = {
    0: {108, 109, 130, 132},
    1: {103, 104, 129, 131},
    2: {81, 107, 109},
}

# 船帆/船艏与码头围墙重叠格：将前景船体 (ship_fg, elev=0.88) 与背景围墙 (bg_elev) 分离，使阴影仅由船体投射到围墙及地面
SHIP_OVER_WALL_BG = {
    0: {
        110: (14, 0.0), 111: (14, 0.0), 112: (14, 0.0),
        120: (14, 0.28), 121: (14, 0.28), 122: (14, 0.28),
        130: (108, 0.28), 131: (108, 0.28), 132: (108, 0.28),
    },
    1: {
        105: (14, 0.0), 106: (14, 0.0), 107: (14, 0.0),
        117: (14, 0.28), 118: (14, 0.28), 119: (14, 0.28),
        129: (103, 0.28), 130: (103, 0.28), 131: (103, 0.28),
    },
    2: {
        107: (81, 0.28), 108: (81, 0.28), 109: (81, 0.28),
    },
}

# 与重叠船体相邻的纯围墙/矮墙格保持统一的低矮高程 (0.28 < 0.36)，既不产生墙间假崖影，又能接收前景船帆投下的阴影
QUAY_PARAPET_ELEV = {
    0: {78: 0.28, 91: 0.28, 108: 0.28, 109: 0.28},
    1: {59: 0.28, 74: 0.28, 103: 0.28, 104: 0.28},
    2: {81: 0.28},
}

def extract_outer_ground(tile_idx: np.ndarray, set_idx: int, t_id: int, p2: int, edge_map: dict, is_water: np.ndarray, has_water_adj: bool):
    """从图块邻接步行地面的开放边界向内泛洪，剥离树冠、旱坞船、马车、沙漠斜顶与路缘外围的平地沙地/草地"""
    outer_sand = np.zeros_like(tile_idx, dtype=bool)
    outer_grass = np.zeros_like(tile_idx, dtype=bool)
    if t_id < p2 or np.any(is_water):
        return outer_sand, outer_grass

    if t_id in QUAY_APRON_TILES.get(set_idx, set()):
        apron_vals = (8, 10) if set_idx == 1 else (11, 15)
        if not np.any(tile_idx == 9):
            q2 = deque()
            ms2 = np.zeros_like(tile_idx, dtype=bool)
            run = []
            for x in range(16):
                if int(tile_idx[15, x]) in apron_vals:
                    run.append(x)
                else:
                    if len(run) >= 3:
                        for rx in run:
                            ms2[15, rx] = True
                            q2.append((15, rx))
                    run = []
            if len(run) >= 3:
                for rx in run:
                    ms2[15, rx] = True
                    q2.append((15, rx))
            while q2:
                cy, cx = q2.popleft()
                for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                    ny, nx = cy + dy, cx + dx
                    if 14 <= ny < 16 and 0 <= nx < 16 and not ms2[ny, nx] and int(tile_idx[ny, nx]) in apron_vals:
                        ms2[ny, nx] = True
                        q2.append((ny, nx))
            if int(np.sum(ms2)) >= 6:
                outer_sand |= ms2
        return outer_sand, outer_grass

    if not edge_map:
        return outer_sand, outer_grass

    def flood_group(grp: set[int], allow_mask: np.ndarray | None = None) -> tuple[np.ndarray, set[int]]:
        q = deque()
        loc = np.zeros_like(tile_idx, dtype=bool)
        all_a: set[int] = set()
        valid = np.isin(tile_idx, list(grp)) if allow_mask is None else (np.isin(tile_idx, list(grp)) | allow_mask)
        for ei, allowed in edge_map.items():
            if not (grp & allowed):
                continue
            all_a |= allowed
            coords = [(0, x) for x in range(16)] if ei == 0 else ([(y, 15) for y in range(16)] if ei == 1 else ([(15, x) for x in range(16)] if ei == 2 else [(y, 0) for y in range(16)]))
            run = []
            for y, x in coords:
                if valid[y, x]:
                    run.append((y, x))
                else:
                    if len(run) >= 3:
                        for ry, rx in run:
                            if not loc[ry, rx]:
                                loc[ry, rx] = True
                                q.append((ry, rx))
                    run = []
            if len(run) >= 3:
                for ry, rx in run:
                    if not loc[ry, rx]:
                        loc[ry, rx] = True
                        q.append((ry, rx))
        while q:
            cy, cx = q.popleft()
            for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                ny, nx = cy + dy, cx + dx
                if 0 <= ny < 16 and 0 <= nx < 16 and not loc[ny, nx] and valid[ny, nx]:
                    loc[ny, nx] = True
                    q.append((ny, nx))
        if np.any(loc) and int(np.sum(tile_idx == 0)) >= 45 and allow_mask is None:
            # 砖砌墙体内部均匀散布 0 号灰缝时，不得将整块石墙当成开放平地砂土剥离；真正的外部地面均有连续空旷地带
            d0 = distance_transform_edt(tile_idx != 0)
            if float(d0[loc].max()) < 3.2 or float(np.mean(d0[loc] >= 1.5)) < 0.35:
                return np.zeros_like(tile_idx, dtype=bool), set()
        return loc, all_a

    # 1) 外围草坪 ({13, 14} 与热带/印度 {10, 13, 14} 棋盘草地)：仅允许紧邻 14 且不紧邻黑边 0 的 10 参与连通，绝不侵蚀棕瓦墙体
    mg, ag = flood_group({13, 14})
    if int(np.sum(mg)) >= 12 and {13, 14}.issubset(ag) and int(np.sum(mg & (tile_idx == 14))) >= 3:
        outer_grass |= mg
    if {10, 14}.issubset(ag):
        p14 = np.pad((tile_idx == 14).astype(np.int32), ((1, 1), (1, 1)), mode="constant", constant_values=0)
        s14 = p14[:-2, 1:-1] + p14[2:, 1:-1] + p14[1:-1, :-2] + p14[1:-1, 2:]
        p0 = np.pad((tile_idx == 0).astype(np.int32), ((1, 1), (1, 1)), mode="constant", constant_values=0)
        s0 = p0[:-2, 1:-1] + p0[2:, 1:-1] + p0[1:-1, :-2] + p0[1:-1, 2:]
        g10_allow = (tile_idx == 10) & (s14 >= 1) & (s0 == 0)
        mg10, _ = flood_group({13, 14}, allow_mask=g10_allow)
        if int(np.sum(mg10)) >= 12 and int(np.sum(mg10 & (tile_idx == 14))) >= 6:
            outer_grass |= mg10

    if t_id in WALL_PLAQUE_SKIP_SAND.get(set_idx, set()):
        return outer_sand, outer_grass

    # set 1 旱坞船体行 (141/153/165) 左侧假影 ({0, 8, 10}) 允许穿过非实心黑船壳的孤立棋盘 0 噪点
    checker_zero_mask = None
    if set_idx == 1 and t_id in (141, 153, 165):
        zpad = np.pad((tile_idx == 0).astype(np.int32), ((0, 0), (1, 1)), mode="constant", constant_values=0)
        z_lr = zpad[:, :-2] + zpad[:, 2:]
        checker_zero_mask = (tile_idx == 0) & (z_lr == 0)
        xs = np.arange(16)[None, :]
        checker_zero_mask &= (xs <= 6)

    # 2) 外围棋盘格砂土/泥地 ({8, 11, 15} 如旱坞船、马车、椰树影, {8, 10} 如 set 1 船与 set 5 马匹/篱笆)
    if not has_water_adj:
        for grp, core, col_b in (({8, 11, 15}, {8, 11}, 11), ({8, 10, 11}, {8, 10}, 10), ({8, 10}, {8, 10}, 10)):
            am = checker_zero_mask if (grp == {8, 10, 11} and checker_zero_mask is not None) else None
            md, ad = flood_group(grp, allow_mask=am)
            ok_edge = core.issubset(ad) or (grp == {8, 11, 15} and {11, 15}.issubset(ad))
            if int(np.sum(md)) >= 12 and ok_edge and int(np.sum(md & (tile_idx == 8))) >= 4 and int(np.sum(md & (tile_idx == col_b))) >= 4:
                outer_sand |= md

        # 3) 外围明沙 ({10, 11, 15} 如旱坞船、椰子树、沙漠斜屋顶、围栏)
        ms, a_s = flood_group({10, 11, 15})
        if int(np.sum(ms)) >= 12 and {11, 15}.issubset(a_s) and int(np.sum(ms & (tile_idx == 11))) >= 4 and int(np.sum(ms & (tile_idx == 15))) >= 4:
            outer_sand |= ms

    return outer_sand, outer_grass

def process_portchip_sheet(set_idx: int, p1: int, p2: int, p3: int, mats, water_adj_set: set, open_edge_map: dict, door_void_set: set):
    src_path = os.path.join(ART_SHEETS, f"portchip_{set_idx}.png")
    rgba = np.array(Image.open(src_path).convert("RGBA"))
    idx_all = extract_indices(rgba, prefer_map=True)
    H, W = idx_all.shape
    tile_sz = 16
    tile_size = 128
    sc = tile_size // tile_sz
    hs = tile_size / 64.0
    cols, rows = W // tile_sz, H // tile_sz

    plaza_alb, plaza_hgt, sand_alb, sand_hgt, grass_alb, grass_hgt, water_alb, arch_alb, arch_detail_h = mats
    ref_tid = 5 if set_idx == 1 else (6 if set_idx in (2, 6) else 4)
    ref_r, ref_c = divmod(ref_tid, cols)
    ref_tile_idx = idx_all[ref_r * tile_sz:(ref_r + 1) * tile_sz, ref_c * tile_sz:(ref_c + 1) * tile_sz]
    stone_ref = np.mean(MODERN_GROUND_PAL[ref_tile_idx], axis=(0, 1)).astype(np.float32)

    beach_tid = 13 if set_idx == 4 else (10 if set_idx == 5 else ref_tid)
    b_r, b_c = divmod(beach_tid, cols)
    beach_sand_ref = np.mean(
        MODERN_GROUND_PAL[idx_all[b_r * tile_sz:(b_r + 1) * tile_sz, b_c * tile_sz:(b_c + 1) * tile_sz]],
        axis=(0, 1),
    ).astype(np.float32)

    # 每个图集自身的纯草坪基准色（如 set 2/6 热带草坪为 {10,14} 橄榄绿，其余为 {13,14} 翠绿）
    grass_ref = (MODERN_GROUND_PAL[13] * 0.48 + MODERN_GROUND_PAL[14] * 0.52).astype(np.float32)
    grass_ref_tid = 6
    best_g14 = 0
    for gtid in range(p1):
        gr, gc = divmod(gtid, cols)
        gt = idx_all[gr * tile_sz:(gr + 1) * tile_sz, gc * tile_sz:(gc + 1) * tile_sz]
        gu = set(np.unique(gt).tolist())
        g14 = int(np.sum(gt == 14))
        if gu.issubset({10, 13, 14}) and g14 > best_g14:
            best_g14 = g14
            grass_ref_tid = gtid
            grass_ref = np.mean(MODERN_GROUND_PAL[gt], axis=(0, 1)).astype(np.float32)

    alb_out = np.zeros((rows * tile_size, cols * tile_size, 4), dtype=np.uint8)
    nrm_out = np.zeros((rows * tile_size, cols * tile_size, 4), dtype=np.uint8)
    mat_out = np.zeros((rows * tile_size, cols * tile_size, 4), dtype=np.uint8)

    import paint_port
    water_base_rgb = np.array([18.0, 74.0, 152.0], dtype=np.float32)
    drydock_ref_tid = 4 if set_idx in (0, 3) else (5 if set_idx == 1 else 6)
    moored_ships: dict[int, tuple] | None = None
    tree_repaint_set = paint_port.PORT_TREE_TIDS.get(set_idx, set())
    pier_plaid_set = paint_port.PIER_PLAID_TIDS.get(set_idx, set())
    stone_deplaid_set = paint_port.STONE_DEPLAID_TIDS.get(set_idx, set())
    seawall_set = paint_port.SEAWALL_PARAPET_TIDS.get(set_idx, set())
    seawall_lip_set = paint_port.SEAWALL_WATER_LIPS.get(set_idx, set())
    calm_wave_set = paint_port.CALM_WAVE_TIDS.get(set_idx, set())
    puddle_set = paint_port.COURTYARD_PUDDLE_TIDS.get(set_idx, set())

    for r in range(rows):
        if r == 1 and moored_ships is None:
            dr_y, dr_x = divmod(drydock_ref_tid, cols)
            dd_patch = alb_out[dr_y * tile_size:(dr_y + 1) * tile_size, dr_x * tile_size:(dr_x + 1) * tile_size, :3].astype(np.float32)
            moored_ships = paint_port.paint_moored_galleons(
                set_idx, water_base_rgb, water_alb, sand_rgb=stone_ref, drydock_bg_64=dd_patch, tile_size=tile_size
            )
        for c in range(cols):
            t_id = r * cols + c
            dy, dx = r * tile_size, c * tile_size

            # 高精度手绘港湾靠泊大船（横向 6×6 / 纵向 3×3 / 3×4 多格拼接无缝替代马赛克与黑碎船条）
            if moored_ships is not None and t_id in moored_ships:
                s_alb, s_nrm, s_wat, s_spec = moored_ships[t_id]
                alb_out[dy:dy + tile_size, dx:dx + tile_size, :3] = np.clip(np.round(s_alb), 0, 255).astype(np.uint8)
                alb_out[dy:dy + tile_size, dx:dx + tile_size, 3] = 255
                nrm_out[dy:dy + tile_size, dx:dx + tile_size] = s_nrm
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 0] = np.clip(np.round(s_wat * 255.0), 0, 255).astype(np.uint8)
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 1] = 0
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 2] = np.clip(np.round(s_spec * 255.0), 0, 255).astype(np.uint8)
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 3] = 255
                continue

            tile_idx = idx_all[r * tile_sz:(r + 1) * tile_sz, c * tile_sz:(c + 1) * tile_sz]
            is_walk = t_id < p2

            # 平静港湾碎浪格（消除 Set 0 56 等白牙锯齿水面线）
            if t_id in calm_wave_set:
                cw_alb, cw_nrm, cw_wat, cw_spec = paint_port.paint_calm_harbor_wave(water_base_rgb, water_alb, t_id, tile_size=tile_size)
                alb_out[dy:dy + tile_size, dx:dx + tile_size, :3] = np.clip(np.round(cw_alb), 0, 255).astype(np.uint8)
                alb_out[dy:dy + tile_size, dx:dx + tile_size, 3] = 255
                nrm_out[dy:dy + tile_size, dx:dx + tile_size] = cw_nrm
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 0] = np.clip(np.round(cw_wat * 255.0), 0, 255).astype(np.uint8)
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 1] = 0
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 2] = np.clip(np.round(cw_spec * 255.0), 0, 255).astype(np.uint8)
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 3] = 255
                continue

            # 街头湿润石地水渍（替换长崎街头突发亮蓝泼漆）
            if t_id in puddle_set:
                pd_alb, pd_nrm = paint_port.paint_courtyard_damp_cobble(stone_ref, t_id, tile_size=tile_size)
                alb_out[dy:dy + tile_size, dx:dx + tile_size, :3] = np.clip(np.round(pd_alb), 0, 255).astype(np.uint8)
                alb_out[dy:dy + tile_size, dx:dx + tile_size, 3] = 255
                nrm_out[dy:dy + tile_size, dx:dx + tile_size] = pd_nrm
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 0] = 0
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 1] = 0
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 2] = int(round(0.17 * 255.0))
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 3] = 255
                continue

            # 植物树木重绘（宽叶橡树/椰枣树/苍松，彻底替换模糊像素三角树）
            if t_id in tree_repaint_set:
                uses_sand_bg = set_idx in (2, 3, 6) and int(np.sum((tile_idx == 11) | (tile_idx == 15))) >= 18
                bg_c = (MODERN_GROUND_PAL[11] * 0.55 + MODERN_GROUND_PAL[15] * 0.45) if uses_sand_bg else grass_ref
                t_alb, t_nrm, _, t_spec = paint_port.paint_botanical_tree(set_idx, t_id, bg_c, tile_size=tile_size)
                alb_out[dy:dy + tile_size, dx:dx + tile_size, :3] = np.clip(np.round(t_alb), 0, 255).astype(np.uint8)
                alb_out[dy:dy + tile_size, dx:dx + tile_size, 3] = 255
                nrm_out[dy:dy + tile_size, dx:dx + tile_size] = t_nrm
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 0] = 0
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 1] = 0
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 2] = np.clip(np.round(t_spec * 255.0), 0, 255).astype(np.uint8)
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 3] = 255
                continue

            # 港湾防波堤护栏条石重绘（消除重复锯齿白牙）
            if t_id in seawall_set or t_id in seawall_lip_set:
                w_alb, w_nrm, w_wat, w_spec = paint_port.paint_seawall_parapet(stone_ref, t_id in seawall_lip_set, water_base_rgb, tile_size=tile_size)
                alb_out[dy:dy + tile_size, dx:dx + tile_size, :3] = np.clip(np.round(w_alb), 0, 255).astype(np.uint8)
                alb_out[dy:dy + tile_size, dx:dx + tile_size, 3] = 255
                nrm_out[dy:dy + tile_size, dx:dx + tile_size] = w_nrm
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 0] = np.clip(np.round(w_wat * 255.0), 0, 255).astype(np.uint8)
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 1] = 0
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 2] = np.clip(np.round(w_spec * 255.0), 0, 255).astype(np.uint8)
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 3] = 255
                continue

            # 行会/港口店铺方框徽章重绘（严格匹配 16×16 方框牌面轮廓，覆及全 7 套图集 11 种蓝/绿/深底/白石铭牌）
            inner_b = tile_idx[2:14, 2:14]
            bz_set = (tile_idx == 6) | (tile_idx == 7) | (tile_idx == 10) | (tile_idx == 11) | (tile_idx == 12) | (tile_idx == 15)
            is_guild_plaque = (
                t_id >= 48
                and int(tile_idx[0, 0]) == 0
                and int(tile_idx[15, 15]) == 0
                and int(np.sum(tile_idx[15, :] == 0)) >= 14
                and int(tile_idx[14, 0]) == 0
                and int(tile_idx[14, 1]) == 0
                and int(tile_idx[14, 15]) == 0
                and int(tile_idx[13, 0]) == 0
                and int(np.sum(bz_set[14, 2:14])) >= 10
                and int(np.sum(bz_set[0, 1:])) >= 13
                and int(np.sum(tile_idx == 14)) == 0
                and (int(np.sum(tile_idx == 13)) == 0 or (int(np.sum(tile_idx[1:14, 0] == 0)) >= 11 and int(np.sum(tile_idx[2:13, 1:15] == 13)) >= 8))
            )
            if is_guild_plaque:
                is_dark_plaque = int(np.sum((inner_b == 1) | (inner_b == 9))) < 18
                sign_wall = (
                    np.array([94.0, 100.0, 111.0], dtype=np.float32)
                    if (set_idx == 0 and t_id in (83, 100, 224))
                    else (np.array([162.0, 143.0, 117.0], dtype=np.float32) if set_idx == 0 else stone_ref)
                )
                s_alb, s_nrm = paint_port.paint_guild_sign(tile_idx, sign_wall, is_dark_plaque=is_dark_plaque, tile_size=tile_size)
                alb_out[dy:dy + tile_size, dx:dx + tile_size, :3] = np.clip(np.round(s_alb), 0, 255).astype(np.uint8)
                alb_out[dy:dy + tile_size, dx:dx + tile_size, 3] = 255
                nrm_out[dy:dy + tile_size, dx:dx + tile_size] = s_nrm
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 0] = 0
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 1] = 0
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 2] = int(round(0.28 * 255.0))
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 3] = 255
                continue

            # 语义划分：0=结构黑线, 1=水体, 2=砂石路面, 3=草坪, 4=建筑/石墙/木船/树木
            sem = np.full((tile_sz, tile_sz), 4, dtype=np.uint8)
            is_blue = (tile_idx == 9) | (tile_idx == 12)
            # 仅把真正连片水域 (深水连通域>=14 且含>=6深水9 且属于可涉水/临海格；排除长崎蓝布门帘暖帘与建筑蓝窗) 识别为动态水面
            is_cloth_curtain = (set_idx == 5 and t_id in (98, 99, 100, 101, 102, 103, 110, 111, 112, 113, 117))
            lbl_arr, n_comp = label(is_blue, structure=np.ones((3, 3), dtype=np.int32))
            water_base = np.zeros_like(is_blue)
            c0_cnt_pre = int(np.sum(tile_idx == 0))
            c15_cnt_pre = int(np.sum(tile_idx == 15))
            c_ground_pre = int(np.sum((tile_idx == 8) | (tile_idx == 10) | (tile_idx == 11)))
            c_land_pre = c_ground_pre + int(np.sum((tile_idx == 13) | (tile_idx == 14)))
            for cid in range(1, n_comp + 1):
                comp_m = (lbl_arr == cid)
                area = int(np.sum(comp_m))
                deep_cnt = int(np.sum(comp_m & (tile_idx == 9)))
                touches_border = bool(np.any(comp_m[0, :] | comp_m[-1, :] | comp_m[:, 0] | comp_m[:, -1]))
                is_shallow_surf = (
                    (t_id in water_adj_set)
                    and touches_border
                    and (
                        (area >= 1 and c0_cnt_pre <= 36 and c15_cnt_pre >= 60 and c_land_pre >= 100)
                        or (area >= 3 and c0_cnt_pre <= 36 and c15_cnt_pre >= 40 and c_land_pre >= 80)
                        or (area >= 8 and c0_cnt_pre <= 32 and c_ground_pre >= 180)
                    )
                )
                if not is_cloth_curtain and (
                    (area >= 14 and deep_cnt >= 6 and (t_id < p2 or t_id in water_adj_set))
                    or is_shallow_surf
                ):
                    water_base |= comp_m

            # 检测“纯水上波纹/水面倒影影块” (如 153 号水面倒影黑波，仅有 0/8/9/12 无木/石/砖结构；或 105 号海浪白沫)
            non_water_solids = np.sum((tile_idx == 10) | (tile_idx == 11) | (tile_idx == 13) | (tile_idx == 14) | (tile_idx == 1) | (tile_idx == 6))
            pure_water_ripple_tile = (non_water_solids == 0 and int(np.sum(tile_idx == 9)) >= 80) or (
                int(np.sum(is_blue)) >= 140 and non_water_solids == 0
            )
            if pure_water_ripple_tile:
                is_water = np.ones_like(is_blue, dtype=bool)
            else:
                blue_pad = np.pad(water_base.astype(np.int32), ((1, 1), (1, 1)), mode="edge")
                blue_sum = sum(blue_pad[dy:dy + tile_sz, dx:dx + tile_sz] for dy in range(3) for dx in range(3))
                # 靠船体水面中孤立的 0/8 水面阴影（若 3x3 内无实体黄木/白帆且邻域多为深水）也转为柔和深水，避免池塘里飘黑杂草
                solid_hull = (tile_idx == 10) | (tile_idx == 11) | (tile_idx == 15) | (tile_idx == 13) | (tile_idx == 14)
                hull_pad = np.pad(solid_hull.astype(np.int32), ((1, 1), (1, 1)), mode="edge")
                hull_near = sum(hull_pad[dy:dy + tile_sz, dx:dx + tile_sz] for dy in range(3) for dx in range(3))
                is_water = water_base | (((tile_idx == 0) | (tile_idx == 8)) & (blue_sum >= 4) & (hull_near == 0))
                # 将紧贴海岸浅水的孤立亮浪像素 12 一并纳入动态水体 SDF，消除沙滩边蓝白锯齿小三角
                if t_id >= p1 and int(np.sum(is_water)) >= 12:
                    w_dil = binary_dilation(is_water, structure=np.ones((3, 3), dtype=bool))
                    is_water |= (tile_idx == 12) & w_dil & (np.sum(tile_idx == 0) <= 32)

            uniq_idx = set(np.unique(tile_idx).tolist())
            c0_cnt = int(np.sum(tile_idx == 0))
            # 全 7 套图集原版 1993 烘焙地面投影格（草地/沙地/石砖）：统一清洗为纯正无影地面，交由 WebGL2 单一实时日光投射真实斜影，彻底消除“双重阴影”！
            GRASS_SHADOW_TIDS = {0: {21, 27}, 1: {13, 16, 18, 19}, 2: {10, 15}, 3: {8, 13}, 4: {12, 17}, 5: set(), 6: {10, 15}}
            SAND_SHADOW_TIDS = {0: {9, 11}, 1: set(), 2: {9, 14, 18, 19}, 3: {7, 12}, 4: {10, 15}, 5: {11, 12}, 6: {9, 14, 16}}
            STONE_SHADOW_TIDS = {0: set(), 1: {3, 8, 17}, 2: set(), 3: set(), 4: {11, 16}, 5: {16, 38, 39, 41, 45}, 6: set()}
            is_grass_shadow_tile = t_id in GRASS_SHADOW_TIDS.get(set_idx, set())
            is_sand_shadow_tile = t_id in SAND_SHADOW_TIDS.get(set_idx, set())
            is_stone_shadow_tile = t_id in STONE_SHADOW_TIDS.get(set_idx, set())
            is_ground_shadow_tile = is_grass_shadow_tile or is_sand_shadow_tile or is_stone_shadow_tile
            is_road_curb = (set_idx == 0) and (t_id in (18, 31, 32))
            is_ground_stair = (set_idx == 3 and t_id == 30) or (set_idx == 4 and t_id in (44, 45, 46, 47))

            # 拱门门廊底格（左立柱 4px + 通行地面 / 纯通行地面 / 右立柱 4px + 原版斜黑地影）：分离立柱与地面，清洗假影
            arch_jamb_mode = None
            if (set_idx == 0 and t_id in (30, 33)) or (set_idx == 2 and t_id == 24) or (set_idx == 6 and t_id == 19):
                arch_jamb_mode = "left4"
            elif (set_idx == 0 and t_id in (38, 39, 49)) or (set_idx == 1 and t_id == 76) or (set_idx == 2 and t_id == 29) or (set_idx == 3 and t_id == 26) or (set_idx == 6 and t_id == 24):
                arch_jamb_mode = "right4"
            elif (set_idx == 0 and t_id == 16) or (set_idx == 1 and t_id == 17) or (set_idx == 3 and t_id == 14):
                arch_jamb_mode = "wide"

            # 行1 (t_id >= 16) 且位于 < p2 的多黑线大门下半格/深色屋檐瓦片归为立体建筑，但排除石板路面、台阶与纯地面墙影
            is_arch_walk = ((t_id >= 16) and (t_id < p2) and (c0_cnt >= 85) and not np.any(is_water) and not is_ground_shadow_tile and not is_road_curb) or (arch_jamb_mode is not None)
            is_walk = (t_id < p2) and not is_arch_walk and (arch_jamb_mode is None)
            is_tree_tile = (
                (t_id >= p2)
                and not np.any(is_water)
                and (c0_cnt >= 8)
                and (
                    int(np.sum((tile_idx == 13) | (tile_idx == 14))) >= 120
                    or (set_idx == 3 and t_id in (215, 216, 217, 227, 228))
                )
            )
            is_shore_tile = (t_id >= p2) and np.any(is_water) and (int(np.sum((tile_idx == 13) | (tile_idx == 14))) >= 18)
            water_px = int(np.sum(is_water))
            is_flat_beach = (t_id >= p2) and (
                (
                    np.any(is_water)
                    and (
                        c0_cnt <= 20
                        or (c0_cnt <= 36 and int(np.sum((tile_idx == 8) | (tile_idx == 10) | (tile_idx == 11) | (tile_idx == 13) | (tile_idx == 14) | (tile_idx == 15))) >= 150)
                        or (water_px >= 90 and (c0_cnt <= 38 or (c0_cnt <= 44 and water_px >= 160)))
                    )
                )
                or (
                    (t_id in water_adj_set)
                    and (c0_cnt <= 48)
                    and uniq_idx.issubset({0, 8, 10, 11, 12, 15})
                    and (
                        int(np.sum((tile_idx == 8) | (tile_idx == 10) | (tile_idx == 11))) >= 180
                        or (c0_cnt <= 36 and int(np.sum((tile_idx == 11) | (tile_idx == 15))) >= 140)
                    )
                )
            )

            SET4_PROP_OUTER_SEEDS = {
                # 3×3 骏马：仅从拼图最外周边缘泛洪，严禁从内部拼缝穿入马身
                122: ("T", "L"), 123: ("T",), 124: ("T", "R"),
                131: ("L",),     132: (),     133: ("R",),
                140: ("L", "B"), 141: ("B",), 142: ("R", "B"),
                # 3×2 泉州木推车（左/中/右 6 格）：仅从外周边缘泛洪，严禁从 151/168 顶缝穿入货堆内部！
                150: ("T", "L", "B"), 151: ("T", "L"), 168: ("T", "R"),
                159: ("L", "B"),      160: ("B",),     169: ("R", "B"),
            }
            SET4_STONE_PROP_TIDS = set(SET4_PROP_OUTER_SEEDS) | {
                149, 158, 167,
                170, 171, 172, 173, 174, 175, 178, 180, 181, 182, 185, 186, 187, 188,
            }
            outer_sand, outer_grass = extract_outer_ground(
                tile_idx, set_idx, t_id, p2, open_edge_map.get(t_id, {}), is_water, t_id in water_adj_set
            )
            if arch_jamb_mode is not None:
                # 门廊底格固定由门洞阈值规则划分立柱与地面，禁止 extract_outer_ground 误剥立柱或漏清 1993 假斜影
                outer_sand = np.zeros((tile_sz, tile_sz), dtype=bool)
                outer_grass = np.zeros((tile_sz, tile_sz), dtype=bool)
                if arch_jamb_mode == "left4":
                    outer_sand[:, 4:] = True
                elif arch_jamb_mode == "right4":
                    outer_sand[:, :12] = True
                else:
                    outer_sand[:, :] = True
            if set_idx == 4 and t_id in SET4_STONE_PROP_TIDS:
                # 仅剥离 Set 4 石板街面道具（木推车左/中/右全套、骏马、石狮、桥栏等）外围 {8, 11} 棋盘格及外缘 {0, 8} 投影网点，绝不误伤 10 号橙木把手
                qc = deque()
                qm = np.zeros((16, 16), dtype=bool)
                edge_sel = SET4_PROP_OUTER_SEEDS.get(t_id, ("T", "B", "L", "R"))
                for y in range(16):
                    for x in range(16):
                        on_edge = (
                            (y == 0 and "T" in edge_sel)
                            or (y == 15 and "B" in edge_sel)
                            or (x == 0 and "L" in edge_sel)
                            or (x == 15 and "R" in edge_sel)
                        )
                        if on_edge and int(tile_idx[y, x]) in (8, 11):
                            qm[y, x] = True
                            qc.append((y, x))
                while qc:
                    cy, cx = qc.popleft()
                    for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                        ny, nx = cy + dy, cx + dx
                        if 0 <= ny < 16 and 0 <= nx < 16 and not qm[ny, nx] and int(tile_idx[ny, nx]) in (8, 11):
                            qm[ny, nx] = True
                            qc.append((ny, nx))
                for _ in range(8):
                    added = False
                    for y in range(16):
                        for x in range(16):
                            v = int(tile_idx[y, x])
                            if qm[y, x] or v not in (0, 8):
                                continue
                            nbs = [(y + dy, x + dx) for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)) if 0 <= y + dy < 16 and 0 <= x + dx < 16]
                            in_qm = sum(1 for ny, nx in nbs if qm[ny, nx])
                            has_color = any(int(tile_idx[ny, nx]) not in (0, 8, 11) for ny, nx in nbs)
                            same0 = sum(1 for ny, nx in nbs if int(tile_idx[ny, nx]) == 0 and not qm[ny, nx])
                            if (v == 8 and in_qm >= 1 and not has_color) or (v == 0 and in_qm >= 2 and not has_color and same0 == 0):
                                qm[y, x] = True
                                added = True
                    if not added:
                        break
                outer_sand = qm
            if set_idx == 5 and t_id == 35:
                outer_sand[10:, :] |= (tile_idx[10:, :] == 8) | (tile_idx[10:, :] == 10)
            if is_road_curb:
                outer_grass = outer_grass | ((tile_idx == 13) | (tile_idx == 14))
            outer_bg = outer_sand | outer_grass

            sem[is_water] = 1
            if is_ground_shadow_tile:
                # 原版建筑左侧投影格：保持平地高程 (elev=0)，避免突出墙体与二次阴影，同时保留与沙地影格 (9/11) 一致的柔和地面暗影
                if is_grass_shadow_tile:
                    sem[:, :] = 3
                else:
                    sem[:, :] = 2
            elif is_walk and not is_road_curb:
                p14w = np.pad((tile_idx == 14).astype(np.int32), ((1, 1), (1, 1)), mode="wrap" if t_id < p1 else "edge")
                s14w = p14w[:-2, 1:-1] + p14w[2:, 1:-1] + p14w[1:-1, :-2] + p14w[1:-1, 2:]
                p0w = np.pad((tile_idx == 0).astype(np.int32), ((1, 1), (1, 1)), mode="wrap" if t_id < p1 else "edge")
                s0w = p0w[:-2, 1:-1] + p0w[2:, 1:-1] + p0w[1:-1, :-2] + p0w[1:-1, 2:]
                is_grass = (tile_idx == 13) | (tile_idx == 14) | ((tile_idx == 10) & (s14w >= 2) & (s0w == 0))
                is_sand = ((tile_idx == 10) | (tile_idx == 11) | (tile_idx == 15) | (tile_idx == 8)) & ~is_water & ~is_grass
                sem[is_sand] = 2
                sem[is_grass] = 3
            elif is_tree_tile:
                # 仅把与图块外缘草坪 (13/14) 不连通的内部树冠与树干保留为遮挡实体，外围草地/沙地归入对应地表 sem
                grass_mask = (tile_idx == 13) | (tile_idx == 14)
                lbl_g, _ = label(grass_mask, structure=np.array([[0, 1, 0], [1, 1, 1], [0, 1, 0]], dtype=np.int32))
                border_ids = set(lbl_g[0, :].tolist()) | set(lbl_g[-1, :].tolist()) | set(lbl_g[:, 0].tolist()) | set(lbl_g[:, -1].tolist())
                border_ids.discard(0)
                outer_grass = outer_grass | np.isin(lbl_g, list(border_ids))
                outer_bg = outer_grass | outer_sand
                if np.any(outer_sand):
                    sem[outer_sand] = 2
                sem[outer_grass] = 3
            else:
                if is_flat_beach:
                    sem[((tile_idx == 13) | (tile_idx == 14)) & ~is_water] = 3
                    sem[((tile_idx == 8) | (tile_idx == 10) | (tile_idx == 11) | (tile_idx == 15)) & ~is_water] = 2
                elif np.any(is_water):
                    sem[((tile_idx == 13) | (tile_idx == 14)) & ~is_water] = 3
                    blk_pad = np.pad((tile_idx == 0).astype(np.int32), ((1, 1), (1, 1)), mode="edge")
                    blk_near = sum(blk_pad[dy:dy + tile_sz, dx:dx + tile_sz] for dy in range(3) for dx in range(3))
                    sem[((tile_idx == 10) | (tile_idx == 11) | (tile_idx == 15)) & (blk_near == 0) & ~is_water] = 2
                if np.any(outer_sand):
                    sem[outer_sand] = 2
                if np.any(outer_grass):
                    sem[outer_grass] = 3
            if not is_ground_shadow_tile:
                sem[(tile_idx == 0) & ~outer_sand] = 0
            sem[is_water] = 1

            # 全 7 套港口建筑立面统一 128×128 高清重绘（覆盖南欧/北欧/奥斯曼伊斯兰/殖民石城/中国/日本/中东印度）
            stone_tile_big = (
                alb_out[ref_r * tile_size:(ref_r + 1) * tile_size, ref_c * tile_size:(ref_c + 1) * tile_size, :3].astype(np.float32)
                if t_id > ref_tid
                else None
            )
            gr_r, gr_c = divmod(grass_ref_tid, cols)
            grass_tile_big = (
                alb_out[gr_r * tile_size:(gr_r + 1) * tile_size, gr_c * tile_size:(gr_c + 1) * tile_size, :3].astype(np.float32)
                if t_id > grass_ref_tid
                else None
            )
            arch_res = paint_port.paint_port_architecture(
                set_idx, t_id, tile_idx, outer_bg, outer_sand, outer_grass, stone_ref, grass_ref, tile_size=tile_size, stone_tile=stone_tile_big, grass_tile=grass_tile_big
            )
            if arch_res is not None:
                s0_alb, s0_h, s0_em, ev_override, sp_override = arch_res
                if ev_override is not None and sp_override is not None:
                    base_ev = ev_override.astype(np.float32)
                    s0_spec = sp_override.astype(np.float32)
                else:
                    if t_id in (16, 29, 30, 35, 49):
                        base_ev = np.where(s0_h > 0.80, 0.85, 0.0).astype(np.float32)
                    elif t_id in (18, 19, 20, 33, 34, 38, 39, 40, 169, 170):
                        base_ev = np.where(s0_h > 0.65, 0.85, np.where(s0_h > 0.25, 0.28, 0.0)).astype(np.float32)
                    elif t_id in (133, 188, 192):
                        base_ev = np.where(s0_h > 0.20, 0.85, 0.0).astype(np.float32)
                    elif t_id in (202, 203, 204):
                        base_ev = np.full((tile_size, tile_size), 0.85, dtype=np.float32)
                    elif 205 <= t_id <= 208:
                        base_ev = np.where(s0_h > 0.30, 0.85, 0.0).astype(np.float32)
                    else:
                        outer_bg_big = np.repeat(np.repeat(outer_bg, sc, axis=0), sc, axis=1)
                        base_ev = np.where(~outer_bg_big, 0.85 if (t_id >= p2 or t_id in (22, 23, 25, 26)) else 0.34, 0.0).astype(np.float32)
                    if t_id in (18, 19, 20, 33, 34, 38, 39, 40, 169, 170):
                        s0_spec = np.where(s0_em > 0.25, 0.78, np.where(s0_h > 0.25, 0.24, 0.23))
                    elif t_id in (133, 188, 192):
                        s0_spec = np.where(s0_h > 0.20, 0.24, 0.05)
                    else:
                        s0_spec = np.where(s0_em > 0.25, 0.78, np.where(s0_h > 0.30, 0.24, 0.09))
                s0_elev = gaussian_filter(base_ev, sigma=1.4 * hs, mode="nearest")
                s0_nrm = height_to_normal_rgba(gaussian_filter(s0_h, sigma=0.7 * hs, mode="nearest"), s0_elev, strength=2.0)
                dy, dx = r * tile_size, c * tile_size
                alb_out[dy:dy + tile_size, dx:dx + tile_size, :3] = np.clip(np.round(s0_alb), 0, 255).astype(np.uint8)
                alb_out[dy:dy + tile_size, dx:dx + tile_size, 3] = 255
                nrm_out[dy:dy + tile_size, dx:dx + tile_size] = s0_nrm
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 0] = (
                    np.where(s0_spec > 0.85, 255, 0).astype(np.uint8)
                    if (set_idx == 0 and t_id in (32, 37, 59, 84, 85, 86))
                    else 0
                )
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 1] = np.clip(np.round(s0_em * 255.0), 0, 255).astype(np.uint8)
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 2] = np.clip(np.round(s0_spec * 255.0), 0, 255).astype(np.uint8)
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 3] = 255
                continue

            # 1) Albedo: 地面、平坦海岸线与树格使用地面色盘；道具/船/尖塔/十字架/沙漠屋顶的外围裸露地面也使用地面色盘以无缝衔接铺石
            pairs = GROUND_DITHER_PAIRS if (is_walk or is_shore_tile or is_flat_beach or is_tree_tile) else ARCH_DITHER_PAIRS
            strict_pairs = None if (is_walk or is_shore_tile or is_flat_beach or is_tree_tile) else STRONG_ARCH_CHECKER_PAIRS
            if is_flat_beach:
                pairs = pairs | {(8, 11), (11, 8), (8, 10), (10, 8)}
            if is_walk and np.any((tile_idx == 14)) and np.any(sem == 3):
                pairs = pairs | {(10, 14), (14, 10), (10, 13), (13, 10)}
            tile_pal = MODERN_GROUND_PAL if (is_walk or is_tree_tile or is_shore_tile or is_flat_beach or is_ground_stair) else MODERN_ARCH_PAL
            win_em = (
                detect_emissive_windows(tile_idx, t_id, p2, is_water) > 0.1
                if (not is_walk and not np.any(is_water))
                else np.zeros((16, 16), dtype=bool)
            )
            tile_idx_ded = tile_idx
            if not is_walk and not np.any(is_water) and tile_pal is MODERN_ARCH_PAL:
                # 1) 在 dedither 前洗去非玻璃窗的 EGA 12号天蓝石砖高光；
                # 2) 非植被暖石墙/木门瓦片中，13号不是草绿而是深褐石影/胡桃木影 ([96,86,74])，消除木门中缝绿点和 101 砖墙绿斑！
                need_custom_pal = False
                custom_pal = MODERN_ARCH_PAL.copy()
                if not np.any(win_em & (tile_idx == 12)):
                    custom_pal[12] = np.array([172.0, 164.0, 150.0], dtype=np.float32)
                    need_custom_pal = True
                else:
                    tile_idx_ded = np.where((tile_idx == 12) & ~win_em & ~outer_bg, 7, tile_idx)
                if not is_tree_tile and 13 in uniq_idx and 14 not in uniq_idx and 9 not in uniq_idx and (10 in uniq_idx or t_id >= p2):
                    custom_pal[13] = np.array([96.0, 86.0, 74.0], dtype=np.float32)
                    need_custom_pal = True
                if need_custom_pal:
                    tile_pal = custom_pal
            base_16 = dedither_tile_rgb(tile_idx_ded, tile_pal, pairs, strict_pairs=strict_pairs, is_water=is_water, wrap_edges=(is_walk and t_id < p1 and not is_ground_shadow_tile and not is_road_curb))
            if is_flat_beach and set_idx == 1 and np.any((tile_idx == 8) & (sem == 2)):
                base_16[(tile_idx == 8) & (sem == 2)] = stone_ref
            if not (is_walk or is_tree_tile or is_shore_tile or is_flat_beach) and np.any(outer_bg):
                ext_pairs = GROUND_DITHER_PAIRS | {(8, 11), (11, 8), (8, 10), (10, 8)}
                if np.any(outer_grass):
                    ext_pairs = ext_pairs | {(10, 14), (14, 10), (10, 13), (13, 10)}
                base_ext = dedither_tile_rgb(tile_idx, MODERN_GROUND_PAL, ext_pairs, is_water=is_water, wrap_edges=False)
                if set_idx == 4 and t_id in SET4_STONE_PROP_TIDS and np.any(outer_sand):
                    # 泉州木推车、骏马、石狮等街面道具：剥离原版沙色/阴影边框后直接复用石板街面底色 stone_ref，融入全城青石街面
                    base_ext[outer_sand] = stone_ref
                elif set_idx in (0, 2, 3, 4, 6) and np.any(outer_sand & (tile_idx == 8)):
                    # 清除旱坞船体 (set 0/2/3)、椰树等左侧原版 1993 {8,11} 灰格假影，由 WebGL2 实时光线统一投射斜影
                    clean_sand = MODERN_GROUND_PAL[11] * 0.48 + MODERN_GROUND_PAL[15] * 0.52
                    base_ext[outer_sand & ((tile_idx == 8) | (tile_idx == 10))] = clean_sand
                elif set_idx == 1 and t_id in (103, 104, 129, 131, 141, 153, 165) and np.any(outer_sand):
                    # 清除 set 1 码头岸壁与旱坞船体周围 {0, 8, 10} 灰/米砖假影或边距，匹配其邻接地砖 stone_ref
                    base_ext[outer_sand & ((tile_idx == 8) | (tile_idx == 0) | (tile_idx == 10))] = stone_ref
                base_16 = np.where(outer_bg[:, :, None], base_ext, base_16)
            if set_idx == 4 and t_id in (151, 168):
                # 推车货筐内部 {8, 11} 原版棋盘高光代表冷灰石块/麻袋，避免与地面暖沙混色产生“货堆穿孔”错觉
                cargo_stone_mask = ~outer_bg & ((tile_idx == 11) | (tile_idx == 8))
                base_16[cargo_stone_mask & (tile_idx == 11)] = np.array([138.0, 144.0, 158.0], dtype=np.float32)
                base_16[cargo_stone_mask & (tile_idx == 8)] = np.array([96.0, 102.0, 116.0], dtype=np.float32)
            if is_ground_shadow_tile:
                if is_grass_shadow_tile:
                    base_16[:, :] = grass_ref
                elif is_sand_shadow_tile:
                    base_16[:, :] = beach_sand_ref
                else:
                    # 石砖烘焙影格全部洗净为无影原始石地
                    base_16[:, :] = stone_ref
            if arch_jamb_mode is not None:
                # 门廊底格通行区全部统一为无缝石板地面 stone_ref，保留左右 4px 门柱真实立体材质与阴影投射
                base_16[outer_sand] = stone_ref
            if not is_walk and not np.any(is_water):
                # 清洗混有蓝窗的墙砖剩余 12 号石砖高光，同时在不跨出 0 号砖缝的前提下揉匀石砖内部 EGA 杂色棋盘格 (如 166/189/191/101/219/225/226)
                fake_blue_stone = (tile_idx == 12) & ~win_em & ~outer_bg
                if np.any(fake_blue_stone) and tile_idx_ded is not tile_idx:
                    base_16[fake_blue_stone] = np.array([172.0, 164.0, 150.0], dtype=np.float32)
                is_roof_skip = (set_idx == 0 and t_id in (193, 194, 195, 199, 200, 201))
                if (
                    not is_ground_shadow_tile
                    and t_id not in stone_deplaid_set
                    and arch_jamb_mode is None
                    and not is_roof_skip
                    and not (set_idx == 4 and t_id in (151, 168))
                    and uniq_idx.issubset({0, 1, 5, 6, 7, 8, 10, 11, 12, 13, 15})
                    and not (uniq_idx & {1, 5, 6})
                    and int(np.sum(tile_idx == 8)) >= 24
                    and int(np.sum(tile_idx == 0)) >= 20
                    and (t_id >= p2 or (set_idx == 0 and t_id in (95, 97, 99)))
                ):
                    include_10_brick = (10 in uniq_idx) and not (set_idx == 0 and t_id in (98, 99))
                    brick_px = ((tile_idx == 7) | (tile_idx == 8) | (tile_idx == 11) | (tile_idx == 12) | (tile_idx == 13)) & ~win_em & ~outer_bg
                    if include_10_brick and (t_id == 101 or t_id in (93, 94, 95, 96, 97, 102, 104, 103, 219, 225, 226) or int(np.sum(tile_idx == 0)) <= 48):
                        brick_px = brick_px | ((tile_idx == 10) & ~win_em & ~outer_bg)
                    if int(np.sum(brick_px)) >= 20:
                        for _ in range(3 if include_10_brick else 2):
                            nxt_16 = base_16.copy()
                            for by in range(16):
                                for bx in range(16):
                                    if not brick_px[by, bx]:
                                        continue
                                    acc = base_16[by, bx].copy() * 1.25
                                    w_acc = 1.25
                                    for dy_b, dx_b in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                                        ny_b, nx_b = by + dy_b, bx + dx_b
                                        if 0 <= ny_b < 16 and 0 <= nx_b < 16 and brick_px[ny_b, nx_b]:
                                            acc += base_16[ny_b, nx_b]
                                            w_acc += 1.0
                                    nxt_16[by, bx] = acc / w_acc
                            base_16 = nxt_16
                    # 对 101/95/97 等 `8080` 横向斑马灰缝行重建连续整洁的浅灰暖砂砖缝，同时柔化纵向 0 号黑点为细腻灰缝
                    if 10 in uniq_idx and int(np.sum(tile_idx == 0)) >= 20:
                        for by in range(16):
                            row_vals = tile_idx[by, :]
                            is_checker_seam = (int(np.sum(row_vals == 0)) == 8 and int(np.sum(row_vals == 8)) == 8)
                            if is_checker_seam:
                                base_16[by, :] = np.array([104.0, 94.0, 80.0], dtype=np.float32)
                            else:
                                for bx in range(16):
                                    if tile_idx[by, bx] == 0 and not outer_bg[by, bx]:
                                        base_16[by, bx] = np.array([96.0, 86.0, 74.0], dtype=np.float32)
                elif set_idx == 0 and t_id in (22, 23, 41, 42, 43, 44, 45, 46):
                    # 里斯本门扇两外侧 4px 砖墙条与门内暖橘/蓝彩玻璃窗平滑重建
                    jamb_x = (0, 1, 2, 3) if t_id in (22, 41, 43, 45) else (12, 13, 14, 15)
                    jmask = np.zeros((16, 16), dtype=bool)
                    jmask[:, jamb_x] = ((tile_idx[:, jamb_x] == 7) | (tile_idx[:, jamb_x] == 8) | (tile_idx[:, jamb_x] == 10) | (tile_idx[:, jamb_x] == 11) | (tile_idx[:, jamb_x] == 13))
                    for _ in range(2):
                        nxt_j = base_16.copy()
                        for by in range(16):
                            for bx in jamb_x:
                                if not jmask[by, bx]:
                                    continue
                                acc = base_16[by, bx].copy() * 1.2
                                w_acc = 1.2
                                for dy_b, dx_b in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                                    ny_b, nx_b = by + dy_b, bx + dx_b
                                    if 0 <= ny_b < 16 and 0 <= nx_b < 16 and jmask[ny_b, nx_b]:
                                        acc += base_16[ny_b, nx_b]
                                        w_acc += 1.0
                                nxt_j[by, bx] = acc / w_acc
                        base_16 = nxt_j
                    # 暖色门窗 (43,44) 中紧贴橙玻璃 (6) 的 1993 EGA 1号冷蓝角点改为温润暖木影
                    if t_id in (43, 44):
                        warm6_pad = np.pad((tile_idx == 6).astype(np.int32), 1, mode="constant", constant_values=0)
                        near6 = (warm6_pad[:-2, 1:-1] + warm6_pad[2:, 1:-1] + warm6_pad[1:-1, :-2] + warm6_pad[1:-1, 2:]) > 0
                        fake_blue_win = (tile_idx == 1) & near6
                        if np.any(fake_blue_win):
                            base_16[fake_blue_win] = np.array([128.0, 82.0, 44.0], dtype=np.float32)
                    # 蓝彩门窗 (45,46) 柔化玻璃内 {1,5,7} 梯形马赛克
                    if t_id in (45, 46):
                        gmask = (tile_idx == 1) | (tile_idx == 5) | (tile_idx == 7)
                        gmask[:, jamb_x] = False
                        for _ in range(2):
                            nxt_g = base_16.copy()
                            for by in range(16):
                                for bx in range(16):
                                    if not gmask[by, bx]:
                                        continue
                                    acc = base_16[by, bx].copy() * 1.4
                                    w_acc = 1.4
                                    for dy_b, dx_b in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                                        ny_b, nx_b = by + dy_b, bx + dx_b
                                        if 0 <= ny_b < 16 and 0 <= nx_b < 16 and gmask[ny_b, nx_b]:
                                            acc += base_16[ny_b, nx_b]
                                            w_acc += 1.0
                                    nxt_g[by, bx] = acc / w_acc
                            base_16 = nxt_g
            if t_id in stone_deplaid_set:
                # 忠实保留码头转角、护栏压顶与突尼斯女墙垛口的真实几何轮廓，同时洗净内部 16px {9,12,6,7,8,10,11,14,15} EGA 点阵与硬黑棋盘孔洞为温润雕塑石材
                deplaid_mask = ((tile_idx == 9) | (tile_idx == 12) | (tile_idx == 6) | (tile_idx == 7) | (tile_idx == 8) | (tile_idx == 10) | (tile_idx == 11) | (tile_idx == 14) | (tile_idx == 15)) & ~outer_bg & ~is_water
                base_16[deplaid_mask] = stone_ref
                hi_deplaid = ((tile_idx == 11) | (tile_idx == 14) | (tile_idx == 15)) & ~outer_bg & ~is_water
                if np.any(hi_deplaid):
                    base_16[hi_deplaid] = np.clip(stone_ref * 1.06, 0.0, 235.0)
                if set_idx == 2 and t_id in (76, 95, 97):
                    base_16[tile_idx == 0] = stone_ref * 0.90
                else:
                    # 柔和护栏/石墙内部的 0 号 EGA 点阵黑点 (如 s0:77-79/90-92)，保留浅暖灰灰缝层次、告别刺眼黑白方格
                    inner_zero = (tile_idx == 0) & ~outer_bg & ~is_water
                    if np.any(inner_zero):
                        base_16[inner_zero] = stone_ref * 0.80
            if set_idx == 0 and t_id in (193, 194, 195, 199, 200, 201):
                # Set 0 棕格平屋顶内片 ({0, 8, 10, 13} 2×2 点阵)：保留灰石屋檐框，仅将内部瓦片点阵统一为温润褐灰屋瓦
                roof_dither = (tile_idx == 13) | ((tile_idx == 8) & ~outer_bg)
                roof_tile_col = np.array([108.0, 92.0, 76.0], dtype=np.float32)
                base_16[roof_dither] = roof_tile_col
                base_16[(tile_idx == 10) & ~outer_bg] = np.array([124.0, 102.0, 80.0], dtype=np.float32)
            if pure_water_ripple_tile:
                # 153 等水上影波纹格：只保留柔和深暗水波层次，不生成刺眼黑刺团块
                dark_ripple = (tile_idx == 0) | (tile_idx == 8)
                base_16[dark_ripple] = MODERN_GROUND_PAL[9] * 0.72 + np.array([4.0, 12.0, 28.0], dtype=np.float32)
            if np.any(is_water):
                smooth_16 = base_16.copy()
                m = (sem == 1).astype(np.float32)
                if np.sum(m) >= 4:
                    denom = np.maximum(1e-4, gaussian_filter(m, sigma=0.95, mode="nearest"))
                    for ch in range(3):
                        num = gaussian_filter(base_16[:, :, ch] * m, sigma=0.95, mode="nearest")
                        smooth_16[:, :, ch] = np.where(m > 0.5, base_16[:, :, ch] * 0.12 + (num / denom) * 0.88, smooth_16[:, :, ch])
                base_16 = smooth_16

            # 8× (128×128) 高清超采样：地面/岸线采用曲线超采样以消灭阶梯锯齿；建筑/船只采用 3 阶 EPX (82%) + Lanczos (18%) 保持锐利线条与高清晰度
            if is_walk or is_shore_tile or is_flat_beach or is_tree_tile or is_road_curb:
                up64 = smooth_upscale_rgba(np.dstack([base_16, np.full((16, 16), 255.0)]), scale=sc)[:, :, :3]
            else:
                epx_cur = base_16
                for _ in range(int(round(np.log2(sc)))):
                    epx_cur = epx_2x_rgb(epx_cur)
                cub_big = smooth_upscale_rgba(np.dstack([base_16, np.full((16, 16), 255.0)]), scale=sc)[:, :, :3]
                up64 = epx_cur * 0.82 + cub_big * 0.18

            sem_big = sem
            for _ in range(int(round(np.log2(sc)))):
                sem_big = epx_2x_mask(sem_big)
            sem64 = sem_big

            # 非建筑砖缝自然水岸平滑重建：对软岸线使用高丝滑高斯等值面过渡并清除沙滩边锯齿黑线
            is_masonry_quay = t_id in QUAY_APRON_TILES.get(set_idx, set())
            is_soft_shore = np.any(is_water) and not pure_water_ripple_tile and not is_masonry_quay and np.any(~is_water)
            if is_soft_shore:
                land_s = gaussian_filter(np.repeat(np.repeat((~is_water).astype(np.float32), sc, axis=0), sc, axis=1), sigma=2.45 * hs, mode="nearest")
                m_wat_smooth = np.clip(1.0 - np.clip((land_s - 0.30) / 0.40, 0.0, 1.0), 0.0, 1.0)
                m_lnd_mask = land_s >= 0.48
                sem64 = np.where(~m_lnd_mask, 1, np.where((sem64 == 1) | (sem64 == 0), 3 if np.any(sem == 3) else 2, sem64)).astype(np.uint8)
                # 将柔岸上原版黑边与亮青毛刺压平为温和湿沙/湿草缘，彻底消灭长崎/阿姆斯特丹水边锯齿细黑毛边
                if is_flat_beach or is_shore_tile or c0_cnt <= 38:
                    soft_edge_col = (grass_ref * 0.86) if np.any(sem == 3) else (MODERN_GROUND_PAL[10] * 0.55 + MODERN_GROUND_PAL[11] * 0.45)
                    blk_shore = np.repeat(np.repeat((tile_idx == 0) | (tile_idx == 12), sc, axis=0), sc, axis=1) & m_lnd_mask
                    up64 = np.where(blk_shore[:, :, None], soft_edge_col[None, None, :], up64)
                if np.any(sem == 3) and np.any(m_lnd_mask) and not is_masonry_quay:
                    # 为阿姆斯特丹池塘等“绿草直接临水”岸线增添温润泥沙岸缘过渡，不再草坪直切蓝水
                    bank_dist = distance_transform_edt(m_lnd_mask).astype(np.float32)
                    bank_w = np.clip((3.2 * hs - bank_dist) / (2.6 * hs), 0.0, 1.0) * m_lnd_mask.astype(np.float32) * 0.52
                    bank_col = np.array([154.0, 138.0, 104.0], dtype=np.float32)[None, None, :]
                    up64 = up64 * (1.0 - bank_w[:, :, None]) + bank_col * bank_w[:, :, None]
            else:
                m_wat_smooth = None
                m_lnd_mask = None

            # 自然沙地-草坪海岸/绿洲过渡格（Set 0/2/3/6）：边缘对齐精确 sand_ref / grass_ref 基准色，彻底消灭绿洲池塘周围 1 tile 方块色差接缝
            is_natural_ground_mix = (
                set_idx in (0, 2, 3, 6)
                and (not is_arch_walk)
                and (not is_masonry_quay)
                and (t_id < p2 or is_soft_shore)
                and ((2 in sem and 3 in sem) or (is_soft_shore and ((2 in sem) or (3 in sem))))
                and (not (set_idx == 3 and 16 <= t_id <= 21))
            )
            if is_natural_ground_mix:
                raw_g = (sem64 == 3).astype(np.float32)
                g_smooth = gaussian_filter(raw_g, sigma=2.1 * hs, mode="nearest")
                w_g = np.clip((g_smooth - 0.14) / 0.72, 0.0, 1.0)
                loam_w = np.exp(-((w_g - 0.5) / 0.24) ** 2) * 0.14 if (2 in sem and 3 in sem) else 0.0
                nat_sand = stone_ref
                loam_col = (nat_sand * 0.58 + grass_ref * 0.42).astype(np.float32)
                nat_rgb = nat_sand[None, None, :] * (1.0 - w_g[:, :, None]) + grass_ref[None, None, :] * w_g[:, :, None]
                if isinstance(loam_w, np.ndarray):
                    nat_rgb = nat_rgb * (1.0 - loam_w[:, :, None]) + loam_col[None, None, :] * loam_w[:, :, None]
                if is_soft_shore and np.any(sem == 3) and m_lnd_mask is not None and np.any(m_lnd_mask):
                    bank_dist = distance_transform_edt(m_lnd_mask).astype(np.float32)
                    bank_w = np.clip((3.2 * hs - bank_dist) / (2.6 * hs), 0.0, 1.0) * m_lnd_mask.astype(np.float32) * 0.52
                    bank_col = np.array([154.0, 138.0, 104.0], dtype=np.float32)[None, None, :]
                    nat_rgb = nat_rgb * (1.0 - bank_w[:, :, None]) + bank_col * bank_w[:, :, None]
                on_ground = (sem64 == 2) | (sem64 == 3)
                up64 = np.where(on_ground[:, :, None], nat_rgb, up64)

            # 识别真石板广场 vs 自然沙滩/荒漠：仅以砌石为底的图集 (Set 1/4/5) 且排除海滩/岸边及沙地投影格 (s4:10/15, s5:11/12)，才叠石板纹；Set 1 水塘外圈干石地一并纳入石板广场避免亮灰方框
            is_sand_only_shadow_in_stone_set = (set_idx == 4 and t_id in (10, 15)) or (set_idx == 5 and t_id in (11, 12))
            is_ams_pond_rim = (set_idx == 1 and t_id in (31, 32, 33, 39, 41, 46, 47, 48))
            is_stone_plaza = (
                (set_idx in (1, 4, 5))
                and (not is_flat_beach or is_ams_pond_rim)
                and not is_shore_tile
                and not is_sand_only_shadow_in_stone_set
                and ((not is_walk) or (8 in uniq_idx) or is_ams_pond_rim)
            )

            # 仅对水域做全混模糊；地面 (sand/stone/grass) 改为保边双边滤波！这样纯区平滑无点阵，而斜向砖/沙/草交界保留精准 45°/弧形拼接，绝不糊成 90° 方块！
            final64 = up64.copy()
            m_w_only = (sem64 == 1).astype(np.float32)
            if np.sum(m_w_only) >= 16:
                denom = np.maximum(1e-4, gaussian_filter(m_w_only, sigma=2.0, mode="nearest"))
                for ch in range(3):
                    num = gaussian_filter(up64[:, :, ch] * m_w_only, sigma=2.0, mode="nearest")
                    final64[:, :, ch] = np.where(m_w_only > 0.5, up64[:, :, ch] * 0.08 + (num / denom) * 0.92, final64[:, :, ch])
            for m_val in (2, 3):
                m_b = (sem64 == m_val)
                if int(np.sum(m_b)) >= 16:
                    final64 = bilateral_tile_rgb(final64, m_b, sigma_s=1.8 * hs, sigma_c=24.0, radius=int(round(2 * hs)))
                    final64 = bilateral_tile_rgb(final64, m_b, sigma_s=1.4 * hs, sigma_c=18.0, radius=int(round(2 * hs)))

            # 仅把真正紧凑实心的大门/隧道内部黑色空腔置为 void_64（排除屋檐横影与左右边缘垂直阴影条，如 202/203 坡顶右影）
            void_16 = np.zeros_like(tile_idx, dtype=bool)
            if t_id in door_void_set and not is_ground_shadow_tile and not pure_water_ripple_tile and c0_cnt >= 72:
                lbl_v, n_v = label(tile_idx == 0)
                for vid in range(1, n_v + 1):
                    vm = lbl_v == vid
                    v_area = int(np.sum(vm))
                    if v_area >= 72:
                        vy, vx = np.where(vm)
                        vxmin, vxmax = int(vx.min()), int(vx.max())
                        vymin, vymax = int(vy.min()), int(vy.max())
                        bbox_area = (vymax - vymin + 1) * (vxmax - vxmin + 1)
                        is_framed_portal = (vxmin >= 1 and vxmax <= 14 and vymax >= 11)
                        is_horiz_eave_strip = (vxmin == 0 and vxmax == 15 and vymin >= 5)
                        c0_left = int(np.sum(tile_idx[:, 0] == 0))
                        c0_right = int(np.sum(tile_idx[:, 15] == 0))
                        is_side_drop_strip = (v_area < 220) and ((c0_left <= 6 and c0_right >= 11) or (c0_right <= 6 and c0_left >= 11))
                        if bbox_area > 0 and (v_area / bbox_area) >= 0.70 and not is_horiz_eave_strip and not is_side_drop_strip and (is_framed_portal or v_area >= 220):
                            void_16 |= vm
            void_64 = np.repeat(np.repeat(void_16, sc, axis=0), sc, axis=1)

            arch_paint_mask = ((sem64 == 4) | (sem64 == 0)) & ~void_64
            if np.any(arch_paint_mask):
                # 建筑采用锐利保边策略：仅在非黑线纯色内部轻度抛光 + 微锐化灰缝与门窗细节，彻底告别 3 遍双边模糊糊化
                ink_mask = (sem64 == 0)
                interior_arch = (sem64 == 4) & ~void_64 & ~ink_mask
                is_heavy_checker_pier = (
                    (not is_walk)
                    and (not is_arch_walk)
                    and (t_id >= p2)
                    and (not np.any(is_water))
                    and (c0_cnt <= 24)
                    and (int(np.sum((tile_idx == 8) | (tile_idx == 10) | (tile_idx == 11))) >= 180)
                )
                if is_heavy_checker_pier:
                    final64 = bilateral_tile_rgb(final64, arch_paint_mask, sigma_s=1.45 * hs, sigma_c=68.0, radius=2)
                    final64 = bilateral_tile_rgb(final64, arch_paint_mask, sigma_s=1.15 * hs, sigma_c=46.0, radius=2)
                elif np.any(interior_arch):
                    final64 = bilateral_tile_rgb(final64, interior_arch, sigma_s=0.72 * hs, sigma_c=14.0, radius=1)
                    blur_a = gaussian_filter(final64, sigma=(1.1, 1.1, 0.0), mode="nearest")
                    sharp_a = np.clip(final64 + (final64 - blur_a) * 0.24, 0.0, 255.0)
                    final64 = np.where(arch_paint_mask[:, :, None], sharp_a, final64)
            if np.any(void_64):
                void_soft = np.clip(gaussian_filter(void_64.astype(np.float32), sigma=0.85 * hs, mode="nearest"), 0.0, 1.0)[:, :, None]
                yy_v, xx_v = np.mgrid[0:tile_size, 0:tile_size].astype(np.float32)
                # 建筑纵深门洞与造船厂遮棚内部：温润暗木立柱与木板纵深渐变，杜绝死黑方形空洞
                plank = np.sin(yy_v * (2.0 * np.pi / (16.0 * hs))) * 0.5 + 0.5
                pillar = (
                    np.exp(-((xx_v - 31.5 * hs) / (7.0 * hs)) ** 2) * 0.25
                    + np.exp(-((xx_v - 10.0 * hs) / (5.0 * hs)) ** 2) * 0.18
                    + np.exp(-((xx_v - 54.0 * hs) / (5.0 * hs)) ** 2) * 0.18
                )
                depth_fade = np.clip(1.0 - np.hypot((xx_v - 31.5 * hs) / (36.0 * hs), (yy_v - 34.0 * hs) / (36.0 * hs)) * 0.28, 0.65, 1.0)
                v_r = (56.0 + plank * 12.0 + pillar * 16.0) * depth_fade
                v_g = (48.0 + plank * 10.0 + pillar * 12.0) * depth_fade
                v_b = (42.0 + plank * 8.0 + pillar * 9.0) * depth_fade
                void_rgb = np.dstack([v_r, v_g, v_b])
                final64 = final64 * (1.0 - void_soft) + void_rgb * void_soft

            m_water = m_wat_smooth if m_wat_smooth is not None else (sem64 == 1).astype(np.float32)
            m_sand = (sem64 == 2).astype(np.float32)
            m_grass = (sem64 == 3).astype(np.float32)
            m_arch = ((sem64 == 4) | (sem64 == 0)).astype(np.float32)

            # 岸边浅水大陆架渐变与细白浪沫过渡（与海图画风完全一致）
            non_water = (1.0 - m_water).astype(np.float32)
            shore_glow = np.clip(gaussian_filter(non_water, sigma=2.8 * hs, mode="nearest") * 2.1, 0.0, 1.0) * m_water
            shore_tint = np.array([34.0, 148.0, 192.0], dtype=np.float32)[None, None, :]
            water_base_rgb = np.array([18.0, 74.0, 152.0], dtype=np.float32)[None, None, :]
            water_colored = water_base_rgb * (1.0 - shore_glow[:, :, None] * 0.56) + shore_tint * (shore_glow[:, :, None] * 0.56)
            if m_lnd_mask is not None and np.any(m_lnd_mask):
                dist_px = distance_transform_edt(~m_lnd_mask).astype(np.float32)
                foam_band = np.exp(-((dist_px - 1.35 * hs) / (1.35 * hs)) ** 2) * 0.24
                foam_rgb = np.array([228.0, 245.0, 252.0], dtype=np.float32)[None, None, :]
                water_colored = water_colored * (1.0 - foam_band[:, :, None]) + foam_rgb * foam_band[:, :, None]
            if pure_water_ripple_tile:
                water_colored = final64 * 0.5 + water_colored * 0.5
            final64 = final64 * (1.0 - m_water[:, :, None]) + water_colored * m_water[:, :, None]

            # 为纯灰扁平屋顶面（例如 Set 0 82、Set 1 184/185/194/222）叠加细腻石板瓦纹理，避免出现秃块纯色平板
            if set_idx == 0 and t_id in (50, 51, 82, 87, 88) or (set_idx == 1 and t_id in (184, 185, 194, 222)):
                yy_r, xx_r = np.mgrid[0:tile_size, 0:tile_size].astype(np.float32)
                row_r = np.floor(yy_r / (8.0 * hs))
                st_x = (xx_r + (row_r % 2) * (8.0 * hs)) % (16.0 * hs)
                st_y = yy_r % (8.0 * hs)
                seam_r = ((st_x < 1.1 * hs) | (st_y < 1.1 * hs)).astype(np.float32)
                var_r = np.sin(row_r * 1.9 + np.floor((xx_r + (row_r % 2) * (8.0 * hs)) / (16.0 * hs)) * 3.1) * 4.5
                final64 = np.where(m_arch[:, :, None] > 0.5, final64 * (1.0 - seam_r[:, :, None] * 0.14) + var_r[:, :, None], final64)

            # 叠加区分材质的物理微肌理：对含亮黄沙滩 (idx 15) 的石板/沙滩过渡砖做像素级分离，绝不把石砖印到沙子上！
            if is_stone_plaza and (15 in uniq_idx) and not is_ams_pond_rim:
                s15_16 = (tile_idx == 15)
                s11_16 = (tile_idx == 11)
                s8_16 = (tile_idx == 8) | (tile_idx == 10)
                s15_d = binary_dilation(s15_16, structure=np.ones((3, 3), dtype=bool))
                s8_d = binary_dilation(s8_16, structure=np.ones((3, 3), dtype=bool))
                sand_zone_16 = s15_16 | (s11_16 & s15_d & ~s8_d)
                # 将沙滩边缘向内温和扩张并平滑渐变，确保砖缝止步于海岸/沙地之前
                sand_zone_big = np.repeat(np.repeat(sand_zone_16.astype(np.float32), sc, axis=0), sc, axis=1)
                sand_w = np.clip(gaussian_filter(sand_zone_big, sigma=2.4 * hs, mode="nearest") * 1.15, 0.0, 1.0)
                plaza_w = 1.0 - sand_w
                g_alb = plaza_alb * plaza_w[:, :, None] + sand_alb * sand_w[:, :, None]
                g_hgt = plaza_hgt * plaza_w * 0.62 + sand_hgt * sand_w * 0.46
                final64 = (
                    final64
                    + m_water[:, :, None] * water_alb
                    + m_sand[:, :, None] * g_alb
                    + m_grass[:, :, None] * grass_alb
                    + m_arch[:, :, None] * arch_alb
                )
            else:
                g_alb = plaza_alb if is_stone_plaza else sand_alb
                g_hgt = plaza_hgt if is_stone_plaza else sand_hgt
                final64 = (
                    final64
                    + m_water[:, :, None] * water_alb
                    + m_sand[:, :, None] * g_alb
                    + m_grass[:, :, None] * grass_alb
                    + m_arch[:, :, None] * arch_alb
                )

            # 2) 法线贴图高度场：基于保边平滑后的温和明度起伏，消除原版锯齿与点阵黑洞高光噪点
            lum = (0.299 * final64[:, :, 0] + 0.587 * final64[:, :, 1] + 0.114 * final64[:, :, 2]) / 255.0
            smooth_lum = gaussian_filter(lum, sigma=0.85, mode="nearest")
            arch_bump = np.where(void_64, 0.04, np.clip(0.32 + 0.58 * smooth_lum + arch_detail_h, 0.05, 1.0))
            m_sand_hgt = g_hgt if (is_stone_plaza and (15 in uniq_idx) and not is_ams_pond_rim) else (g_hgt * (0.62 if is_stone_plaza else 0.46))
            micro_height = (
                m_sand * m_sand_hgt
                + m_grass * grass_hgt * 0.58
                + m_arch * arch_bump
                + m_water * 0.10
            )
            micro_height = gaussian_filter(micro_height, sigma=0.85 * hs, mode="nearest")

            # 物理高程：地上行走层 (~0.00)，纯水波纹 (~0.00)，半阻挡石栏 (~0.32)，实心建筑/门框/树冠/船体 (~0.85)
            # 闭运算前必须 edge 外扩，防止边缘被 scipy 默认清零而让屋顶/墙砖产生黑线格子！
            def edge_close(mask_bool: np.ndarray, k: int) -> np.ndarray:
                ks = max(2, int(round(k * hs)))
                p = np.pad(mask_bool, ((ks, ks), (ks, ks)), mode="edge")
                c = binary_closing(p, structure=np.ones((ks * 2 - 1, ks * 2 - 1), dtype=bool))
                return c[ks:-ks, ks:-ks]

            if (is_walk and not is_arch_walk) or pure_water_ripple_tile or is_road_curb or is_flat_beach or is_ground_stair:
                tile_elev = np.zeros_like(micro_height)
            elif is_tree_tile:
                # 仅树木剪影内部填洞隆起（绝不到图块方框边！）
                tree_raw = ((sem64 == 4) | (sem64 == 0)) & ~void_64
                tree_filled = binary_fill_holes(tree_raw) | tree_raw
                tile_elev = gaussian_filter(np.where(tree_filled, 0.72, 0.0).astype(np.float32), sigma=1.4 * hs, mode="nearest")
            elif t_id < p2 and not is_arch_walk:
                solid_m = edge_close(((sem64 == 4) | (sem64 == 0)) & ~void_64, 4) & (sem64 != 1) & ~void_64
                tile_elev = gaussian_filter(np.where(solid_m, 0.34, 0.0).astype(np.float32), sigma=1.4 * hs, mode="nearest")
            elif t_id in SHIP_OVER_WALL_BG.get(set_idx, {}):
                bg_tid, bg_elev = SHIP_OVER_WALL_BG[set_idx][t_id]
                br, bc = bg_tid // cols, bg_tid % cols
                bg_tile = idx_all[br * tile_sz:(br + 1) * tile_sz, bc * tile_sz:(bc + 1) * tile_sz]
                outer_bg_64 = np.repeat(np.repeat(outer_bg, sc, axis=0), sc, axis=1)
                ship_fg_16 = (tile_idx != bg_tile) & ~outer_bg & ~is_water
                ship_fg_64 = np.repeat(np.repeat(ship_fg_16, sc, axis=0), sc, axis=1)
                ship_fg_64 = edge_close(ship_fg_64, 3) & ~outer_bg_64 & (sem64 != 1)
                solid_wall = ~outer_bg_64 & (sem64 != 1)
                base_e = np.where(ship_fg_64, 0.88, np.where(solid_wall, bg_elev, 0.0))
                tile_elev = gaussian_filter(base_e.astype(np.float32), sigma=1.4 * hs, mode="nearest")
            elif t_id in QUAY_PARAPET_ELEV.get(set_idx, {}) or (set_idx == 2 and t_id in (76, 95, 97)):
                p_elev = QUAY_PARAPET_ELEV.get(set_idx, {}).get(t_id, 0.36)
                outer_bg_64 = np.repeat(np.repeat(outer_bg, sc, axis=0), sc, axis=1)
                solid_wall = ~outer_bg_64 & (sem64 != 1)
                base_e = np.where(solid_wall, p_elev, 0.0)
                tile_elev = gaussian_filter(base_e.astype(np.float32), sigma=1.4 * hs, mode="nearest")
            else:
                caster_raw = ((sem64 == 4) | (sem64 == 0)) & ~void_64
                if np.any(caster_raw):
                    min_island = int(round((80 if t_id in door_void_set else 24) * hs * hs))
                    lbl_c, n_c = label(caster_raw)
                    for cid in range(1, n_c + 1):
                        cm = lbl_c == cid
                        if int(np.sum(cm)) < min_island:
                            caster_raw[cm] = False
                solid_m = edge_close(caster_raw, 4) & (sem64 != 1) & ~void_64
                base_e = np.where(solid_m, 0.85, 0.0)
                tile_elev = gaussian_filter(base_e.astype(np.float32), sigma=1.4 * hs, mode="nearest")

            nrm_tile = height_to_normal_rgba(micro_height, tile_elev, strength=2.0)

            # 3) 材质掩膜 (_mat.png): R=Water, G=Emissive窗户灯火, B=高光粗糙质感, A=Shadow接收
            em_16 = detect_emissive_windows(tile_idx, t_id, p2, is_water)
            em_64 = np.repeat(np.repeat(em_16, sc, axis=0), sc, axis=1)
            em_64 = np.clip(gaussian_filter(em_64, sigma=1.4 * hs, mode="nearest") * 1.15, 0.0, 1.0)
            em_64 = np.where(em_64 > 0.12, em_64, 0.0)

            is_pier_tile = (t_id in pier_plaid_set) or (t_id in QUAY_APRON_TILES.get(set_idx, set()))
            if is_pier_tile and c0_cnt <= 112 and not np.any(is_water):
                # 彻底抹除港湾栈桥 4 色斜棋盘蓝黄麻点，替换为温润石堤条石底色，交由 WebGL2 世界坐标铺绘无接缝大青石块
                pier_base = stone_ref * 0.96 if set_idx in (0, 1, 4, 5) else (MODERN_GROUND_PAL[11] * 0.65 + stone_ref * 0.35)
                final64 = final64 * 0.14 + pier_base[None, None, :] * 0.86
                tile_elev = np.zeros((tile_size, tile_size), dtype=np.float32)
                nrm_tile = height_to_normal_rgba(sand_hgt * 0.5, tile_elev, strength=1.2)
                sem64 = np.full((tile_size, tile_size), 2, dtype=np.uint8)

            spec = np.where(
                m_water > 0.5, 0.90,
                np.where(em_64 > 0.25, 0.78,
                np.where(is_pier_tile & (sem64 == 2), 0.23,
                np.where(sem64 == 4, np.clip(0.14 + smooth_lum * 0.24, 0.14, 0.36),
                np.where(sem64 == 2, 0.17 if is_stone_plaza else 0.08, 0.05))))
            )

            dy, dx = r * tile_size, c * tile_size
            alb_out[dy:dy + tile_size, dx:dx + tile_size, :3] = np.clip(np.round(final64), 0, 255).astype(np.uint8)
            alb_out[dy:dy + tile_size, dx:dx + tile_size, 3] = 255
            nrm_out[dy:dy + tile_size, dx:dx + tile_size] = nrm_tile
            mat_out[dy:dy + tile_size, dx:dx + tile_size, 0] = np.clip(np.round(m_water * 255.0), 0, 255).astype(np.uint8)
            mat_out[dy:dy + tile_size, dx:dx + tile_size, 1] = np.clip(np.round(em_64 * 255.0), 0, 255).astype(np.uint8)
            mat_out[dy:dy + tile_size, dx:dx + tile_size, 2] = np.clip(np.round(spec * 255.0), 0, 255).astype(np.uint8)
            mat_out[dy:dy + tile_size, dx:dx + tile_size, 3] = 255

    # Set 4/5 砌石广场 <-> 沙滩过渡砖：按解析 SDF 无缝合成实景石砖 (t4) 与纯净沙滩 (t13/t10)，根除沙滩侧锯齿白砖台阶与蓝灰晕染
    stone_beach_roles = {
        4: {
            19: "top_beach", 25: "bot_beach", 21: "left_beach", 23: "right_beach",
            24: "tr_stone", 26: "tl_stone", 18: "br_stone", 20: "bl_stone",
        },
        5: {
            29: "tr_stone", 30: "bot_beach", 26: "left_beach", 31: "tl_stone", 23: "br_stone",
        },
    }.get(set_idx, {})
    if stone_beach_roles:
        sy0, sx0 = ref_r * tile_size, ref_c * tile_size
        by0, bx0 = b_r * tile_size, b_c * tile_size
        st_alb = alb_out[sy0:sy0 + tile_size, sx0:sx0 + tile_size, :3].astype(np.float32)
        bc_alb = alb_out[by0:by0 + tile_size, bx0:bx0 + tile_size, :3].astype(np.float32)
        st_nrm = nrm_out[sy0:sy0 + tile_size, sx0:sx0 + tile_size].astype(np.float32)
        bc_nrm = nrm_out[by0:by0 + tile_size, bx0:bx0 + tile_size].astype(np.float32)
        st_mat = mat_out[sy0:sy0 + tile_size, sx0:sx0 + tile_size].astype(np.float32)
        bc_mat = mat_out[by0:by0 + tile_size, bx0:bx0 + tile_size].astype(np.float32)
        yy_e, xx_e = np.mgrid[0:tile_size, 0:tile_size].astype(np.float32)
        inset_e = 4.0 * hs
        r_e = float(tile_size) - inset_e
        pw = 1.22
        for e_tid, e_role in stone_beach_roles.items():
            if e_role == "top_beach":
                sdf_e = yy_e - inset_e
            elif e_role == "bot_beach":
                sdf_e = r_e - yy_e
            elif e_role == "left_beach":
                sdf_e = xx_e - inset_e
            elif e_role == "right_beach":
                sdf_e = r_e - xx_e
            elif e_role == "tr_stone":
                sdf_e = r_e - (np.maximum(0.0, float(tile_size) - xx_e) ** pw + np.maximum(0.0, yy_e) ** pw) ** (1.0 / pw)
            elif e_role == "tl_stone":
                sdf_e = r_e - (np.maximum(0.0, xx_e) ** pw + np.maximum(0.0, yy_e) ** pw) ** (1.0 / pw)
            elif e_role == "br_stone":
                sdf_e = r_e - (np.maximum(0.0, float(tile_size) - xx_e) ** pw + np.maximum(0.0, float(tile_size) - yy_e) ** pw) ** (1.0 / pw)
            else:
                sdf_e = r_e - (np.maximum(0.0, xx_e) ** pw + np.maximum(0.0, float(tile_size) - yy_e) ** pw) ** (1.0 / pw)
            m_st = np.clip(sdf_e / (1.75 * hs) + 0.5, 0.0, 1.0)
            curb_w = np.exp(-((sdf_e - 1.0 * hs) / (1.5 * hs)) ** 2) * 0.14
            sand_ao = np.exp(-np.maximum(0.0, -sdf_e) / (1.9 * hs)) * (sdf_e < 0) * 0.09
            mix_alb = (bc_alb * (1.0 - m_st[:, :, None]) + st_alb * m_st[:, :, None]) * (1.0 - np.maximum(curb_w, sand_ao)[:, :, None])
            curb_h = np.clip(sdf_e / (1.8 * hs) + 0.5, 0.0, 1.0) * 0.10
            curb_nrm = height_to_normal_rgba(curb_h, np.zeros_like(curb_h), strength=1.5).astype(np.float32)
            mix_nrm = bc_nrm * (1.0 - m_st[:, :, None]) + st_nrm * m_st[:, :, None]
            mix_nrm[:, :, :2] = mix_nrm[:, :, :2] * 0.75 + curb_nrm[:, :, :2] * 0.25
            mix_mat = bc_mat * (1.0 - m_st[:, :, None]) + st_mat * m_st[:, :, None]
            er, ec = divmod(e_tid, cols)
            ey0, ex0 = er * tile_size, ec * tile_size
            alb_out[ey0:ey0 + tile_size, ex0:ex0 + tile_size, :3] = np.clip(np.round(mix_alb), 0, 255).astype(np.uint8)
            alb_out[ey0:ey0 + tile_size, ex0:ex0 + tile_size, 3] = 255
            nrm_out[ey0:ey0 + tile_size, ex0:ex0 + tile_size] = np.clip(np.round(mix_nrm), 0, 255).astype(np.uint8)
            mat_out[ey0:ey0 + tile_size, ex0:ex0 + tile_size] = np.clip(np.round(mix_mat), 0, 255).astype(np.uint8)

    # 清除已被 TOPDOWN_SHIP_RECTS 完整取代的旧版跨墙大桅杆/船首斜桅残影，直接无缝复刻所在墙体/堤面瓦片
    legacy_mast_copy = {
        0: {110: 14, 111: 14, 112: 14, 120: 91, 121: 91, 122: 91, 130: 108, 131: 108, 132: 108},
        1: {105: 14, 106: 14, 107: 14, 117: 74, 118: 74, 119: 74, 129: 103, 130: 103, 131: 103},
        2: {84: 6, 107: 81, 108: 81, 109: 81},
    }.get(set_idx, {})
    for dst_tid, src_tid in legacy_mast_copy.items():
        dr, dc = divmod(dst_tid, cols)
        sr, sc = divmod(src_tid, cols)
        if dr < rows and sr < rows:
            dy0, dx0 = dr * tile_size, dc * tile_size
            sy0, sx0 = sr * tile_size, sc * tile_size
            alb_out[dy0:dy0 + tile_size, dx0:dx0 + tile_size] = alb_out[sy0:sy0 + tile_size, sx0:sx0 + tile_size]
            nrm_out[dy0:dy0 + tile_size, dx0:dx0 + tile_size] = nrm_out[sy0:sy0 + tile_size, sx0:sx0 + tile_size]
            mat_out[dy0:dy0 + tile_size, dx0:dx0 + tile_size] = mat_out[sy0:sy0 + tile_size, sx0:sx0 + tile_size]

    os.makedirs(SHEETS_DIR, exist_ok=True)
    p_alb = os.path.join(SHEETS_DIR, f"portchip_{set_idx}.png")
    p_nrm = os.path.join(SHEETS_DIR, f"portchip_{set_idx}_nrm.png")
    p_mat = os.path.join(SHEETS_DIR, f"portchip_{set_idx}_mat.png")
    Image.fromarray(alb_out, mode="RGBA").save(p_alb, optimize=True)
    Image.fromarray(nrm_out, mode="RGBA").save(p_nrm, optimize=True)
    Image.fromarray(mat_out, mode="RGBA").save(p_mat, optimize=True)
    return p_alb

def process_chars_sheet():
    """优先使用经比例与迈步精修的高清手绘角色母版 (tools/art_sources/chars_master.png)，若不存在则回退程序生成"""
    os.makedirs(SHEETS_DIR, exist_ok=True)
    master_a = os.path.join(ROOT, "tools", "art_sources", "chars_master.png")
    master_n = os.path.join(ROOT, "tools", "art_sources", "chars_nrm_master.png")
    if os.path.exists(master_a) and os.path.exists(master_n):
        p_alb = os.path.join(SHEETS_DIR, "chars.png")
        p_nrm = os.path.join(SHEETS_DIR, "chars_nrm.png")
        Image.open(master_a).convert("RGBA").save(p_alb, optimize=True)
        Image.open(master_n).convert("RGBA").save(p_nrm, optimize=True)
        return p_alb

    src_path = os.path.join(ART_SHEETS, "chars.png")
    rgba = np.array(Image.open(src_path).convert("RGBA"))
    idx_all = extract_indices(rgba, prefer_map=False)
    H, W = idx_all.shape
    tile_sz = 32
    cols, rows = W // tile_sz, H // tile_sz
    tile_size = 128

    big_out = np.zeros((rows * tile_size, cols * tile_size, 4), dtype=np.uint8)
    nrm_out = np.zeros((rows * tile_size, cols * tile_size, 4), dtype=np.uint8)

    yy, xx = np.mgrid[0:tile_size, 0:tile_size].astype(np.float32)
    cx_norm = (xx - tile_size * 0.5) / (tile_size * 0.5)

    for r in range(rows):
        for c in range(cols):
            tile_idx = idx_all[r * tile_sz:(r + 1) * tile_sz, c * tile_sz:(c + 1) * tile_sz]
            body = (tile_idx > 0) & (tile_idx < 16)
            # 严格保留紧贴彩像素 1px (EDT <= 1.45) 的清晰外描边与五官，彻底剔除原版脚底/左下方突出的多像素烤黑投影块
            dist_b = distance_transform_edt(~body)
            keep_mask = body | ((tile_idx == 0) & (dist_b <= 1.45))
            alpha32 = keep_mask.astype(np.float32)
            base32 = dedither_tile_rgb(np.where(keep_mask, tile_idx, 0), MODERN_SPRITE_PAL, SPRITE_DITHER_PAIRS)
            base_rgba = np.dstack([base32, alpha32 * 255.0])

            # 4× 曲线+EPX混合水彩超采样（消除锯齿方块台阶，同时保留清晰五官眸色，与港内及海上画风完全统一）
            up64 = epx_2x_rgb(base_rgba)
            epx128 = epx_2x_rgb(up64)
            cub128 = smooth_upscale_rgba(base_rgba, scale=4)
            up128 = epx128 * 0.42 + cub128 * 0.58

            solid = up128[:, :, 3] >= 120
            rgb128 = up128[:, :, :3].copy()
            # 保护面部眉眼精细像素，其余衣褶/发丝/柔边轮廓进行温和保边水彩融合
            yy32, _ = np.mgrid[0:tile_sz, 0:tile_sz]
            eye_16 = (tile_idx == 0) & (yy32 >= 4) & (yy32 <= 14)
            eye_128 = np.repeat(np.repeat(eye_16, 4, axis=0), 4, axis=1)
            paint_mask = solid & ~eye_128
            rgb128 = bilateral_tile_rgb(rgb128, paint_mask, sigma_s=1.30, sigma_c=50.0, radius=2)
            smooth = gaussian_filter(rgb128, sigma=(0.42, 0.42, 0.0), mode="nearest")
            rgb128 = np.where(paint_mask[:, :, None], rgb128 * 0.80 + smooth * 0.20, rgb128)
            a_soft = np.clip(up128[:, :, 3], 0.0, 255.0)
            a_soft = np.where(solid, np.maximum(a_soft, 245.0), a_soft * 0.88)

            # 柔和手绘法线（避免过高对比造成人脸/披风凹凸塑料感）
            lum = (0.299 * rgb128[:, :, 0] + 0.587 * rgb128[:, :, 1] + 0.114 * rgb128[:, :, 2]) / 255.0
            h_char = np.where(solid, 0.48 + 0.22 * lum - 0.16 * (cx_norm * cx_norm), 0.0)
            h_char = gaussian_filter(h_char, sigma=1.6, mode="nearest")
            nrm_char = height_to_normal_rgba(h_char, solid.astype(np.float32), strength=1.4)

            dy, dx = r * tile_size, c * tile_size
            big_out[dy:dy + tile_size, dx:dx + tile_size, :3] = np.clip(np.round(rgb128), 0, 255).astype(np.uint8)
            big_out[dy:dy + tile_size, dx:dx + tile_size, 3] = np.clip(np.round(a_soft), 0, 255).astype(np.uint8)
            nrm_out[dy:dy + tile_size, dx:dx + tile_size] = nrm_char

    p_alb = os.path.join(SHEETS_DIR, "chars.png")
    p_nrm = os.path.join(SHEETS_DIR, "chars_nrm.png")
    Image.fromarray(big_out, mode="RGBA").save(p_alb, optimize=True)
    Image.fromarray(nrm_out, mode="RGBA").save(p_nrm, optimize=True)
    return p_alb

# 航行大地图专用现代自然地貌/海洋色盘（柔化暗部墨线、消除荧光与死黑波浪线）
MODERN_SEA_PAL = np.array([
    [38, 44, 40],     # 0: 柔和岩石/峭壁阴影（非死黑）
    [26, 78, 178],    # 1: 港口徽章皇家蓝
    [184, 60, 42],    # 2: 港口徽章朱红
    [186, 104, 150],  # 3: 紫粉
    [34, 140, 88],    # 4: 翠青
    [54, 152, 212],   # 5: 晴蓝
    [224, 166, 76],   # 6: 徽章暖金
    [214, 202, 180],  # 7: 暖石
    [114, 122, 134],  # 8: 山岩青灰
    [16, 62, 132],    # 9: 深海蔚蓝
    [172, 124, 72],   # 10: 沙漠黄褐/峭壁
    [220, 190, 134],  # 11: 暖沙金/沙洲
    [52, 138, 196],   # 12: 浅海晴蓝/冰川阴影
    [38, 104, 62],    # 13: 浓林暗绿
    [76, 154, 78],    # 14: 日照林冠/草原绿
    [236, 228, 212],  # 15: 雪峰/冰川/白浪
], dtype=np.float32)

# 海上船只专用现代重绘材质色盘（去粗黑框，温润红木船体 + 高雅亚麻/丝白帆布）
MODERN_SEA_SHIP_PAL = np.array([
    [46, 32, 26],     # 0: 温润深胡桃木描边（取代生硬死黑）
    [54, 114, 176],   # 1: 船体深影/索具蓝灰
    [164, 82, 42],    # 2: 温润红杉/橡木船壳
    [192, 82, 112],   # 3: 绯红旗帜与徽饰
    [46, 148, 96],    # 4: 翠绿商船饰带
    [136, 182, 218],  # 5: 主帆柔美天青暗面
    [228, 172, 112],  # 6: 暖亚麻金赭帆影
    [244, 238, 224],  # 7: 柔白亚麻主帆高光
], dtype=np.float32)

SEA_DITHER_PAIRS = {
    (10, 11), (11, 10),
    (11, 15), (15, 11),
    (13, 14), (14, 13),
    (8, 10), (10, 8),
    (8, 13), (13, 8),
    (8, 15), (15, 8),
    (12, 15), (15, 12),
    (10, 13), (13, 10),
}

SEA_SHIP_DITHER_PAIRS = {
    (5, 7), (7, 5),
    (6, 7), (7, 6),
    (5, 6), (6, 5),
    (1, 5), (5, 1),
    (2, 6), (6, 2),
}

SEA_STRICT_CHECKER_PAIRS = {
    (0, 8), (8, 0),
    (0, 10), (10, 0),
    (0, 11), (11, 0),
    (0, 13), (13, 0),
    (0, 15), (15, 0),
}

SHIP_STRICT_CHECKER_PAIRS = {
    (0, 2), (2, 0),
    (0, 5), (5, 0),
    (0, 6), (6, 0),
    (0, 4), (4, 0),
}

def smooth_upscale_rgba(rgba: np.ndarray, scale: int = 4) -> np.ndarray:
    """高平滑抗锯齿超采样（先 EPX 2× 去像素阶梯，再高精度三次插值+保边微锐化，彻底消除 16px 方块感）"""
    up2 = epx_2x_rgb(rgba.astype(np.float32))
    factor = scale / 2.0
    out = zoom(up2, (factor, factor, 1.0), order=3, mode="nearest")
    return np.clip(out, 0.0, 255.0).astype(np.float32)

def process_seachip_sheet(mats):
    """生成现代 航行大地图 PBR 图集 (seachip.png + _nrm.png + _mat.png)
    _mat 通道语义：
      R = 水域掩膜 (1=海水, 0=陆地/建筑)
      G = 夜晚灯火/港口灯塔高光
      B = 地表生态群落标签 (Shader 按世界坐标无重复铺绘植被/沙丘/山岩/雪原)
    """
    _, _, sand_alb, sand_hgt, grass_alb, grass_hgt, _, arch_alb, arch_detail_h = mats
    src_path = os.path.join(ART_SHEETS, "seachip.png")
    rgba = np.array(Image.open(src_path).convert("RGBA"))
    idx_all = extract_indices(rgba, prefer_map=True)
    H, W = idx_all.shape
    tile_sz = 16
    cols, rows = W // tile_sz, H // tile_sz
    tile_size = 64

    alb_out = np.zeros((rows * tile_size, cols * tile_size, 4), dtype=np.uint8)
    nrm_out = np.zeros((rows * tile_size, cols * tile_size, 4), dtype=np.uint8)
    mat_out = np.zeros((rows * tile_size, cols * tile_size, 4), dtype=np.uint8)

    PLACEHOLDERS = {
        0x33, 0x40, 0x48, 0x50,
        0x54, 0x55, 0x56, 0x57, 0x58,
        0x5a, 0x5b, 0x5c, 0x5d, 0x5e, 0x5f,
        0x60, 0x64, 0x65, 0x66, 0x67, 0x68, 0x73,
    }
    PORT_BADGES = set(range(0x74, 0x7c))
    VILLAGES = {0x7c, 0x7d, 0x7e, 0x7f}
    MONUMENTS = {0x71}
    REEF_TIDS = {0x30}
    ICEBERG_TIDS = {0x31}
    WHIRLPOOL_TIDS = {0x32}
    MTN_TIDS = set(range(0x29, 0x30)) | set(range(0x34, 0x40)) | {0x63}
    SNOW_COAST_TIDS = set(range(0x11, 0x19)) | {0x51, 0x52, 0x53}
    SAND_TIDS = set(range(0x19, 0x21)) | {0x59, 0x72}
    PURE_FOREST_INTERIORS = {0x41, 0x49, 0x61}
    PURE_DESERT_INTERIORS = {0x59, 0x72}
    PURE_SNOW_INTERIORS = {0x51}

    DEEP_OCEAN_RGB = np.array([18.0, 74.0, 152.0], dtype=np.float32)
    SHALLOW_OCEAN_RGB = np.array([56.0, 166.0, 212.0], dtype=np.float32)
    FOAM_RGB = np.array([228.0, 245.0, 252.0], dtype=np.float32)
    FOREST_MOSS_RGB = np.array([44.0, 114.0, 62.0], dtype=np.float32)
    SAND_BASE_RGB = np.array([198.0, 168.0, 116.0], dtype=np.float32)
    SNOW_BASE_RGB = np.array([214.0, 220.0, 228.0], dtype=np.float32)
    struct4 = np.array([[0, 1, 0], [1, 1, 1], [0, 1, 0]], dtype=bool)
    struct8 = np.ones((3, 3), dtype=bool)

    os.makedirs(SHEETS_DIR, exist_ok=True)
    import paint_sea
    eu_citadel_rgba, eu_citadel_nrm, eu_citadel_em = paint_sea.paint_port_citadel_2x2(False)
    is_citadel_rgba, is_citadel_nrm, is_citadel_em = paint_sea.paint_port_citadel_2x2(True)

    for r in range(rows):
        for c in range(cols):
            t_id = r * cols + c
            dy, dx = r * tile_size, c * tile_size

            if t_id in PLACEHOLDERS:
                alb_out[dy:dy + tile_size, dx:dx + tile_size, :3] = DEEP_OCEAN_RGB.astype(np.uint8)
                alb_out[dy:dy + tile_size, dx:dx + tile_size, 3] = 255
                nrm_out[dy:dy + tile_size, dx:dx + tile_size] = [128, 128, 255, 0]
                mat_out[dy:dy + tile_size, dx:dx + tile_size] = [255, 0, 20, 255]
                continue

            tile_idx = idx_all[r * tile_sz:(r + 1) * tile_sz, c * tile_sz:(c + 1) * tile_sz]

            if t_id in PORT_BADGES:
                is_islamic_badge = t_id >= 0x78
                base_id = 0x78 if is_islamic_badge else 0x74
                q = t_id - base_id  # 0=TL, 1=TR, 2=BL, 3=BR
                qy, qx = divmod(q, 2)
                c_rgba = (is_citadel_rgba if is_islamic_badge else eu_citadel_rgba)[qy * 64:(qy + 1) * 64, qx * 64:(qx + 1) * 64].astype(np.float32)
                c_nrm = (is_citadel_nrm if is_islamic_badge else eu_citadel_nrm)[qy * 64:(qy + 1) * 64, qx * 64:(qx + 1) * 64]
                c_em = (is_citadel_em if is_islamic_badge else eu_citadel_em)[qy * 64:(qy + 1) * 64, qx * 64:(qx + 1) * 64]
                # 港口底衬统一为纯草地生态色（避免原 16×16 框角杂散 9 号蓝色像素触发海岸浪花虚线）；
                # 岛屿港口与周边海域的圆润海陆渐变交由 WebGL2 跨图块 SDF 平滑融合
                bg_rgb = np.broadcast_to(FOREST_MOSS_RGB[None, None, :], (64, 64, 3)).astype(np.float32)
                ca = c_rgba[:, :, 3:4] / 255.0
                final64 = bg_rgb * (1.0 - ca) + c_rgba[:, :, :3] * ca
                m_water = np.zeros((64, 64), dtype=np.float32)
                em_64 = c_em
                biome_tag = np.where(ca[:, :, 0] > 0.3, 0.95, 0.25).astype(np.float32)
                nrm_bg = height_to_normal_rgba(np.full((64, 64), 0.35, dtype=np.float32), np.full((64, 64), 0.14, dtype=np.float32), strength=1.0)
                nrm_tile = np.where((ca > 0.35), c_nrm, nrm_bg).astype(np.uint8)
                alb_out[dy:dy + tile_size, dx:dx + tile_size, :3] = np.clip(np.round(final64), 0, 255).astype(np.uint8)
                alb_out[dy:dy + tile_size, dx:dx + tile_size, 3] = 255
                nrm_out[dy:dy + tile_size, dx:dx + tile_size] = nrm_tile
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 0] = np.clip(np.round(m_water * 255.0), 0, 255).astype(np.uint8)
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 1] = np.clip(np.round(em_64 * 255.0), 0, 255).astype(np.uint8)
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 2] = np.clip(np.round(biome_tag * 255.0), 0, 255).astype(np.uint8)
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 3] = 255
                continue

            if t_id in set(range(0x34, 0x40)):
                alb64, nrm64, b64 = paint_sea.paint_mountain_tile(t_id, FOREST_MOSS_RGB, SNOW_BASE_RGB, tile_idx)
                alb_out[dy:dy + tile_size, dx:dx + tile_size, :3] = alb64
                alb_out[dy:dy + tile_size, dx:dx + tile_size, 3] = 255
                nrm_out[dy:dy + tile_size, dx:dx + tile_size] = nrm64
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 0] = 0
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 1] = 0
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 2] = np.clip(np.round(b64 * 255.0), 0, 255).astype(np.uint8)
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 3] = 255
                continue

            lm = paint_sea.paint_landmark_tile(t_id, FOREST_MOSS_RGB, SAND_BASE_RGB, DEEP_OCEAN_RGB)
            if lm is not None:
                alb64, nrm64, mw64, em64, b64 = lm
                alb_out[dy:dy + tile_size, dx:dx + tile_size, :3] = alb64
                alb_out[dy:dy + tile_size, dx:dx + tile_size, 3] = 255
                nrm_out[dy:dy + tile_size, dx:dx + tile_size] = nrm64
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 0] = np.clip(np.round(mw64 * 255.0), 0, 255).astype(np.uint8)
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 1] = np.clip(np.round(em64 * 255.0), 0, 255).astype(np.uint8)
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 2] = np.clip(np.round(b64 * 255.0), 0, 255).astype(np.uint8)
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 3] = 255
                continue

            # 1) 精确区分水域像素 (16×16)
            if t_id in PORT_BADGES:
                is_water_16 = np.zeros((16, 16), dtype=bool)
                q_fill = deque()
                for py in range(16):
                    for px in range(16):
                        if (py in (0, 15) or px in (0, 15)) and tile_idx[py, px] == 9:
                            is_water_16[py, px] = True
                            q_fill.append((py, px))
                while q_fill:
                    cy, cx = q_fill.popleft()
                    for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
                        if 0 <= ny < 16 and 0 <= nx < 16 and not is_water_16[ny, nx] and tile_idx[ny, nx] == 9:
                            is_water_16[ny, nx] = True
                            q_fill.append((ny, nx))
            elif t_id in WHIRLPOOL_TIDS:
                is_water_16 = np.ones((16, 16), dtype=bool)
            elif t_id in ICEBERG_TIDS:
                ice_core = tile_idx == 15
                ice_halo = binary_dilation(ice_core, structure=struct8)
                is_water_16 = (tile_idx == 9) | ((tile_idx == 12) & ~ice_halo) | ((tile_idx == 0) & ~ice_halo)
            elif t_id in REEF_TIDS:
                rocks = (tile_idx == 8) | (tile_idx == 11)
                rock_halo = binary_dilation(rocks, structure=struct8)
                is_water_16 = (tile_idx == 9) | (tile_idx == 12) | ((tile_idx == 0) & ~rock_halo)
            elif t_id in SNOW_COAST_TIDS:
                if not np.any(tile_idx == 9):
                    is_water_16 = np.zeros((16, 16), dtype=bool)
                else:
                    snow_core = tile_idx == 15
                    snow_edge = binary_dilation(snow_core, structure=struct4)
                    is_water_16 = (tile_idx == 9) | ((tile_idx == 12) & ~snow_edge)
                    for _ in range(4):
                        is_water_16 |= (tile_idx == 0) & ~snow_edge & binary_dilation(is_water_16, structure=struct4)
            elif not np.any(tile_idx == 9):
                is_water_16 = np.zeros((16, 16), dtype=bool)
            else:
                land_solid = (
                    (tile_idx == 1) | (tile_idx == 2) | (tile_idx == 6) | (tile_idx == 8)
                    | (tile_idx == 10) | (tile_idx == 11) | (tile_idx == 13) | (tile_idx == 14) | (tile_idx == 15)
                )
                land_edge = binary_dilation(land_solid, structure=struct4)
                is_water_16 = (tile_idx == 9) | (tile_idx == 12)
                for _ in range(4):
                    is_water_16 |= (tile_idx == 0) & ~land_edge & binary_dilation(is_water_16, structure=struct4)

            if t_id in (set(range(0x29, 0x30)) | {0x63}):
                alb64, nrm64, mw64, b64 = paint_sea.paint_rocky_coast_tile(
                    t_id, FOREST_MOSS_RGB, DEEP_OCEAN_RGB, SHALLOW_OCEAN_RGB, FOAM_RGB, tile_idx, is_water_16
                )
                alb_out[dy:dy + tile_size, dx:dx + tile_size, :3] = alb64
                alb_out[dy:dy + tile_size, dx:dx + tile_size, 3] = 255
                nrm_out[dy:dy + tile_size, dx:dx + tile_size] = nrm64
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 0] = np.clip(np.round(mw64 * 255.0), 0, 255).astype(np.uint8)
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 1] = 0
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 2] = np.clip(np.round(b64 * 255.0), 0, 255).astype(np.uint8)
                mat_out[dy:dy + tile_size, dx:dx + tile_size, 3] = 255
                continue

            is_emblem = t_id in PORT_BADGES
            is_village = t_id in VILLAGES
            is_monument = t_id in MONUMENTS
            is_mtn = t_id in MTN_TIDS
            is_forest = (not is_emblem) and (not is_village) and (not is_monument) and (not is_mtn) and np.any((tile_idx == 13) | (tile_idx == 14))
            is_snow_biome = (t_id in SNOW_COAST_TIDS) or (t_id in MTN_TIDS) or (t_id in ICEBERG_TIDS)

            # 2) 纯净生态基底重建（彻底打碎 16×16 树木墙纸重复，仅留平滑色块由 GPU 全球程序化精细绘制）
            if t_id in PURE_FOREST_INTERIORS:
                # 各编号轻微色温区分，由 Shader 叠加全局真实植物树冠与草甸
                tone = 1.0 if t_id == 0x41 else (0.93 if t_id == 0x49 else 0.88)
                final64 = np.broadcast_to(FOREST_MOSS_RGB * tone, (64, 64, 3)).copy()
                m_water = np.zeros((64, 64), dtype=np.float32)
                m_land = np.ones((64, 64), dtype=np.float32)
                m_land64 = np.ones((64, 64), dtype=bool)
                sand_64 = np.zeros((64, 64), dtype=bool)
                green_64 = np.ones((64, 64), dtype=bool)
                snow_64 = np.zeros((64, 64), dtype=bool)
                biome_tag = np.full((64, 64), 0.25, dtype=np.float32)
                tile_elev = np.full((64, 64), 0.14, dtype=np.float32)
                nrm_tile = height_to_normal_rgba(np.full((64, 64), 0.45, dtype=np.float32), tile_elev, strength=1.0)
            elif t_id in PURE_DESERT_INTERIORS:
                final64 = np.broadcast_to(SAND_BASE_RGB, (64, 64, 3)).copy() + sand_alb * 0.30
                m_water = np.zeros((64, 64), dtype=np.float32)
                m_land = np.ones((64, 64), dtype=np.float32)
                m_land64 = np.ones((64, 64), dtype=bool)
                sand_64 = np.ones((64, 64), dtype=bool)
                green_64 = np.zeros((64, 64), dtype=bool)
                snow_64 = np.zeros((64, 64), dtype=bool)
                biome_tag = np.full((64, 64), 0.62, dtype=np.float32)
                tile_elev = np.full((64, 64), 0.10, dtype=np.float32)
                nrm_tile = height_to_normal_rgba(sand_hgt * 0.35, tile_elev, strength=1.4)
            elif t_id in PURE_SNOW_INTERIORS:
                final64 = np.broadcast_to(SNOW_BASE_RGB, (64, 64, 3)).copy()
                m_water = np.zeros((64, 64), dtype=np.float32)
                m_land = np.ones((64, 64), dtype=np.float32)
                m_land64 = np.ones((64, 64), dtype=bool)
                sand_64 = np.zeros((64, 64), dtype=bool)
                green_64 = np.zeros((64, 64), dtype=bool)
                snow_64 = np.ones((64, 64), dtype=bool)
                biome_tag = np.full((64, 64), 0.78, dtype=np.float32)
                tile_elev = np.full((64, 64), 0.14, dtype=np.float32)
                nrm_tile = height_to_normal_rgba(np.full((64, 64), 0.5, dtype=np.float32), tile_elev, strength=1.2)
            elif t_id in set(range(0x69, 0x71)):
                # 沙漠-森林交界图块 (0x69..0x70)：彻底清除点阵棋盘与零碎橙点，与纯沙漠/纯森林色彩及材质无缝衔接
                is_sand_16 = (tile_idx == 10) | (tile_idx == 11) | (tile_idx == 15)
                sand_64_raw = np.repeat(np.repeat(is_sand_16.astype(np.float32), 4, axis=0), 4, axis=1)
                sand_blend = gaussian_filter(sand_64_raw, sigma=2.8, mode="nearest")
                sand_blend = np.clip((sand_blend - 0.18) / 0.64, 0.0, 1.0)
                sand_blend = sand_blend * sand_blend * (3.0 - 2.0 * sand_blend)
                sand_part = np.broadcast_to(SAND_BASE_RGB, (64, 64, 3)).copy() + sand_alb * 0.30
                forest_part = np.broadcast_to(FOREST_MOSS_RGB, (64, 64, 3)).copy()
                ecotone = 4.0 * sand_blend * (1.0 - sand_blend)
                ecotone_rgb = np.array([124.0, 148.0, 82.0], dtype=np.float32)
                final64 = sand_part * sand_blend[:, :, None] + forest_part * (1.0 - sand_blend[:, :, None])
                final64 = final64 * (1.0 - ecotone[:, :, None] * 0.42) + ecotone_rgb[None, None, :] * (ecotone[:, :, None] * 0.42)

                m_water = np.zeros((64, 64), dtype=np.float32)
                m_land = np.ones((64, 64), dtype=np.float32)
                m_land64 = np.ones((64, 64), dtype=bool)
                sand_64 = sand_blend >= 0.5
                green_64 = ~sand_64
                snow_64 = np.zeros((64, 64), dtype=bool)
                biome_tag = (0.25 * (1.0 - sand_blend) + 0.62 * sand_blend).astype(np.float32)
                tile_elev = (0.14 * (1.0 - sand_blend) + 0.10 * sand_blend).astype(np.float32)
                nrm_tile = height_to_normal_rgba(sand_hgt * 0.35 * sand_blend + 0.45 * (1.0 - sand_blend), tile_elev, strength=1.4)
            else:
                clean_rgb = dedither_tile_rgb(
                    tile_idx,
                    MODERN_SEA_PAL,
                    SEA_DITHER_PAIRS,
                    strict_pairs=None if is_emblem else SEA_STRICT_CHECKER_PAIRS,
                    is_water=is_water_16,
                    wrap_edges=not (is_emblem or is_village or is_monument),
                )
                # 彻底清除森林和海岸边的黑色树干/阴影格线，以及贴边残余 10/11 号亮斑竖条杂点
                if is_forest:
                    forest_mask = ~is_water_16 & ~((tile_idx == 10) | (tile_idx == 11))
                    coast_rim = ~is_water_16 & ((tile_idx == 10) | (tile_idx == 11) | (tile_idx == 0)) & binary_dilation(is_water_16, structure=struct8)
                    clean_rgb[forest_mask] = FOREST_MOSS_RGB
                    clean_rgb[coast_rim] = np.array([72.0, 120.0, 68.0], dtype=np.float32)
                    if t_id not in SAND_TIDS:
                        clean_rgb[~is_water_16 & ((tile_idx == 10) | (tile_idx == 11))] = np.array([62.0, 118.0, 64.0], dtype=np.float32)
                elif t_id in SAND_TIDS:
                    sand_coast = ~is_water_16 & ((tile_idx == 10) | (tile_idx == 11) | (tile_idx == 15) | (tile_idx == 0))
                    clean_rgb[sand_coast] = SAND_BASE_RGB
                elif is_mtn:
                    # 山岳边缘草木与原 0 号过渡点统一并入森林生态基底，彻底消除山体四周方框阴影
                    mtn_green = ~is_water_16 & (
                        (tile_idx == 13) | (tile_idx == 14)
                        | ((tile_idx == 0) & binary_dilation((tile_idx == 13) | (tile_idx == 14), structure=struct8))
                        | ((tile_idx == 11) & binary_dilation((tile_idx == 13) | (tile_idx == 14), structure=struct4) & ~binary_dilation(tile_idx == 8, structure=struct4))
                    )
                    clean_rgb[mtn_green] = FOREST_MOSS_RGB
                    if t_id == 0x63:
                        coast_0 = (tile_idx == 0) & ~is_water_16 & binary_dilation(is_water_16, structure=struct4)
                        clean_rgb[coast_0] = np.array([66.0, 96.0, 78.0], dtype=np.float32)

                if t_id not in WHIRLPOOL_TIDS:
                    clean_rgb[is_water_16] = DEEP_OCEAN_RGB
                else:
                    whirl_foam = tile_idx == 12
                    clean_rgb[is_water_16 & ~whirl_foam] = DEEP_OCEAN_RGB * 0.92
                    clean_rgb[whirl_foam] = np.array([164.0, 214.0, 240.0], dtype=np.float32)

                # 徽章与地标保持锐利曲线超采样；常规海岸线采用光滑等值面曲线重建以消除锯齿阶梯
                land_16 = ~is_water_16
                if is_emblem or is_village or is_monument:
                    up64 = smooth_upscale_rgba(np.dstack([clean_rgb, np.full((16, 16), 255.0)]), scale=4)[:, :, :3]
                    m_land32 = epx_2x_mask(land_16.astype(np.uint8))
                    m_land64 = epx_2x_mask(m_land32) > 0
                    m_water = gaussian_filter((~m_land64).astype(np.float32), sigma=0.75, mode="nearest")
                else:
                    up64 = smooth_upscale_rgba(np.dstack([clean_rgb, np.full((16, 16), 255.0)]), scale=4)[:, :, :3]
                    # 跨邻域光滑水陆轮廓 (Gaussian 羽化 -> 0.5 截断曲线)
                    land_smooth = gaussian_filter(np.repeat(np.repeat(land_16.astype(np.float32), 4, axis=0), 4, axis=1), sigma=1.65, mode="nearest")
                    m_land64 = land_smooth >= 0.48
                    if t_id in WHIRLPOOL_TIDS:
                        foam32 = epx_2x_mask((tile_idx == 12).astype(np.uint8))
                        foam64 = gaussian_filter((epx_2x_mask(foam32) > 0).astype(np.float32), sigma=1.1, mode="nearest")
                        m_water = np.clip(1.0 - foam64 * 0.60, 0.25, 1.0)
                    else:
                        m_water = np.clip(1.0 - np.clip((land_smooth - 0.30) / 0.40, 0.0, 1.0), 0.0, 1.0)
                m_land = 1.0 - m_water

                if is_emblem:
                    land_rgb = bilateral_tile_rgb(up64, m_land64, sigma_s=0.65, sigma_c=20.0, radius=1)
                else:
                    land_rgb = bilateral_tile_rgb(up64, m_land64, sigma_s=1.35, sigma_c=36.0, radius=2)

                # 仅真正的沙漠/沙滩图块才标记沙地生态，避免森林海岸与河道边的 10/11 号树干/岸线像素被误染为沙漠沙斑
                if t_id in SAND_TIDS:
                    sand_mask_16 = (tile_idx == 10) | (tile_idx == 11) | ((tile_idx == 15) & ~is_snow_biome & ~is_emblem & ~is_village)
                else:
                    sand_mask_16 = np.zeros((16, 16), dtype=bool)
                sand_64 = np.repeat(np.repeat(sand_mask_16, 4, axis=0), 4, axis=1)
                mtn_green_16 = ((tile_idx == 13) | (tile_idx == 14) | ((tile_idx == 0) & binary_dilation((tile_idx == 13) | (tile_idx == 14), structure=struct8))) if is_mtn else ((tile_idx == 13) | (tile_idx == 14) | ((tile_idx == 0) & is_forest))
                green_64 = np.repeat(np.repeat(mtn_green_16, 4, axis=0), 4, axis=1)
                snow_64 = np.repeat(np.repeat((tile_idx == 15) & is_snow_biome, 4, axis=0), 4, axis=1)

                w_sand = gaussian_filter((sand_64 & m_land64).astype(np.float32), sigma=1.5, mode="nearest") * m_land
                w_green = gaussian_filter((green_64 & m_land64).astype(np.float32), sigma=1.5, mode="nearest") * m_land
                w_other = np.clip(m_land - w_sand - w_green, 0.0, 1.0)

                if is_emblem or is_monument or is_village:
                    biome_alb = w_sand[:, :, None] * sand_alb * 0.5 + w_other[:, :, None] * arch_alb * 0.45
                else:
                    biome_alb = w_sand[:, :, None] * sand_alb * 0.45 + w_green[:, :, None] * grass_alb * 0.35 + w_other[:, :, None] * arch_alb * 0.55
                land_rgb = land_rgb + biome_alb * m_land[:, :, None]

                # 海岸线浅水大陆架渐变与柔白水边线（动态浪花由 Shader 实时绘制）
                if t_id not in WHIRLPOOL_TIDS and np.any(m_land64):
                    dist_px = distance_transform_edt(~m_land64).astype(np.float32)
                    shelf_mix = np.clip(1.0 - dist_px / 18.0, 0.0, 1.0) ** 1.35
                    foam_band = np.exp(-((dist_px - 1.4) / 1.3) ** 2) * (0.28 if not is_emblem else 0.10)
                    water_col = DEEP_OCEAN_RGB[None, None, :] * (1.0 - shelf_mix[:, :, None] * 0.78) + SHALLOW_OCEAN_RGB[None, None, :] * (shelf_mix[:, :, None] * 0.78)
                    water_col = water_col * (1.0 - foam_band[:, :, None]) + FOAM_RGB[None, None, :] * foam_band[:, :, None]
                elif t_id in WHIRLPOOL_TIDS:
                    yy64, xx64 = np.mgrid[0:64, 0:64].astype(np.float32)
                    rr = np.hypot(xx64 - 31.5, yy64 - 31.5)
                    th = np.arctan2(yy64 - 31.5, xx64 - 31.5)
                    swirl = np.sin(th * 4.0 + rr * 0.38) * 0.5 + 0.5
                    ring = np.exp(-((rr - 14.0) / 12.0) ** 2)
                    water_col = DEEP_OCEAN_RGB * (1.0 - ring[:, :, None] * 0.35) + FOAM_RGB[None, None, :] * (ring[:, :, None] * swirl[:, :, None] * 0.45)
                else:
                    water_col = DEEP_OCEAN_RGB[None, None, :]

                final64 = land_rgb * m_land[:, :, None] + water_col * m_water[:, :, None]

                lum = (0.299 * final64[:, :, 0] + 0.587 * final64[:, :, 1] + 0.114 * final64[:, :, 2]) / 255.0
                smooth_lum = gaussian_filter(lum, sigma=0.95, mode="nearest")
                micro_h = (
                    w_sand * sand_hgt * 0.45
                    + w_green * 0.45
                    + w_other * np.clip(0.32 + 0.55 * smooth_lum + arch_detail_h, 0.05, 1.0)
                    + m_water * 0.08
                )
                micro_h = gaussian_filter(micro_h, sigma=0.95, mode="nearest")

                if is_mtn:
                    # 仅山体岩石脊部隆起，周边绿色山脚平稳落回草坡海拔 0.14
                    rock_area = ~green_64 & m_land64
                    rock_mask = gaussian_filter(rock_area.astype(np.float32), sigma=2.2, mode="nearest")
                    ridge = np.clip((smooth_lum - 0.18) * 1.45, 0.0, 1.0) * rock_mask
                    tile_elev = gaussian_filter(np.clip(0.14 * m_land + ridge * 0.68, 0.0, 0.85), sigma=1.6, mode="nearest")
                elif t_id in ICEBERG_TIDS:
                    ridge = np.clip((smooth_lum - 0.22) * 1.45, 0.0, 1.0) * m_land
                    tile_elev = gaussian_filter(ridge * 0.72, sigma=1.6, mode="nearest")
                elif is_emblem or is_monument or is_village:
                    crest_h = np.where(m_land64, 0.48 + 0.18 * smooth_lum, 0.0).astype(np.float32)
                    tile_elev = gaussian_filter(crest_h, sigma=1.4, mode="nearest")
                elif t_id in REEF_TIDS:
                    tile_elev = gaussian_filter((m_land64 * 0.22).astype(np.float32), sigma=1.2, mode="nearest")
                elif is_forest:
                    tile_elev = gaussian_filter((m_land * 0.14).astype(np.float32), sigma=1.4, mode="nearest")
                else:
                    tile_elev = gaussian_filter((m_land * 0.10).astype(np.float32), sigma=1.2, mode="nearest")

                nrm_tile = height_to_normal_rgba(micro_h, tile_elev, strength=2.2)

                # 生态类型编码进 mat.b 供实时着色器程序化铺绘细节
                biome_tag = np.full((64, 64), 0.08, dtype=np.float32)
                if is_emblem or is_monument or is_village:
                    biome_tag = np.where(m_land64, 0.95, 0.08).astype(np.float32)
                else:
                    rock_m = ~green_64 & ~sand_64 & ~snow_64 & m_land64
                    biome_tag = np.where(m_water > 0.5, 0.08,
                        np.where(snow_64, 0.78,
                        np.where(rock_m & is_mtn, 0.45,
                        np.where(sand_64, 0.62,
                        np.where(green_64, 0.25, 0.45))))).astype(np.float32)

            em_64 = np.zeros((64, 64), dtype=np.float32)
            if is_emblem:
                anchor_dot = ((tile_idx == 15) | (tile_idx == 6))
                anchor_64 = np.repeat(np.repeat(anchor_dot, 4, axis=0), 4, axis=1)
                em_64 = np.clip(gaussian_filter(anchor_64.astype(np.float32), sigma=1.3) * 0.45, 0.0, 0.48)
            elif is_village:
                wall_dot = (tile_idx == 15) | (tile_idx == 11)
                wall_64 = np.repeat(np.repeat(wall_dot, 4, axis=0), 4, axis=1)
                em_64 = np.clip(gaussian_filter(wall_64.astype(np.float32), sigma=1.2) * 0.55, 0.0, 0.58)

            alb_out[dy:dy + tile_size, dx:dx + tile_size, :3] = np.clip(np.round(final64), 0, 255).astype(np.uint8)
            alb_out[dy:dy + tile_size, dx:dx + tile_size, 3] = 255
            nrm_out[dy:dy + tile_size, dx:dx + tile_size] = nrm_tile
            mat_out[dy:dy + tile_size, dx:dx + tile_size, 0] = np.clip(np.round(m_water * 255.0), 0, 255).astype(np.uint8)
            mat_out[dy:dy + tile_size, dx:dx + tile_size, 1] = np.clip(np.round(em_64 * 255.0), 0, 255).astype(np.uint8)
            mat_out[dy:dy + tile_size, dx:dx + tile_size, 2] = np.clip(np.round(biome_tag * 255.0), 0, 255).astype(np.uint8)
            mat_out[dy:dy + tile_size, dx:dx + tile_size, 3] = 255

    p_alb = os.path.join(SHEETS_DIR, "seachip.png")
    p_nrm = os.path.join(SHEETS_DIR, "seachip_nrm.png")
    p_mat = os.path.join(SHEETS_DIR, "seachip_mat.png")
    Image.fromarray(alb_out, mode="RGBA").save(p_alb, optimize=True)
    Image.fromarray(nrm_out, mode="RGBA").save(p_nrm, optimize=True)
    Image.fromarray(mat_out, mode="RGBA").save(p_mat, optimize=True)
    return p_alb

def process_sea_ships_sheet():
    """直接调用 paint_sea.paint_ships_atlas 高清重绘 1024×512 sea_ships.png + _nrm.png。"""
    import paint_sea
    os.makedirs(SHEETS_DIR, exist_ok=True)
    return paint_sea.paint_ships_atlas(SHEETS_DIR)

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--sea-only", action="store_true", help="Only build seachip and sea_ships textures")
    parser.add_argument("--sets", type=str, default="", help="Comma-separated portchip set indices to rebuild (e.g. 0 or 2)")
    args = parser.parse_args()

    meta = json.load(open(PORTCHIP_JSON, "r", encoding="utf-8"))
    mats_port = make_tactile_materials(128)
    mats_sea = make_tactile_materials(64)
    if not args.sea_only:
        only_sets = {int(x) for x in args.sets.split(",") if x.strip()} if args.sets.strip() else None
        water_adj, open_edges, door_voids = compute_portmap_context(meta)
        for s, bounds in enumerate(meta["collisionLimitsByTileset"]):
            if only_sets is not None and s not in only_sets:
                continue
            p1, p2, p3 = (bounds[k] for k in ("rightBlockBandStart", "leftBlockFrom", "rightBlockFrom"))
            out_p = process_portchip_sheet(s, p1, p2, p3, mats_port, water_adj[s], open_edges[s], door_voids[s])
            print(f"Generated PBR set for portchip_{s}: {os.path.relpath(out_p, ROOT)} (+ _nrm / _mat)")
        if only_sets is None:
            out_c = process_chars_sheet()
            print(f"Generated PBR set for chars: {os.path.relpath(out_c, ROOT)} (+ _nrm)")

    if args.sets.strip() == "":
        out_sea = process_seachip_sheet(mats_sea)
        print(f"Generated PBR set for seachip: {os.path.relpath(out_sea, ROOT)} (+ _nrm / _mat)")
        out_ships = process_sea_ships_sheet()
        print(f"Generated PBR set for sea_ships: {os.path.relpath(out_ships, ROOT)} (+ _nrm)")

if __name__ == "__main__":
    main()
