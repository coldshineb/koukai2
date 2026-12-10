"""Read/write the single canonical DOS two-byte code → Unicode mapping."""
import json
from pathlib import Path


def legacy_characters(document):
    return {int(code, 16): text for code, text in document["legacyCodeToUnicode"].items()}


def charmap_document(rows, glyph_aliases):
    characters = {f"{code:04X}": text for code, _atlas, _slot, text in rows}
    if len(characters) != len(rows) or len(set(characters.values())) != len(rows):
        raise ValueError("Canonical DOS character map is not one-to-one")
    return {
        "format": "uw2-dos-charmap-v1",
        "legacyCodeToUnicode": characters,
        "glyphAliases": dict(sorted(glyph_aliases.items())),
    }


def write_charmap(path, rows, glyph_aliases):
    Path(path).write_text(json.dumps(
        charmap_document(rows, glyph_aliases), ensure_ascii=False, indent=1
    ) + "\n", encoding="utf-8")
