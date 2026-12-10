"""Shared on-disk art manifest schema for both game campaigns."""
import json
from pathlib import Path


def semantic_manifest(manifest):
    """Keep image choices and frame order; name coordinates and avoid duplicate entries."""
    if manifest["format"] == "uw2-art-v2":
        return manifest
    if manifest["format"] != "uw2-art-v1":
        raise ValueError("Unknown art manifest format")

    assets_by_path = {}
    for table, field in (("buildings", "buildingId"), ("ships", "shipTypeId"), ("backgrounds", "backgroundKey")):
        for key, image in manifest[table].items():
            assets_by_path[image["path"]] = (image, {
                field: key if table == "backgrounds" else int(key)
            })
    for file, entries in manifest.get("graph", {}).items():
        refs = {}
        for index, image in enumerate(entries):
            if image is None:
                continue
            original, ref = assets_by_path.get(image["path"], (None, None))
            refs[str(index)] = ref if original == image else image
        manifest["graph"][file] = refs
    if "ending" in manifest:
        manifest["ending"] = {str(index): entry for index, entry in enumerate(manifest["ending"]) if entry}

    for sheet in manifest.get("duel", {}).get("fighters", {}).values():
        # The base game's PNGs may be kept from the installed manifest during extraction.
        if "actions" in sheet:
            continue
        layers = sheet.pop("entries")
        if len(layers) != 7 * 5:
            raise ValueError("A duel fighter requires seven groups of body plus four weapon layers")

        def frame(old):
            if old["w"] * 8 != old["sw"] or old["h"] != old["sh"]:
                raise ValueError("Duel frame source and draw dimensions disagree")
            return {
                "drawOrigin": {"column8px": old["x"], "pixelY": old["y"]},
                "atlasRect": {"x": old["sx"], "y": old["sy"], "width": old["sw"], "height": old["sh"]},
            }

        sheet["actions"] = [
            {"body": [frame(f) for f in layers[i]],
             "weaponLayers": [[frame(f) for f in frames] for frames in layers[i+1:i+5]]}
            for i in range(0, len(layers), 5)
        ]
    manifest["format"] = "uw2-art-v2"
    return manifest


def manifest_json(manifest):
    def emit(value, level=0):
        # The complete placement/clip pair stays on one line for quick visual review.
        if isinstance(value, dict) and set(value) != {"drawOrigin", "atlasRect"}:
            if not value:
                return "{}"
            body = [json.dumps(k) + ": " + emit(v, level + 1) for k, v in value.items()]
            start, end = "{", "}"
        elif isinstance(value, list):
            if not value:
                return "[]"
            body = [emit(v, level + 1) for v in value]
            start, end = "[", "]"
        else:
            return json.dumps(value, ensure_ascii=False)
        pad = "  " * (level + 1)
        return start + "\n" + ",\n".join(pad + line for line in body) + "\n" + "  " * level + end

    return emit(semantic_manifest(manifest)) + "\n"


def write_art_manifest(path, manifest):
    Path(path).write_text(manifest_json(manifest), encoding="utf-8")
