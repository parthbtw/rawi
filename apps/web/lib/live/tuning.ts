// Every number the live caption engine runs on, in one place, with the
// reason for it. Times are in seconds unless the name says otherwise.

// The speech service decodes every upload to 16 kHz mono, so pieces are sent
// at that rate and nothing is resampled twice.
export const SAMPLE_RATE = 16_000;

// Loudness is judged in frames of 20 milliseconds, the frame the speech
// service uses in services/asr/rawi_asr/vad.py.
export const FRAME_SECONDS = 0.02;
export const FRAME_SAMPLES = Math.round(SAMPLE_RATE * FRAME_SECONDS);

export type CutterSettings = {
  // A frame is speech when it stands this far above the room. The speech
  // service uses the same margin, so a piece the engine sends as speech is
  // also speech to the service.
  aboveNoiseDb: number;
  // Frames quieter than this never count as speech (decibels against full
  // scale). Same value as the service.
  absoluteFloorDb: number;
  // Once a phrase has started, frames this much under the speech level
  // still count as voice, so quiet word endings do not end the phrase.
  releaseDb: number;
  // The room level is the quietest `noisePercentile` of the last
  // `noiseWindow` seconds. Speech always has short quiet gaps (between
  // words, in stop consonants), so the quietest twentieth of eight seconds
  // is the room even while someone talks without a break.
  noiseWindow: number;
  noisePercentile: number;
  // Speech starts when `onsetFrames` of the last `onsetWindowFrames` frames
  // are loud. One or two loud frames are a click or a tap on the phone.
  onsetFrames: number;
  onsetWindowFrames: number;
  // Audio kept before the first loud frame. First sounds such as h, f and
  // a glottal stop are quiet and come before the loud part of the word.
  preRoll: number;
  // Quiet audio kept after the last loud frame of a phrase, for the same
  // reason at the end of a word.
  tail: number;
  // A phrase with less loud audio than this is a knock or a click. It is
  // not sent.
  minSpeech: number;
  // A pause this long ends a phrase...
  pause: number;
  // ...and the pause needed shrinks to `shortPause` as the phrase grows
  // from `shrinkFrom` to `shrinkUntil` seconds, so long phrases are cut at
  // the next breath instead of waiting for a long silence.
  shortPause: number;
  shrinkFrom: number;
  shrinkUntil: number;
  // No piece is longer than this. Someone who talks without a pause of
  // `shortPause` is cut at the quietest moment instead.
  maxPiece: number;
  // The first piece of a session comes sooner, so the first caption shows
  // within seconds: its needed pause shrinks from `pause` to `shortPause`
  // as it grows from `firstShrinkFrom` to `firstShrinkUntil` seconds, and
  // it is never longer than `firstMaxPiece`. Later pieces follow the rules
  // above, which give the model longer phrases.
  firstShrinkFrom: number;
  firstShrinkUntil: number;
  firstMaxPiece: number;
  // A cut without a real pause can fall inside a word. Both pieces then
  // share this much audio on each side of the cut, so a word or a short
  // phrase that the cut falls in is heard whole by both, and the words
  // heard in both are joined once (see merge.ts).
  overlap: number;
};

export const DEFAULT_CUTTER_SETTINGS: CutterSettings = {
  aboveNoiseDb: 10,
  absoluteFloorDb: -55,
  releaseDb: 3,
  noiseWindow: 8,
  noisePercentile: 0.05,
  onsetFrames: 3,
  onsetWindowFrames: 5,
  preRoll: 0.3,
  tail: 0.3,
  minSpeech: 0.2,
  pause: 0.5,
  shortPause: 0.25,
  shrinkFrom: 3,
  shrinkUntil: 8,
  maxPiece: 12,
  firstShrinkFrom: 1,
  firstShrinkUntil: 3,
  firstMaxPiece: 5,
  overlap: 1,
};

// The pause that ends a phrase of `length` seconds; `first` for the first
// piece of a session.
export function pauseNeeded(length: number, settings: CutterSettings, first = false): number {
  const { pause, shortPause } = settings;
  const shrinkFrom = first ? settings.firstShrinkFrom : settings.shrinkFrom;
  const shrinkUntil = first ? settings.firstShrinkUntil : settings.shrinkUntil;
  if (length <= shrinkFrom) return pause;
  if (length >= shrinkUntil) return shortPause;
  const share = (length - shrinkFrom) / (shrinkUntil - shrinkFrom);
  return pause - share * (pause - shortPause);
}

export type SenderSettings = {
  // Pieces on their way to the service at the same time. The service
  // transcribes one clip at a time per GPU, so more would only wait there;
  // two hide the network time of one behind the work on the other.
  maxInFlight: number;
  // Modal answers a request that takes longer than 150 seconds with a
  // redirect a browser cannot follow, so every call stops a little earlier.
  requestTimeoutMs: number;
  // How long to wait before trying again after the service could not be
  // reached. The wait doubles up to the last value.
  retryDelaysMs: readonly number[];
  // A piece that failed with a server error is tried this many times in
  // all before its words are given up.
  maxAttempts: number;
  // The speech service lets an idle model sleep after 5 minutes. A piece
  // sent after a longer quiet spell first asks GET /health, which waits for
  // the model to wake, so the page can say why the caption is late.
  idleBeforeRecheckMs: number;
  // Audio waiting to be sent while the connection or the model is away.
  // Past this, the oldest waiting piece is given up so memory stays bounded.
  maxQueuedSeconds: number;
};

export const DEFAULT_SENDER_SETTINGS: SenderSettings = {
  maxInFlight: 2,
  requestTimeoutMs: 145_000,
  retryDelaysMs: [1_000, 2_000, 4_000, 8_000, 15_000],
  maxAttempts: 3,
  idleBeforeRecheckMs: 4.5 * 60 * 1000,
  maxQueuedSeconds: 10 * 60,
};

// The microphone is treated as stopped by the system (screen locked, a
// phone call, another app took it) when no audio arrived for this long.
export const STALL_MS = 1_500;
// Audio that is exactly zero for this long means the system muted the
// microphone. A real microphone always hears a little noise.
export const DIGITAL_SILENCE_MS = 3_000;
// After the page comes back into view, the engine waits this long for the
// microphone to start again on its own before it asks for a tap.
export const AUTO_RESUME_MS = 2_000;
// Audio buffers already on their way when an interruption comes can still
// arrive for a moment after it. Sound in this window does not count as the
// microphone coming back.
export const INTERRUPT_GRACE_MS = 300;
// Stop waits at most this long for the last captions. A sleeping model can
// take minutes to wake.
export const STOP_DEADLINE_MS = 180_000;
// A recording kept for a Voice card is at most this long.
export const MAX_KEPT_AUDIO_SECONDS = 10 * 60;

// A session stops by itself after this many seconds of audio without
// speech, so a phone left listening does not hold the microphone, and room
// noise cannot keep the speech service busy. The screen says why it stopped
// and starts again with a tap. Easy to change; a screen can also pass its
// own value (LiveOptions.quietStopSeconds).
export const QUIET_STOP_SECONDS = 2 * 60;
// A session also stops by itself after this many seconds of audio in all,
// for the same reason. A Majlis host can pass its own (LiveOptions.maxSeconds).
export const SESSION_LIMIT_SECONDS = 30 * 60;
