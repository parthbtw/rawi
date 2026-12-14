"use client";

import { useCallback, useState } from "react";
import {
  Backdrop,
  DragSheet,
  EmptyState,
  ListGroup,
  ListRow,
  Sheet,
  SheetHost,
} from "@/components/ui";
import { termById } from "@/lib/glossary/terms";
import { useBack } from "@/lib/app/navigation";
import { placeById } from "@/lib/app/places";
import { wordName } from "@/lib/app/words";
import { useLanguage } from "@/i18n/LanguageProvider";
import { SEARCH_MORPH } from "./HomeScreen";
import { SearchLine } from "./SearchLine";
import { SearchResultsList } from "./SearchResultsList";
import { WordInfo } from "./WordInfo";
import styles from "./SearchScreen.module.css";

type Open = { kind: "word"; id: string } | { kind: "place"; id: string } | null;

/** Search on its own screen, for the menu and Home's View all. */
export function SearchScreen() {
  const { t, lang } = useLanguage();
  const back = useBack("/home");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Open>(null);
  const close = useCallback(() => setOpen(null), []);
  const term = open?.kind === "word" ? termById(open.id) : undefined;
  const place = open?.kind === "place" ? placeById(open.id) : undefined;

  return (
    <SheetHost>
      <main className={styles.screen}>
        {/* The screen's name for screen readers; the design shows none. */}
        <h1 className="sr-only">{t.search.title}</h1>
        <div className={styles.top}>
          <Backdrop gradient="homeTop" grain="dark" />
          <div className={styles.topContent}>
            <SearchLine
              morphName={SEARCH_MORPH}
              label={t.home.search}
              placeholder={t.home.search}
              value={query}
              autoFocus
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") setQuery("");
              }}
              cancel={{ label: t.search.cancel, onCancel: back }}
            />
          </div>
        </div>
        <Sheet className={styles.sheet} labelledBy="search-title">
          {query.trim() ? (
            <SearchResultsList
              query={query}
              titleId="search-title"
              onWord={(id) => setOpen({ kind: "word", id })}
              onPlace={(id) => setOpen({ kind: "place", id })}
            />
          ) : (
            <div className={styles.hint}>
              <h2 id="search-title" className="sr-only">
                {t.search.title}
              </h2>
              <EmptyState title={t.search.title} text={t.search.hint} />
            </div>
          )}
        </Sheet>
      </main>
      <DragSheet open={open !== null} onClose={close} label={term ? wordName(term, lang) : t.home.places}>
        {term ? <WordInfo term={term} /> : null}
        {place ? (
          <div className={styles.placeSheet}>
            <h2 className={`type-title-2 ${styles.placeTitle}`}>
              {t.search.placeWords.replace("{place}", lang === "ar" ? place.nameAr : place.name)}
            </h2>
            <ListGroup>
              {place.terms.map((word) => (
                <ListRow
                  key={word.id}
                  icon="word"
                  title={lang === "ar" ? word.term : word.transliteration}
                  titleLang={lang === "ar" ? "ar" : undefined}
                  subtitle={lang === "ar" ? word.transliteration : word.explanation_en}
                  onClick={() => setOpen({ kind: "word", id: word.id })}
                />
              ))}
            </ListGroup>
          </div>
        ) : null}
      </DragSheet>
    </SheetHost>
  );
}
