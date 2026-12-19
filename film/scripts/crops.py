#!/usr/bin/env python3
"""Cuts the pieces of the app captures that the film shows on their own.

    python3 scripts/crops.py

Nothing is redrawn: each piece is a rectangle of a capture, and the Voice
card keeps its own round corners. The captures and these pieces stay out of
git (public/captures).
"""
import os

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
CAPTURES = os.path.join(HERE, "..", "public", "captures")
STILLS = os.path.join(CAPTURES, "stills")
OUT = os.path.join(CAPTURES, "crops")


def rounded_alpha(w, h, r):
    ys, xs = np.mgrid[0:h, 0:w]
    qx = np.abs(xs + 0.5 - w / 2) - (w / 2 - r)
    qy = np.abs(ys + 0.5 - h / 2) - (h / 2 - r)
    outside = np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0) - r
    return np.clip(0.5 - outside, 0, 1)


def main():
    os.makedirs(OUT, exist_ok=True)
    # The woven band of the example stall card (scene 6).
    front = Image.open(os.path.join(STILLS, "en", "card-stall-front.png")).convert("RGB")
    front.crop((232, 852, 232 + 706, 852 + 226)).save(os.path.join(OUT, "stall-band.png"))
    # The example Voice card, alone (scene 10): the card's own rectangle and corners.
    box = (189, 441, 981, 1427)
    card = Image.open(os.path.join(STILLS, "en", "card-voice-front.png")).convert("RGB").crop(box)
    w, h = card.size
    rgba = np.dstack([np.asarray(card), np.round(rounded_alpha(w, h, 60) * 255).astype(np.uint8)])
    Image.fromarray(rgba, "RGBA").save(os.path.join(OUT, "voice-card.png"))
    print("stall-band.png 706x226, voice-card.png", f"{w}x{h}")


if __name__ == "__main__":
    main()
