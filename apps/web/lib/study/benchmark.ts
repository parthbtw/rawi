// The numbers the results page shows, copied from docs/benchmark.md and kept
// as text so they print exactly as published. tests/study/benchmark.test.ts
// reads docs/benchmark.md and fails if any number here differs from it.

export type TestSetId = "mixat" | "casablanca" | "heritage";

export type TestSet = {
  /** The name used in the tables of docs/benchmark.md. */
  name: string;
  clips: number;
};

export const TEST_SETS: Record<TestSetId, TestSet> = {
  mixat: { name: "Mixat test", clips: 1585 },
  casablanca: { name: "Casablanca Emirati test", clips: 813 },
  heritage: { name: "Heritage test (synthetic speech, not checked by a native speaker)", clips: 156 },
};

/** The frozen revision of the fine-tuned model, as the tables of docs/benchmark.md name it. */
export const RAWI_REVISION = "13b28de7bbe8";
export const RAWI = `Rawi fine-tuned (revision ${RAWI_REVISION})`;
export const VERSION_0 = "Cohere Transcribe 2.0";

export type ScoreRow = {
  model: string;
  set: TestSetId;
  /** WER % with a standalone "and" joined (metric version 3). */
  wer: string;
  /** WER % plain, the rules of metric version 1. */
  werPlain: string;
  cer: string;
  /** Distinctive heritage terms, matched of total. */
  heritage: string;
  clips: number;
};

/** The table under "Results under metric version 3", in its order: best WER first in each set. */
export const RESULTS_V3: readonly ScoreRow[] = [
  { model: RAWI, set: "mixat", wer: "11.9", werPlain: "12.5", cer: "3.6", heritage: "1 of 1", clips: 1585 },
  { model: VERSION_0, set: "mixat", wer: "16.0", werPlain: "16.5", cer: "6.2", heritage: "0 of 1", clips: 1585 },
  { model: "Cohere Transcribe 2.0 Nano", set: "mixat", wer: "17.2", werPlain: "17.6", cer: "6.9", heritage: "0 of 1", clips: 1585 },
  { model: "OpenAI gpt-transcribe (API)", set: "mixat", wer: "17.7", werPlain: "18.1", cer: "7.0", heritage: "0 of 1", clips: 1585 },
  { model: "Cohere Transcribe Arabic 07-2026", set: "mixat", wer: "19.7", werPlain: "21.3", cer: "9.5", heritage: "0 of 1", clips: 1585 },
  { model: "Whisper large-v3", set: "mixat", wer: "25.2", werPlain: "25.8", cer: "12.6", heritage: "0 of 1", clips: 1585 },
  { model: "Whisper large-v3-turbo", set: "mixat", wer: "26.5", werPlain: "26.9", cer: "13.6", heritage: "0 of 1", clips: 1585 },
  { model: RAWI, set: "casablanca", wer: "22.6", werPlain: "24.1", cer: "7.0", heritage: "6 of 10", clips: 813 },
  { model: VERSION_0, set: "casablanca", wer: "30.7", werPlain: "37.3", cer: "9.6", heritage: "2 of 10", clips: 813 },
  { model: "Cohere Transcribe Arabic 07-2026", set: "casablanca", wer: "34.3", werPlain: "40.4", cer: "12.4", heritage: "3 of 10", clips: 813 },
  { model: "OpenAI gpt-transcribe (API)", set: "casablanca", wer: "36.8", werPlain: "42.6", cer: "15.1", heritage: "5 of 10", clips: 813 },
  { model: "Cohere Transcribe 2.0 Nano", set: "casablanca", wer: "39.7", werPlain: "45.3", cer: "15.8", heritage: "5 of 10", clips: 813 },
  { model: "Whisper large-v3", set: "casablanca", wer: "61.6", werPlain: "65.4", cer: "39.4", heritage: "4 of 10", clips: 813 },
  { model: "Whisper large-v3-turbo", set: "casablanca", wer: "71.1", werPlain: "74.6", cer: "45.0", heritage: "4 of 10", clips: 813 },
  { model: RAWI, set: "heritage", wer: "4.4", werPlain: "4.4", cer: "0.9", heritage: "181 of 191", clips: 156 },
  { model: VERSION_0, set: "heritage", wer: "9.9", werPlain: "10.4", cer: "2.1", heritage: "134 of 191", clips: 156 },
];

export type SecondReferenceRow = { model: string; wer: string; cer: string };

/** The same Mixat transcripts scored against Mixat's second reference (English words in Arabic letters). */
export const SECOND_REFERENCE: readonly SecondReferenceRow[] = [
  { model: RAWI, wer: "17.9", cer: "9.2" },
  { model: VERSION_0, wer: "18.8", cer: "8.4" },
  { model: "Cohere Transcribe 2.0 Nano", wer: "19.4", cer: "8.4" },
  { model: "OpenAI gpt-transcribe (API)", wer: "19.6", cer: "8.5" },
  { model: "Cohere Transcribe Arabic 07-2026", wer: "21.0", cer: "10.4" },
  { model: "Whisper large-v3", wer: "26.1", cer: "12.5" },
  { model: "Whisper large-v3-turbo", wer: "27.1", cer: "13.1" },
];

/** Why Rawi's CER is higher against the second reference, from "The result of the final test scoring". */
export const LATIN_LETTERS = {
  /** Words in Latin letters in Mixat's first reference, and the clips that hold them. */
  words: 2584,
  clips: 818,
  rawiInLatin: 2361,
  version0InLatin: 1703,
  /** CER in those clips against the second reference and against the first. */
  cerSecond: { rawi: "14.6", version0: "12.2" },
  cerFirst: { rawi: "4.2", version0: "8.2" },
  /** The other clips, where the two references are nearly the same. */
  otherClips: 767,
  cerOther: { rawi: "2.9", version0: "3.9" },
} as const;

/** The rule for keeping the fine-tuned model, and its one result. */
export const GO_NO_GO = {
  fixedOn: "2026-12-12",
  scoredOn: "2026-12-13",
  mixat: { version0: "16.021", version0Errors: 6574, rawi: "11.880", rawiErrors: 4875, words: 41034 },
  casablanca: { version0: "30.731", version0Errors: 2503, rawi: "22.627", rawiErrors: 1843, words: 8145 },
} as const;

/** "Heritage terms, before and after". */
export const HERITAGE = {
  clips: 156,
  terms: 191,
  version0: 134,
  rawi: 181,
  words: 1053,
  rawiErrors: 46,
  trainingClips: 432,
  trainingSentences: 144,
} as const;

export const BENCHMARK_URL = "https://github.com/parthbtw/rawi/blob/main/docs/benchmark.md";

export function rowsOf(set: TestSetId): ScoreRow[] {
  return RESULTS_V3.filter((row) => row.set === set);
}
