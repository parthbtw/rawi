# Live captions engine

`lib/live` turns the microphone (or a recorded clip) into Arabic caption
lines, one phrase at a time, using the speech service's existing
`POST /transcribe`. The live model has no streaming, so the engine does the
"live" part in the browser:

1. It records the microphone with Web Audio and brings the audio to 16 kHz.
2. It cuts the speech at the speaker's pauses (`cutter.ts`). A phrase that
   runs 12 seconds without a pause is cut at its quietest moment instead,
   and the words heard on both sides of that cut are joined once
   (`merge.ts`).
3. It sends each phrase as a 16 kHz mono WAV, at most two at a time, in
   order, and tries again when the connection or the model is away
   (`sender.ts`).
4. It places each caption line in session time and hands it out once.
   A line never changes after it is handed out.

Every number it runs on is in `tuning.ts`, with the reason for it.

## Use it from a screen

```tsx
"use client";

import { useEffect, useRef } from "react";
import { useLiveCaptioner, useLiveSnapshot } from "@/lib/live";

export function LiveCaptions({ asrUrl }: { asrUrl: string | null }) {
  const live = useLiveCaptioner({ asrUrl });
  const snapshot = useLiveSnapshot(live);
  const meter = useRef<HTMLMeterElement>(null);

  // The voice level changes every 20 ms: read it once per frame.
  useEffect(() => {
    let frame = 0;
    const tick = () => {
      if (meter.current) meter.current.value = live.getLevel();
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [live]);

  return (
    <>
      {/* Start inside the tap itself: iPhone Safari keeps audio silent otherwise. */}
      <button onClick={() => void live.start()}>Start</button>
      <button onClick={() => void live.stop()}>Stop</button>
      <meter ref={meter} min={0} max={1} />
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
- Keep the voice level out of React state. Read `getLevel()` in
  `requestAnimationFrame` for the voice meter, the logo and the gradient.
- `start()` asks `GET /health` first, which wakes a sleeping model. Nothing
  else in the engine calls the service, so the model wakes only when
  someone starts listening.
- One engine per screen. `useLiveCaptioner` releases the microphone, the
  screen lock and every timer on unmount.

## API

`createLiveCaptioner(options)` or `useLiveCaptioner(options)`. Options:

| Option | Meaning |
| --- | --- |
| `asrUrl` | Base address of the speech service. Without it (and without `transport`) `start()` ends in the error `no_service`. |
| `transport` | Replaces the two HTTP calls. Tests and saved captions pass their own `SpeechTransport`. |
| `keepAudio` | Keep the session as a 16 kHz WAV for `getRecording()` and the stop result. |
| `maxSeconds` | Stop by itself after this much audio (`endedBy: "max_length"`). |
| `wakeLock` | Keep the screen on while listening. On by default. |
| `cutter`, `sender` | Override numbers from `tuning.ts`. |
| `createSource`, `now` | For tests: a fake audio source and clock. |

Methods:

| Method | What it does |
| --- | --- |
| `start(request?)` | Starts a session. `{ kind: "microphone", options? }` (the default) or `{ kind: "clip", audio, playAloud? }`, where `audio` is a `Blob` or `ArrayBuffer`. |
| `stop()` | Stops listening, sends the open phrase and resolves with `{ lines, seconds, audio }` once the last captions are in (at most 3 minutes, for a model that is still waking). |
| `resume()` | After an interruption that needs a tap (`snapshot.needsTap`). |
| `cancel()` | Stops at once and drops captions still on their way. |
| `onLine(listener)` | Calls `listener` once per new final line, in order. Returns an unsubscribe function. A Majlis host sends lines to the room from here. |
| `getLevel()` | Voice level from 0 (the room) to 1. 0 when not listening. |
| `getLevelDb()` | The same as `{ level, room }` in dB against full scale. |
| `getElapsed()` | Seconds of audio heard in this session. |
| `getRecording()` | The session WAV when `keepAudio` is on, else `null`. |
| `subscribe`, `getSnapshot` | For `useSyncExternalStore`; `useLiveSnapshot` wraps them. |

The snapshot (`LiveSnapshot`) is replaced, never changed, so React can
compare it:

| Field | Meaning |
| --- | --- |
| `state` | `idle`, `starting`, `listening`, `interrupted`, `stopping`, `stopped` or `error`. |
| `error` | Why `start()` failed: `permission_denied`, `no_microphone`, `microphone_busy`, `insecure_context`, `unsupported`, `audio_failed`, `clip_unreadable` or `no_service`. The check page has wording for each. |
| `service` | `idle`, `waking` (the model is waking, can take minutes), `ready`, `offline`, `unreachable` or `unavailable`. |
| `modelId` | The model the service reports. |
| `phrase` | `{ start }` while someone is talking and the phrase is not cut yet, so a screen can show that Rawi is listening. |
| `pending` | Phrases cut and waiting for captions, with `waiting`, `sending` or `retrying`. |
| `lines` | Final lines `{ id, piece, start, end, text }`. Times are seconds of session audio (time while the phone paused the microphone is not counted). |
| `missed` | Phrases whose words were given up, with the reason. |
| `pieces`, `delay` | Per phrase timings and their summary (see below). |
| `wakeLock` | `on`, `off`, `unsupported` or `refused`. |
| `noSignal` | Audio arrives but is exactly zero: the system muted the microphone. |
| `needsTap` | The audio stopped and only a tap on `resume()` can start it again. |
| `endedBy` | `stop`, `clip_end` or `max_length`. |
| `captureKind` | `worklet`, or `script` on browsers without AudioWorklet. |

## Builds without the speech service

Preview builds are not on the speech service's list of allowed addresses,
and tests must never call it. Pass `transport: savedCaptionsTransport()`
instead: the microphone, the cutting and the timing run for real, and every
phrase is answered with the stub service's placeholder sentences after
about 0.9 seconds, with the model name `saved-captions`. `/listen/check`
starts this way on preview builds (Vercel sets `NEXT_PUBLIC_VERCEL_ENV` to
`preview` there) and when no service address is set, and has a switch for
it.

## For the Majlis host and the Voice card

- Majlis host: start the microphone, send each line from `onLine` to the
  room, show `snapshot.service` and `snapshot.phrase` to the host. The
  demo day backup is the same engine with `{ kind: "clip", audio }`: the
  clip plays in real time and goes through the same cutting and sending,
  and `endedBy` becomes `clip_end` at its end.
- Voice card: `useLiveCaptioner({ asrUrl, keepAudio: true, maxSeconds: 60 })`.
  `stop()` (or the 60 second limit) gives the lines and a 16 kHz mono WAV.

## Delay from the end of a phrase to its caption

Each piece reports, in milliseconds from the last voiced sound of the
phrase: the wait for the pause (`pauseWaitMs`), the time before the piece
went out (`queueMs`), the request (`requestMs`) and the total until the
caption was handed out (`delayMs`). Pieces that waited for a wake or the
connection are marked `waited` and left out of the summary (median, slowest
1 in 10, slowest).

Measured so far, with Chromium's fake microphone and the stub speech
service on the same machine: 0.49 to 0.56 seconds in all, of which about
0.5 seconds is the pause the engine waits to be sure a phrase ended. The
real model adds the upload and its own work; the live number comes from a
phone on `/listen/check`.

## iPhone notes

- The screen is kept on with the Screen Wake Lock API: Safari 16.4 and
  later, and in a web app added to the Home Screen from iOS 18.4. The lock
  is asked for again whenever the page comes back into view.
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
