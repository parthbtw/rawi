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
];

export const SOURCE_NOTES: Record<SampleSource, string> = {
  synthetic:
    "Synthetic speech: sentences written for this project and voiced by text to speech. Not a real speaker, and not checked by a native speaker.",
  mixat:
    "From Mixat, a dataset of Emirati speech by Maryam Khalifa Al Ali and Hanan Aldarmaki (2024), licence CC BY-NC-SA 4.0. Test split, used for playback only.",
};

export function sampleUrl(baseUrl: string, sample: SampleClip): string {
  return `${baseUrl.replace(/\/+$/, "")}/${encodeURIComponent(sample.file)}`;
}

export function formatTime(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(whole / 60);
  return `${minutes}:${String(whole % 60).padStart(2, "0")}`;
}
