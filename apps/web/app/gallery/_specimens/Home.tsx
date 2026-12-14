"use client";

import { useState } from "react";
import {
  ActionTile,
  AddButton,
  Backdrop,
  FloatingPill,
  IconButton,
  ListGroup,
  ListRow,
  MiniCardRow,
  RollingNumber,
  SearchField,
  SearchRow,
  SectionHeader,
  Sheet,
  type TabItem,
  Tabs,
  TileRow,
} from "@/components/ui";
import { formatTime } from "@/lib/clip/samples";
import { useLanguage } from "@/i18n/LanguageProvider";
import styles from "./Home.module.css";
import { PLACES, STORIES, WORDS } from "./homeData";

type TabId = "words" | "stories" | "places";

/**
 * Home, assembled from the design system at phone size. The app thread
 * builds the real route from this specimen.
 */
export function HomeSpecimen() {
  const { t, plural, number, lang } = useLanguage();
  const [tab, setTab] = useState<TabId>("stories");
  const counts: Record<TabId, number> = {
    words: WORDS.length,
    stories: STORIES.length,
    places: PLACES.length,
  };
  const items: TabItem[] = [
    { id: "words", label: t.home.words, count: counts.words, icon: "word", tone: "words" },
    { id: "stories", label: t.home.stories, count: counts.stories, icon: "story", tone: "stories" },
    { id: "places", label: t.home.places, count: counts.places, icon: "place", tone: "places" },
  ];
  const title = { words: t.home.words, stories: t.home.stories, places: t.home.places }[tab];
  const countWords = { words: t.home.countWords, stories: t.home.countStories, places: t.home.countPlaces }[tab];
  const counted = plural(countWords, counts[tab]);
  const titles: Record<string, string> = t.sampleTitles;
  const sampleTitle = (id: string, fallback: string) => titles[id] ?? fallback;

  return (
    <div className={styles.screen}>
      <div className={styles.top}>
        <Backdrop gradient="homeTop" grain="dark" />
        <div className={styles.topContent}>
          <div className={styles.search}>
            <SearchRow field={<SearchField label={t.home.search} placeholder={t.home.search} />}>
              <IconButton name="majlis" label={t.home.joinMajlis} tone="onDark" />
              <IconButton name="passport" label={t.home.passport} tone="onDark" />
            </SearchRow>
          </div>
          <div className={styles.tabs}>
            <Tabs label={t.home.tabs} items={items} value={tab} onChange={(id) => setTab(id as TabId)} idPrefix="home" />
          </div>
          <p className={`type-number-xl ${styles.big}`}>
            <RollingNumber key={tab} value={counts[tab]} label={`${number(counts[tab])} ${counted}`} />
          </p>
          {/* What the number counts. It is read aloud with the number above. */}
          <p className={`type-body ${styles.counted}`} aria-hidden="true">
            {counted}
          </p>
          <div className={styles.cards}>
            <MiniCardRow label={t.home.voiceCards}>
              {/* No Voice card is saved on this device yet, so the row shows
                  only the plus with its label. Saved cards sit before it. */}
              <AddButton label={t.home.addVoiceCard} showLabel />
            </MiniCardRow>
          </div>
          <div className={styles.tiles}>
            <TileRow label={t.home.actions}>
              <ActionTile icon="listen" label={t.home.listen} href="/listen" />
              <ActionTile icon="majlis" label={t.home.majlis} />
              <ActionTile icon="voiceCard" label={t.home.voiceCard} />
              <ActionTile icon="passport" label={t.home.passportTile} />
              <ActionTile icon="more" label={t.home.moreTile} />
            </TileRow>
          </div>
        </div>
      </div>
      <Sheet className={styles.sheet} labelledBy="home-sheet-title">
        <div id={`home-panel-${tab}`} role="tabpanel" aria-labelledby={`home-${tab}`}>
          <SectionHeader
            id="home-sheet-title"
            title={title}
            action={
              <a className={styles.viewAll} href="#all">
                {t.home.viewAll}
              </a>
            }
          />
          {tab === "stories" ? (
            <>
              <ListGroup label={t.common.exampleComputerVoice}>
                {STORIES.filter((s) => s.source === "synthetic").map((s) => (
                  <ListRow
                    key={s.id}
                    icon="story"
                    title={sampleTitle(s.id, s.title)}
                    subtitle={t.common.savedCaptions}
                    meta={formatTime(s.seconds)}
                    detail={s.heritageWords ? plural(t.home.heritageWords, s.heritageWords) : undefined}
                    href="/clip"
                  />
                ))}
              </ListGroup>
              <ListGroup label={t.common.realSpeechMixat} note={t.common.chosenExamples}>
                {STORIES.filter((s) => s.source === "mixat").map((s) => (
                  <ListRow
                    key={s.id}
                    icon="story"
                    title={sampleTitle(s.id, s.title)}
                    subtitle={t.common.savedCaptions}
                    meta={formatTime(s.seconds)}
                    href="/clip"
                  />
                ))}
              </ListGroup>
            </>
          ) : null}
          {tab === "words" ? (
            <ListGroup>
              {WORDS.filter((w) => w.status === "verified")
                .slice(0, 8)
                .map((w) =>
                  lang === "ar" ? (
                    <ListRow key={w.id} icon="word" title={w.term} subtitle={w.transliteration} />
                  ) : (
                    <ListRow
                      key={w.id}
                      icon="word"
                      title={w.transliteration.charAt(0).toUpperCase() + w.transliteration.slice(1)}
                      subtitle={w.explanation_en}
                      meta={w.term}
                      metaLang="ar"
                    />
                  ),
                )}
            </ListGroup>
          ) : null}
          {tab === "places" ? (
            <ListGroup>
              {PLACES.map((p) => (
                <ListRow
                  key={p.id}
                  icon="place"
                  title={lang === "ar" ? p.nameAr : p.name}
                  subtitle={t.home.region}
                  detail={plural(t.home.heritageWords, p.terms)}
                />
              ))}
            </ListGroup>
          ) : null}
          <div className={styles.pillSpace} />
        </div>
      </Sheet>
      <FloatingPill
        label={t.pill.navigation}
        homeLabel={t.pill.home}
        recordLabel={t.pill.record}
        moreLabel={t.pill.more}
        homeHref="/gallery/home"
        recordHref="/listen"
      />
    </div>
  );
}
