// "Stop, then save as a Voice card": the part of a Listen session a Voice
// card can hold. A card holds at most a minute, and the engine keeps only
// the first minute of the session (keepSeconds), so the card is that minute
// cut at the end of its last whole line. The Voice card screens take it
// from lib/live/handoff.ts and check it again with their own rules.

import type { HeardLine } from "@/lib/live";

// The longest Voice card, in seconds. The server takes up to 60.5.
export const CARD_SECONDS = 60;
// Audio kept after the last whole line, so its last word is not clipped.
export const CARD_TAIL_SECONDS = 0.5;

const WAV_HEADER_BYTES = 44;

export type CardPart = {
  lines: HeardLine[];
  audio: Blob;
  seconds: number;
};

// Seconds the card's audio would end at, or null when no whole line ends
// inside the kept audio. `heard` is the seconds of audio kept.
export function cardEnd(lines: readonly HeardLine[], heard: number): number | null {
  const limit = Math.min(heard, CARD_SECONDS);
  let last: number | null = null;
  for (const line of lines) {
    if (line.text.trim() !== "" && line.end <= limit && (last === null || line.end > last)) {
      last = line.end;
    }
  }
  return last === null ? null : Math.min(limit, last + CARD_TAIL_SECONDS);
}

// The lines a card made now would hold.
export function cardLines(lines: readonly HeardLine[], heard: number): HeardLine[] {
  const end = cardEnd(lines, heard);
  if (end === null) return [];
  return lines
    .filter((line) => line.text.trim() !== "" && line.end <= end)
    .map(({ id, start, end: lineEnd, text }) => ({ id, start, end: lineEnd, text }));
}

// The card's lines and its audio, the recording cut at the card's end.
// Null when nothing fits or the recording cannot be read.
export async function cardPart(
  lines: readonly HeardLine[],
  recording: Blob | null,
): Promise<CardPart | null> {
  if (recording === null || recording.size <= WAV_HEADER_BYTES) return null;
  const bytes = new Uint8Array(await recording.arrayBuffer());
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (offset: number) => String.fromCharCode(...bytes.subarray(offset, offset + 4));
  if (tag(0) !== "RIFF" || tag(8) !== "WAVE" || tag(36) !== "data") return null;
  const sampleRate = view.getUint32(24, true);
  const blockAlign = view.getUint16(32, true);
  if (sampleRate <= 0 || blockAlign <= 0) return null;
  const dataBytes = Math.min(view.getUint32(40, true), bytes.length - WAV_HEADER_BYTES);
  const heard = dataBytes / blockAlign / sampleRate;

  const end = cardEnd(lines, heard);
  if (end === null) return null;
  const keepBytes = Math.min(dataBytes, Math.round(end * sampleRate) * blockAlign);

  const out = new Uint8Array(WAV_HEADER_BYTES + keepBytes);
  out.set(bytes.subarray(0, WAV_HEADER_BYTES), 0);
  out.set(bytes.subarray(WAV_HEADER_BYTES, WAV_HEADER_BYTES + keepBytes), WAV_HEADER_BYTES);
  const outView = new DataView(out.buffer);
  outView.setUint32(4, 36 + keepBytes, true);
  outView.setUint32(40, keepBytes, true);

  return {
    lines: cardLines(lines, heard),
    audio: new Blob([out], { type: "audio/wav" }),
    seconds: keepBytes / blockAlign / sampleRate,
  };
}
