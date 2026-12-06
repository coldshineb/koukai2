"""paint_hd_portraits.py — 生成大航海时代 II & 外传全角色复刻高清头像与海盗/航海士拼合部件图集

输出目录 (保留原版 64×80 像素头像不动，供环境设置「角色头像」开关即时切换)：
  - web/assets/art/hd/portraits/named/portrait_000..127.png    (128 张, 256×320)
  - web/assets/art/gaiden/hd/portraits/portrait_122, 128..156.png (30 张, 256×320)
  - web/assets/art/hd/portraits/parts/part_a..e.png            (5 张 4× 拼合图集，7 文化行全覆盖)

母版目录：
  - tools/hd_assets/portraits_raw/*.jpg : 手绘水彩细墨线重绘 2×2 / 3×3 母版图
  - tools/hd_assets/portraits_refs/*.png: 待补齐手绘母版的标准 3×3 参考图；补入对应 jpg 至 portraits_raw 后重跑本脚本即可一键无损升级。
"""
import os
from collections import deque
import numpy as np
from PIL import Image
from scipy.ndimage import (
    binary_closing,
    binary_dilation,
    binary_erosion,
    binary_fill_holes,
    distance_transform_edt,
    gaussian_filter,
    sobel,
)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ART = os.path.join(ROOT, "web", "assets", "art")
RAW_DIR = os.path.join(ROOT, "tools", "hd_assets", "portraits_raw")

UW2_ORIG_NAMED = os.path.join(ART, "portraits", "named")
UW2_ORIG_PARTS = os.path.join(ART, "portraits", "parts")
GAIDEN_ORIG_NAMED = os.path.join(ART, "gaiden", "portraits")

UW2_HD_NAMED = os.path.join(ART, "hd", "portraits", "named")
UW2_HD_PARTS = os.path.join(ART, "hd", "portraits", "parts")
GAIDEN_HD_NAMED = os.path.join(ART, "gaiden", "hd", "portraits")

# KOEI 3-plane 8-color DAY_PAL exact RGB table
EGA_RGB = np.array([
    [0, 0, 0],        # 0 black / ink
    [0, 65, 210],     # 1 cobalt blue
    [210, 65, 0],     # 2 brick sienna
    [210, 97, 162],   # 3 rose magenta
    [0, 162, 97],     # 4 emerald green
    [0, 162, 243],    # 5 sky cyan
    [243, 162, 97],   # 6 warm skin apricot
    [243, 227, 210],  # 7 warm highlight cream
], dtype=np.float32)

# Harmonized Neo-Classical Watercolor pigment mapping (matches hand-painted plates)
PAINT_RGB = np.array([
    [26, 18, 18],     # 0 espresso shadow
    [42, 82, 148],    # 1 muted ultramarine
    [156, 72, 36],    # 2 warm burnt sienna
    [194, 118, 120],  # 3 soft dusty rose (eliminates neon magenta skin shadow)
    [54, 122, 94],    # 4 sage forest teal
    [88, 154, 192],   # 5 watercolor cerulean
    [234, 182, 138],  # 6 natural warm apricot skin
    [248, 238, 222],  # 7 parchment ivory highlight
], dtype=np.float32)

PART_SPECS = {
    "a": (33, 0, 8),
    "b": (47, 33, 8),
    "c": (18, 21, 8),
    "d": (24, 29, 4),
    "e": (19, 45, 8),
}


# ---------------------------------------------------------------------------
# 1. Grid Auto-Detection & Clean Frame Cropping for Hand-Painted Plates
# ---------------------------------------------------------------------------
def _find_intervals(mask: np.ndarray, min_len: int = 80) -> list[tuple[int, int]]:
    res: list[tuple[int, int]] = []
    start = None
    for i, m in enumerate(mask):
        if m and start is None:
            start = i
        elif not m and start is not None:
            if i - start >= min_len:
                res.append((start, i))
            start = None
    if start is not None and len(mask) - start >= min_len:
        res.append((start, len(mask)))
    return res


def _trim_cell_frame(cell: Image.Image) -> Image.Image:
    """Trim any residual dark border line or pale paper hairline around a cropped cell."""
    arr = np.array(cell.convert("RGB"), dtype=np.float32)
    h, w, _ = arr.shape
    luma = 0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]
    sat = arr.max(axis=2) - arr.min(axis=2)

    def is_frame_line(lum_1d: np.ndarray, sat_1d: np.ndarray) -> bool:
        mean_l = float(lum_1d.mean())
        std_l = float(lum_1d.std())
        mean_s = float(sat_1d.mean())
        # Solid dark frame border OR flat cream/white hairline border
        if mean_l < 42.0 and std_l < 32.0:
            return True
        if mean_l > 224.0 and std_l < 24.0 and mean_s < 24.0:
            return True
        return False

    top, bot, left, right = 0, h, 0, w
    max_trim = 14
    while top < max_trim and is_frame_line(luma[top, left:right], sat[top, left:right]):
        top += 1
    while h - bot < max_trim and is_frame_line(luma[bot - 1, left:right], sat[bot - 1, left:right]):
        bot -= 1
    while left < max_trim and is_frame_line(luma[top:bot, left], sat[top:bot, left]):
        left += 1
    while w - right < max_trim and is_frame_line(luma[top:bot, right - 1], sat[top:bot, right - 1]):
        right -= 1

    # Add 2px JPEG-ringing safety inset
    top = min(top + 2, h // 4)
    bot = max(bot - 2, (3 * h) // 4)
    left = min(left + 2, w // 4)
    right = max(right - 2, (3 * w) // 4)
    return cell.crop((left, top, right, bot))


def slice_grid_plate(plate_path: str, rows: int, cols: int) -> list[Image.Image]:
    """Auto-slice a rows×cols painted grid plate (handles both dark and cream/paper gutters)."""
    im = Image.open(plate_path).convert("RGB")
    arr = np.array(im, dtype=np.float32)
    h, w, _ = arr.shape
    luma = 0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]
    sat = arr.max(axis=2) - arr.min(axis=2)

    row_luma = luma.mean(axis=1)
    col_luma = luma.mean(axis=0)
    row_sat = sat.mean(axis=1)
    col_sat = sat.mean(axis=0)

    # First try standard dark gutter detection
    min_h = h // (rows * 2)
    min_w = w // (cols * 2)
    ys = _find_intervals(row_luma > 34.0, min_len=min_h)
    xs = _find_intervals(col_luma > 34.0, min_len=min_w)

    # Fallback for cream/paper gutters with thin dark borders (e.g. named_batch_04.jpg)
    if len(ys) != rows or len(xs) != cols:
        row_is_gutter = (row_luma < 45.0) | ((row_luma > 226.0) & (row_sat < 22.0))
        col_is_gutter = (col_luma < 45.0) | ((col_luma > 226.0) & (col_sat < 22.0))
        ys = _find_intervals(~row_is_gutter, min_len=min_h)
        xs = _find_intervals(~col_is_gutter, min_len=min_w)

    # Secondary fallback: uniform grid subdivision if subtle borders
    if len(ys) != rows or len(xs) != cols:
        print(f"  [warn] fallback equal grid split for {os.path.basename(plate_path)}: ys={ys}, xs={xs}")
        ys = [(int(r * h / rows), int((r + 1) * h / rows)) for r in range(rows)]
        xs = [(int(c * w / cols), int((c + 1) * w / cols)) for c in range(cols)]

    cells: list[Image.Image] = []
    for r in range(rows):
        y0, y1 = ys[r]
        for c in range(cols):
            x0, x1 = xs[c]
            cropped = _trim_cell_frame(im.crop((x0, y0, x1, y1)))
            cells.append(cropped.resize((256, 320), Image.Resampling.LANCZOS))
    return cells


# ---------------------------------------------------------------------------
# 2. V3 Studio-Watercolor & Chestnut-Ink Fallback Remaster (for un-repainted IDs)
# ---------------------------------------------------------------------------
def _rgb_to_idx(rgb: np.ndarray) -> np.ndarray:
    d = np.abs(rgb[:, :, None, :3].astype(np.float32) - EGA_RGB[None, None, :, :]).sum(axis=3)
    return np.argmin(d, axis=2).astype(np.uint8)


def _epx_2x(rgba: np.ndarray) -> np.ndarray:
    p = np.pad(rgba, ((1, 1), (1, 1), (0, 0)), mode="edge")

    def eq(a, b):
        return (np.sum(np.abs(a[:, :, :3] - b[:, :, :3]), axis=2) < 34.0) & ((a[:, :, 3] > 64) == (b[:, :, 3] > 64))

    C = p[1:-1, 1:-1]
    A = p[0:-2, 1:-1]
    B = p[1:-1, 2:]
    D = p[2:, 1:-1]
    L = p[1:-1, 0:-2]
    out = np.zeros((rgba.shape[0] * 2, rgba.shape[1] * 2, rgba.shape[2]), dtype=np.float32)
    out[0::2, 0::2] = np.where((eq(L, A) & ~eq(L, B) & ~eq(A, D))[:, :, None], L, C)
    out[0::2, 1::2] = np.where((eq(A, B) & ~eq(A, D) & ~eq(L, B))[:, :, None], B, C)
    out[1::2, 0::2] = np.where((eq(L, D) & ~eq(L, B) & ~eq(A, D))[:, :, None], L, C)
    out[1::2, 1::2] = np.where((eq(D, B) & ~eq(A, D) & ~eq(L, B))[:, :, None], D, C)
    return out


def _detect_background_1x(idx: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Flood-fill background from upper corners/side borders using corner pattern signature."""
    h, w = idx.shape
    # Sample top-left & top-right 7×8 corners
    tl = idx[:8, :7].ravel()
    tr = idx[:8, w - 7 :].ravel()
    # Pick whichever corner(s) have periodic weave / non-skin pattern
    corners = np.concatenate([tl, tr])
    vals, cnts = np.unique(corners, return_counts=True)
    total = float(len(corners))
    bg_cols = {int(v) for v, c in zip(vals, cnts) if c >= max(3, int(total * 0.06))}
    if not bg_cols:
        bg_cols = {int(vals[np.argmax(cnts)])}

    # Precompute neighbor stats to prevent flood-fill from leaking through solid dark hair or skin cheeks
    pad = np.pad(idx, 1, mode="edge")
    n4 = [pad[0:h, 1 : w + 1], pad[2 : h + 2, 1 : w + 1], pad[1 : h + 1, 0:w], pad[1 : h + 1, 2 : w + 2]]
    d4 = [pad[0:h, 0:w], pad[0:h, 2 : w + 2], pad[2 : h + 2, 0:w], pad[2 : h + 2, 2 : w + 2]]
    n8 = n4 + d4
    n8_0 = sum((nb == 0).astype(np.int32) for nb in n8)
    touch_skin = sum(((nb == 6) | (nb == 7)).astype(np.int32) for nb in n4)

    # Strict texture consistency: if background weave mixes skin/white (6 or 7) with non-skin colors (e.g. 4/1/5/2/3/0),
    # a skin/white pixel is ONLY eligible as background if it is directly adjacent to a non-skin background partner!
    non_skin_bg = bg_cols - {6, 7}
    can_be_bg = np.isin(idx, list(bg_cols))
    if non_skin_bg and ((6 in bg_cols) or (7 in bg_cols)):
        adj_non_skin_bg = sum(np.isin(nb, list(non_skin_bg)).astype(np.int32) for nb in n4)
        is_skin_or_white = (idx == 6) | (idx == 7)
        can_be_bg &= (~is_skin_or_white) | (adj_non_skin_bg >= 1)
    # Also if background is multi-color weave (len >= 2), reject solid uniform patches of foreground colors (e.g. solid turbans/collars)
    if len(bg_cols) >= 2:
        diff_n4 = sum((nb != idx).astype(np.int32) for nb in n4)
        # In any 2-color checkerboard/stripe/dot background, at least 1 orthogonal or diagonal neighbor differs within 3x3
        diff_n8 = sum((nb != idx).astype(np.int32) for nb in n8)
        can_be_bg &= (diff_n8 >= 1)
    if 0 in bg_cols:
        solid_black = (idx == 0) & (n8_0 >= 6)
        skin_outline = (idx == 0) & (touch_skin >= 1)
        can_be_bg &= ~solid_black
        can_be_bg &= ~skin_outline

    bg_mask = np.zeros((h, w), dtype=bool)
    q: deque[tuple[int, int]] = deque()

    def seed(y: int, x: int):
        if 0 <= y < h and 0 <= x < w and can_be_bg[y, x] and not bg_mask[y, x]:
            bg_mask[y, x] = True
            q.append((y, x))

    # Seed strictly from outer border corners & side edges (never inside hair/turban crown)
    for x in range(0, 8):
        seed(0, x)
        seed(0, w - 1 - x)
    for y in range(0, 56):
        seed(y, 0)
        seed(y, w - 1)

    while q:
        cy, cx = q.popleft()
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            ny, nx = cy + dy, cx + dx
            if 0 <= ny < h and 0 <= nx < w and not bg_mask[ny, nx] and can_be_bg[ny, nx]:
                # Keep flood-fill strictly out of central head/face ellipse
                if 13 <= nx <= 50 and 10 <= ny <= 70:
                    continue
                bg_mask[ny, nx] = True
                q.append((ny, nx))

    # Compute rich muted watercolor studio backdrop color from the detected bg pixels
    if np.sum(bg_mask) >= 32:
        raw_bg_rgb = PAINT_RGB[idx[bg_mask]].mean(axis=0)
    else:
        raw_bg_rgb = PAINT_RGB[corners].mean(axis=0)
    # Soften & slightly desaturate toward warm Neo-Classical studio wash
    lum = float(0.299 * raw_bg_rgb[0] + 0.587 * raw_bg_rgb[1] + 0.114 * raw_bg_rgb[2])
    studio_rgb = raw_bg_rgb * 0.72 + np.array([lum, lum * 0.98, lum * 0.94], dtype=np.float32) * 0.28
    # Lift overly pitch-black backgrounds slightly into warm dark umber-slate so silhouette breathes cleanly
    if lum < 45.0:
        studio_rgb = studio_rgb * 0.75 + np.array([48.0, 36.0, 30.0], dtype=np.float32) * 0.25
    return bg_mask, np.clip(studio_rgb, 28.0, 218.0)


def _is_periodic_0(idx: np.ndarray) -> np.ndarray:
    h, w = idx.shape
    is0 = idx == 0
    p2 = np.pad(idx, 2, mode="edge")
    same_x2 = (p2[2 : 2 + h, 0:w] == 0) & (p2[2 : 2 + h, 4 : w + 4] == 0)
    same_y2 = (p2[0:h, 2 : 2 + w] == 0) & (p2[4 : h + 4, 2 : 2 + w] == 0)
    pad = np.pad(idx, 1, mode="edge")
    n4 = [pad[0:h, 1 : w + 1], pad[2 : h + 2, 1 : w + 1], pad[1 : h + 1, 0:w], pad[1 : h + 1, 2 : w + 2]]
    d4 = [pad[0:h, 0:w], pad[0:h, 2 : w + 2], pad[2 : h + 2, 0:w], pad[2 : h + 2, 2 : w + 2]]
    n_non0 = sum((n != 0).astype(np.int32) for n in n4)
    n0_diag = sum((d == 0).astype(np.int32) for d in d4)
    touch_skin = sum(((n == 6) | (n == 7)).astype(np.int32) for n in n4)
    chk50 = is0 & (n_non0 >= 2) & (n0_diag >= 2) & (same_x2 | same_y2) & (touch_skin == 0)
    grid25 = is0 & (n_non0 >= 3) & (same_x2 | same_y2) & (touch_skin == 0)
    grid75 = is0 & (same_x2 & same_y2) & (n_non0 >= 1) & (touch_skin == 0)
    return chk50 | grid25 | grid75


def _bilateral_4x(rgb: np.ndarray, mask: np.ndarray, ss: float = 3.2, sc: float = 24.0, r: int = 3) -> np.ndarray:
    hh, ww, _ = rgb.shape
    pr = np.pad(rgb, ((r, r), (r, r), (0, 0)), mode="edge")
    pm = np.pad(mask.astype(np.float32), ((r, r), (r, r)), mode="constant", constant_values=0.0)
    num = np.zeros_like(rgb)
    den = np.zeros((hh, ww), dtype=np.float32)
    i2s = 1.0 / (2.0 * ss * ss)
    i2c = 1.0 / (2.0 * sc * sc)
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            ws = np.exp(-(dy * dy + dx * dx) * i2s)
            nb = pr[r + dy : r + dy + hh, r + dx : r + dx + ww]
            nm = pm[r + dy : r + dy + hh, r + dx : r + dx + ww]
            dc2 = np.sum((nb - rgb) ** 2, axis=2) / 3.0
            wt = float(ws) * np.exp(-dc2 * i2c) * nm
            num += nb * wt[:, :, None]
            den += wt
    return np.where((den > 1e-4)[:, :, None] & mask[:, :, None], num / np.maximum(den[:, :, None], 1e-4), rgb)


def remaster_portrait_v3(rgb_1x: np.ndarray, forced_bg_rgb: np.ndarray | None = None) -> Image.Image:
    """Upgraded v3 Neo-Classical watercolor & fine chestnut-ink remaster (zero dithered bg, silky shading)."""
    idx = _rgb_to_idx(rgb_1x)
    h, w = idx.shape
    bg_mask, studio_rgb = _detect_background_1x(idx)
    if forced_bg_rgb is not None:
        studio_rgb = forced_bg_rgb

    fg_mask = ~bg_mask
    z_dith = _is_periodic_0(idx)
    is0 = (idx == 0) & fg_mask
    solid_core = binary_erosion(is0, structure=np.ones((3, 3), dtype=bool), border_value=0)

    pad = np.pad(idx, 1, mode="edge")
    n8_0 = sum((pad[1 + dy : 1 + dy + h, 1 + dx : 1 + dx + w] == 0).astype(np.int32) for dy in (-1, 0, 1) for dx in (-1, 0, 1))
    eye_catch = (idx == 7) & (n8_0 >= 2) & fg_mask
    eye_iris = ((idx == 1) | (idx == 5)) & (n8_0 >= 3) & fg_mask
    ink_line = is0 & (~z_dith) & (~solid_core)

    raw_rgb = PAINT_RGB[idx].copy()
    # Replace black outline & bg pixels inside foreground donor map so ink/bg never bleeds into skin or hair!
    valid_fg = fg_mask & (~ink_line)
    filled = raw_rgb.copy()
    if np.any(valid_fg) and np.any(~valid_fg):
        _, nn = distance_transform_edt(~valid_fg, return_indices=True)
        filled[~valid_fg] = raw_rgb[nn[0], nn[1]][~valid_fg]

    # 3-pass masked binomial anti-dither strictly inside foreground (completely removes skin/hair/cloth checkerboard!)
    barrier = ink_line | eye_catch | eye_iris | bg_mask
    cur = filled.copy()
    ker = [(0, 0, 4.0), (-1, 0, 2.0), (1, 0, 2.0), (0, -1, 2.0), (0, 1, 2.0), (-1, -1, 1.0), (-1, 1, 1.0), (1, -1, 1.0), (1, 1, 1.0)]
    for _ in range(3):
        pc = np.pad(cur, ((1, 1), (1, 1), (0, 0)), mode="edge")
        pv = np.pad((~barrier).astype(np.float32), ((1, 1), (1, 1)), mode="constant", constant_values=0.0)
        num = np.zeros_like(cur)
        den = np.zeros((h, w), dtype=np.float32)
        for dy, dx, kw in ker:
            nb = pc[1 + dy : 1 + dy + h, 1 + dx : 1 + dx + w]
            nv = pv[1 + dy : 1 + dy + h, 1 + dx : 1 + dx + w]
            wt = kw * (nv if (dy or dx) else np.ones((h, w), dtype=np.float32))
            num += nb * wt[:, :, None]
            den += wt
        nxt = num / np.maximum(den[:, :, None], 1e-4)
        cur = np.where(barrier[:, :, None], cur, nxt)
    cur[eye_catch] = np.array([252.0, 248.0, 242.0], dtype=np.float32)
    cur[eye_iris] = PAINT_RGB[idx][eye_iris]

    # Upscale foreground color 4× smoothly
    rgba1 = np.dstack([cur, np.where(fg_mask, 255.0, 0.0).astype(np.float32)])
    epx4 = _epx_2x(_epx_2x(rgba1))
    lanc4 = np.array(Image.fromarray(np.clip(cur, 0, 255).astype(np.uint8)).resize((w * 4, h * 4), Image.Resampling.LANCZOS), dtype=np.float32)
    fg_rgb4 = epx4[:, :, :3] * 0.22 + lanc4 * 0.78

    # Smooth anti-aliased foreground silhouette alpha
    fg_sil = gaussian_filter(epx4[:, :, 3] / 255.0, sigma=1.1, mode="nearest")
    fg_a4 = np.clip((fg_sil - 0.30) / 0.40, 0.0, 1.0)

    # Bilateral watercolor homogenization inside foreground (protecting eyes)
    prot4 = np.array(Image.fromarray(((eye_catch | eye_iris).astype(np.uint8) * 255)).resize((w * 4, h * 4), Image.Resampling.BILINEAR), dtype=np.float32) > 90
    fg_paint4 = _bilateral_4x(fg_rgb4, (fg_a4 > 0.25) & (~prot4), ss=3.6, sc=26.0, r=3)
    fg_paint4[prot4] = fg_rgb4[prot4]

    # Soft watercolor studio backdrop with radial vignette + subtle organic watercolor mottling
    yy, xx = np.mgrid[0 : h * 4, 0 : w * 4].astype(np.float32)
    xn = (xx - w * 2) / (w * 2)
    yn = (yy - h * 2) / (h * 2)
    rad = np.sqrt(xn * xn + yn * yn)
    # Deterministic gentle watercolor texture wave
    wave = 0.025 * np.sin(xx * 0.045 + yy * 0.032) + 0.018 * np.cos(xx * 0.028 - yy * 0.051)
    bg_grad = np.clip(1.06 - 0.16 * rad + wave, 0.80, 1.12)
    bg_canvas4 = np.clip(studio_rgb[None, None, :] * bg_grad[:, :, None], 16.0, 240.0)

    # Composite foreground over watercolor studio wash
    comp4 = fg_paint4 * fg_a4[:, :, None] + bg_canvas4 * (1.0 - fg_a4[:, :, None])

    # Delicate continuous chestnut-ink linework (keeps lips, nostrils, brows & lashes crisp without breaking into dots)
    ink_m1 = np.zeros((h, w, 4), dtype=np.float32)
    ink_m1[:, :, :3] = 255.0
    ink_m1[:, :, 3] = np.where(ink_line, 255.0, 0.0)
    ink_epx4 = _epx_2x(_epx_2x(ink_m1))[:, :, 3] / 255.0
    ink_soft = gaussian_filter(ink_epx4, sigma=0.72, mode="nearest")
    ink_w = np.clip((ink_soft - 0.24) / 0.34, 0.0, 1.0) * 0.88
    ink_col = np.array([36.0, 23.0, 21.0], dtype=np.float32)
    comp4 = comp4 * (1.0 - ink_w[:, :, None]) + ink_col[None, None, :] * ink_w[:, :, None]

    # Subtle outer silhouette chestnut contour where fg meets bg
    sil_edge = np.clip(1.0 - np.abs(fg_a4 - 0.5) * 3.5, 0.0, 1.0) * 0.55
    comp4 = comp4 * (1.0 - sil_edge[:, :, None]) + ink_col[None, None, :] * sil_edge[:, :, None]

    # Gentle warm studio illumination across portrait
    shade = np.clip(1.03 - 0.03 * xn - 0.03 * yn, 0.94, 1.07)
    comp4 = np.clip(comp4 * shade[:, :, None], 0.0, 255.0)
    return Image.fromarray(np.clip(np.round(comp4), 0, 255).astype(np.uint8), mode="RGB")


# ---------------------------------------------------------------------------
# 3. Seamless Modular kaoParts Extraction (v4 binary_fill_holes + Socket Inpaint)
# ---------------------------------------------------------------------------
def _solid_part_mask1x(orig_tile: np.ndarray, part_k: str) -> np.ndarray:
    m = orig_tile[:, :, 3] > 128
    closed = binary_closing(m, structure=np.ones((3, 5), dtype=bool))
    filled = binary_fill_holes(closed)
    hh, _ = filled.shape
    for y in range(hh):
        xs_y = np.where(filled[y])[0]
        if len(xs_y) >= 2:
            if (part_k == "c" and y >= hh - 6) or (part_k == "e" and y >= hh - 5):
                continue
            filled[y, xs_y[0] : xs_y[-1] + 1] = True
    return filled


def _make_part_alpha4x(orig_tile: np.ndarray, part_k: str, feather: float = 5.0) -> np.ndarray:
    m1 = _solid_part_mask1x(orig_tile, part_k).astype(np.uint8) * 255
    m4 = np.array(
        Image.fromarray(m1, "L").resize((orig_tile.shape[1] * 4, orig_tile.shape[0] * 4), Image.Resampling.BILINEAR),
        dtype=np.float32,
    ) / 255.0
    d_in = distance_transform_edt(m4 > 0.35)
    t = np.clip(d_in / feather, 0.0, 1.0)
    return (t * t * (3.0 - 2.0 * t)) * 255.0


def _edge_mag(rgb: np.ndarray) -> np.ndarray:
    g = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]
    return gaussian_filter(np.hypot(sobel(g, axis=1), sobel(g, axis=0)), sigma=1.8)


def _best_edge_shift(
    ref_edge: np.ndarray,
    src_edge: np.ndarray,
    y0: int,
    y1: int,
    x0: int,
    x1: int,
    max_dy: int = 16,
    max_dx: int = 16,
    mask: np.ndarray | None = None,
) -> tuple[int, int]:
    """Find integer (dy, dx) maximizing normalized edge overlap between ref[y0:y1, x0:x1] and shifted src."""
    ref_crop = ref_edge[y0:y1, x0:x1]
    if mask is not None:
        ref_crop = ref_crop * mask
    h_s, w_s = src_edge.shape
    pad = max(max_dy, max_dx) + 2
    src_pad = np.pad(src_edge, ((pad, pad), (pad, pad)), mode="edge")
    best_s, best_d = -1e18, (0, 0)
    for dy in range(-max_dy, max_dy + 1):
        for dx in range(-max_dx, max_dx + 1):
            sy0, sx0 = pad + y0 + dy, pad + x0 + dx
            cand = src_pad[sy0 : sy0 + (y1 - y0), sx0 : sx0 + (x1 - x0)]
            if mask is not None:
                cand = cand * mask
            denom = float(np.linalg.norm(cand)) + 1e-6
            # Penalize huge shifts slightly so tied regions stay anchored
            sc = float(np.sum(ref_crop * cand)) / denom - 0.015 * (dy * dy + dx * dx)
            if sc > best_s:
                best_s, best_d = sc, (dy, dx)
    return best_d


def _shift_patch(arr: np.ndarray, dy: int, dx: int) -> np.ndarray:
    h, w, c = arr.shape
    pad = max(abs(dy), abs(dx), 1)
    padded = np.pad(arr, ((pad, pad), (pad, pad), (0, 0)), mode="edge")
    return padded[pad + dy : pad + dy + h, pad + dx : pad + dx + w]


def build_hd_kao_parts() -> None:
    orig_parts = {k: np.array(Image.open(os.path.join(UW2_ORIG_PARTS, f"part_{k}.png")).convert("RGBA")) for k in "abcde"}

    def render_orig_face(r_idx: int, ia: int, ib: int, ic: int, id_: int, ie: int) -> Image.Image:
        cv = Image.new("RGBA", (64, 80), (0, 0, 0, 255))
        for k, idx in (("a", ia), ("b", ib), ("c", ic), ("d", id_), ("e", ie)):
            h, yoff, _ = PART_SPECS[k]
            tile = orig_parts[k][r_idx * h : (r_idx + 1) * h, idx * 64 : (idx + 1) * 64]
            cv.alpha_composite(Image.fromarray(tile, "RGBA"), (0, yoff))
        return cv.convert("RGB")

    # Output atlases (4× original sheet resolution)
    out_sheets = {}
    for k, (h, _, cols) in PART_SPECS.items():
        out_sheets[k] = np.zeros((7 * h * 4, cols * 256, 4), dtype=np.uint8)

    # Row-specific clean e-source mapping (slot 8 holds clean-shaven e6 where b6 is bearded)
    row_combos = [(k, k, k, k % 4, k) for k in range(8)] + [(0, 0, 1, 2, 6)]

    for r in range(7):
        raw_plate = os.path.join(RAW_DIR, f"parts_row_{r}.jpg")
        orig_faces_1x = [np.array(render_orig_face(r, *c), dtype=np.uint8) for c in row_combos]
        orig_faces_4x = [
            np.array(Image.fromarray(f, "RGB").resize((256, 320), Image.Resampling.BILINEAR), dtype=np.float32)
            for f in orig_faces_1x
        ]

        is_painted = os.path.exists(raw_plate)
        if is_painted:
            print(f"  [kaoParts row {r}] slicing hand-painted plate {os.path.basename(raw_plate)}")
            cells_pil = slice_grid_plate(raw_plate, 3, 3)
            cells = [np.array(im, dtype=np.float32) for im in cells_pil]
            # Fit clean translation (-10..+10px) against original 4x facial edges (no scale cropping smear)
            aligned = []
            for i in range(9):
                ref_e = _edge_mag(orig_faces_4x[i])
                src_e = _edge_mag(cells[i])
                dy, dx = _best_edge_shift(ref_e, src_e, 56, 256, 48, 208, max_dy=10, max_dx=10)
                aligned.append(_shift_patch(cells[i], dy, dx))
        else:
            # Determine shared row studio backdrop so all 8 tiles of row r have seamless y=132 bg!
            _, row_bg_rgb = _detect_background_1x(_rgb_to_idx(orig_faces_1x[0]))
            print(f"  [kaoParts row {r}] v3 watercolor remaster (shared studio bg={np.round(row_bg_rgb).astype(int).tolist()})")
            aligned = [np.array(remaster_portrait_v3(f, forced_bg_rgb=row_bg_rgb), dtype=np.float32) for f in orig_faces_1x]

        # Canonical row skin median across non-bearded cheeks
        skin_samples = []
        for i in range(9):
            of = orig_faces_4x[i]
            m = (of[:, :, 0] > 210) & (of[:, :, 1] > 135) & (of[:, :, 1] < 200) & (of[:, :, 2] < 135)
            m[:100, :] = False
            m[240:, :] = False
            m[:, :72] = False
            m[:, 184:] = False
            if np.sum(m) >= 80:
                skin_samples.append(np.median(aligned[i][m], axis=0))
        target_skin = np.mean(skin_samples, axis=0) if skin_samples else np.array([234.0, 182.0, 144.0], dtype=np.float32)
        bg_avg = np.median(np.stack(aligned[:8], axis=0), axis=0)

        norm = []
        for i in range(9):
            c = aligned[i].copy()
            of = orig_faces_4x[i]
            m = (of[:, :, 0] > 210) & (of[:, :, 1] > 135) & (of[:, :, 1] < 200) & (of[:, :, 2] < 135)
            m[:100, :] = False
            m[240:, :] = False
            m[:, :72] = False
            m[:, 184:] = False
            if np.sum(m) >= 80:
                cur_med = np.median(c[m], axis=0)
                delta = np.clip(target_skin - cur_med, -22.0, 22.0)
                skin_prox = np.clip(1.0 - np.linalg.norm(c - cur_med[None, None, :], axis=2) / 85.0, 0.0, 1.0)
                c = np.clip(c + delta[None, None, :] * skin_prox[:, :, None], 0.0, 255.0)
            # Harmonize exterior background band at y=132 so part_a + part_b meet invisibly
            bg_dist = np.linalg.norm(c - bg_avg, axis=2)
            bg_like = np.clip(1.0 - bg_dist / 42.0, 0.0, 1.0)
            seam_y = np.exp(-((np.arange(320)[:, None] - 132.0) / 14.0) ** 2)
            w_bg = bg_like * (0.35 + 0.65 * seam_y)
            c = c * (1.0 - w_bg[:, :, None]) + bg_avg * w_bg[:, :, None]
            norm.append(c)

        # Harmonize skin tone across the y=132 seam between part_a and part_b across columns
        seam_band = (np.abs(np.arange(320) - 131.5) <= 6.0)[:, None]
        for k in range(8):
            c = norm[k]
            of = orig_faces_4x[k]
            m_skin = seam_band & (of[:, :, 0] > 195) & (of[:, :, 2] < 155)
            m_skin[:, :56] = False
            m_skin[:, 200:] = False
            if np.sum(m_skin) >= 40:
                cur_s = np.median(c[m_skin], axis=0)
                delta_s = np.clip(target_skin - cur_s, -18.0, 18.0)
                w_seam = np.exp(-((np.arange(320)[:, None] - 131.5) / 5.0) ** 2) * (
                    np.clip(1.0 - np.linalg.norm(c - cur_s[None, None, :], axis=2) / 70.0, 0.0, 1.0)
                )
                norm[k] = np.clip(c + delta_s[None, None, :] * w_seam[:, :, None], 0.0, 255.0)

        # Helper to locally snap feature layer c/d/e onto exact DOS feature mask
        def extract_snapped_part(src_idx: int, part_k: str, tile_k: int) -> np.ndarray:
            hh, yoff, _ = PART_SPECS[part_k]
            orig_tile = orig_parts[part_k][r * hh : (r + 1) * hh, tile_k * 64 : (tile_k + 1) * 64]
            a4 = _make_part_alpha4x(orig_tile, part_k, 5.0)
            src_rgb = norm[src_idx]
            if is_painted:
                ref_e = _edge_mag(orig_faces_4x[src_idx])
                src_e = _edge_mag(src_rgb)
                fmask = (a4 > 80.0).astype(np.float32)
                max_s = 12 if part_k == "d" else 8
                dy, dx = _best_edge_shift(ref_e, src_e, yoff * 4, (yoff + hh) * 4, 0, 256, max_dy=max_s, max_dx=max_s, mask=fmask)
                src_rgb = _shift_patch(src_rgb, dy, dx)
            return np.dstack([src_rgb[yoff * 4 : (yoff + hh) * 4], a4])

        # Extract socket-inpainted part_a & part_b for cols 0..7
        for k in range(8):
            _, _, ic, id_, ie = row_combos[k]
            sock4 = np.zeros((320, 256), dtype=bool)
            for pk, pidx in (("c", ic), ("d", id_), ("e", ie)):
                hh, yoff, _ = PART_SPECS[pk]
                m1 = _solid_part_mask1x(orig_parts[pk][r * hh : (r + 1) * hh, pidx * 64 : (pidx + 1) * 64], pk).astype(np.uint8) * 255
                m4 = np.array(Image.fromarray(m1, "L").resize((256, hh * 4), Image.Resampling.BILINEAR)) > 110
                sock4[yoff * 4 : (yoff + hh) * 4] |= m4
            img = norm[k].copy()
            luma = 0.299 * img[:, :, 0] + 0.587 * img[:, :, 1] + 0.114 * img[:, :, 2]
            ring = binary_dilation(sock4, iterations=12) & (~sock4) & (luma > 115) & (img[:, :, 0] > img[:, :, 2] + 10)
            if np.any(ring):
                _, nn = distance_transform_edt(~ring, return_indices=True)
                fill = gaussian_filter(img[nn[0], nn[1]], sigma=(5.0, 5.0, 0.0))
                img[sock4] = fill[sock4]
            ha, _, _ = PART_SPECS["a"]
            hb, _, _ = PART_SPECS["b"]
            out_sheets["a"][r * ha * 4 : (r + 1) * ha * 4, k * 256 : (k + 1) * 256, :3] = np.clip(np.round(img[: ha * 4]), 0, 255).astype(np.uint8)
            out_sheets["a"][r * ha * 4 : (r + 1) * ha * 4, k * 256 : (k + 1) * 256, 3] = 255
            out_sheets["b"][r * hb * 4 : (r + 1) * hb * 4, k * 256 : (k + 1) * 256, :3] = np.clip(np.round(img[ha * 4 :]), 0, 255).astype(np.uint8)
            out_sheets["b"][r * hb * 4 : (r + 1) * hb * 4, k * 256 : (k + 1) * 256, 3] = 255

        # Extract c (8), d (4), e (8) with local landmark snapping & 5px feathered alpha masks
        hc, _, _ = PART_SPECS["c"]
        for k in range(8):
            out_sheets["c"][r * hc * 4 : (r + 1) * hc * 4, k * 256 : (k + 1) * 256] = np.clip(np.round(extract_snapped_part(k, "c", k)), 0, 255).astype(np.uint8)

        hd_h, _, _ = PART_SPECS["d"]
        for k in range(4):
            out_sheets["d"][r * hd_h * 4 : (r + 1) * hd_h * 4, k * 256 : (k + 1) * 256] = np.clip(np.round(extract_snapped_part(k, "d", k)), 0, 255).astype(np.uint8)

        he, _, _ = PART_SPECS["e"]
        # Use clean-shaven slot 8 for e[6] on rows where b[6] has a heavy beard (rows 0, 1, 3, 4)
        e_src = [0, 1, 2, 3, 4, 5, 8 if r in (0, 1, 3, 4) else 6, 7]
        for k in range(8):
            out_sheets["e"][r * he * 4 : (r + 1) * he * 4, k * 256 : (k + 1) * 256] = np.clip(np.round(extract_snapped_part(e_src[k], "e", k)), 0, 255).astype(np.uint8)

    os.makedirs(UW2_HD_PARTS, exist_ok=True)
    for k, arr in out_sheets.items():
        out_p = os.path.join(UW2_HD_PARTS, f"part_{k}.png")
        Image.fromarray(arr, mode="RGBA").save(out_p, optimize=True)
        print(f"  saved {os.path.relpath(out_p, ROOT)} ({arr.shape[1]}×{arr.shape[0]})")


# ---------------------------------------------------------------------------
# 4. Build All Named Portraits (128 UW2 + 30 Gaiden)
# ---------------------------------------------------------------------------
def build_hd_named_portraits() -> tuple[int, int]:
    os.makedirs(UW2_HD_NAMED, exist_ok=True)
    os.makedirs(GAIDEN_HD_NAMED, exist_ok=True)

    # Map every hand-painted raw plate -> target (campaign, portrait_id)
    painted: dict[tuple[str, int], Image.Image] = {}

    # 1) Hero 2×2 plate (#0, #1, Gaiden #130, Gaiden #131)
    p_heroes = os.path.join(RAW_DIR, "heroes_2x2.jpg")
    if os.path.exists(p_heroes):
        c4 = slice_grid_plate(p_heroes, 2, 2)
        for key, im in zip([("uw2", 0), ("uw2", 1), ("gaiden", 130), ("gaiden", 131)], c4):
            painted[key] = im
        # Gaiden 128 & 129 are exact duplicates of UW2 #0 (Joao)
        painted[("gaiden", 128)] = c4[0]
        painted[("gaiden", 129)] = c4[0]

    # 2) Initial 3×3 plate (#2..#10)
    p_init = os.path.join(RAW_DIR, "named_init_02_10.jpg")
    if os.path.exists(p_init):
        c9 = slice_grid_plate(p_init, 3, 3)
        for pid, im in zip(range(2, 11), c9):
            painted[("uw2", pid)] = im

    # 3) Batches 00..15 (143 items across UW2 #11..#127 and Gaiden #122, #132..#156)
    all_items = [("uw2", i) for i in range(11, 128)] + [("gaiden", 122)] + [("gaiden", i) for i in range(132, 157)]
    for b in range(0, len(all_items), 9):
        plate = os.path.join(RAW_DIR, f"named_batch_{b // 9:02d}.jpg")
        if not os.path.exists(plate):
            continue
        c9 = slice_grid_plate(plate, 3, 3)
        chunk = all_items[b : b + 9]
        for key, im in zip(chunk, c9):
            painted[key] = im

    n_ai, n_fb = 0, 0
    # Emit all 128 UW2 named portraits
    for i in range(128):
        out_p = os.path.join(UW2_HD_NAMED, f"portrait_{i:03d}.png")
        if ("uw2", i) in painted:
            painted[("uw2", i)].save(out_p, optimize=True)
            n_ai += 1
        else:
            src = np.array(Image.open(os.path.join(UW2_ORIG_NAMED, f"portrait_{i:03d}.png")).convert("RGB"))
            remaster_portrait_v3(src).save(out_p, optimize=True)
            n_fb += 1

    # Emit all 30 Gaiden named portraits
    for fn in sorted(os.listdir(GAIDEN_ORIG_NAMED)):
        if not fn.endswith(".png"):
            continue
        pid = int(fn.replace("portrait_", "").replace(".png", ""))
        out_p = os.path.join(GAIDEN_HD_NAMED, fn)
        if ("gaiden", pid) in painted:
            painted[("gaiden", pid)].save(out_p, optimize=True)
            n_ai += 1
        else:
            src = np.array(Image.open(os.path.join(GAIDEN_ORIG_NAMED, fn)).convert("RGB"))
            remaster_portrait_v3(src).save(out_p, optimize=True)
            n_fb += 1

    return n_ai, n_fb


def main() -> None:
    print("=== Building HD Remake Portraits (UW2 + Gaiden + Modular kaoParts) ===")
    n_ai, n_fb = build_hd_named_portraits()
    print(f"[Named Portraits] {n_ai} hand-painted watercolor plates + {n_fb} v3 studio watercolor remasters = {n_ai + n_fb} total (256×320)")
    build_hd_kao_parts()
    print("=== Done ===")


if __name__ == "__main__":
    main()
