#!/usr/bin/env python3
"""Says how loud each voice is against the music under it, and each scene's level.

    python3 scripts/mixcheck.py audio/cues.json
"""
import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mix as M  # noqa: E402

RATE = M.RATE


def level(x):
    return 20 * np.log10(np.sqrt((x**2).mean()) + 1e-9)


def main():
    sheet_path = sys.argv[1]
    sheet = json.load(open(sheet_path))
    base = os.path.dirname(os.path.abspath(sheet_path))
    roots = [os.path.join(base, r) for r in sheet["roots"]]

    def find(name):
        for r in roots:
            p = os.path.join(r, name)
            if os.path.exists(p):
                return p
        raise SystemExit(name)

    total = 240 * RATE
    music = np.zeros((total, 2), dtype=np.float32)
    voice = np.zeros((total, 2), dtype=np.float32)
    effects = np.zeros((total, 2), dtype=np.float32)
    cache = {}

    def load(name):
        if name not in cache:
            cache[name] = M.decode(find(name))
        return cache[name]

    m = sheet["music"]
    M.place(music, load(m["file"]), 0.0, m.get("gain_db", 0.0))
    spans = []
    for c in sheet["cues"]:
        bus = voice if c.get("voice") else effects
        i, j = M.place(bus, load(c["file"]), c["at"], c.get("gain_db", 0), c.get("pan", 0), c.get("fade_in", 0), c.get("fade_out", 0), c.get("from", 0), c.get("to"), c.get("limit_db"))
        if c.get("voice"):
            spans.append((i, j, c["file"]))
    gain = M.duck_curve(voice, sheet.get("duck_db", -9))
    ducked = music * gain[:, None]
    print("voices (dB RMS while speaking, music under them, effects under them, peak of the voice):")
    for i, j, name in spans:
        v = voice[i:j]
        mono = np.abs(v).max(axis=1)
        hop = 4800
        blocks = len(mono) // hop
        lv = np.sqrt((mono[: blocks * hop].reshape(blocks, hop) ** 2).mean(axis=1) + 1e-12)
        act = np.repeat(20 * np.log10(lv) > -40, hop)
        vv = v[: len(act)][act]
        mm = ducked[i:j][: len(act)][act]
        ee = effects[i:j][: len(act)][act]
        print(f"  {i / RATE:7.2f} to {j / RATE:7.2f}  voice {level(vv):6.1f}  music {level(mm):6.1f}  effects {level(ee):6.1f}  peak {20 * np.log10(np.abs(v).max() + 1e-9):5.1f}  {name}")
    names = [(0, 8), (8, 26), (26, 36), (36, 76), (76, 98), (98, 130), (130, 160), (160, 176), (176, 204), (204, 222), (222, 240)]
    print("scenes (dB RMS): music as heard, effects, loudest effect second against the music in that second")
    for n, (a, b) in enumerate(names, 1):
        mm, ee = ducked[a * RATE : b * RATE], effects[a * RATE : b * RATE]
        worst = (-99, 0)
        for s in range(a, b):
            e1 = level(effects[s * RATE : (s + 1) * RATE])
            m1 = level(ducked[s * RATE : (s + 1) * RATE])
            if e1 > -60 and e1 - m1 > worst[0]:
                worst = (e1 - m1, s)
        print(f"  scene {n:2d}  music {level(mm):6.1f}  effects {level(ee):6.1f}  effect over music by {worst[0]:5.1f} dB in second {worst[1]}")


if __name__ == "__main__":
    main()
