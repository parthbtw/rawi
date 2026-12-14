# Majlis: shared live rooms

A Majlis room lets a hall of people read live captions of one speaker on
their own phones. The host's page captions the speaker, the server
translates each finished line once for every language in use, and every
phone in the room gets it. Visitors need no app and no account: they type a
6 digit code or scan a QR code and pick a language.

This folder holds the server side and the code that pages share. The
screens (host, join keypad and QR, reader, stage) come later.

| File | What it does |
| --- | --- |
| `handlers.ts` | Every route's logic, with its checks and limits. The files in `app/api/majlis` only call these. |
| `server.ts` | Builds the handlers from the environment variables below. |
| `store.ts`, `supabase.ts` | Calls to the database functions of `supabase/migrations/20261214020000_majlis.sql`, and the Realtime broadcast. |
| `openai.ts` | The one translation call per batch of lines, and the call for a visitor's question. |
| `client.ts` | Typed calls to every route, for pages and tests. |
| `realtime.ts` | Joins a room's private Realtime topic with the publishable key. |
| `feed.ts` | What a phone or the stage shows: live lines, polling when the live connection is down, catching up, and translations of earlier lines. |
| `hostSender.ts` | Sends the host's finished lines in order, at the pace the server asks for, and retries after a network failure. |
| `languages.ts` | The reading languages. Add a language by adding one entry there. |
| `limits.ts` | Every limit and spending cap, with the reason for its value. |
| `types.ts` | The shapes of requests, answers and live messages. |
| `tools/` | A local copy of Supabase for tests, a stand-in for OpenAI, and the gateway between them. |

## How a room works

1. The host starts a room. The answer has the room's code, a host token
   that only the host's browser keeps, and where to connect for live lines.
2. A visitor types the code and picks a language: Arabic only, English,
   Hindi or Urdu. The answer has the lines said so far (the latest 200).
3. The host's page sends each finished caption line. The server finds the
   languages in use (the stage's languages plus the languages of phones
   seen in the last 150 seconds), translates the line into all of them in
   one OpenAI call, stores it and broadcasts it to the room.
4. Phones get the line from the room's private Realtime topic. While that
   connection is down a phone polls every 2 seconds, and every 20 seconds
   while it is up in case a message was missed. A phone whose connection
   stays down opens a fresh one after 10 seconds, then 20, up to 60.
5. A phone that picks a language nobody read before asks for the earlier
   lines in it. The server translates the latest 40 at a time, and only one
   phone's request does that work for a room and language: it claims the
   work for 60 seconds, longer than the request can run, and ends only its
   own claim when done. A phone that finds the work claimed asks again
   every 3 seconds, as the request usually ends long before its claim
   would run out, and gives up after a whole claim's time. A phone that
   comes back after being away (its page in the background, or its network
   or live connection down) says it is reading again and asks the same way
   for the lines said meanwhile, because the server translates only into
   the languages of phones seen in the last 150 seconds. When the server
   has nothing left to translate but the phone still holds lines without
   its language (another phone's request filled them in), the phone
   fetches those lines again. A phone runs one catch up per language at a
   time: when its page and its live connection come back together, the
   second reason finds the first run going and leaves the lines to it,
   instead of waiting on the first run's claim. The host's line that was
   being translated when a phone joined, picked a language or came back
   was meant for the languages in use before, so it arrives without the
   phone's language. For a minute after each of those moments (the lines
   route runs at most 30 seconds, and a line reaches a phone by its next
   check at the latest), a line that arrives without the phone's language
   starts a catch up, twice at most. A line without the language after
   that is one the server could not translate, and asking for each such
   line would pay for them one by one.
6. A visitor may send a question of at most 200 characters. The server puts
   it in simple standard Arabic. The host approves or rejects it, and an
   approved question goes to every phone and to the stage, labelled as
   standard Arabic.
7. For a recorded clip, the host's page prepares the clip's lines before
   playback, so their translations are ready. Each line is then sent like a
   spoken one, marked `clip`, and its translations come from the server's
   store without waiting for OpenAI.
8. The host can end, reopen, save, unsave or delete the room. A room and
   all its text are deleted 24 hours after it starts unless the host saves
   it. An hourly job in the database does this. The code is freed after 24
   hours even for a saved room.

## Routes

All bodies are JSON. Errors are `{ "error": { "code", "message",
"retry_after_ms"? } }` with the codes in `types.ts`. Host routes need
`Authorization: Bearer <host token>`.

| Route | Who | Body or query | Answer |
| --- | --- | --- | --- |
| `POST /api/majlis/rooms` | Host | `title`?, `stage_langs`? (default `["en"]`) | 201 `{ room, host_token, realtime }` |
| `POST /api/majlis/join` | Phone | `code`, `lang`, `reader_id`? (to rejoin) | `{ room, reader_id, lines, realtime }` |
| `GET /api/majlis/rooms/{id}` | Phone, stage | | `{ room, questions, realtime }` |
| `GET /api/majlis/rooms/{id}/lines` | Phone, stage | `after` (seq, default -1), `limit` (1 to 100) | `{ room, lines }` |
| `POST /api/majlis/rooms/{id}/lines` | Host | `lines`: 1 to 5 of `{ seq, ar, src?, start?, end? }` | `{ lines, delivered, translated, reason, phones, langs, gap_ms }` |
| `POST /api/majlis/rooms/{id}/readers` | Phone | `reader_id`, `lang` | `{ room }` (says the phone is still reading) |
| `POST /api/majlis/rooms/{id}/backfill` | Phone | `reader_id`, `lang` | `{ lines, busy, retry_after_ms?, remaining, reason }` |
| `POST /api/majlis/rooms/{id}/prepare` | Host | `lines`: 1 to 20 Arabic lines, `langs`? | `{ ready, total, reason }` |
| `POST /api/majlis/rooms/{id}/questions` | Phone | `reader_id`, `lang`, `text` | 201 `{ question: { id, status } }` |
| `POST /api/majlis/rooms/{id}/questions/{qid}` | Host | `decision`: `approved` or `rejected` | `{ question, changed, delivered }` |
| `GET /api/majlis/rooms/{id}/host` | Host | | `{ room, questions }` with spending and pending questions |
| `POST /api/majlis/rooms/{id}/host` | Host | `action`: `end`, `reopen`, `save`, `unsave` or `delete` | `{ room, deleted, delivered }` |

The two GET routes for phones answer with `Vercel-CDN-Cache-Control:
max-age=1`, so Vercel's CDN answers most polls of a hall and the database
sees at most about one read a second per room and position.

A line's `seq` is set by the host's page, from 0 up. Sending the same seq
again returns the stored line, so the host's page can retry safely. The
server answers `too_soon` with `retry_after_ms` when lines come faster than
the room's pace allows.

## Live messages

Each room has a private Realtime topic with a random name that starts with
`majlis-`. Phones join it with the publishable key. A policy on
`realtime.messages` lets anyone receive broadcasts on `majlis-` topics, and
no policy lets anyone send, so only the server (with the secret key) sends.

| Event | Payload |
| --- | --- |
| `lines` | `{ v: 1, lines, phones }`: new lines, or translations added to earlier ones |
| `question` | `{ v: 1, question }`: a question the host approved |
| `state` | `{ v: 1, status }`: `open`, `ended` or `deleted` |

A message that misses a phone is not lost: the phone's next poll fetches
every line after the last one it holds. Approved questions come by message
only, so a phone or the stage also asks the room for them when it opens,
each time its live connection comes up and every 15 seconds while it is
down.

## Spending and limits

- Every translation call first reserves the most it can cost in the
  database, then settles to what OpenAI reports it used. The most is worked
  out from exactly the text the call sends (`budget.ts`): at most one token
  per UTF-8 byte of its instructions, input and answer format, plus an
  allowance for OpenAI's framing, and its `max_output_tokens`. A room stops
  translating at 0.50 US dollars and all rooms together at 0.75 US dollars
  a day. Lines still arrive in Arabic. Change the caps with
  `RAWI_MAJLIS_ROOM_CAP_USD` (at most 5) and `RAWI_MAJLIS_DAY_CAP_USD` (at
  most 20).
- A day is a UTC day. A call still running at midnight UTC (4 in the
  morning in the UAE) is reserved on one day and settled on the next, so
  the new day's total can be low by what that call did not use: about one
  US cent at most for each call, since the largest call (preparing 20
  clip lines of 1,000 characters into three languages) reserves 1.3 cents.
  Each room's own total is exact.
- The server trims each line and turns every run of spaces into one space.
  That text is what it stores, caches and sends for translation.
- Translations of a recorded clip's lines are kept in the server's store
  for the room that prepared them, so playing the clip again in that room
  costs nothing. Preparing a clip keeps them for another 24 hours. Each room
  keeps its own, so no host can plant a translation that another room
  would show; a new room prepares the clip again (about a third of a US
  cent for two minutes of speech). Shared translations exist only if the
  project's owner adds them, pinned, in the SQL editor.
- Supabase's free plan counts one message for each broadcast plus one for
  every phone that receives it, allows 100 a second for the whole project
  and includes 2 million a month. The Realtime server we test with
  (`v2.177.1`) checks that limit every 5 seconds, as the average per second
  over the last minute, so one line to 100 phones (101 messages at the same
  moment) is within it. A room broadcasts at most once every 400
  milliseconds. Since the limit counts for the whole project, the gap
  between broadcasts also grows with every other open room: it counts the
  phones seen in the last 150 seconds in all open rooms, plus 2 for each
  room sending (its big screen and the broadcast itself), and keeps them
  together to about 80 messages a second. One room with 100 phones waits
  about 1.28 seconds between broadcasts; two rooms with 90 phones each wait
  about 2.3 seconds each. The gap counts from when the last broadcast went
  out, so a slow translation cannot put two broadcasts back to back. Lines
  that finish closer together go out in one broadcast.
- The free plan also allows 200 live connections at once for the whole
  project, across all rooms: each phone and each big screen holds one. A
  phone past that number still gets every line by polling, a few seconds
  later.
- Limits per address are high, because a hall shares one Wi-Fi address:
  12,000 reads a minute, 2,000 joins, heartbeats, backfills and questions a
  minute,
  120 wrong codes in 10 minutes and 6 new rooms an hour. All rooms
  together may start 40 rooms a day.
- `OPENAI_MAJLIS_API_KEY` is a key of its own, so Majlis spending stays
  apart from the clip page's and can have its own hard monthly limit in
  OpenAI.

## Environment variables

| Name | Where | Notes |
| --- | --- | --- |
| `SUPABASE_URL` | Vercel, all targets | The project's address, for server code. |
| `NEXT_PUBLIC_SUPABASE_URL` | Vercel, all targets | The same address, given to pages for live lines. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Vercel, all targets | Safe to show. Phones use it for Realtime. |
| `SUPABASE_SECRET_KEY` | Vercel, Production only, Sensitive | Never in a browser. Without it the routes answer 503 `majlis_unavailable`, as on previews. |
| `OPENAI_MAJLIS_API_KEY` | Vercel, Production only, Sensitive | Without it lines go out in Arabic alone. |
| `RAWI_MAJLIS_MODEL` | Optional | Default `gpt-6-luna`. |
| `RAWI_MAJLIS_ROOM_CAP_USD`, `RAWI_MAJLIS_DAY_CAP_USD` | Optional | Spending caps, see above. |

## Running it locally

Tests and previews never use the live project. This runs the whole server
against a local copy of Supabase, with a stand-in for OpenAI. It needs
Docker. In the cloud sandbox, start Docker with `sudo dockerd &` first.

1. From the repo root, start the local Supabase copy. It applies every
   Majlis migration:

   ```bash
   bash apps/web/lib/majlis/tools/local-stack.sh
   ```

   To check the database rules (who can reach what, codes, pace, spending
   caps and the purge), run the checks in `supabase/tests/majlis.test.sql`:

   ```bash
   docker exec -i rawi-majlis-db psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/majlis.test.sql
   ```

   A room takes at most 1,000 phones. Two phones that join a room with one
   place left at the same moment need two database sessions to test, so
   they have a check of their own. One gets in, the other hears that the
   room is full:

   ```bash
   bash apps/web/lib/majlis/tools/join-race-check.sh
   ```

2. Start the gateway, which serves the copy at the same paths as a hosted
   project and writes the web app's settings to
   `/tmp/rawi-majlis-local/app.env`:

   ```bash
   node apps/web/lib/majlis/tools/local-gateway.mjs &
   ```

3. Start the OpenAI stand-in. It answers after 1 second, like a real call:

   ```bash
   node apps/web/lib/majlis/tools/openai-stand-in.mjs &
   ```

4. Build and start the web app with those settings. The build bakes in
   the `NEXT_PUBLIC_` values, and every start of the local copy makes new
   keys, so build again after restarting it:

   ```bash
   cd apps/web
   set -a; . /tmp/rawi-majlis-local/app.env; set +a
   export OPENAI_MAJLIS_API_KEY=stand-in-key OPENAI_BASE_URL=http://127.0.0.1:8790/v1
   pnpm build && pnpm exec next start -p 3100
   ```

5. In another terminal, run the load test with 100 phones:

   ```bash
   cd apps/web
   MAJLIS_LOAD_BASE_URL=http://127.0.0.1:3100 pnpm exec vitest run tests/majlis-load.test.ts
   ```

   The settings are at the top of `tests/majlis-load.test.ts`. Set
   `MAJLIS_LOAD_POLL_ONLY=1` to test polling alone,
   `MAJLIS_LOAD_JOIN_AT_ONCE=1` to have every phone join at the same
   moment, and `MAJLIS_LOAD_ROOMS=2` for two rooms at the same time, each
   with its own host and `MAJLIS_LOAD_PHONES` phones. The report counts
   Realtime messages the way Supabase does: the busiest second, the busiest
   one minute average as its server checks it (fewer than 12 counts at the
   start), and the busiest full minute.

6. Stop the copy with `bash apps/web/lib/majlis/tools/local-stack.sh stop`.

## Load test results

Run on 13 December 2026 against the local copy, built as for production,
with the OpenAI stand-in answering after 1 second. One host, 100 phones
reading Arabic, English, Hindi and Urdu in turn, one line every 2.5
seconds. The delay is from the host's page handing over a finished line to
a phone having it.

| Run | Lines | Delivered | Live / by polling | Delay p50 | p90 | p99 | Max |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Live connection | 30 | 3000 of 3000 | 3000 / 0 | 1.02 s | 1.03 s | 1.03 s | 1.03 s |
| No translation (every phone reads Arabic) | 30 | 3000 of 3000 | 3000 / 0 | 0.02 s | 0.02 s | 0.02 s | 0.02 s |
| Fast speech, a line every second | 40 | 4000 of 4000 | 4000 / 0 | 1.60 s | 2.16 s | 2.28 s | 2.29 s |
| Polling only, no live connection | 30 | 3000 of 3000 | 0 / 3000 | 2.16 s | 3.06 s | 3.35 s | 3.49 s |
| Realtime stopped for 20 seconds mid run | 40 | 4000 of 4000 | 2800 / 1200 | 1.03 s | 2.39 s | 3.28 s | 3.48 s |

Run again on 14 December 2026 after the review fixes (jitter on polls and
reconnects, reservations worked out from the exact text sent), same setup:

| Run | Lines | Delivered | Live / by polling | Delay p50 | p90 | p99 | Max |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Live connection | 30 | 3000 of 3000 | 2998 / 2 | 1.02 s | 1.03 s | 1.03 s | 1.03 s |
| Polling only, no live connection | 30 | 3000 of 3000 | 0 / 3000 | 2.12 s | 3.04 s | 3.35 s | 3.50 s |
| Realtime stopped for 20 seconds mid run | 40 | 4000 of 4000 | 2686 / 1314 | 1.02 s | 2.50 s | 3.27 s | 3.48 s |

In the live run, 2 deliveries reached a phone first through its slow
safety poll, a moment before the broadcast.

Since phones also ask the room for approved questions (when they open,
when their live connection comes up and every 15 seconds while it is
down), the outage run was repeated the same day: 4000 of 4000 delivered,
2720 live and 1280 by polling, delays 1.03 s, 2.70 s, 3.31 s and 3.47 s,
and all 100 phones live again by the end.

Almost all of the 1 second is the stand-in's translation time: with no
translation a line reaches 100 phones in about 20 milliseconds. With fast
speech, lines wait for the room's pace (with 100 phones, about 1.3 seconds
after the last broadcast went out), so some go out together in one broadcast. In
the outage run every phone was back on the live connection by the end.

Run again on 14 December 2026 after the pace changed to count from when
the last broadcast went out, same setup, 100 phones:

| Run | Lines | Delivered | Live / by polling | Delay p50 | p90 | p99 | Max |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Live connection | 30 | 3000 of 3000 | 3000 / 0 | 1.02 s | 1.03 s | 1.03 s | 1.03 s |
| Fast speech, a line every second | 40 | 4000 of 4000 | 3998 / 2 | 2.15 s | 3.05 s | 3.26 s | 3.26 s |
| Fast speech, all 100 phones joining in the same half second | 40 | 4000 of 4000 | 4000 / 0 | 2.20 s | 3.10 s | 3.30 s | 3.31 s |

With fast speech a line now waits about half a second longer in the middle
and about 1 second longer at worst than on 13 December, because each
broadcast waits the whole gap after the one before instead of overlapping
with the next translation. In the last run Supabase would count 1,818
messages: 18 broadcasts sent and 1,800 deliveries. The busiest second held
101 of them, one line reaching all 100 phones, and the busiest one minute
average was 43.3 a second. Joining and the heartbeats added 400 WebSocket
messages that Supabase's server does not count. Every phone stayed on the
live connection.

Two rooms at the same time, run on 14 December 2026: each with its own
host and 90 phones reading Arabic only, so no line waits for a translation
and both rooms send as fast as the pace allows, with a line every second in
both rooms for 80 seconds:

| Pace | Delivered | Live / by polling | Delay p50 | p90 | Max | Busiest minute | Busiest second |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Each room on its own, as before | 14400 of 14400 | 9540 / 4860 | 0.87 s | 6.20 s | 11.82 s | 121.3 a second | 182 |
| Over the whole project | 14400 of 14400 | 14400 / 0 | 1.14 s | 2.09 s | 2.36 s | 78.9 a second | 182 |

With each room paced on its own, the two rooms together passed the limit:
the local Realtime server logged `MessagePerSecondRateLimitReached` and
refused 46 of the 138 broadcasts with 429 Too Many Requests, so a third of
the deliveries reached phones only by polling, up to 12 seconds late. No
phone was disconnected. With the pace counted over the whole project, each
room waited 2.3 seconds between broadcasts, nothing was refused and every
line arrived live. The busiest minute is the average Supabase's server
checks (over the busiest full minute: 106.2 before, 78.9 now). The busiest
second held 182 messages in both runs, when both rooms broadcast in the
same second.

One room again with the pace over the whole project, the same day and
setup as the first 14 December runs (100 phones, so 1.28 seconds between
broadcasts):

| Run | Lines | Delivered | Live / by polling | Delay p50 | p90 | p99 | Max |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Live connection | 30 | 3000 of 3000 | 3000 / 0 | 1.02 s | 1.03 s | 1.03 s | 1.03 s |
| Fast speech, all 100 phones joining in the same half second | 40 | 4000 of 4000 | 4000 / 0 | 2.04 s | 3.03 s | 3.36 s | 3.36 s |

Counted as Supabase counts, the busiest second held 101 messages in both
runs, and the busiest one minute average was 40.4 and 42.9 a second.

Not covered by these runs: the hosted Supabase project and its Realtime
servers, real OpenAI calls, real phones on a hall's Wi-Fi, and Vercel's CDN.
