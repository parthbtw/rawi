// Hands a recording from one screen to the next inside the app, for
// example from Listen ("Stop, then save as a Voice card") or the recorder
// on Home to the Voice card screens. It lives in memory only: a reload or
// a new tab starts without it, and the screen that takes it is the only
// one that gets it. Nothing here is stored or sent anywhere.

export type HeardLine = { id: number; start: number; end: number; text: string };

export type HeardRecording = {
  // Final caption lines, times in seconds from the start of `audio`.
  lines: readonly HeardLine[];
  // 16 kHz mono 16 bit WAV.
  audio: Blob;
  // Seconds of audio in `audio`.
  seconds: number;
  // The model that wrote the lines, as the speech service named it.
  modelId: string | null;
  // The screen it came from. Nothing reads it to decide anything yet.
  from: "listen" | "home";
};

let waiting: HeardRecording | null = null;

export function handOverRecording(recording: HeardRecording): void {
  waiting = recording;
}

// The recording handed over, once. The next call answers null.
export function takeRecording(): HeardRecording | null {
  const recording = waiting;
  waiting = null;
  return recording;
}

// Whether a recording waits, without taking it.
export function hasRecording(): boolean {
  return waiting !== null;
}
