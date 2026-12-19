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
    SMALL_SPEAKERS,
    band_levels,
    band_share_db,
    correlation,
    grid_error,
    integrated_lufs,
    is_digital_zero,
    largest_step,
    loudest_stretch_lufs,
    loudness_of,
    onsets,
    quietest_second_db,
    rms_db,
    sample_peak_db,
    short_term_lufs,
    side_to_mid_db,
    small_speaker_loss,
    spectrogram_png,
    spectrum,
    speech_band,
    tempo_estimate,
    third_octaves,
    true_peak_db,
)
from .music import (
    DUCK_DB,
    DUCK_EARLY,
    DUCK_HOLD,
    DUCK_IN,
    DUCK_JOIN,
    DUCK_OUT,
    DUCK_SPARE,
    FLOOR_DB_RMS,
    LOW_CORNER,
    OPENINGS,
    ROOM_BAR,
    STEMS,
    VOICE_LUFS,
)
from .notes import (
    CHANGES,
    CHOICES,
    CUES,
    EXAMPLES_SMALL_SPEAKERS,
    KNOWN_ISSUES,
    NOT_CHECKED,
    YARDSTICKS,
)

# This project's own yardsticks for what the brief asks in words.
LIMITER_YARDSTICK_DB = 3.0
FLOOR_YARDSTICK_LUFS = -50.0
# The last half second that the music must still carry: the last picture
# folds at 3:57.6.
END_SECONDS = 237.5
# The big landings of the music, as (bar, beat, what lands), and how much of
# each is measured: the stroke itself, before its tail.
LANDINGS: list[tuple[int, float, str]] = [
    (5, 1, "The pulse arrives with a low hit"),
    (12, 1, "The number lands"),
    (ROOM_BAR, 1, "The room opens"),
    (86, 3, "The last big hit"),
]
LANDING_SECONDS = 0.15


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


def under_voices(full: np.ndarray, render: dict) -> list[dict]:
    """How far the finished music sits under each voice of the film.

    The times of the voices are the ones the music was rendered with. For
    each, the loudest three seconds of the finished file are measured, whole
    and inside the band that speech needs. The plain level of the file over
    the whole voice is given too, in dB RMS: it is the figure that the film's
    own mix check prints for the music under a voice. So is its quietest
    second, the measure of the film's review, for a voice of a second or more.
    """
    listed = [(row, True) for row in render.get("voice_dips", [])]
    listed += [(row, False) for row in render.get("voices_left_to_the_score", [])]
    rows = []
    for row, dipped in sorted(listed, key=lambda item: item[0]["from_seconds"]):
        a, b = int(row["from_seconds"] * SR), int(row["to_seconds"] * SR)
        pad = min(a, SR)
        band = speech_band(full[a - pad : b + SR])
        loudest = loudest_stretch_lufs(full, a, b)
        in_band = loudest_stretch_lufs(band, pad, pad + b - a)
        plain = float(np.sqrt(np.mean(full[a:b] ** 2)))
        quiet, _ = quietest_second_db(full, a, b)
        pieces = row.get("pieces", [])
        rows.append(
            {
                "voice": row["voice"],
                "from_seconds": row["from_seconds"],
                "to_seconds": row["to_seconds"],
                "dipped": dipped,
                "margin_asked_lu": row.get("margin_asked_lu"),
                "depths": [piece["depth"] for piece in pieces],
                "shares_of_the_low_end": [
                    piece.get("share_of_the_low_end", 1.0) for piece in pieces
                ],
                "loudest_3_s_lufs": round(loudest, 1),
                "under_the_voice_lu": round(VOICE_LUFS - loudest, 1),
                "loudest_3_s_in_the_speech_band_lufs": round(in_band, 1),
                "speech_band_under_the_voice_lu": round(VOICE_LUFS - in_band, 1),
                "music_over_the_whole_voice_db_rms": round(
                    20.0 * float(np.log10(max(plain, 1e-9))), 1
                ),
                "quietest_second_db_rms": None if quiet is None else round(quiet, 1),
            }
        )
    return rows


def quietest_half_second(full: np.ndarray, first: float, last: float) -> dict:
    """The quietest half second between two film seconds, to find a hole."""
    best, where = 0.0, first
    for start in np.arange(first, last, 0.5):
        a = int(start * SR)
        level = loudness_of(full[a : a + SR // 2])
        if level < best:
            best, where = level, float(start)
    return {"lufs": round(best, 1), "at_seconds": where}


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
    nonzero = np.flatnonzero(np.abs(full).max(axis=1) > 0)
    result["silence"] = {
        "bars_1_and_2_digital_zero": is_digital_zero(full[:silence_end]),
        "first_nonzero_sample_seconds": round(int(nonzero[0]) / SR, 4),
        "last_nonzero_sample_seconds": round(int(nonzero[-1]) / SR, 4),
        "from_3_58_digital_zero": is_digital_zero(full[at(120) :]),
        "peak_3_56_to_3_58_dbfs": round(sample_peak_db(full[at(119) : at(120)]), 1),
        # Between the two silences the music should never stop. The pulse
        # arrives at 0:08, and the music carries the last picture until it
        # folds at 3:57.6.
        "quietest_half_second_0_08_to_3_57_5": quietest_half_second(
            full, 8.0, END_SECONDS
        ),
    }
    render_path = folder / f"music-{version}-render.json"
    render = json.loads(render_path.read_text()) if render_path.exists() else {}
    result["voices"] = under_voices(full, render)
    result["voice_lufs"] = VOICE_LUFS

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
            "small_speakers_db": small_speaker_loss(full, a, b),
            "bands_db": {name: round(bands[name], 1) for name, _, _ in BANDS},
            "stems_lufs": {
                name: round(loudness_of(stems[name][a:b]), 1) for name in STEMS
            },
        }
        scenes[str(scene)] = row
    result["scenes"] = scenes
    result["small_speakers"] = {
        "stand_in_high_pass_hz": SMALL_SPEAKERS,
        "whole_film_db": small_speaker_loss(full),
        "landings": [
            {
                "at_seconds": at(bar, beat) / SR,
                "what": what,
                "first_ms": round(LANDING_SECONDS * 1000.0),
                **small_speaker_loss(
                    full, at(bar, beat), at(bar, beat) + int(LANDING_SECONDS * SR)
                ),
            }
            for bar, beat, what in LANDINGS
        ],
    }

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
            " version was rendered (see section 11)",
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


def voices_row(result: dict) -> list[list[str]]:
    """The row of the verdict about the voices, if the music dips for any."""
    rows = [row for row in result.get("voices", []) if row["dipped"]]
    if not rows:
        return []
    margins = sorted({row["margin_asked_lu"] for row in rows})
    asked = " and ".join(f"{m:g}" for m in margins)
    key = "speech_band_under_the_voice_lu"
    spare = min(row[key] - row["margin_asked_lu"] for row in rows)
    least = min(row[key] for row in rows)
    most = max(row[key] for row in rows)
    whole = [row["under_the_voice_lu"] for row in rows]
    held = [row for row in rows if row["quietest_second_db_rms"] is not None]
    out = [
        [
            "The music ducks under every voice (this project's yardstick: inside"
            " the band that speech needs, 250 Hz to 5 kHz, its loudest three"
            f" seconds at least {asked} LU under a voice at"
            f" {result['voice_lufs']:g} LUFS, the larger margin where a person"
            " speaks Emirati Arabic)",
            f"Under the {len(rows)} voices that the music dips for, its loudest"
            f" three seconds in that band sit {least:.1f} to {most:.1f} LU under"
            f" the voice. The smallest spare over what was asked is {spare:.1f} LU."
            f" Over the whole range, low end included, {min(whole):.1f} to"
            f" {max(whole):.1f} LU (section 6)",
            "met" if spare >= 0.0 else "NOT MET",
        ]
    ]
    if held:
        lowest = min(row["quietest_second_db_rms"] for row in held)
        out.append(
            [
                "No hole under a voice (the film's review: no second of the music"
                f" quieter than about -30 dB RMS; this file aims at {FLOOR_DB_RMS:g}"
                " before mastering, and the film's mix lifts it about 2 dB more)",
                f"Under the {len(held)} voices of a second or more, the quietest"
                f" second of music is {lowest:.1f} dB RMS",
                "met" if lowest >= FLOOR_DB_RMS else "NOT MET",
            ]
        )
    return out


def small_speakers_row(result: dict) -> list[list[str]]:
    """The row of the verdict about small speakers, for measures that have it."""
    if "small_speakers" not in result:
        return []
    whole = result["small_speakers"]["whole_film_db"]
    scenes = result["scenes"]
    worst = min(scenes, key=lambda key: scenes[key]["small_speakers_db"]["phone"])
    most = min(EXAMPLES_SMALL_SPEAKERS["phone"])
    return [
        [
            "Carries on small speakers (this project's yardstick: through a"
            " stand-in for a phone speaker the whole film loses no more loudness"
            f" than the example films do, at most {-most:g} dB)",
            f"The whole film loses {-whole['phone']:.1f} dB on the phone stand-in"
            f" and {-whole['laptop']:.1f} dB on the laptop stand-in. The scene"
            f" that loses most on a phone is scene {worst}:"
            f" {-scenes[worst]['small_speakers_db']['phone']:.1f} dB (section 7)",
            "met" if whole["phone"] >= most else "NOT MET",
        ]
    ]


def small_speakers_section(result: dict) -> list[str]:
    """The part of section 7 about laptop and phone speakers."""
    if "small_speakers" not in result:
        return []
    out: list[str] = ["### On small speakers", ""]
    add = out.append
    info = result["small_speakers"]
    hz = info["stand_in_high_pass_hz"]
    add(
        f"A laptop plays little below about {hz['laptop']:g} Hz and a phone little"
        f" below about {hz['phone']:g} Hz. The table shows how much quieter each"
        " scene becomes through a stand-in for each of them (a plain high pass"
        " at that frequency), in dB of loudness. 0 would mean that nothing is"
        " lost. Real speakers differ from the stand-ins and from each other, so"
        " this compares scenes and versions. It does not forecast one device."
    )
    add("")
    rows = [
        [
            f"{key} {row['name']}",
            f"{row['small_speakers_db']['laptop']:.1f}",
            f"{row['small_speakers_db']['phone']:.1f}",
        ]
        for key, row in result["scenes"].items()
    ]
    whole = info["whole_film_db"]
    rows.append(["whole film", f"{whole['laptop']:.1f}", f"{whole['phone']:.1f}"])
    out.extend(table(["Scene", "On a laptop, dB", "On a phone, dB"], rows))
    add("")
    laptop = ", ".join(f"{-v:g}" for v in EXAMPLES_SMALL_SPEAKERS["laptop"])
    phone = ", ".join(f"{-v:g}" for v in EXAMPLES_SMALL_SPEAKERS["phone"])
    add(
        "The three example films, measured the same way over their whole"
        f" length, lose {laptop} dB on the laptop stand-in and {phone} dB on the"
        " phone stand-in."
    )
    add("")
    add(
        "The big landings of the music are the sounds that depend most on a"
        f" low hit. Over the first {info['landings'][0]['first_ms']:g} ms of each:"
    )
    add("")
    rows = [
        [
            clock(row["at_seconds"]),
            row["what"],
            f"{row['laptop']:.1f}",
            f"{row['phone']:.1f}",
        ]
        for row in info["landings"]
    ]
    out.extend(
        table(["Film time", "What lands", "On a laptop, dB", "On a phone, dB"], rows)
    )
    add("")
    return out


def limiter_row(render: dict) -> list[list[str]]:
    """The row of the verdict about the limiter, for renders that report it."""
    if "limiter_seconds_cut_by_2_db_or_more" not in render:
        return []
    deepest = render["limiter_deepest_cut_db"]
    return [
        [
            "Little work for the limiter (this project's yardstick: no cut"
            f" deeper than {LIMITER_YARDSTICK_DB:g} dB)",
            f"Its deepest cut is {-deepest:.1f} dB, at"
            f" {clock(round(render['limiter_deepest_cut_at_seconds'], 1))}. It cuts by"
            f" 2 dB or more for {render['limiter_seconds_cut_by_2_db_or_more']:.2f} s"
            " of the 240 (section 10)",
            "met" if -deepest <= LIMITER_YARDSTICK_DB else "NOT MET",
        ]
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
            "True silence at the end: the file is digital zero from 3:58.0,"
            " after the last picture folds at 3:57.6",
            "The last sample that is not zero is at"
            f" {clock(quiet['last_nonzero_sample_seconds'])}. Every sample from"
            " 3:58.0 to 4:00.0 is zero",
            mark(quiet["from_3_58_digital_zero"]),
        ],
        [
            "The music never stops between the two silences, and carries the"
            " still card to the fold (this project's yardstick: no half second"
            f" under {FLOOR_YARDSTICK_LUFS:g} LUFS from 0:08 to 3:57.5)",
            "The quietest half second is at"
            f" {clock(quiet['quietest_half_second_0_08_to_3_57_5']['at_seconds'])}:"
            f" {quiet['quietest_half_second_0_08_to_3_57_5']['lufs']:.1f} LUFS",
            mark(
                quiet["quietest_half_second_0_08_to_3_57_5"]["lufs"]
                >= FLOOR_YARDSTICK_LUFS
            ),
        ],
        *voices_row(result),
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
        *small_speakers_row(result),
        *limiter_row(render),
        edges(render),
    ]


def voices_section(result: dict, render: dict) -> list[str]:
    """Section 6: how far the music sits under each voice, and how."""
    out: list[str] = ["## 6. The music under the voices", ""]
    add = out.append
    rows = result.get("voices", [])
    if not rows:
        add("This version does not dip under the voices. The film's mix does it.")
        add("")
        return out
    voice = result["voice_lufs"]
    add(
        "The film asks that the music ducks under every Emirati voice, so that"
        " each word is clear. From this version the music does that itself, and"
        " the film's mix no longer turns the whole music down. The table is"
        " measured on the finished file: the loudest three seconds of music"
        f" while each voice speaks, against a voice at {voice:g} LUFS. That is a"
        " round figure for the voices in the film's mix before its master"
        " gain, not a measurement: the voice files are in the film's mix, and"
        " its own mix check (`film/scripts/mixcheck.py`) measures the real"
        " voices against this music. The two columns in dB RMS are in that"
        " check's own measure, and in the measure of the film's review, so the"
        " figures can be compared. The times of the voices come from"
        f" {render.get('voice_times_from', 'the score')}."
    )
    add("")
    body = []
    for row in rows:
        depths = ", ".join(f"{d:.2f}" for d in row["depths"]) if row["dipped"] else "-"
        shares = (
            ", ".join(f"{s:.2f}" for s in row["shares_of_the_low_end"])
            if row["dipped"]
            else "-"
        )
        asked = f"{row['margin_asked_lu']:g}" if row["dipped"] else "-"
        quiet = row["quietest_second_db_rms"]
        body.append(
            [
                row["voice"],
                f"{clock(row['from_seconds'])} to {clock(row['to_seconds'])}",
                asked,
                f"{row['speech_band_under_the_voice_lu']:.1f}",
                f"{row['under_the_voice_lu']:.1f}",
                f"{row['music_over_the_whole_voice_db_rms']:.1f}",
                "-" if quiet is None else f"{quiet:.1f}",
                depths,
                shares,
            ]
        )
    out.extend(
        table(
            [
                "Voice",
                "Film time",
                "Asked, LU",
                "Under the voice between 250 Hz and 5 kHz, LU",
                "Under the voice, whole range, LU",
                "Music over the whole voice, dB RMS",
                "Quietest second of music, dB RMS",
                "Depth of the dip",
                f"Share of the depth below {LOW_CORNER:g} Hz",
            ],
            body,
        )
    )
    add("")
    add(
        "How the dip works. Each stem is taken apart into three: what lies"
        f" below {LOW_CORNER:g} Hz, the band that speech needs (250 Hz to 5 kHz)"
        " and the rest. Each stem gives way by its own amount, and most in the"
        " band. At a depth of 1 that is, in dB inside the band and outside it: "
        + ", ".join(
            f"{name} {band:g} and {rest:g}" for name, (band, rest) in DUCK_DB.items()
        )
        + ". So the strings and the plucked string step back most, and the"
        " drums, the pulse and the bass keep the beat going under the words."
        f" What lies below {LOW_CORNER:g} Hz follows the second figure only by a"
        " share of the depth (the last column). It carries little of what"
        " makes words clear, and it keeps the music from falling into a hole."
    )
    add("")
    add(
        "How deep it goes. The depth is not a setting. For each voice the score"
        " dips the five stems on trial, adds them up and measures the loudest"
        " three seconds in the band, and it keeps the smallest depth that"
        f" leaves the margin asked for, with {DUCK_SPARE:g} dB to spare for the"
        " master gain. A voice that runs across a change in the music is cut"
        " there and each part finds its own depth, which is why some voices"
        " show two depths. Quiet music is turned down little and loud music"
        " more. Then each part finds the largest share of its depth that the"
        " low end can follow while no second of the music falls under"
        f" {FLOOR_DB_RMS:g} dB RMS before mastering. The band is measured again"
        " with that low end, and the two searches take turns until both hold."
    )
    add("")
    add(
        f"What that costs. The floor lives mostly below {LOW_CORNER:g} Hz, and a"
        " phone or laptop speaker plays little of that, so on such a speaker the"
        " music under a voice is quieter than these figures say. Over the whole"
        " range, low end included, the music sits less far under a voice than"
        ' in the band, as the column "Under the voice, whole range" shows.'
        " The smallest of those figures belongs to the busiest music."
    )
    add("")
    add(
        f"How it moves. The dip takes {DUCK_IN:g} s and is complete"
        f" {DUCK_EARLY * 1000:.0f} ms before the voice starts. It holds for"
        f" {DUCK_HOLD * 1000:.0f} ms after the voice ends and takes {DUCK_OUT:g} s"
        f" to come back. Voices less than {DUCK_JOIN:g} s apart are treated as"
        " one, so the music does not pump between them."
    )
    add("")
    left = [row for row in rows if not row["dipped"]]
    if left:
        add(
            "A voice marked with a dash is left to the score. The first voice"
            " speaks into the silence of bars 1 and 2 and then over the low tone"
            " as it starts to grow."
        )
        add("")
    dipped = [row for row in rows if row["dipped"]]
    for second, length, _ in OPENINGS:
        speaking = any(
            row["from_seconds"] - 0.05 < second < row["to_seconds"] + 0.05
            for row in dipped
        )
        if speaking:
            add(
                f"One hit opens below {LOW_CORNER:g} Hz only. At {clock(second)} a"
                " voice is speaking, so the drums keep their dip there, except"
                " for their deep body: the hit lands and the words stay clear."
            )
        else:
            add(
                f"One hit is let through. At {clock(second)} no voice speaks, so"
                f" the drums lose their dip for {length:g} s and the hit lands in"
                " the clear."
            )
        add("")
    add("Two yardsticks from outside, for comparison only:")
    add("")
    for text in YARDSTICKS:
        add(f"- {text}")
    add("")
    return out


def mastering_section(render: dict) -> list[str]:
    """Section 10: what the mastering did, from the numbers of the render."""
    out: list[str] = ["## 10. Mastering", ""]
    add = out.append
    if "limiter_seconds_cut_by_2_db_or_more" not in render:
        add(
            "The five stems are mixed, then one gain is applied to all of them:"
            f" {render['master_gain_db']:+.2f} dB to reach the loudness, and a"
            " limiter that turns the whole mix down for a moment when a peak"
            f" would pass the ceiling. Its deepest cut is"
            f" {render['limiter_deepest_cut_db']:.1f} dB and it works for"
            f" {render['limiter_seconds_active']:.1f} s of the 240."
        )
        add("")
        return out
    add(
        "The five stems are mixed and one gain curve is applied to all of"
        " them, so the stems still add up to the mix exactly. The curve has"
        f" three parts. A fixed gain of {render['master_gain_db']:+.2f} dB reaches"
        " the loudness. The tallest peaks of the mix are then rounded off, as a"
        f" tape machine would: at most {-render['rounding_deepest_db']:.1f} dB, at"
        f" {clock(round(render['rounding_deepest_at_seconds'], 1))}, and by 1 dB or"
        f" more for {render['rounding_seconds_by_1_db_or_more']:.3f} s of the 240."
        " Last, a limiter turns the whole mix down for a moment when a peak"
        " would still pass the ceiling. Its deepest cut is"
        f" {-render['limiter_deepest_cut_db']:.1f} dB, at"
        f" {clock(round(render['limiter_deepest_cut_at_seconds'], 1))}. It cuts by"
        f" 1 dB or more for {render['limiter_seconds_cut_by_1_db_or_more']:.2f} s and"
        f" by 2 dB or more for {render['limiter_seconds_cut_by_2_db_or_more']:.2f} s."
    )
    add("")
    rows = [
        [
            key,
            f"{abs(row['limiter_deepest_cut_db']):.1f}",
            f"{row['limiter_seconds_cut_by_1_db_or_more']:.2f}",
            f"{abs(row['rounding_deepest_db']):.1f}",
        ]
        for key, row in render["by_scene"].items()
    ]
    out.extend(
        table(
            [
                "Scene",
                "Limiter's deepest cut, dB",
                "Seconds cut by 1 dB or more",
                "Rounding at its most, dB",
            ],
            rows,
        )
    )
    add("")
    add(
        "Before the mix, three stems have a soft ceiling of their own. A peak"
        " below half of the ceiling passes untouched, and a taller one is bent"
        " towards it. This is what keeps the limiter's work small: a drum hit"
        " keeps its shape, where a limiter would pull the whole mix down with it."
    )
    add("")
    rows = [
        [
            name,
            f"{row['ceiling_dbfs']:.1f}",
            f"{row['tallest_peak_before_dbfs']:.1f}",
            f"{row['tallest_peak_after_dbfs']:.1f}",
            f"{row['seconds_above_the_knee']:.2f}",
        ]
        for name, row in render.get("soft_ceilings", {}).items()
    ]
    out.extend(
        table(
            [
                "Stem",
                "Ceiling, dBFS",
                "Tallest peak before, dBFS",
                "Tallest peak after, dBFS",
                "Seconds above half the ceiling",
            ],
            rows,
        )
    )
    add("")
    add(
        "These stem figures are taken before the fixed gain above, so in the"
        " finished file they sit that much higher."
    )
    add("")
    return out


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
        " built and checked by measurement only. Section 12 says what that"
        " leaves open."
    )
    add("")

    add("## 1. What was asked and what was measured")
    add("")
    out.extend(table(["Asked for", "Measured", "Result"], verdict(result, render)))
    add("")

    add("## 2. What is new in this version")
    add("")
    for text in CHANGES:
        add(f"- {text}")
    if not CHANGES:
        add("This is the first version.")
    add("")

    add("## 3. The files")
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

    add("## 4. What the music does, and when")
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

    add("## 5. Loudness")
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
        f" {top - scenes['9']['loudness_lufs']:.1f} dB."
    )
    add("")

    out.extend(voices_section(result, render))

    add("## 7. Tone balance")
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
        "Over the whole of scene 4 the music holds"
        f" {scenes['4']['from_300_hz_to_3_khz_dbfs']:.1f} dBFS between 300 Hz and"
        f" 3 kHz, the band a voice needs. In the peak scene it holds"
        f" {scenes['8']['from_300_hz_to_3_khz_dbfs']:.1f} dBFS there. Below 30 Hz"
        f" the whole film holds {spectrum_info['under_30_hz_dbfs_whole_film']:.1f}"
        f" dBFS against {spectrum_info['level_dbfs_whole_film']:.1f} dBFS for all"
        " of it."
    )
    add("")

    out.extend(small_speakers_section(result))

    add("## 8. Stereo")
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

    add("## 9. Timing, silence and clean edges")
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
        " seconds before 3:58.0, while the music fades with the fold, the"
        f" highest sample is at {quiet['peak_3_56_to_3_58_dbfs']:.0f} dBFS, and"
        " from 3:58.0 every sample is zero."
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

    out.extend(mastering_section(render))

    add("## 11. Known issues in this version")
    add("")
    for text in KNOWN_ISSUES:
        add(f"- {text}")
    if not KNOWN_ISSUES:
        add("None known.")
    add("")

    add("## 12. What could not be checked")
    add("")
    for text in NOT_CHECKED:
        add(f"- {text}")
    add("")

    add("## 13. Choices made without asking")
    add("")
    out.extend(table(["Choice", "Why"], [[a, b] for a, b in CHOICES]))
    add("")

    add("## 14. The designed sounds")
    add("")
    add(
        "Each is 48 kHz, 24 bit, stereo, peaks at -6 dBFS and starts within"
        ' 5 ms of its first sample. "Loudest at" is the point to put on the'
        " cut or the landing. The loudness is that of the loudest 0.4 s of the"
        " sound (of all of it, if it is shorter). The last two columns say how"
        " much of that loudness the laptop and the phone stand-in of section 7"
        " take away."
    )
    add("")

    def figure(row: dict, key: str) -> str:
        return f"{row[key]:.1f}" if key in row else "-"

    rows = [
        [
            f"`{row['file']}`",
            f"{row['seconds']:.3f}",
            f"{row['peak_dbfs']:.2f}",
            f"{row['loudest_at_seconds']:.3f}",
            f"{row['first_sound_ms']:.2f}",
            figure(row, "loudest_400_ms_lufs"),
            figure(row, "on_a_laptop_db"),
            figure(row, "on_a_phone_db"),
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
                "Loudness, LUFS",
                "On a laptop, dB",
                "On a phone, dB",
                "What it is",
            ],
            rows,
        )
    )
    add("")

    add("## 15. Pictures")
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
