"""paint_hd_ground.py — 使用手绘 HD-2D 地面母图 (hd_ground_swatches.png) 无缝升级 7 套 portchip 土地/草坪/石板路/海岸过渡纹理与法线。"""

from __future__ import annotations

import pathlib
import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter, sobel

ROOT = pathlib.Path(__file__).resolve().parent.parent
ASSETS = ROOT / "web" / "assets"
SWATCH_PATH = pathlib.Path(__file__).resolve().parent / "hd_assets" / "hd_ground_swatches.png"

TILE = 128


def _make_seamless_tile(crop_im: Image.Image, target_sz: int = TILE, remove_bright_dots: bool = False, zoom_crop: bool = False) -> np.ndarray:
    """将采样区块去白点并做周期边无缝交叉融合；zoom_crop=True 取中心较大尺度石块避免 32px 缩小时产生摩尔纹。"""
    w, h = crop_im.size
    if zoom_crop:
        sub = crop_im.crop((w // 5, h // 5, w - w // 5, h - h // 5))
    else:
        sub = crop_im.crop((16, 16, w - 16, h - 16))
    arr = np.asarray(sub, dtype=np.float32)
    if remove_bright_dots:
        # 替换草地上分散小白花亮点，避免在 128×128 瓦片平铺时变成周期点阵
        luma = arr.mean(axis=2)
        dot_m = (luma > 165.0) & ((arr[:, :, 0] > 145.0) | (arr[:, :, 2] > 125.0))
        if np.any(dot_m):
            blurred = np.stack([gaussian_filter(arr[:, :, c], sigma=4.5, mode="wrap") for c in range(3)], axis=2)
            dot_soft = gaussian_filter(dot_m.astype(np.float32), sigma=1.8, mode="wrap")[:, :, None]
            arr = arr * (1.0 - np.clip(dot_soft * 1.4, 0.0, 1.0)) + blurred * np.clip(dot_soft * 1.4, 0.0, 1.0)

    # 先高频细节归一化 (强高通抑制大块明暗不均，彻底消除四方拼接黑影与亮斑网格)
    sigma_lp = max(22.0, min(arr.shape[0], arr.shape[1]) * 0.09)
    low = np.stack([gaussian_filter(arr[:, :, c], sigma=sigma_lp, mode="wrap") for c in range(3)], axis=2)
    mean_rgb = arr.mean(axis=(0, 1), keepdims=True)
    arr = np.clip(arr - low * 0.90 + mean_rgb * 0.90, 8.0, 248.0)

    # 双轴 half-shift 周期交叉混合确保 100% 四边零接缝
    tiled_im = Image.fromarray(arr.astype(np.uint8), "RGB").resize((target_sz, target_sz), Image.LANCZOS)
    t = np.asarray(tiled_im, dtype=np.float32)
    half = target_sz // 2
    yy, xx = np.mgrid[0:target_sz, 0:target_sz].astype(np.float32)
    t_shift = np.roll(np.roll(t, half, axis=0), half, axis=1)
    # Use high-pass-preserving smooth cross-fade near edges proportional to target size
    blend_px = max(18.0, target_sz * 0.16)
    edge_d = np.minimum(np.minimum(xx, target_sz - 1 - xx), np.minimum(yy, target_sz - 1 - yy))
    edge_w = np.clip(1.0 - edge_d / blend_px, 0.0, 1.0)[:, :, None]
    out = t * (1.0 - edge_w * 0.92) + t_shift * (edge_w * 0.92)
    return np.clip(out, 8.0, 248.0)


def _tint(tex: np.ndarray, scale_rgb: tuple[float, float, float]) -> np.ndarray:
    return np.clip(tex * np.array(scale_rgb, dtype=np.float32)[None, None, :], 8.0, 248.0)


# 每套 portchip 纯地形图块分类（绝不触碰门框/台阶/水域/船只/城墙）
SET_GROUND_SPEC: dict[int, dict] = {
    0: {
        "grass": {10, 21, 24, 27},
        "cobble": {14},
        "sand": {4, 5, 9, 11, 15, 16, 18, 19, 20},
        "trans": {0, 1, 2, 3, 6, 7, 8},
        "grass_kind": "meadow",
        "grass_tint": (0.98, 1.02, 0.96),
        "cobble_tint": (1.00, 0.98, 0.94),
        "sand_tint": (1.02, 0.99, 0.94),
    },
    1: {
        "grass": {7, 13, 16, 17, 18, 19},
        "cobble": {5, 14},
        "sand": set(),
        "trans": {0, 1, 2, 3, 4, 6, 8, 9, 10, 11},
        "trans_base": "cobble",
        "grass_kind": "meadow",
        "grass_tint": (0.94, 1.00, 0.95),
        "cobble_tint": (0.86, 0.87, 0.90),
        "sand_tint": (0.98, 0.96, 0.90),
    },
    2: {
        "grass": {8},
        "cobble": set(),
        "sand": {6},
        "trans": {0, 1, 2, 3, 4, 5, 7, 9, 10, 11, 12, 13, 14, 15},
        "grass_kind": "trop",
        "grass_tint": (1.04, 1.00, 0.86),
        "cobble_tint": (1.02, 0.96, 0.88),
        "sand_tint": (1.04, 0.98, 0.88),
    },
    3: {
        "grass": {6, 13},
        "cobble": set(),
        "sand": {4, 5, 14, 15},
        "trans": {0, 1, 2, 3, 7, 8, 9, 10, 11, 12},
        "grass_kind": "trop",
        "grass_tint": (0.98, 1.06, 0.92),
        "cobble_tint": (1.00, 0.96, 0.88),
        "sand_tint": (1.04, 1.00, 0.90),
    },
    4: {
        "grass": {6, 17, 41},
        "cobble": {4, 5, 11, 12, 18, 19, 20, 21, 22, 23, 24, 25, 26, 36},
        "sand": {10, 13, 15},
        "trans": {0, 1, 2, 3, 7, 8, 9, 27, 28, 29, 30, 31, 32, 33, 34, 35},
        "grass_kind": "trop",
        "grass_tint": (0.95, 1.02, 0.92),
        "cobble_tint": (0.82, 0.84, 0.86),
        "sand_tint": (1.02, 0.98, 0.90),
    },
    5: {
        "grass": {6, 16},
        "cobble": {4, 5, 23, 26, 27, 28, 29, 30, 31},
        "sand": {10, 11, 12, 18},
        "trans": {0, 1, 2, 3, 7, 8, 9, 13, 14, 15, 17, 19, 20, 21, 22, 24, 25},
        "grass_kind": "trop",
        "grass_tint": (0.94, 1.01, 0.92),
        "cobble_tint": (0.80, 0.82, 0.84),
        "sand_tint": (1.00, 0.97, 0.90),
    },
    6: {
        "grass": {8},
        "cobble": set(),
        "sand": {6},
        "trans": {0, 1, 2, 3, 5, 7, 9, 10, 11, 12, 13, 14, 15},
        "grass_kind": "trop",
        "grass_tint": (1.02, 1.02, 0.88),
        "cobble_tint": (1.00, 0.96, 0.86),
        "sand_tint": (1.04, 0.98, 0.88),
    },
}


def upgrade_all_port_grounds():
    sw_im = Image.open(SWATCH_PATH).convert("RGB")
    w, h = sw_im.size
    hw, hh = w // 2, h // 2
    swatches_macro = {
        "meadow": _make_seamless_tile(sw_im.crop((0, 0, hw, hh)), 512, remove_bright_dots=True, zoom_crop=False),
        "trop": _make_seamless_tile(sw_im.crop((hw, 0, w, hh)), 512, remove_bright_dots=True, zoom_crop=False),
        "cobble": _make_seamless_tile(sw_im.crop((0, hh, hw, h)), 512, remove_bright_dots=False, zoom_crop=True),
        "sand": _make_seamless_tile(sw_im.crop((hw, hh, w, h)), 512, remove_bright_dots=False, zoom_crop=False),
    }
    # 导出 1024×1024 全局连续地表图集 (hd_ground_atlas.png + _nrm.png)，供 WebGL2 跨格世界坐标无缝渲染！
    macro_alb = np.zeros((1024, 1024, 4), dtype=np.uint8)
    macro_nrm = np.zeros((1024, 1024, 4), dtype=np.uint8)
    quad_specs = [
        ("meadow", 0, 0, 1.35),
        ("trop", 512, 0, 1.35),
        ("cobble", 0, 512, 1.85),
        ("sand", 512, 512, 0.90),
    ]
    for q_key, qx, qy, strength in quad_specs:
        q_tex = swatches_macro[q_key]
        lum = q_tex.mean(axis=2) / 255.0
        gx = sobel(lum, axis=1, mode="wrap") * strength
        gy = sobel(lum, axis=0, mode="wrap") * strength
        nz = np.ones_like(gx)
        ln = np.sqrt(gx * gx + gy * gy + nz * nz) + 1e-6
        macro_alb[qy:qy + 512, qx:qx + 512, :3] = np.clip(q_tex, 8, 248).astype(np.uint8)
        macro_alb[qy:qy + 512, qx:qx + 512, 3] = 255
        macro_nrm[qy:qy + 512, qx:qx + 512, 0] = np.clip(((-gx / ln) * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
        macro_nrm[qy:qy + 512, qx:qx + 512, 1] = np.clip(((-gy / ln) * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
        macro_nrm[qy:qy + 512, qx:qx + 512, 2] = np.clip(((nz / ln) * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
        macro_nrm[qy:qy + 512, qx:qx + 512, 3] = 0
    bld_dir = ASSETS / "art" / "hd" / "buildings"
    bld_dir.mkdir(parents=True, exist_ok=True)
    Image.fromarray(macro_alb, "RGBA").save(bld_dir / "hd_ground_atlas.png", optimize=True)
    Image.fromarray(macro_nrm, "RGBA").save(bld_dir / "hd_ground_atlas_nrm.png", optimize=True)
    print("Exported 1024x1024 seamless hd_ground_atlas.png + _nrm.png")

    swatches = {
        "meadow": _make_seamless_tile(sw_im.crop((0, 0, hw, hh)), TILE, remove_bright_dots=True, zoom_crop=True),
        "trop": _make_seamless_tile(sw_im.crop((hw, 0, w, hh)), TILE, remove_bright_dots=True, zoom_crop=True),
        "cobble": _make_seamless_tile(sw_im.crop((0, hh, hw, h)), TILE, remove_bright_dots=False, zoom_crop=True),
        "sand": _make_seamless_tile(sw_im.crop((hw, hh, w, h)), TILE, remove_bright_dots=False, zoom_crop=False),
    }

    rng = np.random.default_rng(2026)
    blade_noise = gaussian_filter(rng.normal(0.0, 1.0, (TILE, TILE)).astype(np.float32), sigma=1.1, mode="wrap")

    for s, spec in SET_GROUND_SPEC.items():
        alb_p = ASSETS / f"art/hd/sheets/portchip_{s}.png"
        nrm_p = ASSETS / f"art/hd/sheets/portchip_{s}_nrm.png"
        mat_p = ASSETS / f"art/hd/sheets/portchip_{s}_mat.png"

        alb = np.asarray(Image.open(alb_p).convert("RGBA"), dtype=np.float32).copy()
        nrm = np.asarray(Image.open(nrm_p).convert("RGBA"), dtype=np.float32).copy()
        mat = np.asarray(Image.open(mat_p).convert("RGBA"), dtype=np.float32).copy()

        g_tex = _tint(swatches[spec["grass_kind"]], spec["grass_tint"])
        c_tex = _tint(swatches["cobble"], spec["cobble_tint"])
        s_tex = _tint(swatches["sand"], spec["sand_tint"])

        def nrm_from_tex(tex_rgb: np.ndarray, strength: float) -> np.ndarray:
            lum = tex_rgb.mean(axis=2) / 255.0
            gx = sobel(lum, axis=1, mode="wrap") * strength
            gy = sobel(lum, axis=0, mode="wrap") * strength
            nz = np.ones_like(gx)
            ln = np.sqrt(gx * gx + gy * gy + nz * nz) + 1e-6
            out = np.zeros((TILE, TILE, 4), dtype=np.float32)
            out[:, :, 0] = np.clip(((-gx / ln) * 0.5 + 0.5) * 255.0, 0, 255)
            out[:, :, 1] = np.clip(((-gy / ln) * 0.5 + 0.5) * 255.0, 0, 255)
            out[:, :, 2] = np.clip(((nz / ln) * 0.5 + 0.5) * 255.0, 0, 255)
            out[:, :, 3] = 0.0  # ground elevation = 0
            return out

        g_nrm = nrm_from_tex(g_tex, 1.35)
        c_nrm = nrm_from_tex(c_tex, 1.75)
        s_nrm = nrm_from_tex(s_tex, 0.85)

        all_tids = spec["grass"] | spec["cobble"] | spec["sand"] | spec["trans"]
        for tid in sorted(all_tids):
            r, c = divmod(tid, 16)
            y0, y1 = r * TILE, (r + 1) * TILE
            x0, x1 = c * TILE, (c + 1) * TILE
            if tid in spec["grass"]:
                alb[y0:y1, x0:x1, :3] = g_tex
                alb[y0:y1, x0:x1, 3] = 255.0
                nrm[y0:y1, x0:x1] = g_nrm
                mat[y0:y1, x0:x1, 1] = 0.0
                mat[y0:y1, x0:x1, 2] = 24.0
            elif tid in spec["cobble"]:
                alb[y0:y1, x0:x1, :3] = c_tex
                alb[y0:y1, x0:x1, 3] = 255.0
                nrm[y0:y1, x0:x1] = c_nrm
                mat[y0:y1, x0:x1, 1] = 0.0
                mat[y0:y1, x0:x1, 2] = 52.0
            elif tid in spec["sand"]:
                alb[y0:y1, x0:x1, :3] = s_tex
                alb[y0:y1, x0:x1, 3] = 255.0
                nrm[y0:y1, x0:x1] = s_nrm
                mat[y0:y1, x0:x1, 1] = 0.0
                mat[y0:y1, x0:x1, 2] = 30.0
            elif tid in spec["trans"]:
                patch = alb[y0:y1, x0:x1, :3]
                # Classify grass pixels vs non-grass path/sand pixels in original transition tile
                r_ch, g_ch, b_ch = patch[:, :, 0], patch[:, :, 1], patch[:, :, 2]
                is_g = (g_ch > r_ch + 6.0) & (g_ch > b_ch + 10.0)
                is_c = (np.abs(r_ch - b_ch) < 12.0) & (r_ch < 175.0) & (~is_g)
                if np.sum(is_g) < 16 and np.sum(is_c) < 16:
                    continue
                # Create lush organic grass tuft alpha edge along grass boundary
                dist_in = distance_transform_edt(is_g)
                dist_out = distance_transform_edt(~is_g)
                sdf = dist_in - dist_out + blade_noise * 2.8
                g_mask = np.clip(0.5 + sdf / 4.2, 0.0, 1.0)[:, :, None]

                if spec.get("trans_base") == "cobble" or (np.sum(is_c) > np.sum(~is_g) * 0.45 and s in (4, 5)):
                    base_tex, base_nrm, spec_v = c_tex, c_nrm, 50.0
                else:
                    base_tex, base_nrm, spec_v = s_tex, s_nrm, 30.0

                # Subtle dark ambient contact rim right under grass overhang onto stone/sand
                rim = np.exp(-np.maximum(0.0, -sdf) / 3.5) * (sdf < 0.5) * 0.14
                blended = g_tex * g_mask + base_tex * (1.0 - rim[:, :, None]) * (1.0 - g_mask)
                alb[y0:y1, x0:x1, :3] = np.clip(blended, 8.0, 248.0)
                alb[y0:y1, x0:x1, 3] = 255.0
                nrm[y0:y1, x0:x1] = g_nrm * g_mask + base_nrm * (1.0 - g_mask)
                nrm[y0:y1, x0:x1, 3] = 0.0
                mat[y0:y1, x0:x1, 1] = 0.0
                mat[y0:y1, x0:x1, 2] = 24.0 * g_mask[:, :, 0] + spec_v * (1.0 - g_mask[:, :, 0])

        Image.fromarray(np.clip(alb, 0, 255).astype(np.uint8), "RGBA").save(alb_p, optimize=True)
        Image.fromarray(np.clip(nrm, 0, 255).astype(np.uint8), "RGBA").save(nrm_p, optimize=True)
        Image.fromarray(np.clip(mat, 0, 255).astype(np.uint8), "RGBA").save(mat_p, optimize=True)
        print(f"Upgraded HD ground tiles in portchip_{s} ({len(all_tids)} tiles)")


if __name__ == "__main__":
    upgrade_all_port_grounds()
