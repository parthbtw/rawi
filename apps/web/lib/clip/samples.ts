// The built-in sample clips. Audio never goes into git: the files live in a
// storage bucket, and NEXT_PUBLIC_SAMPLES_BASE_URL is the public address of
// the folder that holds them.

export type SampleSource = "synthetic" | "mixat";

export type SampleClip = {
  id: string;
  title: string;
  // File name inside the samples folder.
  file: string;
  source: SampleSource;
};

export const SAMPLE_CLIPS: SampleClip[] = [
  // Three sentences of the heritage test set, voiced by two Emirati Arabic
  // text to speech voices and joined end to end. Each holds one heritage
  // term. The older clip `heritage-1.wav` stays in the sample store only.
  {
    id: "heritage-2",
    title: "A wedding, lunch and the fish market",
    file: "heritage-2.wav",
    source: "synthetic",
  },
  // Mixat clips are named by their row position in the test split of
  // `sqrk/mixat-tri` at revision ea2f4bb. These four are shown as buttons.
  // Six more demo clips are kept in the sample store only, so the list
  // stays short on a phone. The README names all ten. Playback only.
  {
    id: "mixat-test-00564",
    title: "They got a full scholarship",
    file: "mixat-test-00564.wav",
    source: "mixat",
  },
  {
    id: "mixat-test-00565",
    title: "No scholarship, every dirham paid",
    file: "mixat-test-00565.wav",
    source: "mixat",
  },
  {
    id: "mixat-test-01490",
    title: "Healing near the people who hurt you",
    file: "mixat-test-01490.wav",
    source: "mixat",
  },
  {
    id: "mixat-test-00767",
    title: "The day we signed up for university",
    file: "mixat-test-00767.wav",
    source: "mixat",
  },
];

// Shown on each sample button, so a visitor can tell the kinds apart.
export const SOURCE_LABELS: Record<SampleSource, string> = {
  synthetic: "Synthetic speech",
  mixat: "Real speech, from Mixat",
};

export const SOURCE_NOTES: Record<SampleSource, string> = {
  synthetic:
    "Synthetic speech: sentences written for this project and voiced by text to speech. Not a real speaker, and not checked by a native speaker.",
  mixat:
    "From Mixat, a dataset of Emirati speech by Maryam Khalifa Al Ali and Hanan Aldarmaki (2024), licence CC BY-NC-SA 4.0. Test split, used for playback only. Each clip is one whole row of the dataset, converted to mono 16 bit WAV and otherwise unchanged, under the same licence. These clips are chosen examples where general speech models go wrong, not a sample of typical accuracy.",
};

// A source note in Arabic for the app's Arabic mode, machine translated from
// the English above and not yet checked by a native speaker. Each keeps the
// English it was translated from, so a changed English note shows in English
// until it is translated again. The Mixat credit stays in English.
export const SOURCE_NOTES_AR: Partial<Record<SampleSource, { from: string; text: string }>> = {
  synthetic: {
    from: "Synthetic speech: sentences written for this project and voiced by text to speech. Not a real speaker, and not checked by a native speaker.",
    text: "كلام مُركّب بالحاسوب: جمل كُتبت لهذا المشروع ونطقها برنامج يحوّل النص إلى كلام. ليس متحدثًا حقيقيًا، ولم يراجعه متحدث أصلي.",
  },
};

/** A source's note in Arabic, or null when there is none for its current English. */
export function sourceNoteAr(source: SampleSource): string | null {
  const note = SOURCE_NOTES_AR[source];
  return note !== undefined && note.from === SOURCE_NOTES[source] ? note.text : null;
}

// Where a source's material and its licence can be read. The licence of the
// Mixat clips asks for both links next to the credit.
export type SourceLink = { label: string; href: string };

export const SOURCE_LINKS: Record<SampleSource, SourceLink[]> = {
  synthetic: [],
  mixat: [
    { label: "Mixat on Hugging Face", href: "https://huggingface.co/datasets/sqrk/mixat-tri" },
    {
      label: "Licence text",
      href: "https://creativecommons.org/licenses/by-nc-sa/4.0/",
    },
  ],
};

export function sampleUrl(baseUrl: string, sample: SampleClip): string {
  return `${baseUrl.replace(/\/+$/, "")}/${encodeURIComponent(sample.file)}`;
}

export function formatTime(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(whole / 60);
  return `${minutes}:${String(whole % 60).padStart(2, "0")}`;
}
