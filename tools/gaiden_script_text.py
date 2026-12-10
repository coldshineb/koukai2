"""Separate Win95 stage programs from SNR dialogue by the actual DB instruction references."""
import re

DIRECTIONS = dict(zip("URDL", ("up", "right", "down", "left")))
DIRECTION_CODES = {name: code for code, name in DIRECTIONS.items()}


def encode_movement(commands):
    out = []
    for kind, *args in commands:
        if kind == "source":
            out.append(args[0])
        elif kind == "wait":
            out.append("W" + "".join(map(str, args)))
        else:
            code = DIRECTION_CODES[args[0]]
            out.append((code if kind == "walk" else code.lower()) + "".join(map(str, args[1:])))
    return "".join(out)


def parse_movement(program):
    commands = []
    for token in re.finditer(r"([A-Za-z])([0-9]*)|[^A-Za-z]+", program):
        code, digits = token.groups()
        direction = DIRECTIONS.get(code.upper()) if code else None
        if direction or code == "W":
            count = [] if not digits else [int(digits) if len(digits) < 10 and str(int(digits)) == digits else digits]
            if direction:
                commands.append(["walk" if code.isupper() else "face", direction, *count])
            else:
                commands.append(["wait", *count])
        elif commands and commands[-1][0] == "source":
            commands[-1][1] += token[0]
        else:
            commands.append(["source", token[0]])
    if encode_movement(commands) != program:
        raise ValueError(f"stage program did not round-trip: {program!r}")
    return commands


def label_gaiden_script_text(lines, scenario):
    scripts, dialogue = set(), set()
    for chapter in scenario["chapters"]:
        for section in chapter["sections"] if chapter else ():
            for ins in section["code"] if section else ():
                if ins["k"] == "stage_nop" and ins["op"] == 0xdb:
                    scripts.add(ins["a1"])
                if "msg" in ins:
                    dialogue.add(ins["msg"])
    if scripts & dialogue:
        raise ValueError(f"stage program ID used as dialogue: {sorted(scripts & dialogue)}")
    result = list(lines)
    for i in scripts:
        if not 0 <= i < len(result) or not isinstance(result[i], str):
            raise ValueError(f"invalid stage program ID: {i}")
        result[i] = {"movement": parse_movement(result[i])}
    return result
