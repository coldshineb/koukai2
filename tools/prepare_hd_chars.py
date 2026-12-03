"""prepare_hd_chars.py — 16-bit Koei UW2 角色精灵向 HD-2D 经典手绘水彩重绘管线

忠实基于原版 `sheets/chars.png` (9×8 帧) 制作清俊、典雅、彻底告别 3D 塑胶娃娃诡异感的正统 HD-2D 角色：
  1. 无损剥离原版左下脚底烘焙 EGA 黑影块（100% 保护智者深袍、商贩服饰、海港犬毛色与五官）
  2. 两轮全向（正交 + 对角）4-bit 棋盘抖动色平滑消除（彻底清净奥托蓝帽、恩斯特披风、阿兰头巾斑点）
  3. 4× EPX 保角超采样 + 256×256 柔和边缘抗锯齿 + 温润水彩受光体积感 + 写实暖棕海港犬重涂
"""

from __future__ import annotations

import os
from collections import deque
import numpy as np
from PIL import Image
from scipy.ndimage import binary_dilation, distance_transform_edt, gaussian_filter, sobel

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC_CHARS = os.path.join(ROOT, "web", "assets", "art", "sheets", "chars.png")
GAIDEN_SRC_CHARS = os.path.join(ROOT, "web", "assets", "art", "gaiden", "sheets", "chars.png")
ASSETS_DIR = os.path.join(ROOT, "tools", "hd_assets")
HD_SHEETS = os.path.join(ROOT, "web", "assets", "art", "hd", "sheets")
GAIDEN_HD_SHEETS = os.path.join(ROOT, "web", "assets", "art", "gaiden", "hd", "sheets")

PAINTER_CHAR_PAL = np.array([
    [40, 31, 31],     # 0: 温润深栗褐描边 / 深衣阴影
    [34, 78, 162],    # 1: 皇家海蓝外套/长袍
    [160, 76, 40],    # 2: 红杉栗褐长发/皮靴
    [192, 92, 92],    # 3: 绯红披巾/暖赭面影
    [40, 132, 84],    # 4: 苍翠水手坎肩/绿袍
    [82, 154, 206],   # 5: 晴空天青大衣
    [228, 178, 120],  # 6: 暖金发/自然暖杏肤色
    [242, 232, 214],  # 7: 柔白亚麻衬衫/头巾
], dtype=np.float32)

# 可交融消除网点的色对（严保 0 号黑线与眼眸边界）
CHAR_DITHER_PAIRS = {
    (1, 2), (2, 1),
    (1, 3), (3, 1),
    (1, 4), (4, 1),
    (1, 5), (5, 1),
    (1, 6), (6, 1),
    (1, 7), (7, 1),
    (2, 3), (3, 2),
    (2, 4), (4, 2),
    (2, 6), (6, 2),
    (3, 4), (4, 3),
    (3, 5), (5, 3),
    (3, 6), (6, 3),
    (3, 7), (7, 3),
    (4, 6), (6, 4),
    (5, 6), (6, 5),
    (5, 7), (7, 5),
    (6, 7), (7, 6),
}

_RAW_PAL8 = np.array([
    [0, 0, 0],
    [0, 0, 255],
    [255, 0, 0],
    [255, 0, 255],
    [0, 255, 0],
    [0, 255, 255],
    [255, 255, 0],
    [255, 255, 255],
], dtype=np.float32)


def _extract_indices(rgba: np.ndarray) -> np.ndarray:
    alpha = rgba[:, :, 3]
    rgb = rgba[:, :, :3].astype(np.float32)
    diff = rgb[:, :, None, :] - _RAW_PAL8[None, None, :, :]
    idx = np.argmin(np.sum(diff * diff, axis=3), axis=2).astype(np.uint8)
    idx[alpha < 128] = 255
    return idx


def _strip_ega_cast_shadow(tile_idx: np.ndarray) -> np.ndarray:
    """无损剥离原版左下与脚跟后拖出的 EGA 黑影块，100% 保护躯干/长袍/犬耳。"""
    body = (tile_idx > 0) & (tile_idx < 16)
    is_blk = tile_idx == 0

    h, w = 32, 32
    seen_ext = np.zeros((h, w), dtype=bool)
    q = deque()
    for yy in range(h):
        for xx in (0, w - 1):
            if tile_idx[yy, xx] == 255:
                seen_ext[yy, xx] = True
                q.append((yy, xx))
    for xx in range(w):
        for yy in (0, h - 1):
            if tile_idx[yy, xx] == 255 and not seen_ext[yy, xx]:
                seen_ext[yy, xx] = True
                q.append((yy, xx))
    while q:
        cy, cx = q.popleft()
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            ny, nx = cy + dy, cx + dx
            if 0 <= ny < h and 0 <= nx < w and not seen_ext[ny, nx] and tile_idx[ny, nx] == 255:
                seen_ext[ny, nx] = True
                q.append((ny, nx))
    interior_blk = is_blk & ~seen_ext & ~binary_dilation(seen_ext, structure=np.array([[0, 1, 0], [1, 1, 1], [0, 1, 0]], dtype=bool))

    pad_b = np.pad(body.astype(np.int32), ((1, 1), (1, 1)), mode="constant", constant_values=0)
    pad_0 = np.pad(is_blk.astype(np.int32), ((1, 1), (1, 1)), mode="constant", constant_values=0)
    b_dil8 = binary_dilation(body, structure=np.ones((3, 3), dtype=bool))
    _, xs_b = np.where(body)
    body_cx = float(np.mean(xs_b)) if len(xs_b) > 0 else 16.0

    keep = body | interior_blk
    for y in range(h):
        for x in range(w):
            if not is_blk[y, x] or keep[y, x]:
                continue
            py, px = y + 1, x + 1
            b4 = int(pad_b[py - 1, px] + pad_b[py + 1, px] + pad_b[py, px - 1] + pad_b[py, px + 1])
            b8 = int(sum(pad_b[py + dy, px + dx] for dy in (-1, 0, 1) for dx in (-1, 0, 1))) - int(body[y, x])
            k8 = int(sum(pad_0[py + dy, px + dx] for dy in (-1, 0, 1) for dx in (-1, 0, 1))) - 1
            has_body_above = pad_b[py - 1, px] > 0
            # 左下脚后拖影判定（收紧横纵判定，干净剔除侧视图左鞋跟后的多余黑楔）
            is_left_foot_shadow = (y >= 21) and (x <= body_cx + 1) and (b4 <= 1) and (not has_body_above)
            is_ext_shadow = (y >= 14) and (b4 == 0) and (k8 >= 2)
            if b4 >= 2 or (b8 >= 3 and not is_left_foot_shadow):
                keep[y, x] = True
            elif b_dil8[y, x] and not is_left_foot_shadow and not is_ext_shadow:
                keep[y, x] = True

    return np.where(keep, tile_idx, 255).astype(np.uint8)


def _dedither_sprite(tile_idx: np.ndarray, pal: np.ndarray) -> np.ndarray:
    """两轮全向（正交 + 斜向交织网点）棋盘格平顺融合，彻底清除蓝帽/斗篷/头巾斜格子纹且严保黑线。"""
    h, w = tile_idx.shape
    rgb = np.zeros((h, w, 3), dtype=np.float32)
    valid = tile_idx < 16
    rgb[valid] = pal[tile_idx[valid]]

    idx_pad = np.pad(tile_idx, ((1, 1), (1, 1)), mode="edge")
    in_dither = np.zeros((h, w), dtype=bool)
    dither_target = rgb.copy()
    for y in range(h):
        for x in range(w):
            ci = int(tile_idx[y, x])
            if ci in (0, 255):
                continue
            py, px = y + 1, x + 1
            n4 = [int(idx_pad[py - 1, px]), int(idx_pad[py + 1, px]), int(idx_pad[py, px - 1]), int(idx_pad[py, px + 1])]
            d4 = [int(idx_pad[py - 1, px - 1]), int(idx_pad[py - 1, px + 1]), int(idx_pad[py + 1, px - 1]), int(idx_pad[py + 1, px + 1])]
            o_partners = [nb for nb in n4 if nb != ci and (ci, nb) in CHAR_DITHER_PAIRS]
            d_partners = [nb for nb in d4 if nb != ci and (ci, nb) in CHAR_DITHER_PAIRS]
            all_p = o_partners + d_partners
            if all_p:
                top_nb = max(set(all_p), key=all_p.count)
                o_cnt = o_partners.count(top_nb)
                d_cnt = d_partners.count(top_nb)
                diag_same = sum(1 for db in d4 if db == ci)
                ortho_same = sum(1 for nb in n4 if nb == ci)
                is_ortho_chk = o_cnt >= 2 or (o_cnt == 1 and (diag_same >= 2 or d_cnt >= 2))
                is_diag_chk = (d_cnt >= 3) or (d_cnt >= 2 and ortho_same >= 1 and o_cnt >= 1)
                if is_ortho_chk or is_diag_chk:
                    in_dither[y, x] = True
                    dither_target[y, x] = (pal[ci] + pal[top_nb]) * 0.5

    # 只在棋盘格区内部对相邻棋盘点做柔和均值交融，边界保持干脆清晰
    cur = np.where(in_dither[:, :, None], dither_target, rgb)
    for _ in range(2):
        c_pad = np.pad(cur, ((1, 1), (1, 1), (0, 0)), mode="edge")
        d_pad = np.pad(in_dither.astype(np.float32), ((1, 1), (1, 1)), mode="constant", constant_values=0.0)
        nxt = cur.copy()
        for y in range(h):
            for x in range(w):
                if not in_dither[y, x]:
                    continue
                py, px = y + 1, x + 1
                ws, cs = 1.0, cur[y, x].copy()
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        if dy == 0 and dx == 0:
                            continue
                        if d_pad[py + dy, px + dx] > 0.5:
                            w_nb = 0.55 if (dy == 0 or dx == 0) else 0.35
                            ws += w_nb
                            cs += c_pad[py + dy, px + dx] * w_nb
                nxt[y, x] = cs / ws
        cur = nxt
    return cur


def _epx_2x_rgba(rgba: np.ndarray) -> np.ndarray:
    p_rgb = np.pad(rgba[:, :, :3], ((1, 1), (1, 1), (0, 0)), mode="edge")
    p_a = np.pad(rgba[:, :, 3:4], ((1, 1), (1, 1), (0, 0)), mode="constant", constant_values=0.0)
    p = np.concatenate([p_rgb, p_a], axis=2)

    def eq(px1, px2):
        a1 = px1[:, :, 3] > 64
        a2 = px2[:, :, 3] > 64
        return ((~a1) & (~a2)) | (a1 & a2 & (np.sum(np.abs(px1[:, :, :3] - px2[:, :, :3]), axis=2) < 28.0))

    C = p[1:-1, 1:-1]
    A = p[0:-2, 1:-1]
    B = p[1:-1, 2:]
    D = p[2:, 1:-1]
    L = p[1:-1, 0:-2]

    out = np.zeros((rgba.shape[0] * 2, rgba.shape[1] * 2, 4), dtype=np.float32)
    out[0::2, 0::2] = np.where((eq(L, A) & ~eq(L, B) & ~eq(A, D))[:, :, None], L, C)
    out[0::2, 1::2] = np.where((eq(A, B) & ~eq(A, D) & ~eq(L, B))[:, :, None], B, C)
    out[1::2, 0::2] = np.where((eq(L, D) & ~eq(L, B) & ~eq(A, D))[:, :, None], L, C)
    out[1::2, 1::2] = np.where((eq(D, B) & ~eq(A, D) & ~eq(L, B))[:, :, None], D, C)
    return out


def _premul_resize(rgba: np.ndarray, size: tuple[int, int]) -> np.ndarray:
    a = rgba[:, :, 3:4] / 255.0
    pm = np.concatenate([rgba[:, :, :3] * a, rgba[:, :, 3:4]], axis=2)
    chans = [
        np.array(Image.fromarray(np.clip(pm[:, :, k], 0, 255).astype(np.uint8), mode="L").resize(size, Image.Resampling.LANCZOS), dtype=np.float32)
        for k in range(4)
    ]
    out_pm = np.stack(chans, axis=2)
    a_r = np.maximum(out_pm[:, :, 3:4] / 255.0, 1e-4)
    rgb = np.where(out_pm[:, :, 3:4] > 1.0, np.clip(out_pm[:, :, :3] / a_r, 0.0, 255.0), 0.0)
    return np.dstack([rgb, np.clip(out_pm[:, :, 3], 0.0, 255.0)])


def _bilateral_region(rgb: np.ndarray, mask: np.ndarray, sigma_s: float = 2.2, sigma_c: float = 34.0, radius: int = 3) -> np.ndarray:
    h, w, _ = rgb.shape
    p_rgb = np.pad(rgb, ((radius, radius), (radius, radius), (0, 0)), mode="edge")
    p_msk = np.pad(mask.astype(np.float32), ((radius, radius), (radius, radius)), mode="constant", constant_values=0.0)
    num = np.zeros_like(rgb, dtype=np.float32)
    den = np.zeros((h, w), dtype=np.float32)
    inv_2s2 = 1.0 / (2.0 * sigma_s * sigma_s)
    inv_2c2 = 1.0 / (2.0 * sigma_c * sigma_c)
    for dy in range(-radius, radius + 1):
        for dx in range(-radius, radius + 1):
            ws = np.exp(-(dy * dy + dx * dx) * inv_2s2)
            nb = p_rgb[radius + dy:radius + dy + h, radius + dx:radius + dx + w]
            nm = p_msk[radius + dy:radius + dy + h, radius + dx:radius + dx + w]
            diff = nb - rgb
            dc2 = np.sum(diff * diff, axis=2) / 3.0
            wt = float(ws) * np.exp(-dc2 * inv_2c2) * nm
            num += nb * wt[:, :, None]
            den += wt
    return np.where((den > 1e-4)[:, :, None] & mask[:, :, None], num / np.maximum(den[:, :, None], 1e-4), rgb)


def _upscale_painterly_cell(tile_idx: np.ndarray, row: int, col: int) -> np.ndarray:
    clean_idx = _strip_ega_cast_shadow(tile_idx)
    is_dog = (row == 8 and col in (2, 3))
    pal = PAINTER_CHAR_PAL.copy()
    if is_dog:
        pal[1] = [108, 68, 42]    # 写实褐棕犬背/耳朵
        pal[5] = [178, 128, 82]   # 暖浅棕毛过渡
        pal[6] = [232, 200, 154]  # 奶黄鼻吻/肚腹
    else:
        pal[1] = [36, 82, 166]
        pal[2] = [166, 80, 44]
        pal[3] = [198, 96, 94]
        pal[4] = [44, 136, 88]
        pal[5] = [88, 160, 212]
        pal[6] = [232, 184, 128]
        pal[7] = [244, 235, 218]

    rgb32 = _dedither_sprite(clean_idx, pal)
    # 孤立洋红阴影点（idx=3 被白/肤 6/7 包围且非成片红衣）转为温润暖杏浅影，消除头巾/面部/白袍红斑
    pad32 = np.pad(clean_idx, ((1, 1), (1, 1)), mode="edge")
    for yy in range(32):
        for xx in range(32):
            if int(clean_idx[yy, xx]) == 3:
                nbs = [int(pad32[yy + 1 + dy, xx + 1 + dx]) for dy in (-1, 0, 1) for dx in (-1, 0, 1) if not (dy == 0 and dx == 0)]
                if nbs.count(3) <= 1 and (nbs.count(6) + nbs.count(7)) >= 3:
                    rgb32[yy, xx] = np.array([216.0, 168.0, 128.0], dtype=np.float32) if nbs.count(6) >= nbs.count(7) else np.array([224.0, 210.0, 194.0], dtype=np.float32)
    body32 = clean_idx < 16
    a32 = np.where(body32, 255.0, 0.0).astype(np.float32)

    eye32 = (clean_idx == 0) & (np.arange(32)[:, None] >= 4) & (np.arange(32)[:, None] <= 14)
    eye32 &= ~binary_dilation(clean_idx == 255, structure=np.ones((3, 3), dtype=bool))
    ink32 = (clean_idx == 0) & ~eye32

    # 1) 色彩重建：先以最近非黑填色填充黑线底层防止污染衣服/肤色，再结合 EPX 4× 连结斜向轮廓
    fill_valid = body32 & (clean_idx != 0)
    rgb_clean32 = rgb32.copy()
    if np.any(fill_valid) and np.any(~fill_valid):
        _, nn_idx = distance_transform_edt(~fill_valid, return_indices=True)
        nearest_rgb = rgb32[nn_idx[0], nn_idx[1]]
        rgb_clean32[~fill_valid] = nearest_rgb[~fill_valid]

    rgba_col32 = np.dstack([rgb_clean32, a32])
    up64 = _epx_2x_rgba(rgba_col32)
    epx128 = _epx_2x_rgba(up64)
    cub128 = _premul_resize(rgba_col32, (128, 128))
    mix128 = epx128 * 0.48 + cub128 * 0.52
    hi256 = _premul_resize(mix128, (256, 256))

    # 2) 平滑矢量化剪影（保留立体轮廓曲线但杜绝软糊外晕）
    a_sil = gaussian_filter(hi256[:, :, 3] / 255.0, sigma=2.1, mode="constant")
    a_curve = np.clip((a_sil - 0.38) / 0.20, 0.0, 1.0)
    inside = a_curve >= 0.40
    d_in = distance_transform_edt(inside).astype(np.float32)

    # 3) 保边双边水彩匀色：各服饰/皮肤/帽饰各自内部润泽平滑，绝不把红巾色糊到白帽兜或金发上
    rgb256 = _bilateral_region(hi256[:, :, :3].copy(), inside, sigma_s=2.3, sigma_c=30.0, radius=3)

    # 4) 温和左上受光与体积起伏
    yy256, xx256 = np.mgrid[0:256, 0:256].astype(np.float32)
    xn = (xx256 - 128.0) / 128.0
    yn = (yy256 - 128.0) / 128.0
    gx_s = sobel(d_in, axis=1, mode="nearest")
    gy_s = sobel(d_in, axis=0, mode="nearest")
    sun_catch = np.clip((-gx_s * 0.55 - gy_s * 0.80) * 0.12, -0.04, 0.07)
    vol_dome = np.clip(d_in / 26.0, 0.0, 1.0) * 0.05
    shade = np.clip(1.0 + sun_catch + vol_dome + 0.05 * (-xn * 0.35 - yn * 0.75), 0.88, 1.11)
    rgb256 = np.where(inside[:, :, None], np.clip(rgb256 * shade[:, :, None], 0.0, 250.0), rgb256)

    # 5) EPX 连贯内描边：用 EPX 4× 自动连通 45° 斜线（彻底消灭断续黑色虚线点），再温和抗锯齿细描
    ink_rgba32 = np.zeros((32, 32, 4), dtype=np.float32)
    ink_rgba32[:, :, :3] = 255.0
    ink_rgba32[:, :, 3] = np.where(ink32, 255.0, 0.0)
    ink_epx128 = _epx_2x_rgba(_epx_2x_rgba(ink_rgba32))
    ink256 = np.array(
        Image.fromarray(np.clip(ink_epx128[:, :, 3], 0, 255).astype(np.uint8), mode="L").resize((256, 256), Image.Resampling.BILINEAR),
        dtype=np.float32,
    ) / 255.0
    ink256 = gaussian_filter(ink256, sigma=0.78, mode="constant")
    seam_w = np.clip((ink256 - 0.22) / 0.28, 0.0, 1.0) * inside.astype(np.float32)
    seam_col = np.array([36.0, 26.0, 26.0], dtype=np.float32)[None, None, :]
    rgb256 = rgb256 * (1.0 - seam_w[:, :, None] * 0.86) + seam_col * (seam_w[:, :, None] * 0.86)

    # 6) 清晰利落的外轮廓细黑栗墨线（足额不发灰，丝滑不锯齿）
    outline_w = np.clip(1.0 - (d_in - 0.8) / 2.2, 0.0, 1.0) * (0.86 + 0.12 * np.clip((yn + 1.0) * 0.5, 0.0, 1.0))
    outline_rgb = np.array([36.0, 25.0, 25.0], dtype=np.float32)[None, None, :]
    rgb256 = np.where(inside[:, :, None], rgb256 * (1.0 - outline_w[:, :, None]) + outline_rgb * outline_w[:, :, None], outline_rgb)

    # 7) 清晰五官眼眸保留
    eye_hi = gaussian_filter(
        np.array(Image.fromarray((eye32.astype(np.uint8) * 255), mode="L").resize((256, 256), Image.Resampling.BILINEAR), dtype=np.float32) / 255.0,
        sigma=0.75,
        mode="constant",
    )
    eye_w = np.clip((eye_hi - 0.36) / 0.28, 0.0, 1.0)
    rgb256 = rgb256 * (1.0 - eye_w[:, :, None]) + np.array([28.0, 19.0, 21.0], dtype=np.float32)[None, None, :] * eye_w[:, :, None]

    out128_raw = _premul_resize(np.dstack([rgb256, a_curve * 255.0]), (128, 128))
    # 严保原版 1:1 比例（不做纵向拉长或横向压窄），仅确保脚底不越出 128×128 采样保护边
    ay, _ = np.where(out128_raw[:, :, 3] > 28)
    if len(ay) == 0:
        return np.zeros((128, 128, 4), dtype=np.uint8)
    shift_y = min(0, 124 - int(ay.max()))
    shift_y = max(shift_y, -int(ay.min()) + 2)
    if shift_y != 0:
        shifted = np.zeros_like(out128_raw)
        if shift_y < 0:
            shifted[:128 + shift_y] = out128_raw[-shift_y:]
        else:
            shifted[shift_y:] = out128_raw[:128 - shift_y]
        out128_raw = shifted
    return np.clip(np.round(out128_raw), 0, 255).astype(np.uint8)


def _norm_from_char(cell: np.ndarray) -> np.ndarray:
    h, w, _ = cell.shape
    _, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    cx_n = (xx - 64.0) / 48.0
    a = cell[:, :, 3].astype(np.float32) / 255.0
    solid = a >= 0.35
    d_dom = np.clip(distance_transform_edt(solid).astype(np.float32) / 14.0, 0.0, 1.0)
    lum = (0.299 * cell[:, :, 0] + 0.587 * cell[:, :, 1] + 0.114 * cell[:, :, 2]) / 255.0
    cyl = np.clip(1.0 - cx_n * cx_n * 0.20, 0.58, 1.0)
    h_map = gaussian_filter(np.where(solid, 0.32 + 0.30 * np.sqrt(d_dom) + 0.22 * lum * cyl, 0.0).astype(np.float32), sigma=1.6, mode="nearest")

    gx = sobel(h_map, axis=1, mode="nearest") * (1.35 / 8.0)
    gy = sobel(h_map, axis=0, mode="nearest") * (1.35 / 8.0)
    nx, ny, nz = -gx, gy, np.ones_like(h_map)
    n = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6
    out = np.empty((h, w, 4), dtype=np.uint8)
    out[:, :, 0] = np.clip(np.round((nx / n * 0.5 + 0.5) * 255.0), 0, 255).astype(np.uint8)
    out[:, :, 1] = np.clip(np.round((ny / n * 0.5 + 0.5) * 255.0), 0, 255).astype(np.uint8)
    out[:, :, 2] = np.clip(np.round((nz / n * 0.5 + 0.5) * 255.0), 0, 255).astype(np.uint8)
    out[:, :, 3] = np.where(solid, 255, 0).astype(np.uint8)
    return out


def build_hd_chars_sheet(
    src_path: str = SRC_CHARS,
    out_dir: str = HD_SHEETS,
    write_master: bool = True,
) -> str:
    src = np.array(Image.open(src_path).convert("RGBA"))
    idx_all = _extract_indices(src)
    rows, cols = idx_all.shape[0] // 32, idx_all.shape[1] // 32
    tile = 128

    alb_out = np.zeros((rows * tile, cols * tile, 4), dtype=np.uint8)
    nrm_out = np.zeros((rows * tile, cols * tile, 4), dtype=np.uint8)

    for r in range(rows):
        for c in range(cols):
            t32 = idx_all[r * 32:(r + 1) * 32, c * 32:(c + 1) * 32]
            frame = _upscale_painterly_cell(t32, r, c)
            dy, dx = r * tile, c * tile
            alb_out[dy:dy + tile, dx:dx + tile] = frame
            nrm_out[dy:dy + tile, dx:dx + tile] = _norm_from_char(frame)

    if write_master:
        os.makedirs(ASSETS_DIR, exist_ok=True)
        Image.fromarray(alb_out, mode="RGBA").save(os.path.join(ASSETS_DIR, "chars_hd_master.png"), optimize=True)
        Image.fromarray(nrm_out, mode="RGBA").save(os.path.join(ASSETS_DIR, "chars_hd_nrm_master.png"), optimize=True)

    os.makedirs(out_dir, exist_ok=True)
    p_alb = os.path.join(out_dir, "chars.png")
    p_nrm = os.path.join(out_dir, "chars_nrm.png")
    Image.fromarray(alb_out, mode="RGBA").save(p_alb, optimize=True)
    Image.fromarray(nrm_out, mode="RGBA").save(p_nrm, optimize=True)
    return p_alb


if __name__ == "__main__":
    import sys
    if "--gaiden" in sys.argv:
        p = build_hd_chars_sheet(GAIDEN_SRC_CHARS, GAIDEN_HD_SHEETS, write_master=False)
        print("Built Gaiden HD-2D painterly chars sheet:", p)
    else:
        p = build_hd_chars_sheet()
        print("Built classic HD-2D painterly chars sheet:", p)
        if "--all" in sys.argv and os.path.exists(GAIDEN_SRC_CHARS):
            pg = build_hd_chars_sheet(GAIDEN_SRC_CHARS, GAIDEN_HD_SHEETS, write_master=False)
            print("Built Gaiden HD-2D painterly chars sheet:", pg)
