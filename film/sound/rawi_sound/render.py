"""Render the film's music: the full mix and its five stems.

    python -m rawi_sound.render --out DIR --version v1

writes `music-v1-full.wav` and `music-v1-stem-<name>.wav`, each exactly 240
seconds, 48 kHz, 24 bit, stereo. The full mix is the sum of the stems, bit for
bit. The mix is set to the target loudness and held under the peak ceiling by
one gain curve shared by all stems.
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

import numpy as np
import soundfile as sf

from . import music
from .dsp import db_to_lin, limiter_gain, soft_knee
from .grid import SCENES, SR, TOTAL, at
from .measure import integrated_lufs, sample_peak_db, true_peak_db
from .music import STEMS

FULL_SCALE = 8_388_608  # 2 to the 23, the size of one 24 bit step


# How far above the limiter's ceiling the rounding of peaks lets a peak rise.
# The limiter never has more than this left to do.
ROUND_OVER_DB = 3.0
# The limiter moves over this many seconds on each side of a peak.
LIMITER_WINDOW = 0.03


def rounding_gain(x: np.ndarray, ceiling_db: float) -> np.ndarray:
    """Round the tallest peaks of the mix, as one gain value for every sample.

    The larger of the two channels is bent towards a level ROUND_OVER_DB above
    the limiter's ceiling, and both channels get the same gain. A peak is
    rounded only for the milliseconds in which it stands above the knee. As it
    is only a gain, it can be applied to every stem and the stems still add up.
    """
    top = db_to_lin(ceiling_db + ROUND_OVER_DB)
    size = np.abs(x).max(axis=1)
    bent = soft_knee(size, top)
    return np.where(bent < size, bent / np.maximum(size, 1e-12), 1.0)


def master(
    stems: dict[str, np.ndarray], target_lufs: float, ceiling_db: float
) -> tuple[dict[str, np.ndarray], dict]:
    """Set the loudness and the peak ceiling with one gain shared by all stems.

    The gain has three parts: the level, the rounding of the tallest peaks and
    a look ahead limiter for what is left.
    """
    mix = sum(stems.values())
    before = integrated_lufs(mix)
    gain = db_to_lin(target_lufs - before)
    for _ in range(6):
        rounding = rounding_gain(mix * gain, ceiling_db)
        curve = limiter_gain((mix.T * (gain * rounding)).T, ceiling_db, LIMITER_WINDOW)
        now = integrated_lufs((mix.T * (gain * rounding * curve)).T)
        if abs(target_lufs - now) < 0.005:
            break
        gain *= db_to_lin(target_lufs - now)
    total = gain * rounding * curve
    out = {name: (stem.T * total).T for name, stem in stems.items()}
    cut_db = 20.0 * np.log10(curve)
    round_db = 20.0 * np.log10(rounding)
    # The limiter starts to move a little before a peak. That lead is counted
    # in the scene of the peak, not in the scene before it.
    lead = int(LIMITER_WINDOW * SR)
    by_scene = {}
    for scene, (first, last) in SCENES.items():
        span = slice(max(0, at(first) - lead), at(last + 1) - lead)
        by_scene[str(scene)] = {
            "limiter_deepest_cut_db": round(float(cut_db[span].min()), 2),
            "limiter_seconds_cut_by_1_db_or_more": round(
                float(np.sum(cut_db[span] <= -1.0) / SR), 2
            ),
            "rounding_deepest_db": round(float(round_db[span].min()), 2),
            "rounding_seconds_by_1_db_or_more": round(
                float(np.sum(round_db[span] <= -1.0) / SR), 3
            ),
        }
    info = {
        "loudness_before_master_lufs": round(before, 2),
        "master_gain_db": round(float(20.0 * np.log10(gain)), 2),
        "rounding_deepest_db": round(float(round_db.min()), 2),
        "rounding_deepest_at_seconds": round(float(np.argmin(round_db) / SR), 3),
        "rounding_seconds_by_1_db_or_more": round(
            float(np.sum(round_db <= -1.0) / SR), 3
        ),
        "limiter_deepest_cut_db": round(float(cut_db.min()), 2),
        "limiter_deepest_cut_at_seconds": round(float(np.argmin(cut_db) / SR), 3),
        "limiter_seconds_active": round(float(np.sum(curve < 0.999) / SR), 2),
        "limiter_seconds_cut_by_1_db_or_more": round(
            float(np.sum(cut_db <= -1.0) / SR), 2
        ),
        "limiter_seconds_cut_by_2_db_or_more": round(
            float(np.sum(cut_db <= -2.0) / SR), 2
        ),
        "by_scene": by_scene,
    }
    return out, info


def quantise(x: np.ndarray) -> np.ndarray:
    """Round to 24 bit steps, as whole numbers."""
    return np.clip(np.round(x * FULL_SCALE), -FULL_SCALE, FULL_SCALE - 1).astype(
        np.int32
    )


def write_wav(path: Path, steps: np.ndarray) -> None:
    sf.write(path, steps << 8, SR, subtype="PCM_24")


def render(
    out_dir: Path,
    version: str,
    target_lufs: float,
    ceiling_db: float,
    cues: Path | None = None,
) -> dict:
    """Build, master and write the music. `cues` is the film's cue sheet: if
    given, the times of the voices are read from it."""
    started = time.time()
    out_dir.mkdir(parents=True, exist_ok=True)
    if cues is not None:
        music.use_cue_sheet(cues)
    stems, built = music.build()
    stems, info = master(stems, target_lufs, ceiling_db)
    info["stem_trims_db"] = built["stem_trims_db"]
    info["events"] = built["events"]
    info["sounds_placed"] = built["sounds_placed"]
    info["soft_ceilings"] = built["soft_ceilings"]
    info["voice_dips"] = built["voice_dips"]
    info["voices_left_to_the_score"] = built["voices_left_to_the_score"]
    info["voice_times_from"] = (
        "the film's cue sheet" if cues else "the score's own table"
    )
    info["picture_cues"] = {
        "the_first_fact_bar": music.FACTS_BAR,
        "the_room_opens_bar": music.ROOM_BAR,
        "the_languages_bar": music.LANGUAGES_BAR,
    }
    info["largest_first_or_last_sample_dbfs"] = built[
        "largest_first_or_last_sample_dbfs"
    ]
    full = np.zeros((TOTAL, 2), dtype=np.int64)
    files = {}
    for name in STEMS:
        steps = quantise(stems[name])
        full += steps
        path = out_dir / f"music-{version}-stem-{name}.wav"
        write_wav(path, steps)
        files[name] = path.name
    if full.max() >= FULL_SCALE or full.min() < -FULL_SCALE:
        raise RuntimeError("the sum of the stems clips")
    path = out_dir / f"music-{version}-full.wav"
    write_wav(path, full.astype(np.int32))
    files["full"] = path.name
    mix = full / FULL_SCALE
    info.update(
        {
            "version": version,
            "files": files,
            "samples": len(mix),
            "seconds": len(mix) / SR,
            "integrated_lufs": round(integrated_lufs(mix), 2),
            "sample_peak_dbfs": round(sample_peak_db(mix), 2),
            "true_peak_dbtp": round(true_peak_db(mix), 2),
            "render_seconds": round(time.time() - started, 1),
        }
    )
    (out_dir / f"music-{version}-render.json").write_text(
        json.dumps(info, indent=2) + "\n"
    )
    return info


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--version", default="v1")
    parser.add_argument("--lufs", type=float, default=-16.2)
    parser.add_argument("--ceiling", type=float, default=-2.7)
    parser.add_argument(
        "--cues",
        type=Path,
        help="the film's cue sheet; the times of the voices are read from it",
    )
    args = parser.parse_args()
    info = render(args.out, args.version, args.lufs, args.ceiling, args.cues)
    print(json.dumps(info, indent=2))


if __name__ == "__main__":
    main()
