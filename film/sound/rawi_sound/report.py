"""Measure a rendered version of the music and write the numbers down.

    python -m rawi_sound.report --dir DIR --version v1 [--pictures PICTURE_DIR]

Reads the full mix and the stems back from disk, so what is measured is what
is delivered. Writes `music-<version>-measure.json` next to the audio and,
if asked, one spectrogram picture for each scene and one of the whole film.
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
from pathlib import Path

import numpy as np
import soundfile as sf

from .grid import BAR, SCENE_NAMES, SCENES, SIXTEENTH, SR, TOTAL, at, scene_span
from .measure import (
    BANDS,
    band_levels,
    clicks,
    correlation,
    grid_error,
    integrated_lufs,
    is_digital_zero,
    loudness_of,
    onsets,
    sample_peak_db,
    short_term_lufs,
    side_to_mid_db,
    spectrogram_png,
    tempo_estimate,
    true_peak_db,
)
from .music import STEMS


def read(path: Path) -> np.ndarray:
    data, rate = sf.read(path, dtype="float64", always_2d=True)
    if rate != SR:
        raise RuntimeError(f"{path} is not at 48 kHz")
    return data


def read_steps(path: Path) -> np.ndarray:
    """The file as whole 24 bit steps."""
    data, _ = sf.read(path, dtype="int32", always_2d=True)
    return data >> 8


def ffmpeg_loudness(path: Path) -> dict:
    """The same loudness figures from ffmpeg's EBU R128 meter, as a second opinion."""
    cmd = [
        "ffmpeg",
        "-hide_banner",
        "-nostats",
        "-i",
        str(path),
        "-af",
        "ebur128=peak=true",
        "-f",
        "null",
        "-",
    ]
    text = subprocess.run(cmd, capture_output=True, text=True, check=False).stderr
    tail = text[text.rfind("Summary:") :]
    out = {}
    for key, pattern in (
        ("integrated_lufs", r"I:\s+(-?[\d.]+) LUFS"),
        ("loudness_range_lu", r"LRA:\s+(-?[\d.]+) LU"),
        ("true_peak_dbtp", r"Peak:\s+(-?[\d.]+) dBFS"),
    ):
        found = re.search(pattern, tail)
        out[key] = float(found.group(1)) if found else None
    return out


def measure(folder: Path, version: str, pictures: Path | None) -> dict:
    full_path = folder / f"music-{version}-full.wav"
    full = read(full_path)
    stems = {name: read(folder / f"music-{version}-stem-{name}.wav") for name in STEMS}
    result: dict = {"version": version}

    info = sf.info(full_path)
    result["file"] = {
        "name": full_path.name,
        "samples": info.frames,
        "seconds": info.frames / info.samplerate,
        "rate_hz": info.samplerate,
        "channels": info.channels,
        "format": info.subtype,
        "exactly_240_seconds": info.frames == TOTAL,
    }

    total = np.zeros((TOTAL, 2), dtype=np.int64)
    for name in STEMS:
        total += read_steps(folder / f"music-{version}-stem-{name}.wav")
    difference = total - read_steps(full_path)
    result["stems_sum_to_full"] = {
        "largest_difference_in_24_bit_steps": int(np.max(np.abs(difference))),
        "bit_exact": not bool(np.any(difference)),
    }

    result["loudness"] = {
        "integrated_lufs": round(integrated_lufs(full), 2),
        "true_peak_dbtp": round(true_peak_db(full), 2),
        "sample_peak_dbfs": round(sample_peak_db(full), 2),
        "short_term_max_lufs": round(float(short_term_lufs(full).max()), 2),
        "ffmpeg_ebur128": ffmpeg_loudness(full_path),
    }

    silence_end = at(3)
    tail_start = at(119)
    nonzero = np.flatnonzero(np.abs(full).max(axis=1) > 0)
    quiet = full[at(118, 3) : at(119)]
    result["silence"] = {
        "bars_1_and_2_digital_zero": is_digital_zero(full[:silence_end]),
        "first_nonzero_sample_seconds": round(int(nonzero[0]) / SR, 4),
        "last_nonzero_sample_seconds": round(int(nonzero[-1]) / SR, 4),
        "from_3_56_digital_zero": is_digital_zero(full[tail_start:]),
        "from_3_58_digital_zero": is_digital_zero(full[at(120) :]),
        "peak_in_last_second_before_3_56_dbfs": round(sample_peak_db(quiet), 1),
        "peak_3_54_to_3_56_dbfs": round(sample_peak_db(full[at(118) : at(119)]), 1),
    }

    scenes = {}
    for scene, (first, last) in SCENES.items():
        a, b = scene_span(scene)
        part = full[a:b]
        bands = band_levels(part)
        row = {
            "name": SCENE_NAMES[scene],
            "bars": f"{first} to {last}",
            "seconds": f"{a / SR:.0f} to {b / SR:.0f}",
            "loudness_lufs": round(loudness_of(part), 1),
            "sample_peak_dbfs": round(sample_peak_db(part), 1),
            "true_peak_dbtp": round(true_peak_db(part), 1),
            "correlation": round(correlation(part), 2),
            "side_to_mid_db": round(side_to_mid_db(part), 1),
            "bands_db": {name: round(bands[name], 1) for name, _, _ in BANDS},
            "stems_lufs": {
                name: round(loudness_of(stems[name][a:b]), 1) for name in STEMS
            },
        }
        speech = 10.0 * np.log10(
            sum(
                10.0 ** (bands[n] / 10.0)
                for n in ("300 Hz to 1 kHz", "1 to 2 kHz", "2 to 5 kHz")
            )
        )
        row["share_300_hz_to_5_khz_db"] = round(float(speech), 1)
        scenes[str(scene)] = row
    result["scenes"] = scenes

    whole = band_levels(full)
    result["spectrum"] = {
        "bands_db_whole_film": {name: round(whole[name], 1) for name, _, _ in BANDS},
        "under_30_hz_db": round(whole["under 30 Hz"], 1),
        "from_2_to_5_khz_db": round(whole["2 to 5 kHz"], 1),
    }
    result["stereo"] = {
        "correlation_whole_film": round(correlation(full), 2),
        "side_to_mid_db_whole_film": round(side_to_mid_db(full), 1),
        "lowest_scene_correlation": min(s["correlation"] for s in scenes.values()),
    }
    result["clicks"] = {"sample_jumps_over_a_quarter_of_full_scale": clicks(full)}

    # Timing: where the drum and pulse hits fall against the sixteenth note grid.
    rhythm = stems["perc"] + stems["pulse"]
    timing = {}
    for label, first, last in (
        ("scene 2", 5, 13),
        ("scenes 5 to 8", 39, 88),
        ("last 8 bars of scene 8", 81, 88),
    ):
        a, b = at(first), at(last + 1)
        found = onsets(rhythm[a:b]) + a
        err = grid_error(found) / SR * 1000.0
        timing[label] = {
            "onsets_found": len(found),
            "largest_distance_from_grid_ms": round(float(np.max(np.abs(err))), 3)
            if len(err)
            else None,
            "mean_distance_from_grid_ms": round(float(np.mean(err)), 3)
            if len(err)
            else None,
        }
    timing["tempo_bpm_scenes_5_to_8"] = round(
        tempo_estimate(rhythm[at(39) : at(89)]), 3
    )
    timing["tempo_bpm_scene_2"] = round(tempo_estimate(rhythm[at(5) : at(14)]), 3)
    timing["tempo_bpm_scene_8"] = round(tempo_estimate(rhythm[at(81) : at(89)]), 3)
    timing["sixteenth_note_samples"] = SIXTEENTH
    timing["bar_samples"] = BAR
    result["timing"] = timing

    (folder / f"music-{version}-measure.json").write_text(
        json.dumps(result, indent=2) + "\n"
    )

    if pictures is not None:
        pictures.mkdir(parents=True, exist_ok=True)
        for scene, (first, last) in SCENES.items():
            a, b = scene_span(scene)
            title = (
                f"Music {version}, scene {scene}: {SCENE_NAMES[scene]}"
                f" (bars {first} to {last})"
            )
            name = f"music-{version}-scene-{scene:02d}.png"
            spectrogram_png(full[a:b], str(pictures / name), title, start_s=a / SR)
        spectrogram_png(
            full,
            str(pictures / f"music-{version}-whole-film.png"),
            f"Music {version}, the whole film",
            bar_lines=False,
        )
    return result


def summary(result: dict) -> str:
    lines = []
    loud = result["loudness"]
    second = loud["ffmpeg_ebur128"]
    lines.append(
        f"integrated {loud['integrated_lufs']} LUFS"
        f" (ffmpeg {second['integrated_lufs']}),"
        f" true peak {loud['true_peak_dbtp']} dBTP"
        f" (ffmpeg {second['true_peak_dbtp']}),"
        f" LRA {second['loudness_range_lu']} LU"
    )
    lines.append(f"stems sum: {result['stems_sum_to_full']}")
    lines.append(f"silence: {result['silence']}")
    head = (
        "scene  LUFS   peak  corr  "
        + "  ".join(f"{n:>6s}" for n in STEMS)
        + "   | "
        + " ".join(
            f"{n.split(' ')[0] + n.split(' ')[1][:1] if n[0].isdigit() else n[:5]:>6s}"
            for n, _, _ in BANDS
        )
    )
    lines.append(head)
    for key, row in result["scenes"].items():
        stems = "  ".join(f"{row['stems_lufs'][n]:6.1f}" for n in STEMS)
        bands = " ".join(f"{row['bands_db'][n]:6.1f}" for n, _, _ in BANDS)
        lines.append(
            f"{key:>5s} {row['loudness_lufs']:6.1f} {row['sample_peak_dbfs']:6.1f}"
            f" {row['correlation']:5.2f}  {stems}   | {bands}"
        )
    lines.append(f"timing: {json.dumps(result['timing'])}")
    lines.append(f"clicks: {result['clicks']}  stereo: {result['stereo']}")
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dir", type=Path, required=True)
    parser.add_argument("--version", default="v1")
    parser.add_argument("--pictures", type=Path, default=None)
    args = parser.parse_args()
    print(summary(measure(args.dir, args.version, args.pictures)))


if __name__ == "__main__":
    main()
