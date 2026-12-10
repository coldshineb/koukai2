"""paint_sea.py — 大航海时代 II 航海视觉资产合成器

由高精度原画母版 (tools/art_sources/*.png) 与多面体高分程序化地形结合生成：
  1. 航行船只图集 (sea_ships.png + _nrm.png)：8×4 共 32 帧 128×128（三角帆轻船 / 三桅大卡拉克，含微风鼓帆动画与红/绿船队区分）
  2. 红/蓝港口 2×2 巴洛克金框海港纹章 (0x74..0x7b)
  3. 雕刻感高山雪峰与花岗岩岭 (0x34..0x3f) 及海岸悬崖 (0x29..0x2f, 0x63)
  4. 吉萨金字塔与狮身人面像 (0x71)、2×2 补给村落 (0x7c..0x7f)、暗礁 (0x30)、冰山 (0x31)
"""
import os
import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates, sobel

ART_SOURCES_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "art_sources")


def _norm_from_height(h_map: np.ndarray, elev_map: np.ndarray, strength: float = 2.6) -> np.ndarray:
    gx = sobel(h_map.astype(np.float32), axis=1, mode="nearest") * (strength / 8.0)
    gy = sobel(h_map.astype(np.float32), axis=0, mode="nearest") * (strength / 8.0)
    nx = -gx
    ny = gy
    nz = np.ones_like(h_map, dtype=np.float32)
    n = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6
    out = np.empty((*h_map.shape, 4), dtype=np.uint8)
    out[:, :, 0] = np.clip(np.round((nx / n * 0.5 + 0.5) * 255.0), 0, 255).astype(np.uint8)
    out[:, :, 1] = np.clip(np.round((ny / n * 0.5 + 0.5) * 255.0), 0, 255).astype(np.uint8)
    out[:, :, 2] = np.clip(np.round((nz / n * 0.5 + 0.5) * 255.0), 0, 255).astype(np.uint8)
    out[:, :, 3] = np.clip(np.round(elev_map * 255.0), 0, 255).astype(np.uint8)
    return out


def _premul_resize(im: Image.Image, size: tuple[int, int]) -> Image.Image:
    """Premultiplied LANCZOS resize to prevent dark or bright fringe bleed on alpha edges."""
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


def _load_asset(name: str) -> Image.Image:
    return Image.open(os.path.join(ART_SOURCES_DIR, name)).convert("RGBA")


def _wind_wave_warp(rgba: np.ndarray, dir_idx: int) -> np.ndarray:
    """Apply subtle sail wind-billow & wave-swell displacement for anim=1 ship frame."""
    h, w, _ = rgba.shape
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    yn = yy / h
    sail_weight = np.clip((0.76 - yn) / 0.45, 0.0, 1.0)
    wind_dir = -1.0 if dir_idx == 3 else 1.0
    dx = np.sin(yn * np.pi * 2.1) * sail_weight * 1.45 * wind_dir
    dy = np.full_like(yy, 0.85) - sail_weight * 0.45

    src_y = np.clip(yy + dy, 0.0, h - 1.0)
    src_x = np.clip(xx - dx, 0.0, w - 1.0)

    a = rgba[:, :, 3].astype(np.float32) / 255.0
    pm = np.empty_like(rgba, dtype=np.float32)
    pm[:, :, :3] = rgba[:, :, :3].astype(np.float32) * a[:, :, None]
    pm[:, :, 3] = rgba[:, :, 3].astype(np.float32)

    warped = np.stack([map_coordinates(pm[:, :, k], [src_y, src_x], order=1, mode="constant", cval=0.0) for k in range(4)], axis=2)
    wa = np.maximum(warped[:, :, 3:4] / 255.0, 1e-4)
    w_rgb = np.where(warped[:, :, 3:4] > 1.0, np.clip(warped[:, :, :3] / wa, 0.0, 255.0), 0.0)
    return np.dstack([w_rgb, np.clip(warped[:, :, 3], 0.0, 255.0)]).astype(np.uint8)


def paint_ships_atlas(out_dir: str) -> str:
    """生成全高清 1024×512 sea_ships.png + sea_ships_nrm.png (8×4 × 128×128)。"""
    tile_size = 128
    cols, rows = 8, 4
    alb_out = np.zeros((rows * tile_size, cols * tile_size, 4), dtype=np.uint8)
    nrm_out = np.zeros((rows * tile_size, cols * tile_size, 4), dtype=np.uint8)

    yy, xx = np.mgrid[0:tile_size, 0:tile_size].astype(np.float32)
    cx_n = (xx - 64.0) / 48.0

    for r in range(rows):
        fleet = "ai" if r >= 2 else "pl"
        cls_name = "carrack" if (r % 2) == 1 else "caravel"
        im_stern = _load_asset(f"ship_{cls_name}_stern_{fleet}.png")
        im_east = _load_asset(f"ship_{cls_name}_east_{fleet}.png")
        im_bow = _load_asset(f"ship_{cls_name}_bow_{fleet}.png")
        im_west = im_east.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
        dir_imgs = (im_stern, im_east, im_bow, im_west)

        for c in range(cols):
            dir_idx = c // 2
            anim = c % 2
            arr = np.array(dir_imgs[dir_idx], dtype=np.uint8)
            if anim == 1:
                arr = _wind_wave_warp(arr, dir_idx)

            a128 = arr[:, :, 3].astype(np.float32) / 255.0
            solid = a128 >= 0.35
            lum = (0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]) / 255.0
            cyl = np.clip(1.0 - cx_n * cx_n * 0.25, 0.5, 1.0)
            h128 = np.where(solid, 0.36 + 0.44 * lum * cyl, 0.0).astype(np.float32)
            h128 = gaussian_filter(h128, sigma=0.9, mode="nearest")
            nrm128 = _norm_from_height(h128, solid.astype(np.float32), strength=3.1)

            dy, dx = r * tile_size, c * tile_size
            alb_out[dy:dy + tile_size, dx:dx + tile_size] = arr
            nrm_out[dy:dy + tile_size, dx:dx + tile_size] = nrm128

    p_alb = os.path.join(out_dir, "sea_ships.png")
    p_nrm = os.path.join(out_dir, "sea_ships_nrm.png")
    Image.fromarray(alb_out, mode="RGBA").save(p_alb, optimize=True)
    Image.fromarray(nrm_out, mode="RGBA").save(p_nrm, optimize=True)
    return p_alb


def paint_port_citadel_2x2(is_islamic: bool) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """加载微缩手绘沿海海港小镇母版 (128×128 RGBA)，生成立体屋脊法线与灯塔/灯窗暖色夜景微光。"""
    src_im = _premul_resize(_load_asset("crest_is.png" if is_islamic else "crest_eu.png"), (128, 128))
    arr = np.array(src_im, dtype=np.float32)
    a = arr[:, :, 3] / 255.0
    solid = a > 0.25

    lum = (0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]) / 255.0
    elev = gaussian_filter(np.where(solid, 0.38 + 0.36 * lum, 0.0).astype(np.float32), sigma=1.0)
    nrm = _norm_from_height(gaussian_filter(np.where(solid, 0.28 + 0.62 * lum, 0.14).astype(np.float32), sigma=0.85), elev, strength=2.6)

    # 提取灯塔顶部暖灯与小屋暖橙灯窗发光区域，在黄昏/夜晚亮起温润灯火
    r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]
    warm_lamp = solid & (r > 195.0) & (g > 135.0) & (b < 110.0)
    em128 = np.clip(gaussian_filter(warm_lamp.astype(np.float32), sigma=1.4) * 0.85, 0.0, 0.65).astype(np.float32)
    return np.clip(arr, 0, 255).astype(np.uint8), nrm, em128


def paint_mountain_tile(
    t_id: int,
    grass_rgb: np.ndarray,
    snow_rgb: np.ndarray,
    tile_idx16: np.ndarray,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """为 0x34..0x3f 高山峻岭/雪峰雕刻锐利多面体岩脊、阳面石灰岩、阴面冷靛蓝与清晰雪顶 (256->64)。"""
    is_snow_peak = t_id in {0x34, 0x35, 0x38, 0x39}
    # 按原始 16x16 砖非绿像素定义山体范围，边缘保持平滑，内部则保留锐利多面折线
    rock_16 = ((tile_idx16 != 13) & (tile_idx16 != 14) & ~((tile_idx16 == 0) & (np.roll(tile_idx16 == 13, 1, axis=0) | np.roll(tile_idx16 == 14, 1, axis=0)))).astype(np.float32)
    rock_256 = np.array(Image.fromarray((rock_16 * 255).astype(np.uint8)).resize((256, 256), Image.Resampling.BILINEAR), dtype=np.float32) / 255.0
    rock_256 = gaussian_filter(rock_256, sigma=3.4, mode="nearest")

    yy, xx = np.mgrid[0:256, 0:256].astype(np.float32)
    u = xx / 256.0
    v = yy / 256.0

    # 寻找原始岩体局部中心以定位主峰与副峰，确保与原版 2x2/1x1 山脉构图呼应
    w_sum = float(np.sum(rock_16)) + 1e-5
    gy_c = float(np.sum(np.mgrid[0:16, 0:16][0] * rock_16)) / w_sum / 16.0
    gx_c = float(np.sum(np.mgrid[0:16, 0:16][1] * rock_16)) / w_sum / 16.0
    cx0 = 0.50 if w_sum < 10 else float(np.clip(gx_c, 0.28, 0.72))
    cy0 = 0.50 if w_sum < 10 else float(np.clip(gy_c, 0.28, 0.72))

    # 确定性构造 2~3 座锐利多面体角峰（每座峰带折线主脊 + 锋利阴阳面切割）
    rng = np.random.default_rng(1009 + t_id * 97)
    peaks = [(cx0, cy0 - 0.04, 1.00, 0.52)]
    for k in range(2):
        ox = float(np.clip(cx0 + rng.uniform(-0.26, 0.26), 0.16, 0.84))
        oy = float(np.clip(cy0 + rng.uniform(-0.22, 0.24), 0.18, 0.84))
        peaks.append((ox, oy, rng.uniform(0.68, 0.88), rng.uniform(0.38, 0.52)))

    h_facet = np.zeros((256, 256), dtype=np.float32)
    sun_facet = np.zeros((256, 256), dtype=np.float32)
    ridge_seam = np.zeros((256, 256), dtype=np.float32)
    for px, py, ph, rad in peaks:
        dx = u - px
        dy = v - py
        # 弯曲刀锋山脊中心线（S 形折线脊）
        spine_off = dx - (dy * 0.22 + np.sin(dy * 12.0 + px * 9.0) * 0.032)
        dist = np.abs(spine_off) * 1.45 + np.abs(dy) * 0.92 + np.hypot(dx, dy) * 0.45
        # 增加横向支脊切面，塑造立体岩石棱面
        spur = np.abs(np.sin(dx * 16.0 - dy * 10.0 + py * 7.0)) * 0.055
        pk_h = np.clip((1.0 - (dist + spur) / rad) * ph, 0.0, 1.0)
        # 在像素归属此更高峰处更新锐利光照平面（右侧/东侧亮面，左侧/西侧阴面）
        mask_win = pk_h > h_facet
        h_facet = np.where(mask_win, pk_h, h_facet)
        # 锐利分水岭阴阳切面（过渡仅约 3 像素宽，形成手绘硬朗岩面）
        is_east_lit = np.clip(0.5 + spine_off * 32.0 + (dy - 0.05) * -2.2, 0.0, 1.0)
        facet_tex = 0.72 + 0.28 * np.clip(0.5 + np.sin(dx * 28.0 + dy * 18.0) * 0.45, 0.0, 1.0)
        pk_sun = (0.18 + 0.82 * is_east_lit) * facet_tex
        sun_facet = np.where(mask_win, pk_sun, sun_facet)
        ridge_seam = np.maximum(ridge_seam, np.exp(-((spine_off / 0.016) ** 2)) * np.clip(pk_h * 2.2, 0.0, 1.0))

    # 融合边界连通度 rock_256，确保多块拼接山脉边界连通、边缘平滑退入森林草地
    skirt = np.clip((rock_256 - 0.12) / 0.42, 0.0, 1.0)
    skirt = skirt * skirt * (3.0 - 2.0 * skirt)
    h256 = np.clip((h_facet * 0.82 + rock_256 * 0.28) * skirt, 0.0, 1.0)

    # 岩石层理纹理与陡峭褶皱微明暗
    strata = np.sin(v * 34.0 + h256 * 12.0 + u * 5.0) * 0.5 + 0.5
    slope_sun = np.clip(sun_facet * 0.82 + strata * 0.18, 0.10, 1.0)

    rock_sh = np.array([62.0, 68.0, 86.0], dtype=np.float32) if is_snow_peak else np.array([76.0, 66.0, 60.0], dtype=np.float32)
    rock_mid = np.array([108.0, 114.0, 130.0], dtype=np.float32) if is_snow_peak else np.array([128.0, 112.0, 94.0], dtype=np.float32)
    rock_hi = np.array([162.0, 166.0, 176.0], dtype=np.float32) if is_snow_peak else np.array([186.0, 162.0, 126.0], dtype=np.float32)
    t_m = np.clip(slope_sun * 2.0, 0.0, 1.0)[:, :, None]
    t_h = np.clip((slope_sun - 0.5) * 2.0, 0.0, 1.0)[:, :, None]
    mtn_rgb = rock_sh[None, None, :] * (1.0 - t_m) + rock_mid[None, None, :] * t_m
    mtn_rgb = mtn_rgb * (1.0 - t_h) + rock_hi[None, None, :] * t_h

    # 山脊刻画微妙冷硬岩棱与沟壑深影
    crevice = np.clip(ridge_seam * 0.25 + np.clip(0.38 - h256, 0.0, 0.38) * 0.45, 0.0, 0.38)
    mtn_rgb = mtn_rgb * (1.0 - crevice[:, :, None] * 0.35) + rock_sh[None, None, :] * (crevice[:, :, None] * 0.35)

    if is_snow_peak:
        # 清晰锐利的冰川雪线与山脊舌状积雪
        snow_line = 0.44 - np.sin(u * 22.0 + v * 9.0) * 0.055 - ridge_seam * 0.08
        snow_cap = np.clip((h256 - snow_line) / 0.065, 0.0, 1.0)
        snow_sh = np.array([148.0, 174.0, 210.0], dtype=np.float32)
        snow_hi = snow_rgb.astype(np.float32)
        cap_rgb = snow_sh[None, None, :] * (1.0 - slope_sun[:, :, None]) + snow_hi[None, None, :] * slope_sun[:, :, None]
        mtn_rgb = mtn_rgb * (1.0 - snow_cap[:, :, None]) + cap_rgb * snow_cap[:, :, None]

    # 山体脚坡森林植被渐退衔接
    mtn_mask = np.clip((h256 - 0.06) / 0.16, 0.0, 1.0)
    mtn_mask = mtn_mask * mtn_mask * (3.0 - 2.0 * mtn_mask)
    foothill_rgb = grass_rgb.astype(np.float32) * 0.88 + rock_sh * 0.12
    bg_rgb = np.broadcast_to(grass_rgb[None, None, :], (256, 256, 3)).astype(np.float32)
    comp256 = bg_rgb * (1.0 - skirt[:, :, None] * 0.35) + foothill_rgb[None, None, :] * (skirt[:, :, None] * 0.35)
    comp256 = comp256 * (1.0 - mtn_mask[:, :, None]) + mtn_rgb * mtn_mask[:, :, None]

    alb64 = np.array(Image.fromarray(np.clip(comp256, 0, 255).astype(np.uint8)).resize((64, 64), Image.Resampling.LANCZOS), dtype=np.uint8)
    h64 = np.array(Image.fromarray(np.clip(h256 * 255.0, 0, 255).astype(np.uint8)).resize((64, 64), Image.Resampling.BILINEAR), dtype=np.float32) / 255.0
    m64 = np.array(Image.fromarray(np.clip(mtn_mask * 255.0, 0, 255).astype(np.uint8)).resize((64, 64), Image.Resampling.BILINEAR), dtype=np.float32) / 255.0

    # 山脚边缘依然输出 0.25 (Forest 生态标签) 让植被无缝攀附山脚，山体中上部输出 0.45 / 0.78
    biome = np.where(m64 < 0.32, 0.25, 0.78 if is_snow_peak else 0.45).astype(np.float32)
    elev = np.clip(0.14 * (1.0 - m64) + h64 * 0.82, 0.14, 0.92).astype(np.float32)
    nrm64 = _norm_from_height(h64 * 0.78 + 0.14, elev, strength=3.1)
    return alb64, nrm64, biome


def paint_rocky_coast_tile(
    t_id: int,
    grass_rgb: np.ndarray,
    deep_ocean_rgb: np.ndarray,
    shallow_ocean_rgb: np.ndarray,
    foam_rgb: np.ndarray,
    tile_idx16: np.ndarray,
    is_water_16: np.ndarray,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """高清重绘 0x29..0x2f / 0x63 海岸悬崖与礁石壁垒 (256->64)，消除零碎黑褐像素块并保持海岸线精确拟合。"""
    S = 256
    land_16 = ~is_water_16
    land_256 = np.repeat(np.repeat(land_16.astype(np.float32), 16, axis=0), 16, axis=1)
    land_smooth = gaussian_filter(land_256, sigma=6.5, mode="nearest")
    m_land256 = land_smooth >= 0.48
    m_land_soft = np.clip((land_smooth - 0.30) / 0.40, 0.0, 1.0)
    m_water_soft = 1.0 - m_land_soft

    # 分离内部森林草地 (13, 14) 与临海悬崖岩石带
    green_16 = ((tile_idx16 == 13) | (tile_idx16 == 14)) & land_16
    green_256 = gaussian_filter(np.repeat(np.repeat(green_16.astype(np.float32), 16, axis=0), 16, axis=1), sigma=6.0, mode="nearest")
    green_w = np.clip((green_256 - 0.25) / 0.50, 0.0, 1.0)
    green_w = green_w * green_w * (3.0 - 2.0 * green_w)

    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
    u, v = xx / S, yy / S
    seed = (t_id * 29 + 5) * 0.41
    # 计算海陆距离，构建临海层理玄武岩与暖石灰岩崖壁
    dist_water_px = distance_transform_edt(m_land256).astype(np.float32)
    dist_land_px = distance_transform_edt(~m_land256).astype(np.float32)

    strata = np.sin(v * 26.0 + np.sin(u * 14.0 + seed) * 1.4) * 0.5 + 0.5
    fissure = np.sin(u * 30.0 - v * 12.0 + seed * 1.3) * 0.5 + 0.5
    sun_rock = np.clip(0.32 + 0.46 * strata + 0.22 * fissure, 0.12, 1.0)

    cliff_dark = np.array([74.0, 72.0, 76.0], dtype=np.float32)
    cliff_mid = np.array([124.0, 114.0, 98.0], dtype=np.float32)
    cliff_hi = np.array([168.0, 152.0, 126.0], dtype=np.float32)
    t_c1 = np.clip(sun_rock * 2.0, 0.0, 1.0)[:, :, None]
    t_c2 = np.clip((sun_rock - 0.5) * 2.0, 0.0, 1.0)[:, :, None]
    cliff_rgb = cliff_dark[None, None, :] * (1.0 - t_c1) + cliff_mid[None, None, :] * t_c1
    cliff_rgb = cliff_rgb * (1.0 - t_c2) + cliff_hi[None, None, :] * t_c2
    # 临近水线下方 10px 处深色湿润礁石带
    wet_rim = np.clip(1.0 - dist_water_px / 11.0, 0.0, 1.0)
    cliff_rgb = cliff_rgb * (1.0 - wet_rim[:, :, None] * 0.42) + cliff_dark[None, None, :] * (wet_rim[:, :, None] * 0.42)

    grass_col = np.broadcast_to(grass_rgb[None, None, :], (S, S, 3)).astype(np.float32)
    land_rgb = cliff_rgb * (1.0 - green_w[:, :, None]) + grass_col * green_w[:, :, None]

    # 浅水礁石大陆架与清晰白浪花
    shelf_mix = np.clip(1.0 - dist_land_px / 68.0, 0.0, 1.0) ** 1.35
    foam_band = np.exp(-((dist_land_px - 5.5) / 4.8) ** 2) * 0.34
    water_col = deep_ocean_rgb[None, None, :] * (1.0 - shelf_mix[:, :, None] * 0.78) + shallow_ocean_rgb[None, None, :] * (shelf_mix[:, :, None] * 0.78)
    water_col = water_col * (1.0 - foam_band[:, :, None]) + foam_rgb[None, None, :] * foam_band[:, :, None]

    comp256 = land_rgb * m_land_soft[:, :, None] + water_col * m_water_soft[:, :, None]
    h256 = np.where(m_land256, np.clip(0.24 + (1.0 - green_w) * (0.28 + sun_rock * 0.30) + green_w * 0.14, 0.0, 0.85), 0.06).astype(np.float32)

    alb64 = np.array(Image.fromarray(np.clip(comp256, 0, 255).astype(np.uint8)).resize((64, 64), Image.Resampling.LANCZOS), dtype=np.uint8)
    m_water64 = np.array(Image.fromarray(np.clip(m_water_soft * 255.0, 0, 255).astype(np.uint8)).resize((64, 64), Image.Resampling.BILINEAR), dtype=np.float32) / 255.0
    h64 = np.array(Image.fromarray(np.clip(h256 * 255.0, 0, 255).astype(np.uint8)).resize((64, 64), Image.Resampling.BILINEAR), dtype=np.float32) / 255.0
    gw64 = np.array(Image.fromarray(np.clip(green_w * 255.0, 0, 255).astype(np.uint8)).resize((64, 64), Image.Resampling.BILINEAR), dtype=np.float32) / 255.0

    # 水域 0.0；草地森林 0.25；岩石陡崖 0.45
    biome64 = np.where(m_water64 > 0.55, 0.0, np.where(gw64 > 0.45, 0.25, 0.45)).astype(np.float32)
    elev64 = np.clip(np.where(m_water64 > 0.55, 0.06, h64), 0.06, 0.88).astype(np.float32)
    nrm64 = _norm_from_height(h64, elev64, strength=2.6)
    return alb64, nrm64, m_water64, biome64


def paint_landmark_tile(
    t_id: int,
    grass_rgb: np.ndarray,
    sand_rgb: np.ndarray,
    deep_ocean_rgb: np.ndarray,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray] | None:
    """加载高精度手绘地标母版：金字塔狮身人面像 (0x71)、2×2 沿海补给村落 (0x7c..0x7f)、暗礁 (0x30)、冰山 (0x31)。
    返回 (alb_64, nrm_64, water_64, em_64, biome_64)。"""
    if t_id == 0x71:  # 吉萨金字塔与狮身人面像
        im = _premul_resize(_load_asset("sphinx_0x71.png"), (64, 64))
        arr = np.array(im, dtype=np.float32)
        a = arr[:, :, 3:4] / 255.0
        bg = np.broadcast_to(sand_rgb[None, None, :], (64, 64, 3)).astype(np.float32)
        alb64 = np.clip(bg * (1.0 - a) + arr[:, :, :3] * a, 0, 255).astype(np.uint8)
        lum = (0.299 * alb64[:, :, 0] + 0.587 * alb64[:, :, 1] + 0.114 * alb64[:, :, 2]) / 255.0
        solid = a[:, :, 0] > 0.35
        elev = gaussian_filter(np.where(solid, 0.32 + 0.42 * lum, 0.10).astype(np.float32), sigma=0.95)
        nrm64 = _norm_from_height(np.where(solid, lum, 0.25), elev, strength=2.6)
        biome64 = np.where(solid, 0.95, 0.62).astype(np.float32)
        return alb64, nrm64, np.zeros((64, 64), dtype=np.float32), np.zeros((64, 64), dtype=np.float32), biome64

    if t_id in {0x7c, 0x7d, 0x7e, 0x7f}:  # 2×2 沿海补给村落 (code 0x11: TL=0x7c, TR=0x7d, BL=0x7e, BR=0x7f)
        vil128 = _premul_resize(_load_asset("village_2x2.png"), (128, 128))
        qy, qx = divmod(t_id - 0x7c, 2)
        q_arr = np.array(vil128, dtype=np.float32)[qy * 64:(qy + 1) * 64, qx * 64:(qx + 1) * 64]
        a = q_arr[:, :, 3:4] / 255.0
        bg = np.broadcast_to(grass_rgb[None, None, :], (64, 64, 3)).astype(np.float32)
        alb64 = np.clip(bg * (1.0 - a) + q_arr[:, :, :3] * a, 0, 255).astype(np.uint8)
        lum = (0.299 * alb64[:, :, 0] + 0.587 * alb64[:, :, 1] + 0.114 * alb64[:, :, 2]) / 255.0
        solid = a[:, :, 0] > 0.32
        elev = gaussian_filter(np.where(solid, 0.35 + 0.30 * lum, 0.14).astype(np.float32), sigma=0.95)
        nrm64 = _norm_from_height(np.where(solid, lum, 0.25), elev, strength=2.4)
        # 提取村落窗户/小路暖色低辉光
        r, g, b = q_arr[:, :, 0], q_arr[:, :, 1], q_arr[:, :, 2]
        warm_win = solid & (r > 195.0) & (g > 130.0) & (b < 110.0)
        em64 = gaussian_filter(warm_win.astype(np.float32), sigma=1.1) * 0.45
        biome64 = np.where(solid, 0.95, 0.25).astype(np.float32)
        return alb64, nrm64, np.zeros((64, 64), dtype=np.float32), em64.astype(np.float32), biome64

    if t_id == 0x30:  # 暗礁
        im = _premul_resize(_load_asset("reef_0x30.png"), (64, 64))
        arr = np.array(im, dtype=np.float32)
        a = arr[:, :, 3:4] / 255.0
        bg = np.broadcast_to(deep_ocean_rgb[None, None, :], (64, 64, 3)).astype(np.float32)
        alb64 = np.clip(bg * (1.0 - a) + arr[:, :, :3] * a, 0, 255).astype(np.uint8)
        r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]
        # 露出水面的褐色/深青岩石体 (b 未远超 r)，而环绕翡翠浅水则保留水属性
        is_rock = (a[:, :, 0] > 0.45) & (b < r + 28.0) & ~((r > 205.0) & (b > 205.0))
        rock_soft = gaussian_filter(is_rock.astype(np.float32), sigma=0.75)
        lum = (0.299 * alb64[:, :, 0] + 0.587 * alb64[:, :, 1] + 0.114 * alb64[:, :, 2]) / 255.0
        elev = gaussian_filter(rock_soft * 0.48, sigma=0.95)
        nrm64 = _norm_from_height(lum * (a[:, :, 0] > 0.25), elev, strength=2.6)
        water64 = np.clip(1.0 - rock_soft, 0.0, 1.0)
        biome64 = np.where(rock_soft > 0.40, 0.45, 0.08).astype(np.float32)
        return alb64, nrm64, water64, np.zeros((64, 64), dtype=np.float32), biome64

    if t_id == 0x31:  # 极地冰山
        im = _premul_resize(_load_asset("iceberg_0x31.png"), (64, 64))
        arr = np.array(im, dtype=np.float32)
        a = arr[:, :, 3:4] / 255.0
        bg = np.broadcast_to(deep_ocean_rgb[None, None, :], (64, 64, 3)).astype(np.float32)
        alb64 = np.clip(bg * (1.0 - a) + arr[:, :, :3] * a, 0, 255).astype(np.uint8)
        solid = a[:, :, 0] > 0.42
        lum = (0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]) / 255.0
        # 下部水下蓝绿冰架呈半水面状态，上部亮冰峰为固态高冰壁
        is_peak = solid & (lum > 0.52)
        peak_soft = gaussian_filter(is_peak.astype(np.float32), sigma=0.8)
        elev = gaussian_filter(peak_soft * 0.72, sigma=1.0)
        nrm64 = _norm_from_height(lum * solid, elev, strength=2.8)
        water64 = np.clip(1.0 - peak_soft * 0.92, 0.0, 1.0)
        biome64 = np.where(peak_soft > 0.35, 0.78, 0.08).astype(np.float32)
        return alb64, nrm64, water64, np.zeros((64, 64), dtype=np.float32), biome64

    return None
