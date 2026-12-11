"""Voicing the heritage set: the Azure client and the resumable generate step."""

import http.client
import io
import json
import urllib.error

import pytest

from rawi_heritage import LABEL
from rawi_heritage.cli import main
from rawi_heritage.generate import (
    EARLY_STOP,
    ProviderMismatchError,
    TooManyFailuresError,
    generate,
)
from rawi_heritage.manifest import Sentence
from rawi_heritage.tts import (
    AzureSynthesizer,
    FakeSynthesizer,
    SetupError,
    SynthesisError,
    Synthesizer,
    ssml,
    wav_seconds,
)

SENTENCES = [
    Sentence(id="s1", text="تعلمت السدو", voices=("voice-a",)),
    Sentence(id="s2", text="السدو حرفة قديمة", voices=("voice-a", "voice-b")),
]
WAV = FakeSynthesizer().synthesize("مرحبا", "voice-a")


class Recorder(Synthesizer):
    """Counts requests, and fails for the texts it is told to fail."""

    name = "recorder"

    def __init__(self, fail=()):
        self.fail = set(fail)
        self.requests = []

    def synthesize(self, text, voice):
        self.requests.append((text, voice))
        if text in self.fail:
            raise SynthesisError("HTTP 500 Internal Server Error")
        return WAV


def _lines(path):
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]


# generate


def test_generate_saves_one_file_per_clip_and_an_index(tmp_path):
    outcome = generate(tmp_path, "test", SENTENCES, Recorder(), log=lambda _: None)

    assert (outcome.wanted, outcome.made, outcome.kept, outcome.failed) == (3, 3, 0, [])
    assert outcome.complete
    folder = tmp_path / "test"
    assert sorted(path.name for path in folder.glob("*.wav")) == [
        "s1__voice-a.wav",
        "s2__voice-a.wav",
        "s2__voice-b.wav",
    ]
    rows = _lines(folder / "index.jsonl")
    assert [row["clip_id"] for row in rows] == [
        "s1__voice-a",
        "s2__voice-a",
        "s2__voice-b",
    ]
    assert rows[0]["text"] == "تعلمت السدو"
    assert rows[0]["voice"] == "voice-a"
    assert rows[0]["provider"] == "recorder"
    assert rows[0]["seconds"] == pytest.approx(wav_seconds(WAV), abs=0.001)
    assert rows[0]["synthetic"] is True
    assert rows[0]["checked_by_native_speaker"] is False
    assert (tmp_path / "ABOUT.txt").read_text(encoding="utf-8").strip() == LABEL


def test_generate_never_requests_a_saved_clip_again(tmp_path):
    generate(tmp_path, "test", SENTENCES, Recorder(), log=lambda _: None)
    again = Recorder()
    outcome = generate(tmp_path, "test", SENTENCES, again, log=lambda _: None)
    assert again.requests == []
    assert (outcome.made, outcome.kept) == (0, 3)


def test_generate_retries_failed_and_damaged_clips_on_the_next_run(tmp_path):
    first = generate(
        tmp_path, "test", SENTENCES, Recorder(fail={"تعلمت السدو"}), log=lambda _: None
    )
    assert first.failed == [("s1__voice-a", "HTTP 500 Internal Server Error")]
    assert not first.complete
    assert [row["clip_id"] for row in _lines(tmp_path / "test" / "index.jsonl")] == [
        "s2__voice-a",
        "s2__voice-b",
    ]
    # A file cut short by a disconnect is not audio, so it is made again.
    (tmp_path / "test" / "s2__voice-b.wav").write_bytes(WAV[:20])

    again = Recorder()
    second = generate(tmp_path, "test", SENTENCES, again, log=lambda _: None)

    assert again.requests == [
        ("تعلمت السدو", "voice-a"),
        ("السدو حرفة قديمة", "voice-b"),
    ]
    assert (second.made, second.kept, second.complete) == (2, 1, True)
    assert len(_lines(tmp_path / "test" / "index.jsonl")) == 3


def test_generate_stops_early_when_nothing_works(tmp_path):
    many = [
        Sentence(id=f"s{n}", text=f"السدو {n}", voices=("voice-a",)) for n in range(40)
    ]
    broken = Recorder(fail={sentence.text for sentence in many})
    with pytest.raises(TooManyFailuresError, match="clips in a row failed"):
        generate(tmp_path, "test", many, broken, log=lambda _: None)
    assert len(broken.requests) == EARLY_STOP
    assert _lines(tmp_path / "test" / "index.jsonl") == []


def test_generate_honours_the_limit(tmp_path):
    recorder = Recorder()
    outcome = generate(
        tmp_path, "test", SENTENCES, recorder, limit=2, log=lambda _: None
    )
    assert len(recorder.requests) == 2
    assert (outcome.wanted, outcome.complete) == (2, True)


# The Azure client, against a stand-in for the network.


class Response:
    def __init__(self, data):
        self.data = data

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False

    def read(self):
        return self.data


class BrokenResponse(Response):
    """An answer that starts, then fails while its body is read."""

    def read(self):
        raise self.data


def _http_error(code, reason):
    return urllib.error.HTTPError("https://example", code, reason, {}, io.BytesIO(b""))


def _azure(replies, **settings):
    """An Azure client whose network answers with `replies`, in order."""
    calls, sleeps = [], []
    queue = list(replies)

    def opener(request, timeout):
        calls.append(request)
        reply = queue.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return reply if isinstance(reply, Response) else Response(reply)

    client = AzureSynthesizer(
        "secret-key-value",
        "UAENorth",
        opener=opener,
        sleep=sleeps.append,
        clock=lambda: 0.0,
        **settings,
    )
    return client, calls, sleeps


def test_ssml_names_the_voice_and_escapes_the_text():
    body = ssml('قال "هلا" & مشى <', "ar-AE-FatimaNeural")
    assert body == (
        '<speak version="1.0" xml:lang="ar-AE"><voice name="ar-AE-FatimaNeural">'
        'قال "هلا" &amp; مشى &lt;</voice></speak>'
    )


def test_azure_sends_the_documented_request():
    client, calls, _ = _azure([WAV])
    assert client.synthesize("تعلمت السدو", "ar-AE-HamdanNeural") == WAV
    (request,) = calls
    assert request.full_url == (
        "https://uaenorth.tts.speech.microsoft.com/cognitiveservices/v1"
    )
    assert request.get_method() == "POST"
    headers = {name.lower(): value for name, value in request.header_items()}
    assert headers["ocp-apim-subscription-key"] == "secret-key-value"
    assert headers["content-type"] == "application/ssml+xml"
    assert headers["x-microsoft-outputformat"] == "riff-24khz-16bit-mono-pcm"
    assert headers["user-agent"] == "rawi-heritage"
    assert 'name="ar-AE-HamdanNeural"' in request.data.decode("utf-8")


def test_azure_paces_requests_under_the_free_tier_limit():
    client, _, sleeps = _azure([WAV, WAV], requests_per_minute=20)
    client.synthesize("واحد", "ar-AE-FatimaNeural")
    client.synthesize("اثنين", "ar-AE-FatimaNeural")
    # The stand-in clock never moves, so the full gap is waited once.
    assert sleeps == [3.0]


def test_azure_retries_a_busy_answer_then_succeeds():
    busy = _http_error(429, "Too Many Requests")
    client, calls, _ = _azure([busy, _http_error(503, "Unavailable"), WAV])
    assert client.synthesize("تعلمت السدو", "ar-AE-FatimaNeural") == WAV
    assert len(calls) == 3


def test_azure_does_not_retry_a_bad_request():
    client, calls, _ = _azure([_http_error(400, "Bad Request"), WAV])
    with pytest.raises(SynthesisError, match="HTTP 400 Bad Request"):
        client.synthesize("تعلمت السدو", "ar-XX-NobodyNeural")
    assert len(calls) == 1


def test_azure_gives_up_after_five_tries():
    client, calls, _ = _azure([_http_error(500, "Server Error")] * 5)
    with pytest.raises(SynthesisError, match="HTTP 500"):
        client.synthesize("تعلمت السدو", "ar-AE-FatimaNeural")
    assert len(calls) == 5


@pytest.mark.parametrize(
    "failure",
    [
        TimeoutError("The read operation timed out"),
        ConnectionResetError("Connection reset by peer"),
        http.client.IncompleteRead(b"RIFF"),
    ],
)
def test_azure_retries_an_answer_that_breaks_while_it_is_read(failure):
    client, calls, _ = _azure([BrokenResponse(failure), WAV])
    assert client.synthesize("تعلمت السدو", "ar-AE-FatimaNeural") == WAV
    assert len(calls) == 2


def test_an_answer_that_keeps_stalling_is_a_failed_clip_not_a_crash(tmp_path):
    stalled = BrokenResponse(TimeoutError("The read operation timed out"))
    client, calls, _ = _azure([stalled] * 5 + [WAV, WAV])
    outcome = generate(tmp_path, "test", SENTENCES, client, log=lambda _: None)
    # The first clip used up its five tries. The run carried on with the rest.
    assert len(calls) == 7
    assert [clip_id for clip_id, _ in outcome.failed] == ["s1__voice-a"]
    assert "cut short: The read operation timed out" in outcome.failed[0][1]
    assert outcome.made == 2


def test_azure_rejects_an_answer_that_is_not_audio():
    client, _, _ = _azure([b"<html>not audio</html>"] * 5)
    with pytest.raises(SynthesisError, match="did not return audio"):
        client.synthesize("تعلمت السدو", "ar-AE-FatimaNeural")


def test_a_refused_key_stops_at_once_and_is_never_shown():
    client, calls, _ = _azure([_http_error(401, "Unauthorized"), WAV])
    with pytest.raises(SetupError) as raised:
        client.synthesize("تعلمت السدو", "ar-AE-FatimaNeural")
    assert len(calls) == 1
    assert "AZURE_SPEECH_KEY" in str(raised.value)
    assert "secret-key-value" not in str(raised.value)


@pytest.mark.parametrize(
    ("key", "region", "named"),
    [
        ("", "uaenorth", "AZURE_SPEECH_KEY"),
        ("key", "", "AZURE_SPEECH_REGION"),
        ("key", "uaenorth.evil.example/", "AZURE_SPEECH_REGION"),
    ],
)
def test_azure_needs_a_key_and_a_plain_region_name(monkeypatch, key, region, named):
    monkeypatch.delenv("AZURE_SPEECH_KEY", raising=False)
    monkeypatch.delenv("AZURE_SPEECH_REGION", raising=False)
    with pytest.raises(SetupError, match=named):
        AzureSynthesizer(key, region)


def test_a_limited_run_keeps_the_whole_index(tmp_path):
    generate(tmp_path, "test", SENTENCES, Recorder(), log=lambda _: None)
    again = Recorder()
    outcome = generate(tmp_path, "test", SENTENCES, again, limit=1, log=lambda _: None)

    assert again.requests == []
    assert (outcome.wanted, outcome.kept, outcome.complete) == (1, 1, True)
    # The earlier clips are still on disk, so they stay in the index.
    rows = _lines(tmp_path / "test" / "index.jsonl")
    assert [row["clip_id"] for row in rows] == [
        "s1__voice-a",
        "s2__voice-a",
        "s2__voice-b",
    ]
    assert outcome.seconds == pytest.approx(3 * wav_seconds(WAV), abs=0.01)


def test_generate_records_the_provider_of_a_folder(tmp_path):
    generate(tmp_path, "test", SENTENCES, Recorder(), log=lambda _: None)
    record = json.loads((tmp_path / "test" / "provider.json").read_text("utf-8"))
    assert record == {"provider": "recorder"}


def test_generate_refuses_clips_voiced_by_another_provider(tmp_path):
    # A dry run leaves test tones named exactly like the real clips.
    generate(
        tmp_path, "test", SENTENCES, FakeSynthesizer(), limit=2, log=lambda _: None
    )
    folder = tmp_path / "test"
    before = {path.name: path.read_bytes() for path in folder.iterdir()}

    real = Recorder()
    with pytest.raises(ProviderMismatchError, match="voiced by fake"):
        generate(tmp_path, "test", SENTENCES, real, log=lambda _: None)

    # Nothing was requested, kept as speech or rewritten.
    assert real.requests == []
    assert {path.name: path.read_bytes() for path in folder.iterdir()} == before
    # The other set folder is separate, so it is still free to use.
    outcome = generate(tmp_path, "train", SENTENCES, real, log=lambda _: None)
    assert outcome.made == 3


def test_generate_refuses_clips_of_unknown_origin(tmp_path):
    folder = tmp_path / "test"
    folder.mkdir()
    (folder / "s1__voice-a.wav").write_bytes(WAV)
    recorder = Recorder()
    with pytest.raises(ProviderMismatchError, match="no record of what voiced them"):
        generate(tmp_path, "test", SENTENCES, recorder, log=lambda _: None)
    assert recorder.requests == []
    assert not (folder / "index.jsonl").exists()


def test_generate_refuses_an_unreadable_provider_record(tmp_path):
    folder = tmp_path / "test"
    folder.mkdir()
    (folder / "provider.json").write_text("not json", encoding="utf-8")
    with pytest.raises(ProviderMismatchError, match="an unreadable record"):
        generate(tmp_path, "test", SENTENCES, Recorder(), log=lambda _: None)


def test_a_corrected_sentence_is_voiced_again(tmp_path):
    generate(tmp_path, "train", SENTENCES, Recorder(), log=lambda _: None)
    # The second sentence is corrected. Its id and voices stay the same.
    corrected = [
        SENTENCES[0],
        Sentence(id="s2", text="السدو حرفة قديمة جدا", voices=("voice-a", "voice-b")),
    ]

    again = Recorder()
    outcome = generate(tmp_path, "train", corrected, again, log=lambda _: None)

    # Only the two clips of the changed sentence are requested, with the new text.
    assert again.requests == [
        ("السدو حرفة قديمة جدا", "voice-a"),
        ("السدو حرفة قديمة جدا", "voice-b"),
    ]
    assert (outcome.made, outcome.remade, outcome.kept) == (2, 2, 1)
    rows = _lines(tmp_path / "train" / "index.jsonl")
    assert [row["text"] for row in rows] == [
        "تعلمت السدو",
        "السدو حرفة قديمة جدا",
        "السدو حرفة قديمة جدا",
    ]


def test_old_audio_is_never_indexed_under_a_new_sentence(tmp_path):
    generate(tmp_path, "train", SENTENCES, Recorder(), log=lambda _: None)
    corrected = [
        SENTENCES[0],
        Sentence(id="s2", text="السدو حرفة قديمة جدا", voices=("voice-a", "voice-b")),
    ]
    index = tmp_path / "train" / "index.jsonl"

    # The service fails for the new sentence: its old audio leaves the index.
    failing = Recorder(fail={"السدو حرفة قديمة جدا"})
    outcome = generate(tmp_path, "train", corrected, failing, log=lambda _: None)
    assert not outcome.complete
    assert [row["clip_id"] for row in _lines(index)] == ["s1__voice-a"]

    # A run with a limit that stops before the changed clips leaves them out too.
    generate(tmp_path, "train", corrected, Recorder(), limit=1, log=lambda _: None)
    assert [row["clip_id"] for row in _lines(index)] == ["s1__voice-a"]

    # The next full run voices them, and they are back with the new sentence.
    final = Recorder()
    outcome = generate(tmp_path, "train", corrected, final, log=lambda _: None)
    assert len(final.requests) == 2
    assert outcome.complete
    assert [row["text"] for row in _lines(index)][1:] == ["السدو حرفة قديمة جدا"] * 2


def test_a_clip_is_in_the_index_as_soon_as_it_is_saved(tmp_path):
    seen = []

    class Watching(Recorder):
        def synthesize(self, text, voice):
            index = tmp_path / "test" / "index.jsonl"
            seen.append(len(_lines(index)) if index.exists() else 0)
            return super().synthesize(text, voice)

    generate(tmp_path, "test", SENTENCES, Watching(), log=lambda _: None)
    # A run that is killed outright still knows every clip it finished.
    assert seen == [0, 1, 2]


def test_a_clip_the_index_does_not_know_is_voiced_again(tmp_path):
    generate(tmp_path, "test", SENTENCES, Recorder(), log=lambda _: None)
    index = tmp_path / "test" / "index.jsonl"
    lines = index.read_bytes().split(b"\n")
    # The last line was cut short by a disconnect.
    index.write_bytes(b"\n".join(lines[:2]) + b"\n" + lines[2][:25])

    again = Recorder()
    outcome = generate(tmp_path, "test", SENTENCES, again, log=lambda _: None)

    assert again.requests == [("السدو حرفة قديمة", "voice-b")]
    assert (outcome.kept, outcome.made, outcome.complete) == (2, 1, True)
    assert len(_lines(index)) == 3


# The generate command.


def test_generate_command_dry_run_voices_both_sets(tmp_path, capsys):
    out = tmp_path / "audio"
    code = main(["generate", "--out", str(out), "--provider", "fake", "--limit", "4"])
    output = capsys.readouterr().out
    assert code == 0
    assert LABEL in output
    assert "== test set: 4 clips with fake voices ==" in output
    assert "4 made, 0 already there, 0 failed" in output
    assert len(list((out / "test").glob("*.wav"))) == 4
    assert len(list((out / "train").glob("*.wav"))) == 4
    first = _lines(out / "test" / "index.jsonl")[0]
    assert first["clip_id"] == "ht-001__ar-AE-FatimaNeural"


def test_generate_command_names_the_missing_secret_without_a_key(
    tmp_path, capsys, monkeypatch
):
    monkeypatch.delenv("AZURE_SPEECH_KEY", raising=False)
    monkeypatch.setenv("AZURE_SPEECH_REGION", "uaenorth")
    assert main(["generate", "--out", str(tmp_path / "audio")]) == 2
    assert "the secret AZURE_SPEECH_KEY is not set" in capsys.readouterr().out
    assert not (tmp_path / "audio").exists()


def test_generate_command_refuses_an_unknown_set(tmp_path, capsys):
    assert main(["generate", "--out", str(tmp_path), "--sets", "dev"]) == 2
    assert "unknown set: dev" in capsys.readouterr().out


def test_generate_command_refuses_a_folder_of_dry_run_tones(
    tmp_path, capsys, monkeypatch
):
    out = tmp_path / "audio"
    assert (
        main(["generate", "--out", str(out), "--provider", "fake", "--limit", "2"]) == 0
    )
    capsys.readouterr()
    monkeypatch.setenv("AZURE_SPEECH_KEY", "not-a-real-key")
    monkeypatch.setenv("AZURE_SPEECH_REGION", "uaenorth")

    def no_network(*args, **kwargs):
        raise AssertionError("no request may be made")

    monkeypatch.setattr("urllib.request.urlopen", no_network)
    assert main(["generate", "--out", str(out)]) == 2
    output = capsys.readouterr().out
    assert "STOPPED" in output
    assert "voiced by fake, and this run uses azure" in output
    assert len(list((out / "test").glob("*.wav"))) == 2
