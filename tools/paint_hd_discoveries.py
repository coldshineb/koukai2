"""paint_hd_discoveries.py — 生成大航海时代 II & 外传全发现物与道具高清插画 (256×256)

单图 1 对 1 并发重绘流水线：
  - --prep-refs : 将 161 张独立原图 (本篇 128 + 外传独有 33) 8× 最近邻放大至 384×384 存入 discoveries_refs/
  - --gflow     : 上传现有高清美术风格参考图 (event0_00.png / building_00.png)，并发调用本地 gflow CLI
                  为每张发现物/道具独立重绘 1024×1024 原画存入 discoveries_raw/
  - (默认)      : 裁边缩放至 256×256 PNG 输出到 web/assets/art/hd/discoveries/ (128 张) 与
                  web/assets/art/gaiden/hd/discoveries/ (90 张: 33 独有 + 57 复用)，并生成 QA 对照表
"""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import json
import os
import shutil
import subprocess
import sys
import threading
import time
from typing import Any

import numpy as np
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ART = os.path.join(ROOT, "web", "assets", "art")
REFS_DIR = os.path.join(ROOT, "tools", "hd_assets", "discoveries_refs")
RAW_DIR = os.path.join(ROOT, "tools", "hd_assets", "discoveries_raw")

UW2_HD_DIR = os.path.join(ART, "hd", "discoveries")
GAIDEN_HD_DIR = os.path.join(ART, "gaiden", "hd", "discoveries")

STYLE_REF_DISC = os.path.join(ART, "hd", "events", "event0_00.png")
STYLE_REF_ITEM = os.path.join(ART, "hd", "interiors", "building_00.png")

DEFAULT_PROJECT_ID = "2d8d3f22-2803-4220-94c8-8859feb06486"
OUT_SIZE = 256

# Exact pixel-identical mapping verified against 48x48 RGB sources (MAD < 1.0)
GAIDEN_SHARED_MAP: dict[int, int] = {
    3: 3, 91: 29, 92: 30, 93: 32, 94: 41, 95: 42, 96: 74, 97: 47,
    104: 85, 105: 86, 106: 87, 107: 88, 108: 89, 109: 90, 110: 91, 111: 92,
    112: 93, 113: 94, 114: 95, 115: 96, 116: 97, 117: 98, 118: 99, 119: 100,
    120: 101, 121: 102, 122: 103, 123: 104, 124: 105, 125: 106, 126: 107, 127: 108,
    128: 109, 129: 110, 130: 111, 131: 112, 132: 113, 133: 114, 134: 115, 135: 116,
    136: 117, 137: 118, 138: 119, 139: 120, 140: 121, 141: 122, 142: 123, 143: 124,
    144: 125, 145: 126, 146: 127, 147: 93, 148: 112, 149: 113, 150: 114, 151: 115,
    152: 116,
}

GAIDEN_UNIQUE_DISCS = [12, 13, 14, 15, 16, 18, 58, 76, 77, 85, 86, 87, 88, 89, 90, 98, 99, 100, 101, 102, 103]
GAIDEN_UNIQUE_ITEMS = [153, 154, 155, 156, 157, 158, 159, 160, 161, 162, 163, 164]

ITEM_DESCRIPTIONS: dict[tuple[str, int], str] = {
    # UW2 Discoveries (0..84)
    ("uw2", 0): "Moa, extinct giant flightless bird standing in coastal meadow",
    ("uw2", 1): "Dodo bird standing on tropical island shore",
    ("uw2", 2): "Passenger pigeon perched on a tree branch",
    ("uw2", 3): "American bison charging forward on grassy prairie",
    ("uw2", 4): "Giant panda sitting and eating green bamboo",
    ("uw2", 5): "Komodo dragon giant monitor lizard with forked tongue",
    ("uw2", 6): "Armadillo walking on grassy ground",
    ("uw2", 7): "Koala mother carrying baby joey on a eucalyptus tree trunk",
    ("uw2", 8): "Manatee sea cow swimming in clear blue coastal waves",
    ("uw2", 9): "Penguin standing on coastal ice and rocky shore",
    ("uw2", 10): "Kiwi flightless bird in fern forest",
    ("uw2", 11): "Whimsical snouter creature (Rhinogradentia) in forest clearing",
    ("uw2", 12): "Tropical jungle indigenous tribesperson holding a woven shield among dense foliage",
    ("uw2", 13): "Khoikhoi herder standing on sunny African coast with wooden spear",
    ("uw2", 14): "Native American plains chief seated with feathered headdress and peace pipe",
    ("uw2", 15): "Pacific islander standing on sandy beach with spear",
    ("uw2", 16): "Amazonian female warrior with bow and crescent shield in hills",
    ("uw2", 17): "Saber-toothed tiger prowling through jungle grass",
    ("uw2", 18): "Mysterious shadowy forest spirit hominid emerging from mist",
    ("uw2", 19): "Giant ground sloth climbing among prehistoric trees",
    ("uw2", 20): "Plesiosaur long-necked marine reptile rising from blue ocean waves",
    ("uw2", 21): "Giant Amazonian water lily Victoria amazonica floating on calm river",
    ("uw2", 22): "Tropical pitcher plant Nepenthes hanging from jungle vine",
    ("uw2", 23): "Tall Egyptian papyrus reeds growing along river bank",
    ("uw2", 24): "Cordyceps caterpillar fungus growing in alpine meadow grass",
    ("uw2", 25): "Ancient carved stone monolith statue in misty highlands",
    ("uw2", 26): "Great Pyramids of Giza rising in sunlit golden desert",
    ("uw2", 27): "Ancient mossy stone altar ruins in tropical jungle",
    ("uw2", 28): "Angkor Wat grand Khmer stone temple towers",
    ("uw2", 29): "Easter Island Moai giant carved stone heads on grassy hillside",
    ("uw2", 30): "Ancient terracotta and volcanic stone idol statue",
    ("uw2", 31): "Rosetta Stone ancient inscribed dark granite stele",
    ("uw2", 32): "Diogo Cao stone padrao pillar monument overlooking sea coast",
    ("uw2", 33): "Nubian steep-sided pyramids in desert",
    ("uw2", 34): "Mesoamerican carved green jade ceremonial mask",
    ("uw2", 35): "Luminous carved crystal skull artifact",
    ("uw2", 36): "Aztec Sun Stone intricately carved circular calendar disc",
    ("uw2", 37): "Totora reed raft boat with sail on highland lake",
    ("uw2", 38): "Ancient clay monster idol figurine",
    ("uw2", 39): "Prehistoric ochre cave wall mural painting of hunters and animals",
    ("uw2", 40): "Tall waterfall cascading down verdant tropical cliffs",
    ("uw2", 41): "Circular deep-blue highland crater lake surrounded by green hills",
    ("uw2", 42): "Wide foamy river waterfall rapids and rocky shore",
    ("uw2", 43): "Uluru giant red sandstone monolith glowing at sunset",
    ("uw2", 44): "Woolly mammoth with curved tusks in snowy tundra",
    ("uw2", 45): "Iguanodon dinosaur walking through prehistoric ferns",
    ("uw2", 46): "King cobra snake with flared hood raised",
    ("uw2", 47): "Giant green anaconda coiled by tropical riverbank",
    ("uw2", 48): "Emerald green tree snake coiled on mossy branch",
    ("uw2", 49): "Chameleon lizard perched on a leafy twig",
    ("uw2", 50): "Gila monster black-and-orange beaded lizard on desert rock",
    ("uw2", 51): "Mata mata fringed freshwater turtle on riverbank",
    ("uw2", 52): "Vampire bat flying with spread wings under night sky",
    ("uw2", 53): "Giant hairy tarantula spider on forest floor",
    ("uw2", 54): "Tasmanian devil black marsupial baring teeth",
    ("uw2", 55): "Great Wall of China winding across misty mountain ridges",
    ("uw2", 56): "Qianling Mausoleum ancient Chinese imperial tomb hill with stone pillars",
    ("uw2", 57): "Stonehenge prehistoric megalithic stone circle on green plain",
    ("uw2", 58): "Ilongot indigenous jungle warrior with feather ornament",
    ("uw2", 59): "Glossy brown-and-white spotted tropical Tiger Cowrie sea shell (Cypraea tigris seashell, oval smooth dome shell, NOT a human face) resting on sandy seabed",
    ("uw2", 60): "Amazon River tidal bore Pororoca giant crashing wave",
    ("uw2", 61): "Burning water natural oil and gas seep flames rising over river shore",
    ("uw2", 62): "Popol Vuh ancient Mesoamerican illuminated codex book",
    ("uw2", 63): "Giant carved stone spheres of Costa Rica in tropical clearing",
    ("uw2", 64): "Venus flytrap carnivorous plant with red-lined jaw leaves",
    ("uw2", 65): "Galapagos giant tortoise walking on volcanic island",
    ("uw2", 66): "Prairie dog marmot standing alert on earthen mound",
    ("uw2", 67): "Spiny hedgehog curled in meadow grass",
    ("uw2", 68): "Bright golden poison frog perched on green leaf",
    ("uw2", 69): "Frill-necked lizard with wide colorful neck frill",
    ("uw2", 70): "Giant anteater with long snout and bushy tail",
    ("uw2", 71): "Mythical sphinx-faced mandrill beast in rocky hills",
    ("uw2", 72): "Giant Nile crocodile basking by river bank",
    ("uw2", 73): "Aurora Borealis shimmering green-blue northern lights over arctic sea",
    ("uw2", 74): "Mohenjo-daro ancient Indus Valley brick city ruins",
    ("uw2", 75): "Borobudur stepped Buddhist stone temple monument",
    ("uw2", 76): "Inuit hunter in warm fur parka standing on arctic ice",
    ("uw2", 77): "Jungle tribesperson standing in lush tropical foliage",
    ("uw2", 78): "Tall saguaro cactus in sunlit desert",
    ("uw2", 79): "Deadly nightshade belladonna flowering herb with dark berries",
    ("uw2", 80): "Bird-of-paradise with vibrant golden and emerald plumage",
    ("uw2", 81): "Toucan bird with large colorful beak perched on branch",
    ("uw2", 82): "Hornbill bird with curved casque beak on tropical branch",
    ("uw2", 83): "Kalavinka mythical celestial winged bird-maiden",
    ("uw2", 84): "Green iguana with dorsal crest perched on branch",

    # UW2 Items (85..127)
    ("uw2", 85): "Steel dagger with brass crossguard and leather grip",
    ("uw2", 86): "Double-edged medieval short sword",
    ("uw2", 87): "Longsword crusader broadsword with gleaming blade",
    ("uw2", 88): "Ornate swept-hilt steel rapier",
    ("uw2", 89): "Wave-bladed flamberge sacred sword",
    ("uw2", 90): "Naval cutlass short saber with brass knuckle-bow guard",
    ("uw2", 91): "Curved Turkish scimitar shamshir with ornate hilt",
    ("uw2", 92): "Japanese katana with circular tsuba guard and wrapped hilt",
    ("uw2", 93): "Curved short sabre hanger sword",
    ("uw2", 94): "Heavy double-edged broadsword",
    ("uw2", 95): "Chinese crescent halberd guandao polearm with tassel",
    ("uw2", 96): "Reinforced leather and studded steel cuirass armor",
    ("uw2", 97): "Woven steel chainmail hauberk armor",
    ("uw2", 98): "Steel half-plate brigandine torso armor",
    ("uw2", 99): "Full knight splint-and-plate armor with pauldrons",
    ("uw2", 100): "Polished brass nautical quadrant navigation instrument",
    ("uw2", 101): "Polished brass nautical sextant navigation instrument",
    ("uw2", 102): "Polished brass theodolite astrolabe surveying instrument",
    ("uw2", 103): "Ornate gold pocket watch marine chronometer",
    ("uw2", 104): "Brass and leather collapsible spyglass telescope",
    ("uw2", 105): "Cute striped tabby ship cat curled up comfortably, isolated against a dark deep-navy slate-indigo studio vignette background (NO white background)",
    ("uw2", 106): "Apothecary glass vial bottle of rat poison",
    ("uw2", 107): "Sacred balm holy myrrh ornate glass and gold flask",
    ("uw2", 108): "Lime juice scurvy remedy green glass bottle with wooden stopper",
    ("uw2", 109): "Royal Letter of Marque parchment scroll with red wax seal",
    ("uw2", 110): "Royal Tax Exemption Charter parchment document with ribbon and wax seal",
    ("uw2", 111): "Weathered treasure map scroll with red X mark",
    ("uw2", 112): "Sable fur-trimmed crimson velvet noble cloak",
    ("uw2", 113): "Ornate gold and pearl bracelet",
    ("uw2", 114): "Gold signet ring set with faceted blue sapphire gemstone",
    ("uw2", 115): "Jeweled royal gold crown with velvet cap",
    ("uw2", 116): "Carved green jade treasure casket box with gold trim",
    ("uw2", 117): "Embroidered flowing silk shawl scarf",
    ("uw2", 118): "Opulent Renaissance noble court robe",
    ("uw2", 119): "Filigree silver hair comb",
    ("uw2", 120): "Pearl-studded royal tiara coronet",
    ("uw2", 121): "Ornate phoenix-feather ceremonial fan",
    ("uw2", 122): "Flowing crimson and gold silk ribbon sash",
    ("uw2", 123): "Pure silver filigree headdress ornament",
    ("uw2", 124): "Gold hairpin set with faceted red ruby gemstone",
    ("uw2", 125): "Ornate silver candelabra with glowing lit candles",
    ("uw2", 126): "Filigree silver and pearl brooch clasp",
    ("uw2", 127): "Solid gold ceremonial Inca/Aztec mask",

    # Gaiden-only Discoveries (21)
    ("gaiden", 12): "Silverback gorilla standing in misty tropical forest",
    ("gaiden", 13): "Coelacanth prehistoric blue lobe-finned fish swimming underwater",
    ("gaiden", 14): "Giant Kraken colossal squid sea monster attacking ocean waves",
    ("gaiden", 15): "Thylacine Tasmanian tiger striped marsupial in bushland",
    ("gaiden", 16): "Mermaid siren seated on coastal rock by moonlit sea",
    ("gaiden", 18): "Kappa mythical Japanese river sprite creature among reeds",
    ("gaiden", 58): "Pangolin scaly anteater walking on forest floor",
    ("gaiden", 76): "Pteranodon flying pterosaur soaring over coastal cliffs",
    ("gaiden", 77): "Hippopotamus wading in tropical river",
    ("gaiden", 85): "Emperor penguin standing upright on arctic ice floe",
    ("gaiden", 86): "Secretarybird long-legged snake-eating raptor on savanna",
    ("gaiden", 87): "Pink flamingo standing on one leg in shallow lagoon water",
    ("gaiden", 88): "Oxpecker rhinoceros bird perched on branch",
    ("gaiden", 89): "Giant reticulated python coiled on jungle tree branch",
    ("gaiden", 90): "Wild ape-man mythical beast-man in dense forest",
    ("gaiden", 98): "Great Sphinx of Giza monumental stone statue in desert",
    ("gaiden", 99): "Holy Grail radiant golden jeweled chalice",
    ("gaiden", 100): "Nazca Lines giant hummingbird desert geoglyph aerial view",
    ("gaiden", 101): "Dancing Shiva Nataraja ornate bronze statue",
    ("gaiden", 102): "Han Dynasty Jade Burial Suit sewn with gold wire",
    ("gaiden", 103): "Platypus swimming in clear riverbank water",

    # Gaiden-only Items (12)
    ("gaiden", 153): "Embroidered Islamic silk veil and turquoise-gold tunic dress",
    ("gaiden", 154): "Cursed black demon curved sword with dark steel blade and crimson-violet sheen",
    ("gaiden", 155): "Iridescent crimson and obsidian evil dragon scale relic",
    ("gaiden", 156): "Luminous blue-white Fairy's Tear crystal pendant jewel",
    ("gaiden", 157): "Heavy Chinese demon-head dadao broadsword with ring pommel",
    ("gaiden", 158): "Pattern-welded Damascus steel curved sword",
    ("gaiden", 159): "Swiss basket-hilt long estoc rapier",
    ("gaiden", 160): "Gilded jeweled royal ceremonial sword",
    ("gaiden", 161): "Dignified ornate gilded gold and enameled Renaissance ceremonial knight cuirass breastplate and pauldrons decorated with blue sapphire cabochons (clean armor torso silhouette only, NO face, NO mouth, NO teeth)",
    ("gaiden", 162): "Celestial jade-and-gold Queen Mother's sacred sword",
    ("gaiden", 163): "Enchanted silver-teal elven fairy scale armor",
    ("gaiden", 164): "Dark demon-sealing obsidian-black spiked and horned knight great helm",
}


def build_catalog() -> list[dict[str, Any]]:
    entries: list[dict[str, Any]] = []
    for i in range(85):
        entries.append({
            "key": f"u_{i:03d}", "campaign": "uw2", "id": i, "kind": "discovery",
            "src": os.path.join("web", "assets", "art", "discoveries", f"disc_{i:03d}.png"),
            "desc": ITEM_DESCRIPTIONS[("uw2", i)],
        })
    for i in range(85, 128):
        entries.append({
            "key": f"u_{i:03d}", "campaign": "uw2", "id": i, "kind": "item",
            "src": os.path.join("web", "assets", "art", "discoveries", f"disc_{i:03d}.png"),
            "desc": ITEM_DESCRIPTIONS[("uw2", i)],
        })
    for i in GAIDEN_UNIQUE_DISCS:
        entries.append({
            "key": f"g_{i:03d}", "campaign": "gaiden", "id": i, "kind": "discovery",
            "src": os.path.join("web", "assets", "art", "gaiden", "discoveries", f"disc_{i:03d}.png"),
            "desc": ITEM_DESCRIPTIONS[("gaiden", i)],
        })
    for i in GAIDEN_UNIQUE_ITEMS:
        entries.append({
            "key": f"g_{i:03d}", "campaign": "gaiden", "id": i, "kind": "item",
            "src": os.path.join("web", "assets", "art", "gaiden", "discoveries", f"disc_{i:03d}.png"),
            "desc": ITEM_DESCRIPTIONS[("gaiden", i)],
        })
    return entries


def prep_refs() -> None:
    os.makedirs(REFS_DIR, exist_ok=True)
    os.makedirs(RAW_DIR, exist_ok=True)
    cat = build_catalog()
    for e in cat:
        src = Image.open(os.path.join(ROOT, e["src"])).convert("RGB")
        up = src.resize((384, 384), Image.Resampling.NEAREST)
        up.save(os.path.join(REFS_DIR, f"{e['key']}.png"), optimize=True)
    with open(os.path.join(REFS_DIR, "catalog.json"), "w", encoding="utf-8") as f:
        json.dump(cat, f, ensure_ascii=False, indent=2)
    print(f"[prep_refs] Prepared {len(cat)} single-item 384x384 refs in {os.path.relpath(REFS_DIR, ROOT)}")


def _find_raw(key: str) -> str | None:
    for stem in (key, f"{key}_1", f"{key}_0"):
        for ext in (".jpg", ".png", ".jpeg", ".webp"):
            p = os.path.join(RAW_DIR, f"{stem}{ext}")
            if os.path.exists(p):
                return p
    return None


def _build_prompt(entry: dict[str, Any]) -> str:
    desc = entry["desc"]
    if entry["kind"] == "discovery":
        return (
            "Repaint this pixel-art reference as a full-bleed square illustration in crisp, vibrant 1990s Japanese "
            "Neo-Classical RPG hand-painted watercolor and clean fine black-ink pen line art (classic KOEI Uncharted "
            "Waters II HD remaster style): bright clear azure daylight sky where appropriate, luminous fresh "
            "transparent watercolor washes with subtle cotton watercolor paper grain, crisp clean black ink outlines "
            "and subtle pen hatching, vivid saturated natural colors, clean modern HD clarity (NOT yellowed antique "
            "paper, NOT sepia parchment, NO pixel-art dither dots, NO border frame, NO text or labels). "
            f"Strictly preserve the exact subject, pose, facing direction, and composition of the reference image. Subject: {desc}."
        )
    return (
        "Repaint this pixel-art icon as a full-bleed square RPG equipment illustration in crisp, vibrant 1990s "
        "Japanese Neo-Classical hand-painted watercolor and clean fine black-ink pen line art (classic KOEI Uncharted "
        "Waters II HD remaster style): bold clean black ink outlines, luminous transparent watercolor shading with "
        "subtle paper grain, realistic gleaming forged steel, polished brass, burnished gold, rich leather, silk, "
        "and faceted gemstone highlights. Center the item heroically with the exact angle and silhouette of the "
        "reference icon against a clean smooth deep-navy slate-indigo watercolor studio vignette backdrop "
        f"(NO pixel-art dither dots, NO yellowed paper, NO border frame, NO text or labels). Subject: {desc}."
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
                    "aspect_ratio": "1:1",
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


def _clean_square_resize(im: Image.Image) -> Image.Image:
    rgb = im.convert("RGB")
    w, h = rgb.size
    if w != h:
        side = min(w, h)
        dx = (w - side) // 2
        dy = (h - side) // 2
        rgb = rgb.crop((dx, dy, dx + side, dy + side))

    arr = np.array(rgb, dtype=np.float32)
    ch, cw, _ = arr.shape
    luma = 0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]
    sat = arr.max(axis=2) - arr.min(axis=2)
    corners_white = (
        luma[2, 2] > 224.0
        and luma[2, cw - 3] > 224.0
        and luma[ch - 3, 2] > 224.0
        and luma[ch - 3, cw - 3] > 224.0
    )
    if corners_white:
        max_t = int(min(ch, cw) * 0.085)
        is_w = lambda l1d, s1d: float(l1d.mean()) > 226.0 and float(l1d.std()) < 30.0 and float(s1d.mean()) < 26.0
        top, bot, left, right = 0, ch, 0, cw
        while top < max_t and is_w(luma[top, left:right], sat[top, left:right]):
            top += 1
        while ch - bot < max_t and is_w(luma[bot - 1, left:right], sat[bot - 1, left:right]):
            bot -= 1
        while left < max_t and is_w(luma[top:bot, left], sat[top:bot, left]):
            left += 1
        while cw - right < max_t and is_w(luma[top:bot, right - 1], sat[top:bot, right - 1]):
            right -= 1
        if top > 0 or left > 0 or bot < ch or right < cw:
            rgb = rgb.crop((left, top, right, bot))
            nw, nh = rgb.size
            if nw != nh:
                side = min(nw, nh)
                rgb = rgb.crop(((nw - side) // 2, (nh - side) // 2, (nw - side) // 2 + side, (nh - side) // 2 + side))

    # Trim 3px outer edge against any subtle deckle/JPEG edge artifact
    if rgb.width >= 256:
        rgb = rgb.crop((3, 3, rgb.width - 3, rgb.height - 3))
    return rgb.resize((OUT_SIZE, OUT_SIZE), Image.Resampling.LANCZOS)


def _make_qa_sheet(entries: list[tuple[str, Image.Image, Image.Image]], out_path: str) -> None:
    cols = 6
    rows = (len(entries) + cols - 1) // cols
    cell_w, cell_h = 220, 148
    sheet = Image.new("RGB", (cols * cell_w, rows * cell_h), (24, 24, 30))
    draw = ImageDraw.Draw(sheet)
    for i, (tag, orig, hd) in enumerate(entries):
        r, c = divmod(i, cols)
        x0, y0 = c * cell_w + 6, r * cell_h + 6
        sheet.paste(orig.resize((88, 88), Image.Resampling.NEAREST), (x0, y0 + 18))
        sheet.paste(hd.resize((112, 112), Image.Resampling.LANCZOS), (x0 + 94, y0 + 6))
        draw.text((x0, y0), tag[:24], fill=(235, 220, 180))
    sheet.save(out_path, optimize=True)


def build_all() -> int:
    os.makedirs(UW2_HD_DIR, exist_ok=True)
    os.makedirs(GAIDEN_HD_DIR, exist_ok=True)
    cat = build_catalog()

    missing: list[str] = []
    qa_disc: list[tuple[str, Image.Image, Image.Image]] = []
    qa_item: list[tuple[str, Image.Image, Image.Image]] = []
    written_uw2 = 0
    written_gaiden = 0

    for e in cat:
        raw_p = _find_raw(e["key"])
        if not raw_p:
            missing.append(e["key"])
            continue
        with Image.open(raw_p) as raw_im:
            hd_im = _clean_square_resize(raw_im)
        out_dir = UW2_HD_DIR if e["campaign"] == "uw2" else GAIDEN_HD_DIR
        out_p = os.path.join(out_dir, f"disc_{e['id']:03d}.png")
        hd_im.save(out_p, optimize=True)
        if e["campaign"] == "uw2":
            written_uw2 += 1
        else:
            written_gaiden += 1
        orig_im = Image.open(os.path.join(ROOT, e["src"])).convert("RGB")
        tag = f"{e['key']} {e['desc'][:14]}"
        if e["kind"] == "discovery":
            qa_disc.append((tag, orig_im, hd_im))
        else:
            qa_item.append((tag, orig_im, hd_im))

    if missing:
        print(f"[build] Missing {len(missing)} raw images: {' '.join(missing[:20])}")
        return 1

    for gk, uk in GAIDEN_SHARED_MAP.items():
        shutil.copyfile(
            os.path.join(UW2_HD_DIR, f"disc_{uk:03d}.png"),
            os.path.join(GAIDEN_HD_DIR, f"disc_{gk:03d}.png"),
        )
        written_gaiden += 1

    os.makedirs(REFS_DIR, exist_ok=True)
    for i in range(0, len(qa_disc), 36):
        _make_qa_sheet(qa_disc[i : i + 36], os.path.join(REFS_DIR, f"qa_disc_{i // 36}.png"))
    for i in range(0, len(qa_item), 36):
        _make_qa_sheet(qa_item[i : i + 36], os.path.join(REFS_DIR, f"qa_item_{i // 36}.png"))

    print(f"[build] Wrote {written_uw2} UW2 + {written_gaiden} Gaiden HD PNGs (256x256) and QA contact sheets.")
    return 0


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--prep-refs", action="store_true", help="Generate 161 single-item 384x384 refs")
    ap.add_argument("--gflow", action="store_true", help="Generate missing raw images concurrently via gflow CLI")
    ap.add_argument("--chunk-size", type=int, default=50, help="Prompts per gflow run batch (default: 50)")
    ap.add_argument("--only", nargs="*", help="Only process specific keys (e.g. u_000 u_085)")
    ap.add_argument("--project", default=DEFAULT_PROJECT_ID, help="Google Flow project id")
    args = ap.parse_args()
    if args.prep_refs:
        prep_refs()
    elif args.gflow:
        sys.exit(run_gflow_batch_config(set(args.only) if args.only else None, args.project, args.chunk_size))
    else:
        sys.exit(build_all())


if __name__ == "__main__":
    main()
