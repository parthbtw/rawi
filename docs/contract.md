# Rawi contract

This file is the single agreement between the web app (`apps/web`) and the
speech service (`services/asr`), plus the database both rely on. Both sides
build against it.

It changes only through a pull request that updates this file and both sides
in the same change.

Version: 5 (17 December 2026). Version 3 added Voice cards to the database
(sections 2.5 and 2.6), version 4 added Majlis rooms (sections 2.7 and
2.8) and version 5 adds stall cards to section 2.5. The speech service part
is unchanged.

## 1. Speech service

The speech service is a FastAPI app deployed on Modal. The web app reads its
base URL from the environment variable `NEXT_PUBLIC_ASR_URL`, for example
`https://example.modal.run`. The WebSocket URL is the same host with the
scheme `wss`.

The service picks its model from the environment variable `RAWI_MODEL_ID`.
The value `stub` returns fixed fake Arabic captions with realistic timing, so
the web app can be built before the real model exists. Any other value is
the id of a Hugging Face model repo, loaded at the exact commit named in the
environment variable `RAWI_MODEL_REVISION`.

The service allows browser calls from the origins listed in the environment
variable `RAWI_ALLOWED_ORIGINS` (comma separated). A page from any other
origin cannot read HTTP answers, and its WebSocket handshake is refused with
HTTP 403 before the socket opens. The browser reports that as a close with
code 1006 and gets no error frame.

Rules that apply to every response:

- All times are in seconds, as numbers, measured from the start of the audio.
- `text` is Arabic exactly as the model produced it. The service does not
  normalise, translate or explain it. Translation and heritage term
  explanations are added by the web app and are outside this contract version.
- JSON is UTF-8.

### 1.1 GET /health

Returns 200 when the service is up and its model is loaded.

```json
{ "status": "ok", "model_id": "stub", "model_revision": null, "streaming": true }
```

| Field | Type | Meaning |
| --- | --- | --- |
| `status` | string | Always `ok`. |
| `model_id` | string | The model that answers `/transcribe`: `stub`, or a Hugging Face repo id such as `CohereLabs/cohere-transcribe-2.0`. |
| `model_revision` | string or null | The full commit id of the model repo that was loaded. `null` for the stub. |
| `streaming` | boolean | Whether `/stream` gives live captions with this model. `true` for the stub, `false` for a real model in this version. |

If the model could not be loaded, `/health` answers 503 with the error
`model_unavailable` from section 1.4.

### 1.2 POST /transcribe

Transcribes one recorded clip.

Request: `multipart/form-data` with one field.

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `audio` | file | yes | One audio file. Accepted types: `audio/wav`, `audio/x-wav`, `audio/webm`, `audio/ogg`, `audio/mpeg`, `audio/mp4`, `audio/flac`. |

Limits: the file is at most 25 MB and at most 300 seconds long.

Response 200:

```json
{
  "model_id": "stub",
  "language": "ar",
  "duration": 6.4,
  "segments": [
    { "id": 0, "start": 0.0, "end": 2.8, "text": "..." },
    { "id": 1, "start": 3.1, "end": 6.2, "text": "..." }
  ]
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `model_id` | string | The model that produced the transcript. |
| `language` | string | Always `ar` in this version. |
| `duration` | number | Length of the clip in seconds. |
| `segments` | array | Caption segments in time order. Empty when no speech was found. |
| `segments[].id` | integer | Position of the segment, counting from 0. |
| `segments[].start` | number | When the segment starts. |
| `segments[].end` | number | When the segment ends. Always greater than `start`. |
| `segments[].text` | string | The Arabic text of the segment. Never empty. |

Segments do not overlap: each `start` is at or after the previous `end`.

A segment is one caption line: a few seconds of speech, timed to when it was
spoken. Speech on both sides of a clear silence comes back as separate
segments, never as one segment for the whole clip.

### 1.3 WebSocket /stream

Live captions for audio that is still being recorded.

Live captions exist only when `/health` reports `"streaming": true`. In this
version that is the stub only. When `streaming` is `false`, the client
should not open the socket. If it does, the server answers the `start`
message in step 2 with the error `streaming_unavailable` from section 1.4
instead of `ready`. It never sends stub captions under a real model's name.

Audio format in this version: raw PCM, signed 16 bit little endian, mono,
16000 samples per second. The browser converts microphone audio to this
format before sending.

Message flow:

1. The client opens the socket and sends one text frame:

   ```json
   { "type": "start", "sample_rate": 16000, "encoding": "pcm_s16le", "channels": 1 }
   ```

2. The server answers with one text frame:

   ```json
   { "type": "ready", "model_id": "stub" }
   ```

3. The client sends audio as binary frames. Any chunk size is allowed. About
   250 milliseconds per frame (8000 bytes) is recommended.

4. While audio arrives, the server sends caption messages as text frames:

   ```json
   { "type": "partial", "segment_id": 0, "start": 0.0, "end": 1.2, "text": "..." }
   ```

   ```json
   { "type": "final", "segment_id": 0, "start": 0.0, "end": 2.8, "text": "..." }
   ```

5. When recording stops, the client sends:

   ```json
   { "type": "stop" }
   ```

   The server sends any remaining `final` messages, then
   `{ "type": "done" }`, then closes the socket with code 1000.

Caption rules:

- `segment_id` counts from 0 and only goes up.
- A `partial` message is the server's current guess for a segment that is
  still being spoken. Each new `partial` with the same `segment_id` replaces
  the one before it.
- A `final` message means the segment will not change again. Every segment
  ends with exactly one `final`. A segment may get a `final` without any
  `partial` first.
- After a `final` for a segment, the server never sends that `segment_id`
  again.

Limits: one connection carries at most 30 minutes of audio. For longer
sessions the client opens a new connection.

### 1.4 Errors

Every HTTP error from the service has this body, whatever the status code:

```json
{ "error": { "code": "audio_too_long", "message": "The clip is longer than 300 seconds." } }
```

`code` is for programs and comes from the table below. `message` is a short
English sentence for people and may change.

| Code | HTTP status | When |
| --- | --- | --- |
| `invalid_request` | 400 | The `audio` field is missing or empty, or the request is not multipart. |
| `audio_too_large` | 413 | The file is larger than 25 MB. |
| `unsupported_audio` | 415 | The file type is not accepted or the audio cannot be decoded. |
| `audio_too_long` | 422 | The audio is longer than the limit. |
| `internal_error` | 500 | Anything unexpected. |
| `model_unavailable` | 503 | The model is still loading or failed to load. Also the answer of `GET /health` in that case. |

Errors raised before a request reaches an endpoint keep their own status
code and use the same body: 404 for an unknown path and 405 for a wrong
method both carry the code `invalid_request`.

On the WebSocket, an error is one text frame, after which the server closes
the socket:

```json
{ "type": "error", "code": "invalid_request", "message": "The first message must be a start message." }
```

| Code | Close code | When |
| --- | --- | --- |
| `invalid_request` | 1008 | The first frame is not a valid `start` message, the audio format is not the supported one, or a text frame is not valid JSON of a known type. |
| `audio_too_long` | 1008 | The connection has carried more than 30 minutes of audio. |
| `streaming_unavailable` | 1008 | The model in use has no live captions. `GET /health` reports this as `"streaming": false`. |
| `model_unavailable` | 1011 | The model is still loading or failed to load. |
| `internal_error` | 1011 | Anything unexpected. |

## 2. Database

The database is Supabase (Postgres). The tables are created by the SQL files
in `supabase/migrations`.

Access rule: row level security is on for every table and there are no
policies, so the publishable key cannot read or write anything. The web app
talks to Supabase only from server code (route handlers and server actions),
using the secret key. The secret key never reaches the browser. The one
exception is section 2.8: the publishable key may receive the live messages
of Majlis rooms.

### 2.1 stories

One captioned recording saved under the speaker's name.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | uuid | Primary key, generated. Used in the route `/story/[id]`. |
| `created_at` | timestamptz | Set on insert. |
| `speaker_name` | text | Required, not blank. |
| `title` | text | Optional. |
| `source` | text | The screen that made the story: `listen`, `clip` or `stage`. |
| `audio_path` | text | Object path in the `audio` bucket, or null when no audio was kept. |
| `duration` | double precision | Length in seconds, or null. |
| `model_id` | text | The `model_id` the speech service reported. |
| `segments` | jsonb | Array of story segments, see below. |

A story segment is a speech service segment plus what the web app adds:

```json
{
  "id": 0,
  "start": 0.0,
  "end": 2.8,
  "text_ar": "...",
  "text_en": "...",
  "terms": ["glossary-term-id"]
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `id`, `start`, `end` | as in section 1.2 | Copied from the speech service. |
| `text_ar` | string | The Arabic caption. |
| `text_en` | string or null | The English translation, null until translated. |
| `terms` | array of strings | Ids from `packages/glossary/glossary.json` found in this segment. |

### 2.2 study_sessions

One participant sitting the comprehension study.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | uuid | Primary key, generated. |
| `created_at` | timestamptz | Set on insert. |
| `completed_at` | timestamptz | Null until the participant finishes. |
| `participant_label` | text | A nickname or code. It does not need to be a real name. |
| `consent_given` | boolean | Must be true. A session is stored only after the participant agrees. |
| `metadata` | jsonb | Object with participant details the study asks for, such as Arabic level. |

### 2.3 study_responses

One answer to one study question.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | uuid | Primary key, generated. |
| `created_at` | timestamptz | Set on insert. |
| `session_id` | uuid | The session this answer belongs to. Answers are deleted with their session. |
| `item_id` | text | Id of the question in the study definition. One answer per question per session. |
| `condition` | text | What the participant was shown for this question, for example baseline captions or Rawi captions. The allowed values are fixed when study mode is designed. |
| `answer` | text | What the participant answered. |
| `is_correct` | boolean | Null until the answer has been marked. |
| `response_ms` | integer | Time taken to answer in milliseconds, or null. |

### 2.4 Storage bucket: audio

A private bucket named `audio` holds story recordings.

- Object path: `stories/{story_id}.{extension}`, stored in
  `stories.audio_path`.
- File size limit: 50 MB.
- Allowed types: the same audio types as section 1.2.
- The browser plays audio through short lived signed URLs that the web app
  creates on the server.

### 2.5 voice_cards

A Voice card: a recording of at most 60 seconds with its captions,
published under the speaker's name, with the place and, if the speaker
wants, a WhatsApp number. Anyone with the card's link or QR code can see it.
The web app makes a row only after the person has agreed to the consent
text, so no name or voice is stored without consent.

A stall card is a Voice card made for a family business or a stall
(`kind` is `stall`). Its `speaker_name` is the business or stall name, and
`offer` says what it sells or makes. It lives in the same table and bucket,
with the same caps, consent row and private delete link as any card. Its
consent text has its own version, `stall-1`, which keeps every point of the
person card's text and adds what is different about a stall card.

A card starts as `uploading`. Nobody can read it until the web app has
checked the recording and set it to `published`. Only the web app's server
reads or writes this table, with the secret key.

The table refuses a new row when 200 cards were made in the last 24 hours
or 400 cards are stored, with the error code `PT429` and the message
`voice_cards_full` (the Data API answers 429). It checks under a lock, so
rows that arrive together cannot pass these caps. The daily cap counts the
table `voice_card_creations`, which keeps only the time each card was made,
for a day, and nothing else about it. So a deleted card still counts toward
its day, while it no longer counts toward the 400.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | uuid | Primary key, made by the web app. Used in the route `/card/[id]`. |
| `created_at` | timestamptz | Set on insert. |
| `status` | text | `uploading`, then `published`. |
| `published_at` | timestamptz | Set when the card is published, null before. |
| `consent_given` | boolean | Must be true. |
| `consent_version` | text | Version of the consent text the person agreed to: `1` for a person card, `stall-1` for a stall card. The text of each version is kept with the interface strings. |
| `consent_language` | text | `ar` or `en`: the language the consent text was shown in. |
| `consent_at` | timestamptz | When the person agreed. |
| `owner_token_hash` | text | SHA-256 of the owner's private token, as 64 lowercase hex digits. The token itself is never stored. |
| `kind` | text | `person` (the default) or `stall`. Added in version 5, so a card made before it is a `person` card. |
| `speaker_name` | text | Required, 1 to 60 characters. The speaker's name, or on a stall card the business or stall name. |
| `offer` | text | On a stall card, and required there: what the business sells or makes, 1 to 80 characters. Null on a person card. The table refuses a stall card without it and a person card with it. |
| `place` | text | 1 to 80 characters. The web app always asks for it. |
| `whatsapp` | text | Optional. Digits only, in full international format without a plus sign, as WhatsApp's click to chat link `https://wa.me/<number>` needs it. |
| `model_id` | text | The `model_id` the speech service reported for the captions. |
| `lines` | jsonb | Array of 1 to 60 card lines, see below. |
| `terms` | text array | Ids from `packages/glossary/glossary.json` found in the card, each once. |
| `audio_path` | text | Always `cards/{id}.wav` in the `voice-cards` bucket. |
| `audio_bytes` | integer | Size of the WAV file, set when published. |
| `duration` | double precision | Length in seconds, at most 60.5, set when published. |
| `pattern` | jsonb | The card's woven pattern, set when published, see below. |

A card line:

```json
{
  "id": 0,
  "start": 0.3,
  "end": 2.4,
  "text_ar": "...",
  "model_text_ar": "...",
  "terms": ["bisht"],
  "translations": { "en": "..." }
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `id`, `start`, `end` | as in section 1.2 | From the speech service. |
| `text_ar` | string | The caption the card shows, after the speaker's fixes. |
| `model_text_ar` | string | What the speech model wrote. The card says a line was edited when the two differ. |
| `terms` | array of strings | Glossary ids found in `text_ar`. |
| `translations` | object | Translations by language code. A language is missing when its translation was not available at publishing. The card goes public in Arabic first; the request that published it then adds the English, so a card is translated once. |

The woven pattern is `{ "version": 1, "columns": [...] }` with 60 whole
numbers from 0 to 8, made from the recording by
`apps/web/lib/voicecard/pattern.ts`. The same recording always gives the
same pattern. It is inspired by Al Sadu weaving and is not real Sadu.

### 2.6 Storage bucket: voice-cards

A private bucket named `voice-cards` holds the recordings of Voice cards.

- Object path: `cards/{card_id}.wav`, stored in `voice_cards.audio_path`.
- Format: WAV with 16 bit PCM samples, mono, 16000 samples per second,
  1 to 60.5 seconds long.
- File size limit: 2 MiB. Allowed type: `audio/wav` only.
- No storage policies. The browser uploads the file straight to storage
  with one `PUT` to a signed upload URL that the web app's server makes,
  because a Vercel function takes at most 4.5 MB in a request. The URL works
  for 2 hours and cannot replace a file that is already there.
- Visitors play the audio through signed URLs that the server makes, each
  working for 1 hour.
- The owner's private delete link removes the file and then the row. In
  the file's place it leaves an empty WAV (a 44 byte header, no sound), so
  the card's upload link, which may still work, cannot store a new file.
- A file whose card row is gone is removed once it is older than the upload
  link (2 hours, plus 10 minutes for clocks), when someone makes a card.

### 2.7 Majlis tables

Shared live rooms. Only the web app's server reads or writes these tables,
through database functions whose names start with `majlis_`, called with the
secret key. Tables and functions are in
`supabase/migrations/20261214020000_majlis.sql`. A room and all its rows are
deleted 24 hours after it starts unless the host saved it. An hourly job
(`majlis-purge`, Supabase Cron) does this.

| Table | One row is | Main columns |
| --- | --- | --- |
| `majlis_rooms` | A room | `id`, `code` (6 digits, free again 24 hours after the start), `topic` (the room's private Realtime topic, see 2.8), `host_token_hash` (SHA-256 of the host token as 64 lowercase hex digits; the token itself is never stored), `title`, `status` (`open` or `ended`), `stage_langs`, `created_at`, `expires_at` (null once saved), `cap_micro_usd` and `spent_micro_usd` (translation spending in millionths of a US dollar) |
| `majlis_lines` | A finished caption line | `room_id`, `seq` (from 0, set by the host's page), `text_ar`, `translations` (object from language code to text), `terms` (ids from `packages/glossary/glossary.json`), `source` (`mic` or `clip`), `start_s`, `end_s` |
| `majlis_readers` | A phone in a room | `room_id`, `reader_id` (made by the server), `lang` (`ar` or a reading language), `last_seen_at` |
| `majlis_questions` | A visitor's question | `room_id`, `reader_id`, `lang`, `text_original` (at most 200 characters), `text_ar` (in simple standard Arabic, or null), `status` (`pending`, `approved` or `rejected`) |
| `majlis_days` | All rooms on one UTC day | `day`, `spent_micro_usd`, `rooms_started` |
| `majlis_translation_cache` | A translation kept for clip playback | `room_id` (the room that made it; empty only for a pinned row shared by every room), `text_key` (the Arabic line), `lang`, `text_out`, `pinned`, `used_at` |

The reading languages are listed in `apps/web/lib/majlis/languages.ts`:
`en`, `hi` and `ur` in this version. Language codes are stored as 2 or 3
lowercase letters, so a new reading language needs no database change.

### 2.8 Realtime topics of Majlis rooms

- Each room has one private Realtime topic, stored in `majlis_rooms.topic`:
  `majlis-` followed by a random part, so it cannot be guessed.
- A policy on `realtime.messages` lets the publishable key receive broadcast
  messages on topics that start with `majlis-`. No policy allows sending, so
  only the web app's server sends, with the secret key, through Realtime's
  HTTP broadcast endpoint.
- Realtime's "Allow public access" setting is off, so only private channels
  work.
- Events and payloads: `lines` is `{ "v": 1, "lines": [...], "phones": n }`,
  `question` is `{ "v": 1, "question": {...} }` and `state` is
  `{ "v": 1, "status": "open" | "ended" | "deleted" }`. The full shapes are in
  `apps/web/lib/majlis/types.ts` and `apps/web/lib/majlis/README.md`.

## 3. Open points

These are not decided yet. Each one is settled by a pull request that
updates this file.

- The study design: the list of questions, the conditions and what goes into
  `study_sessions.metadata`.
- Live captions on `/stream` with a real model.
- Whether the speech service needs an access token. In this version it has
  none and relies on the allowed origins list and the limits above.
