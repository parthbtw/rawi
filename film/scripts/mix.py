#!/usr/bin/env python3
"""Mixes the film's sound from a cue sheet.

    python3 scripts/mix.py audio/cues.json out/mix.wav [--from 18 --to 38] [--lufs -14] [--report out/mix.json]

The cue sheet names the music, and a list of cues: a file, the second of the
film at which it starts, and how loud. Voices are marked "voice": the music
steps down under them and comes back after. The result is 48 kHz stereo,
brought to the target loudness, with a limiter that keeps the true peak under
-1 dB, and digital silence where the sheet asks for it.

Only numpy and ffmpeg are needed.
"""
import json
import math
import os
import re
import subprocess
import sys
import tempfile

import numpy as np

RATE = 48000


def decode(path):
    """Any sound file as float32, 48 kHz, stereo."""
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", path, "-f", "f32le", "-ac", "2", "-ar", str(RATE), "-"],
        capture_output=True,
        check=True,
    ).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).copy()


def write_wav(path, data, bits=24):
    codec = {16: "pcm_s16le", 24: "pcm_s24le", 32: "pcm_f32le"}[bits]
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ac", "2", "-ar", str(RATE), "-i", "-", "-c:a", codec, path],
        input=data.astype(np.float32).tobytes(),
        check=True,
    )


def loudness(path):
    """Integrated loudness (LUFS) and true peak (dBTP), measured by ffmpeg."""
    err = subprocess.run(
        ["ffmpeg", "-hide_banner", "-nostats", "-i", path, "-af", "ebur128=peak=true", "-f", "null", "-"],
        capture_output=True,
        text=True,
    ).stderr
    tail = err[err.rfind("Summary:") :]
    lufs = float(re.search(r"I:\s+(-?[\d.]+) LUFS", tail).group(1))
    peak = float(re.search(r"Peak:\s+(-?[\d.]+|-inf) dBFS", tail).group(1).replace("-inf", "-200"))
    lra = float(re.search(r"LRA:\s+(-?[\d.]+) LU", tail).group(1))
    return lufs, peak, lra


def db(x):
    return 10 ** (x / 20)


def fades(n, fade_in, fade_out):
    env = np.ones(n, dtype=np.float32)
    a = min(n, int(fade_in * RATE))
    b = min(n, int(fade_out * RATE))
    if a > 1:
        env[:a] *= 0.5 - 0.5 * np.cos(np.linspace(0, math.pi, a, dtype=np.float32))
    if b > 1:
        env[n - b :] *= 0.5 + 0.5 * np.cos(np.linspace(0, math.pi, b, dtype=np.float32))
    return env


def soften_peaks(part, ceiling):
    """Turns single loud peaks down, each over about 10 ms, and leaves the rest alone."""
    peak = np.abs(part).max(axis=1)
    need = np.minimum(1.0, ceiling / np.maximum(peak, 1e-9)).astype(np.float32)
    if float(need.min()) >= 1.0:
        return part
    win = int(0.010 * RATE)
    padded = np.pad(need, (win, win), mode="edge")
    held = np.lib.stride_tricks.sliding_window_view(padded, 2 * win + 1).min(axis=1)
    kernel = np.hanning(win | 1).astype(np.float32)
    kernel /= kernel.sum()
    half = len(kernel) // 2
    smooth = np.convolve(np.pad(held, (half, half), mode="edge"), kernel, mode="valid")
    return part * np.minimum(smooth, 1.0)[:, None]


def place(bus, clip, at, gain_db=0.0, pan=0.0, fade_in=0.0, fade_out=0.0, start=0.0, end=None, limit_db=None):
    a = int(round(start * RATE))
    b = len(clip) if end is None else min(len(clip), int(round(end * RATE)))
    part = clip[a:b].copy()
    if len(part) == 0:
        return 0, 0
    if limit_db is not None:
        # The ceiling is for the sound as it will be heard, after its gain.
        part = soften_peaks(part, db(limit_db - gain_db))
    part *= fades(len(part), max(fade_in, 0.004), max(fade_out, 0.004))[:, None]
    # Equal power pan.
    angle = (pan + 1) * math.pi / 4
    part[:, 0] *= math.cos(angle) * math.sqrt(2)
    part[:, 1] *= math.sin(angle) * math.sqrt(2)
    part *= db(gain_db)
    i = int(round(at * RATE))
    j = min(len(bus), i + len(part))
    if i >= len(bus) or j <= 0:
        return 0, 0
    src = max(0, -i)
    i = max(0, i)
    bus[i:j] += part[src : src + (j - i)]
    return i, j


def duck_curve(voice, depth_db, ahead=0.18, hold=0.45, smooth=0.35, gate_db=-42.0):
    """Gain for the music, per sample: down by depth_db while a voice is heard."""
    hop = 480
    mono = np.abs(voice).max(axis=1)
    blocks = len(mono) // hop
    level = np.sqrt((mono[: blocks * hop].reshape(blocks, hop) ** 2).mean(axis=1) + 1e-12)
    active = (20 * np.log10(level) > gate_db).astype(np.float32)
    # Open a little before each word and stay open through short pauses.
    before = int(ahead * RATE / hop)
    after = int(hold * RATE / hop)
    wide = np.zeros_like(active)
    idx = np.nonzero(active)[0]
    for i in idx:
        wide[max(0, i - before) : i + after + 1] = 1
    k = max(3, int(smooth * RATE / hop) | 1)
    kernel = np.hanning(k)
    kernel /= kernel.sum()
    soft = np.convolve(wide, kernel, mode="same")
    curve = np.interp(np.arange(len(mono)) / hop, np.arange(blocks) + 0.5, soft).astype(np.float32)
    return db(depth_db * curve)


def main():
    args = sys.argv[1:]
    sheet_path, out_path = args[0], args[1]

    def opt(name, fallback=None):
        return args[args.index(name) + 1] if name in args else fallback

    t0 = float(opt("--from", "0"))
    t1 = float(opt("--to", "240"))
    target = float(opt("--lufs", "-14"))
    report_path = opt("--report")
    sheet = json.load(open(sheet_path))
    base = os.path.dirname(os.path.abspath(sheet_path))
    roots = [os.path.join(base, r) for r in sheet.get("roots", ["."])]

    def find(name):
        if os.path.isabs(name):
            return name
        for r in roots:
            p = os.path.join(r, name)
            if os.path.exists(p):
                return p
        raise SystemExit(f"Sound file not found: {name}")

    total = int(round(sheet.get("seconds", 240) * RATE))
    music = np.zeros((total, 2), dtype=np.float32)
    voice = np.zeros((total, 2), dtype=np.float32)
    effects = np.zeros((total, 2), dtype=np.float32)

    cache = {}

    def load(name):
        if name not in cache:
            cache[name] = decode(find(name))
        return cache[name]

    m = sheet.get("music")
    if m:
        clip = load(m["file"])
        place(music, clip, m.get("at", 0.0), m.get("gain_db", 0.0))
    used = []
    for cue in sheet["cues"]:
        if cue.get("off"):
            continue
        clip = load(cue["file"])
        bus = voice if cue.get("voice") else effects
        i, j = place(
            bus,
            clip,
            cue["at"],
            cue.get("gain_db", 0.0),
            cue.get("pan", 0.0),
            cue.get("fade_in", 0.0),
            cue.get("fade_out", 0.0),
            cue.get("from", 0.0),
            cue.get("to"),
            cue.get("limit_db"),
        )
        used.append({"file": cue["file"], "at": cue["at"], "until": round(j / RATE, 3), "voice": bool(cue.get("voice")), "note": cue.get("note", "")})

    # The music steps down under every voice. Extra dips can be written by hand.
    gain = duck_curve(voice, sheet.get("duck_db", -9.0))
    for dip in sheet.get("dips", []):
        a, b = int(dip["from"] * RATE), int(dip["to"] * RATE)
        edge = int(dip.get("edge", 0.4) * RATE)
        shape = np.ones(b - a, dtype=np.float32)
        shape[:edge] = 0.5 - 0.5 * np.cos(np.linspace(0, math.pi, edge))
        shape[-edge:] = 0.5 + 0.5 * np.cos(np.linspace(0, math.pi, edge))
        gain[a:b] *= db(dip["db"] * shape)
    mix = music * gain[:, None] + voice + effects

    # Digital silence where the sheet asks for it.
    for a, b in sheet.get("silence", []):
        mix[int(a * RATE) : int(b * RATE)] = 0

    a, b = int(t0 * RATE), int(t1 * RATE)
    mix = mix[a:b]
    if t0 > 0 or t1 < sheet.get("seconds", 240):
        mix *= fades(len(mix), 0.12 if t0 > 0 else 0, 0.25 if t1 < sheet.get("seconds", 240) else 0)[:, None]

    tmp = tempfile.mkdtemp(prefix="mix-")
    pre = os.path.join(tmp, "pre.wav")
    write_wav(pre, mix, 32)
    lufs0, peak0, _ = loudness(pre)
    push = target - lufs0
    # Sample peak. The AAC encode of the film has added up to 1.4 dB of overshoot on a sharp
    # pluck, so the mix keeps its true peak under -2.7 dB and the finished film stays under -1 dB.
    ceiling = -3.4
    lim = os.path.join(tmp, "lim.wav")
    for attempt in range(4):
        chain = f"volume={push:.3f}dB,alimiter=level_in=1:level_out=1:limit={db(ceiling):.4f}:attack=4:release=60:level=0:asc=1"
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", pre, "-af", chain, "-c:a", "pcm_f32le", lim], check=True)
        lufs1, peak1, lra = loudness(lim)
        if abs(lufs1 - target) <= 0.15 and peak1 < -2.7:
            break
        push += target - lufs1
        if peak1 >= -2.7:
            ceiling -= 0.4
    done = decode(lim)[: len(mix)]
    # The limiter must not move the sound in time: line it up again if it did.
    probe = slice(0, min(len(done), RATE * 30))
    ref = mix[probe].mean(axis=1)
    got = done[probe].mean(axis=1)
    lag = 0
    if np.abs(ref).max() > 0:
        span = 2400
        best = -1.0
        for k in range(-span, span + 1, 1):
            if k >= 0:
                c = float(np.dot(ref[: len(ref) - k], got[k:]))
            else:
                c = float(np.dot(ref[-k:], got[: len(got) + k]))
            if c > best:
                best, lag = c, k
    if lag != 0:
        done = np.roll(done, -lag, axis=0)
        if lag > 0:
            done[-lag:] = 0
        else:
            done[:-lag] = 0
    for a_, b_ in sheet.get("silence", []):
        i, j = int((a_ - t0) * RATE), int((b_ - t0) * RATE)
        if j > 0 and i < len(done):
            done[max(0, i) : max(0, j)] = 0
    write_wav(out_path, done, 24)
    lufs2, peak2, lra2 = loudness(out_path)
    report = {
        "file": out_path,
        "seconds": round(len(done) / RATE, 4),
        "integrated_lufs": lufs2,
        "true_peak_dbtp": peak2,
        "loudness_range_lu": lra2,
        "before_master_lufs": lufs0,
        "master_gain_db": round(push, 2),
        "limiter_lag_samples": lag,
        "cues": used,
    }
    if report_path:
        json.dump(report, open(report_path, "w"), indent=1)
    print(json.dumps({k: v for k, v in report.items() if k != "cues"}, indent=1))


if __name__ == "__main__":
    main()
