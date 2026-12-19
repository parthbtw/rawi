"""The dip under a voice, the cue sheet reader and the peak handling."""

import json

import numpy as np
import pytest

from rawi_sound import music
from rawi_sound.dsp import db_to_lin, soft_knee
from rawi_sound.grid import SIXTEENTH, SR, TOTAL
from rawi_sound.measure import loudest_stretch_lufs, loudness_of
from rawi_sound.render import ROUND_OVER_DB, rounding_gain
from rawi_sound.report import quietest_half_second, under_voices


def tone(freq: float, seconds: float, level_db: float) -> np.ndarray:
    t = np.arange(int(seconds * SR)) / SR
    mono = db_to_lin(level_db) * np.sin(2.0 * np.pi * freq * t)
    return np.stack([mono, mono], axis=1)


def test_soft_knee_leaves_small_samples_alone_and_never_passes_the_ceiling():
    x = np.linspace(-2.0, 2.0, 4001)
    y = soft_knee(x, 0.6)
    small = np.abs(x) <= 0.3
    assert np.array_equal(y[small], x[small])
    assert np.max(np.abs(y)) < 0.6
    assert np.all(np.diff(y) > 0.0)
    assert np.allclose(y, -y[::-1])


def test_rounding_gain_is_one_where_nothing_is_bent():
    x = np.zeros((1000, 2))
    x[10] = 0.2
    x[500] = (0.99, -0.4)
    gain = rounding_gain(x, -2.7)
    top = db_to_lin(-2.7 + ROUND_OVER_DB)
    assert gain[0] == 1.0 and gain[10] == 1.0
    assert gain[500] < 1.0
    assert np.max(np.abs(x[500] * gain[500])) < top


def test_under_voice_is_exact_where_no_voice_speaks():
    x = tone(1000.0, 1.0, -20.0) + tone(60.0, 1.0, -20.0)
    assert np.array_equal(music.under_voice(x, np.zeros(len(x)), -16.0, -10.0), x)
    assert np.array_equal(music.under_voice(x, 0.0, -16.0, -10.0), x)


def test_under_voice_dips_most_in_the_band_of_speech():
    for freq, expected in ((1000.0, -16.0), (60.0, -10.0)):
        x = tone(freq, 2.0, -20.0)
        y = music.under_voice(x, 1.0, -16.0, -10.0)
        change = loudness_of(y[SR:]) - loudness_of(x[SR:])
        assert abs(change - expected) < 1.5, (freq, change)


def test_loudest_stretch_finds_the_loud_three_seconds():
    x = tone(1000.0, 12.0, -40.0)
    x[5 * SR : 8 * SR] = tone(1000.0, 3.0, -20.0)
    assert abs(loudest_stretch_lufs(x) - loudness_of(x[5 * SR : 8 * SR])) < 0.1
    # A stretch shorter than three seconds is measured as a whole.
    short = loudest_stretch_lufs(x, 5 * SR, 6 * SR)
    assert abs(short - loudness_of(x[5 * SR : 6 * SR])) < 0.3


def test_a_voice_is_cut_where_the_score_changes_its_size(monkeypatch):
    line = (music.FACTS_BAR - 1) * 2.0
    voices = [
        (line - 10.0, line + 1.8, 14.0, "runs across the line"),
        (line + 20.0, line + 22.0, 10.0, "short"),
        (line + 39.5, line + 45.0, 10.0, "starts half a second before a line"),
    ]
    monkeypatch.setattr(music, "VOICES", voices)
    assert music.voice_pieces() == [
        (line - 10.0, line, 0),
        (line, line + 1.8, 0),
        (line + 20.0, line + 22.0, 1),
        (line + 39.5, line + 45.0, 2),
    ]


def test_the_dip_is_complete_before_the_voice_and_joins_close_voices(monkeypatch):
    pieces = [(10.0, 12.0, 0), (13.0, 15.0, 1), (40.0, 41.0, 2)]
    curve = music.voice_curve(pieces, [1.0, 0.5, 0.8])
    assert len(curve) == TOTAL

    def at_second(second: float) -> float:
        return float(curve[int(second * SR)])

    assert at_second(9.0) == 0.0
    assert at_second(10.0 - music.DUCK_EARLY) == 1.0
    assert at_second(11.0) == 1.0
    # One second apart: the dip holds between the two, at the smaller depth.
    assert at_second(12.6) >= 0.5
    assert at_second(14.0) == 0.5
    assert at_second(15.0 + music.DUCK_HOLD + music.DUCK_OUT + 0.01) == 0.0
    assert at_second(30.0) == 0.0
    assert at_second(40.5) == 0.8
    assert np.max(np.abs(np.diff(curve))) < 1e-3


def test_an_opening_is_left_out_while_a_voice_speaks(monkeypatch):
    for second, length, share in music.OPENINGS:
        voice = [(second - 5.0, second - 0.3, 10.0, "a")]
        monkeypatch.setattr(music, "VOICES", voice)
        keep = music.openings()
        assert keep[int(second * SR)] == 1.0 - share
        assert keep[int((second - 1.0) * SR)] == 1.0
        assert keep[int((second + length) * SR)] == 1.0
    covering = [
        (second - 5.0, second + 2.0, 10.0, "a") for second, _, _ in music.OPENINGS
    ]
    monkeypatch.setattr(music, "VOICES", covering)
    assert np.all(music.openings() == 1.0)


def test_the_depth_found_leaves_the_margin_and_no_more(monkeypatch):
    # Twenty seconds of a steady tone on the strings, and one voice over it.
    stems = {name: np.zeros((20 * SR, 2)) for name in music.STEMS}
    stems["strings"] = tone(1000.0, 20.0, -23.0)
    monkeypatch.setattr(music, "VOICES", [(9.0, 15.0, 10.0, "a voice")])
    depths, shares, rows = music.voice_depths(stems)
    wanted = music.VOICE_LUFS - 10.0 - music.DUCK_SPARE
    assert len(depths) == 1 and 0.0 < depths[0] < 3.0
    assert len(shares) == 1
    before = rows[0]["loudest_3_s_in_the_speech_band_before_the_dip_lufs"]
    after = rows[0]["loudest_3_s_in_the_speech_band_with_the_dip_lufs"]
    assert before > wanted
    assert wanted - 0.3 <= after <= wanted + 0.05


def test_the_low_end_keeps_the_floor_under_a_voice(monkeypatch):
    # A tone in the band that speech needs and a quieter one in the bass: the
    # band dips for the margin, and the bass holds the floor.
    stems = {name: np.zeros((20 * SR, 2)) for name in music.STEMS}
    stems["strings"] = tone(1000.0, 20.0, -23.0)
    stems["bass"] = tone(70.0, 20.0, -36.0)
    monkeypatch.setattr(music, "VOICES", [(9.0, 15.0, 10.0, "a voice")])
    depths, shares, rows = music.voice_depths(stems)
    wanted = music.VOICE_LUFS - 10.0 - music.DUCK_SPARE
    assert rows[0]["loudest_3_s_in_the_speech_band_with_the_dip_lufs"] <= wanted + 0.05
    assert rows[0]["quietest_second_with_the_dip_db_rms"] >= music.FLOOR_DB_RMS
    assert depths[0] > 0.0 and 0.0 <= shares[0] < 1.0
    # With the low end dipping as far as the rest, the floor would not hold.
    curve = music.voice_curve(music.voice_pieces(), depths)
    mix = sum(
        music.under_voice(stems[name], curve[: 20 * SR], *music.DUCK_DB[name])
        for name in music.STEMS
    )
    level, _ = music.quietest_second_db(mix, 9 * SR, 15 * SR)
    assert level < music.FLOOR_DB_RMS


def test_quiet_music_under_a_voice_is_not_dipped(monkeypatch):
    stems = {name: np.zeros((20 * SR, 2)) for name in music.STEMS}
    stems["strings"] = tone(1000.0, 20.0, -50.0)
    monkeypatch.setattr(music, "VOICES", [(9.0, 15.0, 10.0, "a voice")])
    depths, _, _ = music.voice_depths(stems)
    assert depths == [0.0]


def test_the_cue_sheet_gives_the_voices(tmp_path):
    voice = {"voice": True}
    sheet = {
        "cues": [
            {"file": "a.wav", "at": 2.0, "from": 0, "to": 4.55, **voice},
            {"file": "sfx/tick.wav", "at": 19.6},
            {"note": "the take", "file": "b.wav", "at": 44.25, "to": 25.53, **voice},
            {"file": "c.wav", "at": 102.0, "from": 1.0, "to": 5.5, **voice},
        ]
    }
    path = tmp_path / "cues.json"
    path.write_text(json.dumps(sheet), encoding="utf-8")
    dipped, by_score = music.read_cue_sheet(path)
    assert by_score == [(2.0, 6.55, "Scene 1: the voice at 2.00 s")]
    assert dipped == [
        (44.25, 69.78, music.MARGIN_BY_SCENE[4], "Scene 4: the take"),
        (102.0, 106.5, music.MARGIN_LU, "Scene 6: the voice at 102.00 s"),
    ]
    # A word in scene 2 is dipped for, and a cue can ask for its own margin.
    sheet["cues"].append({"file": "a.wav", "at": 10.0, "from": 0.2, "to": 1.0, **voice})
    sheet["cues"].append(
        {"note": "Scene 7: the room", "file": "e.wav", "at": 132.0, "to": 5.0}
        | voice
        | {"under_lu": 16}
    )
    path.write_text(json.dumps(sheet), encoding="utf-8")
    dipped, by_score = music.read_cue_sheet(path)
    assert len(by_score) == 1
    assert dipped[0] == (
        10.0,
        10.8,
        music.MARGIN_BY_SCENE[2],
        "Scene 2: the voice at 10.00 s",
    )
    assert dipped[-1] == (132.0, 137.0, 16.0, "Scene 7: the room")
    sheet["cues"].append({"file": "d.wav", "at": 130.0, "voice": True})
    path.write_text(json.dumps(sheet), encoding="utf-8")
    with pytest.raises(ValueError):
        music.read_cue_sheet(path)


@pytest.mark.parametrize(
    ("facts", "room", "languages"),
    [
        (31, 70, 75),
        (32, 70, 75),
        (33, 70, 74),
        (33, 70, 75),
        (34, 69, 73),
        (35, 69, 74),
        (35, 70, 75),
        (35, 71, 76),
    ],
)
def test_the_score_follows_the_picture_cues(monkeypatch, facts, room, languages):
    monkeypatch.setattr(music, "FACTS_BAR", facts)
    monkeypatch.setattr(music, "ROOM_BAR", room)
    monkeypatch.setattr(music, "LANGUAGES_BAR", languages)
    chords = music.chord_map()
    assert set(range(5, 117)) <= set(chords)
    # The motif returns over the loop, and scene 4 ends on C, or on the C
    # that closes the loop, to lead home to D minor.
    assert [chords[facts + i] for i in range(4)] == list(music.LOOP)
    assert chords[38] == "C" and chords[39] == "Dm"
    monkeypatch.setattr(music, "CHORDS", chords)
    score = music.Score()
    score.write()
    starts = score.starts()
    for name in ("pulse", "perc"):
        assert [s for s in starts[name] if s % SIXTEENTH] == [], name
    # The largest hit of scene 7 lands where the room opens, and the three
    # phones arrive two beats before the motif, with a clap for each language.
    assert (room - 1) * 2 * SR in starts["perc"]
    for bar, beat in ((languages - 1, 3), (languages - 1, 4), (languages, 2)):
        assert music.at(bar, beat) in starts["perc"], (bar, beat)
    assert max(stem.edge for stem in score.stems.values()) < 1e-4


def test_picture_cues_outside_the_score_are_refused(monkeypatch):
    monkeypatch.setattr(music, "ROOM_BAR", 73)
    with pytest.raises(ValueError):
        music.chord_map()
    monkeypatch.setattr(music, "ROOM_BAR", 70)
    for facts in (30, 36):
        monkeypatch.setattr(music, "FACTS_BAR", facts)
        with pytest.raises(ValueError):
            music.chord_map()


def test_the_report_measures_the_music_under_each_voice():
    full = tone(1000.0, 20.0, -40.0)
    full[6 * SR : 12 * SR] = tone(1000.0, 6.0, -30.0)
    render = {
        "voice_dips": [
            {
                "from_seconds": 6.0,
                "to_seconds": 12.0,
                "voice": "a voice",
                "margin_asked_lu": 10.0,
                "pieces": [
                    {
                        "from_seconds": 6.0,
                        "to_seconds": 12.0,
                        "depth": 0.5,
                        "share_of_the_low_end": 0.25,
                    }
                ],
            }
        ],
        "voices_left_to_the_score": [
            {"from_seconds": 2.0, "to_seconds": 4.0, "voice": "left alone"}
        ],
    }
    rows = under_voices(full, render)
    assert [row["voice"] for row in rows] == ["left alone", "a voice"]
    assert rows[0]["dipped"] is False and rows[0]["depths"] == []
    loud = loudness_of(full[7 * SR : 10 * SR])
    assert abs(rows[1]["loudest_3_s_lufs"] - loud) < 0.15
    assert abs(rows[1]["under_the_voice_lu"] - (music.VOICE_LUFS - loud)) < 0.15
    assert rows[1]["depths"] == [0.5]
    assert rows[1]["shares_of_the_low_end"] == [0.25]
    assert abs(rows[1]["quietest_second_db_rms"] - (-30.0 - 3.01)) < 0.1
    assert rows[0]["quietest_second_db_rms"] is not None


def test_the_quietest_half_second_is_found():
    full = tone(1000.0, 20.0, -30.0)
    full[int(11.5 * SR) : 12 * SR] *= 0.01
    found = quietest_half_second(full, 8.0, 18.0)
    assert found["at_seconds"] == 11.5
    assert found["lufs"] < -60.0
