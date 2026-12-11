"""Building the real speech clips for the checks, without the network."""

from __future__ import annotations

import hashlib
import io
import urllib.error
import wave

import pytest
from samples import tone, wav_of

import check_clips
from check_clips import ClipProblem, SpeechClip


def seconds_of(wav: bytes) -> float:
    with wave.open(io.BytesIO(wav), "rb") as reader:
        assert (reader.getframerate(), reader.getnchannels()) == (16000, 1)
        return reader.getnframes() / reader.getframerate()


FIRST = (wav_of(tone(3.0)), "first")
SECOND = (wav_of(tone(5.0)), "second")


def test_pinned_source_is_a_full_commit_of_a_public_repo():
    assert len(check_clips.SOURCE_REVISION) == 40
    assert check_clips.SOURCE_REVISION in check_clips.SOURCE_URL
    assert check_clips.SOURCE_URL.startswith("https://huggingface.co/")
    for clip in check_clips.SPEECH_CLIPS:
        assert len(clip.sha256) == 64
        assert clip.reference


def test_join_puts_silence_between_the_utterances():
    joined = check_clips.join([FIRST, SECOND])

    assert joined.duration == 10.0
    assert seconds_of(joined.wav) == 10.0
    first, second = joined.utterances
    assert (first.start, first.end, first.reference) == (0.0, 3.0, "first")
    assert (second.start, second.end, second.reference) == (5.0, 10.0, "second")
    gap = check_clips.pcm_of(joined.wav)[3 * 32000 : 5 * 32000]
    assert gap == bytes(len(gap))


def test_join_to_a_length_repeats_whole_utterances_and_pads_with_silence():
    joined = check_clips.join([FIRST, SECOND], total_seconds=30.0)

    assert joined.duration == 30.0
    assert seconds_of(joined.wav) == 30.0
    # 3 + 2 + 5 + 2 + 3 + 2 + 5 + 2 + 3 is 27 seconds. A sixth utterance
    # would not fit.
    assert [u.reference for u in joined.utterances] == [
        "first",
        "second",
        "first",
        "second",
        "first",
    ]
    assert joined.utterances[-1].end <= 30.0
    for before, after in zip(joined.utterances, joined.utterances[1:], strict=False):
        assert after.start == before.end + check_clips.GAP_SECONDS


def test_join_to_a_length_that_ends_inside_a_gap_is_exact():
    assert check_clips.join([FIRST], total_seconds=4.0).duration == 4.0
    assert check_clips.join([FIRST], total_seconds=3.0).duration == 3.0
    assert check_clips.join([FIRST], total_seconds=300.0).duration == 300.0


def test_only_16_khz_mono_16_bit_wav_is_accepted():
    with pytest.raises(ClipProblem, match="16 kHz"):
        check_clips.pcm_of(wav_of(tone(1.0, sample_rate=8000), sample_rate=8000))
    with pytest.raises(ClipProblem, match="not a WAV"):
        check_clips.pcm_of(b"nothing like a wav file")


class FakeAnswer(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False


def test_fetch_checks_the_hash(monkeypatch):
    data = FIRST[0]
    asked: list[str] = []

    def urlopen(url, timeout):
        asked.append(url)
        return FakeAnswer(data)

    monkeypatch.setattr(check_clips.urllib.request, "urlopen", urlopen)
    good = SpeechClip("clip.wav", hashlib.sha256(data).hexdigest(), "first")
    assert check_clips.fetch(good) == data
    assert asked == [check_clips.SOURCE_URL + "clip.wav"]

    with pytest.raises(ClipProblem, match="SHA-256"):
        check_clips.fetch(SpeechClip("clip.wav", "0" * 64, "first"))


def test_fetch_reports_a_failed_download(monkeypatch):
    def urlopen(url, timeout):
        raise urllib.error.URLError("no network")

    monkeypatch.setattr(check_clips.urllib.request, "urlopen", urlopen)
    with pytest.raises(ClipProblem, match="could not download"):
        check_clips.fetch(check_clips.SPEECH_CLIPS[0])


def test_main_writes_both_clips(monkeypatch, tmp_path, capsys):
    monkeypatch.setattr(check_clips, "fetch_all", lambda: [FIRST, SECOND])
    monkeypatch.chdir(tmp_path)

    assert check_clips.main() == 0
    assert seconds_of((tmp_path / "two_utterances.wav").read_bytes()) == 10.0
    assert seconds_of((tmp_path / "silence.wav").read_bytes()) == 5.0
    assert "two_utterances.wav (10.00 seconds)" in capsys.readouterr().out
