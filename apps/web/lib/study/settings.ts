// The one setting that names the general model of the listener study. Its
// captions come from the bake-off run, saved on Drive as
// MyDrive/rawi/bakeoff/mixat_test/<key>/transcripts.jsonl, one line per clip
// with clip_id, reference and hypothesis.
//
// Chosen by Parth on 14 December 2026: OpenAI gpt-transcribe (model id
// `gpt-transcribe`, checked in OpenAI's documentation that day), the general
// speech AI people really use. The study never changes it after the first
// person has taken part.

export type StudyModel = {
  /** Folder name of its transcripts in the bake-off results. */
  key: string;
  /** Name as on docs/benchmark.md. */
  label: string;
  /** Its joined WER on Mixat test under metric version 3, from docs/benchmark.md. */
  mixatWer: string;
};

export const GENERAL_MODEL: StudyModel = {
  key: "openai-gpt-transcribe",
  label: "OpenAI gpt-transcribe (API)",
  mixatWer: "17.7",
};

export const RAWI_MODEL: StudyModel = {
  key: "ft--parthbtw--rawi-emirati-asr--13b28de7bbe8",
  label: "Rawi fine-tuned (revision 13b28de7bbe8)",
  mixatWer: "11.9",
};

/** The two kinds of captions a clip can be shown with. */
export type Condition = "general" | "rawi";
