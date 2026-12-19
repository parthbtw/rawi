#!/usr/bin/env python3
"""Writes plans/film.json: the stretches the film is rendered in.

    python3 scripts/plan.py

A stretch where something moves fast is rendered with 4 or 6 pictures for
every frame, which are mixed into real motion blur. The rest has one picture
a frame. Stretches end at scene changes, and calm ones are cut into pieces of
about ten seconds, so that a change to one scene costs little to render again.
"""
import json
import math
import os

FILM = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# Stretches with real motion blur: from, to, pictures per frame.
BLUR = [
    (0.3, 1.3, 4),  # the thread is drawn across the black
    (14.0, 14.7, 4),  # the frame splits open, shards fly from the seam
    (19.5, 21.0, 4),  # the thread becomes a thousand pieces
    (24.0, 25.0, 4),  # the wrong pieces run to one side
    (26.0, 28.0, 6),  # the pieces gather, the ground opens, the mark opens
    (35.1, 37.6, 6),  # the tilt into the pale sky
    (75.5, 76.5, 6),  # the whip to the heritage words
    (82.6, 83.6, 4),  # in on the first caption, once the word is in the passport count
    (85.1, 86.3, 4),  # back for the word's sheet
    (90.2, 91.5, 4),  # up to the passport count
    (107.0, 107.6, 4),  # in on the details and the WhatsApp field
    (108.4, 109.6, 4),  # the band goes into the phone, the card dissolves in
    (112.0, 113.0, 4),  # to the poster
    (113.9, 115.2, 4),  # the paper
    (118.5, 119.7, 4),  # a visitor's phone flies in
    (120.1, 121.4, 4),  # the phone steps to the middle
    (129.5, 130.6, 6),  # the whip to the Majlis
    (137.9, 139.9, 4),  # the room
    (144.9, 145.9, 4),  # the languages
    (151.0, 152.6, 4),  # the camera pulls back to the big screen on the wall
    (155.5, 156.9, 4),  # across to the poster, which rises out of the thread
    (160.0, 168.6, 4),  # the pills, the wall leaves
    (175.5, 176.9, 4),  # the pale ground opens
    (192.0, 193.1, 4),  # the chart leaves
    (209.0, 210.0, 6),  # along the thread to the poster
    (215.0, 216.0, 6),  # along the thread to the visitor's phone
    (219.5, 221.0, 4),  # the camera steps back
    (222.0, 223.2, 4),  # the ground falls to black
    (224.0, 225.0, 4),  # the mark opens and draws the thread in
    (237.5, 238.2, 4),  # the thread runs out flat
]
SCENES = [0, 8, 26, 36, 76, 98, 130, 160, 176, 204, 222, 240]


def main():
    cuts = sorted(set(SCENES) | {a for a, _, _ in BLUR} | {b for _, b, _ in BLUR})

    def sub_at(a, b):
        for x, y, s in BLUR:
            if a >= x - 1e-9 and b <= y + 1e-9:
                return s
        return 1

    out = []
    for a, b in zip(cuts, cuts[1:]):
        sub = sub_at(a, b)
        if sub > 1 or b - a <= 13:
            out.append({"from": a, "to": b, "sub": sub})
            continue
        pieces = math.ceil((b - a) / 10)
        inner = [math.floor(a + (b - a) * i / pieces + 0.5) for i in range(1, pieces)]
        edges = [a] + [e for e in inner if a + 2 < e < b - 2] + [b]
        for x, y in zip(edges, edges[1:]):
            out.append({"from": x, "to": y, "sub": 1})
    for one, two in zip(out, out[1:]):
        assert abs(two["from"] - one["to"]) < 1e-9, (one, two)
    assert out[0]["from"] == 0 and out[-1]["to"] == 240
    with open(os.path.join(FILM, "plans", "film.json"), "w") as f:
        f.write('{\n  "segments": [\n' + ",\n".join("    " + json.dumps(s) for s in out) + "\n  ]\n}\n")
    pictures = sum((s["to"] - s["from"]) * 60 * s["sub"] for s in out)
    blurred = sum(s["to"] - s["from"] for s in out if s["sub"] > 1)
    print(f"{len(out)} stretches, {int(pictures)} pictures, {blurred:.1f} s with motion blur")


if __name__ == "__main__":
    main()
