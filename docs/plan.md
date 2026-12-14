# Plan

Updated on Monday 14 December 2026, during round 3.

## Gates

| Date | Gate | Pass means |
| --- | --- | --- |
| Tuesday 15 December 2026, 23:59 | Milestone 3: working core | The core works end to end and has been tested with at least 2 real people. |
| Saturday 19 December 2026, 23:59 | Final submission | The entry is submitted to the TATWEER Hackathon, Track 2: Community. Parth submits by 18:00. |

Judging is on 21 to 23 December 2026. If Rawi reaches the top 10, Parth
presents it in person in Liwa on Saturday 26 December 2026, in a public hall
with local people and up to 30 family business stalls. The stage script is
`docs/demo-script.md`.

## How work is organised

- One thread per area: `services/asr`, `ml` and `eval`,
  `packages/glossary`. In round 3 several threads work in `apps/web` at the
  same time, each in its own folders. Only the design thread changes the
  shared components, the design tokens, the global styles and the interface
  text.
- One review thread reviews every PR before Parth merges. It checks
  correctness, the contract, the rules in `CLAUDE.md` and whether the tests
  really test the thing. It does not write features.
- Only Parth merges. A merge to main publishes
  https://rawi-captions.vercel.app at once.

## Round 1 (10 December 2026): foundation, done

### Step 1: foundation (one PR)

- Repo layout and placeholder web routes.
- `CLAUDE.md` and the docs in this folder.
- `docs/contract.md`, the agreement between the web app and the speech
  service.
- CI on every PR.
- The `eval` package: Arabic normaliser, WER, CER and heritage term accuracy.

### Step 2: three threads (start once the foundation PR is merged)

| Thread | Area | Done means |
| --- | --- | --- |
| A: glossary | `packages/glossary` | About 150 verified Al Dhafra heritage terms, schema validation passing in CI, and a short report of how many are verified and which need Parth's review. |
| B: bake-off notebook | `ml` | A Colab notebook that scores the candidate models, unchanged, on the Mixat test split and the Casablanca Emirati test split with the `eval` package. It runs top to bottom on a small sample, and Parth has numbered steps to run it on Colab. |
| C: speech service stub | `services/asr` | A Modal app with FastAPI that implements `docs/contract.md` with fixed fake captions, tests for both endpoints, and a deploy workflow. After Parth adds the secrets and merges, a live URL and a curl command that proves it answers. |

## Round 2 (11 to 13 December 2026): the model and the clip page, done

- The bake-off scored six general speech models, unchanged, on the Mixat
  and Casablanca Emirati test sets. Cohere Transcribe 2.0 did best and
  became version 0 of the live speech service.
- Cohere Transcribe 2.0 was fine-tuned on the Mixat train split, the
  Casablanca Emirati validation split and synthetic heritage clips, with
  the pipeline in `ml/train`. The winner was chosen on dev slices by the
  rule in `ml/train/SELECTION.md` and frozen on 13 December 2026.
- The rule for keeping it was fixed before any test scoring. The one final
  test scoring, on 13 December 2026, was a go: its word error rate is lower
  than version 0's on both test sets. The numbers are in
  `docs/benchmark.md`.
- The live speech service runs the fine-tuned model since 13 December 2026.
- The clip page, `/clip`, captions an uploaded clip or a sample clip, with
  an English line under each caption and tappable heritage terms. The
  people test of Milestone 3 uses it, with `docs/people-test-checklist.md`.

## Round 3 (from 13 December 2026): design, live captions, three features and the finish

Parth's decisions for this round:

- The app gets a new design, its own logo and a design system. The design
  system lives in `docs/design`, and every screen follows it.
- The app has many moving parts, each tied to something real, with one
  shared set of motion tokens.
- Three new features: Majlis, Voice card and Word passport.
- Training is over. The speech model and the live speech service stay
  frozen.

| Part | What | Thread |
| --- | --- | --- |
| 1. Logo | The Rawi mark: one stitch of a woven thread. Silence is a flat line, and a voice opens the diamond. It is also the voice meter and the loading state. | Design |
| 2. Design system | Tokens, shared components in every state, a gallery that the app does not link to, and English and Arabic with the layout mirrored. | Design |
| 3. Screens | Welcome, Home, Clip, the word sheet and word page, Search, More and the offline page. The first story plays at once from saved captions, without waking the speech model. | App screens |
| 4. Dynamic UI | The living gradient, the mark as voice meter, captions that arrive word by word, rolling numbers, sheets that follow the finger, the card carousel, shared elements between screens and more, each tied to something real. The motion is listed in `docs/design/motion.md`. | Design, with each screen's thread |
| 5. Live captions and Majlis | Listen: captions from the phone's microphone, cut at pauses. Majlis: one microphone and every phone, with a stage view for a projector and a recorded clip as the backup. | Live captions, Majlis |
| 6. Voice card | Record up to 60 seconds, check the words, publish. The card has the speaker's own voice, the woven pattern, WhatsApp and a QR code, and a print page. | Voice card |
| 7. Word passport | The heritage words heard on a phone, in the glossary's groups, each with a place and, where one is known, a time of year to come back, and a picture to share. | Word passport and glossary |
| 8. Proof | The listener study on Thursday 17 December, and the Results screen with the numbers of `docs/benchmark.md`. | Study |
| 9. The finish | README, `CLAUDE.md`, this plan, the stage script and the licence recommendation. | App screens |

The folders each thread owns are listed under "Round 3: who owns which
folders" below.

Rules for this round, on top of `CLAUDE.md`:

- The MVP goes live first, then the people test runs on it (Parth's
  decision of 14 December, which replaced the wait for "people test done").
  A pull request goes live when it is green, reviewed and Parth says yes.
  The MVP, in build order: Welcome, Home, Clip, the story player and word
  pages in the new design; Listen on an iPhone; the Voice card; the Majlis;
  the Word passport. Each tester captions something they record or upload,
  so the test covers the live speech model and not only saved captions.
- The speech model wakes only when someone opens Listen or the Voice card
  maker, taps record on Home, hosts a Majlis or uploads a clip. Every other
  screen uses saved captions.
- Never invent people, quotes, listener counts or statistics. Examples are
  labelled as examples.
- No test calls the live speech service or OpenAI.
- A screen is done when it matches the design, works on iPhone Safari, on
  Android Chrome at 360 wide and on a laptop, keeps text contrast at 4.5 to
  1 or more and touch targets at 44 points or more, works with a keyboard,
  and has designed loading, empty, error and offline states. The stage
  works at 1920 by 1080.

### Day by day

| Day | Goal |
| --- | --- |
| Monday 14 December | Logo ideas, and Welcome and Home as pictures. Server work for live captions, Majlis and Voice card started. |
| Tuesday 15 December | The design system is ready and goes live with the first screens. |
| Wednesday 16 December | Welcome, Home, Clip and Listen work on Parth's iPhone. The database is running. |
| Thursday 17 December | Majlis and Voice card work end to end. The study runs. |
| Friday 18 December | Word passport, Results, polish and a full rehearsal. No new features after 20:00. |
| Saturday 19 December | Fixes only. Parth submits by 18:00. |

The work ran ahead of this table. By the night of Monday 14 December all
five parts of the MVP were live: the new screens, Listen, the Voice card,
the Majlis and the Word passport. The people test runs on them.

### If something slips

Cut in this order: visitor questions, the print page, the share picture,
card tilt, the time of day gradient.

Never cut: Welcome, Home, Clip, Listen, Voice card with QR, a Majlis that
plays a recorded clip, and Results.

### Not built

A chatbot, accounts, payments, poetry mode, a trip planner, native apps, a
copy of anyone's voice, or any paid service. Nothing trains or tunes a
model.

### The submission

The entry is submitted from this repository, with its full history.

## Round 3: who owns which folders

Several threads work in `apps/web` at the same time. Each one changes only
its own folders. Shared files (`docs/research.md`, `apps/web/package.json`,
the lock file, `apps/web/playwright.config.ts`) take small additions from
any thread. A thread that adds a new folder lists it here in the same PR.

| Thread | Owns |
| --- | --- |
| Design | `docs/design`, `apps/web/design`, `apps/web/components/ui`, `apps/web/i18n` (all interface text, in English and Arabic), `apps/web/app/gallery`, the global styles (`apps/web/app/globals.css`, `apps/web/app/design-tokens.css`), `apps/web/app/fonts`, the icons (`apps/web/app/icon.svg`, `apple-icon.png`, `favicon.ico`, `apps/web/public/icons`), and the fonts, language and icon parts of `apps/web/app/layout.tsx` and `apps/web/app/manifest.ts` |
| App screens | `apps/web/app/(app)` (Welcome, home, clip, story, word, search, more), the offline page (`apps/web/public/offline.html`) and `apps/web/public/sw.js`, `apps/web/lib/app` (with `screens.ts`, which says which screens the app links to), `apps/web/lib/stories` (the saved stories), `apps/web/lib/clip` (the sample clips), `apps/web/scripts/save-stories.mjs`, `apps/web/components/app`, `apps/web/tests/app`, `apps/web/e2e/app.spec.ts`, `apps/web/e2e/clip.spec.ts` and `apps/web/e2e/deployed.spec.ts` |
| Live captions | `apps/web/lib/live`, `apps/web/app/listen`, `apps/web/tests/live`, `apps/web/tests/listen`, `apps/web/e2e/live.spec.ts`, `apps/web/e2e/listen.spec.ts`, `supabase/migrations/*translate_days*`, `supabase/tests/translate_days.test.sql` |
| Majlis | `apps/web/app/majlis`, `apps/web/app/stage`, `apps/web/app/api/majlis`, `apps/web/lib/majlis`, `apps/web/tests/majlis-*`, `supabase/migrations/*majlis*`, `supabase/tests/majlis.test.sql` |
| Voice card | `apps/web/app/card`, `apps/web/app/cards`, `apps/web/app/api/cards`, `apps/web/lib/voicecard`, `apps/web/tests/voicecard`, `apps/web/e2e/card.spec.ts`, `supabase/migrations/*cards*`, `supabase/tests/cards_*` |
| Word passport and glossary | `packages/glossary`, `apps/web/app/passport`, `apps/web/lib/passport`, `apps/web/tests/passport` |
| Study | `apps/web/app/study`, `apps/web/app/results`, `apps/web/lib/study` |

Other threads send new interface text to the design thread, which adds it
to both language files (the Majlis and study threads send theirs as
patches).

## Later rounds (not started, not yet scheduled)

Nothing below is planned before the final submission:

- A native reader checks the Arabic interface text, which is marked as not
  yet checked.
- A native speaker checks the sentences of the heritage test set.
- A speech model whose weights may be published. The fine-tuned model's
  may not: see "Licence" below.
- Any commercial use, including a later product. The model was trained on
  Mixat and Casablanca, whose licences are both non-commercial, so it needs
  the permission of each dataset's owners (`docs/research.md`, "Data terms
  for the fine-tuned model").

## Licence

Recommended on 14 December 2026. Parth decides, and no `LICENSE` file is
added until he does.

The hackathon terms say submissions are open sourced. This repository is
public but has no licence, so its code can be read but is not licensed for
reuse.

### Recommendation: the MIT licence for the code

Use the MIT licence for the code and docs written for Rawi. It is one short
page, it is widely known, and it lets the organisers, the judges and anyone
else reuse the code. Next.js and React, which the app is built on, use it
too.

The other good choice is Apache 2.0. It gives the same freedoms, and adds an
explicit patent licence and a clause that it grants no rights to the
project's name. It is longer, and asks that changed files say they were
changed.

### What the code licence does not cover

- **The Mixat clips keep their own licence, CC BY-NC-SA 4.0.** That covers
  the audio the app plays, which is kept in the sample store and never in
  git, and the text made from those clips: their saved captions and
  English lines (`apps/web/lib/translate/seed.json`,
  `apps/web/lib/stories/saved.json`, the study's caption files in
  `apps/web/lib/study`) and the short lines that tests quote from them.
  They are used only for non-commercial purposes, with the credit the Clip
  page shows: Mixat, by Maryam Khalifa Al Ali and Hanan Aldarmaki, with
  links to the dataset and the licence.
- **The fine-tuned model weights are not published.** They stay in a
  private Hugging Face repository. The model was trained on Casablanca,
  licensed CC BY-NC-ND 4.0, which does not allow sharing adapted material,
  and on Mixat, whose licence would bind any shared copy. Whether a model
  counts as adapted material is not settled, so the safe line in
  `docs/research.md` stands: never publish weights trained on Casablanca.
  The code that trains it is in this repository. Its base model, Cohere
  Transcribe 2.0, is licensed Apache 2.0.
- **No Casablanca audio or text** is in this repository or in the app.
- **The fonts**, Albert Sans and Readex Pro, keep the SIL Open Font License
  1.1. Their licence texts sit next to them in `apps/web/app/fonts`.
- **The QR code generator** in `apps/web/lib/voicecard/qr.ts` is adapted
  from Project Nayuki's QR Code generator library, under the MIT licence,
  and keeps its notice.
- **Quoted passages.** `packages/glossary` quotes short passages from its
  sources, each with its link, to show where each fact comes from: the Abu
  Dhabi Media Office, Visit Abu Dhabi, UNESCO and Wikipedia. They keep their
  publishers' terms.
- **The Rawi name and logo.** Leave them out of the code licence, so they
  stay Parth's: the licence section of the README then says that the name
  and the logo files are not licensed. This is the choice that is easy to
  change: opening them later is simple, but a licence once given cannot be
  taken back.

### What Parth does to pick

1. Write which licence: MIT or Apache 2.0.
2. Write whether the Rawi name and logo stay out of it.
3. A thread then adds the `LICENSE` file, with Parth's name as the
   copyright holder, and a Licence section in `README.md` that lists the
   exceptions above, in one pull request.

## Risks to watch

- Many pull requests merge within days, in the order Parth set on 14
  December. They share files such as `docs/research.md` and
  `apps/web/playwright.config.ts`, so after each merge the next branch takes
  main in and runs its checks again.
- The speech model can take minutes to wake. Before any session, keep it
  awake with the "Keep speech service warm" workflow, as
  `docs/people-test-checklist.md` describes. It costs about 0.90 US dollars
  an hour.
- Supabase pauses a free project after a week of low activity. Majlis
  rooms, Voice cards and the English on Listen and Clip then stop until it
  is resumed. It must stay active through judging and Liwa.
- Majlis translation has spending caps per room and per day. A rehearsal on
  the day of a show spends from the same day cap.
- The translate route, which gives Listen and Clip their English, may
  spend 1 US dollar a day for everyone together. The database counts it, so
  the cap holds across servers. Once it is spent, the Arabic captions carry
  on and English stops until midnight in the UAE.
  `RAWI_TRANSLATE_DAY_CAP_USD` sets the cap, from 0 to 20.
- The same route also allows 1,200 requests and 120,000 Arabic characters
  per address in 10 minutes, and 12,000 requests an hour for everyone. That
  fits 5 people on Listen on one Wi-Fi and 10 in total. Each server counts
  these on its own, and a request whose lines that server has translated
  before does not count. The Majlis does not use that route.
- The translate route and the Voice card's English use the web app's
  OpenAI key (`OPENAI_API_KEY`), which has a monthly spending limit in
  OpenAI. At up to 1 US dollar a day for the route alone, that limit must
  stay high enough to last through Liwa. Parth raises it himself (his
  decision of 14 December). The Majlis has its own key and its own caps.
- The Arabic interface text and the heritage test sentences have not been
  checked by a native speaker.
