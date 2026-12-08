"""paint_hd_ships_figureheads.py — 统一背景版大航海时代 II & 外传全船只 (26) 与船首像 (10) 高清重绘管线

核心设计：
  - --prep-refs : 备份原图至 orig/（仅缺失时复制），将原图背景精确替换为 #FF00FF 洋红纯底并放大至 refs/
  - --gen-ocean : 生成唯一一张 4:3 高清水彩海面母版 ocean_bg.png (512×384)，全船共用 100% 一致背景
  - --gflow     : 并发调用本地 gflow CLI (model=nano2) 为每张船只/船首像绘制 #FF00FF 纯底主体原画存入 raw/
  - (默认)      : 高精度洋红抠图 + 去溢色 + 预乘缩放，将 26 艘船统一合成到 ocean_bg.png（含船底轻水线阴影与白浪），
                  将 10 个船首像统一合成到同一张深海军蓝水彩暗角底图，原地覆写：
                  web/assets/art/ships/ship_00..24.png (512×384)
                  web/assets/art/gaiden/ships/ship_25.png (512×384)
                  web/assets/art/figureheads/figurehead_01..10.png (256×256)
"""
from __future__ import annotations

import argparse
from collections import deque
import json
import os
import shutil
import subprocess
import sys
from typing import Any

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import binary_dilation, gaussian_filter, label

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORK_DIR = os.path.join(ROOT, "tools", "hd_assets", "ships_figureheads")
ORIG_DIR = os.path.join(WORK_DIR, "orig")
REFS_DIR = os.path.join(WORK_DIR, "refs")
RAW_DIR = os.path.join(WORK_DIR, "raw")
OCEAN_RAW_DIR = os.path.join(WORK_DIR, "ocean_raw")
OCEAN_BG_PATH = os.path.join(WORK_DIR, "ocean_bg.png")

DEFAULT_PROJECT_ID = "2d8d3f22-2803-4220-94c8-8859feb06486"
SHIP_OUT_SIZE = (512, 384)
FH_OUT_SIZE = (256, 256)

SHIP_DESCRIPTIONS: list[tuple[str, str, str]] = [
    ("ship_00", os.path.join("web", "assets", "art", "ships", "ship_00.png"),
     "Small compact brown wooden single-mast lateen-sail boat (Balsa), pure sailing vessel with NO rowing oars, one crisp triangular white sail, small orange stern pennant flag, compact small size centered in frame."),
    ("ship_01", os.path.join("web", "assets", "art", "ships", "ship_01.png"),
     "Small sturdy medieval wooden single-mast cog (Hanseatic Cog), pure sailing vessel with NO rowing oars, green lower hull trim, single square red-and-white vertical-striped sail, orange masthead pennant and small blue-white stern flag, compact small size."),
    ("ship_02", os.path.join("web", "assets", "art", "ships", "ship_02.png"),
     "Small sleek low-profile brown wooden single-mast lateen-sail vessel (Light Caravel), pure sailing vessel with NO rowing oars, ONLY one tall curved white triangular sail (NO extra blue sails) and small masthead flag, compact small size."),
    ("ship_03", os.path.join("web", "assets", "art", "ships", "ship_03.png"),
     "Large tall high-castle three-masted carrack, pure sailing vessel with NO rowing oars, dark brown and red-striped hull, white-and-blue ornate stern castle, large white square sails bearing a red cross on the top sail and a red heraldic sun emblem on the main sail, small blue-white top flag and long orange pennant."),
    ("ship_04", os.path.join("web", "assets", "art", "ships", "ship_04.png"),
     "Small wooden lateen caravel (Caravela Latina), pure sailing vessel with NO rowing oars, raised brown stern deck, single tall crisp white triangular lateen sail (white canvas, NOT brown-striped) and rigging lines, compact small size."),
    ("ship_05", os.path.join("web", "assets", "art", "ships", "ship_05.png"),
     "Small-to-medium wooden caravel (Caravela Redonda), pure sailing vessel with NO rowing oars, green-and-gold trimmed raised stern, one large curved white lateen sail, small blue masthead flag and orange stern pennant."),
    ("ship_06", os.path.join("web", "assets", "art", "ships", "ship_06.png"),
     "Medium wooden sailing ship (Brigantine / Tallette), pure sailing vessel with NO rowing oars, emerald-green hull trim, single large white square sail decorated with a red heraldic double-headed eagle emblem (NO extra blue sail behind it), crisp royal-blue masthead pennant."),
    ("ship_07", os.path.join("web", "assets", "art", "ships", "ship_07.png"),
     "Medium wooden two-masted sailing ship (Small Carrack), pure sailing vessel with NO rowing oars, white sails bearing a turquoise-blue cross and crescent emblem, orange and green masthead flags."),
    ("ship_08", os.path.join("web", "assets", "art", "ships", "ship_08.png"),
     "Medium-large sturdy wooden three-masted carrack (Nao), pure sailing vessel with NO rowing oars, olive-green hull accents, white square sails decorated with golden-brown crosses, dark blue-and-white striped main masthead flag."),
    ("ship_09", os.path.join("web", "assets", "art", "ships", "ship_09.png"),
     "Medium-large wooden armed sailing ship (Armed Caravel / Pinaza), pure sailing vessel with NO rowing oars, dark brown hull, large red-and-white vertically striped main square sail and white topsail bearing a golden cross, green masthead flag."),
    ("ship_10", os.path.join("web", "assets", "art", "ships", "ship_10.png"),
     "Massive grand ornate three-masted Spanish galleon, pure sailing vessel with NO rowing oars, multi-deck hull, gunports, red-and-gold stern trim, full billowing white square sails decorated with red crosses on upper sails and ornate red-gold Spanish royal crests on lower sails, blue and red flags."),
    ("ship_11", os.path.join("web", "assets", "art", "ships", "ship_11.png"),
     "Sleek elongated wooden three-masted Mediterranean xebec, pure sailing vessel with NO rowing oars, ONLY three warm tan-amber triangular lateen sails (NO blue sails behind masts) and slender golden-brown hull, blue and orange pennants."),
    ("ship_12", os.path.join("web", "assets", "art", "ships", "ship_12.png"),
     "Small nimble wooden two-masted vessel (Light Lateen), pure sailing vessel with NO rowing oars, ONLY warm golden-brown triangular lateen sails (NO blue sail) and green lower hull trim, red masthead pennant, compact small size."),
    ("ship_13", os.path.join("web", "assets", "art", "ships", "ship_13.png"),
     "Small fast orange-brown wooden sailing boat (Sloop / Pinnace), pure sailing vessel with NO rowing oars, bright white sails featuring an orange five-pointed star emblem on the main sail, blue masthead flag, compact small size."),
    ("ship_14", os.path.join("web", "assets", "art", "ships", "ship_14.png"),
     "Large sleek three-masted warship (Armed Frigate / Brig), pure sailing vessel with NO rowing oars, dark blue-and-white striped gun-deck hull, tall billowing white square sails bearing red cross, red eagle, and red heart-shield heraldic emblems, white-and-orange pennants."),
    ("ship_15", os.path.join("web", "assets", "art", "ships", "ship_15.png"),
     "Large stately three-masted square-rigged warship (Full-Rigged Frigate), pure sailing warship with NO rowing oars whatsoever, red-and-white checkered gunport hull stripe, tall white square sails bearing green cross and heraldic shield crests, blue-and-white masthead pennants."),
    ("ship_16", os.path.join("web", "assets", "art", "ships", "ship_16.png"),
     "Massive imposing three-masted ship-of-the-line warship, pure sailing warship with NO rowing oars, dark green-and-gold gun-deck hull, towering tiers of billowing white square sails decorated with red cross, red eagle, and red-gold heraldic crest emblems, red-and-white pennants."),
    ("ship_17", os.path.join("web", "assets", "art", "ships", "ship_17.png"),
     "Medium-large traditional Chinese wooden junk, pure sailing vessel with NO rowing oars, curved dark-brown ribbed hull, high sterncastle, and ONLY three stiff ribbed tan-cream bamboo-batten lug sails (NO blue sails between them), red masthead pennant."),
    ("ship_18", os.path.join("web", "assets", "art", "ships", "ship_18.png"),
     "Small narrow light oared galley with golden-brown low hull, bank of rowing oars along the side, and one white triangular lateen sail."),
    ("ship_19", os.path.join("web", "assets", "art", "ships", "ship_19.png"),
     "Large fierce Mediterranean war galeass (Flemish / War Galley) with dark green-and-red ornate stern, full bank of long rowing oars along the waterline, and sweeping reddish-brown russet triangular lateen sails, blue-and-white long pennants."),
    ("ship_20", os.path.join("web", "assets", "art", "ships", "ship_20.png"),
     "Massive grand Venetian war galeass combining high ornate red-gold-and-blue hull, full bank of rowing oars along the lower hull, and crisp WHITE square sails bearing red cross and ornate golden-red Venetian crests plus white bow jib sails ONLY (NO dark-blue triangular sails at the bow), green and red flags."),
    ("ship_21", os.path.join("web", "assets", "art", "ships", "ship_21.png"),
     "Sleek fast multi-masted oared galley warship (La Reale / Hybrid Galley) with long row of oars along the low golden-brown hull and three white lateen sails with light lavender-blue shading, blue and green pennants."),
    ("ship_22", os.path.join("web", "assets", "art", "ships", "ship_22.png"),
     "Heavy Japanese Sengoku armored ironclad warship (Tekkosen) with long box-like dark iron-plated multi-story superstructure, row of rowing oars along the hull, and one large tall white ribbed square sail bearing a dark triangular Mitsu-uroko crest emblem, blue-and-white flag."),
    ("ship_23", os.path.join("web", "assets", "art", "ships", "ship_23.png"),
     "Heavy Japanese wooden box-hulled warship (Atakebune) with two-story wooden fortress deckhouse, bank of rowing oars along the side, and one white square ribbed sail bearing a circular Japanese mon crest emblem, red-and-white pennant."),
    ("ship_24", os.path.join("web", "assets", "art", "ships", "ship_24.png"),
     "Compact nimble Japanese wooden warship (Sekibune) with low wooden deckhouse, short bank of rowing oars, and one smaller white square ribbed sail with small dark central crest, blue pennant, level horizontal broadside view matching Atakebune."),
    ("ship_25", os.path.join("web", "assets", "art", "gaiden", "ships", "ship_25.png"),
     "Massive circular armored iron-and-timber floating Sea Fortress seen from elevated isometric angle, broad circular wooden planked top deck with central armored round iron gun turret citadel and six protruding perimeter cannon casemate ports around the sloping riveted steel-grey circular outer armor skirt."),
]

FIGUREHEAD_DESCRIPTIONS: list[tuple[str, str, str]] = [
    ("figurehead_01", os.path.join("web", "assets", "art", "figureheads", "figurehead_01.png"),
     "Carved gleaming burnished-gold sea monster / mythical dolphin-serpent nautical figurehead facing left, curved scaled neck, dorsal fin crest, bright cyan-white sparkle highlight near forehead."),
    ("figurehead_02", os.path.join("web", "assets", "art", "figureheads", "figurehead_02.png"),
     "Carved gleaming burnished-gold bust figurehead of a resolute 16th-century sea captain wearing a wide tricorne/bicorne admiral hat, facing slightly forward-right, bright cyan-white glint on hat brim."),
    ("figurehead_03", os.path.join("web", "assets", "art", "figureheads", "figurehead_03.png"),
     "Carved gleaming burnished-gold mythical unicorn head figurehead facing left in profile, straight spiral horn and flowing sculpted mane, bright cyan-white sparkle highlight on cheek/brow."),
    ("figurehead_04", os.path.join("web", "assets", "art", "figureheads", "figurehead_04.png"),
     "Carved gleaming burnished-gold roaring lion head figurehead facing left in profile, fierce open jaws and lush sculpted mane, bright cyan-white star sparkle on nose bridge."),
    ("figurehead_05", os.path.join("web", "assets", "art", "figureheads", "figurehead_05.png"),
     "Carved gleaming burnished-gold proud eagle figurehead facing left with curved beak, noble crest, and swept sculpted wings, bright cyan-white star sparkle above head."),
    ("figurehead_06", os.path.join("web", "assets", "art", "figureheads", "figurehead_06.png"),
     "Carved gleaming burnished-gold front-facing bust of a crowned bearded Renaissance king/hero figurehead with flowing hair and ornate golden crown, bright cyan-white star sparkle on crown."),
    ("figurehead_07", os.path.join("web", "assets", "art", "figureheads", "figurehead_07.png"),
     "Carved gleaming burnished-gold classical bust of bearded sea god Poseidon/Neptune facing slightly left with braided headband and golden trident shaft held at right, bright cyan-white star sparkle on trident."),
    ("figurehead_08", os.path.join("web", "assets", "art", "figureheads", "figurehead_08.png"),
     "Carved gleaming burnished-gold sinuous horned Eastern/maritime sea dragon figurehead facing left with open jaws, whiskers, and arched serpentine neck, bright cyan-white star sparkle above brow."),
    ("figurehead_09", os.path.join("web", "assets", "art", "figureheads", "figurehead_09.png"),
     "Carved gleaming burnished-gold front-facing bust of a serene winged angel figurehead wearing a star-studded diadem crown with sculpted arched wings framing both sides, bright cyan-white star sparkle near crown."),
    ("figurehead_10", os.path.join("web", "assets", "art", "figureheads", "figurehead_10.png"),
     "Carved smooth gleaming burnished-gold classical three-quarter-left bust of a regal sea goddess figurehead with radiating sunlit crown and draped classical shoulders, smooth polished solid gold skin and neck with NO checkerboard pattern and NO scale/dither dots, bright cyan-white highlight glint on brow."),
]


def build_catalog() -> list[dict[str, Any]]:
    entries: list[dict[str, Any]] = []
    for key, rel_path, desc in SHIP_DESCRIPTIONS:
        entries.append({
            "key": key,
            "kind": "ship",
            "rel_path": rel_path,
            "ref_size": (512, 384),
            "out_size": SHIP_OUT_SIZE,
            "aspect_ratio": "4:3",
            "desc": desc,
        })
    for key, rel_path, desc in FIGUREHEAD_DESCRIPTIONS:
        entries.append({
            "key": key,
            "kind": "figurehead",
            "rel_path": rel_path,
            "ref_size": (384, 384),
            "out_size": FH_OUT_SIZE,
            "aspect_ratio": "1:1",
            "desc": desc,
        })
    return entries


def _compute_dos_ship_bg_packed() -> np.ndarray:
    stack = np.stack(
        [np.array(Image.open(os.path.join(ORIG_DIR, f"ship_{i:02d}.png")).convert("RGB")) for i in range(25)],
        axis=0,
    )
    h, w = stack.shape[1], stack.shape[2]
    packed = (stack[:, :, :, 0].astype(np.int32) << 16) | (stack[:, :, :, 1].astype(np.int32) << 8) | stack[:, :, :, 2].astype(np.int32)
    bg_packed = np.zeros((h, w), dtype=np.int32)
    for y in range(h):
        for x in range(w):
            vals, cnts = np.unique(packed[:, y, x], return_counts=True)
            bg_packed[y, x] = vals[np.argmax(cnts)]
    return bg_packed


def _strip_dos_ship_bg(arr: np.ndarray, bg_packed: np.ndarray) -> np.ndarray:
    h, w, _ = arr.shape
    p = (arr[:, :, 0].astype(np.int32) << 16) | (arr[:, :, 1].astype(np.int32) << 8) | arr[:, :, 2].astype(np.int32)
    is_bg_color = p == bg_packed
    bg = np.zeros((h, w), dtype=bool)
    q: deque[tuple[int, int]] = deque()
    for y in range(h):
        for x in (0, w - 1):
            if is_bg_color[y, x] and not bg[y, x]:
                bg[y, x] = True
                q.append((y, x))
    for x in range(w):
        for y in (0, h - 1):
            if is_bg_color[y, x] and not bg[y, x]:
                bg[y, x] = True
                q.append((y, x))
    while q:
        cy, cx = q.popleft()
        for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
            if 0 <= ny < h and 0 <= nx < w and not bg[ny, nx] and is_bg_color[ny, nx]:
                bg[ny, nx] = True
                q.append((ny, nx))

    # 2. Clear enclosed DOS ocean pockets inside rigging/sail gaps without eating hull black outlines
    non_bg_d4 = binary_dilation(~is_bg_color, iterations=1)
    lbl_enc, nc_enc = label(is_bg_color & ~bg, structure=np.ones((3, 3), dtype=int))
    for cid in range(1, nc_enc + 1):
        m = lbl_enc == cid
        cnt = int(m.sum())
        if cnt < 3:
            continue
        ys, xs = np.where(m)
        uniq = set((int(arr[y, x, 0]), int(arr[y, x, 1]), int(arr[y, x, 2])) for y, x in zip(ys, xs))
        is_ocean_pocket = (len(uniq) >= 2 and (0, 65, 178) in uniq) or (
            cnt >= 4 and ys.mean() < h * 0.70 and uniq <= {(0, 65, 178), (0, 97, 194)}
        )
        if is_ocean_pocket:
            is_blue_ocean = (p == ((0 << 16) | (65 << 8) | 178)) | (p == ((0 << 16) | (97 << 8) | 194))
            bg |= m & (is_blue_ocean | (~non_bg_d4))

    # 3. Remove tiny stray water-ripple flecks outside main ship silhouette
    fg = ~bg
    lbl, n_c = label(fg, structure=np.ones((3, 3), dtype=int))
    if n_c > 1:
        counts = np.bincount(lbl.ravel())
        main_id = int(np.argmax(counts[1:]) + 1)
        water_colors = {(0, 65, 178), (0, 97, 194), (0, 0, 0), (0, 65, 210)}
        for cid in range(1, n_c + 1):
            if cid == main_id or counts[cid] >= 12:
                continue
            ys, xs = np.where(lbl == cid)
            if all((int(arr[y, x, 0]), int(arr[y, x, 1]), int(arr[y, x, 2])) in water_colors for y, x in zip(ys, xs)):
                bg[lbl == cid] = True

    out = arr.copy()
    out[bg] = (255, 0, 255)
    return out


def _strip_dos_figurehead_bg(arr: np.ndarray) -> np.ndarray:
    h, w, _ = arr.shape
    is_blue = (arr[:, :, 0] == 0) & (arr[:, :, 1] == 65) & (arr[:, :, 2] == 210)
    is_blk = (arr[:, :, 0] == 0) & (arr[:, :, 1] == 0) & (arr[:, :, 2] == 0)
    is_fg = ~(is_blue | is_blk)
    # Checkerboard bg: blue OR black adjacent (8-way) to blue & not touching warm fg directly on >1 side
    blue_d8 = binary_dilation(is_blue, structure=np.ones((3, 3), dtype=bool))
    fg_d4 = binary_dilation(is_fg, iterations=1)
    is_bg_cand = is_blue | (is_blk & blue_d8 & ~fg_d4)
    # Also include border black pixels not touching fg
    border_mask = np.zeros((h, w), dtype=bool)
    border_mask[0, :] = border_mask[-1, :] = border_mask[:, 0] = border_mask[:, -1] = True
    is_bg_cand |= (is_blk & border_mask & ~fg_d4)

    bg = np.zeros((h, w), dtype=bool)
    q: deque[tuple[int, int]] = deque()
    for y in range(h):
        for x in (0, w - 1):
            if is_bg_cand[y, x] and not bg[y, x]:
                bg[y, x] = True
                q.append((y, x))
    for x in range(w):
        for y in (0, h - 1):
            if is_bg_cand[y, x] and not bg[y, x]:
                bg[y, x] = True
                q.append((y, x))
    while q:
        cy, cx = q.popleft()
        for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
            if 0 <= ny < h and 0 <= nx < w and not bg[ny, nx] and is_bg_cand[ny, nx]:
                bg[ny, nx] = True
                q.append((ny, nx))

    # Also clear enclosed checkerboard pockets that contain blue pixels
    lbl, n_c = label(is_bg_cand & ~bg, structure=np.ones((3, 3), dtype=int))
    for cid in range(1, n_c + 1):
        mask = lbl == cid
        if np.any(is_blue & mask):
            bg |= mask

    out = arr.copy()
    out[bg] = (255, 0, 255)
    return out


def prep_refs() -> None:
    os.makedirs(ORIG_DIR, exist_ok=True)
    os.makedirs(REFS_DIR, exist_ok=True)
    os.makedirs(RAW_DIR, exist_ok=True)
    cat = build_catalog()
    backed_up = 0
    for e in cat:
        orig_p = os.path.join(ORIG_DIR, f"{e['key']}.png")
        src_p = os.path.join(ROOT, e["rel_path"])
        if not os.path.exists(orig_p):
            shutil.copyfile(src_p, orig_p)
            backed_up += 1

    bg_packed = _compute_dos_ship_bg_packed()
    for e in cat:
        orig_p = os.path.join(ORIG_DIR, f"{e['key']}.png")
        with Image.open(orig_p) as im:
            arr = np.array(im.convert("RGB"))
        stripped = _strip_dos_ship_bg(arr, bg_packed) if e["kind"] == "ship" else _strip_dos_figurehead_bg(arr)
        up = Image.fromarray(stripped, mode="RGB").resize(e["ref_size"], Image.Resampling.NEAREST)
        up.save(os.path.join(REFS_DIR, f"{e['key']}.png"), optimize=True)

    with open(os.path.join(REFS_DIR, "catalog.json"), "w", encoding="utf-8") as f:
        json.dump(cat, f, ensure_ascii=False, indent=2)
    print(f"[prep_refs] Backed up {backed_up} originals, wrote {len(cat)} #FF00FF-keyed refs to {os.path.relpath(REFS_DIR, ROOT)}")


def _find_raw(key: str, search_dir: str = RAW_DIR) -> str | None:
    for stem in (key, f"{key}_1", f"{key}_0"):
        for ext in (".jpg", ".png", ".jpeg", ".webp"):
            p = os.path.join(search_dir, f"{stem}{ext}")
            if os.path.exists(p):
                return p
    return None


def _crop_aspect(rgb: Image.Image, target_w: int, target_h: int) -> Image.Image:
    w, h = rgb.size
    target_ratio = target_w / target_h
    cur_ratio = w / h
    if abs(cur_ratio - target_ratio) > 0.002:
        if cur_ratio > target_ratio:
            new_w = max(1, int(round(h * target_ratio)))
            dx = (w - new_w) // 2
            rgb = rgb.crop((dx, 0, dx + new_w, h))
        else:
            new_h = max(1, int(round(w / target_ratio)))
            dy = (h - new_h) // 2
            rgb = rgb.crop((0, dy, w, dy + new_h))
    return rgb


def gen_ocean(project_id: str, force: bool = False) -> int:
    os.makedirs(OCEAN_RAW_DIR, exist_ok=True)
    if force:
        for fn in os.listdir(OCEAN_RAW_DIR):
            os.remove(os.path.join(OCEAN_RAW_DIR, fn))
    raw_ocean = _find_raw("ocean_bg", OCEAN_RAW_DIR)
    if not raw_ocean:
        cfg_path = os.path.join(OCEAN_RAW_DIR, "gflow_ocean.json")
        cfg = {
            "project": project_id,
            "output_dir": OCEAN_RAW_DIR,
            "prompts": [{
                "text": (
                    "Full-bleed 4:3 hand-painted watercolor calm ocean surface texture viewed from a straight-on "
                    "slightly elevated maritime perspective (classic 1990s KOEI Uncharted Waters II HD remaster style): "
                    "rich luminous cobalt-to-azure blue sea water with STRICTLY HORIZONTAL left-to-right gentle wave "
                    "ripples and delicate horizontal watercolor brush strokes across the frame (NO diagonal waves, "
                    "NO 45-degree slanted streaks, NO swirling vortexes, NO ships, NO boats, NO sails, NO islands, "
                    "NO sky, NO horizon line, NO border frame, NO text). Completely uniform even daylight blue sea "
                    "texture edge-to-edge."
                ),
                "aspect_ratio": "4:3",
                "model": "nano2",
                "count": 1,
                "output_filename": "ocean_bg",
            }],
        }
        with open(cfg_path, "w", encoding="utf-8") as f:
            json.dump(cfg, f, ensure_ascii=False, indent=2)
        res = subprocess.run(["gflow", "run", "--config", cfg_path], text=True)
        raw_ocean = _find_raw("ocean_bg", OCEAN_RAW_DIR)
        if res.returncode != 0 or not raw_ocean:
            print("[gen_ocean] Failed to generate ocean_bg")
            return 1

    with Image.open(raw_ocean) as im:
        rgb = _crop_aspect(im.convert("RGB"), *SHIP_OUT_SIZE)
        if rgb.width >= 256 and rgb.height >= 256:
            rgb = _crop_aspect(rgb.crop((4, 4, rgb.width - 4, rgb.height - 4)), *SHIP_OUT_SIZE)
        out = rgb.resize(SHIP_OUT_SIZE, Image.Resampling.LANCZOS)
        out.save(OCEAN_BG_PATH, optimize=True)
    print(f"[gen_ocean] Saved master ocean backdrop: {os.path.relpath(OCEAN_BG_PATH, ROOT)} ({out.size})")
    return 0


def _build_prompt(entry: dict[str, Any]) -> str:
    desc = entry["desc"]
    if entry["kind"] == "ship":
        if entry["key"] == "ship_25":
            return (
                "Repaint ONLY the isolated circular floating Sea Fortress from this pixel-art reference in crisp, "
                "vibrant 1990s Japanese Neo-Classical RPG hand-painted watercolor and fine black-ink pen line art "
                "(classic KOEI Uncharted Waters II HD remaster style): clean fine black ink outlines, luminous "
                "watercolor timber deck and riveted iron plating shading, NO pixel-art dither dots, NO text, NO border "
                "frame. Strictly preserve the exact elevated isometric viewing angle, round shape, and proportions of "
                "the reference image. CRITICAL BACKGROUND REQUIREMENT: Place the fortress on a 100% flat, solid, "
                "uniform pure neon magenta (#FF00FF) chroma-key background EVERYWHERE outside — NO ocean, NO blue water, "
                f"NO waves, NO foam, NO drop shadow. Subject: {desc}"
            )
        return (
            "Repaint ONLY the isolated sailing ship from this pixel-art reference in crisp, vibrant 1990s Japanese "
            "Neo-Classical RPG hand-painted watercolor and fine black-ink pen line art (classic KOEI Uncharted "
            "Waters II HD remaster style): clean fine black ink outlines, luminous watercolor wood, canvas, and "
            "heraldry shading, vivid natural colors, NO pixel-art dither dots, NO text, NO border frame. "
            "STRICT CAMERA ANGLE & SCALE LOCK: Paint the ship in a straight LEVEL HORIZONTAL left-facing broadside "
            "side-profile view — the keel and bottom waterline must be strictly horizontal running straight "
            "left-to-right across the image, bow pointing directly LEFT, stern pointing directly RIGHT, showing "
            "only a minimal hint of the deck edge (NEVER angled diagonally 30-45 degrees nose-down toward the "
            "bottom-left corner, NEVER steep three-quarter bow-on perspective). Strictly match the exact position, "
            "silhouette, mast count, sail shape, heraldry, and compact/large relative size of the ship inside the "
            "4:3 reference frame (do NOT enlarge small vessels!). CRITICAL BACKGROUND REQUIREMENT: Place the ship on "
            "a 100% flat, solid, uniform pure neon magenta (#FF00FF) chroma-key background EVERYWHERE outside the "
            "hull and visible through all gaps between masts, sails, ropes, and oars — NO ocean, NO blue water, "
            f"NO waves, NO white foam, NO sky, NO drop shadow, NO blue shapes in rigging gaps. Subject: {desc}"
        )
    return (
        "Repaint ONLY the isolated carved golden nautical figurehead sculpture from this pixel-art reference in "
        "crisp, vibrant 1990s Japanese Neo-Classical RPG hand-painted watercolor and clean fine black-ink pen line "
        "art (classic KOEI Uncharted Waters II HD remaster style): realistic gleaming carved burnished gold and "
        "warm bronze metallic relief highlights with crisp clean ink outlines and the iconic bright cyan-white star "
        "sparkle glint on the gold surface. Strictly preserve the exact subject, bust framing, facing direction, "
        "pose, and ornaments of the reference image. CRITICAL BACKGROUND REQUIREMENT: Place the golden sculpture "
        "on a 100% flat, solid, uniform pure neon magenta (#FF00FF) chroma-key background — NO dark blue "
        f"background, NO vignette, NO drop shadow, NO border frame, NO text. Subject: {desc}"
    )


def run_gflow_batch_config(only_keys: set[str] | None, project_id: str, chunk_size: int) -> int:
    os.makedirs(RAW_DIR, exist_ok=True)
    os.makedirs(REFS_DIR, exist_ok=True)
    cat = build_catalog()
    if only_keys:
        cat = [e for e in cat if e["key"] in only_keys]
        if not cat:
            print(f"[gflow] No matching keys for: {sorted(only_keys)}")
            return 1

    todo: list[dict[str, Any]] = []
    for e in cat:
        existing = _find_raw(e["key"])
        if existing:
            try:
                with Image.open(existing) as im:
                    if min(im.size) >= 512:
                        continue
            except Exception:
                pass
        todo.append(e)

    print(f"[gflow] Total catalog={len(cat)}, already_done={len(cat) - len(todo)}, todo={len(todo)}, chunk_size={chunk_size}")
    if not todo:
        return 0

    total_chunks = (len(todo) + chunk_size - 1) // chunk_size
    for ci in range(total_chunks):
        chunk = todo[ci * chunk_size : (ci + 1) * chunk_size]
        cfg_path = os.path.join(REFS_DIR, f"gflow_run_chunk_{ci}.json")
        cfg = {
            "project": project_id,
            "output_dir": RAW_DIR,
            "prompts": [
                {
                    "text": _build_prompt(e),
                    "ref": os.path.join(REFS_DIR, f"{e['key']}.png"),
                    "aspect_ratio": e["aspect_ratio"],
                    "model": "nano2",
                    "count": 1,
                    "output_filename": e["key"],
                }
                for e in chunk
            ],
        }
        with open(cfg_path, "w", encoding="utf-8") as f:
            json.dump(cfg, f, ensure_ascii=False, indent=2)

        print(f"[gflow] Running chunk {ci + 1}/{total_chunks} ({len(chunk)} items: {chunk[0]['key']}..{chunk[-1]['key']})...", flush=True)
        env = os.environ.copy()
        env.setdefault("GFLOW_CLI_JITTER_RANGE", "0.5-1.5")
        res = subprocess.run(
            ["gflow", "run", "--config", cfg_path, "--continue-on-error"],
            env=env,
            text=True,
        )
        done_now = sum(1 for e in chunk if _find_raw(e["key"]) is not None)
        print(f"[gflow] Chunk {ci + 1}/{total_chunks} finished (exit={res.returncode}), saved={done_now}/{len(chunk)}", flush=True)

    still_missing = [e["key"] for e in todo if _find_raw(e["key"]) is None]
    if still_missing:
        print(f"[gflow] Missing {len(still_missing)} item(s): {' '.join(still_missing[:30])}")
        return 1
    print(f"[gflow] All {len(todo)} items generated cleanly.")
    return 0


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


def _key_magenta_rgba(src_rgb: Image.Image, target_size: tuple[int, int]) -> Image.Image:
    rgb_cropped = _crop_aspect(src_rgb.convert("RGB"), *target_size)
    if rgb_cropped.width >= 256 and rgb_cropped.height >= 256:
        rgb_cropped = _crop_aspect(rgb_cropped.crop((3, 3, rgb_cropped.width - 3, rgb_cropped.height - 3)), *target_size)
    arr = np.asarray(rgb_cropped, dtype=np.float32)
    h, w, _ = arr.shape
    r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]

    m_diff = np.minimum(r, b) - g
    rb_sim = np.abs(r - b)
    bg_score = m_diff - rb_sim * 0.45

    hi_thresh = 42.0
    is_solid_bg = (bg_score > hi_thresh) & (np.minimum(r, b) > 125.0)
    alpha = np.clip((hi_thresh + 6.0 - bg_score) / 36.0, 0.0, 1.0)
    alpha = np.where(is_solid_bg, 0.0, alpha)

    # Anti-fringe RGB unmixing against (255, 0, 255)
    fringe = (alpha > 0.0) & (alpha < 0.98)
    a_safe = np.maximum(alpha, 0.24)
    r = np.where(fringe, np.clip((r - (1.0 - alpha) * 255.0) / a_safe, 0.0, 255.0), r)
    g = np.where(fringe, np.clip(g / a_safe, 0.0, 255.0), g)
    b = np.where(fringe, np.clip((b - (1.0 - alpha) * 255.0) / a_safe, 0.0, 255.0), b)

    # Despill residual magenta rim (protect pure red flags/crosses where B is low)
    m_diff2 = np.minimum(r, b) - g
    rb_sim2 = np.abs(r - b)
    spill = (alpha > 0.0) & (m_diff2 > 6.0) & (rb_sim2 < 68.0) & (b > g + 10.0)
    if np.any(spill):
        cap = np.minimum(245.0, g + 10.0)
        r = np.where(spill, np.minimum(r, cap + 8.0), r)
        b = np.where(spill, np.minimum(b, cap), b)

    # Drop tiny isolated specks
    fg_bin = alpha > 0.14
    lbl, n_c = label(binary_dilation(fg_bin, iterations=1))
    if n_c > 1:
        counts = np.bincount(lbl.ravel())
        for cid in range(1, n_c + 1):
            if counts[cid] < 24:
                alpha[lbl == cid] = 0.0

    rgba = np.zeros((h, w, 4), dtype=np.uint8)
    rgba[:, :, 0] = np.clip(r, 0, 255).astype(np.uint8)
    rgba[:, :, 1] = np.clip(g, 0, 255).astype(np.uint8)
    rgba[:, :, 2] = np.clip(b, 0, 255).astype(np.uint8)
    rgba[:, :, 3] = np.clip(alpha * 255.0, 0, 255).astype(np.uint8)
    return _premul_resize(Image.fromarray(rgba, mode="RGBA"), target_size)


def _composite_ship_on_ocean(ship_rgba: Image.Image, ocean_rgb: np.ndarray) -> Image.Image:
    arr = np.array(ship_rgba, dtype=np.float32)
    h, w, _ = arr.shape
    a = arr[:, :, 3] / 255.0
    ys, xs = np.where(a > 0.35)
    bg = ocean_rgb.copy()

    if len(ys) > 0:
        y_min, y_max = int(ys.min()), int(ys.max())
        hull_cut = y_min + (y_max - y_min) * 0.72
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        water_zone = np.clip((yy - hull_cut) / max(10.0, (y_max - y_min) * 0.16), 0.0, 1.0)

        # Shift bottom hull silhouette down for soft water shadow
        a_shifted = np.roll(a, shift=4, axis=0)
        a_shifted[:4, :] = 0.0
        shadow_mask = gaussian_filter(a_shifted * water_zone, sigma=4.0) * 0.36 * (1.0 - a * 0.7)
        shadow_color = np.array([8.0, 28.0, 66.0], dtype=np.float32)
        bg = bg * (1.0 - shadow_mask[:, :, None]) + shadow_color[None, None, :] * shadow_mask[:, :, None]

        # Subtle waterline foam along hull bottom edge
        hull_bot = (a > 0.4) & (yy >= hull_cut)
        rim = binary_dilation(hull_bot, iterations=3) & (~binary_dilation(a > 0.55, iterations=1))
        wave_mod = 0.65 + 0.35 * np.sin(xx * 0.22 + yy * 0.35)
        foam_mask = np.clip(gaussian_filter(rim.astype(np.float32) * wave_mod, sigma=1.4) * 0.52, 0.0, 0.55)
        foam_color = np.array([236.0, 248.0, 255.0], dtype=np.float32)
        bg = bg * (1.0 - foam_mask[:, :, None]) + foam_color[None, None, :] * foam_mask[:, :, None]

    out = bg * (1.0 - a[:, :, None]) + arr[:, :, :3] * a[:, :, None]
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), mode="RGB")


def _make_figurehead_backdrop(size: tuple[int, int]) -> np.ndarray:
    w, h = size
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    nx = (xx / w - 0.5) * 2.0
    ny = (yy / h - 0.46) * 2.0
    dist = np.clip(np.sqrt(nx * nx + ny * ny) / 1.35, 0.0, 1.0)
    center_col = np.array([27.0, 53.0, 100.0], dtype=np.float32)  # #1b3564
    edge_col = np.array([9.0, 19.0, 38.0], dtype=np.float32)      # #091326
    bg = center_col[None, None, :] * (1.0 - dist[:, :, None] ** 1.25) + edge_col[None, None, :] * (dist[:, :, None] ** 1.25)
    rng = np.random.default_rng(42)
    grain = rng.normal(0.0, 2.0, size=(h, w, 1)).astype(np.float32)
    bg = np.clip(bg + grain, 0.0, 255.0)
    # Faint pinprick stars in upper margin
    for sy, sx, b_val in [(24, 34, 175), (38, 212, 165), (56, 28, 150), (20, 158, 160), (74, 228, 155)]:
        bg[sy, sx] = np.array([b_val * 0.85, b_val * 0.92, min(255.0, b_val * 1.15)], dtype=np.float32)
    return bg


def _composite_figurehead(fh_rgba: Image.Image, fh_bg: np.ndarray) -> Image.Image:
    arr = np.array(fh_rgba, dtype=np.float32)
    a = arr[:, :, 3] / 255.0
    drop = gaussian_filter(a, sigma=4.5) * 0.38 * (1.0 - a)
    bg = fh_bg * (1.0 - drop[:, :, None]) + np.array([4.0, 8.0, 18.0], dtype=np.float32)[None, None, :] * drop[:, :, None]
    out = bg * (1.0 - a[:, :, None]) + arr[:, :, :3] * a[:, :, None]
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), mode="RGB")


def _make_qa_sheet(entries: list[tuple[str, Image.Image, Image.Image]], out_path: str, is_ship: bool) -> None:
    cols = 4 if is_ship else 5
    rows = (len(entries) + cols - 1) // cols
    orig_sz = (128, 96) if is_ship else (96, 96)
    hd_sz = (192, 144) if is_ship else (128, 128)
    cell_w = orig_sz[0] + hd_sz[0] + 22
    cell_h = hd_sz[1] + 28
    sheet = Image.new("RGB", (cols * cell_w, rows * cell_h), (24, 24, 30))
    draw = ImageDraw.Draw(sheet)
    for i, (tag, orig, hd) in enumerate(entries):
        r, c = divmod(i, cols)
        x0, y0 = c * cell_w + 6, r * cell_h + 6
        sheet.paste(orig.resize(orig_sz, Image.Resampling.NEAREST), (x0, y0 + 20))
        sheet.paste(hd.resize(hd_sz, Image.Resampling.LANCZOS), (x0 + orig_sz[0] + 6, y0 + 18))
        draw.text((x0, y0), tag[:30], fill=(235, 220, 180))
    sheet.save(out_path, optimize=True)


def _make_big_ship_qa(entries: list[tuple[str, Image.Image, Image.Image]], out_path: str) -> None:
    cols = 2
    rows = (len(entries) + 1) // 2
    cw, ch = 192 + 256 + 24, 192 + 26
    sheet = Image.new("RGB", (cols * cw, rows * ch), (20, 20, 26))
    draw = ImageDraw.Draw(sheet)
    for i, (tag, orig, hd) in enumerate(entries):
        r, c = divmod(i, cols)
        x0, y0 = c * cw + 8, r * ch + 4
        sheet.paste(orig.resize((192, 144), Image.Resampling.NEAREST), (x0, y0 + 22))
        sheet.paste(hd.resize((256, 192), Image.Resampling.LANCZOS), (x0 + 198, y0 + 22))
        draw.text((x0, y0 + 4), tag[:30], fill=(255, 235, 180))
    sheet.save(out_path, optimize=True)


def build_all() -> int:
    if not os.path.exists(OCEAN_BG_PATH):
        print(f"[build] Missing master ocean backdrop {OCEAN_BG_PATH}; run --gen-ocean first.")
        return 1
    ocean_rgb = np.array(Image.open(OCEAN_BG_PATH).convert("RGB").resize(SHIP_OUT_SIZE, Image.Resampling.LANCZOS), dtype=np.float32)
    fh_bg = _make_figurehead_backdrop(FH_OUT_SIZE)

    cat = build_catalog()
    missing: list[str] = []
    qa_ships: list[tuple[str, Image.Image, Image.Image]] = []
    qa_fhs: list[tuple[str, Image.Image, Image.Image]] = []
    written = 0

    for e in cat:
        raw_p = _find_raw(e["key"])
        if not raw_p:
            missing.append(e["key"])
            continue
        with Image.open(raw_p) as raw_im:
            cut_rgba = _key_magenta_rgba(raw_im, e["out_size"])
        hd_im = _composite_ship_on_ocean(cut_rgba, ocean_rgb) if e["kind"] == "ship" else _composite_figurehead(cut_rgba, fh_bg)
        out_p = os.path.join(ROOT, e["rel_path"])
        os.makedirs(os.path.dirname(out_p), exist_ok=True)
        hd_im.save(out_p, optimize=True)
        written += 1

        orig_p = os.path.join(ORIG_DIR, f"{e['key']}.png")
        src_for_orig = orig_p if os.path.exists(orig_p) else out_p
        with Image.open(src_for_orig) as oim:
            orig_rgb = oim.convert("RGB")
        if e["kind"] == "ship":
            qa_ships.append((e["key"], orig_rgb, hd_im))
        else:
            qa_fhs.append((e["key"], orig_rgb, hd_im))

    if missing:
        print(f"[build] Missing {len(missing)} raw images: {' '.join(missing[:30])}")
        return 1

    os.makedirs(WORK_DIR, exist_ok=True)
    _make_qa_sheet(qa_ships, os.path.join(WORK_DIR, "qa_ships.png"), is_ship=True)
    _make_big_ship_qa(qa_ships[:13], os.path.join(WORK_DIR, "qa_ships_00_12.png"))
    _make_big_ship_qa(qa_ships[13:], os.path.join(WORK_DIR, "qa_ships_13_25.png"))
    _make_qa_sheet(qa_fhs, os.path.join(WORK_DIR, "qa_figureheads.png"), is_ship=False)
    print(f"[build] Wrote {written} unified-backdrop HD PNGs in-place and QA sheets in {os.path.relpath(WORK_DIR, ROOT)}")
    return 0


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--prep-refs", action="store_true", help="Strip DOS bg to #FF00FF and generate upscaled refs")
    ap.add_argument("--gen-ocean", action="store_true", help="Generate single master 4:3 watercolor ocean backdrop")
    ap.add_argument("--force", action="store_true", help="Force regenerate ocean backdrop")
    ap.add_argument("--gflow", action="store_true", help="Generate missing #FF00FF raw images via gflow CLI")
    ap.add_argument("--chunk-size", type=int, default=36, help="Prompts per gflow run batch (default: 36)")
    ap.add_argument("--only", nargs="*", help="Only process specific keys (e.g. ship_00 figurehead_01)")
    ap.add_argument("--project", default=DEFAULT_PROJECT_ID, help="Google Flow project id")
    args = ap.parse_args()
    if args.prep_refs:
        prep_refs()
    elif args.gen_ocean:
        sys.exit(gen_ocean(args.project, args.force))
    elif args.gflow:
        sys.exit(run_gflow_batch_config(set(args.only) if args.only else None, args.project, args.chunk_size))
    else:
        sys.exit(build_all())


if __name__ == "__main__":
    main()
