"""Writes captures/README.md from the manifest and a fixed list of routes.

    python3 make-readme.py <captures dir>

The routes and the notes are prose, so long lines are allowed here.
"""

# ruff: noqa: E501

import json
import sys
from collections import OrderedDict

ROOT = sys.argv[1]
with open(f"{ROOT}/manifest.json", encoding="utf-8") as source:
    m = json.load(source)
SITE = "https://rawi-captions.vercel.app"

# How a judge reaches each page in the live app, from Welcome.
ROUTES = OrderedDict(
    [
        (
            "/",
            (
                "Welcome",
                "Open "
                + SITE
                + ". The menu sheet opens from Menu at the top of Welcome.",
            ),
        ),
        ("/home", ("Home", "Welcome, Menu, Home. Listen also has a Home link.")),
        (
            "/search",
            (
                "Search",
                "Home, tap the field Search words and stories. Also Menu, Search, or More, Search.",
            ),
        ),
        ("/clip", ("Clip", "Home, the Clip tile. Also Menu, Clip, or More, Clip.")),
        (
            "/story/",
            (
                "A story",
                "Clip, Saved stories, tap a story. The example story also sits on Home's Stories tab.",
            ),
        ),
        (
            "/word/",
            (
                "A word page",
                "Home, Stories tab, scroll to Phrase of the day and tap it (the phrase changes every UAE day). Other word pages open only by their address, for example "
                + SITE
                + "/word/bisht.",
            ),
        ),
        (
            "/listen",
            (
                "Listen",
                "Welcome, Start listening. Also Home, the Listen tile, or the middle button of the floating pill.",
            ),
        ),
        (
            "/card/new",
            (
                "Voice card maker",
                "Home, Make a Voice card (under the big number) or the Voice card tile. Also Menu, Make a Voice card.",
            ),
        ),
        (
            "/card/example-heritage-2",
            (
                "Example Voice card",
                "No screen links to it. Type "
                + SITE
                + "/card/example-heritage-2 or scan its QR code.",
            ),
        ),
        (
            "/card/example-stall-dates",
            (
                "Example stall card",
                "No screen links to it. Type "
                + SITE
                + "/card/example-stall-dates or scan its QR code.",
            ),
        ),
        (
            "/cards/print",
            (
                "Stall poster to print",
                "The example stall card, its menu, Print the poster.",
            ),
        ),
        (
            "/passport",
            (
                "Word passport",
                "Home, the passport badge at the top or the Passport tile. Also Menu, Word passport.",
            ),
        ),
        ("/results", ("Results", "Menu, Results. Also More, Results.")),
        (
            "/more",
            (
                "More",
                "Home, the floating pill, the button with three dots. Also Menu, More.",
            ),
        ),
        (
            "/majlis/join",
            ("Join a Majlis", "Welcome, Join a Majlis. Also Menu, Join a Majlis."),
        ),
        (
            "/majlis/new",
            (
                "Start a Majlis",
                "Home, the Majlis tile, Start a Majlis. Also Menu, Start a Majlis.",
            ),
        ),
        (
            "/majlis/host/",
            ("Majlis host page", "Opens on the host's phone after Start the Majlis."),
        ),
        (
            "/stage/",
            ("Majlis big screen", "The host page, Open the big screen, on a laptop."),
        ),
        ("/majlis", ("Majlis", "Home, the Majlis tile.")),
    ]
)


def route_of(page):
    path = (page or "").replace(SITE, "") or "/"
    path = path.split("?")[0] if not path.startswith("/cards/print") else path
    for key, value in ROUTES.items():
        if key == "/" and path != "/":
            continue
        if key == "/majlis" and path != "/majlis":
            continue
        if path == key or path.startswith(key):
            return key, value
    return path, ("?", "?")


lines = []
add = lines.append
add("# Captures of the live Rawi app")
add("")
add(
    "Every screen in these files is a real capture of the live app at "
    + SITE
    + ", made on 18 and 19 December 2026 (UTC). Nothing inside a screen was changed, restyled, hidden or made up: no injected styles, no edited page, no made-up text. Text the app showed is kept exactly as it showed it in the JSON records, punctuation included."
)
add("")
add(
    "manifest.json lists every file with its page, language, what it shows, when it was made, how it was made, whether the speech model was reached, and, for motion, every tap and every caption line with its time. notes.json holds the methods, the choices and what the captures found in the live app. This file says where each page is and how a judge reaches it."
)
add("")
add("## Folders")
add("")
add(
    "- stills/en and stills/ar: PNG pictures, 1170 by 2532 (a 390 by 844 phone at 3 device pixels)."
)
add(
    "- motion: MP4 takes and one JSON each. H.264, 60 frames a second, yuv420p, no sound. Names end in -2x (780 by 1688) or -3x (1170 by 2532); the Majlis big screen is 1920 by 1080. Every take runs at the app's true speed; nothing is retimed or cut. Each JSON has the times of taps, lines, translations and sounds in seconds from the first frame."
)
add(
    "- audio: the sound files that play in takes (the example story, the stall card, a Mixat sample, and the files fed to the fake microphone), each with a JSON that says how to line it up with the pictures. Mixat audio is real speech from the Mixat test split, for playback only, licence CC BY-NC-SA 4.0. Never commit these files to the repository."
)
add("- poster: the Majlis room's printed poster (the A4 PDF and pictures of it).")
add(
    "- rehearsal-f-majlis: a rehearsal of the Majlis take with a stand-in room and stand-in speech on the capture machine. It is for building the edit only and never belongs in the film."
)
add("")
add("## Pages and how a judge reaches them")
add("")
add("| Page | Address | How to reach it in the app |")
add("| --- | --- | --- |")
seen = set()
for key, (name, how) in ROUTES.items():
    if key in seen:
        continue
    seen.add(key)
    address = key if (key == "/" or not key.endswith("/")) else key + "..."
    add(f"| {name} | {address} | {how} |")
add("")
add("## Motion takes")
add("")
add("| File | Ends on | Seconds | New pictures a second while moving | What it shows |")
add("| --- | --- | --- | --- | --- |")
for e in sorted(
    (e for e in m["entries"] if e["kind"] == "motion"), key=lambda e: e["id"]
):
    key, (name, _how) = route_of(e.get("page"))
    shows = " ".join(str(e.get("shows", "")).split())
    if len(shows) > 220:
        shows = shows[:217].rsplit(" ", 1)[0] + " ..."
    nfps = e.get("measured_new_frames_per_second")
    add(
        f"| {e['file'].split('/')[-1]} | {name} | {e.get('seconds')} | {nfps if nfps is not None else 'still'} | {shows} |"
    )
add("")
add("## Stills")
add("")
by_page = OrderedDict()
for e in m["entries"]:
    if e["kind"] != "still":
        continue
    key, (name, _how) = route_of(e.get("page"))
    by_page.setdefault(name, set()).add(e["file"].split("/")[-1])
for name, files in by_page.items():
    add(f"- {name}: " + ", ".join(sorted(files)))
add("")
add("## The Majlis room")
add("")
group = m["groups"][0] if m["groups"] else None
if group:
    room = group["room"]
    add(
        f"One live room, named {room['name']}, code {room['code']}, made on 19 December 2026 at 00:31 UTC with the real speech model. The host phone heard listen-mic-2.wav through the fake microphone; three reader phones joined by typing the code with real taps and read in English, Hindi and Urdu; the big screen was opened at the host page's own big screen address. Every line and its translation reached all five windows. Then the room was ended (the server said ended) and deleted (the server then answered 404 for it)."
    )
    add("")
    add(
        "The five files start on the same moment and have the same number of frames. motion/f-majlis.json holds the shared clock: for each window, when each line and its translation first showed, and when the microphone file started."
    )
add("")
add("## QR codes, read back from the pictures")
add("")
add(
    "- Example stall card (its QR face and its printed poster): "
    + SITE
    + "/card/example-stall-dates"
)
add("- Example Voice card (its QR face): " + SITE + "/card/example-heritage-2")
if group and group.get("poster"):
    add(
        "- Majlis room poster: "
        + group["poster"]["qr_holds"]
        + " (the room was deleted after filming, so this code no longer opens a room)"
    )
add("")
add("## Speech model wakes")
add("")
add(
    "Three wakes in all, as allowed: 18 December at 22:16 UTC (Listen and the card maker), 18 December at 23:54 UTC (the Listen retake), and 19 December from 00:28 UTC (the one Majlis room). In every other capture the speech service and OpenAI were never reached. No Voice card was published."
)
add("")
add("## Fonts, for the credits")
add("")
add(
    "- Albert Sans, the app's Latin text: the app's own file apps/web/app/fonts/AlbertSans-latin.woff2, SIL Open Font License 1.1 (licence text next to the file)."
)
add(
    "- Readex Pro, the app's Arabic text: the app's own file apps/web/app/fonts/ReadexPro-arabic.woff2, SIL Open Font License 1.1 (licence text next to the file)."
)
add(
    "- Noto Sans Devanagari, the Hindi text (the language buttons and the Hindi reader's translations): NotoSansDevanagari[wdth,wght].ttf from https://github.com/google/fonts (ofl/notosansdevanagari), SIL Open Font License 1.1, Copyright 2022 The Noto Project Authors."
)
add(
    "- Noto Nastaliq Urdu, the Urdu text (the language buttons and the Urdu reader's translations): NotoNastaliqUrdu[wght].ttf from https://github.com/google/fonts (ofl/notonastaliqurdu), SIL Open Font License 1.1, Copyright The Noto Project Authors."
)
add(
    "- DejaVu Sans Mono, the machine's fixed width font, draws the lines that name the models on a story page: DejaVuSansMono.ttf from the Debian package fonts-dejavu-core (https://dejavu-fonts.github.io/), Bitstream Vera licence with the DejaVu changes in the public domain."
)
add(
    "- Noto Naskh Arabic (NotoNaskhArabic[wght].ttf, google/fonts, OFL) was installed with the other two Noto fonts. The fonts check of the app's pages found none that draws with it; the Majlis room pages were not part of that check, and their Arabic lines look the same as in the app's Readex Pro elsewhere."
)
add("")
add(
    "The app names the two Noto fonts for Hindi and Urdu but does not ship them, so each device draws those scripts with its own fonts. On an iPhone they look slightly different from these captures."
)
add("")
add("## How the captures were made")
add("")
add(
    "- Stills: Playwright Chromium 158 as a phone, 390 by 844 CSS pixels at 3 device pixels, touch on, safe areas of 47 px at the top and 34 px at the bottom, locale en-US, time zone Asia/Dubai."
)
add(
    "- Motion: a real Chromium 158 window on a virtual display, read by ffmpeg (120 times a second for a single phone and the Majlis host, 60 for the readers and the big screen) and stamped by the machine's clock. Each new picture sits at its true time on the 60 fps timeline. Before each take the display is checked against a screenshot of the page."
)
add(
    "- Taps are real touch events; the app draws its own tap ring. The only mouse click is the big screen's own Full screen button."
)
add(
    "- Arabic is reached only through the app's own language switch. Arabic motion takes run in a fresh browser profile with the browser's own offer to translate the page turned off, because that offer is a bubble of the browser that would sit over the top of the page."
)
add(
    "- The machine has 4 cores and no graphics card. At 2x it shows about 55 to 59 new pictures a second on most screens; More and the big screen are heavier. Each JSON gives the measured number."
)
add(
    "- All 44 phone takes were scanned for the browser's link bar (the address of a link the mouse rests on, which a phone never shows) on 19 December at 00:55 UTC: none shows it."
)
add(
    "- In every log the speech service address is written https://[account]--... and the database address [project].supabase.co. No key, token or email address is in any file."
)
add(
    "- The shared project folder adds a signed content credentials record (C2PA) to media files. It is kept; it does not change the pictures."
)
add("")
text = "\n".join(lines) + "\n"
assert "\N{EM DASH}" not in text and "\N{EN DASH}" not in text
with open(f"{ROOT}/README.md", "w", encoding="utf-8") as out:
    out.write(text)
print("README written,", len(text), "characters,", text.count("\n"), "lines")
