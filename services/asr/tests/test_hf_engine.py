"""The real engine, run around a pretend model. See fakes.py."""

from __future__ import annotations

import numpy as np
import pytest
from fakes import (
    MODEL_ID,
    NEW_REVISION,
    OLD_REVISION,
    SENTENCES,
    FakeBackend,
    FakeHub,
    fake_engine,
    fake_settings,
)
from samples import hiss, quiet, tone

from rawi_asr.audio import DecodedAudio
from rawi_asr.config import Settings
from rawi_asr.engines import build_engine
from rawi_asr.errors import ErrorCode, ServiceError
from rawi_asr.hf_engine import BACKENDS, load_hf_engine
from rawi_asr.lines import MAX_LINE_SECONDS
from rawi_asr.stub import StubEngine

TWO_UTTERANCES = np.concatenate(
    [quiet(1.0), tone(3.0), quiet(2.0), tone(4.0), quiet(0.5)]
)


def clip(samples: np.ndarray) -> DecodedAudio:
    return DecodedAudio(samples=samples, duration=len(samples) / 16000)


@pytest.fixture
def hub(tmp_path) -> FakeHub:
    return FakeHub(tmp_path)


def unavailable(*arguments, **keywords) -> str:
    keywords.setdefault("gpu_available", lambda: False)
    with pytest.raises(ServiceError) as caught:
        load_hf_engine(*arguments, **keywords)
    assert caught.value.code is ErrorCode.MODEL_UNAVAILABLE
    return caught.value.message


def test_the_stub_is_built_without_any_model_code():
    engine = build_engine(Settings(model_id="stub"))
    assert isinstance(engine, StubEngine)
    assert engine.model_revision is None
    assert engine.streaming is True


def test_engine_reports_the_model_and_the_revision_it_loaded(hub):
    engine = fake_engine(hub)
    assert engine.model_id == MODEL_ID
    assert engine.model_revision == NEW_REVISION
    assert engine.streaming is False
    assert hub.requests == [(MODEL_ID, NEW_REVISION)]


def test_an_older_revision_of_the_same_repo_is_reported_as_itself(hub):
    assert fake_engine(hub, OLD_REVISION).model_revision == OLD_REVISION


def test_the_reported_revision_is_the_folder_loaded_not_the_one_asked_for(hub):
    # A hub that hands back another snapshot than the one requested must
    # not get its files reported under the requested revision.
    def wrong_snapshot(repo_id: str, *, revision: str) -> str:
        return hub.snapshot_download(repo_id, revision=OLD_REVISION)

    message = unavailable(
        fake_settings(NEW_REVISION),
        snapshot_download=wrong_snapshot,
        backends={"fake": lambda _folder: FakeBackend()},
    )
    assert OLD_REVISION in message
    assert NEW_REVISION in message


@pytest.mark.parametrize(
    "revision", [None, "main", "v1.0", "e317dfd", "E" * 40, "g" * 40, "1" * 41]
)
def test_a_real_model_needs_a_full_commit_id(hub, revision):
    message = unavailable(
        fake_settings(revision),
        snapshot_download=hub.snapshot_download,
        backends={"fake": lambda _folder: FakeBackend()},
    )
    assert "RAWI_MODEL_REVISION" in message
    # Nothing was fetched under a name that can move.
    assert hub.requests == []


def test_a_revision_the_repo_does_not_have_is_unavailable(hub):
    message = unavailable(
        fake_settings("3" * 40),
        snapshot_download=hub.snapshot_download,
        backends={"fake": lambda _folder: FakeBackend()},
    )
    assert "could not be loaded" in message


def test_an_unknown_model_family_is_unavailable(tmp_path):
    hub = FakeHub(tmp_path, model_type="wav2vec2")
    message = unavailable(
        fake_settings(), snapshot_download=hub.snapshot_download, backends=BACKENDS
    )
    assert "wav2vec2" in message
    assert "cohere_asr_v2" in message
    assert "whisper" in message


def test_both_model_families_are_supported():
    assert set(BACKENDS) == {"cohere_asr_v2", "whisper"}


def test_an_unknown_line_timing_is_unavailable(hub):
    message = unavailable(
        fake_settings(line_timing="guess"),
        snapshot_download=hub.snapshot_download,
        backends={"fake": lambda _folder: FakeBackend()},
    )
    assert "RAWI_LINE_TIMING" in message


def test_a_model_that_fails_to_load_is_unavailable_without_leaking_details(hub):
    def broken(_folder):
        raise RuntimeError("secret detail")

    message = unavailable(
        fake_settings(),
        snapshot_download=hub.snapshot_download,
        backends={"fake": broken},
    )
    assert "RuntimeError" in message
    assert "secret detail" not in message


def test_without_the_model_packages_a_real_model_is_unavailable():
    # The test environment has no huggingface_hub, like the stub's image.
    pytest.importorskip("fastapi")
    try:
        import huggingface_hub  # noqa: F401
    except ImportError:
        pass
    else:
        pytest.skip("the model packages are installed here")
    with pytest.raises(ServiceError) as caught:
        build_engine(fake_settings())
    assert caught.value.code is ErrorCode.MODEL_UNAVAILABLE


def test_two_utterances_come_back_as_separate_timed_lines(hub):
    lines = fake_engine(hub).transcribe(clip(TWO_UTTERANCES))

    assert [line.text for line in lines] == list(SENTENCES)
    first, second = lines
    assert first.start == pytest.approx(1.0, abs=0.2)
    assert first.end == pytest.approx(4.0, abs=0.2)
    assert second.start == pytest.approx(6.0, abs=0.2)
    assert second.end == pytest.approx(10.0, abs=0.2)
    assert first.end <= second.start


def test_the_engine_gets_the_decoded_samples(hub):
    heard: list[np.ndarray] = []

    class Listening(FakeBackend):
        def words(self, samples):
            heard.append(samples)
            return super().words(samples)

    fake_engine(hub, backend=Listening()).transcribe(clip(TWO_UTTERANCES))
    assert len(heard) == 1
    assert heard[0] is TWO_UTTERANCES


@pytest.mark.parametrize("samples", [quiet(5.0), hiss(5.0)])
@pytest.mark.parametrize("timing", ["words", "vad"])
def test_a_clip_without_speech_gives_no_lines_and_never_reaches_the_model(
    hub, samples, timing
):
    backend = FakeBackend()
    engine = fake_engine(hub, backend=backend, line_timing=timing)
    assert engine.transcribe(clip(samples)) == []
    assert backend.word_calls == 0
    assert backend.text_calls == []


@pytest.mark.parametrize("timing", ["words", "vad"])
def test_one_short_sentence_in_a_long_quiet_recording_reaches_the_model(hub, timing):
    # Someone says one phrase and forgets to stop recording.
    samples = np.concatenate([quiet(2.0), tone(1.5), quiet(86.5)])
    backend = FakeBackend()
    engine = fake_engine(hub, backend=backend, line_timing=timing)

    lines = engine.transcribe(clip(samples + hiss(90.0, level=0.003)))

    assert [line.text for line in lines] == [SENTENCES[0]]
    assert lines[0].start == pytest.approx(2.0, abs=0.2)
    assert lines[0].end == pytest.approx(3.5, abs=0.2)


def test_a_model_that_hears_nothing_gives_no_lines(hub):
    class Deaf(FakeBackend):
        def words(self, samples):
            return []

    assert fake_engine(hub, backend=Deaf()).transcribe(clip(TWO_UTTERANCES)) == []


def test_vad_timing_takes_line_times_from_the_audio(hub):
    backend = FakeBackend()
    engine = fake_engine(hub, backend=backend, line_timing="vad")
    lines = engine.transcribe(clip(TWO_UTTERANCES))

    assert backend.word_calls == 0
    assert backend.text_calls == [2]
    assert [line.text for line in lines] == list(SENTENCES)
    assert lines[0].start == pytest.approx(1.0, abs=0.2)
    assert lines[0].end == pytest.approx(4.0, abs=0.2)
    assert lines[1].start == pytest.approx(6.0, abs=0.2)
    assert lines[1].end == pytest.approx(10.0, abs=0.2)


def test_missing_word_timestamps_fall_back_to_the_audio(hub, caplog):
    backend = FakeBackend(timestamps=False)
    engine = fake_engine(hub, backend=backend)
    lines = engine.transcribe(clip(TWO_UTTERANCES))

    assert backend.word_calls == 1
    assert backend.text_calls == [2]
    assert [line.text for line in lines] == list(SENTENCES)
    assert lines[0].end <= lines[1].start
    assert "No word timestamps" in caplog.text


def test_vad_timing_cuts_long_speech_into_lines_that_fit(hub):
    backend = FakeBackend(["كلام"])
    engine = fake_engine(hub, backend=backend, line_timing="vad")
    lines = engine.transcribe(clip(np.concatenate([tone(40.0), quiet(1.0)])))

    assert len(lines) >= 6
    assert sum(backend.text_calls) == len(lines)
    assert max(backend.text_calls) <= 8
    previous_end = 0.0
    for line in lines:
        assert line.end - line.start <= MAX_LINE_SECONDS + 0.01
        assert line.start >= previous_end
        previous_end = line.end


def test_vad_timing_drops_a_region_the_model_hears_nothing_in(hub):
    backend = FakeBackend(["", SENTENCES[1]])
    engine = fake_engine(hub, backend=backend, line_timing="vad")
    lines = engine.transcribe(clip(TWO_UTTERANCES))
    assert [line.text for line in lines] == [SENTENCES[1]]


def test_drifting_word_timestamps_are_logged(hub, caplog):
    class Drifting(FakeBackend):
        def words(self, samples):
            # Every word lands two seconds late, in the silence.
            return [
                type(word)(word.start + 2.5, word.end + 2.5, word.text)
                for word in super().words(samples)
            ][:6]

    with caplog.at_level("INFO"):
        fake_engine(hub, backend=Drifting()).transcribe(clip(TWO_UTTERANCES))
    assert "may be drifting" in caplog.text


def test_sound_timestamps_are_not_reported_as_drifting(hub, caplog):
    with caplog.at_level("INFO"):
        fake_engine(hub).transcribe(clip(TWO_UTTERANCES))
    assert "may be drifting" not in caplog.text
    assert "share of words inside speech regions 1.00" in caplog.text


def test_a_model_deployed_with_a_gpu_refuses_to_run_on_the_cpu(hub):
    message = unavailable(
        fake_settings(require_gpu=True),
        snapshot_download=hub.snapshot_download,
        backends={"fake": lambda _folder: FakeBackend()},
        gpu_available=lambda: False,
    )
    assert "no GPU can be used" in message


def test_a_model_deployed_with_a_gpu_loads_when_the_gpu_is_there(hub, caplog):
    with caplog.at_level("INFO"):
        engine = load_hf_engine(
            fake_settings(require_gpu=True),
            snapshot_download=hub.snapshot_download,
            backends={"fake": lambda _folder: FakeBackend()},
            gpu_available=lambda: True,
        )
    assert engine.model_revision == NEW_REVISION
    assert f"at revision {NEW_REVISION} on the GPU" in caplog.text


def test_without_a_gpu_request_the_cpu_is_allowed_and_named_in_the_log(hub, caplog):
    with caplog.at_level("INFO"):
        fake_engine(hub)
    assert f"at revision {NEW_REVISION} on the CPU" in caplog.text
