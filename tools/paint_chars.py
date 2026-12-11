"""paint_chars.py — 港内角色图集高清重绘打包工具

将 4x2 网格的品红底 (#FF00FF) 高清角色动作图抠像去溢色，按原版 chars.png 对应格子的
高度与脚底基线对齐，并重算 chars_nrm.png 法线，写入本篇与外传图集。
"""
import glob
import os
import numpy as np
from PIL import Image
from scipy.ndimage import binary_dilation, binary_erosion, gaussian_filter, label, sobel

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UW2_PATH = os.path.join(ROOT, "web", "assets", "art", "sheets", "chars.png")
UW2_NRM_PATH = os.path.join(ROOT, "web", "assets", "art", "sheets", "chars_nrm.png")
GD_PATH = os.path.join(ROOT, "web", "assets", "art", "gaiden", "sheets", "chars.png")
GD_NRM_PATH = os.path.join(ROOT, "web", "assets", "art", "gaiden", "sheets", "chars_nrm.png")
RAW_DIR = os.path.join(ROOT, "tools", "art_sources", "chars_gflow_q")

CELL = 128


def _key_magenta(im: Image.Image) -> Image.Image:
    arr = np.asarray(im.convert("RGB"), dtype=np.float32)
    r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]
    m_diff = np.minimum(r, b) - g
    rb_sim = np.abs(r - b)
    bg_score = m_diff - rb_sim * 0.45
    hi_thresh = 42.0
    is_solid_bg = (bg_score > hi_thresh) & (np.minimum(r, b) > 125.0)
    is_dark_mag = (m_diff > 30.0) & (rb_sim < 40.0) & (g < 25.0)
    alpha = np.clip((hi_thresh + 6.0 - bg_score) / 36.0, 0.0, 1.0)
    alpha = np.where(is_solid_bg | is_dark_mag, 0.0, alpha)

    fringe = (alpha > 0.0) & (alpha < 0.98)
    a_safe = np.maximum(alpha, 0.24)
    r = np.where(fringe, np.clip((r - (1.0 - alpha) * 255.0) / a_safe, 0.0, 255.0), r)
    g = np.where(fringe, np.clip(g / a_safe, 0.0, 255.0), g)
    b = np.where(fringe, np.clip((b - (1.0 - alpha) * 255.0) / a_safe, 0.0, 255.0), b)

    m_diff2 = np.minimum(r, b) - g
    rb_sim2 = np.abs(r - b)
    spill = (alpha > 0.0) & (m_diff2 > 6.0) & (rb_sim2 < 68.0) & (b > g + 10.0)
    if np.any(spill):
        cap = np.minimum(245.0, g + 10.0)
        r = np.where(spill, np.minimum(r, cap + 8.0), r)
        b = np.where(spill, np.minimum(b, cap), b)

    rgba = np.dstack([
        np.clip(r, 0, 255),
        np.clip(g, 0, 255),
        np.clip(b, 0, 255),
        np.clip(alpha * 255.0, 0, 255),
    ]).astype(np.uint8)
    return Image.fromarray(rgba, mode="RGBA")


def _premul_resize(im: Image.Image, size: tuple[int, int]) -> Image.Image:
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
    return Image.fromarray(np.dstack([rgb, np.clip(out_pm[:, :, 3], 0.0, 255.0)]).astype(np.uint8), mode="RGBA")


def _bbox(im: Image.Image) -> tuple[int, int, int, int] | None:
    arr = np.array(im)
    mask = arr[:, :, 3] > 30
    lbl, n = label(binary_dilation(mask, iterations=1))
    if n == 0:
        return None
    counts = np.bincount(lbl.ravel())
    counts[0] = 0
    keep = (counts >= counts.max() * 0.04)[lbl] & mask
    ys, xs = np.where(keep)
    if len(ys) == 0:
        return None
    return int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())


def _norm_from_cell(cell: Image.Image) -> Image.Image:
    arr = np.array(cell, dtype=np.float32)
    a = arr[:, :, 3] / 255.0
    solid = a >= 0.35
    lum = (0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]) / 255.0
    yy, xx = np.mgrid[0:CELL, 0:CELL].astype(np.float32)
    cx_n = (xx - 64.0) / 40.0
    cyl = np.clip(1.0 - cx_n * cx_n * 0.30, 0.45, 1.0)
    h = np.where(solid, 0.35 + 0.45 * lum * cyl, 0.0).astype(np.float32)
    h = gaussian_filter(h, sigma=0.9, mode="nearest")
    gx = sobel(h, axis=1, mode="nearest") * (2.8 / 8.0)
    gy = sobel(h, axis=0, mode="nearest") * (2.8 / 8.0)
    nx, ny, nz = -gx, gy, np.ones_like(h)
    n = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6
    out = np.empty((CELL, CELL, 4), dtype=np.uint8)
    out[:, :, 0] = np.clip(np.round((nx / n * 0.5 + 0.5) * 255.0), 0, 255).astype(np.uint8)
    out[:, :, 1] = np.clip(np.round((ny / n * 0.5 + 0.5) * 255.0), 0, 255).astype(np.uint8)
    out[:, :, 2] = np.clip(np.round((nz / n * 0.5 + 0.5) * 255.0), 0, 255).astype(np.uint8)
    out[:, :, 3] = np.where(solid, 255, 0).astype(np.uint8)
    return Image.fromarray(out, mode="RGBA")
TARGET_CX = 63.5
# Fixed per-row (height, foot_y1) derived from original 978beb8 32x32 sprites (x4)
# so repeated runs are idempotent and walking frames never jump horizontally/vertically.
WALK_METRICS: dict[str, tuple[int, int]] = {
    "uw2_r6": (122, 125),
}
R8_PAIR_METRICS: list[tuple[int, int]] = [
    (120, 123),  # c0/c1
    (92, 116),   # c2/c3
    (124, 126),  # c4/c5 (merchant raising hand)
    (122, 125),  # c6/c7
]


def _band_cx(im: Image.Image, y_lo: float, y_hi: float) -> float | None:
    arr = np.array(im)
    mask = arr[:, :, 3] > 30
    ys, xs = np.where(mask)
    if len(ys) == 0:
        return None
    ymin, ymax = ys.min(), ys.max()
    span = max(1, ymax - ymin)
    band = (ys >= ymin + span * y_lo) & (ys <= ymin + span * y_hi)
    if not np.any(band):
        return float((xs.min() + xs.max()) * 0.5)
    return float(xs[band].mean())


def _register_pair(
    s0: Image.Image, s1: Image.Image, ref_h: int, ref_y1: int
) -> tuple[Image.Image, Image.Image]:
    """Align a 2-frame static+gesture NPC pair by robust pixel-level registration."""
    r0 = ref_h / max(1, s0.height)
    nw0 = max(1, min(CELL, round(s0.width * r0)))
    nh0 = max(1, min(CELL, round(s0.height * r0)))
    im0 = _premul_resize(s0, (nw0, nh0))
    cx0 = _band_cx(im0, 0.15, 0.85) or (nw0 * 0.5)
    dx0 = max(0, min(CELL - nw0, round(TARGET_CX - cx0)))
    dy0 = max(0, min(CELL - nh0, round((ref_y1 + 1) - nh0)))

    # Pad canvas by 24px on all sides so frame1 can align freely even near edges
    PAD = 24
    P = CELL + 2 * PAD
    can0 = np.zeros((P, P, 4), dtype=np.float32)
    can0[PAD + dy0 : PAD + dy0 + nh0, PAD + dx0 : PAD + dx0 + nw0] = np.array(im0, dtype=np.float32)

    cap = 35.0
    best_score = -1.0
    best_cfg: tuple[Image.Image, int, int] = (im0, dx0, dy0)

    def _search(scales: list[float], cx_center: int, cy_center: int, rx: int, ry: int) -> None:
        nonlocal best_score, best_cfg
        for sc in scales:
            r1 = r0 * sc
            nw1 = max(1, min(CELL, round(s1.width * r1)))
            nh1 = max(1, min(CELL, round(s1.height * r1)))
            im1 = _premul_resize(s1, (nw1, nh1))
            a1 = np.array(im1, dtype=np.float32)
            a1_rgb = a1[:, :, :3]
            a1_a = a1[:, :, 3]
            m1 = a1_a > 30.0
            for dy in range(cy_center - ry, cy_center + ry + 1):
                py = PAD + dy
                if py < 0 or py + nh1 > P:
                    continue
                for dx in range(cx_center - rx, cx_center + rx + 1):
                    px = PAD + dx
                    if px < 0 or px + nw1 > P:
                        continue
                    sub0 = can0[py : py + nh1, px : px + nw1]
                    ov = m1 & (sub0[:, :, 3] > 30.0)
                    if not np.any(ov):
                        continue
                    d_rgb = np.abs(sub0[:, :, :3] - a1_rgb).mean(axis=2)
                    d_a = np.abs(sub0[:, :, 3] - a1_a) * 0.35
                    sim = np.maximum(0.0, cap - (d_rgb + d_a))
                    score = float(sim[ov].sum())
                    if score > best_score:
                        best_score = score
                        best_cfg = (im1, dx, dy)

    # Coarse pass (step 2% scale) + fine pass (±1% scale)
    _search([0.92 + 0.02 * k for k in range(9)], dx0, dy0, 20, 12)
    best_im1, bdx1, bdy1 = best_cfg
    best_sc = (best_im1.height / max(1, s1.height)) / r0
    _search([best_sc - 0.01, best_sc, best_sc + 0.01], bdx1, bdy1, 3, 3)
    im1, dx1, dy1 = best_cfg
    nw1, nh1 = im1.size

    # Shift both frames together if needed so neither clips outside [0, CELL]
    shift_x = 0
    if dx1 < 0:
        shift_x = -dx1
    elif dx1 + nw1 > CELL:
        shift_x = CELL - (dx1 + nw1)
    shift_x = max(-dx0, min(CELL - (dx0 + nw0), shift_x))
    dx0 += shift_x
    dx1 = max(0, min(CELL - nw1, dx1 + shift_x))

    shift_y = 0
    if dy1 < 0:
        shift_y = -dy1
    elif dy1 + nh1 > CELL:
        shift_y = CELL - (dy1 + nh1)
    shift_y = max(-dy0, min(CELL - (dy0 + nh0), shift_y))
    dy0 += shift_y
    dy1 = max(0, min(CELL - nh1, dy1 + shift_y))

    c0 = Image.new("RGBA", (CELL, CELL), (0, 0, 0, 0))
    c0.paste(im0, (dx0, dy0))
    c1 = Image.new("RGBA", (CELL, CELL), (0, 0, 0, 0))
    c1.paste(im1, (dx1, dy1))
    return c0, _lock_static_body(c0, c1)


def _lock_static_body(c0: Image.Image, c1: Image.Image) -> Image.Image:
    """Lock the static torso/head/legs of a 2-frame gesture NPC to frame 0 so
    only genuinely moving limbs (not 1-3px body bloat/jitter) change in frame 1."""
    a0 = np.array(c0, dtype=np.float32)
    a1 = np.array(c1, dtype=np.float32)
    d_rgb = np.abs(a0[:, :, :3] - a1[:, :, :3]).mean(axis=2)
    d_a = np.abs(a0[:, :, 3] - a1[:, :, 3])
    # Detect substantial local change (moved limb or newly uncovered/covered area)
    changed = (d_a > 60.0) | ((d_rgb > 28.0) & (np.maximum(a0[:, :, 3], a1[:, :, 3]) > 40.0))
    # Morphological opening: erode away thin 1-3px outline bloat while keeping thick limb cores
    core = binary_erosion(changed, iterations=3)
    lbl, n = label(core)
    if n == 0:
        return c0.copy()
    counts = np.bincount(lbl.ravel())
    counts[0] = 0
    keep = (counts >= 20)[lbl]
    if not np.any(keep):
        return c0.copy()
    # Expand kept limb cores back out to fully cover limb edges & shoulder joint
    motion_mask = binary_dilation(keep, iterations=7)
    w = gaussian_filter(motion_mask.astype(np.float32), sigma=1.4)[:, :, None]
    w = np.clip(w, 0.0, 1.0)

    al0 = a0[:, :, 3:4] / 255.0
    al1 = a1[:, :, 3:4] / 255.0
    pm0 = np.concatenate([a0[:, :, :3] * al0, a0[:, :, 3:4]], axis=2)
    pm1 = np.concatenate([a1[:, :, :3] * al1, a1[:, :, 3:4]], axis=2)
    pm_out = w * pm1 + (1.0 - w) * pm0
    a_out = pm_out[:, :, 3:4]
    a_safe = np.maximum(a_out / 255.0, 1e-4)
    rgb_out = np.where(a_out > 1.0, np.clip(pm_out[:, :, :3] / a_safe, 0.0, 255.0), 0.0)
    out = np.concatenate([rgb_out, np.clip(a_out, 0.0, 255.0)], axis=2).astype(np.uint8)
    return Image.fromarray(out, mode="RGBA")
def _unify_walk_pair(
    c0: Image.Image, c1: Image.Image, ref_h: int, ref_y1: int, lock_long_back_hair: bool = False
) -> tuple[Image.Image, Image.Image]:
    """Align frame 1 to frame 0's head and lock the head pixels (with neck feathering)
    so head position, facial details, and back-of-head hair texture never jitter or flicker."""
    a0 = np.array(c0, dtype=np.float32)
    a1 = np.array(c1, dtype=np.float32)
    y_top = max(0, (ref_y1 + 1) - ref_h)
    y_head_end = min(CELL, y_top + round(ref_h * 0.42))

    # 1. Find optimal (dx, dy) shifting c1 to match c0's head region
    best_err = 1e18
    best_dx, best_dy = 0, 0
    cap = 40.0
    for dy in range(-2, 3):
        for dx in range(-10, 11):
            y0_s = max(y_top, y_top - dy)
            y0_e = min(y_head_end, y_head_end - dy)
            x0_s = max(0, -dx)
            x0_e = min(CELL, CELL - dx)
            sub0 = a0[y0_s:y0_e, x0_s:x0_e]
            sub1 = a1[y0_s + dy : y0_e + dy, x0_s + dx : x0_e + dx]
            m = (sub0[:, :, 3] > 30.0) | (sub1[:, :, 3] > 30.0)
            if int(m.sum()) < 200:
                continue
            d_rgb = np.abs(sub0[:, :, :3] - sub1[:, :, :3]).mean(axis=2)
            d_a = np.abs(sub0[:, :, 3] - sub1[:, :, 3]) * 0.45
            err = float(np.minimum(d_rgb + d_a, cap)[m].mean())
            if err < best_err:
                best_err = err
                best_dx, best_dy = dx, dy

    # Shift c1 by (-best_dx, -best_dy) so its head sits directly on top of c0's head
    shift_x, shift_y = -best_dx, -best_dy
    aligned1 = np.zeros_like(a1)
    dst_x0 = max(0, shift_x)
    dst_x1 = min(CELL, CELL + shift_x)
    dst_y0 = max(0, shift_y)
    dst_y1 = min(CELL, CELL + shift_y)
    src_x0 = dst_x0 - shift_x
    src_x1 = dst_x1 - shift_x
    src_y0 = dst_y0 - shift_y
    src_y1 = dst_y1 - shift_y
    aligned1[dst_y0:dst_y1, dst_x0:dst_x1] = a1[src_y0:src_y1, src_x0:src_x1]

    # 2. Composite head of c0 onto aligned1 with a smooth neck feather band (premultiplied alpha)
    y_solid = y_top + round(ref_h * 0.36)
    y_body = y_top + round(ref_h * 0.44)
    yy = np.arange(CELL, dtype=np.float32)[:, None, None]
    w = np.clip((y_body - yy) / max(1.0, float(y_body - y_solid)), 0.0, 1.0)
    if lock_long_back_hair:
        # Extend lock down the center back (shoulders to waist) for long-haired back views
        y_hair_solid = y_top + round(ref_h * 0.62)
        y_hair_end = y_top + round(ref_h * 0.69)
        wy = np.clip((y_hair_end - yy) / max(1.0, float(y_hair_end - y_hair_solid)), 0.0, 1.0)
        xx = np.arange(CELL, dtype=np.float32)[None, :, None]
        wx = np.clip((25.0 - np.abs(xx - TARGET_CX)) / 5.0, 0.0, 1.0)
        w = np.maximum(w, wy * wx)
    al0 = a0[:, :, 3:4] / 255.0
    al1 = aligned1[:, :, 3:4] / 255.0
    pm0 = np.concatenate([a0[:, :, :3] * al0, a0[:, :, 3:4]], axis=2)
    pm1 = np.concatenate([aligned1[:, :, :3] * al1, aligned1[:, :, 3:4]], axis=2)
    pm_out = w * pm0 + (1.0 - w) * pm1

    a_out = pm_out[:, :, 3:4]
    a_safe = np.maximum(a_out / 255.0, 1e-4)
    rgb_out = np.where(a_out > 1.0, np.clip(pm_out[:, :, :3] / a_safe, 0.0, 255.0), 0.0)
    out = np.concatenate([rgb_out, np.clip(a_out, 0.0, 255.0)], axis=2).astype(np.uint8)
    return c0, Image.fromarray(out, mode="RGBA")

def _align_nod_pair(
    s0: Image.Image, s1: Image.Image, ref_h: int, ref_y1: int
) -> tuple[Image.Image, Image.Image]:
    """Align a 2-frame nodding NPC pair (uw2_r8 c6/c7) with shared scale and
    locked foot baseline + lower-body X so the head nods down naturally without
    shifting or bloating the body."""
    r0 = ref_h / max(1, s0.height)
    nw0 = max(1, min(CELL, round(s0.width * r0)))
    nh0 = max(1, min(CELL, round(s0.height * r0)))
    im0 = _premul_resize(s0, (nw0, nh0))
    cx0 = _band_cx(im0, 0.50, 1.0) or (nw0 * 0.5)
    dx0 = max(0, min(CELL - nw0, round(TARGET_CX - cx0)))
    dy0 = max(0, min(CELL - nh0, round((ref_y1 + 1) - nh0)))
    nw1 = max(1, min(CELL, round(s1.width * r0)))
    nh1 = max(1, min(CELL, round(s1.height * r0)))
    im1 = _premul_resize(s1, (nw1, nh1))
    cx1 = _band_cx(im1, 0.50, 1.0) or (nw1 * 0.5)
    dx1 = max(0, min(CELL - nw1, round(dx0 + cx0 - cx1)))
    dx1 = max(0, min(CELL - nw1, round(dx0 + cx0 - cx1)))
    dy1 = max(0, min(CELL - nh1, round((ref_y1 + 1) - nh1)))
    c0 = Image.new("RGBA", (CELL, CELL), (0, 0, 0, 0))
    c0.paste(im0, (dx0, dy0))
    c1 = Image.new("RGBA", (CELL, CELL), (0, 0, 0, 0))
    c1.paste(im1, (dx1, dy1))
    a0 = np.array(c0, dtype=np.float32)
    a1 = np.array(c1, dtype=np.float32)
    ys0, xs0 = np.where(a0[:, :, 3] > 30.0)
    if len(ys0) > 0:
        h_span = float(ys0.max() - ys0.min())
        y_eye0 = ys0.min() + h_span * 0.21
        y_eye1 = ys0.min() + h_span * 0.34
        x_eye0 = (xs0.min() + xs0.max()) * 0.5 - h_span * 0.16
        x_eye1 = (xs0.min() + xs0.max()) * 0.5 + h_span * 0.16
        yy, xx = np.mgrid[0:CELL, 0:CELL].astype(np.float32)
        dy_nod = float(dy1 - dy0)
        eye_mask = (
            (yy >= y_eye0)
            & (yy <= y_eye1)
            & (xx >= x_eye0)
            & (xx <= x_eye1)
            & (a0[:, :, 3] > 120.0)
        )
        if np.any(eye_mask):
            sh_x = int(dx1 - dx0)
            sh_y = int(round(dy_nod)) + 3
            src_y, src_x = np.where(eye_mask)
            dst_y = np.clip(src_y + sh_y, 0, CELL - 1)
            dst_x = np.clip(src_x + sh_x, 0, CELL - 1)
            a1[dst_y, dst_x] = a0[src_y, src_x]
            c1 = Image.fromarray(np.clip(a1, 0.0, 255.0).astype(np.uint8), mode="RGBA")

    return c0, c1
    return c0, c1


def _apply_row(sheet_alb: Image.Image, sheet_nrm: Image.Image, row: int, grid_path: str, stem: str = "") -> None:
    keyed = _key_magenta(Image.open(grid_path))
    gw, gh = keyed.size
    cw, ch = gw / 4.0, gh / 2.0
    cells: list[Image.Image] = []
    for i in range(8):
        gx, gy = i % 4, i // 4
        cells.append(keyed.crop((round(gx * cw), round(gy * ch), round((gx + 1) * cw), round((gy + 1) * ch))))

    if stem == "uw2_r8":
        for pair_id in range(4):
            ref_h, ref_y1 = R8_PAIR_METRICS[pair_id]
            idx0, idx1 = pair_id * 2, pair_id * 2 + 1
            b0, b1 = _bbox(cells[idx0]), _bbox(cells[idx1])
            if not b0 or not b1:
                continue
            s0 = cells[idx0].crop((b0[0], b0[1], b0[2] + 1, b0[3] + 1))
            s1 = cells[idx1].crop((b1[0], b1[1], b1[2] + 1, b1[3] + 1))
            if pair_id == 3:
                c0, c1 = _align_nod_pair(s0, s1, ref_h, ref_y1)
            else:
                c0, c1 = _register_pair(s0, s1, ref_h, ref_y1)
            for idx, cell_out in ((idx0, c0), (idx1, c1)):
                sheet_alb.paste(cell_out, (idx * CELL, row * CELL))
                sheet_nrm.paste(_norm_from_cell(cell_out), (idx * CELL, row * CELL))
        return

    ref_h, ref_y1 = WALK_METRICS.get(stem, (124, 125))
    placed: list[Image.Image | None] = [None] * 8
    for i in range(8):
        raw_cell = cells[i]
        hb = _bbox(raw_cell)
        if not hb:
            continue
        hx0, hy0, hx1, hy1 = hb
        sprite = raw_cell.crop((hx0, hy0, hx1 + 1, hy1 + 1))
        ratio = ref_h / max(1, sprite.height)
        nw = max(1, min(CELL, round(sprite.width * ratio)))
        nh = max(1, min(CELL, round(sprite.height * ratio)))
        resized = _premul_resize(sprite, (nw, nh))
        torso_cx = _band_cx(resized, 0.08, 0.62) or (nw * 0.5)
        dx = max(0, min(CELL - nw, round(TARGET_CX - torso_cx)))
        dy = max(0, min(CELL - nh, round((ref_y1 + 1) - nh)))
        cell_out = Image.new("RGBA", (CELL, CELL), (0, 0, 0, 0))
        cell_out.paste(resized, (dx, dy))
        placed[i] = cell_out
    for pair_id in range(4):
        idx0, idx1 = pair_id * 2, pair_id * 2 + 1
        c0, c1 = placed[idx0], placed[idx1]
        if c0 is not None and c1 is not None:
            lock_back = pair_id == 0 and stem in ("gd_r0", "uw2_r1")
            c0, c1 = _unify_walk_pair(c0, c1, ref_h, ref_y1, lock_long_back_hair=lock_back)
            placed[idx0], placed[idx1] = c0, c1

    for i, cell_out in enumerate(placed):
        if cell_out is None:
            continue
        sheet_alb.paste(cell_out, (i * CELL, row * CELL))
        sheet_nrm.paste(_norm_from_cell(cell_out), (i * CELL, row * CELL))
def _find_grid(stem: str) -> str | None:
    for ext in (".png", ".jpg", ".jpeg", ".webp"):
        p = os.path.join(RAW_DIR, f"{stem}{ext}")
        if os.path.exists(p):
            return p
    return None


def main() -> None:
    uw2_alb = Image.open(UW2_PATH).convert("RGBA")
    uw2_nrm = Image.open(UW2_NRM_PATH).convert("RGBA")
    gd_alb = Image.open(GD_PATH).convert("RGBA")
    gd_nrm = Image.open(GD_NRM_PATH).convert("RGBA")

    applied = []
    for r in range(9):
        p = _find_grid(f"uw2_r{r}")
        if p:
            _apply_row(uw2_alb, uw2_nrm, r, p, f"uw2_r{r}")
            if r >= 2:
                _apply_row(gd_alb, gd_nrm, r, p, f"uw2_r{r}")
            applied.append(f"uw2_r{r}")

    for r in range(2):
        p = _find_grid(f"gd_r{r}")
        if p:
            _apply_row(gd_alb, gd_nrm, r, p, f"gd_r{r}")
            applied.append(f"gd_r{r}")

    uw2_alb.save(UW2_PATH, optimize=True)
    uw2_nrm.save(UW2_NRM_PATH, optimize=True)
    gd_alb.save(GD_PATH, optimize=True)
    gd_nrm.save(GD_NRM_PATH, optimize=True)
    print(f"[paint_chars] Packed rows: {', '.join(applied)}")


if __name__ == "__main__":
    main()
