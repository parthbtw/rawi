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
from rawi_asr.hf_engine import BACKENDS, hold_words_to_the_speech, load_hf_engine
from rawi_asr.lines import MAX_LINE_SECONDS, Word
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


def test_a_model_at_the_top_of_its_repo_is_fetched_without_a_filter(hub):
    fake_engine(hub)
    assert hub.patterns == [None]


def test_a_model_can_be_loaded_from_a_folder_inside_the_repo(hub):
    hub.add_folder(NEW_REVISION, "runs/my-run")
    loaded_from = []

    def backend(folder):
        loaded_from.append(folder)
        return FakeBackend()

    engine = load_hf_engine(
        fake_settings(model_folder="runs/my-run"),
        snapshot_download=hub.snapshot_download,
        backends={"fake": backend},
        gpu_available=lambda: False,
    )
    assert loaded_from == [hub.root / "snapshots" / NEW_REVISION / "runs" / "my-run"]
    # Only that folder is asked for, and the revision reported is still the
    # commit of the repo.
    assert hub.patterns == [["runs/my-run/*"]]
    assert engine.model_revision == NEW_REVISION
    assert engine.model_id == MODEL_ID


def test_the_model_family_is_read_from_the_folder_not_the_top_level(tmp_path):
    hub = FakeHub(tmp_path, model_type="wav2vec2")
    hub.add_folder(NEW_REVISION, "runs/my-run")
    engine = fake_engine(hub, model_folder="runs/my-run")
    assert engine.model_revision == NEW_REVISION


def test_a_folder_the_repo_does_not_have_is_unavailable(hub):
    message = unavailable(
        fake_settings(model_folder="runs/missing"),
        snapshot_download=hub.snapshot_download,
        backends={"fake": lambda _folder: FakeBackend()},
    )
    assert "could not be loaded" in message


@pytest.mark.parametrize(
    "folder",
    ["../other", "runs/../..", "/etc", "runs//my-run", "runs/my run", ".hidden", "a/*"],
)
def test_a_folder_that_could_leave_the_repo_is_refused(hub, folder):
    message = unavailable(
        fake_settings(model_folder=folder),
        snapshot_download=hub.snapshot_download,
        backends={"fake": lambda _folder: FakeBackend()},
    )
    assert "RAWI_MODEL_FOLDER" in message
    # Nothing was fetched.
    assert hub.requests == []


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


# Speech from 4 to 8 seconds, after a quiet lead that is too short to be
# cut out before the model hears the clip.
LATE_SPEECH = np.concatenate([quiet(4.0), tone(4.0), quiet(1.0)])


class EarlyFirstWords(FakeBackend):
    """Times its first `count` words in the quiet lead, as Cohere sometimes does."""

    def __init__(self, times: list[tuple[float, float]]) -> None:
        super().__init__()
        self.times = times

    def words(self, samples):
        words = super().words(samples)
        early = [
            Word(start, end, word.text)
            for (start, end), word in zip(self.times, words, strict=False)
        ]
        return early + words[len(early) :]


def test_first_words_timed_in_a_quiet_lead_are_held_to_the_speech(hub, caplog):
    backend = EarlyFirstWords([(0.3, 0.4), (2.5, 2.9)])
    with caplog.at_level("INFO"):
        lines = fake_engine(hub, backend=backend).transcribe(clip(LATE_SPEECH))

    assert [line.text for line in lines] == [SENTENCES[0]]
    assert lines[0].start == pytest.approx(4.0, abs=0.2)
    assert lines[0].end == pytest.approx(8.0, abs=0.2)
    assert "Moved 2 words" in caplog.text
    assert "Cut" not in caplog.text


def test_held_words_fill_the_time_up_to_the_first_word_left_alone():
    words = [
        Word(3.0, 3.2, "a"),
        Word(7.0, 7.5, "b"),
        Word(12.0, 20.5, "c"),
        Word(21.5, 21.9, "d"),
    ]
    held, moved = hold_words_to_the_speech(words, 20.0)
    assert moved == 3
    assert [word.text for word in held] == ["a", "b", "c", "d"]
    assert held[0].start == 20.0
    assert held[2].end == pytest.approx(21.5)
    assert held[1].start == pytest.approx(held[0].end)
    assert held[3] == Word(21.5, 21.9, "d")


def test_held_words_use_the_margin_when_the_next_word_starts_at_once():
    # The first word left alone is a soft start just before the loud part.
    words = [Word(3.0, 3.2, "a"), Word(5.0, 5.2, "b"), Word(19.6, 19.9, "c")]
    held, moved = hold_words_to_the_speech(words, 20.0)
    assert moved == 2
    assert held[0].start == pytest.approx(19.2)
    assert held[1].end == pytest.approx(19.6)
    assert held[2] == Word(19.6, 19.9, "c")
    starts = [word.start for word in held]
    assert starts == sorted(starts)
    assert all(word.end >= word.start for word in held)


def test_held_words_with_nothing_after_them_end_where_the_model_said():
    held, moved = hold_words_to_the_speech(
        [Word(2.0, 2.5, "a"), Word(9.0, 22.0, "b")], 20.0
    )
    assert moved == 2
    assert held[0].start == 20.0
    assert held[1].end == 22.0

    # One word that the model stretched over many seconds.
    held, moved = hold_words_to_the_speech([Word(2.0, 11.5, "a")], 20.0)
    assert held == [Word(20.0, 20.2, "a")]


def test_words_at_the_pace_of_speech_in_the_lead_are_left_alone():
    # Faint speech the loudness check did not hear, timed right by the
    # model, followed by a louder sentence.
    faint = [Word(1.0 + 0.4 * index, 1.3 + 0.4 * index, "w") for index in range(19)]
    words = [*faint, Word(17.6, 18.0, "x"), Word(18.1, 18.5, "y")]
    held, moved = hold_words_to_the_speech(words, 17.5)
    assert held == words
    assert moved == 0

    # Two words in two seconds, then nothing until the louder sentence.
    words = [Word(1.0, 2.0, "a"), Word(2.0, 3.0, "b"), Word(10.0, 11.0, "c")]
    assert hold_words_to_the_speech(words, 9.9) == (words, 0)

    # One short word may be a real faint word, so it stays too.
    assert hold_words_to_the_speech([Word(2.0, 2.5, "a")], 20.0) == (
        [Word(2.0, 2.5, "a")],
        0,
    )


def test_words_near_the_speech_or_after_it_are_left_alone():
    # A soft start just before the loud part, and words in a later quiet
    # stretch that the loudness check may have missed.
    words = [Word(19.2, 19.5, "a"), Word(20.1, 20.4, "b"), Word(40.0, 40.3, "c")]
    held, moved = hold_words_to_the_speech(words, 20.0)
    assert held == words
    assert moved == 0


def test_a_lead_that_is_not_steady_background_keeps_the_model_times(hub, caplog):
    # Something faint stands out from the room noise at 1 to 3 seconds. It
    # is too quiet to count as speech, so the first speech found is at 7
    # seconds. The words the model timed in the lead may be real.
    samples = np.concatenate(
        [quiet(1.0), tone(2.0, level=0.03), quiet(4.0), tone(3.0), quiet(0.5)]
    ) + hiss(10.5, level=0.01)
    backend = EarlyFirstWords([(1.2, 1.3), (4.0, 4.1)])
    with caplog.at_level("INFO"):
        lines = fake_engine(hub, backend=backend).transcribe(clip(samples))

    assert lines[0].start == pytest.approx(1.2, abs=0.05)
    assert "Moved" not in caplog.text


def test_a_steady_noisy_lead_still_has_its_early_words_held(hub, caplog):
    samples = LATE_SPEECH + hiss(9.0, level=0.01)
    backend = EarlyFirstWords([(0.3, 0.4), (2.5, 2.9)])
    with caplog.at_level("INFO"):
        lines = fake_engine(hub, backend=backend).transcribe(clip(samples))

    assert lines[0].start == pytest.approx(4.0, abs=0.2)
    assert "Moved 2 words" in caplog.text


def test_a_clip_that_starts_with_speech_is_left_alone(hub, caplog):
    with caplog.at_level("INFO"):
        fake_engine(hub).transcribe(clip(TWO_UTTERANCES))
    assert "Moved" not in caplog.text


class Listening(FakeBackend):
    """Keeps the audio it was given."""

    def __init__(self, **keywords) -> None:
        super().__init__(**keywords)
        self.heard: list[np.ndarray] = []

    def words(self, samples):
        self.heard.append(samples)
        return super().words(samples)

    def texts(self, pieces):
        self.heard.extend(pieces)
        return super().texts(pieces)


# A sentence at 30 seconds, another at 60, and the recording left running.
LONG_WAITS = np.concatenate(
    [quiet(30.0), tone(3.0), quiet(27.0), tone(4.0), quiet(40.0)]
)


@pytest.mark.parametrize("room", [0.0, 0.003])
def test_the_model_does_not_hear_long_stretches_without_speech(hub, caplog, room):
    backend = Listening()
    samples = LONG_WAITS + hiss(104.0, level=room)
    with caplog.at_level("INFO"):
        lines = fake_engine(hub, backend=backend).transcribe(clip(samples))

    # One second before the first sentence, one on each side of the wait
    # between the two, one after the second.
    (heard,) = backend.heard
    assert len(heard) / 16000 == pytest.approx(1.0 + 3.0 + 2.0 + 4.0 + 1.0, abs=0.5)
    assert "Cut 9" in caplog.text
    # The lines carry the times of the clip, not of what the model heard.
    assert [line.text for line in lines] == list(SENTENCES)
    first, second = lines
    assert first.start == pytest.approx(30.0, abs=0.2)
    assert first.end == pytest.approx(33.0, abs=0.2)
    assert second.start == pytest.approx(60.0, abs=0.2)
    assert second.end == pytest.approx(64.0, abs=0.2)


def test_something_faint_in_a_long_wait_still_reaches_the_model(hub):
    # Too quiet to count as speech, but it stands out from the room, so it
    # may be a faint word. The model hears it with a second around it.
    samples = np.concatenate(
        [quiet(20.0), tone(2.0, level=0.03), quiet(20.0), tone(3.0), quiet(0.5)]
    ) + hiss(45.5, level=0.01)

    class HearsTheFaintSound(Listening):
        def words(self, samples):
            return [Word(1.2, 1.9, "faint"), *super().words(samples)]

    backend = HearsTheFaintSound()
    lines = fake_engine(hub, backend=backend).transcribe(clip(samples))

    (heard,) = backend.heard
    assert len(heard) / 16000 == pytest.approx(1.0 + 2.0 + 2.0 + 3.0 + 0.5, abs=0.5)
    faint = heard[16000 : 3 * 16000]
    assert np.sqrt(np.mean(faint * faint)) > 0.02
    assert lines[0].text == "faint"
    assert lines[0].start == pytest.approx(20.2, abs=0.1)
    assert lines[-1].end == pytest.approx(45.0, abs=0.2)


def test_waits_under_five_seconds_are_left_in(hub, caplog):
    backend = Listening()
    samples = np.concatenate([quiet(4.5), tone(3.0), quiet(4.5), tone(4.0), quiet(4.5)])
    with caplog.at_level("INFO"):
        fake_engine(hub, backend=backend).transcribe(clip(samples))
    assert backend.heard[0] is samples
    assert "Cut" not in caplog.text


def test_a_long_even_sound_that_counts_as_speech_is_never_cut(hub, caplog):
    # Loud and as even as background, for most of the clip. Only what lies
    # outside the speech regions can be a quiet stretch.
    samples = np.concatenate([quiet(0.5), tone(20.0), quiet(0.5)])
    backend = Listening()
    with caplog.at_level("INFO"):
        fake_engine(hub, backend=backend).transcribe(clip(samples))
    assert backend.heard[0] is samples
    assert "Cut" not in caplog.text


def test_vad_timing_sends_only_the_speech_so_nothing_is_cut(hub, caplog):
    backend = Listening()
    with caplog.at_level("INFO"):
        lines = fake_engine(hub, backend=backend, line_timing="vad").transcribe(
            clip(LONG_WAITS)
        )
    assert [len(piece) / 16000 for piece in backend.heard] == pytest.approx(
        [3.0, 4.0], abs=0.3
    )
    assert lines[1].start == pytest.approx(60.0, abs=0.2)
    assert "Cut" not in caplog.text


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
