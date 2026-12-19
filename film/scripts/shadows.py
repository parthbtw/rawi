#!/usr/bin/env python3
"""Draws the phone's two soft shadows once, as small pictures.

    python3 scripts/shadows.py

A shadow blurred again for every frame makes the render several times
slower. The shadows never change shape, so they are drawn here and the Phone
component shows the pictures. Sizes are in points of the phone (see
src/kit/Phone.tsx); the pictures hold half a pixel for each point, which is
plenty for something this soft.
"""
import os
import subprocess

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "public", "kit")
RES = 0.5  # picture pixels for one point
RADIUS = 58
BODY_H = 866

# name, width of the shadow's box, blur (sigma), strength, space left around the box
SHADOWS = [("wide", 392, 52, 0.42, 160), ("near", 404, 16, 0.34, 52)]
TONES = {"light": (0, 26, 92), "dark": (0, 0, 0)}


def rounded_box(w, h, r, pad):
    """1 inside a box with round corners, 0 outside, soft over one pixel."""
    ys, xs = np.mgrid[0 : int(round((h + 2 * pad) * RES)), 0 : int(round((w + 2 * pad) * RES))]
    x = (xs + 0.5) / RES - pad - w / 2
    y = (ys + 0.5) / RES - pad - h / 2
    qx = np.abs(x) - (w / 2 - r)
    qy = np.abs(y) - (h / 2 - r)
    outside = np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0) - r
    return np.clip(0.5 - outside * RES, 0, 1)


def blur(img, sigma):
    n = int(sigma * 3.5)
    k = np.exp(-0.5 * (np.arange(-n, n + 1) / sigma) ** 2)
    k /= k.sum()
    img = np.apply_along_axis(lambda row: np.convolve(row, k, mode="same"), 1, img)
    return np.apply_along_axis(lambda col: np.convolve(col, k, mode="same"), 0, img)


# Shadows of the things that stand on their own in scene 10, in film pixels:
# name, width, height, corner, blur (sigma), strength, space left around the box.
OBJECTS = [("card", 562, 700, 43, 40, 0.36, 140), ("paper", 566, 800, 3, 36, 0.30, 130)]


def objects():
    for name, w, h, r, sigma, strength, pad in OBJECTS:
        soft = blur(rounded_box(w, h, r, pad), sigma * RES) * strength
        h_px, w_px = soft.shape
        rgba = np.zeros((h_px, w_px, 4), dtype=np.uint8)
        rgba[..., 0], rgba[..., 1], rgba[..., 2] = TONES["light"]
        rgba[..., 3] = np.clip(np.round(soft * 255), 0, 255).astype(np.uint8)
        path = os.path.join(OUT, f"shadow-{name}.png")
        subprocess.run(
            ["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", f"{w_px}x{h_px}", "-i", "-", path],
            input=rgba.tobytes(),
            check=True,
        )
        print(path, f"{w_px}x{h_px}")


def main():
    os.makedirs(OUT, exist_ok=True)
    objects()
    for name, w, sigma, strength, pad in SHADOWS:
        soft = blur(rounded_box(w, BODY_H, RADIUS, pad), sigma * RES) * strength
        h_px, w_px = soft.shape
        for tone, rgb in TONES.items():
            rgba = np.zeros((h_px, w_px, 4), dtype=np.uint8)
            rgba[..., 0], rgba[..., 1], rgba[..., 2] = rgb
            rgba[..., 3] = np.clip(np.round(soft * 255), 0, 255).astype(np.uint8)
            path = os.path.join(OUT, f"phone-shadow-{name}-{tone}.png")
            subprocess.run(
                ["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", f"{w_px}x{h_px}", "-i", "-", path],
                input=rgba.tobytes(),
                check=True,
            )
            print(path, f"{w_px}x{h_px}")


if __name__ == "__main__":
    main()
