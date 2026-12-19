# Credits: Rawi launch film

Everything in the film is listed here with its source and its licence.
Nothing was paid for, and nothing needed a new account or a key.

## Voices

| What is heard | Where | Source | Licence |
| --- | --- | --- | --- |
| A speaker of Emirati Arabic (clip `mixat-test-00994`) | 0:02 to 0:11 | Mixat dataset by Maryam Khalifa Al Ali and Hanan Aldarmaki | CC BY-NC-SA 4.0 |
| Two speakers of Emirati Arabic (clips `mixat-test-00565` and `mixat-test-00564`) | Scene 4, the live Listen take, and the Majlis room | Mixat dataset by Maryam Khalifa Al Ali and Hanan Aldarmaki | CC BY-NC-SA 4.0 |
| The example story's first line | Scene 5 | A computer voice from the app's own example story (Azure text to speech, `ar-AE-FatimaNeural` and `ar-AE-HamdanNeural`, as the app says on the card's page) | Part of the app; the film labels it "Computer voice" |
| The example stall owner's first line | Scene 6, at 1:42 and on the visitor's phone from 2:00 | A computer voice from the app's own example stall card (Chatterbox multilingual, an open text to speech model under the MIT licence, with its built-in voice, as the app says on the card's page) | Part of the app; the film labels it "Computer voice" |

Mixat: https://huggingface.co/datasets/sqrk/mixat-tri (project page
https://h-aldarmaki.github.io/mixat). Licence text:
https://creativecommons.org/licenses/by-nc-sa/4.0/

The Mixat clips are chosen examples. The film says so on screen: they do
not show typical accuracy. The clips are cut to length and made louder, and
nothing else about them is changed. Because the film holds this speech, the
film as a whole is shared under the same licence, CC BY-NC-SA 4.0: free to
share and adapt with credit, never for commercial use.

## Music and designed sounds

Original, written for this film and computed from sine waves and noise by
the scripts in `film/sound`. No samples, loops, libraries or recordings.
The full list is in `film/sound/CREDITS-sound.md`.

## Type

| Font | Used for | Source | Licence |
| --- | --- | --- | --- |
| Albert Sans | English and numbers | The app's own font files (`apps/web`), from Google Fonts | SIL Open Font License 1.1 |
| Readex Pro | Arabic: the name, the captions, the heritage words | The app's own font files (`apps/web`), from Google Fonts | SIL Open Font License 1.1 |
| Noto Sans Devanagari, Noto Nastaliq Urdu | Hindi and Urdu on the Majlis phones (2:18 to 2:40), as the capture browser drew them | google/fonts (`ofl/notosansdevanagari`, `ofl/notonastaliqurdu`). The app names these fonts but does not ship them | SIL Open Font License 1.1 |
| DejaVu Sans Mono | the lines that name the models on a story page | the capture machine's fixed width font (fonts-dejavu-core) | Bitstream Vera licence, DejaVu changes in the public domain |

Hindi and Urdu appear only inside captures of the live app.

## Pictures

- Every app screen is a capture of https://rawi-captions.vercel.app, or a
  cut from such a capture. `LIVE-CAPTURES.md` lists each one with its page.
- The mark, the grounds, the grain, the fine grid and the woven pattern come
  from the project's own design system (`docs/design`). The woven pattern is
  inspired by Al Sadu. It is not real Sadu weaving.
- The room of lights in the Majlis scene is a drawing made for this film.
- The film shows no people, no stock pictures and no logos of others.

## Numbers

Every number in the film is from `docs/benchmark.md`: words wrong on the
Mixat test set (Rawi 11.9, the same model before our training 16.0, OpenAI
gpt-transcribe 17.7) and on the Casablanca Emirati test set (22.6, 30.7,
36.8). Rawi was never trained on these test sets.

## Tools

| Tool | Used for | Licence |
| --- | --- | --- |
| Remotion 4 | The film's timeline and pictures | Remotion licence (free for individuals and small teams) |
| ffmpeg 6.1 | Encoding, joining, measuring | GPL in this build |
| Chromium with Playwright | Captures of the live app | BSD style, Apache 2.0 |
| Python with NumPy | The sound mix and the checks | PSF, BSD 3-Clause |
