"use client";

import { ListRow, Morph } from "@/components/ui";
import { formatTime } from "@/lib/clip/samples";
import { storyHref } from "@/lib/app/screens";
import type { Story } from "@/lib/stories";
import { useLanguage } from "@/i18n/LanguageProvider";
import { storyMorphName } from "./StoryScreen";

/**
 * A saved story in a list, as on the design's Home: icon tile, title, "Saved
 * captions", the length on the right and, under it in green, how many
 * heritage words the captions hold. A story without one shows no count. The
 * row opens into the story player's header.
 */
export function StoryRow({ story }: { story: Story }) {
  const { t, plural } = useLanguage();
  const titles: Record<string, string> = t.sampleTitles;
  const words = story.termIds.length;
  return (
    <Morph name={storyMorphName(story.id)}>
      <ListRow
        icon="story"
        title={titles[story.id] ?? story.title}
        subtitle={t.common.savedCaptions}
        meta={formatTime(story.duration)}
        detail={words > 0 ? plural(t.home.heritageWords, words) : undefined}
        href={storyHref(story.id)}
      />
    </Morph>
  );
}
