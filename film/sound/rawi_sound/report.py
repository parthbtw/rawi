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
from scipy import signal

from .grid import BAR, SCENE_NAMES, SCENES, SIXTEENTH, SR, TOTAL, at, scene_span
from .measure import (
    BANDS,
    band_levels,
    band_share_db,
    correlation,
    grid_error,
    integrated_lufs,
    is_digital_zero,
    largest_step,
    loudness_of,
    onsets,
    rms_db,
    sample_peak_db,
    short_term_lufs,
    side_to_mid_db,
    spectrogram_png,
    spectrum,
    tempo_estimate,
    third_octaves,
    true_peak_db,
)
from .music import STEMS
from .notes import CHOICES, CUES, KNOWN_ISSUES, NOT_CHECKED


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
        level = rms_db(part)
        freqs, power = spectrum(part)
        row = {
            "name": SCENE_NAMES[scene],
            "bars": f"{first} to {last}",
            "seconds": f"{a / SR:.0f} to {b / SR:.0f}",
            "loudness_lufs": round(loudness_of(part), 1),
            "sample_peak_dbfs": round(sample_peak_db(part), 1),
            "true_peak_dbtp": round(true_peak_db(full, a, b), 1),
            "level_dbfs": round(level, 1),
            # Two bands are followed through the film: what lies under 30 Hz
            # (rumble that no small speaker can play) and the band that a
            # speaking voice needs.
            "under_30_hz_dbfs": round(level + bands["under 30 Hz"], 1),
            "from_300_hz_to_3_khz_dbfs": round(
                level + band_share_db(freqs, power, 300.0, 3000.0), 1
            ),
            "correlation": round(correlation(part), 2),
            "side_to_mid_db": round(side_to_mid_db(part), 1),
            "bands_db": {name: round(bands[name], 1) for name, _, _ in BANDS},
            "stems_lufs": {
                name: round(loudness_of(stems[name][a:b]), 1) for name in STEMS
            },
        }
        scenes[str(scene)] = row
    result["scenes"] = scenes

    whole = band_levels(full)
    loudest = max(scenes, key=lambda key: scenes[key]["loudness_lufs"])
    a, b = scene_span(int(loudest))
    centres, levels = third_octaves(full[a:b])
    result["spectrum"] = {
        "bands_db_whole_film": {name: round(whole[name], 1) for name, _, _ in BANDS},
        "level_dbfs_whole_film": round(rms_db(full), 1),
        "under_30_hz_dbfs_whole_film": round(rms_db(full) + whole["under 30 Hz"], 1),
        "loudest_scene": int(loudest),
        "third_octaves_of_loudest_scene_dbfs": {
            f"{c:.0f}": round(float(v), 1)
            for c, v in zip(centres, levels, strict=True)
            if 900.0 < c < 11_000.0
        },
    }
    low_end = signal.sosfiltfilt(
        signal.butter(4, 150.0, btype="low", fs=SR, output="sos"), full, axis=0
    )
    result["stereo"] = {
        "correlation_whole_film": round(correlation(full), 2),
        "correlation_under_150_hz": round(correlation(low_end), 2),
        "side_to_mid_db_whole_film": round(side_to_mid_db(full), 1),
        "lowest_scene_correlation": min(s["correlation"] for s in scenes.values()),
    }
    jump, where = largest_step(full)
    result["largest_step"] = {
        "share_of_full_scale": round(jump, 3),
        "at_seconds": round(where / SR, 4),
        "sixteenth_notes_from_the_grid": round(
            float(grid_error(np.array([where]))[0]) / SIXTEENTH, 3
        ),
    }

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
    lines.append(f"largest step: {result['largest_step']}")
    lines.append(f"stereo: {result['stereo']}")
    return "\n".join(lines)


def clock(seconds: float) -> str:
    """Film time as minutes and seconds: 0:26.75, 3:56.0."""
    minutes = int(seconds // 60)
    rest = seconds - 60 * minutes
    tenths = round(rest * 10.0)
    if abs(rest * 10.0 - tenths) < 1e-6:
        return f"{minutes}:{rest:04.1f}"
    return f"{minutes}:{rest:05.2f}"


def table(head: list[str], rows: list[list[str]]) -> list[str]:
    lines = ["| " + " | ".join(head) + " |", "|" + " --- |" * len(head)]
    lines += ["| " + " | ".join(row) + " |" for row in rows]
    return lines


def edges(render: dict) -> list[str]:
    """The row of the verdict about clicks."""
    asked = "No clicks"
    if "largest_first_or_last_sample_dbfs" not in render:
        return [
            asked,
            "Nothing is looped, so there are no loop points. The check that"
            " every placed sound starts and ends at zero was added after this"
            " version was rendered (see section 9)",
            "met for loops, edges not measured",
        ]
    worst = render["largest_first_or_last_sample_dbfs"]
    return [
        asked,
        "Nothing is looped, so there are no loop points. All"
        f" {render['sounds_placed']:,} sounds placed in the score start and end"
        f" at zero (largest first or last sample: {worst:.0f} dBFS)",
        "met" if worst < -80.0 else "NOT MET",
    ]


def verdict(result: dict, render: dict) -> list[list[str]]:
    """What was asked, what was measured, and whether it is met."""
    file, loud, quiet = result["file"], result["loudness"], result["silence"]
    second = loud["ffmpeg_ebur128"]
    scenes, timing = result["scenes"], result["timing"]
    step_ms = 1000.0 / SR * (SR // 1000)
    worst = max(
        timing[key]["largest_distance_from_grid_ms"]
        for key in ("scene 2", "scenes 5 to 8")
    )
    with_music = {key: row for key, row in scenes.items() if key != "1"}
    under = {
        key: row["under_30_hz_dbfs"] - row["level_dbfs"]
        for key, row in with_music.items()
    }
    worst_scene = max(under, key=lambda key: under[key])
    rumble = under[worst_scene]
    with_music = list(with_music.values())
    presence = [row["bands_db"]["2 to 5 kHz"] for row in with_music]
    lowest = result["stereo"]["lowest_scene_correlation"]

    def mark(ok: bool) -> str:
        return "met" if ok else "NOT MET"

    return [
        [
            "Exactly 240.000 s, 48 kHz, 24 bit, stereo",
            f"{file['samples']:,} samples, {file['seconds']:.3f} s,"
            f" {file['rate_hz']:,} Hz, {file['format']}, {file['channels']} channels",
            mark(
                file["exactly_240_seconds"]
                and file["rate_hz"] == SR
                and file["channels"] == 2
                and file["format"] == "PCM_24"
            ),
        ],
        [
            "About -16 LUFS integrated",
            f"{loud['integrated_lufs']:.1f} LUFS on this project's meter,"
            f" {second['integrated_lufs']:.1f} LUFS on ffmpeg's",
            mark(
                abs(loud["integrated_lufs"] + 16.0) <= 0.5
                and abs(second["integrated_lufs"] + 16.0) <= 0.5
            ),
        ],
        [
            "True peak under -2 dB",
            f"{loud['true_peak_dbtp']:.2f} dBTP on this project's meter,"
            f" {second['true_peak_dbtp']:.1f} on ffmpeg's",
            mark(loud["true_peak_dbtp"] < -2.0 and second["true_peak_dbtp"] < -2.0),
        ],
        [
            "The five stems add up to the full mix",
            "The sum of the five stem files equals the full mix file in every"
            " sample (largest difference"
            f" {result['stems_sum_to_full']['largest_difference_in_24_bit_steps']}"
            " steps of 24 bit)",
            mark(result["stems_sum_to_full"]["bit_exact"]),
        ],
        [
            "True silence in bars 1 and 2 (0:00 to 0:04)",
            "Every sample is zero. The first sample that is not zero is at"
            f" {clock(quiet['first_nonzero_sample_seconds'])}",
            mark(quiet["bars_1_and_2_digital_zero"]),
        ],
        [
            "The last note has died by 3:56.0 and the file is digital zero from 3:58.0",
            "The last sample that is not zero is at"
            f" {clock(quiet['last_nonzero_sample_seconds'])}. Every sample from"
            " 3:56.0 to 4:00.0 is zero",
            mark(quiet["from_3_56_digital_zero"] and quiet["from_3_58_digital_zero"]),
        ],
        [
            "120 beats a minute, every hit on the grid",
            f"Tempo read back from the audio: {timing['tempo_bpm_scene_2']:.2f}"
            f" (scene 2), {timing['tempo_bpm_scenes_5_to_8']:.2f} (scenes 5 to 8)."
            f" Of {timing['scene 2']['onsets_found']} and"
            f" {timing['scenes 5 to 8']['onsets_found']} drum and pulse onsets"
            f" found, the furthest from a sixteenth note line is {worst:.1f} ms,"
            f" which is the step of the detector ({step_ms:.0f} ms)",
            mark(
                abs(timing["tempo_bpm_scene_2"] - 120.0) < 0.05
                and abs(timing["tempo_bpm_scenes_5_to_8"] - 120.0) < 0.05
                and worst <= step_ms + 1e-9
            ),
        ],
        [
            "No sub rumble under 30 Hz (this project's yardstick: at least 30 dB"
            " below the level of each scene)",
            f"The most is in scene {worst_scene}, where what lies under 30 Hz is"
            f" {-rumble:.1f} dB below the level of the scene. For the whole film"
            f" it is {-result['spectrum']['bands_db_whole_film']['under 30 Hz']:.1f}"
            " dB below",
            mark(rumble <= -30.0),
        ],
        [
            "No harsh build-up from 2 to 5 kHz",
            f"That band holds between {min(presence):.1f} and {max(presence):.1f} dB"
            " of the energy of each scene. The three example films hold -12 to"
            " -18 dB there, so this music is no sharper than they are",
            mark(max(presence) <= -12.0),
        ],
        [
            "Stereo that also works on one speaker",
            "Correlation of left and right:"
            f" {result['stereo']['correlation_whole_film']} for the whole film,"
            f" {lowest} in the widest scene (1 is mono, 0 is"
            " unrelated, below 0 would cancel on one speaker)",
            mark(lowest > 0.3),
        ],
        edges(render),
    ]


def markdown(
    result: dict, render: dict, sounds: list[dict], picture_folder: str
) -> str:
    """The sound report as a Markdown page, written from the measurements."""
    version = result["version"]
    scenes = result["scenes"]
    out: list[str] = []
    add = out.append

    add(f"# Sound report: music {version} and the designed sounds")
    add("")
    add(
        "Everything below was measured from the files as they were delivered,"
        " by the scripts in `film/sound` on the branch `film/launch`. The"
        " report is written by `rawi_sound/report.py` from those measurements,"
        " so its numbers cannot drift from the files."
    )
    add("")
    add(
        "**Nobody has listened to this music or to these sounds.** They were"
        " built and checked by measurement only. Section 10 says what that"
        " leaves open."
    )
    add("")

    add("## 1. What was asked and what was measured")
    add("")
    out.extend(table(["Asked for", "Measured", "Result"], verdict(result, render)))
    add("")

    add("## 2. The files")
    add("")
    add(f"All in the project files under `film/sound/`. Music {version}:")
    add("")
    names = [f"music-{version}-full.wav"]
    names += [f"music-{version}-stem-{name}.wav" for name in STEMS]
    for name in names:
        add(f"- `{name}`")
    add("")
    add(
        "Each is exactly 240.000 s (11,520,000 samples), 48 kHz, 24 bit, stereo."
        " The stems carry their own echo and room, so they add up to the full"
        " mix exactly. What is in each stem:"
    )
    add("")
    out.extend(
        table(
            ["Stem", "What it holds"],
            [
                ["pulse", "The muted string that ticks on the beat, the soft"
                          " thumps and the clicks of scene 2."],
                ["perc", "The hand drum, shaker, jingles, claps, the low hits"
                         " and the rises."],
                ["bass", "The bass and the very low tone of the opening."],
                ["strings", "The string chords, the string melody, the pad and"
                            " the air."],
                ["pluck", "The plucked string that carries the motif."],
            ],
        )
    )  # fmt: skip
    add("")
    add(
        f"`sfx/` holds the {len(sounds)} designed sounds and `sfx-manifest.json`."
        f" `report/` holds the pictures. `music-{version}-measure.json` and"
        f" `music-{version}-render.json` hold every number of this report."
    )
    add("")

    add("## 3. What the music does, and when")
    add("")
    rows = []
    for bar, beat, text in CUES:
        rows.append(
            [
                clock(at(bar, beat) / SR),
                f"{bar}" + ("" if beat == 1 else f", beat {beat:g}"),
                text,
            ]
        )
    out.extend(table(["Film time", "Bar", "What happens"], rows))
    add("")

    add("## 4. Loudness")
    add("")
    loud = result["loudness"]
    add(
        f"Integrated loudness {loud['integrated_lufs']:.1f} LUFS (ITU-R BS.1770-4,"
        f" both gates). Loudness range {loud['ffmpeg_ebur128']['loudness_range_lu']}"
        f" LU. Loudest three seconds: {loud['short_term_max_lufs']:.1f} LUFS."
        f" True peak {loud['true_peak_dbtp']:.2f} dBTP, sample peak"
        f" {loud['sample_peak_dbfs']:.2f} dBFS."
    )
    add("")
    add(
        "Loudness of each scene and of each stem inside it, in LUFS (the whole"
        " scene measured without a gate, so quiet scenes can be compared). A"
        " dash means the stem is silent there."
    )
    add("")
    rows = []
    for key, row in scenes.items():
        stems = [
            f"{row['stems_lufs'][n]:.1f}" if row["stems_lufs"][n] > -100.0 else "-"
            for n in STEMS
        ]
        rows.append(
            [
                f"{key} {row['name']}",
                f"{clock(float(row['seconds'].split(' to ')[0]))} to"
                f" {clock(float(row['seconds'].split(' to ')[1]))}",
                f"{row['loudness_lufs']:.1f}",
                f"{row['true_peak_dbtp']:.1f}",
                *stems,
            ]
        )
    out.extend(
        table(["Scene", "Film time", "Loudness", "True peak, dBTP", *STEMS], rows)
    )
    add("")
    peak_scene = max(scenes, key=lambda key: scenes[key]["loudness_lufs"])
    top = scenes[peak_scene]["loudness_lufs"]
    add(
        f"Scene {peak_scene} is the loudest. The calm scenes sit far below it:"
        f" scene 4 by {top - scenes['4']['loudness_lufs']:.1f} dB and scene 9 by"
        f" {top - scenes['9']['loudness_lufs']:.1f} dB (scene 9 opens with the"
        " last hit of the montage, and is quieter than this number after it)."
    )
    add("")

    add("## 5. Tone balance")
    add("")
    add(
        "Share of the energy of each scene in each band, in dB (0 would be all"
        " of it). Read down a column to see a band change through the film."
    )
    add("")
    short = {
        "under 30 Hz": "under 30",
        "30 to 60 Hz": "30 to 60",
        "60 to 150 Hz": "60 to 150",
        "150 to 300 Hz": "150 to 300",
        "300 Hz to 1 kHz": "300 to 1k",
        "1 to 2 kHz": "1k to 2k",
        "2 to 5 kHz": "2k to 5k",
        "5 to 10 kHz": "5k to 10k",
        "over 10 kHz": "over 10k",
    }
    rows = []
    for key, row in scenes.items():
        rows.append([key] + [f"{row['bands_db'][name]:.1f}" for name, _, _ in BANDS])
    whole = result["spectrum"]["bands_db_whole_film"]
    rows.append(["whole film"] + [f"{whole[name]:.1f}" for name, _, _ in BANDS])
    out.extend(table(["Scene"] + [short[name] + " Hz" for name, _, _ in BANDS], rows))
    add("")
    spectrum_info = result["spectrum"]
    thirds = spectrum_info["third_octaves_of_loudest_scene_dbfs"]
    values = list(thirds.values())
    bump = max(
        values[i] - 0.5 * (values[i - 1] + values[i + 1])
        for i in range(1, len(values) - 1)
    )
    add(
        f"The loudest scene ({spectrum_info['loudest_scene']}) in thirds of an"
        " octave from 1 to 10 kHz, in dBFS: "
        + ", ".join(f"{int(k):,} Hz {v:.1f}" for k, v in thirds.items())
        + f". No band stands more than {max(bump, 0.0):.1f} dB above the two"
        " beside it. A harsh resonance would show as one band standing well"
        " clear of its neighbours."
    )
    add("")
    add(
        "Under the speaking voice in scene 4 the music holds"
        f" {scenes['4']['from_300_hz_to_3_khz_dbfs']:.1f} dBFS between 300 Hz and"
        f" 3 kHz, the band a voice needs. In the peak scene it holds"
        f" {scenes['8']['from_300_hz_to_3_khz_dbfs']:.1f} dBFS there. Below 30 Hz"
        f" the whole film holds {spectrum_info['under_30_hz_dbfs_whole_film']:.1f}"
        f" dBFS against {spectrum_info['level_dbfs_whole_film']:.1f} dBFS for all"
        " of it."
    )
    add("")

    add("## 6. Stereo")
    add("")
    rows = [
        [
            f"{key} {row['name']}",
            f"{row['correlation']:.2f}",
            f"{row['side_to_mid_db']:.1f}" if row["side_to_mid_db"] > -100 else "-",
        ]
        for key, row in scenes.items()
    ]
    out.extend(
        table(["Scene", "Correlation of left and right", "Side against mid, dB"], rows)
    )
    add("")
    stereo = result["stereo"]
    add(
        "Correlation 1 is mono and 0 is two unrelated channels. The lowest"
        f" scene reads {stereo['lowest_scene_correlation']:.2f}. Below 150 Hz,"
        " where the bass, the low drum and the low hits are, left and right"
        f" read {stereo['correlation_under_150_hz']:.2f}: the low end is in the"
        " centre, so it keeps its weight on a single speaker."
    )
    add("")

    add("## 7. Timing, silence and clean edges")
    add("")
    timing = result["timing"]
    rows = []
    for label in ("scene 2", "scenes 5 to 8", "last 8 bars of scene 8"):
        row = timing[label]
        rows.append(
            [
                label,
                str(row["onsets_found"]),
                f"{row['largest_distance_from_grid_ms']:.1f}",
                f"{row['mean_distance_from_grid_ms']:.3f}",
            ]
        )
    out.extend(
        table(
            [
                "Stretch",
                "Drum and pulse onsets found",
                "Furthest from a sixteenth note line, ms",
                "Mean distance, ms",
            ],
            rows,
        )
    )
    add("")
    step = result["largest_step"]
    quiet = result["silence"]
    add(
        "The onsets are found in the rendered audio by a detector that works"
        " in steps of 1 ms, so 1.0 ms is the smallest distance it can report."
        " In the score itself every drum and pulse event starts on a sixteenth"
        " note line to the sample (a test checks this). One sixteenth note is"
        f" {timing['sixteenth_note_samples']:,} samples and one bar is"
        f" {timing['bar_samples']:,}."
    )
    add("")
    add(
        "Silence: the file is digital zero up to bar 3 (0:04.0). In the two"
        " seconds before 3:56.0 the highest sample is at"
        f" {quiet['peak_3_54_to_3_56_dbfs']:.0f} dBFS, and from 3:56.0 every"
        " sample is zero."
    )
    add("")
    late_ms = step["sixteenth_notes_from_the_grid"] * SIXTEENTH / SR * 1000.0
    if 0.0 <= late_ms <= 30.0:
        where = (
            f"That point is {late_ms:.1f} ms after a sixteenth note line, inside"
            " the attack of the drum stroke that starts there. A click would be"
            " a jump of that size away from any stroke."
        )
    else:
        where = (
            f"That point is {late_ms:.1f} ms from the nearest sixteenth note"
            " line, so it is not the attack of a drum stroke and needs a look."
        )
    add(
        "Clean edges: nothing in the music is looped. The largest jump from one"
        f" sample to the next in the whole file is {step['share_of_full_scale']:.2f}"
        f" of full scale at {clock(step['at_seconds'])}. {where}"
    )
    add("")

    add("## 8. Mastering")
    add("")
    add(
        f"The five stems are mixed, then one gain is applied to all of them:"
        f" {render['master_gain_db']:+.2f} dB to reach the loudness, and a"
        " limiter that turns the whole mix down for a moment when a peak would"
        f" pass the ceiling. Its deepest cut is {render['limiter_deepest_cut_db']:.1f}"
        f" dB and it works for {render['limiter_seconds_active']:.1f} s of the 240."
        " Because the same gain goes to every stem, the stems still add up to"
        " the mix. Before the limiter, the tallest spikes of the drums and the"
        " plucked string are rounded off a little, as a tape machine would."
    )
    add("")

    add("## 9. Known issues in this version")
    add("")
    for text in KNOWN_ISSUES:
        add(f"- {text}")
    if not KNOWN_ISSUES:
        add("None known.")
    add("")

    add("## 10. What could not be checked")
    add("")
    for text in NOT_CHECKED:
        add(f"- {text}")
    add("")

    add("## 11. Choices made without asking")
    add("")
    out.extend(table(["Choice", "Why"], [[a, b] for a, b in CHOICES]))
    add("")

    add("## 12. The designed sounds")
    add("")
    add(
        "Each is 48 kHz, 24 bit, stereo, peaks at -6 dBFS and starts within"
        ' 5 ms of its first sample. "Loudest at" is the point to put on the'
        " cut or the landing."
    )
    add("")
    rows = [
        [
            f"`{row['file']}`",
            f"{row['seconds']:.3f}",
            f"{row['peak_dbfs']:.2f}",
            f"{row['loudest_at_seconds']:.3f}",
            f"{row['first_sound_ms']:.2f}",
            row["what"],
        ]
        for row in sounds
    ]
    out.extend(
        table(
            [
                "File",
                "Length, s",
                "Peak, dBFS",
                "Loudest at, s",
                "First sound, ms",
                "What it is",
            ],
            rows,
        )
    )
    add("")

    add("## 13. Pictures")
    add("")
    add(
        "One picture for each scene: the level on top and the spectrum below,"
        " with a line at every bar. Low notes are at the bottom, bright sounds"
        " at the top."
    )
    add("")
    add(f"![The whole film]({picture_folder}/music-{version}-whole-film.png)")
    add("")
    for scene in SCENES:
        name = f"music-{version}-scene-{scene:02d}.png"
        add(f"![Scene {scene}: {SCENE_NAMES[scene]}]({picture_folder}/{name})")
        add("")
    return "\n".join(out).rstrip() + "\n"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dir", type=Path, required=True)
    parser.add_argument("--version", default="v1")
    parser.add_argument("--pictures", type=Path, default=None)
    parser.add_argument(
        "--sfx", type=Path, default=None, help="the designed sounds' manifest"
    )
    parser.add_argument(
        "--markdown", type=Path, default=None, help="write the report here"
    )
    parser.add_argument(
        "--picture-folder",
        default="report",
        help="where the report's pictures sit, relative to the report",
    )
    args = parser.parse_args()
    result = measure(args.dir, args.version, args.pictures)
    print(summary(result))
    if args.markdown is not None:
        render = json.loads(
            (args.dir / f"music-{args.version}-render.json").read_text()
        )
        sounds = json.loads(args.sfx.read_text()) if args.sfx else []
        args.markdown.write_text(markdown(result, render, sounds, args.picture_folder))
        print(f"wrote {args.markdown}")


if __name__ == "__main__":
    main()
