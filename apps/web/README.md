# apps/web

The Rawi web app: Next.js App Router with TypeScript and Tailwind, installable
as a PWA. Every screen follows the design system in `docs/design` and speaks
English and Arabic (mirrored).

## Screens

| Address | Screen |
| --- | --- |
| `/` | Welcome: the logo, what Rawi does, and the way in. |
| `/home` | Home: search, the heritage words, the saved stories and the Al Dhafra places, with their real numbers, and the phrase of the day under them. |
| `/clip` | Clip: the saved stories, and an upload of the visitor's own audio. |
| `/story/[id]` | A saved story in the caption player. |
| `/word/[id]` | A heritage word's own page. Inside a screen, a word opens in a sheet instead. |
| `/search` | Search over words, stories and places. |
| `/more` | App language, the language of the line under each caption, and caption size. |
| `/listen` | Listen: live captions from the phone's microphone, phrase by phrase, with English under each line. `/listen/check` is a plain test page of the caption engine that nothing links to. |
| `/card/new` | The Voice card maker: first a card about you or a card for a business or stall, then record up to 60 seconds, check the words, add a nickname or first name and a place (for a stall card: the business name, what it sells and the place), agree and publish. |
| `/card/[id]` | A Voice card, or a stall card with the small label Stall and what it sells. `/card/[id]/delete` is its private delete page, and `/cards/print` puts cards on an A4 sheet, or a stall card on an A4 poster. |
| `/majlis` | The Majlis: join a room, or start one under it. `/majlis/new` starts a room, `/majlis/join` joins one with its 6 digit code, and `/majlis/host/[roomId]` is the host's page, with its printable A4 poster at `/majlis/host/[roomId]/poster`. |
| `/stage/[roomId]` | A Majlis room's big screen, for a projector. |
| `/passport` | The Word passport: every heritage word heard on this phone. |
| `/results` | The benchmark's numbers, the same as in `docs/benchmark.md`. |
| `/offline.html` | Shown for a page that was never opened while the phone is offline. |

Every screen is finished. `lib/app/screens.ts` lists the screens with a
`ready` flag, and Home, the menu and the floating pill link to a screen only
when it is ready, so nothing in the app leads to an unfinished page. Listen,
the Majlis and Voice cards have their own notes in `lib/live/README.md`,
`lib/majlis/README.md` and `lib/voicecard/README.md`.

The speech model wakes only when someone opens Listen, the Voice card maker
or a Majlis host page with the microphone as its source, taps record on
Home, prepares a clip for a Majlis or uploads a clip on Clip. Every other
screen uses saved captions. No screen calls the translation route when it
opens.

## Saved stories

A story opens and plays at once from saved captions, without waking the
speech model. The captions are in `lib/stories/saved.json`: for each sample
clip, the unchanged answer of the live speech service to that clip, with the
model ID, its revision and the day it was given. The current answers are the
fine-tuned model's (`parthbtw/rawi-emirati-asr` at revision `13b28de`) of
13 December 2026. The English line under each caption is the one stored for
that exact caption in `lib/translate/seed.json`, so playing a story calls
neither the speech service nor OpenAI.

To refresh them, run `scripts/save-stories.mjs` from this folder. It only
shows what it would change unless it is given `--write`, and it refuses an
answer from the stub, from a model other than the one `/health` names, or
with an empty line. It has two ways to get the answers:

- From the live service, one call per story. This wakes the speech model
  (about 8 US cents of GPU time), so run it only with Parth's yes:
  `RAWI_ASR_URL=<speech service> NEXT_PUBLIC_SAMPLES_BASE_URL=<samples folder> node scripts/save-stories.mjs --write`
- From answers saved earlier, one `<story id>.json` file per story, which
  wakes nothing:
  `node scripts/save-stories.mjs --from <folder> --revision <commit> --day <YYYY-MM-DD> --write`

## Clip

Clip lists the saved stories, each marked with its kind (computer voice or
real speech from Mixat), and below them an upload of the visitor's own
audio. For an upload the page shows:

- the Arabic captions, timed to the audio. The line being spoken is marked,
  and a tap on a line's time plays from there.
- an English line under each caption.
- heritage terms as underlined buttons. A tap opens the explanation from
  `packages/glossary/glossary.json`. The explanation text is copied from the
  glossary as it is. No model writes or changes it.
- in small text, the model ID the speech service reported, so a real model
  can be told from the stub.

Opening the page makes no call to the speech service. An upload sends the
clip and, beside it, one `GET /health`, which names the model and says how it
is doing. The call is never repeated on a timer, because that would keep the
GPU running for as long as a tab is open. If that call gets no answer, the
page says so and offers **Check again**, which asks once more. If a clip
fails while the model is still starting, the page offers **Try again**,
which sends the same clip. A file the service will never accept offers no
retry.

The wait messages say "usually about 30 seconds" and "can take a few
minutes". The speech service thread measured version 0 on 11 December 2026:
a sleeping service usually answers `/health` after 19 to 31 seconds, a
5 minute clip takes about 6 seconds on a running service, and the service
goes to sleep after 5 idle minutes. Twice a wake took far longer: about
2 minutes on the test copy and over 4 minutes on the live service. Modal
cuts a request off after 150 seconds, and the browser then sees a failed
call, not a slow one. So on a test day one container is kept warm (see
`docs/people-test-checklist.md`), and the failure messages tell the visitor
to wait a minute and try again.

How the data moves:

1. The browser sends the audio straight to the speech service
   (`POST /transcribe` in `docs/contract.md`). Audio never passes through
   this app's server, because Vercel limits a request to 4.5 MB and the
   speech service accepts 25 MB.
2. The browser sends the finished caption lines, as text, to this app's own
   route `POST /api/translate`. The route calls OpenAI with a key that only
   the server has.
3. Heritage terms are found in the browser with the same matching rules as
   the heritage term accuracy metric in `eval`.

Phones label audio files in different ways. An iPhone voice memo arrives as
`audio/x-m4a`, which the speech service does not accept, so the page relabels
it as `audio/mp4` (the same format) before sending. Video files are refused
with a message.

## Offline

`public/sw.js` asks the network first for a page and keeps a copy of it (the
newest 60 pages), so a story opened once reopens and plays with no network. A page never opened
shows `public/offline.html`, which speaks both languages. The worker is
served with `Content-Security-Policy: default-src 'self'`, so it handles
this app's own addresses only. The story audio comes from the samples
folder on another address, so the story screen keeps it itself, in the
browser cache named `rawi-v2-audio`.

## Kept on the phone

| Key in local storage | What it holds |
| --- | --- |
| `rawi.lang` | The app language, English or Arabic. |
| `rawi.readingLang` | The language of the line under each caption: `en`, `hi`, `ur`, or `ar` for Arabic only. |
| `rawi.textSize` | Caption size: `normal`, `large` or `larger`. A small script in the page sets it before the first paint. |

## Settings

| Name | Secret? | What it is |
| --- | --- | --- |
| `NEXT_PUBLIC_ASR_URL` | No | Base URL of the speech service. It has the form `https://<workspace>--rawi-asr.<region>.modal.run`, and the deploy run of the speech service prints it. |
| `NEXT_PUBLIC_SAMPLES_BASE_URL` | No | Public address of the folder that holds the sample audio. Without it the page offers upload only. |
| `OPENAI_API_KEY` | **Yes** | The OpenAI key for translation. Server only. Without it captions still work and English lines are missing. |
| `RAWI_TRANSLATE_MODEL` | No | Optional. Defaults to `gpt-6-luna`. |
| `OPENAI_BASE_URL` | No | Optional. Tests point it at a stand-in. |
| `RAWI_TRANSLATE_DAY_CAP_USD` | No | Optional. What the translate route may spend a day, from 0 to 20 US dollars. Defaults to 1. |
| `SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | No | The Supabase project's address and its publishable key, for the Majlis, Voice cards and the day's English budget. |
| `SUPABASE_SECRET_KEY` | **Yes** | Server only. Without it the Majlis and Voice card routes answer 503, and each server counts the day's English on its own. |
| `OPENAI_MAJLIS_API_KEY` | **Yes** | The Majlis's own OpenAI key. Server only. |
| `RAWI_MAJLIS_MODEL`, `RAWI_MAJLIS_ROOM_CAP_USD`, `RAWI_MAJLIS_DAY_CAP_USD` | No | Optional. The Majlis's model and spending caps, in `lib/majlis/README.md`. |

The `NEXT_PUBLIC_` values are built into the page, so a change needs a
new deployment.

The origin of the deployed app must be in the speech service's
`RAWI_ALLOWED_ORIGINS` list, or the browser cannot read its answers.

## POST /api/translate

Request: `{ "lines": [{ "id": 0, "text": "..." }], "context": "..." }`

`context` is optional: the line said just before the first line. It is
never translated. OpenAI gets the line said just before the first line it
translates (the line before it in the request, or else `context`), so a
name or a meaning that runs across lines carries over. The reservation and
the per visitor character count include it. Listen sends it
(`app/listen/translation.ts`); Clip does not.

Answer: `{ "model": "gpt-6-luna", "lines": [{ "id": 0, "text_en": "..." }] }`

Errors use the same body shape as the speech service:
`{ "error": { "code": "...", "message": "..." } }`.

| Protection | Value | Answer when exceeded |
| --- | --- | --- |
| Lines in one request | 20 | 413 `request_too_large` |
| Characters in one line | 1,000 | 413 `request_too_large` |
| Characters in one request | 6,000 | 413 `request_too_large` |
| Request body | 32 KB | 413 `request_too_large` |
| Characters of `context` | 300 | 413 `request_too_large` |
| Requests that reach OpenAI, per visitor (IP address) | 1,200 in 10 minutes | 429 `rate_limited` |
| Arabic characters that reach OpenAI, per visitor | 120,000 in 10 minutes | 429 `rate_limited` |
| Requests that reach OpenAI, all visitors | 12,000 in 1 hour | 429 `rate_limited` |
| What OpenAI may cost, all visitors | 1 US dollar a day in the UAE (`RAWI_TRANSLATE_DAY_CAP_USD`, 0 to 20) | 429 `daily_limit` until midnight in the UAE |
| What OpenAI may cost, one address (an IPv6 address by its first 64 bits) | 40 percent of the day's cap, 0.40 US dollars | 429 `daily_limit` to that address until midnight in the UAE |
| Calls from pages on other sites | refused | 403 `invalid_request` |
| No key configured | | 503 `translation_unavailable` |
| The day's spending cannot be checked | | 503 `translation_failed`, nothing is sent to OpenAI |
| English OpenAI may write for one request | 64 tokens, plus 16 a line and 2 a character, at most 4,000 | 502 `translation_failed` (the answer is cut short) |

Phones on one Wi-Fi share an address, so the per visitor limits are sized
for 5 people in Listen at once, and the hourly limit for 10 in total. One
phone in Listen makes at most 186 requests in 10 minutes
(`app/listen/translation.ts`).

The day's spending is the protection that holds across servers. Before each
call to OpenAI the route reserves the most the call can cost (every byte of
its text counted as a token, plus the longest answer it allows, at the
prices in `lib/majlis/cost.ts` with a 10 percent margin), and afterwards it
settles to what OpenAI says the call used. The count lives in the database
(`supabase/migrations/20261214210000_translate_days.sql`, table
`translate_days`, one row per UAE day), so it is shared by every server.
Without `SUPABASE_URL` and `SUPABASE_SECRET_KEY` (local runs and preview
builds) each server counts its own. When the day's budget is used up, Listen
and Clip show the captions without English and say why.

One address may spend at most 40 percent of the day (`ADDRESS_DAY_SHARE` in
`lib/translate/limits.ts`), so one script cannot use up the day and stop
English for everyone. The share is counted in the same step as the day's
total (`supabase/migrations/20261214220000_translate_address_days.sql`, table
`translate_address_days`). The table never holds an address: the server
sends a hash of it keyed with `SUPABASE_SECRET_KEY`, and the first call of
each UAE day deletes the rows of days before yesterday. Everyone on one
Wi-Fi shares one address and so one share: at about 0.000038 US dollars a
Listen line with the line before as context, 0.40 US dollars is about
10,500 lines. That lets 5 people talk nonstop on one network for nearly 2
hours at the fastest pace a phone can send, and for over 3 hours at the
pace measured on 17 December. Past its share an address gets the same note
as for the day's cap.

Translations are kept in the server's memory, keyed by the Arabic line
alone (never by its `context`), so replaying a clip costs nothing. Lines in
`lib/translate/seed.json` are served without any call to OpenAI at all.
That file is for the built-in samples.

The other limits are counted in each server's memory: Vercel can run the
route on several servers that do not share memory, and each one counts on
its own. The hard spend limit on the OpenAI key (see below) stays the last
line of defence.

A normal tester session (three samples played twice and two uploads of the
longest clip the service accepts) makes about 13 calls to OpenAI. A test in
`tests/translate.test.ts` checks that this stays under half of the per
visitor limit.

## Sample clips

Audio never goes into git. The list of samples is in `lib/clip/samples.ts`
and the files live in the folder named by `NEXT_PUBLIC_SAMPLES_BASE_URL`.
Samples are 16 bit PCM WAV files, so the deployed check can build its large
test file from one.

| Sample | Source | Why it is there |
| --- | --- | --- |
| `heritage-2` | Synthetic speech: three sentences of the heritage test set (`ht-111`, `ht-152`, `ht-135`), voiced by the Azure voices `ar-AE-FatimaNeural` and `ar-AE-HamdanNeural` and joined end to end with no other change | The first story. Each sentence holds one heritage term (`bisht`, `saloona`, `kanaad`), and both version 0 and the fine-tuned model write all three sentences as they were read, so a visitor can tap a term and read a correct English line. Not checked by a native speaker. |
| `heritage-1` | Synthetic speech from an open text to speech model | The first heritage clip, about the Al Dhafra Festival. It is in the sample store but is not a saved story. Version 0 mishears some of its words (the word for fresh dates, `رطب`, comes out as `رطن`, and the English line repeats the mistake), so it was kept as a before and after example for the fine-tuned model: download it from the samples folder and upload it on the page. On 13 December 2026 the fine-tuned model wrote one more word of it correctly (`مزاينة`, which version 0 wrote as `مزينة`, so the term `mazayna` is now found) and still wrote `رطن` and the other misheard words. The voice of this clip is not an Emirati voice. |
| `mixat-test-00564`, `-00565`, `-01490`, `-00767` | Mixat test split | Real Emirati speech, shown as saved stories. The number is the row position in the test split of `sqrk/mixat-tri` at revision `ea2f4bb`. Three are Arabic only and row 767 holds a few English words. |
| `mixat-test-00598`, `-00739`, `-01382`, `-00757`, `-00455`, `-00636` | Mixat test split | The other six of the ten demo clips chosen by the scoring work. They are in the sample store but are not saved stories, so the list stays short on a phone. To demo one, download it from the samples folder and upload it on the page. |

Each saved story shows which kind it is, and Clip and the story player credit Mixat:
its makers, the licence (CC BY-NC-SA 4.0) with a link to its text, a link
to the dataset, and what was changed (one whole row a clip, converted to
mono 16 bit WAV). The licence asks for these four things wherever the clips
are shared, so the samples folder also holds a `CREDITS.txt` with the same
credit for anyone who opens a clip by its address. The
ten Mixat demo clips are chosen examples where general speech models go
wrong, not a sample of typical accuracy, and the app says so beside them
on Home, on Clip and in the story player. All ten are playback only, and so are the clips that were considered
and dropped (rows 1558, 589 and 225, whose audio is probably cut mid word
at an edge) and the three interim clips shown before them (rows 955, 1314
and 1035): none of these may inform a training or tuning decision. The
Mixat test split has no clip in which a heritage term is really spoken, so
the tappable terms come from the synthetic clip. A clip that is played back
here must never inform a training or tuning decision.

`lib/translate/seed.json` holds the English for the lines the live model
writes for `heritage-2` and the ten Mixat demo clips. Since 13 December
2026 that is the fine-tuned model, `parthbtw/rawi-emirati-asr` at revision
`13b28de`, which wrote the same lines three times out of three for every
clip. The lines are keyed by their Arabic text, so they stop matching when
another model writes different captions, and the route then asks OpenAI as
it does for any clip. That happened at the switch from version 0: 7 of its
36 stored lines still matched, and the file was refreshed.

## Tests

```bash
pnpm lint
pnpm typecheck
pnpm test                       # unit tests
pnpm --filter @rawi/web e2e     # the app screens and Clip in a phone sized browser
```

The browser tests start three local servers: the real stub speech service
from `services/asr` (this needs `uv`), a production build of this app, and
`e2e/stand-in-server.mjs`, which stands in for the sample folder and for
OpenAI. No key, no cost and no audio file is needed. The first run needs
`pnpm --filter @rawi/web exec playwright install chromium`.

`tests/fixtures/eval-vectors.json` was produced by the Python `eval`
package. It keeps the TypeScript copy of the Arabic normaliser and the term
matcher in step with the metric. Regenerate it when those rules change.

### The deployed check

One test uploads a file just under 25 MB to the deployed address and waits
for captions from the live speech service:

```bash
RAWI_DEPLOYED_URL=<the address of the deployed app> \
RAWI_SAMPLES_BASE_URL=<value of NEXT_PUBLIC_SAMPLES_BASE_URL> \
RAWI_EXPECTED_MODEL_ID=<the model ID the service should report> \
pnpm --filter @rawi/web e2e
```

It is not part of CI, because it needs the live service and a GPU.

## Deployment on Vercel

The app is the Vercel project `rawi`, built from the folder `apps/web`. The
`main` branch deploys to https://rawi-captions.vercel.app. Only `main` and
branches whose names start with `preview-` deploy (`vercel.json`), which
keeps the account's daily deployments for `main`, so most pull requests get
no preview address. Preview addresses ask for a Vercel login, so testers use
the main address only.

What is set up in the project:

| Setting | Where it applies | Value |
| --- | --- | --- |
| `NEXT_PUBLIC_ASR_URL` | Production, Preview, Development | The base URL of the live speech service. |
| `NEXT_PUBLIC_SAMPLES_BASE_URL` | Production, Preview, Development | The `samples` folder of the Blob store `rawi-samples`. |
| `OPENAI_API_KEY` | Production | The key `rawi-web-vercel`, marked Sensitive. |
| `BLOB_READ_WRITE_TOKEN` | Production, Preview, Development | Added by Vercel when the Blob store was connected. The app does not read it. |

The Supabase and Majlis settings, and which of them each target has, are
listed in `lib/majlis/README.md`. The secret key and the Majlis key are set
for Production only.

The sample audio is in the public Vercel Blob store `rawi-samples`, under
`samples/`. Only synthetic clips and credited Mixat clips go into it. Vercel
tells browsers to keep a file from the store for 30 days, so a changed clip
gets a new file name instead of replacing the old file.

The live address was checked on 11 December 2026 with version 0 of the
speech model (`CohereLabs/cohere-transcribe-2.0`): the sample clip gave timed
captions, English lines and tappable heritage terms, and the deployed check
below passed with a 24.5 MB file. It was checked again on 13 December 2026,
after the live service switched to the fine-tuned model
(`parthbtw/rawi-emirati-asr`): the page showed that model ID, the deployed
check passed, and all five sample buttons gave timed captions and English
lines. The address works only while it is in the speech service's
`RAWI_ALLOWED_ORIGINS` list.

### The OpenAI key (Parth, one time)

Never paste the key into a chat, an issue or a file in this repo.

1. Open https://platform.openai.com/api-keys and sign in.
2. Click **Create new secret key**. Name it `rawi-web-vercel`.
3. Under **Monthly spend limit** choose **Set hard limit** and enter `5`
   (US dollars). When the key reaches that amount OpenAI refuses further
   calls until the next month, and the page shows captions without English.
4. Click **Create secret key** and copy the key. It is shown only once.
5. Open https://vercel.com, then the project **rawi**, then **Settings**,
   then **Environment Variables**.
6. In **Key** type `OPENAI_API_KEY`. In **Value** paste the key. Tick
   **Production** only, so a preview of a pull request cannot spend the
   key. A preview then shows captions without English. Turn on
   **Sensitive**. Click **Save**.
7. Open the **Deployments** tab, click the three dots on the newest
   deployment and choose **Redeploy**, so the new setting is used.

Expected cost: a 5 minute clip costs about a tenth of a US cent to
translate with `gpt-6-luna`.
