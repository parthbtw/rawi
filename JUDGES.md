# Rawi: the proof for judges

Everything on this page can be checked in the live app or in this
repository. Each claim links to where you can see it.

| To see | Go to |
| --- | --- |
| **Live app** | https://rawi-captions.vercel.app (open it on a phone; no install, no account) |
| **Launch film** | [4 minutes, with sound, on Google Drive](https://drive.google.com/file/d/1JIr11Vf5We0AP1r6C4bIbojgkDXE0P0H/view?usp=sharing) |
| **Benchmark** | [docs/benchmark.md](docs/benchmark.md), and the Results screen in the app (**Menu**, **Results**) |
| **Try it in three minutes** | [The steps in the README](README.md#try-rawi-in-three-minutes) |
| **Track** | TATWEER Hackathon, Track 2: Community. Parth Kotak's solo entry. |

**In one paragraph.** Rawi captions Emirati Arabic speech as it is spoken,
translates each line and explains the Al Dhafra heritage words it hears. Its
speech model is our own: Cohere Transcribe 2.0 fine-tuned on Emirati speech.
On two public test sets of real Emirati speech it has the lowest word error
rate of every model we tested: 11.9 against 16.0 for the model before our
training and 17.7 for OpenAI gpt-transcribe on the Mixat test set, and 22.6
against 30.7 and 36.8 on the Casablanca Emirati test set. Around the model
there is an installable web app with live captions (Listen), shared rooms
where every phone reads along in English, Hindi or Urdu (Majlis), Voice
cards that keep a story in the speaker's own voice, stall cards with a
poster for family businesses, and a Word passport of heritage words.

**Contents:**
[Hardware](#hardware-the-system-working) ·
[How it works](#how-it-works) ·
[Technical notes](#technical-notes) ·
[Novelty](#novelty) ·
[What is real](#what-is-real) ·
[Problem and fit](#problem-and-fit) ·
[Feasibility and impact](#feasibility-and-impact)

## Hardware: the system working

Rawi needs no special hardware. It runs in a phone's web browser, on a
laptop or a television for a Majlis big screen, and on one cloud GPU for
the speech model (an NVIDIA L4 on Modal) that sleeps when nobody uses it.

The pictures and clips below are screen captures of the live app at
https://rawi-captions.vercel.app, made on 18 and 19 December 2026 in a
Chromium browser sized as a 390 by 844 phone. Nothing inside a screen was
changed and nothing was sped up. Each clip is one unbroken stretch of a
longer take. For the live takes a recording was fed in as the microphone:
clips of real Emirati speech from the Mixat test set. On 15 December 2026
three testers used the live app on their own iPhones (see
[What is real](#what-is-real)); there are no photos from that test.

### The launch film

<a href="https://drive.google.com/file/d/1JIr11Vf5We0AP1r6C4bIbojgkDXE0P0H/view?usp=sharing">
  <img src="docs/readme/film-teaser.webp" width="100%" alt="A silent preview of the Rawi launch film, linking to the full film.">
</a>

A silent 16 second preview. Click it for the whole 4 minute film with sound.
Every app screen in the film is a capture of the live app, and the Listen
scene is one take, not sped up. The voices are real Emirati speech from the
Mixat test set, chosen examples rather than typical accuracy, or the
computer voices of the app's example story and example stall card. The
example stall is not a real business. The finger touches, the chart, the end
card and the room of lights in the Majlis scene are drawn by the film. The
Majlis room in the film was a real live room, ended and deleted after
filming.

### Live captions on a phone

<table>
<tr>
<td width="34%"><img src="docs/readme/live-listen.webp" width="100%" alt="The Listen screen of the live app: Start listening is tapped, and Arabic captions with English under each line appear phrase by phrase."></td>
<td>

**Listen, one real take, 10 seconds.** **Start listening** is tapped, real
Emirati speech from the Mixat test set plays into the microphone, and the
speech model writes each phrase in Arabic, with English under each line.
The model was already awake, so the first caption came about 4 seconds
after the tap. From asleep it takes about 20 seconds. The English came at
once because the app's server remembered these sentences from an earlier
take of the same clip; a sentence it has not seen waits a few seconds for
its English. The captions and the English are the app's own output, not
edited.

</td>
</tr>
</table>

### A Majlis on the big screen

<img src="docs/readme/live-majlis-stage.webp" width="100%" alt="The big screen of a live Majlis room at 1920 by 1080: the QR code and the room's code, a light for each phone that joined, and each line in Arabic with English under it.">

**One room, many phones, 13 seconds of a real take.** The room's big screen
at 1920 by 1080 shows the QR code and the 6 digit code that join the room,
a light for each phone that joined, and each line in Arabic with English
under it. The phones in the same room read Hindi and Urdu at the same time.
The room was ended and deleted after filming, so its code no longer works.
To see a room yourself, follow step 5 of
[Try it in three minutes](README.md#try-rawi-in-three-minutes).

### Screens of the live app

<img src="docs/readme/screens.webp" width="100%" alt="Six screens of the live app: Welcome, Listen with live captions, an example story with the heritage word bisht lit up, an example stall card, a Majlis read in Hindi, and the Results screen.">

Welcome; Listen with real Emirati speech from the Mixat test set; the
example story (a computer voice) with البشت (bisht) lit up; the example
stall card (a made up stall, computer voice); a Majlis phone reading in
Hindi; and the Results screen with the benchmark.

## How it works

<img src="docs/readme/how-it-works.svg" width="100%" alt="How Rawi works: the phone records and cuts speech at pauses, the speech service runs Rawi and writes the Arabic, the app server translates each line, and the screen shows Arabic with a translation and explains heritage words. Voice cards are saved in Supabase; in a Majlis each line is translated once for every language and sent to every phone in the room.">

### How the data flows

```mermaid
flowchart TB
  Phone["<b>Phone browser</b><br/>records at 16 kHz and cuts at pauses<br/>apps/web/lib/live"] -- "POST /transcribe<br/>one phrase of audio" --> ASR["<b>Speech service on Modal</b><br/>Rawi on one L4 GPU<br/>services/asr"]
  ASR -- "Arabic with times" --> Lines["<b>Arabic caption lines</b><br/>heritage words found<br/>apps/web/lib/glossary"]
  Lines -- "text only" --> API["<b>App server on Vercel</b><br/>apps/web/app/api"]
  API <-- "lines to translate" --> OAI["<b>OpenAI model</b>"]
  Lines --> Screen["<b>On the phone</b><br/>Arabic, English under it,<br/>heritage words explained"]
  API -- "English" --> Screen
  API <-- "rooms, lines, cards,<br/>day budgets" --> DB[("<b>Supabase</b><br/>Postgres, Storage, Realtime")]
  DB -- "Realtime, with polling<br/>as a fallback" --> Readers["<b>Every phone in a Majlis room</b><br/>English, Hindi, Urdu or Arabic only,<br/>and the big screen"]
  Phone -. "Voice card recording,<br/>straight to Storage" .-> DB
```

1. **Listen.** The browser records the microphone with Web Audio and brings
   it to 16 kHz. It cuts the speech at the speaker's pauses. A phrase that
   runs 12 seconds without a pause is cut at its quietest moment; the two
   pieces share a second of audio on each side of that cut, and a word
   heard in both is kept once. The first phrase is cut sooner, at most
   after 5 seconds, so the first caption shows quickly. Each phrase goes to the speech service as a WAV file, at most
   two at a time, in order, with retries. A line never changes after it is
   shown. ([apps/web/lib/live](apps/web/lib/live/README.md))
2. **The speech model.** `POST /transcribe` takes a clip and answers with
   Arabic segments and their times. The contract between the app and the
   service is [docs/contract.md](docs/contract.md). The service runs the
   frozen Rawi model on one L4 GPU on Modal, sleeps after 5 idle minutes and
   never runs more than 2 containers. ([services/asr](services/asr/README.md))
3. **Translation.** The app's server sends the Arabic text, never audio, to
   an OpenAI model and returns English. Spending is capped: 1 US dollar a day
   for Listen and Clip, and one internet address may use at most 40 percent
   of it.
   Past the cap the Arabic captions carry on without English.
   ([apps/web/README.md](apps/web/README.md))
4. **Heritage words.** The browser matches each caption against the 138
   terms of the glossary, with their spelling variants, and marks them. A
   tap opens the word: what it means, its link to Al Dhafra, its place and
   its source. Every word heard goes into the Word passport, which stays on
   the phone. ([packages/glossary](packages/glossary))
5. **Majlis.** The host's page captions the speaker and sends each finished
   line to the server. The server finds the languages in use, translates the
   line into all of them in one OpenAI call, stores it and broadcasts it on
   the room's private Supabase Realtime topic. A phone whose live connection
   drops polls every 2 seconds until it is back. Readers join with a 6 digit
   code or a QR code, with no app and no account.
   ([apps/web/lib/majlis](apps/web/lib/majlis/README.md))
6. **Voice cards.** The maker records up to 60 seconds and captions it. On
   publish, the browser uploads the WAV straight to Supabase Storage with a
   signed link, so audio never passes through the app server. The card plays
   the speaker's voice with its captions in Arabic and English, a pattern
   woven from the recording and a QR code, and the owner gets a private link
   that deletes it. ([apps/web/lib/voicecard](apps/web/lib/voicecard/README.md))

### How the data is structured

| Store | What it holds |
| --- | --- |
| `voice_cards` (Supabase) | One row per card: status, consent and its time, the speaker's name and place, an optional WhatsApp number, the model, the caption lines with times and English, the heritage terms, the audio path in Storage, the duration, the woven pattern, and for a stall card its kind and what it offers. The owner's delete token is kept only as a hash. |
| `majlis_rooms`, `majlis_lines`, `majlis_readers`, `majlis_questions` (Supabase) | A room with its 6 digit code, title, host token hash, status, the languages of its big screen, when its code expires and its spending cap; each line with its Arabic, its translations by language, its heritage terms and times; each reading phone with its language and when it was last seen; a reader's question, shown to the room only once the host approves it. |
| `majlis_days`, `majlis_translation_cache` (Supabase) | The day's Majlis spending and rooms started, and the translations of a clip's lines made before it plays into a room. |
| `translate_days`, `translate_address_days` (Supabase) | The day's spending on English for Listen and Clip, in all and per internet address. The address is kept only as a keyed hash, never as the address. |
| `packages/glossary/glossary.json` | 138 Al Dhafra heritage terms in 9 groups: the Arabic term, spelling variants, transliteration, an English explanation, its link to Al Dhafra, its place and events, and the source page that supports it. `events.json` holds the region's places and recurring events. |
| `apps/web/lib/stories/saved.json` | The saved stories: Arabic caption lines with times and their English, written by the fine-tuned model on 13 December 2026, so stories play without waking the model. Heritage words are found as a story plays. |
| The phone's own storage | The Word passport, the app language and caption settings, and the cards this phone made. No account. |

The SQL is in [supabase/migrations](supabase/migrations). The access rules
let a phone read only what its room or card allows.

## Technical notes

### The code

| Path | What it does |
| --- | --- |
| [`apps/web`](apps/web) | The installable web app: Next.js 16.5 (App Router), TypeScript, Tailwind, a service worker for offline. English and Arabic, with the Arabic layout mirrored. |
| [`apps/web/lib/live`](apps/web/lib/live) | The live captions engine: recording, cutting at pauses, merging, sending, and the timing of each line. |
| [`apps/web/lib/majlis`](apps/web/lib/majlis) | Majlis rooms: routes, limits and spending caps, Realtime, polling and catch up. |
| [`apps/web/lib/voicecard`](apps/web/lib/voicecard) | Voice cards and stall cards: recording, consent, upload, the woven pattern, the QR code and the A4 sheets. |
| [`apps/web/lib/glossary`](apps/web/lib/glossary), [`apps/web/lib/passport`](apps/web/lib/passport) | Finding heritage words in captions, and the Word passport. |
| [`services/asr`](services/asr) | The speech service: Python, FastAPI, deployed on Modal. A stub mode gives fixed fake captions for tests and local runs. |
| [`ml/train`](ml/train) | The fine-tuning pipeline and the written selection rule, [`SELECTION.md`](ml/train/SELECTION.md). |
| [`ml/scripts`](ml/scripts), [`ml/notebooks`](ml/notebooks) | The bake-off of general models, the synthetic heritage sets and the scoring, run from Colab notebooks. |
| [`eval`](eval) | The `rawi_eval` package: the Arabic text normaliser and the metrics (WER, CER, heritage term accuracy), with tests. |
| [`packages/glossary`](packages/glossary) | The glossary, its JSON schema and its tests. |
| [`supabase`](supabase) | Database migrations and their tests. |
| [`docs/design`](docs/design) | The design system: tokens, components, motion and the logo. |

### Run it yourself

You need Node 22 or later with pnpm 10, and Python with
[uv](https://docs.astral.sh/uv/).

```bash
# 1. The speech service in stub mode: fake Arabic captions, no GPU needed
cd services/asr
RAWI_ALLOWED_ORIGINS=http://localhost:3000 uv run uvicorn --factory rawi_asr.app:create_app --port 8000

# 2. In a second terminal, the web app, pointed at that service
pnpm install
NEXT_PUBLIC_ASR_URL=http://localhost:8000 pnpm dev   # http://localhost:3000
```

Without `OPENAI_API_KEY` the captions still work and the English lines are
missing. Without the Supabase settings the Majlis and Voice card routes
answer 503 and everything else works. Every setting is listed in
[apps/web/README.md](apps/web/README.md). The real model needs a GPU and its
private weights, so a local run uses the stub; the live app uses the real
model.

### Tests

From the repository root:

```bash
pnpm lint && pnpm typecheck && pnpm test      # the web app
(cd eval && uv run pytest)                     # metrics and normaliser
(cd packages/glossary && uv run pytest)        # the glossary and its sources
(cd services/asr && uv run pytest)             # the speech service
(cd ml/train && uv run pytest)                 # the training pipeline
python3 scripts/check_hygiene.py --all         # repository rules
```

CI runs these on every pull request, with the bake-off tests, a build of
the web app and a browser test of the Clip screen against the stub
([.github/workflows/ci.yml](.github/workflows/ci.yml)). No test calls the
live speech service or OpenAI: tests use the stub and stand-in servers.

## Novelty

What is new is not any single screen. It is an Emirati dialect speech model
of our own, and the way it is used: captions that explain Al Dhafra's
heritage words, rooms where one Emirati voice reaches every language in the
audience, and cards that keep a speaker's own voice. Where each part is, so
you can check it:

1. **Our own Emirati speech model, with the proof done carefully.** We
   fine-tuned Cohere Transcribe 2.0 on Emirati speech. The checkpoint was
   chosen on held out dev clips only, by a written rule with two gates: a
   pause gate (on 12 clips with no speech a candidate writes at most 3
   words, and on speech that follows a long wait, quiet or loud, it does no
   worse than the unchanged model) and a heritage gate (it writes at least
   as many heritage words as the unchanged model). Every change to the rule
   is dated. The heritage gate was added after five runs had been compared,
   and [docs/benchmark.md](docs/benchmark.md) says plainly what that
   changed. The frozen model was scored on the two test sets once, as a go
   or no-go check, and the result was a go on both. See
   [ml/train/SELECTION.md](ml/train/SELECTION.md),
   [docs/benchmark.md](docs/benchmark.md) and **Menu**, **Results** in the
   app.
2. **Teaching the model heritage words with synthetic speech.** The test
   sets hold almost no heritage terms (6 on Mixat, 19 on Casablanca), so we
   wrote heritage sentences, voiced them with text to speech, and trained on
   432 of those clips. On a separate synthetic heritage test of 156
   sentences, Rawi wrote 181 of 191 heritage words, against 134 before our
   training. See [ml/heritage](ml/heritage) and
   [ml/scripts](ml/scripts).
3. **Heritage words inside the captions.** A glossary of 138 Al Dhafra
   heritage terms, each linked to the source page that supports it, is
   matched in every caption line. Words light up as they are heard, open to
   a word page with their place and festivals, and are collected in a Word
   passport, with a phrase of the day on Home. In the app: any story, then
   tap an underlined word. Code: [packages/glossary](packages/glossary),
   [apps/web/lib/glossary](apps/web/lib/glossary).
4. **Live captions from a model that does not stream.** The browser cuts
   speech at the speaker's pauses, joins words across a forced cut once,
   and shows a line only when it is final, so captions never jump or
   rewrite. In the app: **Listen**. Code:
   [apps/web/lib/live](apps/web/lib/live/README.md).
5. **A Majlis: one Emirati voice, every language in the room.** A host
   starts a room, and any phone joins with a code or a QR and reads along
   in English, Hindi or Urdu, or in Arabic only. Each line is translated
   once per language in use, so the cost does not grow with the number of
   phones. In load tests on a local copy of the stack, with a stand-in for
   OpenAI, one host reached 100 phones and every line arrived on every
   phone (3,000 of 3,000), also in runs where the live connection was
   stopped and phones caught up by polling. Those tests did not cover the
   hosted database, real OpenAI calls or phones on a hall's Wi-Fi. In the
   app: **Join a Majlis**, or start one at `/majlis/new`. Code:
   [apps/web/lib/majlis](apps/web/lib/majlis/README.md).
6. **Voice cards and stall cards.** A speaker keeps a story in their own
   voice, under their own name, captioned and translated, with a pattern
   woven from the recording and a delete link only they hold. A stall card
   does the same for a family business and prints an A4 poster: "Scan to
   hear us in your language". In the app:
   https://rawi-captions.vercel.app/card/example-stall-dates. Code:
   [apps/web/lib/voicecard](apps/web/lib/voicecard/README.md).

**What already exists, and what Rawi adds.**

| Already exists | What Rawi adds |
| --- | --- |
| General speech AI that writes Arabic, such as OpenAI gpt-transcribe, Whisper and Cohere Transcribe. | A model fine-tuned on Emirati speech that has a lower word error rate than all six general models we tested, on both test sets. We measured the general models ourselves: [docs/benchmark.md](docs/benchmark.md). |
| Live captions and translation in phones and meeting apps. | Captions of Emirati dialect by that model, with Al Dhafra heritage words found and explained in every line, and shared rooms that any phone joins by code or QR, with no app and no account. |
| Heritage glossaries and websites. | The glossary lives inside the captions: words are explained the moment they are heard, and collected in a Word passport. |
| Business cards and QR menus. | A card that speaks in the owner's own voice, captioned in Arabic with English, with a printable poster for the stall. |

## What is real

| Part | Live or sample | What to know |
| --- | --- | --- |
| The speech model | **Live.** | The frozen fine-tuned model runs on Modal for Listen, Clip, the Voice card maker and Majlis hosts. After a quiet spell it takes about 20 seconds to wake. |
| Listen, Clip and the Voice card maker | **Live.** | Real captions from the real model and real English from OpenAI, within the daily caps. |
| Majlis | **Live.** | Real rooms, real translations, real Realtime messages. Rooms have spending caps of 0.50 US dollars a room and 0.75 a day. |
| Voice cards | **Live.** | Cards you publish are real and stored in Supabase until their owner deletes them. |
| The example Voice card and the example stall card | **Sample.** | `/card/example-heritage-2` and `/card/example-stall-dates` are computer voices. The first card's captions are the fine-tuned model's own, saved on 13 December 2026. The date stall is made up, not a real business: its captions are the script the computer voice read, with English written by hand. |
| The stories on Home | **Saved captions.** | They play from captions the fine-tuned model wrote on 13 December 2026 and do not call the model. The first story is a computer voice. The four under **Real speech, from Mixat** are real Emirati speech, chosen where general models go wrong, so they are not a sample of typical accuracy. |
| The glossary, word pages, Word passport and phrase of the day | **Real data.** | 138 terms, each with the source page that supports it. 131 are marked checked against that source and 7 are still marked for review. The Arabic explanations are machine translated from the English and not yet checked by a native speaker, as the app says. The passport is saved on the phone, with no account. |
| The benchmark and the Results screen | **Real measurements.** | Scored from saved transcripts with the code in `eval` and `ml/scripts`. The test sets were never used to train, tune or pick a checkpoint. The base model, Cohere Transcribe 2.0, was picked after its bake-off scores on them were seen, as docs/benchmark.md says. The heritage test set is synthetic speech from computer voices, not checked by a native speaker. |
| The people test | **Real.** | On Tuesday 15 December 2026 three testers who speak Emirati Arabic used the live app on their own iPhones. They captioned about 30 seconds of their own speech and tried a story, Listen, a Voice card and the Word passport. All three got Arabic captions with English for their own speech and said Rawi got most of it right. They also found problems, such as a slow first caption, which were fixed on 18 December. |
| The launch film | **Real captures, with drawn parts.** | Every app screen is a capture of the live app, with real speech from the Mixat test set fed in as the microphone. The finger touches, the chart, the end card and the room of lights are drawn by the film. The Majlis room was real and was ended and deleted after filming. |
| The pictures on the README | **Drawings, labelled.** | The top picture is a drawing in the app's style of the example story (a computer voice). The one letter picture shows real saved captions of one chosen Mixat clip, not typical accuracy. The charts use the numbers in docs/benchmark.md. |

Known limits, also on the Results screen and in
[docs/benchmark.md](docs/benchmark.md):

- The gain is measured on speech of the kind Rawi was trained on: the Mixat
  and Casablanca collections. How large it is on other Emirati speech is
  not measured.
- Speech no louder than the room's noise, and a very faint sentence right
  before a loud one, can be missed.
- Rawi writes most English words in Latin letters, so against Mixat's
  second reference, which writes them in Arabic letters, its character
  error rate is higher: 9.2 against 8.4.
- The first caption after a quiet spell waits about 20 seconds while the
  model wakes.

## Problem and fit

**The problem.** Al Dhafra, the western region of the emirate of Abu Dhabi,
keeps its heritage in spoken Emirati Arabic: in stories and poems, in the
majlis, at its markets and at festivals such as the Al Dhafra Festival in
Madinat Zayed and the Liwa Date Festival. That speech is full of words
general tools do not know, and many visitors and residents who hear it do
not speak the dialect. General speech AI mishears it. On two public test sets of real
Emirati speech the best general model we tested gets 16.0 and 30.7 words
wrong in every 100, and OpenAI gpt-transcribe 17.7 and 36.8. A wrong word
in the caption becomes a wrong word in the translation.

**The users.**

- **Visitors and residents** who do not speak Emirati Arabic, at a
  festival, a talk or a market stall: they read along in English, Hindi or
  Urdu.
- **Hosts of a majlis, a talk or a heritage event**, who want everyone in
  the room to follow one speaker: one phone or laptop and a printed poster.
- **Family businesses and stall holders**, who get a card that speaks for
  them in their own voice, and an A4 poster for the stall.
- **Emirati speakers and storytellers**, who can keep a story in their own
  voice under their own name, and delete it when they want.
- **Young people and newcomers learning the heritage**, who collect
  heritage words in a Word passport, with a phrase of the day.

**Fit with Track 2, Community.** Rawi connects people in Al Dhafra across
languages without asking anyone to change how they speak. The speaker
speaks Emirati Arabic, and the room understands. It is free to use, needs no
account and no install, works in English and Arabic, and keeps each
speaker's voice under their own name.

## Feasibility and impact

**Who runs it.** Today Parth runs Rawi alone, on managed services, with no
servers to look after: Vercel for the web app, Modal for the speech model,
Supabase for rooms and cards, and OpenAI for translation. Everything is
deployed from this repository. A festival team or a heritage centre could
run its own copy from the same code, with its own accounts and caps.

**What it costs**, from the price lists and the caps in the code:

| Part | Cost |
| --- | --- |
| Speech model, asleep | 0 US dollars an hour. It sleeps 5 minutes after the last request. |
| Speech model, warm | About 0.90 US dollars an hour for one L4 GPU container, at most 2 containers, so at most about 1.80 an hour however many people use it. One clip after a quiet spell costs about 8 cents in all. Modal's Starter plan includes 30 US dollars of credits a month. |
| English on Listen and Clip | About 0.000038 US dollars a line. Capped at 1 US dollar a day, about 26,000 lines, and one network at 40 percent of that. |
| A Majlis | Each line is translated once per language in use, whatever the number of phones. Capped at 0.50 US dollars a room and 0.75 a day. |
| Web app and database | Vercel's Hobby plan and Supabase's free plan. |

Kept warm for a whole 12 hour day, for example during an event, the speech
model costs about 11 US dollars (12 hours at about 0.90).

**Who benefits.**

- People who do not speak Emirati Arabic can follow a speaker in their own
  language, in the same room, on their own phone.
- Emirati speakers are understood as they speak, and keep their stories in
  their own voices.
- Family businesses can speak to every visitor at their stall, in their
  own voice.
- Al Dhafra's heritage words travel with the speech, explained, instead of
  being lost in translation.

**What would make it better.** A native speaker's check of the heritage
sentences and interface text, more real Emirati speech from Al Dhafra
itself, and a short wake time with a container kept warm during events.
