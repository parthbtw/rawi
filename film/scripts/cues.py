#!/usr/bin/env python3
"""Writes the film's cue sheet, audio/cues.json.

    python3 scripts/cues.py [--music music-v1-full.wav] [--duck -9]

Every time below is a second of the film. The times of the voices and of the
taps come from the captures and from the scene code, so a change there is a
change here. Voices carry "voice": true, with the part of the file that is
heard ("from", "to"): the music steps down under them.
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
FILM = os.path.dirname(HERE)

# Where each scene starts.
S1, S2, S3, S4, S5, S6, S7, S8, S9, S10, S11 = 0, 8, 26, 36, 76, 98, 130, 160, 176, 204, 222

cues = []

# Music v2 has its own big hit at 0:22.0, 2:18.0 and 2:51.0. A designed low
# hit on the same beat is taken down, so that the two do not pile up.
ON_MUSIC_HIT = -9.0


def cue(at, file, gain_db=0.0, note=None, **more):
    item = {"file": file, "at": round(at, 3), "gain_db": gain_db}
    if note:
        item = {"note": note, **item}
    item.update(more)
    cues.append(item)


# The music is loud in scenes 6 to 8: the designed sounds come up with it.
# Scenes 2, 5 and 10 take a little more too (measured against music v2).
TRIM = [(8, 26, 1.5), (76, 98, 1.5), (98, 176, 3.0), (204, 222, 1.5)]


def sfx(at, name, gain_db=0.0, note=None, **more):
    for a, b, up in TRIM:
        if a <= at < b:
            gain_db += up
    cue(at, f"sfx/{name}.wav", gain_db, note, **more)


def voice(at, file, start, end, gain_db, note, **more):
    cue(at, file, gain_db, note, voice=True, limit_db=-4.0, **{"from": start, "to": end}, **more)


def ticks(start, end, count, gain_db, pan_from=0.0, pan_to=0.0, note=None, ease=1.0):
    """A run of small weave ticks, a little closer together at the start."""
    order = [1, 3, 5, 2, 7, 4, 6, 8]
    for i in range(count):
        k = i / max(1, count - 1)
        at = start + (end - start) * (k**ease)
        pan = pan_from + (pan_to - pan_from) * k
        soft = gain_db - (1.5 if i % 2 else 0) - 4 * max(0.0, k - 0.6) / 0.4
        sfx(at, f"weave-tick-0{order[i % 8]}", round(soft, 1), note if i == 0 else None, pan=round(pan, 2))


# Scene 1: silence, then the first voice, alone.
voice(S1 + 2.0, "mixat-test-00994.wav", 0, 4.55, 10.5, "Scene 1: the first voice, alone", fade_out=0.25)

# Scene 2: the problem.
voice(S2 + 2.0, "mixat-test-00994.wav", 0.2, 1.0, 10.5, "Scene 2: the one word again", fade_in=0.03, fade_out=0.06)
sfx(S2 + 6.0, "split-01", -7, "the thread snags under the wrong letter")
ticks(19.62, 20.9, 14, -15, -0.5, 0.45, "the thread becomes a thousand pieces", ease=0.8)
sfx(20.0, "rise-2s", -17, "the count runs up to the number")
sfx(22.0, "low-hit-02", -4 + ON_MUSIC_HIT, "the number lands")
sfx(24.0, "low-hit-01", -9, "the wrong pieces run to one side")
sfx(24.0, "whoosh-02", -13, pan=0.4)
sfx(25.56, "whoosh-04", -10, "the pieces are pulled into one thread")

# Scene 3: the reveal.
sfx(26.5, "thread-pluck-01", -4, "Scene 3: the thread is whole")
sfx(27.0, "open-01", -7, "the mark opens")
sfx(28.0, "thread-pluck-low-01", -12, "the name")
sfx(30.0, "thread-pluck-04", -13, "The storyteller.")
sfx(32.0, "thread-pluck-05", -13, "Al Dhafra's voices, understood.")
sfx(34.85, "fold-01", -10, "the mark folds")
sfx(34.82, "whoosh-05", -16, "the camera tilts up into the pale sky")

# Scene 4: Listen, one live take. The take starts at 39.8333; its microphone
# file starts at 44.122, with 0.8 s before the first voice.
TAKE = S4 + 3.8333333
MIC = TAKE + 4.289
sfx(S4 + 4.0, "thread-pluck-low-02", -13, "Scene 4: Someone speaks Emirati.")
sfx(TAKE + 1.984, "tap-01", -11, "the tap on Start listening")
sfx(S4 + 6.1, "whoosh-03", -20, "closer as Listen opens")
sfx(TAKE + 4.194, "tap-02", -11, "the tap on the microphone")
voice(MIC + 0.7, "listen-mic.wav", 0.7, 25.7, 7.5, "the two Mixat voices, as the app heard them", fade_in=0.05, fade_out=0.15)
for n, line_at in enumerate([8.323, 10.894, 13.654, 18.019, 25.132]):
    sfx(TAKE + line_at, f"weave-tick-0{[1, 5, 3, 7, 2][n]}", -19, "a caption line is written" if n == 0 else None, pan=0.35)
sfx(S4 + 29.5, "thread-pluck-low-01", -12, "the first fact")
sfx(S4 + 34.3, "whoosh-01", -13, "the phone leaves")
sfx(S4 + 35.5, "low-hit-01", -10, "On any phone. Nothing to install.")
sfx(S4 + 35.5, "thread-pluck-03", -11)
sfx(S5 - 0.465, "whoosh-03", -9, "the whip to the heritage words")

# Scene 5: heritage words.
sfx(S5 + 0.5, "thread-pluck-low-01", -10, "Scene 5: Some words carry a whole place.")
sfx(S5 + 1.85, "whoosh-01", -17, "in on the first caption")
voice(S5 + 1.93, "heritage-2.wav", 0, 2.6, 2.7, "the story's first line, a computer voice", fade_out=0.12)
sfx(S5 + 2.5, "thread-pluck-06", -9, "the heritage word lights up")
sfx(S5 + 5.0, "tap-01", -9, "the word is tapped")
sfx(S5 + 5.0, "whoosh-02", -19)
sfx(S5 + 6.5, "tap-02", -10, "its page")
sfx(S5 + 6.5, "thread-pluck-low-02", -9)
sfx(S5 + 12.88, "whoosh-02", -17, "the passport")
sfx(S5 + 13.0, "stamp-01", -7, "the stamp")
sfx(S5 + 13.5, "thread-pluck-04", -11)
sfx(S6 - 2.0, "rise-2s", -17, "into the stall story")

# Scene 6: the stall story. The maker take's voice starts at 102.0.
sfx(S6 + 0.0, "thread-pluck-low-01", -7, "Scene 6: the pale ground opens")
ticks(S6 + 0.6, S6 + 1.5, 8, -14, 0.3, 0.6, "the wire drawing draws itself")
sfx(S6 + 2.3, "thread-pluck-03", -10, "the drawing becomes the real screen")
sfx(S6 + 3.037, "tap-01", -10, "the tap on Start recording")
voice(S6 + 4.0, "stall-dates.wav", 0, 3.75, 1.5, "the stall owner's first line, a computer voice", fade_out=0.12)
sfx(S6 + 8.0, "thread-pluck-low-02", -8, "the words to check")
ticks(S6 + 8.05, S6 + 9.6, 11, -14, -0.6, -0.1, "the thread weaves the card's band")
sfx(S6 + 9.0, "tap-02", -11, "the details")
sfx(S6 + 10.25, "whoosh-02", -14, "the band goes into the phone")
sfx(S6 + 10.5, "low-hit-01", -8, "the card")
sfx(S6 + 10.5, "thread-pluck-05", -9)
sfx(S6 + 12.4, "whoosh-01", -17, "the card flips")
sfx(S6 + 12.5, "tap-01", -11)
sfx(S6 + 12.5, "thread-pluck-06", -10)
sfx(S6 + 14.0, "whoosh-03", -13, "the code is drawn square by square")
ticks(S6 + 14.5, S6 + 16.0, 13, -14, 0.5, 0.2)
sfx(S6 + 16.0, "paper-slide-01", -8, "the poster comes out of the printer")
sfx(S6 + 24.0, "whoosh-01", -13, "a visitor's phone")
sfx(S6 + 25.0, "tap-02", -9, "the scan")
sfx(S6 + 25.5, "thread-pluck-06", -8)
sfx(S6 + 26.2, "whoosh-02", -16)
sfx(S6 + 26.8, "thread-pluck-low-01", -9, "Now every visitor understands.")
sfx(S7 - 0.465, "whoosh-03", -10, "the whip to the Majlis")

# Scene 7: Majlis.
sfx(S7 + 0.5, "thread-pluck-low-01", -8, "Scene 7: One voice.")
sfx(S7 + 7.75, "whoosh-02", -14, "the room")
sfx(S7 + 8.0, "low-hit-03", -6, off=True)  # the music plays this same hit here
sfx(S7 + 9.0, "thread-pluck-02", -11, "three phones read along", pan=-0.3)
sfx(S7 + 9.3, "thread-pluck-03", -11, pan=0.1)
sfx(S7 + 9.6, "thread-pluck-04", -11, pan=0.45)
sfx(S7 + 17.75, "whoosh-02", -14, "closer to the three languages")
sfx(S7 + 18.5, "thread-pluck-04", -8, "English.", pan=-0.35)
sfx(S7 + 19.5, "thread-pluck-05", -8, "Hindi.", pan=0.0)
sfx(S7 + 20.5, "thread-pluck-06", -8, "Urdu.", pan=0.35)

# Scene 8: everything else, and Arabic.
for n, name in enumerate(["01", "02", "03", "04", "05", "06", "06"]):
    sfx(S8 + n, f"thread-pluck-{name}", -9 if n < 6 else -7, "Scene 8: the pills, one a beat" if n == 0 else None, pan=-0.45)
sfx(S8 + 6.0, "thread-pluck-low-01", -10)
sfx(S8 + 6.9, "whoosh-01", -12, "the wall leaves")
sfx(S8 + 9.25, "whoosh-02", -12, "the phone turns to Arabic")
sfx(S8 + 11.0, "low-hit-01", -7 + ON_MUSIC_HIT, "And it all works in Arabic too.")
sfx(S8 + 11.0, "thread-pluck-low-01", -9)
sfx(S9 - 0.4, "open-01", -10, "the pale ground opens from the thread")

# Scene 9: the proof.
sfx(S9 + 1.0, "weave-tick-03", -13, "Scene 9: two more passes of the thread", pan=0.5)
sfx(S9 + 1.7, "weave-tick-06", -13, pan=-0.5)
sfx(S9 + 4.0, "thread-pluck-low-02", -9, "a bar lands: OpenAI")
sfx(S9 + 5.0, "thread-pluck-low-01", -9, "a bar lands: the model before our training")
sfx(S9 + 6.0, "thread-pluck-05", -6, "a bar lands: Rawi")
sfx(S9 + 6.0, "low-hit-02", -7)
sfx(S9 + 10.0, "whoosh-01", -13, "the second test set")
sfx(S9 + 11.0, "thread-pluck-low-01", -9)
sfx(S9 + 11.0, "thread-pluck-05", -9)
sfx(S9 + 16.0, "whoosh-02", -14, "the chart leaves")
sfx(S9 + 18.2, "thread-pluck-02", -10, "three phones rise from the thread", pan=-0.3)
sfx(S9 + 18.7, "thread-pluck-03", -10, pan=0.0)
sfx(S9 + 19.2, "thread-pluck-04", -10, pan=0.3)
sfx(S9 + 20.0, "low-hit-01", -9, "All three got captions and English.")
ticks(S9 + 20.05, S9 + 20.9, 6, -16, -0.3, 0.3)

# Scene 10: three portraits on the thread.
for n, at in enumerate([0.5, 6.0, 12.0]):
    sfx(S10 + at, f"thread-pluck-0{4 + n}", -8, "Scene 10: a line lands, the thread rings" if n == 0 else None)
sfx(S10 + 4.84, "whoosh-04", -13, "along the thread to the poster")
sfx(S10 + 10.84, "whoosh-04", -13, "along the thread to the visitor's phone")
sfx(S10 + 15.78, "whoosh-03", -14, "the camera steps back")
sfx(S10 + 17.0, "thread-pluck-low-01", -8, "all three hang on the thread")
sfx(S10 + 17.0, "low-hit-01", -11)

# Scene 11: the end card.
sfx(S11 - 0.4, "whoosh-04", -13, "Scene 11: the ground falls to black")
sfx(S11 + 0.0, "low-hit-03", -6)
sfx(S11 + 4.0, "open-01", -8, "the mark opens once more")
sfx(S11 + 4.6, "thread-pluck-low-01", -8, "the name")
sfx(S11 + 15.6, "fold-01", -10, "the mark folds flat")


def main():
    args = sys.argv[1:]

    def opt(name, fallback):
        return args[args.index(name) + 1] if name in args else fallback

    cues.sort(key=lambda c: c["at"])
    sheet = {
        "seconds": 240,
        "roots": ["../public/audio", "../public/voice"],
        # Music v2 dips under the voices by itself, so the mixer adds no dip of its own.
        "music": {"file": opt("--music", "music-v2-full.wav"), "gain_db": float(opt("--music-gain", "0"))},
        "duck_db": float(opt("--duck", "0")),
        "silence": [[0, 2.0], [238.5, 240]],
        "dips": [],
        "cues": cues,
    }
    out = os.path.join(FILM, "audio", "cues.json")
    with open(out, "w") as f:
        f.write("{\n")
        for key in ["seconds", "roots", "music", "duck_db", "silence", "dips"]:
            f.write(f'  "{key}": {json.dumps(sheet[key])},\n')
        f.write('  "cues": [\n')
        f.write(",\n".join("    " + json.dumps(c) for c in cues))
        f.write("\n  ]\n}\n")
    voices = [c for c in cues if c.get("voice")]
    print(f"{len(cues)} cues, {len(voices)} voices")
    for c in voices:
        print(f"  voice {c['at']:8.3f} to {c['at'] + c['to'] - c['from']:8.3f}  {c['file']}")


if __name__ == "__main__":
    main()
