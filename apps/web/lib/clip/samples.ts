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
  {
    id: "heritage-1",
    title: "A visit to the Al Dhafra Festival",
    file: "heritage-1.wav",
    source: "synthetic",
  },
  // Mixat clips are named by their row position in the test split of
  // `sqrk/mixat-tri` at revision ea2f4bb. They are the ten demo clips chosen
  // by the scoring work, and they are for playback only.
  {
    id: "mixat-test-00598",
    title: "Studying at home, too shy to see people",
    file: "mixat-test-00598.wav",
    source: "mixat",
  },
  {
    id: "mixat-test-00565",
    title: "No scholarship, every dirham paid",
    file: "mixat-test-00565.wav",
    source: "mixat",
  },
  {
    id: "mixat-test-00739",
    title: "A place that felt like school again",
    file: "mixat-test-00739.wav",
    source: "mixat",
  },
  {
    id: "mixat-test-01490",
    title: "Healing near the people who hurt you",
    file: "mixat-test-01490.wav",
    source: "mixat",
  },
  {
    id: "mixat-test-01558",
    title: "A friend who was always shy",
    file: "mixat-test-01558.wav",
    source: "mixat",
  },
  {
    id: "mixat-test-00564",
    title: "They got a full scholarship",
    file: "mixat-test-00564.wav",
    source: "mixat",
  },
  {
    id: "mixat-test-00589",
    title: "My father always knew my timetable",
    file: "mixat-test-00589.wav",
    source: "mixat",
  },
  {
    id: "mixat-test-01382",
    title: "An hour a day for yourself",
    file: "mixat-test-01382.wav",
    source: "mixat",
  },
  {
    id: "mixat-test-00767",
    title: "The day we signed up for university",
    file: "mixat-test-00767.wav",
    source: "mixat",
  },
  {
    id: "mixat-test-00757",
    title: "Everything there looked beautiful",
    file: "mixat-test-00757.wav",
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
    "From Mixat, a dataset of Emirati speech by Maryam Khalifa Al Ali and Hanan Aldarmaki (2024), licence CC BY-NC-SA 4.0. Test split, used for playback only. These clips are chosen examples where general speech models go wrong, not a sample of typical accuracy.",
};

export function sampleUrl(baseUrl: string, sample: SampleClip): string {
  return `${baseUrl.replace(/\/+$/, "")}/${encodeURIComponent(sample.file)}`;
}

export function formatTime(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(whole / 60);
  return `${minutes}:${String(whole % 60).padStart(2, "0")}`;
}
