"""Convert generated HD art plates into deterministic PNG assets under uw2_remake/tools/hd_assets/.

Handles chroma/flood-fill matting, magenta color-spill decontamination, premultiplied
LANCZOS downsampling, Player vs Rival ship recoloring, and seamless perimeter blending.
"""

from __future__ import annotations

import glob
import os
from collections import deque

import numpy as np
from PIL import Image
from scipy.ndimage import binary_dilation, gaussian_filter, label

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS_DIR = os.path.join(ROOT, "tools", "hd_assets")
BRAIN_DIR = r"C:\Users\shouh\.gemini\antigravity\brain\a279accc-70f5-4494-a866-7d5d16cefa01"


def _latest_match(pattern: str) -> str:
    hits = sorted(glob.glob(os.path.join(BRAIN_DIR, pattern)), key=os.path.getmtime)
    if not hits:
        raise FileNotFoundError(f"Missing generated plate matching: {pattern}")
    return hits[-1]


def _flood_mask_from_corners(arr_rgb: np.ndarray, dist_thresh: float) -> np.ndarray:
    """Flood-fill background connected to outer edges whose color matches corners."""
    h, w, _ = arr_rgb.shape
    samples = np.array([
        arr_rgb[2, 2], arr_rgb[2, w - 3], arr_rgb[h - 3, 2], arr_rgb[h - 3, w - 3]
    ], dtype=np.float32)
    ref = np.median(samples, axis=0)
    d = np.linalg.norm(arr_rgb.astype(np.float32) - ref[None, None, :], axis=2)
    cand = d <= dist_thresh

    bg = np.zeros((h, w), dtype=bool)
    q: deque[tuple[int, int]] = deque()
    for y in range(h):
        for x in (0, w - 1):
            if cand[y, x] and not bg[y, x]:
                bg[y, x] = True
                q.append((y, x))
    for x in range(w):
        for y in (0, h - 1):
            if cand[y, x] and not bg[y, x]:
                bg[y, x] = True
                q.append((y, x))
    while q:
        cy, cx = q.popleft()
        for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
            if 0 <= ny < h and 0 <= nx < w and not bg[ny, nx] and cand[ny, nx]:
                bg[ny, nx] = True
                q.append((ny, nx))
    return bg, ref


def _matte_port_town(src_path: str, out_path: str, size: int = 256) -> None:
    """Matte miniature coastal port town cleanly off moss-green backdrop onto centered ~90% diamond island skirt."""
    arr = np.array(Image.open(src_path).convert("RGB"), dtype=np.float32)
    bg_hard, ref = _flood_mask_from_corners(arr, dist_thresh=34.0)
    fg = (~bg_hard).astype(np.float32)
    alpha = gaussian_filter(fg, sigma=4.5)
    alpha = np.clip((alpha - 0.14) / 0.72, 0.0, 1.0)

    # Decontaminate green backdrop spill on soft foliage perimeter
    rgb = arr.copy()
    fringe = (alpha > 0.02) & (alpha < 0.96)
    g_excess = np.maximum(0.0, rgb[:, :, 1] - np.maximum(rgb[:, :, 0], rgb[:, :, 2]))
    rgb[:, :, 1] = np.where(fringe, rgb[:, :, 1] - g_excess * 0.72, rgb[:, :, 1])
    a_safe = np.maximum(alpha[:, :, None], 0.16)
    rgb_unmix = np.clip((rgb - (1.0 - alpha[:, :, None]) * ref[None, None, :]) / a_safe, 0.0, 255.0)
    rgb = np.where(fringe[:, :, None], rgb_unmix, rgb)

    ys, xs = np.where(alpha > 0.25)
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    x0, x1 = int(xs.min()), int(xs.max()) + 1
    rgba_crop = np.dstack([rgb, alpha * 255.0]).astype(np.uint8)[y0:y1, x0:x1]
    im_crop = Image.fromarray(rgba_crop, mode="RGBA")
    # 留出外围 ~11% 草地过渡环，使孤岛海岸 SDF 能够平滑磨圆而不切到灯塔尖顶与椰树
    target_span = int(size * 0.89)
    cw, ch = im_crop.size
    sc = min(target_span / cw, target_span / ch)
    nw, nh = max(1, int(round(cw * sc))), max(1, int(round(ch * sc)))
    im_resized = im_crop.resize((nw, nh), Image.Resampling.LANCZOS)

    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    canvas.paste(im_resized, ((size - nw) // 2, (size - nh) // 2), im_resized)
    canvas.save(out_path, optimize=True)


def _matte_village(src_path: str, out_path: str, size: int = 256) -> None:
    arr = np.array(Image.open(src_path).convert("RGB"), dtype=np.float32)
    bg_hard, _ = _flood_mask_from_corners(arr, dist_thresh=30.0)
    # Feather foreground cottages & sandy footpaths cleanly into transparent alpha outside
    fg = (~bg_hard).astype(np.float32)
    # Ensure corners/outer 10px stay clear for zero tile-edge seams
    h, w = fg.shape
    fg[:int(h * 0.03), :] = 0.0
    fg[-int(h * 0.03):, :] = 0.0
    fg[:, :int(w * 0.03)] = 0.0
    fg[:, -int(w * 0.03):] = 0.0
    alpha = gaussian_filter(fg, sigma=6.0)
    alpha = np.clip((alpha - 0.12) / 0.72, 0.0, 1.0)
    rgba = np.dstack([arr, alpha * 255.0]).astype(np.uint8)
    Image.fromarray(rgba, mode="RGBA").resize((size, size), Image.Resampling.LANCZOS).save(out_path, optimize=True)


def _matte_radial_tile(src_path: str, out_path: str, bg_dist_thresh: float, size: int = 128) -> None:
    """Save 1:1 landmark tile (Sphinx/Iceberg/Reef) keeping RGB plus clean exterior foreground alpha."""
    arr = np.array(Image.open(src_path).convert("RGB"), dtype=np.float32)
    bg_hard, _ = _flood_mask_from_corners(arr, dist_thresh=bg_dist_thresh)
    alpha = gaussian_filter((~bg_hard).astype(np.float32), sigma=5.0)
    alpha = np.clip((alpha - 0.15) / 0.70, 0.0, 1.0)
    rgba = np.dstack([arr, alpha * 255.0]).astype(np.uint8)
    Image.fromarray(rgba, mode="RGBA").resize((size, size), Image.Resampling.LANCZOS).save(out_path, optimize=True)


def _key_magenta_ship(crop_rgb: np.ndarray) -> np.ndarray:
    """Remove #FF00FF magenta background cleanly with mathematical color decontamination."""
    r, g, b = crop_rgb[:, :, 0], crop_rgb[:, :, 1], crop_rgb[:, :, 2]
    m_dom = np.maximum(0.0, np.minimum(r, b) - g)
    alpha = np.clip(1.0 - (m_dom - 14.0) / 185.0, 0.0, 1.0)
    # Remove any isolated tiny magenta specks cleanly
    bg_sub = np.clip((1.0 - alpha) * 255.0, 0.0, np.maximum(0.0, np.minimum(r, b) - g * 0.82))
    a_safe = np.maximum(alpha, 0.14)
    r_c = np.clip((r - bg_sub) / a_safe, 0.0, 255.0)
    g_c = np.clip(g / a_safe, 0.0, 255.0)
    b_c = np.clip((b - bg_sub) / a_safe, 0.0, 255.0)

    # Extra purple-fringe suppression where R & B both beat G only near semi-transparent edges
    fringe = (alpha > 0.01) & (alpha < 0.96)
    purple = np.maximum(0.0, np.minimum(r_c - g_c, b_c - g_c))
    r_c = np.where(fringe, r_c - purple * 0.90, r_c)
    b_c = np.where(fringe, b_c - purple * 0.92, b_c)

    out = np.dstack([r_c, g_c, b_c, alpha * 255.0])
    return np.clip(out, 0, 255).astype(np.uint8)


def _split_three_ships(plate_path: str) -> list[Image.Image]:
    """Segment 3 side-by-side ships cleanly using magenta column gaps and return [stern, east, bow] RGBA."""
    arr = np.array(Image.open(plate_path).convert("RGB"), dtype=np.float32)
    r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]
    is_fg = (np.minimum(r, b) - g) < 55.0
    col_has = np.sum(is_fg, axis=0) > 4

    spans: list[tuple[int, int]] = []
    in_seg = False
    s0 = 0
    for x in range(arr.shape[1]):
        if col_has[x] and not in_seg:
            s0 = x
            in_seg = True
        elif not col_has[x] and in_seg:
            if x - s0 > 30:
                spans.append((s0, x))
            in_seg = False
    if in_seg and arr.shape[1] - s0 > 30:
        spans.append((s0, arr.shape[1]))

    if len(spans) != 3:
        # Fallback merge closest gaps or exact thirds if tiny fragments exist
        if len(spans) > 3:
            spans = sorted(spans, key=lambda ab: ab[1] - ab[0], reverse=True)[:3]
            spans.sort()
        else:
            w = arr.shape[1]
            spans = [(0, w // 3), (w // 3, 2 * w // 3), (2 * w // 3, w)]

    views: list[Image.Image] = []
    for x0, x1 in spans:
        sub_fg = is_fg[:, x0:x1]
        ys = np.where(np.any(sub_fg, axis=1))[0]
        y0 = max(0, int(ys.min()) - 4)
        y1 = min(arr.shape[0], int(ys.max()) + 5)
        xa, xb = max(0, x0 - 4), min(arr.shape[1], x1 + 4)
        rgba = _key_magenta_ship(arr[y0:y1, xa:xb])
        # Keep only the main ship connected component (drops tiny stray tips from neighboring ship column)
        lbl, n_lbl = label(rgba[:, :, 3] > 28)
        if n_lbl > 1:
            sizes = np.bincount(lbl.ravel())
            sizes[0] = 0
            max_sz = int(sizes.max())
            keep_ids = np.where(sizes >= max_sz * 0.08)[0]
            keep_mask = np.isin(lbl, keep_ids)
            rgba[~keep_mask, 3] = 0
        views.append(Image.fromarray(rgba, mode="RGBA"))
    return views


def _fit_ship_cell(im: Image.Image, target_h: int = 114, waterline_y: int = 120) -> Image.Image:
    """Premultiplied LANCZOS resize centered horizontally with keel aligned to waterline_y."""
    arr = np.array(im, dtype=np.float32)
    a = arr[:, :, 3:4] / 255.0
    premul = np.concatenate([arr[:, :, :3] * a, arr[:, :, 3:4]], axis=2)
    cw, ch = im.size
    sc = min(118.0 / cw, float(target_h) / ch)
    nw, nh = max(1, int(round(cw * sc))), max(1, int(round(ch * sc)))

    # Resize each channel in float for crisp premultiplied resampling
    chans = []
    for k in range(4):
        c_im = Image.fromarray(np.clip(premul[:, :, k], 0, 255).astype(np.uint8), mode="L")
        chans.append(np.array(c_im.resize((nw, nh), Image.Resampling.LANCZOS), dtype=np.float32))
    out_pm = np.stack(chans, axis=2)
    a_r = np.maximum(out_pm[:, :, 3:4] / 255.0, 1e-4)
    rgb_r = np.where(out_pm[:, :, 3:4] > 1.0, np.clip(out_pm[:, :, :3] / a_r, 0.0, 255.0), 0.0)
    rgba_r = np.dstack([rgb_r, np.clip(out_pm[:, :, 3], 0.0, 255.0)]).astype(np.uint8)
    ship_128 = Image.fromarray(rgba_r, mode="RGBA")

    cell = Image.new("RGBA", (128, 128), (0, 0, 0, 0))
    px = (128 - nw) // 2
    py = max(2, waterline_y - nh)
    cell.paste(ship_128, (px, py), ship_128)
    return cell


def _recolor_ai_ship(im: Image.Image) -> Image.Image:
    """Tint Player ivory-sail/red-pennant ship into Rival warm-parchment/emerald-pennant palette."""
    arr = np.array(im, dtype=np.float32)
    h, w, _ = arr.shape
    yy = np.mgrid[0:h, 0:w][0].astype(np.float32) / h
    r, g, b, a = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2], arr[:, :, 3]
    mx = np.maximum(r, np.maximum(g, b))
    mn = np.minimum(r, np.minimum(g, b))
    sat = (mx - mn) / np.maximum(mx, 1.0)
    lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255.0

    # Shift ONLY upper masthead red flags -> emerald green (never touch lower wooden oak hull)
    is_red_flag = (yy < 0.46) & (r > 135.0) & (r > g * 1.75) & (r > b * 1.75) & (sat > 0.48)
    # Remove any small warm brown bleed on lateen sail yards by restricting green shift tightly
    r_new = np.where(is_red_flag, g * 0.68 + 20.0, r)
    g_new = np.where(is_red_flag, np.clip(r * 0.84 + 18.0, 0, 255), g)
    b_new = np.where(is_red_flag, b * 0.88 + 42.0, b)

    # Smooth continuous sail-cloth parchment tint (covers both warm cream & cool slate shadow folds)
    sail_w = np.clip((lum - 0.34) / 0.24, 0.0, 1.0) * np.clip((0.42 - sat) / 0.16, 0.0, 1.0) * (~is_red_flag) * (a > 15.0)
    target_r = np.clip(r_new * 0.96 + 10.0, 0, 255)
    target_g = np.clip(g_new * 0.83, 0, 255)
    target_b = np.clip(b_new * 0.62, 0, 255)
    r_new = r_new * (1.0 - sail_w) + target_r * sail_w
    g_new = g_new * (1.0 - sail_w) + target_g * sail_w
    b_new = b_new * (1.0 - sail_w) + target_b * sail_w

    # Slightly darker teak tint on AI hull wood so silhouette contrast differs further from Player oak
    is_hull = (yy >= 0.55) & (a > 20.0) & (sail_w < 0.25)
    r_new = np.where(is_hull, r_new * 0.84, r_new)
    g_new = np.where(is_hull, g_new * 0.90, g_new)
    b_new = np.where(is_hull, b_new * 0.88, b_new)

    out = np.stack([r_new, g_new, b_new, a], axis=2)
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), mode="RGBA")


def main() -> None:
    os.makedirs(ASSETS_DIR, exist_ok=True)
    _matte_port_town(_latest_match("hd_gen_port_eu_1795722283763.jpg"), os.path.join(ASSETS_DIR, "crest_eu.png"), size=256)
    _matte_port_town(_latest_match("hd_gen_port_is_*.jpg"), os.path.join(ASSETS_DIR, "crest_is.png"), size=256)
    _matte_village(_latest_match("hd_gen_village_*.jpg"), os.path.join(ASSETS_DIR, "village_2x2.png"), size=256)
    _matte_radial_tile(_latest_match("hd_gen_sphinx_v3_*.jpg"), os.path.join(ASSETS_DIR, "sphinx_0x71.png"), bg_dist_thresh=15.0, size=128)
    _matte_radial_tile(_latest_match("hd_gen_iceberg_*.jpg"), os.path.join(ASSETS_DIR, "iceberg_0x31.png"), bg_dist_thresh=38.0, size=128)
    if glob.glob(os.path.join(BRAIN_DIR, "hd_gen_reef*.jpg")):
        _matte_radial_tile(_latest_match("hd_gen_reef*.jpg"), os.path.join(ASSETS_DIR, "reef_0x30.png"), bg_dist_thresh=38.0, size=128)

    # Ships: save clean canonical 128x128 frames for Bold Q-scale Caravel (small) & Carrack (large)
    # Note: hd_gen_caravel_bold_1795722298230 center view faces left, flip so east points right
    caravel_views = _split_three_ships(_latest_match("hd_gen_caravel_bold_1795722298230.jpg"))
    caravel_views[1] = caravel_views[1].transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    carrack_views = _split_three_ships(_latest_match("hd_gen_carrack_bold_*.jpg"))
    names = ("stern", "east", "bow")
    for cls_name, views, th, wl in (("caravel", caravel_views, 114, 120), ("carrack", carrack_views, 118, 121)):
        for dname, view in zip(names, views):
            cell_pl = _fit_ship_cell(view, target_h=th, waterline_y=wl)
            cell_pl.save(os.path.join(ASSETS_DIR, f"ship_{cls_name}_{dname}_pl.png"), optimize=True)
            _recolor_ai_ship(cell_pl).save(os.path.join(ASSETS_DIR, f"ship_{cls_name}_{dname}_ai.png"), optimize=True)
    print("Prepared HD assets cleanly in:", ASSETS_DIR)


if __name__ == "__main__":
    main()
