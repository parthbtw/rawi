<p align="center">
  <a href="https://rawi-captions.vercel.app">
    <img src="docs/readme/hero.svg" width="100%" alt="Rawi, Al Dhafra’s voices, understood. The Rawi mark opens as a voice speaks, and an example story by a computer voice is captioned line by line in Arabic with English under each line, while the heritage words bisht, saloona and kanaad light up and are explained.">
  </a>
</p>

<p align="center">
  <a href="https://rawi-captions.vercel.app"><b>Open the live app</b></a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="https://drive.google.com/file/d/1JIr11Vf5We0AP1r6C4bIbojgkDXE0P0H/view?usp=sharing"><b>Watch the 4 minute film</b></a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="JUDGES.md"><b>Proof for judges</b></a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="docs/benchmark.md"><b>Full benchmark</b></a>
</p>

<div align="center">

| 11.9 | 22.6 | 181 of 191 |
| :---: | :---: | :---: |
| word errors in 100 words on the Mixat test set, against 16.0 before our training | on the Casablanca Emirati test set, against 30.7 before our training | heritage words written right on our synthetic heritage test, against 134 before our training |

</div>

# Rawi راوي

Rawi, the storyteller, captions Emirati Arabic speech, translates each line
and explains the Al Dhafra heritage words it hears. A speaker can keep their
story as a Voice card under their own name.

**Rawi is our own speech model.** We fine-tuned it on Emirati speech, chose
it by written rules and froze it, and it runs on our own speech service. On
two public test sets of real Emirati speech it has a lower word error rate
than every other model we tested, including the model it started from and
OpenAI's.
An installable web app is built around it, in English and Arabic.

It is Parth Kotak's solo entry for the TATWEER Hackathon, Track 2:
Community.

## Watch the film

<a href="https://drive.google.com/file/d/1JIr11Vf5We0AP1r6C4bIbojgkDXE0P0H/view?usp=sharing">
  <img src="docs/readme/film-teaser.webp" width="100%" alt="A silent preview of the Rawi launch film: the Rawi mark and name, live captions on a phone under the words Our own speech model, fine-tuned on Emirati Arabic, an example story with heritage words, an example stall card, a Majlis read in English, Hindi and Urdu, and the benchmark chart.">
</a>

<p align="center"><sub>A silent 16 second preview cut from the launch film. Click it for the full 4 minute film with sound, on Google Drive.</sub></p>

## The problem

Al Dhafra's stories, poems, markets and festivals are spoken in Emirati
Arabic, full of heritage words such as بشت (bisht), صالونة (saloona) and
كنعد (kanaad). General speech AI mishears that dialect. On two public test
sets of real Emirati speech, the best general model we tested still gets
about 16 and 31 words wrong in every 100, and OpenAI's gets about 18 and 37.
A wrong word in a caption is a wrong word in the translation, so a visitor,
a new resident or a young listener who reads along gets the wrong story.

<p align="center">
  <img src="docs/readme/problem.svg" width="100%" alt="One letter, another meaning. A chosen clip of real Emirati speech from the Mixat test set: OpenAI gpt-transcribe wrote صياع, translated as Loss, where the speaker said صياح, shouting. Rawi wrote صياح, translated as Shouting.">
</p>

## The solution

Rawi listens to Emirati Arabic and writes it down as it is spoken, phrase by
phrase, with a translation under every line. Heritage words light up, and a
tap explains what they mean and how they link to Al Dhafra.

| | What you do | What Rawi does |
| --- | --- | --- |
| **Listen** | Open it and speak, or hold the phone near a speaker. | Arabic captions phrase by phrase, with English under each line. |
| **Majlis** | Host a gathering from one phone or laptop. | Everyone in the room reads along on their own phone in English, Hindi or Urdu, or in Arabic only, with no app and no account. A big screen and a printed poster with a QR code bring people in. |
| **Voice card** | Record up to a minute about yourself or your stall. | A card with your own voice, its captions in Arabic and English, a pattern woven from the recording and a QR code. A stall card adds the business and an A4 poster for the stall. |
| **Word passport** | Listen to stories, live speech and cards. | Every heritage word heard on the phone is collected, with its meaning, its place in Al Dhafra and, where there is one, a time of year to visit. |

<p align="center">
  <img src="docs/readme/screens.webp" width="100%" alt="Six screens of the live app: Welcome; Listen with live Arabic captions and English under each line; an example story with the heritage word bisht lit up; an example stall card; a Majlis read in Hindi; and the Results screen with the benchmark.">
</p>
<p align="center"><sub>Real captures of the live app on a phone sized screen: Welcome, Listen with real Emirati speech from the Mixat test set, the example story (a computer voice), the example stall card (a made up stall), a Majlis in Hindi and the Results screen.</sub></p>

> [!IMPORTANT]
> **Rawi is our own model.** We fine-tuned it from Cohere Transcribe 2.0
> (Apache 2.0) on 2,552 clips of the Mixat train split (5.7 hours), 648
> clips of the Casablanca Emirati validation split (0.8 hours) and 432
> synthetic heritage clips, on a Colab GPU with the pipeline in
> [`ml/train`](ml/train). The winning checkpoint was picked on held out dev
> clips by the written rule in [`ml/train/SELECTION.md`](ml/train/SELECTION.md),
> with a pause gate and a heritage gate, and frozen on 13 December
> 2026. It was scored once on the two test sets as a go or no-go check. It
> runs on our own speech service, [`services/asr`](services/asr), on one L4
> GPU on Modal. The weights stay private because of the training data's
> licences.

## The proof

<p align="center">
  <img src="docs/readme/benchmark.svg" width="100%" alt="Benchmark. Word error rate, lower is better. Mixat test: Rawi 11.9, Cohere Transcribe 2.0 16.0, Cohere Transcribe 2.0 Nano 17.2, OpenAI gpt-transcribe 17.7, Cohere Transcribe Arabic 19.7, Whisper large-v3 25.2, Whisper large-v3-turbo 26.5. Casablanca Emirati test: Rawi 22.6, Cohere Transcribe 2.0 30.7, Cohere Transcribe Arabic 34.3, OpenAI gpt-transcribe 36.8, Cohere Transcribe 2.0 Nano 39.7, Whisper large-v3 61.6, Whisper large-v3-turbo 71.1. Heritage test: Rawi wrote 181 of 191 heritage words, Cohere Transcribe 2.0 134.">
</p>

Word error rate in percent, lower is better, on two public test sets of
real Emirati speech. Rawi was never trained, tuned or chosen on them.

| Test set | Rawi | Cohere Transcribe 2.0, unchanged | OpenAI gpt-transcribe | Whisper large-v3 |
| --- | --- | --- | --- | --- |
| Mixat test, 1,585 clips | **11.9** | 16.0 | 17.7 | 25.2 |
| Casablanca Emirati test, 813 clips | **22.6** | 30.7 | 36.8 | 61.6 |

- These are the numbers with a standalone "and" joined to the next word,
  the fair comparison that the rule for keeping Rawi used. Without that
  step Rawi scores 12.5 against 16.5 on Mixat and 24.1 against 37.3 on
  Casablanca.
- Cohere Transcribe 2.0 did best of the general models tested. Rawi is
  that model, fine-tuned on the Mixat train split, the Casablanca Emirati
  validation split and 432 synthetic heritage clips. The first two come
  from the same collections as the test sets, so the gain shown is on
  speech of the kind Rawi was trained on.
- On the heritage test set Rawi wrote 181 of 191 heritage words, against
  134 for the unchanged model. That set is synthetic speech from text to
  speech voices, not checked by a native speaker, and Rawi trained on other
  synthetic clips from the same service. It shows that Rawi learned to
  write these words, not that it hears them better from people.
- Where Rawi is weaker: against Mixat's second reference, which writes
  English words in Arabic letters, Rawi's character error rate is 9.2
  against 8.4, because Rawi writes most English words in Latin letters.

All of this, with every model, the rules and the known limits, is in
[docs/benchmark.md](docs/benchmark.md).

Real people used the app too. On Tuesday 15 December 2026 three testers who
speak Emirati Arabic used the live app on their own iPhones. They captioned
about 30 seconds of their own speech and tried a story, Listen, a Voice card
and the Word passport. All three got Arabic captions with English for their
own speech and said Rawi got most of it right. They also found problems,
such as a slow first caption, which were fixed on 18 December.

## Try Rawi in three minutes

Open **https://rawi-captions.vercel.app** on a phone. There is nothing to
install and no account. The app opens in the phone's language, English or
Arabic, and **Menu** at the top of the first screen leads to every screen
and switches the language.

1. **A story.** Tap **Menu**, then **Home**. Home opens on the stories. Tap
   the first one, **A wedding, lunch and the fish market**, then **Play**.
   The Arabic captions follow the voice, with English under each line. Tap
   an underlined word, such as البشت (bisht), to read its meaning and its
   link to Al Dhafra. This story is a computer voice. The four under
   **Real speech, from Mixat** are real Emirati speech, chosen where general
   speech models go wrong, so they are not a sample of typical accuracy.
   Stories play from saved captions and do not wake the speech model.
2. **Listen.** Go back to Home, tap **Listen**, then **Start listening**,
   and allow the microphone. Speak Emirati Arabic, or play a story on a
   second device next to the phone. Captions appear phrase by phrase, with
   English under each line. Tap **Stop** to end. If the speech model was
   asleep, the screen says **Waking the speech model** for about 20
   seconds before the first captions.
3. **A Voice card.** Open
   https://rawi-captions.vercel.app/card/example-heritage-2, an example card
   made with a computer voice. Tap **Play** to hear it with its captions,
   and **Show the QR code** to turn it over. To make your own, tap **Voice
   card** on Home, then **Start recording**. Speak for up to a minute and
   tap the stop button. Check the words, tap **Next**, add a first name and
   a place, and tap **I agree. Publish my card.** Anyone with the card's
   link can see and hear it, and you get a private link that deletes it.
4. **A stall card.** A stall card is a Voice card for a family business or
   a stall. Open https://rawi-captions.vercel.app/card/example-stall-dates,
   an example for a made up date stall with a computer voice. Tap the
   **More** button at the top, then **Print the poster** to see its A4
   poster with the QR code. To make one, choose **A card for my business
   or stall** before recording.
5. **A Majlis.** This needs a second screen. On a laptop, open
   https://rawi-captions.vercel.app/majlis/new and click **Start the
   Majlis**. On the phone, tap **Join a Majlis** on the first screen, pick
   **English** under **Read in**, and type the 6 digit code shown on the
   laptop, or tap **Scan a QR code**. On the laptop, click **Start
   listening** and speak: the phone shows each Arabic line with English
   under it. **Open the big screen** shows the room as a projector would.
   With a laptop only, open the join link from the host page in a second
   window.
6. **Results.** Tap **Menu**, then **Results**. It shows the benchmark
   above.

## How it works

<p align="center">
  <img src="docs/readme/how-it-works.svg" width="100%" alt="How Rawi works. 1. The phone records and cuts speech at pauses. 2. The speech service runs Rawi, our fine-tuned model, and writes the Arabic. 3. The app server translates each line. 4. The screen shows Arabic with a translation and explains heritage words. Voice cards are saved in Supabase; in a Majlis each line is translated once for every language and sent to every phone in the room.">
</p>

- **Speech model.** Cohere Transcribe 2.0, fine-tuned with the pipeline in
  `ml/train` and chosen on dev slices by the rule in
  `ml/train/SELECTION.md`. Training is over, and the model is frozen.
- **Speech service.** `services/asr`: Python and FastAPI on Modal.
  [docs/contract.md](docs/contract.md) is the agreement between it and the
  web app.
- **Web app.** `apps/web`: Next.js on Vercel, installable as an app.
  [apps/web/README.md](apps/web/README.md) lists its screens and settings.
- **Translation.** An OpenAI model, called only by the app's server. A
  Majlis line is translated once on the server for every language in use.
  The English on Listen and Clip may cost at most 1 US dollar a day in all,
  and one network at most 40 percent of that. Past it the Arabic captions
  carry on without English.
- **Database.** Supabase, for Majlis rooms, Voice cards and the day's
  English budget, with the migrations in `supabase`.
- **Glossary.** `packages/glossary`: 138 Al Dhafra heritage terms in 9
  groups, each with a link to its source, and the region's places and
  recurring events.
- **Design system.** `docs/design`: the tokens, the shared components, the
  motion and the logo, one stitch of a woven thread. Silence is a flat line,
  and a voice opens the diamond.

The judges' page, [JUDGES.md](JUDGES.md), has the data flow in detail, what
is new, what is live and what is sample data, and what Rawi costs to run.

## What it does

<details>
<summary><b>Every screen of the app</b></summary>
<br>

Live app: https://rawi-captions.vercel.app

| Screen | Address | What it does |
| --- | --- | --- |
| Welcome | `/` | The way in. |
| Home | `/home` | The heritage words, the saved stories and the Al Dhafra places, with their real numbers, your Voice cards, and the way to every other screen. The record button in the bar at the bottom records in place and takes the recording to the Voice card maker. |
| Phrase of the day | `/home` | On Home, under the lists: one heritage word a day, the same on every phone and new at midnight in the UAE, with its meaning and a link to its word page. **Add to my passport** puts it in the Word passport. On days when a saved computer voice story says the word, **Hear it** plays that line. |
| Story | `/story/[id]` | A saved story plays at once: Arabic captions, an English line under each, and the heritage words marked. It does not wake the speech model. |
| Clip | `/clip` | An upload of your own audio file, which the speech model captions, and then the saved stories. |
| Listen | `/listen` | Live captions from the phone's microphone, phrase by phrase, with English under each line. |
| Majlis | `/majlis` | One microphone and every phone. The host starts a room, people join with a 6 digit code or a QR code, and each phone reads along in English, Hindi or Urdu, or in Arabic only. The big screen for a projector is at `/stage/[roomId]`. A recorded clip can stand in for the microphone. |
| Majlis poster | `/majlis/host/[roomId]/poster` | **Print a poster** on the host page makes one A4 sheet for a wall or a table, in English and Arabic: "Scan to read along in your language", the QR code and the 6 digit code that join the room, and a title if the host types one. It prints well in black and white. A room's code works for 24 hours after it starts, and the poster says until when. |
| Voice card | `/card/new`, `/card/[id]` | Record up to 60 seconds, check the words, add a name, a place and, if you want, a WhatsApp number, agree and publish. The card plays the speaker's own voice, shows the story in Arabic and English and a pattern woven from the recording, and turns over to a QR code. `/cards/print` puts cards on an A4 sheet. |
| Stall card | `/card/new`, `/card/[id]`, `/cards/print` | A Voice card for a family business or stall. In the maker, pick **A card for my business or stall** and record, then add the business name, what it sells and the place. The card leads with them, plays the owner's voice with Arabic captions and English, and shows a WhatsApp button if the owner adds a number. On the phone that made it, **Print the poster** gives one A4 sheet in black and white with the QR code and "Scan to hear us in your language" in English and Arabic. |
| Word passport | `/passport` | Every heritage word heard on this phone, in the glossary's 9 groups, with its place and, where there is one, a time of year to visit. No account: the words stay on the phone. |
| Word | `/word/[id]` | One heritage word: how to say it, what it means, its link to Al Dhafra, its place and its source. |
| Search | `/search` | Words, stories and places, in Arabic or English. |
| More | `/more` | App language (English, or Arabic with the layout mirrored), the language of the line under each caption, and caption size. |
| Results | `/results` | The benchmark above. |

The speech model wakes only when someone opens Listen or the Voice card
maker, taps record on Home, hosts a Majlis or uploads a clip. Every other
screen uses saved captions.

</details>

## Layout

<details>
<summary><b>Where everything lives in this repository</b></summary>
<br>

| Path | What lives there |
| --- | --- |
| `apps/web` | The installable web app (Next.js, TypeScript, Tailwind). |
| `services/asr` | The speech service (Python, FastAPI, Modal). |
| `packages/glossary` | The Al Dhafra heritage glossary, its schema, and the places and events of the region. |
| `ml` | Colab notebooks, the scripts they launch, and the fine-tuning pipeline in `ml/train`. |
| `eval` | Arabic text normaliser and benchmark metrics. |
| `supabase` | Database migrations and their tests. |
| `docs` | The contract, plan, research log, benchmark, people test checklist and stage script. |
| `docs/design` | The design system. |
| `docs/readme` | The pictures and short clips on this page and in JUDGES.md. |
| `scripts` | Repo tooling, including the hygiene check that CI runs. |

Start with [CLAUDE.md](CLAUDE.md) for the project rules and commands, and
[docs/plan.md](docs/plan.md) for what was built in which round.

</details>

## Licence

The code and the docs written for Rawi are released under the MIT licence,
in [LICENSE](LICENSE).

The MIT licence does not cover the following. Each keeps its own terms.

- **The Rawi name and logo.** The licence gives no right to use the name
  Rawi or the Rawi logo, for example to name or promote other work, and the
  logo files are not licensed for reuse: everything in `docs/design/logo`,
  the app icons in `apps/web/public/icons`, and `apps/web/app/icon.svg`,
  `apps/web/app/apple-icon.png` and `apps/web/app/favicon.ico`.
- **The fine-tuned model weights.** They are not published and not covered.
  They stay in a private Hugging Face repository. Rawi was trained on
  Casablanca, whose licence (CC BY-NC-ND 4.0) does not allow sharing adapted
  material, and on Mixat, whose licence would bind any shared copy. The code
  that trains the model is in this repository and is covered. The base
  model, Cohere Transcribe 2.0, is licensed Apache 2.0.
- **The Mixat clips and the text made from them.** The clips of real speech
  in the app come from Mixat, a dataset of Emirati speech by
  Maryam Khalifa Al Ali and Hanan Aldarmaki (2024), licensed CC BY-NC-SA
  4.0: [Mixat on Hugging Face](https://huggingface.co/datasets/sqrk/mixat-tri),
  [project page](https://h-aldarmaki.github.io/mixat),
  [licence text](https://creativecommons.org/licenses/by-nc-sa/4.0/). The
  clips are kept in the app's sample store, never in git. The captions and
  English lines made from them keep the same licence, for non-commercial use
  only and with that credit: `apps/web/lib/translate/seed.json`,
  `apps/web/lib/stories/saved.json`, the caption files in
  `apps/web/lib/study`, and the short lines that tests quote from them.
- **The launch film and the pictures and clips in `docs/readme`.** Some of
  them show captions made from Mixat speech, so all of them are under the
  same licence, CC BY-NC-SA 4.0, with the same credit.
- **Casablanca.** Rawi also trained on the Emirati validation split of
  Casablanca (`UBC-NLP/Casablanca`). None of its audio or text is in this
  repository or in the app.
- **Fonts.** Albert Sans and Readex Pro, under the SIL Open Font License
  1.1, with their licence texts in `apps/web/app/fonts`. The drawings in
  `docs/readme` (the `.svg` files) draw their words with these two fonts.
- **QR codes.** `apps/web/lib/voicecard/qr.ts` is adapted from Project
  Nayuki's QR Code generator library, under the MIT licence, and keeps its
  notice.
- **Glossary sources.** `packages/glossary` quotes short passages from its
  sources, each with its link: the Abu Dhabi Media Office, Visit Abu Dhabi,
  UNESCO and Wikipedia. They keep their publishers' terms.
