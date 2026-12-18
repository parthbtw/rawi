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

from .dsp import db_to_lin, limiter_gain
from .grid import SR, TOTAL
from .measure import integrated_lufs, sample_peak_db, true_peak_db
from .music import STEMS, build

FULL_SCALE = 8_388_608  # 2 to the 23, the size of one 24 bit step


def master(
    stems: dict[str, np.ndarray], target_lufs: float, ceiling_db: float
) -> tuple[dict[str, np.ndarray], dict]:
    """Set the loudness and the peak ceiling with one gain shared by all stems."""
    mix = sum(stems.values())
    before = integrated_lufs(mix)
    gain = db_to_lin(target_lufs - before)
    curve = limiter_gain(mix * gain, ceiling_db)
    for _ in range(4):
        now = integrated_lufs((mix.T * (gain * curve)).T)
        gain *= db_to_lin(target_lufs - now)
        curve = limiter_gain(mix * gain, ceiling_db)
    total = gain * curve
    out = {name: (stem.T * total).T for name, stem in stems.items()}
    info = {
        "loudness_before_master_lufs": round(before, 2),
        "master_gain_db": round(float(20.0 * np.log10(gain)), 2),
        "limiter_deepest_cut_db": round(float(20.0 * np.log10(curve.min())), 2),
        "limiter_seconds_active": round(float(np.sum(curve < 0.999) / SR), 2),
    }
    return out, info


def quantise(x: np.ndarray) -> np.ndarray:
    """Round to 24 bit steps, as whole numbers."""
    return np.clip(np.round(x * FULL_SCALE), -FULL_SCALE, FULL_SCALE - 1).astype(
        np.int32
    )


def write_wav(path: Path, steps: np.ndarray) -> None:
    sf.write(path, steps << 8, SR, subtype="PCM_24")


def render(out_dir: Path, version: str, target_lufs: float, ceiling_db: float) -> dict:
    started = time.time()
    out_dir.mkdir(parents=True, exist_ok=True)
    stems, built = build()
    stems, info = master(stems, target_lufs, ceiling_db)
    info["stem_trims_db"] = built["stem_trims_db"]
    info["events"] = built["events"]
    info["sounds_placed"] = built["sounds_placed"]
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
    args = parser.parse_args()
    info = render(args.out, args.version, args.lufs, args.ceiling)
    print(json.dumps(info, indent=2))


if __name__ == "__main__":
    main()
