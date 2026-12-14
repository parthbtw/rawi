import type { Metadata } from "next";
import captionsData from "@/lib/study/captions.json";
import { captionFor, type StudyCaptions } from "@/lib/study/captions";
import { STUDY_CLIPS } from "@/lib/study/plan";
import { GENERAL_MODEL, RAWI_MODEL } from "@/lib/study/settings";
import { type ScreenCaptions, StudyScreen } from "./_parts/StudyScreen";

export const metadata: Metadata = {
  title: "Rawi listener study",
  description: "Ten short clips of Emirati Arabic with captions, and three questions about each.",
  // The study is opened from a link given to the people taking part.
  robots: { index: false, follow: false },
};

function publicSetting(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed.replace(/\/+$/, "") : null;
}

/**
 * The captions each clip can be shown with: the general model's and Rawi's,
 * with their English lines. Null until every English line of the batch is in
 * captions.json, so the study never starts with a caption missing.
 */
function screenCaptions(): ScreenCaptions | null {
  const captions = captionsData as StudyCaptions;
  const clips: ScreenCaptions["clips"] = {};
  for (const clip of STUDY_CLIPS) {
    const general = captionFor(captions, clip, GENERAL_MODEL.key);
    const rawi = captionFor(captions, clip, RAWI_MODEL.key);
    if (!general || !rawi) return null;
    clips[clip] = { [GENERAL_MODEL.key]: general, [RAWI_MODEL.key]: rawi };
  }
  return { clips, practice: { arabic: captions.practice.arabic, english: captions.practice.english } };
}

export default function StudyPage() {
  return (
    <StudyScreen
      captions={screenCaptions()}
      samplesBaseUrl={publicSetting(process.env.NEXT_PUBLIC_SAMPLES_BASE_URL)}
    />
  );
}
