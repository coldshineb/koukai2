"""build_hd_port_pack.py — Step 1+3: 全 101 港口设施入口保持、旧建筑清洗、全新建筑布局与碰撞表生成器。"""

from __future__ import annotations

import json
import pathlib
from collections import deque
import numpy as np
from PIL import Image, ImageDraw

ROOT = pathlib.Path(__file__).resolve().parent.parent
ASSETS = ROOT / "web" / "assets"

W_MAP = 96
H_MAP = 96

# 每套图集对应的最干净无接缝纯地面砖 (用于替换被拆掉的旧房屋基底)
GROUND_DEFAULTS: dict[int, dict[str, int]] = {
    0: {"water": 63, "plaza": 4, "grass": 10, "sand": 4},
    1: {"water": 40, "plaza": 5, "grass": 7, "sand": 1},
    2: {"water": 38, "plaza": 6, "grass": 8, "sand": 6},
    3: {"water": 41, "plaza": 4, "grass": 6, "sand": 4},
    4: {"water": 58, "plaza": 4, "grass": 6, "sand": 13},
    5: {"water": 56, "plaza": 4, "grass": 6, "sand": 10},
    6: {"water": 35, "plaza": 6, "grass": 8, "sand": 6},
}

# 明确不可视作城镇民居拆除的非建筑地貌 (>= P1)：水体、岸线、树木、棕榈、大船、旱坞船、马匹、城垣垛口
KEEP_HIGH_TIDS: dict[int, set[int]] = {
    0: (
        {32, 37, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 69, 70, 71, 72, 73, 78, 84, 85, 86, 91}
        | {105, 106, 107, 113, 114, 115, 116, 117, 118, 119, 124, 125, 126, 127, 128, 129, 134, 135, 136, 137, 138, 139}
        | {140, 141, 142, 144, 145, 146, 147, 148, 149, 150, 151, 152, 153, 154, 155, 156, 157, 158, 159, 160, 161}
    ),
    1: (
        {31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 50, 51, 52, 54, 76}
        | {100, 101, 102, 103, 104, 111, 112, 113, 114, 115, 116, 123, 124, 125, 126, 127, 128, 135, 136, 137, 138, 139, 140}
        | {141, 142, 143, 147, 148, 149, 150, 151, 152, 153, 154, 155, 159, 160, 161, 162, 163, 164, 165, 166, 167}
    ),
    2: (
        {29, 30, 31, 32, 33, 34, 35, 36, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49}
        | {78, 79, 80, 90, 91, 92, 93, 94, 101, 102, 103, 104, 105, 106, 113, 114, 115, 116, 117, 118, 119, 120, 121}
        | {125, 126, 127, 128, 129, 130, 131, 132, 133, 134, 135, 136, 137, 138, 139, 140, 141, 142}
    ),
    3: (
        {32, 33, 34, 35, 36, 39, 40, 41, 42, 43, 44, 45, 49, 50, 51, 52, 71, 85, 86, 87, 96, 98}
        | {97, 99, 100, 101, 102, 103, 104, 108, 109, 110, 111, 112, 113, 114, 115, 116, 119, 120, 121, 122, 123, 124}
        | {125, 126, 127, 128, 129, 130, 131, 132, 133, 134, 135, 136, 138, 139, 140, 141, 142, 143}
        | {144, 145, 146, 215, 216, 217, 224, 225, 226, 227, 228, 229, 230, 231, 232, 233, 238, 239}
    ),
    4: (
        {48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 80, 81, 82}
        | {122, 123, 124, 131, 132, 133, 140, 141, 142, 149, 150, 151, 158, 159, 160, 167, 168}
        | {134, 135, 136, 137, 138, 139, 144, 145, 146, 147, 148, 152, 153, 154, 155, 156, 157, 161, 162, 163, 164, 165, 166}
    ),
    5: (
        {46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 79}
        | {124, 125, 126, 132, 133, 134, 141, 142, 143}
        | {166, 167}
    ),
    6: (
        {27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 58, 70, 82, 83, 84}
        | {92, 93, 94, 95, 103, 104, 105, 106, 107, 108, 109, 110, 111, 115, 116, 117, 118, 119, 120, 121, 122, 123}
        | {127, 128, 129, 130, 131, 132, 133, 134, 135, 136, 137, 138, 139, 140, 141, 142, 143, 144}
    ),
}

# 旧建筑行0/1底层门槛/阴影砖 (虽然 < P2，但属于旧屋底边需要一并洗净)
THRESHOLD_STRIP_TIDS: dict[int, set[int]] = {
    0: {16, 17, 18, 19, 20, 22, 23, 25, 26, 29, 30, 31, 33, 34, 35, 38, 39, 40},
    1: {17, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30},
    2: {14, 17, 18, 19, 20, 21, 22, 24, 25, 26, 27, 29},
    3: {14, 15, 22, 23, 24, 25, 26, 27, 28, 29},
    4: {36, 37, 38, 39, 40, 41, 45},
    5: {33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45},
    6: {16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26},
}

ROLE_PREFAB: dict[int, str] = {
    0: "market",
    1: "tavern",
    2: "shipyard",
    3: "wharf",
    4: "inn",
    5: "palace",
    6: "office",
    7: "house_res",
    8: "bank",
    9: "itemshop",
    10: "church",
    11: "fortune",
}

ROLE_PREF_SIZE: dict[str, tuple[int, int]] = {
    "palace": (14, 8),
    "church": (9, 7),
    "shipyard": (9, 6),
    "wharf": (7, 6),
    "market": (8, 6),
    "tavern": (8, 6),
    "bank": (8, 6),
    "inn": (8, 6),
    "office": (8, 6),
    "itemshop": (7, 5),
    "fortune": (7, 5),
    "house_res": (7, 5),
    "house_deco": (6, 5),
    "twin_arcade": (10, 6),
}


def decode_rle(s: str) -> list[int]:
    out: list[int] = []
    for tok in s.split():
        if "*" in tok:
            hx, cnt = tok.split("*")
            out.extend([int(hx, 16)] * int(cnt))
        else:
            out.append(int(tok, 16))
    return out


def encode_rle(arr: list[int] | np.ndarray) -> str:
    tokens: list[str] = []
    i = 0
    n = len(arr)
    while i < n:
        v = int(arr[i])
        j = i + 1
        while j < n and int(arr[j]) == v:
            j += 1
        cnt = j - i
        if cnt > 2:
            tokens.append(f"{v:x}*{cnt}")
        else:
            for _ in range(cnt):
                tokens.append(f"{v:x}")
        i = j
    return " ".join(tokens)


def is_water_tile(set_idx: int, tid: int, hd_sheet_means: np.ndarray) -> bool:
    if tid == GROUND_DEFAULTS[set_idx]["water"]:
        return True
    r, g, b = hd_sheet_means[set_idx][tid]
    return bool(b > r + 35 and b > g + 15)


def compute_sheet_means() -> dict[int, np.ndarray]:
    means: dict[int, np.ndarray] = {}
    for s in range(7):
        hd_p = ASSETS / f"art/hd/sheets/portchip_{s}.png"
        src_p = hd_p if hd_p.exists() else (ASSETS / f"art/sheets/portchip_{s}.png")
        im = np.asarray(Image.open(src_p).convert("RGB"), dtype=np.float32)
        cell = 128 if hd_p.exists() else 16
        rows = im.shape[0] // cell
        m = np.zeros((rows * 16, 3), dtype=np.float32)
        for tid in range(rows * 16):
            r, c = divmod(tid, 16)
            m[tid] = im[r * cell:(r + 1) * cell, c * cell:(c + 1) * cell].mean(axis=(0, 1))
        means[s] = m
    return means


def pick_row_ground(grid: np.ndarray, set_idx: int, px: int, py: int, strip_mask: np.ndarray, water_set: set[int], fallback_t: int) -> int:
    """逐行/逐格选取地面纹理：靠海栈桥前端优先衔接石砖路，后院优先衔接草地，杜绝码头门口留绿草坑。"""
    gd = GROUND_DEFAULTS[set_idx]
    plaza_t, grass_t, sand_t = gd["plaza"], gd["grass"], gd["sand"]
    for dy, w_row in ((0, 3), (1, 2), (-1, 1)):
        yy = py + dy
        if not (0 <= yy < H_MAP):
            continue
        counts: dict[int, int] = {}
        for dx in range(-5, 6):
            xx = px + dx
            if not (0 <= xx < W_MAP) or strip_mask[yy, xx]:
                continue
            t = int(grid[yy, xx])
            if t in water_set or t >= 34:
                continue
            if t in (plaza_t, grass_t, sand_t) or t <= 15:
                counts[t] = counts.get(t, 0) + w_row * (6 - abs(dx))
        if counts:
            return max(counts.items(), key=lambda kv: kv[1])[0]
    return fallback_t


def pick_local_ground(grid: np.ndarray, set_idx: int, x0: int, y0: int, x1: int, y1: int, strip_mask: np.ndarray, water_set: set[int]) -> int:
    gd = GROUND_DEFAULTS[set_idx]
    plaza_t, grass_t, sand_t = gd["plaza"], gd["grass"], gd["sand"]
    counts = {plaza_t: 0, grass_t: 0, sand_t: 0}
    # Scan perimeter border outside the erased box
    for y in range(max(0, y0 - 2), min(H_MAP, y1 + 3)):
        for x in range(max(0, x0 - 2), min(W_MAP, x1 + 3)):
            if x0 <= x <= x1 and y0 <= y <= y1:
                continue
            if strip_mask[y, x]:
                continue
            t = int(grid[y, x])
            if t in water_set:
                continue
            if t == grass_t:
                counts[grass_t] += 1
            elif t == sand_t:
                counts[sand_t] += 2
            elif t == plaza_t:
                counts[plaza_t] += 2
    best = max(counts.items(), key=lambda kv: kv[1])
    if best[1] > 0:
        return best[0]
    return plaza_t


def build_clean_base_and_candidates(
    pid: int,
    orig_grid: np.ndarray,
    set_idx: int,
    thresh: list[int],
    doors: list[tuple[int, int, int]],
    water_set: set[int],
) -> tuple[np.ndarray, list[tuple[int, int, int, int]], np.ndarray]:
    """剥离旧房屋与门洞基底图块，并记录无门框纯装饰民居中心供替换。"""
    p0, p1, p2, p3 = thresh
    keep_hi = KEEP_HIGH_TIDS[set_idx]
    th_strip = THRESHOLD_STRIP_TIDS[set_idx]

    # 旧建筑本体网格：所有 >= P2 且不在 KEEP_HIGH_TIDS 的砖格
    is_bldg_tile = np.zeros((H_MAP, W_MAP), dtype=bool)
    for y in range(H_MAP):
        for x in range(W_MAP):
            t = int(orig_grid[y, x])
            if t >= p2 and t not in keep_hi:
                is_bldg_tile[y, x] = True

    # 对王宫 (k=5) 周围大院清除旧围墙与门廊残留 (皇宫无需围墙，彻底独立成栋！)
    for k, ex, ey in doors:
        if k == 5:
            x0, x1 = max(0, ex - 12), min(W_MAP - 1, ex + 12)
            y0, y1 = max(0, ey - 7), min(H_MAP - 1, ey + 2)
            for yy in range(y0, y1 + 1):
                for xx in range(x0, x1 + 1):
                    t = int(orig_grid[yy, xx])
                    if t not in water_set and t >= p1:
                        is_bldg_tile[yy, xx] = True

    # 识别无设施入口的纯装饰性旧房屋连通块 (w in 3..12, h in 3..10)
    vis = np.zeros((H_MAP, W_MAP), dtype=bool)
    deco_boxes: list[tuple[int, int, int, int]] = []
    strip_mask = is_bldg_tile.copy()

    # 连带把门洞底部 (ey) 及旧建筑四邻接边上的 threshold tiles 纳入 strip_mask
    gd_vals = set(GROUND_DEFAULTS[set_idx].values())
    for y in range(H_MAP):
        for x in range(W_MAP):
            t = int(orig_grid[y, x])
            if t in th_strip:
                has_b_nb = (
                    (y > 0 and is_bldg_tile[y - 1, x])
                    or (y + 1 < H_MAP and is_bldg_tile[y + 1, x])
                    or (x > 0 and is_bldg_tile[y, x - 1])
                    or (x + 1 < W_MAP and is_bldg_tile[y, x + 1])
                )
                near_door = any(abs(x - ex) <= 3 and abs(y - ey) <= 1 for _, ex, ey in doors)
                if has_b_nb or near_door:
                    strip_mask[y, x] = True

    # 强制清洗非码头设施门前 ey+1 残余门垫 (非纯路面/非水域/非保留地物一律剥除)
    for _, ex, ey in doors:
        for dy in (0, 1):
            for dx in (0, 1):
                xx, yy = ex + dx, ey + dy
                if 0 <= xx < W_MAP and 0 <= yy < H_MAP:
                    t = int(orig_grid[yy, xx])
                    if t not in gd_vals and t not in water_set and t not in keep_hi and t < p2:
                        strip_mask[yy, xx] = True

    for y in range(H_MAP):
        for x in range(W_MAP):
            if strip_mask[y, x] and not vis[y, x]:
                q = deque([(x, y)])
                vis[y, x] = True
                pts: list[tuple[int, int]] = []
                while q:
                    cx, cy = q.popleft()
                    pts.append((cx, cy))
                    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                        nx, ny = cx + dx, cy + dy
                        if 0 <= nx < W_MAP and 0 <= ny < H_MAP and strip_mask[ny, nx] and not vis[ny, nx]:
                            vis[ny, nx] = True
                            q.append((nx, ny))
                xs = [p[0] for p in pts]
                ys = [p[1] for p in pts]
                bx0, bx1, by0, by1 = min(xs), max(xs), min(ys), max(ys)
                bw, bh = bx1 - bx0 + 1, by1 - by0 + 1
                has_door = any((bx0 - 1 <= ex <= bx1 + 1) and (by0 <= ey <= by1 + 2) for _, ex, ey in doors)
                if not has_door and 3 <= bw <= 13 and 3 <= bh <= 10 and len(pts) >= 10:
                    # 装饰民居：锚定在原本建筑底缘中点 (cx, by1)
                    deco_boxes.append((bx0, by0, bx1, by1))

    # 在 Set 4 长安等大城垣内部门洞，不因 y<48 被全部错洗：已在 KEEP_HIGH_TIDS 保留城墙，因此 strip_mask 只清纯粹房屋
    base = orig_grid.copy()
    # 里斯本 pid=0 (12..17, 33..36) 残缺半船清洗为深海 63
    if pid == 0:
        base[33:37, 10:18] = np.where(np.isin(base[33:37, 10:18], [144, 145, 147, 149, 153, 154, 157, 158]), 63, base[33:37, 10:18])

    # 按连通区域填充周围干净地面
    vis2 = np.zeros((H_MAP, W_MAP), dtype=bool)
    for y in range(H_MAP):
        for x in range(W_MAP):
            if strip_mask[y, x] and not vis2[y, x]:
                q = deque([(x, y)])
                vis2[y, x] = True
                pts = []
                while q:
                    cx, cy = q.popleft()
                    pts.append((cx, cy))
                    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                        nx, ny = cx + dx, cy + dy
                        if 0 <= nx < W_MAP and 0 <= ny < H_MAP and strip_mask[ny, nx] and not vis2[ny, nx]:
                            vis2[ny, nx] = True
                            q.append((nx, ny))
                xs = [p[0] for p in pts]
                ys = [p[1] for p in pts]
                fill_t = pick_local_ground(orig_grid, set_idx, min(xs), min(ys), max(xs), max(ys), strip_mask, water_set)
                for px, py in pts:
                    base[py, px] = pick_row_ground(orig_grid, set_idx, px, py, strip_mask, water_set, fill_t)

    # 建立非建筑基底障碍 (水域、高大植物、码头大船、外围城墙峭壁)
    env_solid = np.zeros((H_MAP, W_MAP), dtype=bool)
    for y in range(H_MAP):
        for x in range(W_MAP):
            t = int(base[y, x])
            if t >= p2 or (p1 <= t < p2):
                env_solid[y, x] = True
    return base, deco_boxes, env_solid


def place_port_buildings(
    pid: int,
    set_idx: int,
    base: np.ndarray,
    env_solid: np.ndarray,
    doors: list[tuple[int, int, int]],
    deco_boxes: list[tuple[int, int, int, int]],
    wharf_xy: tuple[int, int] | None,
    water_set: set[int],
) -> tuple[list[dict], np.ndarray]:
    """为本港所有设施入口 + 原装饰民居分配零重叠、风格匹配的新建筑，并同步生成新版碰撞掩码。"""
    placed: list[dict] = []
    # 记录保护路区（门口及前排 1..2 格人行道绝不塞建筑！）
    keep_walk_free = np.zeros((H_MAP, W_MAP), dtype=bool)
    for k, ex, ey in doors:
        # 入口 (ex, ey) 的脚踩在 ey+1，需保证 ey+1 且 [ex-1..ex+2, ey+1] 不被新建墙体堵死
        for rx in range(max(0, ex - 1), min(W_MAP, ex + 3)):
            if ey + 1 < H_MAP:
                keep_walk_free[ey + 1, rx] = True
        keep_walk_free[ey, ex] = True
    if wharf_xy is not None:
        wx, wy = wharf_xy
        for ry in range(wy, min(H_MAP, wy + 4)):
            for rx in range(max(0, wx - 2), min(W_MAP, wx + 4)):
                keep_walk_free[ry, rx] = True

    bld_occ = np.zeros((H_MAP, W_MAP), dtype=bool)

    def can_place(x0: int, y0: int, w: int, h: int, allow_over_wall: bool = False) -> bool:
        if x0 < 0 or y0 < 0 or x0 + w > W_MAP or y0 + h > H_MAP:
            return False
        for yy in range(y0, y0 + h):
            for xx in range(x0, x0 + w):
                if bld_occ[yy, xx]:
                    return False
                t = int(base[yy, xx])
                if t in water_set:
                    return False
                if not allow_over_wall and env_solid[yy, xx]:
                    return False
                # 仅底部最后一行 y0+h-1 会重合在 door 所在行 ey；上方绝不可压住别人的门或行人道
                if yy < y0 + h - 1 and keep_walk_free[yy, xx]:
                    return False
                if yy == y0 + h - 1 and keep_walk_free[yy, xx]:
                    # 底部允许包含当前正在放置的入口 (ex, ey)，但不可压住其他建筑前 row ey+1 人行道！
                    pass
        return True

    def commit(b: dict):
        x0, y0, w, h = b["x"], b["y"], b["w"], b["h"]
        bld_occ[y0:y0 + h, x0:x0 + w] = True
        placed.append(b)

    # 先检测同一 row (dy==0) 紧邻的成对门 (如 Goa k=4 (39,41) 与 k=6 (43,41), dx=4)
    used_idx: set[int] = set()
    sorted_doors = sorted(
        enumerate(doors),
        key=lambda it: (0 if it[1][0] == 5 else (1 if it[1][0] == 3 else (2 if it[1][0] == 10 else 3)), it[1][2], it[1][1]),
    )
    door_list = list(doors)
    for i1, (k1, x1, y1) in enumerate(door_list):
        if i1 in used_idx:
            continue
        for i2, (k2, x2, y2) in enumerate(door_list):
            if i2 <= i1 or i2 in used_idx:
                continue
            if y1 == y2 and 3 <= abs(x2 - x1) <= 5:
                lx, rx = min(x1, x2), max(x1, x2)
                lk, rk = (k1, k2) if x1 < x2 else (k2, k1)
                span_w = (rx - lx) + 4
                tx0 = max(0, lx - 1)
                if tx0 + span_w <= W_MAP and y1 >= 4 and can_place(tx0, y1 - 4, span_w, 5):
                    commit({
                        "role": "twin_arcade",
                        "style": set_idx,
                        "x": tx0,
                        "y": y1 - 4,
                        "w": span_w,
                        "h": 5,
                        "doors": [
                            {"k": lk, "col": lx - tx0, "wx": lx, "wy": y1},
                            {"k": rk, "col": rx - tx0, "wx": rx, "wy": y2},
                        ],
                    })
                    used_idx.add(i1)
                    used_idx.add(i2)
                    break

    # 为其余全部单一入口设施按优先级摆入专属建筑 (王宫 -> 码头 -> 教堂 -> 街区商铺)
    for idx, (k, ex, ey) in sorted_doors:
        if idx in used_idx:
            continue
        role = ROLE_PREFAB.get(k, "house_res")
        pw, ph = ROLE_PREF_SIZE[role]
        # 确保单格人行道冲突：其他建筑底部不能压到别的门的 ey+1
        keep_other = np.zeros((H_MAP, W_MAP), dtype=bool)
        for j, (ko, xo, yo) in enumerate(door_list):
            if j == idx:
                continue
            for rx in range(max(0, xo - 1), min(W_MAP, xo + 3)):
                if yo + 1 < H_MAP:
                    keep_other[yo + 1, rx] = True
            keep_other[yo, xo] = True

        chosen = None
        w_cands = list(range(pw, 2, -1))
        h_cands = list(range(ph, 2, -1))
        for cand_w in w_cands:
            for cand_h in h_cands:
                y0 = ey - cand_h + 1
                if y0 < 0:
                    continue
                # 根据每张高清建筑立绘真实门心 u 比例，将 2 格宽入口 [dc, dc+1] 对齐到真实门洞中心
                from uw2_remake.tools.paint_hd_buildings import get_sprite_door_u
                door_u = get_sprite_door_u(set_idx, role)
                target_dc = door_u * cand_w - 1.0
                dcols = list(range(0, max(1, cand_w - 1)))
                dcols.sort(key=lambda dc: (abs(dc - target_dc), dc))
                for dc in dcols:
                    x0 = ex - dc
                    if not can_place(x0, y0, cand_w, cand_h, allow_over_wall=(k in (3, 5))):
                        continue
                    # 二次确认没盖到其他设施的人行道
                    if np.any(keep_other[y0:y0 + cand_h, x0:x0 + cand_w]):
                        continue
                    chosen = (x0, y0, cand_w, cand_h, dc)
                    break
                if chosen:
                    break
            if chosen:
                break

        if chosen is None:
            # 保底极简 3×3 建筑正对门
            x0 = max(0, min(W_MAP - 3, ex - 1))
            y0 = max(0, ey - 2)
            chosen = (x0, y0, 3, 3, ex - x0)

        x0, y0, cw, ch, dc = chosen
        if k in (3, 5):
            fill_g = GROUND_DEFAULTS[set_idx]["plaza"]
            for yy in range(y0, y0 + ch):
                for xx in range(x0, x0 + cw):
                    if env_solid[yy, xx] and int(base[yy, xx]) not in water_set:
                        base[yy, xx] = fill_g
                        env_solid[yy, xx] = False
        commit({
            "role": role,
            "style": set_idx,
            "x": x0,
            "y": y0,
            "w": cw,
            "h": ch,
            "doors": [{"k": k, "col": dc, "wx": ex, "wy": ey}],
        })
        used_idx.add(idx)

    # 填充原本城中无入口装饰民居 (使用同区域风格无招牌民居，保持城镇饱满度)
    for bx0, by0, bx1, by1 in deco_boxes:
        bw = min(6, max(4, bx1 - bx0 + 1))
        bh = min(5, max(4, by1 - by0 + 1))
        cx = (bx0 + bx1) // 2
        x0 = max(0, min(W_MAP - bw, cx - bw // 2))
        y0 = max(0, by1 - bh + 1)
        if np.any(keep_walk_free[y0:y0 + bh + 1, max(0, x0 - 1):min(W_MAP, x0 + bw + 1)]):
            continue
        if can_place(x0, y0, bw, bh, allow_over_wall=False):
            commit({
                "role": "house_deco",
                "style": set_idx,
                "x": x0,
                "y": y0,
                "w": bw,
                "h": bh,
                "doors": [{"k": -1, "col": bw // 2, "wx": x0 + bw // 2, "wy": y0 + bh - 1}],
            })

    # 清除建筑缩小后露出的多余原版灰色水泥地基 (皇宫周围大院恢复为绿草坪，其余草坪旁拆空区优先铺草地)
    gd = GROUND_DEFAULTS[set_idx]
    grass_t, plaza_t, sand_t = gd["grass"], gd["plaza"], gd["sand"]
    if set_idx in (0, 1, 4, 5):
        for b in placed:
            if b["doors"] and b["doors"][0]["k"] == 5:
                ex, ey = b["doors"][0]["wx"], b["doors"][0]["wy"]
                for yy in range(max(0, ey - 10), min(H_MAP, ey + 2)):
                    for xx in range(max(0, ex - 24), min(W_MAP, ex + 25)):
                        # 仅保留正门口中轴石板台阶区 [ex-2..ex+3]，皇宫两翼底衬与大院外围一律恢复绿草坪
                        if ex - 2 <= xx <= ex + 3 and yy >= ey - 1:
                            continue
                        t = int(base[yy, xx])
                        if t in (plaza_t, sand_t) or (set_idx == 0 and t in (4, 18, 19, 20)):
                            base[yy, xx] = grass_t

    # 草地旁孤立的裸露沙土/水泥残块回收为绿草地 (避开设施门口前排步道 ey+1)
    for yy in range(1, H_MAP - 1):
        for xx in range(1, W_MAP - 1):
            if bld_occ[yy, xx] or keep_walk_free[yy, xx]:
                continue
            t = int(base[yy, xx])
            if t == plaza_t and set_idx in (0, 1):
                # 若不在连续铺装街道/海边栈桥上且四邻至少 2 格为草地，视为旧房水泥地基恢复绿草
                n_g = sum(1 for dx, dy in ((1,0),(-1,0),(0,1),(0,-1)) if int(base[yy+dy, xx+dx]) == grass_t)
                if n_g >= 3:
                    base[yy, xx] = grass_t

    # 生成最终 96×96 HD 碰撞网格 (env_solid | bld_solid)，门前人行道强制畅通
    solid = env_solid.copy()
    for b in placed:
        x0, y0, w, h = b["x"], b["y"], b["w"], b["h"]
        # 建筑实体除顶部 1 格允许角色在北侧行走时头探过屋檐外，y0+1..y0+h-1 (或全部 y0..y0+h-1) 设为碰撞墙体！
        # 为防脚踏入屋顶，整块 y0..y0+h-1 均阻塞：由于 port.js heroBlocked 检查脚所在格 y+1，
        # 行人站在 (x, y0-1) 时脚踩在 y0 上 -> 刚好紧贴北屋檐后；行人在 (ex, ey) 站在门口时脚踩在 ey+1 -> 畅通！
        for yy in range(y0, y0 + h):
            for xx in range(x0, x0 + w):
                solid[yy, xx] = True

    # 确保所有设施入口门前人行道 (ey+1 行) 及 (ex, ey) 不会受邻近杂物阻挡
    # 关键：port.js 判定 (x, y) 可站立是看 solid[y+1, x] 和 solid[y+1, x+1]！
    for k, ex, ey in doors:
        if ey + 1 < H_MAP:
            solid[ey + 1, ex] = False
            if ex + 1 < W_MAP:
                solid[ey + 1, ex + 1] = False
        # 保底 initNpcs() 左右两格也尽量可站
        for nx in (ex - 2, ex + 2):
            if 0 <= nx < W_MAP and ey + 2 < H_MAP and not int(base[ey + 2, nx]) in water_set:
                solid[ey + 2, nx] = False
    if wharf_xy is not None:
        wx, wy = wharf_xy
        # 码头触发格 [wx, wy] 及下方脚站格 wy+1/+2 与原作保持完全通畅
        for nx in range(max(0, wx - 1), min(W_MAP, wx + 3)):
            if wy + 1 < H_MAP:
                solid[wy + 1, nx] = False
            if wy + 2 < H_MAP:
                solid[wy + 2, nx] = False

    return placed, solid


KEEP_PIER_STAIR_TIDS: dict[int, set[int]] = {
    0: {18, 19, 21},
    1: {16, 17, 18, 19, 20},
    2: {16, 17},
    3: {12, 13, 14, 15, 16, 17, 20, 21},
    4: {36},
    5: {26, 29, 30, 31},
    6: {13},
}

STYLE_GROUND_CLASSES: dict[int, tuple[set[int], set[int], set[int]]] = {
    # (grass_tids, sand_tids, road_plaza_tids)
    0: ({10}, set(), {4, 5, 9, 11, 12, 14, 25, 26, 27}),
    1: ({7, 13, 14}, {1}, {3, 5, 8}),
    2: ({8, 10}, {6}, {9, 13, 14, 15, 18, 19}),
    3: ({6, 8}, {4, 5}, {7, 18, 19}),
    4: ({6, 13}, {10}, {4, 5, 11, 12, 15, 16, 17, 18, 19, 20, 21}),
    5: ({6, 12}, {10, 11, 20, 21}, {4, 5, 22, 23}),
    6: ({8, 10}, {6}, {9, 12, 14, 15, 16, 20}),
}


def build_semantic_ground(
    set_idx: int,
    orig_grid: np.ndarray,
    base: np.ndarray,
    solid: np.ndarray,
    env_solid: np.ndarray,
    placed: list[dict],
    doors: list[tuple[int, int, int]],
    wharf_xy: tuple[int, int] | None,
    p1: int,
    water_set: set[int],
) -> np.ndarray:
    """从零重建港口连续地面语义层: 0=原港图块(水域/岸线/树木/木栈桥/船只/城墙), 1=绿草地, 2=海岸沙滩, 3=连续石板路/广场。"""
    import heapq
    ground = np.zeros((H_MAP, W_MAP), dtype=np.int32)
    keep_hi = KEEP_HIGH_TIDS[set_idx]
    pier_tids = KEEP_PIER_STAIR_TIDS[set_idx]
    grass_tids, sand_tids, road_tids = STYLE_GROUND_CLASSES[set_idx]

    bld_occ = np.zeros((H_MAP, W_MAP), dtype=bool)
    palace_box = None
    for b in placed:
        x0, y0, w, h = b["x"], b["y"], b["w"], b["h"]
        bld_occ[y0:y0 + h, x0:x0 + w] = True
        if b["doors"] and b["doors"][0]["k"] == 5:
            palace_box = (b["doors"][0]["wx"], b["doors"][0]["wy"], x0, y0, w, h)

    door_apron = np.zeros((H_MAP, W_MAP), dtype=bool)
    for _k, ex, ey in doors:
        for yy in range(max(0, ey), min(H_MAP, ey + 2)):
            for xx in range(max(0, ex), min(W_MAP, ex + 2)):
                door_apron[yy, xx] = True

    water_near = np.zeros((H_MAP, W_MAP), dtype=bool)
    wy_idx, wx_idx = np.where(np.isin(orig_grid, list(water_set)))
    for wy_p, wx_p in zip(wy_idx, wx_idx):
        water_near[max(0, wy_p - 2):min(H_MAP, wy_p + 3), max(0, wx_p - 2):min(W_MAP, wx_p + 3)] = True

    # 1) 标定哪些网格属于可连续重绘的内陆地面 (排除水域、真正临水栈桥、未被拆除的树木/城垣/船只)
    land_mask = np.zeros((H_MAP, W_MAP), dtype=bool)
    for y in range(H_MAP):
        for x in range(W_MAP):
            ot = int(orig_grid[y, x])
            bt = int(base[y, x])
            if bt in water_set:
                continue
            was_stripped = (ot != bt) and (bt < p1)
            if was_stripped or bld_occ[y, x]:
                land_mask[y, x] = True
                continue
            if ot in water_set:
                continue
            if door_apron[y, x]:
                land_mask[y, x] = True
                continue
            if ot in pier_tids and water_near[y, x]:
                continue
            if ot in keep_hi or env_solid[y, x]:
                continue
            if bt < p1 or ot < p1:
                land_mask[y, x] = True

    # 2) 初次分类已知纯粹草地/沙滩/铺装路，旧 sawtooth 过渡砖暂标为 -1
    ground[:, :] = 0
    for y in range(H_MAP):
        for x in range(W_MAP):
            if not land_mask[y, x]:
                continue
            t = int(base[y, x])
            ot = int(orig_grid[y, x])
            src = t if t in (grass_tids | sand_tids | road_tids) else ot
            if src in grass_tids:
                ground[y, x] = 1
            elif src in sand_tids:
                ground[y, x] = 2
            elif src in road_tids:
                ground[y, x] = 3
            else:
                ground[y, x] = -1

    # 3) 消除 1993 锯齿过渡块 (-1): 沿四邻多数票膨胀解析为 1/2/3
    for _ in range(6):
        unresolved = np.argwhere(land_mask & (ground < 0))
        if len(unresolved) == 0:
            break
        nxt = ground.copy()
        changed = False
        for y, x in unresolved:
            votes = {1: 0, 2: 0, 3: 0}
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                yy, xx = y + dy, x + dx
                if 0 <= yy < H_MAP and 0 <= xx < W_MAP and ground[yy, xx] in (1, 2, 3):
                    votes[ground[yy, xx]] += 1
            best_c = max(votes.items(), key=lambda kv: kv[1])
            if best_c[1] > 0:
                nxt[y, x] = best_c[0]
                changed = True
        ground = nxt
        if not changed:
            break
    ground[land_mask & (ground < 0)] = 1 if set_idx in (0, 1) else 2

    # 4) 清理旧皇宫周边/建筑拆除后遗留的不规则水泥斑块，恢复整洁绿草坪 + 仅留正门中轴通道
    if palace_box is not None and set_idx in (0, 1, 4, 5):
        pex, pey, bx0, by0, bw, bh = palace_box
        for y in range(max(0, by0 - 10), min(H_MAP, by0 + bh + 12)):
            for x in range(max(0, bx0 - 16), min(W_MAP, bx0 + bw + 16)):
                if not land_mask[y, x]:
                    continue
                if pex - 1 <= x <= pex + 2 and y >= pey:
                    continue
                if ground[y, x] == 3:
                    ground[y, x] = 1

    # 将孤立非连通的小块零星水泥/道路杂斑收归周围草地/沙滩，避免满地碎砖块
    for _ in range(2):
        nxt = ground.copy()
        for y in range(1, H_MAP - 1):
            for x in range(1, W_MAP - 1):
                if not land_mask[y, x]:
                    continue
                c = ground[y, x]
                n_same = sum(1 for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)) if ground[y + dy, x + dx] == c)
                if n_same <= 1:
                    counts = {1: 0, 2: 0, 3: 0}
                    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                        nc = ground[y + dy, x + dx]
                        if nc in (1, 2, 3):
                            counts[nc] += 1
                    best = max(counts.items(), key=lambda kv: kv[1])
                    if best[1] >= 2:
                        nxt[y, x] = best[0]
        ground = nxt

    # 5) 构建从码头滨海大道通往每座设施正门的 2 格宽连贯石板街道网 (roadMask -> 3)
    # 清除旧城镇建筑拆空区残余的死胡同小砖指 (仅保留 >=2x2 连续街道/广场与港口滨海区，避免屋旁冒出碎砖条)
    raw_road = (ground == 3) & (~bld_occ)
    from scipy.ndimage import binary_opening
    wide_road = binary_opening(raw_road, structure=np.ones((2, 2), dtype=bool))
    ground[land_mask & raw_road & (~wide_road)] = 1 if set_idx in (0, 1) else 2
    road_mask = (ground == 3) & (~bld_occ)
    # 先移除零星孤立小路点，保持大道连续；给所有门前铺 2×2 门槛石板
    if wharf_xy is not None:
        wx, wy = wharf_xy
        for yy in range(max(0, wy + 1), min(H_MAP, wy + 3)):
            for xx in range(max(0, wx - 1), min(W_MAP, wx + 3)):
                if land_mask[yy, xx]:
                    road_mask[yy, xx] = True

    hub = (wharf_xy[0], min(H_MAP - 2, wharf_xy[1] + 1)) if wharf_xy else None
    if hub is not None and not (0 <= hub[0] < W_MAP and 0 <= hub[1] < H_MAP and not solid[hub[1], hub[0]]):
        # 回退找任一可行走格作为连通枢纽
        hub = None
        for k, ex, ey in doors:
            if k == 4 and ey + 1 < H_MAP and not solid[ey + 1, ex]:
                hub = (ex, ey + 1)
                break

    if hub is not None:
        for k, ex, ey in doors:
            # 门前石板台阶 [ex-1..ex+2, ey..ey+2]
            for yy in range(max(0, ey), min(H_MAP, ey + 3)):
                for xx in range(max(0, ex - 1), min(W_MAP, ex + 3)):
                    if land_mask[yy, xx] and not bld_occ[yy, xx]:
                        road_mask[yy, xx] = True
            sx, sy = ex, min(H_MAP - 2, ey + 1)
            if not (0 <= sx < W_MAP and 0 <= sy < H_MAP):
                continue
            # Dijkstra 最短正交路：沿已有石板路代价 0，草地/沙滩铺路代价 2 (外加微弱直线正则化)
            pq = [(0, sx, sy)]
            prev: dict[tuple[int, int], tuple[int, int] | None] = {(sx, sy): None}
            best_cost: dict[tuple[int, int], int] = {(sx, sy): 0}
            target_node = None
            while pq:
                cost, cx, cy = heapq.heappop(pq)
                if (cx, cy) == hub or (abs(cx - hub[0]) <= 2 and abs(cy - hub[1]) <= 2):
                    target_node = (cx, cy)
                    break
                if cost > best_cost.get((cx, cy), 10**9):
                    continue
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, ny = cx + dx, cy + dy
                    if not (0 <= nx <= 0x5e and 0 <= ny <= 0x5e):
                        continue
                    if solid[ny, nx] or (nx + 1 < W_MAP and solid[ny, nx + 1]) or not land_mask[ny, nx]:
                        continue
                    step_c = 1 if road_mask[ny, nx] else 4
                    nc = cost + step_c
                    if nc < best_cost.get((nx, ny), 10**9):
                        best_cost[(nx, ny)] = nc
                        prev[(nx, ny)] = (cx, cy)
                        heapq.heappush(pq, (nc, nx, ny))
            cur = target_node
            while cur is not None:
                px, py = cur
                for rx, ry in ((px, py), (px + 1, py)):
                    if 0 <= rx < W_MAP and 0 <= ry < H_MAP and land_mask[ry, rx] and not bld_occ[ry, rx]:
                        road_mask[ry, rx] = True
                cur = prev.get(cur)

    # 建筑实体底部的语义色归属周围地表 (防边界渗色)；路网写回 ground == 3
    ground[land_mask & road_mask] = 3
    for b in placed:
        x0, y0, w, h = b["x"], b["y"], b["w"], b["h"]
        for yy in range(y0, y0 + h):
            for xx in range(x0, x0 + w):
                if land_mask[yy, xx]:
                    ground[yy, xx] = 1 if set_idx in (0, 1) else ground[yy, xx]
    # 设施正门门槛与门前踏步必须为石板路 (3)，防止绿草从门槛向下渗入街道
    for _k, ex, ey in doors:
        for yy in range(max(0, ey), min(H_MAP, ey + 2)):
            for xx in range(max(0, ex), min(W_MAP, ex + 2)):
                if land_mask[yy, xx]:
                    ground[yy, xx] = 3
    # 清除非门前道路中残余的 1x1 孤立碎石斑点
    for y in range(1, H_MAP - 1):
        for x in range(1, W_MAP - 1):
            if ground[y, x] == 3 and not door_apron[y, x] and land_mask[y, x]:
                n_r = sum(1 for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)) if ground[y + dy, x + dx] == 3)
                if n_r == 0:
                    ground[y, x] = 1 if set_idx in (0, 1) else 2
    return ground.astype(np.uint8)


def bfs_verify_port(pid: int, solid: np.ndarray, doors: list[tuple[int, int, int]], wharf_xy: tuple[int, int]) -> list[tuple[int, int, int]]:
    """严格用 port.js blockedAt 完全相同的 2-tile-wide 规则验证从码头出生点能否走到本港每扇门。"""
    def blocked(x: int, y: int) -> bool:
        if x < 0 or y < 0 or x > 0x5e or y > 0x5e:
            return True
        if y + 1 >= H_MAP or x + 1 >= W_MAP:
            return True
        return bool(solid[y + 1, x] or solid[y + 1, x + 1])

    sx, sy = wharf_xy[0], wharf_xy[1] + 1
    if blocked(sx, sy):
        # 回退测试码头格本身或邻近点
        for dx, dy in ((0, 0), (-1, 1), (1, 1), (0, 2)):
            if not blocked(wharf_xy[0] + dx, wharf_xy[1] + dy):
                sx, sy = wharf_xy[0] + dx, wharf_xy[1] + dy
                break
    seen = np.zeros((H_MAP, W_MAP), dtype=bool)
    q = deque([(sx, sy)])
    seen[sy, sx] = True
    while q:
        x, y = q.popleft()
        for dx, dy in ((0, -1), (1, 0), (0, 1), (-1, 0)):
            nx, ny = x + dx, y + dy
            if 0 <= nx <= 0x5e and 0 <= ny <= 0x5e and not seen[ny, nx] and not blocked(nx, ny):
                seen[ny, nx] = True
                q.append((nx, ny))

    unreach = []
    for k, ex, ey in doors:
        if not seen[ey, ex]:
            unreach.append((k, ex, ey))
    return unreach


def build_from_zero_port(
    pid: int,
    set_idx: int,
    orig_grid: np.ndarray,
    za_doors: list[tuple[int, int, int]],
) -> tuple[np.ndarray, np.ndarray, np.ndarray, list[dict], list[tuple[int, int, int]], tuple[int, int], list[int]]:
    """
    彻底抛弃原版 1993 陆地残留建筑/树木/草堆/破船/残垣：
    1) 仅提取平滑连续的主陆地与纯净海洋港湾廓线；
    2) 重排所有设施坐标与入口 (hd_doors)，规划整齐有序的港湾码头大道 -> 中心商业街 -> 上层王宫/教堂广场；
    3) 同步生成干净无接缝的 base / solid / ground 语义层。
    """
    import heapq
    from scipy.ndimage import binary_closing, binary_opening, distance_transform_edt, gaussian_filter, label
    from uw2_remake.tools.paint_hd_buildings import get_sprite_door_u

    gd = GROUND_DEFAULTS[set_idx]
    water_t, grass_t, plaza_t, sand_t = gd["water"], gd["grass"], gd["plaza"], gd["sand"]

    # 1) 提取平滑连续的海洋与主陆地 (重度消除 96px 锯齿角与细碎沙咀)
    raw_w = (orig_grid == water_t)
    lbl_w, nw = label(raw_w)
    border_ids = set(np.unique(lbl_w[0, :])) | set(np.unique(lbl_w[-1, :])) | set(np.unique(lbl_w[:, 0])) | set(np.unique(lbl_w[:, -1]))
    border_ids.discard(0)
    sea = np.isin(lbl_w, list(border_ids))
    for cid in range(1, nw + 1):
        if int(np.sum(lbl_w == cid)) >= 150:
            sea |= (lbl_w == cid)
    # 对外围以 edge 延拓再做 5x5 形态学闭/开平滑，绝不把陆地港口的北/左/右边界错误侵蚀成四面环海的孤岛！
    raw_pad = np.pad(~sea, 6, mode="edge")
    land_pad = binary_opening(binary_closing(raw_pad, structure=np.ones((5, 5), dtype=bool)), structure=np.ones((5, 5), dtype=bool))
    blur_pad = gaussian_filter(land_pad.astype(np.float32), sigma=1.6, mode="nearest")
    land_pad = (blur_pad >= 0.48) | land_pad
    land_pad = binary_opening(land_pad, structure=np.ones((3, 3), dtype=bool))
    land_raw = land_pad[6:-6, 6:-6]
    lbl_l, nl = label(land_raw)
    if nl == 0:
        land_raw[16:80, 16:80] = True
        lbl_l, nl = label(land_raw)
    main_cid = max(range(1, nl + 1), key=lambda i: int(np.sum(lbl_l == i)))
    main_land = (lbl_l == main_cid)
    land = main_land.copy()
    for cid in range(1, nl + 1):
        if cid != main_cid and int(np.sum(lbl_l == cid)) >= 120:
            land |= (lbl_l == cid)

    # dist_sea_pad 不把非海洋的地图边界视作海岸，只在真正面对海水的一面计算海距
    dist_sea = distance_transform_edt(np.pad(main_land, 4, mode="edge"))[4:-4, 4:-4]
    # 对 true sea (~land) 计算欧氏距海 (用来判别海水相邻)
    ys_m, xs_m = np.where(main_land & (dist_sea >= 2.0))
    if len(xs_m) == 0:
        ys_m, xs_m = np.where(main_land)
    cx_m = float(np.mean(xs_m))
    cy_m = float(np.mean(ys_m))

    # 收集本港所有激活的功能设施索引 k (保持大航海2各港口功能完整一致)
    active_ks = [k for k, _ex, _ey in za_doors]
    if 3 not in active_ks and za_doors:
        active_ks.append(3)

    # 预设每类设施尺寸与门心对齐列 d_col
    spec_by_k: dict[int, tuple[str, int, int, int]] = {}
    for k in active_ks:
        role = ROLE_PREFAB.get(k, "house_res")
        w, h = ROLE_PREF_SIZE[role]
        door_u = get_sprite_door_u(set_idx, role)
        d_col = max(0, min(w - 2, int(round(door_u * w - 1.0))))
        spec_by_k[k] = (role, w, h, d_col)

    occ = np.zeros((H_MAP, W_MAP), dtype=bool)
    placed: list[dict] = []

    def can_fit(x0: int, y0: int, w: int, h: int, pad_x: int = 2, pad_top: int = 2, pad_bot: int = 4) -> bool:
        if x0 < 5 or y0 < 5 or x0 + w > W_MAP - 5 or y0 + h > H_MAP - 5:
            return False
        # 建筑足迹与门前 2 格大道必须在连续主陆地上
        if not np.all(main_land[y0:y0 + h + 2, x0:x0 + w]):
            return False
        # 若要沿街开阔，左右外侧至少 1 格为陆地（仅防悬空在水上）
        if not np.all(main_land[y0 + h:y0 + h + 2, max(0, x0 - 1):min(W_MAP, x0 + w + 1)]):
            return False
        # 与已有建筑保持前后左右留白间距，确保街道至少 5 格净空，绝不因 NPC 3x3 碰撞堵死通路
        ax0, ay0 = max(0, x0 - pad_x), max(0, y0 - pad_top)
        ax1, ay1 = min(W_MAP, x0 + w + pad_x), min(H_MAP, y0 + h + pad_bot)
        if np.any(occ[ay0:ay1, ax0:ax1]):
            return False
        return True

    def place_b(k: int, x0: int, y0: int) -> dict:
        role, w, h, d_col = spec_by_k[k]
        occ[y0:y0 + h, x0:x0 + w] = True
        ex, ey = x0 + d_col, y0 + h - 1
        b = {
            "role": role,
            "x": int(x0),
            "y": int(y0),
            "w": int(w),
            "h": int(h),
            "doors": [{"k": k, "col": d_col, "wx": ex, "wy": ey}],
        }
        placed.append(b)
        return b

    # 2) 首先安放【码头 k=3】临海锚点：找靠近海边 (dist_sea 2.5~7) 且内陆纵向空间最深处
    rw, rh, rd_col = spec_by_k[3][1], spec_by_k[3][2], spec_by_k[3][3]
    best_wharf = None
    best_score = -1e9
    for y0 in range(8, H_MAP - rh - 6):
        for x0 in range(8, W_MAP - rw - 8):
            if not can_fit(x0, y0, rw, rh, pad_x=2, pad_top=2, pad_bot=3):
                continue
            d_front = float(dist_sea[min(H_MAP - 1, y0 + rh + 1), x0 + rw // 2])
            if d_front > 12.0:
                continue
            # 统计北侧与南侧可用腹地面积，优选面向大海、背靠广阔城区腹地的位置
            north_land = int(np.sum(main_land[max(4, y0 - 28):y0, max(4, x0 - 18):min(W_MAP - 4, x0 + rw + 18)]))
            south_land = int(np.sum(main_land[y0 + rh + 2:min(H_MAP - 4, y0 + rh + 30), max(4, x0 - 18):min(W_MAP - 4, x0 + rw + 18)]))
            hinter = max(north_land, south_land)
            prefer_s_bay = 120.0 if north_land >= south_land and y0 > 30 else 0.0
            center_pen = (abs(x0 + rw * 0.5 - cx_m) * 3.5 + abs(y0 + rh * 0.5 - cy_m) * 1.0)
            shore_bonus = max(0.0, 9.0 - abs(d_front - 3.8)) * 45.0
            sc = hinter + prefer_s_bay + shore_bonus - center_pen
            if sc > best_score:
                best_score = sc
                best_wharf = (x0, y0, north_land >= south_land)

    if best_wharf is None:
        # 极端狭窄岛屿兜底：任意靠近海中心的位置
        for y0 in range(6, H_MAP - rh - 5):
            for x0 in range(6, W_MAP - rw - 5):
                if can_fit(x0, y0, rw, rh, pad_x=1, pad_top=1, pad_bot=2):
                    north_l = int(np.sum(main_land[:y0, :]))
                    south_l = int(np.sum(main_land[y0 + rh:, :]))
                    sc = -abs(x0 - cx_m) - abs(y0 - cy_m) - dist_sea[y0 + rh, x0] * 4.0
                    if sc > best_score:
                        best_score = sc
                        best_wharf = (x0, y0, north_l >= south_l)

    wx0, wy0, build_north = best_wharf
    harbor_bot = wy0 + rh - 1
    inward_dir = -1 if build_north else 1
    hub_cx = wx0 + rd_col

    # 3) 将全部其余设施按清晰功能区重排在整齐的水平大道梯次上 (0 原版布局残留，优先 5 格宽敞大道 -> 4 格 -> 窄岛 3 格):
    def run_tier_layout(s1: int, s2: int, s3: int, pref_gap: int, pref_px: int, pref_pbot: int) -> tuple[list[dict], list[tuple[int, int, int]]] | None:
        nonlocal occ, placed
        occ = np.zeros((H_MAP, W_MAP), dtype=bool)
        placed = []
        wharf_b = place_b(3, wx0, wy0)
        _ = wharf_b
        row_tiers: list[tuple[int, list[int]]] = [
            (harbor_bot, [2]),
            (harbor_bot + s1 * inward_dir, [0, 1, 8, 9]),
            (harbor_bot + s2 * inward_dir, [4, 6, 11]),
            (harbor_bot + s3 * inward_dir, [5, 10, 7]),
        ]
        placed_ks = {3}
        tier_bots_used: list[tuple[int, int, int]] = [(harbor_bot, wx0, wx0 + rw - 1)]

        def try_place_row_group(target_bot: int, group_ks: list[int]) -> None:
            todo = [k for k in group_ks if k in spec_by_k and k not in placed_ks]
            if not todo:
                return
            combos = ((pref_gap, pref_px, pref_pbot), (3, 2, max(3, pref_pbot - 1)), (3, 2, 3))
            for try_gap, try_px, try_pbot in combos:
                tot_w = sum(spec_by_k[k][1] for k in todo) + try_gap * (len(todo) - 1)
                start_x = int(round(hub_cx - tot_w * 0.5))
                for bot_shift in (0, 1 * inward_dir, 2 * inward_dir, -1 * inward_dir):
                    cur_bot = target_bot + bot_shift
                    for x_shift in (0, 4, -4, 8, -8, 12, -12, 16, -16):
                        cx = start_x + x_shift
                        ok_all = True
                        test_coords = []
                        for k in todo:
                            _r, bw, bh, _dc = spec_by_k[k]
                            if not can_fit(cx, cur_bot - bh + 1, bw, bh, pad_x=try_px, pad_top=2, pad_bot=try_pbot):
                                ok_all = False
                                break
                            test_coords.append((k, cx, cur_bot - bh + 1, bw))
                            cx += bw + try_gap
                        if ok_all:
                            for k, bx, by, bw in test_coords:
                                place_b(k, bx, by)
                                placed_ks.add(k)
                            tier_bots_used.append((cur_bot, test_coords[0][1], test_coords[-1][1] + test_coords[-1][3] - 1))
                            return

        if 2 in spec_by_k:
            sw, sh = spec_by_k[2][1], spec_by_k[2][2]
            for bx in (wx0 + rw + 4, wx0 - sw - 4, wx0 + rw + 2, wx0 - sw - 2, wx0 + rw + 7, wx0 - sw - 7):
                for dy in (0, 1 * inward_dir, -1):
                    by = harbor_bot + dy - sh + 1
                    if can_fit(bx, by, sw, sh, pad_x=pref_px, pad_top=2, pad_bot=pref_pbot):
                        place_b(2, bx, by)
                        placed_ks.add(2)
                        tier_bots_used.append((harbor_bot + dy, bx, bx + sw - 1))
                        break
                if 2 in placed_ks:
                    break
        elif pid == 100:
            # 补给港除码头外旁置一栋殖民地补给木屋 (仅装饰，无入口 k=-1)
            dw, dh = ROLE_PREF_SIZE["house_deco"]
            placed_shack = False
            for bx in (wx0 - dw - 4, wx0 + rw + 4, wx0 - dw - 2, wx0 + rw + 2):
                for dy in (0, 1 * inward_dir, -1):
                    by = harbor_bot + dy - dh + 1
                    if can_fit(bx, by, dw, dh, pad_x=2, pad_top=2, pad_bot=3):
                        occ[by:by + dh, bx:bx + dw] = True
                        placed.append({
                            "role": "house_deco",
                            "x": int(bx),
                            "y": int(by),
                            "w": int(dw),
                            "h": int(dh),
                            "doors": [{"k": -1, "col": 0, "wx": 0, "wy": 0}],
                        })
                        tier_bots_used.append((harbor_bot + dy, bx, bx + dw - 1))
                        placed_shack = True
                        break
                if placed_shack:
                    break

        for target_bot, group_ks in row_tiers[1:]:
            try_place_row_group(target_bot, group_ks)

        rem_ks = [k for k in (0, 1, 2, 8, 9, 4, 6, 11, 5, 10, 7) if k in spec_by_k and k not in placed_ks]
        if rem_ks:
            cand_bots = [harbor_bot] + [harbor_bot + step * inward_dir for step in range(s1 - 1, 60, 1)] + [harbor_bot - step * inward_dir for step in range(s1 - 1, 50, 1)]
            for k in rem_ks:
                _r, bw, bh, _dc = spec_by_k[k]
                chosen = None
                best_sc = 1e9
                for try_px, try_pbot in ((pref_px, pref_pbot), (2, max(3, pref_pbot - 1)), (2, 3)):
                    for bot_y in cand_bots:
                        y0 = bot_y - bh + 1
                        if y0 < 5 or bot_y > H_MAP - 6:
                            continue
                        for x0 in range(5, W_MAP - bw - 5, 2):
                            if not can_fit(x0, y0, bw, bh, pad_x=try_px, pad_top=2, pad_bot=try_pbot):
                                continue
                            tier_align = abs(((bot_y - harbor_bot) % s1))
                            sc = abs(x0 + bw * 0.5 - hub_cx) * 1.1 + abs(bot_y - (cy_m if k in (5, 10, 7) else harbor_bot + (s1 + 5) * inward_dir)) * 1.4 + tier_align * 0.6
                            if sc < best_sc:
                                best_sc = sc
                                chosen = (x0, y0, bot_y)
                        if chosen is not None and abs(chosen[1] + bh - 1 - harbor_bot) in (0, s1, s2, s3):
                            break
                    if chosen is not None:
                        break
                if chosen is None and pref_pbot <= 3:
                    for bot_y in range(8, H_MAP - 5):
                        y0 = bot_y - bh + 1
                        for x0 in range(5, W_MAP - bw - 5):
                            if can_fit(x0, y0, bw, bh, pad_x=1, pad_top=1, pad_bot=2):
                                sc = abs(x0 + bw * 0.5 - cx_m) + abs(y0 - cy_m)
                                if sc < best_sc:
                                    best_sc = sc
                                    chosen = (x0, y0, bot_y)
                if chosen is None:
                    return None
                place_b(k, chosen[0], chosen[1])
                placed_ks.add(k)
                tier_bots_used.append((chosen[2], chosen[0], chosen[0] + bw - 1))
        return list(placed), tier_bots_used

    tier_bots_used: list[tuple[int, int, int]] = []
    layout_res = None
    for params in ((11, 22, 35, 4, 3, 5), (10, 20, 32, 3, 2, 4), (10, 19, 29, 3, 2, 3)):
        layout_res = run_tier_layout(*params)
        if layout_res is not None:
            placed, tier_bots_used = layout_res
            break
    if layout_res is None:
        raise RuntimeError(f"From-zero layout failed all avenue schemes in port {pid}")

    # 4) 生成全新 96×96 碰撞网格 solid (大海 + 建筑墙体阻塞，正门 [ex..ex+1, ey] 门槛开放可踏入进门！)
    solid = ~main_land
    for b in placed:
        x0, y0, bw, bh = b["x"], b["y"], b["w"], b["h"]
        solid[y0:y0 + bh, x0:x0 + bw] = True

    doors_list: list[tuple[int, int, int]] = []
    hd_doors = [255] * 24
    for b in placed:
        d = b["doors"][0]
        k, ex, ey = int(d["k"]), int(d["wx"]), int(d["wy"])
        if k < 0:
            continue
        doors_list.append((k, ex, ey))
        hd_doors[k * 2] = ex
        hd_doors[k * 2 + 1] = ey
        # 开放正门门槛 2 格 [ey, ex..ex+1]，使主角脚踏进实际门洞 (hero.y = ey - 1, feet = ey) 时再触发进门
        solid[ey, ex] = False
        if ex + 1 < W_MAP:
            solid[ey, ex + 1] = False
        if ey + 1 < H_MAP:
            solid[ey + 1, ex] = False
            if ex + 1 < W_MAP:
                solid[ey + 1, ex + 1] = False

    wharf_xy = (hd_doors[6], hd_doors[7])

    # 5) 构建干净统一地表：告别多段生硬分层！仅使用完整统一的气候草坪(1)/沙漠广场(2) + 规整宽阔石板大道(3)
    ground = np.zeros((H_MAP, W_MAP), dtype=np.uint8)
    # 温带/东亚 (0,1,4,5) 与热带岛屿 (3,6): 统一洁净整片草坪; 北非/沙漠城 (2 且仅干燥海滩/或全港统一沙滩，无半草半沙斜切)
    # 统一规则: 仅在距离大海 <= 4.5 格且位于外海方向时做高斯平滑海滩，城镇建筑腹地全部统一为整洁草坪(1)或纯净金色沙滩(2)！
    is_arid_port = (set_idx == 2 and pid in (1, 4, 5, 6, 7, 8, 9, 10, 11, 20, 21, 22))
    if pid == 100:
        # 补给港：温暖细腻的海岸沙滩 (2) + 内陆热带草地 (1)
        ground[land] = 2
        inland_raw = land & (dist_sea >= 7.5)
        inland_smooth = gaussian_filter(inland_raw.astype(np.float32), sigma=2.2, mode="nearest")
        ground[land & (inland_smooth > 0.45)] = 1
    elif is_arid_port:
        ground[land] = 2
    else:
        ground[land] = 1
        if set_idx in (2, 3, 6):
            # 仅在城镇腹地之外的自然临水边缘铺柔和宽海滩，绝不斜切进城区或建筑下方
            in_town = np.zeros((H_MAP, W_MAP), dtype=bool)
            for b in placed:
                in_town[max(0, b["y"] - 4):min(H_MAP, b["y"] + b["h"] + 4), max(0, b["x"] - 4):min(W_MAP, b["x"] + b["w"] + 4)] = True
            beach_raw = land & (dist_sea <= 3.6) & (~in_town)
            beach_smooth = gaussian_filter(beach_raw.astype(np.float32), sigma=2.0, mode="nearest")
            ground[land & (beach_smooth > 0.42)] = 2

    road_mask = np.zeros((H_MAP, W_MAP), dtype=bool)
    # 5a) 港湾石板码头长廊 (覆盖至下方海边，形成利落宽阔石堤码头)
    hq_x0 = max(2, min(b["x"] for b in placed if b["doors"][0]["k"] in (2, 3, -1)) - 4)
    hq_x1 = min(W_MAP - 2, max(b["x"] + b["w"] for b in placed if b["doors"][0]["k"] in (2, 3, -1)) + 4)
    for y in range(harbor_bot + 1, min(H_MAP - 1, harbor_bot + 7)):
        for x in range(hq_x0, hq_x1):
            if main_land[y, x] and not occ[y, x]:
                road_mask[y, x] = True

    # 5b) 各建筑排前沿铺 3 格宽宽敞水平石板大道 (足够多人/NPC并行绝不堵路!)
    rows_spans: dict[int, tuple[int, int]] = {}
    for row_b, bx0, bx1 in tier_bots_used:
        if row_b in rows_spans:
            px0, px1 = rows_spans[row_b]
            rows_spans[row_b] = (min(px0, bx0), max(px1, bx1))
        else:
            rows_spans[row_b] = (bx0, bx1)

    for row_b, (rx0, rx1) in rows_spans.items():
        ax0 = max(1, min(rx0 - 2, hub_cx - 3))
        ax1 = min(W_MAP - 1, max(rx1 + 3, hub_cx + 4))
        for yy in range(row_b + 1, min(H_MAP, row_b + 6)):
            for xx in range(ax0, ax1):
                if main_land[yy, xx] and not occ[yy, xx]:
                    road_mask[yy, xx] = True

    # 5c) 用 3 格宽正交林荫石板大道连通每一座建筑门前至码头枢纽
    hub = (wharf_xy[0], min(H_MAP - 2, wharf_xy[1] + 1))
    for _k, ex, ey in doors_list:
        for yy in range(max(0, ey), min(H_MAP, ey + 2)):
            for xx in range(max(0, ex), min(W_MAP, ex + 2)):
                if main_land[yy, xx]:
                    ground[yy, xx] = 3
        sx, sy = ex, min(H_MAP - 2, ey + 1)
        if not (0 <= sx < W_MAP and 0 <= sy < H_MAP):
            continue
        pq = [(0, sx, sy)]
        prev: dict[tuple[int, int], tuple[int, int] | None] = {(sx, sy): None}
        best_c: dict[tuple[int, int], int] = {(sx, sy): 0}
        goal = None
        while pq:
            c, cx, cy = heapq.heappop(pq)
            if (cx, cy) == hub or (abs(cx - hub[0]) <= 2 and abs(cy - hub[1]) <= 2):
                goal = (cx, cy)
                break
            if c > best_c.get((cx, cy), 10**9):
                continue
            for dx, dy in ((0, 1), (0, -1), (1, 0), (-1, 0)):
                nx, ny = cx + dx, cy + dy
                if not (0 <= nx <= 0x5e and 0 <= ny <= 0x5e):
                    continue
                if solid[ny, nx] or (nx + 1 < W_MAP and solid[ny, nx + 1]) or not main_land[ny, nx]:
                    continue
                axis_pen = 0 if road_mask[ny, nx] else (3 + int(abs(nx - hub_cx) > 2))
                nc = c + axis_pen
                if nc < best_c.get((nx, ny), 10**9):
                    best_c[(nx, ny)] = nc
                    prev[(nx, ny)] = (cx, cy)
                    heapq.heappush(pq, (nc, nx, ny))
        cur = goal
        while cur is not None:
            px, py = cur
            for rx in (px - 1, px, px + 1, px + 2):
                if 0 <= rx < W_MAP and 0 <= py < H_MAP and main_land[py, rx] and not occ[py, rx]:
                    road_mask[py, rx] = True
            cur = prev.get(cur)

    ground[land & road_mask] = 3
    for _k, ex, ey in doors_list:
        for yy in range(max(0, ey), min(H_MAP, ey + 2)):
            for xx in range(max(0, ex), min(W_MAP, ex + 2)):
                if main_land[yy, xx]:
                    ground[yy, xx] = 3

    # 同步生成干净无残留的 Canvas2D 回退图块网格 base (0 树木/草堆/破船/残垣)
    base = np.full((H_MAP, W_MAP), water_t, dtype=np.int32)
    base[ground == 1] = grass_t
    base[ground == 2] = sand_t
    base[ground == 3] = plaza_t

    return base, solid, ground, placed, doors_list, wharf_xy, hd_doors


def run_layout_check():
    za = json.loads((ASSETS / "data/za_dat.json").read_text("utf-8"))["ports"]
    pc = json.loads((ASSETS / "data/portchip.json").read_text("utf-8"))
    pm = json.loads((ASSETS / "data/portmap.json").read_text("utf-8"))
    w = json.loads((ASSETS / "data/world.json").read_text("utf-8"))
    names = [p["name"] for p in w["tables"]["ports"]]

    total_blds = 0
    total_unreach = 0
    sample_data = {}
    from uw2_remake.tools.paint_hd_buildings import build_style_atlases
    templates_by_style: list[set[tuple]] = [set() for _ in range(7)]
    port_records: list[dict] = []

    for pid in range(101):
        s = pc["chipNo"][pid] if pid < 100 else 3
        orig = np.array(decode_rle(pm["ports"][pid]), dtype=np.int32).reshape((H_MAP, W_MAP))
        doors = []
        for k, (ex, ey) in enumerate(za[pid]):
            if (ex == 0 and ey == 0) or ex >= 0x5f or ey >= 0x5f:
                continue
            doors.append((k, ex, ey))

        base, solid, ground, placed, doors_list, wharf_xy, hd_doors = build_from_zero_port(pid, s, orig, doors)
        total_blds += len(placed)
        unreach = bfs_verify_port(pid, solid, doors_list, wharf_xy)
        if unreach:
            total_unreach += len(unreach)
            name = names[pid] if pid < len(names) else "补给港"
            print(f"UNREACHABLE pid={pid} ({name}, set={s}) wharf={wharf_xy}: {unreach}")

        b_list = []
        for b in placed:
            dkey = tuple((d["k"], d["col"]) for d in b["doors"])
            templates_by_style[s].add((b["role"], b["w"], b["h"], dkey))
            k_str = f"{b['role']}|{b['w']}x{b['h']}|" + ",".join(f"{k}:{c}" for k, c in dkey)
            b_list.append([k_str, int(b["x"]), int(b["y"]), int(b["w"]), int(b["h"])])

        port_records.append({
            "s": s,
            "base": encode_rle(base.ravel()),
            "solid": encode_rle(solid.astype(np.uint8).ravel()),
            "ground": encode_rle(ground.ravel()),
            "doors": hd_doors,
            "b": b_list,
        })
        if pid in (0, 2, 29, 50, 83, 85, 94, 100):
            sample_data[pid] = (s, ground, solid, placed, doors_list, wharf_xy)

    print(f"Rebuilt 101 ports from zero: total_buildings={total_blds}, unreachable_doors={total_unreach}")
    if total_unreach > 0:
        raise RuntimeError(f"Detected {total_unreach} unreachable doors!")

    import sys
    if "--layout-only" not in sys.argv:
        uv_meta = build_style_atlases(templates_by_style, ASSETS / "art" / "hd" / "buildings")
        out_json = {"tilePx": 96, "styles": [uv_meta[i] for i in range(7)], "ports": port_records}
        (ASSETS / "data" / "hd_ports.json").write_text(json.dumps(out_json, ensure_ascii=False, separators=(",", ":")), "utf-8")
        print(f"Wrote {ASSETS / 'data' / 'hd_ports.json'} ({len(port_records)} ports)")

    out_dir = pathlib.Path("C:/Users/shouh/.gemini/antigravity/brain/a279accc-70f5-4494-a866-7d5d16cefa01/scratch")
    panels = []
    pal = {0: (20, 68, 138), 1: (54, 114, 42), 2: (218, 188, 130), 3: (184, 170, 146)}
    for pid in (0, 29, 2, 50, 94, 100, 83, 85):
        s, ground, solid, placed, doors_list, wharf_xy = sample_data[pid]
        title_txt = names[pid] if pid < len(names) else "补给港"
        canvas = Image.new("RGB", (W_MAP * 8, H_MAP * 8))
        pix = canvas.load()
        for y in range(H_MAP):
            for x in range(W_MAP):
                c = pal.get(int(ground[y, x]), (20, 68, 138))
                for yy in range(y * 8, (y + 1) * 8):
                    for xx in range(x * 8, (x + 1) * 8):
                        pix[xx, yy] = c
        dr = ImageDraw.Draw(canvas, "RGBA")
        for b in placed:
            x0, y0, w_b, h_b = b["x"] * 8, b["y"] * 8, b["w"] * 8, b["h"] * 8
            dr.rectangle([x0, y0, x0 + w_b - 1, y0 + h_b - 1], fill=(240, 180, 50, 190), outline=(255, 255, 255, 240))
        for k, ex, ey in doors_list:
            dr.rectangle([ex * 8, ey * 8, ex * 8 + 15, ey * 8 + 7], fill=(40, 250, 80, 255))
        dr.rectangle([wharf_xy[0] * 8, wharf_xy[1] * 8, wharf_xy[0] * 8 + 15, wharf_xy[1] * 8 + 7], fill=(60, 180, 255, 255))
        half = canvas.resize((480, 480), Image.BILINEAR)
        ImageDraw.Draw(half).text((6, 6), f"pid={pid} s={s} {title_txt} blds={len(placed)}", fill=(255, 255, 160))
        panels.append(half)

    grid_im = Image.new("RGB", (480 * 4, 480 * 2), (20, 20, 24))
    for i, p in enumerate(panels):
        grid_im.paste(p, ((i % 4) * 480, (i // 4) * 480))
    out_path = out_dir / "verify_hd_port_layouts.png"
    grid_im.save(out_path)
    print("Saved layout preview:", out_path)


if __name__ == "__main__":
    run_layout_check()
