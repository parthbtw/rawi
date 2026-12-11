"""Runs the engine on real models and real speech. Off unless asked for.

These tests need the `model` dependency group, the network and a few
minutes, so CI does not run them. They load the two smallest public models
of the two supported families on the CPU. Run them from services/asr with:

    RAWI_REAL_MODEL_TESTS=1 uv run --group model pytest tests/test_real_models.py

The full size models are checked on Modal by smoke_check.py after a deploy.
"""

from __future__ import annotations

import os

import numpy as np
import pytest

import check_clips
import smoke_check
from rawi_asr.audio import DecodedAudio, decode_audio
from rawi_asr.config import Settings
from rawi_asr.hf_engine import load_hf_engine

pytestmark = pytest.mark.skipif(
    os.environ.get("RAWI_REAL_MODEL_TESTS") != "1",
    reason="set RAWI_REAL_MODEL_TESTS=1 to run the real model tests",
)

# (model id, a full commit id of it, an older commit id of it or None,
#  the least share of words it must get right on clear read speech)
COHERE_NANO = (
    "CohereLabs/cohere-transcribe-2.0-nano",
    "bb5db01cc62986c11ea68c7e141ca95a262cc35b",
    0.8,
)
WHISPER_TINY = (
    "openai/whisper-tiny",
    "169d4a4341b33bc18d8881c4b69c2e104e1cc0af",
    0.3,
)
MODELS = [COHERE_NANO, WHISPER_TINY]


@pytest.fixture(scope="module")
def joined() -> check_clips.JoinedClip:
    return check_clips.join(check_clips.fetch_all())


@pytest.fixture(scope="module", params=MODELS, ids=lambda model: model[0])
def model(request):
    model_id, revision, accuracy = request.param
    engines = {
        timing: load_hf_engine(
            Settings(model_id=model_id, model_revision=revision, line_timing=timing)
        )
        for timing in ("words", "vad")
    }
    return engines, revision, accuracy


@pytest.mark.parametrize("timing", ["words", "vad"])
def test_two_real_utterances_come_back_as_lines_at_the_right_times(
    model, joined, timing
):
    engines, revision, accuracy = model
    engine = engines[timing]
    assert engine.model_revision == revision
    assert engine.streaming is False

    lines = engine.transcribe(decode_audio(joined.wav))

    assert len(lines) >= 2
    previous_end = 0.0
    heard = ["", ""]
    for line in lines:
        assert line.text.strip()
        assert line.end > line.start >= previous_end
        assert line.end - line.start <= smoke_check.MAX_LINE_SECONDS
        previous_end = line.end
        owners = [
            position
            for position, utterance in enumerate(joined.utterances)
            if line.start >= utterance.start - smoke_check.TIMING_SLACK_SECONDS
            and line.end <= utterance.end + smoke_check.TIMING_SLACK_SECONDS
        ]
        assert len(owners) == 1, f"{line} bridges the silence"
        heard[owners[0]] += " " + line.text
    for utterance, text in zip(joined.utterances, heard, strict=True):
        assert smoke_check.text_match(utterance.reference, text) >= accuracy


@pytest.mark.parametrize("timing", ["words", "vad"])
def test_silence_and_hiss_give_no_lines(model, timing):
    engines, _, _ = model
    silence = np.zeros(5 * 16000, dtype=np.float32)
    hiss = (np.random.default_rng(0).standard_normal(5 * 16000) * 0.01).astype(
        np.float32
    )
    for samples in (silence, hiss):
        assert engines[timing].transcribe(DecodedAudio(samples, 5.0)) == []


def test_a_five_minute_clip_keeps_every_rule(model, joined):
    engines, _, _ = model
    clip = check_clips.join(check_clips.fetch_all(), total_seconds=300.0)
    lines = engines["words"].transcribe(decode_audio(clip.wav))

    assert len(lines) >= 2 * len(clip.utterances)
    previous_end = 0.0
    for line in lines:
        assert line.text.strip()
        assert line.end > line.start >= previous_end
        assert line.end <= 300.0
        previous_end = line.end
    # Speech was found from the first sentence to the last.
    assert lines[0].start < clip.utterances[0].end
    assert lines[-1].end > clip.utterances[-1].start
