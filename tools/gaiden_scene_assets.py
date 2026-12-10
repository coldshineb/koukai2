"""Build named visual scenes from the reviewed KOUKAIGD.EXE opening/ending tables."""
import re


_HEADINGS = ("north", "northEast", "east", "southEast", "south", "southWest", "west", "northWest")


def _ship_start(start):
    return {"x": start["x"], "y": start["y"], "heading": _HEADINGS[start["dir"]]}


def _course(leg):
    return [{"heading": _HEADINGS[direction], "steps": steps} for direction, steps in leg]


def intro_document(m, s):
    # The chase starts relative to Salvador; the old absolute DOS target start
    # (176, 367, NE, delta +4,-4) was not used by the player.
    return {
        "format": "gaiden-intro-v2",
        "miranda": {
            "genoaStreet": {"title": m["act1Title"], "prologue": m["act1Prologue"], "bgm": m["seaBgm"], "dialog": m["act1Dialog"]},
            "genoaApproach": {
                "title": m["act2Title"], "start": _ship_start(m["seaStart"]),
                "outboundLeg": _course(m["leg1"]), "midSeaDialog": m["midSeaDialog"], "arrivalLeg": _course(m["leg2"]),
            },
            "genoaDocks": {"title": m["act3Title"], "dialog": m["act3Dialog"]},
        },
        "salvador": {
            "algiersNight": {"bgm": 13, "dialog": s["act1Dialog"]},
            "pursuit": {
                "title": s["act2Title"], "bgm": s["seaBgm"], "start": _ship_start(s["playerStart"]),
                "targetLead": {"start": 4.5, "end": 1.1}, "course": _course(s["chasePath"]),
                "boardingDialog": s["boardDialog"], "duelTitle": "甲板白刃战 · 萨尔瓦多获胜！",
                "postDuelDialog": s["postDuelDialog"], "yorkDialog": s["yorkDialog"],
            },
        },
    }


def _template(text, names=("given", "family")):
    date_slots = iter(("year", "month", "day"))
    i = 0

    def sub(match):
        nonlocal i
        if match[0] == "%w":
            field = next(date_slots)
        else:
            field = names[i % len(names)]
            i += 1
        return "{" + field + "}"

    return re.sub(r"%[ws]", sub, text)


def _steps(lines, positions, close_after=(), names=("given", "family")):
    assert len(lines) == len(positions)
    steps = []
    for i, (line, pos) in enumerate(zip(lines, positions), 1):
        steps.append({"kind": "line", "position": pos, **line, "text": _template(line["text"], names)})
        if i in close_after:
            steps.append({"kind": "close"})
    return steps


def ending_document(m, s, bad):
    # 26 is the original letter-image cue (0x1a). Slides and line windows match
    # the actual ending flow; introduction on Salvador's ending code 2 only.
    assert len(m["letterLines"]) == 47 and not m["letterLines"][26]
    assert len(s["dialog"]) == 21
    return {
        "format": "gaiden-ending-v2",
        "miranda": {
            "home": {
                "location": m["location"], "background": "ending_genoa_home",
                "dialog": _steps(m["introDialog"], ("bottom", "top", "bottom"), names=("given",)),
            },
            "letter": {
                "lines": m["letterLines"], "eventArt": 8,
                "changeArt": {"afterLine": 26, "eventArt": 9},
                "reply": {"portrait": 130, "text": m["punchline"]},
            },
        },
        "salvador": {
            "tavern": {"location": s["location"], "background": "ending_ceuta_tavern"},
            "tavernIntroduction": _steps(s["dialog"][:5], ("top", "top", "bottom", "top", "bottom"), (3, 5)),
            "wantedPoster": {
                "eventArt": 10,
                "dialog": _steps(s["dialog"][5:19], ("top", "bottom", "top", "bottom", "top", "bottom", "top", "top", "bottom", "bottom", "bottom", "bottom", "top", "bottom"), (14,)),
            },
            "posterCloseUp": {"eventArt": 11, "dialog": _steps(s["dialog"][19:], ("top", "bottom"))},
        },
        "badEndings": {
            key: {"layout": "textOnly" if key in ("journal", "duelDefeat", "retire") else "shipwreckArt",
                  "template": _template(text)}
            for key, text in bad.items()
        },
    }
