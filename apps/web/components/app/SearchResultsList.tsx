"use client";

import { useMemo } from "react";
import { EmptyState, ListGroup, ListRow, Morph, SectionHeader } from "@/components/ui";
import { formatTime } from "@/lib/clip/samples";
import { search } from "@/lib/app/search";
import { storyHref } from "@/lib/app/screens";
import { useLanguage } from "@/i18n/LanguageProvider";
import { storyMorphName } from "./StoryScreen";
import styles from "./SearchResultsList.module.css";

type SearchResultsListProps = {
  query: string;
  /** Id of the heading, for the sheet that holds the results. */
  titleId: string;
  onWord: (id: string) => void;
  onPlace: (id: string) => void;
};

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Words, stories and places that match what the visitor typed. */
export function SearchResultsList({ query, titleId, onWord, onPlace }: SearchResultsListProps) {
  const { t, plural, lang } = useLanguage();
  const titles: Record<string, string> = t.sampleTitles;
  const results = useMemo(() => search(query, titles), [query, titles]);
  const total = results.words.length + results.stories.length + results.places.length;

  return (
    <div className={styles.results} data-testid="search-results">
      <SectionHeader id={titleId} title={t.search.title} />
      <p className={styles.count} role="status">
        {plural(t.search.results, total)}
      </p>
      {total === 0 ? (
        <EmptyState title={t.search.noResults.replace("{query}", query.trim())} text={t.search.hint} />
      ) : null}
      {results.words.length > 0 ? (
        <ListGroup label={t.home.words}>
          {results.words.slice(0, 40).map((term) =>
            lang === "ar" ? (
              <ListRow
                key={term.id}
                icon="word"
                title={term.term}
                titleLang="ar"
                subtitle={term.transliteration}
                onClick={() => onWord(term.id)}
              />
            ) : (
              <ListRow
                key={term.id}
                icon="word"
                title={capitalise(term.transliteration)}
                subtitle={term.explanation_en}
                meta={term.term}
                metaLang="ar"
                onClick={() => onWord(term.id)}
              />
            ),
          )}
        </ListGroup>
      ) : null}
      {results.stories.length > 0 ? (
        <ListGroup label={t.home.stories}>
          {results.stories.map((story) => (
            // The row opens into the story player's header.
            <Morph key={story.id} name={storyMorphName(story.id)}>
              <ListRow
                icon="story"
                title={titles[story.id] ?? story.title}
                subtitle={t.common.savedCaptions}
                meta={formatTime(story.duration)}
                href={storyHref(story.id)}
              />
            </Morph>
          ))}
        </ListGroup>
      ) : null}
      {results.places.length > 0 ? (
        <ListGroup label={t.home.places}>
          {results.places.map((place) => (
            <ListRow
              key={place.id}
              icon="place"
              title={lang === "ar" ? place.nameAr : place.name}
              subtitle={t.home.region}
              detail={plural(t.homeScreen.placeWords, place.terms.length)}
              onClick={() => onPlace(place.id)}
            />
          ))}
        </ListGroup>
      ) : null}
    </div>
  );
}
