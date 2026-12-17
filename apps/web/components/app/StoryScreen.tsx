"use client";

import { useMemo } from "react";
import { Banner, EmptyState } from "@/components/ui";
import { sampleUrl } from "@/lib/clip/samples";
import { SCREENS } from "@/lib/app/screens";
import { useRecording } from "@/lib/app/useRecording";
import { SAVED_ENGLISH_MODEL, storyById } from "@/lib/stories";
import { useLanguage } from "@/i18n/LanguageProvider";
import { CaptionPlayer, type LineTranslation } from "./CaptionPlayer";
import { CaptionsAbout } from "./CaptionsAbout";

/** The shared element name of a story's title, on its row and its player. */
export function storyMorphName(id: string): string {
  return `story-${id}`;
}

type StoryScreenProps = {
  /** The story's id, or null for a link to a story that is not there. */
  id: string | null;
  samplesBaseUrl: string | null;
};

/**
 * A built-in story. It plays at once from captions the speech service wrote
 * earlier, with their English lines, and never wakes the speech model.
 */
export function StoryScreen({ id, samplesBaseUrl }: StoryScreenProps) {
  const { t } = useLanguage();
  const story = id === null ? undefined : storyById(id);
  const url = story && samplesBaseUrl ? sampleUrl(samplesBaseUrl, story) : null;
  const recording = useRecording(url);
  const translations = useMemo(() => {
    const lines: Record<number, LineTranslation> = {};
    for (const segment of story?.segments ?? []) {
      lines[segment.id] = segment.en ? { status: "done", text: segment.en } : { status: "unavailable" };
    }
    return lines;
  }, [story]);

  if (!story) {
    return (
      <main>
        {/* The screen's name for screen readers, as on a missing Voice card. */}
        <h1 className="sr-only">{t.home.stories}</h1>
        <EmptyState title={t.player.notFound} action={{ label: t.nav.home, href: SCREENS.home.href }} />
      </main>
    );
  }

  const titles: Record<string, string> = t.sampleTitles;
  const kind = story.source === "mixat" ? t.common.realSpeechMixat : t.common.exampleComputerVoice;
  return (
    <CaptionPlayer
      title={titles[story.id] ?? story.title}
      kicker={`${t.common.savedCaptions} · ${kind}`}
      morphName={storyMorphName(story.id)}
      audioUrl={recording.src}
      audioState={recording.state}
      onAudioError={recording.fail}
      envelope={recording.envelope}
      duration={story.duration}
      segments={story.segments}
      translations={translations}
      source="story"
      notice={story.source === "mixat" ? <Banner tone="info">{t.common.chosenExamples}</Banner> : null}
      about={
        <CaptionsAbout
          modelId={story.captions.model_id}
          versionZero={story.captions.model_name === "version 0"}
          savedOn={story.captions.written_on}
          englishModel={SAVED_ENGLISH_MODEL}
          speech={story.source}
        />
      }
    />
  );
}
