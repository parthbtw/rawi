"use client";

import Link from "next/link";
import { type ReactNode, useCallback, useMemo, useState } from "react";
import {
  ActionTile,
  AddButton,
  Backdrop,
  Banner,
  DragSheet,
  type IconName,
  IconButton,
  ListGroup,
  ListRow,
  MiniCard,
  MiniCardRow,
  Morph,
  RollingNumber,
  SectionHeader,
  Sheet,
  SheetHost,
  type TabItem,
  Tabs,
  TileRow,
} from "@/components/ui";
import { GLOSSARY_TERMS, termById } from "@/lib/glossary/terms";
import { CATEGORY_IDS } from "@/lib/passport/groups";
import { usePassport } from "@/lib/passport/usePassport";
import { formatMonths } from "@/lib/passport/visit";
import { nextEvent, PLACES, placeById } from "@/lib/app/places";
import { hrefOf, type ScreenId, voiceCardHref } from "@/lib/app/screens";
import { useMonth } from "@/lib/app/useMonth";
import { useOnline } from "@/lib/app/useOnline";
import { useOwnedCards, voiceCardMorphName } from "@/lib/app/voiceCards";
import { wordName } from "@/lib/app/words";
import { STORIES } from "@/lib/stories";
import { useLanguage } from "@/i18n/LanguageProvider";
import { DailyWord } from "./DailyWord";
import { HomePill } from "./HomePill";
import { PassportBadge } from "./PassportBadge";
import { SearchLine } from "./SearchLine";
import { SearchResultsList } from "./SearchResultsList";
import { StoryRow } from "./StoryRow";
import { WordInfo } from "./WordInfo";
import styles from "./HomeScreen.module.css";

type TabId = "words" | "stories" | "places";
type Open = { kind: "word"; id: string } | { kind: "place"; id: string } | null;

/** The name of a shared element: Home's search field and the Search screen's. */
export const SEARCH_MORPH = "search-field";

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Home: the collections on black, the actions, and the white sheet with the
 * chosen collection. Every count is real, every row is real content, and
 * links go only to finished screens.
 */
type HomeScreenProps = {
  /** Base address of the speech service, for the recorder in the pill. */
  asrUrl?: string | null;
  /** Placeholder captions instead of the speech service, as on preview builds. */
  savedCaptions?: boolean;
  /** Public folder of the stories' audio, for the phrase of the day's sound. */
  samplesBaseUrl?: string | null;
};

export function HomeScreen({ asrUrl = null, savedCaptions = true, samplesBaseUrl = null }: HomeScreenProps = {}) {
  const { t, plural, number, lang } = useLanguage();
  const online = useOnline();
  const passport = usePassport();
  const cards = useOwnedCards();
  const [tab, setTab] = useState<TabId>("stories");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Open>(null);
  const close = useCallback(() => setOpen(null), []);
  const heard = useMemo(() => new Set(passport.words.map((word) => word.id)), [passport]);
  const categories: Record<string, string> = t.categories;
  // Before the phone's month is known, the events are shown in file order.
  const month = useMonth() ?? 1;

  const counts: Record<TabId, number> = {
    words: GLOSSARY_TERMS.length,
    stories: STORIES.length,
    places: PLACES.length,
  };
  const items: TabItem[] = [
    { id: "words", label: t.home.words, count: counts.words, icon: "word", tone: "words" },
    { id: "stories", label: t.home.stories, count: counts.stories, icon: "story", tone: "stories" },
    { id: "places", label: t.home.places, count: counts.places, icon: "place", tone: "places" },
  ];
  const title = { words: t.home.words, stories: t.home.stories, places: t.home.places }[tab];
  // What the big number counts, said under it, as on the design's Home.
  const countWords = { words: t.home.countWords, stories: t.home.countStories, places: t.home.countPlaces }[tab];
  const counted = plural(countWords, counts[tab]);
  const viewAll = tab === "stories" ? hrefOf("clip") : hrefOf("search");

  const tiles: { id: ScreenId; icon: IconName; label: string }[] = [
    { id: "listen", icon: "listen", label: t.home.listen },
    { id: "clip", icon: "upload", label: t.nav.clip },
    // The Majlis page, where joining comes first: a visitor told to join a
    // Majlis must not land on the host's page and start a room by mistake.
    { id: "majlis", icon: "majlis", label: t.home.majlis },
    { id: "voiceCardNew", icon: "voiceCard", label: t.home.voiceCard },
    { id: "passport", icon: "passport", label: t.home.passportTile },
    { id: "more", icon: "more", label: t.home.moreTile },
  ];
  const majlisHref = hrefOf("majlisJoin");
  const cardHref = hrefOf("voiceCardNew");
  const searching = query.trim() !== "";
  const openTerm = open?.kind === "word" ? termById(open.id) : undefined;
  const openWordName = openTerm ? wordName(openTerm, lang) : "";

  const wordRow = (id: string) => {
    const term = termById(id);
    if (!term) return null;
    return lang === "ar" ? (
      <ListRow
        key={term.id}
        icon="word"
        title={term.term}
        titleLang="ar"
        subtitle={term.transliteration}
        detail={heard.has(term.id) ? t.homeScreen.heard : undefined}
        onClick={() => setOpen({ kind: "word", id: term.id })}
      />
    ) : (
      <ListRow
        key={term.id}
        icon="word"
        title={capitalise(term.transliteration)}
        subtitle={term.explanation_en}
        meta={term.term}
        metaLang="ar"
        detail={heard.has(term.id) ? t.homeScreen.heard : undefined}
        onClick={() => setOpen({ kind: "word", id: term.id })}
      />
    );
  };

  let sheetBody: ReactNode;
  if (open?.kind === "word") {
    const term = termById(open.id);
    sheetBody = term ? <WordInfo term={term} /> : null;
  } else if (open?.kind === "place") {
    const place = placeById(open.id);
    sheetBody = place ? (
      <div className={styles.placeSheet}>
        <h2 className={`type-title-2 ${styles.placeTitle}`}>
          {t.search.placeWords.replace("{place}", lang === "ar" ? place.nameAr : place.name)}
        </h2>
        <ListGroup>{place.terms.map((term) => wordRow(term.id))}</ListGroup>
      </div>
    ) : null;
  }

  return (
    <SheetHost>
      <main className={styles.screen}>
        {/* The screen's name for screen readers; the design shows none. */}
        <h1 className="sr-only">{t.nav.home}</h1>
        <div className={styles.top}>
          <Backdrop gradient="homeTop" grain="dark" />
          <div className={styles.topContent}>
            <div className={styles.search}>
              <SearchLine
                morphName={SEARCH_MORPH}
                label={t.home.search}
                placeholder={t.home.search}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") setQuery("");
                }}
                cancel={searching ? { label: t.search.cancel, onCancel: () => setQuery("") } : null}
                actions={
                  <>
                    {majlisHref ? (
                      <IconButton name="majlis" label={t.home.joinMajlis} tone="onDark" href={majlisHref} />
                    ) : null}
                    <PassportBadge named />
                  </>
                }
              />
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
            {cardHref ? (
              <div className={styles.cards}>
                <MiniCardRow label={t.home.voiceCards}>
                  {cards.map((card) => (
                    // The card page names its open card the same, so this one grows into it.
                    <Morph key={card.id} name={voiceCardMorphName(card.id)}>
                      <MiniCard
                        label={t.homeScreen.voiceCardLabel.replace("{name}", card.speakerName)}
                        href={voiceCardHref(card.id)}
                      />
                    </Morph>
                  ))}
                  <AddButton label={t.home.addVoiceCard} href={cardHref} showLabel={cards.length === 0} />
                </MiniCardRow>
              </div>
            ) : null}
            <div className={styles.tiles}>
              <TileRow label={t.home.actions}>
                {tiles.flatMap((tile) => {
                  const href = hrefOf(tile.id);
                  return href ? [<ActionTile key={tile.id} icon={tile.icon} label={tile.label} href={href} />] : [];
                })}
              </TileRow>
            </div>
          </div>
        </div>
        <Sheet className={styles.sheet} labelledBy="home-sheet-title">
          {!online ? <Banner tone="offline">{t.common.offline}</Banner> : null}
          {searching ? (
            <SearchResultsList
              query={query}
              titleId="home-sheet-title"
              onWord={(id) => setOpen({ kind: "word", id })}
              onPlace={(id) => setOpen({ kind: "place", id })}
            />
          ) : (
            <div id={`home-panel-${tab}`} role="tabpanel" aria-labelledby={`home-${tab}`} className={styles.panel}>
              <SectionHeader
                id="home-sheet-title"
                title={title}
                action={
                  viewAll ? (
                    <Link className={styles.viewAll} href={viewAll}>
                      {t.home.viewAll}
                    </Link>
                  ) : undefined
                }
              />
              {tab === "stories" ? (
                <div key="stories">
                  <ListGroup label={t.common.exampleComputerVoice}>
                    {STORIES.filter((story) => story.source === "synthetic").map((story) => (
                      <StoryRow key={story.id} story={story} />
                    ))}
                  </ListGroup>
                  <ListGroup label={t.common.realSpeechMixat} note={t.common.chosenExamples}>
                    {STORIES.filter((story) => story.source === "mixat").map((story) => (
                      <StoryRow key={story.id} story={story} />
                    ))}
                  </ListGroup>
                </div>
              ) : null}
              {tab === "words" ? (
                <div key="words">
                  {CATEGORY_IDS.map((category) => (
                    <ListGroup key={category} label={categories[category] ?? category}>
                      {GLOSSARY_TERMS.filter((term) => term.category === category).map((term) => wordRow(term.id))}
                    </ListGroup>
                  ))}
                </div>
              ) : null}
              {tab === "places" ? (
                <div key="places">
                  <ListGroup label={t.home.region}>
                    {PLACES.map((place) => {
                      const event = nextEvent(place, month);
                      const when = event
                        ? `${lang === "ar" ? event.nameAr : event.name}, ${formatMonths(event.months, lang === "ar" ? "ar-AE" : "en-AE")}`
                        : t.homeScreen.noEvent;
                      return (
                        <ListRow
                          key={place.id}
                          icon="place"
                          title={lang === "ar" ? place.nameAr : place.name}
                          subtitle={when}
                          detail={plural(t.homeScreen.placeWords, place.terms.length)}
                          onClick={() => setOpen({ kind: "place", id: place.id })}
                        />
                      );
                    })}
                  </ListGroup>
                </div>
              ) : null}
            </div>
          )}
          {/* The phrase of the day comes after the tab's list, so on the
              Stories tab the first story stays on the first screen, clear of
              the floating bar, even in Safari on an iPhone with its toolbars
              showing. */}
          {!searching ? <DailyWord samplesBaseUrl={samplesBaseUrl} /> : null}
          <div className={styles.pillSpace} />
        </Sheet>
        <HomePill asrUrl={asrUrl} savedCaptions={savedCaptions} />
      </main>
      <DragSheet
        open={open !== null}
        onClose={close}
        label={open?.kind === "word" ? openWordName : t.home.places}
      >
        {sheetBody}
      </DragSheet>
    </SheetHost>
  );
}
