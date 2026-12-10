"""Lossless MAIN.EXE text using the game's own font; shared with TextCodec.encode."""
import json
from functools import lru_cache
from pathlib import Path
from charmap_data import legacy_characters

_CHARMAP = Path(__file__).resolve().parents[1] / "web" / "assets" / "font" / "charmap.json"


@lru_cache(maxsize=8)
def _decoder(path):
    chars = legacy_characters(json.loads(path.read_text(encoding="utf-8")))
    codes = {text: code for code, text in chars.items()}

    def decode(raw):
        out = []
        i = 0
        while i < len(raw):
            byte = raw[i]
            if byte >= 0x81 and i + 1 < len(raw):
                code = (byte << 8) | raw[i + 1]
                glyph = chars.get(code)
                if glyph is not None and len(glyph) == 1 and ord(glyph) >= 0x80 and codes[glyph] == code:
                    out.append(glyph)
                else:
                    out.append("{#%04X}" % code)
                i += 2
            else:
                if byte == 0x0A:
                    out.append("\n")
                elif 0x20 <= byte <= 0x7E and byte not in (0x7B, 0x7D):
                    out.append(chr(byte))
                else:
                    out.append("{%02X}" % byte)
                i += 1
        return "".join(out)
    return decode


def asset_text_decoder(assets=None):
    """Decoder for unterminated C strings/records. Use shipped map for scratch outputs."""
    path = Path(assets) / "font" / "charmap.json" if assets else _CHARMAP
    return _decoder(path.resolve() if path.is_file() else _CHARMAP)
