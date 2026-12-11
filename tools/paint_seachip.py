"""paint_seachip.py — 海洋、陆地、山体与海岸线高清重绘合成工具

将 5 张手绘无缝地形母版纹理 (sea, grass, sand, snow, rock) 转换为 64x64 周期无缝瓦片，
按原 seachip_mat / seachip_nrm 掩码合成海面、草地、沙漠、雪原、岩石海岸及浅滩浪花，
保留原有的暗礁 (0x30)、冰山 (0x31)、漩涡 (0x32)、山峰立体轮廓 (0x34..0x3f)、金字塔 (0x71) 与港口图标 (0x74..0x7f)。
"""
import os
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, sobel

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEX_DIR = os.path.join(ROOT, "tools", "art_sources", "seachip_tex")
SHEETS_DIR = os.path.join(ROOT, "web", "assets", "art", "sheets")

TILE = 64
COLS = 16
ROWS = 8

# Protected foreground tiles
HAZARD_TILES = {0x30, 0x31, 0x32}
MOUNTAIN_TILES = set(range(0x34, 0x40))
PORT_TILES = set(range(0x74, 0x80))
KEEP_EXACT_TILES = {0x71}


def _make_periodic_64(src_path: str, down_size: int = 192) -> np.ndarray:
    """Load high-res texture, downsample for crisp 64x64 detail, and make C1-toroidal at 64x64."""
    im = Image.open(src_path).convert("RGB").resize((down_size, down_size), Image.Resampling.LANCZOS)
    arr = np.asarray(im, dtype=np.float32)
    a = arr[:TILE, :TILE]
    b = np.roll(a, shift=(TILE // 2, TILE // 2), axis=(0, 1))
    yy, xx = np.mgrid[0:TILE, 0:TILE].astype(np.float32)
    wx = np.sin(np.pi * xx / TILE) ** 2
    wy = np.sin(np.pi * yy / TILE) ** 2
    w = (wx * wy)[:, :, None]
    out = a * w + b * (1.0 - w)
    return np.clip(out, 0.0, 255.0)


def _norm_rgb_from_height(h_map: np.ndarray, strength: float) -> np.ndarray:
    """Compute tangent-space normal RGB (uint8) from a 2D height field."""
    # Use wrap mode for seamless 64x64 tiling
    gx = sobel(h_map.astype(np.float32), axis=1, mode="wrap") * (strength / 8.0)
    gy = sobel(h_map.astype(np.float32), axis=0, mode="wrap") * (strength / 8.0)
    nx = -gx
    ny = gy
    nz = np.ones_like(h_map, dtype=np.float32)
    n = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6
    rgb = np.empty((*h_map.shape, 3), dtype=np.uint8)
    rgb[:, :, 0] = np.clip(np.round((nx / n * 0.5 + 0.5) * 255.0), 0, 255).astype(np.uint8)
    rgb[:, :, 1] = np.clip(np.round((ny / n * 0.5 + 0.5) * 255.0), 0, 255).astype(np.uint8)
    rgb[:, :, 2] = np.clip(np.round((nz / n * 0.5 + 0.5) * 255.0), 0, 255).astype(np.uint8)
    return rgb


def _smoothstep(e0: float, e1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - e0) / max(1e-6, e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def main() -> None:
    p_alb = os.path.join(SHEETS_DIR, "seachip.png")
    p_nrm = os.path.join(SHEETS_DIR, "seachip_nrm.png")
    p_mat = os.path.join(SHEETS_DIR, "seachip_mat.png")

    orig_alb_p = os.path.join(TEX_DIR, "orig_seachip.png")
    orig_nrm_p = os.path.join(TEX_DIR, "orig_seachip_nrm.png")
    orig_mat_p = os.path.join(TEX_DIR, "orig_seachip_mat.png")

    orig_alb = np.array(Image.open(orig_alb_p if os.path.exists(orig_alb_p) else p_alb).convert("RGBA"), dtype=np.float32)
    orig_nrm = np.array(Image.open(orig_nrm_p if os.path.exists(orig_nrm_p) else p_nrm).convert("RGBA"), dtype=np.float32)
    orig_mat = np.array(Image.open(orig_mat_p if os.path.exists(orig_mat_p) else p_mat).convert("RGBA"), dtype=np.float32)

    # 1. Build 64x64 seamless biome tiles
    tex_sea_raw = _make_periodic_64(os.path.join(TEX_DIR, "sea.png"), down_size=192)
    # Keep open-sea tile low-frequency so 32px tiling never shows a grid; world-space waves come from shaders.ts
    tex_sea = np.clip(tex_sea_raw * 0.26 + np.array([16.0, 68.0, 146.0])[None, None, :] * 0.74, 0.0, 255.0)
    sea_lum = (0.299 * tex_sea[:, :, 0] + 0.587 * tex_sea[:, :, 1] + 0.114 * tex_sea[:, :, 2]) / 255.0

    tex_grass = _make_periodic_64(os.path.join(TEX_DIR, "grass.png"), down_size=192)
    tex_sand = _make_periodic_64(os.path.join(TEX_DIR, "sand.png"), down_size=192)
    tex_snow = _make_periodic_64(os.path.join(TEX_DIR, "snow.png"), down_size=192)
    tex_rock = _make_periodic_64(os.path.join(TEX_DIR, "rock.png"), down_size=192)

    # 2. Precompute per-biome seamless normals
    def lum(t: np.ndarray) -> np.ndarray:
        return (0.299 * t[:, :, 0] + 0.587 * t[:, :, 1] + 0.114 * t[:, :, 2]) / 255.0

    nrm_sea = _norm_rgb_from_height(gaussian_filter(sea_lum, sigma=1.1, mode="wrap"), strength=0.7).astype(np.float32)
    nrm_grass = _norm_rgb_from_height(gaussian_filter(lum(tex_grass), sigma=0.7, mode="wrap"), strength=1.2).astype(np.float32)
    nrm_sand = _norm_rgb_from_height(gaussian_filter(lum(tex_sand), sigma=0.8, mode="wrap"), strength=1.5).astype(np.float32)
    nrm_snow = _norm_rgb_from_height(gaussian_filter(lum(tex_snow), sigma=0.9, mode="wrap"), strength=1.1).astype(np.float32)
    nrm_rock = _norm_rgb_from_height(gaussian_filter(lum(tex_rock), sigma=0.6, mode="wrap"), strength=2.4).astype(np.float32)

    out_alb = orig_alb.copy()
    out_nrm = orig_nrm.copy()
    out_mat = orig_mat.copy()

    for tid in range(ROWS * COLS):
        if tid in KEEP_EXACT_TILES:
            continue
        r, c = tid // COLS, tid % COLS
        y0, x0 = r * TILE, c * TILE
        a = orig_alb[y0:y0 + TILE, x0:x0 + TILE]
        n = orig_nrm[y0:y0 + TILE, x0:x0 + TILE]
        m = orig_mat[y0:y0 + TILE, x0:x0 + TILE]

        if tid in HAZARD_TILES:
            # Keep reef / iceberg / vortex foregrounds crisp, replace flat sea around them
            w_sea = _smoothstep(0.82, 0.99, m[:, :, 0] / 255.0)[:, :, None]
            out_alb[y0:y0 + TILE, x0:x0 + TILE, :3] = a[:, :, :3] * (1.0 - w_sea) + tex_sea * w_sea
            out_nrm[y0:y0 + TILE, x0:x0 + TILE, :3] = n[:, :, :3] * (1.0 - w_sea) + nrm_sea * w_sea
            continue

        if tid in PORT_TILES:
            # Replace flat dark-green ground (nrm_a <= 38) around port/village buildings with seamless grass
            is_struct = _smoothstep(36.5, 42.0, gaussian_filter(n[:, :, 3], sigma=0.8, mode="nearest"))
            # Also preserve sandy/paved courtyards (non-green pixels) even if low elevation
            not_green = _smoothstep(0.0, 12.0, a[:, :, 0] - a[:, :, 1] + 6.0)
            fg = np.clip(np.maximum(is_struct, not_green), 0.0, 1.0)[:, :, None]
            out_alb[y0:y0 + TILE, x0:x0 + TILE, :3] = tex_grass * (1.0 - fg) + a[:, :, :3] * fg
            out_nrm[y0:y0 + TILE, x0:x0 + TILE, :3] = nrm_grass * (1.0 - fg) + n[:, :, :3] * fg
            continue

        if tid in MOUNTAIN_TILES:
            # Always use seamless grass for mountain perimeter so zero square boxes appear on land!
            elev_smooth = gaussian_filter(n[:, :, 3], sigma=1.1, mode="nearest")
            is_peak = _smoothstep(40.0, 62.0, elev_smooth)[:, :, None]
            # Add subtle rock/snow micro-detail to the sculpted mountain peaks
            is_snow_peak = ((a[:, :, 0] > 150) & (a[:, :, 2] > 150)).astype(np.float32)[:, :, None]
            peak_detail = tex_rock * (1.0 - is_snow_peak) + tex_snow * is_snow_peak
            peak_col = a[:, :, :3] * 0.72 + peak_detail * 0.28
            out_alb[y0:y0 + TILE, x0:x0 + TILE, :3] = tex_grass * (1.0 - is_peak) + peak_col * is_peak
            out_nrm[y0:y0 + TILE, x0:x0 + TILE, :3] = nrm_grass * (1.0 - is_peak) + n[:, :, :3] * is_peak
            continue

        # Standard sea / land / coast tiles
        w_orig = m[:, :, 0] / 255.0
        # Smooth out 4x4 nearest-neighbor pixel staircases along 16x16 upscaled coastlines
        w_smooth = gaussian_filter(w_orig, sigma=1.55, mode="nearest")
        w_water = _smoothstep(0.36, 0.64, w_smooth)

        # Classify land biome using pure-land pixels (avoid coastal mat_b dropoff!)
        mat_b = m[:, :, 2]
        ar, ag, ab = a[:, :, 0], a[:, :, 1], a[:, :, 2]
        pure_land = w_orig < 0.25
        snow_ratio = float(((mat_b >= 175.0) & pure_land).sum()) / max(1.0, float(pure_land.sum()))
        sand_ratio = float((((mat_b >= 135.0) & (mat_b < 175.0)) & pure_land).sum()) / max(1.0, float(pure_land.sum()))
        rock_ratio = float((((ar > ag - 5.0) & (ar > 95.0) & (ab > 65.0) & (mat_b < 135.0)) & pure_land).sum()) / max(1.0, float(pure_land.sum()))

        if snow_ratio > 0.4:
            is_snow = np.ones((TILE, TILE), dtype=np.float32)
            is_sand = np.zeros((TILE, TILE), dtype=np.float32)
            is_rock = np.zeros((TILE, TILE), dtype=np.float32)
        elif sand_ratio > 0.4:
            is_snow = np.zeros((TILE, TILE), dtype=np.float32)
            is_sand = np.ones((TILE, TILE), dtype=np.float32)
            is_rock = np.zeros((TILE, TILE), dtype=np.float32)
        elif rock_ratio > 0.35:
            is_snow = np.zeros((TILE, TILE), dtype=np.float32)
            is_sand = np.zeros((TILE, TILE), dtype=np.float32)
            is_rock = _smoothstep(0.3, 0.7, gaussian_filter(((ar > ag - 5.0) & (ar > 90.0) & (ab > 60.0)).astype(np.float32), sigma=2.0, mode="nearest"))
        else:
            is_snow = _smoothstep(172.0, 195.0, gaussian_filter(mat_b, sigma=1.8, mode="nearest"))
            is_sand = _smoothstep(132.0, 155.0, gaussian_filter(mat_b, sigma=1.8, mode="nearest")) * (1.0 - is_snow)
            is_rock = np.zeros((TILE, TILE), dtype=np.float32)

        w_sum = np.maximum(1e-4, is_snow + is_sand + is_rock)
        # Remainder is grass
        land_norm = np.maximum(1.0, w_sum)
        f_snow = is_snow / land_norm
        f_sand = is_sand / land_norm
        f_rock = is_rock / land_norm
        f_grass = np.clip(1.0 - f_snow - f_sand - f_rock, 0.0, 1.0)

        land_col = (
            tex_grass * f_grass[:, :, None]
            + tex_sand * f_sand[:, :, None]
            + tex_snow * f_snow[:, :, None]
            + tex_rock * f_rock[:, :, None]
        )
        land_nrm = (
            nrm_grass * f_grass[:, :, None]
            + nrm_sand * f_sand[:, :, None]
            + nrm_snow * f_snow[:, :, None]
            + nrm_rock * f_rock[:, :, None]
        )

        # Shallow turquoise tint + crisp sea-foam surf along coastline
        shallow = np.exp(-((w_water - 0.74) / 0.20) ** 2) * 0.34
        sea_col = tex_sea * (1.0 - shallow[:, :, None]) + np.array([48.0, 154.0, 188.0])[None, None, :] * shallow[:, :, None]
        foam = np.exp(-((w_water - 0.50) / 0.10) ** 2) * 0.42
        blended = land_col * (1.0 - w_water[:, :, None]) + sea_col * w_water[:, :, None]
        blended = blended * (1.0 - foam[:, :, None]) + np.array([232.0, 246.0, 255.0])[None, None, :] * foam[:, :, None]

        # Flatten water normal slightly near shore foam
        sea_nrm_mix = nrm_sea * _smoothstep(0.45, 0.90, w_water)[:, :, None] + np.array([128.0, 128.0, 255.0])[None, None, :] * (1.0 - _smoothstep(0.45, 0.90, w_water)[:, :, None])
        blended_nrm = land_nrm * (1.0 - w_water[:, :, None]) + sea_nrm_mix * w_water[:, :, None]

        out_alb[y0:y0 + TILE, x0:x0 + TILE, :3] = np.clip(blended, 0.0, 255.0)
        out_nrm[y0:y0 + TILE, x0:x0 + TILE, :3] = np.clip(blended_nrm, 0.0, 255.0)
        out_mat[y0:y0 + TILE, x0:x0 + TILE, 0] = np.clip(np.round(w_water * 255.0), 0.0, 255.0)

    Image.fromarray(np.clip(out_alb, 0, 255).astype(np.uint8), mode="RGBA").save(p_alb, optimize=True)
    Image.fromarray(np.clip(out_nrm, 0, 255).astype(np.uint8), mode="RGBA").save(p_nrm, optimize=True)
    Image.fromarray(np.clip(out_mat, 0, 255).astype(np.uint8), mode="RGBA").save(p_mat, optimize=True)
    print(f"[paint_seachip] Updated {p_alb}, {p_nrm}, {p_mat}")


if __name__ == "__main__":
    main()
