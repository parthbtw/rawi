"""Times a running speech service on clips of real speech.

Usage, from services/asr:

    uv run python measure_speed.py URL [SECONDS ...]

    uv run python measure_speed.py https://<workspace>--rawi-asr.modal.run
    uv run python measure_speed.py http://127.0.0.1:8000 30 300

It first times GET /health. If the service had no running container, that
time is the cold start: a new container starting and loading the model.
Then it sends one clip of each length (30 and 300 seconds unless given) and
times the whole request, upload included. The clips are the two sentences
from check_clips.py, repeated with pauses between them.

Modal cuts an HTTP request off after 150 seconds, so a clip that takes
longer than that cannot be transcribed in one request.
"""

from __future__ import annotations

import sys
import time

import httpx2

import check_clips

# Long enough for a container to start and load a model.
HEALTH_TIMEOUT_SECONDS = 600.0
# Longer than Modal allows, so a cut off request is seen as what it is.
REQUEST_TIMEOUT_SECONDS = 200.0
DEFAULT_LENGTHS = (30.0, 300.0)


def measure(base_url: str, lengths: tuple[float, ...]) -> int:
    base_url = base_url.rstrip("/")
    print(f"Speech service URL: {base_url}")
    clips = check_clips.fetch_all()
    with httpx2.Client(base_url=base_url, timeout=HEALTH_TIMEOUT_SECONDS) as client:
        started = time.monotonic()
        health = client.get("/health")
        waited = time.monotonic() - started
        print(
            f"GET /health answered {health.status_code} after {waited:.1f} seconds: "
            f"{health.text[:300]}"
        )
        if health.status_code != 200:
            return 1
        for length in lengths:
            clip = check_clips.join(clips, total_seconds=length)
            started = time.monotonic()
            response = client.post(
                "/transcribe",
                files={"audio": ("clip.wav", clip.wav, "audio/wav")},
                timeout=REQUEST_TIMEOUT_SECONDS,
            )
            took = time.monotonic() - started
            if response.status_code != 200:
                print(
                    f"A {clip.duration:g} second clip failed after {took:.1f} "
                    f"seconds with status {response.status_code}: "
                    f"{response.text[:300]}"
                )
                return 1
            segments = response.json()["segments"]
            print(
                f"A {clip.duration:g} second clip ({len(clip.wav) / 1e6:.1f} MB, "
                f"{len(clip.utterances)} sentences) took {took:.1f} seconds "
                f"and came back with {len(segments)} lines"
            )
    return 0


def main(arguments: list[str]) -> int:
    if not arguments:
        print(__doc__)
        return 2
    try:
        lengths = tuple(float(value) for value in arguments[1:]) or DEFAULT_LENGTHS
    except ValueError:
        print(__doc__)
        return 2
    try:
        return measure(arguments[0], lengths)
    except (check_clips.ClipProblem, httpx2.HTTPError) as problem:
        print(f"FAILED: {problem!r}")
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
