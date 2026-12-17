# Live captions engine

`lib/live` turns the microphone (or a recorded clip) into Arabic caption
lines, one phrase at a time, using the speech service's existing
`POST /transcribe`. The live model has no streaming, so the engine does the
"live" part in the browser:

1. It records the microphone with Web Audio and brings the audio to 16 kHz.
2. It cuts the speech at the speaker's pauses (`cutter.ts`). A phrase that
   runs 12 seconds without a pause is cut at its quietest moment instead,
   and the words heard on both sides of that cut are joined once
   (`merge.ts`). The first phrase of a session is cut sooner, at a shorter
   pause or after 5 seconds at most, so the first caption shows within
   seconds of the first words.
3. It sends each phrase as a 16 kHz mono WAV, at most two at a time, in
   order, and tries again when the connection or the model is away
   (`sender.ts`).
4. It places each caption line in session time and hands it out once.
   A line never changes after it is handed out.

Around that it gives a screen what it needs to look alive: a loudness feed
for the voice meter and the gradient, one word for what is happening now
(for the logo as loader), the arrival time of every line and a plan for
revealing its words (`reveal.ts`), and the microphone permission before the
first tap (`permission.ts`).

Every number it runs on is in `tuning.ts`, with the reason for it.

## Use it from a screen

```tsx
"use client";

import { useEffect, useRef } from "react";
import { useLiveCaptioner, useLiveSnapshot, useLoudness } from "@/lib/live";

export function LiveCaptions({ asrUrl }: { asrUrl: string | null }) {
  const live = useLiveCaptioner({ asrUrl });
  const snapshot = useLiveSnapshot(live);
  const meter = useRef<HTMLMeterElement>(null);

  // A sleeping model can take minutes: start waking it as the screen opens.
  useEffect(() => live.warmUp(), [live]);

  // Loudness comes 50 times a second: write it to the page, not to state.
  useLoudness(live, (frame) => {
    if (meter.current) meter.current.value = frame.level;
  });

  return (
    <>
      {/* Start inside the tap itself: iPhone Safari keeps audio silent otherwise. */}
      <button onClick={() => void live.start()}>Start</button>
      <button onClick={() => void live.stop()}>Stop</button>
      <meter ref={meter} min={0} max={1} />
      <p>{snapshot.activity}</p>
      <ol>
        {snapshot.lines.map((line) => (
          <li key={line.id} dir="rtl" lang="ar">
            {line.text}
          </li>
        ))}
      </ol>
    </>
  );
}
```

Pass the speech service address from a server page, as
`app/listen/check/page.tsx` does with `NEXT_PUBLIC_ASR_URL`.
`/listen/check` is a plain working example of every feature below.

Rules for callers:

- Call `start()` and `resume()` straight from the tap handler, before any
  `await`. The audio context is made inside that call.
- Keep the loudness out of React state. Take it from `useLoudness` (or
  `onLoudness`), or read `getLoudness()` in `requestAnimationFrame`.
- Only two calls wake the model: `warmUp()`, which a screen calls as it
  opens (Listen, starting a Majlis, a Voice card), and `start()`, which asks
  `GET /health` first. Nothing in the engine keeps the model awake by
  itself.
- One engine per screen. `useLiveCaptioner` releases the microphone, the
  screen lock and every timer on unmount.

## API

`createLiveCaptioner(options)` or `useLiveCaptioner(options)`. Options:

| Option | Meaning |
| --- | --- |
| `asrUrl` | Base address of the speech service. Without it (and without `transport`) `start()` ends in the error `no_service`. |
| `transport` | Replaces the two HTTP calls. Tests and saved captions pass their own `SpeechTransport`. |
| `keepAudio` | Keep the session as a 16 kHz WAV for `getRecording()` and the stop result. |
| `keepSeconds` | With `keepAudio`: keep only this many seconds from the start of the session, for example 60 for a Voice card made from Listen. Left out, the session limit, at most 10 minutes (`MAX_KEPT_AUDIO_SECONDS`). Listening goes on past it. |
| `maxSeconds` | Stop by itself after this much audio (`endedBy: "max_length"`). Left out, 30 minutes (`SESSION_LIMIT_SECONDS`); `null` (or 0) for no limit. |
| `quietStopSeconds` | Stop by itself after this much audio without speech (`endedBy: "no_speech"`). Left out, 2 minutes (`QUIET_STOP_SECONDS`); `null` (or 0) to keep listening. |
| `wakeLock` | Keep the screen on while listening. On by default. |
| `cutter`, `sender` | Override numbers from `tuning.ts`. |
| `createSource`, `now` | For tests: a fake audio source and clock. |

Methods:

| Method | What it does |
| --- | --- |
| `warmUp()` | Asks `GET /health` before any session, so a sleeping model starts waking as the screen opens. Shows the answer in `service` and `activity`. Asks again only while the model is still waking (a request that timed out), stops at the first answer, and does nothing while a session runs. It never keeps the model awake. After 4.5 minutes without a session, `ready` turns back to `idle` because the model may be asleep again. |
| `start(request?)` | Starts a session. `{ kind: "microphone", options? }` (the default) or `{ kind: "clip", audio, playAloud? }`, where `audio` is a `Blob` or `ArrayBuffer`. |
| `stop()` | Stops listening, sends the open phrase and resolves with `{ lines, seconds, audio }` once the last captions are in (at most 3 minutes, for a model that is still waking). |
| `resume()` | After an interruption that needs a tap (`snapshot.needsTap`). |
| `cancel()` | Stops at once and drops captions still on their way. |
| `onLine(listener)` | Calls `listener` once per new final line, in order. Returns an unsubscribe function. A Majlis host sends lines to the room from here. |
| `onLoudness(listener)` | Calls `listener` with a `LoudnessFrame` every 20 ms while audio flows, and once with a silent frame when it stops (pause or stop). Returns an unsubscribe function. `useLoudness(live, listener)` does the same in a component. |
| `getLoudness()` | The latest `LoudnessFrame`. |
| `getLevel()` | The `level` of the latest frame: 0 (the room) to 1. |
| `getElapsed()` | Seconds of audio heard in this session. |
| `getRecording()` | The session WAV when `keepAudio` is on, else `null`. |
| `subscribe`, `getSnapshot` | For `useSyncExternalStore`; `useLiveSnapshot` wraps them. |

The snapshot (`LiveSnapshot`) is replaced, never changed, so React can
compare it:

| Field | Meaning |
| --- | --- |
| `state` | `idle`, `starting`, `listening`, `interrupted`, `stopping`, `stopped` or `error`. |
| `activity` | What is happening now, in one word (see below). |
| `error` | Why `start()` failed: `permission_denied`, `no_microphone`, `microphone_busy`, `insecure_context`, `unsupported`, `audio_failed`, `clip_unreadable` or `no_service`. The check page has wording for each. |
| `service` | `idle`, `waking` (the model is waking, can take minutes), `ready`, `offline`, `unreachable` or `unavailable`. |
| `serviceSince` | When `service` last changed, in `performance.now()` time, so a screen can say more once a wake runs long. |
| `modelId` | The model the service reports. |
| `phrase` | `{ start }` while someone is talking and the phrase is not cut yet, so a screen can show that Rawi is listening. |
| `pending` | Phrases cut and waiting for captions, with `waiting`, `sending` or `retrying`. |
| `lines` | Final lines `{ id, piece, start, end, text, arrivedAt }`. `start` and `end` are seconds of session audio (time while the phone paused the microphone is not counted). `arrivedAt` is when the line arrived, in `performance.now()` time; lines of one piece share it. |
| `missed` | Phrases whose words were given up, with the reason. |
| `pieces`, `delay` | Per phrase timings and their summary (see below). |
| `wakeLock` | `on`, `off`, `unsupported` or `refused`. |
| `noSignal` | Audio arrives but is exactly zero: the system muted the microphone. |
| `needsTap` | The audio stopped and only a tap on `resume()` can start it again. |
| `endedBy` | `stop`, `clip_end`, `max_length` or `no_speech`. The lines stay in the snapshot until the next `start()`. |
| `captureKind` | `worklet`, or `script` on browsers without AudioWorklet. |

## Activity: the logo and the status line

`snapshot.activity` sums up `state`, `service`, `phrase` and `pending` in
one word. A problem with the session comes first, then someone speaking
(so the logo follows the voice even while the model wakes or the
connection is away), then the speech service, then captions on their way.

| Activity | When | The logo, as suggested |
| --- | --- | --- |
| `off` | No session, and the model was not asked for (or not for 4.5 minutes). | Still and open. |
| `ready` | No session, and the model answered. | Still and open. |
| `waking` | The model is waking: after `warmUp()`, or in a session while nobody speaks. | Loading. |
| `starting` | Asking for the microphone, or loading the clip. | Loading. |
| `listening` | Listening; nobody speaks and no caption is on its way. | Voice meter (flat in silence). |
| `hearing` | Someone speaks now. | Voice meter. |
| `captioning` | Nobody speaks; captions are on their way. | Loading, until the caption lands. |
| `paused` | The phone stopped the audio. `needsTap` says if a tap is needed. | Folded. |
| `no_connection` | The service cannot be reached (`service` says why). Audio is kept and captioned when it answers, for up to 10 minutes of audio. | Folded. |
| `finishing` | Stopped; the last captions are on their way. | Loading. |
| `error` | `start()` failed; `error` says why. | Folded. |

The words for each are under `listen.*` in the interface strings.

## Loudness: the voice meter and the gradient

Every 20 ms frame gives a `LoudnessFrame`:

| Field | Meaning | For |
| --- | --- | --- |
| `level` | The voice above the room, 0 (the room) to 1 (30 dB above it). Rises at once, falls over about 160 ms. | A voice meter that ignores a noisy room. |
| `glow` | The same, followed slowly (about 150 ms up, 650 ms down). | The glow of the living gradient. |
| `rms` | Root mean square of the frame, samples from -1 to 1, not smoothed. | The logo: `markRef.current?.setLoudness(frame.rms)`. The mark smooths and maps -55 to -12 dB itself. |
| `db`, `roomDb` | The frame and the room in dB against full scale. | Readouts. |
| `speaking` | A phrase is open. | Showing that Rawi is listening. |

The mark maps absolute loudness, so in a loud room it moves without
speech. If that shows on a phone, drive it with
`setAngle(45 * frame.level)` instead, which follows the voice above the
room.

## Captions that appear word after word

Lines arrive one phrase at a time, usually 0.5 to 2.5 seconds after the
phrase ends. `CaptionReveal` (in `reveal.ts`) plans when each word of a
line starts to go from blurred to sharp, from the design tokens
`motion.captionWord` (180 ms) and `motion.captionWordGap` (60 ms):

- the words of a line follow one another a gap apart, and lines that
  arrive together follow one another in order;
- after a burst (the model woke up, or the connection came back) no line
  waits more than 600 ms to begin;
- a line that arrived long ago (a screen opened later) is sharp at once.

Lay each line out with its full text from the first frame and change only
opacity and blur, so a final line never moves or changes size. Split the
words with `captionWords(text)`, as the plan does. With reduced motion,
keep the timing and drop the blur.

`snapshot.phrase` (someone is speaking) and `snapshot.pending` (phrases on
their way, with their audio times) are there for a placeholder before the
words arrive, such as a blurred line that holds the place.

At a cut without a pause (a phrase longer than 12 seconds, or 5 for the
first phrase), both pieces hear the 2 seconds around the cut, so a word or
a short phrase that the cut falls in is heard whole on both sides. The
words of the piece before are shown as soon as it comes back, except those
that may lie in those 2 seconds: they wait for the next piece. The model
can split those seconds over two lines on either side, so the waiting words
can come from two lines, and they are matched against every line of the
next piece that starts in that audio. Each word heard twice shows once.
When no word agrees, the shared audio is split at the cut by the words'
estimated times, so each word shows from the piece that heard it on its
side of the cut.

A sentence that the cut falls in shows as one line where it can. When no
more than 3 seconds of an unfinished sentence would show before the shared
audio, that sentence waits whole: a line that runs into that audio is split
after the last sentence it ends before it, or waits whole when it ends
none. A sentence that has run longer shows its first words at once. The
waiting words that end no sentence open the next piece's first line.

## Microphone permission before the first tap

`microphonePermission()` answers `granted`, `prompt`, `denied` or
`unknown`; `watchMicrophonePermission(listener)` also tells every change.
Safari 16, Chrome 64 and Firefox 132 answer. iPhone Safari asks again
after a reload, and a Home Screen web app can ask again after the screen
was locked, so `prompt` there is normal. `denied` is the one to explain
before anyone taps (the check page has the iPhone steps).

## Builds without the speech service

Preview builds are not on the speech service's list of allowed addresses,
and tests must never call it. Pass `transport: savedCaptionsTransport()`
instead: the microphone, the cutting and the timing run for real, and every
phrase is answered with the stub service's placeholder sentences after
about 0.9 seconds, with the model name `saved-captions`. `/listen/check`
starts this way on preview builds (Vercel sets `NEXT_PUBLIC_VERCEL_ENV` to
`preview` there) and when no service address is set, and has a switch for
it.

## Sessions stop by themselves

So that a phone left listening neither holds the microphone nor lets room
noise keep the speech service busy, a session stops by itself after 2
minutes of audio without speech (`endedBy: "no_speech"`) and after 30
minutes of audio in all (`endedBy: "max_length"`). The last captions still
come in. A screen says why it stopped and offers Start again; `start()`
begins a new session. Both numbers are in `tuning.ts`
(`QUIET_STOP_SECONDS`, `SESSION_LIMIT_SECONDS`), and a screen can pass its
own through `quietStopSeconds` and `maxSeconds`.

## For the Majlis host and the Voice card

- Majlis host: call `warmUp()` when the host opens the room, start the
  microphone, send each line from `onLine` to the room, show
  `snapshot.activity` to the host. A gathering can outlast 30 minutes:
  pass the room's own `maxSeconds` (or `null`). The
  demo day backup is the same engine with `{ kind: "clip", audio }`: the
  clip plays in real time and goes through the same cutting and sending,
  and `endedBy` becomes `clip_end` at its end.
- Voice card: `useLiveCaptioner({ asrUrl, keepAudio: true, maxSeconds: 60 })`,
  with `warmUp()` when the recorder opens. `stop()` (or the 60 second
  limit) gives the lines and a 16 kHz mono WAV.
- Handing a recording to another screen: `handoff.ts`. One screen calls
  `handOverRecording({ lines, audio, seconds, modelId, from })` right
  before it navigates; the next screen calls `takeRecording()` once as it
  opens, in an effect, and keeps the answer only when it is not null
  (effects run twice in development, and again when a kept page shows).
  It lives in memory only: a reload or a new tab starts with nothing, so
  the screen that takes it must also work without it. `hasRecording()`
  looks without taking.
- Voice card from Listen: Listen keeps the first minute
  (`keepSeconds: 60`) while it listens on. After Stop it cuts that minute
  at the end of its last whole line, plus half a second
  (`app/listen/card.ts`), and "Save as Voice card" passes it on with
  `handOverRecording()` before it opens `/card/new`. The card screen calls
  `takeRecording()` once as it opens. `handoff.ts` keeps it in memory only:
  a reload or a new tab starts without it, and nothing is stored or sent.
  Its lines carry numeric ids and times in seconds from the start of that
  audio. Saved captions are placeholders, so they never make a card.

## The Listen screen

`app/listen` puts the engine together with the design system
(`components/ui`): the mark is the voice meter (`Mark state="meter"`) and
the loading state, the `homeTop` gradient glows with the voice, captions
come in `CaptionList` and `CaptionLine` with their heritage words marked,
new heritage words fly to the passport icon (`flyTo`) and go into the Word
passport (`collect(ids, "listen")`, once per final line, never for saved
captions), and states show as `Banner`s over the controls.

English comes from `POST /api/translate`, which lets one address make
1,200 requests that reach OpenAI in 10 minutes, shared by the phones on one
Wi-Fi. `app/listen/translation.ts` asks for each phrase's English as soon
as the phrase is final, one request at a time, from a budget of 20 that
refills by one every 3.6 seconds: at most 186 requests in 10 minutes, so 5
phones on one Wi-Fi fit with room for `/clip` sessions. One person talking
normally finishes a phrase every 3 to 5 seconds and never empties it. A
long burst of fast speech can, and then the lines that wait go together in
the next request (at most 20 lines and 6,000 characters), at most 3.6
seconds later. A 429 `rate_limited` waits as long as it asks and says why,
a lost connection backs off from 5 to 60 seconds, and a server without
translation turns English off for the session. When the route's spending
cap for the day, or the phone's network's share of it, is used up (429
`daily_limit`), English stops for the session, the captions carry on in
Arabic and a note says why. Each request carries the line said just before
its first line as `context`, so the translator keeps a name after "I am" or
"my name is" and a meaning that runs across lines. Every number
is at the top of that file.

## Delay from the end of a phrase to its caption

Each piece reports, in milliseconds from the last voiced sound of the
phrase: the wait for the pause (`pauseWaitMs`), the time before the piece
went out (`queueMs`), the request (`requestMs`) and the total until the
caption was handed out (`delayMs`). When a long phrase is cut without a
pause, the last words of a piece wait for the next piece (both heard them),
so that piece's delay runs until those words show. Pieces that waited for a
wake or the connection are marked `waited` and left out of the summary
(median, slowest 1 in 10, slowest).

Measured so far, with Chromium's fake microphone and the stub speech
service on the same machine: 0.49 to 0.56 seconds in all, of which about
0.5 seconds is the pause the engine waits to be sure a phrase ended. The
real model adds the upload and its own work; the live number comes from a
phone on `/listen/check`.

## iPhone notes

- The screen is kept on with the Screen Wake Lock API: Safari 16.4 and
  later, and in a web app added to the Home Screen from iOS 18.4. The lock
  is asked for again whenever the page comes back into view. Safari has
  refused that request outside a tap (WebKit bug 255363), so a refused or
  lost lock is asked for again at the next tap on the page.
- When the screen locks or a call comes in, iPhone Safari stops the
  microphone. The engine sends the phrase that was cut off, shows
  `interrupted`, waits two seconds for the audio to come back by itself
  when the page is visible again, and otherwise sets `needsTap`.
- The browser's own voice processing (echo cancellation, noise suppression,
  automatic volume) is left as the browser sets it. `MicrophoneOptions`
  can turn each off; the check page has a switch to compare.
- A clip played aloud asks Safari for `playback` audio through
  `navigator.audioSession`, so it should play with the ring switch on
  silent. Not yet checked on a phone.
