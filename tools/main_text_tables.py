"""Human-readable tables for the main (DOS) edition; validate each table against its original bytes."""
import json
import re
import struct
from pathlib import Path

FILES = {"colony": "COLONY.DAT", "item_mes": "ITEM.MES", "menu": "MENU.DAT", "message": "MESSAGE.DAT"}
ESC_KEYS = {"C": "foreground", "B": "background", "F": "escF"}
CTRL = re.compile(r"\{1B\}([CBF])([0-9])|\{([0-9A-F]{2})\}")


def decode_lossless(bs, codec):
    text = codec.decode(bs)
    if codec.encode(text) == bs:
        return text
    result = []
    i = 0
    while i < len(bs):
        token = bs[i:i + (2 if bs[i] >= 0x81 and i + 1 < len(bs) else 1)]
        char = codec.decode(token)
        result.append(char if codec.encode(char) == token else (
            "{#%04X}" % int.from_bytes(token, "big") if len(token) == 2 else "{%02X}" % token[0]))
        i += len(token)
    return "".join(result)


def message_parts(text):
    if not CTRL.search(text):
        return text
    parts, pos = [], 0
    for match in CTRL.finditer(text):
        if pos < match.start():
            parts.append(text[pos:match.start()])
        parts.append({ESC_KEYS[match[1]]: int(match[2])} if match[1] else {"byte": int(match[3], 16)})
        pos = match.end()
    if pos < len(text):
        parts.append(text[pos:])
    return parts


def parse_table(kind, data, codec):
    dec = lambda b: decode_lossless(b, codec)
    rows = []
    if kind in ("colony", "item_mes"):
        width = 177 if kind == "colony" else 145
        if len(data) % width:
            raise ValueError(f"truncated {kind} records")
        for start in range(0, len(data), width):
            rec = data[start:start + width]
            if rec[-2:] != b"\n\0":
                raise ValueError(f"unexpected {kind} terminator at {start}")
            if kind == "item_mes":
                rows.append(dec(rec[:-2].rstrip(b" ")))
                continue
            name, pad = rec[:15].split(b"\0", 1)
            row = {"name": dec(name), "icon": rec[15], "description": dec(rec[16:-2].rstrip(b" "))}
            if pad != b" " * len(pad):
                row["nameTail"] = list(pad)  # one original record has non-space residual bytes after NUL
            rows.append(row)
    else:
        head = struct.unpack_from(">H", data)[0]
        offsets = [x[0] for x in struct.iter_unpack(">H", data[:head])] + [len(data)]
        for start, end in zip(offsets, offsets[1:]):
            rec = data[start:end]
            if not rec.endswith(b"\0"):
                raise ValueError(f"unterminated {kind} record at {start}")
            if kind == "message":
                rows.append(message_parts(dec(rec[:-1])))
            else:
                items = [dec(s) for s in rec[2:-1].split(b"\0")]
                if len(items) != rec[1]:
                    raise ValueError(f"bad menu count at {start}")
                rows.append({"width": rec[0], "items": items})
    return rows


def pack_table(kind, rows, codec):
    enc = codec.encode
    chunks = []
    for row in rows:
        if kind == "menu":
            chunks.append(bytes([row["width"], len(row["items"])]) + b"".join(enc(s) + b"\0" for s in row["items"]))
        elif kind == "message":
            text = bytearray()
            for part in [row] if isinstance(row, str) else row:
                if isinstance(part, str):
                    text.extend(enc(part))
                elif "byte" in part:
                    text.append(part["byte"])
                else:
                    k, v = next(iter(part.items()))
                    code = next(cmd for cmd, name in ESC_KEYS.items() if name == k)
                    text.extend(bytes([27, ord(code), 48 + v]))
            chunks.append(bytes(text) + b"\0")
        elif kind == "item_mes":
            chunks.append(enc(row).ljust(143, b" ") + b"\n\0")
        else:
            name = enc(row["name"]) + b"\0"
            tail = bytes(row.get("nameTail", [32] * (15 - len(name))))
            chunks.append(name + tail + bytes([row["icon"]]) + enc(row["description"]).ljust(159, b" ") + b"\n\0")
    if kind in ("menu", "message"):
        pos, offsets = 2 * len(chunks), bytearray()
        for chunk in chunks:
            offsets.extend(struct.pack(">H", pos))
            pos += len(chunk)
        return bytes(offsets) + b"".join(chunks)
    return b"".join(chunks)


def parse_indexed_script_lines(data, codec):
    """Read DOS SNRn.MES and reconstruct its original big-endian offset table."""
    first, = struct.unpack_from(">I", data)
    if first < 4 or first % 4 or first >= len(data):
        raise ValueError("invalid script message table")
    offsets = [off for off, in struct.iter_unpack(">I", data[:first])] + [len(data)]
    rows, packed, header = [], bytearray(), bytearray()
    for start, end in zip(offsets, offsets[1:]):
        if not first <= start < end <= len(data) or data[end - 1] != 0 or 0 in data[start:end - 1]:
            raise ValueError(f"invalid script message at {start}")
        row = decode_lossless(data[start:end - 1], codec)
        rows.append(row)
        header.extend(struct.pack(">I", first + len(packed)))
        packed.extend(codec.encode(row) + b"\0")
    if bytes(header + packed) != data:
        raise ValueError("script message table did not round-trip")
    return rows


# The affirmative branch cancels the job. Keep the existing wording edits
# at extraction time instead of losing them on the next SNR lift.
COMMISSION_CANCEL_QUESTIONS = {
    16: "還做不做？", 20: "還做不做？", 29: "你還做嗎？",
    35: "還做嗎？", 43: "你不想拒絕吧？",
}


def apply_commission_prompt_fixes(rows):
    for index, source in COMMISSION_CANCEL_QUESTIONS.items():
        pre, newline, original = rows[index].rpartition("\n")
        if not newline or original != source:
            raise ValueError(f"unexpected original commission prompt at SNR0.MES:{index}")
        rows[index] = pre + newline + "不想做了嗎？"
    return rows


def dump_rows(rows):
    return "[\n" + ",\n".join(" " + json.dumps(row, ensure_ascii=False, separators=(", ", ": ")) for row in rows) + "\n]\n"


def write_main_text_tables(output, read, codec):
    output = Path(output)
    for kind, filename in FILES.items():
        data = read(filename)
        rows = parse_table(kind, data, codec)
        if pack_table(kind, rows, codec) != data:
            raise ValueError(f"{filename} did not round-trip")
        (output / (kind + ".json")).write_text(dump_rows(rows), encoding="utf-8")
