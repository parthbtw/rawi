#!/usr/bin/env python3
"""Writes src/data/touches.json: where and when a finger touched the screen
in each take of the live app, read from the capture's own record.

    python3 scripts/touches.py [captures/motion folder]

The brief asks for taps to show as a finger touch. The capture machine wrote
down every touch it made (taps, presses and scrolls) with its time in seconds
from the first frame and its place in points of the screen, so the film draws
each one where and when it happened. Nothing else is taken from the record.
Scrolls that start at the very edge of the screen are left out: the capture
machine scrolled from the edge so that it would not press anything.
"""
import json
import os
import sys

FILM = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CAPTURES = sys.argv[1] if len(sys.argv) > 1 else "/mnt/project-files/film/captures/motion"

# Folder under public/captures/takes, and the capture it was cut from.
TAKES = {
    "listen-b": "c-live-welcome-to-listen-short-en-2x-b",
    "heritage-joined": "e-story-sheet-to-passport-en-2x",
    "s5-more": "e-passport-more-words-en-2x",
    "s5-phrase": "e-home-phrase-add-en-2x",
    "maker": "d-live-maker-stall-en-2x",
    "stall-open-turn": "e-card-stall-open-turn-en-2x",
    "stall-visitor-lines": "e-card-stall-visitor-lines-en-2x",
    "majlis-host-en": "f-majlis-host-en-2x",
    "s8-card": "e-card-stall-open-turn-en-2x",
    "s8-story": "e-story-to-passport-en-2x",
    "s8-poster": "e-card-stall-poster-en-2x",
    "s8-phrase": "e-home-phrase-word-page-en-2x",
    "s8-clip": "g-clip-saved-sample-en-2x",
    "s8-search": "g-search-typed-bisht-en-2x",
    "s8-places": "g-home-places-scroll-en-2x",
    "s8-switch": "g-language-switch-home-more-home-2x",
}
SCREEN_W = 390
EDGE = 24


def touches(capture):
    with open(os.path.join(CAPTURES, capture + ".json")) as f:
        record = json.load(f)
    out = []
    for e in record.get("events") or []:
        kind = e.get("type")
        if kind == "tap":
            out.append({"k": "tap", "t": e["t"], "x": e["x"], "y": e["y"], "d": e.get("hold_ms", 90) / 1000, "what": e.get("what", "")})
        elif kind == "press":
            out.append({"k": "press", "t": e["t"], "x": e["x"], "y": e["y"], "d": e["ms"] / 1000, "what": e.get("what", "")})
        elif kind == "drag":
            a, b = e["from"], e["to"]
            if min(a["x"], b["x"]) < EDGE or max(a["x"], b["x"]) > SCREEN_W - EDGE:
                continue
            out.append(
                {
                    "k": "drag",
                    "t": e["t"],
                    "x": a["x"],
                    "y": a["y"],
                    "x2": b["x"],
                    "y2": b["y"],
                    "d": e["ms"] / 1000,
                    "eased": bool(e.get("eased")),
                    "what": e.get("what", ""),
                }
            )
    return out


def main():
    data = {take: touches(capture) for take, capture in TAKES.items()}
    path = os.path.join(FILM, "src", "data", "touches.json")
    with open(path, "w") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
        f.write("\n")
    print(sum(len(v) for v in data.values()), "touches in", len(data), "takes:", os.path.relpath(path, FILM))


if __name__ == "__main__":
    main()
